import { NextResponse } from 'next/server';
import { getAdminDb, getAuthenticatedUser } from '@/lib/firebase/admin';
import { isRemoteRunnerConfigured } from '@/lib/firebase/config';
import { observeApiRoute } from '@/lib/observability/observe-route';
import { CircuitOpenError, withCircuitBreaker } from '@/lib/resilience/circuit-breaker';
import { checkRateLimitAsync, rateLimitHeaders } from '@/lib/security/rate-limit';
import { getClientIp, verifySameOrigin } from '@/lib/security/request-guard';
import { remoteExecutionSchema } from '@/lib/validation/schemas';

export const maxDuration = 20;

const ONLINECOMPILER_DEFAULT_ENDPOINT = 'https://api.onlinecompiler.io/api/run-code-sync/';
const DEFAULT_LOCAL_COMPILER_URL = 'http://127.0.0.1:5000';
const MAX_OUTPUT_CHARS = 100_000;

async function tryLocalCompiler12(params: {
  language: string;
  sourceCode: string;
  stdin: string;
}): Promise<{ success: boolean; stdout: string; stderr: string; durationMs: number } | null> {
  const baseUrl = (
    process.env.LOCAL_COMPILER_URL?.trim() || DEFAULT_LOCAL_COMPILER_URL
  ).replace(/\/+$/, '');

  // Fast health check so fallback to OnlineCompiler.io is instant when Docker is stopped.
  try {
    const health = await fetch(`${baseUrl}/health`, {
      signal: AbortSignal.timeout(900),
      cache: 'no-store',
    });
    if (!health.ok) return null;
  } catch {
    return null;
  }

  const started = Date.now();
  try {
    const enqueueRes = await fetch(`${baseUrl}/api/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(4_000),
      body: JSON.stringify({
        language: params.language,
        code: params.sourceCode,
        stdin: params.stdin,
      }),
    });
    if (!enqueueRes.ok) return null;
    const enqueueData = await enqueueRes.json().catch(() => ({}));
    const jobId = enqueueData?.jobId as string | undefined;
    if (!jobId) return null;

    const setCookie = enqueueRes.headers.get('set-cookie');
    const cookieMatch = setCookie?.match(/rce_sid=[^;]+/);
    const statusHeaders: Record<string, string> = cookieMatch ? { Cookie: cookieMatch[0] } : {};

    while (Date.now() - started < 20_000) {
      await new Promise((r) => setTimeout(r, 150));
      const statusRes = await fetch(`${baseUrl}/api/status/${jobId}`, {
        headers: statusHeaders,
        signal: AbortSignal.timeout(4_000),
        cache: 'no-store',
      });
      if (!statusRes.ok) return null;
      const statusData = await statusRes.json().catch(() => ({}));
      if (statusData?.status === 'completed') {
        const result = statusData.result ?? {};
        const rawStdout = typeof result.stdout === 'string' ? result.stdout : '';
        const rawStderr = typeof result.stderr === 'string' ? result.stderr : '';
        const exitCode = typeof result.exitCode === 'number' ? result.exitCode : rawStderr ? 1 : 0;
        return {
          success: exitCode === 0,
          stdout: rawStdout.slice(0, MAX_OUTPUT_CHARS),
          stderr: rawStderr.slice(0, MAX_OUTPUT_CHARS),
          durationMs: Number(result.executionTimeMs ?? Date.now() - started),
        };
      }
      if (statusData?.status === 'failed') {
        return {
          success: false,
          stdout: '',
          stderr: String(statusData.error || 'Execution failed inside Compiler12 sandbox.'),
          durationMs: Date.now() - started,
        };
      }
    }
    return {
      success: false,
      stdout: '',
      stderr: 'Execution timed out after 20s inside Compiler12 sandbox.',
      durationMs: 20_000,
    };
  } catch {
    return null;
  }
}

const ONLINECOMPILER_LANGUAGE_MAP = {
  python: 'python-3.14',
  c: 'gcc-15',
  cpp: 'g++-15',
  java: 'openjdk-25',
} as const;

export async function POST(request: Request) {
  return observeApiRoute('/api/execute', request, async () => {
  const originError = verifySameOrigin(request);
  if (originError) return originError;

  if (!isRemoteRunnerConfigured()) {
    return NextResponse.json(
      {
        runner: 'unavailable',
        error:
          'OnlineCompiler.io API key is not configured for Python/C/C++/Java. Set ONLINECOMPILER_API_KEY in .env.local (create a key at https://onlinecompiler.io).',
      },
      { status: 503 }
    );
  }

  const user = await getAuthenticatedUser(request);
  const clientIp = getClientIp(request);
  const rateKey = user ? `exec:${user.uid}` : `anon:${clientIp}`;

  const rate = await checkRateLimitAsync({ key: rateKey, limit: 20, windowMs: 60_000 });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: `Rate limit reached. Retry in ${rate.retryAfterSec}s.`, runner: 'onlinecompiler.io' },
      { status: 429, headers: rateLimitHeaders(rate, 20) }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request.' }, { status: 400 });
  }

  const parsed = remoteExecutionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid execution request.' },
      { status: 400 }
    );
  }

  const { language, sourceCode, stdin } = parsed.data;

  // Prefer the local Compiler12 Docker sandbox when running;
  // otherwise fall back seamlessly to OnlineCompiler.io.
  const localResult = await tryLocalCompiler12({ language, sourceCode, stdin });
  if (localResult) {
    return NextResponse.json({
      ...localResult,
      runner: 'docker-sandbox',
    });
  }

  const endpoint =
    process.env.ONLINECOMPILER_API_URL?.trim() || ONLINECOMPILER_DEFAULT_ENDPOINT;
  const apiKey = process.env.ONLINECOMPILER_API_KEY?.trim() || '';
  const compiler = ONLINECOMPILER_LANGUAGE_MAP[language];
  const started = Date.now();
  const db = getAdminDb();

  const logExecution = async (status: string, durationMs: number) => {
    if (!db) return;
    await db
      .collection('code_execution_logs')
      .add({
        user_id: user?.uid ?? 'guest',
        language,
        runner: 'onlinecompiler.io',
        duration_ms: durationMs,
        status,
        created_at: new Date().toISOString(),
      })
      .catch(() => {});
  };

  try {
    const res = await withCircuitBreaker(
      'onlinecompiler',
      async () => {
        const upstream = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: apiKey,
          },
          signal: AbortSignal.timeout(15_000),
          body: JSON.stringify({
            compiler,
            code: sourceCode,
            input: stdin,
          }),
        });
        if (upstream.status >= 500) {
          throw new Error(`OnlineCompiler HTTP ${upstream.status}`);
        }
        return upstream;
      },
      { failureThreshold: 5, cooldownMs: 30_000 }
    );

    const data = await res.json().catch(() => ({}));
    const durationMs =
      typeof data?.time === 'number' && Number.isFinite(data.time)
        ? Math.round(data.time * 1000)
        : Date.now() - started;

    if (!res.ok) {
      const errMsg =
        typeof data?.error === 'string' && data.error.trim()
          ? data.error
          : typeof data?.message === 'string' && data.message.trim()
            ? data.message
            : `OnlineCompiler.io returned HTTP ${res.status}.`;
      await logExecution('error', durationMs);
      return NextResponse.json(
        { error: errMsg, runner: 'onlinecompiler.io' },
        { status: res.status === 429 ? 429 : 502 }
      );
    }

    const rawStdout = typeof data?.output === 'string' ? data.output : '';
    const rawStderr = typeof data?.error === 'string' ? data.error : '';
    const stdout =
      rawStdout.length > MAX_OUTPUT_CHARS
        ? `${rawStdout.slice(0, MAX_OUTPUT_CHARS)}\n... [output truncated at 100KB]`
        : rawStdout;
    const stderr =
      rawStderr.length > MAX_OUTPUT_CHARS
        ? `${rawStderr.slice(0, MAX_OUTPUT_CHARS)}\n... [stderr truncated at 100KB]`
        : rawStderr;
    const exitCode =
      typeof data?.exit_code === 'number' ? data.exit_code : stderr ? 1 : 0;
    const statusStr = typeof data?.status === 'string' ? data.status.toLowerCase() : '';
    const success = exitCode === 0 && (!statusStr || statusStr === 'success');

    await logExecution(success ? 'success' : 'runtime_error', durationMs);

    return NextResponse.json({
      success,
      stdout,
      stderr,
      durationMs,
      runner: 'onlinecompiler.io',
    });
  } catch (err) {
    if (err instanceof CircuitOpenError) {
      await logExecution('circuit_open', Date.now() - started);
      return NextResponse.json(
        { error: err.message, runner: 'onlinecompiler.io' },
        { status: 503, headers: { 'Retry-After': String(err.retryAfterSec) } }
      );
    }
    const isTimeout =
      err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    if (isTimeout) {
      await logExecution('timeout', Date.now() - started);
      return NextResponse.json(
        {
          error:
            'Execution timed out after 15s (possible infinite loop or slow program). Check your loops and try again.',
          runner: 'onlinecompiler.io',
        },
        { status: 408 }
      );
    }
    const rawMsg = err instanceof Error ? err.message : 'Failed to reach OnlineCompiler.io.';
    await logExecution('error', Date.now() - started);
    return NextResponse.json(
      {
        error: `Unable to reach OnlineCompiler.io (${rawMsg}).`,
        runner: 'onlinecompiler.io',
      },
      { status: 502 }
    );
  }
  });
}

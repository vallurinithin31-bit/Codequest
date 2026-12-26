'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Loader2,
  Lock,
  Play,
  Send,
  ShieldAlert,
  Square,
} from 'lucide-react';
import { CodeEditor } from '@/components/shared/coding/CodeEditor';
import { CodeSensePanel } from '@/components/shared/coding/CodeSensePanel';
import { SpecularButton } from '@/components/shared/ui/SpecularButton';
import { computeAssignmentLock } from '@/lib/assignments/assignment-lock';
import type { CodeSenseReport } from '@/lib/execution/codesense';
import { executeStudentCode } from '@/lib/execution/runner';
import { getClientAuthHeaders } from '@/lib/firebase/client-headers';
import type { AdminAssignment, AssignmentSubmissionRecord } from '@/types/database';

export function StudentAssignmentsClient({
  assignments,
  initialSubmissions,
  serverNowIso,
}: {
  assignments: AdminAssignment[];
  initialSubmissions: Record<string, AssignmentSubmissionRecord>;
  serverNowIso?: string;
}) {
  const [selectedId, setSelectedId] = useState<string>(assignments[0]?.id ?? '');
  const [submissions, setSubmissions] = useState<Record<string, AssignmentSubmissionRecord>>(
    initialSubmissions
  );
  const selected = assignments.find((a) => a.id === selectedId) ?? assignments[0] ?? null;

  const [codeByAssign, setCodeByAssign] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const a of assignments) {
      map[a.id] = initialSubmissions[a.id]?.source_code || a.starter_code || '';
    }
    return map;
  });

  // Anchor countdown clock to authoritative server time so changing local clock cannot bypass UI lock.
  const clockOffsetRef = useRef<number>(
    serverNowIso && Number.isFinite(Date.parse(serverNowIso))
      ? Date.parse(serverNowIso) - Date.now()
      : 0
  );
  const [authoritativeNowMs, setAuthoritativeNowMs] = useState<number>(() =>
    Date.now() + clockOffsetRef.current
  );
  const [integrityNotice, setIntegrityNotice] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setAuthoritativeNowMs(Date.now() + clockOffsetRef.current);
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const blockClipboardAction = (label: string) => (e: React.SyntheticEvent) => {
    e.preventDefault();
    setIntegrityNotice(`${label} is disabled inside Assignments to preserve academic integrity.`);
  };

  const [running, setRunning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [output, setOutput] = useState<{
    stdout: string;
    stderr: string;
    codeSense?: CodeSenseReport | null;
  } | null>(null);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const runAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      runAbortRef.current?.abort();
    };
  }, []);

  if (!selected) {
    return (
      <div className="space-y-6">
        <div className="template-hero-banner p-6 sm:p-7">
          <h1 className="font-display text-2xl font-bold text-text-heading sm:text-[32px]">
            Assignments
          </h1>
          <p className="mt-1.5 text-sm text-text-secondary">
            Faculty-published coding assignments and evaluations appear here.
          </p>
        </div>
        <div className="template-card p-8 text-center text-sm text-text-muted">
          No assignments have been published by instructors yet.
        </div>
      </div>
    );
  }

  const currentCode = codeByAssign[selected.id] ?? selected.starter_code ?? '';
  const existingSub = submissions[selected.id];
  const selectedLock = computeAssignmentLock(
    {
      assigned_at: (selected as unknown as { assigned_at?: string | null }).assigned_at ?? null,
      created_at: selected.created_at,
      expires_at: (selected as unknown as { expires_at?: string | null }).expires_at ?? null,
    },
    authoritativeNowMs
  );

  const handleRun = async () => {
    runAbortRef.current?.abort();
    const controller = new AbortController();
    runAbortRef.current = controller;

    setRunning(true);
    setBanner(null);
    try {
      const res = await executeStudentCode({
        language: selected.language,
        code: currentCode,
        assessmentMode: true,
        signal: controller.signal,
      });
      setOutput({ stdout: res.stdout, stderr: res.stderr, codeSense: res.codeSense });
    } finally {
      if (runAbortRef.current === controller) {
        runAbortRef.current = null;
      }
      setRunning(false);
    }
  };

  const handleStop = () => {
    runAbortRef.current?.abort();
    runAbortRef.current = null;
    setRunning(false);
  };

  const handleSubmit = async () => {
    if (selectedLock.isLocked) {
      setBanner({
        ok: false,
        text: 'Assignment locked / expired: the 24-hour submission window has ended.',
      });
      return;
    }
    setSubmitting(true);
    setBanner(null);
    try {
      const exec = await executeStudentCode({
        language: selected.language,
        code: currentCode,
        assessmentMode: true,
      });
      setOutput({ stdout: exec.stdout, stderr: exec.stderr, codeSense: exec.codeSense });

      const headers = await getClientAuthHeaders();
      const res = await fetch('/api/assignments/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          assignmentId: selected.id,
          sourceCode: currentCode,
          stdout: exec.stdout,
          stderr: exec.stderr,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ ok: false, text: data.error || 'Submission failed.' });
      } else {
        setSubmissions((prev) => ({ ...prev, [selected.id]: data.submission }));
        setBanner({ ok: true, text: 'Assignment submitted successfully for faculty review!' });
      }
    } catch {
      setBanner({ ok: false, text: 'Network error submitting assignment.' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="template-hero-banner p-6 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold text-text-heading sm:text-[32px]">
              Assignments &amp; Lab Tasks
            </h1>
            <p className="mt-1 text-sm text-text-secondary">
              Write, test, and submit coding assignments directly for faculty review and XP.
            </p>
          </div>
          <span className="rounded-full border border-[#C6DAEB] bg-white/80 px-3.5 py-1.5 text-xs font-semibold text-[#2D6BA3] dark:border-border-subtle dark:bg-bg-secondary">
            {assignments.length} Published
          </span>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-4">
          {assignments.map((a) => {
            const sub = submissions[a.id];
            const active = a.id === selected.id;
            const lock = computeAssignmentLock(
              {
                assigned_at: (a as unknown as { assigned_at?: string | null }).assigned_at ?? null,
                created_at: a.created_at,
                expires_at: (a as unknown as { expires_at?: string | null }).expires_at ?? null,
              },
              authoritativeNowMs
            );
            return (
              <button
                key={a.id}
                type="button"
                onClick={() => {
                  setSelectedId(a.id);
                  setOutput(null);
                  setBanner(null);
                  setIntegrityNotice(null);
                }}
                className={`template-card w-full p-4 text-left transition ${
                  active
                    ? 'border-[#3583C6] ring-2 ring-[#3583C6]/20'
                    : 'hover:border-border-strong'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-md bg-bg-elevated px-2 py-0.5 font-mono text-[11px] font-semibold uppercase text-text-heading">
                    {a.language}
                  </span>
                  {sub ? (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        sub.status === 'reviewed'
                          ? 'bg-[#EAF4DF] text-[#4C7A2B]'
                          : 'bg-[#E8F2FC] text-[#2D6BA3]'
                      }`}
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      {sub.status === 'reviewed'
                        ? `Graded: ${sub.score ?? 0}/${a.max_score}`
                        : 'Submitted'}
                    </span>
                  ) : lock.isLocked ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                      <Lock className="h-3 w-3" /> Locked / Expired
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700">
                      <Clock className="h-3 w-3" /> {lock.remainingLabel}
                    </span>
                  )}
                </div>
                <p className="mt-2 font-display text-base font-semibold text-text-heading">
                  {a.title}
                </p>
                <div className="mt-2 flex items-center justify-between text-xs text-text-muted">
                  <span>+{a.xp_reward} XP</span>
                  <span className="inline-flex items-center gap-1">
                    {lock.isLocked ? (
                      <>
                        <Lock className="h-3 w-3 text-rose-600" />
                        <span className="text-rose-600">24h window closed</span>
                      </>
                    ) : a.due_date ? (
                      <>
                        <Calendar className="h-3 w-3" />
                        {new Date(a.due_date).toLocaleDateString()}
                      </>
                    ) : (
                      <span>{lock.remainingLabel}</span>
                    )}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        <div
          className="template-card space-y-4 p-5 sm:p-6 lg:col-span-8 select-none"
          onCopy={blockClipboardAction('Copying')}
          onCut={blockClipboardAction('Cutting')}
          onPaste={blockClipboardAction('Pasting')}
          onContextMenu={blockClipboardAction('Right-click menu')}
          onDragStart={blockClipboardAction('Dragging')}
          onDrop={blockClipboardAction('Dropping')}
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle pb-4">
            <div>
              <div className="flex items-center gap-2">
                <ClipboardCheck className="h-5 w-5 text-[#3583C6]" />
                <h2 className="font-display text-xl font-bold text-text-heading">
                  {selected.title}
                </h2>
              </div>
              <p className="mt-1.5 text-sm leading-relaxed text-text-secondary select-none">
                {selected.description}
              </p>
            </div>
            <div className="flex flex-col items-end gap-1.5">
              <span className="rounded-full bg-[#EAF4DF] px-3 py-1 font-mono text-xs font-semibold text-[#4C7A2B]">
                Max {selected.max_score} pts • +{selected.xp_reward} XP
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  selectedLock.isLocked
                    ? 'bg-rose-100 text-rose-700'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {selectedLock.isLocked ? (
                  <>
                    <Lock className="h-3 w-3" /> Locked / Expired (24h limit)
                  </>
                ) : (
                  <>
                    <Clock className="h-3 w-3" /> {selectedLock.remainingLabel}
                  </>
                )}
              </span>
            </div>
          </div>

          {integrityNotice && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900"
            >
              <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600" />
              <span>{integrityNotice}</span>
            </div>
          )}

          {selectedLock.isLocked && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
            >
              <Lock className="h-4 w-4 shrink-0 text-rose-600" />
              <span>
                This assignment locked automatically 24 hours after it was issued. Late or
                day-after-day submissions are blocked on both the interface and server.
              </span>
            </div>
          )}

          {existingSub?.status === 'reviewed' && (
            <div className="rounded-xl border border-[#DCE6C8] bg-[#F5F9EB] p-4 text-sm text-[#2C3A1D] dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200">
              <p className="font-semibold">
                Faculty Review: {existingSub.score ?? 0} / {selected.max_score}
              </p>
              {existingSub.feedback && <p className="mt-1 text-xs">{existingSub.feedback}</p>}
            </div>
          )}

          <div
            className={`relative overflow-hidden rounded-xl border border-border-subtle ${
              selectedLock.isLocked ? 'opacity-70' : ''
            }`}
          >
            {selectedLock.isLocked && (
              <div
                aria-hidden="true"
                className="pointer-events-auto absolute inset-0 z-10 flex items-center justify-center bg-slate-950/20 backdrop-blur-[1px]"
              >
                <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-700 px-3.5 py-1.5 text-xs font-semibold text-white shadow">
                  <Lock className="h-3.5 w-3.5" /> Read-only · 24h Window Expired
                </span>
              </div>
            )}
            <CodeEditor
              language={selected.language}
              value={currentCode}
              onChange={(val) => {
                if (selectedLock.isLocked) return;
                setCodeByAssign((prev) => ({ ...prev, [selected.id]: val }));
              }}
              height="300px"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              {running && (
                <button
                  type="button"
                  onClick={handleStop}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#B42318] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#911C13]"
                >
                  <Square className="h-3 w-3 fill-current" />
                  Stop
                </button>
              )}
              <button
                type="button"
                onClick={handleRun}
                disabled={running}
                className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-bg-subtle px-4 py-2 text-xs font-semibold text-text-heading hover:bg-bg-elevated disabled:opacity-60"
              >
                {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                Run Code
              </button>
              <SpecularButton
                variant="blue"
                size="custom"
                onClick={handleSubmit}
                disabled={submitting || selectedLock.isLocked}
                className="px-5 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : selectedLock.isLocked ? (
                  <Lock className="h-3.5 w-3.5" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                {selectedLock.isLocked
                  ? 'Locked / Expired'
                  : existingSub
                    ? 'Resubmit Assignment'
                    : 'Submit Assignment'}
              </SpecularButton>
            </div>
          </div>

          {banner && (
            <div
              className={`rounded-xl border p-3 text-xs font-medium ${
                banner.ok
                  ? 'border-[#DCE6C8] bg-[#F5F9EB] text-[#2C3A1D]'
                  : 'border-[#B42318]/30 bg-[#FEECEC] text-[#B42318]'
              }`}
            >
              {banner.text}
            </div>
          )}

          {output && (
            <div className="space-y-3 rounded-xl border border-border-subtle bg-[#131C18] p-4 font-mono text-xs text-[#E2E8F0]">
              <p className="text-[10px] uppercase tracking-wider text-slate-400">
                Execution Output
              </p>
              {output.stdout && (
                <pre className="whitespace-pre-wrap">{output.stdout}</pre>
              )}
              {output.codeSense ? (
                <CodeSensePanel report={output.codeSense} />
              ) : (
                <pre className="whitespace-pre-wrap">
                  {output.stderr ? `Error:\n${output.stderr}` : output.stdout ? '' : '(no output)'}
                </pre>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

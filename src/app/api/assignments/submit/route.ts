import { NextResponse } from 'next/server';
import { z } from 'zod';
import { computeAssignmentLock } from '@/lib/assignments/assignment-lock';
import { getAdminDb, getAuthenticatedUser } from '@/lib/firebase/admin';
import { withIdempotency } from '@/lib/resilience/idempotency';
import { verifySameOrigin } from '@/lib/security/request-guard';

const submitSchema = z.object({
  assignmentId: z.string().min(1).max(120),
  sourceCode: z.string().min(1, 'Solution code cannot be empty.').max(30000),
  stdout: z.string().max(20000).optional().default(''),
  stderr: z.string().max(10000).optional().default(''),
});

export async function POST(request: Request) {
  const originError = verifySameOrigin(request);
  if (originError) return originError;

  const user = await getAuthenticatedUser(request);
  const db = getAdminDb();

  if (!db) {
    return NextResponse.json({ error: 'Firebase Admin not configured.' }, { status: 503 });
  }
  if (!user || !user.emailVerified) {
    return NextResponse.json({ error: 'Authentication and email verification required.' }, { status: 401 });
  }

  return withIdempotency(request, `assign-submit:${user.uid}`, async () => {

  const body = await request.json().catch(() => null);
  const parsed = submitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid submission.' },
      { status: 400 }
    );
  }

  const assignRef = db.collection('assignments').doc(parsed.data.assignmentId);
  const assignSnap = await assignRef.get();
  if (!assignSnap.exists || !assignSnap.data()?.published) {
    return NextResponse.json({ error: 'Assignment not found or not published.' }, { status: 404 });
  }

  const assign = assignSnap.data()!;
  const nowMs = Date.now();
  const lock = computeAssignmentLock(
    {
      assigned_at: typeof assign.assigned_at === 'string' ? assign.assigned_at : null,
      created_at: typeof assign.created_at === 'string' ? assign.created_at : null,
      expires_at: typeof assign.expires_at === 'string' ? assign.expires_at : null,
    },
    nowMs
  );

  if (lock.isLocked) {
    return NextResponse.json(
      {
        error:
          'Assignment locked / expired: the 24-hour submission window from when this assignment was issued has ended.',
        locked: true,
        assignedAt: lock.assignedAtIso,
        expiresAt: lock.expiresAtIso,
      },
      { status: 403 }
    );
  }

  const profileSnap = await db.collection('profiles').doc(user.uid).get();
  const profile = profileSnap.exists ? profileSnap.data()! : {};
  const now = new Date(nowMs).toISOString();

  const subDocId = `${parsed.data.assignmentId}__${user.uid}`;
  const submissionData = {
    assignment_id: parsed.data.assignmentId,
    assignment_title: assign.title,
    user_id: user.uid,
    student_name: profile.full_name || user.displayName || 'Student',
    student_roll: profile.roll_number || '',
    language: assign.language,
    source_code: parsed.data.sourceCode,
    stdout: parsed.data.stdout,
    stderr: parsed.data.stderr,
    status: 'submitted',
    score: null,
    feedback: '',
    submitted_at: now,
    reviewed_at: null,
    reviewed_by: null,
  };

  await db.collection('assignment_submissions').doc(subDocId).set(submissionData, { merge: true });

  return NextResponse.json({
    ok: true,
    submission: { id: subDocId, ...submissionData },
  });
  });
}

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { recordAdminAuditLog } from '@/lib/admin/audit';
import { requireAdminApi } from '@/lib/admin/auth';
import { paginateArray, parsePaginationParams } from '@/lib/cache/redis-cache';
import { getAdminDb } from '@/lib/firebase/admin';
import { awardXpIdempotent } from '@/lib/gamification/service';

const assignmentCreateSchema = z.object({
  title: z.string().trim().min(3).max(160),
  course_slug: z.string().trim().default('general'),
  description: z.string().trim().min(5).max(5000),
  language: z.enum(['python', 'javascript', 'html', 'css', 'sql', 'c', 'cpp', 'java']),
  starter_code: z.string().max(15000).default(''),
  due_date: z.string().nullable().optional().default(null),
  xp_reward: z.coerce.number().int().min(10).max(500).default(60),
  max_score: z.coerce.number().int().min(10).max(1000).default(100),
  published: z.boolean().default(true),
});

const patchSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('assignment'),
    id: z.string().min(1),
    title: z.string().trim().min(3).max(160).optional(),
    description: z.string().trim().min(5).max(5000).optional(),
    published: z.boolean().optional(),
    due_date: z.string().nullable().optional(),
    xp_reward: z.coerce.number().int().min(10).max(500).optional(),
    max_score: z.coerce.number().int().min(10).max(1000).optional(),
  }),
  z.object({
    mode: z.literal('review'),
    submissionId: z.string().min(1),
    status: z.enum(['submitted', 'reviewed', 'needs_revision']),
    score: z.coerce.number().int().min(0).max(1000),
    feedback: z.string().trim().max(2000).default(''),
    awardXp: z.boolean().optional().default(true),
  }),
]);

export async function GET(request: Request) {
  const { errorResponse } = await requireAdminApi(request);
  if (errorResponse) return errorResponse;

  const db = getAdminDb()!;
  const [assignSnap, assignSubsSnap, exerciseSubsSnap, profilesSnap] = await Promise.all([
    db.collection('assignments').get(),
    db.collection('assignment_submissions').get(),
    db.collection('exercise_submissions').orderBy('created_at', 'desc').limit(80).get().catch(() => null),
    db.collection('profiles').get(),
  ]);

  const profileMap = new Map<string, Record<string, unknown>>(
    profilesSnap.docs.map((d) => [d.id, d.data() as Record<string, unknown>])
  );

  const assignments = assignSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a: Record<string, unknown>, b: Record<string, unknown>) =>
      String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''))
    );

  const assignmentSubmissions = assignSubsSnap.docs
    .map((d) => {
      const data = d.data();
      const prof = profileMap.get(String(data.user_id ?? ''));
      return {
        id: d.id,
        ...data,
        student_name: data.student_name || prof?.full_name || 'Student',
        student_roll: data.student_roll || prof?.roll_number || '',
      };
    })
    .sort((a: Record<string, unknown>, b: Record<string, unknown>) =>
      String(b.submitted_at ?? '').localeCompare(String(a.submitted_at ?? ''))
    );

  const exerciseSubmissions = (exerciseSubsSnap?.docs ?? []).map((d) => {
    const data = d.data();
    const prof = profileMap.get(String(data.user_id ?? ''));
    return {
      id: d.id,
      ...data,
      student_name: String(prof?.full_name ?? 'Student'),
      student_roll: String(prof?.roll_number ?? ''),
    };
  });

  const { searchParams } = new URL(request.url);
  const { page, pageSize } = parsePaginationParams(searchParams, {
    pageSize: 50,
    maxPageSize: 100,
  });

  const pagedAssignments = paginateArray(assignments, page, pageSize);
  return NextResponse.json({
    assignments: pagedAssignments.items,
    assignmentSubmissions: assignmentSubmissions.slice(0, 100),
    exerciseSubmissions,
    pagination: pagedAssignments.pagination,
  });
}

export async function POST(request: Request) {
  const { admin, errorResponse } = await requireAdminApi(request);
  if (errorResponse || !admin) return errorResponse!;

  const db = getAdminDb()!;
  const body = await request.json().catch(() => null);
  const parsed = assignmentCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid assignment payload.' },
      { status: 400 }
    );
  }

  const now = new Date().toISOString();
  const expiresAt = new Date(Date.parse(now) + 24 * 60 * 60 * 1000).toISOString();
  const added = await db.collection('assignments').add({
    ...parsed.data,
    assigned_at: now,
    expires_at: expiresAt,
    created_by: admin.uid,
    created_at: now,
    updated_at: now,
  });

  await recordAdminAuditLog({
    actor: admin,
    action: 'assignment.create',
    resourceType: 'assignment',
    resourceId: added.id,
    summary: `Created assignment "${parsed.data.title}" (${parsed.data.published ? 'Published' : 'Draft'})`,
  });

  return NextResponse.json({ ok: true, id: added.id });
}

export async function PATCH(request: Request) {
  const { admin, errorResponse } = await requireAdminApi(request);
  if (errorResponse || !admin) return errorResponse!;

  const db = getAdminDb()!;
  const body = await request.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid patch payload.' },
      { status: 400 }
    );
  }

  const now = new Date().toISOString();

  if (parsed.data.mode === 'assignment') {
    const { id, mode: _m, ...updates } = parsed.data;
    void _m;
    await db
      .collection('assignments')
      .doc(id)
      .set({ ...updates, updated_at: now }, { merge: true });

    await recordAdminAuditLog({
      actor: admin,
      action: 'assignment.update',
      resourceType: 'assignment',
      resourceId: id,
      summary: `Updated assignment ${id}`,
      metadata: updates,
    });
    return NextResponse.json({ ok: true });
  }

  const { submissionId, status, score, feedback, awardXp } = parsed.data;
  const subRef = db.collection('assignment_submissions').doc(submissionId);
  const subSnap = await subRef.get();
  if (!subSnap.exists) {
    return NextResponse.json({ error: 'Submission not found.' }, { status: 404 });
  }

  const subData = subSnap.data()!;
  await subRef.set(
    {
      status,
      score,
      feedback,
      reviewed_at: now,
      reviewed_by: admin.displayName,
    },
    { merge: true }
  );

  if (awardXp && status === 'reviewed' && subData.assignment_id && subData.user_id) {
    const assignSnap = await db.collection('assignments').doc(String(subData.assignment_id)).get();
    const xpReward = Number(assignSnap.data()?.xp_reward ?? 60);
    await awardXpIdempotent({
      userId: String(subData.user_id),
      amount: xpReward,
      sourceType: 'exercise',
      sourceRef: `assignment:${subData.assignment_id}`,
      idempotencyKey: `assignment-review:${subData.assignment_id}:${subData.user_id}`,
    });
  }

  await recordAdminAuditLog({
    actor: admin,
    action: 'assignment.review',
    resourceType: 'assignment_submission',
    resourceId: submissionId,
    summary: `Reviewed submission ${submissionId} (${status}, score: ${score})`,
  });

  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const { admin, errorResponse } = await requireAdminApi(request);
  if (errorResponse || !admin) return errorResponse!;

  const db = getAdminDb()!;
  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id');
  if (!id) {
    return NextResponse.json({ error: 'Missing assignment id.' }, { status: 400 });
  }

  await db.collection('assignments').doc(id).delete();
  await recordAdminAuditLog({
    actor: admin,
    action: 'assignment.delete',
    resourceType: 'assignment',
    resourceId: id,
    summary: `Deleted assignment ${id}`,
  });

  return NextResponse.json({ ok: true });
}

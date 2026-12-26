import { redirect } from 'next/navigation';
import { AcademyPageFrame } from '@/components/shared/layout/AcademyPageFrame';
import { StudentAssignmentsClient } from '@/app/assignments/StudentAssignmentsClient';
import { getAdminDb, getAuthenticatedUser } from '@/lib/firebase/admin';
import type { AdminAssignment, AssignmentSubmissionRecord } from '@/types/database';

export const dynamic = 'force-dynamic';

export default async function AssignmentsPage() {
  const user = await getAuthenticatedUser();
  if (!user) redirect('/login?next=/assignments');

  const db = getAdminDb();
  let assignments: AdminAssignment[] = [];
  const initialSubmissions: Record<string, AssignmentSubmissionRecord> = {};

  if (db) {
    const [assignSnap, subSnap] = await Promise.all([
      db.collection('assignments').where('published', '==', true).get(),
      db.collection('assignment_submissions').where('user_id', '==', user.uid).get(),
    ]);

    assignments = assignSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<AdminAssignment, 'id'>) }))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    for (const d of subSnap.docs) {
      const data = d.data() as Omit<AssignmentSubmissionRecord, 'id'>;
      initialSubmissions[data.assignment_id] = { id: d.id, ...data };
    }
  }

  return (
    <AcademyPageFrame>
      <StudentAssignmentsClient
        assignments={assignments}
        initialSubmissions={initialSubmissions}
        serverNowIso={new Date().toISOString()}
      />
    </AcademyPageFrame>
  );
}

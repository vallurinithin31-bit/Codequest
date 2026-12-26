import { cache } from 'react';
import { getPublishedCoursesLive } from '@/lib/courses/repository';
import { calculateLevelFromXp, COLLEGE_CODE } from '@/lib/constants/academy';
import { getAdminDb, getAuthenticatedUser } from '@/lib/firebase/admin';
import type { StudentProfile } from '@/types/database';

export interface StudentDashboardData {
  profile: StudentProfile | null;
  totalXp: number;
  levelInfo: ReturnType<typeof calculateLevelFromXp>;
  currentStreak: number;
  longestStreak: number;
  completedLessonsCount: number;
  totalPublishedLessons: number;
  overallProgressPercent: number;
  estimatedMinutesLearned: number;
  coursesInProgress: {
    slug: string;
    title: string;
    completedLessons: number;
    totalLessons: number;
    nextLessonSlug: string;
    nextLessonTitle: string;
    status: 'enrolled' | 'in_progress' | 'completed';
    timeSpentMinutes: number;
  }[];
  pendingAssignments: {
    id: string;
    title: string;
    description: string;
    language: string;
    dueDate: string | null;
    xpReward: number;
    maxScore: number;
  }[];
  assignmentScores: {
    id: string;
    title: string;
    language: string;
    status: string;
    score: number | null;
    maxScore: number;
  }[];
  dailyScores: {
    date: string;
    label: string;
    xp: number;
  }[];
  recommendedNextLesson: {
    courseSlug: string;
    courseTitle: string;
    lessonSlug: string;
    lessonTitle: string;
    reason: string;
  } | null;
  skills: { topic: string; proficiency_score: number }[];
  recentAchievements: { achievement_slug: string; earned_at: string }[];
  projectsInProgress: { project_slug: string; status: string }[];
  roadmapItems: {
    course_slug: string;
    title: string;
    level: string;
    status: string;
    recommendation_reason: string;
    sort_order: number;
  }[];
  hasCompletedAssessment: boolean;
  hasStartedCourse: boolean;
  latestAssessmentId: string | null;
  certificates: {
    certificate_code: string;
    course_slug: string;
    course_title: string;
    issued_at: string;
  }[];
}

export const loadStudentDashboardData = cache(async (): Promise<StudentDashboardData | null> => {
  const user = await getAuthenticatedUser();
  const db = getAdminDb();
  if (!user || !db) return null;

  const safe = <T,>(promise: Promise<T>): Promise<T | null> =>
    promise.catch(() => null);

  const [
    profileSnap,
    xpSnap,
    streakSnap,
    progressSnap,
    skillsSnap,
    badgesSnap,
    projectsSnap,
    attemptsSnap,
    certsSnap,
    exploredSnap,
    assignmentsSnap,
    assignmentSubsSnap,
    publishedCourses,
  ] = await Promise.all([
    safe(db.collection('profiles').doc(user.uid).get()),
    safe(db.collection('xp_transactions').where('user_id', '==', user.uid).get()),
    safe(db.collection('learning_streaks').doc(user.uid).get()),
    safe(db.collection('lesson_progress').doc(user.uid).collection('lessons').get()),
    safe(db.collection('student_skills').doc(user.uid).get()),
    safe(
      db
        .collection('student_achievements')
        .doc(user.uid)
        .collection('badges')
        .orderBy('earned_at', 'desc')
        .limit(6)
        .get()
    ),
    safe(db.collection('student_projects').doc(user.uid).collection('projects').get()),
    safe(
      db
        .collection('assessment_attempts')
        .where('user_id', '==', user.uid)
        .orderBy('created_at', 'desc')
        .limit(1)
        .get()
    ),
    safe(db.collection('certificates').where('user_id', '==', user.uid).get()),
    safe(db.collection('saved_code').doc(`explored_course_${user.uid}`).get()),
    safe(db.collection('assignments').where('published', '==', true).get()),
    safe(db.collection('assignment_submissions').where('user_id', '==', user.uid).get()),
    getPublishedCoursesLive(),
  ]);

  // If Firestore read failed (e.g. quota exceeded), avoid falsely redirecting
  // an authenticated user to /complete-profile by providing a graceful fallback.
  const nowIso = new Date().toISOString();
  const profile: StudentProfile | null =
    profileSnap === null
      ? {
          id: user.uid,
          college_code: COLLEGE_CODE,
          full_name: user.displayName || user.email.split('@')[0] || 'CodeQuest Student',
          roll_number: 'STUDENT',
          branch: 'Computer Science and Engineering (CSE)',
          year_of_study: 1,
          role: 'student',
          avatar_seed: 'pixel-cadet',
          bio: '',
          experience_level: 'beginner',
          career_goal: '',
          learning_goals: [],
          leaderboard_opt_in: false,
          onboarding_completed: true,
          email_verified_at: user.emailVerified ? nowIso : null,
          created_at: nowIso,
          updated_at: nowIso,
        }
      : profileSnap.exists
        ? ({ id: user.uid, ...profileSnap.data() } as StudentProfile)
        : null;

  const totalXp = xpSnap ? xpSnap.docs.reduce((sum, d) => sum + (d.data().amount ?? 0), 0) : 0;
  const levelInfo = calculateLevelFromXp(totalXp);

  const streak = streakSnap && streakSnap.exists ? streakSnap.data()! : {};
  const progressRows = progressSnap ? progressSnap.docs.map((d) => d.data()) : [];

  const totalPublishedLessons = publishedCourses.reduce((acc, c) => acc + c.lessons.length, 0);

  const completedMap = new Set(
    progressRows
      .filter((r) => r.status === 'completed')
      .map((r) => `${r.course_slug}:${r.lesson_slug}`)
  );
  const startedCourseSlugs = new Set(progressRows.map((r) => r.course_slug as string));

  const coursesInProgress: StudentDashboardData['coursesInProgress'] = [];
  for (const course of publishedCourses) {
    const completedInCourse = course.lessons.filter((l) =>
      completedMap.has(`${course.slug}:${l.slug}`)
    ).length;

    if (startedCourseSlugs.has(course.slug) || completedInCourse > 0) {
      const nextLesson =
        course.lessons.find((l) => !completedMap.has(`${course.slug}:${l.slug}`)) ??
        course.lessons[0];
      const courseSeconds = progressRows
        .filter((r) => r.course_slug === course.slug)
        .reduce((sum, r) => sum + (Number(r.time_spent_seconds ?? 0)), 0);
      const isCompleted = course.lessons.length > 0 && completedInCourse >= course.lessons.length;
      coursesInProgress.push({
        slug: course.slug,
        title: course.title,
        completedLessons: completedInCourse,
        totalLessons: course.lessons.length,
        nextLessonSlug: nextLesson.slug,
        nextLessonTitle: nextLesson.title,
        status: isCompleted ? 'completed' : 'in_progress',
        timeSpentMinutes: Math.max(0, Math.round(courseSeconds / 60)),
      });
    }
  }

  const roadmapItems: StudentDashboardData['roadmapItems'] = [];

  const exploredCourseSlug =
    exploredSnap && exploredSnap.exists && typeof exploredSnap.data()?.course_slug === 'string'
      ? (exploredSnap.data()!.course_slug as string)
      : null;

  const hasStartedCourse = Boolean(
    exploredCourseSlug ||
      progressRows.length > 0 ||
      (certsSnap && !certsSnap.empty)
  );

  let recommendedNextLesson: StudentDashboardData['recommendedNextLesson'] = null;
  if (coursesInProgress.length > 0) {
    const active = coursesInProgress[0];
    recommendedNextLesson = {
      courseSlug: active.slug,
      courseTitle: active.title,
      lessonSlug: active.nextLessonSlug,
      lessonTitle: active.nextLessonTitle,
      reason: 'Continue your active course in progress',
    };
  }

  if (!recommendedNextLesson && exploredCourseSlug) {
    const exploredCourse = publishedCourses.find((c) => c.slug === exploredCourseSlug);
    if (exploredCourse?.lessons[0]) {
      const nextLesson =
        exploredCourse.lessons.find((l) => !completedMap.has(`${exploredCourse.slug}:${l.slug}`)) ??
        exploredCourse.lessons[0];
      recommendedNextLesson = {
        courseSlug: exploredCourse.slug,
        courseTitle: exploredCourse.title,
        lessonSlug: nextLesson.slug,
        lessonTitle: nextLesson.title,
        reason: 'Continue the course you explored',
      };
    }
  }

  if (!recommendedNextLesson && publishedCourses[0]?.lessons[0]) {
    const firstCourse = publishedCourses[0];
    recommendedNextLesson = {
      courseSlug: firstCourse.slug,
      courseTitle: firstCourse.title,
      lessonSlug: firstCourse.lessons[0].slug,
      lessonTitle: firstCourse.lessons[0].title,
      reason: 'Recommended starter lesson',
    };
  }

  const completedLessonsCount = completedMap.size;
  const overallProgressPercent =
    totalPublishedLessons > 0
      ? Math.round((completedLessonsCount / totalPublishedLessons) * 100)
      : 0;

  const recordedSeconds = progressRows.reduce(
    (sum, r) => sum + (r.time_spent_seconds ?? 0),
    0
  );
  const completedLessonMinutesFallback = publishedCourses
    .flatMap((c) => c.lessons.map((l) => ({ key: `${c.slug}:${l.slug}`, mins: l.estimated_minutes })))
    .filter((item) => completedMap.has(item.key))
    .reduce((sum, item) => sum + item.mins, 0);

  const estimatedMinutesLearned = Math.max(
    Math.round(recordedSeconds / 60),
    completedLessonMinutesFallback
  );

  const skillsObj = skillsSnap && skillsSnap.exists ? (skillsSnap.data()?.topics ?? []) : [];

  // Build authoritative assignment lists for the restored My Learning dashboard
  const subByAssignId = new Map<string, Record<string, unknown>>();
  for (const d of assignmentSubsSnap?.docs ?? []) {
    const row = d.data() as Record<string, unknown>;
    if (typeof row.assignment_id === 'string') {
      subByAssignId.set(row.assignment_id, row);
    }
  }

  const publishedAssignDocs: Array<Record<string, unknown> & { id: string }> = (
    assignmentsSnap?.docs ?? []
  ).map((d) => ({
    id: d.id,
    ...(d.data() as Record<string, unknown>),
  }));

  const pendingAssignments: StudentDashboardData['pendingAssignments'] = publishedAssignDocs
    .filter((a) => !subByAssignId.has(a.id))
    .map((a) => ({
      id: a.id,
      title: String(a.title ?? 'Assignment'),
      description: String(a.description ?? ''),
      language: String(a.language ?? 'python'),
      dueDate: typeof a.due_date === 'string' ? a.due_date : null,
      xpReward: Number(a.xp_reward ?? 0),
      maxScore: Number(a.max_score ?? 100),
    }));

  const assignmentScores: StudentDashboardData['assignmentScores'] = publishedAssignDocs.map(
    (a) => {
      const sub = subByAssignId.get(a.id);
      return {
        id: a.id,
        title: String(a.title ?? 'Assignment'),
        language: String(a.language ?? 'python'),
        status: String(sub?.status ?? 'pending'),
        score: typeof sub?.score === 'number' ? sub.score : null,
        maxScore: Number(a.max_score ?? 100),
      };
    }
  );

  // Build real 7-day daily XP tracker
  const xpByDay = new Map<string, number>();
  for (const d of xpSnap?.docs ?? []) {
    const row = d.data() as Record<string, unknown>;
    const createdAt = typeof row.created_at === 'string' ? row.created_at : '';
    const dayKey = createdAt.slice(0, 10);
    if (dayKey) {
      xpByDay.set(dayKey, (xpByDay.get(dayKey) ?? 0) + Number(row.amount ?? 0));
    }
  }
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dailyScores: StudentDashboardData['dailyScores'] = [];
  for (let offset = 6; offset >= 0; offset--) {
    const dt = new Date(Date.now() - offset * 24 * 60 * 60 * 1000);
    const isoDate = dt.toISOString().slice(0, 10);
    dailyScores.push({
      date: isoDate,
      label: offset === 0 ? 'Today' : dayNames[dt.getUTCDay()],
      xp: xpByDay.get(isoDate) ?? 0,
    });
  }

  return {
    profile,
    totalXp,
    levelInfo,
    currentStreak: streak.current_streak ?? 0,
    longestStreak: streak.longest_streak ?? 0,
    completedLessonsCount,
    totalPublishedLessons,
    overallProgressPercent,
    estimatedMinutesLearned,
    coursesInProgress,
    pendingAssignments,
    assignmentScores,
    dailyScores,
    recommendedNextLesson,
    skills: skillsObj,
    recentAchievements: badgesSnap
      ? badgesSnap.docs.map((d) => ({
          achievement_slug: d.data().achievement_slug,
          earned_at: d.data().earned_at,
        }))
      : [],
    projectsInProgress: projectsSnap
      ? projectsSnap.docs
          .map((d) => ({
            project_slug: d.data().project_slug as string,
            status: d.data().status as string,
          }))
          .filter((p) => p.status !== 'completed')
      : [],
    roadmapItems,
    hasCompletedAssessment: Boolean(attemptsSnap && !attemptsSnap.empty),
    hasStartedCourse,
    latestAssessmentId: attemptsSnap && !attemptsSnap.empty ? attemptsSnap.docs[0].id : null,
    certificates: certsSnap
      ? certsSnap.docs.map((d) => ({
          certificate_code: d.data().certificate_code,
          course_slug: d.data().course_slug,
          course_title: d.data().course_title,
          issued_at: d.data().issued_at,
        }))
      : [],
  };
});

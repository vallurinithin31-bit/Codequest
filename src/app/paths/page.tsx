import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  ChevronRight,
  ClipboardList,
  Clock,
  Code2,
  Compass,
  Flame,
  Rocket,
  Sparkles,
  Target,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { AcademyPageFrame } from '@/components/shared/layout/AcademyPageFrame';
import { DailyChallengeCard } from '@/app/paths/DailyChallengeCard';
import { SpecularButton } from '@/components/shared/ui/SpecularButton';
import { getTodaysDailyChallenge } from '@/data/achievements';
import { loadStudentDashboardData } from '@/lib/dashboard/loader';
import { isFirebaseAdminConfigured, isFirebaseConfigured } from '@/lib/firebase/config';

export const dynamic = 'force-dynamic';

export default async function MyLearningPage() {
  if (!isFirebaseConfigured() || !isFirebaseAdminConfigured()) {
    return (
      <AcademyPageFrame>
        <div className="rounded-xl border border-[#9A6700]/30 bg-[#FEF7E6] p-6">
          <h1 className="font-display text-xl font-bold text-[#9A6700]">Firebase Admin Setup Required</h1>
          <p className="mt-2 text-sm text-text-secondary">
            To enable server-verified student learning pages and Firestore persistence, add{' '}
            <code>FIREBASE_CLIENT_EMAIL</code> and <code>FIREBASE_PRIVATE_KEY</code> (or{' '}
            <code>GOOGLE_APPLICATION_CREDENTIALS</code>) to <code>.env.local</code>.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link
              href="/courses"
              className="rounded-lg bg-[#2D6BA3] px-4 py-2 text-xs font-semibold text-white hover:bg-[#215382]"
            >
              Browse Courses
            </Link>
            <Link
              href="/playground"
              className="rounded-xl border border-border-subtle bg-bg-secondary px-4 py-2 text-xs font-semibold"
            >
              Open Coding Playground
            </Link>
          </div>
        </div>
      </AcademyPageFrame>
    );
  }

  const data = await loadStudentDashboardData();
  if (!data) {
    redirect('/login');
  }
  if (!data.profile) {
    redirect('/complete-profile');
  }

  const dailyChallenge = getTodaysDailyChallenge();
  const profile = data.profile;
  const continueHref = data.recommendedNextLesson
    ? `/courses/${data.recommendedNextLesson.courseSlug}/lessons/${data.recommendedNextLesson.lessonSlug}`
    : '/courses';
  const formatStudyTime = (mins: number) => {
    if (mins < 60) return `${mins} min`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `${h} hr ${m} min` : `${h} hr`;
  };

  // Next streak milestone (7 -> 14 -> 30 -> 60 -> 100 days)
  const streakMilestones = [7, 14, 30, 60, 100];
  const nextMilestone =
    streakMilestones.find((m) => data.currentStreak < m) ??
    Math.ceil((data.currentStreak + 1) / 50) * 50;
  const milestonePct = Math.min(100, Math.round((data.currentStreak / nextMilestone) * 100));

  // Skill Assessment score ring & recommended topics (real student data)
  const overallSkillScore =
    data.skills.length > 0
      ? Math.round(
          data.skills.reduce((sum, s) => sum + Number(s.proficiency_score ?? 0), 0) /
            data.skills.length
        )
      : data.overallProgressPercent;
  const ringRadius = 40;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset =
    ringCircumference - (Math.min(100, Math.max(0, overallSkillScore)) / 100) * ringCircumference;
  const recommendedTopics =
    data.skills.length > 0
      ? [...data.skills]
          .sort((a, b) => a.proficiency_score - b.proficiency_score)
          .slice(0, 3)
          .map((s) => s.topic)
      : ['Data Structures', 'Functions', 'Loops & Logic'];

  // Daily XP Score chart stats (last 7 days) & Assignment Scores summary
  const todayXpScore = data.dailyScores[data.dailyScores.length - 1]?.xp ?? 0;
  const maxDailyXp = Math.max(10, ...data.dailyScores.map((d) => d.xp));
  const gradedAssignments = data.assignmentScores.filter(
    (a) => a.status === 'reviewed' && typeof a.score === 'number'
  );
  const avgAssignmentPct =
    gradedAssignments.length > 0
      ? Math.round(
          gradedAssignments.reduce(
            (sum, a) => sum + (a.maxScore > 0 ? ((a.score ?? 0) / a.maxScore) * 100 : 0),
            0
          ) / gradedAssignments.length
        )
      : null;

  return (
    <AcademyPageFrame>
      <div className="space-y-6">
        {/* Top Row: Welcome Hero Banner (8 cols) + Your Progress Card (4 cols) */}
        <section className="grid gap-5 lg:grid-cols-12">
          <div className="luminous-student-banner relative flex min-w-0 flex-col justify-between overflow-hidden p-5 text-white sm:p-7 lg:col-span-8">
            {/* Layered Luminous Midnight-to-Cobalt Curves + Fluted Glass Sheen */}
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
              <svg
                viewBox="0 0 900 500"
                preserveAspectRatio="none"
                className="h-full w-full opacity-95"
                fill="none"
              >
                <defs>
                  <radialGradient id="lum-base" cx="0%" cy="100%" r="115%">
                    <stop offset="0%" stopColor="#071535" />
                    <stop offset="48%" stopColor="#040d24" />
                    <stop offset="100%" stopColor="#020612" />
                  </radialGradient>
                  <linearGradient id="lum-arc-1" x1="15%" y1="95%" x2="92%" y2="8%">
                    <stop offset="0%" stopColor="#0b2a6d" stopOpacity="0.88" />
                    <stop offset="55%" stopColor="#1d4ed8" stopOpacity="0.82" />
                    <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.48" />
                  </linearGradient>
                  <linearGradient id="lum-arc-2" x1="20%" y1="100%" x2="88%" y2="22%">
                    <stop offset="0%" stopColor="#1d4ed8" stopOpacity="0.9" />
                    <stop offset="50%" stopColor="#0284c7" stopOpacity="0.85" />
                    <stop offset="100%" stopColor="#7dd3fc" stopOpacity="0.6" />
                  </linearGradient>
                  <linearGradient id="lum-arc-3" x1="10%" y1="100%" x2="72%" y2="45%">
                    <stop offset="0%" stopColor="#e0f2fe" stopOpacity="0.92" />
                    <stop offset="45%" stopColor="#60a5fa" stopOpacity="0.72" />
                    <stop offset="100%" stopColor="#1d4ed8" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <rect width="900" height="500" fill="url(#lum-base)" />
                <path
                  d="M250 500C260 290 420 95 720 -20H900V500H250Z"
                  fill="url(#lum-arc-1)"
                />
                <path
                  d="M390 500C405 320 535 155 815 15L900 0V500H390Z"
                  fill="url(#lum-arc-2)"
                />
                <path
                  d="M545 500C565 360 675 235 900 135V500H545Z"
                  fill="url(#lum-arc-3)"
                  opacity="0.75"
                />
                <ellipse cx="780" cy="435" rx="250" ry="180" fill="#60a5fa" opacity="0.28" />
                <ellipse cx="835" cy="460" rx="150" ry="110" fill="#e0f2fe" opacity="0.32" />
              </svg>
              <div className="luminous-student-flutes absolute inset-0 opacity-75" />
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(90deg, rgba(2,8,24,0.68) 0%, rgba(4,14,38,0.38) 54%, rgba(12,38,94,0.12) 100%)',
                }}
              />
            </div>

            <div className="relative z-10">
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="font-display text-2xl font-bold text-white drop-shadow-[0_2px_10px_rgba(2,6,23,0.45)] sm:text-[32px] sm:leading-tight">
                  Welcome, {profile.full_name}!
                </h1>
                <span className="inline-flex items-center rounded-full border border-white/25 bg-white/10 px-3 py-1 font-mono text-xs font-bold tracking-wider text-sky-100 shadow-sm backdrop-blur-md">
                  Roll No: {profile.roll_number}
                </span>
              </div>
              <p className="mt-2 max-w-xl text-sm font-normal text-slate-100/90 sm:text-[15px]">
                Keep learning. Build amazing projects. Track your courses, exams, and coding practice in one place.
              </p>
              <p className="mt-1 text-xs font-medium text-sky-200/85">
                {profile.branch} • Year {profile.year_of_study} • Level {data.levelInfo.level} ({data.levelInfo.title})
              </p>

              <div className="mt-5 flex flex-wrap items-center gap-3">
                <SpecularButton
                  variant="blue"
                  size="custom"
                  href="/courses"
                  className="px-5 py-2.5 text-sm font-semibold"
                >
                  Start Learning <ArrowRight className="h-4 w-4" />
                </SpecularButton>
                <Link
                  href="/assessment"
                  className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white backdrop-blur-md transition hover:border-white/40 hover:bg-white/20"
                >
                  <Compass className="h-4 w-4 text-sky-300" />
                  {data.hasCompletedAssessment ? 'Retake Skill Assessment' : 'Take Skill Assessment'}
                </Link>
              </div>
            </div>

            {!data.hasCompletedAssessment && (
              <div className="relative z-10 mt-5 flex flex-col justify-between gap-3 rounded-2xl border border-white/20 bg-[#05122b]/55 p-4 backdrop-blur-md sm:flex-row sm:items-center">
                <div className="flex items-start gap-3">
                  <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-sky-300" />
                  <div>
                    <h2 className="text-sm font-semibold text-white">
                      Start with your skill assessment or jump into a course
                    </h2>
                    <p className="mt-0.5 text-xs text-sky-100/80">
                      Takes ~5 minutes in locked exam mode and evaluates your current programming level.
                    </p>
                  </div>
                </div>
                <SpecularButton
                  variant="blue"
                  size="custom"
                  href="/assessment"
                  className="shrink-0 px-4 py-2 text-xs font-semibold"
                >
                  Begin <ArrowRight className="h-3.5 w-3.5" />
                </SpecularButton>
              </div>
            )}
          </div>

          <div className="template-sidebar-promo flex min-w-0 flex-col items-center justify-center p-6 text-center lg:col-span-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/90 text-[#3583C6] shadow-sm">
              <Rocket className="h-7 w-7" />
            </div>
            <h2 className="mt-4 font-display text-lg font-bold text-text-heading">
              Your Learning Journey Awaits!
            </h2>
            <SpecularButton
              variant="blue"
              size="custom"
              href={continueHref}
              className="mt-5 w-full max-w-[220px] px-5 py-2.5 text-sm font-semibold"
            >
              Continue Learning →
            </SpecularButton>

            <div className="mt-5 w-full max-w-[240px] border-t border-border-subtle pt-3 text-left">
              <div className="flex items-center justify-between text-[11px] font-medium text-text-secondary">
                <span>Next Milestone: {nextMilestone} Days</span>
                <span className="font-mono text-text-heading">{data.currentStreak}d</span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-bg-subtle">
                <div
                  className="template-progress-fill h-full rounded-full transition-all"
                  style={{ width: `${milestonePct}%` }}
                />
              </div>
            </div>
          </div>
        </section>

        {/* Core KPI Grid (Template Pastel Circular Icon Badges) */}
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="template-card flex items-center gap-4 p-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#E8F2FC] text-[#3583C6]">
              <Zap className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-display text-xl font-bold text-text-heading">{data.totalXp} XP</p>
              <p className="truncate text-xs text-text-muted">
                Lv.{data.levelInfo.level} • {data.levelInfo.xpToNextLevel} XP to next
              </p>
            </div>
          </div>

          <div className="template-card flex items-center gap-4 p-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#EAF1FB] text-[#3583C6]">
              <Flame className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-display text-xl font-bold text-text-heading">
                {data.currentStreak} {data.currentStreak === 1 ? 'day' : 'days'}
              </p>
              <p className="truncate text-xs text-text-muted">
                Longest: {data.longestStreak} {data.longestStreak === 1 ? 'day' : 'days'}
              </p>
            </div>
          </div>

          <div className="template-card flex items-center gap-4 p-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#EAF4DF] text-[#4C7A2B]">
              <BookOpen className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-display text-xl font-bold text-text-heading">
                {data.overallProgressPercent}%
              </p>
              <p className="truncate text-xs text-text-muted">
                Curriculum Progress ({data.completedLessonsCount}/{data.totalPublishedLessons})
              </p>
            </div>
          </div>

          <div className="template-card flex items-center gap-4 p-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#E8F2FC] text-[#2B6BA3]">
              <Clock className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-display text-xl font-bold text-text-heading">
                {formatStudyTime(data.estimatedMinutesLearned)}
              </p>
              <p className="truncate text-xs text-text-muted">Study Time</p>
            </div>
          </div>
        </section>

        {/* Assignment Highlight Box (shown whenever published assignments are pending) */}
        {data.pendingAssignments.length > 0 && (
          <section
            aria-label="Active Assignments"
            className="rounded-2xl border-2 border-[#2D6BA3]/45 bg-gradient-to-r from-[#EBF4FF] via-[#F4F8FF] to-[#FFFBEB] p-5 shadow-sm dark:border-[#38BDF8]/40 dark:from-[#0F2442] dark:via-[#122645] dark:to-[#1F2430]"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1D4ED8] text-white shadow-sm">
                  <ClipboardList className="h-5 w-5" />
                </span>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wider text-[#92400E]">
                      New Assignment
                    </span>
                    <span className="text-xs font-semibold text-[#1D4ED8] dark:text-sky-300">
                      {data.pendingAssignments.length} pending
                    </span>
                  </div>
                  <h2 className="mt-0.5 font-display text-lg font-bold text-text-heading">
                    You have active assignments to complete
                  </h2>
                </div>
              </div>
              <Link
                href="/assignments"
                className="inline-flex items-center gap-1.5 rounded-full bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[#0D2558]"
              >
                View All Assignments <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {data.pendingAssignments.slice(0, 3).map((a) => (
                <div
                  key={a.id}
                  className="flex flex-col justify-between rounded-xl border border-[#BFDBFE] bg-white/95 p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900/75"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded bg-[#E8F2FC] px-2 py-0.5 font-mono text-[10.5px] font-semibold uppercase text-[#1D4ED8] dark:bg-slate-800 dark:text-sky-300">
                        {a.language}
                      </span>
                      {a.xpReward > 0 && (
                        <span className="text-[11px] font-semibold text-[#92400E] dark:text-amber-300">
                          +{a.xpReward} XP
                        </span>
                      )}
                    </div>
                    <h3 className="mt-2 font-display text-sm font-bold text-text-heading">
                      {a.title}
                    </h3>
                    {a.description && (
                      <p className="mt-1 line-clamp-2 text-xs text-text-secondary">
                        {a.description}
                      </p>
                    )}
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-border-subtle pt-2.5">
                    <span className="text-[11px] text-text-muted">
                      {a.dueDate ? `Due: ${a.dueDate}` : 'Open submission'}
                    </span>
                    <Link
                      href="/assignments"
                      className="text-xs font-semibold text-[#1D4ED8] hover:underline dark:text-sky-300"
                    >
                      Open →
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 1. Your Course Progress (Full-Width Strip, Zero Gaps) */}
        {data.coursesInProgress.length > 0 && (
          <section aria-label="Your Course Progress" className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="inline-flex items-center gap-2 font-display text-lg font-bold text-text-heading">
                <BarChart3 className="h-5 w-5 text-[#2D6BA3]" />
                Your Course Progress
              </h2>
              <Link
                href="/courses"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:underline"
              >
                View All <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {data.coursesInProgress.slice(0, 4).map((c) => {
                const pct =
                  c.totalLessons > 0
                    ? Math.round((c.completedLessons / c.totalLessons) * 100)
                    : 0;
                const isCompleted = c.status === 'completed';
                return (
                  <Link
                    key={`strip-${c.slug}`}
                    href={
                      isCompleted
                        ? `/courses/${c.slug}`
                        : `/courses/${c.slug}/lessons/${c.nextLessonSlug}`
                    }
                    className="template-card group flex flex-col justify-between p-4 transition hover:-translate-y-0.5 hover:shadow-md"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-bg-elevated text-[#2D6BA3]">
                          <Code2 className="h-5 w-5" />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-display text-sm font-bold text-text-heading">
                            {c.title}
                          </p>
                          <p className="truncate text-[11px] text-text-muted">
                            {isCompleted ? 'Completed' : `${c.completedLessons}/${c.totalLessons} lessons`}
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-text-muted transition group-hover:translate-x-0.5 group-hover:text-[#1D4ED8]" />
                    </div>
                    <div className="mt-4 flex items-center gap-2.5">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-bg-subtle">
                        <div
                          className={`h-full rounded-full ${
                            isCompleted ? 'bg-[#4C7A2B]' : 'template-progress-fill'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="font-mono text-xs font-bold text-text-heading tabular-nums">
                        {pct}%
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        )}

        {/* 2. Enrolled & Started Courses (Full-Width, Zero Gaps) */}
        <section className="rounded-xl border border-border-subtle bg-bg-secondary p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-[20px] font-semibold text-text-primary">
              Enrolled &amp; Started Courses
            </h2>
            <Link href="/courses" className="text-xs font-semibold text-[#2D6BA3] hover:underline dark:text-emerald-300">
              Explore catalog
            </Link>
          </div>
          {data.coursesInProgress.length === 0 ? (
            <p className="mt-3 text-sm text-text-muted">
              You have not enrolled in or started a course yet. Click{' '}
              <Link href="/courses" className="font-semibold text-[#2D6BA3] underline dark:text-[#4ADE80]">
                Start Learning
              </Link>{' '}
              to explore the Course Catalog.
            </p>
          ) : (
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {data.coursesInProgress.map((c) => {
                const pct =
                  c.totalLessons > 0
                    ? Math.round((c.completedLessons / c.totalLessons) * 100)
                    : 0;
                const isCompleted = c.status === 'completed';
                return (
                  <div
                    key={c.slug}
                    className="rounded-xl border border-border-subtle bg-bg-primary p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/courses/${c.slug}`}
                          className="font-display text-sm font-semibold text-text-primary hover:text-[#2D6BA3] dark:hover:text-[#4ADE80]"
                        >
                          {c.title}
                        </Link>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                            isCompleted
                              ? 'bg-[#EAF4DF] text-[#3B6B1E]'
                              : 'bg-[#E8F2FC] text-[#1D4ED8]'
                          }`}
                        >
                          {isCompleted ? 'Completed' : 'In Progress'}
                        </span>
                      </div>
                      <span className="font-mono text-xs text-text-muted">
                        {c.completedLessons}/{c.totalLessons} lessons ({pct}%)
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-bg-subtle">
                      <div
                        className={`h-full rounded-full ${
                          isCompleted ? 'bg-[#4C7A2B]' : 'bg-[#2D6BA3]'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-text-muted">
                        Study time: {formatStudyTime(c.timeSpentMinutes)}
                      </span>
                      <Link
                        href={
                          isCompleted
                            ? `/courses/${c.slug}`
                            : `/courses/${c.slug}/lessons/${c.nextLessonSlug}`
                        }
                        className="text-xs font-semibold text-[#2D6BA3] hover:underline dark:text-[#4ADE80]"
                      >
                        {isCompleted ? 'Review Course →' : `Resume: ${c.nextLessonTitle} →`}
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 3. Skill Assessment & Daily Coding Mission (Balanced Equal-Height Row) */}
        <section className="grid items-stretch gap-6 lg:grid-cols-12">
          {/* Skill Assessment Card */}
          <div className="template-card flex min-w-0 flex-col justify-between p-5 lg:col-span-6">
            <div>
              <h2 className="inline-flex items-center gap-2 font-display text-lg font-bold text-text-heading">
                <Target className="h-5 w-5 text-[#1D4ED8]" />
                Skill Assessment
              </h2>
              <p className="mt-1 text-sm text-text-secondary">
                Strengthen your weak topics and level up! Questions randomize on every attempt.
              </p>

              <div className="mt-5 flex flex-wrap items-center gap-6">
                {/* Circular Score Ring */}
                <div className="relative flex h-24 w-24 shrink-0 items-center justify-center">
                  <svg className="h-24 w-24 -rotate-90" viewBox="0 0 100 100" aria-hidden="true">
                    <circle
                      cx="50"
                      cy="50"
                      r={ringRadius}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="9"
                      className="text-bg-subtle"
                    />
                    <circle
                      cx="50"
                      cy="50"
                      r={ringRadius}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="9"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringDashOffset}
                      className="text-[#1D4ED8] transition-all"
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="font-display text-xl font-bold text-text-heading tabular-nums">
                      {overallSkillScore}%
                    </span>
                  </div>
                </div>

                {/* Recommended Topics */}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-text-heading">Recommended Topics:</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {recommendedTopics.map((topic) => (
                      <span
                        key={topic}
                        className="rounded-full border border-border-subtle bg-bg-elevated px-3 py-1 text-xs font-semibold text-text-heading"
                      >
                        {topic}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-between border-t border-border-subtle pt-3">
              <span className="text-xs text-text-muted">
                {data.hasCompletedAssessment ? 'Overall Skill Score' : 'Based on curriculum progress'}
              </span>
              <Link
                href="/assessment"
                className="template-btn-blue inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold"
              >
                {data.hasCompletedAssessment ? 'Retake Assessment' : 'Start Assessment'}{' '}
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>

          {/* Daily Coding Mission (rotates daily in IST) */}
          <div className="min-w-0 lg:col-span-6">
            <DailyChallengeCard challenge={dailyChallenge} />
          </div>
        </section>

        {/* 4. Daily Score & Assignment Scores (Full-Width, Zero Gaps) */}
        <section className="template-card flex min-w-0 flex-col justify-between p-5">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h2 className="inline-flex items-center gap-2 font-display text-lg font-bold text-text-heading">
                  <TrendingUp className="h-5 w-5 text-[#2D6BA3]" />
                  Daily Score &amp; Assignments
                </h2>
                <Link
                  href="/assignments"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:underline"
                >
                  View Scores <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
                <span className="rounded-full bg-[#E8F2FC] px-3 py-1 font-semibold text-[#1D4ED8]">
                  Today: {todayXpScore} XP
                </span>
                <span className="rounded-full bg-[#EAF4DF] px-3 py-1 font-semibold text-[#3B6B1E]">
                  {avgAssignmentPct !== null
                    ? `Avg Assignment: ${avgAssignmentPct}%`
                    : 'No graded assignments yet'}
                </span>
              </div>

              {/* 7-Day Daily Score Bars */}
              <div className="mt-4 grid grid-cols-7 items-end gap-2 rounded-xl border border-border-subtle bg-bg-primary/80 p-3">
                {data.dailyScores.map((d) => {
                  const barPct = d.xp > 0 ? Math.max(12, Math.round((d.xp / maxDailyXp) * 100)) : 4;
                  return (
                    <div key={d.date} className="flex flex-col items-center gap-1">
                      <span className="font-mono text-[10px] font-semibold text-text-heading tabular-nums">
                        {d.xp}
                      </span>
                      <div className="flex h-16 w-full items-end justify-center">
                        <div
                          className={`w-full max-w-[26px] rounded-t-md transition-all ${
                            d.label === 'Today'
                              ? 'bg-[#1D4ED8]'
                              : d.xp > 0
                                ? 'bg-[#60A5FA]'
                                : 'bg-bg-subtle'
                          }`}
                          style={{ height: `${barPct}%` }}
                          title={`${d.date}: ${d.xp} XP`}
                        />
                      </div>
                      <span className="text-[10px] font-medium text-text-muted">{d.label}</span>
                    </div>
                  );
                })}
              </div>

              {/* Recent Assignment Scores */}
              {data.assignmentScores.length > 0 && (
                <div className="mt-4 space-y-2">
                  {data.assignmentScores.slice(0, 3).map((a) => (
                    <Link
                      key={a.id}
                      href="/assignments"
                      className="flex items-center justify-between gap-2 rounded-lg border border-border-subtle bg-bg-primary px-3 py-2 text-xs transition hover:border-border-strong"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-text-heading">{a.title}</p>
                        <p className="text-[10.5px] uppercase text-text-muted">{a.language}</p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold ${
                          a.status === 'reviewed' && a.score !== null
                            ? 'bg-[#EAF4DF] text-[#3B6B1E]'
                            : 'bg-[#E8F2FC] text-[#1D4ED8]'
                        }`}
                      >
                        {a.status === 'reviewed' && a.score !== null
                          ? `${a.score}/${a.maxScore}`
                          : 'Pending'}
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </div>
        </section>
      </div>
    </AcademyPageFrame>
  );
}

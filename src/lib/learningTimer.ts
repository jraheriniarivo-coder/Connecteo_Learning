import type { Course, EnrollmentGroup, Profile, ProgressRecord } from '../types';
import { parseDurationHours } from './i18n';

export const MONTHLY_GOAL_HOURS = 3;

export interface LearnerMonthlyTimer {
  monthKey: string;
  monthLabel: string;
  goalHours: number;
  completedThisMonthHours: number;
  completedAllTimeHours: number;
  assignedPendingHours: number;
  totalCoveredHours: number;
  remainingTimerHours: number;
  missingAssignmentHours: number;
  progressPct: number;
  coveragePct: number;
  status: 'goal_reached' | 'aligned' | 'needs_assignment';
}

export function getMonthKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function formatHoursToHm(hours: number): string {
  const safe = Math.max(0, Number.isFinite(hours) ? hours : 0);
  const totalMinutes = Math.round(safe * 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${h}h ${String(m).padStart(2, '0')}`;
}

export function getEndOfMonthCountdown(now = new Date()): {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  monthLabel: string;
} {
  const endOfMonth = new Date(
    now.getFullYear(),
    now.getMonth() + 1,
    0,
    23,
    59,
    59,
    999
  );
  const diffMs = Math.max(0, endOfMonth.getTime() - now.getTime());
  const totalSec = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const monthLabel = now.toLocaleDateString('fr-FR', {
    month: 'long',
    year: 'numeric',
  });
  return { days, hours, minutes, seconds, monthLabel };
}

export function computeLearnerMonthlyTimer(params: {
  profileId?: string;
  username?: string;
  courses: Course[];
  groups: EnrollmentGroup[];
  progressList: ProgressRecord[];
  enrolledCourseIds?: number[];
  monthKey?: string;
  includeMandatory?: boolean;
}): LearnerMonthlyTimer {
  const {
    profileId,
    username,
    courses,
    groups,
    progressList,
    enrolledCourseIds,
    monthKey = getMonthKey(),
    includeMandatory = true,
  } = params;

  const matchesUser = (uid: string) =>
    (Boolean(profileId) && uid === profileId) ||
    (Boolean(username) && uid === username);

  const userProgress = progressList.filter((r) => matchesUser(r.user_id));

  const completedAllIds = new Set<number>();
  let completedThisMonthHours = 0;
  let completedAllTimeHours = 0;

  userProgress.forEach((rec) => {
    if (!rec.completed) return;
    completedAllIds.add(rec.course_id);
    const course = courses.find((c) => c.id === rec.course_id);
    const hrs = parseDurationHours(course?.duree);
    completedAllTimeHours += hrs;
    if (!rec.completed_at || rec.completed_at.slice(0, 7) === monthKey) {
      completedThisMonthHours += hrs;
    }
  });

  const assignedIds = new Set<number>(enrolledCourseIds || []);
  groups.forEach((g) => {
    const inGroup = g.participants.some((part) => matchesUser(part.user_id));
    if (inGroup) assignedIds.add(g.coursId);
  });

  if (includeMandatory) {
    courses.forEach((c) => {
      if ((!c.status || c.status === 'published') && c.visibility_mode === 'mandatory') {
        assignedIds.add(c.id);
      }
    });
  }

  let assignedPendingHours = 0;
  assignedIds.forEach((cid) => {
    if (completedAllIds.has(cid)) return;
    const course = courses.find((c) => c.id === cid);
    if (course) {
      assignedPendingHours += parseDurationHours(course.duree);
    }
  });

  const round2 = (v: number) => Math.round(v * 100) / 100;
  const doneMonth = round2(completedThisMonthHours);
  const doneAll = round2(completedAllTimeHours);
  const pending = round2(assignedPendingHours);
  const covered = round2(doneMonth + pending);
  const remainingTimer = round2(Math.max(0, MONTHLY_GOAL_HOURS - doneMonth));
  const missingAssignment = round2(Math.max(0, MONTHLY_GOAL_HOURS - covered));

  const progressPct = Math.min(100, Math.round((doneMonth / MONTHLY_GOAL_HOURS) * 100));
  const coveragePct = Math.min(100, Math.round((covered / MONTHLY_GOAL_HOURS) * 100));

  const status: LearnerMonthlyTimer['status'] =
    doneMonth >= MONTHLY_GOAL_HOURS
      ? 'goal_reached'
      : covered >= MONTHLY_GOAL_HOURS
      ? 'aligned'
      : 'needs_assignment';

  const [y, m] = monthKey.split('-').map(Number);
  const refDate = y && m ? new Date(y, m - 1, 1) : new Date();
  const monthLabel = refDate.toLocaleDateString('fr-FR', {
    month: 'long',
    year: 'numeric',
  });

  return {
    monthKey,
    monthLabel,
    goalHours: MONTHLY_GOAL_HOURS,
    completedThisMonthHours: doneMonth,
    completedAllTimeHours: doneAll,
    assignedPendingHours: pending,
    totalCoveredHours: covered,
    remainingTimerHours: remainingTimer,
    missingAssignmentHours: missingAssignment,
    progressPct,
    coveragePct,
    status,
  };
}

export function buildLearnerTimersMap(params: {
  profiles: Profile[];
  courses: Course[];
  groups: EnrollmentGroup[];
  progressList: ProgressRecord[];
  monthKey?: string;
}): Record<string, LearnerMonthlyTimer> {
  const { profiles, courses, groups, progressList, monthKey } = params;
  const map: Record<string, LearnerMonthlyTimer> = {};
  profiles.forEach((p) => {
    const role = (p.role || 'apprenant').toLowerCase();
    map[p.id] = computeLearnerMonthlyTimer({
      profileId: p.id,
      username: p.username,
      courses,
      groups,
      progressList,
      monthKey,
      includeMandatory: role !== 'admin',
    });
  });
  return map;
}

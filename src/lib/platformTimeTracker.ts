import type { Profile, ProgressRecord } from '../types';

const STORAGE_KEY = 'connecteo_platform_time_v1';

export interface LocalPlatformTimeRecord {
  totalSeconds: number;
  courseSeconds: number;
  monthKey: string;
  monthSeconds: number;
  todayKey: string;
  todaySeconds: number;
  sessionsCount: number;
  lastActiveAt: string | null;
  byCourseSeconds: Record<string, number>;
}

export interface LearnerTimeStats {
  totalSeconds: number;
  courseSeconds: number;
  monthSeconds: number;
  todaySeconds: number;
  sessionsCount: number;
  lastActiveAt: string | null;
  byCourseSeconds: Record<number, number>;
}

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function getCurrentMonthKey(): string {
  return new Date().toISOString().slice(0, 7);
}

function emptyRecord(): LocalPlatformTimeRecord {
  return {
    totalSeconds: 0,
    courseSeconds: 0,
    monthKey: getCurrentMonthKey(),
    monthSeconds: 0,
    todayKey: getTodayIso(),
    todaySeconds: 0,
    sessionsCount: 0,
    lastActiveAt: null,
    byCourseSeconds: {},
  };
}

function readTimeStore(): Record<string, LocalPlatformTimeRecord> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeTimeStore(store: Record<string, LocalPlatformTimeRecord>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // ignore storage quota errors
  }
}

function normalizeRecordDates(rec: LocalPlatformTimeRecord): LocalPlatformTimeRecord {
  const today = getTodayIso();
  const month = getCurrentMonthKey();
  return {
    ...rec,
    monthKey: month,
    monthSeconds: rec.monthKey === month ? Math.max(0, Number(rec.monthSeconds) || 0) : 0,
    todayKey: today,
    todaySeconds: rec.todayKey === today ? Math.max(0, Number(rec.todaySeconds) || 0) : 0,
    totalSeconds: Math.max(0, Number(rec.totalSeconds) || 0),
    courseSeconds: Math.max(0, Number(rec.courseSeconds) || 0),
    sessionsCount: Math.max(0, Number(rec.sessionsCount) || 0),
    byCourseSeconds: rec.byCourseSeconds || {},
  };
}

export function getLocalPlatformTime(
  keys: Array<string | null | undefined>
): LocalPlatformTimeRecord {
  const store = readTimeStore();
  const cleanKeys = keys.map((k) => (k || '').trim()).filter(Boolean);
  let best: LocalPlatformTimeRecord | null = null;

  cleanKeys.forEach((key) => {
    const found = store[key];
    if (!found) return;
    const normalized = normalizeRecordDates(found);
    if (!best || normalized.totalSeconds > best.totalSeconds) {
      best = normalized;
    }
  });

  return best || emptyRecord();
}

export function recordPlatformTimeDelta(params: {
  profileId?: string | null;
  username?: string | null;
  deltaSeconds: number;
  courseId?: number | null;
  isNewSession?: boolean;
  minBaselineSeconds?: number;
}): LocalPlatformTimeRecord {
  const {
    profileId,
    username,
    deltaSeconds,
    courseId,
    isNewSession = false,
    minBaselineSeconds = 0,
  } = params;

  const keys = [profileId, username]
    .map((k) => (k || '').trim())
    .filter(Boolean);

  if (keys.length === 0) return emptyRecord();

  const store = readTimeStore();
  const current = getLocalPlatformTime(keys);
  const safeDelta = Math.max(0, Math.round(deltaSeconds));
  const nowIso = new Date().toISOString();

  const nextTotal = Math.max(current.totalSeconds, minBaselineSeconds) + safeDelta;
  const nextByCourse = { ...current.byCourseSeconds };
  let nextCourseSeconds = current.courseSeconds;

  if (courseId && safeDelta > 0) {
    const cidKey = String(courseId);
    nextByCourse[cidKey] = (Number(nextByCourse[cidKey]) || 0) + safeDelta;
    nextCourseSeconds += safeDelta;
  }

  const next: LocalPlatformTimeRecord = {
    totalSeconds: nextTotal,
    courseSeconds: nextCourseSeconds,
    monthKey: getCurrentMonthKey(),
    monthSeconds: current.monthSeconds + safeDelta,
    todayKey: getTodayIso(),
    todaySeconds: current.todaySeconds + safeDelta,
    sessionsCount: current.sessionsCount + (isNewSession ? 1 : 0),
    lastActiveAt: safeDelta > 0 || isNewSession ? nowIso : current.lastActiveAt,
    byCourseSeconds: nextByCourse,
  };

  keys.forEach((k) => {
    store[k] = next;
  });
  writeTimeStore(store);
  return next;
}

export function mergeProfileWithTimeMeta<T extends Partial<Profile>>(profile: T): T {
  const local = getLocalPlatformTime([profile.id, profile.username]);
  const remoteTotal = Math.max(0, Number(profile.time_spent_seconds) || 0);
  const mergedTotal = Math.max(remoteTotal, local.totalSeconds);

  const remoteTs = profile.last_active_at ? Date.parse(profile.last_active_at) : 0;
  const localTs = local.lastActiveAt ? Date.parse(local.lastActiveAt) : 0;
  const mergedLastActive =
    localTs > remoteTs
      ? local.lastActiveAt
      : profile.last_active_at || local.lastActiveAt || null;

  return {
    ...profile,
    time_spent_seconds: mergedTotal,
    last_active_at: mergedLastActive,
  };
}

export function getLearnerTimeStats(
  profile: Pick<Profile, 'id' | 'username' | 'time_spent_seconds' | 'last_active_at'>,
  progressList: ProgressRecord[]
): LearnerTimeStats {
  const local = getLocalPlatformTime([profile.id, profile.username]);
  const remoteProfileSeconds = Math.max(0, Number(profile.time_spent_seconds) || 0);

  const byCourseSeconds: Record<number, number> = {};
  Object.entries(local.byCourseSeconds || {}).forEach(([cidStr, sec]) => {
    const cid = Number(cidStr);
    if (Number.isFinite(cid) && Number(sec) > 0) {
      byCourseSeconds[cid] = Math.round(Number(sec));
    }
  });

  let remoteCourseSum = 0;
  progressList.forEach((r) => {
    const matches =
      r.user_id === profile.id || (Boolean(profile.username) && r.user_id === profile.username);
    if (!matches) return;
    const sec = Math.max(0, Number(r.time_spent_seconds) || 0);
    if (sec > 0) {
      byCourseSeconds[r.course_id] = Math.max(byCourseSeconds[r.course_id] || 0, sec);
    }
  });

  Object.values(byCourseSeconds).forEach((sec) => {
    remoteCourseSum += sec;
  });

  const courseSeconds = Math.max(local.courseSeconds, remoteCourseSum);
  const totalSeconds = Math.max(remoteProfileSeconds, local.totalSeconds, courseSeconds);

  const remoteTs = profile.last_active_at ? Date.parse(profile.last_active_at) : 0;
  const localTs = local.lastActiveAt ? Date.parse(local.lastActiveAt) : 0;
  const lastActiveAt =
    localTs > remoteTs
      ? local.lastActiveAt
      : profile.last_active_at || local.lastActiveAt || null;

  return {
    totalSeconds,
    courseSeconds,
    monthSeconds: Math.max(local.monthSeconds, Math.min(totalSeconds, local.monthSeconds)),
    todaySeconds: local.todaySeconds,
    sessionsCount: Math.max(local.sessionsCount, totalSeconds > 0 ? 1 : 0),
    lastActiveAt,
    byCourseSeconds,
  };
}

export function formatDurationSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  if (safe === 0) return '0m';
  if (safe < 60) return `${safe}s`;
  const totalMinutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, '0')}m`;
  }
  return seconds > 0 ? `${minutes}m ${String(seconds).padStart(2, '0')}s` : `${minutes}m`;
}

export function formatMinutesDecimal(totalSeconds: number): number {
  const safe = Math.max(0, Number.isFinite(totalSeconds) ? totalSeconds : 0);
  return Math.round((safe / 60) * 10) / 10;
}

export function formatHoursDecimal(totalSeconds: number): number {
  const safe = Math.max(0, Number.isFinite(totalSeconds) ? totalSeconds : 0);
  return Math.round((safe / 3600) * 100) / 100;
}

import * as XLSX from 'xlsx';
import type {
  Course,
  CourseEvaluation,
  CourseQuizSettings,
  CourseReassignmentRecord,
  EnrollmentGroup,
  LearningPath,
  Profile,
  ProgressRecord,
  QuizQuestion,
} from '../types';
import { computeExternalAccessSummary, formatShortDateFr } from './externalAccess';

const QUIZ_SETTINGS_KEY = 'connecteo_course_quiz_settings_v1';
const QUIZ_ATTEMPTS_KEY = 'connecteo_quiz_attempts_v1';
const EVALUATIONS_KEY = 'connecteo_course_evaluations_v1';
const LEARNING_PATHS_KEY = 'connecteo_learning_paths_v1';

export const DEFAULT_QUIZ_SETTINGS: CourseQuizSettings = {
  passingScore: 70,
  maxAttempts: 2,
  retryCooldownMinutes: 0,
  shuffleQuestions: false,
  shuffleOptions: false,
};

function readStorage<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeStorage<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota error
  }
}

// ---------------------------------------------------------------------------
// 1. Seuil de validation, tentatives max (2 par défaut), délai & mélange quiz
// ---------------------------------------------------------------------------

export function normalizeQuizSettings(
  raw?: Partial<CourseQuizSettings> | null
): CourseQuizSettings {
  const passing = Number(raw?.passingScore);
  const maxAtt = Number(raw?.maxAttempts);
  const cooldown = Number(raw?.retryCooldownMinutes);
  return {
    passingScore: Number.isFinite(passing) ? Math.max(0, Math.min(100, Math.round(passing))) : 70,
    maxAttempts:
      Number.isFinite(maxAtt) && maxAtt > 0 ? Math.min(20, Math.round(maxAtt)) : 2,
    retryCooldownMinutes: Number.isFinite(cooldown)
      ? Math.max(0, Math.min(1440, Math.round(cooldown)))
      : 0,
    shuffleQuestions: Boolean(raw?.shuffleQuestions),
    shuffleOptions: Boolean(raw?.shuffleOptions),
  };
}

export function saveLocalCourseQuizSettings(
  courseId: number,
  settings: CourseQuizSettings
): void {
  const map = readStorage<Record<string, CourseQuizSettings>>(QUIZ_SETTINGS_KEY, {});
  map[String(courseId)] = normalizeQuizSettings(settings);
  writeStorage(QUIZ_SETTINGS_KEY, map);
}

export function mergeCourseWithQuizSettings(course: Course): Course {
  if (course.quiz_settings) {
    return { ...course, quiz_settings: normalizeQuizSettings(course.quiz_settings) };
  }
  const map = readStorage<Record<string, CourseQuizSettings>>(QUIZ_SETTINGS_KEY, {});
  const local = map[String(course.id)];
  return {
    ...course,
    quiz_settings: local ? normalizeQuizSettings(local) : { ...DEFAULT_QUIZ_SETTINGS },
  };
}

export interface QuizAttemptState {
  attemptsUsed: number;
  lastAttemptAt: string | null;
  bestScore: number | null;
  passed: boolean;
}

export function clearLocalQuizAttempt(username: string, courseId: number): void {
  if (!username) return;
  const map = readStorage<Record<string, QuizAttemptState>>(QUIZ_ATTEMPTS_KEY, {});
  const key = `${username.toLowerCase()}__${courseId}`;
  if (key in map) {
    delete map[key];
    writeStorage(QUIZ_ATTEMPTS_KEY, map);
  }
}

export function getQuizAttemptState(
  username: string,
  courseId: number,
  remoteProgress?: ProgressRecord | null,
  reassignment?: CourseReassignmentRecord | null
): QuizAttemptState {
  const map = readStorage<Record<string, QuizAttemptState>>(QUIZ_ATTEMPTS_KEY, {});
  const key = `${username.toLowerCase()}__${courseId}`;
  let local: QuizAttemptState | undefined = map[key];

  // Si le formateur a réaffecté ce cours après un double échec, ignorer les essais locaux antérieurs à la réaffectation
  if (reassignment?.status === 'reassigned' && reassignment.reassignedAt) {
    const localOlderThanReassign =
      local && (!local.lastAttemptAt || local.lastAttemptAt <= reassignment.reassignedAt);
    const remoteCleared =
      remoteProgress != null &&
      (Number(remoteProgress.attempts_count) || 0) === 0 &&
      !remoteProgress.completed &&
      remoteProgress.passed !== true;
    if (localOlderThanReassign || (local && remoteCleared)) {
      delete map[key];
      writeStorage(QUIZ_ATTEMPTS_KEY, map);
      local = undefined;
    }
  }

  const remoteAttempts = Number(remoteProgress?.attempts_count) || 0;
  const attemptsUsed = Math.max(local?.attemptsUsed || 0, remoteAttempts);
  const lastAttemptAt =
    local?.lastAttemptAt && remoteProgress?.last_attempt_at
      ? local.lastAttemptAt > remoteProgress.last_attempt_at
        ? local.lastAttemptAt
        : remoteProgress.last_attempt_at
      : local?.lastAttemptAt || remoteProgress?.last_attempt_at || null;
  const bestScore =
    typeof remoteProgress?.score === 'number' && typeof local?.bestScore === 'number'
      ? Math.max(remoteProgress.score, local.bestScore)
      : typeof remoteProgress?.score === 'number'
      ? remoteProgress.score
      : local?.bestScore ?? null;
  const passed =
    Boolean(remoteProgress?.completed && remoteProgress?.passed !== false) ||
    Boolean(remoteProgress?.passed) ||
    Boolean(local?.passed);
  return { attemptsUsed, lastAttemptAt, bestScore, passed };
}

export function recordLocalQuizAttempt(params: {
  username: string;
  courseId: number;
  score: number;
  passed: boolean;
}): QuizAttemptState {
  const map = readStorage<Record<string, QuizAttemptState>>(QUIZ_ATTEMPTS_KEY, {});
  const key = `${params.username.toLowerCase()}__${params.courseId}`;
  const prev = map[key];
  const next: QuizAttemptState = {
    attemptsUsed: (prev?.attemptsUsed || 0) + 1,
    lastAttemptAt: new Date().toISOString(),
    bestScore:
      typeof prev?.bestScore === 'number'
        ? Math.max(prev.bestScore, params.score)
        : params.score,
    passed: Boolean(prev?.passed || params.passed),
  };
  map[key] = next;
  writeStorage(QUIZ_ATTEMPTS_KEY, map);
  return next;
}

export function checkQuizRetryLock(
  state: QuizAttemptState,
  settings: CourseQuizSettings,
  nowMs = Date.now()
): {
  locked: boolean;
  reason: 'max_attempts' | 'cooldown' | null;
  remainingAttempts: number;
  cooldownRemainingSeconds: number;
} {
  const maxAtt = settings.maxAttempts > 0 ? settings.maxAttempts : 2;

  if (state.passed) {
    return {
      locked: false,
      reason: null,
      remainingAttempts: Math.max(0, maxAtt - state.attemptsUsed),
      cooldownRemainingSeconds: 0,
    };
  }

  if (state.attemptsUsed >= maxAtt) {
    return {
      locked: true,
      reason: 'max_attempts',
      remainingAttempts: 0,
      cooldownRemainingSeconds: 0,
    };
  }

  if (settings.retryCooldownMinutes > 0 && state.lastAttemptAt && state.attemptsUsed > 0) {
    const lastMs = new Date(state.lastAttemptAt).getTime();
    if (!Number.isNaN(lastMs)) {
      const unlockAt = lastMs + settings.retryCooldownMinutes * 60 * 1000;
      if (nowMs < unlockAt) {
        return {
          locked: true,
          reason: 'cooldown',
          remainingAttempts: Math.max(0, maxAtt - state.attemptsUsed),
          cooldownRemainingSeconds: Math.ceil((unlockAt - nowMs) / 1000),
        };
      }
    }
  }

  return {
    locked: false,
    reason: null,
    remainingAttempts: Math.max(0, maxAtt - state.attemptsUsed),
    cooldownRemainingSeconds: 0,
  };
}

export interface ShuffledQuizQuestion extends QuizQuestion {
  originalIndex: number;
}

function seededShuffle<T>(arr: T[], seed: number): T[] {
  const copy = [...arr];
  let s = seed || 1;
  for (let i = copy.length - 1; i > 0; i--) {
    s = (s * 1664525 + 1013904223) % 4294967296;
    const j = s % (i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export function prepareQuizQuestions(
  questions: QuizQuestion[],
  settings: CourseQuizSettings,
  attemptSeed = 1
): ShuffledQuizQuestion[] {
  const mapped: ShuffledQuizQuestion[] = questions.map((q, idx) => {
    if (!settings.shuffleOptions || q.type === 'text' || q.options.length <= 1) {
      return { ...q, originalIndex: idx };
    }
    const indexedOpts = q.options.map((label, optIdx) => ({ label, optIdx }));
    const shuffledOpts = seededShuffle(indexedOpts, attemptSeed * 31 + idx * 17 + 7);
    const oldToNew = new Map<number, number>();
    shuffledOpts.forEach((o, newIdx) => oldToNew.set(o.optIdx, newIdx));

    let nextCorrect = q.correct;
    if (q.type === 'qcm_single') {
      nextCorrect = oldToNew.get(Number(q.correct)) ?? 0;
    } else if (q.type === 'qcm_multiple' && Array.isArray(q.correct)) {
      nextCorrect = q.correct.map((c) => oldToNew.get(Number(c)) ?? 0);
    }

    return {
      ...q,
      options: shuffledOpts.map((o) => o.label),
      correct: nextCorrect,
      originalIndex: idx,
    };
  });

  return settings.shuffleQuestions
    ? seededShuffle(mapped, attemptSeed * 97 + 13)
    : mapped;
}

// ---------------------------------------------------------------------------
// 2. Évaluations à chaud (Satisfaction fin de formation)
// ---------------------------------------------------------------------------

export function getLocalEvaluations(): CourseEvaluation[] {
  return readStorage<CourseEvaluation[]>(EVALUATIONS_KEY, []);
}

export function saveLocalEvaluation(evaluation: CourseEvaluation): CourseEvaluation[] {
  const list = getLocalEvaluations();
  const idx = list.findIndex(
    (e) =>
      e.course_id === evaluation.course_id &&
      (e.user_id === evaluation.user_id ||
        (evaluation.username && e.username === evaluation.username))
  );
  const nextItem = {
    ...evaluation,
    id: evaluation.id || (idx >= 0 ? list[idx].id : Date.now()),
  };
  if (idx >= 0) {
    list[idx] = nextItem;
  } else {
    list.unshift(nextItem);
  }
  writeStorage(EVALUATIONS_KEY, list);
  return list;
}

export function mergeEvaluationsLists(
  remote: CourseEvaluation[],
  local: CourseEvaluation[]
): CourseEvaluation[] {
  const map = new Map<string, CourseEvaluation>();
  [...local, ...remote].forEach((ev) => {
    const key = `${ev.course_id}__${(ev.username || ev.user_id).toLowerCase()}`;
    const existing = map.get(key);
    if (!existing || (ev.created_at || '') >= (existing.created_at || '')) {
      map.set(key, ev);
    }
  });
  return Array.from(map.values()).sort((a, b) =>
    (b.created_at || '').localeCompare(a.created_at || '')
  );
}

export function exportEvaluationsExcel(params: {
  evaluations: CourseEvaluation[];
  courses: Course[];
}): void {
  const { evaluations, courses } = params;
  const wb = XLSX.utils.book_new();
  const headers = [
    'Formation',
    'Thématique',
    'Apprenant',
    'Identifiant',
    'Type',
    'Société',
    'Note globale (/5)',
    'Clarté du contenu (/5)',
    'Utilité pratique (/5)',
    'Commentaire',
    'Date soumission',
  ];

  const rows = evaluations.map((ev) => {
    const c = courses.find((cr) => cr.id === ev.course_id);
    return [
      c?.title || `Formation #${ev.course_id}`,
      c?.theme || '—',
      ev.learner_name || ev.username || ev.user_id,
      ev.username || '—',
      ev.user_type === 'externe' ? 'Externe' : 'Interne',
      ev.user_type === 'externe' ? ev.company_name || '—' : 'Connecteo (Interne)',
      ev.rating_overall,
      ev.rating_clarity,
      ev.rating_utility,
      ev.comment || '',
      ev.created_at ? new Date(ev.created_at).toLocaleString('fr-FR') : '—',
    ];
  });

  const ws = XLSX.utils.aoa_to_sheet([
    ['ÉVALUATIONS À CHAUD DES FORMATIONS — CONNECTEO LEARNING'],
    [`Export généré le ${new Date().toLocaleString('fr-FR')}`],
    [],
    headers,
    ...rows,
  ]);
  ws['!cols'] = [
    { wch: 28 },
    { wch: 18 },
    { wch: 22 },
    { wch: 16 },
    { wch: 10 },
    { wch: 20 },
    { wch: 16 },
    { wch: 18 },
    { wch: 18 },
    { wch: 38 },
    { wch: 20 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Évaluations à chaud');
  XLSX.writeFile(
    wb,
    `Connecteo_Evaluations_A_Chaud_${new Date().toISOString().slice(0, 10)}.xlsx`
  );
}

// ---------------------------------------------------------------------------
// 3. Parcours multi-modules (Cursus)
// ---------------------------------------------------------------------------

export function getLocalLearningPaths(): LearningPath[] {
  return readStorage<LearningPath[]>(LEARNING_PATHS_KEY, []);
}

export function saveLocalLearningPath(path: LearningPath): LearningPath[] {
  const list = getLocalLearningPaths();
  const idx = list.findIndex((p) => p.id === path.id);
  if (idx >= 0) {
    list[idx] = path;
  } else {
    list.push(path);
  }
  writeStorage(LEARNING_PATHS_KEY, list);
  return list;
}

export function deleteLocalLearningPath(id: number): LearningPath[] {
  const next = getLocalLearningPaths().filter((p) => p.id !== id);
  writeStorage(LEARNING_PATHS_KEY, next);
  return next;
}

export interface LearningPathProgressSummary {
  path: LearningPath;
  orderedCourses: Course[];
  completedCount: number;
  totalCount: number;
  percent: number;
  completedAll: boolean;
  avgScore: number | null;
  lastCompletedAt: string | null;
}

export function computeLearningPathProgress(params: {
  path: LearningPath;
  courses: Course[];
  progressRecords: ProgressRecord[];
  userIdentifiers: string[];
}): LearningPathProgressSummary {
  const { path, courses, progressRecords, userIdentifiers } = params;
  const idSet = new Set(userIdentifiers.map((v) => v.toLowerCase()));
  const orderedCourses = path.course_ids
    .map((cid) => courses.find((c) => c.id === cid))
    .filter((c): c is Course => Boolean(c));

  const completedCourses = orderedCourses.filter((c) => {
    if (c.progress === 100) return true;
    return progressRecords.some(
      (r) =>
        r.course_id === c.id &&
        r.completed &&
        idSet.has(String(r.user_id || '').toLowerCase())
    );
  });

  const matchingCompletedRecords = progressRecords.filter(
    (r) =>
      path.course_ids.includes(r.course_id) &&
      r.completed &&
      idSet.has(String(r.user_id || '').toLowerCase())
  );

  const scored = matchingCompletedRecords.filter((r) => typeof r.score === 'number');
  const avgScore =
    scored.length > 0
      ? Math.round(scored.reduce((s, r) => s + Number(r.score || 0), 0) / scored.length)
      : null;

  const dates = matchingCompletedRecords
    .map((r) => r.completed_at)
    .filter((d): d is string => Boolean(d))
    .sort();
  const lastCompletedAt = dates.length > 0 ? dates[dates.length - 1] : null;

  const totalCount = orderedCourses.length;
  const completedCount = completedCourses.length;
  const percent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  return {
    path,
    orderedCourses,
    completedCount,
    totalCount,
    percent,
    completedAll: totalCount > 0 && completedCount === totalCount,
    avgScore,
    lastCompletedAt,
  };
}

// ---------------------------------------------------------------------------
// 4. Alertes d'échéance & Relances ciblées Outlook 365 Web
// ---------------------------------------------------------------------------

export interface DeadlineAlertItem {
  id: string;
  severity: 'expired' | 'urgent_3d' | 'warning_7d';
  kind: 'external_access' | 'course_deadline';
  profile: Profile;
  learnerName: string;
  companyOrBu: string;
  email: string;
  courseTitle?: string;
  deadlineDate: string;
  daysLeft: number; // négatif si dépassé
  label: string;
}

export function collectDeadlineAndExpiryAlerts(params: {
  profiles: Profile[];
  courses: Course[];
  groups: EnrollmentGroup[];
  progressList: ProgressRecord[];
  now?: Date;
}): DeadlineAlertItem[] {
  const { profiles, courses, groups, progressList, now = new Date() } = params;
  const todayIso = now.toISOString().slice(0, 10);
  const todayMs = new Date(`${todayIso}T00:00:00Z`).getTime();
  const alerts: DeadlineAlertItem[] = [];

  const learnerProfiles = profiles.filter(
    (p) => !p.role || p.role.toLowerCase() === 'apprenant'
  );

  learnerProfiles.forEach((p) => {
    const ext = computeExternalAccessSummary(p, now);
    const learnerName = p.full_name || p.username;
    const companyOrBu =
      ext.userType === 'externe'
        ? ext.companyName || 'Client Externe'
        : p.bu || 'Interne';

    // A) Échéance accès plateforme externe (J-7 / J-3 / expiré)
    if (ext.userType === 'externe' && ext.effectiveEndDate) {
      const endMs = new Date(`${ext.effectiveEndDate.slice(0, 10)}T00:00:00Z`).getTime();
      const daysLeft = Math.round((endMs - todayMs) / (1000 * 60 * 60 * 24));
      if (daysLeft <= 7) {
        const severity: DeadlineAlertItem['severity'] =
          daysLeft < 0 ? 'expired' : daysLeft <= 3 ? 'urgent_3d' : 'warning_7d';
        alerts.push({
          id: `ext_${p.id}`,
          severity,
          kind: 'external_access',
          profile: p,
          learnerName,
          companyOrBu,
          email: p.email || (p.username.includes('@') ? p.username : ''),
          deadlineDate: ext.effectiveEndDate,
          daysLeft,
          label:
            daysLeft < 0
              ? `Accès plateforme expiré depuis ${Math.abs(daysLeft)}j (${formatShortDateFr(ext.effectiveEndDate)})`
              : daysLeft === 0
              ? `Accès plateforme expire aujourd'hui (${formatShortDateFr(ext.effectiveEndDate)})`
              : `Accès plateforme expire dans ${daysLeft}j (${formatShortDateFr(ext.effectiveEndDate)})`,
        });
      }
    }

    // B) Formations obligatoires / sessions avec date limite non terminées
    const assignedCourseIds = new Set<number>();
    groups.forEach((g) => {
      if (
        g.participants.some(
          (pt) => pt.user_id === p.id || (p.username && pt.user_id === p.username)
        )
      ) {
        assignedCourseIds.add(g.coursId);
      }
    });
    courses.forEach((c) => {
      if ((!c.status || c.status === 'published') && c.visibility_mode === 'mandatory') {
        assignedCourseIds.add(c.id);
      }
    });

    assignedCourseIds.forEach((cid) => {
      const course = courses.find((c) => c.id === cid);
      if (!course || !course.deadline) return;
      const done = progressList.some(
        (r) =>
          r.course_id === cid &&
          r.completed &&
          (r.user_id === p.id || (p.username && r.user_id === p.username))
      );
      if (done) return;

      const dlClean = course.deadline.slice(0, 10);
      const dlMs = new Date(`${dlClean}T00:00:00Z`).getTime();
      if (Number.isNaN(dlMs)) return;
      const daysLeft = Math.round((dlMs - todayMs) / (1000 * 60 * 60 * 24));
      if (daysLeft <= 7) {
        const severity: DeadlineAlertItem['severity'] =
          daysLeft < 0 ? 'expired' : daysLeft <= 3 ? 'urgent_3d' : 'warning_7d';
        alerts.push({
          id: `course_${p.id}_${cid}`,
          severity,
          kind: 'course_deadline',
          profile: p,
          learnerName,
          companyOrBu,
          email: p.email || (p.username.includes('@') ? p.username : ''),
          courseTitle: course.title,
          deadlineDate: dlClean,
          daysLeft,
          label:
            daysLeft < 0
              ? `En retard de ${Math.abs(daysLeft)}j sur "${course.title}"`
              : daysLeft === 0
              ? `Échéance aujourd'hui pour "${course.title}"`
              : `Échéance dans ${daysLeft}j pour "${course.title}"`,
        });
      }
    });
  });

  const severityOrder = { expired: 0, urgent_3d: 1, warning_7d: 2 };
  return alerts.sort(
    (a, b) => severityOrder[a.severity] - severityOrder[b.severity] || a.daysLeft - b.daysLeft
  );
}

export function buildOutlook365ReminderHref(params: {
  learnerEmail?: string | null;
  learnerName: string;
  courseTitle?: string;
  deadlineDate?: string;
  daysLeft?: number;
  senderName?: string;
}): string {
  const { learnerEmail, learnerName, courseTitle, deadlineDate, daysLeft, senderName } = params;
  const to = (learnerEmail || '').trim();
  const subject = courseTitle
    ? `[Connecteo Learning] Rappel formation : ${courseTitle}`
    : '[Connecteo Learning] Rappel — Vos formations en cours';

  const deadlineLine = deadlineDate
    ? typeof daysLeft === 'number' && daysLeft < 0
      ? `L'échéance fixée au ${formatShortDateFr(deadlineDate)} est dépassée.`
      : `L'échéance est fixée au ${formatShortDateFr(deadlineDate)}.`
    : 'Merci de bien vouloir finaliser vos modules assignés.';

  const body = [
    `Bonjour ${learnerName},`,
    '',
    courseTitle
      ? `Ceci est un rappel concernant votre formation "${courseTitle}" sur Connecteo Learning.`
      : 'Ceci est un rappel concernant votre parcours de formation sur Connecteo Learning.',
    deadlineLine,
    '',
    'Connectez-vous à votre espace Connecteo Learning pour poursuivre votre progression.',
    '',
    'Bien cordialement,',
    senderName || 'L’équipe Connecteo Learning',
  ].join('\n');

  const query = new URLSearchParams({
    subject,
    body,
  });
  if (to) query.set('to', to);

  return `https://outlook.office.com/mail/deeplink/compose?${query.toString()}`;
}

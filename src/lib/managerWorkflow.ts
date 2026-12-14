import type {
  Course,
  CourseNotificationSettings,
  EnrollmentRequest,
  Profile,
  ValidationDecisionStatus,
} from '../types';

const MANAGER_META_KEY = 'connecteo_manager_meta_v1';
const COURSE_NOTIF_KEY = 'connecteo_course_notif_v1';
const REQUEST_WORKFLOW_KEY = 'connecteo_request_workflow_v1';
const NOTIFICATION_LOG_KEY = 'connecteo_notification_log_v1';

export interface LocalManagerMeta {
  email?: string | null;
  manager_id?: string | null;
  manager_username?: string | null;
}

export interface RequestWorkflowMeta {
  manager_id?: string | null;
  manager_username?: string | null;
  manager_name?: string | null;
  manager_status?: ValidationDecisionStatus;
  trainer_status?: ValidationDecisionStatus;
  notification_channel?: string | null;
  updated_at?: string;
}

export interface NotificationDispatchLog {
  id: string;
  requestId?: number | null;
  courseId: number;
  courseTitle: string;
  learnerName: string;
  stage:
    | 'manager_review'
    | 'trainer_review'
    | 'approved'
    | 'rejected'
    | 'reassignment_required'
    | 'reassigned';
  channels: string[];
  recipients: string[];
  webhookDelivered?: boolean;
  outlookWebHref?: string;
  mailtoHref?: string;
  createdAt: string;
}

export const DEFAULT_COURSE_NOTIFICATION_SETTINGS: CourseNotificationSettings = {
  requireManagerValidation: true,
  requireTrainerValidation: true,
  notifyInApp: true,
  notifyByEmail: true,
  notifyByWebhook: false,
  webhookUrl: '',
  extraEmails: '',
};

export function normalizeCourseNotificationSettings(
  raw?: Partial<CourseNotificationSettings> | null
): CourseNotificationSettings {
  return {
    requireManagerValidation:
      raw?.requireManagerValidation !== undefined
        ? Boolean(raw.requireManagerValidation)
        : true,
    requireTrainerValidation:
      raw?.requireTrainerValidation !== undefined
        ? Boolean(raw.requireTrainerValidation)
        : true,
    notifyInApp:
      raw?.notifyInApp !== undefined ? Boolean(raw.notifyInApp) : true,
    notifyByEmail:
      raw?.notifyByEmail !== undefined ? Boolean(raw.notifyByEmail) : true,
    notifyByWebhook: Boolean(raw?.notifyByWebhook),
    webhookUrl: (raw?.webhookUrl || '').trim(),
    extraEmails: (raw?.extraEmails || '').trim(),
  };
}

function readJsonMap<T>(storageKey: string): Record<string, T> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, T>) : {};
  } catch {
    return {};
  }
}

function writeJsonMap<T>(storageKey: string, map: Record<string, T>): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(storageKey, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function saveLocalManagerProfileMeta(
  keys: Array<string | undefined | null>,
  meta: LocalManagerMeta
): void {
  const validKeys = keys.map((k) => (k || '').trim()).filter(Boolean);
  if (validKeys.length === 0) return;

  const map = readJsonMap<LocalManagerMeta>(MANAGER_META_KEY);
  const cleanMeta: LocalManagerMeta = {
    email: meta.email ? meta.email.trim() : null,
    manager_id: meta.manager_id ? meta.manager_id.trim() : null,
    manager_username: meta.manager_username ? meta.manager_username.trim() : null,
  };

  validKeys.forEach((k) => {
    map[k] = cleanMeta;
  });
  writeJsonMap(MANAGER_META_KEY, map);
}

export function mergeProfileWithManagerMeta<T extends Partial<Profile>>(profile: T): T {
  const map = readJsonMap<LocalManagerMeta>(MANAGER_META_KEY);
  const local =
    (profile.id && map[profile.id]) ||
    (profile.username && map[profile.username]) ||
    null;

  if (!local) return profile;

  return {
    ...profile,
    email: profile.email ?? local.email ?? null,
    manager_id: profile.manager_id ?? local.manager_id ?? null,
    manager_username: profile.manager_username ?? local.manager_username ?? null,
  };
}

export function saveLocalCourseNotificationSettings(
  courseId: number | string | undefined | null,
  settings: CourseNotificationSettings
): void {
  if (courseId === undefined || courseId === null || courseId === '') return;
  const map = readJsonMap<CourseNotificationSettings>(COURSE_NOTIF_KEY);
  map[String(courseId)] = normalizeCourseNotificationSettings(settings);
  writeJsonMap(COURSE_NOTIF_KEY, map);
}

export function mergeCourseWithNotificationSettings(course: Course): Course {
  const map = readJsonMap<CourseNotificationSettings>(COURSE_NOTIF_KEY);
  const local = map[String(course.id)];
  const merged = course.notification_settings
    ? normalizeCourseNotificationSettings(course.notification_settings)
    : local
    ? normalizeCourseNotificationSettings(local)
    : undefined;

  return merged ? { ...course, notification_settings: merged } : course;
}

export function saveRequestWorkflowMeta(
  requestId: number | string,
  meta: RequestWorkflowMeta
): void {
  const map = readJsonMap<RequestWorkflowMeta>(REQUEST_WORKFLOW_KEY);
  map[String(requestId)] = {
    ...map[String(requestId)],
    ...meta,
    updated_at: new Date().toISOString(),
  };
  writeJsonMap(REQUEST_WORKFLOW_KEY, map);
}

export function mergeRequestWithWorkflowMeta(
  req: EnrollmentRequest,
  profiles: Profile[] = [],
  courses: Course[] = []
): EnrollmentRequest {
  const map = readJsonMap<RequestWorkflowMeta>(REQUEST_WORKFLOW_KEY);
  const local = map[String(req.id)] || {};

  const learnerProfile = profiles.find(
    (p) => p.id === req.user_id || p.username === req.user_id
  );
  const courseObj = courses.find((c) => c.id === req.course_id);

  const resolvedManagerId =
    req.manager_id || local.manager_id || learnerProfile?.manager_id || null;
  const resolvedManagerUsername =
    req.manager_username ||
    local.manager_username ||
    learnerProfile?.manager_username ||
    null;

  const managerProf = profiles.find(
    (p) =>
      (resolvedManagerId && p.id === resolvedManagerId) ||
      (resolvedManagerUsername && p.username === resolvedManagerUsername)
  );

  const hasManager = Boolean(resolvedManagerId || resolvedManagerUsername);
  const notifSettings = normalizeCourseNotificationSettings(
    courseObj?.notification_settings || req.courses?.notification_settings
  );

  const defaultManagerStatus: ValidationDecisionStatus =
    hasManager && notifSettings.requireManagerValidation ? 'pending' : 'skipped';

  return {
    ...req,
    manager_id: resolvedManagerId,
    manager_username: resolvedManagerUsername,
    manager_name:
      req.manager_name ||
      local.manager_name ||
      managerProf?.full_name ||
      managerProf?.username ||
      null,
    manager_status:
      req.manager_status || local.manager_status || defaultManagerStatus,
    trainer_status: req.trainer_status || local.trainer_status || 'pending',
    notification_channel:
      req.notification_channel || local.notification_channel || null,
    profiles: req.profiles
      ? {
          ...req.profiles,
          username: req.profiles.username || learnerProfile?.username,
          email: req.profiles.email || learnerProfile?.email || null,
          manager_id: resolvedManagerId,
          manager_username: resolvedManagerUsername,
        }
      : learnerProfile
      ? {
          full_name: learnerProfile.full_name,
          username: learnerProfile.username,
          matricule: learnerProfile.matricule,
          bu: learnerProfile.bu,
          fonction: learnerProfile.fonction,
          email: learnerProfile.email ?? null,
          manager_id: resolvedManagerId,
          manager_username: resolvedManagerUsername,
        }
      : null,
    courses: req.courses
      ? {
          ...req.courses,
          visibility_mode:
            req.courses.visibility_mode || courseObj?.visibility_mode,
          notification_settings: notifSettings,
        }
      : courseObj
      ? {
          title: courseObj.title,
          duree: courseObj.duree,
          visibility_mode: courseObj.visibility_mode,
          notification_settings: notifSettings,
        }
      : null,
  };
}

export function isLearnerAssignedToManager(
  learner: Partial<Profile> | null | undefined,
  managerProfile: Partial<Profile> | null | undefined,
  managerSessionUsername?: string | null
): boolean {
  if (!learner) return false;
  const mgrId = (managerProfile?.id || '').trim();
  const mgrUsername = (managerProfile?.username || managerSessionUsername || '')
    .trim()
    .toLowerCase();

  if (mgrId && learner.manager_id && learner.manager_id.trim() === mgrId) {
    return true;
  }
  if (
    mgrUsername &&
    learner.manager_username &&
    learner.manager_username.trim().toLowerCase() === mgrUsername
  ) {
    return true;
  }
  return false;
}

export function getManagerCandidates(profiles: Profile[]): Profile[] {
  const managers: Profile[] = [];
  const supervisors: Profile[] = [];

  profiles.forEach((p) => {
    const r = (p.role || 'apprenant').toLowerCase().trim();
    if (r === 'manager') {
      managers.push(p);
    } else if (r === 'formateur' || r === 'admin') {
      supervisors.push(p);
    }
  });

  const byName = (a: Profile, b: Profile) =>
    (a.full_name || a.username).localeCompare(b.full_name || b.username);

  return [...managers.sort(byName), ...supervisors.sort(byName)];
}

export function resolveManagerLabel(
  learner: Partial<Profile>,
  profiles: Profile[]
): string {
  const mgr = profiles.find(
    (p) =>
      (learner.manager_id && p.id === learner.manager_id) ||
      (learner.manager_username && p.username === learner.manager_username)
  );
  if (mgr) return mgr.full_name || mgr.username;
  if (learner.manager_username) return `@${learner.manager_username}`;
  return '';
}

export function parseEmailList(raw?: string | null): string[] {
  if (!raw) return [];
  return Array.from(
    new Set(
      raw
        .split(/[,;\s]+/)
        .map((s) => s.trim())
        .filter((s) => s.includes('@'))
    )
  );
}

export function buildOutlook365ComposeHref(params: {
  recipients: string[];
  subject: string;
  body: string;
}): string {
  const to = params.recipients.filter((e) => e.includes('@')).join(',');
  return `https://outlook.office.com/mail/deeplink/compose?to=${encodeURIComponent(
    to
  )}&subject=${encodeURIComponent(params.subject)}&body=${encodeURIComponent(
    params.body
  )}`;
}

export function buildMailtoHref(params: {
  recipients: string[];
  subject: string;
  body: string;
}): string {
  return buildOutlook365ComposeHref(params);
}

function upgradeLegacyMailtoToOutlook365(rawHref?: string): string | undefined {
  if (!rawHref) return undefined;
  if (rawHref.startsWith('https://outlook.office.com/')) return rawHref;
  if (!rawHref.startsWith('mailto:')) return rawHref;
  try {
    const withoutScheme = rawHref.slice('mailto:'.length);
    const [toPart, queryPart = ''] = withoutScheme.split('?');
    const params = new URLSearchParams(queryPart);
    return buildOutlook365ComposeHref({
      recipients: decodeURIComponent(toPart || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      subject: params.get('subject') || '',
      body: params.get('body') || '',
    });
  } catch {
    return 'https://outlook.office.com/mail/deeplink/compose';
  }
}

export function getNotificationLogs(): NotificationDispatchLog[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(NOTIFICATION_LOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as NotificationDispatchLog[]).map((item) => {
      const upgraded = upgradeLegacyMailtoToOutlook365(
        item.outlookWebHref || item.mailtoHref
      );
      return {
        ...item,
        outlookWebHref: upgraded,
        mailtoHref: upgraded,
      };
    });
  } catch {
    return [];
  }
}

function appendNotificationLog(entry: NotificationDispatchLog): void {
  if (typeof window === 'undefined') return;
  try {
    const prev = getNotificationLogs();
    const next = [entry, ...prev].slice(0, 30);
    localStorage.setItem(NOTIFICATION_LOG_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
}

export async function dispatchEnrollmentNotification(params: {
  requestId?: number | null;
  course: Course;
  learner: Partial<Profile>;
  manager?: Partial<Profile> | null;
  allProfiles: Profile[];
  stage: 'manager_review' | 'trainer_review' | 'approved' | 'rejected';
  reason?: string;
}): Promise<{
  channels: string[];
  recipients: string[];
  mailtoHref?: string;
  webhookDelivered: boolean;
}> {
  const { requestId, course, learner, manager, allProfiles, stage, reason } = params;
  const settings = normalizeCourseNotificationSettings(course.notification_settings);
  const learnerName = learner.full_name || learner.username || 'Apprenant';

  const recipientSet = new Set<string>();

  if (stage === 'manager_review') {
    if (manager?.email && manager.email.includes('@')) {
      recipientSet.add(manager.email.trim());
    }
  }

  if (stage === 'trainer_review' || (!manager && stage === 'manager_review')) {
    allProfiles
      .filter((p) => {
        const r = (p.role || '').toLowerCase();
        return r === 'formateur' || r === 'admin';
      })
      .forEach((p) => {
        if (p.email && p.email.includes('@')) {
          recipientSet.add(p.email.trim());
        }
      });
  }

  if ((stage === 'approved' || stage === 'rejected') && learner.email?.includes('@')) {
    recipientSet.add(learner.email.trim());
  }

  parseEmailList(settings.extraEmails).forEach((em) => recipientSet.add(em));
  const recipients = Array.from(recipientSet);

  const channels: string[] = [];
  if (settings.notifyInApp) channels.push('Plateforme');
  if (settings.notifyByEmail) channels.push('E-mail');
  if (settings.notifyByWebhook && settings.webhookUrl) channels.push('Webhook');

  const stageLabel =
    stage === 'manager_review'
      ? 'Étape 1 : Validation Manager direct requise'
      : stage === 'trainer_review'
      ? 'Étape 2 : Validation Formateur requise'
      : stage === 'approved'
      ? 'Inscription validée'
      : 'Demande refusée';

  const platformUrl =
    typeof window !== 'undefined' ? window.location.origin : 'https://connecteo-learning';

  const subject = `[Connecteo Learning] ${stageLabel} · ${course.title}`;
  const bodyLines = [
    'Bonjour,',
    '',
    `Une action est requise sur Connecteo Learning (${stageLabel}).`,
    `- Apprenant : ${learnerName}${learner.bu ? ` (${learner.bu})` : ''}`,
    `- Formation : ${course.title} (${course.theme} · ${course.duree})`,
    manager
      ? `- Manager direct : ${manager.full_name || manager.username}`
      : '- Manager direct : Non assigné',
    reason ? `- Motif de la demande : "${reason}"` : '',
    '',
    `Accéder à la plateforme pour valider : ${platformUrl}`,
  ].filter(Boolean);

  const outlookWebHref = settings.notifyByEmail
    ? buildOutlook365ComposeHref({
        recipients,
        subject,
        body: bodyLines.join('\n'),
      })
    : undefined;

  let webhookDelivered = false;
  if (settings.notifyByWebhook && settings.webhookUrl) {
    try {
      const res = await fetch(settings.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: 'connecteo_enrollment_workflow',
          stage,
          stageLabel,
          course: {
            id: course.id,
            title: course.title,
            theme: course.theme,
            duree: course.duree,
          },
          learner: {
            name: learnerName,
            username: learner.username,
            email: learner.email || null,
            bu: learner.bu || null,
          },
          manager: manager
            ? {
                name: manager.full_name || manager.username,
                email: manager.email || null,
              }
            : null,
          recipients,
          reason: reason || '',
          platformUrl,
          timestamp: new Date().toISOString(),
        }),
      });
      webhookDelivered = res.ok;
    } catch {
      webhookDelivered = false;
    }
  }

  appendNotificationLog({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    requestId: requestId ?? null,
    courseId: course.id,
    courseTitle: course.title,
    learnerName,
    stage,
    channels,
    recipients,
    webhookDelivered,
    outlookWebHref,
    mailtoHref: outlookWebHref,
    createdAt: new Date().toISOString(),
  });

  return {
    channels,
    recipients,
    mailtoHref: outlookWebHref,
    webhookDelivered,
  };
}

export async function dispatchReassignmentRequiredNotification(params: {
  course: Course;
  learner: Partial<Profile>;
  allProfiles: Profile[];
  score: number;
  attemptsUsed: number;
  maxAttempts: number;
  passingScore: number;
}): Promise<{
  channels: string[];
  recipients: string[];
  mailtoHref?: string;
  webhookDelivered: boolean;
}> {
  const { course, learner, allProfiles, score, attemptsUsed, maxAttempts, passingScore } = params;
  const settings = normalizeCourseNotificationSettings(course.notification_settings);
  const learnerName = learner.full_name || learner.username || 'Apprenant';

  const recipientSet = new Set<string>();
  allProfiles
    .filter((p) => {
      const r = (p.role || '').toLowerCase();
      return r === 'formateur' || r === 'admin';
    })
    .forEach((p) => {
      if (p.email && p.email.includes('@')) {
        recipientSet.add(p.email.trim());
      }
    });
  parseEmailList(settings.extraEmails).forEach((em) => recipientSet.add(em));
  const recipients = Array.from(recipientSet);

  const channels: string[] = ['Plateforme'];
  if (settings.notifyByEmail) channels.push('E-mail');
  if (settings.notifyByWebhook && settings.webhookUrl) channels.push('Webhook');

  const platformUrl =
    typeof window !== 'undefined' ? window.location.origin : 'https://connecteo-learning';
  const subject = `[Connecteo Learning] Réaffectation requise (${attemptsUsed}/${maxAttempts} échecs) · ${course.title}`;
  const bodyLines = [
    'Bonjour,',
    '',
    `Le participant suivant n'a pas atteint la note minimale (${passingScore}%) après ${attemptsUsed} tentative(s) sur ${maxAttempts} :`,
    `- Apprenant : ${learnerName}${learner.bu ? ` (${learner.bu})` : ''}`,
    `- Formation : ${course.title} (${course.theme})`,
    `- Dernier score obtenu : ${score}% (seuil requis : ${passingScore}%)`,
    `- Statut : Cours non validé — Réaffectation formateur requise`,
    '',
    `Accéder à la plateforme pour réaffecter ce cours : ${platformUrl}`,
  ];

  const outlookWebHref = settings.notifyByEmail
    ? buildOutlook365ComposeHref({
        recipients,
        subject,
        body: bodyLines.join('\n'),
      })
    : undefined;

  let webhookDelivered = false;
  if (settings.notifyByWebhook && settings.webhookUrl) {
    try {
      const res = await fetch(settings.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: 'connecteo_course_reassignment_required',
          stage: 'reassignment_required',
          course: { id: course.id, title: course.title, theme: course.theme },
          learner: {
            name: learnerName,
            username: learner.username || null,
            email: learner.email || null,
            bu: learner.bu || null,
          },
          score,
          passingScore,
          attemptsUsed,
          maxAttempts,
          recipients,
          platformUrl,
          timestamp: new Date().toISOString(),
        }),
      });
      webhookDelivered = res.ok;
    } catch {
      webhookDelivered = false;
    }
  }

  appendNotificationLog({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    requestId: null,
    courseId: course.id,
    courseTitle: course.title,
    learnerName,
    stage: 'reassignment_required',
    channels,
    recipients,
    webhookDelivered,
    outlookWebHref,
    mailtoHref: outlookWebHref,
    createdAt: new Date().toISOString(),
  });

  return {
    channels,
    recipients,
    mailtoHref: outlookWebHref,
    webhookDelivered,
  };
}


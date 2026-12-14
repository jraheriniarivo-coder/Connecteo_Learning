import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  ArrowLeft,
  Lock,
  Clock,
  Play,
  Send,
  X,
  Award,
  ShieldCheck,
  Compass,
  Trophy,
  Star,
  Zap,
  GraduationCap,
  ArrowRight,
  Timer,
  CheckCircle2,
  BarChart3,
  Mail,
  UserCheck,
  AlertTriangle,
  FileDown,
  KeyRound,
  Layers,
} from 'lucide-react';
import type {
  Course,
  CourseReassignmentRecord,
  LearningPath,
  Profile,
  ProgressRecord,
  UserSession,
} from '../types';
import {
  downloadAttendanceSheetPdf,
  downloadCourseCertificatePdf,
  type AttendanceRowItem,
} from '../lib/certificate';
import { ActivityChart } from './ActivityChart';
import { APP_STRINGS, parseDurationHours, type AppLanguage } from '../lib/i18n';
import {
  computeLearnerMonthlyTimer,
  formatHoursToHm,
  getEndOfMonthCountdown,
} from '../lib/learningTimer';
import {
  computeExternalAccessSummary,
  formatShortDateFr,
} from '../lib/externalAccess';
import { formatDurationSeconds } from '../lib/platformTimeTracker';
import { getAvailableThemes } from '../lib/customThemes';
import { normalizeCourseNotificationSettings, resolveManagerLabel } from '../lib/managerWorkflow';
import {
  computeLearningPathProgress,
  getQuizAttemptState,
  normalizeQuizSettings,
} from '../lib/lmsEnhancements';
import { findMatchingReassignmentRecord } from '../lib/supabase';

export type LearnerTab = 'dashboard' | 'catalogue' | 'mes-formations';

interface LearnerViewProps {
  activeTab: LearnerTab;
  lang: AppLanguage;
  user: UserSession;
  courses: Course[];
  profiles?: Profile[];
  learningPaths?: LearningPath[];
  userEnrollments: number[];
  userPendingRequests: number[];
  learnerProgress: ProgressRecord[];
  reassignments?: CourseReassignmentRecord[];
  platformTimeSeconds?: number;
  todayTimeSeconds?: number;
  onNavigateTab: (tab: LearnerTab) => void;
  onLaunchCourse: (course: Course) => void;
  onOpenChangePassword?: () => void;
  onRequestEnrollment: (
    courseId: number,
    reason: string
  ) => Promise<{
    error?: string;
    mailtoHref?: string;
    channels?: string[];
    managerName?: string | null;
  }>;
}

const COURSE_ART_STYLES = [
  'bg-gradient-to-br from-[#d8f5ef] to-[#8adbd0] text-[#087d78]',
  'bg-gradient-to-br from-[#e6eeff] to-[#b9caff] text-[#526eb2]',
  'bg-gradient-to-br from-[#fff0d9] to-[#f5cc91] text-[#a96c2d]',
];

export const LearnerView: React.FC<LearnerViewProps> = ({
  activeTab,
  lang,
  user,
  courses,
  profiles = [],
  learningPaths = [],
  userEnrollments,
  userPendingRequests,
  learnerProgress,
  reassignments = [],
  platformTimeSeconds = 0,
  todayTimeSeconds = 0,
  onNavigateTab,
  onLaunchCourse,
  onOpenChangePassword,
  onRequestEnrollment,
}) => {
  const t = APP_STRINGS[lang];

  const [currentTheme, setCurrentTheme] = useState('Toutes');
  const [catalogueSearch, setCatalogueSearch] = useState('');
  const [formationsSearch, setFormationsSearch] = useState('');
  const [formationsFilter, setFormationsFilter] = useState<'all' | 'todo' | 'done'>('all');
  const [selectedCourseId, setSelectedCourseId] = useState<number | null>(null);

  // Enrollment request modal
  const [requestCourse, setRequestCourse] = useState<Course | null>(null);
  const [requestReason, setRequestReason] = useState('');
  const [requestSubmitting, setRequestSubmitting] = useState(false);
  const [requestMsg, setRequestMsg] = useState('');
  const [requestSuccessInfo, setRequestSuccessInfo] = useState<{
    mailtoHref?: string;
    channels: string[];
    managerName?: string | null;
  } | null>(null);

  // Live countdown to end of month for the 3h/month goal timer
  const [countdown, setCountdown] = useState(() => getEndOfMonthCountdown());

  useEffect(() => {
    const id = window.setInterval(() => {
      setCountdown(getEndOfMonthCountdown());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const externalAccess = useMemo(
    () =>
      computeExternalAccessSummary({
        username: user.username,
        user_type: user.user_type,
        company_name: user.company_name,
        access_start_date: user.access_start_date,
        access_end_date: user.access_end_date,
        extension_days: user.extension_days,
        extension_until: user.extension_until,
        extension_reason: user.extension_reason,
      }),
    [user]
  );

  const launchCourseIfAccessible = (course: Course) => {
    if (!externalAccess.isAccessible) return;
    onLaunchCourse(course);
  };

  const publishedCourses = useMemo(
    () => courses.filter((c) => !c.status || c.status === 'published'),
    [courses]
  );

  // Formations accessibles directement par le collaborateur : affectées + obligatoires
  const myCourses = useMemo(
    () =>
      publishedCourses.filter(
        (c) => userEnrollments.includes(c.id) || c.visibility_mode === 'mandatory'
      ),
    [publishedCourses, userEnrollments]
  );

  // Tous les cours visibles dans le catalogue pour ce collaborateur
  const visibleCataloguePool = useMemo(
    () =>
      publishedCourses.filter(
        (c) => c.visibility_mode !== 'assigned_only' || userEnrollments.includes(c.id)
      ),
    [publishedCourses, userEnrollments]
  );

  const completedCourses = useMemo(
    () => publishedCourses.filter((c) => c.progress === 100),
    [publishedCourses]
  );
  const completedCount = completedCourses.length;
  const myCompletedCount = useMemo(
    () => myCourses.filter((c) => c.progress === 100).length,
    [myCourses]
  );

  const validatedHours = useMemo(() => {
    const sum = completedCourses.reduce(
      (acc, c) => acc + parseDurationHours(c.duree),
      0
    );
    return Math.round(sum * 10) / 10;
  }, [completedCourses]);

  const scoredProgress = useMemo(
    () => learnerProgress.filter((p) => p.completed && typeof p.score === 'number'),
    [learnerProgress]
  );
  const avgScore = useMemo(() => {
    if (scoredProgress.length === 0) return null;
    const sum = scoredProgress.reduce((acc, p) => acc + Number(p.score || 0), 0);
    return Math.round(sum / scoredProgress.length);
  }, [scoredProgress]);
  const highScoreCount = useMemo(
    () => scoredProgress.filter((p) => Number(p.score || 0) >= 80).length,
    [scoredProgress]
  );

  const points = completedCount * 100 + highScoreCount * 25;
  const niveau = Math.min(5, 1 + Math.floor(points / 300));
  const niveauLabels: Record<number, string> = {
    1: 'Débutant',
    2: 'En développement',
    3: 'Confirmé',
    4: 'Avancé',
    5: 'Expert',
  };

  const monthlyTimer = useMemo(
    () =>
      computeLearnerMonthlyTimer({
        username: user.username,
        courses: publishedCourses,
        groups: [],
        progressList: learnerProgress,
        enrolledCourseIds: userEnrollments,
        includeMandatory: true,
      }),
    [user.username, publishedCourses, learnerProgress, userEnrollments]
  );

  const selfProfile = useMemo(
    () =>
      profiles.find(
        (p) => (p.username || '').toLowerCase() === user.username.toLowerCase()
      ) || null,
    [profiles, user.username]
  );

  const getCourseOutcome = (course: Course) => {
    const rec = learnerProgress.find((p) => p.course_id === course.id) || null;
    const reassignRec = findMatchingReassignmentRecord(reassignments, course.id, [
      selfProfile?.id,
      user.username,
    ]);
    const settings = normalizeQuizSettings(course.quiz_settings);
    const att = getQuizAttemptState(user.username, course.id, rec, reassignRec);
    const isPassed =
      Boolean(rec?.completed && rec?.passed !== false) ||
      (course.progress === 100 && rec?.passed !== false);
    const isLockedDoubleFail = !isPassed && att.attemptsUsed >= settings.maxAttempts;
    const isRetryableFail =
      !isPassed && att.attemptsUsed > 0 && att.attemptsUsed < settings.maxAttempts;
    const isReassigned = !isPassed && reassignRec?.status === 'reassigned';
    return {
      rec,
      reassignRec,
      settings,
      att,
      isPassed,
      isLockedDoubleFail,
      isRetryableFail,
      isReassigned,
    };
  };

  // Parcours + résultats aux quiz par cours pour affichage sur le tableau de bord
  const courseQuizOverview = useMemo(() => {
    const map = new Map<number, Course>();
    myCourses.forEach((c) => map.set(c.id, c));
    learnerProgress.forEach((rec) => {
      if (!map.has(rec.course_id)) {
        const found = publishedCourses.find((c) => c.id === rec.course_id);
        if (found) map.set(found.id, found);
      }
    });
    return Array.from(map.values()).map((c) => {
      const outcome = getCourseOutcome(c);
      const score =
        typeof outcome.rec?.score === 'number'
          ? outcome.rec.score
          : typeof c.score === 'number'
          ? c.score
          : null;
      return {
        course: c,
        completed: outcome.isPassed,
        score,
        completedAt: outcome.rec?.completed_at || null,
        ...outcome,
      };
    });
  }, [myCourses, learnerProgress, publishedCourses, reassignments, selfProfile?.id, user.username]);

  const availableThemesList = useMemo(
    () => getAvailableThemes(publishedCourses),
    [publishedCourses]
  );

  const catalogueThemes = useMemo(
    () => ['Toutes', ...availableThemesList],
    [availableThemesList]
  );

  const assignedManagerLabel = useMemo(() => {
    const label = resolveManagerLabel(
      { manager_id: user.manager_id, manager_username: user.manager_username },
      profiles
    );
    return label || '';
  }, [user.manager_id, user.manager_username, profiles]);

  const visibleCursusSummaries = useMemo(() => {
    const companyLower = (externalAccess.companyName || '').trim().toLowerCase();
    const filtered = learningPaths.filter((path) => {
      if (path.target_category === 'interne' && externalAccess.userType !== 'interne') {
        return false;
      }
      if (path.target_category === 'externe' && externalAccess.userType !== 'externe') {
        return false;
      }
      if (
        path.target_category === 'externe' &&
        path.target_company &&
        path.target_company.trim().toLowerCase() !== companyLower
      ) {
        return false;
      }
      return path.course_ids.length > 0;
    });
    const ids = [selfProfile?.id, user.username].filter((v): v is string => Boolean(v));
    return filtered.map((path) =>
      computeLearningPathProgress({
        path,
        courses: publishedCourses,
        progressRecords: learnerProgress,
        userIdentifiers: ids,
      })
    );
  }, [learningPaths, externalAccess, selfProfile?.id, user.username, publishedCourses, learnerProgress]);

  const personalAlerts = useMemo(() => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const todayMs = new Date(`${todayIso}T00:00:00Z`).getTime();
    const list: Array<{ id: string; severity: 'expired' | 'soon'; text: string; course?: Course }> = [];

    if (externalAccess.userType === 'externe' && externalAccess.effectiveEndDate) {
      const endMs = new Date(`${externalAccess.effectiveEndDate.slice(0, 10)}T00:00:00Z`).getTime();
      const days = Math.round((endMs - todayMs) / 86400000);
      if (days >= 0 && days <= 7) {
        list.push({
          id: 'ext_soon',
          severity: days <= 3 ? 'expired' : 'soon',
          text:
            days === 0
              ? `Votre accès externe expire aujourd'hui (${formatShortDateFr(externalAccess.effectiveEndDate)}).`
              : `Votre accès externe expire dans ${days} jour(s) (${formatShortDateFr(externalAccess.effectiveEndDate)}).`,
        });
      }
    }

    myCourses.forEach((c) => {
      const outcome = getCourseOutcome(c);
      if (outcome.isLockedDoubleFail) {
        list.push({
          id: `locked_${c.id}`,
          severity: 'expired',
          text: `Cours non validé : « ${c.title} » (${outcome.att.attemptsUsed}/${outcome.settings.maxAttempts} tentatives échouées). Demandez à votre formateur de vous le réaffecter.`,
        });
        return;
      }
      if (outcome.isPassed || !c.deadline) return;
      const dlMs = new Date(`${c.deadline.slice(0, 10)}T00:00:00Z`).getTime();
      if (Number.isNaN(dlMs)) return;
      const days = Math.round((dlMs - todayMs) / 86400000);
      if (days <= 7) {
        list.push({
          id: `course_${c.id}`,
          severity: days <= 3 ? 'expired' : 'soon',
          course: c,
          text:
            days < 0
              ? `Échéance dépassée de ${Math.abs(days)}j pour « ${c.title} » (${formatShortDateFr(c.deadline)}).`
              : days === 0
              ? `Échéance aujourd'hui pour « ${c.title} ».`
              : `Échéance dans ${days}j pour « ${c.title} » (${formatShortDateFr(c.deadline)}).`,
        });
      }
    });

    return list;
  }, [externalAccess, myCourses, learnerProgress, reassignments, selfProfile?.id, user.username]);

  const handleDownloadAttendance = async () => {
    const rows: AttendanceRowItem[] = myCourses.map((c) => {
      const rec = learnerProgress.find((p) => p.course_id === c.id);
      return {
        courseTitle: c.title,
        theme: c.theme,
        duree: c.duree,
        statusLabel: c.progress === 100 || rec?.completed ? 'Validé' : c.progress ? 'En cours' : 'À faire',
        score: typeof rec?.score === 'number' ? rec.score : typeof c.score === 'number' ? c.score : null,
        completedAt: rec?.completed_at || null,
        timeSpentSeconds: rec?.time_spent_seconds || 0,
      };
    });
    await downloadAttendanceSheetPdf({
      learnerName: user.name,
      username: user.username,
      matricule: selfProfile?.matricule,
      userType: externalAccess.userType,
      companyName: externalAccess.companyName,
      bu: selfProfile?.bu,
      fonction: selfProfile?.fonction,
      accessWindowLabel:
        externalAccess.userType === 'externe' && externalAccess.effectiveEndDate
          ? `Jusqu'au ${formatShortDateFr(externalAccess.effectiveEndDate)}`
          : undefined,
      totalPlatformSeconds: platformTimeSeconds,
      rows,
    });
  };

  const themeStats = useMemo(() => {
    return availableThemesList.map((theme) => {
      const tc = myCourses.filter((c) => c.theme === theme);
      const done = tc.filter((c) => c.progress === 100).length;
      const pct = tc.length > 0 ? Math.round((done / tc.length) * 100) : 0;
      return { theme, total: tc.length, done, pct };
    });
  }, [myCourses, availableThemesList]);

  // Badges & Gamification calculés sur les données réelles
  const badges = useMemo(() => {
    const completedThemes = new Set(completedCourses.map((c) => c.theme)).size;
    const mandatoryList = publishedCourses.filter((c) => c.visibility_mode === 'mandatory');
    const mandatoryDone = mandatoryList.filter((c) => c.progress === 100).length;

    return [
      {
        id: 'first-step',
        title: 'Premier pas',
        desc: 'Terminer votre première formation',
        progressText: `${Math.min(completedCount, 1)}/1`,
        unlocked: completedCount >= 1,
        Icon: Zap,
      },
      {
        id: 'excellence',
        title: 'Excellence',
        desc: 'Obtenir au moins 80% à une évaluation',
        progressText: `${Math.min(highScoreCount, 1)}/1`,
        unlocked: highScoreCount >= 1,
        Icon: Star,
      },
      {
        id: 'versatile',
        title: 'Polyvalent',
        desc: 'Valider 2 thématiques différentes',
        progressText: `${Math.min(completedThemes, 2)}/2`,
        unlocked: completedThemes >= 2,
        Icon: Compass,
      },
      {
        id: 'compliance',
        title: 'Conformité',
        desc: 'Valider toutes les formations obligatoires',
        progressText:
          mandatoryList.length > 0
            ? `${mandatoryDone}/${mandatoryList.length}`
            : '0/0',
        unlocked: mandatoryList.length > 0 && mandatoryDone === mandatoryList.length,
        Icon: ShieldCheck,
      },
      {
        id: 'regular',
        title: 'Assiduité',
        desc: 'Terminer 3 formations sur la plateforme',
        progressText: `${Math.min(completedCount, 3)}/3`,
        unlocked: completedCount >= 3,
        Icon: Award,
      },
      {
        id: 'expert',
        title: 'Expert Connecteo',
        desc: 'Terminer 5 formations avec succès',
        progressText: `${Math.min(completedCount, 5)}/5`,
        unlocked: completedCount >= 5,
        Icon: Trophy,
      },
    ];
  }, [completedCourses, completedCount, highScoreCount, publishedCourses]);

  const unlockedBadgesCount = useMemo(
    () => badges.filter((b) => b.unlocked).length,
    [badges]
  );

  // Catalogue filtered
  const themeCounts = useMemo(() => {
    const counts: Record<string, number> = { Toutes: visibleCataloguePool.length };
    availableThemesList.forEach((th) => {
      counts[th] = visibleCataloguePool.filter((c) => c.theme === th).length;
    });
    return counts;
  }, [visibleCataloguePool, availableThemesList]);

  const catalogueCourses = useMemo(() => {
    const q = catalogueSearch.trim().toLowerCase();
    return visibleCataloguePool.filter((c) => {
      if (currentTheme !== 'Toutes' && c.theme !== currentTheme) return false;
      if (
        q &&
        !c.title.toLowerCase().includes(q) &&
        !(c.description || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [visibleCataloguePool, currentTheme, catalogueSearch]);

  const selectedCourse = useMemo(
    () => publishedCourses.find((c) => c.id === selectedCourseId) || null,
    [publishedCourses, selectedCourseId]
  );

  const filteredMyCourses = useMemo(() => {
    const q = formationsSearch.trim().toLowerCase();
    return myCourses.filter((c) => {
      const done = c.progress === 100;
      if (formationsFilter === 'todo' && done) return false;
      if (formationsFilter === 'done' && !done) return false;
      if (
        q &&
        !c.title.toLowerCase().includes(q) &&
        !(c.description || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [myCourses, formationsSearch, formationsFilter]);

  const handleSendRequest = async () => {
    if (!requestCourse) return;
    if (!requestReason.trim()) {
      setRequestMsg('Veuillez indiquer le motif de votre demande.');
      return;
    }
    setRequestSubmitting(true);
    setRequestMsg('');
    const res = await onRequestEnrollment(requestCourse.id, requestReason.trim());
    setRequestSubmitting(false);
    if (res.error) {
      setRequestMsg(`Erreur : ${res.error}`);
      return;
    }
    if (res.mailtoHref) {
      setRequestSuccessInfo({
        mailtoHref: res.mailtoHref,
        channels: res.channels || ['Plateforme', 'E-mail'],
        managerName: res.managerName || assignedManagerLabel || null,
      });
      setRequestReason('');
      return;
    }
    setRequestCourse(null);
    setRequestSuccessInfo(null);
    setRequestReason('');
  };

  return (
    <div className="space-y-5">
      {externalAccess.userType === 'externe' && (
        <div
          className={`connecteo-panel p-4 border ${
            externalAccess.isAccessible
              ? 'border-[#cce1e1] bg-[#f6fbfb]'
              : 'border-[#f0c9c5] bg-[#fdf2f1]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5">
              <p className="font-extrabold text-[#096475]">
                Espace Entreprise Externe
                {externalAccess.companyName ? ` · ${externalAccess.companyName}` : ''}
              </p>
              <p className="text-[#5d6c71] tabular-nums">
                {externalAccess.startDate || externalAccess.effectiveEndDate
                  ? `Période d'accès : ${formatShortDateFr(
                      externalAccess.startDate
                    )} → ${formatShortDateFr(externalAccess.effectiveEndDate)}`
                  : 'Accès ouvert sans échéance'}
                {externalAccess.hasExtension
                  ? ` · Extension congés (${
                      externalAccess.extensionDays > 0
                        ? `+${externalAccess.extensionDays}j`
                        : `jusqu'au ${formatShortDateFr(externalAccess.extensionUntil)}`
                    })`
                  : ''}
              </p>
            </div>
            <span
              className={`font-bold ${
                externalAccess.isAccessible ? 'text-[#087c78]' : 'text-[#c0392b]'
              }`}
            >
              {externalAccess.isAccessible
                ? externalAccess.statusLabel
                : `${externalAccess.statusLabel} — Contactez votre formateur Connecteo pour prolonger votre accès`}
            </span>
          </div>
        </div>
      )}

      {/* TABLEAU DE BORD APPRENANT */}
      {activeTab === 'dashboard' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-[10px] font-bold tracking-[1.3px] text-[#0b9892] uppercase mb-1.5">
                {t.dashboard}
              </p>
              <h1 className="font-display text-[26px] font-extrabold tracking-tight text-[#172b36] leading-tight">
                {t.greetingPrefix} {user.name}{' '}
                <span className="text-[#00afa9] text-xl" aria-hidden="true">
                  ✳
                </span>
              </h1>
              <p className="text-xs text-[#71818a] mt-1.5">{t.welcomeLearnerSub}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleDownloadAttendance()}
                className="h-9 px-3 rounded-lg border border-[#dce6e8] bg-white hover:bg-[#f6f9fa] text-[#096475] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>Émargement PDF</span>
              </button>
              {onOpenChangePassword && (
                <button
                  type="button"
                  onClick={onOpenChangePassword}
                  className="h-9 px-3 rounded-lg border border-[#dce6e8] bg-white hover:bg-[#f6f9fa] text-[#53666f] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Mot de passe</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigateTab('mes-formations')}
                className="h-9 px-3.5 rounded-lg border border-[#dce6e8] bg-white hover:bg-[#f6f9fa] text-[#53666f] text-xs font-bold cursor-pointer transition-colors whitespace-nowrap"
              >
                {t.myCourses}
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('catalogue')}
                className="h-9 px-3.5 rounded-lg bg-[#00afa9] hover:bg-[#087d7a] text-white text-xs font-bold flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap"
              >
                <Compass className="w-3.5 h-3.5" />
                <span>{t.exploreCatalog}</span>
              </button>
            </div>
          </div>

          {personalAlerts.length > 0 && (
            <div className="connecteo-panel p-4 border-[#f2d6ae] bg-[#fffaf2] space-y-2">
              <div className="flex items-center gap-2 text-xs font-extrabold text-[#b45309]">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Échéances prioritaires ({personalAlerts.length})</span>
              </div>
              <div className="space-y-1.5">
                {personalAlerts.map((al) => (
                  <div
                    key={al.id}
                    className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#4b626d]"
                  >
                    <span>{al.text}</span>
                    {al.course && (
                      <button
                        type="button"
                        disabled={!externalAccess.isAccessible}
                        onClick={() => launchCourseIfAccessible(al.course!)}
                        className="font-bold text-[#087c78] hover:underline cursor-pointer"
                      >
                        Ouvrir le module →
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 4 KPI Cards avec pastilles iconiques teintées */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <article className="connecteo-panel p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[#64777f]">
                <span>Niveau &amp; Points</span>
                <span className="w-8 h-8 rounded-[9px] bg-[#e7f7f5] text-[#069a93] flex items-center justify-center">
                  <Trophy className="w-4 h-4" />
                </span>
              </div>
              <div className="font-display text-[28px] font-extrabold tracking-tight text-[#172b36] my-2.5 tabular-nums">
                Niv. {niveau}
              </div>
              <div className="text-[11px] text-[#71818a] tabular-nums">
                <span className="font-bold text-[#078b76]">{points} pts</span> ·{' '}
                {niveauLabels[niveau]}
              </div>
            </article>

            <article className="connecteo-panel p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[#64777f]">
                <span>Mes parcours</span>
                <span className="w-8 h-8 rounded-[9px] bg-[#eaf1ff] text-[#5179c6] flex items-center justify-center">
                  <GraduationCap className="w-4 h-4" />
                </span>
              </div>
              <div className="font-display text-[28px] font-extrabold tracking-tight text-[#172b36] my-2.5 tabular-nums">
                {myCompletedCount}
                <span className="text-base ml-1 font-bold text-[#71818a]">
                  / {myCourses.length}
                </span>
              </div>
              <div className="text-[11px] text-[#71818a] tabular-nums">
                {Math.max(0, myCourses.length - myCompletedCount)} formation(s) restante(s)
              </div>
            </article>

            <article className="connecteo-panel p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[#64777f]">
                <span>{t.avgScore}</span>
                <span className="w-8 h-8 rounded-[9px] bg-[#f0eaff] text-[#8563c4] flex items-center justify-center">
                  <Award className="w-4 h-4" />
                </span>
              </div>
              <div className="font-display text-[28px] font-extrabold tracking-tight text-[#172b36] my-2.5 tabular-nums">
                {avgScore != null ? (
                  <>
                    {avgScore}
                    <span className="text-base ml-0.5 font-bold text-[#71818a]">%</span>
                  </>
                ) : (
                  '—'
                )}
              </div>
              <div className="text-[11px] text-[#71818a] tabular-nums">
                {unlockedBadgesCount}/{badges.length} badge(s) débloqué(s)
              </div>
            </article>

            <article className="connecteo-panel p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[#64777f]">
                <span>{t.hoursLearned}</span>
                <span className="w-8 h-8 rounded-[9px] bg-[#fff2e4] text-[#d28b3e] flex items-center justify-center">
                  <Clock className="w-4 h-4" />
                </span>
              </div>
              <div className="font-display text-[28px] font-extrabold tracking-tight text-[#172b36] my-2.5 tabular-nums">
                {validatedHours}
                <span className="text-base ml-1 font-bold text-[#71818a]">h</span>
              </div>
              <div className="text-[11px] text-[#71818a] tabular-nums">
                {completedCount} formation(s) validée(s) ·{' '}
                <span className="font-semibold text-[#087c78]">
                  Présence : {formatDurationSeconds(platformTimeSeconds)}
                </span>
                {todayTimeSeconds > 0
                  ? ` (${formatDurationSeconds(todayTimeSeconds)} auj.)`
                  : ''}
              </div>
            </article>
          </section>

          {/* Timer Objectif Mensuel 3h / mois */}
          <section className="connecteo-panel p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <span className="w-10 h-10 rounded-xl bg-[#e7f7f5] text-[#087d7a] flex items-center justify-center shrink-0">
                  <Timer className="w-5 h-5" />
                </span>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[15px] font-bold text-[#172b36] tracking-tight">
                      Timer objectif mensuel : 3h 00 / mois
                    </h2>
                    <span
                      className={`px-2 py-0.5 rounded-[5px] text-[10px] font-bold ${
                        monthlyTimer.status === 'goal_reached'
                          ? 'bg-[#e7f7ef] text-[#26845c]'
                          : monthlyTimer.status === 'aligned'
                          ? 'bg-[#e8f8f6] text-[#087c78]'
                          : 'bg-[#fff2e4] text-[#bc7545]'
                      }`}
                    >
                      {monthlyTimer.status === 'goal_reached'
                        ? 'Objectif 3h atteint'
                        : monthlyTimer.status === 'aligned'
                        ? 'Parcours aligné sur 3h'
                        : `Compléter avec +${formatHoursToHm(monthlyTimer.missingAssignmentHours)}`}
                    </span>
                  </div>
                  <p className="text-xs text-[#71818a] mt-0.5 capitalize">
                    Période : {monthlyTimer.monthLabel} · Heures alignées avec vos formations affectées et obligatoires
                  </p>
                </div>
              </div>

              {/* Compte à rebours fin de mois */}
              <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#f6f9fa] border border-[#e5ecee]">
                <span className="text-[11px] font-semibold text-[#64777f]">
                  Fin de période :
                </span>
                <span className="font-mono-tabular text-xs font-extrabold text-[#172b36]">
                  {countdown.days}j {String(countdown.hours).padStart(2, '0')}h{' '}
                  {String(countdown.minutes).padStart(2, '0')}m{' '}
                  {String(countdown.seconds).padStart(2, '0')}s
                </span>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-[#fbfdfd] border border-[#e5ecee]">
                <p className="text-[11px] text-[#71818a]">Validées ce mois-ci</p>
                <p className="font-display text-lg font-extrabold text-[#172b36] mt-0.5 tabular-nums">
                  {formatHoursToHm(monthlyTimer.completedThisMonthHours)}
                  <span className="text-xs font-semibold text-[#71818a] ml-1">/ 3h 00</span>
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#fbfdfd] border border-[#e5ecee]">
                <p className="text-[11px] text-[#71818a]">Reste dans votre timer</p>
                <p className="font-display text-lg font-extrabold text-[#087c78] mt-0.5 tabular-nums">
                  {monthlyTimer.remainingTimerHours > 0
                    ? formatHoursToHm(monthlyTimer.remainingTimerHours)
                    : '0h 00 (Atteint)'}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#fbfdfd] border border-[#e5ecee]">
                <p className="text-[11px] text-[#71818a]">Cours assignés en attente</p>
                <p className="font-display text-lg font-extrabold text-[#172b36] mt-0.5 tabular-nums">
                  {formatHoursToHm(monthlyTimer.assignedPendingHours)}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#fbfdfd] border border-[#e5ecee]">
                <p className="text-[11px] text-[#71818a]">Couverture de l&apos;objectif</p>
                <p className="font-display text-lg font-extrabold text-[#172b36] mt-0.5 tabular-nums">
                  {monthlyTimer.coveragePct}%
                </p>
              </div>
            </div>

            <div className="mt-3 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[#71818a] tabular-nums">
                <span>Progression réalisée ce mois ({monthlyTimer.progressPct}%)</span>
                <span>
                  Total planifié + validé : {formatHoursToHm(monthlyTimer.totalCoveredHours)} / 3h 00
                </span>
              </div>
              <div className="relative h-2.5 rounded-full bg-[#edf2f3] overflow-hidden">
                <div
                  className="absolute inset-y-0 left-0 bg-[#b6e7e3] rounded-full transition-all"
                  style={{ width: `${monthlyTimer.coveragePct}%` }}
                />
                <div
                  className="absolute inset-y-0 left-0 bg-[#00afa9] rounded-full transition-all"
                  style={{ width: `${monthlyTimer.progressPct}%` }}
                />
              </div>
            </div>
          </section>

          {/* Activité d'apprentissage + Avancement par thématique */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <div className="xl:col-span-7">
              <ActivityChart
                progressList={learnerProgress}
                targetDenominator={Math.max(1, myCourses.length)}
                lang={lang}
              />
            </div>

            <section className="xl:col-span-5 connecteo-panel p-5 flex flex-col justify-between">
              <div className="flex items-start justify-between gap-3 mb-4">
                <div>
                  <h2 className="text-[15px] font-bold text-[#172b36] tracking-tight">
                    Avancement par thématique
                  </h2>
                  <p className="text-xs text-[#71818a] mt-1">
                    Progression sur vos parcours affectés et obligatoires
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateTab('mes-formations')}
                  className="text-xs font-bold text-[#078c86] hover:underline cursor-pointer whitespace-nowrap"
                >
                  {t.seeAll}
                </button>
              </div>

              <div className="space-y-4">
                {themeStats.map((st) => (
                  <div key={st.theme}>
                    <div className="flex items-center justify-between text-xs font-semibold text-[#172b36] mb-1.5">
                      <span>{st.theme}</span>
                      <span className="font-mono-tabular text-[11px] font-bold text-[#087c78]">
                        {st.done}/{st.total} · {st.pct}%
                      </span>
                    </div>
                    <div className="h-1.5 bg-[#edf2f3] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#00afa9] rounded-full transition-all"
                        style={{ width: `${st.pct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Parcours multi-modules (Cursus) */}
          {visibleCursusSummaries.length > 0 && (
            <section className="connecteo-panel p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded-lg bg-[#e8f8f6] text-[#087c78] flex items-center justify-center">
                    <Layers className="w-4 h-4" />
                  </span>
                  <div>
                    <h2 className="text-[15px] font-bold text-[#172b36] tracking-tight">
                      Parcours multi-modules (Cursus)
                    </h2>
                    <p className="text-xs text-[#71818a]">
                      Complétez tous les modules d&apos;un parcours pour obtenir votre certificat global officiel Connecteo (PDF + QR).
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {visibleCursusSummaries.map((sum) => (
                  <div
                    key={sum.path.id}
                    className="rounded-xl border border-[#dce7e9] bg-[#fbfdfd] p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-bold text-[#172b36]">{sum.path.title}</h3>
                        {sum.path.description && (
                          <p className="text-xs text-[#71818a] mt-0.5">{sum.path.description}</p>
                        )}
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-bold shrink-0 tabular-nums ${
                          sum.completedAll
                            ? 'bg-[#e7f7ef] text-[#26845c]'
                            : 'bg-[#e8f8f6] text-[#087c78]'
                        }`}
                      >
                        {sum.completedCount}/{sum.totalCount} · {sum.percent}%
                      </span>
                    </div>

                    <div className="h-2 rounded-full bg-[#edf2f3] overflow-hidden">
                      <div
                        className="h-full bg-[#00afa9] rounded-full transition-all"
                        style={{ width: `${sum.percent}%` }}
                      />
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {sum.orderedCourses.map((c, idx) => {
                        const isDone =
                          c.progress === 100 ||
                          learnerProgress.some((r) => r.course_id === c.id && r.completed);
                        return (
                          <button
                            key={c.id}
                            type="button"
                            disabled={!externalAccess.isAccessible}
                            onClick={() => launchCourseIfAccessible(c)}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border cursor-pointer transition-colors ${
                              isDone
                                ? 'bg-[#e7f7ef] border-[#bde4cf] text-[#26845c]'
                                : 'bg-white border-[#dce7e9] text-[#172b36] hover:border-[#00afa9]'
                            }`}
                          >
                            {idx + 1}. {c.title} {isDone ? '✓' : ''}
                          </button>
                        );
                      })}
                    </div>

                    {sum.completedAll && (
                      <button
                        type="button"
                        onClick={() =>
                          void downloadCourseCertificatePdf({
                            learnerName: user.name,
                            courseTitle: sum.path.title,
                            theme: sum.path.theme || 'Cursus Connecteo',
                            courseId: sum.path.id,
                            score: sum.avgScore ?? 100,
                            completedAt: sum.lastCompletedAt || undefined,
                            companyName: externalAccess.companyName,
                            bu: selfProfile?.bu,
                            matricule: selfProfile?.matricule,
                            isCursus: true,
                            modulesSummary: `Modules validés : ${sum.orderedCourses
                              .map((m) => m.title)
                              .join(' · ')}`,
                          })
                        }
                        className="h-8 px-3 rounded-lg bg-[#096475] hover:bg-[#064a57] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Award className="w-3.5 h-3.5" />
                        <span>Certificat de Cursus PDF (QR)</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Cours à suivre (Cartes avec anneaux concentriques) */}
          <section className="connecteo-panel p-5">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h2 className="text-[15px] font-bold text-[#172b36] tracking-tight">
                  Cours à suivre
                </h2>
                <p className="text-xs text-[#71818a] mt-1">
                  Reprenez ou démarrez rapidement vos formations prioritaires
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('catalogue')}
                className="text-xs font-bold text-[#078c86] hover:underline cursor-pointer whitespace-nowrap"
              >
                {t.viewCatalog}
              </button>
            </div>

            {myCourses.length === 0 ? (
              <p className="text-xs text-[#71818a] py-6 text-center">
                Aucune formation assignée pour le moment. Consultez le catalogue pour demander une inscription.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {myCourses.slice(0, 3).map((course, idx) => {
                  const outcome = getCourseOutcome(course);
                  const pct = outcome.isPassed ? 100 : course.progress || 0;
                  const artClass = COURSE_ART_STYLES[idx % COURSE_ART_STYLES.length];
                  return (
                    <article
                      key={course.id}
                      className="border border-[#e5ecee] rounded-xl overflow-hidden bg-white hover:border-[#00afa9] transition-colors flex flex-col"
                    >
                      <div
                        className={`course-art-header h-24 px-4 flex items-center justify-center ${artClass}`}
                      >
                        <span className="absolute top-2.5 left-2.5 px-2 py-1 rounded bg-white/85 text-[10px] font-bold text-[#172b36] z-10">
                          {outcome.isReassigned
                            ? `Réaffectation #${(outcome.reassignRec?.reassignmentCount || 1) + 1}`
                            : course.visibility_mode === 'mandatory'
                            ? 'Obligatoire'
                            : course.theme}
                        </span>
                        <span className="relative z-10 font-display text-2xl font-extrabold tracking-tight">
                          Niv. {course.niveau}
                        </span>
                      </div>

                      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                        <div>
                          <h3 className="font-display text-[13px] font-bold text-[#172b36] leading-snug line-clamp-2 min-h-[36px]">
                            {course.title}
                          </h3>
                          <div className="flex items-center justify-between text-[11px] text-[#71818a] mt-1.5">
                            <span>{course.theme}</span>
                            <span className="tabular-nums">{course.duree}</span>
                          </div>
                        </div>

                        <div>
                          <div className="flex items-center justify-between text-[11px] text-[#71818a] mb-1.5 tabular-nums">
                            <span>
                              {outcome.isLockedDoubleFail ? (
                                <span className="text-[#c0392b] font-bold">
                                  Non validé ({outcome.att.attemptsUsed}/{outcome.settings.maxAttempts})
                                </span>
                              ) : outcome.isRetryableFail ? (
                                <span className="text-[#b45309] font-bold">
                                  Échoué ({outcome.att.attemptsUsed}/{outcome.settings.maxAttempts}) · 1 essai
                                </span>
                              ) : outcome.isPassed ? (
                                course.score != null
                                  ? `Réussi · Quiz ${course.score}%`
                                  : 'Terminé'
                              ) : pct > 0 ? (
                                'En cours'
                              ) : (
                                'À démarrer'
                              )}
                            </span>
                            <strong className="text-[#172b36]">
                              {course.score != null ? `${course.score}%` : `${pct}%`}
                            </strong>
                          </div>
                          <div className="h-1.5 rounded-full bg-[#edf2f3] overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                outcome.isLockedDoubleFail
                                  ? 'bg-[#c0392b]'
                                  : outcome.isRetryableFail
                                  ? 'bg-[#d97706]'
                                  : 'bg-[#00afa9]'
                              }`}
                              style={{ width: `${outcome.isLockedDoubleFail ? 100 : pct}%` }}
                            />
                          </div>

                          {outcome.isLockedDoubleFail ? (
                            <div className="mt-3 p-2 rounded-md bg-[#fdf2f2] border border-[#f2c6c8] text-[10px] font-bold text-[#b81d24] text-center">
                              Cours non validé — demandez à votre formateur de le réaffecter
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={!externalAccess.isAccessible}
                              onClick={() => launchCourseIfAccessible(course)}
                              className="mt-3 w-full h-8 rounded-md border border-[#dfe9e9] bg-white hover:bg-[#effaf8] disabled:opacity-50 disabled:cursor-not-allowed text-[#087f7a] text-[11px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                            >
                              <span>
                                {outcome.isPassed
                                  ? 'Revoir le cours'
                                  : outcome.isRetryableFail
                                  ? 'Repasser le cours'
                                  : pct > 0
                                  ? 'Continuer'
                                  : 'Commencer'}
                              </span>
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Résultats des quiz par cours — Visibilité du parcours */}
          <section className="connecteo-panel p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-lg bg-[#e8f8f6] text-[#087c78] flex items-center justify-center">
                  <BarChart3 className="w-4 h-4" />
                </span>
                <div>
                  <h2 className="text-[15px] font-bold text-[#172b36] tracking-tight">
                    Résultats aux quiz &amp; progression de mon parcours
                  </h2>
                  <p className="text-xs text-[#71818a]">
                    Chaque quiz validé affiche son pourcentage de réussite pour visualiser votre avancée
                  </p>
                </div>
              </div>
              <span className="text-xs font-bold text-[#087c78] tabular-nums">
                {courseQuizOverview.filter((item) => item.score !== null).length} /{' '}
                {courseQuizOverview.length} quiz noté(s)
              </span>
            </div>

            {courseQuizOverview.length === 0 ? (
              <p className="text-xs text-[#71818a] py-4 text-center">
                Aucun cours dans votre parcours pour le moment.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {courseQuizOverview.map(
                  ({ course, completed, score, isLockedDoubleFail, isRetryableFail, att, settings }) => {
                    const quizPct = score !== null ? score : completed ? 100 : 0;
                    const barColor =
                      isLockedDoubleFail
                        ? 'bg-[#c0392b]'
                        : score === null
                        ? 'bg-[#d5e0e2]'
                        : completed
                        ? 'bg-[#00afa9]'
                        : 'bg-[#ffa900]';

                    return (
                      <div
                        key={course.id}
                        className="p-3.5 rounded-xl border border-[#e5ecee] bg-[#fbfdfd] flex flex-col gap-2.5"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#172b36] truncate">
                              {course.title}
                            </p>
                            <p className="text-[11px] text-[#71818a] mt-0.5">
                              {course.theme} · {course.duree}
                            </p>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-[5px] text-[10px] font-bold shrink-0 tabular-nums ${
                              isLockedDoubleFail
                                ? 'bg-[#fdecec] text-[#b81d24]'
                                : score !== null
                                ? completed
                                  ? 'bg-[#e7f7ef] text-[#26845c]'
                                  : 'bg-[#fff2e4] text-[#bc7545]'
                                : completed
                                ? 'bg-[#e8f8f6] text-[#087c78]'
                                : 'bg-[#eef3f4] text-[#64767e]'
                            }`}
                          >
                            {isLockedDoubleFail
                              ? `Non validé (${score ?? 0}% · ${att.attemptsUsed}/${settings.maxAttempts})`
                              : score !== null
                              ? `Quiz : ${score}%`
                              : completed
                              ? 'Validé (100%)'
                              : 'Quiz à passer'}
                          </span>
                        </div>

                        <div className="space-y-1">
                          <div className="h-2 rounded-full bg-[#edf2f3] overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${barColor}`}
                              style={{ width: `${quizPct}%` }}
                            />
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-[#71818a]">
                            <span className="inline-flex items-center gap-1">
                              {completed && (
                                <CheckCircle2 className="w-3 h-3 text-[#26845c]" />
                              )}
                              {isLockedDoubleFail
                                ? 'Réaffectation formateur requise'
                                : isRetryableFail
                                ? `Échoué (${att.attemptsUsed}/${settings.maxAttempts}) · 1 essai restant`
                                : completed
                                ? 'Module terminé (Réussi)'
                                : 'En attente de validation'}
                            </span>
                            {!isLockedDoubleFail && (
                              <button
                                type="button"
                                disabled={!externalAccess.isAccessible}
                                onClick={() => launchCourseIfAccessible(course)}
                                className="font-bold text-[#087c78] hover:underline disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                              >
                                {completed
                                  ? 'Revoir'
                                  : isRetryableFail
                                  ? 'Repasser le cours →'
                                  : 'Passer le quiz →'}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  }
                )}
              </div>
            )}
          </section>

          {/* Badges & Gamification */}
          <section className="connecteo-panel p-5 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-[15px] font-bold text-[#172b36] tracking-tight">
                  Badges et distinctions
                </h2>
                <p className="text-xs text-[#71818a] mt-0.5">
                  Débloquez vos jalons en validant vos parcours et évaluations
                </p>
              </div>
              <span className="text-xs font-bold text-[#087c78] tabular-nums">
                {unlockedBadgesCount} / {badges.length} obtenu(s)
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {badges.map((b) => {
                const Icon = b.Icon;
                return (
                  <div
                    key={b.id}
                    className={`p-3.5 rounded-xl border flex items-start gap-3 transition-colors ${
                      b.unlocked
                        ? 'bg-[#e8f8f6] border-[#b7e4e0]'
                        : 'bg-[#fbfdfd] border-[#e5ecee] opacity-75'
                    }`}
                  >
                    <div
                      className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                        b.unlocked
                          ? 'bg-[#00afa9] text-white'
                          : 'bg-[#edf2f3] text-[#71818a]'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold text-[#172b36] truncate">
                          {b.title}
                        </p>
                        <span
                          className={`text-[11px] font-mono-tabular font-bold shrink-0 ${
                            b.unlocked ? 'text-[#087c78]' : 'text-[#71818a]'
                          }`}
                        >
                          {b.progressText}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#71818a] mt-0.5 leading-snug">
                        {b.desc}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Mes résultats & certificats */}
          <section className="connecteo-panel overflow-hidden">
            <div className="px-5 py-4 border-b border-[#e5ecee] flex items-center justify-between gap-4">
              <div>
                <h2 className="text-[15px] font-bold text-[#172b36]">
                  Historique de mes résultats
                </h2>
                <p className="text-xs text-[#71818a] mt-0.5">
                  Téléchargez vos certificats nominatifs dès validation
                </p>
              </div>
              <span className="text-xs font-semibold text-[#71818a] tabular-nums">
                {learnerProgress.length} résultat(s)
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#f6f9fa] text-[#71818a] border-b border-[#e5ecee] uppercase text-[10px] tracking-wider">
                    <th className="py-3 px-4 font-bold">Formation</th>
                    <th className="py-3 px-4 font-bold">Thématique</th>
                    <th className="py-3 px-4 font-bold">Statut</th>
                    <th className="py-3 px-4 font-bold text-right">Score</th>
                    <th className="py-3 px-4 font-bold">Date de validation</th>
                    <th className="py-3 px-4 font-bold text-right">Attestation</th>
                  </tr>
                </thead>
                <tbody>
                  {learnerProgress.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-[#71818a]">
                        Aucun résultat enregistré pour le moment. Terminez un module pour débloquer votre certificat.
                      </td>
                    </tr>
                  ) : (
                    learnerProgress.map((rec, idx) => {
                      const course = courses.find((c) => c.id === rec.course_id);
                      const isPassed = Boolean(rec.completed && rec.passed !== false);
                      const settings = normalizeQuizSettings(course?.quiz_settings);
                      const attempts = Number(rec.attempts_count) || 0;
                      const isDoubleFailed = !isPassed && attempts >= settings.maxAttempts;
                      return (
                        <tr
                          key={`${rec.course_id}-${idx}`}
                          className="border-b border-[#f0f3f4] last:border-0 hover:bg-[#f8fbfb]"
                        >
                          <td className="py-3 px-4 font-bold text-[#172b36]">
                            {course?.title || `Formation #${rec.course_id}`}
                          </td>
                          <td className="py-3 px-4 text-[#5d6c71]">
                            {course?.theme || '—'}
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-[5px] text-[10px] font-bold ${
                                isPassed
                                  ? 'bg-[#e7f7ef] text-[#26845c]'
                                  : isDoubleFailed
                                  ? 'bg-[#fdecec] text-[#b81d24]'
                                  : attempts > 0
                                  ? 'bg-[#fff2e4] text-[#b45309]'
                                  : 'bg-[#eaf1ff] text-[#5576bd]'
                              }`}
                            >
                              {isPassed
                                ? 'Validée (Réussi)'
                                : isDoubleFailed
                                ? `Non validé (${attempts}/${settings.maxAttempts} · Réaffectation)`
                                : attempts > 0
                                ? `Échoué (${attempts}/${settings.maxAttempts})`
                                : 'En cours'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-[#172b36]">
                            {rec.score != null ? `${rec.score}%` : '—'}
                          </td>
                          <td className="py-3 px-4 font-mono-tabular text-[#5d6c71]">
                            {rec.completed_at
                              ? new Date(rec.completed_at).toLocaleDateString('fr-FR')
                              : '—'}
                          </td>
                          <td className="py-3 px-4 text-right">
                            {isPassed && course ? (
                              <button
                                type="button"
                                onClick={() =>
                                  void downloadCourseCertificatePdf({
                                    learnerName: user.name,
                                    courseTitle: course.title,
                                    theme: course.theme,
                                    courseId: course.id,
                                    score: rec.score ?? 100,
                                    passingScore: course.quiz_settings?.passingScore ?? 70,
                                    timeSpentSeconds: rec.time_spent_seconds ?? undefined,
                                    completedAt: rec.completed_at || undefined,
                                    duree: course.duree,
                                    companyName: externalAccess.companyName,
                                    bu: selfProfile?.bu,
                                    matricule: selfProfile?.matricule,
                                  })
                                }
                                className="h-8 px-2.5 rounded-md border border-[#d6ecea] bg-[#e8f8f6] hover:bg-[#00afa9] hover:text-white text-[#087c78] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
                              >
                                <Award className="w-3.5 h-3.5" />
                                <span>Certificat PDF</span>
                              </button>
                            ) : (
                              <span className="text-[#879296]">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* CATALOGUE */}
      {activeTab === 'catalogue' && (
        <div className="flex flex-col lg:flex-row gap-6 items-start">
          <aside className="w-full lg:w-64 shrink-0 connecteo-panel p-4 lg:sticky lg:top-24">
            <h3 className="text-sm font-bold text-[#172b36] pb-3 mb-3 border-b border-[#eef3f4]">
              Thématiques
            </h3>
            <ul className="flex flex-wrap lg:flex-col gap-1.5">
              {catalogueThemes.map((th) => {
                const active = currentTheme === th;
                const count = themeCounts[th] ?? 0;
                return (
                  <li key={th} className="lg:w-full">
                    <button
                      type="button"
                      onClick={() => {
                        setCurrentTheme(th);
                        setSelectedCourseId(null);
                      }}
                      className={`w-full text-left px-3 py-2.5 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center justify-between gap-3 whitespace-nowrap ${
                        active
                          ? 'bg-[#e8f8f6] text-[#087c78]'
                          : 'text-[#64767e] hover:bg-[#f5f9f9] hover:text-[#172b36]'
                      }`}
                    >
                      <span>{th === 'Toutes' ? 'Toutes les thématiques' : th}</span>
                      <span
                        className={`font-mono-tabular text-[11px] ${
                          active ? 'text-[#087c78]' : 'text-[#71818a]'
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>

          <div className="flex-1 min-w-0 w-full space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-[10px] font-bold tracking-[1.3px] text-[#0b9892] uppercase mb-1">
                  {t.workspace}
                </p>
                <h1 className="font-display text-2xl font-extrabold tracking-tight text-[#172b36]">
                  {selectedCourse
                    ? selectedCourse.title
                    : currentTheme === 'Toutes'
                    ? 'Catalogue complet'
                    : currentTheme}
                </h1>
                {!selectedCourse && (
                  <p className="text-xs text-[#71818a] mt-0.5 tabular-nums">
                    {catalogueCourses.length} formation(s) disponible(s)
                  </p>
                )}
              </div>

              {!selectedCourse && (
                <div className="relative w-full sm:w-72">
                  <Search className="w-4 h-4 text-[#71818a] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={catalogueSearch}
                    onChange={(e) => {
                      setCatalogueSearch(e.target.value);
                      setSelectedCourseId(null);
                    }}
                    placeholder="Rechercher un cours..."
                    className="w-full h-10 pl-9 pr-3 rounded-lg border border-[#e5ecee] bg-white text-sm focus:outline-none focus:border-[#00afa9]"
                  />
                </div>
              )}
            </div>

            {selectedCourse ? (
              <div className="connecteo-panel p-6 sm:p-8 space-y-5">
                <button
                  type="button"
                  onClick={() => setSelectedCourseId(null)}
                  className="text-xs font-bold text-[#087c78] hover:underline flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Retour au catalogue</span>
                </button>

                <div>
                  <p className="text-xs font-semibold text-[#71818a]">
                    {selectedCourse.theme} · Niveau {selectedCourse.niveau} · {selectedCourse.duree}
                    {selectedCourse.html_content ? ' · Module interactif' : ''}
                  </p>
                  <h2 className="font-display text-xl font-extrabold text-[#172b36] mt-1">
                    {selectedCourse.title}
                  </h2>
                  <p className="text-sm text-[#46575c] mt-2 leading-relaxed">
                    {selectedCourse.description}
                  </p>
                </div>

                {selectedCourse.syllabus && selectedCourse.syllabus.length > 0 && (
                  <div className="pt-3 border-t border-[#eef3f4]">
                    <h3 className="text-sm font-bold text-[#172b36] mb-2">Syllabus</h3>
                    <ul className="list-disc pl-5 text-sm text-[#46575c] space-y-1">
                      {selectedCourse.syllabus.map((pt, idx) => (
                        <li key={idx}>{pt}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="pt-3 flex flex-wrap items-center gap-3">
                  {(() => {
                    const mode = selectedCourse.visibility_mode || 'assigned_only';
                    const isAssigned = userEnrollments.includes(selectedCourse.id);
                    const isPending = userPendingRequests.includes(selectedCourse.id);
                    const selOutcome = getCourseOutcome(selectedCourse);

                    if (selOutcome.isLockedDoubleFail) {
                      return (
                        <div className="w-full p-3.5 rounded-xl bg-[#fdf2f2] border border-[#f2c6c8] text-xs font-bold text-[#b81d24] flex items-center gap-2">
                          <Lock className="w-4 h-4 shrink-0" />
                          <span>
                            Cours non validé ({selOutcome.att.attemptsUsed}/{selOutcome.settings.maxAttempts} tentatives échouées). Demandez à votre formateur de vous le réaffecter.
                          </span>
                        </div>
                      );
                    }

                    if (mode === 'unlock_by_progression') {
                      const prereq = publishedCourses.find(
                        (c) => c.id === selectedCourse.prerequisite_course_id
                      );
                      const prereqDone = prereq && prereq.progress === 100;
                      if (isAssigned || prereqDone) {
                        return (
                          <button
                            type="button"
                            disabled={!externalAccess.isAccessible}
                            onClick={() => launchCourseIfAccessible(selectedCourse)}
                            className="h-10 px-5 rounded-lg bg-[#00afa9] hover:bg-[#087d7a] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap"
                          >
                            <Play className="w-4 h-4" />
                            <span>
                              {selOutcome.isPassed
                                ? 'Revoir le cours'
                                : selOutcome.isRetryableFail
                                ? 'Repasser le cours'
                                : 'Commencer'}
                            </span>
                          </button>
                        );
                      }
                      return (
                        <button
                          type="button"
                          disabled
                          className="h-10 px-5 rounded-lg bg-[#e4ecee] text-[#66757a] text-sm font-bold flex items-center gap-2 cursor-not-allowed"
                        >
                          <Lock className="w-4 h-4" />
                          <span>
                            À débloquer après : {prereq ? prereq.title : 'un cours préalable'}
                          </span>
                        </button>
                      );
                    }

                    if (mode === 'auto_enrollment_with_validation') {
                      if (isAssigned) {
                        return (
                          <button
                            type="button"
                            disabled={!externalAccess.isAccessible}
                            onClick={() => launchCourseIfAccessible(selectedCourse)}
                            className="h-10 px-5 rounded-lg bg-[#00afa9] hover:bg-[#087d7a] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap"
                          >
                            <Play className="w-4 h-4" />
                            <span>
                              {selOutcome.isPassed
                                ? 'Revoir le cours'
                                : selOutcome.isRetryableFail
                                ? 'Repasser le cours'
                                : 'Commencer'}
                            </span>
                          </button>
                        );
                      }
                      if (isPending) {
                        return (
                          <button
                            type="button"
                            disabled
                            className="h-10 px-5 rounded-lg bg-[#e4ecee] text-[#66757a] text-sm font-bold flex items-center gap-2 cursor-not-allowed"
                          >
                            <Clock className="w-4 h-4" />
                            <span>Demande en attente de validation</span>
                          </button>
                        );
                      }
                      return (
                        <button
                          type="button"
                          disabled={!externalAccess.isAccessible}
                          onClick={() => {
                            if (!externalAccess.isAccessible) return;
                            setRequestCourse(selectedCourse);
                            setRequestReason('');
                            setRequestMsg('');
                            setRequestSuccessInfo(null);
                          }}
                          className="h-10 px-5 rounded-lg bg-[#00afa9] hover:bg-[#087d7a] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap"
                        >
                          <Send className="w-4 h-4" />
                          <span>Demander l&apos;inscription</span>
                        </button>
                      );
                    }

                    if (mode === 'mandatory' || isAssigned) {
                      return (
                        <button
                          type="button"
                          disabled={!externalAccess.isAccessible}
                          onClick={() => launchCourseIfAccessible(selectedCourse)}
                          className="h-10 px-5 rounded-lg bg-[#00afa9] hover:bg-[#087d7a] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap"
                        >
                          <Play className="w-4 h-4" />
                          <span>
                            {selOutcome.isPassed
                              ? 'Revoir le cours'
                              : selOutcome.isRetryableFail
                              ? 'Repasser le cours'
                              : 'Commencer'}
                          </span>
                        </button>
                      );
                    }

                    return (
                      <button
                        type="button"
                        disabled
                        className="h-10 px-5 rounded-lg bg-[#e4ecee] text-[#66757a] text-sm font-bold cursor-not-allowed"
                      >
                        Réservé aux personnes affectées
                      </button>
                    );
                  })()}

                  {getCourseOutcome(selectedCourse).isPassed && (
                    <button
                      type="button"
                      onClick={() => {
                        const rec = learnerProgress.find(
                          (p) => p.course_id === selectedCourse.id
                        );
                        void downloadCourseCertificatePdf({
                          learnerName: user.name,
                          courseTitle: selectedCourse.title,
                          theme: selectedCourse.theme,
                          courseId: selectedCourse.id,
                          score: selectedCourse.score ?? 100,
                          passingScore: selectedCourse.quiz_settings?.passingScore ?? 70,
                          timeSpentSeconds: rec?.time_spent_seconds ?? undefined,
                          completedAt: rec?.completed_at || undefined,
                          duree: selectedCourse.duree,
                          companyName: externalAccess.companyName,
                          bu: selfProfile?.bu,
                          matricule: selfProfile?.matricule,
                        });
                      }}
                      className="h-10 px-4 rounded-lg border border-[#e5ecee] bg-[#e8f8f6] hover:bg-[#d7f1ee] text-[#087c78] text-sm font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap"
                    >
                      <Award className="w-4 h-4" />
                      <span>Certificat officiel PDF (QR)</span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
                {[1, 2, 3, 4].map((lvl) => {
                  const list = catalogueCourses.filter((c) => c.niveau === lvl);
                  return (
                    <div
                      key={lvl}
                      className="connecteo-panel p-3.5 space-y-3"
                    >
                      <div className="flex items-center justify-between bg-[#e8f8f6] rounded-lg py-2 px-3">
                        <h4 className="text-xs font-extrabold text-[#087c78]">Niveau {lvl}</h4>
                        <span className="text-[11px] font-mono-tabular font-bold text-[#087c78]">
                          {list.length}
                        </span>
                      </div>
                      {list.length === 0 ? (
                        <p className="text-xs text-[#879296] text-center py-4">
                          Aucun cours
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          {list.map((c) => {
                            const isAssigned = userEnrollments.includes(c.id);
                            return (
                              <button
                                key={c.id}
                                type="button"
                                onClick={() => setSelectedCourseId(c.id)}
                                className="w-full text-left p-3 rounded-lg border border-[#e5ecee] bg-[#fbfdfd] hover:border-[#00afa9] transition-colors cursor-pointer space-y-1.5"
                              >
                                {currentTheme === 'Toutes' && (
                                  <p className="text-[11px] font-semibold text-[#087c78]">
                                    {c.theme}
                                  </p>
                                )}
                                <p className="text-sm font-bold text-[#172b36] leading-snug">
                                  {c.title}
                                </p>
                                <p className="text-xs text-[#71818a] tabular-nums">
                                  {c.duree}
                                  {c.progress === 100
                                    ? ' · Terminé'
                                    : isAssigned
                                    ? ' · Inscrit'
                                    : c.visibility_mode === 'mandatory'
                                    ? ' · Obligatoire'
                                    : c.visibility_mode === 'unlock_by_progression'
                                    ? ' · À débloquer'
                                    : ' · Sur demande'}
                                </p>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MES FORMATIONS */}
      {activeTab === 'mes-formations' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-[10px] font-bold tracking-[1.3px] text-[#0b9892] uppercase mb-1">
                {t.workspace}
              </p>
              <h1 className="font-display text-2xl font-extrabold tracking-tight text-[#172b36]">
                Mes formations
              </h1>
              <p className="text-xs text-[#71818a] mt-0.5">
                Modules obligatoires et formations qui vous ont été affectées ou validées.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
              <div className="flex items-center gap-1 p-1 bg-white border border-[#e5ecee] rounded-lg">
                {(
                  [
                    { id: 'all', label: 'Toutes' },
                    { id: 'todo', label: 'À faire' },
                    { id: 'done', label: 'Terminées' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setFormationsFilter(item.id)}
                    className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      formationsFilter === item.id
                        ? 'bg-[#e8f8f6] text-[#087c78]'
                        : 'text-[#64767e] hover:text-[#172b36]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <div className="relative flex-1 sm:w-64">
                <Search className="w-4 h-4 text-[#71818a] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={formationsSearch}
                  onChange={(e) => setFormationsSearch(e.target.value)}
                  placeholder="Rechercher..."
                  className="w-full h-10 pl-9 pr-3 rounded-lg border border-[#e5ecee] bg-white text-sm focus:outline-none focus:border-[#00afa9]"
                />
              </div>
            </div>
          </div>

          {filteredMyCourses.length === 0 ? (
            <div className="connecteo-panel p-10 text-center text-sm text-[#71818a]">
              Aucune formation trouvée pour ce filtre. Consultez le catalogue pour demander une inscription.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredMyCourses.map((course, idx) => {
                const outcome = getCourseOutcome(course);
                const pct = outcome.isPassed ? 100 : course.progress || 0;
                const deadline = course.deadline ? new Date(course.deadline) : null;
                const isLate = deadline && deadline < new Date() && !outcome.isPassed;
                const isMandatory = course.visibility_mode === 'mandatory';
                const artClass = COURSE_ART_STYLES[idx % COURSE_ART_STYLES.length];

                return (
                  <div
                    key={course.id}
                    className="connecteo-panel overflow-hidden flex flex-col hover:border-[#b7e4e0] transition-colors"
                  >
                    <div
                      className={`course-art-header h-24 px-4 flex items-center justify-center ${artClass}`}
                    >
                      <span className="absolute top-2.5 left-2.5 px-2 py-1 rounded bg-white/85 text-[10px] font-bold text-[#172b36] z-10">
                        {outcome.isReassigned
                          ? `Réaffectation #${(outcome.reassignRec?.reassignmentCount || 1) + 1}`
                          : isMandatory
                          ? 'Obligatoire'
                          : 'Affecté'}
                      </span>
                      <span className="relative z-10 font-display text-xl font-extrabold tracking-tight">
                        {course.theme} · Niv. {course.niveau}
                      </span>
                    </div>

                    <div className="p-5 flex-1 flex flex-col gap-3">
                      <h3 className="font-display text-base font-bold text-[#172b36]">
                        {course.title}
                      </h3>
                      <p className="text-xs text-[#71818a] flex-1 leading-relaxed">
                        {course.description}
                      </p>

                      {deadline && (
                        <p
                          className={`text-xs font-bold ${
                            isLate ? 'text-[#bc7545]' : 'text-[#087c78]'
                          }`}
                        >
                          {isLate ? 'En retard · Échéance : ' : 'À terminer avant le '}
                          {deadline.toLocaleDateString('fr-FR')}
                        </p>
                      )}

                      <div className="space-y-1.5 pt-1">
                        <div className="flex items-center justify-between text-xs text-[#71818a] tabular-nums">
                          <span>{course.duree}</span>
                          <span className="font-bold text-[#172b36]">
                            {outcome.isLockedDoubleFail
                              ? `Non validé (${outcome.att.attemptsUsed}/${outcome.settings.maxAttempts})`
                              : outcome.isRetryableFail
                              ? `Échoué (${outcome.att.attemptsUsed}/${outcome.settings.maxAttempts}) · 1 essai restant`
                              : `${pct}% terminé`}
                            {course.score != null && outcome.isPassed
                              ? ` · Score ${course.score}%`
                              : ''}
                          </span>
                        </div>
                        <div className="h-1.5 bg-[#edf2f3] rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              outcome.isLockedDoubleFail
                                ? 'bg-[#c0392b]'
                                : outcome.isPassed
                                ? 'bg-[#00afa9]'
                                : 'bg-[#ffa900]'
                            }`}
                            style={{ width: `${outcome.isLockedDoubleFail ? 100 : pct}%` }}
                          />
                        </div>
                      </div>

                      {outcome.isLockedDoubleFail ? (
                        <div className="mt-2 p-2.5 rounded-lg bg-[#fdf2f2] border border-[#f2c6c8] text-[11px] font-bold text-[#b81d24]">
                          Cours non validé (2/2 tentatives échouées). Demandez à votre formateur de vous le réaffecter.
                        </div>
                      ) : (
                        <div className="mt-2 flex items-center gap-2">
                          <button
                            type="button"
                            disabled={!externalAccess.isAccessible}
                            onClick={() => launchCourseIfAccessible(course)}
                            className="h-9 flex-1 rounded-lg bg-[#00afa9] hover:bg-[#087d7a] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold cursor-pointer transition-colors whitespace-nowrap"
                          >
                            {outcome.isPassed
                              ? 'Revoir'
                              : outcome.isRetryableFail
                              ? 'Repasser le cours'
                              : pct > 0
                              ? 'Continuer'
                              : 'Commencer'}
                          </button>
                          {outcome.isPassed && (
                            <button
                              type="button"
                              onClick={() => {
                                const rec = learnerProgress.find(
                                  (p) => p.course_id === course.id
                                );
                                void downloadCourseCertificatePdf({
                                  learnerName: user.name,
                                  courseTitle: course.title,
                                  theme: course.theme,
                                  courseId: course.id,
                                  score: course.score ?? 100,
                                  passingScore: course.quiz_settings?.passingScore ?? 70,
                                  timeSpentSeconds: rec?.time_spent_seconds ?? undefined,
                                  completedAt: rec?.completed_at || undefined,
                                  duree: course.duree,
                                  companyName: externalAccess.companyName,
                                  bu: selfProfile?.bu,
                                  matricule: selfProfile?.matricule,
                                });
                              }}
                              title="Télécharger le certificat officiel PDF avec logo Connecteo et QR Code"
                              className="h-9 px-3 rounded-lg border border-[#d6ecea] bg-[#e8f8f6] hover:bg-[#087d7a] hover:text-white text-[#087c78] text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                            >
                              <Award className="w-4 h-4" />
                              <span>Certificat PDF</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* MODALE DEMANDE D'INSCRIPTION */}
      {requestCourse && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172b36]/50 backdrop-blur-[3px] p-4">
          <div className="w-full max-w-lg bg-white rounded-2xl border border-[#e5ecee] shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#e5ecee] bg-[#f6f9fa] flex items-center justify-between">
              <h3 className="text-base font-bold text-[#172b36]">
                Demande d&apos;inscription
              </h3>
              <button
                type="button"
                onClick={() => {
                  setRequestCourse(null);
                  setRequestSuccessInfo(null);
                }}
                className="h-8 w-8 rounded-lg border border-[#e5ecee] bg-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="p-3.5 rounded-xl bg-[#f6f9fa] border border-[#e5ecee] text-xs space-y-1">
                <p className="font-bold text-[#172b36] text-sm">{requestCourse.title}</p>
                <p className="text-[#71818a]">
                  {requestCourse.theme} · Niveau {requestCourse.niveau} · {requestCourse.duree}
                </p>
              </div>

              {requestSuccessInfo ? (
                <div className="p-4 rounded-xl border border-[#bce5d0] bg-[#e7f7ef] space-y-3 text-xs text-[#1d5e43]">
                  <p className="font-bold text-sm">
                    Demande enregistrée et notification déclenchée
                  </p>
                  <p>
                    Circuit actif :{' '}
                    {requestSuccessInfo.managerName
                      ? `Manager (${requestSuccessInfo.managerName}) → Formateur`
                      : 'Validation Formateur'}
                    {' · '}Canaux : {requestSuccessInfo.channels.join(', ')}.
                  </p>
                  {requestSuccessInfo.mailtoHref && (
                    <a
                      href={requestSuccessInfo.mailtoHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#087c78] hover:bg-[#065f5c] text-white font-bold"
                    >
                      <Mail className="w-4 h-4" />
                      <span>Envoyer l&apos;e-mail via Outlook 365</span>
                    </a>
                  )}
                </div>
              ) : (
                <>
                  {(() => {
                    const settings = normalizeCourseNotificationSettings(
                      requestCourse.notification_settings
                    );
                    return (
                      <div className="p-3 rounded-xl border border-[#cce1e1] bg-[#f7fbfb] text-[11px] text-[#46575c] space-y-1">
                        <p className="font-bold text-[#096475] inline-flex items-center gap-1.5">
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>
                            {settings.requireManagerValidation && assignedManagerLabel
                              ? `Validation en 2 étapes : Manager direct (${assignedManagerLabel}) puis Formateur`
                              : settings.requireManagerValidation
                              ? 'Validation Manager & Formateur'
                              : 'Validation Formateur'}
                          </span>
                        </p>
                        <p>
                          Notifications activées :{' '}
                          {[
                            settings.notifyInApp ? 'Plateforme' : '',
                            settings.notifyByEmail ? 'E-mail' : '',
                            settings.notifyByWebhook && settings.webhookUrl ? 'Webhook' : '',
                          ]
                            .filter(Boolean)
                            .join(' · ') || 'Plateforme'}
                        </p>
                      </div>
                    );
                  })()}

                  {requestMsg && (
                    <p className="text-xs font-semibold text-[#c0392b]">{requestMsg}</p>
                  )}

                  <div>
                    <label className="block text-xs font-bold text-[#172b36] mb-1.5">
                      Motif de la demande *
                    </label>
                    <textarea
                      rows={4}
                      value={requestReason}
                      onChange={(e) => setRequestReason(e.target.value)}
                      placeholder="Expliquez brièvement votre besoin de formation..."
                      className="w-full p-3 rounded-lg border border-[#e5ecee] text-sm focus:outline-none focus:border-[#00afa9]"
                    />
                  </div>
                </>
              )}
            </div>
            <div className="px-6 py-4 border-t border-[#e5ecee] bg-[#f6f9fa] flex justify-end gap-2.5">
              {requestSuccessInfo ? (
                <button
                  type="button"
                  onClick={() => {
                    setRequestCourse(null);
                    setRequestSuccessInfo(null);
                  }}
                  className="h-9 px-4 rounded-lg bg-[#00afa9] hover:bg-[#087d7a] text-white text-xs font-bold cursor-pointer"
                >
                  Fermer
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setRequestCourse(null);
                      setRequestSuccessInfo(null);
                    }}
                    className="h-9 px-4 rounded-lg border border-[#e5ecee] bg-white text-xs font-bold text-[#46575c] cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    disabled={requestSubmitting}
                    onClick={handleSendRequest}
                    className="h-9 px-4 rounded-lg bg-[#00afa9] hover:bg-[#087d7a] text-white text-xs font-bold cursor-pointer"
                  >
                    {requestSubmitting ? 'Envoi...' : 'Envoyer la demande'}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

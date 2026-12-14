import * as XLSX from 'xlsx';
import type { Course, EnrollmentGroup, Profile, ProgressRecord, UserCategory } from '../types';
import { parseDurationHours } from './i18n';
import {
  computeExternalAccessSummary,
  formatShortDateFr,
  normalizeUserCategory,
} from './externalAccess';
import {
  buildLearnerTimersMap,
  formatHoursToHm,
  getMonthKey,
  MONTHLY_GOAL_HOURS,
} from './learningTimer';
import {
  formatDurationSeconds,
  formatHoursDecimal,
  formatMinutesDecimal,
  getLearnerTimeStats,
} from './platformTimeTracker';
import type { PlatformTimeExportRow } from './exportCsv';

export interface AchievementExportRow {
  learnerId: string;
  learnerName: string;
  username: string;
  matricule: string;
  bu: string;
  fonction: string;
  userType?: UserCategory;
  companyName?: string;
  accessWindow?: string;
  extensionSummary?: string;
  courseId: number;
  courseTitle: string;
  theme: string;
  niveau: number;
  duree: string;
  groupName: string;
  status: 'completed' | 'inprogress' | 'not_started' | 'failed_locked';
  score: number | null;
  completedAt: string | null;
  platformTimeFormatted?: string;
  platformTimeMinutes?: number;
  courseTimeFormatted?: string;
}

export function exportAchievementsExcel(params: {
  profiles: Profile[];
  courses: Course[];
  groups: EnrollmentGroup[];
  progressList: ProgressRecord[];
  achievementRows: AchievementExportRow[];
  monthKey?: string;
  filterSummary?: string;
  segmentFilter?: UserCategory;
  filenamePrefix?: string;
}): void {
  const {
    profiles,
    courses,
    groups,
    progressList,
    achievementRows,
    monthKey = getMonthKey(),
    filterSummary,
    segmentFilter,
    filenamePrefix,
  } = params;

  const wb = XLSX.utils.book_new();
  const timersMap = buildLearnerTimersMap({
    profiles,
    courses,
    groups,
    progressList,
    monthKey,
  });

  // Feuille 1 : Synthèse par apprenant (avec Type Interne/Externe, Société & Timer 3h / mois)
  const learnerProfiles = profiles.filter((p) => {
    if ((p.role || 'apprenant').toLowerCase() !== 'apprenant') return false;
    if (segmentFilter && normalizeUserCategory(p) !== segmentFilter) return false;
    return true;
  });

  const synthHeaders = [
    'Apprenant',
    'Identifiant',
    'Matricule',
    'Type',
    'Société',
    'Fenêtre accès / Extension',
    'BU / Pôle',
    'Fonction',
    'Formations assignées',
    'Formations validées',
    'Taux de complétion (%)',
    'Score moyen quiz (%)',
    'Heures validées total (h)',
    `Heures validées (${monthKey})`,
    'Objectif mensuel (h)',
    'Reste timer ce mois',
    'Heures assignées en attente (h)',
    'Alignement 3h/mois',
    'Temps passé plateforme',
    'Temps plateforme (min)',
    'Temps en cours',
    'Dernière activité',
  ];

  const synthRows = learnerProfiles.map((p) => {
    const timer = timersMap[p.id];
    const extSummary = computeExternalAccessSummary(p);
    const pCoursesSet = new Set<number>();
    groups.forEach((g) => {
      if (
        g.participants.some(
          (pt) => pt.user_id === p.id || (p.username && pt.user_id === p.username)
        )
      ) {
        pCoursesSet.add(g.coursId);
      }
    });
    courses.forEach((c) => {
      if ((!c.status || c.status === 'published') && c.visibility_mode === 'mandatory') {
        pCoursesSet.add(c.id);
      }
    });

    const pProgress = progressList.filter(
      (r) => r.user_id === p.id || (p.username && r.user_id === p.username)
    );
    const completedList = pProgress.filter((r) => r.completed && r.passed !== false);
    const scoredList = completedList.filter((r) => typeof r.score === 'number');
    const avgScore =
      scoredList.length > 0
        ? Math.round(
            scoredList.reduce((acc, r) => acc + Number(r.score || 0), 0) /
              scoredList.length
          )
        : null;

    const assignedCount = pCoursesSet.size;
    const completedCount = completedList.length;
    const completionRate =
      assignedCount > 0
        ? Math.min(100, Math.round((completedCount / assignedCount) * 100))
        : completedCount > 0
        ? 100
        : 0;

    const statusLabel =
      timer.status === 'goal_reached'
        ? 'Objectif 3h atteint'
        : timer.status === 'aligned'
        ? 'Aligné (cours suffisants)'
        : `À compléter (+${formatHoursToHm(timer.missingAssignmentHours)})`;

    const extWindowText =
      extSummary.userType === 'externe'
        ? [
            extSummary.startDate || extSummary.effectiveEndDate
              ? `${formatShortDateFr(extSummary.startDate)} → ${formatShortDateFr(
                  extSummary.effectiveEndDate
                )}`
              : 'Sans échéance',
            extSummary.hasExtension
              ? extSummary.extensionDays > 0
                ? `+${extSummary.extensionDays}j congés`
                : `Prolongé ${formatShortDateFr(extSummary.extensionUntil)}`
              : '',
          ]
            .filter(Boolean)
            .join(' · ')
        : '—';

    const timeStats = getLearnerTimeStats(p, progressList);

    return [
      p.full_name || p.username,
      p.username,
      p.matricule || '',
      extSummary.userType === 'externe' ? 'Externe' : 'Interne',
      extSummary.userType === 'externe' ? extSummary.companyName || '—' : 'Connecteo (Interne)',
      extWindowText,
      p.bu || '',
      p.fonction || '',
      assignedCount,
      completedCount,
      completionRate,
      avgScore !== null ? avgScore : '',
      timer.completedAllTimeHours,
      timer.completedThisMonthHours,
      MONTHLY_GOAL_HOURS,
      formatHoursToHm(timer.remainingTimerHours),
      timer.assignedPendingHours,
      statusLabel,
      formatDurationSeconds(timeStats.totalSeconds),
      formatMinutesDecimal(timeStats.totalSeconds),
      formatDurationSeconds(timeStats.courseSeconds),
      timeStats.lastActiveAt ? new Date(timeStats.lastActiveAt).toLocaleString('fr-FR') : '—',
    ];
  });

  const wsSynth = XLSX.utils.aoa_to_sheet([
    ['SYNTHÈSE RÉALISATIONS & TIMER 3H/MOIS — CONNECTEO LEARNING'],
    [
      `Export généré le ${new Date().toLocaleString('fr-FR')}${
        filterSummary ? ` · Filtres : ${filterSummary}` : ''
      }`,
    ],
    [],
    synthHeaders,
    ...synthRows,
  ]);
  wsSynth['!cols'] = [
    { wch: 24 },
    { wch: 16 },
    { wch: 14 },
    { wch: 12 },
    { wch: 22 },
    { wch: 28 },
    { wch: 16 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
    { wch: 20 },
    { wch: 18 },
    { wch: 20 },
    { wch: 20 },
    { wch: 18 },
    { wch: 18 },
    { wch: 22 },
    { wch: 26 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSynth, 'Synthèse Apprenants');

  // Feuille 2 : Détail des réalisations filtrées
  const detailHeaders = [
    'Apprenant',
    'Identifiant',
    'Matricule',
    'Type',
    'Société',
    'Fenêtre accès',
    'Extension congés',
    'BU / Pôle',
    'Fonction',
    'Formation',
    'Thématique',
    'Niveau',
    'Durée',
    'Durée (h)',
    'Groupe / Session',
    'Statut',
    'Score quiz (%)',
    'Date de validation',
    'Temps passé plateforme',
    'Temps plateforme (min)',
    'Temps sur le cours',
  ];

  const detailRows = achievementRows.map((r) => [
    r.learnerName,
    r.username,
    r.matricule,
    r.userType === 'externe' ? 'Externe' : 'Interne',
    r.userType === 'externe' ? r.companyName || '—' : 'Connecteo (Interne)',
    r.accessWindow || '—',
    r.extensionSummary || '—',
    r.bu,
    r.fonction,
    r.courseTitle,
    r.theme,
    r.niveau,
    r.duree,
    Math.round(parseDurationHours(r.duree) * 100) / 100,
    r.groupName || '—',
    r.status === 'completed'
      ? 'Terminé'
      : r.status === 'failed_locked'
      ? 'Non validé (2/2 · Réaffectation)'
      : r.status === 'inprogress'
      ? 'En cours'
      : 'Non commencé',
    r.score !== null ? r.score : '',
    r.completedAt ? new Date(r.completedAt).toLocaleString('fr-FR') : '—',
    r.platformTimeFormatted || '0m',
    r.platformTimeMinutes ?? 0,
    r.courseTimeFormatted || '—',
  ]);

  const wsDetail = XLSX.utils.aoa_to_sheet([
    ['DÉTAIL DES RÉALISATIONS APPRENANTS — CONNECTEO LEARNING'],
    [`Export du ${new Date().toLocaleString('fr-FR')}`],
    [],
    detailHeaders,
    ...detailRows,
  ]);
  wsDetail['!cols'] = [
    { wch: 24 },
    { wch: 16 },
    { wch: 14 },
    { wch: 12 },
    { wch: 22 },
    { wch: 24 },
    { wch: 22 },
    { wch: 16 },
    { wch: 18 },
    { wch: 30 },
    { wch: 18 },
    { wch: 10 },
    { wch: 12 },
    { wch: 12 },
    { wch: 22 },
    { wch: 15 },
    { wch: 15 },
    { wch: 22 },
  ];
  XLSX.utils.book_append_sheet(wb, wsDetail, 'Détail Réalisations');

  // Feuille 3 : Cohortes & Groupes
  const groupHeaders = [
    'Groupe / Session',
    'Formation',
    'Thématique',
    'Date début',
    'Date fin',
    'Participants',
    'Terminés',
    'Taux complétion (%)',
    'Score moyen quiz (%)',
  ];

  const groupRows = groups.map((g) => {
    const course = courses.find((c) => c.id === g.coursId);
    const partProgs = g.participants.map((pt) => {
      const prof = profiles.find((pr) => pr.id === pt.user_id || pr.username === pt.user_id);
      return progressList.find(
        (r) =>
          r.course_id === g.coursId &&
          (r.user_id === pt.user_id || (prof?.username && r.user_id === prof.username))
      );
    });
    const done = partProgs.filter((pr) => pr?.completed && pr?.passed !== false).length;
    const total = g.participants.length;
    const rate = total > 0 ? Math.round((done / total) * 100) : 0;
    const scored = partProgs.filter(
      (pr) => pr?.completed && pr?.passed !== false && typeof pr.score === 'number'
    );
    const avg =
      scored.length > 0
        ? Math.round(
            scored.reduce((s, pr) => s + Number(pr?.score || 0), 0) / scored.length
          )
        : null;

    return [
      g.nom,
      course?.title || `Cours #${g.coursId}`,
      course?.theme || '',
      g.dateDebut || '',
      g.dateFin || '',
      total,
      done,
      rate,
      avg !== null ? avg : '',
    ];
  });

  const wsGroups = XLSX.utils.aoa_to_sheet([
    ['SUIVI PAR GROUPE ASSIGNÉ — CONNECTEO LEARNING'],
    [`Export du ${new Date().toLocaleString('fr-FR')}`],
    [],
    groupHeaders,
    ...groupRows,
  ]);
  wsGroups['!cols'] = [
    { wch: 24 },
    { wch: 30 },
    { wch: 18 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 12 },
    { wch: 20 },
    { wch: 20 },
  ];
  XLSX.utils.book_append_sheet(wb, wsGroups, 'Cohortes & Groupes');

  // Feuille 4 : Temps d'occupation sur la plateforme
  const timeHeaders = [
    'Apprenant',
    'Identifiant',
    'Matricule',
    'Type',
    'Société',
    'BU / Pôle',
    'Fonction',
    'Temps total plateforme',
    'Temps total (minutes)',
    'Temps total (heures)',
    'Temps en cours',
    'Temps ce mois-ci',
    'Sessions',
    'Dernière activité',
  ];

  const timeRows = learnerProfiles.map((p) => {
    const ext = computeExternalAccessSummary(p);
    const ts = getLearnerTimeStats(p, progressList);
    return [
      p.full_name || p.username,
      p.username,
      p.matricule || '',
      ext.userType === 'externe' ? 'Externe' : 'Interne',
      ext.userType === 'externe' ? ext.companyName || 'Non renseignée' : 'Connecteo (Interne)',
      p.bu || '',
      p.fonction || '',
      formatDurationSeconds(ts.totalSeconds),
      formatMinutesDecimal(ts.totalSeconds),
      formatHoursDecimal(ts.totalSeconds),
      formatDurationSeconds(ts.courseSeconds),
      formatDurationSeconds(ts.monthSeconds),
      ts.sessionsCount,
      ts.lastActiveAt ? new Date(ts.lastActiveAt).toLocaleString('fr-FR') : '—',
    ];
  });

  const wsTime = XLSX.utils.aoa_to_sheet([
    ['TEMPS PASSÉ SUR LA PLATEFORME — CONNECTEO LEARNING'],
    [`Export du ${new Date().toLocaleString('fr-FR')}`],
    [],
    timeHeaders,
    ...timeRows,
  ]);
  wsTime['!cols'] = [
    { wch: 24 },
    { wch: 16 },
    { wch: 14 },
    { wch: 12 },
    { wch: 22 },
    { wch: 16 },
    { wch: 18 },
    { wch: 22 },
    { wch: 20 },
    { wch: 20 },
    { wch: 18 },
    { wch: 18 },
    { wch: 12 },
    { wch: 22 },
  ];
  XLSX.utils.book_append_sheet(wb, wsTime, 'Temps Plateforme');

  const dateStr = new Date().toISOString().slice(0, 10);
  const baseName = filenamePrefix || 'Connecteo_Realisations_Apprenants';
  XLSX.writeFile(wb, `${baseName}_${dateStr}.xlsx`);
}

export function exportPlatformTimeExcel(params: {
  rows: PlatformTimeExportRow[];
  filterSummary?: string;
}): void {
  const { rows, filterSummary } = params;
  const wb = XLSX.utils.book_new();
  const headers = [
    'Apprenant',
    'Identifiant',
    'Matricule',
    'Type',
    'Société',
    'BU / Pôle',
    'Fonction',
    'Temps total plateforme',
    'Temps total (minutes)',
    'Temps total (heures)',
    'Temps en cours de formation',
    'Temps ce mois-ci',
    'Sessions',
    'Dernière activité',
    'Formations terminées',
    'Score moyen quiz (%)',
  ];

  const dataRows = rows.map((r) => [
    r.learnerName,
    r.username,
    r.matricule || '',
    r.userType === 'externe' ? 'Externe' : 'Interne',
    r.userType === 'externe' ? r.companyName || 'Non renseignée' : 'Connecteo (Interne)',
    r.bu || '',
    r.fonction || '',
    r.totalTimeFormatted,
    r.totalMinutes,
    r.totalHours,
    r.courseTimeFormatted,
    r.monthTimeFormatted,
    r.sessionsCount,
    r.lastActiveAt ? new Date(r.lastActiveAt).toLocaleString('fr-FR') : '—',
    r.completedCourses,
    r.avgScore !== null ? r.avgScore : '',
  ]);

  const ws = XLSX.utils.aoa_to_sheet([
    ['OCCUPATION & TEMPS PASSÉ SUR LA PLATEFORME — CONNECTEO LEARNING'],
    [
      `Export généré le ${new Date().toLocaleString('fr-FR')}${
        filterSummary ? ` · Filtres : ${filterSummary}` : ''
      }`,
    ],
    [],
    headers,
    ...dataRows,
  ]);
  ws['!cols'] = [
    { wch: 24 },
    { wch: 16 },
    { wch: 14 },
    { wch: 12 },
    { wch: 22 },
    { wch: 16 },
    { wch: 18 },
    { wch: 22 },
    { wch: 20 },
    { wch: 20 },
    { wch: 24 },
    { wch: 18 },
    { wch: 12 },
    { wch: 22 },
    { wch: 20 },
    { wch: 20 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Temps Plateforme');
  const dateStr = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `Connecteo_Temps_Plateforme_${dateStr}.xlsx`);
}

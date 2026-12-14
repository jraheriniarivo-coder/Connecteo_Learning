import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Search,
  Upload,
  Download,
  Trash2,
  Pencil,
  Users,
  Eye,
  UserPlus,
  FileDown,
  CheckCircle2,
  Award,
  Clock,
  ArrowRight,
  FileSpreadsheet,
  Timer,
  Lock,
  CalendarClock,
  Star,
  RotateCcw,
} from 'lucide-react';
import type {
  Course,
  CourseEvaluation,
  CourseReassignmentRecord,
  EnrollmentGroup,
  LearningPath,
  Profile,
  ProgressRecord,
  UserRole,
} from '../types';
import { ExternalExtensionModal, UserModal } from './UserModal';
import {
  LearnerProfileDrawer,
  type LearnerAssignmentItem,
} from './LearnerProfileDrawer';
import { ActivityChart } from './ActivityChart';
import { GlobalSegmentAnalytics } from './GlobalSegmentAnalytics';
import {
  downloadCsvFile,
  exportCourseGroupCsv,
  exportPlatformTimeCsv,
  type PlatformTimeExportRow,
} from '../lib/exportCsv';
import {
  exportAchievementsExcel,
  exportPlatformTimeExcel,
  type AchievementExportRow,
} from '../lib/exportExcel';
import {
  computeExternalAccessSummary,
  formatShortDateFr,
  normalizeUserCategory,
} from '../lib/externalAccess';
import {
  buildLearnerTimersMap,
  formatHoursToHm,
  getMonthKey,
  MONTHLY_GOAL_HOURS,
} from '../lib/learningTimer';
import {
  formatDurationSeconds,
  formatHoursDecimal,
  formatMinutesDecimal,
  getLearnerTimeStats,
} from '../lib/platformTimeTracker';
import {
  APP_STRINGS,
  getInitials,
  parseDurationHours,
  type AppLanguage,
} from '../lib/i18n';
import { getAvailableThemes, THEME_COLOR_PALETTE } from '../lib/customThemes';
import {
  getManagerCandidates,
  isLearnerAssignedToManager,
  resolveManagerLabel,
} from '../lib/managerWorkflow';
import {
  downloadAttendanceSheetPdf,
  downloadCourseCertificatePdf,
  type AttendanceRowItem,
} from '../lib/certificate';
import {
  DeadlineAlertsBanner,
  EvaluationsSummaryPanel,
  LearningPathsPanel,
  ManagerTeamDashboardPanel,
} from './AdminEnhancementsPanels';
import { findMatchingReassignmentRecord } from '../lib/supabase';
import { normalizeQuizSettings } from '../lib/lmsEnhancements';

export type AdminTab = 'global' | 'alertes' | 'cours' | 'utilisateurs' | 'resultats' | 'extractions';

interface AdminDashboardProps {
  activeTab: AdminTab;
  globalSegment?: 'overview' | 'interne' | 'externe';
  onChangeGlobalSegment?: (segment: 'overview' | 'interne' | 'externe') => void;
  userName: string;
  userRole: UserRole;
  currentUserUsername?: string;
  lang: AppLanguage;
  courses: Course[];
  groups: EnrollmentGroup[];
  profiles: Profile[];
  progressList: ProgressRecord[];
  learningPaths?: LearningPath[];
  evaluations?: CourseEvaluation[];
  reassignments?: CourseReassignmentRecord[];
  onReassignCourse?: (params: {
    userId: string;
    username?: string;
    learnerName: string;
    learnerEmail?: string | null;
    learnerBu?: string | null;
    courseId: number;
    courseTitle: string;
    passingScore?: number;
    maxAttempts?: number;
  }) => Promise<void>;
  onLearningPathsChanged?: (next: LearningPath[]) => void;
  onNavigateTab: (tab: AdminTab) => void;
  onAddCourse: () => void;
  onEditCourse: (course: Course) => void;
  onPreviewCourse: (course: Course) => void;
  onAssignCourse: (course: Course) => void;
  onOpenSessions: (course: Course) => void;
  onDeleteCourse: (courseId: number) => Promise<void>;
  onImportUsersCsv: (rows: Array<Record<string, string>>) => Promise<{ count: number; error?: string }>;
  onDeleteProfile: (id: string) => Promise<void>;
  onDeleteAllProfiles: () => Promise<void>;
  onRefreshData: () => Promise<void>;
}

const COURSE_ART_STYLES = [
  'bg-gradient-to-br from-[#d8f5ef] to-[#8adbd0] text-[#087d78]',
  'bg-gradient-to-br from-[#e6eeff] to-[#b9caff] text-[#526eb2]',
  'bg-gradient-to-br from-[#fff0d9] to-[#f5cc91] text-[#a96c2d]',
];

const VISIBILITY_LABELS: Record<string, string> = {
  assigned_only: 'Affectation uniquement',
  auto_enrollment_with_validation: 'Auto-inscription validée',
  unlock_by_progression: 'Déblocage par progression',
  mandatory: 'Obligatoire avec échéance',
};

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  activeTab,
  globalSegment: controlledGlobalSegment,
  onChangeGlobalSegment,
  userName,
  userRole,
  currentUserUsername,
  lang,
  courses,
  groups,
  profiles,
  progressList,
  learningPaths = [],
  evaluations = [],
  reassignments = [],
  onReassignCourse,
  onLearningPathsChanged,
  onNavigateTab,
  onAddCourse,
  onEditCourse,
  onPreviewCourse,
  onAssignCourse,
  onOpenSessions,
  onDeleteCourse,
  onImportUsersCsv,
  onDeleteProfile,
  onDeleteAllProfiles,
  onRefreshData,
}) => {
  const t = APP_STRINGS[lang];
  const isTrainer = userRole === 'formateur';
  const isManager = userRole === 'manager';

  const myManagerProfile = useMemo(() => {
    if (!isManager) return null;
    return (
      profiles.find((p) => currentUserUsername && p.username === currentUserUsername) || null
    );
  }, [isManager, profiles, currentUserUsername]);

  const scopedProfiles = useMemo(() => {
    if (!isManager) return profiles;
    return profiles.filter((p) =>
      isLearnerAssignedToManager(p, myManagerProfile, currentUserUsername)
    );
  }, [isManager, profiles, myManagerProfile, currentUserUsername]);

  const scopedMemberKeys = useMemo(() => {
    const keys = new Set<string>();
    scopedProfiles.forEach((p) => {
      if (p.id) keys.add(p.id);
      if (p.username) keys.add(p.username);
    });
    return keys;
  }, [scopedProfiles]);

  const scopedGroups = useMemo(() => {
    if (!isManager) return groups;
    return groups
      .map((g) => ({
        ...g,
        participants: g.participants.filter((part) => scopedMemberKeys.has(part.user_id)),
      }))
      .filter((g) => g.participants.length > 0);
  }, [isManager, groups, scopedMemberKeys]);

  const scopedProgressList = useMemo(() => {
    if (!isManager) return progressList;
    return progressList.filter((r) => scopedMemberKeys.has(r.user_id));
  }, [isManager, progressList, scopedMemberKeys]);

  const availableThemes = useMemo(() => getAvailableThemes(courses), [courses]);
  const managerCandidates = useMemo(() => getManagerCandidates(profiles), [profiles]);

  // Course filters
  const [filterTheme, setFilterTheme] = useState('');
  const [filterTitle, setFilterTitle] = useState('');
  const [filterNiveau, setFilterNiveau] = useState('');
  const [filterDuree, setFilterDuree] = useState('');
  const [filterType, setFilterType] = useState('');
  const [filterSession, setFilterSession] = useState('');
  const [confirmDeleteCourseId, setConfirmDeleteCourseId] = useState<number | null>(null);

  // Sous-rubrique Vue globale pilotée depuis le menu de gauche : Vue d'ensemble / Interne / Externe
  const globalSegment = controlledGlobalSegment ?? 'overview';

  // User filters, modal & CSV import
  const [profileSearch, setProfileSearch] = useState('');
  const [profileBu, setProfileBu] = useState('');
  const [profileRole, setProfileRole] = useState('');
  const [profileCategory, setProfileCategory] = useState('');
  const [profileCompany, setProfileCompany] = useState('');
  const [underGoalOnly, setUnderGoalOnly] = useState(false);
  const [importStatus, setImportStatus] = useState<{ type: 'loading' | 'success' | 'error'; text: string } | null>(null);
  const [confirmDeleteAllUsers, setConfirmDeleteAllUsers] = useState(false);
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<Profile | null>(null);
  const [extendingProfile, setExtendingProfile] = useState<Profile | null>(null);
  const [hoveredProfileId, setHoveredProfileId] = useState<string | null>(null);
  const [inspectedProfileId, setInspectedProfileId] = useState<string | null>(null);
  const csvInputRef = useRef<HTMLInputElement>(null);

  // Results filter & sub-tab
  const [resultsSubTab, setResultsSubTab] = useState<'courses' | 'platform_time' | 'evaluations'>('courses');
  const [filterResultCourseId, setFilterResultCourseId] = useState('');
  const [filterResultGroupName, setFilterResultGroupName] = useState('');
  const [filterResultStatus, setFilterResultStatus] = useState('');
  const [filterResultBu, setFilterResultBu] = useState('');
  const [filterResultCategory, setFilterResultCategory] = useState('');
  const [filterResultSearch, setFilterResultSearch] = useState('');
  const [reassigningResultKey, setReassigningResultKey] = useState<string | null>(null);

  // Pagination haute capacité (500+ apprenants, 50+ managers, 10+ formateurs)
  const TABLE_PAGE_SIZE = 25;
  const [usersPage, setUsersPage] = useState(1);
  const [resultsPage, setResultsPage] = useState(1);
  const [occupationPage, setOccupationPage] = useState(1);

  // Extractions Excel filters
  const [extractMonth, setExtractMonth] = useState(() => getMonthKey());
  const [extractCourseId, setExtractCourseId] = useState('');
  const [extractGroupName, setExtractGroupName] = useState('');
  const [extractBu, setExtractBu] = useState('');
  const [extractStatus, setExtractStatus] = useState('');
  const [extractCategory, setExtractCategory] = useState('');
  const [extractPreviewMode, setExtractPreviewMode] = useState<'details' | 'timers'>('details');

  useEffect(() => {
    setUsersPage(1);
  }, [profileSearch, profileBu, profileRole, profileCategory, profileCompany, underGoalOnly]);

  useEffect(() => {
    setResultsPage(1);
    setOccupationPage(1);
  }, [
    resultsSubTab,
    filterResultCourseId,
    filterResultGroupName,
    filterResultStatus,
    filterResultBu,
    filterResultCategory,
    filterResultSearch,
  ]);

  // Derived Global KPIs
  const activeLearnersCount = useMemo(
    () =>
      scopedProfiles.filter((p) => (p.role || 'apprenant').toLowerCase() !== 'admin')
        .length,
    [scopedProfiles]
  );

  const totalTargeted = useMemo(
    () => scopedGroups.reduce((acc, g) => acc + g.participants.length, 0),
    [scopedGroups]
  );

  const totalCompleted = useMemo(
    () => scopedProgressList.filter((p) => p.completed && p.passed !== false).length,
    [scopedProgressList]
  );

  const avgCompletion = useMemo(() => {
    if (totalTargeted > 0) {
      return Math.min(100, Math.round((totalCompleted / totalTargeted) * 100));
    }
    return 0;
  }, [totalTargeted, totalCompleted]);

  const globalAvgScore = useMemo(() => {
    const scored = scopedProgressList.filter(
      (p) => p.completed && p.passed !== false && typeof p.score === 'number'
    );
    if (scored.length === 0) return null;
    const sum = scored.reduce((acc, p) => acc + Number(p.score || 0), 0);
    return Math.round(sum / scored.length);
  }, [scopedProgressList]);

  const validatedHours = useMemo(() => {
    const sum = scopedProgressList
      .filter((p) => p.completed && p.passed !== false)
      .reduce((acc, p) => {
        const course = courses.find((c) => c.id === p.course_id);
        return acc + parseDurationHours(course?.duree);
      }, 0);
    return Math.round(sum * 10) / 10;
  }, [scopedProgressList, courses]);

  const themeBreakdown = useMemo(() => {
    const total = courses.length || 1;
    let offset = 0;
    return availableThemes.map((themeName, idx) => {
      const themeCourses = courses.filter((c) => c.theme === themeName);
      const count = themeCourses.length;
      const pct = (count / total) * 100;

      const courseIds = new Set(themeCourses.map((c) => c.id));
      const targeted = scopedGroups
        .filter((g) => courseIds.has(g.coursId))
        .reduce((s, g) => s + g.participants.length, 0);
      const completed = scopedProgressList.filter(
        (p) => courseIds.has(p.course_id) && p.completed && p.passed !== false
      ).length;
      const masteryPct =
        targeted > 0
          ? Math.min(100, Math.round((completed / targeted) * 100))
          : completed > 0
          ? 100
          : 0;

      const item = {
        theme: themeName,
        count,
        pct,
        offset,
        color: THEME_COLOR_PALETTE[idx % THEME_COLOR_PALETTE.length],
        targeted,
        completed,
        masteryPct,
      };
      offset += pct;
      return item;
    });
  }, [courses, availableThemes, scopedGroups, scopedProgressList]);

  const visibilityRows = useMemo(() => {
    return Object.entries(VISIBILITY_LABELS)
      .map(([mode, label]) => {
        const modeCourses = courses.filter(
          (c) => (c.visibility_mode || 'assigned_only') === mode
        );
        const courseIds = new Set(modeCourses.map((c) => c.id));
        const targeted = scopedGroups
          .filter((g) => courseIds.has(g.coursId))
          .reduce((sum, g) => sum + g.participants.length, 0);
        const completed = scopedProgressList.filter(
          (p) => courseIds.has(p.course_id) && p.completed && p.passed !== false
        ).length;
        const rate =
          targeted > 0
            ? Math.round((completed / targeted) * 100)
            : completed > 0
            ? 100
            : null;
        return { mode, label, count: modeCourses.length, targeted, completed, rate };
      })
      .filter((r) => r.count > 0);
  }, [courses, scopedGroups, scopedProgressList]);

  // Activité récente consolidée pour le tableau du Tableau de bord
  const recentActivityRows = useMemo(() => {
    return scopedProgressList.slice(0, 6).map((r, idx) => {
      const prof = scopedProfiles.find(
        (p) => p.id === r.user_id || p.username === r.user_id
      );
      const course = courses.find((c) => c.id === r.course_id);
      const isPassed = Boolean(r.completed && r.passed !== false);
      const quizCfg = normalizeQuizSettings(course?.quiz_settings);
      const maxAttempts = quizCfg.maxAttempts || 2;
      const attemptsUsed =
        Number(r.attempts_count) || (!isPassed && typeof r.score === 'number' ? 1 : 0);
      const reassignRec = findMatchingReassignmentRecord(reassignments, r.course_id, [
        r.user_id,
        prof?.id,
        prof?.username,
      ]);
      const isLocked =
        !isPassed &&
        (reassignRec?.status === 'reassignment_required' || attemptsUsed >= maxAttempts);
      const deadline = course?.deadline ? new Date(course.deadline) : null;
      const isLate = !isPassed && deadline && deadline < new Date();
      return {
        key: `${r.user_id}-${r.course_id}-${idx}`,
        learnerName: prof?.full_name || prof?.username || r.user_id,
        courseTitle: course?.title || `Cours #${r.course_id}`,
        progressPct: isPassed ? 100 : 50,
        status: isPassed
          ? 'completed'
          : isLocked
          ? 'failed_locked'
          : isLate
          ? 'late'
          : 'inprogress',
        score: r.score ?? null,
      };
    });
  }, [scopedProgressList, scopedProfiles, courses, reassignments]);

  // Filtered Courses
  const uniqueThemes = useMemo(
    () => availableThemes,
    [availableThemes]
  );
  const uniqueTitles = useMemo(
    () => Array.from(new Set(courses.map((c) => c.title).filter(Boolean))).sort(),
    [courses]
  );
  const uniqueDurees = useMemo(
    () => Array.from(new Set(courses.map((c) => c.duree).filter(Boolean))).sort(),
    [courses]
  );

  const filteredCourses = useMemo(() => {
    return courses.filter((c) => {
      if (filterTheme && c.theme !== filterTheme) return false;
      if (filterTitle && c.title !== filterTitle) return false;
      if (filterNiveau && String(c.niveau) !== filterNiveau) return false;
      if (filterDuree && c.duree !== filterDuree) return false;
      if (filterType && c.type !== filterType) return false;
      const sessionCount = scopedGroups.filter((g) => g.coursId === c.id).length;
      if (filterSession === 'with' && sessionCount === 0) return false;
      if (filterSession === 'without' && sessionCount > 0) return false;
      return true;
    });
  }, [courses, scopedGroups, filterTheme, filterTitle, filterNiveau, filterDuree, filterType, filterSession]);

  // Filtered Profiles
  const uniqueBus = useMemo(
    () =>
      Array.from(
        new Set(scopedProfiles.map((p) => p.bu).filter(Boolean) as string[])
      ).sort(),
    [scopedProfiles]
  );

  const uniqueCompanies = useMemo(
    () =>
      Array.from(
        new Set(scopedProfiles.map((p) => (p.company_name || '').trim()).filter(Boolean))
      ).sort(),
    [scopedProfiles]
  );

  const learnerTimersMap = useMemo(
    () =>
      buildLearnerTimersMap({
        profiles: scopedProfiles,
        courses,
        groups: scopedGroups,
        progressList: scopedProgressList,
      }),
    [scopedProfiles, courses, scopedGroups, scopedProgressList]
  );

  const extractTimersMap = useMemo(
    () =>
      buildLearnerTimersMap({
        profiles: scopedProfiles,
        courses,
        groups: scopedGroups,
        progressList: scopedProgressList,
        monthKey: extractMonth,
      }),
    [scopedProfiles, courses, scopedGroups, scopedProgressList, extractMonth]
  );

  const filteredProfiles = useMemo(() => {
    const q = profileSearch.trim().toLowerCase();
    return scopedProfiles.filter((p) => {
      const cat = normalizeUserCategory(p);
      const mgrLabel = resolveManagerLabel(p, profiles);
      const matchText =
        !q ||
        (p.full_name || '').toLowerCase().includes(q) ||
        (p.username || '').toLowerCase().includes(q) ||
        (p.email || '').toLowerCase().includes(q) ||
        (p.matricule || '').toLowerCase().includes(q) ||
        (p.company_name || '').toLowerCase().includes(q) ||
        mgrLabel.toLowerCase().includes(q);
      const matchBu = !profileBu || p.bu === profileBu;
      const matchRole = !profileRole || (p.role || '').toLowerCase() === profileRole;
      const matchCategory = !profileCategory || cat === profileCategory;
      const matchCompany =
        !profileCompany || (p.company_name || '').trim() === profileCompany;
      if (!matchText || !matchBu || !matchRole || !matchCategory || !matchCompany) return false;
      if (underGoalOnly) {
        const timer = learnerTimersMap[p.id];
        if (
          !timer ||
          (p.role || 'apprenant').toLowerCase() !== 'apprenant' ||
          timer.status !== 'needs_assignment'
        ) {
          return false;
        }
      }
      return true;
    });
  }, [
    scopedProfiles,
    profiles,
    profileSearch,
    profileBu,
    profileRole,
    profileCategory,
    profileCompany,
    underGoalOnly,
    learnerTimersMap,
  ]);

  // Formations assignées + obligatoires par apprenant (pour survol + fiche détaillée)
  const learnerAssignmentsMap = useMemo(() => {
    const map: Record<string, LearnerAssignmentItem[]> = {};
    const mandatoryCourses = courses.filter(
      (c) => (!c.status || c.status === 'published') && c.visibility_mode === 'mandatory'
    );

    scopedProfiles.forEach((p) => {
      const items: LearnerAssignmentItem[] = [];
      const seenCourseIds = new Set<number>();

      scopedGroups.forEach((g) => {
        const inGroup = g.participants.some(
          (part) => part.user_id === p.id || (p.username && part.user_id === p.username)
        );
        if (!inGroup) return;
        const course = courses.find((c) => c.id === g.coursId);
        if (!course) return;
        const prog = scopedProgressList.find(
          (r) =>
            r.course_id === course.id &&
            (r.user_id === p.id || (p.username && r.user_id === p.username))
        );
        const quizCfg = normalizeQuizSettings(course.quiz_settings);
        const maxAttempts = quizCfg.maxAttempts || 2;
        const isPassed = Boolean(prog?.completed && prog?.passed !== false);
        const attemptsUsed =
          Number(prog?.attempts_count) || (prog && !isPassed && typeof prog.score === 'number' ? 1 : 0);
        const reassignRec = findMatchingReassignmentRecord(reassignments, course.id, [
          p.id,
          p.username,
        ]);

        seenCourseIds.add(course.id);
        items.push({
          courseId: course.id,
          courseTitle: course.title,
          theme: course.theme,
          niveau: course.niveau,
          sourceLabel: 'Affecté',
          groupName: g.nom,
          period: g.dateDebut && g.dateFin ? `${g.dateDebut} → ${g.dateFin}` : '',
          completed: isPassed,
          score: prog?.score ?? null,
          completedAt: isPassed ? prog?.completed_at ?? null : null,
          attemptsUsed,
          maxAttempts,
          reassignmentStatus:
            !isPassed && (reassignRec?.status === 'reassignment_required' || attemptsUsed >= maxAttempts)
              ? 'reassignment_required'
              : reassignRec?.status ?? null,
          reassignmentCount: reassignRec?.reassignmentCount || 0,
        });
      });

      if ((p.role || 'apprenant').toLowerCase() !== 'admin') {
        mandatoryCourses.forEach((mc) => {
          if (seenCourseIds.has(mc.id)) return;
          const prog = scopedProgressList.find(
            (r) =>
              r.course_id === mc.id &&
              (r.user_id === p.id || (p.username && r.user_id === p.username))
          );
          const quizCfg = normalizeQuizSettings(mc.quiz_settings);
          const maxAttempts = quizCfg.maxAttempts || 2;
          const isPassed = Boolean(prog?.completed && prog?.passed !== false);
          const attemptsUsed =
            Number(prog?.attempts_count) || (prog && !isPassed && typeof prog.score === 'number' ? 1 : 0);
          const reassignRec = findMatchingReassignmentRecord(reassignments, mc.id, [
            p.id,
            p.username,
          ]);
          items.push({
            courseId: mc.id,
            courseTitle: mc.title,
            theme: mc.theme,
            niveau: mc.niveau,
            sourceLabel: 'Obligatoire',
            groupName: '',
            period: mc.deadline ? `Échéance ${mc.deadline.slice(0, 10)}` : '',
            completed: isPassed,
            score: prog?.score ?? null,
            completedAt: isPassed ? prog?.completed_at ?? null : null,
            attemptsUsed,
            maxAttempts,
            reassignmentStatus:
              !isPassed && (reassignRec?.status === 'reassignment_required' || attemptsUsed >= maxAttempts)
                ? 'reassignment_required'
                : reassignRec?.status ?? null,
            reassignmentCount: reassignRec?.reassignmentCount || 0,
          });
        });
      }

      map[p.id] = items;
    });

    return map;
  }, [scopedProfiles, scopedGroups, courses, scopedProgressList, reassignments]);

  const inspectedProfile = useMemo(
    () => scopedProfiles.find((p) => p.id === inspectedProfileId) || null,
    [scopedProfiles, inspectedProfileId]
  );

  // Noms de groupes uniques pour le filtre Résultats (filtrés par cours si choisi)
  const availableResultGroups = useMemo(() => {
    const relevantGroups = filterResultCourseId
      ? scopedGroups.filter((g) => String(g.coursId) === String(filterResultCourseId))
      : scopedGroups;
    return Array.from(new Set(relevantGroups.map((g) => g.nom).filter(Boolean))).sort();
  }, [scopedGroups, filterResultCourseId]);

  interface ResultRow {
    key: string;
    userId: string;
    profileId: string;
    username?: string;
    learnerEmail?: string | null;
    learnerName: string;
    matricule: string;
    bu: string;
    fonction: string;
    userType: 'interne' | 'externe';
    companyName: string;
    courseId: number;
    courseTitle: string;
    theme: string;
    groupName: string;
    status: 'completed' | 'inprogress' | 'not_started' | 'failed_locked';
    score: number | null;
    completedAt: string | null;
    platformSeconds: number;
    courseSeconds: number;
    attemptsUsed: number;
    maxAttempts: number;
    passingScore: number;
    reassignmentCount: number;
  }

  // Résultats consolidés : si un groupe ou "non commencé" est filtré, inclut tous les participants affectés
  const filteredResults = useMemo<ResultRow[]>(() => {
    const useRosterMode = Boolean(filterResultGroupName) || filterResultStatus === 'not_started';
    const rows: ResultRow[] = [];

    if (useRosterMode) {
      scopedGroups.forEach((g) => {
        if (filterResultCourseId && String(g.coursId) !== String(filterResultCourseId)) return;
        if (filterResultGroupName && g.nom !== filterResultGroupName) return;
        const course = courses.find((c) => c.id === g.coursId);
        const quizCfg = normalizeQuizSettings(course?.quiz_settings);
        const maxAttempts = quizCfg.maxAttempts || 2;

        g.participants.forEach((part, idx) => {
          const prof = scopedProfiles.find(
            (p) => p.id === part.user_id || p.username === part.user_id
          );
          const prog = scopedProgressList.find(
            (r) =>
              r.course_id === g.coursId &&
              (r.user_id === part.user_id ||
                (prof?.username && r.user_id === prof.username))
          );
          const isDone = Boolean(prog?.completed && prog?.passed !== false);
          const attemptsUsed =
            Number(prog?.attempts_count) ||
            (prog && !isDone && typeof prog.score === 'number' ? 1 : 0);
          const reassignRec = findMatchingReassignmentRecord(reassignments, g.coursId, [
            part.user_id,
            prof?.id,
            prof?.username,
          ]);
          const isLocked =
            !isDone &&
            (reassignRec?.status === 'reassignment_required' || attemptsUsed >= maxAttempts);
          const status: ResultRow['status'] = isDone
            ? 'completed'
            : isLocked
            ? 'failed_locked'
            : prog
            ? 'inprogress'
            : 'not_started';
          const ext = computeExternalAccessSummary(prof);
          const timeStats = prof
            ? getLearnerTimeStats(prof, scopedProgressList)
            : {
                totalSeconds: 0,
                courseSeconds: Number(prog?.time_spent_seconds) || 0,
                byCourseSeconds: {} as Record<number, number>,
              };
          const courseSec = Math.max(
            Number(prog?.time_spent_seconds) || 0,
            timeStats.byCourseSeconds[g.coursId] || 0
          );

          rows.push({
            key: `${g.id}-${g.nom}-${part.user_id}-${idx}`,
            userId: part.user_id,
            profileId: prof?.id || part.user_id,
            username: prof?.username,
            learnerEmail: prof?.email ?? null,
            learnerName: prof?.full_name || part.nom || prof?.username || part.user_id,
            matricule: prof?.matricule || part.matricule || '',
            bu: prof?.bu || part.bu || '',
            fonction: prof?.fonction || part.fonction || '',
            userType: ext.userType,
            companyName: ext.companyName,
            courseId: g.coursId,
            courseTitle: course?.title || `Cours #${g.coursId}`,
            theme: course?.theme || '',
            groupName: g.nom,
            status,
            score: prog?.score ?? null,
            completedAt: isDone ? prog?.completed_at ?? null : null,
            platformSeconds: timeStats.totalSeconds,
            courseSeconds: courseSec,
            attemptsUsed,
            maxAttempts,
            passingScore: quizCfg.passingScore,
            reassignmentCount: reassignRec?.reassignmentCount || 0,
          });
        });
      });
    } else {
      scopedProgressList.forEach((r, idx) => {
        const prof = scopedProfiles.find((p) => p.id === r.user_id || p.username === r.user_id);
        const course = courses.find((c) => c.id === r.course_id);
        const quizCfg = normalizeQuizSettings(course?.quiz_settings);
        const maxAttempts = quizCfg.maxAttempts || 2;
        const isDone = Boolean(r.completed && r.passed !== false);
        const attemptsUsed =
          Number(r.attempts_count) || (!isDone && typeof r.score === 'number' ? 1 : 0);
        const reassignRec = findMatchingReassignmentRecord(reassignments, r.course_id, [
          r.user_id,
          prof?.id,
          prof?.username,
        ]);
        const isLocked =
          !isDone &&
          (reassignRec?.status === 'reassignment_required' || attemptsUsed >= maxAttempts);
        const matchingGroups = scopedGroups
          .filter(
            (g) =>
              g.coursId === r.course_id &&
              g.participants.some(
                (part) =>
                  part.user_id === r.user_id ||
                  (prof?.id && part.user_id === prof.id) ||
                  (prof?.username && part.user_id === prof.username)
              )
          )
          .map((g) => g.nom);
        const ext = computeExternalAccessSummary(prof);
        const timeStats = prof
          ? getLearnerTimeStats(prof, scopedProgressList)
          : {
              totalSeconds: Number(r.time_spent_seconds) || 0,
              courseSeconds: Number(r.time_spent_seconds) || 0,
              byCourseSeconds: {} as Record<number, number>,
            };
        const courseSec = Math.max(
          Number(r.time_spent_seconds) || 0,
          timeStats.byCourseSeconds[r.course_id] || 0
        );

        rows.push({
          key: `${r.user_id}-${r.course_id}-${idx}`,
          userId: r.user_id,
          profileId: prof?.id || r.user_id,
          username: prof?.username,
          learnerEmail: prof?.email ?? null,
          learnerName: prof?.full_name || prof?.username || r.user_id,
          matricule: prof?.matricule || '',
          bu: prof?.bu || '',
          fonction: prof?.fonction || '',
          userType: ext.userType,
          companyName: ext.companyName,
          courseId: r.course_id,
          courseTitle: course?.title || `Cours #${r.course_id}`,
          theme: course?.theme || '',
          groupName: matchingGroups.join(', '),
          status: isDone ? 'completed' : isLocked ? 'failed_locked' : 'inprogress',
          score: r.score ?? null,
          completedAt: isDone ? r.completed_at ?? null : null,
          platformSeconds: timeStats.totalSeconds,
          courseSeconds: courseSec,
          attemptsUsed,
          maxAttempts,
          passingScore: quizCfg.passingScore,
          reassignmentCount: reassignRec?.reassignmentCount || 0,
        });
      });
    }

    const q = filterResultSearch.trim().toLowerCase();
    return rows.filter((row) => {
      if (filterResultCourseId && String(row.courseId) !== String(filterResultCourseId)) {
        return false;
      }
      if (filterResultStatus && row.status !== filterResultStatus) return false;
      if (filterResultBu && row.bu !== filterResultBu) return false;
      if (filterResultCategory && row.userType !== filterResultCategory) return false;
      if (
        q &&
        !row.learnerName.toLowerCase().includes(q) &&
        !row.matricule.toLowerCase().includes(q) &&
        !row.courseTitle.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [
    scopedGroups,
    courses,
    scopedProfiles,
    scopedProgressList,
    reassignments,
    filterResultCourseId,
    filterResultGroupName,
    filterResultStatus,
    filterResultBu,
    filterResultCategory,
    filterResultSearch,
  ]);

  const matchedCourseGroupForExport = useMemo(() => {
    if (!filterResultGroupName) return null;
    const candidates = scopedGroups.filter(
      (g) =>
        g.nom === filterResultGroupName &&
        (!filterResultCourseId || String(g.coursId) === String(filterResultCourseId))
    );
    if (candidates.length !== 1) return null;
    const grp = candidates[0];
    const course = courses.find((c) => c.id === grp.coursId);
    return course ? { course, group: grp } : null;
  }, [scopedGroups, courses, filterResultCourseId, filterResultGroupName]);

  const avgResultScore = useMemo(() => {
    const scored = filteredResults.filter((r) => typeof r.score === 'number');
    if (scored.length === 0) return null;
    const sum = scored.reduce((acc, r) => acc + Number(r.score || 0), 0);
    return Math.round(sum / scored.length);
  }, [filteredResults]);

  const learnerOccupationRows = useMemo(() => {
    const q = filterResultSearch.trim().toLowerCase();
    return scopedProfiles
      .filter((p) => (p.role || 'apprenant').toLowerCase() !== 'admin')
      .map((p) => {
        const ext = computeExternalAccessSummary(p);
        const ts = getLearnerTimeStats(p, scopedProgressList);
        const pProg = scopedProgressList.filter(
          (r) => r.user_id === p.id || (p.username && r.user_id === p.username)
        );
        const completedList = pProg.filter((r) => r.completed && r.passed !== false);
        const scoredList = completedList.filter((r) => typeof r.score === 'number');
        const avgScore =
          scoredList.length > 0
            ? Math.round(
                scoredList.reduce((acc, r) => acc + Number(r.score || 0), 0) /
                  scoredList.length
              )
            : null;
        return {
          profileId: p.id,
          learnerName: p.full_name || p.username,
          username: p.username || '',
          matricule: p.matricule || '',
          bu: p.bu || '',
          fonction: p.fonction || '',
          userType: ext.userType,
          companyName: ext.companyName,
          totalSeconds: ts.totalSeconds,
          courseSeconds: ts.courseSeconds,
          monthSeconds: ts.monthSeconds,
          todaySeconds: ts.todaySeconds,
          sessionsCount: ts.sessionsCount,
          lastActiveAt: ts.lastActiveAt,
          completedCourses: completedList.length,
          avgScore,
        };
      })
      .filter((row) => {
        if (filterResultBu && row.bu !== filterResultBu) return false;
        if (filterResultCategory && row.userType !== filterResultCategory) return false;
        if (
          q &&
          !row.learnerName.toLowerCase().includes(q) &&
          !row.username.toLowerCase().includes(q) &&
          !row.matricule.toLowerCase().includes(q) &&
          !row.companyName.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (b.totalSeconds !== a.totalSeconds) return b.totalSeconds - a.totalSeconds;
        return a.learnerName.localeCompare(b.learnerName);
      });
  }, [scopedProfiles, scopedProgressList, filterResultBu, filterResultCategory, filterResultSearch]);

  const totalOccupationSeconds = useMemo(
    () => learnerOccupationRows.reduce((sum, r) => sum + r.totalSeconds, 0),
    [learnerOccupationRows]
  );

  const avgOccupationSeconds = useMemo(
    () =>
      learnerOccupationRows.length > 0
        ? Math.round(totalOccupationSeconds / learnerOccupationRows.length)
        : 0,
    [totalOccupationSeconds, learnerOccupationRows.length]
  );

  const maxOccupationSeconds = useMemo(
    () =>
      learnerOccupationRows.reduce((m, r) => (r.totalSeconds > m ? r.totalSeconds : m), 1),
    [learnerOccupationRows]
  );

  // Données consolidées pour l'extraction Excel des réalisations
  const availableExtractGroups = useMemo(() => {
    const relevantGroups = extractCourseId
      ? scopedGroups.filter((g) => String(g.coursId) === String(extractCourseId))
      : scopedGroups;
    return Array.from(new Set(relevantGroups.map((g) => g.nom).filter(Boolean))).sort();
  }, [scopedGroups, extractCourseId]);

  const extractionAchievementRows = useMemo<AchievementExportRow[]>(() => {
    const rows: AchievementExportRow[] = [];
    const seenKeys = new Set<string>();

    // 1. Toutes les affectations de groupes (terminées, en cours ou non commencées)
    scopedGroups.forEach((g) => {
      const course = courses.find((c) => c.id === g.coursId);
      g.participants.forEach((part) => {
        const prof = scopedProfiles.find(
          (p) => p.id === part.user_id || p.username === part.user_id
        );
        const prog = scopedProgressList.find(
          (r) =>
            r.course_id === g.coursId &&
            (r.user_id === part.user_id ||
              (prof?.id && r.user_id === prof.id) ||
              (prof?.username && r.user_id === prof.username))
        );
        const uid = prof?.id || part.user_id;
        const dedupKey = `${uid}__${g.coursId}__${g.nom}`;
        if (seenKeys.has(dedupKey)) return;
        seenKeys.add(dedupKey);
        const ext = computeExternalAccessSummary(prof);
        const timeStats = prof
          ? getLearnerTimeStats(prof, scopedProgressList)
          : { totalSeconds: 0, courseSeconds: 0, byCourseSeconds: {} as Record<number, number> };
        const courseSec = Math.max(
          Number(prog?.time_spent_seconds) || 0,
          timeStats.byCourseSeconds[g.coursId] || 0
        );

        const isDone = Boolean(prog?.completed && prog?.passed !== false);
        const quizCfg = normalizeQuizSettings(course?.quiz_settings);
        const maxAttempts = quizCfg.maxAttempts || 2;
        const attemptsUsed =
          Number(prog?.attempts_count) ||
          (prog && !isDone && typeof prog.score === 'number' ? 1 : 0);
        const reassignRec = findMatchingReassignmentRecord(reassignments, g.coursId, [
          part.user_id,
          prof?.id,
          prof?.username,
        ]);
        const isLocked =
          !isDone &&
          (reassignRec?.status === 'reassignment_required' || attemptsUsed >= maxAttempts);

        rows.push({
          learnerId: uid,
          learnerName: prof?.full_name || part.nom || prof?.username || part.user_id,
          username: prof?.username || '',
          matricule: prof?.matricule || part.matricule || '',
          bu: prof?.bu || part.bu || '',
          fonction: prof?.fonction || part.fonction || '',
          userType: ext.userType,
          companyName: ext.userType === 'externe' ? ext.companyName || 'Non renseignée' : 'Connecteo (Interne)',
          accessWindow:
            ext.userType === 'externe'
              ? ext.startDate || ext.effectiveEndDate
                ? `${formatShortDateFr(ext.startDate)} → ${formatShortDateFr(ext.effectiveEndDate)}`
                : 'Sans échéance'
              : '—',
          extensionSummary:
            ext.userType === 'externe' && ext.hasExtension
              ? ext.extensionDays > 0
                ? `+${ext.extensionDays}j (${ext.extensionReason || 'Congés'})`
                : `Jusqu'au ${formatShortDateFr(ext.extensionUntil)}`
              : '—',
          courseId: g.coursId,
          courseTitle: course?.title || `Cours #${g.coursId}`,
          theme: course?.theme || '',
          niveau: course?.niveau || 1,
          duree: course?.duree || '30 min',
          groupName: g.nom,
          status: isDone
            ? 'completed'
            : isLocked
            ? 'failed_locked'
            : prog
            ? 'inprogress'
            : 'not_started',
          score: prog?.score ?? null,
          completedAt: isDone ? prog?.completed_at ?? null : null,
          platformTimeFormatted: formatDurationSeconds(timeStats.totalSeconds),
          platformTimeMinutes: formatMinutesDecimal(timeStats.totalSeconds),
          courseTimeFormatted: courseSec > 0 ? formatDurationSeconds(courseSec) : '—',
        });
      });
    });

    // 2. Réalisations libres ou obligatoires hors groupe
    scopedProgressList.forEach((r) => {
      const prof = scopedProfiles.find((p) => p.id === r.user_id || p.username === r.user_id);
      const uid = prof?.id || r.user_id;
      const alreadyInGroups = rows.some(
        (existing) => existing.learnerId === uid && existing.courseId === r.course_id
      );
      if (alreadyInGroups) return;
      const course = courses.find((c) => c.id === r.course_id);
      const isDone = Boolean(r.completed && r.passed !== false);
      const quizCfg = normalizeQuizSettings(course?.quiz_settings);
      const maxAttempts = quizCfg.maxAttempts || 2;
      const attemptsUsed =
        Number(r.attempts_count) || (!isDone && typeof r.score === 'number' ? 1 : 0);
      const reassignRec = findMatchingReassignmentRecord(reassignments, r.course_id, [
        r.user_id,
        prof?.id,
        prof?.username,
      ]);
      const isLocked =
        !isDone &&
        (reassignRec?.status === 'reassignment_required' || attemptsUsed >= maxAttempts);
      const ext = computeExternalAccessSummary(prof);
      const timeStats = prof
        ? getLearnerTimeStats(prof, scopedProgressList)
        : {
            totalSeconds: Number(r.time_spent_seconds) || 0,
            courseSeconds: Number(r.time_spent_seconds) || 0,
            byCourseSeconds: {} as Record<number, number>,
          };
      const courseSec = Math.max(
        Number(r.time_spent_seconds) || 0,
        timeStats.byCourseSeconds[r.course_id] || 0
      );
      rows.push({
        learnerId: uid,
        learnerName: prof?.full_name || prof?.username || r.user_id,
        username: prof?.username || '',
        matricule: prof?.matricule || '',
        bu: prof?.bu || '',
        fonction: prof?.fonction || '',
        userType: ext.userType,
        companyName: ext.userType === 'externe' ? ext.companyName || 'Non renseignée' : 'Connecteo (Interne)',
        accessWindow:
          ext.userType === 'externe'
            ? ext.startDate || ext.effectiveEndDate
              ? `${formatShortDateFr(ext.startDate)} → ${formatShortDateFr(ext.effectiveEndDate)}`
              : 'Sans échéance'
            : '—',
        extensionSummary:
          ext.userType === 'externe' && ext.hasExtension
            ? ext.extensionDays > 0
              ? `+${ext.extensionDays}j (${ext.extensionReason || 'Congés'})`
              : `Jusqu'au ${formatShortDateFr(ext.extensionUntil)}`
            : '—',
        courseId: r.course_id,
        courseTitle: course?.title || `Cours #${r.course_id}`,
        theme: course?.theme || '',
        niveau: course?.niveau || 1,
        duree: course?.duree || '30 min',
        groupName: course?.visibility_mode === 'mandatory' ? 'Obligatoire' : 'Catalogue',
        status: isDone ? 'completed' : isLocked ? 'failed_locked' : 'inprogress',
        score: r.score ?? null,
        completedAt: isDone ? r.completed_at ?? null : null,
        platformTimeFormatted: formatDurationSeconds(timeStats.totalSeconds),
        platformTimeMinutes: formatMinutesDecimal(timeStats.totalSeconds),
        courseTimeFormatted: courseSec > 0 ? formatDurationSeconds(courseSec) : '—',
      });
    });

    return rows.filter((row) => {
      if (extractCourseId && String(row.courseId) !== String(extractCourseId)) return false;
      if (extractGroupName && row.groupName !== extractGroupName) return false;
      if (extractBu && row.bu !== extractBu) return false;
      if (extractStatus && row.status !== extractStatus) return false;
      if (extractCategory && row.userType !== extractCategory) return false;
      return true;
    });
  }, [
    scopedGroups,
    courses,
    scopedProfiles,
    scopedProgressList,
    reassignments,
    extractCourseId,
    extractGroupName,
    extractBu,
    extractStatus,
    extractCategory,
  ]);

  const learnerProfilesOnly = useMemo(
    () =>
      scopedProfiles.filter((p) => (p.role || 'apprenant').toLowerCase() === 'apprenant'),
    [scopedProfiles]
  );

  const handleDownloadUsersTemplateCsv = () => {
    const rows = [
      [
        'full_name',
        'username',
        'email',
        'matricule',
        'bu',
        'fonction',
        'role',
        'manager_username',
        'user_type',
        'company_name',
        'access_start_date',
        'access_end_date',
        'extension_days',
        'extension_reason',
        'password',
      ],
      [
        'Marie Dupont',
        'm.dupont',
        'marie.dupont@connecteo.fr',
        'EMP-1042',
        'Commercial',
        'Conseiller',
        'apprenant',
        'manager',
        'interne',
        '',
        '',
        '',
        '',
        '',
        'Connecteo2026',
      ],
      [
        'Luc Martin',
        'l.martin',
        'luc.martin@groupehorizon.fr',
        'EXT-201',
        'Relation Client',
        'Superviseur',
        'apprenant',
        '',
        'externe',
        'Groupe Horizon',
        '2026-04-01',
        '2026-04-30',
        '7',
        'Congés annuels',
        'Horizon2026',
      ],
    ];
    downloadCsvFile('modele_utilisateurs_connecteo.csv', rows);
  };

  const handleCsvChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportStatus({ type: 'loading', text: 'Lecture du fichier CSV...' });
    try {
      const text = await file.text();
      const lines = text
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length < 2) throw new Error('Le fichier CSV est vide.');

      const sep = lines[0].split(';').length > lines[0].split(',').length ? ';' : ',';
      const headers = lines[0]
        .split(sep)
        .map((h) => h.trim().toLowerCase().replace(/^\ufeff/, ''));

      const rows: Array<Record<string, string>> = [];
      for (let i = 1; i < lines.length; i++) {
        const vals = lines[i].split(sep).map((v) => v.trim());
        const row: Record<string, string> = {};
        headers.forEach((h, idx) => {
          row[h] = vals[idx] || '';
        });
        row.role = isTrainer ? 'apprenant' : (row.role || 'apprenant').toLowerCase();
        row.username = (row.username || '').trim();
        row.full_name = (row.full_name || '').trim();
        if (row.username) rows.push(row);
      }

      setImportStatus({ type: 'loading', text: `Import de ${rows.length} utilisateur(s)...` });
      const res = await onImportUsersCsv(rows);
      if (res.error) {
        setImportStatus({ type: 'error', text: `Erreur : ${res.error}` });
      } else {
        setImportStatus({ type: 'success', text: `${res.count} utilisateur(s) importé(s) avec succès.` });
      }
    } catch (err) {
      setImportStatus({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erreur de lecture CSV.',
      });
    } finally {
      if (csvInputRef.current) csvInputRef.current.value = '';
    }
  };

  const buildPlatformTimeExportRows = (): PlatformTimeExportRow[] =>
    learnerOccupationRows.map((row) => ({
      learnerName: row.learnerName,
      username: row.username,
      matricule: row.matricule,
      userType: row.userType,
      companyName: row.companyName,
      bu: row.bu,
      fonction: row.fonction,
      totalTimeFormatted: formatDurationSeconds(row.totalSeconds),
      totalMinutes: formatMinutesDecimal(row.totalSeconds),
      totalHours: formatHoursDecimal(row.totalSeconds),
      courseTimeFormatted: formatDurationSeconds(row.courseSeconds),
      monthTimeFormatted: formatDurationSeconds(row.monthSeconds),
      sessionsCount: row.sessionsCount,
      lastActiveAt: row.lastActiveAt,
      completedCourses: row.completedCourses,
      avgScore: row.avgScore,
    }));

  const handleExportPlatformTimeCsv = () => {
    const filterSummary = [
      filterResultBu ? `BU ${filterResultBu}` : '',
      filterResultCategory ? `Type ${filterResultCategory}` : '',
      filterResultSearch ? `Recherche "${filterResultSearch}"` : '',
    ]
      .filter(Boolean)
      .join(' · ');

    exportPlatformTimeCsv({
      filterSummary,
      rows: buildPlatformTimeExportRows(),
    });
  };

  const handleExportPlatformTimeExcel = () => {
    const filterSummary = [
      filterResultBu ? `BU ${filterResultBu}` : '',
      filterResultCategory ? `Type ${filterResultCategory}` : '',
      filterResultSearch ? `Recherche "${filterResultSearch}"` : '',
    ]
      .filter(Boolean)
      .join(' · ');

    exportPlatformTimeExcel({
      filterSummary,
      rows: buildPlatformTimeExportRows(),
    });
  };

  const handleDownloadLearnerAttendanceByProfileId = async (profileId: string) => {
    const prof = scopedProfiles.find((p) => p.id === profileId || p.username === profileId);
    if (!prof) return;
    const ext = computeExternalAccessSummary(prof);
    const ts = getLearnerTimeStats(prof, scopedProgressList);
    const assignedIds = new Set<number>();
    scopedGroups.forEach((g) => {
      if (
        g.participants.some(
          (pt) => pt.user_id === prof.id || (prof.username && pt.user_id === prof.username)
        )
      ) {
        assignedIds.add(g.coursId);
      }
    });
    courses.forEach((c) => {
      if ((!c.status || c.status === 'published') && c.visibility_mode === 'mandatory') {
        assignedIds.add(c.id);
      }
    });
    const pProg = scopedProgressList.filter(
      (r) => r.user_id === prof.id || (prof.username && r.user_id === prof.username)
    );
    pProg.forEach((r) => assignedIds.add(r.course_id));

    const attRows: AttendanceRowItem[] = Array.from(assignedIds)
      .map((cid) => courses.find((c) => c.id === cid))
      .filter((c): c is Course => Boolean(c))
      .map((c) => {
        const pr = pProg.find((r) => r.course_id === c.id);
        const isPassed = Boolean(pr?.completed && pr?.passed !== false);
        return {
          courseTitle: c.title,
          theme: c.theme,
          duree: c.duree,
          statusLabel: isPassed ? 'Validé' : 'À terminer',
          score: typeof pr?.score === 'number' ? pr.score : null,
          completedAt: isPassed ? pr?.completed_at || null : null,
          timeSpentSeconds: pr?.time_spent_seconds || 0,
        };
      });

    await downloadAttendanceSheetPdf({
      learnerName: prof.full_name || prof.username,
      username: prof.username,
      matricule: prof.matricule,
      userType: ext.userType,
      companyName: ext.companyName,
      bu: prof.bu,
      fonction: prof.fonction,
      accessWindowLabel:
        ext.userType === 'externe' && ext.effectiveEndDate
          ? `Jusqu'au ${formatShortDateFr(ext.effectiveEndDate)}`
          : undefined,
      totalPlatformSeconds: ts.totalSeconds,
      rows: attRows,
    });
  };

  const handleExportResultsCsv = () => {
    if (resultsSubTab === 'platform_time') {
      handleExportPlatformTimeCsv();
      return;
    }

    if (matchedCourseGroupForExport) {
      exportCourseGroupCsv({
        course: matchedCourseGroupForExport.course,
        group: matchedCourseGroupForExport.group,
        profiles: scopedProfiles,
        progressList: scopedProgressList,
      });
      return;
    }

    const now = new Date();
    const rows: string[][] = [
      [`RAPPORT DE FORMATION - Export du ${now.toLocaleString('fr-FR')}`],
      ...(filterResultGroupName ? [['Groupe filtré', filterResultGroupName]] : []),
      [],
      [
        'Nom',
        'Matricule',
        'BU',
        'Fonction',
        'Cours',
        'Thématique',
        'Groupe / Session',
        'Statut',
        'Score',
        'Temps sur le cours',
        'Temps total plateforme',
        'Date de complétion',
      ],
    ];

    filteredResults.forEach((r) => {
      rows.push([
        r.learnerName,
        r.matricule,
        r.bu,
        r.fonction,
        r.courseTitle,
        r.theme,
        r.groupName || '—',
        r.status === 'completed'
          ? 'Terminé'
          : r.status === 'failed_locked'
          ? 'Non validé (2/2 · Réaffectation)'
          : r.status === 'inprogress'
          ? 'En cours'
          : 'Non commencé',
        r.score != null ? `${r.score}%` : '—',
        r.courseSeconds > 0 ? formatDurationSeconds(r.courseSeconds) : '—',
        formatDurationSeconds(r.platformSeconds),
        r.completedAt ? new Date(r.completedAt).toLocaleString('fr-FR') : '—',
      ]);
    });

    downloadCsvFile(`rapport_formations_${now.toISOString().slice(0, 10)}.csv`, rows);
  };

  const handleExportExcelAchievements = (customRows?: AchievementExportRow[], summary?: string) => {
    exportAchievementsExcel({
      profiles: scopedProfiles,
      courses,
      groups: scopedGroups,
      progressList: scopedProgressList,
      achievementRows: customRows || extractionAchievementRows,
      monthKey: extractMonth,
      filterSummary: summary,
    });
  };

  const handleExportResultsExcel = () => {
    if (resultsSubTab === 'platform_time') {
      handleExportPlatformTimeExcel();
      return;
    }

    const mapped: AchievementExportRow[] = filteredResults.map((r) => {
      const course = courses.find((c) => c.id === r.courseId);
      const prof = scopedProfiles.find((p) => p.id === r.userId || p.username === r.userId);
      const ext = computeExternalAccessSummary(prof);
      return {
        learnerId: prof?.id || r.userId,
        learnerName: r.learnerName,
        username: prof?.username || '',
        matricule: r.matricule,
        bu: r.bu,
        fonction: r.fonction,
        userType: ext.userType,
        companyName: ext.userType === 'externe' ? ext.companyName || 'Non renseignée' : 'Connecteo (Interne)',
        accessWindow:
          ext.userType === 'externe'
            ? ext.startDate || ext.effectiveEndDate
              ? `${formatShortDateFr(ext.startDate)} → ${formatShortDateFr(ext.effectiveEndDate)}`
              : 'Sans échéance'
            : '—',
        extensionSummary:
          ext.userType === 'externe' && ext.hasExtension
            ? ext.extensionDays > 0
              ? `+${ext.extensionDays}j (${ext.extensionReason || 'Congés'})`
              : `Jusqu'au ${formatShortDateFr(ext.extensionUntil)}`
            : '—',
        courseId: r.courseId,
        courseTitle: r.courseTitle,
        theme: r.theme,
        niveau: course?.niveau || 1,
        duree: course?.duree || '30 min',
        groupName: r.groupName || '—',
        status: r.status,
        score: r.score,
        completedAt: r.completedAt,
        platformTimeFormatted: formatDurationSeconds(r.platformSeconds),
        platformTimeMinutes: formatMinutesDecimal(r.platformSeconds),
        courseTimeFormatted: r.courseSeconds > 0 ? formatDurationSeconds(r.courseSeconds) : '—',
      };
    });
    handleExportExcelAchievements(
      mapped,
      filterResultGroupName ? `Groupe ${filterResultGroupName}` : 'Résultats filtrés'
    );
  };

  return (
    <div className="space-y-5">
      {/* VUE GLOBALE */}
      {activeTab === 'global' && (
        <div className="space-y-5">
          {/* Welcome row inspiré Connecteo Learning */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-[10px] font-bold tracking-[1.3px] text-[#0b9892] uppercase mb-1.5">
                {isTrainer ? t.trainerSpace : isManager ? t.managerSpace : t.overview}
              </p>
              <h1 className="font-display text-[26px] font-extrabold tracking-tight text-[#172b36] leading-tight">
                {t.greetingPrefix} {userName}{' '}
                <span className="text-[#00afa9] text-xl" aria-hidden="true">
                  ✳
                </span>
              </h1>
              <p className="text-xs text-[#71818a] mt-1.5">{t.welcomeAdminSub}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => handleExportExcelAchievements()}
                className="h-9 px-3.5 rounded-lg border border-[#dce6e8] bg-white hover:bg-[#f6f9fa] text-[#53666f] text-xs font-bold flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#087c78]" />
                <span>{t.exportData}</span>
              </button>
              {!isManager && (
                <button
                  type="button"
                  onClick={onAddCourse}
                  className="h-9 px-3.5 rounded-lg bg-[#00afa9] hover:bg-[#087d7a] text-white text-xs font-bold shadow-xs flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t.newCourse}</span>
                </button>
              )}
            </div>
          </div>

          {globalSegment === 'interne' ? (
            <GlobalSegmentAnalytics
              segment="interne"
              courses={courses}
              groups={scopedGroups}
              profiles={scopedProfiles}
              progressList={scopedProgressList}
              onInspectProfile={(id) => setInspectedProfileId(id)}
              onExtendExternalProfile={(prof) => setExtendingProfile(prof)}
            />
          ) : globalSegment === 'externe' ? (
            <GlobalSegmentAnalytics
              segment="externe"
              courses={courses}
              groups={scopedGroups}
              profiles={scopedProfiles}
              progressList={scopedProgressList}
              onInspectProfile={(id) => setInspectedProfileId(id)}
              onExtendExternalProfile={(prof) => setExtendingProfile(prof)}
            />
          ) : (
            <>
              {isManager && (
                <ManagerTeamDashboardPanel
                  managerName={userName}
                  teamProfiles={scopedProfiles}
                  courses={courses}
                  groups={scopedGroups}
                  progressList={scopedProgressList}
                  onInspectProfile={(id) => setInspectedProfileId(id)}
                />
              )}

          {/* 4 KPI Cards avec pastilles iconiques teintées */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <article className="connecteo-panel p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[#64777f]">
                <span>{t.activeLearners}</span>
                <span className="w-8 h-8 rounded-[9px] bg-[#e7f7f5] text-[#069a93] flex items-center justify-center">
                  <Users className="w-4 h-4" />
                </span>
              </div>
              <div className="font-display text-[28px] font-extrabold tracking-tight text-[#172b36] my-2.5 tabular-nums">
                {activeLearnersCount}
              </div>
              <div className="text-[11px] text-[#71818a] tabular-nums">
                <span className="font-bold text-[#078b76]">{groups.length}</span> groupe(s) ·{' '}
                {totalTargeted} affectation(s)
              </div>
            </article>

            <article className="connecteo-panel p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[#64777f]">
                <span>{t.completionRate}</span>
                <span className="w-8 h-8 rounded-[9px] bg-[#eaf1ff] text-[#5179c6] flex items-center justify-center">
                  <CheckCircle2 className="w-4 h-4" />
                </span>
              </div>
              <div className="font-display text-[28px] font-extrabold tracking-tight text-[#172b36] my-2.5 tabular-nums">
                {avgCompletion}
                <span className="text-base ml-0.5 font-bold text-[#71818a]">%</span>
              </div>
              <div className="text-[11px] text-[#71818a] tabular-nums">
                <span className="font-bold text-[#078b76]">{totalCompleted}</span> validation(s)
                enregistrée(s)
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
                {globalAvgScore != null ? (
                  <>
                    {globalAvgScore}
                    <span className="text-base ml-0.5 font-bold text-[#71818a]">%</span>
                  </>
                ) : (
                  '—'
                )}
              </div>
              <div className="text-[11px] text-[#71818a] tabular-nums">
                Sur les évaluations notées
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
                {courses.length} formation(s) au catalogue
              </div>
            </article>
          </section>

          {/* Activité d'apprentissage + Priorités par thématique */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <div className="xl:col-span-7">
              <ActivityChart
                progressList={scopedProgressList}
                targetDenominator={Math.max(1, totalTargeted || courses.length)}
                lang={lang}
              />
            </div>

            <section className="xl:col-span-5 connecteo-panel p-5 flex flex-col justify-between">
              <div className="flex items-start justify-between gap-3 mb-4">
                <div>
                  <h2 className="text-[15px] font-bold text-[#172b36] tracking-tight">
                    {t.themePriorities}
                  </h2>
                  <p className="text-xs text-[#71818a] mt-1">{t.themePrioritiesSub}</p>
                </div>
                {!isManager && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab('cours')}
                    className="text-xs font-bold text-[#078c86] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    {t.seeAll}
                  </button>
                )}
              </div>

              <div className="space-y-4">
                {themeBreakdown.map((item) => {
                  const statusText =
                    item.count === 0
                      ? 'Aucun cours'
                      : item.masteryPct >= 75
                      ? 'Maîtrisé'
                      : item.targeted > 0
                      ? 'En cours'
                      : 'À planifier';
                  return (
                    <div key={item.theme}>
                      <div className="flex items-center justify-between text-xs font-semibold text-[#172b36] mb-1.5">
                        <span>{item.theme}</span>
                        <span className="text-[11px] font-bold text-[#087c78] tabular-nums">
                          {statusText} · {item.masteryPct}%
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[#edf2f3] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${item.masteryPct}%`,
                            backgroundColor: item.color,
                          }}
                        />
                      </div>
                      <p className="text-[10px] text-[#71818a] mt-1 tabular-nums">
                        {item.count} module(s) · {item.completed} validation(s)
                        {item.targeted > 0 ? ` sur ${item.targeted} affecté(s)` : ''}
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Formations récentes & à suivre (Cartes avec anneaux concentriques) */}
          <section className="connecteo-panel p-5">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h2 className="text-[15px] font-bold text-[#172b36] tracking-tight">
                  {t.featuredCourses}
                </h2>
                <p className="text-xs text-[#71818a] mt-1">{t.featuredCoursesSub}</p>
              </div>
              {!isManager && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('cours')}
                  className="text-xs font-bold text-[#078c86] hover:underline cursor-pointer whitespace-nowrap"
                >
                  {t.viewCatalog}
                </button>
              )}
            </div>

            {courses.length === 0 ? (
              <p className="text-xs text-[#71818a] py-6 text-center">
                Aucun cours enregistré. Cliquez sur &laquo; {t.newCourse} &raquo; pour démarrer.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {courses.slice(0, 3).map((c, idx) => {
                  const targeted = scopedGroups
                    .filter((g) => g.coursId === c.id)
                    .reduce((s, g) => s + g.participants.length, 0);
                  const completed = scopedProgressList.filter(
                    (p) => p.course_id === c.id && p.completed && p.passed !== false
                  ).length;
                  const pct =
                    targeted > 0
                      ? Math.min(100, Math.round((completed / targeted) * 100))
                      : completed > 0
                      ? 100
                      : 0;
                  const artClass = COURSE_ART_STYLES[idx % COURSE_ART_STYLES.length];

                  return (
                    <article
                      key={c.id}
                      className="border border-[#e5ecee] rounded-xl overflow-hidden bg-white hover:border-[#00afa9] transition-colors flex flex-col"
                    >
                      <div
                        className={`course-art-header h-24 px-4 flex items-center justify-center ${artClass}`}
                      >
                        <span className="absolute top-2.5 left-2.5 px-2 py-1 rounded bg-white/85 text-[10px] font-bold text-[#172b36] z-10">
                          {c.theme}
                        </span>
                        <span className="relative z-10 font-display text-2xl font-extrabold tracking-tight">
                          Niv. {c.niveau}
                        </span>
                      </div>

                      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                        <div>
                          <h3 className="font-display text-[13px] font-bold text-[#172b36] leading-snug line-clamp-2 min-h-[36px]">
                            {c.title}
                          </h3>
                          <div className="flex items-center justify-between text-[11px] text-[#71818a] mt-1.5">
                            <span>{c.type === 'obligatoire' ? 'Obligatoire' : 'Information'}</span>
                            <span className="tabular-nums">{c.duree}</span>
                          </div>
                        </div>

                        <div>
                          <div className="flex items-center justify-between text-[11px] text-[#71818a] mb-1.5 tabular-nums">
                            <span>{completed} validation(s)</span>
                            <strong className="text-[#172b36]">{pct}%</strong>
                          </div>
                          <div className="h-1.5 rounded-full bg-[#edf2f3] overflow-hidden">
                            <div
                              className="h-full bg-[#00afa9] rounded-full transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>

                          <div className="mt-3 flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onPreviewCourse(c)}
                              className="flex-1 h-8 rounded-md border border-[#dfe9e9] bg-white hover:bg-[#effaf8] text-[#087f7a] text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                            >
                              <span>Aperçu</span>
                              <ArrowRight className="w-3 h-3" />
                            </button>
                            {!isManager && (
                              <button
                                type="button"
                                onClick={() => onAssignCourse(c)}
                                className="h-8 px-2.5 rounded-md bg-[#e8f8f6] hover:bg-[#00afa9] hover:text-white text-[#087c78] text-[11px] font-bold cursor-pointer transition-colors"
                              >
                                Affecter
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Activité récente des apprenants */}
          <section className="connecteo-panel p-5">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h2 className="text-[15px] font-bold text-[#172b36] tracking-tight">
                  {t.recentActivity}
                </h2>
                <p className="text-xs text-[#71818a] mt-1">{t.recentActivitySub}</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('resultats')}
                className="text-xs font-bold text-[#078c86] hover:underline cursor-pointer whitespace-nowrap"
              >
                {t.viewReport}
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#e5ecee] text-[10px] tracking-[0.7px] text-[#9aa7ac] uppercase">
                    <th className="py-2.5 px-3 font-bold">Apprenant</th>
                    <th className="py-2.5 px-3 font-bold">Formation</th>
                    <th className="py-2.5 px-3 font-bold">Progression</th>
                    <th className="py-2.5 px-3 font-bold text-right">Score</th>
                    <th className="py-2.5 px-3 font-bold text-right">Statut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f0f3f4]">
                  {recentActivityRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-7 text-center text-[#71818a]">
                        Aucune activité enregistrée pour le moment.
                      </td>
                    </tr>
                  ) : (
                    recentActivityRows.map((row) => (
                      <tr key={row.key} className="hover:bg-[#f8fbfb]">
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-2.5">
                            <span className="w-7 h-7 rounded-full bg-[#e9f2f3] text-[#536d77] text-[10px] font-bold flex items-center justify-center shrink-0">
                              {getInitials(row.learnerName)}
                            </span>
                            <span className="font-bold text-[#172b36]">
                              {row.learnerName}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-[#586d76]">{row.courseTitle}</td>
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-2">
                            <div className="w-20 h-1.5 rounded-full bg-[#edf2f3] overflow-hidden">
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${row.progressPct}%`,
                                  backgroundColor:
                                    row.status === 'completed'
                                      ? '#29a779'
                                      : row.status === 'failed_locked'
                                      ? '#c0392b'
                                      : '#00afa9',
                                }}
                              />
                            </div>
                            <span className="text-[11px] font-mono-tabular text-[#586d76]">
                              {row.progressPct}%
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono-tabular font-semibold text-[#172b36]">
                          {row.score != null ? `${row.score}%` : '—'}
                        </td>
                        <td className="py-3 px-3 text-right">
                          <span
                            className={`inline-block px-2 py-1 rounded-[5px] text-[10px] font-bold ${
                              row.status === 'completed'
                                ? 'bg-[#e7f7ef] text-[#26845c]'
                                : row.status === 'failed_locked'
                                ? 'bg-[#fdf2f2] text-[#c0392b]'
                                : row.status === 'late'
                                ? 'bg-[#fff0e8] text-[#bc7545]'
                                : 'bg-[#eaf1ff] text-[#5576bd]'
                            }`}
                          >
                            {row.status === 'completed'
                              ? 'Terminé'
                              : row.status === 'failed_locked'
                              ? 'Non validé (2/2)'
                              : row.status === 'late'
                              ? 'En retard'
                              : 'En cours'}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Donut + Récapitulatif par visibilité */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-5 connecteo-panel p-5 space-y-4">
              <h2 className="text-[15px] font-bold text-[#172b36]">
                Répartition du catalogue
              </h2>
              <div className="flex flex-col sm:flex-row items-center gap-6">
                <svg viewBox="0 0 36 36" className="w-36 h-36 shrink-0 -rotate-90">
                  <circle
                    cx="18"
                    cy="18"
                    r="14"
                    fill="none"
                    stroke="#edf3f4"
                    strokeWidth="5"
                  />
                  {courses.length > 0 &&
                    themeBreakdown.map((item) =>
                      item.count > 0 ? (
                        <circle
                          key={item.theme}
                          cx="18"
                          cy="18"
                          r="14"
                          fill="none"
                          stroke={item.color}
                          strokeWidth="5"
                          strokeDasharray={`${(item.pct * 87.96) / 100} 87.96`}
                          strokeDashoffset={-((item.offset * 87.96) / 100)}
                        />
                      ) : null
                    )}
                </svg>

                <div className="flex-1 w-full space-y-2">
                  {themeBreakdown.map((item) => (
                    <div
                      key={item.theme}
                      className="flex items-center justify-between text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="font-semibold text-[#172b36] truncate">
                          {item.theme}
                        </span>
                      </div>
                      <span className="font-mono-tabular text-[#71818a] shrink-0">
                        {item.count}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 connecteo-panel p-5 space-y-4">
              <h2 className="text-[15px] font-bold text-[#172b36]">
                Récapitulatif par mode de visibilité
              </h2>

              <div className="overflow-x-auto border border-[#e5ecee] rounded-lg">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#f6f9fa] text-[#71818a] border-b border-[#e5ecee]">
                      <th className="py-2.5 px-3.5 font-bold uppercase text-[10px]">Type</th>
                      <th className="py-2.5 px-3.5 font-bold uppercase text-[10px] text-right">
                        Cours
                      </th>
                      <th className="py-2.5 px-3.5 font-bold uppercase text-[10px] text-right">
                        Ciblés
                      </th>
                      <th className="py-2.5 px-3.5 font-bold uppercase text-[10px] text-right">
                        Terminés
                      </th>
                      <th className="py-2.5 px-3.5 font-bold uppercase text-[10px] text-right">
                        Taux
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibilityRows.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-[#71818a]">
                          Aucun cours disponible.
                        </td>
                      </tr>
                    ) : (
                      visibilityRows.map((row) => (
                        <tr
                          key={row.mode}
                          className="border-b border-[#f0f3f4] last:border-0"
                        >
                          <td className="py-2.5 px-3.5 font-semibold text-[#172b36]">
                            {row.label}
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono-tabular">
                            {row.count}
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono-tabular">
                            {row.targeted > 0 ? row.targeted : '—'}
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono-tabular">
                            {row.completed}
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono-tabular font-bold text-[#087c78]">
                            {row.rate != null ? `${row.rate}%` : '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
            </>
          )}
        </div>
      )}

      {/* ALERTES D'ÉCHÉANCE */}
      {activeTab === 'alertes' && (
        <div className="space-y-5">
          <div>
            <p className="text-[10px] font-bold tracking-[1.3px] text-[#0b9892] uppercase mb-1">
              {isTrainer ? t.trainerSpace : isManager ? t.managerSpace : t.workspace}
            </p>
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-[#172b36]">
              Alertes d&apos;échéance &amp; relances
            </h1>
            <p className="text-xs text-[#71818a] mt-0.5">
              Suivez les accès clients externes arrivant à expiration (J-7 / J-3) et les modules obligatoires en retard, avec relance directe Outlook 365.
            </p>
          </div>

          <DeadlineAlertsBanner
            standalonePage
            profiles={scopedProfiles}
            courses={courses}
            groups={scopedGroups}
            progressList={scopedProgressList}
            reassignments={reassignments}
            senderName={userName}
            onInspectProfile={(id) => setInspectedProfileId(id)}
            onReassignCourse={
              !isManager && onReassignCourse
                ? async (rec) => {
                    await onReassignCourse({
                      userId: rec.userId,
                      username: rec.username,
                      learnerName: rec.learnerName,
                      learnerEmail: rec.learnerEmail,
                      learnerBu: rec.learnerBu,
                      courseId: rec.courseId,
                      courseTitle: rec.courseTitle,
                      passingScore: rec.passingScore,
                      maxAttempts: rec.maxAttempts,
                    });
                  }
                : undefined
            }
          />
        </div>
      )}

      {/* GESTION DES COURS */}
      {activeTab === 'cours' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-[10px] font-bold tracking-[1.3px] text-[#0b9892] uppercase mb-1">
                {t.workspace}
              </p>
              <h1 className="font-display text-2xl font-extrabold tracking-tight text-[#172b36]">
                Gestion des cours
              </h1>
              <p className="text-xs text-[#71818a] mt-0.5">
                Créez un cours manuellement ou importez directement un module HTML autonome.
              </p>
            </div>
            <button
              type="button"
              onClick={onAddCourse}
              className="h-9 px-4 rounded-lg bg-[#00afa9] hover:bg-[#087d7a] text-white text-xs font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Ajouter un cours</span>
            </button>
          </div>

          <div className="connecteo-panel p-4 flex flex-wrap items-center gap-2.5">
            <select
              value={filterTheme}
              onChange={(e) => setFilterTheme(e.target.value)}
              className="h-9 px-3 rounded-lg border border-[#e5ecee] text-xs bg-white"
            >
              <option value="">Toutes les thématiques</option>
              {uniqueThemes.map((th) => (
                <option key={th} value={th}>
                  {th}
                </option>
              ))}
            </select>

            <select
              value={filterTitle}
              onChange={(e) => setFilterTitle(e.target.value)}
              className="h-9 px-3 rounded-lg border border-[#e5ecee] text-xs bg-white max-w-[200px]"
            >
              <option value="">Tous les titres</option>
              {uniqueTitles.map((tt) => (
                <option key={tt} value={tt}>
                  {tt}
                </option>
              ))}
            </select>

            <select
              value={filterNiveau}
              onChange={(e) => setFilterNiveau(e.target.value)}
              className="h-9 px-3 rounded-lg border border-[#e5ecee] text-xs bg-white"
            >
              <option value="">Tous les niveaux</option>
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={String(n)}>
                  Niveau {n}
                </option>
              ))}
            </select>

            <select
              value={filterDuree}
              onChange={(e) => setFilterDuree(e.target.value)}
              className="h-9 px-3 rounded-lg border border-[#e5ecee] text-xs bg-white"
            >
              <option value="">Toutes les durées</option>
              {uniqueDurees.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>

            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              className="h-9 px-3 rounded-lg border border-[#e5ecee] text-xs bg-white"
            >
              <option value="">Tous les types</option>
              <option value="obligatoire">Obligatoire</option>
              <option value="information">Information</option>
            </select>

            <select
              value={filterSession}
              onChange={(e) => setFilterSession(e.target.value)}
              className="h-9 px-3 rounded-lg border border-[#e5ecee] text-xs bg-white"
            >
              <option value="">Toutes les sessions</option>
              <option value="with">Avec session(s)</option>
              <option value="without">Sans session</option>
            </select>

            <button
              type="button"
              onClick={() => {
                setFilterTheme('');
                setFilterTitle('');
                setFilterNiveau('');
                setFilterDuree('');
                setFilterType('');
                setFilterSession('');
              }}
              className="h-9 px-3 rounded-lg border border-[#d6ecea] bg-[#e8f8f6] hover:bg-[#d7f1ee] text-xs font-bold text-[#087c78] cursor-pointer"
            >
              Réinitialiser
            </button>

            <span className="ml-auto text-xs font-bold text-[#087c78] tabular-nums">
              {filteredCourses.length} / {courses.length} cours
            </span>
          </div>

          <div className="connecteo-panel overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#f6f9fa] text-[#71818a] border-b border-[#e5ecee] uppercase text-[10px] tracking-wider">
                    <th className="py-3 px-4 font-bold">Thématique</th>
                    <th className="py-3 px-4 font-bold">Titre &amp; statut</th>
                    <th className="py-3 px-4 font-bold">Format</th>
                    <th className="py-3 px-4 font-bold text-center">Niveau</th>
                    <th className="py-3 px-4 font-bold">Durée</th>
                    <th className="py-3 px-4 font-bold">Type</th>
                    <th className="py-3 px-4 font-bold text-center">Sessions</th>
                    <th className="py-3 px-4 font-bold text-center">Terminés</th>
                    <th className="py-3 px-4 font-bold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredCourses.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-[#71818a]">
                        Aucun cours trouvé. Cliquez sur &laquo; Ajouter un cours &raquo; pour commencer.
                      </td>
                    </tr>
                  ) : (
                    filteredCourses.map((course) => {
                      const sessionCount = groups.filter((g) => g.coursId === course.id).length;
                      const completedCount = progressList.filter(
                        (p) => p.course_id === course.id && p.completed && p.passed !== false
                      ).length;
                      const hasHtml = Boolean(course.html_content);
                      const hasModules = Boolean(course.modules && course.modules.length > 0);

                      return (
                        <tr
                          key={course.id}
                          className="border-b border-[#f0f3f4] last:border-0 hover:bg-[#f8fbfb]"
                        >
                          <td className="py-3 px-4 font-medium text-[#5d6c71]">
                            {course.theme}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-bold text-[#172b36]">{course.title}</div>
                            <div className="text-[11px] text-[#71818a]">
                              {course.status === 'published'
                                ? 'Publié'
                                : course.status === 'editing'
                                ? 'En édition'
                                : 'Brouillon'}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-[#5d6c71]">
                            {hasHtml
                              ? 'HTML autonome'
                              : hasModules
                              ? 'Modules'
                              : 'Interactif / Modules'}
                          </td>
                          <td className="py-3 px-4 text-center font-mono-tabular">
                            {course.niveau}
                          </td>
                          <td className="py-3 px-4 font-mono-tabular text-[#5d6c71]">
                            {course.duree}
                          </td>
                          <td className="py-3 px-4 text-[#5d6c71]">
                            {course.type === 'obligatoire' ? 'Obligatoire' : 'Information'}
                          </td>
                          <td className="py-3 px-4 text-center">
                            <button
                              type="button"
                              onClick={() => onOpenSessions(course)}
                              className="font-mono-tabular font-bold text-[#7200a9] underline cursor-pointer"
                            >
                              {sessionCount}
                            </button>
                          </td>
                          <td className="py-3 px-4 text-center font-mono-tabular font-bold text-[#087c78]">
                            {completedCount}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => onPreviewCourse(course)}
                                title="Aperçu du cours"
                                className="h-8 px-2.5 rounded-md border border-[#e5ecee] bg-white hover:bg-[#f6f9fa] text-[#172b36] font-semibold flex items-center gap-1 cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Aperçu</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onEditCourse(course)}
                                title="Modifier"
                                className="h-8 px-2.5 rounded-md bg-[#00afa9] hover:bg-[#087d7a] text-white font-semibold flex items-center gap-1 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                <span>Modifier</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onAssignCourse(course)}
                                title="Affecter"
                                className="h-8 px-2.5 rounded-md border border-[#d6ecea] bg-[#e8f8f6] hover:bg-[#d6f2ee] text-[#087c78] font-semibold flex items-center gap-1 cursor-pointer"
                              >
                                <Users className="w-3.5 h-3.5" />
                                <span>Affecter</span>
                              </button>

                              {confirmDeleteCourseId === course.id ? (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await onDeleteCourse(course.id);
                                    setConfirmDeleteCourseId(null);
                                  }}
                                  className="h-8 px-2.5 rounded-md bg-[#c0392b] text-white font-bold cursor-pointer"
                                >
                                  Confirmer
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteCourseId(course.id)}
                                  title="Supprimer"
                                  className="h-8 w-8 rounded-md border border-[#f2d0cd] bg-[#fdf2f2] hover:bg-[#c0392b] hover:text-white text-[#c0392b] flex items-center justify-center cursor-pointer transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {!isManager && (
            <LearningPathsPanel
              paths={learningPaths}
              courses={courses}
              profiles={profiles}
              progressList={progressList}
              createdBy={userName}
              onPathsChanged={(next) => onLearningPathsChanged?.(next)}
            />
          )}
        </div>
      )}

      {/* UTILISATEURS */}
      {activeTab === 'utilisateurs' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-[10px] font-bold tracking-[1.3px] text-[#0b9892] uppercase mb-1">
                {isTrainer ? t.trainerSpace : isManager ? t.managerSpace : t.workspace}
              </p>
              <h1 className="font-display text-2xl font-extrabold tracking-tight text-[#172b36]">
                {isManager
                  ? 'Mes apprenants suivis'
                  : isTrainer
                  ? 'Gestion des collaborateurs'
                  : 'Gestion des utilisateurs'}
              </h1>
              <p className="text-xs text-[#71818a] mt-0.5">
                {isManager
                  ? 'Consultez la progression, le timer 3h/mois et le temps plateforme de vos apprenants assignés.'
                  : isTrainer
                  ? 'Ajoutez des collaborateurs (apprenants) et suivez le reste sur leur timer mensuel de 3h/mois.'
                  : 'Créez vos collaborateurs individuellement, importez un CSV ou consultez leur timer 3h/mois et formations assignées.'}
              </p>
            </div>
            {!isManager && (
              <div className="flex flex-wrap items-center gap-2.5">
                <input
                  ref={csvInputRef}
                  type="file"
                  accept=".csv"
                  className="hidden"
                  onChange={handleCsvChange}
                />
                <button
                  type="button"
                  onClick={() => {
                    setEditingUser(null);
                    setUserModalOpen(true);
                  }}
                  className="h-9 px-3.5 rounded-lg bg-[#00afa9] hover:bg-[#087d7a] text-white text-xs font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>
                    {isTrainer ? 'Ajouter un collaborateur' : 'Ajouter un utilisateur'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadUsersTemplateCsv}
                  className="h-9 px-3.5 rounded-lg border border-[#e5ecee] bg-white hover:bg-[#f6f9fa] text-[#172b36] text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <FileDown className="w-4 h-4" />
                  <span>Modèle CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => csvInputRef.current?.click()}
                  className="h-9 px-3.5 rounded-lg border border-[#d6ecea] bg-[#e8f8f6] hover:bg-[#d7f1ee] text-[#087c78] text-xs font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-4 h-4" />
                  <span>Importer CSV</span>
                </button>
                {!isTrainer && (
                  confirmDeleteAllUsers ? (
                    <button
                      type="button"
                      onClick={async () => {
                        await onDeleteAllProfiles();
                        setConfirmDeleteAllUsers(false);
                      }}
                      className="h-9 px-3.5 rounded-lg bg-[#c0392b] text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                    >
                      Confirmer la suppression totale
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteAllUsers(true)}
                      className="h-9 px-3.5 rounded-lg border border-[#f2d0cd] bg-[#fdf2f2] hover:bg-[#c0392b] hover:text-white text-[#c0392b] text-xs font-bold cursor-pointer transition-colors whitespace-nowrap"
                    >
                      Tout supprimer
                    </button>
                  )
                )}
              </div>
            )}
          </div>

          {importStatus && (
            <div
              className={`p-3.5 rounded-lg border text-xs font-semibold ${
                importStatus.type === 'success'
                  ? 'bg-[#e7f7ef] border-[#bce5d0] text-[#26845c]'
                  : importStatus.type === 'error'
                  ? 'bg-[#fdf2f2] border-[#f5c6cb] text-[#c0392b]'
                  : 'bg-[#fffaf0] border-[#f1dfb6] text-[#866c35]'
              }`}
            >
              {importStatus.text}
            </div>
          )}

          <div className="connecteo-panel p-4 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-[#71818a] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={profileSearch}
                onChange={(e) => setProfileSearch(e.target.value)}
                placeholder="Rechercher un nom, identifiant, matricule..."
                className="w-full h-9 pl-9 pr-3 rounded-lg border border-[#e5ecee] text-xs focus:outline-none focus:border-[#00afa9]"
              />
            </div>

            <select
              value={profileCategory}
              onChange={(e) => {
                setProfileCategory(e.target.value);
                if (e.target.value === 'interne') setProfileCompany('');
              }}
              className="h-9 px-3 rounded-lg border border-[#e5ecee] text-xs bg-white font-medium text-[#172b36]"
            >
              <option value="">Tous types (Interne / Externe)</option>
              <option value="interne">Interne</option>
              <option value="externe">Externe</option>
            </select>

            {uniqueCompanies.length > 0 && (
              <select
                value={profileCompany}
                onChange={(e) => setProfileCompany(e.target.value)}
                className="h-9 px-3 rounded-lg border border-[#e5ecee] text-xs bg-white"
              >
                <option value="">Toutes les sociétés</option>
                {uniqueCompanies.map((comp) => (
                  <option key={comp} value={comp}>
                    {comp}
                  </option>
                ))}
              </select>
            )}

            <select
              value={profileBu}
              onChange={(e) => setProfileBu(e.target.value)}
              className="h-9 px-3 rounded-lg border border-[#e5ecee] text-xs bg-white"
            >
              <option value="">Toutes les BU</option>
              {uniqueBus.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>

            <select
              value={profileRole}
              onChange={(e) => setProfileRole(e.target.value)}
              className="h-9 px-3 rounded-lg border border-[#e5ecee] text-xs bg-white"
            >
              <option value="">Tous les rôles</option>
              <option value="admin">Admin</option>
              <option value="formateur">Formateur</option>
              <option value="manager">Manager direct</option>
              <option value="apprenant">Apprenant</option>
            </select>

            <button
              type="button"
              onClick={() => setUnderGoalOnly((v) => !v)}
              className={`h-9 px-3 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                underGoalOnly
                  ? 'bg-[#fff2e4] border-[#f2d0a7] text-[#a9631d]'
                  : 'bg-white border-[#e5ecee] text-[#53666f] hover:bg-[#f6f9fa]'
              }`}
            >
              <Timer className="w-3.5 h-3.5" />
              <span>Sous 3h/mois uniquement</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setProfileSearch('');
                setProfileBu('');
                setProfileRole('');
                setProfileCategory('');
                setProfileCompany('');
                setUnderGoalOnly(false);
              }}
              className="h-9 px-3 rounded-lg border border-[#d6ecea] bg-[#e8f8f6] text-xs font-bold text-[#087c78] cursor-pointer whitespace-nowrap"
            >
              Réinitialiser
            </button>

            <span className="ml-auto text-xs font-bold text-[#087c78] tabular-nums">
              {filteredProfiles.length} / {scopedProfiles.length} utilisateur(s)
            </span>
          </div>

          <div className="connecteo-panel overflow-visible">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#f6f9fa] text-[#71818a] border-b border-[#e5ecee] uppercase text-[10px] tracking-wider">
                    <th className="py-3 px-4 font-bold">Nom complet</th>
                    <th className="py-3 px-4 font-bold">Type / Société &amp; Accès</th>
                    <th className="py-3 px-4 font-bold">Identifiant</th>
                    <th className="py-3 px-4 font-bold">BU / Fonction</th>
                    <th className="py-3 px-4 font-bold">Rôle</th>
                    <th className="py-3 px-4 font-bold">Timer 3h / mois</th>
                    <th className="py-3 px-4 font-bold">Formations assignées</th>
                    <th className="py-3 px-4 font-bold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredProfiles.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-[#71818a]">
                        Aucun utilisateur trouvé.
                      </td>
                    </tr>
                  ) : (
                    filteredProfiles
                      .slice((usersPage - 1) * TABLE_PAGE_SIZE, usersPage * TABLE_PAGE_SIZE)
                      .map((p) => {
                      const assignedItems = learnerAssignmentsMap[p.id] || [];
                      const doneItemsCount = assignedItems.filter((it) => it.completed).length;
                      const isHovered = hoveredProfileId === p.id;
                      const timer = learnerTimersMap[p.id];
                      const roleLower = (p.role || 'apprenant').toLowerCase();
                      const canEditTarget = !isManager && (!isTrainer || roleLower === 'apprenant');
                      const extSummary = computeExternalAccessSummary(p);
                      const assignedManagerName = resolveManagerLabel(p, profiles);

                      return (
                        <tr
                          key={p.id}
                          className="border-b border-[#f0f3f4] last:border-0 hover:bg-[#f8fbfb]"
                        >
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2.5">
                              <span className="w-7 h-7 rounded-full bg-[#e9f2f3] text-[#536d77] text-[10px] font-bold flex items-center justify-center shrink-0">
                                {getInitials(p.full_name || p.username)}
                              </span>
                              <div>
                                <div className="font-bold text-[#172b36]">
                                  {p.full_name || p.username || '—'}
                                </div>
                                {(p.matricule || p.email) && (
                                  <div className="text-[10px] font-mono-tabular text-[#71818a]">
                                    {[p.matricule, p.email].filter(Boolean).join(' · ')}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4 min-w-[180px]">
                            {extSummary.userType === 'externe' ? (
                              <div className="space-y-0.5">
                                <div className="font-bold text-[#096475]">
                                  Externe
                                  {extSummary.companyName ? ` · ${extSummary.companyName}` : ''}
                                </div>
                                <div className="text-[10px] font-mono-tabular text-[#5d6c71]">
                                  {extSummary.startDate || extSummary.effectiveEndDate
                                    ? `${formatShortDateFr(extSummary.startDate)} → ${formatShortDateFr(
                                        extSummary.effectiveEndDate
                                      )}`
                                    : 'Ouvert sans échéance'}
                                </div>
                                <div
                                  className={`text-[10px] font-semibold ${
                                    extSummary.status === 'expired'
                                      ? 'text-[#c0392b]'
                                      : extSummary.status === 'extended'
                                      ? 'text-[#087c78]'
                                      : 'text-[#71818a]'
                                  }`}
                                >
                                  {extSummary.statusLabel}
                                </div>
                              </div>
                            ) : (
                              <span className="font-semibold text-[#5d6c71]">Interne</span>
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono-tabular text-[#5d6c71]">
                            <div>{p.username || '—'}</div>
                            {p.has_password === false && (
                              <div className="text-[10px] font-sans font-semibold text-[#b26a19] mt-0.5">
                                {p.matricule
                                  ? 'MDP serveur à définir (matricule actif)'
                                  : 'MDP serveur à définir'}
                              </div>
                            )}
                            {p.first_login_password_mode === 'required' && (
                              <div className="text-[10px] font-sans font-semibold text-[#9b5b10] mt-0.5">
                                Modif. MDP requise (1ʳᵉ co.)
                              </div>
                            )}
                            {p.first_login_password_mode === 'optional' && (
                              <div className="text-[10px] font-sans font-semibold text-[#087c78] mt-0.5">
                                Modif. MDP proposée (1ʳᵉ co.)
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-[#5d6c71]">
                            <div>{[p.bu, p.fonction].filter(Boolean).join(' · ') || '—'}</div>
                            {assignedManagerName && (
                              <div className="text-[10px] text-[#087c78] font-semibold mt-0.5">
                                Manager : {assignedManagerName}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 capitalize text-[#5d6c71]">
                            {roleLower === 'manager' ? 'Manager direct' : p.role || 'apprenant'}
                          </td>
                          <td className="py-3 px-4 min-w-[180px]">
                            {roleLower === 'admin' ? (
                              <span className="text-[11px] text-[#879296]">—</span>
                            ) : timer ? (
                              <div className="space-y-1">
                                <div className="flex items-center justify-between text-[11px] tabular-nums">
                                  <span className="font-bold text-[#172b36]">
                                    {formatHoursToHm(timer.completedThisMonthHours)} / 3h 00
                                  </span>
                                  <span
                                    className={`font-bold ${
                                      timer.status === 'goal_reached'
                                        ? 'text-[#26845c]'
                                        : timer.status === 'aligned'
                                        ? 'text-[#087c78]'
                                        : 'text-[#bc7545]'
                                    }`}
                                  >
                                    {timer.remainingTimerHours > 0
                                      ? `Reste ${formatHoursToHm(timer.remainingTimerHours)}`
                                      : 'Atteint'}
                                  </span>
                                </div>
                                <div className="h-1.5 rounded-full bg-[#edf2f3] overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${
                                      timer.status === 'goal_reached'
                                        ? 'bg-[#26845c]'
                                        : 'bg-[#00afa9]'
                                    }`}
                                    style={{ width: `${timer.progressPct}%` }}
                                  />
                                </div>
                                <div
                                  className="text-[10px] text-[#71818a] tabular-nums"
                                  title="Cumul total des cours assignés et obligatoires non encore terminés (tous modules confondus, non limité aux 3h/mois)"
                                >
                                  {timer.status === 'needs_assignment'
                                    ? `À affecter : +${formatHoursToHm(timer.missingAssignmentHours)}`
                                    : timer.assignedPendingHours > 0
                                    ? `${formatHoursToHm(timer.assignedPendingHours)} en attente (total)`
                                    : 'Objectif mensuel validé'}
                                </div>
                              </div>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="py-3 px-4 relative">
                            <div
                              className="inline-block relative"
                              onMouseEnter={() => setHoveredProfileId(p.id)}
                              onMouseLeave={() => setHoveredProfileId(null)}
                            >
                              <button
                                type="button"
                                onClick={() => setInspectedProfileId(p.id)}
                                className="h-8 px-2.5 rounded-md border border-[#d6ecea] bg-[#e8f8f6] hover:bg-[#00afa9] hover:text-white text-[#087c78] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap tabular-nums"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>
                                  {assignedItems.length} ({doneItemsCount} terminée
                                  {doneItemsCount > 1 ? 's' : ''})
                                </span>
                              </button>

                              {isHovered && (
                                <div className="hidden md:block absolute left-0 bottom-full mb-2 w-80 bg-white border border-[#e5ecee] rounded-xl shadow-xl p-3.5 z-40 pointer-events-none">
                                  <p className="text-xs font-extrabold text-[#172b36] pb-2 border-b border-[#eef3f4] truncate">
                                    Formations · {p.full_name || p.username}
                                  </p>
                                  {assignedItems.length === 0 ? (
                                    <p className="text-[11px] text-[#71818a] pt-2">
                                      Aucune formation assignée ou obligatoire.
                                    </p>
                                  ) : (
                                    <ul className="pt-2 space-y-1.5">
                                      {assignedItems.slice(0, 5).map((item, idx) => (
                                        <li
                                          key={`${item.courseId}-${idx}`}
                                          className="flex items-start justify-between gap-2 text-[11px]"
                                        >
                                          <div className="min-w-0">
                                            <p className="font-semibold text-[#172b36] truncate">
                                              {item.courseTitle}
                                            </p>
                                            <p className="text-[#71818a] truncate">
                                              {item.groupName || item.sourceLabel}
                                            </p>
                                          </div>
                                          <span
                                            className={`font-bold shrink-0 ${
                                              item.completed
                                                ? 'text-[#26845c]'
                                                : item.reassignmentStatus === 'reassignment_required'
                                                ? 'text-[#c0392b]'
                                                : 'text-[#bc7545]'
                                            }`}
                                          >
                                            {item.completed
                                              ? 'Terminé'
                                              : item.reassignmentStatus === 'reassignment_required'
                                              ? 'Non validé (2/2)'
                                              : item.reassignmentCount && item.reassignmentCount > 0
                                              ? `Réaffectation #${item.reassignmentCount}`
                                              : 'En attente'}
                                          </span>
                                        </li>
                                      ))}
                                      {assignedItems.length > 5 && (
                                        <li className="text-[11px] text-[#087c78] font-semibold pt-1">
                                          + {assignedItems.length - 5} autre(s) formation(s)…
                                        </li>
                                      )}
                                    </ul>
                                  )}
                                  <p className="text-[10px] text-[#71818a] mt-2 pt-1.5 border-t border-[#eef3f4]">
                                    Cliquez pour ouvrir la fiche détaillée et le timer 3h
                                  </p>
                                </div>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right">
                            {canEditTarget ? (
                              <div className="inline-flex items-center gap-1.5">
                                {extSummary.userType === 'externe' && (
                                  <button
                                    type="button"
                                    onClick={() => setExtendingProfile(p)}
                                    title="Prolonger l'accès externe (congés / absence)"
                                    className="h-8 px-2.5 rounded-md border border-[#d6ecea] bg-[#e8f8f6] hover:bg-[#00afa9] hover:text-white text-[#087c78] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                                  >
                                    <CalendarClock className="w-3.5 h-3.5" />
                                    <span>Prolonger</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingUser(p);
                                    setUserModalOpen(true);
                                  }}
                                  title="Modifier"
                                  className="h-8 px-2.5 rounded-md border border-[#e5ecee] bg-white hover:bg-[#f6f9fa] text-[#172b36] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                  <span>Modifier</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeleteProfile(p.id)}
                                  title="Supprimer"
                                  className="h-8 w-8 rounded-md border border-[#f2d0cd] bg-[#fdf2f2] hover:bg-[#c0392b] hover:text-white text-[#c0392b] inline-flex items-center justify-center cursor-pointer transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <span
                                title={
                                  isManager
                                    ? 'Visibilité lecture seule sur votre équipe assignée'
                                    : 'Seul un administrateur peut modifier ce rôle'
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#f4f7f8] text-[#71818a] text-[11px] font-semibold"
                              >
                                <Lock className="w-3 h-3" />
                                <span>{isManager ? 'Lecture équipe' : 'Protégé'}</span>
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {filteredProfiles.length > TABLE_PAGE_SIZE && (
              <div className="px-4 py-3 border-t border-[#e5ecee] bg-[#fbfdfd] flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[#71818a] tabular-nums">
                  Affichage {(usersPage - 1) * TABLE_PAGE_SIZE + 1}–
                  {Math.min(usersPage * TABLE_PAGE_SIZE, filteredProfiles.length)} sur{' '}
                  {filteredProfiles.length}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={usersPage <= 1}
                    onClick={() => setUsersPage((p) => Math.max(1, p - 1))}
                    className="h-8 px-3 rounded-md border border-[#e5ecee] bg-white hover:bg-[#f6f9fa] disabled:opacity-45 text-[#172b36] font-semibold cursor-pointer disabled:cursor-default"
                  >
                    Précédent
                  </button>
                  <span className="px-2 font-bold text-[#172b36] tabular-nums">
                    Page {usersPage} / {Math.max(1, Math.ceil(filteredProfiles.length / TABLE_PAGE_SIZE))}
                  </span>
                  <button
                    type="button"
                    disabled={usersPage >= Math.ceil(filteredProfiles.length / TABLE_PAGE_SIZE)}
                    onClick={() =>
                      setUsersPage((p) =>
                        Math.min(Math.ceil(filteredProfiles.length / TABLE_PAGE_SIZE), p + 1)
                      )
                    }
                    className="h-8 px-3 rounded-md border border-[#e5ecee] bg-white hover:bg-[#f6f9fa] disabled:opacity-45 text-[#172b36] font-semibold cursor-pointer disabled:cursor-default"
                  >
                    Suivant
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* RÉSULTATS */}
      {activeTab === 'resultats' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-[10px] font-bold tracking-[1.3px] text-[#0b9892] uppercase mb-1">
                {isTrainer ? t.trainerSpace : isManager ? t.managerSpace : t.workspace}
              </p>
              <h1 className="font-display text-2xl font-extrabold tracking-tight text-[#172b36]">
                Résultats &amp; Temps d&apos;occupation
              </h1>
              <p className="text-xs text-[#71818a] mt-0.5">
                Suivez les complétions, les scores et le temps passé sur la plateforme par chaque apprenant, avec export Excel et CSV.
              </p>
            </div>
            {resultsSubTab !== 'evaluations' && (
              <div className="flex flex-wrap items-center gap-2.5">
                {resultsSubTab === 'courses' && (
                  <button
                    type="button"
                    onClick={handleExportPlatformTimeCsv}
                    className="h-9 px-3.5 rounded-lg border border-[#dce6e8] bg-white hover:bg-[#f6f9fa] text-[#172b36] text-xs font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap"
                  >
                    <Timer className="w-3.5 h-3.5 text-[#087c78]" />
                    <span>Exporter temps passé (CSV)</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleExportResultsExcel}
                  className="h-9 px-3.5 rounded-lg border border-[#d6ecea] bg-[#e8f8f6] hover:bg-[#d7f1ee] text-[#087c78] text-xs font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>
                    {resultsSubTab === 'platform_time'
                      ? 'Exporter temps passé (Excel)'
                      : 'Exporter en Excel (.xlsx)'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleExportResultsCsv}
                  className="h-9 px-4 rounded-lg bg-[#00afa9] hover:bg-[#087d7a] text-white text-xs font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-4 h-4" />
                  <span>
                    {resultsSubTab === 'platform_time'
                      ? 'Exporter temps passé (CSV)'
                      : matchedCourseGroupForExport
                      ? `Exporter le groupe (${matchedCourseGroupForExport.group.nom})`
                      : 'Exporter en CSV'}
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* Sous-onglets Résultats : Par formation | Temps passé | Évaluations à chaud */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#eef3f4]">
              <button
                type="button"
                onClick={() => setResultsSubTab('courses')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  resultsSubTab === 'courses'
                    ? 'bg-white text-[#087c78] shadow-xs'
                    : 'text-[#5d6c71] hover:text-[#172b36]'
                }`}
              >
                Résultats par formation ({filteredResults.length})
              </button>
              <button
                type="button"
                onClick={() => setResultsSubTab('platform_time')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                  resultsSubTab === 'platform_time'
                    ? 'bg-white text-[#087c78] shadow-xs'
                    : 'text-[#5d6c71] hover:text-[#172b36]'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Temps passé sur la plateforme ({learnerOccupationRows.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setResultsSubTab('evaluations')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                  resultsSubTab === 'evaluations'
                    ? 'bg-white text-[#087c78] shadow-xs'
                    : 'text-[#5d6c71] hover:text-[#172b36]'
                }`}
              >
                <Star className="w-3.5 h-3.5" />
                <span>Évaluations à chaud ({evaluations.length})</span>
              </button>
            </div>

            <div className="text-[11px] text-[#64767e] tabular-nums">
              Cumul plateforme filtré :{' '}
              <strong className="text-[#087c78]">
                {formatDurationSeconds(totalOccupationSeconds)}
              </strong>{' '}
              · Moy. {formatDurationSeconds(avgOccupationSeconds)} / apprenant
            </div>
          </div>

          {resultsSubTab === 'evaluations' ? (
            <EvaluationsSummaryPanel evaluations={evaluations} courses={courses} />
          ) : (
            <>

          <div className="connecteo-panel p-4 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-[#879296] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={filterResultSearch}
                onChange={(e) => setFilterResultSearch(e.target.value)}
                placeholder="Rechercher apprenant, matricule, société..."
                className="w-full h-9 pl-9 pr-3 rounded-lg border border-[#e5ecee] bg-[#f6f9fa] text-xs text-[#172b36] focus:outline-none focus:bg-white focus:border-[#00afa9]"
              />
            </div>

            {resultsSubTab === 'courses' && (
              <>
                <select
                  value={filterResultCourseId}
                  onChange={(e) => {
                    setFilterResultCourseId(e.target.value);
                    setFilterResultGroupName('');
                  }}
                  className="h-9 px-3 rounded-lg border border-[#e5ecee] text-xs bg-white min-w-[200px]"
                >
                  <option value="">Tous les cours</option>
                  {courses.map((c) => (
                    <option key={c.id} value={String(c.id)}>
                      {c.title}
                    </option>
                  ))}
                </select>

                <select
                  value={filterResultGroupName}
                  onChange={(e) => setFilterResultGroupName(e.target.value)}
                  className="h-9 px-3 rounded-lg border border-[#e5ecee] text-xs bg-white min-w-[180px]"
                >
                  <option value="">Tous les groupes assignés</option>
                  {availableResultGroups.map((gName) => (
                    <option key={gName} value={gName}>
                      {gName}
                    </option>
                  ))}
                </select>

                <select
                  value={filterResultStatus}
                  onChange={(e) => setFilterResultStatus(e.target.value)}
                  className="h-9 px-3 rounded-lg border border-[#e5ecee] text-xs bg-white"
                >
                  <option value="">Tous les statuts</option>
                  <option value="completed">Terminé (réussi)</option>
                  <option value="failed_locked">Non validé (2/2 · Réaffectation requise)</option>
                  <option value="inprogress">En cours</option>
                  <option value="not_started">Non commencé</option>
                </select>
              </>
            )}

            <select
              value={filterResultBu}
              onChange={(e) => setFilterResultBu(e.target.value)}
              className="h-9 px-3 rounded-lg border border-[#e5ecee] text-xs bg-white"
            >
              <option value="">Toutes les BU</option>
              {uniqueBus.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>

            <select
              value={filterResultCategory}
              onChange={(e) => setFilterResultCategory(e.target.value)}
              className="h-9 px-3 rounded-lg border border-[#e5ecee] text-xs bg-white"
            >
              <option value="">Interne &amp; Externe</option>
              <option value="interne">Interne</option>
              <option value="externe">Externe</option>
            </select>

            {(filterResultCourseId ||
              filterResultGroupName ||
              filterResultStatus ||
              filterResultBu ||
              filterResultCategory ||
              filterResultSearch) && (
              <button
                type="button"
                onClick={() => {
                  setFilterResultCourseId('');
                  setFilterResultGroupName('');
                  setFilterResultStatus('');
                  setFilterResultBu('');
                  setFilterResultCategory('');
                  setFilterResultSearch('');
                }}
                className="h-9 px-3 rounded-lg border border-[#d6ecea] bg-[#e8f8f6] text-xs font-bold text-[#087c78] cursor-pointer whitespace-nowrap"
              >
                Réinitialiser
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="connecteo-panel p-4">
              <p className="text-xs font-semibold text-[#71818a]">
                {resultsSubTab === 'platform_time'
                  ? 'Apprenants suivis'
                  : filterResultGroupName
                  ? 'Effectif du groupe'
                  : 'Total lignes'}
              </p>
              <p className="font-display text-2xl font-extrabold text-[#172b36] mt-1 tabular-nums">
                {resultsSubTab === 'platform_time'
                  ? learnerOccupationRows.length
                  : filteredResults.length}
              </p>
            </div>
            <div className="connecteo-panel p-4">
              <p className="text-xs font-semibold text-[#71818a]">Cours terminés</p>
              <p className="font-display text-2xl font-extrabold text-[#172b36] mt-1 tabular-nums">
                {filteredResults.filter((r) => r.status === 'completed').length}
              </p>
            </div>
            <div className="connecteo-panel p-4">
              <p className="text-xs font-semibold text-[#71818a]">Score moyen</p>
              <p className="font-display text-2xl font-extrabold text-[#172b36] mt-1 tabular-nums">
                {avgResultScore != null ? `${avgResultScore}%` : '—'}
              </p>
            </div>
            <div className="connecteo-panel p-4">
              <p className="text-xs font-semibold text-[#71818a]">Apprenants uniques</p>
              <p className="font-display text-2xl font-extrabold text-[#172b36] mt-1 tabular-nums">
                {resultsSubTab === 'platform_time'
                  ? learnerOccupationRows.filter((r) => r.totalSeconds > 0).length
                  : new Set(filteredResults.map((r) => r.userId)).size}
              </p>
              <p className="text-[11px] text-[#71818a] mt-0.5">
                {resultsSubTab === 'platform_time' ? 'Avec activité enregistrée' : 'Dans la sélection'}
              </p>
            </div>
            <div className="connecteo-panel p-4 border-[#cce7e5] bg-[#f7fcfb]">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#087c78]">Temps total plateforme</p>
                <Clock className="w-4 h-4 text-[#00afa9] shrink-0" />
              </div>
              <p className="font-display text-2xl font-extrabold text-[#087c78] mt-1 tabular-nums">
                {formatDurationSeconds(totalOccupationSeconds)}
              </p>
              <p className="text-[11px] text-[#64767e] mt-0.5 tabular-nums">
                Moy. {formatDurationSeconds(avgOccupationSeconds)} / apprenant
              </p>
            </div>
          </div>

          {resultsSubTab === 'courses' ? (
            <div className="connecteo-panel overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#f6f9fa] text-[#71818a] border-b border-[#e5ecee] uppercase text-[10px] tracking-wider">
                      <th className="py-3 px-4 font-bold">Apprenant</th>
                      <th className="py-3 px-4 font-bold">Cours</th>
                      <th className="py-3 px-4 font-bold">Groupe assigné</th>
                      <th className="py-3 px-4 font-bold">Statut</th>
                      <th className="py-3 px-4 font-bold text-right">Temps passé</th>
                      <th className="py-3 px-4 font-bold text-right">Score</th>
                      <th className="py-3 px-4 font-bold">Date de complétion</th>
                      <th className="py-3 px-4 font-bold text-right">Attestation</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredResults.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-10 text-center text-[#71818a]">
                          Aucun résultat enregistré pour ces filtres.
                        </td>
                      </tr>
                    ) : (
                      filteredResults
                        .slice((resultsPage - 1) * TABLE_PAGE_SIZE, resultsPage * TABLE_PAGE_SIZE)
                        .map((r) => (
                        <tr
                          key={r.key}
                          className="border-b border-[#f0f3f4] last:border-0 hover:bg-[#f8fbfb]"
                        >
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2.5">
                              <span className="w-7 h-7 rounded-full bg-[#e9f2f3] text-[#536d77] text-[10px] font-bold flex items-center justify-center shrink-0">
                                {getInitials(r.learnerName)}
                              </span>
                              <div>
                                <div className="font-semibold text-[#172b36]">
                                  {r.learnerName}
                                </div>
                                {(r.bu || r.matricule) && (
                                  <div className="text-[11px] text-[#71818a]">
                                    {[r.bu, r.matricule].filter(Boolean).join(' · ')}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-[#5d6c71]">{r.courseTitle}</td>
                          <td className="py-3 px-4 text-[#5d6c71]">
                            {r.groupName || '—'}
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-block px-2 py-1 rounded-[5px] text-[10px] font-bold ${
                                  r.status === 'completed'
                                    ? 'bg-[#e7f7ef] text-[#26845c]'
                                    : r.status === 'failed_locked'
                                    ? 'bg-[#fdf2f2] text-[#c0392b] border border-[#f2c8c5]'
                                    : r.status === 'inprogress'
                                    ? 'bg-[#eaf1ff] text-[#5576bd]'
                                    : 'bg-[#fff0e8] text-[#bc7545]'
                                }`}
                              >
                                {r.status === 'completed'
                                  ? 'Terminé'
                                  : r.status === 'failed_locked'
                                  ? `Non validé (${r.attemptsUsed}/${r.maxAttempts})`
                                  : r.status === 'inprogress' && r.attemptsUsed > 0
                                  ? `Échec ${r.attemptsUsed}/${r.maxAttempts}`
                                  : r.status === 'inprogress'
                                  ? 'En cours'
                                  : 'Non commencé'}
                              </span>
                              {r.reassignmentCount > 0 && (
                                <span
                                  className="inline-block px-1.5 py-0.5 rounded bg-[#fff4e6] border border-[#f2d0a7] text-[#9b5b10] text-[10px] font-bold"
                                  title="Cours déjà réaffecté suite à 2 échecs"
                                >
                                  Réaffectation #{r.reassignmentCount}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono-tabular">
                            <div className="font-bold text-[#087c78]">
                              {r.courseSeconds > 0
                                ? formatDurationSeconds(r.courseSeconds)
                                : formatDurationSeconds(r.platformSeconds)}
                            </div>
                            {r.courseSeconds > 0 && r.platformSeconds > r.courseSeconds && (
                              <div className="text-[10px] text-[#71818a]">
                                Plat. {formatDurationSeconds(r.platformSeconds)}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-[#172b36]">
                            {r.score != null ? `${r.score}%` : '—'}
                          </td>
                          <td className="py-3 px-4 font-mono-tabular text-[#5d6c71]">
                            {r.completedAt
                              ? new Date(r.completedAt).toLocaleString('fr-FR')
                              : '—'}
                          </td>
                          <td className="py-3 px-4 text-right">
                            {r.status === 'completed' ? (
                              <button
                                type="button"
                                onClick={() =>
                                  void downloadCourseCertificatePdf({
                                    learnerName: r.learnerName,
                                    courseTitle: r.courseTitle,
                                    theme: r.theme || 'Connecteo',
                                    courseId: r.courseId,
                                    score: r.score ?? 100,
                                    timeSpentSeconds: r.courseSeconds || undefined,
                                    completedAt: r.completedAt,
                                    companyName: r.companyName,
                                    bu: r.bu,
                                    matricule: r.matricule,
                                  })
                                }
                                title="Télécharger le certificat PDF officiel avec QR Code"
                                className="h-7 px-2.5 rounded border border-[#d6ecea] bg-[#e8f8f6] hover:bg-[#00afa9] hover:text-white text-[#087c78] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                              >
                                <Award className="w-3 h-3" />
                                <span>PDF</span>
                              </button>
                            ) : r.status === 'failed_locked' && !isManager && onReassignCourse ? (
                              <button
                                type="button"
                                disabled={reassigningResultKey === r.key}
                                onClick={async () => {
                                  setReassigningResultKey(r.key);
                                  try {
                                    await onReassignCourse({
                                      userId: r.profileId || r.userId,
                                      username: r.username,
                                      learnerName: r.learnerName,
                                      learnerEmail: r.learnerEmail,
                                      learnerBu: r.bu,
                                      courseId: r.courseId,
                                      courseTitle: r.courseTitle,
                                      passingScore: r.passingScore,
                                      maxAttempts: r.maxAttempts,
                                    });
                                  } finally {
                                    setReassigningResultKey(null);
                                  }
                                }}
                                title="Réaffecter ce cours avec 2 nouvelles tentatives"
                                className="h-7 px-2.5 rounded bg-[#00afa9] hover:bg-[#087d7a] disabled:opacity-60 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>
                                  {reassigningResultKey === r.key ? 'Réaffectation...' : 'Réaffecter'}
                                </span>
                              </button>
                            ) : (
                              <span className="text-[#879296]">—</span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              {filteredResults.length > TABLE_PAGE_SIZE && (
                <div className="px-4 py-3 border-t border-[#e5ecee] bg-[#fbfdfd] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[#71818a] tabular-nums">
                    Affichage {(resultsPage - 1) * TABLE_PAGE_SIZE + 1}–
                    {Math.min(resultsPage * TABLE_PAGE_SIZE, filteredResults.length)} sur{' '}
                    {filteredResults.length}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={resultsPage <= 1}
                      onClick={() => setResultsPage((p) => Math.max(1, p - 1))}
                      className="h-8 px-3 rounded-md border border-[#e5ecee] bg-white hover:bg-[#f6f9fa] disabled:opacity-45 text-[#172b36] font-semibold cursor-pointer disabled:cursor-default"
                    >
                      Précédent
                    </button>
                    <span className="px-2 font-bold text-[#172b36] tabular-nums">
                      Page {resultsPage} / {Math.max(1, Math.ceil(filteredResults.length / TABLE_PAGE_SIZE))}
                    </span>
                    <button
                      type="button"
                      disabled={resultsPage >= Math.ceil(filteredResults.length / TABLE_PAGE_SIZE)}
                      onClick={() =>
                        setResultsPage((p) =>
                          Math.min(Math.ceil(filteredResults.length / TABLE_PAGE_SIZE), p + 1)
                        )
                      }
                      className="h-8 px-3 rounded-md border border-[#e5ecee] bg-white hover:bg-[#f6f9fa] disabled:opacity-45 text-[#172b36] font-semibold cursor-pointer disabled:cursor-default"
                    >
                      Suivant
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="connecteo-panel overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#e5ecee] bg-[#fbfdfd] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-[#172b36]">
                    Compteur d&apos;occupation des apprenants sur la plateforme
                  </h2>
                  <p className="text-[11px] text-[#71818a]">
                    Temps cumulé de présence active (navigation + suivi des cours) classé du plus actif au moins actif.
                  </p>
                </div>
                <span className="text-[11px] font-semibold text-[#087c78] tabular-nums">
                  {learnerOccupationRows.length} apprenant(s)
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#f6f9fa] text-[#71818a] border-b border-[#e5ecee] uppercase text-[10px] tracking-wider">
                      <th className="py-3 px-4 font-bold">Apprenant</th>
                      <th className="py-3 px-4 font-bold">Type / Société</th>
                      <th className="py-3 px-4 font-bold">BU / Fonction</th>
                      <th className="py-3 px-4 font-bold min-w-[200px]">
                        Temps total plateforme
                      </th>
                      <th className="py-3 px-4 font-bold text-right">Temps en cours</th>
                      <th className="py-3 px-4 font-bold text-right">Ce mois</th>
                      <th className="py-3 px-4 font-bold text-right">Sessions</th>
                      <th className="py-3 px-4 font-bold">Dernière activité</th>
                      <th className="py-3 px-4 font-bold text-right">Cours / Score</th>
                      <th className="py-3 px-4 font-bold text-right">Fiche</th>
                    </tr>
                  </thead>
                  <tbody>
                    {learnerOccupationRows.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="py-10 text-center text-[#71818a]">
                          Aucun apprenant ne correspond à ces filtres.
                        </td>
                      </tr>
                    ) : (
                      learnerOccupationRows
                        .slice(
                          (occupationPage - 1) * TABLE_PAGE_SIZE,
                          occupationPage * TABLE_PAGE_SIZE
                        )
                        .map((row) => {
                        const pctBar = Math.min(
                          100,
                          Math.round((row.totalSeconds / maxOccupationSeconds) * 100)
                        );
                        return (
                          <tr
                            key={row.profileId}
                            className="border-b border-[#f0f3f4] last:border-0 hover:bg-[#f8fbfb]"
                          >
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2.5">
                                <span className="w-7 h-7 rounded-full bg-[#e9f2f3] text-[#536d77] text-[10px] font-bold flex items-center justify-center shrink-0">
                                  {getInitials(row.learnerName)}
                                </span>
                                <div>
                                  <div className="font-bold text-[#172b36]">
                                    {row.learnerName}
                                  </div>
                                  <div className="text-[10px] font-mono-tabular text-[#71818a]">
                                    {[row.username ? `@${row.username}` : '', row.matricule]
                                      .filter(Boolean)
                                      .join(' · ') || '—'}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              {row.userType === 'externe' ? (
                                <div>
                                  <div className="font-bold text-[#096475]">Externe</div>
                                  <div className="text-[10px] text-[#71818a]">
                                    {row.companyName || 'Non renseignée'}
                                  </div>
                                </div>
                              ) : (
                                <span className="font-semibold text-[#5d6c71]">Interne</span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-[#5d6c71]">
                              {[row.bu, row.fonction].filter(Boolean).join(' · ') || '—'}
                            </td>
                            <td className="py-3 px-4">
                              <div className="space-y-1">
                                <div className="flex items-center justify-between font-mono-tabular">
                                  <span className="font-extrabold text-[#087c78]">
                                    {formatDurationSeconds(row.totalSeconds)}
                                  </span>
                                  <span className="text-[10px] text-[#71818a]">
                                    {formatMinutesDecimal(row.totalSeconds)} min
                                  </span>
                                </div>
                                <div className="h-1.5 rounded-full bg-[#edf2f3] overflow-hidden">
                                  <div
                                    className="h-full rounded-full bg-[#00afa9]"
                                    style={{ width: `${row.totalSeconds > 0 ? Math.max(4, pctBar) : 0}%` }}
                                  />
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-[#172b36]">
                              {formatDurationSeconds(row.courseSeconds)}
                            </td>
                            <td className="py-3 px-4 text-right font-mono-tabular text-[#5d6c71]">
                              {formatDurationSeconds(row.monthSeconds)}
                            </td>
                            <td className="py-3 px-4 text-right font-mono-tabular text-[#5d6c71]">
                              {row.sessionsCount}
                            </td>
                            <td className="py-3 px-4 font-mono-tabular text-[#5d6c71] whitespace-nowrap">
                              {row.lastActiveAt
                                ? new Date(row.lastActiveAt).toLocaleString('fr-FR')
                                : '—'}
                            </td>
                            <td className="py-3 px-4 text-right font-mono-tabular text-[#172b36]">
                              <span className="font-bold">{row.completedCourses}</span>
                              <span className="text-[#71818a]">
                                {row.avgScore !== null ? ` · ${row.avgScore}%` : ''}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void handleDownloadLearnerAttendanceByProfileId(row.profileId)}
                                  title="Télécharger la feuille d'émargement PDF"
                                  className="h-8 px-2.5 rounded-md border border-[#dce7e9] bg-white hover:bg-[#eef7f6] text-[#096475] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                                >
                                  <FileDown className="w-3.5 h-3.5" />
                                  <span>Émargement</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setInspectedProfileId(row.profileId)}
                                  className="h-8 px-2.5 rounded-md border border-[#d6ecea] bg-[#e8f8f6] hover:bg-[#00afa9] hover:text-white text-[#087c78] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>Fiche</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
              {learnerOccupationRows.length > TABLE_PAGE_SIZE && (
                <div className="px-4 py-3 border-t border-[#e5ecee] bg-[#fbfdfd] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[#71818a] tabular-nums">
                    Affichage {(occupationPage - 1) * TABLE_PAGE_SIZE + 1}–
                    {Math.min(occupationPage * TABLE_PAGE_SIZE, learnerOccupationRows.length)} sur{' '}
                    {learnerOccupationRows.length}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={occupationPage <= 1}
                      onClick={() => setOccupationPage((p) => Math.max(1, p - 1))}
                      className="h-8 px-3 rounded-md border border-[#e5ecee] bg-white hover:bg-[#f6f9fa] disabled:opacity-45 text-[#172b36] font-semibold cursor-pointer disabled:cursor-default"
                    >
                      Précédent
                    </button>
                    <span className="px-2 font-bold text-[#172b36] tabular-nums">
                      Page {occupationPage} / {Math.max(1, Math.ceil(learnerOccupationRows.length / TABLE_PAGE_SIZE))}
                    </span>
                    <button
                      type="button"
                      disabled={
                        occupationPage >= Math.ceil(learnerOccupationRows.length / TABLE_PAGE_SIZE)
                      }
                      onClick={() =>
                        setOccupationPage((p) =>
                          Math.min(
                            Math.ceil(learnerOccupationRows.length / TABLE_PAGE_SIZE),
                            p + 1
                          )
                        )
                      }
                      className="h-8 px-3 rounded-md border border-[#e5ecee] bg-white hover:bg-[#f6f9fa] disabled:opacity-45 text-[#172b36] font-semibold cursor-pointer disabled:cursor-default"
                    >
                      Suivant
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
            </>
          )}
        </div>
      )}

      {/* EXTRACTIONS EXCEL DES RÉALISATIONS */}
      {activeTab === 'extractions' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-[10px] font-bold tracking-[1.3px] text-[#0b9892] uppercase mb-1">
                {isTrainer ? t.trainerSpace : isManager ? t.managerSpace : t.workspace}
              </p>
              <h1 className="font-display text-2xl font-extrabold tracking-tight text-[#172b36]">
                Extractions Excel des réalisations
              </h1>
              <p className="text-xs text-[#71818a] mt-0.5">
                Générez un classeur Excel multi-feuilles (Synthèse Apprenants + Timer {MONTHLY_GOAL_HOURS}h/mois, Détail des réalisations et Cohortes).
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                handleExportExcelAchievements(
                  extractionAchievementRows,
                  [
                    `Mois ${extractMonth}`,
                    extractBu ? `BU ${extractBu}` : '',
                    extractGroupName ? `Groupe ${extractGroupName}` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')
                )
              }
              className="h-10 px-4 rounded-lg bg-[#00afa9] hover:bg-[#087d7a] text-white text-xs font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Télécharger l&apos;extraction Excel (.xlsx)</span>
            </button>
          </div>

          {/* Filtres de l'extraction */}
          <div className="connecteo-panel p-4 flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label className="text-[11px] font-bold text-[#64777f]">
                Mois du timer 3h :
              </label>
              <input
                type="month"
                value={extractMonth}
                onChange={(e) => setExtractMonth(e.target.value || getMonthKey())}
                className="h-9 px-2.5 rounded-lg border border-[#e5ecee] text-xs bg-white font-mono-tabular"
              />
            </div>

            <select
              value={extractCourseId}
              onChange={(e) => {
                setExtractCourseId(e.target.value);
                setExtractGroupName('');
              }}
              className="h-9 px-3 rounded-lg border border-[#e5ecee] text-xs bg-white min-w-[200px]"
            >
              <option value="">Toutes les formations</option>
              {courses.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.title}
                </option>
              ))}
            </select>

            <select
              value={extractGroupName}
              onChange={(e) => setExtractGroupName(e.target.value)}
              className="h-9 px-3 rounded-lg border border-[#e5ecee] text-xs bg-white"
            >
              <option value="">Tous les groupes</option>
              {availableExtractGroups.map((gn) => (
                <option key={gn} value={gn}>
                  {gn}
                </option>
              ))}
            </select>

            <select
              value={extractBu}
              onChange={(e) => setExtractBu(e.target.value)}
              className="h-9 px-3 rounded-lg border border-[#e5ecee] text-xs bg-white"
            >
              <option value="">Toutes les BU</option>
              {uniqueBus.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>

            <select
              value={extractCategory}
              onChange={(e) => setExtractCategory(e.target.value)}
              className="h-9 px-3 rounded-lg border border-[#e5ecee] text-xs bg-white"
            >
              <option value="">Tous types (Interne / Externe)</option>
              <option value="interne">Interne</option>
              <option value="externe">Externe</option>
            </select>

            <select
              value={extractStatus}
              onChange={(e) => setExtractStatus(e.target.value)}
              className="h-9 px-3 rounded-lg border border-[#e5ecee] text-xs bg-white"
            >
              <option value="">Tous les statuts</option>
              <option value="completed">Terminé (réussi)</option>
              <option value="failed_locked">Non validé (2/2 · Réaffectation requise)</option>
              <option value="inprogress">En cours</option>
              <option value="not_started">Non commencé</option>
            </select>

            {(extractCourseId || extractGroupName || extractBu || extractStatus || extractCategory) && (
              <button
                type="button"
                onClick={() => {
                  setExtractCourseId('');
                  setExtractGroupName('');
                  setExtractBu('');
                  setExtractStatus('');
                  setExtractCategory('');
                }}
                className="h-9 px-3 rounded-lg border border-[#d6ecea] bg-[#e8f8f6] text-xs font-bold text-[#087c78] cursor-pointer whitespace-nowrap"
              >
                Réinitialiser
              </button>
            )}
          </div>

          {/* 4 KPI de l'extraction */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="connecteo-panel p-4">
              <p className="text-xs font-semibold text-[#71818a]">Apprenants suivis</p>
              <p className="font-display text-2xl font-extrabold text-[#172b36] mt-1 tabular-nums">
                {learnerProfilesOnly.length}
              </p>
            </div>
            <div className="connecteo-panel p-4">
              <p className="text-xs font-semibold text-[#71818a]">Réalisations validées</p>
              <p className="font-display text-2xl font-extrabold text-[#087c78] mt-1 tabular-nums">
                {extractionAchievementRows.filter((r) => r.status === 'completed').length}
                <span className="text-sm font-semibold text-[#71818a] ml-1">
                  / {extractionAchievementRows.length}
                </span>
              </p>
            </div>
            <div className="connecteo-panel p-4">
              <p className="text-xs font-semibold text-[#71818a]">Score moyen quiz</p>
              <p className="font-display text-2xl font-extrabold text-[#172b36] mt-1 tabular-nums">
                {(() => {
                  const scored = extractionAchievementRows.filter(
                    (r) => typeof r.score === 'number'
                  );
                  if (scored.length === 0) return '—';
                  const avg = Math.round(
                    scored.reduce((acc, r) => acc + Number(r.score || 0), 0) / scored.length
                  );
                  return `${avg}%`;
                })()}
              </p>
            </div>
            <div className="connecteo-panel p-4">
              <p className="text-xs font-semibold text-[#71818a]">
                Objectif 3h/mois atteint ({extractMonth})
              </p>
              <p className="font-display text-2xl font-extrabold text-[#26845c] mt-1 tabular-nums">
                {
                  learnerProfilesOnly.filter(
                    (p) => extractTimersMap[p.id]?.status === 'goal_reached'
                  ).length
                }
                <span className="text-sm font-semibold text-[#71818a] ml-1">
                  / {learnerProfilesOnly.length}
                </span>
              </p>
            </div>
          </div>

          {/* Sélecteur d'aperçu */}
          <div className="connecteo-panel overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#e5ecee] flex flex-wrap items-center justify-between gap-3 bg-[#fbfdfd]">
              <div className="flex items-center gap-1 p-1 rounded-lg bg-[#eef3f4]">
                <button
                  type="button"
                  onClick={() => setExtractPreviewMode('details')}
                  className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer transition-colors ${
                    extractPreviewMode === 'details'
                      ? 'bg-white text-[#087c78] shadow-xs'
                      : 'text-[#64767e] hover:text-[#172b36]'
                  }`}
                >
                  Aperçu Réalisations ({extractionAchievementRows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setExtractPreviewMode('timers')}
                  className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer transition-colors ${
                    extractPreviewMode === 'timers'
                      ? 'bg-white text-[#087c78] shadow-xs'
                      : 'text-[#64767e] hover:text-[#172b36]'
                  }`}
                >
                  Synthèse Timer 3h / mois ({learnerProfilesOnly.length})
                </button>
              </div>
              <span className="text-[11px] text-[#71818a]">
                Le fichier .xlsx exporte les 3 onglets complets (Synthèse, Détail, Cohortes)
              </span>
            </div>

            <div className="overflow-x-auto">
              {extractPreviewMode === 'details' ? (
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#f6f9fa] text-[#71818a] border-b border-[#e5ecee] uppercase text-[10px] tracking-wider">
                      <th className="py-3 px-4 font-bold">Apprenant</th>
                      <th className="py-3 px-4 font-bold">BU / Fonction</th>
                      <th className="py-3 px-4 font-bold">Formation</th>
                      <th className="py-3 px-4 font-bold">Durée</th>
                      <th className="py-3 px-4 font-bold">Groupe</th>
                      <th className="py-3 px-4 font-bold">Statut</th>
                      <th className="py-3 px-4 font-bold text-right">Score quiz</th>
                      <th className="py-3 px-4 font-bold">Date validation</th>
                    </tr>
                  </thead>
                  <tbody>
                    {extractionAchievementRows.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-10 text-center text-[#71818a]">
                          Aucune réalisation correspondante pour ces filtres.
                        </td>
                      </tr>
                    ) : (
                      extractionAchievementRows.map((row, idx) => (
                        <tr
                          key={`${row.learnerId}-${row.courseId}-${idx}`}
                          className="border-b border-[#f0f3f4] last:border-0 hover:bg-[#f8fbfb]"
                        >
                          <td className="py-3 px-4 font-bold text-[#172b36]">
                            {row.learnerName}
                          </td>
                          <td className="py-3 px-4 text-[#5d6c71]">
                            {[row.bu, row.fonction].filter(Boolean).join(' · ') || '—'}
                          </td>
                          <td className="py-3 px-4 text-[#172b36] font-medium">
                            {row.courseTitle}
                          </td>
                          <td className="py-3 px-4 font-mono-tabular text-[#5d6c71]">
                            {row.duree}
                          </td>
                          <td className="py-3 px-4 text-[#5d6c71]">
                            {row.groupName || '—'}
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-[5px] text-[10px] font-bold ${
                                row.status === 'completed'
                                  ? 'bg-[#e7f7ef] text-[#26845c]'
                                  : row.status === 'failed_locked'
                                  ? 'bg-[#fdf2f2] text-[#c0392b]'
                                  : row.status === 'inprogress'
                                  ? 'bg-[#eaf1ff] text-[#5576bd]'
                                  : 'bg-[#fff0e8] text-[#bc7545]'
                              }`}
                            >
                              {row.status === 'completed'
                                ? 'Terminé'
                                : row.status === 'failed_locked'
                                ? 'Non validé (2/2)'
                                : row.status === 'inprogress'
                                ? 'En cours'
                                : 'Non commencé'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-[#172b36]">
                            {row.score !== null ? `${row.score}%` : '—'}
                          </td>
                          <td className="py-3 px-4 font-mono-tabular text-[#5d6c71]">
                            {row.completedAt
                              ? new Date(row.completedAt).toLocaleDateString('fr-FR')
                              : '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              ) : (
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#f6f9fa] text-[#71818a] border-b border-[#e5ecee] uppercase text-[10px] tracking-wider">
                      <th className="py-3 px-4 font-bold">Collaborateur</th>
                      <th className="py-3 px-4 font-bold">BU / Fonction</th>
                      <th className="py-3 px-4 font-bold text-right">
                        Validées ({extractMonth})
                      </th>
                      <th className="py-3 px-4 font-bold text-right">Reste timer 3h</th>
                      <th className="py-3 px-4 font-bold text-right">
                        Heures assignées en attente
                      </th>
                      <th className="py-3 px-4 font-bold">Alignement objectif</th>
                    </tr>
                  </thead>
                  <tbody>
                    {learnerProfilesOnly.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-[#71818a]">
                          Aucun apprenant enregistré.
                        </td>
                      </tr>
                    ) : (
                      learnerProfilesOnly
                        .filter(
                          (p) =>
                            (!extractBu || p.bu === extractBu) &&
                            (!extractCategory || normalizeUserCategory(p) === extractCategory)
                        )
                        .map((p) => {
                          const timer = extractTimersMap[p.id];
                          return (
                            <tr
                              key={p.id}
                              className="border-b border-[#f0f3f4] last:border-0 hover:bg-[#f8fbfb]"
                            >
                              <td className="py-3 px-4 font-bold text-[#172b36]">
                                {p.full_name || p.username}
                              </td>
                              <td className="py-3 px-4 text-[#5d6c71]">
                                {[p.bu, p.fonction].filter(Boolean).join(' · ') || '—'}
                              </td>
                              <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-[#172b36]">
                                {formatHoursToHm(timer.completedThisMonthHours)} / 3h 00
                              </td>
                              <td className="py-3 px-4 text-right font-mono-tabular font-bold text-[#087c78]">
                                {timer.remainingTimerHours > 0
                                  ? formatHoursToHm(timer.remainingTimerHours)
                                  : '0h 00'}
                              </td>
                              <td className="py-3 px-4 text-right font-mono-tabular text-[#5d6c71]">
                                {formatHoursToHm(timer.assignedPendingHours)}
                              </td>
                              <td className="py-3 px-4">
                                <span
                                  className={`inline-block px-2 py-0.5 rounded-[5px] text-[10px] font-bold ${
                                    timer.status === 'goal_reached'
                                      ? 'bg-[#e7f7ef] text-[#26845c]'
                                      : timer.status === 'aligned'
                                      ? 'bg-[#e8f8f6] text-[#087c78]'
                                      : 'bg-[#fff2e4] text-[#bc7545]'
                                  }`}
                                >
                                  {timer.status === 'goal_reached'
                                    ? 'Objectif 3h atteint'
                                    : timer.status === 'aligned'
                                    ? 'Aligné sur 3h/mois'
                                    : `À affecter (+${formatHoursToHm(
                                        timer.missingAssignmentHours
                                      )})`}
                                </span>
                              </td>
                            </tr>
                          );
                        })
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      <UserModal
        open={userModalOpen}
        editingUser={editingUser}
        currentUserRole={userRole}
        managerCandidates={managerCandidates}
        onClose={() => {
          setUserModalOpen(false);
          setEditingUser(null);
        }}
        onSaved={onRefreshData}
      />

      <ExternalExtensionModal
        profile={extendingProfile}
        onClose={() => setExtendingProfile(null)}
        onSaved={onRefreshData}
      />

      <LearnerProfileDrawer
        profile={inspectedProfile}
        items={inspectedProfile ? learnerAssignmentsMap[inspectedProfile.id] || [] : []}
        monthlyTimer={inspectedProfile ? learnerTimersMap[inspectedProfile.id] : undefined}
        managerName={inspectedProfile ? resolveManagerLabel(inspectedProfile, profiles) : undefined}
        onClose={() => setInspectedProfileId(null)}
        onExtendAccess={(prof) => setExtendingProfile(prof)}
        onReassignCourse={
          !isManager && onReassignCourse
            ? async (item, prof) => {
                await onReassignCourse({
                  userId: prof.id,
                  username: prof.username,
                  learnerName: prof.full_name || prof.username,
                  learnerEmail: prof.email ?? null,
                  learnerBu: prof.bu ?? null,
                  courseId: item.courseId,
                  courseTitle: item.courseTitle,
                  maxAttempts: item.maxAttempts,
                });
              }
            : undefined
        }
      />
    </div>
  );
};

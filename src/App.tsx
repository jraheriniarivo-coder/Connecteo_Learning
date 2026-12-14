/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  Course,
  CourseEvaluation,
  CourseReassignmentRecord,
  EnrollmentGroup,
  EnrollmentRequest,
  LearningPath,
  Profile,
  ProgressRecord,
  UserSession,
} from './types';
import {
  ensureUserProfile,
  fetchCourseEvaluationsResilient,
  fetchCourseReassignmentsResilient,
  fetchCoursesLightweight,
  fetchGlobalThemeSetting,
  fetchLearningPathsResilient,
  fetchProfilesLightweight,
  findMatchingReassignmentRecord,
  formatSupabaseError,
  hydrateCourseFullContent,
  invalidateCourseContentCache,
  isSupabaseNetworkError,
  isSupabasePermissionError,
  reassignCourseForLearnerResilient,
  saveEnrollmentRequestResilient,
  saveGlobalThemeSetting,
  saveLocalCredentialBackup,
  saveUserProfileResilient,
  syncLearnerPlatformTimeToSupabase,
  syncLocalPasswordsToSupabase,
  updateEnrollmentRequestResilient,
  SUPABASE_CONFIG_ERROR,
  SUPABASE_PERMISSIONS_SQL,
  supabaseClient,
} from './lib/supabase';
import { LoginView } from './components/LoginView';
import { TopBar, type NavItem } from './components/TopBar';
import { SidebarNav } from './components/SidebarNav';
import type { AdminTab } from './components/AdminDashboard';
import { LearnerView, type LearnerTab } from './components/LearnerView';
import { AffectationModal } from './components/AffectationModal';
import { SessionModal } from './components/SessionModal';
import { NotificationPanel } from './components/NotificationPanel';
import { APP_STRINGS, type AppLanguage } from './lib/i18n';
import {
  mergeProfileWithLocalExternalMeta,
  normalizeUserCategory,
} from './lib/externalAccess';
import {
  getLocalPlatformTime,
  mergeProfileWithTimeMeta,
  recordPlatformTimeDelta,
} from './lib/platformTimeTracker';
import {
  dispatchEnrollmentNotification,
  isLearnerAssignedToManager,
  mergeCourseWithNotificationSettings,
  mergeProfileWithManagerMeta,
  mergeRequestWithWorkflowMeta,
  normalizeCourseNotificationSettings,
} from './lib/managerWorkflow';
import {
  getSavedAdminPersonalTheme,
  getSavedReducedMotion,
  getSavedSeasonalTheme,
  resolveEffectiveTheme,
  saveAdminPersonalTheme,
  saveReducedMotion,
  type AdminPersonalTheme,
  type SeasonalThemeId,
} from './lib/platformThemes';
import { ThemeOverlay } from './components/ThemeOverlay';
import { ThemeSelectorModal } from './components/ThemeSelectorModal';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import {
  collectDeadlineAndExpiryAlerts,
  mergeCourseWithQuizSettings,
} from './lib/lmsEnhancements';

const AdminDashboard = lazy(() =>
  import('./components/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);
const CourseModal = lazy(() =>
  import('./components/CourseModal').then((m) => ({ default: m.CourseModal }))
);
const CoursePlayerView = lazy(() =>
  import('./components/CoursePlayerView').then((m) => ({ default: m.CoursePlayerView }))
);

export default function App() {
  const [user, setUser] = useState<UserSession | null>(() => {
    try {
      const raw = sessionStorage.getItem('sessionUser');
      return raw ? (JSON.parse(raw) as UserSession) : null;
    } catch {
      return null;
    }
  });

  const [workspaceMode, setWorkspaceMode] = useState<'admin' | 'learner'>(() => {
    try {
      const raw = sessionStorage.getItem('sessionUser');
      const parsed = raw ? (JSON.parse(raw) as UserSession) : null;
      return parsed?.role === 'admin' ||
        parsed?.role === 'formateur' ||
        parsed?.role === 'manager'
        ? 'admin'
        : 'learner';
    } catch {
      return 'learner';
    }
  });

  const [adminTab, setAdminTab] = useState<AdminTab>('global');
  const [globalSegment, setGlobalSegment] = useState<'overview' | 'interne' | 'externe'>('overview');
  const [learnerTab, setLearnerTab] = useState<LearnerTab>('dashboard');

  const [courses, setCourses] = useState<Course[]>([]);
  const [groups, setGroups] = useState<EnrollmentGroup[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [progressList, setProgressList] = useState<ProgressRecord[]>([]);
  const [userEnrollments, setUserEnrollments] = useState<number[]>([]);
  const [userPendingRequests, setUserPendingRequests] = useState<number[]>([]);
  const [learnerProgress, setLearnerProgress] = useState<ProgressRecord[]>([]);
  const [pendingRequests, setPendingRequests] = useState<EnrollmentRequest[]>([]);
  const [learningPaths, setLearningPaths] = useState<LearningPath[]>([]);
  const [evaluations, setEvaluations] = useState<CourseEvaluation[]>([]);
  const [reassignments, setReassignments] = useState<CourseReassignmentRecord[]>([]);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [firstLoginPromptMode, setFirstLoginPromptMode] = useState<
    'optional' | 'required' | null
  >(null);
  const [transientLoginSecret, setTransientLoginSecret] = useState<string | null>(null);

  const [loadingData, setLoadingData] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [needsSqlPermissions, setNeedsSqlPermissions] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifLoading, setNotifLoading] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [lang, setLang] = useState<AppLanguage>('fr');
  const [globalTheme, setGlobalTheme] = useState<SeasonalThemeId>(() =>
    getSavedSeasonalTheme()
  );
  const [adminPersonalTheme, setAdminPersonalTheme] = useState<AdminPersonalTheme>(() =>
    getSavedAdminPersonalTheme()
  );
  const [reducedMotion, setReducedMotion] = useState<boolean>(() =>
    getSavedReducedMotion()
  );
  const [themeModalOpen, setThemeModalOpen] = useState(false);
  const [needsSettingsSql, setNeedsSettingsSql] = useState(false);
  const [themeSyncNotice, setThemeSyncNotice] = useState<string | null>(null);
  const [hydratingCourseId, setHydratingCourseId] = useState<number | null>(null);

  // Modals & Player
  const [courseModalOpen, setCourseModalOpen] = useState(false);
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);
  const [assignCourse, setAssignCourse] = useState<Course | null>(null);
  const [sessionCourse, setSessionCourse] = useState<Course | null>(null);
  const [playingCourse, setPlayingCourse] = useState<{
    course: Course;
    previewOnly: boolean;
  } | null>(null);
  const [liveTimeStats, setLiveTimeStats] = useState<{
    totalSeconds: number;
    todaySeconds: number;
  }>({ totalSeconds: 0, todaySeconds: 0 });
  const timeTrackerRef = useRef<{
    lastTickAt: number;
    pendingSyncSeconds: number;
    syncThresholdSeconds: number;
    sessionKeyMarked: string;
  }>({
    lastTickAt: Date.now(),
    pendingSyncSeconds: 0,
    syncThresholdSeconds: 60 + Math.floor(Math.random() * 20),
    sessionKeyMarked: '',
  });
  const loadInFlightRef = useRef<{ key: string; promise: Promise<void> } | null>(null);

  const maybeTriggerFirstLoginPasswordPrompt = useCallback((profile?: Profile | null) => {
    if (!profile) return;
    const mode = profile.first_login_password_mode;
    if (mode === 'required') {
      setFirstLoginPromptMode('required');
      setChangePasswordOpen(true);
      return;
    }
    if (mode === 'optional') {
      const snoozeKey = `connecteo_first_login_snoozed_${(profile.username || '').trim().toLowerCase()}`;
      let snoozed = false;
      try {
        snoozed = sessionStorage.getItem(snoozeKey) === '1';
      } catch {
        snoozed = false;
      }
      if (!snoozed) {
        setFirstLoginPromptMode('optional');
        setChangePasswordOpen(true);
      }
    }
  }, []);

  const loadAllData = useCallback(async (activeUser: UserSession | null) => {
    if (!activeUser) return;
    if (SUPABASE_CONFIG_ERROR) {
      setConnectionError(SUPABASE_CONFIG_ERROR);
      return;
    }

    const requestKey = `${activeUser.username.toLowerCase()}__${activeUser.role}`;
    if (loadInFlightRef.current && loadInFlightRef.current.key === requestKey) {
      return loadInFlightRef.current.promise;
    }

    const task = (async () => {
      setLoadingData(true);
      setConnectionError(null);
      setNeedsSqlPermissions(false);

      try {
        // Synchronise toujours le thème global défini par l'Admin
        const themeRes = await fetchGlobalThemeSetting();
        setGlobalTheme(themeRes.theme);
        if (themeRes.needsSql) {
          setNeedsSettingsSql(true);
        }

        const isLearnerOnly = activeUser.role === 'apprenant';

        if (isLearnerOnly) {
          // Mode haute concurrence (500+ apprenants simultanés) :
          // Chaque apprenant ne charge QUE les métadonnées légères des cours et SES propres lignes.
          const [coursesRes, ensuredRes, pathsRes, reassignmentsRes] = await Promise.all([
            fetchCoursesLightweight(),
            ensureUserProfile(activeUser),
            fetchLearningPathsResilient(),
            fetchCourseReassignmentsResilient(),
          ]);
          setLearningPaths(pathsRes);
          setReassignments(reassignmentsRes);

          const firstError =
            coursesRes.error || (ensuredRes.error ? { message: ensuredRes.error } : null);
          if (firstError) {
            setConnectionError(formatSupabaseError(firstError.message));
            const isPerm = isSupabasePermissionError(firstError.message);
            if (isPerm) setNeedsSqlPermissions(true);
            if (
              isPerm ||
              isSupabaseNetworkError(firstError.message) ||
              firstError.message.toLowerCase().includes('invalid api key')
            ) {
              return;
            }
          }

          const loadedCourses: Course[] = (coursesRes.data || []).map((c) =>
            mergeCourseWithQuizSettings(mergeCourseWithNotificationSettings(c))
          );

          const rawProfile = ensuredRes.profile as Profile | null;
          const currentProfile = rawProfile
            ? mergeProfileWithManagerMeta(
                mergeProfileWithTimeMeta(mergeProfileWithLocalExternalMeta(rawProfile))
              )
            : null;

          const learnerProfiles: Profile[] = currentProfile ? [currentProfile] : [];
          if (currentProfile?.manager_id || currentProfile?.manager_username) {
            const mgrQuery = currentProfile.manager_id
              ? supabaseClient
                  .from('profiles')
                  .select('id, username, full_name, role, email')
                  .eq('id', currentProfile.manager_id)
                  .maybeSingle()
              : supabaseClient
                  .from('profiles')
                  .select('id, username, full_name, role, email')
                  .ilike('username', String(currentProfile.manager_username).trim())
                  .maybeSingle();
            const { data: mgrRow } = await mgrQuery;
            if (mgrRow && (mgrRow as Profile).id !== currentProfile.id) {
              learnerProfiles.push(mgrRow as Profile);
            }
          }

          setGroups([]);
          setProfiles(learnerProfiles);

          if (currentProfile) {
            maybeTriggerFirstLoginPasswordPrompt(currentProfile);
            setUser((prev) => {
              if (!prev) return prev;
              const nextUser: UserSession = {
                ...prev,
                email: currentProfile.email ?? prev.email ?? null,
                manager_id: currentProfile.manager_id ?? prev.manager_id ?? null,
                manager_username:
                  currentProfile.manager_username ?? prev.manager_username ?? null,
                user_type: currentProfile.user_type ?? prev.user_type,
                company_name: currentProfile.company_name ?? prev.company_name ?? null,
                access_start_date:
                  currentProfile.access_start_date ?? prev.access_start_date ?? null,
                access_end_date:
                  currentProfile.access_end_date ?? prev.access_end_date ?? null,
                extension_days: currentProfile.extension_days ?? prev.extension_days ?? 0,
                extension_until:
                  currentProfile.extension_until ?? prev.extension_until ?? null,
                extension_reason:
                  currentProfile.extension_reason ?? prev.extension_reason ?? null,
                time_spent_seconds:
                  currentProfile.time_spent_seconds ?? prev.time_spent_seconds ?? 0,
                last_active_at:
                  currentProfile.last_active_at ?? prev.last_active_at ?? null,
              };
              const same =
                prev.email === nextUser.email &&
                prev.manager_id === nextUser.manager_id &&
                prev.manager_username === nextUser.manager_username &&
                prev.user_type === nextUser.user_type &&
                prev.company_name === nextUser.company_name &&
                prev.access_start_date === nextUser.access_start_date &&
                prev.access_end_date === nextUser.access_end_date &&
                prev.extension_days === nextUser.extension_days &&
                prev.extension_until === nextUser.extension_until &&
                prev.extension_reason === nextUser.extension_reason &&
                prev.time_spent_seconds === nextUser.time_spent_seconds;
              if (!same) {
                try {
                  sessionStorage.setItem('sessionUser', JSON.stringify(nextUser));
                } catch {
                  // ignore
                }
              }
              return same ? prev : nextUser;
            });

            const [myEnrollRes, myReqRes, myProgRes] = await Promise.all([
              supabaseClient
                .from('enrollments')
                .select('course_id')
                .eq('user_id', currentProfile.id),
              supabaseClient
                .from('enrollment_requests')
                .select('course_id')
                .eq('user_id', currentProfile.id)
                .eq('status', 'pending'),
              supabaseClient
                .from('progress')
                .select('*')
                .eq('user_id', currentProfile.id)
                .order('completed_at', { ascending: false }),
            ]);

            const myProgress = (myProgRes.data as ProgressRecord[] | null) || [];
            setProgressList(myProgress);
            setLearnerProgress(myProgress);
            setUserEnrollments(
              ((myEnrollRes.data as Array<{ course_id: number }> | null) || []).map(
                (e) => e.course_id
              )
            );
            setUserPendingRequests(
              ((myReqRes.data as Array<{ course_id: number }> | null) || []).map(
                (r) => r.course_id
              )
            );
            loadedCourses.forEach((c) => {
              const match = myProgress.find((p) => p.course_id === c.id);
              if (match) {
                c.progress = match.completed && match.passed !== false ? 100 : 0;
                c.score = match.score ?? null;
              }
            });
          } else {
            setProgressList([]);
            setUserEnrollments([]);
            setUserPendingRequests([]);
            setLearnerProgress([]);
          }

          setCourses(loadedCourses);
          return;
        }

        // Mode Gestion (Admin / Formateur / Manager) : colonnes allégées sans blobs HTML/vidéos ni mots de passe
        const [coursesRes, enrollmentsRes, profilesRes, progressRes, pathsRes, evalsRes, reassignmentsRes] =
          await Promise.all([
            fetchCoursesLightweight(),
            supabaseClient.from('enrollments').select(`
              id, user_id, course_id, groupe, date_debut, date_fin,
              profiles:user_id (full_name, matricule, bu, fonction)
            `),
            fetchProfilesLightweight(),
            supabaseClient.from('progress').select('*').order('completed_at', { ascending: false }),
            fetchLearningPathsResilient(),
            fetchCourseEvaluationsResilient(),
            fetchCourseReassignmentsResilient(),
          ]);
        setLearningPaths(pathsRes);
        setEvaluations(evalsRes);
        setReassignments(reassignmentsRes);

        const firstError =
          coursesRes.error || enrollmentsRes.error || profilesRes.error || progressRes.error;
        if (firstError) {
          setConnectionError(formatSupabaseError(firstError.message));
          const isPerm = isSupabasePermissionError(firstError.message);
          if (isPerm) setNeedsSqlPermissions(true);
          if (
            isPerm ||
            isSupabaseNetworkError(firstError.message) ||
            firstError.message.toLowerCase().includes('invalid api key')
          ) {
            return;
          }
        }

        const loadedCourses: Course[] = (coursesRes.data || []).map((c) =>
          mergeCourseWithQuizSettings(mergeCourseWithNotificationSettings(c))
        );
        const loadedProfiles: Profile[] = (
          (profilesRes.data as unknown as Profile[] | null) || []
        ).map((p) =>
          mergeProfileWithManagerMeta(
            mergeProfileWithTimeMeta(mergeProfileWithLocalExternalMeta(p))
          )
        );
        const loadedProgress: ProgressRecord[] =
          (progressRes.data as ProgressRecord[] | null) || [];

        const groupsMap: Record<string, EnrollmentGroup> = {};
        ((enrollmentsRes.data as Array<Record<string, unknown>> | null) || []).forEach((g) => {
          const key = `${String(g.groupe)}__${String(g.course_id)}`;
          if (!groupsMap[key]) {
            groupsMap[key] = {
              id: Number(g.id),
              nom: String(g.groupe || 'Groupe'),
              coursId: Number(g.course_id),
              dateDebut: String(g.date_debut || ''),
              dateFin: String(g.date_fin || ''),
              participants: [],
            };
          }
          const prof = g.profiles as Record<string, unknown> | null;
          if (prof) {
            groupsMap[key].participants.push({
              user_id: String(g.user_id),
              nom: String(prof.full_name || ''),
              matricule: prof.matricule ? String(prof.matricule) : undefined,
              bu: prof.bu ? String(prof.bu) : undefined,
              fonction: prof.fonction ? String(prof.fonction) : undefined,
            });
          }
        });
        setGroups(Object.values(groupsMap));

        const activeU = activeUser.username.trim().toLowerCase();
        let currentProfile = loadedProfiles.find(
          (p) =>
            (p.username || '').trim().toLowerCase() === activeU ||
            (p.email && p.email.trim().toLowerCase() === activeU) ||
            (activeU === 'admin' && (p.username || '').toLowerCase() === 'admin.test') ||
            (activeU === 'test1' && (p.username || '').toLowerCase() === 'test')
        );
        if (!currentProfile && !firstError) {
          const { profile: ensured } = await ensureUserProfile(activeUser);
          if (ensured) {
            currentProfile = mergeProfileWithManagerMeta(
              mergeProfileWithTimeMeta(mergeProfileWithLocalExternalMeta(ensured as Profile))
            );
            if (!loadedProfiles.some((p) => p.id === currentProfile?.id)) {
              loadedProfiles.push(currentProfile);
            }
          }
        }
        setProfiles(loadedProfiles);
        setProgressList(loadedProgress);

        if (activeUser.role === 'admin' || activeUser.role === 'formateur') {
          void syncLocalPasswordsToSupabase(loadedProfiles).then((healedIds) => {
            if (healedIds.length > 0) {
              setProfiles((prev) =>
                prev.map((prof) =>
                  healedIds.includes(prof.id) ? { ...prof, has_password: true } : prof
                )
              );
            }
          });
        }

        if (currentProfile) {
          maybeTriggerFirstLoginPasswordPrompt(currentProfile);
          setUser((prev) => {
            if (!prev) return prev;
            const nextUser: UserSession = {
              ...prev,
              email: currentProfile?.email ?? prev.email ?? null,
              manager_id: currentProfile?.manager_id ?? prev.manager_id ?? null,
              manager_username: currentProfile?.manager_username ?? prev.manager_username ?? null,
              user_type: currentProfile?.user_type ?? prev.user_type,
              company_name: currentProfile?.company_name ?? prev.company_name ?? null,
              access_start_date:
                currentProfile?.access_start_date ?? prev.access_start_date ?? null,
              access_end_date: currentProfile?.access_end_date ?? prev.access_end_date ?? null,
              extension_days: currentProfile?.extension_days ?? prev.extension_days ?? 0,
              extension_until: currentProfile?.extension_until ?? prev.extension_until ?? null,
              extension_reason: currentProfile?.extension_reason ?? prev.extension_reason ?? null,
              time_spent_seconds:
                currentProfile?.time_spent_seconds ?? prev.time_spent_seconds ?? 0,
              last_active_at: currentProfile?.last_active_at ?? prev.last_active_at ?? null,
            };
            const same =
              prev.email === nextUser.email &&
              prev.manager_id === nextUser.manager_id &&
              prev.manager_username === nextUser.manager_username &&
              prev.user_type === nextUser.user_type &&
              prev.company_name === nextUser.company_name &&
              prev.access_start_date === nextUser.access_start_date &&
              prev.access_end_date === nextUser.access_end_date &&
              prev.extension_days === nextUser.extension_days &&
              prev.extension_until === nextUser.extension_until &&
              prev.extension_reason === nextUser.extension_reason &&
              prev.time_spent_seconds === nextUser.time_spent_seconds;
            if (!same) {
              try {
                sessionStorage.setItem('sessionUser', JSON.stringify(nextUser));
              } catch {
                // ignore
              }
            }
            return same ? prev : nextUser;
          });

          const [myEnrollRes, myReqRes] = await Promise.all([
            supabaseClient
              .from('enrollments')
              .select('course_id')
              .eq('user_id', currentProfile.id),
            supabaseClient
              .from('enrollment_requests')
              .select('course_id')
              .eq('user_id', currentProfile.id)
              .eq('status', 'pending'),
          ]);

          setUserEnrollments(
            ((myEnrollRes.data as Array<{ course_id: number }> | null) || []).map(
              (e) => e.course_id
            )
          );
          setUserPendingRequests(
            ((myReqRes.data as Array<{ course_id: number }> | null) || []).map(
              (r) => r.course_id
            )
          );

          const myProgress = loadedProgress.filter((p) => p.user_id === currentProfile.id);
          setLearnerProgress(myProgress);
          loadedCourses.forEach((c) => {
            const match = myProgress.find((p) => p.course_id === c.id);
            if (match) {
              c.progress = match.completed && match.passed !== false ? 100 : 0;
              c.score = match.score ?? null;
            }
          });
        } else {
          setUserEnrollments([]);
          setUserPendingRequests([]);
          setLearnerProgress([]);
        }

        setCourses(loadedCourses);

        const { data: reqData } = await supabaseClient
          .from('enrollment_requests')
          .select(
            'id, user_id, course_id, reason, status, created_at, profiles:user_id (full_name, matricule, bu, fonction), courses:course_id (title, duree)'
          )
          .eq('status', 'pending')
          .order('created_at', { ascending: false });
        const hydrated = ((reqData as unknown as EnrollmentRequest[] | null) || []).map((r) =>
          mergeRequestWithWorkflowMeta(r, loadedProfiles, loadedCourses)
        );
        const visibleRequests =
          activeUser.role === 'manager'
            ? hydrated.filter((r) => {
                const learnerProf =
                  loadedProfiles.find((p) => p.id === r.user_id || p.username === r.user_id) ||
                  r.profiles;
                return (
                  isLearnerAssignedToManager(learnerProf, currentProfile, activeUser.username) &&
                  r.manager_status === 'pending'
                );
              })
            : hydrated;
        setPendingRequests(visibleRequests);
      } finally {
        setLoadingData(false);
        loadInFlightRef.current = null;
      }
    })();

    loadInFlightRef.current = { key: requestKey, promise: task };
    return task;
  }, []);

  useEffect(() => {
    if (user) {
      void loadAllData(user);
    }
  }, [user?.username, user?.role, loadAllData]);

  // Synchronisation périodique du thème global sur toutes les sessions actives (sans pic simultané)
  useEffect(() => {
    let lastSyncAt = Date.now();
    const syncGlobalThemeNow = async (force = false) => {
      const res = await fetchGlobalThemeSetting(force);
      setGlobalTheme(res.theme);
      if (res.needsSql) setNeedsSettingsSql(true);
    };

    void syncGlobalThemeNow(false);

    const jitterMs = 85_000 + Math.floor(Math.random() * 25_000);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        lastSyncAt = Date.now();
        void syncGlobalThemeNow(true);
      }
    }, jitterMs);

    const handleVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastSyncAt > 45_000) {
        lastSyncAt = Date.now();
        void syncGlobalThemeNow(true);
      }
    };
    document.addEventListener('visibilitychange', handleVisible);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisible);
    };
  }, []);

  // Compteur de temps d'occupation sur la plateforme (apprenants / espace apprenant)
  const activeProfileMatch = user
    ? profiles.find((p) => {
        const uLower = user.username.trim().toLowerCase();
        return (
          (p.username || '').trim().toLowerCase() === uLower ||
          (p.email && p.email.trim().toLowerCase() === uLower) ||
          (uLower === 'admin' && (p.username || '').toLowerCase() === 'admin.test') ||
          (uLower === 'test1' && (p.username || '').toLowerCase() === 'test')
        );
      }) || null
    : null;

  const isTrackingLearnerTime = Boolean(
    user &&
      (user.role === 'apprenant' || workspaceMode === 'learner') &&
      !(playingCourse && playingCourse.previewOnly)
  );

  useEffect(() => {
    if (!user || !isTrackingLearnerTime) return;

    const activeCourseId =
      playingCourse && !playingCourse.previewOnly ? playingCourse.course.id : null;
    const profileId = activeProfileMatch?.id || null;
    const remoteBaseline = Math.max(
      Number(activeProfileMatch?.time_spent_seconds) || 0,
      Number(user.time_spent_seconds) || 0
    );

    const isNewSession = timeTrackerRef.current.sessionKeyMarked !== user.username;
    if (isNewSession) {
      timeTrackerRef.current.sessionKeyMarked = user.username;
    }

    const initialRec = recordPlatformTimeDelta({
      profileId,
      username: user.username,
      deltaSeconds: 0,
      isNewSession,
      minBaselineSeconds: remoteBaseline,
    });
    setLiveTimeStats({
      totalSeconds: initialRec.totalSeconds,
      todaySeconds: initialRec.todaySeconds,
    });

    timeTrackerRef.current.lastTickAt = Date.now();

    const flushDelta = (forceRemoteSync: boolean) => {
      const now = Date.now();
      const rawElapsedSec = Math.floor((now - timeTrackerRef.current.lastTickAt) / 1000);
      timeTrackerRef.current.lastTickAt = now;

      // Ignore sleep spikes (> 60s sans tick) si onglet masqué
      const deltaSeconds =
        document.visibilityState === 'visible' ? Math.max(0, Math.min(rawElapsedSec, 60)) : 0;

      if (deltaSeconds <= 0 && !forceRemoteSync) return;

      const updated = recordPlatformTimeDelta({
        profileId,
        username: user.username,
        deltaSeconds,
        courseId: activeCourseId,
        minBaselineSeconds: remoteBaseline,
      });

      setLiveTimeStats({
        totalSeconds: updated.totalSeconds,
        todaySeconds: updated.todaySeconds,
      });

      if (profileId && deltaSeconds > 0) {
        setProfiles((prev) =>
          prev.map((p) =>
            p.id === profileId
              ? {
                  ...p,
                  time_spent_seconds: Math.max(
                    Number(p.time_spent_seconds) || 0,
                    updated.totalSeconds
                  ),
                  last_active_at: updated.lastActiveAt,
                }
              : p
          )
        );
      }

      timeTrackerRef.current.pendingSyncSeconds += deltaSeconds;
      if (
        (forceRemoteSync && timeTrackerRef.current.pendingSyncSeconds > 0) ||
        timeTrackerRef.current.pendingSyncSeconds >= timeTrackerRef.current.syncThresholdSeconds
      ) {
        timeTrackerRef.current.pendingSyncSeconds = 0;
        const courseSec = activeCourseId
          ? updated.byCourseSeconds[String(activeCourseId)] || 0
          : undefined;
        void syncLearnerPlatformTimeToSupabase({
          profileId,
          username: user.username,
          totalSeconds: updated.totalSeconds,
          lastActiveAt: updated.lastActiveAt,
          courseId: activeCourseId,
          courseSeconds: courseSec,
        });
      }
    };

    const intervalId = window.setInterval(() => {
      flushDelta(false);
    }, 5000);

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushDelta(true);
      } else {
        timeTrackerRef.current.lastTickAt = Date.now();
      }
    };

    const handlePageHide = () => {
      flushDelta(true);
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
      flushDelta(true);
    };
  }, [
    user?.username,
    user?.role,
    isTrackingLearnerTime,
    activeProfileMatch?.id,
    playingCourse?.course.id,
    playingCourse?.previewOnly,
  ]);

  useEffect(() => {
    if (!user) return;
    const local = getLocalPlatformTime([activeProfileMatch?.id, user.username]);
    const total = Math.max(
      local.totalSeconds,
      Number(activeProfileMatch?.time_spent_seconds) || 0,
      Number(user.time_spent_seconds) || 0
    );
    setLiveTimeStats({ totalSeconds: total, todaySeconds: local.todaySeconds });
  }, [user?.username, activeProfileMatch?.id, activeProfileMatch?.time_spent_seconds]);

  const effectiveTheme = resolveEffectiveTheme({
    globalTheme,
    adminPersonalTheme,
    userRole: user?.role ?? null,
    workspaceMode,
  });

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', effectiveTheme === 'dark');
    root.setAttribute('data-platform-theme', effectiveTheme);
    return () => {
      root.classList.remove('dark');
    };
  }, [effectiveTheme]);

  const handleSelectGlobalTheme = async (nextTheme: SeasonalThemeId) => {
    if (user?.role !== 'admin') return;
    setGlobalTheme(nextTheme);
    setThemeSyncNotice('Diffusion du thème global en cours...');
    const res = await saveGlobalThemeSetting(nextTheme);
    if (res.needsSql) {
      setNeedsSettingsSql(true);
      setThemeSyncNotice(
        'Thème activé sur ce navigateur. Exécutez le script SQL ci-dessus pour le diffuser à tous les autres PC.'
      );
    } else if (res.error) {
      setThemeSyncNotice(`Thème enregistré localement (${res.error}).`);
    } else {
      setNeedsSettingsSql(false);
      setThemeSyncNotice(
        'Thème global diffusé à toutes les sessions actives (Formateurs, Managers et Apprenants).'
      );
    }
  };

  const handleSelectAdminPersonalTheme = (pref: AdminPersonalTheme) => {
    if (user?.role !== 'admin') return;
    setAdminPersonalTheme(pref);
    saveAdminPersonalTheme(pref);
  };

  const handleToggleReducedMotion = (reduced: boolean) => {
    setReducedMotion(reduced);
    saveReducedMotion(reduced);
  };

  const openCourseForPlay = async (course: Course, previewOnly: boolean) => {
    setHydratingCourseId(course.id);
    try {
      const fullCourse = mergeCourseWithQuizSettings(await hydrateCourseFullContent(course));
      setPlayingCourse({ course: fullCourse, previewOnly });
    } finally {
      setHydratingCourseId(null);
    }
  };

  const openCourseForEdit = async (course: Course) => {
    setHydratingCourseId(course.id);
    try {
      const fullCourse = await hydrateCourseFullContent(course);
      setEditingCourse(fullCourse);
      setCourseModalOpen(true);
    } finally {
      setHydratingCourseId(null);
    }
  };

  const handleLogin = (loggedUser: UserSession, enteredSecret?: string) => {
    sessionStorage.setItem('sessionUser', JSON.stringify(loggedUser));
    setTransientLoginSecret(enteredSecret || null);
    setFirstLoginPromptMode(null);
    setUser(loggedUser);
    setWorkspaceMode(
      loggedUser.role === 'admin' ||
        loggedUser.role === 'formateur' ||
        loggedUser.role === 'manager'
        ? 'admin'
        : 'learner'
    );
    setAdminTab('global');
    setGlobalSegment('overview');
    setLearnerTab('dashboard');
  };

  const handleLogout = () => {
    sessionStorage.removeItem('sessionUser');
    setTransientLoginSecret(null);
    setFirstLoginPromptMode(null);
    setChangePasswordOpen(false);
    setUser(null);
    setPlayingCourse(null);
  };

  const refreshNotifications = async () => {
    setNotifLoading(true);
    const [{ data }, latestReassignments] = await Promise.all([
      supabaseClient
        .from('enrollment_requests')
        .select(
          'id, user_id, course_id, reason, status, created_at, profiles:user_id (full_name, matricule, bu, fonction), courses:course_id (title, duree)'
        )
        .eq('status', 'pending')
        .order('created_at', { ascending: false }),
      fetchCourseReassignmentsResilient(),
    ]);
    setReassignments(latestReassignments);
    const hydrated = ((data as unknown as EnrollmentRequest[] | null) || []).map((r) =>
      mergeRequestWithWorkflowMeta(r, profiles, courses)
    );
    const visibleRequests =
      user?.role === 'manager'
        ? hydrated.filter((r) => {
            const learnerProf =
              profiles.find((p) => p.id === r.user_id || p.username === r.user_id) ||
              r.profiles;
            return (
              isLearnerAssignedToManager(learnerProf, activeProfileMatch, user.username) &&
              r.manager_status === 'pending'
            );
          })
        : hydrated;
    setPendingRequests(visibleRequests);
    setNotifLoading(false);
  };

  const handleReassignCourse = async (params: {
    userId: string;
    username?: string;
    learnerName: string;
    learnerEmail?: string | null;
    learnerBu?: string | null;
    courseId: number;
    courseTitle: string;
    passingScore?: number;
    maxAttempts?: number;
  }) => {
    const res = await reassignCourseForLearnerResilient({
      ...params,
      reassignedBy: user?.name || user?.username || 'Formateur',
      ensureEnrollment: true,
    });
    setReassignments((prev) => {
      const idx = prev.findIndex((r) => r.key === res.record.key);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = res.record;
        return next;
      }
      return [res.record, ...prev];
    });
    await loadAllData(user);
  };

  const handleNotifAction = async (
    req: EnrollmentRequest,
    action: 'accept' | 'refuse'
  ) => {
    const courseObj: Course = courses.find((c) => c.id === req.course_id) || {
      id: req.course_id,
      title: req.courses?.title || `Cours #${req.course_id}`,
      description: '',
      theme: 'Général',
      niveau: 1,
      duree: req.courses?.duree || '30 min',
      color: '#00afa9',
      type: 'information',
      visibility_mode: req.courses?.visibility_mode || 'auto_enrollment_with_validation',
      notification_settings: req.courses?.notification_settings ?? null,
      modules: [],
    };
    const matchedLearner = profiles.find(
      (p) => p.id === req.user_id || p.username === req.user_id
    );
    const learnerProf: Partial<Profile> = matchedLearner ?? {
      id: req.user_id,
      full_name: req.profiles?.full_name || 'Apprenant',
      username: req.profiles?.username || '',
      matricule: req.profiles?.matricule,
      bu: req.profiles?.bu,
      fonction: req.profiles?.fonction,
      email: req.profiles?.email ?? null,
    };
    const managerProf =
      profiles.find(
        (p) =>
          (req.manager_id && p.id === req.manager_id) ||
          (req.manager_username && p.username === req.manager_username)
      ) || null;
    const settings = normalizeCourseNotificationSettings(courseObj.notification_settings);

    if (action === 'accept') {
      if (user?.role === 'manager' && settings.requireTrainerValidation) {
        // Étape 1 validée par le Manager direct -> transmis au Formateur / Admin
        await updateEnrollmentRequestResilient(
          req.id,
          {
            status: 'pending',
            manager_status: 'approved',
            trainer_status: 'pending',
          },
          {
            manager_id: req.manager_id || managerProf?.id || null,
            manager_username: req.manager_username || managerProf?.username || null,
            manager_name: req.manager_name || managerProf?.full_name || managerProf?.username || null,
            manager_status: 'approved',
            trainer_status: 'pending',
          }
        );
        await dispatchEnrollmentNotification({
          requestId: req.id,
          course: courseObj,
          learner: learnerProf,
          manager: managerProf,
          allProfiles: profiles,
          stage: 'trainer_review',
          reason: req.reason || undefined,
        });
      } else {
        // Validation finale (Formateur / Admin, ou Manager si validation Formateur désactivée)
        const today = new Date().toISOString().split('T')[0];
        const in30Days = new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];
        await supabaseClient.from('enrollments').insert({
          user_id: req.user_id,
          course_id: req.course_id,
          groupe: user?.role === 'manager' ? 'Validation Manager' : 'Validation Directe',
          date_debut: today,
          date_fin: in30Days,
        });
        const finalManagerStatus =
          req.manager_status === 'pending' ? 'approved' : req.manager_status || 'approved';
        await updateEnrollmentRequestResilient(
          req.id,
          {
            status: 'approved',
            manager_status: finalManagerStatus,
            trainer_status: 'approved',
          },
          {
            manager_status: finalManagerStatus,
            trainer_status: 'approved',
          }
        );
        await dispatchEnrollmentNotification({
          requestId: req.id,
          course: courseObj,
          learner: learnerProf,
          manager: managerProf,
          allProfiles: profiles,
          stage: 'approved',
          reason: req.reason || undefined,
        });
      }
    } else {
      const nextManagerStatus =
        user?.role === 'manager' ? 'rejected' : req.manager_status || 'pending';
      const nextTrainerStatus =
        user?.role !== 'manager' ? 'rejected' : req.trainer_status || 'pending';
      await updateEnrollmentRequestResilient(
        req.id,
        {
          status: 'rejected',
          manager_status: nextManagerStatus,
          trainer_status: nextTrainerStatus,
        },
        {
          manager_status: nextManagerStatus,
          trainer_status: nextTrainerStatus,
        }
      );
      await dispatchEnrollmentNotification({
        requestId: req.id,
        course: courseObj,
        learner: learnerProf,
        manager: managerProf,
        allProfiles: profiles,
        stage: 'rejected',
        reason: req.reason || undefined,
      });
    }
    await refreshNotifications();
    await loadAllData(user);
  };

  const handleDeleteCourse = async (courseId: number) => {
    await supabaseClient.from('courses').delete().eq('id', courseId);
    invalidateCourseContentCache(courseId);
    setCourses((prev) => prev.filter((c) => c.id !== courseId));
  };

  const handleImportUsersCsv = async (
    rows: Array<Record<string, string>>
  ): Promise<{ count: number; error?: string }> => {
    let importedCount = 0;
    const knownByUsername = new Map<string, string>();
    profiles.forEach((p) => {
      if (p.username && p.id) knownByUsername.set(p.username.toLowerCase(), p.id);
    });

    for (const row of rows) {
      const normalizedType = normalizeUserCategory({
        user_type: (row.user_type || row.type || 'interne') as 'interne' | 'externe',
        company_name: row.company_name || row.societe || row.entreprise || null,
      });
      const rawRole = (row.role || 'apprenant').trim().toLowerCase();
      const safeRole =
        rawRole === 'admin' || rawRole === 'formateur' || rawRole === 'manager'
          ? rawRole
          : 'apprenant';
      const mgrUsername = (row.manager_username || row.manager || '').trim() || null;
      const mgrId = mgrUsername
        ? knownByUsername.get(mgrUsername.toLowerCase()) || null
        : null;

      const payload: Record<string, unknown> = {
        full_name: (row.full_name || '').trim(),
        username: (row.username || '').trim(),
        email: (row.email || '').trim() || null,
        matricule: (row.matricule || '').trim() || null,
        bu: (row.bu || '').trim() || null,
        fonction: (row.fonction || '').trim() || null,
        role: safeRole,
        manager_id: mgrId,
        manager_username: mgrUsername,
        user_type: normalizedType,
        company_name:
          normalizedType === 'externe'
            ? (row.company_name || row.societe || row.entreprise || '').trim() || null
            : null,
        access_start_date:
          normalizedType === 'externe'
            ? (row.access_start_date || row.date_ouverture || '').trim() || null
            : null,
        access_end_date:
          normalizedType === 'externe'
            ? (row.access_end_date || row.date_cloture || '').trim() || null
            : null,
        extension_days:
          normalizedType === 'externe' && row.extension_days
            ? Math.max(0, Number(row.extension_days) || 0)
            : 0,
        extension_until:
          normalizedType === 'externe'
            ? (row.extension_until || '').trim() || null
            : null,
        extension_reason:
          normalizedType === 'externe'
            ? (row.extension_reason || '').trim() || null
            : null,
      };
      if (row.password && row.password.trim()) {
        payload.password = row.password.trim();
        saveLocalCredentialBackup(
          [(row.username || '').trim(), (row.email || '').trim()],
          row.password.trim()
        );
      }
      const rawFirstLogin = (
        row.first_login_change ||
        row.first_login_password_mode ||
        ''
      )
        .trim()
        .toLowerCase();
      if (rawFirstLogin === 'obligatoire' || rawFirstLogin === 'required') {
        payload.first_login_password_mode = 'required';
      } else if (rawFirstLogin === 'non' || rawFirstLogin === 'none' || rawFirstLogin === 'false') {
        payload.first_login_password_mode = 'none';
      } else if (
        rawFirstLogin === 'oui' ||
        rawFirstLogin === 'optional' ||
        rawFirstLogin === 'true' ||
        (row.password && row.password.trim())
      ) {
        payload.first_login_password_mode = 'optional';
      }
      const { data: savedRow, error } = await saveUserProfileResilient(payload);
      if (error) {
        return { count: importedCount, error };
      }
      if (savedRow?.username && savedRow?.id) {
        knownByUsername.set(savedRow.username.toLowerCase(), savedRow.id);
      }
      importedCount++;
    }
    await loadAllData(user);
    return { count: importedCount };
  };

  const handleDeleteProfile = async (id: string) => {
    await supabaseClient.from('progress').delete().eq('user_id', id);
    await supabaseClient.from('enrollments').delete().eq('user_id', id);
    await supabaseClient.from('profiles').delete().eq('id', id);
    await loadAllData(user);
  };

  const handleDeleteAllProfiles = async () => {
    await supabaseClient.from('progress').delete().not('id', 'is', null);
    await supabaseClient.from('enrollments').delete().not('id', 'is', null);
    await supabaseClient
      .from('profiles')
      .delete()
      .neq('id', '00000000-0000-0000-0000-000000000000');
    await loadAllData(user);
  };

  const handleRequestEnrollment = async (
    courseId: number,
    reason: string
  ): Promise<{
    error?: string;
    mailtoHref?: string;
    channels?: string[];
    managerName?: string | null;
  }> => {
    if (!user) return { error: 'Non connecté.' };
    const { profile: profileData, error: profileErr } = await ensureUserProfile(user);

    if (!profileData) {
      return {
        error: profileErr || 'Profil introuvable dans la base Supabase.',
      };
    }

    const hydratedLearner: Partial<Profile> =
      profiles.find((p) => p.id === profileData.id || p.username === profileData.username) ||
      (profileData as Partial<Profile>);

    const courseObj: Course = courses.find((c) => c.id === courseId) || {
      id: courseId,
      title: `Formation #${courseId}`,
      description: '',
      theme: 'Général',
      niveau: 1,
      duree: '30 min',
      color: '#00afa9',
      type: 'information',
      visibility_mode: 'auto_enrollment_with_validation',
      modules: [],
    };

    const managerProf =
      profiles.find(
        (p) =>
          (hydratedLearner.manager_id && p.id === hydratedLearner.manager_id) ||
          (hydratedLearner.manager_username &&
            p.username === hydratedLearner.manager_username)
      ) || null;

    const settings = normalizeCourseNotificationSettings(courseObj.notification_settings);
    const needsManagerStep = Boolean(managerProf && settings.requireManagerValidation);
    const channelsLabel = [
      settings.notifyInApp ? 'Plateforme' : '',
      settings.notifyByEmail ? 'E-mail' : '',
      settings.notifyByWebhook && settings.webhookUrl ? 'Webhook' : '',
    ]
      .filter(Boolean)
      .join(' + ');

    const { id: insertedId, error } = await saveEnrollmentRequestResilient(
      {
        user_id: profileData.id,
        course_id: courseId,
        reason,
        status: 'pending',
        manager_id: managerProf?.id || hydratedLearner.manager_id || null,
        manager_username:
          managerProf?.username || hydratedLearner.manager_username || null,
        manager_status: needsManagerStep ? 'pending' : 'skipped',
        trainer_status: 'pending',
        notification_channel: channelsLabel || 'Plateforme',
      },
      {
        manager_id: managerProf?.id || hydratedLearner.manager_id || null,
        manager_username:
          managerProf?.username || hydratedLearner.manager_username || null,
        manager_name: managerProf
          ? managerProf.full_name || managerProf.username
          : hydratedLearner.manager_username
          ? `@${hydratedLearner.manager_username}`
          : null,
        manager_status: needsManagerStep ? 'pending' : 'skipped',
        trainer_status: 'pending',
        notification_channel: channelsLabel || 'Plateforme',
      }
    );

    if (error) return { error };

    const notifRes = await dispatchEnrollmentNotification({
      requestId: insertedId,
      course: courseObj,
      learner: hydratedLearner,
      manager: managerProf,
      allProfiles: profiles,
      stage: needsManagerStep ? 'manager_review' : 'trainer_review',
      reason,
    });

    await loadAllData(user);
    return {
      mailtoHref: notifRes.mailtoHref,
      channels: notifRes.channels,
      managerName: managerProf
        ? managerProf.full_name || managerProf.username
        : hydratedLearner.manager_username
        ? `@${hydratedLearner.manager_username}`
        : null,
    };
  };

  if (!user) {
    return (
      <LoginView
        onLogin={handleLogin}
        seasonalTheme={globalTheme}
        reducedMotion={reducedMotion}
      />
    );
  }

  if (playingCourse) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen flex items-center justify-center bg-[#f6f9fa] text-sm text-[#4b626d]">
            Chargement du lecteur de cours...
          </div>
        }
      >
        <CoursePlayerView
          course={playingCourse.course}
          user={user}
          previewOnly={playingCourse.previewOnly}
          existingProgress={
            learnerProgress.find((p) => p.course_id === playingCourse.course.id) ||
            progressList.find((p) => p.course_id === playingCourse.course.id) ||
            null
          }
          reassignmentRecord={findMatchingReassignmentRecord(
            reassignments,
            playingCourse.course.id,
            [activeProfileMatch?.id, user.username]
          )}
          allProfiles={profiles}
          onBack={() => setPlayingCourse(null)}
          onCompleted={async () => {
            await loadAllData(user);
          }}
        />
      </Suspense>
    );
  }

  const str = APP_STRINGS[lang];
  const isManagerRole = user.role === 'manager';
  const canChangeTheme = user.role === 'admin' && workspaceMode === 'admin';
  const canManage =
    user.role === 'admin' || user.role === 'formateur' || isManagerRole;

  const pendingReassignments = useMemo(
    () => reassignments.filter((r) => r.status === 'reassignment_required'),
    [reassignments]
  );

  const sidebarAlertsCount = useMemo(() => {
    if (!canManage) return 0;
    const scopedProf = isManagerRole
      ? profiles.filter((p) =>
          isLearnerAssignedToManager(p, activeProfileMatch, user.username)
        )
      : profiles;
    const deadlineCount = collectDeadlineAndExpiryAlerts({
      profiles: scopedProf,
      courses,
      groups,
      progressList,
    }).length;
    const scopedIdSet = new Set(
      scopedProf.flatMap((p) => [p.id, p.username].filter((v): v is string => Boolean(v)))
    );
    const reassignCount = isManagerRole
      ? pendingReassignments.filter(
          (r) =>
            scopedIdSet.has(r.userId) || (r.username && scopedIdSet.has(r.username))
        ).length
      : pendingReassignments.length;
    return deadlineCount + reassignCount;
  }, [
    canManage,
    isManagerRole,
    profiles,
    activeProfileMatch,
    user.username,
    courses,
    groups,
    progressList,
    pendingReassignments,
  ]);

  const pendingNotifCount =
    pendingRequests.length + (!isManagerRole ? pendingReassignments.length : 0);

  const adminNav: NavItem[] = isManagerRole
    ? [
        { id: 'global', label: str.overview },
        { id: 'alertes', label: 'Alertes', badgeCount: sidebarAlertsCount },
        { id: 'utilisateurs', label: 'Mes apprenants' },
        { id: 'resultats', label: str.results },
        { id: 'extractions', label: str.extractions },
      ]
    : [
        { id: 'global', label: str.overview },
        { id: 'alertes', label: 'Alertes', badgeCount: sidebarAlertsCount },
        { id: 'cours', label: str.courses },
        { id: 'utilisateurs', label: str.users },
        { id: 'resultats', label: str.results },
        { id: 'extractions', label: str.extractions },
      ];
  const effectiveAdminTab: AdminTab =
    isManagerRole && adminTab === 'cours' ? 'global' : adminTab;
  const learnerNav: NavItem[] = [
    { id: 'dashboard', label: str.dashboard },
    { id: 'catalogue', label: str.catalog },
    { id: 'mes-formations', label: str.myCourses },
  ];

  const handleSwitchWorkspace = (target?: 'admin' | 'learner') => {
    setWorkspaceMode((prev) => target ?? (prev === 'admin' ? 'learner' : 'admin'));
  };

  return (
    <div className="min-h-screen flex bg-[#f6f9fa] dark:bg-[#0c161b] relative">
      <ThemeOverlay theme={effectiveTheme} reducedMotion={reducedMotion} />

      <SidebarNav
        user={user}
        navItems={workspaceMode === 'admin' ? adminNav : learnerNav}
        activeNav={workspaceMode === 'admin' ? effectiveAdminTab : learnerTab}
        onSelectNav={(id) => {
          if (workspaceMode === 'admin') {
            setAdminTab(id as AdminTab);
            if (id === 'global') setGlobalSegment('overview');
          } else {
            setLearnerTab(id as LearnerTab);
          }
        }}
        globalSegment={globalSegment}
        onSelectGlobalSegment={(segment) => {
          setAdminTab('global');
          setGlobalSegment(segment);
        }}
        workspaceMode={workspaceMode}
        onSwitchWorkspace={
          canManage ? () => handleSwitchWorkspace() : undefined
        }
        pendingNotifCount={pendingNotifCount}
        onOpenNotifications={() => {
          setNotifOpen(true);
          void refreshNotifications();
        }}
        onLogout={handleLogout}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        lang={lang}
        hasDbError={Boolean(connectionError)}
        activeTheme={effectiveTheme}
        canChangeTheme={canChangeTheme}
        onOpenThemeModal={() => {
          if (canChangeTheme) {
            setThemeSyncNotice(null);
            setThemeModalOpen(true);
          }
        }}
        reducedMotion={reducedMotion}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar
          user={user}
          navItems={workspaceMode === 'admin' ? adminNav : learnerNav}
          activeNav={workspaceMode === 'admin' ? effectiveAdminTab : learnerTab}
          activeSubLabel={
            workspaceMode === 'admin' && effectiveAdminTab === 'global' && globalSegment !== 'overview'
              ? globalSegment === 'interne'
                ? 'Interne'
                : 'Externe'
              : undefined
          }
          workspaceMode={workspaceMode}
          onSwitchWorkspace={canManage ? handleSwitchWorkspace : undefined}
          pendingNotifCount={pendingNotifCount}
          onOpenNotifications={() => {
            setNotifOpen(true);
            void refreshNotifications();
          }}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onLogout={handleLogout}
          lang={lang}
          onToggleLang={() => setLang((l) => (l === 'fr' ? 'en' : 'fr'))}
          activeTheme={effectiveTheme}
          canChangeTheme={canChangeTheme}
          onOpenThemeModal={() => {
            if (canChangeTheme) {
              setThemeSyncNotice(null);
              setThemeModalOpen(true);
            }
          }}
          reducedMotion={reducedMotion}
          onOpenChangePassword={() => setChangePasswordOpen(true)}
        />

        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-8 py-7 space-y-6">
        {connectionError && (
          <div
            role="alert"
            className="bg-[#fdf2f1] border border-[#f0c9c5] rounded-xl p-4 sm:p-5 space-y-3 text-sm text-[#8d2419]"
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1 max-w-4xl">
                <p className="font-bold">Connexion à la base Supabase impossible</p>
                <p className="text-xs leading-relaxed">{connectionError}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {needsSqlPermissions && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(SUPABASE_PERMISSIONS_SQL);
                        setCopiedSql(true);
                        setTimeout(() => setCopiedSql(false), 2000);
                      } catch {
                        // ignore
                      }
                    }}
                    className="h-9 px-3.5 rounded-lg border border-[#e3b2ad] bg-white hover:bg-[#fff8f7] text-[#8d2419] text-xs font-bold whitespace-nowrap cursor-pointer"
                  >
                    {copiedSql ? 'Script SQL copié' : 'Copier le script SQL'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void loadAllData(user)}
                  className="h-9 px-4 rounded-lg bg-[#c0392b] hover:bg-[#992d22] text-white text-xs font-bold whitespace-nowrap cursor-pointer"
                >
                  Réessayer
                </button>
              </div>
            </div>
            {needsSqlPermissions && (
              <pre className="p-3 rounded-lg bg-[#1c2427] text-[#e7f2f3] text-[11px] font-mono-tabular overflow-x-auto leading-relaxed">
                <code>{SUPABASE_PERMISSIONS_SQL}</code>
              </pre>
            )}
          </div>
        )}

        {hydratingCourseId !== null && (
          <div className="bg-[#effaf8] dark:bg-[#163138] border border-[#cceae5] dark:border-[#25555a] rounded-xl px-4 py-2.5 text-xs font-semibold text-[#087c78] dark:text-[#4dd0c8]">
            Chargement du contenu complet de la formation...
          </div>
        )}

        {loadingData && courses.length === 0 ? (
          <div className="bg-white border border-[#dce7e9] rounded-xl p-10 text-center text-sm text-[#6f7d81]">
            Chargement des données de la plateforme...
          </div>
        ) : workspaceMode === 'admin' ? (
          <Suspense
            fallback={
              <div className="bg-white border border-[#dce7e9] rounded-xl p-10 text-center text-sm text-[#6f7d81]">
                Chargement de l&apos;espace de gestion...
              </div>
            }
          >
            <AdminDashboard
              activeTab={effectiveAdminTab}
              globalSegment={globalSegment}
              onChangeGlobalSegment={setGlobalSegment}
              userName={user.name}
              userRole={user.role}
              currentUserUsername={user.username}
              lang={lang}
              courses={courses}
              groups={groups}
              profiles={profiles}
              progressList={progressList}
              learningPaths={learningPaths}
              evaluations={evaluations}
              reassignments={reassignments}
              onReassignCourse={handleReassignCourse}
              onLearningPathsChanged={setLearningPaths}
              onNavigateTab={(tab) => setAdminTab(tab)}
              onAddCourse={() => {
                setEditingCourse(null);
                setCourseModalOpen(true);
              }}
              onEditCourse={(course) => {
                void openCourseForEdit(course);
              }}
              onPreviewCourse={(course) => {
                void openCourseForPlay(course, true);
              }}
              onAssignCourse={(course) => setAssignCourse(course)}
              onOpenSessions={(course) => setSessionCourse(course)}
              onDeleteCourse={handleDeleteCourse}
              onImportUsersCsv={handleImportUsersCsv}
              onDeleteProfile={handleDeleteProfile}
              onDeleteAllProfiles={handleDeleteAllProfiles}
              onRefreshData={() => loadAllData(user)}
            />
          </Suspense>
        ) : (
          <LearnerView
            activeTab={learnerTab}
            lang={lang}
            user={user}
            courses={courses}
            profiles={profiles}
            learningPaths={learningPaths}
            userEnrollments={userEnrollments}
            userPendingRequests={userPendingRequests}
            learnerProgress={learnerProgress}
            reassignments={reassignments}
            platformTimeSeconds={liveTimeStats.totalSeconds}
            todayTimeSeconds={liveTimeStats.todaySeconds}
            onNavigateTab={(tab) => setLearnerTab(tab)}
            onLaunchCourse={(course) => {
              void openCourseForPlay(course, false);
            }}
            onOpenChangePassword={() => setChangePasswordOpen(true)}
            onRequestEnrollment={handleRequestEnrollment}
          />
        )}
      </main>

      <footer className="border-t border-[#e5ecee] dark:border-[#243b46] bg-white/70 dark:bg-[#132229]/80 py-4 px-6 sm:px-8 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#71818a]">
        <span>Connecteo Learning LMS</span>
        <span>© 2026 Connecteo — {str.tagline}</span>
      </footer>
      </div>

      {courseModalOpen && (
        <Suspense fallback={null}>
          <CourseModal
            open={courseModalOpen}
            editingCourse={editingCourse}
            existingCourses={courses}
            createdByName={user.name}
            onClose={() => {
              setCourseModalOpen(false);
              setEditingCourse(null);
            }}
            onSaved={async (savedCourse, action) => {
              await loadAllData(user);
              if (action === 'save_quit' || action === 'publish') {
                setCourseModalOpen(false);
                setEditingCourse(null);
              } else if (action === 'publish_assign') {
                setCourseModalOpen(false);
                setEditingCourse(null);
                if (savedCourse) setAssignCourse(savedCourse);
              }
            }}
          />
        </Suspense>
      )}

      <AffectationModal
        course={assignCourse}
        courses={courses}
        groups={groups}
        progressList={progressList}
        reassignments={reassignments}
        reassignedByName={user.name || user.username}
        onClose={() => setAssignCourse(null)}
        onAssigned={async () => {
          await loadAllData(user);
        }}
      />

      <SessionModal
        course={sessionCourse}
        groups={groups}
        profiles={profiles}
        progressList={progressList}
        reassignments={reassignments}
        onClose={() => setSessionCourse(null)}
        onUpdated={async () => {
          await loadAllData(user);
        }}
      />

      <NotificationPanel
        open={notifOpen}
        loading={notifLoading}
        requests={pendingRequests}
        reassignments={pendingReassignments}
        currentUserRole={user.role}
        profiles={profiles}
        onClose={() => setNotifOpen(false)}
        onAction={handleNotifAction}
        onReassignCourse={async (rec) => {
          await handleReassignCourse({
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
        }}
      />

      {canChangeTheme && (
        <ThemeSelectorModal
          open={themeModalOpen}
          userRole={user.role}
          workspaceMode={workspaceMode}
          globalTheme={globalTheme}
          adminPersonalTheme={adminPersonalTheme}
          reducedMotion={reducedMotion}
          needsSettingsSql={needsSettingsSql}
          syncNotice={themeSyncNotice}
          onSelectGlobalTheme={handleSelectGlobalTheme}
          onSelectAdminPersonalTheme={handleSelectAdminPersonalTheme}
          onToggleReducedMotion={handleToggleReducedMotion}
          onClose={() => setThemeModalOpen(false)}
        />
      )}

      <ChangePasswordModal
        open={changePasswordOpen}
        username={user.username}
        userName={user.name}
        firstLoginMode={firstLoginPromptMode}
        initialCurrentPassword={transientLoginSecret}
        onPasswordChanged={() => {
          setTransientLoginSecret(null);
          setFirstLoginPromptMode(null);
          setProfiles((prev) =>
            prev.map((prof) =>
              prof.username.toLowerCase() === user.username.toLowerCase()
                ? { ...prof, first_login_password_mode: 'none', has_password: true }
                : prof
            )
          );
        }}
        onDismissLater={() => {
          try {
            sessionStorage.setItem(
              `connecteo_first_login_snoozed_${user.username.trim().toLowerCase()}`,
              '1'
            );
          } catch {
            // ignore
          }
          setFirstLoginPromptMode(null);
          setChangePasswordOpen(false);
        }}
        onLogout={handleLogout}
        onClose={() => {
          setFirstLoginPromptMode(null);
          setChangePasswordOpen(false);
        }}
      />
    </div>
  );
}

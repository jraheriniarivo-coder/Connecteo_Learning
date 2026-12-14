import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  Clock,
  FileDown,
  Lock,
  RotateCcw,
  ShieldAlert,
  Star,
} from 'lucide-react';
import type {
  Course,
  CourseReassignmentRecord,
  Profile,
  ProgressRecord,
  UserSession,
} from '../types';
import {
  ensureUserProfile,
  markCourseReassignmentRequiredResilient,
  saveCourseEvaluationResilient,
  saveCourseProgressResilient,
} from '../lib/supabase';
import {
  downloadCourseCertificatePdf,
  downloadCourseCertificatePng,
} from '../lib/certificate';
import {
  formatDurationSeconds,
  getLocalPlatformTime,
} from '../lib/platformTimeTracker';
import { injectConnecteoCourseBridge } from '../lib/htmlCourseParser';
import {
  checkQuizRetryLock,
  getQuizAttemptState,
  normalizeQuizSettings,
  prepareQuizQuestions,
  recordLocalQuizAttempt,
} from '../lib/lmsEnhancements';
import { dispatchReassignmentRequiredNotification } from '../lib/managerWorkflow';

interface CoursePlayerViewProps {
  course: Course;
  user: UserSession;
  previewOnly?: boolean;
  existingProgress?: ProgressRecord | null;
  reassignmentRecord?: CourseReassignmentRecord | null;
  allProfiles?: Profile[];
  onBack: () => void;
  onCompleted: () => Promise<void>;
}

function toEmbedUrl(url?: string): string {
  if (!url) return '';
  const ytMatch = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]+)/i);
  if (ytMatch) return `https://www.youtube.com/embed/${ytMatch[1]}`;
  const vimeoMatch = url.match(/vimeo\.com\/(?:video\/)?(\d+)/i);
  if (vimeoMatch) return `https://player.vimeo.com/video/${vimeoMatch[1]}`;
  const dmMatch = url.match(/(?:dailymotion\.com\/video\/|dai\.ly\/)([a-zA-Z0-9]+)/i);
  if (dmMatch) return `https://www.dailymotion.com/embed/video/${dmMatch[1]}`;
  return url;
}

function isDirectVideoFile(url?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  return (
    trimmed.toLowerCase().startsWith('data:video/') ||
    /\.(?:mp4|m4v|webm|mov|ogv)(?:[?#]|$)/i.test(trimmed)
  );
}

function formatCooldownSeconds(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}m ${String(s).padStart(2, '0')}s` : `${s}s`;
}

export const CoursePlayerView: React.FC<CoursePlayerViewProps> = ({
  course,
  user,
  previewOnly = false,
  existingProgress = null,
  reassignmentRecord = null,
  allProfiles = [],
  onBack,
  onCompleted,
}) => {
  const [answers, setAnswers] = useState<Record<string, string | number | number[]>>({});
  const [quizResults, setQuizResults] = useState<
    Record<number, { score: number; total: number; percent: number; passed: boolean }>
  >({});
  const [saving, setSaving] = useState(false);
  const [completedScore, setCompletedScore] = useState<number | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [awaitingRetryConfirmation, setAwaitingRetryConfirmation] = useState(false);
  const [iframeResetNonce, setIframeResetNonce] = useState(0);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const openedAtRef = useRef<number>(Date.now());

  const [htmlActiveSeconds, setHtmlActiveSeconds] = useState<number>(
    existingProgress?.time_spent_seconds || 0
  );
  const [htmlProgressPct, setHtmlProgressPct] = useState<number>(
    existingProgress?.completed && existingProgress?.passed !== false ? 100 : 0
  );
  const [htmlQuizScores, setHtmlQuizScores] = useState<
    Array<{ id: string; label: string; percent: number }>
  >([]);

  const quizSettings = useMemo(
    () => normalizeQuizSettings(course.quiz_settings),
    [course.quiz_settings]
  );

  const [attemptState, setAttemptState] = useState(() =>
    getQuizAttemptState(user.username, course.id, existingProgress, reassignmentRecord)
  );
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Évaluation à chaud en fin de module
  const [showEvaluation, setShowEvaluation] = useState(false);
  const [ratingOverall, setRatingOverall] = useState(5);
  const [ratingClarity, setRatingClarity] = useState(5);
  const [ratingUtility, setRatingUtility] = useState(5);
  const [evalComment, setEvalComment] = useState('');
  const [evalSubmitting, setEvalSubmitting] = useState(false);
  const [evalSaved, setEvalSaved] = useState(false);

  useEffect(() => {
    openedAtRef.current = Date.now();
    setAttemptState(
      getQuizAttemptState(user.username, course.id, existingProgress, reassignmentRecord)
    );
    const alreadyValidated = Boolean(
      existingProgress?.completed && existingProgress?.passed !== false
    );
    setCompletedScore(alreadyValidated ? existingProgress?.score ?? 100 : null);
    setHtmlActiveSeconds(existingProgress?.time_spent_seconds || 0);
    setHtmlProgressPct(alreadyValidated ? 100 : 0);
    setAwaitingRetryConfirmation(false);
  }, [course.id, user.username, existingProgress, reassignmentRecord]);

  const retryLock = useMemo(
    () => checkQuizRetryLock(attemptState, quizSettings, nowMs),
    [attemptState, quizSettings, nowMs]
  );

  useEffect(() => {
    if (!retryLock.locked || retryLock.reason !== 'cooldown') return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [retryLock.locked, retryLock.reason]);

  const isHtmlCourse = Boolean(
    course.html_content && (!course.modules || course.modules.length === 0)
  );

  const bridgedHtmlContent = useMemo(() => {
    if (!course.html_content) return '';
    return injectConnecteoCourseBridge(course.html_content, {
      courseId: course.id,
      courseTitle: course.title,
      passingScore: quizSettings.passingScore,
    });
  }, [course.html_content, course.id, course.title, quizSettings.passingScore]);

  const htmlAvgScore = useMemo(() => {
    if (htmlQuizScores.length === 0) return null;
    const sum = htmlQuizScores.reduce((acc, q) => acc + Number(q.percent || 0), 0);
    return Math.round(sum / htmlQuizScores.length);
  }, [htmlQuizScores]);

  const quizModuleIndices = useMemo(
    () =>
      (course.modules || [])
        .map((m, idx) => (m.type === 'quiz' && (m.questions?.length || 0) > 0 ? idx : -1))
        .filter((idx) => idx >= 0),
    [course.modules]
  );
  const totalQuizModules = quizModuleIndices.length;
  const hasAnyQuiz = totalQuizModules > 0;

  const shuffledQuizMap = useMemo(() => {
    const map = new Map<number, ReturnType<typeof prepareQuizQuestions>>();
    (course.modules || []).forEach((mod, mIdx) => {
      if (mod.type === 'quiz' && mod.questions) {
        map.set(
          mIdx,
          prepareQuizQuestions(
            mod.questions,
            quizSettings,
            attemptState.attemptsUsed + 1 + mIdx
          )
        );
      }
    });
    return map;
  }, [course.modules, quizSettings, attemptState.attemptsUsed]);

  const persistCompletion = async (
    score = 100,
    isQuizAttempt = false,
    options?: {
      explicitTimeSeconds?: number;
      intermediateOnly?: boolean;
      quizCountLabel?: string;
    }
  ) => {
    const passed = !isQuizAttempt || score >= quizSettings.passingScore;
    const isFinalAttempt = !options?.intermediateOnly;

    if (previewOnly) {
      if (!isFinalAttempt) {
        setStatusMessage({
          type: 'success',
          text: `Aperçu : ${options?.quizCountLabel || 'Quiz intermédiaire'} validé · Moyenne provisoire : ${score}%. Complétez tous les quiz pour le verdict final.`,
        });
        return;
      }
      if (passed) {
        setCompletedScore(score);
        setStatusMessage({
          type: 'success',
          text: `Aperçu validé — Note finale : ${score}% · SUCCEED (seuil ${quizSettings.passingScore}%).`,
        });
      } else {
        setStatusMessage({
          type: 'warning',
          text: `Aperçu : note finale ${score}% — FAILED (inférieur au seuil requis de ${quizSettings.passingScore}%).`,
        });
      }
      return;
    }

    if (isQuizAttempt && isFinalAttempt && awaitingRetryConfirmation && !attemptState.passed) {
      return;
    }

    if (isQuizAttempt && isFinalAttempt && retryLock.locked && !attemptState.passed) {
      setStatusMessage({
        type: 'error',
        text:
          retryLock.reason === 'max_attempts'
            ? `Cours non validé (${attemptState.attemptsUsed}/${quizSettings.maxAttempts} tentatives échouées). Demandez à votre formateur de vous réaffecter ce cours.`
            : `Délai avant réessai actif : patientez ${formatCooldownSeconds(
                retryLock.cooldownRemainingSeconds
              )}.`,
      });
      return;
    }

    setSaving(true);
    setStatusMessage(null);
    const { profile: profileData, error: profileErr } = await ensureUserProfile(user);

    if (!profileData) {
      setSaving(false);
      setStatusMessage({
        type: 'error',
        text:
          profileErr ||
          'Profil utilisateur introuvable dans Supabase pour enregistrer la progression.',
      });
      return;
    }

    const updatedAttempt =
      isQuizAttempt && isFinalAttempt
        ? recordLocalQuizAttempt({
            username: user.username,
            courseId: course.id,
            score,
            passed,
          })
        : attemptState;
    if (isQuizAttempt && isFinalAttempt) {
      setAttemptState(updatedAttempt);
      setNowMs(Date.now());
    }

    const sessionElapsedSec = Math.max(
      1,
      Math.round((Date.now() - openedAtRef.current) / 1000)
    );
    const localCourseSec =
      getLocalPlatformTime([profileData.id, user.username]).byCourseSeconds[
        String(course.id)
      ] || 0;
    const totalCourseSeconds = Math.max(
      localCourseSec,
      sessionElapsedSec,
      options?.explicitTimeSeconds || 0,
      existingProgress?.time_spent_seconds || 0
    );

    const { error } = await saveCourseProgressResilient(
      profileData.id,
      course.id,
      score,
      totalCourseSeconds,
      {
        completed: isFinalAttempt && passed,
        passed: isFinalAttempt && passed,
        attemptsCount: updatedAttempt.attemptsUsed,
        lastAttemptAt: updatedAttempt.lastAttemptAt || new Date().toISOString(),
      }
    );

    setSaving(false);

    if (error) {
      setStatusMessage({
        type: 'error',
        text: `Erreur lors de l'enregistrement : ${error}`,
      });
      return;
    }

    if (!isFinalAttempt) {
      setStatusMessage({
        type: 'success',
        text: `${options?.quizCountLabel || 'Quiz intermédiaire'} enregistré · Moyenne provisoire : ${score}%. Poursuivez jusqu'au quiz final pour calculer la note finale.`,
      });
      return;
    }

    if (passed) {
      setAwaitingRetryConfirmation(false);
      setCompletedScore(score);
      setShowEvaluation(true);
      setStatusMessage({
        type: 'success',
        text: `Formation terminée — Note finale : ${score}% · RÉUSSI (SUCCEED, seuil ${quizSettings.passingScore}%). Votre attestation officielle incluant la note est prête.`,
      });
      await onCompleted();
    } else {
      const rem = Math.max(0, quizSettings.maxAttempts - updatedAttempt.attemptsUsed);
      if (rem > 0) {
        setAwaitingRetryConfirmation(true);
        const cooldownText =
          quizSettings.retryCooldownMinutes > 0
            ? ` Délai d’attente avant réessai : ${quizSettings.retryCooldownMinutes} min.`
            : '';
        setStatusMessage({
          type: 'warning',
          text: `Note finale : ${score}% — ÉCHOUÉ (FAILED, seuil requis ${quizSettings.passingScore}%). Tentative ${updatedAttempt.attemptsUsed}/${quizSettings.maxAttempts} : vous pouvez repasser le cours (${rem} essai restant).${cooldownText}`,
        });
      } else {
        setAwaitingRetryConfirmation(false);
        const matchedLearnerProfile = allProfiles.find(
          (p) =>
            p.id === profileData.id ||
            (p.username && p.username.toLowerCase() === user.username.toLowerCase())
        );
        const learnerBu = matchedLearnerProfile?.bu || null;
        await markCourseReassignmentRequiredResilient({
          userId: profileData.id,
          username: user.username,
          learnerName: user.name,
          learnerEmail: user.email || null,
          learnerBu,
          courseId: course.id,
          courseTitle: course.title,
          attemptsFailed: updatedAttempt.attemptsUsed,
          maxAttempts: quizSettings.maxAttempts,
          lastScore: score,
          passingScore: quizSettings.passingScore,
        });
        await dispatchReassignmentRequiredNotification({
          course,
          learner: {
            id: profileData.id,
            username: user.username,
            full_name: user.name,
            email: user.email || null,
            bu: learnerBu || undefined,
          },
          allProfiles,
          score,
          attemptsUsed: updatedAttempt.attemptsUsed,
          maxAttempts: quizSettings.maxAttempts,
          passingScore: quizSettings.passingScore,
        });
        setStatusMessage({
          type: 'error',
          text: `Cours non validé (${updatedAttempt.attemptsUsed}/${quizSettings.maxAttempts} tentatives échouées · Dernière note : ${score}% < ${quizSettings.passingScore}%). Demandez à votre formateur de vous réaffecter ce cours — une notification lui a été envoyée automatiquement.`,
        });
      }
      await onCompleted();
    }
  };

  const handleRetryCourse = () => {
    setAnswers({});
    setQuizResults({});
    setHtmlQuizScores([]);
    setStatusMessage(null);
    setAwaitingRetryConfirmation(false);
    setIframeResetNonce((n) => n + 1);
    openedAtRef.current = Date.now();
  };

  const persistCompletionRef = useRef(persistCompletion);
  persistCompletionRef.current = persistCompletion;

  useEffect(() => {
    if (!isHtmlCourse) return;
    const handleMessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data || typeof data !== 'object') return;

      if (typeof data.timeSpentSeconds === 'number' && data.timeSpentSeconds > 0) {
        setHtmlActiveSeconds((prev) => Math.max(prev, Math.round(data.timeSpentSeconds)));
      }
      if (typeof data.progressPercent === 'number') {
        setHtmlProgressPct((prev) => Math.max(prev, Math.min(100, Math.round(data.progressPercent))));
      }
      if (Array.isArray(data.quizScores) && data.quizScores.length > 0) {
        const normalized = data.quizScores
          .filter((q: unknown): q is { id?: string; label?: string; percent?: number; score?: number } => Boolean(q && typeof q === 'object'))
          .map((q: { id?: string; label?: string; percent?: number; score?: number }, idx: number) => ({
            id: String(q.id || `quiz_${idx + 1}`),
            label: String(q.label || `Quiz ${idx + 1}`),
            percent: Math.max(0, Math.min(100, Math.round(Number(q.percent ?? q.score ?? 0)))),
          }));
        if (normalized.length > 0) {
          setHtmlQuizScores(normalized);
        }
      }

      if (data.type === 'COURSE_QUIZ_RESULT') {
        const qId = String(data.quizId || `quiz_${Date.now()}`);
        const qLabel = String(data.label || qId);
        const qScore = Math.max(0, Math.min(100, Math.round(Number(data.score ?? 0))));
        setHtmlQuizScores((prev) => {
          const next = prev.filter((item) => item.id !== qId);
          next.push({ id: qId, label: qLabel, percent: qScore });
          return next;
        });
      }

      if (data.type === 'COURSE_PROGRESS') {
        if (typeof data.progress === 'number') {
          setHtmlProgressPct((prev) => Math.max(prev, Math.min(100, Math.round(data.progress))));
        }
      }

      if (data.type === 'COURSE_EVALUATION' && !previewOnly) {
        const rOverall = Number(data.rating_overall ?? data.ratingOverall ?? 5);
        const rClarity = Number(data.rating_clarity ?? data.ratingClarity ?? rOverall);
        const rUtility = Number(data.rating_utility ?? data.ratingUtility ?? rOverall);
        const commentText = typeof data.comment === 'string' ? data.comment.trim() : '';
        void (async () => {
          const { profile } = await ensureUserProfile(user);
          await saveCourseEvaluationResilient({
            course_id: course.id,
            user_id: profile?.id || user.username,
            username: user.username,
            learner_name: user.name,
            user_type: user.user_type || 'interne',
            company_name: user.company_name || null,
            rating_overall: Math.max(1, Math.min(5, Math.round(rOverall))),
            rating_clarity: Math.max(1, Math.min(5, Math.round(rClarity))),
            rating_utility: Math.max(1, Math.min(5, Math.round(rUtility))),
            comment: commentText,
            created_at: new Date().toISOString(),
          });
          setEvalSaved(true);
        })();
      }

      if (data.type === 'COURSE_COMPLETED') {
        const quizList: Array<{ percent?: number; score?: number }> = Array.isArray(data.quizScores)
          ? data.quizScores
          : [];
        const averagedFromList =
          quizList.length > 0
            ? Math.round(
                quizList.reduce(
                  (acc, q) => acc + Number(q.percent ?? q.score ?? 0),
                  0
                ) / quizList.length
              )
            : null;
        const incomingScore =
          averagedFromList !== null
            ? averagedFromList
            : typeof data.score === 'number'
            ? Math.round(data.score)
            : 100;
        const hasScore =
          averagedFromList !== null || typeof data.score === 'number';
        const explicitTimeSeconds =
          typeof data.timeSpentSeconds === 'number' && data.timeSpentSeconds > 0
            ? Math.round(data.timeSpentSeconds)
            : undefined;
        void persistCompletionRef.current(incomingScore, hasScore, {
          explicitTimeSeconds,
        });
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [isHtmlCourse, course.id, user, previewOnly]);

  const validateQuiz = async (mIdx: number) => {
    const questions = shuffledQuizMap.get(mIdx) || course.modules?.[mIdx]?.questions;
    if (!questions || questions.length === 0) return;

    let score = 0;
    const total = questions.length;

    questions.forEach((q, qIdx) => {
      const key = `${mIdx}-${qIdx}`;
      const val = answers[key];
      if (q.type === 'text') {
        if (
          typeof val === 'string' &&
          q.correct &&
          val.trim().toLowerCase() === String(q.correct).trim().toLowerCase()
        ) {
          score++;
        }
      } else if (q.type === 'qcm_single') {
        if (val !== undefined && Number(val) === Number(q.correct)) {
          score++;
        }
      } else if (q.type === 'qcm_multiple') {
        const selected = Array.isArray(val)
          ? [...val].map(Number).sort((a, b) => a - b)
          : [];
        const expected = Array.isArray(q.correct)
          ? [...q.correct].map(Number).sort((a, b) => a - b)
          : [];
        if (JSON.stringify(selected) === JSON.stringify(expected)) {
          score++;
        }
      }
    });

    const percent = total > 0 ? Math.round((score / total) * 100) : 100;
    const passed = percent >= quizSettings.passingScore;
    const nextResults = { ...quizResults, [mIdx]: { score, total, percent, passed } };
    setQuizResults(nextResults);

    const allQuizValues = Object.values(nextResults);
    const avgPercent =
      allQuizValues.length > 0
        ? Math.round(
            allQuizValues.reduce((acc, r) => acc + r.percent, 0) / allQuizValues.length
          )
        : percent;

    const allQuizzesDone =
      totalQuizModules <= 1 || allQuizValues.length >= totalQuizModules;

    await persistCompletion(avgPercent, true, {
      intermediateOnly: !allQuizzesDone,
      quizCountLabel: `Quiz ${allQuizValues.length}/${totalQuizModules}`,
    });
  };

  const getFinalScore = () => {
    if (isHtmlCourse) {
      if (htmlAvgScore !== null) return htmlAvgScore;
      return completedScore ?? 100;
    }
    const values = Object.values(quizResults);
    if (values.length === 0) return completedScore ?? 100;
    return Math.round(
      values.reduce((acc, r) => acc + r.percent, 0) / values.length
    );
  };

  const getEffectiveTimeSpentSeconds = () => {
    const sessionElapsedSec = Math.max(
      1,
      Math.round((Date.now() - openedAtRef.current) / 1000)
    );
    return Math.max(
      existingProgress?.time_spent_seconds || 0,
      htmlActiveSeconds,
      sessionElapsedSec
    );
  };

  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    try {
      await downloadCourseCertificatePdf({
        learnerName: user.name,
        courseTitle: course.title,
        theme: course.theme,
        courseId: course.id,
        score: completedScore ?? getFinalScore(),
        passingScore: quizSettings.passingScore,
        timeSpentSeconds: getEffectiveTimeSpentSeconds(),
        completedAt: existingProgress?.completed_at || new Date().toISOString(),
        duree: course.duree,
        companyName: user.user_type === 'externe' ? user.company_name : null,
      });
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleSubmitEvaluation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (previewOnly) {
      setEvalSaved(true);
      return;
    }
    setEvalSubmitting(true);
    const { profile } = await ensureUserProfile(user);
    await saveCourseEvaluationResilient({
      course_id: course.id,
      user_id: profile?.id || user.username,
      username: user.username,
      learner_name: user.name,
      user_type: user.user_type || 'interne',
      company_name: user.company_name || null,
      rating_overall: ratingOverall,
      rating_clarity: ratingClarity,
      rating_utility: ratingUtility,
      comment: evalComment.trim(),
      created_at: new Date().toISOString(),
    });
    setEvalSubmitting(false);
    setEvalSaved(true);
  };

  const resolvedCompletionScore =
    completedScore ??
    (existingProgress?.completed && existingProgress?.passed !== false
      ? existingProgress.score ?? 100
      : null);
  const canGenerateCertificate = resolvedCompletionScore !== null;
  const isBlockedMaxAttempts =
    !previewOnly &&
    retryLock.locked &&
    retryLock.reason === 'max_attempts' &&
    !attemptState.passed;

  return (
    <div className="min-h-screen flex flex-col bg-[#f4f7f8]">
      <header className="h-14 bg-white border-b border-[#e2ecee] px-4 sm:px-8 flex items-center justify-between gap-3 sticky top-0 z-30">
        <button
          type="button"
          onClick={onBack}
          className="text-sm font-bold text-[#096475] hover:text-[#00afa9] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Retour à la plateforme</span>
        </button>

        <div className="text-sm font-bold text-[#243238] truncate">
          {course.title}
          {previewOnly ? ' · Mode aperçu' : ''}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {reassignmentRecord?.status === 'reassigned' && !canGenerateCertificate && (
            <span className="hidden md:inline-flex items-center px-2.5 py-1 rounded-md bg-[#eef4ff] text-[#3f5fb3] text-[11px] font-bold">
              Réaffectation #{reassignmentRecord.reassignmentCount}
            </span>
          )}
          {canGenerateCertificate && (
            <button
              type="button"
              disabled={downloadingPdf}
              onClick={() => void handleDownloadPdf()}
              className="h-9 px-3 rounded-lg border border-[#096475] bg-[#eef8f7] hover:bg-[#096475] hover:text-white text-[#096475] text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              <Award className="w-3.5 h-3.5" />
              <span>
                {downloadingPdf
                  ? 'PDF...'
                  : `Attestation (${Math.round(resolvedCompletionScore)}%)`}
              </span>
            </button>
          )}
          {awaitingRetryConfirmation && !isBlockedMaxAttempts ? (
            <button
              type="button"
              onClick={handleRetryCourse}
              className="h-9 px-3.5 rounded-lg bg-[#d97706] hover:bg-[#b45309] text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>
                Repasser le cours ({Math.min(quizSettings.maxAttempts, attemptState.attemptsUsed + 1)}/{quizSettings.maxAttempts})
              </span>
            </button>
          ) : (
            <button
              type="button"
              disabled={
                saving ||
                isBlockedMaxAttempts ||
                (hasAnyQuiz &&
                  !completedScore &&
                  Object.keys(quizResults).length < totalQuizModules)
              }
              title={
                isBlockedMaxAttempts
                  ? 'Cours non validé après 2 tentatives — réaffectation formateur requise'
                  : hasAnyQuiz &&
                    !completedScore &&
                    Object.keys(quizResults).length < totalQuizModules
                  ? `Validez d’abord tous les quiz (${Object.keys(quizResults).length}/${totalQuizModules})`
                  : 'Terminer la formation'
              }
              onClick={() =>
                persistCompletion(getFinalScore(), hasAnyQuiz || (isHtmlCourse && htmlAvgScore !== null), {
                  explicitTimeSeconds: isHtmlCourse ? htmlActiveSeconds : undefined,
                })
              }
              className="h-9 px-3.5 rounded-lg bg-[#00afa9] hover:bg-[#096475] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{saving ? 'Enregistrement...' : 'Terminer le cours'}</span>
            </button>
          )}
        </div>
      </header>

      {isHtmlCourse && (
        <div className="bg-[#f7fbfb] border-b border-[#e2ecee] px-4 sm:px-8 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#4b626d]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-semibold text-[#096475]">
              Suivi automatique Connecteo actif
            </span>
            <span className="tabular-nums">
              Temps suivi : <strong>{formatDurationSeconds(htmlActiveSeconds)}</strong>
            </span>
            {htmlProgressPct > 0 && (
              <span className="tabular-nums">
                Avancement : <strong>{htmlProgressPct}%</strong>
              </span>
            )}
            {htmlQuizScores.length > 0 && (
              <span className="tabular-nums">
                Quiz détectés ({htmlQuizScores.length}) · Moyenne :{' '}
                <strong className={htmlAvgScore !== null && htmlAvgScore >= quizSettings.passingScore ? 'text-[#047857]' : 'text-[#b45309]'}>
                  {htmlAvgScore}%
                </strong>
              </span>
            )}
          </div>
          <span className="text-[#64767e]">
            Statut :{' '}
            <strong className={canGenerateCertificate ? 'text-[#047857]' : 'text-[#096475]'}>
              {canGenerateCertificate
                ? `Terminé · Note ${Math.round(resolvedCompletionScore)}%`
                : 'En cours'}
            </strong>
          </span>
        </div>
      )}

      {statusMessage && (
        <div
          className={`px-6 py-3 text-sm font-semibold border-b flex flex-wrap items-center justify-between gap-3 ${
            statusMessage.type === 'success'
              ? 'bg-[#edf8f7] border-[#bce5e2] text-[#096475]'
              : statusMessage.type === 'warning'
              ? 'bg-[#fff8eb] border-[#f5d598] text-[#8a5300]'
              : 'bg-[#fdf2f2] border-[#f5c6cb] text-[#c0392b]'
          }`}
        >
          <span>{statusMessage.text}</span>
          {statusMessage.type === 'warning' && awaitingRetryConfirmation && !isBlockedMaxAttempts && (
            <button
              type="button"
              onClick={handleRetryCourse}
              className="h-8 px-3.5 rounded-lg bg-[#d97706] hover:bg-[#b45309] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>
                Repasser le cours (Tentative {Math.min(quizSettings.maxAttempts, attemptState.attemptsUsed + 1)}/{quizSettings.maxAttempts})
              </span>
            </button>
          )}
          {statusMessage.type === 'success' && canGenerateCertificate && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={downloadingPdf}
                onClick={() => void handleDownloadPdf()}
                className="h-8 px-3 rounded-lg bg-[#096475] hover:bg-[#064a57] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>
                  {downloadingPdf
                    ? 'Génération PDF...'
                    : `Certificat PDF (${Math.round(resolvedCompletionScore)}%)`}
                </span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadCourseCertificatePng({
                    learnerName: user.name,
                    courseTitle: course.title,
                    theme: course.theme,
                    score: resolvedCompletionScore,
                    passingScore: quizSettings.passingScore,
                    timeSpentSeconds: getEffectiveTimeSpentSeconds(),
                  })
                }
                className="h-8 px-3 rounded-lg border border-[#096475] bg-white hover:bg-[#f2f9f9] text-[#096475] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Award className="w-3.5 h-3.5" />
                <span>PNG</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Évaluation à chaud en fin de module */}
      {showEvaluation && (
        <div className="bg-white border-b border-[#dce7e9] px-4 sm:px-8 py-5">
          <div className="max-w-3xl mx-auto">
            {evalSaved ? (
              <div className="p-4 rounded-xl bg-[#e8f8f6] border border-[#bfe6e1] flex items-center justify-between gap-3 text-xs font-bold text-[#087c78]">
                <span>Merci pour votre évaluation à chaud ! Votre retour aide nos formateurs à améliorer les contenus.</span>
                <button
                  type="button"
                  onClick={() => setShowEvaluation(false)}
                  className="underline cursor-pointer"
                >
                  Fermer
                </button>
              </div>
            ) : (
              <form
                onSubmit={handleSubmitEvaluation}
                className="rounded-xl border border-[#dce7e9] bg-[#f8fbfb] p-4 sm:p-5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[#096475]">
                      Évaluation à chaud — Votre avis sur cette formation
                    </h3>
                    <p className="text-xs text-[#64767e]">
                      Partagez votre satisfaction (notes de 1 à 5 étoiles) et vos remarques éventuelles.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowEvaluation(false)}
                    className="text-xs text-[#71818a] hover:text-[#172b36] cursor-pointer"
                  >
                    Plus tard
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {[
                    { label: 'Satisfaction globale', val: ratingOverall, set: setRatingOverall },
                    { label: 'Clarté du contenu', val: ratingClarity, set: setRatingClarity },
                    { label: 'Utilité pratique', val: ratingUtility, set: setRatingUtility },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="bg-white border border-[#e5ecee] rounded-lg p-3 space-y-1.5"
                    >
                      <span className="block text-[11px] font-bold text-[#243238]">
                        {item.label}
                      </span>
                      <div className="flex items-center gap-1">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            key={star}
                            type="button"
                            onClick={() => item.set(star)}
                            aria-label={`${item.label}: ${star} sur 5`}
                            className="p-0.5 cursor-pointer"
                          >
                            <Star
                              className={`w-4 h-4 ${
                                star <= item.val
                                  ? 'fill-[#ffa900] text-[#ffa900]'
                                  : 'text-[#cfd9dc]'
                              }`}
                            />
                          </button>
                        ))}
                        <span className="text-xs font-bold text-[#096475] ml-1.5 tabular-nums">
                          {item.val}/5
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                <textarea
                  rows={2}
                  value={evalComment}
                  onChange={(e) => setEvalComment(e.target.value)}
                  placeholder="Points forts, suggestions d'amélioration, besoins complémentaires..."
                  className="w-full p-2.5 rounded-lg border border-[#dce7e9] bg-white text-xs focus:outline-none focus:border-[#00afa9]"
                />

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={evalSubmitting}
                    className="h-9 px-4 rounded-lg bg-[#00afa9] hover:bg-[#096475] text-white text-xs font-bold cursor-pointer"
                  >
                    {evalSubmitting ? 'Envoi...' : 'Envoyer mon évaluation'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {isHtmlCourse ? (
        isBlockedMaxAttempts ? (
          <main className="max-w-2xl w-full mx-auto px-4 sm:px-6 py-12">
            <div className="bg-white border border-[#f2c6c8] rounded-2xl p-6 sm:p-8 space-y-4 shadow-sm">
              <div className="flex items-start gap-3">
                <span className="w-11 h-11 rounded-xl bg-[#fdecec] text-[#b81d24] flex items-center justify-center shrink-0">
                  <Lock className="w-5 h-5" />
                </span>
                <div className="space-y-1">
                  <p className="text-xs font-extrabold uppercase tracking-wider text-[#b81d24]">
                    Cours non validé · {attemptState.attemptsUsed}/{quizSettings.maxAttempts} tentatives échouées
                  </p>
                  <h2 className="text-lg font-extrabold text-[#172b36]">
                    Demandez à votre formateur de réaffecter ce cours
                  </h2>
                </div>
              </div>
              <p className="text-sm text-[#46575c] leading-relaxed">
                Vous n&apos;avez pas atteint la note minimale requise ({quizSettings.passingScore}%) lors de vos {quizSettings.maxAttempts} tentatives
                {typeof attemptState.bestScore === 'number' ? ` (meilleur score obtenu : ${attemptState.bestScore}%)` : ''}.
                Une notification a été envoyée automatiquement à votre formateur afin qu&apos;il puisse réaffecter ce module.
              </p>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={onBack}
                  className="h-10 px-4 rounded-lg bg-[#096475] hover:bg-[#064a57] text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Retour à mon espace</span>
                </button>
              </div>
            </div>
          </main>
        ) : (
          <iframe
            key={`${course.id}-${iframeResetNonce}`}
            title={course.title}
            srcDoc={bridgedHtmlContent}
            allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
            allowFullScreen
            className="w-full flex-1 border-0 bg-white min-h-[calc(100vh-5.5rem)]"
          />
        )
      ) : (
        <main className="max-w-4xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
          <div
            className="rounded-2xl p-8 text-white"
            style={{
              background: `linear-gradient(135deg, ${course.color || '#00afa9'}, #096475)`,
            }}
          >
            <p className="text-xs font-semibold opacity-90">
              {course.theme} · Niveau {course.niveau} · {course.duree}
            </p>
            <h1 className="text-2xl sm:text-3xl font-black mt-2">{course.title}</h1>
            <p className="text-sm opacity-95 mt-2 max-w-2xl">{course.description}</p>
          </div>

          {!course.modules || course.modules.length === 0 ? (
            <div className="bg-white border border-[#dce7e9] rounded-xl p-6 text-sm text-[#5d6c71]">
              Ce cours ne contient pas encore de modules pédagogiques.
            </div>
          ) : (
            course.modules.map((mod, mIdx) => {
              const renderedQuestions = shuffledQuizMap.get(mIdx) || mod.questions || [];
              return (
                <div
                  key={mIdx}
                  className="bg-white border border-[#dce7e9] rounded-xl p-6 space-y-4"
                >
                  {mod.type === 'section' && (
                    <>
                      <h2 className="text-lg font-bold text-[#096475]">
                        {mod.title || `Section ${mIdx + 1}`}
                      </h2>
                      <p className="text-sm text-[#3c4d52] whitespace-pre-line leading-relaxed">
                        {mod.content || 'Aucun contenu.'}
                      </p>
                    </>
                  )}

                  {mod.type === 'video' && (
                    <>
                      <h2 className="text-lg font-bold text-[#096475]">Ressource vidéo</h2>
                      {mod.url ? (
                        isDirectVideoFile(mod.url) ? (
                          <video
                            controls
                            playsInline
                            preload="metadata"
                            src={mod.url}
                            className="w-full aspect-video rounded-lg bg-[#0d1c24] border border-[#e2ecee]"
                          />
                        ) : toEmbedUrl(mod.url).includes('embed') ||
                          toEmbedUrl(mod.url).includes('player.vimeo') ? (
                          <div className="aspect-video w-full overflow-hidden rounded-lg border border-[#e2ecee]">
                            <iframe
                              title={`Vidéo ${mIdx + 1}`}
                              src={toEmbedUrl(mod.url)}
                              allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
                              allowFullScreen
                              className="w-full h-full border-0"
                            />
                          </div>
                        ) : (
                          <a
                            href={mod.url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-sm font-semibold text-[#00afa9] underline"
                          >
                            Ouvrir la vidéo : {mod.url}
                          </a>
                        )
                      ) : (
                        <p className="text-sm text-[#6f7d81]">Aucune URL vidéo fournie.</p>
                      )}
                    </>
                  )}

                  {mod.type === 'quiz' && (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#edf3f4] pb-3">
                        <h2 className="text-lg font-bold text-[#096475]">
                          Quiz d&apos;évaluation
                        </h2>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                          <span className="px-2 py-1 rounded bg-[#eef7f6] text-[#096475]">
                            Seuil requis : {quizSettings.passingScore}%
                          </span>
                          <span className="px-2 py-1 rounded bg-[#f4f7f8] text-[#4b626d]">
                            {quizSettings.maxAttempts > 0
                              ? `Essais : ${attemptState.attemptsUsed}/${quizSettings.maxAttempts}`
                              : `Essais : illimités (${attemptState.attemptsUsed} effectué${
                                  attemptState.attemptsUsed > 1 ? 's' : ''
                                })`}
                          </span>
                          {(quizSettings.shuffleQuestions || quizSettings.shuffleOptions) && (
                            <span className="px-2 py-1 rounded bg-[#f0effc] text-[#5c429e]">
                              Tirage aléatoire actif
                            </span>
                          )}
                        </div>
                      </div>

                      {retryLock.locked && !attemptState.passed ? (
                        <div className="p-4 rounded-xl bg-[#fdf2f2] border border-[#f5c6cb] text-xs font-semibold text-[#b81d24] flex items-center gap-2.5">
                          {retryLock.reason === 'max_attempts' ? (
                            <>
                              <Lock className="w-4 h-4 shrink-0" />
                              <span>
                                Cours non validé ({attemptState.attemptsUsed}/{quizSettings.maxAttempts} tentatives échouées). Demandez à votre formateur de vous réaffecter ce cours — une notification lui a déjà été envoyée.
                              </span>
                            </>
                          ) : (
                            <>
                              <Clock className="w-4 h-4 shrink-0" />
                              <span>
                                Délai avant réessai en cours. Vous pourrez retenter le quiz dans{' '}
                                <strong className="tabular-nums">
                                  {formatCooldownSeconds(retryLock.cooldownRemainingSeconds)}
                                </strong>
                                .
                              </span>
                            </>
                          )}
                        </div>
                      ) : (
                        <>
                          {renderedQuestions.map((q, qIdx) => {
                            const key = `${mIdx}-${qIdx}`;
                            return (
                              <div
                                key={qIdx}
                                className="space-y-2 pb-3 border-b border-[#edf3f4] last:border-0"
                              >
                                <p className="text-sm font-bold text-[#243238]">
                                  {qIdx + 1}. {q.question}
                                </p>
                                {q.type === 'text' ? (
                                  <input
                                    type="text"
                                    value={String(answers[key] || '')}
                                    onChange={(e) =>
                                      setAnswers((prev) => ({
                                        ...prev,
                                        [key]: e.target.value,
                                      }))
                                    }
                                    placeholder="Votre réponse"
                                    className="w-full h-10 px-3 rounded-lg border border-[#dce7e9] text-sm"
                                  />
                                ) : (
                                  <div className="space-y-1.5">
                                    {q.options.map((opt, optIdx) => {
                                      const checked =
                                        q.type === 'qcm_single'
                                          ? Number(answers[key]) === optIdx
                                          : Array.isArray(answers[key]) &&
                                            (answers[key] as number[]).includes(optIdx);
                                      return (
                                        <label
                                          key={optIdx}
                                          className="flex items-center gap-2.5 p-2.5 rounded-lg border border-[#e4ecee] bg-[#f8fbfb] hover:border-[#00afa9] text-sm cursor-pointer"
                                        >
                                          <input
                                            type={q.type === 'qcm_single' ? 'radio' : 'checkbox'}
                                            name={`quiz-${key}`}
                                            checked={checked}
                                            onChange={() => {
                                              if (q.type === 'qcm_single') {
                                                setAnswers((prev) => ({
                                                  ...prev,
                                                  [key]: optIdx,
                                                }));
                                              } else {
                                                const prevArr = Array.isArray(answers[key])
                                                  ? (answers[key] as number[])
                                                  : [];
                                                const nextArr = prevArr.includes(optIdx)
                                                  ? prevArr.filter((x) => x !== optIdx)
                                                  : [...prevArr, optIdx];
                                                setAnswers((prev) => ({
                                                  ...prev,
                                                  [key]: nextArr,
                                                }));
                                              }
                                            }}
                                            className="accent-[#00afa9]"
                                          />
                                          <span>{opt}</span>
                                        </label>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          })}

                          <div className="flex flex-wrap items-center gap-4">
                            {awaitingRetryConfirmation && !isBlockedMaxAttempts ? (
                              <button
                                type="button"
                                onClick={handleRetryCourse}
                                className="h-9 px-4 rounded-lg bg-[#d97706] hover:bg-[#b45309] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>Repasser le cours</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => validateQuiz(mIdx)}
                                className="h-9 px-4 rounded-lg bg-[#096475] hover:bg-[#064a57] text-white text-xs font-bold cursor-pointer"
                              >
                                Valider le quiz
                              </button>
                            )}
                            {quizResults[mIdx] && (
                              <span
                                className={`text-sm font-bold tabular-nums inline-flex items-center gap-1.5 ${
                                  quizResults[mIdx].passed
                                    ? 'text-[#087c78]'
                                    : 'text-[#b86b00]'
                                }`}
                              >
                                {!quizResults[mIdx].passed && (
                                  <ShieldAlert className="w-4 h-4 shrink-0" />
                                )}
                                <span>
                                  Score : {quizResults[mIdx].score}/{quizResults[mIdx].total} (
                                  {quizResults[mIdx].percent}%) —{' '}
                                  {quizResults[mIdx].passed ? 'Validé' : 'Insuffisant'}
                                </span>
                              </span>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </main>
      )}
    </div>
  );
};

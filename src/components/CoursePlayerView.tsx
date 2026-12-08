import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  Clock,
  FileDown,
  Lock,
  ShieldAlert,
  Star,
} from 'lucide-react';
import type { Course, ProgressRecord, UserSession } from '../types';
import {
  ensureUserProfile,
  saveCourseEvaluationResilient,
  saveCourseProgressResilient,
} from '../lib/supabase';
import {
  downloadCourseCertificatePdf,
  downloadCourseCertificatePng,
} from '../lib/certificate';
import { getLocalPlatformTime } from '../lib/platformTimeTracker';
import {
  checkQuizRetryLock,
  getQuizAttemptState,
  normalizeQuizSettings,
  prepareQuizQuestions,
  recordLocalQuizAttempt,
} from '../lib/lmsEnhancements';

interface CoursePlayerViewProps {
  course: Course;
  user: UserSession;
  previewOnly?: boolean;
  existingProgress?: ProgressRecord | null;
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
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const openedAtRef = useRef<number>(Date.now());

  const quizSettings = useMemo(
    () => normalizeQuizSettings(course.quiz_settings),
    [course.quiz_settings]
  );

  const [attemptState, setAttemptState] = useState(() =>
    getQuizAttemptState(user.username, course.id, existingProgress)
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
    setAttemptState(getQuizAttemptState(user.username, course.id, existingProgress));
    setCompletedScore(existingProgress?.completed ? existingProgress.score ?? 100 : null);
  }, [course.id, user.username, existingProgress]);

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

  const hasAnyQuiz = useMemo(
    () => Boolean(course.modules?.some((m) => m.type === 'quiz' && (m.questions?.length || 0) > 0)),
    [course.modules]
  );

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

  const persistCompletion = async (score = 100, isQuizAttempt = false) => {
    const passed = !isQuizAttempt || score >= quizSettings.passingScore;

    if (previewOnly) {
      if (passed) {
        setCompletedScore(score);
        setStatusMessage({
          type: 'success',
          text: `Aperçu validé (score simulé : ${score}%, seuil ${quizSettings.passingScore}%). En mode apprenant, la progression est enregistrée dans Supabase.`,
        });
      } else {
        setStatusMessage({
          type: 'warning',
          text: `Aperçu : score ${score}% inférieur au seuil de validation requis (${quizSettings.passingScore}%).`,
        });
      }
      return;
    }

    if (isQuizAttempt && retryLock.locked && !attemptState.passed) {
      setStatusMessage({
        type: 'error',
        text:
          retryLock.reason === 'max_attempts'
            ? `Nombre maximal de tentatives atteint (${quizSettings.maxAttempts}).`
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

    const updatedAttempt = isQuizAttempt
      ? recordLocalQuizAttempt({
          username: user.username,
          courseId: course.id,
          score,
          passed,
        })
      : attemptState;
    if (isQuizAttempt) {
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
    const totalCourseSeconds = Math.max(localCourseSec, sessionElapsedSec);

    const { error } = await saveCourseProgressResilient(
      profileData.id,
      course.id,
      score,
      totalCourseSeconds,
      {
        completed: passed,
        passed,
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

    if (passed) {
      setCompletedScore(score);
      setShowEvaluation(true);
      setStatusMessage({
        type: 'success',
        text: `Formation validée (${score}% · seuil requis ${quizSettings.passingScore}%). Vous pouvez télécharger votre certificat officiel et donner votre avis.`,
      });
      await onCompleted();
    } else {
      const rem =
        quizSettings.maxAttempts > 0
          ? Math.max(0, quizSettings.maxAttempts - updatedAttempt.attemptsUsed)
          : null;
      const remText =
        rem === null
          ? 'Vous pouvez retenter le quiz.'
          : rem > 0
          ? `Tentatives restantes : ${rem}.`
          : 'Nombre maximal de tentatives atteint.';
      const cooldownText =
        quizSettings.retryCooldownMinutes > 0 && (rem === null || rem > 0)
          ? ` Délai d’attente avant réessai : ${quizSettings.retryCooldownMinutes} min.`
          : '';
      setStatusMessage({
        type: 'warning',
        text: `Score obtenu : ${score}%, inférieur au seuil requis (${quizSettings.passingScore}%). ${remText}${cooldownText}`,
      });
      await onCompleted();
    }
  };

  useEffect(() => {
    if (!isHtmlCourse) return;
    const handleMessage = (event: MessageEvent) => {
      if (event.data && event.data.type === 'COURSE_COMPLETED') {
        const incomingScore =
          typeof event.data.score === 'number' ? event.data.score : 100;
        const hasScore = typeof event.data.score === 'number';
        void persistCompletion(incomingScore, hasScore);
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [isHtmlCourse, course.id, user.username, retryLock.locked]);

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

    await persistCompletion(avgPercent, true);
  };

  const getFinalScore = () => {
    const values = Object.values(quizResults);
    if (values.length === 0) return 100;
    return Math.round(
      values.reduce((acc, r) => acc + r.percent, 0) / values.length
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
        score: completedScore ?? 100,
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

  return (
    <div className="min-h-screen flex flex-col bg-[#f4f7f8]">
      <header className="h-14 bg-white border-b border-[#e2ecee] px-4 sm:px-8 flex items-center justify-between gap-4 sticky top-0 z-30">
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

        <button
          type="button"
          disabled={saving || (hasAnyQuiz && !completedScore && Object.keys(quizResults).length === 0)}
          title={
            hasAnyQuiz && !completedScore && Object.keys(quizResults).length === 0
              ? 'Validez d’abord le quiz de fin de module'
              : 'Terminer la formation'
          }
          onClick={() => persistCompletion(getFinalScore(), hasAnyQuiz)}
          className="h-9 px-3.5 rounded-lg bg-[#00afa9] hover:bg-[#096475] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>{saving ? 'Enregistrement...' : 'Terminer le cours'}</span>
        </button>
      </header>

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
          {statusMessage.type === 'success' && completedScore !== null && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={downloadingPdf}
                onClick={() => void handleDownloadPdf()}
                className="h-8 px-3 rounded-lg bg-[#096475] hover:bg-[#064a57] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>{downloadingPdf ? 'Génération PDF...' : 'Certificat PDF (QR)'}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadCourseCertificatePng({
                    learnerName: user.name,
                    courseTitle: course.title,
                    theme: course.theme,
                    score: completedScore,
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
        <iframe
          title={course.title}
          srcDoc={course.html_content || ''}
          allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
          allowFullScreen
          className="w-full flex-1 border-0 bg-white min-h-[calc(100vh-3.5rem)]"
        />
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
                                Vous avez utilisé toutes vos tentatives ({quizSettings.maxAttempts}) pour ce quiz. Contactez votre formateur ou administrateur pour débloquer un nouvel essai.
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
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => validateQuiz(mIdx)}
                              className="h-9 px-4 rounded-lg bg-[#096475] hover:bg-[#064a57] text-white text-xs font-bold cursor-pointer"
                            >
                              Valider le quiz
                            </button>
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

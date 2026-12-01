import React, { useMemo, useState } from 'react';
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
} from 'lucide-react';
import type { Course, ProgressRecord, UserSession } from '../types';
import { downloadCourseCertificatePng } from '../lib/certificate';

export type LearnerTab = 'dashboard' | 'catalogue' | 'mes-formations';

interface LearnerViewProps {
  activeTab: LearnerTab;
  user: UserSession;
  courses: Course[];
  userEnrollments: number[];
  userPendingRequests: number[];
  learnerProgress: ProgressRecord[];
  onLaunchCourse: (course: Course) => void;
  onRequestEnrollment: (courseId: number, reason: string) => Promise<{ error?: string }>;
}

const THEMES = [
  'Toutes',
  'Management',
  'Communication',
  'Commerciale',
  'Relation client',
  'Soft skills',
];

export const LearnerView: React.FC<LearnerViewProps> = ({
  activeTab,
  user,
  courses,
  userEnrollments,
  userPendingRequests,
  learnerProgress,
  onLaunchCourse,
  onRequestEnrollment,
}) => {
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

  const globalPct = useMemo(
    () =>
      myCourses.length > 0
        ? Math.round((myCompletedCount / myCourses.length) * 100)
        : 0,
    [myCourses.length, myCompletedCount]
  );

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

  const themeStats = useMemo(() => {
    return THEMES.filter((t) => t !== 'Toutes').map((theme) => {
      const tc = myCourses.filter((c) => c.theme === theme);
      const done = tc.filter((c) => c.progress === 100).length;
      const pct = tc.length > 0 ? Math.round((done / tc.length) * 100) : 0;
      return { theme, total: tc.length, done, pct };
    });
  }, [myCourses]);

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
    THEMES.filter((t) => t !== 'Toutes').forEach((t) => {
      counts[t] = visibleCataloguePool.filter((c) => c.theme === t).length;
    });
    return counts;
  }, [visibleCataloguePool]);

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
    setRequestCourse(null);
    setRequestReason('');
  };

  return (
    <div className="space-y-6">
      {/* TABLEAU DE BORD APPRENANT */}
      {activeTab === 'dashboard' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-2xl font-black tracking-tight text-[#096475]">
                Tableau de bord · {user.name}
              </h1>
              <p className="text-sm text-[#66757a] mt-1">
                Suivez votre progression, vos badges de compétences et vos résultats certifiés.
              </p>
            </div>
            <div className="text-xs font-semibold text-[#5d6c71] tabular-nums">
              {unlockedBadgesCount} / {badges.length} badges débloqués ·{' '}
              {avgScore != null ? `Score moyen ${avgScore}%` : 'Aucune évaluation notée'}
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-[#dce7e9] rounded-xl p-5">
              <p className="text-xs font-semibold text-[#6f7d81]">Niveau actuel</p>
              <p className="text-3xl font-black text-[#096475] mt-1.5 tabular-nums">
                {niveau}
              </p>
              <p className="text-xs text-[#748186] mt-1">{niveauLabels[niveau]}</p>
            </div>

            <div className="bg-white border border-[#dce7e9] rounded-xl p-5">
              <p className="text-xs font-semibold text-[#6f7d81]">Points acquis</p>
              <p className="text-3xl font-black text-[#096475] mt-1.5 tabular-nums">
                {points}
              </p>
              <p className="text-xs text-[#748186] mt-1 tabular-nums">
                Prochain palier : {(Math.floor(points / 300) + 1) * 300} pts
              </p>
            </div>

            <div className="bg-white border border-[#dce7e9] rounded-xl p-5">
              <p className="text-xs font-semibold text-[#6f7d81]">Mes parcours</p>
              <p className="text-3xl font-black text-[#096475] mt-1.5 tabular-nums">
                {myCompletedCount} / {myCourses.length}
              </p>
              <p className="text-xs text-[#748186] mt-1 tabular-nums">
                {Math.max(0, myCourses.length - myCompletedCount)} à compléter
              </p>
            </div>

            <div className="bg-white border border-[#dce7e9] rounded-xl p-5">
              <p className="text-xs font-semibold text-[#6f7d81]">Score moyen</p>
              <p className="text-3xl font-black text-[#096475] mt-1.5 tabular-nums">
                {avgScore != null ? `${avgScore}%` : '—'}
              </p>
              <p className="text-xs text-[#748186] mt-1 tabular-nums">
                {completedCount} formation(s) validée(s)
              </p>
            </div>
          </div>

          <div className="bg-white border border-[#dce7e9] rounded-xl p-5 flex flex-wrap items-center gap-4">
            <span className="text-sm font-bold text-[#243238] min-w-[160px]">
              Progression sur mes parcours
            </span>
            <div className="flex-1 h-2.5 bg-[#edf3f4] rounded-full overflow-hidden min-w-[180px]">
              <div
                className="h-full bg-[#00afa9] rounded-full transition-all"
                style={{ width: `${globalPct}%` }}
              />
            </div>
            <span className="text-sm font-black text-[#096475] tabular-nums w-12 text-right">
              {globalPct}%
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Avancement par thématique */}
            <div className="lg:col-span-5 bg-white border border-[#dce7e9] rounded-xl p-6 space-y-4">
              <h2 className="text-base font-bold text-[#096475]">
                Avancement par thématique
              </h2>
              <div className="space-y-3.5">
                {themeStats.map((st) => (
                  <div key={st.theme} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#243238]">{st.theme}</span>
                      <span className="font-mono-tabular text-[#5d6c71]">
                        {st.done}/{st.total} · {st.pct}%
                      </span>
                    </div>
                    <div className="h-2 bg-[#edf3f4] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#096475] rounded-full transition-all"
                        style={{ width: `${st.pct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Badges & Gamification */}
            <div className="lg:col-span-7 bg-white border border-[#dce7e9] rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <h2 className="text-base font-bold text-[#096475]">
                  Badges et distinctions
                </h2>
                <span className="text-xs font-bold text-[#5d6c71] tabular-nums">
                  {unlockedBadgesCount} / {badges.length} obtenu(s)
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {badges.map((b) => {
                  const Icon = b.Icon;
                  return (
                    <div
                      key={b.id}
                      className={`p-3.5 rounded-lg border flex items-start gap-3 transition-colors ${
                        b.unlocked
                          ? 'bg-[#f4fbfa] border-[#9fd8d5]'
                          : 'bg-[#fafcfd] border-[#e8eff1] opacity-70'
                      }`}
                    >
                      <div
                        className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                          b.unlocked
                            ? 'bg-[#00afa9] text-white'
                            : 'bg-[#e6eef0] text-[#748186]'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-bold text-[#243238] truncate">
                            {b.title}
                          </p>
                          <span
                            className={`text-[11px] font-mono-tabular font-bold shrink-0 ${
                              b.unlocked ? 'text-[#096475]' : 'text-[#748186]'
                            }`}
                          >
                            {b.progressText}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#5d6c71] mt-0.5 leading-snug">
                          {b.desc}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Mes résultats & certificats */}
          <div className="bg-white border border-[#dce7e9] rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#edf3f4] flex items-center justify-between gap-4">
              <h2 className="text-base font-bold text-[#096475]">
                Historique de mes résultats
              </h2>
              <span className="text-xs text-[#6f7d81] tabular-nums">
                {learnerProgress.length} résultat(s)
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#edf7f6] text-[#096475] border-b border-[#dce8e9]">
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
                      <td colSpan={6} className="py-8 text-center text-[#6f7d81]">
                        Aucun résultat enregistré pour le moment. Terminez un module pour débloquer votre certificat.
                      </td>
                    </tr>
                  ) : (
                    learnerProgress.map((rec, idx) => {
                      const course = courses.find((c) => c.id === rec.course_id);
                      return (
                        <tr
                          key={`${rec.course_id}-${idx}`}
                          className="border-b border-[#edf3f4] last:border-0 hover:bg-[#f8fbfb]"
                        >
                          <td className="py-3 px-4 font-bold text-[#243238]">
                            {course?.title || `Formation #${rec.course_id}`}
                          </td>
                          <td className="py-3 px-4 text-[#5d6c71]">
                            {course?.theme || '—'}
                          </td>
                          <td className="py-3 px-4 font-semibold">
                            <span
                              className={
                                rec.completed ? 'text-[#16a34a]' : 'text-[#d97706]'
                              }
                            >
                              {rec.completed ? 'Validée' : 'En cours'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-[#243238]">
                            {rec.score != null ? `${rec.score}%` : '—'}
                          </td>
                          <td className="py-3 px-4 font-mono-tabular text-[#5d6c71]">
                            {rec.completed_at
                              ? new Date(rec.completed_at).toLocaleDateString('fr-FR')
                              : '—'}
                          </td>
                          <td className="py-3 px-4 text-right">
                            {rec.completed && course ? (
                              <button
                                type="button"
                                onClick={() =>
                                  downloadCourseCertificatePng({
                                    learnerName: user.name,
                                    courseTitle: course.title,
                                    theme: course.theme,
                                    score: rec.score ?? 100,
                                    completedAt: rec.completed_at || undefined,
                                  })
                                }
                                className="h-8 px-2.5 rounded-md border border-[#d6ecea] bg-[#edf7f6] hover:bg-[#00afa9] hover:text-white text-[#096475] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
                              >
                                <Award className="w-3.5 h-3.5" />
                                <span>Certificat</span>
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
          </div>
        </div>
      )}

      {/* CATALOGUE */}
      {activeTab === 'catalogue' && (
        <div className="flex flex-col lg:flex-row gap-6 items-start">
          <aside className="w-full lg:w-64 shrink-0 bg-white border border-[#dce7e9] rounded-xl p-4 lg:sticky lg:top-24">
            <h3 className="text-sm font-bold text-[#096475] pb-3 mb-3 border-b border-[#edf3f4]">
              Thématiques
            </h3>
            <ul className="flex flex-wrap lg:flex-col gap-1.5">
              {THEMES.map((t) => {
                const active = currentTheme === t;
                const count = themeCounts[t] ?? 0;
                return (
                  <li key={t} className="lg:w-full">
                    <button
                      type="button"
                      onClick={() => {
                        setCurrentTheme(t);
                        setSelectedCourseId(null);
                      }}
                      className={`w-full text-left px-3 py-2.5 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center justify-between gap-3 whitespace-nowrap ${
                        active
                          ? 'bg-[#00afa9] text-white'
                          : 'text-[#46575c] hover:bg-[#edf7f6] hover:text-[#096475]'
                      }`}
                    >
                      <span>{t === 'Toutes' ? 'Toutes les thématiques' : t}</span>
                      <span
                        className={`font-mono-tabular text-[11px] ${
                          active ? 'text-white/90' : 'text-[#748186]'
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
                <h1 className="text-2xl font-black tracking-tight text-[#096475]">
                  {selectedCourse
                    ? selectedCourse.title
                    : currentTheme === 'Toutes'
                    ? 'Catalogue complet'
                    : currentTheme}
                </h1>
                {!selectedCourse && (
                  <p className="text-xs text-[#66757a] mt-0.5 tabular-nums">
                    {catalogueCourses.length} formation(s) disponible(s)
                  </p>
                )}
              </div>

              {!selectedCourse && (
                <div className="relative w-full sm:w-72">
                  <Search className="w-4 h-4 text-[#748186] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={catalogueSearch}
                    onChange={(e) => {
                      setCatalogueSearch(e.target.value);
                      setSelectedCourseId(null);
                    }}
                    placeholder="Rechercher un cours..."
                    className="w-full h-10 pl-9 pr-3 rounded-lg border border-[#dce7e9] bg-white text-sm focus:outline-none focus:border-[#00afa9]"
                  />
                </div>
              )}
            </div>

            {selectedCourse ? (
              <div className="bg-white border border-[#dce7e9] rounded-xl p-6 sm:p-8 space-y-5">
                <button
                  type="button"
                  onClick={() => setSelectedCourseId(null)}
                  className="text-xs font-bold text-[#096475] hover:underline flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Retour au catalogue</span>
                </button>

                <div>
                  <p className="text-xs font-semibold text-[#6f7d81]">
                    {selectedCourse.theme} · Niveau {selectedCourse.niveau} · {selectedCourse.duree}
                    {selectedCourse.html_content ? ' · Module interactif' : ''}
                  </p>
                  <h2 className="text-xl font-black text-[#096475] mt-1">
                    {selectedCourse.title}
                  </h2>
                  <p className="text-sm text-[#46575c] mt-2 leading-relaxed">
                    {selectedCourse.description}
                  </p>
                </div>

                {selectedCourse.syllabus && selectedCourse.syllabus.length > 0 && (
                  <div className="pt-3 border-t border-[#edf3f4]">
                    <h3 className="text-sm font-bold text-[#243238] mb-2">Syllabus</h3>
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

                    if (mode === 'unlock_by_progression') {
                      const prereq = publishedCourses.find(
                        (c) => c.id === selectedCourse.prerequisite_course_id
                      );
                      const prereqDone = prereq && prereq.progress === 100;
                      if (isAssigned || prereqDone) {
                        return (
                          <button
                            type="button"
                            onClick={() => onLaunchCourse(selectedCourse)}
                            className="h-10 px-5 rounded-lg bg-[#00afa9] hover:bg-[#096475] text-white text-sm font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap"
                          >
                            <Play className="w-4 h-4" />
                            <span>{selectedCourse.progress === 100 ? 'Revoir le cours' : 'Commencer'}</span>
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
                            onClick={() => onLaunchCourse(selectedCourse)}
                            className="h-10 px-5 rounded-lg bg-[#00afa9] hover:bg-[#096475] text-white text-sm font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap"
                          >
                            <Play className="w-4 h-4" />
                            <span>{selectedCourse.progress === 100 ? 'Revoir le cours' : 'Commencer'}</span>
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
                          onClick={() => {
                            setRequestCourse(selectedCourse);
                            setRequestReason('');
                            setRequestMsg('');
                          }}
                          className="h-10 px-5 rounded-lg bg-[#00afa9] hover:bg-[#096475] text-white text-sm font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap"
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
                          onClick={() => onLaunchCourse(selectedCourse)}
                          className="h-10 px-5 rounded-lg bg-[#00afa9] hover:bg-[#096475] text-white text-sm font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap"
                        >
                          <Play className="w-4 h-4" />
                          <span>{selectedCourse.progress === 100 ? 'Revoir le cours' : 'Commencer'}</span>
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

                  {selectedCourse.progress === 100 && (
                    <button
                      type="button"
                      onClick={() =>
                        downloadCourseCertificatePng({
                          learnerName: user.name,
                          courseTitle: selectedCourse.title,
                          theme: selectedCourse.theme,
                          score: selectedCourse.score ?? 100,
                        })
                      }
                      className="h-10 px-4 rounded-lg border border-[#dce7e9] bg-[#edf7f6] hover:bg-[#dff2f0] text-[#096475] text-sm font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap"
                    >
                      <Award className="w-4 h-4" />
                      <span>Télécharger mon certificat</span>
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
                      className="bg-white border border-[#dce7e9] rounded-xl p-3.5 space-y-3"
                    >
                      <div className="flex items-center justify-between bg-[#edf7f6] rounded-lg py-2 px-3">
                        <h4 className="text-xs font-black text-[#096475]">Niveau {lvl}</h4>
                        <span className="text-[11px] font-mono-tabular font-bold text-[#096475]">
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
                                className="w-full text-left p-3 rounded-lg border border-[#e5eeee] bg-[#fbfdfd] hover:border-[#00afa9] transition-colors cursor-pointer space-y-1.5"
                              >
                                {currentTheme === 'Toutes' && (
                                  <p className="text-[11px] font-semibold text-[#096475]">
                                    {c.theme}
                                  </p>
                                )}
                                <p className="text-sm font-bold text-[#243238] leading-snug">
                                  {c.title}
                                </p>
                                <p className="text-xs text-[#6f7d81] tabular-nums">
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
              <h1 className="text-2xl font-black tracking-tight text-[#096475]">
                Mes formations
              </h1>
              <p className="text-sm text-[#66757a] mt-0.5">
                Modules obligatoires et formations qui vous ont été affectées ou validées.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
              <div className="flex items-center gap-1 p-1 bg-white border border-[#dce7e9] rounded-lg">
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
                        ? 'bg-[#00afa9] text-white'
                        : 'text-[#5d6c71] hover:text-[#096475]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <div className="relative flex-1 sm:w-64">
                <Search className="w-4 h-4 text-[#748186] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={formationsSearch}
                  onChange={(e) => setFormationsSearch(e.target.value)}
                  placeholder="Rechercher..."
                  className="w-full h-10 pl-9 pr-3 rounded-lg border border-[#dce7e9] bg-white text-sm focus:outline-none focus:border-[#00afa9]"
                />
              </div>
            </div>
          </div>

          {filteredMyCourses.length === 0 ? (
            <div className="bg-white border border-[#dce7e9] rounded-xl p-10 text-center text-sm text-[#6f7d81]">
              Aucune formation trouvée pour ce filtre. Consultez le catalogue pour demander une inscription.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredMyCourses.map((course) => {
                const pct = course.progress || 0;
                const deadline = course.deadline ? new Date(course.deadline) : null;
                const isLate = deadline && deadline < new Date() && pct < 100;
                const isMandatory = course.visibility_mode === 'mandatory';

                return (
                  <div
                    key={course.id}
                    className="bg-white border border-[#dce7e9] rounded-xl overflow-hidden flex flex-col"
                  >
                    <div
                      className="px-5 py-3.5 text-white font-bold text-xs flex items-center justify-between gap-2"
                      style={{
                        background: `linear-gradient(135deg, ${course.color || '#00afa9'}, #096475)`,
                      }}
                    >
                      <span>
                        {course.theme} · Niveau {course.niveau}
                      </span>
                      <span className="opacity-90">
                        {isMandatory ? 'Obligatoire' : 'Affecté'}
                      </span>
                    </div>

                    <div className="p-5 flex-1 flex flex-col gap-3">
                      <h3 className="text-base font-bold text-[#243238]">
                        {course.title}
                      </h3>
                      <p className="text-xs text-[#5d6c71] flex-1 leading-relaxed">
                        {course.description}
                      </p>

                      {deadline && (
                        <p
                          className={`text-xs font-bold ${
                            isLate ? 'text-[#c0392b]' : 'text-[#096475]'
                          }`}
                        >
                          {isLate ? 'En retard · Échéance : ' : 'À terminer avant le '}
                          {deadline.toLocaleDateString('fr-FR')}
                        </p>
                      )}

                      <div className="space-y-1.5 pt-1">
                        <div className="flex items-center justify-between text-xs text-[#5d6c71] tabular-nums">
                          <span>{course.duree}</span>
                          <span className="font-bold text-[#096475]">
                            {pct}% terminé
                            {course.score != null && pct === 100
                              ? ` · Score ${course.score}%`
                              : ''}
                          </span>
                        </div>
                        <div className="h-2 bg-[#edf3f4] rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              pct === 100 ? 'bg-[#00afa9]' : 'bg-[#ffa900]'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>

                      <div className="mt-2 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onLaunchCourse(course)}
                          className="h-10 flex-1 rounded-lg bg-[#00afa9] hover:bg-[#096475] text-white text-sm font-bold cursor-pointer transition-colors whitespace-nowrap"
                        >
                          {pct === 100
                            ? 'Revoir'
                            : pct > 0
                            ? 'Continuer'
                            : 'Commencer'}
                        </button>
                        {pct === 100 && (
                          <button
                            type="button"
                            onClick={() =>
                              downloadCourseCertificatePng({
                                learnerName: user.name,
                                courseTitle: course.title,
                                theme: course.theme,
                                score: course.score ?? 100,
                              })
                            }
                            title="Télécharger le certificat PNG"
                            className="h-10 px-3 rounded-lg border border-[#d6ecea] bg-[#edf7f6] hover:bg-[#096475] hover:text-white text-[#096475] text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                          >
                            <Award className="w-4 h-4" />
                            <span>Certificat</span>
                          </button>
                        )}
                      </div>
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0d272c]/50 backdrop-blur-[3px] p-4">
          <div className="w-full max-w-lg bg-white rounded-2xl border border-[#dce7e9] shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#e5eeee] bg-[#f8fbfb] flex items-center justify-between">
              <h3 className="text-base font-bold text-[#096475]">
                Demande d&apos;inscription
              </h3>
              <button
                type="button"
                onClick={() => setRequestCourse(null)}
                className="h-8 w-8 rounded-lg border border-[#dce7e9] bg-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="p-3.5 rounded-xl bg-[#f4f9f9] border border-[#dce7e9] text-xs space-y-1">
                <p className="font-bold text-[#096475] text-sm">{requestCourse.title}</p>
                <p className="text-[#5d6c71]">
                  {requestCourse.theme} · Niveau {requestCourse.niveau} · {requestCourse.duree}
                </p>
              </div>

              {requestMsg && (
                <p className="text-xs font-semibold text-[#c0392b]">{requestMsg}</p>
              )}

              <div>
                <label className="block text-xs font-bold text-[#243238] mb-1.5">
                  Motif de la demande *
                </label>
                <textarea
                  rows={4}
                  value={requestReason}
                  onChange={(e) => setRequestReason(e.target.value)}
                  placeholder="Expliquez brièvement votre besoin de formation..."
                  className="w-full p-3 rounded-lg border border-[#dce7e9] text-sm focus:outline-none focus:border-[#00afa9]"
                />
              </div>
            </div>
            <div className="px-6 py-4 border-t border-[#e5eeee] bg-[#f8fbfb] flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setRequestCourse(null)}
                className="h-9 px-4 rounded-lg border border-[#dce7e9] bg-white text-xs font-bold text-[#46575c] cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={requestSubmitting}
                onClick={handleSendRequest}
                className="h-9 px-4 rounded-lg bg-[#00afa9] hover:bg-[#096475] text-white text-xs font-bold cursor-pointer"
              >
                {requestSubmitting ? 'Envoi...' : 'Envoyer la demande'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

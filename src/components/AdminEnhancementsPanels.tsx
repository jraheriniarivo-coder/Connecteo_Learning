import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  Eye,
  FileDown,
  FileSpreadsheet,
  Layers,
  Mail,
  Pencil,
  Plus,
  RotateCcw,
  Star,
  Trash2,
  Users,
} from 'lucide-react';
import type {
  Course,
  CourseEvaluation,
  CourseReassignmentRecord,
  EnrollmentGroup,
  LearningPath,
  Profile,
  ProgressRecord,
} from '../types';
import {
  buildOutlook365ComposeHref,
} from '../lib/managerWorkflow';
import {
  buildOutlook365ReminderHref,
  collectDeadlineAndExpiryAlerts,
  computeLearningPathProgress,
  exportEvaluationsExcel,
} from '../lib/lmsEnhancements';
import {
  computeExternalAccessSummary,
  formatShortDateFr,
} from '../lib/externalAccess';
import { formatDurationSeconds, getLearnerTimeStats } from '../lib/platformTimeTracker';
import {
  downloadAttendanceSheetPdf,
  type AttendanceRowItem,
} from '../lib/certificate';
import {
  deleteLearningPathResilient,
  saveLearningPathResilient,
} from '../lib/supabase';

// ---------------------------------------------------------------------------
// 1. Panneau Alertes d'échéance & Relances ciblées Outlook 365
// ---------------------------------------------------------------------------

export const DeadlineAlertsBanner: React.FC<{
  profiles: Profile[];
  courses: Course[];
  groups: EnrollmentGroup[];
  progressList: ProgressRecord[];
  reassignments?: CourseReassignmentRecord[];
  senderName: string;
  onInspectProfile: (profileId: string) => void;
  onReassignCourse?: (rec: CourseReassignmentRecord) => Promise<void>;
  standalonePage?: boolean;
}> = ({
  profiles,
  courses,
  groups,
  progressList,
  reassignments = [],
  senderName,
  onInspectProfile,
  onReassignCourse,
  standalonePage = false,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [severityFilter, setSeverityFilter] = useState<'all' | 'expired' | 'urgent_3d' | 'warning_7d'>('all');
  const [search, setSearch] = useState('');
  const [reassigningKey, setReassigningKey] = useState<string | null>(null);

  const alerts = useMemo(
    () =>
      collectDeadlineAndExpiryAlerts({
        profiles,
        courses,
        groups,
        progressList,
      }),
    [profiles, courses, groups, progressList]
  );

  const pendingReassignments = useMemo(() => {
    const allowedIds = new Set(
      profiles.flatMap((p) =>
        [p.id, p.username].filter((v): v is string => Boolean(v)).map((v) => v.toLowerCase())
      )
    );
    const q = search.trim().toLowerCase();
    return reassignments.filter((r) => {
      if (r.status !== 'reassignment_required') return false;
      const inScope =
        allowedIds.has(String(r.userId || '').toLowerCase()) ||
        (r.username && allowedIds.has(r.username.toLowerCase()));
      if (!inScope) return false;
      if (
        q &&
        !r.learnerName.toLowerCase().includes(q) &&
        !r.courseTitle.toLowerCase().includes(q) &&
        !(r.learnerBu || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [reassignments, profiles, search]);

  const expiredCount = alerts.filter((a) => a.severity === 'expired').length;
  const urgentCount = alerts.filter((a) => a.severity === 'urgent_3d').length;
  const warningCount = alerts.length - expiredCount - urgentCount;

  const filteredAlerts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return alerts.filter((a) => {
      if (severityFilter !== 'all' && a.severity !== severityFilter) return false;
      if (
        q &&
        !a.learnerName.toLowerCase().includes(q) &&
        !a.companyOrBu.toLowerCase().includes(q) &&
        !a.label.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [alerts, severityFilter, search]);

  if (!standalonePage && alerts.length === 0 && pendingReassignments.length === 0) return null;

  const visible = standalonePage || expanded ? filteredAlerts : filteredAlerts.slice(0, 4);

  return (
    <div className="bg-white border border-[#e5ecee] rounded-xl p-4 sm:p-5 space-y-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-lg bg-[#fff4e3] text-[#b86b00] flex items-center justify-center shrink-0">
            <AlertTriangle className="w-4 h-4" />
          </span>
          <div>
            <h3 className="text-sm font-bold text-[#172b36]">
              Alertes d&apos;échéance &amp; accès expirants ({alerts.length})
            </h3>
            <p className="text-xs text-[#64767e]">
              {expiredCount} dépassée(s) · {urgentCount} urgente(s) ≤ 3 jours ·{' '}
              {warningCount} sous 7 jours
            </p>
          </div>
        </div>
        {!standalonePage && alerts.length > 4 && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="text-xs font-bold text-[#096475] hover:underline cursor-pointer"
          >
            {expanded ? 'Réduire' : `Voir tout (${alerts.length})`}
          </button>
        )}
      </div>

      {standalonePage && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#eef3f4]">
            {(
              [
                { id: 'all', label: `Toutes (${alerts.length})` },
                { id: 'expired', label: `Expirées / En retard (${expiredCount})` },
                { id: 'urgent_3d', label: `Urgent ≤ 3j (${urgentCount})` },
                { id: 'warning_7d', label: `Sous 7 jours (${warningCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSeverityFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  severityFilter === tab.id
                    ? 'bg-white text-[#087c78] shadow-xs'
                    : 'text-[#5d6c71] hover:text-[#172b36]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrer par apprenant, société, cours..."
            className="h-9 px-3 rounded-lg border border-[#dce7e9] bg-[#f8fbfb] text-xs w-full sm:w-64 focus:outline-none focus:bg-white focus:border-[#00afa9]"
          />
        </div>
      )}

      {pendingReassignments.length > 0 && (
        <div className="rounded-xl border border-[#f4c6c8] bg-[#fff8f8] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#b81d24]">
                Réaffectations requises — 2/2 tentatives échouées ({pendingReassignments.length})
              </h4>
              <p className="text-[11px] text-[#7c2328] mt-0.5">
                Ces participants ont échoué deux fois au seuil minimal. Réaffectez le module pour leur ouvrir 2 nouvelles tentatives.
              </p>
            </div>
          </div>

          <div className="divide-y divide-[#f5d5d7]">
            {pendingReassignments.map((rec) => {
              const matchedProf = profiles.find(
                (p) => p.id === rec.userId || (rec.username && p.username === rec.username)
              );
              const recipientEmail =
                rec.learnerEmail ||
                matchedProf?.email ||
                (rec.username && rec.username.includes('@') ? rec.username : '');
              const mailHref = buildOutlook365ComposeHref({
                recipients: recipientEmail ? [recipientEmail] : [],
                subject: `[Connecteo Learning] Réaffectation de votre cours : ${rec.courseTitle}`,
                body: [
                  `Bonjour ${rec.learnerName},`,
                  '',
                  `Votre cours "${rec.courseTitle}" est en attente de réaffectation suite à ${rec.attemptsFailed}/${rec.maxAttempts} tentatives sous le seuil requis (${rec.lastScore ?? 0}% < ${rec.passingScore}%).`,
                  '',
                  'Cordialement,',
                  senderName,
                ].join('\n'),
              });
              const isBusy = reassigningKey === rec.key;

              return (
                <div
                  key={rec.key}
                  className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {matchedProf ? (
                        <button
                          type="button"
                          onClick={() => onInspectProfile(matchedProf.id)}
                          className="font-bold text-[#172b36] hover:text-[#087c78] cursor-pointer"
                        >
                          {rec.learnerName}
                        </button>
                      ) : (
                        <span className="font-bold text-[#172b36]">{rec.learnerName}</span>
                      )}
                      {rec.learnerBu && (
                        <span className="text-[11px] text-[#71818a]">· {rec.learnerBu}</span>
                      )}
                      <span className="px-2 py-0.5 rounded border border-[#f4c6c8] bg-[#fdecec] text-[#b81d24] text-[10px] font-extrabold">
                        Non validé ({rec.attemptsFailed}/{rec.maxAttempts})
                      </span>
                      {rec.reassignmentCount > 0 && (
                        <span className="px-2 py-0.5 rounded border border-[#f2d0a7] bg-[#fff4e3] text-[#9b5b10] text-[10px] font-bold">
                          Déjà réaffecté {rec.reassignmentCount}×
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#7c2328] truncate">
                      {rec.courseTitle} · Dernier score : {rec.lastScore ?? 0}% (seuil :{' '}
                      {rec.passingScore}%)
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {onReassignCourse && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          setReassigningKey(rec.key);
                          try {
                            await onReassignCourse(rec);
                          } finally {
                            setReassigningKey(null);
                          }
                        }}
                        className="h-8 px-3 rounded-lg bg-[#00afa9] hover:bg-[#096475] disabled:opacity-50 text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{isBusy ? 'Réaffectation...' : 'Réaffecter'}</span>
                      </button>
                    )}
                    <a
                      href={mailHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-8 px-2.5 rounded-lg border border-[#cde6e4] bg-white hover:bg-[#eef9f8] text-[#087c78] text-[11px] font-bold inline-flex items-center gap-1"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>Outlook 365</span>
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {visible.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#dce7e9] p-8 text-center text-xs text-[#71818a]">
          {alerts.length === 0
            ? 'Aucune alerte d’échéance ou d’accès expirant détectée pour le moment.'
            : 'Aucune alerte ne correspond à ce filtre.'}
        </div>
      ) : (
        <div className="divide-y divide-[#f2f4f5]">
          {visible.map((al) => {
            const badgeClass =
              al.severity === 'expired'
                ? 'bg-[#fdecec] text-[#b81d24] border-[#f4c6c8]'
                : al.severity === 'urgent_3d'
                ? 'bg-[#fff2e2] text-[#b45309] border-[#f6d5a9]'
                : 'bg-[#fef9e7] text-[#8a6500] border-[#f0e0a4]';

            const outlookHref = buildOutlook365ReminderHref({
              learnerEmail: al.email,
              learnerName: al.learnerName,
              courseTitle: al.courseTitle,
              deadlineDate: al.deadlineDate,
              daysLeft: al.daysLeft,
              senderName,
            });

            return (
              <div
                key={al.id}
                className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onInspectProfile(al.profile.id)}
                      className="font-bold text-[#172b36] hover:text-[#087c78] cursor-pointer"
                    >
                      {al.learnerName}
                    </button>
                    <span className="text-[11px] text-[#71818a]">· {al.companyOrBu}</span>
                    <span
                      className={`px-2 py-0.5 rounded border text-[10px] font-bold ${badgeClass}`}
                    >
                      {al.severity === 'expired'
                        ? 'Expiré / En retard'
                        : al.severity === 'urgent_3d'
                        ? 'Urgent ≤ 3j'
                        : 'Sous 7 jours'}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#4b626d] truncate">{al.label}</p>
                </div>

                <a
                  href={outlookHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-8 px-3 rounded-lg border border-[#cde6e4] bg-[#eef9f8] hover:bg-[#dff4f2] text-[#087c78] text-[11px] font-bold inline-flex items-center gap-1.5 shrink-0"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>Relancer Outlook 365</span>
                </a>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// 2. Parcours multi-modules (Cursus) côté Admin & Formateur
// ---------------------------------------------------------------------------

export const LearningPathsPanel: React.FC<{
  paths: LearningPath[];
  courses: Course[];
  profiles: Profile[];
  progressList: ProgressRecord[];
  createdBy: string;
  onPathsChanged: (next: LearningPath[]) => void;
}> = ({ paths, courses, profiles, progressList, createdBy, onPathsChanged }) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [theme, setTheme] = useState('Transverse');
  const [targetCategory, setTargetCategory] = useState<'all' | 'interne' | 'externe'>('all');
  const [targetCompany, setTargetCompany] = useState('');
  const [deadline, setDeadline] = useState('');
  const [selectedCourseIds, setSelectedCourseIds] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);

  const publishedCourses = useMemo(
    () => courses.filter((c) => !c.status || c.status === 'published'),
    [courses]
  );

  const learnerProfiles = useMemo(
    () => profiles.filter((p) => !p.role || p.role.toLowerCase() === 'apprenant'),
    [profiles]
  );

  const openCreate = () => {
    setEditingId(null);
    setTitle('');
    setDescription('');
    setTheme('Transverse');
    setTargetCategory('all');
    setTargetCompany('');
    setDeadline('');
    setSelectedCourseIds([]);
    setModalOpen(true);
  };

  const openEdit = (path: LearningPath) => {
    setEditingId(path.id);
    setTitle(path.title);
    setDescription(path.description || '');
    setTheme(path.theme || 'Transverse');
    setTargetCategory(path.target_category || 'all');
    setTargetCompany(path.target_company || '');
    setDeadline(path.deadline ? path.deadline.slice(0, 10) : '');
    setSelectedCourseIds([...path.course_ids]);
    setModalOpen(true);
  };

  const toggleCourse = (courseId: number) => {
    setSelectedCourseIds((prev) =>
      prev.includes(courseId) ? prev.filter((id) => id !== courseId) : [...prev, courseId]
    );
  };

  const moveCourse = (idx: number, dir: -1 | 1) => {
    setSelectedCourseIds((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const tmp = copy[idx];
      copy[idx] = copy[target];
      copy[target] = tmp;
      return copy;
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || selectedCourseIds.length === 0) return;
    setSaving(true);
    const res = await saveLearningPathResilient({
      id: editingId ?? undefined,
      title: title.trim(),
      description: description.trim(),
      theme: theme.trim() || 'Transverse',
      target_category: targetCategory,
      target_company: targetCategory === 'externe' ? targetCompany.trim() || null : null,
      course_ids: selectedCourseIds,
      color: '#00afa9',
      deadline: deadline || null,
      created_by: createdBy,
    });
    setSaving(false);
    setModalOpen(false);
    const nextList = editingId
      ? paths.map((p) => (p.id === res.path.id ? res.path : p))
      : [...paths, res.path];
    onPathsChanged(nextList);
  };

  const handleDelete = async (id: number) => {
    await deleteLearningPathResilient(id);
    onPathsChanged(paths.filter((p) => p.id !== id));
  };

  return (
    <div className="bg-white border border-[#e5ecee] rounded-xl p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-[#096475] flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#00afa9]" />
            <span>Parcours multi-modules (Cursus)</span>
          </h3>
          <p className="text-xs text-[#64767e]">
            Regroupez plusieurs formations dans un cursus thématique ou un pack client externe avec certificat global de parcours.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="h-9 px-3.5 rounded-lg bg-[#00afa9] hover:bg-[#096475] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Créer un cursus</span>
        </button>
      </div>

      {paths.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#dce7e9] p-6 text-center text-xs text-[#71818a]">
          Aucun parcours multi-modules configuré pour le moment. Cliquez sur &laquo;&nbsp;Créer un cursus&nbsp;&raquo; pour assembler un programme complet.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {paths.map((path) => {
            const pathCourses = path.course_ids
              .map((cid) => courses.find((c) => c.id === cid))
              .filter((c): c is Course => Boolean(c));

            const completedLearners = learnerProfiles.filter((lp) =>
              computeLearningPathProgress({
                path,
                courses,
                progressRecords: progressList,
                userIdentifiers: [lp.id, lp.username],
              }).completedAll
            ).length;

            return (
              <div
                key={path.id}
                className="rounded-xl border border-[#dce7e9] bg-[#f8fbfb] p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-sm font-bold text-[#172b36]">{path.title}</h4>
                      <span className="px-2 py-0.5 rounded bg-[#e8f8f6] text-[#087c78] text-[10px] font-bold">
                        {path.target_category === 'externe'
                          ? `Externe${path.target_company ? ` · ${path.target_company}` : ''}`
                          : path.target_category === 'interne'
                          ? 'Interne'
                          : 'Tous publics'}
                      </span>
                    </div>
                    {path.description && (
                      <p className="text-xs text-[#64767e] mt-1">{path.description}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEdit(path)}
                      className="h-7 w-7 rounded border border-[#dce7e9] bg-white hover:bg-[#eef7f6] text-[#096475] flex items-center justify-center cursor-pointer"
                      title="Modifier"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(path.id)}
                      className="h-7 w-7 rounded border border-[#f2d6cb] bg-white hover:bg-[#fff0e8] text-[#c0392b] flex items-center justify-center cursor-pointer"
                      title="Supprimer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  {pathCourses.map((c, i) => (
                    <div
                      key={c.id}
                      className="text-[11px] px-2.5 py-1.5 rounded-lg bg-white border border-[#e5ecee] flex items-center justify-between gap-2"
                    >
                      <span className="font-semibold text-[#172b36] truncate">
                        {i + 1}. {c.title}
                      </span>
                      <span className="text-[#71818a] shrink-0">{c.duree}</span>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5d6c71] pt-1 border-t border-[#e5ecee]">
                  <span>
                    {pathCourses.length} module(s)
                    {path.deadline ? ` · Échéance ${formatShortDateFr(path.deadline)}` : ''}
                  </span>
                  <span className="font-bold text-[#087c78]">
                    {completedLearners} apprenant(s) diplômé(s)
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0d272c]/50 backdrop-blur-[3px] p-4">
          <div className="w-full max-w-2xl max-h-[90vh] bg-white rounded-2xl border border-[#dce7e9] shadow-2xl flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-[#e5eeee] bg-[#f8fbfb] flex items-center justify-between">
              <h4 className="text-base font-bold text-[#096475]">
                {editingId ? 'Modifier le cursus' : 'Nouveau cursus multi-modules'}
              </h4>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-xs font-bold text-[#64767e] hover:text-[#172b36] cursor-pointer"
              >
                Fermer
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#243238] mb-1">
                    Titre du cursus *
                  </label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Ex : Parcours Onboarding Commercial"
                    className="w-full h-9 px-3 rounded-lg border border-[#dce7e9] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#243238] mb-1">
                    Public cible
                  </label>
                  <select
                    value={targetCategory}
                    onChange={(e) =>
                      setTargetCategory(e.target.value as 'all' | 'interne' | 'externe')
                    }
                    className="w-full h-9 px-3 rounded-lg border border-[#dce7e9] text-sm bg-white"
                  >
                    <option value="all">Tous les apprenants (Interne &amp; Externe)</option>
                    <option value="interne">Collaborateurs Internes uniquement</option>
                    <option value="externe">Entreprises Externes (Vente B2B)</option>
                  </select>
                </div>
              </div>

              {targetCategory === 'externe' && (
                <div>
                  <label className="block text-xs font-bold text-[#243238] mb-1">
                    Société cliente spécifique (optionnel)
                  </label>
                  <input
                    type="text"
                    value={targetCompany}
                    onChange={(e) => setTargetCompany(e.target.value)}
                    placeholder="Laisser vide pour toutes les sociétés externes"
                    className="w-full h-9 px-3 rounded-lg border border-[#dce7e9] text-sm"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#243238] mb-1">
                    Description
                  </label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Objectifs du parcours"
                    className="w-full h-9 px-3 rounded-lg border border-[#dce7e9] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#243238] mb-1">
                    Date limite (optionnel)
                  </label>
                  <input
                    type="date"
                    value={deadline}
                    onChange={(e) => setDeadline(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-[#dce7e9] text-sm"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-bold text-[#243238]">
                  Sélectionnez et ordonnez les formations du cursus ({selectedCourseIds.length} sélectionnée(s)) *
                </p>

                {selectedCourseIds.length > 0 && (
                  <div className="p-3 rounded-xl bg-[#eef8f7] border border-[#cde6e3] space-y-1.5">
                    {selectedCourseIds.map((cid, idx) => {
                      const c = courses.find((cr) => cr.id === cid);
                      if (!c) return null;
                      return (
                        <div
                          key={cid}
                          className="flex items-center justify-between gap-2 bg-white px-3 py-1.5 rounded-lg border border-[#dce7e9] text-xs"
                        >
                          <span className="font-bold text-[#096475] truncate">
                            Étape {idx + 1} : {c.title}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => moveCourse(idx, -1)}
                              disabled={idx === 0}
                              className="p-1 text-[#4b626d] disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveCourse(idx, 1)}
                              disabled={idx === selectedCourseIds.length - 1}
                              className="p-1 text-[#4b626d] disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleCourse(cid)}
                              className="text-[#c0392b] font-bold px-1.5 cursor-pointer"
                            >
                              ✕
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="max-h-48 overflow-y-auto border border-[#dce7e9] rounded-xl divide-y divide-[#edf3f4]">
                  {publishedCourses.map((c) => {
                    const checked = selectedCourseIds.includes(c.id);
                    return (
                      <label
                        key={c.id}
                        className="flex items-center justify-between gap-3 px-3 py-2 text-xs hover:bg-[#f6f9fa] cursor-pointer"
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleCourse(c.id)}
                            className="accent-[#00afa9]"
                          />
                          <span className="font-semibold text-[#172b36] truncate">
                            {c.title}
                          </span>
                        </span>
                        <span className="text-[#71818a] shrink-0">
                          {c.theme} · {c.duree}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="h-9 px-4 rounded-lg border border-[#dce7e9] text-xs font-bold text-[#46575c] cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving || !title.trim() || selectedCourseIds.length === 0}
                  className="h-9 px-4 rounded-lg bg-[#00afa9] hover:bg-[#096475] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                >
                  {saving ? 'Enregistrement...' : 'Enregistrer le cursus'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// 3. Synthèse des Évaluations à chaud côté Admin & Formateur
// ---------------------------------------------------------------------------

export const EvaluationsSummaryPanel: React.FC<{
  evaluations: CourseEvaluation[];
  courses: Course[];
}> = ({ evaluations, courses }) => {
  const [courseFilter, setCourseFilter] = useState('');

  const filtered = useMemo(
    () =>
      evaluations.filter((ev) =>
        courseFilter ? String(ev.course_id) === courseFilter : true
      ),
    [evaluations, courseFilter]
  );

  const avgOverall = useMemo(() => {
    if (filtered.length === 0) return null;
    const sum = filtered.reduce((s, e) => s + Number(e.rating_overall || 0), 0);
    return (sum / filtered.length).toFixed(1);
  }, [filtered]);

  const avgClarity = useMemo(() => {
    if (filtered.length === 0) return null;
    const sum = filtered.reduce((s, e) => s + Number(e.rating_clarity || 0), 0);
    return (sum / filtered.length).toFixed(1);
  }, [filtered]);

  const avgUtility = useMemo(() => {
    if (filtered.length === 0) return null;
    const sum = filtered.reduce((s, e) => s + Number(e.rating_utility || 0), 0);
    return (sum / filtered.length).toFixed(1);
  }, [filtered]);

  return (
    <div className="bg-white border border-[#e5ecee] rounded-xl p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-[#096475] flex items-center gap-2">
            <Star className="w-4 h-4 text-[#ffa900] fill-[#ffa900]" />
            <span>Évaluations à chaud (Satisfaction apprenants)</span>
          </h3>
          <p className="text-xs text-[#64767e]">
            Retours recueillis à chaud en fin de module auprès des apprenants internes et clients externes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={courseFilter}
            onChange={(e) => setCourseFilter(e.target.value)}
            className="h-9 px-3 rounded-lg border border-[#dce7e9] bg-white text-xs"
          >
            <option value="">Toutes les formations</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => exportEvaluationsExcel({ evaluations: filtered, courses })}
            className="h-9 px-3.5 rounded-lg bg-[#096475] hover:bg-[#064a57] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Exporter Excel</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[#e5ecee] bg-[#f8fbfb] p-3.5">
          <p className="text-[11px] font-semibold text-[#71818a]">Nombre d&apos;avis</p>
          <p className="text-xl font-extrabold text-[#172b36] mt-1 tabular-nums">
            {filtered.length}
          </p>
        </div>
        <div className="rounded-xl border border-[#e5ecee] bg-[#f8fbfb] p-3.5">
          <p className="text-[11px] font-semibold text-[#71818a]">Satisfaction globale</p>
          <p className="text-xl font-extrabold text-[#087c78] mt-1 tabular-nums">
            {avgOverall ? `${avgOverall} / 5` : '—'}
          </p>
        </div>
        <div className="rounded-xl border border-[#e5ecee] bg-[#f8fbfb] p-3.5">
          <p className="text-[11px] font-semibold text-[#71818a]">Clarté pédagogique</p>
          <p className="text-xl font-extrabold text-[#096475] mt-1 tabular-nums">
            {avgClarity ? `${avgClarity} / 5` : '—'}
          </p>
        </div>
        <div className="rounded-xl border border-[#e5ecee] bg-[#f8fbfb] p-3.5">
          <p className="text-[11px] font-semibold text-[#71818a]">Utilité pratique</p>
          <p className="text-xl font-extrabold text-[#096475] mt-1 tabular-nums">
            {avgUtility ? `${avgUtility} / 5` : '—'}
          </p>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#dce7e9] p-6 text-center text-xs text-[#71818a]">
          Aucune évaluation à chaud soumise pour le moment.
        </div>
      ) : (
        <div className="divide-y divide-[#eef3f4] max-h-80 overflow-y-auto">
          {filtered.map((ev, idx) => {
            const c = courses.find((cr) => cr.id === ev.course_id);
            return (
              <div key={ev.id || idx} className="py-3 flex flex-col gap-1 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-[#172b36]">
                      {ev.learner_name || ev.username || 'Apprenant'}
                    </strong>
                    <span className="text-[#71818a]">
                      · {c?.title || `Cours #${ev.course_id}`}
                    </span>
                    {ev.user_type === 'externe' && ev.company_name && (
                      <span className="px-2 py-0.5 rounded bg-[#eef4ff] text-[#435eb3] text-[10px] font-bold">
                        {ev.company_name}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-[11px] font-bold text-[#096475] tabular-nums">
                    <span>Global {ev.rating_overall}/5</span>
                    <span>· Clarté {ev.rating_clarity}/5</span>
                    <span>· Utilité {ev.rating_utility}/5</span>
                  </div>
                </div>
                {ev.comment && (
                  <p className="text-[#4b626d] italic">&laquo;&nbsp;{ev.comment}&nbsp;&raquo;</p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// 4. Tableau de bord dédié d'équipe pour le Manager direct
// ---------------------------------------------------------------------------

export const ManagerTeamDashboardPanel: React.FC<{
  managerName: string;
  teamProfiles: Profile[];
  courses: Course[];
  groups: EnrollmentGroup[];
  progressList: ProgressRecord[];
  onInspectProfile: (profileId: string) => void;
}> = ({
  managerName,
  teamProfiles,
  courses,
  groups,
  progressList,
  onInspectProfile,
}) => {
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const teamRows = useMemo(() => {
    const todayIso = new Date().toISOString().slice(0, 10);
    return teamProfiles.map((p) => {
      const assignedIds = new Set<number>();
      groups.forEach((g) => {
        if (
          g.participants.some(
            (pt) => pt.user_id === p.id || (p.username && pt.user_id === p.username)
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

      const pProg = progressList.filter(
        (r) => r.user_id === p.id || (p.username && r.user_id === p.username)
      );
      const completedList = pProg.filter((r) => r.completed && r.passed !== false);
      const assignedCourses = Array.from(assignedIds)
        .map((cid) => courses.find((c) => c.id === cid))
        .filter((c): c is Course => Boolean(c));

      const overdueCourses = assignedCourses.filter((c) => {
        const isDone = completedList.some((r) => r.course_id === c.id);
        return !isDone && c.deadline && c.deadline.slice(0, 10) < todayIso;
      });

      const totalAssigned = assignedCourses.length;
      const doneAssigned = assignedCourses.filter((c) =>
        completedList.some((r) => r.course_id === c.id)
      ).length;
      const completionRate =
        totalAssigned > 0
          ? Math.round((doneAssigned / totalAssigned) * 100)
          : completedList.length > 0
          ? 100
          : 0;

      const timeStats = getLearnerTimeStats(p, progressList);
      const scored = completedList.filter((r) => typeof r.score === 'number');
      const avgScore =
        scored.length > 0
          ? Math.round(
              scored.reduce((s, r) => s + Number(r.score || 0), 0) / scored.length
            )
          : null;

      return {
        profile: p,
        totalAssigned,
        doneAssigned,
        completionRate,
        overdueCourses,
        timeStats,
        avgScore,
        assignedCourses,
        pProg,
      };
    });
  }, [teamProfiles, courses, groups, progressList]);

  const totalTeamTimeSec = useMemo(
    () => teamRows.reduce((s, r) => s + r.timeStats.totalSeconds, 0),
    [teamRows]
  );
  const avgCompletion = useMemo(() => {
    if (teamRows.length === 0) return 0;
    return Math.round(
      teamRows.reduce((s, r) => s + r.completionRate, 0) / teamRows.length
    );
  }, [teamRows]);
  const totalOverdue = useMemo(
    () => teamRows.reduce((s, r) => s + r.overdueCourses.length, 0),
    [teamRows]
  );

  const handleDownloadAttendance = async (row: (typeof teamRows)[number]) => {
    setDownloadingId(row.profile.id);
    try {
      const ext = computeExternalAccessSummary(row.profile);
      const attRows: AttendanceRowItem[] = row.assignedCourses.map((c) => {
        const pr = row.pProg.find((r) => r.course_id === c.id);
        return {
          courseTitle: c.title,
          theme: c.theme,
          duree: c.duree,
          statusLabel:
            pr?.completed && pr?.passed !== false ? 'Validé' : 'À terminer',
          score: typeof pr?.score === 'number' ? pr.score : null,
          completedAt: pr?.completed_at || null,
          timeSpentSeconds: pr?.time_spent_seconds || 0,
        };
      });
      await downloadAttendanceSheetPdf({
        learnerName: row.profile.full_name || row.profile.username,
        username: row.profile.username,
        matricule: row.profile.matricule,
        userType: ext.userType,
        companyName: ext.companyName,
        bu: row.profile.bu,
        fonction: row.profile.fonction,
        accessWindowLabel:
          ext.userType === 'externe' && ext.effectiveEndDate
            ? `Jusqu'au ${formatShortDateFr(ext.effectiveEndDate)}`
            : undefined,
        totalPlatformSeconds: row.timeStats.totalSeconds,
        rows: attRows,
      });
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="bg-white border border-[#e5ecee] rounded-xl p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-[#096475] flex items-center gap-2">
            <Users className="w-4 h-4 text-[#00afa9]" />
            <span>Tableau de bord d&apos;équipe — Manager ({teamProfiles.length} apprenant(s))</span>
          </h3>
          <p className="text-xs text-[#64767e]">
            Suivi direct de vos collaborateurs : taux d&apos;avancement, formations en retard, temps passé et relances Outlook 365.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[#e5ecee] bg-[#f8fbfb] p-3.5">
          <p className="text-[11px] font-semibold text-[#71818a]">Équipe rattachée</p>
          <p className="text-xl font-extrabold text-[#172b36] mt-1 tabular-nums">
            {teamProfiles.length}
          </p>
        </div>
        <div className="rounded-xl border border-[#e5ecee] bg-[#f8fbfb] p-3.5">
          <p className="text-[11px] font-semibold text-[#71818a]">Complétion moyenne</p>
          <p className="text-xl font-extrabold text-[#087c78] mt-1 tabular-nums">
            {avgCompletion}%
          </p>
        </div>
        <div className="rounded-xl border border-[#e5ecee] bg-[#f8fbfb] p-3.5">
          <p className="text-[11px] font-semibold text-[#71818a]">Modules en retard</p>
          <p
            className={`text-xl font-extrabold mt-1 tabular-nums ${
              totalOverdue > 0 ? 'text-[#b81d24]' : 'text-[#087c78]'
            }`}
          >
            {totalOverdue}
          </p>
        </div>
        <div className="rounded-xl border border-[#e5ecee] bg-[#f8fbfb] p-3.5">
          <p className="text-[11px] font-semibold text-[#71818a]">Temps total équipe</p>
          <p className="text-xl font-extrabold text-[#096475] mt-1 tabular-nums">
            {formatDurationSeconds(totalTeamTimeSec)}
          </p>
        </div>
      </div>

      {teamRows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#dce7e9] p-6 text-center text-xs text-[#71818a]">
          Aucun apprenant n&apos;est encore rattaché à votre profil Manager. L&apos;administrateur peut assigner des apprenants depuis &laquo;&nbsp;Utilisateurs&nbsp;&raquo;.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#e5ecee] text-[11px] font-bold text-[#71818a] bg-[#f8fbfb]">
                <th className="py-2.5 px-3">Collaborateur</th>
                <th className="py-2.5 px-3">Avancement</th>
                <th className="py-2.5 px-3">Retards</th>
                <th className="py-2.5 px-3">Temps passé</th>
                <th className="py-2.5 px-3">Score moyen</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eef3f4]">
              {teamRows.map((row) => {
                const p = row.profile;
                const reminderHref = buildOutlook365ReminderHref({
                  learnerEmail: p.email || (p.username.includes('@') ? p.username : ''),
                  learnerName: p.full_name || p.username,
                  courseTitle: row.overdueCourses[0]?.title,
                  deadlineDate: row.overdueCourses[0]?.deadline || undefined,
                  senderName: managerName,
                });

                return (
                  <tr key={p.id} className="hover:bg-[#f9fcfc]">
                    <td className="py-2.5 px-3">
                      <div className="font-bold text-[#172b36]">
                        {p.full_name || p.username}
                      </div>
                      <div className="text-[11px] text-[#71818a]">
                        {p.bu || p.company_name || '—'} · {p.fonction || 'Collaborateur'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 tabular-nums">
                      <div className="flex items-center gap-2">
                        <div className="w-20 h-2 rounded-full bg-[#e8eff1] overflow-hidden">
                          <div
                            className="h-full bg-[#00afa9]"
                            style={{ width: `${row.completionRate}%` }}
                          />
                        </div>
                        <span className="font-bold text-[#096475]">
                          {row.completionRate}% ({row.doneAssigned}/{row.totalAssigned})
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      {row.overdueCourses.length > 0 ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#fdecec] text-[#b81d24] font-bold">
                          <Clock className="w-3 h-3" />
                          <span>{row.overdueCourses.length} en retard</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#e8f8f6] text-[#087c78] font-bold">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>À jour</span>
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-[#172b36] tabular-nums">
                      {formatDurationSeconds(row.timeStats.totalSeconds)}
                    </td>
                    <td className="py-2.5 px-3 font-bold text-[#096475] tabular-nums">
                      {row.avgScore !== null ? `${row.avgScore}%` : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onInspectProfile(p.id)}
                          className="h-7 px-2.5 rounded border border-[#dce7e9] bg-white hover:bg-[#eef7f6] text-[#096475] font-bold inline-flex items-center gap-1 cursor-pointer"
                          title="Détail"
                        >
                          <Eye className="w-3 h-3" />
                          <span>Détail</span>
                        </button>
                        <button
                          type="button"
                          disabled={downloadingId === p.id}
                          onClick={() => void handleDownloadAttendance(row)}
                          className="h-7 px-2.5 rounded border border-[#dce7e9] bg-white hover:bg-[#eef7f6] text-[#096475] font-bold inline-flex items-center gap-1 cursor-pointer"
                          title="Feuille d'émargement PDF"
                        >
                          <FileDown className="w-3 h-3" />
                          <span>Émargement</span>
                        </button>
                        <a
                          href={reminderHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-7 px-2.5 rounded border border-[#cde6e4] bg-[#eef9f8] hover:bg-[#dff4f2] text-[#087c78] font-bold inline-flex items-center gap-1"
                        >
                          <Mail className="w-3 h-3" />
                          <span>Relancer</span>
                        </a>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

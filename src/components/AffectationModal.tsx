import React, { useEffect, useMemo, useState } from 'react';
import { X, Clock } from 'lucide-react';
import type { Course, EnrollmentGroup, Profile, ProgressRecord } from '../types';
import { supabaseClient } from '../lib/supabase';
import { parseDurationHours } from '../lib/i18n';
import {
  buildLearnerTimersMap,
  formatHoursToHm,
} from '../lib/learningTimer';

interface AffectationModalProps {
  course: Course | null;
  courses?: Course[];
  groups?: EnrollmentGroup[];
  progressList?: ProgressRecord[];
  onClose: () => void;
  onAssigned: () => Promise<void>;
}

export const AffectationModal: React.FC<AffectationModalProps> = ({
  course,
  courses = [],
  groups = [],
  progressList = [],
  onClose,
  onAssigned,
}) => {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(false);
  const [buFilter, setBuFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [groupName, setGroupName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!course) return;
    setSelectedIds([]);
    setGroupName('');
    setBuFilter('');
    setError('');
    setLoading(true);
    supabaseClient
      .from('profiles')
      .select('*')
      .order('full_name')
      .then(({ data, error: err }) => {
        setLoading(false);
        if (err) {
          setError('Impossible de charger la liste des collaborateurs.');
          return;
        }
        setProfiles(
          ((data as Profile[] | null) || []).filter(
            (p) => (p.role || 'apprenant').toLowerCase() !== 'admin'
          )
        );
      });
  }, [course]);

  const timersMap = useMemo(
    () =>
      buildLearnerTimersMap({
        profiles,
        courses,
        groups,
        progressList,
      }),
    [profiles, courses, groups, progressList]
  );

  const bus = useMemo(
    () => Array.from(new Set(profiles.map((p) => p.bu).filter(Boolean) as string[])).sort(),
    [profiles]
  );

  const visibleProfiles = useMemo(
    () => (buFilter ? profiles.filter((p) => p.bu === buFilter) : profiles),
    [profiles, buFilter]
  );

  if (!course) return null;

  const courseDurationHours = parseDurationHours(course.duree);

  const toggleUser = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const selectUnderTarget = () => {
    const ids = visibleProfiles
      .filter((p) => {
        const tm = timersMap[p.id];
        return tm && tm.missingAssignmentHours > 0;
      })
      .map((p) => p.id);
    setSelectedIds(ids);
  };

  const handleAssign = async () => {
    setError('');
    if (!groupName.trim()) {
      setError('Veuillez saisir un nom de groupe.');
      return;
    }
    if (selectedIds.length === 0) {
      setError('Veuillez sélectionner au moins un participant.');
      return;
    }

    setSubmitting(true);
    const today = new Date().toISOString().split('T')[0];
    const in30Days = new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];

    const rows = selectedIds.map((userId) => ({
      user_id: userId,
      course_id: course.id,
      groupe: groupName.trim(),
      date_debut: today,
      date_fin: in30Days,
    }));

    const { error: insertErr } = await supabaseClient.from('enrollments').insert(rows);
    setSubmitting(false);

    if (insertErr) {
      setError(`Erreur d'affectation : ${insertErr.message}`);
      return;
    }

    await onAssigned();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0d272c]/50 backdrop-blur-[3px] p-4">
      <div className="w-full max-w-4xl max-h-[90vh] bg-white rounded-2xl border border-[#dce7e9] shadow-2xl flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-[#e5eeee] flex items-center justify-between bg-[#f8fbfb]">
          <div>
            <h3 className="text-base font-bold text-[#096475]">
              Affecter des participants
            </h3>
            <p className="text-xs text-[#6f7d81]">
              {course.title} · Durée comptabilisée : {course.duree} (+
              {formatHoursToHm(courseDurationHours)})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="h-9 w-9 rounded-lg border border-[#dce7e9] bg-white hover:bg-[#f4f7f8] text-[#46575c] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-lg bg-[#fdf2f2] border border-[#f5c6cb] text-xs font-semibold text-[#c0392b]">
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <label className="text-xs font-bold text-[#243238]">Filtrer par BU :</label>
              <select
                value={buFilter}
                onChange={(e) => setBuFilter(e.target.value)}
                className="h-9 px-3 rounded-lg border border-[#dce7e9] text-xs bg-white"
              >
                <option value="">Toutes les BU</option>
                {bus.map((bu) => (
                  <option key={bu} value={bu}>
                    {bu}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={selectUnderTarget}
                className="h-9 px-3 rounded-lg border border-[#d6ecea] bg-[#e8f8f6] hover:bg-[#d6f2ee] text-[#087c78] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Cibler les apprenants &lt; 3h/mois</span>
              </button>
            </div>
            <span className="text-xs font-semibold text-[#096475] tabular-nums">
              {selectedIds.length} sélectionné(s)
            </span>
          </div>

          {loading ? (
            <p className="text-sm text-[#6f7d81] py-8 text-center">
              Chargement des collaborateurs...
            </p>
          ) : (
            <div className="border border-[#e4ecee] rounded-xl overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#edf7f6] text-[#096475] border-b border-[#dce8e9]">
                    <th className="py-2.5 px-3 w-10">Choix</th>
                    <th className="py-2.5 px-3">Nom complet</th>
                    <th className="py-2.5 px-3">BU / Fonction</th>
                    <th className="py-2.5 px-3">Timer 3h / mois</th>
                    <th className="py-2.5 px-3">Alignement cours</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleProfiles.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-[#6f7d81]">
                        Aucun collaborateur trouvé.
                      </td>
                    </tr>
                  ) : (
                    visibleProfiles.map((p) => {
                      const timer = timersMap[p.id];
                      const isSelected = selectedIds.includes(p.id);
                      const projected = timer
                        ? timer.totalCoveredHours + (isSelected ? courseDurationHours : 0)
                        : courseDurationHours;

                      return (
                        <tr
                          key={p.id}
                          className="border-b border-[#edf3f4] last:border-0 hover:bg-[#f8fbfb]"
                        >
                          <td className="py-2.5 px-3">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleUser(p.id)}
                              className="accent-[#00afa9] cursor-pointer"
                            />
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-[#243238]">
                              {p.full_name || p.username}
                            </div>
                            {p.matricule && (
                              <div className="text-[11px] font-mono-tabular text-[#71818a]">
                                {p.matricule}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-[#5d6c71]">
                            {[p.bu, p.fonction].filter(Boolean).join(' · ') || '—'}
                          </td>
                          <td className="py-2.5 px-3 tabular-nums">
                            {timer ? (
                              <div>
                                <div className="font-bold text-[#172b36]">
                                  {formatHoursToHm(timer.completedThisMonthHours)} / 3h 00
                                </div>
                                <div className="text-[11px] text-[#71818a]">
                                  {timer.remainingTimerHours === 0
                                    ? 'Objectif mensuel atteint'
                                    : `Reste ${formatHoursToHm(timer.remainingTimerHours)} dans le timer`}
                                </div>
                              </div>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="py-2.5 px-3 tabular-nums">
                            {timer ? (
                              <div className="space-y-0.5">
                                <span
                                  className={`text-[11px] font-bold ${
                                    projected >= 3 ? 'text-[#16a34a]' : 'text-[#d97706]'
                                  }`}
                                >
                                  {isSelected
                                    ? `Planifié après ajout : ${formatHoursToHm(projected)}`
                                    : timer.missingAssignmentHours > 0
                                    ? `Manque ${formatHoursToHm(timer.missingAssignmentHours)}`
                                    : `Couvert (${formatHoursToHm(timer.totalCoveredHours)})`}
                                </span>
                              </div>
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-[#243238] mb-1">
              Nom du groupe / de la session *
            </label>
            <input
              type="text"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder="Ex : Cohorte Manager T4 2026"
              className="w-full h-10 px-3 rounded-lg border border-[#dce7e9] text-sm focus:outline-none focus:border-[#00afa9]"
            />
          </div>
        </div>

        <div className="px-6 py-4 border-t border-[#e5eeee] bg-[#f8fbfb] flex justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-4 rounded-lg border border-[#dce7e9] bg-white text-xs font-bold text-[#46575c] cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={handleAssign}
            className="h-10 px-4 rounded-lg bg-[#00afa9] hover:bg-[#096475] text-white text-xs font-bold cursor-pointer"
          >
            {submitting ? 'Affectation...' : 'Valider le groupe'}
          </button>
        </div>
      </div>
    </div>
  );
};

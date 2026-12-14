import React, { useEffect, useState } from 'react';
import { X, ChevronRight, Download, ArrowLeft, UserMinus } from 'lucide-react';
import type {
  Course,
  CourseReassignmentRecord,
  EnrollmentGroup,
  Profile,
  ProgressRecord,
} from '../types';
import { exportCourseGroupCsv } from '../lib/exportCsv';
import { findMatchingReassignmentRecord, supabaseClient } from '../lib/supabase';
import { normalizeQuizSettings } from '../lib/lmsEnhancements';

interface SessionModalProps {
  course: Course | null;
  groups: EnrollmentGroup[];
  profiles: Profile[];
  progressList: ProgressRecord[];
  reassignments?: CourseReassignmentRecord[];
  onClose: () => void;
  onUpdated?: () => Promise<void>;
}

export const SessionModal: React.FC<SessionModalProps> = ({
  course,
  groups,
  profiles,
  progressList,
  reassignments = [],
  onClose,
  onUpdated,
}) => {
  const [selectedGroupName, setSelectedGroupName] = useState<string | null>(null);
  const [removingUserId, setRemovingUserId] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  useEffect(() => {
    setSelectedGroupName(null);
    setRemovingUserId(null);
    setActionMsg(null);
  }, [course?.id]);

  if (!course) return null;

  const quizSettings = normalizeQuizSettings(course.quiz_settings);
  const courseGroups = groups.filter((g) => g.coursId === course.id);
  const selectedGroup = selectedGroupName
    ? courseGroups.find((g) => g.nom === selectedGroupName) || null
    : null;

  const handleRemoveParticipant = async (userId: string) => {
    if (!selectedGroup) return;
    setRemovingUserId(userId);
    setActionMsg(null);
    const { error } = await supabaseClient
      .from('enrollments')
      .delete()
      .eq('course_id', course.id)
      .eq('groupe', selectedGroup.nom)
      .eq('user_id', userId);
    setRemovingUserId(null);

    if (error) {
      setActionMsg(`Impossible de retirer le participant : ${error.message}`);
      return;
    }
    if (onUpdated) {
      await onUpdated();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172b36]/50 backdrop-blur-[3px] p-4">
      <div className="w-full max-w-2xl max-h-[85vh] bg-white rounded-2xl border border-[#e5ecee] shadow-2xl flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-[#e5ecee] flex items-center justify-between bg-[#f6f9fa] gap-4">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-[#172b36] truncate">
              {selectedGroup
                ? `Groupe : ${selectedGroup.nom}`
                : `Sessions · ${course.title}`}
            </h3>
            <p className="text-xs text-[#71818a] tabular-nums mt-0.5">
              {selectedGroup
                ? `${selectedGroup.participants.length} participant(s)`
                : `${courseGroups.length} session(s) enregistrée(s)`}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {selectedGroup && (
              <button
                type="button"
                onClick={() =>
                  exportCourseGroupCsv({
                    course,
                    group: selectedGroup,
                    profiles,
                    progressList,
                  })
                }
                className="h-9 px-3 rounded-lg border border-[#d6ecea] bg-[#e8f8f6] hover:bg-[#d6f2ee] text-[#087c78] text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Exporter ce groupe</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer"
              className="h-9 w-9 rounded-lg border border-[#e5ecee] bg-white hover:bg-[#f6f9fa] text-[#46575c] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {actionMsg && (
            <div className="mb-4 p-3 rounded-lg border border-[#f2d0cd] bg-[#fdf2f2] text-xs font-semibold text-[#c0392b]">
              {actionMsg}
            </div>
          )}

          {selectedGroup ? (
            <div className="space-y-4">
              <div className="text-xs text-[#5d6c71] flex flex-wrap gap-4 pb-3 border-b border-[#eef3f4]">
                <span>
                  <strong className="text-[#172b36]">Cours :</strong> {course.title}
                </span>
                <span className="tabular-nums">
                  <strong className="text-[#172b36]">Période :</strong>{' '}
                  {selectedGroup.dateDebut} → {selectedGroup.dateFin}
                </span>
              </div>

              {selectedGroup.participants.length === 0 ? (
                <p className="text-sm text-[#71818a] py-6 text-center">
                  Aucun participant rattaché.
                </p>
              ) : (
                <div className="border border-[#e5ecee] rounded-xl overflow-hidden">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#f6f9fa] text-[#71818a] border-b border-[#e5ecee]">
                        <th className="py-2.5 px-3.5 font-bold uppercase text-[10px] tracking-wider">
                          Collaborateur
                        </th>
                        <th className="py-2.5 px-3.5 font-bold uppercase text-[10px] tracking-wider">
                          BU / Fonction
                        </th>
                        <th className="py-2.5 px-3.5 font-bold uppercase text-[10px] tracking-wider">
                          Statut
                        </th>
                        <th className="py-2.5 px-3.5 font-bold uppercase text-[10px] tracking-wider text-right">
                          Score
                        </th>
                        <th className="py-2.5 px-3.5 font-bold uppercase text-[10px] tracking-wider text-right">
                          Action
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#eef3f4]">
                      {selectedGroup.participants.map((p, idx) => {
                        const prof = profiles.find(
                          (pr) => pr.id === p.user_id || pr.username === p.user_id
                        );
                        const prog = progressList.find(
                          (r) =>
                            r.course_id === course.id &&
                            (r.user_id === p.user_id ||
                              (prof?.username && r.user_id === prof.username))
                        );
                        const reassignRec = findMatchingReassignmentRecord(
                          reassignments,
                          course.id,
                          [p.user_id, prof?.id, prof?.username]
                        );
                        const done = Boolean(prog?.completed && prog?.passed !== false);
                        const attemptsUsed = Math.max(
                          Number(prog?.attempts_count) || 0,
                          reassignRec?.status === 'reassignment_required'
                            ? reassignRec.attemptsFailed
                            : 0
                        );
                        const isLocked =
                          !done &&
                          (reassignRec?.status === 'reassignment_required' ||
                            attemptsUsed >= quizSettings.maxAttempts);
                        return (
                          <tr key={`${p.user_id}-${idx}`} className="bg-white">
                            <td className="py-2.5 px-3.5 font-semibold text-[#172b36]">
                              <div>{prof?.full_name || p.nom || prof?.username || p.user_id}</div>
                              {reassignRec && reassignRec.reassignmentCount > 0 && !done && (
                                <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-[#fff4e3] text-[#9b5b10] text-[10px] font-bold">
                                  Réaffectation · Cycle #{reassignRec.reassignmentCount + 1}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3.5 text-[#71818a]">
                              {[prof?.bu || p.bu, prof?.fonction || p.fonction]
                                .filter(Boolean)
                                .join(' · ') || '—'}
                            </td>
                            <td className="py-2.5 px-3.5 font-semibold">
                              <span
                                className={`inline-block px-2 py-0.5 rounded text-[11px] font-bold ${
                                  done
                                    ? 'bg-[#e7f7ef] text-[#26845c]'
                                    : isLocked
                                    ? 'bg-[#fdecec] text-[#b81d24]'
                                    : attemptsUsed > 0
                                    ? 'bg-[#fff2e2] text-[#b45309]'
                                    : 'bg-[#fff0e8] text-[#bc7545]'
                                }`}
                              >
                                {done
                                  ? 'Terminé'
                                  : isLocked
                                  ? `Non validé (${attemptsUsed}/${quizSettings.maxAttempts})`
                                  : attemptsUsed > 0
                                  ? `Échec ${attemptsUsed}/${quizSettings.maxAttempts}`
                                  : 'Non commencé'}
                              </span>
                            </td>
                            <td className="py-2.5 px-3.5 text-right font-mono-tabular font-semibold text-[#172b36]">
                              {prog?.score != null ? `${prog.score}%` : '—'}
                            </td>
                            <td className="py-2.5 px-3.5 text-right">
                              <button
                                type="button"
                                disabled={removingUserId === p.user_id}
                                onClick={() => void handleRemoveParticipant(p.user_id)}
                                title="Retirer ce participant du groupe"
                                className="h-7 px-2 rounded-md border border-[#f2d0cd] bg-[#fdf2f2] hover:bg-[#c0392b] hover:text-white text-[#c0392b] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-50"
                              >
                                <UserMinus className="w-3 h-3" />
                                <span>Retirer</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              <button
                type="button"
                onClick={() => setSelectedGroupName(null)}
                className="text-xs font-bold text-[#087d7a] hover:underline inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Retour aux sessions</span>
              </button>
            </div>
          ) : courseGroups.length === 0 ? (
            <p className="text-sm text-[#71818a] py-8 text-center">
              Aucune session affectée pour ce cours.
            </p>
          ) : (
            <div className="space-y-3">
              {courseGroups.map((g) => {
                const doneInGroup = g.participants.filter((part) => {
                  const prof = profiles.find(
                    (pr) => pr.id === part.user_id || pr.username === part.user_id
                  );
                  return progressList.some(
                    (r) =>
                      r.course_id === course.id &&
                      r.completed &&
                      r.passed !== false &&
                      (r.user_id === part.user_id ||
                        (prof?.username && r.user_id === prof.username))
                  );
                }).length;

                return (
                  <div
                    key={`${g.id}-${g.nom}`}
                    className="p-4 rounded-xl border border-[#e5ecee] bg-[#fbfdfd] hover:border-[#00afa9] transition-colors flex flex-wrap items-center justify-between gap-3"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedGroupName(g.nom)}
                      className="text-left flex-1 min-w-[200px] cursor-pointer"
                    >
                      <p className="text-sm font-bold text-[#172b36]">{g.nom}</p>
                      <p className="text-xs text-[#71818a] mt-1 tabular-nums">
                        {g.dateDebut} → {g.dateFin} · {g.participants.length} participant(s) ·{' '}
                        {doneInGroup} terminé(s)
                      </p>
                    </button>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          exportCourseGroupCsv({
                            course,
                            group: g,
                            profiles,
                            progressList,
                          })
                        }
                        className="h-8 px-3 rounded-lg border border-[#d6ecea] bg-[#e8f8f6] hover:bg-[#00afa9] hover:text-white text-[#087c78] text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Exporter CSV</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedGroupName(g.nom)}
                        aria-label={`Voir le groupe ${g.nom}`}
                        className="h-8 w-8 rounded-lg border border-[#e5ecee] bg-white hover:bg-[#f6f9fa] text-[#46575c] flex items-center justify-center cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="px-6 py-3.5 border-t border-[#e5ecee] bg-[#f6f9fa] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-lg bg-[#00afa9] hover:bg-[#087d7a] text-white text-xs font-bold cursor-pointer"
          >
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
};

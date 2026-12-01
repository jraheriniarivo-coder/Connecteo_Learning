import React, { useEffect, useState } from 'react';
import { X, ChevronRight, Download, ArrowLeft } from 'lucide-react';
import type { Course, EnrollmentGroup, Profile, ProgressRecord } from '../types';
import { exportCourseGroupCsv } from '../lib/exportCsv';

interface SessionModalProps {
  course: Course | null;
  groups: EnrollmentGroup[];
  profiles: Profile[];
  progressList: ProgressRecord[];
  onClose: () => void;
}

export const SessionModal: React.FC<SessionModalProps> = ({
  course,
  groups,
  profiles,
  progressList,
  onClose,
}) => {
  const [selectedGroup, setSelectedGroup] = useState<EnrollmentGroup | null>(null);

  useEffect(() => {
    setSelectedGroup(null);
  }, [course?.id]);

  if (!course) return null;

  const courseGroups = groups.filter((g) => g.coursId === course.id);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0d272c]/50 backdrop-blur-[3px] p-4">
      <div className="w-full max-w-2xl max-h-[85vh] bg-white rounded-2xl border border-[#dce7e9] shadow-2xl flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-[#e5eeee] flex items-center justify-between bg-[#f8fbfb] gap-4">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-[#096475] truncate">
              {selectedGroup
                ? `Groupe : ${selectedGroup.nom}`
                : `Sessions · ${course.title}`}
            </h3>
            <p className="text-xs text-[#6f7d81] tabular-nums">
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
                className="h-9 px-3 rounded-lg border border-[#d6ecea] bg-[#edf7f6] hover:bg-[#dff2f0] text-[#096475] text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Exporter ce groupe</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer"
              className="h-9 w-9 rounded-lg border border-[#dce7e9] bg-white hover:bg-[#f4f7f8] text-[#46575c] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {selectedGroup ? (
            <div className="space-y-4">
              <div className="text-xs text-[#5d6c71] flex flex-wrap gap-4 pb-3 border-b border-[#edf3f4]">
                <span>
                  <strong className="text-[#243238]">Cours :</strong> {course.title}
                </span>
                <span className="tabular-nums">
                  <strong className="text-[#243238]">Période :</strong>{' '}
                  {selectedGroup.dateDebut} → {selectedGroup.dateFin}
                </span>
              </div>

              {selectedGroup.participants.length === 0 ? (
                <p className="text-sm text-[#6f7d81] py-6 text-center">
                  Aucun participant rattaché.
                </p>
              ) : (
                <div className="border border-[#e4ecee] rounded-xl overflow-hidden">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#edf7f6] text-[#096475] border-b border-[#dce8e9]">
                        <th className="py-2.5 px-3.5 font-bold">Collaborateur</th>
                        <th className="py-2.5 px-3.5 font-bold">BU / Fonction</th>
                        <th className="py-2.5 px-3.5 font-bold">Statut</th>
                        <th className="py-2.5 px-3.5 font-bold text-right">Score</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#edf3f4]">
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
                        const done = Boolean(prog?.completed);
                        return (
                          <tr key={`${p.user_id}-${idx}`} className="bg-white">
                            <td className="py-2.5 px-3.5 font-semibold text-[#243238]">
                              {prof?.full_name || p.nom || prof?.username || p.user_id}
                            </td>
                            <td className="py-2.5 px-3.5 text-[#6f7d81]">
                              {[prof?.bu || p.bu, prof?.fonction || p.fonction]
                                .filter(Boolean)
                                .join(' · ') || '—'}
                            </td>
                            <td className="py-2.5 px-3.5 font-semibold">
                              <span
                                className={done ? 'text-[#16a34a]' : 'text-[#d97706]'}
                              >
                                {done ? 'Terminé' : 'Non commencé'}
                              </span>
                            </td>
                            <td className="py-2.5 px-3.5 text-right font-mono-tabular font-semibold text-[#243238]">
                              {prog?.score != null ? `${prog.score}%` : '—'}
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
                onClick={() => setSelectedGroup(null)}
                className="text-xs font-bold text-[#096475] hover:underline inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Retour aux sessions</span>
              </button>
            </div>
          ) : courseGroups.length === 0 ? (
            <p className="text-sm text-[#6f7d81] py-8 text-center">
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
                      (r.user_id === part.user_id ||
                        (prof?.username && r.user_id === prof.username))
                  );
                }).length;

                return (
                  <div
                    key={`${g.id}-${g.nom}`}
                    className="p-4 rounded-xl border border-[#dce7e9] bg-[#fbfdfd] hover:border-[#00afa9] transition-colors flex flex-wrap items-center justify-between gap-3"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedGroup(g)}
                      className="text-left flex-1 min-w-[200px] cursor-pointer"
                    >
                      <p className="text-sm font-bold text-[#096475]">{g.nom}</p>
                      <p className="text-xs text-[#6f7d81] mt-1 tabular-nums">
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
                        className="h-8 px-3 rounded-lg border border-[#d6ecea] bg-[#edf7f6] hover:bg-[#00afa9] hover:text-white text-[#096475] text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Exporter CSV</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedGroup(g)}
                        aria-label={`Voir le groupe ${g.nom}`}
                        className="h-8 w-8 rounded-lg border border-[#dce7e9] bg-white hover:bg-[#f4f7f8] text-[#46575c] flex items-center justify-center cursor-pointer"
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

        <div className="px-6 py-3.5 border-t border-[#e5eeee] bg-[#f8fbfb] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-lg bg-[#00afa9] hover:bg-[#096475] text-white text-xs font-bold cursor-pointer"
          >
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
};


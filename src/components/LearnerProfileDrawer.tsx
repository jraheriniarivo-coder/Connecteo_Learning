import React, { useState } from 'react';
import {
  X,
  Download,
  CheckCircle2,
  Clock,
  Building2,
  CalendarClock,
  RotateCcw,
  AlertTriangle,
} from 'lucide-react';
import type { Profile } from '../types';
import { exportLearnerSummaryCsv } from '../lib/exportCsv';
import { formatHoursToHm, type LearnerMonthlyTimer } from '../lib/learningTimer';
import { computeExternalAccessSummary, formatShortDateFr } from '../lib/externalAccess';
import { formatDurationSeconds, getLocalPlatformTime } from '../lib/platformTimeTracker';

export interface LearnerAssignmentItem {
  courseId: number;
  courseTitle: string;
  theme: string;
  niveau: number;
  sourceLabel: 'Affecté' | 'Obligatoire';
  groupName: string;
  period: string;
  completed: boolean;
  score: number | null;
  completedAt: string | null;
  attemptsUsed?: number;
  maxAttempts?: number;
  reassignmentStatus?: 'reassignment_required' | 'reassigned' | null;
  reassignmentCount?: number;
}

interface LearnerProfileDrawerProps {
  profile: Profile | null;
  items: LearnerAssignmentItem[];
  monthlyTimer?: LearnerMonthlyTimer;
  managerName?: string;
  onClose: () => void;
  onExtendAccess?: (profile: Profile) => void;
  onReassignCourse?: (item: LearnerAssignmentItem, profile: Profile) => Promise<void>;
}

export const LearnerProfileDrawer: React.FC<LearnerProfileDrawerProps> = ({
  profile,
  items,
  monthlyTimer,
  managerName,
  onClose,
  onExtendAccess,
  onReassignCourse,
}) => {
  const [reassigningId, setReassigningId] = useState<number | null>(null);

  if (!profile) return null;

  const accessSummary = computeExternalAccessSummary(profile);
  const localTime = getLocalPlatformTime([profile.id, profile.username]);
  const platformSeconds = Math.max(
    Number(profile.time_spent_seconds) || 0,
    localTime.totalSeconds
  );
  const completedCount = items.filter((i) => i.completed).length;
  const scored = items.filter((i) => typeof i.score === 'number');
  const avgScore =
    scored.length > 0
      ? Math.round(scored.reduce((s, i) => s + Number(i.score || 0), 0) / scored.length)
      : null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#0d272c]/45 backdrop-blur-[2px]">
      <div className="flex-1" onClick={onClose} />
      <div className="w-full max-w-xl bg-white h-full border-l border-[#dce7e9] flex flex-col shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#e5eeee] bg-[#f8fbfb] flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h3 className="text-base font-black text-[#096475] truncate">
              {profile.full_name || profile.username}
            </h3>
            <p className="text-xs text-[#6f7d81] truncate mt-0.5">
              {[
                accessSummary.userType === 'externe' ? 'Externe' : 'Interne',
                accessSummary.companyName || null,
                profile.username ? `@${profile.username}` : null,
                profile.email || null,
                profile.matricule ? `Matricule ${profile.matricule}` : null,
                profile.bu,
                profile.fonction,
                managerName ? `Manager : ${managerName}` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la fiche"
            className="h-9 w-9 rounded-lg border border-[#dce7e9] bg-white hover:bg-[#f4f7f8] text-[#46575c] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Summary metrics */}
        <div className="px-6 py-4 border-b border-[#edf3f4] space-y-3 bg-white">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 rounded-lg border border-[#e4ecee] bg-[#fbfdfd]">
              <p className="text-[11px] font-semibold text-[#6f7d81]">Assignées</p>
              <p className="text-xl font-black text-[#096475] mt-0.5 tabular-nums">
                {items.length}
              </p>
            </div>
            <div className="p-3 rounded-lg border border-[#e4ecee] bg-[#fbfdfd]">
              <p className="text-[11px] font-semibold text-[#6f7d81]">Terminées</p>
              <p className="text-xl font-black text-[#096475] mt-0.5 tabular-nums">
                {completedCount} / {items.length}
              </p>
            </div>
            <div className="p-3 rounded-lg border border-[#e4ecee] bg-[#fbfdfd]">
              <p className="text-[11px] font-semibold text-[#6f7d81]">Score moyen</p>
              <p className="text-xl font-black text-[#096475] mt-0.5 tabular-nums">
                {avgScore != null ? `${avgScore}%` : '—'}
              </p>
            </div>
            <div className="p-3 rounded-lg border border-[#cce7e5] bg-[#f6fbfb]">
              <p className="text-[11px] font-semibold text-[#087c78]">Temps plateforme</p>
              <p className="text-lg font-black text-[#087c78] mt-0.5 tabular-nums">
                {formatDurationSeconds(platformSeconds)}
              </p>
            </div>
          </div>

          {accessSummary.userType === 'externe' && (
            <div className="p-3.5 rounded-xl border border-[#cce1e1] bg-[#f6fbfb] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[#096475]">
                  <Building2 className="w-4 h-4 shrink-0" />
                  <span>{accessSummary.companyName || 'Entreprise externe'}</span>
                </div>
                {onExtendAccess && (
                  <button
                    type="button"
                    onClick={() => onExtendAccess(profile)}
                    className="h-7 px-2.5 rounded-md border border-[#d6ecea] bg-white hover:bg-[#00afa9] hover:text-white text-[#087c78] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <CalendarClock className="w-3.5 h-3.5" />
                    <span>Prolonger l&apos;accès</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5d6c71] tabular-nums">
                <span>
                  Fenêtre :{' '}
                  <strong className="text-[#172b36]">
                    {accessSummary.startDate || accessSummary.effectiveEndDate
                      ? `${formatShortDateFr(accessSummary.startDate)} → ${formatShortDateFr(
                          accessSummary.effectiveEndDate
                        )}`
                      : 'Ouvert sans échéance'}
                  </strong>
                </span>
                <span
                  className={`font-bold ${
                    accessSummary.status === 'expired'
                      ? 'text-[#c0392b]'
                      : accessSummary.status === 'extended'
                      ? 'text-[#087c78]'
                      : 'text-[#172b36]'
                  }`}
                >
                  {accessSummary.statusLabel}
                </span>
              </div>

              {accessSummary.hasExtension && (
                <p className="text-[11px] text-[#087c78]">
                  Extension congés appliquée :{' '}
                  {accessSummary.extensionDays > 0 ? `+${accessSummary.extensionDays} jour(s)` : ''}
                  {accessSummary.extensionUntil
                    ? ` jusqu'au ${formatShortDateFr(accessSummary.extensionUntil)}`
                    : ''}
                  {accessSummary.extensionReason ? ` · ${accessSummary.extensionReason}` : ''}
                </p>
              )}
            </div>
          )}

          {monthlyTimer && (
            <div className="p-3.5 rounded-xl border border-[#dce7e9] bg-[#f8fbfb] space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[#172b36]">
                  Timer mensuel ({monthlyTimer.monthLabel}) · Objectif 3h 00
                </span>
                <span
                  className={`font-mono-tabular font-bold ${
                    monthlyTimer.remainingTimerHours === 0
                      ? 'text-[#16a34a]'
                      : 'text-[#096475]'
                  }`}
                >
                  {monthlyTimer.remainingTimerHours === 0
                    ? 'Objectif atteint'
                    : `Reste ${formatHoursToHm(monthlyTimer.remainingTimerHours)}`}
                </span>
              </div>
              <div className="h-2 rounded-full bg-[#e5ecee] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#00afa9] transition-all"
                  style={{ width: `${monthlyTimer.progressPct}%` }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5d6c71] tabular-nums">
                <span>
                  Réalisé ce mois :{' '}
                  <strong className="text-[#172b36]">
                    {formatHoursToHm(monthlyTimer.completedThisMonthHours)}
                  </strong>
                </span>
                <span>
                  En attente (assigné) :{' '}
                  <strong className="text-[#172b36]">
                    {formatHoursToHm(monthlyTimer.assignedPendingHours)}
                  </strong>
                </span>
                {monthlyTimer.missingAssignmentHours > 0 && (
                  <span className="font-bold text-[#d97706]">
                    À affecter : +{formatHoursToHm(monthlyTimer.missingAssignmentHours)}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Assigned courses list */}
        <div className="flex-1 overflow-y-auto p-6 space-y-3">
          <div className="flex items-center justify-between gap-2 pb-1">
            <h4 className="text-xs font-bold text-[#096475]">
              Formations assignées et obligatoires
            </h4>
            {items.length > 0 && (
              <button
                type="button"
                onClick={() => exportLearnerSummaryCsv({ profile, items })}
                className="h-8 px-3 rounded-lg border border-[#d6ecea] bg-[#edf7f6] hover:bg-[#dff2f0] text-[#096475] text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Exporter CSV</span>
              </button>
            )}
          </div>

          {items.length === 0 ? (
            <div className="p-8 rounded-xl border border-[#e4ecee] bg-[#fbfdfd] text-center text-sm text-[#6f7d81]">
              Aucune formation assignée à ce collaborateur pour le moment.
            </div>
          ) : (
            <div className="border border-[#e4ecee] rounded-xl overflow-hidden divide-y divide-[#edf3f4]">
              {items.map((it, idx) => {
                const maxAtt = it.maxAttempts || 2;
                const usedAtt = it.attemptsUsed || 0;
                const needsReassign =
                  !it.completed &&
                  (it.reassignmentStatus === 'reassignment_required' || usedAtt >= maxAtt);
                const wasReassigned = Boolean(
                  it.reassignmentCount && it.reassignmentCount > 0 && !it.completed
                );

                return (
                  <div
                    key={`${it.courseId}-${it.groupName}-${idx}`}
                    className={`p-4 flex items-start justify-between gap-4 ${
                      needsReassign ? 'bg-[#fff9f9]' : 'bg-white hover:bg-[#fafcfd]'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-sm font-bold text-[#243238] leading-snug">
                          {it.courseTitle}
                        </p>
                        {wasReassigned && (
                          <span className="px-2 py-0.5 rounded bg-[#fff4e3] text-[#9b5b10] text-[10px] font-bold">
                            Réaffectation #{(it.reassignmentCount || 0) + (needsReassign ? 0 : 1)}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#6f7d81]">
                        {it.theme} · Niveau {it.niveau} · {it.sourceLabel}
                        {it.groupName ? ` · Groupe : ${it.groupName}` : ''}
                      </p>
                      {it.period && (
                        <p className="text-[11px] font-mono-tabular text-[#748186]">
                          Période : {it.period}
                        </p>
                      )}
                    </div>

                    <div className="text-right shrink-0 space-y-1.5">
                      {it.completed ? (
                        <div className="inline-flex items-center gap-1 text-xs font-bold text-[#16a34a]">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Validé</span>
                        </div>
                      ) : needsReassign ? (
                        <div className="inline-flex items-center gap-1 text-xs font-bold text-[#b81d24]">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>Non validé ({usedAtt}/{maxAtt})</span>
                        </div>
                      ) : usedAtt > 0 ? (
                        <div className="inline-flex items-center gap-1 text-xs font-bold text-[#b45309]">
                          <Clock className="w-3.5 h-3.5" />
                          <span>Échec {usedAtt}/{maxAtt}</span>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1 text-xs font-bold text-[#d97706]">
                          <Clock className="w-3.5 h-3.5" />
                          <span>En attente</span>
                        </div>
                      )}
                      {it.score != null && (
                        <p className="text-xs font-mono-tabular font-bold text-[#096475]">
                          Score : {it.score}%
                        </p>
                      )}
                      {needsReassign && onReassignCourse && (
                        <button
                          type="button"
                          disabled={reassigningId === it.courseId}
                          onClick={async () => {
                            setReassigningId(it.courseId);
                            try {
                              await onReassignCourse(it, profile);
                            } finally {
                              setReassigningId(null);
                            }
                          }}
                          className="h-7 px-2.5 rounded-md bg-[#00afa9] hover:bg-[#096475] disabled:opacity-50 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>{reassigningId === it.courseId ? '...' : 'Réaffecter'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};


import React, { useMemo, useState } from 'react';
import {
  Award,
  Building2,
  CalendarClock,
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  Timer,
  Users,
} from 'lucide-react';
import type { Course, EnrollmentGroup, Profile, ProgressRecord, UserCategory } from '../types';
import {
  computeExternalAccessSummary,
  formatShortDateFr,
  normalizeUserCategory,
  type ExternalAccessSummary,
} from '../lib/externalAccess';
import { buildLearnerTimersMap, formatHoursToHm } from '../lib/learningTimer';
import { exportAchievementsExcel, type AchievementExportRow } from '../lib/exportExcel';
import { exportSegmentCsv } from '../lib/exportCsv';
import { getInitials } from '../lib/i18n';

interface GlobalSegmentAnalyticsProps {
  segment: UserCategory;
  courses: Course[];
  groups: EnrollmentGroup[];
  profiles: Profile[];
  progressList: ProgressRecord[];
  onInspectProfile: (profileId: string) => void;
  onExtendExternalProfile: (profile: Profile) => void;
}

interface SegmentRealizationRow {
  key: string;
  learnerId: string;
  profile: Profile | null;
  learnerName: string;
  username: string;
  matricule: string;
  bu: string;
  fonction: string;
  userType: UserCategory;
  companyName: string;
  accessSummary: ExternalAccessSummary;
  courseId: number;
  courseTitle: string;
  theme: string;
  niveau: number;
  duree: string;
  groupName: string;
  status: 'completed' | 'inprogress' | 'not_started';
  score: number | null;
  completedAt: string | null;
}

interface SectorSlice {
  id: string;
  label: string;
  value: number;
  color: string;
}

const COMPANY_PALETTE = [
  '#00afa9',
  '#096475',
  '#5179c6',
  '#ffa900',
  '#7200a9',
  '#26845c',
  '#d97706',
  '#5d6c71',
];

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function buildRingSectorPath(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startAngle: number,
  endAngle: number
): string {
  const safeEnd = Math.min(endAngle, startAngle + 359.99);
  const oStart = polarToCartesian(cx, cy, outerR, startAngle);
  const oEnd = polarToCartesian(cx, cy, outerR, safeEnd);
  const iEnd = polarToCartesian(cx, cy, innerR, safeEnd);
  const iStart = polarToCartesian(cx, cy, innerR, startAngle);
  const largeArc = safeEnd - startAngle > 180 ? 1 : 0;

  return [
    `M ${oStart.x.toFixed(2)} ${oStart.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${oEnd.x.toFixed(2)} ${oEnd.y.toFixed(2)}`,
    `L ${iEnd.x.toFixed(2)} ${iEnd.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${iStart.x.toFixed(2)} ${iStart.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export const GlobalSegmentAnalytics: React.FC<GlobalSegmentAnalyticsProps> = ({
  segment,
  courses,
  groups,
  profiles,
  progressList,
  onInspectProfile,
  onExtendExternalProfile,
}) => {
  const isExternal = segment === 'externe';

  // Filtres Interne & Externe
  const [filterBu, setFilterBu] = useState('');
  const [filterCompany, setFilterCompany] = useState('');
  const [filterCourseId, setFilterCourseId] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterAccessStatus, setFilterAccessStatus] = useState('');

  // Mode graphique camembert/secteur
  const [pieMode, setPieMode] = useState<'status' | 'company'>('status');
  const [hoveredSliceId, setHoveredSliceId] = useState<string | null>(null);

  const segmentProfiles = useMemo(
    () =>
      profiles.filter(
        (p) =>
          (p.role || 'apprenant').toLowerCase() !== 'admin' &&
          normalizeUserCategory(p) === segment
      ),
    [profiles, segment]
  );

  const timersMap = useMemo(
    () => buildLearnerTimersMap({ profiles: segmentProfiles, courses, groups, progressList }),
    [segmentProfiles, courses, groups, progressList]
  );

  // Construction consolidée de toutes les réalisations du segment (groupes + progrès libres/obligatoires)
  const allSegmentRows = useMemo<SegmentRealizationRow[]>(() => {
    const rows: SegmentRealizationRow[] = [];
    const seenKeys = new Set<string>();

    const resolveProfile = (idOrUsername: string) =>
      profiles.find((p) => p.id === idOrUsername || p.username === idOrUsername) || null;

    // 1. Affectations de groupes
    groups.forEach((g) => {
      const course = courses.find((c) => c.id === g.coursId);
      g.participants.forEach((part) => {
        const prof = resolveProfile(part.user_id);
        if (!prof || normalizeUserCategory(prof) !== segment) return;

        const prog = progressList.find(
          (r) =>
            r.course_id === g.coursId &&
            (r.user_id === part.user_id ||
              (prof.id && r.user_id === prof.id) ||
              (prof.username && r.user_id === prof.username))
        );
        const dedupKey = `${prof.id}__${g.coursId}__${g.nom}`;
        if (seenKeys.has(dedupKey)) return;
        seenKeys.add(dedupKey);

        const accessSummary = computeExternalAccessSummary(prof);

        rows.push({
          key: dedupKey,
          learnerId: prof.id,
          profile: prof,
          learnerName: prof.full_name || part.nom || prof.username || part.user_id,
          username: prof.username || '',
          matricule: prof.matricule || part.matricule || '',
          bu: prof.bu || part.bu || '',
          fonction: prof.fonction || part.fonction || '',
          userType: segment,
          companyName: accessSummary.companyName || 'Non renseignée',
          accessSummary,
          courseId: g.coursId,
          courseTitle: course?.title || `Cours #${g.coursId}`,
          theme: course?.theme || '',
          niveau: course?.niveau || 1,
          duree: course?.duree || '30 min',
          groupName: g.nom,
          status: prog
            ? prog.completed && prog.passed !== false
              ? 'completed'
              : 'inprogress'
            : 'not_started',
          score: prog?.score ?? null,
          completedAt: prog?.completed_at ?? null,
        });
      });
    });

    // 2. Réalisations libres ou obligatoires hors groupe
    progressList.forEach((r, idx) => {
      const prof = resolveProfile(r.user_id);
      if (!prof || normalizeUserCategory(prof) !== segment) return;
      const alreadyInGroups = rows.some(
        (existing) => existing.learnerId === prof.id && existing.courseId === r.course_id
      );
      if (alreadyInGroups) return;

      const course = courses.find((c) => c.id === r.course_id);
      const accessSummary = computeExternalAccessSummary(prof);

      rows.push({
        key: `prog-${prof.id}-${r.course_id}-${idx}`,
        learnerId: prof.id,
        profile: prof,
        learnerName: prof.full_name || prof.username || r.user_id,
        username: prof.username || '',
        matricule: prof.matricule || '',
        bu: prof.bu || '',
        fonction: prof.fonction || '',
        userType: segment,
        companyName: accessSummary.companyName || 'Non renseignée',
        accessSummary,
        courseId: r.course_id,
        courseTitle: course?.title || `Cours #${r.course_id}`,
        theme: course?.theme || '',
        niveau: course?.niveau || 1,
        duree: course?.duree || '30 min',
        groupName: course?.visibility_mode === 'mandatory' ? 'Obligatoire' : 'Catalogue',
        status: r.completed && r.passed !== false ? 'completed' : 'inprogress',
        score: r.score ?? null,
        completedAt: r.completed_at ?? null,
      });
    });

    return rows;
  }, [profiles, groups, courses, progressList, segment]);

  const availableBus = useMemo(
    () =>
      Array.from(
        new Set(segmentProfiles.map((p) => p.bu).filter(Boolean) as string[])
      ).sort(),
    [segmentProfiles]
  );

  const availableCompanies = useMemo(
    () =>
      Array.from(
        new Set(
          segmentProfiles
            .map((p) => (p.company_name || '').trim())
            .filter(Boolean)
        )
      ).sort(),
    [segmentProfiles]
  );

  const filteredRows = useMemo(() => {
    return allSegmentRows.filter((row) => {
      if (!isExternal && filterBu && row.bu !== filterBu) return false;
      if (isExternal && filterCompany && row.companyName !== filterCompany) return false;
      if (filterCourseId && String(row.courseId) !== String(filterCourseId)) return false;
      if (filterStatus && row.status !== filterStatus) return false;
      if (isExternal && filterAccessStatus && row.accessSummary.status !== filterAccessStatus) {
        return false;
      }
      return true;
    });
  }, [
    allSegmentRows,
    isExternal,
    filterBu,
    filterCompany,
    filterCourseId,
    filterStatus,
    filterAccessStatus,
  ]);

  // KPIs calculés sur la sélection active
  const kpiStats = useMemo(() => {
    const totalRows = filteredRows.length;
    const completedRows = filteredRows.filter((r) => r.status === 'completed').length;
    const inProgressRows = filteredRows.filter((r) => r.status === 'inprogress').length;
    const notStartedRows = filteredRows.filter((r) => r.status === 'not_started').length;
    const completionRate =
      totalRows > 0 ? Math.round((completedRows / totalRows) * 100) : 0;

    const scored = filteredRows.filter((r) => typeof r.score === 'number');
    const avgScore =
      scored.length > 0
        ? Math.round(scored.reduce((s, r) => s + Number(r.score || 0), 0) / scored.length)
        : null;

    const scopedProfiles = segmentProfiles.filter((p) => {
      if (!isExternal && filterBu && p.bu !== filterBu) return false;
      if (isExternal && filterCompany && (p.company_name || '').trim() !== filterCompany) {
        return false;
      }
      return true;
    });

    const goalReachedCount = scopedProfiles.filter(
      (p) => timersMap[p.id]?.status === 'goal_reached'
    ).length;

    const accessCounts = scopedProfiles.reduce(
      (acc, p) => {
        const s = computeExternalAccessSummary(p);
        if (s.status === 'extended') acc.extended++;
        else if (s.status === 'expired') acc.expired++;
        else if (s.status === 'scheduled') acc.scheduled++;
        else acc.active++;
        return acc;
      },
      { active: 0, extended: 0, expired: 0, scheduled: 0 }
    );

    return {
      totalRows,
      completedRows,
      inProgressRows,
      notStartedRows,
      completionRate,
      avgScore,
      learnerCount: scopedProfiles.length,
      goalReachedCount,
      accessCounts,
    };
  }, [filteredRows, segmentProfiles, isExternal, filterBu, filterCompany, timersMap]);

  // Agrégation par BU (Interne)
  const buBreakdown = useMemo(() => {
    if (isExternal) return [];
    const map = new Map<
      string,
      { bu: string; total: number; completed: number; learners: Set<string>; avgScores: number[] }
    >();
    allSegmentRows
      .filter((r) => (!filterCourseId || String(r.courseId) === String(filterCourseId)))
      .forEach((r) => {
        const key = r.bu || 'Sans BU';
        if (!map.has(key)) {
          map.set(key, { bu: key, total: 0, completed: 0, learners: new Set(), avgScores: [] });
        }
        const entry = map.get(key)!;
        entry.total++;
        if (r.status === 'completed') entry.completed++;
        entry.learners.add(r.learnerId);
        if (typeof r.score === 'number') entry.avgScores.push(r.score);
      });

    return Array.from(map.values())
      .map((item) => ({
        bu: item.bu,
        total: item.total,
        completed: item.completed,
        learnerCount: item.learners.size,
        rate: item.total > 0 ? Math.round((item.completed / item.total) * 100) : 0,
        avgScore:
          item.avgScores.length > 0
            ? Math.round(item.avgScores.reduce((a, b) => a + b, 0) / item.avgScores.length)
            : null,
      }))
      .sort((a, b) => b.total - a.total);
  }, [isExternal, allSegmentRows, filterCourseId]);

  // Agrégation par Société (Externe)
  const companyBreakdown = useMemo(() => {
    if (!isExternal) return [];
    const map = new Map<
      string,
      {
        company: string;
        profiles: Profile[];
        total: number;
        completed: number;
        extendedCount: number;
        expiredCount: number;
        earliestStart: string | null;
        latestEnd: string | null;
      }
    >();

    segmentProfiles.forEach((p) => {
      const comp = (p.company_name || '').trim() || 'Non renseignée';
      const summary = computeExternalAccessSummary(p);
      if (!map.has(comp)) {
        map.set(comp, {
          company: comp,
          profiles: [],
          total: 0,
          completed: 0,
          extendedCount: 0,
          expiredCount: 0,
          earliestStart: summary.startDate,
          latestEnd: summary.effectiveEndDate,
        });
      }
      const entry = map.get(comp)!;
      entry.profiles.push(p);
      if (summary.hasExtension) entry.extendedCount++;
      if (summary.status === 'expired') entry.expiredCount++;
      if (summary.startDate && (!entry.earliestStart || summary.startDate < entry.earliestStart)) {
        entry.earliestStart = summary.startDate;
      }
      if (
        summary.effectiveEndDate &&
        (!entry.latestEnd || summary.effectiveEndDate > entry.latestEnd)
      ) {
        entry.latestEnd = summary.effectiveEndDate;
      }
    });

    allSegmentRows
      .filter((r) => (!filterCourseId || String(r.courseId) === String(filterCourseId)))
      .forEach((r) => {
        const comp = r.companyName || 'Non renseignée';
        if (!map.has(comp)) {
          map.set(comp, {
            company: comp,
            profiles: [],
            total: 0,
            completed: 0,
            extendedCount: 0,
            expiredCount: 0,
            earliestStart: null,
            latestEnd: null,
          });
        }
        const entry = map.get(comp)!;
        entry.total++;
        if (r.status === 'completed') entry.completed++;
      });

    return Array.from(map.values())
      .map((item) => ({
        ...item,
        learnerCount: item.profiles.length,
        rate: item.total > 0 ? Math.round((item.completed / item.total) * 100) : 0,
      }))
      .sort((a, b) => b.learnerCount - a.learnerCount || b.total - a.total);
  }, [isExternal, segmentProfiles, allSegmentRows, filterCourseId]);

  // Données du camembert / secteur
  const sectorSlices = useMemo<SectorSlice[]>(() => {
    if (isExternal && pieMode === 'company') {
      return companyBreakdown
        .filter((c) => c.total > 0 || c.learnerCount > 0)
        .map((c, idx) => ({
          id: c.company,
          label: c.company,
          value: c.total > 0 ? c.total : c.learnerCount,
          color: COMPANY_PALETTE[idx % COMPANY_PALETTE.length],
        }));
    }

    return [
      {
        id: 'completed',
        label: 'Terminé',
        value: kpiStats.completedRows,
        color: '#00afa9',
      },
      {
        id: 'inprogress',
        label: 'En cours',
        value: kpiStats.inProgressRows,
        color: '#5179c6',
      },
      {
        id: 'not_started',
        label: 'Non commencé',
        value: kpiStats.notStartedRows,
        color: '#f59e0b',
      },
    ];
  }, [isExternal, pieMode, companyBreakdown, kpiStats]);

  const totalSectorValue = useMemo(
    () => sectorSlices.reduce((s, item) => s + item.value, 0),
    [sectorSlices]
  );

  const sectorPaths = useMemo(() => {
    if (totalSectorValue === 0) return [];
    let currentAngle = 0;
    return sectorSlices
      .filter((s) => s.value > 0)
      .map((slice) => {
        const sweep = (slice.value / totalSectorValue) * 360;
        const startAngle = currentAngle;
        const endAngle = currentAngle + sweep;
        currentAngle = endAngle;
        return {
          ...slice,
          pct: Math.round((slice.value / totalSectorValue) * 100),
          path: buildRingSectorPath(100, 100, 86, 52, startAngle, endAngle),
        };
      });
  }, [sectorSlices, totalSectorValue]);

  const activeHoveredSlice = useMemo(
    () => sectorPaths.find((s) => s.id === hoveredSliceId) || null,
    [sectorPaths, hoveredSliceId]
  );

  const handleExportExcelSegment = () => {
    const mapped: AchievementExportRow[] = filteredRows.map((r) => ({
      learnerId: r.learnerId,
      learnerName: r.learnerName,
      username: r.username,
      matricule: r.matricule,
      bu: r.bu,
      fonction: r.fonction,
      userType: segment,
      companyName: isExternal ? r.companyName : 'Connecteo (Interne)',
      accessWindow: isExternal
        ? r.accessSummary.startDate || r.accessSummary.effectiveEndDate
          ? `${formatShortDateFr(r.accessSummary.startDate)} → ${formatShortDateFr(
              r.accessSummary.effectiveEndDate
            )}`
          : 'Sans échéance'
        : '—',
      extensionSummary:
        isExternal && r.accessSummary.hasExtension
          ? r.accessSummary.extensionDays > 0
            ? `+${r.accessSummary.extensionDays}j (${r.accessSummary.extensionReason || 'Congés'})`
            : `Jusqu'au ${formatShortDateFr(r.accessSummary.extensionUntil)}`
          : '—',
      courseId: r.courseId,
      courseTitle: r.courseTitle,
      theme: r.theme,
      niveau: r.niveau,
      duree: r.duree,
      groupName: r.groupName,
      status: r.status,
      score: r.score,
      completedAt: r.completedAt,
    }));

    const filterLabel = [
      isExternal ? 'Segment Externe' : 'Segment Interne',
      !isExternal && filterBu ? `BU ${filterBu}` : '',
      isExternal && filterCompany ? `Société ${filterCompany}` : '',
      filterStatus ? `Statut ${filterStatus}` : '',
    ]
      .filter(Boolean)
      .join(' · ');

    exportAchievementsExcel({
      profiles,
      courses,
      groups,
      progressList,
      achievementRows: mapped,
      filterSummary: filterLabel,
      segmentFilter: segment,
      filenamePrefix: isExternal
        ? 'Connecteo_Realisations_Externes'
        : 'Connecteo_Realisations_Internes',
    });
  };

  const handleExportCsvSegment = () => {
    const filterLabel = [
      !isExternal && filterBu ? `BU ${filterBu}` : '',
      isExternal && filterCompany ? `Société ${filterCompany}` : '',
      filterStatus ? `Statut ${filterStatus}` : '',
    ]
      .filter(Boolean)
      .join(' · ');

    exportSegmentCsv({
      segment,
      filterLabel,
      rows: filteredRows.map((r) => ({
        learnerName: r.learnerName,
        username: r.username,
        bu: r.bu,
        companyName: r.companyName,
        accessWindow:
          r.accessSummary.startDate || r.accessSummary.effectiveEndDate
            ? `${formatShortDateFr(r.accessSummary.startDate)} → ${formatShortDateFr(
                r.accessSummary.effectiveEndDate
              )}`
            : 'Sans échéance',
        extensionSummary: r.accessSummary.hasExtension
          ? r.accessSummary.extensionDays > 0
            ? `+${r.accessSummary.extensionDays}j (${r.accessSummary.extensionReason || 'Congés'})`
            : `Jusqu'au ${formatShortDateFr(r.accessSummary.extensionUntil)}`
          : 'Aucune',
        courseTitle: r.courseTitle,
        groupName: r.groupName,
        statusLabel:
          r.status === 'completed'
            ? 'Terminé'
            : r.status === 'inprogress'
            ? 'En cours'
            : 'Non commencé',
        score: r.score,
        completedAt: r.completedAt,
      })),
    });
  };

  const hasFilters = Boolean(
    filterBu || filterCompany || filterCourseId || filterStatus || filterAccessStatus
  );

  return (
    <div className="space-y-5">
      {/* Barre d'actions & filtres dédiée */}
      <div className="connecteo-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {!isExternal ? (
            <select
              value={filterBu}
              onChange={(e) => setFilterBu(e.target.value)}
              className="h-9 px-3 rounded-lg border border-[#e5ecee] text-xs bg-white font-medium text-[#172b36]"
            >
              <option value="">Toutes les BU ({availableBus.length})</option>
              {availableBus.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          ) : (
            <select
              value={filterCompany}
              onChange={(e) => setFilterCompany(e.target.value)}
              className="h-9 px-3 rounded-lg border border-[#e5ecee] text-xs bg-white font-medium text-[#172b36] min-w-[190px]"
            >
              <option value="">Toutes les sociétés ({availableCompanies.length})</option>
              {availableCompanies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          )}

          <select
            value={filterCourseId}
            onChange={(e) => setFilterCourseId(e.target.value)}
            className="h-9 px-3 rounded-lg border border-[#e5ecee] text-xs bg-white max-w-[230px]"
          >
            <option value="">Toutes les formations</option>
            {courses.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.title}
              </option>
            ))}
          </select>

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="h-9 px-3 rounded-lg border border-[#e5ecee] text-xs bg-white"
          >
            <option value="">Tous les statuts</option>
            <option value="completed">Terminé</option>
            <option value="inprogress">En cours</option>
            <option value="not_started">Non commencé</option>
          </select>

          {isExternal && (
            <select
              value={filterAccessStatus}
              onChange={(e) => setFilterAccessStatus(e.target.value)}
              className="h-9 px-3 rounded-lg border border-[#e5ecee] text-xs bg-white"
            >
              <option value="">Tous les accès</option>
              <option value="active">Accès actif</option>
              <option value="extended">Prolongé (congés)</option>
              <option value="scheduled">À venir</option>
              <option value="expired">Expiré</option>
            </select>
          )}

          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setFilterBu('');
                setFilterCompany('');
                setFilterCourseId('');
                setFilterStatus('');
                setFilterAccessStatus('');
              }}
              className="h-9 px-3 rounded-lg border border-[#d6ecea] bg-[#e8f8f6] text-xs font-bold text-[#087c78] cursor-pointer whitespace-nowrap"
            >
              Réinitialiser
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCsvSegment}
            className="h-9 px-3.5 rounded-lg border border-[#dce6e8] bg-white hover:bg-[#f6f9fa] text-[#172b36] text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[#087c78]" />
            <span>Exporter CSV</span>
          </button>
          <button
            type="button"
            onClick={handleExportExcelSegment}
            className="h-9 px-3.5 rounded-lg bg-[#00afa9] hover:bg-[#087d7a] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>
              {isExternal ? 'Exporter Externes (.xlsx)' : 'Exporter Internes (.xlsx)'}
            </span>
          </button>
        </div>
      </div>

      {/* 4 KPI cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <article className="connecteo-panel p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[#64777f]">
            <span>{isExternal ? 'Apprenants externes' : 'Collaborateurs internes'}</span>
            <span className="w-8 h-8 rounded-[9px] bg-[#e7f7f5] text-[#069a93] flex items-center justify-center">
              {isExternal ? <Building2 className="w-4 h-4" /> : <Users className="w-4 h-4" />}
            </span>
          </div>
          <div className="font-display text-[28px] font-extrabold tracking-tight text-[#172b36] my-2.5 tabular-nums">
            {kpiStats.learnerCount}
          </div>
          <div className="text-[11px] text-[#71818a] tabular-nums">
            {isExternal
              ? `${availableCompanies.length} société(s) participante(s)`
              : `${availableBus.length} BU / Pôle(s)`}
          </div>
        </article>

        <article className="connecteo-panel p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[#64777f]">
            <span>Taux de réalisation</span>
            <span className="w-8 h-8 rounded-[9px] bg-[#eaf1ff] text-[#5179c6] flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" />
            </span>
          </div>
          <div className="font-display text-[28px] font-extrabold tracking-tight text-[#172b36] my-2.5 tabular-nums">
            {kpiStats.completionRate}
            <span className="text-base ml-0.5 font-bold text-[#71818a]">%</span>
          </div>
          <div className="text-[11px] text-[#71818a] tabular-nums">
            {kpiStats.completedRows} terminée(s) sur {kpiStats.totalRows} suivi(s)
          </div>
        </article>

        <article className="connecteo-panel p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[#64777f]">
            <span>Score moyen quiz</span>
            <span className="w-8 h-8 rounded-[9px] bg-[#f0eaff] text-[#8563c4] flex items-center justify-center">
              <Award className="w-4 h-4" />
            </span>
          </div>
          <div className="font-display text-[28px] font-extrabold tracking-tight text-[#172b36] my-2.5 tabular-nums">
            {kpiStats.avgScore != null ? (
              <>
                {kpiStats.avgScore}
                <span className="text-base ml-0.5 font-bold text-[#71818a]">%</span>
              </>
            ) : (
              '—'
            )}
          </div>
          <div className="text-[11px] text-[#71818a]">Évaluations notées du segment</div>
        </article>

        <article className="connecteo-panel p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[#64777f]">
            <span>{isExternal ? 'Fenêtres d’accès' : 'Objectif 3h / mois'}</span>
            <span className="w-8 h-8 rounded-[9px] bg-[#fff2e4] text-[#d28b3e] flex items-center justify-center">
              {isExternal ? <CalendarClock className="w-4 h-4" /> : <Timer className="w-4 h-4" />}
            </span>
          </div>
          <div className="font-display text-[28px] font-extrabold tracking-tight text-[#172b36] my-2.5 tabular-nums">
            {isExternal
              ? kpiStats.accessCounts.active + kpiStats.accessCounts.extended
              : kpiStats.goalReachedCount}
            <span className="text-base ml-1 font-bold text-[#71818a]">
              / {kpiStats.learnerCount}
            </span>
          </div>
          <div className="text-[11px] text-[#71818a] tabular-nums">
            {isExternal
              ? `${kpiStats.accessCounts.extended} prolongé(s) · ${kpiStats.accessCounts.expired} expiré(s)`
              : 'Collaborateurs à 3h validées ce mois'}
          </div>
        </article>
      </section>

      {/* Graphique en secteurs (Camembert) + Répartition par BU / Société */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Camembert / Secteurs interactif */}
        <section className="xl:col-span-5 connecteo-panel p-5 flex flex-col justify-between space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-bold text-[#172b36] tracking-tight">
                {isExternal
                  ? 'Répartition des réalisations externes'
                  : 'Répartition des réalisations internes'}
              </h2>
              <p className="text-xs text-[#71818a] mt-0.5">
                Cliquez sur un secteur pour filtrer la liste ci-dessous
              </p>
            </div>

            {isExternal && (
              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#eef3f4]">
                <button
                  type="button"
                  onClick={() => {
                    setPieMode('status');
                    setHoveredSliceId(null);
                  }}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                    pieMode === 'status'
                      ? 'bg-white text-[#087c78] shadow-xs'
                      : 'text-[#64767e]'
                  }`}
                >
                  Par statut
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPieMode('company');
                    setHoveredSliceId(null);
                  }}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                    pieMode === 'company'
                      ? 'bg-white text-[#087c78] shadow-xs'
                      : 'text-[#64767e]'
                  }`}
                >
                  Par société
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-6">
            <div className="relative w-44 h-44 shrink-0">
              <svg viewBox="0 0 200 200" className="w-full h-full">
                {sectorPaths.length === 0 ? (
                  <circle
                    cx="100"
                    cy="100"
                    r="69"
                    fill="none"
                    stroke="#edf3f4"
                    strokeWidth="34"
                  />
                ) : (
                  sectorPaths.map((slice) => {
                    const isHovered = hoveredSliceId === slice.id;
                    return (
                      <path
                        key={slice.id}
                        d={slice.path}
                        fill={slice.color}
                        stroke="#ffffff"
                        strokeWidth="2"
                        className="cursor-pointer transition-opacity"
                        style={{
                          opacity: hoveredSliceId && !isHovered ? 0.55 : 1,
                        }}
                        onMouseEnter={() => setHoveredSliceId(slice.id)}
                        onMouseLeave={() => setHoveredSliceId(null)}
                        onClick={() => {
                          if (isExternal && pieMode === 'company') {
                            setFilterCompany((prev) => (prev === slice.id ? '' : slice.id));
                          } else {
                            setFilterStatus((prev) => (prev === slice.id ? '' : slice.id));
                          }
                        }}
                      />
                    );
                  })
                )}
              </svg>

              {/* Centre du camembert */}
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-4">
                <span className="font-display text-2xl font-extrabold text-[#172b36] tabular-nums leading-none">
                  {activeHoveredSlice
                    ? `${activeHoveredSlice.pct}%`
                    : `${kpiStats.completionRate}%`}
                </span>
                <span className="text-[10px] font-semibold text-[#71818a] mt-1 max-w-[90px] truncate">
                  {activeHoveredSlice
                    ? activeHoveredSlice.label
                    : totalSectorValue > 0
                    ? 'Complétion'
                    : 'Aucune donnée'}
                </span>
              </div>
            </div>

            <div className="flex-1 w-full space-y-2.5">
              {sectorSlices.map((slice) => {
                const pct =
                  totalSectorValue > 0 ? Math.round((slice.value / totalSectorValue) * 100) : 0;
                const isSelected =
                  (isExternal && pieMode === 'company' && filterCompany === slice.id) ||
                  (!(isExternal && pieMode === 'company') && filterStatus === slice.id);
                return (
                  <button
                    key={slice.id}
                    type="button"
                    onMouseEnter={() => setHoveredSliceId(slice.id)}
                    onMouseLeave={() => setHoveredSliceId(null)}
                    onClick={() => {
                      if (isExternal && pieMode === 'company') {
                        setFilterCompany((prev) => (prev === slice.id ? '' : slice.id));
                      } else {
                        setFilterStatus((prev) => (prev === slice.id ? '' : slice.id));
                      }
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#e8f8f6] text-[#087c78] font-bold'
                        : 'hover:bg-[#f6f9fa] text-[#172b36]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: slice.color }}
                      />
                      <span className="truncate">{slice.label}</span>
                    </span>
                    <span className="font-mono-tabular text-[11px] text-[#5d6c71] shrink-0 ml-2">
                      <strong className="text-[#172b36]">{slice.value}</strong> ({pct}%)
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Panneau droit : Réalisations par BU (Interne) ou Suivi par Société (Externe) */}
        <section className="xl:col-span-7 connecteo-panel p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-bold text-[#172b36] tracking-tight">
                {isExternal
                  ? 'Avancement & Fenêtres par société participante'
                  : 'Réalisations par Business Unit (BU)'}
              </h2>
              <p className="text-xs text-[#71818a] mt-0.5">
                {isExternal
                  ? 'Cliquez sur une société pour filtrer ses participants et leurs dates d’ouverture'
                  : 'Cliquez sur une BU pour filtrer ses collaborateurs et leur avancement'}
              </p>
            </div>
          </div>

          {!isExternal ? (
            buBreakdown.length === 0 ? (
              <p className="text-xs text-[#71818a] py-8 text-center">
                Aucune réalisation interne enregistrée pour le moment.
              </p>
            ) : (
              <div className="space-y-3.5 max-h-[260px] overflow-y-auto pr-1">
                {buBreakdown.map((item) => {
                  const selected = filterBu === item.bu;
                  return (
                    <button
                      key={item.bu}
                      type="button"
                      onClick={() =>
                        setFilterBu((prev) =>
                          prev === item.bu || item.bu === 'Sans BU' ? '' : item.bu
                        )
                      }
                      className={`w-full text-left p-2.5 rounded-xl border transition-colors cursor-pointer ${
                        selected
                          ? 'border-[#00afa9] bg-[#f2fbfa]'
                          : 'border-[#eef3f4] hover:border-[#cce1e1] bg-[#fbfdfd]'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="font-bold text-[#172b36]">
                          {item.bu}{' '}
                          <span className="font-normal text-[#71818a]">
                            · {item.learnerCount} apprenant(s)
                          </span>
                        </span>
                        <span className="font-mono-tabular font-bold text-[#087c78]">
                          {item.completed}/{item.total} · {item.rate}%
                          {item.avgScore != null ? ` · Moy. ${item.avgScore}%` : ''}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-[#edf2f3] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#00afa9] transition-all"
                          style={{ width: `${item.rate}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )
          ) : companyBreakdown.length === 0 ? (
            <p className="text-xs text-[#71818a] py-8 text-center">
              Aucun participant externe enregistré. Créez un utilisateur avec le statut Externe pour commencer.
            </p>
          ) : (
            <div className="space-y-3 max-h-[260px] overflow-y-auto pr-1">
              {companyBreakdown.map((item) => {
                const selected = filterCompany === item.company;
                return (
                  <button
                    key={item.company}
                    type="button"
                    onClick={() =>
                      setFilterCompany((prev) => (prev === item.company ? '' : item.company))
                    }
                    className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer space-y-2 ${
                      selected
                        ? 'border-[#00afa9] bg-[#f2fbfa]'
                        : 'border-[#eef3f4] hover:border-[#cce1e1] bg-[#fbfdfd]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-[#172b36]">
                        {item.company}{' '}
                        <span className="font-normal text-[#71818a]">
                          · {item.learnerCount} participant(s)
                        </span>
                      </span>
                      <span className="font-mono-tabular font-bold text-[#087c78]">
                        {item.completed}/{item.total} · {item.rate}%
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[#edf2f3] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#096475] transition-all"
                        style={{ width: `${item.rate}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64767e] tabular-nums">
                      <span>
                        Ouverture : {formatShortDateFr(item.earliestStart)} →{' '}
                        {formatShortDateFr(item.latestEnd)}
                      </span>
                      <span>
                        {item.extendedCount > 0
                          ? `${item.extendedCount} extension(s) congés`
                          : 'Sans extension'}
                        {item.expiredCount > 0 ? ` · ${item.expiredCount} expiré(s)` : ''}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Tableau détaillé des réalisations du segment */}
      <section className="connecteo-panel overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#e5ecee] flex flex-wrap items-center justify-between gap-2 bg-[#fbfdfd]">
          <div>
            <h2 className="text-sm font-bold text-[#172b36]">
              {isExternal
                ? 'Détail des réalisations — Participants externes'
                : 'Détail des réalisations — Collaborateurs internes'}
            </h2>
            <p className="text-[11px] text-[#71818a]">
              {filteredRows.length} ligne(s) affichée(s)
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#f6f9fa] text-[#71818a] border-b border-[#e5ecee] uppercase text-[10px] tracking-wider">
                <th className="py-3 px-4 font-bold">Apprenant</th>
                <th className="py-3 px-4 font-bold">
                  {isExternal ? 'Société' : 'BU / Fonction'}
                </th>
                {isExternal && <th className="py-3 px-4 font-bold">Ouverture &amp; Extension</th>}
                <th className="py-3 px-4 font-bold">Formation</th>
                <th className="py-3 px-4 font-bold">Groupe</th>
                {!isExternal && <th className="py-3 px-4 font-bold">Timer 3h</th>}
                <th className="py-3 px-4 font-bold">Statut</th>
                <th className="py-3 px-4 font-bold text-right">Score</th>
                <th className="py-3 px-4 font-bold text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={isExternal ? 8 : 8}
                    className="py-10 text-center text-[#71818a]"
                  >
                    Aucune réalisation trouvée pour ces filtres.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const timer = timersMap[row.learnerId];
                  return (
                    <tr
                      key={row.key}
                      className="border-b border-[#f0f3f4] last:border-0 hover:bg-[#f8fbfb]"
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <span className="w-7 h-7 rounded-full bg-[#e9f2f3] text-[#536d77] text-[10px] font-bold flex items-center justify-center shrink-0">
                            {getInitials(row.learnerName)}
                          </span>
                          <div>
                            <div className="font-bold text-[#172b36]">{row.learnerName}</div>
                            {row.username && (
                              <div className="text-[10px] font-mono-tabular text-[#71818a]">
                                @{row.username}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-4 text-[#5d6c71]">
                        {isExternal ? (
                          <div>
                            <div className="font-semibold text-[#172b36]">{row.companyName}</div>
                            {(row.bu || row.fonction) && (
                              <div className="text-[10px] text-[#71818a]">
                                {[row.bu, row.fonction].filter(Boolean).join(' · ')}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span>{[row.bu, row.fonction].filter(Boolean).join(' · ') || '—'}</span>
                        )}
                      </td>

                      {isExternal && (
                        <td className="py-3 px-4">
                          <div className="font-mono-tabular text-[11px] text-[#172b36]">
                            {row.accessSummary.startDate || row.accessSummary.effectiveEndDate
                              ? `${formatShortDateFr(
                                  row.accessSummary.startDate
                                )} → ${formatShortDateFr(row.accessSummary.effectiveEndDate)}`
                              : 'Sans échéance'}
                          </div>
                          <div
                            className={`text-[10px] font-semibold ${
                              row.accessSummary.status === 'expired'
                                ? 'text-[#c0392b]'
                                : row.accessSummary.status === 'extended'
                                ? 'text-[#087c78]'
                                : 'text-[#71818a]'
                            }`}
                          >
                            {row.accessSummary.statusLabel}
                            {row.accessSummary.extensionReason
                              ? ` · ${row.accessSummary.extensionReason}`
                              : ''}
                          </div>
                        </td>
                      )}

                      <td className="py-3 px-4 font-medium text-[#172b36]">
                        {row.courseTitle}
                      </td>

                      <td className="py-3 px-4 text-[#5d6c71]">{row.groupName || '—'}</td>

                      {!isExternal && (
                        <td className="py-3 px-4 font-mono-tabular text-[11px] text-[#5d6c71]">
                          {timer ? `${formatHoursToHm(timer.completedThisMonthHours)} / 3h 00` : '—'}
                        </td>
                      )}

                      <td className="py-3 px-4">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-[5px] text-[10px] font-bold ${
                            row.status === 'completed'
                              ? 'bg-[#e7f7ef] text-[#26845c]'
                              : row.status === 'inprogress'
                              ? 'bg-[#eaf1ff] text-[#5576bd]'
                              : 'bg-[#fff0e8] text-[#bc7545]'
                          }`}
                        >
                          {row.status === 'completed'
                            ? 'Terminé'
                            : row.status === 'inprogress'
                            ? 'En cours'
                            : 'Non commencé'}
                        </span>
                      </td>

                      <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-[#172b36]">
                        {row.score != null ? `${row.score}%` : '—'}
                      </td>

                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {isExternal && row.profile && (
                            <button
                              type="button"
                              onClick={() => onExtendExternalProfile(row.profile!)}
                              className="h-7 px-2 rounded-md border border-[#d6ecea] bg-[#e8f8f6] hover:bg-[#00afa9] hover:text-white text-[#087c78] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                            >
                              <CalendarClock className="w-3 h-3" />
                              <span>Prolonger</span>
                            </button>
                          )}
                          {row.profile && (
                            <button
                              type="button"
                              onClick={() => onInspectProfile(row.profile!.id)}
                              title="Voir la fiche complète"
                              className="h-7 px-2 rounded-md border border-[#e5ecee] bg-white hover:bg-[#f6f9fa] text-[#172b36] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-3 h-3" />
                              <span>Fiche</span>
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
      </section>
    </div>
  );
};

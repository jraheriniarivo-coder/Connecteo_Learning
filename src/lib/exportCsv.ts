import type { Course, EnrollmentGroup, Profile, ProgressRecord } from '../types';

function slugifyFilename(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

export function downloadCsvFile(filename: string, rows: string[][]): void {
  const csvContent = rows
    .map((r) => r.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(';'))
    .join('\n');
  const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function exportCourseGroupCsv(params: {
  course: Course;
  group: EnrollmentGroup;
  profiles: Profile[];
  progressList: ProgressRecord[];
}): void {
  const { course, group, profiles, progressList } = params;
  const now = new Date();

  const participantRows = group.participants.map((part) => {
    const prof = profiles.find((p) => p.id === part.user_id || p.username === part.user_id);
    const prog = progressList.find(
      (r) =>
        r.course_id === course.id &&
        (r.user_id === part.user_id || (prof?.username && r.user_id === prof.username))
    );
    const completed = Boolean(prog?.completed);
    return {
      nom: prof?.full_name || part.nom || prof?.username || part.user_id,
      username: prof?.username || '',
      matricule: prof?.matricule || part.matricule || '',
      bu: prof?.bu || part.bu || '',
      fonction: prof?.fonction || part.fonction || '',
      statut: completed ? 'Terminé' : 'Non commencé',
      score: prog?.score != null ? `${prog.score}%` : '—',
      completedAt: prog?.completed_at
        ? new Date(prog.completed_at).toLocaleString('fr-FR')
        : '—',
      completed,
    };
  });

  const completedCount = participantRows.filter((r) => r.completed).length;
  const totalCount = participantRows.length;
  const rate = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  const rows: string[][] = [
    ['EXPORT SUIVI PAR GROUPE - CONNECTEO FORMATION'],
    ['Date export', now.toLocaleString('fr-FR')],
    ['Cours', course.title],
    ['Thématique', course.theme],
    ['Groupe assigné', group.nom],
    ['Période', `${group.dateDebut || '—'} au ${group.dateFin || '—'}`],
    ['Avancement du groupe', `${completedCount}/${totalCount} (${rate}%)`],
    [],
    [
      'Nom complet',
      'Identifiant',
      'Matricule',
      'BU',
      'Fonction',
      'Cours',
      'Groupe',
      'Statut',
      'Score',
      'Date de complétion',
    ],
    ...participantRows.map((r) => [
      r.nom,
      r.username,
      r.matricule,
      r.bu,
      r.fonction,
      course.title,
      group.nom,
      r.statut,
      r.score,
      r.completedAt,
    ]),
  ];

  const filename = `export_${slugifyFilename(course.title)}_${slugifyFilename(group.nom)}_${now
    .toISOString()
    .slice(0, 10)}.csv`;
  downloadCsvFile(filename, rows);
}

export function exportLearnerSummaryCsv(params: {
  profile: Profile;
  items: Array<{
    courseTitle: string;
    theme: string;
    sourceLabel: string;
    groupName: string;
    period: string;
    completed: boolean;
    score: number | null;
    completedAt: string | null;
  }>;
}): void {
  const { profile, items } = params;
  const now = new Date();
  const rows: string[][] = [
    ['BILAN INDIVIDUEL APPRENANT - CONNECTEO FORMATION'],
    ['Apprenant', profile.full_name || profile.username],
    ['Identifiant', profile.username || ''],
    ['Matricule', profile.matricule || ''],
    ['BU', profile.bu || ''],
    ['Fonction', profile.fonction || ''],
    ['Date export', now.toLocaleString('fr-FR')],
    [],
    ['Formation', 'Thématique', 'Origine', 'Groupe', 'Période', 'Statut', 'Score', 'Date de validation'],
    ...items.map((it) => [
      it.courseTitle,
      it.theme,
      it.sourceLabel,
      it.groupName || '—',
      it.period || '—',
      it.completed ? 'Terminé' : 'En attente',
      it.score != null ? `${it.score}%` : '—',
      it.completedAt ? new Date(it.completedAt).toLocaleString('fr-FR') : '—',
    ]),
  ];

  const filename = `bilan_${slugifyFilename(profile.full_name || profile.username)}_${now
    .toISOString()
    .slice(0, 10)}.csv`;
  downloadCsvFile(filename, rows);
}

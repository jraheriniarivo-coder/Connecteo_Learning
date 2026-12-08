export type AppLanguage = 'fr' | 'en';

export const APP_STRINGS = {
  fr: {
    workspace: 'ESPACE FORMATION',
    adminSpace: 'Administration LMS',
    trainerSpace: 'Espace Formateur',
    managerSpace: 'Espace Manager',
    learnerSpace: 'Espace Apprenant',
    overview: 'Vue globale',
    courses: 'Gestion des cours',
    users: 'Utilisateurs',
    results: 'Résultats',
    extractions: 'Extractions Excel',
    dashboard: 'Tableau de bord',
    catalog: 'Catalogue',
    myCourses: 'Mes formations',
    navigation: 'Navigation',
    validations: 'Validations',
    accessRequests: "Demandes d'accès",
    previewRole: 'Prévisualiser',
    adminView: 'Administration',
    trainerView: 'Formateur',
    managerView: 'Manager',
    learnerView: 'Apprenant',
    switchToLearner: 'Passer en Vue Apprenant',
    switchToAdmin: 'Passer en Vue Administration',
    switchToTrainer: 'Passer en Espace Formateur',
    switchToManager: 'Passer en Espace Manager',
    logout: 'Déconnexion',
    supabaseConnected: 'Supabase connecté',
    liveSync: 'Base synchronisée',
    supabaseWarning: 'Connexion à vérifier',
    tagline: 'Chaque expérience est unique',
    greetingPrefix: 'Bonjour',
    welcomeAdminSub: "Voici l'activité de formation, les cohortes actives et les priorités de développement.",
    welcomeLearnerSub: 'Suivez votre progression, votre timer 3h/mois, vos scores aux quiz et vos certificats.',
    exportData: 'Exporter Excel (.xlsx)',
    newCourse: 'Nouveau cours',
    exploreCatalog: 'Explorer le catalogue',
    activeLearners: 'Apprenants actifs',
    completionRate: 'Taux de complétion',
    avgScore: 'Score moyen',
    hoursLearned: 'Heures validées',
    learningActivity: "Activité d'apprentissage",
    activitySub: 'Validations enregistrées sur la période récente',
    last6Months: '6 derniers mois',
    last3Months: '3 derniers mois',
    completion: 'Complétions',
    target: 'Objectif',
    themePriorities: 'Priorités par thématique',
    themePrioritiesSub: 'Taux de maîtrise et besoins à renforcer',
    seeAll: 'Voir tout →',
    featuredCourses: 'Formations récentes & à suivre',
    featuredCoursesSub: 'Accès rapide aux parcours publiés et aux sessions actives',
    viewCatalog: 'Voir le catalogue →',
    recentActivity: 'Activité récente des apprenants',
    recentActivitySub: 'Dernières validations et suivis en temps réel',
    viewReport: 'Voir les résultats →',
  },
  en: {
    workspace: 'LEARNING WORKSPACE',
    adminSpace: 'LMS Administration',
    trainerSpace: 'Trainer Space',
    managerSpace: 'Manager Space',
    learnerSpace: 'Learner Space',
    overview: 'Overview',
    courses: 'Course Management',
    users: 'Learners & Users',
    results: 'Results & Reports',
    extractions: 'Excel Exports',
    dashboard: 'Dashboard',
    catalog: 'Catalogue',
    myCourses: 'My Courses',
    navigation: 'Navigation',
    validations: 'Approvals',
    accessRequests: 'Access Requests',
    previewRole: 'Preview role',
    adminView: 'Administrator',
    trainerView: 'Trainer',
    managerView: 'Manager',
    learnerView: 'Learner',
    switchToLearner: 'Switch to Learner View',
    switchToAdmin: 'Switch to Admin View',
    switchToTrainer: 'Switch to Trainer View',
    switchToManager: 'Switch to Manager View',
    logout: 'Sign out',
    supabaseConnected: 'Supabase connected',
    liveSync: 'Live database sync',
    supabaseWarning: 'Check connection',
    tagline: 'Every experience is unique',
    greetingPrefix: 'Hello',
    welcomeAdminSub: 'Here is your training activity, active cohorts, and development priorities.',
    welcomeLearnerSub: 'Track your progress, monthly 3h goal timer, quiz scores, and certified results.',
    exportData: 'Export Excel (.xlsx)',
    newCourse: 'New course',
    exploreCatalog: 'Browse catalogue',
    activeLearners: 'Active learners',
    completionRate: 'Completion rate',
    avgScore: 'Average score',
    hoursLearned: 'Validated hours',
    learningActivity: 'Learning activity',
    activitySub: 'Recorded completions over recent months',
    last6Months: 'Last 6 months',
    last3Months: 'Last 3 months',
    completion: 'Completions',
    target: 'Target',
    themePriorities: 'Development priorities',
    themePrioritiesSub: 'Theme mastery and focus areas',
    seeAll: 'View all →',
    featuredCourses: 'Featured & active courses',
    featuredCoursesSub: 'Quick access to published courses and active sessions',
    viewCatalog: 'View catalogue →',
    recentActivity: 'Recent learner activity',
    recentActivitySub: 'Latest recorded completions and evaluations',
    viewReport: 'View reports →',
  },
} as const;

/**
 * Parse strings like "45 min", "1h30", "2h", "90m", "1.5 h" into hours.
 */
export function parseDurationHours(duree?: string | null): number {
  if (!duree) return 0.5;
  const s = duree.toLowerCase().trim();
  const hhmm = s.match(/(\d+(?:[.,]\d+)?)\s*h(?:\s*(\d+))?/);
  if (hhmm) {
    const h = parseFloat(hhmm[1].replace(',', '.')) || 0;
    const m = hhmm[2] ? parseInt(hhmm[2], 10) || 0 : 0;
    return h + m / 60;
  }
  const mins = s.match(/(\d+)\s*m/);
  if (mins) {
    return (parseInt(mins[1], 10) || 0) / 60;
  }
  const plainNum = parseFloat(s.replace(',', '.'));
  if (!Number.isNaN(plainNum) && plainNum > 0) {
    return plainNum > 10 ? plainNum / 60 : plainNum;
  }
  return 0.5;
}

export function getInitials(name?: string | null): string {
  const clean = (name || 'U').trim();
  if (!clean) return 'U';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

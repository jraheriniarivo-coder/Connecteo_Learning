import type { UserRole } from '../types';

export type PlatformThemeId =
  | 'normal'
  | 'dark'
  | 'noel'
  | 'nouvel_an'
  | 'easter'
  | 'madagascar'
  | 'halloween';

export type SeasonalThemeId = Exclude<PlatformThemeId, 'dark'>;

export type AdminPersonalTheme = 'follow_global' | 'normal' | 'dark';

export interface PlatformThemeMeta {
  id: PlatformThemeId;
  label: string;
  shortLabel: string;
  periodLabel: string;
  description: string;
  swatches: [string, string, string];
  adminOnly?: boolean;
  seasonalHighlight?: boolean;
}

export const PLATFORM_THEMES: PlatformThemeMeta[] = [
  {
    id: 'normal',
    label: 'Thème normal',
    shortLabel: 'Normal',
    periodLabel: 'Standard Connecteo',
    description:
      'Interface claire et épurée Connecteo telle que configurée par défaut.',
    swatches: ['#00afa9', '#096475', '#f6f9fa'],
  },
  {
    id: 'dark',
    label: 'Thème sombre',
    shortLabel: 'Sombre',
    periodLabel: 'Admin uniquement',
    description:
      'Mode sombre personnel réservé exclusivement à votre session Administrateur.',
    swatches: ['#0c161b', '#132229', '#18c4bd'],
    adminOnly: true,
  },
  {
    id: 'noel',
    label: 'Thème Noël',
    shortLabel: 'Noël',
    periodLabel: 'Décembre · De saison',
    description:
      'Flocons de neige animés, étoiles dorées scintillantes et couronne de houx.',
    swatches: ['#0b8a77', '#c0392b', '#d4af37'],
    seasonalHighlight: true,
  },
  {
    id: 'nouvel_an',
    label: 'Thème Nouvel An',
    shortLabel: 'Nouvel An',
    periodLabel: 'Janvier',
    description:
      'Feux d’artifice stylisés, confettis dorés flottants et éclats festifs.',
    swatches: ['#096475', '#d4a017', '#eef5fa'],
  },
  {
    id: 'easter',
    label: 'Thème Pâques (Easter)',
    shortLabel: 'Pâques',
    periodLabel: 'Printemps',
    description:
      'Œufs décorés pastel, fleurs printanières et papillons en mouvement doux.',
    swatches: ['#e88db4', '#7fc8a9', '#f4c95d'],
  },
  {
    id: 'madagascar',
    label: 'Fête nationale Madagascar',
    shortLabel: 'Madagascar',
    periodLabel: 'Mois de Juin · 26 Jona',
    description:
      'Rubans tricolores rouge-vert-blanc, Ravinala et lanternes festives de juin.',
    swatches: ['#c82829', '#007e3a', '#f7faf8'],
  },
  {
    id: 'halloween',
    label: 'Thème Halloween',
    shortLabel: 'Halloween',
    periodLabel: 'Octobre',
    description:
      'Citrouille lumineuse animée, chauves-souris nocturnes et feuilles d’automne.',
    swatches: ['#e67e22', '#6c3483', '#2c3e50'],
  },
];

const SEASONAL_THEME_KEY = 'connecteo_platform_theme_v1';
const ADMIN_PERSONAL_THEME_KEY = 'connecteo_admin_personal_theme_v1';
const LEGACY_ADMIN_DARK_KEY = 'connecteo_admin_dark_mode_v1';
const REDUCED_MOTION_KEY = 'connecteo_theme_reduced_motion_v1';

const VALID_SEASONAL_IDS: SeasonalThemeId[] = [
  'normal',
  'noel',
  'nouvel_an',
  'easter',
  'madagascar',
  'halloween',
];

export function isSeasonalThemeId(value: string | null | undefined): value is SeasonalThemeId {
  return Boolean(value && VALID_SEASONAL_IDS.includes(value as SeasonalThemeId));
}

export function getSavedSeasonalTheme(): SeasonalThemeId {
  if (typeof window === 'undefined') return 'normal';
  try {
    const raw = window.localStorage.getItem(SEASONAL_THEME_KEY);
    return isSeasonalThemeId(raw) ? raw : 'normal';
  } catch {
    return 'normal';
  }
}

export function saveSeasonalTheme(themeId: SeasonalThemeId): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SEASONAL_THEME_KEY, themeId);
  } catch {
    // ignore storage errors
  }
}

export function getSavedAdminPersonalTheme(): AdminPersonalTheme {
  if (typeof window === 'undefined') return 'follow_global';
  try {
    const raw = window.localStorage.getItem(ADMIN_PERSONAL_THEME_KEY);
    if (raw === 'follow_global' || raw === 'normal' || raw === 'dark') {
      return raw;
    }
    if (window.localStorage.getItem(LEGACY_ADMIN_DARK_KEY) === '1') {
      return 'dark';
    }
    return 'follow_global';
  } catch {
    return 'follow_global';
  }
}

export function saveAdminPersonalTheme(pref: AdminPersonalTheme): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ADMIN_PERSONAL_THEME_KEY, pref);
    window.localStorage.setItem(LEGACY_ADMIN_DARK_KEY, pref === 'dark' ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

export function getSavedReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(REDUCED_MOTION_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveReducedMotion(reduced: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(REDUCED_MOTION_KEY, reduced ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

/**
 * Seul l'administrateur en mode Admin peut appliquer un thème personnel (sombre / normal / suivre le global).
 * Tous les autres rôles (Formateur, Manager, Apprenant) et les sessions hors admin suivent uniformément le thème global.
 */
export function resolveEffectiveTheme(params: {
  globalTheme: SeasonalThemeId;
  adminPersonalTheme: AdminPersonalTheme;
  userRole?: UserRole | null;
  workspaceMode?: 'admin' | 'learner';
}): PlatformThemeId {
  const isAdminSpace = params.userRole === 'admin' && params.workspaceMode === 'admin';
  if (isAdminSpace) {
    if (params.adminPersonalTheme === 'dark') return 'dark';
    if (params.adminPersonalTheme === 'normal') return 'normal';
  }
  return params.globalTheme;
}

export function getThemeMeta(themeId: PlatformThemeId): PlatformThemeMeta {
  return (
    PLATFORM_THEMES.find((t) => t.id === themeId) || PLATFORM_THEMES[0]
  );
}

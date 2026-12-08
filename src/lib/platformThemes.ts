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
      'Traîneau du Père Noël, lutins qui courent, flocons de neige et sapin illuminé.',
    swatches: ['#0b8a77', '#d62828', '#d4af37'],
    seasonalHighlight: true,
  },
  {
    id: 'nouvel_an',
    label: 'Thème Nouvel An',
    shortLabel: 'Nouvel An',
    periodLabel: 'Janvier',
    description:
      'Feux d’artifice animés, fusées festives et pluie de confettis dorés.',
    swatches: ['#096475', '#d4a017', '#eef5fa'],
  },
  {
    id: 'easter',
    label: 'Thème Pâques (Easter)',
    shortLabel: 'Pâques',
    periodLabel: 'Printemps',
    description:
      'Lapins de Pâques en aller-retour, œufs décorés, fleurs et papillons.',
    swatches: ['#e88db4', '#7fc8a9', '#f4c95d'],
  },
  {
    id: 'madagascar',
    label: 'Fête nationale Madagascar',
    shortLabel: 'Madagascar',
    periodLabel: 'Mois de Juin · 26 Jona',
    description:
      'Drapeau national flottant (blanc, rouge #fc3d32, vert #007e3a), Ravinala et lampions.',
    swatches: ['#fc3d32', '#007e3a', '#ffffff'],
  },
  {
    id: 'halloween',
    label: 'Thème Halloween',
    shortLabel: 'Halloween',
    periodLabel: 'Octobre',
    description:
      'Sorcière sur balai, momie en mouvement, chauves-souris et citrouille lumineuse.',
    swatches: ['#f37316', '#5b2c83', '#1f162b'],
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

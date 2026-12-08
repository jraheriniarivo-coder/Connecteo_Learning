import type { Course } from '../types';

export const DEFAULT_THEMES: string[] = [
  'Management',
  'Communication',
  'Commerciale',
  'Relation client',
  'Soft skills',
];

export const THEME_COLOR_PALETTE: string[] = [
  '#00afa9',
  '#096475',
  '#ffa900',
  '#7200a9',
  '#8bbec0',
  '#26845c',
  '#5179c6',
  '#bc7545',
];

const CUSTOM_THEMES_STORAGE_KEY = 'connecteo_custom_themes_v1';

function normalizeThemeLabel(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

export function loadCustomThemes(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CUSTOM_THEMES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => normalizeThemeLabel(String(item || '')))
      .filter(Boolean);
  } catch {
    return [];
  }
}

export function saveCustomThemes(themes: string[]): string[] {
  const unique: string[] = [];
  const seen = new Set<string>();
  themes.forEach((item) => {
    const clean = normalizeThemeLabel(item);
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    unique.push(clean);
  });

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(CUSTOM_THEMES_STORAGE_KEY, JSON.stringify(unique));
    } catch {
      // ignore storage quota errors
    }
  }
  return unique;
}

export function addCustomTheme(rawTheme: string): {
  added: string;
  themes: string[];
} {
  const clean = normalizeThemeLabel(rawTheme);
  const existing = loadCustomThemes();
  if (!clean) {
    return { added: '', themes: getAvailableThemes([], existing) };
  }

  // Vérifie si le thème existe déjà (insensible à la casse)
  const allDefaultsAndCustom = [...DEFAULT_THEMES, ...existing];
  const matchedExisting = allDefaultsAndCustom.find(
    (t) => t.toLowerCase() === clean.toLowerCase()
  );
  if (matchedExisting) {
    return { added: matchedExisting, themes: getAvailableThemes([], existing) };
  }

  const nextCustom = saveCustomThemes([...existing, clean]);
  return { added: clean, themes: getAvailableThemes([], nextCustom) };
}

export function getAvailableThemes(
  courses: Course[] = [],
  customThemesOverride?: string[]
): string[] {
  const custom = customThemesOverride ?? loadCustomThemes();
  const result: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (label?: string | null) => {
    const clean = normalizeThemeLabel(String(label || ''));
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    result.push(clean);
  };

  DEFAULT_THEMES.forEach(pushUnique);
  custom.forEach(pushUnique);
  courses.forEach((c) => pushUnique(c.theme));

  return result;
}

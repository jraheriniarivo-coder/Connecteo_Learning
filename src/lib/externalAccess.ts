import type { Profile, UserCategory } from '../types';

export interface ExternalProfileMeta {
  user_type: UserCategory;
  company_name?: string | null;
  access_start_date?: string | null;
  access_end_date?: string | null;
  extension_days?: number | null;
  extension_until?: string | null;
  extension_reason?: string | null;
}

export interface ExternalAccessSummary {
  userType: UserCategory;
  companyName: string;
  startDate: string | null;
  baseEndDate: string | null;
  extensionDays: number;
  extensionUntil: string | null;
  extensionReason: string;
  effectiveEndDate: string | null;
  hasExtension: boolean;
  status: 'internal' | 'unlimited' | 'scheduled' | 'active' | 'extended' | 'expired';
  statusLabel: string;
  daysRemaining: number | null;
  isAccessible: boolean;
}

const META_STORAGE_KEY = 'connecteo_profile_ext_meta_v1';

export function normalizeUserCategory(profile?: Partial<Profile> | null): UserCategory {
  const raw = String(profile?.user_type || '').toLowerCase().trim();
  if (raw === 'externe' || raw === 'external') return 'externe';
  if (raw === 'interne' || raw === 'internal') return 'interne';
  if (profile?.company_name && profile.company_name.trim().length > 0) return 'externe';
  return 'interne';
}

export function addDaysIso(dateStr: string, days: number): string {
  const clean = dateStr.slice(0, 10);
  const parts = clean.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return clean;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function formatShortDateFr(dateStr?: string | null): string {
  if (!dateStr) return '—';
  const clean = dateStr.slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return clean;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function computeExternalAccessSummary(
  profile?: Partial<Profile> | null,
  now = new Date()
): ExternalAccessSummary {
  const userType = normalizeUserCategory(profile);
  if (userType === 'interne') {
    return {
      userType: 'interne',
      companyName: '',
      startDate: null,
      baseEndDate: null,
      extensionDays: 0,
      extensionUntil: null,
      extensionReason: '',
      effectiveEndDate: null,
      hasExtension: false,
      status: 'internal',
      statusLabel: 'Interne',
      daysRemaining: null,
      isAccessible: true,
    };
  }

  const companyName = (profile?.company_name || '').trim();
  const startDate = profile?.access_start_date ? profile.access_start_date.slice(0, 10) : null;
  const baseEndDate = profile?.access_end_date ? profile.access_end_date.slice(0, 10) : null;
  const extensionDays = Math.max(0, Number(profile?.extension_days || 0) || 0);
  const extensionUntil = profile?.extension_until ? profile.extension_until.slice(0, 10) : null;
  const extensionReason = (profile?.extension_reason || '').trim();

  let effectiveEndDate: string | null = baseEndDate;
  if (baseEndDate && extensionDays > 0) {
    effectiveEndDate = addDaysIso(baseEndDate, extensionDays);
  }
  if (extensionUntil) {
    if (!effectiveEndDate || extensionUntil > effectiveEndDate) {
      effectiveEndDate = extensionUntil;
    }
  }

  const hasExtension = Boolean(extensionDays > 0 || extensionUntil);
  const todayIso = now.toISOString().slice(0, 10);

  if (startDate && todayIso < startDate) {
    return {
      userType: 'externe',
      companyName,
      startDate,
      baseEndDate,
      extensionDays,
      extensionUntil,
      extensionReason,
      effectiveEndDate,
      hasExtension,
      status: 'scheduled',
      statusLabel: `Ouverture le ${formatShortDateFr(startDate)}`,
      daysRemaining: null,
      isAccessible: false,
    };
  }

  if (effectiveEndDate) {
    const endUtc = Date.parse(`${effectiveEndDate}T23:59:59Z`);
    const nowUtc = Date.parse(`${todayIso}T00:00:00Z`);
    const diffDays = Math.floor((endUtc - nowUtc) / 86400000);

    if (todayIso > effectiveEndDate) {
      return {
        userType: 'externe',
        companyName,
        startDate,
        baseEndDate,
        extensionDays,
        extensionUntil,
        extensionReason,
        effectiveEndDate,
        hasExtension,
        status: 'expired',
        statusLabel: `Expiré (${formatShortDateFr(effectiveEndDate)})`,
        daysRemaining: 0,
        isAccessible: false,
      };
    }

    if (hasExtension && (!baseEndDate || todayIso > baseEndDate || extensionUntil || extensionDays > 0)) {
      return {
        userType: 'externe',
        companyName,
        startDate,
        baseEndDate,
        extensionDays,
        extensionUntil,
        extensionReason,
        effectiveEndDate,
        hasExtension,
        status: 'extended',
        statusLabel:
          extensionDays > 0
            ? `Prolongé (+${extensionDays}j · J-${diffDays})`
            : `Prolongé jusqu'au ${formatShortDateFr(effectiveEndDate)}`,
        daysRemaining: Math.max(0, diffDays),
        isAccessible: true,
      };
    }

    return {
      userType: 'externe',
      companyName,
      startDate,
      baseEndDate,
      extensionDays,
      extensionUntil,
      extensionReason,
      effectiveEndDate,
      hasExtension,
      status: 'active',
      statusLabel: `Actif (J-${Math.max(0, diffDays)})`,
      daysRemaining: Math.max(0, diffDays),
      isAccessible: true,
    };
  }

  return {
    userType: 'externe',
    companyName,
    startDate,
    baseEndDate,
    extensionDays,
    extensionUntil,
    extensionReason,
    effectiveEndDate,
    hasExtension,
    status: 'unlimited',
    statusLabel: 'Ouvert (sans échéance)',
    daysRemaining: null,
    isAccessible: true,
  };
}

function readMetaStore(): Record<string, ExternalProfileMeta> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(META_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, ExternalProfileMeta>) : {};
  } catch {
    return {};
  }
}

export function saveLocalExternalProfileMeta(
  keys: Array<string | undefined | null>,
  meta: ExternalProfileMeta
): void {
  if (typeof window === 'undefined') return;
  try {
    const store = readMetaStore();
    keys
      .filter((k): k is string => Boolean(k && k.trim()))
      .forEach((k) => {
        store[k.trim()] = meta;
      });
    localStorage.setItem(META_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // ignore storage quota errors
  }
}

export function mergeProfileWithLocalExternalMeta<T extends Partial<Profile>>(profile: T): T {
  const store = readMetaStore();
  const cached =
    (profile.id ? store[profile.id] : undefined) ||
    (profile.username ? store[profile.username] : undefined);

  if (!cached) {
    return {
      ...profile,
      user_type: normalizeUserCategory(profile),
    };
  }

  const merged: T = {
    ...profile,
    user_type: profile.user_type || cached.user_type || normalizeUserCategory(profile),
    company_name: profile.company_name ?? cached.company_name ?? null,
    access_start_date: profile.access_start_date ?? cached.access_start_date ?? null,
    access_end_date: profile.access_end_date ?? cached.access_end_date ?? null,
    extension_days:
      profile.extension_days !== undefined && profile.extension_days !== null
        ? profile.extension_days
        : cached.extension_days ?? 0,
    extension_until: profile.extension_until ?? cached.extension_until ?? null,
    extension_reason: profile.extension_reason ?? cached.extension_reason ?? null,
  };

  return {
    ...merged,
    user_type: normalizeUserCategory(merged),
  };
}

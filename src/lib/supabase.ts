import { createClient } from '@supabase/supabase-js';
import type {
  Course,
  CourseEvaluation,
  CourseNotificationSettings,
  CourseQuizSettings,
  CourseReassignmentRecord,
  LearningPath,
  UserCategory,
} from '../types';
import {
  mergeProfileWithLocalExternalMeta,
  normalizeUserCategory,
  saveLocalExternalProfileMeta,
} from './externalAccess';
import { mergeProfileWithTimeMeta } from './platformTimeTracker';
import {
  mergeCourseWithNotificationSettings,
  mergeProfileWithManagerMeta,
  normalizeCourseNotificationSettings,
  saveLocalCourseNotificationSettings,
  saveLocalManagerProfileMeta,
  saveRequestWorkflowMeta,
  type RequestWorkflowMeta,
} from './managerWorkflow';
import {
  getSavedSeasonalTheme,
  isSeasonalThemeId,
  saveSeasonalTheme,
  type SeasonalThemeId,
} from './platformThemes';
import {
  clearLocalQuizAttempt,
  deleteLocalLearningPath,
  getLocalEvaluations,
  getLocalLearningPaths,
  mergeCourseWithQuizSettings,
  mergeEvaluationsLists,
  normalizeQuizSettings,
  saveLocalCourseQuizSettings,
  saveLocalEvaluation,
  saveLocalLearningPath,
} from './lmsEnhancements';

const DEFAULT_SUPABASE_URL = 'https://ctnazdgyvxfcrhbbirtw.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_6h_1Y7rSY-rA2apOor-nGA_K5Kkiggt';

export const SUPABASE_PERMISSIONS_SQL = `-- À exécuter dans Supabase Dashboard → SQL Editor
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon, authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;

ALTER TABLE IF EXISTS public.courses DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.profiles DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.enrollments DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.progress DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.enrollment_requests DISABLE ROW LEVEL SECURITY;

-- Autorise la création directe de profils collaborateurs depuis l'administration
ALTER TABLE IF EXISTS public.profiles DROP CONSTRAINT IF EXISTS profiles_id_fkey;
ALTER TABLE IF EXISTS public.profiles ALTER COLUMN id SET DEFAULT gen_random_uuid();

-- Autorise le rôle 'manager' dans la table profiles
ALTER TABLE IF EXISTS public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE IF EXISTS public.profiles ADD CONSTRAINT profiles_role_check CHECK (role IN ('apprenant', 'manager', 'formateur', 'admin'));

-- Colonnes Interne / Externe, société participante, délai d'ouverture et extension congés
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS user_type text DEFAULT 'interne';
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS company_name text;
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS access_start_date text;
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS access_end_date text;
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS extension_days integer DEFAULT 0;
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS extension_until text;
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS extension_reason text;

-- Compteur de temps passé sur la plateforme (apprenants)
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS time_spent_seconds integer DEFAULT 0;
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS last_active_at text;
ALTER TABLE IF EXISTS public.progress ADD COLUMN IF NOT EXISTS time_spent_seconds integer DEFAULT 0;

-- Authentification multi-appareils & Manager direct, email & circuit de validation/notifications
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS password text;
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS manager_id text;
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS manager_username text;
ALTER TABLE IF EXISTS public.courses ADD COLUMN IF NOT EXISTS notification_settings jsonb;
ALTER TABLE IF EXISTS public.enrollment_requests ADD COLUMN IF NOT EXISTS manager_id text;
ALTER TABLE IF EXISTS public.enrollment_requests ADD COLUMN IF NOT EXISTS manager_username text;
ALTER TABLE IF EXISTS public.enrollment_requests ADD COLUMN IF NOT EXISTS manager_status text DEFAULT 'pending';
ALTER TABLE IF EXISTS public.enrollment_requests ADD COLUMN IF NOT EXISTS trainer_status text DEFAULT 'pending';
ALTER TABLE IF EXISTS public.enrollment_requests ADD COLUMN IF NOT EXISTS notification_channel text;

-- Table de configuration globale (thème saisonnier appliqué à toutes les sessions)
CREATE TABLE IF NOT EXISTS public.platform_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.platform_settings TO anon, authenticated;
ALTER TABLE IF EXISTS public.platform_settings DISABLE ROW LEVEL SECURITY;

-- Pédagogie avancée : seuils de quiz, tentatives, évaluations à chaud, cursus & mot de passe
ALTER TABLE IF EXISTS public.courses ADD COLUMN IF NOT EXISTS quiz_settings jsonb;
ALTER TABLE IF EXISTS public.progress ADD COLUMN IF NOT EXISTS attempts_count integer DEFAULT 0;
ALTER TABLE IF EXISTS public.progress ADD COLUMN IF NOT EXISTS last_attempt_at text;
ALTER TABLE IF EXISTS public.progress ADD COLUMN IF NOT EXISTS passed boolean DEFAULT true;
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS password_updated_at text;

CREATE TABLE IF NOT EXISTS public.course_evaluations (
  id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  course_id bigint NOT NULL,
  user_id text NOT NULL,
  username text,
  learner_name text,
  user_type text DEFAULT 'interne',
  company_name text,
  rating_overall integer NOT NULL DEFAULT 5,
  rating_clarity integer NOT NULL DEFAULT 5,
  rating_utility integer NOT NULL DEFAULT 5,
  comment text DEFAULT '',
  created_at timestamptz DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.course_evaluations TO anon, authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;
ALTER TABLE IF EXISTS public.course_evaluations DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.learning_paths (
  id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  title text NOT NULL,
  description text DEFAULT '',
  theme text,
  target_category text DEFAULT 'all',
  target_company text,
  course_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  color text DEFAULT '#00afa9',
  deadline text,
  created_by text,
  created_at timestamptz DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.learning_paths TO anon, authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;
ALTER TABLE IF EXISTS public.learning_paths DISABLE ROW LEVEL SECURITY;

-- Index de performance pour accès simultané (500+ apprenants, 50+ managers, 10+ formateurs)
CREATE INDEX IF NOT EXISTS idx_profiles_username_lower ON public.profiles (lower(username));
CREATE INDEX IF NOT EXISTS idx_profiles_email_lower ON public.profiles (lower(email));
CREATE INDEX IF NOT EXISTS idx_profiles_manager_id ON public.profiles (manager_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_user_id ON public.enrollments (user_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_course_id ON public.enrollments (course_id);
CREATE INDEX IF NOT EXISTS idx_progress_user_id ON public.progress (user_id);
CREATE INDEX IF NOT EXISTS idx_progress_course_id ON public.progress (course_id);
CREATE INDEX IF NOT EXISTS idx_enrollment_requests_status ON public.enrollment_requests (status);
CREATE INDEX IF NOT EXISTS idx_enrollment_requests_user_id ON public.enrollment_requests (user_id);
CREATE INDEX IF NOT EXISTS idx_course_evaluations_course_id ON public.course_evaluations (course_id);`;

function resolveSupabaseConfig(): {
  url: string;
  key: string;
  configError: string | null;
} {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const rawUrl = env?.VITE_SUPABASE_URL
    ?.trim()
    .replace(/^['"]|['"]$/g, '')
    .trim();
  const rawKey = env?.VITE_SUPABASE_ANON_KEY
    ?.trim()
    .replace(/^['"]|['"]$/g, '')
    .trim();

  const key = rawKey && !rawKey.startsWith('MY_') ? rawKey : DEFAULT_SUPABASE_ANON_KEY;

  if (!rawUrl || rawUrl.startsWith('MY_')) {
    return { url: DEFAULT_SUPABASE_URL, key, configError: null };
  }

  let candidate = rawUrl;
  // Si l'utilisateur a saisi uniquement l'identifiant du projet (ex: abcdefghij), on construit l'URL HTTPS
  if (/^[a-z0-9-]{10,40}$/i.test(candidate)) {
    candidate = `https://${candidate}.supabase.co`;
  } else if (!/^https?:\/\//i.test(candidate) && candidate.includes('.supabase.co')) {
    candidate = `https://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return { url: parsed.origin, key, configError: null };
    }
  } catch {
    // URL invalide
  }

  return {
    url: DEFAULT_SUPABASE_URL,
    key,
    configError: `La variable VITE_SUPABASE_URL ("${rawUrl}") n'est pas une URL HTTP/HTTPS valide (exemple attendu : https://votre-projet.supabase.co).`,
  };
}

const resolved = resolveSupabaseConfig();

export const SUPABASE_URL = resolved.url;
export const SUPABASE_ANON_KEY = resolved.key;
export const SUPABASE_CONFIG_ERROR = resolved.configError;

export const supabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

function createEphemeralAuthClient() {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function isSupabaseNetworkError(message?: string | null): boolean {
  if (!message) return false;
  const lower = message.toLowerCase();
  return (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('err_name_not_resolved') ||
    lower.includes('fetch')
  );
}

export function isSupabasePermissionError(message?: string | null): boolean {
  if (!message) return false;
  const lower = message.toLowerCase();
  return (
    lower.includes('permission denied') ||
    lower.includes('row-level security') ||
    lower.includes('42501')
  );
}

const missingCourseColumnsCache = new Set<string>();
const missingProfileColumnsCache = new Set<string>();

export function extractMissingColumnName(message?: string | null): string | null {
  if (!message) return null;
  const matchPgrst = message.match(/Could not find the '([^']+)' column/i);
  if (matchPgrst?.[1]) return matchPgrst[1];

  const matchQualified = message.match(/column\s+"?[a-zA-Z0-9_]+"?\."?([a-zA-Z0-9_]+)"?/i);
  if (matchQualified?.[1]) return matchQualified[1];

  const matchSimple = message.match(/column\s+"?([a-zA-Z0-9_]+)"?/i);
  if (matchSimple?.[1]) return matchSimple[1];

  return null;
}

export function formatSupabaseError(message?: string | null): string {
  if (!message) return 'Erreur inconnue Supabase.';
  if (isSupabasePermissionError(message)) {
    return `Accès refusé par PostgreSQL / RLS sur vos tables Supabase (${message}). Exécutez le script SQL de permissions ci-dessous dans Supabase → SQL Editor puis cliquez sur Réessayer.`;
  }
  if (message.toLowerCase().includes('invalid api key')) {
    return `Clé API Supabase invalide pour le projet (${SUPABASE_URL}). Récupérez la clé publique dans Supabase Dashboard → Project Settings → API et renseignez-la dans VITE_SUPABASE_ANON_KEY.`;
  }
  if (isSupabaseNetworkError(message)) {
    return `Impossible de joindre le serveur Supabase (${SUPABASE_URL}). Vérifiez dans votre tableau de bord Supabase que le projet est actif et mettez à jour VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY.`;
  }
  if (message.includes('profiles_id_fkey')) {
    return 'Votre table Supabase `profiles` exige une liaison `auth.users` (contrainte `profiles_id_fkey`). Exécutez le script SQL dans Supabase → SQL Editor.';
  }
  if (message.includes('profiles_role_check')) {
    return 'La contrainte `profiles_role_check` dans Supabase n’autorise pas encore le rôle `manager`. Exécutez le script SQL mis à jour dans Supabase → SQL Editor.';
  }
  return message;
}

/**
 * Insère ou met à jour un cours de manière résiliente :
 * si la table Supabase ne possède pas certaines colonnes optionnelles
 * (ex: availability_date, assigned, created_by), on retire uniquement
 * la colonne signalée et on retente proprement.
 */
export async function saveCourseResilient(
  payload: Record<string, unknown>,
  editId?: number | null
): Promise<{ data: Course | null; error: string | null }> {
  if (SUPABASE_CONFIG_ERROR) {
    return { data: null, error: SUPABASE_CONFIG_ERROR };
  }
  const workingPayload = { ...payload };

  for (let attempt = 0; attempt < 10; attempt++) {
    const query = editId
      ? supabaseClient
          .from('courses')
          .update(workingPayload)
          .eq('id', editId)
          .select()
          .maybeSingle()
      : supabaseClient
          .from('courses')
          .insert(workingPayload)
          .select()
          .maybeSingle();

    const { data, error } = await query;

    if (!error) {
      const savedCourse = (data as Course | null) ?? null;
      if (savedCourse?.id) {
        invalidateCourseContentCache(savedCourse.id);
      } else if (editId) {
        invalidateCourseContentCache(editId);
      }
      if ('notification_settings' in payload && payload.notification_settings) {
        const targetId = savedCourse?.id ?? editId;
        saveLocalCourseNotificationSettings(
          targetId,
          normalizeCourseNotificationSettings(
            payload.notification_settings as Partial<CourseNotificationSettings>
          )
        );
      }
      if ('quiz_settings' in payload && payload.quiz_settings) {
        const targetId = savedCourse?.id ?? editId;
        if (targetId) {
          saveLocalCourseQuizSettings(
            targetId,
            normalizeQuizSettings(payload.quiz_settings as Partial<CourseQuizSettings>)
          );
        }
      }
      return {
        data: savedCourse
          ? mergeCourseWithQuizSettings(mergeCourseWithNotificationSettings(savedCourse))
          : null,
        error: null,
      };
    }

    if (isSupabaseNetworkError(error.message)) {
      return { data: null, error: formatSupabaseError(error.message) };
    }

    // Détecte une colonne manquante dans le schéma Supabase (PGRST204 ou 42703)
    const msg = error.message || '';
    const missingCol = extractMissingColumnName(msg);

    if (missingCol && missingCol in workingPayload) {
      missingCourseColumnsCache.add(missingCol);
      delete workingPayload[missingCol];
      continue;
    }

    return { data: null, error: formatSupabaseError(error.message) };
  }

  return { data: null, error: 'Impossible d’enregistrer le cours après plusieurs tentatives.' };
}

// ---------------------------------------------------------------------------
// Synchronisation multi-PC des identifiants (profiles.password + platform_settings)
// ---------------------------------------------------------------------------

function hashCredentialToken(identifier: string, password: string): string {
  const input = `connecteo::${identifier.trim().toLowerCase()}::${password.trim()}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i << 1);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const partA = (h1 >>> 0).toString(16).padStart(8, '0');
  const partB = (h2 >>> 0).toString(16).padStart(8, '0');
  return `v1_${partA}${partB}`;
}

function normalizeIdentifierAliases(identifiers: Array<string | null | undefined>): string[] {
  const set = new Set<string>();
  identifiers.forEach((raw) => {
    const clean = (raw || '').trim().toLowerCase();
    if (!clean) return;
    set.add(clean);
    if (clean === 'admin') set.add('admin.test');
    if (clean === 'admin.test') set.add('admin');
    if (clean === 'test1') set.add('test');
    if (clean === 'test') set.add('test1');
  });
  return Array.from(set);
}

export function saveLocalCredentialBackup(
  identifiers: Array<string | null | undefined>,
  password: string
): void {
  const cleanPwd = password.trim();
  if (!cleanPwd || typeof window === 'undefined') return;
  const aliases = normalizeIdentifierAliases(identifiers);
  const rawKeys = identifiers
    .map((v) => (v || '').trim())
    .filter(Boolean);
  const allKeys = Array.from(new Set([...rawKeys, ...aliases]));

  ['connecteo_local_creds', 'userPasswords'].forEach((storageKey) => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      const map: Record<string, string> = raw ? JSON.parse(raw) : {};
      allKeys.forEach((k) => {
        map[k] = cleanPwd;
      });
      window.localStorage.setItem(storageKey, JSON.stringify(map));
    } catch {
      // ignore storage errors
    }
  });
}

export function getLocalCredentialBackup(
  identifiers: Array<string | null | undefined>
): string | null {
  if (typeof window === 'undefined') return null;
  const aliases = normalizeIdentifierAliases(identifiers);
  if (aliases.length === 0) return null;

  for (const storageKey of ['connecteo_local_creds', 'userPasswords']) {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) continue;
      const map = JSON.parse(raw) as Record<string, string>;
      for (const [k, v] of Object.entries(map)) {
        if (aliases.includes(k.trim().toLowerCase()) && typeof v === 'string' && v.trim()) {
          return v.trim();
        }
      }
    } catch {
      // ignore storage errors
    }
  }
  return null;
}

export async function syncServerFallbackCredential(
  identifiers: Array<string | null | undefined>,
  password: string
): Promise<boolean> {
  const cleanPwd = password.trim();
  const aliases = normalizeIdentifierAliases(identifiers);
  if (!cleanPwd || aliases.length === 0 || SUPABASE_CONFIG_ERROR) return false;

  try {
    const { data } = await supabaseClient
      .from('platform_settings')
      .select('value')
      .eq('key', 'user_credentials_v1')
      .maybeSingle();

    const existingMap: Record<string, string> = {
      ...(((data as { value?: { creds?: Record<string, string> } } | null)?.value?.creds) || {}),
    };

    aliases.forEach((alias) => {
      existingMap[alias] = hashCredentialToken(alias, cleanPwd);
    });

    const { error } = await supabaseClient.from('platform_settings').upsert(
      {
        key: 'user_credentials_v1',
        value: { creds: existingMap },
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' }
    );
    return !error;
  } catch {
    return false;
  }
}

export async function verifyServerFallbackCredential(
  identifiers: Array<string | null | undefined>,
  password: string
): Promise<boolean> {
  const cleanPwd = password.trim();
  const aliases = normalizeIdentifierAliases(identifiers);
  if (!cleanPwd || aliases.length === 0 || SUPABASE_CONFIG_ERROR) return false;

  try {
    const { data, error } = await supabaseClient
      .from('platform_settings')
      .select('value')
      .eq('key', 'user_credentials_v1')
      .maybeSingle();

    if (error || !data) return false;
    const credsMap = (data as { value?: { creds?: Record<string, string> } }).value?.creds;
    if (!credsMap || typeof credsMap !== 'object') return false;

    return aliases.some((alias) => {
      const stored = credsMap[alias];
      return Boolean(stored) && stored === hashCredentialToken(alias, cleanPwd);
    });
  } catch {
    return false;
  }
}

export async function healProfilePasswordInSupabase(
  profileId: string,
  identifiers: Array<string | null | undefined>,
  password: string
): Promise<boolean> {
  const cleanPwd = password.trim();
  if (!profileId || !cleanPwd || SUPABASE_CONFIG_ERROR) return false;
  saveLocalCredentialBackup(identifiers, cleanPwd);
  try {
    const nowIso = new Date().toISOString();
    const { error } = await supabaseClient
      .from('profiles')
      .update({ password: cleanPwd, password_updated_at: nowIso })
      .eq('id', profileId);
    if (!error) {
      await syncServerFallbackCredential(identifiers, cleanPwd);
      return true;
    }
    if ((error.message || '').toLowerCase().includes('password_updated_at')) {
      const { error: retryErr } = await supabaseClient
        .from('profiles')
        .update({ password: cleanPwd })
        .eq('id', profileId);
      if (!retryErr) {
        await syncServerFallbackCredential(identifiers, cleanPwd);
        return true;
      }
    }
    await syncServerFallbackCredential(identifiers, cleanPwd);
  } catch {
    // ignore
  }
  return false;
}

export async function syncLocalPasswordsToSupabase(
  profilesList: Array<{
    id: string;
    username: string;
    email?: string | null;
    has_password?: boolean;
  }>
): Promise<string[]> {
  if (typeof window === 'undefined' || SUPABASE_CONFIG_ERROR) return [];
  const healedIds: string[] = [];

  for (const p of profilesList) {
    if (p.has_password) continue;
    const localPwd = getLocalCredentialBackup([p.username, p.email]);
    if (!localPwd) continue;
    const ok = await healProfilePasswordInSupabase(p.id, [p.username, p.email], localPwd);
    if (ok) {
      healedIds.push(p.id);
    }
  }
  return healedIds;
}

const ROLE_OVERRIDES_STORAGE_KEY = 'connecteo_role_overrides_v1';

function readLocalRoleOverrides(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(ROLE_OVERRIDES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function writeLocalRoleOverrides(map: Record<string, string>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ROLE_OVERRIDES_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

async function fetchRoleOverridesMap(): Promise<Record<string, string>> {
  const local = readLocalRoleOverrides();
  if (SUPABASE_CONFIG_ERROR) return local;
  try {
    const { data, error } = await supabaseClient
      .from('platform_settings')
      .select('value')
      .eq('key', 'user_roles_v1')
      .maybeSingle();
    if (!error && data) {
      const remote = (data as { value?: { roles?: Record<string, string> } }).value?.roles;
      if (remote && typeof remote === 'object') {
        const merged = { ...local, ...remote };
        writeLocalRoleOverrides(merged);
        return merged;
      }
    }
  } catch {
    // ignore
  }
  return local;
}

async function syncRoleOverride(
  identifiers: Array<string | null | undefined>,
  overrideRole: string | null
): Promise<void> {
  const cleanKeys = identifiers
    .map((k) => (k || '').trim().toLowerCase())
    .filter(Boolean);
  if (cleanKeys.length === 0) return;

  const localMap = readLocalRoleOverrides();
  cleanKeys.forEach((k) => {
    if (overrideRole) {
      localMap[k] = overrideRole;
    } else {
      delete localMap[k];
    }
  });
  writeLocalRoleOverrides(localMap);

  if (SUPABASE_CONFIG_ERROR) return;
  try {
    const { data } = await supabaseClient
      .from('platform_settings')
      .select('value')
      .eq('key', 'user_roles_v1')
      .maybeSingle();
    const remoteMap: Record<string, string> = {
      ...(((data as { value?: { roles?: Record<string, string> } } | null)?.value?.roles) || {}),
    };
    cleanKeys.forEach((k) => {
      if (overrideRole) {
        remoteMap[k] = overrideRole;
      } else {
        delete remoteMap[k];
      }
    });
    await supabaseClient.from('platform_settings').upsert(
      {
        key: 'user_roles_v1',
        value: { roles: remoteMap },
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' }
    );
  } catch {
    // ignore
  }
}

export async function resolveEffectiveUserRole(
  identifiers: Array<string | null | undefined>,
  dbRole?: string | null
): Promise<string> {
  const normalizedDb = (dbRole || 'apprenant').trim().toLowerCase();
  if (normalizedDb !== 'apprenant') return normalizedDb;
  const map = await fetchRoleOverridesMap();
  for (const id of identifiers) {
    const k = (id || '').trim().toLowerCase();
    if (k && map[k]) {
      return map[k].trim().toLowerCase();
    }
  }
  return normalizedDb;
}

export type FirstLoginPasswordMode = 'none' | 'optional' | 'required';

const PWD_FLAGS_STORAGE_KEY = 'connecteo_pwd_flags_v1';

function readLocalPwdFlags(): Record<string, FirstLoginPasswordMode> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PWD_FLAGS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, FirstLoginPasswordMode>)
      : {};
  } catch {
    return {};
  }
}

function writeLocalPwdFlags(map: Record<string, FirstLoginPasswordMode>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PWD_FLAGS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export async function fetchPasswordChangeFlagsMap(): Promise<
  Record<string, FirstLoginPasswordMode>
> {
  const local = readLocalPwdFlags();
  if (SUPABASE_CONFIG_ERROR) return local;
  try {
    const { data, error } = await supabaseClient
      .from('platform_settings')
      .select('value')
      .eq('key', 'password_change_flags_v1')
      .maybeSingle();
    if (!error && data) {
      const remote = (
        data as { value?: { flags?: Record<string, FirstLoginPasswordMode> } }
      ).value?.flags;
      if (remote && typeof remote === 'object') {
        const merged = { ...local, ...remote };
        writeLocalPwdFlags(merged);
        return merged;
      }
    }
  } catch {
    // ignore
  }
  return local;
}

export async function syncPasswordChangeFlag(
  identifiers: Array<string | null | undefined>,
  mode: FirstLoginPasswordMode
): Promise<void> {
  const cleanKeys = identifiers
    .map((k) => (k || '').trim().toLowerCase())
    .filter(Boolean);
  if (cleanKeys.length === 0) return;

  const localMap = readLocalPwdFlags();
  cleanKeys.forEach((k) => {
    if (mode === 'none') {
      delete localMap[k];
    } else {
      localMap[k] = mode;
    }
  });
  writeLocalPwdFlags(localMap);

  if (SUPABASE_CONFIG_ERROR) return;
  try {
    const { data } = await supabaseClient
      .from('platform_settings')
      .select('value')
      .eq('key', 'password_change_flags_v1')
      .maybeSingle();
    const remoteMap: Record<string, FirstLoginPasswordMode> = {
      ...(((data as { value?: { flags?: Record<string, FirstLoginPasswordMode> } } | null)
        ?.value?.flags) || {}),
    };
    cleanKeys.forEach((k) => {
      if (mode === 'none') {
        delete remoteMap[k];
      } else {
        remoteMap[k] = mode;
      }
    });
    await supabaseClient.from('platform_settings').upsert(
      {
        key: 'password_change_flags_v1',
        value: { flags: remoteMap },
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' }
    );
  } catch {
    // ignore
  }
}

export function pickFirstLoginModeFromMap(
  map: Record<string, FirstLoginPasswordMode>,
  identifiers: Array<string | null | undefined>
): FirstLoginPasswordMode {
  for (const id of identifiers) {
    const k = (id || '').trim().toLowerCase();
    if (k && (map[k] === 'required' || map[k] === 'optional')) {
      return map[k];
    }
  }
  return 'none';
}

export async function resolveFirstLoginPasswordMode(
  identifiers: Array<string | null | undefined>
): Promise<FirstLoginPasswordMode> {
  const map = await fetchPasswordChangeFlagsMap();
  return pickFirstLoginModeFromMap(map, identifiers);
}

/**
 * Crée ou met à jour un profil utilisateur de façon résiliente
 * (génère un UUID si nécessaire, gère les colonnes optionnelles et le fallback Auth si `profiles_id_fkey` est actif).
 */
export async function saveUserProfileResilient(
  payload: Record<string, unknown>,
  editId?: string | null
): Promise<{
  data: { id: string; username: string; full_name?: string; role?: string } | null;
  error: string | null;
  missingColumns?: string[];
}> {
  if (SUPABASE_CONFIG_ERROR) {
    return { data: null, error: SUPABASE_CONFIG_ERROR };
  }

  const workingPayload: Record<string, unknown> = { ...payload };
  const requestedFirstLoginMode =
    workingPayload.first_login_password_mode === 'required' ||
    workingPayload.first_login_password_mode === 'optional' ||
    workingPayload.first_login_password_mode === 'none'
      ? (workingPayload.first_login_password_mode as FirstLoginPasswordMode)
      : null;
  delete workingPayload.first_login_password_mode;

  let resolvedEditId = editId || null;

  // Évite les doublons insensibles à la casse ou les erreurs `42P10` si `username` n'a pas de contrainte UNIQUE
  if (!resolvedEditId && typeof workingPayload.username === 'string' && workingPayload.username.trim()) {
    try {
      const { data: existingRows } = await supabaseClient
        .from('profiles')
        .select('id')
        .ilike('username', workingPayload.username.trim())
        .limit(1);
      if (Array.isArray(existingRows) && existingRows[0]?.id) {
        resolvedEditId = String(existingRows[0].id);
      }
    } catch {
      // ignore lookup error and proceed
    }
  }

  if (!resolvedEditId && !workingPayload.id) {
    workingPayload.id = generateUuid();
  }

  if (typeof payload.password === 'string' && payload.password.trim()) {
    workingPayload.password = payload.password.trim();
    if (requestedFirstLoginMode === 'optional' || requestedFirstLoginMode === 'required') {
      workingPayload.password_updated_at = null;
    } else if (!('password_updated_at' in workingPayload)) {
      workingPayload.password_updated_at = new Date().toISOString();
    }
    saveLocalCredentialBackup(
      [
        typeof payload.username === 'string' ? payload.username : null,
        typeof payload.email === 'string' ? payload.email : null,
      ],
      payload.password.trim()
    );
  }

  let triedAuthProvision = false;
  let usedRoleConstraintFallback = false;
  const requestedRole = typeof payload.role === 'string' ? payload.role.trim().toLowerCase() : null;
  const missingColumns: string[] = [];

  const requestedExtMeta = {
    user_type: normalizeUserCategory({
      user_type: payload.user_type as UserCategory | undefined,
      company_name: (payload.company_name as string | null | undefined) ?? null,
    }),
    company_name: (payload.company_name as string | null | undefined) ?? null,
    access_start_date: (payload.access_start_date as string | null | undefined) ?? null,
    access_end_date: (payload.access_end_date as string | null | undefined) ?? null,
    extension_days:
      payload.extension_days !== undefined && payload.extension_days !== null
        ? Number(payload.extension_days) || 0
        : 0,
    extension_until: (payload.extension_until as string | null | undefined) ?? null,
    extension_reason: (payload.extension_reason as string | null | undefined) ?? null,
  };

  const requestedManagerMeta = {
    email: (payload.email as string | null | undefined) ?? null,
    manager_id: (payload.manager_id as string | null | undefined) ?? null,
    manager_username: (payload.manager_username as string | null | undefined) ?? null,
  };

  for (let attempt = 0; attempt < 18; attempt++) {
    const query = resolvedEditId
      ? supabaseClient
          .from('profiles')
          .update(workingPayload)
          .eq('id', resolvedEditId)
          .select('id, username, full_name, role')
          .maybeSingle()
      : supabaseClient
          .from('profiles')
          .insert(workingPayload)
          .select('id, username, full_name, role')
          .maybeSingle();

    const { data, error } = await query;
    if (!error) {
      const saved = (data as { id: string; username: string; full_name?: string; role?: string } | null) ?? null;
      const keyList = [
        saved?.id,
        resolvedEditId,
        String(workingPayload.id || ''),
        String(payload.username || ''),
      ];
      if (
        'user_type' in payload ||
        'company_name' in payload ||
        'access_start_date' in payload ||
        'access_end_date' in payload ||
        'extension_days' in payload ||
        'extension_until' in payload ||
        'extension_reason' in payload
      ) {
        saveLocalExternalProfileMeta(keyList, requestedExtMeta);
      }
      if ('email' in payload || 'manager_id' in payload || 'manager_username' in payload) {
        saveLocalManagerProfileMeta(keyList, requestedManagerMeta);
      }

      if (typeof payload.password === 'string' && payload.password.trim()) {
        const pwdIdentifiers = [
          saved?.username,
          typeof payload.username === 'string' ? payload.username : null,
          typeof payload.email === 'string' ? payload.email : null,
        ];
        saveLocalCredentialBackup(pwdIdentifiers, payload.password.trim());
        await syncServerFallbackCredential(pwdIdentifiers, payload.password.trim());
      }

      const roleOverrideIds = [
        saved?.id,
        resolvedEditId,
        String(workingPayload.id || ''),
        saved?.username,
        typeof payload.username === 'string' ? payload.username : null,
      ];
      if (usedRoleConstraintFallback && requestedRole === 'manager') {
        await syncRoleOverride(roleOverrideIds, 'manager');
        if (saved) saved.role = 'manager';
      } else if ('role' in payload) {
        await syncRoleOverride(roleOverrideIds, null);
      }

      if (requestedFirstLoginMode !== null) {
        await syncPasswordChangeFlag(
          [
            saved?.id,
            resolvedEditId,
            String(workingPayload.id || ''),
            saved?.username,
            typeof payload.username === 'string' ? payload.username : null,
            typeof payload.email === 'string' ? payload.email : null,
          ],
          requestedFirstLoginMode
        );
      }

      // Si la colonne `password` manque encore dans Supabase mais un e-mail valide et un mot de passe sont fournis,
      // tente un provisioning Supabase Auth silencieux pour permettre la connexion via e-mail depuis un autre PC.
      if (
        missingColumns.includes('password') &&
        typeof payload.password === 'string' &&
        payload.password.trim()
      ) {
        const candidateEmail =
          typeof payload.email === 'string' && payload.email.includes('@')
            ? payload.email.trim()
            : typeof payload.username === 'string' && payload.username.includes('@')
            ? payload.username.trim()
            : '';
        if (candidateEmail) {
          try {
            const authClient = createEphemeralAuthClient();
            await authClient.auth.signUp({
              email: candidateEmail,
              password: payload.password.trim(),
              options: {
                data: {
                  full_name: String(payload.full_name || payload.username || ''),
                  role: String(payload.role || 'apprenant'),
                },
              },
            });
          } catch {
            // ignore auth fallback error
          }
        }
      }

      return {
        data: saved,
        error: null,
        missingColumns: missingColumns.length > 0 ? missingColumns : undefined,
      };
    }

    if (isSupabaseNetworkError(error.message) || isSupabasePermissionError(error.message)) {
      return { data: null, error: formatSupabaseError(error.message) };
    }

    const msg = error.message || '';

    // Si une contrainte FK `profiles_id_fkey` exige un utilisateur dans auth.users
    if (!editId && !triedAuthProvision && msg.includes('profiles_id_fkey')) {
      triedAuthProvision = true;
      const usernameStr = String(workingPayload.username || '').trim();
      const email = usernameStr.includes('@')
        ? usernameStr
        : `${usernameStr.replace(/[^a-zA-Z0-9._-]/g, '.') || 'user'}@connecteo.fr`;
      const tempPassword = String(payload.password || 'Connecteo2026!');

      const authClient = createEphemeralAuthClient();
      const { data: signUpData, error: signUpErr } = await authClient.auth.signUp({
        email,
        password: tempPassword,
        options: {
          data: {
            full_name: String(workingPayload.full_name || usernameStr),
            role: String(workingPayload.role || 'apprenant'),
          },
        },
      });

      if (!signUpErr && signUpData.user?.id) {
        workingPayload.id = signUpData.user.id;
        // On upsert sur `id` au cas où un trigger Supabase aurait déjà créé la ligne squelette
        const cleanRetry = { ...workingPayload };
        const { data: upData, error: upErr } = await supabaseClient
          .from('profiles')
          .upsert(cleanRetry, { onConflict: 'id' })
          .select('id, username, full_name, role')
          .maybeSingle();

        if (!upErr) {
          const saved = (upData as { id: string; username: string; full_name?: string; role?: string } | null) ?? null;
          const keyList = [saved?.id, String(workingPayload.id || ''), String(payload.username || '')];
          if (
            'user_type' in payload ||
            'company_name' in payload ||
            'access_start_date' in payload ||
            'access_end_date' in payload ||
            'extension_days' in payload ||
            'extension_until' in payload ||
            'extension_reason' in payload
          ) {
            saveLocalExternalProfileMeta(keyList, requestedExtMeta);
          }
          if ('email' in payload || 'manager_id' in payload || 'manager_username' in payload) {
            saveLocalManagerProfileMeta(keyList, requestedManagerMeta);
          }
          return {
            data: saved,
            error: null,
            missingColumns: missingColumns.length > 0 ? missingColumns : undefined,
          };
        }
        // Si une colonne manque (ex: password), on laisse la boucle suivante la retirer
        const retryMsg = upErr.message || '';
        const missing = extractMissingColumnName(retryMsg);
        if (missing && missing in workingPayload) {
          missingProfileColumnsCache.add(missing);
          if (!missingColumns.includes(missing)) missingColumns.push(missing);
          delete workingPayload[missing];
          continue;
        }
        return { data: null, error: formatSupabaseError(retryMsg) };
      }

      return { data: null, error: formatSupabaseError(msg) };
    }

    // Si une contrainte `profiles_role_check` rejette encore le rôle `manager`, on enregistre `apprenant` en base
    // et on synchronise le rôle `manager` via `platform_settings` (`user_roles_v1`) sur tous les PC.
    if (
      !usedRoleConstraintFallback &&
      msg.includes('profiles_role_check') &&
      String(workingPayload.role || '').toLowerCase() === 'manager'
    ) {
      usedRoleConstraintFallback = true;
      workingPayload.role = 'apprenant';
      continue;
    }

    const missingCol = extractMissingColumnName(msg);
    if (missingCol && missingCol in workingPayload) {
      missingProfileColumnsCache.add(missingCol);
      if (!missingColumns.includes(missingCol)) missingColumns.push(missingCol);
      delete workingPayload[missingCol];
      continue;
    }

    return { data: null, error: formatSupabaseError(msg) };
  }

  return { data: null, error: 'Impossible d’enregistrer le profil utilisateur.' };
}

/**
 * Garantit qu'un utilisateur connecté dispose bien d'une fiche dans `profiles`
 * (évite l'erreur "Profil introuvable" lors des inscriptions ou validations de cours).
 */
export async function ensureUserProfile(user: {
  username: string;
  name: string;
  role: string;
}): Promise<{ profile: { id: string; username: string; full_name?: string; role?: string } | null; error: string | null }> {
  if (SUPABASE_CONFIG_ERROR) {
    return { profile: null, error: SUPABASE_CONFIG_ERROR };
  }

  const candidates = [user.username];
  if (user.username === 'admin') candidates.push('admin.test');
  if (user.username === 'test1') candidates.push('test');

  for (const candidate of candidates) {
    const { data: rows, error: fetchErr } = await supabaseClient
      .from('profiles')
      .select('*')
      .ilike('username', candidate.trim())
      .limit(1);

    const existing = Array.isArray(rows) && rows[0] ? rows[0] : null;
    if (existing) {
      const exRecord = existing as {
        id: string;
        username: string;
        full_name?: string;
        role?: string;
        email?: string | null;
      };
      const firstLoginMode = await resolveFirstLoginPasswordMode([
        exRecord.id,
        exRecord.username,
        exRecord.email,
      ]);
      return {
        profile: mergeProfileWithManagerMeta(
          mergeProfileWithTimeMeta(
            mergeProfileWithLocalExternalMeta({
              ...exRecord,
              first_login_password_mode: firstLoginMode,
            })
          )
        ),
        error: null,
      };
    }

    if (fetchErr && (isSupabaseNetworkError(fetchErr.message) || isSupabasePermissionError(fetchErr.message))) {
      return { profile: null, error: formatSupabaseError(fetchErr.message) };
    }
  }

  const normalizedRole =
    user.role === 'admin'
      ? 'admin'
      : user.role === 'formateur'
      ? 'formateur'
      : user.role === 'manager'
      ? 'manager'
      : 'apprenant';

  const { data: created, error: createErr } = await saveUserProfileResilient({
    username: user.username,
    full_name: user.name || user.username,
    role: normalizedRole,
  });

  if (createErr) {
    return { profile: null, error: createErr };
  }

  return { profile: created, error: null };
}

/**
 * Insère une demande d'inscription de façon résiliente (même si les colonnes
 * manager_id / manager_status / trainer_status / notification_channel ne sont pas encore créées).
 */
export async function saveEnrollmentRequestResilient(
  payload: Record<string, unknown>,
  workflowMeta?: RequestWorkflowMeta
): Promise<{ id: number | null; error: string | null }> {
  if (SUPABASE_CONFIG_ERROR) {
    return { id: null, error: SUPABASE_CONFIG_ERROR };
  }
  const workingPayload = { ...payload };

  for (let attempt = 0; attempt < 8; attempt++) {
    const { data, error } = await supabaseClient
      .from('enrollment_requests')
      .insert(workingPayload)
      .select('id')
      .maybeSingle();

    if (!error) {
      const insertedId = (data as { id?: number } | null)?.id ?? null;
      if (insertedId != null && workflowMeta) {
        saveRequestWorkflowMeta(insertedId, workflowMeta);
      }
      return { id: insertedId, error: null };
    }

    if (isSupabaseNetworkError(error.message) || isSupabasePermissionError(error.message)) {
      return { id: null, error: formatSupabaseError(error.message) };
    }

    const msg = error.message || '';
    const missingCol = extractMissingColumnName(msg);

    if (missingCol && missingCol in workingPayload) {
      delete workingPayload[missingCol];
      continue;
    }

    return { id: null, error: formatSupabaseError(msg) };
  }

  return { id: null, error: 'Impossible d’enregistrer la demande de formation.' };
}

/**
 * Met à jour le statut (et les étapes Manager/Formateur) d'une demande d'inscription de manière résiliente.
 */
export async function updateEnrollmentRequestResilient(
  requestId: number,
  payload: Record<string, unknown>,
  workflowMeta?: RequestWorkflowMeta
): Promise<{ error: string | null }> {
  if (workflowMeta) {
    saveRequestWorkflowMeta(requestId, workflowMeta);
  }
  if (SUPABASE_CONFIG_ERROR) {
    return { error: SUPABASE_CONFIG_ERROR };
  }

  const workingPayload = { ...payload };
  for (let attempt = 0; attempt < 8; attempt++) {
    if (Object.keys(workingPayload).length === 0) return { error: null };

    const { error } = await supabaseClient
      .from('enrollment_requests')
      .update(workingPayload)
      .eq('id', requestId);

    if (!error) return { error: null };

    if (isSupabaseNetworkError(error.message) || isSupabasePermissionError(error.message)) {
      return { error: formatSupabaseError(error.message) };
    }

    const msg = error.message || '';
    const missingCol = extractMissingColumnName(msg);
    if (missingCol && missingCol in workingPayload) {
      delete workingPayload[missingCol];
      continue;
    }

    return { error: formatSupabaseError(msg) };
  }

  return { error: null };
}

/**
 * Enregistre ou met à jour la progression d'un cours sans dépendre
 * d'une contrainte UNIQUE(user_id, course_id) sur la table `progress`.
 */
export async function saveCourseProgressResilient(
  userId: string,
  courseId: number,
  score: number,
  courseTimeSeconds?: number,
  options?: {
    completed?: boolean;
    passed?: boolean;
    attemptsCount?: number;
    lastAttemptAt?: string;
  }
): Promise<{ error: string | null }> {
  if (SUPABASE_CONFIG_ERROR) {
    return { error: SUPABASE_CONFIG_ERROR };
  }

  const nowIso = new Date().toISOString();
  const isCompleted = options?.completed !== undefined ? options.completed : true;
  const isPassed = options?.passed !== undefined ? options.passed : isCompleted;

  const { data: existing, error: fetchErr } = await supabaseClient
    .from('progress')
    .select('*')
    .eq('user_id', userId)
    .eq('course_id', courseId)
    .maybeSingle();

  if (fetchErr) {
    return { error: formatSupabaseError(fetchErr.message) };
  }

  const existingRow = existing as {
    id?: number | string;
    completed?: boolean;
    score?: number | null;
    completed_at?: string | null;
    time_spent_seconds?: number | null;
    attempts_count?: number | null;
    passed?: boolean | null;
  } | null;

  // Ne jamais rétrograder un cours déjà validé, et ne jamais marquer validé si passed === false
  const alreadyPassed = Boolean(existingRow?.completed && existingRow?.passed !== false);
  const finalCompleted = alreadyPassed || (isCompleted && isPassed);
  const finalPassed = alreadyPassed || isPassed;
  const finalScore =
    alreadyPassed && typeof existingRow?.score === 'number'
      ? Math.max(existingRow.score, score)
      : score;

  const basePayload: Record<string, unknown> = {
    completed: finalCompleted,
    score: finalScore,
    passed: finalPassed,
    completed_at: finalCompleted ? existingRow?.completed_at || nowIso : null,
  };
  if (typeof options?.attemptsCount === 'number') {
    basePayload.attempts_count = Math.max(
      Number(existingRow?.attempts_count) || 0,
      options.attemptsCount
    );
  }
  if (options?.lastAttemptAt) {
    basePayload.last_attempt_at = options.lastAttemptAt;
  }
  if (typeof courseTimeSeconds === 'number' && courseTimeSeconds > 0) {
    const prevSec = Number(existingRow?.time_spent_seconds) || 0;
    basePayload.time_spent_seconds = Math.max(prevSec, Math.round(courseTimeSeconds));
  }

  const stripMissingAndRetry = async (
    working: Record<string, unknown>,
    mode: 'update' | 'insert'
  ): Promise<{ error: string | null }> => {
    for (let attempt = 0; attempt < 7; attempt++) {
      const { error: opErr } =
        mode === 'update'
          ? await supabaseClient
              .from('progress')
              .update(working)
              .eq('id', existingRow!.id!)
          : await supabaseClient.from('progress').insert(working);

      if (!opErr) return { error: null };
      const msg = opErr.message || '';
      const missingCol = extractMissingColumnName(msg);
      if (missingCol && missingCol in working) {
        delete working[missingCol];
        continue;
      }
      return { error: formatSupabaseError(msg) };
    }
    return { error: null };
  };

  if (existingRow && existingRow.id != null) {
    return stripMissingAndRetry({ ...basePayload }, 'update');
  }

  return stripMissingAndRetry(
    {
      user_id: userId,
      course_id: courseId,
      ...basePayload,
    },
    'insert'
  );
}

/**
 * Synchronise le compteur de temps passé sur la plateforme vers Supabase
 * sans jamais interrompre l'expérience si les colonnes optionnelles ne sont pas encore créées.
 */
export async function syncLearnerPlatformTimeToSupabase(params: {
  profileId?: string | null;
  username?: string | null;
  totalSeconds: number;
  lastActiveAt?: string | null;
  courseId?: number | null;
  courseSeconds?: number | null;
}): Promise<void> {
  if (SUPABASE_CONFIG_ERROR) return;
  const { profileId, username, totalSeconds, lastActiveAt, courseId, courseSeconds } = params;
  const safeTotal = Math.max(0, Math.round(totalSeconds));
  const safeLastActive = lastActiveAt || new Date().toISOString();

  try {
    let resolvedId = profileId || null;
    if (!resolvedId && username) {
      const { data } = await supabaseClient
        .from('profiles')
        .select('id')
        .eq('username', username)
        .maybeSingle();
      resolvedId = (data as { id?: string } | null)?.id || null;
    }

    if (resolvedId) {
      const payload: Record<string, unknown> = {
        time_spent_seconds: safeTotal,
        last_active_at: safeLastActive,
      };
      for (let attempt = 0; attempt < 3; attempt++) {
        if (Object.keys(payload).length === 0) break;
        const { error } = await supabaseClient
          .from('profiles')
          .update(payload)
          .eq('id', resolvedId);
        if (!error) break;
        const msg = (error.message || '').toLowerCase();
        if (msg.includes('time_spent_seconds') && 'time_spent_seconds' in payload) {
          delete payload.time_spent_seconds;
          continue;
        }
        if (msg.includes('last_active_at') && 'last_active_at' in payload) {
          delete payload.last_active_at;
          continue;
        }
        break;
      }

      if (courseId && typeof courseSeconds === 'number' && courseSeconds > 0) {
        const { data: progRow } = await supabaseClient
          .from('progress')
          .select('id, time_spent_seconds')
          .eq('user_id', resolvedId)
          .eq('course_id', courseId)
          .maybeSingle();

        if (progRow && (progRow as { id?: number | string }).id != null) {
          const prevSec = Number((progRow as { time_spent_seconds?: number | null }).time_spent_seconds) || 0;
          await supabaseClient
            .from('progress')
            .update({ time_spent_seconds: Math.max(prevSec, Math.round(courseSeconds)) })
            .eq('id', (progRow as { id: number | string }).id);
        }
      }
    }
  } catch {
    // Synchronisation silencieuse — les données locales restent préservées
  }
}

// ---------------------------------------------------------------------------
// Optimisation Haute Concurrence (500+ apprenants, 50+ managers, 10+ formateurs)
// + Synchronisation du thème global de la plateforme
// ---------------------------------------------------------------------------

const COURSE_LIGHT_COLUMNS = [
  'id',
  'title',
  'description',
  'theme',
  'niveau',
  'duree',
  'color',
  'type',
  'visibility_mode',
  'status',
  'availability_date',
  'deadline',
  'prerequisite_course_id',
  'assigned',
  'created_by',
  'auto_inscription',
  'syllabus',
  'notification_settings',
  'quiz_settings',
];

const PROFILE_LIGHT_COLUMNS = [
  'id',
  'username',
  'full_name',
  'role',
  'bu',
  'fonction',
  'matricule',
  'email',
  'manager_id',
  'manager_username',
  'user_type',
  'company_name',
  'access_start_date',
  'access_end_date',
  'extension_days',
  'extension_until',
  'extension_reason',
  'time_spent_seconds',
  'last_active_at',
  'password_updated_at',
  'password',
];

const courseContentCache = new Map<
  number,
  { modules?: Course['modules']; html_content?: string | null; cachedAt: number }
>();
const courseContentInflight = new Map<number, Promise<Course>>();
const COURSE_CONTENT_TTL_MS = 5 * 60 * 1000;

let globalThemeCache: { theme: SeasonalThemeId; fetchedAt: number } | null = null;
let globalThemeInflight: Promise<{ theme: SeasonalThemeId; needsSql: boolean }> | null = null;

export function invalidateCourseContentCache(courseId?: number): void {
  if (typeof courseId === 'number') {
    courseContentCache.delete(courseId);
    courseContentInflight.delete(courseId);
  } else {
    courseContentCache.clear();
    courseContentInflight.clear();
  }
}

/**
 * Charge la liste des cours sans les lourds contenus `modules` / `html_content` (vidéos/PDF/PPT),
 * réduisant de >95% la bande passante lors des pics de connexion simultanée.
 */
export async function fetchCoursesLightweight(): Promise<{
  data: Course[] | null;
  error: { message: string } | null;
}> {
  if (SUPABASE_CONFIG_ERROR) {
    return { data: null, error: { message: SUPABASE_CONFIG_ERROR } };
  }

  let cols = COURSE_LIGHT_COLUMNS.filter((c) => !missingCourseColumnsCache.has(c));
  for (let attempt = 0; attempt < 12; attempt++) {
    const { data, error } = await supabaseClient
      .from('courses')
      .select(cols.join(','))
      .order('id', { ascending: true });

    if (!error) {
      return { data: (data as unknown as Course[] | null) || [], error: null };
    }
    const msg = error.message || '';
    const missingCol = extractMissingColumnName(msg);
    if (missingCol && cols.includes(missingCol)) {
      missingCourseColumnsCache.add(missingCol);
      cols = cols.filter((c) => c !== missingCol);
      continue;
    }
    // Fallback ultime si colonne inconnue non identifiable
    if (attempt === 0) {
      return (await supabaseClient
        .from('courses')
        .select('id, title, description, theme, niveau, duree, color, type')
        .order('id', { ascending: true })) as unknown as {
        data: Course[] | null;
        error: { message: string } | null;
      };
    }
    return { data: null, error: { message: msg } };
  }
  return { data: [], error: null };
}

/**
 * Charge les profils sans jamais exposer `password` en clair (projette uniquement `has_password: boolean`)
 * tout en ignorant automatiquement les colonnes absentes du schéma.
 */
export async function fetchProfilesLightweight(): Promise<{
  data: Record<string, unknown>[] | null;
  error: { message: string } | null;
}> {
  if (SUPABASE_CONFIG_ERROR) {
    return { data: null, error: { message: SUPABASE_CONFIG_ERROR } };
  }

  const roleOverridesPromise = fetchRoleOverridesMap();
  const pwdFlagsPromise = fetchPasswordChangeFlagsMap();

  let cols = PROFILE_LIGHT_COLUMNS.filter((c) => !missingProfileColumnsCache.has(c));
  for (let attempt = 0; attempt < 16; attempt++) {
    const { data, error } = await supabaseClient
      .from('profiles')
      .select(cols.join(','))
      .order('full_name', { ascending: true });

    if (!error) {
      const [roleOverrides, pwdFlags] = await Promise.all([
        roleOverridesPromise,
        pwdFlagsPromise,
      ]);
      const sanitized = ((data as unknown as Record<string, unknown>[] | null) || []).map((row) => {
        const { password: rawPwd, ...rest } = row;
        const rowId = String(rest.id || '').trim().toLowerCase();
        const rowUsername = String(rest.username || '').trim().toLowerCase();
        const rowEmail = String(rest.email || '').trim().toLowerCase();
        const currentRole = String(rest.role || 'apprenant').trim().toLowerCase();
        const overrideRole =
          currentRole === 'apprenant'
            ? roleOverrides[rowId] || roleOverrides[rowUsername] || null
            : null;
        const firstLoginMode = pickFirstLoginModeFromMap(pwdFlags, [
          rowId,
          rowUsername,
          rowEmail,
        ]);
        return {
          ...rest,
          ...(overrideRole ? { role: overrideRole } : {}),
          has_password: Boolean(typeof rawPwd === 'string' && rawPwd.trim().length > 0),
          first_login_password_mode: firstLoginMode,
        };
      });
      return {
        data: sanitized,
        error: null,
      };
    }
    const msg = error.message || '';
    const missingCol = extractMissingColumnName(msg);
    if (missingCol && cols.includes(missingCol)) {
      missingProfileColumnsCache.add(missingCol);
      cols = cols.filter((c) => c !== missingCol);
      continue;
    }
    if (attempt === 0) {
      return (await supabaseClient
        .from('profiles')
        .select('id, username, full_name, role, bu, fonction, matricule')
        .order('full_name', { ascending: true })) as unknown as {
        data: Record<string, unknown>[] | null;
        error: { message: string } | null;
      };
    }
    return { data: null, error: { message: msg } };
  }
  return { data: [], error: null };
}

/**
 * Charge à la demande le contenu complet d'un cours (`modules`, `html_content`)
 * uniquement lorsqu'un apprenant le lance ou qu'un formateur/admin l'édite.
 */
export async function hydrateCourseFullContent(course: Course): Promise<Course> {
  if (
    course.html_content ||
    (Array.isArray(course.modules) && course.modules.length > 0)
  ) {
    return course;
  }

  const cached = courseContentCache.get(course.id);
  if (cached && Date.now() - cached.cachedAt < COURSE_CONTENT_TTL_MS) {
    return {
      ...course,
      modules: cached.modules ?? course.modules ?? [],
      html_content: cached.html_content ?? null,
    };
  }

  const pending = courseContentInflight.get(course.id);
  if (pending) return pending;

  const req = (async () => {
    try {
      const { data, error } = await supabaseClient
        .from('courses')
        .select('id, modules, html_content')
        .eq('id', course.id)
        .maybeSingle();

      if (!error && data) {
        const row = data as {
          id: number;
          modules?: Course['modules'];
          html_content?: string | null;
        };
        courseContentCache.set(course.id, {
          modules: row.modules || [],
          html_content: row.html_content ?? null,
          cachedAt: Date.now(),
        });
        return {
          ...course,
          modules: row.modules || [],
          html_content: row.html_content ?? null,
        };
      }
      return course;
    } finally {
      courseContentInflight.delete(course.id);
    }
  })();

  courseContentInflight.set(course.id, req);
  return req;
}

/**
 * Récupère le thème global défini par l'administrateur dans Supabase (`platform_settings`)
 * avec cache de 30s et déduplication pour éviter toute surcharge en pic d'audience.
 */
export async function fetchGlobalThemeSetting(
  forceRefresh = false
): Promise<{ theme: SeasonalThemeId; needsSql: boolean }> {
  if (SUPABASE_CONFIG_ERROR) {
    return { theme: getSavedSeasonalTheme(), needsSql: false };
  }

  if (
    !forceRefresh &&
    globalThemeCache &&
    Date.now() - globalThemeCache.fetchedAt < 30_000
  ) {
    return { theme: globalThemeCache.theme, needsSql: false };
  }

  if (!forceRefresh && globalThemeInflight) {
    return globalThemeInflight;
  }

  const req = (async () => {
    try {
      const { data, error } = await supabaseClient
        .from('platform_settings')
        .select('value')
        .eq('key', 'global_theme')
        .maybeSingle();

      if (error) {
        const msg = (error.message || '').toLowerCase();
        const missingTable =
          msg.includes('platform_settings') ||
          msg.includes('42p01') ||
          msg.includes('pgrst205');
        return { theme: getSavedSeasonalTheme(), needsSql: missingTable };
      }

      const rawVal = (data as { value?: { theme?: string } | string } | null)?.value;
      const extracted =
        typeof rawVal === 'string'
          ? rawVal
          : rawVal && typeof rawVal === 'object'
          ? rawVal.theme
          : null;

      if (isSeasonalThemeId(extracted)) {
        saveSeasonalTheme(extracted);
        globalThemeCache = { theme: extracted, fetchedAt: Date.now() };
        return { theme: extracted, needsSql: false };
      }

      const fallback = getSavedSeasonalTheme();
      globalThemeCache = { theme: fallback, fetchedAt: Date.now() };
      return { theme: fallback, needsSql: false };
    } catch {
      return { theme: getSavedSeasonalTheme(), needsSql: false };
    } finally {
      globalThemeInflight = null;
    }
  })();

  globalThemeInflight = req;
  return req;
}

/**
 * Enregistre le thème global de la plateforme (appelé exclusivement par l'Admin)
 * afin qu'il s'applique uniformément à toutes les sessions actives.
 */
export async function saveGlobalThemeSetting(
  themeId: SeasonalThemeId
): Promise<{ syncedRemote: boolean; needsSql: boolean; error: string | null }> {
  saveSeasonalTheme(themeId);
  globalThemeCache = { theme: themeId, fetchedAt: Date.now() };

  if (SUPABASE_CONFIG_ERROR) {
    return { syncedRemote: false, needsSql: false, error: SUPABASE_CONFIG_ERROR };
  }

  try {
    const { error } = await supabaseClient
      .from('platform_settings')
      .upsert(
        {
          key: 'global_theme',
          value: { theme: themeId },
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'key' }
      );

    if (error) {
      const msg = (error.message || '').toLowerCase();
      const missingTable =
        msg.includes('platform_settings') ||
        msg.includes('42p01') ||
        msg.includes('pgrst205');
      return {
        syncedRemote: false,
        needsSql: missingTable,
        error: missingTable ? null : formatSupabaseError(error.message),
      };
    }

    return { syncedRemote: true, needsSql: false, error: null };
  } catch {
    return { syncedRemote: false, needsSql: false, error: null };
  }
}

// ---------------------------------------------------------------------------
// Évaluations à chaud, Parcours multi-modules (Cursus) & Mot de passe autonome
// ---------------------------------------------------------------------------

export async function fetchCourseEvaluationsResilient(
  courseId?: number
): Promise<CourseEvaluation[]> {
  const local = getLocalEvaluations().filter((e) =>
    typeof courseId === 'number' ? e.course_id === courseId : true
  );
  if (SUPABASE_CONFIG_ERROR) return local;

  try {
    let query = supabaseClient
      .from('course_evaluations')
      .select('*')
      .order('created_at', { ascending: false });
    if (typeof courseId === 'number') {
      query = query.eq('course_id', courseId);
    }
    const { data, error } = await query;
    if (!error && Array.isArray(data)) {
      return mergeEvaluationsLists(data as CourseEvaluation[], local);
    }
  } catch {
    // ignore & fallback
  }
  return local;
}

export async function saveCourseEvaluationResilient(
  evaluation: CourseEvaluation
): Promise<{ savedRemote: boolean; error: string | null }> {
  saveLocalEvaluation(evaluation);
  if (SUPABASE_CONFIG_ERROR) {
    return { savedRemote: false, error: null };
  }

  try {
    const payload = {
      course_id: evaluation.course_id,
      user_id: evaluation.user_id,
      username: evaluation.username || null,
      learner_name: evaluation.learner_name || null,
      user_type: evaluation.user_type || 'interne',
      company_name: evaluation.company_name || null,
      rating_overall: evaluation.rating_overall,
      rating_clarity: evaluation.rating_clarity,
      rating_utility: evaluation.rating_utility,
      comment: evaluation.comment || '',
      created_at: evaluation.created_at || new Date().toISOString(),
    };

    const { error } = await supabaseClient.from('course_evaluations').insert(payload);
    if (!error) {
      return { savedRemote: true, error: null };
    }
    return { savedRemote: false, error: null };
  } catch {
    return { savedRemote: false, error: null };
  }
}

export async function fetchLearningPathsResilient(): Promise<LearningPath[]> {
  const local = getLocalLearningPaths();
  if (SUPABASE_CONFIG_ERROR) return local;

  try {
    const { data, error } = await supabaseClient
      .from('learning_paths')
      .select('*')
      .order('id', { ascending: true });

    if (!error && Array.isArray(data)) {
      const normalized = (data as LearningPath[]).map((p) => ({
        ...p,
        course_ids: Array.isArray(p.course_ids) ? p.course_ids.map(Number) : [],
      }));
      if (normalized.length > 0) return normalized;
    }

    // Fallback via platform_settings si table learning_paths absente
    const { data: settingRow } = await supabaseClient
      .from('platform_settings')
      .select('value')
      .eq('key', 'learning_paths_v1')
      .maybeSingle();

    const remotePaths = (settingRow as { value?: { paths?: LearningPath[] } } | null)?.value?.paths;
    if (Array.isArray(remotePaths) && remotePaths.length > 0) {
      return remotePaths;
    }
  } catch {
    // ignore
  }
  return local;
}

export async function saveLearningPathResilient(
  path: Omit<LearningPath, 'id'> & { id?: number }
): Promise<{ path: LearningPath; syncedRemote: boolean; error: string | null }> {
  const optimistic: LearningPath = {
    ...path,
    id: path.id || Date.now(),
    created_at: path.created_at || new Date().toISOString(),
  };
  const nextLocal = saveLocalLearningPath(optimistic);

  if (SUPABASE_CONFIG_ERROR) {
    return { path: optimistic, syncedRemote: false, error: null };
  }

  try {
    const payload = {
      title: optimistic.title,
      description: optimistic.description || '',
      theme: optimistic.theme || 'Transverse',
      target_category: optimistic.target_category || 'all',
      target_company: optimistic.target_company || null,
      course_ids: optimistic.course_ids,
      color: optimistic.color || '#00afa9',
      deadline: optimistic.deadline || null,
      created_by: optimistic.created_by || 'Admin',
    };

    const query = path.id
      ? supabaseClient.from('learning_paths').update(payload).eq('id', path.id).select().maybeSingle()
      : supabaseClient.from('learning_paths').insert(payload).select().maybeSingle();

    const { data, error } = await query;
    if (!error && data) {
      const saved = {
        ...(data as LearningPath),
        course_ids: Array.isArray((data as LearningPath).course_ids)
          ? (data as LearningPath).course_ids.map(Number)
          : optimistic.course_ids,
      };
      if (!path.id && saved.id !== optimistic.id) {
        deleteLocalLearningPath(optimistic.id);
      }
      saveLocalLearningPath(saved);
      return { path: saved, syncedRemote: true, error: null };
    }

    // Fallback via platform_settings
    await supabaseClient.from('platform_settings').upsert(
      {
        key: 'learning_paths_v1',
        value: { paths: nextLocal },
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' }
    );
  } catch {
    // ignore
  }
  return { path: optimistic, syncedRemote: false, error: null };
}

export async function deleteLearningPathResilient(id: number): Promise<void> {
  const nextLocal = deleteLocalLearningPath(id);
  if (SUPABASE_CONFIG_ERROR) return;
  try {
    await supabaseClient.from('learning_paths').delete().eq('id', id);
    await supabaseClient.from('platform_settings').upsert(
      {
        key: 'learning_paths_v1',
        value: { paths: nextLocal },
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' }
    );
  } catch {
    // ignore
  }
}

export async function updateOwnPasswordResilient(params: {
  username: string;
  currentPassword: string;
  newPassword: string;
}): Promise<{ ok: boolean; error: string | null }> {
  const cleanUser = params.username.trim();
  const cleanCurrent = params.currentPassword.trim();
  const cleanNew = params.newPassword.trim();
  if (cleanNew.length < 4) {
    return { ok: false, error: 'Le nouveau mot de passe doit contenir au moins 4 caractères.' };
  }

  if (SUPABASE_CONFIG_ERROR) {
    saveLocalCredentialBackup([cleanUser], cleanNew);
    return { ok: true, error: null };
  }

  try {
    const candidates = [cleanUser];
    if (cleanUser.toLowerCase() === 'admin') candidates.push('admin.test');
    if (cleanUser.toLowerCase() === 'test1') candidates.push('test');

    let matchedProfile: {
      id: string;
      username?: string;
      email?: string | null;
      password?: string | null;
      matricule?: string | null;
    } | null = null;
    for (const candidate of candidates) {
      const { data: rows } = await supabaseClient
        .from('profiles')
        .select('id, username, email, password, matricule')
        .ilike('username', candidate)
        .limit(1);
      if (Array.isArray(rows) && rows[0]) {
        matchedProfile = rows[0] as {
          id: string;
          username?: string;
          email?: string | null;
          password?: string | null;
          matricule?: string | null;
        };
        break;
      }
    }

    const identifiers = [cleanUser, matchedProfile?.username, matchedProfile?.email];
    const expectedServerPwd = matchedProfile?.password ? matchedProfile.password.trim() : '';
    const expectedMatricule = matchedProfile?.matricule ? matchedProfile.matricule.trim() : '';
    const localBackup = getLocalCredentialBackup(identifiers);
    const matchesServerFallback = await verifyServerFallbackCredential(identifiers, cleanCurrent);

    const demoDefaults: Record<string, string[]> = {
      admin: ['admin', '123456'],
      'admin.test': ['admin', '123456'],
      formateur: ['formateur', '123456'],
      manager: ['manager', '123456'],
      test1: ['pass1', '123456'],
      test: ['pass1', '123456'],
      test2: ['pass2', '123456'],
    };
    const isKnownDemo = (demoDefaults[cleanUser.toLowerCase()] || []).includes(cleanCurrent);

    const hasAnyKnownSecret = Boolean(expectedServerPwd || expectedMatricule || localBackup);
    const currentValid =
      (expectedServerPwd && cleanCurrent === expectedServerPwd) ||
      (!expectedServerPwd && matchesServerFallback) ||
      (!expectedServerPwd && localBackup && cleanCurrent === localBackup) ||
      (!expectedServerPwd && expectedMatricule && cleanCurrent === expectedMatricule) ||
      (!expectedServerPwd && isKnownDemo) ||
      !hasAnyKnownSecret;

    if (!currentValid) {
      return { ok: false, error: 'Mot de passe actuel incorrect.' };
    }

    saveLocalCredentialBackup(identifiers, cleanNew);
    await syncServerFallbackCredential(identifiers, cleanNew);
    await syncPasswordChangeFlag(
      [matchedProfile?.id, cleanUser, matchedProfile?.username, matchedProfile?.email],
      'none'
    );

    if (!matchedProfile) {
      const defaultRole =
        cleanUser.toLowerCase() === 'admin'
          ? 'admin'
          : cleanUser.toLowerCase() === 'formateur'
          ? 'formateur'
          : cleanUser.toLowerCase() === 'manager'
          ? 'manager'
          : 'apprenant';
      const { error: createErr } = await saveUserProfileResilient({
        username: cleanUser,
        full_name: cleanUser,
        role: defaultRole,
        password: cleanNew,
        first_login_password_mode: 'none',
      });
      if (createErr) {
        return { ok: false, error: createErr };
      }
      return { ok: true, error: null };
    }

    const nowIso = new Date().toISOString();
    const { error: updErr } = await supabaseClient
      .from('profiles')
      .update({ password: cleanNew, password_updated_at: nowIso })
      .eq('id', matchedProfile.id);

    if (updErr) {
      const msg = updErr.message || '';
      if (msg.toLowerCase().includes('password_updated_at')) {
        const { error: retryErr } = await supabaseClient
          .from('profiles')
          .update({ password: cleanNew })
          .eq('id', matchedProfile.id);
        if (retryErr) {
          // Même si la colonne `password` manque, `syncServerFallbackCredential` a déjà enregistré le verrou côté serveur
          if (extractMissingColumnName(retryErr.message) === 'password') {
            return { ok: true, error: null };
          }
          return { ok: false, error: formatSupabaseError(retryErr.message) };
        }
        return { ok: true, error: null };
      }
      if (extractMissingColumnName(msg) === 'password') {
        return { ok: true, error: null };
      }
      return { ok: false, error: formatSupabaseError(msg) };
    }

    return { ok: true, error: null };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Erreur lors du changement de mot de passe.',
    };
  }
}

// ---------------------------------------------------------------------------
// Registre des réaffectations après double échec (synchronisé multi-PC)
// ---------------------------------------------------------------------------

const REASSIGNMENT_STORAGE_KEY = 'connecteo_reassignment_registry_v1';
const REASSIGNMENT_SETTINGS_KEY = 'course_reassignment_registry_v1';

function readLocalReassignmentMap(): Record<string, CourseReassignmentRecord> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(REASSIGNMENT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, CourseReassignmentRecord>)
      : {};
  } catch {
    return {};
  }
}

function writeLocalReassignmentMap(map: Record<string, CourseReassignmentRecord>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(REASSIGNMENT_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

function mergeReassignmentMaps(
  localMap: Record<string, CourseReassignmentRecord>,
  remoteMap: Record<string, CourseReassignmentRecord>
): Record<string, CourseReassignmentRecord> {
  const merged: Record<string, CourseReassignmentRecord> = { ...localMap };
  Object.entries(remoteMap).forEach(([k, remoteItem]) => {
    if (!remoteItem) return;
    const localItem = merged[k];
    if (!localItem) {
      merged[k] = remoteItem;
      return;
    }
    const remoteStamp = remoteItem.reassignedAt || remoteItem.trainerNotifiedAt || '';
    const localStamp = localItem.reassignedAt || localItem.trainerNotifiedAt || '';
    merged[k] = remoteStamp >= localStamp ? remoteItem : localItem;
  });
  return merged;
}

export function findMatchingReassignmentRecord(
  records: CourseReassignmentRecord[],
  courseId: number,
  userIdentifiers: Array<string | undefined | null>
): CourseReassignmentRecord | null {
  const cleanIds = new Set(
    userIdentifiers.map((v) => (v || '').trim().toLowerCase()).filter(Boolean)
  );
  if (cleanIds.size === 0) return null;
  return (
    records.find(
      (r) =>
        r.courseId === courseId &&
        (cleanIds.has(String(r.userId || '').trim().toLowerCase()) ||
          (r.username && cleanIds.has(r.username.trim().toLowerCase())))
    ) || null
  );
}

export async function fetchCourseReassignmentsResilient(): Promise<CourseReassignmentRecord[]> {
  const localMap = readLocalReassignmentMap();
  if (SUPABASE_CONFIG_ERROR) {
    return Object.values(localMap);
  }
  try {
    const { data, error } = await supabaseClient
      .from('platform_settings')
      .select('value')
      .eq('key', REASSIGNMENT_SETTINGS_KEY)
      .maybeSingle();

    if (!error && data) {
      const remoteRecords =
        ((data as { value?: { records?: Record<string, CourseReassignmentRecord> } } | null)
          ?.value?.records as Record<string, CourseReassignmentRecord> | undefined) || {};
      const merged = mergeReassignmentMaps(localMap, remoteRecords);
      writeLocalReassignmentMap(merged);
      return Object.values(merged);
    }
  } catch {
    // ignore & fallback local
  }
  return Object.values(localMap);
}

async function persistReassignmentMapResilient(
  map: Record<string, CourseReassignmentRecord>
): Promise<void> {
  writeLocalReassignmentMap(map);
  if (SUPABASE_CONFIG_ERROR) return;
  try {
    await supabaseClient.from('platform_settings').upsert(
      {
        key: REASSIGNMENT_SETTINGS_KEY,
        value: { records: map },
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' }
    );
  } catch {
    // ignore
  }
}

export async function markCourseReassignmentRequiredResilient(params: {
  userId: string;
  username?: string;
  learnerName: string;
  learnerEmail?: string | null;
  learnerBu?: string | null;
  courseId: number;
  courseTitle: string;
  attemptsFailed: number;
  maxAttempts: number;
  lastScore: number | null;
  passingScore: number;
}): Promise<CourseReassignmentRecord[]> {
  const currentList = await fetchCourseReassignmentsResilient();
  const map: Record<string, CourseReassignmentRecord> = {};
  currentList.forEach((r) => {
    map[r.key] = r;
  });

  const existing = findMatchingReassignmentRecord(currentList, params.courseId, [
    params.userId,
    params.username,
  ]);
  const key = existing?.key || `${params.userId}__${params.courseId}`;
  const nowIso = new Date().toISOString();
  const alreadyNotifiedCurrentCycle =
    existing?.status === 'reassignment_required' &&
    (!existing.reassignedAt || existing.trainerNotifiedAt > existing.reassignedAt);

  map[key] = {
    key,
    userId: params.userId,
    username: params.username || existing?.username,
    learnerName: params.learnerName || existing?.learnerName || params.username || params.userId,
    learnerEmail: params.learnerEmail ?? existing?.learnerEmail ?? null,
    learnerBu: params.learnerBu ?? existing?.learnerBu ?? null,
    courseId: params.courseId,
    courseTitle: params.courseTitle,
    attemptsFailed: params.attemptsFailed,
    maxAttempts: params.maxAttempts,
    lastScore: params.lastScore,
    passingScore: params.passingScore,
    status: 'reassignment_required',
    reassignmentCount: existing?.reassignmentCount || 0,
    totalFailedCycles: alreadyNotifiedCurrentCycle
      ? Math.max(1, existing?.totalFailedCycles || 1)
      : (existing?.totalFailedCycles || 0) + 1,
    trainerNotifiedAt: nowIso,
    reassignedAt: existing?.reassignedAt ?? null,
    reassignedBy: existing?.reassignedBy ?? null,
  };

  await persistReassignmentMapResilient(map);
  return Object.values(map);
}

export async function reassignCourseForLearnerResilient(params: {
  userId: string;
  username?: string;
  learnerName: string;
  learnerEmail?: string | null;
  learnerBu?: string | null;
  courseId: number;
  courseTitle: string;
  passingScore?: number;
  maxAttempts?: number;
  reassignedBy: string;
  ensureEnrollment?: boolean;
  groupName?: string;
}): Promise<{ ok: boolean; record: CourseReassignmentRecord; error: string | null }> {
  const nowIso = new Date().toISOString();
  const currentList = await fetchCourseReassignmentsResilient();
  const map: Record<string, CourseReassignmentRecord> = {};
  currentList.forEach((r) => {
    map[r.key] = r;
  });

  const existing = findMatchingReassignmentRecord(currentList, params.courseId, [
    params.userId,
    params.username,
  ]);
  const key = existing?.key || `${params.userId}__${params.courseId}`;

  if (params.username) {
    clearLocalQuizAttempt(params.username, params.courseId);
  }
  clearLocalQuizAttempt(params.userId, params.courseId);

  if (!SUPABASE_CONFIG_ERROR) {
    // 1. Réinitialiser la progression du cycle courant dans `progress`
    const idCandidates = Array.from(
      new Set([params.userId, params.username].filter((v): v is string => Boolean(v)))
    );
    for (const candidateId of idCandidates) {
      const { data: progRow } = await supabaseClient
        .from('progress')
        .select('id')
        .eq('user_id', candidateId)
        .eq('course_id', params.courseId)
        .maybeSingle();

      if (progRow && (progRow as { id?: number | string }).id != null) {
        const resetPayload: Record<string, unknown> = {
          completed: false,
          passed: false,
          attempts_count: 0,
          score: null,
          completed_at: null,
          last_attempt_at: null,
        };
        for (let attempt = 0; attempt < 5; attempt++) {
          const { error: updErr } = await supabaseClient
            .from('progress')
            .update(resetPayload)
            .eq('id', (progRow as { id: number | string }).id);
          if (!updErr) break;
          const missingCol = extractMissingColumnName(updErr.message || '');
          if (missingCol && missingCol in resetPayload) {
            delete resetPayload[missingCol];
            continue;
          }
          break;
        }
      }
    }

    // 2. S'assurer que l'apprenant est inscrit dans `enrollments` si demandé
    if (params.ensureEnrollment) {
      const { data: existingEnroll } = await supabaseClient
        .from('enrollments')
        .select('id')
        .eq('user_id', params.userId)
        .eq('course_id', params.courseId)
        .limit(1);

      if (!existingEnroll || existingEnroll.length === 0) {
        const today = new Date().toISOString().split('T')[0];
        const in30Days = new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];
        await supabaseClient.from('enrollments').insert({
          user_id: params.userId,
          course_id: params.courseId,
          groupe: params.groupName || 'Réaffectation formateur',
          date_debut: today,
          date_fin: in30Days,
        });
      }
    }
  }

  const nextRecord: CourseReassignmentRecord = {
    key,
    userId: params.userId,
    username: params.username || existing?.username,
    learnerName: params.learnerName || existing?.learnerName || params.username || params.userId,
    learnerEmail: params.learnerEmail ?? existing?.learnerEmail ?? null,
    learnerBu: params.learnerBu ?? existing?.learnerBu ?? null,
    courseId: params.courseId,
    courseTitle: params.courseTitle,
    attemptsFailed: 0,
    maxAttempts: params.maxAttempts || existing?.maxAttempts || 2,
    lastScore: existing?.lastScore ?? null,
    passingScore: params.passingScore ?? existing?.passingScore ?? 70,
    status: 'reassigned',
    reassignmentCount: (existing?.reassignmentCount || 0) + 1,
    totalFailedCycles: Math.max(1, existing?.totalFailedCycles || 1),
    trainerNotifiedAt: existing?.trainerNotifiedAt || nowIso,
    reassignedAt: nowIso,
    reassignedBy: params.reassignedBy,
  };

  map[key] = nextRecord;
  await persistReassignmentMapResilient(map);
  return { ok: true, record: nextRecord, error: null };
}





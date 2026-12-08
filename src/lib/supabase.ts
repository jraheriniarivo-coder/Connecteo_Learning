import { createClient } from '@supabase/supabase-js';
import type { Course, CourseNotificationSettings, UserCategory } from '../types';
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

-- Index de performance pour accès simultané (500+ apprenants, 50+ managers, 10+ formateurs)
CREATE INDEX IF NOT EXISTS idx_profiles_username_lower ON public.profiles (lower(username));
CREATE INDEX IF NOT EXISTS idx_profiles_email_lower ON public.profiles (lower(email));
CREATE INDEX IF NOT EXISTS idx_profiles_manager_id ON public.profiles (manager_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_user_id ON public.enrollments (user_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_course_id ON public.enrollments (course_id);
CREATE INDEX IF NOT EXISTS idx_progress_user_id ON public.progress (user_id);
CREATE INDEX IF NOT EXISTS idx_progress_course_id ON public.progress (course_id);
CREATE INDEX IF NOT EXISTS idx_enrollment_requests_status ON public.enrollment_requests (status);
CREATE INDEX IF NOT EXISTS idx_enrollment_requests_user_id ON public.enrollment_requests (user_id);`;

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
    return 'Votre table Supabase `profiles` exige une liaison `auth.users` (contrainte `profiles_id_fkey`). Exécutez `ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_id_fkey; ALTER TABLE public.profiles ALTER COLUMN id SET DEFAULT gen_random_uuid();` dans Supabase → SQL Editor.';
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
      return {
        data: savedCourse ? mergeCourseWithNotificationSettings(savedCourse) : null,
        error: null,
      };
    }

    if (isSupabaseNetworkError(error.message)) {
      return { data: null, error: formatSupabaseError(error.message) };
    }

    // Détecte une colonne manquante dans le schéma Supabase (PGRST204 ou 42703)
    const msg = error.message || '';
    const matchPgrst = msg.match(/Could not find the '([^']+)' column/i);
    const matchPg = msg.match(/column "([^"]+)" of relation/i);
    const missingCol = matchPgrst?.[1] || matchPg?.[1];

    if (missingCol && missingCol in workingPayload) {
      delete workingPayload[missingCol];
      continue;
    }

    return { data: null, error: formatSupabaseError(error.message) };
  }

  return { data: null, error: 'Impossible d’enregistrer le cours après plusieurs tentatives.' };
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
  if (!editId && !workingPayload.id) {
    workingPayload.id = generateUuid();
  }

  let triedAuthProvision = false;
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
    const query = editId
      ? supabaseClient
          .from('profiles')
          .update(workingPayload)
          .eq('id', editId)
          .select('id, username, full_name, role')
          .maybeSingle()
      : supabaseClient
          .from('profiles')
          .upsert(workingPayload, { onConflict: 'username' })
          .select('id, username, full_name, role')
          .maybeSingle();

    const { data, error } = await query;
    if (!error) {
      const saved = (data as { id: string; username: string; full_name?: string; role?: string } | null) ?? null;
      const keyList = [
        saved?.id,
        editId,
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
        const matchP = retryMsg.match(/Could not find the '([^']+)' column/i);
        const matchPg = retryMsg.match(/column "([^"]+)" of relation/i);
        const missing = matchP?.[1] || matchPg?.[1];
        if (missing && missing in workingPayload) {
          if (!missingColumns.includes(missing)) missingColumns.push(missing);
          delete workingPayload[missing];
          continue;
        }
        return { data: null, error: formatSupabaseError(retryMsg) };
      }

      return { data: null, error: formatSupabaseError(msg) };
    }

    const matchPgrst = msg.match(/Could not find the '([^']+)' column/i);
    const matchPg = msg.match(/column "([^"]+)" of relation/i);
    const missingCol = matchPgrst?.[1] || matchPg?.[1];
    if (missingCol && missingCol in workingPayload) {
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
      return {
        profile: mergeProfileWithManagerMeta(
          mergeProfileWithTimeMeta(
            mergeProfileWithLocalExternalMeta(
              existing as { id: string; username: string; full_name?: string; role?: string }
            )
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
    const matchPgrst = msg.match(/Could not find the '([^']+)' column/i);
    const matchPg = msg.match(/column "([^"]+)" of relation/i);
    const missingCol = matchPgrst?.[1] || matchPg?.[1];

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
    const matchPgrst = msg.match(/Could not find the '([^']+)' column/i);
    const matchPg = msg.match(/column "([^"]+)" of relation/i);
    const missingCol = matchPgrst?.[1] || matchPg?.[1];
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
  courseTimeSeconds?: number
): Promise<{ error: string | null }> {
  if (SUPABASE_CONFIG_ERROR) {
    return { error: SUPABASE_CONFIG_ERROR };
  }

  const completedAt = new Date().toISOString();

  const { data: existing, error: fetchErr } = await supabaseClient
    .from('progress')
    .select('*')
    .eq('user_id', userId)
    .eq('course_id', courseId)
    .maybeSingle();

  if (fetchErr) {
    return { error: formatSupabaseError(fetchErr.message) };
  }

  const basePayload: Record<string, unknown> = {
    completed: true,
    score,
    completed_at: completedAt,
  };
  if (typeof courseTimeSeconds === 'number' && courseTimeSeconds > 0) {
    const prevSec = Number((existing as { time_spent_seconds?: number | null } | null)?.time_spent_seconds) || 0;
    basePayload.time_spent_seconds = Math.max(prevSec, Math.round(courseTimeSeconds));
  }

  if (existing && (existing as { id?: number | string }).id != null) {
    const working = { ...basePayload };
    for (let attempt = 0; attempt < 3; attempt++) {
      const { error: updErr } = await supabaseClient
        .from('progress')
        .update(working)
        .eq('id', (existing as { id: number | string }).id);
      if (!updErr) return { error: null };
      if (
        'time_spent_seconds' in working &&
        (updErr.message || '').toLowerCase().includes('time_spent_seconds')
      ) {
        delete working.time_spent_seconds;
        continue;
      }
      return { error: formatSupabaseError(updErr.message) };
    }
    return { error: null };
  }

  const workingInsert: Record<string, unknown> = {
    user_id: userId,
    course_id: courseId,
    ...basePayload,
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    const { error: insErr } = await supabaseClient.from('progress').insert(workingInsert);
    if (!insErr) return { error: null };
    if (
      'time_spent_seconds' in workingInsert &&
      (insErr.message || '').toLowerCase().includes('time_spent_seconds')
    ) {
      delete workingInsert.time_spent_seconds;
      continue;
    }
    return { error: formatSupabaseError(insErr.message) };
  }

  return { error: null };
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

  let cols = [...COURSE_LIGHT_COLUMNS];
  for (let attempt = 0; attempt < 10; attempt++) {
    const { data, error } = await supabaseClient
      .from('courses')
      .select(cols.join(','))
      .order('id', { ascending: true });

    if (!error) {
      return { data: (data as unknown as Course[] | null) || [], error: null };
    }
    const msg = error.message || '';
    const matchPgrst = msg.match(/Could not find the '([^']+)' column/i);
    const matchPg = msg.match(/column "?([a-zA-Z0-9_]+)"?/i);
    const missingCol = matchPgrst?.[1] || matchPg?.[1];
    if (missingCol && cols.includes(missingCol)) {
      cols = cols.filter((c) => c !== missingCol);
      continue;
    }
    // Fallback ultime si colonne inconnue non identifiable
    if (attempt === 0) {
      return await supabaseClient
        .from('courses')
        .select('id, title, description, theme, niveau, duree, color, type')
        .order('id', { ascending: true }) as unknown as {
        data: Course[] | null;
        error: { message: string } | null;
      };
    }
    return { data: null, error: { message: msg } };
  }
  return { data: [], error: null };
}

/**
 * Charge les profils sans jamais exposer `password` et en ignorant les colonnes absentes du schéma.
 */
export async function fetchProfilesLightweight(): Promise<{
  data: Record<string, unknown>[] | null;
  error: { message: string } | null;
}> {
  if (SUPABASE_CONFIG_ERROR) {
    return { data: null, error: { message: SUPABASE_CONFIG_ERROR } };
  }

  let cols = [...PROFILE_LIGHT_COLUMNS];
  for (let attempt = 0; attempt < 14; attempt++) {
    const { data, error } = await supabaseClient
      .from('profiles')
      .select(cols.join(','))
      .order('full_name', { ascending: true });

    if (!error) {
      return {
        data: (data as unknown as Record<string, unknown>[] | null) || [],
        error: null,
      };
    }
    const msg = error.message || '';
    const matchPgrst = msg.match(/Could not find the '([^']+)' column/i);
    const matchPg = msg.match(/column "?([a-zA-Z0-9_]+)"?/i);
    const missingCol = matchPgrst?.[1] || matchPg?.[1];
    if (missingCol && cols.includes(missingCol)) {
      cols = cols.filter((c) => c !== missingCol);
      continue;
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




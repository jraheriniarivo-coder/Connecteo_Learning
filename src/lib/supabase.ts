import { createClient } from '@supabase/supabase-js';
import type { Course } from '../types';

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
ALTER TABLE IF EXISTS public.enrollment_requests DISABLE ROW LEVEL SECURITY;`;

function resolveSupabaseConfig(): {
  url: string;
  key: string;
  configError: string | null;
} {
  const rawUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)
    ?.trim()
    .replace(/^['"]|['"]$/g, '')
    .trim();
  const rawKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)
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

  for (let attempt = 0; attempt < 5; attempt++) {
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
      return { data: (data as Course | null) ?? null, error: null };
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

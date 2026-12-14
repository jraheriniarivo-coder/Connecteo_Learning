import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import type { UserCategory, UserRole, UserSession } from '../types';
import {
  getLocalCredentialBackup,
  healProfilePasswordInSupabase,
  resolveEffectiveUserRole,
  supabaseClient,
  verifyServerFallbackCredential,
} from '../lib/supabase';
import { mergeProfileWithLocalExternalMeta } from '../lib/externalAccess';

import { mergeProfileWithManagerMeta } from '../lib/managerWorkflow';
import type { SeasonalThemeId } from '../lib/platformThemes';
import { ThemeOverlay, ThemeTopRibbon } from './ThemeOverlay';

interface LoginViewProps {
  onLogin: (user: UserSession, enteredSecret?: string) => void;
  seasonalTheme?: SeasonalThemeId;
  reducedMotion?: boolean;
}

interface ProfileAuthRecord {
  id?: string;
  username: string;
  full_name?: string;
  email?: string | null;
  role?: string;
  manager_id?: string | null;
  manager_username?: string | null;
  matricule?: string | null;
  password?: string | null;
  user_type?: UserCategory;
  company_name?: string | null;
  access_start_date?: string | null;
  access_end_date?: string | null;
  extension_days?: number | null;
  extension_until?: string | null;
  extension_reason?: string | null;
}

function normalizeUserRole(raw?: string | null): UserRole {
  const r = (raw || '').toLowerCase().trim();
  if (r === 'admin') return 'admin';
  if (r === 'formateur') return 'formateur';
  if (r === 'manager') return 'manager';
  return 'apprenant';
}

function buildUserSessionFromRecord(
  record: ProfileAuthRecord,
  resolvedRole: UserRole
): UserSession {
  const merged = mergeProfileWithManagerMeta(
    mergeProfileWithLocalExternalMeta({
      id: record.id,
      username: record.username,
      full_name: record.full_name,
      email: record.email ?? null,
      role: record.role,
      manager_id: record.manager_id ?? null,
      manager_username: record.manager_username ?? null,
      matricule: record.matricule ?? undefined,
      user_type: record.user_type,
      company_name: record.company_name ?? null,
      access_start_date: record.access_start_date ?? null,
      access_end_date: record.access_end_date ?? null,
      extension_days: record.extension_days ?? 0,
      extension_until: record.extension_until ?? null,
      extension_reason: record.extension_reason ?? null,
    })
  );
  return {
    username: merged.username || record.username,
    name: merged.full_name || merged.username || record.username,
    role: resolvedRole,
    email: merged.email ?? null,
    manager_id: merged.manager_id ?? null,
    manager_username: merged.manager_username ?? null,
    user_type: merged.user_type,
    company_name: merged.company_name ?? null,
    access_start_date: merged.access_start_date ?? null,
    access_end_date: merged.access_end_date ?? null,
    extension_days: merged.extension_days ?? 0,
    extension_until: merged.extension_until ?? null,
    extension_reason: merged.extension_reason ?? null,
  };
}

const FALLBACK_ACCOUNTS: Array<UserSession & { password: string }> = [
  { username: 'admin', password: 'admin', name: 'Dylan', role: 'admin' },
  { username: 'admin.test', password: 'admin', name: 'Admin Connecteo', role: 'admin' },
  { username: 'formateur', password: 'formateur', name: 'Formateur Connecteo', role: 'formateur' },
  { username: 'manager', password: 'manager', name: 'Manager Connecteo', role: 'manager' },
  { username: 'test1', password: 'pass1', name: 'Test 1', role: 'apprenant' },
  { username: 'test', password: 'pass1', name: 'Test 1', role: 'apprenant' },
  { username: 'test2', password: 'pass2', name: 'Test 2', role: 'apprenant' },
];

export const LoginView: React.FC<LoginViewProps> = ({
  onLogin,
  seasonalTheme = 'normal',
  reducedMotion = false,
}) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [forgotInfo, setForgotInfo] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const u = username.trim();
    const p = password.trim();
    if (!u || !p) {
      setError('Veuillez saisir votre identifiant et votre mot de passe.');
      return;
    }

    setSubmitting(true);
    setError('');

    const findProfileRecord = async (
      identifier: string
    ): Promise<ProfileAuthRecord | null> => {
      const cleanId = identifier.trim();
      const candidates = [cleanId];
      if (cleanId.toLowerCase() === 'admin') candidates.push('admin.test');
      if (cleanId.toLowerCase() === 'test1') candidates.push('test');

      const pickBest = (rows: ProfileAuthRecord[]): ProfileAuthRecord | null => {
        if (!rows || rows.length === 0) return null;
        return (
          rows.find((r) => typeof r.password === 'string' && r.password.trim().length > 0) ||
          rows[0]
        );
      };

      const attemptSelect = async (cols: string) => {
        for (const candidate of candidates) {
          const byUsername = await supabaseClient
            .from('profiles')
            .select(cols)
            .ilike('username', candidate)
            .limit(5);
          if (!byUsername.error && Array.isArray(byUsername.data) && byUsername.data.length > 0) {
            return {
              record: pickBest(byUsername.data as unknown as ProfileAuthRecord[]),
              error: null,
            };
          }
        }
        if (cleanId.includes('@')) {
          const byEmail = await supabaseClient
            .from('profiles')
            .select(cols)
            .ilike('email', cleanId)
            .limit(5);
          if (!byEmail.error && Array.isArray(byEmail.data) && byEmail.data.length > 0) {
            return {
              record: pickBest(byEmail.data as unknown as ProfileAuthRecord[]),
              error: null,
            };
          }
          return { record: null, error: byEmail.error };
        }
        return { record: null, error: null };
      };

      const fullAttempt = await attemptSelect('*');
      if (fullAttempt.record) return fullAttempt.record;
      const explicitAttempt = await attemptSelect(
        'id, username, full_name, role, matricule, email, password'
      );
      if (explicitAttempt.record) return explicitAttempt.record;
      const minimalAttempt = await attemptSelect(
        'id, username, full_name, role, matricule, email'
      );
      if (minimalAttempt.record) return minimalAttempt.record;
      return null;
    };

    try {
      // 1. Recherche du profil dans Supabase `profiles` (par identifiant ou e-mail, insensible à la casse)
      const profileRecord = await findProfileRecord(u);
      const identifiers = [u, profileRecord?.username, profileRecord?.email];

      if (profileRecord) {
        const effectiveRoleStr = await resolveEffectiveUserRole(
          [profileRecord.id, profileRecord.username, u],
          profileRecord.role
        );
        const resolvedRole = normalizeUserRole(effectiveRoleStr);
        const serverPwd =
          typeof profileRecord.password === 'string' ? profileRecord.password.trim() : '';

        // 1a. Mot de passe enregistré en base Supabase (`profiles.password`) -> fonctionne sur tous les PC
        if (serverPwd.length > 0) {
          if (serverPwd === p || profileRecord.password === password) {
            onLogin(buildUserSessionFromRecord(profileRecord, resolvedRole), p);
            return;
          }
          // Vérifie si une mise à jour récente a été enregistrée côté `platform_settings`
          const matchesFallback = await verifyServerFallbackCredential(identifiers, p);
          if (matchesFallback) {
            if (profileRecord.id) {
              void healProfilePasswordInSupabase(profileRecord.id, identifiers, p);
            }
            onLogin(buildUserSessionFromRecord(profileRecord, resolvedRole), p);
            return;
          }
          setError('Identifiant ou mot de passe incorrect.');
          return;
        }

        // 1b. Vérification multi-PC via `platform_settings` (`user_credentials_v1`)
        const matchesServerFallback = await verifyServerFallbackCredential(identifiers, p);
        if (matchesServerFallback) {
          if (profileRecord.id) {
            void healProfilePasswordInSupabase(profileRecord.id, identifiers, p);
          }
          onLogin(buildUserSessionFromRecord(profileRecord, resolvedRole), p);
          return;
        }

        // 1c. Tentative via Supabase Auth (si e-mail disponible)
        const authEmailCandidate =
          (u.includes('@') ? u : '') ||
          (profileRecord.email && profileRecord.email.includes('@')
            ? profileRecord.email
            : '');
        if (authEmailCandidate) {
          const { data: authData, error: authErr } =
            await supabaseClient.auth.signInWithPassword({
              email: authEmailCandidate,
              password: p,
            });
          if (!authErr && authData.user) {
            if (profileRecord.id) {
              void healProfilePasswordInSupabase(profileRecord.id, identifiers, p);
            }
            onLogin(buildUserSessionFromRecord(profileRecord, resolvedRole), p);
            return;
          }
        }

        // 1d. Vérification du cache local unifié (`connecteo_local_creds` / `userPasswords`) + auto-réparation serveur
        const localBackup = getLocalCredentialBackup(identifiers);
        if (localBackup && localBackup === p) {
          if (profileRecord.id) {
            void healProfilePasswordInSupabase(profileRecord.id, identifiers, p);
          }
          onLogin(buildUserSessionFromRecord(profileRecord, resolvedRole), p);
          return;
        }

        // 1e. Fallback universel multi-PC via le matricule du profil (tous rôles si mot de passe serveur non défini)
        if (profileRecord.matricule && profileRecord.matricule.trim() === p) {
          onLogin(buildUserSessionFromRecord(profileRecord, resolvedRole), p);
          return;
        }
      } else {
        // 2a. Profil absent ou non encore créé dans `profiles`, mais mot de passe synchronisé dans `platform_settings`
        const matchesServerFallback = await verifyServerFallbackCredential([u], p);
        if (matchesServerFallback) {
          const fallbackDemo = FALLBACK_ACCOUNTS.find(
            (item) => item.username.toLowerCase() === u.toLowerCase()
          );
          if (fallbackDemo) {
            onLogin(
              buildUserSessionFromRecord(
                {
                  username: fallbackDemo.username,
                  full_name: fallbackDemo.name,
                  role: fallbackDemo.role,
                },
                fallbackDemo.role
              ),
              p
            );
            return;
          }
        }

        if (u.includes('@')) {
          // 2b. Authentification directe Supabase Auth si le profil n'est pas encore dans `profiles`
          const { data: authData, error: authError } =
            await supabaseClient.auth.signInWithPassword({
              email: u,
              password: p,
            });
          if (!authError && authData.user) {
            const metaRole = normalizeUserRole(
              String(authData.user.user_metadata?.role || '')
            );
            const metaName = String(
              authData.user.user_metadata?.full_name ||
                authData.user.email?.split('@')[0] ||
                u
            );
            onLogin(
              buildUserSessionFromRecord(
                { username: u, email: u, full_name: metaName, role: metaRole },
                metaRole
              ),
              p
            );
            return;
          }
        }
      }

      // 3. Comptes applicatifs intégrés (insensible à la casse sur l'identifiant, uniquement si aucun mot de passe serveur n'a été défini)
      const localFound = FALLBACK_ACCOUNTS.find(
        (item) => item.username.toLowerCase() === u.toLowerCase() && item.password === p
      );
      if (localFound) {
        onLogin(
          buildUserSessionFromRecord(
            profileRecord
              ? { ...profileRecord, username: localFound.username }
              : {
                  username: localFound.username,
                  full_name: localFound.name,
                  role: localFound.role,
                },
            localFound.role
          ),
          p
        );
        return;
      }

      if (
        profileRecord &&
        (typeof profileRecord.password !== 'string' || !profileRecord.password.trim())
      ) {
        setError(
          profileRecord.matricule
            ? 'Aucun mot de passe défini sur le serveur pour ce compte. Saisissez votre matricule pour vous connecter, ou demandez à l’administrateur de vous attribuer un mot de passe.'
            : 'Mot de passe non encore enregistré côté serveur pour ce compte. Demandez à l’administrateur de définir un mot de passe sur votre fiche.'
        );
        return;
      }

      setError('Identifiant ou mot de passe incorrect.');
    } catch {
      setError('Erreur lors de la vérification des identifiants.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#f6f9fa] relative">
      <ThemeTopRibbon theme={seasonalTheme} />
      <ThemeOverlay theme={seasonalTheme} reducedMotion={reducedMotion} />
      <div className="flex-1 flex flex-col lg:flex-row">
      {/* Colonne gauche : Visuel & Culture Connecteo */}
      <div
        className="hidden lg:flex lg:flex-1 relative overflow-hidden bg-cover bg-center p-14 flex-col justify-center"
        style={{
          backgroundImage:
            "url('https://images.unsplash.com/photo-1522071820081-009f0129c71c?q=80&w=2070&auto=format&fit=crop')",
        }}
      >
        <div
          className="absolute inset-0 z-[1]"
          style={{
            background:
              'linear-gradient(135deg, rgba(0, 175, 169, 0.85), rgba(8, 125, 122, 0.9))',
          }}
        />

        <div className="relative z-[2] max-w-[500px] text-white">
          <img
            src="/logo.svg"
            alt="Connecteo"
            className="block max-h-[60px] w-auto object-contain mb-9"
            referrerPolicy="no-referrer"
          />

          <h1 className="font-display text-[32px] font-extrabold tracking-[-1px] leading-[1.2] mb-4">
            Chaque expérience est unique.
          </h1>
          <p className="text-base text-white/90 font-medium leading-[1.6]">
            La culture client au cœur de l&apos;excellence opérationnelle.
          </p>
        </div>
      </div>

      {/* Colonne droite : Formulaire de connexion */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10 bg-white">
        <div className="w-full max-w-[390px]">
          <div className="lg:hidden flex items-center gap-3 mb-8">
            <img
              src="/logo.svg"
              alt="Connecteo"
              className="h-10 w-auto object-contain"
              referrerPolicy="no-referrer"
            />
            <span className="text-xs font-semibold tracking-wider text-[#808284]">
              LEARNING
            </span>
          </div>

          <h2 className="font-display text-[26px] font-extrabold text-[#172b36] tracking-tight">
            Connexion
          </h2>
          <p className="text-[13px] text-[#71818a] mt-1.5 mb-7">
            Accédez à votre espace de formation Connecteo Learning.
          </p>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div>
              <label
                htmlFor="login-username"
                className="block text-[11px] font-bold uppercase tracking-wider text-[#71818a] mb-1.5"
              >
                Identifiant ou e-mail
              </label>
              <input
                id="login-username"
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="votre.identifiant"
                className="w-full h-11 px-3.5 rounded-lg border border-[#e5ecee] bg-[#f6f9fa] text-[#172b36] text-[13px] focus:outline-none focus:border-[#00afa9] focus:bg-white focus:ring-3 focus:ring-[#00afa9]/15 transition-all"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-[11px] font-bold uppercase tracking-wider text-[#718186] mb-1.5"
              >
                Mot de passe
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full h-11 pl-3.5 pr-10 rounded-lg border border-[#e5ecee] bg-[#f6f9fa] text-[#172b36] text-[13px] focus:outline-none focus:border-[#00afa9] focus:bg-white focus:ring-3 focus:ring-[#00afa9]/15 transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={
                    showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'
                  }
                  title={
                    showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'
                  }
                  className="absolute inset-y-0 right-0 px-3 flex items-center text-[#71818a] hover:text-[#096475] cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setForgotInfo((v) => !v)}
                className="text-xs font-bold text-[#087d7a] hover:underline cursor-pointer"
              >
                Mot de passe oublié ?
              </button>
            </div>

            {forgotInfo && (
              <div className="p-3 rounded-lg border border-[#cce1e1] bg-[#e7f7f5] text-[11px] text-[#087d7a] leading-relaxed">
                Contactez un administrateur Connecteo Formation pour réinitialiser votre mot de passe ou utilisez votre matricule collaborateur lors de la première connexion.
              </div>
            )}

            {error && (
              <p className="text-xs font-semibold text-[#c0392b]" role="alert">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 rounded-lg bg-[#00afa9] hover:bg-[#087d7a] disabled:opacity-60 text-white font-bold text-sm shadow-sm transition-colors cursor-pointer"
            >
              {submitting ? 'Connexion...' : 'Se connecter'}
            </button>
          </form>
        </div>
      </div>
      </div>
    </div>
  );
};

import React, { useState } from 'react';
import type { UserRole, UserSession } from '../types';
import { supabaseClient } from '../lib/supabase';

interface LoginViewProps {
  onLogin: (user: UserSession) => void;
}

interface ProfileAuthRecord {
  username: string;
  full_name?: string;
  role?: string;
  matricule?: string | null;
  password?: string | null;
}

function normalizeUserRole(raw?: string | null): UserRole {
  const r = (raw || '').toLowerCase().trim();
  if (r === 'admin') return 'admin';
  if (r === 'formateur') return 'formateur';
  return 'apprenant';
}

const FALLBACK_ACCOUNTS: Array<UserSession & { password: string }> = [
  { username: 'admin', password: 'admin', name: 'Dylan', role: 'admin' },
  { username: 'admin.test', password: 'admin', name: 'Admin Connecteo', role: 'admin' },
  { username: 'formateur', password: 'formateur', name: 'Formateur Connecteo', role: 'formateur' },
  { username: 'test1', password: 'pass1', name: 'Test 1', role: 'apprenant' },
  { username: 'test', password: 'pass1', name: 'Test 1', role: 'apprenant' },
  { username: 'test2', password: 'pass2', name: 'Test 2', role: 'apprenant' },
];

export const LoginView: React.FC<LoginViewProps> = ({ onLogin }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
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

    try {
      // 1. Authentification via Supabase Auth si l'identifiant est un e-mail
      if (u.includes('@')) {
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
          onLogin({ username: u, name: metaName, role: metaRole });
          return;
        }
      }

      // 2. Vérification dans la table Supabase `profiles` (avec ou sans colonne `password`)
      let profileRecord: ProfileAuthRecord | null = null;

      const withPwd = await supabaseClient
        .from('profiles')
        .select('username, full_name, role, matricule, password')
        .eq('username', u)
        .maybeSingle();

      if (!withPwd.error && withPwd.data) {
        profileRecord = withPwd.data as ProfileAuthRecord;
      } else if (
        withPwd.error &&
        (withPwd.error.message.includes('password') || withPwd.error.code === '42703')
      ) {
        const withoutPwd = await supabaseClient
          .from('profiles')
          .select('username, full_name, role, matricule')
          .eq('username', u)
          .maybeSingle();
        if (!withoutPwd.error && withoutPwd.data) {
          profileRecord = withoutPwd.data as ProfileAuthRecord;
        }
      }

      if (profileRecord) {
        const resolvedRole = normalizeUserRole(profileRecord.role);

        if (typeof profileRecord.password === 'string' && profileRecord.password.length > 0) {
          if (profileRecord.password === p) {
            onLogin({
              username: profileRecord.username,
              name: profileRecord.full_name || profileRecord.username,
              role: resolvedRole,
            });
            return;
          }
          setError('Identifiant ou mot de passe incorrect.');
          return;
        }

        // Vérifie les mots de passe configurés localement lors de la création de profil
        try {
          const rawCreds = localStorage.getItem('connecteo_local_creds');
          const creds = rawCreds ? (JSON.parse(rawCreds) as Record<string, string>) : {};
          if (creds[u] && creds[u] === p) {
            onLogin({
              username: profileRecord.username,
              name: profileRecord.full_name || profileRecord.username,
              role: resolvedRole,
            });
            return;
          }
        } catch {
          // ignore
        }

        // Pour les apprenants créés sans colonne `password`, le matricule fait office de mot de passe initial
        if (
          resolvedRole !== 'admin' &&
          profileRecord.matricule &&
          profileRecord.matricule === p
        ) {
          onLogin({
            username: profileRecord.username,
            name: profileRecord.full_name || profileRecord.username,
            role: resolvedRole,
          });
          return;
        }
      }

      // 3. Comptes applicatifs intégrés
      const localFound = FALLBACK_ACCOUNTS.find(
        (item) => item.username === u && item.password === p
      );
      if (localFound) {
        onLogin({
          username: localFound.username,
          name: profileRecord?.full_name || localFound.name,
          role: localFound.role,
        });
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
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#f6f9fa]">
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
              <input
                id="login-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full h-11 px-3.5 rounded-lg border border-[#e5ecee] bg-[#f6f9fa] text-[#172b36] text-[13px] focus:outline-none focus:border-[#00afa9] focus:bg-white focus:ring-3 focus:ring-[#00afa9]/15 transition-all"
              />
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
  );
};

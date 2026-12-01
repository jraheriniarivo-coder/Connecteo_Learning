import React, { useState } from 'react';
import type { UserSession } from '../types';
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

const FALLBACK_ACCOUNTS: Array<UserSession & { password: string }> = [
  { username: 'admin', password: 'admin', name: 'Dylan', role: 'admin' },
  { username: 'admin.test', password: 'admin', name: 'Admin Connecteo', role: 'admin' },
  { username: 'test1', password: 'pass1', name: 'Test 1', role: 'apprenant' },
  { username: 'test', password: 'pass1', name: 'Test 1', role: 'apprenant' },
  { username: 'test2', password: 'pass2', name: 'Test 2', role: 'apprenant' },
];

export const LoginView: React.FC<LoginViewProps> = ({ onLogin }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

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
          const metaRole =
            authData.user.user_metadata?.role === 'admin' ? 'admin' : 'apprenant';
          const metaName =
            String(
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
        if (typeof profileRecord.password === 'string' && profileRecord.password.length > 0) {
          if (profileRecord.password === p) {
            onLogin({
              username: profileRecord.username,
              name: profileRecord.full_name || profileRecord.username,
              role: profileRecord.role?.toLowerCase() === 'admin' ? 'admin' : 'apprenant',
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
              role: profileRecord.role?.toLowerCase() === 'admin' ? 'admin' : 'apprenant',
            });
            return;
          }
        } catch {
          // ignore
        }

        // Pour les apprenants créés sans colonne `password`, le matricule fait office de mot de passe initial
        if (
          profileRecord.role?.toLowerCase() !== 'admin' &&
          profileRecord.matricule &&
          profileRecord.matricule === p
        ) {
          onLogin({
            username: profileRecord.username,
            name: profileRecord.full_name || profileRecord.username,
            role: profileRecord.role?.toLowerCase() === 'formateur' ? 'formateur' : 'apprenant',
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
    <div className="min-h-screen flex items-center justify-center bg-[#f4f7f8] px-4 py-10">
      <div className="w-full max-w-[440px] bg-white border border-[#dce7e9] rounded-2xl p-8 sm:p-10 shadow-sm">
        <div className="flex flex-col items-center text-center mb-8">
          <img
            src="/logo.svg"
            alt="Connecteo"
            className="h-20 w-auto object-contain mb-4"
            referrerPolicy="no-referrer"
          />
          <h1 className="text-2xl font-black tracking-tight text-[#096475]">
            Plateforme de formation
          </h1>
          <p className="text-sm text-[#66757a] mt-1.5">
            Connectez-vous pour accéder à votre espace de gestion ou d’apprentissage.
          </p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
          <div>
            <label
              htmlFor="login-username"
              className="block text-sm font-bold text-[#243238] mb-1.5"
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
              placeholder="Votre identifiant"
              className="w-full h-11 px-3.5 rounded-lg border border-[#d6e2e4] bg-[#fbfdfd] text-[#243238] text-sm focus:outline-none focus:border-[#00afa9] focus:ring-3 focus:ring-[#00afa9]/15 transition-colors"
            />
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="block text-sm font-bold text-[#243238] mb-1.5"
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
              placeholder="Votre mot de passe"
              className="w-full h-11 px-3.5 rounded-lg border border-[#d6e2e4] bg-[#fbfdfd] text-[#243238] text-sm focus:outline-none focus:border-[#00afa9] focus:ring-3 focus:ring-[#00afa9]/15 transition-colors"
            />
          </div>

          {error && (
            <p className="text-sm font-semibold text-[#c0392b]" role="alert">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-11 rounded-lg bg-[#00afa9] hover:bg-[#096475] disabled:opacity-60 text-white font-bold text-sm transition-colors cursor-pointer"
          >
            {submitting ? 'Connexion...' : 'Se connecter'}
          </button>
        </form>
      </div>
    </div>
  );
};

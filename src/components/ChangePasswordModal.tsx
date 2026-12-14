import React, { useEffect, useState } from 'react';
import { CheckCircle2, Eye, EyeOff, KeyRound, ShieldAlert, X } from 'lucide-react';
import { updateOwnPasswordResilient } from '../lib/supabase';

interface ChangePasswordModalProps {
  open: boolean;
  username: string;
  userName: string;
  firstLoginMode?: 'optional' | 'required' | null;
  initialCurrentPassword?: string | null;
  onPasswordChanged?: () => void;
  onDismissLater?: () => void;
  onLogout?: () => void;
  onClose: () => void;
}

export const ChangePasswordModal: React.FC<ChangePasswordModalProps> = ({
  open,
  username,
  userName,
  firstLoginMode = null,
  initialCurrentPassword = null,
  onPasswordChanged,
  onDismissLater,
  onLogout,
  onClose,
}) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setSuccess('');
    setNewPassword('');
    setConfirmPassword('');
    setShowCurrent(false);
    setShowNew(false);
    setShowConfirm(false);
    setCurrentPassword(initialCurrentPassword ? initialCurrentPassword : '');
  }, [open, initialCurrentPassword]);

  if (!open) return null;

  const isRequiredFirstLogin = firstLoginMode === 'required' && !success;
  const isFirstLogin = firstLoginMode === 'optional' || firstLoginMode === 'required';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!currentPassword.trim()) {
      setError('Veuillez saisir votre mot de passe actuel (ou votre matricule initial).');
      return;
    }
    if (newPassword.trim().length < 4) {
      setError('Le nouveau mot de passe doit contenir au moins 4 caractères.');
      return;
    }
    if (newPassword.trim() !== confirmPassword.trim()) {
      setError('La confirmation ne correspond pas au nouveau mot de passe.');
      return;
    }
    if (newPassword.trim() === currentPassword.trim()) {
      setError('Veuillez choisir un nouveau mot de passe différent du mot de passe actuel.');
      return;
    }

    setSaving(true);
    const res = await updateOwnPasswordResilient({
      username,
      currentPassword: currentPassword.trim(),
      newPassword: newPassword.trim(),
    });
    setSaving(false);

    if (!res.ok) {
      setError(res.error || 'Impossible de modifier le mot de passe.');
      return;
    }

    setSuccess('Votre mot de passe personnel a été enregistré sur tous vos appareils.');
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    onPasswordChanged?.();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0d272c]/55 backdrop-blur-[3px] p-4">
      <div className="w-full max-w-md bg-white dark:bg-[#132229] rounded-2xl border border-[#dce7e9] dark:border-[#243b46] shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#e5eeee] dark:border-[#243b46] bg-[#f8fbfb] dark:bg-[#0f1d24] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-[#e8f8f6] text-[#087c78] flex items-center justify-center">
              <KeyRound className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-sm font-bold text-[#096475] dark:text-[#4dd0c8]">
                {isFirstLogin
                  ? 'Première connexion · Mot de passe'
                  : 'Changer mon mot de passe'}
              </h3>
              <p className="text-[11px] text-[#6f7d81] dark:text-[#95adb5]">
                {userName} · @{username}
              </p>
            </div>
          </div>
          {!isRequiredFirstLogin && (
            <button
              type="button"
              onClick={firstLoginMode === 'optional' && onDismissLater ? onDismissLater : onClose}
              aria-label="Fermer"
              className="h-8 w-8 rounded-lg border border-[#dce7e9] bg-white hover:bg-[#f4f7f8] text-[#46575c] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {isFirstLogin && !success && (
            <div
              className={`p-3 rounded-xl border text-xs leading-relaxed flex items-start gap-2.5 ${
                isRequiredFirstLogin
                  ? 'bg-[#fff8ea] border-[#f0d8a8] text-[#7a5210]'
                  : 'bg-[#eefaf8] border-[#cdece7] text-[#096475]'
              }`}
            >
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">
                  {isRequiredFirstLogin
                    ? 'Modification requise lors de votre première connexion'
                    : 'Personnalisez votre mot de passe'}
                </p>
                <p className="mt-0.5 text-[11px]">
                  {isRequiredFirstLogin
                    ? 'Pour accéder à votre espace de formation, veuillez définir un mot de passe personnel.'
                    : 'Nous vous recommandons de définir votre mot de passe personnel. Vous pouvez aussi reporter cette étape à plus tard.'}
                </p>
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg bg-[#fdf2f2] border border-[#f5c6cb] text-xs font-semibold text-[#c0392b]">
              {error}
            </div>
          )}
          {success && (
            <div className="p-3 rounded-lg bg-[#edf8f7] border border-[#bce5e2] text-xs font-semibold text-[#087c78] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{success}</span>
            </div>
          )}

          {!success && (
            <>
              <div>
                <label className="block text-xs font-bold text-[#243238] dark:text-[#d5e4e8] mb-1">
                  Mot de passe actuel (ou matricule initial)
                </label>
                <div className="relative">
                  <input
                    type={showCurrent ? 'text' : 'password'}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Saisissez votre mot de passe actuel"
                    className="w-full h-10 pl-3 pr-10 rounded-lg border border-[#dce7e9] text-sm focus:outline-none focus:border-[#00afa9]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrent((v) => !v)}
                    aria-label={
                      showCurrent ? 'Masquer le mot de passe' : 'Afficher le mot de passe'
                    }
                    title={
                      showCurrent ? 'Masquer le mot de passe' : 'Afficher le mot de passe'
                    }
                    className="absolute inset-y-0 right-0 px-3 flex items-center text-[#71818a] hover:text-[#096475] cursor-pointer"
                  >
                    {showCurrent ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#243238] dark:text-[#d5e4e8] mb-1">
                  Nouveau mot de passe
                </label>
                <div className="relative">
                  <input
                    type={showNew ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 4 caractères"
                    className="w-full h-10 pl-3 pr-10 rounded-lg border border-[#dce7e9] text-sm focus:outline-none focus:border-[#00afa9]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNew((v) => !v)}
                    aria-label={
                      showNew ? 'Masquer le mot de passe' : 'Afficher le mot de passe'
                    }
                    title={
                      showNew ? 'Masquer le mot de passe' : 'Afficher le mot de passe'
                    }
                    className="absolute inset-y-0 right-0 px-3 flex items-center text-[#71818a] hover:text-[#096475] cursor-pointer"
                  >
                    {showNew ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#243238] dark:text-[#d5e4e8] mb-1">
                  Confirmer le nouveau mot de passe
                </label>
                <div className="relative">
                  <input
                    type={showConfirm ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Répétez le nouveau mot de passe"
                    className="w-full h-10 pl-3 pr-10 rounded-lg border border-[#dce7e9] text-sm focus:outline-none focus:border-[#00afa9]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm((v) => !v)}
                    aria-label={
                      showConfirm ? 'Masquer le mot de passe' : 'Afficher le mot de passe'
                    }
                    title={
                      showConfirm ? 'Masquer le mot de passe' : 'Afficher le mot de passe'
                    }
                    className="absolute inset-y-0 right-0 px-3 flex items-center text-[#71818a] hover:text-[#096475] cursor-pointer"
                  >
                    {showConfirm ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
            </>
          )}

          <div className="pt-2 flex items-center justify-end gap-2.5">
            {success ? (
              <button
                type="button"
                onClick={onClose}
                className="h-9 px-4 rounded-lg bg-[#00afa9] hover:bg-[#096475] text-white text-xs font-bold cursor-pointer"
              >
                {isFirstLogin ? 'Accéder à mon espace' : 'Fermer'}
              </button>
            ) : (
              <>
                {isRequiredFirstLogin ? (
                  onLogout && (
                    <button
                      type="button"
                      onClick={onLogout}
                      className="h-9 px-4 rounded-lg border border-[#dce7e9] bg-white hover:bg-[#f4f7f8] text-xs font-bold text-[#46575c] cursor-pointer"
                    >
                      Se déconnecter
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    onClick={
                      firstLoginMode === 'optional' && onDismissLater ? onDismissLater : onClose
                    }
                    className="h-9 px-4 rounded-lg border border-[#dce7e9] bg-white hover:bg-[#f4f7f8] text-xs font-bold text-[#46575c] cursor-pointer"
                  >
                    {firstLoginMode === 'optional' ? 'Plus tard' : 'Fermer'}
                  </button>
                )}
                <button
                  type="submit"
                  disabled={saving}
                  className="h-9 px-4 rounded-lg bg-[#00afa9] hover:bg-[#096475] disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                >
                  {saving ? 'Enregistrement...' : 'Enregistrer mon mot de passe'}
                </button>
              </>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { Profile } from '../types';
import { saveUserProfileResilient } from '../lib/supabase';

interface UserModalProps {
  open: boolean;
  editingUser: Profile | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export const UserModal: React.FC<UserModalProps> = ({
  open,
  editingUser,
  onClose,
  onSaved,
}) => {
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [matricule, setMatricule] = useState('');
  const [bu, setBu] = useState('');
  const [fonction, setFonction] = useState('');
  const [role, setRole] = useState<'apprenant' | 'formateur' | 'admin'>('apprenant');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!open) return;
    setErrorMsg('');
    if (editingUser) {
      setFullName(editingUser.full_name || '');
      setUsername(editingUser.username || '');
      setPassword('');
      setMatricule(editingUser.matricule || '');
      setBu(editingUser.bu || '');
      setFonction(editingUser.fonction || '');
      const normalizedRole = (editingUser.role || 'apprenant').toLowerCase();
      setRole(
        normalizedRole === 'admin'
          ? 'admin'
          : normalizedRole === 'formateur'
          ? 'formateur'
          : 'apprenant'
      );
    } else {
      setFullName('');
      setUsername('');
      setPassword('');
      setMatricule('');
      setBu('');
      setFonction('');
      setRole('apprenant');
    }
  }, [open, editingUser]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!fullName.trim() || !username.trim()) {
      setErrorMsg('Le nom complet et l’identifiant sont obligatoires.');
      return;
    }

    setSaving(true);
    const payload: Record<string, unknown> = {
      full_name: fullName.trim(),
      username: username.trim(),
      matricule: matricule.trim() || null,
      bu: bu.trim() || null,
      fonction: fonction.trim() || null,
      role,
    };

    if (password.trim()) {
      payload.password = password.trim();
    }

    const { error } = await saveUserProfileResilient(payload, editingUser?.id);
    setSaving(false);

    if (error) {
      setErrorMsg(error);
      return;
    }

    if (password.trim()) {
      try {
        const raw = localStorage.getItem('connecteo_local_creds');
        const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
        map[username.trim()] = password.trim();
        localStorage.setItem('connecteo_local_creds', JSON.stringify(map));
      } catch {
        // ignore storage errors
      }
    }

    await onSaved();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0d272c]/50 backdrop-blur-[3px] p-4">
      <div className="w-full max-w-lg bg-white rounded-2xl border border-[#dce7e9] shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#e5eeee] flex items-center justify-between bg-[#f8fbfb]">
          <div>
            <h3 className="text-base font-bold text-[#096475]">
              {editingUser ? 'Modifier le collaborateur' : 'Nouveau collaborateur'}
            </h3>
            <p className="text-xs text-[#6f7d81]">
              Renseignez les informations du profil et ses droits d&apos;accès.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="h-9 w-9 rounded-lg border border-[#dce7e9] bg-white hover:bg-[#f4f7f8] text-[#46575c] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-6 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-lg bg-[#fdf2f2] border border-[#f5c6cb] text-xs font-semibold text-[#c0392b]">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-bold text-[#243238] mb-1">
                Nom complet *
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Ex : Marie Dupont"
                className="w-full h-10 px-3 rounded-lg border border-[#dce7e9] text-sm focus:outline-none focus:border-[#00afa9]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#243238] mb-1">
                Identifiant *
              </label>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Ex : m.dupont"
                className="w-full h-10 px-3 rounded-lg border border-[#dce7e9] text-sm focus:outline-none focus:border-[#00afa9]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-bold text-[#243238] mb-1">
                Mot de passe {editingUser ? '(laisser vide pour conserver)' : '(optionnel)'}
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full h-10 px-3 rounded-lg border border-[#dce7e9] text-sm focus:outline-none focus:border-[#00afa9]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#243238] mb-1">
                Matricule
              </label>
              <input
                type="text"
                value={matricule}
                onChange={(e) => setMatricule(e.target.value)}
                placeholder="Ex : EMP-1042"
                className="w-full h-10 px-3 rounded-lg border border-[#dce7e9] text-sm focus:outline-none focus:border-[#00afa9]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-bold text-[#243238] mb-1">BU / Pôle</label>
              <input
                type="text"
                value={bu}
                onChange={(e) => setBu(e.target.value)}
                placeholder="Ex : Commercial"
                className="w-full h-10 px-3 rounded-lg border border-[#dce7e9] text-sm focus:outline-none focus:border-[#00afa9]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#243238] mb-1">Fonction</label>
              <input
                type="text"
                value={fonction}
                onChange={(e) => setFonction(e.target.value)}
                placeholder="Ex : Conseiller"
                className="w-full h-10 px-3 rounded-lg border border-[#dce7e9] text-sm focus:outline-none focus:border-[#00afa9]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#243238] mb-1">Rôle</label>
              <select
                value={role}
                onChange={(e) =>
                  setRole(e.target.value as 'apprenant' | 'formateur' | 'admin')
                }
                className="w-full h-10 px-3 rounded-lg border border-[#dce7e9] text-sm bg-white focus:outline-none focus:border-[#00afa9]"
              >
                <option value="apprenant">Apprenant</option>
                <option value="formateur">Formateur</option>
                <option value="admin">Admin</option>
              </select>
            </div>
          </div>

          <div className="pt-4 border-t border-[#e5eeee] flex justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="h-10 px-4 rounded-lg border border-[#dce7e9] bg-white text-xs font-bold text-[#46575c] cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-10 px-5 rounded-lg bg-[#00afa9] hover:bg-[#096475] disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
            >
              {saving ? 'Enregistrement...' : editingUser ? 'Mettre à jour' : 'Créer l’utilisateur'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

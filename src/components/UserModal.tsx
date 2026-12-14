import React, { useEffect, useMemo, useState } from 'react';
import { Building2, CalendarClock, Eye, EyeOff, KeyRound, PlusCircle, X } from 'lucide-react';
import type { Profile, UserCategory, UserRole } from '../types';
import {
  type FirstLoginPasswordMode,
  saveLocalCredentialBackup,
  saveUserProfileResilient,
  SUPABASE_PERMISSIONS_SQL,
} from '../lib/supabase';
import {
  addDaysIso,
  computeExternalAccessSummary,
  formatShortDateFr,
  getTodayIso,
  normalizeUserCategory,
} from '../lib/externalAccess';

interface UserModalProps {
  open: boolean;
  editingUser: Profile | null;
  currentUserRole?: UserRole;
  managerCandidates?: Profile[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export const UserModal: React.FC<UserModalProps> = ({
  open,
  editingUser,
  currentUserRole = 'admin',
  managerCandidates = [],
  onClose,
  onSaved,
}) => {
  const isTrainer = currentUserRole === 'formateur';

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [firstLoginPasswordMode, setFirstLoginPasswordMode] =
    useState<FirstLoginPasswordMode>('optional');
  const [matricule, setMatricule] = useState('');
  const [bu, setBu] = useState('');
  const [fonction, setFonction] = useState('');
  const [role, setRole] = useState<'apprenant' | 'manager' | 'formateur' | 'admin'>('apprenant');
  const [managerId, setManagerId] = useState('');

  // Interne / Externe & accès B2B
  const [userType, setUserType] = useState<UserCategory>('interne');
  const [companyName, setCompanyName] = useState('');
  const [accessStartDate, setAccessStartDate] = useState('');
  const [accessEndDate, setAccessEndDate] = useState('');
  const [extensionEnabled, setExtensionEnabled] = useState(false);
  const [extensionDays, setExtensionDays] = useState<number>(0);
  const [extensionUntil, setExtensionUntil] = useState('');
  const [extensionReason, setExtensionReason] = useState('');

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [schemaWarningCols, setSchemaWarningCols] = useState<string[]>([]);
  const [copiedSql, setCopiedSql] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErrorMsg('');
    setSchemaWarningCols([]);
    setCopiedSql(false);
    setShowPassword(false);
    if (editingUser) {
      setFullName(editingUser.full_name || '');
      setUsername(editingUser.username || '');
      setEmail(editingUser.email || '');
      setPassword('');
      setFirstLoginPasswordMode(editingUser.first_login_password_mode || 'none');
      setMatricule(editingUser.matricule || '');
      setBu(editingUser.bu || '');
      setFonction(editingUser.fonction || '');
      const normalizedRole = (editingUser.role || 'apprenant').toLowerCase();
      if (isTrainer) {
        setRole('apprenant');
      } else {
        setRole(
          normalizedRole === 'admin'
            ? 'admin'
            : normalizedRole === 'formateur'
            ? 'formateur'
            : normalizedRole === 'manager'
            ? 'manager'
            : 'apprenant'
        );
      }

      const matchedManager = managerCandidates.find(
        (m) =>
          (editingUser.manager_id && m.id === editingUser.manager_id) ||
          (editingUser.manager_username && m.username === editingUser.manager_username)
      );
      setManagerId(matchedManager?.id || editingUser.manager_id || '');

      const cat = normalizeUserCategory(editingUser);
      setUserType(cat);
      setCompanyName(editingUser.company_name || '');
      setAccessStartDate(
        editingUser.access_start_date ? editingUser.access_start_date.slice(0, 10) : ''
      );
      setAccessEndDate(
        editingUser.access_end_date ? editingUser.access_end_date.slice(0, 10) : ''
      );
      const extDays = Math.max(0, Number(editingUser.extension_days || 0) || 0);
      const extUntil = editingUser.extension_until
        ? editingUser.extension_until.slice(0, 10)
        : '';
      const extReason = editingUser.extension_reason || '';
      setExtensionDays(extDays);
      setExtensionUntil(extUntil);
      setExtensionReason(extReason);
      setExtensionEnabled(Boolean(extDays > 0 || extUntil || extReason));
    } else {
      const today = getTodayIso();
      setFullName('');
      setUsername('');
      setEmail('');
      setPassword('');
      setFirstLoginPasswordMode('optional');
      setMatricule('');
      setBu('');
      setFonction('');
      setRole('apprenant');
      setManagerId('');
      setUserType('interne');
      setCompanyName('');
      setAccessStartDate(today);
      setAccessEndDate(addDaysIso(today, 30));
      setExtensionEnabled(false);
      setExtensionDays(0);
      setExtensionUntil('');
      setExtensionReason('');
    }
  }, [open, editingUser, isTrainer, managerCandidates]);

  const previewSummary = useMemo(
    () =>
      computeExternalAccessSummary({
        user_type: userType,
        company_name: companyName,
        access_start_date: accessStartDate || null,
        access_end_date: accessEndDate || null,
        extension_days: extensionEnabled ? extensionDays : 0,
        extension_until: extensionEnabled && extensionUntil ? extensionUntil : null,
        extension_reason: extensionEnabled ? extensionReason : '',
      }),
    [
      userType,
      companyName,
      accessStartDate,
      accessEndDate,
      extensionEnabled,
      extensionDays,
      extensionUntil,
      extensionReason,
    ]
  );

  if (!open) return null;

  const applyDurationPreset = (days: number) => {
    const start = accessStartDate || getTodayIso();
    setAccessStartDate(start);
    setAccessEndDate(addDaysIso(start, days));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!fullName.trim() || !username.trim()) {
      setErrorMsg('Le nom complet et l’identifiant sont obligatoires.');
      return;
    }

    if (userType === 'externe' && !companyName.trim()) {
      setErrorMsg('Veuillez renseigner le nom de la société participante pour un utilisateur externe.');
      return;
    }

    if (
      userType === 'externe' &&
      accessStartDate &&
      accessEndDate &&
      accessEndDate < accessStartDate
    ) {
      setErrorMsg('La date de clôture doit être postérieure à la date d’ouverture.');
      return;
    }

    if (
      isTrainer &&
      editingUser &&
      ['admin', 'formateur', 'manager'].includes(
        (editingUser.role || 'apprenant').toLowerCase()
      )
    ) {
      setErrorMsg(
        'En tant que formateur, vous ne pouvez modifier que des profils collaborateurs (apprenants).'
      );
      return;
    }

    const effectiveRole: 'apprenant' | 'manager' | 'formateur' | 'admin' = isTrainer
      ? 'apprenant'
      : role;

    const selectedManager = managerCandidates.find((m) => m.id === managerId) || null;

    setSaving(true);
    const payload: Record<string, unknown> = {
      full_name: fullName.trim(),
      username: username.trim(),
      email: email.trim() || null,
      matricule: matricule.trim() || null,
      bu: bu.trim() || null,
      fonction: fonction.trim() || null,
      role: effectiveRole,
      manager_id: selectedManager ? selectedManager.id : null,
      manager_username: selectedManager ? selectedManager.username : null,
      user_type: userType,
      company_name: userType === 'externe' ? companyName.trim() : null,
      access_start_date: userType === 'externe' && accessStartDate ? accessStartDate : null,
      access_end_date: userType === 'externe' && accessEndDate ? accessEndDate : null,
      extension_days: userType === 'externe' && extensionEnabled ? Math.max(0, extensionDays) : 0,
      extension_until:
        userType === 'externe' && extensionEnabled && extensionUntil ? extensionUntil : null,
      extension_reason:
        userType === 'externe' && extensionEnabled && extensionReason.trim()
          ? extensionReason.trim()
          : null,
    };

    if (password.trim()) {
      payload.password = password.trim();
    }
    payload.first_login_password_mode = firstLoginPasswordMode;

    const { error, missingColumns } = await saveUserProfileResilient(
      payload,
      editingUser?.id
    );
    setSaving(false);

    if (error) {
      setErrorMsg(error);
      return;
    }

    if (password.trim()) {
      saveLocalCredentialBackup([username.trim(), email.trim()], password.trim());
    }

    await onSaved();

    const importantMissing = (missingColumns || []).filter(
      (col) => col === 'password' || col === 'user_type'
    );
    if (importantMissing.length > 0) {
      setSchemaWarningCols(importantMissing);
      return;
    }

    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0d272c]/50 backdrop-blur-[3px] p-4">
      <div className="w-full max-w-2xl bg-white rounded-2xl border border-[#dce7e9] shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="px-6 py-4 border-b border-[#e5eeee] flex items-center justify-between bg-[#f8fbfb] shrink-0">
          <div>
            <h3 className="text-base font-bold text-[#096475]">
              {editingUser ? 'Modifier l’utilisateur' : 'Nouvel utilisateur'}
            </h3>
            <p className="text-xs text-[#6f7d81]">
              {isTrainer
                ? 'Créez ou mettez à jour un profil apprenant (interne ou externe).'
                : "Renseignez les informations du profil, son statut Interne/Externe et ses accès."}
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

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="p-6 space-y-4 overflow-y-auto flex-1"
        >
          {errorMsg && (
            <div className="p-3 rounded-lg bg-[#fdf2f2] border border-[#f5c6cb] text-xs font-semibold text-[#c0392b]">
              {errorMsg}
            </div>
          )}

          {schemaWarningCols.length > 0 && (
            <div className="p-3.5 rounded-xl bg-[#fff8ea] border border-[#f0d8a8] text-xs text-[#735116] space-y-2.5">
              <p className="font-bold text-[#8a5b11]">
                Profil enregistré, mais action requise pour la connexion depuis un autre PC
              </p>
              <p className="leading-relaxed">
                Votre table Supabase <code className="font-mono-tabular font-bold">profiles</code> ne contient pas encore la/les colonne(s) :{' '}
                <strong>{schemaWarningCols.join(', ')}</strong>. Sans la colonne{' '}
                <code className="font-mono-tabular">password</code>, un tiers ne pourra se connecter qu&apos;avec son matricule (si renseigné) depuis son propre ordinateur.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(SUPABASE_PERMISSIONS_SQL);
                      setCopiedSql(true);
                    } catch {
                      // ignore
                    }
                  }}
                  className="h-8 px-3 rounded-lg bg-[#087c78] hover:bg-[#065f5c] text-white text-[11px] font-bold cursor-pointer"
                >
                  {copiedSql ? 'Script SQL copié !' : 'Copier le script SQL Supabase'}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="h-8 px-3 rounded-lg border border-[#e3c78d] bg-white hover:bg-[#fffaf0] text-[#735116] text-[11px] font-bold cursor-pointer"
                >
                  J&apos;ai compris, fermer
                </button>
              </div>
            </div>
          )}

          {/* Sélecteur Interne / Externe */}
          <div>
            <label className="block text-xs font-bold text-[#243238] mb-1.5">
              Statut d&apos;appartenance *
            </label>
            <div className="grid grid-cols-2 gap-2.5 p-1 rounded-xl bg-[#eef3f4]">
              <button
                type="button"
                onClick={() => setUserType('interne')}
                className={`h-9 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  userType === 'interne'
                    ? 'bg-white text-[#087c78] shadow-xs'
                    : 'text-[#5d6c71] hover:text-[#172b36]'
                }`}
              >
                Interne (Collaborateur Connecteo)
              </button>
              <button
                type="button"
                onClick={() => {
                  setUserType('externe');
                  if (!accessStartDate) {
                    const today = getTodayIso();
                    setAccessStartDate(today);
                    if (!accessEndDate) setAccessEndDate(addDaysIso(today, 30));
                  }
                }}
                className={`h-9 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  userType === 'externe'
                    ? 'bg-white text-[#096475] shadow-xs'
                    : 'text-[#5d6c71] hover:text-[#172b36]'
                }`}
              >
                Externe (Entreprise cliente / Vente)
              </button>
            </div>
          </div>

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
                Mot de passe{' '}
                {editingUser
                  ? '(laisser vide pour conserver)'
                  : '(recommandé pour un accès tiers)'}
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full h-10 pl-3 pr-10 rounded-lg border border-[#dce7e9] text-sm focus:outline-none focus:border-[#00afa9]"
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
              {editingUser && editingUser.has_password === false && !password.trim() && (
                <p className="text-[10.5px] font-semibold text-[#b26a19] mt-1">
                  Aucun mot de passe enregistré sur le serveur pour ce compte. Saisissez-en un ici pour autoriser la connexion depuis n&apos;importe quel PC.
                </p>
              )}
              {!editingUser && !password.trim() && (
                <p className="text-[10.5px] text-[#64767e] mt-1">
                  Si laissé vide, l&apos;utilisateur pourra se connecter avec son matricule (si renseigné).
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-[#243238] mb-1">
                Matricule / Réf. participant
              </label>
              <input
                type="text"
                value={matricule}
                onChange={(e) => setMatricule(e.target.value)}
                placeholder={userType === 'externe' ? 'Ex : EXT-2026-01' : 'Ex : EMP-1042'}
                className="w-full h-10 px-3 rounded-lg border border-[#dce7e9] text-sm focus:outline-none focus:border-[#00afa9]"
              />
            </div>
          </div>

          {/* Option de modification du mot de passe à la première connexion */}
          <div className="p-3.5 rounded-xl border border-[#dce7e9] bg-[#f8fbfb] space-y-2.5">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={firstLoginPasswordMode !== 'none'}
                onChange={(e) =>
                  setFirstLoginPasswordMode(e.target.checked ? 'optional' : 'none')
                }
                className="w-4 h-4 mt-0.5 accent-[#00afa9] rounded cursor-pointer"
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#096475]">
                  <KeyRound className="w-3.5 h-3.5 text-[#00afa9] shrink-0" />
                  <span>Modifier le mot de passe à la première connexion</span>
                </div>
                <p className="text-[11px] text-[#64767e] mt-0.5 leading-relaxed">
                  L&apos;utilisateur sera invité dès sa connexion à définir son mot de passe personnel.
                </p>
              </div>
            </label>

            {firstLoginPasswordMode !== 'none' && (
              <div className="pl-6 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setFirstLoginPasswordMode('optional')}
                  className={`h-8 px-3 rounded-lg border text-[11px] font-bold transition-colors cursor-pointer ${
                    firstLoginPasswordMode === 'optional'
                      ? 'bg-[#e8f8f6] border-[#00afa9] text-[#087c78]'
                      : 'bg-white border-[#dce7e9] text-[#5d6c71] hover:bg-[#f4f7f8]'
                  }`}
                >
                  Proposer (bouton « Plus tard »)
                </button>
                <button
                  type="button"
                  onClick={() => setFirstLoginPasswordMode('required')}
                  className={`h-8 px-3 rounded-lg border text-[11px] font-bold transition-colors cursor-pointer ${
                    firstLoginPasswordMode === 'required'
                      ? 'bg-[#fff3e3] border-[#e4a657] text-[#9b5b10]'
                      : 'bg-white border-[#dce7e9] text-[#5d6c71] hover:bg-[#f4f7f8]'
                  }`}
                >
                  Obligatoire avant accès au portail
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-bold text-[#243238] mb-1">
                Adresse e-mail (pour notifications)
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Ex : marie.dupont@connecteo.fr"
                className="w-full h-10 px-3 rounded-lg border border-[#dce7e9] text-sm focus:outline-none focus:border-[#00afa9]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#243238] mb-1">
                Manager direct de l&apos;apprenant
              </label>
              <select
                value={managerId}
                onChange={(e) => setManagerId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#dce7e9] text-sm bg-white focus:outline-none focus:border-[#00afa9]"
              >
                <option value="">Aucun manager direct assigné</option>
                {managerCandidates
                  .filter((m) => !editingUser || m.id !== editingUser.id)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.full_name || m.username} ({(m.role || 'manager').toUpperCase()}
                      {m.bu ? ` · ${m.bu}` : ''})
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-bold text-[#243238] mb-1">
                {userType === 'externe' ? 'Service / Équipe' : 'BU / Pôle'}
              </label>
              <input
                type="text"
                value={bu}
                onChange={(e) => setBu(e.target.value)}
                placeholder={userType === 'externe' ? 'Ex : Service Client' : 'Ex : Commercial'}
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
                value={isTrainer ? 'apprenant' : role}
                disabled={isTrainer}
                onChange={(e) =>
                  setRole(
                    e.target.value as 'apprenant' | 'manager' | 'formateur' | 'admin'
                  )
                }
                className="w-full h-10 px-3 rounded-lg border border-[#dce7e9] text-sm bg-white disabled:bg-[#f4f7f8] disabled:text-[#5d6c71] focus:outline-none focus:border-[#00afa9]"
              >
                <option value="apprenant">Apprenant</option>
                {!isTrainer && <option value="manager">Manager direct</option>}
                {!isTrainer && <option value="formateur">Formateur</option>}
                {!isTrainer && <option value="admin">Admin</option>}
              </select>
            </div>
          </div>

          {/* Section dédiée Externe : Société, Délai d'ouverture & Extension congés */}
          {userType === 'externe' && (
            <div className="p-4 rounded-xl border border-[#cce1e1] bg-[#f7fbfb] space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="w-8 h-8 rounded-lg bg-[#e8f8f6] text-[#087c78] flex items-center justify-center shrink-0">
                    <Building2 className="w-4 h-4" />
                  </span>
                  <div>
                    <h4 className="text-xs font-extrabold text-[#096475]">
                      Société participante &amp; Délai d&apos;ouverture (Externe)
                    </h4>
                    <p className="text-[11px] text-[#64767e]">
                      Définissez l&apos;entreprise cliente, la période d&apos;accès et une éventuelle prolongation pour congés.
                    </p>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#243238] mb-1">
                  Entreprise / Société participante *
                </label>
                <input
                  type="text"
                  required={userType === 'externe'}
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Ex : Groupe Horizon, Acme Telecom..."
                  className="w-full h-10 px-3 rounded-lg border border-[#dce7e9] bg-white text-sm focus:outline-none focus:border-[#00afa9]"
                />
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-bold text-[#243238]">
                    Délai d&apos;ouverture de la plateforme
                  </label>
                  <div className="flex items-center gap-1.5">
                    {[15, 30, 60, 90].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => applyDurationPreset(d)}
                        className="h-6 px-2 rounded border border-[#d6ecea] bg-white hover:bg-[#e8f8f6] text-[11px] font-bold text-[#087c78] cursor-pointer"
                      >
                        +{d}j
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#64767e] mb-1">
                      Date d&apos;ouverture
                    </label>
                    <input
                      type="date"
                      value={accessStartDate}
                      onChange={(e) => setAccessStartDate(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-[#dce7e9] bg-white text-xs font-mono-tabular focus:outline-none focus:border-[#00afa9]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#64767e] mb-1">
                      Date de clôture initiale
                    </label>
                    <input
                      type="date"
                      value={accessEndDate}
                      onChange={(e) => setAccessEndDate(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-[#dce7e9] bg-white text-xs font-mono-tabular focus:outline-none focus:border-[#00afa9]"
                    />
                  </div>
                </div>
              </div>

              {/* Option d'extension (congés / absence) */}
              <div className="pt-3 border-t border-[#ddeaea] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-[#172b36] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={extensionEnabled}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setExtensionEnabled(checked);
                        if (checked && extensionDays === 0 && !extensionUntil) {
                          setExtensionDays(7);
                        }
                      }}
                      className="w-4 h-4 accent-[#00afa9] rounded"
                    />
                    <CalendarClock className="w-3.5 h-3.5 text-[#087c78]" />
                    <span>Activer une extension d&apos;accès (congés / absence)</span>
                  </label>

                  {extensionEnabled && (
                    <div className="flex items-center gap-1.5">
                      {[7, 14, 30].map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setExtensionDays(d)}
                          className={`h-6 px-2 rounded border text-[11px] font-bold cursor-pointer ${
                            extensionDays === d
                              ? 'bg-[#00afa9] border-[#00afa9] text-white'
                              : 'border-[#d6ecea] bg-white text-[#087c78] hover:bg-[#e8f8f6]'
                          }`}
                        >
                          +{d} jours
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {extensionEnabled && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#64767e] mb-1">
                        Jours ajoutés
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={365}
                        value={extensionDays}
                        onChange={(e) =>
                          setExtensionDays(Math.max(0, Number(e.target.value) || 0))
                        }
                        className="w-full h-9 px-3 rounded-lg border border-[#dce7e9] bg-white text-xs font-mono-tabular focus:outline-none focus:border-[#00afa9]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#64767e] mb-1">
                        Ou prolonger jusqu&apos;au
                      </label>
                      <input
                        type="date"
                        value={extensionUntil}
                        onChange={(e) => setExtensionUntil(e.target.value)}
                        className="w-full h-9 px-3 rounded-lg border border-[#dce7e9] bg-white text-xs font-mono-tabular focus:outline-none focus:border-[#00afa9]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#64767e] mb-1">
                        Motif (ex : congés)
                      </label>
                      <input
                        type="text"
                        value={extensionReason}
                        onChange={(e) => setExtensionReason(e.target.value)}
                        placeholder="Ex : Congés annuels"
                        className="w-full h-9 px-3 rounded-lg border border-[#dce7e9] bg-white text-xs focus:outline-none focus:border-[#00afa9]"
                      />
                    </div>
                  </div>
                )}

                <div className="px-3 py-2 rounded-lg bg-white border border-[#dce7e9] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="text-[#64767e]">
                    Échéance effective calculée :{' '}
                    <strong className="font-mono-tabular text-[#172b36]">
                      {previewSummary.effectiveEndDate
                        ? formatShortDateFr(previewSummary.effectiveEndDate)
                        : 'Accès ouvert sans date limite'}
                    </strong>
                  </span>
                  <span
                    className={`font-bold ${
                      previewSummary.status === 'expired'
                        ? 'text-[#c0392b]'
                        : previewSummary.status === 'extended'
                        ? 'text-[#087c78]'
                        : 'text-[#172b36]'
                    }`}
                  >
                    {previewSummary.statusLabel}
                  </span>
                </div>
              </div>
            </div>
          )}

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

interface ExternalExtensionModalProps {
  profile: Profile | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export const ExternalExtensionModal: React.FC<ExternalExtensionModalProps> = ({
  profile,
  onClose,
  onSaved,
}) => {
  const [extensionDays, setExtensionDays] = useState(0);
  const [extensionUntil, setExtensionUntil] = useState('');
  const [extensionReason, setExtensionReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!profile) return;
    setErrorMsg('');
    const currentDays = Math.max(0, Number(profile.extension_days || 0) || 0);
    setExtensionDays(currentDays > 0 ? currentDays : 7);
    setExtensionUntil(profile.extension_until ? profile.extension_until.slice(0, 10) : '');
    setExtensionReason(profile.extension_reason || 'Congés / absence pendant la session');
  }, [profile]);

  const preview = useMemo(() => {
    if (!profile) return null;
    return computeExternalAccessSummary({
      ...profile,
      user_type: 'externe',
      extension_days: extensionDays,
      extension_until: extensionUntil || null,
      extension_reason: extensionReason,
    });
  }, [profile, extensionDays, extensionUntil, extensionReason]);

  if (!profile) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg('');

    const { error } = await saveUserProfileResilient(
      {
        username: profile.username,
        user_type: 'externe',
        company_name: profile.company_name || null,
        access_start_date: profile.access_start_date || null,
        access_end_date: profile.access_end_date || null,
        extension_days: Math.max(0, extensionDays),
        extension_until: extensionUntil || null,
        extension_reason: extensionReason.trim() || null,
      },
      profile.id
    );

    setSaving(false);
    if (error) {
      setErrorMsg(error);
      return;
    }
    await onSaved();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0d272c]/50 backdrop-blur-[3px] p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-[#dce7e9] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#e5eeee] flex items-center justify-between bg-[#f8fbfb]">
          <div>
            <h3 className="text-sm font-bold text-[#096475]">
              Prolonger l&apos;accès externe
            </h3>
            <p className="text-[11px] text-[#6f7d81]">
              {profile.full_name || profile.username}
              {profile.company_name ? ` · ${profile.company_name}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="h-8 w-8 rounded-lg border border-[#dce7e9] bg-white hover:bg-[#f4f7f8] text-[#46575c] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSave(e)} className="p-5 space-y-4">
          {errorMsg && (
            <div className="p-2.5 rounded-lg bg-[#fdf2f2] border border-[#f5c6cb] text-xs font-semibold text-[#c0392b]">
              {errorMsg}
            </div>
          )}

          <div className="p-3 rounded-xl bg-[#f6f9fa] border border-[#e5ecee] text-xs space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[#64767e]">Fenêtre initiale :</span>
              <span className="font-mono-tabular font-semibold text-[#172b36]">
                {formatShortDateFr(profile.access_start_date)} →{' '}
                {formatShortDateFr(profile.access_end_date)}
              </span>
            </div>
            {preview && (
              <div className="flex items-center justify-between">
                <span className="text-[#64767e]">Nouvelle échéance :</span>
                <span className="font-mono-tabular font-bold text-[#087c78]">
                  {preview.effectiveEndDate
                    ? formatShortDateFr(preview.effectiveEndDate)
                    : 'Ouvert sans limite'}
                </span>
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-bold text-[#243238]">
                Extension rapide (jours ajoutés)
              </label>
              <div className="flex items-center gap-1">
                {[7, 14, 30].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setExtensionDays((prev) => prev + d)}
                    className="h-6 px-2 rounded border border-[#d6ecea] bg-[#e8f8f6] hover:bg-[#00afa9] hover:text-white text-[11px] font-bold text-[#087c78] inline-flex items-center gap-0.5 cursor-pointer transition-colors"
                  >
                    <PlusCircle className="w-3 h-3" />
                    <span>{d}j</span>
                  </button>
                ))}
              </div>
            </div>
            <input
              type="number"
              min={0}
              max={365}
              value={extensionDays}
              onChange={(e) => setExtensionDays(Math.max(0, Number(e.target.value) || 0))}
              className="w-full h-9 px-3 rounded-lg border border-[#dce7e9] text-xs font-mono-tabular focus:outline-none focus:border-[#00afa9]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#243238] mb-1">
              Ou date limite d&apos;extension personnalisée
            </label>
            <input
              type="date"
              value={extensionUntil}
              onChange={(e) => setExtensionUntil(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-[#dce7e9] text-xs font-mono-tabular focus:outline-none focus:border-[#00afa9]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#243238] mb-1">
              Motif de l&apos;extension
            </label>
            <input
              type="text"
              value={extensionReason}
              onChange={(e) => setExtensionReason(e.target.value)}
              placeholder="Ex : Participant en congés lors du partage initial"
              className="w-full h-9 px-3 rounded-lg border border-[#dce7e9] text-xs focus:outline-none focus:border-[#00afa9]"
            />
          </div>

          <div className="pt-3 border-t border-[#e5eeee] flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3.5 rounded-lg border border-[#dce7e9] bg-white text-xs font-bold text-[#46575c] cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-9 px-4 rounded-lg bg-[#00afa9] hover:bg-[#087d7a] disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
            >
              {saving ? 'Enregistrement...' : 'Appliquer l’extension'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

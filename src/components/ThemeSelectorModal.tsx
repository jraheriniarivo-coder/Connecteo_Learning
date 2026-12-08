import React, { useState } from 'react';
import { Check, Copy, Globe, Lock, Sparkles, UserCheck, X } from 'lucide-react';
import type { UserRole } from '../types';
import {
  PLATFORM_THEMES,
  type AdminPersonalTheme,
  type SeasonalThemeId,
} from '../lib/platformThemes';
import { SUPABASE_PERMISSIONS_SQL } from '../lib/supabase';
import { ThemeAnimatedEmblem } from './ThemeOverlay';

interface ThemeSelectorModalProps {
  open: boolean;
  userRole: UserRole;
  workspaceMode: 'admin' | 'learner';
  globalTheme: SeasonalThemeId;
  adminPersonalTheme: AdminPersonalTheme;
  reducedMotion: boolean;
  needsSettingsSql?: boolean;
  syncNotice?: string | null;
  onSelectGlobalTheme: (theme: SeasonalThemeId) => Promise<void> | void;
  onSelectAdminPersonalTheme: (pref: AdminPersonalTheme) => void;
  onToggleReducedMotion: (reduced: boolean) => void;
  onClose: () => void;
}

const ADMIN_PERSONAL_OPTIONS: Array<{
  id: AdminPersonalTheme;
  emblem: 'noel' | 'normal' | 'dark';
  label: string;
  description: string;
}> = [
  {
    id: 'follow_global',
    emblem: 'noel',
    label: 'Suivre le thème global',
    description: 'Votre espace Admin adopte le même thème saisonnier que tous les utilisateurs.',
  },
  {
    id: 'normal',
    emblem: 'normal',
    label: 'Thème normal personnel',
    description: 'Interface claire standard uniquement pour votre écran Admin, sans impacter les autres.',
  },
  {
    id: 'dark',
    emblem: 'dark',
    label: 'Thème sombre personnel',
    description: 'Mode sombre réservé exclusivement à votre profil Administrateur.',
  },
];

export const ThemeSelectorModal: React.FC<ThemeSelectorModalProps> = ({
  open,
  userRole,
  workspaceMode,
  globalTheme,
  adminPersonalTheme,
  reducedMotion,
  needsSettingsSql = false,
  syncNotice = null,
  onSelectGlobalTheme,
  onSelectAdminPersonalTheme,
  onToggleReducedMotion,
  onClose,
}) => {
  const [copiedSql, setCopiedSql] = useState(false);

  if (!open || userRole !== 'admin' || workspaceMode !== 'admin') {
    return null;
  }

  const globalThemes = PLATFORM_THEMES.filter((t) => !t.adminOnly);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#172b36]/45 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="theme-selector-title"
    >
      <div className="w-full max-w-3xl bg-white dark:bg-[#132229] border border-[#dce7e9] dark:border-[#243b46] rounded-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#e5ecee] dark:border-[#243b46] flex items-center justify-between gap-4 bg-[#f8fbfb] dark:bg-[#0f1d24]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#e7f7f5] dark:bg-[#18343d] text-[#087c78] dark:text-[#18c4bd] flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="theme-selector-title"
                className="text-base font-extrabold text-[#172b36] dark:text-[#e6f2f4] truncate"
              >
                Gouvernance des thèmes (Admin uniquement)
              </h2>
              <p className="text-xs text-[#71818a] dark:text-[#95adb5] truncate">
                Définissez le thème uniforme de tous les utilisateurs et votre préférence personnelle Admin.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la fenêtre des thèmes"
            className="w-8 h-8 rounded-lg border border-[#e5ecee] dark:border-[#243b46] bg-white dark:bg-[#16272f] text-[#4b626d] dark:text-[#b4c8cf] hover:bg-[#f6f9fa] dark:hover:bg-[#1d323c] flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-6">
          {needsSettingsSql && (
            <div className="rounded-xl border border-[#f0d8a8] bg-[#fffaf0] px-4 py-3 text-xs text-[#8a5b12] flex flex-wrap items-center justify-between gap-3">
              <span>
                Pour diffuser le thème global en temps réel sur tous les PC/sessions, exécutez le script SQL dans Supabase (table <code>platform_settings</code>).
              </span>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(SUPABASE_PERMISSIONS_SQL);
                    setCopiedSql(true);
                    setTimeout(() => setCopiedSql(false), 2000);
                  } catch {
                    // ignore
                  }
                }}
                className="h-8 px-3 rounded-lg border border-[#e5c27b] bg-white hover:bg-[#fff6e3] text-[#8a5b12] font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{copiedSql ? 'Script SQL copié' : 'Copier le script SQL'}</span>
              </button>
            </div>
          )}

          {syncNotice && (
            <div className="rounded-xl border border-[#cceae5] dark:border-[#25555a] bg-[#effaf8] dark:bg-[#153137] px-4 py-2.5 text-xs font-semibold text-[#087c78] dark:text-[#4dd0c8]">
              {syncNotice}
            </div>
          )}

          {/* Section 1 : Thème global uniforme pour toutes les sessions */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#087c78] dark:text-[#4dd0c8]" />
                <h3 className="text-[13px] font-extrabold text-[#172b36] dark:text-[#e6f2f4]">
                  1. Thème global de la plateforme (toutes les sessions actives)
                </h3>
              </div>
              <span className="text-[11px] font-semibold text-[#71818a] dark:text-[#95adb5]">
                Formateurs · Managers · Apprenants
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {globalThemes.map((item) => {
                const isSelected = globalTheme === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => void onSelectGlobalTheme(item.id as SeasonalThemeId)}
                    className={`group text-left rounded-xl border p-3.5 transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                      isSelected
                        ? 'border-[#00afa9] bg-[#f2fbfa] dark:bg-[#163138] ring-2 ring-[#00afa9]/20'
                        : 'border-[#e5ecee] dark:border-[#243b46] bg-white dark:bg-[#15252d] hover:border-[#b7d8d5] dark:hover:border-[#2f515e]'
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <ThemeAnimatedEmblem
                          theme={item.id}
                          size="md"
                          animated={!reducedMotion}
                        />
                        <div className="flex items-center gap-1.5">
                          {item.seasonalHighlight && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#fdeceb] text-[#b43225] text-[10px] font-bold">
                              De saison
                            </span>
                          )}
                          {isSelected && (
                            <span className="w-6 h-6 rounded-full bg-[#00afa9] text-white flex items-center justify-center">
                              <Check className="w-3.5 h-3.5" />
                            </span>
                          )}
                        </div>
                      </div>

                      <div>
                        <h4 className="text-[13px] font-extrabold text-[#172b36] dark:text-[#e6f2f4]">
                          {item.label}
                        </h4>
                        <p className="text-[11px] font-semibold text-[#087d7a] dark:text-[#4dd0c8] mt-0.5">
                          {item.periodLabel}
                        </p>
                        <p className="text-[11px] text-[#64767e] dark:text-[#9cb2ba] mt-1 leading-relaxed">
                          {item.description}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-[#eef3f4] dark:border-[#223640]">
                      <div className="flex items-center gap-1.5">
                        {item.swatches.map((hex, i) => (
                          <span
                            key={i}
                            className="w-3.5 h-3.5 rounded-full border border-black/10"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                      <span className="text-[11px] font-bold text-[#087c78] dark:text-[#4dd0c8]">
                        {isSelected ? 'Diffusé à tous' : 'Activer pour tous'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Section 2 : Thème personnel Admin (Strictement réservé au profil Admin) */}
          <section className="space-y-3 pt-4 border-t border-[#e5ecee] dark:border-[#243b46]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-[#087c78] dark:text-[#4dd0c8]" />
                <h3 className="text-[13px] font-extrabold text-[#172b36] dark:text-[#e6f2f4]">
                  2. Mon thème personnel Admin (votre session uniquement)
                </h3>
              </div>
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#71818a] dark:text-[#95adb5]">
                <Lock className="w-3 h-3" />
                Invisible aux autres profils
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {ADMIN_PERSONAL_OPTIONS.map((opt) => {
                const isSelected = adminPersonalTheme === opt.id;
                const previewTheme = opt.id === 'follow_global' ? globalTheme : opt.emblem;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onSelectAdminPersonalTheme(opt.id)}
                    className={`text-left rounded-xl border p-3.5 transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                      isSelected
                        ? 'border-[#00afa9] bg-[#f2fbfa] dark:bg-[#163138] ring-2 ring-[#00afa9]/20'
                        : 'border-[#e5ecee] dark:border-[#243b46] bg-white dark:bg-[#15252d] hover:border-[#b7d8d5] dark:hover:border-[#2f515e]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <ThemeAnimatedEmblem
                        theme={previewTheme}
                        size="sm"
                        animated={!reducedMotion}
                      />
                      {isSelected && (
                        <span className="w-5 h-5 rounded-full bg-[#00afa9] text-white flex items-center justify-center">
                          <Check className="w-3 h-3" />
                        </span>
                      )}
                    </div>
                    <div>
                      <p className="text-xs font-extrabold text-[#172b36] dark:text-[#e6f2f4]">
                        {opt.label}
                      </p>
                      <p className="text-[11px] text-[#64767e] dark:text-[#9cb2ba] mt-1 leading-relaxed">
                        {opt.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[#e5ecee] dark:border-[#243b46] bg-[#f8fbfb] dark:bg-[#0f1d24] flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2.5 text-xs font-medium text-[#4b626d] dark:text-[#b4c8cf] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={reducedMotion}
              onChange={(e) => onToggleReducedMotion(e.target.checked)}
              className="w-4 h-4 rounded accent-[#00afa9] cursor-pointer"
            />
            <span>Réduire les animations et mouvements de fond</span>
          </label>

          <button
            type="button"
            onClick={onClose}
            className="h-9 px-5 rounded-lg bg-[#00afa9] hover:bg-[#087d7a] text-white text-xs font-bold cursor-pointer transition-colors"
          >
            Terminer
          </button>
        </div>
      </div>
    </div>
  );
};

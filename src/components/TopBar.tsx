import React, { useEffect, useRef, useState } from 'react';
import { Bell, LogOut, Menu, ArrowLeftRight, Palette, KeyRound } from 'lucide-react';
import type { UserSession } from '../types';
import { APP_STRINGS, getInitials, type AppLanguage } from '../lib/i18n';
import { getThemeMeta, type PlatformThemeId } from '../lib/platformThemes';
import { ThemeAnimatedEmblem, ThemeTopRibbon } from './ThemeOverlay';

export interface NavItem {
  id: string;
  label: string;
  badgeCount?: number;
}

interface TopBarProps {
  user: UserSession;
  navItems: NavItem[];
  activeNav: string;
  activeSubLabel?: string;
  workspaceMode: 'admin' | 'learner';
  onSwitchWorkspace?: (target?: 'admin' | 'learner') => void;
  pendingNotifCount?: number;
  onOpenNotifications?: () => void;
  onOpenMobileMenu: () => void;
  onLogout: () => void;
  lang: AppLanguage;
  onToggleLang: () => void;
  activeTheme: PlatformThemeId;
  canChangeTheme?: boolean;
  onOpenThemeModal: () => void;
  reducedMotion?: boolean;
  onOpenChangePassword?: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  user,
  navItems,
  activeNav,
  activeSubLabel,
  workspaceMode,
  onSwitchWorkspace,
  pendingNotifCount = 0,
  onOpenNotifications,
  onOpenMobileMenu,
  onLogout,
  lang,
  onToggleLang,
  activeTheme,
  canChangeTheme = false,
  onOpenThemeModal,
  reducedMotion = false,
  onOpenChangePassword,
}) => {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const t = APP_STRINGS[lang];
  const activeLabel = navItems.find((i) => i.id === activeNav)?.label || t.overview;
  const initials = getInitials(user.name);
  const themeMeta = getThemeMeta(activeTheme);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  return (
    <div className="sticky top-0 z-20">
      <ThemeTopRibbon theme={activeTheme} />
      <header className="h-[70px] bg-white/95 dark:bg-[#132229]/95 backdrop-blur border-b border-[#e5ecee] dark:border-[#243b46] px-4 sm:px-8 flex items-center justify-between gap-4">
        {/* Left: Mobile trigger + Breadcrumb */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Ouvrir le menu"
            className="lg:hidden h-9 w-9 rounded-lg border border-[#e5ecee] dark:border-[#243b46] bg-white dark:bg-[#16272f] hover:bg-[#f6f9fa] dark:hover:bg-[#1c323b] text-[#172b36] dark:text-[#e6f2f4] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <Menu className="w-4 h-4" />
          </button>

          <nav
            aria-label="Fil d'Ariane"
            className="flex items-center gap-2.5 text-[11px] min-w-0 whitespace-nowrap"
          >
            <span className="hidden sm:inline font-bold tracking-[0.8px] text-[#91a0a6]">
              {t.workspace}
            </span>
            <span className="hidden sm:inline text-[#c7d0d4]" aria-hidden="true">
              /
            </span>
            <strong className="text-xs sm:text-[13px] font-bold text-[#4c626c] dark:text-[#d5e4e8] truncate">
              {activeLabel}
              {activeSubLabel ? ` · ${activeSubLabel}` : ''}
            </strong>
          </nav>
        </div>

        {/* Right: Role preview selector + Theme picker + Lang switch + Notifications + Profile Dropdown */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {(user.role === 'admin' || user.role === 'formateur' || user.role === 'manager') &&
            onSwitchWorkspace && (
            <label className="hidden md:flex items-center gap-2 text-[11px] text-[#71818a]">
              <span>{t.previewRole}</span>
              <select
                value={workspaceMode}
                onChange={(e) =>
                  onSwitchWorkspace(e.target.value === 'learner' ? 'learner' : 'admin')
                }
                aria-label={t.previewRole}
                className="h-[34px] px-2.5 rounded-[7px] border border-[#e5ecee] dark:border-[#243b46] bg-white dark:bg-[#0f1d24] text-[11px] font-semibold text-[#172b36] dark:text-[#e6f2f4] focus:outline-none focus:border-[#00afa9] cursor-pointer"
              >
                <option value="admin">
                  {user.role === 'formateur'
                    ? t.trainerView
                    : user.role === 'manager'
                    ? t.managerView
                    : t.adminView}
                </option>
                <option value="learner">{t.learnerView}</option>
              </select>
            </label>
          )}

          {canChangeTheme && (
            <button
              type="button"
              onClick={onOpenThemeModal}
              aria-label="Choisir le thème de la plateforme"
              title={`Thème actif : ${themeMeta.label}`}
              className="h-[34px] px-2.5 rounded-lg border border-[#e5ecee] dark:border-[#243b46] bg-white dark:bg-[#16272f] hover:bg-[#f6f9fa] dark:hover:bg-[#1c323b] text-[#4b626d] dark:text-[#d5e4e8] text-[11px] font-bold flex items-center gap-2 cursor-pointer transition-colors"
            >
              <ThemeAnimatedEmblem
                theme={activeTheme}
                size="sm"
                animated={!reducedMotion}
              />
              <span className="hidden sm:inline whitespace-nowrap">
                {themeMeta.shortLabel}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleLang}
            aria-label="Changer de langue"
            className="h-[34px] min-w-[38px] px-2 rounded-lg border border-[#e5ecee] dark:border-[#243b46] bg-white dark:bg-[#16272f] hover:bg-[#f6f9fa] dark:hover:bg-[#1c323b] text-[#4b626d] dark:text-[#d5e4e8] text-[11px] font-bold cursor-pointer transition-colors"
          >
            {lang === 'fr' ? 'EN' : 'FR'}
          </button>

          {workspaceMode === 'admin' && onOpenNotifications && (
            <button
              type="button"
              onClick={onOpenNotifications}
              aria-label={t.accessRequests}
              className="relative h-[34px] min-w-[36px] px-2.5 rounded-lg border border-[#e5ecee] dark:border-[#243b46] bg-white dark:bg-[#16272f] hover:bg-[#f6f9fa] dark:hover:bg-[#1c323b] text-[#4b626d] dark:text-[#d5e4e8] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <Bell className="w-4 h-4" />
              {pendingNotifCount > 0 && (
                <>
                  <span className="text-[11px] font-bold text-[#172b36] dark:text-[#e6f2f4] tabular-nums hidden sm:inline">
                    {pendingNotifCount}
                  </span>
                  <span className="w-1.5 h-1.5 rounded-full bg-[#f18b6a] absolute top-1.5 right-1.5 sm:static" />
                </>
              )}
            </button>
          )}

          {/* Profile Dropdown */}
          <div className="relative" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => setDropdownOpen((v) => !v)}
              aria-label="Menu profil"
              className="w-8 h-8 rounded-full bg-[#d8f1ed] dark:bg-[#184047] hover:bg-[#bce7e1] text-[#087c78] dark:text-[#4dd0c8] text-[11px] font-extrabold flex items-center justify-center cursor-pointer transition-colors"
            >
              {initials}
            </button>

            {dropdownOpen && (
              <div className="absolute right-0 top-11 w-64 bg-white dark:bg-[#132229] border border-[#e5ecee] dark:border-[#243b46] rounded-[10px] shadow-xl z-50 overflow-hidden">
                <div className="p-3.5 border-b border-[#e5ecee] dark:border-[#243b46] bg-[#f6f9fa] dark:bg-[#0f1d24]">
                  <strong className="block text-[13px] font-bold text-[#172b36] dark:text-[#e6f2f4] truncate">
                    {user.name}
                  </strong>
                  <small className="block text-[11px] text-[#71818a] dark:text-[#95adb5] mt-0.5 truncate">
                    {workspaceMode === 'admin'
                      ? user.role === 'formateur'
                        ? t.trainerSpace
                        : user.role === 'manager'
                        ? t.managerSpace
                        : t.adminSpace
                      : t.learnerSpace}{' '}
                    · @{user.username}
                  </small>
                </div>

                {canChangeTheme && (
                  <button
                    type="button"
                    onClick={() => {
                      setDropdownOpen(false);
                      onOpenThemeModal();
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-[#172b36] dark:text-[#d5e4e8] hover:bg-[#f5f9f9] dark:hover:bg-[#1a2e38] flex items-center justify-between gap-2.5 cursor-pointer border-b border-[#f0f4f5] dark:border-[#20333d]"
                  >
                    <span className="flex items-center gap-2.5">
                      <Palette className="w-3.5 h-3.5 shrink-0 text-[#087c78] dark:text-[#4dd0c8]" />
                      <span>Thème & animations</span>
                    </span>
                    <span className="text-[10px] font-bold text-[#087c78] dark:text-[#4dd0c8]">
                      {themeMeta.shortLabel}
                    </span>
                  </button>
                )}

                {(user.role === 'admin' || user.role === 'formateur' || user.role === 'manager') &&
                  onSwitchWorkspace && (
                  <button
                    type="button"
                    onClick={() => {
                      onSwitchWorkspace(workspaceMode === 'admin' ? 'learner' : 'admin');
                      setDropdownOpen(false);
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-[#087c78] dark:text-[#4dd0c8] hover:bg-[#f5f9f9] dark:hover:bg-[#1a2e38] flex items-center gap-2.5 cursor-pointer border-b border-[#f0f4f5] dark:border-[#20333d]"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {workspaceMode === 'admin'
                        ? t.switchToLearner
                        : user.role === 'formateur'
                        ? t.switchToTrainer
                        : user.role === 'manager'
                        ? t.switchToManager
                        : t.switchToAdmin}
                    </span>
                  </button>
                )}

                {onOpenChangePassword && (
                  <button
                    type="button"
                    onClick={() => {
                      setDropdownOpen(false);
                      onOpenChangePassword();
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-[#172b36] dark:text-[#d5e4e8] hover:bg-[#f5f9f9] dark:hover:bg-[#1a2e38] flex items-center gap-2.5 cursor-pointer border-b border-[#f0f4f5] dark:border-[#20333d]"
                  >
                    <KeyRound className="w-3.5 h-3.5 shrink-0 text-[#087c78] dark:text-[#4dd0c8]" />
                    <span>Changer mon mot de passe</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setDropdownOpen(false);
                    onLogout();
                  }}
                  className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-[#bc7545] hover:bg-[#fff0e8] dark:hover:bg-[#2a1d19] flex items-center gap-2.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5 shrink-0" />
                  <span>{t.logout}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>
    </div>
  );
};


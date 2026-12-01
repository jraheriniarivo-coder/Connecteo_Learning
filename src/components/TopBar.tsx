import React from 'react';
import { Bell, Menu } from 'lucide-react';
import type { UserSession } from '../types';

export interface NavItem {
  id: string;
  label: string;
}

interface TopBarProps {
  user: UserSession;
  navItems: NavItem[];
  activeNav: string;
  workspaceMode: 'admin' | 'learner';
  pendingNotifCount?: number;
  onOpenNotifications?: () => void;
  onOpenMobileMenu: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  user,
  navItems,
  activeNav,
  workspaceMode,
  pendingNotifCount = 0,
  onOpenNotifications,
  onOpenMobileMenu,
}) => {
  const activeLabel = navItems.find((i) => i.id === activeNav)?.label || 'Accueil';

  return (
    <header className="sticky top-0 z-20 h-16 bg-white/95 backdrop-blur border-b border-[#e2ecee] px-4 sm:px-8 flex items-center justify-between gap-4">
      {/* Zone 1: Mobile menu trigger + Breadcrumb */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Ouvrir le menu"
          className="lg:hidden h-9 w-9 rounded-lg border border-[#dce7e9] bg-white hover:bg-[#f4f7f8] text-[#096475] flex items-center justify-center shrink-0 cursor-pointer"
        >
          <Menu className="w-4 h-4" />
        </button>

        <nav
          aria-label="Fil d'Ariane"
          className="flex items-center gap-2 text-xs sm:text-sm min-w-0 whitespace-nowrap"
        >
          <span className="hidden sm:inline font-semibold text-[#6f7d81]">
            {workspaceMode === 'admin' ? 'Administration' : 'Espace Apprenant'}
          </span>
          <span className="hidden sm:inline text-[#b5c4c8]" aria-hidden="true">
            /
          </span>
          <span className="font-bold text-[#096475] truncate">{activeLabel}</span>
        </nav>
      </div>

      {/* Zone 2: Primary header actions */}
      <div className="flex items-center gap-3 shrink-0">
        {workspaceMode === 'admin' && onOpenNotifications && (
          <button
            type="button"
            onClick={onOpenNotifications}
            aria-label="Demandes d'inscription"
            className="h-9 px-3 rounded-lg border border-[#dce7e9] bg-white hover:bg-[#f4f9f9] text-[#096475] text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Bell className="w-4 h-4" />
            <span className="hidden sm:inline">Demandes</span>
            {pendingNotifCount > 0 && (
              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#c0392b] text-white text-[11px] font-bold flex items-center justify-center tabular-nums">
                {pendingNotifCount}
              </span>
            )}
          </button>
        )}

        <div className="hidden sm:flex items-center gap-2 pl-2 border-l border-[#e6eff1]">
          <span className="w-7 h-7 rounded-lg bg-[#e4f5f4] text-[#096475] text-xs font-black flex items-center justify-center">
            {user.name.charAt(0).toUpperCase()}
          </span>
          <span className="text-xs font-bold text-[#243238] max-w-[140px] truncate">
            {user.name}
          </span>
        </div>
      </div>
    </header>
  );
};


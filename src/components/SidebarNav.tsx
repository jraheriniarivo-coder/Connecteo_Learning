import React from 'react';
import {
  LayoutGrid,
  BookOpen,
  Users,
  BarChart3,
  FileSpreadsheet,
  Compass,
  GraduationCap,
  Bell,
  ArrowLeftRight,
  LogOut,
  X,
  Building2,
  UserCheck,
  AlertTriangle,
} from 'lucide-react';
import type { UserSession } from '../types';
import type { NavItem } from './TopBar';
import { APP_STRINGS, getInitials, type AppLanguage } from '../lib/i18n';
import { getThemeMeta, type PlatformThemeId } from '../lib/platformThemes';
import { ThemeAnimatedEmblem } from './ThemeOverlay';

interface SidebarNavProps {
  user: UserSession;
  navItems: NavItem[];
  activeNav: string;
  onSelectNav: (id: string) => void;
  globalSegment?: 'overview' | 'interne' | 'externe';
  onSelectGlobalSegment?: (segment: 'overview' | 'interne' | 'externe') => void;
  workspaceMode: 'admin' | 'learner';
  onSwitchWorkspace?: () => void;
  pendingNotifCount?: number;
  onOpenNotifications?: () => void;
  onLogout: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  lang: AppLanguage;
  hasDbError?: boolean;
  activeTheme: PlatformThemeId;
  canChangeTheme?: boolean;
  onOpenThemeModal: () => void;
  reducedMotion?: boolean;
}

const NAV_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  global: LayoutGrid,
  alertes: AlertTriangle,
  cours: BookOpen,
  utilisateurs: Users,
  resultats: BarChart3,
  extractions: FileSpreadsheet,
  dashboard: LayoutGrid,
  catalogue: Compass,
  'mes-formations': GraduationCap,
};

export const SidebarNav: React.FC<SidebarNavProps> = ({
  user,
  navItems,
  activeNav,
  onSelectNav,
  globalSegment = 'overview',
  onSelectGlobalSegment,
  workspaceMode,
  onSwitchWorkspace,
  pendingNotifCount = 0,
  onOpenNotifications,
  onLogout,
  mobileOpen,
  onCloseMobile,
  lang,
  hasDbError = false,
  activeTheme,
  canChangeTheme = false,
  onOpenThemeModal,
  reducedMotion = false,
}) => {
  const t = APP_STRINGS[lang];
  const themeMeta = getThemeMeta(activeTheme);
  const initials = getInitials(user.name);
  const canManage =
    user.role === 'admin' || user.role === 'formateur' || user.role === 'manager';
  const managementSpaceLabel =
    user.role === 'formateur'
      ? t.trainerSpace
      : user.role === 'manager'
      ? t.managerSpace
      : t.adminSpace;
  const switchToManagementLabel =
    user.role === 'formateur'
      ? t.switchToTrainer
      : user.role === 'manager'
      ? t.switchToManager
      : t.switchToAdmin;

  const sidebarBody = (
    <div className="h-full flex flex-col bg-white dark:bg-[#132229] border-r border-[#e5ecee] dark:border-[#243b46] px-4 pt-6 pb-4">
      {/* Brand header */}
      <div className="flex items-center justify-between gap-2 px-2 pb-6 shrink-0">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            if (navItems[0]) onSelectNav(navItems[0].id);
            onCloseMobile();
          }}
          className="flex items-end gap-2 min-w-0 focus-visible:outline-none"
        >
          <img
            src="/logo.svg"
            alt="Connecteo"
            className="h-9 w-auto object-contain shrink-0"
            referrerPolicy="no-referrer"
          />
          <span className="text-[11px] font-semibold text-[#808284] tracking-wide pb-1 whitespace-nowrap">
            Learning
          </span>
        </a>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Fermer le menu"
          className="lg:hidden h-8 w-8 rounded-lg border border-[#e5ecee] text-[#46575c] flex items-center justify-center cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation */}
      <div className="flex-1 overflow-y-auto space-y-5">
        <div>
          <p className="px-3 pb-3 text-[10px] font-bold tracking-[1.3px] text-[#91a0a6]">
            {t.workspace}
          </p>
          <nav className="grid gap-1" aria-label="Navigation principale">
            {navItems.map((item) => {
              const isGlobal = item.id === 'global';
              const active = isGlobal
                ? activeNav === 'global' && globalSegment === 'overview'
                : activeNav === item.id;
              const Icon = NAV_ICONS[item.id] || LayoutGrid;
              return (
                <div key={item.id} className="space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectNav(item.id);
                      if (isGlobal) onSelectGlobalSegment?.('overview');
                      onCloseMobile();
                    }}
                    className={`w-full px-3 py-2.5 rounded-[9px] text-[13px] font-semibold flex items-center gap-3 transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#e8f8f6] text-[#087c78]'
                        : activeNav === item.id
                        ? 'bg-[#f4fbfa] text-[#087c78]'
                        : 'text-[#64767e] hover:bg-[#f5f9f9] hover:text-[#172b36]'
                    }`}
                  >
                    <Icon
                      className={`w-[17px] h-[17px] shrink-0 ${
                        activeNav === item.id ? 'text-[#087c78]' : 'text-[#71818a]'
                      }`}
                    />
                    <span className="truncate flex-1 text-left">{item.label}</span>
                    {typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                      <span className="px-1.5 py-0.5 min-w-[20px] rounded-md bg-[#f59e0b] text-white text-[11px] font-bold text-center tabular-nums">
                        {item.badgeCount}
                      </span>
                    )}
                  </button>

                  {isGlobal && workspaceMode === 'admin' && onSelectGlobalSegment && (
                    <div className="pl-5 ml-3 border-l border-[#dce7e9] space-y-1">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectGlobalSegment('interne');
                          onCloseMobile();
                        }}
                        className={`w-full px-2.5 py-2 rounded-[8px] text-[12px] font-semibold flex items-center gap-2.5 transition-colors cursor-pointer whitespace-nowrap ${
                          activeNav === 'global' && globalSegment === 'interne'
                            ? 'bg-[#e8f8f6] text-[#087c78]'
                            : 'text-[#64767e] hover:bg-[#f5f9f9] hover:text-[#172b36]'
                        }`}
                      >
                        <UserCheck
                          className={`w-3.5 h-3.5 shrink-0 ${
                            activeNav === 'global' && globalSegment === 'interne'
                              ? 'text-[#087c78]'
                              : 'text-[#84959c]'
                          }`}
                        />
                        <span className="truncate">Interne</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectGlobalSegment('externe');
                          onCloseMobile();
                        }}
                        className={`w-full px-2.5 py-2 rounded-[8px] text-[12px] font-semibold flex items-center gap-2.5 transition-colors cursor-pointer whitespace-nowrap ${
                          activeNav === 'global' && globalSegment === 'externe'
                            ? 'bg-[#e8f8f6] text-[#087c78]'
                            : 'text-[#64767e] hover:bg-[#f5f9f9] hover:text-[#172b36]'
                        }`}
                      >
                        <Building2
                          className={`w-3.5 h-3.5 shrink-0 ${
                            activeNav === 'global' && globalSegment === 'externe'
                              ? 'text-[#087c78]'
                              : 'text-[#84959c]'
                          }`}
                        />
                        <span className="truncate">Externe</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </nav>
        </div>

        {workspaceMode === 'admin' && onOpenNotifications && (
          <div className="pt-4 border-t border-[#eef3f4]">
            <p className="px-3 pb-2 text-[10px] font-bold tracking-[1.3px] text-[#91a0a6] uppercase">
              {t.validations}
            </p>
            <button
              type="button"
              onClick={() => {
                onOpenNotifications();
                onCloseMobile();
              }}
              className="w-full px-3 py-2.5 rounded-[9px] text-[13px] font-semibold text-[#64767e] hover:bg-[#f5f9f9] hover:text-[#172b36] flex items-center justify-between gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <span className="flex items-center gap-3 min-w-0">
                <Bell className="w-[17px] h-[17px] shrink-0 text-[#71818a]" />
                <span className="truncate">{t.accessRequests}</span>
              </span>
              {pendingNotifCount > 0 && (
                <span className="px-1.5 py-0.5 min-w-[20px] rounded-md bg-[#f18b6a] text-white text-[11px] font-bold text-center tabular-nums">
                  {pendingNotifCount}
                </span>
              )}
            </button>
          </div>
        )}
      </div>

      {/* Bottom theme (Admin uniquement) + status + user card + actions */}
      <div className="mt-auto pt-4 space-y-2.5 shrink-0">
        {canChangeTheme && (
          <button
            type="button"
            onClick={() => {
              onOpenThemeModal();
              onCloseMobile();
            }}
            className="w-full flex items-center justify-between gap-2.5 bg-[#f7fafb] dark:bg-[#0f1d24] hover:bg-[#e8f8f6] dark:hover:bg-[#16333a] border border-[#e5ecee] dark:border-[#243b46] px-3 py-2 rounded-[10px] text-left transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <ThemeAnimatedEmblem
                theme={activeTheme}
                size="sm"
                animated={!reducedMotion}
              />
              <span className="min-w-0">
                <strong className="block text-[11px] font-bold text-[#172b36] dark:text-[#e6f2f4] truncate">
                  {themeMeta.label}
                </strong>
                <small className="block text-[10px] text-[#71818a] dark:text-[#95adb5] truncate">
                  {themeMeta.periodLabel}
                </small>
              </span>
            </span>
            <span className="text-[10px] font-bold text-[#087c78] dark:text-[#4dd0c8] shrink-0">
              Changer
            </span>
          </button>
        )}

        <div className="flex items-center gap-2.5 bg-[#f7fafb] dark:bg-[#0f1d24] border border-[#e5ecee] dark:border-[#243b46] px-3 py-2.5 rounded-[10px]">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              hasDbError ? 'bg-[#e5a13b]' : 'bg-[#29a779]'
            }`}
          />
          <div className="min-w-0">
            <strong className="block text-[11px] font-bold text-[#172b36] dark:text-[#e6f2f4] truncate">
              {hasDbError ? t.supabaseWarning : t.supabaseConnected}
            </strong>
            <small className="block text-[10px] text-[#71818a] dark:text-[#95adb5] truncate">
              {t.liveSync}
            </small>
          </div>
        </div>

        <div className="border-t border-[#e5ecee] pt-3 px-1 flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-full bg-[#d8f1ed] text-[#087c78] text-[11px] font-extrabold flex items-center justify-center shrink-0">
            {initials}
          </div>
          <div className="min-w-0 flex-1">
            <strong className="block text-xs font-bold text-[#172b36] truncate">
              {user.name}
            </strong>
            <small className="block text-[10px] text-[#71818a] truncate">
              {workspaceMode === 'admin' ? managementSpaceLabel : t.learnerSpace}
            </small>
            <span className="block text-[9px] font-semibold text-[#087d7a] mt-0.5 truncate">
              {t.tagline}
            </span>
          </div>
        </div>

        {canManage && onSwitchWorkspace && (
          <button
            type="button"
            onClick={() => {
              onSwitchWorkspace();
              onCloseMobile();
            }}
            className="w-full h-9 px-3 rounded-lg border border-[#dce6e8] bg-[#f7fafb] hover:bg-[#e8f8f6] text-[#087c78] text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {workspaceMode === 'admin' ? t.switchToLearner : switchToManagementLabel}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={onLogout}
          className="w-full h-9 px-3 rounded-lg border border-[#f2d6cb] bg-white hover:bg-[#fff0e8] text-[#bc7545] text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" />
          <span>{t.logout}</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-[248px] shrink-0 sticky top-0 h-screen z-30">
        {sidebarBody}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex bg-[#172b36]/40 backdrop-blur-[2px]">
          <div className="w-[264px] max-w-[85vw] h-full shadow-2xl">{sidebarBody}</div>
          <div className="flex-1" onClick={onCloseMobile} />
        </div>
      )}
    </>
  );
};

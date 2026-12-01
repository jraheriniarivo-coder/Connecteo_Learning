import React from 'react';
import {
  LayoutDashboard,
  BookOpen,
  Users,
  BarChart3,
  Compass,
  GraduationCap,
  Bell,
  ArrowLeftRight,
  LogOut,
  X,
} from 'lucide-react';
import type { UserSession } from '../types';
import type { NavItem } from './TopBar';

interface SidebarNavProps {
  user: UserSession;
  navItems: NavItem[];
  activeNav: string;
  onSelectNav: (id: string) => void;
  workspaceMode: 'admin' | 'learner';
  onSwitchWorkspace?: () => void;
  pendingNotifCount?: number;
  onOpenNotifications?: () => void;
  onLogout: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  global: LayoutDashboard,
  cours: BookOpen,
  utilisateurs: Users,
  resultats: BarChart3,
  dashboard: LayoutDashboard,
  catalogue: Compass,
  'mes-formations': GraduationCap,
};

export const SidebarNav: React.FC<SidebarNavProps> = ({
  user,
  navItems,
  activeNav,
  onSelectNav,
  workspaceMode,
  onSwitchWorkspace,
  pendingNotifCount = 0,
  onOpenNotifications,
  onLogout,
  mobileOpen,
  onCloseMobile,
}) => {
  const sidebarBody = (
    <div className="h-full flex flex-col bg-white border-r border-[#dce7e9]">
      {/* Brand header */}
      <div className="h-16 px-5 border-b border-[#e8eff1] flex items-center justify-between gap-3 shrink-0">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            if (navItems[0]) onSelectNav(navItems[0].id);
            onCloseMobile();
          }}
          className="flex items-center gap-3 min-w-0 focus-visible:outline-none"
        >
          <img
            src="/logo.svg"
            alt="Connecteo"
            className="h-9 w-auto object-contain shrink-0"
            referrerPolicy="no-referrer"
          />
          <div className="min-w-0">
            <p className="text-base font-black tracking-tight text-[#096475] leading-none truncate">
              Connecteo
            </p>
            <p className="text-[11px] font-semibold text-[#6f7d81] mt-1 truncate">
              {workspaceMode === 'admin' ? 'Administration LMS' : 'Espace Apprenant'}
            </p>
          </div>
        </a>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Fermer le menu"
          className="lg:hidden h-8 w-8 rounded-lg border border-[#dce7e9] text-[#46575c] flex items-center justify-center cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation section */}
      <div className="flex-1 overflow-y-auto px-3.5 py-5 space-y-6">
        <nav className="space-y-1" aria-label="Navigation principale">
          <p className="px-3 pb-2 text-[11px] font-bold text-[#748186] tracking-wide">
            Navigation
          </p>
          {navItems.map((item) => {
            const active = activeNav === item.id;
            const Icon = NAV_ICONS[item.id] || LayoutDashboard;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectNav(item.id);
                  onCloseMobile();
                }}
                className={`w-full h-10 px-3 rounded-lg text-sm font-bold flex items-center gap-3 transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#096475] text-white'
                    : 'text-[#3f5156] hover:bg-[#edf7f6] hover:text-[#096475]'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? 'text-[#7cebe5]' : 'text-[#66757a]'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {workspaceMode === 'admin' && onOpenNotifications && (
          <div className="space-y-1 pt-4 border-t border-[#edf3f4]">
            <p className="px-3 pb-2 text-[11px] font-bold text-[#748186] tracking-wide">
              Validations
            </p>
            <button
              type="button"
              onClick={() => {
                onOpenNotifications();
                onCloseMobile();
              }}
              className="w-full h-10 px-3 rounded-lg text-sm font-bold text-[#3f5156] hover:bg-[#edf7f6] hover:text-[#096475] flex items-center justify-between gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <span className="flex items-center gap-3 min-w-0">
                <Bell className="w-4 h-4 shrink-0 text-[#66757a]" />
                <span className="truncate">Demandes d&apos;accès</span>
              </span>
              {pendingNotifCount > 0 && (
                <span className="px-1.5 py-0.5 min-w-[20px] rounded-md bg-[#c0392b] text-white text-[11px] font-bold text-center tabular-nums">
                  {pendingNotifCount}
                </span>
              )}
            </button>
          </div>
        )}
      </div>

      {/* Bottom workspace switcher & profile */}
      <div className="p-3.5 border-t border-[#e8eff1] bg-[#fafcfd] space-y-2.5 shrink-0">
        <div className="px-2.5 py-2 rounded-lg bg-white border border-[#e4ecee] flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-lg bg-[#e4f5f4] text-[#096475] text-xs font-black flex items-center justify-center shrink-0">
            {user.name.charAt(0).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-[#243238] truncate">{user.name}</p>
            <p className="text-[11px] text-[#6f7d81] truncate">@{user.username}</p>
          </div>
        </div>

        {user.role === 'admin' && onSwitchWorkspace && (
          <button
            type="button"
            onClick={() => {
              onSwitchWorkspace();
              onCloseMobile();
            }}
            className="w-full h-9 px-3 rounded-lg border border-[#d6ecea] bg-[#edf7f6] hover:bg-[#dff2f0] text-[#096475] text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {workspaceMode === 'admin' ? 'Vue Apprenant' : 'Vue Administration'}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={onLogout}
          className="w-full h-9 px-3 rounded-lg border border-[#f2d0cd] bg-white hover:bg-[#fdf2f2] text-[#c0392b] text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" />
          <span>Déconnexion</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop fixed sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen z-30">
        {sidebarBody}
      </aside>

      {/* Mobile slide-over sidebar */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex bg-[#0d272c]/40 backdrop-blur-[2px]">
          <div className="w-72 max-w-[85vw] h-full shadow-2xl">{sidebarBody}</div>
          <div className="flex-1" onClick={onCloseMobile} />
        </div>
      )}
    </>
  );
};

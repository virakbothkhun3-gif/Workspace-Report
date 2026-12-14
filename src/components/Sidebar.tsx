import { useState } from 'react';
import {
  BarChart3,
  Building2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FileText,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Radio,
  X,
} from 'lucide-react';
import type { AuthUser } from '../../shared/authCrypto';
import { NavSection } from '../types/pos';

const WEBAPP_LOGO_URL = '/assets/aistudio/Logo_eb34ec6f.jpg';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  counts: {
    uatPending: number;
    liveTotal: number;
    vendorsTotal: number;
  };
  currentUser: AuthUser;
  onSignOut: () => void;
}

export function Sidebar({
  activeSection,
  onSelectSection,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  counts,
  currentUser,
  onSignOut,
}: SidebarProps) {
  const initials = currentUser.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || 'OP';
  const [logoFailed, setLogoFailed] = useState(false);
  const navItems: Array<{
    id: NavSection;
    label: string;
    sheetHint: string;
    icon: typeof LayoutDashboard;
    count?: number;
  }> = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      sheetHint: 'DB & Overview_Calc',
      icon: LayoutDashboard,
    },
    {
      id: 'uat',
      label: 'UAT',
      sheetHint: 'POS UAT',
      icon: ClipboardCheck,
      count: counts.uatPending,
    },
    {
      id: 'live',
      label: 'Live Terminals',
      sheetHint: 'Integration',
      icon: Radio,
      count: counts.liveTotal,
    },
    {
      id: 'monthly',
      label: 'Monthly Report',
      sheetHint: 'Monthly POS Summary',
      icon: BarChart3,
    },
    {
      id: 'terminalReport',
      label: 'Terminal Report',
      sheetHint: 'Fleet & Model Summary',
      icon: FileText,
    },
    {
      id: 'vendors',
      label: 'Vendor Matrix',
      sheetHint: 'Vendor Information',
      icon: Building2,
      count: counts.vendorsTotal,
    },
    {
      id: 'lists',
      label: 'Master Lists',
      sheetHint: 'List',
      icon: ListChecks,
    },
  ];

  const renderContent = (isMobile: boolean) => (
    <div className="flex h-full flex-col shell-navy-mesh text-white border-r border-white/15 select-none">
      {/* Brand header */}
      <div
        className={`flex items-center h-16 px-4 border-b border-white/15 ${
          collapsed && !isMobile ? 'justify-center' : 'justify-between'
        }`}
      >
        {(!collapsed || isMobile) && (
          <div className="flex items-center gap-2.5 min-w-0">
            {logoFailed ? (
              <div className="h-8 w-8 rounded-lg bg-white text-[#111111] flex items-center justify-center font-bold text-xs tracking-tight shrink-0">
                OW
              </div>
            ) : (
              <img
                src={WEBAPP_LOGO_URL}
                alt="Operation Workspace logo"
                referrerPolicy="no-referrer"
                onError={() => setLogoFailed(true)}
                className="h-8 w-8 rounded-lg object-cover border border-white/15 shrink-0 bg-[#0b0d10]"
              />
            )}
            <span className="text-sm font-semibold tracking-[-0.02em] whitespace-nowrap uiverse-btn-shine">
              Operation Workspace
            </span>
          </div>
        )}
        {collapsed && !isMobile &&
          (logoFailed ? (
            <div className="h-8 w-8 rounded-lg bg-white text-[#111111] flex items-center justify-center font-bold text-xs tracking-tight shrink-0">
              OW
            </div>
          ) : (
            <img
              src={WEBAPP_LOGO_URL}
              alt="Operation Workspace logo"
              referrerPolicy="no-referrer"
              onError={() => setLogoFailed(true)}
              className="h-8 w-8 rounded-lg object-cover border border-white/15 shrink-0 bg-[#0b0d10]"
            />
          ))}
        {isMobile ? (
          <button
            type="button"
            onClick={onCloseMobile}
            className="p-1.5 rounded-full text-white/70 hover:text-white hover:bg-white/15 transition-colors"
            aria-label="Close navigation menu"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onToggleCollapse}
            className={`p-1.5 rounded-full text-white/70 hover:text-white hover:bg-white/15 transition-colors ${
              collapsed ? 'hidden' : ''
            }`}
            aria-label="Collapse sidebar"
            title="Collapse sidebar"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Navigation items */}
      <nav className="flex-1 px-3 py-5 space-y-1.5 overflow-y-auto" aria-label="Primary navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectSection(item.id);
                if (isMobile) onCloseMobile();
              }}
              title={collapsed && !isMobile ? `${item.label} (${item.sheetHint})` : undefined}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-full text-sm font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-white text-[#10243a] shadow-sm'
                  : 'text-white/85 hover:bg-white/15 hover:text-white'
              } ${collapsed && !isMobile ? 'justify-center px-2' : 'justify-between'}`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive ? 'text-[#10243a]' : 'text-white/70'
                  }`}
                />
                {(!collapsed || isMobile) && (
                  <span className="whitespace-nowrap">{item.label}</span>
                )}
              </span>
              {(!collapsed || isMobile) && item.count !== undefined && (
                <span
                  className={`text-xs tabular-nums font-medium ${
                    isActive ? 'text-[#2d5c86]' : 'text-white/65'
                  }`}
                >
                  {item.count.toLocaleString()}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Expand button when collapsed on desktop */}
      {collapsed && !isMobile && (
        <div className="p-3 border-t border-white/15 flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={onSignOut}
            className="p-2 rounded-full text-white/75 hover:text-white hover:bg-white/15 transition-colors"
            aria-label={`Sign out (@${currentUser.username})`}
            title={`Sign out (${currentUser.name})`}
          >
            <LogOut className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onToggleCollapse}
            className="p-2 rounded-full text-white/70 hover:text-white hover:bg-white/15 transition-colors"
            aria-label="Expand sidebar"
            title="Expand sidebar"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}

      {(!collapsed || isMobile) && (
        <div className="border-t border-white/15">
          <div className="px-3.5 py-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-8 w-8 rounded-full bg-white/15 border border-white/20 text-white text-xs font-semibold flex items-center justify-center shrink-0">
                {initials}
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white truncate">
                  {currentUser.name}
                </div>
                <div className="text-[11px] text-white/70 truncate">
                  @{currentUser.username}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              title="Sign Out"
              aria-label="Sign Out"
              className="p-2 rounded-full text-white/80 hover:text-white hover:bg-white/15 transition-colors shrink-0"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
          <div className="px-4 py-2.5 border-t border-white/10 text-xs text-white/75 flex items-center justify-between">
            <span>POS Operations</span>
            <span className="bronze-gradient-text font-bold tracking-tight">Ops</span>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop collapsible sidebar */}
      <aside
        className={`hidden lg:block shrink-0 transition-[width] duration-200 ease-out bg-[#10243a] ${
          collapsed ? 'w-[72px]' : 'w-[276px]'
        }`}
      >
        <div className="sticky top-0 h-screen">{renderContent(false)}</div>
      </aside>

      {/* Mobile / tablet slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-50 w-[272px] max-w-[82vw] h-full shadow-2xl">
            {renderContent(true)}
          </div>
        </div>
      )}
    </>
  );
}

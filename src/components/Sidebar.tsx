import { useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  History,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Radio,
  Shield,
  UserCheck,
  Wrench,
  X,
} from 'lucide-react';
import type { AuthUser } from '../../shared/authCrypto';
import { NavSection } from '../types/pos';
import { BrandLogo } from './BrandLogo';

interface NavMenuItem {
  id: NavSection;
  label: string;
  sheetHint: string;
  icon: typeof LayoutDashboard;
  count?: number;
  badgeTone?: 'azure' | 'red' | 'amber';
  statusDot?: string;
}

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
    pinLogsTotal?: number;
    onSiteActionsTotal?: number;
    installerHold?: number;
    installerDuplicates?: number;
    zoneSchedulesUpcoming?: number;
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
  const initials =
    currentUser.name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('') || 'OP';
  const [isHovered, setIsHovered] = useState(false);

  const menuItems: NavMenuItem[] = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      sheetHint: 'DB & Monthly POS Summary',
      icon: LayoutDashboard,
    },
    {
      id: 'uat',
      label: 'UAT Pipeline',
      sheetHint: 'POS UAT',
      icon: ClipboardCheck,
      count: counts.uatPending > 0 ? counts.uatPending : undefined,
      badgeTone: 'azure',
    },
    {
      id: 'live',
      label: 'Live Terminals',
      sheetHint: 'Integration',
      icon: Radio,
      count: counts.liveTotal > 0 ? counts.liveTotal : undefined,
      badgeTone: 'azure',
    },
    {
      id: 'monthlyInstaller',
      label: 'Installation Log',
      sheetHint: 'Monthly by Installer',
      icon: UserCheck,
      count:
        counts.installerHold && counts.installerHold > 0
          ? counts.installerHold
          : undefined,
      badgeTone: 'amber',
    },
    {
      id: 'zoneSchedule',
      label: 'Project Schedule',
      sheetHint: 'Project & Staff Schedule',
      icon: CalendarClock,
      count:
        counts.zoneSchedulesUpcoming && counts.zoneSchedulesUpcoming > 0
          ? counts.zoneSchedulesUpcoming
          : undefined,
      badgeTone: 'azure',
    },
    ...(currentUser.role === 'admin' || currentUser.role === 'operator'
      ? [
          {
            id: 'duplicateAlerts' as NavSection,
            label: 'Duplicate Alerts',
            sheetHint: 'MID, Serial & TID/MID Check',
            icon: AlertTriangle,
            count:
              counts.installerDuplicates && counts.installerDuplicates > 0
                ? counts.installerDuplicates
                : undefined,
            badgeTone: 'red' as const,
          },
        ]
      : []),
    {
      id: 'monthlyPin',
      label: 'Merchant PIN',
      sheetHint: 'Monthly PIN Requests',
      icon: KeyRound,
      count:
        counts.pinLogsTotal && counts.pinLogsTotal > 0
          ? counts.pinLogsTotal
          : undefined,
      badgeTone: 'azure',
    },
    {
      id: 'onSiteAction',
      label: 'On-Site Action',
      sheetHint: 'Field Support Requests',
      icon: Wrench,
      count:
        counts.onSiteActionsTotal && counts.onSiteActionsTotal > 0
          ? counts.onSiteActionsTotal
          : undefined,
      badgeTone: 'azure',
    },
  ];

  const workspaceItems: NavMenuItem[] = [
    {
      id: 'vendors',
      label: 'Vendor Matrix',
      sheetHint: 'Vendor Information',
      icon: Building2,
      count: counts.vendorsTotal,
      statusDot: '#22A06B',
    },
    {
      id: 'lists',
      label: 'Master Lists',
      sheetHint: 'List',
      icon: ListChecks,
      statusDot: '#2589FF',
    },
    ...(currentUser.role === 'admin'
      ? [
          {
            id: 'users' as NavSection,
            label: 'User Access',
            sheetHint: 'Roles & Permissions',
            icon: Shield,
            statusDot: '#22A06B',
          },
          {
            id: 'activityLog' as NavSection,
            label: 'Activity Log',
            sheetHint: 'Audit Trail',
            icon: History,
            statusDot: '#F59E0B',
          },
        ]
      : []),
  ];

  const allFlatItems = [...menuItems, ...workspaceItems];

  const getBadgeClass = (tone: NavMenuItem['badgeTone'], isActive: boolean) => {
    if (tone === 'red') {
      return isActive
        ? 'bg-[#D94A4A] text-white'
        : 'bg-[#D94A4A] text-white shadow-[0_2px_8px_rgba(217,74,74,0.42)]';
    }
    if (tone === 'amber') {
      return isActive
        ? 'bg-amber-500 text-white'
        : 'bg-amber-500 text-white shadow-[0_2px_8px_rgba(245,158,11,0.4)]';
    }
    return isActive
      ? 'bg-[#0D1137] text-white'
      : 'bg-[#2589FF] text-white shadow-[0_2px_8px_rgba(37,137,255,0.4)]';
  };

  const renderContent = (isMobile: boolean) => {
    const isPeeking = collapsed && isHovered && !isMobile;
    const isCollapsedDesktop = collapsed && !isHovered && !isMobile;

    return (
      <div
        className={`flex h-full flex-col bg-[#0D1137] text-white select-none overflow-hidden transition-shadow duration-200 ${
          isMobile
            ? 'rounded-r-[24px] shadow-[12px_0_40px_rgba(13,17,55,0.42)]'
            : isPeeking
              ? 'rounded-[24px] border border-white/10 shadow-[0_24px_60px_-14px_rgba(13,17,55,0.58)]'
              : 'rounded-[24px] border border-white/[0.06] shadow-[0_20px_50px_-24px_rgba(13,17,55,0.45)]'
        }`}
      >
        {/* Brand header */}
        <div
          className={`flex items-center h-[68px] px-4 border-b border-white/[0.08] ${
            isCollapsedDesktop ? 'justify-center' : 'justify-between'
          }`}
        >
          {!isCollapsedDesktop && (
            <div className="flex items-center gap-3 min-w-0">
              <BrandLogo size="md" />
              <div className="min-w-0 leading-tight">
                <div className="text-[14.5px] font-bold text-white tracking-[-0.02em] whitespace-nowrap truncate">
                  Operation
                </div>
                <div className="text-[10.5px] font-medium text-[#8E95A5] whitespace-nowrap truncate">
                  Workspace · v{__APP_VERSION__}
                </div>
              </div>
            </div>
          )}

          {isCollapsedDesktop && <BrandLogo size="md" />}

          {isMobile ? (
            <button
              type="button"
              onClick={onCloseMobile}
              className="p-1.5 rounded-full text-[#8E95A5] hover:text-white hover:bg-white/10 transition-colors"
              aria-label="Close navigation menu"
            >
              <X className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (!collapsed) setIsHovered(false);
                onToggleCollapse();
              }}
              className={`p-1.5 rounded-full text-[#8E95A5] hover:text-white hover:bg-white/10 transition-colors shrink-0 ${
                isCollapsedDesktop ? 'hidden' : ''
              }`}
              aria-label={isPeeking ? 'Keep sidebar open' : 'Collapse sidebar'}
              title={isPeeking ? 'Keep sidebar open' : 'Collapse sidebar'}
            >
              {isPeeking ? (
                <ChevronRight className="h-4 w-4" />
              ) : (
                <ChevronLeft className="h-4 w-4" />
              )}
            </button>
          )}
        </div>

        {/* Navigation items */}
        <nav
          className="sidebar-flat-icons flex-1 px-3 py-4 overflow-y-auto"
          aria-label="Primary navigation"
        >
          {isCollapsedDesktop ? (
            <div className="space-y-1.5">
              {allFlatItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectSection(item.id)}
                    title={`${item.label} (${item.sheetHint})`}
                    className={`relative w-full flex items-center justify-center p-2.5 rounded-full text-sm font-medium transition-colors ${
                      isActive
                        ? 'bg-white text-[#0D1137] shadow-[0_6px_16px_rgba(0,0,0,0.22)]'
                        : 'text-[#A9B1C6] hover:bg-white/[0.08] hover:text-white'
                    }`}
                  >
                    <Icon
                      className={`h-[18px] w-[18px] shrink-0 ${
                        isActive ? 'text-[#0D1137]' : 'text-[#A9B1C6]'
                      }`}
                    />
                    {item.count !== undefined && item.badgeTone && (
                      <span
                        className={`absolute -top-0.5 right-1 min-w-[16px] h-4 px-1 rounded-full text-[9px] font-bold tabular-nums flex items-center justify-center ${getBadgeClass(
                          item.badgeTone,
                          isActive
                        )}`}
                      >
                        {item.count > 99 ? '99+' : item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="space-y-6">
              {/* MENU Section */}
              <div>
                <div className="px-3 mb-2 text-[10px] font-bold uppercase tracking-[0.12em] text-[#6E7692]">
                  Menu
                </div>
                <div className="space-y-1">
                  {menuItems.map((item) => {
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
                        title={`${item.label} (${item.sheetHint})`}
                        className={`w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-full text-[13px] transition-all whitespace-nowrap ${
                          isActive
                            ? 'bg-white text-[#0D1137] font-semibold shadow-[0_8px_20px_-6px_rgba(0,0,0,0.35)]'
                            : 'text-[#B5BDD0] font-medium hover:bg-white/[0.08] hover:text-white'
                        }`}
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <Icon
                            className={`h-[17px] w-[17px] shrink-0 ${
                              isActive ? 'text-[#0D1137]' : 'text-[#8E95A5]'
                            }`}
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.count !== undefined && (
                          <span
                            className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[10.5px] font-bold tabular-nums shrink-0 ${getBadgeClass(
                              item.badgeTone || 'azure',
                              isActive
                            )}`}
                          >
                            {item.count > 999 ? '999+' : item.count.toLocaleString()}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* WORKSPACE Section with colored status dots */}
              <div>
                <div className="px-3 mb-2 text-[10px] font-bold uppercase tracking-[0.12em] text-[#6E7692]">
                  Workspace
                </div>
                <div className="space-y-1">
                  {workspaceItems.map((item) => {
                    const isActive = activeSection === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          onSelectSection(item.id);
                          if (isMobile) onCloseMobile();
                        }}
                        title={`${item.label} (${item.sheetHint})`}
                        className={`w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-full text-[13px] transition-all whitespace-nowrap ${
                          isActive
                            ? 'bg-white text-[#0D1137] font-semibold shadow-[0_8px_20px_-6px_rgba(0,0,0,0.35)]'
                            : 'text-[#B5BDD0] font-medium hover:bg-white/[0.08] hover:text-white'
                        }`}
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <span
                            aria-hidden="true"
                            className="h-2.5 w-2.5 rounded-full shrink-0 ring-2 ring-white/10"
                            style={{ backgroundColor: item.statusDot || '#2589FF' }}
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.count !== undefined && (
                          <span
                            className={`text-[11px] tabular-nums font-semibold shrink-0 ${
                              isActive ? 'text-[#0D1137]/75' : 'text-[#8E95A5]'
                            }`}
                          >
                            {item.count.toLocaleString()}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </nav>

        {/* Expand button when collapsed on desktop */}
        {isCollapsedDesktop && (
          <div className="p-3 border-t border-white/[0.08] flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={onSignOut}
              className="p-2 rounded-full text-[#8E95A5] hover:text-white hover:bg-white/10 transition-colors"
              aria-label={`Sign out (${currentUser.name})`}
              title={`Sign out (${currentUser.name})`}
            >
              <LogOut className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onToggleCollapse}
              className="p-2 rounded-full text-[#8E95A5] hover:text-white hover:bg-white/10 transition-colors"
              aria-label="Expand sidebar"
              title="Expand sidebar"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* User profile footer */}
        {!isCollapsedDesktop && (
          <div className="m-3 mt-0 p-3 rounded-[18px] bg-white/[0.06] border border-white/[0.07]">
            <div className="flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-9 w-9 rounded-full bg-[#2589FF] text-white text-xs font-bold flex items-center justify-center shrink-0 shadow-[0_4px_12px_rgba(37,137,255,0.4)]">
                  {initials}
                </div>
                <div className="min-w-0">
                  <div className="text-[12.5px] font-semibold text-white truncate">
                    {currentUser.name}
                  </div>
                  <div className="text-[10.5px] font-medium text-[#8E95A5] capitalize truncate">
                    {currentUser.role}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onSignOut}
                title="Sign Out"
                aria-label="Sign Out"
                className="p-2 rounded-full text-[#8E95A5] hover:text-white hover:bg-[#D94A4A]/25 transition-colors shrink-0"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {/* Desktop fixed rounded deep midnight navy sidebar */}
      <aside
        onMouseEnter={() => {
          if (collapsed) setIsHovered(true);
        }}
        onMouseLeave={() => setIsHovered(false)}
        className={`relative hidden lg:block shrink-0 transition-[width] duration-200 ease-out ${
          collapsed && isHovered ? 'z-30' : 'z-10'
        } ${collapsed ? 'w-[84px]' : 'w-[264px]'}`}
      >
        <div
          className={`sticky top-0 h-screen p-3 pr-0 transition-[width] duration-200 ease-out ${
            collapsed && isHovered ? 'w-[264px]' : 'w-full'
          }`}
        >
          {renderContent(false)}
        </div>
      </aside>

      {/* Mobile / tablet slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#0D1137]/55 backdrop-blur-sm"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-50 w-[264px] max-w-[84vw] h-[var(--app-height,100dvh)] pt-[var(--tg-safe-top)] pb-[var(--tg-safe-bottom)] shadow-2xl">
            {renderContent(true)}
          </div>
        </div>
      )}
    </>
  );
}

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  CalendarClock,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FileBarChart2,
  History,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Moon,
  Radio,
  Shield,
  Sun,
  UserCheck,
  Wrench,
  X,
} from 'lucide-react';
import type { AuthUser } from '../../shared/authCrypto';
import { NavSection } from '../types/pos';
import { BrandLogo } from './BrandLogo';

type AccordionGroupId = 'operations' | 'monthlyReport' | 'report' | 'fleetSetup';

interface NavSubItem {
  id: NavSection;
  label: string;
  sheetHint: string;
  icon: typeof LayoutDashboard;
  count?: number;
  isNotification?: boolean;
  notificationTone?: 'amber' | 'red';
  notificationLabel?: string;
}

interface NavGroup {
  id: AccordionGroupId;
  label: string;
  icon: typeof LayoutDashboard;
  items: NavSubItem[];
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
  isDark: boolean;
  onToggleTheme: () => void;
}

function getGroupForSection(section: NavSection): AccordionGroupId {
  if (section === 'monthlyPin' || section === 'onSiteAction') {
    return 'report';
  }
  if (
    section === 'monthlyInstaller' ||
    section === 'zoneSchedule' ||
    section === 'duplicateAlerts'
  ) {
    return 'monthlyReport';
  }
  if (
    section === 'vendors' ||
    section === 'lists' ||
    section === 'users' ||
    section === 'activityLog'
  ) {
    return 'fleetSetup';
  }
  return 'operations';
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
  isDark,
  onToggleTheme,
}: SidebarProps) {
  const initials =
    currentUser.name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('') || 'OP';
  const [isHovered, setIsHovered] = useState(false);

  const [openGroups, setOpenGroups] = useState<Record<AccordionGroupId, boolean>>({
    operations: true,
    monthlyReport: true,
    report: true,
    fleetSetup: false,
  });

  // Automatically ensure the active section's accordion group opens in place on external navigation
  useEffect(() => {
    const targetGroup = getGroupForSection(activeSection);
    setOpenGroups((prev) => (prev[targetGroup] ? prev : { ...prev, [targetGroup]: true }));
  }, [activeSection]);

  const toggleGroup = (groupId: AccordionGroupId) => {
    setOpenGroups((prev) => ({
      ...prev,
      [groupId]: !prev[groupId],
    }));
  };

  const navGroups: NavGroup[] = [
    {
      id: 'operations',
      label: 'Operations',
      icon: LayoutDashboard,
      items: [
        {
          id: 'dashboard',
          label: 'Dashboard & Monthly',
          sheetHint: 'DB & Monthly POS Summary',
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
          label: 'Integrations Live',
          sheetHint: 'Integration',
          icon: Radio,
          count: counts.liveTotal,
        },
      ],
    },
    {
      id: 'monthlyReport',
      label: 'POS installation',
      icon: BarChart3,
      items: [
        {
          id: 'monthlyInstaller',
          label: 'Installation Log',
          sheetHint: 'Monthly by Installer',
          icon: UserCheck,
          count:
            counts.installerHold && counts.installerHold > 0
              ? counts.installerHold
              : undefined,
          isNotification: true,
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
                isNotification: true,
                notificationTone: 'red' as const,
                notificationLabel: 'Duplicate & Mismatch Alert',
              },
            ]
          : []),
      ],
    },
    {
      id: 'report',
      label: 'Report',
      icon: FileBarChart2,
      items: [
        {
          id: 'monthlyPin',
          label: 'Merchant change PIN',
          sheetHint: 'Monthly PIN Requests',
          icon: KeyRound,
          count:
            counts.pinLogsTotal && counts.pinLogsTotal > 0
              ? counts.pinLogsTotal
              : undefined,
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
        },
      ],
    },
    {
      id: 'fleetSetup',
      label: 'Administration',
      icon: Building2,
      items: [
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
        ...(currentUser.role === 'admin'
          ? [
              {
                id: 'users' as NavSection,
                label: 'User Access',
                sheetHint: 'Roles & Permissions',
                icon: Shield,
              },
              {
                id: 'activityLog' as NavSection,
                label: 'Activity Log',
                sheetHint: 'Audit Trail',
                icon: History,
              },
            ]
          : []),
      ],
    },
  ];

  const allFlatItems = navGroups.flatMap((g) => g.items);

  const renderContent = (isMobile: boolean) => {
    const isPeeking = collapsed && isHovered && !isMobile;
    const isCollapsedDesktop = collapsed && !isHovered && !isMobile;

    return (
      <div
        className={`flex h-full flex-col text-[#002430] dark:text-[#e6f1fa] select-none overflow-hidden transition-shadow duration-200 ${
          isMobile
            ? 'bg-gradient-to-b from-[#f0f7fb]/95 to-[#d7e9f4]/95 dark:from-[#0c2136]/96 dark:to-[#081727]/96 backdrop-blur-3xl shadow-[8px_0_32px_rgba(0,93,123,0.16)] dark:shadow-[8px_0_36px_rgba(0,6,14,0.65)]'
            : isPeeking
              ? 'glass-dark-shell rounded-[22px] shadow-[0_22px_54px_-12px_rgba(0,56,75,0.32)] dark:shadow-[0_24px_60px_-12px_rgba(0,6,14,0.78)] ring-1 ring-[#00A3C7]/25 dark:ring-[#68C1D5]/22'
              : 'glass-dark-shell rounded-[22px]'
        }`}
      >
        {/* Brand header */}
        <div
          className={`flex items-center h-14 px-3.5 border-b border-[#d9eaef] dark:border-white/[0.08] ${
            isCollapsedDesktop ? 'justify-center' : 'justify-between'
          }`}
        >
          {!isCollapsedDesktop && (
            <div className="flex items-center gap-2.5 min-w-0">
              <BrandLogo size="md" />
              <div className="min-w-0 leading-tight">
                <div className="text-sm font-semibold text-[#005D7B] dark:text-[#e6f4f8] tracking-[-0.02em] whitespace-nowrap truncate">
                  Operation Workspace
                </div>
                <div
                  className="text-[10px] font-medium tabular-nums text-[#385360] dark:text-[#8fbccf]"
                  title={
                    __APP_UPDATED_AT__
                      ? `Version ${__APP_VERSION__} · Updated ${new Date(__APP_UPDATED_AT__).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`
                      : `Version ${__APP_VERSION__}`
                  }
                >
                  v{__APP_VERSION__}
                </div>
              </div>
            </div>
          )}

          {isCollapsedDesktop && <BrandLogo size="md" />}

          {isMobile ? (
            <button
              type="button"
              onClick={onCloseMobile}
              className="p-1.5 rounded-xl text-[#004c66] hover:text-[#002430] hover:bg-white/60 dark:text-[#8db2cf] dark:hover:text-white dark:hover:bg-white/10 transition-colors"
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
              className={`p-1.5 rounded-xl text-[#004c66] hover:text-[#002430] hover:bg-[#e8f5f8] dark:text-[#8db2cf] dark:hover:text-white dark:hover:bg-white/10 transition-colors shrink-0 ${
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
        <nav className="sidebar-flat-icons flex-1 px-2.5 py-3 overflow-y-auto" aria-label="Primary navigation">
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
                    aria-label={item.label}
                    className={`sidebar-item-pop group relative w-full flex items-center justify-center px-2 py-2.5 rounded-xl text-sm font-medium transition-all duration-150 ${
                      isActive
                        ? 'bg-[#005D7B] text-white shadow-[0_8px_18px_rgba(0,93,123,0.28),inset_0_1px_0_rgba(255,255,255,0.22)]'
                        : 'text-[#004c66] hover:bg-[#e6f4f7] hover:text-[#002430] hover:scale-105 dark:text-[#9ec2dd] dark:hover:bg-white/[0.08] dark:hover:text-white'
                    }`}
                  >
                    <Icon
                      className={`h-[18px] w-[18px] shrink-0 transition-transform duration-150 group-hover:scale-110 ${
                        isActive ? 'text-white' : 'text-[#007e9e] dark:text-[#68C1D5]'
                      }`}
                    />
                    {item.isNotification && item.count !== undefined && (
                      <span
                        className={`absolute top-1 right-2 min-w-[16px] h-4 px-1 rounded-full text-white text-[9px] font-bold tabular-nums flex items-center justify-center ${
                          item.notificationTone === 'red'
                            ? 'bg-red-500 shadow-[0_2px_6px_rgba(239,68,68,0.5)]'
                            : 'bg-amber-500 shadow-[0_2px_6px_rgba(245,158,11,0.5)]'
                        }`}
                      >
                        {item.count > 99 ? '99+' : item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="space-y-2">
              {navGroups.map((group) => {
                const GroupIcon = group.icon;
                const isOpen = isPeeking || openGroups[group.id];
                const hasActiveChild = group.items.some((item) => item.id === activeSection);

                return (
                  <div
                    key={group.id}
                    className="rounded-2xl bg-[#f4fafc] dark:bg-white/[0.045] overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => toggleGroup(group.id)}
                      aria-expanded={isOpen}
                      className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors whitespace-nowrap ${
                        hasActiveChild || isOpen
                          ? 'text-[#005D7B] dark:text-[#e6f4f8]'
                          : 'text-[#385360] hover:text-[#005D7B] dark:text-[#a8d2e2] dark:hover:text-[#e6f4f8]'
                      } hover:bg-[#e8f5f8] dark:hover:bg-white/[0.06]`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <GroupIcon className="h-4 w-4 shrink-0 text-[#007e9e] dark:text-[#68C1D5]" />
                        <span className="text-xs font-semibold uppercase tracking-[0.06em] whitespace-nowrap">
                          {group.label}
                        </span>
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        {!isOpen && hasActiveChild && (
                          <span
                            className="h-1.5 w-1.5 rounded-full bg-[#00A3C7] dark:bg-[#68C1D5]"
                            aria-hidden="true"
                          />
                        )}
                        <ChevronDown
                          className={`h-4 w-4 text-[#385360] dark:text-[#a8d2e2] transition-transform duration-200 ${
                            isOpen ? 'rotate-180' : ''
                          }`}
                        />
                      </span>
                    </button>

                    <div
                      className={`grid transition-[grid-template-rows] duration-200 ease-out ${
                        isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
                      }`}
                    >
                      <div className="overflow-hidden">
                        <div className="px-2 pb-2 pt-1 space-y-1">
                          {group.items.map((item) => {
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
                                className={`sidebar-item-pop group relative w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-[13px] font-medium text-left transition-all duration-200 ease-out origin-left ${
                                  isActive
                                    ? 'bg-[#005D7B] text-white shadow-[0_6px_16px_-6px_rgba(0,93,123,0.45)] hover:scale-[1.02]'
                                    : 'text-[#204554] hover:bg-white hover:text-[#005D7B] hover:scale-[1.03] hover:shadow-[0_6px_16px_-8px_rgba(0,93,123,0.3)] dark:text-[#b4d6e2] dark:hover:bg-white/[0.11] dark:hover:text-white dark:hover:shadow-[0_8px_18px_-8px_rgba(0,0,0,0.45)]'
                                }`}
                              >
                                <span className="flex items-center gap-2.5 min-w-0 flex-1">
                                  <Icon
                                    className={`h-4 w-4 shrink-0 transition-transform duration-200 ease-out group-hover:scale-110 ${
                                      isActive ? 'text-white' : 'text-[#007e9e] dark:text-[#68C1D5]'
                                    }`}
                                  />
                                  <span className="min-w-0 flex-1">
                                    <span className="block whitespace-nowrap truncate transition-all duration-200 ease-out group-hover:font-semibold group-hover:translate-x-0.5">
                                      {item.label}
                                    </span>
                                    <span
                                      className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out grid-rows-[0fr] opacity-0 group-hover:grid-rows-[1fr] group-hover:opacity-100 group-focus-visible:grid-rows-[1fr] group-focus-visible:opacity-100 ${
                                        isActive
                                          ? 'text-[#cdecf5]'
                                          : 'text-[#3d6c7d] dark:text-[#8ec4d6]'
                                      }`}
                                    >
                                      <span className="overflow-hidden text-[10px] font-medium leading-snug whitespace-nowrap truncate pt-0.5">
                                        {item.isNotification && item.count !== undefined
                                          ? `${item.count.toLocaleString()} ${item.notificationLabel || 'HOLD'}`
                                          : item.sheetHint}
                                      </span>
                                    </span>
                                  </span>
                                </span>
                                {item.count !== undefined &&
                                  (item.isNotification ? (
                                    <span
                                      className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold tabular-nums text-white transition-transform duration-150 group-hover:scale-105 ${
                                        item.notificationTone === 'red'
                                          ? 'bg-red-600 shadow-[0_2px_8px_rgba(220,38,38,0.4)]'
                                          : 'bg-orange-500 shadow-[0_2px_8px_rgba(249,115,22,0.4)]'
                                      }`}
                                    >
                                      {item.count.toLocaleString()}
                                    </span>
                                  ) : (
                                    <span
                                      className={`text-xs tabular-nums font-medium transition-transform duration-150 group-hover:scale-105 ${
                                        isActive ? 'text-white/90' : 'text-[#356373] dark:text-[#a2c7dc]'
                                      }`}
                                    >
                                      {item.count.toLocaleString()}
                                    </span>
                                  ))}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </nav>

        {/* Expand button when collapsed on desktop */}
        {isCollapsedDesktop && (
          <div className="p-3 border-t border-[#d9eaef] dark:border-white/[0.08] flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={onToggleTheme}
              className="p-2 rounded-xl text-[#385360] hover:text-[#005D7B] hover:bg-[#e8f5f8] dark:text-[#9ec7d4] dark:hover:text-[#68C1D5] dark:hover:bg-white/10 transition-colors"
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-pressed={isDark}
              title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="p-2 rounded-xl text-[#385360] hover:text-[#005D7B] hover:bg-[#e8f5f8] dark:text-[#9ec7d4] dark:hover:text-white dark:hover:bg-white/10 transition-colors"
              aria-label={`Sign out (${currentUser.name})`}
              title={`Sign out (${currentUser.name})`}
            >
              <LogOut className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onToggleCollapse}
              className="p-2 rounded-xl text-[#385360] hover:text-[#005D7B] hover:bg-[#e8f5f8] dark:text-[#9ec7d4] dark:hover:text-white dark:hover:bg-white/10 transition-colors"
              aria-label="Expand sidebar"
              title="Expand sidebar"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <span
              className="text-[10px] font-medium tabular-nums text-[#385360] dark:text-[#8fbccf]"
              title={
                __APP_UPDATED_AT__
                  ? `Version ${__APP_VERSION__} · Updated ${new Date(__APP_UPDATED_AT__).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`
                  : `Version ${__APP_VERSION__}`
              }
            >
              v{__APP_VERSION__}
            </span>
          </div>
        )}

        {!isCollapsedDesktop && (
          <div className="border-t border-[#d9eaef] dark:border-white/[0.08] bg-[#f7fbfd] dark:bg-white/[0.03]">
            <div className="px-3.5 py-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-8 w-8 rounded-full bg-[#005D7B] text-white text-xs font-semibold flex items-center justify-center shrink-0 shadow-sm">
                  {initials}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#00384b] dark:text-[#e6f4f8] truncate">
                    {currentUser.name}
                  </div>
                  <div className="text-[11px] text-[#385360] dark:text-[#8fbccf] truncate capitalize">
                    {currentUser.role}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={onToggleTheme}
                  title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                  aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                  aria-pressed={isDark}
                  className="p-2 rounded-xl text-[#385360] hover:text-[#005D7B] hover:bg-[#e8f5f8] dark:text-[#9ec7d4] dark:hover:text-[#68C1D5] dark:hover:bg-white/10 transition-colors shrink-0"
                >
                  {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={onSignOut}
                  title="Sign Out"
                  aria-label="Sign Out"
                  className="p-2 rounded-xl text-[#385360] hover:text-red-600 hover:bg-red-50 dark:text-[#9ec7d4] dark:hover:text-red-400 dark:hover:bg-white/10 transition-colors shrink-0"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {/* Desktop floating glass collapsible sidebar (hovering when collapsed expands smoothly as an overlay) */}
      <aside
        onMouseEnter={() => {
          if (collapsed) setIsHovered(true);
        }}
        onMouseLeave={() => setIsHovered(false)}
        className={`relative hidden lg:block shrink-0 transition-[width] duration-200 ease-out ${
          collapsed && isHovered ? 'z-30' : 'z-10'
        } ${collapsed ? 'sidebar-desktop-collapsed-w' : 'sidebar-desktop-w'}`}
      >
        <div
          className={`sticky top-0 h-screen sidebar-desktop-frame transition-[width] duration-200 ease-out ${
            collapsed && isHovered ? 'sidebar-desktop-w' : 'w-full'
          }`}
        >
          {renderContent(false)}
        </div>
      </aside>

      {/* Mobile / tablet slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm"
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

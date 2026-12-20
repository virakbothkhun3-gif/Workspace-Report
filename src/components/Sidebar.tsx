import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Building2,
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
  Radio,
  Shield,
  UserCheck,
  X,
} from 'lucide-react';
import type { AuthUser } from '../../shared/authCrypto';
import { NavSection } from '../types/pos';

const WEBAPP_LOGO_URL = '/assets/aistudio/Logo_eb34ec6f.jpg';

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
    installerHold?: number;
    installerDuplicates?: number;
  };
  currentUser: AuthUser;
  onSignOut: () => void;
}

function getGroupForSection(section: NavSection): AccordionGroupId {
  if (section === 'monthlyPin') {
    return 'report';
  }
  if (section === 'monthlyInstaller' || section === 'duplicateAlerts') {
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
}: SidebarProps) {
  const initials =
    currentUser.name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('') || 'OP';
  const [logoFailed, setLogoFailed] = useState(false);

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
        ...(currentUser.role === 'admin'
          ? [
              {
                id: 'duplicateAlerts' as NavSection,
                label: 'Duplicate Alerts',
                sheetHint: 'MID & Serial Check',
                icon: AlertTriangle,
                count:
                  counts.installerDuplicates && counts.installerDuplicates > 0
                    ? counts.installerDuplicates
                    : undefined,
                isNotification: true,
                notificationTone: 'red' as const,
                notificationLabel: 'Duplicate Alert',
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
    const isCollapsedDesktop = collapsed && !isMobile;

    return (
      <div className="flex h-full flex-col shell-navy-mesh backdrop-blur-2xl text-white select-none">
        {/* Brand header */}
        <div
          className={`flex items-center h-14 px-3.5 bg-white/[0.03] ${
            isCollapsedDesktop ? 'justify-center' : 'justify-between'
          }`}
        >
          {!isCollapsedDesktop && (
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
                  className="h-8 w-8 rounded-lg object-cover shrink-0 bg-[#0b0d10]"
                />
              )}
              <span className="text-sm font-semibold text-white tracking-[-0.02em] whitespace-nowrap">
                Operation Workspace
              </span>
            </div>
          )}

          {isCollapsedDesktop &&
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
                className="h-8 w-8 rounded-lg object-cover shrink-0 bg-[#0b0d10]"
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
        <nav className="flex-1 px-2.5 py-3 overflow-y-auto" aria-label="Primary navigation">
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
                    title={
                      item.isNotification && item.count !== undefined
                        ? `${item.label} — ${item.count.toLocaleString()} ${item.notificationLabel || 'HOLD'}`
                        : `${item.label} (${item.sheetHint})`
                    }
                    className={`relative w-full flex items-center justify-center px-2 py-2.5 rounded-full text-sm font-medium transition-all ${
                      isActive
                        ? 'bg-white/95 text-[#10243a] shadow-[0_6px_18px_rgba(0,0,0,0.22)]'
                        : 'text-white/85 hover:bg-white/15 hover:text-white'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        isActive ? 'text-[#10243a]' : 'text-white/75'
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
                const isOpen = openGroups[group.id];
                const hasActiveChild = group.items.some((item) => item.id === activeSection);

                return (
                  <div
                    key={group.id}
                    className="rounded-2xl bg-white/[0.08] backdrop-blur-md overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => toggleGroup(group.id)}
                      aria-expanded={isOpen}
                      className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors whitespace-nowrap ${
                        hasActiveChild || isOpen
                          ? 'text-white'
                          : 'text-white/75 hover:text-white'
                      } hover:bg-white/10`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <GroupIcon className="h-4 w-4 shrink-0 text-white/80" />
                        <span className="text-xs font-semibold uppercase tracking-[0.06em] whitespace-nowrap">
                          {group.label}
                        </span>
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        {!isOpen && hasActiveChild && (
                          <span
                            className="h-1.5 w-1.5 rounded-full bg-white"
                            aria-hidden="true"
                          />
                        )}
                        <ChevronDown
                          className={`h-4 w-4 text-white/70 transition-transform duration-200 ${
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
                                className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-full text-sm font-medium transition-all whitespace-nowrap ${
                                  isActive
                                    ? 'bg-white/95 text-[#10243a] shadow-[0_6px_18px_rgba(0,0,0,0.2)]'
                                    : 'text-white/85 hover:bg-white/15 hover:text-white'
                                }`}
                              >
                                <span className="flex items-center gap-2.5 min-w-0">
                                  <Icon
                                    className={`h-4 w-4 shrink-0 ${
                                      isActive ? 'text-[#10243a]' : 'text-white/70'
                                    }`}
                                  />
                                  <span className="whitespace-nowrap">{item.label}</span>
                                </span>
                                {item.count !== undefined &&
                                  (item.isNotification ? (
                                    <span
                                      title={`${item.count.toLocaleString()} ${item.notificationLabel || 'HOLD'}`}
                                      className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold tabular-nums text-white ${
                                        item.notificationTone === 'red'
                                          ? 'bg-red-500 shadow-[0_2px_8px_rgba(239,68,68,0.45)]'
                                          : 'bg-amber-500 shadow-[0_2px_8px_rgba(245,158,11,0.45)]'
                                      }`}
                                    >
                                      {item.count.toLocaleString()}
                                    </span>
                                  ) : (
                                    <span
                                      className={`text-xs tabular-nums font-medium ${
                                        isActive ? 'text-[#2d5c86]' : 'text-white/65'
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
          <div className="p-3 bg-white/[0.02] flex flex-col items-center gap-2">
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

        {!isCollapsedDesktop && (
          <div className="bg-white/[0.03]">
            <div className="px-3.5 py-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-8 w-8 rounded-full bg-white/15 text-white text-xs font-semibold flex items-center justify-center shrink-0">
                  {initials}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white truncate">
                    {currentUser.name}
                  </div>
                  <div className="text-[11px] text-white/70 truncate">
                    @{currentUser.username} · {currentUser.role}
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
            <div className="px-4 py-2.5 bg-white/[0.02] text-xs text-white/75 flex items-center justify-between">
              <span>POS Operations</span>
              <span className="bronze-gradient-text font-bold tracking-tight">Ops</span>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {/* Desktop collapsible sidebar */}
      <aside
        className={`hidden lg:block shrink-0 transition-[width] duration-200 ease-out bg-[#030812] ${
          collapsed ? 'w-[68px]' : 'w-[252px]'
        }`}
      >
        <div className="sticky top-0 h-screen">{renderContent(false)}</div>
      </aside>

      {/* Mobile / tablet slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-50 w-[256px] max-w-[82vw] h-full shadow-2xl">
            {renderContent(true)}
          </div>
        </div>
      )}
    </>
  );
}

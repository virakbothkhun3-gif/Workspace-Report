import {
  ClipboardCheck,
  LayoutDashboard,
  Menu,
  Radio,
  UserCheck,
} from 'lucide-react';
import { NavSection } from '../types/pos';

interface MobileBottomNavProps {
  activeSection: NavSection;
  uatPendingCount: number;
  installerHoldCount?: number;
  onSelectSection: (section: NavSection) => void;
  onOpenMoreMenu: () => void;
}

const MORE_SECTIONS: NavSection[] = [
  'zoneSchedule',
  'monthlyPin',
  'onSiteAction',
  'duplicateAlerts',
  'vendors',
  'lists',
  'users',
  'activityLog',
];

export function MobileBottomNav({
  activeSection,
  uatPendingCount,
  installerHoldCount = 0,
  onSelectSection,
  onOpenMoreMenu,
}: MobileBottomNavProps) {
  const isMoreActive = MORE_SECTIONS.includes(activeSection);

  const tabs: Array<{
    id: NavSection;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: number;
    badgeTone?: 'blue' | 'amber';
  }> = [
    { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
    {
      id: 'uat',
      label: 'UAT',
      icon: ClipboardCheck,
      badge: uatPendingCount > 0 ? uatPendingCount : undefined,
      badgeTone: 'blue',
    },
    { id: 'live', label: 'Live', icon: Radio },
    {
      id: 'monthlyInstaller',
      label: 'Installers',
      icon: UserCheck,
      badge: installerHoldCount > 0 ? installerHoldCount : undefined,
      badgeTone: 'amber',
    },
  ];

  return (
    <nav
      aria-label="Mobile quick navigation"
      className="lg:hidden fixed bottom-[max(0.5rem,var(--tg-safe-bottom))] left-[max(0.625rem,var(--tg-safe-left))] right-[max(0.625rem,var(--tg-safe-right))] z-30 glass-dark-shell rounded-2xl overflow-hidden"
    >
      <div className="grid grid-cols-5 h-14 max-w-lg mx-auto">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectSection(tab.id)}
              aria-current={active ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] transition-colors ${
                active
                  ? 'text-[#005D7B] dark:text-[#68C1D5]'
                  : 'text-[#385360] hover:text-[#005D7B] dark:text-[#8fbccf] dark:hover:text-[#e6f4f8]'
              }`}
            >
              <span className="relative inline-flex items-center justify-center">
                <span
                  className={`h-8 w-9 icon-3d-tile ${active ? 'icon-3d-tile-primary' : ''}`}
                >
                  <Icon
                    className={`h-4 w-4 ${
                      active ? 'stroke-[2.25] text-white' : 'stroke-[1.9]'
                    }`}
                  />
                </span>
                {tab.badge !== undefined && (
                  <span
                    className={`absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full text-white text-[9px] font-semibold tabular-nums flex items-center justify-center ${
                      tab.badgeTone === 'amber'
                        ? 'bg-orange-500 shadow-[0_2px_6px_rgba(249,115,22,0.45)]'
                        : 'bg-[#005D7B] shadow-[0_2px_6px_rgba(0,93,123,0.4)]'
                    }`}
                  >
                    {tab.badge > 99 ? '99+' : tab.badge}
                  </span>
                )}
              </span>
              <span
                className={`text-[10px] leading-none tracking-tight ${
                  active ? 'font-semibold text-[#005D7B] dark:text-[#68C1D5]' : 'font-medium'
                }`}
              >
                {tab.label}
              </span>
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-b-full bg-[#00A3C7] dark:bg-[#68C1D5]"
                />
              )}
            </button>
          );
        })}

        <button
          type="button"
          onClick={onOpenMoreMenu}
          aria-label="Open full workspace menu"
          className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] transition-colors ${
            isMoreActive
              ? 'text-[#005D7B] dark:text-[#68C1D5]'
              : 'text-[#385360] hover:text-[#005D7B] dark:text-[#8fbccf] dark:hover:text-[#e6f4f8]'
          }`}
        >
          <span
            className={`h-8 w-9 icon-3d-tile ${isMoreActive ? 'icon-3d-tile-primary' : ''}`}
          >
            <Menu
              className={`h-4 w-4 ${
                isMoreActive ? 'stroke-[2.25] text-white' : 'stroke-[1.9]'
              }`}
            />
          </span>
          <span
            className={`text-[10px] leading-none tracking-tight ${
              isMoreActive ? 'font-semibold text-[#005D7B] dark:text-[#68C1D5]' : 'font-medium'
            }`}
          >
            Menu
          </span>
          {isMoreActive && (
            <span
              aria-hidden="true"
              className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-b-full bg-[#00A3C7] dark:bg-[#68C1D5]"
            />
          )}
        </button>
      </div>
    </nav>
  );
}

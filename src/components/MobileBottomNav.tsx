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
    badgeTone?: 'azure' | 'amber';
  }> = [
    { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
    {
      id: 'uat',
      label: 'UAT',
      icon: ClipboardCheck,
      badge: uatPendingCount > 0 ? uatPendingCount : undefined,
      badgeTone: 'azure',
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
      className="lg:hidden fixed bottom-[max(0.5rem,var(--tg-safe-bottom))] left-[max(0.625rem,var(--tg-safe-left))] right-[max(0.625rem,var(--tg-safe-right))] z-30 bg-[#0D1137] border border-white/10 shadow-[0_14px_34px_-8px_rgba(13,17,55,0.5)] rounded-[22px] overflow-hidden"
    >
      <div className="grid grid-cols-5 h-[60px] max-w-lg mx-auto px-1.5">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectSection(tab.id)}
              aria-current={active ? 'page' : undefined}
              className="relative flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors"
            >
              <span
                className={`relative inline-flex items-center justify-center h-8 w-11 rounded-full transition-colors ${
                  active
                    ? 'bg-white text-[#0D1137] shadow-sm'
                    : 'text-[#8E95A5] hover:text-white'
                }`}
              >
                <Icon className={`h-[18px] w-[18px] ${active ? 'stroke-[2.25]' : 'stroke-[1.9]'}`} />
                {tab.badge !== undefined && (
                  <span
                    className={`absolute -top-1 -right-0.5 min-w-[16px] h-4 px-1 rounded-full text-white text-[9px] font-bold tabular-nums flex items-center justify-center ${
                      tab.badgeTone === 'amber'
                        ? 'bg-amber-500'
                        : 'bg-[#2589FF]'
                    }`}
                  >
                    {tab.badge > 99 ? '99+' : tab.badge}
                  </span>
                )}
              </span>
              <span
                className={`text-[10px] leading-none tracking-tight ${
                  active ? 'font-semibold text-white' : 'font-medium text-[#8E95A5]'
                }`}
              >
                {tab.label}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={onOpenMoreMenu}
          aria-label="Open full workspace menu"
          className="relative flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors"
        >
          <span
            className={`relative inline-flex items-center justify-center h-8 w-11 rounded-full transition-colors ${
              isMoreActive
                ? 'bg-white text-[#0D1137] shadow-sm'
                : 'text-[#8E95A5] hover:text-white'
            }`}
          >
            <Menu className={`h-[18px] w-[18px] ${isMoreActive ? 'stroke-[2.25]' : 'stroke-[1.9]'}`} />
          </span>
          <span
            className={`text-[10px] leading-none tracking-tight ${
              isMoreActive ? 'font-semibold text-white' : 'font-medium text-[#8E95A5]'
            }`}
          >
            Menu
          </span>
        </button>
      </div>
    </nav>
  );
}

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
  'monthlyPin',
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
      className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#061224]/86 backdrop-blur-2xl shadow-[0_-10px_32px_rgba(2,8,23,0.5)] pb-[env(safe-area-inset-bottom,0px)]"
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
                active ? 'text-sky-300' : 'text-slate-300/80 hover:text-white'
              }`}
            >
              <span className="relative inline-flex items-center justify-center">
                <Icon className={`h-5 w-5 ${active ? 'stroke-[2.25]' : 'stroke-[1.75]'}`} />
                {tab.badge !== undefined && (
                  <span
                    className={`absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full text-white text-[9px] font-semibold tabular-nums flex items-center justify-center ${
                      tab.badgeTone === 'amber'
                        ? 'bg-amber-500 shadow-[0_2px_6px_rgba(245,158,11,0.45)]'
                        : 'bg-blue-600 shadow-[0_2px_6px_rgba(37,99,235,0.45)]'
                    }`}
                  >
                    {tab.badge > 99 ? '99+' : tab.badge}
                  </span>
                )}
              </span>
              <span
                className={`text-[10px] leading-none tracking-tight ${
                  active ? 'font-semibold text-sky-200' : 'font-medium'
                }`}
              >
                {tab.label}
              </span>
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 -translate-x-1/2 w-7 h-0.5 rounded-b-full bg-sky-400"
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
            isMoreActive ? 'text-sky-300' : 'text-slate-300/80 hover:text-white'
          }`}
        >
          <Menu className={`h-5 w-5 ${isMoreActive ? 'stroke-[2.25]' : 'stroke-[1.75]'}`} />
          <span
            className={`text-[10px] leading-none tracking-tight ${
              isMoreActive ? 'font-semibold text-sky-200' : 'font-medium'
            }`}
          >
            Menu
          </span>
          {isMoreActive && (
            <span
              aria-hidden="true"
              className="absolute top-0 left-1/2 -translate-x-1/2 w-7 h-0.5 rounded-b-full bg-sky-400"
            />
          )}
        </button>
      </div>
    </nav>
  );
}

import {
  CalendarRange,
  ClipboardCheck,
  LayoutDashboard,
  Menu,
  Radio,
} from 'lucide-react';
import { NavSection } from '../types/pos';

interface MobileBottomNavProps {
  activeSection: NavSection;
  uatPendingCount: number;
  onSelectSection: (section: NavSection) => void;
  onOpenMoreMenu: () => void;
}

const MORE_SECTIONS: NavSection[] = [
  'monthlyInstaller',
  'monthlyPin',
  'vendors',
  'lists',
  'users',
];

export function MobileBottomNav({
  activeSection,
  uatPendingCount,
  onSelectSection,
  onOpenMoreMenu,
}: MobileBottomNavProps) {
  const isMoreActive = MORE_SECTIONS.includes(activeSection);

  const tabs: Array<{
    id: NavSection;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: number;
  }> = [
    { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
    {
      id: 'uat',
      label: 'UAT',
      icon: ClipboardCheck,
      badge: uatPendingCount > 0 ? uatPendingCount : undefined,
    },
    { id: 'live', label: 'Live', icon: Radio },
    { id: 'monthly', label: 'Monthly', icon: CalendarRange },
  ];

  return (
    <nav
      aria-label="Mobile quick navigation"
      className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-zinc-200/90 shadow-[0_-4px_20px_rgba(16,36,58,0.08)] pb-[env(safe-area-inset-bottom,0px)]"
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
                active ? 'text-[#10243a]' : 'text-zinc-500 hover:text-zinc-900'
              }`}
            >
              <span className="relative inline-flex items-center justify-center">
                <Icon className={`h-5 w-5 ${active ? 'stroke-[2.25]' : 'stroke-[1.75]'}`} />
                {tab.badge !== undefined && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-[#2d5c86] text-white text-[9px] font-semibold tabular-nums flex items-center justify-center">
                    {tab.badge > 99 ? '99+' : tab.badge}
                  </span>
                )}
              </span>
              <span
                className={`text-[10px] leading-none tracking-tight ${
                  active ? 'font-semibold text-[#10243a]' : 'font-medium'
                }`}
              >
                {tab.label}
              </span>
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 -translate-x-1/2 w-7 h-0.5 rounded-b-full bg-[#10243a]"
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
            isMoreActive ? 'text-[#10243a]' : 'text-zinc-500 hover:text-zinc-900'
          }`}
        >
          <Menu className={`h-5 w-5 ${isMoreActive ? 'stroke-[2.25]' : 'stroke-[1.75]'}`} />
          <span
            className={`text-[10px] leading-none tracking-tight ${
              isMoreActive ? 'font-semibold text-[#10243a]' : 'font-medium'
            }`}
          >
            Menu
          </span>
          {isMoreActive && (
            <span
              aria-hidden="true"
              className="absolute top-0 left-1/2 -translate-x-1/2 w-7 h-0.5 rounded-b-full bg-[#10243a]"
            />
          )}
        </button>
      </div>
    </nav>
  );
}

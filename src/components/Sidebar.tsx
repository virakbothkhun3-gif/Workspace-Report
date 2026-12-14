/*
 * From Uiverse.io by sahilxkhadka - https://uiverse.io/sahilxkhadka/afraid-panther-70
 * MIT License, Copyright (c) sahilxkhadka (Sahil Khadka)
 */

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
  const initials =
    currentUser.name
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

  const renderContent = (isMobile: boolean) => {
    const isCollapsedDesktop = collapsed && !isMobile;

    return (
      <div
        className={`card flex h-full flex-col bg-white shadow-md shadow-purple-200/50 rounded-2xl select-none border border-purple-100/80 ${
          isCollapsedDesktop ? 'p-3' : 'p-5'
        }`}
      >
        {/* Brand header */}
        <div
          className={`flex items-center pb-4 mb-4 border-b border-gray-100 ${
            isCollapsedDesktop ? 'justify-center' : 'justify-between gap-2'
          }`}
        >
          {!isCollapsedDesktop && (
            <div className="flex items-center gap-2.5 min-w-0">
              {logoFailed ? (
                <div className="h-8 w-8 rounded-lg bg-gradient-to-r from-purple-400 to-purple-600 text-white flex items-center justify-center font-bold text-xs tracking-tight shrink-0">
                  OW
                </div>
              ) : (
                <img
                  src={WEBAPP_LOGO_URL}
                  alt="Operation Workspace logo"
                  referrerPolicy="no-referrer"
                  onError={() => setLogoFailed(true)}
                  className="h-8 w-8 rounded-lg object-cover border border-purple-100 shrink-0 bg-gray-900"
                />
              )}
              <span className="text-sm font-semibold text-gray-900 tracking-[-0.02em] whitespace-nowrap">
                Operation Workspace
              </span>
            </div>
          )}

          {isCollapsedDesktop &&
            (logoFailed ? (
              <div className="h-8 w-8 rounded-lg bg-gradient-to-r from-purple-400 to-purple-600 text-white flex items-center justify-center font-bold text-xs tracking-tight shrink-0">
                OW
              </div>
            ) : (
              <img
                src={WEBAPP_LOGO_URL}
                alt="Operation Workspace logo"
                referrerPolicy="no-referrer"
                onError={() => setLogoFailed(true)}
                className="h-8 w-8 rounded-lg object-cover border border-purple-100 shrink-0 bg-gray-900"
              />
            ))}

          {isMobile ? (
            <button
              type="button"
              onClick={onCloseMobile}
              className="p-1.5 rounded-full text-gray-500 hover:text-gray-900 hover:bg-purple-100 transition-all ease-linear"
              aria-label="Close navigation menu"
            >
              <X className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onToggleCollapse}
              className={`p-1.5 rounded-full text-gray-500 hover:text-gray-900 hover:bg-purple-100 transition-all ease-linear ${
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
        <nav className="flex-1 overflow-y-auto -mx-1 px-1" aria-label="Primary navigation">
          <ul className="w-full flex flex-col gap-2">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeSection === item.id;
              return (
                <li
                  key={item.id}
                  className="flex items-center justify-center cursor-pointer w-full whitespace-nowrap"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectSection(item.id);
                      if (isMobile) onCloseMobile();
                    }}
                    title={isCollapsedDesktop ? `${item.label} (${item.sheetHint})` : undefined}
                    className={`flex size-full items-center group font-semibold text-sm rounded-full bg-cover transition-all ease-linear ${
                      isCollapsedDesktop ? 'justify-center p-3' : 'justify-between gap-3 px-4 py-3'
                    } ${
                      isActive
                        ? 'bg-gradient-to-r from-purple-400 to-purple-600 text-white shadow-sm'
                        : 'text-gray-700 hover:bg-purple-100 hover:shadow-inner focus:bg-gradient-to-r focus:from-purple-400 focus:to-purple-600 focus:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-3.5 min-w-0">
                      <Icon
                        className={`h-5 w-5 shrink-0 transition-colors ${
                          isActive
                            ? 'text-white'
                            : 'text-gray-900 group-focus:text-white'
                        }`}
                      />
                      {!isCollapsedDesktop && (
                        <span className="whitespace-nowrap">{item.label}</span>
                      )}
                    </span>
                    {!isCollapsedDesktop && item.count !== undefined && (
                      <span
                        className={`text-xs tabular-nums font-semibold ${
                          isActive
                            ? 'text-white/95'
                            : 'text-gray-500 group-focus:text-white/90'
                        }`}
                      >
                        {item.count.toLocaleString()}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        {/* Bottom user profile & Logout pill */}
        <div className="pt-4 mt-4 border-t border-gray-100 flex flex-col gap-2">
          {!isCollapsedDesktop && (
            <div className="px-2 py-1 flex items-center gap-2.5 min-w-0">
              <div className="h-8 w-8 rounded-full bg-purple-100 text-purple-700 text-xs font-bold flex items-center justify-center shrink-0">
                {initials}
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-gray-900 truncate">
                  {currentUser.name}
                </div>
                <div className="text-[11px] text-gray-500 truncate">
                  @{currentUser.username}
                </div>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={onSignOut}
            title={isCollapsedDesktop ? `Logout (@${currentUser.username})` : undefined}
            aria-label="Logout"
            className={`flex w-full items-center group font-semibold text-sm rounded-full bg-cover hover:bg-purple-100 hover:shadow-inner focus:bg-gradient-to-r focus:from-purple-400 focus:to-purple-600 focus:text-white text-gray-700 transition-all ease-linear whitespace-nowrap ${
              isCollapsedDesktop ? 'justify-center p-3' : 'gap-3.5 px-4 py-3'
            }`}
          >
            <LogOut className="h-5 w-5 shrink-0 text-gray-900 group-focus:text-white transition-colors" />
            {!isCollapsedDesktop && <span>Logout</span>}
          </button>

          {isCollapsedDesktop && (
            <button
              type="button"
              onClick={onToggleCollapse}
              className="flex w-full items-center justify-center p-2.5 rounded-full text-gray-500 hover:text-gray-900 hover:bg-purple-100 transition-all ease-linear"
              aria-label="Expand sidebar"
              title="Expand sidebar"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Desktop collapsible sidebar card */}
      <aside
        className={`hidden lg:block shrink-0 transition-[width] duration-200 ease-out shell-navy-mesh p-2.5 ${
          collapsed ? 'w-[92px]' : 'w-[296px]'
        }`}
      >
        <div className="sticky top-2.5 h-[calc(100vh-1.25rem)]">{renderContent(false)}</div>
      </aside>

      {/* Mobile / tablet slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-50 w-[292px] max-w-[84vw] h-full p-2.5 shadow-2xl">
            {renderContent(true)}
          </div>
        </div>
      )}
    </>
  );
}

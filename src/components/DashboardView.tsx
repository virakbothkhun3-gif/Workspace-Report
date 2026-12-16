import { useMemo, useState } from 'react';
import { ArrowRight, CalendarX, Clock, AlertTriangle } from 'lucide-react';
import { LiveTerminal, NavSection, UatTerminal, VendorInfo } from '../types/pos';
import {
  PeriodFilterValue,
  createDefaultPeriodFilter,
  extractAvailableYears,
  formatPeriodLabel,
  matchesPeriodFilter,
} from '../utils/dateFilter';
import { calculateDaysPending, getAgingStatus } from '../utils/uatHelpers';
import { PeriodFilterControl } from './PeriodFilterControl';

interface DashboardViewProps {
  uatTerminals: UatTerminal[];
  liveTerminals: LiveTerminal[];
  vendors: VendorInfo[];
  onNavigate: (
    section: NavSection,
    options?: {
      uatFilter?: 'All' | 'Pending > 1 Year' | 'No Install Date' | 'Returned';
      liveMissingCompany?: boolean;
      liveLocation?: string;
      livePosType?: string;
      liveVendor?: string;
      liveYear?: string;
      editUatId?: string;
      editLiveId?: string;
    }
  ) => void;
}

type ActionQueueTab = 'gt1y' | 'missingDate' | 'missingCompany';

export function DashboardView({
  uatTerminals,
  liveTerminals,
  vendors,
  onNavigate,
}: DashboardViewProps) {
  const [actionTab, setActionTab] = useState<ActionQueueTab>('gt1y');
  const [hoveredYear, setHoveredYear] = useState<number | null>(null);
  const [periodFilter, setPeriodFilter] = useState<PeriodFilterValue>(() =>
    createDefaultPeriodFilter()
  );

  const availableYears = useMemo(
    () =>
      extractAvailableYears([
        ...liveTerminals.map((l) => l.integratedDate),
        ...uatTerminals.map((u) => u.installDate),
      ]),
    [liveTerminals, uatTerminals]
  );

  const filteredUat = useMemo(
    () =>
      periodFilter.mode === 'all'
        ? uatTerminals
        : uatTerminals.filter((u) => matchesPeriodFilter(u.installDate, periodFilter)),
    [uatTerminals, periodFilter]
  );

  const filteredLive = useMemo(
    () =>
      periodFilter.mode === 'all'
        ? liveTerminals
        : liveTerminals.filter((l) => matchesPeriodFilter(l.integratedDate, periodFilter)),
    [liveTerminals, periodFilter]
  );

  const metrics = useMemo(() => {
    const totalUat = filteredUat.length;
    const pendingDev = filteredUat.filter((u) => !u.returnDate?.trim()).length;
    const pendingGt1Y = filteredUat.filter((u) => getAgingStatus(u) === '> 1 Year');
    const missingInstallDate = filteredUat.filter(
      (u) => !u.returnDate?.trim() && !u.installDate?.trim()
    );
    const totalLive = filteredLive.length;
    const ytd2026 = liveTerminals.filter((l) => l.integratedDate?.startsWith('2026-')).length;
    const missingSystemCompany = filteredLive.filter((l) => !l.systemCompany?.trim());

    // Yearly Integrations (2017 - 2026) always preserves multi-year trend context
    const years = [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026];
    const yearCounts = years.map((year) => ({
      year,
      count: liveTerminals.filter((l) => l.integratedDate?.startsWith(`${year}-`)).length,
    }));

    // POS Model breakdown
    const modelNames = [
      'Wizar POS Q2_USB',
      'Wizar POS Q2 Pro',
      'Wizar POS Q2_V2',
      'Wizar POS Q2P',
    ];
    const modelCounts = modelNames.map((name) => ({
      name,
      count: filteredLive.filter((l) => l.posType === name).length,
    }));
    const otherModelCount = filteredLive.filter((l) => !modelNames.includes(l.posType)).length;
    if (otherModelCount > 0) {
      modelCounts.push({ name: 'Other Models', count: otherModelCount });
    }

    // Top Locations
    const locationNames = [
      'Phnom Penh',
      'Sihanoukville',
      'Kandal',
      'Siem Reap',
      'Battambang',
      'Other Provinces',
    ];
    const locationCounts = locationNames.map((loc) => ({
      location: loc,
      count:
        loc === 'Other Provinces'
          ? filteredLive.filter(
              (l) =>
                l.location === 'Other Provinces' ||
                ![
                  'Phnom Penh',
                  'Sihanoukville',
                  'Kandal',
                  'Siem Reap',
                  'Battambang',
                ].includes(l.location)
            ).length
          : filteredLive.filter((l) => l.location === loc).length,
    }));

    return {
      totalUat,
      pendingDev,
      pendingGt1Y,
      missingInstallDate,
      totalLive,
      ytd2026,
      allLiveTotal: liveTerminals.length,
      missingSystemCompany,
      yearCounts,
      modelCounts,
      locationCounts,
    };
  }, [filteredUat, filteredLive, liveTerminals]);

  const featuredPartners = useMemo(() => {
    const countMap = new Map<string, number>();
    for (const row of liveTerminals) {
      const name = row.systemCompany?.trim();
      if (name) {
        countMap.set(name, (countMap.get(name) ?? 0) + 1);
      }
    }
    const ranked = Array.from(countMap.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name);

    for (const v of vendors) {
      if (v.readinessStatus === 'Ready' && !ranked.includes(v.vendorName)) {
        ranked.push(v.vendorName);
      }
    }
    return ranked.slice(0, 6);
  }, [liveTerminals, vendors]);

  const maxYearCount = Math.max(...metrics.yearCounts.map((y) => y.count), 1);
  const maxLocationCount = Math.max(...metrics.locationCounts.map((l) => l.count), 1);
  const activePeriodLabel = formatPeriodLabel(periodFilter);
  const activeYearHighlight =
    periodFilter.mode === 'year'
      ? Number(periodFilter.year)
      : periodFilter.mode === 'month'
        ? Number(periodFilter.month.slice(0, 4))
        : periodFilter.mode === 'day'
          ? Number(periodFilter.day.slice(0, 4))
          : 2026;

  const kpiCards = [
    {
      label: 'Total UAT Terminals',
      value: metrics.totalUat,
      sub: `${metrics.totalUat - metrics.pendingDev} returned`,
      tone: 'neutral' as const,
      onClick: () => onNavigate('uat', { uatFilter: 'All' }),
    },
    {
      label: 'Pending Development',
      value: metrics.pendingDev,
      sub: 'Active UAT units',
      tone: 'steel' as const,
      onClick: () => onNavigate('uat', { uatFilter: 'All' }),
    },
    {
      label: 'Pending > 1 Year',
      value: metrics.pendingGt1Y.length,
      sub: 'Over 365 days aging',
      tone: metrics.pendingGt1Y.length > 0 ? ('red' as const) : ('green' as const),
      onClick: () => onNavigate('uat', { uatFilter: 'Pending > 1 Year' }),
    },
    {
      label: 'Missing Install Date',
      value: metrics.missingInstallDate.length,
      sub: 'Needs date entry',
      tone: metrics.missingInstallDate.length > 0 ? ('amber' as const) : ('green' as const),
      onClick: () => onNavigate('uat', { uatFilter: 'No Install Date' }),
    },
    {
      label: periodFilter.mode === 'all' ? 'Total Live POS' : `Live POS (${activePeriodLabel})`,
      value: metrics.totalLive,
      sub: `${metrics.missingSystemCompany.length.toLocaleString()} missing System Co.`,
      tone: 'neutral' as const,
      onClick: () => onNavigate('live'),
    },
    {
      label: '2026 YTD Live',
      value: metrics.ytd2026,
      sub:
        periodFilter.mode === 'all'
          ? 'Integrated in 2026'
          : `of ${metrics.allLiveTotal.toLocaleString()} total Live`,
      tone: 'steel' as const,
      onClick: () => onNavigate('live', { liveYear: '2026' }),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Atmospheric Mesh Hero Section + Metric Cards */}
      <section
        aria-label="Operations overview and key metrics"
        className="hero-mesh rounded-[20px] sm:rounded-[24px] p-4 sm:p-7 text-white shadow-[0_8px_24px_rgba(0,0,0,0.08)]"
      >
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 sm:gap-6 mb-5 sm:mb-7">
          <div className="max-w-xl">
            <h1 className="text-2xl sm:text-[38px] font-normal leading-[1.15] tracking-[-0.03em] text-white text-balance">
              POS Integration &amp; UAT Command
            </h1>
            <p className="mt-2.5 sm:mt-3 text-sm sm:text-base leading-relaxed text-white/90 max-w-md">
              Track hardware deployments, aging test units, branch assignments, and partner
              integrations across every merchant outlet.
            </p>
            <div className="mt-4 sm:mt-5 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('uat', { uatFilter: 'All' })}
                className="min-h-[40px] px-5 py-2.5 rounded-full bg-white text-[#111111] text-xs sm:text-sm font-medium hover:bg-zinc-100 transition-colors"
              >
                Open UAT
              </button>
              <button
                type="button"
                onClick={() => onNavigate('live')}
                className="min-h-[40px] px-5 py-2.5 rounded-full bg-white/15 hover:bg-white/25 text-white border border-white/25 text-xs sm:text-sm font-medium transition-colors"
              >
                Inspect Live Terminals
              </button>
            </div>
          </div>

          {/* Period Scope Control floating pill card */}
          <div className="bg-white/95 backdrop-blur-sm text-zinc-900 rounded-[18px] sm:rounded-[20px] px-3.5 sm:px-4 py-3 shadow-[0_8px_24px_rgba(0,0,0,0.08)] flex flex-col gap-2 lg:items-end max-w-full overflow-hidden">
            <div className="text-xs text-zinc-600 flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-[#111111]">Period Scope:</span>
              <span className="font-medium text-[#2d5c86]">{activePeriodLabel}</span>
              {periodFilter.mode !== 'all' && (
                <span className="text-zinc-500 hidden sm:inline">
                  &middot; Install / Integrated Date
                </span>
              )}
            </div>
            <PeriodFilterControl
              value={periodFilter}
              onChange={setPeriodFilter}
              availableYears={availableYears}
            />
          </div>
        </div>

        {/* Stat Cards: horizontal scroller on mobile, crisp responsive grid on desktop */}
        <div className="cards-scroller flex gap-3 overflow-x-auto pb-1 -mx-1 px-1 md:mx-0 md:px-0 md:pb-0 md:grid md:grid-cols-3 xl:grid-cols-6 md:gap-3.5 md:overflow-visible">
          {kpiCards.map((card) => {
            const valueColor =
              card.tone === 'red'
                ? 'text-red-600'
                : card.tone === 'amber'
                  ? 'text-amber-600'
                  : card.tone === 'green'
                    ? 'text-emerald-700'
                    : card.tone === 'steel'
                      ? 'text-[#2d5c86]'
                      : 'text-[#0f0f0f]';

            return (
              <button
                key={card.label}
                type="button"
                onClick={card.onClick}
                className="flex-[0_0_68%] sm:flex-[0_0_44%] md:flex-initial min-h-[136px] sm:min-h-[154px] text-left bg-white text-[#0f0f0f] rounded-[18px] sm:rounded-[20px] p-4 sm:p-5 flex flex-col justify-between shadow-[0_8px_24px_rgba(0,0,0,0.08)] hover:-translate-y-0.5 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <div className={`text-[30px] sm:text-[34px] leading-none font-normal tracking-[-0.03em] tabular-nums ${valueColor}`}>
                  {card.value.toLocaleString()}
                </div>
                <div className="pt-3 sm:pt-4">
                  <div className="text-sm font-medium text-[#111111] truncate">{card.label}</div>
                  <div className="mt-0.5 text-xs text-[#52525b] truncate">{card.sub}</div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Middle Interactive Charts Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Yearly Integrations Trend (2017–2026) */}
        <section className="xl:col-span-7 bg-white border border-zinc-200 rounded-[20px] p-4 sm:p-6 flex flex-col justify-between">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4 sm:mb-5">
            <div>
              <h2 className="text-base font-semibold text-[#111111]">
                Yearly Live Integrations (2017–2026)
              </h2>
              <p className="text-xs text-[#52525b] mt-0.5">
                Annual terminal deployments totaling{' '}
                <span className="font-medium text-[#111111] tabular-nums">
                  {metrics.allLiveTotal.toLocaleString()}
                </span>{' '}
                records &middot; Tap any year to filter
              </p>
            </div>
            <div className="text-xs text-[#52525b] tabular-nums">
              2026 YTD:{' '}
              <span className="font-semibold text-[#2d5c86]">
                {metrics.ytd2026.toLocaleString()}
              </span>
            </div>
          </div>

          <div className="h-48 sm:h-56 flex items-end gap-1.5 sm:gap-3 pt-5 sm:pt-6 pb-1 border-b border-zinc-100">
            {metrics.yearCounts.map((item) => {
              const heightPct = Math.max(6, Math.round((item.count / maxYearCount) * 100));
              const isHighlighted = item.year === activeYearHighlight;
              const isHovered = hoveredYear === item.year;
              return (
                <button
                  key={item.year}
                  type="button"
                  onClick={() => onNavigate('live', { liveYear: String(item.year) })}
                  className="flex-1 min-w-0 flex flex-col items-center justify-end h-full group relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86] rounded"
                  onMouseEnter={() => setHoveredYear(item.year)}
                  onMouseLeave={() => setHoveredYear(null)}
                  title={`View ${item.year} Live Terminals (${item.count.toLocaleString()})`}
                >
                  <div
                    className={`text-[10px] sm:text-[11px] font-medium tabular-nums mb-1 sm:mb-1.5 transition-colors ${
                      isHighlighted || isHovered
                        ? 'text-[#2d5c86] font-semibold'
                        : 'text-zinc-500'
                    }`}
                  >
                    {item.count}
                  </div>
                  <div className="w-full flex-1 flex items-end">
                    <div
                      style={{ height: `${heightPct}%` }}
                      className={`w-full rounded-t-md transition-colors ${
                        isHighlighted
                          ? 'bg-[#2d5c86] group-hover:bg-[#234869]'
                          : 'bg-zinc-200 group-hover:bg-[#84a0b4]'
                      }`}
                    />
                  </div>
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-1.5 sm:gap-3 pt-2">
            {metrics.yearCounts.map((item) => (
              <div
                key={item.year}
                className={`flex-1 min-w-0 text-center text-[11px] sm:text-xs tabular-nums ${
                  item.year === activeYearHighlight
                    ? 'font-semibold text-[#2d5c86]'
                    : 'text-zinc-500'
                }`}
              >
                <span className="sm:hidden">&apos;{String(item.year).slice(2)}</span>
                <span className="hidden sm:inline">{item.year}</span>
              </div>
            ))}
          </div>
        </section>

        {/* POS Model Breakdown & Top Locations */}
        <div className="xl:col-span-5 flex flex-col gap-6">
          {/* POS Model Breakdown */}
          <section className="bg-white border border-zinc-200 rounded-[20px] p-5 sm:p-6">
            <div className="flex items-baseline justify-between mb-4">
              <h2 className="text-base font-semibold text-[#111111]">POS Model Breakdown</h2>
              <span className="text-xs text-[#52525b]">Click model to inspect</span>
            </div>
            <div className="space-y-3">
              {metrics.modelCounts.map((model, i) => {
                const pct =
                  metrics.totalLive > 0
                    ? Math.round((model.count / metrics.totalLive) * 100)
                    : 0;
                const barColors = [
                  'bg-[#2d5c86]',
                  'bg-[#111111]',
                  'bg-[#5b6a7a]',
                  'bg-[#84a0b4]',
                  'bg-zinc-400',
                ];
                return (
                  <button
                    key={model.name}
                    type="button"
                    onClick={() =>
                      onNavigate('live', {
                        livePosType: model.name === 'Other Models' ? '' : model.name,
                      })
                    }
                    className="w-full text-left group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86] rounded"
                  >
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-medium text-zinc-700 group-hover:text-[#2d5c86] transition-colors">
                        {model.name}
                      </span>
                      <span className="tabular-nums text-[#52525b]">
                        <span className="font-semibold text-[#111111]">
                          {model.count.toLocaleString()}
                        </span>{' '}
                        ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 w-full bg-zinc-100 rounded-full overflow-hidden">
                      <div
                        style={{ width: `${pct}%` }}
                        className={`h-full rounded-full ${barColors[i % barColors.length]}`}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Top Locations */}
          <section className="bg-white border border-zinc-200 rounded-[20px] p-5 sm:p-6">
            <div className="flex items-baseline justify-between mb-4">
              <h2 className="text-base font-semibold text-[#111111]">Top Locations</h2>
              <span className="text-xs text-[#52525b]">Live deployments</span>
            </div>
            <div className="space-y-2.5">
              {metrics.locationCounts.map((loc) => {
                const widthPct = Math.max(
                  4,
                  Math.round((loc.count / maxLocationCount) * 100)
                );
                return (
                  <button
                    key={loc.location}
                    type="button"
                    onClick={() =>
                      onNavigate('live', { liveLocation: loc.location })
                    }
                    className="w-full flex items-center gap-3 text-xs group hover:bg-zinc-50 py-1 px-1.5 -mx-1.5 rounded transition-colors"
                  >
                    <span className="w-28 shrink-0 text-left font-medium text-zinc-700 group-hover:text-[#2d5c86] truncate">
                      {loc.location}
                    </span>
                    <div className="flex-1 h-2 bg-zinc-100 rounded-full overflow-hidden">
                      <div
                        style={{ width: `${widthPct}%` }}
                        className="h-full bg-[#2d5c86] rounded-full"
                      />
                    </div>
                    <span className="w-12 text-right tabular-nums font-semibold text-[#111111] shrink-0">
                      {loc.count.toLocaleString()}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </div>

      {/* Needs Action Today Panel */}
      <section className="bg-white border border-zinc-200 rounded-[20px] overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-zinc-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#111111]">Needs Action Today</h2>
            <p className="text-xs text-[#52525b] mt-0.5">
              High-priority data gaps and aging UAT devices requiring team follow-up
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-zinc-100 rounded-full max-w-full overflow-x-auto cards-scroller flex-nowrap">
            <button
              type="button"
              onClick={() => setActionTab('gt1y')}
              className={`min-h-[34px] px-3.5 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap shrink-0 ${
                actionTab === 'gt1y'
                  ? 'bg-[#111111] text-white shadow-sm'
                  : 'text-zinc-600 hover:text-[#111111]'
              }`}
            >
              UAT &gt; 1 Year ({metrics.pendingGt1Y.length})
            </button>
            <button
              type="button"
              onClick={() => setActionTab('missingDate')}
              className={`min-h-[34px] px-3.5 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap shrink-0 ${
                actionTab === 'missingDate'
                  ? 'bg-[#111111] text-white shadow-sm'
                  : 'text-zinc-600 hover:text-[#111111]'
              }`}
            >
              Missing Install Date ({metrics.missingInstallDate.length})
            </button>
            <button
              type="button"
              onClick={() => setActionTab('missingCompany')}
              className={`min-h-[34px] px-3.5 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap shrink-0 ${
                actionTab === 'missingCompany'
                  ? 'bg-[#111111] text-white shadow-sm'
                  : 'text-zinc-600 hover:text-[#111111]'
              }`}
            >
              Missing System Co. ({metrics.missingSystemCompany.length.toLocaleString()})
            </button>
          </div>
        </div>

        <div className="divide-y divide-zinc-100">
          {actionTab === 'gt1y' && (
            <>
              {metrics.pendingGt1Y.slice(0, 6).map((item) => {
                const days = calculateDaysPending(item.installDate, item.returnDate);
                return (
                  <div
                    key={item.id}
                    className="px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 hover:bg-zinc-50 transition-colors"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <Clock className="h-4 w-4 text-red-600 mt-0.5 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-[#111111] truncate">
                          {item.terminalName}
                        </div>
                        <div className="text-xs text-[#52525b] flex flex-wrap items-center gap-1.5 mt-0.5">
                          <span className="font-mono tabular-nums text-zinc-700">
                            {item.serialNumber}
                          </span>
                          <span aria-hidden="true">&middot;</span>
                          <span>{item.systemName || 'Unassigned System'}</span>
                          <span aria-hidden="true">&middot;</span>
                          <span>Installed {item.installDate}</span>
                          {item.installBy && (
                            <>
                              <span aria-hidden="true">&middot;</span>
                              <span>By {item.installBy}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between sm:justify-end gap-3 pl-7 sm:pl-0 shrink-0">
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-red-50 text-red-700 border border-red-200 tabular-nums">
                        {days} days pending
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate('uat', {
                            uatFilter: 'Pending > 1 Year',
                            editUatId: item.id,
                          })
                        }
                        className="min-h-[36px] text-xs font-medium text-[#2d5c86] hover:text-[#111111] inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        Resolve <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
              {metrics.pendingGt1Y.length === 0 && (
                <div className="px-5 py-8 text-center text-sm text-[#52525b]">
                  No UAT devices are pending over 1 year.
                </div>
              )}
              {metrics.pendingGt1Y.length > 0 && (
                <div className="px-4 sm:px-6 py-3 bg-zinc-50 flex flex-wrap justify-between items-center gap-2 text-xs">
                  <span className="text-[#52525b]">
                    Showing 6 of {metrics.pendingGt1Y.length} overdue UAT terminals
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate('uat', { uatFilter: 'Pending > 1 Year' })}
                    className="font-medium text-[#2d5c86] hover:text-[#111111] inline-flex items-center gap-1"
                  >
                    View all in UAT <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </>
          )}

          {actionTab === 'missingDate' && (
            <>
              {metrics.missingInstallDate.slice(0, 6).map((item) => (
                <div
                  key={item.id}
                  className="px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 hover:bg-zinc-50 transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <CalendarX className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#111111] truncate">
                        {item.terminalName}
                      </div>
                      <div className="text-xs text-[#52525b] flex flex-wrap items-center gap-1.5 mt-0.5">
                        <span className="font-mono tabular-nums text-zinc-700">
                          {item.serialNumber}
                        </span>
                        <span aria-hidden="true">&middot;</span>
                        <span>{item.systemName || 'No System'}</span>
                        <span aria-hidden="true">&middot;</span>
                        <span>
                          Installer: {item.installBy || 'Missing Install By'}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between sm:justify-end gap-3 pl-7 sm:pl-0 shrink-0">
                    <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200">
                      No Install Date
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate('uat', {
                          uatFilter: 'No Install Date',
                          editUatId: item.id,
                        })
                      }
                      className="min-h-[36px] text-xs font-medium text-[#2d5c86] hover:text-[#111111] inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      Add Date <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              {metrics.missingInstallDate.length === 0 && (
                <div className="px-5 py-8 text-center text-sm text-[#52525b]">
                  All active UAT terminals have an install date recorded.
                </div>
              )}
              {metrics.missingInstallDate.length > 0 && (
                <div className="px-4 sm:px-6 py-3 bg-zinc-50 flex flex-wrap justify-between items-center gap-2 text-xs">
                  <span className="text-[#52525b]">
                    Showing 6 of {metrics.missingInstallDate.length} UAT rows missing install date
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate('uat', { uatFilter: 'No Install Date' })}
                    className="font-medium text-[#2d5c86] hover:text-[#111111] inline-flex items-center gap-1"
                  >
                    Fix all in UAT <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </>
          )}

          {actionTab === 'missingCompany' && (
            <>
              {metrics.missingSystemCompany.slice(0, 6).map((item) => (
                <div
                  key={item.id}
                  className="px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 hover:bg-zinc-50 transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <AlertTriangle className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#111111] truncate">
                        {item.outletName}
                      </div>
                      <div className="text-xs text-[#52525b] flex flex-wrap items-center gap-1.5 mt-0.5">
                        <span className="font-mono tabular-nums text-zinc-700">
                          TID: {item.tid}
                        </span>
                        <span aria-hidden="true">&middot;</span>
                        <span>{item.posType}</span>
                        <span aria-hidden="true">&middot;</span>
                        <span>{item.location}</span>
                        <span aria-hidden="true">&middot;</span>
                        <span>{item.integratedDate}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between sm:justify-end gap-3 pl-7 sm:pl-0 shrink-0">
                    <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200">
                      Missing System Co.
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate('live', {
                          liveMissingCompany: true,
                          editLiveId: item.id,
                        })
                      }
                      className="min-h-[36px] text-xs font-medium text-[#2d5c86] hover:text-[#111111] inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      Assign System <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              {metrics.missingSystemCompany.length === 0 && (
                <div className="px-5 py-8 text-center text-sm text-[#52525b]">
                  Every Live terminal has a System Company assigned.
                </div>
              )}
              {metrics.missingSystemCompany.length > 0 && (
                <div className="px-4 sm:px-6 py-3 bg-zinc-50 flex flex-wrap justify-between items-center gap-2 text-xs">
                  <span className="text-[#52525b]">
                    Showing 6 of {metrics.missingSystemCompany.length.toLocaleString()} live records missing System Company
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate('live', { liveMissingCompany: true })}
                    className="font-medium text-[#2d5c86] hover:text-[#111111] inline-flex items-center gap-1"
                  >
                    Filter in Live Terminals <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* Bottom Integrated Partner Strip */}
      {featuredPartners.length > 0 && (
        <section
          aria-label="Top integrated POS partners"
          className="bg-white border border-zinc-200 rounded-[20px] px-6 py-7 flex flex-wrap items-center justify-around gap-x-8 gap-y-4"
        >
          {featuredPartners.map((partner) => (
            <button
              key={partner}
              type="button"
              onClick={() => onNavigate('live', { liveVendor: partner })}
              title={`Filter Live Terminals by ${partner}`}
              className="text-[#9ca3af] hover:text-[#111111] text-base sm:text-lg font-semibold tracking-[0.02em] transition-colors"
            >
              {partner}
            </button>
          ))}
        </section>
      )}
    </div>
  );
}

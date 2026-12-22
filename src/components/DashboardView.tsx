import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarX,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  X,
} from 'lucide-react';
import { LiveTerminal, NavSection, UatTerminal, VendorInfo } from '../types/pos';
import {
  PeriodFilterValue,
  createDefaultPeriodFilter,
  extractAvailableYears,
  formatPeriodLabel,
  matchesPeriodFilter,
} from '../utils/dateFilter';
import { exportMonthlyReportToFile } from '../utils/excelSync';
import {
  calculateDaysPending,
  getAgingStatus,
  getTodayIsoDate,
  normalizeLiveMonthLabel,
} from '../utils/uatHelpers';
import { PeriodFilterControl } from './PeriodFilterControl';
import { MoodyBlueFlowBackdrop } from './MoodyBlueFlowBackdrop';

export interface MonthlySummaryRow {
  monthKey: string; // YYYY-MM
  monthLabel: string; // e.g. Dec 2026
  liveTotal: number;
  liveActive: number;
  livePending: number;
  liveInactive: number;
  uatIssued: number;
  uatReturned: number;
  topPosType: string;
  topSystemCompany: string;
  topLocation: string;
}

interface DashboardViewProps {
  uatTerminals: UatTerminal[];
  liveTerminals: LiveTerminal[];
  vendors: VendorInfo[];
  canExport?: boolean;
  onNotifyExport?: (message: string) => void;
  onNavigate: (
    section: NavSection,
    options?: {
      uatFilter?: 'All' | 'Pending > 1 Year' | 'No Install Date' | 'Returned';
      liveMissingCompany?: boolean;
      liveLocation?: string;
      livePosType?: string;
      liveVendor?: string;
      liveYear?: string;
      liveMonth?: string;
      editUatId?: string;
      editLiveId?: string;
    }
  ) => void;
}

type ActionQueueTab = 'gt1y' | 'missingDate' | 'missingCompany';
type BreakdownTab = 'systems' | 'branches';

const MONTH_ABBR_TO_NUM: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

function resolveMonthKey(isoDate: string | undefined, monthLabel?: string): string {
  const cleanIso = (isoDate ?? '').trim().replace(/\//g, '-');
  const ymd = cleanIso.match(/^(\d{4})-(\d{1,2})/);
  if (ymd) {
    const m = Number(ymd[2]);
    if (m >= 1 && m <= 12) {
      return `${ymd[1]}-${String(m).padStart(2, '0')}`;
    }
  }
  const normalized = normalizeLiveMonthLabel(monthLabel, isoDate);
  const labelMatch = normalized.match(/^([A-Za-z]{3})\s+(\d{4})$/);
  if (labelMatch) {
    const m = MONTH_ABBR_TO_NUM[labelMatch[1].toLowerCase()];
    if (m) return `${labelMatch[2]}-${m}`;
  }
  return '';
}

function formatMonthKeyLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-');
  if (!y || !m) return monthKey;
  const date = new Date(Number(y), Number(m) - 1, 1);
  if (Number.isNaN(date.getTime())) return monthKey;
  return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

function getTopItem(counts: Map<string, number>, fallback = '—'): string {
  let bestKey = '';
  let bestVal = 0;
  for (const [k, v] of counts.entries()) {
    if (v > bestVal) {
      bestVal = v;
      bestKey = k;
    }
  }
  return bestKey || fallback;
}

export function DashboardView({
  uatTerminals,
  liveTerminals,
  vendors,
  canExport = true,
  onNotifyExport,
  onNavigate,
}: DashboardViewProps) {
  const [actionTab, setActionTab] = useState<ActionQueueTab>('gt1y');
  const [hoveredYear, setHoveredYear] = useState<number | null>(null);
  const [periodFilter, setPeriodFilter] = useState<PeriodFilterValue>(() =>
    createDefaultPeriodFilter()
  );

  // Monthly Summary interactive preview state
  const monthlyAvailableYears = useMemo(
    () =>
      extractAvailableYears([
        ...liveTerminals.map((t) => t.integratedDate),
        ...liveTerminals.map((t) => normalizeLiveMonthLabel(t.month, t.integratedDate)),
        ...uatTerminals.map((u) => u.installDate),
      ]),
    [liveTerminals, uatTerminals]
  );

  const defaultMonthlyYear = useMemo(() => {
    const currentYear = getTodayIsoDate().slice(0, 4);
    if (
      liveTerminals.some((t) =>
        resolveMonthKey(t.integratedDate, t.month).startsWith(currentYear)
      )
    ) {
      return currentYear;
    }
    return monthlyAvailableYears[0] || '';
  }, [liveTerminals, monthlyAvailableYears]);

  const [monthlyYearFilter, setMonthlyYearFilter] = useState<string>(defaultMonthlyYear);
  const [monthlyLocationFilter, setMonthlyLocationFilter] = useState<string>('');
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>('');
  const [breakdownTab, setBreakdownTab] = useState<BreakdownTab>('systems');
  const [showAllMonths, setShowAllMonths] = useState(false);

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

    const years = [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026];
    const yearCounts = years.map((year) => ({
      year,
      count: liveTerminals.filter((l) => l.integratedDate?.startsWith(`${year}-`)).length,
    }));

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

  // Monthly Summary calculations
  const monthlyLocationOptions = useMemo(
    () => Array.from(new Set(liveTerminals.map((t) => t.location).filter(Boolean))).sort(),
    [liveTerminals]
  );

  const monthlyFilteredLive = useMemo(() => {
    return liveTerminals.filter((t) => {
      const mk = resolveMonthKey(t.integratedDate, t.month);
      if (monthlyYearFilter && !mk.startsWith(`${monthlyYearFilter}-`)) return false;
      if (monthlyLocationFilter && t.location !== monthlyLocationFilter) return false;
      return Boolean(mk);
    });
  }, [liveTerminals, monthlyYearFilter, monthlyLocationFilter]);

  const monthlyFilteredUat = useMemo(() => {
    if (monthlyLocationFilter) return [];
    return uatTerminals;
  }, [uatTerminals, monthlyLocationFilter]);

  const monthlyRows = useMemo<MonthlySummaryRow[]>(() => {
    const map = new Map<
      string,
      {
        liveTotal: number;
        liveActive: number;
        livePending: number;
        liveInactive: number;
        uatIssued: number;
        uatReturned: number;
        posCounts: Map<string, number>;
        systemCounts: Map<string, number>;
        locationCounts: Map<string, number>;
      }
    >();

    const ensureBucket = (mk: string) => {
      let bucket = map.get(mk);
      if (!bucket) {
        bucket = {
          liveTotal: 0,
          liveActive: 0,
          livePending: 0,
          liveInactive: 0,
          uatIssued: 0,
          uatReturned: 0,
          posCounts: new Map(),
          systemCounts: new Map(),
          locationCounts: new Map(),
        };
        map.set(mk, bucket);
      }
      return bucket;
    };

    for (const t of monthlyFilteredLive) {
      const mk = resolveMonthKey(t.integratedDate, t.month);
      if (!mk) continue;
      const b = ensureBucket(mk);
      b.liveTotal += 1;
      const status = (t.status || 'LIVE').toUpperCase();
      if (status === 'LIVE') b.liveActive += 1;
      else if (status === 'PENDING') b.livePending += 1;
      else b.liveInactive += 1;

      if (t.posType?.trim()) {
        b.posCounts.set(t.posType.trim(), (b.posCounts.get(t.posType.trim()) ?? 0) + 1);
      }
      if (t.systemCompany?.trim()) {
        b.systemCounts.set(
          t.systemCompany.trim(),
          (b.systemCounts.get(t.systemCompany.trim()) ?? 0) + 1
        );
      }
      if (t.location?.trim()) {
        b.locationCounts.set(t.location.trim(), (b.locationCounts.get(t.location.trim()) ?? 0) + 1);
      }
    }

    for (const u of monthlyFilteredUat) {
      const installMk = resolveMonthKey(u.installDate);
      if (installMk && (!monthlyYearFilter || installMk.startsWith(`${monthlyYearFilter}-`))) {
        ensureBucket(installMk).uatIssued += 1;
      }
      const returnMk = resolveMonthKey(u.returnDate);
      if (returnMk && (!monthlyYearFilter || returnMk.startsWith(`${monthlyYearFilter}-`))) {
        ensureBucket(returnMk).uatReturned += 1;
      }
    }

    return Array.from(map.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([mk, b]) => ({
        monthKey: mk,
        monthLabel: formatMonthKeyLabel(mk),
        liveTotal: b.liveTotal,
        liveActive: b.liveActive,
        livePending: b.livePending,
        liveInactive: b.liveInactive,
        uatIssued: b.uatIssued,
        uatReturned: b.uatReturned,
        topPosType: getTopItem(b.posCounts),
        topSystemCompany: getTopItem(b.systemCounts),
        topLocation: getTopItem(b.locationCounts),
      }));
  }, [monthlyFilteredLive, monthlyFilteredUat, monthlyYearFilter]);

  const activeSelectedMonth = useMemo(() => {
    if (!selectedMonthKey) return '';
    return monthlyRows.some((r) => r.monthKey === selectedMonthKey) ? selectedMonthKey : '';
  }, [selectedMonthKey, monthlyRows]);

  const chartRows = useMemo(() => {
    const chronological = [...monthlyRows].sort((a, b) => a.monthKey.localeCompare(b.monthKey));
    return chronological.slice(-12);
  }, [monthlyRows]);

  const maxChartLive = useMemo(
    () => Math.max(1, ...chartRows.map((r) => r.liveTotal)),
    [chartRows]
  );

  const monthlyStats = useMemo(() => {
    const totalLive = monthlyRows.reduce((sum, r) => sum + r.liveTotal, 0);
    const totalActive = monthlyRows.reduce((sum, r) => sum + r.liveActive, 0);
    const totalPending = monthlyRows.reduce((sum, r) => sum + r.livePending, 0);
    const totalInactive = monthlyRows.reduce((sum, r) => sum + r.liveInactive, 0);
    const totalUatIssued = monthlyRows.reduce((sum, r) => sum + r.uatIssued, 0);
    const totalUatReturned = monthlyRows.reduce((sum, r) => sum + r.uatReturned, 0);
    const activeMonthsCount = monthlyRows.filter((r) => r.liveTotal > 0).length;
    const avgPerMonth = activeMonthsCount > 0 ? Math.round(totalLive / activeMonthsCount) : 0;
    const peakMonth = monthlyRows.reduce<MonthlySummaryRow | null>(
      (best, cur) => (!best || cur.liveTotal > best.liveTotal ? cur : best),
      null
    );
    return {
      totalLive,
      totalActive,
      totalPending,
      totalInactive,
      totalUatIssued,
      totalUatReturned,
      activeMonthsCount,
      avgPerMonth,
      peakMonth,
    };
  }, [monthlyRows]);

  const detailLiveRows = useMemo(() => {
    if (!activeSelectedMonth) return monthlyFilteredLive;
    return monthlyFilteredLive.filter(
      (t) => resolveMonthKey(t.integratedDate, t.month) === activeSelectedMonth
    );
  }, [monthlyFilteredLive, activeSelectedMonth]);

  const systemBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of detailLiveRows) {
      const label = t.systemCompany?.trim() || 'Unassigned System Co.';
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
  }, [detailLiveRows]);

  const branchBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of detailLiveRows) {
      const code = t.branchCode?.trim();
      const name = t.branchName?.trim();
      const label = code && name ? `${code} — ${name}` : code || name || 'Unassigned Branch';
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
  }, [detailLiveRows]);

  const visibleMonthlyRows = useMemo(
    () => (showAllMonths ? monthlyRows : monthlyRows.slice(0, 6)),
    [monthlyRows, showAllMonths]
  );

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
  const monthlyScopeLabel = activeSelectedMonth
    ? formatMonthKeyLabel(activeSelectedMonth)
    : monthlyYearFilter
      ? `Year ${monthlyYearFilter}`
      : 'All Years';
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

  const activeBreakdownItems = breakdownTab === 'systems' ? systemBreakdown : branchBreakdown;
  const maxBreakdownCount = Math.max(1, ...activeBreakdownItems.map(([, c]) => c));

  return (
    <div className="space-y-6">
      {/* 1. Atmospheric Moody Blue Flow Hero Command + Overview KPIs */}
      <section
        aria-label="Operations overview and key metrics"
        className="hero-mesh relative overflow-hidden rounded-[22px] sm:rounded-[26px] p-5 sm:p-7 text-white"
      >
        <MoodyBlueFlowBackdrop variant="hero" />
        <div className="relative z-10">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 sm:gap-6 mb-6 sm:mb-7">
          <div className="max-w-xl">
            <h1 className="text-2xl sm:text-[38px] font-semibold leading-[1.12] tracking-[-0.03em] text-white text-balance">
              POS Integration &amp; UAT Command
            </h1>
            <p className="mt-2.5 text-sm sm:text-[15px] leading-relaxed text-[#E2EFF6]/95 max-w-md">
              Executive fleet preview combining live deployments, monthly summary trends, and
              pending UAT follow-ups in one view.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('uat', { uatFilter: 'All' })}
                className="min-h-[40px] px-5 py-2 rounded-full bg-white/95 text-[#1c4e75] text-xs sm:text-sm font-semibold shadow-[0_10px_28px_rgba(28,78,117,0.22),inset_0_1px_0_rgba(255,255,255,1)] hover:bg-white hover:-translate-y-px transition-all whitespace-nowrap"
              >
                Open UAT
              </button>
              <button
                type="button"
                onClick={() => onNavigate('live')}
                className="min-h-[40px] px-5 py-2 rounded-full bg-white/18 backdrop-blur-xl hover:bg-white/28 text-white text-xs sm:text-sm font-medium transition-all whitespace-nowrap"
              >
                Inspect Live Terminals
              </button>
            </div>
          </div>

          <div className="glass-surface-strong text-[#12334f] dark:text-[#e6f1fa] rounded-[20px] px-4 py-3.5 flex flex-col gap-2 lg:items-end max-w-full overflow-hidden">
            <div className="text-xs text-[#436a89] dark:text-[#8db2cf] flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-[#12334f] dark:text-[#e6f1fa]">Overview Scope:</span>
              <span className="font-semibold text-[#2c6f9e] dark:text-[#7bc0ed]">{activePeriodLabel}</span>
              {periodFilter.mode !== 'all' && (
                <span className="text-[#436a89]/85 dark:text-[#8db2cf]/85 hidden sm:inline">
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

        {/* 6-Card Liquid Glass KPI Strip */}
        <div className="cards-scroller flex gap-3 overflow-x-auto pb-1 -mx-1 px-1 md:mx-0 md:px-0 md:pb-0 md:grid md:grid-cols-3 xl:grid-cols-6 md:gap-3.5 md:overflow-visible">
          {kpiCards.map((card) => {
            const valueColor =
              card.tone === 'red'
                ? 'text-red-600 dark:text-red-400'
                : card.tone === 'amber'
                  ? 'text-amber-600 dark:text-amber-400'
                  : card.tone === 'green'
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : card.tone === 'steel'
                      ? 'text-[#2c6f9e] dark:text-[#7bc0ed]'
                      : 'text-[#12334f] dark:text-[#e6f1fa]';

            return (
              <button
                key={card.label}
                type="button"
                onClick={card.onClick}
                className="glass-kpi-tile flex-[0_0_68%] sm:flex-[0_0_44%] md:flex-initial min-h-[132px] sm:min-h-[146px] text-left text-[#12334f] dark:text-[#e6f1fa] rounded-[20px] p-4 sm:p-5 flex flex-col justify-between hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8DBEDC]"
              >
                <div
                  className={`text-[30px] sm:text-[34px] leading-none font-semibold tracking-[-0.03em] tabular-nums ${valueColor}`}
                >
                  {card.value.toLocaleString()}
                </div>
                <div className="pt-3 sm:pt-4">
                  <div className="text-[13px] font-semibold text-[#12334f] dark:text-[#e6f1fa] truncate">{card.label}</div>
                  <div className="mt-0.5 text-xs text-[#436a89] dark:text-[#8db2cf] truncate">{card.sub}</div>
                </div>
              </button>
            );
          })}
        </div>
        </div>
      </section>

      {/* 2. Combined Monthly POS Summary & Interactive Preview Workspace */}
      <section
        aria-label="Monthly POS summary and preview"
        className="glass-surface rounded-[20px] overflow-hidden"
      >
        {/* Header & Controls */}
        <div className="px-4 sm:px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[#111111] dark:text-[#e6f1fa]">Monthly POS Summary</h2>
            <p className="text-xs text-[#52525b] dark:text-[#9cbcd4] mt-0.5 flex flex-wrap items-center gap-1.5">
              <span>{monthlyScopeLabel}</span>
              <span aria-hidden="true">&middot;</span>
              <span>{monthlyLocationFilter || 'All Locations'}</span>
              <span aria-hidden="true">&middot;</span>
              <span className="tabular-nums">
                {monthlyRows.length} month{monthlyRows.length === 1 ? '' : 's'}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={monthlyYearFilter}
              onChange={(e) => {
                setMonthlyYearFilter(e.target.value);
                setSelectedMonthKey('');
              }}
              aria-label="Filter monthly summary by year"
              className="min-h-[36px] rounded-full px-3.5 py-1.5 text-xs font-medium bg-white/85 dark:bg-[#102d48]/82 hover:bg-white dark:hover:bg-[#163a5c] backdrop-blur-sm shadow-xs text-[#111111] dark:text-[#e6f1fa] tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
            >
              <option value="">All Years</option>
              {monthlyAvailableYears.map((y) => (
                <option key={y} value={y}>
                  Year {y}
                </option>
              ))}
            </select>

            <select
              value={monthlyLocationFilter}
              onChange={(e) => setMonthlyLocationFilter(e.target.value)}
              aria-label="Filter monthly summary by location"
              className="min-h-[36px] rounded-full px-3.5 py-1.5 text-xs font-medium bg-white/85 dark:bg-[#102d48]/82 hover:bg-white dark:hover:bg-[#163a5c] backdrop-blur-sm shadow-xs text-zinc-700 dark:text-[#bdd5e7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
            >
              <option value="">All Locations</option>
              {monthlyLocationOptions.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>

            {(activeSelectedMonth || monthlyLocationFilter || monthlyYearFilter !== '') && (
              <button
                type="button"
                onClick={() => {
                  setSelectedMonthKey('');
                  setMonthlyLocationFilter('');
                  setMonthlyYearFilter('');
                }}
                className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-zinc-600 dark:text-[#9cbcd4] hover:text-[#111111] dark:hover:text-white rounded-full hover:bg-white/60 dark:hover:bg-white/[0.08] whitespace-nowrap"
              >
                <X className="h-3.5 w-3.5" />
                All History
              </button>
            )}

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={!canExport}
                onClick={() => {
                  if (!canExport) return;
                  exportMonthlyReportToFile(monthlyRows, 'csv');
                  onNotifyExport?.(`Exported ${monthlyRows.length} monthly summary rows to CSV.`);
                }}
                title={
                  canExport ? 'Export summary to CSV' : 'Admin only — operators cannot export data'
                }
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] bg-white/85 dark:bg-[#102d48]/82 backdrop-blur-sm shadow-xs rounded-full hover:bg-white dark:hover:bg-[#163a5c] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white/85 dark:disabled:hover:bg-[#102d48]/82 whitespace-nowrap transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                CSV
              </button>
              <button
                type="button"
                disabled={!canExport}
                onClick={() => {
                  if (!canExport) return;
                  exportMonthlyReportToFile(monthlyRows, 'xlsx');
                  onNotifyExport?.(
                    `Exported ${monthlyRows.length} monthly summary rows to Excel (.xlsx).`
                  );
                }}
                title={
                  canExport
                    ? 'Export summary to XLSX'
                    : 'Admin only — operators cannot export data'
                }
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] bg-white/85 dark:bg-[#102d48]/82 backdrop-blur-sm shadow-xs rounded-full hover:bg-white dark:hover:bg-[#163a5c] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white/85 dark:disabled:hover:bg-[#102d48]/82 whitespace-nowrap transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                XLSX
              </button>
            </div>
          </div>
        </div>

        {/* Unified 4-Metric Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 bg-white/35 dark:bg-white/[0.035] divide-y lg:divide-y-0 divide-x divide-[#4893C6]/[0.08]">
          <div className="p-4 sm:px-6 sm:py-4">
            <p className="text-xs font-medium text-[#52525b] dark:text-[#9cbcd4]">
              Live Deployed ({monthlyYearFilter || 'All'})
            </p>
            <p className="mt-1.5 text-2xl font-semibold text-[#111111] dark:text-[#e6f1fa] tabular-nums tracking-[-0.02em]">
              {monthlyStats.totalLive.toLocaleString()}
            </p>
            <p className="mt-1 text-[11px] text-zinc-500 dark:text-[#82a6c4] tabular-nums">
              {monthlyStats.totalActive.toLocaleString()} Live &middot;{' '}
              {monthlyStats.totalPending.toLocaleString()} Pending &middot;{' '}
              {monthlyStats.totalInactive.toLocaleString()} Inactive
            </p>
          </div>

          <div className="p-4 sm:px-6 sm:py-4">
            <p className="text-xs font-medium text-[#52525b] dark:text-[#9cbcd4]">Monthly Run Rate</p>
            <p className="mt-1.5 text-2xl font-semibold text-[#2d5c86] dark:text-[#7bc0ed] tabular-nums tracking-[-0.02em]">
              {monthlyStats.avgPerMonth.toLocaleString()}
            </p>
            <p className="mt-1 text-[11px] text-zinc-500 dark:text-[#82a6c4] tabular-nums">
              Avg / month across {monthlyStats.activeMonthsCount} active months
            </p>
          </div>

          <div className="p-4 sm:px-6 sm:py-4">
            <p className="text-xs font-medium text-[#52525b] dark:text-[#9cbcd4]">Peak Deployment Month</p>
            <p className="mt-1.5 text-2xl font-semibold text-[#111111] dark:text-[#e6f1fa] tabular-nums tracking-[-0.02em]">
              {monthlyStats.peakMonth && monthlyStats.peakMonth.liveTotal > 0
                ? monthlyStats.peakMonth.monthLabel
                : '—'}
            </p>
            <p className="mt-1 text-[11px] text-zinc-500 dark:text-[#82a6c4] tabular-nums">
              {monthlyStats.peakMonth && monthlyStats.peakMonth.liveTotal > 0
                ? `${monthlyStats.peakMonth.liveTotal.toLocaleString()} Live deployed`
                : 'No deployments in range'}
            </p>
          </div>

          <div className="p-4 sm:px-6 sm:py-4">
            <p className="text-xs font-medium text-[#52525b] dark:text-[#9cbcd4]">
              UAT Movement ({monthlyYearFilter || 'All'})
            </p>
            <p className="mt-1.5 text-2xl font-semibold text-[#111111] dark:text-[#e6f1fa] tabular-nums tracking-[-0.02em]">
              {monthlyStats.totalUatIssued.toLocaleString()}
            </p>
            <p className="mt-1 text-[11px] text-zinc-500 dark:text-[#82a6c4] tabular-nums">
              Issued &middot; {monthlyStats.totalUatReturned.toLocaleString()} Returned to Stock
            </p>
          </div>
        </div>

        {/* Interactive Chart + Focused Breakdown Split */}
        <div className="grid grid-cols-1 xl:grid-cols-12">
          {/* Monthly Live Deployment Bar Chart */}
          <div className="xl:col-span-7 p-4 sm:p-6 flex flex-col justify-between">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-sm font-semibold text-[#111111] dark:text-[#e6f1fa]">
                  Monthly Live Deployment Trend
                </h3>
                <p className="text-xs text-[#52525b] dark:text-[#9cbcd4] mt-0.5">
                  Tap any month bar to preview its System Companies &amp; Branches
                </p>
              </div>
              {activeSelectedMonth && (
                <button
                  type="button"
                  onClick={() => setSelectedMonthKey('')}
                  className="text-xs font-medium text-[#2d5c86] dark:text-[#7bc0ed] hover:underline whitespace-nowrap"
                >
                  Clear focus ({formatMonthKeyLabel(activeSelectedMonth)})
                </button>
              )}
            </div>

            {chartRows.length > 0 ? (
              <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-12 gap-1.5 sm:gap-2 items-end pt-2">
                {chartRows.map((row) => {
                  const heightPct = Math.max(8, Math.round((row.liveTotal / maxChartLive) * 100));
                  const isSelected = activeSelectedMonth === row.monthKey;
                  return (
                    <button
                      key={row.monthKey}
                      type="button"
                      onClick={() =>
                        setSelectedMonthKey((prev) => (prev === row.monthKey ? '' : row.monthKey))
                      }
                      className={`group flex flex-col items-center gap-1.5 py-2 px-1 rounded-xl transition-colors ${
                        isSelected ? 'bg-[#8DBEDC]/28' : 'hover:bg-white/60 dark:hover:bg-white/[0.08]'
                      }`}
                      title={`${row.monthLabel}: ${row.liveTotal} Live terminals`}
                    >
                      <span
                        className={`text-[11px] font-medium tabular-nums ${
                          isSelected ? 'text-[#2c6f9e] dark:text-[#7bc0ed] font-semibold' : 'text-[#436a89] dark:text-[#8db2cf]'
                        }`}
                      >
                        {row.liveTotal}
                      </span>
                      <div className="w-full h-32 flex items-end justify-center">
                        <div
                          className={`w-5 sm:w-6 rounded-t-lg transition-all ${
                            isSelected
                              ? 'bg-gradient-to-t from-[#2c6f9e] to-[#4893C6] shadow-[0_6px_16px_rgba(72,147,198,0.34)]'
                              : 'bg-gradient-to-t from-[#4893C6] to-[#8DBEDC] group-hover:from-[#2c6f9e] group-hover:to-[#4893C6]'
                          }`}
                          style={{ height: `${row.liveTotal === 0 ? 4 : heightPct}%` }}
                        />
                      </div>
                      <span
                        className={`text-[11px] whitespace-nowrap tabular-nums ${
                          isSelected ? 'font-semibold text-[#2c6f9e] dark:text-[#7bc0ed]' : 'text-[#436a89] dark:text-[#8db2cf]'
                        }`}
                      >
                        {row.monthLabel.split(' ')[0]}
                        {!monthlyYearFilter ? ` '${row.monthKey.slice(2, 4)}` : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="py-12 text-center text-xs text-[#52525b] dark:text-[#9cbcd4]">
                No monthly live deployment activity found for the selected filter.
              </div>
            )}
          </div>

          {/* Focused Period Breakdown (System Companies / Top Branches Toggle) */}
          <div className="xl:col-span-5 p-4 sm:p-6 flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-[#111111] dark:text-[#e6f1fa] truncate">
                  {breakdownTab === 'systems' ? 'System Companies' : 'Top Branches'} (
                  {monthlyScopeLabel})
                </h3>
                <p className="text-xs text-[#52525b] dark:text-[#9cbcd4] tabular-nums mt-0.5">
                  {detailLiveRows.length.toLocaleString()} live terminals in focus
                </p>
              </div>

              <div className="flex items-center gap-1 p-1 bg-[#B7D7EA]/45 dark:bg-white/[0.07] backdrop-blur-sm rounded-full shrink-0">
                <button
                  type="button"
                  onClick={() => setBreakdownTab('systems')}
                  className={`px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
                    breakdownTab === 'systems'
                      ? 'bg-gradient-to-r from-[#4893C6] to-[#3478a8] text-white shadow-[0_4px_12px_rgba(72,147,198,0.28)]'
                      : 'text-[#436a89] dark:text-[#8db2cf] hover:text-[#12334f] dark:hover:text-white'
                  }`}
                >
                  Systems
                </button>
                <button
                  type="button"
                  onClick={() => setBreakdownTab('branches')}
                  className={`px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
                    breakdownTab === 'branches'
                      ? 'bg-gradient-to-r from-[#4893C6] to-[#3478a8] text-white shadow-[0_4px_12px_rgba(72,147,198,0.28)]'
                      : 'text-[#436a89] dark:text-[#8db2cf] hover:text-[#12334f] dark:hover:text-white'
                  }`}
                >
                  Branches
                </button>
              </div>
            </div>

            {activeBreakdownItems.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#436a89] dark:text-[#8db2cf]">
                No deployments in this period.
              </div>
            ) : (
              <div className="space-y-2.5 flex-1">
                {activeBreakdownItems.map(([label, count]) => {
                  const sharePct =
                    detailLiveRows.length > 0
                      ? Math.round((count / detailLiveRows.length) * 100)
                      : 0;
                  const barPct = Math.max(5, Math.round((count / maxBreakdownCount) * 100));
                  return (
                    <div key={label} className="space-y-1">
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span className="font-medium text-[#12334f] dark:text-[#e6f1fa] truncate">{label}</span>
                        <span className="text-[#436a89] dark:text-[#8db2cf] tabular-nums shrink-0">
                          <span className="font-semibold text-[#12334f] dark:text-[#e6f1fa]">
                            {count.toLocaleString()}
                          </span>{' '}
                          ({sharePct}%)
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-[#E2EFF6] dark:bg-[#143758] rounded-full overflow-hidden">
                        <div
                          style={{ width: `${barPct}%` }}
                          className="h-full bg-gradient-to-r from-[#4893C6] to-[#8DBEDC] rounded-full"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Monthly POS Summary Table (Desktop) & Cards (Mobile) */}
        <div>
          {/* Mobile Cards (< md) */}
          <div className="md:hidden divide-y divide-slate-200/60">
            {visibleMonthlyRows.map((row) => {
              const isSelected = activeSelectedMonth === row.monthKey;
              return (
                <div
                  key={`card-${row.monthKey}`}
                  onClick={() =>
                    setSelectedMonthKey((prev) => (prev === row.monthKey ? '' : row.monthKey))
                  }
                  className={`p-4 space-y-2.5 transition-colors ${
                    isSelected ? 'bg-[#2d5c86]/10 dark:bg-[#4893C6]/18' : 'bg-white/35 dark:bg-white/[0.035]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="text-sm font-semibold text-[#111111] dark:text-[#e6f1fa]">{row.monthLabel}</h4>
                      <p className="text-[11px] text-zinc-500 dark:text-[#82a6c4] truncate">
                        {row.topSystemCompany !== '—' ? row.topSystemCompany : row.topPosType}{' '}
                        &middot; {row.topLocation}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-lg font-semibold text-[#111111] dark:text-[#e6f1fa] tabular-nums">
                        {row.liveTotal.toLocaleString()}
                      </span>
                      <span className="block text-[10px] text-zinc-500 dark:text-[#82a6c4]">Live added</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-2 text-center bg-white/70 dark:bg-[#102d48]/66 rounded-xl p-2 text-xs tabular-nums">
                    <div>
                      <span className="block font-semibold text-emerald-700 dark:text-emerald-300">
                        {row.liveActive}
                      </span>
                      <span className="text-[10px] text-zinc-500 dark:text-[#82a6c4]">Live</span>
                    </div>
                    <div>
                      <span className="block font-semibold text-amber-700 dark:text-amber-300">{row.livePending}</span>
                      <span className="text-[10px] text-zinc-500 dark:text-[#82a6c4]">Pending</span>
                    </div>
                    <div>
                      <span className="block font-semibold text-zinc-700 dark:text-[#bdd5e7]">{row.uatIssued}</span>
                      <span className="text-[10px] text-zinc-500 dark:text-[#82a6c4]">UAT Out</span>
                    </div>
                    <div>
                      <span className="block font-semibold text-zinc-700 dark:text-[#bdd5e7]">{row.uatReturned}</span>
                      <span className="text-[10px] text-zinc-500 dark:text-[#82a6c4]">UAT Ret</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-[11px] text-zinc-500 dark:text-[#82a6c4] truncate">
                      Top: {row.topPosType}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onNavigate('live', { liveMonth: row.monthKey });
                      }}
                      className="min-h-[34px] inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium text-[#2d5c86] dark:text-[#7bc0ed] bg-[#2d5c86]/10 dark:bg-[#4893C6]/18"
                    >
                      View Live
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              );
            })}
            {monthlyRows.length === 0 && (
              <div className="py-10 px-4 text-center text-sm text-[#52525b] dark:text-[#9cbcd4]">
                No monthly terminal activity found for the selected filter.
              </div>
            )}
          </div>

          {/* Desktop Table (md+) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-white/65 dark:bg-[#102d48]/60 backdrop-blur-sm border-b border-slate-900/[0.06] dark:border-white/[0.07] text-zinc-600 dark:text-[#9cbcd4] font-semibold">
                  <th className="py-2.5 px-4 whitespace-nowrap">Month</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">Live Added</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">LIVE</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">PENDING</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">INACTIVE</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">UAT Issued</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">UAT Returned</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Top POS Type</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Top System Co.</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Top Location</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">Open</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/[0.05] dark:divide-white/[0.06]">
                {visibleMonthlyRows.map((row) => {
                  const isSelected = activeSelectedMonth === row.monthKey;
                  return (
                    <tr
                      key={row.monthKey}
                      onClick={() =>
                        setSelectedMonthKey((prev) => (prev === row.monthKey ? '' : row.monthKey))
                      }
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-[#2d5c86]/10 dark:bg-[#4893C6]/18' : 'hover:bg-white/60 dark:hover:bg-white/[0.08]'
                      }`}
                    >
                      <td className="py-2.5 px-4 font-semibold text-[#111111] dark:text-[#e6f1fa] whitespace-nowrap">
                        {row.monthLabel}
                      </td>
                      <td className="py-2.5 px-4 text-right font-semibold text-[#111111] dark:text-[#e6f1fa] tabular-nums">
                        {row.liveTotal.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 text-right text-emerald-700 dark:text-emerald-300 font-medium tabular-nums">
                        {row.liveActive.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 text-right text-amber-700 dark:text-amber-300 font-medium tabular-nums">
                        {row.livePending.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 text-right text-red-700 dark:text-red-300 font-medium tabular-nums">
                        {row.liveInactive.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 text-right text-zinc-700 dark:text-[#bdd5e7] tabular-nums">
                        {row.uatIssued.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 text-right text-zinc-700 dark:text-[#bdd5e7] tabular-nums">
                        {row.uatReturned.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap text-zinc-700 dark:text-[#bdd5e7]">
                        {row.topPosType}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap text-zinc-700 dark:text-[#bdd5e7]">
                        {row.topSystemCompany}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap text-zinc-600 dark:text-[#9cbcd4]">
                        {row.topLocation}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onNavigate('live', { liveMonth: row.monthKey });
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium text-[#2d5c86] dark:text-[#7bc0ed] hover:bg-[#2d5c86]/10 dark:hover:bg-[#4893C6]/24 transition-colors"
                        >
                          View Live
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      </td>
                    </tr>
                  );
                })}

                {monthlyRows.length === 0 && (
                  <tr>
                    <td colSpan={11} className="py-10 text-center text-sm text-[#52525b] dark:text-[#9cbcd4]">
                      No monthly terminal activity found for the selected filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {monthlyRows.length > 6 && (
            <div className="px-4 sm:px-6 py-3 bg-white/45 dark:bg-white/[0.05] flex items-center justify-between gap-2 text-xs">
              <span className="text-[#52525b] dark:text-[#9cbcd4] tabular-nums">
                Showing {visibleMonthlyRows.length} of {monthlyRows.length} months
              </span>
              <button
                type="button"
                onClick={() => setShowAllMonths((v) => !v)}
                className="inline-flex items-center gap-1 font-medium text-[#2d5c86] dark:text-[#7bc0ed] hover:text-[#111111] dark:hover:text-white whitespace-nowrap"
              >
                {showAllMonths ? (
                  <>
                    Show latest 6 <ChevronUp className="h-3.5 w-3.5" />
                  </>
                ) : (
                  <>
                    Show all {monthlyRows.length} months <ChevronDown className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </section>

      {/* 3. Multi-Year Trend & Fleet Breakdown Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Yearly Integrations Trend (2017–2026) */}
        <section className="xl:col-span-6 glass-surface rounded-[20px] p-4 sm:p-6 flex flex-col justify-between">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4 sm:mb-5">
            <div>
              <h2 className="text-base font-semibold text-[#111111] dark:text-[#e6f1fa]">
                Yearly Live Integrations (2017–2026)
              </h2>
              <p className="text-xs text-[#52525b] dark:text-[#9cbcd4] mt-0.5">
                Annual terminal deployments totaling{' '}
                <span className="font-medium text-[#111111] dark:text-[#e6f1fa] tabular-nums">
                  {metrics.allLiveTotal.toLocaleString()}
                </span>{' '}
                records &middot; Tap any year to filter
              </p>
            </div>
            <div className="text-xs text-[#52525b] dark:text-[#9cbcd4] tabular-nums">
              2026 YTD:{' '}
              <span className="font-semibold text-[#2d5c86] dark:text-[#7bc0ed]">
                {metrics.ytd2026.toLocaleString()}
              </span>
            </div>
          </div>

          <div className="h-44 sm:h-52 flex items-end gap-1.5 sm:gap-2.5 pt-4 pb-1">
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
                    className={`text-[10px] sm:text-[11px] font-medium tabular-nums mb-1 transition-colors ${
                      isHighlighted || isHovered
                        ? 'text-[#2d5c86] dark:text-[#7bc0ed] font-semibold'
                        : 'text-zinc-500 dark:text-[#82a6c4]'
                    }`}
                  >
                    {item.count}
                  </div>
                  <div className="w-full flex-1 flex items-end">
                    <div
                      style={{ height: `${heightPct}%` }}
                      className={`w-full rounded-t-lg transition-all ${
                        isHighlighted
                          ? 'bg-gradient-to-t from-[#2c6f9e] to-[#4893C6] shadow-[0_6px_16px_rgba(72,147,198,0.32)]'
                          : 'bg-[#B7D7EA]/75 group-hover:bg-gradient-to-t group-hover:from-[#4893C6] group-hover:to-[#8DBEDC]'
                      }`}
                    />
                  </div>
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2.5 pt-2">
            {metrics.yearCounts.map((item) => (
              <div
                key={item.year}
                className={`flex-1 min-w-0 text-center text-[11px] sm:text-xs tabular-nums ${
                  item.year === activeYearHighlight
                    ? 'font-semibold text-[#2c6f9e] dark:text-[#7bc0ed]'
                    : 'text-[#436a89] dark:text-[#8db2cf]'
                }`}
              >
                <span className="sm:hidden">&apos;{String(item.year).slice(2)}</span>
                <span className="hidden sm:inline">{item.year}</span>
              </div>
            ))}
          </div>
        </section>

        {/* POS Model Breakdown */}
        <section className="xl:col-span-3 glass-surface rounded-[20px] p-5 sm:p-6">
          <div className="flex items-baseline justify-between mb-4">
            <h2 className="text-base font-semibold text-[#12334f] dark:text-[#e6f1fa]">POS Models</h2>
            <span className="text-xs text-[#436a89] dark:text-[#8db2cf]">{activePeriodLabel}</span>
          </div>
          <div className="space-y-3">
            {metrics.modelCounts.map((model, i) => {
              const pct =
                metrics.totalLive > 0 ? Math.round((model.count / metrics.totalLive) * 100) : 0;
              const barColors = [
                'bg-[#4893C6]',
                'bg-[#2c6f9e]',
                'bg-[#8DBEDC]',
                'bg-[#6d99b8]',
                'bg-[#B7D7EA]',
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
                  className="w-full text-left group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4893C6] rounded"
                >
                  <div className="flex items-center justify-between text-xs mb-1 gap-2">
                    <span className="font-medium text-[#12334f] dark:text-[#e6f1fa] group-hover:text-[#2c6f9e] dark:group-hover:text-[#8ec6ec] transition-colors truncate">
                      {model.name}
                    </span>
                    <span className="tabular-nums text-[#436a89] dark:text-[#8db2cf] shrink-0">
                      <span className="font-semibold text-[#12334f] dark:text-[#e6f1fa]">
                        {model.count.toLocaleString()}
                      </span>{' '}
                      ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full bg-[#E2EFF6] dark:bg-[#143758] rounded-full overflow-hidden">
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
        <section className="xl:col-span-3 glass-surface rounded-[20px] p-5 sm:p-6">
          <div className="flex items-baseline justify-between mb-4">
            <h2 className="text-base font-semibold text-[#12334f] dark:text-[#e6f1fa]">Top Locations</h2>
            <span className="text-xs text-[#436a89] dark:text-[#8db2cf]">Live fleet</span>
          </div>
          <div className="space-y-2.5">
            {metrics.locationCounts.map((loc) => {
              const widthPct = Math.max(4, Math.round((loc.count / maxLocationCount) * 100));
              return (
                <button
                  key={loc.location}
                  type="button"
                  onClick={() => onNavigate('live', { liveLocation: loc.location })}
                  className="w-full flex items-center gap-2.5 text-xs group hover:bg-white/60 dark:hover:bg-white/[0.08] py-1 px-1.5 -mx-1.5 rounded transition-colors"
                >
                  <span className="w-24 shrink-0 text-left font-medium text-[#12334f] dark:text-[#e6f1fa] group-hover:text-[#2c6f9e] dark:group-hover:text-[#8ec6ec] truncate">
                    {loc.location}
                  </span>
                  <div className="flex-1 h-2 bg-[#E2EFF6] dark:bg-[#143758] rounded-full overflow-hidden">
                    <div
                      style={{ width: `${widthPct}%` }}
                      className="h-full bg-gradient-to-r from-[#4893C6] to-[#8DBEDC] rounded-full"
                    />
                  </div>
                  <span className="w-10 text-right tabular-nums font-semibold text-[#12334f] dark:text-[#e6f1fa] shrink-0">
                    {loc.count.toLocaleString()}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* 4. Needs Action Today Panel */}
      <section className="glass-surface rounded-[20px] overflow-hidden">
        <div className="px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#111111] dark:text-[#e6f1fa]">Needs Action Today</h2>
            <p className="text-xs text-[#52525b] dark:text-[#9cbcd4] mt-0.5">
              High-priority data gaps and aging UAT devices requiring team follow-up
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#B7D7EA]/45 dark:bg-white/[0.07] backdrop-blur-sm rounded-full max-w-full overflow-x-auto cards-scroller flex-nowrap">
            <button
              type="button"
              onClick={() => setActionTab('gt1y')}
              className={`min-h-[34px] px-3.5 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap shrink-0 ${
                actionTab === 'gt1y'
                  ? 'bg-gradient-to-r from-[#4893C6] to-[#3478a8] text-white shadow-[0_4px_12px_rgba(72,147,198,0.28)]'
                  : 'text-[#436a89] dark:text-[#8db2cf] hover:text-[#12334f] dark:hover:text-white'
              }`}
            >
              UAT &gt; 1 Year ({metrics.pendingGt1Y.length})
            </button>
            <button
              type="button"
              onClick={() => setActionTab('missingDate')}
              className={`min-h-[34px] px-3.5 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap shrink-0 ${
                actionTab === 'missingDate'
                  ? 'bg-gradient-to-r from-[#4893C6] to-[#3478a8] text-white shadow-[0_4px_12px_rgba(72,147,198,0.28)]'
                  : 'text-[#436a89] dark:text-[#8db2cf] hover:text-[#12334f] dark:hover:text-white'
              }`}
            >
              Missing Install Date ({metrics.missingInstallDate.length})
            </button>
            <button
              type="button"
              onClick={() => setActionTab('missingCompany')}
              className={`min-h-[34px] px-3.5 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap shrink-0 ${
                actionTab === 'missingCompany'
                  ? 'bg-gradient-to-r from-[#4893C6] to-[#3478a8] text-white shadow-[0_4px_12px_rgba(72,147,198,0.28)]'
                  : 'text-[#436a89] dark:text-[#8db2cf] hover:text-[#12334f] dark:hover:text-white'
              }`}
            >
              Missing System Co. ({metrics.missingSystemCompany.length.toLocaleString()})
            </button>
          </div>
        </div>

        <div className="divide-y divide-slate-900/[0.05] dark:divide-white/[0.06]">
          {actionTab === 'gt1y' && (
            <>
              {metrics.pendingGt1Y.slice(0, 6).map((item) => {
                const days = calculateDaysPending(item.installDate, item.returnDate);
                return (
                  <div
                    key={item.id}
                    className="px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 hover:bg-white/60 dark:hover:bg-white/[0.08] transition-colors"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <Clock className="h-4 w-4 text-red-600 dark:text-red-400 mt-0.5 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-[#111111] dark:text-[#e6f1fa] truncate">
                          {item.terminalName}
                        </div>
                        <div className="text-xs text-[#52525b] dark:text-[#9cbcd4] flex flex-wrap items-center gap-1.5 mt-0.5">
                          <span className="font-mono tabular-nums text-zinc-700 dark:text-[#bdd5e7]">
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
                      <span className="text-xs font-medium text-red-700 dark:text-red-300 tabular-nums">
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
                        className="min-h-[36px] text-xs font-medium text-[#2d5c86] dark:text-[#7bc0ed] hover:text-[#111111] dark:hover:text-white inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        Resolve <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
              {metrics.pendingGt1Y.length === 0 && (
                <div className="px-5 py-8 text-center text-sm text-[#52525b] dark:text-[#9cbcd4]">
                  No UAT devices are pending over 1 year.
                </div>
              )}
              {metrics.pendingGt1Y.length > 0 && (
                <div className="px-4 sm:px-6 py-3 bg-white/45 dark:bg-white/[0.05] flex flex-wrap justify-between items-center gap-2 text-xs">
                  <span className="text-[#52525b] dark:text-[#9cbcd4]">
                    Showing 6 of {metrics.pendingGt1Y.length} overdue UAT terminals
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate('uat', { uatFilter: 'Pending > 1 Year' })}
                    className="font-medium text-[#2d5c86] dark:text-[#7bc0ed] hover:text-[#111111] dark:hover:text-white inline-flex items-center gap-1"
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
                  className="px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 hover:bg-white/60 dark:hover:bg-white/[0.08] transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <CalendarX className="h-4 w-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#111111] dark:text-[#e6f1fa] truncate">
                        {item.terminalName}
                      </div>
                      <div className="text-xs text-[#52525b] dark:text-[#9cbcd4] flex flex-wrap items-center gap-1.5 mt-0.5">
                        <span className="font-mono tabular-nums text-zinc-700 dark:text-[#bdd5e7]">
                          {item.serialNumber}
                        </span>
                        <span aria-hidden="true">&middot;</span>
                        <span>{item.systemName || 'No System'}</span>
                        <span aria-hidden="true">&middot;</span>
                        <span>Installer: {item.installBy || 'Missing Install By'}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between sm:justify-end gap-3 pl-7 sm:pl-0 shrink-0">
                    <span className="text-xs font-medium text-amber-700 dark:text-amber-300">No Install Date</span>
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate('uat', {
                          uatFilter: 'No Install Date',
                          editUatId: item.id,
                        })
                      }
                      className="min-h-[36px] text-xs font-medium text-[#2d5c86] dark:text-[#7bc0ed] hover:text-[#111111] dark:hover:text-white inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      Add Date <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              {metrics.missingInstallDate.length === 0 && (
                <div className="px-5 py-8 text-center text-sm text-[#52525b] dark:text-[#9cbcd4]">
                  All active UAT terminals have an install date recorded.
                </div>
              )}
              {metrics.missingInstallDate.length > 0 && (
                <div className="px-4 sm:px-6 py-3 bg-white/45 dark:bg-white/[0.05] flex flex-wrap justify-between items-center gap-2 text-xs">
                  <span className="text-[#52525b] dark:text-[#9cbcd4]">
                    Showing 6 of {metrics.missingInstallDate.length} UAT rows missing install date
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate('uat', { uatFilter: 'No Install Date' })}
                    className="font-medium text-[#2d5c86] dark:text-[#7bc0ed] hover:text-[#111111] dark:hover:text-white inline-flex items-center gap-1"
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
                  className="px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 hover:bg-white/60 dark:hover:bg-white/[0.08] transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#111111] dark:text-[#e6f1fa] truncate">
                        {item.outletName}
                      </div>
                      <div className="text-xs text-[#52525b] dark:text-[#9cbcd4] flex flex-wrap items-center gap-1.5 mt-0.5">
                        <span className="font-mono tabular-nums text-zinc-700 dark:text-[#bdd5e7]">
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
                    <span className="text-xs font-medium text-amber-700 dark:text-amber-300">Missing System Co.</span>
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate('live', {
                          liveMissingCompany: true,
                          editLiveId: item.id,
                        })
                      }
                      className="min-h-[36px] text-xs font-medium text-[#2d5c86] dark:text-[#7bc0ed] hover:text-[#111111] dark:hover:text-white inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      Assign System <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              {metrics.missingSystemCompany.length === 0 && (
                <div className="px-5 py-8 text-center text-sm text-[#52525b] dark:text-[#9cbcd4]">
                  Every Live terminal has a System Company assigned.
                </div>
              )}
              {metrics.missingSystemCompany.length > 0 && (
                <div className="px-4 sm:px-6 py-3 bg-white/45 dark:bg-white/[0.05] flex flex-wrap justify-between items-center gap-2 text-xs">
                  <span className="text-[#52525b] dark:text-[#9cbcd4]">
                    Showing 6 of {metrics.missingSystemCompany.length.toLocaleString()} live records
                    missing System Company
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate('live', { liveMissingCompany: true })}
                    className="font-medium text-[#2d5c86] dark:text-[#7bc0ed] hover:text-[#111111] dark:hover:text-white inline-flex items-center gap-1"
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
          className="glass-surface rounded-[20px] px-6 py-6 flex flex-wrap items-center justify-around gap-x-8 gap-y-4"
        >
          {featuredPartners.map((partner) => (
            <button
              key={partner}
              type="button"
              onClick={() => onNavigate('live', { liveVendor: partner })}
              title={`Filter Live Terminals by ${partner}`}
              className="text-slate-500 hover:text-[#10243a] dark:hover:text-white text-base sm:text-lg font-semibold tracking-[0.02em] transition-colors"
            >
              {partner}
            </button>
          ))}
        </section>
      )}
    </div>
  );
}

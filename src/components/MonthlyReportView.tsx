import { useMemo, useState } from 'react';
import { ArrowRight, Download, X } from 'lucide-react';
import { LiveTerminal, UatTerminal } from '../types/pos';
import { extractAvailableYears } from '../utils/dateFilter';
import { exportMonthlyReportToFile } from '../utils/excelSync';
import { getTodayIsoDate, normalizeLiveMonthLabel } from '../utils/uatHelpers';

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

interface MonthlyReportViewProps {
  liveTerminals: LiveTerminal[];
  uatTerminals: UatTerminal[];
  canExport?: boolean;
  onViewLiveMonth: (monthKey: string) => void;
  onNotifyExport: (message: string) => void;
}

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

export function MonthlyReportView({
  liveTerminals,
  uatTerminals,
  canExport = true,
  onViewLiveMonth,
  onNotifyExport,
}: MonthlyReportViewProps) {
  const availableYears = useMemo(
    () =>
      extractAvailableYears([
        ...liveTerminals.map((t) => t.integratedDate),
        ...liveTerminals.map((t) => normalizeLiveMonthLabel(t.month, t.integratedDate)),
        ...uatTerminals.map((u) => u.installDate),
      ]),
    [liveTerminals, uatTerminals]
  );

  const defaultYear = useMemo(() => {
    const currentYear = getTodayIsoDate().slice(0, 4);
    if (liveTerminals.some((t) => resolveMonthKey(t.integratedDate, t.month).startsWith(currentYear))) {
      return currentYear;
    }
    return availableYears[0] || '';
  }, [liveTerminals, availableYears]);

  const [yearFilter, setYearFilter] = useState<string>(defaultYear);
  const [locationFilter, setLocationFilter] = useState<string>('');
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>('');

  const locationOptions = useMemo(
    () => Array.from(new Set(liveTerminals.map((t) => t.location).filter(Boolean))).sort(),
    [liveTerminals]
  );

  const filteredLive = useMemo(() => {
    return liveTerminals.filter((t) => {
      const mk = resolveMonthKey(t.integratedDate, t.month);
      if (yearFilter && !mk.startsWith(`${yearFilter}-`)) return false;
      if (locationFilter && t.location !== locationFilter) return false;
      return Boolean(mk);
    });
  }, [liveTerminals, yearFilter, locationFilter]);

  const filteredUat = useMemo(() => {
    if (locationFilter) return [];
    return uatTerminals;
  }, [uatTerminals, locationFilter]);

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

    for (const t of filteredLive) {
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

    for (const u of filteredUat) {
      const installMk = resolveMonthKey(u.installDate);
      if (installMk && (!yearFilter || installMk.startsWith(`${yearFilter}-`))) {
        ensureBucket(installMk).uatIssued += 1;
      }
      const returnMk = resolveMonthKey(u.returnDate);
      if (returnMk && (!yearFilter || returnMk.startsWith(`${yearFilter}-`))) {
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
  }, [filteredLive, filteredUat, yearFilter]);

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

  const summaryStats = useMemo(() => {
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
    if (!activeSelectedMonth) return filteredLive;
    return filteredLive.filter(
      (t) => resolveMonthKey(t.integratedDate, t.month) === activeSelectedMonth
    );
  }, [filteredLive, activeSelectedMonth]);

  const systemBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of detailLiveRows) {
      const label = t.systemCompany?.trim() || 'Unassigned System Co.';
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);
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
      .slice(0, 8);
  }, [detailLiveRows]);

  const periodScopeLabel = activeSelectedMonth
    ? formatMonthKeyLabel(activeSelectedMonth)
    : yearFilter
      ? `Year ${yearFilter}`
      : 'All Years';

  return (
    <div className="space-y-5">
      {/* Filter & Export Controls */}
      <div className="bg-white border border-zinc-200 rounded-[20px] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={yearFilter}
            onChange={(e) => {
              setYearFilter(e.target.value);
              setSelectedMonthKey('');
            }}
            aria-label="Filter report by year"
            className="rounded-full border border-zinc-300 px-3.5 py-1.5 text-xs font-medium bg-white text-[#111111] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#2d5c86]"
          >
            <option value="">All Years</option>
            {availableYears.map((y) => (
              <option key={y} value={y}>
                Year {y}
              </option>
            ))}
          </select>

          <select
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
            aria-label="Filter report by location"
            className="rounded-full border border-zinc-300 px-3.5 py-1.5 text-xs font-medium bg-white text-zinc-700 focus:outline-none focus:ring-2 focus:ring-[#2d5c86]"
          >
            <option value="">All Locations</option>
            {locationOptions.map((loc) => (
              <option key={loc} value={loc}>
                {loc}
              </option>
            ))}
          </select>

          {(activeSelectedMonth || locationFilter || yearFilter !== '') && (
            <button
              type="button"
              onClick={() => {
                setSelectedMonthKey('');
                setLocationFilter('');
                setYearFilter('');
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-zinc-600 hover:text-[#111111] rounded-full hover:bg-zinc-100"
            >
              <X className="h-3.5 w-3.5" />
              All History
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!canExport}
            onClick={() => {
              if (!canExport) return;
              exportMonthlyReportToFile(monthlyRows, 'csv');
              onNotifyExport(`Exported ${monthlyRows.length} monthly summary rows to CSV.`);
            }}
            title={
              canExport ? 'Export summary to CSV' : 'Admin only — operators cannot export data'
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-700 bg-white border border-zinc-300 rounded-full hover:bg-zinc-100 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white whitespace-nowrap transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            disabled={!canExport}
            onClick={() => {
              if (!canExport) return;
              exportMonthlyReportToFile(monthlyRows, 'xlsx');
              onNotifyExport(`Exported ${monthlyRows.length} monthly summary rows to Excel (.xlsx).`);
            }}
            title={
              canExport ? 'Export summary to XLSX' : 'Admin only — operators cannot export data'
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-700 bg-white border border-zinc-300 rounded-full hover:bg-zinc-100 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white whitespace-nowrap transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            Export XLSX
          </button>
        </div>
      </div>

      {/* 4-Column Summary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-zinc-200 rounded-[20px] p-5">
          <p className="text-xs font-medium text-[#52525b]">Live Terminals ({yearFilter || 'All'})</p>
          <p className="mt-2 text-2xl font-semibold text-[#111111] tabular-nums tracking-[-0.02em]">
            {summaryStats.totalLive.toLocaleString()}
          </p>
          <p className="mt-1.5 text-xs text-zinc-500 tabular-nums">
            {summaryStats.totalActive.toLocaleString()} Live · {summaryStats.totalPending.toLocaleString()} Pending ·{' '}
            {summaryStats.totalInactive.toLocaleString()} Inactive
          </p>
        </div>

        <div className="bg-white border border-zinc-200 rounded-[20px] p-5">
          <p className="text-xs font-medium text-[#52525b]">Monthly Run Rate</p>
          <p className="mt-2 text-2xl font-semibold text-[#111111] tabular-nums tracking-[-0.02em]">
            {summaryStats.avgPerMonth.toLocaleString()}
          </p>
          <p className="mt-1.5 text-xs text-zinc-500 tabular-nums">
            Avg per month across {summaryStats.activeMonthsCount} active months
          </p>
        </div>

        <div className="bg-white border border-zinc-200 rounded-[20px] p-5">
          <p className="text-xs font-medium text-[#52525b]">Peak Deployment Month</p>
          <p className="mt-2 text-2xl font-semibold text-[#111111] tabular-nums tracking-[-0.02em]">
            {summaryStats.peakMonth && summaryStats.peakMonth.liveTotal > 0
              ? summaryStats.peakMonth.monthLabel
              : '—'}
          </p>
          <p className="mt-1.5 text-xs text-zinc-500 tabular-nums">
            {summaryStats.peakMonth && summaryStats.peakMonth.liveTotal > 0
              ? `${summaryStats.peakMonth.liveTotal.toLocaleString()} Live terminals deployed`
              : 'No deployments in range'}
          </p>
        </div>

        <div className="bg-white border border-zinc-200 rounded-[20px] p-5">
          <p className="text-xs font-medium text-[#52525b]">UAT Movement ({yearFilter || 'All'})</p>
          <p className="mt-2 text-2xl font-semibold text-[#111111] tabular-nums tracking-[-0.02em]">
            {summaryStats.totalUatIssued.toLocaleString()}
          </p>
          <p className="mt-1.5 text-xs text-zinc-500 tabular-nums">
            Issued · {summaryStats.totalUatReturned.toLocaleString()} Returned to Stock
          </p>
        </div>
      </div>

      {/* Monthly Volume Chart */}
      {chartRows.length > 0 && (
        <div className="bg-white border border-zinc-200 rounded-[20px] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-[#111111]">
                Monthly Live Deployment Trend
              </h2>
              <p className="text-xs text-[#52525b]">
                Click any month bar to focus the System Company and Branch breakdown below.
              </p>
            </div>
            {activeSelectedMonth && (
              <button
                type="button"
                onClick={() => setSelectedMonthKey('')}
                className="text-xs font-medium text-[#2d5c86] hover:underline"
              >
                Clear month focus ({formatMonthKeyLabel(activeSelectedMonth)})
              </button>
            )}
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-12 gap-2.5 items-end pt-2">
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
                  className={`group flex flex-col items-center gap-1.5 p-2 rounded-xl transition-colors ${
                    isSelected ? 'bg-[#2d5c86]/10' : 'hover:bg-zinc-50'
                  }`}
                  title={`${row.monthLabel}: ${row.liveTotal} Live terminals`}
                >
                  <span className="text-[11px] font-medium text-zinc-700 tabular-nums">
                    {row.liveTotal}
                  </span>
                  <div className="w-full h-28 flex items-end justify-center">
                    <div
                      className={`w-6 sm:w-7 rounded-t-md transition-colors ${
                        isSelected
                          ? 'bg-[#2d5c86]'
                          : 'bg-[#111111] group-hover:bg-[#2d5c86]'
                      }`}
                      style={{ height: `${row.liveTotal === 0 ? 4 : heightPct}%` }}
                    />
                  </div>
                  <span
                    className={`text-[11px] whitespace-nowrap tabular-nums ${
                      isSelected ? 'font-semibold text-[#2d5c86]' : 'text-zinc-500'
                    }`}
                  >
                    {row.monthLabel.split(' ')[0]}
                    {!yearFilter ? ` '${row.monthKey.slice(2, 4)}` : ''}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Monthly Summary Cards (Mobile) & Table (Desktop) */}
      <div className="bg-white border border-zinc-200 rounded-[20px] overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-zinc-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#111111]">Monthly POS Summary Table</h2>
            <p className="text-xs text-[#52525b]">
              Month-by-month Live Terminal integrations and UAT unit turnover
            </p>
          </div>
          <span className="text-xs text-zinc-500 tabular-nums">
            {monthlyRows.length} month{monthlyRows.length === 1 ? '' : 's'}
          </span>
        </div>

        {/* Mobile Cards (< md) */}
        <div className="md:hidden divide-y divide-zinc-100">
          {monthlyRows.map((row) => {
            const isSelected = activeSelectedMonth === row.monthKey;
            return (
              <div
                key={`card-${row.monthKey}`}
                onClick={() =>
                  setSelectedMonthKey((prev) => (prev === row.monthKey ? '' : row.monthKey))
                }
                className={`p-4 space-y-2.5 transition-colors ${
                  isSelected ? 'bg-[#2d5c86]/5' : 'bg-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[#111111]">{row.monthLabel}</h3>
                    <p className="text-[11px] text-zinc-500">
                      {row.topSystemCompany !== '—' ? row.topSystemCompany : row.topPosType} ·{' '}
                      {row.topLocation}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="text-lg font-semibold text-[#111111] tabular-nums">
                      {row.liveTotal.toLocaleString()}
                    </span>
                    <span className="block text-[10px] text-zinc-400 uppercase">Live Added</span>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-2 text-center bg-zinc-50 rounded-xl p-2 text-xs tabular-nums">
                  <div>
                    <span className="block font-semibold text-emerald-700">
                      {row.liveActive}
                    </span>
                    <span className="text-[10px] text-zinc-500">LIVE</span>
                  </div>
                  <div>
                    <span className="block font-semibold text-amber-700">
                      {row.livePending}
                    </span>
                    <span className="text-[10px] text-zinc-500">PENDING</span>
                  </div>
                  <div>
                    <span className="block font-semibold text-zinc-700">
                      {row.uatIssued}
                    </span>
                    <span className="text-[10px] text-zinc-500">UAT Out</span>
                  </div>
                  <div>
                    <span className="block font-semibold text-zinc-700">
                      {row.uatReturned}
                    </span>
                    <span className="text-[10px] text-zinc-500">UAT Ret</span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-[11px] text-zinc-500 truncate">Top: {row.topPosType}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onViewLiveMonth(row.monthKey);
                    }}
                    className="min-h-[34px] inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium text-[#2d5c86] bg-[#2d5c86]/10"
                  >
                    View Live
                    <ArrowRight className="h-3 w-3" />
                  </button>
                </div>
              </div>
            );
          })}
          {monthlyRows.length === 0 && (
            <div className="py-12 px-4 text-center text-sm text-[#52525b]">
              No monthly terminal activity found for the selected filter.
            </div>
          )}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-zinc-50 border-b border-zinc-200 text-zinc-600 font-semibold">
                <th className="py-3 px-4 whitespace-nowrap">Month</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">Live Added</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">LIVE</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">PENDING</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">INACTIVE</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">UAT Issued</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">UAT Returned</th>
                <th className="py-3 px-4 whitespace-nowrap">Top POS Type</th>
                <th className="py-3 px-4 whitespace-nowrap">Top System Co.</th>
                <th className="py-3 px-4 whitespace-nowrap">Top Location</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">Open</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {monthlyRows.map((row) => {
                const isSelected = activeSelectedMonth === row.monthKey;
                return (
                  <tr
                    key={row.monthKey}
                    onClick={() =>
                      setSelectedMonthKey((prev) => (prev === row.monthKey ? '' : row.monthKey))
                    }
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-[#2d5c86]/5' : 'hover:bg-zinc-50'
                    }`}
                  >
                    <td className="py-3 px-4 font-semibold text-[#111111] whitespace-nowrap">
                      {row.monthLabel}
                    </td>
                    <td className="py-3 px-4 text-right font-semibold text-[#111111] tabular-nums">
                      {row.liveTotal.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right text-emerald-700 font-medium tabular-nums">
                      {row.liveActive.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right text-amber-700 font-medium tabular-nums">
                      {row.livePending.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right text-red-700 font-medium tabular-nums">
                      {row.liveInactive.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right text-zinc-700 tabular-nums">
                      {row.uatIssued.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right text-zinc-700 tabular-nums">
                      {row.uatReturned.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-zinc-700">
                      {row.topPosType}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-zinc-700">
                      {row.topSystemCompany}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-zinc-600">
                      {row.topLocation}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onViewLiveMonth(row.monthKey);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium text-[#2d5c86] hover:bg-[#2d5c86]/10 transition-colors"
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
                  <td colSpan={11} className="py-12 text-center text-sm text-[#52525b]">
                    No monthly terminal activity found for the selected filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Period / Month Breakdowns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-zinc-200 rounded-[20px] p-5">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-semibold text-[#111111]">
              System Companies ({periodScopeLabel})
            </h3>
            <span className="text-xs text-zinc-500 tabular-nums">
              {detailLiveRows.length.toLocaleString()} terminals
            </span>
          </div>
          {systemBreakdown.length === 0 ? (
            <p className="text-xs text-[#52525b] py-4">No Live terminals in this period.</p>
          ) : (
            <div className="divide-y divide-zinc-100">
              {systemBreakdown.map(([name, count]) => {
                const pct =
                  detailLiveRows.length > 0
                    ? Math.round((count / detailLiveRows.length) * 100)
                    : 0;
                return (
                  <div
                    key={name}
                    className="py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <span className="font-medium text-zinc-800 truncate">{name}</span>
                    <span className="text-zinc-600 tabular-nums shrink-0">
                      {count.toLocaleString()} ({pct}%)
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="bg-white border border-zinc-200 rounded-[20px] p-5">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-semibold text-[#111111]">
              Top Branches ({periodScopeLabel})
            </h3>
            <span className="text-xs text-zinc-500 tabular-nums">
              {branchBreakdown.length} shown
            </span>
          </div>
          {branchBreakdown.length === 0 ? (
            <p className="text-xs text-[#52525b] py-4">No branch deployments in this period.</p>
          ) : (
            <div className="divide-y divide-zinc-100">
              {branchBreakdown.map(([branchLabel, count]) => {
                const pct =
                  detailLiveRows.length > 0
                    ? Math.round((count / detailLiveRows.length) * 100)
                    : 0;
                return (
                  <div
                    key={branchLabel}
                    className="py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <span className="font-medium text-zinc-800 truncate">{branchLabel}</span>
                    <span className="text-zinc-600 tabular-nums shrink-0">
                      {count.toLocaleString()} ({pct}%)
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

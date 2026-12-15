import { useMemo, useState } from 'react';
import { ArrowRight, Download, Search, UserCheck, X } from 'lucide-react';
import { LiveTerminal, MasterLists, UatTerminal } from '../types/pos';
import { extractAvailableYears } from '../utils/dateFilter';
import { exportMonthlyInstallerToFile } from '../utils/excelSync';
import { ParsedInstallByEntry, parseInstallByEntry } from '../utils/staffEntryHelpers';
import { getTodayIsoDate, normalizeLiveMonthLabel } from '../utils/uatHelpers';

interface MonthlyInstallerViewProps {
  liveTerminals: LiveTerminal[];
  uatTerminals: UatTerminal[];
  masterLists: MasterLists;
  onViewLiveByInstaller: (installerName: string, monthKey?: string) => void;
  onNotifyExport: (message: string) => void;
}

export interface InstallerMonthlyRow {
  key: string;
  installerName: string;
  staffId: string;
  branchLabel: string;
  liveTotal: number;
  liveActive: number;
  livePending: number;
  liveInactive: number;
  uatIssued: number;
  uatReturned: number;
  topPosType: string;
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

export function MonthlyInstallerView({
  liveTerminals,
  uatTerminals,
  masterLists,
  onViewLiveByInstaller,
  onNotifyExport,
}: MonthlyInstallerViewProps) {
  const availableYears = useMemo(
    () =>
      extractAvailableYears([
        ...liveTerminals.map((t) => t.integratedDate),
        ...liveTerminals.map((t) => normalizeLiveMonthLabel(t.month, t.integratedDate)),
        ...uatTerminals.map((u) => u.installDate),
        ...uatTerminals.map((u) => u.returnDate),
      ]),
    [liveTerminals, uatTerminals]
  );

  const defaultYear = useMemo(() => {
    const currentYear = getTodayIsoDate().slice(0, 4);
    if (
      liveTerminals.some((t) =>
        resolveMonthKey(t.integratedDate, t.month).startsWith(`${currentYear}-`)
      )
    ) {
      return currentYear;
    }
    return availableYears[0] || '';
  }, [liveTerminals, availableYears]);

  const [yearFilter, setYearFilter] = useState<string>(defaultYear);
  const [monthFilter, setMonthFilter] = useState<string>('');
  const [locationFilter, setLocationFilter] = useState<string>('');
  const [search, setSearch] = useState<string>('');
  const [selectedInstallerKey, setSelectedInstallerKey] = useState<string>('');

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    for (const t of liveTerminals) {
      const mk = resolveMonthKey(t.integratedDate, t.month);
      if (mk && (!yearFilter || mk.startsWith(`${yearFilter}-`))) set.add(mk);
    }
    for (const u of uatTerminals) {
      const mkInstall = resolveMonthKey(u.installDate);
      if (mkInstall && (!yearFilter || mkInstall.startsWith(`${yearFilter}-`))) set.add(mkInstall);
      const mkReturn = resolveMonthKey(u.returnDate);
      if (mkReturn && (!yearFilter || mkReturn.startsWith(`${yearFilter}-`))) set.add(mkReturn);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [liveTerminals, uatTerminals, yearFilter]);

  const activeMonthFilter = useMemo(() => {
    if (!monthFilter) return '';
    return availableMonths.includes(monthFilter) ? monthFilter : '';
  }, [monthFilter, availableMonths]);

  const locationOptions = useMemo(
    () => Array.from(new Set(liveTerminals.map((t) => t.location).filter(Boolean))).sort(),
    [liveTerminals]
  );

  const staffLookup = useMemo(() => {
    const map = new Map<string, ParsedInstallByEntry>();
    for (const raw of masterLists.installBy ?? []) {
      const parsed = parseInstallByEntry(raw);
      if (parsed.name) {
        map.set(parsed.name.trim().toLowerCase(), parsed);
      }
    }
    return map;
  }, [masterLists.installBy]);

  const matchesSelectedPeriod = (mk: string) => {
    if (!mk) return false;
    if (activeMonthFilter) return mk === activeMonthFilter;
    if (yearFilter) return mk.startsWith(`${yearFilter}-`);
    return true;
  };

  const filteredLive = useMemo(() => {
    return liveTerminals.filter((t) => {
      const mk = resolveMonthKey(t.integratedDate, t.month);
      if (!matchesSelectedPeriod(mk)) return false;
      if (locationFilter && t.location !== locationFilter) return false;
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveTerminals, yearFilter, activeMonthFilter, locationFilter]);

  const installerRows = useMemo<InstallerMonthlyRow[]>(() => {
    const map = new Map<
      string,
      {
        installerName: string;
        staffId: string;
        branchCounts: Map<string, number>;
        liveTotal: number;
        liveActive: number;
        livePending: number;
        liveInactive: number;
        uatIssued: number;
        uatReturned: number;
        posCounts: Map<string, number>;
      }
    >();

    const ensureBucket = (rawName: string, fallbackBranchCode = '', fallbackBranchName = '') => {
      const cleanName = rawName.trim() || 'Unassigned Installer';
      const key = cleanName.toLowerCase();
      let bucket = map.get(key);
      if (!bucket) {
        const staffMeta = staffLookup.get(key);
        const defaultBranch =
          staffMeta?.branchCode && staffMeta?.branchName
            ? `${staffMeta.branchCode} — ${staffMeta.branchName}`
            : staffMeta?.branchCode || staffMeta?.branchName || '';
        const branchCounts = new Map<string, number>();
        if (defaultBranch) branchCounts.set(defaultBranch, 0);
        bucket = {
          installerName: staffMeta?.name || cleanName,
          staffId: staffMeta?.staffId || '',
          branchCounts,
          liveTotal: 0,
          liveActive: 0,
          livePending: 0,
          liveInactive: 0,
          uatIssued: 0,
          uatReturned: 0,
          posCounts: new Map(),
        };
        map.set(key, bucket);
      }
      const rowBranch =
        fallbackBranchCode.trim() && fallbackBranchName.trim()
          ? `${fallbackBranchCode.trim()} — ${fallbackBranchName.trim()}`
          : fallbackBranchCode.trim() || fallbackBranchName.trim();
      if (rowBranch) {
        bucket.branchCounts.set(rowBranch, (bucket.branchCounts.get(rowBranch) ?? 0) + 1);
      }
      return bucket;
    };

    for (const t of filteredLive) {
      const b = ensureBucket(t.installerName, t.branchCode, t.branchName);
      b.liveTotal += 1;
      const status = (t.status || 'LIVE').toUpperCase();
      if (status === 'LIVE') b.liveActive += 1;
      else if (status === 'PENDING') b.livePending += 1;
      else b.liveInactive += 1;

      if (t.posType?.trim()) {
        b.posCounts.set(t.posType.trim(), (b.posCounts.get(t.posType.trim()) ?? 0) + 1);
      }
    }

    if (!locationFilter) {
      for (const u of uatTerminals) {
        const installMk = resolveMonthKey(u.installDate);
        if (matchesSelectedPeriod(installMk)) {
          ensureBucket(u.installBy, u.branchCode, u.branchName).uatIssued += 1;
        }
        const returnMk = resolveMonthKey(u.returnDate);
        if (matchesSelectedPeriod(returnMk)) {
          ensureBucket(u.installBy, u.branchCode, u.branchName).uatReturned += 1;
        }
      }
    }

    const q = search.trim().toLowerCase();
    return Array.from(map.entries())
      .map(([key, b]) => ({
        key,
        installerName: b.installerName,
        staffId: b.staffId || '—',
        branchLabel: getTopItem(b.branchCounts),
        liveTotal: b.liveTotal,
        liveActive: b.liveActive,
        livePending: b.livePending,
        liveInactive: b.liveInactive,
        uatIssued: b.uatIssued,
        uatReturned: b.uatReturned,
        topPosType: getTopItem(b.posCounts),
      }))
      .filter((row) => {
        if (!q) return true;
        return (
          row.installerName.toLowerCase().includes(q) ||
          row.staffId.toLowerCase().includes(q) ||
          row.branchLabel.toLowerCase().includes(q) ||
          row.topPosType.toLowerCase().includes(q)
        );
      })
      .sort(
        (a, b) =>
          b.liveTotal - a.liveTotal ||
          b.uatIssued - a.uatIssued ||
          a.installerName.localeCompare(b.installerName)
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredLive, uatTerminals, locationFilter, staffLookup, search, yearFilter, activeMonthFilter]);

  const activeSelectedRow = useMemo(
    () => installerRows.find((r) => r.key === selectedInstallerKey) ?? null,
    [installerRows, selectedInstallerKey]
  );

  const focusedLiveTerminals = useMemo(() => {
    if (!activeSelectedRow) return [];
    return filteredLive
      .filter(
        (t) =>
          (t.installerName.trim() || 'Unassigned Installer').toLowerCase() === activeSelectedRow.key
      )
      .slice(0, 12);
  }, [filteredLive, activeSelectedRow]);

  const summary = useMemo(() => {
    const totalLive = installerRows.reduce((sum, r) => sum + r.liveTotal, 0);
    const totalActive = installerRows.reduce((sum, r) => sum + r.liveActive, 0);
    const totalPending = installerRows.reduce((sum, r) => sum + r.livePending, 0);
    const totalInactive = installerRows.reduce((sum, r) => sum + r.liveInactive, 0);
    const totalUatIssued = installerRows.reduce((sum, r) => sum + r.uatIssued, 0);
    const totalUatReturned = installerRows.reduce((sum, r) => sum + r.uatReturned, 0);
    const liveRate = totalLive > 0 ? Math.round((totalActive / totalLive) * 100) : 0;
    const topInstaller = installerRows[0] ?? null;
    return {
      installerCount: installerRows.length,
      totalLive,
      totalActive,
      totalPending,
      totalInactive,
      totalUatIssued,
      totalUatReturned,
      liveRate,
      topInstaller,
    };
  }, [installerRows]);

  const periodLabel = activeMonthFilter
    ? formatMonthKeyLabel(activeMonthFilter)
    : yearFilter
      ? `Year ${yearFilter}`
      : 'All Years';

  return (
    <div className="space-y-5">
      {/* Filter & Export Controls */}
      <div className="bg-white border border-zinc-200 rounded-[20px] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="h-4 w-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search installer, Staff ID, branch..."
              className="w-full rounded-full border border-zinc-300 pl-9 pr-3.5 py-1.5 text-xs bg-white text-[#111111] placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#2d5c86]"
            />
          </div>

          <select
            value={yearFilter}
            onChange={(e) => {
              setYearFilter(e.target.value);
              setMonthFilter('');
            }}
            aria-label="Filter installer report by year"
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
            value={activeMonthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            aria-label="Filter installer report by month"
            className="rounded-full border border-zinc-300 px-3.5 py-1.5 text-xs font-medium bg-white text-[#111111] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#2d5c86]"
          >
            <option value="">All Months</option>
            {availableMonths.map((mk) => (
              <option key={mk} value={mk}>
                {formatMonthKeyLabel(mk)}
              </option>
            ))}
          </select>

          <select
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
            aria-label="Filter installer report by location"
            className="rounded-full border border-zinc-300 px-3.5 py-1.5 text-xs font-medium bg-white text-zinc-700 focus:outline-none focus:ring-2 focus:ring-[#2d5c86]"
          >
            <option value="">All Locations</option>
            {locationOptions.map((loc) => (
              <option key={loc} value={loc}>
                {loc}
              </option>
            ))}
          </select>

          {(search || activeMonthFilter || locationFilter || yearFilter !== '') && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setMonthFilter('');
                setLocationFilter('');
                setYearFilter('');
                setSelectedInstallerKey('');
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-zinc-600 hover:text-[#111111] rounded-full hover:bg-zinc-100"
            >
              <X className="h-3.5 w-3.5" />
              Reset
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              exportMonthlyInstallerToFile(installerRows, periodLabel, 'csv');
              onNotifyExport(
                `Exported ${installerRows.length} installer rows (${periodLabel}) to CSV.`
              );
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-700 bg-white border border-zinc-300 rounded-full hover:bg-zinc-100 whitespace-nowrap transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => {
              exportMonthlyInstallerToFile(installerRows, periodLabel, 'xlsx');
              onNotifyExport(
                `Exported ${installerRows.length} installer rows (${periodLabel}) to Excel (.xlsx).`
              );
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-700 bg-white border border-zinc-300 rounded-full hover:bg-zinc-100 whitespace-nowrap transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            Export XLSX
          </button>
        </div>
      </div>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-zinc-200 rounded-[20px] p-5">
          <p className="text-xs font-medium text-[#52525b]">Active Installers ({periodLabel})</p>
          <p className="mt-2 text-2xl font-semibold text-[#111111] tabular-nums tracking-[-0.02em]">
            {summary.installerCount.toLocaleString()}
          </p>
          <p className="mt-1.5 text-xs text-zinc-500 truncate">
            {summary.topInstaller
              ? `Top: ${summary.topInstaller.installerName} (${summary.topInstaller.liveTotal})`
              : 'No installer records in range'}
          </p>
        </div>

        <div className="bg-white border border-zinc-200 rounded-[20px] p-5">
          <p className="text-xs font-medium text-[#52525b]">Live Deployments</p>
          <p className="mt-2 text-2xl font-semibold text-[#111111] tabular-nums tracking-[-0.02em]">
            {summary.totalLive.toLocaleString()}
          </p>
          <p className="mt-1.5 text-xs text-zinc-500 tabular-nums">
            {summary.totalActive.toLocaleString()} Live · {summary.totalPending.toLocaleString()}{' '}
            Pending · {summary.totalInactive.toLocaleString()} Inactive
          </p>
        </div>

        <div className="bg-white border border-zinc-200 rounded-[20px] p-5">
          <p className="text-xs font-medium text-[#52525b]">Active Live Rate</p>
          <p className="mt-2 text-2xl font-semibold text-[#111111] tabular-nums tracking-[-0.02em]">
            {summary.liveRate}%
          </p>
          <p className="mt-1.5 text-xs text-zinc-500 tabular-nums">
            {summary.totalActive.toLocaleString()} active out of{' '}
            {summary.totalLive.toLocaleString()} installed
          </p>
        </div>

        <div className="bg-white border border-zinc-200 rounded-[20px] p-5">
          <p className="text-xs font-medium text-[#52525b]">UAT Handled ({periodLabel})</p>
          <p className="mt-2 text-2xl font-semibold text-[#111111] tabular-nums tracking-[-0.02em]">
            {summary.totalUatIssued.toLocaleString()}
          </p>
          <p className="mt-1.5 text-xs text-zinc-500 tabular-nums">
            Issued · {summary.totalUatReturned.toLocaleString()} Returned to Stock
          </p>
        </div>
      </div>

      {/* Installer Breakdown Table */}
      <div className="bg-white border border-zinc-200 rounded-[20px] overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-[#2d5c86]" />
            <div>
              <h2 className="text-sm font-semibold text-[#111111]">
                Monthly Report by Installer Name ({periodLabel})
              </h2>
              <p className="text-xs text-[#52525b]">
                Click an installer row to inspect recent outlets or jump directly to their Live
                Terminals.
              </p>
            </div>
          </div>
          <span className="text-xs text-zinc-500 tabular-nums">
            {installerRows.length} installer{installerRows.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-zinc-50 border-b border-zinc-200 text-zinc-600 font-semibold">
                <th className="py-3 px-4 whitespace-nowrap">Installer Name</th>
                <th className="py-3 px-4 whitespace-nowrap">Staff ID</th>
                <th className="py-3 px-4 whitespace-nowrap">Branch</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">Live Total</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">LIVE</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">PENDING</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">INACTIVE</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">UAT Issued</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">UAT Returned</th>
                <th className="py-3 px-4 whitespace-nowrap">Top POS Model</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">Open</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {installerRows.map((row) => {
                const isSelected = activeSelectedRow?.key === row.key;
                return (
                  <tr
                    key={row.key}
                    onClick={() =>
                      setSelectedInstallerKey((prev) => (prev === row.key ? '' : row.key))
                    }
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-[#2d5c86]/5' : 'hover:bg-zinc-50'
                    }`}
                  >
                    <td className="py-3 px-4 font-semibold text-[#111111] whitespace-nowrap">
                      {row.installerName}
                    </td>
                    <td className="py-3 px-4 font-mono text-zinc-600 whitespace-nowrap">
                      {row.staffId}
                    </td>
                    <td className="py-3 px-4 text-zinc-600 whitespace-nowrap max-w-[220px] truncate">
                      {row.branchLabel}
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
                    <td className="py-3 px-4 text-zinc-700 whitespace-nowrap">{row.topPosType}</td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onViewLiveByInstaller(
                            row.installerName === 'Unassigned Installer' ? '' : row.installerName,
                            activeMonthFilter || undefined
                          );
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

              {installerRows.length === 0 && (
                <tr>
                  <td colSpan={11} className="py-12 text-center text-sm text-[#52525b]">
                    No installer activity found for the selected filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Selected Installer Outlet Preview */}
      {activeSelectedRow && (
        <div className="bg-white border border-zinc-200 rounded-[20px] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-semibold text-[#111111]">
                {activeSelectedRow.installerName} — Live Outlets ({periodLabel})
              </h3>
              <p className="text-xs text-[#52525b]">
                Showing up to 12 matching Live Terminal deployments
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedInstallerKey('')}
              className="text-xs font-medium text-zinc-600 hover:text-[#111111] px-2.5 py-1 rounded-full hover:bg-zinc-100"
            >
              Close preview
            </button>
          </div>

          {focusedLiveTerminals.length === 0 ? (
            <p className="text-xs text-[#52525b] py-3">
              No Live Terminal records for {activeSelectedRow.installerName} in {periodLabel}.
            </p>
          ) : (
            <div className="divide-y divide-zinc-100">
              {focusedLiveTerminals.map((t) => (
                <div
                  key={t.id}
                  className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-[#111111]">{t.outletName}</span>
                    <span className="text-zinc-400 mx-1.5">·</span>
                    <span className="font-mono text-zinc-600">TID {t.tid}</span>
                    {t.posType && (
                      <>
                        <span className="text-zinc-400 mx-1.5">·</span>
                        <span className="text-zinc-600">{t.posType}</span>
                      </>
                    )}
                  </div>
                  <div className="flex items-center gap-3 shrink-0 tabular-nums text-zinc-600">
                    <span>{t.integratedDate || t.month}</span>
                    <span className="font-medium text-emerald-700">{t.status}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

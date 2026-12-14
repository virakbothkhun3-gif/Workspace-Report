import { useMemo, useState } from 'react';
import { ArrowRight, Download, Search, X } from 'lucide-react';
import { LiveTerminal, MasterLists, UatTerminal } from '../types/pos';
import { extractAvailableYears } from '../utils/dateFilter';
import { exportTerminalReportToFile } from '../utils/excelSync';
import { getAgingStatus } from '../utils/uatHelpers';

interface TerminalReportViewProps {
  liveTerminals: LiveTerminal[];
  uatTerminals: UatTerminal[];
  masterLists: MasterLists;
  onViewLiveByFilter: (options: {
    livePosType?: string;
    liveLocation?: string;
    liveVendor?: string;
  }) => void;
  onViewUat: (filter?: 'All' | 'Pending > 1 Year' | 'No Install Date' | 'Returned') => void;
  onNotifyExport: (message: string) => void;
}

interface ModelReportRow {
  posType: string;
  liveTotal: number;
  liveActive: number;
  livePending: number;
  liveInactive: number;
  uatTesting: number;
  uatReturned: number;
  uatOverdue: number;
  totalFleet: number;
}

interface BranchReportRow {
  branchCode: string;
  branchName: string;
  liveTotal: number;
  uatIssued: number;
  uatReturned: number;
  totalHandled: number;
}

export function TerminalReportView({
  liveTerminals,
  uatTerminals,
  masterLists,
  onViewLiveByFilter,
  onViewUat,
  onNotifyExport,
}: TerminalReportViewProps) {
  const [search, setSearch] = useState('');
  const [yearFilter, setYearFilter] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [systemFilter, setSystemFilter] = useState('');

  const availableYears = useMemo(
    () =>
      extractAvailableYears([
        ...liveTerminals.map((t) => t.integratedDate),
        ...uatTerminals.map((u) => u.installDate),
      ]),
    [liveTerminals, uatTerminals]
  );

  const locationOptions = useMemo(
    () => Array.from(new Set(liveTerminals.map((t) => t.location).filter(Boolean))).sort(),
    [liveTerminals]
  );

  const systemOptions = useMemo(() => {
    const set = new Set<string>(masterLists.systemTeam ?? []);
    for (const l of liveTerminals) {
      if (l.systemCompany?.trim()) set.add(l.systemCompany.trim());
    }
    for (const u of uatTerminals) {
      if (u.systemName?.trim()) set.add(u.systemName.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [liveTerminals, uatTerminals, masterLists.systemTeam]);

  const filteredLive = useMemo(() => {
    return liveTerminals.filter((t) => {
      if (yearFilter && !(t.integratedDate ?? '').startsWith(yearFilter)) return false;
      if (locationFilter && t.location !== locationFilter) return false;
      if (
        systemFilter &&
        (t.systemCompany ?? '').trim().toLowerCase() !== systemFilter.toLowerCase()
      ) {
        return false;
      }
      return true;
    });
  }, [liveTerminals, yearFilter, locationFilter, systemFilter]);

  const filteredUat = useMemo(() => {
    if (locationFilter) return [];
    return uatTerminals.filter((u) => {
      if (yearFilter && !(u.installDate ?? '').startsWith(yearFilter)) return false;
      if (
        systemFilter &&
        (u.systemName ?? '').trim().toLowerCase() !== systemFilter.toLowerCase()
      ) {
        return false;
      }
      return true;
    });
  }, [uatTerminals, yearFilter, locationFilter, systemFilter]);

  const modelRows = useMemo<ModelReportRow[]>(() => {
    const map = new Map<string, ModelReportRow>();
    const ensure = (modelName: string) => {
      const key = modelName.trim() || 'Unspecified Model';
      let entry = map.get(key);
      if (!entry) {
        entry = {
          posType: key,
          liveTotal: 0,
          liveActive: 0,
          livePending: 0,
          liveInactive: 0,
          uatTesting: 0,
          uatReturned: 0,
          uatOverdue: 0,
          totalFleet: 0,
        };
        map.set(key, entry);
      }
      return entry;
    };

    for (const l of filteredLive) {
      const row = ensure(l.posType);
      row.liveTotal += 1;
      row.totalFleet += 1;
      const status = (l.status || 'LIVE').toUpperCase();
      if (status === 'LIVE') row.liveActive += 1;
      else if (status === 'PENDING') row.livePending += 1;
      else row.liveInactive += 1;
    }

    for (const u of filteredUat) {
      const row = ensure(u.posType || u.terminalType);
      row.totalFleet += 1;
      const aging = getAgingStatus(u);
      if (aging === 'Returned') {
        row.uatReturned += 1;
      } else {
        row.uatTesting += 1;
        if (aging === '> 1 Year') {
          row.uatOverdue += 1;
        }
      }
    }

    const q = search.trim().toLowerCase();
    return Array.from(map.values())
      .filter((r) => !q || r.posType.toLowerCase().includes(q))
      .sort((a, b) => b.totalFleet - a.totalFleet);
  }, [filteredLive, filteredUat, search]);

  const locationRows = useMemo(() => {
    const map = new Map<
      string,
      { location: string; total: number; active: number; pending: number; inactive: number }
    >();
    for (const l of filteredLive) {
      const loc = l.location?.trim() || 'Unspecified';
      let item = map.get(loc);
      if (!item) {
        item = { location: loc, total: 0, active: 0, pending: 0, inactive: 0 };
        map.set(loc, item);
      }
      item.total += 1;
      const status = (l.status || 'LIVE').toUpperCase();
      if (status === 'LIVE') item.active += 1;
      else if (status === 'PENDING') item.pending += 1;
      else item.inactive += 1;
    }
    const q = search.trim().toLowerCase();
    return Array.from(map.values())
      .filter((r) => !q || r.location.toLowerCase().includes(q))
      .sort((a, b) => b.total - a.total);
  }, [filteredLive, search]);

  const branchRows = useMemo<BranchReportRow[]>(() => {
    const map = new Map<string, BranchReportRow>();
    const ensure = (codeRaw: string, nameRaw: string) => {
      const code = codeRaw.trim();
      const name = nameRaw.trim();
      const key = (code || name || 'unassigned').toLowerCase();
      let item = map.get(key);
      if (!item) {
        item = {
          branchCode: code || '—',
          branchName: name || (code ? code : 'Unassigned Branch'),
          liveTotal: 0,
          uatIssued: 0,
          uatReturned: 0,
          totalHandled: 0,
        };
        map.set(key, item);
      }
      return item;
    };

    for (const l of filteredLive) {
      const row = ensure(l.branchCode, l.branchName);
      row.liveTotal += 1;
      row.totalHandled += 1;
    }

    for (const u of filteredUat) {
      const row = ensure(u.branchCode, u.branchName);
      if (getAgingStatus(u) === 'Returned') {
        row.uatReturned += 1;
      } else {
        row.uatIssued += 1;
      }
      row.totalHandled += 1;
    }

    const q = search.trim().toLowerCase();
    return Array.from(map.values())
      .filter(
        (r) =>
          !q ||
          r.branchCode.toLowerCase().includes(q) ||
          r.branchName.toLowerCase().includes(q)
      )
      .sort((a, b) => b.totalHandled - a.totalHandled);
  }, [filteredLive, filteredUat, search]);

  const kpis = useMemo(() => {
    const totalLive = filteredLive.length;
    const liveActive = filteredLive.filter((l) => (l.status || 'LIVE').toUpperCase() === 'LIVE').length;
    const liveRate = totalLive > 0 ? Math.round((liveActive / totalLive) * 100) : 0;

    let uatTesting = 0;
    let uatReturned = 0;
    let uatOverdue = 0;
    for (const u of filteredUat) {
      const aging = getAgingStatus(u);
      if (aging === 'Returned') uatReturned += 1;
      else {
        uatTesting += 1;
        if (aging === '> 1 Year') uatOverdue += 1;
      }
    }

    const totalFleet = totalLive + uatTesting + uatReturned;
    const topModel = modelRows[0];

    return {
      totalFleet,
      totalLive,
      liveActive,
      liveRate,
      uatTesting,
      uatReturned,
      uatOverdue,
      modelCount: modelRows.length,
      topModelName: topModel?.posType || '—',
      topModelCount: topModel?.totalFleet || 0,
    };
  }, [filteredLive, filteredUat, modelRows]);

  const hasFilters = Boolean(search || yearFilter || locationFilter || systemFilter);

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
              placeholder="Filter model, location, branch..."
              className="w-full rounded-full border border-zinc-300 pl-10 pr-4 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#2d5c86]"
            />
          </div>

          <select
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            aria-label="Filter terminal report by year"
            className="rounded-full border border-zinc-300 px-3 py-1.5 text-xs bg-white text-zinc-700 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#2d5c86]"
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
            aria-label="Filter terminal report by location"
            className="rounded-full border border-zinc-300 px-3 py-1.5 text-xs bg-white text-zinc-700 focus:outline-none focus:ring-2 focus:ring-[#2d5c86]"
          >
            <option value="">All Locations</option>
            {locationOptions.map((loc) => (
              <option key={loc} value={loc}>
                {loc}
              </option>
            ))}
          </select>

          <select
            value={systemFilter}
            onChange={(e) => setSystemFilter(e.target.value)}
            aria-label="Filter terminal report by system company"
            className="rounded-full border border-zinc-300 px-3 py-1.5 text-xs bg-white text-zinc-700 max-w-[190px] focus:outline-none focus:ring-2 focus:ring-[#2d5c86]"
          >
            <option value="">All System Companies</option>
            {systemOptions.map((sys) => (
              <option key={sys} value={sys}>
                {sys}
              </option>
            ))}
          </select>

          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setYearFilter('');
                setLocationFilter('');
                setSystemFilter('');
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
              exportTerminalReportToFile(modelRows, branchRows, 'csv');
              onNotifyExport(`Exported ${modelRows.length} POS model rows to CSV.`);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-700 bg-white border border-zinc-300 rounded-full hover:bg-zinc-100 whitespace-nowrap transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => {
              exportTerminalReportToFile(modelRows, branchRows, 'xlsx');
              onNotifyExport(`Exported Terminal Report (${modelRows.length} models, ${branchRows.length} branches) to Excel.`);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-700 bg-white border border-zinc-300 rounded-full hover:bg-zinc-100 whitespace-nowrap transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            Export XLSX
          </button>
        </div>
      </div>

      {/* 4-Column Fleet Summary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-zinc-200 rounded-[20px] p-5">
          <p className="text-xs font-medium text-[#52525b]">Total POS Fleet</p>
          <p className="mt-2 text-2xl font-semibold text-[#111111] tabular-nums tracking-[-0.02em]">
            {kpis.totalFleet.toLocaleString()}
          </p>
          <p className="mt-1.5 text-xs text-zinc-500 tabular-nums">
            {kpis.totalLive.toLocaleString()} Live · {(kpis.uatTesting + kpis.uatReturned).toLocaleString()} UAT
          </p>
        </div>

        <div className="bg-white border border-zinc-200 rounded-[20px] p-5">
          <p className="text-xs font-medium text-[#52525b]">Live Active Rate</p>
          <p className="mt-2 text-2xl font-semibold text-[#111111] tabular-nums tracking-[-0.02em]">
            {kpis.liveRate}%
          </p>
          <p className="mt-1.5 text-xs text-zinc-500 tabular-nums">
            {kpis.liveActive.toLocaleString()} of {kpis.totalLive.toLocaleString()} Live terminals active
          </p>
        </div>

        <button
          type="button"
          onClick={() => onViewUat(kpis.uatOverdue > 0 ? 'Pending > 1 Year' : 'All')}
          className="text-left bg-white border border-zinc-200 rounded-[20px] p-5 hover:border-zinc-300 transition-colors"
        >
          <p className="text-xs font-medium text-[#52525b]">UAT Queue Status</p>
          <p className="mt-2 text-2xl font-semibold text-[#111111] tabular-nums tracking-[-0.02em]">
            {kpis.uatTesting.toLocaleString()}
          </p>
          <p className="mt-1.5 text-xs text-zinc-500 tabular-nums">
            Testing · {kpis.uatReturned.toLocaleString()} Returned · {kpis.uatOverdue.toLocaleString()} &gt; 1 Year
          </p>
        </button>

        <div className="bg-white border border-zinc-200 rounded-[20px] p-5">
          <p className="text-xs font-medium text-[#52525b]">Hardware Models</p>
          <p className="mt-2 text-2xl font-semibold text-[#111111] tabular-nums tracking-[-0.02em]">
            {kpis.modelCount}
          </p>
          <p className="mt-1.5 text-xs text-zinc-500 truncate tabular-nums">
            Top: {kpis.topModelName} ({kpis.topModelCount.toLocaleString()})
          </p>
        </div>
      </div>

      {/* POS Model Fleet Matrix */}
      <div className="bg-white border border-zinc-200 rounded-[20px] overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#111111]">Terminal Breakdown by POS Model</h2>
            <p className="text-xs text-[#52525b]">
              Live status distribution paired with UAT testing and returned inventory per hardware model
            </p>
          </div>
          <span className="text-xs text-zinc-500 tabular-nums">
            {modelRows.length} model{modelRows.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-zinc-50 border-b border-zinc-200 text-zinc-600 font-semibold">
                <th className="py-3 px-4 whitespace-nowrap">POS Model</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">Live Total</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">LIVE</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">PENDING</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">INACTIVE</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">UAT Testing</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">UAT Returned</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">UAT &gt; 1 Year</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">Total Fleet</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">Drill Down</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {modelRows.map((row) => (
                <tr key={row.posType} className="hover:bg-zinc-50 transition-colors">
                  <td className="py-3 px-4 font-semibold text-[#111111] whitespace-nowrap">
                    {row.posType}
                  </td>
                  <td className="py-3 px-4 text-right font-medium text-[#111111] tabular-nums">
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
                    {row.uatTesting.toLocaleString()}
                  </td>
                  <td className="py-3 px-4 text-right text-zinc-700 tabular-nums">
                    {row.uatReturned.toLocaleString()}
                  </td>
                  <td
                    className={`py-3 px-4 text-right tabular-nums ${
                      row.uatOverdue > 0 ? 'text-red-700 font-semibold' : 'text-zinc-500'
                    }`}
                  >
                    {row.uatOverdue.toLocaleString()}
                  </td>
                  <td className="py-3 px-4 text-right font-semibold text-[#111111] tabular-nums">
                    {row.totalFleet.toLocaleString()}
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    {row.liveTotal > 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          onViewLiveByFilter({
                            livePosType: row.posType,
                            ...(locationFilter ? { liveLocation: locationFilter } : {}),
                            ...(systemFilter ? { liveVendor: systemFilter } : {}),
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium text-[#2d5c86] hover:bg-[#2d5c86]/10 transition-colors"
                      >
                        View Live
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    ) : (
                      <span className="text-zinc-400">—</span>
                    )}
                  </td>
                </tr>
              ))}

              {modelRows.length === 0 && (
                <tr>
                  <td colSpan={10} className="py-12 text-center text-sm text-[#52525b]">
                    No terminals match the selected report filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Location & Branch Breakdowns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-zinc-200 rounded-[20px] overflow-hidden">
          <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-[#111111]">Live Fleet by Location</h3>
              <p className="text-xs text-[#52525b]">Regional coverage and active status share</p>
            </div>
            <span className="text-xs text-zinc-500 tabular-nums">{locationRows.length} regions</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-zinc-50 border-b border-zinc-200 text-zinc-600 font-semibold">
                  <th className="py-2.5 px-4">Location</th>
                  <th className="py-2.5 px-4 text-right">Live Total</th>
                  <th className="py-2.5 px-4 text-right">Active</th>
                  <th className="py-2.5 px-4 text-right">Pending / Off</th>
                  <th className="py-2.5 px-4 text-right">Open</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {locationRows.map((loc) => (
                  <tr key={loc.location} className="hover:bg-zinc-50">
                    <td className="py-2.5 px-4 font-medium text-[#111111]">{loc.location}</td>
                    <td className="py-2.5 px-4 text-right font-semibold tabular-nums">
                      {loc.total.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-right text-emerald-700 tabular-nums">
                      {loc.active.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-right text-zinc-600 tabular-nums">
                      {(loc.pending + loc.inactive).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          onViewLiveByFilter({
                            liveLocation: loc.location,
                            ...(systemFilter ? { liveVendor: systemFilter } : {}),
                          })
                        }
                        className="text-xs font-medium text-[#2d5c86] hover:underline"
                      >
                        View
                      </button>
                    </td>
                  </tr>
                ))}
                {locationRows.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-xs text-[#52525b]">
                      No location data for the current filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white border border-zinc-200 rounded-[20px] overflow-hidden">
          <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-[#111111]">Terminals by Branch</h3>
              <p className="text-xs text-[#52525b]">Live deployments and UAT activity per branch</p>
            </div>
            <span className="text-xs text-zinc-500 tabular-nums">
              {branchRows.length} branch{branchRows.length === 1 ? '' : 'es'}
            </span>
          </div>
          <div className="overflow-x-auto max-h-[360px]">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-zinc-50 border-b border-zinc-200 text-zinc-600 font-semibold">
                <tr>
                  <th className="py-2.5 px-4 whitespace-nowrap">BRANCH CODE</th>
                  <th className="py-2.5 px-4">BRANCHES NAME</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Live</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">UAT Testing</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">UAT Returned</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {branchRows.map((b) => (
                  <tr key={`${b.branchCode}-${b.branchName}`} className="hover:bg-zinc-50">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-zinc-700 whitespace-nowrap">
                      {b.branchCode}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-[#111111]">{b.branchName}</td>
                    <td className="py-2.5 px-4 text-right font-medium text-emerald-700 tabular-nums">
                      {b.liveTotal.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-right text-zinc-700 tabular-nums">
                      {b.uatIssued.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-right text-zinc-600 tabular-nums">
                      {b.uatReturned.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-right font-semibold text-[#111111] tabular-nums">
                      {b.totalHandled.toLocaleString()}
                    </td>
                  </tr>
                ))}
                {branchRows.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-xs text-[#52525b]">
                      No branch activity for the current filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

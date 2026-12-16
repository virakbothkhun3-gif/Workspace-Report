import { useEffect, useMemo, useState } from 'react';
import { Download, Pencil, Plus, Search, X } from 'lucide-react';
import { findStaffDirectoryEntry } from '../data/staffDirectory';
import { LiveTerminal, MasterLists } from '../types/pos';
import { formatBranchEntry, parseBranchEntry } from '../utils/branchHelpers';
import {
  PeriodFilterValue,
  createDefaultPeriodFilter,
  extractAvailableYears,
  matchesPeriodFilter,
} from '../utils/dateFilter';
import { exportLiveToFile } from '../utils/excelSync';
import {
  ParsedInstallByEntry,
  deriveBranchesFromInstallBy,
  parseInstallByEntry,
} from '../utils/staffEntryHelpers';
import { normalizeLiveMonthLabel } from '../utils/uatHelpers';
import { PeriodFilterControl } from './PeriodFilterControl';

interface LiveTerminalsViewProps {
  terminals: LiveTerminal[];
  masterLists: MasterLists;
  initialLocationFilter: string;
  initialPosTypeFilter: string;
  initialVendorFilter: string;
  initialMissingSystemOnly: boolean;
  initialYearFilter?: string;
  initialMonthFilter?: string;
  initialInstallerFilter?: string;
  onClearExternalFilters: () => void;
  onOpenAddModal: () => void;
  onOpenEditModal: (terminal: LiveTerminal) => void;
  onNotifyExport: (message: string) => void;
}

const PAGE_SIZE = 50;

function LiveStatusBadge({ status }: { status: string }) {
  const upper = status.toUpperCase();
  const styles =
    upper === 'LIVE'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : upper === 'PENDING'
        ? 'bg-amber-50 text-amber-800 border-amber-200'
        : 'bg-red-50 text-red-700 border-red-200';

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium border whitespace-nowrap ${styles}`}
    >
      {upper || 'LIVE'}
    </span>
  );
}

export function LiveTerminalsView({
  terminals,
  masterLists,
  initialLocationFilter,
  initialPosTypeFilter,
  initialVendorFilter,
  initialMissingSystemOnly,
  initialYearFilter = '',
  initialMonthFilter = '',
  initialInstallerFilter = '',
  onClearExternalFilters,
  onOpenAddModal,
  onOpenEditModal,
  onNotifyExport,
}: LiveTerminalsViewProps) {
  const [search, setSearch] = useState('');
  const [locationFilter, setLocationFilter] = useState(initialLocationFilter);
  const [posTypeFilter, setPosTypeFilter] = useState(initialPosTypeFilter);
  const [systemFilter, setSystemFilter] = useState(
    initialMissingSystemOnly ? '__MISSING__' : initialVendorFilter
  );
  const [statusFilter, setStatusFilter] = useState('');
  const [installerFilter, setInstallerFilter] = useState(initialInstallerFilter);
  const [branchFilter, setBranchFilter] = useState('');
  const [periodFilter, setPeriodFilter] = useState<PeriodFilterValue>(() => {
    const base = createDefaultPeriodFilter(initialYearFilter);
    if (initialMonthFilter && /^\d{4}-\d{2}$/.test(initialMonthFilter)) {
      return {
        ...base,
        mode: 'month',
        year: initialMonthFilter.slice(0, 4),
        month: initialMonthFilter,
      };
    }
    return base;
  });
  const [page, setPage] = useState(1);

  useEffect(() => {
    setLocationFilter(initialLocationFilter);
  }, [initialLocationFilter]);

  useEffect(() => {
    setPosTypeFilter(initialPosTypeFilter);
  }, [initialPosTypeFilter]);

  useEffect(() => {
    setInstallerFilter(initialInstallerFilter);
  }, [initialInstallerFilter]);

  useEffect(() => {
    if (initialMissingSystemOnly) {
      setSystemFilter('__MISSING__');
    } else if (initialVendorFilter) {
      setSystemFilter(initialVendorFilter);
    } else {
      setSystemFilter('');
    }
  }, [initialMissingSystemOnly, initialVendorFilter]);

  useEffect(() => {
    if (initialMonthFilter && /^\d{4}-\d{2}$/.test(initialMonthFilter)) {
      setPeriodFilter((prev) => ({
        ...prev,
        mode: 'month',
        year: initialMonthFilter.slice(0, 4),
        month: initialMonthFilter,
      }));
    } else if (initialYearFilter) {
      setPeriodFilter(createDefaultPeriodFilter(initialYearFilter));
    } else {
      setPeriodFilter((prev) => (prev.mode === 'all' ? prev : { ...prev, mode: 'all' }));
    }
  }, [initialYearFilter, initialMonthFilter]);

  useEffect(() => {
    setPage(1);
  }, [
    search,
    locationFilter,
    posTypeFilter,
    systemFilter,
    statusFilter,
    installerFilter,
    branchFilter,
    periodFilter,
  ]);

  const locationOptions = useMemo(() => {
    return Array.from(new Set(terminals.map((t) => t.location).filter(Boolean))).sort();
  }, [terminals]);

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

  const installerOptions = useMemo(() => {
    const set = new Set<string>(
      (masterLists.installBy ?? [])
        .map((entry) => parseInstallByEntry(entry).name)
        .filter(Boolean)
    );
    for (const t of terminals) {
      if (t.installerName?.trim()) set.add(t.installerName.trim());
    }
    return Array.from(set).sort();
  }, [terminals, masterLists.installBy]);

  const branchOptions = useMemo(() => {
    const map = new Map<string, string>();
    const combinedBranches = deriveBranchesFromInstallBy(
      masterLists.installBy ?? [],
      masterLists.branches ?? []
    );
    for (const entry of combinedBranches) {
      const parsed = parseBranchEntry(entry);
      if (parsed.code) {
        map.set(parsed.code.toLowerCase(), formatBranchEntry(parsed.code, parsed.name));
      }
    }
    for (const t of terminals) {
      const code = t.branchCode?.trim();
      const name = t.branchName?.trim();
      if (code && !map.has(code.toLowerCase())) {
        map.set(code.toLowerCase(), formatBranchEntry(code, name || code));
      }
    }
    return Array.from(map.entries())
      .map(([, label]) => parseBranchEntry(label))
      .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  }, [terminals, masterLists.installBy, masterLists.branches]);

  const availableYears = useMemo(
    () =>
      extractAvailableYears([
        ...terminals.map((t) => t.integratedDate),
        ...terminals.map((t) => normalizeLiveMonthLabel(t.month, t.integratedDate)),
      ]),
    [terminals]
  );

  const missingSystemCount = useMemo(
    () => terminals.filter((t) => !t.systemCompany?.trim()).length,
    [terminals]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return terminals.filter((t) => {
      const displayMonth = normalizeLiveMonthLabel(t.month, t.integratedDate);
      if (!matchesPeriodFilter(t.integratedDate, periodFilter, displayMonth)) return false;
      if (locationFilter && t.location !== locationFilter) return false;
      if (posTypeFilter && t.posType !== posTypeFilter) return false;
      if (statusFilter && t.status.toUpperCase() !== statusFilter.toUpperCase()) return false;
      if (
        installerFilter &&
        (t.installerName ?? '').trim().toLowerCase() !== installerFilter.toLowerCase()
      ) {
        return false;
      }
      if (
        branchFilter &&
        (t.branchCode ?? '').trim().toLowerCase() !== branchFilter.toLowerCase()
      ) {
        return false;
      }
      if (systemFilter === '__MISSING__' && t.systemCompany?.trim() !== '') return false;
      if (
        systemFilter &&
        systemFilter !== '__MISSING__' &&
        t.systemCompany.toLowerCase() !== systemFilter.toLowerCase()
      ) {
        return false;
      }

      if (!q) return true;
      const staffEntry = staffLookup.get((t.installerName ?? '').trim().toLowerCase());
      const directoryEntry = findStaffDirectoryEntry(t.installerName ?? '');
      const staffId = staffEntry?.staffId || directoryEntry?.staffId || '';
      return (
        displayMonth.toLowerCase().includes(q) ||
        t.tid.toLowerCase().includes(q) ||
        t.mid.toLowerCase().includes(q) ||
        t.outletName.toLowerCase().includes(q) ||
        t.address.toLowerCase().includes(q) ||
        (t.installerName ?? '').toLowerCase().includes(q) ||
        staffId.toLowerCase().includes(q) ||
        (t.branchCode ?? '').toLowerCase().includes(q) ||
        (t.branchName ?? '').toLowerCase().includes(q) ||
        (t.groupTelegram ?? '').toLowerCase().includes(q)
      );
    });
  }, [
    terminals,
    search,
    locationFilter,
    posTypeFilter,
    systemFilter,
    statusFilter,
    installerFilter,
    branchFilter,
    periodFilter,
    staffLookup,
  ]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const hasActiveFilters = Boolean(
    search ||
      locationFilter ||
      posTypeFilter ||
      systemFilter ||
      statusFilter ||
      installerFilter ||
      branchFilter ||
      periodFilter.mode !== 'all'
  );

  return (
    <div className="space-y-3">
      {/* Filter & Actions Bar */}
      <div className="bg-white border border-zinc-200 rounded-[18px] p-3.5 sm:p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="h-4 w-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Fast search by TID, MID, Outlet, Installer, Branch..."
              className="w-full rounded-full border border-zinc-300 pl-10 pr-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#2d5c86]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                exportLiveToFile(filtered, 'csv', masterLists.installBy);
                onNotifyExport(`Exported ${filtered.length.toLocaleString()} live rows to CSV.`);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-700 bg-white border border-zinc-300 rounded-full hover:bg-zinc-100 whitespace-nowrap transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => {
                exportLiveToFile(filtered, 'xlsx', masterLists.installBy);
                onNotifyExport(`Exported ${filtered.length.toLocaleString()} live rows to Excel (.xlsx).`);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-700 bg-white border border-zinc-300 rounded-full hover:bg-zinc-100 whitespace-nowrap transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              Export XLSX
            </button>
            <button
              type="button"
              onClick={onOpenAddModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#111111] rounded-full hover:bg-zinc-800 whitespace-nowrap transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Live Terminal
            </button>
          </div>
        </div>

        {/* Multi-column Dropdown & Day/Month/Year Period Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              className="rounded-full border border-zinc-300 px-3 py-1.5 text-xs bg-white text-zinc-700 focus:outline-none focus:ring-2 focus:ring-[#2d5c86]"
              aria-label="Filter by location"
            >
              <option value="">All Locations</option>
              {locationOptions.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>

            <select
              value={posTypeFilter}
              onChange={(e) => setPosTypeFilter(e.target.value)}
              className="rounded-full border border-zinc-300 px-3 py-1.5 text-xs bg-white text-zinc-700 focus:outline-none focus:ring-2 focus:ring-[#2d5c86]"
              aria-label="Filter by POS Type"
            >
              <option value="">All POS Types</option>
              {masterLists.posType.map((model) => (
                <option key={model} value={model}>
                  {model}
                </option>
              ))}
            </select>

            <select
              value={systemFilter}
              onChange={(e) => setSystemFilter(e.target.value)}
              className="rounded-full border border-zinc-300 px-3 py-1.5 text-xs bg-white text-zinc-700 focus:outline-none focus:ring-2 focus:ring-[#2d5c86]"
              aria-label="Filter by System Company"
            >
              <option value="">All System Companies</option>
              <option value="__MISSING__">
                Missing System Company ({missingSystemCount.toLocaleString()})
              </option>
              {masterLists.systemTeam.map((sys) => (
                <option key={sys} value={sys}>
                  {sys}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-full border border-zinc-300 px-3 py-1.5 text-xs bg-white text-zinc-700 focus:outline-none focus:ring-2 focus:ring-[#2d5c86]"
              aria-label="Filter by Status"
            >
              <option value="">All Statuses</option>
              {masterLists.liveStatus.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <select
              value={installerFilter}
              onChange={(e) => setInstallerFilter(e.target.value)}
              className="rounded-full border border-zinc-300 px-3 py-1.5 text-xs bg-white text-zinc-700 focus:outline-none focus:ring-2 focus:ring-[#2d5c86]"
              aria-label="Filter by Installer Name"
            >
              <option value="">All Installers</option>
              {installerOptions.map((staff) => (
                <option key={staff} value={staff}>
                  {staff}
                </option>
              ))}
            </select>

            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="rounded-full border border-zinc-300 px-3 py-1.5 text-xs bg-white text-zinc-700 focus:outline-none focus:ring-2 focus:ring-[#2d5c86] max-w-[200px]"
              aria-label="Filter by Branch"
            >
              <option value="">All Branches</option>
              {branchOptions.map((b) => (
                <option key={b.code} value={b.code}>
                  {b.code} — {b.name}
                </option>
              ))}
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setLocationFilter('');
                  setPosTypeFilter('');
                  setSystemFilter('');
                  setStatusFilter('');
                  setInstallerFilter('');
                  setBranchFilter('');
                  setPeriodFilter((prev) => ({ ...prev, mode: 'all' }));
                  onClearExternalFilters();
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-zinc-600 hover:text-[#111111] rounded-full hover:bg-zinc-100"
              >
                <X className="h-3.5 w-3.5" />
                Reset filters
              </button>
            )}
          </div>

          <PeriodFilterControl
            value={periodFilter}
            onChange={setPeriodFilter}
            availableYears={availableYears}
            compact
          />
        </div>
      </div>

      {/* Integrations Live Grid — Exact 19 Columns */}
      <div className="bg-white border border-zinc-200 rounded-[18px] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-zinc-50 border-b border-zinc-200 text-zinc-700 font-semibold">
                <th className="py-2 px-2.5 whitespace-nowrap">No.</th>
                <th className="py-2 px-2.5 whitespace-nowrap">Month</th>
                <th className="py-2 px-2.5 whitespace-nowrap">POS Type</th>
                <th className="py-2 px-2.5 whitespace-nowrap min-w-[160px]">Outlet Name</th>
                <th className="py-2 px-2.5 whitespace-nowrap min-w-[160px]">Address</th>
                <th className="py-2 px-2.5 whitespace-nowrap">MID</th>
                <th className="py-2 px-2.5 whitespace-nowrap">TID</th>
                <th className="py-2 px-2.5 whitespace-nowrap">Location</th>
                <th className="py-2 px-2.5 whitespace-nowrap">Service Type</th>
                <th className="py-2 px-2.5 whitespace-nowrap">Merchant Type</th>
                <th className="py-2 px-2.5 whitespace-nowrap">System Company</th>
                <th className="py-2 px-2.5 whitespace-nowrap">Status</th>
                <th className="py-2 px-2.5 whitespace-nowrap">Integrated Date</th>
                <th className="py-2 px-2.5 whitespace-nowrap">Staff ID</th>
                <th className="py-2 px-2.5 whitespace-nowrap">Install By</th>
                <th className="py-2 px-2.5 whitespace-nowrap">BRANCH CODE</th>
                <th className="py-2 px-2.5 whitespace-nowrap min-w-[140px]">BRANCHES NAME</th>
                <th className="py-2 px-2.5 whitespace-nowrap">Group Telegram</th>
                <th className="py-2 px-2.5 whitespace-nowrap sticky right-0 z-10 bg-zinc-50 border-l border-zinc-200 text-right">
                  Edit
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {pageRows.map((row) => {
                const missingSystem = !row.systemCompany?.trim();
                const displayMonth = normalizeLiveMonthLabel(row.month, row.integratedDate);
                const staffEntry = staffLookup.get((row.installerName ?? '').trim().toLowerCase());
                const directoryEntry = findStaffDirectoryEntry(row.installerName ?? '');
                const resolvedStaffId = staffEntry?.staffId || directoryEntry?.staffId || '';
                const resolvedBranchCode =
                  row.branchCode || staffEntry?.branchCode || directoryEntry?.branchCode || '';
                const resolvedBranchName =
                  row.branchName || staffEntry?.branchName || directoryEntry?.branchName || '';
                return (
                  <tr
                    key={row.id}
                    className={`group transition-colors ${
                      missingSystem
                        ? 'bg-amber-50/60 hover:bg-amber-50'
                        : 'hover:bg-zinc-50'
                    }`}
                  >
                    <td className="py-2 px-2.5 tabular-nums text-zinc-500 whitespace-nowrap">
                      {row.no}
                    </td>
                    <td className="py-2 px-2.5 whitespace-nowrap text-zinc-600">
                      {displayMonth || '—'}
                    </td>
                    <td className="py-2 px-2.5 whitespace-nowrap text-zinc-700">
                      {row.posType}
                    </td>
                    <td
                      className="py-2 px-2.5 font-medium text-[#111111] max-w-[180px] truncate"
                      title={row.outletName}
                    >
                      {row.outletName}
                    </td>
                    <td
                      className="py-2 px-2.5 text-zinc-600 max-w-[185px] truncate"
                      title={row.address}
                    >
                      {row.address || '—'}
                    </td>
                    <td className="py-2 px-2.5 font-mono tabular-nums text-zinc-600 whitespace-nowrap">
                      {row.mid || '—'}
                    </td>
                    <td className="py-2 px-2.5 font-mono tabular-nums font-medium text-[#111111] whitespace-nowrap">
                      {row.tid}
                    </td>
                    <td className="py-2 px-2.5 whitespace-nowrap text-zinc-700">
                      {row.location}
                    </td>
                    <td className="py-2 px-2.5 whitespace-nowrap text-zinc-600">
                      {row.serviceType || '—'}
                    </td>
                    <td className="py-2 px-2.5 whitespace-nowrap text-zinc-600">
                      {row.merchantType || '—'}
                    </td>
                    <td className="py-2 px-2.5 whitespace-nowrap">
                      {row.systemCompany ? (
                        <span className="font-medium text-zinc-800">{row.systemCompany}</span>
                      ) : (
                        <span className="text-amber-800 font-medium">Missing System Co.</span>
                      )}
                    </td>
                    <td className="py-2 px-2.5 whitespace-nowrap">
                      <LiveStatusBadge status={row.status} />
                    </td>
                    <td className="py-2 px-2.5 tabular-nums whitespace-nowrap text-zinc-700">
                      {row.integratedDate}
                    </td>
                    <td className="py-2 px-2.5 font-mono tabular-nums whitespace-nowrap text-zinc-600">
                      {resolvedStaffId || '—'}
                    </td>
                    <td className="py-2 px-2.5 whitespace-nowrap text-zinc-700">
                      {row.installerName || '—'}
                    </td>
                    <td className="py-2 px-2.5 font-mono tabular-nums whitespace-nowrap text-zinc-700">
                      {resolvedBranchCode || '—'}
                    </td>
                    <td
                      className="py-2 px-2.5 whitespace-nowrap text-zinc-700 max-w-[165px] truncate"
                      title={resolvedBranchName}
                    >
                      {resolvedBranchName || '—'}
                    </td>
                    <td
                      className="py-2 px-2.5 whitespace-nowrap text-zinc-600 max-w-[160px] truncate"
                      title={row.groupTelegram}
                    >
                      {row.groupTelegram || '—'}
                    </td>
                    <td
                      className={`py-1.5 px-2.5 sticky right-0 z-10 border-l border-zinc-200 text-right ${
                        missingSystem
                          ? 'bg-amber-50/95 group-hover:bg-amber-50'
                          : 'bg-white group-hover:bg-zinc-50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onOpenEditModal(row)}
                        className="p-1.5 rounded-full text-zinc-600 hover:text-[#111111] hover:bg-zinc-100"
                        title="Edit Live terminal"
                        aria-label={`Edit ${row.outletName}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}

              {pageRows.length === 0 && (
                <tr>
                  <td colSpan={19} className="py-10 text-center text-sm text-[#52525b]">
                    No Live terminals match your search or filter criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-4 py-2.5 border-t border-zinc-200 bg-zinc-50 flex flex-wrap items-center justify-between gap-3 text-xs text-[#52525b]">
          <div className="tabular-nums">
            Showing{' '}
            <span className="font-medium text-[#111111]">
              {filtered.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1}
            </span>
            –
            <span className="font-medium text-[#111111]">
              {Math.min(safePage * PAGE_SIZE, filtered.length)}
            </span>{' '}
            of{' '}
            <span className="font-medium text-[#111111]">
              {filtered.length.toLocaleString()}
            </span>{' '}
            live terminals
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3.5 py-1.5 rounded-full border border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Previous
            </button>
            <span className="tabular-nums font-medium text-zinc-700">
              Page {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3.5 py-1.5 rounded-full border border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

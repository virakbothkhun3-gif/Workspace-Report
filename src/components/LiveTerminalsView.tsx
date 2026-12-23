import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Download,
  Filter,
  LayoutGrid,
  Pencil,
  Plus,
  Search,
  Table2,
  X,
} from 'lucide-react';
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
import { isMidTidMismatch } from '../utils/installerHelpers';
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
  canExport?: boolean;
  canEdit?: boolean;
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

const MONTH_INDEX: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

function getMonthSortScore(label: string): number {
  const m = label.trim().match(/^([A-Za-z]{3})\s+(\d{4})$/);
  if (!m) return 0;
  const monthNum = MONTH_INDEX[m[1].toLowerCase()] ?? 0;
  const yearNum = Number(m[2]);
  return yearNum * 100 + monthNum;
}

interface ColumnFiltersState {
  no: string;
  month: string;
  outletName: string;
  address: string;
  mid: string;
  tid: string;
  serviceType: string;
  merchantType: string;
  integratedDate: string;
  groupTelegram: string;
  remark: string;
}

const EMPTY_COLUMN_FILTERS: ColumnFiltersState = {
  no: '',
  month: '',
  outletName: '',
  address: '',
  mid: '',
  tid: '',
  serviceType: '',
  merchantType: '',
  integratedDate: '',
  groupTelegram: '',
  remark: '',
};

type SortKey =
  | 'no'
  | 'month'
  | 'posType'
  | 'outletName'
  | 'address'
  | 'mid'
  | 'tid'
  | 'location'
  | 'serviceType'
  | 'merchantType'
  | 'systemCompany'
  | 'status'
  | 'integratedDate'
  | 'groupTelegram'
  | 'remark';

function LiveStatusBadge({ status }: { status: string }) {
  const upper = status.toUpperCase();
  const styles =
    upper === 'LIVE'
      ? 'bg-emerald-50 dark:bg-emerald-500/18 text-emerald-700 dark:text-emerald-300'
      : upper === 'PENDING'
        ? 'bg-amber-50 dark:bg-amber-500/16 text-amber-800 dark:text-amber-300'
        : 'bg-red-50 dark:bg-red-500/16 text-red-700 dark:text-red-300';

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium whitespace-nowrap ${styles}`}
    >
      {upper || 'LIVE'}
    </span>
  );
}

export function LiveTerminalsView({
  terminals,
  masterLists,
  canExport = true,
  canEdit = true,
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
  const [showTableFilters, setShowTableFilters] = useState(true);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>(EMPTY_COLUMN_FILTERS);
  const [sortConfig, setSortConfig] = useState<{
    key: SortKey | null;
    direction: 'asc' | 'desc';
  }>({ key: null, direction: 'asc' });
  const [page, setPage] = useState(1);
  const [mobileView, setMobileView] = useState<'cards' | 'table'>('cards');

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
    columnFilters,
    sortConfig,
  ]);

  const locationOptions = useMemo(() => {
    return Array.from(new Set(terminals.map((t) => t.location).filter(Boolean))).sort();
  }, [terminals]);

  const monthOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of terminals) {
      const label = normalizeLiveMonthLabel(t.month, t.integratedDate).trim();
      if (label && !map.has(label.toLowerCase())) {
        map.set(label.toLowerCase(), label);
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      const diff = getMonthSortScore(b) - getMonthSortScore(a);
      return diff !== 0 ? diff : a.localeCompare(b);
    });
  }, [terminals]);

  const posTypeOptions = useMemo(() => {
    const set = new Set<string>(masterLists.posType ?? []);
    for (const t of terminals) {
      if (t.posType?.trim()) set.add(t.posType.trim());
    }
    return Array.from(set).sort();
  }, [terminals, masterLists.posType]);

  const serviceTypeOptions = useMemo(() => {
    const set = new Set<string>();
    for (const t of terminals) {
      if (t.serviceType?.trim()) set.add(t.serviceType.trim());
    }
    return Array.from(set).sort();
  }, [terminals]);

  const merchantTypeOptions = useMemo(() => {
    const set = new Set<string>(masterLists.merchantType ?? []);
    for (const t of terminals) {
      if (t.merchantType?.trim()) set.add(t.merchantType.trim());
    }
    return Array.from(set).sort();
  }, [terminals, masterLists.merchantType]);

  const systemCompanyOptions = useMemo(() => {
    const set = new Set<string>(masterLists.systemTeam ?? []);
    for (const t of terminals) {
      if (t.systemCompany?.trim()) set.add(t.systemCompany.trim());
    }
    return Array.from(set).sort();
  }, [terminals, masterLists.systemTeam]);

  const statusOptions = useMemo(() => {
    const set = new Set<string>((masterLists.liveStatus ?? []).map((s) => s.toUpperCase()));
    for (const t of terminals) {
      if (t.status?.trim()) set.add(t.status.trim().toUpperCase());
    }
    return Array.from(set);
  }, [terminals, masterLists.liveStatus]);

  const statusCounts = useMemo(() => {
    let live = 0;
    let pending = 0;
    let inactive = 0;
    for (const t of terminals) {
      const upper = (t.status || '').trim().toUpperCase();
      if (upper === 'LIVE') live += 1;
      else if (upper === 'PENDING') pending += 1;
      else if (upper === 'INACTIVE') inactive += 1;
    }
    return { live, pending, inactive };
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

  const updateColumnFilter = <K extends keyof ColumnFiltersState>(
    key: K,
    value: ColumnFiltersState[K]
  ) => {
    setColumnFilters((prev) => ({ ...prev, [key]: value }));
  };

  const toggleSort = (key: SortKey) => {
    setSortConfig((prev) => {
      if (prev.key !== key) return { key, direction: 'asc' };
      if (prev.direction === 'asc') return { key, direction: 'desc' };
      return { key: null, direction: 'asc' };
    });
  };

  const clearTableFilters = () => {
    setColumnFilters(EMPTY_COLUMN_FILTERS);
    setLocationFilter('');
    setPosTypeFilter('');
    setSystemFilter('');
    setStatusFilter('');
    onClearExternalFilters();
  };

  const activeTableFilterCount = useMemo(() => {
    const colCount = Object.values(columnFilters).filter((v) => v.trim() !== '').length;
    return (
      colCount +
      (locationFilter ? 1 : 0) +
      (posTypeFilter ? 1 : 0) +
      (systemFilter ? 1 : 0) +
      (statusFilter ? 1 : 0)
    );
  }, [columnFilters, locationFilter, posTypeFilter, systemFilter, statusFilter]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const cfNo = columnFilters.no.trim().toLowerCase();
    const cfMonth = columnFilters.month.trim().toLowerCase();
    const cfOutlet = columnFilters.outletName.trim().toLowerCase();
    const cfAddress = columnFilters.address.trim().toLowerCase();
    const cfMid = columnFilters.mid.trim().toLowerCase();
    const cfTid = columnFilters.tid.trim().toLowerCase();
    const cfService = columnFilters.serviceType.trim().toLowerCase();
    const cfMerchant = columnFilters.merchantType.trim().toLowerCase();
    const cfDate = columnFilters.integratedDate.trim().toLowerCase();
    const cfTelegram = columnFilters.groupTelegram.trim().toLowerCase();
    const cfRemark = columnFilters.remark.trim().toLowerCase();

    const matched = terminals.filter((t) => {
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

      // Per-column filters
      if (cfNo && !String(t.no).toLowerCase().includes(cfNo)) return false;
      if (cfMonth && displayMonth.trim().toLowerCase() !== cfMonth) return false;
      if (cfOutlet && !t.outletName.toLowerCase().includes(cfOutlet)) return false;
      if (cfAddress && !t.address.toLowerCase().includes(cfAddress)) return false;
      if (cfMid && !t.mid.toLowerCase().includes(cfMid)) return false;
      if (cfTid && !t.tid.toLowerCase().includes(cfTid)) return false;
      if (cfService && (t.serviceType || '').trim().toLowerCase() !== cfService) return false;
      if (cfMerchant && (t.merchantType || '').trim().toLowerCase() !== cfMerchant) return false;
      if (cfDate && !t.integratedDate.toLowerCase().includes(cfDate)) return false;
      if (cfTelegram && !(t.groupTelegram || '').toLowerCase().includes(cfTelegram)) return false;
      if (cfRemark && !(t.remark || '').toLowerCase().includes(cfRemark)) return false;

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
        t.systemCompany.toLowerCase().includes(q) ||
        (t.installerName ?? '').toLowerCase().includes(q) ||
        staffId.toLowerCase().includes(q) ||
        (t.branchCode ?? '').toLowerCase().includes(q) ||
        (t.branchName ?? '').toLowerCase().includes(q) ||
        (t.groupTelegram ?? '').toLowerCase().includes(q) ||
        (t.remark ?? '').toLowerCase().includes(q)
      );
    });

    if (!sortConfig.key) return matched;
    const key = sortConfig.key;
    const dir = sortConfig.direction === 'asc' ? 1 : -1;
    return [...matched].sort((a, b) => {
      if (key === 'no') {
        return ((a.no || 0) - (b.no || 0)) * dir;
      }
      if (key === 'month') {
        const ma = normalizeLiveMonthLabel(a.month, a.integratedDate);
        const mb = normalizeLiveMonthLabel(b.month, b.integratedDate);
        const sa = getMonthSortScore(ma);
        const sb = getMonthSortScore(mb);
        if (sa !== sb) return (sa - sb) * dir;
        return ma.localeCompare(mb) * dir;
      }
      const va = String(a[key] ?? '').trim();
      const vb = String(b[key] ?? '').trim();
      if (!va && !vb) return 0;
      if (!va) return 1;
      if (!vb) return -1;
      return va.localeCompare(vb, undefined, { numeric: true, sensitivity: 'base' }) * dir;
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
    columnFilters,
    sortConfig,
    staffLookup,
  ]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const hasActiveFilters = Boolean(
    search ||
      installerFilter ||
      branchFilter ||
      periodFilter.mode !== 'all' ||
      activeTableFilterCount > 0
  );

  const renderSortIcon = (key: SortKey) => {
    if (sortConfig.key !== key) {
      return <ArrowUpDown className="h-3 w-3 text-zinc-300 dark:text-[#587e9e] group-hover:text-zinc-500 dark:group-hover:text-[#9cbcd4] shrink-0" />;
    }
    return sortConfig.direction === 'asc' ? (
      <ArrowUp className="h-3 w-3 text-[#2d5c86] dark:text-[#7bc0ed] shrink-0" />
    ) : (
      <ArrowDown className="h-3 w-3 text-[#2d5c86] dark:text-[#7bc0ed] shrink-0" />
    );
  };

  return (
    <div className="space-y-3">
      {/* Filter & Actions Bar */}
      <div className="glass-surface rounded-[18px] p-3.5 sm:p-4 space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5">
          <div className="relative w-full sm:flex-1 sm:min-w-[240px] sm:max-w-md">
            <Search className="h-4 w-4 text-zinc-400 dark:text-[#6f96b6] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Fast search by TID, MID, Outlet, System Co., Group, Remark..."
              className="w-full min-h-[40px] rounded-full bg-white/85 dark:bg-[#102d48]/82 hover:bg-white dark:hover:bg-[#163a5c] focus:bg-white dark:focus:bg-[#133250] backdrop-blur-sm shadow-xs pl-10 pr-4 py-2 text-xs sm:text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!canExport}
              onClick={() => {
                if (!canExport) return;
                exportLiveToFile(filtered, 'csv', masterLists.installBy);
                onNotifyExport(`Exported ${filtered.length.toLocaleString()} live rows to CSV.`);
              }}
              title={
                canExport ? 'Export Live rows to CSV' : 'Admin only — operators cannot export data'
              }
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] bg-white/85 dark:bg-[#102d48]/82 backdrop-blur-sm shadow-xs rounded-full hover:bg-white dark:hover:bg-[#163a5c] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white/85 dark:disabled:hover:bg-[#102d48]/82 whitespace-nowrap transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="sm:hidden">CSV</span>
              <span className="hidden sm:inline">Export CSV</span>
            </button>
            <button
              type="button"
              disabled={!canExport}
              onClick={() => {
                if (!canExport) return;
                exportLiveToFile(filtered, 'xlsx', masterLists.installBy);
                onNotifyExport(
                  `Exported ${filtered.length.toLocaleString()} live rows to Excel (.xlsx).`
                );
              }}
              title={
                canExport ? 'Export Live rows to XLSX' : 'Admin only — operators cannot export data'
              }
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] bg-white/85 dark:bg-[#102d48]/82 backdrop-blur-sm shadow-xs rounded-full hover:bg-white dark:hover:bg-[#163a5c] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white/85 dark:disabled:hover:bg-[#102d48]/82 whitespace-nowrap transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="sm:hidden">XLSX</span>
              <span className="hidden sm:inline">Export XLSX</span>
            </button>
            <button
              type="button"
              disabled={!canEdit}
              onClick={() => {
                if (!canEdit) return;
                onOpenAddModal();
              }}
              title={
                canEdit
                  ? 'Add Live Terminal'
                  : 'View-only account — cannot edit records'
              }
              className="min-h-[38px] ml-auto sm:ml-0 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-gradient-to-r from-[#4893C6] to-[#3478a8] rounded-full hover:brightness-105 shadow-sm disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:brightness-100 whitespace-nowrap transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Live Terminal
            </button>
          </div>
        </div>

        {/* Status Quick Pills, Secondary Filters & Period Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 max-w-full">
            <div className="inline-flex items-center rounded-full bg-slate-900/[0.06] dark:bg-white/[0.08] backdrop-blur-sm p-0.5 max-w-full overflow-x-auto cards-scroller">
              <button
                type="button"
                onClick={() => setStatusFilter('')}
                className={`min-h-[32px] px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === ''
                    ? 'bg-gradient-to-r from-[#4893C6] to-[#3478a8] text-white'
                    : 'text-zinc-700 dark:text-[#bdd5e7] hover:text-[#111111] dark:hover:text-white'
                }`}
              >
                All ({terminals.length.toLocaleString()})
              </button>
              <button
                type="button"
                onClick={() =>
                  setStatusFilter((prev) => (prev.toUpperCase() === 'LIVE' ? '' : 'LIVE'))
                }
                className={`min-h-[32px] px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap tabular-nums shrink-0 ${
                  statusFilter.toUpperCase() === 'LIVE'
                    ? 'bg-emerald-600 text-white'
                    : 'text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-500/22'
                }`}
              >
                LIVE ({statusCounts.live.toLocaleString()})
              </button>
              <button
                type="button"
                onClick={() =>
                  setStatusFilter((prev) => (prev.toUpperCase() === 'PENDING' ? '' : 'PENDING'))
                }
                className={`min-h-[32px] px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap tabular-nums shrink-0 ${
                  statusFilter.toUpperCase() === 'PENDING'
                    ? 'bg-amber-600 text-white'
                    : 'text-amber-800 dark:text-amber-300 hover:bg-amber-100/70 dark:hover:bg-amber-500/22'
                }`}
              >
                PENDING ({statusCounts.pending.toLocaleString()})
              </button>
              <button
                type="button"
                onClick={() =>
                  setStatusFilter((prev) => (prev.toUpperCase() === 'INACTIVE' ? '' : 'INACTIVE'))
                }
                className={`min-h-[32px] px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap tabular-nums shrink-0 ${
                  statusFilter.toUpperCase() === 'INACTIVE'
                    ? 'bg-red-600 text-white'
                    : 'text-red-800 dark:text-red-300 hover:bg-red-100/70 dark:hover:bg-red-500/22'
                }`}
              >
                INACTIVE ({statusCounts.inactive.toLocaleString()})
              </button>
            </div>

            {missingSystemCount > 0 && (
              <button
                type="button"
                onClick={() =>
                  setSystemFilter((prev) => (prev === '__MISSING__' ? '' : '__MISSING__'))
                }
                className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
                  systemFilter === '__MISSING__'
                    ? 'bg-amber-900 text-white'
                    : 'bg-amber-50 dark:bg-amber-500/16 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-500/25'
                }`}
              >
                Missing System ({missingSystemCount.toLocaleString()})
              </button>
            )}

            <select
              value={installerFilter}
              onChange={(e) => setInstallerFilter(e.target.value)}
              className="rounded-full px-3 py-1.5 text-xs bg-white/85 dark:bg-[#102d48]/82 hover:bg-white dark:hover:bg-[#163a5c] backdrop-blur-sm shadow-xs text-zinc-700 dark:text-[#bdd5e7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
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
              className="rounded-full px-3 py-1.5 text-xs bg-white/85 dark:bg-[#102d48]/82 hover:bg-white dark:hover:bg-[#163a5c] backdrop-blur-sm shadow-xs text-zinc-700 dark:text-[#bdd5e7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 max-w-[180px] transition-colors"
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
                  setInstallerFilter('');
                  setBranchFilter('');
                  setPeriodFilter((prev) => ({ ...prev, mode: 'all' }));
                  setSortConfig({ key: null, direction: 'asc' });
                  clearTableFilters();
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-zinc-600 dark:text-[#9cbcd4] hover:text-[#111111] dark:hover:text-white rounded-full hover:bg-zinc-100 dark:hover:bg-white/[0.09]"
              >
                <X className="h-3.5 w-3.5" />
                Reset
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

      {/* Integrations Live Grid — 15 Columns with In-Table Column Filters & Sorting */}
      <div className="glass-surface rounded-[18px] overflow-hidden">
        <div className="px-4 py-2.5 bg-white/35 dark:bg-white/[0.035] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#111111] dark:text-[#e6f1fa]">
              Integrations Live — Terminal Directory
            </h2>
            <p className="text-[11px] text-[#52525b] dark:text-[#9cbcd4]">
              Filter directly inside Month or any column below, or click any column header to sort.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="md:hidden inline-flex items-center rounded-full bg-slate-900/[0.06] dark:bg-white/[0.08] p-0.5"
              role="group"
              aria-label="Mobile layout switcher"
            >
              <button
                type="button"
                onClick={() => setMobileView('cards')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium transition-colors ${
                  mobileView === 'cards'
                    ? 'bg-gradient-to-r from-[#4893C6] to-[#3478a8] text-white shadow-sm'
                    : 'text-zinc-600 dark:text-[#9cbcd4]'
                }`}
              >
                <LayoutGrid className="h-3 w-3" />
                Cards
              </button>
              <button
                type="button"
                onClick={() => setMobileView('table')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium transition-colors ${
                  mobileView === 'table'
                    ? 'bg-gradient-to-r from-[#4893C6] to-[#3478a8] text-white shadow-sm'
                    : 'text-zinc-600 dark:text-[#9cbcd4]'
                }`}
              >
                <Table2 className="h-3 w-3" />
                Table
              </button>
            </div>
            {activeTableFilterCount > 0 && (
              <button
                type="button"
                onClick={clearTableFilters}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium bg-sky-100/80 dark:bg-[#133352]/82 text-[#2d5c86] dark:text-[#7bc0ed] hover:bg-sky-100 dark:hover:bg-sky-500/22 transition-colors"
              >
                <X className="h-3 w-3" />
                Clear Column Filters ({activeTableFilterCount})
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowTableFilters((prev) => !prev)}
              className={`hidden md:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                showTableFilters
                  ? 'bg-gradient-to-r from-[#4893C6] to-[#3478a8] text-white shadow-xs'
                  : 'bg-white/85 dark:bg-[#102d48]/82 text-zinc-700 dark:text-[#bdd5e7] shadow-xs hover:bg-white dark:hover:bg-[#163a5c]'
              }`}
            >
              <Filter className="h-3 w-3" />
              {showTableFilters ? 'Column Filters On' : 'Column Filters Off'}
            </button>
            <span className="text-xs text-zinc-500 dark:text-[#82a6c4] tabular-nums ml-1">
              Showing {pageRows.length} of {filtered.length.toLocaleString()} record
              {filtered.length === 1 ? '' : 's'}
            </span>
          </div>
        </div>

        {/* Mobile Card View (< md) */}
        {mobileView === 'cards' && (
          <div className="md:hidden divide-y divide-slate-900/[0.05] dark:divide-white/[0.06]">
            {pageRows.map((row) => {
              const missingSystem = !row.systemCompany?.trim();
              const displayMonth = normalizeLiveMonthLabel(row.month, row.integratedDate);
              return (
                <div
                  key={`card-${row.id}`}
                  className={`p-4 space-y-2.5 ${missingSystem ? 'bg-amber-50/70 dark:bg-amber-500/12' : 'bg-white/35 dark:bg-white/[0.035]'}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-zinc-500 dark:text-[#82a6c4] tabular-nums">
                        <span>#{row.no}</span>
                        <span>&middot;</span>
                        <span className="font-semibold text-[#111111] dark:text-[#e6f1fa]">TID {row.tid}</span>
                        {displayMonth && (
                          <>
                            <span>&middot;</span>
                            <span className="font-sans">{displayMonth}</span>
                          </>
                        )}
                      </div>
                      <h3 className="text-sm font-semibold text-[#111111] dark:text-[#e6f1fa] mt-0.5 leading-snug">
                        {row.outletName}
                      </h3>
                    </div>
                    <LiveStatusBadge status={row.status} />
                  </div>

                  <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                    <div className="min-w-0">
                      <span className="text-[11px] text-zinc-400 dark:text-[#6f96b6] block">System Company</span>
                      <span
                        className={`truncate block ${
                          row.systemCompany ? 'font-medium text-zinc-800 dark:text-[#d5e5f2]' : 'text-amber-800 dark:text-amber-300 font-medium'
                        }`}
                      >
                        {row.systemCompany || 'Missing System Co.'}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[11px] text-zinc-400 dark:text-[#6f96b6] block">POS Type</span>
                      <span className="text-zinc-700 dark:text-[#bdd5e7] truncate block">{row.posType || '—'}</span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[11px] text-zinc-400 dark:text-[#6f96b6] block">Location</span>
                      <span className="text-zinc-700 dark:text-[#bdd5e7] truncate block">{row.location || '—'}</span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[11px] text-zinc-400 dark:text-[#6f96b6] block">Integrated Date</span>
                      <span className="tabular-nums text-zinc-700 dark:text-[#bdd5e7] block">
                        {row.integratedDate || '—'}
                      </span>
                    </div>
                    <div className="col-span-2 min-w-0">
                      <span className="text-[11px] text-zinc-400 dark:text-[#6f96b6] block">Address</span>
                      <span className="text-zinc-700 dark:text-[#bdd5e7] whitespace-normal break-words leading-snug block">
                        {row.address || '—'}
                      </span>
                    </div>
                    {(row.mid || row.groupTelegram) && (
                      <div className="col-span-2 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-zinc-500 dark:text-[#82a6c4]">
                        {row.mid && (
                          <span className="inline-flex items-center gap-1.5 font-mono">
                            MID: {row.mid}
                            {isMidTidMismatch(row.mid, row.tid).mismatch && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-500/22 text-amber-800 dark:text-amber-200 text-[9px] font-sans font-semibold leading-none">
                                MID ≠ TID
                              </span>
                            )}
                          </span>
                        )}
                        {row.groupTelegram && <span className="truncate">TG: {row.groupTelegram}</span>}
                      </div>
                    )}
                    {row.remark && (
                      <div className="col-span-2 min-w-0">
                        <span className="text-[11px] text-zinc-400 dark:text-[#6f96b6] block">Remark</span>
                        <span className="text-zinc-600 dark:text-[#9cbcd4] whitespace-normal break-words leading-snug block">
                          {row.remark}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="pt-2 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-zinc-500 dark:text-[#82a6c4] truncate">
                      {[row.serviceType, row.merchantType].filter(Boolean).join(' · ') || 'Live POS'}
                    </span>
                    <button
                      type="button"
                      disabled={!canEdit}
                      onClick={() => {
                        if (!canEdit) return;
                        onOpenEditModal(row);
                      }}
                      className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] bg-zinc-100 dark:bg-white/[0.08] hover:bg-zinc-200 dark:hover:bg-white/[0.14] disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </button>
                  </div>
                </div>
              );
            })}

            {pageRows.length === 0 && (
              <div className="py-10 px-4 text-center text-sm text-[#52525b] dark:text-[#9cbcd4]">
                No Live terminals match your search or filter criteria.
              </div>
            )}
          </div>
        )}

        <div className={`${mobileView === 'table' ? 'block' : 'hidden md:block'} overflow-x-auto`}>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-white/75 dark:bg-[#102d48]/72 backdrop-blur-md border-b border-slate-900/[0.06] dark:border-white/[0.07] text-zinc-700 dark:text-[#bdd5e7] font-semibold">
                {(
                  [
                    { key: 'no', label: 'No.', extraClass: '' },
                    { key: 'month', label: 'Month', extraClass: '' },
                    { key: 'posType', label: 'POS Type', extraClass: '' },
                    { key: 'outletName', label: 'Outlet Name', extraClass: 'min-w-[160px]' },
                    { key: 'address', label: 'Address', extraClass: 'min-w-[260px]' },
                    { key: 'mid', label: 'MID', extraClass: '' },
                    { key: 'tid', label: 'TID', extraClass: 'w-[78px] max-w-[82px]' },
                    { key: 'location', label: 'Location', extraClass: '' },
                    { key: 'serviceType', label: 'Service Type', extraClass: '' },
                    { key: 'merchantType', label: 'Merchant Type', extraClass: '' },
                    { key: 'systemCompany', label: 'System Company', extraClass: '' },
                    { key: 'status', label: 'Status', extraClass: '' },
                    { key: 'integratedDate', label: 'Integrated Date', extraClass: '' },
                    { key: 'groupTelegram', label: 'Group Telegram', extraClass: '' },
                    { key: 'remark', label: 'Remark', extraClass: 'min-w-[160px]' },
                  ] as Array<{ key: SortKey; label: string; extraClass: string }>
                ).map((col) => (
                  <th
                    key={col.key}
                    className={`py-2 ${col.key === 'tid' ? 'px-1.5' : 'px-2.5'} whitespace-nowrap ${col.extraClass}`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort(col.key)}
                      className="group inline-flex items-center gap-1 hover:text-[#10243a] dark:hover:text-white transition-colors text-left font-semibold"
                      title={`Sort by ${col.label}`}
                    >
                      <span>{col.label}</span>
                      {col.key === 'month' && columnFilters.month && (
                        <span className="px-1.5 py-0.5 rounded bg-[#2d5c86] text-white text-[10px] font-semibold">
                          {columnFilters.month}
                        </span>
                      )}
                      {renderSortIcon(col.key)}
                    </button>
                  </th>
                ))}
                <th className="py-2 px-2.5 whitespace-nowrap sticky right-0 z-10 bg-slate-50/95 dark:bg-[#0d243b]/95 backdrop-blur-md shadow-[-8px_0_16px_-10px_rgba(15,23,42,0.12)] text-right">
                  Edit
                </th>
              </tr>

              {/* In-Table Column Filter Row */}
              {showTableFilters && (
                <tr className="bg-white/55 dark:bg-[#102d48]/50 border-b border-slate-900/[0.06] dark:border-white/[0.07]">
                  <th className="py-1 px-1.5 font-normal">
                    <input
                      type="text"
                      value={columnFilters.no}
                      onChange={(e) => updateColumnFilter('no', e.target.value)}
                      placeholder="#"
                      aria-label="Filter No."
                      className={`w-10 h-6.5 px-1.5 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 ${
                        columnFilters.no
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    />
                  </th>
                  <th className="py-1 px-1.5 font-normal">
                    <select
                      value={columnFilters.month}
                      onChange={(e) => updateColumnFilter('month', e.target.value)}
                      aria-label="Filter Month column"
                      className={`w-full min-w-[92px] h-6.5 px-1 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 ${
                        columnFilters.month
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    >
                      <option value="">All Months</option>
                      {monthOptions.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </th>
                  <th className="py-1 px-1.5 font-normal">
                    <select
                      value={posTypeFilter}
                      onChange={(e) => setPosTypeFilter(e.target.value)}
                      aria-label="Filter POS Type column"
                      className={`w-full min-w-[95px] h-6.5 px-1 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 ${
                        posTypeFilter
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    >
                      <option value="">All POS Types</option>
                      {posTypeOptions.map((model) => (
                        <option key={model} value={model}>
                          {model}
                        </option>
                      ))}
                    </select>
                  </th>
                  <th className="py-1 px-1.5 font-normal">
                    <input
                      type="text"
                      value={columnFilters.outletName}
                      onChange={(e) => updateColumnFilter('outletName', e.target.value)}
                      placeholder="Outlet..."
                      aria-label="Filter Outlet Name column"
                      className={`w-full min-w-[110px] h-6.5 px-1.5 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 ${
                        columnFilters.outletName
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    />
                  </th>
                  <th className="py-1 px-1.5 font-normal">
                    <input
                      type="text"
                      value={columnFilters.address}
                      onChange={(e) => updateColumnFilter('address', e.target.value)}
                      placeholder="Address..."
                      aria-label="Filter Address column"
                      className={`w-full min-w-[240px] h-6.5 px-1.5 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 ${
                        columnFilters.address
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    />
                  </th>
                  <th className="py-1 px-1.5 font-normal">
                    <input
                      type="text"
                      value={columnFilters.mid}
                      onChange={(e) => updateColumnFilter('mid', e.target.value)}
                      placeholder="MID..."
                      aria-label="Filter MID column"
                      className={`w-full min-w-[85px] h-6.5 px-1.5 rounded-md text-[11px] font-mono focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 ${
                        columnFilters.mid
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    />
                  </th>
                  <th className="py-1 px-1 font-normal w-[78px] max-w-[82px]">
                    <input
                      type="text"
                      value={columnFilters.tid}
                      onChange={(e) => updateColumnFilter('tid', e.target.value)}
                      placeholder="TID"
                      aria-label="Filter TID column"
                      className={`w-full max-w-[70px] min-w-0 h-6.5 px-1 rounded-md text-[11px] font-mono focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 ${
                        columnFilters.tid
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    />
                  </th>
                  <th className="py-1 px-1.5 font-normal">
                    <select
                      value={locationFilter}
                      onChange={(e) => setLocationFilter(e.target.value)}
                      aria-label="Filter Location column"
                      className={`w-full min-w-[95px] h-6.5 px-1 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 ${
                        locationFilter
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    >
                      <option value="">All Locations</option>
                      {locationOptions.map((loc) => (
                        <option key={loc} value={loc}>
                          {loc}
                        </option>
                      ))}
                    </select>
                  </th>
                  <th className="py-1 px-1.5 font-normal">
                    <select
                      value={columnFilters.serviceType}
                      onChange={(e) => updateColumnFilter('serviceType', e.target.value)}
                      aria-label="Filter Service Type column"
                      className={`w-full min-w-[92px] h-6.5 px-1 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 ${
                        columnFilters.serviceType
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    >
                      <option value="">All Service</option>
                      {serviceTypeOptions.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </th>
                  <th className="py-1 px-1.5 font-normal">
                    <select
                      value={columnFilters.merchantType}
                      onChange={(e) => updateColumnFilter('merchantType', e.target.value)}
                      aria-label="Filter Merchant Type column"
                      className={`w-full min-w-[96px] h-6.5 px-1 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 ${
                        columnFilters.merchantType
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    >
                      <option value="">All Types</option>
                      {merchantTypeOptions.map((mt) => (
                        <option key={mt} value={mt}>
                          {mt}
                        </option>
                      ))}
                    </select>
                  </th>
                  <th className="py-1 px-1.5 font-normal">
                    <select
                      value={systemFilter}
                      onChange={(e) => setSystemFilter(e.target.value)}
                      aria-label="Filter System Company column"
                      className={`w-full min-w-[115px] h-6.5 px-1 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 ${
                        systemFilter
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    >
                      <option value="">All Systems</option>
                      <option value="__MISSING__">
                        Missing ({missingSystemCount.toLocaleString()})
                      </option>
                      {systemCompanyOptions.map((sys) => (
                        <option key={sys} value={sys}>
                          {sys}
                        </option>
                      ))}
                    </select>
                  </th>
                  <th className="py-1 px-1.5 font-normal">
                    <select
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      aria-label="Filter Status column"
                      className={`w-full min-w-[82px] h-6.5 px-1 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 ${
                        statusFilter
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    >
                      <option value="">All Status</option>
                      {statusOptions.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </th>
                  <th className="py-1 px-1.5 font-normal">
                    <input
                      type="text"
                      value={columnFilters.integratedDate}
                      onChange={(e) => updateColumnFilter('integratedDate', e.target.value)}
                      placeholder="YYYY-MM-DD"
                      aria-label="Filter Integrated Date column"
                      className={`w-full min-w-[92px] h-6.5 px-1.5 rounded-md text-[11px] tabular-nums focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 ${
                        columnFilters.integratedDate
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    />
                  </th>
                  <th className="py-1 px-1.5 font-normal">
                    <input
                      type="text"
                      value={columnFilters.groupTelegram}
                      onChange={(e) => updateColumnFilter('groupTelegram', e.target.value)}
                      placeholder="Group..."
                      aria-label="Filter Group Telegram column"
                      className={`w-full min-w-[95px] h-6.5 px-1.5 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 ${
                        columnFilters.groupTelegram
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    />
                  </th>
                  <th className="py-1 px-1.5 font-normal">
                    <input
                      type="text"
                      value={columnFilters.remark}
                      onChange={(e) => updateColumnFilter('remark', e.target.value)}
                      placeholder="Remark..."
                      aria-label="Filter Remark column"
                      className={`w-full min-w-[130px] h-6.5 px-1.5 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 ${
                        columnFilters.remark
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    />
                  </th>
                  <th className="sticky right-0 z-10 py-1 px-1.5 bg-slate-50/95 dark:bg-[#0d243b]/95 backdrop-blur-md shadow-[-8px_0_16px_-10px_rgba(15,23,42,0.12)]" />
                </tr>
              )}
            </thead>
            <tbody className="divide-y divide-slate-900/[0.05] dark:divide-white/[0.06]">
              {pageRows.map((row) => {
                const missingSystem = !row.systemCompany?.trim();
                const displayMonth = normalizeLiveMonthLabel(row.month, row.integratedDate);
                return (
                  <tr
                    key={row.id}
                    className={`group transition-colors ${
                      missingSystem
                        ? 'bg-amber-50/70 dark:bg-amber-500/12 hover:bg-amber-50/90 dark:hover:bg-amber-500/20'
                        : 'hover:bg-white/60 dark:hover:bg-white/[0.08]'
                    }`}
                  >
                    <td className="py-2 px-2.5 tabular-nums text-zinc-500 dark:text-[#82a6c4] whitespace-nowrap">
                      {row.no}
                    </td>
                    <td className="py-2 px-2.5 whitespace-nowrap text-zinc-600 dark:text-[#9cbcd4]">
                      {displayMonth || '—'}
                    </td>
                    <td className="py-2 px-2.5 whitespace-nowrap text-zinc-700 dark:text-[#bdd5e7]">
                      {row.posType}
                    </td>
                    <td
                      className="py-2 px-2.5 font-medium text-[#111111] dark:text-[#e6f1fa] max-w-[180px] truncate"
                      title={row.outletName}
                    >
                      {row.outletName}
                    </td>
                    <td
                      className="py-2 px-2.5 text-zinc-600 dark:text-[#9cbcd4] min-w-[260px] max-w-[380px] whitespace-normal break-words leading-snug"
                    >
                      {row.address || '—'}
                    </td>
                    <td className="py-2 px-2.5 font-mono tabular-nums text-zinc-600 dark:text-[#9cbcd4] whitespace-nowrap">
                      <span>{row.mid || '—'}</span>
                      {isMidTidMismatch(row.mid, row.tid).mismatch && (
                        <span
                          title={`Last 8 digits of MID (${isMidTidMismatch(row.mid, row.tid).midLast8}) do not match TID (${row.tid})`}
                          className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-500/22 text-amber-800 dark:text-amber-200 text-[10px] font-sans font-semibold"
                        >
                          MID ≠ TID
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-1.5 font-mono tabular-nums font-medium text-[#111111] dark:text-[#e6f1fa] whitespace-nowrap w-[78px] max-w-[82px]">
                      {row.tid}
                    </td>
                    <td className="py-2 px-2.5 whitespace-nowrap text-zinc-700 dark:text-[#bdd5e7]">
                      {row.location}
                    </td>
                    <td className="py-2 px-2.5 whitespace-nowrap text-zinc-600 dark:text-[#9cbcd4]">
                      {row.serviceType || '—'}
                    </td>
                    <td className="py-2 px-2.5 whitespace-nowrap text-zinc-600 dark:text-[#9cbcd4]">
                      {row.merchantType || '—'}
                    </td>
                    <td className="py-2 px-2.5 whitespace-nowrap">
                      {row.systemCompany ? (
                        <span className="font-medium text-zinc-800 dark:text-[#d5e5f2]">{row.systemCompany}</span>
                      ) : (
                        <span className="text-amber-800 dark:text-amber-300 font-medium">Missing System Co.</span>
                      )}
                    </td>
                    <td className="py-2 px-2.5 whitespace-nowrap">
                      <LiveStatusBadge status={row.status} />
                    </td>
                    <td className="py-2 px-2.5 tabular-nums whitespace-nowrap text-zinc-700 dark:text-[#bdd5e7]">
                      {row.integratedDate}
                    </td>
                    <td
                      className="py-2 px-2.5 whitespace-nowrap text-zinc-600 dark:text-[#9cbcd4] max-w-[160px] truncate"
                      title={row.groupTelegram}
                    >
                      {row.groupTelegram || '—'}
                    </td>
                    <td
                      className="py-2 px-2.5 text-zinc-600 dark:text-[#9cbcd4] min-w-[160px] max-w-[240px] truncate"
                      title={row.remark}
                    >
                      {row.remark || '—'}
                    </td>
                    <td
                      className={`py-1.5 px-2.5 sticky right-0 z-10 shadow-[-8px_0_16px_-10px_rgba(15,23,42,0.12)] backdrop-blur-md text-right ${
                        missingSystem
                          ? 'bg-amber-50/95 dark:bg-amber-500/20 group-hover:bg-amber-50'
                          : 'bg-white/90 dark:bg-[#102b46]/90 group-hover:bg-white dark:group-hover:bg-[#163a5c]'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={!canEdit}
                        onClick={() => {
                          if (!canEdit) return;
                          onOpenEditModal(row);
                        }}
                        className="p-1.5 rounded-full text-zinc-600 dark:text-[#9cbcd4] hover:text-[#111111] dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-white/[0.09] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                        title={
                          canEdit
                            ? 'Edit Live terminal'
                            : 'View-only account — cannot edit records'
                        }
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
                  <td colSpan={16} className="py-10 text-center text-sm text-[#52525b] dark:text-[#9cbcd4]">
                    No Live terminals match your search or filter criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-4 py-2.5 bg-white/45 dark:bg-white/[0.05] flex flex-wrap items-center justify-between gap-3 text-xs text-[#52525b] dark:text-[#9cbcd4]">
          <div className="tabular-nums">
            Showing{' '}
            <span className="font-medium text-[#111111] dark:text-[#e6f1fa]">
              {filtered.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1}
            </span>
            –
            <span className="font-medium text-[#111111] dark:text-[#e6f1fa]">
              {Math.min(safePage * PAGE_SIZE, filtered.length)}
            </span>{' '}
            of{' '}
            <span className="font-medium text-[#111111] dark:text-[#e6f1fa]">
              {filtered.length.toLocaleString()}
            </span>{' '}
            live terminals
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3.5 py-1.5 rounded-full bg-white/85 dark:bg-[#102d48]/82 text-zinc-700 dark:text-[#bdd5e7] hover:bg-white dark:hover:bg-[#163a5c] shadow-xs disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Previous
            </button>
            <span className="tabular-nums font-medium text-zinc-700 dark:text-[#bdd5e7]">
              Page {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3.5 py-1.5 rounded-full bg-white/85 dark:bg-[#102d48]/82 text-zinc-700 dark:text-[#bdd5e7] hover:bg-white dark:hover:bg-[#163a5c] shadow-xs disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

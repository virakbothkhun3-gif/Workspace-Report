import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  Check,
  Download,
  Filter,
  LayoutGrid,
  Pencil,
  Plus,
  Search,
  Table2,
  X,
} from 'lucide-react';
import { AgingStatus, MasterLists, UatTerminal } from '../types/pos';
import {
  PeriodFilterValue,
  createDefaultPeriodFilter,
  extractAvailableYears,
  matchesPeriodFilter,
} from '../utils/dateFilter';
import {
  calculateDaysPending,
  getAgingStatus,
  isUatIncomplete,
} from '../utils/uatHelpers';
import { exportUatToFile } from '../utils/excelSync';
import { ParsedInstallByEntry, parseInstallByEntry } from '../utils/staffEntryHelpers';
import { PeriodFilterControl } from './PeriodFilterControl';

export type UatQuickFilter =
  | 'All'
  | 'Pending > 1 Year'
  | 'No Install Date'
  | 'Returned';

interface UatTrackerViewProps {
  terminals: UatTerminal[];
  masterLists: MasterLists;
  canExport?: boolean;
  canEdit?: boolean;
  quickFilter: UatQuickFilter;
  onQuickFilterChange: (filter: UatQuickFilter) => void;
  vendorFilter: string;
  onClearVendorFilter: () => void;
  onOpenIssueModal: () => void;
  onOpenEditModal: (terminal: UatTerminal) => void;
  onMarkReturned: (terminal: UatTerminal) => void;
  onPromoteToLive: (terminal: UatTerminal) => void;
  onNotifyExport: (message: string) => void;
}

const PAGE_SIZE = 25;

const AGING_STATUS_OPTIONS: AgingStatus[] = [
  '<= 90 Days',
  '91-180 Days',
  '181-365 Days',
  '> 1 Year',
  'No Install Date',
  'Returned',
];

interface UatColumnFiltersState {
  no: string;
  serialNumber: string;
  mid: string;
  terminalType: string;
  terminalName: string;
  systemName: string;
  posTestStatus: string;
  posType: string;
  testingReason: string;
  integrationMethod: string;
  installDate: string;
  returnDate: string;
  staffId: string;
  installBy: string;
  branchCode: string;
  branchName: string;
  telegramGroup: string;
  remarks: string;
  daysPending: string;
  agingStatus: string;
}

const EMPTY_COLUMN_FILTERS: UatColumnFiltersState = {
  no: '',
  serialNumber: '',
  mid: '',
  terminalType: '',
  terminalName: '',
  systemName: '',
  posTestStatus: '',
  posType: '',
  testingReason: '',
  integrationMethod: '',
  installDate: '',
  returnDate: '',
  staffId: '',
  installBy: '',
  branchCode: '',
  branchName: '',
  telegramGroup: '',
  remarks: '',
  daysPending: '',
  agingStatus: '',
};

type SortKey = keyof UatColumnFiltersState;

function matchesDaysPendingFilter(days: number | null, rawQuery: string): boolean {
  const q = rawQuery.trim();
  if (!q) return true;

  const comp = q.match(/^(>=|<=|>|<|=)\s*(\d+)$/);
  if (comp) {
    if (days === null) return false;
    const target = Number(comp[2]);
    switch (comp[1]) {
      case '>':
        return days > target;
      case '>=':
        return days >= target;
      case '<':
        return days < target;
      case '<=':
        return days <= target;
      case '=':
        return days === target;
      default:
        return true;
    }
  }

  const label = days !== null ? `${days}d` : '—';
  return (
    label.toLowerCase().includes(q.toLowerCase()) ||
    (days !== null && String(days).includes(q))
  );
}

function AgingBadge({ status }: { status: AgingStatus }) {
  const styleMap: Record<AgingStatus, string> = {
    '<= 90 Days': 'bg-emerald-50 dark:bg-emerald-500/18 text-emerald-700 dark:text-emerald-300',
    '91-180 Days': 'bg-amber-50 dark:bg-amber-500/16 text-amber-800 dark:text-amber-300',
    '181-365 Days': 'bg-orange-50 dark:bg-orange-500/18 text-orange-800 dark:text-orange-300',
    '> 1 Year': 'bg-red-50 dark:bg-red-500/16 text-red-700 dark:text-red-300',
    'No Install Date': 'bg-amber-50 dark:bg-amber-500/16 text-amber-800 dark:text-amber-300',
    Returned: 'bg-emerald-50 dark:bg-emerald-500/18 text-emerald-700 dark:text-emerald-300',
  };

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium whitespace-nowrap ${styleMap[status]}`}
    >
      {status}
    </span>
  );
}

export function UatTrackerView({
  terminals,
  masterLists,
  canExport = true,
  canEdit = true,
  quickFilter,
  onQuickFilterChange,
  vendorFilter,
  onClearVendorFilter,
  onOpenIssueModal,
  onOpenEditModal,
  onMarkReturned,
  onPromoteToLive,
  onNotifyExport,
}: UatTrackerViewProps) {
  const [search, setSearch] = useState('');
  const [periodFilter, setPeriodFilter] = useState<PeriodFilterValue>(() =>
    createDefaultPeriodFilter()
  );
  const [dateField, setDateField] = useState<'installDate' | 'returnDate'>('installDate');
  const [showTableFilters, setShowTableFilters] = useState(true);
  const [columnFilters, setColumnFilters] =
    useState<UatColumnFiltersState>(EMPTY_COLUMN_FILTERS);
  const [sortConfig, setSortConfig] = useState<{
    key: SortKey | null;
    direction: 'asc' | 'desc';
  }>({ key: null, direction: 'asc' });
  const [page, setPage] = useState(1);
  const [mobileView, setMobileView] = useState<'cards' | 'table'>('cards');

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

  useEffect(() => {
    setPage(1);
  }, [quickFilter, vendorFilter, search, periodFilter, dateField, columnFilters, sortConfig]);

  const availableYears = useMemo(
    () => extractAvailableYears(terminals.flatMap((t) => [t.installDate, t.returnDate])),
    [terminals]
  );

  const columnOptions = useMemo(() => {
    const collect = (values: string[]) => {
      const map = new Map<string, string>();
      for (const raw of values) {
        const clean = raw.trim();
        if (clean && !map.has(clean.toLowerCase())) {
          map.set(clean.toLowerCase(), clean);
        }
      }
      return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
    };

    return {
      terminalTypes: collect(terminals.map((t) => t.terminalType || '')),
      systemNames: collect([
        ...(masterLists.systemTeam ?? []),
        ...terminals.map((t) => t.systemName || ''),
      ]),
      posTestStatuses: collect([
        ...(masterLists.posTestStatus ?? []),
        ...terminals.map((t) => t.posTestStatus || ''),
      ]),
      posTypes: collect([
        ...(masterLists.posType ?? []),
        ...terminals.map((t) => t.posType || ''),
      ]),
      integrationMethods: collect([
        ...(masterLists.integrationMethod ?? []),
        ...terminals.map((t) => t.integrationMethod || ''),
      ]),
      installers: collect([
        ...(masterLists.installBy ?? []).map((entry) => parseInstallByEntry(entry).name),
        ...terminals.map((t) => t.installBy || ''),
      ]),
      branchNames: collect(
        terminals.map((t) => {
          const staffEntry = staffLookup.get(t.installBy.trim().toLowerCase());
          return t.branchName || staffEntry?.branchName || '';
        })
      ),
    };
  }, [terminals, masterLists, staffLookup]);

  const periodFiltered = useMemo(() => {
    if (periodFilter.mode === 'all') return terminals;
    return terminals.filter((t) =>
      matchesPeriodFilter(
        dateField === 'installDate' ? t.installDate : t.returnDate,
        periodFilter
      )
    );
  }, [terminals, periodFilter, dateField]);

  const counts = useMemo(() => {
    let gt1y = 0;
    let noDate = 0;
    let returned = 0;
    for (const t of periodFiltered) {
      const s = getAgingStatus(t);
      if (s === '> 1 Year') gt1y++;
      else if (s === 'No Install Date') noDate++;
      else if (s === 'Returned') returned++;
    }
    return {
      all: periodFiltered.length,
      gt1y,
      noDate,
      returned,
    };
  }, [periodFiltered]);

  const updateColumnFilter = <K extends keyof UatColumnFiltersState>(
    key: K,
    value: UatColumnFiltersState[K]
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
    if (vendorFilter) onClearVendorFilter();
  };

  const activeSystemFilter = columnFilters.systemName || vendorFilter;

  const activeTableFilterCount = useMemo(() => {
    const colCount = Object.entries(columnFilters).filter(([k, v]) => {
      if (k === 'systemName') return false;
      return v.trim() !== '';
    }).length;
    return colCount + (activeSystemFilter ? 1 : 0);
  }, [columnFilters, activeSystemFilter]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const cfNo = columnFilters.no.trim().toLowerCase();
    const cfSerial = columnFilters.serialNumber.trim().toLowerCase();
    const cfMid = columnFilters.mid.trim().toLowerCase();
    const cfTerminalType = columnFilters.terminalType.trim().toLowerCase();
    const cfTerminalName = columnFilters.terminalName.trim().toLowerCase();
    const cfSystem = activeSystemFilter.trim().toLowerCase();
    const cfPosTestStatus = columnFilters.posTestStatus.trim().toLowerCase();
    const cfPosType = columnFilters.posType.trim().toLowerCase();
    const cfTestingReason = columnFilters.testingReason.trim().toLowerCase();
    const cfIntegrationMethod = columnFilters.integrationMethod.trim().toLowerCase();
    const cfInstallDate = columnFilters.installDate.trim().toLowerCase();
    const cfReturnDate = columnFilters.returnDate.trim().toLowerCase();
    const cfStaffId = columnFilters.staffId.trim().toLowerCase();
    const cfInstallBy = columnFilters.installBy.trim().toLowerCase();
    const cfBranchCode = columnFilters.branchCode.trim().toLowerCase();
    const cfBranchName = columnFilters.branchName.trim().toLowerCase();
    const cfTelegram = columnFilters.telegramGroup.trim().toLowerCase();
    const cfRemarks = columnFilters.remarks.trim().toLowerCase();
    const cfDaysPending = columnFilters.daysPending.trim();
    const cfAgingStatus = columnFilters.agingStatus.trim().toLowerCase();

    const matched = periodFiltered.filter((t) => {
      const status = getAgingStatus(t);
      if (quickFilter === 'Pending > 1 Year' && status !== '> 1 Year') return false;
      if (quickFilter === 'No Install Date' && status !== 'No Install Date') return false;
      if (quickFilter === 'Returned' && status !== 'Returned') return false;

      const staffEntry = staffLookup.get(t.installBy.trim().toLowerCase());
      const resolvedStaffId = staffEntry?.staffId ?? '';
      const resolvedBranchCode = t.branchCode || staffEntry?.branchCode || '';
      const resolvedBranchName = t.branchName || staffEntry?.branchName || '';
      const daysPending = calculateDaysPending(t.installDate, t.returnDate);

      // Per-column filters
      if (cfNo && !String(t.no).toLowerCase().includes(cfNo)) return false;
      if (cfSerial && !t.serialNumber.toLowerCase().includes(cfSerial)) return false;
      if (cfMid && !t.mid.toLowerCase().includes(cfMid)) return false;
      if (cfTerminalType && t.terminalType.trim().toLowerCase() !== cfTerminalType) {
        return false;
      }
      if (cfTerminalName && !t.terminalName.toLowerCase().includes(cfTerminalName)) {
        return false;
      }
      if (cfSystem === '__unassigned__' && t.systemName.trim() !== '') return false;
      if (
        cfSystem &&
        cfSystem !== '__unassigned__' &&
        t.systemName.trim().toLowerCase() !== cfSystem
      ) {
        return false;
      }
      if (cfPosTestStatus && t.posTestStatus.trim().toLowerCase() !== cfPosTestStatus) {
        return false;
      }
      if (cfPosType && t.posType.trim().toLowerCase() !== cfPosType) return false;
      if (cfTestingReason && !(t.testingReason || '').toLowerCase().includes(cfTestingReason)) {
        return false;
      }
      if (
        cfIntegrationMethod &&
        (t.integrationMethod || '').trim().toLowerCase() !== cfIntegrationMethod
      ) {
        return false;
      }
      if (cfInstallDate) {
        if (cfInstallDate === 'missing') {
          if (t.installDate.trim() !== '') return false;
        } else if (!t.installDate.toLowerCase().includes(cfInstallDate)) {
          return false;
        }
      }
      if (cfReturnDate && !(t.returnDate || '').toLowerCase().includes(cfReturnDate)) {
        return false;
      }
      if (cfStaffId && !resolvedStaffId.toLowerCase().includes(cfStaffId)) return false;
      if (cfInstallBy === '__missing__' && t.installBy.trim() !== '') return false;
      if (
        cfInstallBy &&
        cfInstallBy !== '__missing__' &&
        t.installBy.trim().toLowerCase() !== cfInstallBy
      ) {
        return false;
      }
      if (cfBranchCode && !resolvedBranchCode.toLowerCase().includes(cfBranchCode)) {
        return false;
      }
      if (cfBranchName && resolvedBranchName.trim().toLowerCase() !== cfBranchName) {
        return false;
      }
      if (cfTelegram && !(t.telegramGroup || '').toLowerCase().includes(cfTelegram)) {
        return false;
      }
      if (cfRemarks && !(t.remarks || '').toLowerCase().includes(cfRemarks)) return false;
      if (cfDaysPending && !matchesDaysPendingFilter(daysPending, cfDaysPending)) return false;
      if (cfAgingStatus && status.toLowerCase() !== cfAgingStatus) return false;

      if (!q) return true;
      return (
        t.serialNumber.toLowerCase().includes(q) ||
        t.terminalName.toLowerCase().includes(q) ||
        t.installBy.toLowerCase().includes(q) ||
        resolvedStaffId.toLowerCase().includes(q) ||
        t.mid.toLowerCase().includes(q) ||
        t.systemName.toLowerCase().includes(q) ||
        resolvedBranchCode.toLowerCase().includes(q) ||
        resolvedBranchName.toLowerCase().includes(q) ||
        (t.telegramGroup ?? '').toLowerCase().includes(q) ||
        (t.remarks ?? '').toLowerCase().includes(q)
      );
    });

    if (!sortConfig.key) return matched;
    const key = sortConfig.key;
    const dir = sortConfig.direction === 'asc' ? 1 : -1;

    const getSortValue = (row: UatTerminal): string => {
      const staffEntry = staffLookup.get(row.installBy.trim().toLowerCase());
      switch (key) {
        case 'staffId':
          return staffEntry?.staffId ?? '';
        case 'branchCode':
          return row.branchCode || staffEntry?.branchCode || '';
        case 'branchName':
          return row.branchName || staffEntry?.branchName || '';
        case 'agingStatus':
          return getAgingStatus(row);
        default:
          return String((row as unknown as Record<string, unknown>)[key] ?? '');
      }
    };

    return [...matched].sort((a, b) => {
      if (key === 'no') {
        return ((a.no || 0) - (b.no || 0)) * dir;
      }
      if (key === 'daysPending') {
        const da = calculateDaysPending(a.installDate, a.returnDate);
        const db = calculateDaysPending(b.installDate, b.returnDate);
        if (da === null && db === null) return 0;
        if (da === null) return 1;
        if (db === null) return -1;
        return (da - db) * dir;
      }
      const va = getSortValue(a).trim();
      const vb = getSortValue(b).trim();
      if (!va && !vb) return 0;
      if (!va) return 1;
      if (!vb) return -1;
      return va.localeCompare(vb, undefined, { numeric: true, sensitivity: 'base' }) * dir;
    });
  }, [
    periodFiltered,
    quickFilter,
    activeSystemFilter,
    search,
    staffLookup,
    columnFilters,
    sortConfig,
  ]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const hasAnyActiveFilter = Boolean(
    search ||
      quickFilter !== 'All' ||
      periodFilter.mode !== 'all' ||
      activeTableFilterCount > 0 ||
      sortConfig.key !== null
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

  const filterTabs: Array<{ id: UatQuickFilter; label: string; count: number }> = [
    { id: 'All', label: 'All', count: counts.all },
    { id: 'Pending > 1 Year', label: 'Pending > 1 Year', count: counts.gt1y },
    { id: 'No Install Date', label: 'No Install Date', count: counts.noDate },
    { id: 'Returned', label: 'Returned', count: counts.returned },
  ];

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="glass-surface rounded-[20px] p-3.5 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 sm:gap-3">
          <div className="relative w-full sm:flex-1 sm:min-w-[240px] sm:max-w-md">
            <Search className="h-4 w-4 text-zinc-400 dark:text-[#6f96b6] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Serial, Terminal Name, Install By, MID, Branch..."
              className="w-full min-h-[40px] rounded-full bg-white/85 dark:bg-[#102d48]/82 hover:bg-white dark:hover:bg-[#163a5c] focus:bg-white dark:focus:bg-[#133250] backdrop-blur-sm shadow-xs pl-10 pr-4 py-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!canExport}
              onClick={() => {
                if (!canExport) return;
                exportUatToFile(filtered, 'csv', masterLists.installBy);
                onNotifyExport(`Exported ${filtered.length} UAT rows to CSV.`);
              }}
              title={
                canExport ? 'Export UAT to CSV' : 'Admin only — operators cannot export data'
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
                exportUatToFile(filtered, 'xlsx', masterLists.installBy);
                onNotifyExport(`Exported ${filtered.length} UAT rows to Excel (.xlsx).`);
              }}
              title={
                canExport ? 'Export UAT to XLSX' : 'Admin only — operators cannot export data'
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
                onOpenIssueModal();
              }}
              title={
                canEdit
                  ? 'Issue new UAT terminal'
                  : 'View-only account — cannot edit records'
              }
              className="min-h-[38px] ml-auto sm:ml-0 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-gradient-to-r from-[#4893C6] to-[#3478a8] rounded-full hover:brightness-105 shadow-sm disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:brightness-100 whitespace-nowrap transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              UAT Terminal
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <div className="flex flex-wrap items-center gap-2 max-w-full">
            <div className="inline-flex items-center rounded-full bg-slate-900/[0.06] dark:bg-white/[0.08] backdrop-blur-sm p-1 max-w-full overflow-x-auto cards-scroller">
              {filterTabs.map((tab) => {
                const active = quickFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => onQuickFilterChange(tab.id)}
                    className={`min-h-[34px] px-3 sm:px-3.5 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-gradient-to-r from-[#4893C6] to-[#3478a8] text-white shadow-sm'
                        : 'text-zinc-600 dark:text-[#9cbcd4] hover:text-[#111111] dark:hover:text-white'
                    }`}
                  >
                    {tab.label}{' '}
                    <span
                      className={`tabular-nums ml-1 ${
                        active ? 'text-zinc-300 dark:text-[#587e9e]' : 'text-zinc-500 dark:text-[#82a6c4]'
                      }`}
                    >
                      ({tab.count})
                    </span>
                  </button>
                );
              })}
            </div>

            {hasAnyActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  onQuickFilterChange('All');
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
            dateFieldValue={dateField}
            dateFieldOptions={[
              { value: 'installDate', label: 'Install Date' },
              { value: 'returnDate', label: 'Return Date' },
            ]}
            onDateFieldChange={(next) => setDateField(next as 'installDate' | 'returnDate')}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#52525b] dark:text-[#9cbcd4]">
          <div className="flex flex-wrap items-center gap-2">
            {vendorFilter && (
              <button
                type="button"
                onClick={onClearVendorFilter}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#2d5c86]/10 dark:bg-[#4893C6]/18 text-[#2d5c86] dark:text-[#7bc0ed] font-medium hover:bg-[#2d5c86]/15 dark:hover:bg-[#4893C6]/28 transition-colors"
              >
                Vendor: {vendorFilter}
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <span>Highlighted rows indicate missing Install Date or Install By</span>
        </div>
      </div>

      {/* Dense Data Table with In-Table Column Filters & Sorting */}
      <div className="glass-surface rounded-[20px] overflow-hidden">
        <div className="px-4 py-2.5 bg-white/35 dark:bg-white/[0.035] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#111111] dark:text-[#e6f1fa]">
              UAT Terminal Tracking Table
            </h2>
            <p className="text-[11px] text-[#52525b] dark:text-[#9cbcd4]">
              Filter directly inside any column below, or click any column header to sort.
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
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium bg-sky-50 dark:bg-sky-500/15 text-[#2d5c86] dark:text-[#7bc0ed] hover:bg-sky-100 dark:hover:bg-sky-500/22 transition-colors"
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

        {/* Mobile Cards View (< md) */}
        {mobileView === 'cards' && (
          <div className="md:hidden divide-y divide-slate-900/[0.05] dark:divide-white/[0.06]">
            {pageRows.map((row) => {
              const daysPending = calculateDaysPending(row.installDate, row.returnDate);
              const agingStatus = getAgingStatus(row);
              const incomplete = isUatIncomplete(row);
              const isReturned = agingStatus === 'Returned';
              const staffEntry = staffLookup.get(row.installBy.trim().toLowerCase());
              return (
                <div
                  key={`card-${row.id}`}
                  className={`p-4 space-y-2.5 ${incomplete ? 'bg-amber-50/75' : 'bg-white/35 dark:bg-white/[0.035]'}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-[11px] font-mono text-zinc-500 dark:text-[#82a6c4] tabular-nums">
                        <span>#{row.no}</span>
                        <span>&middot;</span>
                        <span className="text-zinc-800 dark:text-[#d5e5f2] font-medium">{row.serialNumber}</span>
                      </div>
                      <h3 className="text-sm font-semibold text-[#111111] dark:text-[#e6f1fa] mt-0.5 leading-snug">
                        {row.terminalName}
                      </h3>
                    </div>
                    <AgingBadge status={agingStatus} />
                  </div>

                  <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                    <div className="min-w-0">
                      <span className="text-[11px] text-zinc-400 dark:text-[#6f96b6] block">System</span>
                      <span className="font-medium text-zinc-800 dark:text-[#d5e5f2] truncate block">
                        {row.systemName || 'Unassigned'}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[11px] text-zinc-400 dark:text-[#6f96b6] block">POS / Type</span>
                      <span className="text-zinc-700 dark:text-[#bdd5e7] truncate block">
                        {row.posType || row.terminalType || '—'}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[11px] text-zinc-400 dark:text-[#6f96b6] block">Install Date</span>
                      <span
                        className={`tabular-nums block ${
                          row.installDate ? 'text-zinc-800 dark:text-[#d5e5f2]' : 'text-red-700 dark:text-red-300 font-medium'
                        }`}
                      >
                        {row.installDate || 'Missing'}
                        {daysPending !== null ? ` (${daysPending}d)` : ''}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[11px] text-zinc-400 dark:text-[#6f96b6] block">Install By</span>
                      <span
                        className={`truncate block ${
                          row.installBy ? 'text-zinc-800 dark:text-[#d5e5f2]' : 'text-amber-700 dark:text-amber-300 font-medium'
                        }`}
                      >
                        {row.installBy || 'Missing'}
                      </span>
                    </div>
                    {(row.branchName || staffEntry?.branchName || row.mid) && (
                      <div className="col-span-2 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-zinc-500 dark:text-[#82a6c4]">
                        {(row.branchName || staffEntry?.branchName) && (
                          <span>
                            Branch: {row.branchCode || staffEntry?.branchCode || ''}{' '}
                            {row.branchName || staffEntry?.branchName}
                          </span>
                        )}
                        {row.mid && <span className="font-mono">MID: {row.mid}</span>}
                      </div>
                    )}
                  </div>

                  <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-zinc-500 dark:text-[#82a6c4] truncate max-w-[48%]">
                      {row.posTestStatus || row.integrationMethod || 'UAT'}
                    </span>
                    <div className="flex items-center gap-1.5 ml-auto">
                      <button
                        type="button"
                        disabled={!canEdit}
                        onClick={() => {
                          if (!canEdit) return;
                          onOpenEditModal(row);
                        }}
                        className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] bg-zinc-100 dark:bg-white/[0.08] hover:bg-zinc-200 dark:hover:bg-white/[0.14] disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </button>
                      {!isReturned && (
                        <>
                          <button
                            type="button"
                            disabled={!canEdit}
                            onClick={() => {
                              if (!canEdit) return;
                              onMarkReturned(row);
                            }}
                            className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/18 disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Return
                          </button>
                          <button
                            type="button"
                            disabled={!canEdit}
                            onClick={() => {
                              if (!canEdit) return;
                              onPromoteToLive(row);
                            }}
                            className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium text-[#2d5c86] dark:text-[#7bc0ed] bg-[#2d5c86]/10 dark:bg-[#4893C6]/18 disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            Promote
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {pageRows.length === 0 && (
              <div className="py-12 px-4 text-center text-sm text-[#52525b] dark:text-[#9cbcd4]">
                No UAT terminals match the current search or filter criteria.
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
                    { key: 'serialNumber', label: 'Serial Number', extraClass: '' },
                    { key: 'mid', label: 'MID', extraClass: '' },
                    { key: 'terminalType', label: 'Terminal Type', extraClass: '' },
                    { key: 'terminalName', label: 'Terminal Name', extraClass: 'min-w-[180px]' },
                    { key: 'systemName', label: 'System Name', extraClass: '' },
                    { key: 'posTestStatus', label: 'POS Test Status', extraClass: '' },
                    { key: 'posType', label: 'POS Type', extraClass: '' },
                    { key: 'testingReason', label: 'Testing Reason', extraClass: 'min-w-[160px]' },
                    { key: 'integrationMethod', label: 'Integration Method', extraClass: '' },
                    { key: 'installDate', label: 'Install Date', extraClass: '' },
                    { key: 'returnDate', label: 'Return Date', extraClass: '' },
                    { key: 'staffId', label: 'Staff ID', extraClass: '' },
                    { key: 'installBy', label: 'Install by', extraClass: '' },
                    { key: 'branchCode', label: 'BRANCH CODE', extraClass: 'w-[70px] max-w-[74px] text-center' },
                    { key: 'branchName', label: 'BRANCHES NAME', extraClass: 'min-w-[140px]' },
                    { key: 'telegramGroup', label: 'Telegram Group / Channel', extraClass: '' },
                    { key: 'remarks', label: 'Remarks', extraClass: 'min-w-[180px]' },
                    { key: 'daysPending', label: 'Days Pending', extraClass: 'text-right' },
                    { key: 'agingStatus', label: 'Aging Status', extraClass: '' },
                  ] as Array<{ key: SortKey; label: string; extraClass: string }>
                ).map((col) => {
                  const isCompactCode = col.key === 'branchCode';
                  return (
                    <th
                      key={col.key}
                      className={`py-2.5 ${
                        isCompactCode ? 'px-1.5 whitespace-normal leading-tight' : 'px-3 whitespace-nowrap'
                      } ${col.extraClass}`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleSort(col.key)}
                        className={`group inline-flex items-center gap-1 hover:text-[#10243a] dark:hover:text-white transition-colors font-semibold ${
                          col.key === 'daysPending'
                            ? 'ml-auto justify-end'
                            : isCompactCode
                              ? 'justify-center text-center'
                              : 'text-left'
                        }`}
                        title={`Sort by ${col.label}`}
                      >
                        <span className={isCompactCode ? 'max-w-[50px] inline-block' : ''}>{col.label}</span>
                        {renderSortIcon(col.key)}
                      </button>
                    </th>
                  );
                })}
                <th className="py-2.5 px-3 whitespace-nowrap sticky right-0 z-10 bg-slate-50/95 dark:bg-[#0d243b]/95 backdrop-blur-md shadow-[-8px_0_16px_-10px_rgba(15,23,42,0.12)] text-right">
                  Actions
                </th>
              </tr>

              {/* In-Table Column Filter Row */}
              {showTableFilters && (
                <tr className="bg-white/55 dark:bg-[#102d48]/50 border-b border-slate-900/[0.06] dark:border-white/[0.07]">
                  <th className="py-1.5 px-2 font-normal">
                    <input
                      type="text"
                      value={columnFilters.no}
                      onChange={(e) => updateColumnFilter('no', e.target.value)}
                      placeholder="#"
                      aria-label="Filter No."
                      className={`w-10 h-6.5 px-1.5 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                        columnFilters.no
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa]'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    />
                  </th>
                  <th className="py-1.5 px-2 font-normal">
                    <input
                      type="text"
                      value={columnFilters.serialNumber}
                      onChange={(e) => updateColumnFilter('serialNumber', e.target.value)}
                      placeholder="Serial..."
                      aria-label="Filter Serial Number column"
                      className={`w-full min-w-[100px] h-6.5 px-1.5 rounded-md text-[11px] font-mono focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                        columnFilters.serialNumber
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa]'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    />
                  </th>
                  <th className="py-1.5 px-2 font-normal">
                    <input
                      type="text"
                      value={columnFilters.mid}
                      onChange={(e) => updateColumnFilter('mid', e.target.value)}
                      placeholder="MID..."
                      aria-label="Filter MID column"
                      className={`w-full min-w-[85px] h-6.5 px-1.5 rounded-md text-[11px] font-mono focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                        columnFilters.mid
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa]'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    />
                  </th>
                  <th className="py-1.5 px-2 font-normal">
                    <select
                      value={columnFilters.terminalType}
                      onChange={(e) => updateColumnFilter('terminalType', e.target.value)}
                      aria-label="Filter Terminal Type column"
                      className={`w-full min-w-[90px] h-6.5 px-1 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                        columnFilters.terminalType
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    >
                      <option value="">All Types</option>
                      {columnOptions.terminalTypes.map((tt) => (
                        <option key={tt} value={tt}>
                          {tt}
                        </option>
                      ))}
                    </select>
                  </th>
                  <th className="py-1.5 px-2 font-normal">
                    <input
                      type="text"
                      value={columnFilters.terminalName}
                      onChange={(e) => updateColumnFilter('terminalName', e.target.value)}
                      placeholder="Terminal..."
                      aria-label="Filter Terminal Name column"
                      className={`w-full min-w-[120px] h-6.5 px-1.5 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                        columnFilters.terminalName
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa]'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    />
                  </th>
                  <th className="py-1.5 px-2 font-normal">
                    <select
                      value={activeSystemFilter}
                      onChange={(e) => {
                        if (vendorFilter) onClearVendorFilter();
                        updateColumnFilter('systemName', e.target.value);
                      }}
                      aria-label="Filter System Name column"
                      className={`w-full min-w-[105px] h-6.5 px-1 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                        activeSystemFilter
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    >
                      <option value="">All Systems</option>
                      <option value="__unassigned__">Unassigned</option>
                      {columnOptions.systemNames.map((sys) => (
                        <option key={sys} value={sys}>
                          {sys}
                        </option>
                      ))}
                    </select>
                  </th>
                  <th className="py-1.5 px-2 font-normal">
                    <select
                      value={columnFilters.posTestStatus}
                      onChange={(e) => updateColumnFilter('posTestStatus', e.target.value)}
                      aria-label="Filter POS Test Status column"
                      className={`w-full min-w-[95px] h-6.5 px-1 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                        columnFilters.posTestStatus
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    >
                      <option value="">All Status</option>
                      {columnOptions.posTestStatuses.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </th>
                  <th className="py-1.5 px-2 font-normal">
                    <select
                      value={columnFilters.posType}
                      onChange={(e) => updateColumnFilter('posType', e.target.value)}
                      aria-label="Filter POS Type column"
                      className={`w-full min-w-[95px] h-6.5 px-1 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                        columnFilters.posType
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    >
                      <option value="">All POS Types</option>
                      {columnOptions.posTypes.map((model) => (
                        <option key={model} value={model}>
                          {model}
                        </option>
                      ))}
                    </select>
                  </th>
                  <th className="py-1.5 px-2 font-normal">
                    <input
                      type="text"
                      value={columnFilters.testingReason}
                      onChange={(e) => updateColumnFilter('testingReason', e.target.value)}
                      placeholder="Reason..."
                      aria-label="Filter Testing Reason column"
                      className={`w-full min-w-[110px] h-6.5 px-1.5 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                        columnFilters.testingReason
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa]'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    />
                  </th>
                  <th className="py-1.5 px-2 font-normal">
                    <select
                      value={columnFilters.integrationMethod}
                      onChange={(e) => updateColumnFilter('integrationMethod', e.target.value)}
                      aria-label="Filter Integration Method column"
                      className={`w-full min-w-[95px] h-6.5 px-1 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                        columnFilters.integrationMethod
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    >
                      <option value="">All Methods</option>
                      {columnOptions.integrationMethods.map((method) => (
                        <option key={method} value={method}>
                          {method}
                        </option>
                      ))}
                    </select>
                  </th>
                  <th className="py-1.5 px-2 font-normal">
                    <input
                      type="text"
                      value={columnFilters.installDate}
                      onChange={(e) => updateColumnFilter('installDate', e.target.value)}
                      placeholder="YYYY-MM-DD"
                      aria-label="Filter Install Date column"
                      className={`w-full min-w-[92px] h-6.5 px-1.5 rounded-md text-[11px] tabular-nums focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                        columnFilters.installDate
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa]'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    />
                  </th>
                  <th className="py-1.5 px-2 font-normal">
                    <input
                      type="text"
                      value={columnFilters.returnDate}
                      onChange={(e) => updateColumnFilter('returnDate', e.target.value)}
                      placeholder="YYYY-MM-DD"
                      aria-label="Filter Return Date column"
                      className={`w-full min-w-[92px] h-6.5 px-1.5 rounded-md text-[11px] tabular-nums focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                        columnFilters.returnDate
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa]'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    />
                  </th>
                  <th className="py-1.5 px-2 font-normal">
                    <input
                      type="text"
                      value={columnFilters.staffId}
                      onChange={(e) => updateColumnFilter('staffId', e.target.value)}
                      placeholder="ID..."
                      aria-label="Filter Staff ID column"
                      className={`w-full min-w-[70px] h-6.5 px-1.5 rounded-md text-[11px] font-mono focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                        columnFilters.staffId
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa]'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    />
                  </th>
                  <th className="py-1.5 px-2 font-normal">
                    <select
                      value={columnFilters.installBy}
                      onChange={(e) => updateColumnFilter('installBy', e.target.value)}
                      aria-label="Filter Install by column"
                      className={`w-full min-w-[100px] h-6.5 px-1 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                        columnFilters.installBy
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    >
                      <option value="">All Installers</option>
                      <option value="__missing__">Missing</option>
                      {columnOptions.installers.map((staff) => (
                        <option key={staff} value={staff}>
                          {staff}
                        </option>
                      ))}
                    </select>
                  </th>
                  <th className="py-1.5 px-1 font-normal w-[70px] max-w-[74px] text-center">
                    <input
                      type="text"
                      value={columnFilters.branchCode}
                      onChange={(e) => updateColumnFilter('branchCode', e.target.value)}
                      placeholder="Code"
                      aria-label="Filter BRANCH CODE column"
                      className={`w-full max-w-[58px] min-w-0 h-6.5 px-1 rounded-md text-[11px] font-mono text-center focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                        columnFilters.branchCode
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa]'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    />
                  </th>
                  <th className="py-1.5 px-2 font-normal">
                    <select
                      value={columnFilters.branchName}
                      onChange={(e) => updateColumnFilter('branchName', e.target.value)}
                      aria-label="Filter BRANCHES NAME column"
                      className={`w-full min-w-[110px] h-6.5 px-1 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                        columnFilters.branchName
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    >
                      <option value="">All Branches</option>
                      {columnOptions.branchNames.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </th>
                  <th className="py-1.5 px-2 font-normal">
                    <input
                      type="text"
                      value={columnFilters.telegramGroup}
                      onChange={(e) => updateColumnFilter('telegramGroup', e.target.value)}
                      placeholder="Group..."
                      aria-label="Filter Telegram Group column"
                      className={`w-full min-w-[100px] h-6.5 px-1.5 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                        columnFilters.telegramGroup
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa]'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    />
                  </th>
                  <th className="py-1.5 px-2 font-normal">
                    <input
                      type="text"
                      value={columnFilters.remarks}
                      onChange={(e) => updateColumnFilter('remarks', e.target.value)}
                      placeholder="Remarks..."
                      aria-label="Filter Remarks column"
                      className={`w-full min-w-[110px] h-6.5 px-1.5 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                        columnFilters.remarks
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa]'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    />
                  </th>
                  <th className="py-1.5 px-2 font-normal">
                    <input
                      type="text"
                      value={columnFilters.daysPending}
                      onChange={(e) => updateColumnFilter('daysPending', e.target.value)}
                      placeholder=">90"
                      title="Enter a number or comparison like >90, <=180"
                      aria-label="Filter Days Pending column"
                      className={`w-16 h-6.5 px-1.5 rounded-md text-[11px] text-right tabular-nums focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                        columnFilters.daysPending
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa]'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    />
                  </th>
                  <th className="py-1.5 px-2 font-normal">
                    <select
                      value={columnFilters.agingStatus}
                      onChange={(e) => updateColumnFilter('agingStatus', e.target.value)}
                      aria-label="Filter Aging Status column"
                      className={`w-full min-w-[100px] h-6.5 px-1 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#2d5c86]/40 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                        columnFilters.agingStatus
                          ? 'bg-sky-100/90 dark:bg-[#133352]/92 text-[#10243a] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    >
                      <option value="">All Aging</option>
                      {AGING_STATUS_OPTIONS.map((aging) => (
                        <option key={aging} value={aging}>
                          {aging}
                        </option>
                      ))}
                    </select>
                  </th>
                  <th className="sticky right-0 z-10 py-1.5 px-2 bg-slate-50/95 dark:bg-[#0d243b]/95 backdrop-blur-md shadow-[-8px_0_16px_-10px_rgba(15,23,42,0.12)]" />
                </tr>
              )}
            </thead>
            <tbody className="divide-y divide-slate-900/[0.05] dark:divide-white/[0.06]">
              {pageRows.map((row) => {
                const daysPending = calculateDaysPending(row.installDate, row.returnDate);
                const agingStatus = getAgingStatus(row);
                const incomplete = isUatIncomplete(row);
                const isReturned = agingStatus === 'Returned';
                const staffEntry = staffLookup.get(row.installBy.trim().toLowerCase());

                return (
                  <tr
                    key={row.id}
                    className={`transition-colors ${
                      incomplete
                        ? 'bg-amber-50/70 dark:bg-amber-500/12 hover:bg-amber-50/90 dark:hover:bg-amber-500/20'
                        : 'hover:bg-white/60 dark:hover:bg-white/[0.08]'
                    }`}
                  >
                    <td className="py-2.5 px-3 tabular-nums text-zinc-500 dark:text-[#82a6c4]">{row.no}</td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-[#111111] dark:text-[#e6f1fa] whitespace-nowrap">
                      {row.serialNumber}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-zinc-600 dark:text-[#9cbcd4] whitespace-nowrap">
                      {row.mid || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-zinc-700 dark:text-[#bdd5e7] whitespace-nowrap">
                      {row.terminalType}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-[#111111] dark:text-[#e6f1fa]">
                      {row.terminalName}
                    </td>
                    <td className="py-2.5 px-3 text-zinc-700 dark:text-[#bdd5e7] whitespace-nowrap">
                      {row.systemName || <span className="text-zinc-400 dark:text-[#6f96b6]">Unassigned</span>}
                    </td>
                    <td className="py-2.5 px-3 text-zinc-700 dark:text-[#bdd5e7] whitespace-nowrap">
                      {row.posTestStatus}
                    </td>
                    <td className="py-2.5 px-3 text-zinc-700 dark:text-[#bdd5e7] whitespace-nowrap">
                      {row.posType}
                    </td>
                    <td className="py-2.5 px-3 text-zinc-600 dark:text-[#9cbcd4]">{row.testingReason || '—'}</td>
                    <td className="py-2.5 px-3 text-zinc-700 dark:text-[#bdd5e7] whitespace-nowrap">
                      {row.integrationMethod || '—'}
                    </td>
                    <td className="py-2.5 px-3 tabular-nums whitespace-nowrap">
                      {row.installDate ? (
                        <span className="text-zinc-800 dark:text-[#d5e5f2]">{row.installDate}</span>
                      ) : (
                        <span className="text-red-700 dark:text-red-300 font-medium">Missing</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 tabular-nums text-zinc-700 dark:text-[#bdd5e7] whitespace-nowrap">
                      {row.returnDate || '—'}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-zinc-600 dark:text-[#9cbcd4] whitespace-nowrap">
                      {staffEntry?.staffId || '—'}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {row.installBy ? (
                        <span className="text-zinc-800 dark:text-[#d5e5f2]">{row.installBy}</span>
                      ) : (
                        <span className="text-amber-700 dark:text-amber-300 font-medium">Missing</span>
                      )}
                    </td>
                    <td className="py-2.5 px-1.5 font-mono tabular-nums text-zinc-700 dark:text-[#bdd5e7] whitespace-nowrap text-center w-[70px] max-w-[74px]">
                      {row.branchCode || staffEntry?.branchCode || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-zinc-700 dark:text-[#bdd5e7] whitespace-nowrap">
                      {row.branchName || staffEntry?.branchName || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-zinc-600 dark:text-[#9cbcd4] whitespace-nowrap">
                      {row.telegramGroup || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-zinc-600 dark:text-[#9cbcd4] max-w-[240px] truncate" title={row.remarks}>
                      {row.remarks || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#111111] dark:text-[#e6f1fa] whitespace-nowrap">
                      {daysPending !== null ? `${daysPending}d` : '—'}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <AgingBadge status={agingStatus} />
                    </td>
                    <td
                      className={`py-2 px-3 sticky right-0 z-10 shadow-[-8px_0_16px_-10px_rgba(15,23,42,0.12)] backdrop-blur-md whitespace-nowrap text-right ${
                        incomplete ? 'bg-amber-50/95 dark:bg-amber-500/20' : 'bg-white/90 dark:bg-[#102b46]/90'
                      }`}
                    >
                      <div className="inline-flex items-center gap-1.5">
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
                              ? 'Edit UAT row'
                              : 'View-only account — cannot edit records'
                          }
                          aria-label={`Edit ${row.terminalName}`}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {!isReturned && (
                          <>
                            <button
                              type="button"
                              disabled={!canEdit}
                              onClick={() => {
                                if (!canEdit) return;
                                onMarkReturned(row);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/18 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-emerald-50 dark:disabled:hover:bg-emerald-500/18 transition-colors"
                              title={
                                canEdit
                                  ? 'Set Return Date to today'
                                  : 'View-only account — cannot edit records'
                              }
                            >
                              <Check className="h-3 w-3" />
                              Return
                            </button>
                            <button
                              type="button"
                              disabled={!canEdit}
                              onClick={() => {
                                if (!canEdit) return;
                                onPromoteToLive(row);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium text-[#2d5c86] dark:text-[#7bc0ed] bg-[#2d5c86]/10 dark:bg-[#4893C6]/18 hover:bg-[#2d5c86]/15 dark:hover:bg-[#4893C6]/28 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-[#2d5c86]/10 transition-colors"
                              title={
                                canEdit
                                  ? 'Promote to Live Terminals and mark Returned'
                                  : 'View-only account — cannot edit records'
                              }
                            >
                              Promote
                              <ArrowUpRight className="h-3 w-3" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {pageRows.length === 0 && (
                <tr>
                  <td colSpan={21} className="py-12 text-center text-sm text-[#52525b] dark:text-[#9cbcd4]">
                    No UAT terminals match the current search or filter criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-5 py-3 bg-white/45 dark:bg-white/[0.05] flex flex-wrap items-center justify-between gap-3 text-xs text-[#52525b] dark:text-[#9cbcd4]">
          <div className="tabular-nums">
            Showing{' '}
            <span className="font-medium text-[#111111] dark:text-[#e6f1fa]">
              {filtered.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1}
            </span>
            –
            <span className="font-medium text-[#111111] dark:text-[#e6f1fa]">
              {Math.min(safePage * PAGE_SIZE, filtered.length)}
            </span>{' '}
            of <span className="font-medium text-[#111111] dark:text-[#e6f1fa]">{filtered.length}</span> UAT rows
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3.5 py-1.5 rounded-full bg-white/85 dark:bg-[#102d48]/82 text-zinc-700 dark:text-[#bdd5e7] hover:bg-white dark:hover:bg-[#163a5c] shadow-xs disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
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
              className="px-3.5 py-1.5 rounded-full bg-white/85 dark:bg-[#102d48]/82 text-zinc-700 dark:text-[#bdd5e7] hover:bg-white dark:hover:bg-[#163a5c] shadow-xs disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

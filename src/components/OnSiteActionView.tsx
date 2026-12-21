import { FormEvent, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  Clock,
  Download,
  LayoutGrid,
  Pencil,
  Plus,
  Search,
  Table2,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { LiveTerminal, MasterLists, OnSiteActionRecord, UatTerminal } from '../types/pos';
import { parseBranchEntry } from '../utils/branchHelpers';
import { extractAvailableYears } from '../utils/dateFilter';
import { exportOnSiteActionsToFile } from '../utils/excelSync';
import { parseInstallByEntry, resolveStaffMatch } from '../utils/staffEntryHelpers';
import { getTodayIsoDate } from '../utils/uatHelpers';

interface OnSiteActionViewProps {
  records: OnSiteActionRecord[];
  liveTerminals: LiveTerminal[];
  uatTerminals: UatTerminal[];
  masterLists: MasterLists;
  onSaveRecord: (
    data: Omit<OnSiteActionRecord, 'id' | 'no'>,
    editingId?: string
  ) => void;
  onToggleStatus: (record: OnSiteActionRecord) => void;
  onDeleteRecord: (id: string) => void;
  onNotifyExport: (message: string) => void;
  onValidationError: (message: string) => void;
  canExport?: boolean;
  canEdit?: boolean;
}

const ISSUE_REQUEST_TYPES = [
  'Hardware Issue',
  'Paper / Thermal Issue',
  'SIM / Network Issue',
  'Software / Update',
  'Battery / Charging Dock',
  'POS Stand',
  'Replace Terminal',
  'Retrieve Terminal',
  'Merchant Training',
  'Merchant Request',
  'Other',
] as const;

const ACTION_STATUSES = ['Pending', 'In Progress', 'Completed', 'Cancelled'] as const;

const LOCATION_OPTIONS = [
  'Phnom Penh',
  'Sihanoukville',
  'Kandal',
  'Siem Reap',
  'Battambang',
  'Other Provinces',
];

type SortKey =
  | 'no'
  | 'requestDate'
  | 'terminalName'
  | 'serialNumber'
  | 'location'
  | 'issueRequestType'
  | 'status'
  | 'actionDate'
  | 'actionBy'
  | 'branchCode'
  | 'remark';

function formatMonthKeyLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-');
  if (!y || !m) return monthKey;
  const date = new Date(Number(y), Number(m) - 1, 1);
  if (Number.isNaN(date.getTime())) return monthKey;
  return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

function ActionStatusBadge({ status }: { status: string }) {
  const norm = (status || '').trim().toLowerCase();
  const styles =
    norm === 'completed'
      ? 'bg-emerald-50/90 text-emerald-700'
      : norm === 'in progress'
        ? 'bg-sky-50/90 text-sky-700'
        : norm === 'cancelled'
          ? 'bg-red-50/90 text-red-700'
          : 'bg-amber-50/90 text-amber-800';
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium whitespace-nowrap ${styles}`}
    >
      {status || 'Pending'}
    </span>
  );
}

interface ActionFormState {
  requestDate: string;
  terminalName: string;
  serialNumber: string;
  location: string;
  issueRequestType: string;
  status: string;
  actionDate: string;
  actionBy: string;
  branchCode: string;
  branchName: string;
  remark: string;
}

export function OnSiteActionView({
  records,
  liveTerminals,
  uatTerminals,
  masterLists,
  onSaveRecord,
  onToggleStatus,
  onDeleteRecord,
  onNotifyExport,
  onValidationError,
  canExport = true,
  canEdit = true,
}: OnSiteActionViewProps) {
  const [search, setSearch] = useState('');
  const [yearFilter, setYearFilter] = useState('');
  const [monthFilter, setMonthFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [actionByFilter, setActionByFilter] = useState('');
  const [sortConfig, setSortConfig] = useState<{
    key: SortKey | null;
    direction: 'asc' | 'desc';
  }>({ key: 'requestDate', direction: 'desc' });
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [mobileView, setMobileView] = useState<'cards' | 'table'>('cards');

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<OnSiteActionRecord | null>(null);
  const [selectedSourceId, setSelectedSourceId] = useState('');
  const [form, setForm] = useState<ActionFormState>({
    requestDate: getTodayIsoDate(),
    terminalName: '',
    serialNumber: '',
    location: 'Phnom Penh',
    issueRequestType: ISSUE_REQUEST_TYPES[0],
    status: 'Pending',
    actionDate: '',
    actionBy: '',
    branchCode: '',
    branchName: '',
    remark: '',
  });

  const staffOptions = useMemo(() => {
    const map = new Map<string, { name: string; branchCode: string; branchName: string }>();
    for (const raw of masterLists.installBy ?? []) {
      const parsed = parseInstallByEntry(raw);
      if (parsed.name) {
        map.set(parsed.name.toLowerCase(), {
          name: parsed.name,
          branchCode: parsed.branchCode,
          branchName: parsed.branchName,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [masterLists.installBy]);

  const branchOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ code: string; name: string }> = [];
    for (const raw of masterLists.branches ?? []) {
      const parsed = parseBranchEntry(raw);
      if (parsed.code && !seen.has(parsed.code.toLowerCase())) {
        seen.add(parsed.code.toLowerCase());
        list.push({ code: parsed.code, name: parsed.name });
      }
    }
    return list.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  }, [masterLists.branches]);

  const branchLookup = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of branchOptions) {
      map.set(b.code.toLowerCase(), b.name);
    }
    return map;
  }, [branchOptions]);

  const availableYears = useMemo(
    () => extractAvailableYears(records.map((r) => r.requestDate)),
    [records]
  );

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    for (const r of records) {
      const mk = (r.requestDate || '').trim().slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(mk) && (!yearFilter || mk.startsWith(`${yearFilter}-`))) {
        set.add(mk);
      }
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [records, yearFilter]);

  const activeMonthFilter = useMemo(() => {
    if (!monthFilter) return '';
    return availableMonths.includes(monthFilter) ? monthFilter : '';
  }, [monthFilter, availableMonths]);

  const issueTypeOptions = useMemo(() => {
    const set = new Set<string>(ISSUE_REQUEST_TYPES);
    for (const r of records) {
      if (r.issueRequestType?.trim()) set.add(r.issueRequestType.trim());
    }
    return Array.from(set);
  }, [records]);

  const actionByOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of records) {
      if (r.actionBy?.trim()) set.add(r.actionBy.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [records]);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matched = records.filter((r) => {
      const mk = (r.requestDate || '').trim().slice(0, 7);
      if (activeMonthFilter && mk !== activeMonthFilter) return false;
      if (!activeMonthFilter && yearFilter && !mk.startsWith(`${yearFilter}-`)) return false;
      if (typeFilter && (r.issueRequestType || '').toLowerCase() !== typeFilter.toLowerCase()) {
        return false;
      }
      if (statusFilter && (r.status || '').toLowerCase() !== statusFilter.toLowerCase()) {
        return false;
      }
      if (actionByFilter && (r.actionBy || '').toLowerCase() !== actionByFilter.toLowerCase()) {
        return false;
      }
      if (!q) return true;
      return (
        (r.terminalName || '').toLowerCase().includes(q) ||
        (r.serialNumber || '').toLowerCase().includes(q) ||
        (r.location || '').toLowerCase().includes(q) ||
        (r.issueRequestType || '').toLowerCase().includes(q) ||
        (r.status || '').toLowerCase().includes(q) ||
        (r.actionBy || '').toLowerCase().includes(q) ||
        (r.branchCode || '').toLowerCase().includes(q) ||
        (r.branchName || '').toLowerCase().includes(q) ||
        (r.remark || '').toLowerCase().includes(q)
      );
    });

    if (!sortConfig.key) return matched;
    const key = sortConfig.key;
    const dir = sortConfig.direction === 'asc' ? 1 : -1;
    return [...matched].sort((a, b) => {
      if (key === 'no') return ((a.no || 0) - (b.no || 0)) * dir;
      const va = String(a[key] ?? '').trim();
      const vb = String(b[key] ?? '').trim();
      if (!va && !vb) return 0;
      if (!va) return 1;
      if (!vb) return -1;
      return va.localeCompare(vb, undefined, { numeric: true, sensitivity: 'base' }) * dir;
    });
  }, [
    records,
    search,
    yearFilter,
    activeMonthFilter,
    typeFilter,
    statusFilter,
    actionByFilter,
    sortConfig,
  ]);

  const summary = useMemo(() => {
    const total = filteredRecords.length;
    const completed = filteredRecords.filter(
      (r) => (r.status || '').toLowerCase() === 'completed'
    ).length;
    const open = filteredRecords.filter((r) => {
      const s = (r.status || '').toLowerCase();
      return s === 'pending' || s === 'in progress';
    }).length;
    const currentMonthKey = getTodayIsoDate().slice(0, 7);
    const thisMonthCount = records.filter(
      (r) => (r.requestDate || '').slice(0, 7) === currentMonthKey
    ).length;
    return { total, completed, open, thisMonthCount };
  }, [filteredRecords, records]);

  const toggleSort = (key: SortKey) => {
    setSortConfig((prev) => {
      if (prev.key !== key) return { key, direction: 'asc' };
      if (prev.direction === 'asc') return { key, direction: 'desc' };
      return { key: null, direction: 'asc' };
    });
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortConfig.key !== key) {
      return <ArrowUpDown className="h-3 w-3 text-[#436a89]/50 shrink-0" />;
    }
    return sortConfig.direction === 'asc' ? (
      <ArrowUp className="h-3 w-3 text-[#2c6f9e] shrink-0" />
    ) : (
      <ArrowDown className="h-3 w-3 text-[#2c6f9e] shrink-0" />
    );
  };

  const openCreateModal = () => {
    if (!canEdit) return;
    setEditingRecord(null);
    setSelectedSourceId('');
    setForm({
      requestDate: getTodayIsoDate(),
      terminalName: '',
      serialNumber: '',
      location: 'Phnom Penh',
      issueRequestType: ISSUE_REQUEST_TYPES[0],
      status: 'Pending',
      actionDate: '',
      actionBy: '',
      branchCode: '',
      branchName: '',
      remark: '',
    });
    setModalOpen(true);
  };

  const openEditModal = (record: OnSiteActionRecord) => {
    if (!canEdit) return;
    setEditingRecord(record);
    setSelectedSourceId('');
    setForm({
      requestDate: record.requestDate,
      terminalName: record.terminalName,
      serialNumber: record.serialNumber,
      location: record.location,
      issueRequestType: record.issueRequestType,
      status: record.status,
      actionDate: record.actionDate,
      actionBy: record.actionBy,
      branchCode: record.branchCode,
      branchName: record.branchName ?? '',
      remark: record.remark ?? '',
    });
    setModalOpen(true);
  };

  const handleQuickFill = (sourceKey: string) => {
    setSelectedSourceId(sourceKey);
    if (!sourceKey) return;
    if (sourceKey.startsWith('live:')) {
      const id = sourceKey.slice(5);
      const found = liveTerminals.find((t) => t.id === id);
      if (found) {
        setForm((prev) => ({
          ...prev,
          terminalName: found.outletName,
          location: found.location || prev.location,
          actionBy: found.installerName || prev.actionBy,
          branchCode: found.branchCode || prev.branchCode,
          branchName: found.branchName || prev.branchName,
        }));
      }
    } else if (sourceKey.startsWith('uat:')) {
      const id = sourceKey.slice(4);
      const found = uatTerminals.find((u) => u.id === id);
      if (found) {
        setForm((prev) => ({
          ...prev,
          terminalName: found.terminalName,
          serialNumber: found.serialNumber || prev.serialNumber,
          actionBy: found.installBy || prev.actionBy,
          branchCode: found.branchCode || prev.branchCode,
          branchName: found.branchName || prev.branchName,
        }));
      }
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    if (!form.terminalName.trim()) {
      onValidationError('Terminal Name is required.');
      return;
    }
    if (!form.issueRequestType.trim()) {
      onValidationError('Issue/Request Type is required.');
      return;
    }
    const cleanBranchCode = form.branchCode.trim();
    const resolvedBranchName =
      form.branchName.trim() || branchLookup.get(cleanBranchCode.toLowerCase()) || '';

    onSaveRecord(
      {
        requestDate: form.requestDate.trim() || getTodayIsoDate(),
        terminalName: form.terminalName.trim(),
        serialNumber: form.serialNumber.trim(),
        location: form.location.trim(),
        issueRequestType: form.issueRequestType.trim(),
        status: form.status.trim() || 'Pending',
        actionDate: form.actionDate.trim(),
        actionBy: form.actionBy.trim(),
        branchCode: cleanBranchCode,
        branchName: resolvedBranchName,
        remark: form.remark.trim(),
      },
      editingRecord?.id
    );
    setModalOpen(false);
    setEditingRecord(null);
  };

  const hasActiveFilters = Boolean(
    search || yearFilter || activeMonthFilter || typeFilter || statusFilter || actionByFilter
  );

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="glass-surface rounded-[18px] p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
          <div className="relative w-full sm:w-64 lg:w-72">
            <Search className="h-4 w-4 text-[#436a89]/70 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Terminal, S/N, Issue, Action By, Remark..."
              className="w-full min-h-[38px] rounded-full bg-white/85 hover:bg-white focus:bg-white shadow-xs pl-10 pr-8 py-1.5 text-xs text-[#12334f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4893C6]/35 transition-colors"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded-full text-[#436a89]/70 hover:text-[#12334f]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <select
            value={yearFilter}
            onChange={(e) => {
              setYearFilter(e.target.value);
              setMonthFilter('');
            }}
            aria-label="Filter On-Site Actions by year"
            className="rounded-full px-3.5 py-1.5 text-xs font-medium bg-white/85 hover:bg-white shadow-xs text-[#12334f] tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4893C6]/35 transition-colors"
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
            aria-label="Filter On-Site Actions by month"
            className="rounded-full px-3.5 py-1.5 text-xs font-medium bg-white/85 hover:bg-white shadow-xs text-[#12334f] tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4893C6]/35 transition-colors"
          >
            <option value="">All Months</option>
            {availableMonths.map((mk) => (
              <option key={mk} value={mk}>
                {formatMonthKeyLabel(mk)}
              </option>
            ))}
          </select>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            aria-label="Filter On-Site Actions by issue type"
            className="rounded-full px-3.5 py-1.5 text-xs font-medium bg-white/85 hover:bg-white shadow-xs text-[#12334f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4893C6]/35 transition-colors"
          >
            <option value="">All Issue / Request</option>
            {issueTypeOptions.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter On-Site Actions by status"
            className="rounded-full px-3.5 py-1.5 text-xs font-medium bg-white/85 hover:bg-white shadow-xs text-[#12334f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4893C6]/35 transition-colors"
          >
            <option value="">All Statuses</option>
            {ACTION_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          {actionByOptions.length > 0 && (
            <select
              value={actionByFilter}
              onChange={(e) => setActionByFilter(e.target.value)}
              aria-label="Filter On-Site Actions by staff"
              className="rounded-full px-3.5 py-1.5 text-xs font-medium bg-white/85 hover:bg-white shadow-xs text-[#12334f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4893C6]/35 transition-colors"
            >
              <option value="">All Action By</option>
              {actionByOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          )}

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setYearFilter('');
                setMonthFilter('');
                setTypeFilter('');
                setStatusFilter('');
                setActionByFilter('');
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#436a89] hover:text-[#12334f] rounded-full hover:bg-white/70"
            >
              <X className="h-3.5 w-3.5" />
              Reset
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!canExport}
            onClick={() => {
              if (!canExport) return;
              exportOnSiteActionsToFile(filteredRecords, 'csv');
              onNotifyExport(`Exported ${filteredRecords.length} On-Site Action records to CSV.`);
            }}
            title={
              canExport
                ? 'Export On-Site Action logs to CSV'
                : 'Admin only — operators cannot export data'
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#12334f] bg-white/85 shadow-xs rounded-full hover:bg-white whitespace-nowrap transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            disabled={!canExport}
            onClick={() => {
              if (!canExport) return;
              exportOnSiteActionsToFile(filteredRecords, 'xlsx');
              onNotifyExport(
                `Exported ${filteredRecords.length} On-Site Action records to Excel (.xlsx).`
              );
            }}
            title={
              canExport
                ? 'Export On-Site Action logs to XLSX'
                : 'Admin only — operators cannot export data'
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#12334f] bg-white/85 shadow-xs rounded-full hover:bg-white whitespace-nowrap transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Download className="h-3.5 w-3.5" />
            Export XLSX
          </button>
          <button
            type="button"
            disabled={!canEdit}
            onClick={openCreateModal}
            title={
              canEdit ? 'Add On-Site Action' : 'View-only account — cannot edit records'
            }
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-gradient-to-r from-[#4893C6] to-[#3478a8] rounded-full hover:brightness-105 shadow-[0_6px_16px_rgba(72,147,198,0.28)] disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap transition-all"
          >
            <Plus className="h-3.5 w-3.5" />
            Add On-Site Action
          </button>
        </div>
      </div>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="glass-surface rounded-[18px] p-4 sm:p-5">
          <p className="text-xs font-medium text-[#436a89]">Total Requests</p>
          <p className="mt-1.5 text-2xl font-semibold text-[#12334f] tabular-nums tracking-[-0.02em]">
            {summary.total.toLocaleString()}
          </p>
          <p className="mt-1 text-[11px] text-[#436a89]/80">Logged field support actions</p>
        </div>

        <div className="glass-surface rounded-[18px] p-4 sm:p-5">
          <p className="text-xs font-medium text-[#436a89]">Completed</p>
          <p className="mt-1.5 text-2xl font-semibold text-emerald-700 tabular-nums tracking-[-0.02em]">
            {summary.completed.toLocaleString()}
          </p>
          <p className="mt-1 text-[11px] text-[#436a89]/80">Closed on-site actions</p>
        </div>

        <div className="glass-surface rounded-[18px] p-4 sm:p-5">
          <p className="text-xs font-medium text-[#436a89]">Pending / In Progress</p>
          <p className="mt-1.5 text-2xl font-semibold text-amber-600 tabular-nums tracking-[-0.02em]">
            {summary.open.toLocaleString()}
          </p>
          <p className="mt-1 text-[11px] text-[#436a89]/80">Awaiting visit or completion</p>
        </div>

        <div className="glass-surface rounded-[18px] p-4 sm:p-5">
          <p className="text-xs font-medium text-[#436a89]">This Month</p>
          <p className="mt-1.5 text-2xl font-semibold text-[#12334f] tabular-nums tracking-[-0.02em]">
            {summary.thisMonthCount.toLocaleString()}
          </p>
          <p className="mt-1 text-[11px] text-[#436a89]/80">
            Requests in {formatMonthKeyLabel(getTodayIsoDate().slice(0, 7))}
          </p>
        </div>
      </div>

      {/* On-Site Action Table / Cards */}
      <div className="glass-surface rounded-[20px] overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 bg-white/40 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-xl bg-[#E2EFF6] text-[#2c6f9e] flex items-center justify-center shrink-0">
              <Wrench className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[#12334f]">On-Site Action Log</h2>
              <p className="text-[11px] text-[#436a89] tabular-nums">
                {filteredRecords.length.toLocaleString()} record
                {filteredRecords.length === 1 ? '' : 's'}
              </p>
            </div>
          </div>

          <div className="md:hidden inline-flex items-center rounded-full bg-[#B7D7EA]/45 p-0.5">
            <button
              type="button"
              onClick={() => setMobileView('cards')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors ${
                mobileView === 'cards'
                  ? 'bg-gradient-to-r from-[#4893C6] to-[#3478a8] text-white'
                  : 'text-[#436a89]'
              }`}
            >
              <LayoutGrid className="h-3 w-3" />
              Cards
            </button>
            <button
              type="button"
              onClick={() => setMobileView('table')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors ${
                mobileView === 'table'
                  ? 'bg-gradient-to-r from-[#4893C6] to-[#3478a8] text-white'
                  : 'text-[#436a89]'
              }`}
            >
              <Table2 className="h-3 w-3" />
              Table
            </button>
          </div>
        </div>

        {/* Mobile Cards */}
        {mobileView === 'cards' && (
          <div className="md:hidden divide-y divide-slate-900/[0.05]">
            {filteredRecords.map((r, idx) => {
              const isDeleting = confirmDeleteId === r.id;
              return (
                <div key={`card-${r.id}`} className="p-4 space-y-2.5 bg-white/30">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[11px] font-mono text-[#436a89]/80">
                        #{r.no || idx + 1} · Req {r.requestDate || '—'}
                      </span>
                      <h3 className="text-sm font-semibold text-[#12334f] break-words">
                        {r.terminalName}
                      </h3>
                    </div>
                    <ActionStatusBadge status={r.status} />
                  </div>

                  <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                    <div>
                      <span className="text-[11px] text-[#436a89]/80 block">Serial Number</span>
                      <span className="font-mono text-[#12334f]">{r.serialNumber || '—'}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[#436a89]/80 block">Location</span>
                      <span className="text-[#12334f]">{r.location || '—'}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[#436a89]/80 block">Issue / Request</span>
                      <span className="text-[#12334f]">{r.issueRequestType || '—'}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[#436a89]/80 block">Action Date</span>
                      <span className="font-mono text-[#12334f]">{r.actionDate || '—'}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[#436a89]/80 block">Action By</span>
                      <span className="text-[#12334f]">{r.actionBy || '—'}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[#436a89]/80 block">Branch Code</span>
                      <span className="font-mono text-[#12334f]">{r.branchCode || '—'}</span>
                    </div>
                    {r.remark && (
                      <div className="col-span-2">
                        <span className="text-[11px] text-[#436a89]/80 block">Remark</span>
                        <span className="text-[#436a89] break-words">{r.remark}</span>
                      </div>
                    )}
                  </div>

                  <div className="pt-1.5 flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      disabled={!canEdit}
                      onClick={() => onToggleStatus(r)}
                      className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium text-[#2c6f9e] bg-[#E2EFF6] disabled:opacity-40"
                    >
                      {r.status.toLowerCase() === 'completed' ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : (
                        <Clock className="h-3.5 w-3.5" />
                      )}
                      Status
                    </button>
                    <button
                      type="button"
                      disabled={!canEdit}
                      onClick={() => openEditModal(r)}
                      className="min-h-[34px] inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium text-[#12334f] bg-white/85 disabled:opacity-40"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </button>
                    {isDeleting && canEdit ? (
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteRecord(r.id);
                          setConfirmDeleteId(null);
                        }}
                        className="min-h-[34px] px-3 py-1 rounded-full text-xs font-semibold bg-red-600 text-white"
                      >
                        Confirm
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={!canEdit}
                        onClick={() => setConfirmDeleteId(r.id)}
                        className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-full text-zinc-400 hover:text-red-600 hover:bg-red-50 disabled:opacity-40"
                        aria-label={`Delete ${r.terminalName}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            {filteredRecords.length === 0 && (
              <div className="py-12 px-4 text-center text-sm text-[#436a89]">
                {records.length === 0
                  ? 'No On-Site Action records yet. Tap "Add On-Site Action" to log the first request.'
                  : 'No On-Site Action records match the current filters.'}
              </div>
            )}
          </div>
        )}

        {/* Desktop Table */}
        <div className={`${mobileView === 'table' ? 'block' : 'hidden md:block'} overflow-x-auto`}>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-white/70 backdrop-blur-md border-b border-slate-900/[0.06] text-[#12334f] font-semibold">
                {(
                  [
                    { key: 'no', label: 'No.', extraClass: 'w-[54px]' },
                    { key: 'requestDate', label: 'Request Date', extraClass: '' },
                    { key: 'terminalName', label: 'Terminal Name', extraClass: 'min-w-[160px]' },
                    { key: 'serialNumber', label: 'Serial Number', extraClass: '' },
                    { key: 'location', label: 'Location', extraClass: '' },
                    { key: 'issueRequestType', label: 'Issue/Request Type', extraClass: 'min-w-[150px]' },
                    { key: 'status', label: 'Status', extraClass: '' },
                    { key: 'actionDate', label: 'Action date', extraClass: '' },
                    { key: 'actionBy', label: 'Action By', extraClass: '' },
                    { key: 'branchCode', label: 'Branch Code', extraClass: 'w-[76px] text-center' },
                    { key: 'remark', label: 'Remark', extraClass: 'min-w-[150px]' },
                  ] as Array<{ key: SortKey; label: string; extraClass: string }>
                ).map((col) => (
                  <th
                    key={col.key}
                    className={`py-3 px-3 whitespace-nowrap ${col.extraClass}`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort(col.key)}
                      className="inline-flex items-center gap-1 hover:text-[#2c6f9e] transition-colors font-semibold"
                    >
                      <span>{col.label}</span>
                      {renderSortIcon(col.key)}
                    </button>
                  </th>
                ))}
                <th className="py-3 px-3 whitespace-nowrap text-right sticky right-0 z-10 bg-slate-50/90 backdrop-blur-md shadow-[-8px_0_16px_-10px_rgba(15,23,42,0.12)]">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-900/[0.05]">
              {filteredRecords.map((r, idx) => {
                const isDeleting = confirmDeleteId === r.id;
                return (
                  <tr key={r.id} className="group hover:bg-white/60 transition-colors">
                    <td className="py-2.5 px-3 tabular-nums text-[#436a89] whitespace-nowrap">
                      {r.no || idx + 1}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-[#12334f] whitespace-nowrap">
                      {r.requestDate || '—'}
                    </td>
                    <td
                      className="py-2.5 px-3 font-semibold text-[#12334f] max-w-[220px] truncate"
                      title={r.terminalName}
                    >
                      {r.terminalName || '—'}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-zinc-700 whitespace-nowrap">
                      {r.serialNumber || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-zinc-700 whitespace-nowrap">
                      {r.location || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-[#12334f] whitespace-nowrap">
                      {r.issueRequestType || '—'}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <ActionStatusBadge status={r.status} />
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-zinc-700 whitespace-nowrap">
                      {r.actionDate || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-[#12334f] whitespace-nowrap">
                      {r.actionBy || '—'}
                    </td>
                    <td
                      className="py-2.5 px-3 font-mono text-center text-zinc-700 whitespace-nowrap"
                      title={r.branchName || branchLookup.get((r.branchCode || '').toLowerCase())}
                    >
                      {r.branchCode || '—'}
                    </td>
                    <td
                      className="py-2.5 px-3 text-zinc-600 max-w-[220px] truncate"
                      title={r.remark}
                    >
                      {r.remark || '—'}
                    </td>
                    <td className="py-2 px-3 text-right whitespace-nowrap sticky right-0 z-10 bg-white/90 group-hover:bg-white shadow-[-8px_0_16px_-10px_rgba(15,23,42,0.12)] backdrop-blur-md">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => onToggleStatus(r)}
                          title={
                            canEdit
                              ? 'Cycle status (Pending → In Progress → Completed)'
                              : 'View-only account — cannot edit records'
                          }
                          aria-label={`Cycle status for ${r.terminalName}`}
                          className="p-1.5 rounded-full text-zinc-500 hover:text-emerald-700 hover:bg-emerald-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                        >
                          {r.status.toLowerCase() === 'completed' ? (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          ) : (
                            <Clock className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => openEditModal(r)}
                          title={
                            canEdit
                              ? 'Edit On-Site Action'
                              : 'View-only account — cannot edit records'
                          }
                          aria-label={`Edit ${r.terminalName}`}
                          className="p-1.5 rounded-full text-zinc-500 hover:text-[#12334f] hover:bg-[#E2EFF6] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {isDeleting && canEdit ? (
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteRecord(r.id);
                              setConfirmDeleteId(null);
                            }}
                            className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-600 text-white hover:bg-red-700"
                          >
                            Confirm
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={!canEdit}
                            onClick={() => setConfirmDeleteId(r.id)}
                            title={
                              canEdit
                                ? 'Delete record'
                                : 'View-only account — cannot edit records'
                            }
                            aria-label={`Delete ${r.terminalName}`}
                            className="p-1.5 rounded-full text-zinc-400 hover:text-red-600 hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredRecords.length === 0 && (
                <tr>
                  <td colSpan={12} className="py-12 text-center text-sm text-[#436a89]">
                    {records.length === 0
                      ? 'No On-Site Action records yet. Click "Add On-Site Action" to log the first request.'
                      : 'No On-Site Action records match the current filters.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/35 backdrop-blur-sm"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto glass-surface rounded-[24px] p-5 sm:p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-900/[0.06]">
              <div>
                <h2 className="text-base font-semibold text-[#12334f]">
                  {editingRecord ? 'Edit On-Site Action' : 'Add On-Site Action'}
                </h2>
                <p className="text-xs text-[#436a89] mt-0.5">
                  Log field support requests, terminal replacements, or merchant visits.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="p-1.5 rounded-full text-[#436a89] hover:text-[#12334f] hover:bg-white/70 transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-4 space-y-4 text-xs">
              {!editingRecord && (liveTerminals.length > 0 || uatTerminals.length > 0) && (
                <div>
                  <label className="block font-semibold text-[#12334f] mb-1">
                    Quick Fill from Terminal (Optional)
                  </label>
                  <select
                    value={selectedSourceId}
                    onChange={(e) => handleQuickFill(e.target.value)}
                    className="w-full rounded-xl px-3 py-2 bg-white/80 hover:bg-white text-[#12334f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4893C6]/35 transition-colors"
                  >
                    <option value="">-- Select a Live or UAT terminal to auto-fill --</option>
                    {liveTerminals.length > 0 && (
                      <optgroup label="Live Terminals">
                        {liveTerminals.slice(0, 100).map((lt) => (
                          <option key={`live:${lt.id}`} value={`live:${lt.id}`}>
                            {lt.outletName} ({lt.tid || lt.mid})
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {uatTerminals.length > 0 && (
                      <optgroup label="UAT Terminals">
                        {uatTerminals.slice(0, 100).map((u) => (
                          <option key={`uat:${u.id}`} value={`uat:${u.id}`}>
                            {u.terminalName} ({u.serialNumber || u.mid})
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-semibold text-[#12334f] mb-1">
                    Request Date <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="date"
                    value={form.requestDate}
                    onChange={(e) => setForm((p) => ({ ...p, requestDate: e.target.value }))}
                    className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] hover:bg-slate-900/[0.07] focus:bg-white text-[#12334f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4893C6]/35"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-[#12334f] mb-1">
                    Status
                  </label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm((p) => ({ ...p, status: e.target.value }))}
                    className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] hover:bg-slate-900/[0.07] focus:bg-white text-[#12334f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4893C6]/35"
                  >
                    {ACTION_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-[#12334f] mb-1">
                    Terminal Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={form.terminalName}
                    onChange={(e) => setForm((p) => ({ ...p, terminalName: e.target.value }))}
                    placeholder="Merchant / Terminal name"
                    className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] hover:bg-slate-900/[0.07] focus:bg-white text-[#12334f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4893C6]/35"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-[#12334f] mb-1">
                    Serial Number
                  </label>
                  <input
                    type="text"
                    value={form.serialNumber}
                    onChange={(e) => setForm((p) => ({ ...p, serialNumber: e.target.value }))}
                    placeholder="e.g. WPQ2P260101"
                    className="w-full rounded-xl px-3 py-2 font-mono bg-slate-900/[0.045] hover:bg-slate-900/[0.07] focus:bg-white text-[#12334f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4893C6]/35"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-[#12334f] mb-1">Location</label>
                  <input
                    type="text"
                    list="onsite-locations"
                    value={form.location}
                    onChange={(e) => setForm((p) => ({ ...p, location: e.target.value }))}
                    placeholder="e.g. Phnom Penh"
                    className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] hover:bg-slate-900/[0.07] focus:bg-white text-[#12334f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4893C6]/35"
                  />
                  <datalist id="onsite-locations">
                    {LOCATION_OPTIONS.map((loc) => (
                      <option key={loc} value={loc} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block font-semibold text-[#12334f] mb-1">
                    Issue/Request Type <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    list="onsite-issue-types"
                    required
                    value={form.issueRequestType}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, issueRequestType: e.target.value }))
                    }
                    placeholder="Select or type issue / request"
                    className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] hover:bg-slate-900/[0.07] focus:bg-white text-[#12334f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4893C6]/35"
                  />
                  <datalist id="onsite-issue-types">
                    {ISSUE_REQUEST_TYPES.map((t) => (
                      <option key={t} value={t} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block font-semibold text-[#12334f] mb-1">Action Date</label>
                  <input
                    type="date"
                    value={form.actionDate}
                    onChange={(e) => setForm((p) => ({ ...p, actionDate: e.target.value }))}
                    className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] hover:bg-slate-900/[0.07] focus:bg-white text-[#12334f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4893C6]/35"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-[#12334f] mb-1">Action By</label>
                  <input
                    type="text"
                    list="onsite-staff-list"
                    value={form.actionBy}
                    onChange={(e) => {
                      const val = e.target.value;
                      const match = resolveStaffMatch(val, masterLists.installBy, false);
                      setForm((p) => ({
                        ...p,
                        actionBy: val,
                        branchCode: match?.branchCode || p.branchCode,
                        branchName: match?.branchCode ? match.branchName : p.branchName,
                      }));
                    }}
                    onBlur={(e) => {
                      const val = e.target.value;
                      if (!val.trim()) return;
                      const match = resolveStaffMatch(val, masterLists.installBy, true);
                      if (match?.branchCode) {
                        setForm((p) => ({
                          ...p,
                          branchCode: match.branchCode,
                          branchName: match.branchName,
                        }));
                      }
                    }}
                    placeholder="Staff name"
                    className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] hover:bg-slate-900/[0.07] focus:bg-white text-[#12334f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4893C6]/35"
                  />
                  <datalist id="onsite-staff-list">
                    {staffOptions.map((opt) => (
                      <option key={opt.name} value={opt.name} />
                    ))}
                  </datalist>
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-semibold text-[#12334f] mb-1">
                    Branch Code{' '}
                    {form.branchCode &&
                      (form.branchName || branchLookup.get(form.branchCode.toLowerCase())) && (
                        <span className="font-normal text-[#436a89]">
                          — {form.branchName || branchLookup.get(form.branchCode.toLowerCase())}
                        </span>
                      )}
                  </label>
                  <input
                    type="text"
                    list="onsite-branch-codes"
                    value={form.branchCode}
                    onChange={(e) => {
                      const code = e.target.value;
                      const name = branchLookup.get(code.trim().toLowerCase()) ?? '';
                      setForm((p) => ({ ...p, branchCode: code, branchName: name }));
                    }}
                    placeholder="e.g. 100"
                    className="w-full rounded-xl px-3 py-2 font-mono bg-slate-900/[0.045] hover:bg-slate-900/[0.07] focus:bg-white text-[#12334f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4893C6]/35"
                  />
                  <datalist id="onsite-branch-codes">
                    {branchOptions.map((b) => (
                      <option key={b.code} value={b.code}>
                        {b.name}
                      </option>
                    ))}
                  </datalist>
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-semibold text-[#12334f] mb-1">Remark</label>
                  <textarea
                    rows={2}
                    value={form.remark}
                    onChange={(e) => setForm((p) => ({ ...p, remark: e.target.value }))}
                    placeholder="Optional notes or follow-up details..."
                    className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] hover:bg-slate-900/[0.07] focus:bg-white text-[#12334f] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4893C6]/35 resize-y"
                  />
                </div>
              </div>

              <div className="pt-3 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-full text-xs font-medium text-[#12334f] bg-white/85 shadow-xs hover:bg-white transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-full text-xs font-medium text-white bg-gradient-to-r from-[#4893C6] to-[#3478a8] hover:brightness-105 shadow-[0_6px_16px_rgba(72,147,198,0.28)] transition-all"
                >
                  {editingRecord ? 'Save Changes' : 'Add Record'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

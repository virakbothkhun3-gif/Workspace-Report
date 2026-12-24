import { FormEvent, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  KeyRound,
  LayoutGrid,
  Pencil,
  Plus,
  Search,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import { LiveTerminal, MasterLists, MerchantPinChangeRecord } from '../types/pos';
import { extractAvailableYears } from '../utils/dateFilter';
import { exportMerchantPinToFile } from '../utils/excelSync';
import { parseInstallByEntry } from '../utils/staffEntryHelpers';
import {
  getMonthLabelFromIso,
  getTodayIsoDate,
  normalizeLiveMonthLabel,
} from '../utils/uatHelpers';

interface MerchantPinChangeViewProps {
  records: MerchantPinChangeRecord[];
  liveTerminals: LiveTerminal[];
  masterLists: MasterLists;
  onSaveRecord: (
    data: Omit<MerchantPinChangeRecord, 'id'>,
    editingId?: string
  ) => void;
  onToggleStatus: (record: MerchantPinChangeRecord) => void;
  onDeleteRecord: (id: string) => void;
  onNotifyExport: (message: string) => void;
  onValidationError: (message: string) => void;
  canExport?: boolean;
  canEdit?: boolean;
}

const PIN_ACTIONS = [
  'Change Merchant PIN',
  'Reset Merchant PIN',
  'Unlock PIN',
  'Initial PIN Setup',
] as const;

const PIN_STATUSES = ['Completed', 'Pending', 'Verified'] as const;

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
    if (m >= 1 && m <= 12) return `${ymd[1]}-${String(m).padStart(2, '0')}`;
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

function PinStatusBadge({ status }: { status: string }) {
  const norm = status.trim().toLowerCase();
  const styles =
    norm === 'verified'
      ? 'bg-emerald-50 dark:bg-emerald-500/18 text-emerald-700 dark:text-emerald-300'
      : norm === 'completed'
        ? 'bg-sky-50 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300'
        : 'bg-amber-50 dark:bg-amber-500/16 text-amber-800 dark:text-amber-300';
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium whitespace-nowrap ${styles}`}
    >
      {status || 'Completed'}
    </span>
  );
}

interface PinFormState {
  changeDate: string;
  month: string;
  outletName: string;
  mid: string;
  tid: string;
  posType: string;
  branchCode: string;
  branchName: string;
  handledBy: string;
  pinAction: string;
  status: string;
  remark: string;
}

export function MerchantPinChangeView({
  records,
  liveTerminals,
  masterLists,
  onSaveRecord,
  onToggleStatus,
  onDeleteRecord,
  onNotifyExport,
  onValidationError,
  canExport = true,
  canEdit = true,
}: MerchantPinChangeViewProps) {
  const [search, setSearch] = useState('');
  const [yearFilter, setYearFilter] = useState('');
  const [monthFilter, setMonthFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [mobileView, setMobileView] = useState<'cards' | 'table'>('cards');

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<MerchantPinChangeRecord | null>(null);
  const [selectedLiveId, setSelectedLiveId] = useState('');
  const [form, setForm] = useState<PinFormState>({
    changeDate: getTodayIsoDate(),
    month: getMonthLabelFromIso(getTodayIsoDate()),
    outletName: '',
    mid: '',
    tid: '',
    posType: masterLists.posType[0] ?? '',
    branchCode: '',
    branchName: '',
    handledBy: '',
    pinAction: 'Change Merchant PIN',
    status: 'Completed',
    remark: '',
  });

  const installerOptions = useMemo(() => {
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

  const availableYears = useMemo(
    () =>
      extractAvailableYears([
        ...records.map((r) => r.changeDate),
        ...records.map((r) => normalizeLiveMonthLabel(r.month, r.changeDate)),
      ]),
    [records]
  );

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    for (const r of records) {
      const mk = resolveMonthKey(r.changeDate, r.month);
      if (mk && (!yearFilter || mk.startsWith(`${yearFilter}-`))) set.add(mk);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [records, yearFilter]);

  const activeMonthFilter = useMemo(() => {
    if (!monthFilter) return '';
    return availableMonths.includes(monthFilter) ? monthFilter : '';
  }, [monthFilter, availableMonths]);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records
      .filter((r) => {
        const mk = resolveMonthKey(r.changeDate, r.month);
        if (activeMonthFilter && mk !== activeMonthFilter) return false;
        if (!activeMonthFilter && yearFilter && !mk.startsWith(`${yearFilter}-`)) return false;
        if (statusFilter && r.status.toLowerCase() !== statusFilter.toLowerCase()) return false;
        if (actionFilter && r.pinAction.toLowerCase() !== actionFilter.toLowerCase()) return false;
        if (!q) return true;
        return (
          r.outletName.toLowerCase().includes(q) ||
          r.mid.toLowerCase().includes(q) ||
          r.tid.toLowerCase().includes(q) ||
          r.handledBy.toLowerCase().includes(q) ||
          r.branchCode.toLowerCase().includes(q) ||
          r.branchName.toLowerCase().includes(q) ||
          r.remark.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.changeDate.localeCompare(a.changeDate));
  }, [records, search, yearFilter, activeMonthFilter, statusFilter, actionFilter]);

  const summary = useMemo(() => {
    const total = filteredRecords.length;
    const completed = filteredRecords.filter(
      (r) =>
        r.status.toLowerCase() === 'completed' || r.status.toLowerCase() === 'verified'
    ).length;
    const pending = filteredRecords.filter((r) => r.status.toLowerCase() === 'pending').length;
    const currentMonthKey = getTodayIsoDate().slice(0, 7);
    const thisMonthCount = records.filter(
      (r) => resolveMonthKey(r.changeDate, r.month) === currentMonthKey
    ).length;
    return { total, completed, pending, thisMonthCount };
  }, [filteredRecords, records]);

  const openCreateModal = () => {
    if (!canEdit) return;
    const today = getTodayIsoDate();
    setEditingRecord(null);
    setSelectedLiveId('');
    setForm({
      changeDate: today,
      month: getMonthLabelFromIso(today),
      outletName: '',
      mid: '',
      tid: '',
      posType: masterLists.posType[0] ?? '',
      branchCode: '',
      branchName: '',
      handledBy: '',
      pinAction: 'Change Merchant PIN',
      status: 'Completed',
      remark: '',
    });
    setModalOpen(true);
  };

  const openEditModal = (record: MerchantPinChangeRecord) => {
    if (!canEdit) return;
    setEditingRecord(record);
    setSelectedLiveId('');
    setForm({
      changeDate: record.changeDate,
      month: normalizeLiveMonthLabel(record.month, record.changeDate),
      outletName: record.outletName,
      mid: record.mid,
      tid: record.tid,
      posType: record.posType,
      branchCode: record.branchCode,
      branchName: record.branchName,
      handledBy: record.handledBy,
      pinAction: record.pinAction || 'Change Merchant PIN',
      status: record.status || 'Completed',
      remark: record.remark,
    });
    setModalOpen(true);
  };

  const handleSelectLiveTerminal = (liveId: string) => {
    setSelectedLiveId(liveId);
    const found = liveTerminals.find((t) => t.id === liveId);
    if (!found) return;
    setForm((prev) => ({
      ...prev,
      outletName: found.outletName,
      mid: found.mid,
      tid: found.tid,
      posType: found.posType || prev.posType,
      branchCode: found.branchCode || prev.branchCode,
      branchName: found.branchName || prev.branchName,
      handledBy: prev.handledBy || found.installerName || '',
    }));
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    if (!form.outletName.trim()) {
      onValidationError('Outlet Name is required.');
      return;
    }
    if (!form.tid.trim() && !form.mid.trim()) {
      onValidationError('Please enter a TID or MID for the terminal.');
      return;
    }
    if (!form.changeDate.trim()) {
      onValidationError('Change Date is required.');
      return;
    }

    onSaveRecord(
      {
        changeDate: form.changeDate.trim(),
        month: normalizeLiveMonthLabel(form.month, form.changeDate),
        outletName: form.outletName.trim(),
        mid: form.mid.trim(),
        tid: form.tid.trim(),
        posType: form.posType.trim(),
        branchCode: form.branchCode.trim(),
        branchName: form.branchName.trim(),
        handledBy: form.handledBy.trim(),
        pinAction: form.pinAction,
        status: form.status,
        remark: form.remark.trim(),
      },
      editingRecord?.id
    );
    setModalOpen(false);
    setEditingRecord(null);
  };

  return (
    <div className="space-y-5">
      {/* Filter, Export & Add Bar */}
      <div className="glass-surface rounded-[20px] p-3.5 sm:p-5 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
        <div className="flex flex-wrap items-center gap-2 w-full lg:flex-1 lg:min-w-[260px]">
          <div className="relative w-full sm:flex-1 sm:min-w-[200px] sm:max-w-xs">
            <Search className="h-4 w-4 text-zinc-600 dark:text-[#96bdd4] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search outlet, MID, TID, installer..."
              className="w-full min-h-[40px] rounded-full pl-9 pr-3.5 py-1.5 text-xs bg-white/85 dark:bg-[#102d48]/82 hover:bg-white dark:hover:bg-[#163a5c] focus:bg-white dark:focus:bg-[#133250] backdrop-blur-sm shadow-xs text-[#111111] dark:text-[#e6f1fa] placeholder:text-zinc-500 dark:placeholder:text-[#89b1c9] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#68C1D5]/45 transition-colors"
            />
          </div>

          <select
            value={yearFilter}
            onChange={(e) => {
              setYearFilter(e.target.value);
              setMonthFilter('');
            }}
            aria-label="Filter PIN logs by year"
            className="rounded-full px-3.5 py-1.5 text-xs font-medium bg-white/85 dark:bg-[#102d48]/82 hover:bg-white dark:hover:bg-[#163a5c] backdrop-blur-sm shadow-xs text-[#111111] dark:text-[#e6f1fa] tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#68C1D5]/45 transition-colors"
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
            aria-label="Filter PIN logs by month"
            className="rounded-full px-3.5 py-1.5 text-xs font-medium bg-white/85 dark:bg-[#102d48]/82 hover:bg-white dark:hover:bg-[#163a5c] backdrop-blur-sm shadow-xs text-[#111111] dark:text-[#e6f1fa] tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#68C1D5]/45 transition-colors"
          >
            <option value="">All Months</option>
            {availableMonths.map((mk) => (
              <option key={mk} value={mk}>
                {formatMonthKeyLabel(mk)}
              </option>
            ))}
          </select>

          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            aria-label="Filter PIN logs by action"
            className="rounded-full px-3.5 py-1.5 text-xs font-medium bg-white/85 dark:bg-[#102d48]/82 hover:bg-white dark:hover:bg-[#163a5c] backdrop-blur-sm shadow-xs text-zinc-700 dark:text-[#bdd5e7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#68C1D5]/45 transition-colors"
          >
            <option value="">All Actions</option>
            {PIN_ACTIONS.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter PIN logs by status"
            className="rounded-full px-3.5 py-1.5 text-xs font-medium bg-white/85 dark:bg-[#102d48]/82 hover:bg-white dark:hover:bg-[#163a5c] backdrop-blur-sm shadow-xs text-zinc-700 dark:text-[#bdd5e7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#68C1D5]/45 transition-colors"
          >
            <option value="">All Statuses</option>
            {PIN_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          {(search || yearFilter || activeMonthFilter || statusFilter || actionFilter) && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setYearFilter('');
                setMonthFilter('');
                setStatusFilter('');
                setActionFilter('');
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-zinc-600 dark:text-[#9cbcd4] hover:text-[#111111] dark:hover:text-white rounded-full hover:bg-white/70 dark:hover:bg-white/[0.09]"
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
              exportMerchantPinToFile(filteredRecords, 'csv', masterLists.installBy);
              onNotifyExport(`Exported ${filteredRecords.length} Merchant PIN records to CSV.`);
            }}
            title={
              canExport
                ? 'Export PIN change logs to CSV'
                : 'View-only account — cannot export data'
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] bg-white/85 dark:bg-[#102d48]/82 backdrop-blur-sm shadow-xs rounded-full hover:bg-white dark:hover:bg-[#163a5c] whitespace-nowrap transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white/85 dark:disabled:hover:bg-[#102d48]/82"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            disabled={!canExport}
            onClick={() => {
              if (!canExport) return;
              exportMerchantPinToFile(filteredRecords, 'xlsx', masterLists.installBy);
              onNotifyExport(
                `Exported ${filteredRecords.length} Merchant PIN records to Excel (.xlsx).`
              );
            }}
            title={
              canExport
                ? 'Export PIN change logs to XLSX'
                : 'View-only account — cannot export data'
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] bg-white/85 dark:bg-[#102d48]/82 backdrop-blur-sm shadow-xs rounded-full hover:bg-white dark:hover:bg-[#163a5c] whitespace-nowrap transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white/85 dark:disabled:hover:bg-[#102d48]/82"
          >
            <Download className="h-3.5 w-3.5" />
            Export XLSX
          </button>
          <button
            type="button"
            disabled={!canEdit}
            onClick={openCreateModal}
            title={
              canEdit
                ? 'Log PIN Change'
                : 'View-only account — cannot edit records'
            }
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#005D7B] hover:bg-[#004a63] rounded-full shadow-sm disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            Log PIN Change
          </button>
        </div>
      </div>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="glass-kpi-tile rounded-[20px] p-5">
          <p className="text-xs font-semibold text-[#00445a] dark:text-[#b4e2ed]">Total PIN Requests</p>
          <p className="mt-2 text-2xl font-semibold text-[#002430] dark:text-[#e6f4f8] tabular-nums tracking-[-0.02em]">
            {summary.total.toLocaleString()}
          </p>
          <p className="mt-1.5 text-xs text-[#356373] dark:text-[#9ed4e2]">Operational audit log (no PIN values stored)</p>
        </div>

        <div className="glass-kpi-tile rounded-[20px] p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#00445a] dark:text-[#b4e2ed]">Completed & Verified</p>
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-green-50 border border-green-200/90 dark:border-transparent dark:bg-green-500/20 text-[10px] font-semibold text-green-700 dark:text-green-300 leading-none">
              <span className="h-1.5 w-1.5 rounded-full bg-green-600" />
              Done
            </span>
          </div>
          <p className="mt-2 text-2xl font-semibold text-[#002430] dark:text-[#e6f4f8] tabular-nums tracking-[-0.02em]">
            {summary.completed.toLocaleString()}
          </p>
          <p className="mt-1.5 text-xs text-[#356373] dark:text-[#9ed4e2]">Merchant confirmed PIN active on terminal</p>
        </div>

        <div className="glass-kpi-tile rounded-[20px] p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#00445a] dark:text-[#b4e2ed]">Pending Requests</p>
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-orange-50 border border-orange-200/90 dark:border-transparent dark:bg-orange-500/20 text-[10px] font-semibold text-orange-700 dark:text-orange-300 leading-none">
              <span className="h-1.5 w-1.5 rounded-full bg-orange-500" />
              Pending
            </span>
          </div>
          <p className="mt-2 text-2xl font-semibold text-[#002430] dark:text-[#e6f4f8] tabular-nums tracking-[-0.02em]">
            {summary.pending.toLocaleString()}
          </p>
          <p className="mt-1.5 text-xs text-[#356373] dark:text-[#9ed4e2]">Awaiting merchant update or confirmation</p>
        </div>

        <div className="glass-kpi-tile rounded-[20px] p-5">
          <p className="text-xs font-semibold text-[#00445a] dark:text-[#b4e2ed]">This Month</p>
          <p className="mt-2 text-2xl font-semibold text-[#002430] dark:text-[#e6f4f8] tabular-nums tracking-[-0.02em]">
            {summary.thisMonthCount.toLocaleString()}
          </p>
          <p className="mt-1.5 text-xs text-[#356373] dark:text-[#9ed4e2]">
            Requests logged in {formatMonthKeyLabel(getTodayIsoDate().slice(0, 7))}
          </p>
        </div>
      </div>

      {/* Merchant PIN Change Cards (Mobile) & Table (Desktop) */}
      <div className="glass-surface rounded-[20px] overflow-hidden">
        <div className="px-4 sm:px-5 py-4 bg-white/45 dark:bg-white/[0.05] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[#005D7B] dark:text-[#68C1D5] shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-[#111111] dark:text-[#e6f1fa]">
                Monthly Merchant Change PIN Log
              </h2>
              <p className="text-xs text-[#52525b] dark:text-[#9cbcd4]">
                Track merchant PIN change, reset, and unlock completions by month and installer.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div
              className="md:hidden inline-flex items-center rounded-full bg-slate-900/[0.06] dark:bg-white/[0.08] backdrop-blur-sm p-0.5"
              role="group"
              aria-label="Mobile layout switcher"
            >
              <button
                type="button"
                onClick={() => setMobileView('cards')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium transition-colors ${
                  mobileView === 'cards'
                    ? 'bg-[#005D7B] hover:bg-[#004a63] text-white shadow-sm'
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
                    ? 'bg-[#005D7B] hover:bg-[#004a63] text-white shadow-sm'
                    : 'text-zinc-600 dark:text-[#9cbcd4]'
                }`}
              >
                <Table2 className="h-3 w-3" />
                Table
              </button>
            </div>
            <span className="text-xs text-zinc-600 dark:text-[#9ec3d9] tabular-nums">
              {filteredRecords.length} record{filteredRecords.length === 1 ? '' : 's'}
            </span>
          </div>
        </div>

        {/* Mobile Cards (< md) */}
        {mobileView === 'cards' && (
          <div className="md:hidden divide-y divide-slate-900/[0.05] dark:divide-white/[0.06] bg-white/35 dark:bg-white/[0.035]">
            {filteredRecords.map((r) => {
              const branchLabel =
                r.branchCode && r.branchName
                  ? `${r.branchCode} — ${r.branchName}`
                  : r.branchCode || r.branchName || '—';
              const isDeleting = confirmDeleteId === r.id;
              return (
                <div key={`card-${r.id}`} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] font-mono text-zinc-600 dark:text-[#9ec3d9] tabular-nums">
                        {normalizeLiveMonthLabel(r.month, r.changeDate) || '—'} &middot; {r.changeDate}
                      </div>
                      <h3 className="text-sm font-semibold text-[#111111] dark:text-[#e6f1fa] mt-0.5 leading-snug">
                        {r.outletName}
                      </h3>
                    </div>
                    <PinStatusBadge status={r.status} />
                  </div>

                  <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                    <div className="min-w-0">
                      <span className="text-[11px] text-zinc-600 dark:text-[#96bdd4] block">PIN Action</span>
                      <span className="font-medium text-zinc-800 dark:text-[#d5e5f2] truncate block">{r.pinAction}</span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[11px] text-zinc-600 dark:text-[#96bdd4] block">Handled By</span>
                      <span className="text-zinc-700 dark:text-[#bdd5e7] truncate block">{r.handledBy || '—'}</span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[11px] text-zinc-600 dark:text-[#96bdd4] block">TID / MID</span>
                      <span className="font-mono text-zinc-700 dark:text-[#bdd5e7] truncate block">
                        {r.tid || '—'}
                        {r.mid ? ` · ${r.mid}` : ''}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[11px] text-zinc-600 dark:text-[#96bdd4] block">Branch</span>
                      <span className="text-zinc-700 dark:text-[#bdd5e7] truncate block">{branchLabel}</span>
                    </div>
                  </div>

                  <div className="pt-2 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-zinc-600 dark:text-[#9ec3d9] truncate">
                      {r.remark || r.posType || 'PIN audit log'}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={!canEdit}
                        onClick={() => {
                          if (!canEdit) return;
                          onToggleStatus(r);
                        }}
                        className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-full text-zinc-600 dark:text-[#9cbcd4] bg-zinc-100 dark:bg-white/[0.08] hover:bg-emerald-50 dark:hover:bg-emerald-500/15 hover:text-emerald-700 dark:hover:text-emerald-300 disabled:opacity-40"
                        aria-label={`Cycle status for ${r.outletName}`}
                      >
                        {r.status.toLowerCase() === 'pending' ? (
                          <Clock className="h-4 w-4" />
                        ) : (
                          <CheckCircle2 className="h-4 w-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={!canEdit}
                        onClick={() => openEditModal(r)}
                        className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] bg-zinc-100 dark:bg-white/[0.08] hover:bg-zinc-200 dark:hover:bg-white/[0.14] disabled:opacity-40"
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
                          className="min-h-[36px] px-3 py-1.5 rounded-full text-xs font-semibold bg-red-600 text-white"
                        >
                          Confirm
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => {
                            if (!canEdit) return;
                            setConfirmDeleteId(r.id);
                          }}
                          className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-full text-zinc-600 dark:text-[#96bdd4] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/18 disabled:opacity-40"
                          aria-label={`Delete ${r.outletName}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {filteredRecords.length === 0 && (
              <div className="py-12 px-4 text-center text-sm text-[#52525b] dark:text-[#9cbcd4]">
                {records.length === 0
                  ? 'No Merchant PIN change requests logged yet. Tap "Log PIN Change" to record the first request.'
                  : 'No PIN change records match the current filters.'}
              </div>
            )}
          </div>
        )}

        <div className={`${mobileView === 'table' ? 'block' : 'hidden md:block'} overflow-x-auto`}>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#dff2f7] dark:bg-[#006d88] border-b-2 border-[#00A3C7] dark:border-b dark:border-white/[0.1] text-[#00384b] dark:text-white font-semibold">
                <th className="py-3 px-4 whitespace-nowrap">Month</th>
                <th className="py-3 px-4 whitespace-nowrap">Change Date</th>
                <th className="py-3 px-4 whitespace-nowrap">Outlet Name</th>
                <th className="py-3 px-4 whitespace-nowrap">MID / TID</th>
                <th className="py-3 px-4 whitespace-nowrap">POS Type</th>
                <th className="py-3 px-4 whitespace-nowrap">PIN Action</th>
                <th className="py-3 px-4 whitespace-nowrap">Handled By</th>
                <th className="py-3 px-4 whitespace-nowrap">Branch</th>
                <th className="py-3 px-4 whitespace-nowrap">Status</th>
                <th className="py-3 px-4 whitespace-nowrap">Remark</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-900/[0.05] dark:divide-white/[0.06]">
              {filteredRecords.map((r) => {
                const branchLabel =
                  r.branchCode && r.branchName
                    ? `${r.branchCode} — ${r.branchName}`
                    : r.branchCode || r.branchName || '—';
                const isDeleting = confirmDeleteId === r.id;
                return (
                  <tr key={r.id} className="hover:bg-white/60 dark:hover:bg-white/[0.08] transition-colors">
                    <td className="py-3 px-4 font-medium text-zinc-700 dark:text-[#bdd5e7] whitespace-nowrap">
                      {normalizeLiveMonthLabel(r.month, r.changeDate) || '—'}
                    </td>
                    <td className="py-3 px-4 font-mono text-zinc-600 dark:text-[#9cbcd4] whitespace-nowrap tabular-nums">
                      {r.changeDate}
                    </td>
                    <td className="py-3 px-4 font-semibold text-[#111111] dark:text-[#e6f1fa] whitespace-nowrap">
                      {r.outletName}
                    </td>
                    <td className="py-3 px-4 font-mono text-zinc-600 dark:text-[#9cbcd4] whitespace-nowrap">
                      <div>{r.tid || '—'}</div>
                      {r.mid && <div className="text-[11px] text-zinc-600 dark:text-[#96bdd4]">{r.mid}</div>}
                    </td>
                    <td className="py-3 px-4 text-zinc-700 dark:text-[#bdd5e7] whitespace-nowrap">
                      {r.posType || '—'}
                    </td>
                    <td className="py-3 px-4 text-zinc-800 dark:text-[#d5e5f2] whitespace-nowrap">{r.pinAction}</td>
                    <td className="py-3 px-4 text-zinc-700 dark:text-[#bdd5e7] whitespace-nowrap">
                      {r.handledBy || '—'}
                    </td>
                    <td className="py-3 px-4 text-zinc-600 dark:text-[#9cbcd4] whitespace-nowrap max-w-[180px] truncate">
                      {branchLabel}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <PinStatusBadge status={r.status} />
                    </td>
                    <td className="py-3 px-4 text-zinc-600 dark:text-[#9cbcd4] max-w-[200px] truncate">
                      {r.remark || '—'}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => {
                            if (!canEdit) return;
                            onToggleStatus(r);
                          }}
                          title={
                            canEdit
                              ? 'Cycle status (Pending → Completed → Verified)'
                              : 'View-only account — cannot edit records'
                          }
                          aria-label={`Cycle status for ${r.outletName}`}
                          className="p-1.5 rounded-full text-zinc-600 dark:text-[#9ec3d9] hover:text-emerald-700 dark:hover:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-500/15 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent transition-colors"
                        >
                          {r.status.toLowerCase() === 'pending' ? (
                            <Clock className="h-3.5 w-3.5" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => openEditModal(r)}
                          title={
                            canEdit
                              ? 'Edit PIN change record'
                              : 'View-only account — cannot edit records'
                          }
                          aria-label={`Edit ${r.outletName}`}
                          className="p-1.5 rounded-full text-zinc-600 dark:text-[#9ec3d9] hover:text-[#111111] dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-white/[0.09] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent transition-colors"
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
                            className="px-2 py-1 rounded-full text-[11px] font-semibold bg-red-600 text-white hover:bg-red-700"
                          >
                            Confirm
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={!canEdit}
                            onClick={() => {
                              if (!canEdit) return;
                              setConfirmDeleteId(r.id);
                            }}
                            title={
                              canEdit
                                ? 'Delete record'
                                : 'View-only account — cannot edit records'
                            }
                            aria-label={`Delete ${r.outletName}`}
                            className="p-1.5 rounded-full text-zinc-600 dark:text-[#96bdd4] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/18 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent transition-colors"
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
                  <td colSpan={11} className="py-12 text-center text-sm text-[#52525b] dark:text-[#9cbcd4]">
                    {records.length === 0
                      ? 'No Merchant PIN change requests logged yet. Click "Log PIN Change" to record the first request.'
                      : 'No PIN change records match the current filters.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Modal (Bottom Sheet on Mobile, Dialog on Desktop) */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/45 dark:bg-slate-950/65 backdrop-blur-md">
          <div className="glass-surface-strong rounded-t-[24px] sm:rounded-[24px] w-full max-w-2xl max-h-[92dvh] sm:max-h-[90vh] flex flex-col overflow-hidden">
            <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
              <span className="w-10 h-1 rounded-full bg-zinc-400/60 dark:bg-slate-400/45" aria-hidden="true" />
            </div>
            <div className="px-4 sm:px-6 py-3 sm:py-4 bg-white/45 dark:bg-white/[0.05] flex items-center justify-between gap-3 shrink-0">
              <div>
                <h2 className="text-base font-semibold text-[#111111] dark:text-[#e6f1fa]">
                  {editingRecord ? 'Edit Merchant PIN Change' : 'Log Merchant PIN Change'}
                </h2>
                <p className="text-xs text-[#52525b] dark:text-[#9cbcd4]">
                  Record operational PIN change status (do not enter actual merchant PIN digits).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-full text-zinc-600 dark:text-[#9ec3d9] hover:text-[#111111] dark:hover:text-white hover:bg-white/70 dark:hover:bg-white/[0.09] shrink-0"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={handleSubmit}
              className="p-4 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] overflow-y-auto space-y-4 text-xs"
            >
              {!editingRecord && liveTerminals.length > 0 && (
                <div className="p-3.5 rounded-2xl bg-white/65 dark:bg-[#102d48]/60 shadow-xs">
                  <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1.5">
                    Quick-fill from Live Terminal (optional)
                  </label>
                  <select
                    value={selectedLiveId}
                    onChange={(e) => handleSelectLiveTerminal(e.target.value)}
                    className="w-full rounded-xl px-3 py-2 bg-white/90 dark:bg-[#102b46]/90 text-[#111111] dark:text-[#e6f1fa] shadow-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#68C1D5]/45 transition-colors"
                  >
                    <option value="">-- Select a Live Terminal to auto-fill --</option>
                    {liveTerminals.slice(0, 200).map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.outletName} · TID {t.tid} ({t.posType || 'POS'})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">
                    Change Date <span className="text-red-600 dark:text-red-400">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={form.changeDate}
                    onChange={(e) => {
                      const val = e.target.value;
                      setForm((prev) => ({
                        ...prev,
                        changeDate: val,
                        month: getMonthLabelFromIso(val) || prev.month,
                      }));
                    }}
                    className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] text-[#111111] dark:text-[#e6f1fa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#68C1D5]/45 transition-colors"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">Month Label</label>
                  <input
                    type="text"
                    value={form.month}
                    onChange={(e) => setForm((prev) => ({ ...prev, month: e.target.value }))}
                    placeholder="e.g. Dec 2026"
                    className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] text-[#111111] dark:text-[#e6f1fa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#68C1D5]/45 transition-colors"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">
                    Merchant Outlet <span className="text-red-600 dark:text-red-400">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={form.outletName}
                    onChange={(e) => setForm((prev) => ({ ...prev, outletName: e.target.value }))}
                    placeholder="Merchant outlet name"
                    className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] text-[#111111] dark:text-[#e6f1fa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#68C1D5]/45 transition-colors"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">TID</label>
                  <input
                    type="text"
                    value={form.tid}
                    onChange={(e) => setForm((prev) => ({ ...prev, tid: e.target.value }))}
                    placeholder="Terminal ID"
                    className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] font-mono text-[#111111] dark:text-[#e6f1fa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#68C1D5]/45 transition-colors"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">MID</label>
                  <input
                    type="text"
                    value={form.mid}
                    onChange={(e) => setForm((prev) => ({ ...prev, mid: e.target.value }))}
                    placeholder="Merchant ID"
                    className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] font-mono text-[#111111] dark:text-[#e6f1fa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#68C1D5]/45 transition-colors"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">PIN Action</label>
                  <select
                    value={form.pinAction}
                    onChange={(e) => setForm((prev) => ({ ...prev, pinAction: e.target.value }))}
                    className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] text-[#111111] dark:text-[#e6f1fa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#68C1D5]/45 transition-colors"
                  >
                    {PIN_ACTIONS.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">Status</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm((prev) => ({ ...prev, status: e.target.value }))}
                    className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] text-[#111111] dark:text-[#e6f1fa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#68C1D5]/45 transition-colors"
                  >
                    {PIN_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">POS Type</label>
                  <input
                    type="text"
                    list="pin-pos-types"
                    value={form.posType}
                    onChange={(e) => setForm((prev) => ({ ...prev, posType: e.target.value }))}
                    placeholder="e.g. Wizar POS Q2 Pro"
                    className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] text-[#111111] dark:text-[#e6f1fa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#68C1D5]/45 transition-colors"
                  />
                  <datalist id="pin-pos-types">
                    {masterLists.posType.map((p) => (
                      <option key={p} value={p} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">
                    Handled By (Installer Name)
                  </label>
                  <input
                    type="text"
                    list="pin-installers"
                    value={form.handledBy}
                    onChange={(e) => {
                      const val = e.target.value;
                      const match = installerOptions.find(
                        (item) => item.name.toLowerCase() === val.trim().toLowerCase()
                      );
                      setForm((prev) => ({
                        ...prev,
                        handledBy: val,
                        branchCode: prev.branchCode || match?.branchCode || '',
                        branchName: prev.branchName || match?.branchName || '',
                      }));
                    }}
                    placeholder="Installer / Support staff"
                    className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] text-[#111111] dark:text-[#e6f1fa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#68C1D5]/45 transition-colors"
                  />
                  <datalist id="pin-installers">
                    {installerOptions.map((item) => (
                      <option key={item.name} value={item.name} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">Branch Code</label>
                  <input
                    type="text"
                    value={form.branchCode}
                    onChange={(e) => setForm((prev) => ({ ...prev, branchCode: e.target.value }))}
                    placeholder="e.g. 001"
                    className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] text-[#111111] dark:text-[#e6f1fa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#68C1D5]/45 transition-colors"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">Branch Name</label>
                  <input
                    type="text"
                    value={form.branchName}
                    onChange={(e) => setForm((prev) => ({ ...prev, branchName: e.target.value }))}
                    placeholder="e.g. Head Office"
                    className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] text-[#111111] dark:text-[#e6f1fa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#68C1D5]/45 transition-colors"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">Remark</label>
                  <textarea
                    rows={2}
                    value={form.remark}
                    onChange={(e) => setForm((prev) => ({ ...prev, remark: e.target.value }))}
                    placeholder="Reason or verification note (never enter secret PIN digits)"
                    className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250] text-[#111111] dark:text-[#e6f1fa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#68C1D5]/45 transition-colors"
                  />
                </div>
              </div>

              <div className="pt-3 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-full text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] bg-slate-900/[0.05] dark:bg-white/[0.065] hover:bg-slate-900/[0.09] dark:hover:bg-white/[0.12] transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-full text-xs font-medium text-white bg-[#005D7B] hover:bg-[#004a63] shadow-sm transition-colors"
                >
                  {editingRecord ? 'Save Changes' : 'Save PIN Record'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

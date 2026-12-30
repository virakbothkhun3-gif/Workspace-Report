import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  Filter,
  LayoutGrid,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Table2,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { InstallerReportRecord, LiveTerminal, MasterLists } from '../types/pos';
import { extractAvailableYears } from '../utils/dateFilter';
import {
  exportInstallerReportTableToFile,
  parseInstallerReportFile,
} from '../utils/excelSync';
import {
  analyzeInstallerDuplicates,
  isMidTidMismatch,
  normalizeBatteryType,
  normalizeInstallType,
  normalizeMerchantStatus,
} from '../utils/installerHelpers';
import {
  ParsedInstallByEntry,
  deriveBranchesFromInstallBy,
  parseInstallByEntry,
} from '../utils/staffEntryHelpers';
import { getTodayIsoDate } from '../utils/uatHelpers';
import { BranchSelectFields } from './BranchSelectFields';

interface MonthlyInstallerViewProps {
  records: InstallerReportRecord[];
  liveTerminals: LiveTerminal[];
  masterLists: MasterLists;
  onSaveRecord: (
    data: Omit<InstallerReportRecord, 'id' | 'no'>,
    editingId?: string
  ) => void;
  onToggleMerchantStatus?: (record: InstallerReportRecord) => void;
  onChangeBatteryType?: (
    record: InstallerReportRecord,
    nextBatteryType: 'Non-Battery' | ''
  ) => void;
  onDeleteRecord: (id: string) => void;
  onImportRecords: (records: InstallerReportRecord[]) => void;
  onDeduplicateRecords: () => void;
  onNotifyExport: (message: string) => void;
  onValidationError: (message: string) => void;
  canImportExport?: boolean;
  canExport?: boolean;
  canEdit?: boolean;
  refreshVersion?: number;
  isRefreshing?: boolean;
  onRefresh?: () => void;
}

const PAGE_SIZE = 50;
const HIDE_GROUP2_STORAGE_KEY = 'operation_workspace_installer_hide_group2';

const SIM_OPTIONS = ['Smart', 'Cellcard', 'Metfone', 'Seatel', 'Wi-Fi Only', 'No SIM'];
const YES_NO_OPTIONS = ['Yes', 'No', 'Pending', 'N/A'];
const MERCHANT_STATUS_OPTIONS = ['NEW', 'REPLACE', 'HOLD'];
const TERMINAL_STATUS_OPTIONS = ['LIVE', 'PENDING', 'HOLD', 'INACTIVE'];
const LOCATION_OPTIONS = [
  'Phnom Penh',
  'Sihanoukville',
  'Kandal',
  'Siem Reap',
  'Battambang',
  'Other Provinces',
];

function isAffirmative(val: string): boolean {
  const lower = val.trim().toLowerCase();
  return (
    lower === 'yes' ||
    lower === 'y' ||
    lower === 'installed' ||
    lower === 'provided' ||
    lower === 'done' ||
    lower === 'true'
  );
}

function hasSimCard(val: string): boolean {
  const lower = val.trim().toLowerCase();
  if (!lower) return false;
  return !['no', 'none', 'n/a', 'na', '-', 'no sim', 'wi-fi only', 'wifi only'].includes(lower);
}

function formatMonthKeyLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-');
  if (!y || !m) return monthKey;
  const date = new Date(Number(y), Number(m) - 1, 1);
  if (Number.isNaN(date.getTime())) return monthKey;
  return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

function getNextMerchantStatus(value: string): string {
  const order = MERCHANT_STATUS_OPTIONS;
  const current = normalizeMerchantStatus(value);
  const idx = order.findIndex((s) => s === current);
  return order[(idx + 1) % order.length];
}

function StatusPill({
  value,
  showCycleIcon = false,
}: {
  value: string;
  showCycleIcon?: boolean;
}) {
  const upper = (value || '').trim().toUpperCase();
  const styles =
    upper === 'NEW' || upper === 'LIVE' || upper === 'ACTIVE' || upper === 'INSTALLED'
      ? 'bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
      : upper === 'REPLACE' || upper === 'REPLACEMENT'
        ? 'bg-orange-50 dark:bg-orange-500/20 text-orange-700 dark:text-orange-300'
        : upper === 'HOLD' || upper === 'ON HOLD'
          ? 'bg-red-50 dark:bg-red-500/20 text-red-700 dark:text-red-300'
          : upper === 'PENDING'
            ? 'bg-amber-50 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300'
            : upper === 'INACTIVE' || upper === 'CLOSED'
              ? 'bg-red-50 dark:bg-red-500/20 text-red-700 dark:text-red-300'
              : 'bg-slate-900/[0.06] dark:bg-white/[0.08] text-zinc-700 dark:text-[#bdd5e7]';
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium whitespace-nowrap ${styles}`}
    >
      <span>{value || '—'}</span>
      {showCycleIcon && (
        <RefreshCw className="h-2.5 w-2.5 opacity-65 shrink-0" aria-hidden="true" />
      )}
    </span>
  );
}

function MerchantIdentityTag({ installType }: { installType?: string }) {
  const normalized = normalizeInstallType(installType);
  if (!normalized) return null;
  const isReplace = normalized === 'Replace';

  return (
    <div
      className={`mt-0.5 text-[10px] font-semibold leading-none whitespace-nowrap ${
        isReplace
          ? 'text-orange-700 dark:text-orange-300'
          : 'text-emerald-700 dark:text-emerald-300'
      }`}
    >
      {normalized}
    </div>
  );
}

function HardwarePill({ value }: { value: string }) {
  const clean = (value || '').trim();
  if (!clean) return <span className="text-zinc-600 dark:text-[#9cbcd4]">—</span>;
  const lower = clean.toLowerCase();
  const styles = isAffirmative(clean)
    ? 'bg-emerald-50/90 dark:bg-emerald-500/18 text-emerald-700 dark:text-emerald-300'
    : lower === 'pending'
      ? 'bg-amber-50/90 dark:bg-amber-500/18 text-amber-800 dark:text-amber-300'
      : 'bg-slate-900/[0.06] dark:bg-white/[0.08] text-zinc-600 dark:text-[#9cbcd4]';
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium whitespace-nowrap ${styles}`}
    >
      {clean}
    </span>
  );
}

interface ColumnFiltersState {
  no: string;
  types: string;
  serialNumber: string;
  tid: string;
  mid: string;
  merchantName: string;
  location: string;
  address: string;
  posStand: string;
  posStandInstallDate: string;
  chargingDock: string;
  simCard: string;
  installDate: string;
  branchCode: string;
  branchName: string;
  remark: string;
}

const EMPTY_COLUMN_FILTERS: ColumnFiltersState = {
  no: '',
  types: '',
  serialNumber: '',
  tid: '',
  mid: '',
  merchantName: '',
  location: '',
  address: '',
  posStand: '',
  posStandInstallDate: '',
  chargingDock: '',
  simCard: '',
  installDate: '',
  branchCode: '',
  branchName: '',
  remark: '',
};

type SortKey = keyof Omit<InstallerReportRecord, 'id'>;

interface InstallerFormState {
  types: string;
  batteryType: string;
  serialNumber: string;
  tid: string;
  mid: string;
  merchantName: string;
  installType: string;
  location: string;
  status: string;
  address: string;
  posStand: string;
  posStandInstallDate: string;
  chargingDock: string;
  simCard: string;
  merchantStatus: string;
  installDate: string;
  installBy: string;
  zoneLead: string;
  branchCode: string;
  branchName: string;
  remark: string;
}

export function MonthlyInstallerView({
  records,
  liveTerminals,
  masterLists,
  onSaveRecord,
  onToggleMerchantStatus,
  onChangeBatteryType,
  onDeleteRecord,
  onImportRecords,
  onDeduplicateRecords,
  onNotifyExport,
  onValidationError,
  canImportExport = true,
  canExport,
  canEdit = true,
  refreshVersion = 0,
  isRefreshing = false,
  onRefresh,
}: MonthlyInstallerViewProps) {
  const allowCsvXlsxExport = canExport ?? canImportExport;
  const [search, setSearch] = useState('');
  const [installerFilter, setInstallerFilter] = useState('');
  const [zoneLeadFilter, setZoneLeadFilter] = useState('');
  const [yearFilter, setYearFilter] = useState('');
  const [monthFilter, setMonthFilter] = useState('');
  const [merchantStatusFilter, setMerchantStatusFilter] = useState('');
  const [pinnedRowIds, setPinnedRowIds] = useState<string[]>([]);
  const [installTypeFilter, setInstallTypeFilter] = useState('');
  const [hardwareFilter, setHardwareFilter] = useState<
    '' | 'stand_yes' | 'stand_no' | 'dock_yes' | 'sim_yes' | 'non_battery'
  >('');
  const [duplicatesOnly, setDuplicatesOnly] = useState(false);
  const [showTableFilters, setShowTableFilters] = useState(true);
  const [hideGroup2, setHideGroup2] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' && window.localStorage.getItem(HIDE_GROUP2_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    setPinnedRowIds([]);
  }, [merchantStatusFilter, refreshVersion]);

  useEffect(() => {
    try {
      window.localStorage.setItem(HIDE_GROUP2_STORAGE_KEY, String(hideGroup2));
    } catch {
      // Ignore storage quota or privacy-mode errors
    }
  }, [hideGroup2]);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>(EMPTY_COLUMN_FILTERS);
  const [sortConfig, setSortConfig] = useState<{
    key: SortKey | null;
    direction: 'asc' | 'desc';
  }>({ key: null, direction: 'asc' });
  const [page, setPage] = useState(1);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [mobileView, setMobileView] = useState<'cards' | 'table'>('cards');

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<InstallerReportRecord | null>(null);
  const [selectedLiveId, setSelectedLiveId] = useState('');
  const [form, setForm] = useState<InstallerFormState>({
    types: masterLists.posType[0] ?? 'Wizar POS Q2 Pro',
    batteryType: '',
    serialNumber: '',
    tid: '',
    mid: '',
    merchantName: '',
    installType: 'New Install',
    location: 'Phnom Penh',
    status: 'LIVE',
    address: '',
    posStand: 'Yes',
    posStandInstallDate: getTodayIsoDate(),
    chargingDock: 'Yes',
    simCard: 'Smart',
    merchantStatus: 'NEW',
    installDate: getTodayIsoDate(),
    installBy: '',
    zoneLead: '',
    branchCode: '',
    branchName: '',
    remark: '',
  });

  const fileInputRef = useRef<HTMLInputElement>(null);
  const copyResetTimerRef = useRef<number | null>(null);
  const [copiedFieldKey, setCopiedFieldKey] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (copyResetTimerRef.current !== null) {
        window.clearTimeout(copyResetTimerRef.current);
      }
    };
  }, []);

  const handleCopyValue = async (copyKey: string, value: string) => {
    const text = value.trim();
    if (!text) return;
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        textarea.style.pointerEvents = 'none';
        document.body.appendChild(textarea);
        textarea.select();
        copied = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch {
        copied = false;
      }
    }
    if (copied) {
      setCopiedFieldKey(copyKey);
      if (copyResetTimerRef.current !== null) {
        window.clearTimeout(copyResetTimerRef.current);
      }
      copyResetTimerRef.current = window.setTimeout(() => {
        setCopiedFieldKey((prev) => (prev === copyKey ? null : prev));
        copyResetTimerRef.current = null;
      }, 1600);
    }
  };

  const renderCopyButton = (copyKey: string, value: string, label: string) => {
    const trimmed = (value || '').trim();
    if (!trimmed) return null;
    const isCopied = copiedFieldKey === copyKey;
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          void handleCopyValue(copyKey, trimmed);
        }}
        aria-label={`Copy ${label}: ${trimmed}`}
        title={isCopied ? 'Copied!' : `Copy ${label}`}
        className={`shrink-0 inline-flex items-center justify-center w-[18px] h-[18px] rounded transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#00A3C7]/50 ${
          isCopied
            ? 'bg-[#f2f9fb] dark:bg-[#68C1D5]/20 text-[#00384b] dark:text-[#bdd5e7] opacity-100'
            : 'text-[#00384b] dark:text-white opacity-55 hover:opacity-100 focus-visible:opacity-100 hover:bg-[#00A3C7]/12 dark:hover:bg-[#68C1D5]/18'
        }`}
      >
        {isCopied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
      </button>
    );
  };

  const duplicateAnalysis = useMemo(
    () => analyzeInstallerDuplicates(records),
    [records]
  );

  const midTidMismatchCount = useMemo(
    () => records.filter((r) => isMidTidMismatch(r.mid, r.tid).mismatch).length,
    [records]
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

  const installByOptions = useMemo(
    () =>
      (masterLists.installBy ?? [])
        .map(parseInstallByEntry)
        .filter((e) => Boolean(e.name))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [masterLists.installBy]
  );

  const zoneLeadOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const raw of masterLists.zoneLead ?? []) {
      const clean = raw.trim();
      if (clean && !map.has(clean.toLowerCase())) {
        map.set(clean.toLowerCase(), clean);
      }
    }
    for (const r of records) {
      const clean = (r.zoneLead ?? '').trim();
      if (clean && !map.has(clean.toLowerCase())) {
        map.set(clean.toLowerCase(), clean);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [masterLists.zoneLead, records]);

  const branchOptions = useMemo(
    () => deriveBranchesFromInstallBy(masterLists.installBy ?? [], masterLists.branches ?? []),
    [masterLists.installBy, masterLists.branches]
  );

  const merchantStatusOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const opt of MERCHANT_STATUS_OPTIONS) {
      map.set(opt.toLowerCase(), opt);
    }
    for (const r of records) {
      const normalized = normalizeMerchantStatus(r.merchantStatus);
      const clean = normalized.trim();
      const lower = clean.toLowerCase();
      if (clean && lower !== 'pending' && lower !== 'inactive' && !map.has(lower)) {
        map.set(lower, clean);
      }
    }
    return Array.from(map.values());
  }, [records]);

  const merchantStatusCounts = useMemo(() => {
    let newCount = 0;
    let replaceCount = 0;
    let holdCount = 0;
    for (const r of records) {
      const upper = (r.merchantStatus || '').trim().toUpperCase();
      if (upper === 'NEW' || upper === 'NEW MERCHANT') newCount += 1;
      else if (upper === 'REPLACE' || upper === 'REPLACEMENT') replaceCount += 1;
      else if (upper === 'HOLD' || upper === 'ON HOLD' || upper === 'ON-HOLD') holdCount += 1;
    }
    return { newCount, replaceCount, holdCount };
  }, [records]);

  const installTypeCounts = useMemo(() => {
    let newInstallCount = 0;
    let replaceCount = 0;
    let noneCount = 0;
    for (const r of records) {
      const normalized = normalizeInstallType(r.installType);
      if (normalized === 'New Install') newInstallCount += 1;
      else if (normalized === 'Replace') replaceCount += 1;
      else noneCount += 1;
    }
    return { newInstallCount, replaceCount, noneCount };
  }, [records]);

  const availableYears = useMemo(
    () => extractAvailableYears(records.map((r) => r.installDate)),
    [records]
  );

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    for (const r of records) {
      const mk = (r.installDate || '').trim().slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(mk) && (!yearFilter || mk.startsWith(`${yearFilter}-`))) {
        set.add(mk);
      }
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [records, yearFilter]);

  const activeMonthFilter = useMemo(
    () => (monthFilter && availableMonths.includes(monthFilter) ? monthFilter : ''),
    [monthFilter, availableMonths]
  );

  const installerSummaryChips = useMemo(() => {
    const counts = new Map<string, { name: string; staffId: string; count: number }>();
    for (const r of records) {
      const name = r.installBy?.trim() || 'Unassigned';
      const key = name.toLowerCase();
      const existing = counts.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(key, {
          name,
          staffId: staffLookup.get(key)?.staffId ?? '',
          count: 1,
        });
      }
    }
    return Array.from(counts.values()).sort(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name)
    );
  }, [records, staffLookup]);

  const tableColumnOptions = useMemo(() => {
    const collect = (getter: (r: InstallerReportRecord) => string) => {
      const map = new Map<string, string>();
      for (const r of records) {
        const clean = getter(r).trim();
        if (clean && !map.has(clean.toLowerCase())) {
          map.set(clean.toLowerCase(), clean);
        }
      }
      return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
    };
    return {
      types: collect((r) => r.types || ''),
      locations: collect((r) => r.location || ''),
      posStands: collect((r) => r.posStand || ''),
      chargingDocks: collect((r) => r.chargingDock || ''),
      simCards: collect((r) => r.simCard || ''),
      branchNames: collect((r) => r.branchName || ''),
    };
  }, [records]);

  const updateColumnFilter = <K extends keyof ColumnFiltersState>(
    key: K,
    value: ColumnFiltersState[K]
  ) => {
    setColumnFilters((prev) => ({ ...prev, [key]: value }));
    setPage(1);
  };

  const clearTableFilters = () => {
    setColumnFilters(EMPTY_COLUMN_FILTERS);
    setMerchantStatusFilter('');
    setInstallTypeFilter('');
    setInstallerFilter('');
    setZoneLeadFilter('');
    setPage(1);
  };

  const toggleSort = (key: SortKey) => {
    setSortConfig((prev) => {
      if (prev.key !== key) return { key, direction: 'asc' };
      if (prev.direction === 'asc') return { key, direction: 'desc' };
      return { key: null, direction: 'asc' };
    });
    setPage(1);
  };

  const activeTableFilterCount = useMemo(() => {
    const colCount = Object.values(columnFilters).filter((v) => v.trim() !== '').length;
    return (
      colCount +
      (merchantStatusFilter ? 1 : 0) +
      (installTypeFilter ? 1 : 0) +
      (installerFilter ? 1 : 0) +
      (zoneLeadFilter ? 1 : 0)
    );
  }, [columnFilters, merchantStatusFilter, installTypeFilter, installerFilter, zoneLeadFilter]);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    const cfNo = columnFilters.no.trim().toLowerCase();
    const cfTypes = columnFilters.types.trim().toLowerCase();
    const cfSerial = columnFilters.serialNumber.trim().toLowerCase();
    const cfTid = columnFilters.tid.trim().toLowerCase();
    const cfMid = columnFilters.mid.trim().toLowerCase();
    const cfMerchant = columnFilters.merchantName.trim().toLowerCase();
    const cfLocation = columnFilters.location.trim().toLowerCase();
    const cfAddress = columnFilters.address.trim().toLowerCase();
    const cfPosStand = columnFilters.posStand.trim().toLowerCase();
    const cfStandDate = columnFilters.posStandInstallDate.trim().toLowerCase();
    const cfDock = columnFilters.chargingDock.trim().toLowerCase();
    const cfSim = columnFilters.simCard.trim().toLowerCase();
    const cfInstallDate = columnFilters.installDate.trim().toLowerCase();
    const cfBranchCode = columnFilters.branchCode.trim().toLowerCase();
    const cfBranchName = columnFilters.branchName.trim().toLowerCase();
    const cfRemark = columnFilters.remark.trim().toLowerCase();

    const filtered = records.filter((r, idx) => {
      if (duplicatesOnly && !duplicateAnalysis.duplicateRowIds.has(r.id)) return false;

      const mk = (r.installDate || '').trim().slice(0, 7);
      if (activeMonthFilter && mk !== activeMonthFilter) return false;
      if (!activeMonthFilter && yearFilter && !mk.startsWith(`${yearFilter}-`)) return false;
      if (
        installerFilter &&
        (r.installBy?.trim() || 'Unassigned').toLowerCase() !== installerFilter.toLowerCase()
      ) {
        return false;
      }
      if (
        zoneLeadFilter &&
        (r.zoneLead?.trim() || 'Unassigned').toLowerCase() !== zoneLeadFilter.toLowerCase()
      ) {
        return false;
      }
      if (
        merchantStatusFilter &&
        normalizeMerchantStatus(r.merchantStatus).toUpperCase() !==
          merchantStatusFilter.toUpperCase() &&
        !pinnedRowIds.includes(r.id)
      ) {
        return false;
      }
      if (installTypeFilter) {
        const normalizedType = normalizeInstallType(r.installType);
        if (installTypeFilter === '__none__') {
          if (normalizedType !== '') return false;
        } else if (normalizedType !== installTypeFilter) {
          return false;
        }
      }
      if (hardwareFilter === 'stand_yes' && !isAffirmative(r.posStand)) return false;
      if (hardwareFilter === 'stand_no' && isAffirmative(r.posStand)) return false;
      if (hardwareFilter === 'dock_yes' && !isAffirmative(r.chargingDock)) return false;
      if (hardwareFilter === 'sim_yes' && !hasSimCard(r.simCard)) return false;
      if (
        hardwareFilter === 'non_battery' &&
        normalizeBatteryType(r.batteryType) !== 'Non-Battery'
      ) {
        return false;
      }

      // Per-column table filters
      if (cfNo && !String(r.no || idx + 1).toLowerCase().includes(cfNo)) return false;
      if (cfTypes) {
        if (cfTypes === '__non_battery__') {
          if (normalizeBatteryType(r.batteryType) !== 'Non-Battery') return false;
        } else if (r.types.trim().toLowerCase() !== cfTypes) {
          return false;
        }
      }
      if (cfSerial && !r.serialNumber.toLowerCase().includes(cfSerial)) return false;
      if (cfTid && !r.tid.toLowerCase().includes(cfTid)) return false;
      if (cfMid && !r.mid.toLowerCase().includes(cfMid)) return false;
      if (cfMerchant && !r.merchantName.toLowerCase().includes(cfMerchant)) return false;
      if (cfLocation && r.location.trim().toLowerCase() !== cfLocation) return false;
      if (cfAddress && !r.address.toLowerCase().includes(cfAddress)) return false;
      if (cfPosStand && r.posStand.trim().toLowerCase() !== cfPosStand) return false;
      if (cfStandDate && !r.posStandInstallDate.toLowerCase().includes(cfStandDate)) return false;
      if (cfDock && r.chargingDock.trim().toLowerCase() !== cfDock) return false;
      if (cfSim && r.simCard.trim().toLowerCase() !== cfSim) return false;
      if (cfInstallDate && !r.installDate.toLowerCase().includes(cfInstallDate)) return false;
      if (cfBranchCode && !r.branchCode.toLowerCase().includes(cfBranchCode)) return false;
      if (cfBranchName && r.branchName.trim().toLowerCase() !== cfBranchName) return false;
      if (cfRemark && !(r.remark ?? '').toLowerCase().includes(cfRemark)) return false;

      if (!q) return true;
      const staffId = staffLookup.get((r.installBy || '').trim().toLowerCase())?.staffId ?? '';
      return (
        r.types.toLowerCase().includes(q) ||
        normalizeBatteryType(r.batteryType).toLowerCase().includes(q) ||
        r.serialNumber.toLowerCase().includes(q) ||
        r.tid.toLowerCase().includes(q) ||
        r.mid.toLowerCase().includes(q) ||
        r.merchantName.toLowerCase().includes(q) ||
        normalizeInstallType(r.installType).toLowerCase().includes(q) ||
        r.location.toLowerCase().includes(q) ||
        r.address.toLowerCase().includes(q) ||
        r.simCard.toLowerCase().includes(q) ||
        r.merchantStatus.toLowerCase().includes(q) ||
        r.installBy.toLowerCase().includes(q) ||
        (r.zoneLead ?? '').toLowerCase().includes(q) ||
        staffId.toLowerCase().includes(q) ||
        r.branchCode.toLowerCase().includes(q) ||
        r.branchName.toLowerCase().includes(q) ||
        (r.remark ?? '').toLowerCase().includes(q)
      );
    });

    if (!sortConfig.key) return filtered;
    const key = sortConfig.key;
    const dir = sortConfig.direction === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (key === 'no') {
        return ((a.no || 0) - (b.no || 0)) * dir;
      }
      const va =
        key === 'installType'
          ? normalizeInstallType(a.installType)
          : String(a[key] ?? '').trim();
      const vb =
        key === 'installType'
          ? normalizeInstallType(b.installType)
          : String(b[key] ?? '').trim();
      if (!va && !vb) return 0;
      if (!va) return 1;
      if (!vb) return -1;
      return va.localeCompare(vb, undefined, { numeric: true, sensitivity: 'base' }) * dir;
    });
  }, [
    records,
    duplicatesOnly,
    duplicateAnalysis.duplicateRowIds,
    search,
    installerFilter,
    zoneLeadFilter,
    yearFilter,
    activeMonthFilter,
    merchantStatusFilter,
    pinnedRowIds,
    installTypeFilter,
    hardwareFilter,
    columnFilters,
    sortConfig,
    staffLookup,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filteredRecords.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const kpis = useMemo(() => {
    const installers = new Set(
      filteredRecords.map((r) => (r.installBy || 'Unassigned').trim().toLowerCase())
    );
    const newMerchants = filteredRecords.filter(
      (r) => r.merchantStatus.trim().toUpperCase() === 'NEW'
    ).length;
    const replaceMerchants = filteredRecords.filter(
      (r) => r.merchantStatus.trim().toUpperCase() === 'REPLACE'
    ).length;
    const holdMerchants = filteredRecords.filter(
      (r) => r.merchantStatus.trim().toUpperCase() === 'HOLD'
    ).length;
    const standCount = filteredRecords.filter((r) => isAffirmative(r.posStand)).length;
    const dockCount = filteredRecords.filter((r) => isAffirmative(r.chargingDock)).length;
    const simCount = filteredRecords.filter((r) => hasSimCard(r.simCard)).length;
    return {
      total: filteredRecords.length,
      installerCount: installers.size,
      newMerchants,
      replaceMerchants,
      holdMerchants,
      standCount,
      dockCount,
      simCount,
    };
  }, [filteredRecords]);

  // Modal duplicate conflict check
  const modalDuplicateConflicts = useMemo(() => {
    if (!modalOpen) {
      return {
        tidMatch: null as InstallerReportRecord | null,
        snMatch: null as InstallerReportRecord | null,
        midMatch: null as InstallerReportRecord | null,
        midTidMismatch: { mismatch: false, midLast8: '', tidDigits: '' },
      };
    }
    const clean = (val: string | undefined) => (val || '').trim().replace(/\s+/g, '').toLowerCase();
    const cleanTid = clean(form.tid);
    const cleanSn = clean(form.serialNumber);
    const cleanMid = clean(form.mid);
    const tidMatch = cleanTid
      ? records.find(
          (r) => r.id !== editingRecord?.id && clean(r.tid) === cleanTid
        ) ?? null
      : null;
    const snMatch = cleanSn
      ? records.find(
          (r) => r.id !== editingRecord?.id && clean(r.serialNumber) === cleanSn
        ) ?? null
      : null;
    const midMatch = cleanMid
      ? records.find(
          (r) => r.id !== editingRecord?.id && clean(r.mid) === cleanMid
        ) ?? null
      : null;
    const midTidMismatch = isMidTidMismatch(form.mid, form.tid);
    return { tidMatch, snMatch, midMatch, midTidMismatch };
  }, [modalOpen, form.tid, form.serialNumber, form.mid, records, editingRecord]);

  const openCreateModal = () => {
    if (!canEdit) return;
    const today = getTodayIsoDate();
    setEditingRecord(null);
    setSelectedLiveId('');
    setForm({
      types: masterLists.posType[0] ?? 'Wizar POS Q2 Pro',
      batteryType: '',
      serialNumber: '',
      tid: '',
      mid: '',
      merchantName: '',
      installType: installTypeFilter === 'Replace' ? 'Replace' : 'New Install',
      location: 'Phnom Penh',
      status: 'LIVE',
      address: '',
      posStand: 'Yes',
      posStandInstallDate: today,
      chargingDock: 'Yes',
      simCard: 'Smart',
      merchantStatus:
        merchantStatusFilter === 'REPLACE'
          ? 'REPLACE'
          : merchantStatusFilter === 'HOLD'
            ? 'HOLD'
            : 'NEW',
      installDate: today,
      installBy: installerFilter && installerFilter !== 'Unassigned' ? installerFilter : '',
      zoneLead: zoneLeadFilter && zoneLeadFilter !== 'Unassigned' ? zoneLeadFilter : '',
      branchCode: '',
      branchName: '',
      remark: '',
    });
    setModalOpen(true);
  };

  const openEditModal = (row: InstallerReportRecord) => {
    if (!canEdit) return;
    setEditingRecord(row);
    setSelectedLiveId('');
    setForm({
      types: row.types,
      batteryType: normalizeBatteryType(row.batteryType),
      serialNumber: row.serialNumber,
      tid: row.tid,
      mid: row.mid,
      merchantName: row.merchantName,
      installType: normalizeInstallType(row.installType),
      location: row.location,
      status: row.status,
      address: row.address,
      posStand: row.posStand,
      posStandInstallDate: row.posStandInstallDate,
      chargingDock: row.chargingDock,
      simCard: row.simCard,
      merchantStatus: normalizeMerchantStatus(row.merchantStatus),
      installDate: row.installDate,
      installBy: row.installBy,
      zoneLead: row.zoneLead ?? '',
      branchCode: row.branchCode,
      branchName: row.branchName,
      remark: row.remark ?? '',
    });
    setModalOpen(true);
  };

  const handleQuickFillFromLive = (liveId: string) => {
    setSelectedLiveId(liveId);
    const found = liveTerminals.find((t) => t.id === liveId);
    if (!found) return;
    const statusUpper = (found.status || 'LIVE').toUpperCase();
    setForm((prev) => ({
      ...prev,
      types: found.posType || prev.types,
      tid: found.tid,
      mid: found.mid,
      merchantName: found.outletName,
      location: found.location || prev.location,
      status: statusUpper,
      address: found.address || prev.address,
      installDate: found.integratedDate || prev.installDate,
      installBy: found.installerName || prev.installBy,
      branchCode: found.branchCode || prev.branchCode,
      branchName: found.branchName || prev.branchName,
      remark: found.remark || prev.remark,
    }));
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    if (!form.merchantName.trim()) {
      onValidationError('Merchant Outlet is required.');
      return;
    }
    if (!form.tid.trim() && !form.serialNumber.trim()) {
      onValidationError('Please enter a TID or Serial Number.');
      return;
    }
    if (modalDuplicateConflicts.tidMatch) {
      onValidationError(
        `Duplicate TID (${form.tid.trim()}) already belongs to "${modalDuplicateConflicts.tidMatch.merchantName}".`
      );
      return;
    }
    if (modalDuplicateConflicts.snMatch) {
      onValidationError(
        `Duplicate Serial Number (${form.serialNumber.trim()}) already belongs to "${modalDuplicateConflicts.snMatch.merchantName}".`
      );
      return;
    }
    onSaveRecord(
      {
        types: form.types.trim(),
        batteryType: normalizeBatteryType(form.batteryType),
        serialNumber: form.serialNumber.trim(),
        tid: form.tid.trim(),
        mid: form.mid.trim(),
        merchantName: form.merchantName.trim(),
        installType: normalizeInstallType(form.installType),
        location: form.location.trim(),
        status: form.status.trim() || 'LIVE',
        address: form.address.trim(),
        posStand: form.posStand.trim(),
        posStandInstallDate: form.posStandInstallDate.trim(),
        chargingDock: form.chargingDock.trim(),
        simCard: form.simCard.trim(),
        merchantStatus: normalizeMerchantStatus(form.merchantStatus),
        installDate: form.installDate.trim(),
        installBy: form.installBy.trim(),
        zoneLead: form.zoneLead.trim(),
        branchCode: form.branchCode.trim(),
        branchName: form.branchName.trim(),
        remark: form.remark.trim(),
      },
      editingRecord?.id
    );
    setModalOpen(false);
    setEditingRecord(null);
  };

  const handleFileImport = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!canImportExport || !file) return;
    try {
      const parsed = await parseInstallerReportFile(file, masterLists);
      if (parsed.length === 0) {
        onValidationError(
          'No matching Installation Log columns found. Expected TYPES, Serial Number, TID, MID, Merchant Outlet, POS STAND, Charging Dock, Sim CARD, MERCHANT STATUS, Install by.'
        );
        return;
      }
      onImportRecords(parsed);
      setPage(1);
    } catch (err) {
      onValidationError(
        err instanceof Error && err.message
          ? err.message
          : 'Unable to read the selected Excel or CSV file.'
      );
    }
  };

  const hasColumnFilters = Object.values(columnFilters).some((v) => v.trim() !== '');

  const hasFilters = Boolean(
    search ||
      installerFilter ||
      zoneLeadFilter ||
      yearFilter ||
      activeMonthFilter ||
      merchantStatusFilter ||
      installTypeFilter ||
      hardwareFilter ||
      duplicatesOnly ||
      hasColumnFilters
  );

  return (
    <div className="space-y-3.5">
      {/* Filter & Actions Bar */}
      <div className="glass-surface rounded-[18px] p-3.5 sm:p-4 space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5">
          <div className="relative w-full sm:flex-1 sm:min-w-[240px] sm:max-w-md">
            <Search className="h-4 w-4 text-zinc-600 dark:text-[#9cbcd4] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search Merchant, Serial No., TID, MID, Install by, Zone Lead, Branch..."
              className="w-full min-h-[40px] rounded-full bg-white/85 dark:bg-[#133250]/82 shadow-xs pl-10 pr-4 py-2 text-xs sm:text-sm focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#00A3C7]/45"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            {canImportExport && (
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleFileImport}
                className="hidden"
              />
            )}
            <button
              type="button"
              disabled={!canImportExport}
              onClick={() => {
                if (!canImportExport) return;
                fileInputRef.current?.click();
              }}
              title={
                canImportExport
                  ? 'Import Installer Sheet (.xlsx, .xls, .csv)'
                  : 'Admin only — operators cannot import data'
              }
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] bg-white/85 dark:bg-[#133250]/82 shadow-xs rounded-full hover:bg-white dark:hover:bg-[#133250] whitespace-nowrap transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white/85 dark:disabled:hover:bg-[#133250]/82"
            >
              <Upload className="h-3.5 w-3.5" />
              <span className="sm:hidden">Import</span>
              <span className="hidden sm:inline">Import Sheet</span>
            </button>
            <button
              type="button"
              disabled={!allowCsvXlsxExport}
              onClick={() => {
                if (!allowCsvXlsxExport) return;
                exportInstallerReportTableToFile(filteredRecords, 'csv');
                onNotifyExport(
                  `Exported ${filteredRecords.length.toLocaleString()} Installation Log rows to CSV.`
                );
              }}
              title={
                allowCsvXlsxExport
                  ? 'Export Installation Log to CSV'
                  : 'View-only account — cannot export data'
              }
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] bg-white/85 dark:bg-[#133250]/82 shadow-xs rounded-full hover:bg-white dark:hover:bg-[#133250] whitespace-nowrap transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white/85 dark:disabled:hover:bg-[#133250]/82"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="sm:hidden">CSV</span>
              <span className="hidden sm:inline">Export CSV</span>
            </button>
            <button
              type="button"
              disabled={!allowCsvXlsxExport}
              onClick={() => {
                if (!allowCsvXlsxExport) return;
                exportInstallerReportTableToFile(filteredRecords, 'xlsx');
                onNotifyExport(
                  `Exported ${filteredRecords.length.toLocaleString()} Installation Log rows to Excel (.xlsx).`
                );
              }}
              title={
                allowCsvXlsxExport
                  ? 'Export Installation Log to XLSX'
                  : 'View-only account — cannot export data'
              }
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] bg-white/85 dark:bg-[#133250]/82 shadow-xs rounded-full hover:bg-white dark:hover:bg-[#133250] whitespace-nowrap transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white/85 dark:disabled:hover:bg-[#133250]/82"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="sm:hidden">XLSX</span>
              <span className="hidden sm:inline">Export XLSX</span>
            </button>
            <button
              type="button"
              disabled={!canEdit}
              onClick={openCreateModal}
              title={
                canEdit
                  ? 'Add Installation record'
                  : 'View-only account — cannot edit records'
              }
              className="min-h-[38px] ml-auto sm:ml-0 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#005D7B] hover:bg-[#004a63] rounded-full shadow-sm disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Installation
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 max-w-full">
          {/* Primary MERCHANT STATUS filter (NEW / REPLACE / HOLD) */}
          <div className="inline-flex items-center rounded-full bg-slate-900/[0.06] dark:bg-white/[0.08] p-0.5 max-w-full overflow-x-auto cards-scroller">
            <button
              type="button"
              onClick={() => {
                setMerchantStatusFilter('');
                setPage(1);
              }}
              className={`min-h-[32px] px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                merchantStatusFilter === ''
                  ? 'bg-[#005D7B] text-white shadow-xs'
                  : 'text-[#00384b] dark:text-[#bdd5e7] hover:bg-[#f2f9fb] dark:hover:bg-white/10'
              }`}
            >
              All ({records.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setMerchantStatusFilter((prev) => (prev === 'NEW' ? '' : 'NEW'));
                setPage(1);
              }}
              className={`min-h-[32px] px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap tabular-nums shrink-0 ${
                merchantStatusFilter === 'NEW'
                  ? 'bg-emerald-600 text-white'
                  : 'text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50/80 dark:hover:bg-emerald-500/20'
              }`}
            >
              NEW ({merchantStatusCounts.newCount})
            </button>
            <button
              type="button"
              onClick={() => {
                setMerchantStatusFilter((prev) => (prev === 'REPLACE' ? '' : 'REPLACE'));
                setPage(1);
              }}
              className={`min-h-[32px] px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap tabular-nums shrink-0 ${
                merchantStatusFilter === 'REPLACE'
                  ? 'bg-orange-600 text-white'
                  : 'text-orange-700 dark:text-orange-300 hover:bg-orange-50/80 dark:hover:bg-orange-500/20'
              }`}
            >
              REPLACE ({merchantStatusCounts.replaceCount})
            </button>
            <button
              type="button"
              onClick={() => {
                setMerchantStatusFilter((prev) => (prev === 'HOLD' ? '' : 'HOLD'));
                setPage(1);
              }}
              title={
                merchantStatusCounts.holdCount > 0
                  ? `${merchantStatusCounts.holdCount.toLocaleString()} installation${merchantStatusCounts.holdCount === 1 ? '' : 's'} on HOLD`
                  : 'No installations on HOLD'
              }
              className={`relative min-h-[32px] inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap tabular-nums shrink-0 ${
                merchantStatusFilter === 'HOLD'
                  ? 'bg-red-600 text-white shadow-xs'
                  : 'text-red-700 dark:text-red-300 hover:bg-red-50/70 dark:hover:bg-red-500/20'
              }`}
            >
              <span>HOLD</span>
              <span
                className={`inline-flex items-center justify-center min-w-[20px] h-[18px] px-1.5 rounded-full text-[11px] font-bold leading-none tabular-nums ${
                  merchantStatusFilter === 'HOLD'
                    ? 'bg-white text-red-700'
                    : merchantStatusCounts.holdCount > 0
                      ? 'bg-red-600 text-white shadow-[0_2px_6px_rgba(239,68,68,0.45)]'
                      : 'bg-red-600/10 text-red-700/75 dark:text-red-300/75'
                }`}
              >
                {merchantStatusCounts.holdCount.toLocaleString()}
              </span>
            </button>
          </div>

          <select
            value={installTypeFilter}
            onChange={(e) => {
              setInstallTypeFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by Install Type"
            className={`rounded-full px-3 py-1.5 text-xs font-medium shadow-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/40 transition-colors ${
              installTypeFilter === 'New Install'
                ? 'bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 ring-1 ring-emerald-200 dark:ring-emerald-500/35'
                : installTypeFilter === 'Replace'
                  ? 'bg-orange-50 dark:bg-orange-500/20 text-orange-700 dark:text-orange-300 ring-1 ring-orange-200 dark:ring-orange-500/35'
                  : installTypeFilter === '__none__'
                    ? 'bg-amber-50 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 ring-1 ring-amber-200 dark:ring-amber-500/35'
                    : 'bg-white/85 dark:bg-[#133250]/82 text-[#00384b] dark:text-white hover:bg-white dark:hover:bg-[#133250]'
            }`}
          >
            <option value="">All Install Types</option>
            <option value="New Install">New Install ({installTypeCounts.newInstallCount})</option>
            <option value="Replace">Replace ({installTypeCounts.replaceCount})</option>
            {installTypeCounts.noneCount > 0 && (
              <option value="__none__">Unset ({installTypeCounts.noneCount})</option>
            )}
          </select>

          <select
            value={installerFilter}
            onChange={(e) => {
              setInstallerFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by Install by"
            className="rounded-full px-3 py-1.5 text-xs font-medium bg-white/85 dark:bg-[#133250]/82 shadow-xs text-[#00384b] dark:text-white hover:bg-white dark:hover:bg-[#133250] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#00A3C7]/45"
          >
            <option value="">All Installers</option>
            {installerSummaryChips.map((c) => (
              <option key={c.name} value={c.name}>
                {c.staffId ? `${c.staffId} — ${c.name}` : c.name} ({c.count})
              </option>
            ))}
          </select>

          <select
            value={zoneLeadFilter}
            onChange={(e) => {
              setZoneLeadFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by Zone Lead"
            className="rounded-full px-3 py-1.5 text-xs font-medium bg-white/85 dark:bg-[#133250]/82 shadow-xs text-[#00384b] dark:text-white hover:bg-white dark:hover:bg-[#133250] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#00A3C7]/45"
          >
            <option value="">All Zone Leads</option>
            {zoneLeadOptions.map((lead) => (
              <option key={lead} value={lead}>
                {lead}
              </option>
            ))}
          </select>

          <select
            value={yearFilter}
            onChange={(e) => {
              setYearFilter(e.target.value);
              setMonthFilter('');
              setPage(1);
            }}
            aria-label="Filter by Install year"
            className="rounded-full px-3 py-1.5 text-xs font-medium bg-white/85 dark:bg-[#133250]/82 shadow-xs text-[#00384b] dark:text-white tabular-nums hover:bg-white dark:hover:bg-[#133250] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#00A3C7]/45"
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
            onChange={(e) => {
              setMonthFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by Install month"
            className="rounded-full px-3 py-1.5 text-xs font-medium bg-white/85 dark:bg-[#133250]/82 shadow-xs text-[#00384b] dark:text-white tabular-nums hover:bg-white dark:hover:bg-[#133250] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#00A3C7]/45"
          >
            <option value="">All Months</option>
            {availableMonths.map((mk) => (
              <option key={mk} value={mk}>
                {formatMonthKeyLabel(mk)}
              </option>
            ))}
          </select>

          <select
            value={hardwareFilter}
            onChange={(e) => {
              setHardwareFilter(e.target.value as typeof hardwareFilter);
              setPage(1);
            }}
            aria-label="Filter by hardware accessories"
            className="rounded-full px-3 py-1.5 text-xs font-medium bg-white/85 dark:bg-[#133250]/82 shadow-xs text-zinc-700 dark:text-[#bdd5e7] hover:bg-white dark:hover:bg-[#133250] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#00A3C7]/45"
          >
            <option value="">All Accessories &amp; SIM</option>
            <option value="stand_yes">POS Stand: Yes</option>
            <option value="stand_no">POS Stand: No</option>
            <option value="dock_yes">Charging Dock: Yes</option>
            <option value="sim_yes">SIM Card: Provided</option>
            <option value="non_battery">Non-Battery</option>
          </select>

          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setInstallerFilter('');
                setZoneLeadFilter('');
                setYearFilter('');
                setMonthFilter('');
                setMerchantStatusFilter('');
                setInstallTypeFilter('');
                setHardwareFilter('');
                setDuplicatesOnly(false);
                setColumnFilters(EMPTY_COLUMN_FILTERS);
                setSortConfig({ key: null, direction: 'asc' });
                setPage(1);
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-zinc-600 dark:text-[#9cbcd4] text-[#00384b] dark:hover:text-white rounded-full hover:bg-zinc-100 dark:hover:bg-white/[0.09]"
            >
              <X className="h-3.5 w-3.5" />
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Duplicate & MID/TID Mismatch Detection Banner */}
      {(duplicateAnalysis.totalConflictingRows > 0 || midTidMismatchCount > 0) && (
        <div className="rounded-[20px] bg-[#e0f3f8]/90 dark:bg-[#68C1D5]/18 shadow-xs px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-[#00384b] dark:text-[#bdd5e7]">
            <AlertCircle className="h-4 w-4 text-[#00384b] dark:text-[#bdd5e7] shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">
                {duplicateAnalysis.totalConflictingRows > 0
                  ? `Duplicate information detected across ${duplicateAnalysis.totalConflictingRows} rows`
                  : `${midTidMismatchCount.toLocaleString()} MID / TID mismatch${midTidMismatchCount === 1 ? '' : 'es'} detected`}
              </p>
              <p className="text-[#00384b] dark:text-[#bdd5e7] mt-0.5">
                {duplicateAnalysis.duplicateTidCount > 0 &&
                  `${duplicateAnalysis.duplicateTidCount} duplicate TID(s) · `}
                {duplicateAnalysis.duplicateSerialCount > 0 &&
                  `${duplicateAnalysis.duplicateSerialCount} duplicate Serial Number(s) · `}
                {duplicateAnalysis.duplicateCompositeCount > 0 &&
                  `${duplicateAnalysis.duplicateCompositeCount} duplicate merchant entries · `}
                {midTidMismatchCount > 0 &&
                  `${midTidMismatchCount.toLocaleString()} record(s) where last 8 digits of MID ≠ TID · `}
                {duplicateAnalysis.totalConflictingRows > 0
                  ? 'Merge redundant copies or review mismatches in Duplicate Alerts.'
                  : 'Flagged rows are marked with MID ≠ TID below and saved in Duplicate Alerts.'}
              </p>
            </div>
          </div>

          {duplicateAnalysis.totalConflictingRows > 0 && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setDuplicatesOnly((prev) => !prev);
                  setPage(1);
                }}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors ${
                  duplicatesOnly
                    ? 'bg-[#005D7B] text-white shadow-xs'
                    : 'bg-white/90 dark:bg-[#133250]/90 text-[#00384b] dark:text-[#bdd5e7] shadow-xs hover:bg-white dark:hover:bg-[#133250]'
                }`}
              >
                {duplicatesOnly ? 'Showing Duplicates' : 'Show Duplicates Only'}
              </button>
              <button
                type="button"
                disabled={!canEdit}
                onClick={() => {
                  if (!canEdit) return;
                  onDeduplicateRecords();
                  setDuplicatesOnly(false);
                  setPage(1);
                }}
                title={
                  canEdit
                    ? 'Merge and remove duplicate records'
                    : 'View-only account — cannot edit records'
                }
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-medium bg-[#005D7B] hover:bg-[#004a63] text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Fix All Duplicates
              </button>
            </div>
          )}
        </div>
      )}

      {/* 4-Column Easy-to-Scan KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {(() => {
          const activeStatus = merchantStatusFilter.trim().toUpperCase();
          const label = activeStatus ? `${activeStatus} Installations` : 'Total Installations';
          const cardClass =
            activeStatus === 'NEW'
              ? '!bg-emerald-50/90 dark:!bg-emerald-500/[0.14] border border-emerald-300/90 dark:border-emerald-400/45 ring-2 ring-emerald-500/18'
              : activeStatus === 'REPLACE'
                ? '!bg-orange-50/90 dark:!bg-orange-500/[0.14] border border-orange-300/90 dark:border-orange-400/45 ring-2 ring-orange-500/18'
                : activeStatus === 'HOLD'
                  ? '!bg-red-50/90 dark:!bg-red-500/[0.14] border border-red-300/90 dark:border-red-400/45 ring-2 ring-red-500/20'
                  : 'glass-kpi-tile';
          const titleClass =
            activeStatus === 'NEW'
              ? 'text-emerald-800 dark:text-emerald-200'
              : activeStatus === 'REPLACE'
                ? 'text-orange-800 dark:text-orange-200'
                : activeStatus === 'HOLD'
                  ? 'text-red-800 dark:text-red-200'
                  : 'text-[#00384b] dark:text-[#bdd5e7]';
          const valueClass =
            activeStatus === 'NEW'
              ? 'text-emerald-700 dark:text-emerald-300'
              : activeStatus === 'REPLACE'
                ? 'text-orange-700 dark:text-orange-300'
                : activeStatus === 'HOLD'
                  ? 'text-red-700 dark:text-red-300'
                  : 'text-[#00384b] dark:text-white';
          const subClass =
            activeStatus === 'NEW'
              ? 'text-emerald-700/85 dark:text-emerald-200/85'
              : activeStatus === 'REPLACE'
                ? 'text-orange-700/85 dark:text-orange-200/85'
                : activeStatus === 'HOLD'
                  ? 'text-red-700/85 dark:text-red-200/85'
                  : 'text-[#385360] dark:text-[#bdd5e7]';
          const badgeClass =
            activeStatus === 'NEW'
              ? 'bg-emerald-100/90 border border-emerald-300/90 dark:border-emerald-400/35 dark:bg-emerald-500/25 text-emerald-800 dark:text-emerald-200'
              : activeStatus === 'REPLACE'
                ? 'bg-orange-100/90 border border-orange-300/90 dark:border-orange-400/35 dark:bg-orange-500/25 text-orange-800 dark:text-orange-200'
                : activeStatus === 'HOLD'
                  ? 'bg-red-100/90 border border-red-300/90 dark:border-red-400/35 dark:bg-red-500/25 text-red-800 dark:text-red-200'
                  : '';
          const dotClass =
            activeStatus === 'NEW'
              ? 'bg-emerald-600'
              : activeStatus === 'REPLACE'
                ? 'bg-orange-600'
                : activeStatus === 'HOLD'
                  ? 'bg-red-600'
                  : '';
          const statusCardAccent =
            activeStatus === 'NEW'
              ? '!bg-emerald-50/55 dark:!bg-emerald-500/[0.09] border border-emerald-200/90 dark:border-emerald-400/35'
              : activeStatus === 'REPLACE'
                ? '!bg-orange-50/55 dark:!bg-orange-500/[0.09] border border-orange-200/90 dark:border-orange-400/35'
                : activeStatus === 'HOLD'
                  ? '!bg-red-50/55 dark:!bg-red-500/[0.09] border border-red-200/90 dark:border-red-400/35'
                  : 'glass-kpi-tile';
          return (
            <>
              <div className={`rounded-[18px] p-3.5 sm:p-4 transition-all ${cardClass}`}>
                <div className="flex items-center justify-between gap-2">
                  <p className={`text-[11px] font-semibold ${titleClass}`}>{label}</p>
                  {activeStatus && badgeClass && (
                    <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold leading-none ${badgeClass}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
                      {activeStatus}
                    </span>
                  )}
                </div>
                <p className={`mt-1 text-2xl font-semibold tabular-nums tracking-[-0.02em] ${valueClass}`}>
                  {kpis.total.toLocaleString()}
                </p>
                <p className={`mt-1 text-[11px] tabular-nums ${subClass}`}>
                  Across {kpis.installerCount} installer{kpis.installerCount === 1 ? '' : 's'}
                  {activeStatus ? ` · Filtered by ${activeStatus}` : ''}
                </p>
              </div>

              <div className={`rounded-[18px] p-3.5 sm:p-4 transition-all ${statusCardAccent}`}>
                <p className={`text-[11px] font-semibold ${titleClass}`}>
                  Merchant Status (NEW / REPLACE / HOLD)
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 tabular-nums">
                  <button
                    type="button"
                    onClick={() => {
                      setMerchantStatusFilter((prev) => (prev === 'NEW' ? '' : 'NEW'));
                      setPage(1);
                    }}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-xs font-semibold transition-colors ${
                      merchantStatusFilter === 'NEW'
                        ? 'bg-emerald-600 border-emerald-600 text-white ring-2 ring-emerald-500/35'
                        : 'bg-emerald-50 border-emerald-200/90 hover:bg-emerald-100/80 dark:border-emerald-500/30 dark:bg-emerald-500/20 dark:hover:bg-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                    }`}
                    title="Filter by NEW"
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        merchantStatusFilter === 'NEW' ? 'bg-white' : 'bg-emerald-600 dark:bg-emerald-400'
                      }`}
                    />
                    {kpis.newMerchants.toLocaleString()} NEW
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMerchantStatusFilter((prev) => (prev === 'REPLACE' ? '' : 'REPLACE'));
                      setPage(1);
                    }}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-xs font-semibold transition-colors ${
                      merchantStatusFilter === 'REPLACE'
                        ? 'bg-orange-600 border-orange-600 text-white ring-2 ring-orange-500/35'
                        : 'bg-orange-50 border-orange-200/90 hover:bg-orange-100/80 dark:border-orange-500/30 dark:bg-orange-500/20 dark:hover:bg-orange-500/30 text-orange-700 dark:text-orange-300'
                    }`}
                    title="Filter by REPLACE"
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        merchantStatusFilter === 'REPLACE' ? 'bg-white' : 'bg-orange-600 dark:bg-orange-400'
                      }`}
                    />
                    {kpis.replaceMerchants.toLocaleString()} REPLACE
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMerchantStatusFilter((prev) => (prev === 'HOLD' ? '' : 'HOLD'));
                      setPage(1);
                    }}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-xs font-semibold transition-colors ${
                      merchantStatusFilter === 'HOLD'
                        ? 'bg-red-600 border-red-600 text-white ring-2 ring-red-500/35'
                        : 'bg-red-50 border-red-200/90 hover:bg-red-100/80 dark:border-red-500/30 dark:bg-red-500/20 dark:hover:bg-red-500/30 text-red-700 dark:text-red-300'
                    }`}
                    title="Filter by HOLD"
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        merchantStatusFilter === 'HOLD' ? 'bg-white' : 'bg-red-600 dark:bg-red-400'
                      }`}
                    />
                    {kpis.holdMerchants.toLocaleString()} HOLD
                  </button>
                </div>
                <p className={`mt-1.5 text-[11px] ${subClass}`}>
                  Click NEW, REPLACE, or HOLD to filter instantly
                </p>
              </div>
            </>
          );
        })()}

        <div className="glass-kpi-tile rounded-[18px] p-3.5 sm:p-4">
          <p className="text-[11px] font-semibold text-[#00384b] dark:text-[#bdd5e7]">POS Stand &amp; Charging Dock</p>
          <p className="mt-1 text-2xl font-semibold text-[#00384b] dark:text-white tabular-nums tracking-[-0.02em]">
            {kpis.standCount.toLocaleString()}
          </p>
          <p className="mt-1 text-[11px] text-[#385360] dark:text-[#bdd5e7] tabular-nums">
            With POS Stand · {kpis.dockCount.toLocaleString()} with Charging Dock
          </p>
        </div>

        <div className="glass-kpi-tile rounded-[18px] p-3.5 sm:p-4">
          <p className="text-[11px] font-semibold text-[#00384b] dark:text-[#bdd5e7]">SIM Card Provisioned</p>
          <p className="mt-1 text-2xl font-semibold text-[#00384b] dark:text-white tabular-nums tracking-[-0.02em]">
            {kpis.simCount.toLocaleString()}
          </p>
          <p className="mt-1 text-[11px] text-[#385360] dark:text-[#bdd5e7] tabular-nums">
            Terminals fitted with cellular SIM card
          </p>
        </div>
      </div>

      {/* Quick Installer Selector Chips */}
      {canImportExport && installerSummaryChips.length > 0 && (
        <div className="glass-surface rounded-[18px] px-3.5 py-2 flex items-center gap-1.5 overflow-x-auto">
          <span className="text-xs font-semibold text-zinc-600 dark:text-[#9cbcd4] shrink-0 mr-1 flex items-center gap-1.5">
            <UserCheck className="h-3.5 w-3.5 text-[#00384b] dark:text-white" />
            Install by:
          </span>
          <button
            type="button"
            onClick={() => {
              setInstallerFilter('');
              setPage(1);
            }}
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap transition-colors ${
              installerFilter === ''
                ? 'bg-[#005D7B] hover:bg-[#004a63] text-white'
                : 'bg-white/70 dark:bg-[#133250]/66 text-zinc-700 dark:text-[#bdd5e7] hover:bg-white dark:hover:bg-[#133250]'
            }`}
          >
            All ({records.length})
          </button>
          {installerSummaryChips.slice(0, 14).map((chip) => {
            const isSelected = installerFilter.toLowerCase() === chip.name.toLowerCase();
            return (
              <button
                key={chip.name}
                type="button"
                onClick={() => {
                  setInstallerFilter(isSelected ? '' : chip.name);
                  setPage(1);
                }}
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap transition-colors tabular-nums ${
                  isSelected
                    ? 'bg-[#005D7B] text-white'
                    : 'bg-white/70 dark:bg-[#133250]/66 text-zinc-700 dark:text-[#bdd5e7] hover:bg-white dark:hover:bg-[#133250]'
                }`}
              >
                {chip.name} ({chip.count})
              </button>
            );
          })}
        </div>
      )}

      {/* Structured Deployment Table */}
      <div className="glass-surface rounded-[18px] overflow-hidden">
        <div className="px-4 py-3 bg-white/35 dark:bg-white/[0.035] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#00384b] dark:text-white">
              Installation Log — Terminal &amp; Accessory Deployment Table
            </h2>
            <p className="text-[11px] text-[#385360] dark:text-[#9cbcd4]">
              Filter directly on any column or click a header to sort. Duplicate TIDs and Serial
              Numbers are checked automatically.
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
            {activeTableFilterCount > 0 && (
              <button
                type="button"
                onClick={clearTableFilters}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium bg-[#e0f3f8]/80 dark:bg-[#133250]/82 text-[#00384b] dark:text-white hover:bg-[#e0f3f8] dark:hover:bg-[#133250]/22 transition-colors"
              >
                <X className="h-3 w-3" />
                Clear Table Filters ({activeTableFilterCount})
              </button>
            )}
            <button
              type="button"
              onClick={() => setHideGroup2((prev) => !prev)}
              className={`hidden md:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                hideGroup2
                  ? 'bg-[#e0f3f8]/90 dark:bg-[#133250]/92 text-[#00384b] dark:text-white hover:bg-[#e0f3f8] dark:hover:bg-[#133250]/22 shadow-xs'
                  : 'bg-white/85 dark:bg-[#133250]/82 text-zinc-700 dark:text-[#bdd5e7] hover:bg-white dark:hover:bg-[#133250] shadow-xs'
              }`}
              title={
                hideGroup2
                  ? 'Unhide 2. Accessories & SIM columns'
                  : 'Hide 2. Accessories & SIM columns to save horizontal space'
              }
            >
              {hideGroup2 ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              {hideGroup2
                ? 'Unhide 2. Accessories & SIM (4)'
                : 'Hide 2. Accessories & SIM'}
            </button>
            <button
              type="button"
              disabled={isRefreshing}
              onClick={() => {
                setPinnedRowIds([]);
                onRefresh?.();
              }}
              title={
                pinnedRowIds.length > 0
                  ? 'Refresh list to apply updated status filters and sync latest data'
                  : 'Refresh table and sync latest updates'
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold transition-all disabled:opacity-65 disabled:cursor-wait ${
                pinnedRowIds.length > 0
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm ring-2 ring-emerald-500/25'
                  : 'bg-white/85 dark:bg-[#133250]/82 text-[#00384b] dark:text-[#bdd5e7] hover:bg-[#e0f3f8] dark:hover:bg-[#133250] shadow-xs'
              }`}
            >
              <RefreshCw className={`h-3 w-3 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>
                {isRefreshing
                  ? 'Refreshing...'
                  : pinnedRowIds.length > 0
                    ? `Refresh (${pinnedRowIds.length} updated)`
                    : 'Refresh'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setShowTableFilters((prev) => !prev)}
              className={`hidden md:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                showTableFilters
                  ? 'bg-[#005D7B] hover:bg-[#004a63] text-white shadow-xs'
                  : 'bg-white/85 dark:bg-[#133250]/82 text-zinc-700 dark:text-[#bdd5e7] hover:bg-white dark:hover:bg-[#133250] shadow-xs'
              }`}
            >
              <Filter className="h-3 w-3" />
              {showTableFilters ? 'Column Filters On' : 'Column Filters Off'}
            </button>
            <span className="text-xs text-zinc-600 dark:text-[#9cbcd4] tabular-nums ml-1">
              Showing {pageRows.length} of {filteredRecords.length.toLocaleString()} record
              {filteredRecords.length === 1 ? '' : 's'}
            </span>
          </div>
        </div>

        {/* Mobile Cards View (< md) */}
        {mobileView === 'cards' && (
          <div className="md:hidden divide-y divide-slate-900/[0.05] dark:divide-white/[0.06]">
            {pageRows.map((row) => {
              const isDuplicate = duplicateAnalysis.duplicateRowIds.has(row.id);
              const isDeleting = confirmDeleteId === row.id;
              const staffMeta = staffLookup.get(row.installBy.trim().toLowerCase());
              const rowStatusUpper = normalizeMerchantStatus(row.merchantStatus).toUpperCase();
              const cardStatusTint = isDuplicate
                ? 'bg-[#e0f3f8]/75'
                : rowStatusUpper === 'HOLD'
                  ? 'bg-red-50/75 dark:bg-red-500/[0.11] border-l-4 border-l-red-500'
                  : rowStatusUpper === 'REPLACE'
                    ? 'bg-orange-50/65 dark:bg-orange-500/[0.09] border-l-4 border-l-orange-500'
                    : 'bg-white/35 dark:bg-white/[0.035]';
              return (
                <div
                  key={`card-${row.id}`}
                  className={`p-4 space-y-2.5 transition-colors ${cardStatusTint}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-zinc-600 dark:text-[#9cbcd4] tabular-nums">
                        <span>#{row.no}</span>
                        {row.tid && (
                          <>
                            <span>&middot;</span>
                            <span className="font-semibold text-[#00384b] dark:text-white">TID {row.tid}</span>
                          </>
                        )}
                        {isMidTidMismatch(row.mid, row.tid).mismatch && (
                          <span className="px-1.5 py-0.5 rounded bg-orange-100 dark:bg-orange-500/22 text-orange-800 dark:text-orange-300 text-[9px] font-sans font-semibold leading-none">
                            MID ≠ TID
                          </span>
                        )}
                        {row.serialNumber && (
                          <>
                            <span>&middot;</span>
                            <span>{row.serialNumber}</span>
                          </>
                        )}
                      </div>
                      <h3 className="text-sm font-semibold text-[#00384b] dark:text-white mt-0.5 leading-snug">
                        {row.merchantName}
                      </h3>
                      <MerchantIdentityTag installType={row.installType} />
                    </div>
                    {canEdit && onToggleMerchantStatus ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (merchantStatusFilter) {
                            setPinnedRowIds((prev) =>
                              prev.includes(row.id) ? prev : [...prev, row.id]
                            );
                          }
                          onToggleMerchantStatus(row);
                        }}
                        title={`Click to cycle status → ${getNextMerchantStatus(row.merchantStatus)}`}
                        aria-label={`Change Merchant Status from ${normalizeMerchantStatus(row.merchantStatus)} to ${getNextMerchantStatus(row.merchantStatus)}`}
                        className="cursor-pointer rounded transition-all hover:ring-2 hover:ring-[#00A3C7]/45 dark:hover:ring-[#00A3C7]/45 active:scale-[0.97] shrink-0"
                      >
                        <StatusPill value={row.merchantStatus} showCycleIcon />
                      </button>
                    ) : (
                      <StatusPill value={row.merchantStatus} />
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                    <div className="min-w-0">
                      <span className="text-[11px] text-zinc-600 dark:text-[#9cbcd4] block">Install By</span>
                      <span className="font-medium text-zinc-800 dark:text-[#bdd5e7] truncate block">
                        {row.installBy || '—'}
                        {staffMeta?.staffId ? ` (${staffMeta.staffId})` : ''}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[11px] text-zinc-600 dark:text-[#9cbcd4] block">Zone Lead</span>
                      <span className="font-medium text-[#00384b] dark:text-white truncate block">
                        {row.zoneLead || '—'}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[11px] text-zinc-600 dark:text-[#9cbcd4] block">Install Date</span>
                      <span className="tabular-nums text-zinc-700 dark:text-[#bdd5e7] block">
                        {row.installDate || '—'}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[11px] text-zinc-600 dark:text-[#9cbcd4] block">POS / Location</span>
                      <span className="text-zinc-700 dark:text-[#bdd5e7] truncate block">
                        {[row.types, row.location].filter(Boolean).join(' · ') || '—'}
                      </span>
                      {canEdit && onChangeBatteryType ? (
                        <select
                          value={normalizeBatteryType(row.batteryType)}
                          onChange={(e) =>
                            onChangeBatteryType(
                              row,
                              e.target.value === 'Non-Battery' ? 'Non-Battery' : ''
                            )
                          }
                          aria-label={`Battery type for ${row.merchantName || row.types || 'terminal'}`}
                          className={`mt-1 h-5 rounded px-1.5 text-[10px] font-semibold cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[#00A3C7]/45 transition-colors ${
                            normalizeBatteryType(row.batteryType) === 'Non-Battery'
                              ? 'bg-amber-50 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-400/30'
                              : 'bg-slate-900/[0.04] dark:bg-white/[0.06] text-zinc-500 dark:text-[#9cbcd4] border border-transparent hover:border-slate-300/80 dark:hover:border-white/20'
                          }`}
                        >
                          <option value="">Standard</option>
                          <option value="Non-Battery">Non-Battery</option>
                        </select>
                      ) : (
                        normalizeBatteryType(row.batteryType) === 'Non-Battery' && (
                          <span className="mt-0.5 inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold leading-none whitespace-nowrap bg-amber-50 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300">
                            Non-Battery
                          </span>
                        )
                      )}
                    </div>
                    <div className="min-w-0">
                      <span className="text-[11px] text-zinc-600 dark:text-[#9cbcd4] block">Branch</span>
                      <span className="text-zinc-700 dark:text-[#bdd5e7] truncate block">
                        {row.branchCode || row.branchName
                          ? `${row.branchCode ? `${row.branchCode} ` : ''}${row.branchName}`
                          : '—'}
                      </span>
                    </div>
                    <div className="col-span-2 min-w-0">
                      <span className="text-[11px] text-zinc-600 dark:text-[#9cbcd4] block">Address</span>
                      <span className="text-zinc-700 dark:text-[#bdd5e7] whitespace-normal break-words leading-snug block">
                        {row.address || '—'}
                      </span>
                    </div>
                    <div className="col-span-2 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-zinc-600 dark:text-[#9cbcd4]">
                      <span>Stand: {row.posStand || '—'}</span>
                      <span>Dock: {row.chargingDock || '—'}</span>
                      <span>SIM: {row.simCard || '—'}</span>
                    </div>
                    {row.remark && (
                      <div className="col-span-2 min-w-0">
                        <span className="text-[11px] text-zinc-600 dark:text-[#9cbcd4] block">Remark</span>
                        <span className="text-zinc-600 dark:text-[#9cbcd4] whitespace-normal break-words leading-snug block">
                          {row.remark}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="pt-2 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-zinc-600 dark:text-[#9cbcd4]">Status: {row.status || 'LIVE'}</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={!canEdit}
                        onClick={() => openEditModal(row)}
                        className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] bg-zinc-100 dark:bg-white/[0.08] hover:bg-zinc-200 dark:hover:bg-white/[0.14] disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </button>
                      {isDeleting && canEdit ? (
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteRecord(row.id);
                            setConfirmDeleteId(null);
                          }}
                          className="min-h-[36px] px-3 py-1.5 rounded-full text-xs font-semibold bg-[#005D7B] text-white"
                        >
                          Confirm
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => {
                            if (!canEdit) return;
                            setConfirmDeleteId(row.id);
                          }}
                          className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-full text-zinc-600 dark:text-[#9cbcd4] text-[#00384b] dark:hover:text-[#f2f9fb] hover:bg-[#e0f3f8] dark:hover:bg-[#68C1D5]/18 disabled:opacity-40 disabled:cursor-not-allowed"
                          aria-label={`Delete ${row.merchantName}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {pageRows.length === 0 && (
              <div className="py-12 px-4 text-center text-sm text-[#385360] dark:text-[#9cbcd4]">
                No Installation Log records match your current filters.
              </div>
            )}
          </div>
        )}

        <div className={`${mobileView === 'table' ? 'block' : 'hidden md:block'} overflow-x-auto`}>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              {/* Tier 1: Easy-to-understand Column Group Bar */}
              <tr className="border-b border-[#cde3ea] dark:border-white/[0.1] text-[10px] font-semibold tracking-wide uppercase">
                <th
                  colSpan={8}
                  className="py-1.5 px-2.5 bg-[#f2f9fb] dark:bg-[#133250] text-[#00384b] dark:text-white"
                >
                  1. Terminal &amp; Merchant
                </th>
                {!hideGroup2 && (
                  <th
                    colSpan={4}
                    className="py-1.5 px-2.5 bg-[#f2f9fb] dark:bg-[#133250] text-[#00384b] dark:text-white border-l border-[#cde3ea] dark:border-white/15"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span>2. Accessories &amp; SIM</span>
                      <button
                        type="button"
                        onClick={() => setHideGroup2(true)}
                        title="Hide 2. Accessories & SIM columns"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold normal-case tracking-normal bg-[#00A3C7]/10 hover:bg-[#00A3C7]/18 text-[#00384b] dark:bg-white/15 dark:hover:bg-white/25 dark:text-white transition-colors"
                      >
                        <EyeOff className="h-3 w-3" />
                        Hide
                      </button>
                    </div>
                  </th>
                )}
                <th
                  colSpan={7}
                  className="py-1.5 px-2.5 bg-[#f2f9fb] dark:bg-[#133250] text-[#00384b] dark:text-white border-l border-[#cde3ea] dark:border-white/15"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span>3. Status, Install &amp; Branch</span>
                    {hideGroup2 && (
                      <button
                        type="button"
                        onClick={() => setHideGroup2(false)}
                        title="Unhide 2. Accessories & SIM columns"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold normal-case tracking-normal bg-[#00A3C7]/10 hover:bg-[#00A3C7]/18 text-[#00384b] dark:bg-white/15 dark:hover:bg-white/25 dark:text-white transition-colors"
                      >
                        <Eye className="h-3 w-3" />
                        Unhide 2. Accessories &amp; SIM
                      </button>
                    )}
                  </div>
                </th>
                <th className="sticky right-0 z-10 py-1.5 px-2.5 bg-[#f2f9fb] dark:bg-[#133250] text-[#00384b] dark:text-white text-right border-l border-[#cde3ea] dark:border-white/15 shadow-[-8px_0_16px_-10px_rgba(0,93,123,0.12)] dark:shadow-[-8px_0_16px_-10px_rgba(0,0,0,0.22)]">
                  Actions
                </th>
              </tr>

              {/* Tier 2: Column Names (Sortable) */}
              <tr className="bg-[#e0f3f8] dark:bg-[#004a63] border-b-2 border-[#00A3C7] dark:border-b dark:border-white/[0.1] text-[#00384b] dark:text-white font-semibold">
                {(
                  [
                    { key: 'no', label: 'No.', group: 1 },
                    { key: 'types', label: 'Types', group: 1 },
                    { key: 'serialNumber', label: 'Serial Number', group: 1 },
                    { key: 'tid', label: 'TID', group: 1, extraClass: 'w-[98px] max-w-[106px] 2xl:w-auto 2xl:max-w-none' },
                    { key: 'mid', label: 'MID', group: 1, extraClass: 'w-[126px] max-w-[140px] 2xl:w-auto 2xl:max-w-none' },
                    { key: 'merchantName', label: 'Merchant Outlet', group: 1 },
                    { key: 'location', label: 'Location', group: 1 },
                    { key: 'address', label: 'Address', group: 1, extraClass: 'min-w-[260px]' },
                    { key: 'posStand', label: 'POS Stand', group: 2 },
                    { key: 'posStandInstallDate', label: 'Install Date-PS', group: 2 },
                    { key: 'chargingDock', label: 'Charging Dock', group: 2 },
                    { key: 'simCard', label: 'SIM Card', group: 2 },
                    { key: 'merchantStatus', label: 'Merchant Status', group: 3, extraClass: 'w-[96px] max-w-[104px] text-center' },
                    { key: 'installDate', label: 'Install Date', group: 3 },
                    { key: 'installBy', label: 'Install By', group: 3 },
                    { key: 'zoneLead', label: 'Zone Lead', group: 3 },
                    { key: 'branchCode', label: 'Branch Code', group: 3, extraClass: 'w-[68px] max-w-[72px] text-center' },
                    { key: 'branchName', label: 'Branch Name', group: 3 },
                    { key: 'remark', label: 'Remark', group: 3, extraClass: 'min-w-[160px]' },
                  ] as Array<{ key: SortKey; label: string; group: 1 | 2 | 3; extraClass?: string }>
                )
                  .filter((col) => !(hideGroup2 && col.group === 2))
                  .map((col) => {
                  const isSorted = sortConfig.key === col.key;
                  const isCompactCode = col.key === 'branchCode';
                  const isCompactStatus = col.key === 'merchantStatus';
                  const isCompactWrap = isCompactCode || isCompactStatus;
                  const isCompactTid = col.key === 'tid' || col.key === 'mid';
                  return (
                    <th
                      key={col.key}
                      className={`py-2 ${
                        isCompactWrap
                          ? 'px-1.5 whitespace-normal leading-tight'
                          : isCompactTid
                            ? 'px-1.5 whitespace-nowrap'
                            : 'px-2.5 whitespace-nowrap'
                      } ${col.extraClass ?? ''}`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleSort(col.key)}
                        className={`group inline-flex items-center gap-1 hover:text-black dark:hover:text-white transition-colors font-semibold ${
                          isCompactWrap ? 'justify-center text-center' : 'text-left'
                        }`}
                        title={`Sort by ${col.label}`}
                      >
                        <span
                          className={
                            isCompactCode
                              ? 'max-w-[46px] inline-block'
                              : isCompactStatus
                                ? 'max-w-[58px] inline-block'
                                : ''
                          }
                        >
                          {col.label}
                        </span>
                        {isSorted ? (
                          sortConfig.direction === 'asc' ? (
                            <ArrowUp className="h-3 w-3 text-[#00384b] dark:text-white shrink-0" />
                          ) : (
                            <ArrowDown className="h-3 w-3 text-[#00384b] dark:text-white shrink-0" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 text-[#00384b]/60 dark:text-white/65 text-[#00384b] dark:group-hover:text-white shrink-0" />
                        )}
                      </button>
                      {col.key === 'types' &&
                        (hardwareFilter === 'non_battery' ||
                          columnFilters.types === '__non_battery__') && (
                          <div className="mt-0.5 flex justify-start">
                            <span className="px-1 py-0.5 rounded bg-amber-600 text-white text-[9px] leading-none font-semibold whitespace-nowrap">
                              Non-Battery
                            </span>
                          </div>
                        )}
                      {col.key === 'merchantName' && installTypeFilter && (
                        <div className="mt-0.5 flex justify-start">
                          <span
                            className={`px-1 py-0.5 rounded text-white text-[9px] leading-none font-semibold whitespace-nowrap ${
                              installTypeFilter === 'New Install'
                                ? 'bg-emerald-600'
                                : installTypeFilter === 'Replace'
                                  ? 'bg-orange-600'
                                  : 'bg-amber-600'
                            }`}
                          >
                            {installTypeFilter === '__none__' ? 'Unset' : installTypeFilter}
                          </span>
                        </div>
                      )}
                      {col.key === 'merchantStatus' && merchantStatusFilter && (
                        <div className="mt-0.5 flex justify-center">
                          <span
                            className={`px-1 py-0.5 rounded text-white text-[9px] leading-none font-semibold ${
                              merchantStatusFilter.toUpperCase() === 'NEW'
                                ? 'bg-emerald-600'
                                : merchantStatusFilter.toUpperCase() === 'REPLACE'
                                  ? 'bg-orange-600'
                                  : merchantStatusFilter.toUpperCase() === 'HOLD'
                                    ? 'bg-red-600'
                                    : 'bg-[#005D7B]'
                            }`}
                          >
                            {merchantStatusFilter}
                          </span>
                        </div>
                      )}
                    </th>
                  );
                })}
                <th className="sticky right-0 z-10 py-2 px-2.5 bg-[#e0f3f8] dark:bg-[#004a63] text-[#00384b] dark:text-white whitespace-nowrap text-right shadow-[-8px_0_16px_-10px_rgba(0,93,123,0.14)] dark:shadow-[-8px_0_16px_-10px_rgba(0,0,0,0.2)]">
                  Edit
                </th>
              </tr>

              {/* Tier 3: In-Table Column Filter Row */}
              {showTableFilters && (
                <tr className="bg-white/55 dark:bg-[#133250]/50 border-b border-slate-900/[0.06] dark:border-white/[0.07]">
                  <th className="py-1 px-1.5 font-normal">
                    <input
                      type="text"
                      value={columnFilters.no}
                      onChange={(e) => updateColumnFilter('no', e.target.value)}
                      placeholder="#"
                      aria-label="Filter No."
                      className={`w-10 h-6.5 px-1.5 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#00A3C7]/40 dark:focus-visible:ring-[#00A3C7]/45 ${
                        columnFilters.no
                          ? 'bg-[#e0f3f8]/90 dark:bg-[#133250]/92 text-[#00384b] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    />
                  </th>
                  <th className="py-1 px-1.5 font-normal">
                    <select
                      value={columnFilters.types}
                      onChange={(e) => updateColumnFilter('types', e.target.value)}
                      aria-label="Filter Types column"
                      className={`w-full min-w-[95px] h-6.5 px-1 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#00A3C7]/40 dark:focus-visible:ring-[#00A3C7]/45 ${
                        columnFilters.types
                          ? 'bg-[#e0f3f8]/90 dark:bg-[#133250]/92 text-[#00384b] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    >
                      <option value="">All Types</option>
                      <option value="__non_battery__">Non-Battery</option>
                      {tableColumnOptions.types.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </th>
                  <th className="py-1 px-1.5 font-normal">
                    <input
                      type="text"
                      value={columnFilters.serialNumber}
                      onChange={(e) => updateColumnFilter('serialNumber', e.target.value)}
                      placeholder="S/N..."
                      aria-label="Filter Serial Number column"
                      className={`w-full min-w-[85px] h-6.5 px-1.5 rounded-md text-[11px] font-mono focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#00A3C7]/40 dark:focus-visible:ring-[#00A3C7]/45 ${
                        columnFilters.serialNumber
                          ? 'bg-[#e0f3f8]/90 dark:bg-[#133250]/92 text-[#00384b] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    />
                  </th>
                  <th className="py-1 px-1 font-normal w-[98px] max-w-[106px] 2xl:w-auto 2xl:max-w-none">
                    <input
                      type="text"
                      value={columnFilters.tid}
                      onChange={(e) => updateColumnFilter('tid', e.target.value)}
                      placeholder="TID"
                      aria-label="Filter TID column"
                      className={`w-full max-w-[70px] 2xl:max-w-[110px] min-w-0 h-6.5 px-1 rounded-md text-[11px] font-mono focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#00A3C7]/40 dark:focus-visible:ring-[#00A3C7]/45 ${
                        columnFilters.tid
                          ? 'bg-[#e0f3f8]/90 dark:bg-[#133250]/92 text-[#00384b] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    />
                  </th>
                  <th className="py-1 px-1 font-normal w-[126px] max-w-[140px] 2xl:w-auto 2xl:max-w-none">
                    <input
                      type="text"
                      value={columnFilters.mid}
                      onChange={(e) => updateColumnFilter('mid', e.target.value)}
                      placeholder="MID"
                      aria-label="Filter MID column"
                      className={`w-full max-w-[116px] 2xl:max-w-[160px] min-w-0 h-6.5 px-1 rounded-md text-[11px] font-mono focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#00A3C7]/40 dark:focus-visible:ring-[#00A3C7]/45 ${
                        columnFilters.mid
                          ? 'bg-[#e0f3f8]/90 dark:bg-[#133250]/92 text-[#00384b] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    />
                  </th>
                  <th className="py-1 px-1.5 font-normal">
                    <div className="flex flex-col gap-1 min-w-[125px]">
                      <input
                        type="text"
                        value={columnFilters.merchantName}
                        onChange={(e) => updateColumnFilter('merchantName', e.target.value)}
                        placeholder="Merchant..."
                        aria-label="Filter Merchant Outlet column"
                        className={`w-full h-6.5 px-1.5 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#00A3C7]/40 dark:focus-visible:ring-[#00A3C7]/45 ${
                          columnFilters.merchantName
                            ? 'bg-[#e0f3f8]/90 dark:bg-[#133250]/92 text-[#00384b] dark:text-[#e6f1fa] font-medium'
                            : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                        }`}
                      />
                      <select
                        value={installTypeFilter}
                        onChange={(e) => {
                          setInstallTypeFilter(e.target.value);
                          setPage(1);
                        }}
                        aria-label="Filter Install Type"
                        className={`w-full h-5.5 px-1 rounded-md text-[10px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#00A3C7]/45 ${
                          installTypeFilter
                            ? 'bg-[#e0f3f8]/90 dark:bg-[#133250]/92 text-[#00384b] dark:text-white font-medium'
                            : 'bg-slate-900/[0.04] dark:bg-white/[0.05] text-zinc-600 dark:text-[#9cbcd4]'
                        }`}
                      >
                        <option value="">All Install Types</option>
                        <option value="New Install">New Install</option>
                        <option value="Replace">Replace</option>
                        <option value="__none__">Unset</option>
                      </select>
                    </div>
                  </th>
                  <th className="py-1 px-1.5 font-normal">
                    <select
                      value={columnFilters.location}
                      onChange={(e) => updateColumnFilter('location', e.target.value)}
                      aria-label="Filter Location column"
                      className={`w-full min-w-[85px] h-6.5 px-1 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#00A3C7]/40 dark:focus-visible:ring-[#00A3C7]/45 ${
                        columnFilters.location
                          ? 'bg-[#e0f3f8]/90 dark:bg-[#133250]/92 text-[#00384b] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    >
                      <option value="">All</option>
                      {tableColumnOptions.locations.map((loc) => (
                        <option key={loc} value={loc}>
                          {loc}
                        </option>
                      ))}
                    </select>
                  </th>
                  <th className="py-1 px-1.5 font-normal">
                    <input
                      type="text"
                      value={columnFilters.address}
                      onChange={(e) => updateColumnFilter('address', e.target.value)}
                      placeholder="Address..."
                      aria-label="Filter Address column"
                      className={`w-full min-w-[240px] h-6.5 px-1.5 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#00A3C7]/40 dark:focus-visible:ring-[#00A3C7]/45 ${
                        columnFilters.address
                          ? 'bg-[#e0f3f8]/90 dark:bg-[#133250]/92 text-[#00384b] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    />
                  </th>
                  {!hideGroup2 && (
                    <>
                      <th className="py-1 px-1.5 font-normal">
                        <select
                          value={columnFilters.posStand}
                          onChange={(e) => updateColumnFilter('posStand', e.target.value)}
                          aria-label="Filter POS Stand column"
                          className={`w-full min-w-[66px] h-6.5 px-1 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#00A3C7]/40 dark:focus-visible:ring-[#00A3C7]/45 ${
                            columnFilters.posStand
                              ? 'bg-[#e0f3f8]/90 dark:bg-[#133250]/92 text-[#00384b] dark:text-[#e6f1fa] font-medium'
                              : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                          }`}
                        >
                          <option value="">All</option>
                          {tableColumnOptions.posStands.map((v) => (
                            <option key={v} value={v}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </th>
                      <th className="py-1 px-1.5 font-normal">
                        <input
                          type="text"
                          value={columnFilters.posStandInstallDate}
                          onChange={(e) => updateColumnFilter('posStandInstallDate', e.target.value)}
                          placeholder="YYYY-MM"
                          aria-label="Filter Install Date-PS column"
                          className={`w-full min-w-[82px] h-6.5 px-1.5 rounded-md text-[11px] tabular-nums focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#00A3C7]/40 dark:focus-visible:ring-[#00A3C7]/45 ${
                            columnFilters.posStandInstallDate
                              ? 'bg-[#e0f3f8]/90 dark:bg-[#133250]/92 text-[#00384b] dark:text-[#e6f1fa] font-medium'
                              : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                          }`}
                        />
                      </th>
                      <th className="py-1 px-1.5 font-normal">
                        <select
                          value={columnFilters.chargingDock}
                          onChange={(e) => updateColumnFilter('chargingDock', e.target.value)}
                          aria-label="Filter Charging Dock column"
                          className={`w-full min-w-[66px] h-6.5 px-1 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#00A3C7]/40 dark:focus-visible:ring-[#00A3C7]/45 ${
                            columnFilters.chargingDock
                              ? 'bg-[#e0f3f8]/90 dark:bg-[#133250]/92 text-[#00384b] dark:text-[#e6f1fa] font-medium'
                              : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                          }`}
                        >
                          <option value="">All</option>
                          {tableColumnOptions.chargingDocks.map((v) => (
                            <option key={v} value={v}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </th>
                      <th className="py-1 px-1.5 font-normal">
                        <select
                          value={columnFilters.simCard}
                          onChange={(e) => updateColumnFilter('simCard', e.target.value)}
                          aria-label="Filter Sim CARD column"
                          className={`w-full min-w-[74px] h-6.5 px-1 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#00A3C7]/40 dark:focus-visible:ring-[#00A3C7]/45 ${
                            columnFilters.simCard
                              ? 'bg-[#e0f3f8]/90 dark:bg-[#133250]/92 text-[#00384b] dark:text-[#e6f1fa] font-medium'
                              : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                          }`}
                        >
                          <option value="">All</option>
                          {tableColumnOptions.simCards.map((v) => (
                            <option key={v} value={v}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </th>
                    </>
                  )}
                  <th className="py-1 px-1 font-normal w-[96px] max-w-[104px] text-center">
                    <select
                      value={merchantStatusFilter}
                      onChange={(e) => {
                        setMerchantStatusFilter(e.target.value);
                        setPage(1);
                      }}
                      aria-label="Filter MERCHANT STATUS column"
                      className={`w-full max-w-[74px] min-w-0 h-6.5 px-1 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#00A3C7]/40 dark:focus-visible:ring-[#00A3C7]/45 ${
                        merchantStatusFilter.toUpperCase() === 'NEW'
                          ? 'bg-emerald-100/90 dark:bg-emerald-500/25 text-emerald-800 dark:text-emerald-200 font-semibold'
                          : merchantStatusFilter.toUpperCase() === 'REPLACE'
                            ? 'bg-orange-100/90 dark:bg-orange-500/25 text-orange-800 dark:text-orange-200 font-semibold'
                            : merchantStatusFilter.toUpperCase() === 'HOLD'
                              ? 'bg-red-100/90 dark:bg-red-500/25 text-red-800 dark:text-red-200 font-semibold'
                              : merchantStatusFilter
                                ? 'bg-[#e0f3f8]/90 dark:bg-[#133250]/92 text-[#00384b] dark:text-[#e6f1fa] font-medium'
                                : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    >
                      <option value="">All</option>
                      {merchantStatusOptions.map((ms) => (
                        <option key={ms} value={ms}>
                          {ms}
                        </option>
                      ))}
                    </select>
                  </th>
                  <th className="py-1 px-1.5 font-normal">
                    <input
                      type="text"
                      value={columnFilters.installDate}
                      onChange={(e) => updateColumnFilter('installDate', e.target.value)}
                      placeholder="YYYY-MM"
                      aria-label="Filter Install date column"
                      className={`w-full min-w-[80px] h-6.5 px-1.5 rounded-md text-[11px] tabular-nums focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#00A3C7]/40 dark:focus-visible:ring-[#00A3C7]/45 ${
                        columnFilters.installDate
                          ? 'bg-[#e0f3f8]/90 dark:bg-[#133250]/92 text-[#00384b] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    />
                  </th>
                  <th className="py-1 px-1.5 font-normal">
                    <select
                      value={installerFilter}
                      onChange={(e) => {
                        setInstallerFilter(e.target.value);
                        setPage(1);
                      }}
                      aria-label="Filter Install by column"
                      className={`w-full min-w-[95px] h-6.5 px-1 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#00A3C7]/40 dark:focus-visible:ring-[#00A3C7]/45 ${
                        installerFilter
                          ? 'bg-[#e0f3f8]/90 dark:bg-[#133250]/92 text-[#00384b] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    >
                      <option value="">All</option>
                      {installerSummaryChips.map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </th>
                  <th className="py-1 px-1.5 font-normal">
                    <select
                      value={zoneLeadFilter}
                      onChange={(e) => {
                        setZoneLeadFilter(e.target.value);
                        setPage(1);
                      }}
                      aria-label="Filter Zone Lead column"
                      className={`w-full min-w-[100px] h-6.5 px-1 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#00A3C7]/40 dark:focus-visible:ring-[#00A3C7]/45 ${
                        zoneLeadFilter
                          ? 'bg-[#e0f3f8]/90 dark:bg-[#133250]/92 text-[#00384b] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    >
                      <option value="">All Leads</option>
                      {zoneLeadOptions.map((lead) => (
                        <option key={lead} value={lead}>
                          {lead}
                        </option>
                      ))}
                    </select>
                  </th>
                  <th className="py-1 px-1 font-normal w-[68px] max-w-[72px] text-center">
                    <input
                      type="text"
                      value={columnFilters.branchCode}
                      onChange={(e) => updateColumnFilter('branchCode', e.target.value)}
                      placeholder="Code"
                      aria-label="Filter Branch Code column"
                      className={`w-full max-w-[58px] min-w-0 h-6.5 px-1 rounded-md text-[11px] font-mono text-center focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#00A3C7]/40 dark:focus-visible:ring-[#00A3C7]/45 ${
                        columnFilters.branchCode
                          ? 'bg-[#e0f3f8]/90 dark:bg-[#133250]/92 text-[#00384b] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    />
                  </th>
                  <th className="py-1 px-1.5 font-normal">
                    <select
                      value={columnFilters.branchName}
                      onChange={(e) => updateColumnFilter('branchName', e.target.value)}
                      aria-label="Filter Branch Name column"
                      className={`w-full min-w-[100px] h-6.5 px-1 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#00A3C7]/40 dark:focus-visible:ring-[#00A3C7]/45 ${
                        columnFilters.branchName
                          ? 'bg-[#e0f3f8]/90 dark:bg-[#133250]/92 text-[#00384b] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    >
                      <option value="">All Branches</option>
                      {tableColumnOptions.branchNames.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </th>
                  <th className="py-1 px-1.5 font-normal">
                    <input
                      type="text"
                      value={columnFilters.remark}
                      onChange={(e) => updateColumnFilter('remark', e.target.value)}
                      placeholder="Remark..."
                      aria-label="Filter Remark column"
                      className={`w-full min-w-[130px] h-6.5 px-1.5 rounded-md text-[11px] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-1 focus-visible:ring-[#00A3C7]/40 dark:focus-visible:ring-[#00A3C7]/45 ${
                        columnFilters.remark
                          ? 'bg-[#e0f3f8]/90 dark:bg-[#133250]/92 text-[#00384b] dark:text-[#e6f1fa] font-medium'
                          : 'bg-slate-900/[0.05] dark:bg-white/[0.065] text-zinc-700 dark:text-[#bdd5e7]'
                      }`}
                    />
                  </th>
                  <th className="sticky right-0 z-10 py-1 px-1.5 bg-slate-50 dark:bg-[#133250] font-normal text-right shadow-[-8px_0_16px_-10px_rgba(15,23,42,0.12)]">
                    {activeTableFilterCount > 0 && (
                      <button
                        type="button"
                        onClick={clearTableFilters}
                        title="Clear all table column filters"
                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[11px] font-medium text-[#00384b] dark:text-white hover:bg-[#e0f3f8]/80 dark:hover:bg-[#133250]/24 whitespace-nowrap"
                      >
                        <X className="h-3 w-3" />
                        Clear
                      </button>
                    )}
                  </th>
                </tr>
              )}
            </thead>
            <tbody className="divide-y divide-slate-900/[0.05] dark:divide-white/[0.06]">
              {pageRows.map((row, idx) => {
                const rowNumber = (safePage - 1) * PAGE_SIZE + idx + 1;
                const staffMeta = staffLookup.get((row.installBy || '').trim().toLowerCase());
                const isDeleting = confirmDeleteId === row.id;
                const dupReasons = duplicateAnalysis.duplicateReasons.get(row.id) ?? [];
                const isDuplicate = dupReasons.length > 0;
                const isStatusUpdatedInPlace =
                  Boolean(merchantStatusFilter) &&
                  pinnedRowIds.includes(row.id) &&
                  normalizeMerchantStatus(row.merchantStatus).toUpperCase() !==
                    merchantStatusFilter.toUpperCase();

                return (
                  <tr
                    key={row.id}
                    className={`group transition-colors ${
                      isStatusUpdatedInPlace
                        ? 'bg-[#f2f9fb]/55 dark:bg-[#68C1D5]/[0.10] hover:bg-[#f2f9fb]/80 dark:hover:bg-[#68C1D5]/[0.14]'
                        : isDuplicate
                          ? 'bg-[#e0f3f8]/60 hover:bg-[#e0f3f8]/85'
                          : 'hover:bg-white/60 dark:hover:bg-white/[0.08]'
                    }`}
                  >
                    <td className="py-2 px-2.5 text-zinc-600 dark:text-[#9cbcd4] tabular-nums whitespace-nowrap">
                      {row.no || rowNumber}
                    </td>
                    <td className="py-2 px-2.5 whitespace-nowrap">
                      <div className="flex flex-col gap-0.5 min-w-0 items-start">
                        <span className="text-zinc-800 dark:text-[#bdd5e7] font-medium">
                          {row.types || '—'}
                        </span>
                        {canEdit && onChangeBatteryType ? (
                          <select
                            value={normalizeBatteryType(row.batteryType)}
                            onChange={(e) =>
                              onChangeBatteryType(
                                row,
                                e.target.value === 'Non-Battery' ? 'Non-Battery' : ''
                              )
                            }
                            aria-label={`Select battery type for ${row.merchantName || row.types || 'terminal'}`}
                            title="Select Standard or Non-Battery"
                            className={`h-[1.25rem] rounded px-1.5 py-0 text-[10px] font-semibold leading-none cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[#00A3C7]/45 transition-colors ${
                              normalizeBatteryType(row.batteryType) === 'Non-Battery'
                                ? 'bg-amber-50 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-400/30 hover:bg-amber-100/80 dark:hover:bg-amber-500/30'
                                : 'bg-slate-900/[0.04] dark:bg-white/[0.06] text-zinc-500 dark:text-[#9cbcd4] border border-transparent hover:bg-slate-900/[0.08] dark:hover:bg-white/[0.11] hover:text-zinc-700 dark:hover:text-[#e6f1fa]'
                            }`}
                          >
                            <option value="">Standard</option>
                            <option value="Non-Battery">Non-Battery</option>
                          </select>
                        ) : (
                          normalizeBatteryType(row.batteryType) === 'Non-Battery' && (
                            <div className="leading-none">
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold leading-none whitespace-nowrap bg-amber-50 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300">
                                Non-Battery
                              </span>
                            </div>
                          )
                        )}
                      </div>
                    </td>
                    <td className="py-2 px-2.5 font-mono text-zinc-700 dark:text-[#bdd5e7] whitespace-nowrap">
                      <span>{row.serialNumber || '—'}</span>
                      {dupReasons.includes('Duplicate Serial Number') && (
                        <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[#e0f3f8] dark:bg-[#68C1D5]/22 text-[#00384b] dark:text-white text-[10px] font-sans font-semibold">
                          Dup S/N
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-1.5 font-mono text-zinc-800 dark:text-[#bdd5e7] whitespace-nowrap w-[98px] max-w-[106px] 2xl:w-auto 2xl:max-w-none">
                      <div className="inline-flex items-center gap-1 max-w-full">
                        <span className="truncate">{row.tid || '—'}</span>
                        {renderCopyButton(`${row.id}:tid`, row.tid, 'TID')}
                      </div>
                      {dupReasons.includes('Duplicate TID') && (
                        <span className="mt-0.5 block w-fit px-1 py-0.5 rounded bg-red-100 dark:bg-red-500/22 text-red-700 dark:text-red-300 text-[9px] leading-none font-sans font-semibold">
                          Dup TID
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-1.5 font-mono text-zinc-600 dark:text-[#9cbcd4] whitespace-nowrap w-[126px] max-w-[140px] 2xl:w-auto 2xl:max-w-none">
                      <div className="inline-flex items-center gap-0.5 max-w-full">
                        <span className="truncate">{row.mid || '—'}</span>
                        {renderCopyButton(`${row.id}:mid`, row.mid, 'MID')}
                      </div>
                      {isMidTidMismatch(row.mid, row.tid).mismatch && (
                        <span
                          title={`Last 8 digits of MID (${isMidTidMismatch(row.mid, row.tid).midLast8}) do not match TID (${row.tid})`}
                          className="mt-0.5 block w-fit px-1 py-0.5 rounded bg-orange-100 dark:bg-orange-500/22 text-orange-800 dark:text-orange-300 text-[9px] leading-none font-sans font-semibold"
                        >
                          MID ≠ TID
                        </span>
                      )}
                    </td>
                    <td
                      className="py-2 px-2.5 font-semibold text-[#00384b] dark:text-white whitespace-nowrap min-w-[165px] max-w-[220px] 2xl:max-w-[300px]"
                      title={row.merchantName}
                    >
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <div className="flex items-center justify-between gap-1 min-w-0">
                          <span className="truncate">{row.merchantName || '—'}</span>
                          {renderCopyButton(
                            `${row.id}:merchant`,
                            row.merchantName,
                            'Merchant Outlet'
                          )}
                        </div>
                        {(() => {
                          const normalizedType = normalizeInstallType(row.installType);
                          if (!normalizedType) return null;
                          const isReplace = normalizedType === 'Replace';
                          return (
                            <div className="leading-none">
                              <span
                                className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold leading-none whitespace-nowrap ${
                                  isReplace
                                    ? 'bg-orange-50 dark:bg-orange-500/20 text-orange-700 dark:text-orange-300'
                                    : 'bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                                }`}
                              >
                                {normalizedType}
                              </span>
                            </div>
                          );
                        })()}
                      </div>
                    </td>
                    <td className="py-2 px-2.5 text-zinc-700 dark:text-[#bdd5e7] whitespace-nowrap">
                      {row.location || '—'}
                    </td>
                    <td
                      className="py-2 px-2.5 text-zinc-600 dark:text-[#9cbcd4] min-w-[260px] max-w-[380px] whitespace-normal break-words leading-snug"
                    >
                      {row.address || '—'}
                    </td>
                    {!hideGroup2 && (
                      <>
                        <td className="py-2 px-2.5 whitespace-nowrap">
                          <HardwarePill value={row.posStand} />
                        </td>
                        <td className="py-2 px-2.5 text-zinc-600 dark:text-[#9cbcd4] tabular-nums whitespace-nowrap">
                          {row.posStandInstallDate || '—'}
                        </td>
                        <td className="py-2 px-2.5 whitespace-nowrap">
                          <HardwarePill value={row.chargingDock} />
                        </td>
                        <td className="py-2 px-2.5 whitespace-nowrap">
                          {row.simCard ? (
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium whitespace-nowrap ${
                                hasSimCard(row.simCard)
                                  ? 'bg-[#e0f3f8]/80 dark:bg-[#133250]/82 text-[#00384b] dark:text-[#bdd5e7]'
                                  : 'bg-slate-900/[0.06] dark:bg-white/[0.08] text-zinc-600 dark:text-[#9cbcd4]'
                              }`}
                            >
                              {row.simCard}
                            </span>
                          ) : (
                            <span className="text-zinc-600 dark:text-[#9cbcd4]">—</span>
                          )}
                        </td>
                      </>
                    )}
                    <td className="py-2 px-1.5 whitespace-nowrap text-center w-[96px] max-w-[104px]">
                      {canEdit && onToggleMerchantStatus ? (
                        <button
                          type="button"
                          onClick={() => {
                            if (merchantStatusFilter) {
                              setPinnedRowIds((prev) =>
                                prev.includes(row.id) ? prev : [...prev, row.id]
                              );
                            }
                            onToggleMerchantStatus(row);
                          }}
                          title={`Click to cycle status → ${getNextMerchantStatus(row.merchantStatus)}`}
                          aria-label={`Change Merchant Status from ${normalizeMerchantStatus(row.merchantStatus)} to ${getNextMerchantStatus(row.merchantStatus)}`}
                          className="cursor-pointer rounded transition-all hover:ring-2 hover:ring-[#00A3C7]/45 dark:hover:ring-[#00A3C7]/45 active:scale-[0.97]"
                        >
                          <StatusPill value={row.merchantStatus} showCycleIcon />
                        </button>
                      ) : (
                        <StatusPill value={row.merchantStatus} />
                      )}
                    </td>
                    <td className="py-2 px-2.5 text-zinc-700 dark:text-[#bdd5e7] tabular-nums whitespace-nowrap">
                      {row.installDate || '—'}
                    </td>
                    <td className="py-2 px-2.5 whitespace-nowrap">
                      <div className="font-medium text-[#00384b] dark:text-white">{row.installBy || '—'}</div>
                      {staffMeta?.staffId && (
                        <div className="text-[10px] font-mono text-zinc-600 dark:text-[#9cbcd4]">
                          ID: {staffMeta.staffId}
                        </div>
                      )}
                    </td>
                    <td className="py-2 px-2.5 whitespace-nowrap">
                      {row.zoneLead ? (
                        <span className="font-medium text-[#00384b] dark:text-white">{row.zoneLead}</span>
                      ) : (
                        <span className="text-zinc-600 dark:text-[#9cbcd4]">—</span>
                      )}
                    </td>
                    <td className="py-2 px-1.5 font-mono text-zinc-700 dark:text-[#bdd5e7] whitespace-nowrap text-center w-[68px] max-w-[72px]">
                      {row.branchCode || '—'}
                    </td>
                    <td
                      className="py-2 px-2.5 text-zinc-700 dark:text-[#bdd5e7] whitespace-nowrap max-w-[140px] truncate"
                      title={row.branchName}
                    >
                      {row.branchName || '—'}
                    </td>
                    <td
                      className="py-2 px-2.5 text-zinc-600 dark:text-[#9cbcd4] min-w-[160px] max-w-[240px] truncate"
                      title={row.remark}
                    >
                      {row.remark || '—'}
                    </td>
                    <td
                      className={`sticky right-0 z-10 py-2 px-2.5 text-right whitespace-nowrap shadow-[-8px_0_16px_-10px_rgba(15,23,42,0.12)] transition-colors ${
                        isDuplicate
                          ? 'bg-[#e0f3f8] dark:bg-[#004a63] group-hover:bg-[#e0f3f8]/90 dark:group-hover:bg-[#133250]'
                          : 'bg-white dark:bg-[#133250] group-hover:bg-[#f2f9fb] dark:group-hover:bg-[#133250]'
                      }`}
                    >
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => openEditModal(row)}
                          title={
                            canEdit
                              ? 'Edit installation record'
                              : 'View-only account — cannot edit records'
                          }
                          aria-label={`Edit ${row.merchantName}`}
                          className="p-1.5 rounded-full text-zinc-600 dark:text-[#9cbcd4] text-[#00384b] dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-white/[0.09] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent transition-colors"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {isDeleting && canEdit ? (
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteRecord(row.id);
                              setConfirmDeleteId(null);
                            }}
                            className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#005D7B] text-white hover:bg-[#004a63]"
                          >
                            Confirm
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={!canEdit}
                            onClick={() => {
                              if (!canEdit) return;
                              setConfirmDeleteId(row.id);
                            }}
                            title={
                              canEdit
                                ? 'Delete record'
                                : 'View-only account — cannot edit records'
                            }
                            aria-label={`Delete ${row.merchantName}`}
                            className="p-1.5 rounded-full text-zinc-600 dark:text-[#9cbcd4] text-[#00384b] dark:hover:text-[#f2f9fb] hover:bg-[#e0f3f8] dark:hover:bg-[#68C1D5]/18 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent transition-colors"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {pageRows.length === 0 && (
                <tr>
                  <td colSpan={hideGroup2 ? 16 : 20} className="py-12 text-center text-sm text-[#385360] dark:text-[#9cbcd4]">
                    No Installation Log records match your current filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="px-5 py-3 bg-white/45 dark:bg-white/[0.05] flex items-center justify-between text-xs text-zinc-600 dark:text-[#9cbcd4]">
            <span className="tabular-nums">
              Page {safePage} of {totalPages}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/85 dark:bg-[#133250]/82 hover:bg-white dark:hover:bg-[#133250] shadow-xs disabled:opacity-40 disabled:pointer-events-none"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Prev
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/85 dark:bg-[#133250]/82 hover:bg-white dark:hover:bg-[#133250] shadow-xs disabled:opacity-40 disabled:pointer-events-none"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Add / Edit Modal (Bottom Sheet on Mobile, Dialog on Desktop) */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/45 dark:bg-slate-950/65 backdrop-blur-md">
          <div className="glass-surface-strong rounded-t-[24px] sm:rounded-[24px] w-full max-w-3xl max-h-[92dvh] sm:max-h-[90vh] flex flex-col overflow-hidden">
            <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
              <span className="w-10 h-1 rounded-full bg-zinc-300" aria-hidden="true" />
            </div>
            <div className="px-4 sm:px-6 py-3 sm:py-4 bg-white/45 dark:bg-white/[0.05] flex items-center justify-between gap-3 shrink-0">
              <div>
                <h2 className="text-base font-semibold text-[#00384b] dark:text-white">
                  {editingRecord ? 'Edit Installation Record' : 'Add Installation Record'}
                </h2>
                <p className="text-xs text-[#385360] dark:text-[#9cbcd4]">
                  Complete terminal identity, POS Stand, Charging Dock, Sim CARD, MERCHANT STATUS
                  (NEW / REPLACE / HOLD), and branch details.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-full text-zinc-600 dark:text-[#9cbcd4] text-[#00384b] dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-white/[0.09] shrink-0"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={handleSubmit}
              className="p-4 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] overflow-y-auto space-y-5 text-xs"
            >
              {(modalDuplicateConflicts.tidMatch ||
                modalDuplicateConflicts.snMatch ||
                modalDuplicateConflicts.midMatch ||
                modalDuplicateConflicts.midTidMismatch.mismatch) && (
                <div className="space-y-2">
                  {(modalDuplicateConflicts.tidMatch || modalDuplicateConflicts.snMatch) && (
                    <div className="flex items-start gap-2.5 rounded-xl bg-[#e0f3f8]/90 dark:bg-[#68C1D5]/18 px-3.5 py-2.5 text-xs text-[#00384b] dark:text-white shadow-xs">
                      <AlertCircle className="h-4 w-4 text-[#00384b] dark:text-white shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        {modalDuplicateConflicts.tidMatch && (
                          <p>
                            <strong>Duplicate TID:</strong>{' '}
                            <span className="font-mono">{form.tid}</span> is already assigned to{' '}
                            <strong>{modalDuplicateConflicts.tidMatch.merchantName}</strong>.
                          </p>
                        )}
                        {modalDuplicateConflicts.snMatch && (
                          <p>
                            <strong>Duplicate Serial Number:</strong>{' '}
                            <span className="font-mono">{form.serialNumber}</span> is already assigned
                            to <strong>{modalDuplicateConflicts.snMatch.merchantName}</strong>.
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                  {(modalDuplicateConflicts.midMatch ||
                    modalDuplicateConflicts.midTidMismatch.mismatch) && (
                    <div className="flex items-start gap-2.5 rounded-xl bg-[#e0f3f8]/90 dark:bg-[#68C1D5]/18 px-3.5 py-2.5 text-xs text-[#00384b] dark:text-[#bdd5e7] shadow-xs">
                      <AlertCircle className="h-4 w-4 text-[#00384b] dark:text-[#bdd5e7] shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        {modalDuplicateConflicts.midMatch && (
                          <p>
                            <strong>Duplicate MID Warning:</strong>{' '}
                            <span className="font-mono">{form.mid}</span> is also used by{' '}
                            <strong>{modalDuplicateConflicts.midMatch.merchantName}</strong> (will be
                            logged in Duplicate Alerts).
                          </p>
                        )}
                        {modalDuplicateConflicts.midTidMismatch.mismatch && (
                          <p>
                            <strong>TID / MID Mismatch Warning:</strong> Last 8 digits of MID (
                            <span className="font-mono">
                              {modalDuplicateConflicts.midTidMismatch.midLast8}
                            </span>
                            ) do not match TID (
                            <span className="font-mono">
                              {modalDuplicateConflicts.midTidMismatch.tidDigits}
                            </span>
                            ).
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {!editingRecord && liveTerminals.length > 0 && (
                <div className="p-3.5 rounded-2xl bg-slate-900/[0.035]">
                  <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1.5">
                    Quick-fill from Live Terminal (optional)
                  </label>
                  <select
                    value={selectedLiveId}
                    onChange={(e) => handleQuickFillFromLive(e.target.value)}
                    className="w-full rounded-xl px-3 py-2 bg-white/90 dark:bg-[#133250]/90 shadow-xs text-[#00384b] dark:text-white focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#00A3C7]/45"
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

              {/* Section 1 */}
              <div>
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-600 dark:text-[#9cbcd4] mb-2.5">
                  1. Terminal &amp; Merchant Identity
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">TYPES</label>
                    <input
                      type="text"
                      list="inst-pos-types"
                      value={form.types}
                      onChange={(e) => setForm((p) => ({ ...p, types: e.target.value }))}
                      placeholder="e.g. Wizar POS Q2 Pro"
                      className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] text-[#00384b] dark:text-white focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#00A3C7]/45"
                    />
                    <datalist id="inst-pos-types">
                      {masterLists.posType.map((pt) => (
                        <option key={pt} value={pt} />
                      ))}
                    </datalist>
                    <label className="mt-1.5 inline-flex items-center gap-2 cursor-pointer select-none text-[11px] font-medium text-zinc-700 dark:text-[#bdd5e7]">
                      <input
                        type="checkbox"
                        checked={form.batteryType === 'Non-Battery'}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            batteryType: e.target.checked ? 'Non-Battery' : '',
                          }))
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300 accent-[#005D7B] dark:accent-[#68C1D5] cursor-pointer"
                      />
                      <span className="inline-flex items-center gap-1.5">
                        <span>Non-Battery</span>
                        {form.batteryType === 'Non-Battery' && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold leading-none bg-amber-50 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300">
                            Shows under TYPES
                          </span>
                        )}
                      </span>
                    </label>
                  </div>

                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">
                      Serial Number
                    </label>
                    <input
                      type="text"
                      value={form.serialNumber}
                      onChange={(e) => setForm((p) => ({ ...p, serialNumber: e.target.value }))}
                      placeholder="e.g. WPQ2P260101"
                      className={`w-full rounded-xl px-3 py-2 font-mono focus:outline-none focus-visible:ring-2 ${
                        modalDuplicateConflicts.snMatch
                          ? 'bg-[#e0f3f8]/85 dark:bg-[#68C1D5]/16 text-[#00384b] dark:text-white focus-visible:ring-[#005D7B]/40'
                          : 'bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] text-[#00384b] dark:text-white focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#00A3C7]/45'
                      }`}
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">TID</label>
                    <input
                      type="text"
                      value={form.tid}
                      onChange={(e) => setForm((p) => ({ ...p, tid: e.target.value }))}
                      placeholder="Terminal ID"
                      className={`w-full rounded-xl px-3 py-2 font-mono focus:outline-none focus-visible:ring-2 ${
                        modalDuplicateConflicts.tidMatch
                          ? 'bg-[#e0f3f8]/85 dark:bg-[#68C1D5]/16 text-[#00384b] dark:text-white focus-visible:ring-[#005D7B]/40'
                          : 'bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] text-[#00384b] dark:text-white focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#00A3C7]/45'
                      }`}
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">MID</label>
                    <input
                      type="text"
                      value={form.mid}
                      onChange={(e) => setForm((p) => ({ ...p, mid: e.target.value }))}
                      placeholder="Merchant ID"
                      className={`w-full rounded-xl px-3 py-2 font-mono focus:outline-none focus-visible:ring-2 ${
                        modalDuplicateConflicts.midMatch ||
                        modalDuplicateConflicts.midTidMismatch.mismatch
                          ? 'bg-[#e0f3f8]/85 dark:bg-[#68C1D5]/16 text-[#00384b] dark:text-[#bdd5e7] focus-visible:ring-[#00A3C7]/40'
                          : 'bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] text-[#00384b] dark:text-white focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#00A3C7]/45'
                      }`}
                    />
                  </div>

                  <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    <div className="sm:col-span-2">
                      <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">
                        Merchant Outlet <span className="text-[#00384b] dark:text-white">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={form.merchantName}
                        onChange={(e) => setForm((p) => ({ ...p, merchantName: e.target.value }))}
                        placeholder="Merchant outlet name"
                        className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] text-[#00384b] dark:text-white focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#00A3C7]/45"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">
                        Install Type
                      </label>
                      <select
                        value={form.installType}
                        onChange={(e) => setForm((p) => ({ ...p, installType: e.target.value }))}
                        className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] text-[#00384b] dark:text-white focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#00A3C7]/45"
                      >
                        <option value="">None</option>
                        <option value="New Install">New Install</option>
                        <option value="Replace">Replace</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">Location</label>
                    <input
                      type="text"
                      list="inst-locations"
                      value={form.location}
                      onChange={(e) => setForm((p) => ({ ...p, location: e.target.value }))}
                      placeholder="City / Province"
                      className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] text-[#00384b] dark:text-white focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#00A3C7]/45"
                    />
                    <datalist id="inst-locations">
                      {LOCATION_OPTIONS.map((loc) => (
                        <option key={loc} value={loc} />
                      ))}
                    </datalist>
                  </div>

                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">Status</label>
                    <select
                      value={form.status}
                      onChange={(e) => setForm((p) => ({ ...p, status: e.target.value }))}
                      className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] text-[#00384b] dark:text-white focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#00A3C7]/45"
                    >
                      {TERMINAL_STATUS_OPTIONS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">Address</label>
                    <input
                      type="text"
                      value={form.address}
                      onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
                      placeholder="Street, Sangkat, Khan"
                      className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] text-[#00384b] dark:text-white focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#00A3C7]/45"
                    />
                  </div>
                </div>
              </div>

              {/* Section 2 */}
              <div>
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#00384b] dark:text-white mb-2.5">
                  2. Accessories, SIM Card &amp; Merchant Status
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">POS STAND</label>
                    <select
                      value={form.posStand}
                      onChange={(e) => {
                        const val = e.target.value;
                        setForm((p) => ({
                          ...p,
                          posStand: val,
                          posStandInstallDate:
                            isAffirmative(val) && !p.posStandInstallDate
                              ? p.installDate || getTodayIsoDate()
                              : !isAffirmative(val)
                                ? ''
                                : p.posStandInstallDate,
                        }));
                      }}
                      className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] text-[#00384b] dark:text-white focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#00A3C7]/45"
                    >
                      {YES_NO_OPTIONS.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">
                      INSTALL DATE (POS STAND)
                    </label>
                    <input
                      type="date"
                      value={form.posStandInstallDate}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, posStandInstallDate: e.target.value }))
                      }
                      className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] text-[#00384b] dark:text-white focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#00A3C7]/45"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">
                      Charging Dock
                    </label>
                    <select
                      value={form.chargingDock}
                      onChange={(e) => setForm((p) => ({ ...p, chargingDock: e.target.value }))}
                      className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] text-[#00384b] dark:text-white focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#00A3C7]/45"
                    >
                      {YES_NO_OPTIONS.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">Sim CARD</label>
                    <input
                      type="text"
                      list="inst-sim-options"
                      value={form.simCard}
                      onChange={(e) => setForm((p) => ({ ...p, simCard: e.target.value }))}
                      placeholder="e.g. Smart / Cellcard / Metfone"
                      className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] text-[#00384b] dark:text-white focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#00A3C7]/45"
                    />
                    <datalist id="inst-sim-options">
                      {SIM_OPTIONS.map((s) => (
                        <option key={s} value={s} />
                      ))}
                    </datalist>
                  </div>

                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">
                      MERCHANT STATUS
                    </label>
                    <select
                      value={form.merchantStatus}
                      onChange={(e) => setForm((p) => ({ ...p, merchantStatus: e.target.value }))}
                      className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] text-[#00384b] dark:text-white focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#00A3C7]/45"
                    >
                      {merchantStatusOptions.map((ms) => (
                        <option key={ms} value={ms}>
                          {ms}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Section 3 */}
              <div>
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#00384b] dark:text-[#bdd5e7] mb-2.5">
                  3. Installation &amp; Branch
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">Install date</label>
                    <input
                      type="date"
                      value={form.installDate}
                      onChange={(e) => setForm((p) => ({ ...p, installDate: e.target.value }))}
                      className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] text-[#00384b] dark:text-white focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#00A3C7]/45"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">Install by</label>
                    <input
                      type="text"
                      list="inst-staff-names"
                      value={form.installBy}
                      onChange={(e) => {
                        const val = e.target.value;
                        const match = staffLookup.get(val.trim().toLowerCase());
                        setForm((p) => ({
                          ...p,
                          installBy: val,
                          branchCode: p.branchCode || match?.branchCode || '',
                          branchName: p.branchName || match?.branchName || '',
                        }));
                      }}
                      placeholder="Installer name"
                      className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] text-[#00384b] dark:text-white focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#00A3C7]/45"
                    />
                    <datalist id="inst-staff-names">
                      {installByOptions.map((opt) => (
                        <option key={opt.raw || opt.name} value={opt.name} />
                      ))}
                    </datalist>
                  </div>

                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">Zone Lead</label>
                    <select
                      value={form.zoneLead}
                      onChange={(e) => setForm((p) => ({ ...p, zoneLead: e.target.value }))}
                      className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] text-[#00384b] dark:text-white focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#00A3C7]/45"
                    >
                      <option value="">-- Select Zone Lead --</option>
                      {zoneLeadOptions.map((lead) => (
                        <option key={lead} value={lead}>
                          {lead}
                        </option>
                      ))}
                    </select>
                  </div>

                  <BranchSelectFields
                    branches={branchOptions}
                    branchCode={form.branchCode}
                    branchName={form.branchName}
                    onChange={(nextCode, nextName) =>
                      setForm((p) => ({ ...p, branchCode: nextCode, branchName: nextName }))
                    }
                  />

                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-zinc-700 dark:text-[#bdd5e7] mb-1">Remark</label>
                    <textarea
                      rows={2}
                      value={form.remark}
                      onChange={(e) => setForm((p) => ({ ...p, remark: e.target.value }))}
                      placeholder="Optional notes or follow-up details..."
                      className="w-full rounded-xl px-3 py-2 bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] text-[#00384b] dark:text-white focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#00A3C7]/45 resize-y"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-3 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-full text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] bg-white/85 dark:bg-[#133250]/82 shadow-xs hover:bg-white dark:hover:bg-[#133250] transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    Boolean(modalDuplicateConflicts.tidMatch) ||
                    Boolean(modalDuplicateConflicts.snMatch)
                  }
                  className="px-5 py-2 rounded-full text-xs font-medium text-white bg-[#005D7B] hover:bg-[#004a63] shadow-sm disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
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

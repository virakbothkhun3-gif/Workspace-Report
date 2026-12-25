import { FormEvent, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  FolderKanban,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Table2,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { MasterLists, ZoneScheduleRecord } from '../types/pos';
import { exportZoneSchedulesToFile } from '../utils/excelSync';
import { isMidTidMismatch, normalizeIdentifier } from '../utils/installerHelpers';
import { formatInstallByLabel, parseInstallByEntry } from '../utils/staffEntryHelpers';
import { getTodayIsoDate } from '../utils/uatHelpers';
import { BranchSelectFields } from './BranchSelectFields';

interface ZoneScheduleViewProps {
  records: ZoneScheduleRecord[];
  masterLists: MasterLists;
  onSaveRecord: (
    data: Omit<ZoneScheduleRecord, 'id' | 'no'>,
    editingId?: string
  ) => void;
  onToggleStatus: (record: ZoneScheduleRecord) => void;
  onDeleteRecord: (id: string) => void;
  onNotifyExport: (message: string) => void;
  onValidationError: (message: string) => void;
  canExport?: boolean;
  canEdit?: boolean;
}

const SCHEDULE_STATUSES = ['Scheduled', 'In Progress', 'Completed', 'On Hold'] as const;

const TIME_SLOT_PRESETS = [
  'Full Day (08:30–17:00)',
  'Morning (08:30–12:00)',
  'Afternoon (13:00–17:00)',
] as const;

const LOCATION_PRESETS = [
  'Phnom Penh',
  'Sihanoukville',
  'Kandal',
  'Siem Reap',
  'Battambang',
  'Other Provinces',
] as const;

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function parseIsoLocalDate(iso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((iso || '').trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const d = new Date(year, month, day);
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

function toIsoLocalDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getMondayOfWeek(date: Date): Date {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = copy.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diff);
  return copy;
}

function addDays(date: Date, days: number): Date {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  copy.setDate(copy.getDate() + days);
  return copy;
}

function formatWeekRangeLabel(weekStart: Date): string {
  const weekEnd = addDays(weekStart, 6);
  const sameYear = weekStart.getFullYear() === weekEnd.getFullYear();
  const startLabel = weekStart.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
  const endLabel = weekEnd.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  return `${startLabel} – ${endLabel}`;
}

function formatShortDate(iso: string): string {
  const d = parseIsoLocalDate(iso);
  if (!d) return iso || '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function getStatusBadgeClasses(status: string): string {
  const norm = (status || '').trim().toLowerCase();
  if (norm === 'completed') {
    return 'bg-emerald-50/90 dark:bg-emerald-500/18 text-emerald-700 dark:text-emerald-300';
  }
  if (norm === 'in progress') {
    return 'bg-sky-50/90 dark:bg-sky-500/18 text-[#005D7B] dark:text-[#68C1D5]';
  }
  if (norm === 'on hold') {
    return 'bg-red-50/90 dark:bg-red-500/18 text-red-700 dark:text-red-300';
  }
  return 'bg-amber-50/90 dark:bg-amber-500/18 text-amber-800 dark:text-amber-300';
}

function getStatusBorderClasses(status: string): string {
  const norm = (status || '').trim().toLowerCase();
  if (norm === 'completed') {
    return 'border-l-emerald-500 bg-emerald-50/45 dark:bg-emerald-500/[0.08]';
  }
  if (norm === 'in progress') {
    return 'border-l-[#00A3C7] bg-sky-50/55 dark:bg-[#00A3C7]/[0.10]';
  }
  if (norm === 'on hold') {
    return 'border-l-red-500 bg-red-50/45 dark:bg-red-500/[0.08]';
  }
  return 'border-l-amber-500 bg-amber-50/50 dark:bg-amber-500/[0.08]';
}

function getNextScheduleStatus(status: string): string {
  const order = SCHEDULE_STATUSES;
  const idx = order.findIndex((s) => s.toLowerCase() === (status || '').trim().toLowerCase());
  return order[(idx + 1) % order.length];
}

function StatusBadge({
  status,
  compact = false,
  showCycleIcon = false,
}: {
  status: string;
  compact?: boolean;
  showCycleIcon?: boolean;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded font-medium whitespace-nowrap ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-xs'
      } ${getStatusBadgeClasses(status)}`}
    >
      <span>{status || 'Scheduled'}</span>
      {showCycleIcon && (
        <RefreshCw
          className={`${compact ? 'h-2.5 w-2.5' : 'h-3 w-3'} opacity-65 shrink-0`}
          aria-hidden="true"
        />
      )}
    </span>
  );
}

interface ScheduleFormState {
  scheduleDate: string;
  serialNumber: string;
  tid: string;
  mid: string;
  merchantOutlet: string;
  location: string;
  address: string;
  zoneLead: string;
  branchCode: string;
  branchName: string;
  actionDate: string;
  projectName: string;
  assignedStaff: string;
  timeSlot: string;
  status: string;
  remark: string;
}

const EMPTY_FORM = (): ScheduleFormState => ({
  scheduleDate: getTodayIsoDate(),
  serialNumber: '',
  tid: '',
  mid: '',
  merchantOutlet: '',
  location: '',
  address: '',
  zoneLead: '',
  branchCode: '',
  branchName: '',
  actionDate: '',
  projectName: '',
  assignedStaff: '',
  timeSlot: TIME_SLOT_PRESETS[0],
  status: 'Scheduled',
  remark: '',
});

export function ZoneScheduleView({
  records,
  masterLists,
  onSaveRecord,
  onToggleStatus,
  onDeleteRecord,
  onNotifyExport,
  onValidationError,
  canExport = true,
  canEdit = true,
}: ZoneScheduleViewProps) {
  const todayIso = getTodayIsoDate();
  const [viewMode, setViewMode] = useState<'table' | 'week'>('table');
  const [weekStart, setWeekStart] = useState<Date>(() =>
    getMondayOfWeek(parseIsoLocalDate(todayIso) ?? new Date())
  );
  const [search, setSearch] = useState('');
  const [zoneLeadFilter, setZoneLeadFilter] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<ZoneScheduleRecord | null>(null);
  const [customZoneLeadMode, setCustomZoneLeadMode] = useState(false);
  const [customStaffMode, setCustomStaffMode] = useState(false);
  const [form, setForm] = useState<ScheduleFormState>(EMPTY_FORM);

  const zoneLeadOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const raw of [...(masterLists.zoneLead ?? []), ...records.map((r) => r.zoneLead)]) {
      const cleaned = (raw || '').trim();
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        list.push(cleaned);
      }
    }
    return list.sort((a, b) => a.localeCompare(b));
  }, [masterLists.zoneLead, records]);

  const projectOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const r of records) {
      const name = (r.projectName || r.zoneName || '').trim();
      if (!name) continue;
      const key = name.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        list.push(name);
      }
    }
    return list.sort((a, b) => a.localeCompare(b));
  }, [records]);

  const staffOptions = useMemo(() => {
    const map = new Map<
      string,
      { raw: string; name: string; label: string; branchCode: string; branchName: string }
    >();
    for (const raw of masterLists.installBy ?? []) {
      const parsed = parseInstallByEntry(raw);
      if (parsed.name && !map.has(parsed.name.toLowerCase())) {
        map.set(parsed.name.toLowerCase(), {
          raw,
          name: parsed.name,
          label: formatInstallByLabel(parsed),
          branchCode: parsed.branchCode,
          branchName: parsed.branchName,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [masterLists.installBy]);

  const counts = useMemo(() => {
    let scheduled = 0;
    let inProgress = 0;
    let completed = 0;
    let onHold = 0;
    for (const r of records) {
      const st = (r.status || '').trim().toLowerCase();
      if (st === 'completed') completed += 1;
      else if (st === 'in progress') inProgress += 1;
      else if (st === 'on hold') onHold += 1;
      else scheduled += 1;
    }
    return {
      total: records.length,
      scheduled,
      inProgress,
      completed,
      onHold,
    };
  }, [records]);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records
      .filter((r) => {
        const proj = (r.projectName || r.zoneName || '').trim();
        if (zoneLeadFilter && (r.zoneLead || '').toLowerCase() !== zoneLeadFilter.toLowerCase()) {
          return false;
        }
        if (projectFilter && proj.toLowerCase() !== projectFilter.toLowerCase()) {
          return false;
        }
        if (statusFilter && (r.status || '').toLowerCase() !== statusFilter.toLowerCase()) {
          return false;
        }
        if (q) {
          const hay = [
            r.scheduleDate,
            r.serialNumber,
            r.tid,
            r.mid,
            r.merchantOutlet,
            r.location,
            r.address,
            r.zoneLead,
            r.branchCode,
            r.branchName,
            r.actionDate,
            proj,
            r.assignedStaff,
            r.remark,
            r.status,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const dA = a.scheduleDate || a.actionDate || '';
        const dB = b.scheduleDate || b.actionDate || '';
        const cmpDate = dA.localeCompare(dB);
        if (cmpDate !== 0) return viewMode === 'table' ? -cmpDate : cmpDate;
        return (a.projectName || a.zoneName || '').localeCompare(b.projectName || b.zoneName || '');
      });
  }, [records, search, zoneLeadFilter, projectFilter, statusFilter, viewMode]);

  const weekDays = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const d = addDays(weekStart, i);
      const iso = toIsoLocalDate(d);
      return {
        index: i,
        dayName: DAY_NAMES[i],
        dayNum: d.getDate(),
        monthShort: d.toLocaleDateString('en-US', { month: 'short' }),
        iso,
        isToday: iso === todayIso,
        items: filteredRecords.filter((r) => (r.scheduleDate || r.actionDate || '').trim() === iso),
      };
    });
  }, [weekStart, filteredRecords, todayIso]);

  const scheduleIssueAnalysis = useMemo(() => {
    const snMap = new Map<string, string[]>();
    const tidMap = new Map<string, string[]>();
    const midMap = new Map<string, string[]>();
    const reasonsById = new Map<string, string[]>();

    const push = (map: Map<string, string[]>, key: string, id: string) => {
      if (!key) return;
      const arr = map.get(key) ?? [];
      arr.push(id);
      map.set(key, arr);
    };
    const addReason = (id: string, reason: string) => {
      const arr = reasonsById.get(id) ?? [];
      if (!arr.includes(reason)) arr.push(reason);
      reasonsById.set(id, arr);
    };

    for (const r of records) {
      push(snMap, normalizeIdentifier(r.serialNumber), r.id);
      push(tidMap, normalizeIdentifier(r.tid), r.id);
      push(midMap, normalizeIdentifier(r.mid), r.id);
      const mismatch = isMidTidMismatch(r.mid, r.tid);
      if (mismatch.mismatch) {
        addReason(r.id, `MID (...${mismatch.midLast8}) ≠ TID (${mismatch.tidDigits})`);
      }
    }

    let dupSnGroups = 0;
    let dupTidGroups = 0;
    let dupMidGroups = 0;
    for (const ids of snMap.values()) {
      if (ids.length > 1) {
        dupSnGroups += 1;
        ids.forEach((id) => addReason(id, 'Duplicate Serial Number'));
      }
    }
    for (const ids of tidMap.values()) {
      if (ids.length > 1) {
        dupTidGroups += 1;
        ids.forEach((id) => addReason(id, 'Duplicate TID'));
      }
    }
    for (const ids of midMap.values()) {
      if (ids.length > 1) {
        dupMidGroups += 1;
        ids.forEach((id) => addReason(id, 'Duplicate MID'));
      }
    }

    let mismatchCount = 0;
    for (const r of records) {
      if (isMidTidMismatch(r.mid, r.tid).mismatch) mismatchCount += 1;
    }

    return {
      reasonsById,
      dupSnGroups,
      dupTidGroups,
      dupMidGroups,
      mismatchCount,
      totalFlaggedRows: reasonsById.size,
    };
  }, [records]);

  const modalDuplicateConflicts = useMemo(() => {
    if (!modalOpen) {
      return {
        snMatch: null as ZoneScheduleRecord | null,
        tidMatch: null as ZoneScheduleRecord | null,
        midMatch: null as ZoneScheduleRecord | null,
        midTidMismatch: { mismatch: false, midLast8: '', tidDigits: '' },
      };
    }
    const cleanSn = normalizeIdentifier(form.serialNumber);
    const cleanTid = normalizeIdentifier(form.tid);
    const cleanMid = normalizeIdentifier(form.mid);
    const snMatch = cleanSn
      ? records.find((r) => r.id !== editingRecord?.id && normalizeIdentifier(r.serialNumber) === cleanSn) ?? null
      : null;
    const tidMatch = cleanTid
      ? records.find((r) => r.id !== editingRecord?.id && normalizeIdentifier(r.tid) === cleanTid) ?? null
      : null;
    const midMatch = cleanMid
      ? records.find((r) => r.id !== editingRecord?.id && normalizeIdentifier(r.mid) === cleanMid) ?? null
      : null;
    const midTidMismatch = isMidTidMismatch(form.mid, form.tid);
    return { snMatch, tidMatch, midMatch, midTidMismatch };
  }, [modalOpen, form.serialNumber, form.tid, form.mid, records, editingRecord]);

  const handleCopyValue = async (key: string, value: string) => {
    const text = (value || '').trim();
    if (!text) return;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1400);
    } catch {
      // Ignore copy failure silently
    }
  };

  const renderCopyButton = (key: string, value: string | undefined, label: string) => {
    const text = (value || '').trim();
    if (!text) return null;
    const isCopied = copiedKey === key;
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          void handleCopyValue(key, text);
        }}
        title={isCopied ? 'Copied!' : `Copy ${label}`}
        aria-label={isCopied ? `${label} copied` : `Copy ${label}`}
        className={`inline-flex items-center justify-center w-[18px] h-[18px] rounded transition-colors shrink-0 ${
          isCopied
            ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/15'
            : 'text-[#6c8a96] hover:text-[#005D7B] hover:bg-[#e5f4f8] dark:text-[#7da3b6] dark:hover:text-white dark:hover:bg-white/10'
        }`}
      >
        {isCopied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
      </button>
    );
  };

  const openCreateModal = (presetDate?: string) => {
    if (!canEdit) return;
    setEditingRecord(null);
    setCustomZoneLeadMode(false);
    setCustomStaffMode(false);
    setForm({
      ...EMPTY_FORM(),
      scheduleDate: presetDate || todayIso,
      actionDate: '',
      zoneLead: zoneLeadFilter || '',
      projectName: projectFilter || '',
    });
    setModalOpen(true);
  };

  const openEditModal = (record: ZoneScheduleRecord) => {
    setEditingRecord(record);
    const hasLeadInList =
      !record.zoneLead ||
      zoneLeadOptions.some((z) => z.toLowerCase() === record.zoneLead.toLowerCase());
    const hasStaffInList =
      !record.assignedStaff ||
      staffOptions.some((s) => s.name.toLowerCase() === record.assignedStaff.toLowerCase());
    setCustomZoneLeadMode(!hasLeadInList);
    setCustomStaffMode(!hasStaffInList);
    setForm({
      scheduleDate: record.scheduleDate || record.actionDate || todayIso,
      serialNumber: record.serialNumber || '',
      tid: record.tid || '',
      mid: record.mid || '',
      merchantOutlet: record.merchantOutlet || '',
      location: record.location || '',
      address: record.address || '',
      zoneLead: record.zoneLead || '',
      branchCode: record.branchCode || '',
      branchName: record.branchName || '',
      actionDate: record.actionDate || '',
      projectName: record.projectName || record.zoneName || '',
      assignedStaff: record.assignedStaff || '',
      timeSlot: record.timeSlot || TIME_SLOT_PRESETS[0],
      status: record.status || 'Scheduled',
      remark: record.remark || '',
    });
    setModalOpen(true);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    if (!form.scheduleDate.trim()) {
      onValidationError('Please select a Schedule Date.');
      return;
    }
    if (!form.projectName.trim()) {
      onValidationError('Please enter a Project Name.');
      return;
    }
    if (!form.zoneLead.trim()) {
      onValidationError('Please select or enter a Zone Lead.');
      return;
    }

    const scheduleDate = form.scheduleDate.trim();
    const actionDate = form.actionDate.trim();
    const projectName = form.projectName.trim();

    onSaveRecord(
      {
        scheduleDate,
        serialNumber: form.serialNumber.trim(),
        tid: form.tid.trim(),
        mid: form.mid.trim(),
        merchantOutlet: form.merchantOutlet.trim(),
        location: form.location.trim(),
        address: form.address.trim(),
        zoneLead: form.zoneLead.trim(),
        branchCode: form.branchCode.trim(),
        branchName: form.branchName.trim(),
        actionDate,
        projectName,
        zoneName: projectName,
        assignedStaff: form.assignedStaff.trim(),
        timeSlot: form.timeSlot.trim() || TIME_SLOT_PRESETS[0],
        targetCount: editingRecord?.targetCount ?? 0,
        status: form.status || 'Scheduled',
        remark: form.remark.trim(),
      },
      editingRecord?.id
    );
    setModalOpen(false);
  };

  const handleExport = (format: 'xlsx' | 'csv') => {
    if (!canExport) return;
    exportZoneSchedulesToFile(filteredRecords, format);
    onNotifyExport(
      `Exported ${filteredRecords.length.toLocaleString()} project schedule(s) as ${format.toUpperCase()}.`
    );
  };

  const activeFilters = Boolean(search.trim() || zoneLeadFilter || projectFilter || statusFilter);

  const matchedStaffValue = useMemo(() => {
    if (!form.assignedStaff) return '';
    const match = staffOptions.find(
      (s) => s.name.toLowerCase() === form.assignedStaff.trim().toLowerCase()
    );
    return match ? match.name : '';
  }, [form.assignedStaff, staffOptions]);

  return (
    <div className="space-y-4">
      {/* KPI Summary Tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setStatusFilter('')}
          className={`glass-kpi-tile text-left rounded-2xl px-4 py-3.5 transition-all cursor-pointer ${
            statusFilter === '' ? 'ring-2 ring-[#00A3C7]/60 dark:ring-[#68C1D5]/60' : 'hover:opacity-95'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#356373] dark:text-[#9ec7d4]">
              Total Records
            </span>
            <CalendarClock className="h-4 w-4 text-[#00A3C7] dark:text-[#68C1D5] shrink-0" />
          </div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[#005D7B] dark:text-[#e6f4f8]">
            {counts.total.toLocaleString()}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter((prev) => (prev === 'Scheduled' ? '' : 'Scheduled'))}
          className={`glass-kpi-tile text-left rounded-2xl px-4 py-3.5 transition-all cursor-pointer ${
            statusFilter === 'Scheduled'
              ? 'ring-2 ring-amber-500/70 dark:ring-amber-400/70'
              : 'hover:opacity-95'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#356373] dark:text-[#9ec7d4]">
              Scheduled
            </span>
            <Clock className="h-4 w-4 text-amber-500 dark:text-amber-400 shrink-0" />
          </div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-amber-700 dark:text-amber-300">
            {counts.scheduled.toLocaleString()}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter((prev) => (prev === 'In Progress' ? '' : 'In Progress'))}
          className={`glass-kpi-tile text-left rounded-2xl px-4 py-3.5 transition-all cursor-pointer ${
            statusFilter === 'In Progress'
              ? 'ring-2 ring-[#00A3C7]/70 dark:ring-[#68C1D5]/70'
              : 'hover:opacity-95'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#356373] dark:text-[#9ec7d4]">
              In Progress
            </span>
            <Users className="h-4 w-4 text-[#00A3C7] dark:text-[#68C1D5] shrink-0" />
          </div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[#005D7B] dark:text-[#68C1D5]">
            {counts.inProgress.toLocaleString()}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter((prev) => (prev === 'Completed' ? '' : 'Completed'))}
          className={`glass-kpi-tile text-left rounded-2xl px-4 py-3.5 transition-all cursor-pointer ${
            statusFilter === 'Completed'
              ? 'ring-2 ring-emerald-500/70 dark:ring-emerald-400/70'
              : 'hover:opacity-95'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#356373] dark:text-[#9ec7d4]">
              Completed
            </span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
              {counts.completed.toLocaleString()}
            </span>
            {counts.onHold > 0 && (
              <span className="text-xs text-red-600 dark:text-red-400 tabular-nums">
                {counts.onHold} on hold
              </span>
            )}
          </div>
        </button>
      </div>

      {/* Duplicate & MID/TID Mismatch Alert Banner */}
      {scheduleIssueAnalysis.totalFlaggedRows > 0 && (
        <div
          role="alert"
          className="rounded-2xl bg-amber-50/90 dark:bg-amber-500/18 border border-amber-200/80 dark:border-amber-400/25 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200"
        >
          <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-300 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">
              Duplicate or mismatch error detected across {scheduleIssueAnalysis.totalFlaggedRows}{' '}
              schedule row{scheduleIssueAnalysis.totalFlaggedRows === 1 ? '' : 's'}
            </p>
            <p className="text-amber-800 dark:text-amber-300 mt-0.5">
              {[
                scheduleIssueAnalysis.dupSnGroups > 0
                  ? `${scheduleIssueAnalysis.dupSnGroups} duplicate Serial Number(s)`
                  : '',
                scheduleIssueAnalysis.dupTidGroups > 0
                  ? `${scheduleIssueAnalysis.dupTidGroups} duplicate TID(s)`
                  : '',
                scheduleIssueAnalysis.dupMidGroups > 0
                  ? `${scheduleIssueAnalysis.dupMidGroups} duplicate MID(s)`
                  : '',
                scheduleIssueAnalysis.mismatchCount > 0
                  ? `${scheduleIssueAnalysis.mismatchCount} MID (last 8) ≠ TID mismatch(es)`
                  : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
        </div>
      )}

      {/* Controls Toolbar */}
      <div className="glass-surface rounded-2xl p-3.5">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#4a6f7d] dark:text-[#8fbccf]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search serial, TID, MID, merchant, project..."
                className="w-full rounded-xl bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:hover:bg-white/[0.09] pl-9 pr-8 py-2 text-sm text-[#002430] dark:text-[#e6f1fa] placeholder:text-[#557481] dark:placeholder:text-[#89b1c9] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/40"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#4a6f7d] hover:text-[#002430] dark:text-[#8fbccf] dark:hover:text-white"
                  aria-label="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {projectOptions.length > 0 && (
              <select
                value={projectFilter}
                onChange={(e) => setProjectFilter(e.target.value)}
                aria-label="Filter by Project Name"
                className="rounded-xl bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:hover:bg-white/[0.09] px-3 py-2 text-sm text-[#002430] dark:text-[#e6f1fa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/40"
              >
                <option value="">All Projects</option>
                {projectOptions.map((proj) => (
                  <option key={proj} value={proj}>
                    {proj}
                  </option>
                ))}
              </select>
            )}

            <select
              value={zoneLeadFilter}
              onChange={(e) => setZoneLeadFilter(e.target.value)}
              aria-label="Filter by Zone Lead"
              className="rounded-xl bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:hover:bg-white/[0.09] px-3 py-2 text-sm text-[#002430] dark:text-[#e6f1fa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/40"
            >
              <option value="">All Zone Leads</option>
              {zoneLeadOptions.map((lead) => (
                <option key={lead} value={lead}>
                  {lead}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
              className="rounded-xl bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:hover:bg-white/[0.09] px-3 py-2 text-sm text-[#002430] dark:text-[#e6f1fa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/40"
            >
              <option value="">All Statuses</option>
              {SCHEDULE_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>

            {activeFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setProjectFilter('');
                  setZoneLeadFilter('');
                  setStatusFilter('');
                }}
                className="text-xs font-medium text-[#005D7B] hover:text-[#00A3C7] dark:text-[#68C1D5] dark:hover:text-white px-2 py-1.5"
              >
                Clear filters
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* View Switcher */}
            <div
              className="inline-flex rounded-xl bg-slate-900/[0.05] dark:bg-white/[0.06] p-0.5"
              role="group"
              aria-label="Schedule view mode"
            >
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-xs font-medium transition-colors ${
                  viewMode === 'table'
                    ? 'bg-[#005D7B] text-white shadow-sm'
                    : 'text-[#356373] hover:text-[#005D7B] dark:text-[#a2c7dc] dark:hover:text-white'
                }`}
              >
                <Table2 className="h-3.5 w-3.5" />
                Table
              </button>
              <button
                type="button"
                onClick={() => setViewMode('week')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-xs font-medium transition-colors ${
                  viewMode === 'week'
                    ? 'bg-[#005D7B] text-white shadow-sm'
                    : 'text-[#356373] hover:text-[#005D7B] dark:text-[#a2c7dc] dark:hover:text-white'
                }`}
              >
                <CalendarDays className="h-3.5 w-3.5" />
                Week
              </button>
            </div>

            {canExport && (
              <>
                <button
                  type="button"
                  onClick={() => handleExport('csv')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900/[0.045] hover:bg-slate-900/[0.09] dark:bg-white/[0.07] dark:hover:bg-white/[0.12] px-3 py-2 text-xs font-medium text-[#004c66] dark:text-[#d5e9f3] transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                  CSV
                </button>
                <button
                  type="button"
                  onClick={() => handleExport('xlsx')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900/[0.045] hover:bg-slate-900/[0.09] dark:bg-white/[0.07] dark:hover:bg-white/[0.12] px-3 py-2 text-xs font-medium text-[#004c66] dark:text-[#d5e9f3] transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                  Excel
                </button>
              </>
            )}

            {canEdit && (
              <button
                type="button"
                onClick={() => openCreateModal()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#005D7B] hover:bg-[#004a63] text-white px-3.5 py-2 text-xs font-semibold shadow-sm transition-colors"
              >
                <Plus className="h-4 w-4" />
                Add Schedule
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Table View */}
      {viewMode === 'table' ? (
        <div className="glass-surface rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#00A3C7]/12 dark:bg-[#00A3C7]/16 text-[#005D7B] dark:text-[#68C1D5] border-b border-[#cfe6ee] dark:border-white/[0.08]">
                  <th className="px-2.5 py-2 font-semibold whitespace-nowrap w-11">No.</th>
                  <th className="px-2.5 py-2 font-semibold whitespace-nowrap">Schedule Date</th>
                  <th className="px-2.5 py-2 font-semibold whitespace-nowrap">Serial Number</th>
                  <th className="px-2.5 py-2 font-semibold whitespace-nowrap">TID</th>
                  <th className="px-2.5 py-2 font-semibold whitespace-nowrap">MID</th>
                  <th className="px-2.5 py-2 font-semibold whitespace-nowrap min-w-[180px]">
                    Merchant Outlet
                  </th>
                  <th className="px-2.5 py-2 font-semibold whitespace-nowrap">Location</th>
                  <th className="px-2.5 py-2 font-semibold whitespace-nowrap min-w-[260px]">
                    Address
                  </th>
                  <th className="px-2.5 py-2 font-semibold whitespace-nowrap">Zone Lead</th>
                  <th className="px-2.5 py-2 font-semibold whitespace-nowrap text-center">
                    Branch Code
                  </th>
                  <th className="px-2.5 py-2 font-semibold whitespace-nowrap">Branch Name</th>
                  <th className="px-2.5 py-2 font-semibold whitespace-nowrap">Action Date</th>
                  <th className="px-2.5 py-2 font-semibold whitespace-nowrap">Project Name</th>
                  <th className="px-2.5 py-2 font-semibold whitespace-nowrap text-center">
                    Status
                  </th>
                  <th className="px-2.5 py-2 font-semibold whitespace-nowrap min-w-[160px]">
                    Remark
                  </th>
                  {canEdit && (
                    <th className="px-2.5 py-2 font-semibold whitespace-nowrap text-right w-20">
                      Actions
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e3f0f5] dark:divide-white/[0.06]">
                {filteredRecords.length === 0 ? (
                  <tr>
                    <td
                      colSpan={canEdit ? 16 : 15}
                      className="px-4 py-12 text-center"
                    >
                      <div className="mx-auto mb-2.5 h-10 w-10 rounded-xl bg-[#00A3C7]/12 dark:bg-[#68C1D5]/15 flex items-center justify-center text-[#005D7B] dark:text-[#68C1D5]">
                        <CalendarClock className="h-5 w-5" />
                      </div>
                      <div className="text-sm font-medium text-[#005D7B] dark:text-[#e6f4f8]">
                        {records.length === 0
                          ? 'No project schedules yet'
                          : 'No schedules match the current filters'}
                      </div>
                      <p className="mt-1 text-xs text-[#4a6f7d] dark:text-[#8fbccf]">
                        {records.length === 0
                          ? 'Click Add Schedule to create your first Project Schedule entry.'
                          : 'Try adjusting your search or filter selections.'}
                      </p>
                      {records.length === 0 && canEdit && (
                        <button
                          type="button"
                          onClick={() => openCreateModal()}
                          className="mt-3.5 inline-flex items-center gap-1.5 rounded-xl bg-[#005D7B] hover:bg-[#004a63] text-white px-3.5 py-2 text-xs font-semibold shadow-sm transition-colors"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Add Schedule
                        </button>
                      )}
                    </td>
                  </tr>
                ) : (
                  filteredRecords.map((record, idx) => {
                    const scheduleDate = record.scheduleDate || record.actionDate || '';
                    const actionDate = record.actionDate || '';
                    const projectName = record.projectName || record.zoneName || '';
                    const rowIssues = scheduleIssueAnalysis.reasonsById.get(record.id) ?? [];
                    const hasIssue = rowIssues.length > 0;
                    return (
                      <tr
                        key={record.id}
                        title={hasIssue ? rowIssues.join(' · ') : undefined}
                        className={`transition-colors ${
                          hasIssue
                            ? 'bg-amber-50/75 dark:bg-amber-500/[0.12] hover:bg-amber-100/70 dark:hover:bg-amber-500/[0.18]'
                            : 'hover:bg-[#f2fafd] dark:hover:bg-white/[0.04]'
                        }`}
                      >
                        <td className="px-2.5 py-2 tabular-nums text-[#4a6f7d] dark:text-[#8fbccf] whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <span>{idx + 1}</span>
                            {hasIssue && (
                              <AlertTriangle
                                className="h-3.5 w-3.5 text-amber-600 dark:text-amber-300 shrink-0"
                                aria-label={rowIssues.join(', ')}
                              />
                            )}
                          </div>
                        </td>
                        <td className="px-2.5 py-2 whitespace-nowrap font-medium text-[#005D7B] dark:text-[#68C1D5] tabular-nums">
                          {scheduleDate ? formatShortDate(scheduleDate) : '—'}
                        </td>
                        <td className="px-2.5 py-2 whitespace-nowrap">
                          {record.serialNumber ? (
                            <div className="inline-flex items-center gap-1 font-mono text-[#002430] dark:text-[#e6f1fa]">
                              <span>{record.serialNumber}</span>
                              {renderCopyButton(
                                `sn-${record.id}`,
                                record.serialNumber,
                                'Serial Number'
                              )}
                            </div>
                          ) : (
                            <span className="text-[#7a97a3] dark:text-[#5c8194]">—</span>
                          )}
                        </td>
                        <td className="px-2.5 py-2 whitespace-nowrap">
                          {record.tid ? (
                            <div className="inline-flex items-center gap-1 font-mono text-[#002430] dark:text-[#e6f1fa]">
                              <span>{record.tid}</span>
                              {renderCopyButton(`tid-${record.id}`, record.tid, 'TID')}
                            </div>
                          ) : (
                            <span className="text-[#7a97a3] dark:text-[#5c8194]">—</span>
                          )}
                        </td>
                        <td className="px-2.5 py-2 whitespace-nowrap">
                          {record.mid ? (
                            <div className="inline-flex items-center gap-1 font-mono text-[#002430] dark:text-[#e6f1fa]">
                              <span>{record.mid}</span>
                              {renderCopyButton(`mid-${record.id}`, record.mid, 'MID')}
                            </div>
                          ) : (
                            <span className="text-[#7a97a3] dark:text-[#5c8194]">—</span>
                          )}
                        </td>
                        <td className="px-2.5 py-2 font-medium text-[#00384b] dark:text-[#e6f4f8] whitespace-nowrap">
                          {record.merchantOutlet ? (
                            <div className="inline-flex items-center gap-1 max-w-[230px]">
                              <span className="truncate" title={record.merchantOutlet}>
                                {record.merchantOutlet}
                              </span>
                              {renderCopyButton(
                                `outlet-${record.id}`,
                                record.merchantOutlet,
                                'Merchant Outlet'
                              )}
                            </div>
                          ) : (
                            <span className="text-[#7a97a3] dark:text-[#5c8194]">—</span>
                          )}
                        </td>
                        <td className="px-2.5 py-2 whitespace-nowrap text-[#204554] dark:text-[#d5e9f3]">
                          {record.location || '—'}
                        </td>
                        <td className="px-2.5 py-2 text-zinc-600 dark:text-[#9cbcd4] min-w-[260px] max-w-[380px] whitespace-normal break-words leading-snug">
                          {record.address || '—'}
                        </td>
                        <td className="px-2.5 py-2 whitespace-nowrap font-medium text-[#005D7B] dark:text-[#68C1D5]">
                          {record.zoneLead || '—'}
                        </td>
                        <td className="px-2.5 py-2 whitespace-nowrap font-mono text-center text-[#204554] dark:text-[#d5e9f3]">
                          {record.branchCode || '—'}
                        </td>
                        <td className="px-2.5 py-2 whitespace-nowrap text-[#356373] dark:text-[#a2c7dc]">
                          {record.branchName || '—'}
                        </td>
                        <td className="px-2.5 py-2 whitespace-nowrap font-medium text-[#002430] dark:text-[#e6f1fa] tabular-nums">
                          {actionDate ? formatShortDate(actionDate) : '—'}
                        </td>
                        <td className="px-2.5 py-2 whitespace-nowrap font-medium text-[#00384b] dark:text-[#e6f4f8]">
                          {projectName || '—'}
                        </td>
                        <td className="px-2.5 py-2 whitespace-nowrap text-center">
                          {canEdit ? (
                            <button
                              type="button"
                              onClick={() => onToggleStatus(record)}
                              title={`Click to cycle status → ${getNextScheduleStatus(record.status)}`}
                              aria-label={`Change status from ${record.status || 'Scheduled'} to ${getNextScheduleStatus(record.status)}`}
                              className="cursor-pointer rounded transition-all hover:ring-2 hover:ring-[#00A3C7]/40 dark:hover:ring-[#68C1D5]/40 active:scale-[0.97]"
                            >
                              <StatusBadge status={record.status} showCycleIcon />
                            </button>
                          ) : (
                            <StatusBadge status={record.status} />
                          )}
                        </td>
                        <td
                          className="px-2.5 py-2 max-w-[220px] truncate text-[#385360] dark:text-[#9ec7d4]"
                          title={record.remark || undefined}
                        >
                          {record.remark || '—'}
                        </td>
                        {canEdit && (
                          <td className="px-2.5 py-2 whitespace-nowrap text-right">
                            {confirmDeleteId === record.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeleteRecord(record.id);
                                    setConfirmDeleteId(null);
                                  }}
                                  className="px-2 py-1 rounded-md bg-red-600 text-white text-[11px] font-medium hover:bg-red-700"
                                >
                                  Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-1.5 py-1 rounded-md bg-slate-200 dark:bg-white/10 text-[#002430] dark:text-white text-[11px]"
                                >
                                  No
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEditModal(record)}
                                  className="p-1.5 rounded-lg text-[#005D7B] hover:bg-[#e5f4f8] dark:text-[#68C1D5] dark:hover:bg-white/10 transition-colors"
                                  aria-label="Edit schedule"
                                  title="Edit schedule"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(record.id)}
                                  className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/15 transition-colors"
                                  aria-label="Delete schedule"
                                  title="Delete schedule"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Weekly Mon-Sun Grid */
        <div className="glass-surface rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-[#005D7B] dark:text-[#68C1D5]">
                {formatWeekRangeLabel(weekStart)}
              </h2>
              <span className="text-xs text-[#385360] dark:text-[#8fbccf] tabular-nums">
                ({weekDays.reduce((acc, d) => acc + d.items.length, 0)} scheduled this week)
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setWeekStart((prev) => addDays(prev, -7))}
                className="p-1.5 rounded-lg bg-slate-900/[0.045] hover:bg-slate-900/[0.09] dark:bg-white/[0.06] dark:hover:bg-white/[0.12] text-[#005D7B] dark:text-[#b7d1e5]"
                aria-label="Previous week"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() =>
                  setWeekStart(getMondayOfWeek(parseIsoLocalDate(todayIso) ?? new Date()))
                }
                className="px-2.5 py-1.5 rounded-lg bg-slate-900/[0.045] hover:bg-slate-900/[0.09] dark:bg-white/[0.06] dark:hover:bg-white/[0.12] text-xs font-medium text-[#005D7B] dark:text-[#d5e9f3]"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => setWeekStart((prev) => addDays(prev, 7))}
                className="p-1.5 rounded-lg bg-slate-900/[0.045] hover:bg-slate-900/[0.09] dark:bg-white/[0.06] dark:hover:bg-white/[0.12] text-[#005D7B] dark:text-[#b7d1e5]"
                aria-label="Next week"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-7 gap-2.5">
            {weekDays.map((day) => (
              <div
                key={day.iso}
                className={`flex flex-col rounded-xl border min-h-[180px] transition-colors ${
                  day.isToday
                    ? 'border-[#00A3C7]/60 dark:border-[#68C1D5]/60 bg-[#f0fafd]/75 dark:bg-[#00A3C7]/[0.08]'
                    : 'border-[#d8ebf1] dark:border-white/[0.08] bg-white/75 dark:bg-white/[0.025]'
                }`}
              >
                <div
                  className={`flex items-center justify-between px-2.5 py-2 border-b ${
                    day.isToday
                      ? 'border-[#00A3C7]/25 dark:border-[#68C1D5]/25'
                      : 'border-[#e4f0f4] dark:border-white/[0.06]'
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-[#385360] dark:text-[#8fbccf]">
                      {day.dayName}
                    </span>
                    <span
                      className={`text-xs font-semibold tabular-nums px-1.5 py-0.5 rounded-md ${
                        day.isToday
                          ? 'bg-[#005D7B] text-white'
                          : 'text-[#002430] dark:text-[#e6f4f8]'
                      }`}
                    >
                      {day.dayNum}
                    </span>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => openCreateModal(day.iso)}
                      title={`Add schedule on ${day.iso}`}
                      aria-label={`Add schedule on ${day.iso}`}
                      className="p-1 rounded-md text-[#356373] hover:text-[#005D7B] hover:bg-[#00A3C7]/12 dark:text-[#8fbccf] dark:hover:text-white dark:hover:bg-white/10 transition-colors"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex-1 p-2 space-y-2">
                  {day.items.length === 0 ? (
                    <div className="text-[11px] text-[#7a97a3] dark:text-[#5c8194] text-center py-6">
                      —
                    </div>
                  ) : (
                    day.items.map((item) => {
                      const title = item.merchantOutlet || item.projectName || item.zoneName;
                      const projectName = (item.projectName || item.zoneName || '').trim();
                      return (
                        <div
                          key={item.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => openEditModal(item)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              openEditModal(item);
                            }
                          }}
                          className={`w-full text-left rounded-lg border-l-[3px] p-2 cursor-pointer transition-colors hover:brightness-[0.98] dark:hover:bg-white/[0.09] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/45 ${getStatusBorderClasses(
                            item.status
                          )}`}
                        >
                          {projectName && (
                            <div
                              className="mb-1 inline-flex max-w-full items-center gap-1 rounded px-1.5 py-0.5 bg-[#00A3C7]/12 dark:bg-[#68C1D5]/16 text-[10px] font-semibold text-[#005D7B] dark:text-[#68C1D5]"
                              title={`Project Name: ${projectName}`}
                            >
                              <FolderKanban className="h-2.5 w-2.5 shrink-0" />
                              <span className="truncate">{projectName}</span>
                            </div>
                          )}
                          <div className="text-xs font-semibold text-[#00384b] dark:text-[#e6f4f8] leading-snug line-clamp-2">
                            {title}
                          </div>
                          {(item.tid || item.mid) && (
                            <div className="mt-1 text-[10px] font-mono text-[#385360] dark:text-[#a2c7dc] truncate">
                              {item.tid ? `TID: ${item.tid}` : `MID: ${item.mid}`}
                            </div>
                          )}
                          <div className="mt-1 flex items-center gap-1 text-[11px] font-medium text-[#005D7B] dark:text-[#68C1D5]">
                            <UserCheck className="h-3 w-3 shrink-0" />
                            <span className="truncate">{item.zoneLead}</span>
                          </div>
                          <div className="mt-1.5 flex items-center justify-between gap-1">
                            {canEdit ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onToggleStatus(item);
                                }}
                                title={`Click to cycle status → ${getNextScheduleStatus(item.status)}`}
                                aria-label={`Change status from ${item.status || 'Scheduled'} to ${getNextScheduleStatus(item.status)}`}
                                className="cursor-pointer rounded transition-all hover:ring-2 hover:ring-[#00A3C7]/45 dark:hover:ring-[#68C1D5]/45 active:scale-[0.97]"
                              >
                                <StatusBadge status={item.status} compact showCycleIcon />
                              </button>
                            ) : (
                              <StatusBadge status={item.status} compact />
                            )}
                            {item.branchCode && (
                              <span className="text-[10px] font-mono text-[#4a6f7d] dark:text-[#8fbccf] truncate">
                                {item.branchCode}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#0b2334] shadow-2xl border border-[#d6e8ef] dark:border-white/[0.1] overflow-hidden max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-3.5 bg-[#005D7B] text-white shrink-0">
              <div className="flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-[#68C1D5]" />
                <h2 className="text-sm font-semibold">
                  {editingRecord
                    ? canEdit
                      ? 'Edit Project Schedule'
                      : 'Project Schedule Details'
                    : 'Add Project Schedule'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 rounded-lg hover:bg-white/15 transition-colors"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4">
              {(modalDuplicateConflicts.snMatch ||
                modalDuplicateConflicts.tidMatch ||
                modalDuplicateConflicts.midMatch ||
                modalDuplicateConflicts.midTidMismatch.mismatch) && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl bg-amber-50/90 dark:bg-amber-500/18 border border-amber-200/80 dark:border-amber-400/25 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200"
                >
                  <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-300 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    {modalDuplicateConflicts.snMatch && (
                      <p>
                        <strong>Duplicate Serial Number:</strong>{' '}
                        <span className="font-mono">{form.serialNumber}</span> is already in{' '}
                        <strong>
                          {modalDuplicateConflicts.snMatch.merchantOutlet ||
                            modalDuplicateConflicts.snMatch.projectName ||
                            'another schedule'}
                        </strong>
                        .
                      </p>
                    )}
                    {modalDuplicateConflicts.tidMatch && (
                      <p>
                        <strong>Duplicate TID:</strong>{' '}
                        <span className="font-mono">{form.tid}</span> is already in{' '}
                        <strong>
                          {modalDuplicateConflicts.tidMatch.merchantOutlet ||
                            modalDuplicateConflicts.tidMatch.projectName ||
                            'another schedule'}
                        </strong>
                        .
                      </p>
                    )}
                    {modalDuplicateConflicts.midMatch && (
                      <p>
                        <strong>Duplicate MID:</strong>{' '}
                        <span className="font-mono">{form.mid}</span> is already in{' '}
                        <strong>
                          {modalDuplicateConflicts.midMatch.merchantOutlet ||
                            modalDuplicateConflicts.midMatch.projectName ||
                            'another schedule'}
                        </strong>
                        .
                      </p>
                    )}
                    {modalDuplicateConflicts.midTidMismatch.mismatch && (
                      <p>
                        <strong>TID / MID Mismatch:</strong> Last 8 digits of MID (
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

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-[#b7d1e5] mb-1">
                    SERIAL NUMBER
                  </label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={form.serialNumber}
                    onChange={(e) => setForm((f) => ({ ...f, serialNumber: e.target.value }))}
                    placeholder="e.g. SN12345678"
                    className={`w-full rounded-xl px-3 py-2 text-sm font-mono focus:outline-none focus-visible:ring-2 disabled:opacity-60 ${
                      modalDuplicateConflicts.snMatch
                        ? 'bg-amber-50/85 dark:bg-amber-500/16 text-amber-900 dark:text-amber-200 focus-visible:ring-amber-500/40'
                        : 'bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:text-[#e6f1fa] focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-[#00A3C7]/40'
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-[#b7d1e5] mb-1">
                    TID
                  </label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={form.tid}
                    onChange={(e) => setForm((f) => ({ ...f, tid: e.target.value }))}
                    placeholder="e.g. 12345678"
                    className={`w-full rounded-xl px-3 py-2 text-sm font-mono focus:outline-none focus-visible:ring-2 disabled:opacity-60 ${
                      modalDuplicateConflicts.tidMatch || modalDuplicateConflicts.midTidMismatch.mismatch
                        ? 'bg-amber-50/85 dark:bg-amber-500/16 text-amber-900 dark:text-amber-200 focus-visible:ring-amber-500/40'
                        : 'bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:text-[#e6f1fa] focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-[#00A3C7]/40'
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-[#b7d1e5] mb-1">
                    MID
                  </label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={form.mid}
                    onChange={(e) => setForm((f) => ({ ...f, mid: e.target.value }))}
                    placeholder="e.g. 000123456789"
                    className={`w-full rounded-xl px-3 py-2 text-sm font-mono focus:outline-none focus-visible:ring-2 disabled:opacity-60 ${
                      modalDuplicateConflicts.midMatch || modalDuplicateConflicts.midTidMismatch.mismatch
                        ? 'bg-amber-50/85 dark:bg-amber-500/16 text-amber-900 dark:text-amber-200 focus-visible:ring-amber-500/40'
                        : 'bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:text-[#e6f1fa] focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-[#00A3C7]/40'
                    }`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-zinc-700 dark:text-[#b7d1e5] mb-1">
                    MERCHANT OUTLET
                  </label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={form.merchantOutlet}
                    onChange={(e) => setForm((f) => ({ ...f, merchantOutlet: e.target.value }))}
                    placeholder="Enter merchant outlet name"
                    className="w-full rounded-xl bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:text-[#e6f1fa] px-3 py-2 text-sm focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/40 disabled:opacity-60"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-[#b7d1e5] mb-1">
                    LOCATION
                  </label>
                  <input
                    type="text"
                    list="project-schedule-locations"
                    disabled={!canEdit}
                    value={form.location}
                    onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
                    placeholder="e.g. Phnom Penh"
                    className="w-full rounded-xl bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:text-[#e6f1fa] px-3 py-2 text-sm focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/40 disabled:opacity-60"
                  />
                  <datalist id="project-schedule-locations">
                    {LOCATION_PRESETS.map((loc) => (
                      <option key={loc} value={loc} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-[#b7d1e5] mb-1">
                    SCHEDULE DATE <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    disabled={!canEdit}
                    value={form.scheduleDate}
                    onChange={(e) => setForm((f) => ({ ...f, scheduleDate: e.target.value }))}
                    className="w-full rounded-xl bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:text-[#e6f1fa] px-3 py-2 text-sm focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/40 disabled:opacity-60"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-[#b7d1e5] mb-1">
                    ACTION DATE
                  </label>
                  <input
                    type="date"
                    disabled={!canEdit}
                    value={form.actionDate}
                    onChange={(e) => setForm((f) => ({ ...f, actionDate: e.target.value }))}
                    className="w-full rounded-xl bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:text-[#e6f1fa] px-3 py-2 text-sm focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/40 disabled:opacity-60"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-zinc-700 dark:text-[#b7d1e5] mb-1">
                    ADDRESS
                  </label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={form.address}
                    onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                    placeholder="Street, Sangkat, Khan, City/Province"
                    className="w-full rounded-xl bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:text-[#e6f1fa] px-3 py-2 text-sm focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/40 disabled:opacity-60"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-[#b7d1e5] mb-1">
                    PROJECT NAME <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    list="project-schedule-names"
                    required
                    disabled={!canEdit}
                    value={form.projectName}
                    onChange={(e) => setForm((f) => ({ ...f, projectName: e.target.value }))}
                    placeholder="Enter project name"
                    className="w-full rounded-xl bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:text-[#e6f1fa] px-3 py-2 text-sm focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/40 disabled:opacity-60"
                  />
                  <datalist id="project-schedule-names">
                    {projectOptions.map((proj) => (
                      <option key={proj} value={proj} />
                    ))}
                  </datalist>
                </div>

                {/* Zone Lead */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium text-zinc-700 dark:text-[#b7d1e5]">
                      ZONE LEAD <span className="text-red-500">*</span>
                    </label>
                    {canEdit && customZoneLeadMode && zoneLeadOptions.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setCustomZoneLeadMode(false)}
                        className="text-[11px] font-medium text-[#005D7B] dark:text-[#68C1D5]"
                      >
                        Use List
                      </button>
                    )}
                  </div>
                  {customZoneLeadMode || zoneLeadOptions.length === 0 ? (
                    <input
                      type="text"
                      required
                      disabled={!canEdit}
                      value={form.zoneLead}
                      onChange={(e) => setForm((f) => ({ ...f, zoneLead: e.target.value }))}
                      placeholder="Enter Zone Lead name"
                      className="w-full rounded-xl bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:text-[#e6f1fa] px-3 py-2 text-sm focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/40 disabled:opacity-60"
                    />
                  ) : (
                    <select
                      required
                      disabled={!canEdit}
                      value={form.zoneLead}
                      onChange={(e) => {
                        if (e.target.value === '__CUSTOM__') {
                          setCustomZoneLeadMode(true);
                          setForm((f) => ({ ...f, zoneLead: '' }));
                          return;
                        }
                        setForm((f) => ({ ...f, zoneLead: e.target.value }));
                      }}
                      className="w-full rounded-xl bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:text-[#e6f1fa] px-3 py-2 text-sm focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/40 disabled:opacity-60"
                    >
                      <option value="">-- Select Zone Lead --</option>
                      {zoneLeadOptions.map((lead) => (
                        <option key={lead} value={lead}>
                          {lead}
                        </option>
                      ))}
                      <option value="__CUSTOM__">Other / Enter manually...</option>
                    </select>
                  )}
                </div>

                {/* Branch Fields */}
                {canEdit ? (
                  <BranchSelectFields
                    branches={masterLists.branches ?? []}
                    branchCode={form.branchCode}
                    branchName={form.branchName}
                    onChange={(nextCode, nextName) =>
                      setForm((f) => ({ ...f, branchCode: nextCode, branchName: nextName }))
                    }
                  />
                ) : (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 dark:text-[#b7d1e5] mb-1">
                        BRANCH CODE
                      </label>
                      <div className="rounded-xl bg-slate-900/[0.03] dark:bg-white/[0.04] px-3 py-2 text-sm font-mono text-[#002430] dark:text-[#d5e9f3]">
                        {form.branchCode || '—'}
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 dark:text-[#b7d1e5] mb-1">
                        BRANCH NAME
                      </label>
                      <div className="rounded-xl bg-slate-900/[0.03] dark:bg-white/[0.04] px-3 py-2 text-sm text-[#002430] dark:text-[#d5e9f3]">
                        {form.branchName || '—'}
                      </div>
                    </div>
                  </>
                )}

                {/* Assigned Staff (optional, auto-fills branch) */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium text-zinc-700 dark:text-[#b7d1e5]">
                      ASSIGNED STAFF
                    </label>
                    {canEdit && customStaffMode && staffOptions.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setCustomStaffMode(false)}
                        className="text-[11px] font-medium text-[#005D7B] dark:text-[#68C1D5]"
                      >
                        Use List
                      </button>
                    )}
                  </div>
                  {customStaffMode || staffOptions.length === 0 ? (
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={form.assignedStaff}
                      onChange={(e) => setForm((f) => ({ ...f, assignedStaff: e.target.value }))}
                      placeholder="Optional staff name"
                      className="w-full rounded-xl bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:text-[#e6f1fa] px-3 py-2 text-sm focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/40 disabled:opacity-60"
                    />
                  ) : (
                    <select
                      disabled={!canEdit}
                      value={matchedStaffValue}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '__CUSTOM__') {
                          setCustomStaffMode(true);
                          setForm((f) => ({ ...f, assignedStaff: '' }));
                          return;
                        }
                        const found = staffOptions.find((s) => s.name === val);
                        setForm((f) => ({
                          ...f,
                          assignedStaff: val,
                          ...(found && found.branchCode
                            ? {
                                branchCode: found.branchCode,
                                branchName: found.branchName || f.branchName,
                              }
                            : {}),
                        }));
                      }}
                      className="w-full rounded-xl bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:text-[#e6f1fa] px-3 py-2 text-sm focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/40 disabled:opacity-60"
                    >
                      <option value="">-- Optional --</option>
                      {staffOptions.map((s) => (
                        <option key={s.name} value={s.name}>
                          {s.label}
                        </option>
                      ))}
                      <option value="__CUSTOM__">Other / Enter manually...</option>
                    </select>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-[#b7d1e5] mb-1">
                    STATUS
                  </label>
                  <select
                    disabled={!canEdit}
                    value={form.status}
                    onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
                    className="w-full rounded-xl bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:text-[#e6f1fa] px-3 py-2 text-sm focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/40 disabled:opacity-60"
                  >
                    {SCHEDULE_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-zinc-700 dark:text-[#b7d1e5] mb-1">
                    REMARK
                  </label>
                  <textarea
                    rows={2}
                    disabled={!canEdit}
                    value={form.remark}
                    onChange={(e) => setForm((f) => ({ ...f, remark: e.target.value }))}
                    placeholder="Additional notes, schedule details..."
                    className="w-full rounded-xl bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:text-[#e6f1fa] px-3 py-2 text-sm focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/40 disabled:opacity-60"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#e3f0f5] dark:border-white/[0.08]">
                <div>
                  {canEdit && editingRecord && (
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteRecord(editingRecord.id);
                        setModalOpen(false);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/15 transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="px-4 py-2 rounded-xl text-xs font-medium text-[#356373] hover:bg-slate-900/[0.05] dark:text-[#a2c7dc] dark:hover:bg-white/[0.08] transition-colors"
                  >
                    {canEdit ? 'Cancel' : 'Close'}
                  </button>
                  {canEdit && (
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-xl bg-[#005D7B] hover:bg-[#004a63] text-white text-xs font-semibold shadow-sm transition-colors"
                    >
                      {editingRecord ? 'Save Changes' : 'Add Schedule'}
                    </button>
                  )}
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

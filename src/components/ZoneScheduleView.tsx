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

type TimeBandKey = 'full' | 'morning' | 'afternoon';

const TIME_BANDS: ReadonlyArray<{
  key: TimeBandKey;
  label: string;
  sublabel: string;
  midLabel: string;
  preset: string;
  minHeightClass: string;
}> = [
  {
    key: 'full',
    label: 'Full Day',
    sublabel: 'All day',
    midLabel: '',
    preset: TIME_SLOT_PRESETS[0],
    minHeightClass: 'min-h-[88px]',
  },
  {
    key: 'morning',
    label: 'Morning',
    sublabel: '08:30',
    midLabel: '10:15',
    preset: TIME_SLOT_PRESETS[1],
    minHeightClass: 'min-h-[156px]',
  },
  {
    key: 'afternoon',
    label: 'Afternoon',
    sublabel: '13:00',
    midLabel: '15:00',
    preset: TIME_SLOT_PRESETS[2],
    minHeightClass: 'min-h-[156px]',
  },
];

function classifyTimeSlot(timeSlot: string): TimeBandKey {
  const norm = (timeSlot || '').trim().toLowerCase();
  if (!norm || norm.includes('full')) return 'full';
  if (
    norm.includes('morning') ||
    norm.includes('am') ||
    /^0?[789]:|^1[01]:/.test(norm)
  ) {
    return 'morning';
  }
  if (
    norm.includes('afternoon') ||
    norm.includes('pm') ||
    norm.includes('evening') ||
    /^1[2-9]:/.test(norm)
  ) {
    return 'afternoon';
  }
  return 'full';
}

function formatCalendarMonthHeading(weekStart: Date): string {
  const weekEnd = addDays(weekStart, 6);
  const startMonth = weekStart.toLocaleDateString('en-US', { month: 'long' });
  const endMonth = weekEnd.toLocaleDateString('en-US', { month: 'long' });
  const startYear = weekStart.getFullYear();
  const endYear = weekEnd.getFullYear();
  if (startYear !== endYear) {
    return `${weekStart.toLocaleDateString('en-US', { month: 'short' })} ${startYear} – ${weekEnd.toLocaleDateString('en-US', { month: 'short' })} ${endYear}`;
  }
  if (startMonth !== endMonth) {
    return `${weekStart.toLocaleDateString('en-US', { month: 'short' })} – ${weekEnd.toLocaleDateString('en-US', { month: 'short' })} ${endYear}`;
  }
  return `${startMonth} ${endYear}`;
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
    return 'bg-sky-50/90 dark:bg-sky-500/18 text-sky-700 dark:text-sky-300';
  }
  if (norm === 'on hold') {
    return 'bg-amber-50/90 dark:bg-amber-500/18 text-amber-800 dark:text-amber-300';
  }
  return 'bg-orange-50/90 dark:bg-orange-500/18 text-orange-700 dark:text-orange-300';
}

function getStatusDotClasses(status: string): string {
  const norm = (status || '').trim().toLowerCase();
  if (norm === 'completed') return 'bg-emerald-500';
  if (norm === 'in progress') return 'bg-[#00A3C7] dark:bg-[#68C1D5]';
  if (norm === 'on hold') return 'bg-amber-500';
  return 'bg-orange-400';
}

function getStatusBorderClasses(status: string): string {
  const norm = (status || '').trim().toLowerCase();
  if (norm === 'completed') {
    return 'border-l-emerald-500 bg-emerald-50/70 hover:bg-emerald-50 dark:bg-emerald-500/[0.13] dark:hover:bg-emerald-500/[0.2]';
  }
  if (norm === 'in progress') {
    return 'border-l-[#00A3C7] bg-sky-50/80 hover:bg-sky-50 dark:bg-[#68C1D5]/[0.14] dark:hover:bg-[#68C1D5]/[0.22]';
  }
  if (norm === 'on hold') {
    return 'border-l-amber-500 bg-amber-50/75 hover:bg-amber-50 dark:bg-amber-500/[0.14] dark:hover:bg-amber-500/[0.22]';
  }
  return 'border-l-orange-400 bg-orange-50/75 hover:bg-orange-50 dark:bg-orange-500/[0.14] dark:hover:bg-orange-500/[0.22]';
}

function getNextScheduleStatus(status: string): string {
  const order = SCHEDULE_STATUSES;
  const idx = order.findIndex((s) => s.toLowerCase() === (status || '').trim().toLowerCase());
  return order[(idx + 1) % order.length];
}

function getCurrentTimeMarker(): { band: TimeBandKey; percent: number; label: string } | null {
  const now = new Date();
  const minutes = now.getHours() * 60 + now.getMinutes();
  const morningStart = 8 * 60 + 30;
  const morningEnd = 12 * 60;
  const afternoonStart = 13 * 60;
  const afternoonEnd = 17 * 60;
  const label = now.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  if (minutes >= morningStart && minutes <= morningEnd) {
    return {
      band: 'morning',
      percent: ((minutes - morningStart) / (morningEnd - morningStart)) * 100,
      label,
    };
  }
  if (minutes >= afternoonStart && minutes <= afternoonEnd) {
    return {
      band: 'afternoon',
      percent: ((minutes - afternoonStart) / (afternoonEnd - afternoonStart)) * 100,
      label,
    };
  }
  return null;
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
  const [viewMode, setViewMode] = useState<'table' | 'week'>('week');
  const [weekStart, setWeekStart] = useState<Date>(() =>
    getMondayOfWeek(parseIsoLocalDate(todayIso) ?? new Date())
  );
  const [selectedMobileDayIso, setSelectedMobileDayIso] = useState<string>(todayIso);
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
  const [draggedRecordId, setDraggedRecordId] = useState<string | null>(null);
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);

  const handleMoveRecordToSlot = (
    recordId: string,
    targetDateIso: string,
    targetBandKey: TimeBandKey,
    targetTimeSlot: string
  ) => {
    if (!canEdit) return;
    const record = records.find((r) => r.id === recordId);
    if (!record) return;
    const currentDate = (record.scheduleDate || record.actionDate || '').trim();
    const currentBand = classifyTimeSlot(record.timeSlot);
    if (currentDate === targetDateIso && currentBand === targetBandKey) return;
    onSaveRecord(
      {
        scheduleDate: targetDateIso,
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
        zoneName: record.zoneName || record.projectName || '',
        assignedStaff: record.assignedStaff || '',
        timeSlot: targetTimeSlot,
        targetCount: record.targetCount ?? 0,
        status: record.status || 'Scheduled',
        remark: record.remark || '',
      },
      record.id
    );
  };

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
      const items = filteredRecords.filter(
        (r) => (r.scheduleDate || r.actionDate || '').trim() === iso
      );
      const byBand: Record<TimeBandKey, ZoneScheduleRecord[]> = {
        full: [],
        morning: [],
        afternoon: [],
      };
      for (const item of items) {
        byBand[classifyTimeSlot(item.timeSlot)].push(item);
      }
      return {
        index: i,
        dayName: DAY_NAMES[i],
        dayNum: d.getDate(),
        monthShort: d.toLocaleDateString('en-US', { month: 'short' }),
        iso,
        isToday: iso === todayIso,
        isWeekend: i >= 5,
        items,
        byBand,
      };
    });
  }, [weekStart, filteredRecords, todayIso]);

  const weekEventCount = useMemo(
    () => weekDays.reduce((acc, d) => acc + d.items.length, 0),
    [weekDays]
  );

  const activeMobileDay = useMemo(() => {
    return weekDays.find((d) => d.iso === selectedMobileDayIso) ?? weekDays[0];
  }, [weekDays, selectedMobileDayIso]);

  const nearestScheduledWeekStart = useMemo(() => {
    if (weekEventCount > 0) return null;
    const dated = filteredRecords
      .map((r) => parseIsoLocalDate(r.scheduleDate || r.actionDate || ''))
      .filter((d): d is Date => Boolean(d));
    if (dated.length === 0) return null;
    const anchorMs = weekStart.getTime();
    let best = dated[0];
    let bestDiff = Math.abs(dated[0].getTime() - anchorMs);
    for (const d of dated) {
      const diff = Math.abs(d.getTime() - anchorMs);
      if (diff < bestDiff) {
        best = d;
        bestDiff = diff;
      }
    }
    return getMondayOfWeek(best);
  }, [weekEventCount, filteredRecords, weekStart]);

  const currentTimeMarker = useMemo(() => getCurrentTimeMarker(), []);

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
            ? 'text-[#00384b] dark:text-[#bdd5e7] bg-[#f2f9fb] dark:bg-[#68C1D5]/15'
            : 'text-[#385360] text-[#00384b] hover:bg-[#f2f9fb] dark:text-[#9cbcd4] dark:hover:text-white dark:hover:bg-white/10'
        }`}
      >
        {isCopied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
      </button>
    );
  };

  const openCreateModal = (presetDate?: string, presetTimeSlot?: string) => {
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
      timeSlot: presetTimeSlot || TIME_SLOT_PRESETS[0],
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
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#385360] dark:text-[#9cbcd4]">
              Total Records
            </span>
            <CalendarClock className="h-4 w-4 text-[#00384b] dark:text-[#e6f1fa] shrink-0" />
          </div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[#00384b] dark:text-white">
            {counts.total.toLocaleString()}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter((prev) => (prev === 'Scheduled' ? '' : 'Scheduled'))}
          className={`glass-kpi-tile text-left rounded-2xl px-4 py-3.5 transition-all cursor-pointer ${
            statusFilter === 'Scheduled'
              ? 'ring-2 ring-[#00A3C7]/70 dark:ring-[#163a5c]/70'
              : 'hover:opacity-95'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#385360] dark:text-[#9cbcd4]">
              Scheduled
            </span>
            <Clock className="h-4 w-4 text-[#385360] dark:text-[#bdd5e7] shrink-0" />
          </div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[#00384b] dark:text-[#bdd5e7]">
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
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#385360] dark:text-[#9cbcd4]">
              In Progress
            </span>
            <Users className="h-4 w-4 text-[#00384b] dark:text-[#e6f1fa] shrink-0" />
          </div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[#00384b] dark:text-white">
            {counts.inProgress.toLocaleString()}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter((prev) => (prev === 'Completed' ? '' : 'Completed'))}
          className={`glass-kpi-tile text-left rounded-2xl px-4 py-3.5 transition-all cursor-pointer ${
            statusFilter === 'Completed'
              ? 'ring-2 ring-[#00A3C7]/70 dark:ring-[#163a5c]/70'
              : 'hover:opacity-95'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#385360] dark:text-[#9cbcd4]">
              Completed
            </span>
            <CheckCircle2 className="h-4 w-4 text-[#00384b] dark:text-[#bdd5e7] shrink-0" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums text-[#00384b] dark:text-[#bdd5e7]">
              {counts.completed.toLocaleString()}
            </span>
            {counts.onHold > 0 && (
              <span className="text-xs text-[#00384b] dark:text-white tabular-nums">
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
          className="rounded-2xl bg-[#e0f3f8]/90 dark:bg-[#68C1D5]/18 border border-[#cde3ea]/80 dark:border-[#163a5c]/25 px-4 py-3 flex items-start gap-2.5 text-xs text-[#00384b] dark:text-[#bdd5e7]"
        >
          <AlertTriangle className="h-4 w-4 text-[#00384b] dark:text-[#bdd5e7] shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">
              Duplicate or mismatch error detected across {scheduleIssueAnalysis.totalFlaggedRows}{' '}
              schedule row{scheduleIssueAnalysis.totalFlaggedRows === 1 ? '' : 's'}
            </p>
            <p className="text-[#00384b] dark:text-[#bdd5e7] mt-0.5">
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
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#385360] dark:text-[#9cbcd4]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search serial, TID, MID, merchant, project..."
                className="w-full rounded-xl bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:hover:bg-white/[0.09] pl-9 pr-8 py-2 text-sm text-[#00384b] dark:text-white placeholder:text-[#385360] dark:placeholder:text-[#9cbcd4] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/40"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#385360] text-[#00384b] dark:text-[#9cbcd4] dark:hover:text-white"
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
                className="rounded-xl bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:hover:bg-white/[0.09] px-3 py-2 text-sm text-[#00384b] dark:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/40"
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
              className="rounded-xl bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:hover:bg-white/[0.09] px-3 py-2 text-sm text-[#00384b] dark:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/40"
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
              className="rounded-xl bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:hover:bg-white/[0.09] px-3 py-2 text-sm text-[#00384b] dark:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/40"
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
                className="text-xs font-medium text-[#00384b] text-[#00384b] dark:text-[#e6f1fa] dark:hover:text-white px-2 py-1.5"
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
                    : 'text-[#00384b] hover:bg-white/60 dark:text-[#bdd5e7] dark:hover:bg-white/10 dark:hover:text-white'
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
                    : 'text-[#00384b] hover:bg-white/60 dark:text-[#bdd5e7] dark:hover:bg-white/10 dark:hover:text-white'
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
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900/[0.045] hover:bg-slate-900/[0.09] dark:bg-white/[0.07] dark:hover:bg-white/[0.12] px-3 py-2 text-xs font-medium text-[#00384b] dark:text-[#bdd5e7] transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                  CSV
                </button>
                <button
                  type="button"
                  onClick={() => handleExport('xlsx')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900/[0.045] hover:bg-slate-900/[0.09] dark:bg-white/[0.07] dark:hover:bg-white/[0.12] px-3 py-2 text-xs font-medium text-[#00384b] dark:text-[#bdd5e7] transition-colors"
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
                <tr className="bg-[#00A3C7]/12 dark:bg-[#68C1D5]/16 text-[#00384b] dark:text-white border-b border-[#cde3ea] dark:border-white/[0.08]">
                  <th className="px-2.5 py-2 font-semibold whitespace-nowrap w-11">No.</th>
                  <th className="px-2.5 py-2 font-semibold whitespace-nowrap">Schedule Date</th>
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
              <tbody className="divide-y divide-[#cde3ea] dark:divide-white/[0.06]">
                {filteredRecords.length === 0 ? (
                  <tr>
                    <td
                      colSpan={canEdit ? 15 : 14}
                      className="px-4 py-12 text-center"
                    >
                      <div className="mx-auto mb-2.5 h-10 w-10 rounded-xl bg-[#00A3C7]/12 dark:bg-[#68C1D5]/15 flex items-center justify-center text-[#00384b] dark:text-white">
                        <CalendarClock className="h-5 w-5" />
                      </div>
                      <div className="text-sm font-medium text-[#00384b] dark:text-white">
                        {records.length === 0
                          ? 'No project schedules yet'
                          : 'No schedules match the current filters'}
                      </div>
                      <p className="mt-1 text-xs text-[#385360] dark:text-[#9cbcd4]">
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
                            ? 'bg-[#e0f3f8]/75 dark:bg-[#68C1D5]/[0.12] hover:bg-[#e0f3f8]/70 dark:hover:bg-[#68C1D5]/[0.18]'
                            : 'hover:bg-[#f2f9fb] dark:hover:bg-white/[0.04]'
                        }`}
                      >
                        <td className="px-2.5 py-2 tabular-nums text-[#385360] dark:text-[#9cbcd4] whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <span>{idx + 1}</span>
                            {hasIssue && (
                              <AlertTriangle
                                className="h-3.5 w-3.5 text-[#00384b] dark:text-[#bdd5e7] shrink-0"
                                aria-label={rowIssues.join(', ')}
                              />
                            )}
                          </div>
                        </td>
                        <td className="px-2.5 py-2 whitespace-nowrap font-medium text-[#00384b] dark:text-white tabular-nums">
                          {scheduleDate ? formatShortDate(scheduleDate) : '—'}
                        </td>
                        <td className="px-2.5 py-2 whitespace-nowrap">
                          {record.tid ? (
                            <div className="inline-flex items-center gap-1 font-mono text-[#00384b] dark:text-white">
                              <span>{record.tid}</span>
                              {renderCopyButton(`tid-${record.id}`, record.tid, 'TID')}
                            </div>
                          ) : (
                            <span className="text-[#385360] dark:text-[#9cbcd4]">—</span>
                          )}
                        </td>
                        <td className="px-2.5 py-2 whitespace-nowrap">
                          {record.mid ? (
                            <div className="inline-flex items-center gap-1 font-mono text-[#00384b] dark:text-white">
                              <span>{record.mid}</span>
                              {renderCopyButton(`mid-${record.id}`, record.mid, 'MID')}
                            </div>
                          ) : (
                            <span className="text-[#385360] dark:text-[#9cbcd4]">—</span>
                          )}
                        </td>
                        <td className="px-2.5 py-2 font-medium text-[#00384b] dark:text-white whitespace-nowrap">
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
                            <span className="text-[#385360] dark:text-[#9cbcd4]">—</span>
                          )}
                        </td>
                        <td className="px-2.5 py-2 whitespace-nowrap text-[#385360] dark:text-[#bdd5e7]">
                          {record.location || '—'}
                        </td>
                        <td className="px-2.5 py-2 text-zinc-600 dark:text-[#9cbcd4] min-w-[260px] max-w-[380px] whitespace-normal break-words leading-snug">
                          {record.address || '—'}
                        </td>
                        <td className="px-2.5 py-2 whitespace-nowrap font-medium text-[#00384b] dark:text-white">
                          {record.zoneLead || '—'}
                        </td>
                        <td className="px-2.5 py-2 whitespace-nowrap font-mono text-center text-[#385360] dark:text-[#bdd5e7]">
                          {record.branchCode || '—'}
                        </td>
                        <td className="px-2.5 py-2 whitespace-nowrap text-[#385360] dark:text-[#bdd5e7]">
                          {record.branchName || '—'}
                        </td>
                        <td className="px-2.5 py-2 whitespace-nowrap font-medium text-[#00384b] dark:text-white tabular-nums">
                          {actionDate ? formatShortDate(actionDate) : '—'}
                        </td>
                        <td className="px-2.5 py-2 whitespace-nowrap font-medium text-[#00384b] dark:text-white">
                          {projectName || '—'}
                        </td>
                        <td className="px-2.5 py-2 whitespace-nowrap text-center">
                          {canEdit ? (
                            <button
                              type="button"
                              onClick={() => onToggleStatus(record)}
                              title={`Click to cycle status → ${getNextScheduleStatus(record.status)}`}
                              aria-label={`Change status from ${record.status || 'Scheduled'} to ${getNextScheduleStatus(record.status)}`}
                              className="cursor-pointer rounded transition-all hover:ring-2 hover:ring-[#00A3C7]/40 dark:hover:ring-[#00A3C7]/40 active:scale-[0.97]"
                            >
                              <StatusBadge status={record.status} showCycleIcon />
                            </button>
                          ) : (
                            <StatusBadge status={record.status} />
                          )}
                        </td>
                        <td
                          className="px-2.5 py-2 max-w-[220px] truncate text-[#385360] dark:text-[#9cbcd4]"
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
                                  className="px-2 py-1 rounded-md bg-[#005D7B] hover:bg-[#004a63] text-white text-[11px] font-medium"
                                >
                                  Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-1.5 py-1 rounded-md bg-slate-200 dark:bg-white/10 text-[#00384b] dark:text-white text-[11px]"
                                >
                                  No
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEditModal(record)}
                                  className="p-1.5 rounded-lg text-[#00384b] hover:bg-[#f2f9fb] dark:text-[#e6f1fa] dark:hover:bg-white/10 transition-colors"
                                  aria-label="Edit schedule"
                                  title="Edit schedule"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(record.id)}
                                  className="p-1.5 rounded-lg text-[#00384b] hover:bg-[#e0f3f8] dark:text-[#e6f1fa] dark:bg-[#68C1D5]/15 transition-colors"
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
        /* Calendar-Style Week View */
        <div className="glass-surface rounded-2xl overflow-hidden">
          {/* Calendar Header Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-[#d9eaef] dark:border-[#163a5c]/80">
            <div className="flex flex-wrap items-center gap-3 min-w-0">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    const nextStart = addDays(weekStart, -7);
                    setWeekStart(nextStart);
                    setSelectedMobileDayIso(toIsoLocalDate(nextStart));
                  }}
                  className="h-8 w-8 rounded-lg bg-[#f2f9fb] hover:bg-[#e0f3f8] dark:bg-[#061822] dark:hover:bg-[#133250] border border-[#d9eaef] dark:border-[#163a5c] text-[#00384b] dark:text-[#bdd5e7] inline-flex items-center justify-center transition-colors"
                  aria-label="Previous week"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const monday = getMondayOfWeek(parseIsoLocalDate(todayIso) ?? new Date());
                    setWeekStart(monday);
                    setSelectedMobileDayIso(todayIso);
                  }}
                  className="h-8 px-3 rounded-lg bg-[#f2f9fb] hover:bg-[#e0f3f8] dark:bg-[#061822] dark:hover:bg-[#133250] border border-[#d9eaef] dark:border-[#163a5c] text-xs font-semibold text-[#00384b] dark:text-[#e6f1fa] transition-colors"
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const nextStart = addDays(weekStart, 7);
                    setWeekStart(nextStart);
                    setSelectedMobileDayIso(toIsoLocalDate(nextStart));
                  }}
                  className="h-8 w-8 rounded-lg bg-[#f2f9fb] hover:bg-[#e0f3f8] dark:bg-[#061822] dark:hover:bg-[#133250] border border-[#d9eaef] dark:border-[#163a5c] text-[#00384b] dark:text-[#bdd5e7] inline-flex items-center justify-center transition-colors"
                  aria-label="Next week"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <div className="min-w-0">
                <div className="flex flex-wrap items-baseline gap-2">
                  <h2 className="text-base sm:text-lg font-bold tracking-[-0.02em] text-[#00384b] dark:text-white leading-tight">
                    {formatCalendarMonthHeading(weekStart)}
                  </h2>
                  <span className="text-xs font-medium text-[#385360] dark:text-[#9cbcd4] tabular-nums">
                    {formatWeekRangeLabel(weekStart)}
                  </span>
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#385360] dark:text-[#9cbcd4]">
                  <span className="tabular-nums font-medium">
                    {weekEventCount} {weekEventCount === 1 ? 'assignment' : 'assignments'} this week
                  </span>
                  {nearestScheduledWeekStart && (
                    <button
                      type="button"
                      onClick={() => {
                        setWeekStart(nearestScheduledWeekStart);
                        setSelectedMobileDayIso(toIsoLocalDate(nearestScheduledWeekStart));
                      }}
                      className="inline-flex items-center gap-1 font-semibold text-[#005D7B] hover:text-[#00455b] dark:text-[#68C1D5] dark:hover:text-[#9fe0ee] underline underline-offset-2 cursor-pointer"
                    >
                      Jump to nearest scheduled week
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Status Legend */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-[#385360] dark:text-[#9cbcd4]">
              {SCHEDULE_STATUSES.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter((prev) => (prev === st ? '' : st))}
                  className={`inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 transition-colors cursor-pointer ${
                    statusFilter === st
                      ? 'bg-[#00A3C7]/15 dark:bg-[#68C1D5]/20 text-[#00384b] dark:text-white'
                      : 'hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.06]'
                  }`}
                  title={`Filter by ${st}`}
                >
                  <span
                    className={`h-2 w-2 rounded-full shrink-0 ${getStatusDotClasses(st)}`}
                    aria-hidden="true"
                  />
                  <span>{st}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Mobile Compact 7-Day Selector + Day Timeline */}
          <div className="md:hidden p-3.5 space-y-3.5">
            <div className="grid grid-cols-7 gap-1">
              {weekDays.map((day) => {
                const isSelected = activeMobileDay?.iso === day.iso;
                const dotStatuses = Array.from(
                  new Set(day.items.map((it) => (it.status || 'Scheduled').trim()))
                ).slice(0, 3);
                return (
                  <button
                    key={day.iso}
                    type="button"
                    onClick={() => setSelectedMobileDayIso(day.iso)}
                    className={`flex flex-col items-center justify-center py-2 px-1 rounded-xl transition-all ${
                      isSelected
                        ? 'bg-[#005D7B] dark:bg-[#68C1D5] text-white dark:text-[#002430] shadow-sm'
                        : day.isToday
                          ? 'bg-[#e0f3f8] text-[#00384b] dark:bg-[#00A3C7]/25 dark:text-[#e6f1fa]'
                          : 'text-[#385360] dark:text-[#9cbcd4] hover:bg-[#f2f9fb] dark:hover:bg-[#133250]'
                    }`}
                  >
                    <span className="text-[10px] font-semibold uppercase leading-none">
                      {day.dayName.slice(0, 2)}
                    </span>
                    <span
                      className={`mt-1.5 text-xs font-bold tabular-nums leading-none ${
                        isSelected ? '' : 'text-[#00384b] dark:text-[#e6f1fa]'
                      }`}
                    >
                      {day.dayNum}
                    </span>
                    <span className="mt-1.5 flex items-center gap-0.5 h-1.5">
                      {dotStatuses.length > 0 ? (
                        dotStatuses.map((st) => (
                          <span
                            key={st}
                            className={`h-1.5 w-1.5 rounded-full ${
                              isSelected ? 'bg-white dark:bg-[#002430]' : getStatusDotClasses(st)
                            }`}
                            aria-hidden="true"
                          />
                        ))
                      ) : (
                        <span className="h-1.5 w-1.5 rounded-full bg-transparent" aria-hidden="true" />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>

            {activeMobileDay && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 px-0.5">
                  <div className="text-sm font-semibold text-[#00384b] dark:text-white">
                    {activeMobileDay.dayName}, {activeMobileDay.monthShort} {activeMobileDay.dayNum}
                    {activeMobileDay.isToday && (
                      <span className="ml-2 text-[10px] font-bold uppercase tracking-wider text-[#005D7B] dark:text-[#68C1D5]">
                        Today
                      </span>
                    )}
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => openCreateModal(activeMobileDay.iso)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#005D7B] hover:bg-[#004a63] text-white px-2.5 py-1.5 text-[11px] font-semibold"
                    >
                      <Plus className="h-3 w-3" />
                      Add
                    </button>
                  )}
                </div>

                {TIME_BANDS.map((band) => {
                  const bandItems = activeMobileDay.byBand[band.key];
                  return (
                    <div
                      key={band.key}
                      className="rounded-xl border border-[#d9eaef] dark:border-[#163a5c]/80 overflow-hidden bg-white/70 dark:bg-[#061822]/40"
                    >
                      <div className="flex items-center justify-between px-3 py-1.5 bg-[#f2f9fb] dark:bg-[#0b2735]/80 border-b border-[#d9eaef] dark:border-[#163a5c]/70">
                        <span className="text-[11px] font-semibold text-[#00384b] dark:text-[#e6f1fa]">
                          {band.label}{' '}
                          <span className="font-normal text-[#385360] dark:text-[#9cbcd4]">
                            {band.key === 'full'
                              ? '· 08:30–17:00'
                              : band.key === 'morning'
                                ? '· 08:30–12:00'
                                : '· 13:00–17:00'}
                          </span>
                        </span>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => openCreateModal(activeMobileDay.iso, band.preset)}
                            aria-label={`Add ${band.label} schedule on ${activeMobileDay.iso}`}
                            className="p-0.5 rounded text-[#005D7B] hover:bg-[#e0f3f8] dark:text-[#68C1D5] dark:hover:bg-white/10"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="p-2.5 space-y-2">
                        {bandItems.length === 0 ? (
                          <p className="text-[11px] text-[#385360]/75 dark:text-[#9cbcd4]/70 py-1.5 text-center">
                            No events scheduled
                          </p>
                        ) : (
                          bandItems.map((item) => {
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
                                className={`w-full text-left rounded-lg border-l-[3px] p-2.5 cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/45 ${getStatusBorderClasses(
                                  item.status
                                )}`}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0 flex-1">
                                    {projectName && (
                                      <div className="inline-flex max-w-full items-center gap-1 text-[10px] font-semibold text-[#005D7B] dark:text-[#68C1D5] mb-0.5">
                                        <FolderKanban className="h-2.5 w-2.5 shrink-0" />
                                        <span className="truncate">{projectName}</span>
                                      </div>
                                    )}
                                    <div className="text-xs font-semibold text-[#00384b] dark:text-white leading-snug">
                                      {title}
                                    </div>
                                  </div>
                                  {canEdit ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onToggleStatus(item);
                                      }}
                                      title={`Click to cycle status → ${getNextScheduleStatus(item.status)}`}
                                      className="shrink-0 cursor-pointer rounded hover:ring-2 hover:ring-[#00A3C7]/45"
                                    >
                                      <StatusBadge status={item.status} compact showCycleIcon />
                                    </button>
                                  ) : (
                                    <StatusBadge status={item.status} compact />
                                  )}
                                </div>
                                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#385360] dark:text-[#bdd5e7]">
                                  <span className="inline-flex items-center gap-1 font-medium text-[#00384b] dark:text-white">
                                    <UserCheck className="h-3 w-3 shrink-0" />
                                    {item.zoneLead}
                                  </span>
                                  {(item.tid || item.mid) && (
                                    <span className="font-mono text-[10px]">
                                      {item.tid ? `TID: ${item.tid}` : `MID: ${item.mid}`}
                                    </span>
                                  )}
                                  {item.branchCode && (
                                    <span className="font-mono text-[10px]">{item.branchCode}</span>
                                  )}
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Desktop / Tablet Calendar Grid (Time Gutter + 7 Day Columns) */}
          <div className="hidden md:block overflow-x-auto">
            <div className="min-w-[880px]">
              {/* Calendar Day Header Row */}
              <div className="grid grid-cols-[5.5rem_repeat(7,minmax(0,1fr))] border-b border-[#d9eaef] dark:border-[#163a5c]/80 bg-[#f6fbfd] dark:bg-[#0b2735]/70">
                <div className="flex flex-col items-center justify-end pb-2.5 px-2 border-r border-[#d9eaef] dark:border-[#163a5c]/70">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#385360] dark:text-[#9cbcd4]">
                    Slot
                  </span>
                </div>
                {weekDays.map((day, idx) => (
                  <div
                    key={day.iso}
                    className={`group relative flex flex-col items-center pt-3 pb-2.5 px-2 transition-colors ${
                      idx < 6 ? 'border-r border-[#e4f0f4] dark:border-[#163a5c]/60' : ''
                    } ${
                      day.isToday
                        ? 'bg-[#00A3C7]/[0.07] dark:bg-[#68C1D5]/[0.10]'
                        : day.isWeekend
                          ? 'bg-slate-900/[0.018] dark:bg-white/[0.015]'
                          : ''
                    }`}
                  >
                    <span
                      className={`text-[10.5px] font-bold uppercase tracking-[0.08em] ${
                        day.isToday
                          ? 'text-[#005D7B] dark:text-[#68C1D5]'
                          : 'text-[#385360] dark:text-[#9cbcd4]'
                      }`}
                    >
                      {day.dayName}
                    </span>
                    <div
                      className={`mt-1 flex h-9 w-9 items-center justify-center rounded-full text-base font-bold tabular-nums leading-none transition-colors ${
                        day.isToday
                          ? 'bg-[#005D7B] dark:bg-[#68C1D5] text-white dark:text-[#002430] shadow-[0_6px_14px_-6px_rgba(0,93,123,0.55)]'
                          : 'text-[#00384b] dark:text-white'
                      }`}
                    >
                      {day.dayNum}
                    </div>
                    <div className="mt-1.5 flex items-center justify-center gap-1 h-4">
                      {day.items.length > 0 ? (
                        <span className="text-[10px] font-semibold tabular-nums text-[#385360] dark:text-[#9cbcd4]">
                          {day.items.length} {day.items.length === 1 ? 'Case' : 'Cases'}
                        </span>
                      ) : (
                        <span className="text-[10px] text-transparent select-none">0</span>
                      )}
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => openCreateModal(day.iso)}
                        title={`Add schedule on ${day.iso}`}
                        aria-label={`Add schedule on ${day.iso}`}
                        className="absolute top-2 right-2 h-6 w-6 rounded-md inline-flex items-center justify-center text-[#385360] hover:text-[#005D7B] hover:bg-[#e0f3f8] dark:text-[#9cbcd4] dark:hover:text-white dark:hover:bg-white/10 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-all"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* Time-Slot Band Rows */}
              {TIME_BANDS.map((band, bandIdx) => (
                <div
                  key={band.key}
                  className={`grid grid-cols-[5.5rem_repeat(7,minmax(0,1fr))] ${
                    bandIdx < TIME_BANDS.length - 1
                      ? 'border-b border-[#d9eaef] dark:border-[#163a5c]/80'
                      : ''
                  }`}
                >
                  {/* Time Gutter Cell */}
                  <div
                    className={`relative flex flex-col justify-between py-2.5 px-2.5 border-r border-[#d9eaef] dark:border-[#163a5c]/70 ${
                      band.key === 'full'
                        ? 'bg-[#f6fbfd] dark:bg-[#0b2735]/55'
                        : 'bg-white/60 dark:bg-[#082331]/40'
                    }`}
                  >
                    <div className="text-right">
                      <div className="text-[11px] font-semibold text-[#00384b] dark:text-[#e6f1fa] leading-tight">
                        {band.label}
                      </div>
                      <div className="mt-0.5 text-[10px] font-medium tabular-nums text-[#385360] dark:text-[#9cbcd4]">
                        {band.sublabel}
                      </div>
                    </div>
                    {band.midLabel && (
                      <div className="text-right text-[10px] tabular-nums text-[#385360]/65 dark:text-[#9cbcd4]/55">
                        {band.midLabel}
                      </div>
                    )}
                  </div>

                  {/* 7 Day Slot Cells */}
                  {weekDays.map((day, idx) => {
                    const cellItems = day.byBand[band.key];
                    const cellKey = `${band.key}-${day.iso}`;
                    const isDropActive = dropTargetKey === cellKey;
                    const showNowLine =
                      day.isToday &&
                      currentTimeMarker &&
                      currentTimeMarker.band === band.key;
                    return (
                      <div
                        key={cellKey}
                        onClick={() => {
                          if (canEdit && cellItems.length === 0) {
                            openCreateModal(day.iso, band.preset);
                          }
                        }}
                        onDragOver={(e) => {
                          if (!canEdit || !draggedRecordId) return;
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'move';
                          if (dropTargetKey !== cellKey) setDropTargetKey(cellKey);
                        }}
                        onDragLeave={(e) => {
                          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                            setDropTargetKey((prev) => (prev === cellKey ? null : prev));
                          }
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const droppedId =
                            e.dataTransfer.getData('text/plain') || draggedRecordId;
                          setDropTargetKey(null);
                          setDraggedRecordId(null);
                          if (canEdit && droppedId) {
                            handleMoveRecordToSlot(droppedId, day.iso, band.key, band.preset);
                          }
                        }}
                        className={`group/cell relative flex flex-col p-1.5 gap-1.5 ${band.minHeightClass} ${
                          idx < 6 ? 'border-r border-[#e4f0f4] dark:border-[#163a5c]/60' : ''
                        } ${
                          isDropActive
                            ? 'bg-[#e0f3f8]/90 dark:bg-[#68C1D5]/20 ring-2 ring-inset ring-[#00A3C7]/70 dark:ring-[#68C1D5]/70'
                            : day.isToday
                              ? 'bg-[#00A3C7]/[0.04] dark:bg-[#68C1D5]/[0.06]'
                              : day.isWeekend
                                ? 'bg-slate-900/[0.018] dark:bg-white/[0.015]'
                                : 'bg-white/40 dark:bg-transparent'
                        } ${
                          canEdit && cellItems.length === 0 && !isDropActive
                            ? 'cursor-pointer hover:bg-[#f2f9fb]/90 dark:hover:bg-[#68C1D5]/[0.08]'
                            : ''
                        } transition-colors`}
                      >
                        {/* Subtle mid-band horizontal hour rule for Morning & Afternoon */}
                        {band.midLabel && (
                          <div
                            className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-[#e4f0f4] dark:border-white/[0.05]"
                            aria-hidden="true"
                          />
                        )}

                        {/* Current local time indicator line */}
                        {showNowLine && currentTimeMarker && (
                          <div
                            className="pointer-events-none absolute inset-x-0 z-10 flex items-center"
                            style={{ top: `${Math.max(4, Math.min(96, currentTimeMarker.percent))}%` }}
                            aria-hidden="true"
                          >
                            <span className="-ml-1 h-2 w-2 rounded-full bg-[#00A3C7] dark:bg-[#68C1D5] shadow-sm" />
                            <span className="h-[1.5px] flex-1 bg-[#00A3C7] dark:bg-[#68C1D5]" />
                          </div>
                        )}

                        {/* Events */}
                        {cellItems.map((item) => {
                          const title = item.merchantOutlet || item.projectName || item.zoneName;
                          const projectName = (item.projectName || item.zoneName || '').trim();
                          const isDragging = draggedRecordId === item.id;
                          return (
                            <div
                              key={item.id}
                              role="button"
                              tabIndex={0}
                              draggable={canEdit}
                              onDragStart={(e) => {
                                if (!canEdit) return;
                                e.dataTransfer.setData('text/plain', item.id);
                                e.dataTransfer.effectAllowed = 'move';
                                setDraggedRecordId(item.id);
                              }}
                              onDragEnd={() => {
                                setDraggedRecordId(null);
                                setDropTargetKey(null);
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                openEditModal(item);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  openEditModal(item);
                                }
                              }}
                              title={canEdit ? 'Click to edit or drag to move to another day / time slot' : undefined}
                              className={`relative z-[1] w-full text-left rounded-lg border-l-[3px] px-2 py-1.5 shadow-[0_1px_2px_rgba(0,56,75,0.06)] transition-all hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/45 ${
                                canEdit ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
                              } ${isDragging ? 'opacity-45 scale-[0.98]' : ''} ${getStatusBorderClasses(
                                item.status
                              )}`}
                            >
                              {projectName && (
                                <div
                                  className="flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wide text-[#005D7B] dark:text-[#68C1D5] leading-tight mb-0.5"
                                  title={`Project Name: ${projectName}`}
                                >
                                  <FolderKanban className="h-2.5 w-2.5 shrink-0" />
                                  <span className="truncate">{projectName}</span>
                                </div>
                              )}
                              <div className="text-[11.5px] font-semibold text-[#00384b] dark:text-white leading-snug line-clamp-2">
                                {title}
                              </div>
                              {(item.tid || item.mid) && (
                                <div className="mt-0.5 text-[9.5px] font-mono text-[#385360] dark:text-[#bdd5e7] truncate">
                                  {item.tid ? `TID: ${item.tid}` : `MID: ${item.mid}`}
                                </div>
                              )}
                              <div className="mt-1 flex items-center gap-1 text-[10.5px] font-medium text-[#00384b] dark:text-white">
                                <UserCheck className="h-2.5 w-2.5 shrink-0 opacity-75" />
                                <span className="truncate">{item.zoneLead}</span>
                              </div>
                              <div className="mt-1 flex items-center justify-between gap-1">
                                {canEdit ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onToggleStatus(item);
                                    }}
                                    title={`Click to cycle status → ${getNextScheduleStatus(item.status)}`}
                                    aria-label={`Change status from ${item.status || 'Scheduled'} to ${getNextScheduleStatus(item.status)}`}
                                    className="cursor-pointer rounded transition-all hover:ring-2 hover:ring-[#00A3C7]/45 active:scale-[0.97]"
                                  >
                                    <StatusBadge status={item.status} compact showCycleIcon />
                                  </button>
                                ) : (
                                  <StatusBadge status={item.status} compact />
                                )}
                                {item.branchCode && (
                                  <span className="text-[9.5px] font-mono text-[#385360] dark:text-[#9cbcd4] truncate">
                                    {item.branchCode}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}

                        {/* Hover + Add Affordance */}
                        {canEdit && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openCreateModal(day.iso, band.preset);
                            }}
                            aria-label={`Add ${band.label} schedule on ${day.iso}`}
                            className={`relative z-[1] mt-auto inline-flex items-center justify-center gap-1 rounded-md px-1.5 py-1 text-[10.5px] font-semibold text-[#005D7B] dark:text-[#68C1D5] bg-[#e0f3f8]/80 dark:bg-[#68C1D5]/15 hover:bg-[#cdebf4] dark:hover:bg-[#68C1D5]/25 opacity-0 group-hover/cell:opacity-100 focus:opacity-100 transition-opacity ${
                              cellItems.length === 0 ? 'my-auto self-center' : 'w-full'
                            }`}
                          >
                            <Plus className="h-3 w-3" />
                            <span>Add</span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#133250] shadow-2xl border border-[#cde3ea] dark:border-white/[0.1] overflow-hidden max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-3.5 bg-[#005D7B] text-white shrink-0">
              <div className="flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-[#00384b]" />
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
                  className="flex items-start gap-2.5 rounded-xl bg-[#e0f3f8]/90 dark:bg-[#68C1D5]/18 border border-[#cde3ea]/80 dark:border-[#163a5c]/25 px-3.5 py-2.5 text-xs text-[#00384b] dark:text-[#bdd5e7]"
                >
                  <AlertTriangle className="h-4 w-4 text-[#00384b] dark:text-[#bdd5e7] shrink-0 mt-0.5" />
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
                  <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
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
                        ? 'bg-[#e0f3f8]/85 dark:bg-[#68C1D5]/16 text-[#00384b] dark:text-[#bdd5e7] focus-visible:ring-[#00A3C7]/40'
                        : 'bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:text-[#e6f1fa] focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-[#00A3C7]/40'
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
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
                        ? 'bg-[#e0f3f8]/85 dark:bg-[#68C1D5]/16 text-[#00384b] dark:text-[#bdd5e7] focus-visible:ring-[#00A3C7]/40'
                        : 'bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:text-[#e6f1fa] focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-[#00A3C7]/40'
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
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
                        ? 'bg-[#e0f3f8]/85 dark:bg-[#68C1D5]/16 text-[#00384b] dark:text-[#bdd5e7] focus-visible:ring-[#00A3C7]/40'
                        : 'bg-slate-900/[0.045] hover:bg-slate-900/[0.07] dark:bg-white/[0.06] dark:text-[#e6f1fa] focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-[#00A3C7]/40'
                    }`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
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
                  <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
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
                  <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
                    SCHEDULE DATE <span className="text-[#385360]">*</span>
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
                  <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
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
                  <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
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
                  <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
                    PROJECT NAME <span className="text-[#385360]">*</span>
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
                    <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7]">
                      ZONE LEAD <span className="text-[#385360]">*</span>
                    </label>
                    {canEdit && customZoneLeadMode && zoneLeadOptions.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setCustomZoneLeadMode(false)}
                        className="text-[11px] font-medium text-[#00384b] dark:text-white"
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
                      <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
                        BRANCH CODE
                      </label>
                      <div className="rounded-xl bg-slate-900/[0.03] dark:bg-white/[0.04] px-3 py-2 text-sm font-mono text-[#00384b] dark:text-[#bdd5e7]">
                        {form.branchCode || '—'}
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
                        BRANCH NAME
                      </label>
                      <div className="rounded-xl bg-slate-900/[0.03] dark:bg-white/[0.04] px-3 py-2 text-sm text-[#00384b] dark:text-[#bdd5e7]">
                        {form.branchName || '—'}
                      </div>
                    </div>
                  </>
                )}

                {/* Assigned Staff (optional, auto-fills branch) */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7]">
                      ASSIGNED STAFF
                    </label>
                    {canEdit && customStaffMode && staffOptions.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setCustomStaffMode(false)}
                        className="text-[11px] font-medium text-[#00384b] dark:text-white"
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
                  <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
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

                {/* Time Slot */}
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
                    TIME SLOT (Calendar Row)
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {TIME_BANDS.map((band) => {
                      const active = classifyTimeSlot(form.timeSlot) === band.key;
                      return (
                        <button
                          key={band.key}
                          type="button"
                          disabled={!canEdit}
                          onClick={() => setForm((f) => ({ ...f, timeSlot: band.preset }))}
                          className={`flex flex-col items-start rounded-xl px-3 py-2 text-left border transition-all disabled:opacity-60 ${
                            active
                              ? 'bg-[#005D7B] border-[#005D7B] text-white shadow-sm dark:bg-[#68C1D5] dark:border-[#68C1D5] dark:text-[#002430]'
                              : 'bg-slate-900/[0.035] hover:bg-slate-900/[0.07] border-transparent text-[#00384b] dark:bg-white/[0.05] dark:hover:bg-white/[0.09] dark:text-[#e6f1fa]'
                          }`}
                        >
                          <span className="text-xs font-semibold leading-tight">{band.label}</span>
                          <span
                            className={`text-[11px] tabular-nums mt-0.5 ${
                              active ? 'opacity-85' : 'text-[#385360] dark:text-[#9cbcd4]'
                            }`}
                          >
                            {band.key === 'full'
                              ? '08:30–17:00'
                              : band.key === 'morning'
                                ? '08:30–12:00'
                                : '13:00–17:00'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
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

              <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#cde3ea] dark:border-white/[0.08]">
                <div>
                  {canEdit && editingRecord && (
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteRecord(editingRecord.id);
                        setModalOpen(false);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-[#00384b] hover:bg-[#e0f3f8] dark:text-[#e6f1fa] dark:bg-[#68C1D5]/15 transition-colors"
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
                    className="px-4 py-2 rounded-xl text-xs font-medium text-[#385360] hover:bg-slate-900/[0.05] dark:text-[#bdd5e7] dark:hover:bg-white/[0.08] transition-colors"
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

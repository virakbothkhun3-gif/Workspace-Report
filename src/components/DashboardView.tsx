import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Building2,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Download,
  FileCheck2,
  MapPin,
  Plus,
  Radio,
  ScanLine,
  Sparkles,
  TrendingDown,
  TrendingUp,
  UserCheck,
  Zap,
} from 'lucide-react';
import type { AuthUser } from '../../shared/authCrypto';
import {
  ActivityLogEntry,
  InstallerReportRecord,
  LiveTerminal,
  NavSection,
  UatTerminal,
  VendorInfo,
  ZoneScheduleRecord,
} from '../types/pos';
import {
  PeriodFilterValue,
  createDefaultPeriodFilter,
  extractAvailableYears,
  formatPeriodLabel,
  matchesPeriodFilter,
} from '../utils/dateFilter';
import { exportMonthlyReportToFile } from '../utils/excelSync';
import {
  calculateDaysPending,
  getTodayIsoDate,
  normalizeLiveMonthLabel,
} from '../utils/uatHelpers';
import { PeriodFilterControl } from './PeriodFilterControl';

export interface MonthlySummaryRow {
  monthKey: string; // YYYY-MM
  monthLabel: string; // e.g. Dec 2026
  liveTotal: number;
  liveActive: number;
  livePending: number;
  liveInactive: number;
  uatIssued: number;
  uatReturned: number;
  topPosType: string;
  topSystemCompany: string;
  topLocation: string;
}

interface DashboardViewProps {
  uatTerminals: UatTerminal[];
  liveTerminals: LiveTerminal[];
  vendors: VendorInfo[];
  zoneSchedules?: ZoneScheduleRecord[];
  activityLogs?: ActivityLogEntry[];
  installerReports?: InstallerReportRecord[];
  duplicateAlertCount?: number;
  currentUser?: AuthUser;
  canEdit?: boolean;
  canExport?: boolean;
  onOpenScanner?: () => void;
  onOpenNewUat?: () => void;
  onNotifyExport?: (message: string) => void;
  onNavigate: (
    section: NavSection,
    options?: {
      uatFilter?: 'All' | 'Pending > 1 Year' | 'No Install Date' | 'Returned';
      liveMissingCompany?: boolean;
      liveLocation?: string;
      livePosType?: string;
      liveVendor?: string;
      liveYear?: string;
      liveMonth?: string;
      liveInstaller?: string;
      editUatId?: string;
      editLiveId?: string;
    }
  ) => void;
}

const MONTH_ABBRS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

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

const WEEK_DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function resolveMonthKey(isoDate: string | undefined, monthLabel?: string): string {
  const cleanIso = (isoDate ?? '').trim().replace(/\//g, '-');
  const ymd = cleanIso.match(/^(\d{4})-(\d{1,2})/);
  if (ymd) {
    const m = Number(ymd[2]);
    if (m >= 1 && m <= 12) {
      return `${ymd[1]}-${String(m).padStart(2, '0')}`;
    }
  }
  const cleanLabel = (monthLabel ?? '').trim();
  if (cleanLabel) {
    const abbrMatch = cleanLabel.match(/([A-Za-z]{3})[a-z]*[\s\-/]*(\d{2,4})/);
    if (abbrMatch) {
      const num = MONTH_ABBR_TO_NUM[abbrMatch[1].toLowerCase()];
      const rawYear = abbrMatch[2];
      const fullYear = rawYear.length === 2 ? `20${rawYear}` : rawYear;
      if (num) return `${fullYear}-${num}`;
    }
  }
  return 'Unknown';
}

function formatMonthKeyLabel(monthKey: string): string {
  const match = monthKey.match(/^(\d{4})-(\d{2})$/);
  if (!match) return monthKey;
  const idx = Number(match[2]) - 1;
  return `${MONTH_ABBRS[idx] || match[2]} ${match[1]}`;
}

function toTopValue(counts: Map<string, number>): string {
  let bestKey = '—';
  let bestCount = 0;
  counts.forEach((val, key) => {
    if (key && key !== '—' && val > bestCount) {
      bestKey = key;
      bestCount = val;
    }
  });
  return bestKey;
}

function toLocalIso(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getMonday(date: Date): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d;
}

function getGreetingPrefix(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

function formatRelativeTime(iso: string): string {
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso.slice(0, 10);
  const diffMin = Math.round((Date.now() - parsed) / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.round(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(parsed).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

function SegmentedProgressMeter({
  percent,
  tone = 'azure',
  bars = 14,
}: {
  percent: number;
  tone?: 'azure' | 'green' | 'red';
  bars?: number;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  const filled = Math.round((clamped / 100) * bars);
  const activeColor =
    tone === 'green'
      ? 'bg-emerald-500'
      : tone === 'red'
        ? 'bg-red-500'
        : 'bg-[#00A3C7] dark:bg-[#68C1D5]';

  return (
    <div
      className="flex items-end gap-[3px] h-4"
      role="progressbar"
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      {Array.from({ length: bars }).map((_, idx) => {
        const isActive = idx < filled;
        const heightPx = 9 + ((idx * 3) % 7);
        return (
          <span
            key={idx}
            className={`w-[3px] rounded-full transition-colors duration-200 ${
              isActive ? activeColor : 'bg-[#cde3ea] dark:bg-[#163a5c]'
            }`}
            style={{ height: `${heightPx}px` }}
          />
        );
      })}
    </div>
  );
}

export function DashboardView({
  uatTerminals,
  liveTerminals,
  vendors,
  zoneSchedules = [],
  activityLogs = [],
  installerReports = [],
  duplicateAlertCount = 0,
  currentUser,
  canEdit = true,
  canExport = true,
  onOpenScanner,
  onOpenNewUat,
  onNotifyExport,
  onNavigate,
}: DashboardViewProps) {
  const todayIso = useMemo(() => getTodayIsoDate(), []);
  const [periodFilter, setPeriodFilter] = useState<PeriodFilterValue>(() =>
    createDefaultPeriodFilter()
  );

  const availableYears = useMemo(() => {
    const yrs = extractAvailableYears([
      ...liveTerminals.map((r) => r.integratedDate || r.month),
      ...uatTerminals.map((r) => r.installDate),
    ]);
    return yrs.length > 0 ? yrs : [String(new Date().getFullYear())];
  }, [liveTerminals, uatTerminals]);

  const [chartYear, setChartYear] = useState<string>(() => {
    const current = String(new Date().getFullYear());
    return availableYears.includes(current)
      ? current
      : availableYears[0] || current;
  });

  const activeChartYear = useMemo(() => {
    if (periodFilter.mode === 'year' && periodFilter.year) return periodFilter.year;
    if (periodFilter.mode === 'month' && periodFilter.month) return periodFilter.month.slice(0, 4);
    if (availableYears.includes(chartYear)) return chartYear;
    return availableYears[0] || String(new Date().getFullYear());
  }, [periodFilter, chartYear, availableYears]);

  const [hoveredMonthIdx, setHoveredMonthIdx] = useState<number | null>(null);
  const [selectedMonthIdx, setSelectedMonthIdx] = useState<number>(() =>
    new Date().getMonth()
  );

  // Calendar week state
  const [weekAnchor, setWeekAnchor] = useState<Date>(() => getMonday(new Date()));
  const [selectedDateIso, setSelectedDateIso] = useState<string>(todayIso);

  const scopedLive = useMemo(
    () =>
      liveTerminals.filter((row) =>
        matchesPeriodFilter(row.integratedDate, periodFilter, row.month)
      ),
    [liveTerminals, periodFilter]
  );

  const scopedUat = useMemo(
    () =>
      uatTerminals.filter((row) =>
        matchesPeriodFilter(row.installDate, periodFilter)
      ),
    [uatTerminals, periodFilter]
  );

  const scopedInstaller = useMemo(
    () =>
      installerReports.filter((row) =>
        matchesPeriodFilter(row.installDate, periodFilter)
      ),
    [installerReports, periodFilter]
  );

  const periodLabel = useMemo(
    () => formatPeriodLabel(periodFilter),
    [periodFilter]
  );

  // Core KPI metrics
  const metrics = useMemo(() => {
    const liveTotal = scopedLive.length;
    const liveActive = scopedLive.filter((r) => {
      const s = (r.status || '').toLowerCase();
      return s.includes('active') || s.includes('live') || s === '';
    }).length;
    const livePending = scopedLive.filter((r) =>
      (r.status || '').toLowerCase().includes('pending')
    ).length;
    const activeRate = liveTotal > 0 ? Math.round((liveActive / liveTotal) * 100) : 0;

    const uatTotal = scopedUat.length;
    const uatReturned = scopedUat.filter(
      (r) =>
        Boolean(r.returnDate) ||
        (r.posTestStatus || '').toLowerCase().includes('return')
    ).length;
    const uatOpen = Math.max(0, uatTotal - uatReturned);
    const uatOverdue = scopedUat.filter((r) => {
      if (r.returnDate || (r.posTestStatus || '').toLowerCase().includes('return')) {
        return false;
      }
      const days = calculateDaysPending(r.installDate, todayIso);
      return days !== null && days > 365;
    }).length;
    const uatOverduePct = uatOpen > 0 ? Math.round((uatOverdue / uatOpen) * 100) : 0;

    const vendorTotal = vendors.length;
    const liveSystemSet = new Set(
      scopedLive.map((r) => (r.systemCompany || '').trim().toLowerCase()).filter(Boolean)
    );
    const vendorActiveCount = vendors.filter((v) =>
      liveSystemSet.has((v.vendorName || '').trim().toLowerCase())
    ).length;
    const vendorActivePct =
      vendorTotal > 0 ? Math.round((vendorActiveCount / vendorTotal) * 100) : 0;

    const holdCount = installerReports.filter(
      (r) => (r.merchantStatus || '').trim().toUpperCase() === 'HOLD'
    ).length;
    const installerTotal = scopedInstaller.length;
    const installerHoldCount = scopedInstaller.filter(
      (r) => (r.merchantStatus || '').trim().toUpperCase() === 'HOLD'
    ).length;
    const installerReplaceCount = scopedInstaller.filter(
      (r) =>
        (r.merchantStatus || '').trim().toUpperCase() === 'REPLACE' ||
        (r.installType || '').trim().toLowerCase().includes('replace')
    ).length;
    const installerNewCount = scopedInstaller.filter(
      (r) => (r.merchantStatus || '').trim().toUpperCase() === 'NEW'
    ).length;
    const installerNewPct =
      installerTotal > 0 ? Math.round((installerNewCount / installerTotal) * 100) : 0;
    const installerActivePct =
      installerTotal > 0
        ? Math.round(((installerTotal - installerHoldCount) / installerTotal) * 100)
        : 100;
    const alertTotal = uatOverdue + duplicateAlertCount + holdCount;
    const healthPct =
      liveTotal + uatOpen > 0
        ? Math.max(
            0,
            Math.round(
              100 -
                ((uatOverdue + duplicateAlertCount + livePending) /
                  (liveTotal + uatOpen)) *
                  100
            )
          )
        : 100;

    return {
      liveTotal,
      liveActive,
      livePending,
      activeRate,
      uatTotal,
      uatOpen,
      uatReturned,
      uatOverdue,
      uatOverduePct,
      vendorTotal,
      vendorActiveCount,
      vendorActivePct,
      holdCount,
      installerTotal,
      installerHoldCount,
      installerReplaceCount,
      installerNewPct,
      installerActivePct,
      alertTotal,
      healthPct,
    };
  }, [
    scopedLive,
    scopedUat,
    scopedInstaller,
    vendors,
    installerReports,
    duplicateAlertCount,
    todayIso,
  ]);

  // Monthly summary aggregation for export & chart
  const monthlyRows = useMemo<MonthlySummaryRow[]>(() => {
    const buckets = new Map<
      string,
      {
        liveTotal: number;
        liveActive: number;
        livePending: number;
        liveInactive: number;
        uatIssued: number;
        uatReturned: number;
        posTypeCounts: Map<string, number>;
        companyCounts: Map<string, number>;
        locationCounts: Map<string, number>;
      }
    >();

    const ensureBucket = (key: string) => {
      let existing = buckets.get(key);
      if (!existing) {
        existing = {
          liveTotal: 0,
          liveActive: 0,
          livePending: 0,
          liveInactive: 0,
          uatIssued: 0,
          uatReturned: 0,
          posTypeCounts: new Map(),
          companyCounts: new Map(),
          locationCounts: new Map(),
        };
        buckets.set(key, existing);
      }
      return existing;
    };

    scopedLive.forEach((row) => {
      const normalized = normalizeLiveMonthLabel(row.month, row.integratedDate);
      const key = resolveMonthKey(row.integratedDate, normalized || row.month);
      const b = ensureBucket(key);
      b.liveTotal += 1;
      const st = (row.status || '').toLowerCase();
      if (st.includes('inactive') || st.includes('close')) b.liveInactive += 1;
      else if (st.includes('pending')) b.livePending += 1;
      else b.liveActive += 1;

      if (row.posType) {
        b.posTypeCounts.set(
          row.posType,
          (b.posTypeCounts.get(row.posType) || 0) + 1
        );
      }
      if (row.systemCompany) {
        b.companyCounts.set(
          row.systemCompany,
          (b.companyCounts.get(row.systemCompany) || 0) + 1
        );
      }
      if (row.location) {
        b.locationCounts.set(
          row.location,
          (b.locationCounts.get(row.location) || 0) + 1
        );
      }
    });

    scopedUat.forEach((row) => {
      const key = resolveMonthKey(row.installDate);
      const b = ensureBucket(key);
      b.uatIssued += 1;
      if (
        row.returnDate ||
        (row.posTestStatus || '').toLowerCase().includes('return')
      ) {
        b.uatReturned += 1;
      }
    });

    return Array.from(buckets.entries())
      .filter(([key]) => key !== 'Unknown')
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([monthKey, b]) => ({
        monthKey,
        monthLabel: formatMonthKeyLabel(monthKey),
        liveTotal: b.liveTotal,
        liveActive: b.liveActive,
        livePending: b.livePending,
        liveInactive: b.liveInactive,
        uatIssued: b.uatIssued,
        uatReturned: b.uatReturned,
        topPosType: toTopValue(b.posTypeCounts),
        topSystemCompany: toTopValue(b.companyCounts),
        topLocation: toTopValue(b.locationCounts),
      }));
  }, [scopedLive, scopedUat]);

  // 12-month bar chart dataset for activeChartYear
  const chartBars = useMemo(() => {
    const data = MONTH_ABBRS.map((label, idx) => ({
      idx,
      label,
      monthKey: `${activeChartYear}-${String(idx + 1).padStart(2, '0')}`,
      liveTotal: 0,
      liveActive: 0,
      uatIssued: 0,
    }));

    liveTerminals.forEach((row) => {
      const key = resolveMonthKey(row.integratedDate, row.month);
      const m = key.match(/^(\d{4})-(\d{2})$/);
      if (!m || m[1] !== activeChartYear) return;
      const idx = Number(m[2]) - 1;
      if (idx < 0 || idx > 11) return;
      data[idx].liveTotal += 1;
      const st = (row.status || '').toLowerCase();
      if (!st.includes('pending') && !st.includes('inactive')) {
        data[idx].liveActive += 1;
      }
    });

    uatTerminals.forEach((row) => {
      const key = resolveMonthKey(row.installDate);
      const m = key.match(/^(\d{4})-(\d{2})$/);
      if (!m || m[1] !== activeChartYear) return;
      const idx = Number(m[2]) - 1;
      if (idx >= 0 && idx <= 11) data[idx].uatIssued += 1;
    });

    const maxVal = Math.max(
      ...data.map((d) => d.liveTotal),
      1
    );
    const totalYear = data.reduce((sum, d) => sum + d.liveTotal, 0);
    const peakIdx = data.reduce(
      (best, curr, idx) => (curr.liveTotal > data[best].liveTotal ? idx : best),
      0
    );

    return { data, maxVal, totalYear, peakIdx };
  }, [liveTerminals, uatTerminals, activeChartYear]);

  const activeBarIdx = useMemo(() => {
    if (hoveredMonthIdx !== null) return hoveredMonthIdx;
    if (chartBars.data[selectedMonthIdx]?.liveTotal > 0) return selectedMonthIdx;
    return chartBars.peakIdx;
  }, [hoveredMonthIdx, selectedMonthIdx, chartBars]);

  const activeBar = chartBars.data[activeBarIdx] || chartBars.data[0];

  // Recent Projects summary card (from real zoneSchedules, fallback to top vendors)
  const recentProjects = useMemo(() => {
    if (zoneSchedules.length > 0) {
      return [...zoneSchedules]
        .sort((a, b) =>
          (b.scheduleDate || b.actionDate || '').localeCompare(
            a.scheduleDate || a.actionDate || ''
          )
        )
        .slice(0, 4)
        .map((s) => {
          const st = (s.status || 'Scheduled').toLowerCase();
          const tone: 'green' | 'azure' | 'red' = st.includes('complete')
            ? 'green'
            : st.includes('hold') || st.includes('delay') || st.includes('cancel')
              ? 'red'
              : 'azure';
          return {
            id: s.id,
            title: s.projectName || s.zoneName || s.merchantOutlet || 'POS Project',
            subtitle: s.merchantOutlet || s.zoneLead || s.branchName || 'Field rollout',
            date: s.scheduleDate || s.actionDate || 'TBD',
            status: s.status || 'Scheduled',
            tone,
            targetSection: 'zoneSchedule' as NavSection,
            vendorName: undefined as string | undefined,
          };
        });
    }

    const vendorMap = new Map<string, number>();
    scopedLive.forEach((l) => {
      const name = (l.systemCompany || '').trim();
      if (name) vendorMap.set(name, (vendorMap.get(name) || 0) + 1);
    });
    return Array.from(vendorMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([name, count], idx) => ({
        id: `vendor-${idx}`,
        title: name,
        subtitle: `${count.toLocaleString()} live terminals`,
        date: periodLabel,
        status: 'Active',
        tone: 'green' as const,
        targetSection: 'live' as NavSection,
        vendorName: name,
      }));
  }, [zoneSchedules, scopedLive, periodLabel]);

  // Recent Activity summary card (from real activityLogs, fallback to recent live/UAT)
  const recentActivity = useMemo(() => {
    if (activityLogs.length > 0) {
      return [...activityLogs]
        .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''))
        .slice(0, 4)
        .map((log) => ({
          id: log.id,
          title: log.summary || `${log.action} ${log.target}`.trim(),
          meta: `${log.userName || log.username} · ${log.section}`,
          time: formatRelativeTime(log.timestamp),
          kind: log.action === 'deleted' ? 'alert' : log.section === 'live' ? 'live' : 'uat',
        }));
    }

    const fallback: Array<{
      id: string;
      title: string;
      meta: string;
      time: string;
      kind: 'live' | 'uat' | 'alert';
    }> = [];

    scopedLive.slice(0, 2).forEach((l) => {
      fallback.push({
        id: `live-${l.id}`,
        title: `Live terminal ${l.outletName || l.tid || l.mid || ''}`.trim(),
        meta: `${l.systemCompany || 'POS'} · ${l.location || 'Field'}`,
        time: l.integratedDate || l.month || 'Active',
        kind: 'live',
      });
    });

    scopedUat.slice(0, 2).forEach((u) => {
      fallback.push({
        id: `uat-${u.id}`,
        title: `UAT ${u.systemName || u.terminalName || 'Terminal'} (${u.serialNumber || u.posTestStatus || 'Open'})`,
        meta: `${u.posType || 'Device'} · ${u.posTestStatus || 'Pending'}`,
        time: u.installDate || 'Open',
        kind: 'uat',
      });
    });

    return fallback.slice(0, 4);
  }, [activityLogs, scopedLive, scopedUat]);

  // Horizontal 7-day week selector
  const weekDays = useMemo(() => {
    const scheduleCounts = new Map<string, number>();
    zoneSchedules.forEach((s) => {
      const d = (s.scheduleDate || s.actionDate || '').slice(0, 10);
      if (d) scheduleCounts.set(d, (scheduleCounts.get(d) || 0) + 1);
    });

    return Array.from({ length: 7 }).map((_, i) => {
      const d = new Date(
        weekAnchor.getFullYear(),
        weekAnchor.getMonth(),
        weekAnchor.getDate() + i
      );
      const iso = toLocalIso(d);
      return {
        iso,
        dayName: WEEK_DAY_LABELS[i],
        dayNum: d.getDate(),
        count: scheduleCounts.get(iso) || 0,
        isToday: iso === todayIso,
      };
    });
  }, [weekAnchor, zoneSchedules, todayIso]);

  const weekMonthLabel = useMemo(
    () =>
      weekAnchor.toLocaleDateString('en-US', {
        month: 'long',
        year: 'numeric',
      }),
    [weekAnchor]
  );

  const selectedDaySchedules = useMemo(() => {
    const exact = zoneSchedules.filter(
      (s) => (s.scheduleDate || s.actionDate || '').slice(0, 10) === selectedDateIso
    );
    if (exact.length > 0) {
      return { isExact: true, items: exact.slice(0, 4) };
    }
    const upcoming = [...zoneSchedules]
      .filter((s) => (s.scheduleDate || s.actionDate || '').slice(0, 10) >= todayIso)
      .sort((a, b) =>
        (a.scheduleDate || a.actionDate || '').localeCompare(
          b.scheduleDate || b.actionDate || ''
        )
      )
      .slice(0, 4);
    if (upcoming.length > 0) {
      return { isExact: false, items: upcoming };
    }
    return { isExact: false, items: zoneSchedules.slice(0, 4) };
  }, [zoneSchedules, selectedDateIso, todayIso]);

  const firstName = useMemo(() => {
    const full = (currentUser?.name || '').trim();
    if (!full) return 'Team';
    return full.split(/\s+/)[0];
  }, [currentUser]);

  const formattedToday = useMemo(
    () =>
      new Date().toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }),
    []
  );

  const handleExportMonthly = () => {
    if (!canExport) return;
    exportMonthlyReportToFile(monthlyRows, 'xlsx');
    onNotifyExport?.(`Exported ${monthlyRows.length} monthly summary rows.`);
  };

  return (
    <div className="space-y-4 lg:space-y-5">
      {/* Greeting Banner */}
      <div className="hero-mesh rounded-2xl px-4 py-4 sm:px-6 sm:py-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3.5">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.025em] text-[#00384b] dark:text-[#e6f1fa] leading-tight">
            {getGreetingPrefix()}, {firstName}
          </h1>
          <p className="text-[12.5px] font-medium text-[#385360] dark:text-[#9cbcd4] mt-0.5">
            {formattedToday} · POS operations snapshot for {periodLabel}.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <PeriodFilterControl
            value={periodFilter}
            onChange={setPeriodFilter}
            availableYears={availableYears}
            compact
          />
          {canExport && (
            <button
              type="button"
              onClick={handleExportMonthly}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#005D7B] hover:bg-[#004a63] dark:bg-[#68C1D5] dark:hover:bg-[#82d0e2] text-xs font-semibold text-white dark:text-[#002430] transition-colors whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Monthly Report
            </button>
          )}
        </div>
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 items-start">
        {/* LEFT / CENTER COLUMN */}
        <div className="lg:col-span-8 space-y-4 lg:space-y-5 min-w-0">
          {/* 4-Column Row of KPI Stat Cards */}
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-3.5 lg:gap-4">
            {/* KPI 1: Live Terminals */}
            <button
              type="button"
              onClick={() => onNavigate('live')}
              className="group text-left glass-kpi-tile rounded-2xl p-4 sm:p-[1.125rem] transition-all"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-semibold text-[#385360] dark:text-[#9cbcd4] truncate">
                  Live Terminals
                </span>
                <span className="h-8 w-8 rounded-xl bg-[#e0f3f8] dark:bg-[#68C1D5]/20 text-[#005D7B] dark:text-[#68C1D5] inline-flex items-center justify-center shrink-0">
                  <Radio className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-2.5 flex items-baseline justify-between gap-2">
                <span className="text-2xl font-bold tracking-[-0.03em] text-[#00384b] dark:text-[#e6f1fa] tabular-nums leading-none">
                  {metrics.liveTotal.toLocaleString()}
                </span>
                <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 tabular-nums shrink-0">
                  <TrendingUp className="h-3.5 w-3.5" />
                  {metrics.activeRate}%
                </span>
              </div>
              <div className="mt-3 flex items-center justify-between gap-2">
                <SegmentedProgressMeter percent={metrics.activeRate} tone="azure" />
                <ArrowUpRight className="h-3.5 w-3.5 text-[#385360] dark:text-[#9cbcd4] group-hover:text-[#00A3C7] dark:group-hover:text-[#68C1D5] transition-colors shrink-0" />
              </div>
            </button>

            {/* KPI 2: Open UAT */}
            <button
              type="button"
              onClick={() => onNavigate('uat', { uatFilter: 'All' })}
              className="group text-left glass-kpi-tile rounded-2xl p-4 sm:p-[1.125rem] transition-all"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-semibold text-[#385360] dark:text-[#9cbcd4] truncate">
                  Open UAT
                </span>
                <span className="h-8 w-8 rounded-xl bg-[#e0f3f8] dark:bg-[#68C1D5]/20 text-[#005D7B] dark:text-[#68C1D5] inline-flex items-center justify-center shrink-0">
                  <ClipboardCheck className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-2.5 flex items-baseline justify-between gap-2">
                <span className="text-2xl font-bold tracking-[-0.03em] text-[#00384b] dark:text-[#e6f1fa] tabular-nums leading-none">
                  {metrics.uatOpen.toLocaleString()}
                </span>
                <span
                  className={`inline-flex items-center gap-0.5 text-[11px] font-bold tabular-nums shrink-0 ${
                    metrics.uatOverdue > 0
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {metrics.uatOverdue > 0 ? (
                    <TrendingDown className="h-3.5 w-3.5" />
                  ) : (
                    <TrendingUp className="h-3.5 w-3.5" />
                  )}
                  {metrics.uatOverdue > 0
                    ? `${metrics.uatOverduePct}% >1Y`
                    : `${metrics.uatReturned} ret`}
                </span>
              </div>
              <div className="mt-3 flex items-center justify-between gap-2">
                <SegmentedProgressMeter
                  percent={
                    metrics.uatTotal > 0
                      ? ((metrics.uatTotal - metrics.uatOverdue) / metrics.uatTotal) * 100
                      : 100
                  }
                  tone={metrics.uatOverdue > 0 ? 'red' : 'green'}
                />
                <ArrowUpRight className="h-3.5 w-3.5 text-[#385360] dark:text-[#9cbcd4] group-hover:text-[#00A3C7] dark:group-hover:text-[#68C1D5] transition-colors shrink-0" />
              </div>
            </button>

            {/* KPI 3: Partner Vendors */}
            <button
              type="button"
              onClick={() => onNavigate('vendors')}
              className="group text-left glass-kpi-tile rounded-2xl p-4 sm:p-[1.125rem] transition-all"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-semibold text-[#385360] dark:text-[#9cbcd4] truncate">
                  Active Vendors
                </span>
                <span className="h-8 w-8 rounded-xl bg-[#e0f3f8] dark:bg-[#68C1D5]/20 text-[#005D7B] dark:text-[#68C1D5] inline-flex items-center justify-center shrink-0">
                  <Building2 className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-2.5 flex items-baseline justify-between gap-2">
                <span className="text-2xl font-bold tracking-[-0.03em] text-[#00384b] dark:text-[#e6f1fa] tabular-nums leading-none">
                  {metrics.vendorTotal.toLocaleString()}
                </span>
                <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 tabular-nums shrink-0">
                  <TrendingUp className="h-3.5 w-3.5" />
                  {metrics.vendorActivePct}%
                </span>
              </div>
              <div className="mt-3 flex items-center justify-between gap-2">
                <SegmentedProgressMeter percent={metrics.vendorActivePct} tone="green" />
                <ArrowUpRight className="h-3.5 w-3.5 text-[#385360] dark:text-[#9cbcd4] group-hover:text-[#00A3C7] dark:group-hover:text-[#68C1D5] transition-colors shrink-0" />
              </div>
            </button>

            {/* KPI 4: POS Installation Log */}
            <button
              type="button"
              onClick={() => onNavigate('monthlyInstaller')}
              className="group text-left glass-kpi-tile rounded-2xl p-4 sm:p-[1.125rem] transition-all"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-semibold text-[#385360] dark:text-[#9cbcd4] truncate">
                  POS Installation Log
                </span>
                <span className="h-8 w-8 rounded-xl bg-[#e0f3f8] dark:bg-[#68C1D5]/20 text-[#005D7B] dark:text-[#68C1D5] inline-flex items-center justify-center shrink-0">
                  <ClipboardList className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-2.5 flex items-baseline justify-between gap-2">
                <span className="text-2xl font-bold tracking-[-0.03em] text-[#00384b] dark:text-[#e6f1fa] tabular-nums leading-none">
                  {metrics.installerTotal.toLocaleString()}
                </span>
                <span
                  className={`inline-flex items-center gap-0.5 text-[11px] font-bold tabular-nums shrink-0 ${
                    metrics.installerHoldCount > 0
                      ? 'text-red-600 dark:text-red-400'
                      : metrics.installerReplaceCount > 0
                        ? 'text-orange-600 dark:text-orange-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {metrics.installerHoldCount > 0
                    ? `${metrics.installerHoldCount} hold`
                    : metrics.installerReplaceCount > 0
                      ? `${metrics.installerReplaceCount} replace`
                      : `${metrics.installerNewPct}% new`}
                </span>
              </div>
              <div className="mt-3 flex items-center justify-between gap-2">
                <SegmentedProgressMeter
                  percent={metrics.installerActivePct}
                  tone={metrics.installerHoldCount > 0 ? 'red' : 'azure'}
                />
                <ArrowUpRight className="h-3.5 w-3.5 text-[#385360] dark:text-[#9cbcd4] group-hover:text-[#00A3C7] dark:group-hover:text-[#68C1D5] transition-colors shrink-0" />
              </div>
            </button>
          </div>

          {/* Monthly Deployment Chart Card */}
          <div className="glass-surface rounded-2xl p-4 sm:p-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
              <div>
                <h2 className="text-[15.5px] font-bold text-[#00384b] dark:text-[#e6f1fa] tracking-[-0.015em]">
                  Deployment Velocity
                </h2>
                <p className="text-xs font-medium text-[#385360] dark:text-[#9cbcd4] mt-0.5">
                  <span className="font-bold text-[#00384b] dark:text-[#e6f1fa] tabular-nums">
                    {chartBars.totalYear.toLocaleString()}
                  </span>{' '}
                  live terminals deployed in {activeChartYear}
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {availableYears.length > 1 && periodFilter.mode === 'all' && (
                  <div className="inline-flex items-center p-0.5 rounded-xl bg-[#f2f9fb] dark:bg-[#061822] border border-[#cde3ea] dark:border-[#163a5c]">
                    {availableYears.slice(0, 3).map((yr) => (
                      <button
                        key={yr}
                        type="button"
                        onClick={() => setChartYear(yr)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold tabular-nums transition-colors ${
                          activeChartYear === yr
                            ? 'bg-[#005D7B] text-white dark:bg-[#68C1D5] dark:text-[#002430]'
                            : 'text-[#385360] dark:text-[#9cbcd4] hover:text-[#00384b] dark:hover:text-white'
                        }`}
                      >
                        {yr}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Chart Plot Area */}
            <div className="relative pt-14 pb-2">
              <div className="grid grid-cols-12 gap-1.5 sm:gap-2.5 2xl:gap-3.5 items-end dashboard-chart-plot">
                {chartBars.data.map((bar) => {
                  const isHighlighted = bar.idx === activeBarIdx;
                  const heightPct =
                    bar.liveTotal > 0
                      ? Math.max(18, Math.round((bar.liveTotal / chartBars.maxVal) * 100))
                      : 10;

                  return (
                    <div
                      key={bar.monthKey}
                      className="relative flex flex-col items-center justify-end h-full group cursor-pointer"
                      onMouseEnter={() => setHoveredMonthIdx(bar.idx)}
                      onMouseLeave={() => setHoveredMonthIdx(null)}
                      onClick={() => {
                        setSelectedMonthIdx(bar.idx);
                        if (bar.liveTotal > 0) {
                          onNavigate('live', {
                            liveYear: String(activeChartYear),
                            liveMonth: bar.label,
                          });
                        }
                      }}
                      title={`${bar.label} ${activeChartYear}: ${bar.liveTotal} live, ${bar.uatIssued} UAT issued`}
                    >
                      {/* Floating Tooltip on Highlighted Bar */}
                      {isHighlighted && (
                        <div className="pointer-events-none absolute -top-12 left-1/2 -translate-x-1/2 z-20 whitespace-nowrap">
                          <div className="rounded-lg bg-[#005D7B] dark:bg-[#68C1D5] text-white dark:text-[#002430] px-2.5 py-1.5 shadow-[0_8px_20px_-6px_rgba(0,93,123,0.45)] text-center">
                            <div className="text-[11px] font-bold tabular-nums leading-none">
                              {bar.liveTotal.toLocaleString()} live
                            </div>
                            <div className="text-[9.5px] font-medium opacity-85 tabular-nums leading-tight mt-0.5">
                              {bar.label} · {bar.uatIssued} UAT
                            </div>
                          </div>
                          <div className="mx-auto w-2 h-2 bg-[#005D7B] dark:bg-[#68C1D5] rotate-45 -mt-1 rounded-[1px]" />
                        </div>
                      )}

                      {/* Top Dot Marker */}
                      <span
                        aria-hidden="true"
                        className={`mb-2 h-1.5 w-1.5 rounded-full transition-all shrink-0 ${
                          isHighlighted
                            ? 'bg-[#00A3C7] dark:bg-[#68C1D5] ring-4 ring-[#00A3C7]/20 scale-110'
                            : bar.liveTotal > 0
                              ? 'bg-[#00A3C7]/55 group-hover:bg-[#00A3C7]'
                              : 'bg-[#cde3ea] dark:bg-[#163a5c]'
                        }`}
                      />

                      {/* Vertical Bar */}
                      <div className="w-full dashboard-chart-bar flex-1 flex items-end justify-center">
                        <div
                          className={`w-full rounded-t-lg rounded-b-sm transition-all duration-300 ${
                            isHighlighted
                              ? 'bg-[#005D7B] dark:bg-[#68C1D5] shadow-[0_8px_18px_-8px_rgba(0,93,123,0.48)]'
                              : bar.liveTotal > 0
                                ? 'bg-[#bfe5f0] dark:bg-[#00A3C7]/30 group-hover:bg-[#8fd2e4] dark:group-hover:bg-[#00A3C7]/50'
                                : 'bg-[#f2f9fb] dark:bg-[#133250]/60'
                          }`}
                          style={{ height: `${heightPct}%` }}
                        />
                      </div>

                      {/* Month Label */}
                      <span
                        className={`mt-2 text-[10.5px] sm:text-[11px] leading-none transition-colors ${
                          isHighlighted
                            ? 'font-bold text-[#00384b] dark:text-[#e6f1fa]'
                            : 'font-medium text-[#385360] dark:text-[#9cbcd4]'
                        }`}
                      >
                        {bar.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Chart Legend Footer */}
            <div className="mt-3 pt-3 border-t border-[#d9eaef] dark:border-[#163a5c] flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
              <div className="flex items-center gap-4 text-[#385360] dark:text-[#9cbcd4]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#005D7B] dark:bg-[#68C1D5]" />
                  Selected ({activeBar.label})
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#bfe5f0] border border-[#00A3C7]/30 dark:bg-[#00A3C7]/35" />
                  Monthly Deployments
                </span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('live', { liveYear: String(activeChartYear) })}
                className="inline-flex items-center gap-1 font-semibold text-[#005D7B] dark:text-[#68C1D5] hover:text-[#00A3C7] dark:hover:text-white transition-colors"
              >
                Explore {activeChartYear} Live
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Two Side-by-Side Summary Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 lg:gap-5">
            {/* Recent Projects */}
            <div className="glass-surface rounded-2xl p-4 sm:p-5 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="text-[14.5px] font-bold text-[#00384b] dark:text-[#e6f1fa] tracking-[-0.01em]">
                  Recent Projects
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    onNavigate(zoneSchedules.length > 0 ? 'zoneSchedule' : 'live')
                  }
                  className="text-[11.5px] font-semibold text-[#00A3C7] dark:text-[#68C1D5] hover:underline whitespace-nowrap"
                >
                  View all
                </button>
              </div>
              <div className="space-y-2 flex-1">
                {recentProjects.length === 0 ? (
                  <div className="py-8 text-center text-xs text-[#385360] dark:text-[#9cbcd4]">
                    No projects recorded yet.
                  </div>
                ) : (
                  recentProjects.map((proj) => {
                    const badgeCls =
                      proj.tone === 'green'
                        ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                        : proj.tone === 'red'
                          ? 'bg-red-500/12 text-red-700 dark:text-red-300'
                          : 'bg-[#e0f3f8] text-[#005D7B] dark:bg-[#68C1D5]/20 dark:text-[#68C1D5]';
                    return (
                      <button
                        key={proj.id}
                        type="button"
                        onClick={() =>
                          onNavigate(
                            proj.targetSection,
                            proj.vendorName ? { liveVendor: proj.vendorName } : undefined
                          )
                        }
                        className="w-full flex items-center justify-between gap-2.5 p-2.5 rounded-xl bg-[#f2f9fb] hover:bg-[#e0f3f8] dark:bg-[#0b2735]/65 dark:hover:bg-[#133250] border border-[#d9eaef]/70 dark:border-[#163a5c] transition-colors text-left"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="h-8 w-8 rounded-lg bg-white dark:bg-[#133250] text-[#00A3C7] dark:text-[#68C1D5] border border-[#d9eaef] dark:border-[#163a5c] inline-flex items-center justify-center shrink-0">
                            <FileCheck2 className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <div className="text-[12.5px] font-semibold text-[#00384b] dark:text-[#e6f1fa] truncate">
                              {proj.title}
                            </div>
                            <div className="text-[11px] font-medium text-[#385360] dark:text-[#9cbcd4] truncate">
                              {proj.subtitle}
                            </div>
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold whitespace-nowrap shrink-0 ${badgeCls}`}
                        >
                          {proj.status}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Recent Activity */}
            <div className="glass-surface rounded-2xl p-4 sm:p-5 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="text-[14.5px] font-bold text-[#00384b] dark:text-[#e6f1fa] tracking-[-0.01em]">
                  Recent Activity
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    onNavigate(currentUser?.role === 'admin' ? 'activityLog' : 'monthlyInstaller')
                  }
                  className="text-[11.5px] font-semibold text-[#00A3C7] dark:text-[#68C1D5] hover:underline whitespace-nowrap"
                >
                  View all
                </button>
              </div>
              <div className="space-y-2.5 flex-1">
                {recentActivity.length === 0 ? (
                  <div className="py-8 text-center text-xs text-[#385360] dark:text-[#9cbcd4]">
                    No recent activity yet.
                  </div>
                ) : (
                  recentActivity.map((item) => {
                    const iconWrap =
                      item.kind === 'alert'
                        ? 'bg-red-500/12 text-red-600 dark:text-red-400'
                        : item.kind === 'live'
                          ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                          : 'bg-[#e0f3f8] text-[#005D7B] dark:bg-[#68C1D5]/20 dark:text-[#68C1D5]';
                    const Icon =
                      item.kind === 'alert'
                        ? AlertTriangle
                        : item.kind === 'live'
                          ? Radio
                          : Activity;
                    return (
                      <div
                        key={item.id}
                        className="flex items-start gap-2.5 pb-2.5 last:pb-0 border-b border-[#d9eaef] last:border-b-0 dark:border-[#163a5c]"
                      >
                        <span
                          className={`h-8 w-8 rounded-lg inline-flex items-center justify-center shrink-0 mt-0.5 ${iconWrap}`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[12.5px] font-semibold text-[#00384b] dark:text-[#e6f1fa] leading-snug line-clamp-1">
                            {item.title}
                          </p>
                          <p className="text-[11px] font-medium text-[#385360] dark:text-[#9cbcd4] mt-0.5 truncate">
                            {item.meta}
                          </p>
                        </div>
                        <span className="text-[10.5px] font-medium text-[#385360] dark:text-[#9cbcd4] tabular-nums shrink-0 mt-0.5">
                          {item.time}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Compact Schedule Calendar + Quick Actions */}
        <div className="lg:col-span-4 space-y-4 lg:space-y-5 min-w-0">
          {/* Compact Calendar / Schedule Card */}
          <div className="glass-surface rounded-2xl p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2 mb-3.5">
              <div>
                <h2 className="text-[14.5px] font-bold text-[#00384b] dark:text-[#e6f1fa] tracking-[-0.01em]">
                  Schedule
                </h2>
                <p className="text-[11.5px] font-medium text-[#385360] dark:text-[#9cbcd4]">
                  {weekMonthLabel}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    setWeekAnchor(
                      (prev) =>
                        new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() - 7)
                    )
                  }
                  aria-label="Previous week"
                  className="h-8 w-8 rounded-lg bg-[#f2f9fb] hover:bg-[#e0f3f8] dark:bg-[#061822] dark:hover:bg-[#133250] border border-[#d9eaef] dark:border-[#163a5c] text-[#00384b] dark:text-[#bdd5e7] inline-flex items-center justify-center transition-colors"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setWeekAnchor(
                      (prev) =>
                        new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + 7)
                    )
                  }
                  aria-label="Next week"
                  className="h-8 w-8 rounded-lg bg-[#f2f9fb] hover:bg-[#e0f3f8] dark:bg-[#061822] dark:hover:bg-[#133250] border border-[#d9eaef] dark:border-[#163a5c] text-[#00384b] dark:text-[#bdd5e7] inline-flex items-center justify-center transition-colors"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Horizontal 7-Day Week Selector */}
            <div className="grid grid-cols-7 gap-1 mb-4">
              {weekDays.map((day) => {
                const isSelected = day.iso === selectedDateIso;
                return (
                  <button
                    key={day.iso}
                    type="button"
                    onClick={() => setSelectedDateIso(day.iso)}
                    className={`flex flex-col items-center justify-center py-2 px-1 rounded-xl transition-all ${
                      isSelected
                        ? 'bg-[#005D7B] dark:bg-[#68C1D5] text-white dark:text-[#002430] shadow-[0_6px_14px_-6px_rgba(0,93,123,0.45)]'
                        : day.isToday
                          ? 'bg-[#e0f3f8] text-[#00384b] dark:bg-[#00A3C7]/25 dark:text-[#e6f1fa]'
                          : 'text-[#385360] dark:text-[#9cbcd4] hover:bg-[#f2f9fb] dark:hover:bg-[#133250]'
                    }`}
                  >
                    <span className="text-[10px] font-semibold uppercase leading-none">
                      {day.dayName.slice(0, 2)}
                    </span>
                    <span
                      className={`mt-1.5 text-[12px] font-bold tabular-nums leading-none ${
                        isSelected ? '' : 'text-[#00384b] dark:text-[#e6f1fa]'
                      }`}
                    >
                      {day.dayNum}
                    </span>
                    <span
                      className={`mt-1 h-1 w-1 rounded-full ${
                        day.count > 0
                          ? isSelected
                            ? 'bg-white dark:bg-[#002430]'
                            : 'bg-[#00A3C7] dark:bg-[#68C1D5]'
                          : 'bg-transparent'
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
            </div>

            {/* Time-Slotted Event Rows */}
            <div className="space-y-2 mb-4">
              {!selectedDaySchedules.isExact && selectedDaySchedules.items.length > 0 && (
                <div className="text-[10.5px] font-bold uppercase tracking-[0.07em] text-[#385360] dark:text-[#9cbcd4] px-0.5">
                  Upcoming Assignments
                </div>
              )}
              {selectedDaySchedules.items.length === 0 ? (
                <div className="rounded-xl bg-[#f2f9fb] dark:bg-[#0b2735]/70 border border-[#d9eaef] dark:border-[#163a5c] p-4 text-center">
                  <CalendarClock className="h-5 w-5 text-[#00A3C7] dark:text-[#68C1D5] mx-auto mb-1.5" />
                  <p className="text-xs font-semibold text-[#00384b] dark:text-[#e6f1fa]">
                    No schedules for this day
                  </p>
                  <p className="text-[11px] text-[#385360] dark:text-[#9cbcd4] mt-0.5">
                    Add assignments inside Project Schedule.
                  </p>
                </div>
              ) : (
                selectedDaySchedules.items.map((sched, idx) => {
                  const Icon = idx % 2 === 0 ? MapPin : UserCheck;
                  return (
                    <button
                      key={sched.id}
                      type="button"
                      onClick={() => onNavigate('zoneSchedule')}
                      className="w-full flex items-center gap-2.5 p-2.5 rounded-xl bg-[#f2f9fb] hover:bg-[#e0f3f8] dark:bg-[#0b2735]/70 dark:hover:bg-[#133250] border border-[#d9eaef]/70 dark:border-[#163a5c] transition-colors text-left"
                    >
                      <span className="h-9 w-9 rounded-lg bg-[#e0f3f8] dark:bg-[#68C1D5]/20 text-[#005D7B] dark:text-[#68C1D5] inline-flex items-center justify-center shrink-0">
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-[12.5px] font-semibold text-[#00384b] dark:text-[#e6f1fa] truncate">
                          {sched.projectName || sched.merchantOutlet || sched.zoneName || 'Scheduled Job'}
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#385360] dark:text-[#9cbcd4] mt-0.5 truncate">
                          <Clock className="h-3 w-3 shrink-0" />
                          <span className="truncate">
                            {sched.timeSlot || 'Full Day'} · {sched.scheduleDate || sched.actionDate}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Full-Width Primary Button */}
            <button
              type="button"
              onClick={() => onNavigate('zoneSchedule')}
              className="w-full h-10 rounded-xl bg-[#005D7B] hover:bg-[#004a63] dark:bg-[#68C1D5] dark:hover:bg-[#82d0e2] text-white dark:text-[#002430] text-[12.5px] font-semibold transition-all inline-flex items-center justify-center gap-2"
            >
              <span>View Full Schedule</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          {/* Quick Actions Card */}
          <div className="glass-surface rounded-2xl p-4 sm:p-5">
            <div className="flex items-center gap-2.5 mb-3">
              <span className="h-9 w-9 rounded-lg bg-[#e0f3f8] dark:bg-[#68C1D5]/20 text-[#005D7B] dark:text-[#68C1D5] inline-flex items-center justify-center shrink-0">
                <Zap className="h-4.5 w-4.5" />
              </span>
              <div className="min-w-0">
                <h2 className="text-[14.5px] font-bold text-[#00384b] dark:text-[#e6f1fa] tracking-[-0.01em]">
                  Quick Actions
                </h2>
                <p className="text-[11px] font-medium text-[#385360] dark:text-[#9cbcd4]">
                  Jump straight into daily POS workflows
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onNavigate('uat', { uatFilter: 'Pending > 1 Year' })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#e0f3f8] hover:bg-[#005D7B] text-[#00384b] hover:text-white dark:bg-[#133250] dark:text-[#bdd5e7] dark:hover:bg-[#68C1D5] dark:hover:text-[#002430] border border-[#cde3ea] dark:border-[#163a5c] text-[11.5px] font-semibold transition-colors"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Overdue UAT ({metrics.uatOverdue})
              </button>

              <button
                type="button"
                onClick={() => onNavigate('duplicateAlerts')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#e0f3f8] hover:bg-[#005D7B] text-[#00384b] hover:text-white dark:bg-[#133250] dark:text-[#bdd5e7] dark:hover:bg-[#68C1D5] dark:hover:text-[#002430] border border-[#cde3ea] dark:border-[#163a5c] text-[11.5px] font-semibold transition-colors"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                Duplicate Alerts ({duplicateAlertCount})
              </button>

              <button
                type="button"
                onClick={() => onNavigate('monthlyInstaller')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#e0f3f8] hover:bg-[#005D7B] text-[#00384b] hover:text-white dark:bg-[#133250] dark:text-[#bdd5e7] dark:hover:bg-[#68C1D5] dark:hover:text-[#002430] border border-[#cde3ea] dark:border-[#163a5c] text-[11.5px] font-semibold transition-colors"
              >
                <UserCheck className="h-3.5 w-3.5" />
                Installation Log
              </button>

              {canEdit && onOpenNewUat && (
                <button
                  type="button"
                  onClick={onOpenNewUat}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#e0f3f8] hover:bg-[#005D7B] text-[#00384b] hover:text-white dark:bg-[#133250] dark:text-[#bdd5e7] dark:hover:bg-[#68C1D5] dark:hover:text-[#002430] border border-[#cde3ea] dark:border-[#163a5c] text-[11.5px] font-semibold transition-colors"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Issue UAT
                </button>
              )}

              {onOpenScanner && (
                <button
                  type="button"
                  onClick={onOpenScanner}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#e0f3f8] hover:bg-[#005D7B] text-[#00384b] hover:text-white dark:bg-[#133250] dark:text-[#bdd5e7] dark:hover:bg-[#68C1D5] dark:hover:text-[#002430] border border-[#cde3ea] dark:border-[#163a5c] text-[11.5px] font-semibold transition-colors"
                >
                  <ScanLine className="h-3.5 w-3.5" />
                  Scan Document
                </button>
              )}

              {canExport && (
                <button
                  type="button"
                  onClick={handleExportMonthly}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#e0f3f8] hover:bg-[#005D7B] text-[#00384b] hover:text-white dark:bg-[#133250] dark:text-[#bdd5e7] dark:hover:bg-[#68C1D5] dark:hover:text-[#002430] border border-[#cde3ea] dark:border-[#163a5c] text-[11.5px] font-semibold transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Summary
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

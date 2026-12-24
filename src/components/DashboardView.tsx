import {
  PointerEvent as ReactPointerEvent,
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowRight,
  CalendarX,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  GripHorizontal,
  RotateCcw,
  X,
} from 'lucide-react';
import { LiveTerminal, NavSection, UatTerminal, VendorInfo } from '../types/pos';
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
  getAgingStatus,
  getTodayIsoDate,
  normalizeLiveMonthLabel,
} from '../utils/uatHelpers';
import { PeriodFilterControl } from './PeriodFilterControl';
import { MoodyBlueFlowBackdrop } from './MoodyBlueFlowBackdrop';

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
  canExport?: boolean;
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
      editUatId?: string;
      editLiveId?: string;
    }
  ) => void;
}

type ActionQueueTab = 'gt1y' | 'missingDate' | 'missingCompany';
type BreakdownTab = 'systems' | 'branches';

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
    if (m >= 1 && m <= 12) {
      return `${ymd[1]}-${String(m).padStart(2, '0')}`;
    }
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

function getTopItem(counts: Map<string, number>, fallback = '—'): string {
  let bestKey = '';
  let bestVal = 0;
  for (const [k, v] of counts.entries()) {
    if (v > bestVal) {
      bestVal = v;
      bestKey = k;
    }
  }
  return bestKey || fallback;
}

type KpiCardId =
  | 'totalUat'
  | 'pendingDev'
  | 'pendingGt1Y'
  | 'missingInstallDate'
  | 'totalLive'
  | 'ytd2026';

type DashboardSectionId =
  | 'hero'
  | 'monthlySummary'
  | 'trendGrid'
  | 'needsAction'
  | 'partners';

type TrendCardId = 'yearlyTrend' | 'posModels' | 'topLocations';

const DEFAULT_KPI_ORDER: KpiCardId[] = [
  'totalUat',
  'pendingDev',
  'pendingGt1Y',
  'missingInstallDate',
  'totalLive',
  'ytd2026',
];

const DEFAULT_SECTION_ORDER: DashboardSectionId[] = [
  'hero',
  'monthlySummary',
  'trendGrid',
  'needsAction',
  'partners',
];

const DEFAULT_TREND_ORDER: TrendCardId[] = [
  'yearlyTrend',
  'posModels',
  'topLocations',
];

const KPI_ORDER_STORAGE_KEY = 'operation_workspace_dashboard_kpi_order';
const SECTION_ORDER_STORAGE_KEY = 'operation_workspace_dashboard_section_order';
const TREND_ORDER_STORAGE_KEY = 'operation_workspace_dashboard_trend_order';

function readStoredOrder<T extends string>(storageKey: string, defaults: T[]): T[] {
  try {
    if (typeof window === 'undefined') return defaults;
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return defaults;
    const valid = new Set<T>(defaults);
    const seen = new Set<T>();
    const ordered: T[] = [];
    for (const item of parsed) {
      if (typeof item === 'string' && valid.has(item as T) && !seen.has(item as T)) {
        seen.add(item as T);
        ordered.push(item as T);
      }
    }
    for (const id of defaults) {
      if (!seen.has(id)) ordered.push(id);
    }
    return ordered;
  } catch {
    return defaults;
  }
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('[data-drag-handle="true"]')) return false;
  return Boolean(target.closest('button, a, input, select, textarea, label, [role="tab"]'));
}

function reorderItems<T extends string>(prev: T[], fromId: T, toId: T): T[] {
  if (fromId === toId) return prev;
  const fromIdx = prev.indexOf(fromId);
  const toIdx = prev.indexOf(toId);
  if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return prev;
  const next = [...prev];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

export function DashboardView({
  uatTerminals,
  liveTerminals,
  vendors,
  canExport = true,
  onNotifyExport,
  onNavigate,
}: DashboardViewProps) {
  const [actionTab, setActionTab] = useState<ActionQueueTab>('gt1y');
  const [hoveredYear, setHoveredYear] = useState<number | null>(null);
  const [periodFilter, setPeriodFilter] = useState<PeriodFilterValue>(() =>
    createDefaultPeriodFilter()
  );

  // Persistent drag-and-drop orders for ALL Dashboard blocks (KPI cards, trend cards, sections)
  const [kpiOrder, setKpiOrder] = useState<KpiCardId[]>(() =>
    readStoredOrder(KPI_ORDER_STORAGE_KEY, DEFAULT_KPI_ORDER)
  );
  const [sectionOrder, setSectionOrder] = useState<DashboardSectionId[]>(() =>
    readStoredOrder(SECTION_ORDER_STORAGE_KEY, DEFAULT_SECTION_ORDER)
  );
  const [trendOrder, setTrendOrder] = useState<TrendCardId[]>(() =>
    readStoredOrder(TREND_ORDER_STORAGE_KEY, DEFAULT_TREND_ORDER)
  );

  type DragScope = 'kpi' | 'trend' | 'section';
  interface ActiveDragState {
    scope: DragScope;
    id: string;
    width: number;
    height: number;
    offsetX: number;
    offsetY: number;
    x: number;
    y: number;
  }
  const [activeDrag, setActiveDrag] = useState<ActiveDragState | null>(null);
  const activeDragRef = useRef<ActiveDragState | null>(null);
  const pressOriginRef = useRef<{
    scope: DragScope;
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
    offsetX: number;
    offsetY: number;
    pointerType: string;
  } | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(KPI_ORDER_STORAGE_KEY, JSON.stringify(kpiOrder));
    } catch {
      // Ignore storage quota or privacy-mode errors
    }
  }, [kpiOrder]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SECTION_ORDER_STORAGE_KEY, JSON.stringify(sectionOrder));
    } catch {
      // Ignore storage quota or privacy-mode errors
    }
  }, [sectionOrder]);

  useEffect(() => {
    try {
      window.localStorage.setItem(TREND_ORDER_STORAGE_KEY, JSON.stringify(trendOrder));
    } catch {
      // Ignore storage quota or privacy-mode errors
    }
  }, [trendOrder]);

  const moveKpiCard = useCallback((fromId: KpiCardId, toId: KpiCardId) => {
    setKpiOrder((prev) => reorderItems(prev, fromId, toId));
  }, []);

  const moveTrendCard = useCallback((fromId: TrendCardId, toId: TrendCardId) => {
    setTrendOrder((prev) => reorderItems(prev, fromId, toId));
  }, []);

  const moveSection = useCallback((fromId: DashboardSectionId, toId: DashboardSectionId) => {
    setSectionOrder((prev) => reorderItems(prev, fromId, toId));
  }, []);

  const clearHoldTimer = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);

  const stopDragging = useCallback(() => {
    clearHoldTimer();
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (activeDragRef.current !== null) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 150);
    }
    activeDragRef.current = null;
    pressOriginRef.current = null;
    setActiveDrag(null);
  }, [clearHoldTimer]);

  const activateDrag = useCallback(
    (
      origin: NonNullable<typeof pressOriginRef.current>,
      clientX: number,
      clientY: number
    ) => {
      try {
        window.getSelection()?.removeAllRanges();
      } catch {
        // Ignore selection clear failures
      }
      const next: ActiveDragState = {
        scope: origin.scope,
        id: origin.id,
        width: origin.width,
        height: origin.height,
        offsetX: origin.offsetX,
        offsetY: origin.offsetY,
        x: clientX,
        y: clientY,
      };
      activeDragRef.current = next;
      setActiveDrag(next);
    },
    []
  );

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const origin = pressOriginRef.current;
      if (!origin) return;

      const dx = e.clientX - origin.x;
      const dy = e.clientY - origin.y;
      const movedDist = Math.hypot(dx, dy);

      if (activeDragRef.current === null) {
        if (origin.pointerType === 'touch') {
          if (movedDist > 8) {
            clearHoldTimer();
            pressOriginRef.current = null;
          }
          return;
        }
        const threshold = origin.scope === 'section' ? 10 : 6;
        if (movedDist > threshold) {
          clearHoldTimer();
          activateDrag(origin, e.clientX, e.clientY);
        } else {
          return;
        }
      }

      const current = activeDragRef.current;
      if (current) {
        if (e.cancelable) e.preventDefault();
        current.x = e.clientX;
        current.y = e.clientY;

        if (rafRef.current === null) {
          rafRef.current = window.requestAnimationFrame(() => {
            rafRef.current = null;
            if (activeDragRef.current) {
              setActiveDrag({ ...activeDragRef.current });
            }
          });
        }

        // Gentle vertical auto-scroll near viewport edges while dragging sections/cards
        if (e.clientY < 72) {
          window.scrollBy({ top: -10, behavior: 'auto' });
        } else if (window.innerHeight - e.clientY < 72) {
          window.scrollBy({ top: 10, behavior: 'auto' });
        }

        const attrMap: Record<DragScope, string> = {
          kpi: 'kpiId',
          trend: 'trendId',
          section: 'sectionId',
        };
        const selectorMap: Record<DragScope, string> = {
          kpi: '[data-kpi-id]',
          trend: '[data-trend-id]',
          section: '[data-section-id]',
        };
        const hit = document
          .elementFromPoint(e.clientX, e.clientY)
          ?.closest(selectorMap[current.scope]) as HTMLElement | null;
        const targetId = hit?.dataset[attrMap[current.scope]];
        if (targetId && targetId !== current.id) {
          if (current.scope === 'kpi') {
            moveKpiCard(current.id as KpiCardId, targetId as KpiCardId);
          } else if (current.scope === 'trend') {
            moveTrendCard(current.id as TrendCardId, targetId as TrendCardId);
          } else {
            moveSection(current.id as DashboardSectionId, targetId as DashboardSectionId);
          }
        }
      }
    };

    const handlePointerUp = () => {
      if (pressOriginRef.current !== null || activeDragRef.current !== null) {
        stopDragging();
      }
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: false });
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      clearHoldTimer();
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [activateDrag, clearHoldTimer, moveKpiCard, moveSection, moveTrendCard, stopDragging]);

  const startHoldDrag = (
    scope: DragScope,
    id: string,
    e: ReactPointerEvent<HTMLElement>,
    allowInteractiveCheck = false
  ) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (allowInteractiveCheck && isInteractiveTarget(e.target)) return;
    e.stopPropagation();
    clearHoldTimer();
    suppressClickRef.current = false;

    const selectorMap: Record<DragScope, string> = {
      kpi: `[data-kpi-id="${id}"]`,
      trend: `[data-trend-id="${id}"]`,
      section: `[data-section-id="${id}"]`,
    };
    const boxEl =
      (e.currentTarget.closest(selectorMap[scope]) as HTMLElement | null) || e.currentTarget;
    const rect = boxEl.getBoundingClientRect();

    const origin = {
      scope,
      id,
      x: e.clientX,
      y: e.clientY,
      width: rect.width,
      height: rect.height,
      offsetX: Math.min(Math.max(e.clientX - rect.left, 16), Math.max(rect.width - 16, 16)),
      offsetY: Math.min(Math.max(e.clientY - rect.top, 16), Math.max(rect.height - 16, 16)),
      pointerType: e.pointerType,
    };
    pressOriginRef.current = origin;
    holdTimerRef.current = window.setTimeout(() => {
      activateDrag(origin, origin.x, origin.y);
    }, 160);
  };

  const draggingKpiId = activeDrag?.scope === 'kpi' ? (activeDrag.id as KpiCardId) : null;
  const draggingTrendId = activeDrag?.scope === 'trend' ? (activeDrag.id as TrendCardId) : null;
  const draggingSectionId =
    activeDrag?.scope === 'section' ? (activeDrag.id as DashboardSectionId) : null;

  const isCustomLayout = useMemo(
    () =>
      kpiOrder.some((id, idx) => id !== DEFAULT_KPI_ORDER[idx]) ||
      sectionOrder.some((id, idx) => id !== DEFAULT_SECTION_ORDER[idx]) ||
      trendOrder.some((id, idx) => id !== DEFAULT_TREND_ORDER[idx]),
    [kpiOrder, sectionOrder, trendOrder]
  );

  const resetAllLayout = () => {
    setKpiOrder(DEFAULT_KPI_ORDER);
    setSectionOrder(DEFAULT_SECTION_ORDER);
    setTrendOrder(DEFAULT_TREND_ORDER);
  };

  // Monthly Summary interactive preview state
  const monthlyAvailableYears = useMemo(
    () =>
      extractAvailableYears([
        ...liveTerminals.map((t) => t.integratedDate),
        ...liveTerminals.map((t) => normalizeLiveMonthLabel(t.month, t.integratedDate)),
        ...uatTerminals.map((u) => u.installDate),
      ]),
    [liveTerminals, uatTerminals]
  );

  const defaultMonthlyYear = useMemo(() => {
    const currentYear = getTodayIsoDate().slice(0, 4);
    if (
      liveTerminals.some((t) =>
        resolveMonthKey(t.integratedDate, t.month).startsWith(currentYear)
      )
    ) {
      return currentYear;
    }
    return monthlyAvailableYears[0] || '';
  }, [liveTerminals, monthlyAvailableYears]);

  const [monthlyYearFilter, setMonthlyYearFilter] = useState<string>(defaultMonthlyYear);
  const [monthlyLocationFilter, setMonthlyLocationFilter] = useState<string>('');
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>('');
  const [breakdownTab, setBreakdownTab] = useState<BreakdownTab>('systems');
  const [showAllMonths, setShowAllMonths] = useState(false);

  const availableYears = useMemo(
    () =>
      extractAvailableYears([
        ...liveTerminals.map((l) => l.integratedDate),
        ...uatTerminals.map((u) => u.installDate),
      ]),
    [liveTerminals, uatTerminals]
  );

  const filteredUat = useMemo(
    () =>
      periodFilter.mode === 'all'
        ? uatTerminals
        : uatTerminals.filter((u) => matchesPeriodFilter(u.installDate, periodFilter)),
    [uatTerminals, periodFilter]
  );

  const filteredLive = useMemo(
    () =>
      periodFilter.mode === 'all'
        ? liveTerminals
        : liveTerminals.filter((l) => matchesPeriodFilter(l.integratedDate, periodFilter)),
    [liveTerminals, periodFilter]
  );

  const metrics = useMemo(() => {
    const totalUat = filteredUat.length;
    const pendingDev = filteredUat.filter((u) => !u.returnDate?.trim()).length;
    const pendingGt1Y = filteredUat.filter((u) => getAgingStatus(u) === '> 1 Year');
    const missingInstallDate = filteredUat.filter(
      (u) => !u.returnDate?.trim() && !u.installDate?.trim()
    );
    const totalLive = filteredLive.length;
    const ytd2026 = liveTerminals.filter((l) => l.integratedDate?.startsWith('2026-')).length;
    const missingSystemCompany = filteredLive.filter((l) => !l.systemCompany?.trim());

    const years = [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026];
    const yearCounts = years.map((year) => ({
      year,
      count: liveTerminals.filter((l) => l.integratedDate?.startsWith(`${year}-`)).length,
    }));

    const modelNames = [
      'Wizar POS Q2_USB',
      'Wizar POS Q2 Pro',
      'Wizar POS Q2_V2',
      'Wizar POS Q2P',
    ];
    const modelCounts = modelNames.map((name) => ({
      name,
      count: filteredLive.filter((l) => l.posType === name).length,
    }));
    const otherModelCount = filteredLive.filter((l) => !modelNames.includes(l.posType)).length;
    if (otherModelCount > 0) {
      modelCounts.push({ name: 'Other Models', count: otherModelCount });
    }

    const locationNames = [
      'Phnom Penh',
      'Sihanoukville',
      'Kandal',
      'Siem Reap',
      'Battambang',
      'Other Provinces',
    ];
    const locationCounts = locationNames.map((loc) => ({
      location: loc,
      count:
        loc === 'Other Provinces'
          ? filteredLive.filter(
              (l) =>
                l.location === 'Other Provinces' ||
                ![
                  'Phnom Penh',
                  'Sihanoukville',
                  'Kandal',
                  'Siem Reap',
                  'Battambang',
                ].includes(l.location)
            ).length
          : filteredLive.filter((l) => l.location === loc).length,
    }));

    return {
      totalUat,
      pendingDev,
      pendingGt1Y,
      missingInstallDate,
      totalLive,
      ytd2026,
      allLiveTotal: liveTerminals.length,
      missingSystemCompany,
      yearCounts,
      modelCounts,
      locationCounts,
    };
  }, [filteredUat, filteredLive, liveTerminals]);

  // Monthly Summary calculations
  const monthlyLocationOptions = useMemo(
    () => Array.from(new Set(liveTerminals.map((t) => t.location).filter(Boolean))).sort(),
    [liveTerminals]
  );

  const monthlyFilteredLive = useMemo(() => {
    return liveTerminals.filter((t) => {
      const mk = resolveMonthKey(t.integratedDate, t.month);
      if (monthlyYearFilter && !mk.startsWith(`${monthlyYearFilter}-`)) return false;
      if (monthlyLocationFilter && t.location !== monthlyLocationFilter) return false;
      return Boolean(mk);
    });
  }, [liveTerminals, monthlyYearFilter, monthlyLocationFilter]);

  const monthlyFilteredUat = useMemo(() => {
    if (monthlyLocationFilter) return [];
    return uatTerminals;
  }, [uatTerminals, monthlyLocationFilter]);

  const monthlyRows = useMemo<MonthlySummaryRow[]>(() => {
    const map = new Map<
      string,
      {
        liveTotal: number;
        liveActive: number;
        livePending: number;
        liveInactive: number;
        uatIssued: number;
        uatReturned: number;
        posCounts: Map<string, number>;
        systemCounts: Map<string, number>;
        locationCounts: Map<string, number>;
      }
    >();

    const ensureBucket = (mk: string) => {
      let bucket = map.get(mk);
      if (!bucket) {
        bucket = {
          liveTotal: 0,
          liveActive: 0,
          livePending: 0,
          liveInactive: 0,
          uatIssued: 0,
          uatReturned: 0,
          posCounts: new Map(),
          systemCounts: new Map(),
          locationCounts: new Map(),
        };
        map.set(mk, bucket);
      }
      return bucket;
    };

    for (const t of monthlyFilteredLive) {
      const mk = resolveMonthKey(t.integratedDate, t.month);
      if (!mk) continue;
      const b = ensureBucket(mk);
      b.liveTotal += 1;
      const status = (t.status || 'LIVE').toUpperCase();
      if (status === 'LIVE') b.liveActive += 1;
      else if (status === 'PENDING') b.livePending += 1;
      else b.liveInactive += 1;

      if (t.posType?.trim()) {
        b.posCounts.set(t.posType.trim(), (b.posCounts.get(t.posType.trim()) ?? 0) + 1);
      }
      if (t.systemCompany?.trim()) {
        b.systemCounts.set(
          t.systemCompany.trim(),
          (b.systemCounts.get(t.systemCompany.trim()) ?? 0) + 1
        );
      }
      if (t.location?.trim()) {
        b.locationCounts.set(t.location.trim(), (b.locationCounts.get(t.location.trim()) ?? 0) + 1);
      }
    }

    for (const u of monthlyFilteredUat) {
      const installMk = resolveMonthKey(u.installDate);
      if (installMk && (!monthlyYearFilter || installMk.startsWith(`${monthlyYearFilter}-`))) {
        ensureBucket(installMk).uatIssued += 1;
      }
      const returnMk = resolveMonthKey(u.returnDate);
      if (returnMk && (!monthlyYearFilter || returnMk.startsWith(`${monthlyYearFilter}-`))) {
        ensureBucket(returnMk).uatReturned += 1;
      }
    }

    return Array.from(map.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([mk, b]) => ({
        monthKey: mk,
        monthLabel: formatMonthKeyLabel(mk),
        liveTotal: b.liveTotal,
        liveActive: b.liveActive,
        livePending: b.livePending,
        liveInactive: b.liveInactive,
        uatIssued: b.uatIssued,
        uatReturned: b.uatReturned,
        topPosType: getTopItem(b.posCounts),
        topSystemCompany: getTopItem(b.systemCounts),
        topLocation: getTopItem(b.locationCounts),
      }));
  }, [monthlyFilteredLive, monthlyFilteredUat, monthlyYearFilter]);

  const activeSelectedMonth = useMemo(() => {
    if (!selectedMonthKey) return '';
    return monthlyRows.some((r) => r.monthKey === selectedMonthKey) ? selectedMonthKey : '';
  }, [selectedMonthKey, monthlyRows]);

  const chartRows = useMemo(() => {
    const chronological = [...monthlyRows].sort((a, b) => a.monthKey.localeCompare(b.monthKey));
    return chronological.slice(-12);
  }, [monthlyRows]);

  const maxChartLive = useMemo(
    () => Math.max(1, ...chartRows.map((r) => r.liveTotal)),
    [chartRows]
  );

  const monthlyStats = useMemo(() => {
    const totalLive = monthlyRows.reduce((sum, r) => sum + r.liveTotal, 0);
    const totalActive = monthlyRows.reduce((sum, r) => sum + r.liveActive, 0);
    const totalPending = monthlyRows.reduce((sum, r) => sum + r.livePending, 0);
    const totalInactive = monthlyRows.reduce((sum, r) => sum + r.liveInactive, 0);
    const totalUatIssued = monthlyRows.reduce((sum, r) => sum + r.uatIssued, 0);
    const totalUatReturned = monthlyRows.reduce((sum, r) => sum + r.uatReturned, 0);
    const activeMonthsCount = monthlyRows.filter((r) => r.liveTotal > 0).length;
    const avgPerMonth = activeMonthsCount > 0 ? Math.round(totalLive / activeMonthsCount) : 0;
    const peakMonth = monthlyRows.reduce<MonthlySummaryRow | null>(
      (best, cur) => (!best || cur.liveTotal > best.liveTotal ? cur : best),
      null
    );
    return {
      totalLive,
      totalActive,
      totalPending,
      totalInactive,
      totalUatIssued,
      totalUatReturned,
      activeMonthsCount,
      avgPerMonth,
      peakMonth,
    };
  }, [monthlyRows]);

  const detailLiveRows = useMemo(() => {
    if (!activeSelectedMonth) return monthlyFilteredLive;
    return monthlyFilteredLive.filter(
      (t) => resolveMonthKey(t.integratedDate, t.month) === activeSelectedMonth
    );
  }, [monthlyFilteredLive, activeSelectedMonth]);

  const systemBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of detailLiveRows) {
      const label = t.systemCompany?.trim() || 'Unassigned System Co.';
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
  }, [detailLiveRows]);

  const branchBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of detailLiveRows) {
      const code = t.branchCode?.trim();
      const name = t.branchName?.trim();
      const label = code && name ? `${code} — ${name}` : code || name || 'Unassigned Branch';
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
  }, [detailLiveRows]);

  const visibleMonthlyRows = useMemo(
    () => (showAllMonths ? monthlyRows : monthlyRows.slice(0, 6)),
    [monthlyRows, showAllMonths]
  );

  const featuredPartners = useMemo(() => {
    const countMap = new Map<string, number>();
    for (const row of liveTerminals) {
      const name = row.systemCompany?.trim();
      if (name) {
        countMap.set(name, (countMap.get(name) ?? 0) + 1);
      }
    }
    const ranked = Array.from(countMap.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name);

    for (const v of vendors) {
      if (v.readinessStatus === 'Ready' && !ranked.includes(v.vendorName)) {
        ranked.push(v.vendorName);
      }
    }
    return ranked.slice(0, 6);
  }, [liveTerminals, vendors]);

  const maxYearCount = Math.max(...metrics.yearCounts.map((y) => y.count), 1);
  const maxLocationCount = Math.max(...metrics.locationCounts.map((l) => l.count), 1);
  const activePeriodLabel = formatPeriodLabel(periodFilter);
  const monthlyScopeLabel = activeSelectedMonth
    ? formatMonthKeyLabel(activeSelectedMonth)
    : monthlyYearFilter
      ? `Year ${monthlyYearFilter}`
      : 'All Years';
  const activeYearHighlight =
    periodFilter.mode === 'year'
      ? Number(periodFilter.year)
      : periodFilter.mode === 'month'
        ? Number(periodFilter.month.slice(0, 4))
        : periodFilter.mode === 'day'
          ? Number(periodFilter.day.slice(0, 4))
          : 2026;

  const kpiCardsById: Record<
    KpiCardId,
    {
      id: KpiCardId;
      label: string;
      value: number;
      sub: string;
      tone: 'neutral' | 'steel' | 'red' | 'amber' | 'green';
      onClick: () => void;
    }
  > = {
    totalUat: {
      id: 'totalUat',
      label: 'Total UAT Terminals',
      value: metrics.totalUat,
      sub: `${metrics.totalUat - metrics.pendingDev} returned`,
      tone: 'neutral',
      onClick: () => onNavigate('uat', { uatFilter: 'All' }),
    },
    pendingDev: {
      id: 'pendingDev',
      label: 'Pending Development',
      value: metrics.pendingDev,
      sub: 'Active UAT units',
      tone: 'steel',
      onClick: () => onNavigate('uat', { uatFilter: 'All' }),
    },
    pendingGt1Y: {
      id: 'pendingGt1Y',
      label: 'Pending > 1 Year',
      value: metrics.pendingGt1Y.length,
      sub: 'Over 365 days aging',
      tone: metrics.pendingGt1Y.length > 0 ? 'red' : 'green',
      onClick: () => onNavigate('uat', { uatFilter: 'Pending > 1 Year' }),
    },
    missingInstallDate: {
      id: 'missingInstallDate',
      label: 'Missing Install Date',
      value: metrics.missingInstallDate.length,
      sub: 'Needs date entry',
      tone: metrics.missingInstallDate.length > 0 ? 'amber' : 'green',
      onClick: () => onNavigate('uat', { uatFilter: 'No Install Date' }),
    },
    totalLive: {
      id: 'totalLive',
      label: periodFilter.mode === 'all' ? 'Total Live POS' : `Live POS (${activePeriodLabel})`,
      value: metrics.totalLive,
      sub: `${metrics.missingSystemCompany.length.toLocaleString()} missing System Co.`,
      tone: 'neutral',
      onClick: () => onNavigate('live'),
    },
    ytd2026: {
      id: 'ytd2026',
      label: '2026 YTD Live',
      value: metrics.ytd2026,
      sub:
        periodFilter.mode === 'all'
          ? 'Integrated in 2026'
          : `of ${metrics.allLiveTotal.toLocaleString()} total Live`,
      tone: 'steel',
      onClick: () => onNavigate('live', { liveYear: '2026' }),
    },
  };

  const kpiCards = kpiOrder.map((id) => kpiCardsById[id]);

  const activeBreakdownItems = breakdownTab === 'systems' ? systemBreakdown : branchBreakdown;
  const maxBreakdownCount = Math.max(1, ...activeBreakdownItems.map(([, c]) => c));

  const getSectionDragClass = (id: DashboardSectionId) =>
    draggingSectionId === id
      ? 'pointer-events-none opacity-35 ring-2 ring-dashed ring-[#00A3C7] dark:ring-[#7bc0ed] scale-[0.99] transition-[transform,opacity] duration-150'
      : draggingSectionId
        ? 'opacity-90 transition-[transform,opacity] duration-200'
        : 'transition-[transform,opacity] duration-200';

  const getTrendDragClass = (id: TrendCardId) =>
    draggingTrendId === id
      ? 'pointer-events-none opacity-35 ring-2 ring-dashed ring-[#00A3C7] dark:ring-[#7bc0ed] scale-[0.98] transition-[transform,opacity] duration-150'
      : draggingTrendId
        ? 'opacity-90 transition-[transform,opacity] duration-200'
        : 'transition-[transform,opacity] duration-200';

  const getKpiToneColor = (_tone: 'neutral' | 'steel' | 'red' | 'amber' | 'green') =>
    'text-[#002430] dark:text-[#e6f4f8]';

  const getKpiStatusBadge = (tone: 'neutral' | 'steel' | 'red' | 'amber' | 'green') =>
    tone === 'red'
      ? {
          dot: 'bg-red-600',
          chip: 'bg-red-50 border border-red-200/90 text-red-700 dark:border-transparent dark:bg-white/10 dark:text-red-300',
          label: 'Alert',
        }
      : tone === 'amber'
        ? {
            dot: 'bg-orange-500',
            chip: 'bg-orange-50 border border-orange-200/90 text-orange-700 dark:border-transparent dark:bg-white/10 dark:text-orange-300',
            label: 'Pending',
          }
        : tone === 'green'
          ? {
              dot: 'bg-green-600',
              chip: 'bg-green-50 border border-green-200/90 text-green-700 dark:border-transparent dark:bg-white/10 dark:text-green-300',
              label: 'Active',
            }
          : null;

  const renderSectionGrip = (id: DashboardSectionId, lightOnDark = false) => (
    <button
      type="button"
      data-drag-handle="true"
      aria-label="Hold and drag to move section"
      title="Hold & drag to move section"
      onPointerDown={(e) => startHoldDrag('section', id, e, false)}
      className={`p-1.5 rounded-lg cursor-grab active:cursor-grabbing transition-colors shrink-0 ${
        lightOnDark
          ? 'text-[#005D7B]/50 hover:text-[#005D7B] hover:bg-[#00A3C7]/10 dark:text-white/55 dark:hover:text-white dark:hover:bg-white/15'
          : 'text-[#385360]/80 hover:text-[#00384b] dark:text-[#9ec3d9]/80 dark:hover:text-[#e6f4f8] hover:bg-slate-900/[0.06] dark:hover:bg-white/[0.08]'
      }`}
    >
      <GripHorizontal className="h-4 w-4" />
    </button>
  );

  const renderTrendGrip = (id: TrendCardId) => (
    <button
      type="button"
      data-drag-handle="true"
      aria-label="Hold and drag to move card"
      title="Hold & drag to move card"
      onPointerDown={(e) => startHoldDrag('trend', id, e, false)}
      className="p-1 rounded-lg cursor-grab active:cursor-grabbing text-[#004c66]/50 hover:text-[#002430] dark:text-[#9ec3d9]/80 dark:hover:text-[#e6f1fa] hover:bg-slate-900/[0.06] dark:hover:bg-white/[0.08] transition-colors shrink-0"
    >
      <GripHorizontal className="h-4 w-4" />
    </button>
  );

  const sectionElements: Record<DashboardSectionId, ReactNode> = {
    hero: (
      <section
        key="hero"
        data-section-id="hero"
        onPointerDown={(e) => startHoldDrag('section', 'hero', e, true)}
        aria-label="Operations overview and key metrics"
        className={`hero-mesh relative overflow-hidden rounded-[22px] sm:rounded-[26px] p-5 sm:p-7 text-[#00384b] dark:text-white ${getSectionDragClass(
          'hero'
        )}`}
      >
        <div className="absolute top-3 right-3 z-20">{renderSectionGrip('hero', true)}</div>
        <MoodyBlueFlowBackdrop variant="hero" />
        <div className="relative z-10">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 sm:gap-6 mb-6 sm:mb-7">
          <div className="max-w-xl">
            <h1 className="text-2xl sm:text-[38px] font-semibold leading-[1.12] tracking-[-0.03em] text-[#008fad] dark:text-[#68C1D5] text-balance">
              POS Integration &amp; UAT Command
            </h1>
            <p className="mt-2.5 text-sm sm:text-[15px] leading-relaxed text-[#385360] dark:text-[#d6f1f7] max-w-md">
              Executive fleet preview combining live deployments, monthly summary trends, and
              pending UAT follow-ups in one view.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('uat', { uatFilter: 'All' })}
                className="min-h-[40px] px-5 py-2 rounded-full bg-[#005D7B] hover:bg-[#004a63] text-white text-xs sm:text-sm font-semibold shadow-[0_8px_20px_-8px_rgba(0,93,123,0.45)] hover:-translate-y-px transition-[transform,background-color] whitespace-nowrap"
              >
                Open UAT
              </button>
              <button
                type="button"
                onClick={() => onNavigate('live')}
                className="min-h-[40px] px-5 py-2 rounded-full bg-[#eef8fb] hover:bg-[#ddf0f5] text-[#005D7B] border border-[#c7e3ea] dark:border-white/15 dark:bg-white/15 dark:hover:bg-white/25 dark:text-white text-xs sm:text-sm font-medium transition-colors whitespace-nowrap"
              >
                Inspect Live Terminals
              </button>
            </div>
          </div>

          <div className="glass-surface-strong text-[#00384b] dark:text-[#e6f4f8] rounded-[20px] px-4 py-3.5 flex flex-col gap-2 lg:items-end max-w-full overflow-hidden">
            <div className="text-xs text-[#385360] dark:text-[#8fbccf] flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-[#00384b] dark:text-[#e6f4f8]">Overview Scope:</span>
              <span className="font-semibold text-[#005D7B] dark:text-[#68C1D5]">{activePeriodLabel}</span>
              {periodFilter.mode !== 'all' && (
                <span className="text-[#385360] dark:text-[#a8d2e2] hidden sm:inline">
                  &middot; Install / Integrated Date
                </span>
              )}
            </div>
            <PeriodFilterControl
              value={periodFilter}
              onChange={setPeriodFilter}
              availableYears={availableYears}
            />
          </div>
        </div>

        {/* 6-Card Liquid Glass KPI Strip (Hold & drag to reorder) */}
        <div
          className={`cards-scroller flex gap-3 overflow-x-auto pb-1 -mx-1 px-1 md:mx-0 md:px-0 md:pb-0 md:grid md:grid-cols-3 xl:grid-cols-6 md:gap-3.5 md:overflow-visible ${
            activeDrag ? 'select-none' : ''
          }`}
        >
          {kpiCards.map((card, index) => {
            const valueColor = getKpiToneColor(card.tone);
            const isDragging = draggingKpiId === card.id;

            return (
              <button
                key={card.id}
                data-kpi-id={card.id}
                type="button"
                draggable={false}
                onDragStart={(e) => e.preventDefault()}
                title="Click to open · Hold & drag to move box"
                onPointerDown={(e) => startHoldDrag('kpi', card.id, e, false)}
                onClick={(e) => {
                  if (suppressClickRef.current) {
                    e.preventDefault();
                    e.stopPropagation();
                    return;
                  }
                  card.onClick();
                }}
                onKeyDown={(e) => {
                  if (!e.altKey) return;
                  if (e.key === 'ArrowLeft' && index > 0) {
                    e.preventDefault();
                    moveKpiCard(card.id, kpiOrder[index - 1]);
                  } else if (e.key === 'ArrowRight' && index < kpiOrder.length - 1) {
                    e.preventDefault();
                    moveKpiCard(card.id, kpiOrder[index + 1]);
                  }
                }}
                className={`group glass-kpi-tile relative flex-[0_0_68%] sm:flex-[0_0_44%] md:flex-initial min-h-[132px] sm:min-h-[146px] text-left text-[#002e3e] dark:text-[#e6f4f8] rounded-[20px] p-4 sm:p-5 flex flex-col justify-between select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#005D7B] transition-[transform,opacity] duration-150 ${
                  isDragging
                    ? 'pointer-events-none opacity-30 border-2 border-dashed border-[#005D7B] dark:border-[#68C1D5] scale-[0.97]'
                    : draggingKpiId
                      ? 'cursor-grabbing'
                      : 'cursor-grab hover:-translate-y-0.5'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`absolute top-3 right-3 text-[#00445a]/55 dark:text-[#9cd4e2]/55 transition-opacity duration-150 ${
                    isDragging ? 'opacity-100 text-[#005D7B] dark:text-[#68C1D5]' : 'opacity-30 group-hover:opacity-80'
                  }`}
                >
                  <GripHorizontal className="h-3.5 w-3.5" />
                </span>
                <div className="flex items-start justify-between gap-2 pr-5">
                  <div
                    className={`text-[30px] sm:text-[34px] leading-none font-semibold tracking-[-0.03em] tabular-nums ${valueColor}`}
                  >
                    {card.value.toLocaleString()}
                  </div>
                </div>
                {(() => {
                  const statusMeta = getKpiStatusBadge(card.tone);
                  return (
                    <div className="pt-3 sm:pt-4">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {statusMeta && (
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold leading-none shrink-0 ${statusMeta.chip}`}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dot}`} />
                            {statusMeta.label}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 text-[13px] font-semibold text-[#002430] dark:text-[#e6f4f8] truncate">{card.label}</div>
                      <div className="mt-0.5 text-xs text-[#356373] dark:text-[#a8dae6] truncate">{card.sub}</div>
                    </div>
                  );
                })()}
              </button>
            );
          })}
        </div>
        </div>
      </section>
    ),

    monthlySummary: (
      <section
        key="monthlySummary"
        data-section-id="monthlySummary"
        onPointerDown={(e) => startHoldDrag('section', 'monthlySummary', e, true)}
        aria-label="Monthly POS summary and preview"
        className={`glass-surface relative rounded-[20px] overflow-hidden ${getSectionDragClass(
          'monthlySummary'
        )}`}
      >
        {/* Header & Controls */}
        <div className="px-4 sm:px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-2 min-w-0">
            <div className="mt-0.5">{renderSectionGrip('monthlySummary')}</div>
            <div className="min-w-0">
            <h2 className="text-base font-semibold text-[#111111] dark:text-[#e6f1fa]">Monthly POS Summary</h2>
            <p className="text-xs text-[#52525b] dark:text-[#9cbcd4] mt-0.5 flex flex-wrap items-center gap-1.5">
              <span>{monthlyScopeLabel}</span>
              <span aria-hidden="true">&middot;</span>
              <span>{monthlyLocationFilter || 'All Locations'}</span>
              <span aria-hidden="true">&middot;</span>
              <span className="tabular-nums">
                {monthlyRows.length} month{monthlyRows.length === 1 ? '' : 's'}
              </span>
            </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={monthlyYearFilter}
              onChange={(e) => {
                setMonthlyYearFilter(e.target.value);
                setSelectedMonthKey('');
              }}
              aria-label="Filter monthly summary by year"
              className="min-h-[36px] rounded-full px-3.5 py-1.5 text-xs font-medium bg-white/85 dark:bg-[#102d48]/82 hover:bg-white dark:hover:bg-[#163a5c] shadow-xs text-[#111111] dark:text-[#e6f1fa] tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#68C1D5]/45 transition-colors"
            >
              <option value="">All Years</option>
              {monthlyAvailableYears.map((y) => (
                <option key={y} value={y}>
                  Year {y}
                </option>
              ))}
            </select>

            <select
              value={monthlyLocationFilter}
              onChange={(e) => setMonthlyLocationFilter(e.target.value)}
              aria-label="Filter monthly summary by location"
              className="min-h-[36px] rounded-full px-3.5 py-1.5 text-xs font-medium bg-white/85 dark:bg-[#102d48]/82 hover:bg-white dark:hover:bg-[#163a5c] shadow-xs text-zinc-700 dark:text-[#bdd5e7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#68C1D5]/45 transition-colors"
            >
              <option value="">All Locations</option>
              {monthlyLocationOptions.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>

            {(activeSelectedMonth || monthlyLocationFilter || monthlyYearFilter !== '') && (
              <button
                type="button"
                onClick={() => {
                  setSelectedMonthKey('');
                  setMonthlyLocationFilter('');
                  setMonthlyYearFilter('');
                }}
                className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-zinc-600 dark:text-[#9cbcd4] hover:text-[#111111] dark:hover:text-white rounded-full hover:bg-white/60 dark:hover:bg-white/[0.08] whitespace-nowrap"
              >
                <X className="h-3.5 w-3.5" />
                All History
              </button>
            )}

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={!canExport}
                onClick={() => {
                  if (!canExport) return;
                  exportMonthlyReportToFile(monthlyRows, 'csv');
                  onNotifyExport?.(`Exported ${monthlyRows.length} monthly summary rows to CSV.`);
                }}
                title={
                  canExport ? 'Export summary to CSV' : 'View-only account — cannot export data'
                }
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] bg-white/85 dark:bg-[#102d48]/82 shadow-xs rounded-full hover:bg-white dark:hover:bg-[#163a5c] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white/85 dark:disabled:hover:bg-[#102d48]/82 whitespace-nowrap transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                CSV
              </button>
              <button
                type="button"
                disabled={!canExport}
                onClick={() => {
                  if (!canExport) return;
                  exportMonthlyReportToFile(monthlyRows, 'xlsx');
                  onNotifyExport?.(
                    `Exported ${monthlyRows.length} monthly summary rows to Excel (.xlsx).`
                  );
                }}
                title={
                  canExport
                    ? 'Export summary to XLSX'
                    : 'View-only account — cannot export data'
                }
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] bg-white/85 dark:bg-[#102d48]/82 shadow-xs rounded-full hover:bg-white dark:hover:bg-[#163a5c] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white/85 dark:disabled:hover:bg-[#102d48]/82 whitespace-nowrap transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                XLSX
              </button>
            </div>
          </div>
        </div>

        {/* Unified 4-Metric Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 bg-white/35 dark:bg-white/[0.035] divide-y lg:divide-y-0 divide-x divide-[#005D7B]/[0.08]">
          <div className="p-4 sm:px-6 sm:py-4">
            <p className="text-xs font-medium text-[#52525b] dark:text-[#9cbcd4]">
              Live Deployed ({monthlyYearFilter || 'All'})
            </p>
            <p className="mt-1.5 text-2xl font-semibold text-[#111111] dark:text-[#e6f1fa] tabular-nums tracking-[-0.02em]">
              {monthlyStats.totalLive.toLocaleString()}
            </p>
            <p className="mt-1 text-[11px] text-zinc-600 dark:text-[#9ec3d9] tabular-nums">
              {monthlyStats.totalActive.toLocaleString()} Live &middot;{' '}
              {monthlyStats.totalPending.toLocaleString()} Pending &middot;{' '}
              {monthlyStats.totalInactive.toLocaleString()} Inactive
            </p>
          </div>

          <div className="p-4 sm:px-6 sm:py-4">
            <p className="text-xs font-medium text-[#52525b] dark:text-[#9cbcd4]">Monthly Run Rate</p>
            <p className="mt-1.5 text-2xl font-semibold text-[#005D7B] dark:text-[#68C1D5] tabular-nums tracking-[-0.02em]">
              {monthlyStats.avgPerMonth.toLocaleString()}
            </p>
            <p className="mt-1 text-[11px] text-zinc-600 dark:text-[#9ec3d9] tabular-nums">
              Avg / month across {monthlyStats.activeMonthsCount} active months
            </p>
          </div>

          <div className="p-4 sm:px-6 sm:py-4">
            <p className="text-xs font-medium text-[#52525b] dark:text-[#9cbcd4]">Peak Deployment Month</p>
            <p className="mt-1.5 text-2xl font-semibold text-[#111111] dark:text-[#e6f1fa] tabular-nums tracking-[-0.02em]">
              {monthlyStats.peakMonth && monthlyStats.peakMonth.liveTotal > 0
                ? monthlyStats.peakMonth.monthLabel
                : '—'}
            </p>
            <p className="mt-1 text-[11px] text-zinc-600 dark:text-[#9ec3d9] tabular-nums">
              {monthlyStats.peakMonth && monthlyStats.peakMonth.liveTotal > 0
                ? `${monthlyStats.peakMonth.liveTotal.toLocaleString()} Live deployed`
                : 'No deployments in range'}
            </p>
          </div>

          <div className="p-4 sm:px-6 sm:py-4">
            <p className="text-xs font-medium text-[#52525b] dark:text-[#9cbcd4]">
              UAT Movement ({monthlyYearFilter || 'All'})
            </p>
            <p className="mt-1.5 text-2xl font-semibold text-[#111111] dark:text-[#e6f1fa] tabular-nums tracking-[-0.02em]">
              {monthlyStats.totalUatIssued.toLocaleString()}
            </p>
            <p className="mt-1 text-[11px] text-zinc-600 dark:text-[#9ec3d9] tabular-nums">
              Issued &middot; {monthlyStats.totalUatReturned.toLocaleString()} Returned to Stock
            </p>
          </div>
        </div>

        {/* Interactive Chart + Focused Breakdown Split */}
        <div className="grid grid-cols-1 xl:grid-cols-12">
          {/* Monthly Live Deployment Bar Chart */}
          <div className="xl:col-span-7 p-4 sm:p-6 flex flex-col justify-between">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-sm font-semibold text-[#111111] dark:text-[#e6f1fa]">
                  Monthly Live Deployment Trend
                </h3>
                <p className="text-xs text-[#52525b] dark:text-[#9cbcd4] mt-0.5">
                  Tap any month bar to preview its System Companies &amp; Branches
                </p>
              </div>
              {activeSelectedMonth && (
                <button
                  type="button"
                  onClick={() => setSelectedMonthKey('')}
                  className="text-xs font-medium text-[#005D7B] dark:text-[#68C1D5] hover:underline whitespace-nowrap"
                >
                  Clear focus ({formatMonthKeyLabel(activeSelectedMonth)})
                </button>
              )}
            </div>

            {chartRows.length > 0 ? (
              <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-12 gap-1.5 sm:gap-2 items-end pt-2">
                {chartRows.map((row) => {
                  const heightPct = Math.max(8, Math.round((row.liveTotal / maxChartLive) * 100));
                  const isSelected = activeSelectedMonth === row.monthKey;
                  return (
                    <button
                      key={row.monthKey}
                      type="button"
                      onClick={() =>
                        setSelectedMonthKey((prev) => (prev === row.monthKey ? '' : row.monthKey))
                      }
                      className={`group flex flex-col items-center gap-1.5 py-2 px-1 rounded-xl transition-colors ${
                        isSelected ? 'bg-[#68C1D5]/25' : 'hover:bg-[#eef7fa] dark:hover:bg-white/[0.08]'
                      }`}
                      title={`${row.monthLabel}: ${row.liveTotal} Live terminals`}
                    >
                      <span
                        className={`text-[11px] font-medium tabular-nums ${
                          isSelected ? 'text-[#005D7B] dark:text-[#68C1D5] font-semibold' : 'text-[#385360] dark:text-[#8fbccf]'
                        }`}
                      >
                        {row.liveTotal}
                      </span>
                      <div className="w-full h-32 flex items-end justify-center">
                        <div
                          className={`w-5 sm:w-6 rounded-t-lg transition-colors ${
                            isSelected
                              ? 'bg-[#005D7B] shadow-[0_6px_14px_rgba(0,93,123,0.3)]'
                              : 'bg-gradient-to-t from-[#00A3C7] to-[#68C1D5] group-hover:from-[#005D7B] group-hover:to-[#00A3C7]'
                          }`}
                          style={{ height: `${row.liveTotal === 0 ? 4 : heightPct}%` }}
                        />
                      </div>
                      <span
                        className={`text-[11px] whitespace-nowrap tabular-nums ${
                          isSelected ? 'font-semibold text-[#005D7B] dark:text-[#68C1D5]' : 'text-[#385360] dark:text-[#8fbccf]'
                        }`}
                      >
                        {row.monthLabel.split(' ')[0]}
                        {!monthlyYearFilter ? ` '${row.monthKey.slice(2, 4)}` : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="py-12 text-center text-xs text-[#52525b] dark:text-[#9cbcd4]">
                No monthly live deployment activity found for the selected filter.
              </div>
            )}
          </div>

          {/* Focused Period Breakdown (System Companies / Top Branches Toggle) */}
          <div className="xl:col-span-5 p-4 sm:p-6 flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-[#111111] dark:text-[#e6f1fa] truncate">
                  {breakdownTab === 'systems' ? 'System Companies' : 'Top Branches'} (
                  {monthlyScopeLabel})
                </h3>
                <p className="text-xs text-[#52525b] dark:text-[#9cbcd4] tabular-nums mt-0.5">
                  {detailLiveRows.length.toLocaleString()} live terminals in focus
                </p>
              </div>

              <div className="flex items-center gap-1 p-1 bg-[#e8f5f8] dark:bg-white/[0.07] rounded-full shrink-0">
                <button
                  type="button"
                  onClick={() => setBreakdownTab('systems')}
                  className={`px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
                    breakdownTab === 'systems'
                      ? 'bg-[#005D7B] text-white shadow-xs'
                      : 'text-[#385360] dark:text-[#8fbccf] hover:text-[#005D7B] dark:hover:text-white'
                  }`}
                >
                  Systems
                </button>
                <button
                  type="button"
                  onClick={() => setBreakdownTab('branches')}
                  className={`px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
                    breakdownTab === 'branches'
                      ? 'bg-[#005D7B] text-white shadow-xs'
                      : 'text-[#385360] dark:text-[#8fbccf] hover:text-[#005D7B] dark:hover:text-white'
                  }`}
                >
                  Branches
                </button>
              </div>
            </div>

            {activeBreakdownItems.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#385360] dark:text-[#8fbccf]">
                No deployments in this period.
              </div>
            ) : (
              <div className="space-y-2.5 flex-1">
                {activeBreakdownItems.map(([label, count]) => {
                  const sharePct =
                    detailLiveRows.length > 0
                      ? Math.round((count / detailLiveRows.length) * 100)
                      : 0;
                  const barPct = Math.max(5, Math.round((count / maxBreakdownCount) * 100));
                  return (
                    <div key={label} className="space-y-1">
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span className="font-medium text-[#00384b] dark:text-[#e6f4f8] truncate">{label}</span>
                        <span className="text-[#385360] dark:text-[#8fbccf] tabular-nums shrink-0">
                          <span className="font-semibold text-[#00384b] dark:text-[#e6f4f8]">
                            {count.toLocaleString()}
                          </span>{' '}
                          ({sharePct}%)
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-[#e6f4f7] dark:bg-[#123d4e] rounded-full overflow-hidden">
                        <div
                          style={{ width: `${barPct}%` }}
                          className="h-full bg-gradient-to-r from-[#00A3C7] to-[#68C1D5] rounded-full"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Monthly POS Summary Table (Desktop) & Cards (Mobile) */}
        <div>
          {/* Mobile Cards (< md) */}
          <div className="md:hidden divide-y divide-slate-200/60">
            {visibleMonthlyRows.map((row) => {
              const isSelected = activeSelectedMonth === row.monthKey;
              return (
                <div
                  key={`card-${row.monthKey}`}
                  onClick={() =>
                    setSelectedMonthKey((prev) => (prev === row.monthKey ? '' : row.monthKey))
                  }
                  className={`p-4 space-y-2.5 transition-colors ${
                    isSelected ? 'bg-[#005D7B]/10 dark:bg-[#00A3C7]/18' : 'bg-white/35 dark:bg-white/[0.035]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="text-sm font-semibold text-[#111111] dark:text-[#e6f1fa]">{row.monthLabel}</h4>
                      <p className="text-[11px] text-zinc-600 dark:text-[#9ec3d9] truncate">
                        {row.topSystemCompany !== '—' ? row.topSystemCompany : row.topPosType}{' '}
                        &middot; {row.topLocation}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-lg font-semibold text-[#111111] dark:text-[#e6f1fa] tabular-nums">
                        {row.liveTotal.toLocaleString()}
                      </span>
                      <span className="block text-[10px] text-zinc-600 dark:text-[#9ec3d9]">Live added</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-2 text-center bg-white/70 dark:bg-[#102d48]/66 rounded-xl p-2 text-xs tabular-nums">
                    <div>
                      <span className="block font-semibold text-emerald-700 dark:text-emerald-300">
                        {row.liveActive}
                      </span>
                      <span className="text-[10px] text-zinc-600 dark:text-[#9ec3d9]">Live</span>
                    </div>
                    <div>
                      <span className="block font-semibold text-amber-700 dark:text-amber-300">{row.livePending}</span>
                      <span className="text-[10px] text-zinc-600 dark:text-[#9ec3d9]">Pending</span>
                    </div>
                    <div>
                      <span className="block font-semibold text-zinc-700 dark:text-[#bdd5e7]">{row.uatIssued}</span>
                      <span className="text-[10px] text-zinc-600 dark:text-[#9ec3d9]">UAT Out</span>
                    </div>
                    <div>
                      <span className="block font-semibold text-zinc-700 dark:text-[#bdd5e7]">{row.uatReturned}</span>
                      <span className="text-[10px] text-zinc-600 dark:text-[#9ec3d9]">UAT Ret</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-[11px] text-zinc-600 dark:text-[#9ec3d9] truncate">
                      Top: {row.topPosType}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onNavigate('live', { liveMonth: row.monthKey });
                      }}
                      className="min-h-[34px] inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium text-[#005D7B] dark:text-[#68C1D5] bg-[#005D7B]/10 dark:bg-[#00A3C7]/18"
                    >
                      View Live
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              );
            })}
            {monthlyRows.length === 0 && (
              <div className="py-10 px-4 text-center text-sm text-[#52525b] dark:text-[#9cbcd4]">
                No monthly terminal activity found for the selected filter.
              </div>
            )}
          </div>

          {/* Desktop Table (md+) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#dff2f7] dark:bg-[#006d88] border-b-2 border-[#00A3C7] dark:border-b dark:border-white/[0.1] text-[#00384b] dark:text-white font-semibold">
                  <th className="py-2.5 px-4 whitespace-nowrap">Month</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">Live Added</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">LIVE</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">PENDING</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">INACTIVE</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">UAT Issued</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">UAT Returned</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Top POS Type</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Top System Co.</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Top Location</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">Open</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/[0.05] dark:divide-white/[0.06]">
                {visibleMonthlyRows.map((row) => {
                  const isSelected = activeSelectedMonth === row.monthKey;
                  return (
                    <tr
                      key={row.monthKey}
                      onClick={() =>
                        setSelectedMonthKey((prev) => (prev === row.monthKey ? '' : row.monthKey))
                      }
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-[#005D7B]/10 dark:bg-[#00A3C7]/18' : 'hover:bg-white/60 dark:hover:bg-white/[0.08]'
                      }`}
                    >
                      <td className="py-2.5 px-4 font-semibold text-[#111111] dark:text-[#e6f1fa] whitespace-nowrap">
                        {row.monthLabel}
                      </td>
                      <td className="py-2.5 px-4 text-right font-semibold text-[#111111] dark:text-[#e6f1fa] tabular-nums">
                        {row.liveTotal.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 text-right text-emerald-700 dark:text-emerald-300 font-medium tabular-nums">
                        {row.liveActive.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 text-right text-amber-700 dark:text-amber-300 font-medium tabular-nums">
                        {row.livePending.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 text-right text-red-700 dark:text-red-300 font-medium tabular-nums">
                        {row.liveInactive.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 text-right text-zinc-700 dark:text-[#bdd5e7] tabular-nums">
                        {row.uatIssued.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 text-right text-zinc-700 dark:text-[#bdd5e7] tabular-nums">
                        {row.uatReturned.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap text-zinc-700 dark:text-[#bdd5e7]">
                        {row.topPosType}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap text-zinc-700 dark:text-[#bdd5e7]">
                        {row.topSystemCompany}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap text-zinc-600 dark:text-[#9cbcd4]">
                        {row.topLocation}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onNavigate('live', { liveMonth: row.monthKey });
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium text-[#005D7B] dark:text-[#68C1D5] hover:bg-[#005D7B]/10 dark:hover:bg-[#005D7B]/24 transition-colors"
                        >
                          View Live
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      </td>
                    </tr>
                  );
                })}

                {monthlyRows.length === 0 && (
                  <tr>
                    <td colSpan={11} className="py-10 text-center text-sm text-[#52525b] dark:text-[#9cbcd4]">
                      No monthly terminal activity found for the selected filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {monthlyRows.length > 6 && (
            <div className="px-4 sm:px-6 py-3 bg-white/45 dark:bg-white/[0.05] flex items-center justify-between gap-2 text-xs">
              <span className="text-[#52525b] dark:text-[#9cbcd4] tabular-nums">
                Showing {visibleMonthlyRows.length} of {monthlyRows.length} months
              </span>
              <button
                type="button"
                onClick={() => setShowAllMonths((v) => !v)}
                className="inline-flex items-center gap-1 font-medium text-[#005D7B] dark:text-[#68C1D5] hover:text-[#111111] dark:hover:text-white whitespace-nowrap"
              >
                {showAllMonths ? (
                  <>
                    Show latest 6 <ChevronUp className="h-3.5 w-3.5" />
                  </>
                ) : (
                  <>
                    Show all {monthlyRows.length} months <ChevronDown className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </section>
    ),

    trendGrid: (
      <div
        key="trendGrid"
        data-section-id="trendGrid"
        onPointerDown={(e) => startHoldDrag('section', 'trendGrid', e, true)}
        className={`relative grid grid-cols-1 xl:grid-cols-12 gap-6 rounded-[22px] ${getSectionDragClass(
          'trendGrid'
        )}`}
      >
        {trendOrder.map((trendId) => {
          if (trendId === 'yearlyTrend') {
            return (
        <section
          key="yearlyTrend"
          data-trend-id="yearlyTrend"
          onPointerDown={(e) => startHoldDrag('trend', 'yearlyTrend', e, true)}
          className={`xl:col-span-6 glass-surface rounded-[20px] p-4 sm:p-6 flex flex-col justify-between ${getTrendDragClass(
            'yearlyTrend'
          )}`}
        >
          <div className="flex flex-wrap items-start justify-between gap-2 mb-4 sm:mb-5">
            <div className="flex items-start gap-2 min-w-0">
              <div className="mt-0.5">{renderTrendGrip('yearlyTrend')}</div>
            <div>
              <h2 className="text-base font-semibold text-[#111111] dark:text-[#e6f1fa]">
                Yearly Live Integrations (2017–2026)
              </h2>
              <p className="text-xs text-[#52525b] dark:text-[#9cbcd4] mt-0.5">
                Annual terminal deployments totaling{' '}
                <span className="font-medium text-[#111111] dark:text-[#e6f1fa] tabular-nums">
                  {metrics.allLiveTotal.toLocaleString()}
                </span>{' '}
                records &middot; Tap any year to filter
              </p>
            </div>
            </div>
            <div className="text-xs text-[#52525b] dark:text-[#9cbcd4] tabular-nums">
              2026 YTD:{' '}
              <span className="font-semibold text-[#005D7B] dark:text-[#68C1D5]">
                {metrics.ytd2026.toLocaleString()}
              </span>
            </div>
          </div>

          <div className="h-44 sm:h-52 flex items-end gap-1.5 sm:gap-2.5 pt-4 pb-1">
            {metrics.yearCounts.map((item) => {
              const heightPct = Math.max(6, Math.round((item.count / maxYearCount) * 100));
              const isHighlighted = item.year === activeYearHighlight;
              const isHovered = hoveredYear === item.year;
              return (
                <button
                  key={item.year}
                  type="button"
                  onClick={() => onNavigate('live', { liveYear: String(item.year) })}
                  className="flex-1 min-w-0 flex flex-col items-center justify-end h-full group relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7] rounded"
                  onMouseEnter={() => setHoveredYear(item.year)}
                  onMouseLeave={() => setHoveredYear(null)}
                  title={`View ${item.year} Live Terminals (${item.count.toLocaleString()})`}
                >
                  <div
                    className={`text-[10px] sm:text-[11px] font-medium tabular-nums mb-1 transition-colors ${
                      isHighlighted || isHovered
                        ? 'text-[#005D7B] dark:text-[#68C1D5] font-semibold'
                        : 'text-zinc-600 dark:text-[#9ec3d9]'
                    }`}
                  >
                    {item.count}
                  </div>
                  <div className="w-full flex-1 flex items-end">
                    <div
                      style={{ height: `${heightPct}%` }}
                      className={`w-full rounded-t-lg transition-colors ${
                        isHighlighted
                          ? 'bg-gradient-to-t from-[#005D7B] to-[#00A3C7] shadow-[0_6px_16px_rgba(0,93,123,0.28)]'
                          : 'bg-[#68C1D5]/55 group-hover:bg-gradient-to-t group-hover:from-[#005D7B] group-hover:to-[#00A3C7]'
                      }`}
                    />
                  </div>
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2.5 pt-2">
            {metrics.yearCounts.map((item) => (
              <div
                key={item.year}
                className={`flex-1 min-w-0 text-center text-[11px] sm:text-xs tabular-nums ${
                  item.year === activeYearHighlight
                    ? 'font-semibold text-[#005D7B] dark:text-[#68C1D5]'
                    : 'text-[#004c66] dark:text-[#8db2cf]'
                }`}
              >
                <span className="sm:hidden">&apos;{String(item.year).slice(2)}</span>
                <span className="hidden sm:inline">{item.year}</span>
              </div>
            ))}
          </div>
        </section>
            );
          }

          if (trendId === 'posModels') {
            return (
        <section
          key="posModels"
          data-trend-id="posModels"
          onPointerDown={(e) => startHoldDrag('trend', 'posModels', e, true)}
          className={`xl:col-span-3 glass-surface rounded-[20px] p-5 sm:p-6 ${getTrendDragClass(
            'posModels'
          )}`}
        >
          <div className="flex items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-1.5 min-w-0">
              {renderTrendGrip('posModels')}
              <h2 className="text-base font-semibold text-[#002430] dark:text-[#e6f1fa] truncate">POS Models</h2>
            </div>
            <span className="text-xs text-[#004c66] dark:text-[#8db2cf] shrink-0">{activePeriodLabel}</span>
          </div>
          <div className="space-y-3">
            {metrics.modelCounts.map((model, i) => {
              const pct =
                metrics.totalLive > 0 ? Math.round((model.count / metrics.totalLive) * 100) : 0;
              const barColors = [
                'bg-[#005D7B]',
                'bg-[#00A3C7]',
                'bg-[#68C1D5]',
                'bg-[#3897ad]',
                'bg-[#9dd8e5]',
              ];
              return (
                <button
                  key={model.name}
                  type="button"
                  onClick={() =>
                    onNavigate('live', {
                      livePosType: model.name === 'Other Models' ? '' : model.name,
                    })
                  }
                  className="w-full text-left group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00A3C7] rounded"
                >
                  <div className="flex items-center justify-between text-xs mb-1 gap-2">
                    <span className="font-medium text-[#00384b] dark:text-[#e6f4f8] group-hover:text-[#00A3C7] dark:group-hover:text-[#68C1D5] transition-colors truncate">
                      {model.name}
                    </span>
                    <span className="tabular-nums text-[#385360] dark:text-[#8fbccf] shrink-0">
                      <span className="font-semibold text-[#00384b] dark:text-[#e6f4f8]">
                        {model.count.toLocaleString()}
                      </span>{' '}
                      ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full bg-[#e6f4f7] dark:bg-[#123d4e] rounded-full overflow-hidden">
                    <div
                      style={{ width: `${pct}%` }}
                      className={`h-full rounded-full ${barColors[i % barColors.length]}`}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </section>
            );
          }

          return (
        <section
          key="topLocations"
          data-trend-id="topLocations"
          onPointerDown={(e) => startHoldDrag('trend', 'topLocations', e, true)}
          className={`xl:col-span-3 glass-surface rounded-[20px] p-5 sm:p-6 ${getTrendDragClass(
            'topLocations'
          )}`}
        >
          <div className="flex items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-1.5 min-w-0">
              {renderTrendGrip('topLocations')}
              <h2 className="text-base font-semibold text-[#002430] dark:text-[#e6f1fa] truncate">Top Locations</h2>
            </div>
            <span className="text-xs text-[#004c66] dark:text-[#8db2cf] shrink-0">Live fleet</span>
          </div>
          <div className="space-y-2.5">
            {metrics.locationCounts.map((loc) => {
              const widthPct = Math.max(4, Math.round((loc.count / maxLocationCount) * 100));
              return (
                <button
                  key={loc.location}
                  type="button"
                  onClick={() => onNavigate('live', { liveLocation: loc.location })}
                  className="w-full flex items-center gap-2.5 text-xs group hover:bg-white/60 dark:hover:bg-white/[0.08] py-1 px-1.5 -mx-1.5 rounded transition-colors"
                >
                  <span className="w-24 shrink-0 text-left font-medium text-[#00384b] dark:text-[#e6f4f8] group-hover:text-[#00A3C7] dark:group-hover:text-[#68C1D5] truncate">
                    {loc.location}
                  </span>
                  <div className="flex-1 h-2 bg-[#e6f4f7] dark:bg-[#123d4e] rounded-full overflow-hidden">
                    <div
                      style={{ width: `${widthPct}%` }}
                      className="h-full bg-gradient-to-r from-[#00A3C7] to-[#68C1D5] rounded-full"
                    />
                  </div>
                  <span className="w-10 text-right tabular-nums font-semibold text-[#00384b] dark:text-[#e6f4f8] shrink-0">
                    {loc.count.toLocaleString()}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
          );
        })}
      </div>
    ),

    needsAction: (
      <section
        key="needsAction"
        data-section-id="needsAction"
        onPointerDown={(e) => startHoldDrag('section', 'needsAction', e, true)}
        className={`glass-surface relative rounded-[20px] overflow-hidden ${getSectionDragClass(
          'needsAction'
        )}`}
      >
        <div className="px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2 min-w-0">
            <div className="mt-0.5">{renderSectionGrip('needsAction')}</div>
            <div>
              <h2 className="text-base font-semibold text-[#111111] dark:text-[#e6f1fa]">Needs Action Today</h2>
              <p className="text-xs text-[#52525b] dark:text-[#9cbcd4] mt-0.5">
                High-priority data gaps and aging UAT devices requiring team follow-up
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#e6f4f7] dark:bg-white/[0.07] rounded-full max-w-full overflow-x-auto cards-scroller flex-nowrap">
            <button
              type="button"
              onClick={() => setActionTab('gt1y')}
              className={`min-h-[34px] px-3.5 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap shrink-0 ${
                actionTab === 'gt1y'
                  ? 'bg-[#005D7B] text-white shadow-[0_4px_12px_rgba(0,93,123,0.28)]'
                  : 'text-[#004c66] dark:text-[#8db2cf] hover:text-[#002430] dark:hover:text-white'
              }`}
            >
              UAT &gt; 1 Year ({metrics.pendingGt1Y.length})
            </button>
            <button
              type="button"
              onClick={() => setActionTab('missingDate')}
              className={`min-h-[34px] px-3.5 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap shrink-0 ${
                actionTab === 'missingDate'
                  ? 'bg-[#005D7B] text-white shadow-[0_4px_12px_rgba(0,93,123,0.28)]'
                  : 'text-[#004c66] dark:text-[#8db2cf] hover:text-[#002430] dark:hover:text-white'
              }`}
            >
              Missing Install Date ({metrics.missingInstallDate.length})
            </button>
            <button
              type="button"
              onClick={() => setActionTab('missingCompany')}
              className={`min-h-[34px] px-3.5 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap shrink-0 ${
                actionTab === 'missingCompany'
                  ? 'bg-[#005D7B] text-white shadow-[0_4px_12px_rgba(0,93,123,0.28)]'
                  : 'text-[#004c66] dark:text-[#8db2cf] hover:text-[#002430] dark:hover:text-white'
              }`}
            >
              Missing System Co. ({metrics.missingSystemCompany.length.toLocaleString()})
            </button>
          </div>
        </div>

        <div className="divide-y divide-slate-900/[0.05] dark:divide-white/[0.06]">
          {actionTab === 'gt1y' && (
            <>
              {metrics.pendingGt1Y.slice(0, 6).map((item) => {
                const days = calculateDaysPending(item.installDate, item.returnDate);
                return (
                  <div
                    key={item.id}
                    className="px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 hover:bg-white/60 dark:hover:bg-white/[0.08] transition-colors"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <Clock className="h-4 w-4 text-red-600 dark:text-red-400 mt-0.5 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-[#111111] dark:text-[#e6f1fa] truncate">
                          {item.terminalName}
                        </div>
                        <div className="text-xs text-[#52525b] dark:text-[#9cbcd4] flex flex-wrap items-center gap-1.5 mt-0.5">
                          <span className="font-mono tabular-nums text-zinc-700 dark:text-[#bdd5e7]">
                            {item.serialNumber}
                          </span>
                          <span aria-hidden="true">&middot;</span>
                          <span>{item.systemName || 'Unassigned System'}</span>
                          <span aria-hidden="true">&middot;</span>
                          <span>Installed {item.installDate}</span>
                          {item.installBy && (
                            <>
                              <span aria-hidden="true">&middot;</span>
                              <span>By {item.installBy}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between sm:justify-end gap-3 pl-7 sm:pl-0 shrink-0">
                      <span className="text-xs font-medium text-red-700 dark:text-red-300 tabular-nums">
                        {days} days pending
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate('uat', {
                            uatFilter: 'Pending > 1 Year',
                            editUatId: item.id,
                          })
                        }
                        className="min-h-[36px] text-xs font-medium text-[#005D7B] dark:text-[#68C1D5] hover:text-[#111111] dark:hover:text-white inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        Resolve <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
              {metrics.pendingGt1Y.length === 0 && (
                <div className="px-5 py-8 text-center text-sm text-[#52525b] dark:text-[#9cbcd4]">
                  No UAT devices are pending over 1 year.
                </div>
              )}
              {metrics.pendingGt1Y.length > 0 && (
                <div className="px-4 sm:px-6 py-3 bg-white/45 dark:bg-white/[0.05] flex flex-wrap justify-between items-center gap-2 text-xs">
                  <span className="text-[#52525b] dark:text-[#9cbcd4]">
                    Showing 6 of {metrics.pendingGt1Y.length} overdue UAT terminals
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate('uat', { uatFilter: 'Pending > 1 Year' })}
                    className="font-medium text-[#005D7B] dark:text-[#68C1D5] hover:text-[#111111] dark:hover:text-white inline-flex items-center gap-1"
                  >
                    View all in UAT <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </>
          )}

          {actionTab === 'missingDate' && (
            <>
              {metrics.missingInstallDate.slice(0, 6).map((item) => (
                <div
                  key={item.id}
                  className="px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 hover:bg-white/60 dark:hover:bg-white/[0.08] transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <CalendarX className="h-4 w-4 text-amber-700 dark:text-amber-400 mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#111111] dark:text-[#e6f1fa] truncate">
                        {item.terminalName}
                      </div>
                      <div className="text-xs text-[#52525b] dark:text-[#9cbcd4] flex flex-wrap items-center gap-1.5 mt-0.5">
                        <span className="font-mono tabular-nums text-zinc-700 dark:text-[#bdd5e7]">
                          {item.serialNumber}
                        </span>
                        <span aria-hidden="true">&middot;</span>
                        <span>{item.systemName || 'No System'}</span>
                        <span aria-hidden="true">&middot;</span>
                        <span>Installer: {item.installBy || 'Missing Install By'}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between sm:justify-end gap-3 pl-7 sm:pl-0 shrink-0">
                    <span className="text-xs font-medium text-amber-700 dark:text-amber-300">No Install Date</span>
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate('uat', {
                          uatFilter: 'No Install Date',
                          editUatId: item.id,
                        })
                      }
                      className="min-h-[36px] text-xs font-medium text-[#005D7B] dark:text-[#68C1D5] hover:text-[#111111] dark:hover:text-white inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      Add Date <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              {metrics.missingInstallDate.length === 0 && (
                <div className="px-5 py-8 text-center text-sm text-[#52525b] dark:text-[#9cbcd4]">
                  All active UAT terminals have an install date recorded.
                </div>
              )}
              {metrics.missingInstallDate.length > 0 && (
                <div className="px-4 sm:px-6 py-3 bg-white/45 dark:bg-white/[0.05] flex flex-wrap justify-between items-center gap-2 text-xs">
                  <span className="text-[#52525b] dark:text-[#9cbcd4]">
                    Showing 6 of {metrics.missingInstallDate.length} UAT rows missing install date
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate('uat', { uatFilter: 'No Install Date' })}
                    className="font-medium text-[#005D7B] dark:text-[#68C1D5] hover:text-[#111111] dark:hover:text-white inline-flex items-center gap-1"
                  >
                    Fix all in UAT <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </>
          )}

          {actionTab === 'missingCompany' && (
            <>
              {metrics.missingSystemCompany.slice(0, 6).map((item) => (
                <div
                  key={item.id}
                  className="px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 hover:bg-white/60 dark:hover:bg-white/[0.08] transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <AlertTriangle className="h-4 w-4 text-amber-700 dark:text-amber-400 mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#111111] dark:text-[#e6f1fa] truncate">
                        {item.outletName}
                      </div>
                      <div className="text-xs text-[#52525b] dark:text-[#9cbcd4] flex flex-wrap items-center gap-1.5 mt-0.5">
                        <span className="font-mono tabular-nums text-zinc-700 dark:text-[#bdd5e7]">
                          TID: {item.tid}
                        </span>
                        <span aria-hidden="true">&middot;</span>
                        <span>{item.posType}</span>
                        <span aria-hidden="true">&middot;</span>
                        <span>{item.location}</span>
                        <span aria-hidden="true">&middot;</span>
                        <span>{item.integratedDate}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between sm:justify-end gap-3 pl-7 sm:pl-0 shrink-0">
                    <span className="text-xs font-medium text-amber-700 dark:text-amber-300">Missing System Co.</span>
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate('live', {
                          liveMissingCompany: true,
                          editLiveId: item.id,
                        })
                      }
                      className="min-h-[36px] text-xs font-medium text-[#005D7B] dark:text-[#68C1D5] hover:text-[#111111] dark:hover:text-white inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      Assign System <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              {metrics.missingSystemCompany.length === 0 && (
                <div className="px-5 py-8 text-center text-sm text-[#52525b] dark:text-[#9cbcd4]">
                  Every Live terminal has a System Company assigned.
                </div>
              )}
              {metrics.missingSystemCompany.length > 0 && (
                <div className="px-4 sm:px-6 py-3 bg-white/45 dark:bg-white/[0.05] flex flex-wrap justify-between items-center gap-2 text-xs">
                  <span className="text-[#52525b] dark:text-[#9cbcd4]">
                    Showing 6 of {metrics.missingSystemCompany.length.toLocaleString()} live records
                    missing System Company
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate('live', { liveMissingCompany: true })}
                    className="font-medium text-[#005D7B] dark:text-[#68C1D5] hover:text-[#111111] dark:hover:text-white inline-flex items-center gap-1"
                  >
                    Filter in Live Terminals <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </section>
    ),

    partners:
      featuredPartners.length > 0 ? (
        <section
          key="partners"
          data-section-id="partners"
          onPointerDown={(e) => startHoldDrag('section', 'partners', e, true)}
          aria-label="Top integrated POS partners"
          className={`glass-surface relative rounded-[20px] px-6 py-6 flex flex-wrap items-center justify-around gap-x-8 gap-y-4 ${getSectionDragClass(
            'partners'
          )}`}
        >
          <div className="absolute top-2.5 right-2.5">{renderSectionGrip('partners')}</div>
          {featuredPartners.map((partner) => (
            <button
              key={partner}
              type="button"
              onClick={() => onNavigate('live', { liveVendor: partner })}
              title={`Filter Live Terminals by ${partner}`}
              className="text-slate-600 hover:text-[#10243a] dark:hover:text-white text-base sm:text-lg font-semibold tracking-[0.02em] transition-colors"
            >
              {partner}
            </button>
          ))}
        </section>
      ) : null,
  };

  const floatingKpiCard =
    activeDrag?.scope === 'kpi' ? kpiCardsById[activeDrag.id as KpiCardId] : null;

  const dragBlockLabels: Record<string, string> = {
    hero: 'Operations Overview & KPIs',
    monthlySummary: 'Monthly POS Summary',
    trendGrid: 'Trend & Fleet Breakdown Grid',
    needsAction: 'Needs Action Today',
    partners: 'Top Integrated POS Partners',
    yearlyTrend: 'Yearly Live Integrations',
    posModels: 'POS Models',
    topLocations: 'Top Locations',
  };

  return (
    <div
      className={`space-y-6 ${activeDrag ? 'select-none cursor-grabbing' : ''}`}
      onDragStart={(e) => {
        if (activeDrag) e.preventDefault();
      }}
    >
      {isCustomLayout && (
        <div className="flex justify-end -mb-3">
          <button
            type="button"
            onClick={resetAllLayout}
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-[#005D7B] dark:text-[#68C1D5] bg-white/90 dark:bg-[#0d2d3a]/90 hover:bg-white dark:hover:bg-[#133d4f] shadow-sm transition-colors whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset dashboard layout
          </button>
        </div>
      )}
      {sectionOrder.map((id) => sectionElements[id])}

      {/* Floating box clone following cursor/finger 1:1 while dragging */}
      {typeof document !== 'undefined' &&
        activeDrag &&
        createPortal(
          floatingKpiCard ? (
            <div
              aria-hidden="true"
              style={{
                position: 'fixed',
                left: activeDrag.x - activeDrag.offsetX,
                top: activeDrag.y - activeDrag.offsetY,
                width: activeDrag.width,
                height: activeDrag.height,
                pointerEvents: 'none',
                zIndex: 9999,
                transform: 'scale(1.045) rotate(-1.5deg)',
              }}
              className="glass-kpi-tile rounded-[20px] p-4 sm:p-5 flex flex-col justify-between text-left text-[#002430] dark:text-[#e6f4f8] ring-2 ring-[#005D7B] dark:ring-[#68C1D5] shadow-[0_28px_56px_-12px_rgba(0,93,123,0.42)] select-none"
            >
              <span className="absolute top-3 right-3 text-[#005D7B] dark:text-[#68C1D5]">
                <GripHorizontal className="h-3.5 w-3.5" />
              </span>
              <div
                className={`text-[30px] sm:text-[34px] leading-none font-semibold tracking-[-0.03em] tabular-nums pr-5 ${getKpiToneColor(
                  floatingKpiCard.tone
                )}`}
              >
                {floatingKpiCard.value.toLocaleString()}
              </div>
              <div className="pt-3 sm:pt-4">
                <div className="text-[13px] font-semibold text-[#002430] dark:text-[#e6f4f8] truncate">
                  {floatingKpiCard.label}
                </div>
                <div className="mt-0.5 text-xs text-[#356373] dark:text-[#a8dae6] truncate">
                  {floatingKpiCard.sub}
                </div>
              </div>
            </div>
          ) : (
            <div
              aria-hidden="true"
              style={{
                position: 'fixed',
                left: Math.min(Math.max(activeDrag.x - 110, 12), window.innerWidth - 260),
                top: Math.min(Math.max(activeDrag.y - 26, 12), window.innerHeight - 64),
                pointerEvents: 'none',
                zIndex: 9999,
                transform: 'scale(1.03) rotate(-1deg)',
              }}
              className="glass-surface-strong rounded-2xl px-4 py-3 flex items-center gap-2.5 text-sm font-semibold text-[#002430] dark:text-[#e6f4f8] ring-2 ring-[#005D7B] dark:ring-[#68C1D5] shadow-[0_24px_48px_-10px_rgba(0,93,123,0.42)] select-none whitespace-nowrap"
            >
              <GripHorizontal className="h-4 w-4 text-[#005D7B] dark:text-[#68C1D5] shrink-0" />
              <span>{dragBlockLabels[activeDrag.id] || 'Moving box'}</span>
            </div>
          ),
          document.body
        )}
    </div>
  );
}

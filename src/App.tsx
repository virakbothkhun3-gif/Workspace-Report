import { ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CalendarClock,
  ClipboardCheck,
  FileSpreadsheet,
  LogOut,
  Menu,
  Moon,
  Plus,
  Radio,
  RotateCcw,
  ScanLine,
  Search,
  Send,
  Sun,
  Upload,
} from 'lucide-react';
import type { AuthUser } from '../shared/authCrypto';
import { ActivityLogView } from './components/ActivityLogView';
import { AuthScreen } from './components/AuthScreen';
import { DashboardView } from './components/DashboardView';
import { DuplicateAlertsView } from './components/DuplicateAlertsView';
import { LiveTerminalModal } from './components/LiveTerminalModal';
import { LiveTerminalsView } from './components/LiveTerminalsView';
import { MasterListsView } from './components/MasterListsView';
import { MerchantPinChangeView } from './components/MerchantPinChangeView';
import { MobileBottomNav } from './components/MobileBottomNav';
import { MobileScannerApp } from './components/MobileScannerApp';
import { MoodyBlueFlowBackdrop } from './components/MoodyBlueFlowBackdrop';
import { MonthlyInstallerView } from './components/MonthlyInstallerView';
import { OnSiteActionView } from './components/OnSiteActionView';
import { Sidebar } from './components/Sidebar';
import { TelegramAlertsModal } from './components/TelegramAlertsModal';
import { ToastContainer } from './components/ToastContainer';
import { UatTerminalModal } from './components/UatTerminalModal';
import { UatQuickFilter, UatTrackerView } from './components/UatTrackerView';
import { UsersAccessView } from './components/UsersAccessView';
import { VendorMatrixView } from './components/VendorMatrixView';
import { ZoneScheduleView } from './components/ZoneScheduleView';
import {
  createSeedWorkspaceState,
  generateSeedInstallerReports,
  generateSeedProjectSchedules,
  INITIAL_MASTER_LISTS,
  LEGACY_PLACEHOLDER_ZONE_LEADS,
} from './data/seedData';
import {
  isLegacyPlaceholderList,
  LEGACY_PLACEHOLDER_BRANCHES,
  shouldUpgradeInstallByToUnified,
} from './data/staffDirectory';
import {
  AuthProviderKind,
  fetchAuthSession,
  signOutAccount,
} from './services/authService';
import {
  fetchCloudflareWorkspace,
  saveCloudflareWorkspace,
} from './services/cloudflareSync';
import {
  dispatchTelegramAlert,
  isUatCompletedStatus,
  loadTelegramAlertSettings,
  saveTelegramAlertSettings,
  TelegramAlertSettings,
  TelegramDispatchResult,
} from './services/telegramAlerts';
import {
  InstallerReportRecord,
  LiveTerminal,
  MasterListKey,
  MerchantPinChangeRecord,
  NavSection,
  OnSiteActionRecord,
  PosWorkspaceState,
  ToastMessage,
  UatTerminal,
  VendorInfo,
  ZoneScheduleRecord,
} from './types/pos';
import {
  appendActivityLog,
  createActivityEntry,
  CreateActivityInput,
  diffObjectFields,
  INSTALLER_FIELD_LABELS,
  LIVE_FIELD_LABELS,
  MAX_ACTIVITY_LOGS,
  ON_SITE_ACTION_FIELD_LABELS,
  PIN_LOG_FIELD_LABELS,
  summarizeListDiff,
  UAT_FIELD_LABELS,
  VENDOR_FIELD_LABELS,
  ZONE_SCHEDULE_FIELD_LABELS,
} from './utils/activityLog';
import { exportFullWorkbook, parseWorkbookFile } from './utils/excelSync';
import {
  buildEffectiveDuplicateAlerts,
  deduplicateInstallerRecords,
  isMidTidMismatch,
  normalizeIdentifier,
  normalizeInstallType,
  normalizeMerchantStatus,
  sanitizeSavedDuplicateAlerts,
  syncSavedDuplicateAlerts,
} from './utils/installerHelpers';
import { deriveBranchesFromInstallBy, parseInstallByEntry } from './utils/staffEntryHelpers';
import { initTelegramWebApp, syncTelegramThemeColors } from './utils/telegramWebApp';
import { useTheme } from './utils/theme';
import { getTodayIsoDate, normalizeLiveMonthLabel } from './utils/uatHelpers';

const STORAGE_KEY = 'operation_workspace_pos_v1';
const UI_MODE_STORAGE_KEY = 'operation_workspace_ui_mode_v1';
const PROJECT_SCHEDULE_SAMPLE_FLAG = 'project_schedule_samples_seeded_v1';
let seededProjectSamplesOnBoot = false;

type AppUiMode = 'workspace' | 'scanner';

function getInitialUiMode(): AppUiMode {
  if (typeof window === 'undefined') return 'workspace';
  try {
    const params = new URLSearchParams(window.location.search);
    const paramMode = params.get('mode')?.toLowerCase();
    const hash = window.location.hash.toLowerCase();
    if (paramMode === 'scanner' || hash === '#scanner') return 'scanner';
    if (paramMode === 'workspace' || hash === '#workspace') return 'workspace';

    const saved = localStorage.getItem(UI_MODE_STORAGE_KEY);
    if (saved === 'scanner' || saved === 'workspace') return saved;

    if (window.matchMedia('(max-width: 767px)').matches) return 'scanner';
  } catch {
    // Fallback to workspace
  }
  return 'workspace';
}

const SECTION_TITLES: Record<NavSection, { title: string; sourceSheet: string }> = {
  dashboard: { title: 'Dashboard & Monthly Summary', sourceSheet: 'DB & Monthly POS Summary' },
  uat: { title: 'UAT', sourceSheet: 'POS UAT' },
  live: { title: 'Integrations Live', sourceSheet: 'Integration' },
  monthlyInstaller: { title: 'Installation Log', sourceSheet: 'Monthly by Installer' },
  zoneSchedule: { title: 'Project Schedule', sourceSheet: 'POS Installation Schedule' },
  monthlyPin: { title: 'Merchant change PIN', sourceSheet: 'Monthly PIN Requests' },
  onSiteAction: { title: 'On-Site Action', sourceSheet: 'Field Support Requests' },
  duplicateAlerts: { title: 'Duplicate Alerts', sourceSheet: 'MID, Serial & TID/MID Check' },
  vendors: { title: 'Vendor Matrix', sourceSheet: 'Vendor Information' },
  lists: { title: 'Master Lists', sourceSheet: 'List' },
  users: { title: 'User Access', sourceSheet: 'Roles & Permissions' },
  activityLog: { title: 'Activity Log', sourceSheet: 'Audit Trail' },
};

function loadInitialState(): PosWorkspaceState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PosWorkspaceState;
      if (
        parsed &&
        Array.isArray(parsed.uatTerminals) &&
        Array.isArray(parsed.liveTerminals) &&
        Array.isArray(parsed.vendors) &&
        parsed.masterLists
      ) {
        return {
          ...parsed,
          uatTerminals: parsed.uatTerminals.map((u) => ({
            ...u,
            branchCode: u.branchCode ?? '',
            branchName: u.branchName ?? '',
          })),
          liveTerminals: parsed.liveTerminals.map((l) => ({
            ...l,
            month: normalizeLiveMonthLabel(l.month, l.integratedDate),
            installerName: l.installerName ?? '',
            branchCode: l.branchCode ?? '',
            branchName: l.branchName ?? '',
          })),
          masterLists: {
            ...INITIAL_MASTER_LISTS,
            ...parsed.masterLists,
            installBy:
              !Array.isArray(parsed.masterLists.installBy) ||
              shouldUpgradeInstallByToUnified(parsed.masterLists.installBy)
                ? INITIAL_MASTER_LISTS.installBy
                : parsed.masterLists.installBy,
            zoneLead:
              !Array.isArray(parsed.masterLists.zoneLead) ||
              parsed.masterLists.zoneLead.length === 0 ||
              isLegacyPlaceholderList(parsed.masterLists.zoneLead, LEGACY_PLACEHOLDER_ZONE_LEADS)
                ? INITIAL_MASTER_LISTS.zoneLead
                : parsed.masterLists.zoneLead,
            branches:
              !Array.isArray(parsed.masterLists.branches) ||
              isLegacyPlaceholderList(parsed.masterLists.branches, LEGACY_PLACEHOLDER_BRANCHES)
                ? INITIAL_MASTER_LISTS.branches
                : parsed.masterLists.branches,
          },
          merchantPinLogs: Array.isArray(parsed.merchantPinLogs)
            ? parsed.merchantPinLogs
            : [],
          onSiteActions: Array.isArray(parsed.onSiteActions)
            ? parsed.onSiteActions.map((a, idx) => ({
                ...a,
                no: a.no || idx + 1,
                branchCode: a.branchCode ?? '',
                branchName: a.branchName ?? '',
                remark: a.remark ?? '',
              }))
            : [],
          zoneSchedules: (() => {
            const hasSeededSamples = (() => {
              try {
                return localStorage.getItem(PROJECT_SCHEDULE_SAMPLE_FLAG) === '1';
              } catch {
                return true;
              }
            })();
            if (
              !Array.isArray(parsed.zoneSchedules) ||
              (parsed.zoneSchedules.length === 0 && !hasSeededSamples)
            ) {
              seededProjectSamplesOnBoot = true;
              try {
                localStorage.setItem(PROJECT_SCHEDULE_SAMPLE_FLAG, '1');
              } catch {
                // Ignore storage write errors
              }
              return generateSeedProjectSchedules();
            }
            return parsed.zoneSchedules.map((z, idx) => {
              const scheduleDate = z.scheduleDate || z.actionDate || '';
              const actionDate = z.actionDate ?? '';
              const projectName = z.projectName || z.zoneName || '';
              return {
                ...z,
                no: z.no || idx + 1,
                scheduleDate,
                actionDate,
                timeSlot: z.timeSlot ?? 'Full Day (08:30–17:00)',
                zoneName: projectName,
                projectName,
                serialNumber: z.serialNumber ?? '',
                tid: z.tid ?? '',
                mid: z.mid ?? '',
                merchantOutlet: z.merchantOutlet ?? '',
                location: z.location ?? '',
                address: z.address ?? '',
                zoneLead: z.zoneLead ?? '',
                assignedStaff: z.assignedStaff ?? '',
                branchCode: z.branchCode ?? '',
                branchName: z.branchName ?? '',
                targetCount: Number.isFinite(Number(z.targetCount))
                  ? Math.max(0, Number(z.targetCount))
                  : 0,
                status: z.status ?? 'Scheduled',
                remark: z.remark ?? '',
              };
            });
          })(),
          installerReports: (() => {
            if (!Array.isArray(parsed.installerReports)) {
              return generateSeedInstallerReports(parsed.liveTerminals);
            }
            const normalizedRows = parsed.installerReports.map((r, idx) => {
              const normalizedStatus = normalizeMerchantStatus(r.merchantStatus);
              const installType =
                r.installType !== undefined
                  ? normalizeInstallType(r.installType)
                  : normalizedStatus === 'REPLACE'
                    ? 'Replace'
                    : normalizedStatus === 'NEW'
                      ? 'New Install'
                      : '';
              return {
                ...r,
                no: r.no || idx + 1,
                installType,
                merchantStatus: normalizedStatus,
                zoneLead: r.zoneLead?.trim()
                  ? r.zoneLead.trim()
                  : /^inst-\d{4}$/.test(r.id)
                    ? INITIAL_MASTER_LISTS.zoneLead[idx % INITIAL_MASTER_LISTS.zoneLead.length] ?? ''
                    : '',
              };
            });
            return deduplicateInstallerRecords(normalizedRows).cleaned;
          })(),
          savedDuplicateAlerts: sanitizeSavedDuplicateAlerts(parsed.savedDuplicateAlerts),
          dismissedDuplicateAlertKeys: Array.isArray(parsed.dismissedDuplicateAlertKeys)
            ? parsed.dismissedDuplicateAlertKeys.filter((k) => typeof k === 'string')
            : undefined,
          activityLogs: Array.isArray(parsed.activityLogs)
            ? parsed.activityLogs.slice(0, MAX_ACTIVITY_LOGS)
            : [],
        };
      }
    }
  } catch {
    // Fallback to seed data if storage is unreadable
  }
  return createSeedWorkspaceState();
}

export default function App() {
  const { isDark, toggleTheme } = useTheme();
  const [workspace, setWorkspace] = useState<PosWorkspaceState>(loadInitialState);
  const [authChecked, setAuthChecked] = useState(false);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authProvider, setAuthProvider] = useState<AuthProviderKind>('local_server');
  const [kvConfigured, setKvConfigured] = useState(false);
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [uiMode, setUiMode] = useState<AppUiMode>(getInitialUiMode);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [headerSearch, setHeaderSearch] = useState('');
  const [headerSearchOpen, setHeaderSearchOpen] = useState(false);
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [cloudflareSyncEnabled, setCloudflareSyncEnabled] = useState(false);

  // Cross-view filters
  const [uatQuickFilter, setUatQuickFilter] = useState<UatQuickFilter>('All');
  const [uatVendorFilter, setUatVendorFilter] = useState('');
  const [liveLocationFilter, setLiveLocationFilter] = useState('');
  const [livePosTypeFilter, setLivePosTypeFilter] = useState('');
  const [liveVendorFilter, setLiveVendorFilter] = useState('');
  const [liveYearFilter, setLiveYearFilter] = useState('');
  const [liveMonthFilter, setLiveMonthFilter] = useState('');
  const [liveInstallerFilter, setLiveInstallerFilter] = useState('');
  const [liveMissingCompanyOnly, setLiveMissingCompanyOnly] = useState(false);

  // Modals
  const [uatModalOpen, setUatModalOpen] = useState(false);
  const [editingUat, setEditingUat] = useState<UatTerminal | null>(null);
  const [liveModalOpen, setLiveModalOpen] = useState(false);
  const [editingLive, setEditingLive] = useState<LiveTerminal | null>(null);
  const [promoteUatTarget, setPromoteUatTarget] = useState<UatTerminal | null>(null);
  const [telegramModalOpen, setTelegramModalOpen] = useState(false);
  const [telegramSettings, setTelegramSettings] = useState<TelegramAlertSettings>(
    loadTelegramAlertSettings
  );

  const fileInputRef = useRef<HTMLInputElement>(null);
  const headerSearchRef = useRef<HTMLDivElement>(null);
  const newMenuRef = useRef<HTMLDivElement>(null);
  const hasMutatedRef = useRef(false);
  const skipNextAutoSyncRef = useRef(false);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (headerSearchRef.current && !headerSearchRef.current.contains(target)) {
        setHeaderSearchOpen(false);
      }
      if (newMenuRef.current && !newMenuRef.current.contains(target)) {
        setNewMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const addToast = useCallback(
    (type: ToastMessage['type'], title: string, description?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, type, title, description }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Debounced local cache persistence so edits never stall the main thread
  const latestWorkspaceRef = useRef(workspace);
  const pendingPersistTimerRef = useRef<number | null>(null);
  latestWorkspaceRef.current = workspace;

  const persistLocalWorkspaceNow = useCallback((state: PosWorkspaceState): boolean => {
    if (pendingPersistTimerRef.current !== null) {
      window.clearTimeout(pendingPersistTimerRef.current);
      pendingPersistTimerRef.current = null;
    }
    latestWorkspaceRef.current = state;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch {
      return false;
    }
  }, []);

  const flushLocalWorkspaceCache = useCallback(() => {
    persistLocalWorkspaceNow(latestWorkspaceRef.current);
  }, [persistLocalWorkspaceNow]);

  useEffect(() => {
    if (pendingPersistTimerRef.current !== null) {
      window.clearTimeout(pendingPersistTimerRef.current);
    }
    pendingPersistTimerRef.current = window.setTimeout(() => {
      pendingPersistTimerRef.current = null;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(latestWorkspaceRef.current));
      } catch {
        // Ignore quota errors gracefully
      }
    }, 400);
    return () => {
      if (pendingPersistTimerRef.current !== null) {
        window.clearTimeout(pendingPersistTimerRef.current);
        pendingPersistTimerRef.current = null;
      }
    };
  }, [workspace]);

  useEffect(() => {
    const handlePageHide = () => flushLocalWorkspaceCache();
    window.addEventListener('beforeunload', handlePageHide);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      window.removeEventListener('beforeunload', handlePageHide);
      window.removeEventListener('pagehide', handlePageHide);
      flushLocalWorkspaceCache();
    };
  }, [flushLocalWorkspaceCache]);

  // Initialize Telegram WebApp viewport / safe-area insets when opened from a Telegram bot
  useEffect(() => {
    return initTelegramWebApp(isDark);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    syncTelegramThemeColors(isDark);
  }, [isDark]);

  // Check Cloudflare / server authentication session on initial load
  useEffect(() => {
    let cancelled = false;
    void fetchAuthSession().then((session) => {
      if (cancelled) return;
      setAuthProvider(session.provider);
      setKvConfigured(session.kvConfigured);
      setAuthUser(session.authenticated ? session.user : null);
      setAuthChecked(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Load Cloudflare KV workspace when authenticated and bound on Cloudflare Worker
  useEffect(() => {
    if (!authUser) return;
    let cancelled = false;
    void fetchCloudflareWorkspace().then((res) => {
      if (cancelled || !res.enabled) return;
      setCloudflareSyncEnabled(true);
      if (res.workspace) {
        let needsSampleSeed = false;
        if (!Array.isArray(res.workspace.zoneSchedules) || res.workspace.zoneSchedules.length === 0) {
          if (seededProjectSamplesOnBoot) {
            needsSampleSeed = true;
          } else {
            try {
              if (localStorage.getItem(PROJECT_SCHEDULE_SAMPLE_FLAG) !== '1') {
                needsSampleSeed = true;
                localStorage.setItem(PROJECT_SCHEDULE_SAMPLE_FLAG, '1');
              }
            } catch {
              // Ignore storage access errors
            }
          }
        }
        if (needsSampleSeed) {
          seededProjectSamplesOnBoot = false;
          hasMutatedRef.current = true;
          setWorkspace({
            ...res.workspace,
            zoneSchedules: generateSeedProjectSchedules(),
          });
        } else {
          setWorkspace(res.workspace);
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [authUser]);

  // Debounced sync to Cloudflare KV when authenticated, enabled, and modified
  useEffect(() => {
    if (
      !authUser ||
      authUser.role === 'viewer' ||
      !cloudflareSyncEnabled ||
      !hasMutatedRef.current
    ) {
      return;
    }
    if (skipNextAutoSyncRef.current) {
      skipNextAutoSyncRef.current = false;
      return;
    }
    const timer = setTimeout(() => {
      void saveCloudflareWorkspace(workspace).catch((error) => {
        addToast(
          'error',
          'Cloudflare sync failed',
          error instanceof Error ? error.message : 'Saved locally, failed to update Cloudflare storage.'
        );
      });
    }, 800);
    return () => clearTimeout(timer);
  }, [authUser, cloudflareSyncEnabled, workspace, addToast]);

  const handleSignOut = useCallback(async () => {
    await signOutAccount();
    hasMutatedRef.current = false;
    setCloudflareSyncEnabled(false);
    setAuthUser(null);
    setMobileMenuOpen(false);
    addToast('info', 'Signed out', 'Your workspace session has been closed.');
  }, [addToast]);

  const effectiveDuplicateAlerts = useMemo(
    () =>
      buildEffectiveDuplicateAlerts(
        workspace.savedDuplicateAlerts,
        workspace.dismissedDuplicateAlertKeys,
        workspace.installerReports ?? [],
        workspace.liveTerminals ?? []
      ),
    [
      workspace.savedDuplicateAlerts,
      workspace.dismissedDuplicateAlertKeys,
      workspace.installerReports,
      workspace.liveTerminals,
    ]
  );

  const counts = useMemo(
    () => ({
      uatPending: workspace.uatTerminals.filter((u) => !u.returnDate?.trim()).length,
      liveTotal: workspace.liveTerminals.length,
      vendorsTotal: workspace.vendors.length,
      pinLogsTotal: (workspace.merchantPinLogs ?? []).length,
      onSiteActionsTotal: (workspace.onSiteActions ?? []).length,
      installerHold: (workspace.installerReports ?? []).filter(
        (r) => normalizeMerchantStatus(r.merchantStatus) === 'HOLD'
      ).length,
      installerDuplicates: effectiveDuplicateAlerts.length,
      zoneSchedulesUpcoming: (workspace.zoneSchedules ?? []).filter((z) => {
        const st = (z.status || '').trim().toLowerCase();
        return st === 'scheduled' || st === 'in progress';
      }).length,
    }),
    [
      workspace.uatTerminals,
      workspace.liveTerminals,
      workspace.vendors,
      workspace.merchantPinLogs,
      workspace.onSiteActions,
      workspace.installerReports,
      workspace.zoneSchedules,
      effectiveDuplicateAlerts,
    ]
  );

  const knownTelegramGroups = useMemo(() => {
    const set = new Set<string>();
    for (const u of workspace.uatTerminals) {
      if (u.telegramGroup?.trim()) set.add(u.telegramGroup.trim());
    }
    for (const l of workspace.liveTerminals) {
      if (l.groupTelegram?.trim()) set.add(l.groupTelegram.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [workspace.uatTerminals, workspace.liveTerminals]);

  const resolveStaffIdForName = useCallback(
    (name: string) => {
      const target = name.trim().toLowerCase();
      if (!target) return '';
      for (const raw of workspace.masterLists.installBy ?? []) {
        const parsed = parseInstallByEntry(raw);
        if (parsed.name.trim().toLowerCase() === target) {
          return parsed.staffId;
        }
      }
      return '';
    },
    [workspace.masterLists.installBy]
  );

  const notifyTelegramResult = useCallback(
    (result: TelegramDispatchResult, successTitle: string) => {
      if (result.sent) {
        addToast('success', successTitle, `Alert sent to Telegram group ${result.chatId}.`);
      } else if (result.error) {
        addToast('warning', 'Telegram alert not sent', result.error);
      }
    },
    [addToast]
  );

  const buildActivityEntry = useCallback(
    (input: CreateActivityInput) =>
      authUser ? createActivityEntry(authUser, input) : null,
    [authUser]
  );

  // Navigation helper from Dashboard & Vendor Matrix
  const handleNavigate = (
    section: NavSection,
    options?: {
      uatFilter?: UatQuickFilter;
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
  ) => {
    if (
      ((section === 'users' || section === 'activityLog') && authUser?.role !== 'admin') ||
      (section === 'duplicateAlerts' && authUser?.role === 'viewer')
    ) {
      return;
    }
    const canEditNow = authUser?.role !== 'viewer';
    setActiveSection(section);
    if (section === 'uat') {
      setUatQuickFilter(options?.uatFilter ?? 'All');
      setUatVendorFilter('');
      if (canEditNow && options?.editUatId) {
        const found = workspace.uatTerminals.find((u) => u.id === options.editUatId);
        if (found) {
          setEditingUat(found);
          setUatModalOpen(true);
        }
      }
    }
    if (section === 'live') {
      setLiveMissingCompanyOnly(Boolean(options?.liveMissingCompany));
      setLiveLocationFilter(options?.liveLocation ?? '');
      setLivePosTypeFilter(options?.livePosType ?? '');
      setLiveYearFilter(options?.liveYear ?? '');
      setLiveMonthFilter(options?.liveMonth ?? '');
      setLiveInstallerFilter(options?.liveInstaller ?? '');
      setLiveVendorFilter(options?.liveVendor ?? '');
      if (canEditNow && options?.editLiveId) {
        const found = workspace.liveTerminals.find((l) => l.id === options.editLiveId);
        if (found) {
          setEditingLive(found);
          setPromoteUatTarget(null);
          setLiveModalOpen(true);
        }
      }
    }
  };

  // UAT Actions
  const handleSaveUat = async (
    data: Omit<UatTerminal, 'id' | 'no'>,
    editingId?: string
  ) => {
    if (authUser?.role === 'viewer') return;
    hasMutatedRef.current = true;
    const existing = editingId
      ? workspace.uatTerminals.find((u) => u.id === editingId)
      : undefined;
    const wasCompleted = existing
      ? Boolean(existing.returnDate?.trim()) || isUatCompletedStatus(existing.posTestStatus)
      : false;
    const isNowCompleted =
      Boolean(data.returnDate?.trim()) || isUatCompletedStatus(data.posTestStatus);

    let targetRecord: UatTerminal;
    let nextUatList: UatTerminal[];
    if (editingId) {
      targetRecord = {
        ...data,
        id: editingId,
        no: existing?.no ?? 1,
      };
      nextUatList = workspace.uatTerminals.map((item) =>
        item.id === editingId ? targetRecord : item
      );
      const changes = existing
        ? diffObjectFields(
            existing as unknown as Record<string, unknown>,
            targetRecord as unknown as Record<string, unknown>,
            UAT_FIELD_LABELS as Partial<Record<string, string>>
          )
        : [];
      const logEntry =
        changes.length > 0 || !existing
          ? buildActivityEntry({
              section: 'UAT',
              action: 'updated',
              target: `${data.terminalName || 'UAT Unit'} (${data.serialNumber || data.mid || `#${targetRecord.no}`})`,
              changes,
            })
          : null;
      setWorkspace((prev) => ({
        ...prev,
        uatTerminals: prev.uatTerminals.map((item) =>
          item.id === editingId ? targetRecord : item
        ),
        activityLogs: logEntry
          ? appendActivityLog(prev.activityLogs, logEntry)
          : prev.activityLogs,
        lastUpdated: new Date().toISOString(),
      }));
      addToast('success', 'UAT terminal updated', `${data.terminalName} (${data.serialNumber})`);
    } else {
      const nextNo =
        workspace.uatTerminals.reduce((max, u) => Math.max(max, u.no), 0) + 1;
      targetRecord = {
        ...data,
        id: `uat-${Date.now()}`,
        no: nextNo,
      };
      nextUatList = [targetRecord, ...workspace.uatTerminals];
      const logEntry = buildActivityEntry({
        section: 'UAT',
        action: 'created',
        target: `${data.terminalName || 'UAT Unit'} (${data.serialNumber || data.mid || `#${nextNo}`})`,
        summary: `Assigned to ${data.installBy || 'Unassigned'} · Status: ${data.posTestStatus || '—'}`,
      });
      setWorkspace((prev) => ({
        ...prev,
        uatTerminals: [targetRecord, ...prev.uatTerminals],
        activityLogs: logEntry
          ? appendActivityLog(prev.activityLogs, logEntry)
          : prev.activityLogs,
        lastUpdated: new Date().toISOString(),
      }));
      addToast('success', 'UAT terminal issued', `${data.terminalName} assigned to ${data.installBy}`);
    }

    setUatModalOpen(false);
    setEditingUat(null);

    if (!wasCompleted && isNowCompleted) {
      const pendingUnits = nextUatList.filter(
        (u) => !u.returnDate?.trim() && !isUatCompletedStatus(u.posTestStatus)
      );
      const vendorPending = data.systemName
        ? pendingUnits.filter(
            (u) => u.systemName.trim().toLowerCase() === data.systemName.trim().toLowerCase()
          ).length
        : undefined;

      const alertResult = await dispatchTelegramAlert(telegramSettings, {
        eventType: 'uat_completed',
        terminalName: targetRecord.terminalName,
        serialNumber: targetRecord.serialNumber,
        mid: targetRecord.mid,
        posType: targetRecord.posType || targetRecord.terminalType,
        systemName: targetRecord.systemName,
        status: targetRecord.posTestStatus,
        installDate: targetRecord.installDate,
        returnDate: targetRecord.returnDate,
        staffId: resolveStaffIdForName(targetRecord.installBy),
        installBy: targetRecord.installBy,
        branchCode: targetRecord.branchCode,
        branchName: targetRecord.branchName,
        telegramGroup: targetRecord.telegramGroup,
        remarks: targetRecord.remarks,
        remainingPendingUat: pendingUnits.length,
        remainingVendorPendingUat: vendorPending,
      });
      notifyTelegramResult(alertResult, 'UAT completion alerted to Telegram');
    }
  };

  const handleMarkReturned = async (terminal: UatTerminal) => {
    if (authUser?.role === 'viewer') return;
    hasMutatedRef.current = true;
    const today = getTodayIsoDate();
    const nextUatList = workspace.uatTerminals.map((u) =>
      u.id === terminal.id
        ? {
            ...u,
            returnDate: today,
            posTestStatus: 'Returned to Stock',
          }
        : u
    );
    const logEntry = buildActivityEntry({
      section: 'UAT',
      action: 'updated',
      target: `${terminal.terminalName || 'UAT Unit'} (${terminal.serialNumber || terminal.mid || `#${terminal.no}`})`,
      summary: 'Marked as Returned',
      changes: diffObjectFields(
        terminal as unknown as Record<string, unknown>,
        {
          ...terminal,
          returnDate: today,
          posTestStatus: 'Returned to Stock',
        } as unknown as Record<string, unknown>,
        UAT_FIELD_LABELS as Partial<Record<string, string>>
      ),
    });
    setWorkspace((prev) => ({
      ...prev,
      uatTerminals: prev.uatTerminals.map((u) =>
        u.id === terminal.id
          ? {
              ...u,
              returnDate: today,
              posTestStatus: 'Returned to Stock',
            }
          : u
      ),
      activityLogs: logEntry
        ? appendActivityLog(prev.activityLogs, logEntry)
        : prev.activityLogs,
      lastUpdated: new Date().toISOString(),
    }));
    addToast(
      'success',
      'Terminal marked as Returned',
      `${terminal.serialNumber} return date set to ${today}.`
    );

    const pendingUnits = nextUatList.filter(
      (u) => !u.returnDate?.trim() && !isUatCompletedStatus(u.posTestStatus)
    );
    const vendorPending = terminal.systemName
      ? pendingUnits.filter(
          (u) => u.systemName.trim().toLowerCase() === terminal.systemName.trim().toLowerCase()
        ).length
      : undefined;

    const alertResult = await dispatchTelegramAlert(telegramSettings, {
      eventType: 'uat_completed',
      terminalName: terminal.terminalName,
      serialNumber: terminal.serialNumber,
      mid: terminal.mid,
      posType: terminal.posType || terminal.terminalType,
      systemName: terminal.systemName,
      status: 'Returned to Stock',
      installDate: terminal.installDate,
      returnDate: today,
      staffId: resolveStaffIdForName(terminal.installBy),
      installBy: terminal.installBy,
      branchCode: terminal.branchCode,
      branchName: terminal.branchName,
      telegramGroup: terminal.telegramGroup,
      remarks: terminal.remarks,
      remainingPendingUat: pendingUnits.length,
      remainingVendorPendingUat: vendorPending,
    });
    notifyTelegramResult(alertResult, 'UAT completion alerted to Telegram');
  };

  // Live & Promote Actions
  const handleSaveLive = async (
    data: Omit<LiveTerminal, 'id' | 'no'>,
    options: { editingId?: string; promoteUatId?: string }
  ) => {
    if (authUser?.role === 'viewer') return;
    hasMutatedRef.current = true;
    const today = getTodayIsoDate();
    let targetLive: LiveTerminal;
    const promotedUat = options.promoteUatId
      ? workspace.uatTerminals.find((u) => u.id === options.promoteUatId)
      : undefined;
    let nextLiveCount = workspace.liveTerminals.length;

    const normalizedMonth = normalizeLiveMonthLabel(data.month, data.integratedDate);
    if (options.editingId) {
      const existing = workspace.liveTerminals.find((l) => l.id === options.editingId);
      targetLive = {
        ...data,
        month: normalizedMonth,
        id: options.editingId,
        no: existing?.no ?? 1,
      };
      const changes = existing
        ? diffObjectFields(
            existing as unknown as Record<string, unknown>,
            targetLive as unknown as Record<string, unknown>,
            LIVE_FIELD_LABELS as Partial<Record<string, string>>
          )
        : [];
      const logEntry =
        changes.length > 0 || !existing
          ? buildActivityEntry({
              section: 'Integrations Live',
              action: 'updated',
              target: `${data.outletName || 'Live Terminal'} (TID ${data.tid || '—'})`,
              changes,
            })
          : null;
      setWorkspace((prev) => {
        const nextLiveTerminals = prev.liveTerminals.map((l) =>
          l.id === options.editingId ? targetLive : l
        );
        const nowIso = new Date().toISOString();
        const alertSync = syncSavedDuplicateAlerts({
          prevSaved: prev.savedDuplicateAlerts,
          prevDismissed: prev.dismissedDuplicateAlertKeys,
          prevRecords: prev.installerReports ?? [],
          prevLiveTerminals: prev.liveTerminals,
          nextRecords: prev.installerReports ?? [],
          nextLiveTerminals,
          nowIso,
        });
        return {
          ...prev,
          liveTerminals: nextLiveTerminals,
          ...alertSync,
          activityLogs: logEntry
            ? appendActivityLog(prev.activityLogs, logEntry)
            : prev.activityLogs,
          lastUpdated: nowIso,
        };
      });
      addToast('success', 'Live terminal updated', `${data.outletName} (TID ${data.tid})`);
      const mismatchCheck = isMidTidMismatch(data.mid, data.tid);
      if (mismatchCheck.mismatch) {
        addToast(
          'warning',
          'Duplicate / Mismatch alert',
          `Last 8 digits of MID (${mismatchCheck.midLast8}) do not match TID (${mismatchCheck.tidDigits}). Check Duplicate Alerts.`
        );
      }
    } else {
      const nextNo =
        workspace.liveTerminals.reduce((max, l) => Math.max(max, l.no), 0) + 1;
      targetLive = {
        ...data,
        month: normalizedMonth,
        id: `live-${Date.now()}`,
        no: nextNo,
      };
      nextLiveCount = workspace.liveTerminals.length + 1;
      const logEntry = buildActivityEntry({
        section: 'Integrations Live',
        action: 'created',
        target: `${data.outletName || 'Live Terminal'} (TID ${data.tid || '—'})`,
        summary: options.promoteUatId
          ? `Promoted from UAT${promotedUat ? ` (${promotedUat.serialNumber || promotedUat.terminalName})` : ''}`
          : `MID ${data.mid || '—'} · Installer: ${data.installerName || 'Unassigned'}`,
      });

      setWorkspace((prev) => {
        const nextLiveTerminals = [targetLive, ...prev.liveTerminals];
        const nowIso = new Date().toISOString();
        const alertSync = syncSavedDuplicateAlerts({
          prevSaved: prev.savedDuplicateAlerts,
          prevDismissed: prev.dismissedDuplicateAlertKeys,
          prevRecords: prev.installerReports ?? [],
          prevLiveTerminals: prev.liveTerminals,
          nextRecords: prev.installerReports ?? [],
          nextLiveTerminals,
          nowIso,
        });
        return {
          ...prev,
          liveTerminals: nextLiveTerminals,
          uatTerminals: options.promoteUatId
            ? prev.uatTerminals.map((u) =>
                u.id === options.promoteUatId
                  ? {
                      ...u,
                      returnDate: today,
                      posTestStatus: 'Returned to Stock',
                      remarks: u.remarks
                        ? `${u.remarks} | Promoted to Live (TID ${data.tid})`
                        : `Promoted to Live (TID ${data.tid})`,
                    }
                  : u
              )
            : prev.uatTerminals,
          ...alertSync,
          activityLogs: logEntry
            ? appendActivityLog(prev.activityLogs, logEntry)
            : prev.activityLogs,
          lastUpdated: nowIso,
        };
      });

      if (options.promoteUatId) {
        addToast(
          'success',
          'Promoted UAT to Live',
          `${data.outletName} (TID ${data.tid}) added to Live Terminals and UAT marked Returned.`
        );
      } else {
        addToast('success', 'Live terminal added', `${data.outletName} (TID ${data.tid})`);
      }
      const mismatchCheck = isMidTidMismatch(data.mid, data.tid);
      if (mismatchCheck.mismatch) {
        addToast(
          'warning',
          'Duplicate / Mismatch alert',
          `Last 8 digits of MID (${mismatchCheck.midLast8}) do not match TID (${mismatchCheck.tidDigits}). Check Duplicate Alerts.`
        );
      }
    }

    setLiveModalOpen(false);
    setEditingLive(null);
    setPromoteUatTarget(null);

    if (!options.editingId) {
      const alertResult = await dispatchTelegramAlert(telegramSettings, {
        eventType: promotedUat ? 'uat_promoted_live' : 'live_added',
        terminalName: targetLive.outletName,
        serialNumber: promotedUat?.serialNumber,
        tid: targetLive.tid,
        mid: targetLive.mid,
        posType: targetLive.posType,
        systemName: targetLive.systemCompany,
        status: targetLive.status,
        location: targetLive.location,
        serviceType: targetLive.serviceType,
        returnDate: promotedUat ? today : undefined,
        integratedDate: targetLive.integratedDate,
        staffId: resolveStaffIdForName(targetLive.installerName),
        installBy: targetLive.installerName,
        branchCode: targetLive.branchCode,
        branchName: targetLive.branchName,
        telegramGroup: targetLive.groupTelegram,
        remarks: targetLive.remark,
        totalLiveCount: nextLiveCount,
      });
      notifyTelegramResult(
        alertResult,
        promotedUat ? 'UAT promotion alerted to Telegram' : 'Live terminal alerted to Telegram'
      );
    }
  };

  // Vendor Actions
  const handleUpdateVendor = async (updated: VendorInfo) => {
    if (authUser?.role === 'viewer') return;
    hasMutatedRef.current = true;
    const existing = workspace.vendors.find((v) => v.id === updated.id);
    const changes = existing
      ? diffObjectFields(
          existing as unknown as Record<string, unknown>,
          updated as unknown as Record<string, unknown>,
          VENDOR_FIELD_LABELS as Partial<Record<string, string>>
        )
      : [];
    const logEntry =
      changes.length > 0 || !existing
        ? buildActivityEntry({
            section: 'Vendor Matrix',
            action: 'updated',
            target: updated.vendorName || 'Vendor',
            changes,
          })
        : null;
    setWorkspace((prev) => ({
      ...prev,
      vendors: prev.vendors.map((v) => (v.id === updated.id ? updated : v)),
      activityLogs: logEntry
        ? appendActivityLog(prev.activityLogs, logEntry)
        : prev.activityLogs,
      lastUpdated: new Date().toISOString(),
    }));
    addToast('success', 'Vendor updated', `${updated.vendorName} saved.`);
  };

  const handleAddVendor = async (vendor: Omit<VendorInfo, 'id'>) => {
    if (authUser?.role === 'viewer') return;
    hasMutatedRef.current = true;
    const newItem: VendorInfo = {
      ...vendor,
      id: `v-${Date.now()}`,
    };
    const hasInList = workspace.masterLists.systemTeam.some(
      (s) => s.toLowerCase() === vendor.vendorName.toLowerCase()
    );
    const nextSystemTeam = hasInList
      ? undefined
      : [...workspace.masterLists.systemTeam, vendor.vendorName];
    const logEntry = buildActivityEntry({
      section: 'Vendor Matrix',
      action: 'created',
      target: vendor.vendorName || 'Vendor',
      summary: `Readiness: ${vendor.readinessStatus || '—'}${nextSystemTeam ? ' · Added to System Team' : ''}`,
    });

    setWorkspace((prev) => ({
      ...prev,
      vendors: [...prev.vendors, newItem],
      masterLists: nextSystemTeam
        ? { ...prev.masterLists, systemTeam: nextSystemTeam }
        : prev.masterLists,
      activityLogs: logEntry
        ? appendActivityLog(prev.activityLogs, logEntry)
        : prev.activityLogs,
      lastUpdated: new Date().toISOString(),
    }));
    addToast('success', 'Vendor added', `${vendor.vendorName} added to Matrix & System Team.`);
  };

  const handleViewVendorTerminals = (vendorName: string, target: 'live' | 'uat') => {
    if (target === 'live') {
      setLiveVendorFilter(vendorName);
      setLiveMissingCompanyOnly(false);
      setLiveLocationFilter('');
      setLivePosTypeFilter('');
      setLiveYearFilter('');
      setLiveMonthFilter('');
      setLiveInstallerFilter('');
      setActiveSection('live');
    } else {
      setUatVendorFilter(vendorName);
      setUatQuickFilter('All');
      setActiveSection('uat');
    }
  };

  // Merchant PIN Change Actions
  const handleSaveMerchantPinLog = (
    data: Omit<MerchantPinChangeRecord, 'id'>,
    editingId?: string
  ) => {
    if (authUser?.role === 'viewer') return;
    hasMutatedRef.current = true;
    if (editingId) {
      const existing = (workspace.merchantPinLogs ?? []).find((i) => i.id === editingId);
      const nextRecord = { ...data, id: editingId };
      const changes = existing
        ? diffObjectFields(
            existing as unknown as Record<string, unknown>,
            nextRecord as unknown as Record<string, unknown>,
            PIN_LOG_FIELD_LABELS as Partial<Record<string, string>>
          )
        : [];
      const logEntry =
        changes.length > 0 || !existing
          ? buildActivityEntry({
              section: 'Merchant change PIN',
              action: 'updated',
              target: `${data.outletName || 'PIN Record'} (${data.tid || data.mid || '—'})`,
              changes,
            })
          : null;
      setWorkspace((prev) => ({
        ...prev,
        merchantPinLogs: (prev.merchantPinLogs ?? []).map((item) =>
          item.id === editingId ? nextRecord : item
        ),
        activityLogs: logEntry
          ? appendActivityLog(prev.activityLogs, logEntry)
          : prev.activityLogs,
        lastUpdated: new Date().toISOString(),
      }));
      addToast('success', 'PIN change updated', `${data.outletName} (${data.tid || data.mid})`);
    } else {
      const nextRecord: MerchantPinChangeRecord = {
        ...data,
        id: `pin-${Date.now()}`,
      };
      const logEntry = buildActivityEntry({
        section: 'Merchant change PIN',
        action: 'created',
        target: `${data.outletName || 'PIN Record'} (${data.tid || data.mid || '—'})`,
        summary: `${data.pinAction} · Status: ${data.status}`,
      });
      setWorkspace((prev) => ({
        ...prev,
        merchantPinLogs: [nextRecord, ...(prev.merchantPinLogs ?? [])],
        activityLogs: logEntry
          ? appendActivityLog(prev.activityLogs, logEntry)
          : prev.activityLogs,
        lastUpdated: new Date().toISOString(),
      }));
      addToast('success', 'PIN change logged', `${data.outletName} (${data.pinAction})`);
    }
  };

  const handleTogglePinLogStatus = (record: MerchantPinChangeRecord) => {
    if (authUser?.role === 'viewer') return;
    hasMutatedRef.current = true;
    const order = ['Pending', 'Completed', 'Verified'];
    const idx = order.findIndex((s) => s.toLowerCase() === record.status.toLowerCase());
    const nextStatus = order[(idx + 1) % order.length];
    const logEntry = buildActivityEntry({
      section: 'Merchant change PIN',
      action: 'updated',
      target: `${record.outletName || 'PIN Record'} (${record.tid || record.mid || '—'})`,
      changes: [{ field: 'Status', before: record.status || '—', after: nextStatus }],
    });
    setWorkspace((prev) => ({
      ...prev,
      merchantPinLogs: (prev.merchantPinLogs ?? []).map((item) =>
        item.id === record.id ? { ...item, status: nextStatus } : item
      ),
      activityLogs: logEntry
        ? appendActivityLog(prev.activityLogs, logEntry)
        : prev.activityLogs,
      lastUpdated: new Date().toISOString(),
    }));
    addToast('info', 'PIN status updated', `${record.outletName} marked as ${nextStatus}.`);
  };

  const handleDeleteMerchantPinLog = (id: string) => {
    if (authUser?.role === 'viewer') return;
    hasMutatedRef.current = true;
    const existing = (workspace.merchantPinLogs ?? []).find((i) => i.id === id);
    const logEntry = buildActivityEntry({
      section: 'Merchant change PIN',
      action: 'deleted',
      target: existing
        ? `${existing.outletName || 'PIN Record'} (${existing.tid || existing.mid || '—'})`
        : id,
      summary: existing ? `${existing.pinAction} · ${existing.status}` : undefined,
    });
    setWorkspace((prev) => ({
      ...prev,
      merchantPinLogs: (prev.merchantPinLogs ?? []).filter((item) => item.id !== id),
      activityLogs: logEntry
        ? appendActivityLog(prev.activityLogs, logEntry)
        : prev.activityLogs,
      lastUpdated: new Date().toISOString(),
    }));
    addToast('info', 'PIN record removed', 'Deleted entry from Merchant change PIN log.');
  };

  // On-Site Action Report Actions
  const handleSaveOnSiteAction = (
    data: Omit<OnSiteActionRecord, 'id' | 'no'>,
    editingId?: string
  ) => {
    if (authUser?.role === 'viewer') return;
    hasMutatedRef.current = true;
    if (editingId) {
      const existing = (workspace.onSiteActions ?? []).find((i) => i.id === editingId);
      const nextRecord: OnSiteActionRecord = {
        ...data,
        id: editingId,
        no: existing?.no ?? 1,
      };
      const changes = existing
        ? diffObjectFields(
            existing as unknown as Record<string, unknown>,
            nextRecord as unknown as Record<string, unknown>,
            ON_SITE_ACTION_FIELD_LABELS as Partial<Record<string, string>>
          )
        : [];
      const logEntry =
        changes.length > 0 || !existing
          ? buildActivityEntry({
              section: 'On-Site Action',
              action: 'updated',
              target: `${data.terminalName || 'On-Site Action'} (${data.serialNumber || data.branchCode || '—'})`,
              changes,
            })
          : null;
      setWorkspace((prev) => ({
        ...prev,
        onSiteActions: (prev.onSiteActions ?? []).map((item) =>
          item.id === editingId ? nextRecord : item
        ),
        activityLogs: logEntry
          ? appendActivityLog(prev.activityLogs, logEntry)
          : prev.activityLogs,
        lastUpdated: new Date().toISOString(),
      }));
      addToast('success', 'On-Site Action updated', `${data.terminalName} (${data.issueRequestType})`);
    } else {
      const current = workspace.onSiteActions ?? [];
      const nextNo = current.reduce((max, r) => Math.max(max, r.no || 0), 0) + 1;
      const nextRecord: OnSiteActionRecord = {
        ...data,
        id: `osa-${Date.now()}`,
        no: nextNo,
      };
      const logEntry = buildActivityEntry({
        section: 'On-Site Action',
        action: 'created',
        target: `${data.terminalName || 'On-Site Action'} (${data.serialNumber || data.branchCode || '—'})`,
        summary: `${data.issueRequestType} · Status: ${data.status}`,
      });
      setWorkspace((prev) => ({
        ...prev,
        onSiteActions: [nextRecord, ...(prev.onSiteActions ?? [])],
        activityLogs: logEntry
          ? appendActivityLog(prev.activityLogs, logEntry)
          : prev.activityLogs,
        lastUpdated: new Date().toISOString(),
      }));
      addToast('success', 'On-Site Action logged', `${data.terminalName} (${data.issueRequestType})`);
    }
  };

  const handleToggleOnSiteActionStatus = (record: OnSiteActionRecord) => {
    if (authUser?.role === 'viewer') return;
    hasMutatedRef.current = true;
    const order = ['Pending', 'In Progress', 'Completed'];
    const idx = order.findIndex((s) => s.toLowerCase() === (record.status || '').toLowerCase());
    const nextStatus = order[(idx + 1) % order.length];
    const nextActionDate =
      nextStatus === 'Completed' && !record.actionDate?.trim()
        ? getTodayIsoDate()
        : record.actionDate;
    const logEntry = buildActivityEntry({
      section: 'On-Site Action',
      action: 'updated',
      target: `${record.terminalName || 'On-Site Action'} (${record.serialNumber || record.branchCode || '—'})`,
      changes: [{ field: 'Status', before: record.status || '—', after: nextStatus }],
    });
    setWorkspace((prev) => ({
      ...prev,
      onSiteActions: (prev.onSiteActions ?? []).map((item) =>
        item.id === record.id
          ? { ...item, status: nextStatus, actionDate: nextActionDate }
          : item
      ),
      activityLogs: logEntry
        ? appendActivityLog(prev.activityLogs, logEntry)
        : prev.activityLogs,
      lastUpdated: new Date().toISOString(),
    }));
    addToast('info', 'Status updated', `${record.terminalName} marked as ${nextStatus}.`);
  };

  const handleDeleteOnSiteAction = (id: string) => {
    if (authUser?.role === 'viewer') return;
    hasMutatedRef.current = true;
    const existing = (workspace.onSiteActions ?? []).find((i) => i.id === id);
    const logEntry = buildActivityEntry({
      section: 'On-Site Action',
      action: 'deleted',
      target: existing
        ? `${existing.terminalName || 'On-Site Action'} (${existing.serialNumber || existing.branchCode || '—'})`
        : id,
      summary: existing ? `${existing.issueRequestType} · ${existing.status}` : undefined,
    });
    setWorkspace((prev) => {
      const remaining = (prev.onSiteActions ?? []).filter((item) => item.id !== id);
      return {
        ...prev,
        onSiteActions: remaining.map((item, idx) => ({ ...item, no: remaining.length - idx })),
        activityLogs: logEntry
          ? appendActivityLog(prev.activityLogs, logEntry)
          : prev.activityLogs,
        lastUpdated: new Date().toISOString(),
      };
    });
    addToast('info', 'On-Site Action removed', 'Deleted entry from On-Site Action report.');
  };

  // Project Schedule Actions
  const handleSaveZoneSchedule = (
    data: Omit<ZoneScheduleRecord, 'id' | 'no'>,
    editingId?: string
  ) => {
    if (authUser?.role === 'viewer') return;
    hasMutatedRef.current = true;
    if (editingId) {
      const existing = (workspace.zoneSchedules ?? []).find((z) => z.id === editingId);
      const nextRecord: ZoneScheduleRecord = {
        ...data,
        id: editingId,
        no: existing?.no ?? 1,
      };
      const changes = existing
        ? diffObjectFields(
            existing as unknown as Record<string, unknown>,
            nextRecord as unknown as Record<string, unknown>,
            ZONE_SCHEDULE_FIELD_LABELS as Partial<Record<string, string>>
          )
        : [];
      const labelTarget =
        data.merchantOutlet || data.projectName || data.zoneName || 'Project Schedule';
      const labelDate = data.scheduleDate || data.actionDate || '—';
      const logEntry =
        changes.length > 0 || !existing
          ? buildActivityEntry({
              section: 'Project Schedule',
              action: 'updated',
              target: `${labelTarget} (${labelDate})`,
              changes,
            })
          : null;
      setWorkspace((prev) => ({
        ...prev,
        zoneSchedules: (prev.zoneSchedules ?? []).map((item) =>
          item.id === editingId ? nextRecord : item
        ),
        activityLogs: logEntry
          ? appendActivityLog(prev.activityLogs, logEntry)
          : prev.activityLogs,
        lastUpdated: new Date().toISOString(),
      }));
      addToast(
        'success',
        'Project Schedule updated',
        `${data.projectName || data.zoneName} · ${data.zoneLead}`
      );
    } else {
      const current = workspace.zoneSchedules ?? [];
      const nextNo = current.reduce((max, r) => Math.max(max, r.no || 0), 0) + 1;
      const nextRecord: ZoneScheduleRecord = {
        ...data,
        id: `zs-${Date.now()}`,
        no: nextNo,
      };
      const labelTarget =
        data.merchantOutlet || data.projectName || data.zoneName || 'Project Schedule';
      const labelDate = data.scheduleDate || data.actionDate || '—';
      const logEntry = buildActivityEntry({
        section: 'Project Schedule',
        action: 'created',
        target: `${labelTarget} (${labelDate})`,
        summary: `Lead: ${data.zoneLead} · Status: ${data.status}`,
      });
      setWorkspace((prev) => ({
        ...prev,
        zoneSchedules: [nextRecord, ...(prev.zoneSchedules ?? [])],
        activityLogs: logEntry
          ? appendActivityLog(prev.activityLogs, logEntry)
          : prev.activityLogs,
        lastUpdated: new Date().toISOString(),
      }));
      addToast(
        'success',
        'Project Schedule added',
        `${data.projectName || data.zoneName} · ${labelDate}`
      );
    }
    const otherSchedules = (workspace.zoneSchedules ?? []).filter((z) => z.id !== editingId);
    const scheduleIssues: string[] = [];
    const snKey = normalizeIdentifier(data.serialNumber);
    const tidKey = normalizeIdentifier(data.tid);
    const midKey = normalizeIdentifier(data.mid);
    if (snKey && otherSchedules.some((z) => normalizeIdentifier(z.serialNumber) === snKey)) {
      scheduleIssues.push(`Duplicate Serial (${data.serialNumber})`);
    }
    if (tidKey && otherSchedules.some((z) => normalizeIdentifier(z.tid) === tidKey)) {
      scheduleIssues.push(`Duplicate TID (${data.tid})`);
    }
    if (midKey && otherSchedules.some((z) => normalizeIdentifier(z.mid) === midKey)) {
      scheduleIssues.push(`Duplicate MID (${data.mid})`);
    }
    const scheduleMismatch = isMidTidMismatch(data.mid, data.tid);
    if (scheduleMismatch.mismatch) {
      scheduleIssues.push(
        `MID (...${scheduleMismatch.midLast8}) ≠ TID (${scheduleMismatch.tidDigits})`
      );
    }
    if (scheduleIssues.length > 0) {
      addToast(
        'warning',
        'Project Schedule duplicate/mismatch alert',
        scheduleIssues.join(' · ')
      );
    }
  };

  const handleToggleZoneScheduleStatus = (record: ZoneScheduleRecord) => {
    if (authUser?.role === 'viewer') return;
    hasMutatedRef.current = true;
    const order = ['Scheduled', 'In Progress', 'Completed', 'On Hold'];
    const idx = order.findIndex((s) => s.toLowerCase() === (record.status || '').toLowerCase());
    const nextStatus = order[(idx + 1) % order.length];
    const logEntry = buildActivityEntry({
      section: 'Project Schedule',
      action: 'updated',
      target: `${record.zoneName || 'Project Schedule'} (${record.scheduleDate || '—'})`,
      changes: [{ field: 'Status', before: record.status || '—', after: nextStatus }],
    });
    setWorkspace((prev) => ({
      ...prev,
      zoneSchedules: (prev.zoneSchedules ?? []).map((item) =>
        item.id === record.id ? { ...item, status: nextStatus } : item
      ),
      activityLogs: logEntry
        ? appendActivityLog(prev.activityLogs, logEntry)
        : prev.activityLogs,
      lastUpdated: new Date().toISOString(),
    }));
    addToast('info', 'Status updated', `${record.zoneName} marked as ${nextStatus}.`);
  };

  const handleDeleteZoneSchedule = (id: string) => {
    if (authUser?.role === 'viewer') return;
    hasMutatedRef.current = true;
    const existing = (workspace.zoneSchedules ?? []).find((z) => z.id === id);
    const logEntry = buildActivityEntry({
      section: 'Project Schedule',
      action: 'deleted',
      target: existing
        ? `${existing.zoneName || 'Project Schedule'} (${existing.scheduleDate || '—'})`
        : id,
      summary: existing ? `Lead: ${existing.zoneLead} · ${existing.status}` : undefined,
    });
    setWorkspace((prev) => {
      const remaining = (prev.zoneSchedules ?? []).filter((item) => item.id !== id);
      return {
        ...prev,
        zoneSchedules: remaining.map((item, idx) => ({ ...item, no: remaining.length - idx })),
        activityLogs: logEntry
          ? appendActivityLog(prev.activityLogs, logEntry)
          : prev.activityLogs,
        lastUpdated: new Date().toISOString(),
      };
    });
    addToast('info', 'Project Schedule removed', 'Deleted entry from Project Schedule.');
  };

  // Installer Name Table Actions
  const handleSaveInstallerReport = (
    data: Omit<InstallerReportRecord, 'id' | 'no'>,
    editingId?: string
  ) => {
    if (authUser?.role === 'viewer') return;
    hasMutatedRef.current = true;
    if (editingId) {
      const existing = (workspace.installerReports ?? []).find((i) => i.id === editingId);
      const nextRecord = { ...data, id: editingId, no: existing?.no ?? 1 };
      const changes = existing
        ? diffObjectFields(
            existing as unknown as Record<string, unknown>,
            nextRecord as unknown as Record<string, unknown>,
            INSTALLER_FIELD_LABELS as Partial<Record<string, string>>
          )
        : [];
      const logEntry =
        changes.length > 0 || !existing
          ? buildActivityEntry({
              section: 'Installation Log',
              action: 'updated',
              target: `${data.merchantName || 'Merchant'} (${data.mid || data.tid || data.serialNumber || `#${nextRecord.no}`})`,
              changes,
            })
          : null;
      setWorkspace((prev) => {
        const prevRecords = prev.installerReports ?? [];
        const nextRecords = prevRecords.map((item) =>
          item.id === editingId ? { ...data, id: editingId, no: item.no } : item
        );
        const nowIso = new Date().toISOString();
        const alertSync = syncSavedDuplicateAlerts({
          prevSaved: prev.savedDuplicateAlerts,
          prevDismissed: prev.dismissedDuplicateAlertKeys,
          prevRecords,
          prevLiveTerminals: prev.liveTerminals,
          nextRecords,
          nextLiveTerminals: prev.liveTerminals,
          nowIso,
        });
        return {
          ...prev,
          installerReports: nextRecords,
          ...alertSync,
          activityLogs: logEntry
            ? appendActivityLog(prev.activityLogs, logEntry)
            : prev.activityLogs,
          lastUpdated: nowIso,
        };
      });
      addToast('success', 'Installation updated', `${data.merchantName} (${data.tid || data.serialNumber})`);
      const prevInst = workspace.installerReports ?? [];
      const instIssues: string[] = [];
      const midKey = normalizeIdentifier(data.mid);
      if (
        midKey &&
        prevInst.some((r) => r.id !== editingId && normalizeIdentifier(r.mid) === midKey)
      ) {
        instIssues.push(`Duplicate MID (${data.mid})`);
      }
      const mismatchCheck = isMidTidMismatch(data.mid, data.tid);
      if (mismatchCheck.mismatch) {
        instIssues.push(`MID (...${mismatchCheck.midLast8}) ≠ TID (${mismatchCheck.tidDigits})`);
      }
      if (instIssues.length > 0) {
        addToast(
          'warning',
          'Duplicate / Mismatch alert saved',
          `${instIssues.join(' · ')} — review in Duplicate Alerts.`
        );
      }
    } else {
      const logEntry = buildActivityEntry({
        section: 'Installation Log',
        action: 'created',
        target: `${data.merchantName || 'Merchant'} (${data.mid || data.tid || data.serialNumber || 'New'})`,
        summary: `Install by: ${data.installBy || 'Unassigned'} · Status: ${data.merchantStatus || '—'}${data.installType ? ` · ${data.installType}` : ''}`,
      });
      setWorkspace((prev) => {
        const list = prev.installerReports ?? [];
        const nextNo = list.reduce((max, item) => Math.max(max, item.no || 0), 0) + 1;
        const nextRecord: InstallerReportRecord = {
          ...data,
          id: `inst-${Date.now()}`,
          no: nextNo,
        };
        const nextRecords = [nextRecord, ...list];
        const nowIso = new Date().toISOString();
        const alertSync = syncSavedDuplicateAlerts({
          prevSaved: prev.savedDuplicateAlerts,
          prevDismissed: prev.dismissedDuplicateAlertKeys,
          prevRecords: list,
          prevLiveTerminals: prev.liveTerminals,
          nextRecords,
          nextLiveTerminals: prev.liveTerminals,
          nowIso,
        });
        return {
          ...prev,
          installerReports: nextRecords,
          ...alertSync,
          activityLogs: logEntry
            ? appendActivityLog(prev.activityLogs, logEntry)
            : prev.activityLogs,
          lastUpdated: nowIso,
        };
      });
      addToast('success', 'Installation added', `${data.merchantName} assigned to ${data.installBy || 'Unassigned'}`);
      const prevInst = workspace.installerReports ?? [];
      const instIssues: string[] = [];
      const midKey = normalizeIdentifier(data.mid);
      if (midKey && prevInst.some((r) => normalizeIdentifier(r.mid) === midKey)) {
        instIssues.push(`Duplicate MID (${data.mid})`);
      }
      const mismatchCheck = isMidTidMismatch(data.mid, data.tid);
      if (mismatchCheck.mismatch) {
        instIssues.push(`MID (...${mismatchCheck.midLast8}) ≠ TID (${mismatchCheck.tidDigits})`);
      }
      if (instIssues.length > 0) {
        addToast(
          'warning',
          'Duplicate / Mismatch alert saved',
          `${instIssues.join(' · ')} — review in Duplicate Alerts.`
        );
      }
    }
  };

  const handleToggleInstallerMerchantStatus = (record: InstallerReportRecord) => {
    if (authUser?.role === 'viewer') return;
    hasMutatedRef.current = true;
    const order = ['NEW', 'REPLACE', 'HOLD'];
    const currentStatus = normalizeMerchantStatus(record.merchantStatus);
    const idx = order.indexOf(currentStatus);
    const nextStatus = order[(idx + 1) % order.length];
    const logEntry = buildActivityEntry({
      section: 'Installation Log',
      action: 'updated',
      target: `${record.merchantName || 'Merchant'} (${record.mid || record.tid || record.serialNumber || `#${record.no}`})`,
      changes: [{ field: 'Merchant Status', before: currentStatus, after: nextStatus }],
    });
    setWorkspace((prev) => {
      const nextState: PosWorkspaceState = {
        ...prev,
        installerReports: (prev.installerReports ?? []).map((item) =>
          item.id === record.id ? { ...item, merchantStatus: nextStatus } : item
        ),
        activityLogs: logEntry
          ? appendActivityLog(prev.activityLogs, logEntry)
          : prev.activityLogs,
        lastUpdated: new Date().toISOString(),
      };
      persistLocalWorkspaceNow(nextState);
      return nextState;
    });
    addToast(
      'info',
      'Status updated',
      `${record.merchantName || 'Merchant'} changed: ${currentStatus} → ${nextStatus}`
    );
  };

  const handleDeleteInstallerReport = (id: string) => {
    if (authUser?.role === 'viewer') return;
    hasMutatedRef.current = true;
    const existing = (workspace.installerReports ?? []).find((i) => i.id === id);
    const logEntry = buildActivityEntry({
      section: 'Installation Log',
      action: 'deleted',
      target: existing
        ? `${existing.merchantName || 'Merchant'} (${existing.mid || existing.tid || existing.serialNumber || `#${existing.no}`})`
        : id,
      summary: existing
        ? `MID ${existing.mid || '—'} · S/N ${existing.serialNumber || '—'} · Install by ${existing.installBy || 'Unassigned'}`
        : undefined,
    });
    setWorkspace((prev) => {
      const prevRecords = prev.installerReports ?? [];
      const nextRecords = prevRecords.filter((item) => item.id !== id);
      const nowIso = new Date().toISOString();
      const alertSync = syncSavedDuplicateAlerts({
        prevSaved: prev.savedDuplicateAlerts,
        prevDismissed: prev.dismissedDuplicateAlertKeys,
        prevRecords,
        prevLiveTerminals: prev.liveTerminals,
        nextRecords,
        nextLiveTerminals: prev.liveTerminals,
        nowIso,
      });
      return {
        ...prev,
        installerReports: nextRecords,
        ...alertSync,
        activityLogs: logEntry
          ? appendActivityLog(prev.activityLogs, logEntry)
          : prev.activityLogs,
        lastUpdated: nowIso,
      };
    });
    addToast('info', 'Installation removed', 'Deleted entry from Installation Log table. Alert remains kept until removed.');
  };

  const handleImportInstallerReports = (imported: InstallerReportRecord[]) => {
    if (authUser?.role !== 'admin') {
      addToast('error', 'Permission denied', 'Only admins can import data.');
      return;
    }
    hasMutatedRef.current = true;
    const { cleaned, removedCount } = deduplicateInstallerRecords(imported);
    const logEntry = buildActivityEntry({
      section: 'Installation Log',
      action: 'imported',
      target: `${cleaned.length.toLocaleString()} installation records`,
      summary: `Replaced previous ${(workspace.installerReports ?? []).length.toLocaleString()} rows via sheet import.${removedCount > 0 ? ` Auto-merged ${removedCount} duplicate row${removedCount === 1 ? '' : 's'}.` : ''}`,
    });
    const prevRecords = workspace.installerReports ?? [];
    const nowIso = new Date().toISOString();
    const alertSync = syncSavedDuplicateAlerts({
      prevSaved: workspace.savedDuplicateAlerts,
      prevDismissed: workspace.dismissedDuplicateAlertKeys,
      prevRecords,
      prevLiveTerminals: workspace.liveTerminals,
      nextRecords: cleaned,
      nextLiveTerminals: workspace.liveTerminals,
      nowIso,
    });
    const activeIssueCount = alertSync.savedDuplicateAlerts.filter((a) => a.isActive).length;
    const nextWorkspace: PosWorkspaceState = {
      ...workspace,
      installerReports: cleaned,
      ...alertSync,
      activityLogs: logEntry
        ? appendActivityLog(workspace.activityLogs, logEntry)
        : workspace.activityLogs,
      lastUpdated: nowIso,
    };
    const savedLocally = persistLocalWorkspaceNow(nextWorkspace);
    setWorkspace(nextWorkspace);
    if (!savedLocally && !cloudflareSyncEnabled) {
      addToast(
        'warning',
        'Imported — browser storage full',
        `Loaded ${cleaned.length.toLocaleString()} records, but local browser storage is full so changes may not persist after refresh.`
      );
      return;
    }
    addToast(
      'success',
      'Installation Log sheet imported',
      `Loaded ${cleaned.length.toLocaleString()} unique installation records${removedCount > 0 ? ` (merged ${removedCount} duplicate row${removedCount === 1 ? '' : 's'})` : ''}.`
    );
    if (activeIssueCount > 0) {
      addToast(
        'warning',
        'Duplicate / Mismatch alerts detected',
        `${activeIssueCount} active issue${activeIssueCount === 1 ? '' : 's'} found after import. Open Duplicate Alerts to review.`
      );
    }
  };

  const handleDeduplicateInstallerReports = () => {
    if (authUser?.role === 'viewer') return;
    const current = workspace.installerReports ?? [];
    const { cleaned, removedCount } = deduplicateInstallerRecords(current);
    if (removedCount === 0) {
      addToast('info', 'No duplicates found', 'All Installation Log records are already unique.');
      return;
    }
    hasMutatedRef.current = true;
    const logEntry = buildActivityEntry({
      section: 'Installation Log',
      action: 'updated',
      target: `Auto-merged ${removedCount} duplicate record${removedCount === 1 ? '' : 's'}`,
      summary: `Reduced from ${current.length.toLocaleString()} to ${cleaned.length.toLocaleString()} rows.`,
    });
    setWorkspace((prev) => {
      const prevRecords = prev.installerReports ?? [];
      const nowIso = new Date().toISOString();
      const alertSync = syncSavedDuplicateAlerts({
        prevSaved: prev.savedDuplicateAlerts,
        prevDismissed: prev.dismissedDuplicateAlertKeys,
        prevRecords,
        prevLiveTerminals: prev.liveTerminals,
        nextRecords: cleaned,
        nextLiveTerminals: prev.liveTerminals,
        nowIso,
      });
      return {
        ...prev,
        installerReports: cleaned,
        ...alertSync,
        activityLogs: logEntry
          ? appendActivityLog(prev.activityLogs, logEntry)
          : prev.activityLogs,
        lastUpdated: nowIso,
      };
    });
    addToast(
      'success',
      'Duplicates fixed',
      `Merged and removed ${removedCount} duplicate record${removedCount === 1 ? '' : 's'}. Previous alerts remain kept until removed.`
    );
  };

  const handleRemoveDuplicateAlert = (alertKey: string) => {
    if (authUser?.role !== 'admin') {
      addToast('error', 'Permission denied', 'Only admins can remove duplicate alerts.');
      return;
    }
    const target = effectiveDuplicateAlerts.find((a) => a.key === alertKey);
    hasMutatedRef.current = true;
    const logEntry = buildActivityEntry({
      section: 'Duplicate Alerts',
      action: 'deleted',
      target: target ? target.label : alertKey,
      summary: target
        ? (() => {
            const count =
              target.records.length > 0
                ? target.records.length
                : (target.liveMatches?.length ?? 0);
            return `Removed ${target.isActive ? 'active' : 'kept'} ${target.kind} alert (${count} record${count === 1 ? '' : 's'}).`;
          })()
        : 'Removed alert from Duplicate Alerts.',
    });
    setWorkspace((prev) => {
      const nowIso = new Date().toISOString();
      const synced = syncSavedDuplicateAlerts({
        prevSaved: prev.savedDuplicateAlerts,
        prevDismissed: prev.dismissedDuplicateAlertKeys,
        prevRecords: prev.installerReports ?? [],
        prevLiveTerminals: prev.liveTerminals,
        nextRecords: prev.installerReports ?? [],
        nextLiveTerminals: prev.liveTerminals,
        nowIso,
      });
      const removedAlert = synced.savedDuplicateAlerts.find((a) => a.key === alertKey);
      const nextSaved = synced.savedDuplicateAlerts.filter((a) => a.key !== alertKey);
      const nextDismissed = new Set(synced.dismissedDuplicateAlertKeys);
      if (removedAlert?.isActive) {
        nextDismissed.add(alertKey);
      }
      return {
        ...prev,
        savedDuplicateAlerts: nextSaved,
        dismissedDuplicateAlertKeys: Array.from(nextDismissed),
        activityLogs: logEntry
          ? appendActivityLog(prev.activityLogs, logEntry)
          : prev.activityLogs,
        lastUpdated: nowIso,
      };
    });
    addToast(
      'info',
      'Alert removed',
      target ? `Removed "${target.label}" from Duplicate Alerts.` : 'Removed alert from Duplicate Alerts.'
    );
  };

  const handleClearResolvedDuplicateAlerts = () => {
    if (authUser?.role !== 'admin') {
      addToast('error', 'Permission denied', 'Only admins can remove duplicate alerts.');
      return;
    }
    const resolvedCount = effectiveDuplicateAlerts.filter((a) => !a.isActive).length;
    if (resolvedCount === 0) return;
    hasMutatedRef.current = true;
    const logEntry = buildActivityEntry({
      section: 'Duplicate Alerts',
      action: 'deleted',
      target: `Cleared ${resolvedCount} resolved alert${resolvedCount === 1 ? '' : 's'}`,
      summary: 'Removed kept alerts whose source issue was already fixed or removed from Installation Log.',
    });
    setWorkspace((prev) => {
      const nowIso = new Date().toISOString();
      const synced = syncSavedDuplicateAlerts({
        prevSaved: prev.savedDuplicateAlerts,
        prevDismissed: prev.dismissedDuplicateAlertKeys,
        prevRecords: prev.installerReports ?? [],
        prevLiveTerminals: prev.liveTerminals,
        nextRecords: prev.installerReports ?? [],
        nextLiveTerminals: prev.liveTerminals,
        nowIso,
      });
      return {
        ...prev,
        savedDuplicateAlerts: synced.savedDuplicateAlerts.filter((a) => a.isActive),
        dismissedDuplicateAlertKeys: synced.dismissedDuplicateAlertKeys,
        activityLogs: logEntry
          ? appendActivityLog(prev.activityLogs, logEntry)
          : prev.activityLogs,
        lastUpdated: nowIso,
      };
    });
    addToast(
      'info',
      'Resolved alerts cleared',
      `Removed ${resolvedCount} kept alert${resolvedCount === 1 ? '' : 's'} from Duplicate Alerts.`
    );
  };

  // Master Lists Actions
  const handleUpdateMasterList = async (key: MasterListKey, nextValues: string[]) => {
    if (authUser?.role === 'viewer') return;
    hasMutatedRef.current = true;
    const derivedBranches =
      key === 'installBy'
        ? deriveBranchesFromInstallBy(nextValues, workspace.masterLists.branches)
        : undefined;
    const prevList = workspace.masterLists[key] ?? [];
    const changes = summarizeListDiff(prevList, nextValues);
    const logEntry =
      changes.length > 0
        ? buildActivityEntry({
            section: 'Master Lists',
            action: 'updated',
            target: key,
            changes,
          })
        : null;

    setWorkspace((prev) => ({
      ...prev,
      masterLists: {
        ...prev.masterLists,
        [key]: nextValues,
        ...(derivedBranches ? { branches: derivedBranches } : {}),
      },
      activityLogs: logEntry
        ? appendActivityLog(prev.activityLogs, logEntry)
        : prev.activityLogs,
      lastUpdated: new Date().toISOString(),
    }));
    addToast(
      'success',
      key === 'installBy' ? 'Install by list synchronized' : 'Master list updated',
      key === 'installBy'
        ? `${nextValues.length} staff & branch entries synced across UAT & Live forms.`
        : 'Dropdown options synchronized across all forms.'
    );
  };

  // Excel Workbook Import
  const handleImportWorkbook = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (authUser?.role !== 'admin') {
      addToast('error', 'Permission denied', 'Only admins can import workbooks or data.');
      return;
    }

    let parsedResult: Awaited<ReturnType<typeof parseWorkbookFile>>;
    try {
      parsedResult = await parseWorkbookFile(file, workspace);
    } catch (err) {
      addToast(
        'error',
        'Failed to parse file',
        err instanceof Error && err.message
          ? err.message
          : 'Ensure the file is a valid .xlsx, .xls, .csv, or .txt workbook.'
      );
      return;
    }

    const { nextState, importedSheets, availableSheets } = parsedResult;
    if (importedSheets.length === 0) {
      addToast(
        'warning',
        'No matching workbook sheets found',
        `Found sheets: ${availableSheets.join(', ') || 'None'}. Expected POS UAT, Integration, Installation Log / Installer Name, On-Site Action, Merchant change PIN, Vendor Information, Staff, or List.`
      );
      return;
    }

    hasMutatedRef.current = true;
    const logEntry = buildActivityEntry({
      section: 'Workspace',
      action: 'imported',
      target: file.name,
      summary: `Sheets loaded: ${importedSheets.join(', ')}`,
    });
    const nowIso = new Date().toISOString();
    const alertSync = syncSavedDuplicateAlerts({
      prevSaved: workspace.savedDuplicateAlerts,
      prevDismissed: workspace.dismissedDuplicateAlertKeys,
      prevRecords: workspace.installerReports ?? [],
      prevLiveTerminals: workspace.liveTerminals,
      nextRecords: nextState.installerReports ?? [],
      nextLiveTerminals: nextState.liveTerminals,
      nowIso,
    });
    const nextWorkspace: PosWorkspaceState = {
      ...nextState,
      ...alertSync,
      activityLogs: logEntry
        ? appendActivityLog(workspace.activityLogs, logEntry)
        : workspace.activityLogs ?? [],
      lastUpdated: nowIso,
    };

    const savedLocally = persistLocalWorkspaceNow(nextWorkspace);

    if (cloudflareSyncEnabled) {
      skipNextAutoSyncRef.current = true;
      setWorkspace(nextWorkspace);
      try {
        await saveCloudflareWorkspace(nextWorkspace);
        addToast(
          'success',
          'Excel workbook imported & synced',
          `Loaded and saved to Cloudflare: ${importedSheets.join(', ')}.`
        );
      } catch (error) {
        addToast(
          'error',
          'Imported locally — Cloudflare sync failed',
          error instanceof Error
            ? error.message
            : 'Saved in this browser, but failed to save to Cloudflare storage.'
        );
      }
    } else {
      setWorkspace(nextWorkspace);
      if (!savedLocally) {
        addToast(
          'warning',
          'Imported — browser storage full',
          `Loaded ${importedSheets.join(', ')}, but local browser storage is full so changes may not persist after refresh.`
        );
      } else {
        addToast(
          'success',
          'Excel workbook imported',
          `Loaded: ${importedSheets.join(', ')}.`
        );
      }
    }
    const activeImportAlerts = alertSync.savedDuplicateAlerts.filter((a) => a.isActive).length;
    if (activeImportAlerts > 0) {
      addToast(
        'warning',
        'Duplicate / Mismatch alerts detected',
        `${activeImportAlerts} active issue${activeImportAlerts === 1 ? '' : 's'} found in imported data. Open Duplicate Alerts to review.`
      );
    }
  };

  const handleResetSeed = async () => {
    if (authUser?.role !== 'admin') return;
    hasMutatedRef.current = true;
    const seeded = createSeedWorkspaceState();
    const logEntry = buildActivityEntry({
      section: 'Workspace',
      action: 'reset',
      target: 'Reset workspace to baseline report',
      summary: 'Restored baseline UAT, Live POS, and Vendor records.',
    });
    setWorkspace({
      ...seeded,
      activityLogs: logEntry ? [logEntry] : [],
    });
    addToast(
      'info',
      'Workspace reset to baseline report',
      'Restored 141 UAT, 1,445 Live POS, and 22 Vendor records.'
    );
  };

  const handleClearActivityLogs = () => {
    if (authUser?.role !== 'admin') return;
    hasMutatedRef.current = true;
    setWorkspace((prev) => ({
      ...prev,
      activityLogs: [],
      lastUpdated: new Date().toISOString(),
    }));
    addToast('info', 'Activity log cleared', 'Removed stored audit log entries.');
  };

  const isAdmin = authUser?.role === 'admin';
  const canViewAlerts = authUser?.role === 'admin' || authUser?.role === 'operator';
  const effectiveSection: NavSection =
    ((activeSection === 'users' || activeSection === 'activityLog') && !isAdmin) ||
    (activeSection === 'duplicateAlerts' && !canViewAlerts)
      ? 'dashboard'
      : activeSection;
  const sectionMeta = SECTION_TITLES[effectiveSection];
  const uatOverdueCount = useMemo(
    () =>
      workspace.uatTerminals.filter((u) => {
        if (u.returnDate?.trim() || !u.installDate?.trim()) return false;
        const ms = Date.now() - new Date(u.installDate).getTime();
        return Number.isFinite(ms) && ms / 86400000 > 365;
      }).length,
    [workspace.uatTerminals]
  );

  if (!authChecked) {
    return (
      <div className="relative app-min-h overflow-hidden shell-navy-mesh flex items-center justify-center p-6 text-[#0D1137] dark:text-white">
        <MoodyBlueFlowBackdrop variant="auth" />
        <div className="relative z-10 px-5 py-2.5 rounded-full glass-surface-strong text-sm font-medium text-[#0D1137] dark:text-white">
          Checking workspace session...
        </div>
      </div>
    );
  }

  if (!authUser) {
    return (
      <>
        <AuthScreen
          provider={authProvider}
          kvConfigured={kvConfigured}
          onAuthenticated={(user, provider, kvReady) => {
            setAuthUser(user);
            setAuthProvider(provider);
            setKvConfigured(kvReady);
            addToast('success', `Welcome, ${user.name}`, 'Signed in to Operation Workspace.');
          }}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const switchUiMode = (nextMode: AppUiMode) => {
    setUiMode(nextMode);
    setMobileMenuOpen(false);
    try {
      localStorage.setItem(UI_MODE_STORAGE_KEY, nextMode);
      const url = new URL(window.location.href);
      if (nextMode === 'scanner') {
        url.searchParams.set('mode', 'scanner');
      } else {
        url.searchParams.delete('mode');
        if (url.hash.toLowerCase() === '#scanner') url.hash = '';
      }
      window.history.replaceState({}, '', url.toString());
    } catch {
      // Ignore history/storage errors in restricted contexts
    }
  };

  const canImportExport = authUser.role === 'admin';
  const canExport = authUser.role === 'admin' || authUser.role === 'operator';
  const canEdit = authUser.role !== 'viewer';

  if (uiMode === 'scanner') {
    return (
      <>
        <MobileScannerApp
          currentUser={authUser}
          telegramSettings={telegramSettings}
          knownTelegramGroups={knownTelegramGroups}
          isDark={isDark}
          onToggleTheme={toggleTheme}
          onOpenTelegramSettings={() => {
            if (!canEdit) return;
            setTelegramModalOpen(true);
          }}
          onExitToWorkspace={() => switchUiMode('workspace')}
          onNotify={addToast}
        />
        <TelegramAlertsModal
          open={telegramModalOpen && canEdit}
          settings={telegramSettings}
          knownGroupNames={knownTelegramGroups}
          onClose={() => setTelegramModalOpen(false)}
          onSaveSettings={(next) => {
            if (!canEdit) return;
            setTelegramSettings(next);
            saveTelegramAlertSettings(next);
            addToast(
              'success',
              'Telegram settings saved',
              next.enabled
                ? 'Telegram bot is ready for alerts and scanned PDFs.'
                : 'Telegram alerts are currently paused.'
            );
          }}
          onNotify={addToast}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  return (
    <div className="relative app-min-h flex shell-navy-mesh text-[#0D1137] dark:text-[#F4F6FA] overflow-x-clip">
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
        <MoodyBlueFlowBackdrop variant="workspace" />
      </div>
      <Sidebar
        activeSection={effectiveSection}
        onSelectSection={(sec) => {
          if (
            ((sec === 'users' || sec === 'activityLog') && !isAdmin) ||
            (sec === 'duplicateAlerts' && !canViewAlerts)
          ) {
            return;
          }
          setActiveSection(sec);
          if (sec === 'uat') setUatVendorFilter('');
          if (sec === 'live') {
            setLiveVendorFilter('');
            setLiveMissingCompanyOnly(false);
            setLiveLocationFilter('');
            setLivePosTypeFilter('');
            setLiveYearFilter('');
            setLiveMonthFilter('');
            setLiveInstallerFilter('');
          }
        }}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        counts={counts}
        currentUser={authUser}
        onSignOut={() => void handleSignOut()}
      />

      <div className="relative z-10 flex-1 min-w-0 flex flex-col">
        {/* Seamless Glass Workspace Area */}
        <div className="flex-1 flex flex-col relative glass-canvas overflow-x-clip">
          {/* Floating Top Bar: Pill Search + Circular Icon Controls + '+ New' Navy Pill CTA */}
          <header className="sticky top-[max(0.5rem,var(--tg-safe-top))] sm:top-3 z-20 ml-[max(0.625rem,var(--tg-safe-left))] mr-[max(0.625rem,var(--tg-safe-right))] sm:mx-3 lg:mx-4 mt-[max(0.5rem,var(--tg-safe-top))] sm:mt-3 min-h-[58px] bg-white/95 dark:bg-[#131847]/95 backdrop-blur-md border border-[#E5E9F0] dark:border-[#242B5E] rounded-[22px] px-3 sm:px-4 py-2 flex items-center justify-between gap-2 sm:gap-3 text-[#0D1137] dark:text-[#F4F6FA] shadow-[0_8px_28px_-16px_rgba(13,17,55,0.12)] dark:shadow-[0_14px_34px_-16px_rgba(2,4,16,0.65)]">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden h-9 w-9 inline-flex items-center justify-center rounded-full bg-[#F4F6FA] dark:bg-[#0D1137] border border-[#E5E9F0] dark:border-[#242B5E] text-[#0D1137] dark:text-[#E1F0FF] shrink-0 transition-colors hover:bg-[#E1F0FF]"
                aria-label="Open navigation menu"
              >
                <Menu className="h-4.5 w-4.5" />
              </button>

              {/* Floating Pill Search Input */}
              <div ref={headerSearchRef} className="relative flex-1 max-w-[360px] hidden sm:block">
                <Search className="pointer-events-none h-4 w-4 text-[#8E95A5] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={headerSearch}
                  onFocus={() => setHeaderSearchOpen(true)}
                  onChange={(e) => {
                    setHeaderSearch(e.target.value);
                    setHeaderSearchOpen(true);
                  }}
                  placeholder="Search pages, vendors, schedules..."
                  aria-label="Quick search workspace"
                  className="w-full h-10 pl-10 pr-4 rounded-full bg-[#F4F6FA] dark:bg-[#0D1137] border border-[#E5E9F0] dark:border-[#242B5E] text-[13px] font-medium text-[#0D1137] dark:text-[#F4F6FA] placeholder:text-[#8E95A5] focus:outline-none focus:bg-white dark:focus:bg-[#0D1137] focus:border-[#2589FF] focus:ring-2 focus:ring-[#2589FF]/15 transition-all"
                />
                {headerSearchOpen && headerSearch.trim().length > 0 && (() => {
                  const q = headerSearch.trim().toLowerCase();
                  const pages: Array<{ id: NavSection; label: string; hint: string }> = [
                    { id: 'dashboard', label: 'Dashboard', hint: 'Overview & KPI summary' },
                    { id: 'uat', label: 'UAT Pipeline', hint: `${workspace.uatTerminals.length} records` },
                    { id: 'live', label: 'Live Terminals', hint: `${workspace.liveTerminals.length} deployments` },
                    { id: 'monthlyInstaller', label: 'Installation Log', hint: `${workspace.installerReports?.length || 0} rows` },
                    { id: 'zoneSchedule', label: 'Project Schedule', hint: `${workspace.zoneSchedules?.length || 0} scheduled` },
                    { id: 'monthlyPin', label: 'Merchant PIN', hint: `${workspace.merchantPinLogs?.length || 0} requests` },
                    { id: 'onSiteAction', label: 'On-Site Action', hint: `${workspace.onSiteActions?.length || 0} field logs` },
                    { id: 'vendors', label: 'Vendor Matrix', hint: `${workspace.vendors.length} vendors` },
                    { id: 'lists', label: 'Master Lists', hint: 'Dropdown configuration' },
                    ...(canViewAlerts
                      ? [{ id: 'duplicateAlerts' as NavSection, label: 'Duplicate Alerts', hint: 'Check MID/Serial mismatches' }]
                      : []),
                  ];
                  const matchedPages = pages.filter(
                    (p) => p.label.toLowerCase().includes(q) || p.hint.toLowerCase().includes(q)
                  );

                  const matchingVendors = workspace.vendors
                    .filter((v) => v.vendorName.toLowerCase().includes(q))
                    .slice(0, 3);

                  const matchingSchedules = (workspace.zoneSchedules || [])
                    .filter(
                      (s) =>
                        (s.projectName || '').toLowerCase().includes(q) ||
                        (s.merchantOutlet || '').toLowerCase().includes(q) ||
                        (s.zoneLead || '').toLowerCase().includes(q)
                    )
                    .slice(0, 3);

                  const hasAny =
                    matchedPages.length > 0 || matchingVendors.length > 0 || matchingSchedules.length > 0;

                  return (
                    <div className="absolute left-0 right-0 top-[calc(100%+8px)] z-50 rounded-[20px] bg-white dark:bg-[#131847] border border-[#E5E9F0] dark:border-[#242B5E] shadow-[0_18px_44px_-14px_rgba(13,17,55,0.22)] p-2 space-y-1 max-h-[340px] overflow-y-auto">
                      {!hasAny && (
                        <div className="px-3 py-4 text-center text-xs text-[#8E95A5]">
                          No quick matches for &ldquo;{headerSearch}&rdquo;
                        </div>
                      )}
                      {matchedPages.length > 0 && (
                        <div>
                          <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-[0.08em] text-[#8E95A5]">
                            Pages
                          </div>
                          {matchedPages.slice(0, 4).map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => {
                                handleNavigate(p.id);
                                setHeaderSearch('');
                                setHeaderSearchOpen(false);
                              }}
                              className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left text-xs hover:bg-[#E1F0FF] dark:hover:bg-[#2589FF]/20 transition-colors"
                            >
                              <span className="font-semibold text-[#0D1137] dark:text-white">{p.label}</span>
                              <span className="text-[11px] text-[#8E95A5]">{p.hint}</span>
                            </button>
                          ))}
                        </div>
                      )}
                      {matchingVendors.length > 0 && (
                        <div>
                          <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-[0.08em] text-[#8E95A5]">
                            Vendors
                          </div>
                          {matchingVendors.map((v) => (
                            <button
                              key={v.id}
                              type="button"
                              onClick={() => {
                                handleNavigate('live', { liveVendor: v.vendorName });
                                setHeaderSearch('');
                                setHeaderSearchOpen(false);
                              }}
                              className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left text-xs hover:bg-[#E1F0FF] dark:hover:bg-[#2589FF]/20 transition-colors"
                            >
                              <span className="font-semibold text-[#0D1137] dark:text-white truncate">{v.vendorName}</span>
                              <span className="text-[11px] text-[#2589FF] font-medium shrink-0">View Live</span>
                            </button>
                          ))}
                        </div>
                      )}
                      {matchingSchedules.length > 0 && (
                        <div>
                          <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-[0.08em] text-[#8E95A5]">
                            Schedules
                          </div>
                          {matchingSchedules.map((s) => (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => {
                                handleNavigate('zoneSchedule');
                                setHeaderSearch('');
                                setHeaderSearchOpen(false);
                              }}
                              className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left text-xs hover:bg-[#E1F0FF] dark:hover:bg-[#2589FF]/20 transition-colors"
                            >
                              <span className="font-semibold text-[#0D1137] dark:text-white truncate">
                                {s.projectName || s.merchantOutlet || 'Scheduled task'}
                              </span>
                              <span className="text-[11px] text-[#8E95A5] shrink-0">
                                {s.scheduleDate || s.actionDate}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              {/* Mobile Section Title */}
              <div className="sm:hidden flex items-center gap-2 min-w-0">
                <span className="text-sm font-bold text-[#0D1137] dark:text-white truncate tracking-[-0.01em]">
                  {sectionMeta.title}
                </span>
              </div>

              {/* Section Breadcrumb Pill (Desktop) */}
              {effectiveSection !== 'dashboard' && (
                <div className="hidden xl:flex items-center gap-2 px-3 py-1 rounded-full bg-[#E1F0FF] dark:bg-[#2589FF]/15 text-[11.5px] font-semibold text-[#0D1137] dark:text-[#E1F0FF] whitespace-nowrap">
                  <span>{sectionMeta.title}</span>
                  <span className="text-[#2589FF]" aria-hidden="true">·</span>
                  <span className="text-[#2589FF]">{sectionMeta.sourceSheet}</span>
                </div>
              )}

              {uatOverdueCount > 0 && (
                <button
                  type="button"
                  onClick={() => handleNavigate('uat', { uatFilter: 'Pending > 1 Year' })}
                  className="hidden 2xl:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#D94A4A]/10 hover:bg-[#D94A4A]/18 text-[11px] font-semibold text-[#D94A4A] transition-colors whitespace-nowrap shrink-0"
                  title="Inspect overdue UAT units"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-[#D94A4A]" />
                  <span className="tabular-nums">{uatOverdueCount} UAT &gt; 1Y</span>
                  <ArrowRight className="h-3 w-3" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {canImportExport && (
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv,.txt,.tsv"
                  onChange={handleImportWorkbook}
                  className="hidden"
                />
              )}

              <div className="uiverse-icon-item inline-flex items-center justify-center">
                <button
                  type="button"
                  data-action="scanner"
                  onClick={() => switchUiMode('scanner')}
                  aria-label="Open Mobile Document Scanner"
                  title="Scan Documents"
                  className="uiverse-icon-btn"
                >
                  <span className="uiverse-filled" aria-hidden="true" />
                  <ScanLine className="h-4 w-4" />
                </button>
                <span className="uiverse-icon-tooltip" role="tooltip">
                  Scan Docs
                </span>
              </div>

              <div className="uiverse-icon-item inline-flex items-center justify-center">
                <button
                  type="button"
                  data-action="theme"
                  onClick={toggleTheme}
                  aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                  aria-pressed={isDark}
                  title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                  className="uiverse-icon-btn"
                >
                  <span className="uiverse-filled" aria-hidden="true" />
                  {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </button>
                <span className="uiverse-icon-tooltip" role="tooltip">
                  {isDark ? 'Light Mode' : 'Dark Mode'}
                </span>
              </div>

              <div className="uiverse-icon-item inline-flex items-center justify-center">
                <button
                  type="button"
                  data-action="telegram"
                  disabled={!canEdit}
                  onClick={() => {
                    if (!canEdit) return;
                    setTelegramModalOpen(true);
                  }}
                  aria-label={
                    canEdit ? 'Telegram Alerts' : 'Telegram Alerts (Operator/Admin only)'
                  }
                  title={
                    canEdit ? 'Telegram Alerts' : 'Telegram Alerts (Operator/Admin only)'
                  }
                  className={`uiverse-icon-btn ${
                    !canEdit ? 'opacity-40 cursor-not-allowed pointer-events-none' : ''
                  }`}
                >
                  <span className="uiverse-filled" aria-hidden="true" />
                  <Send className="h-4 w-4" />
                </button>
                <span className="uiverse-icon-tooltip" role="tooltip">
                  {canEdit ? 'Telegram Alerts' : 'Telegram Alerts (Operator/Admin)'}
                </span>
              </div>

              {canImportExport && (
                <div className="uiverse-icon-item hidden xl:inline-flex items-center justify-center">
                  <button
                    type="button"
                    data-action="reset"
                    onClick={() => {
                      void handleResetSeed();
                    }}
                    aria-label="Reset Data"
                    title="Reset Data"
                    className="uiverse-icon-btn"
                  >
                    <span className="uiverse-filled" aria-hidden="true" />
                    <RotateCcw className="h-4 w-4" />
                  </button>
                  <span className="uiverse-icon-tooltip" role="tooltip">
                    Reset Data
                  </span>
                </div>
              )}

              {canImportExport && (
                <div className="uiverse-icon-item hidden sm:inline-flex items-center justify-center">
                  <button
                    type="button"
                    data-action="import"
                    onClick={() => {
                      fileInputRef.current?.click();
                    }}
                    aria-label="Import .xlsx"
                    title="Import .xlsx"
                    className="uiverse-icon-btn"
                  >
                    <span className="uiverse-filled" aria-hidden="true" />
                    <Upload className="h-4 w-4" />
                  </button>
                  <span className="uiverse-icon-tooltip" role="tooltip">
                    Import .xlsx
                  </span>
                </div>
              )}

              <button
                type="button"
                disabled={!canImportExport}
                onClick={() => {
                  if (!canImportExport) return;
                  exportFullWorkbook(workspace);
                  addToast(
                    'success',
                    'Workbook exported',
                    'Downloaded full POS_Integration_UAT_Report.xlsx'
                  );
                }}
                aria-label="Export Workbook"
                title={
                  canImportExport
                    ? 'Export full Excel workbook'
                    : 'Admin only — operators cannot export workbook'
                }
                className="hidden md:inline-flex items-center justify-center gap-1.5 h-[38px] px-3.5 text-xs font-semibold text-[#0D1137] bg-[#E1F0FF] hover:bg-[#cde5ff] dark:text-[#E1F0FF] dark:bg-[#2589FF]/20 dark:hover:bg-[#2589FF]/30 rounded-full disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap transition-colors"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-[#2589FF]" />
                <span>Export</span>
              </button>

              {/* Primary '+ New' Dark Navy Pill Action Button */}
              {canEdit && (
                <div ref={newMenuRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setNewMenuOpen((prev) => !prev)}
                    aria-expanded={newMenuOpen}
                    aria-haspopup="menu"
                    className="inline-flex items-center justify-center gap-1.5 h-[38px] px-3.5 sm:px-4 text-xs font-semibold text-white bg-[#0D1137] hover:bg-[#1a205c] dark:bg-[#2589FF] dark:hover:bg-[#1a78eb] rounded-full shadow-[0_8px_18px_-6px_rgba(13,17,55,0.45)] whitespace-nowrap transition-all"
                  >
                    <Plus className="h-4 w-4 stroke-[2.5]" />
                    <span>New</span>
                  </button>
                  {newMenuOpen && (
                    <div
                      role="menu"
                      className="absolute right-0 top-[calc(100%+8px)] z-50 w-52 rounded-[20px] bg-white dark:bg-[#131847] border border-[#E5E9F0] dark:border-[#242B5E] shadow-[0_18px_44px_-14px_rgba(13,17,55,0.22)] p-1.5 space-y-0.5"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setNewMenuOpen(false);
                          setEditingUat(null);
                          setUatModalOpen(true);
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-semibold text-[#0D1137] dark:text-white hover:bg-[#E1F0FF] dark:hover:bg-[#2589FF]/20 transition-colors"
                      >
                        <span className="h-7 w-7 rounded-full bg-[#E1F0FF] dark:bg-[#2589FF]/20 text-[#2589FF] inline-flex items-center justify-center shrink-0">
                          <ClipboardCheck className="h-3.5 w-3.5" />
                        </span>
                        Issue UAT Terminal
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setNewMenuOpen(false);
                          setEditingLive(null);
                          setPromoteUatTarget(null);
                          setLiveModalOpen(true);
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-semibold text-[#0D1137] dark:text-white hover:bg-[#E1F0FF] dark:hover:bg-[#2589FF]/20 transition-colors"
                      >
                        <span className="h-7 w-7 rounded-full bg-[#22A06B]/12 text-[#22A06B] inline-flex items-center justify-center shrink-0">
                          <Radio className="h-3.5 w-3.5" />
                        </span>
                        Add Live Terminal
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setNewMenuOpen(false);
                          handleNavigate('zoneSchedule');
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-semibold text-[#0D1137] dark:text-white hover:bg-[#E1F0FF] dark:hover:bg-[#2589FF]/20 transition-colors"
                      >
                        <span className="h-7 w-7 rounded-full bg-[#E1F0FF] dark:bg-[#2589FF]/20 text-[#2589FF] inline-flex items-center justify-center shrink-0">
                          <CalendarClock className="h-3.5 w-3.5" />
                        </span>
                        Project Schedule
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setNewMenuOpen(false);
                          switchUiMode('scanner');
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-semibold text-[#0D1137] dark:text-white hover:bg-[#E1F0FF] dark:hover:bg-[#2589FF]/20 transition-colors"
                      >
                        <span className="h-7 w-7 rounded-full bg-[#0D1137]/8 dark:bg-white/10 text-[#0D1137] dark:text-[#E1F0FF] inline-flex items-center justify-center shrink-0">
                          <ScanLine className="h-3.5 w-3.5" />
                        </span>
                        Scan Document
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="uiverse-icon-item hidden sm:inline-flex items-center justify-center">
                <button
                  type="button"
                  data-action="logout"
                  onClick={() => void handleSignOut()}
                  aria-label={`Sign Out (@${authUser.username})`}
                  className="uiverse-icon-btn"
                >
                  <span className="uiverse-filled" aria-hidden="true" />
                  <LogOut className="h-4 w-4" />
                </button>
                <span className="uiverse-icon-tooltip" role="tooltip">
                  Sign Out
                </span>
              </div>
            </div>
          </header>

          {/* Main Content Viewport */}
          <main className="relative z-10 flex-1 pl-[max(0.625rem,var(--tg-safe-left))] pr-[max(0.625rem,var(--tg-safe-right))] pt-3 pb-[calc(5.25rem+var(--tg-safe-bottom))] sm:p-4 sm:pb-[calc(5.5rem+var(--tg-safe-bottom))] lg:p-5 lg:pb-8 w-full mx-auto">
            {effectiveSection === 'dashboard' && (
              <DashboardView
                uatTerminals={workspace.uatTerminals}
                liveTerminals={workspace.liveTerminals}
                vendors={workspace.vendors}
                zoneSchedules={workspace.zoneSchedules}
                activityLogs={workspace.activityLogs}
                installerReports={workspace.installerReports}
                duplicateAlertCount={counts.installerDuplicates}
                currentUser={authUser}
                canEdit={canEdit}
                canExport={canExport}
                onOpenScanner={() => switchUiMode('scanner')}
                onOpenNewUat={() => {
                  if (!canEdit) return;
                  setEditingUat(null);
                  setUatModalOpen(true);
                }}
                onNotifyExport={(msg) => addToast('success', 'Export complete', msg)}
                onNavigate={handleNavigate}
              />
            )}

          {effectiveSection === 'uat' && (
            <UatTrackerView
              terminals={workspace.uatTerminals}
              masterLists={workspace.masterLists}
              canExport={canExport}
              canEdit={canEdit}
              quickFilter={uatQuickFilter}
              onQuickFilterChange={setUatQuickFilter}
              vendorFilter={uatVendorFilter}
              onClearVendorFilter={() => setUatVendorFilter('')}
              onOpenIssueModal={() => {
                if (!canEdit) return;
                setEditingUat(null);
                setUatModalOpen(true);
              }}
              onOpenEditModal={(row) => {
                if (!canEdit) return;
                setEditingUat(row);
                setUatModalOpen(true);
              }}
              onMarkReturned={handleMarkReturned}
              onPromoteToLive={(row) => {
                if (!canEdit) return;
                setEditingLive(null);
                setPromoteUatTarget(row);
                setLiveModalOpen(true);
              }}
              onNotifyExport={(msg) => addToast('success', 'Export complete', msg)}
            />
          )}

          {effectiveSection === 'live' && (
            <LiveTerminalsView
              terminals={workspace.liveTerminals}
              masterLists={workspace.masterLists}
              canExport={canExport}
              canEdit={canEdit}
              initialLocationFilter={liveLocationFilter}
              initialPosTypeFilter={livePosTypeFilter}
              initialVendorFilter={liveVendorFilter}
              initialMissingSystemOnly={liveMissingCompanyOnly}
              initialYearFilter={liveYearFilter}
              initialMonthFilter={liveMonthFilter}
              initialInstallerFilter={liveInstallerFilter}
              onClearExternalFilters={() => {
                setLiveLocationFilter('');
                setLivePosTypeFilter('');
                setLiveVendorFilter('');
                setLiveYearFilter('');
                setLiveMonthFilter('');
                setLiveInstallerFilter('');
                setLiveMissingCompanyOnly(false);
              }}
              onOpenAddModal={() => {
                if (!canEdit) return;
                setEditingLive(null);
                setPromoteUatTarget(null);
                setLiveModalOpen(true);
              }}
              onOpenEditModal={(row) => {
                if (!canEdit) return;
                setEditingLive(row);
                setPromoteUatTarget(null);
                setLiveModalOpen(true);
              }}
              onNotifyExport={(msg) => addToast('success', 'Export complete', msg)}
            />
          )}

          {effectiveSection === 'monthlyInstaller' && (
            <MonthlyInstallerView
              records={workspace.installerReports ?? []}
              liveTerminals={workspace.liveTerminals}
              masterLists={workspace.masterLists}
              canImportExport={canImportExport}
              canExport={canExport}
              canEdit={canEdit}
              onSaveRecord={handleSaveInstallerReport}
              onToggleMerchantStatus={handleToggleInstallerMerchantStatus}
              onDeleteRecord={handleDeleteInstallerReport}
              onImportRecords={handleImportInstallerReports}
              onDeduplicateRecords={handleDeduplicateInstallerReports}
              onNotifyExport={(msg) => addToast('success', 'Export complete', msg)}
              onValidationError={(msg) => addToast('error', 'Validation error', msg)}
            />
          )}

          {effectiveSection === 'monthlyPin' && (
            <MerchantPinChangeView
              records={workspace.merchantPinLogs ?? []}
              liveTerminals={workspace.liveTerminals}
              masterLists={workspace.masterLists}
              canExport={canExport}
              canEdit={canEdit}
              onSaveRecord={handleSaveMerchantPinLog}
              onToggleStatus={handleTogglePinLogStatus}
              onDeleteRecord={handleDeleteMerchantPinLog}
              onNotifyExport={(msg) => addToast('success', 'Export complete', msg)}
              onValidationError={(msg) => addToast('error', 'Validation error', msg)}
            />
          )}

          {effectiveSection === 'onSiteAction' && (
            <OnSiteActionView
              records={workspace.onSiteActions ?? []}
              liveTerminals={workspace.liveTerminals}
              uatTerminals={workspace.uatTerminals}
              masterLists={workspace.masterLists}
              canExport={canExport}
              canEdit={canEdit}
              onSaveRecord={handleSaveOnSiteAction}
              onToggleStatus={handleToggleOnSiteActionStatus}
              onDeleteRecord={handleDeleteOnSiteAction}
              onNotifyExport={(msg) => addToast('success', 'Export complete', msg)}
              onValidationError={(msg) => addToast('error', 'Validation error', msg)}
            />
          )}

          {effectiveSection === 'zoneSchedule' && (
            <ZoneScheduleView
              records={workspace.zoneSchedules ?? []}
              masterLists={workspace.masterLists}
              canExport={canExport}
              canEdit={canEdit}
              onSaveRecord={handleSaveZoneSchedule}
              onToggleStatus={handleToggleZoneScheduleStatus}
              onDeleteRecord={handleDeleteZoneSchedule}
              onNotifyExport={(msg) => addToast('success', 'Export complete', msg)}
              onValidationError={(msg) => addToast('error', 'Validation error', msg)}
            />
          )}

          {effectiveSection === 'duplicateAlerts' && canViewAlerts && (
            <DuplicateAlertsView
              alerts={effectiveDuplicateAlerts}
              records={workspace.installerReports ?? []}
              canDelete={isAdmin}
              onDeleteRecord={handleDeleteInstallerReport}
              onRemoveAlert={handleRemoveDuplicateAlert}
              onClearResolvedAlerts={handleClearResolvedDuplicateAlerts}
              onOpenInstallerView={() => setActiveSection('monthlyInstaller')}
            />
          )}

          {effectiveSection === 'vendors' && (
            <VendorMatrixView
              vendors={workspace.vendors}
              liveTerminals={workspace.liveTerminals}
              uatTerminals={workspace.uatTerminals}
              masterLists={workspace.masterLists}
              canEdit={canEdit}
              onUpdateVendor={handleUpdateVendor}
              onAddVendor={handleAddVendor}
              onViewTerminals={handleViewVendorTerminals}
            />
          )}

          {effectiveSection === 'lists' && (
            <MasterListsView
              masterLists={workspace.masterLists}
              canImportExport={canImportExport}
              canExport={canExport}
              canEdit={canEdit}
              onUpdateList={handleUpdateMasterList}
              onNotifyError={(msg) => addToast('error', 'Validation error', msg)}
            />
          )}

          {effectiveSection === 'users' && isAdmin && (
            <UsersAccessView
              currentUser={authUser}
              onNotifySuccess={(title, description) => addToast('success', title, description)}
              onNotifyError={(title, description) => addToast('error', title, description)}
            />
          )}

          {effectiveSection === 'activityLog' && isAdmin && (
            <ActivityLogView
              logs={workspace.activityLogs ?? []}
              onClearLogs={handleClearActivityLogs}
            />
          )}
          </main>
        </div>
      </div>

      {/* Modals */}
      <UatTerminalModal
        open={uatModalOpen}
        editingTerminal={editingUat}
        masterLists={workspace.masterLists}
        onClose={() => {
          setUatModalOpen(false);
          setEditingUat(null);
        }}
        onSave={handleSaveUat}
        onValidationError={(msg) => addToast('error', 'Validation error', msg)}
      />

      <LiveTerminalModal
        open={liveModalOpen}
        editingTerminal={editingLive}
        promoteFromUat={promoteUatTarget}
        existingLiveTerminals={workspace.liveTerminals}
        masterLists={workspace.masterLists}
        onClose={() => {
          setLiveModalOpen(false);
          setEditingLive(null);
          setPromoteUatTarget(null);
        }}
        onSave={handleSaveLive}
        onValidationError={(msg) => addToast('error', 'Validation error', msg)}
      />

      <TelegramAlertsModal
        open={telegramModalOpen && canEdit}
        settings={telegramSettings}
        knownGroupNames={knownTelegramGroups}
        onClose={() => setTelegramModalOpen(false)}
        onSaveSettings={(next) => {
          if (!canEdit) return;
          setTelegramSettings(next);
          saveTelegramAlertSettings(next);
          addToast(
            'success',
            'Telegram alert settings saved',
            next.enabled
              ? 'Alerts will notify your Telegram group automatically.'
              : 'Telegram alerts are currently paused.'
          );
        }}
        onNotify={addToast}
      />

      <MobileBottomNav
        activeSection={effectiveSection}
        uatPendingCount={counts.uatPending}
        installerHoldCount={counts.installerHold}
        onSelectSection={(sec) => {
          if (
            ((sec === 'users' || sec === 'activityLog') && !isAdmin) ||
            (sec === 'duplicateAlerts' && !canViewAlerts)
          ) {
            return;
          }
          setActiveSection(sec);
          if (sec === 'uat') setUatVendorFilter('');
          if (sec === 'live') {
            setLiveVendorFilter('');
            setLiveMissingCompanyOnly(false);
            setLiveLocationFilter('');
            setLivePosTypeFilter('');
            setLiveYearFilter('');
            setLiveMonthFilter('');
            setLiveInstallerFilter('');
          }
        }}
        onOpenMoreMenu={() => setMobileMenuOpen(true)}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

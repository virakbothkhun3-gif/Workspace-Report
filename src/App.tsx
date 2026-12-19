import { ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  FileSpreadsheet,
  LogOut,
  Menu,
  RotateCcw,
  Send,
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
import { MoodyBlueFlowBackdrop } from './components/MoodyBlueFlowBackdrop';
import { MonthlyInstallerView } from './components/MonthlyInstallerView';
import { Sidebar } from './components/Sidebar';
import { TelegramAlertsModal } from './components/TelegramAlertsModal';
import { ToastContainer } from './components/ToastContainer';
import { UatTerminalModal } from './components/UatTerminalModal';
import { UatQuickFilter, UatTrackerView } from './components/UatTrackerView';
import { UsersAccessView } from './components/UsersAccessView';
import { VendorMatrixView } from './components/VendorMatrixView';
import {
  createSeedWorkspaceState,
  generateSeedInstallerReports,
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
  PosWorkspaceState,
  ToastMessage,
  UatTerminal,
  VendorInfo,
} from './types/pos';
import {
  appendActivityLog,
  createActivityEntry,
  CreateActivityInput,
  diffObjectFields,
  INSTALLER_FIELD_LABELS,
  LIVE_FIELD_LABELS,
  MAX_ACTIVITY_LOGS,
  PIN_LOG_FIELD_LABELS,
  summarizeListDiff,
  UAT_FIELD_LABELS,
  VENDOR_FIELD_LABELS,
} from './utils/activityLog';
import { exportFullWorkbook, parseWorkbookFile } from './utils/excelSync';
import {
  analyzeMidAndSerialDuplicates,
  deduplicateInstallerRecords,
  normalizeInstallType,
  normalizeMerchantStatus,
} from './utils/installerHelpers';
import { deriveBranchesFromInstallBy, parseInstallByEntry } from './utils/staffEntryHelpers';
import { getTodayIsoDate, normalizeLiveMonthLabel } from './utils/uatHelpers';

const STORAGE_KEY = 'operation_workspace_pos_v1';

const SECTION_TITLES: Record<NavSection, { title: string; sourceSheet: string }> = {
  dashboard: { title: 'Dashboard & Monthly Summary', sourceSheet: 'DB & Monthly POS Summary' },
  uat: { title: 'UAT', sourceSheet: 'POS UAT' },
  live: { title: 'Integrations Live', sourceSheet: 'Integration' },
  monthlyInstaller: { title: 'Installation Log', sourceSheet: 'Monthly by Installer' },
  monthlyPin: { title: 'Merchant change PIN', sourceSheet: 'Monthly PIN Requests' },
  duplicateAlerts: { title: 'Duplicate Alerts', sourceSheet: 'MID & Serial Check' },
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
            const isLegacySeedOnly =
              normalizedRows.length > 0 &&
              normalizedRows.every((r) => /^inst-\d{4}$/.test(r.id)) &&
              (!normalizedRows.some((r) => r.merchantStatus === 'REPLACE') ||
                !normalizedRows.some((r) => r.merchantStatus === 'HOLD'));
            return isLegacySeedOnly
              ? generateSeedInstallerReports(parsed.liveTerminals)
              : deduplicateInstallerRecords(normalizedRows).cleaned;
          })(),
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
  const [workspace, setWorkspace] = useState<PosWorkspaceState>(loadInitialState);
  const [authChecked, setAuthChecked] = useState(false);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authProvider, setAuthProvider] = useState<AuthProviderKind>('local_server');
  const [kvConfigured, setKvConfigured] = useState(false);
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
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
  const hasMutatedRef = useRef(false);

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

  // Persist local cache
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(workspace));
    } catch {
      // Ignore quota errors gracefully
    }
  }, [workspace]);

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
        setWorkspace(res.workspace);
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

  const counts = useMemo(
    () => ({
      uatPending: workspace.uatTerminals.filter((u) => !u.returnDate?.trim()).length,
      liveTotal: workspace.liveTerminals.length,
      vendorsTotal: workspace.vendors.length,
      pinLogsTotal: (workspace.merchantPinLogs ?? []).length,
      installerHold: (workspace.installerReports ?? []).filter(
        (r) => normalizeMerchantStatus(r.merchantStatus) === 'HOLD'
      ).length,
      installerDuplicates: analyzeMidAndSerialDuplicates(
        workspace.installerReports ?? []
      ).totalGroups,
    }),
    [
      workspace.uatTerminals,
      workspace.liveTerminals,
      workspace.vendors,
      workspace.merchantPinLogs,
      workspace.installerReports,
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
      (section === 'users' ||
        section === 'duplicateAlerts' ||
        section === 'activityLog') &&
      authUser?.role !== 'admin'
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
      setWorkspace((prev) => ({
        ...prev,
        liveTerminals: prev.liveTerminals.map((l) =>
          l.id === options.editingId ? targetLive : l
        ),
        activityLogs: logEntry
          ? appendActivityLog(prev.activityLogs, logEntry)
          : prev.activityLogs,
        lastUpdated: new Date().toISOString(),
      }));
      addToast('success', 'Live terminal updated', `${data.outletName} (TID ${data.tid})`);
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

      setWorkspace((prev) => ({
        ...prev,
        liveTerminals: [targetLive, ...prev.liveTerminals],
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
        activityLogs: logEntry
          ? appendActivityLog(prev.activityLogs, logEntry)
          : prev.activityLogs,
        lastUpdated: new Date().toISOString(),
      }));

      if (options.promoteUatId) {
        addToast(
          'success',
          'Promoted UAT to Live',
          `${data.outletName} (TID ${data.tid}) added to Live Terminals and UAT marked Returned.`
        );
      } else {
        addToast('success', 'Live terminal added', `${data.outletName} (TID ${data.tid})`);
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
      setWorkspace((prev) => ({
        ...prev,
        installerReports: (prev.installerReports ?? []).map((item) =>
          item.id === editingId ? { ...data, id: editingId, no: item.no } : item
        ),
        activityLogs: logEntry
          ? appendActivityLog(prev.activityLogs, logEntry)
          : prev.activityLogs,
        lastUpdated: new Date().toISOString(),
      }));
      addToast('success', 'Installation updated', `${data.merchantName} (${data.tid || data.serialNumber})`);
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
        return {
          ...prev,
          installerReports: [nextRecord, ...list],
          activityLogs: logEntry
            ? appendActivityLog(prev.activityLogs, logEntry)
            : prev.activityLogs,
          lastUpdated: new Date().toISOString(),
        };
      });
      addToast('success', 'Installation added', `${data.merchantName} assigned to ${data.installBy || 'Unassigned'}`);
    }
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
    setWorkspace((prev) => ({
      ...prev,
      installerReports: (prev.installerReports ?? []).filter((item) => item.id !== id),
      activityLogs: logEntry
        ? appendActivityLog(prev.activityLogs, logEntry)
        : prev.activityLogs,
      lastUpdated: new Date().toISOString(),
    }));
    addToast('info', 'Installation removed', 'Deleted entry from Installation Log table.');
  };

  const handleImportInstallerReports = (imported: InstallerReportRecord[]) => {
    if (authUser?.role !== 'admin') {
      addToast('error', 'Permission denied', 'Only admins can import data.');
      return;
    }
    hasMutatedRef.current = true;
    const { cleaned } = deduplicateInstallerRecords(imported);
    const logEntry = buildActivityEntry({
      section: 'Installation Log',
      action: 'imported',
      target: `${cleaned.length.toLocaleString()} installation records`,
      summary: `Replaced previous ${(workspace.installerReports ?? []).length.toLocaleString()} rows via sheet import.`,
    });
    setWorkspace((prev) => ({
      ...prev,
      installerReports: cleaned,
      activityLogs: logEntry
        ? appendActivityLog(prev.activityLogs, logEntry)
        : prev.activityLogs,
      lastUpdated: new Date().toISOString(),
    }));
    addToast(
      'success',
      'Installation Log sheet imported',
      `Loaded ${cleaned.length.toLocaleString()} unique installation records.`
    );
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
    setWorkspace((prev) => ({
      ...prev,
      installerReports: cleaned,
      activityLogs: logEntry
        ? appendActivityLog(prev.activityLogs, logEntry)
        : prev.activityLogs,
      lastUpdated: new Date().toISOString(),
    }));
    addToast(
      'success',
      'Duplicates fixed',
      `Merged and removed ${removedCount} duplicate record${removedCount === 1 ? '' : 's'}.`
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
    } catch {
      addToast(
        'error',
        'Failed to parse file',
        'Ensure the file is a valid .xlsx, .xls, .csv, or .txt workbook.'
      );
      return;
    }

    const { nextState, importedSheets, availableSheets } = parsedResult;
    if (importedSheets.length === 0) {
      addToast(
        'warning',
        'No matching workbook sheets found',
        `Found sheets: ${availableSheets.join(', ') || 'None'}. Expected POS UAT, Integration, Vendor Information, Staff, or List.`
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
    setWorkspace({
      ...nextState,
      activityLogs: logEntry
        ? appendActivityLog(workspace.activityLogs, logEntry)
        : workspace.activityLogs ?? [],
    });
    addToast(
      'success',
      'Excel workbook imported',
      `Loaded: ${importedSheets.join(', ')}${cloudflareSyncEnabled ? ' and synced to Cloudflare.' : '.'}`
    );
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
  const effectiveSection: NavSection =
    (activeSection === 'users' ||
      activeSection === 'duplicateAlerts' ||
      activeSection === 'activityLog') &&
    !isAdmin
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
      <div className="relative min-h-screen overflow-hidden shell-navy-mesh flex items-center justify-center p-6 text-white">
        <MoodyBlueFlowBackdrop variant="auth" />
        <div className="relative z-10 px-5 py-2.5 rounded-full bg-white/12 backdrop-blur-xl text-sm font-medium text-white shadow-[0_10px_30px_rgba(2,8,23,0.45)]">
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

  const canImportExport = authUser.role === 'admin';
  const canEdit = authUser.role !== 'viewer';

  return (
    <div className="min-h-screen flex bg-[#030812] text-zinc-900">
      <Sidebar
        activeSection={effectiveSection}
        onSelectSection={(sec) => {
          if (
            (sec === 'users' || sec === 'duplicateAlerts' || sec === 'activityLog') &&
            !isAdmin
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

      <div className="flex-1 min-w-0 flex flex-col shell-navy-mesh">
        {/* Top Slate-Navy Announcement Bar */}
        <div className="text-white px-3 sm:px-4 py-1.5 flex items-center justify-center gap-2 sm:gap-2.5 text-[11px] sm:text-xs font-medium">
          <span className="bronze-gradient-text text-sm sm:text-lg font-extrabold tracking-[-0.04em] shrink-0">
            POS Ops
          </span>
          <span className="text-white/90 truncate min-w-0">
            {uatOverdueCount > 0
              ? `${uatOverdueCount} UAT > 1Y · ${counts.liveTotal.toLocaleString()} live synced`
              : `${counts.liveTotal.toLocaleString()} live · ${counts.vendorsTotal} partners`}
          </span>
          <button
            type="button"
            onClick={() =>
              uatOverdueCount > 0
                ? handleNavigate('uat', { uatFilter: 'Pending > 1 Year' })
                : handleNavigate('live')
            }
            aria-label={uatOverdueCount > 0 ? 'Inspect overdue UAT units' : 'Inspect live terminals'}
            title={uatOverdueCount > 0 ? 'Inspect overdue UAT units' : 'Inspect live terminals'}
            className="w-7 h-7 sm:w-6 sm:h-6 rounded-full bg-white/15 text-white hover:bg-white/25 inline-flex items-center justify-center transition-colors shrink-0"
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Rounded Frosted Glass Workspace Frame with Moody Blue Flow */}
        <div className="flex-1 flex flex-col relative glass-canvas rounded-t-[20px] sm:rounded-t-[24px] shadow-[0_-14px_48px_rgba(2,8,23,0.55)] overflow-x-clip">
          <div className="pointer-events-none sticky top-0 z-0 h-0 overflow-visible" aria-hidden="true">
            <div className="relative h-screen w-full overflow-hidden">
              <MoodyBlueFlowBackdrop variant="workspace" />
            </div>
          </div>

          {/* Top Dark Frosted Workspace Header */}
          <header className="sticky top-0 z-20 h-[52px] sm:h-14 bg-[#061121]/72 backdrop-blur-2xl shadow-[0_8px_28px_rgba(2,8,23,0.38)] rounded-t-[20px] sm:rounded-t-[24px] px-3 sm:px-5 flex items-center justify-between gap-2 sm:gap-4 text-white">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-full text-sky-100/85 hover:text-white hover:bg-white/10 shrink-0 transition-colors"
                aria-label="Open navigation menu"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="flex items-center gap-2 min-w-0 text-sm">
                <span className="font-semibold text-white truncate whitespace-nowrap tracking-[-0.01em]">
                  {sectionMeta.title}
                </span>
                <span className="text-sky-200/35 hidden sm:inline" aria-hidden="true">
                  /
                </span>
                <span className="text-xs text-sky-100/70 hidden sm:inline truncate">
                  {sectionMeta.sourceSheet}
                </span>
              </div>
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
              {/* From Uiverse.io by PriyanshuGupta28 - https://uiverse.io/PriyanshuGupta28/chilly-eagle-55 */}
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
                <div className="uiverse-icon-item inline-flex items-center justify-center">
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
                className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-2.5 md:px-4 py-2 text-xs font-medium text-white bg-sky-500/22 hover:bg-sky-500/34 backdrop-blur-md shadow-[0_6px_18px_rgba(2,8,23,0.28)] rounded-full disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-sky-500/22 whitespace-nowrap transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300/60"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden md:inline">Export Workbook</span>
              </button>

              <div className="uiverse-icon-item inline-flex items-center justify-center">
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
          <main className="relative z-10 flex-1 p-3 pb-20 sm:p-4 sm:pb-20 lg:p-5 lg:pb-5 w-full mx-auto">
            {effectiveSection === 'dashboard' && (
              <DashboardView
                uatTerminals={workspace.uatTerminals}
                liveTerminals={workspace.liveTerminals}
                vendors={workspace.vendors}
                canExport={canImportExport}
                onNotifyExport={(msg) => addToast('success', 'Export complete', msg)}
                onNavigate={handleNavigate}
              />
            )}

          {effectiveSection === 'uat' && (
            <UatTrackerView
              terminals={workspace.uatTerminals}
              masterLists={workspace.masterLists}
              canExport={canImportExport}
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
              canExport={canImportExport}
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
              canEdit={canEdit}
              onSaveRecord={handleSaveInstallerReport}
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
              canExport={canImportExport}
              canEdit={canEdit}
              onSaveRecord={handleSaveMerchantPinLog}
              onToggleStatus={handleTogglePinLogStatus}
              onDeleteRecord={handleDeleteMerchantPinLog}
              onNotifyExport={(msg) => addToast('success', 'Export complete', msg)}
              onValidationError={(msg) => addToast('error', 'Validation error', msg)}
            />
          )}

          {effectiveSection === 'duplicateAlerts' && isAdmin && (
            <DuplicateAlertsView
              records={workspace.installerReports ?? []}
              onDeleteRecord={handleDeleteInstallerReport}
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
            (sec === 'users' || sec === 'duplicateAlerts' || sec === 'activityLog') &&
            !isAdmin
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

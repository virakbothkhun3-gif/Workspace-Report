import { ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import {
  ArrowRight,
  Cloud,
  CloudUpload,
  FileSpreadsheet,
  LogIn,
  LogOut,
  Menu,
  RotateCcw,
  Send,
  Upload,
} from 'lucide-react';
import { DashboardView } from './components/DashboardView';
import { LiveTerminalModal } from './components/LiveTerminalModal';
import { LiveTerminalsView } from './components/LiveTerminalsView';
import { MasterListsView } from './components/MasterListsView';
import { Sidebar } from './components/Sidebar';
import { TelegramAlertsModal } from './components/TelegramAlertsModal';
import { ToastContainer } from './components/ToastContainer';
import { UatTerminalModal } from './components/UatTerminalModal';
import { UatQuickFilter, UatTrackerView } from './components/UatTrackerView';
import { VendorMatrixView } from './components/VendorMatrixView';
import { createSeedWorkspaceState, INITIAL_MASTER_LISTS } from './data/seedData';
import {
  isLegacyPlaceholderList,
  LEGACY_PLACEHOLDER_BRANCHES,
  shouldUpgradeInstallByToUnified,
} from './data/staffDirectory';
import { auth, googleProvider } from './firebase';
import {
  ensureWorkspaceMembership,
  markUatReturnedInCloud,
  publishWorkspaceToCloud,
  saveLiveTerminalToCloud,
  saveMasterListToCloud,
  saveUatTerminalToCloud,
  saveVendorToCloud,
  subscribeWorkspaceCollections,
} from './services/firestoreSync';
import {
  dispatchTelegramAlert,
  isUatCompletedStatus,
  loadTelegramAlertSettings,
  saveTelegramAlertSettings,
  TelegramAlertSettings,
  TelegramDispatchResult,
} from './services/telegramAlerts';
import {
  LiveTerminal,
  MasterListKey,
  NavSection,
  PosWorkspaceState,
  ToastMessage,
  UatTerminal,
  VendorInfo,
} from './types/pos';
import { exportFullWorkbook, parseWorkbookFile } from './utils/excelSync';
import { deriveBranchesFromInstallBy, parseInstallByEntry } from './utils/staffEntryHelpers';
import { getTodayIsoDate } from './utils/uatHelpers';

const STORAGE_KEY = 'operation_workspace_pos_v1';

const SECTION_TITLES: Record<NavSection, { title: string; sourceSheet: string }> = {
  dashboard: { title: 'Dashboard', sourceSheet: 'DB & Overview_Calc' },
  uat: { title: 'UAT Tracker', sourceSheet: 'POS UAT' },
  live: { title: 'Live Terminals', sourceSheet: 'Integration' },
  vendors: { title: 'Vendor Matrix', sourceSheet: 'Vendor Information' },
  lists: { title: 'Master Lists', sourceSheet: 'List' },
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
            branches:
              !Array.isArray(parsed.masterLists.branches) ||
              isLegacyPlaceholderList(parsed.masterLists.branches, LEGACY_PLACEHOLDER_BRANCHES)
                ? INITIAL_MASTER_LISTS.branches
                : parsed.masterLists.branches,
          },
        };
      }
    }
  } catch {
    // Fallback to seed data if storage is unreadable
  }
  return createSeedWorkspaceState();
}

type SyncState = 'local' | 'connecting' | 'needs-seed' | 'live' | 'syncing';

export default function App() {
  const [workspace, setWorkspace] = useState<PosWorkspaceState>(loadInitialState);
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Firebase Auth & Real-Time Sync State
  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [syncState, setSyncState] = useState<SyncState>('local');
  const [syncProgressText, setSyncProgressText] = useState('');
  const [cloudSyncVersion, setCloudSyncVersion] = useState(0);

  // Cross-view filters
  const [uatQuickFilter, setUatQuickFilter] = useState<UatQuickFilter>('All');
  const [uatVendorFilter, setUatVendorFilter] = useState('');
  const [liveLocationFilter, setLiveLocationFilter] = useState('');
  const [livePosTypeFilter, setLivePosTypeFilter] = useState('');
  const [liveVendorFilter, setLiveVendorFilter] = useState('');
  const [liveYearFilter, setLiveYearFilter] = useState('');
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
  const pendingLocalImportRef = useRef<PosWorkspaceState | null>(null);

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

  // Auth Readiness Gate
  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
      setAuthReady(true);
      if (!user) {
        setSyncState('local');
      }
    });
    return unsubAuth;
  }, []);

  // Real-Time Firestore Listeners when authenticated
  useEffect(() => {
    if (!authReady || !currentUser) return;

    let cancelled = false;
    let unsubSnapshots: (() => void) | null = null;

    async function initRealtimeSync() {
      setSyncState('connecting');
      try {
        const seeded = await ensureWorkspaceMembership(currentUser!);
        if (cancelled) return;

        if (pendingLocalImportRef.current) {
          const imported = pendingLocalImportRef.current;
          pendingLocalImportRef.current = null;
          await publishWorkspaceToCloud(imported, currentUser!, (label) => {
            setSyncProgressText(label);
          });
          setSyncProgressText('');
          if (cancelled) return;
        } else if (!seeded) {
          setSyncState('needs-seed');
          return;
        }

        setSyncState('live');
        unsubSnapshots = subscribeWorkspaceCollections({
          onUat: (rows, isRemote, changeCount) => {
            if (rows.length > 0) {
              setWorkspace((prev) => ({
                ...prev,
                uatTerminals: rows,
                lastUpdated: new Date().toISOString(),
              }));
            }
            if (isRemote) {
              addToast(
                'info',
                'Live Sync: UAT Tracker updated',
                `${changeCount} change${changeCount > 1 ? 's' : ''} synced from team.`
              );
            }
          },
          onLive: (rows, isRemote, changeCount) => {
            if (rows.length > 0) {
              setWorkspace((prev) => ({
                ...prev,
                liveTerminals: rows,
                lastUpdated: new Date().toISOString(),
              }));
            }
            if (isRemote) {
              addToast(
                'info',
                'Live Sync: Live Terminals updated',
                `${changeCount} change${changeCount > 1 ? 's' : ''} synced from team.`
              );
            }
          },
          onVendors: (rows, isRemote, changeCount) => {
            if (rows.length > 0) {
              setWorkspace((prev) => ({
                ...prev,
                vendors: rows,
                lastUpdated: new Date().toISOString(),
              }));
            }
            if (isRemote) {
              addToast(
                'info',
                'Live Sync: Vendor Matrix updated',
                `${changeCount} change${changeCount > 1 ? 's' : ''} synced from team.`
              );
            }
          },
          onMasterLists: (lists, isRemote) => {
            if (Object.keys(lists).length > 0) {
              const nextLists = { ...lists };
              const shouldUpgradeInstallBy =
                !isRemote && shouldUpgradeInstallByToUnified(nextLists.installBy);
              const shouldUpgradeBranches =
                !isRemote &&
                isLegacyPlaceholderList(nextLists.branches, LEGACY_PLACEHOLDER_BRANCHES);

              if (shouldUpgradeInstallBy) {
                nextLists.installBy = INITIAL_MASTER_LISTS.installBy;
                void saveMasterListToCloud('installBy', INITIAL_MASTER_LISTS.installBy, currentUser!.uid);
              }
              if (shouldUpgradeBranches) {
                nextLists.branches = INITIAL_MASTER_LISTS.branches;
                void saveMasterListToCloud('branches', INITIAL_MASTER_LISTS.branches, currentUser!.uid);
              }

              setWorkspace((prev) => ({
                ...prev,
                masterLists: {
                  ...prev.masterLists,
                  ...nextLists,
                },
                lastUpdated: new Date().toISOString(),
              }));
            }
            if (isRemote) {
              addToast('info', 'Live Sync: Master Lists updated', 'Dropdowns refreshed from team.');
            }
          },
          onListenerError: () => {
            setSyncState('local');
            addToast(
              'error',
              'Cloud sync interrupted',
              'Switched to local mode. Check your permissions or network connection.'
            );
          },
        });
      } catch (error) {
        if (cancelled) return;
        setSyncProgressText('');
        setSyncState('local');
        addToast(
          'error',
          'Cloud sync unavailable',
          error instanceof Error ? error.message : 'Unable to connect to Firestore.'
        );
      }
    }

    void initRealtimeSync();

    return () => {
      cancelled = true;
      if (unsubSnapshots) unsubSnapshots();
    };
  }, [authReady, currentUser, cloudSyncVersion, addToast]);

  const handleSignIn = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      addToast('success', 'Signed in with Google', 'Connecting to real-time team workspace...');
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Sign-in cancelled.';
      addToast('error', 'Google Sign-In failed', msg);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setSyncState('local');
    addToast('info', 'Signed out', 'Switched to local browser mode.');
  };

  const handlePublishToCloud = async (targetState: PosWorkspaceState = workspace) => {
    if (!currentUser) return;
    setSyncState('syncing');
    try {
      await publishWorkspaceToCloud(targetState, currentUser, (label) => {
        setSyncProgressText(label);
      });
      setSyncProgressText('');
      setSyncState('live');
      setCloudSyncVersion((v) => v + 1);
      addToast(
        'success',
        'Live Sync Active',
        'All collections are now synced to Cloud Firestore in real time.'
      );
    } catch (error) {
      setSyncProgressText('');
      setSyncState('needs-seed');
      addToast(
        'error',
        'Cloud sync failed',
        error instanceof Error ? error.message : 'Unable to write to Firestore.'
      );
    }
  };

  const counts = useMemo(
    () => ({
      uatPending: workspace.uatTerminals.filter((u) => !u.returnDate?.trim()).length,
      liveTotal: workspace.liveTerminals.length,
      vendorsTotal: workspace.vendors.length,
    }),
    [workspace.uatTerminals, workspace.liveTerminals, workspace.vendors]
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
      } else if (result.skippedReason === 'not_signed_in') {
        addToast(
          'info',
          'Telegram alert skipped',
          'Sign in with Google to send Group Telegram alerts.'
        );
      } else if (result.error) {
        addToast('warning', 'Telegram alert not sent', result.error);
      }
    },
    [addToast]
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
      editUatId?: string;
      editLiveId?: string;
    }
  ) => {
    setActiveSection(section);
    if (section === 'uat') {
      setUatQuickFilter(options?.uatFilter ?? 'All');
      setUatVendorFilter('');
      if (options?.editUatId) {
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
      setLiveVendorFilter(options?.liveVendor ?? '');
      if (options?.editLiveId) {
        const found = workspace.liveTerminals.find((l) => l.id === options.editLiveId);
        if (found) {
          setEditingLive(found);
          setPromoteUatTarget(null);
          setLiveModalOpen(true);
        }
      }
    }
  };

  // UAT Actions (Local optimistic + real-time Firestore push)
  const handleSaveUat = async (
    data: Omit<UatTerminal, 'id' | 'no'>,
    editingId?: string
  ) => {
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
      setWorkspace((prev) => ({
        ...prev,
        uatTerminals: prev.uatTerminals.map((item) =>
          item.id === editingId ? targetRecord : item
        ),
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
      setWorkspace((prev) => ({
        ...prev,
        uatTerminals: [targetRecord, ...prev.uatTerminals],
        lastUpdated: new Date().toISOString(),
      }));
      addToast('success', 'UAT terminal issued', `${data.terminalName} assigned to ${data.installBy}`);
    }

    setUatModalOpen(false);
    setEditingUat(null);

    if (currentUser && syncState === 'live') {
      try {
        await saveUatTerminalToCloud(targetRecord, currentUser.uid, !editingId);
      } catch (error) {
        addToast(
          'error',
          'Cloud save failed',
          error instanceof Error ? error.message : 'Saved locally, but failed to sync UAT record.'
        );
      }
    }

    if (!wasCompleted && isNowCompleted) {
      const pendingUnits = nextUatList.filter(
        (u) => !u.returnDate?.trim() && !isUatCompletedStatus(u.posTestStatus)
      );
      const vendorPending = data.systemName
        ? pendingUnits.filter(
            (u) => u.systemName.trim().toLowerCase() === data.systemName.trim().toLowerCase()
          ).length
        : undefined;

      const alertResult = await dispatchTelegramAlert(currentUser, telegramSettings, {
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
      lastUpdated: new Date().toISOString(),
    }));
    addToast(
      'success',
      'Terminal marked as Returned',
      `${terminal.serialNumber} return date set to ${today}.`
    );

    if (currentUser && syncState === 'live') {
      try {
        await markUatReturnedInCloud(terminal.id, today, currentUser.uid);
      } catch (error) {
        addToast(
          'error',
          'Cloud save failed',
          error instanceof Error ? error.message : 'Saved locally, but failed to sync return date.'
        );
      }
    }

    const pendingUnits = nextUatList.filter(
      (u) => !u.returnDate?.trim() && !isUatCompletedStatus(u.posTestStatus)
    );
    const vendorPending = terminal.systemName
      ? pendingUnits.filter(
          (u) => u.systemName.trim().toLowerCase() === terminal.systemName.trim().toLowerCase()
        ).length
      : undefined;

    const alertResult = await dispatchTelegramAlert(currentUser, telegramSettings, {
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
    const today = getTodayIsoDate();
    let targetLive: LiveTerminal;
    const promotedUat = options.promoteUatId
      ? workspace.uatTerminals.find((u) => u.id === options.promoteUatId)
      : undefined;
    let nextLiveCount = workspace.liveTerminals.length;

    if (options.editingId) {
      const existing = workspace.liveTerminals.find((l) => l.id === options.editingId);
      targetLive = {
        ...data,
        id: options.editingId,
        no: existing?.no ?? 1,
      };
      setWorkspace((prev) => ({
        ...prev,
        liveTerminals: prev.liveTerminals.map((l) =>
          l.id === options.editingId ? targetLive : l
        ),
        lastUpdated: new Date().toISOString(),
      }));
      addToast('success', 'Live terminal updated', `${data.outletName} (TID ${data.tid})`);
    } else {
      const nextNo =
        workspace.liveTerminals.reduce((max, l) => Math.max(max, l.no), 0) + 1;
      targetLive = {
        ...data,
        id: `live-${Date.now()}`,
        no: nextNo,
      };
      nextLiveCount = workspace.liveTerminals.length + 1;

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

    if (currentUser && syncState === 'live') {
      try {
        await saveLiveTerminalToCloud(targetLive, currentUser.uid, {
          isNew: !options.editingId,
          promoteUat: promotedUat,
          todayIso: today,
        });
      } catch (error) {
        addToast(
          'error',
          'Cloud save failed',
          error instanceof Error ? error.message : 'Saved locally, but failed to sync Live terminal.'
        );
      }
    }

    if (!options.editingId) {
      const alertResult = await dispatchTelegramAlert(currentUser, telegramSettings, {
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
    setWorkspace((prev) => ({
      ...prev,
      vendors: prev.vendors.map((v) => (v.id === updated.id ? updated : v)),
      lastUpdated: new Date().toISOString(),
    }));
    addToast('success', 'Vendor updated', `${updated.vendorName} saved.`);

    if (currentUser && syncState === 'live') {
      try {
        await saveVendorToCloud(updated, currentUser.uid);
      } catch (error) {
        addToast(
          'error',
          'Cloud save failed',
          error instanceof Error ? error.message : 'Saved locally, but failed to sync vendor.'
        );
      }
    }
  };

  const handleAddVendor = async (vendor: Omit<VendorInfo, 'id'>) => {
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

    setWorkspace((prev) => ({
      ...prev,
      vendors: [...prev.vendors, newItem],
      masterLists: nextSystemTeam
        ? { ...prev.masterLists, systemTeam: nextSystemTeam }
        : prev.masterLists,
      lastUpdated: new Date().toISOString(),
    }));
    addToast('success', 'Vendor added', `${vendor.vendorName} added to Matrix & System Team.`);

    if (currentUser && syncState === 'live') {
      try {
        await saveVendorToCloud(newItem, currentUser.uid, nextSystemTeam);
      } catch (error) {
        addToast(
          'error',
          'Cloud save failed',
          error instanceof Error ? error.message : 'Saved locally, but failed to sync new vendor.'
        );
      }
    }
  };

  const handleViewVendorTerminals = (vendorName: string, target: 'live' | 'uat') => {
    if (target === 'live') {
      setLiveVendorFilter(vendorName);
      setLiveMissingCompanyOnly(false);
      setLiveLocationFilter('');
      setLivePosTypeFilter('');
      setLiveYearFilter('');
      setActiveSection('live');
    } else {
      setUatVendorFilter(vendorName);
      setUatQuickFilter('All');
      setActiveSection('uat');
    }
  };

  // Master Lists Actions
  const handleUpdateMasterList = async (key: MasterListKey, nextValues: string[]) => {
    const derivedBranches =
      key === 'installBy'
        ? deriveBranchesFromInstallBy(nextValues, workspace.masterLists.branches)
        : undefined;

    setWorkspace((prev) => ({
      ...prev,
      masterLists: {
        ...prev.masterLists,
        [key]: nextValues,
        ...(derivedBranches ? { branches: derivedBranches } : {}),
      },
      lastUpdated: new Date().toISOString(),
    }));
    addToast(
      'success',
      key === 'installBy' ? 'Install by list synchronized' : 'Master list updated',
      key === 'installBy'
        ? `${nextValues.length} staff & branch entries synced across UAT & Live forms.`
        : 'Dropdown options synchronized across all forms.'
    );

    if (currentUser && syncState === 'live') {
      try {
        await saveMasterListToCloud(key, nextValues, currentUser.uid);
        if (derivedBranches) {
          await saveMasterListToCloud('branches', derivedBranches, currentUser.uid);
        }
      } catch (error) {
        addToast(
          'error',
          'Cloud save failed',
          error instanceof Error ? error.message : 'Saved locally, but failed to sync list.'
        );
      }
    }
  };

  // Excel Workbook Import (pushes to cloud automatically if signed in)
  const handleImportWorkbook = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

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

    setWorkspace(nextState);
    if (currentUser) {
      pendingLocalImportRef.current = null;
      const onlyListsChanged =
        syncState === 'live' &&
        nextState.uatTerminals === workspace.uatTerminals &&
        nextState.liveTerminals === workspace.liveTerminals &&
        nextState.vendors === workspace.vendors;

      try {
        if (onlyListsChanged) {
          const keys = Object.keys(nextState.masterLists) as MasterListKey[];
          const changedKeys = keys.filter(
            (k) =>
              JSON.stringify(nextState.masterLists[k]) !== JSON.stringify(workspace.masterLists[k])
          );
          await Promise.all(
            changedKeys.map((k) =>
              saveMasterListToCloud(k, nextState.masterLists[k], currentUser.uid)
            )
          );
          addToast(
            'success',
            'Staff & master lists synced to team',
            `Synced: ${importedSheets.join(', ')}`
          );
        } else {
          addToast(
            'info',
            'Excel imported — syncing to team...',
            `Loaded: ${importedSheets.join(', ')}`
          );
          await handlePublishToCloud(nextState);
        }
      } catch (err) {
        addToast(
          'error',
          'Imported locally, cloud sync failed',
          err instanceof Error ? err.message : 'Please try syncing to cloud again.'
        );
      }
    } else {
      pendingLocalImportRef.current = nextState;
      addToast(
        'success',
        'Excel workbook imported',
        `Loaded: ${importedSheets.join(', ')}. Click "Sign in to Sync" to push to team cloud.`
      );
    }
  };

  const handleResetSeed = async () => {
    const seeded = createSeedWorkspaceState();
    setWorkspace(seeded);
    if (currentUser && syncState === 'live') {
      await handlePublishToCloud(seeded);
    } else {
      addToast(
        'info',
        'Workspace reset to baseline report',
        'Restored 141 UAT, 1,445 Live POS, and 22 Vendor records.'
      );
    }
  };

  const sectionMeta = SECTION_TITLES[activeSection];
  const uatOverdueCount = useMemo(
    () =>
      workspace.uatTerminals.filter((u) => {
        if (u.returnDate?.trim() || !u.installDate?.trim()) return false;
        const ms = Date.now() - new Date(u.installDate).getTime();
        return Number.isFinite(ms) && ms / 86400000 > 365;
      }).length,
    [workspace.uatTerminals]
  );

  return (
    <div className="min-h-screen flex bg-[#000000] text-zinc-900">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={(sec) => {
          setActiveSection(sec);
          if (sec === 'uat') setUatVendorFilter('');
          if (sec === 'live') {
            setLiveVendorFilter('');
            setLiveMissingCompanyOnly(false);
            setLiveLocationFilter('');
            setLivePosTypeFilter('');
            setLiveYearFilter('');
          }
        }}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        counts={counts}
      />

      <div className="flex-1 min-w-0 flex flex-col bg-[#000000]">
        {/* Top Obsidian Announcement Bar */}
        <div className="bg-[#000000] text-white px-4 py-2.5 flex items-center justify-center gap-3 text-xs sm:text-sm font-medium">
          <span className="bronze-gradient-text text-base sm:text-lg font-extrabold tracking-[-0.04em] shrink-0">
            POS Ops
          </span>
          <span className="text-zinc-200 truncate">
            {uatOverdueCount > 0
              ? `${uatOverdueCount} UAT units pending > 1 year · ${counts.liveTotal.toLocaleString()} live terminals synced`
              : `${counts.liveTotal.toLocaleString()} live terminals · ${counts.vendorsTotal} integrated partners`}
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
            className="w-6 h-6 rounded-full bg-[#2c2c2e] text-white hover:bg-zinc-700 inline-flex items-center justify-center transition-colors shrink-0"
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Rounded Workspace Frame */}
        <div className="flex-1 flex flex-col bg-[#f4f5f7] rounded-t-[28px] overflow-x-clip">
          {/* Top Workspace Header */}
          <header className="sticky top-0 z-20 h-16 bg-white/95 backdrop-blur-md border-b border-zinc-200/80 rounded-t-[28px] px-4 sm:px-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 rounded-full text-zinc-600 hover:bg-zinc-100"
                aria-label="Open navigation menu"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="flex items-center gap-2 min-w-0 text-sm">
                <span className="font-semibold text-[#111111] truncate whitespace-nowrap tracking-[-0.01em]">
                  {sectionMeta.title}
                </span>
                <span className="text-zinc-300 hidden sm:inline" aria-hidden="true">
                  /
                </span>
                <span className="text-xs text-zinc-500 hidden sm:inline truncate">
                  {sectionMeta.sourceSheet}
                </span>
              </div>

              {/* Real-Time Sync Status */}
              <div className="hidden md:flex items-center gap-2 pl-3 ml-1 border-l border-zinc-200 text-xs whitespace-nowrap">
                {syncState === 'live' && (
                  <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                    Live Sync Active
                  </span>
                )}
                {syncState === 'connecting' && (
                  <span className="inline-flex items-center gap-1.5 text-amber-700 font-medium">
                    <span className="h-2 w-2 rounded-full bg-amber-500" />
                    Connecting Sync...
                  </span>
                )}
                {syncState === 'syncing' && (
                  <span className="inline-flex items-center gap-1.5 text-[#2d5c86] font-medium tabular-nums">
                    <Cloud className="h-3.5 w-3.5" />
                    {syncProgressText || 'Syncing to Cloud...'}
                  </span>
                )}
                {syncState === 'needs-seed' && (
                  <span className="inline-flex items-center gap-1.5 text-amber-700 font-medium">
                    <span className="h-2 w-2 rounded-full bg-amber-500" />
                    Cloud Ready · Not Synced
                  </span>
                )}
                {syncState === 'local' && (
                  <span className="inline-flex items-center gap-1.5 text-zinc-500 font-medium">
                    <span className="h-2 w-2 rounded-full bg-zinc-400" />
                    Local Mode
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv,.txt,.tsv"
                onChange={handleImportWorkbook}
                className="hidden"
              />
              {currentUser ? (
                <button
                  type="button"
                  onClick={handleSignOut}
                  title={`Signed in as ${currentUser.email || 'Team Member'}`}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-700 bg-white border border-zinc-200 rounded-full hover:bg-zinc-100 whitespace-nowrap transition-colors"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSignIn}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#2d5c86] bg-[#2d5c86]/10 border border-[#2d5c86]/25 rounded-full hover:bg-[#2d5c86]/15 whitespace-nowrap transition-colors"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  Sign in to Sync
                </button>
              )}
              <button
                type="button"
                onClick={() => setTelegramModalOpen(true)}
                title="Configure Group Telegram alerts"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-800 bg-white border border-zinc-300 rounded-full hover:bg-zinc-100 whitespace-nowrap transition-colors"
              >
                <Send className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Telegram Alerts</span>
              </button>
              <button
                type="button"
                onClick={handleResetSeed}
                title="Restore initial workbook dataset"
                className="hidden xl:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-700 bg-white border border-zinc-200 rounded-full hover:bg-zinc-100 whitespace-nowrap transition-colors"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Data
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-800 bg-white border border-zinc-300 rounded-full hover:bg-zinc-100 whitespace-nowrap transition-colors"
              >
                <Upload className="h-3.5 w-3.5" />
                Import .xlsx
              </button>
              <button
                type="button"
                onClick={() => {
                  exportFullWorkbook(workspace);
                  addToast(
                    'success',
                    'Workbook exported',
                    'Downloaded full POS_Integration_UAT_Report.xlsx'
                  );
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#111111] rounded-full hover:bg-zinc-800 whitespace-nowrap transition-colors"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Export Workbook
              </button>
            </div>
          </header>

          {/* Cloud Sync Onboarding Banner when signed in and Firestore workspace is empty */}
          {currentUser && syncState === 'needs-seed' && (
            <div className="bg-[#2d5c86]/10 border-b border-[#2d5c86]/20 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 text-zinc-900">
                <CloudUpload className="h-4 w-4 text-[#2d5c86] shrink-0" />
                <span>
                  Signed in as <strong>{currentUser.email}</strong>. Push the baseline workbook (
                  {workspace.uatTerminals.length} UAT,{' '}
                  {workspace.liveTerminals.length.toLocaleString()} Live,{' '}
                  {workspace.vendors.length} Vendors) to Firestore to start real-time multi-user sync.
                </span>
              </div>
              <button
                type="button"
                onClick={() => handlePublishToCloud(workspace)}
                className="px-4 py-1.5 rounded-full bg-[#111111] text-white font-medium hover:bg-zinc-800 whitespace-nowrap"
              >
                Publish Workbook to Cloud
              </button>
            </div>
          )}

          {/* Main Content Viewport */}
          <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">
            {activeSection === 'dashboard' && (
              <DashboardView
                uatTerminals={workspace.uatTerminals}
                liveTerminals={workspace.liveTerminals}
                vendors={workspace.vendors}
                onNavigate={handleNavigate}
              />
            )}

          {activeSection === 'uat' && (
            <UatTrackerView
              terminals={workspace.uatTerminals}
              masterLists={workspace.masterLists}
              quickFilter={uatQuickFilter}
              onQuickFilterChange={setUatQuickFilter}
              vendorFilter={uatVendorFilter}
              onClearVendorFilter={() => setUatVendorFilter('')}
              onOpenIssueModal={() => {
                setEditingUat(null);
                setUatModalOpen(true);
              }}
              onOpenEditModal={(row) => {
                setEditingUat(row);
                setUatModalOpen(true);
              }}
              onMarkReturned={handleMarkReturned}
              onPromoteToLive={(row) => {
                setEditingLive(null);
                setPromoteUatTarget(row);
                setLiveModalOpen(true);
              }}
              onNotifyExport={(msg) => addToast('success', 'Export complete', msg)}
            />
          )}

          {activeSection === 'live' && (
            <LiveTerminalsView
              terminals={workspace.liveTerminals}
              masterLists={workspace.masterLists}
              initialLocationFilter={liveLocationFilter}
              initialPosTypeFilter={livePosTypeFilter}
              initialVendorFilter={liveVendorFilter}
              initialMissingSystemOnly={liveMissingCompanyOnly}
              initialYearFilter={liveYearFilter}
              onClearExternalFilters={() => {
                setLiveLocationFilter('');
                setLivePosTypeFilter('');
                setLiveVendorFilter('');
                setLiveYearFilter('');
                setLiveMissingCompanyOnly(false);
              }}
              onOpenAddModal={() => {
                setEditingLive(null);
                setPromoteUatTarget(null);
                setLiveModalOpen(true);
              }}
              onOpenEditModal={(row) => {
                setEditingLive(row);
                setPromoteUatTarget(null);
                setLiveModalOpen(true);
              }}
              onNotifyExport={(msg) => addToast('success', 'Export complete', msg)}
            />
          )}

          {activeSection === 'vendors' && (
            <VendorMatrixView
              vendors={workspace.vendors}
              liveTerminals={workspace.liveTerminals}
              uatTerminals={workspace.uatTerminals}
              masterLists={workspace.masterLists}
              onUpdateVendor={handleUpdateVendor}
              onAddVendor={handleAddVendor}
              onViewTerminals={handleViewVendorTerminals}
            />
          )}

          {activeSection === 'lists' && (
            <MasterListsView
              masterLists={workspace.masterLists}
              onUpdateList={handleUpdateMasterList}
              onNotifyError={(msg) => addToast('error', 'Validation error', msg)}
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
        open={telegramModalOpen}
        currentUser={currentUser}
        settings={telegramSettings}
        knownGroupNames={knownTelegramGroups}
        onClose={() => setTelegramModalOpen(false)}
        onSaveSettings={(next) => {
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
        onSignIn={handleSignIn}
        onNotify={addToast}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

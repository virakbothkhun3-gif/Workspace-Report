import {
  generateSeedInstallerReports,
  generateSeedProjectSchedules,
  INITIAL_MASTER_LISTS,
  LEGACY_PLACEHOLDER_ZONE_LEADS,
} from '../data/seedData';
import { isLegacyPlaceholderList } from '../data/staffDirectory';
import { PosWorkspaceState } from '../types/pos';
import {
  deduplicateInstallerRecords,
  normalizeInstallType,
  normalizeMerchantStatus,
} from '../utils/installerHelpers';
import { MAX_ACTIVITY_LOGS } from '../utils/activityLog';
import { normalizeLiveMonthLabel } from '../utils/uatHelpers';
import { getAuthHeaders } from './authService';

interface CloudflareWorkspaceGetResponse {
  enabled: boolean;
  workspace?: PosWorkspaceState | null;
}

export function normalizeWorkspaceState(state: PosWorkspaceState): PosWorkspaceState {
  const normalizedLive = (state.liveTerminals ?? []).map((l) => ({
    ...l,
    month: normalizeLiveMonthLabel(l.month, l.integratedDate),
    installerName: l.installerName ?? '',
    branchCode: l.branchCode ?? '',
    branchName: l.branchName ?? '',
  }));

  let installerReports = Array.isArray(state.installerReports)
    ? state.installerReports.map((r, idx) => ({
        ...r,
        no: r.no || idx + 1,
        types: r.types ?? '',
        serialNumber: r.serialNumber ?? '',
        tid: r.tid ?? '',
        mid: r.mid ?? '',
        merchantName: r.merchantName ?? '',
        installType:
          r.installType !== undefined
            ? normalizeInstallType(r.installType)
            : normalizeMerchantStatus(r.merchantStatus) === 'REPLACE'
              ? 'Replace'
              : normalizeMerchantStatus(r.merchantStatus) === 'NEW'
                ? 'New Install'
                : '',
        location: r.location ?? '',
        status: r.status ?? 'LIVE',
        address: r.address ?? '',
        posStand: r.posStand ?? 'No',
        posStandInstallDate: r.posStandInstallDate ?? '',
        chargingDock: r.chargingDock ?? 'No',
        simCard: r.simCard ?? '',
        merchantStatus: normalizeMerchantStatus(r.merchantStatus),
        installDate: r.installDate ?? '',
        installBy: r.installBy ?? '',
        zoneLead: r.zoneLead?.trim()
          ? r.zoneLead.trim()
          : /^inst-\d{4}$/.test(r.id)
            ? INITIAL_MASTER_LISTS.zoneLead[idx % INITIAL_MASTER_LISTS.zoneLead.length] ?? ''
            : '',
        branchCode: r.branchCode ?? '',
        branchName: r.branchName ?? '',
      }))
    : generateSeedInstallerReports(normalizedLive);

  installerReports = deduplicateInstallerRecords(installerReports).cleaned;

  return {
    ...state,
    uatTerminals: (state.uatTerminals ?? []).map((u) => ({
      ...u,
      branchCode: u.branchCode ?? '',
      branchName: u.branchName ?? '',
    })),
    liveTerminals: normalizedLive,
    masterLists: {
      ...INITIAL_MASTER_LISTS,
      ...state.masterLists,
      zoneLead:
        !Array.isArray(state.masterLists?.zoneLead) ||
        state.masterLists.zoneLead.length === 0 ||
        isLegacyPlaceholderList(state.masterLists.zoneLead, LEGACY_PLACEHOLDER_ZONE_LEADS)
          ? INITIAL_MASTER_LISTS.zoneLead
          : state.masterLists.zoneLead,
    },
    merchantPinLogs: Array.isArray(state.merchantPinLogs)
      ? state.merchantPinLogs.map((p) => ({
          ...p,
          month: normalizeLiveMonthLabel(p.month, p.changeDate),
          branchCode: p.branchCode ?? '',
          branchName: p.branchName ?? '',
        }))
      : [],
    onSiteActions: Array.isArray(state.onSiteActions)
      ? state.onSiteActions.map((a, idx) => ({
          ...a,
          no: a.no || idx + 1,
          branchCode: a.branchCode ?? '',
          branchName: a.branchName ?? '',
          remark: a.remark ?? '',
        }))
      : [],
    installerReports,
    zoneSchedules: Array.isArray(state.zoneSchedules)
      ? state.zoneSchedules.map((z, idx) => {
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
        })
      : generateSeedProjectSchedules(),
    savedDuplicateAlerts: Array.isArray(state.savedDuplicateAlerts)
      ? state.savedDuplicateAlerts.filter(
          (a) => a && typeof a.key === 'string' && Array.isArray(a.records)
        )
      : undefined,
    dismissedDuplicateAlertKeys: Array.isArray(state.dismissedDuplicateAlertKeys)
      ? state.dismissedDuplicateAlertKeys.filter((k) => typeof k === 'string')
      : undefined,
    activityLogs: Array.isArray(state.activityLogs)
      ? state.activityLogs.slice(0, MAX_ACTIVITY_LOGS)
      : [],
  };
}

export async function fetchCloudflareWorkspace(): Promise<CloudflareWorkspaceGetResponse> {
  try {
    const res = await fetch('/api/workspace', {
      credentials: 'same-origin',
      headers: getAuthHeaders(false),
    });
    if (!res.ok) {
      return { enabled: false };
    }
    const data = (await res.json()) as CloudflareWorkspaceGetResponse;
    if (!data || !data.enabled) {
      return { enabled: false };
    }
    if (
      data.workspace &&
      Array.isArray(data.workspace.uatTerminals) &&
      Array.isArray(data.workspace.liveTerminals) &&
      Array.isArray(data.workspace.vendors) &&
      data.workspace.masterLists
    ) {
      return {
        enabled: true,
        workspace: normalizeWorkspaceState(data.workspace),
      };
    }
    return { enabled: true, workspace: null };
  } catch {
    return { enabled: false };
  }
}

export async function saveCloudflareWorkspace(state: PosWorkspaceState): Promise<boolean> {
  const res = await fetch('/api/workspace', {
    method: 'PUT',
    credentials: 'same-origin',
    headers: getAuthHeaders(true),
    body: JSON.stringify({ workspace: state }),
  });
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || 'Failed to save workspace to Cloudflare.');
  }
  const data = (await res.json()) as { ok?: boolean };
  return Boolean(data.ok);
}

import { PosWorkspaceState } from '../types/pos';
import { normalizeLiveMonthLabel } from '../utils/uatHelpers';
import { getAuthHeaders } from './authService';

interface CloudflareWorkspaceGetResponse {
  enabled: boolean;
  workspace?: PosWorkspaceState | null;
}

export function normalizeWorkspaceState(state: PosWorkspaceState): PosWorkspaceState {
  return {
    ...state,
    uatTerminals: (state.uatTerminals ?? []).map((u) => ({
      ...u,
      branchCode: u.branchCode ?? '',
      branchName: u.branchName ?? '',
    })),
    liveTerminals: (state.liveTerminals ?? []).map((l) => ({
      ...l,
      month: normalizeLiveMonthLabel(l.month, l.integratedDate),
      installerName: l.installerName ?? '',
      branchCode: l.branchCode ?? '',
      branchName: l.branchName ?? '',
    })),
    merchantPinLogs: Array.isArray(state.merchantPinLogs)
      ? state.merchantPinLogs.map((p) => ({
          ...p,
          month: normalizeLiveMonthLabel(p.month, p.changeDate),
          branchCode: p.branchCode ?? '',
          branchName: p.branchName ?? '',
        }))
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

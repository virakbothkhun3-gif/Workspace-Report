import { getAuthHeaders } from './authService';

const TELEGRAM_SETTINGS_KEY = 'pos_ops_telegram_alerts_v1';

export interface TelegramAlertSettings {
  enabled: boolean;
  notifyOnUatCompleted: boolean;
  notifyOnLiveAdded: boolean;
  defaultChatId: string;
  groupRoutes: Record<string, string>;
}

export interface TelegramServerStatus {
  configured: boolean;
  hasDefaultChatId: boolean;
  botUsername?: string;
}

export type TelegramAlertEventType =
  | 'uat_completed'
  | 'live_added'
  | 'uat_promoted_live';

export interface TelegramNotifyPayload {
  eventType: TelegramAlertEventType;
  terminalName: string;
  serialNumber?: string;
  tid?: string;
  mid?: string;
  posType?: string;
  systemName?: string;
  status?: string;
  location?: string;
  serviceType?: string;
  installDate?: string;
  returnDate?: string;
  integratedDate?: string;
  staffId?: string;
  installBy?: string;
  branchCode?: string;
  branchName?: string;
  telegramGroup?: string;
  remarks?: string;
  remainingPendingUat?: number;
  remainingVendorPendingUat?: number;
  totalLiveCount?: number;
}

export interface TelegramDispatchResult {
  sent: boolean;
  skippedReason?: string;
  chatId?: string;
  error?: string;
}

export const DEFAULT_TELEGRAM_SETTINGS: TelegramAlertSettings = {
  enabled: true,
  notifyOnUatCompleted: true,
  notifyOnLiveAdded: true,
  defaultChatId: '',
  groupRoutes: {},
};

export function loadTelegramAlertSettings(): TelegramAlertSettings {
  try {
    const raw = localStorage.getItem(TELEGRAM_SETTINGS_KEY);
    if (!raw) return DEFAULT_TELEGRAM_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<TelegramAlertSettings>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      notifyOnUatCompleted:
        typeof parsed.notifyOnUatCompleted === 'boolean' ? parsed.notifyOnUatCompleted : true,
      notifyOnLiveAdded:
        typeof parsed.notifyOnLiveAdded === 'boolean' ? parsed.notifyOnLiveAdded : true,
      defaultChatId: typeof parsed.defaultChatId === 'string' ? parsed.defaultChatId.trim() : '',
      groupRoutes:
        parsed.groupRoutes && typeof parsed.groupRoutes === 'object' ? parsed.groupRoutes : {},
    };
  } catch {
    return DEFAULT_TELEGRAM_SETTINGS;
  }
}

export function saveTelegramAlertSettings(settings: TelegramAlertSettings): void {
  try {
    localStorage.setItem(TELEGRAM_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore localStorage quota issues
  }
}

export function isUatCompletedStatus(status: string): boolean {
  const norm = status.trim().toLowerCase();
  if (!norm) return false;
  return (
    norm === 'uat passed' ||
    norm === 'returned to stock' ||
    /\b(pass(ed)?|complete(d)?|done|return(ed)?|finish(ed)?)\b/.test(norm)
  );
}

const CHAT_ID_PATTERN = /^(?:-\d{5,20}|\d{5,20}|@[a-zA-Z0-9_]{5,64})$/;

export function isValidTelegramChatId(value: string): boolean {
  return CHAT_ID_PATTERN.test(value.trim());
}

export function resolveTargetChatId(
  groupName: string,
  settings: TelegramAlertSettings
): string {
  const trimmedGroup = groupName.trim();
  if (trimmedGroup) {
    const exactMatch = settings.groupRoutes[trimmedGroup];
    if (exactMatch && isValidTelegramChatId(exactMatch)) {
      return exactMatch.trim();
    }
    const lowerGroup = trimmedGroup.toLowerCase();
    for (const [key, val] of Object.entries(settings.groupRoutes)) {
      if (key.trim().toLowerCase() === lowerGroup && isValidTelegramChatId(val)) {
        return val.trim();
      }
    }
    if (isValidTelegramChatId(trimmedGroup)) {
      return trimmedGroup;
    }
  }
  const fallbackChatId = settings.defaultChatId.trim();
  return isValidTelegramChatId(fallbackChatId) ? fallbackChatId : '';
}

export async function fetchTelegramStatus(): Promise<TelegramServerStatus> {
  const res = await fetch('/api/telegram/status', {
    credentials: 'same-origin',
    headers: getAuthHeaders(false),
  });
  if (!res.ok) {
    throw new Error('Unable to check Telegram status.');
  }
  return (await res.json()) as TelegramServerStatus;
}

export async function sendTelegramTestAlert(chatId: string): Promise<{ chatId: string }> {
  const res = await fetch('/api/telegram/test', {
    method: 'POST',
    credentials: 'same-origin',
    headers: getAuthHeaders(true),
    body: JSON.stringify({ chatId: chatId.trim() }),
  });
  const data = (await res.json()) as { ok?: boolean; chatId?: string; error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Failed to send test Telegram alert.');
  }
  return { chatId: data.chatId || chatId };
}

export async function dispatchTelegramAlert(
  settings: TelegramAlertSettings,
  payload: TelegramNotifyPayload
): Promise<TelegramDispatchResult> {
  if (!settings.enabled) {
    return { sent: false, skippedReason: 'disabled' };
  }
  if (payload.eventType === 'uat_completed' && !settings.notifyOnUatCompleted) {
    return { sent: false, skippedReason: 'uat_disabled' };
  }
  if (payload.eventType === 'live_added' && !settings.notifyOnLiveAdded) {
    return { sent: false, skippedReason: 'live_disabled' };
  }
  if (
    payload.eventType === 'uat_promoted_live' &&
    !settings.notifyOnUatCompleted &&
    !settings.notifyOnLiveAdded
  ) {
    return { sent: false, skippedReason: 'both_disabled' };
  }

  const targetChatId = resolveTargetChatId(payload.telegramGroup || '', settings);
  try {
    const res = await fetch('/api/telegram/notify', {
      method: 'POST',
      credentials: 'same-origin',
      headers: getAuthHeaders(true),
      body: JSON.stringify({
        ...payload,
        ...(targetChatId ? { targetChatId } : {}),
      }),
    });
    const data = (await res.json()) as { ok?: boolean; chatId?: string; error?: string };
    if (!res.ok || !data.ok) {
      return {
        sent: false,
        error: data.error || 'Telegram alert could not be delivered.',
      };
    }
    return {
      sent: true,
      chatId: data.chatId,
    };
  } catch (err) {
    return {
      sent: false,
      error: err instanceof Error ? err.message : 'Network error sending Telegram alert.',
    };
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx === -1) {
        reject(new Error('Could not encode PDF file.'));
        return;
      }
      resolve(result.slice(commaIdx + 1));
    };
    reader.onerror = () => reject(new Error('Could not read PDF file.'));
    reader.readAsDataURL(blob);
  });
}

export async function sendTelegramPdfDocument(options: {
  pdfBlob: Blob;
  filename: string;
  chatId?: string;
  caption?: string;
}): Promise<{ chatId: string; filename: string; messageId?: number }> {
  const pdfBase64 = await blobToBase64(options.pdfBlob);
  const res = await fetch('/api/telegram/send-document', {
    method: 'POST',
    credentials: 'same-origin',
    headers: getAuthHeaders(true),
    body: JSON.stringify({
      pdfBase64,
      filename: options.filename,
      chatId: options.chatId?.trim() || '',
      caption: options.caption?.trim() || '',
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    chatId?: string;
    filename?: string;
    messageId?: number;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Failed to send PDF to Telegram.');
  }
  return {
    chatId: data.chatId || options.chatId || '',
    filename: data.filename || options.filename,
    messageId: data.messageId,
  };
}


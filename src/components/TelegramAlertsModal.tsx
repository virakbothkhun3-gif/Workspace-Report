import { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import { CheckCircle2, Download, LogIn, Plus, Send, Trash2, X } from 'lucide-react';
import {
  TelegramAlertSettings,
  TelegramServerStatus,
  fetchTelegramStatus,
  isValidTelegramChatId,
  sendTelegramTestAlert,
} from '../services/telegramAlerts';

const WEBAPP_LOGO_URL = '/src/assets/images/webapp_logo_1797236099441.jpg';
const TELEGRAM_BOT_LOGO_URL = '/src/assets/images/telegram_bot_logo_1797236099770.jpg';

interface TelegramAlertsModalProps {
  open: boolean;
  currentUser: User | null;
  settings: TelegramAlertSettings;
  knownGroupNames: string[];
  onClose: () => void;
  onSaveSettings: (next: TelegramAlertSettings) => void;
  onSignIn: () => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

export function TelegramAlertsModal({
  open,
  currentUser,
  settings,
  knownGroupNames,
  onClose,
  onSaveSettings,
  onSignIn,
  onNotify,
}: TelegramAlertsModalProps) {
  const [draft, setDraft] = useState<TelegramAlertSettings>(settings);
  const [serverStatus, setServerStatus] = useState<TelegramServerStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);

  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupChatId, setNewGroupChatId] = useState('');
  const [routeError, setRouteError] = useState('');
  const [webLogoFailed, setWebLogoFailed] = useState(false);
  const [botLogoFailed, setBotLogoFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDraft(settings);
    setRouteError('');
    setNewGroupName('');
    setNewGroupChatId('');

    let cancelled = false;
    setLoadingStatus(true);
    fetchTelegramStatus(currentUser)
      .then((status) => {
        if (!cancelled) setServerStatus(status);
      })
      .catch(() => {
        if (!cancelled) setServerStatus(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingStatus(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, settings, currentUser]);

  const unmappedKnownGroups = useMemo(
    () => knownGroupNames.filter((g) => g && !(g in draft.groupRoutes)),
    [knownGroupNames, draft.groupRoutes]
  );

  if (!open) return null;

  const chatIdInvalid =
    draft.defaultChatId.trim() !== '' && !isValidTelegramChatId(draft.defaultChatId);

  const handleAddRoute = () => {
    const group = newGroupName.trim();
    const chatId = newGroupChatId.trim();
    if (!group) {
      setRouteError('Enter or select a Telegram Group name from your terminals.');
      return;
    }
    if (!isValidTelegramChatId(chatId)) {
      setRouteError('Enter a valid Chat ID (e.g. -1001234567890) or @channelusername.');
      return;
    }
    setRouteError('');
    setDraft((prev) => ({
      ...prev,
      groupRoutes: {
        ...prev.groupRoutes,
        [group]: chatId,
      },
    }));
    setNewGroupName('');
    setNewGroupChatId('');
  };

  const handleRemoveRoute = (group: string) => {
    setDraft((prev) => {
      const nextRoutes = { ...prev.groupRoutes };
      delete nextRoutes[group];
      return { ...prev, groupRoutes: nextRoutes };
    });
  };

  const handleSave = () => {
    if (chatIdInvalid) {
      onNotify(
        'error',
        'Invalid Default Chat ID',
        'Use a numeric group Chat ID (e.g. -1001234567890) or @channelusername.'
      );
      return;
    }
    onSaveSettings({
      ...draft,
      defaultChatId: draft.defaultChatId.trim(),
    });
    onClose();
  };

  const handleTest = async () => {
    if (chatIdInvalid) {
      onNotify(
        'error',
        'Invalid Default Chat ID',
        'Fix the Default Group Chat ID format before sending a test alert.'
      );
      return;
    }
    setSendingTest(true);
    try {
      const result = await sendTelegramTestAlert(currentUser, draft.defaultChatId);
      onNotify(
        'success',
        'Test alert sent to Telegram',
        `Delivered message to group ${result.chatId}.`
      );
    } catch (err) {
      onNotify(
        'error',
        'Telegram test failed',
        err instanceof Error ? err.message : 'Unable to deliver test message.'
      );
    } finally {
      setSendingTest(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="telegram-alerts-title"
    >
      <div className="bg-white rounded-[24px] border border-zinc-200 shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-zinc-200 flex items-center justify-between">
          <div>
            <h2
              id="telegram-alerts-title"
              className="text-lg font-semibold text-[#111111] tracking-[-0.02em]"
            >
              Group Telegram Alerts
            </h2>
            <p className="text-xs text-[#52525b] mt-0.5">
              Automatically notify your Telegram group when UAT terminals complete or new Live
              terminals are added.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Web App & Telegram Bot Logo Kit */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-2xl border border-zinc-200 bg-white p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {webLogoFailed ? (
                  <div className="h-12 w-12 rounded-xl bg-[#0b0d10] text-white flex items-center justify-center text-xs font-bold shrink-0">
                    OW
                  </div>
                ) : (
                  <img
                    src={WEBAPP_LOGO_URL}
                    alt="Operation Workspace web app logo"
                    referrerPolicy="no-referrer"
                    onError={() => setWebLogoFailed(true)}
                    className="h-12 w-12 rounded-xl object-cover border border-zinc-200 shrink-0 bg-[#0b0d10]"
                  />
                )}
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#111111] truncate">Web App Logo</p>
                  <p className="text-[11px] text-[#52525b] truncate">Sidebar &amp; App Icon</p>
                </div>
              </div>
              <a
                href={WEBAPP_LOGO_URL}
                download="operation-workspace-logo.jpg"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200 whitespace-nowrap shrink-0 transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                Download
              </a>
            </div>

            <div className="rounded-2xl border border-zinc-200 bg-white p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {botLogoFailed ? (
                  <div className="h-12 w-12 rounded-full bg-[#0b0d10] text-white flex items-center justify-center shrink-0">
                    <Send className="h-4 w-4" />
                  </div>
                ) : (
                  <img
                    src={TELEGRAM_BOT_LOGO_URL}
                    alt="POS Ops Telegram bot avatar logo"
                    referrerPolicy="no-referrer"
                    onError={() => setBotLogoFailed(true)}
                    className="h-12 w-12 rounded-full object-cover border border-zinc-200 shrink-0 bg-[#0b0d10]"
                  />
                )}
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#111111] truncate">Telegram Bot Logo</p>
                  <p className="text-[11px] text-[#52525b] truncate">Set via @BotFather /setuserpic</p>
                </div>
              </div>
              <a
                href={TELEGRAM_BOT_LOGO_URL}
                download="pos-ops-telegram-bot-avatar.jpg"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200 whitespace-nowrap shrink-0 transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                Download
              </a>
            </div>
          </div>

          {/* Server Bot Status */}
          <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-[0.06em] text-zinc-600">
                Telegram Bot Connection
              </span>
              {loadingStatus ? (
                <span className="text-xs text-zinc-500">Checking...</span>
              ) : serverStatus?.configured ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {serverStatus.botUsername
                    ? `Bot Ready (@${serverStatus.botUsername})`
                    : 'Server Bot Token Configured'}
                </span>
              ) : (
                <span className="text-xs font-medium text-amber-700">
                  TELEGRAM_BOT_TOKEN not set in Secrets
                </span>
              )}
            </div>
            <p className="text-xs text-[#52525b] leading-relaxed">
              For security, your Telegram Bot Token is stored only on the server via{' '}
              <strong className="text-zinc-800">Settings → Secrets</strong> (
              <code className="font-mono text-[11px] bg-white px-1.5 py-0.5 rounded border border-zinc-200">
                TELEGRAM_BOT_TOKEN
              </code>{' '}
              and optional default{' '}
              <code className="font-mono text-[11px] bg-white px-1.5 py-0.5 rounded border border-zinc-200">
                TELEGRAM_CHAT_ID
              </code>
              ). Add your bot to your Telegram group so it can post alerts.
            </p>
          </div>

          {!currentUser && (
            <div className="rounded-2xl border border-[#2d5c86]/25 bg-[#2d5c86]/5 p-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-zinc-800">
                Sign in with Google to authorize sending alerts to your Telegram group.
              </p>
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium text-white bg-[#111111] hover:bg-zinc-800 whitespace-nowrap"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign in with Google
              </button>
            </div>
          )}

          {/* Event Toggles */}
          <div className="space-y-3">
            <div className="flex items-center justify-between rounded-2xl border border-zinc-200 px-4 py-3">
              <div>
                <p className="text-sm font-medium text-[#111111]">Enable Group Telegram Alerts</p>
                <p className="text-xs text-[#52525b]">
                  Master toggle for dispatching automatic alerts on terminal milestones.
                </p>
              </div>
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(e) => setDraft((p) => ({ ...p, enabled: e.target.checked }))}
                className="h-4 w-4 accent-[#111111] cursor-pointer"
                aria-label="Enable Group Telegram Alerts"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex items-start gap-3 rounded-2xl border border-zinc-200 p-3.5 cursor-pointer hover:bg-zinc-50">
                <input
                  type="checkbox"
                  checked={draft.notifyOnUatCompleted}
                  disabled={!draft.enabled}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, notifyOnUatCompleted: e.target.checked }))
                  }
                  className="mt-0.5 h-4 w-4 accent-[#111111]"
                />
                <div>
                  <span className="block text-xs font-semibold text-[#111111]">
                    UAT Terminal Completed
                  </span>
                  <span className="block text-[11px] text-[#52525b] mt-0.5">
                    Alerts when a UAT unit is marked Returned, UAT Passed, or promoted to Live.
                  </span>
                </div>
              </label>

              <label className="flex items-start gap-3 rounded-2xl border border-zinc-200 p-3.5 cursor-pointer hover:bg-zinc-50">
                <input
                  type="checkbox"
                  checked={draft.notifyOnLiveAdded}
                  disabled={!draft.enabled}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, notifyOnLiveAdded: e.target.checked }))
                  }
                  className="mt-0.5 h-4 w-4 accent-[#111111]"
                />
                <div>
                  <span className="block text-xs font-semibold text-[#111111]">
                    Add Live Terminal
                  </span>
                  <span className="block text-[11px] text-[#52525b] mt-0.5">
                    Alerts whenever a new Live terminal is added or promoted from UAT.
                  </span>
                </div>
              </label>
            </div>
          </div>

          {/* Default Group Chat ID */}
          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1">
              Default Telegram Group Chat ID
              {serverStatus?.hasDefaultChatId ? ' (Optional override)' : ''}
            </label>
            <input
              type="text"
              value={draft.defaultChatId}
              onChange={(e) => setDraft((p) => ({ ...p, defaultChatId: e.target.value }))}
              placeholder={
                serverStatus?.hasDefaultChatId
                  ? 'Using server TELEGRAM_CHAT_ID — enter to override'
                  : 'e.g. -1001234567890 or @your_channel'
              }
              className={`w-full rounded-xl border px-3.5 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#2d5c86] ${
                chatIdInvalid ? 'border-red-400 bg-red-50/40' : 'border-zinc-300'
              }`}
            />
            {chatIdInvalid ? (
              <p className="mt-1 text-xs text-red-600">
                Use a numeric group Chat ID (starts with -100... or digits) or @channelusername.
              </p>
            ) : (
              <p className="mt-1 text-[11px] text-[#52525b]">
                Tip: Add your bot to the Telegram group and message <code className="font-mono">@RawDataBot</code> or check <code className="font-mono">getUpdates</code> to find the negative group Chat ID.
              </p>
            )}
          </div>

          {/* Group Name Routing */}
          <div className="space-y-2.5">
            <div>
              <span className="block text-xs font-medium text-zinc-700">
                Route Specific Group Names to Different Telegram Chats (Optional)
              </span>
              <span className="block text-[11px] text-[#52525b]">
                Match a terminal&apos;s Telegram Group field (e.g. Live-Odoo or POS-UAT-Odoo) to a
                specific group Chat ID. Unmapped terminals use the Default Chat ID above.
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2">
              <input
                type="text"
                list="known-telegram-groups"
                value={newGroupName}
                onChange={(e) => {
                  setNewGroupName(e.target.value);
                  if (routeError) setRouteError('');
                }}
                placeholder="Group name (e.g. Live-Odoo)"
                className="rounded-xl border border-zinc-300 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#2d5c86]"
              />
              <datalist id="known-telegram-groups">
                {unmappedKnownGroups.map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
              <input
                type="text"
                value={newGroupChatId}
                onChange={(e) => {
                  setNewGroupChatId(e.target.value);
                  if (routeError) setRouteError('');
                }}
                placeholder="Chat ID (e.g. -1001234567890)"
                className="rounded-xl border border-zinc-300 px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#2d5c86]"
              />
              <button
                type="button"
                onClick={handleAddRoute}
                className="inline-flex items-center justify-center gap-1 px-3.5 py-2 rounded-xl text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-800 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Route
              </button>
            </div>
            {routeError && <p className="text-xs text-red-600">{routeError}</p>}

            {Object.keys(draft.groupRoutes).length > 0 && (
              <div className="border border-zinc-200 rounded-2xl divide-y divide-zinc-100 overflow-hidden">
                {Object.entries(draft.groupRoutes).map(([group, chatId]) => (
                  <div
                    key={group}
                    className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="font-medium text-[#111111] truncate">{group}</span>
                      <span className="text-zinc-400">→</span>
                      <span className="font-mono text-zinc-700 truncate">{chatId}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveRoute(group)}
                      className="p-1 rounded-full text-zinc-400 hover:text-red-600 hover:bg-red-50"
                      aria-label={`Remove route for ${group}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-zinc-200 bg-zinc-50 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            disabled={sendingTest || !currentUser || !serverStatus?.configured}
            onClick={handleTest}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-medium text-[#2d5c86] bg-[#2d5c86]/10 border border-[#2d5c86]/25 hover:bg-[#2d5c86]/15 disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap transition-colors"
          >
            <Send className="h-3.5 w-3.5" />
            {sendingTest ? 'Sending Test...' : 'Send Test Alert'}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-full text-xs font-medium text-zinc-700 bg-white border border-zinc-300 hover:bg-zinc-100"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-5 py-2 rounded-full text-xs font-medium text-white bg-[#111111] hover:bg-zinc-800"
            >
              Save Settings
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

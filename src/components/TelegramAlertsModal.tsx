import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Download, Plus, Send, Trash2, X } from 'lucide-react';
import {
  TelegramAlertSettings,
  TelegramServerStatus,
  fetchTelegramStatus,
  isValidTelegramChatId,
  sendTelegramTestAlert,
} from '../services/telegramAlerts';

const WEBAPP_LOGO_URL = '/assets/aistudio/Logo_eb34ec6f.jpg';
const TELEGRAM_BOT_LOGO_URL = '/src/assets/images/telegram_bot_logo_1797236099770.jpg';

interface TelegramAlertsModalProps {
  open: boolean;
  settings: TelegramAlertSettings;
  knownGroupNames: string[];
  onClose: () => void;
  onSaveSettings: (next: TelegramAlertSettings) => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

export function TelegramAlertsModal({
  open,
  settings,
  knownGroupNames,
  onClose,
  onSaveSettings,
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
    fetchTelegramStatus()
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
  }, [open, settings]);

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
      const result = await sendTelegramTestAlert(draft.defaultChatId);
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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/45 dark:bg-slate-950/65 backdrop-blur-md p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="telegram-alerts-title"
    >
      <div className="glass-surface-strong rounded-t-[24px] sm:rounded-[24px] w-full max-w-2xl max-h-[92dvh] sm:max-h-[90vh] flex flex-col overflow-hidden">
        <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
          <span className="w-10 h-1 rounded-full bg-zinc-400/60 dark:bg-slate-400/45" aria-hidden="true" />
        </div>
        {/* Modal Header */}
        <div className="px-4 sm:px-6 py-3 sm:py-4 bg-white/50 dark:bg-[#102d48]/45 flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2
              id="telegram-alerts-title"
              className="text-base sm:text-lg font-semibold text-[#111111] dark:text-[#e6f1fa] tracking-[-0.02em]"
            >
              Group Telegram Alerts
            </h2>
            <p className="text-xs text-[#52525b] dark:text-[#9cbcd4] mt-0.5">
              Automatically notify your Telegram group when UAT terminals complete or new Live
              terminals are added.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-full text-zinc-500 dark:text-[#82a6c4] hover:bg-white/70 dark:hover:bg-white/[0.09] hover:text-zinc-900 dark:hover:text-white shrink-0"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* Web App & Telegram Bot Logo Kit */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-2xl bg-white/75 dark:bg-[#102d48]/72 shadow-xs p-3.5 flex items-center justify-between gap-3">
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
                    className="h-12 w-12 rounded-xl object-cover shrink-0 bg-[#0b0d10]"
                  />
                )}
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#111111] dark:text-[#e6f1fa] truncate">Web App Logo</p>
                  <p className="text-[11px] text-[#52525b] dark:text-[#9cbcd4] truncate">Sidebar &amp; App Icon</p>
                </div>
              </div>
              <a
                href={WEBAPP_LOGO_URL}
                download="operation-workspace-logo.jpg"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] bg-slate-900/[0.06] dark:bg-white/[0.08] hover:bg-slate-900/[0.1] whitespace-nowrap shrink-0 transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                Download
              </a>
            </div>

            <div className="rounded-2xl bg-white/75 dark:bg-[#102d48]/72 shadow-xs p-3.5 flex items-center justify-between gap-3">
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
                    className="h-12 w-12 rounded-full object-cover shrink-0 bg-[#0b0d10]"
                  />
                )}
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#111111] dark:text-[#e6f1fa] truncate">Telegram Bot Logo</p>
                  <p className="text-[11px] text-[#52525b] dark:text-[#9cbcd4] truncate">Set via @BotFather /setuserpic</p>
                </div>
              </div>
              <a
                href={TELEGRAM_BOT_LOGO_URL}
                download="pos-ops-telegram-bot-avatar.jpg"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] bg-slate-900/[0.06] dark:bg-white/[0.08] hover:bg-slate-900/[0.1] whitespace-nowrap shrink-0 transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                Download
              </a>
            </div>
          </div>

          {/* Server Bot Status */}
          <div className="rounded-2xl bg-white/75 dark:bg-[#102d48]/72 shadow-xs p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-[0.06em] text-zinc-600 dark:text-[#9cbcd4]">
                Telegram Bot Connection
              </span>
              {loadingStatus ? (
                <span className="text-xs text-zinc-500 dark:text-[#82a6c4]">Checking...</span>
              ) : serverStatus?.configured ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {serverStatus.botUsername
                    ? `Bot Ready (@${serverStatus.botUsername})`
                    : 'Server Bot Token Configured'}
                </span>
              ) : (
                <span className="text-xs font-medium text-amber-700 dark:text-amber-300">
                  TELEGRAM_BOT_TOKEN not set in Secrets
                </span>
              )}
            </div>
            <p className="text-xs text-[#52525b] dark:text-[#9cbcd4] leading-relaxed">
              For security, your Telegram Bot Token is stored only on the server / Cloudflare
              Worker Secrets (
              <code className="font-mono text-[11px] bg-slate-900/[0.06] dark:bg-white/[0.08] px-1.5 py-0.5 rounded">
                TELEGRAM_BOT_TOKEN
              </code>{' '}
              and optional default{' '}
              <code className="font-mono text-[11px] bg-slate-900/[0.06] dark:bg-white/[0.08] px-1.5 py-0.5 rounded">
                TELEGRAM_CHAT_ID
              </code>
              ). Add your bot to your Telegram group so it can post alerts.
            </p>
          </div>

          {/* Event Toggles */}
          <div className="space-y-3">
            <div className="flex items-center justify-between rounded-2xl bg-white/75 dark:bg-[#102d48]/72 shadow-xs px-4 py-3">
              <div>
                <p className="text-sm font-medium text-[#111111] dark:text-[#e6f1fa]">Enable Group Telegram Alerts</p>
                <p className="text-xs text-[#52525b] dark:text-[#9cbcd4]">
                  Master toggle for dispatching automatic alerts on terminal milestones.
                </p>
              </div>
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(e) => setDraft((p) => ({ ...p, enabled: e.target.checked }))}
                className="h-4 w-4 accent-[#10243a] cursor-pointer"
                aria-label="Enable Group Telegram Alerts"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex items-start gap-3 rounded-2xl bg-white/75 dark:bg-[#102d48]/72 shadow-xs p-3.5 cursor-pointer hover:bg-white dark:hover:bg-[#163a5c] transition-colors">
                <input
                  type="checkbox"
                  checked={draft.notifyOnUatCompleted}
                  disabled={!draft.enabled}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, notifyOnUatCompleted: e.target.checked }))
                  }
                  className="mt-0.5 h-4 w-4 accent-[#10243a]"
                />
                <div>
                  <span className="block text-xs font-semibold text-[#111111] dark:text-[#e6f1fa]">
                    UAT Terminal Completed
                  </span>
                  <span className="block text-[11px] text-[#52525b] dark:text-[#9cbcd4] mt-0.5">
                    Alerts when a UAT unit is marked Returned, UAT Passed, or promoted to Live.
                  </span>
                </div>
              </label>

              <label className="flex items-start gap-3 rounded-2xl bg-white/75 dark:bg-[#102d48]/72 shadow-xs p-3.5 cursor-pointer hover:bg-white dark:hover:bg-[#163a5c] transition-colors">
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
                  <span className="block text-xs font-semibold text-[#111111] dark:text-[#e6f1fa]">
                    Add Live Terminal
                  </span>
                  <span className="block text-[11px] text-[#52525b] dark:text-[#9cbcd4] mt-0.5">
                    Alerts whenever a new Live terminal is added or promoted from UAT.
                  </span>
                </div>
              </label>
            </div>
          </div>

          {/* Default Group Chat ID */}
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] mb-1">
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
              className={`w-full rounded-xl px-3.5 py-2 text-sm font-mono focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors ${
                chatIdInvalid
                  ? 'bg-red-50/85 dark:bg-red-500/16 text-red-900 dark:text-red-200 focus:bg-white dark:focus:bg-[#133250]'
                  : 'bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] focus:bg-white dark:focus:bg-[#133250]'
              }`}
            />
            {chatIdInvalid ? (
              <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                Use a numeric group Chat ID (starts with -100... or digits) or @channelusername.
              </p>
            ) : (
              <p className="mt-1 text-[11px] text-[#52525b] dark:text-[#9cbcd4]">
                Tip: Add your bot to the Telegram group and message <code className="font-mono">@RawDataBot</code> or check <code className="font-mono">getUpdates</code> to find the negative group Chat ID.
              </p>
            )}
          </div>

          {/* Group Name Routing */}
          <div className="space-y-2.5">
            <div>
              <span className="block text-xs font-medium text-zinc-700 dark:text-[#bdd5e7]">
                Route Specific Group Names to Different Telegram Chats (Optional)
              </span>
              <span className="block text-[11px] text-[#52525b] dark:text-[#9cbcd4]">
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
                className="rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] px-3 py-2 text-xs focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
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
                className="rounded-xl bg-slate-900/[0.045] dark:bg-white/[0.06] hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.1] px-3 py-2 text-xs font-mono focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
              />
              <button
                type="button"
                onClick={handleAddRoute}
                className="inline-flex items-center justify-center gap-1 px-3.5 py-2 rounded-xl text-xs font-medium bg-zinc-900 dark:bg-[#4893C6] text-white hover:bg-zinc-800 dark:hover:bg-[#5ca8dc] whitespace-nowrap transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Route
              </button>
            </div>
            {routeError && <p className="text-xs text-red-600 dark:text-red-400">{routeError}</p>}

            {Object.keys(draft.groupRoutes).length > 0 && (
              <div className="bg-white/70 dark:bg-[#102d48]/66 shadow-xs rounded-2xl divide-y divide-slate-900/[0.05] dark:divide-white/[0.06] overflow-hidden">
                {Object.entries(draft.groupRoutes).map(([group, chatId]) => (
                  <div
                    key={group}
                    className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="font-medium text-[#111111] dark:text-[#e6f1fa] truncate">{group}</span>
                      <span className="text-zinc-400 dark:text-[#6f96b6]">→</span>
                      <span className="font-mono text-zinc-700 dark:text-[#bdd5e7] truncate">{chatId}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveRoute(group)}
                      className="p-1 rounded-full text-zinc-400 dark:text-[#6f96b6] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/18"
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
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 pb-[calc(0.875rem+env(safe-area-inset-bottom,0px))] bg-white/50 dark:bg-[#102d48]/45 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            disabled={sendingTest || !serverStatus?.configured}
            onClick={handleTest}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-medium text-[#2d5c86] dark:text-[#7bc0ed] bg-[#2d5c86]/10 dark:bg-[#4893C6]/18 hover:bg-[#2d5c86]/15 dark:hover:bg-[#4893C6]/28 disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap transition-colors"
          >
            <Send className="h-3.5 w-3.5" />
            {sendingTest ? 'Sending Test...' : 'Send Test Alert'}
          </button>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] px-4 py-2 rounded-full text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] bg-slate-900/[0.05] dark:bg-white/[0.065] hover:bg-slate-900/[0.09] dark:hover:bg-white/[0.12] transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="min-h-[38px] px-5 py-2 rounded-full text-xs font-medium text-white bg-gradient-to-r from-[#4893C6] to-[#3478a8] hover:brightness-105 shadow-sm"
            >
              Save Settings
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

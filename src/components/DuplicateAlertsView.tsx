import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  History,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { InstallerReportRecord, LiveTerminal, SavedDuplicateAlert } from '../types/pos';
import {
  normalizeInstallType,
  normalizeMerchantStatus,
  summarizeSavedDuplicateAlerts,
} from '../utils/installerHelpers';

interface DuplicateAlertsViewProps {
  alerts: SavedDuplicateAlert[];
  records: InstallerReportRecord[];
  canDelete?: boolean;
  onDeleteRecord: (id: string) => void;
  onRemoveAlert: (alertKey: string) => void;
  onClearResolvedAlerts: () => void;
  onOpenInstallerView: () => void;
}

type ConflictFilter = 'all' | 'mid' | 'serial' | 'mismatch' | 'kept';

function StatusBadge({ value }: { value: string }) {
  const upper = normalizeMerchantStatus(value).toUpperCase();
  const styles =
    upper === 'NEW' || upper === 'LIVE' || upper === 'ACTIVE' || upper === 'INSTALLED'
      ? 'bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
      : upper === 'REPLACE' || upper === 'REPLACEMENT'
        ? 'bg-orange-50 dark:bg-orange-500/20 text-orange-700 dark:text-orange-300'
        : upper === 'HOLD' || upper === 'ON HOLD' || upper === 'INACTIVE' || upper === 'CLOSED'
          ? 'bg-red-50 dark:bg-red-500/20 text-red-700 dark:text-red-300'
          : upper === 'PENDING'
            ? 'bg-amber-50 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300'
            : 'bg-slate-900/[0.06] dark:bg-white/[0.08] text-zinc-700 dark:text-[#bdd5e7]';

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium whitespace-nowrap ${styles}`}
    >
      {upper || '—'}
    </span>
  );
}

function renderHighlightedMid(mid: string) {
  const value = (mid || '').trim();
  if (!value) return '—';
  // Highlight the last 8 characters (or last 8 digits when formatted with separators)
  let digitCount = 0;
  let splitIdx = Math.max(0, value.length - 8);
  const hasDigits = /\d/.test(value);
  if (hasDigits) {
    splitIdx = 0;
    for (let i = value.length - 1; i >= 0; i -= 1) {
      if (/\d/.test(value[i])) {
        digitCount += 1;
        if (digitCount === 8) {
          splitIdx = i;
          break;
        }
      }
    }
  }
  const prefix = value.slice(0, splitIdx);
  const suffix = value.slice(splitIdx);
  return (
    <>
      {prefix && <span className="text-[#00384b]/75 dark:text-[#9cbcd4]/75 font-normal">{prefix}</span>}
      <span className="font-semibold text-[#00384b] dark:text-[#bdd5e7] bg-[#e0f3f8]/75 dark:bg-[#68C1D5]/22 px-0.5 rounded">
        {suffix}
      </span>
    </>
  );
}

export function DuplicateAlertsView({
  alerts,
  records,
  canDelete = true,
  onDeleteRecord,
  onRemoveAlert,
  onClearResolvedAlerts,
  onOpenInstallerView,
}: DuplicateAlertsViewProps) {
  const [filter, setFilter] = useState<ConflictFilter>('all');
  const [search, setSearch] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmRemoveAlertKey, setConfirmRemoveAlertKey] = useState<string | null>(null);
  const [confirmClearResolved, setConfirmClearResolved] = useState(false);
  const [diffLimit, setDiffLimit] = useState(25);

  const report = useMemo(() => summarizeSavedDuplicateAlerts(alerts), [alerts]);

  const liveRowIds = useMemo(() => new Set(records.map((r) => r.id)), [records]);

  const { visibleCardGroups, visibleDiffItems } = useMemo(() => {
    const allGroups = [
      ...report.mismatchGroups,
      ...report.midGroups,
      ...report.serialGroups,
    ];
    const base =
      filter === 'mid'
        ? report.midGroups
        : filter === 'serial'
          ? report.serialGroups
          : filter === 'mismatch'
            ? report.mismatchGroups
            : filter === 'kept'
              ? allGroups.filter((g) => !g.isActive)
              : allGroups;

    const q = search.trim().toLowerCase();
    const filtered = !q
      ? base
      : base.filter(
          (group) =>
            String(group.label || '').toLowerCase().includes(q) ||
            String(group.reason || '').toLowerCase().includes(q) ||
            (group.records ?? []).some(
              (r) =>
                (r.merchantName || '').toLowerCase().includes(q) ||
                (r.mid || '').toLowerCase().includes(q) ||
                (r.tid || '').toLowerCase().includes(q) ||
                (r.serialNumber || '').toLowerCase().includes(q) ||
                (r.installBy || '').toLowerCase().includes(q) ||
                (r.zoneLead || '').toLowerCase().includes(q) ||
                (r.remark || '').toLowerCase().includes(q)
            ) ||
            (group.liveMatches ?? []).some(
              (lt) =>
                (lt.outletName || '').toLowerCase().includes(q) ||
                (lt.mid || '').toLowerCase().includes(q) ||
                (lt.tid || '').toLowerCase().includes(q) ||
                (lt.installerName || '').toLowerCase().includes(q) ||
                (lt.remark || '').toLowerCase().includes(q)
            )
        );

    const cardGroups = filtered.filter(
      (g) => !(g.kind === 'mismatch' && g.mismatchType === 'different')
    );
    const diffItems = filtered
      .filter((g) => g.kind === 'mismatch' && g.mismatchType === 'different')
      .flatMap((alert): Array<
        | { alert: SavedDuplicateAlert; source: 'installer'; row: InstallerReportRecord }
        | { alert: SavedDuplicateAlert; source: 'live'; live: LiveTerminal }
      > => {
        const items: Array<
          | { alert: SavedDuplicateAlert; source: 'installer'; row: InstallerReportRecord }
          | { alert: SavedDuplicateAlert; source: 'live'; live: LiveTerminal }
        > = (alert.records ?? []).map((row) => ({ alert, source: 'installer' as const, row }));
        for (const live of alert.liveMatches ?? []) {
          items.push({ alert, source: 'live' as const, live });
        }
        return items;
      });

    return { visibleCardGroups: cardGroups, visibleDiffItems: diffItems };
  }, [report, filter, search]);

  const conflictCardGroups = visibleCardGroups.filter((g) => g.kind === 'mismatch');
  const duplicateCardGroups = visibleCardGroups.filter((g) => g.kind !== 'mismatch');
  const hasVisibleAlerts =
    conflictCardGroups.length > 0 ||
    visibleDiffItems.length > 0 ||
    duplicateCardGroups.length > 0;
  const shownDiffItems = visibleDiffItems.slice(0, diffLimit);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="glass-surface rounded-[18px] p-4 sm:p-5 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${
              report.totalGroups > 0
                ? 'bg-[#e0f3f8] dark:bg-[#68C1D5]/22 text-[#00384b] dark:text-white'
                : 'bg-[#f2f9fb] dark:bg-[#68C1D5]/22 text-[#00384b] dark:text-[#bdd5e7]'
            }`}
          >
            {report.totalGroups > 0 ? (
              <AlertTriangle className="h-5 w-5" />
            ) : (
              <CheckCircle2 className="h-5 w-5" />
            )}
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-semibold text-[#00384b] dark:text-white tracking-[-0.02em]">
              Duplicate &amp; Mismatch Alerts
            </h1>
            <p className="text-xs text-[#00384b] dark:text-[#9cbcd4] mt-0.5">
              Flags duplicate <strong>MID</strong>, duplicate <strong>Serial Number</strong>, and{' '}
              any record where the <strong>last 8 digits of MID do not match TID</strong> (plus
              conflicts with Live Terminals). Alerts stay kept here until an Admin removes them.
              {!canDelete && ' View-only access for operators — contact an Admin to remove alerts.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canDelete && report.keptCount > 0 && (
            confirmClearResolved ? (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onClearResolvedAlerts();
                    setConfirmClearResolved(false);
                    if (filter === 'kept') setFilter('all');
                  }}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-full text-xs font-semibold bg-[#005D7B] text-white hover:bg-[#004a63] transition-colors whitespace-nowrap"
                >
                  Confirm Clear ({report.keptCount})
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearResolved(false)}
                  className="px-2.5 py-2 rounded-full text-xs font-medium text-[#00384b] dark:text-[#9cbcd4] hover:bg-white/70 dark:hover:bg-white/[0.08]"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClearResolved(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-medium bg-white/80 dark:bg-[#133250]/80 text-[#00384b] dark:text-[#bdd5e7] hover:bg-white dark:hover:bg-[#133250] transition-colors whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5 text-[#00384b] dark:text-[#9cbcd4]" />
                Clear Kept ({report.keptCount})
              </button>
            )
          )}
          <button
            type="button"
            onClick={onOpenInstallerView}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium bg-[#005D7B] hover:bg-[#004a63] text-white transition-colors whitespace-nowrap shrink-0 shadow-[0_6px_16px_rgba(0,93,123,0.28)]"
          >
            Open Installation Log
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* 4-Column Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="glass-surface rounded-[18px] p-4">
          <p className="text-[11px] font-medium text-[#00384b] dark:text-[#9cbcd4]">TID / MID Mismatches</p>
          <p
            className={`mt-1 text-2xl font-semibold tabular-nums tracking-[-0.02em] ${
              report.mismatchCount > 0 ? 'text-[#00384b] dark:text-[#bdd5e7]' : 'text-[#00384b] dark:text-[#bdd5e7]'
            }`}
          >
            {report.mismatchCount.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-[#00384b]/80 dark:text-[#9cbcd4]/85">
            MID (last 8) ≠ TID
          </p>
        </div>

        <div className="glass-surface rounded-[18px] p-4">
          <p className="text-[11px] font-medium text-[#00384b] dark:text-[#9cbcd4]">Duplicate MID Groups</p>
          <p
            className={`mt-1 text-2xl font-semibold tabular-nums tracking-[-0.02em] ${
              report.duplicateMidCount > 0 ? 'text-[#00384b] dark:text-white' : 'text-[#00384b] dark:text-[#bdd5e7]'
            }`}
          >
            {report.duplicateMidCount.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-[#00384b]/80 dark:text-[#9cbcd4]/85">
            Shared MID across 2+ rows
          </p>
        </div>

        <div className="glass-surface rounded-[18px] p-4">
          <p className="text-[11px] font-medium text-[#00384b] dark:text-[#9cbcd4]">Duplicate Serial Numbers</p>
          <p
            className={`mt-1 text-2xl font-semibold tabular-nums tracking-[-0.02em] ${
              report.duplicateSerialCount > 0 ? 'text-[#00384b] dark:text-[#bdd5e7]' : 'text-[#00384b] dark:text-[#bdd5e7]'
            }`}
          >
            {report.duplicateSerialCount.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-[#00384b]/80 dark:text-[#9cbcd4]/85">
            Shared S/N across 2+ rows
          </p>
        </div>

        <div className="glass-surface rounded-[18px] p-4">
          <p className="text-[11px] font-medium text-[#00384b] dark:text-[#9cbcd4]">Affected Records</p>
          <p className="mt-1 text-2xl font-semibold text-[#00384b] dark:text-white tabular-nums tracking-[-0.02em]">
            {report.totalAffectedRows.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-[#00384b]/80 dark:text-[#9cbcd4]/85">
            {report.keptCount > 0
              ? `${report.activeCount} active · ${report.keptCount} kept`
              : 'Total rows flagged in alerts'}
          </p>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="glass-surface rounded-[18px] p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex items-center rounded-full bg-[#f2f9fb] dark:bg-white/[0.07] p-0.5 overflow-x-auto cards-scroller max-w-full">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`min-h-[32px] px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap tabular-nums shrink-0 ${
              filter === 'all'
                ? 'bg-[#005D7B] hover:bg-[#004a63] text-white shadow-[0_4px_12px_rgba(0,93,123,0.28)]'
                : 'text-[#00384b] dark:text-[#9cbcd4] text-[#00384b] dark:hover:text-white'
            }`}
          >
            All ({report.totalGroups})
          </button>
          <button
            type="button"
            onClick={() => setFilter('mismatch')}
            className={`min-h-[32px] px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap tabular-nums shrink-0 ${
              filter === 'mismatch'
                ? 'bg-[#005D7B] text-white shadow-sm'
                : 'text-[#00384b] dark:text-[#bdd5e7] hover:bg-[#e0f3f8]/70 dark:hover:bg-[#68C1D5]/22'
            }`}
          >
            TID / MID Mismatch ({report.mismatchCount})
          </button>
          <button
            type="button"
            onClick={() => setFilter('mid')}
            className={`min-h-[32px] px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap tabular-nums shrink-0 ${
              filter === 'mid'
                ? 'bg-[#005D7B] text-white shadow-sm'
                : 'text-[#00384b] dark:text-white hover:bg-[#e0f3f8]/70 dark:hover:bg-[#68C1D5]/22'
            }`}
          >
            Duplicate MID ({report.duplicateMidCount})
          </button>
          <button
            type="button"
            onClick={() => setFilter('serial')}
            className={`min-h-[32px] px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap tabular-nums shrink-0 ${
              filter === 'serial'
                ? 'bg-[#005D7B] text-white shadow-sm'
                : 'text-[#00384b] dark:text-[#bdd5e7] hover:bg-[#e0f3f8]/70 dark:hover:bg-[#68C1D5]/22'
            }`}
          >
            Duplicate Serial ({report.duplicateSerialCount})
          </button>
          {report.keptCount > 0 && (
            <button
              type="button"
              onClick={() => setFilter('kept')}
              className={`min-h-[32px] px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap tabular-nums shrink-0 inline-flex items-center gap-1 ${
                filter === 'kept'
                  ? 'bg-[#005D7B] text-white shadow-sm'
                  : 'text-[#00384b] dark:text-[#bdd5e7] hover:bg-[#e0f3f8]/70 dark:hover:bg-[#133250]/22'
              }`}
            >
              <History className="h-3 w-3" />
              Kept ({report.keptCount})
            </button>
          )}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="h-4 w-4 text-[#00384b]/70 dark:text-[#bdd5e7]/80 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search MID, TID, Serial No., Merchant..."
            className="w-full min-h-[38px] rounded-full bg-white/85 dark:bg-[#133250]/82 pl-10 pr-8 py-1.5 text-xs text-[#00384b] dark:text-white focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#00A3C7]/35 dark:focus-visible:ring-[#00A3C7]/45"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded-full text-[#00384b]/70 dark:text-[#bdd5e7]/80 text-[#00384b] dark:hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Empty State / Clean Workspace */}
      {!hasVisibleAlerts ? (
        <div className="glass-surface rounded-[18px] py-12 px-5 text-center">
          <CheckCircle2 className="h-9 w-9 text-[#00384b] mx-auto" />
          <h2 className="mt-2.5 text-sm font-semibold text-[#00384b] dark:text-white">
            {report.totalGroups === 0
              ? 'No duplicate or TID/MID mismatch alerts found'
              : 'No alerts match your current filter'}
          </h2>
          <p className="mt-1 text-xs text-[#00384b] dark:text-[#9cbcd4]">
            {report.totalGroups === 0
              ? 'All Installation Log and Live Terminal records have unique MID & Serial Number values, and the last 8 digits of every MID match its TID.'
              : 'Try switching tabs or clearing your search query.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {conflictCardGroups.map((group) => {
            const isMismatch = group.kind === 'mismatch';
            const isMid = group.kind === 'mid';
            const isKept = !group.isActive;
            const headerBg = isKept
              ? 'bg-[#f2f9fb]/75 dark:bg-[#133250]/12 border-b border-[#cde3ea]/70 dark:border-[#163a5c]/20'
              : isMismatch
                ? 'bg-[#e0f3f8]/85 dark:bg-[#68C1D5]/16 border-b border-[#cde3ea]/80 dark:border-[#163a5c]/20'
                : 'bg-[#e0f3f8]/80 dark:bg-[#68C1D5]/14 border-b border-[#cde3ea]/80 dark:border-[#68C1D5]/20';
            const badgeBg = isMismatch
              ? 'bg-[#005D7B] text-white'
              : isMid
                ? 'bg-[#005D7B] text-white'
                : 'bg-[#005D7B] text-white';
            const badgeLabel = isMismatch
              ? 'TID / MID Mismatch'
              : isMid
                ? 'Duplicate MID'
                : 'Duplicate Serial Number';
            const totalItems =
              group.records.length + (group.liveMatches?.length ?? 0);
            const isConfirmingAlert = confirmRemoveAlertKey === group.key;

            return (
              <div
                key={group.key}
                className="glass-surface rounded-[18px] overflow-hidden"
              >
                <div
                  className={`px-4 py-3 ${headerBg} flex flex-wrap items-center justify-between gap-2`}
                >
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap ${badgeBg}`}
                    >
                      <AlertTriangle className="h-3 w-3" />
                      {badgeLabel}
                    </span>
                    {isKept && (
                      <span
                        title={`Source issue was fixed or removed from Installation Log. Detected ${(group.firstDetectedAt || '').slice(0, 10) || 'unknown date'} — kept until an Admin removes this alert.`}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold whitespace-nowrap bg-[#005D7B]/15 dark:bg-[#68C1D5]/20 text-[#00384b] dark:text-[#bdd5e7]"
                      >
                        <History className="h-3 w-3" />
                        Kept
                      </span>
                    )}
                    <span className="text-sm font-semibold font-mono text-[#00384b] dark:text-white break-words">
                      {group.label}
                    </span>
                    {group.reason && (
                      <span className="text-xs text-[#00384b]/80 dark:text-[#bdd5e7]/80">
                        &middot; {group.reason}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span
                      className={`text-xs font-medium tabular-nums whitespace-nowrap ${
                        isKept
                          ? 'text-[#00384b] dark:text-[#bdd5e7]'
                          : isMismatch
                            ? 'text-[#00384b] dark:text-[#bdd5e7]'
                            : 'text-[#00384b] dark:text-white'
                      }`}
                    >
                      {isMismatch && group.liveMatches?.length
                        ? `${group.records.length} install vs ${group.liveMatches.length} live`
                        : `${totalItems} matching records`}
                    </span>
                    {canDelete && (
                      isConfirmingAlert ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              onRemoveAlert(group.key);
                              setConfirmRemoveAlertKey(null);
                            }}
                            className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#005D7B] text-white hover:bg-[#004a63] transition-colors"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRemoveAlertKey(null)}
                            className="px-2 py-1 rounded-full text-[11px] font-medium text-[#00384b] dark:text-[#9cbcd4] hover:bg-white/70 dark:hover:bg-white/[0.09]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveAlertKey(group.key)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium bg-white/80 dark:bg-[#133250]/80 text-[#00384b] dark:text-[#bdd5e7] hover:bg-[#e0f3f8] hover:text-[#00384b] dark:hover:bg-[#68C1D5]/20 dark:hover:text-[#f2f9fb] transition-colors whitespace-nowrap"
                          title="Remove this alert from Duplicate Alerts (keeps Installation Log rows intact)"
                        >
                          <X className="h-3 w-3" />
                          Remove Alert
                        </button>
                      )
                    )}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#e0f3f8] dark:bg-[#004a63] border-b-2 border-[#00A3C7] dark:border-b dark:border-white/[0.1] text-[11px] font-semibold text-[#00384b] dark:text-white">
                        <th className="py-2 px-3 whitespace-nowrap">Source</th>
                        <th className="py-2 px-3 whitespace-nowrap">Merchant Outlet</th>
                        <th className="py-2 px-3 whitespace-nowrap">MID</th>
                        <th className="py-2 px-3 whitespace-nowrap">TID</th>
                        <th className="py-2 px-3 whitespace-nowrap">Serial Number</th>
                        <th className="py-2 px-3 whitespace-nowrap">Status</th>
                        <th className="py-2 px-3 whitespace-nowrap">Install Date</th>
                        <th className="py-2 px-3 whitespace-nowrap">Install by</th>
                        <th className="py-2 px-3 whitespace-nowrap">Zone Lead</th>
                        <th className="py-2 px-3 whitespace-nowrap">Branch</th>
                        <th className="py-2 px-3 whitespace-nowrap min-w-[140px]">Remark</th>
                        {canDelete && (
                          <th className="py-2 px-3 text-right whitespace-nowrap">Action</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-900/[0.05] dark:divide-white/[0.06]">
                      {group.records.map((row) => {
                        const installType = normalizeInstallType(row.installType);
                        const deleteKey = `conflict:${group.key}:${row.id}`;
                        const isConfirming = confirmDeleteId === deleteKey;
                        return (
                          <tr
                            key={`${group.key}-${row.id}`}
                            className="hover:bg-white/60 dark:hover:bg-white/[0.08] transition-colors"
                          >
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#e0f3f8] dark:bg-[#68C1D5]/35 text-[#00384b] dark:text-white text-[10px] font-semibold">
                                Install #{row.no}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <div className="font-semibold text-[#00384b] dark:text-white">
                                {row.merchantName || '—'}
                              </div>
                              {installType && (
                                <div
                                  className={`mt-0.5 text-[10px] font-semibold leading-none ${
                                    installType === 'Replace'
                                      ? 'text-orange-700 dark:text-orange-300'
                                      : 'text-emerald-700 dark:text-emerald-300'
                                  }`}
                                >
                                  {installType}
                                </div>
                              )}
                            </td>
                            <td
                              className={`py-2.5 px-3 font-mono whitespace-nowrap ${
                                group.kind === 'mid'
                                  ? 'font-semibold text-[#00384b] dark:text-white'
                                  : isMismatch
                                    ? 'font-semibold text-[#00384b] dark:text-[#bdd5e7]'
                                    : 'text-zinc-700 dark:text-[#bdd5e7]'
                              }`}
                            >
                              {row.mid || '—'}
                            </td>
                            <td
                              className={`py-2.5 px-3 font-mono whitespace-nowrap ${
                                isMismatch
                                  ? 'font-semibold text-[#00384b] dark:text-[#bdd5e7]'
                                  : 'text-zinc-800 dark:text-[#bdd5e7]'
                              }`}
                            >
                              {row.tid || '—'}
                            </td>
                            <td
                              className={`py-2.5 px-3 font-mono whitespace-nowrap ${
                                group.kind === 'serial'
                                  ? 'font-semibold text-[#00384b] dark:text-[#bdd5e7]'
                                  : 'text-zinc-700 dark:text-[#bdd5e7]'
                              }`}
                            >
                              {row.serialNumber || '—'}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <StatusBadge value={row.merchantStatus} />
                            </td>
                            <td className="py-2.5 px-3 text-zinc-700 dark:text-[#bdd5e7] tabular-nums whitespace-nowrap">
                              {row.installDate || '—'}
                            </td>
                            <td className="py-2.5 px-3 text-zinc-800 dark:text-[#bdd5e7] whitespace-nowrap">
                              {row.installBy || '—'}
                            </td>
                            <td className="py-2.5 px-3 text-[#00384b] dark:text-white font-medium whitespace-nowrap">
                              {row.zoneLead || '—'}
                            </td>
                            <td className="py-2.5 px-3 text-zinc-600 dark:text-[#9cbcd4] whitespace-nowrap">
                              {[row.branchCode, row.branchName].filter(Boolean).join(' ') || '—'}
                            </td>
                            <td
                              className="py-2.5 px-3 text-zinc-600 dark:text-[#9cbcd4] min-w-[140px] max-w-[220px] truncate"
                              title={row.remark}
                            >
                              {row.remark || '—'}
                            </td>
                            {canDelete && (
                              <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                {!liveRowIds.has(row.id) ? (
                                  <span className="text-[11px] text-[#00384b]/80 dark:text-[#9cbcd4]/80">
                                    Removed from Log
                                  </span>
                                ) : isConfirming ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onDeleteRecord(row.id);
                                        setConfirmDeleteId(null);
                                      }}
                                      className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#005D7B] text-white hover:bg-[#004a63] transition-colors"
                                    >
                                      Confirm Delete Row
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(null)}
                                      className="px-2 py-1 rounded-full text-[11px] font-medium text-zinc-600 dark:text-[#9cbcd4] hover:bg-zinc-100 dark:hover:bg-white/[0.09]"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setConfirmRemoveAlertKey(null);
                                      setConfirmDeleteId(deleteKey);
                                    }}
                                    title="Delete this row from Installation Log (alert stays kept until removed)"
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium text-[#00384b] dark:text-white bg-[#e0f3f8] dark:bg-[#68C1D5]/16 hover:bg-[#e0f3f8] dark:hover:bg-[#68C1D5]/26 transition-colors"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                    Delete Row
                                  </button>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })}

                      {(group.liveMatches ?? []).map((lt) => (
                        <tr
                          key={`${group.key}-live-${lt.id}`}
                          className="bg-[#f2f9fb]/45 dark:bg-[#133250]/[0.08] hover:bg-[#f2f9fb]/75 dark:hover:bg-[#133250]/[0.14] transition-colors"
                        >
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#00A3C7]/15 dark:bg-[#68C1D5]/20 text-[#00384b] dark:text-white text-[10px] font-semibold">
                              Live Terminal
                            </span>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="font-semibold text-[#00384b] dark:text-white">
                              {lt.outletName || '—'}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 font-mono font-semibold text-[#00384b] dark:text-white whitespace-nowrap">
                            {lt.mid || '—'}
                          </td>
                          <td className="py-2.5 px-3 font-mono font-semibold text-[#00384b] dark:text-white whitespace-nowrap">
                            {lt.tid || '—'}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-zinc-600 dark:text-[#9cbcd4] whitespace-nowrap">
                            —
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#f2f9fb]/90 dark:bg-[#68C1D5]/18 text-[#00384b] dark:text-[#bdd5e7] text-[11px] font-medium whitespace-nowrap">
                              {(lt.status || 'LIVE').toUpperCase()}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-zinc-700 dark:text-[#bdd5e7] tabular-nums whitespace-nowrap">
                            {lt.integratedDate || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-zinc-800 dark:text-[#bdd5e7] whitespace-nowrap">
                            {lt.installerName || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-zinc-600 dark:text-[#9cbcd4] whitespace-nowrap">—</td>
                          <td className="py-2.5 px-3 text-zinc-600 dark:text-[#9cbcd4] whitespace-nowrap">
                            {[lt.branchCode, lt.branchName].filter(Boolean).join(' ') || '—'}
                          </td>
                          <td
                            className="py-2.5 px-3 text-zinc-600 dark:text-[#9cbcd4] min-w-[140px] max-w-[220px] truncate"
                            title={lt.remark}
                          >
                            {lt.remark || '—'}
                          </td>
                          {canDelete && (
                            <td className="py-2.5 px-3 text-right whitespace-nowrap text-[11px] text-[#00384b] dark:text-[#9cbcd4]">
                              Reference
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}

          {visibleDiffItems.length > 0 && (
            <div className="glass-surface rounded-[18px] overflow-hidden">
              <div className="px-4 py-3 bg-[#e0f3f8]/85 dark:bg-[#68C1D5]/16 border-b border-[#cde3ea]/80 dark:border-[#163a5c]/20 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap bg-[#005D7B] text-white">
                    <AlertTriangle className="h-3 w-3" />
                    MID (last 8) ≠ TID
                  </span>
                  <span className="text-sm font-semibold text-[#00384b] dark:text-white">
                    Last 8 digits of MID do not match TID
                  </span>
                  <span className="text-xs text-[#00384b]/80 dark:text-[#bdd5e7]/80">
                    &middot; Highlighted digits show the last 8 compared to TID
                  </span>
                </div>
                <span className="text-xs font-medium tabular-nums whitespace-nowrap text-[#00384b] dark:text-[#bdd5e7]">
                  {visibleDiffItems.length.toLocaleString()} record
                  {visibleDiffItems.length === 1 ? '' : 's'}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#e0f3f8] dark:bg-[#004a63] border-b-2 border-[#00A3C7] dark:border-b dark:border-white/[0.1] text-[11px] font-semibold text-[#00384b] dark:text-white">
                      <th className="py-2 px-3 whitespace-nowrap">Source</th>
                      <th className="py-2 px-3 whitespace-nowrap">Merchant Outlet</th>
                      <th className="py-2 px-3 whitespace-nowrap">MID</th>
                      <th className="py-2 px-2 text-center whitespace-nowrap">Match</th>
                      <th className="py-2 px-3 whitespace-nowrap">TID</th>
                      <th className="py-2 px-3 whitespace-nowrap">Serial Number</th>
                      <th className="py-2 px-3 whitespace-nowrap">Status</th>
                      <th className="py-2 px-3 whitespace-nowrap">Install Date</th>
                      <th className="py-2 px-3 whitespace-nowrap">Install by</th>
                      <th className="py-2 px-3 whitespace-nowrap">Branch</th>
                      <th className="py-2 px-3 whitespace-nowrap min-w-[140px]">Remark</th>
                      {canDelete && (
                        <th className="py-2 px-3 text-right whitespace-nowrap">Action</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-900/[0.05] dark:divide-white/[0.06]">
                    {shownDiffItems.map((item) => {
                      const { alert } = item;
                      const isLive = item.source === 'live';
                      const rowId = isLive ? item.live.id : item.row.id;
                      const merchantName = isLive ? item.live.outletName : item.row.merchantName;
                      const installType = isLive ? '' : normalizeInstallType(item.row.installType);
                      const mid = isLive ? item.live.mid : item.row.mid;
                      const tid = isLive ? item.live.tid : item.row.tid;
                      const serialNumber = isLive ? '' : item.row.serialNumber;
                      const status = isLive ? item.live.status || 'LIVE' : item.row.merchantStatus;
                      const installDate = isLive ? item.live.integratedDate : item.row.installDate;
                      const installBy = isLive ? item.live.installerName : item.row.installBy;
                      const branch = isLive
                        ? [item.live.branchCode, item.live.branchName].filter(Boolean).join(' ')
                        : [item.row.branchCode, item.row.branchName].filter(Boolean).join(' ');
                      const remark = isLive ? item.live.remark : item.row.remark;
                      const isConfirmingRow =
                        !isLive && confirmDeleteId === `diff-row:${alert.key}:${rowId}`;
                      const isConfirmingAlert = confirmRemoveAlertKey === alert.key;
                      const isRowLive = !isLive && liveRowIds.has(rowId);
                      return (
                        <tr
                          key={`diff-${alert.key}-${item.source}-${rowId}`}
                          className={
                            isLive
                              ? 'bg-[#f2f9fb]/40 dark:bg-[#133250]/[0.06] hover:bg-[#f2f9fb]/70 dark:hover:bg-[#133250]/[0.12] transition-colors'
                              : 'hover:bg-white/60 dark:hover:bg-white/[0.08] transition-colors'
                          }
                        >
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {isLive ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#00A3C7]/15 dark:bg-[#68C1D5]/20 text-[#00384b] dark:text-white text-[10px] font-semibold">
                                  Live #{item.live.no}
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#e0f3f8] dark:bg-[#68C1D5]/35 text-[#00384b] dark:text-white text-[10px] font-semibold">
                                  Install #{item.row.no}
                                </span>
                              )}
                              {!alert.isActive && (
                                <span
                                  title={`Source issue was fixed or removed. Detected ${(alert.firstDetectedAt || '').slice(0, 10) || 'unknown date'} — kept until an Admin removes this alert.`}
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#005D7B]/15 dark:bg-[#68C1D5]/20 text-[#00384b] dark:text-[#bdd5e7] text-[10px] font-semibold"
                                >
                                  <History className="h-2.5 w-2.5" />
                                  Kept
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="font-semibold text-[#00384b] dark:text-white">
                              {merchantName || '—'}
                            </div>
                            {installType && (
                              <div
                                className={`mt-0.5 text-[10px] font-semibold leading-none ${
                                  installType === 'Replace'
                                    ? 'text-orange-700 dark:text-orange-300'
                                    : 'text-emerald-700 dark:text-emerald-300'
                                }`}
                              >
                                {installType}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                            {renderHighlightedMid(mid)}
                          </td>
                          <td className="py-2.5 px-2 text-center whitespace-nowrap">
                            <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-[#e0f3f8] dark:bg-[#68C1D5]/22 text-[#00384b] dark:text-[#bdd5e7] text-[10px] font-bold">
                              ≠
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-mono font-semibold text-[#00384b] dark:text-[#bdd5e7] whitespace-nowrap">
                            {tid || '—'}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-zinc-700 dark:text-[#bdd5e7] whitespace-nowrap">
                            {serialNumber || '—'}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            {isLive ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#f2f9fb]/90 dark:bg-[#68C1D5]/18 text-[#00384b] dark:text-[#bdd5e7] text-[11px] font-medium whitespace-nowrap">
                                {status.toUpperCase()}
                              </span>
                            ) : (
                              <StatusBadge value={status} />
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-zinc-700 dark:text-[#bdd5e7] tabular-nums whitespace-nowrap">
                            {installDate || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-zinc-800 dark:text-[#bdd5e7] whitespace-nowrap">
                            {installBy || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-zinc-600 dark:text-[#9cbcd4] whitespace-nowrap">
                            {branch || '—'}
                          </td>
                          <td
                            className="py-2.5 px-3 text-zinc-600 dark:text-[#9cbcd4] min-w-[140px] max-w-[220px] truncate"
                            title={remark}
                          >
                            {remark || '—'}
                          </td>
                          {canDelete && (
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              {isConfirmingAlert ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onRemoveAlert(alert.key);
                                      setConfirmRemoveAlertKey(null);
                                    }}
                                    className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#005D7B] text-white hover:bg-[#004a63] transition-colors"
                                  >
                                    Remove Alert
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmRemoveAlertKey(null)}
                                    className="px-2 py-1 rounded-full text-[11px] font-medium text-zinc-600 dark:text-[#9cbcd4] hover:bg-zinc-100 dark:hover:bg-white/[0.09]"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : isConfirmingRow ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onDeleteRecord(rowId);
                                      setConfirmDeleteId(null);
                                    }}
                                    className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#005D7B] text-white hover:bg-[#004a63] transition-colors"
                                  >
                                    Delete Row
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="px-2 py-1 rounded-full text-[11px] font-medium text-zinc-600 dark:text-[#9cbcd4] hover:bg-zinc-100 dark:hover:bg-white/[0.09]"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setConfirmDeleteId(null);
                                      setConfirmRemoveAlertKey(alert.key);
                                    }}
                                    title="Remove this alert from Duplicate Alerts"
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium bg-white/85 dark:bg-[#133250]/85 text-[#00384b] dark:text-[#bdd5e7] hover:bg-[#e0f3f8] hover:text-[#00384b] dark:hover:bg-[#68C1D5]/20 dark:hover:text-[#f2f9fb] transition-colors"
                                  >
                                    <X className="h-3 w-3" />
                                    Remove Alert
                                  </button>
                                  {isRowLive && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setConfirmRemoveAlertKey(null);
                                        setConfirmDeleteId(`diff-row:${alert.key}:${rowId}`);
                                      }}
                                      title="Delete this row from Installation Log (alert stays kept until removed)"
                                      aria-label="Delete row from Installation Log"
                                      className="inline-flex items-center justify-center h-6 w-6 rounded-full text-[#00384b] dark:text-white bg-[#e0f3f8] dark:bg-[#68C1D5]/16 hover:bg-[#e0f3f8] dark:hover:bg-[#68C1D5]/26 transition-colors"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </button>
                                  )}
                                </div>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {visibleDiffItems.length > 25 && (
                <div className="px-4 py-2.5 bg-white/35 dark:bg-white/[0.035] border-t border-slate-900/[0.06] dark:border-white/[0.07] flex flex-wrap items-center justify-between gap-2 text-xs text-[#00384b] dark:text-[#9cbcd4]">
                  <span className="tabular-nums">
                    Showing {shownDiffItems.length.toLocaleString()} of{' '}
                    {visibleDiffItems.length.toLocaleString()} records
                  </span>
                  <div className="inline-flex items-center gap-2">
                    {diffLimit < visibleDiffItems.length && (
                      <>
                        <button
                          type="button"
                          onClick={() => setDiffLimit((n) => n + 50)}
                          className="px-3 py-1 rounded-full text-[11px] font-medium bg-white/80 dark:bg-[#133250]/78 text-[#00384b] dark:text-white hover:bg-white dark:hover:bg-[#133250] transition-colors"
                        >
                          Show 50 more
                        </button>
                        <button
                          type="button"
                          onClick={() => setDiffLimit(visibleDiffItems.length)}
                          className="px-3 py-1 rounded-full text-[11px] font-medium bg-[#005D7B] hover:bg-[#004a63] text-white transition-colors"
                        >
                          Show all
                        </button>
                      </>
                    )}
                    {diffLimit > 25 && (
                      <button
                        type="button"
                        onClick={() => setDiffLimit(25)}
                        className="px-3 py-1 rounded-full text-[11px] font-medium text-[#00384b] dark:text-[#9cbcd4] text-[#00384b] dark:hover:text-white transition-colors"
                      >
                        Collapse
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {duplicateCardGroups.map((group) => {
            const isMid = group.kind === 'mid';
            const isKept = !group.isActive;
            const badgeBg = isMid
              ? 'bg-[#005D7B] text-white'
              : 'bg-[#005D7B] text-white';
            const badgeLabel = isMid ? 'Duplicate MID' : 'Duplicate Serial Number';
            const isConfirmingAlert = confirmRemoveAlertKey === group.key;

            return (
              <div
                key={group.key}
                className="glass-surface rounded-[18px] overflow-hidden"
              >
                <div
                  className={`px-4 py-3 flex flex-wrap items-center justify-between gap-2 ${
                    isKept
                      ? 'bg-[#f2f9fb]/75 dark:bg-[#133250]/12 border-b border-[#cde3ea]/70 dark:border-[#163a5c]/20'
                      : 'bg-[#e0f3f8]/80 dark:bg-[#68C1D5]/14 border-b border-[#cde3ea]/80 dark:border-[#68C1D5]/20'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap ${badgeBg}`}
                    >
                      <AlertTriangle className="h-3 w-3" />
                      {badgeLabel}
                    </span>
                    {isKept && (
                      <span
                        title={`Source issue was fixed or removed from Installation Log. Detected ${(group.firstDetectedAt || '').slice(0, 10) || 'unknown date'} — kept until an Admin removes this alert.`}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold whitespace-nowrap bg-[#005D7B]/15 dark:bg-[#68C1D5]/20 text-[#00384b] dark:text-[#bdd5e7]"
                      >
                        <History className="h-3 w-3" />
                        Kept
                      </span>
                    )}
                    <span className="text-sm font-semibold font-mono text-[#00384b] dark:text-white break-words">
                      {group.label}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span
                      className={`text-xs font-medium tabular-nums whitespace-nowrap ${
                        isKept
                          ? 'text-[#00384b] dark:text-[#bdd5e7]'
                          : 'text-[#00384b] dark:text-white'
                      }`}
                    >
                      {group.records.length} matching records
                    </span>
                    {canDelete && (
                      isConfirmingAlert ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              onRemoveAlert(group.key);
                              setConfirmRemoveAlertKey(null);
                            }}
                            className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#005D7B] text-white hover:bg-[#004a63] transition-colors"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRemoveAlertKey(null)}
                            className="px-2 py-1 rounded-full text-[11px] font-medium text-[#00384b] dark:text-[#9cbcd4] hover:bg-white/70 dark:hover:bg-white/[0.09]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveAlertKey(group.key)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium bg-white/80 dark:bg-[#133250]/80 text-[#00384b] dark:text-[#bdd5e7] hover:bg-[#e0f3f8] hover:text-[#00384b] dark:hover:bg-[#68C1D5]/20 dark:hover:text-[#f2f9fb] transition-colors whitespace-nowrap"
                          title="Remove this alert from Duplicate Alerts (keeps Installation Log rows intact)"
                        >
                          <X className="h-3 w-3" />
                          Remove Alert
                        </button>
                      )
                    )}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#e0f3f8] dark:bg-[#004a63] border-b-2 border-[#00A3C7] dark:border-b dark:border-white/[0.1] text-[11px] font-semibold text-[#00384b] dark:text-white">
                        <th className="py-2 px-3 whitespace-nowrap">Source</th>
                        <th className="py-2 px-3 whitespace-nowrap">Merchant Outlet</th>
                        <th className="py-2 px-3 whitespace-nowrap">MID</th>
                        <th className="py-2 px-3 whitespace-nowrap">TID</th>
                        <th className="py-2 px-3 whitespace-nowrap">Serial Number</th>
                        <th className="py-2 px-3 whitespace-nowrap">Status</th>
                        <th className="py-2 px-3 whitespace-nowrap">Install Date</th>
                        <th className="py-2 px-3 whitespace-nowrap">Install by</th>
                        <th className="py-2 px-3 whitespace-nowrap">Zone Lead</th>
                        <th className="py-2 px-3 whitespace-nowrap">Branch</th>
                        <th className="py-2 px-3 whitespace-nowrap min-w-[140px]">Remark</th>
                        {canDelete && (
                          <th className="py-2 px-3 text-right whitespace-nowrap">Action</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-900/[0.05] dark:divide-white/[0.06]">
                      {group.records.map((row) => {
                        const installType = normalizeInstallType(row.installType);
                        const deleteKey = `dup:${group.key}:${row.id}`;
                        const isConfirming = confirmDeleteId === deleteKey;
                        return (
                          <tr
                            key={`${group.key}-${row.id}`}
                            className="hover:bg-white/60 dark:hover:bg-white/[0.08] transition-colors"
                          >
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#e0f3f8] dark:bg-[#68C1D5]/35 text-[#00384b] dark:text-white text-[10px] font-semibold">
                                Install #{row.no}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <div className="font-semibold text-[#00384b] dark:text-white">
                                {row.merchantName || '—'}
                              </div>
                              {installType && (
                                <div
                                  className={`mt-0.5 text-[10px] font-semibold leading-none ${
                                    installType === 'Replace'
                                      ? 'text-orange-700 dark:text-orange-300'
                                      : 'text-emerald-700 dark:text-emerald-300'
                                  }`}
                                >
                                  {installType}
                                </div>
                              )}
                            </td>
                            <td
                              className={`py-2.5 px-3 font-mono whitespace-nowrap ${
                                isMid ? 'font-semibold text-[#00384b] dark:text-white' : 'text-zinc-700 dark:text-[#bdd5e7]'
                              }`}
                            >
                              {row.mid || '—'}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-zinc-800 dark:text-[#bdd5e7] whitespace-nowrap">
                              {row.tid || '—'}
                            </td>
                            <td
                              className={`py-2.5 px-3 font-mono whitespace-nowrap ${
                                !isMid ? 'font-semibold text-[#00384b] dark:text-[#bdd5e7]' : 'text-zinc-700 dark:text-[#bdd5e7]'
                              }`}
                            >
                              {row.serialNumber || '—'}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <StatusBadge value={row.merchantStatus} />
                            </td>
                            <td className="py-2.5 px-3 text-zinc-700 dark:text-[#bdd5e7] tabular-nums whitespace-nowrap">
                              {row.installDate || '—'}
                            </td>
                            <td className="py-2.5 px-3 text-zinc-800 dark:text-[#bdd5e7] whitespace-nowrap">
                              {row.installBy || '—'}
                            </td>
                            <td className="py-2.5 px-3 text-[#00384b] dark:text-white font-medium whitespace-nowrap">
                              {row.zoneLead || '—'}
                            </td>
                            <td className="py-2.5 px-3 text-zinc-600 dark:text-[#9cbcd4] whitespace-nowrap">
                              {[row.branchCode, row.branchName].filter(Boolean).join(' ') || '—'}
                            </td>
                            <td
                              className="py-2.5 px-3 text-zinc-600 dark:text-[#9cbcd4] min-w-[140px] max-w-[220px] truncate"
                              title={row.remark}
                            >
                              {row.remark || '—'}
                            </td>
                            {canDelete && (
                              <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                {!liveRowIds.has(row.id) ? (
                                  <span className="text-[11px] text-[#00384b]/80 dark:text-[#9cbcd4]/80">
                                    Removed from Log
                                  </span>
                                ) : isConfirming ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onDeleteRecord(row.id);
                                        setConfirmDeleteId(null);
                                      }}
                                      className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#005D7B] text-white hover:bg-[#004a63] transition-colors"
                                    >
                                      Confirm Delete Row
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(null)}
                                      className="px-2 py-1 rounded-full text-[11px] font-medium text-zinc-600 dark:text-[#9cbcd4] hover:bg-zinc-100 dark:hover:bg-white/[0.09]"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setConfirmRemoveAlertKey(null);
                                      setConfirmDeleteId(deleteKey);
                                    }}
                                    title="Delete this row from Installation Log (alert stays kept until removed)"
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium text-[#00384b] dark:text-white bg-[#e0f3f8] dark:bg-[#68C1D5]/16 hover:bg-[#e0f3f8] dark:hover:bg-[#68C1D5]/26 transition-colors"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                    Delete Row
                                  </button>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

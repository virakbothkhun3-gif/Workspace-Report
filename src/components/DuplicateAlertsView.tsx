import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { InstallerReportRecord, LiveTerminal } from '../types/pos';
import {
  analyzeMidAndSerialDuplicates,
  normalizeInstallType,
  normalizeMerchantStatus,
} from '../utils/installerHelpers';

interface DuplicateAlertsViewProps {
  records: InstallerReportRecord[];
  liveTerminals: LiveTerminal[];
  canDelete?: boolean;
  onDeleteRecord: (id: string) => void;
  onOpenInstallerView: () => void;
}

type ConflictFilter = 'all' | 'mid' | 'serial' | 'mismatch';

function StatusBadge({ value }: { value: string }) {
  const upper = normalizeMerchantStatus(value).toUpperCase();
  const styles =
    upper === 'NEW'
      ? 'bg-emerald-50/90 text-emerald-700'
      : upper === 'REPLACE'
        ? 'bg-blue-50/90 text-blue-700'
        : upper === 'HOLD'
          ? 'bg-red-50/90 text-red-700'
          : 'bg-slate-900/[0.06] text-zinc-700';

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
      {prefix && <span className="text-[#436a89]/75 font-normal">{prefix}</span>}
      <span className="font-semibold text-amber-700 bg-amber-100/75 px-0.5 rounded">
        {suffix}
      </span>
    </>
  );
}

export function DuplicateAlertsView({
  records,
  liveTerminals,
  canDelete = true,
  onDeleteRecord,
  onOpenInstallerView,
}: DuplicateAlertsViewProps) {
  const [filter, setFilter] = useState<ConflictFilter>('all');
  const [search, setSearch] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [diffLimit, setDiffLimit] = useState(25);

  const report = useMemo(
    () => analyzeMidAndSerialDuplicates(records, liveTerminals),
    [records, liveTerminals]
  );

  const { visibleCardGroups, visibleDiffRows } = useMemo(() => {
    const base =
      filter === 'mid'
        ? report.midGroups
        : filter === 'serial'
          ? report.serialGroups
          : filter === 'mismatch'
            ? report.mismatchGroups
            : [...report.mismatchGroups, ...report.midGroups, ...report.serialGroups];

    const q = search.trim().toLowerCase();
    const filtered = !q
      ? base
      : base.filter(
          (group) =>
            group.label.toLowerCase().includes(q) ||
            (group.reason ?? '').toLowerCase().includes(q) ||
            group.records.some(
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
    const diffRows = filtered
      .filter((g) => g.kind === 'mismatch' && g.mismatchType === 'different')
      .flatMap((g) => g.records);

    return { visibleCardGroups: cardGroups, visibleDiffRows: diffRows };
  }, [report, filter, search]);

  const conflictCardGroups = visibleCardGroups.filter((g) => g.kind === 'mismatch');
  const duplicateCardGroups = visibleCardGroups.filter((g) => g.kind !== 'mismatch');
  const hasVisibleAlerts =
    conflictCardGroups.length > 0 ||
    visibleDiffRows.length > 0 ||
    duplicateCardGroups.length > 0;
  const shownDiffRows = visibleDiffRows.slice(0, diffLimit);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="glass-surface rounded-[18px] p-4 sm:p-5 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${
              report.totalGroups > 0
                ? 'bg-red-100 text-red-600'
                : 'bg-emerald-100 text-emerald-700'
            }`}
          >
            {report.totalGroups > 0 ? (
              <AlertTriangle className="h-5 w-5" />
            ) : (
              <CheckCircle2 className="h-5 w-5" />
            )}
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-semibold text-[#12334f] tracking-[-0.02em]">
              Duplicate &amp; Mismatch Alerts
            </h1>
            <p className="text-xs text-[#436a89] mt-0.5">
              Flags duplicate <strong>MID</strong>, duplicate <strong>Serial Number</strong>, and{' '}
              any record where the <strong>last 8 digits of MID do not match TID</strong> (plus
              conflicts with Live Terminals).
              {!canDelete && ' View-only access for operators — contact an Admin to remove rows.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenInstallerView}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium bg-gradient-to-r from-[#4893C6] to-[#3478a8] text-white hover:brightness-105 transition-all whitespace-nowrap shrink-0 shadow-[0_6px_16px_rgba(72,147,198,0.28)]"
        >
          Open Installation Log
          <ArrowUpRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* 4-Column Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="glass-surface rounded-[18px] p-4">
          <p className="text-[11px] font-medium text-[#436a89]">TID / MID Mismatches</p>
          <p
            className={`mt-1 text-2xl font-semibold tabular-nums tracking-[-0.02em] ${
              report.mismatchCount > 0 ? 'text-amber-600' : 'text-emerald-700'
            }`}
          >
            {report.mismatchCount.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-[#436a89]/80">
            MID (last 8) ≠ TID
          </p>
        </div>

        <div className="glass-surface rounded-[18px] p-4">
          <p className="text-[11px] font-medium text-[#436a89]">Duplicate MID Groups</p>
          <p
            className={`mt-1 text-2xl font-semibold tabular-nums tracking-[-0.02em] ${
              report.duplicateMidCount > 0 ? 'text-red-600' : 'text-emerald-700'
            }`}
          >
            {report.duplicateMidCount.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-[#436a89]/80">
            Shared MID across 2+ rows
          </p>
        </div>

        <div className="glass-surface rounded-[18px] p-4">
          <p className="text-[11px] font-medium text-[#436a89]">Duplicate Serial Numbers</p>
          <p
            className={`mt-1 text-2xl font-semibold tabular-nums tracking-[-0.02em] ${
              report.duplicateSerialCount > 0 ? 'text-orange-600' : 'text-emerald-700'
            }`}
          >
            {report.duplicateSerialCount.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-[#436a89]/80">
            Shared S/N across 2+ rows
          </p>
        </div>

        <div className="glass-surface rounded-[18px] p-4">
          <p className="text-[11px] font-medium text-[#436a89]">Affected Records</p>
          <p className="mt-1 text-2xl font-semibold text-[#12334f] tabular-nums tracking-[-0.02em]">
            {report.totalAffectedRows.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-[#436a89]/80">
            Total rows flagged in alerts
          </p>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="glass-surface rounded-[18px] p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex items-center rounded-full bg-[#B7D7EA]/45 p-0.5 overflow-x-auto cards-scroller max-w-full">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`min-h-[32px] px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap tabular-nums shrink-0 ${
              filter === 'all'
                ? 'bg-gradient-to-r from-[#4893C6] to-[#3478a8] text-white shadow-[0_4px_12px_rgba(72,147,198,0.28)]'
                : 'text-[#436a89] hover:text-[#12334f]'
            }`}
          >
            All ({report.totalGroups})
          </button>
          <button
            type="button"
            onClick={() => setFilter('mismatch')}
            className={`min-h-[32px] px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap tabular-nums shrink-0 ${
              filter === 'mismatch'
                ? 'bg-amber-500 text-white shadow-sm'
                : 'text-amber-800 hover:bg-amber-100/70'
            }`}
          >
            TID / MID Mismatch ({report.mismatchCount})
          </button>
          <button
            type="button"
            onClick={() => setFilter('mid')}
            className={`min-h-[32px] px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap tabular-nums shrink-0 ${
              filter === 'mid'
                ? 'bg-red-600 text-white shadow-sm'
                : 'text-red-800 hover:bg-red-100/70'
            }`}
          >
            Duplicate MID ({report.duplicateMidCount})
          </button>
          <button
            type="button"
            onClick={() => setFilter('serial')}
            className={`min-h-[32px] px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap tabular-nums shrink-0 ${
              filter === 'serial'
                ? 'bg-orange-500 text-white shadow-sm'
                : 'text-orange-800 hover:bg-orange-100/70'
            }`}
          >
            Duplicate Serial ({report.duplicateSerialCount})
          </button>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="h-4 w-4 text-[#436a89]/70 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search MID, TID, Serial No., Merchant..."
            className="w-full min-h-[38px] rounded-full bg-white/85 pl-10 pr-8 py-1.5 text-xs text-[#12334f] focus:outline-none focus:bg-white focus-visible:ring-2 focus-visible:ring-[#4893C6]/35"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded-full text-[#436a89]/70 hover:text-[#12334f]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Empty State / Clean Workspace */}
      {!hasVisibleAlerts ? (
        <div className="glass-surface rounded-[18px] py-12 px-5 text-center">
          <CheckCircle2 className="h-9 w-9 text-emerald-600 mx-auto" />
          <h2 className="mt-2.5 text-sm font-semibold text-[#12334f]">
            {report.totalGroups === 0
              ? 'No duplicate or TID/MID mismatch alerts found'
              : 'No alerts match your current filter'}
          </h2>
          <p className="mt-1 text-xs text-[#436a89]">
            {report.totalGroups === 0
              ? 'All Installation Log records have unique MID & Serial Number values, and the last 8 digits of every MID match its TID.'
              : 'Try switching tabs or clearing your search query.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {conflictCardGroups.map((group) => {
            const isMismatch = group.kind === 'mismatch';
            const isMid = group.kind === 'mid';
            const headerBg = isMismatch
              ? 'bg-amber-50/85 border-b border-amber-100/80'
              : 'bg-red-50/80 border-b border-red-100/80';
            const badgeBg = isMismatch
              ? 'bg-amber-500 text-white'
              : isMid
                ? 'bg-red-600 text-white'
                : 'bg-orange-500 text-white';
            const badgeLabel = isMismatch
              ? 'TID / MID Mismatch'
              : isMid
                ? 'Duplicate MID'
                : 'Duplicate Serial Number';
            const totalItems =
              group.records.length + (group.liveMatches?.length ?? 0);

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
                    <span className="text-sm font-semibold font-mono text-[#12334f] break-words">
                      {group.label}
                    </span>
                    {group.reason && (
                      <span className="text-xs text-amber-900/80">
                        &middot; {group.reason}
                      </span>
                    )}
                  </div>
                  <span
                    className={`text-xs font-medium tabular-nums whitespace-nowrap ${
                      isMismatch ? 'text-amber-800' : 'text-red-700'
                    }`}
                  >
                    {isMismatch && group.liveMatches?.length
                      ? `${group.records.length} install vs ${group.liveMatches.length} live`
                      : `${totalItems} matching records`}
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-white/40 border-b border-slate-900/[0.06] text-[11px] font-semibold text-[#436a89]">
                        <th className="py-2 px-3 whitespace-nowrap">Source</th>
                        <th className="py-2 px-3 whitespace-nowrap">Merchant Name</th>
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
                    <tbody className="divide-y divide-slate-900/[0.05]">
                      {group.records.map((row) => {
                        const installType = normalizeInstallType(row.installType);
                        const isConfirming = confirmDeleteId === row.id;
                        return (
                          <tr
                            key={`${group.key}-${row.id}`}
                            className="hover:bg-white/60 transition-colors"
                          >
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#E2EFF6] text-[#1c4e75] text-[10px] font-semibold">
                                Install #{row.no}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <div className="font-semibold text-[#12334f]">
                                {row.merchantName || '—'}
                              </div>
                              {installType && (
                                <div
                                  className={`mt-0.5 text-[10px] font-medium leading-none ${
                                    installType === 'Replace'
                                      ? 'text-blue-600'
                                      : 'text-emerald-700'
                                  }`}
                                >
                                  {installType}
                                </div>
                              )}
                            </td>
                            <td
                              className={`py-2.5 px-3 font-mono whitespace-nowrap ${
                                group.kind === 'mid'
                                  ? 'font-semibold text-red-700'
                                  : isMismatch
                                    ? 'font-semibold text-amber-700'
                                    : 'text-zinc-700'
                              }`}
                            >
                              {row.mid || '—'}
                            </td>
                            <td
                              className={`py-2.5 px-3 font-mono whitespace-nowrap ${
                                isMismatch
                                  ? 'font-semibold text-amber-700'
                                  : 'text-zinc-800'
                              }`}
                            >
                              {row.tid || '—'}
                            </td>
                            <td
                              className={`py-2.5 px-3 font-mono whitespace-nowrap ${
                                group.kind === 'serial'
                                  ? 'font-semibold text-orange-700'
                                  : 'text-zinc-700'
                              }`}
                            >
                              {row.serialNumber || '—'}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <StatusBadge value={row.merchantStatus} />
                            </td>
                            <td className="py-2.5 px-3 text-zinc-700 tabular-nums whitespace-nowrap">
                              {row.installDate || '—'}
                            </td>
                            <td className="py-2.5 px-3 text-zinc-800 whitespace-nowrap">
                              {row.installBy || '—'}
                            </td>
                            <td className="py-2.5 px-3 text-[#2c6f9e] font-medium whitespace-nowrap">
                              {row.zoneLead || '—'}
                            </td>
                            <td className="py-2.5 px-3 text-zinc-600 whitespace-nowrap">
                              {[row.branchCode, row.branchName].filter(Boolean).join(' ') || '—'}
                            </td>
                            <td
                              className="py-2.5 px-3 text-zinc-600 min-w-[140px] max-w-[220px] truncate"
                              title={row.remark}
                            >
                              {row.remark || '—'}
                            </td>
                            {canDelete && (
                              <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                {isConfirming ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onDeleteRecord(row.id);
                                        setConfirmDeleteId(null);
                                      }}
                                      className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-red-600 text-white hover:bg-red-700 transition-colors"
                                    >
                                      Confirm Remove
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(null)}
                                      className="px-2 py-1 rounded-full text-[11px] font-medium text-zinc-600 hover:bg-zinc-100"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(row.id)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium text-red-700 bg-red-50 hover:bg-red-100 transition-colors"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                    Remove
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
                          className="bg-sky-50/45 hover:bg-sky-50/75 transition-colors"
                        >
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#4893C6]/15 text-[#1c4e75] text-[10px] font-semibold">
                              Live Terminal
                            </span>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="font-semibold text-[#12334f]">
                              {lt.outletName || '—'}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 font-mono font-semibold text-[#1c4e75] whitespace-nowrap">
                            {lt.mid || '—'}
                          </td>
                          <td className="py-2.5 px-3 font-mono font-semibold text-[#1c4e75] whitespace-nowrap">
                            {lt.tid || '—'}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-zinc-500 whitespace-nowrap">
                            —
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className="inline-flex items-center px-2 py-0.5 rounded bg-emerald-50/90 text-emerald-700 text-[11px] font-medium whitespace-nowrap">
                              {(lt.status || 'LIVE').toUpperCase()}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-zinc-700 tabular-nums whitespace-nowrap">
                            {lt.integratedDate || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-zinc-800 whitespace-nowrap">
                            {lt.installerName || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-zinc-400 whitespace-nowrap">—</td>
                          <td className="py-2.5 px-3 text-zinc-600 whitespace-nowrap">
                            {[lt.branchCode, lt.branchName].filter(Boolean).join(' ') || '—'}
                          </td>
                          <td
                            className="py-2.5 px-3 text-zinc-600 min-w-[140px] max-w-[220px] truncate"
                            title={lt.remark}
                          >
                            {lt.remark || '—'}
                          </td>
                          {canDelete && (
                            <td className="py-2.5 px-3 text-right whitespace-nowrap text-[11px] text-[#436a89]">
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

          {visibleDiffRows.length > 0 && (
            <div className="glass-surface rounded-[18px] overflow-hidden">
              <div className="px-4 py-3 bg-amber-50/85 border-b border-amber-100/80 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap bg-amber-500 text-white">
                    <AlertTriangle className="h-3 w-3" />
                    MID (last 8) ≠ TID
                  </span>
                  <span className="text-sm font-semibold text-[#12334f]">
                    Last 8 digits of MID do not match TID
                  </span>
                  <span className="text-xs text-amber-900/80">
                    &middot; Highlighted digits show the last 8 compared to TID
                  </span>
                </div>
                <span className="text-xs font-medium tabular-nums whitespace-nowrap text-amber-800">
                  {visibleDiffRows.length.toLocaleString()} record
                  {visibleDiffRows.length === 1 ? '' : 's'}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-white/40 border-b border-slate-900/[0.06] text-[11px] font-semibold text-[#436a89]">
                      <th className="py-2 px-3 whitespace-nowrap">Source</th>
                      <th className="py-2 px-3 whitespace-nowrap">Merchant Name</th>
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
                  <tbody className="divide-y divide-slate-900/[0.05]">
                    {shownDiffRows.map((row) => {
                      const installType = normalizeInstallType(row.installType);
                      const isConfirming = confirmDeleteId === row.id;
                      return (
                        <tr
                          key={`diff-${row.id}`}
                          className="hover:bg-white/60 transition-colors"
                        >
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#E2EFF6] text-[#1c4e75] text-[10px] font-semibold">
                              Install #{row.no}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="font-semibold text-[#12334f]">
                              {row.merchantName || '—'}
                            </div>
                            {installType && (
                              <div
                                className={`mt-0.5 text-[10px] font-medium leading-none ${
                                  installType === 'Replace'
                                    ? 'text-blue-600'
                                    : 'text-emerald-700'
                                }`}
                              >
                                {installType}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                            {renderHighlightedMid(row.mid)}
                          </td>
                          <td className="py-2.5 px-2 text-center whitespace-nowrap">
                            <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                              ≠
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-mono font-semibold text-amber-700 whitespace-nowrap">
                            {row.tid || '—'}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-zinc-700 whitespace-nowrap">
                            {row.serialNumber || '—'}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <StatusBadge value={row.merchantStatus} />
                          </td>
                          <td className="py-2.5 px-3 text-zinc-700 tabular-nums whitespace-nowrap">
                            {row.installDate || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-zinc-800 whitespace-nowrap">
                            {row.installBy || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-zinc-600 whitespace-nowrap">
                            {[row.branchCode, row.branchName].filter(Boolean).join(' ') || '—'}
                          </td>
                          <td
                            className="py-2.5 px-3 text-zinc-600 min-w-[140px] max-w-[220px] truncate"
                            title={row.remark}
                          >
                            {row.remark || '—'}
                          </td>
                          {canDelete && (
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              {isConfirming ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onDeleteRecord(row.id);
                                      setConfirmDeleteId(null);
                                    }}
                                    className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-red-600 text-white hover:bg-red-700 transition-colors"
                                  >
                                    Confirm Remove
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="px-2 py-1 rounded-full text-[11px] font-medium text-zinc-600 hover:bg-zinc-100"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(row.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium text-red-700 bg-red-50 hover:bg-red-100 transition-colors"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  Remove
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

              {visibleDiffRows.length > 25 && (
                <div className="px-4 py-2.5 bg-white/35 border-t border-slate-900/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs text-[#436a89]">
                  <span className="tabular-nums">
                    Showing {shownDiffRows.length.toLocaleString()} of{' '}
                    {visibleDiffRows.length.toLocaleString()} records
                  </span>
                  <div className="inline-flex items-center gap-2">
                    {diffLimit < visibleDiffRows.length && (
                      <>
                        <button
                          type="button"
                          onClick={() => setDiffLimit((n) => n + 50)}
                          className="px-3 py-1 rounded-full text-[11px] font-medium bg-white/80 text-[#12334f] hover:bg-white transition-colors"
                        >
                          Show 50 more
                        </button>
                        <button
                          type="button"
                          onClick={() => setDiffLimit(visibleDiffRows.length)}
                          className="px-3 py-1 rounded-full text-[11px] font-medium bg-gradient-to-r from-[#4893C6] to-[#3478a8] text-white hover:brightness-105 transition-all"
                        >
                          Show all
                        </button>
                      </>
                    )}
                    {diffLimit > 25 && (
                      <button
                        type="button"
                        onClick={() => setDiffLimit(25)}
                        className="px-3 py-1 rounded-full text-[11px] font-medium text-[#436a89] hover:text-[#12334f] transition-colors"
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
            const badgeBg = isMid
              ? 'bg-red-600 text-white'
              : 'bg-orange-500 text-white';
            const badgeLabel = isMid ? 'Duplicate MID' : 'Duplicate Serial Number';

            return (
              <div
                key={group.key}
                className="glass-surface rounded-[18px] overflow-hidden"
              >
                <div className="px-4 py-3 bg-red-50/80 border-b border-red-100/80 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap ${badgeBg}`}
                    >
                      <AlertTriangle className="h-3 w-3" />
                      {badgeLabel}
                    </span>
                    <span className="text-sm font-semibold font-mono text-[#12334f] break-words">
                      {group.label}
                    </span>
                  </div>
                  <span className="text-xs font-medium tabular-nums whitespace-nowrap text-red-700">
                    {group.records.length} matching records
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-white/40 border-b border-slate-900/[0.06] text-[11px] font-semibold text-[#436a89]">
                        <th className="py-2 px-3 whitespace-nowrap">Source</th>
                        <th className="py-2 px-3 whitespace-nowrap">Merchant Name</th>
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
                    <tbody className="divide-y divide-slate-900/[0.05]">
                      {group.records.map((row) => {
                        const installType = normalizeInstallType(row.installType);
                        const isConfirming = confirmDeleteId === row.id;
                        return (
                          <tr
                            key={`${group.key}-${row.id}`}
                            className="hover:bg-white/60 transition-colors"
                          >
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#E2EFF6] text-[#1c4e75] text-[10px] font-semibold">
                                Install #{row.no}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <div className="font-semibold text-[#12334f]">
                                {row.merchantName || '—'}
                              </div>
                              {installType && (
                                <div
                                  className={`mt-0.5 text-[10px] font-medium leading-none ${
                                    installType === 'Replace'
                                      ? 'text-blue-600'
                                      : 'text-emerald-700'
                                  }`}
                                >
                                  {installType}
                                </div>
                              )}
                            </td>
                            <td
                              className={`py-2.5 px-3 font-mono whitespace-nowrap ${
                                isMid ? 'font-semibold text-red-700' : 'text-zinc-700'
                              }`}
                            >
                              {row.mid || '—'}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-zinc-800 whitespace-nowrap">
                              {row.tid || '—'}
                            </td>
                            <td
                              className={`py-2.5 px-3 font-mono whitespace-nowrap ${
                                !isMid ? 'font-semibold text-orange-700' : 'text-zinc-700'
                              }`}
                            >
                              {row.serialNumber || '—'}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <StatusBadge value={row.merchantStatus} />
                            </td>
                            <td className="py-2.5 px-3 text-zinc-700 tabular-nums whitespace-nowrap">
                              {row.installDate || '—'}
                            </td>
                            <td className="py-2.5 px-3 text-zinc-800 whitespace-nowrap">
                              {row.installBy || '—'}
                            </td>
                            <td className="py-2.5 px-3 text-[#2c6f9e] font-medium whitespace-nowrap">
                              {row.zoneLead || '—'}
                            </td>
                            <td className="py-2.5 px-3 text-zinc-600 whitespace-nowrap">
                              {[row.branchCode, row.branchName].filter(Boolean).join(' ') || '—'}
                            </td>
                            <td
                              className="py-2.5 px-3 text-zinc-600 min-w-[140px] max-w-[220px] truncate"
                              title={row.remark}
                            >
                              {row.remark || '—'}
                            </td>
                            {canDelete && (
                              <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                {isConfirming ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onDeleteRecord(row.id);
                                        setConfirmDeleteId(null);
                                      }}
                                      className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-red-600 text-white hover:bg-red-700 transition-colors"
                                    >
                                      Confirm Remove
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(null)}
                                      className="px-2 py-1 rounded-full text-[11px] font-medium text-zinc-600 hover:bg-zinc-100"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(row.id)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium text-red-700 bg-red-50 hover:bg-red-100 transition-colors"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                    Remove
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

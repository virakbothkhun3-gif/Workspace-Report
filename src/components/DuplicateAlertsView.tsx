import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { InstallerReportRecord } from '../types/pos';
import {
  analyzeMidAndSerialDuplicates,
  normalizeInstallType,
  normalizeMerchantStatus,
} from '../utils/installerHelpers';

interface DuplicateAlertsViewProps {
  records: InstallerReportRecord[];
  onDeleteRecord: (id: string) => void;
  onOpenInstallerView: () => void;
}

type ConflictFilter = 'all' | 'mid' | 'serial';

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

export function DuplicateAlertsView({
  records,
  onDeleteRecord,
  onOpenInstallerView,
}: DuplicateAlertsViewProps) {
  const [filter, setFilter] = useState<ConflictFilter>('all');
  const [search, setSearch] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const report = useMemo(() => analyzeMidAndSerialDuplicates(records), [records]);

  const visibleGroups = useMemo(() => {
    const base =
      filter === 'mid'
        ? report.midGroups
        : filter === 'serial'
          ? report.serialGroups
          : [...report.midGroups, ...report.serialGroups];

    const q = search.trim().toLowerCase();
    if (!q) return base;

    return base.filter(
      (group) =>
        group.label.toLowerCase().includes(q) ||
        group.records.some(
          (r) =>
            (r.merchantName || '').toLowerCase().includes(q) ||
            (r.mid || '').toLowerCase().includes(q) ||
            (r.tid || '').toLowerCase().includes(q) ||
            (r.serialNumber || '').toLowerCase().includes(q) ||
            (r.installBy || '').toLowerCase().includes(q) ||
            (r.zoneLead || '').toLowerCase().includes(q)
        )
    );
  }, [report, filter, search]);

  return (
    <div className="space-y-4">
      {/* Header & Admin Context */}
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
            <h1 className="text-base font-semibold text-[#111111] tracking-[-0.02em]">
              Duplicate Alerts (Admin Only)
            </h1>
            <p className="text-xs text-[#52525b] mt-0.5">
              Automatically flags any duplicate <strong>MID</strong> or{' '}
              <strong>Serial Number</strong> inside <strong>Installation Log</strong> so you can
              inspect and remove the wrong entry.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenInstallerView}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium bg-gradient-to-r from-[#4893C6] to-[#3478a8] text-white hover:brightness-105 transition-colors whitespace-nowrap shrink-0"
        >
          Open Installation Log
          <ArrowUpRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* 3-Column Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="glass-surface rounded-[18px] p-4">
          <p className="text-[11px] font-medium text-[#52525b]">Duplicate MID Groups</p>
          <p
            className={`mt-1 text-2xl font-semibold tabular-nums tracking-[-0.02em] ${
              report.duplicateMidCount > 0 ? 'text-red-600' : 'text-emerald-700'
            }`}
          >
            {report.duplicateMidCount.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-zinc-500">
            Shared MID across 2 or more rows
          </p>
        </div>

        <div className="glass-surface rounded-[18px] p-4">
          <p className="text-[11px] font-medium text-[#52525b]">Duplicate Serial Numbers</p>
          <p
            className={`mt-1 text-2xl font-semibold tabular-nums tracking-[-0.02em] ${
              report.duplicateSerialCount > 0 ? 'text-red-600' : 'text-emerald-700'
            }`}
          >
            {report.duplicateSerialCount.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-zinc-500">
            Shared Serial Number across 2 or more rows
          </p>
        </div>

        <div className="glass-surface rounded-[18px] p-4">
          <p className="text-[11px] font-medium text-[#52525b]">Affected Records</p>
          <p className="mt-1 text-2xl font-semibold text-[#111111] tabular-nums tracking-[-0.02em]">
            {report.totalAffectedRows.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-zinc-500">
            Total rows involved in duplicate alerts
          </p>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="glass-surface rounded-[18px] p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex items-center rounded-full bg-slate-900/[0.06] p-0.5 overflow-x-auto">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`min-h-[32px] px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
              filter === 'all'
                ? 'bg-gradient-to-r from-[#4893C6] to-[#3478a8] text-white'
                : 'text-zinc-700 hover:text-[#111111]'
            }`}
          >
            All ({report.totalGroups})
          </button>
          <button
            type="button"
            onClick={() => setFilter('mid')}
            className={`min-h-[32px] px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
              filter === 'mid'
                ? 'bg-red-600 text-white'
                : 'text-red-800 hover:bg-red-100/70'
            }`}
          >
            Duplicate MID ({report.duplicateMidCount})
          </button>
          <button
            type="button"
            onClick={() => setFilter('serial')}
            className={`min-h-[32px] px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
              filter === 'serial'
                ? 'bg-orange-500 text-white'
                : 'text-orange-800 hover:bg-orange-100/70'
            }`}
          >
            Duplicate Serial Number ({report.duplicateSerialCount})
          </button>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="h-4 w-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search MID, Serial No., Merchant, TID..."
            className="w-full min-h-[38px] rounded-full bg-white/85 pl-10 pr-8 py-1.5 text-xs focus:outline-none focus:bg-white focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded-full text-zinc-400 hover:text-zinc-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Empty State / Clean Workspace */}
      {visibleGroups.length === 0 ? (
        <div className="glass-surface rounded-[18px] py-12 px-5 text-center">
          <CheckCircle2 className="h-9 w-9 text-emerald-600 mx-auto" />
          <h2 className="mt-2.5 text-sm font-semibold text-[#111111]">
            {report.totalGroups === 0
              ? 'No duplicate MID or Serial Number found'
              : 'No duplicate alerts match your current filter'}
          </h2>
          <p className="mt-1 text-xs text-zinc-500">
            {report.totalGroups === 0
              ? 'All Installation Log records currently have unique MID and Serial Number values.'
              : 'Try switching tabs or clearing your search query.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleGroups.map((group) => (
            <div
              key={group.key}
              className="glass-surface rounded-[18px] overflow-hidden"
            >
              <div className="px-4 py-3 bg-red-50/80 border-b border-red-100/80 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap ${
                      group.kind === 'mid'
                        ? 'bg-red-600 text-white'
                        : 'bg-orange-500 text-white'
                    }`}
                  >
                    <AlertTriangle className="h-3 w-3" />
                    {group.kind === 'mid' ? 'Duplicate MID' : 'Duplicate Serial Number'}
                  </span>
                  <span className="text-sm font-semibold font-mono text-[#111111] break-words">
                    {group.label}
                  </span>
                </div>
                <span className="text-xs font-medium text-red-700 tabular-nums whitespace-nowrap">
                  {group.records.length} matching records
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-white/40 border-b border-slate-900/[0.06] text-[11px] font-semibold text-zinc-600">
                      <th className="py-2 px-3 whitespace-nowrap">No.</th>
                      <th className="py-2 px-3 whitespace-nowrap">Merchant Name</th>
                      <th className="py-2 px-3 whitespace-nowrap">MID</th>
                      <th className="py-2 px-3 whitespace-nowrap">TID</th>
                      <th className="py-2 px-3 whitespace-nowrap">Serial Number</th>
                      <th className="py-2 px-3 whitespace-nowrap">Status</th>
                      <th className="py-2 px-3 whitespace-nowrap">Install Date</th>
                      <th className="py-2 px-3 whitespace-nowrap">Install by</th>
                      <th className="py-2 px-3 whitespace-nowrap">Zone Lead</th>
                      <th className="py-2 px-3 whitespace-nowrap">Branch</th>
                      <th className="py-2 px-3 text-right whitespace-nowrap">Action</th>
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
                          <td className="py-2.5 px-3 text-zinc-500 tabular-nums whitespace-nowrap">
                            #{row.no}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="font-semibold text-[#111111]">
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
                                : 'text-zinc-700'
                            }`}
                          >
                            {row.mid || '—'}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-zinc-800 whitespace-nowrap">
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
                          <td className="py-2.5 px-3 text-[#2d5c86] font-medium whitespace-nowrap">
                            {row.zoneLead || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-zinc-600 whitespace-nowrap">
                            {[row.branchCode, row.branchName].filter(Boolean).join(' ') || '—'}
                          </td>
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
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

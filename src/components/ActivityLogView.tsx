import { Fragment, useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  History,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { ActivityLogAction, ActivityLogEntry } from '../types/pos';
import { MAX_ACTIVITY_LOGS } from '../utils/activityLog';

interface ActivityLogViewProps {
  logs: ActivityLogEntry[];
  onClearLogs: () => void;
}

type ActionFilter = 'all' | ActivityLogAction;

const ACTION_META: Record<
  ActivityLogAction,
  { label: string; badgeClass: string }
> = {
  created: {
    label: 'Added',
    badgeClass: 'bg-emerald-50/95 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300',
  },
  updated: {
    label: 'Updated',
    badgeClass: 'bg-blue-50/95 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300',
  },
  deleted: {
    label: 'Deleted',
    badgeClass: 'bg-red-50/95 text-red-700 dark:text-red-300',
  },
  imported: {
    label: 'Imported',
    badgeClass: 'bg-indigo-50/95 text-indigo-700',
  },
  reset: {
    label: 'Reset',
    badgeClass: 'bg-orange-50/95 text-orange-700 dark:text-orange-300',
  },
};

function formatTimestamp(iso: string): { date: string; time: string } {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return { date: iso, time: '' };
  }
  return {
    date: parsed.toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
    }),
    time: parsed.toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }),
  };
}

function isToday(iso: string): boolean {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

export function ActivityLogView({ logs, onClearLogs }: ActivityLogViewProps) {
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState<ActionFilter>('all');
  const [sectionFilter, setSectionFilter] = useState('all');
  const [userFilter, setUserFilter] = useState('all');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [confirmClear, setConfirmClear] = useState(false);

  const sections = useMemo(() => {
    const set = new Set<string>();
    for (const entry of logs) {
      if (entry.section) set.add(entry.section);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [logs]);

  const users = useMemo(() => {
    const map = new Map<string, string>();
    for (const entry of logs) {
      if (entry.username && !map.has(entry.username)) {
        map.set(entry.username, `${entry.userName} (@${entry.username})`);
      }
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [logs]);

  const stats = useMemo(() => {
    let todayCount = 0;
    let criticalCount = 0;
    for (const entry of logs) {
      if (isToday(entry.timestamp)) todayCount += 1;
      if (
        entry.action === 'deleted' ||
        entry.action === 'imported' ||
        entry.action === 'reset'
      ) {
        criticalCount += 1;
      }
    }
    return { total: logs.length, todayCount, criticalCount };
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((entry) => {
      if (actionFilter !== 'all' && entry.action !== actionFilter) return false;
      if (sectionFilter !== 'all' && entry.section !== sectionFilter) return false;
      if (userFilter !== 'all' && entry.username !== userFilter) return false;
      if (!q) return true;
      if (
        entry.userName.toLowerCase().includes(q) ||
        entry.username.toLowerCase().includes(q) ||
        entry.section.toLowerCase().includes(q) ||
        entry.target.toLowerCase().includes(q) ||
        (entry.summary || '').toLowerCase().includes(q)
      ) {
        return true;
      }
      return (entry.changes ?? []).some(
        (c) =>
          c.field.toLowerCase().includes(q) ||
          c.before.toLowerCase().includes(q) ||
          c.after.toLowerCase().includes(q)
      );
    });
  }, [logs, actionFilter, sectionFilter, userFilter, search]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="glass-surface rounded-[18px] p-4 sm:p-5 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="h-10 w-10 rounded-xl bg-[#4893C6]/15 dark:bg-[#5ca8dc]/20 text-[#2c6f9e] dark:text-[#7bc0ed] flex items-center justify-center shrink-0">
            <History className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-semibold text-[#111111] dark:text-[#e6f1fa] tracking-[-0.02em]">
              Activity Log (Admin Only)
            </h1>
            <p className="text-xs text-[#52525b] dark:text-[#9cbcd4] mt-0.5">
              Tracks every add, edit, delete, import, and reset with exact{' '}
              <strong>before → after</strong> changes. Keeps the latest{' '}
              <strong>{MAX_ACTIVITY_LOGS}</strong> entries inside your existing workspace storage
              with no extra sync writes.
            </p>
          </div>
        </div>

        {logs.length > 0 && (
          <div className="shrink-0">
            {confirmClear ? (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onClearLogs();
                    setConfirmClear(false);
                    setExpandedIds({});
                  }}
                  className="px-3.5 py-2 rounded-full text-xs font-semibold bg-red-600 text-white hover:bg-red-700 transition-colors whitespace-nowrap"
                >
                  Confirm Clear All
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="px-3 py-2 rounded-full text-xs font-medium text-zinc-600 dark:text-[#9cbcd4] hover:bg-slate-900/[0.06] transition-colors"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-500/16 hover:bg-red-100 dark:hover:bg-red-500/26 transition-colors whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear Log
              </button>
            )}
          </div>
        )}
      </div>

      {/* 3-Column Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="glass-surface rounded-[18px] p-4">
          <p className="text-[11px] font-medium text-[#52525b] dark:text-[#9cbcd4]">Total Logged Actions</p>
          <p className="mt-1 text-2xl font-semibold text-[#111111] dark:text-[#e6f1fa] tabular-nums tracking-[-0.02em]">
            {stats.total.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-[#82a6c4]">
            Rolling history of up to {MAX_ACTIVITY_LOGS} events
          </p>
        </div>

        <div className="glass-surface rounded-[18px] p-4">
          <p className="text-[11px] font-medium text-[#52525b] dark:text-[#9cbcd4]">Updates Today</p>
          <p className="mt-1 text-2xl font-semibold text-[#2d5c86] dark:text-[#7bc0ed] tabular-nums tracking-[-0.02em]">
            {stats.todayCount.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-[#82a6c4]">
            Changes recorded since midnight
          </p>
        </div>

        <div className="glass-surface rounded-[18px] p-4">
          <p className="text-[11px] font-medium text-[#52525b] dark:text-[#9cbcd4]">Deletions, Imports & Resets</p>
          <p
            className={`mt-1 text-2xl font-semibold tabular-nums tracking-[-0.02em] ${
              stats.criticalCount > 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {stats.criticalCount.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-[#82a6c4]">
            High-impact actions to review
          </p>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="glass-surface rounded-[18px] p-3.5 sm:p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="inline-flex items-center rounded-full bg-slate-900/[0.06] dark:bg-white/[0.08] p-0.5 overflow-x-auto max-w-full">
            {(
              [
                ['all', 'All'],
                ['created', 'Added'],
                ['updated', 'Updated'],
                ['deleted', 'Deleted'],
                ['imported', 'Imported'],
                ['reset', 'Reset'],
              ] as Array<[ActionFilter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActionFilter(key)}
                className={`min-h-[32px] px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
                  actionFilter === key
                    ? 'bg-gradient-to-r from-[#4893C6] to-[#3478a8] text-white shadow-[0_4px_12px_rgba(72,147,198,0.28)]'
                    : 'text-[#436a89] dark:text-[#8db2cf] hover:text-[#12334f] dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="h-4 w-4 text-zinc-400 dark:text-[#6f96b6] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search user, merchant, TID, MID, field..."
              className="w-full min-h-[38px] rounded-full bg-white/85 dark:bg-[#102d48]/82 pl-10 pr-8 py-1.5 text-xs focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded-full text-zinc-400 dark:text-[#6f96b6] hover:text-zinc-700 dark:hover:text-[#e6f1fa]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={sectionFilter}
            onChange={(e) => setSectionFilter(e.target.value)}
            aria-label="Filter by section"
            className="min-h-[34px] rounded-full bg-white/85 dark:bg-[#102d48]/82 px-3 py-1 text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45"
          >
            <option value="all">All Sections</option>
            {sections.map((sec) => (
              <option key={sec} value={sec}>
                {sec}
              </option>
            ))}
          </select>

          <select
            value={userFilter}
            onChange={(e) => setUserFilter(e.target.value)}
            aria-label="Filter by user"
            className="min-h-[34px] rounded-full bg-white/85 dark:bg-[#102d48]/82 px-3 py-1 text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] focus:outline-none focus:bg-white dark:focus:bg-[#133250] focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45"
          >
            <option value="all">All Users</option>
            {users.map(([username, label]) => (
              <option key={username} value={username}>
                {label}
              </option>
            ))}
          </select>

          <span className="ml-auto text-[11px] font-medium text-zinc-500 dark:text-[#82a6c4] tabular-nums">
            Showing {filteredLogs.length.toLocaleString()} of {logs.length.toLocaleString()}
          </span>
        </div>
      </div>

      {/* Activity Table */}
      {filteredLogs.length === 0 ? (
        <div className="glass-surface rounded-[18px] py-12 px-5 text-center">
          <History className="h-9 w-9 text-zinc-400 dark:text-[#6f96b6] mx-auto" />
          <h2 className="mt-2.5 text-sm font-semibold text-[#111111] dark:text-[#e6f1fa]">
            {logs.length === 0
              ? 'No edits recorded yet'
              : 'No activity matches your filters'}
          </h2>
          <p className="mt-1 text-xs text-zinc-500 dark:text-[#82a6c4]">
            {logs.length === 0
              ? 'Whenever an operator or admin adds, updates, deletes, imports, or resets data, it will appear here automatically.'
              : 'Try changing the action, section, or user filter.'}
          </p>
        </div>
      ) : (
        <div className="glass-surface rounded-[18px] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-white/45 dark:bg-white/[0.05] border-b border-slate-900/[0.06] dark:border-white/[0.07] text-[11px] font-semibold text-zinc-600 dark:text-[#9cbcd4]">
                  <th className="py-2.5 px-3 w-8" />
                  <th className="py-2.5 px-3 whitespace-nowrap">When</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">User</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Action</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Section</th>
                  <th className="py-2.5 px-3">Record & Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/[0.05] dark:divide-white/[0.06]">
                {filteredLogs.map((entry) => {
                  const meta = ACTION_META[entry.action] ?? ACTION_META.updated;
                  const { date, time } = formatTimestamp(entry.timestamp);
                  const hasChanges = Boolean(entry.changes && entry.changes.length > 0);
                  const isExpanded = Boolean(expandedIds[entry.id]);

                  return (
                    <Fragment key={entry.id}>
                      <tr
                        onClick={() => hasChanges && toggleExpand(entry.id)}
                        className={`transition-colors ${
                          hasChanges
                            ? 'cursor-pointer hover:bg-white/65 dark:hover:bg-white/[0.07]'
                            : 'hover:bg-white/50 dark:hover:bg-white/[0.04]'
                        }`}
                      >
                        <td className="py-2.5 px-3 text-zinc-400 dark:text-[#6f96b6] align-top">
                          {hasChanges ? (
                            isExpanded ? (
                              <ChevronDown className="h-4 w-4 text-[#10243a] dark:text-[#e6f1fa]" />
                            ) : (
                              <ChevronRight className="h-4 w-4" />
                            )
                          ) : null}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap align-top">
                          <div className="font-medium text-[#111111] dark:text-[#e6f1fa] tabular-nums">{date}</div>
                          {time && (
                            <div className="text-[10px] text-zinc-500 dark:text-[#82a6c4] tabular-nums mt-0.5">
                              {time}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap align-top">
                          <div className="font-semibold text-[#111111] dark:text-[#e6f1fa]">{entry.userName}</div>
                          <div className="text-[10px] text-zinc-500 dark:text-[#82a6c4] mt-0.5">
                            @{entry.username} · {entry.userRole}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap align-top">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap align-top text-zinc-700 dark:text-[#bdd5e7] font-medium">
                          {entry.section}
                        </td>
                        <td className="py-2.5 px-3 align-top">
                          <div className="font-semibold text-[#111111] dark:text-[#e6f1fa] break-words">
                            {entry.target}
                          </div>
                          {entry.summary && (
                            <div className="text-[11px] text-zinc-600 dark:text-[#9cbcd4] mt-0.5">
                              {entry.summary}
                            </div>
                          )}
                          {hasChanges && !isExpanded && (
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-500 dark:text-[#82a6c4]">
                              {entry.changes!.slice(0, 2).map((c, idx) => (
                                <span key={`${entry.id}-preview-${idx}`} className="inline-flex items-center gap-1">
                                  <span className="font-medium text-zinc-700 dark:text-[#bdd5e7]">{c.field}:</span>
                                  <span className="line-through text-red-600/80 max-w-[120px] truncate">
                                    {c.before}
                                  </span>
                                  <ArrowRight className="h-2.5 w-2.5 text-zinc-400 dark:text-[#6f96b6] shrink-0" />
                                  <span className="text-emerald-700 dark:text-emerald-300 font-medium max-w-[120px] truncate">
                                    {c.after}
                                  </span>
                                </span>
                              ))}
                              {entry.changes!.length > 2 && (
                                <span className="text-[10px] font-medium text-[#2d5c86] dark:text-[#7bc0ed]">
                                  +{entry.changes!.length - 2} more
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>

                      {hasChanges && isExpanded && (
                        <tr key={`${entry.id}-details`} className="bg-slate-900/[0.02]">
                          <td colSpan={6} className="px-4 sm:px-8 py-3">
                            <div className="rounded-xl bg-white/80 dark:bg-[#102d48]/78 border border-slate-900/[0.06] dark:border-white/[0.07] overflow-hidden">
                              <table className="w-full text-left border-collapse text-[11px]">
                                <thead>
                                  <tr className="bg-slate-900/[0.03] dark:bg-white/[0.04] text-zinc-600 dark:text-[#9cbcd4] font-semibold border-b border-slate-900/[0.06] dark:border-white/[0.07]">
                                    <th className="py-1.5 px-3 w-44">Field</th>
                                    <th className="py-1.5 px-3">Before</th>
                                    <th className="py-1.5 px-3 w-8" />
                                    <th className="py-1.5 px-3">After</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-900/[0.05] dark:divide-white/[0.06]">
                                  {entry.changes!.map((c, idx) => (
                                    <tr key={`${entry.id}-diff-${idx}`}>
                                      <td className="py-1.5 px-3 font-semibold text-[#111111] dark:text-[#e6f1fa] whitespace-nowrap">
                                        {c.field}
                                      </td>
                                      <td className="py-1.5 px-3 text-red-700 dark:text-red-300 break-words">
                                        {c.before}
                                      </td>
                                      <td className="py-1.5 px-2 text-zinc-400 dark:text-[#6f96b6] text-center">
                                        <ArrowRight className="h-3 w-3 inline" />
                                      </td>
                                      <td className="py-1.5 px-3 text-emerald-700 dark:text-emerald-300 font-medium break-words">
                                        {c.after}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

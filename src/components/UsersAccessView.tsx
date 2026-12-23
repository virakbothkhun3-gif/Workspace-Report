import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search, Shield, Users } from 'lucide-react';
import type { AuthRole, AuthUser } from '../../shared/authCrypto';
import { fetchManagedUsers, updateUserRole } from '../services/authService';

interface UsersAccessViewProps {
  currentUser: AuthUser;
  onNotifySuccess: (title: string, description?: string) => void;
  onNotifyError: (title: string, description?: string) => void;
}

const ROLE_OPTIONS: Array<{ value: AuthRole; label: string; summary: string }> = [
  {
    value: 'admin',
    label: 'Admin',
    summary: 'Full access (view, edit, import/export, reset data, manage user roles)',
  },
  {
    value: 'operator',
    label: 'Operator',
    summary: 'Data entry & CSV/XLSX export (add/edit records, export CSV/XLSX; blocked from import, full workbook export & reset)',
  },
  {
    value: 'viewer',
    label: 'Viewer (Read-Only)',
    summary: 'View & filter only (cannot add, edit, delete, import, export, or reset)',
  },
];

function RoleBadge({ role }: { role: AuthRole }) {
  const styles =
    role === 'admin'
      ? 'bg-gradient-to-r from-[#4893C6] to-[#3478a8] text-white'
      : role === 'operator'
        ? 'bg-sky-50 dark:bg-sky-500/15 text-[#2d5c86] dark:text-[#7bc0ed]'
        : 'bg-zinc-100 dark:bg-white/[0.08] text-zinc-700 dark:text-[#bdd5e7]';
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium capitalize ${styles}`}
    >
      {role}
    </span>
  );
}

export function UsersAccessView({
  currentUser,
  onNotifySuccess,
  onNotifyError,
}: UsersAccessViewProps) {
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingUsername, setUpdatingUsername] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | AuthRole>('all');

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchManagedUsers();
      setUsers(list);
    } catch (err) {
      onNotifyError(
        'Unable to load users',
        err instanceof Error ? err.message : 'Please try again.'
      );
    } finally {
      setLoading(false);
    }
  }, [onNotifyError]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const counts = useMemo(() => {
    let admin = 0;
    let operator = 0;
    let viewer = 0;
    for (const u of users) {
      if (u.role === 'admin') admin += 1;
      else if (u.role === 'operator') operator += 1;
      else viewer += 1;
    }
    return { total: users.length, admin, operator, viewer };
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q)
      );
    });
  }, [users, search, roleFilter]);

  const handleRoleChange = async (user: AuthUser, nextRole: AuthRole) => {
    if (user.role === nextRole) return;
    setUpdatingUsername(user.username);
    try {
      const updated = await updateUserRole(user.username, nextRole);
      setUsers((prev) =>
        prev.map((item) => (item.username === updated.username ? updated : item))
      );
      onNotifySuccess(
        'User role updated',
        `@${updated.username} is now set to ${updated.role}.`
      );
    } catch (err) {
      onNotifyError(
        'Role update failed',
        err instanceof Error ? err.message : 'Unable to change user role.'
      );
    } finally {
      setUpdatingUsername(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="glass-surface rounded-[18px] p-4">
          <div className="text-xs font-medium text-zinc-500 dark:text-[#82a6c4]">Total Accounts</div>
          <div className="mt-1.5 text-2xl font-semibold text-[#111111] dark:text-[#e6f1fa] tabular-nums">
            {counts.total}
          </div>
        </div>
        <div className="glass-surface rounded-[18px] p-4">
          <div className="text-xs font-medium text-zinc-500 dark:text-[#82a6c4]">Admins</div>
          <div className="mt-1.5 text-2xl font-semibold text-[#10243a] dark:text-[#e6f1fa] tabular-nums">
            {counts.admin}
          </div>
        </div>
        <div className="glass-surface rounded-[18px] p-4">
          <div className="text-xs font-medium text-zinc-500 dark:text-[#82a6c4]">Operators</div>
          <div className="mt-1.5 text-2xl font-semibold text-[#2d5c86] dark:text-[#7bc0ed] tabular-nums">
            {counts.operator}
          </div>
        </div>
        <div className="glass-surface rounded-[18px] p-4">
          <div className="text-xs font-medium text-zinc-500 dark:text-[#82a6c4]">Viewers (Read-Only)</div>
          <div className="mt-1.5 text-2xl font-semibold text-zinc-700 dark:text-[#bdd5e7] tabular-nums">
            {counts.viewer}
          </div>
        </div>
      </div>

      {/* Role Guide & Controls */}
      <div className="glass-surface rounded-[20px] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-full bg-[#4893C6]/15 dark:bg-[#5ca8dc]/20 text-[#2c6f9e] dark:text-[#7bc0ed] flex items-center justify-center">
              <Shield className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[#111111] dark:text-[#e6f1fa]">
                Workspace User Access &amp; Roles
              </h2>
              <p className="text-xs text-[#52525b] dark:text-[#9cbcd4]">
                New accounts start as <strong>viewer</strong> (read-only). Promote trusted staff to{' '}
                <strong>operator</strong> or <strong>admin</strong> below.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadUsers()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-700 dark:text-[#bdd5e7] bg-white/85 dark:bg-[#102d48]/82 backdrop-blur-sm shadow-xs rounded-full hover:bg-white dark:hover:bg-[#163a5c] disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {ROLE_OPTIONS.map((item) => (
            <div
              key={item.value}
              className="rounded-xl bg-white/65 dark:bg-[#102d48]/60 shadow-xs px-3.5 py-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#111111] dark:text-[#e6f1fa]">{item.label}</span>
                <RoleBadge role={item.value} />
              </div>
              <p className="mt-1 text-[11px] text-zinc-600 dark:text-[#9cbcd4] leading-relaxed">{item.summary}</p>
            </div>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 sm:gap-3 pt-1">
          <div className="relative w-full sm:flex-1 sm:min-w-[220px] sm:max-w-sm">
            <Search className="h-4 w-4 text-zinc-400 dark:text-[#6f96b6] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name or @username..."
              className="w-full min-h-[40px] rounded-full bg-white/85 dark:bg-[#102d48]/82 hover:bg-white dark:hover:bg-[#163a5c] focus:bg-white dark:focus:bg-[#133250] backdrop-blur-sm shadow-xs pl-10 pr-4 py-1.5 text-xs sm:text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 transition-colors"
            />
          </div>

          <div className="inline-flex items-center rounded-full bg-slate-900/[0.06] dark:bg-white/[0.08] backdrop-blur-sm p-1 max-w-full overflow-x-auto cards-scroller">
            {(
              [
                { id: 'all', label: `All (${counts.total})` },
                { id: 'admin', label: `Admin (${counts.admin})` },
                { id: 'operator', label: `Operator (${counts.operator})` },
                { id: 'viewer', label: `Viewer (${counts.viewer})` },
              ] as Array<{ id: 'all' | AuthRole; label: string }>
            ).map((tab) => {
              const active = roleFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRoleFilter(tab.id)}
                  className={`min-h-[32px] px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-gradient-to-r from-[#4893C6] to-[#3478a8] text-white shadow-sm'
                      : 'text-zinc-600 dark:text-[#9cbcd4] hover:text-[#111111] dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Users Cards (Mobile) & Table (Desktop) */}
      <div className="glass-surface rounded-[20px] overflow-hidden">
        {/* Mobile Cards (< md) */}
        <div className="md:hidden divide-y divide-slate-900/[0.05] dark:divide-white/[0.06] bg-white/35 dark:bg-white/[0.035]">
          {filteredUsers.map((user) => {
            const isSelf = user.username === currentUser.username;
            const isUpdating = updatingUsername === user.username;
            const createdLabel = user.createdAt
              ? new Date(user.createdAt).toLocaleDateString('en-US', {
                  year: 'numeric',
                  month: 'short',
                  day: 'numeric',
                })
              : '—';
            return (
              <div key={`card-${user.id}`} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-[#111111] dark:text-[#e6f1fa] truncate">
                        {user.name}
                      </span>
                      {isSelf && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-sky-50 dark:bg-sky-500/15 text-[#2d5c86] dark:text-[#7bc0ed]">
                          You
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-mono text-zinc-500 dark:text-[#82a6c4] mt-0.5">@{user.username}</div>
                  </div>
                  <RoleBadge role={user.role} />
                </div>
                <div className="flex items-center justify-between gap-3 pt-1">
                  <span className="text-[11px] text-zinc-400 dark:text-[#6f96b6] tabular-nums">
                    Joined {createdLabel}
                  </span>
                  <select
                    value={user.role}
                    disabled={isSelf || isUpdating}
                    onChange={(e) => void handleRoleChange(user, e.target.value as AuthRole)}
                    aria-label={`Role for ${user.username}`}
                    className="min-h-[36px] rounded-full bg-white/85 dark:bg-[#102d48]/82 hover:bg-white dark:hover:bg-[#163a5c] shadow-xs px-3 py-1.5 text-xs font-medium text-[#111111] dark:text-[#e6f1fa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
                  >
                    <option value="viewer">viewer (Read-Only)</option>
                    <option value="operator">operator (Edit & CSV/XLSX)</option>
                    <option value="admin">admin (Full Access)</option>
                  </select>
                </div>
              </div>
            );
          })}
          {!loading && filteredUsers.length === 0 && (
            <div className="py-12 px-4 text-center text-sm text-[#52525b] dark:text-[#9cbcd4]">
              No user accounts match the current filter.
            </div>
          )}
          {loading && filteredUsers.length === 0 && (
            <div className="py-12 px-4 text-center text-sm text-[#52525b] dark:text-[#9cbcd4]">
              Loading workspace accounts...
            </div>
          )}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-white/75 dark:bg-[#102d48]/72 backdrop-blur-md border-b border-slate-900/[0.06] dark:border-white/[0.07] text-zinc-700 dark:text-[#bdd5e7] font-semibold">
                <th className="py-3 px-4 whitespace-nowrap">#</th>
                <th className="py-3 px-4 whitespace-nowrap">Display Name</th>
                <th className="py-3 px-4 whitespace-nowrap">Username</th>
                <th className="py-3 px-4 whitespace-nowrap">Current Role</th>
                <th className="py-3 px-4 whitespace-nowrap">Created</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">Assign Role</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-900/[0.05] dark:divide-white/[0.06]">
              {filteredUsers.map((user, idx) => {
                const isSelf = user.username === currentUser.username;
                const isUpdating = updatingUsername === user.username;
                const createdLabel = user.createdAt
                  ? new Date(user.createdAt).toLocaleDateString('en-US', {
                      year: 'numeric',
                      month: 'short',
                      day: 'numeric',
                    })
                  : '—';

                return (
                  <tr key={user.id} className="hover:bg-white/60 dark:hover:bg-white/[0.08] transition-colors">
                    <td className="py-3 px-4 tabular-nums text-zinc-500 dark:text-[#82a6c4]">{idx + 1}</td>
                    <td className="py-3 px-4 font-semibold text-[#111111] dark:text-[#e6f1fa] whitespace-nowrap">
                      <span className="inline-flex items-center gap-2">
                        <span>{user.name}</span>
                        {isSelf && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-sky-50 dark:bg-sky-500/15 text-[#2d5c86] dark:text-[#7bc0ed]">
                            You
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-zinc-600 dark:text-[#9cbcd4] whitespace-nowrap">
                      @{user.username}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <RoleBadge role={user.role} />
                    </td>
                    <td className="py-3 px-4 tabular-nums text-zinc-600 dark:text-[#9cbcd4] whitespace-nowrap">
                      {createdLabel}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <select
                        value={user.role}
                        disabled={isSelf || isUpdating}
                        onChange={(e) => void handleRoleChange(user, e.target.value as AuthRole)}
                        aria-label={`Role for ${user.username}`}
                        title={
                          isSelf
                            ? 'You cannot change your own admin role'
                            : `Change role for @${user.username}`
                        }
                        className="rounded-full bg-white/85 dark:bg-[#102d48]/82 hover:bg-white dark:hover:bg-[#163a5c] shadow-xs px-3 py-1.5 text-xs font-medium text-[#111111] dark:text-[#e6f1fa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5c86]/35 dark:focus-visible:ring-[#5ca8dc]/45 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
                      >
                        <option value="viewer">viewer (Read-Only)</option>
                        <option value="operator">operator (Edit & CSV/XLSX)</option>
                        <option value="admin">admin (Full Access)</option>
                      </select>
                    </td>
                  </tr>
                );
              })}

              {!loading && filteredUsers.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-sm text-[#52525b] dark:text-[#9cbcd4]">
                    <div className="inline-flex flex-col items-center gap-2">
                      <Users className="h-5 w-5 text-zinc-400 dark:text-[#6f96b6]" />
                      <span>No user accounts match the current filter.</span>
                    </div>
                  </td>
                </tr>
              )}

              {loading && filteredUsers.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-sm text-[#52525b] dark:text-[#9cbcd4]">
                    Loading workspace accounts...
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

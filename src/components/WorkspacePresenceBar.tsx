import { useEffect, useRef, useState } from 'react';
import { Sparkles, Users } from 'lucide-react';
import type { AuthRole, AuthUser } from '../../shared/authCrypto';
import type { ActiveWorkspaceUser } from '../../shared/presence';
import {
  PRESENCE_AVATAR_EMOJIS,
  PRESENCE_REACTION_EMOJIS,
} from '../../shared/presence';
import type { LiveReactionToast } from '../services/presenceService';

interface WorkspacePresenceBarProps {
  currentUser: AuthUser;
  currentSection: string;
  activeUsers: ActiveWorkspaceUser[];
  myEmoji: string;
  connected: boolean;
  reactions: LiveReactionToast[];
  sectionLabels: Record<string, string>;
  onSelectEmoji: (emoji: string) => void;
  onSendReaction: (emoji: string) => void;
}

function getRoleDotClass(role: AuthRole): string {
  if (role === 'admin') return 'bg-sky-400';
  if (role === 'operator') return 'bg-emerald-400';
  return 'bg-amber-300';
}

function getRoleBadgeClass(role: AuthRole): string {
  if (role === 'admin') return 'bg-sky-400/20 text-sky-200';
  if (role === 'operator') return 'bg-emerald-400/20 text-emerald-200';
  return 'bg-amber-400/20 text-amber-200';
}

function getRoleLabel(role: AuthRole): string {
  if (role === 'admin') return 'Admin';
  if (role === 'operator') return 'Operator';
  return 'Viewer';
}

export function WorkspacePresenceBar({
  currentUser,
  currentSection,
  activeUsers,
  myEmoji,
  connected,
  reactions,
  sectionLabels,
  onSelectEmoji,
  onSendReaction,
}: WorkspacePresenceBarProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  // Ensure the signed-in user always appears immediately even during the initial handshake
  const displayUsers: ActiveWorkspaceUser[] =
    activeUsers.length > 0
      ? activeUsers
      : [
          {
            id: currentUser.id,
            name: currentUser.name,
            username: currentUser.username,
            role: currentUser.role,
            emoji: myEmoji,
            section: currentSection,
            updatedAt: new Date().toISOString(),
          },
        ];

  const orderedUsers = [...displayUsers].sort((a, b) => {
    if (a.id === currentUser.id) return -1;
    if (b.id === currentUser.id) return 1;
    return a.name.localeCompare(b.name);
  });

  const visibleChips = orderedUsers.slice(0, 4);
  const overflowCount = Math.max(0, orderedUsers.length - visibleChips.length);
  const teammateCount = orderedUsers.filter((u) => u.id !== currentUser.id).length;

  return (
    <>
      <div ref={containerRef} className="relative flex items-center">
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          aria-label={`Active workspace users (${orderedUsers.length} online)`}
          title={
            teammateCount > 0
              ? `${orderedUsers.length} people active together in workspace`
              : 'Your workspace emoji & live presence'
          }
          className="inline-flex items-center gap-1.5 min-h-[36px] px-2 sm:px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/18 backdrop-blur-md shadow-[0_6px_18px_rgba(2,8,23,0.28)] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300/60"
        >
          <div className="flex items-center -space-x-1.5">
            {visibleChips.map((member) => {
              const isSelf = member.id === currentUser.id;
              return (
                <span
                  key={member.id}
                  title={`${member.name} (${getRoleLabel(member.role)}) · ${
                    sectionLabels[member.section] ?? member.section
                  }`}
                  className={`relative inline-flex items-center justify-center w-7 h-7 rounded-full text-sm leading-none shadow-xs transition-transform hover:scale-110 ${
                    isSelf
                      ? 'bg-sky-400/28 ring-1 ring-sky-300/55 z-10'
                      : 'bg-white/18 ring-1 ring-white/25'
                  }`}
                >
                  <span aria-hidden="true">{member.emoji}</span>
                  <span
                    className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full ${
                      connected || !isSelf ? getRoleDotClass(member.role) : 'bg-zinc-400'
                    }`}
                  />
                </span>
              );
            })}
            {overflowCount > 0 && (
              <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-sky-500/35 text-[11px] font-semibold text-white ring-1 ring-white/25 tabular-nums">
                +{overflowCount}
              </span>
            )}
          </div>

          <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-medium text-sky-100/90 tabular-nums pr-0.5">
            {teammateCount > 0 ? (
              <>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                <span>{orderedUsers.length} together</span>
              </>
            ) : (
              <span className="text-sky-100/75">You</span>
            )}
          </span>
        </button>

        {open && (
          <div className="absolute right-0 top-[calc(100%+10px)] z-50 w-[300px] sm:w-[328px] rounded-[20px] bg-[#08162c]/94 backdrop-blur-2xl shadow-[0_24px_56px_rgba(2,8,23,0.65)] p-4 text-white space-y-4">
            {/* Active users list */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  <Users className="h-3.5 w-3.5 text-sky-300" />
                  <span>Active in Workspace</span>
                </div>
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-400/18 text-emerald-200 text-[11px] font-medium tabular-nums">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  {orderedUsers.length} online
                </span>
              </div>

              <div className="space-y-1.5 max-h-[190px] overflow-y-auto cards-scroller pr-0.5">
                {orderedUsers.map((member) => {
                  const isSelf = member.id === currentUser.id;
                  const viewingLabel = sectionLabels[member.section] ?? 'Workspace';
                  return (
                    <div
                      key={member.id}
                      className={`flex items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 ${
                        isSelf ? 'bg-sky-500/18' : 'bg-white/[0.06]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="relative inline-flex items-center justify-center w-8 h-8 rounded-full bg-white/12 text-base leading-none shrink-0">
                          <span aria-hidden="true">{member.emoji}</span>
                          <span
                            className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full ${getRoleDotClass(
                              member.role
                            )}`}
                          />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-semibold text-white truncate">
                              {member.name}
                            </span>
                            {isSelf && (
                              <span className="text-[10px] font-medium text-sky-300 shrink-0">
                                (You)
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-sky-100/65 truncate">
                            Viewing {viewingLabel}
                          </p>
                        </div>
                      </div>

                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${getRoleBadgeClass(
                          member.role
                        )}`}
                      >
                        {getRoleLabel(member.role)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Your Emoji Picker */}
            <div className="pt-2 border-t border-white/10">
              <p className="text-[11px] font-medium text-sky-100/75 mb-2">
                Your screen emoji
              </p>
              <div className="grid grid-cols-7 gap-1.5">
                {PRESENCE_AVATAR_EMOJIS.map((emoji) => {
                  const selected = myEmoji === emoji;
                  return (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => onSelectEmoji(emoji)}
                      className={`h-8 rounded-xl text-base flex items-center justify-center transition-all ${
                        selected
                          ? 'bg-sky-500/35 ring-1 ring-sky-300/70 scale-105'
                          : 'bg-white/[0.07] hover:bg-white/16'
                      }`}
                      aria-label={`Set your emoji to ${emoji}`}
                    >
                      {emoji}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live Emoji Reactions */}
            <div className="pt-2 border-t border-white/10">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-sky-100/75 mb-2">
                <Sparkles className="h-3 w-3 text-amber-300" />
                <span>Send quick emoji wave</span>
              </div>
              <div className="grid grid-cols-6 gap-1.5">
                {PRESENCE_REACTION_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => onSendReaction(emoji)}
                    className="h-8 rounded-xl bg-white/[0.07] hover:bg-sky-500/30 active:scale-95 text-base flex items-center justify-center transition-all"
                    aria-label={`Send ${emoji} reaction`}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Floating Live Reactions on Screen */}
      {reactions.length > 0 && (
        <div
          aria-live="polite"
          className="fixed top-16 right-4 z-50 flex flex-col items-end gap-2 pointer-events-none"
        >
          {reactions.map((item) => (
            <div
              key={item.id}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#09182e]/90 backdrop-blur-xl text-white shadow-[0_14px_34px_rgba(2,8,23,0.5)] animate-bounce"
            >
              <span className="text-lg leading-none" aria-hidden="true">
                {item.emoji}
              </span>
              <span className="text-xs font-semibold">
                {item.fromUserId === currentUser.id ? 'You' : item.fromName}
              </span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${getRoleBadgeClass(
                  item.fromRole
                )}`}
              >
                {getRoleLabel(item.fromRole)}
              </span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

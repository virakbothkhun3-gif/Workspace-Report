import type { AuthRole } from './authCrypto.ts';

export interface ActiveWorkspaceUser {
  id: string;
  name: string;
  username: string;
  role: AuthRole;
  emoji: string;
  section: string;
  updatedAt: string;
}

export interface WorkspaceReactionEvent {
  id: string;
  fromUserId: string;
  fromName: string;
  fromUsername: string;
  fromRole: AuthRole;
  emoji: string;
  section: string;
  timestamp: string;
}

export const PRESENCE_AVATAR_EMOJIS = [
  '😊',
  '🧑‍💻',
  '🛠️',
  '👀',
  '🚀',
  '⚡',
  '🔥',
  '☕',
  '💼',
  '🌟',
  '✅',
  '🦊',
  '🐼',
  '🦁',
] as const;

export const PRESENCE_REACTION_EMOJIS = ['👋', '👍', '🎉', '🔥', '☕', '🚀'] as const;

const ALLOWED_AVATAR_SET = new Set<string>(PRESENCE_AVATAR_EMOJIS);
const ALLOWED_REACTION_SET = new Set<string>(PRESENCE_REACTION_EMOJIS);

const VALID_SECTIONS = new Set<string>([
  'dashboard',
  'uat',
  'live',
  'monthlyInstaller',
  'monthlyPin',
  'vendors',
  'lists',
  'users',
]);

export function getDefaultRoleEmoji(role: AuthRole): string {
  if (role === 'admin') return '🧑‍💼';
  if (role === 'operator') return '🛠️';
  return '👀';
}

export function sanitizePresenceEmoji(value: unknown, fallbackRole: AuthRole): string {
  if (typeof value === 'string') {
    const clean = value.trim();
    if (ALLOWED_AVATAR_SET.has(clean) || clean === '🧑‍💼') {
      return clean;
    }
  }
  return getDefaultRoleEmoji(fallbackRole);
}

export function sanitizeReactionEmoji(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const clean = value.trim();
  return ALLOWED_REACTION_SET.has(clean) ? clean : null;
}

export function sanitizePresenceSection(value: unknown): string {
  if (typeof value === 'string') {
    const clean = value.trim();
    if (VALID_SECTIONS.has(clean)) return clean;
  }
  return 'dashboard';
}

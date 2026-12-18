import { useCallback, useEffect, useRef, useState } from 'react';
import type { AuthUser } from '../../shared/authCrypto';
import type { ActiveWorkspaceUser, WorkspaceReactionEvent } from '../../shared/presence';
import {
  getDefaultRoleEmoji,
  sanitizePresenceEmoji,
} from '../../shared/presence';
import { getMemoryAuthToken } from './authService';

const EMOJI_PREF_PREFIX = 'ow_presence_emoji_v1_';

function loadSavedEmoji(user: AuthUser): string {
  try {
    const raw = window.localStorage.getItem(`${EMOJI_PREF_PREFIX}${user.username}`);
    if (raw) {
      return sanitizePresenceEmoji(raw, user.role);
    }
  } catch {
    // Ignore storage access errors
  }
  return getDefaultRoleEmoji(user.role);
}

function saveEmojiPreference(username: string, emoji: string): void {
  try {
    window.localStorage.setItem(`${EMOJI_PREF_PREFIX}${username}`, emoji);
  } catch {
    // Ignore storage access errors
  }
}

function buildPresenceWebSocketUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws/presence`;
}

export interface LiveReactionToast extends WorkspaceReactionEvent {
  expiresAt: number;
}

export function useWorkspacePresence(user: AuthUser | null, section: string) {
  const [activeUsers, setActiveUsers] = useState<ActiveWorkspaceUser[]>([]);
  const [myEmoji, setMyEmojiState] = useState<string>(() =>
    user ? loadSavedEmoji(user) : '😊'
  );
  const [reactions, setReactions] = useState<LiveReactionToast[]>([]);
  const [connected, setConnected] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const latestSectionRef = useRef(section);
  const latestEmojiRef = useRef(myEmoji);
  const latestUserRef = useRef(user);

  latestSectionRef.current = section;
  latestUserRef.current = user;

  // Sync saved emoji whenever signed-in user changes
  useEffect(() => {
    if (!user) {
      setActiveUsers([]);
      setReactions([]);
      setConnected(false);
      return;
    }
    const preferred = loadSavedEmoji(user);
    latestEmojiRef.current = preferred;
    setMyEmojiState(preferred);
  }, [user]);

  // Prune expired floating reactions automatically
  useEffect(() => {
    if (reactions.length === 0) return;
    const now = Date.now();
    const nextExpiry = Math.min(...reactions.map((r) => r.expiresAt));
    const delay = Math.max(120, nextExpiry - now + 40);
    const timer = window.setTimeout(() => {
      const cutoff = Date.now();
      setReactions((prev) => prev.filter((item) => item.expiresAt > cutoff));
    }, delay);
    return () => window.clearTimeout(timer);
  }, [reactions]);

  // Manage real WebSocket connection with automatic reconnection
  useEffect(() => {
    if (!user) return;

    let unmounted = false;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    const connect = () => {
      if (unmounted) return;
      let ws: WebSocket;
      try {
        ws = new WebSocket(buildPresenceWebSocketUrl());
      } catch {
        return;
      }
      wsRef.current = ws;

      ws.addEventListener('open', () => {
        if (unmounted) {
          ws.close();
          return;
        }
        attempt = 0;
        setConnected(true);
        ws.send(
          JSON.stringify({
            type: 'presence:join',
            token: getMemoryAuthToken() ?? undefined,
            section: latestSectionRef.current,
            emoji: latestEmojiRef.current,
          })
        );
      });

      ws.addEventListener('message', (event) => {
        if (unmounted || typeof event.data !== 'string') return;
        try {
          const parsed = JSON.parse(event.data) as {
            type?: string;
            users?: ActiveWorkspaceUser[];
            reaction?: WorkspaceReactionEvent;
          };
          if (parsed.type === 'presence:state' && Array.isArray(parsed.users)) {
            setActiveUsers(parsed.users);
          } else if (parsed.type === 'presence:reaction' && parsed.reaction) {
            const toast: LiveReactionToast = {
              ...parsed.reaction,
              expiresAt: Date.now() + 3400,
            };
            setReactions((prev) => [...prev.slice(-4), toast]);
          }
        } catch {
          // Ignore malformed server payload
        }
      });

      ws.addEventListener('close', (event) => {
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        setConnected(false);
        if (unmounted || event.code === 4001) return;
        const backoffMs = Math.min(15_000, 1000 * Math.pow(2, attempt));
        attempt = Math.min(attempt + 1, 5);
        reconnectTimer = window.setTimeout(connect, backoffMs);
      });

      ws.addEventListener('error', () => {
        // Close event handles reconnect
      });
    };

    connect();

    return () => {
      unmounted = true;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      if (wsRef.current) {
        wsRef.current.close(1000, 'Signed out or unmount');
        wsRef.current = null;
      }
    };
  }, [user]);

  // Push section updates in real time when navigating
  useEffect(() => {
    const ws = wsRef.current;
    if (!user || !ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(
      JSON.stringify({
        type: 'presence:update',
        section,
      })
    );
  }, [user, section]);

  const setMyEmoji = useCallback(
    (nextEmoji: string) => {
      if (!latestUserRef.current) return;
      const clean = sanitizePresenceEmoji(nextEmoji, latestUserRef.current.role);
      latestEmojiRef.current = clean;
      setMyEmojiState(clean);
      saveEmojiPreference(latestUserRef.current.username, clean);

      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'presence:update',
            emoji: clean,
          })
        );
      }
    },
    []
  );

  const sendReaction = useCallback((emoji: string) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(
      JSON.stringify({
        type: 'presence:react',
        emoji,
      })
    );
  }, []);

  return {
    activeUsers,
    myEmoji,
    setMyEmoji,
    sendReaction,
    reactions,
    connected,
  };
}

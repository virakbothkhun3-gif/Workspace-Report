import { useCallback, useEffect, useRef, useState } from 'react';
import type { AuthUser } from '../../shared/authCrypto';
import type { ActiveWorkspaceUser, WorkspaceReactionEvent } from '../../shared/presence';
import {
  getDefaultRoleEmoji,
  sanitizePresenceEmoji,
} from '../../shared/presence';
import {
  AuthProviderKind,
  getAuthHeaders,
  getMemoryAuthToken,
} from './authService';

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
  return `${protocol}//${window.location.host}/api/presence/ws`;
}

export interface LiveReactionToast extends WorkspaceReactionEvent {
  expiresAt: number;
}

interface HttpPresenceResponse {
  users?: ActiveWorkspaceUser[];
  reactions?: WorkspaceReactionEvent[];
}

export function useWorkspacePresence(
  user: AuthUser | null,
  section: string,
  provider: AuthProviderKind = 'local_server'
) {
  const [activeUsers, setActiveUsers] = useState<ActiveWorkspaceUser[]>([]);
  const [myEmoji, setMyEmojiState] = useState<string>(() =>
    user ? loadSavedEmoji(user) : '😊'
  );
  const [reactions, setReactions] = useState<LiveReactionToast[]>([]);
  const [connected, setConnected] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const wsOpenRef = useRef(false);
  const latestSectionRef = useRef(section);
  const latestEmojiRef = useRef(myEmoji);
  const latestUserRef = useRef(user);
  const seenReactionIdsRef = useRef<Set<string>>(new Set());

  latestSectionRef.current = section;
  latestUserRef.current = user;

  const pushUniqueReactions = useCallback((events: WorkspaceReactionEvent[]) => {
    const fresh: LiveReactionToast[] = [];
    for (const evt of events) {
      if (!evt?.id || seenReactionIdsRef.current.has(evt.id)) continue;
      seenReactionIdsRef.current.add(evt.id);
      if (seenReactionIdsRef.current.size > 80) {
        const first = seenReactionIdsRef.current.values().next().value;
        if (first) seenReactionIdsRef.current.delete(first);
      }
      fresh.push({
        ...evt,
        expiresAt: Date.now() + 3400,
      });
    }
    if (fresh.length > 0) {
      setReactions((prev) => [...prev, ...fresh].slice(-5));
    }
  }, []);

  const syncHttpPresence = useCallback(
    async (opts?: {
      method?: 'GET' | 'POST' | 'DELETE';
      section?: string;
      emoji?: string;
      reactionEmoji?: string;
      keepalive?: boolean;
    }) => {
      if (!latestUserRef.current) return;
      const method = opts?.method ?? 'POST';
      try {
        const res = await fetch('/api/presence', {
          method,
          credentials: 'same-origin',
          keepalive: opts?.keepalive,
          headers: getAuthHeaders(method === 'POST'),
          body:
            method === 'POST'
              ? JSON.stringify({
                  section: opts?.section ?? latestSectionRef.current,
                  emoji: opts?.emoji ?? latestEmojiRef.current,
                  ...(opts?.reactionEmoji ? { reactionEmoji: opts.reactionEmoji } : {}),
                })
              : undefined,
        });
        if (!res.ok) return;
        const data = (await res.json()) as HttpPresenceResponse;
        if (Array.isArray(data.users)) {
          setActiveUsers(data.users);
          setConnected(true);
        }
        if (Array.isArray(data.reactions)) {
          pushUniqueReactions(data.reactions);
        }
      } catch {
        // Ignore transient network errors
      }
    },
    [pushUniqueReactions]
  );

  // Sync saved emoji whenever signed-in user changes
  useEffect(() => {
    if (!user) {
      setActiveUsers([]);
      setReactions([]);
      setConnected(false);
      seenReactionIdsRef.current.clear();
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

  // Real WebSocket connection (on local/Express server) + HTTP KV sync (on Cloudflare Worker or WS fallback)
  useEffect(() => {
    if (!user) return;

    let unmounted = false;
    let reconnectTimer: number | null = null;
    let fallbackPollTimer: number | null = null;
    let attempt = 0;
    const useHttpOnly = provider === 'cloudflare_kv';

    const startFallbackSync = () => {
      if (fallbackPollTimer !== null || unmounted) return;
      void syncHttpPresence({
        method: 'POST',
        section: latestSectionRef.current,
        emoji: latestEmojiRef.current,
      });
      fallbackPollTimer = window.setInterval(() => {
        if (unmounted || wsOpenRef.current) return;
        if (document.visibilityState === 'hidden') return;
        void syncHttpPresence({
          method: 'POST',
          section: latestSectionRef.current,
          emoji: latestEmojiRef.current,
        });
      }, 4000);
    };

    const stopFallbackSync = () => {
      if (fallbackPollTimer !== null) {
        window.clearInterval(fallbackPollTimer);
        fallbackPollTimer = null;
      }
    };

    const connectWebSocket = () => {
      if (unmounted || useHttpOnly) return;
      let ws: WebSocket;
      try {
        ws = new WebSocket(buildPresenceWebSocketUrl());
      } catch {
        startFallbackSync();
        return;
      }
      wsRef.current = ws;

      const wsConnectGuard = window.setTimeout(() => {
        if (!unmounted && !wsOpenRef.current) {
          startFallbackSync();
        }
      }, 1800);

      ws.addEventListener('open', () => {
        window.clearTimeout(wsConnectGuard);
        if (unmounted) {
          ws.close();
          return;
        }
        attempt = 0;
        wsOpenRef.current = true;
        setConnected(true);
        stopFallbackSync();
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
            pushUniqueReactions([parsed.reaction]);
          }
        } catch {
          // Ignore malformed server payload
        }
      });

      ws.addEventListener('close', (event) => {
        window.clearTimeout(wsConnectGuard);
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        wsOpenRef.current = false;
        if (unmounted) return;
        startFallbackSync();
        if (event.code === 4001) return;
        const backoffMs = Math.min(15_000, 1500 * Math.pow(2, attempt));
        attempt = Math.min(attempt + 1, 5);
        reconnectTimer = window.setTimeout(connectWebSocket, backoffMs);
      });

      ws.addEventListener('error', () => {
        startFallbackSync();
      });
    };

    if (useHttpOnly) {
      startFallbackSync();
    } else {
      connectWebSocket();
    }

    const handleBeforeUnload = () => {
      if (!wsOpenRef.current) {
        void syncHttpPresence({ method: 'DELETE', keepalive: true });
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      unmounted = true;
      window.removeEventListener('beforeunload', handleBeforeUnload);
      stopFallbackSync();
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      if (wsRef.current) {
        wsRef.current.close(1000, 'Signed out or unmount');
        wsRef.current = null;
      }
      wsOpenRef.current = false;
    };
  }, [user, provider, syncHttpPresence, pushUniqueReactions]);

  // Push section updates in real time when navigating
  useEffect(() => {
    if (!user) return;
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: 'presence:update',
          section,
        })
      );
    } else {
      void syncHttpPresence({ method: 'POST', section });
    }
  }, [user, section, syncHttpPresence]);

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
      } else {
        void syncHttpPresence({ method: 'POST', emoji: clean });
      }
    },
    [syncHttpPresence]
  );

  const sendReaction = useCallback(
    (emoji: string) => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'presence:react',
            emoji,
          })
        );
      } else {
        void syncHttpPresence({ method: 'POST', reactionEmoji: emoji });
      }
    },
    [syncHttpPresence]
  );

  return {
    activeUsers,
    myEmoji,
    setMyEmoji,
    sendReaction,
    reactions,
    connected,
  };
}

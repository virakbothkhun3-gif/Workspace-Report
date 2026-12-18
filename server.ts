import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import type { AuthUser, StoredAuthUser } from './shared/authCrypto.ts';
import type { ActiveWorkspaceUser, WorkspaceReactionEvent } from './shared/presence.ts';
import {
  getDefaultRoleEmoji,
  sanitizePresenceEmoji,
  sanitizePresenceSection,
  sanitizeReactionEmoji,
} from './shared/presence.ts';
import {
  buildClearSessionCookie,
  buildSessionCookie,
  createSessionToken,
  extractAuthToken,
  generateRandomSecretHex,
  generateUserId,
  hashPassword,
  isValidAuthRole,
  isValidUsername,
  normalizeUsername,
  toPublicAuthUser,
  verifyPassword,
  verifySessionToken,
} from './shared/authCrypto.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const AUTH_STORE_DIR = path.resolve(__dirname, '.data');
const AUTH_STORE_PATH = path.resolve(AUTH_STORE_DIR, 'auth-users.json');

const TELEGRAM_API_BASE = 'https://api.telegram.org';
const CHAT_ID_PATTERN = /^(?:-\d{5,20}|\d{5,20}|@[a-zA-Z0-9_]{5,64})$/;

let botUsernameCache: { tokenHash: string; username?: string; expiresAt: number } | null = null;
const ephemeralSessionSecret = generateRandomSecretHex(32);

function getSessionSecret(): string {
  const configured = sanitizeText(process.env.SESSION_SECRET, 256);
  return configured.length >= 16 ? configured : ephemeralSessionSecret;
}

function isSecureRequest(req: Request): boolean {
  const forwardedProto = req.headers['x-forwarded-proto'];
  const proto = Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto;
  return req.secure || proto === 'https';
}

function readAuthUsers(): Record<string, StoredAuthUser> {
  try {
    if (!fs.existsSync(AUTH_STORE_PATH)) return {};
    const raw = fs.readFileSync(AUTH_STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, StoredAuthUser>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeAuthUsers(users: Record<string, StoredAuthUser>): void {
  fs.mkdirSync(AUTH_STORE_DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(AUTH_STORE_PATH, JSON.stringify(users, null, 2), { mode: 0o600 });
}

async function getAuthenticatedUser(req: Request): Promise<AuthUser | null> {
  const authHeader = Array.isArray(req.headers.authorization)
    ? req.headers.authorization[0]
    : req.headers.authorization;
  const cookieHeader = Array.isArray(req.headers.cookie)
    ? req.headers.cookie[0]
    : req.headers.cookie;
  const token = extractAuthToken(authHeader, cookieHeader);
  if (!token) return null;

  const payload = await verifySessionToken(token, getSessionSecret());
  if (!payload) return null;

  const users = readAuthUsers();
  const stored = users[payload.username];
  if (!stored || stored.id !== payload.sub) return null;
  return toPublicAuthUser(stored);
}

async function requireAuthenticatedUser(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  res.locals.authUser = user;
  next();
}

function requireAdminUser(_req: Request, res: Response, next: NextFunction): void {
  const user = res.locals.authUser as AuthUser | undefined;
  if (!user || user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator access is required.' });
    return;
  }
  next();
}

function requireNonViewerUser(_req: Request, res: Response, next: NextFunction): void {
  const user = res.locals.authUser as AuthUser | undefined;
  if (!user || user.role === 'viewer') {
    res.status(403).json({ error: 'Read-only viewer accounts cannot perform this action.' });
    return;
  }
  next();
}

function extractCandidateHosts(req: http.IncomingMessage): string[] {
  const out: string[] = [];
  const pushHeader = (val: string | string[] | undefined) => {
    if (!val) return;
    const list = Array.isArray(val) ? val : [val];
    for (const item of list) {
      for (const part of item.split(',')) {
        const clean = part.trim().toLowerCase();
        if (clean) out.push(clean);
      }
    }
  };
  pushHeader(req.headers['x-forwarded-host']);
  pushHeader(req.headers.host);
  return out;
}

function verifySameOrigin(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  if (origin) {
    const allowedHosts = extractCandidateHosts(req);
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (allowedHosts.length === 0 || !allowedHosts.includes(originHost)) {
        res.status(403).json({ error: 'Cross-origin request rejected.' });
        return;
      }
    } catch {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
  }
  next();
}

function requireAjaxHeader(req: Request, res: Response, next: NextFunction): void {
  if (req.headers['x-requested-with'] !== 'XMLHttpRequest') {
    res.status(403).json({ error: 'Missing required request header.' });
    return;
  }
  next();
}

const rateBuckets = new Map<string, number[]>();

function checkClientRateLimit(clientKey: string, limitPerMinute = 30): boolean {
  const now = Date.now();
  const windowStart = now - 60_000;
  const recent = (rateBuckets.get(clientKey) || []).filter((ts) => ts > windowStart);
  if (recent.length >= limitPerMinute) {
    rateBuckets.set(clientKey, recent);
    return false;
  }
  recent.push(now);
  rateBuckets.set(clientKey, recent);
  return true;
}

function getClientKey(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  const firstIp = Array.isArray(forwarded)
    ? forwarded[0]
    : typeof forwarded === 'string'
      ? forwarded.split(',')[0]
      : '';
  return (firstIp || req.ip || 'local').trim();
}

function sanitizeText(value: unknown, maxLen = 240): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function resolveChatId(preferredChatId: string, groupField: string): string | null {
  const candidates = [
    preferredChatId,
    CHAT_ID_PATTERN.test(groupField) ? groupField : '',
    sanitizeText(process.env.TELEGRAM_CHAT_ID, 80),
  ];
  for (const candidate of candidates) {
    if (candidate && CHAT_ID_PATTERN.test(candidate)) {
      return candidate;
    }
  }
  return null;
}

async function resolveBotUsername(botToken: string): Promise<string | undefined> {
  const now = Date.now();
  if (botUsernameCache && botUsernameCache.tokenHash === botToken && now < botUsernameCache.expiresAt) {
    return botUsernameCache.username;
  }
  try {
    const meRes = await fetch(
      `${TELEGRAM_API_BASE}/bot${encodeURIComponent(botToken)}/getMe`,
      { signal: AbortSignal.timeout(6000) }
    );
    if (meRes.ok) {
      const meJson = (await meRes.json()) as {
        ok?: boolean;
        result?: { username?: string };
      };
      const username = meJson.ok ? meJson.result?.username : undefined;
      botUsernameCache = { tokenHash: botToken, username, expiresAt: now + 300_000 };
      return username;
    }
  } catch {
    // Ignore transient Telegram API lookup errors
  }
  return undefined;
}

async function callTelegramSendMessage(
  botToken: string,
  chatId: string,
  htmlText: string
): Promise<{ ok: boolean; messageId?: number; description?: string }> {
  const url = `${TELEGRAM_API_BASE}/bot${encodeURIComponent(botToken)}/sendMessage`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: htmlText,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const data = (await response.json()) as {
    ok?: boolean;
    description?: string;
    result?: { message_id?: number };
  };
  if (!response.ok || !data.ok) {
    return {
      ok: false,
      description: data.description || `Telegram API returned HTTP ${response.status}.`,
    };
  }
  return {
    ok: true,
    messageId: data.result?.message_id,
  };
}

interface NotifyBody {
  eventType?: string;
  targetChatId?: string;
  terminalName?: string;
  serialNumber?: string;
  tid?: string;
  mid?: string;
  posType?: string;
  systemName?: string;
  status?: string;
  location?: string;
  serviceType?: string;
  installDate?: string;
  returnDate?: string;
  integratedDate?: string;
  staffId?: string;
  installBy?: string;
  branchCode?: string;
  branchName?: string;
  telegramGroup?: string;
  remarks?: string;
  remainingPendingUat?: number;
  remainingVendorPendingUat?: number;
  totalLiveCount?: number;
}

function buildTelegramMessage(body: NotifyBody): string | null {
  const eventType = sanitizeText(body.eventType, 40);
  const terminalName = escapeHtml(sanitizeText(body.terminalName, 180) || '—');
  const serialNumber = escapeHtml(sanitizeText(body.serialNumber, 80) || '—');
  const tid = escapeHtml(sanitizeText(body.tid, 80) || '—');
  const mid = escapeHtml(sanitizeText(body.mid, 80) || '—');
  const posType = escapeHtml(sanitizeText(body.posType, 80) || '—');
  const systemName = escapeHtml(sanitizeText(body.systemName, 120) || '—');
  const status = escapeHtml(sanitizeText(body.status, 80) || '—');
  const location = escapeHtml(sanitizeText(body.location, 80) || '—');
  const serviceType = escapeHtml(sanitizeText(body.serviceType, 80) || '—');
  const installDate = escapeHtml(sanitizeText(body.installDate, 24) || '—');
  const returnDate = escapeHtml(sanitizeText(body.returnDate, 24) || '—');
  const integratedDate = escapeHtml(sanitizeText(body.integratedDate, 24) || '—');
  const staffId = sanitizeText(body.staffId, 40);
  const installBy = sanitizeText(body.installBy, 120);
  const installerDisplay = escapeHtml(
    staffId && installBy ? `${staffId} — ${installBy}` : installBy || '—'
  );
  const branchCode = escapeHtml(sanitizeText(body.branchCode, 40) || '—');
  const branchName = escapeHtml(sanitizeText(body.branchName, 120) || '—');
  const telegramGroup = escapeHtml(sanitizeText(body.telegramGroup, 120) || '—');
  const remarks = escapeHtml(sanitizeText(body.remarks, 240));

  if (eventType === 'uat_completed') {
    const remainingTotal =
      typeof body.remainingPendingUat === 'number' && Number.isFinite(body.remainingPendingUat)
        ? Math.max(0, Math.floor(body.remainingPendingUat))
        : null;
    const remainingVendor =
      typeof body.remainingVendorPendingUat === 'number' &&
      Number.isFinite(body.remainingVendorPendingUat)
        ? Math.max(0, Math.floor(body.remainingVendorPendingUat))
        : null;

    const lines = [
      '✅ <b>UAT Terminal Completed</b>',
      '━━━━━━━━━━━━━━━━━━',
      `<b>Terminal:</b> ${terminalName}`,
      `<b>Serial Number:</b> <code>${serialNumber}</code>  |  <b>MID:</b> <code>${mid}</code>`,
      `<b>System / Vendor:</b> ${systemName}`,
      `<b>POS Type:</b> ${posType}`,
      `<b>Status:</b> ${status}`,
      `<b>Install Date:</b> ${installDate}  |  <b>Return Date:</b> ${returnDate}`,
      `<b>Install by:</b> ${installerDisplay}`,
      `<b>BRANCH CODE:</b> ${branchCode}`,
      `<b>BRANCHES NAME:</b> ${branchName}`,
      `<b>Telegram Group:</b> ${telegramGroup}`,
    ];
    if (remarks) {
      lines.push(`<b>Remarks:</b> ${remarks}`);
    }
    if (remainingTotal !== null) {
      if (remainingTotal === 0) {
        lines.push('<b>UAT Queue:</b> 🎉 All UAT terminals are completed (0 pending)');
      } else if (remainingVendor === 0 && systemName !== '—') {
        lines.push(
          `<b>UAT Queue:</b> 🎉 All ${systemName} UAT terminals completed (${remainingTotal} total pending)`
        );
      } else {
        lines.push(`<b>Remaining Pending UAT:</b> ${remainingTotal} units`);
      }
    }
    return lines.join('\n');
  }

  if (eventType === 'live_added') {
    const totalLive =
      typeof body.totalLiveCount === 'number' && Number.isFinite(body.totalLiveCount)
        ? Math.max(0, Math.floor(body.totalLiveCount))
        : null;
    const lines = [
      '🚀 <b>New Live Terminal Added</b>',
      '━━━━━━━━━━━━━━━━━━',
      `<b>Outlet Name:</b> ${terminalName}`,
      `<b>TID:</b> <code>${tid}</code>  |  <b>MID:</b> <code>${mid}</code>`,
      `<b>System Company:</b> ${systemName}`,
      `<b>POS Type:</b> ${posType}`,
      `<b>Status:</b> ${status}`,
      `<b>Location:</b> ${location}  |  <b>Service:</b> ${serviceType}`,
      `<b>Integrated Date:</b> ${integratedDate}`,
      `<b>Install by:</b> ${installerDisplay}`,
      `<b>BRANCH CODE:</b> ${branchCode}`,
      `<b>BRANCHES NAME:</b> ${branchName}`,
      `<b>Group Telegram:</b> ${telegramGroup}`,
    ];
    if (remarks) {
      lines.push(`<b>Remark:</b> ${remarks}`);
    }
    if (totalLive !== null) {
      lines.push(`<b>Total Live Terminals:</b> ${totalLive.toLocaleString()}`);
    }
    return lines.join('\n');
  }

  if (eventType === 'uat_promoted_live') {
    const totalLive =
      typeof body.totalLiveCount === 'number' && Number.isFinite(body.totalLiveCount)
        ? Math.max(0, Math.floor(body.totalLiveCount))
        : null;
    const lines = [
      '🚀✅ <b>UAT Completed &amp; Promoted to Live</b>',
      '━━━━━━━━━━━━━━━━━━',
      `<b>Outlet / Terminal:</b> ${terminalName}`,
      `<b>TID:</b> <code>${tid}</code>  |  <b>UAT S/N:</b> <code>${serialNumber}</code>`,
      `<b>MID:</b> <code>${mid}</code>`,
      `<b>System Company:</b> ${systemName}`,
      `<b>POS Type:</b> ${posType}`,
      `<b>Return Date:</b> ${returnDate}  |  <b>Live Date:</b> ${integratedDate}`,
      `<b>Install by:</b> ${installerDisplay}`,
      `<b>BRANCH CODE:</b> ${branchCode}`,
      `<b>BRANCHES NAME:</b> ${branchName}`,
      `<b>Group Telegram:</b> ${telegramGroup}`,
    ];
    if (remarks) {
      lines.push(`<b>Remark:</b> ${remarks}`);
    }
    if (totalLive !== null) {
      lines.push(`<b>Total Live Terminals:</b> ${totalLive.toLocaleString()}`);
    }
    return lines.join('\n');
  }

  return null;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));

  interface PresenceSocketMeta {
    user: AuthUser | null;
    isAlive: boolean;
    lastReactAt: number;
  }

  interface PresenceEntry {
    user: AuthUser;
    emoji: string;
    section: string;
    updatedAt: string;
    httpLastSeenAt: number;
    sockets: Set<WebSocket>;
  }

  interface StoredReaction extends WorkspaceReactionEvent {
    createdAtMs: number;
  }

  const presenceByUserId = new Map<string, PresenceEntry>();
  const socketMeta = new WeakMap<WebSocket, PresenceSocketMeta>();
  let recentReactions: StoredReaction[] = [];

  function pruneExpiredPresence(): boolean {
    const now = Date.now();
    let removed = false;
    for (const [id, entry] of presenceByUserId.entries()) {
      if (entry.sockets.size === 0 && now - entry.httpLastSeenAt > 45_000) {
        presenceByUserId.delete(id);
        removed = true;
      }
    }
    recentReactions = recentReactions.filter((r) => now - r.createdAtMs <= 10_000);
    return removed;
  }

  function getActivePresenceList(): ActiveWorkspaceUser[] {
    pruneExpiredPresence();
    return Array.from(presenceByUserId.values())
      .map((entry) => ({
        id: entry.user.id,
        name: entry.user.name,
        username: entry.user.username,
        role: entry.user.role,
        emoji: entry.emoji,
        section: entry.section,
        updatedAt: entry.updatedAt,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  function getRecentPublicReactions(): WorkspaceReactionEvent[] {
    const now = Date.now();
    recentReactions = recentReactions.filter((r) => now - r.createdAtMs <= 10_000);
    return recentReactions.map(({ createdAtMs: _createdAtMs, ...event }) => event);
  }

  function broadcastPresenceState(): void {
    const payload = JSON.stringify({
      type: 'presence:state',
      users: getActivePresenceList(),
    });
    for (const entry of presenceByUserId.values()) {
      for (const client of entry.sockets) {
        if (client.readyState === WebSocket.OPEN) {
          client.send(payload);
        }
      }
    }
  }

  function broadcastPresenceReaction(event: WorkspaceReactionEvent): void {
    const now = Date.now();
    recentReactions.push({ ...event, createdAtMs: now });
    recentReactions = recentReactions.filter((r) => now - r.createdAtMs <= 10_000).slice(-12);

    const payload = JSON.stringify({
      type: 'presence:reaction',
      reaction: event,
    });
    for (const entry of presenceByUserId.values()) {
      for (const client of entry.sockets) {
        if (client.readyState === WebSocket.OPEN) {
          client.send(payload);
        }
      }
    }
  }

  app.get('/api/auth/session', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const user = await getAuthenticatedUser(req);
    const token = user ? await createSessionToken(user, getSessionSecret()) : undefined;
    res.json({
      authenticated: Boolean(user),
      user,
      ...(token ? { token } : {}),
      provider: 'local_server',
      kvConfigured: false,
    });
  });

  app.post(
    '/api/auth/register',
    verifySameOrigin,
    requireAjaxHeader,
    async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      if (!checkClientRateLimit(`auth-reg:${getClientKey(req)}`, 15)) {
        res.status(429).json({ error: 'Too many account requests. Please wait a minute.' });
        return;
      }

      const body = (req.body || {}) as {
        name?: unknown;
        username?: unknown;
        password?: unknown;
      };
      const name = sanitizeText(body.name, 80);
      const username = normalizeUsername(body.username);
      const password = typeof body.password === 'string' ? body.password : '';

      if (name.length < 2) {
        res.status(400).json({ error: 'Display name must be at least 2 characters.' });
        return;
      }
      if (!isValidUsername(username)) {
        res.status(400).json({
          error: 'Username must be 3–32 characters (letters, numbers, ., _, or -).',
        });
        return;
      }
      if (password.length < 8 || password.length > 128) {
        res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
        return;
      }

      const users = readAuthUsers();
      if (users[username]) {
        res.status(409).json({ error: 'This username is already taken.' });
        return;
      }

      const isFirstUser = Object.keys(users).length === 0;
      const storedUser: StoredAuthUser = {
        id: generateUserId(),
        name,
        username,
        role: isFirstUser ? 'admin' : 'viewer',
        passwordHash: await hashPassword(password),
        createdAt: new Date().toISOString(),
      };
      users[username] = storedUser;
      writeAuthUsers(users);

      const publicUser = toPublicAuthUser(storedUser);
      const token = await createSessionToken(publicUser, getSessionSecret());
      res.setHeader('Set-Cookie', buildSessionCookie(token, isSecureRequest(req)));
      res.status(201).json({
        user: publicUser,
        token,
        provider: 'local_server',
        kvConfigured: false,
      });
    }
  );

  app.post(
    '/api/auth/login',
    verifySameOrigin,
    requireAjaxHeader,
    async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      if (!checkClientRateLimit(`auth-login:${getClientKey(req)}`, 20)) {
        res.status(429).json({ error: 'Too many sign-in attempts. Please wait a minute.' });
        return;
      }

      const body = (req.body || {}) as { username?: unknown; password?: unknown };
      const username = normalizeUsername(body.username);
      const password = typeof body.password === 'string' ? body.password : '';

      if (!isValidUsername(username) || !password) {
        res.status(400).json({ error: 'Username and password are required.' });
        return;
      }

      const users = readAuthUsers();
      const storedUser = users[username];
      if (!storedUser || !(await verifyPassword(password, storedUser.passwordHash))) {
        res.status(401).json({ error: 'Invalid username or password.' });
        return;
      }

      const publicUser = toPublicAuthUser(storedUser);
      const token = await createSessionToken(publicUser, getSessionSecret());
      res.setHeader('Set-Cookie', buildSessionCookie(token, isSecureRequest(req)));
      res.json({
        user: publicUser,
        token,
        provider: 'local_server',
        kvConfigured: false,
      });
    }
  );

  app.post(
    '/api/auth/logout',
    verifySameOrigin,
    requireAjaxHeader,
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Set-Cookie', buildClearSessionCookie(isSecureRequest(req)));
      res.json({ ok: true });
    }
  );

  app.get(
    '/api/auth/users',
    requireAuthenticatedUser,
    requireAdminUser,
    (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const users = Object.values(readAuthUsers())
        .map(toPublicAuthUser)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      res.json({ users });
    }
  );

  app.patch(
    '/api/auth/users/:username/role',
    verifySameOrigin,
    requireAjaxHeader,
    requireAuthenticatedUser,
    requireAdminUser,
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const actingUser = res.locals.authUser as AuthUser;
      const targetUsername = normalizeUsername(req.params.username);
      if (!isValidUsername(targetUsername)) {
        res.status(400).json({ error: 'Invalid target username.' });
        return;
      }

      const nextRole = (req.body as { role?: unknown } | undefined)?.role;
      if (!isValidAuthRole(nextRole)) {
        res.status(400).json({ error: 'Invalid role. Expected admin, operator, or viewer.' });
        return;
      }

      if (targetUsername === actingUser.username && nextRole !== 'admin') {
        res.status(400).json({ error: 'You cannot remove your own administrator access.' });
        return;
      }

      const users = readAuthUsers();
      const target = users[targetUsername];
      if (!target) {
        res.status(404).json({ error: 'User account not found.' });
        return;
      }

      const updated: StoredAuthUser = { ...target, role: nextRole };
      users[targetUsername] = updated;
      writeAuthUsers(users);
      res.json({ user: toPublicAuthUser(updated) });
    }
  );

  app.get('/api/workspace', requireAuthenticatedUser, (_req: Request, res: Response) => {
    res.json({ enabled: false });
  });

  app.get('/api/presence', requireAuthenticatedUser, (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      users: getActivePresenceList(),
      reactions: getRecentPublicReactions(),
    });
  });

  app.post(
    '/api/presence',
    verifySameOrigin,
    requireAuthenticatedUser,
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const authUser = res.locals.authUser as AuthUser;
      const body = (req.body || {}) as {
        section?: unknown;
        emoji?: unknown;
        reactionEmoji?: unknown;
      };
      const now = Date.now();
      const existing = presenceByUserId.get(authUser.id);
      const nextSection = sanitizePresenceSection(body.section ?? existing?.section);
      const nextEmoji =
        body.emoji !== undefined
          ? sanitizePresenceEmoji(body.emoji, authUser.role)
          : existing?.emoji ?? getDefaultRoleEmoji(authUser.role);

      if (existing) {
        existing.user = authUser;
        existing.section = nextSection;
        existing.emoji = nextEmoji;
        existing.updatedAt = new Date(now).toISOString();
        existing.httpLastSeenAt = now;
      } else {
        presenceByUserId.set(authUser.id, {
          user: authUser,
          emoji: nextEmoji,
          section: nextSection,
          updatedAt: new Date(now).toISOString(),
          httpLastSeenAt: now,
          sockets: new Set(),
        });
      }

      const reaction = sanitizeReactionEmoji(body.reactionEmoji);
      if (reaction) {
        broadcastPresenceReaction({
          id: `${authUser.id}-${now}-${Math.random().toString(36).slice(2, 7)}`,
          fromUserId: authUser.id,
          fromName: authUser.name,
          fromUsername: authUser.username,
          fromRole: authUser.role,
          emoji: reaction,
          section: nextSection,
          timestamp: new Date(now).toISOString(),
        });
      }

      broadcastPresenceState();
      res.json({
        users: getActivePresenceList(),
        reactions: getRecentPublicReactions(),
      });
    }
  );

  app.delete(
    '/api/presence',
    verifySameOrigin,
    requireAuthenticatedUser,
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const authUser = res.locals.authUser as AuthUser;
      const existing = presenceByUserId.get(authUser.id);
      if (existing) {
        existing.httpLastSeenAt = 0;
        if (existing.sockets.size === 0) {
          presenceByUserId.delete(authUser.id);
        }
        broadcastPresenceState();
      }
      res.json({
        users: getActivePresenceList(),
        reactions: getRecentPublicReactions(),
      });
    }
  );

  app.get(
    '/api/telegram/status',
    requireAuthenticatedUser,
    async (_req: Request, res: Response) => {
      const botToken = sanitizeText(process.env.TELEGRAM_BOT_TOKEN, 200);
      const defaultChatId = sanitizeText(process.env.TELEGRAM_CHAT_ID, 80);
      const botUsername = botToken ? await resolveBotUsername(botToken) : undefined;

      res.json({
        configured: Boolean(botToken),
        hasDefaultChatId: CHAT_ID_PATTERN.test(defaultChatId),
        ...(botUsername ? { botUsername } : {}),
      });
    }
  );

  app.post(
    '/api/telegram/test',
    verifySameOrigin,
    requireAjaxHeader,
    requireAuthenticatedUser,
    requireNonViewerUser,
    async (req: Request, res: Response) => {
      if (!checkClientRateLimit(getClientKey(req))) {
        res.status(429).json({ error: 'Too many alert requests. Please wait a minute.' });
        return;
      }

      const botToken = sanitizeText(process.env.TELEGRAM_BOT_TOKEN, 200);
      if (!botToken) {
        res.status(503).json({
          error:
            'Telegram Bot Token is not configured on the server. Add TELEGRAM_BOT_TOKEN in Secrets.',
        });
        return;
      }

      const requestedChatId = sanitizeText((req.body as { chatId?: unknown })?.chatId, 80);
      if (requestedChatId && !CHAT_ID_PATTERN.test(requestedChatId)) {
        res.status(400).json({
          error: 'Invalid Chat ID format. Use a numeric group ID (e.g. -1001234567890) or @channel.',
        });
        return;
      }

      const resolvedChatId = resolveChatId(requestedChatId, '');
      if (!resolvedChatId) {
        res.status(400).json({
          error:
            'No Telegram Group Chat ID provided. Enter a Group Chat ID or set TELEGRAM_CHAT_ID in Secrets.',
        });
        return;
      }

      const testMessage = [
        '🔔 <b>POS Operations Telegram Alert Connected</b>',
        '━━━━━━━━━━━━━━━━━━',
        'Test alert verified for <b>UAT Terminal Completed</b> and <b>Live Terminal Added</b> notifications.',
      ].join('\n');

      try {
        const result = await callTelegramSendMessage(botToken, resolvedChatId, testMessage);
        if (!result.ok) {
          res.status(502).json({
            error: result.description || 'Telegram rejected the message. Check that the bot is in the group.',
          });
          return;
        }
        res.json({ ok: true, chatId: resolvedChatId, messageId: result.messageId });
      } catch {
        res.status(502).json({ error: 'Unable to reach Telegram Bot API.' });
      }
    }
  );

  app.post(
    '/api/telegram/notify',
    verifySameOrigin,
    requireAjaxHeader,
    requireAuthenticatedUser,
    requireNonViewerUser,
    async (req: Request, res: Response) => {
      if (!checkClientRateLimit(getClientKey(req))) {
        res.status(429).json({ error: 'Too many alert requests. Please wait a minute.' });
        return;
      }

      const botToken = sanitizeText(process.env.TELEGRAM_BOT_TOKEN, 200);
      if (!botToken) {
        res.status(503).json({
          error: 'TELEGRAM_BOT_TOKEN is not configured in server secrets yet.',
        });
        return;
      }

      const body = (req.body || {}) as NotifyBody;
      const requestedChatId = sanitizeText(body.targetChatId, 80);
      if (requestedChatId && !CHAT_ID_PATTERN.test(requestedChatId)) {
        res.status(400).json({
          error: 'Invalid target Group Chat ID format.',
        });
        return;
      }

      const htmlText = buildTelegramMessage(body);
      if (!htmlText) {
        res.status(400).json({ error: 'Unsupported Telegram alert eventType.' });
        return;
      }

      const groupField = sanitizeText(body.telegramGroup, 120);
      const resolvedChatId = resolveChatId(requestedChatId, groupField);
      if (!resolvedChatId) {
        res.status(400).json({
          error: 'No Telegram Group Chat ID configured for this alert.',
        });
        return;
      }

      try {
        const result = await callTelegramSendMessage(botToken, resolvedChatId, htmlText);
        if (!result.ok) {
          res.status(502).json({
            error: result.description || 'Telegram API rejected the notification.',
          });
          return;
        }
        res.json({ ok: true, chatId: resolvedChatId, messageId: result.messageId });
      } catch {
        res.status(502).json({ error: 'Failed to reach Telegram Bot API.' });
      }
    }
  );

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  function sendJson(ws: WebSocket, payload: unknown): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  async function verifyBearerOrRawToken(rawToken: unknown): Promise<AuthUser | null> {
    if (typeof rawToken !== 'string' || !rawToken.trim()) return null;
    const payload = await verifySessionToken(rawToken.trim(), getSessionSecret());
    if (!payload) return null;
    const users = readAuthUsers();
    const stored = users[payload.username];
    if (!stored || stored.id !== payload.sub) return null;
    return toPublicAuthUser(stored);
  }

  function attachUserToPresence(
    ws: WebSocket,
    user: AuthUser,
    sectionInput?: unknown,
    emojiInput?: unknown
  ): void {
    const meta = socketMeta.get(ws);
    if (meta) {
      meta.user = user;
    }
    const existing = presenceByUserId.get(user.id);
    const nextSection = sanitizePresenceSection(sectionInput ?? existing?.section);
    const nextEmoji =
      emojiInput !== undefined
        ? sanitizePresenceEmoji(emojiInput, user.role)
        : existing?.emoji ?? getDefaultRoleEmoji(user.role);

    if (existing) {
      existing.user = user;
      existing.section = nextSection;
      existing.emoji = nextEmoji;
      existing.updatedAt = new Date().toISOString();
      existing.sockets.add(ws);
    } else {
      presenceByUserId.set(user.id, {
        user,
        emoji: nextEmoji,
        section: nextSection,
        updatedAt: new Date().toISOString(),
        httpLastSeenAt: 0,
        sockets: new Set([ws]),
      });
    }
    broadcastPresenceState();
  }

  function detachSocketFromPresence(ws: WebSocket): void {
    const meta = socketMeta.get(ws);
    const userId = meta?.user?.id;
    if (!userId) return;
    const entry = presenceByUserId.get(userId);
    if (!entry) return;
    entry.sockets.delete(ws);
    if (entry.sockets.size === 0 && Date.now() - entry.httpLastSeenAt > 45_000) {
      presenceByUserId.delete(userId);
    }
    broadcastPresenceState();
  }

  wss.on('connection', (ws: WebSocket, initialUser: AuthUser | null) => {
    socketMeta.set(ws, {
      user: initialUser,
      isAlive: true,
      lastReactAt: 0,
    });

    if (initialUser) {
      attachUserToPresence(ws, initialUser);
    }

    const authTimeout = initialUser
      ? null
      : setTimeout(() => {
          const meta = socketMeta.get(ws);
          if (!meta?.user && ws.readyState === WebSocket.OPEN) {
            ws.close(4001, 'Authentication required');
          }
        }, 6000);

    ws.on('pong', () => {
      const meta = socketMeta.get(ws);
      if (meta) meta.isAlive = true;
    });

    ws.on('message', async (rawData) => {
      const text = typeof rawData === 'string' ? rawData : rawData.toString('utf8');
      if (text.length > 4096) return;

      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(text) as Record<string, unknown>;
      } catch {
        return;
      }

      const meta = socketMeta.get(ws);
      if (!meta) return;

      if (msg.type === 'presence:join') {
        const authedUser =
          meta.user ?? (await verifyBearerOrRawToken(msg.token));
        if (!authedUser) {
          sendJson(ws, { type: 'presence:error', error: 'Unauthorized' });
          ws.close(4001, 'Unauthorized');
          return;
        }
        if (authTimeout) clearTimeout(authTimeout);
        attachUserToPresence(ws, authedUser, msg.section, msg.emoji);
        return;
      }

      if (!meta.user) return;

      if (msg.type === 'presence:update') {
        const entry = presenceByUserId.get(meta.user.id);
        if (!entry) {
          attachUserToPresence(ws, meta.user, msg.section, msg.emoji);
          return;
        }
        let changed = false;
        if (msg.section !== undefined) {
          const nextSection = sanitizePresenceSection(msg.section);
          if (entry.section !== nextSection) {
            entry.section = nextSection;
            changed = true;
          }
        }
        if (msg.emoji !== undefined) {
          const nextEmoji = sanitizePresenceEmoji(msg.emoji, meta.user.role);
          if (entry.emoji !== nextEmoji) {
            entry.emoji = nextEmoji;
            changed = true;
          }
        }
        if (changed) {
          entry.updatedAt = new Date().toISOString();
          broadcastPresenceState();
        }
        return;
      }

      if (msg.type === 'presence:react') {
        const now = Date.now();
        if (now - meta.lastReactAt < 350) return;
        const reactionEmoji = sanitizeReactionEmoji(msg.emoji);
        if (!reactionEmoji) return;
        meta.lastReactAt = now;
        const entry = presenceByUserId.get(meta.user.id);
        broadcastPresenceReaction({
          id: `${meta.user.id}-${now}-${Math.random().toString(36).slice(2, 7)}`,
          fromUserId: meta.user.id,
          fromName: meta.user.name,
          fromUsername: meta.user.username,
          fromRole: meta.user.role,
          emoji: reactionEmoji,
          section: entry?.section ?? 'dashboard',
          timestamp: new Date(now).toISOString(),
        });
      }
    });

    ws.on('close', () => {
      if (authTimeout) clearTimeout(authTimeout);
      detachSocketFromPresence(ws);
    });

    ws.on('error', () => {
      if (authTimeout) clearTimeout(authTimeout);
      detachSocketFromPresence(ws);
    });
  });

  const heartbeatInterval = setInterval(() => {
    for (const entry of presenceByUserId.values()) {
      for (const client of entry.sockets) {
        const meta = socketMeta.get(client);
        if (!meta || !meta.isAlive) {
          client.terminate();
          continue;
        }
        meta.isAlive = false;
        client.ping();
      }
    }
    if (pruneExpiredPresence()) {
      broadcastPresenceState();
    }
  }, 25_000);
  heartbeatInterval.unref?.();

  httpServer.on('upgrade', (req, socket, head) => {
    const candidateHosts = extractCandidateHosts(req);
    const baseHost = candidateHosts[0] || 'localhost';
    let pathname = '/';
    try {
      pathname = new URL(req.url || '/', `http://${baseHost}`).pathname;
    } catch {
      socket.destroy();
      return;
    }

    if (pathname !== '/api/presence/ws' && pathname !== '/ws/presence') {
      socket.destroy();
      return;
    }

    const origin = req.headers.origin;
    if (origin) {
      try {
        const originHost = new URL(origin).host.toLowerCase();
        const hasInternalOnlyHost =
          candidateHosts.length === 1 &&
          (candidateHosts[0].startsWith('localhost:') ||
            candidateHosts[0].startsWith('127.0.0.1:') ||
            candidateHosts[0].startsWith('0.0.0.0:'));
        if (!hasInternalOnlyHost && candidateHosts.length > 0 && !candidateHosts.includes(originHost)) {
          socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
          socket.destroy();
          return;
        }
      } catch {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
    }

    void getAuthenticatedUser(req as Request).then((user) => {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, user);
      });
    });
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();

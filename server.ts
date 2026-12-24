import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import type { AuthUser, StoredAuthUser } from './shared/authCrypto.ts';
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

function extractCandidateHosts(req: Request): string[] {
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

async function callTelegramSendDocument(
  botToken: string,
  chatId: string,
  pdfBytes: Buffer,
  filename: string,
  caption: string
): Promise<{ ok: boolean; messageId?: number; description?: string }> {
  const url = `${TELEGRAM_API_BASE}/bot${encodeURIComponent(botToken)}/sendDocument`;
  const form = new FormData();
  form.append('chat_id', chatId);
  form.append(
    'document',
    new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' }),
    filename
  );
  if (caption) {
    form.append('caption', caption);
  }
  const response = await fetch(url, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(45_000),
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

function sanitizePdfUploadFilename(raw: unknown): string {
  const cleaned = typeof raw === 'string'
    ? raw
        .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '-')
        .replace(/\s+/g, '_')
        .replace(/-+/g, '-')
        .trim()
        .slice(0, 80)
    : '';
  const base = cleaned || 'Scanned_Document';
  return base.toLowerCase().endsWith('.pdf') ? base : `${base}.pdf`;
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
  const defaultJsonParser = express.json({ limit: '64kb' });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path === '/api/scan/extract' || req.path === '/api/telegram/send-document') {
      next();
      return;
    }
    defaultJsonParser(req, res, next);
  });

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

  app.post(
    '/api/telegram/send-document',
    express.json({ limit: '28mb' }),
    verifySameOrigin,
    requireAjaxHeader,
    requireAuthenticatedUser,
    requireNonViewerUser,
    async (req: Request, res: Response) => {
      if (!checkClientRateLimit(getClientKey(req))) {
        res.status(429).json({ error: 'Too many Telegram requests. Please wait a minute.' });
        return;
      }

      const botToken = sanitizeText(process.env.TELEGRAM_BOT_TOKEN, 200);
      if (!botToken) {
        res.status(503).json({
          error:
            'Telegram Bot Token is not configured on the server. Add TELEGRAM_BOT_TOKEN in Settings > Secrets.',
        });
        return;
      }

      const body = (req.body || {}) as {
        pdfBase64?: unknown;
        filename?: unknown;
        chatId?: unknown;
        caption?: unknown;
      };

      const requestedChatId = sanitizeText(body.chatId, 80);
      if (requestedChatId && !CHAT_ID_PATTERN.test(requestedChatId)) {
        res.status(400).json({
          error:
            'Invalid Telegram Chat ID format. Use a numeric group ID (e.g. -1001234567890) or @channel.',
        });
        return;
      }

      const resolvedChatId = resolveChatId(requestedChatId, '');
      if (!resolvedChatId) {
        res.status(400).json({
          error:
            'No Telegram Group Chat ID provided. Enter a Group Chat ID or set TELEGRAM_CHAT_ID in Settings > Secrets.',
        });
        return;
      }

      const rawBase64 = typeof body.pdfBase64 === 'string' ? body.pdfBase64.replace(/\s+/g, '') : '';
      if (!rawBase64 || !/^[A-Za-z0-9+/=]+$/.test(rawBase64)) {
        res.status(400).json({ error: 'Invalid PDF document payload.' });
        return;
      }

      const pdfBytes = Buffer.from(rawBase64, 'base64');
      if (pdfBytes.length < 100 || pdfBytes.length > 20 * 1024 * 1024) {
        res.status(400).json({
          error: 'PDF file size is invalid or exceeds the 20 MB upload limit.',
        });
        return;
      }
      if (pdfBytes.subarray(0, 5).toString('ascii') !== '%PDF-') {
        res.status(400).json({ error: 'Only valid PDF documents can be sent to Telegram.' });
        return;
      }

      const filename = sanitizePdfUploadFilename(body.filename);
      const caption =
        typeof body.caption === 'string'
          ? body.caption.replace(/\u0000/g, '').trim().slice(0, 1024)
          : '';

      try {
        const result = await callTelegramSendDocument(
          botToken,
          resolvedChatId,
          pdfBytes,
          filename,
          caption
        );
        if (!result.ok) {
          res.status(502).json({
            error:
              result.description ||
              'Telegram rejected the PDF. Check that the bot is in the group.',
          });
          return;
        }
        res.json({ ok: true, chatId: resolvedChatId, messageId: result.messageId, filename });
      } catch {
        res.status(502).json({ error: 'Unable to reach Telegram Bot API.' });
      }
    }
  );

  app.post(
    '/api/scan/extract',
    express.json({ limit: '8mb' }),
    verifySameOrigin,
    requireAjaxHeader,
    requireAuthenticatedUser,
    async (req: Request, res: Response) => {
      if (!checkClientRateLimit(getClientKey(req))) {
        res.status(429).json({ error: 'Too many scan requests. Please wait a minute.' });
        return;
      }

      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        res.status(503).json({
          error:
            'Document text extraction is not configured on this server yet. Add GEMINI_API_KEY in Settings > Secrets.',
        });
        return;
      }

      const body = (req.body || {}) as { imageDataUrl?: unknown; pageCount?: unknown };
      const rawDataUrl = typeof body.imageDataUrl === 'string' ? body.imageDataUrl.trim() : '';
      const dataUrlMatch = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(
        rawDataUrl
      );
      if (!dataUrlMatch) {
        res.status(400).json({ error: 'Please provide a valid scanned JPEG, PNG, or WebP image.' });
        return;
      }

      const rawMime = dataUrlMatch[1].toLowerCase();
      const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
      const base64Data = dataUrlMatch[2].replace(/\s+/g, '');
      if (base64Data.length < 100 || base64Data.length > 7_500_000) {
        res.status(400).json({ error: 'Scanned image size is invalid or exceeds the 5 MB limit.' });
        return;
      }

      try {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });

        const interaction = await ai.interactions.create({
          model: 'gemini-helium',
          system_instruction:
            'You are a precise OCR and document extraction assistant for POS field operations. Read all visible text accurately and identify POS fields when present (Merchant Outlet name, MID, TID, Serial Number, and Date). Return empty strings for fields that do not appear in the document. Do not fabricate values.',
          input: [
            {
              type: 'image',
              mime_type: mimeType,
              data: base64Data,
            },
            {
              type: 'text',
              text: 'Extract all readable text from this scanned document along with its document type, a short 1-2 sentence summary, and any visible POS details (merchantOutlet, mid, tid, serialNumber, date).',
            },
          ],
          generation_config: { thinking_level: 'low' },
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                documentType: {
                  type: 'string',
                  description:
                    'Short label such as POS Install Form, Merchant Agreement, Receipt, Delivery Note, ID Document, or Document.',
                },
                fullText: {
                  type: 'string',
                  description: 'Complete transcribed text preserving line breaks where helpful.',
                },
                summary: {
                  type: 'string',
                  description: 'Concise 1-2 sentence summary of the scanned document.',
                },
                merchantOutlet: {
                  type: 'string',
                  description: 'Merchant or outlet name if printed on the document, otherwise empty string.',
                },
                mid: {
                  type: 'string',
                  description: 'Merchant ID (MID) if visible, otherwise empty string.',
                },
                tid: {
                  type: 'string',
                  description: 'Terminal ID (TID) if visible, otherwise empty string.',
                },
                serialNumber: {
                  type: 'string',
                  description: 'POS terminal serial number (S/N) if visible, otherwise empty string.',
                },
                date: {
                  type: 'string',
                  description: 'Primary document date if visible, otherwise empty string.',
                },
              },
              required: ['documentType', 'fullText', 'summary'],
            },
          },
        });

        const rawJson = interaction.output_text?.trim();
        if (!rawJson) {
          res.status(502).json({ error: 'No text output was returned for this document.' });
          return;
        }

        const parsed = JSON.parse(rawJson) as {
          documentType?: string;
          fullText?: string;
          summary?: string;
          merchantOutlet?: string;
          mid?: string;
          tid?: string;
          serialNumber?: string;
          date?: string;
        };

        res.json({
          documentType: sanitizeText(parsed.documentType || 'Document', 80),
          fullText: typeof parsed.fullText === 'string' ? parsed.fullText.slice(0, 40000) : '',
          summary: sanitizeText(parsed.summary || '', 400),
          merchantOutlet: sanitizeText(parsed.merchantOutlet || '', 160),
          mid: sanitizeText(parsed.mid || '', 80),
          tid: sanitizeText(parsed.tid || '', 80),
          serialNumber: sanitizeText(parsed.serialNumber || '', 80),
          date: sanitizeText(parsed.date || '', 60),
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to extract text from document.';
        const status = /429|RESOURCE_EXHAUSTED/i.test(message)
          ? 429
          : /403|PERMISSION_DENIED|API_KEY_INVALID/i.test(message)
            ? 502
            : 502;
        res.status(status).json({
          error:
            status === 429
              ? 'Extraction quota reached. Please try again shortly.'
              : 'Unable to extract text right now. Check the document image or API key in Settings > Secrets.',
        });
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();

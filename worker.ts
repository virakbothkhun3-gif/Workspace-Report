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

interface AssetsFetcher {
  fetch(request: Request): Promise<Response>;
}

interface KVNamespaceLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  list?: (options?: {
    prefix?: string;
    cursor?: string;
  }) => Promise<{
    keys: Array<{ name: string }>;
    list_complete?: boolean;
    cursor?: string;
  }>;
}

export interface Env {
  ASSETS?: AssetsFetcher;
  WORKSPACE_KV?: KVNamespaceLike;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  SESSION_SECRET?: string;
}

const TELEGRAM_API_BASE = 'https://api.telegram.org';
const CHAT_ID_PATTERN = /^(?:-\d{5,20}|\d{5,20}|@[a-zA-Z0-9_]{5,64})$/;
const WORKSPACE_KV_KEY = 'pos_workspace_v1';
const AUTH_SIGNING_KEY_KV = 'auth_signing_key_v1';
const AUTH_META_KV = 'auth_meta_v1';
const AUTH_DIRECTORY_KV = 'auth_usernames_v1';
const AUTH_USER_PREFIX = 'auth_user:';

const rateBuckets = new Map<string, number[]>();
let fallbackWorkerSigningSecret: string | null = null;

function jsonResponse(
  payload: unknown,
  status = 200,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function isSecureRequest(request: Request): boolean {
  try {
    const url = new URL(request.url);
    return url.protocol === 'https:' || request.headers.get('x-forwarded-proto') === 'https';
  } catch {
    return request.headers.get('x-forwarded-proto') === 'https';
  }
}

async function resolveSessionSecret(env: Env): Promise<string> {
  const configured = sanitizeText(env.SESSION_SECRET, 256);
  if (configured.length >= 16) {
    return configured;
  }
  if (env.WORKSPACE_KV) {
    const existing = await env.WORKSPACE_KV.get(AUTH_SIGNING_KEY_KV);
    if (existing && existing.length >= 32) {
      return existing;
    }
    const generated = generateRandomSecretHex(32);
    await env.WORKSPACE_KV.put(AUTH_SIGNING_KEY_KV, generated);
    return generated;
  }
  if (!fallbackWorkerSigningSecret) {
    fallbackWorkerSigningSecret = generateRandomSecretHex(32);
  }
  return fallbackWorkerSigningSecret;
}

async function getAuthenticatedUser(request: Request, env: Env): Promise<AuthUser | null> {
  const token = extractAuthToken(
    request.headers.get('authorization'),
    request.headers.get('cookie')
  );
  if (!token) return null;
  const secret = await resolveSessionSecret(env);
  const payload = await verifySessionToken(token, secret);
  if (!payload) return null;

  if (env.WORKSPACE_KV) {
    const rawUser = await env.WORKSPACE_KV.get(`${AUTH_USER_PREFIX}${payload.username}`);
    if (!rawUser) return null;
    try {
      const parsed = JSON.parse(rawUser) as StoredAuthUser;
      if (parsed.id !== payload.sub) return null;
      return toPublicAuthUser(parsed);
    } catch {
      return null;
    }
  }

  return {
    id: payload.sub,
    name: payload.name,
    username: payload.username,
    role: payload.role,
    createdAt: new Date(payload.iat).toISOString(),
  };
}

async function listAllAuthUsers(kv: KVNamespaceLike): Promise<AuthUser[]> {
  const keyNames = new Set<string>();
  if (typeof kv.list === 'function') {
    let cursor: string | undefined;
    for (let page = 0; page < 20; page += 1) {
      const res = await kv.list({ prefix: AUTH_USER_PREFIX, cursor });
      for (const entry of res.keys ?? []) {
        if (entry.name.startsWith(AUTH_USER_PREFIX)) {
          keyNames.add(entry.name);
        }
      }
      if (res.list_complete !== false || !res.cursor) break;
      cursor = res.cursor;
    }
  }

  try {
    const dirRaw = await kv.get(AUTH_DIRECTORY_KV);
    if (dirRaw) {
      const parsed = JSON.parse(dirRaw) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          const uname = normalizeUsername(item);
          if (uname) keyNames.add(`${AUTH_USER_PREFIX}${uname}`);
        }
      }
    }
  } catch {
    // Ignore directory parse errors
  }

  const users: AuthUser[] = [];
  for (const key of keyNames) {
    try {
      const raw = await kv.get(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as StoredAuthUser;
      if (parsed && typeof parsed.username === 'string') {
        users.push(toPublicAuthUser(parsed));
      }
    } catch {
      // Skip malformed user entry
    }
  }
  return users.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

function verifySameOrigin(request: Request): Response | null {
  const origin = request.headers.get('origin');
  if (origin) {
    const rawHost = request.headers.get('x-forwarded-host') || request.headers.get('host');
    const expectedHost = rawHost?.split(',')[0]?.trim() || new URL(request.url).host;
    try {
      const originHost = new URL(origin).host;
      if (!expectedHost || originHost !== expectedHost) {
        return jsonResponse({ error: 'Cross-origin request rejected.' }, 403);
      }
    } catch {
      return jsonResponse({ error: 'Invalid request origin.' }, 403);
    }
  }
  return null;
}

function requireAjaxHeader(request: Request): Response | null {
  if (request.headers.get('x-requested-with') !== 'XMLHttpRequest') {
    return jsonResponse({ error: 'Missing required request header.' }, 403);
  }
  return null;
}

function checkRateLimit(clientKey: string, limitPerMinute = 30): boolean {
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

function sanitizeText(value: unknown, maxLen = 240): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function resolveChatId(
  preferredChatId: string,
  groupField: string,
  defaultEnvChatId: string
): string | null {
  const candidates = [
    preferredChatId,
    CHAT_ID_PATTERN.test(groupField) ? groupField : '',
    sanitizeText(defaultEnvChatId, 80),
  ];
  for (const candidate of candidates) {
    if (candidate && CHAT_ID_PATTERN.test(candidate)) {
      return candidate;
    }
  }
  return null;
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
  pdfBytes: Uint8Array,
  filename: string,
  caption: string
): Promise<{ ok: boolean; messageId?: number; description?: string }> {
  const url = `${TELEGRAM_API_BASE}/bot${encodeURIComponent(botToken)}/sendDocument`;
  const form = new FormData();
  form.append('chat_id', chatId);
  const safeBuffer = pdfBytes.buffer.slice(
    pdfBytes.byteOffset,
    pdfBytes.byteOffset + pdfBytes.byteLength
  ) as ArrayBuffer;
  form.append('document', new Blob([safeBuffer], { type: 'application/pdf' }), filename);
  if (caption) {
    form.append('caption', caption);
  }
  const response = await fetch(url, {
    method: 'POST',
    body: form,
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

function decodeBase64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const clientIp =
      request.headers.get('cf-connecting-ip') ||
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      'cf-client';

    if (url.pathname === '/api/auth/session' && request.method === 'GET') {
      const user = await getAuthenticatedUser(request, env);
      const token = user
        ? await createSessionToken(user, await resolveSessionSecret(env))
        : undefined;
      return jsonResponse({
        authenticated: Boolean(user),
        user,
        ...(token ? { token } : {}),
        provider: env.WORKSPACE_KV ? 'cloudflare_kv' : 'unconfigured',
        kvConfigured: Boolean(env.WORKSPACE_KV),
      });
    }

    if (url.pathname === '/api/auth/register' && request.method === 'POST') {
      const originErr = verifySameOrigin(request);
      if (originErr) return originErr;
      const headerErr = requireAjaxHeader(request);
      if (headerErr) return headerErr;
      if (!checkRateLimit(`auth-reg:${clientIp}`, 15)) {
        return jsonResponse({ error: 'Too many account requests. Please wait a minute.' }, 429);
      }
      if (!env.WORKSPACE_KV) {
        return jsonResponse(
          {
            error:
              'Cloudflare WORKSPACE_KV binding is not configured. Bind WORKSPACE_KV in wrangler.jsonc to store workspace accounts.',
          },
          503
        );
      }

      const body = (await request.json().catch(() => ({}))) as {
        name?: unknown;
        username?: unknown;
        password?: unknown;
      };
      const name = sanitizeText(body.name, 80);
      const username = normalizeUsername(body.username);
      const password = typeof body.password === 'string' ? body.password : '';

      if (name.length < 2) {
        return jsonResponse({ error: 'Display name must be at least 2 characters.' }, 400);
      }
      if (!isValidUsername(username)) {
        return jsonResponse(
          { error: 'Username must be 3–32 characters (letters, numbers, ., _, or -).' },
          400
        );
      }
      if (password.length < 8 || password.length > 128) {
        return jsonResponse(
          { error: 'Password must be between 8 and 128 characters.' },
          400
        );
      }

      const existing = await env.WORKSPACE_KV.get(`${AUTH_USER_PREFIX}${username}`);
      if (existing) {
        return jsonResponse({ error: 'This username is already taken.' }, 409);
      }

      let currentUserCount = 0;
      try {
        const metaRaw = await env.WORKSPACE_KV.get(AUTH_META_KV);
        if (metaRaw) {
          const meta = JSON.parse(metaRaw) as { userCount?: number };
          if (typeof meta.userCount === 'number' && Number.isFinite(meta.userCount)) {
            currentUserCount = meta.userCount;
          }
        }
      } catch {
        currentUserCount = 0;
      }

      const storedUser: StoredAuthUser = {
        id: generateUserId(),
        name,
        username,
        role: currentUserCount === 0 ? 'admin' : 'viewer',
        passwordHash: await hashPassword(password),
        createdAt: new Date().toISOString(),
      };

      await env.WORKSPACE_KV.put(`${AUTH_USER_PREFIX}${username}`, JSON.stringify(storedUser));
      await env.WORKSPACE_KV.put(
        AUTH_META_KV,
        JSON.stringify({ userCount: currentUserCount + 1 })
      );
      try {
        const dirRaw = await env.WORKSPACE_KV.get(AUTH_DIRECTORY_KV);
        const existingDir = dirRaw ? (JSON.parse(dirRaw) as unknown) : [];
        const dirSet = new Set<string>(
          Array.isArray(existingDir)
            ? existingDir.map((u) => normalizeUsername(u)).filter(Boolean)
            : []
        );
        dirSet.add(username);
        await env.WORKSPACE_KV.put(AUTH_DIRECTORY_KV, JSON.stringify(Array.from(dirSet)));
      } catch {
        // Non-fatal if directory index fails
      }

      const publicUser = toPublicAuthUser(storedUser);
      const secret = await resolveSessionSecret(env);
      const token = await createSessionToken(publicUser, secret);
      return jsonResponse(
        { user: publicUser, token, provider: 'cloudflare_kv', kvConfigured: true },
        201,
        { 'Set-Cookie': buildSessionCookie(token, isSecureRequest(request)) }
      );
    }

    if (url.pathname === '/api/auth/login' && request.method === 'POST') {
      const originErr = verifySameOrigin(request);
      if (originErr) return originErr;
      const headerErr = requireAjaxHeader(request);
      if (headerErr) return headerErr;
      if (!checkRateLimit(`auth-login:${clientIp}`, 20)) {
        return jsonResponse({ error: 'Too many sign-in attempts. Please wait a minute.' }, 429);
      }
      if (!env.WORKSPACE_KV) {
        return jsonResponse(
          {
            error:
              'Cloudflare WORKSPACE_KV binding is not configured. Bind WORKSPACE_KV in wrangler.jsonc to sign in.',
          },
          503
        );
      }

      const body = (await request.json().catch(() => ({}))) as {
        username?: unknown;
        password?: unknown;
      };
      const username = normalizeUsername(body.username);
      const password = typeof body.password === 'string' ? body.password : '';

      if (!isValidUsername(username) || !password) {
        return jsonResponse({ error: 'Username and password are required.' }, 400);
      }

      const rawUser = await env.WORKSPACE_KV.get(`${AUTH_USER_PREFIX}${username}`);
      if (!rawUser) {
        return jsonResponse({ error: 'Invalid username or password.' }, 401);
      }

      let storedUser: StoredAuthUser;
      try {
        storedUser = JSON.parse(rawUser) as StoredAuthUser;
      } catch {
        return jsonResponse({ error: 'Stored account record is invalid.' }, 500);
      }

      const passwordOk = await verifyPassword(password, storedUser.passwordHash);
      if (!passwordOk) {
        return jsonResponse({ error: 'Invalid username or password.' }, 401);
      }

      const publicUser = toPublicAuthUser(storedUser);
      const secret = await resolveSessionSecret(env);
      const token = await createSessionToken(publicUser, secret);
      return jsonResponse(
        { user: publicUser, token, provider: 'cloudflare_kv', kvConfigured: true },
        200,
        { 'Set-Cookie': buildSessionCookie(token, isSecureRequest(request)) }
      );
    }

    if (url.pathname === '/api/auth/logout' && request.method === 'POST') {
      const originErr = verifySameOrigin(request);
      if (originErr) return originErr;
      const headerErr = requireAjaxHeader(request);
      if (headerErr) return headerErr;
      return jsonResponse({ ok: true }, 200, {
        'Set-Cookie': buildClearSessionCookie(isSecureRequest(request)),
      });
    }

    if (url.pathname === '/api/auth/users' && request.method === 'GET') {
      const authUser = await getAuthenticatedUser(request, env);
      if (!authUser) {
        return jsonResponse({ error: 'Authentication required. Please sign in.' }, 401);
      }
      if (authUser.role !== 'admin') {
        return jsonResponse({ error: 'Administrator access is required.' }, 403);
      }
      if (!env.WORKSPACE_KV) {
        return jsonResponse({ error: 'Cloudflare WORKSPACE_KV binding is not configured.' }, 503);
      }
      const users = await listAllAuthUsers(env.WORKSPACE_KV);
      return jsonResponse({ users });
    }

    const roleUpdateMatch = url.pathname.match(/^\/api\/auth\/users\/([^/]+)\/role$/);
    if (roleUpdateMatch && request.method === 'PATCH') {
      const originErr = verifySameOrigin(request);
      if (originErr) return originErr;
      const headerErr = requireAjaxHeader(request);
      if (headerErr) return headerErr;
      const authUser = await getAuthenticatedUser(request, env);
      if (!authUser) {
        return jsonResponse({ error: 'Authentication required. Please sign in.' }, 401);
      }
      if (authUser.role !== 'admin') {
        return jsonResponse({ error: 'Administrator access is required.' }, 403);
      }
      if (!env.WORKSPACE_KV) {
        return jsonResponse({ error: 'Cloudflare WORKSPACE_KV binding is not configured.' }, 503);
      }

      let decodedTarget = '';
      try {
        decodedTarget = decodeURIComponent(roleUpdateMatch[1]);
      } catch {
        return jsonResponse({ error: 'Invalid target username.' }, 400);
      }
      const targetUsername = normalizeUsername(decodedTarget);
      if (!isValidUsername(targetUsername)) {
        return jsonResponse({ error: 'Invalid target username.' }, 400);
      }

      const body = (await request.json().catch(() => ({}))) as { role?: unknown };
      if (!isValidAuthRole(body.role)) {
        return jsonResponse(
          { error: 'Invalid role. Expected admin, operator, or viewer.' },
          400
        );
      }

      if (targetUsername === authUser.username && body.role !== 'admin') {
        return jsonResponse(
          { error: 'You cannot remove your own administrator access.' },
          400
        );
      }

      const rawTarget = await env.WORKSPACE_KV.get(`${AUTH_USER_PREFIX}${targetUsername}`);
      if (!rawTarget) {
        return jsonResponse({ error: 'User account not found.' }, 404);
      }

      let parsedTarget: StoredAuthUser;
      try {
        parsedTarget = JSON.parse(rawTarget) as StoredAuthUser;
      } catch {
        return jsonResponse({ error: 'Stored user record is invalid.' }, 500);
      }

      const updatedTarget: StoredAuthUser = { ...parsedTarget, role: body.role };
      await env.WORKSPACE_KV.put(
        `${AUTH_USER_PREFIX}${targetUsername}`,
        JSON.stringify(updatedTarget)
      );
      return jsonResponse({ user: toPublicAuthUser(updatedTarget) });
    }

    if (url.pathname === '/api/workspace') {
      const authUser = await getAuthenticatedUser(request, env);
      if (!authUser) {
        return jsonResponse({ error: 'Authentication required. Please sign in.' }, 401);
      }

      if (request.method === 'GET') {
        if (!env.WORKSPACE_KV) {
          return jsonResponse({ enabled: false });
        }
        try {
          const raw = await env.WORKSPACE_KV.get(WORKSPACE_KV_KEY);
          const workspace = raw ? (JSON.parse(raw) as unknown) : null;
          return jsonResponse({ enabled: true, workspace });
        } catch {
          return jsonResponse({ enabled: true, workspace: null });
        }
      }

      if (request.method === 'PUT') {
        const originErr = verifySameOrigin(request);
        if (originErr) return originErr;
        const headerErr = requireAjaxHeader(request);
        if (headerErr) return headerErr;
        if (authUser.role === 'viewer') {
          return jsonResponse(
            { error: 'Read-only viewer accounts cannot modify workspace data.' },
            403
          );
        }
        if (!env.WORKSPACE_KV) {
          return jsonResponse({ error: 'Cloudflare WORKSPACE_KV binding is not configured.' }, 503);
        }
        try {
          const body = (await request.json()) as { workspace?: Record<string, unknown> };
          const ws = body?.workspace;
          if (
            !ws ||
            !Array.isArray(ws.uatTerminals) ||
            !Array.isArray(ws.liveTerminals) ||
            !Array.isArray(ws.vendors) ||
            typeof ws.masterLists !== 'object'
          ) {
            return jsonResponse({ error: 'Invalid workspace payload.' }, 400);
          }
          await env.WORKSPACE_KV.put(WORKSPACE_KV_KEY, JSON.stringify(ws));
          return jsonResponse({ ok: true, updatedBy: authUser.username });
        } catch (err) {
          const detail = err instanceof Error ? err.message : '';
          const isQuotaError = /429|limit|quota|too many requests/i.test(detail);
          return jsonResponse(
            {
              error: isQuotaError
                ? 'Cloudflare KV daily write limit (1,000 writes/day) reached. Redeploy the updated app and wait until 00:00 UTC for the daily reset, or upgrade your Cloudflare plan.'
                : 'Failed to save workspace to Cloudflare KV.',
            },
            isQuotaError ? 429 : 500
          );
        }
      }
    }

    if (url.pathname === '/api/telegram/status' && request.method === 'GET') {
      const authUser = await getAuthenticatedUser(request, env);
      if (!authUser) {
        return jsonResponse({ error: 'Authentication required. Please sign in.' }, 401);
      }

      const botToken = sanitizeText(env.TELEGRAM_BOT_TOKEN, 200);
      const defaultChatId = sanitizeText(env.TELEGRAM_CHAT_ID, 80);
      let botUsername: string | undefined;

      if (botToken) {
        try {
          const meRes = await fetch(
            `${TELEGRAM_API_BASE}/bot${encodeURIComponent(botToken)}/getMe`
          );
          if (meRes.ok) {
            const meJson = (await meRes.json()) as {
              ok?: boolean;
              result?: { username?: string };
            };
            if (meJson.ok && meJson.result?.username) {
              botUsername = meJson.result.username;
            }
          }
        } catch {
          // Return status without botUsername on lookup failure
        }
      }

      return jsonResponse({
        configured: Boolean(botToken),
        hasDefaultChatId: CHAT_ID_PATTERN.test(defaultChatId),
        ...(botUsername ? { botUsername } : {}),
      });
    }

    if (url.pathname === '/api/telegram/test' && request.method === 'POST') {
      const originErr = verifySameOrigin(request);
      if (originErr) return originErr;
      const headerErr = requireAjaxHeader(request);
      if (headerErr) return headerErr;
      const authUser = await getAuthenticatedUser(request, env);
      if (!authUser) {
        return jsonResponse({ error: 'Authentication required. Please sign in.' }, 401);
      }
      if (authUser.role === 'viewer') {
        return jsonResponse(
          { error: 'Read-only viewer accounts cannot send Telegram alerts.' },
          403
        );
      }
      if (!checkRateLimit(clientIp)) {
        return jsonResponse({ error: 'Too many alert requests. Please wait a minute.' }, 429);
      }

      const botToken = sanitizeText(env.TELEGRAM_BOT_TOKEN, 200);
      if (!botToken) {
        return jsonResponse(
          { error: 'TELEGRAM_BOT_TOKEN is not configured in Cloudflare Worker Secrets.' },
          503
        );
      }

      const body = (await request.json().catch(() => ({}))) as { chatId?: unknown };
      const requestedChatId = sanitizeText(body.chatId, 80);
      if (requestedChatId && !CHAT_ID_PATTERN.test(requestedChatId)) {
        return jsonResponse(
          {
            error:
              'Invalid Chat ID format. Use a numeric group ID (e.g. -1001234567890) or @channel.',
          },
          400
        );
      }

      const resolvedChatId = resolveChatId(requestedChatId, '', env.TELEGRAM_CHAT_ID || '');
      if (!resolvedChatId) {
        return jsonResponse(
          {
            error:
              'No Telegram Group Chat ID provided. Enter a Group Chat ID or set TELEGRAM_CHAT_ID in Cloudflare Secrets.',
          },
          400
        );
      }

      const testMessage = [
        '🔔 <b>POS Operations Telegram Alert Connected</b>',
        '━━━━━━━━━━━━━━━━━━',
        'Test alert verified for <b>UAT Terminal Completed</b> and <b>Live Terminal Added</b> notifications.',
      ].join('\n');

      try {
        const result = await callTelegramSendMessage(botToken, resolvedChatId, testMessage);
        if (!result.ok) {
          return jsonResponse(
            {
              error:
                result.description || 'Telegram rejected the message. Check that the bot is in the group.',
            },
            502
          );
        }
        return jsonResponse({ ok: true, chatId: resolvedChatId, messageId: result.messageId });
      } catch {
        return jsonResponse({ error: 'Unable to reach Telegram Bot API.' }, 502);
      }
    }

    if (url.pathname === '/api/telegram/notify' && request.method === 'POST') {
      const originErr = verifySameOrigin(request);
      if (originErr) return originErr;
      const headerErr = requireAjaxHeader(request);
      if (headerErr) return headerErr;
      const authUser = await getAuthenticatedUser(request, env);
      if (!authUser) {
        return jsonResponse({ error: 'Authentication required. Please sign in.' }, 401);
      }
      if (authUser.role === 'viewer') {
        return jsonResponse(
          { error: 'Read-only viewer accounts cannot send Telegram alerts.' },
          403
        );
      }
      if (!checkRateLimit(clientIp)) {
        return jsonResponse({ error: 'Too many alert requests. Please wait a minute.' }, 429);
      }

      const botToken = sanitizeText(env.TELEGRAM_BOT_TOKEN, 200);
      if (!botToken) {
        return jsonResponse(
          { error: 'TELEGRAM_BOT_TOKEN is not configured in Cloudflare Worker Secrets.' },
          503
        );
      }

      const body = (await request.json().catch(() => ({}))) as NotifyBody;
      const requestedChatId = sanitizeText(body.targetChatId, 80);
      if (requestedChatId && !CHAT_ID_PATTERN.test(requestedChatId)) {
        return jsonResponse({ error: 'Invalid target Group Chat ID format.' }, 400);
      }

      const htmlText = buildTelegramMessage(body);
      if (!htmlText) {
        return jsonResponse({ error: 'Unsupported Telegram alert eventType.' }, 400);
      }

      const groupField = sanitizeText(body.telegramGroup, 120);
      const resolvedChatId = resolveChatId(requestedChatId, groupField, env.TELEGRAM_CHAT_ID || '');
      if (!resolvedChatId) {
        return jsonResponse({ error: 'No Telegram Group Chat ID configured for this alert.' }, 400);
      }

      try {
        const result = await callTelegramSendMessage(botToken, resolvedChatId, htmlText);
        if (!result.ok) {
          return jsonResponse(
            { error: result.description || 'Telegram API rejected the notification.' },
            502
          );
        }
        return jsonResponse({ ok: true, chatId: resolvedChatId, messageId: result.messageId });
      } catch {
        return jsonResponse({ error: 'Failed to reach Telegram Bot API.' }, 502);
      }
    }

    if (url.pathname === '/api/telegram/send-document' && request.method === 'POST') {
      const originErr = verifySameOrigin(request);
      if (originErr) return originErr;
      const headerErr = requireAjaxHeader(request);
      if (headerErr) return headerErr;
      const authUser = await getAuthenticatedUser(request, env);
      if (!authUser) {
        return jsonResponse({ error: 'Authentication required. Please sign in.' }, 401);
      }
      if (authUser.role === 'viewer') {
        return jsonResponse(
          { error: 'Read-only viewer accounts cannot send documents to Telegram.' },
          403
        );
      }
      if (!checkRateLimit(clientIp)) {
        return jsonResponse({ error: 'Too many Telegram requests. Please wait a minute.' }, 429);
      }

      const botToken = sanitizeText(env.TELEGRAM_BOT_TOKEN, 200);
      if (!botToken) {
        return jsonResponse(
          { error: 'TELEGRAM_BOT_TOKEN is not configured in Cloudflare Worker Secrets.' },
          503
        );
      }

      const body = (await request.json().catch(() => ({}))) as {
        pdfBase64?: unknown;
        filename?: unknown;
        chatId?: unknown;
        caption?: unknown;
      };
      const requestedChatId = sanitizeText(body.chatId, 80);
      if (requestedChatId && !CHAT_ID_PATTERN.test(requestedChatId)) {
        return jsonResponse(
          {
            error:
              'Invalid Telegram Chat ID format. Use a numeric group ID (e.g. -1001234567890) or @channel.',
          },
          400
        );
      }

      const resolvedChatId = resolveChatId(requestedChatId, '', env.TELEGRAM_CHAT_ID || '');
      if (!resolvedChatId) {
        return jsonResponse(
          {
            error:
              'No Telegram Group Chat ID provided. Enter a Group Chat ID or set TELEGRAM_CHAT_ID in Cloudflare Secrets.',
          },
          400
        );
      }

      const rawBase64 = typeof body.pdfBase64 === 'string' ? body.pdfBase64.replace(/\s+/g, '') : '';
      if (!rawBase64 || !/^[A-Za-z0-9+/=]+$/.test(rawBase64)) {
        return jsonResponse({ error: 'Invalid PDF document payload.' }, 400);
      }

      let pdfBytes: Uint8Array;
      try {
        pdfBytes = decodeBase64ToBytes(rawBase64);
      } catch {
        return jsonResponse({ error: 'Could not decode PDF document payload.' }, 400);
      }

      if (pdfBytes.length < 100 || pdfBytes.length > 20 * 1024 * 1024) {
        return jsonResponse(
          { error: 'PDF file size is invalid or exceeds the 20 MB upload limit.' },
          400
        );
      }
      const header = String.fromCharCode(
        pdfBytes[0],
        pdfBytes[1],
        pdfBytes[2],
        pdfBytes[3],
        pdfBytes[4]
      );
      if (header !== '%PDF-') {
        return jsonResponse({ error: 'Only valid PDF documents can be sent to Telegram.' }, 400);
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
          return jsonResponse(
            {
              error:
                result.description ||
                'Telegram rejected the PDF. Check that the bot is in the group.',
            },
            502
          );
        }
        return jsonResponse({ ok: true, chatId: resolvedChatId, messageId: result.messageId, filename });
      } catch {
        return jsonResponse({ error: 'Unable to reach Telegram Bot API.' }, 502);
      }
    }

    if (url.pathname.startsWith('/api/')) {
      return jsonResponse({ error: 'API endpoint not found.' }, 404);
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not Found', { status: 404 });
  },
};

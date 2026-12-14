import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

interface FirebaseAppletConfig {
  projectId?: string;
}

function loadFirebaseProjectId(): string {
  try {
    const raw = fs.readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as FirebaseAppletConfig;
    return typeof parsed.projectId === 'string' ? parsed.projectId.trim() : '';
  } catch {
    return '';
  }
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();
const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const TELEGRAM_API_BASE = 'https://api.telegram.org';
const CHAT_ID_PATTERN = /^(?:-\d{5,20}|\d{5,20}|@[a-zA-Z0-9_]{5,64})$/;

interface CertCache {
  certs: Record<string, string>;
  expiresAt: number;
}

let certCache: CertCache | null = null;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (certCache && now < certCache.expiresAt) {
    return certCache.certs;
  }
  const response = await fetch(GOOGLE_CERTS_URL, {
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    throw new Error('Failed to fetch Firebase verification certificates.');
  }
  const certs = (await response.json()) as Record<string, string>;
  const cacheControl = response.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.min(86400, Math.max(60, Number(maxAgeMatch[1]))) : 3600;
  certCache = {
    certs,
    expiresAt: now + maxAgeSec * 1000,
  };
  return certs;
}

function decodeBase64Url(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLen), 'base64');
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
}

interface FirebaseJwtHeader {
  alg?: string;
  kid?: string;
}

interface FirebaseJwtPayload {
  aud?: string;
  iss?: string;
  sub?: string;
  exp?: number;
  iat?: number;
  auth_time?: number;
  email?: string;
  email_verified?: boolean;
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedFirebaseUser> {
  if (!FIREBASE_PROJECT_ID) {
    throw new Error('Firebase project ID is not configured.');
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed authorization token.');
  }
  const [headerB64, payloadB64, signatureB64] = parts;
  const header = JSON.parse(decodeBase64Url(headerB64).toString('utf8')) as FirebaseJwtHeader;
  const payload = JSON.parse(decodeBase64Url(payloadB64).toString('utf8')) as FirebaseJwtPayload;

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Unsupported token signing algorithm.');
  }

  const certs = await getGooglePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Token signing certificate not found.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const validSignature = verifier.verify(certPem, decodeBase64Url(signatureB64));
  if (!validSignature) {
    throw new Error('Invalid token signature.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (
    payload.aud !== FIREBASE_PROJECT_ID ||
    payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}` ||
    typeof payload.sub !== 'string' ||
    payload.sub.length === 0 ||
    payload.sub.length > 128
  ) {
    throw new Error('Token audience or subject mismatch.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Session token has expired.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Invalid token issued-at timestamp.');
  }
  if (payload.email_verified !== true) {
    throw new Error('Verified email account is required.');
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : '',
  };
}

interface AuthenticatedRequest extends Request {
  authUser?: VerifiedFirebaseUser;
}

async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Google sign-in is required to send Telegram alerts.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Missing authentication token.' });
    return;
  }
  try {
    req.authUser = await verifyFirebaseIdToken(token);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired sign-in session. Please sign in again.' });
  }
}

function verifySameOrigin(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  if (origin) {
    const rawHost = req.headers['x-forwarded-host'] || req.headers.host;
    const expectedHost = Array.isArray(rawHost) ? rawHost[0] : rawHost;
    try {
      const originHost = new URL(origin).host;
      if (!expectedHost || originHost !== expectedHost) {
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

const rateBuckets = new Map<string, number[]>();

function checkUserRateLimit(uid: string, limitPerMinute = 30): boolean {
  const now = Date.now();
  const windowStart = now - 60_000;
  const recent = (rateBuckets.get(uid) || []).filter((ts) => ts > windowStart);
  if (recent.length >= limitPerMinute) {
    rateBuckets.set(uid, recent);
    return false;
  }
  recent.push(now);
  rateBuckets.set(uid, recent);
  return true;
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

function buildTelegramMessage(body: NotifyBody, actorEmail: string): string | null {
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
  const actor = escapeHtml(sanitizeText(actorEmail, 120) || 'Team Member');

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
    lines.push(`<b>Updated by:</b> ${actor}`);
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
    lines.push(`<b>Added by:</b> ${actor}`);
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
    lines.push(`<b>Updated by:</b> ${actor}`);
    return lines.join('\n');
  }

  return null;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/telegram/status', async (req: Request, res: Response) => {
    const botToken = sanitizeText(process.env.TELEGRAM_BOT_TOKEN, 200);
    const defaultChatId = sanitizeText(process.env.TELEGRAM_CHAT_ID, 80);

    let botUsername: string | undefined;
    const authHeader = req.headers.authorization;
    if (botToken && authHeader?.startsWith('Bearer ')) {
      try {
        await verifyFirebaseIdToken(authHeader.slice(7).trim());
        const meRes = await fetch(
          `${TELEGRAM_API_BASE}/bot${encodeURIComponent(botToken)}/getMe`,
          { signal: AbortSignal.timeout(6000) }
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
        // Return status without botUsername when token verification or lookup fails
      }
    }

    res.json({
      configured: Boolean(botToken),
      hasDefaultChatId: CHAT_ID_PATTERN.test(defaultChatId),
      ...(botUsername ? { botUsername } : {}),
    });
  });

  app.post(
    '/api/telegram/test',
    verifySameOrigin,
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid || '';
      if (!checkUserRateLimit(uid)) {
        res.status(429).json({ error: 'Too many alert requests. Please wait a minute.' });
        return;
      }

      const botToken = sanitizeText(process.env.TELEGRAM_BOT_TOKEN, 200);
      if (!botToken) {
        res.status(503).json({
          error:
            'Telegram Bot Token is not configured on the server. Add TELEGRAM_BOT_TOKEN in Settings -> Secrets.',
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

      const actor = escapeHtml(req.authUser?.email || 'Team Member');
      const testMessage = [
        '🔔 <b>POS Operations Telegram Alert Connected</b>',
        '━━━━━━━━━━━━━━━━━━',
        'Test alert verified for <b>UAT Terminal Completed</b> and <b>Live Terminal Added</b> notifications.',
        `<b>Triggered by:</b> ${actor}`,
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
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid || '';
      if (!checkUserRateLimit(uid)) {
        res.status(429).json({ error: 'Too many alert requests. Please wait a minute.' });
        return;
      }

      const botToken = sanitizeText(process.env.TELEGRAM_BOT_TOKEN, 200);
      if (!botToken) {
        res.status(503).json({
          error:
            'TELEGRAM_BOT_TOKEN is not configured in server secrets yet.',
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

      const htmlText = buildTelegramMessage(body, req.authUser?.email || '');
      if (!htmlText) {
        res.status(400).json({ error: 'Unsupported Telegram alert eventType.' });
        return;
      }

      const groupField = sanitizeText(body.telegramGroup, 120);
      const resolvedChatId = resolveChatId(requestedChatId, groupField);
      if (!resolvedChatId) {
        res.status(400).json({
          error:
            'No Telegram Group Chat ID configured for this alert.',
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();

interface AssetsFetcher {
  fetch(request: Request): Promise<Response>;
}

interface KVNamespaceLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}

export interface Env {
  ASSETS?: AssetsFetcher;
  WORKSPACE_KV?: KVNamespaceLike;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
}

const TELEGRAM_API_BASE = 'https://api.telegram.org';
const CHAT_ID_PATTERN = /^(?:-\d{5,20}|\d{5,20}|@[a-zA-Z0-9_]{5,64})$/;
const WORKSPACE_KV_KEY = 'pos_workspace_v1';

const rateBuckets = new Map<string, number[]>();

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function verifySameOrigin(request: Request): Response | null {
  const origin = request.headers.get('origin');
  if (origin) {
    const expectedHost = request.headers.get('x-forwarded-host') || request.headers.get('host');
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

    if (url.pathname === '/api/workspace') {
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
          return jsonResponse({ ok: true });
        } catch {
          return jsonResponse({ error: 'Failed to save workspace to Cloudflare KV.' }, 500);
        }
      }
    }

    if (url.pathname === '/api/telegram/status' && request.method === 'GET') {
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

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not Found', { status: 404 });
  },
};

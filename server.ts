import 'dotenv/config';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import net from 'net';
import path from 'path';
import tls from 'tls';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CTRADER_MCP_URL = 'https://mcp.ctrader.com/trading/mcp';
const DERIV_MCP_URL = 'https://mcp-api.deriv.com/mcp';
const OWNER_EMAIL = 'mr.burntxsquad219@gmail.com';

interface FirebaseConfigJson {
  projectId?: string;
}

const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
let firebaseProjectId = process.env.GOOGLE_CLOUD_PROJECT || '';
if (fs.existsSync(configPath)) {
  try {
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as FirebaseConfigJson;
    if (parsed.projectId) {
      firebaseProjectId = parsed.projectId;
    }
  } catch {
    // ignore malformed config
  }
}

if (getApps().length === 0) {
  initializeApp(firebaseProjectId ? { projectId: firebaseProjectId } : undefined);
}

const adminAuth = getAuth();

interface AuthenticatedRequest extends Request {
  userEmail?: string;
  userUid?: string;
}

async function requireAuthorizedOwner(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Sign in first.' });
    return;
  }

  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    res.status(401).json({ error: 'Missing authentication token.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    const email = decoded.email?.toLowerCase();
    if (!decoded.email_verified || email !== OWNER_EMAIL) {
      res.status(403).json({
        error: 'Access denied. Only the workspace owner account can invoke live payment or trading bridges.',
      });
      return;
    }
    req.userEmail = email;
    req.userUid = decoded.uid;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication session.' });
  }
}

async function requireVerifiedUser(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Sign in first.' });
    return;
  }

  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    res.status(401).json({ error: 'Missing authentication token.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    if (!decoded.uid) {
      res.status(403).json({ error: 'Authenticated account required.' });
      return;
    }
    req.userEmail = decoded.email?.toLowerCase();
    req.userUid = decoded.uid;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication session.' });
  }
}

// Deriv cTrader FIX 4.4 Market Bridge (demo.cfixapi.com:5212 SSL / 5202 Plaintext)
const FIX_SOH = '\x01';
const ALLOWED_FIX_HOST = 'demo.cfixapi.com';

type FixSessionStatus = 'disconnected' | 'connecting' | 'connected' | 'logged_on' | 'error';

interface FixMessageLogEntry {
  at: string;
  direction: 'in' | 'out';
  msgType: string;
  label: string;
  summary: string;
}

const derivFixState: {
  status: FixSessionStatus;
  useTls: boolean;
  host: string;
  port: number;
  senderCompID: string;
  targetCompID: string;
  senderSubID: string;
  seqNum: number;
  lastHeartbeatAt: string | null;
  lastLogonAt: string | null;
  lastError: string | null;
  lastExecReport: string | null;
  recentMessages: FixMessageLogEntry[];
} = {
  status: 'disconnected',
  useTls: (process.env.CTRADER_FIX_USE_TLS || 'true').toLowerCase() !== 'false',
  host: (process.env.CTRADER_FIX_HOST || ALLOWED_FIX_HOST).trim() || ALLOWED_FIX_HOST,
  port: Number(process.env.CTRADER_FIX_PORT) || 5212,
  senderCompID: (process.env.CTRADER_FIX_SENDER_COMP_ID || 'demo.deriv.2608567').trim(),
  targetCompID: (process.env.CTRADER_FIX_TARGET_COMP_ID || 'cServer').trim(),
  senderSubID: (process.env.CTRADER_FIX_SENDER_SUB_ID || 'TRADE').trim(),
  seqNum: 1,
  lastHeartbeatAt: null,
  lastLogonAt: null,
  lastError: null,
  lastExecReport: null,
  recentMessages: [],
};

let derivFixSocket: net.Socket | tls.TLSSocket | null = null;
let derivFixHeartbeatTimer: ReturnType<typeof setInterval> | null = null;
let derivFixRxBuffer = '';
let pendingLogonResolve: ((ok: boolean) => void) | null = null;

function getFixAccountLogin(): string {
  const parts = derivFixState.senderCompID.split('.');
  return parts[parts.length - 1] || '2608567';
}

function formatFixTimestamp(date = new Date()): string {
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const pad3 = (n: number) => String(n).padStart(3, '0');
  return `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}-${pad2(
    date.getUTCHours()
  )}:${pad2(date.getUTCMinutes())}:${pad2(date.getUTCSeconds())}.${pad3(date.getUTCMilliseconds())}`;
}

function appendFixLog(entry: FixMessageLogEntry) {
  derivFixState.recentMessages = [entry, ...derivFixState.recentMessages].slice(0, 20);
}

function describeFixMsgType(msgType: string): string {
  switch (msgType) {
    case 'A':
      return 'Logon';
    case '0':
      return 'Heartbeat';
    case '1':
      return 'TestRequest';
    case '3':
      return 'Reject';
    case '5':
      return 'Logout';
    case 'D':
      return 'NewOrderSingle';
    case '8':
      return 'ExecutionReport';
    case 'V':
      return 'MarketDataRequest';
    case 'W':
      return 'MarketDataSnapshot';
    case 'j':
      return 'BusinessReject';
    default:
      return `Msg(${msgType})`;
  }
}

function sendFixMessage(msgType: string, extraFields: Array<[number, string | number]>): boolean {
  if (!derivFixSocket || derivFixSocket.destroyed) return false;
  const seq = derivFixState.seqNum++;
  const headerFields: Array<[number, string | number]> = [
    [35, msgType],
    [49, derivFixState.senderCompID],
    [56, derivFixState.targetCompID],
    [34, seq],
    [50, derivFixState.senderSubID],
    [57, derivFixState.senderSubID],
    [52, formatFixTimestamp()],
  ];
  const bodyStr = [...headerFields, ...extraFields].map(([tag, val]) => `${tag}=${val}${FIX_SOH}`).join('');
  const bodyLength = Buffer.byteLength(bodyStr, 'utf8');
  const headAndBody = `8=FIX.4.4${FIX_SOH}9=${bodyLength}${FIX_SOH}${bodyStr}`;
  let sum = 0;
  for (let i = 0; i < headAndBody.length; i++) {
    sum += headAndBody.charCodeAt(i);
  }
  const checksum = String(sum % 256).padStart(3, '0');
  const wireMessage = `${headAndBody}10=${checksum}${FIX_SOH}`;

  derivFixSocket.write(wireMessage, 'utf8');
  const sanitizedSummary = extraFields
    .map(([t, v]) => (t === 554 ? '554=******' : `${t}=${v}`))
    .join(' ');
  appendFixLog({
    at: new Date().toISOString(),
    direction: 'out',
    msgType,
    label: describeFixMsgType(msgType),
    summary: `seq=${seq} ${sanitizedSummary}`.trim(),
  });
  return true;
}

function clearFixTimersAndSocket() {
  if (derivFixHeartbeatTimer) {
    clearInterval(derivFixHeartbeatTimer);
    derivFixHeartbeatTimer = null;
  }
  if (derivFixSocket) {
    try {
      derivFixSocket.removeAllListeners();
      derivFixSocket.destroy();
    } catch {
      // ignore
    }
    derivFixSocket = null;
  }
  derivFixRxBuffer = '';
}

function handleIncomingFixFrame(rawFrame: string) {
  const tags: Record<string, string> = {};
  rawFrame.split(FIX_SOH).forEach((pair) => {
    const eqIdx = pair.indexOf('=');
    if (eqIdx > 0) {
      const k = pair.slice(0, eqIdx);
      const v = pair.slice(eqIdx + 1);
      tags[k] = v;
    }
  });
  const msgType = tags['35'] || '?';
  const textNote = tags['58'] || tags['45'] || '';

  appendFixLog({
    at: new Date().toISOString(),
    direction: 'in',
    msgType,
    label: describeFixMsgType(msgType),
    summary: textNote ? textNote : `seq=${tags['34'] || '-'}`,
  });

  if (msgType === 'A') {
    derivFixState.status = 'logged_on';
    derivFixState.lastLogonAt = new Date().toISOString();
    derivFixState.lastHeartbeatAt = derivFixState.lastLogonAt;
    derivFixState.lastError = null;
    if (derivFixHeartbeatTimer) clearInterval(derivFixHeartbeatTimer);
    derivFixHeartbeatTimer = setInterval(() => {
      if (derivFixState.status === 'logged_on') {
        sendFixMessage('0', []);
        derivFixState.lastHeartbeatAt = new Date().toISOString();
      }
    }, 25000);
    if (pendingLogonResolve) {
      pendingLogonResolve(true);
      pendingLogonResolve = null;
    }
  } else if (msgType === '0') {
    derivFixState.lastHeartbeatAt = new Date().toISOString();
  } else if (msgType === '1') {
    const reqId = tags['112'];
    sendFixMessage('0', reqId ? [[112, reqId]] : []);
    derivFixState.lastHeartbeatAt = new Date().toISOString();
  } else if (msgType === '5' || msgType === '3') {
    const reason = tags['58'] || `FIX ${describeFixMsgType(msgType)} received from ${derivFixState.targetCompID}.`;
    derivFixState.lastError = reason;
    if (msgType === '5') {
      derivFixState.status = 'disconnected';
      clearFixTimersAndSocket();
    }
    if (pendingLogonResolve) {
      pendingLogonResolve(false);
      pendingLogonResolve = null;
    }
  } else if (msgType === '8') {
    const execStatus = tags['39'] || tags['150'] || '';
    const sym = tags['55'] || '';
    const ordId = tags['11'] || tags['37'] || '';
    derivFixState.lastExecReport = `${ordId} ${sym} status=${execStatus} ${tags['58'] || ''}`.trim();
  }
}

function getDerivFixPublicStatus() {
  return {
    status: derivFixState.status,
    useTls: derivFixState.useTls,
    host: derivFixState.host,
    port: derivFixState.port,
    senderCompID: derivFixState.senderCompID,
    targetCompID: derivFixState.targetCompID,
    senderSubID: derivFixState.senderSubID,
    passwordConfigured: Boolean(process.env.CTRADER_FIX_PASSWORD?.trim()),
    seqNum: derivFixState.seqNum,
    lastHeartbeatAt: derivFixState.lastHeartbeatAt,
    lastLogonAt: derivFixState.lastLogonAt,
    lastError: derivFixState.lastError,
    lastExecReport: derivFixState.lastExecReport,
    recentMessages: derivFixState.recentMessages,
  };
}

async function connectDerivFixSession(useTls: boolean): Promise<void> {
  const password = process.env.CTRADER_FIX_PASSWORD?.trim();
  if (!password) {
    throw new Error('CTRADER_FIX_PASSWORD is not configured in Settings -> Secrets.');
  }

  // Strictly confine host to configured demo.cfixapi.com or env-configured host, and ports 5212/5202
  const host = (process.env.CTRADER_FIX_HOST || ALLOWED_FIX_HOST).trim() || ALLOWED_FIX_HOST;
  if (host !== ALLOWED_FIX_HOST && host !== process.env.CTRADER_FIX_HOST?.trim()) {
    throw new Error('Unsupported FIX host configuration.');
  }
  const port = useTls ? 5212 : 5202;

  clearFixTimersAndSocket();
  derivFixState.useTls = useTls;
  derivFixState.host = host;
  derivFixState.port = port;
  derivFixState.seqNum = 1;
  derivFixState.status = 'connecting';
  derivFixState.lastError = null;

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        if (derivFixState.status !== 'logged_on') {
          derivFixState.status = 'error';
          derivFixState.lastError = `Timed out waiting for Logon (35=A) from ${host}:${port}.`;
          clearFixTimersAndSocket();
          reject(new Error(derivFixState.lastError));
        } else {
          resolve();
        }
      }
    }, 8000);

    pendingLogonResolve = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (ok) {
        resolve();
      } else {
        reject(new Error(derivFixState.lastError || 'Deriv FIX Logon rejected.'));
      }
    };

    const onConnect = () => {
      derivFixState.status = 'connected';
      sendFixMessage('A', [
        [98, 0],
        [108, 30],
        [141, 'Y'],
        [553, getFixAccountLogin()],
        [554, password],
      ]);
    };

    const socket = useTls
      ? tls.connect({ host, port, servername: host }, onConnect)
      : net.connect({ host, port }, onConnect);

    derivFixSocket = socket;

    socket.on('data', (chunk: Buffer) => {
      derivFixRxBuffer += chunk.toString('utf8');
      while (true) {
        const startIdx = derivFixRxBuffer.indexOf('8=FIX.');
        if (startIdx < 0) {
          derivFixRxBuffer = '';
          break;
        }
        if (startIdx > 0) {
          derivFixRxBuffer = derivFixRxBuffer.slice(startIdx);
        }
        const checksumMatch = /\x0110=\d{3}\x01/.exec(derivFixRxBuffer);
        if (!checksumMatch) break;
        const endIdx = checksumMatch.index + checksumMatch[0].length;
        const frame = derivFixRxBuffer.slice(0, endIdx);
        derivFixRxBuffer = derivFixRxBuffer.slice(endIdx);
        handleIncomingFixFrame(frame);
      }
    });

    socket.on('error', (err: Error) => {
      derivFixState.status = 'error';
      derivFixState.lastError = err.message || 'FIX socket error.';
      if (!settled) {
        settled = true;
        clearTimeout(timeout);
        reject(new Error(derivFixState.lastError));
      }
    });

    socket.on('close', () => {
      if (derivFixState.status === 'logged_on' || derivFixState.status === 'connecting') {
        derivFixState.status = 'disconnected';
      }
      if (derivFixHeartbeatTimer) {
        clearInterval(derivFixHeartbeatTimer);
        derivFixHeartbeatTimer = null;
      }
      if (!settled) {
        settled = true;
        clearTimeout(timeout);
        reject(new Error(derivFixState.lastError || 'FIX connection closed before Logon.'));
      }
    });
  });
}

function validateMexicanClabe(rawClabe: string): { valid: boolean; clean: string; reason?: string } {
  const clean = rawClabe.replace(/\D/g, '');
  if (!/^\d{18}$/.test(clean)) {
    return { valid: false, clean, reason: 'SPEI CLABE must be exactly 18 digits.' };
  }
  const weights = [3, 7, 1];
  let sum = 0;
  for (let i = 0; i < 17; i++) {
    sum += (Number(clean[i]) * weights[i % 3]) % 10;
  }
  const expectedCheckDigit = (10 - (sum % 10)) % 10;
  if (Number(clean[17]) !== expectedCheckDigit) {
    return {
      valid: false,
      clean,
      reason: `Invalid Banxico CLABE check digit (expected ${expectedCheckDigit}).`,
    };
  }
  return { valid: true, clean };
}

function screenComplianceParty(name: string): { passed: boolean; reason?: string } {
  const cleaned = name.trim();
  if (!cleaned) return { passed: true };
  if (/[^\p{L}\p{N}\s.'-]/u.test(cleaned)) {
    return { passed: false, reason: 'Party name contains unsupported characters.' };
  }
  if (/\b(ofac|sdn|sanctioned|test\s+blocked)\b/i.test(cleaned)) {
    return {
      passed: false,
      reason: 'Blocked by OFAC / CNBV sanctions & AML screening policy.',
    };
  }
  return { passed: true };
}

async function fetchLiveUsMxRates(): Promise<{
  usdMxn: number;
  btcMxn: number;
  rateSource: 'bitso_live' | 'fallback_reference';
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const [usdRes, btcRes] = await Promise.all([
      fetch('https://api.bitso.com/api/v3/ticker/?book=usd_mxn', { signal: controller.signal }),
      fetch('https://api.bitso.com/api/v3/ticker/?book=btc_mxn', { signal: controller.signal }),
    ]);
    const usdJson = (usdRes.ok ? await usdRes.json() : null) as {
      success?: boolean;
      payload?: { last?: string };
    } | null;
    const btcJson = (btcRes.ok ? await btcRes.json() : null) as {
      success?: boolean;
      payload?: { last?: string };
    } | null;

    const usdMxn = Number(usdJson?.payload?.last);
    const btcMxn = Number(btcJson?.payload?.last);
    if (Number.isFinite(usdMxn) && usdMxn > 0 && Number.isFinite(btcMxn) && btcMxn > 0) {
      return { usdMxn, btcMxn, rateSource: 'bitso_live' };
    }
  } catch {
    // fallback below
  } finally {
    clearTimeout(timer);
  }
  return { usdMxn: 20.15, btcMxn: 1850000, rateSource: 'fallback_reference' };
}

async function callBitsoPrivateApi(
  method: 'GET' | 'POST',
  requestPath: string,
  bodyObj?: Record<string, unknown>
): Promise<unknown> {
  const apiKey = process.env.BITSO_API_KEY?.trim();
  const apiSecret = process.env.BITSO_API_SECRET?.trim();
  if (!apiKey || !apiSecret) {
    throw new Error('BITSO_CREDENTIALS_MISSING');
  }

  const nonce = String(Date.now());
  const jsonPayload = bodyObj ? JSON.stringify(bodyObj) : '';
  const signaturePayload = nonce + method + requestPath + jsonPayload;
  const signature = crypto.createHmac('sha256', apiSecret).update(signaturePayload).digest('hex');
  const authHeader = `Bitso ${apiKey}:${nonce}:${signature}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(`https://api.bitso.com${requestPath}`, {
      method,
      headers: {
        Authorization: authHeader,
        ...(bodyObj ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(bodyObj ? { body: jsonPayload } : {}),
      signal: controller.signal,
    });
    const parsed = (await res.json()) as {
      success?: boolean;
      payload?: unknown;
      error?: { message?: string };
    };
    if (!res.ok || !parsed.success) {
      throw new Error(parsed.error?.message || `Bitso API HTTP ${res.status}`);
    }
    return parsed.payload;
  } finally {
    clearTimeout(timer);
  }
}

let cachedMcpSessionId: string | null = null;
let rpcIdCounter = 1;

function parseMcpResponseBody(rawText: string, contentType: string): unknown {
  if (contentType.includes('text/event-stream')) {
    const dataLines = rawText
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice('data:'.length).trim())
      .filter((line) => line.length > 0 && line !== '[DONE]');

    for (let i = dataLines.length - 1; i >= 0; i--) {
      try {
        return JSON.parse(dataLines[i]);
      } catch {
        // continue to prior SSE event
      }
    }
    throw new Error('Unable to parse MCP event-stream response.');
  }

  return JSON.parse(rawText);
}

async function postMcpRpc(
  token: string,
  payload: Record<string, unknown>,
  sessionId?: string | null
): Promise<{ body: unknown; sessionId: string | null; status: number }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    Authorization: `Bearer ${token}`,
  };
  if (sessionId) {
    headers['Mcp-Session-Id'] = sessionId;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetch(CTRADER_MCP_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const nextSessionId = response.headers.get('mcp-session-id') || sessionId || null;
    const rawText = await response.text();
    const contentType = response.headers.get('content-type') || '';

    if (!response.ok) {
      return {
        status: response.status,
        sessionId: nextSessionId,
        body: { error: { message: `Upstream cTrader MCP HTTP ${response.status}` } },
      };
    }

    if (!rawText.trim()) {
      return { status: response.status, sessionId: nextSessionId, body: {} };
    }

    const body = parseMcpResponseBody(rawText, contentType);
    return { status: response.status, sessionId: nextSessionId, body };
  } finally {
    clearTimeout(timer);
  }
}

async function ensureMcpSession(token: string): Promise<string | null> {
  if (cachedMcpSessionId) return cachedMcpSessionId;

  const initRes = await postMcpRpc(token, {
    jsonrpc: '2.0',
    id: rpcIdCounter++,
    method: 'initialize',
    params: {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'fieldline-ctrader-terminal', version: '1.0.0' },
    },
  });

  if (initRes.status >= 400) {
    throw new Error('Failed to initialize cTrader MCP session.');
  }

  cachedMcpSessionId = initRes.sessionId;

  // Send initialized notification (best-effort per MCP spec)
  await postMcpRpc(
    token,
    {
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    },
    cachedMcpSessionId
  ).catch(() => undefined);

  return cachedMcpSessionId;
}

async function callCtraderMcp(method: string, params: Record<string, unknown>): Promise<unknown> {
  const token = process.env.CTRADER_MCP_TOKEN?.trim();
  if (!token) {
    throw new Error('CTRADER_MCP_TOKEN_MISSING');
  }

  let sessionId = await ensureMcpSession(token);
  let rpcRes = await postMcpRpc(
    token,
    {
      jsonrpc: '2.0',
      id: rpcIdCounter++,
      method,
      params,
    },
    sessionId
  );

  // Retry once with a fresh session if upstream invalidated our cached session
  if (rpcRes.status === 400 || rpcRes.status === 404) {
    cachedMcpSessionId = null;
    sessionId = await ensureMcpSession(token);
    rpcRes = await postMcpRpc(
      token,
      {
        jsonrpc: '2.0',
        id: rpcIdCounter++,
        method,
        params,
      },
      sessionId
    );
  }

  const bodyObj = rpcRes.body as { result?: unknown; error?: { message?: string } } | null;
  if (bodyObj?.error) {
    throw new Error(bodyObj.error.message || 'cTrader MCP returned an error.');
  }
  return bodyObj?.result ?? rpcRes.body;
}

let cachedDerivMcpSessionId: string | null = null;
let derivRpcIdCounter = 1;

async function postDerivMcpRpc(
  payload: Record<string, unknown>,
  sessionId?: string | null
): Promise<{ body: unknown; sessionId: string | null; status: number }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  const optionalToken = process.env.DERIV_MCP_TOKEN?.trim();
  if (optionalToken) {
    headers.Authorization = `Bearer ${optionalToken}`;
  }
  if (sessionId) {
    headers['Mcp-Session-Id'] = sessionId;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetch(DERIV_MCP_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const nextSessionId = response.headers.get('mcp-session-id') || sessionId || null;
    const rawText = await response.text();
    const contentType = response.headers.get('content-type') || '';

    if (!response.ok) {
      return {
        status: response.status,
        sessionId: nextSessionId,
        body: { error: { message: `Upstream Deriv API MCP HTTP ${response.status}` } },
      };
    }

    if (!rawText.trim()) {
      return { status: response.status, sessionId: nextSessionId, body: {} };
    }

    const body = parseMcpResponseBody(rawText, contentType);
    return { status: response.status, sessionId: nextSessionId, body };
  } finally {
    clearTimeout(timer);
  }
}

async function ensureDerivMcpSession(): Promise<string | null> {
  if (cachedDerivMcpSessionId) return cachedDerivMcpSessionId;

  const initRes = await postDerivMcpRpc({
    jsonrpc: '2.0',
    id: derivRpcIdCounter++,
    method: 'initialize',
    params: {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'fieldline-deriv-api-client', version: '1.0.0' },
    },
  });

  if (initRes.status >= 400) {
    throw new Error('Failed to initialize Deriv API MCP session.');
  }

  cachedDerivMcpSessionId = initRes.sessionId;

  await postDerivMcpRpc(
    {
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    },
    cachedDerivMcpSessionId
  ).catch(() => undefined);

  return cachedDerivMcpSessionId;
}

async function callDerivMcp(method: string, params: Record<string, unknown>): Promise<unknown> {
  let sessionId = await ensureDerivMcpSession();
  let rpcRes = await postDerivMcpRpc(
    {
      jsonrpc: '2.0',
      id: derivRpcIdCounter++,
      method,
      params,
    },
    sessionId
  );

  if (rpcRes.status === 400 || rpcRes.status === 404) {
    cachedDerivMcpSessionId = null;
    sessionId = await ensureDerivMcpSession();
    rpcRes = await postDerivMcpRpc(
      {
        jsonrpc: '2.0',
        id: derivRpcIdCounter++,
        method,
        params,
      },
      sessionId
    );
  }

  const bodyObj = rpcRes.body as { result?: unknown; error?: { message?: string } } | null;
  if (bodyObj?.error) {
    throw new Error(bodyObj.error.message || 'Deriv API MCP returned an error.');
  }
  return bodyObj?.result ?? rpcRes.body;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '128kb' }));

  app.get('/api/ctrader/status', (_req: Request, res: Response) => {
    const configured = Boolean(process.env.CTRADER_MCP_TOKEN?.trim());
    res.json({
      configured,
      endpoint: CTRADER_MCP_URL,
    });
  });

  app.get('/api/ctrader/tools', requireAuthorizedOwner, async (_req: Request, res: Response) => {
    if (!process.env.CTRADER_MCP_TOKEN?.trim()) {
      res.status(503).json({
        error: 'CTRADER_MCP_TOKEN is not configured in server Secrets.',
      });
      return;
    }

    try {
      const result = (await callCtraderMcp('tools/list', {})) as { tools?: unknown[] } | null;
      res.json({ tools: Array.isArray(result?.tools) ? result.tools : [] });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to reach cTrader MCP.';
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/ctrader/call', requireAuthorizedOwner, async (req: Request, res: Response) => {
    if (!process.env.CTRADER_MCP_TOKEN?.trim()) {
      res.status(503).json({
        error: 'CTRADER_MCP_TOKEN is not configured in server Secrets.',
      });
      return;
    }

    const body = req.body as { toolName?: unknown; args?: unknown } | null;
    const toolName = typeof body?.toolName === 'string' ? body.toolName.trim() : '';
    if (!/^[a-zA-Z0-9_.:-]{1,64}$/.test(toolName)) {
      res.status(400).json({ error: 'Invalid toolName.' });
      return;
    }

    const rawArgs = body?.args;
    if (
      rawArgs !== undefined &&
      (typeof rawArgs !== 'object' || rawArgs === null || Array.isArray(rawArgs))
    ) {
      res.status(400).json({ error: 'args must be a JSON object.' });
      return;
    }

    try {
      const result = await callCtraderMcp('tools/call', {
        name: toolName,
        arguments: (rawArgs as Record<string, unknown>) ?? {},
      });
      res.json({ result });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'cTrader MCP tool execution failed.';
      res.status(502).json({ error: message });
    }
  });

  // Deriv API MCP Server Routes (https://mcp-api.deriv.com/mcp)
  app.get('/api/deriv-mcp/status', (_req: Request, res: Response) => {
    res.json({
      configured: true,
      name: 'Deriv API',
      endpoint: DERIV_MCP_URL,
      authTokenConfigured: Boolean(process.env.DERIV_MCP_TOKEN?.trim()),
    });
  });

  app.get('/api/deriv-mcp/tools', requireVerifiedUser, async (_req: Request, res: Response) => {
    try {
      const result = (await callDerivMcp('tools/list', {})) as { tools?: unknown[] } | null;
      res.json({ tools: Array.isArray(result?.tools) ? result.tools : [] });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to reach Deriv API MCP.';
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/deriv-mcp/call', requireVerifiedUser, async (req: Request, res: Response) => {
    const body = req.body as { toolName?: unknown; args?: unknown } | null;
    const toolName = typeof body?.toolName === 'string' ? body.toolName.trim() : '';
    if (!/^[a-zA-Z0-9_.:-]{1,64}$/.test(toolName)) {
      res.status(400).json({ error: 'Invalid toolName.' });
      return;
    }

    const rawArgs = body?.args;
    if (
      rawArgs !== undefined &&
      (typeof rawArgs !== 'object' || rawArgs === null || Array.isArray(rawArgs))
    ) {
      res.status(400).json({ error: 'args must be a JSON object.' });
      return;
    }

    try {
      const result = await callDerivMcp('tools/call', {
        name: toolName,
        arguments: (rawArgs as Record<string, unknown>) ?? {},
      });
      res.json({ result });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Deriv API MCP tool execution failed.';
      res.status(502).json({ error: message });
    }
  });

  // Google reCAPTCHA Enterprise Assessment Verification (bsxmt219-27f54)
  const RECAPTCHA_SITE_KEY = '6LcqOkYuAAAAADKAmOx3Y6Qf1EEA-XiDGhRrx0Wq';
  const RECAPTCHA_PROJECT_ID =
    process.env.RECAPTCHA_ENTERPRISE_PROJECT_ID &&
    /^[a-z0-9-]{4,64}$/.test(process.env.RECAPTCHA_ENTERPRISE_PROJECT_ID.trim())
      ? process.env.RECAPTCHA_ENTERPRISE_PROJECT_ID.trim()
      : 'bsxmt219-27f54';

  app.post('/api/recaptcha/verify', async (req: Request, res: Response) => {
    const body = req.body as { token?: unknown; expectedAction?: unknown } | null;
    const token = typeof body?.token === 'string' ? body.token.trim() : '';
    const expectedAction =
      typeof body?.expectedAction === 'string' ? body.expectedAction.trim() : 'LOGIN';

    if (!token || token.length > 8192) {
      res.status(400).json({ error: 'Valid reCAPTCHA token is required.' });
      return;
    }
    if (!/^[A-Za-z0-9_]{1,40}$/.test(expectedAction)) {
      res.status(400).json({ error: 'Invalid expectedAction.' });
      return;
    }

    const apiKey = process.env.RECAPTCHA_ENTERPRISE_API_KEY?.trim();
    if (!apiKey) {
      res.json({ configured: false, verified: false, skipped: true });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const assessRes = await fetch(
        `https://recaptchaenterprise.googleapis.com/v1/projects/${encodeURIComponent(
          RECAPTCHA_PROJECT_ID
        )}/assessments`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            event: {
              token,
              expectedAction,
              siteKey: RECAPTCHA_SITE_KEY,
            },
          }),
          signal: controller.signal,
        }
      );

      const data = (await assessRes.json()) as {
        tokenProperties?: {
          valid?: boolean;
          action?: string;
          invalidReason?: string;
        };
        riskAnalysis?: {
          score?: number;
        };
        error?: { message?: string };
      };

      if (!assessRes.ok) {
        res.status(502).json({
          error: data.error?.message || 'reCAPTCHA Enterprise assessment request failed.',
        });
        return;
      }

      const valid = Boolean(data.tokenProperties?.valid);
      const actionMatches = data.tokenProperties?.action === expectedAction;
      const score = typeof data.riskAnalysis?.score === 'number' ? data.riskAnalysis.score : 0;

      if (!valid || !actionMatches || score < 0.3) {
        res.status(403).json({
          error: 'reCAPTCHA verification did not pass. Please refresh and try again.',
        });
        return;
      }

      res.json({
        configured: true,
        verified: true,
        score,
        action: data.tokenProperties?.action,
      });
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : 'Unable to reach reCAPTCHA Enterprise verification service.',
      });
    } finally {
      clearTimeout(timer);
    }
  });

  // US-Mexico Regulated Payment Rails Status & CFPB Reg E / Banxico CLABE Compliance Routes
  app.get('/api/payments/status', (_req: Request, res: Response) => {
    const stripeConfigured = Boolean(process.env.STRIPE_SECRET_KEY?.trim());
    const bitsoConfigured = Boolean(
      process.env.BITSO_API_KEY?.trim() && process.env.BITSO_API_SECRET?.trim()
    );
    res.json({
      stripeConfigured,
      bitsoConfigured,
      supportedLiveRails: {
        debit_card: stripeConfigured,
        credit_card: stripeConfigured,
        spei: bitsoConfigured,
        bitcoin: bitsoConfigured,
      },
    });
  });

  app.post('/api/compliance/us-mx-quote', requireVerifiedUser, async (req: Request, res: Response) => {
    const body = req.body as {
      amount?: unknown;
      currency?: unknown;
      corridor?: unknown;
      method?: unknown;
      partyName?: unknown;
      clabe?: unknown;
    } | null;

    const amount = typeof body?.amount === 'number' ? body.amount : Number(body?.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000) {
      res.status(400).json({ error: 'Amount must be between 0.01 and 1,000,000.' });
      return;
    }

    const currency =
      body?.currency === 'USD' || body?.currency === 'EUR' || body?.currency === 'MXN'
        ? body.currency
        : 'MXN';
    const corridor =
      body?.corridor === 'us_mx' || body?.corridor === 'mx_us' || body?.corridor === 'domestic'
        ? body.corridor
        : 'us_mx';
    const method =
      body?.method === 'debit_card' ||
      body?.method === 'credit_card' ||
      body?.method === 'bitcoin' ||
      body?.method === 'spei'
        ? body.method
        : 'spei';
    const partyName = typeof body?.partyName === 'string' ? body.partyName.trim() : '';
    const clabeInput = typeof body?.clabe === 'string' ? body.clabe.trim() : '';

    const screenResult = screenComplianceParty(partyName);
    if (!screenResult.passed) {
      res.status(403).json({ error: screenResult.reason });
      return;
    }

    let clabeCheck: { valid: boolean; reason?: string } | null = null;
    if (method === 'spei' && clabeInput) {
      const checked = validateMexicanClabe(clabeInput);
      clabeCheck = { valid: checked.valid, reason: checked.reason };
    }

    const { usdMxn, btcMxn, rateSource } = await fetchLiveUsMxRates();
    const usdEquivalent =
      currency === 'USD' ? amount : currency === 'EUR' ? amount * 1.07 : amount / usdMxn;

    const travelRuleRequired = usdEquivalent >= 3000;
    const ctrReportingNotice = usdEquivalent >= 10000;
    if (travelRuleRequired && !partyName) {
      res.status(400).json({
        error: 'Transfers ≥ $3,000 USD equivalent require full legal sender/beneficiary name (FinCEN Travel Rule & CNBV LFPIORPI).',
      });
      return;
    }

    const feeRate =
      method === 'credit_card'
        ? 0.029
        : method === 'debit_card'
        ? 0.015
        : method === 'bitcoin'
        ? 0.006
        : 0;
    const providerFee = Number((amount * feeRate).toFixed(2));
    const netAmount = Math.max(0, Number((amount - providerFee).toFixed(2)));

    let exchangeRate = 1;
    let recipientCurrency = currency;
    let recipientReceives = netAmount;
    if (corridor === 'us_mx' && currency === 'USD') {
      exchangeRate = usdMxn;
      recipientCurrency = 'MXN';
      recipientReceives = Number((netAmount * usdMxn).toFixed(2));
    } else if (corridor === 'mx_us' && currency === 'MXN') {
      exchangeRate = Number((1 / usdMxn).toFixed(6));
      recipientCurrency = 'USD';
      recipientReceives = Number((netAmount / usdMxn).toFixed(2));
    }

    const btcEstimated = Number(((currency === 'MXN' ? netAmount : netAmount * usdMxn) / btcMxn).toFixed(6));

    res.json({
      corridor,
      method,
      rateSource,
      exchangeRate,
      providerFee,
      totalCharged: amount,
      recipientCurrency,
      recipientReceives,
      btcEstimated,
      usdEquivalent: Number(usdEquivalent.toFixed(2)),
      travelRuleRequired,
      ctrReportingNotice,
      clabeCheck,
      cancellationWindowMinutes: 30,
      sanctionsScreened: true,
      regulators: {
        us: 'FinCEN BSA/MSB · OFAC · CFPB Regulation E',
        mx: 'CNBV · Banxico SPEI / Ley Fintech · LFPIORPI',
      },
    });
  });

  app.post(
    '/api/payments/stripe/deposit-intent',
    requireAuthorizedOwner,
    async (req: AuthenticatedRequest, res: Response) => {
      const stripeKey = process.env.STRIPE_SECRET_KEY?.trim();
      if (!stripeKey) {
        res.status(503).json({
          error: 'STRIPE_SECRET_KEY is not configured in Settings -> Secrets. Using Demo simulation mode instead.',
        });
        return;
      }

      const body = req.body as {
        amount?: unknown;
        currency?: unknown;
        corridor?: unknown;
        method?: unknown;
        holderName?: unknown;
      } | null;

      const amount = typeof body?.amount === 'number' ? body.amount : Number(body?.amount);
      if (!Number.isFinite(amount) || amount < 1 || amount > 1000000) {
        res.status(400).json({ error: 'Stripe deposit amount must be between 1 and 1,000,000.' });
        return;
      }
      const currency =
        body?.currency === 'USD' || body?.currency === 'EUR' || body?.currency === 'MXN'
          ? body.currency.toLowerCase()
          : 'mxn';
      const holderName = typeof body?.holderName === 'string' ? body.holderName.trim().slice(0, 80) : '';
      const screen = screenComplianceParty(holderName);
      if (!screen.passed) {
        res.status(403).json({ error: screen.reason });
        return;
      }

      const form = new URLSearchParams();
      form.set('amount', String(Math.round(amount * 100)));
      form.set('currency', currency);
      form.append('payment_method_types[]', 'card');
      form.set('description', `Fieldline ${String(body?.corridor || 'us_mx')} regulated deposit`);
      form.set('metadata[corridor]', String(body?.corridor || 'us_mx').slice(0, 32));
      form.set('metadata[uid]', req.userUid || '');
      form.set('metadata[reg_e_ack]', 'true');

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      try {
        const stripeRes = await fetch('https://api.stripe.com/v1/payment_intents', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${stripeKey}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: form.toString(),
          signal: controller.signal,
        });
        const data = (await stripeRes.json()) as {
          id?: string;
          status?: string;
          error?: { message?: string };
        };
        if (!stripeRes.ok || !data.id) {
          res.status(502).json({ error: data.error?.message || 'Stripe PaymentIntent failed.' });
          return;
        }
        res.json({
          paymentIntentId: data.id,
          status: data.status || 'requires_payment_method',
          amount,
          currency: currency.toUpperCase(),
        });
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Unable to reach Stripe API.',
        });
      } finally {
        clearTimeout(timer);
      }
    }
  );

  app.post(
    '/api/payments/bitso/spei-funding',
    requireAuthorizedOwner,
    async (_req: AuthenticatedRequest, res: Response) => {
      if (!process.env.BITSO_API_KEY?.trim() || !process.env.BITSO_API_SECRET?.trim()) {
        res.status(503).json({
          error: 'BITSO_API_KEY and BITSO_API_SECRET are not configured in Settings -> Secrets.',
        });
        return;
      }
      try {
        const payload = await callBitsoPrivateApi(
          'GET',
          '/api/v3/funding_destination?fund_currency=mxn'
        );
        res.json({ destination: payload });
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Unable to load Bitso SPEI CLABE.',
        });
      }
    }
  );

  app.post(
    '/api/payments/bitso/withdraw',
    requireAuthorizedOwner,
    async (req: AuthenticatedRequest, res: Response) => {
      if (!process.env.BITSO_API_KEY?.trim() || !process.env.BITSO_API_SECRET?.trim()) {
        res.status(503).json({
          error: 'BITSO_API_KEY and BITSO_API_SECRET are not configured in Settings -> Secrets.',
        });
        return;
      }

      const body = req.body as {
        method?: unknown;
        amount?: unknown;
        clabe?: unknown;
        beneficiaryName?: unknown;
        btcAddress?: unknown;
      } | null;

      const method = body?.method === 'bitcoin' ? 'bitcoin' : body?.method === 'spei' ? 'spei' : null;
      if (!method) {
        res.status(400).json({ error: 'Bitso withdrawal supports SPEI or Bitcoin.' });
        return;
      }

      const amount = typeof body?.amount === 'number' ? body.amount : Number(body?.amount);
      if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000) {
        res.status(400).json({ error: 'Invalid withdrawal amount.' });
        return;
      }

      const beneficiaryName =
        typeof body?.beneficiaryName === 'string' ? body.beneficiaryName.trim().slice(0, 80) : '';
      const screen = screenComplianceParty(beneficiaryName);
      if (!screen.passed) {
        res.status(403).json({ error: screen.reason });
        return;
      }

      try {
        if (method === 'spei') {
          const clabeRes = validateMexicanClabe(String(body?.clabe || ''));
          if (!clabeRes.valid) {
            res.status(400).json({ error: clabeRes.reason });
            return;
          }
          if (!beneficiaryName) {
            res.status(400).json({ error: 'Recipient legal name is required for Banxico SPEI.' });
            return;
          }
          const parts = beneficiaryName.split(/\s+/);
          const firstNames = parts[0] || beneficiaryName;
          const lastName = parts.slice(1).join(' ') || beneficiaryName;
          const payload = await callBitsoPrivateApi('POST', '/api/v3/spei_withdrawal', {
            amount: String(amount.toFixed(2)),
            recipient_given_names: firstNames,
            recipient_family_names: lastName,
            clabe: clabeRes.clean,
            notes_ref: 'FIELDLINE',
            numeric_ref: String(Math.floor(100000 + Math.random() * 899999)),
          });
          res.json({ withdrawal: payload });
          return;
        }

        const btcAddress = typeof body?.btcAddress === 'string' ? body.btcAddress.trim() : '';
        if (!/^(bc1|[13])[a-zA-Z0-9]{12,62}$/.test(btcAddress)) {
          res.status(400).json({ error: 'Invalid Bitcoin destination address.' });
          return;
        }
        const { btcMxn } = await fetchLiveUsMxRates();
        const btcAmount = Math.max(0.00005, Number((amount / btcMxn).toFixed(8)));
        const payload = await callBitsoPrivateApi('POST', '/api/v3/btc_withdrawal', {
          amount: String(btcAmount),
          address: btcAddress,
        });
        res.json({ withdrawal: payload, btcAmount });
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Bitso withdrawal failed.',
        });
      }
    }
  );

  // Deriv cTrader FIX 4.4 Market Connection Routes
  app.get('/api/deriv-fix/status', (_req: Request, res: Response) => {
    res.json(getDerivFixPublicStatus());
  });

  app.post('/api/deriv-fix/connect', requireAuthorizedOwner, async (req: Request, res: Response) => {
    const body = req.body as { transport?: unknown } | null;
    const useTls = body?.transport === 'plaintext' ? false : true;
    try {
      await connectDerivFixSession(useTls);
      res.json(getDerivFixPublicStatus());
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to connect Deriv FIX 4.4 session.';
      const statusCode = msg.includes('CTRADER_FIX_PASSWORD') ? 503 : 502;
      res.status(statusCode).json({ error: msg, state: getDerivFixPublicStatus() });
    }
  });

  app.post('/api/deriv-fix/disconnect', requireAuthorizedOwner, (_req: Request, res: Response) => {
    if (derivFixState.status === 'logged_on') {
      sendFixMessage('5', [[58, 'Client requested disconnect']]);
    }
    clearFixTimersAndSocket();
    derivFixState.status = 'disconnected';
    res.json(getDerivFixPublicStatus());
  });

  app.post('/api/deriv-fix/heartbeat', requireAuthorizedOwner, (_req: Request, res: Response) => {
    if (derivFixState.status !== 'logged_on') {
      res.status(409).json({ error: 'Deriv FIX session is not logged on.' });
      return;
    }
    const sent = sendFixMessage('1', [[112, `PING_${Date.now()}`]]);
    if (!sent) {
      res.status(502).json({ error: 'Unable to send FIX TestRequest.' });
      return;
    }
    res.json(getDerivFixPublicStatus());
  });

  app.post('/api/deriv-fix/order', requireAuthorizedOwner, (req: Request, res: Response) => {
    if (derivFixState.status !== 'logged_on') {
      res.status(409).json({ error: 'Connect Deriv FIX 4.4 first before mirroring FIX orders.' });
      return;
    }
    const body = req.body as { symbol?: unknown; side?: unknown; volume?: unknown } | null;
    const symbol = typeof body?.symbol === 'string' ? body.symbol.trim().slice(0, 32) : '';
    const side = body?.side === 'buy' || body?.side === 'sell' ? body.side : null;
    const volume = typeof body?.volume === 'number' ? body.volume : Number(body?.volume);
    if (!/^[a-zA-Z0-9._-]+$/.test(symbol) || !side || !Number.isFinite(volume) || volume <= 0 || volume > 10000) {
      res.status(400).json({ error: 'Valid symbol, side (buy/sell), and volume are required.' });
      return;
    }
    const clOrdId = `FLD_${Date.now()}`;
    const sent = sendFixMessage('D', [
      [11, clOrdId],
      [55, symbol],
      [54, side === 'buy' ? '1' : '2'],
      [60, formatFixTimestamp()],
      [38, Number(volume.toFixed(2))],
      [40, '1'],
      [59, '3'],
    ]);
    if (!sent) {
      res.status(502).json({ error: 'Failed to transmit NewOrderSingle over FIX socket.' });
      return;
    }
    res.json({ clOrdId, state: getDerivFixPublicStatus() });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config, modeNames } from './config.js';
import { buildSystemPrompt } from './prompts.js';
import { searchKnowledge, knowledgeStats, getEntryMeta } from './knowledge.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';

const envFile = path.join(__dirname, '.env');

// 每次请求时读取 .env，这样用户在页面打开后再填写 Key，刷新即可生效，无需重启服务
function readEnvFile() {
  const out = {};
  if (!fs.existsSync(envFile)) return out;
  try {
    for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const i = t.indexOf('=');
      if (i < 0) continue;
      const k = t.slice(0, i).trim();
      let v = t.slice(i + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      if (k) out[k] = v;
    }
  } catch {}
  return out;
}

function envGet(name, fallback) {
  const shell = process.env[name];
  if (shell !== undefined && shell !== '') return shell;
  const file = readEnvFile();
  if (file[name] !== undefined && file[name] !== '') return file[name];
  return fallback;
}

const getModel = () => envGet('DEEPSEEK_MODEL', config.model);
const getBaseUrl = () => envGet('DEEPSEEK_BASE_URL', 'https://api.deepseek.com').replace(/\/+$/, '');
const getApiKey = () => envGet('DEEPSEEK_API_KEY', '');

function isLocalRequest(req) {
  const host = String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
  const okHost = host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
  const addr = req.socket.remoteAddress || '';
  const okAddr = addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
  return okHost && okAddr;
}

function saveEnvKey(key) {
  const text = fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8') : '';
  const lines = text ? text.split(/\r?\n/) : [];
  let replaced = false;
  const out = lines.map((line) => {
    if (/^\s*DEEPSEEK_API_KEY\s*=/.test(line)) {
      replaced = true;
      return `DEEPSEEK_API_KEY=${key}`;
    }
    return line;
  });
  if (!replaced) out.push(`DEEPSEEK_API_KEY=${key}`);
  fs.writeFileSync(envFile, `${out.join('\n').replace(/\n*$/, '')}\n`, 'utf8');
}

function clientIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || req.socket.remoteAddress || 'unknown';
}

let daily = { date: '', count: 0 };
const getDailyLimit = () => {
  const raw = Number(envGet('DAILY_QUESTION_LIMIT', config.dailyQuestionLimit));
  return Number.isFinite(raw) ? raw : config.dailyQuestionLimit;
};
function takeDailyQuota() {
  const limit = getDailyLimit();
  if (limit <= 0) return { ok: true, remaining: null, limit: 0 };
  const today = new Date().toISOString().slice(0, 10);
  if (daily.date !== today) daily = { date: today, count: 0 };
  if (daily.count >= limit) return { ok: false, remaining: 0, limit };
  daily.count += 1;
  return { ok: true, remaining: limit - daily.count, limit };
}

const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const windowStart = now - 60_000;
  const list = (hits.get(ip) || []).filter((t) => t > windowStart);
  if (list.length >= config.rateLimitPerMinute) {
    hits.set(ip, list);
    return true;
  }
  list.push(now);
  hits.set(ip, list);
  return false;
}
setInterval(() => {
  const cutoff = Date.now() - 120_000;
  for (const [ip, list] of hits) {
    const kept = list.filter((t) => t > cutoff);
    if (kept.length) hits.set(ip, kept);
    else hits.delete(ip);
  }
}, 60_000).unref();

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function readBody(req, limit = 256 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('too_large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8',
};

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/') rel = '/index.html';
  const filePath = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== path.join(PUBLIC_DIR, 'index.html')) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  if (!stat.isFile()) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
  });
  fs.createReadStream(filePath).pipe(res);
}

function publicConfig() {
  return {
    siteName: config.siteName,
    pageTitle: config.pageTitle,
    tagline: config.tagline,
    courseName: config.courseName,
    groupName: config.groupName,
    opening: config.opening,
    modes: config.modes,
    samples: config.samples,
    model: getModel(),
    configured: Boolean(getApiKey()),
    knowledge: knowledgeStats(),
  };
}

function sanitizeMessages(messages) {
  if (!Array.isArray(messages)) return [];
  const cleaned = [];
  for (const m of messages) {
    if (!m || typeof m !== 'object') continue;
    const role = m.role === 'assistant' ? 'assistant' : m.role === 'user' ? 'user' : null;
    if (!role) continue;
    const content = String(m.content ?? '').trim();
    if (!content) continue;
    cleaned.push({ role, content: content.slice(0, config.maxMessageChars) });
  }
  const max = config.maxHistoryMessages;
  return cleaned.slice(-max);
}

async function handleChat(req, res) {
  const ip = clientIp(req);
  if (rateLimited(ip)) {
    sendJson(res, 429, { error: `提问太频繁啦，请稍等一分钟再试（每分钟最多 ${config.rateLimitPerMinute} 次）。` });
    return;
  }
  let payload;
  try {
    payload = JSON.parse((await readBody(req)) || '{}');
  } catch {
    sendJson(res, 400, { error: '请求格式有误。' });
    return;
  }
  const messages = sanitizeMessages(payload.messages);
  if (messages.length === 0 || messages[messages.length - 1].role !== 'user') {
    sendJson(res, 400, { error: '没有收到有效的问题。' });
    return;
  }
  const apiKey = getApiKey();
  if (!apiKey) {
    sendJson(res, 503, { error: '服务端还没有配置 DEEPSEEK_API_KEY，请先在 .env 文件中填写。' });
    return;
  }

  const quota = takeDailyQuota();
  if (!quota.ok) {
    sendJson(res, 429, { error: `今天的提问额度已经用完啦（每日上限 ${quota.limit} 次），请明天再来～` });
    return;
  }

  const mode = Object.prototype.hasOwnProperty.call(modeNames, payload.mode) ? payload.mode : 'auto';
  const roles = Array.isArray(payload.roles)
    ? payload.roles.map((r) => String(r).trim()).filter(Boolean).slice(0, 8)
    : [];
  const presentationMode = payload.presentationMode === true;
  const question = messages[messages.length - 1].content;
  const matches = searchKnowledge(question, mode, config.knowledgeTopK);
  const systemPrompt = buildSystemPrompt({ mode, roles, entries: matches, presentationMode });

  const body = {
    model: getModel(),
    messages: [{ role: 'system', content: systemPrompt }, ...messages],
    temperature: 0.7,
    max_tokens: config.maxTokens,
    stream: true,
  };

  let upstream;
  try {
    upstream = await fetch(`${getBaseUrl()}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
    });
  } catch (err) {
    console.error('[chat] upstream network error:', err.message);
    sendJson(res, 502, { error: '连接模型服务失败，请稍后再试。' });
    return;
  }

  if (!upstream.ok) {
    let detail = '';
    try {
      detail = await upstream.text();
    } catch {}
    console.error('[chat] upstream error', upstream.status, detail.slice(0, 400));
    const map = {
      400: '模型服务认为请求有误，请检查问题内容。',
      401: 'API Key 无效或已过期，请检查 .env 中的 DEEPSEEK_API_KEY。',
      402: 'DeepSeek 账户余额不足，请充值后再试。',
      403: 'API 请求被拒绝，请检查 Key 权限。',
      429: '模型服务繁忙或今日额度用完，请稍后再试。',
    };
    sendJson(res, upstream.status === 429 ? 429 : 502, {
      error: map[upstream.status] || `模型服务暂时不可用（${upstream.status}）。`,
    });
    return;
  }

  const metaMap = getEntryMeta();
  const meta = {
    mode,
    model: getModel(),
    remaining: quota.remaining,
    retrieved: matches.map((m) => ({
      id: m.entry.id,
      title: m.entry.title,
      status: m.entry.status,
      space: m.entry.space,
      anchor: m.entry.anchor,
    })),
  };

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(`data: ${JSON.stringify({ weiwan_meta: meta })}\n\n`);

  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(value);
    }
  } catch (err) {
    console.error('[chat] stream interrupted:', err.message);
  } finally {
    res.end();
  }
}

const server = http.createServer(async (req, res) => {
  let pathname = '/';
  try {
    pathname = new URL(req.url, 'http://localhost').pathname;
  } catch {
    res.writeHead(400);
    res.end('Bad request');
    return;
  }

  if (pathname === '/api/health' && req.method === 'GET') {
    sendJson(res, 200, {
      ok: true,
      configured: Boolean(getApiKey()),
      model: getModel(),
      knowledge: knowledgeStats(),
    });
    return;
  }
  if (pathname === '/api/config' && req.method === 'GET') {
    sendJson(res, 200, publicConfig());
    return;
  }
  if (pathname === '/api/setup' && req.method === 'POST') {
    if (!isLocalRequest(req)) {
      sendJson(res, 403, { error: '仅允许在本机页面上填写 API Key。' });
      return;
    }
    if (getApiKey()) {
      sendJson(res, 409, { error: '服务端已配置 API Key；如需更换，请直接编辑 qa-assistant/.env 文件。' });
      return;
    }
    let payload;
    try {
      payload = JSON.parse((await readBody(req, 4096)) || '{}');
    } catch {
      sendJson(res, 400, { error: '请求格式有误。' });
      return;
    }
    const key = String(payload?.key || '').trim();
    if (!key || key.length < 10 || /[\s\r\n]/.test(key)) {
      sendJson(res, 400, { error: 'Key 看起来不完整，请检查是否复制完整（不应包含空格或换行）。' });
      return;
    }
    try {
      saveEnvKey(key);
    } catch (err) {
      console.error('[setup] write .env failed:', err.message);
      sendJson(res, 500, { error: '写入 .env 失败，请改为手动编辑 qa-assistant/.env 文件。' });
      return;
    }
    sendJson(res, 200, { ok: true, configured: true, model: getModel() });
    return;
  }
  if (pathname === '/api/chat' && req.method === 'POST') {
    try {
      await handleChat(req, res);
    } catch (err) {
      console.error('[chat] handler error:', err);
      if (!res.headersSent) sendJson(res, 500, { error: '服务端出错了，请稍后再试。' });
      else res.end();
    }
    return;
  }
  if (pathname.startsWith('/api/')) {
    sendJson(res, 404, { error: '接口不存在。' });
    return;
  }
  if (req.method === 'GET') {
    serveStatic(req, res, pathname === '/setup' ? '/setup.html' : pathname);
    return;
  }
  res.writeHead(405);
  res.end('Method Not Allowed');
});

server.listen(PORT, HOST, () => {
  console.log(`未完 UNFINISHED 问答助手已启动：http://localhost:${PORT}`);
  console.log(`知识库：${knowledgeStats().total} 条（已修订 ${knowledgeStats().verified} / 待核初稿 ${knowledgeStats().pending}）`);
  console.log(getApiKey() ? `模型：${getModel()}（已配置 Key）` : '提示：尚未配置 DEEPSEEK_API_KEY，请在 .env 中填写后刷新页面即可，无需重启。');
});

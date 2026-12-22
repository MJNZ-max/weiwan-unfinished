// Netlify Edge Function：/api/*（免绑卡部署方案）
// 运行在 Deno 边缘运行时：静态文件由 Netlify CDN 直接提供 public/，这里只处理 API。
// 知识库与基础系统提示词在构建时内嵌到 lib/generated/knowledge-data.js（Edge 没有文件系统）。
import { config, modeNames } from '../../config.js';
import {
  parseEntries,
  buildKnowledgeIndex,
  searchInIndex,
  knowledgeStatsOf,
} from '../../lib/knowledge-core.js';
import { buildSystemPrompt } from '../../lib/prompts-core.js';
import { KNOWLEDGE_FILES, BASE_PROMPT } from '../../lib/generated/knowledge-data.js';

const entries = KNOWLEDGE_FILES.flatMap((f) => parseEntries(f.content, f.status));
const knowledge = buildKnowledgeIndex(entries);

// 读取环境变量：优先 Netlify 运行时，其次 Deno，最后 Node（便于在本地用 Node 直接单测本文件）。
function readEnv(name, fallback = '') {
  try {
    if (globalThis.Netlify?.env?.get) {
      const v = globalThis.Netlify.env.get(name);
      if (v !== undefined && v !== '') return v;
    }
  } catch {}
  try {
    if (typeof Deno !== 'undefined' && Deno.env?.get) {
      const v = Deno.env.get(name);
      if (v !== undefined && v !== '') return v;
    }
  } catch {}
  try {
    if (typeof process !== 'undefined' && process.env && process.env[name]) return process.env[name];
  } catch {}
  return fallback;
}

const getModel = () => readEnv('DEEPSEEK_MODEL', config.model);
const getBaseUrl = () => readEnv('DEEPSEEK_BASE_URL', 'https://api.deepseek.com').replace(/\/+$/, '');
const getApiKey = () => readEnv('DEEPSEEK_API_KEY', '');

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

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
    knowledge: knowledgeStatsOf(entries),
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
  return cleaned.slice(-config.maxHistoryMessages);
}

function clientIp(request) {
  const h = request.headers;
  return (
    h.get('x-nf-client-connection-ip') ||
    String(h.get('x-forwarded-for') || '').split(',')[0].trim() ||
    'unknown'
  );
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
  // 顺手清理过期的 IP 记录，避免孤立实例内存持续增长
  if (hits.size > 2000) {
    for (const [key, times] of hits) {
      if (!times.some((t) => t > now - 120_000)) hits.delete(key);
    }
  }
  return false;
}

let daily = { date: '', count: 0 };
const getDailyLimit = () => {
  const raw = Number(readEnv('DAILY_QUESTION_LIMIT', config.dailyQuestionLimit));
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

async function handleChat(request) {
  const ip = clientIp(request);
  if (rateLimited(ip)) {
    return json({ error: `提问太频繁啦，请稍等一分钟再试（每分钟最多 ${config.rateLimitPerMinute} 次）。` }, 429);
  }

  let payload;
  try {
    payload = JSON.parse((await request.text()) || '{}');
  } catch {
    return json({ error: '请求格式有误。' }, 400);
  }
  const messages = sanitizeMessages(payload.messages);
  if (messages.length === 0 || messages[messages.length - 1].role !== 'user') {
    return json({ error: '没有收到有效的问题。' }, 400);
  }
  const apiKey = getApiKey();
  if (!apiKey) {
    return json({ error: '服务端还没有配置 DEEPSEEK_API_KEY，请在 Netlify 站点环境变量中设置。' }, 503);
  }

  const quota = takeDailyQuota();
  if (!quota.ok) {
    return json({ error: `今天的提问额度已经用完啦（每日上限 ${quota.limit} 次），请明天再来～` }, 429);
  }

  const mode = Object.prototype.hasOwnProperty.call(modeNames, payload.mode) ? payload.mode : 'auto';
  const roles = Array.isArray(payload.roles)
    ? payload.roles.map((r) => String(r).trim()).filter(Boolean).slice(0, 8)
    : [];
  const presentationMode = payload.presentationMode === true;
  const question = messages[messages.length - 1].content;
  const matches = searchInIndex(knowledge, question, mode, config.knowledgeTopK);
  const systemPrompt = buildSystemPrompt({
    basePrompt: BASE_PROMPT,
    mode,
    roles,
    entries: matches,
    modeNames,
    presentationMode,
  });

  const body = {
    model: getModel(),
    messages: [{ role: 'system', content: systemPrompt }, ...messages],
    temperature: 0.7,
    max_tokens: config.maxTokens,
    stream: true,
  };

  const abort = new AbortController();
  let upstream;
  try {
    upstream = await fetch(`${getBaseUrl()}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: abort.signal,
    });
  } catch (err) {
    console.error('[chat] upstream network error:', err?.message);
    return json({ error: '连接模型服务失败，请稍后再试。' }, 502);
  }

  if (!upstream.ok) {
    let detail = '';
    try {
      detail = await upstream.text();
    } catch {}
    console.error('[chat] upstream error', upstream.status, detail.slice(0, 400));
    const map = {
      400: '模型服务认为请求有误，请检查问题内容。',
      401: 'API Key 无效或已过期，请检查站点环境变量中的 DEEPSEEK_API_KEY。',
      402: 'DeepSeek 账户余额不足，请充值后再试。',
      403: 'API 请求被拒绝，请检查 Key 权限。',
      429: '模型服务繁忙或今日额度用完，请稍后再试。',
    };
    return json({ error: map[upstream.status] || `模型服务暂时不可用（${upstream.status}）。` }, upstream.status === 429 ? 429 : 502);
  }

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

  const encoder = new TextEncoder();
  const reader = upstream.body.getReader();
  const stream = new ReadableStream({
    async start(controller) {
      controller.enqueue(encoder.encode(`data: ${JSON.stringify({ weiwan_meta: meta })}\n\n`));
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          controller.enqueue(value);
        }
      } catch (err) {
        console.error('[chat] stream interrupted:', err?.message);
      } finally {
        try {
          controller.close();
        } catch {}
      }
    },
    cancel() {
      abort.abort();
      reader.cancel().catch(() => {});
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}

export default async function handler(request) {
  const url = new URL(request.url);
  const pathname = url.pathname;
  const method = request.method;

  try {
    if (pathname === '/api/health' && method === 'GET') {
      return json({
        ok: true,
        configured: Boolean(getApiKey()),
        model: getModel(),
        knowledge: knowledgeStatsOf(entries),
      });
    }
    if (pathname === '/api/config' && method === 'GET') {
      return json(publicConfig());
    }
    if (pathname === '/api/setup') {
      return json(
        { error: '公网部署无需本机配置页面；请直接在 Netlify 站点设置中配置环境变量 DEEPSEEK_API_KEY。' },
        403
      );
    }
    if (pathname === '/api/chat' && method === 'POST') {
      return await handleChat(request);
    }
    return json({ error: '接口不存在。' }, 404);
  } catch (err) {
    console.error('[api] handler error:', err);
    return json({ error: '服务端出错了，请稍后再试。' }, 500);
  }
}

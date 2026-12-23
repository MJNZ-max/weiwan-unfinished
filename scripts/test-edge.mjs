// 本地用 Node 直接测试 Netlify Edge Function 的 handler 逻辑（不依赖 Deno / Netlify CLI）。
// 用法：node scripts/test-edge.mjs
// 会读取本机 .env 中的 DEEPSEEK_API_KEY 做一次真实流式问答（会产生少量 API 调用）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function loadEnvFile() {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i < 0) continue;
    const k = t.slice(0, i).trim();
    let v = t.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (k && !process.env[k]) process.env[k] = v;
  }
}
loadEnvFile();

const { default: handler } = await import('../netlify/edge-functions/api.js');

const req = (pathname, init) => new Request(`https://weiwan-unfinished.netlify.app${pathname}`, init);
let failures = 0;
function check(name, cond, extra = '') {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) failures++;
}

// 1) health / config
let r = await handler(req('/api/health'));
let data = await r.json();
check('health 200', r.status === 200);
check('knowledge 145/145/0', data.knowledge?.total === 145 && data.knowledge?.verified === 145 && data.knowledge?.pending === 0, JSON.stringify(data.knowledge));
check('configured true (local .env key loaded)', data.configured === true);

r = await handler(req('/api/config'));
data = await r.json();
check('config 200 + modes 5 + samples', r.status === 200 && data.modes?.length === 5 && data.samples?.knowledge?.length > 0);
check('config does not expose key', !JSON.stringify(data).includes('sk-'));

// 2) setup blocked in cloud mode
r = await handler(req('/api/setup', { method: 'POST', body: '{"key":"sk-test-1234567890"}' }));
check('cloud /api/setup 403', r.status === 403);

// 3) unknown api 404
r = await handler(req('/api/nope'));
check('unknown api 404', r.status === 404);

// 4) invalid chat 400
r = await handler(req('/api/chat', { method: 'POST', body: JSON.stringify({ messages: [] }) }));
check('empty messages 400', r.status === 400);

// 5) missing key -> 503
const savedKey = process.env.DEEPSEEK_API_KEY;
delete process.env.DEEPSEEK_API_KEY;
r = await handler(req('/api/chat', { method: 'POST', body: JSON.stringify({ messages: [{ role: 'user', content: '你好' }] }) }));
check('chat without key 503', r.status === 503, (await r.json()).error);
process.env.DEEPSEEK_API_KEY = savedKey;

// 6) real streaming chat (knowledge)
if (savedKey) {
  r = await handler(
    req('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'knowledge',
        messages: [{ role: 'user', content: '法默尔《公共行政的语言》初版于哪一年？' }],
      }),
    })
  );
  check('stream chat 200 + text/event-stream', r.status === 200 && (r.headers.get('content-type') || '').includes('text/event-stream'));
  const text = await r.text();
  const lines = text.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim());
  let meta = null;
  let answer = '';
  for (const line of lines) {
    if (line === '[DONE]') continue;
    try {
      const p = JSON.parse(line);
      if (p.weiwan_meta) meta = p.weiwan_meta;
      else if (p.choices?.[0]?.delta?.content) answer += p.choices[0].delta.content;
    } catch {}
  }
  check('meta.retrieved contains Q031 (verified)', Boolean(meta?.retrieved?.some((e) => e.id === 'Q031')), JSON.stringify(meta?.retrieved?.map((e) => e.id)));
  check('meta has mode/model/remaining', meta?.mode === 'knowledge' && Boolean(meta?.model) && 'remaining' in (meta || {}));
  check('answer mentions 1995', answer.includes('1995'), answer.replace(/\s+/g, ' ').slice(0, 120));
  console.log('\n--- answer preview ---\n' + answer.replace(/\s+/g, ' ').slice(0, 260));
} else {
  console.log('SKIP real chat: no DEEPSEEK_API_KEY in .env');
}

// 7) 课堂简明模式（presentationMode）：提示词开关与真实流式请求
{
  const { buildSystemPrompt, BRIEF_RULE } = await import('../lib/prompts-core.js');
  const names = { auto: '自动探索', knowledge: '知识星海', discourse: '话语解构', roundtable: '众声圆桌', resonance: '思想回响' };
  const pDefault = buildSystemPrompt({ basePrompt: 'BASE', mode: 'knowledge', modeNames: names });
  const pBrief = buildSystemPrompt({ basePrompt: 'BASE', mode: 'knowledge', modeNames: names, presentationMode: true });
  check('prompt default excludes brief rule', !pDefault.includes(BRIEF_RULE));
  check('prompt presentationMode includes brief rule', pBrief.includes('课堂演示模式') && pBrief.includes('200–300字'));

  if (savedKey) {
    r = await handler(
      req('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'knowledge',
          presentationMode: true,
          messages: [{ role: 'user', content: '法默尔《公共行政的语言》初版于哪一年？' }],
        }),
      })
    );
    check('presentationMode stream 200 + SSE', r.status === 200 && (r.headers.get('content-type') || '').includes('text/event-stream'));
    const text = await r.text();
    let meta = null;
    let answer = '';
    for (const line of text.split('\n').filter((l) => l.startsWith('data:'))) {
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      try {
        const p = JSON.parse(data);
        if (p.weiwan_meta) meta = p.weiwan_meta;
        else if (p.choices?.[0]?.delta?.content) answer += p.choices[0].delta.content;
      } catch {}
    }
    check('presentationMode answer mentions 1995', answer.includes('1995'), answer.replace(/\s+/g, ' ').slice(0, 100));
    check('presentationMode meta.retrieved present', Array.isArray(meta?.retrieved) && meta.retrieved.length > 0);
  } else {
    console.log('SKIP presentationMode real chat: no DEEPSEEK_API_KEY in .env');
  }
}

console.log(`\n${failures === 0 ? 'ALL PASS' : failures + ' FAILED'}`);
process.exit(failures === 0 ? 0 : 1);

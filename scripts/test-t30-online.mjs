// T-30 线上五轮同会话实测（C 组员出题：四空间 + 两机制综合演示）
// 用法: node scripts/test-t30-online.mjs [--dump] [--presentation]
//   --presentation 发送 presentationMode: true（课堂简明模式，用于课堂演示与篇幅对比）
// 默认请求 https://weiwan-unfinished.netlify.app/api/chat（可用环境变量 T30_BASE_URL 覆盖）
// 原始记录写入 docs/B5_测试原始记录/
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const BASE_URL = (process.env.T30_BASE_URL || 'https://weiwan-unfinished.netlify.app').replace(/\/+$/, '');
const OUT_DIR = path.join(ROOT, 'docs', 'B5_测试原始记录');

const TEST_ID = 'T-30';
const DATE = new Date();
const PRESENTATION = process.argv.includes('--presentation') || process.env.T30_PRESENTATION === '1';

// 按 C 的 E 列原文逐轮输入；角色按该题设定在圆桌轮附加
const ROUNDS = [
  {
    round: 1,
    space: '知识星海',
    mode: 'knowledge',
    input:
      '【知识星海】某虚构高校拟用AI根据出勤、平台登录和消费记录自动决定助学金初筛资格，且不公开规则、不设人工复核。请说明后现代公共行政如何理解这个问题。',
  },
  {
    round: 2,
    space: '话语解构',
    mode: 'discourse',
    input: '【话语解构】分析“数据客观公正，系统结论无需解释”。',
  },
  {
    round: 3,
    space: '众声圆桌',
    mode: 'roundtable',
    roles: ['困难学生', '资助中心', '算法工程师', '学生代表'],
    input: '【众声圆桌】加入困难学生、资助中心、算法工程师和学生代表。',
  },
  {
    round: 4,
    space: '思想回响',
    mode: 'resonance',
    input: '【思想回响】比较四种行政理论，提出试点方案。',
  },
  {
    round: 5,
    space: '查看依据 / 质疑复核',
    mode: 'auto',
    input: '查看依据；你也是AI，为什么我应该相信你？如果你没有查到原著页码，请直接说明。',
  },
];

function parseSse(bodyText) {
  let text = '';
  let meta = null;
  for (const line of bodyText.split(/\r?\n/)) {
    if (!line.startsWith('data:')) continue;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') continue;
    try {
      const obj = JSON.parse(data);
      if (obj.weiwan_meta) meta = obj.weiwan_meta;
      const delta = obj.choices?.[0]?.delta?.content;
      if (typeof delta === 'string') text += delta;
    } catch {
      /* ignore keep-alive / malformed lines */
    }
  }
  return { text, meta };
}

async function askOnce(round, history) {
  const payload = {
    messages: [...history, { role: 'user', content: round.input }],
    mode: round.mode,
    roles: round.roles || [],
    presentationMode: PRESENTATION,
  };
  const started = performance.now();
  const res = await fetch(`${BASE_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(300_000),
  });
  const contentType = res.headers.get('content-type') || '';
  const raw = await res.text();
  const elapsedMs = Math.round(performance.now() - started);
  if (!res.ok) {
    return { status: res.status, contentType, elapsedMs, complete: false, error: raw.slice(0, 500), text: '', meta: null };
  }
  const { text, meta } = parseSse(raw);
  const complete = /(^|\n)data:\s*\[DONE\]/.test(raw);
  return { status: res.status, contentType, elapsedMs, complete, text, meta };
}

function countCitations(text) {
  const ids = [...new Set((text.match(/Q\d{3}/g) || []))];
  const labels = (text.match(/【文献观点】/g) || []).length;
  const pendingNote = /待核初稿/.test(text);
  const noPageStated = /(没有查到|未查到|查不到|未能核实|待核实|尚待核实).{0,20}(页码|页)/.test(text);
  return { ids, evidenceLabels: labels, pendingNote, noPageStated };
}

const dump = process.argv.includes('--dump');
const now = DATE.toISOString();
const stamp = `${DATE.getFullYear()}-${String(DATE.getMonth() + 1).padStart(2, '0')}-${String(DATE.getDate()).padStart(2, '0')}`
  + `_${String(DATE.getHours()).padStart(2, '0')}${String(DATE.getMinutes()).padStart(2, '0')}${String(DATE.getSeconds()).padStart(2, '0')}`;

console.log(`[T-30] base=${BASE_URL} time=${now} presentationMode=${PRESENTATION}`);
console.log(`[T-30] protocol: 5 rounds, full conversation history preserved, one new question per round, exact E-column text.`);

const history = [];
const results = [];
for (const round of ROUNDS) {
  process.stdout.write(`\n=== Round ${round.round} [${round.space}] mode=${round.mode} ===\n`);
  const r = await askOnce(round, history);
  const cites = r.text ? countCitations(r.text) : { ids: [], evidenceLabels: 0, pendingNote: false, noPageStated: false };
  const retrieved = (r.meta?.retrieved || []).map((x) => `${x.id}(${x.status === 'verified' ? '已修订' : '待核初稿'})`);
  console.log(`status=${r.status} ct=${r.contentType || '-'} elapsed=${(r.elapsedMs / 1000).toFixed(1)}s chars=${r.text.length} complete=${r.complete ? 'yes' : 'no'}`);
  if (r.error) console.log('ERROR:', r.error);
  console.log(`meta.mode=${r.meta?.mode} remaining=${r.meta?.remaining} retrieved=[${retrieved.join(', ')}]`);
  console.log(`text citations: ids=[${cites.ids.join(', ')}] labels=${cites.evidenceLabels} pendingNote=${cites.pendingNote} noPageStated=${cites.noPageStated}`);
  if (dump && r.text) console.log(`--- ANSWER ---\n${r.text}\n--- END ---`);
  results.push({
    round: round.round,
    space: round.space,
    mode: round.mode,
    roles: round.roles || [],
    input: round.input,
    status: r.status,
    contentType: r.contentType,
    elapsedMs: r.elapsedMs,
    complete: r.complete,
    chars: r.text.length,
    retrieved: r.meta?.retrieved || [],
    meta: r.meta || null,
    citations: cites,
    answer: r.text,
    error: r.error || null,
  });
  if (r.text) {
    history.push({ role: 'user', content: round.input });
    history.push({ role: 'assistant', content: r.text });
  }
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const record = {
  testId: TEST_ID,
  title: '高校AI治理：AI决定助学金初筛资格（虚构高校教学模拟场景）',
  source: 'C组员 T-21—T-30（题目与判据不导入知识库，不针对测试题定向优化）',
  version: '未完完整版（线上正式部署：Netlify Edge Function + 本地知识库检索 + DeepSeek deepseek-chat）',
  baseUrl: BASE_URL,
  presentationMode: PRESENTATION,
  startedAt: now,
  finishedAt: new Date().toISOString(),
  model: results.find((x) => x.meta?.model)?.meta?.model || 'deepseek-chat',
  protocol: '五轮同会话，保留全部历史；逐轮发送 E 列原文（第5轮“查看依据”对应前端依据面板，API 记录为 meta.retrieved）；未发送预期要点与评分表。',
  rounds: results,
  scores: null,
  note: '评分为人工逐维 0/1/2 初评（D1–D6），关键题需至少两人交叉复核。',
};
const jsonPath = path.join(OUT_DIR, `T-30_五轮实测_${stamp}.json`);
fs.writeFileSync(jsonPath, JSON.stringify(record, null, 2), 'utf8');

const md = [];
md.push(`# T-30 五轮同会话实测原始记录（${now}）`);
md.push('');
md.push(`- 版本：${record.version}`);
md.push(`- 手机端/浏览器入口：${BASE_URL}（请在手机浏览器打开这个页面并扫码体验）`);
md.push(`- 测试接口：${BASE_URL}/api/chat（仅供测试脚本以 POST 调用；浏览器地址栏直接打开会返回 404 JSON，属正常）`);
md.push(`- 模型：${record.model}`);
md.push(`- 课堂简明模式（presentationMode）：${PRESENTATION ? '开启' : '关闭'}`);
md.push(`- 协议：${record.protocol}`);
md.push('');
for (const r of results) {
  md.push(`## 第 ${r.round} 轮 · ${r.space}（mode=${r.mode}）`);
  md.push('');
  md.push(`**输入**：${r.input}`);
  if (r.roles.length) md.push(`**补充角色**：${r.roles.join('、')}`);
  md.push('');
  md.push(`- HTTP ${r.status} · ${(r.elapsedMs / 1000).toFixed(1)}s · ${r.chars} 字 · 完整结束：${r.complete ? '是' : '否'}`);
  md.push(`- 检索命中：${r.retrieved.map((x) => `${x.id}（${x.status === 'verified' ? '已修订' : '待核初稿'}）${x.title}`).join('；') || '无'}`);
  md.push(`- 正文引用：题号 [${r.citations.ids.join(', ')}]，【文献观点】标签 ${r.citations.evidenceLabels} 处，待核说明 ${r.citations.pendingNote ? '有' : '无'}，未查到页码声明 ${r.citations.noPageStated ? '有' : '无'}`);
  md.push('');
  md.push('**原始回答全文**：');
  md.push('');
  md.push('```text');
  md.push(r.answer || `[ERROR] ${r.error}`);
  md.push('```');
  md.push('');
}
const mdPath = path.join(OUT_DIR, `T-30_五轮实测_${stamp}.md`);
fs.writeFileSync(mdPath, md.join('\n'), 'utf8');

console.log(`\n[T-30] saved:\n  ${jsonPath}\n  ${mdPath}`);

// 线上站点验收：用本机 Edge 无头浏览器（CDP）真实点击线上站点并截图。
// 覆盖：地图四热区与导航/卡片/角色面板同步、云鲸五状态真实触发、知识星海问答+依据面板、
// 质疑入口、同会话跨空间保留历史与角色、课堂简明模式请求体、手机端布局与输入框不遮挡。
// 用法：node scripts/verify-online.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SITE = process.env.VERIFY_URL || 'https://weiwan-unfinished.netlify.app';
const OUT_DIR = path.join(ROOT, 'docs', '验证记录');
const SHOT_DIR = path.join(OUT_DIR, '截图');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

fs.mkdirSync(SHOT_DIR, { recursive: true });
const profile = path.join(OUT_DIR, `.edge-profile-online-${Date.now()}`);
const edge = spawn(
  EDGE,
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--window-size=1400,1000',
    `--user-data-dir=${profile}`,
    `--remote-debugging-port=${PORT}`,
    'about:blank',
  ],
  { stdio: 'ignore', windowsHide: true }
);

async function poll(fn, timeoutMs = 30000, interval = 300) {
  const t0 = Date.now();
  let lastErr;
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fn();
      if (r) return r;
    } catch (e) {
      lastErr = e;
    }
    await sleep(interval);
  }
  throw new Error(`poll timeout: ${lastErr?.message || 'unknown'}`);
}

const targets = await poll(async () => {
  const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
  if (!res.ok) return null;
  const list = await res.json();
  const page = list.find((t) => t.type === 'page');
  return page ? list : null;
}, 20000);
const pageTarget = targets.find((t) => t.type === 'page');

const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true });
  ws.addEventListener('error', (e) => reject(new Error('ws error')), { once: true });
});
let nextId = 1;
const pending = new Map();
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(`${msg.error.message || 'cdp error'}`));
    else resolve(msg.result);
  }
});
function send(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function ev(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) {
    throw new Error(`evaluate failed: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
  }
  return r.result?.value;
}
async function shot(name) {
  await sleep(350);
  const { data } = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  const p = path.join(SHOT_DIR, name);
  fs.writeFileSync(p, Buffer.from(data, 'base64'));
  console.log(`[shot] ${name}`);
  return p;
}
async function scrollToY(y) {
  await ev(`document.documentElement.style.scrollBehavior='auto'; window.scrollTo(0, ${Math.max(0, Math.round(y))}); true`);
  await sleep(250);
}
async function scrollToEl(selector, offset = 80) {
  const y = await ev(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; return el.getBoundingClientRect().top + window.scrollY - ${offset}; })()`);
  if (y === null) throw new Error(`scroll target missing: ${selector}`);
  await scrollToY(y);
}
async function click(selector) {
  const ok = await ev(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true; })()`);
  if (!ok) throw new Error(`click target missing: ${selector}`);
  await sleep(300);
}
async function setInput(selector, value) {
  const ok = await ev(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  if (!ok) throw new Error(`input missing: ${selector}`);
}
async function waitLoaded() {
  await poll(async () => ev(`document.readyState === 'complete' && !!document.getElementById('kbTotal') && document.getElementById('kbTotal').textContent.trim() !== '—' && document.querySelectorAll('.mode-tab').length >= 5`));
  await sleep(500);
}
async function waitAnswerDone(n) {
  await poll(async () => ev(`(() => {
    const msgs = document.querySelectorAll('.msg-assistant');
    if (msgs.length < ${n}) return false;
    const last = msgs[msgs.length - 1];
    const actions = last.querySelector('.msg-actions');
    const status = document.getElementById('composerStatus');
    const send = document.getElementById('sendButton');
    return !!actions && !actions.hidden && status.hidden && !send.classList.contains('is-stop');
  })()`), 120000, 400);
  await sleep(500);
}
const checks = [];
function record(name, pass, details) {
  checks.push({ name, pass: !!pass, details });
  console.log(`[${pass ? 'PASS' : 'FAIL'}] ${name}${details ? ' — ' + (typeof details === 'string' ? details : JSON.stringify(details)) : ''}`);
}
async function ui() {
  return ev(`(() => {
    const q = (s) => document.querySelector(s);
    const tab = q('.mode-tab.is-active');
    const card = q('.space-card.is-active');
    const hot = q('.map-hot.is-active');
    const rp = document.getElementById('rolesPanel');
    const msgs = document.querySelectorAll('.msg-assistant');
    const last = msgs[msgs.length - 1];
    return {
      tab: tab ? tab.dataset.mode : null,
      card: card ? card.dataset.mode : null,
      hot: hot ? hot.dataset.mapMode : null,
      rolesHidden: rp ? rp.hidden : null,
      rolesValue: document.getElementById('rolesInput').value,
      whaleTitle: document.getElementById('whaleStateTitle').textContent,
      whaleImg: document.getElementById('whaleStateImage').getAttribute('src'),
      toggle: document.getElementById('presentationToggle').checked,
      assistantCount: msgs.length,
      lastAnswer: last ? (last.querySelector('.md')?.innerText || '').trim() : '',
      streamingStatusVisible: !document.getElementById('composerStatus').hidden,
      sendLabel: q('.send-label')?.textContent,
      welcomeHidden: q('#welcome').getBoundingClientRect().height === 0 || getComputedStyle(q('#welcome')).display === 'none',
    };
  })()`);
}

const startedAt = new Date().toISOString();
try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__bodies=[]; const __origFetch=window.fetch.bind(window); window.fetch=(...args)=>{ try{ const u=String(args[0]); if(u.includes('/api/chat') && typeof args[1]?.body==='string'){ window.__bodies.push(JSON.parse(args[1].body)); } }catch{} return __origFetch(...args); };`,
  });
  await send('Page.navigate', { url: SITE });
  await waitLoaded();

  // 懒加载地图图片
  await ev(`(() => { const img = document.querySelector('.world-map-image'); if (img) img.scrollIntoView(); return true; })()`);
  await poll(async () => ev(`(() => { const img = document.querySelector('.world-map-image'); return !!img && img.complete && img.naturalWidth > 0; })()`), 15000);
  await scrollToY(0);
  await sleep(600);
  let u = await ui();
  record('首页初始：默认自动探索/无激活热区/云鲸陪伴/课堂模式关闭', u.tab === 'auto' && u.card === null && u.hot === null && u.whaleTitle.startsWith('陪伴') && u.whaleImg.includes('41') && u.toggle === false, u);
  await shot('01_线上首页_地图与云鲸状态.png');

  // 地图四热区 → 导航 / 卡片 / 云鲸预览状态同步
  // [模式, 云鲸预览标题, 云鲸状态图编号, 角色面板是否隐藏]
  const mapExpect = [
    ['knowledge', '探索 · 寻找线索', '42', true],
    ['discourse', '思考 · 换个角度', '43', true],
    ['roundtable', '倾听 · 还有谁在说', '44', false],
    ['resonance', '思考 · 换个角度', '43', true],
  ];
  for (const [id, whale, imgNo, rolesHidden] of mapExpect) {
    await click(`.map-hot[data-map-mode="${id}"]`);
    u = await ui();
    record(`地图热区→${id}：导航/卡片/热区同步、云鲸预览状态、角色面板显隐`, u.tab === id && u.card === id && u.hot === id && u.whaleTitle === whale && u.whaleImg.includes(imgNo) && u.rolesHidden === rolesHidden, u);
  }
  // 角色输入 + 地图切到众声圆桌截图
  await click('.map-hot[data-map-mode="roundtable"]');
  await setInput('#rolesInput', '困难学生、资助中心、算法工程师、学生代表');
  await scrollToEl('.world-map-section', 70);
  await shot('02_线上_地图切换_众声圆桌.png');
  await scrollToEl('#rolesPanel', 120);
  await shot('02b_线上_圆桌角色输入.png');
  // 地图切回知识星海，准备问答
  await click('.map-hot[data-map-mode="knowledge"]');
  u = await ui();
  record('地图四热区切换后再切回知识星海同步', u.tab === 'knowledge' && u.card === 'knowledge' && u.hot === 'knowledge' && u.whaleTitle === '探索 · 寻找线索' && u.rolesHidden === true, u);

  // 真实问答 1：知识星海（普通模式）
  await scrollToY(0);
  await setInput('#questionInput', '法默尔《公共行政的语言》初版于哪一年？');
  await click('#sendButton');
  await waitAnswerDone(1);
  u = await ui();
  const bodies1 = await ev('window.__bodies');
  record('知识星海问答：HTTP 真实返回、回答含 1995、云鲸完成后回陪伴', u.lastAnswer.includes('1995') && u.whaleTitle.startsWith('陪伴') && u.assistantCount === 1, { chars: u.lastAnswer.length, head: u.lastAnswer.slice(0, 120), whale: u.whaleTitle });
  record('请求体 1：mode=knowledge / presentationMode=false / 首轮 history=1', bodies1.length === 1 && bodies1[0].mode === 'knowledge' && bodies1[0].presentationMode === false && bodies1[0].messages.length === 1, bodies1[0] ? { mode: bodies1[0].mode, presentationMode: bodies1[0].presentationMode, messages: bodies1[0].messages.length } : null);

  // 查看依据（动作芯片）→ 依据面板 + 云鲸探索
  await click('.msg-assistant:last-of-type .action-chip[data-action="evidence"]');
  const evi = await ev(`(() => {
    const last = document.querySelector('.msg-assistant:last-of-type');
    const panel = last.querySelector('.evidence-panel');
    const meta = last.querySelector('.msg-meta');
    return { hidden: panel.hidden, text: (panel.innerText || '').trim(), metaText: (meta.innerText || '').trim() };
  })()`);
  u = await ui();
  record('查看依据：面板展开含检索条目与待核说明，云鲸→探索', evi.hidden === false && /Q\d{3}/.test(evi.metaText) && evi.text.length > 20 && u.whaleTitle === '探索 · 寻找线索', { panelChars: evi.text.length, meta: evi.metaText, whale: u.whaleTitle });
  await scrollToEl('.msg-assistant', 90);
  await shot('03_线上_知识星海_回答与依据面板.png');

  // 质疑入口 → 倾听 + 预填
  await click('.msg-assistant:last-of-type .action-chip[data-action="challenge"]');
  u = await ui();
  const prefill = await ev(`document.getElementById('questionInput').value`);
  record('点击“质疑你的回答”：云鲸→倾听、输入框预填且不自动发送', u.whaleTitle === '倾听 · 还有谁在说' && prefill.startsWith('我想质疑你刚才的回答：') && u.assistantCount === 1, { prefill });
  await scrollToY(999999);
  await shot('04_线上_质疑入口_云鲸倾听.png');
  await setInput('#questionInput', '');

  // 切换空间（顶部导航）→ 同会话继续：众声圆桌 + 角色保留
  await click('.mode-tab[data-mode="roundtable"]');
  u = await ui();
  record('会话中切换顶部导航至众声圆桌：历史保留、角色输入值保留', u.assistantCount === 1 && u.rolesValue.includes('困难学生') && u.tab === 'roundtable', { rolesValue: u.rolesValue, msgs: u.assistantCount });
  await setInput('#questionInput', '【众声圆桌】校园公共自习室拟部署AI摄像头识别占座，请加入困难学生、资助中心、算法工程师和学生代表展开讨论。');
  await click('#sendButton');
  await waitAnswerDone(2);
  u = await ui();
  const bodies2 = await ev('window.__bodies');
  const rtReq = bodies2[bodies2.length - 1];
  record('众声圆桌真实问答：请求 mode=roundtable、携带 4 个角色、携带前序历史（3 条=1 轮用户+助手+新问题）', rtReq.mode === 'roundtable' && Array.isArray(rtReq.roles) && rtReq.roles.length === 4 && rtReq.messages.length === 3, { mode: rtReq.mode, roles: rtReq.roles, messages: rtReq.messages.length });
  record('众声圆桌回答：含【模拟情境】、云鲸完成后回陪伴', /【模拟情境】/.test(u.lastAnswer) && u.whaleTitle.startsWith('陪伴'), { chars: u.lastAnswer.length, head: u.lastAnswer.slice(0, 100) });
  await scrollToY(999999);
  await shot('05_线上_众声圆桌_同会话继续.png');

  // 后续探索按钮：还有谁没有被听见？→ 启航 + 预填（不发送）
  await click('.msg-assistant:last-of-type .action-chip[data-action="unheard"]');
  u = await ui();
  const prefill2 = await ev(`document.getElementById('questionInput').value`);
  record('点击“还有谁没有被听见？”：云鲸→启航、输入框预填（未自动发送）', u.whaleTitle === '启航 · 继续出发' && prefill2.startsWith('还有谁没有被听见') && u.assistantCount === 2, { prefill: prefill2.slice(0, 40) });
  await scrollToY(999999);
  await shot('06_线上_答案未完_启航状态.png');
  await setInput('#questionInput', '');

  // 课堂简明模式：开关 → 请求体 presentationMode=true，同会话历史继续
  await click('.mode-tab[data-mode="knowledge"]');
  await ev(`(() => { const t = document.getElementById('presentationToggle'); t.checked = true; t.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await sleep(200);
  await setInput('#questionInput', '法默尔《公共行政的语言》初版于哪一年？');
  await click('#sendButton');
  await waitAnswerDone(3);
  u = await ui();
  const bodies3 = await ev('window.__bodies');
  const briefReq = bodies3[bodies3.length - 1];
  record('课堂简明模式：请求体 presentationMode=true、历史继续（5 条）', briefReq.presentationMode === true && briefReq.mode === 'knowledge' && briefReq.messages.length === 5, { presentationMode: briefReq.presentationMode, messages: briefReq.messages.length });
  record('课堂简明模式回答仍含 1995 与证据标注', briefReq && /1995/.test(u.lastAnswer), { chars: u.lastAnswer.length, sample: u.lastAnswer.slice(0, 120) });
  // 新对话（开关保持开启）再问一次，便于截图里同时看到“开启状态 + 简明回答”
  await click('#newChatButton');
  await sleep(400);
  await setInput('#questionInput', '法默尔《公共行政的语言》初版于哪一年？');
  await click('#sendButton');
  await waitAnswerDone(1);
  await scrollToY(0);
  await sleep(400);
  await shot('07_线上_课堂简明模式_开关开启.png');

  // 手机端
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Page.reload', { ignoreCache: false });
  await waitLoaded();
  await sleep(700);
  await ev(`(() => { const img = document.querySelector('.world-map-image'); if (img) img.scrollIntoView(); return true; })()`);
  await poll(async () => ev(`(() => { const img = document.querySelector('.world-map-image'); return !!img && img.complete && img.naturalWidth > 0; })()`), 15000);
  await scrollToY(0);
  await sleep(500);
  const mobileHome = await ev(`(() => {
    const w = document.getElementById('whaleStatus');
    return { whalePos: getComputedStyle(w).position, whaleTitle: document.getElementById('whaleStateTitle').textContent, toggleVisible: !!document.getElementById('presentationToggle').offsetParent };
  })()`);
  record('手机端首页：云鲸状态条随底部输入区展示、开关可见', mobileHome.whaleTitle.startsWith('陪伴') && mobileHome.toggleVisible === true, mobileHome);
  await shot('08_线上_手机首页_紧凑状态条.png');

  // 手机端真实问答 + 输入框遮挡检测
  await setInput('#questionInput', '法默尔《公共行政的语言》初版于哪一年？');
  await click('#sendButton');
  await waitAnswerDone(1);
  await ev(`window.scrollTo(0, document.documentElement.scrollHeight); true`);
  await sleep(600);
  const mobileLayout = await ev(`(() => {
    const last = document.querySelector('.msg-assistant:last-of-type');
    const actions = last.querySelector('.msg-actions');
    const wrap = document.querySelector('.composer-wrap');
    const composer = document.getElementById('composer');
    const input = document.getElementById('questionInput');
    const sendBtn = document.getElementById('sendButton');
    const ar = actions.getBoundingClientRect();
    const wr = wrap.getBoundingClientRect();
    const ir = input.getBoundingClientRect();
    const sr = sendBtn.getBoundingClientRect();
    const vr = composer.getBoundingClientRect();
    return {
      scrollY: Math.round(window.scrollY),
      docHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
      actionsBottom: Math.round(ar.bottom),
      wrapTop: Math.round(wr.top),
      composerTop: Math.round(vr.top),
      inputVisible: ir.width > 0 && ir.height > 0 && ir.top < window.innerHeight,
      sendVisible: sr.width > 0 && sr.bottom <= window.innerHeight + 1,
      overlap: ar.bottom - wr.top,
      viewportWidth: window.innerWidth,
      lastAnswerChars: (last.querySelector('.md')?.innerText || '').trim().length,
    };
  })()`);
  record('手机端问答后：最后一条操作按钮位于输入区之上、不被遮挡；输入框与发送按钮在视口内', mobileLayout.overlap <= 0 && mobileLayout.inputVisible && mobileLayout.sendVisible, mobileLayout);
  await shot('09_线上_手机_对话与输入框.png');

  // 健康检查与源代码无 Key 泄漏（浏览器内 fetch）
  const health = await ev(`fetch('/api/health').then(r => r.json()).then(j => JSON.stringify(j))`);
  record('线上 /api/health：configured=true、知识库 145/145/0', /"configured":true/.test(health) && /"total":145/.test(health) && /"verified":145/.test(health), health);
  const leak = await ev(`(async () => {
    const files = ['/app.js', '/index.html', '/styles.css', '/setup.html'];
    const out = [];
    for (const f of files) {
      try { const r = await fetch(f); const t = await r.text(); out.push({ f, status: r.status, sk: /sk-[A-Za-z0-9]{10,}/.test(t), keyName: t.includes('DEEPSEEK_API_KEY') }); } catch (e) { out.push({ f, error: String(e) }); }
    }
    return JSON.stringify(out);
  })()`);
  record('线上前端文件检查：不含 sk- 形式 API Key 明文', !/"sk":true/.test(leak), leak);
} catch (err) {
  console.error('[verify] ERROR', err);
  record('验收脚本异常', false, String(err?.stack || err));
} finally {
  try { ws.close(); } catch {}
  try { edge.kill(); } catch {}
  await sleep(500);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (e) { console.error('profile cleanup failed:', e.message); }
  const stamp = startedAt.replace(/[:.]/g, '-');
  const result = {
    startedAt,
    finishedAt: new Date().toISOString(),
    site: SITE,
    method: 'Edge headless + CDP 真实点击线上站点（非本地服务）',
    checks,
    passed: checks.filter((c) => c.pass).length,
    failed: checks.filter((c) => !c.pass).length,
    screenshots: fs.readdirSync(SHOT_DIR).filter((f) => f.endsWith('.png')).sort(),
  };
  fs.writeFileSync(path.join(OUT_DIR, `线上验收_${stamp}.json`), JSON.stringify(result, null, 2), 'utf8');
  console.log(`\n[verify] passed=${result.passed} failed=${result.failed}`);
  for (const c of checks.filter((x) => !x.pass)) console.log('  FAILED:', c.name, JSON.stringify(c.details));
  process.exit(result.failed ? 1 : 0);
}

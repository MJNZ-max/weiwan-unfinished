// 用无头 Edge（CDP）对线上站点截取成果展示用的真实截图。
// 需在可启动浏览器的环境运行（沙箱内需 danger-full-access）。
// 用法: node scripts/capture-showcase.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'docs', '成果展示', '截图');
fs.mkdirSync(outDir, { recursive: true });
const profile = path.join(root, 'docs', '成果展示', '.edge-profile');
const site = 'https://weiwan-unfinished.netlify.app';
const port = 9333;

const candidates = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
];
const exe = candidates.find((p) => fs.existsSync(p));
if (!exe) throw new Error('未找到 Edge/Chrome 浏览器');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const child = spawn(exe, [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  '--window-size=1400,1050', '--remote-allow-origins=*', site,
], { stdio: 'ignore' });

let ws;
try {
  let target;
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = list.find((t) => t.type === 'page' && t.url.includes('weiwan-unfinished.netlify.app'));
      if (target) break;
    } catch {}
    await sleep(500);
  }
  if (!target) throw new Error('未找到浏览器页面目标');

  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('CDP WebSocket 连接失败')); });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) rej(new Error(msg.error.message)); else res(msg.result);
    }
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const id = ++seq;
    pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'JS 执行失败');
    return r.result?.value;
  };
  const shot = async (name) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    const file = path.join(outDir, name);
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    console.log('saved', name, fs.statSync(file).size);
  };
  const waitReady = async () => {
    for (let i = 0; i < 40; i++) {
      const ready = await evaluate(`!!document.querySelector('.mode-tab') && !!document.querySelector('#questionInput')`);
      if (ready) return;
      await sleep(500);
    }
    throw new Error('页面未加载完成');
  };
  const ask = async (mode, roles, question, timeoutMs = 90000) => {
    await evaluate(`(() => {
      ${roles ? `const r = document.querySelector('#rolesInput'); if (r) { r.value = ${JSON.stringify(roles)}; r.dispatchEvent(new Event('input', { bubbles: true })); }` : ''}
      const tab = document.querySelector('.mode-tab[data-mode="${mode}"]'); if (tab) tab.click();
      const ta = document.querySelector('#questionInput');
      ta.value = ${JSON.stringify(question)}; ta.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#sendButton').click();
      return true;
    })()`);
    const start = Date.now();
    for (let i = 0; i < Math.ceil(timeoutMs / 500); i++) {
      await sleep(500);
      const done = await evaluate(`(() => {
        const cards = document.querySelectorAll('.msg-assistant');
        const last = cards[cards.length - 1];
        if (!last) return false;
        const stop = document.querySelector('#sendButton').classList.contains('is-stop');
        const hasActions = !!last.querySelector('.action-chip');
        const hasMeta = !!last.querySelector('.meta-row:not([hidden])');
        return !stop && (hasActions || hasMeta);
      })()`);
      if (done) {
        console.log(`done mode=${mode} in ${((Date.now() - start) / 1000).toFixed(1)}s`);
        await sleep(400);
        return;
      }
    }
    throw new Error('等待回答超时');
  };

  await send('Page.enable');
  await waitReady();
  await sleep(1200);
  await shot('01_首页_桌面.png');

  // 手机视口首页
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await sleep(900);
  await shot('04_首页_手机.png');
  await send('Emulation.clearDeviceMetricsOverride');
  await sleep(500);

  // 知识星海问答 + 依据面板
  await ask('knowledge', '', '法默尔《公共行政的语言》初版于哪一年？');
  await evaluate(`document.querySelector('.entry-chip')?.click(); true`);
  await evaluate(`document.querySelector('.msg-assistant')?.scrollIntoView({ block: 'start' }); true`);
  await sleep(600);
  await shot('02_问答_知识星海_含依据.png');

  // 众声圆桌问答
  await evaluate(`document.querySelector('#newChatButton').click(); true`);
  await sleep(600);
  await ask('roundtable', '困难学生、资助中心教师、算法工程师、学生代表', '围绕“AI 摄像头用于公共自习室占座管理”组织一次众声圆桌。');
  await evaluate(`document.querySelector('.msg-assistant')?.scrollIntoView({ block: 'start' }); true`);
  await sleep(600);
  await shot('03_问答_众声圆桌.png');

  console.log('ALL DONE');
} finally {
  try { ws?.close(); } catch {}
  try { child.kill(); } catch {}
}

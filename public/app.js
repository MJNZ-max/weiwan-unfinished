// 「未完 UNFINISHED」网页问答助手前端逻辑（零依赖）
const $ = (id) => document.getElementById(id);

const els = {
  brandTag: $('brandTag'),
  courseLine: $('courseLine'),
  groupLine: $('groupLine'),
  modebar: $('modebar'),
  configBanner: $('configBanner'),
  stage: $('stage'),
  welcome: $('welcome'),
  openingText: $('openingText'),
  kbTotal: $('kbTotal'),
  kbVerified: $('kbVerified'),
  spaceGrid: $('spaceGrid'),
  samples: $('samples'),
  samplesHint: $('samplesHint'),
  rolesPanel: $('rolesPanel'),
  rolesInput: $('rolesInput'),
  conversation: $('conversation'),
  messages: $('messages'),
  presentationToggle: $('presentationToggle'),
  worldMap: $('worldMap'),
  whaleStatus: $('whaleStatus'),
  whaleStateImage: $('whaleStateImage'),
  whaleStateTitle: $('whaleStateTitle'),
  whaleStateText: $('whaleStateText'),
  composerStatus: $('composerStatus'),
  composerStatusText: $('composerStatusText'),
  statusStop: $('statusStop'),
  composer: $('composer'),
  questionInput: $('questionInput'),
  sendButton: $('sendButton'),
  sendLabel: document.querySelector('.send-label'),
  newChatButton: $('newChatButton'),
};

let cfg = null;
let mode = 'auto';
let conversation = [];
let controller = null;
let streaming = false;
let composing = false;
let pendingWhaleState = null; // 由操作芯片触发、等待随提问发送时生效的状态

const WHALE_STATES = {
  idle: { img: '/assets/41_状态_陪伴.webp', title: '陪伴 · 等你开口', text: '今天，想从哪里开始探索？' },
  explore: { img: '/assets/42_状态_探索.webp', title: '探索 · 寻找线索', text: '正在寻找相关的思想线索……' },
  think: { img: '/assets/43_状态_思考.webp', title: '思考 · 换个角度', text: '试着从不同角度理解这个问题……' },
  listen: { img: '/assets/44_状态_倾听.webp', title: '倾听 · 还有谁在说', text: '还有哪些声音值得被听见？' },
  sail: { img: '/assets/45_状态_启航.webp', title: '启航 · 继续出发', text: '答案还没有结束，我们继续出发。' },
};

// 模式对应的真实处理状态（界面反馈，不代表模型内部过程）
const MODE_STATE = {
  knowledge: 'explore',
  discourse: 'think',
  roundtable: 'listen',
  resonance: 'think',
  auto: 'think',
};

function setWhaleState(key) {
  const state = WHALE_STATES[key] || WHALE_STATES.idle;
  if (els.whaleStateImage) els.whaleStateImage.src = state.img;
  if (els.whaleStateTitle) els.whaleStateTitle.textContent = state.title;
  if (els.whaleStateText) els.whaleStateText.textContent = state.text;
}

const PREFILL = {
  challenge: '我想质疑你刚才的回答：',
  perspective: '请换一个理论视角重新审视这个问题：',
  unheard: '还有谁没有被听见？请补充分析中可能遗漏的利益主体，并说明他们可能关心什么。',
  unanswered: '哪些问题仍然没有答案？请明确当前仍待核实、查证或实地调研的空白。',
  rewrite: '请把你的协商改写草案写得更具体一些，并说明每一处改动的理由。',
};

const ACTION_SETS = {
  auto: [
    ['evidence', '查看依据'],
    ['challenge', '质疑你的回答'],
    ['perspective', '换一个理论视角'],
    ['unheard', '还有谁没有被听见？'],
  ],
  knowledge: [
    ['evidence', '查看依据'],
    ['challenge', '质疑你的回答'],
    ['perspective', '换一个理论视角'],
    ['unanswered', '哪些问题还没有答案？'],
  ],
  discourse: [
    ['evidence', '查看依据'],
    ['rewrite', '再具体改写一版'],
    ['challenge', '质疑你的回答'],
    ['unheard', '还有谁没有被听见？'],
  ],
  roundtable: [
    ['evidence', '查看依据'],
    ['unheard', '还有谁没有被听见？'],
    ['challenge', '质疑你的回答'],
    ['unanswered', '哪些问题还没有答案？'],
  ],
  resonance: [
    ['evidence', '查看依据'],
    ['challenge', '质疑你的回答'],
    ['perspective', '换一个理论视角'],
    ['unanswered', '哪些问题还没有答案？'],
  ],
};

// ---------- Markdown ----------
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function renderInline(text) {
  let s = escapeHtml(text);
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => {
    codes.push(c);
    return `\u0000${codes.length - 1}\u0000`;
  });
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) => {
    return `<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[Number(i)]}</code>`);
  return s;
}

function splitRow(line) {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

function renderMarkdown(raw) {
  const text = String(raw || '').replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  const out = [];
  let para = [];
  let i = 0;

  const flushPara = () => {
    if (!para.length) return;
    const html = para.map((l) => renderInline(l)).join('<br>');
    out.push(`<p>${html}</p>`);
    para = [];
  };

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed === '') {
      flushPara();
      i++;
      continue;
    }

    // fenced code
    if (/^```/.test(trimmed)) {
      flushPara();
      const lang = trimmed.slice(3).trim();
      const buf = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i].trim())) {
        buf.push(lines[i]);
        i++;
      }
      i++;
      out.push(`<pre><code${lang ? ` data-lang="${escapeHtml(lang)}"` : ''}>${escapeHtml(buf.join('\n'))}</code></pre>`);
      continue;
    }

    // table
    if (/^\|/.test(trimmed) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(lines[i + 1])) {
      flushPara();
      const head = splitRow(line);
      const aligns = splitRow(lines[i + 1]);
      i += 2;
      const rows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i].trim())) {
        rows.push(splitRow(lines[i]));
        i++;
      }
      const th = head.map((c, k) => {
        const a = aligns[k] || '';
        const style = /^:-+:$/.test(a) || a.endsWith(':') && !a.startsWith(':') ? '' : '';
        return `<th${style}>${renderInline(c)}</th>`;
      }).join('');
      const body = rows
        .map((r) => `<tr>${r.map((c) => `<td>${renderInline(c)}</td>`).join('')}</tr>`)
        .join('');
      out.push(`<table><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table>`);
      continue;
    }

    // headings
    const h = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (h) {
      flushPara();
      const level = Math.min(h[1].length, 4);
      out.push(`<h${level}>${renderInline(h[2].replace(/\s+#+\s*$/, ''))}</h${level}>`);
      i++;
      continue;
    }

    // hr
    if (/^(---|\*\*\*|___)\s*$/.test(trimmed)) {
      flushPara();
      out.push('<hr>');
      i++;
      continue;
    }

    // blockquote
    if (/^>/.test(trimmed)) {
      flushPara();
      const buf = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        buf.push(lines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      const inner = buf
        .filter((l) => l.trim() !== '')
        .map((l) => `<p>${renderInline(l)}</p>`)
        .join('');
      out.push(`<blockquote>${inner}</blockquote>`);
      continue;
    }

    // unordered list
    if (/^\s*[-*•]\s+/.test(line)) {
      flushPara();
      const items = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        items.push(`<li>${renderInline(lines[i].replace(/^\s*[-*•]\s+/, ''))}</li>`);
        i++;
      }
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    // ordered list
    if (/^\s*\d+[.、)]\s+/.test(line)) {
      flushPara();
      const items = [];
      while (i < lines.length && /^\s*\d+[.、)]\s+/.test(lines[i])) {
        items.push(`<li>${renderInline(lines[i].replace(/^\s*\d+[.、)]\s+/, ''))}</li>`);
        i++;
      }
      out.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    para.push(line);
    i++;
  }
  flushPara();
  return out.join('\n');
}

// ---------- UI helpers ----------
function nearBottom() {
  return window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 180;
}

function scrollToBottom(force = false) {
  if (!force && !nearBottom()) return;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top: document.documentElement.scrollHeight, behavior: reduce ? 'auto' : 'smooth' });
}

function autoResize() {
  const ta = els.questionInput;
  ta.style.height = 'auto';
  ta.style.height = `${Math.min(ta.scrollHeight, 160)}px`;
}

function parseRoles() {
  return els.rolesInput.value
    .split(/[,，、;；\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 8);
}

function setMode(next, { previewWhale = true } = {}) {
  mode = next;
  for (const tab of els.modebar.querySelectorAll('.mode-tab')) {
    const on = tab.dataset.mode === mode;
    tab.classList.toggle('is-active', on);
    tab.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  for (const card of els.spaceGrid.querySelectorAll('.space-card')) {
    const on = card.dataset.mode === mode;
    card.classList.toggle('is-active', on);
    card.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  if (els.worldMap) {
    for (const hot of els.worldMap.querySelectorAll('.map-hot')) {
      const on = hot.dataset.mapMode === mode;
      hot.classList.toggle('is-active', on);
      hot.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }
  els.rolesPanel.hidden = mode !== 'roundtable';
  renderSamples();
  // 选择空间时预览对应状态；首页初始加载不预览，保持“陪伴”
  if (previewWhale && !streaming) setWhaleState(MODE_STATE[mode] || 'think');
}

function renderModes() {
  const modeList = cfg?.modes || [];
  els.modebar.innerHTML = modeList
    .map(
      (m) =>
        `<button type="button" class="mode-tab" data-mode="${escapeHtml(m.id)}"><span>${escapeHtml(m.name)}</span><small>${escapeHtml(m.sub || '')}</small></button>`
    )
    .join('');
  els.spaceGrid.innerHTML = modeList
    .filter((m) => m.card)
    .map(
      (m) => `
      <button type="button" class="space-card" data-mode="${escapeHtml(m.id)}">
        <img src="${escapeHtml(m.card)}" alt="${escapeHtml(m.name)} · ${escapeHtml(m.sub || '')}" loading="lazy">
        <span class="space-card-body">
          <span class="space-name">${escapeHtml(m.name)}</span>
          <span class="space-sub">${escapeHtml(m.sub || '')}</span>
          <span class="space-desc">${escapeHtml(m.desc || '')}</span>
        </span>
      </button>`
    )
    .join('');
  els.modebar.addEventListener('click', (e) => {
    const tab = e.target.closest('.mode-tab');
    if (tab) setMode(tab.dataset.mode);
  });
  els.spaceGrid.addEventListener('click', (e) => {
    const card = e.target.closest('.space-card');
    if (card) {
      setMode(card.dataset.mode);
      if (!els.rolesPanel.hidden) els.rolesInput.focus();
    }
  });
}

function renderSamples() {
  const list = cfg?.samples?.[mode] || [];
  els.samples.innerHTML = list
    .map((s) => `<button type="button" class="sample-chip" data-mode="${escapeHtml(s.mode || '')}">${escapeHtml(s.text)}</button>`)
    .join('');
}

function applyConfig() {
  document.title = cfg.pageTitle || document.title;
  els.brandTag.textContent = cfg.tagline || els.brandTag.textContent;
  els.courseLine.textContent = cfg.courseName || els.courseLine.textContent;
  els.groupLine.textContent = cfg.groupName || els.groupLine.textContent;
  els.openingText.textContent = cfg.opening || els.openingText.textContent;
  if (cfg.knowledge) {
    els.kbTotal.textContent = cfg.knowledge.total ?? '—';
    els.kbVerified.textContent = cfg.knowledge.verified ?? '—';
  }
  if (els.configBanner) els.configBanner.hidden = Boolean(cfg.configured);
  const isLocal = ['localhost', '127.0.0.1', '[::1]', '::1'].includes(location.hostname);
  const localBanner = $('configBannerLocal');
  const cloudBanner = $('configBannerCloud');
  if (localBanner && cloudBanner) {
    localBanner.hidden = !isLocal;
    cloudBanner.hidden = isLocal;
  }
  renderModes();
  setMode('auto', { previewWhale: false });
  setWhaleState('idle');
}

// ---------- Messages ----------
function appendUser(text) {
  const row = document.createElement('div');
  row.className = 'msg msg-user';
  const bubble = document.createElement('div');
  bubble.className = 'user-bubble';
  bubble.textContent = text;
  row.appendChild(bubble);
  els.messages.appendChild(row);
}

const msgStates = new WeakMap();

function createAssistantShell() {
  const stateKey = MODE_STATE[mode] || 'think';
  const thinkingImg = WHALE_STATES[stateKey]?.img || WHALE_STATES.explore.img;
  const row = document.createElement('div');
  row.className = 'msg msg-assistant';
  row.innerHTML = `
    <img class="assistant-avatar" src="/assets/02_品牌艺术主标.webp" alt="未完">
    <div class="assistant-col">
      <div class="assistant-card">
        <div class="thinking">
          <img src="${thinkingImg}" alt="">
          <span>未完正在检索课程知识库，组织回答</span>
          <span class="thinking-dots"><span></span><span></span><span></span></span>
        </div>
      </div>
      <div class="msg-meta" hidden></div>
      <div class="evidence-panel" hidden></div>
      <div class="msg-actions" hidden></div>
    </div>`;
  els.messages.appendChild(row);

  const cardEl = row.querySelector('.assistant-card');
  const mdEl = document.createElement('div');
  mdEl.className = 'md';

  const state = {
    row,
    cardEl,
    mdEl,
    metaEl: row.querySelector('.msg-meta'),
    evidenceEl: row.querySelector('.evidence-panel'),
    actionsEl: row.querySelector('.msg-actions'),
    text: '',
    meta: null,
    started: false,
    finished: false,
    raf: 0,
  };
  msgStates.set(row, state);
  return state;
}

function paintAssistant(state) {
  state.raf = 0;
  if (!state.started) return;
  state.mdEl.innerHTML = renderMarkdown(state.text) + (state.finished ? '' : '<span class="streaming-caret"></span>');
  scrollToBottom();
}

function schedulePaint(state) {
  if (state.raf) return;
  state.raf = requestAnimationFrame(() => paintAssistant(state));
}

function startAnswering(state) {
  if (state.started) return;
  state.started = true;
  state.cardEl.innerHTML = '';
  state.cardEl.appendChild(state.mdEl);
}

function isKbEntry(e) {
  return String(e?.id || '').startsWith('KB-');
}

function entryStatusLabel(e) {
  if (isKbEntry(e)) return 'A组主稿';
  return e.status === 'verified' ? '已修订' : '待核初稿';
}

function renderMeta(state) {
  const entries = state.meta?.retrieved || [];
  const parts = [];
  if (entries.length) {
    parts.push('<span class="meta-label">检索依据</span>');
    for (const e of entries) {
      parts.push(
        `<button type="button" class="entry-chip ${e.status === 'pending' ? 'is-pending' : ''}" data-entry="${escapeHtml(e.id)}" title="${escapeHtml(e.title)}">${escapeHtml(e.id)} · ${entryStatusLabel(e)}</button>`
      );
    }
  } else {
    parts.push('<span class="meta-label">本轮未命中课程知识库条目</span>');
  }
  if (state.meta?.mode && state.meta.mode !== 'auto') {
    const modeObj = (cfg?.modes || []).find((m) => m.id === state.meta.mode);
    if (modeObj) parts.push(`<span class="mode-chip">${escapeHtml(modeObj.name)}</span>`);
  }
  state.metaEl.innerHTML = parts.join('');
  state.metaEl.hidden = false;
}

function renderEvidence(state, show) {
  if (!state.meta) {
    state.evidenceEl.hidden = true;
    return;
  }
  if (!show) {
    state.evidenceEl.hidden = true;
    return;
  }
  const entries = state.meta.retrieved || [];
  if (!entries.length) {
    state.evidenceEl.innerHTML = `<p class="evidence-note">本轮未检索到课程知识库条目，回答依据模型自身的课程知识，并在正文中标注了资料边界。</p>`;
  } else {
    state.evidenceEl.innerHTML =
      entries
        .map(
          (e) => `
        <div class="evidence-item">
          <strong>${escapeHtml(e.id)}｜${escapeHtml(e.title)}</strong>
          <span class="evidence-status ${e.status === 'pending' ? 'is-pending' : ''}">${
            isKbEntry(e)
              ? 'A组主稿 · 条目内已标明待核处'
              : e.status === 'verified'
                ? '已修订 · 可信度较高'
                : '待核初稿 · 引用需说明待核'
          }</span>
          <div>${escapeHtml(e.anchor || '参考依据未标注')}</div>
        </div>`
        )
        .join('') +
      `<p class="evidence-note">以上条目由本地课程知识库按关键词自动检索匹配，可能并不完整；标注「待核初稿」的内容引用时需说明待核，标注「A组主稿」的条目引用时需保留其条目内的待核提示，具体原著章节与页码仍待核实。</p>`;
  }
  state.evidenceEl.hidden = false;
}

function renderActions(state) {
  const actions = ACTION_SETS[mode] || ACTION_SETS.auto;
  state.actionsEl.innerHTML = actions
    .map(
      ([key, label]) =>
        `<button type="button" class="action-chip" data-action="${key}">${escapeHtml(label)}</button>`
    )
    .join('');
  state.actionsEl.hidden = false;
}

function showAssistantError(state, message) {
  state.finished = true;
  if (state.raf) {
    cancelAnimationFrame(state.raf);
    state.raf = 0;
  }
  if (state.started && state.text) {
    state.mdEl.innerHTML = renderMarkdown(state.text);
    const note = document.createElement('p');
    note.className = 'stop-note';
    note.textContent = `回答中断：${message}`;
    state.mdEl.appendChild(note);
    state.metaEl.hidden = true;
    state.actionsEl.hidden = true;
  } else {
    state.cardEl.classList.add('is-error');
    state.cardEl.textContent = message;
    state.metaEl.hidden = true;
    state.evidenceEl.hidden = true;
    state.actionsEl.hidden = true;
  }
  scrollToBottom(true);
}

function setStreamingUI(on) {
  streaming = on;
  els.composerStatus.hidden = !on;
  els.sendButton.classList.toggle('is-stop', on);
  els.sendButton.setAttribute('aria-label', on ? '停止生成' : '发送问题');
  if (els.sendLabel) els.sendLabel.textContent = on ? '停止' : '发送';
  els.sendButton.querySelector('svg').style.transform = on ? 'rotate(90deg)' : '';
}

async function consumeStream(resp, state) {
  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let done = false;
  while (!done) {
    const chunk = await reader.read();
    if (chunk.done) break;
    buffer += decoder.decode(chunk.value, { stream: true });
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data) continue;
      if (data === '[DONE]') {
        done = true;
        reader.cancel().catch(() => {});
        break;
      }
      let payload;
      try {
        payload = JSON.parse(data);
      } catch {
        continue;
      }
      if (payload.weiwan_meta) {
        state.meta = payload.weiwan_meta;
        renderMeta(state);
        continue;
      }
      const delta = payload.choices?.[0]?.delta;
      if (delta?.content) {
        startAnswering(state);
        state.text += delta.content;
        schedulePaint(state);
      }
    }
  }
}

async function ask(rawText) {
  const text = String(rawText || '').trim();
  if (!text || streaming) return;
  // 开始处理：按追问类型 / 当前探索空间展示真实对应的状态
  const startState = pendingWhaleState || MODE_STATE[mode] || 'think';
  pendingWhaleState = null;
  setWhaleState(startState);
  els.stage.classList.add('chatting');
  els.welcome.setAttribute('aria-hidden', 'true');

  appendUser(text);
  conversation.push({ role: 'user', content: text.slice(0, 4000) });
  els.questionInput.value = '';
  autoResize();
  scrollToBottom(true);

  const state = createAssistantShell();
  scrollToBottom(true);
  setStreamingUI(true);
  controller = new AbortController();

  try {
    const resp = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: conversation.slice(-12),
        mode,
        roles: mode === 'roundtable' ? parseRoles() : [],
        presentationMode: Boolean(els.presentationToggle && els.presentationToggle.checked),
      }),
      signal: controller.signal,
    });

    if (!resp.ok) {
      let msg = `请求失败（${resp.status}）`;
      try {
        const data = await resp.json();
        if (data?.error) msg = data.error;
      } catch {}
      showAssistantError(state, msg);
      return;
    }

    await consumeStream(resp, state);

    state.finished = true;
    if (state.raf) {
      cancelAnimationFrame(state.raf);
      state.raf = 0;
    }

    if (!state.started && !state.text) {
      showAssistantError(state, '模型没有返回内容，请稍后再试。');
      return;
    }

    startAnswering(state);
    paintAssistant(state);
    if (state.meta) renderMeta(state);
    conversation.push({ role: 'assistant', content: state.text });
    renderActions(state);
    scrollToBottom();
  } catch (err) {
    if (err?.name === 'AbortError') {
      state.finished = true;
      if (state.raf) {
        cancelAnimationFrame(state.raf);
        state.raf = 0;
      }
      if (state.started && state.text) {
        state.mdEl.innerHTML = renderMarkdown(state.text);
        const note = document.createElement('p');
        note.className = 'stop-note';
        note.textContent = '（已停止生成）';
        state.mdEl.appendChild(note);
        conversation.push({ role: 'assistant', content: state.text });
        if (state.meta) renderMeta(state);
        renderActions(state);
      } else if (!state.started) {
        state.cardEl.textContent = '已停止生成。';
        state.cardEl.classList.add('is-error');
      }
      scrollToBottom();
    } else {
      showAssistantError(state, '网络连接出了问题，请检查网络后重试。');
    }
  } finally {
    controller = null;
    pendingWhaleState = null;
    setWhaleState('idle');
    setStreamingUI(false);
    if (state.meta && state.started) renderMeta(state);
  }
}

function stopStreaming() {
  if (controller) controller.abort();
}

function newConversation() {
  stopStreaming();
  conversation = [];
  els.messages.innerHTML = '';
  els.stage.classList.remove('chatting');
  els.welcome.removeAttribute('aria-hidden');
  els.rolesInput.value = '';
  pendingWhaleState = null;
  setWhaleState('idle');
  window.scrollTo({ top: 0, behavior: 'auto' });
  els.questionInput.focus();
}

// ---------- Events ----------
els.samples.addEventListener('click', (e) => {
  const chip = e.target.closest('.sample-chip');
  if (!chip || streaming) return;
  const sampleMode = chip.dataset.mode;
  if (sampleMode) setMode(sampleMode);
  ask(chip.textContent);
});

els.messages.addEventListener('click', (e) => {
  const entryChip = e.target.closest('.entry-chip');
  if (entryChip) {
    const msg = entryChip.closest('.msg-assistant');
    const state = msgStates.get(msg);
    if (!state) return;
    renderEvidence(state, state.evidenceEl.hidden);
    if (!streaming) setWhaleState('explore');
    return;
  }
  const action = e.target.closest('.action-chip');
  if (action) {
    const msg = action.closest('.msg-assistant');
    const state = msgStates.get(msg);
    if (!state) return;
    const key = action.dataset.action;
    if (key === 'evidence') {
      renderEvidence(state, state.evidenceEl.hidden);
      if (!streaming) setWhaleState('explore');
      return;
    }
    const prefill = PREFILL[key];
    if (prefill) {
      if (key === 'challenge') {
        pendingWhaleState = 'listen';
        if (!streaming) setWhaleState('listen');
      } else {
        pendingWhaleState = null;
        if (!streaming) setWhaleState('sail');
      }
      els.questionInput.value = prefill;
      autoResize();
      els.questionInput.focus();
      els.questionInput.setSelectionRange(prefill.length, prefill.length);
    }
  }
});

// 地图热区：与顶部导航、卡片同步；处理中不允许切换空间；不清空对话
if (els.worldMap) {
  els.worldMap.addEventListener('click', (e) => {
    const hot = e.target.closest('.map-hot');
    if (!hot || streaming) return;
    setMode(hot.dataset.mapMode);
  });
}

els.composer.addEventListener('submit', (e) => {
  e.preventDefault();
  if (streaming) {
    stopStreaming();
    return;
  }
  ask(els.questionInput.value);
});

els.questionInput.addEventListener('input', autoResize);

els.questionInput.addEventListener('compositionstart', () => {
  composing = true;
});
els.questionInput.addEventListener('compositionend', () => {
  composing = false;
});

els.questionInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !composing) {
    e.preventDefault();
    if (!streaming) ask(els.questionInput.value);
  }
});

els.statusStop.addEventListener('click', stopStreaming);
els.newChatButton.addEventListener('click', newConversation);
els.sendButton.addEventListener('click', (e) => {
  if (streaming) {
    e.preventDefault();
    stopStreaming();
  }
});

// ---------- Boot ----------
async function boot() {
  try {
    const resp = await fetch('/api/config', { cache: 'no-store' });
    if (!resp.ok) throw new Error(`config ${resp.status}`);
    cfg = await resp.json();
    applyConfig();
  } catch (err) {
    console.error('[boot]', err);
    els.samplesHint.textContent = '页面配置加载失败，请刷新重试。';
  }
  autoResize();
}

boot();

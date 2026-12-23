// 课程知识库核心：解析、关键词检索与提示词拼装（无平台依赖，Node 与 Netlify Edge Functions 共用）
// 注意：本文件不能引入 node:fs / node:path 等 Node 专有模块，Edge Function 会直接打包导入。

function parseField(block, label) {
  const re = new RegExp(`^[-*]\\s*${label}[：:]\\s*(.+)$`, 'm');
  const m = block.match(re);
  return m ? m[1].trim() : '';
}

function parseSection(block, heading) {
  const headRe = new RegExp(`^###\\s*${heading}[^\\n]*\\n?`, 'm');
  const m = headRe.exec(block);
  if (!m) return '';
  const rest = block.slice(m.index + m[0].length);
  const next = rest.search(/\n###\s|\n##\s|\n---\s*(?:\n|$)/);
  const content = next === -1 ? rest : rest.slice(0, next);
  return content.trim();
}

export function parseEntries(text, status) {
  const parts = text.split(/\n(?=##\s+(?:Q\d+|KB-\d+)\s*[｜|])/);
  const entries = [];
  for (const part of parts) {
    const head = part.match(/^##\s+((?:Q\d+)|(?:KB-\d+))\s*[｜|]\s*(.+)$/m);
    if (!head) continue;
    const body = part;
    const id = head[1];
    if (id.startsWith('KB-')) {
      // A 组统一主稿：每个 KB-xx 是一个独立知识单元，正文由「核心命题／来源／实践解释／适用边界」等段落组成。
      let rest = body.slice((head.index || 0) + head[0].length).trim();
      rest = rest.replace(/\n-{3,}\s*$/, '').trim();
      const paragraphs = rest
        .split(/\n\s*\n/)
        .map((p) => p.trim())
        .filter(Boolean);
      const sourceParagraph = paragraphs.find((p) => /^来源[：:]/.test(p));
      const anchor = sourceParagraph ? sourceParagraph.replace(/^来源[：:]\s*/, '').trim() : '';
      const answer = paragraphs.filter((p) => p !== sourceParagraph).join('\n\n');
      entries.push({
        id,
        title: head[2].trim(),
        status,
        space: '',
        keywords: '',
        anchor,
        official: '',
        answer,
        unfinished: '',
        kind: 'kb',
      });
      continue;
    }
    const answer = parseSection(body, '回答');
    const unfinished = parseSection(body, '答案未完');
    const space = parseField(body, '适用空间');
    const keywords = parseField(body, '关键词');
    const anchor =
      parseField(body, '参考依据或待核线索') ||
      parseField(body, '参考依据') ||
      parseField(body, '证据之锚');
    const official = parseField(body, '官方来源');
    entries.push({
      id,
      title: head[2].trim(),
      status,
      space,
      keywords,
      anchor,
      official,
      answer,
      unfinished,
      kind: 'qa',
    });
  }
  return entries;
}

const STOP_GRAMS = new Set([
  '什么', '怎么', '为什', '么是', '是否', '可以', '请问', '一下', '这个', '那个', '我们', '你们', '他们',
  '以及', '关于', '如何', '哪些', '一个', '没有', '不是', '就是', '的话', '还是', '或者', '因为', '所以',
  '但是', '如果', '现在', '今天', '问题', '回答', '分析', '帮我', '请帮', '你能', '能否', '告诉', '解释',
  '说说', '谈谈', '看看', '这段', '这份', '这种', '为什么', '有没有', '是不是', '怎么样', '什么意', '么意思',
  '你是', '你认', '认为', '觉得', '我想', '想问', '想请', '请你', '请用', '用四', '四个', '框架', '比较',
]);

function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[^\u4e00-\u9fff\u3400-\u4dbfa-z0-9]/g, '');
}

export function bigrams(text) {
  const s = normalize(text);
  const set = new Set();
  const latin = s.match(/[a-z0-9]{2,}/g) || [];
  for (const w of latin) set.add(w);
  const cjk = s.replace(/[a-z0-9]/g, ' ');
  const parts = cjk.split(/\s+/);
  for (const p of parts) {
    for (let i = 0; i < p.length - 1; i++) {
      const g = p.slice(i, i + 2);
      if (STOP_GRAMS.has(g)) continue;
      set.add(g);
    }
    if (p.length === 1) set.add(p);
  }
  return set;
}

function entryFields(entry) {
  return {
    title: bigrams(entry.title),
    keywords: bigrams(entry.keywords),
    space: bigrams(entry.space),
    answer: bigrams(`${entry.answer} ${entry.anchor} ${entry.official}`),
  };
}

export function buildKnowledgeIndex(entries) {
  const docs = entries.map((entry) => {
    const f = entryFields(entry);
    const all = new Set([...f.title, ...f.keywords, ...f.space, ...f.answer]);
    return { entry, f, all };
  });
  const df = new Map();
  for (const d of docs) for (const g of d.all) df.set(g, (df.get(g) || 0) + 1);
  return { entries, docs, df, N: docs.length };
}

function scoreEntry(index, doc, qGrams, mode) {
  const { df, N } = index;
  let score = 0;
  for (const g of qGrams) {
    if (!doc.all.has(g)) continue;
    const idf = Math.log((N + 1) / ((df.get(g) || 0) + 1)) + 1;
    if (doc.f.keywords.has(g)) score += 5 * idf;
    else if (doc.f.title.has(g)) score += 3.5 * idf;
    else if (doc.f.space.has(g)) score += 2 * idf;
    else score += 1 * idf;
  }
  if (mode && mode !== 'auto') {
    const space = doc.entry.space;
    if (space && !space.includes(mode)) {
      const map = { knowledge: '知识星海', discourse: '话语解构', roundtable: '众声圆桌', resonance: '思想回响' };
      if (!space.includes(map[mode] || '')) score *= 0.55;
    } else if (space) {
      score += 1.2;
    }
  }
  if (doc.entry.status === 'verified') score *= 1.05;
  return score;
}

export function searchInIndex(index, question, mode = 'auto', limit = 4) {
  const q = normalize(question);
  if (!q) return [];
  const qGrams = bigrams(question);
  if (qGrams.size === 0) return [];
  const scored = index.docs
    .map((doc) => ({ entry: doc.entry, score: scoreEntry(index, doc, qGrams, mode) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  if (scored.length === 0) return [];
  const top = scored[0].score;
  const threshold = Math.max(1.4, top * 0.28);
  const picked = [];
  const seen = new Set();
  for (const item of scored) {
    if (item.score < threshold) break;
    if (seen.has(item.entry.id)) continue;
    seen.add(item.entry.id);
    picked.push(item);
    if (picked.length >= limit) break;
  }
  return picked;
}

function clip(text, max) {
  if (!text) return '';
  return text.length > max ? `${text.slice(0, max)}…（以下略）` : text;
}

export function formatEntriesForPrompt(matches) {
  if (!matches || matches.length === 0) {
    return '（本轮未检索到相关条目。请依据你的课程知识作答，并如实标注资料边界。）';
  }
  return matches
    .map((m) => {
      const e = m.entry;
      const isKb = e.kind === 'kb' || String(e.id).startsWith('KB-');
      const status = isKb
        ? 'A组统一主稿知识单元（以条目内「核验状态」为准：已核可直引并说明依据，标注待核处须保留待核提示）'
        : e.status === 'verified'
          ? '已修订（可信度较高）'
          : '待核初稿（引用时必须说明待核）';
      const lines = [
        `### [${e.id}] ${e.title}`,
        `- 状态：${status}`,
        `- 适用空间：${e.space || (isKb ? '补充文献/理论/案例知识（可用于全部空间）' : '未标注')}`,
        `- 关键词：${e.keywords || '未标注'}`,
        `- 参考依据：${clip(e.anchor, 260) || '未标注'}`,
      ];
      if (e.official) lines.push(`- 官方来源：${clip(e.official, 120)}`);
      lines.push('', '回答内容：', clip(e.answer, 1700));
      if (e.unfinished) lines.push('', '可提供的延伸方向：', clip(e.unfinished, 420));
      return lines.join('\n');
    })
    .join('\n\n');
}

export function knowledgeStatsOf(entries) {
  const verified = entries.filter((e) => e.status === 'verified').length;
  return { total: entries.length, verified, pending: entries.length - verified };
}

export function metaOf(entries) {
  const map = new Map();
  for (const e of entries) {
    map.set(e.id, {
      id: e.id,
      title: e.title,
      status: e.status,
      space: e.space,
      keywords: e.keywords,
      anchor: e.anchor,
    });
  }
  return map;
}

export function findEntry(entries, id) {
  return entries.find((e) => e.id === id) || null;
}

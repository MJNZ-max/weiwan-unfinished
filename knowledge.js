// 本地知识库（Node 版）：读取 knowledge/ 下的 Markdown，核心解析与检索逻辑在 lib/knowledge-core.js
// 这样同一套逻辑可以被 Netlify Edge Function 复用（Edge 构建时内嵌知识库文本，无 fs）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  parseEntries,
  buildKnowledgeIndex,
  searchInIndex,
  knowledgeStatsOf,
  metaOf,
  findEntry,
  bigrams,
  formatEntriesForPrompt,
} from './lib/knowledge-core.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const KNOWLEDGE_DIR = path.join(__dirname, 'knowledge');

let cache = null;
let index = null;

function listMarkdown(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.toLowerCase().endsWith('.md'))
    .sort();
}

export function loadKnowledge() {
  if (cache) return cache;
  const dirs = [
    { path: path.join(KNOWLEDGE_DIR, 'verified'), status: 'verified' },
    { path: path.join(KNOWLEDGE_DIR, 'pending'), status: 'pending' },
  ];
  const entries = [];
  for (const d of dirs) {
    for (const file of listMarkdown(d.path)) {
      const text = fs.readFileSync(path.join(d.path, file), 'utf8');
      entries.push(...parseEntries(text, d.status));
    }
  }
  cache = entries;
  return entries;
}

function getIndex() {
  if (!index) index = buildKnowledgeIndex(loadKnowledge());
  return index;
}

export function searchKnowledge(question, mode = 'auto', limit = 4) {
  return searchInIndex(getIndex(), question, mode, limit);
}

export function knowledgeStats() {
  return knowledgeStatsOf(loadKnowledge());
}

export function getEntryMeta() {
  return metaOf(loadKnowledge());
}

export function lookupEntry(id) {
  return findEntry(loadKnowledge(), id);
}

export { bigrams, formatEntriesForPrompt };

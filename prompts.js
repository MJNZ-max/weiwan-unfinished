// 系统提示词组装（Node 版）：读取 prompts/system-prompt-base.md，核心拼装在 lib/prompts-core.js
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSystemPrompt as buildPrompt } from './lib/prompts-core.js';
import { modeNames } from './config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE_PROMPT = fs.readFileSync(path.join(__dirname, 'prompts', 'system-prompt-base.md'), 'utf8');

export function buildSystemPrompt({ mode = 'auto', roles = [], entries = [], presentationMode = false }) {
  return buildPrompt({ basePrompt: BASE_PROMPT, mode, roles, entries, modeNames, presentationMode });
}

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatEntriesForPrompt } from './knowledge.js';
import { modeNames } from './config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE_PROMPT = fs.readFileSync(path.join(__dirname, 'prompts', 'system-prompt-base.md'), 'utf8');

const MODE_RULES = {
  auto: '未指定探索空间，请按问题意图自动路由到最合适的空间；若跨空间明显，先主后辅分段。',
  knowledge:
    '当前处于【知识星海】：概念、学者、著作、学说史与课程知识问答。简单事实型问题直接准确答完，不强制输出【答案未完】。',
  discourse:
    '当前处于【话语解构】：必须先逐字摘录用户文本中的关键原句，再做四维话语检视、信息缺口与协商式改写；不输出精确量化分数，不揣测起草者动机。',
  roundtable:
    '当前处于【众声圆桌】：动态选取 3–5 个利益相关方并显式标注【模拟情境】，优先纳入用户补充的角色，列出缺席者、待核实事实与协商方向。',
  resonance:
    '当前处于【思想回响】：以【传统公共行政】【新公共管理（NPM）】【新公共服务（NPS）】【后现代公共行政】四个框架同维度比较；禁止假扮学者第一人称发言，不预设后现代必然胜出。',
};

export function buildSystemPrompt({ mode = 'auto', roles = [], entries = [] }) {
  const modeName = modeNames[mode] || modeNames.auto;
  const modeRule = MODE_RULES[mode] || MODE_RULES.auto;
  const rolesText = Array.isArray(roles) && roles.length > 0 ? roles.join('、') : '（用户未补充角色）';

  const runtime = [
    '',
    '---',
    '',
    '## 五、网页运行环境补充（优先于上文「平台配置」相关说明）',
    '',
    '- 你此时通过一个面向同学的公网网页（「未完 UNFINISHED」网页问答助手）回答。服务端已在每次回答前自动从本地知识库检索相关条目；你不能再调用工具或联网，也不要声称自己正在调用工具。',
    '- 引用规则：',
    '  - 状态为「已修订（可信度较高）」的条目可作为【文献观点】依据，并在正文中注明题号（如 Q055）；',
    '  - 状态为「待核初稿（引用时必须说明待核）」的条目，引用时必须说明“该条目源自待核初稿，具体原著章节与页码尚待核实”，并标注【尚待核实】；',
    '  - 知识库未覆盖的具体年份、页码、直接引语、统计数据或案例细节，一律标注【尚待核实】，严禁编造；',
    '  - 若检索条目为空或与问题无关，不得声称“知识库中有此记录”，可在明确说明依据边界的前提下用你的课程知识作答。',
    `- 当前探索空间：${modeName}（mode=${mode}）。${modeRule}`,
    `- 用户在圆桌中补充的角色：${rolesText}`,
    '- 网页输出要求：使用简洁 Markdown（小标题、加粗、列表、引用块）；不要输出 HTML 代码块；简单事实题 1–3 句即可，一般问题 500–1200 字，复杂问题可适当展开但不要冗长；复杂分析末尾按【答案未完】规范给出 2–5 个延伸方向。',
  ].join('\n');

  const references = ['', '', '---', '', '## 本轮检索到的知识库条目', '', formatEntriesForPrompt(entries)].join(
    '\n'
  );

  return `${BASE_PROMPT}${runtime}${references}`;
}

// 系统提示词组装核心（无平台依赖，Node 与 Netlify Edge Functions 共用）
import { formatEntriesForPrompt } from './knowledge-core.js';

export const MODE_RULES = {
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

// 课堂演示模式：仅在开关开启（presentationMode === true）时追加，用于控制篇幅、便于现场讲解
export const BRIEF_RULE =
  '课堂演示模式：先给一句核心判断，再给3–5条关键分析。知识解释约200–300字；文本分析约250–350字；圆桌和理论比较约300–400字；质疑复核约200–300字。按问题复杂度可更短。保留实际依据、模拟声明和不确定性。区分已核原著、知识库二次归纳与AI推演。不要编造题号、页码、数据或来源，不重复底部追问按钮。不要为迎合用户改变有依据的判断。';

export function buildSystemPrompt({
  basePrompt = '',
  mode = 'auto',
  roles = [],
  entries = [],
  modeNames = {},
  presentationMode = false,
} = {}) {
  const modeName = modeNames[mode] || modeNames.auto || mode;
  const modeRule = MODE_RULES[mode] || MODE_RULES.auto;
  const rolesText = Array.isArray(roles) && roles.length > 0 ? roles.join('、') : '（用户未补充角色）';

  const runtimeLines = [
    '',
    '---',
    '',
    '## 五、网页运行环境补充（优先于上文「平台配置」相关说明）',
    '',
    '- 你此时通过一个面向同学的公网网页（「未完 UNFINISHED」网页问答助手）回答。服务端已在每次回答前自动从本地知识库检索相关条目；你不能再调用工具或联网，也不要声称自己正在调用工具。',
    '- 引用规则（引用纪律，必须执行）：',
    '  - 凡引用检索到的条目，正文中必须显式写出标准标注：已修订题目写作「【文献观点】（Q055，已修订）」；A组统一主稿知识单元写作「【文献观点】（KB-16，A组主稿）」，并保留该条目内的待核提示；待核初稿题目写作「【文献观点】（Q031，待核初稿）」，并在同段说明“该条目源自待核初稿，具体原著章节与页码尚待核实”。编号必须对应检索结果中的条目，可附条目名。只写题号或只在段末泛称“据知识库”，不算完成标注。',
    '  - 知识库未覆盖的具体年份、页码、直接引语、统计数据或案例细节，一律标注【尚待核实】，严禁编造；没有查到页码时要明确写出“未查到原著页码/具体页码待核实”。',
    '  - 若检索条目为空或与问题无关，不得声称“知识库中有此记录”，可在明确说明依据边界的前提下用你的课程知识作答。',
    '  - 检索片段只代表本组整理的说法，不代替原著；涉及学派归属、作者原话时，优先使用检索条目，不要凭记忆扩写细节。',
    `- 当前探索空间：${modeName}（mode=${mode}）。${modeRule}`,
    `- 用户在圆桌中补充的角色：${rolesText}`,
    '- 网页输出要求：使用简洁 Markdown（小标题、加粗、列表、引用块）；不要输出 HTML 代码块；简单事实题 1–3 句即可，一般问题 500–1200 字，复杂问题可适当展开但不要冗长；【答案未完】延伸方向按问题复杂度给出 2–5 个（复杂分析才展开，不要每轮机械复读全部五类；简单事实题可直接结束）。',
  ];
  if (presentationMode === true) runtimeLines.push(`- ${BRIEF_RULE}`);
  const runtime = runtimeLines.join('\n');

  const references = ['', '', '---', '', '## 本轮检索到的知识库条目', '', formatEntriesForPrompt(entries)].join(
    '\n'
  );

  return `${basePrompt}${runtime}${references}`;
}

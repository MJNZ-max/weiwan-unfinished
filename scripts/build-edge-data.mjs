// 构建脚本：把 knowledge/*.md 与 prompts/system-prompt-base.md 内嵌为纯 JS 数据模块，
// 供 Netlify Edge Function 使用（Edge 运行时没有文件系统）。本地 Node 服务不依赖它，但可以一起生成保持同步。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'lib', 'generated');
const OUT_FILE = path.join(OUT_DIR, 'knowledge-data.js');

function listMarkdown(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.toLowerCase().endsWith('.md'))
    .sort();
}

const knowledgeFiles = [];
for (const { dir, status } of [
  { dir: 'verified', status: 'verified' },
  { dir: 'pending', status: 'pending' },
]) {
  const abs = path.join(ROOT, 'knowledge', dir);
  for (const file of listMarkdown(abs)) {
    knowledgeFiles.push({
      source: `${dir}/${file}`,
      status,
      content: fs.readFileSync(path.join(abs, file), 'utf8'),
    });
  }
}

const basePrompt = fs.readFileSync(path.join(ROOT, 'prompts', 'system-prompt-base.md'), 'utf8');

const output = `// 自动生成的文件，请勿手工修改。重新生成：npm run build:edge
// 数据来源：knowledge/verified、knowledge/pending 与 prompts/system-prompt-base.md
export const KNOWLEDGE_FILES = ${JSON.stringify(knowledgeFiles)};
export const BASE_PROMPT = ${JSON.stringify(basePrompt)};
`;

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT_FILE, output, 'utf8');

console.log(
  `已生成 ${path.relative(ROOT, OUT_FILE)}：知识库文件 ${knowledgeFiles.length} 个，共 ${knowledgeFiles.reduce(
    (n, f) => n + f.content.length,
    0
  )} 字符；系统提示词 ${basePrompt.length} 字符。`
);

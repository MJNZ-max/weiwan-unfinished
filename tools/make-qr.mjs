// 生成公网入口二维码：node tools/make-qr.mjs <url>
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

const qrcode = require(path.join(here, 'package', 'dist', 'qrcode.js'));
const { PNG } = require(path.join(here, 'pngjs', 'package', 'lib', 'png.js'));

const url = process.argv[2];
if (!url || !/^https?:\/\//.test(url)) {
  console.error('usage: node tools/make-qr.mjs <url>');
  process.exit(1);
}

const qr = qrcode(0, 'M');
qr.addData(url);
qr.make();
const count = qr.getModuleCount();

const margin = 4;
const cell = 12;
const size = (count + margin * 2) * cell;
const png = new PNG({ width: size, height: size });
for (let y = 0; y < size; y++) {
  for (let x = 0; x < size; x++) {
    const mx = Math.floor(x / cell) - margin;
    const my = Math.floor(y / cell) - margin;
    const dark = mx >= 0 && my >= 0 && mx < count && my < count && qr.isDark(my, mx);
    const idx = (size * y + x) << 2;
    png.data[idx] = dark ? 0x24 : 0xff;
    png.data[idx + 1] = dark ? 0x2a : 0xff;
    png.data[idx + 2] = dark ? 0x35 : 0xff;
    png.data[idx + 3] = 255;
  }
}

fs.writeFileSync(path.join(root, 'qr.png'), PNG.sync.write(png));
const svg = qr.createSvgTag({ cellSize: 8, margin: 32, scalable: true });
fs.writeFileSync(path.join(root, 'qr.svg'), svg);
fs.writeFileSync(
  path.join(root, 'LIVE-LINK.md'),
  `# 未完 UNFINISHED · 课程作业访问入口

- 公网链接（Netlify 常驻）：${url}
- 二维码：qr.png / qr.svg
- 本机入口：http://localhost:3000
- 生成时间：${new Date().toLocaleString('zh-CN', { hour12: false })}

> 说明：网站部署在 Netlify，电脑关机或断网后仍可访问；在 Netlify 站点设置里配置的是 DEEPSEEK_API_KEY，API Key 不出现在网页中。
> 更新知识库：修改 knowledge/ 或 prompts/ 后运行 npm run build:edge，提交并推送到 GitHub，Netlify 会自动重新部署，链接与二维码不变。
> 本机配置页（仅本机可访问）：http://localhost:3000/setup
`,
);
console.log(`qr.png ${size}px, ${count} modules; qr.svg ${svg.length} bytes; link -> ${url}`);

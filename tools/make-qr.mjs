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

- 公网链接（Serveo 临时隧道）：${url}
- 二维码：qr.png / qr.svg
- 本机入口：http://localhost:3000
- 生成时间：${new Date().toLocaleString('zh-CN', { hour12: false })}

> 说明：链接由本机电脑经 Serveo SSH 隧道提供。电脑休眠、断网或隧道进程退出后链接失效；重新运行隧道会得到新的随机地址，需重新生成二维码。
> 本机配置页（仅本机可访问）：http://localhost:3000/setup
`,
);
console.log(`qr.png ${size}px, ${count} modules; qr.svg ${svg.length} bytes; link -> ${url}`);

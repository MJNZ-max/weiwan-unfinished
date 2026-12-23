# 「未完 UNFINISHED」问答助手 · API 接口说明

> 厦门大学《公共管理学说史》第 8 组 · 课程作业测试用
> 文档时间：2026-12-22

## 1. 部署入口

| 项目 | 地址 |
| --- | --- |
| 网页（手机/电脑浏览器打开、扫码后也进这里） | https://weiwan-unfinished.netlify.app |
| API 基础地址 | https://weiwan-unfinished.netlify.app |
| 源码仓库（GitHub） | https://github.com/MJNZ-max/weiwan-unfinished |
| 成果展示页（仓库内） | `qa-assistant/docs/成果展示/成果展示.html` |

> 注意：`/api/chat` 是 POST 接口，**不是**给手机浏览器直接打开的页面；在地址栏直接打开会返回 404 JSON，这是正常行为。推荐先打开上面的网页提问。

## 2. 认证与限额

- **测试者不需要提供 API Key**。DeepSeek Key 只保存在 Netlify 站点环境变量里，由服务端代为调用模型。
- 每个 IP 每分钟最多 20 次提问。
- 全站每日提问总额默认 120 次（环境变量 `DAILY_QUESTION_LIMIT` 可调，`0` 为不限）；超出后返回 429，次日（UTC 零点）重置。
- 边缘函数按实例运行，限额为各实例内存计数，属于"尽力而为"的软保护，不是精确的全局计数。
- 单条消息最多 4000 字符；服务端只取最近 12 条历史；请求模型 `deepseek-chat`，temperature 0.7，max_tokens 1800。
- 知识库检索：每次提问从 145 个已核验知识单元（100 题问答 + 45 个 A 组统一主稿 KB 单元）中检索最相关的 4–6 条注入提示词，并在回答中要求标注题号/KB 编号及修订或主稿状态。

## 3. 接口列表

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 服务状态、是否已配置模型 Key、知识库统计 |
| GET | `/api/config` | 公开配置（品牌文案、模式、示例问题、知识库统计） |
| POST | `/api/chat` | 提问；返回 SSE 流式响应 |
| POST | `/api/setup` | 仅本地 Node 服务可用；公网部署固定返回 403 |

### 3.1 GET /api/health

```bash
curl https://weiwan-unfinished.netlify.app/api/health
```

```json
{
  "ok": true,
  "configured": true,
  "model": "deepseek-chat",
  "knowledge": { "total": 100, "verified": 60, "pending": 40 }
}
```

### 3.2 GET /api/config

返回前端所需公开信息：`siteName`、`pageTitle`、`tagline`、`courseName`、`groupName`、`opening`、`modes`（5 个模式：`auto` 自动探索、`knowledge` 知识星海、`discourse` 话语解构、`roundtable` 众声圆桌、`resonance` 思想回响）、`samples`（各模式示例问题）、`model`、`configured`、`knowledge`。不包含任何密钥。

### 3.3 POST /api/chat

请求头：`Content-Type: application/json`

请求体：

```json
{
  "messages": [
    { "role": "user", "content": "法默尔《公共行政的语言》初版于哪一年？" }
  ],
  "mode": "knowledge",
  "roles": [],
  "presentationMode": false
}
```

字段说明：

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `messages` | 是 | 对话历史，按时间顺序；只接受 `user` 与 `assistant` 两种 role；最后一条必须是 `user`。每条最多 4000 字符，服务端只保留最近 12 条。多轮对话就把之前所有轮次按顺序带回来（同一个案例的连续追问）。 |
| `mode` | 否 | 探索空间：`auto`（默认，按问题意图路由）、`knowledge`、`discourse`、`roundtable`、`resonance`；不合法时回退 `auto`。 |
| `roles` | 否 | 仅 `roundtable` 使用：用户补充的圆桌角色名数组（如 `["困难学生","资助中心教师","算法工程师","学生代表"]`），最多 8 个。 |
| `presentationMode` | 否 | 布尔，默认 `false`。为 `true` 时在系统提示词末尾追加“课堂演示模式”简明规则（知识解释约 200–300 字、文本分析约 250–350 字、圆桌/理论比较约 300–400 字、质疑复核约 200–300 字），保留证据与不确定性；不改变其他字段与 SSE 格式。仅 `true` 生效，字符串等其它值按 `false` 处理。 |
| `newChat` | 否 | 前端标记位；服务端不读取，新对话只需发送新的 `messages` 数组。 |

响应：`200 OK`，`Content-Type: text/event-stream; charset=utf-8`，流式 SSE。第一帧是自定义的 `weiwan_meta`，随后是 DeepSeek 兼容的 `data: {"choices":[{"delta":{"content":"..."}}]}` 片段，结束帧为上游的 `data: [DONE]`：

```
data: {"weiwan_meta":{"mode":"knowledge","model":"deepseek-chat","remaining":119,"retrieved":[{"id":"Q031","title":"戴维·约翰·法默尔为什么在《公共行政的语言》中把现代官僚制称为一种\"方言\"（Dialect）？","status":"pending","space":"知识星海","anchor":"待成员A核验原著章节与译名"}]}}

data: {"choices":[{"delta":{"content":"法默尔《公共行政的语言》初版于 **1995 年**。"}}]}

data: {"choices":[{"delta":{"content":"\n\n【文献观点】（Q031，待核初稿）..."}}]}

data: [DONE]
```

`weiwan_meta.retrieved` 列出本轮检索命中的知识库条目（题号、标题、状态 `verified`/`pending`、空间、依据锚点）；`remaining` 为当日剩余提问额度（按实例计数，仅供参考）。回答本身的正文来自后续 `delta.content` 拼接。若上游不足 200 则返回 JSON 错误（见下节），不走 SSE。

#### 最小测试示例（Node.js 18+，复制即可运行）

```js
const base = "https://weiwan-unfinished.netlify.app";

const res = await fetch(`${base}/api/chat`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    messages: [{ role: "user", content: "法默尔《公共行政的语言》初版于哪一年？" }],
    mode: "knowledge",
  }),
});

if (!res.ok) {
  console.error(res.status, await res.text());
  process.exit(1);
}

const reader = res.body.getReader();
const decoder = new TextDecoder();
let buffer = "";
let meta = null;
let answer = "";

while (true) {
  const { value, done } = await reader.read();
  if (done) break;
  buffer += decoder.decode(value, { stream: true });
  const lines = buffer.split("\n");
  buffer = lines.pop() ?? "";
  for (const line of lines) {
    if (!line.startsWith("data:")) continue;
    const payload = line.slice(5).trim();
    if (!payload || payload === "[DONE]") continue;
    let evt;
    try { evt = JSON.parse(payload); } catch { continue; }
    if (evt.weiwan_meta) meta = evt.weiwan_meta;
    else {
      const t = evt.choices?.[0]?.delta?.content;
      if (t) answer += t;
    }
  }
}

console.log("meta:", JSON.stringify(meta, null, 2));
console.log("answer:\n" + answer);
```

也可以直接运行仓库里的自测脚本（等价于上面的检查，并打印摘要）：

```bash
node scripts/api-selftest.mjs
# 或指定地址：
node scripts/api-selftest.mjs https://weiwan-unfinished.netlify.app
```

#### curl（PowerShell 中请用 curl.exe，`-N` 关闭缓冲）

```bash
curl -N https://weiwan-unfinished.netlify.app/api/chat \
  -H "Content-Type: application/json" \
  -d '{"messages":[{"role":"user","content":"法默尔《公共行政的语言》初版于哪一年？"}],"mode":"knowledge"}'
```

### 3.4 错误响应

错误均为 JSON `{ "error": "..." }`，常见状态码：

| 状态码 | 触发条件 | 说明 |
| --- | --- | --- |
| 400 | JSON 解析失败 / 缺少有效 `messages` / 最后一条不是 `user` | `请求格式有误。` 或 `没有收到有效的问题。` |
| 403 | POST `/api/setup`（公网部署） | `公网部署无需本机配置页面；请直接在 Netlify 站点设置中配置环境变量 DEEPSEEK_API_KEY。` |
| 404 | 未知 `/api/*` 路径；浏览器 GET `/api/chat` | `接口不存在。`（GET `/api/chat` 返回 404 JSON，属正常） |
| 405 | 方法不匹配（如 GET 除 health/config 外的接口） | `请求方法不支持。` |
| 429 | 每分钟超过 20 次 / 每日全站额度用完 | `提问太频繁啦，请稍等一分钟再试（每分钟最多 20 次）。` 或 `今天的提问额度已经用完啦（每日上限 120 次），请明天再来～` |
| 500 | 服务端未预期异常 | `服务端出错了，请稍后再试。` |
| 502 | 上游模型服务错误（Key 无效、余额不足、上游限流/超时等） | 中文提示，如 `API Key 无效或已过期…`、`DeepSeek 账户余额不足…`、`模型服务繁忙…` |
| 503 | 站点未配置 `DEEPSEEK_API_KEY` | `服务端还没有配置 DEEPSEEK_API_KEY，请在 Netlify 站点环境变量中设置。` |

## 4. 测试建议

- 推荐五个模式各试一问：
  - `knowledge`：`法默尔《公共行政的语言》初版于哪一年？`
  - `discourse`：`请解构这段话：“数据客观公正，系统结论无需解释。”` 或课包里的某份通知；
  - `roundtable`：`围绕“AI 摄像头用于公共自习室占座管理”开一次众声圆桌。`（可加 `roles`）
  - `resonance`：`用四个理论框架比较“12345 热线接诉即办”考核机制。`
  - `auto`：试试错误前提问题，观察是否先纠偏（如“哈贝马斯为什么是后现代公共行政学的主要创始人？”）。
- 多轮测试（如 T-30 五轮）：每次请求都把完整历史（user/assistant 交替）放在 `messages` 里；`mode` 可逐轮切换；圆桌轮可带 `roles`；课堂演示/简明回答可加 `"presentationMode": true`（`node scripts/test-t30-online.mjs --presentation` 会自动带上并记录完整耗时与是否收到 `[DONE]`）。
- 观察点：`weiwan_meta.retrieved` 是否命中了相关条目；回答中是否用「【文献观点】（Qxxx，已修订/待核初稿）」标注依据；对未覆盖的年份/页码是否如实标注【尚待核实】/“未查到原著页码”；话语解构是否拒绝打分、不推断起草者真实动机；圆桌是否声明【模拟情境】并列出缺席者；思想回响是否不假扮学者本人、不预设后现代必胜。
- 请勿把真实学生姓名、学号、联系方式等个人敏感信息贴进问题；课程测试适度调用，避免耗尽每日额度。

## 5. 本地运行与源码

- 源码仓库：<https://github.com/MJNZ-max/weiwan-unfinished>（通过 `git clone` 获取）。
- 老师/同学若需要离线压缩包：仓库根目录提供 `dist/weiwan-unfinished-source-<commit>.zip`（在本地由 `git archive HEAD` 生成，只含已提交文件，不含 `.env` 与任何密钥）。
- 本地运行：`qa-assistant/` 目录下复制 `.env.example` 为 `.env` 并填入自己的 `DEEPSEEK_API_KEY`，然后 `npm start`，打开 <http://localhost:3000>。（自己的问卷需要自己的 Key；GitHub 仓库不包含 Key。）
- 本地 Node 服务与 Netlify Edge Function 共用 `config.js`、`lib/knowledge-core.js`、`lib/prompts-core.js`；修改知识库后运行 `npm run build:edge` 重新生成 Edge 数据模块。

## 6. 代码位置（供二次开发/审阅）

- API 实现：`netlify/edge-functions/api.js`（Netlify Edge Function，SSE）；`server.js`（本地 Node 服务，接口行为一致）。
- 检索与提示词：`lib/knowledge-core.js`、`lib/prompts-core.js`、`knowledge/verified/`、`knowledge/pending/`、`prompts/system-prompt-base.md`。
- 前端：`public/index.html`、`public/styles.css`、`public/app.js`。
- 测试脚本：`scripts/test-edge.mjs`（本地 handler 冒烟）、`scripts/api-selftest.mjs`（线上接口自测）、`scripts/test-t30-online.mjs`（T-30 五轮线上实测）。

# 未完 UNFINISHED · 后现代公共行政学思想探索伙伴（网页问答助手）

> 厦门大学《公共管理学说史》第 8 组 · 答案有边界，思想无终点

把「未完 UNFINISHED」做成一个打开链接（或扫码）就能提问的网页程序：前端聊天界面，后端零依赖 Node 服务，转发到 DeepSeek，并自动检索本组的课程知识库（100 题）注入回答。

## 本地运行

需要 Node.js 18 或更高版本（无需 `npm install`）。

1. 复制 `.env.example` 为 `.env`，填入 DeepSeek API Key：

   ```
   DEEPSEEK_API_KEY=sk-你的key
   ```

   也可以先启动服务，再打开本机配置页 <http://localhost:3000/setup> 粘贴 Key 并保存（仅本机可访问，保存后自动锁定）。

2. 在 `qa-assistant` 目录运行：

   ```bash
   npm start
   ```

3. 打开 <http://localhost:3000>。修改 `.env` 后刷新页面即可生效，无需重启。

可选环境变量：`DEEPSEEK_MODEL`（默认 `deepseek-chat`）、`DEEPSEEK_BASE_URL`（默认 `https://api.deepseek.com`）、`DAILY_QUESTION_LIMIT`（全站每日提问上限，默认 `120`，`0` 表示不限）、`PORT`（默认 `3000`）、`HOST`（默认 `0.0.0.0`）。

## 功能

- **四个探索空间 + 自动探索**：知识星海 / 话语解构 / 众声圆桌 / 思想回响；顶部切换，自动模式按问题意图路由。
- **本地知识库检索（真 RAG）**：每次提问先检索 `knowledge/`（已修订 60 题优先，另有 40 题待核初稿），把最相关的 1–4 条注入系统提示词，并让模型引用题号、对「待核初稿」明确标注待核与【尚待核实】。
- **证据之锚**：回答按【文献观点】【AI理论推演】【模拟情境】【尚待核实】区分信息性质；消息下方显示检索依据标签，可展开查看条目与参考依据。
- **答案未完**：复杂问题给出延伸方向，并有一键追问（查看依据 / 质疑你的回答 / 换一个理论视角 / 还有谁没有被听见 / 哪些问题还没有答案）。
- **圆桌补充角色**：选择「众声圆桌」时，可填写想邀请的角色（如社区书记、电梯公司），会优先纳入【模拟情境】。
- **流式回答**：DeepSeek SSE 流式输出（Markdown 渲染，含表格与引用块），支持停止生成与新对话；页面适配手机与桌面。
- **安全**：API Key 只存在服务器 `.env`，不出现在网页与代码中；仅允许 user/assistant 消息角色；单个 IP 每分钟最多 20 次提问；全站每日提问总数上限（默认 120 次，`DAILY_QUESTION_LIMIT` 可调）；部署在代理后时按 `X-Forwarded-For` 识别真实访客 IP。

## 目录结构

```
qa-assistant/
├── server.js              # HTTP 服务：静态页面 + /api/health /api/config /api/chat
├── config.js              # 品牌文案、模型参数、四个空间与示例问题
├── prompts.js             # 组装系统提示词（B2 基础 + 网页运行规则 + 本轮检索条目）
├── knowledge.js           # 解析课程知识库 + 关键词检索（中文二元组 + IDF 加权）
├── prompts/system-prompt-base.md   # 课程包原始系统提示词（一字未改）
├── knowledge/verified/    # 已修订 60 题
├── knowledge/pending/     # 待核初稿 40 题 + F2 文献清单
├── public/                # 聊天页面（index.html / styles.css / app.js）
├── public/assets/         # 课程包品牌素材（云鲸、主标、四空间卡片等）
├── .env.example           # 环境变量模板
└── README.md
```

## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 服务状态、是否已配置 Key、知识库统计 |
| GET | `/api/config` | 公开配置（品牌文案、空间、示例问题、知识库统计） |
| POST | `/api/chat` | 请求体 `{ "messages": [{role, content}], "mode": "auto|knowledge|discourse|roundtable|resonance", "roles": ["..."], "newChat": false }`；返回 SSE：先发 `{"weiwan_meta": { retrieved, mode, model }}`，随后透传 DeepSeek `data:` 增量 |

错误约定：未配置 Key → 503；上游 401/402/429 等 → 中文错误提示；每分钟超过 20 次 → 429。

## 内容来源与边界

- `prompts/system-prompt-base.md`、`knowledge/` 来自课程包 `Group8_WeiWan_DeepSeek_Harness_Workspace.zip`；知识库为课程主题限定范围的本地材料，不代表开放网络上的全部公共管理文献。
- 待核初稿条目在提示词中被要求标注「待核」，回答中的具体页码、年份、引语仍可能未覆盖，需要以原著或实地调研核对。
- 示例问题刻意包含一个常见错误前提（「哈贝马斯为什么是后现代公共行政学的主要创始人？」），用来展示纠正错误前提的行为。

## 永久部署到公网（Render · 免费常驻）

本项目自带 `render.yaml`（Blueprint），推送到 GitHub 后在 Render 里选一次仓库即可得到固定的 HTTPS 链接，不需要开着你的电脑。

### 第 1 步：把仓库推到 GitHub

```bash
cd qa-assistant
git init
git add .
git commit -m "未完 UNFINISHED 问答助手"
git remote add origin git@github.com:<你的用户名>/weiwan-unfinished.git   # SSH 方式，HTTPS 在当前网络不稳定
git push -u origin main
```

`.gitignore` 已忽略 `.env`、`tools/` 里的下载物，Key 不会进仓库。

### 第 2 步：在 Render 里部署

1. 打开 <https://dashboard.render.com>，用 GitHub 账号登录。
2. **New → Blueprint**，选择 `weiwan-unfinished` 仓库，Render 会自动读取 `render.yaml`（免费实例 `free`、新加坡节点、启动命令 `node server.js`、健康检查 `/api/health`）。
3. 在环境变量里填 `DEEPSEEK_API_KEY`（`sync: false` 表示只由你在网页上填），其余变量已由 `render.yaml` 给出：
   - `DEEPSEEK_MODEL=deepseek-chat`
   - `DAILY_QUESTION_LIMIT=120`（全站每日提问总数上限，可按需调整，`0` 为不限）
4. 点击 **Apply / Deploy**，等 2–3 分钟；状态变成 **Live** 后得到固定地址 `https://weiwan-unfinished.onrender.com`（名字重复时以 Render 分配为准）。

也可以在 Render 里手动 **New → Web Service**：Build Command `npm install`，Start Command `node server.js`，Health Check Path `/api/health`，然后手动加同样的环境变量。

### 第 3 步：生成二维码交付

```bash
node tools/make-qr.mjs https://weiwan-unfinished.onrender.com
```

输出 `qr.png`、`qr.svg` 与 `LIVE-LINK.md`。把链接和二维码交给老师即可。

### 需要注意

- **Render 免费实例会休眠**：约 15 分钟无访问会暂停，下一次打开需要约 30–60 秒冷启动（首次打开慢一点是正常的）。
- **公开链接的额度保护**：API Key 只存在 Render 服务器端；单个 IP 每分钟最多 20 次提问；全站每日提问上限由 `DAILY_QUESTION_LIMIT` 控制（默认 120 次），超过后返回「今天的提问额度已经用完啦」，避免被刷爆 DeepSeek 额度。
- `/setup` 只允许本机访问，公网访客看不到也改不了配置。
- 修改 `DAILY_QUESTION_LIMIT` 或 Key：在 Render 服务页 **Environment** 里改，保存后会自动重新部署。
- 如果改用临时演示：`ssh -o StrictHostKeyChecking=no -o ServerAliveInterval=30 -o ExitOnForwardFailure=yes -R 80:127.0.0.1:3000 serveo.net` 可把本机映射为临时 HTTPS 地址，但 Serveo 匿名隧道仅约 10 分钟有效，且电脑休眠/断网即失效，不适合作为作业交付。
- 已测试通过的场景：知识星海事实题（含待核标注）、错误前提示例、话语解构、众声圆桌（含补充角色）、思想回响四框架对比、本地流式问答。

## 配置页与二维码工具

- `public/setup.html` + `public/setup.js`：本机录入 Key 页面，`POST /api/setup` 只允许 Host 为 `localhost/127.0.0.1` 且来源为回环地址的请求；已配置后返回 409 锁定。
- `tools/make-qr.mjs`：用 `tools/` 下的 `qrcode-generator` 与 `pngjs` 生成 `qr.png` / `qr.svg`。

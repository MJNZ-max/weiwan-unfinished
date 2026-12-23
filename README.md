# 未完 UNFINISHED · 后现代公共行政学思想探索伙伴（网页问答助手）

> 厦门大学《公共管理学说史》第 8 组 · 答案有边界，思想无终点

把「未完 UNFINISHED」做成一个打开链接（或扫码）就能提问的网页程序：前端聊天界面，本地零依赖 Node 服务（或 Netlify Edge Function），转发到 DeepSeek，并自动检索本组的课程知识库（100 题问答 + 45 个 A 组统一主稿知识单元，共 145 个知识单元）注入回答。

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
- **本地知识库检索（真 RAG）**：每次提问先检索 `knowledge/`（A/B/C 已核验 100 题问答 + A 组统一主稿 45 个 KB 知识单元，共 145 个知识单元，均以已核验状态入库并保留条目内待核提示），把最相关的 4–6 条注入系统提示词，并让模型引用题号/条目编号、对未核内容明确标注待核与【尚待核实】。
- **证据之锚**：回答按【文献观点】【AI理论推演】【模拟情境】【尚待核实】区分信息性质；消息下方显示检索依据标签，可展开查看条目与参考依据。
- **答案未完**：复杂问题给出延伸方向，并有一键追问（查看依据 / 质疑你的回答 / 换一个理论视角 / 还有谁没有被听见 / 哪些问题还没有答案）。
- **圆桌补充角色**：选择「众声圆桌」时，可填写想邀请的角色（如社区书记、电梯公司），会优先纳入【模拟情境】。
- **思想星海地图**：首页欢迎区下方展示课程包原始地图，四个岛屿热区（知识星海 / 话语解构 / 众声圆桌 / 思想回响）与顶部导航、卡片同步选中；切换只改变本轮空间，不清空对话、不自动发送问题；手机端可直接使用下方卡片。
- **云鲸五种状态**：陪伴（首页 / 等待输入 / 完成）→ 探索（知识星海 / 查看依据）→ 思考（话语解构 / 思想回响 / 自动）→ 倾听（众声圆桌 / 质疑）→ 启航（后续探索操作）；桌面端显示在右侧状态卡，窄屏为输入框上方紧凑状态条，状态仅作界面反馈。
- **课堂简明模式**：右上角开关，默认关闭；开启后前端随请求发送 `presentationMode: true`，后端在系统提示词末尾追加简明规则（回答更短、保留证据与不确定性），不会清空对话，普通模式仍可完整回答。
- **流式回答**：DeepSeek SSE 流式输出（Markdown 渲染，含表格与引用块），支持停止生成与新对话；页面适配手机与桌面。
- **安全**：API Key 只存在服务器环境变量中，不出现在网页与代码中；仅允许 user/assistant 消息角色；单个 IP 每分钟最多 20 次提问；全站每日提问总数上限（默认 120 次，`DAILY_QUESTION_LIMIT` 可调）；部署在代理后时按转发头识别真实访客 IP。

## 目录结构

```
qa-assistant/
├── server.js                          # 本地 Node 服务：静态页面 + /api/health /api/config /api/chat
├── config.js                          # 品牌文案、模型参数、四个空间与示例问题（Node / Edge 共用）
├── prompts.js                         # Node 侧系统提示词组装（读取 prompts/system-prompt-base.md）
├── knowledge.js                       # Node 侧知识库读取 + 检索（核心在 lib/knowledge-core.js）
├── lib/knowledge-core.js              # 无平台依赖的解析 / 检索 / 提示词条目格式化（Node 与 Edge 共用）
├── lib/prompts-core.js                # 无平台依赖的提示词拼装（Node 与 Edge 共用）
├── lib/generated/knowledge-data.js    # 构建脚本生成的 Edge 数据模块（勿手改）
├── netlify.toml                       # Netlify 配置：发布 public/，/api/* 交给 Edge Function
├── netlify/edge-functions/api.js      # Netlify Edge Function 版 API（Deno，SSE 流式）
├── scripts/build-edge-data.mjs        # 把知识库与提示词内嵌为 Edge 数据模块
├── scripts/test-edge.mjs              # 本地用 Node 直接测 Edge handler（不依赖 Deno / Netlify CLI）
├── prompts/system-prompt-base.md      # 课程包原始系统提示词（一字未改）
├── knowledge/verified/                # 已核验 145 个知识单元（100 题问答 + 45 个统一主稿 KB 单元）
├── knowledge/pending/                 # 仅剩 F2 参考文献线索清单（不参与检索）
├── public/                            # 聊天页面（index.html / styles.css / app.js）
├── public/assets/                     # 课程包品牌素材（云鲸、主标、四空间卡片等）
├── public/setup.html + setup.js       # 本机录入 Key 页面（仅本地 Node 服务提供）
├── .env.example                       # 环境变量模板
└── README.md
```

## 接口

完整接口文档（请求字段、SSE 帧格式、错误码、curl/Node 示例、测试建议）：[`docs/API接口说明.md`](docs/API接口说明.md)。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 服务状态、是否已配置 Key、知识库统计 |
| GET | `/api/config` | 公开配置（品牌文案、空间、示例问题、知识库统计） |
| POST | `/api/chat` | 请求体 `{ "messages": [{role, content}], "mode": "auto|knowledge|discourse|roundtable|resonance", "roles": ["..."], "newChat": false }`；返回 SSE：先发 `{"weiwan_meta": { retrieved, mode, model, remaining }}`，随后透传 DeepSeek `data:` 增量 |

本地 Node 服务另有 `POST /api/setup`（仅本机回环地址可用，用于把 Key 写入 `.env`）；Netlify Edge 版本禁用该接口（公网部署请在站点环境变量中配置 Key）。

错误约定：未配置 Key → 503；上游 401/402/429 等 → 中文错误提示；每分钟超过 20 次或全站每日额度用完 → 429。

### 给同学/老师的快速测试

```bash
# 线上自测（无需 API Key，会消耗 1 次每日额度）：
node scripts/api-selftest.mjs
# 或 npm run selftest
# 或指定地址：
node scripts/api-selftest.mjs https://weiwan-unfinished.netlify.app
```

也可以直接用 `curl`/`fetch` 按 [`docs/API接口说明.md`](docs/API接口说明.md) 中的最小示例调用 `https://weiwan-unfinished.netlify.app/api/chat`。

### 源码分发

- GitHub 仓库：<https://github.com/MJNZ-max/weiwan-unfinished>
- 离线压缩包（只含已提交文件，不含 `.env` 与密钥）：在 `qa-assistant/` 执行 `git archive --format=zip -o dist/weiwan-unfinished-source-<commit>.zip HEAD`；本机已生成的包位于 `dist/`（该目录不入库，见 `.gitignore`）。

## 内容来源与边界

- `prompts/system-prompt-base.md`、`knowledge/` 来自课程包 `Group8_WeiWan_DeepSeek_Harness_Workspace.zip`；知识库为课程主题限定范围的本地材料，不代表开放网络上的全部公共管理文献。
- 待核初稿条目在提示词中被要求标注「待核」，回答中的具体页码、年份、引语仍可能未覆盖，需要以原著或实地调研核对。
- 示例问题刻意包含一个常见错误前提（「哈贝马斯为什么是后现代公共行政学的主要创始人？」），用来展示纠正错误前提的行为。

## 永久部署到公网（Netlify · 免绑卡常驻）

仓库已托管在 GitHub：<https://github.com/MJNZ-max/weiwan-unfinished>。Netlify 直接读取仓库里的 `netlify.toml`：前端 `public/` 由 CDN 托管，`/api/*` 由 Netlify Edge Function 处理（Deno 运行时；SSE 流式输出，等待上游的时间不计入 CPU 限制）。免费方案不需要绑定银行卡。

### 第 1 步：在 Netlify 导入仓库并部署

1. 打开 <https://app.netlify.com>，用 GitHub 账号登录（首次使用需授权 Netlify 访问仓库）。
2. **Add new site → Import an existing project → Deploy with GitHub**，选择 `MJNZ-max/weiwan-unfinished`（若看不到仓库，先点“Configure the Netlify app on GitHub”授权）。
3. 构建配置会从 `netlify.toml` 自动读取，一般无需修改：
   - **Build command**：`node scripts/build-edge-data.mjs`
   - **Publish directory**：`public`
4. 展开 **Environment variables**（或部署后在站点设置里加），添加：
   - `DEEPSEEK_API_KEY` = 你的 DeepSeek Key（必填，不要提交到仓库）
   - `DEEPSEEK_MODEL` = `deepseek-chat`（可选）
   - `DAILY_QUESTION_LIMIT` = `120`（可选，全站每日提问总数上限，`0` 为不限）
5. 点击 **Deploy site**，等待 1–2 分钟构建完成。地址形如 `https://<随机名>.netlify.app`；可在 **Site configuration → Change site name** 改成 `weiwan-unfinished`，得到固定地址 `https://weiwan-unfinished.netlify.app`。

### 第 2 步：生成二维码交付

部署成功后运行：

```bash
node tools/make-qr.mjs https://weiwan-unfinished.netlify.app
```

输出 `qr.png`、`qr.svg` 与 `LIVE-LINK.md`。把链接和二维码交给老师即可。

### 更新知识库或提示词

修改 `knowledge/` 或 `prompts/system-prompt-base.md` 后，先重新生成 Edge 数据模块并提交：

```bash
npm run build:edge
git add -A
git commit -m "更新知识库"
git push
```

Netlify 会自动重新构建部署，网站地址和二维码不变。

### 本地验证 Edge 版 API

```bash
node scripts/test-edge.mjs
```

脚本用 Node 直接调用 `netlify/edge-functions/api.js` 的 handler（验证 health、config、无 Key 503、SSE 流式与知识库检索命中），不依赖 Deno 或 Netlify CLI。

### 需要注意

- **额度保护**：API Key 只存在 Netlify 站点环境变量中。单个 IP 每分钟最多 20 次提问，全站每日上限由 `DAILY_QUESTION_LIMIT` 控制（默认 120 次），超过后返回「今天的提问额度已经用完啦」。边缘函数按实例运行，限流/每日计数是每个实例各自的内存计数（尽力而为，不是跨实例全局精确计数）。
- **新项目默认私有**：Netlify 对新建团队/项目默认开启私有可见性，访问会返回 401 并要求登录 Netlify。部署成功后请在 **Project configuration → General → Visitor access → Project visibility** 把 Production（以及需要的话 Previews）改为 **Public** 并保存。
- **公网不可写配置**：`POST /api/setup` 在 Edge 版本直接返回 403；`/setup` 与 `/setup.html` 在 `netlify.toml` 中被重定向到首页。修改 Key 请到 Netlify 站点 **Site configuration → Environment variables**，保存后触发重新部署（Deploys → Trigger deploy → Clear cache and deploy site）。
- **Render 方案说明**：之前尝试的 Render Blueprint 对部分账号要求填写付款信息（Add card），因此改用 Netlify；原 `render.yaml` 已移除。
- 已测试通过的场景：知识星海事实题（含待核标注）、错误前提示例、话语解构、众声圆桌（含补充角色）、思想回响四框架对比、本地 Node 版与 Edge handler 版流式问答。

## 配置页与二维码工具

- `public/setup.html` + `public/setup.js`：本机录入 Key 页面，`POST /api/setup` 只允许 Host 为 `localhost/127.0.0.1` 且来源为回环地址的请求；已配置后返回 409 锁定。仅本地 Node 服务可用。
- `tools/make-qr.mjs`：用 `tools/` 下的 `qrcode-generator` 与 `pngjs` 生成 `qr.png` / `qr.svg`。

## 成果展示与测试记录

- `docs/成果展示/成果展示.html`：可直接用浏览器打开的 B 部分成果展示页（含在线链接与二维码、T-30 五轮真实演示摘录、测试评分、迭代记录、真实截图与材料索引）；同目录有 `截图/`、`qr.png`、`qr.svg`。小组材料副本在 `weiwan_deepseek_harness/docs/成果展示/`。
- `docs/B5_测试原始记录/`：T-30 五轮线上实测的 v1（14:57）与 v2（15:06）原始 JSON/可读 Markdown；工作簿中引用的文件同存于 `weiwan_deepseek_harness/eval/B5_测试原始记录/`。
- `docs/项目全景说明与后续指南.md`：项目决策链、文件地图、限制与改进路线，第九节记录了 2026-12-22 B 部分完成情况（B1 知识库回填与 29 题审核记录、B5 T-30 实测与评分、B3 上线验证）。
- `scripts/test-t30-online.mjs`：可重复运行的线上 T-30 五轮同会话测试脚本（默认请求 `https://weiwan-unfinished.netlify.app`，可用 `T30_BASE_URL` 覆盖；加 `--presentation` 开启课堂简明模式并记录完整耗时与是否正常收到 `[DONE]`）。
- `scripts/capture-showcase.mjs`：用无头 Edge/Chrome（CDP）截取线上站点真实截图的脚本；沙箱环境需完整访问权限；运行后 `.edge-profile/` 已清理，如再次运行请自行删除。

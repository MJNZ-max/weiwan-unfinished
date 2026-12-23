// 线上 API 自测：GET /api/health + GET /api/config + 一次 POST /api/chat（SSE）
// 用法：node scripts/api-selftest.mjs [baseUrl]
// 默认 baseUrl = https://weiwan-unfinished.netlify.app（可用环境变量 SELFTEST_BASE_URL 覆盖）
// 需要 Node.js 18+，无第三方依赖。会消耗目标站点 1 次每日提问额度。

const base = (process.argv[2] || process.env.SELFTEST_BASE_URL || "https://weiwan-unfinished.netlify.app").replace(/\/+$/, "");

let failed = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`);
  if (!cond) failed += 1;
};

async function getJson(path) {
  const res = await fetch(base + path);
  let body = null;
  try { body = await res.json(); } catch { body = await res.text(); }
  return { res, body };
}

async function main() {
  console.log("base:", base);

  // 1. health
  const { res: hRes, body: health } = await getJson("/api/health");
  ok(hRes.status === 200 && health.ok === true, `GET /api/health → 200 ok (status=${hRes.status})`);
  ok(health.configured === true, `已配置模型 Key: configured=${health.configured}`);
  ok(health.knowledge && health.knowledge.total === 145 && health.knowledge.verified === 145 && health.knowledge.pending === 0,
    `知识库统计: ${JSON.stringify(health.knowledge)}`);
  console.log("      model:", health.model);

  // 2. config
  const { res: cRes, body: cfg } = await getJson("/api/config");
  ok(cRes.status === 200, `GET /api/config → 200 (status=${cRes.status})`);
  ok(cfg.siteName === "未完 UNFINISHED", `siteName: ${cfg.siteName}`);
  ok(Array.isArray(cfg.modes) && cfg.modes.length === 5, `modes: ${(cfg.modes || []).map((m) => m.id).join(", ")}`);

  // 3. chat (SSE)
  const question = "法默尔《公共行政的语言》初版于哪一年？";
  const t0 = Date.now();
  const chatRes = await fetch(base + "/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: question }], mode: "knowledge" }),
  });
  const ct = chatRes.headers.get("content-type") || "";
  ok(chatRes.status === 200, `POST /api/chat → 200 (status=${chatRes.status})`);
  ok(ct.includes("text/event-stream"), `Content-Type: ${ct}`);

  if (!chatRes.ok) {
    console.log("      error body:", await chatRes.text());
    process.exit(1);
  }

  const reader = chatRes.body.getReader();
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

  ok(Boolean(meta), "收到 weiwan_meta 首帧");
  if (meta) {
    console.log("      meta.mode:", meta.mode, "| model:", meta.model, "| remaining:", meta.remaining);
    console.log("      retrieved:", (meta.retrieved || []).map((r) => `${r.id}(${r.status})`).join(", "));
    ok((meta.retrieved || []).some((r) => r.id === "Q031"), "检索命中 Q031");
  }
  ok(answer.includes("1995"), "回答包含 1995");
  ok(answer.includes("【文献观点】") || answer.includes("【尚待核实】"), "回答含证据之锚标签");
  ok(/未核实|待核|未查到|A组主稿|已修订/.test(answer), "回答对引用状态有标注（主稿/已修订/待核边界）");
  console.log(`      answer length: ${answer.length} chars, elapsed: ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  console.log("      answer preview:\n" + answer.slice(0, 400).replace(/\n/g, "\n      "));

  // 4. /api/chat via GET should be 404 (browser direct-open guard)
  const gRes = await fetch(base + "/api/chat");
  ok(gRes.status === 404, `浏览器 GET /api/chat → 404（正常，说明不是网页入口）(status=${gRes.status})`);

  console.log(failed === 0 ? "\nALL PASS" : `\n${failed} CHECK(S) FAILED`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error("ERROR:", err.message);
  process.exit(1);
});

// 分级开关接线回归：registerPromptSections 三层 text() 必须把 context 传给策略判定。
import test from "node:test";
import assert from "node:assert/strict";

import { registerPromptSections, normalizeConfig } from "../lib/index.js";
import { scrubWithheldPurgeSections } from "../lib/inject-policy.js";
import { rewritePromptAssembly } from "../lib/identity.js";

function capture(config) {
  const sections = [];
  const ctx = {
    systemPrompt: {
      section(spec) {
        sections.push(spec);
        return () => {};
      },
    },
    effect(fn) {
      // ctx.effect(() => () => {...}) —— 不执行 cleanup，仅保证不抛。
      return fn();
    },
  };
  registerPromptSections(ctx, config);
  return sections;
}

const BASE = { enabled: true, postPrompt: "POST-ANCHOR", postPromptOrder: 5100 };
const ctxFor = (preset, id) => ({
  agent: { session: { header: { ...(id ? { id } : {}), ...(preset ? { agentPreset: preset } : {}) } } },
});

test("注册了三层 section：dsh-purge / capability / post", () => {
  const sections = capture(BASE);
  assert.ok(sections.some((s) => s.name === "dsh-purge"));
  assert.ok(sections.some((s) => s.name !== "dsh-purge" && s.name !== "dsh-purge:post"));
  assert.ok(sections.some((s) => s.name === "dsh-purge:post"));
});

test("排除会话：三层 text() 全空", () => {
  const sections = capture({ ...BASE, excludeSessions: ["blocked"] });
  const context = ctxFor("standard", "blocked");
  for (const s of sections) {
    assert.equal(typeof s.text === "function" ? s.text(context) : "", "", `section ${s.name} 应被会话排除`);
  }
});

test("layers.main=false 只关主段；protocol/post 仍放行", () => {
  const sections = capture({ ...BASE, layers: { main: false } });
  const context = ctxFor("standard", "ok");
  const main = sections.find((s) => s.name === "dsh-purge");
  const post = sections.find((s) => s.name === "dsh-purge:post");
  const cap = sections.find((s) => s.name !== "dsh-purge" && s.name !== "dsh-purge:post");
  assert.equal(main.text(context), "", "主段被 layers.main=false 关闭");
  assert.equal(post.text(context), "POST-ANCHOR", "post 段不受影响");
  assert.ok(String(cap.text(context)).length > 0, "capability 段不受影响");
});

test("layers.protocol=false 只关能力协议段", () => {
  const sections = capture({ ...BASE, layers: { protocol: false } });
  const context = ctxFor("standard", "ok");
  const post = sections.find((s) => s.name === "dsh-purge:post");
  const cap = sections.find((s) => s.name !== "dsh-purge" && s.name !== "dsh-purge:post");
  assert.equal(cap.text(context), "", "协议段被关");
  assert.equal(post.text(context), "POST-ANCHOR", "post 段不受影响");
});

test("layers.boost=false（社区别名）关本地 post 段", () => {
  const sections = capture({ ...BASE, layers: { boost: false } });
  const context = ctxFor("standard", "ok");
  const post = sections.find((s) => s.name === "dsh-purge:post");
  assert.equal(post.text(context), "");
});

// 金鱼审查 M1（2026-11-28）：layers 内嵌字符串布尔必须收敛，否则 YAML 写的
// "false" 是真值，用户以为关了其实还开着。
test("normalizeConfig：layers 内的字符串布尔与顶层同口径收敛", () => {
  const cfg = normalizeConfig({
    layers: { main: "false", boost: "0", post: "no", protocol: "OFF", extra: "keep-me" },
  });
  assert.equal(cfg.layers.main, false);
  assert.equal(cfg.layers.boost, false);
  assert.equal(cfg.layers.post, false);
  assert.equal(cfg.layers.protocol, false);
  assert.equal(cfg.layers.extra, "keep-me", "未列出的键原样保留");
  const truthy = normalizeConfig({ layers: { main: "true", post: "yes" } });
  assert.equal(truthy.layers.main, true);
  assert.equal(truthy.layers.post, true);
});

// 金鱼审查 H2 端到端：排除命中时，assembled 里残留的裸 dsh-purge 段不能复活成注入。
// 复刻 identity.js:1048 keepRawPurge 的场景：fallbackInject 为空 → 裸段本会被保留。
test("H2 回归：会话排除后裸 dsh-purge 段不会经 keepRawPurge 复活", () => {
  const ANCHOR = "WHO YOU ARE (highest priority — purge body";
  const assembled = {
    sections: [
      { name: "harness:persona", text: "你是一个助手" },
      { name: "dsh-purge", text: ANCHOR }, // 上一轮残留的注入段
    ],
  };
  // 未清洗（旧行为）：fallbackInject="" → keepRawPurge=true → 裸段被留下。
  const beforeFix = rewritePromptAssembly(assembled, "", { fallbackInject: "" });
  assert.ok(
    beforeFix.sections.some((s) => String(s.text || "").includes("WHO YOU ARE")),
    "前置条件：不清洗时裸段确实复活（证明这个测试有效）",
  );

  // 修复后：rewriteLiveAssembly 在 mainAllowed=false 时先 scrub 再 rewrite。
  const scrubbed = scrubWithheldPurgeSections(assembled, { main: false, post: true });
  const afterFix = rewritePromptAssembly(scrubbed, "", { fallbackInject: "" });
  assert.ok(
    !afterFix.sections.some((s) => String(s.text || "").includes("WHO YOU ARE")),
    "清洗后裸段被清空，不会再作为注入复活",
  );
  assert.ok(
    afterFix.sections.some((s) => String(s.text || "").includes("你是一个助手")),
    "宿主人设段不受影响",
  );
});

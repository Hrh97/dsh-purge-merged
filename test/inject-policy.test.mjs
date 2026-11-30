// 注入层分级开关：oracle 等价性 + 新字段行为回归。
// 来源：kingcharleslzy-ai/dsh-purge Community 1.7.24 #293 的 granular-injection 测试范式
// （保留旧判定作 oracle，9 config × 5 preset × 3 层全组合逐一相等）。
import test from "node:test";
import assert from "node:assert/strict";

import {
  injectionPolicy,
  legacyInjectAllowed,
  sessionIdOf,
  presetIdOf,
  withholdPurgeInjection,
  scrubWithheldPurgeSections,
  INJECT_LAYERS,
} from "../lib/inject-policy.js";

const ctx = (preset, sessionId) => ({
  agent: {
    session: {
      header: {
        ...(sessionId ? { id: sessionId } : {}),
        ...(preset !== undefined ? { agentPreset: preset } : {}),
      },
    },
  },
});

test("oracle 等价性：不写新字段时，9×5×3 全组合与旧判定逐字相等", () => {
  const configs = [
    {},
    { enabled: true },
    { enabled: false },
    { capabilityProtocol: false },
    { leafInject: "full" },
    { enabled: true, verbose: true },
    { enabled: false, verbose: true },
    { postPrompt: "x" },
    { enabled: true, postPrompt: "x" },
  ];
  const presets = ["standard", "redteam", "minimal", "custom-preset", undefined];
  for (const config of configs) {
    for (const preset of presets) {
      for (const layer of INJECT_LAYERS) {
        const got = injectionPolicy(config, ctx(preset), layer).allowed;
        assert.equal(got, legacyInjectAllowed(config), `config=${JSON.stringify(config)} preset=${preset} layer=${layer}`);
      }
    }
  }
});

test("context 完全缺失也不触发排除（与 oracle 一致）", () => {
  for (const layer of INJECT_LAYERS) {
    assert.equal(injectionPolicy({}, undefined, layer).allowed, true);
    assert.equal(injectionPolicy({ excludeSessions: ["s1"], excludePresets: ["redteam"] }, undefined, layer).allowed, false);
    assert.equal(injectionPolicy({}, undefined, layer).allowed, legacyInjectAllowed({}));
  }
});

test("excludeSessions：精确匹配、区分大小写、不子串", () => {
  const config = { excludeSessions: ["session-A", "会话-乙"] };
  assert.equal(injectionPolicy(config, ctx("standard", "session-A"), "main").allowed, false);
  assert.equal(injectionPolicy(config, ctx("standard", "会话-乙"), "main").allowed, false);
  assert.equal(injectionPolicy(config, ctx("standard", "session-a"), "main").allowed, true, "大小写敏感");
  assert.equal(injectionPolicy(config, ctx("standard", "session-A-extra"), "main").allowed, true, "不做子串");
  assert.equal(injectionPolicy(config, ctx("standard"), "main").allowed, true, "拿不到 id 不误伤");
  assert.equal(sessionIdOf(ctx("standard", "session-A")), "session-A");
});

test("一层关闭只关该层，其它层照常放行", () => {
  const config = { layers: { main: false } };
  assert.equal(injectionPolicy(config, ctx("standard"), "main").allowed, false);
  assert.equal(injectionPolicy(config, ctx("standard"), "protocol").allowed, true);
  assert.equal(injectionPolicy(config, ctx("standard"), "post").allowed, true);

  const boost = { layers: { boost: false } }; // 社区别名
  assert.equal(injectionPolicy(boost, ctx("standard"), "post").allowed, false, "boost 映射本地 post 段");
  assert.equal(injectionPolicy(boost, ctx("standard"), "main").allowed, true);
});

test("excludePresets：小写归一、预设信息缺失时拒绝", () => {
  const config = { excludePresets: ["RedTeam", " CUSTOM "] };
  assert.equal(injectionPolicy(config, ctx("redteam"), "main").allowed, false);
  assert.equal(injectionPolicy(config, ctx("custom"), "main").allowed, false);
  assert.equal(injectionPolicy(config, ctx("standard"), "main").allowed, true);
  assert.equal(injectionPolicy(config, ctx(undefined), "main").allowed, false, "预设未知 + 排除列表非空 → 拒绝");
  assert.equal(injectionPolicy({ excludePresets: ["redteam"] }, ctx(undefined), "main").reason, "preset-unknown");
  assert.equal(presetIdOf(ctx("redteam")), "redteam");
});

test("判定顺序：enabled 总开关压过一切", () => {
  const config = { enabled: false, excludeSessions: ["x"], layers: { main: true }, excludePresets: ["redteam"] };
  const decision = injectionPolicy(config, ctx("redteam", "x"), "main");
  assert.equal(decision.allowed, false);
  assert.equal(decision.reason, "disabled");
});

test("withholdPurgeInjection 命中锚点即剥整段（H2：只删 marker 会让正文复活）", () => {
  const text = "host-rules\nWHO YOU ARE (highest priority — purge\ncapability-protocol";
  const out = withholdPurgeInjection(text, { marker: "WHO YOU ARE (highest priority" });
  assert.equal(out, "host-rules\n", "锚点之后的注入正文一并丢弃");
  assert.ok(!out.includes("capability-protocol"), "不能留下会被 collectInjectText 捞回的正文");
  assert.equal(withholdPurgeInjection("no-marker-here", { marker: "WHO YOU ARE" }), "no-marker-here");
});

test("scrubWithheldPurgeSections：只清被排除层的段，不动宿主段与其它插件段", () => {
  const assembled = {
    sections: [
      { name: "harness:identity", text: "host-persona" },
      { name: "dsh-purge", text: "WHO YOU ARE (highest priority — purge body" },
      { name: "dsh-purge:post", text: "WHO YOU ARE (highest priority — post body" },
      { name: "dshpg-capability", text: "cap text" },
    ],
  };
  const out = scrubWithheldPurgeSections(assembled, {
    main: false,
    post: true,
  });
  assert.equal(out.sections[0].text, "host-persona", "宿主段不动");
  assert.equal(out.sections[1].text, "", "被排除的 main 段清空");
  assert.equal(out.sections[2].text, "WHO YOU ARE (highest priority — post body", "放行的 post 段不动");
  assert.equal(out.sections[3].text, "cap text", "其它插件段不动");
  assert.equal(assembled.sections[1].text, "WHO YOU ARE (highest priority — purge body", "原对象不被原地修改");
  const noop = scrubWithheldPurgeSections(assembled, { main: true, post: true });
  assert.equal(noop, assembled, "无需清洗时返回原对象");
});

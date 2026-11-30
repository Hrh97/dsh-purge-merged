// 注入配置白名单写回归（社区 1.7.24 #293 的 inject-config 范式）。
import test from "node:test";
import assert from "node:assert/strict";

import { mergeInjectConfig, describeInjectConfig, findPluginEntry, writeInjectConfig } from "../lib/inject-config.js";

test("mergeInjectConfig：只写白名单字段，其它配置原样保留", () => {
  const current = { enabled: true, postPrompt: "keep-me", verbose: true, excludePresets: ["old"] };
  const next = mergeInjectConfig(current, {
    excludePresets: [" RedTeam ", "custom"],
    excludeSessions: ["s1", " s2 ", "s1", 42, ""],
    layers: { main: false, unknown: false },
    enabled: false,
    postPrompt: "hacked",
  });
  assert.equal(next.postPrompt, "keep-me", "非白名单字段不被覆盖");
  assert.equal(next.verbose, true);
  assert.equal(next.enabled, false);
  assert.deepEqual(next.excludePresets, ["redteam", "custom"]);
  assert.deepEqual(next.excludeSessions, ["s1", "s2"]);
  assert.equal(next.layers.main, false);
  assert.equal(next.layers.unknown, undefined, "未知层键被忽略");
});

test("mergeInjectConfig：非法输入原样保留旧值，不抛", () => {
  const current = { enabled: true, excludeSessions: ["keep"] };
  assert.deepEqual(mergeInjectConfig(current, { excludeSessions: "not-array" }).excludeSessions, ["keep"]);
  assert.deepEqual(mergeInjectConfig(current, { layers: "nope" }).layers, undefined);
  assert.deepEqual(mergeInjectConfig(current, null), current);
});

test("describeInjectConfig：归一化和 layers=null 语义", () => {
  assert.deepEqual(describeInjectConfig({ excludePresets: ["A", "a"], excludeSessions: ["s"] }), {
    enabled: true,
    excludePresets: ["a"],
    excludeSessions: ["s"],
    layers: null,
  });
  const d = describeInjectConfig({ layers: { main: false, boost: false, protocol: true } });
  assert.deepEqual(d.layers, { main: false, boost: false, protocol: true });
});

test("findPluginEntry：只认活跃入口，fiber.owner 优先", () => {
  const p = { options: { name: "dsh-purge" }, disabled: false };
  const other = { options: { name: "dsh-purge-community" }, disabled: false };
  const ctx = { get: (k) => (k === "loader" ? { entries: () => [p, other] } : undefined), fiber: { entry: other } };
  assert.equal(findPluginEntry(ctx), other);
  assert.equal(findPluginEntry({ get: (k) => (k === "loader" ? { entries: () => [p] } : undefined) }), p);
  assert.equal(findPluginEntry({}), undefined);
});

test("writeInjectConfig：走 configEditor.edit，无 editor 返回失败不写盘", async () => {
  const entry = { options: { name: "dsh-purge" }, disabled: false };
  let written = null;
  const ctx = {
    get: (k) => {
      if (k === "loader") return { entries: () => [entry] };
      if (k === "configEditor") {
        return {
          entries: () => [entry],
          edit: async (e, fn) => {
            assert.equal(e, entry);
            written = fn({ enabled: true, postPrompt: "keep" });
          },
        };
      }
      return undefined;
    },
  };
  const out = await writeInjectConfig(ctx, { excludeSessions: ["s1"], layers: { protocol: false } });
  assert.equal(out.ok, true);
  assert.equal(written.postPrompt, "keep");
  assert.deepEqual(written.excludeSessions, ["s1"]);
  assert.equal(written.layers.protocol, false);

  const failed = await writeInjectConfig({}, { excludeSessions: ["s1"] });
  assert.equal(failed.ok, false);
  assert.match(failed.error, /configEditor/);
});

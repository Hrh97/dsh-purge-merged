// provider 差异档案 + 只读拒绝计数回归。
import test from "node:test";
import assert from "node:assert/strict";

import { matchProviderProfile, classifyFinishChunk, createRefusalCounter } from "../lib/provider-profile.js";

const PROFILES = [
  { match: { provider: "qoder/*" }, onRefusal: ["换道", "查额度"] },
  { match: { provider: "*-free", model: "*-flash" }, onRefusal: ["降速"] },
  { match: { provider: "openai", model: "gpt-?" }, onRefusal: ["换模型"] },
];

test("glob：provider 通配命中首个档案", () => {
  assert.equal(matchProviderProfile(PROFILES, "qoder/cn", "any")?.onRefusal[0], "换道");
  assert.equal(matchProviderProfile(PROFILES, "QODER/intl", "any")?._index, 0, "大小写不敏感");
  assert.equal(matchProviderProfile(PROFILES, "deepseek-free", "hy4-flash")?._index, 1);
  assert.equal(matchProviderProfile(PROFILES, "openai", "gpt-4")?._index, 2, "? 单字符");
  assert.equal(matchProviderProfile(PROFILES, "openai", "gpt-4o"), null, "? 只匹配一个字符");
  assert.equal(matchProviderProfile(PROFILES, "unknown", "x"), null);
});

test("对象 map 形态也能匹配", () => {
  const map = { "qoder/*": { onRefusal: ["A"] }, "*-free": { onRefusal: ["B"] } };
  assert.equal(matchProviderProfile(map, "qoder/cn", "x")?.onRefusal[0], "A");
  assert.equal(matchProviderProfile(map, "x-free", "x")?.onRefusal[0], "B");
});

test("classifyFinishChunk：只读分类，不读正文", () => {
  assert.equal(classifyFinishChunk({ finish_reason: "content_filter" }), "content_filter");
  assert.equal(classifyFinishChunk({ finishReason: "refusal" }), "refusal");
  assert.equal(classifyFinishChunk({ stop_reason: "SAFETY" }), "refusal");
  assert.equal(classifyFinishChunk({ content_filter: true }), "content_filter");
  assert.equal(classifyFinishChunk({ finish_reason: "stop", text: "敏感正文" }), "other");
  assert.equal(classifyFinishChunk(null), "other");
});

test("createRefusalCounter：只累计类别，快照不含正文", () => {
  const counter = createRefusalCounter();
  counter.record({ finish_reason: "content_filter", text: "do-not-store" });
  counter.record({ finishReason: "refusal" });
  counter.record({ finish_reason: "stop" });
  assert.deepEqual(counter.snapshot(), { content_filter: 1, refusal: 1, other: 1 });
  assert.ok(!JSON.stringify(counter.snapshot()).includes("do-not-store"));
});

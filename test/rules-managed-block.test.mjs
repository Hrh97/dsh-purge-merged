// 规则托管块（吸收上游 1.8.13 后的 8ea44f4）：activate 只改 Purge 规则段，
// 其它全局指令逐字节保留；reset 只移除该段；被外部改过的块拒绝覆盖。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as rules from "../lib/rules.js";

function tmpHome(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-rules-block-"));
  t.after(() => {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
  });
  return dir;
}

const START = "<!-- dsh-purge:rule:start -->";
const END = "<!-- dsh-purge:rule:end -->";

test("activate 只追加 Purge 规则段，原有全局指令逐字节保留", async (t) => {
  const home = tmpHome(t);
  const existing = "# 我的全局指令\n\n- 永远用中文\n- 不要自动提交\n";
  fs.writeFileSync(path.join(home, "AGENTS.md"), existing, "utf8");
  await rules.saveRule(home, "alpha", "规则甲正文", { name: "甲", target: "AGENTS.md" });
  const meta = await rules.activateRule(home, "alpha");
  assert.equal(meta.target, "AGENTS.md");
  const text = fs.readFileSync(path.join(home, "AGENTS.md"), "utf8");
  assert.ok(text.startsWith(existing), "原有内容必须原样在前");
  assert.ok(text.includes(START) && text.includes(END), "必须写入托管标记");
  const state = JSON.parse(fs.readFileSync(rules.stateFile(home), "utf8"));
  assert.equal(state.active, "alpha");
  assert.equal(state.target, "AGENTS.md");
  assert.equal(typeof state.blockHash, "string");
});

test("切换规则只替换 Purge 段，段外内容不变", async (t) => {
  const home = tmpHome(t);
  fs.writeFileSync(path.join(home, "CLAUDE.md"), "头部\n", "utf8");
  await rules.saveRule(home, "a", "甲正文", { name: "A", target: "CLAUDE.md" });
  await rules.saveRule(home, "b", "乙正文", { name: "B", target: "CLAUDE.md" });
  await rules.activateRule(home, "a");
  const first = fs.readFileSync(path.join(home, "CLAUDE.md"), "utf8");
  assert.ok(first.includes("甲正文"));
  await rules.activateRule(home, "b");
  const second = fs.readFileSync(path.join(home, "CLAUDE.md"), "utf8");
  assert.ok(second.startsWith("头部\n"), "段外头部必须保留");
  assert.ok(second.includes("乙正文"));
  assert.ok(!second.includes("甲正文"), "旧规则正文必须被替换掉");
});

test("reset 只移除 Purge 段，保留其它全局指令与规则库", async (t) => {
  const home = tmpHome(t);
  const existing = "保留这段\n";
  fs.writeFileSync(path.join(home, "AGENTS.md"), existing, "utf8");
  await rules.saveRule(home, "a", "甲正文", { name: "A", target: "AGENTS.md" });
  await rules.activateRule(home, "a");
  const r = await rules.resetToOriginal(home);
  assert.equal(r.removed.length + r.restored.length, 1);
  const text = fs.readFileSync(path.join(home, "AGENTS.md"), "utf8");
  assert.ok(!text.includes(START) && !text.includes("甲正文"), "Purge 段必须被移除");
  assert.ok(text.includes("保留这段"), "其它全局指令必须保留");
  assert.equal(fs.existsSync(rules.rulePath(home, "a")), true, "规则库文件必须保留");
  assert.equal(await rules.readActive(home), null);
});

test("目标文件被外部改过（块 hash 不符）时拒绝覆盖", async (t) => {
  const home = tmpHome(t);
  fs.writeFileSync(path.join(home, "AGENTS.md"), "原样\n", "utf8");
  await rules.saveRule(home, "a", "甲正文", { name: "A", target: "AGENTS.md" });
  await rules.activateRule(home, "a");
  const fp = path.join(home, "AGENTS.md");
  const tampered = fs.readFileSync(fp, "utf8").replace("甲正文", "被改过的正文");
  fs.writeFileSync(fp, tampered, "utf8");
  await rules.saveRule(home, "b", "乙正文", { name: "B", target: "AGENTS.md" });
  await assert.rejects(() => rules.activateRule(home, "b"), /规则内容已变化|已停止写入/);
  assert.equal(fs.readFileSync(fp, "utf8"), tampered, "冲突时必须原样保留文件");
});

test("rulesStatus 用托管块判定 synced，不要求整文件等于规则", async (t) => {
  const home = tmpHome(t);
  fs.writeFileSync(path.join(home, "AGENTS.md"), "头部\n", "utf8");
  await rules.saveRule(home, "a", "甲正文", { name: "A", target: "AGENTS.md" });
  await rules.activateRule(home, "a");
  const st = await rules.rulesStatus(home);
  assert.equal(st.active, "a");
  assert.equal(st.agents_synced, true);
  assert.equal(st.agents_exists, true);
});

test("validRuleId 拒绝 state（否则会踩掉 state.json 的同名 md）", () => {
  assert.equal(rules.validRuleId("state"), false);
  assert.equal(rules.validRuleId("STATE"), false);
  assert.equal(rules.validRuleId("state-1"), true);
});

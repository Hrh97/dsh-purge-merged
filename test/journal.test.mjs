// 2026-11-30 吸收 wszaxl/dsh-purge-oss：drift-history / restart-journal 两个诊断台账。
// 关键约定：写失败一律吞掉（诊断设施不能把 apply/restart 主流程搞挂）；
// 良性状态集 applied/already/na/skipped/missing_file/off 之间变化 benign=true，不当成告警。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  recordDrift, recordRestart, readJournal, journalPath, DRIFT_FILE, RESTART_FILE, BENIGN_STATES,
  snapshotAndRecordDrift, confirmBootIfPending, SNAPSHOT_FILE, MIN_BOOT_WAIT_MS, BOOT_TIMEOUT_MS,
} from "../lib/journal.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-journal-"));

test("journalPath 落在 <home>/dsh-purge/ 下，两个文件互不覆盖", () => {
  assert.equal(journalPath(tmp, DRIFT_FILE), path.join(tmp, "dsh-purge", DRIFT_FILE));
  assert.notEqual(journalPath(tmp, DRIFT_FILE), journalPath(tmp, RESTART_FILE));
});

test("recordDrift：from===to 不写；变化写入带 benign 标记", () => {
  recordDrift(tmp, { id: 7, name: "X", from: "applied", to: "applied" });
  assert.deepEqual(readJournal(tmp, DRIFT_FILE), []);
  recordDrift(tmp, [
    { id: 7, name: "X", from: "applied", to: "drifted", file: "main.js" },
    { id: 8, name: "Y", from: "drifted", to: "applied" },
  ], { surface: "desktop" });
  const rows = readJournal(tmp, DRIFT_FILE);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].to, "applied", "最新一条在最前");
  assert.equal(rows[0].benign, true);
  assert.equal(rows[1].to, "drifted");
  assert.equal(rows[1].benign, false);
  assert.equal(rows[1].surface, "desktop");
  assert.ok(rows[0].ts);
});

test("良性状态集覆盖 oss 口径的六个值", () => {
  for (const s of ["applied", "already", "na", "skipped", "missing_file", "off"]) {
    assert.equal(BENIGN_STATES.has(s), true, s);
  }
  assert.equal(BENIGN_STATES.has("drifted"), false);
  assert.equal(BENIGN_STATES.has("failed"), false);
});

test("recordRestart：四种阶段都落盘，limit 从尾倒着取", () => {
  for (const phase of ["pending", "booted", "timeout", "canceled"]) {
    recordRestart(tmp, phase, { surface: "desktop", pid: 12345, waitedMs: 8000 });
  }
  const rows = readJournal(tmp, RESTART_FILE, 2);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => r.phase), ["canceled", "timeout"]);
  assert.equal(rows[0].pid, 12345);
  assert.equal(readJournal(tmp, RESTART_FILE, 99).length, 4);
});

test("写失败吞掉：home 指向不可写路径不抛", () => {
  const bad = path.join(tmp, "no-such-dir");
  fs.mkdirSync(bad, { recursive: true });
  fs.writeFileSync(path.join(bad, "dsh-purge"), "i am a file, not a dir");
  assert.doesNotThrow(() => recordDrift(bad, { id: 1, from: "a", to: "b" }));
  assert.doesNotThrow(() => recordRestart(bad, "pending"));
  assert.deepEqual(readJournal(bad, DRIFT_FILE), []);
});

test("M1 接线：snapshotAndRecordDrift 首跑只建基线，之后只记变化", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-snapshot-"));
  assert.deepEqual(snapshotAndRecordDrift(home, { 1: "applied", 2: "applied", 3: "na" }, { surface: "desktop" }), []);
  assert.deepEqual(readJournal(home, DRIFT_FILE), []);
  assert.ok(fs.existsSync(journalPath(home, SNAPSHOT_FILE)), "快照已落盘");
  const changes = snapshotAndRecordDrift(home, { 1: "applied", 2: "drifted", 4: "applied" }, { surface: "web" });
  assert.equal(changes.length, 3);
  const rows = readJournal(home, DRIFT_FILE);
  assert.equal(rows.length, 3);
  assert.ok(rows.some((r) => r.patch === 2 && r.from === "applied" && r.to === "drifted" && r.benign === false));
  assert.ok(rows.some((r) => r.patch === 3 && r.to === "removed"));
  assert.ok(rows.some((r) => r.patch === 4 && r.from === undefined));
});

test("M1 接线：confirmBootIfPending 在窗口内不动，超 5 分钟记 timeout，否则 booted", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-boot-"));
  recordRestart(home, "pending", { surface: "desktop" });
  const at = Date.parse(readJournal(home, RESTART_FILE)[0].ts);
  assert.equal(confirmBootIfPending(home, at + MIN_BOOT_WAIT_MS - 1), null);
  assert.equal(readJournal(home, RESTART_FILE)[0].phase, "pending");
  assert.equal(confirmBootIfPending(home, at + MIN_BOOT_WAIT_MS + 1000), "booted");
  assert.equal(readJournal(home, RESTART_FILE)[0].phase, "booted");
  assert.equal(confirmBootIfPending(home, at + MIN_BOOT_WAIT_MS + 2000), null, "booted 后不重复写");
  assert.equal(readJournal(home, RESTART_FILE).length, 2);
  const home2 = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-timeout-"));
  recordRestart(home2, "pending", { surface: "desktop" });
  const at2 = Date.parse(readJournal(home2, RESTART_FILE)[0].ts);
  assert.equal(confirmBootIfPending(home2, at2 + BOOT_TIMEOUT_MS), "timeout");
  assert.equal(readJournal(home2, RESTART_FILE)[0].phase, "timeout");
});

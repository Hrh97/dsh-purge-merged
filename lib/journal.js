/**
 * 补丁状态历史与重启日志（吸收 wszaxl/dsh-purge-oss 的 drift-monitor / restart-journal）。
 *
 * 本地已有 audit.jsonl 记破坏性操作流水、maintenance-lock 记互斥锁 PID，但补丁每次
 * --apply 的状态变化历史上没有留痕——出问题只能看当前 --status，倒不出「哪一次从
 * applied 变 drifted」。这里补两个 append-only JSONL，与 audit.jsonl 同目录同轮转口径：
 *   drift-history.jsonl   { ts, patch, name, from, to, surface, file }
 *   restart-journal.jsonl { ts, phase: pending|booted|timeout|canceled, surface, ... }
 * 写失败一律吞掉——诊断设施不能把主流程搞挂。
 */
import fs from "node:fs";
import path from "node:path";
import * as core from "./core.js";

export const DRIFT_FILE = "drift-history.jsonl";
export const RESTART_FILE = "restart-journal.jsonl";
export const LOG_MAX_BYTES = 1 << 20;

export function journalPath(dshHome, name) {
  const home = dshHome || core.findDshHome();
  return path.join(home, "dsh-purge", name);
}

function rotate(fp) {
  try {
    if (!fs.existsSync(fp)) return;
    if (fs.statSync(fp).size <= LOG_MAX_BYTES) return;
    fs.copyFileSync(fp, fp + ".1");
    fs.writeFileSync(fp, "", "utf8");
  } catch { /* 轮转失败不影响追加 */ }
}

function append(fp, record) {
  try {
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    rotate(fp);
    fs.appendFileSync(fp, JSON.stringify({ ts: new Date().toISOString(), ...record }) + "\n", "utf8");
  } catch { /* 诊断设施失败不阻断主流程 */ }
}

/** 良性状态集：这些状态之间变化不需要报警（drift monitor 的口径）。 */
export const BENIGN_STATES = new Set(["applied", "already", "na", "skipped", "missing_file", "off"]);

/**
 * 记录一次补丁状态变化。只在 from !== to 时写。
 * from/to 取插件 --status 的状态字符串；调用方传什么就记什么，本模块不判语义。
 */
export function recordDrift(dshHome, entries, meta = {}) {
  const fp = journalPath(dshHome, DRIFT_FILE);
  for (const e of Array.isArray(entries) ? entries : [entries]) {
    if (!e || e.from === e.to) continue;
    append(fp, {
      patch: e.id ?? e.patch,
      name: e.name,
      from: e.from,
      to: e.to,
      surface: e.surface ?? meta.surface,
      file: e.file,
      benign: BENIGN_STATES.has(e.to),
    });
  }
}

export const SNAPSHOT_FILE = "patch-status-snapshot.json";
export const BOOT_TIMEOUT_MS = 5 * 60 * 1000; // pending 超过 5 分钟没 booted 记 timeout
// pending 写入后到真正重启有窗口；这期间面板刷新 status 不能算「已启动」，
// 至少等这段时间才记 booted，避免刚点完重启就误报成功。
export const MIN_BOOT_WAIT_MS = 15 * 1000;

/** 记一次重启阶段。phase: pending | booted | timeout | canceled。 */
export function recordRestart(dshHome, phase, meta = {}) {
  append(journalPath(dshHome, RESTART_FILE), {
    phase,
    surface: meta.surface,
    pid: meta.pid,
    waitedMs: meta.waitedMs,
    error: meta.error ? String(meta.error) : undefined,
    detail: meta.detail,
  });
}

/**
 * 金鱼 M1 接线：把当前 patch_status 与上次快照比对，只记录真正变化的状态。
 * 快照写入 <home>/dsh-purge/patch-status-snapshot.json；首次调用只建基线，不记 drift。
 * 由 --status / --apply 每次 gatherState 后调用（诊断设施，写失败一律吞）。
 */
export function snapshotAndRecordDrift(dshHome, patchStatus, meta = {}) {
  if (!patchStatus || typeof patchStatus !== "object") return [];
  const fp = journalPath(dshHome, SNAPSHOT_FILE);
  let prior = {};
  try {
    if (fs.existsSync(fp)) prior = JSON.parse(fs.readFileSync(fp, "utf8")) || {};
  } catch { prior = {}; }
  const entries = [];
  const firstRun = !fs.existsSync(fp);
  if (!firstRun) {
    for (const [id, to] of Object.entries(patchStatus)) {
      const from = prior[id];
      if (from === to) continue; // from===undefined 表示新出现的补丁，照样记一条基线变化
      entries.push({ id: Number(id) || id, from, to, surface: meta.surface });
    }
    // 之前有、现在从状态表里消失的条目（升级删补丁 / 换宿主面）也记一条。
    // to 用 "removed" 哨兵，避免 from/to 都是 "na" 时被 recordDrift 当成无变化吞掉。
    for (const id of Object.keys(prior)) {
      if (!(id in patchStatus)) entries.push({ id: Number(id) || id, from: prior[id], to: "removed", surface: meta.surface });
    }
  }
  if (entries.length) recordDrift(dshHome, entries, meta);
  try {
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    fs.writeFileSync(fp, JSON.stringify(patchStatus, null, 2) + "\n", "utf8");
  } catch { /* 快照写失败不影响主流程 */ }
  return entries;
}

/**
 * 重启后的启动确认：扫描 journal，若最近一条 restart 是 pending 且之后没有 booted，
 * 补一条 booted；若 pending 已超过 BOOT_TIMEOUT_MS 仍无 booted，补 timeout。
 * 由 --status 在快照后调用（重启后用户/面板必然查 status，天然是确认点）。
 */
export function confirmBootIfPending(dshHome, now = Date.now()) {
  const rows = readJournal(dshHome, RESTART_FILE, 200);
  const lastPending = rows.find((r) => r.phase === "pending");
  if (!lastPending) return null;
  const pendingAt = Date.parse(lastPending.ts);
  if (!Number.isFinite(pendingAt)) return null;
  // 在 pending 之后（含自身）有没有 booted/canceled/timeout 的后续记录
  const after = rows.filter((r) => {
    const t = Date.parse(r.ts);
    return Number.isFinite(t) && t >= pendingAt && ["booted", "timeout", "canceled"].includes(r.phase);
  });
  if (after.length) return null;
  const waitedMs = now - pendingAt;
  if (waitedMs < 0) return null; // 时钟回拨
  if (waitedMs >= BOOT_TIMEOUT_MS) {
    recordRestart(dshHome, "timeout", { surface: lastPending.surface, waitedMs });
    return "timeout";
  }
  if (waitedMs < MIN_BOOT_WAIT_MS) return null; // 还在重启窗口内，先不确认
  recordRestart(dshHome, "booted", { surface: lastPending.surface, waitedMs, detail: "confirmed by --status" });
  return "booted";
}

/** 读最近 N 条（从文件尾倒着取），供状态面板用。 */
export function readJournal(dshHome, name, limit = 50) {
  const fp = journalPath(dshHome, name);
  try {
    const text = fs.readFileSync(fp, "utf8");
    const lines = text.split(/\r?\n/).filter(Boolean);
    return lines.slice(-limit).reverse().map((line) => {
      try { return JSON.parse(line); } catch { return null; }
    }).filter(Boolean);
  } catch {
    return [];
  }
}

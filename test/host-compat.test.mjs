// hostCompat 分档回归：曾经只认「与 dshTarget 逐字相同」，于是声明 rc.2、在跑 rc.3/rc.5
// 的宿主永远被标成「未适配」——而实际上官方原文没变、94 条补丁全 applied。
// 现在分 exact / prerelease / patch / minor / major 五档，只有跨 minor 及以上才算不适配。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { hostCompat, parseHostVersion } from "../lib/core.js";

const pkg = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));

function fakeHost(version) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dshpurge-hostcompat-"));
  const pkgDir = path.join(root, "node_modules", "@deepseek-ai", "dsh");
  fs.mkdirSync(pkgDir, { recursive: true });
  fs.writeFileSync(
    path.join(pkgDir, "package.json"),
    JSON.stringify({ name: "@deepseek-ai/dsh", version }),
    "utf8",
  );
  return { aiBase: path.join(root, "node_modules", "@deepseek-ai"), root };
}

test("parseHostVersion 拆出 major/minor/patch/prerelease", () => {
  assert.deepEqual(parseHostVersion("0.2.1-rc.3"), {
    major: 0, minor: 2, patch: 1, pre: ["rc", "3"],
  });
  assert.deepEqual(parseHostVersion("v1.0.0"), { major: 1, minor: 0, patch: 0, pre: [] });
  assert.equal(parseHostVersion("garbage"), null);
});

test("rc 号不同只算 prerelease，不算不适配", () => {
  const { aiBase, root } = fakeHost("0.2.1-rc.3");
  try {
    const r = hostCompat(aiBase, "0.2.1-rc.2");
    assert.equal(r.known, true);
    assert.equal(r.ok, true, "rc.3 与声明的 rc.2 只是预发布号不同");
    assert.equal(r.level, "prerelease");
    assert.equal(r.host, "0.2.1-rc.3");
    assert.equal(r.target, "0.2.1-rc.2");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("完全一致算 exact", () => {
  const { aiBase, root } = fakeHost("0.2.1-rc.2");
  try {
    const r = hostCompat(aiBase, "0.2.1-rc.2");
    assert.equal(r.level, "exact");
    assert.equal(r.ok, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("跨 patch / minor / major 都算不适配（原文可能已改）", () => {
  for (const [host, target, level] of [
    ["0.2.2", "0.2.1", "patch"],
    ["0.3.0", "0.2.1-rc.2", "minor"],
    ["1.0.0", "0.2.1-rc.2", "major"],
  ]) {
    const { aiBase, root } = fakeHost(host);
    try {
      const r = hostCompat(aiBase, target);
      assert.equal(r.level, level, `${host} vs ${target}`);
      // 只有 exact / prerelease 算 ok：patch 号变了也可能改了原文，
      // 真改了会由 drifted 状态单独报出来，不必在这里抢答。
      assert.equal(r.ok, false, `${host} vs ${target} ok`);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
});

test("宿主版本读不到时 known=false、ok=null", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dshpurge-hostcompat-none-"));
  try {
    const r = hostCompat(path.join(root, "node_modules", "@deepseek-ai"), "0.2.1-rc.2");
    assert.equal(r.known, false);
    assert.equal(r.ok, null);
    assert.equal(r.level, "unknown");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// M3：engines.dsh 的语义范围与 dshCompat 声明层口径一致。
// 注释说 dshReleases 是「实测清单」而非范围声明，测试把这条约定钉住：
// dsh / engines.dsh 两处范围必须逐字相同；dshReleases 的键必须是合法 SemVer 且全在范围内。
test("M3: engines.dsh 与 dshCompat.dsh 一致，dshReleases 全部落在范围内", () => {
  const range = pkg.engines.dsh;
  assert.equal(pkg.dshCompat.dsh, range, "两处范围声明必须逐字一致");
  assert.ok(pkg.dshCompat.dshReleasesNote?.includes("实测"), "dshReleases 明确标注为实测清单");

  // 不引第三方 semver：range 固定为 >=LOWER <UPPER-0，直接做 prerelease-aware 比较。
  const m = range.match(/^>=(\d+)\.(\d+)\.(\d+)(?:-([\w.]+))? <(\d+)\.(\d+)\.(\d+)(?:-([\w.]+))?$/);
  assert.ok(m, `engines.dsh 形如 >=X <Y，实际 ${range}`);
  const lower = { core: [+m[1], +m[2], +m[3]], pre: m[4] || null };
  const upper = { core: [+m[5], +m[6], +m[7]], pre: m[8] || null };
  const cmpCore = (a, b) => a.reduce((acc, n, i) => acc || Math.sign(n - b[i]), 0);
  const cmpPre = (a, b) => {
    if (a === b) return 0;
    if (a === null) return 1;  // 正式版 > 其 prerelease
    if (b === null) return -1;
    const x = a.split("."); const y = b.split(".");
    for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
      const l = x[i] ?? ""; const r = y[i] ?? "";
      const ln = /^\d+$/.test(l); const rn = /^\d+$/.test(r);
      const c = ln && rn ? Math.sign(Number(l) - Number(r)) : ln ? -1 : rn ? 1 : (l < r ? -1 : l > r ? 1 : 0);
      if (c) return c;
    }
    return 0;
  };
  const inRange = (v) => {
    const mm = String(v).match(/^(\d+)\.(\d+)\.(\d+)(?:-([\w.]+))?$/);
    if (!mm) return false;
    const cur = { core: [+mm[1], +mm[2], +mm[3]], pre: mm[4] || null };
    return cmpCore(cur.core, lower.core) > 0
      || (cmpCore(cur.core, lower.core) === 0 && cmpPre(cur.pre, lower.pre) >= 0)
      ? (cmpCore(cur.core, upper.core) < 0 || (cmpCore(cur.core, upper.core) === 0 && cmpPre(cur.pre, upper.pre) < 0))
      : false;
  };
  // 边界：下界含、上界不含，正式版与 prerelease 顺序正确
  assert.equal(inRange("0.2.1-rc.2"), true, "下界含");
  assert.equal(inRange("0.2.1-rc.1"), false, "低于下界");
  assert.equal(inRange("0.2.2-rc.5"), true);
  assert.equal(inRange("0.2.2"), true, "正式版 > 同版本 rc");
  assert.equal(inRange("0.3.0-0"), false, "上界不含");
  assert.equal(inRange("0.3.0"), false);
  for (const v of Object.keys(pkg.dshCompat.dshReleases)) {
    assert.equal(inRange(v), true, `dshReleases 的 ${v} 必须落在 engines 范围内`);
  }
});

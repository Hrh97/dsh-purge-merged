// #112 BROWSER_COOKIE_NAME_IGNORE_PORT / #113 HOST_MAX_HTTP_HEADER_SIZE
// 吸收自 youki258/dsh-ungate #91/#92（2026-11-29 巡检）。
// 两条都治同一个病：桌面端随机端口 → 官方按 host:port 派生 cookie 名 → 每次启动多一条
// dsh-auth-<hash>（Max-Age 30 天）→ Cookie 头撞 Node 16KB 上限 → 431 → welcome 握手失败。
//   #103（已有）：认证前清空 jar 里的 dsh-auth-* —— 治标，每次启动都要清一遍。
//   #112（新）：cookie 名丢掉端口，同一主机永远只有一条 —— 治本。
//   #113（新）：host 子进程 --max-http-header-size=262144 —— 兜住历史 cookie 的 30 天过期窗口。
// 测试把补丁 replacement 的产物真正跑起来验证语义（cookie 名不含端口 / node 参数有效），
// 而不是只断言字符串相等。
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { ALL_PATCHES } from "../lib/core.js";

const p112 = ALL_PATCHES.find((p) => p.id === 112);
const p113 = ALL_PATCHES.find((p) => p.id === 113);

/** 从 replacement 里抽出 cookieName 函数体（replace 串去掉前缀 `encodeBase64Url(` 前的部分不必要：直接求值）。 */
function cookieNameDigestFrom(rep, authority) {
  // replace 串形如：encodeBase64Url(createHash("sha256").update(<expr>).digest()) /* marker */
  // 抽出 <expr> 单独求值，避免依赖宿主的 encodeBase64Url / COOKIE_PREFIX。
  const m = rep.replace.match(/\.update\((.+?)\)\.digest\(\)/);
  assert.ok(m, "#112 replace 里能抽出 update() 的实参表达式");
  const expr = m[1];
  const arg = new Function("authority", `return ${expr};`)(authority);
  return createHash("sha256").update(arg).digest("hex");
}

test("#112/#113 定义形态：optional + marker + 代码层 + 互不覆盖同一文件键", () => {
  for (const p of [p112, p113]) {
    assert.ok(p, `${p?.id} 存在`);
    assert.equal(p.optional, true);
    assert.equal(p.skipIfMarked, true);
    assert.equal(p.layer, "代码");
    assert.equal(p.replacements.length, 1);
    assert.equal(typeof p.replacements[0].pattern, "string", "锚点是字面量，不是正则");
    assert.ok(Array.isArray(p.markers) && p.markers.length === 1);
    assert.ok(p.replacements[0].replace.includes(p.markers[0]), "marker 必须出现在 replace 产物里");
  }
  assert.deepEqual([...p112.file], ["client-connection"], "#112 打 dsh-client-connection 包本体");
  assert.deepEqual([...p113.file], ["desktop-shell"]);
  // #112 不声明 surfaces：它打的是宿主包本体，web 面（固定端口）同样不该按端口分裂 cookie。
  assert.equal(p112.surfaces, undefined);
  assert.deepEqual([...p113.surfaces], ["desktop"]);
});

test("#112 与 #103 互补：锚点文件不同、marker 不同，skipIfMarked 互不干扰", () => {
  const p103 = ALL_PATCHES.find((p) => p.id === 103);
  assert.ok(p103);
  assert.notDeepEqual([...p112.file], [...p103.file], "#112 在 client-connection 包，#103 在桌面壳");
  for (const m of p112.markers) assert.ok(!p103.markers.includes(m), `marker ${m} 不能与 #103 共用`);
  for (const m of p113.markers) {
    assert.ok(!p103.markers.includes(m));
    assert.ok(!ALL_PATCHES.find((p) => p.id === 108).markers.includes(m), "#113 与 #108 同打 desktop-shell，marker 必须独立");
  }
});

test("#112 语义：同一主机不同端口 → cookie 名同源；不同主机 → 不同", () => {
  const rep = p112.replacements[0];
  const a = cookieNameDigestFrom(rep, "127.0.0.1:53999");
  const b = cookieNameDigestFrom(rep, "127.0.0.1:61234");
  const c = cookieNameDigestFrom(rep, "localhost:53999");
  assert.equal(a, b, "端口不同、主机相同 → 摘要必须相同（这就是修复点）");
  assert.notEqual(a, c, "主机不同 → 摘要必须不同（不能把所有主机合并成一条）");
  // 对照：官方原实现（直接哈希 authority）端口不同就会分裂。
  const official = (s) => createHash("sha256").update(s).digest("hex");
  assert.notEqual(official("127.0.0.1:53999"), official("127.0.0.1:61234"), "官方原实现确实按端口分裂");
});

test("#112 语义：无端口的 authority 原样哈希；末尾非数字端口不动", () => {
  const rep = p112.replacements[0];
  const m = rep.replace.match(/\.update\((.+?)\)\.digest\(\)/);
  const expr = (s) => new Function("authority", `return ${m[1]};`)(s);
  assert.equal(expr("example.com"), "example.com", "无端口不动");
  assert.equal(expr("127.0.0.1"), "127.0.0.1", "裸 IPv4 不动");
  assert.equal(expr("[::1]:443"), "[::1]", "IPv6 方括号形态也只剥掉末尾端口");
  assert.equal(expr("host:abc"), "host:abc", "非数字后缀不当端口处理");
  // replace 串用 String(authority) 包了一层：undefined/null 不能抛。
  assert.equal(expr(undefined), "undefined");
  assert.equal(expr(12345), "12345");
});

test("#113 语义：只往 host 子进程参数里追加一条合法 node 参数，不改其它", () => {
  const rep = p113.replacements[0];
  assert.ok(rep.replace.startsWith(rep.pattern), "#113 是追加型替换，以锚点开头");
  const added = rep.replace.slice(rep.pattern.length);
  const m = added.match(/"(--max-http-header-size=(\d+))"/);
  assert.ok(m, "追加内容里含 --max-http-header-size=<n>");
  const bytes = Number(m[2]);
  assert.equal(bytes, 256 * 1024, "256KB");
  assert.ok(bytes > 16 * 1024, "必须高于 Node 默认 16KB 上限，否则没有意义");
  // 真跑一次：node 接受这个参数（execArgv 里可见）且 --expose-internals 与它并存不冲突。
  // 注：node 对非法值（abc）也不报错而是静默忽略，所以不能用「坏值被拒」反证，只验正当值被读入。
  const r = spawnSync(process.execPath, ["--expose-internals", m[1], "-e", "process.stdout.write(JSON.stringify(process.execArgv.slice(0, 2)))"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), ["--expose-internals", "--max-http-header-size=262144"]);
});

test("#112/#113 锚点在 rc.5 宿主上唯一（多命中会把同一 marker 写两份）", () => {
  const hosts = [
    ["D:/Program Files/DSH/resources/app/dsh/node_modules/@deepseek-ai/dsh-client-connection/lib/index.js", p112, "[dsh-purge] cookie-name-ignore-port"],
    ["D:/Program Files/DSH/resources/app/lib/main.js", p113, "[dsh-purge] raise-host-header-limit"],
  ];
  for (const [file, patch, marker] of hosts) {
    if (!fs.existsSync(file)) continue; // 非本机布局：跳过，不假红
    const text = fs.readFileSync(file, "utf8");
    const occurrences = text.split(patch.replacements[0].pattern).length - 1;
    const marked = text.includes(marker);
    // 已打过：原锚点被消耗（0 次）且 marker 在场；未打：锚点恰 1 次。
    // #113 是追加型（replace 以 pattern 开头），打完之后 pattern 字面量仍在场（后面紧跟
    // 我们的注释 + 新参数），所以追加型要减去「pattern + 我们追加内容」整体出现的那一次。
    const rep = patch.replacements[0];
    const appended = rep.replace.startsWith(rep.pattern) ? rep.replace.slice(rep.pattern.length) : "";
    const consumed = appended ? text.split(rep.pattern + appended).length - 1 : 0;
    const live = occurrences - consumed;
    assert.ok(marked ? live === 0 : occurrences === 1, `${patch.name}: 可打锚点 ${live} 次（已打=${marked}，字面出现 ${occurrences}）`);
  }
});

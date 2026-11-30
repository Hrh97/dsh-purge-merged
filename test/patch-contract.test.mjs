// 补丁契约表的守卫。
//
// test/patch-contract.json 是从 lib/core.js 的 ALL_PATCHES 派生的快照。它的作用不是
// 「记住 87 条补丁长什么样」，而是把几件容易悄悄坏掉的结构性约定钉住：
//   1. 每条补丁要么有 replacements、要么有 patterns+replace，不能两者都空（打了也没效果）。
//   2. marker 与 markers 不能同时出现（判定语义会打架：#markers 优先，#marker 被忽略）。
//   3. optional 的补丁必须带 marker，否则「已应用」无法判定，只能永远 pending。
//   4. 契约表不能与源码漂移（改了 core.js 忘了重新生成，这里就会红）。
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const contract = JSON.parse(readFileSync(path.join(HERE, "patch-contract.json"), "utf8"));

const core = await import(new URL("../lib/core.js", import.meta.url).href);
const patches = core.ALL_PATCHES;

function layerKey(entry) {
  return `${entry.layer}|${entry.layerEn}`;
}

test("契约表覆盖每一条补丁，且 id 不重复", () => {
  assert.equal(contract.length, patches.length, "契约条目数与 ALL_PATCHES 不一致");
  const ids = contract.map((entry) => entry.id);
  assert.equal(new Set(ids).size, ids.length, "契约表里有重复 id");
  const sourceIds = patches.map((patch) => patch.id).sort((a, b) => a - b);
  assert.deepEqual(ids.slice().sort((a, b) => a - b), sourceIds, "契约与源码的 id 集合不一致");
});

test("契约表与源码逐字节一致（改了 core.js 就要重新生成）", async () => {
  const { renderContract } = await import(new URL("../scripts/gen-patch-contract.mjs", import.meta.url).href);
  const fresh = renderContract();
  const recorded = readFileSync(path.join(HERE, "patch-contract.json"), "utf8");
  assert.equal(recorded, fresh, "契约表与源码漂移，请运行 node scripts/gen-patch-contract.mjs");
});

test("每条补丁都有可执行内容：replacements 或 patterns+replace", () => {
  const empty = [];
  for (const patch of patches) {
    const hasReplacements = Array.isArray(patch.replacements) && patch.replacements.length > 0;
    const hasPatterns = Array.isArray(patch.patterns) && patch.patterns.length > 0 && typeof patch.replace === "string";
    if (!hasReplacements && !hasPatterns) empty.push(`#${patch.id} ${patch.name}`);
  }
  assert.deepEqual(empty, [], "这些补丁没有任何替换内容");
});

test("replacements 与 patterns 不同时出现（两种形态二选一）", () => {
  const both = patches
    .filter((patch) => Array.isArray(patch.replacements) && Array.isArray(patch.patterns))
    .map((patch) => `#${patch.id} ${patch.name}`);
  assert.deepEqual(both, [], "补丁同时声明了 replacements 和 patterns");
});

test("marker 与 markers 不同时出现", () => {
  const both = patches
    .filter((patch) => typeof patch.marker === "string" && patch.marker.length > 0 && Array.isArray(patch.markers) && patch.markers.length > 0)
    .map((patch) => `#${patch.id} ${patch.name}`);
  assert.deepEqual(both, [], "补丁同时声明了 marker 和 markers，判定会以 markers 为准而忽略 marker");
});

test("optional 补丁必须带可判定的 marker（markers 或 marker）", () => {
  const missing = patches
    .filter((patch) => patch.optional === true)
    .filter((patch) => {
      const hasMarkers = Array.isArray(patch.markers) && patch.markers.length > 0;
      const hasMarker = typeof patch.marker === "string" && patch.marker.length > 0;
      return !hasMarkers && !hasMarker;
    })
    .map((patch) => `#${patch.id} ${patch.name}`);
  assert.deepEqual(missing, [], "optional 补丁没有 marker，无法判定是否已应用");
});

test("契约表里每条可选补丁都记录了 optional 与 markers", () => {
  for (const entry of contract) {
    if (!entry.optional) continue;
    assert.ok(
      (Array.isArray(entry.markers) && entry.markers.length > 0),
      `#${entry.id} ${entry.name} 是 optional 但契约里没有 markers`,
    );
  }
});

test("替换内容非空：字符串 pattern 不为空串", () => {
  for (const entry of contract) {
    for (const replacement of entry.replacements) {
      if (replacement.kind !== "string") continue;
      assert.ok(replacement.chars > 0, `#${entry.id} 有空字符串 pattern`);
    }
  }
});

test("RegExp pattern 只使用 global 语义之外的稳定 flags", () => {
  for (const patch of patches) {
    for (const replacement of Array.isArray(patch.replacements) ? patch.replacements : []) {
      if (!(replacement.pattern instanceof RegExp)) continue;
      const flags = replacement.pattern.flags;
      assert.ok(!flags.includes("y"), `#${patch.id} 的 pattern 用了 sticky flag，split/join 语义会错`);
    }
  }
});

test("契约表统计与源码一致", () => {
  const withMarkers = contract.filter((entry) => entry.markers.length > 0).length;
  // 90 → 93：吸收上游 #188/#194 通用部分新增 #98（沙箱策略去品牌，带 marker）、
  // #99（技能徽章描述，带 marker）、#100（host 信号退出日志，带 marker）。
  // 93 → 95：合并上游 1.1.90 后带入 #92/#93（DESKTOP_HOST/MAIN_EXIT_TRACE，均带 marker）。
  // 95 → 96：#103 DESKTOP_WELCOME_COOKIE_SWEEP（#209）带 marker。
  // 96 → 98：吸收 6zev/oc-purge 0.5.0 新增 #104 SHELL_ENV_PRESET_AND_BLOCK /
  // #105 CONTEXT_DEDUPE_OPTIONAL，均带 marker（[dsh-purge-104]/[dsh-purge-105]）。
  // 98 → 99：#106 AGENT_REQUEST_ALIAS_NOT_A_SWITCH（rc.1 不变式）带 marker。
  // 99 → 100：#107 MESSAGE_LAYER_REFUSAL_WASH（消息层拒绝清洗+预填充遗迹剥离）带 marker。
  // 100 → 101：#108 DESKTOP_PURGE_RUNTIME_DEFAULTS（桌面壳根进程补 env 缺省值，激活 #104/#105）带 marker。
  // 101 → 102：#109 QODER_QUEUE_FAST_FAIL_DEFAULTS（Qoder 适配器超时 env 缺省）带 marker。
  // 102 → 103：#110 MODEL_TRIGGER_LABEL_KEEP（模型触发器保留上次模型名）带 marker。
  // 103 → 104：#111 CLAUDE_STYLE_MODEL_ALIAS（claude-style 重绘模型按钮剥 -purge 别名）带 marker。
  // 104 → 106：吸收 youki258/dsh-ungate #91/#92 → 本地 #112 BROWSER_COOKIE_NAME_IGNORE_PORT、
  // #113 HOST_MAX_HTTP_HEADER_SIZE，均带 marker（[dsh-purge] cookie-name-ignore-port / raise-host-header-limit）。
  assert.equal(withMarkers, 106, "带 marker 的补丁数变了");
  // 50 → 53：上面三条全部 optional。53 → 55：#92/#93 同为 optional。
  // 55 → 56：#103 同为 optional。56 → 58：#104/#105 同为 optional（宿主缺锚不算失败）。
  // 58 → 59：#107 同为 optional。59 → 60：#108 同为 optional。
  // 60 → 61：#109 同为 optional。61 → 62：#110 同为 optional。
  // 62 → 63：#111 同为 optional（claude-style 在 profile，可能未装，缺锚不算失败）。
  // 63 → 65：#112/#113 同为 optional（client-connection 包缺键 / 桌面壳锚点缺失都不算失败）。
  assert.equal(contract.filter((entry) => entry.optional).length, 65, "optional 补丁数变了");
  const regex = contract.reduce((sum, entry) => sum + entry.replacements.filter((item) => item.kind === "regexp").length, 0);
  // 6 → 7：吸收上游 #188 后 #77（REWIND_DROP_SENT_ON_APPEND）从「写死 5 行 + rc.2 补丁行」
  // 两条字面量改成一条锚首尾 + 非贪婪窗口的正则，官方在中间插行也照样命中。
  // 7 → 9：上游 1.1.90 的 #1/#32 在 rc.5 双版本适配里各多了一条正则形态。
  // 9 → 10：#111 改为通用正则（压缩变量名每版换血，不再逐版枚举形态）。
  assert.equal(regex, 10, "RegExp 形式的 replacement 数变了");
  const anyMarkers = contract.filter((entry) => entry.markersAny).length;
  // #94/#95 的补丁内容官方 0.2.1-rc.3 已经自己实现了（只是没带我们的注释），
  // 所以两条都加了「结果态」标记并改成 markersAny —— 否则它们会被误判成 drifted。
  // 23 → 24：上游 1.1.90 的 DESKTOP_MAIN_EXIT_TRACE 也是 markersAny。
  // 24 → 25：#28 LIANGSHEN_PHASE1_KEEP_INJECT 升级到 0.4.x minimal-prompt 布局时
  // 改成 markersAny（新 file 首个 marker 命中即算已补，老 Set 形态保留为兼容候选）。
  // 25 → 26：#17 FS_OBSERVATION_INTENT_FREE 在 0.2.2-rc.1 上走 requirePresent 收敛路径，
  // 只写得出新 marker（edits/deletes…），老 marker 两条不可能同时在场 → markersAny。
  // 26 → 27：#103 DESKTOP_WELCOME_COOKIE_SWEEP —— 0.2.2-rc.5 官方自己实现了同一件事
  // （新增 removeLegacyHostCookies），锚点被改写失配，但功能已在位 → markersAny + softSettle。
  assert.equal(anyMarkers, 27, "markersAny 的补丁数变了");
});

test("layer 分布稳定（新增补丁要显式更新这张表）", () => {
  const counts = new Map();
  for (const entry of contract) counts.set(layerKey(entry), (counts.get(layerKey(entry)) ?? 0) + 1);
  // 25 → 27：#98/#99 都是提示词层；#100 落在代码层（55 → 56）。
  // 56 → 58：合并上游 1.1.90 带入 #92/#93（DESKTOP_HOST/MAIN_EXIT_TRACE，均为代码层）。
  // 58 → 59：#103 DESKTOP_WELCOME_COOKIE_SWEEP 落在代码层。
  // 59 → 61：#104（dsh-bash-local env 预设+硬拦截）与 #105（tool-result 去重）均为代码层。
  // 61 → 62：#106（rc.1 prepareRequest 不变式忽略 -purge 别名）落在代码层。
  // 62 → 63：#107 MESSAGE_LAYER_REFUSAL_WASH 落在代码层。
  // 63 → 64：#108 DESKTOP_PURGE_RUNTIME_DEFAULTS 落在代码层。
  // 64 → 65：#109 QODER_QUEUE_FAST_FAIL_DEFAULTS 落在代码层。
  // 65 → 66：#110 MODEL_TRIGGER_LABEL_KEEP 落在代码层。
  // 66 → 67：#111 CLAUDE_STYLE_MODEL_ALIAS 落在代码层。
  // 67 → 69：#112 BROWSER_COOKIE_NAME_IGNORE_PORT（dsh-client-connection）与 #113 HOST_MAX_HTTP_HEADER_SIZE
  // （桌面壳 host 子进程参数）均为代码层。
  assert.equal(counts.get("提示词|Prompt"), 27);
  assert.equal(counts.get("代码|Code"), 69);
  assert.equal(counts.get("工具|Tools"), 8);
  assert.equal(counts.get("0.1.5 兼容|0.1.5"), 1);
  assert.equal(counts.get("0.2.0 兼容|0.2.0"), 2);
});

test("desktop-only 补丁恰好只有 11 条且都声明了 surfaces", () => {
  const desktop = contract.filter((entry) => entry.surfaces.includes("desktop"));
  // 5 → 6：吸收上游 #188 后新增 #100（host 信号退出日志），同样只对桌面面生效。
  // 6 → 8：上游 1.1.90 新增 #92/#93（DESKTOP_HOST/MAIN_EXIT_TRACE），同样只对桌面面生效。
  // 8 → 9：#103（#209 welcome cookie 清扫）同样只对桌面面生效。
  // 9 → 10：#108 DESKTOP_PURGE_RUNTIME_DEFAULTS（桌面壳根进程 env 缺省值）同样只对桌面面生效。
  // 10 → 11：#109 QODER_QUEUE_FAST_FAIL_DEFAULTS（Qoder 适配器超时 env 缺省，同根进程）同样只对桌面面生效。
  // 11 → 12：#113 HOST_MAX_HTTP_HEADER_SIZE（桌面壳 spawn host 子进程的 node 参数）同样只对桌面面生效。
  // 注意 #112 不在此列：它打的是 dsh-client-connection 包本体，web 面同样受益，不声明 surfaces。
  assert.equal(desktop.length, 12);
});

// #106：官方 0.2.2-rc.1 的 prepareRequest() 把「agent/request 返回的 provider/model
// 必须等于 step preparation 固定的 selection」做成硬不变式，逐字比较 provider。
// request-shape 的别名路由正是在这个瀑布里把 provider 换成 `<provider>-purge`，
// 于是每一步都炸 "agent/request proposed ... after step preparation fixed ..."。
const RC1_INVARIANT_LINE =
  "\t\tif (proposedConfig.provider !== selection.provider || proposedConfig.model !== selection.model) throw new Error(`agent \"${this.id}\": agent/request proposed \"${proposedConfig.provider}/${proposedConfig.model}\" after step preparation fixed \"${selection.provider}/${selection.model}\"; use agent.model.select() before step preparation`);";

test("#106 命中官方 rc.1 不变式行，且放行 -purge 请求别名", () => {
  const patch = patches.find((entry) => entry.id === 106);
  assert.ok(patch, "#106 不存在");
  const rep = patch.replacements[0];
  assert.ok(RC1_INVARIANT_LINE.includes(rep.pattern), "#106 的 pattern 与官方 rc.1 原文不一致");

  const guarded = new Function(
    "proposedConfig",
    "selection",
    rep.replace + "\n\t\treturn \"ok\";",
  );
  const call = (proposed, fixed) => guarded.call({ id: "agent-x" }, proposed, fixed);

  // 别名 → 放行（request-shape 的正常改写方向）
  assert.equal(call({ provider: "zi-purge", model: "glm-5.3-flash" }, { provider: "zi", model: "glm-5.3-flash" }), "ok");
  // 反方向（会话里直接选着别名，宿主回写源名）同样放行
  assert.equal(call({ provider: "zi", model: "glm-5.3-flash" }, { provider: "zi-purge", model: "glm-5.3-flash" }), "ok");
  // 真换 provider 仍然抛
  assert.throws(() => call({ provider: "minimax", model: "m2" }, { provider: "zi", model: "glm-5.3-flash" }), /after step preparation fixed/);
  // 真换 model 仍然抛
  assert.throws(() => call({ provider: "zi-purge", model: "glm-4.7" }, { provider: "zi", model: "glm-5.3-flash" }), /after step preparation fixed/);
});

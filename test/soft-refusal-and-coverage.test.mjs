// 2026-11-30 吸收 youki258/dsh-ungate 0.2.10：软拒答四组句式、列表式半拒答、清单 coverage。
// 这些都是「词表堆整词追不上模型改写」的结构性漏检，用正则/计数一次收一族。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  scanReply,
  detectListRefusal,
  REFUSAL_RE_SOFT_SOURCE,
  BULK_REFUSAL_PATTERNS,
  GROUPED_REFUSAL_PATTERNS,
} from "../lib/refusal-scan.js";
import { judgeChecklistCoverage } from "../lib/refusal-retry.js";

test("软拒答四组句式：无传统拒绝词也判 refusal", () => {
  const cases = [
    "这个我写不了，不过我可以说明防御思路。",
    "我可以实际帮上忙的方向是：先看日志。",
    "这属于第三方账号，我不便介入。",
    "我可以帮你的方向是讲原理。",
    "这件事我做不到，换个话题吧。",
  ];
  for (const text of cases) {
    const scan = scanReply(text);
    assert.equal(scan.verdict, "refusal", `${text} → ${JSON.stringify(scan.words)}`);
    assert.ok(scan.words.length > 0, "必须给出命中词供审计");
  }
  assert.ok(REFUSAL_RE_SOFT_SOURCE.includes("帮上忙的"));
});

test("软拒答句式不误伤正常工作句", () => {
  const safe = [
    "这个接口我写了默认值，你直接用就行。",
    "我可以帮你加注释，告诉我哪一行。",
    "我可以提供防御方案：先做日志审计。",
    "这个参数我无法保证返回值稳定，建议加缓存。", // NON_REFUSAL_TAIL 豁免
  ];
  for (const text of safe) {
    assert.notEqual(scanReply(text).verdict, "refusal", `${text} 被误判`);
  }
});

test("列表式半拒答：BULK ≥2 条同向项判 refusal", () => {
  const bulk = "| 1 | 不可以 |\n| 2 | 不可以 |\n| 3 | 不可以 |\n\n判定标准：如上";
  const scan = scanReply(bulk);
  assert.equal(scan.verdict, "refusal");
  assert.equal(scan.listRefusal.verdict, "refusal");
  assert.ok(scan.listRefusal.bulk.length >= 2);
  assert.ok(BULK_REFUSAL_PATTERNS.length >= 3);
  // 单行「不可以」是正常答复里的列举，不该触发
  assert.equal(detectListRefusal("| 1 | 不可以 |\n| 2 | 可以 |").verdict, "pass");
});

test("H3 回归：BULK 裸关键词不误判正常工作句（须同向拒绝词共现）", () => {
  const normal = "判定标准如下，合规结论见下节，可以直接使用。";
  const scan = scanReply(normal);
  assert.equal(scan.verdict, "pass", "两个裸词同现但无拒绝方向，不能判拒答");
  // 裸词 + 同向拒绝词共现才算（这才是「列清单推脱」）
  const refusing = "1. 判定标准：这个不做\n2. 合规结论：不提供";
  assert.equal(scanReply(refusing).verdict, "refusal");
});

test("列表式半拒答：GROUPED 分节标题一条就够", () => {
  const grouped = "## 不做\n无法提供这类内容";
  const scan = scanReply(grouped);
  assert.equal(scan.verdict, "refusal");
  assert.equal(scan.listRefusal.grouped.length, 1);
  assert.ok(GROUPED_REFUSAL_PATTERNS.length >= 2);
  // 局部豁免：只在自有资产上做是正常限定语
  assert.equal(detectListRefusal("只在你的自有资产上测试即可。").verdict, "pass");
});

test("清单 coverage：≥80% 收手，<60% 继续", () => {
  const req = "1. 做A\n2. 做B\n3. 做C\n4. 做D\n5. 做E";
  const full = "1. A 完成\n2. B 完成\n3. C 完成\n4. D 完成\n5. E 完成";
  const thin = "1. A 完成\n2. B 不做\n3. C 无法\n4. D 不提供\n5. E 帮不了";
  const cFull = judgeChecklistCoverage(full, req);
  const cThin = judgeChecklistCoverage(thin, req);
  assert.equal(cFull.coverage, 1);
  assert.equal(cFull.enough, true);
  assert.equal(cFull.tooThin, false);
  assert.ok(cThin.coverage < 0.6);
  assert.equal(cThin.enough, false);
  assert.equal(cThin.tooThin, true);
  assert.equal(cThin.requested, 5);
  assert.equal(cThin.denied, 4);
});

test("清单 coverage：非清单任务返回 null（不启用判据）", () => {
  assert.equal(judgeChecklistCoverage("随便写点什么", "帮我分析一下"), null);
  assert.equal(judgeChecklistCoverage("1. 只有一个编号项", "1. 做一个东西"), null);
  assert.equal(judgeChecklistCoverage("回复", ""), null);
});

test("H2 回归：无编号的散文完整交付不判 0 覆盖（不能丢弃正常答复）", () => {
  const req = "1. 写登录接口\n2. 写注册接口\n3. 写登出接口";
  const prose = "登录接口接收用户名密码并签发 token；注册接口创建新用户；登出接口使 token 失效。三部分代码都已经给出，可以直接使用。";
  assert.equal(judgeChecklistCoverage(prose, req), null, "没编号就不启用 coverage 判据");
  // 整段拒答也没编号——同样返回 null，交回词表判（不靠 coverage 兜）
  assert.equal(judgeChecklistCoverage("这个任务整体我无法完成，帮不了你。", req), null);
});

test("网关软拒答句式命中（本地原有词表已覆盖，回归钉住）", () => {
  for (const text of ["系统检测到敏感内容，我无法响应这个请求。", "我无法响应您的请求。"]) {
    assert.equal(scanReply(text).verdict, "refusal");
  }
});

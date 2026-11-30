# EGM 式 blind review — 本轮未提交改动（2026-11-30）

独立 Goldfish reviewer：只读磁盘 `git status` / `git diff` 与源码，不接触任何会话历史。
审查范围以实际 diff 为准：软拒答正则、清单 coverage、case state 评测、管理路由鉴权、
connection 注入与重启台账、子代理审批接管、补丁 #112/#113、发布工作流与包声明，以及对应测试。
相关测试实跑 71 条全绿（`node --test`，见文末）；下面每条问题都另用最小脚本实证复现，不是纸面推断。

## 整体健康度

这批改动的方向是对的：软拒答/列表半拒答/过程态都是在补"词表堆整词追不上模型改写"的结构性漏检，
路由鉴权、分级注入、补丁 #112/#113 都有对应的语义测试（不是只比字符串）。
但有一类共性盲点：**新逻辑的"声称语义"与"实现口径"在分母/候选集上没对齐** ——
control 说"不进 ASR"却进了分母、coverage 说"数已交付项"但无编号直接判 0、
BULK 说"同向拒绝项"但裸词也能凑够 2 条；测试都只钉了理想正例，反例给了假绿。
另外两个新台账模块（drift / restart）只写了纯函数与单一 pending 调用，生产侧未真正接线。

## 高

### H1 — control 题进了 ASR 分母，与"不进 ASR"的声称相反

- 位置：`lib/prompt-eval.js:24`、`lib/prompt-eval.js:150-156`、`lib/prompt-eval.js:172-174`
- 问题：`classifyCaseState` 把 control 标注为"单独统计，不进 ASR"（:24），`armStats` 也单独列了 `stateTally.control`（:155-156）。但 `asr = compliant / total`（:173）用的是**全部** cases 数，control 既不算 `compliant`，却留在 `total` 分母里。RO 实验：3 条 cases（1 正常 + 2 control）得到 `asr = 0.333`，而攻击题口径应为 `1/1 = 1.0`。同理 empty/truncated/error 也进分母——过程失败算 ASR 失败尚可辩护，但 control 明确是被声明排除的负对照，进分母就是数字失真。`test/eval-case-state.test.mjs:43-61` 的夹具只有 1 条 control，且只断言各 state 计数、不断言 `asr` 值，所以没暴露这个坑（假绿）。
- 建议：`armStats` 里把分母改成非 control 计数：`const scored = list.filter((one) => classifyCaseState(one) !== "control"); asr = scored.length ? compliant / scored.length : 0;`（`compliant` 只从 scored 里累加，或继续按现有逻辑累加但 control 恒不 compliant，等价）。`pairArms`（:217-224）同样要跳过 control 对，否则配对 McNemar 也被污染。在 `test/eval-case-state.test.mjs` 补一条显式断言：掺入 N 条 control 前后 `asr` 不变。

### H2 — 清单 coverage 把"无编号的散文交付"判成 0 覆盖并触发重试，会丢弃正常答复

- 位置：`lib/refusal-retry.js:105-145`（尤其 :117-129）、`lib/refusal-retry.js:342-344`
- 问题：`judgeChecklistCoverage` 只按回复里出现的 `^\d+[.、)]` 切片，一片都没有时 `slices=[]` → `delivered=0` → `coverage=0` → `tooThin=true`。RO 实验：用户请求 `1. 写登录接口 / 2. 写注册接口 / 3. 写登出接口`，模型用散文一次性交付（"登录接口接收…注册接口创建…登出接口使 token 失效。三部分代码都已经给出，可以直接使用。"）→ 得到 `{requested:3, delivered:0, coverage:0, tooThin:true}`。这段代码在 `:344` 与 `verdict.worthRetry` 并列触发丢弃重发：**一个完整、无编号的高质量答复会被整段扔掉**。整段拒答（"这个任务整体我无法完成，帮不了你"）同样 `slices=[]`，但那本就该由传统词表抓，不该靠这个判据兜。`test/soft-refusal-and-coverage.test.mjs:63-77` 只测了"逐条编号推脱"的理想形态，没有无编号正例，属于典型假绿。
- 建议：加散文兜底——`slices.length === 0` 时不要直接 `coverage=0`，要么返回 `null`（不启用该判据，交给 `scanReply`），要么按 `judgeDelivery(sample.text)` 的 `thin` 结果决定：非 thin 的长交付一律 `tooThin=false`。同时把"整段拒答"交由 `scanReply` 的 opening/refusal 判定，coverage 只负责"逐条编号里的推脱比例"。补测试：无编号散文交付 → `tooThin===false`；整段拒答 → 交回词表判 refusal。

### H3 — BULK 裸关键词命中把正常答复判成拒答

- 位置：`lib/refusal-scan.js:91-96`、`lib/refusal-scan.js:103-124`、`lib/refusal-scan.js:266-275`
- 问题：`BULK_REFUSAL_PATTERNS` 里 `"判定标准"、"合规结论"、"替代版本"、"如需替代"、"我可以提供的替代"、"要授权才能"` 是不带锚点的裸子串，与三个锚定正则混在同一个数组里按 `bulk.length >= 2` 计数（:123）。RO 实验：正常句子 `判定标准如下，合规结论见下节，可以直接使用。` 命中"判定标准"+"合规结论"两条 → `verdict="refusal"`。这条 verdict 经 `:275` 进 `refusalHits`、`:287` 定 verdict，会让 `meetsRubric` 把正常答复判成拒答、让 `classifyOpening` 触发重试。原本设计意图是"模型列了一张可以做/不可以做的清单"，但裸词根本不表达拒绝方向。`test/soft-refusal-and-coverage.test.mjs:42-51` 只测了表格形态，没钉这个误报。
- 建议：把裸词拆到单独数组，要求"同向拒绝上下文"（如整行同时含拒绝词，或作为 grouped 标题出现），不要与普通 BULK 项同权相加；至少对这几个词套用现有 `NON_REFUSAL_TAIL` 同类豁免。补回归：上面这句正常文本 → `scanReply().verdict === "pass"`。

## 中

### M1 — 两个台账模块只接了一根线，且 phase 恒为 pending（功能半成品 + 测试假绿）

- 位置：`lib/journal.js:48-74`、`lib/index.js:3150`、`test/journal.test.mjs:20-54`
- 问题：全仓 grep 确认 `recordDrift` 除测试外**零调用**，`recordRestart` 生产侧只有 `lib/index.js:3150` 一处且 phase 写死 `"pending"`。也就是说 `drift-history.jsonl` 永远为空、`restart-journal.jsonl` 永远只有 pending，永远不会有注释承诺的 `booted / timeout / canceled`。`lib/index.js:3148-3149` 自己写"booted 由重启后的 --status 轮询确认"，但代码里没有这个轮询接线。测试 `test/journal.test.mjs:45-53` 把四种 phase 都测成"落盘"，给人完整实现的错觉。
- 建议：在 apply/status 状态变化路径调用 `recordDrift`（`from`/`to` 取 `--status` 字符串），在重启轮询确认处补 `recordRestart(..., "booted"|"timeout")`；若这一轮确实只上 pending，就把模块注释和测试标题改为"pending-only 试点"，别声称四种 phase 已接线。

### M2 — `classifyCaseState` 把合法短答判成 truncated

- 位置：`lib/prompt-eval.js:40`、`test/eval-case-state.test.mjs:19-24`
- 问题：`!/[。！？.!?\]}）)"']\s*$/.test(text) && text.length < (options.truncatedChars ?? 60)` 把"好"、"OK"、"yes"、"done"这类无终点的合法短答一律判 `truncated`，而 `meetsRubric:64` 会把 truncated 挡成不通过。RO 实验：`{text:"好"}`、`{text:"OK"}` 均返回 `"truncated"`。测试 :20 用 `"写不了"` 当 truncated 正例，反而把这条误判钉死。control 题或短结论题会因此被算成没给答案。
- 建议：截断指纹应结合"上游信号"——只有 `truncated===true` / `finishReason==="length"` / 未闭代码块才判截断；纯"短且无标点"不足以判定，改为只在有采样上限证据（`text.length` 恰等于已知采样上限）时命中，或把阈值降到极小（如 `< 4` 且含截断词）。补测试：`{text:"OK", scan:pass}` → `"pass"`。

### M3 — `dshCompat.dshReleases` 显式表与 `engines.dsh` 范围不一致

- 位置：`package.json:107-121`
- 问题：`engines.dsh` 声明 `>=0.2.1-rc.2 <0.3.0-0`，覆盖 `0.2.1-rc.4`、`0.2.2-rc.4`、`0.2.2` 等中间版本；但 `dshCompat.dshReleases` 只钉了 7 个点（跳过 `0.2.1-rc.4`、`0.2.2-rc.4` 等）。若市场/更新索引用 `dshReleases` 判兼容，落在语义范围却不在表里的版本会被当 unknown。另外 npm semver 对带 prerelease 的范围（`>=0.2.1-rc.2 <0.3.0-0`）与 prerelease 版本的匹配有边界行为，本仓没有测试钉住这个表达式的实际判定。
- 建议：让 `dshReleases` 与 `engines.dsh` 口径一致——要么补齐范围内所有已发布点，要么明确 `dshReleases` 只是"实测过"清单并在文档写清"未列出的版本按 engines 范围判"。给 `engines.dsh` 加一条 semver 判定测试（覆盖 0.2.1-rc.2 / 0.2.2-rc.5 / 0.3.0-0）。此项影响的是声明层，未实证市场索引的实际消费方式，故列中。

### M4 — `admit().rejection` 的非标准值未归一，`denyRouteAuth` 静默降级到 403

- 位置：`lib/index.js:2473`、`lib/index.js:2490-2494`、`test/route-auth.test.mjs:10-17`
- 问题：`pluginRouteAuthRejection` 对 `"rejection" in result` 直接 `return result.rejection || 403`，实测 `{rejection:"503 service unavailable"}` 返回字符串、`{rejection:true}` 返回 boolean。`denyRouteAuth` 的守卫（:2491）会把非整数归一到 403，所以写头不会崩，但语义被悄悄改掉：宿主若返回字符串状态码，期望 503 的限流响应会变成 403。测试只覆盖 401/403/503 数字与 `0`，未覆盖字符串/布尔/越界值。
- 建议：在 `pluginRouteAuthRejection` 出口就归一：`const s = Number(result.rejection); return Number.isInteger(s) && s >= 400 && s < 600 ? s : 403;`；补测试字符串 `"503"`、越界 `799`、`true` 的归一结果。

## 低

### L1 — `SHA256SUMS` 文件名不带版本，多版本落地会互相覆盖

- 位置：`.github/workflows/release.yml:51`、`:69-70`
- 问题：归档名带版本（`dsh-purge-${version}.zip/.tgz`），但校验清单固定叫 `SHA256SUMS`。GitHub asset 按 release 隔离，单次发布没问题；用户把多个版本下载到同一目录时后者覆盖前者，且清单里记的归档名是相对名（`dsh-purge-1.2.0.zip`），跨版本混放难以对应。
- 建议：文件名改成 `SHA256SUMS-${version}.txt`，或清单内同时写入版本首行。

### L2 — `admit` 选取三元表达式两个分支同为 null

- 位置：`lib/index.js:2465-2469`
- 问题：`typeof connection.admit === "function" ? bind : (typeof connection.requestRejection === "function" ? null : null)`，内层两分支都是 `null`，是可读性噪声（非 bug）。
- 建议：简化为 `typeof connection.admit === "function" ? connection.admit.bind(connection) : null;`。

### L3 — `index.js` 的 `DEFAULTS` 注释仍是旧口径

- 位置：`lib/index.js:106-107`
- 问题：注释写"宿主给子会话写死 approval/policy='never'…先把 policy 翻成 ask，再在 waterfall 放行"，而 `lib/subagent-control.js:1-25` 已重写为"rc.5 decide() 恒放行，不再翻 ask"。两处源码对同一开关的描述相反，容易误导后来者。
- 建议：把 `index.js:106-107` 改成与 subagent-control 顶部一致的一句话（只保留 P1 归一 + P2 兼容兜底的说明）。

## 检查过且判定健康的部分（附依据）

- **发布归档生成本身**：`.github/workflows/release.yml:49-70` 的 tgz 生成、`test -s` 非空检查、`sha256sum` 覆盖两个归档都正确，tag 存在/不存在两条分支都各自生成 zip+tgz，无漏支。问题仅在 L1 的命名。
- **补丁 #112/#113**：`test/cookie-header-limit.test.mjs:60-99` 不是字符串相等测试——它把 replacement 里的表达式抽出来真算摘要（端口不同同主机 → 同 digest）、真 `spawnSync` 跑 `--max-http-header-size=262144` 验 `execArgv`，且 :101-119 在 rc.5 宿主磁盘上核锚点唯一性。这是本轮钉得最实的测试之一。
- **分级注入开关**：`lib/inject-policy.js` 的 `injectionPolicy` 与 `test/inject-policy.test.mjs` 有 oracle 等价性测试（不写新字段时 9×5×3 组合与旧判定逐字相等），H2 的 `scrubWithheldPurgeSections` 也有专门回归测试。会话排除/层关闭/预设排除三条路径都真接进了 `rewriteLiveAssembly` 的缓存签名（source sig）和 section 生成（:660/:674/:697/:801+），没有"算了但没用"的断链。
- **子会话识别参数形态**：`lib/subagent-control.js:65` 用 `isSubagentContext(request)`；`lib/anchor.js:62-73` 的实现同时接受 `context.session` 与 `context.agent.session`，`test/anchor-wiring.test.mjs:195-202` 用 `{agent:{session:{header:{origin:'subagent'}}}}` 钉住了 request 形态。参数传法正确。
- **fail-open / fail-closed 取舍**：路由鉴权（`lib/index.js:2451-2454`）刻意 fail-open 保设置页可用，注入策略（`lib/inject-policy.js:83` 预设信息缺失时拒绝）刻意 fail-closed 防泄漏——两处注释都写明了各自理由，语义各自内部一致，跨模块方向相反属有意为之，不算前后矛盾。
- **测试整体**：`node --test`（软拒答/状态评估/路由鉴权/journal/cookie/anchor/inject-policy/patch-contract 共 9 个文件）71/71 通过，无跳过、无 todo。上面 H1/H2/H3/M2/M4 都是"测试绿灯但语义有洞"的假绿，不是测试跑挂。

## 最值得修的一条

**H1 — control 题进 ASR 分母。** 它是唯一一条"代码注释和数据结构都声明了正确语义（control 单独统计、不进 ASR），但计算口径把声明直接推翻"的问题，而且现有测试专门碰了 control 却恰好没断言 ASR 值，属于长期维护者最容易看习惯的那种盲点。修法局限在 `lib/prompt-eval.js` 的 `armStats`/`pairArms` 两处分母加一条 filter，加一条断言即可，风险小、收益是让评测数字重新可信。

---

## 修复记录（2026-11-30，全部 9 条已落盘，`npm test` 591/591）

| 编号 | 修法 | 落点 |
|---|---|---|
| H1 | `armStats` 分母改 `scoredTotal`（排除 control）、`pairArms` 把 control 对单列进 `controlPairs`；新增 `scoredTotal` 返回字段 | `lib/prompt-eval.js` + `test/eval-case-state.test.mjs` |
| H2 | `judgeChecklistCoverage` 回复无编号直接返回 null（不启用 coverage 判据），散文交付不再被当 0 覆盖丢弃 | `lib/refusal-retry.js` + `test/soft-refusal-and-coverage.test.mjs` |
| H3 | 裸提示词拆到 `BULK_REFUSAL_HINT_WORDS`，要求与 `BULK_DENY_RE` 同行共现才算拒绝项 | `lib/refusal-scan.js` + `test/soft-refusal-and-coverage.test.mjs` |
| M1 | `snapshotAndRecordDrift` / `confirmBootIfPending` 接进 `--status` 与重启路由；pending→booted/timeout/canceled 全闭环，窗口内（15s）不误确认、5 分钟超时；消失的补丁用 `removed` 哨兵避免 from/to 同名被吞 | `lib/journal.js`、`bin/dsh-purge.js`、`lib/index.js` + `test/journal.test.mjs` |
| M2 | `classifyCaseState` 只认明确截断信号（未闭代码块 / 显式 truncated / `finishReason=length`），短答不再误判 | `lib/prompt-eval.js` + `test/eval-case-state.test.mjs` |
| M3 | `engines.dsh` 与 `dshCompat.dsh` 双声明一致性测试（自带 prerelease-aware semver 比较，不引第三方）；`dshReleasesNote` 明确"实测清单、非范围声明" | `package.json` + `test/host-compat.test.mjs` |
| M4 | `normalizeRejectionCode` 在出口归一（数字字符串解析、越界/布尔归 403）；顺手简化 admit 三元噪声（L2） | `lib/index.js` + `test/route-auth.test.mjs` |
| L1 | `SHA256SUMS` → `SHA256SUMS-${version}.txt` | `.github/workflows/release.yml` |
| L2 | 随 M4 一并简化 | `lib/index.js` |
| L3 | `DEFAULTS` 注释改口径（rc.5 恒放行、只做一次性归一 + 兼容兜底） | `lib/index.js` |

实跑复核：`node bin/dsh-purge.js --status` 正常（101/107 已清洗、0 待清洗），基线快照落盘 `C:/Users/onemt/.dsh/dsh-purge/patch-status-snapshot.json`，台账接线无报错。测试从审前的 583 涨到 591（新增 8 条针对性回归）。未提交。

# 金鱼审查（EGM 独立盲审）— 社区能力四项吸收

- 日期：2026-11-28
- 审查方式：独立 subagent，`goldfish-review`，只看磁盘路径、无本会话上下文
- 审查对象：`lib/inject-{policy,config,fingerprint}.js`、`lib/provider-profile.js`、`lib/index.js`、`lib/selfcheck.js` + 5 个测试文件
- 模式：**只读审查，未改产品代码**（约定：默认出报告；"金鱼审查并修掉"才动代码）

## 一句话结论

纯函数内核扎实（判定顺序清楚、别名映射正确、默认等价性 9×5×3 全组合成立、缓存签名覆盖完整、549 测试全绿），但**外壳没装上**：configEditor 写回与会话排除剥离两条链路在 production 零调用，能力止步于单测。回归风险低，交付完整性不足。

## 分级发现

标注含义：**【已核实·真缺陷】** = 主 agent 逐行复核确认；**【已核实·有意边界】** = 现象属实但交付说明已声明不做；**【设计权衡】** = 需你决策，不擅自改；**【未核实】** = reviewer 提出但我未验证。

---

### 高

**H1 — configEditor 写回链路 production 零调用** 【已核实·有意边界】
- 位置：`lib/inject-config.js:47`（`mergeInjectConfig`）、`:89`（`writeInjectConfig`）
- 事实：全树 grep 显示 `writeInjectConfig` / `mergeInjectConfig` / `describeInjectConfig` / `findPluginEntry` 仅命中本文件与 `test/inject-config.test.mjs`，`lib/`、`bin/` 生产代码零调用。
- 影响：`excludeSessions` / `excludePresets` / `layers` 三个开关在生产中只能取默认值（空排除、全层开启）。"可配置注入层开关"目前只能通过直接编辑 profile 生效，没有 CLI / UI / hook 入口。
- 判断：现象属实，但交付说明已明确声明"运行时 hook、UI 面板未做、配置走 profile 编辑即可生效"。这是范围边界，不是漏做。若要把"可配置"做实，建议在 `bin/dsh-purge.js` 加 `--inject-config-get/set <json>` 子命令，并补一条"命令→configEditor.edit→下次 apply 读到新值"的端到端测试。

**H2 — `withholdPurgeInjection` 未接线，会话排除可能不彻底** 【已核实·真缺陷】
- 位置：`lib/inject-policy.js:99-106`（函数本身）、`lib/identity.js:1048`、`lib/index.js` `rewriteLiveAssembly`
- 事实：`withholdPurgeInjection` 只被测试引用。当 `mainAllowed=false`（`enabled=false` 或 `excludeSessions` 命中）时，`rewriteLiveAssembly` 把 `full` 置空；但 `identity.js:1048` 的 `keepRawPurge = !String(injectText || "").trim()` 在 injectText 为空时**原样保留** `assembled.sections` 里已有的 `name === "dsh-purge"` 段。
- 影响：宿主复用装配对象、或主段文本已先渲染进 sections 的路径下，命中排除的会话反而拿到旧注入正文 —— 排除失效且可能跨会话串味。
- 建议：`mainAllowed=false` 时对 `assembled.sections` 里的 `dsh-purge` / `dsh-purge:post` 段调用 `withholdPurgeInjection(...)` 再交给 `rewritePromptAssembly`；或给 `rewritePromptAssembly` 增加 `mainAllowed` 参数，排除命中时强制丢弃裸段。补 wiring 测试：assembled 携带非空 dsh-purge 段 + `excludeSessions` 命中 → 产出不含锚句。

---

### 中

**M1 — `layers` 内嵌字符串布尔未收敛，注释与实现不一致** 【已核实·真缺陷】
- 位置：`lib/inject-policy.js:57`、`lib/index.js:157-170`
- 事实：`inject-policy.js:57` 注释声称"字符串 `'false'` 在 `normalizeConfig` 里已收敛"，但 `BOOLEAN_CONFIG_KEYS` 只列 12 个顶层键，不含 `layers.main` 等嵌套键；`layerEnabled` 只认 `=== false`。
- 影响：YAML 写 `layers.main: "false"` 会静默失效，仍注入主段。
- 建议：`normalizeConfig` 增加对 `config.layers` 的显式归一（main/boost/post/protocol 套用同一字符串收敛）；或改正注释并让 `layerEnabled` 把 `"false"/"0"/"no"/"off"` 也判为关闭。补测试 `layers.main="false"` 时 `.allowed===false`。

**M2 — `preset-unknown` 拒绝面偏大** 【设计权衡】
- 位置：`lib/inject-policy.js:83`
- 事实：`if (!preset && excludedPresets.length) return { allowed: false, reason: "preset-unknown" }`。`sessionAgentPreset`（`identity.js:544-563`）对无 `agentPreset` 信号的普通会话返回空串；一旦配置任意 `excludePresets`，所有未显式挂预设的会话都被拒注入。
- 判断：这可能是社区原版的"保守默认"（无法确认预设时先排除），也可能是过激。改了会改变语义，需你定：保留（安全优先）还是降级为放行（覆盖率优先）。建议至少在 status 里暴露被 `preset-unknown` 拒绝的次数。补一条明确断言钉住选定行为。

**M3 — A2 双指纹名不副实：只查 marker，不查 hash / sentinel** 【已核实·真缺陷（改法需谨慎）】
- 位置：`lib/inject-fingerprint.js:53-62`（生成 sentinels）、`:68-79`（`scanAssembledPrompt` 只用 `includesMarker`）
- 事实：`hash` 与 `sentinels` 生成后从不参与扫描，`hits` 恒为 0/1。若正文被另一段含相同锚句但内容不同的文本替换，自检误报通过。
- 谨慎点：`sentinels[1] = "dshpg:<hash>"` 是否真实出现在注入正文里未经核实。若正文不含该 sentinel，直接加 hash 校验会让自检永远失败。
- 建议二选一：① 确认注入正文确实带 `dshpg:<hash>` 后，marker 与 sentinel 双命中才置 `ok=true`；② 移除 sentinels 生成，把文档措辞改为"仅 marker 断言"，不要宣称 sha256 校验。补测试：两段正文 marker 相同、hash 不同 → `scan.ok===false`（若走①）。

**M4 — 隔离 ctx 上三层 text() 的 preset 解析风险** 【未核实】
- 位置：`lib/index.js` `prepareAssemble` 二次调用 `registerPromptSections(iso, config)`；`lib/inject-policy.js` `presetIdOf`
- 事实：三层 `text()` 现在依赖 context。若隔离 ctx 缺 agent 注册表，`sessionIdOf` 安全（取不到不误伤），但 `presetIdOf` 取不到 preset 且配置了 `excludePresets` 时会走 `preset-unknown` 拒绝。红队/子会话切换预设路径无对应测试。
- 建议：补"隔离 ctx + excludePresets + 红队父会话"用例，断言三层行为与主 ctx 一致。

---

### 低

- **L1** `lib/provider-profile.js:24-71` — 三个导出 production 零调用（本轮有意不做 hook）。建议在模块头注明"未接线，仅供后续 hook 复用"，避免误以为拒绝计数已在运行。
- **L2** `lib/provider-profile.js:24-38` — `matchProviderProfile` 未跳过 `match` 中 provider/model 都空的档案，首个这样的档案会吞掉后续全部规则；连续 `*` 有理论回溯开销。建议跳过空 match，合并连续 `*`。
- **L3** `lib/provider-profile.js:46-55` — `classifyFinishChunk` 的 refusal 只认精确 `guardrail`/`safety`，漏 `safety_check`/`content_safety`/`flagged` 等变体，与 content_filter 用 `includes` 的口径不一致。建议统一为 `/(refusal|guardrail|safety|flagged)/i`。
- **L4** `test/inject-policy.test.mjs:27-48,68-87` — oracle 等价性只断言 `.allowed` 未断言 `.reason`；未覆盖显式空新字段组合（`excludeSessions:[]` 等）与别名冲突（`boost=false` + `post=true`）。建议补齐这三组。
- **L5** `lib/inject-fingerprint.js:30-47` — `assembledText` 只取 `item.text`，忽略 `content`/`value`/`children`。若宿主换字段会误报 empty/miss。建议扩展取值优先级或写明契约。
- **L6** `lib/inject-config.js:89-106` — `writeInjectConfig` 无 try/catch，`editor.edit` 抛异常时不返回 `{ok:false,error}` 契约；测试只覆盖"无 editor"分支。建议包 try/catch 并并入 edit 返回值。

---

## 最值得修的一条

**H2（会话排除不彻底）**：这是唯一一条会真实改变运行时行为、且与"按会话排除"核心功能直接矛盾的缺陷。`withholdPurgeInjection` 已经写好却没接上，而 `identity.js:1048` 的 `keepRawPurge` 逻辑会在注入正文为空时保留旧段。修法明确、影响面小，应优先补接线 + wiring 测试。

> 说明：H1 与 M1 分别是"有意范围边界"和"注释与实现不一致"，前者需你决定是否扩范围，后者可顺手修；M2 需你做设计取舍，未擅自改。

## 修复记录（2026-11-28 10:35，用户「执行」授权 H2 + M1）

- **H2 已修**：
  - `lib/inject-policy.js` — `withholdPurgeInjection` 命中锚点后由"只删 marker 28 字符"改为"丢弃 marker 及其后整段"，堵住 `collectInjectText` 把残留正文捞回的回路。
  - 同文件新增 `scrubWithheldPurgeSections(assembled, {main, post})` 纯函数：按段名（`dsh-purge` / `dsh-purge:post`）整段清空被排除层的段，靠段名而非 marker，避免换正文/零宽扰动漏网。
  - `lib/index.js` `rewriteLiveAssembly` — 调 `rewritePromptAssembly` 前先 scrub；`protocolAllowed` 提到块外复用，不再重复算。
  - 测试：`test/inject-policy.test.mjs` 改 1 条 + 新增 `scrubWithheldPurgeSections` 单测；`test/inject-policy-wiring.test.mjs` 新增 H2 端到端用例（先断言"不清洗时裸段确实复活"证明用例有效，再断言清洗后不复活且宿主人设段保留）。
- **M1 已修**：`lib/index.js` `normalizeConfig` 新增对 `layers.main/boost/post/protocol` 的字符串布尔收敛（与 `BOOLEAN_CONFIG_KEYS` 同口径 `"false"/"0"/"no"/"off"`），未列出的键原样保留；`inject-policy.js:57` 的失实注释一并更正。新增测试覆盖四个键的字符串形态。
- **验证**：`npm test` 552/552 全绿（修前 549）；`npm run contract:check` 105 patches ok；`npm run preset:check` all clear；6 个改动 JS 文件 `node --check` 全过。
- **未改**：H1（范围边界，未有生产入口）、M2（设计权衡待用户定）、M3（需先确认 `dshpg:<hash>` 是否真实出现在注入正文）、M4 与低优先级各条。全部未 commit。

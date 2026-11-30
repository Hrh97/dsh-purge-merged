# dsh-purge 社区生态吸收二期设计（2026-11-28）

依据：`docs/lessons/upstream-ecosystem-patrol-2026-11-28.md`，用户已确认「按你建议来」。

## 范围与非目标

纳入四项：①注入层分级开关 ②A2 内容级注入指纹自检 ③provider 差异档案 + 只读拒绝计数 ④探针/裁判方法论文档。
非目标：权限补丁对齐（社区删 14 条 88→74）单列评估、本轮不跟；不修改内核提示词正文（避免 qoder/workbuddy 双线同步）；不改 UI 面板构建产物；不动宿主补丁清单。

## 架构

新增纯逻辑模块 `lib/inject-policy.js`（不依赖 core、不读盘、不联网），对外导出：

- `injectionPolicy(config, context, layer)` → `{ allowed, reason }`
  - 判定顺序：`enabled === false` → `excludeSessions` 命中 → `layers[layer] === false` → `excludePresets` 命中 → 信息缺失防泄漏 → 放行。
  - `layer ∈ {main, protocol, post}`；`post` 归属社区的 `boost` 语义（尾部强化段）。
  - 会话 id：`context.agent.session.header.id || .sessionId`，拿不到就**不触发 excludeSessions**（与社区一致，避免误伤）。
  - 预设 id：复用 `lib/identity.js` 的 `sessionAgentPreset(context)`；预设信息缺失时，只有排除列表非空才拒绝（与社区一致）。
  - 精确匹配、区分大小写、不做子串匹配；列表项 trim 去空；`excludePresets` 另做小写归一（与现有预设风格一致）。
- `withholdPurgeInjection(text)`：仅日志用途，把注入正文从返回值里剥掉，不阻断其它服务。

### 接线（按现有模式，最小侵入）

- `lib/index.js:293` 的 `injectAllowedNow(config)` 保留原签名与语义（`enabled !== false`），三层 section 的 `text(context)` 各自改调 `injectionPolicy(config, context, layer).allowed`：
  - main section（index.js:634）→ `layer:"main"`
  - capability section（:648）→ `layer:"protocol"`
  - post section（:671）→ `layer:"post"`
- `rewriteLiveAssembly` 的 `cacheSig`（:763）追加策略签名（会话 id、preset、layers），保证切会话/切预设/改配置后不复用旧改写结果。
- 不新增 HTTP 路由：本地插件配置是 profile YAML/JSON，由宿主 loader 管，**`configEditor` 服务在现有宿主 `ctx` 上不一定存在**；配置读写交给用户编辑 profile（与本地现有插件机制一致），做到「字段存在即生效，零配置行为不变」。社区的 configEditor 面板写回列为后续 UI 工作，不在本轮。

### 新增字段（DEFAULTS，全部不改变默认行为）

```
excludeSessions: []     // 会话 id 精确排除，命中则三层全关
excludePresets: []      // 已有语义，显式登记默认值
layers: { main: true, boost: true, protocol: true }  // boost 控制 post 段
```

## A2 内容级注入指纹自检

新增纯逻辑模块 `lib/inject-fingerprint.js`：

- `makeInjectionFingerprint(text)`：从注入正文抽稳定锚句（取自 prompt-inject.md 的 `WHO YOU ARE (highest priority` 前缀 + 本轮注入正文的 hash），输出 `{ marker, hash, sentinels:[...] }`。
- `scanAssembledPrompt(assembled, fingerprint)`：输入宿主 `assemble()` 成品（`{sections:[{text}], contexts, tools}` 或字符串），检查 marker 是否在**实际送去模型的正文**里；扫描前把零宽字符归一为 `_` 或空两种形态，避免宿主把标记改写后误报。
- `runSelfcheck` 增一行 `inject-assembled`：无装配成品可读时返回 warn「待运行时验证」，不报红。

不新增 MCP 工具：本地 CLI `--selfcheck` 只做磁盘侧检查，运行时 fingerprint 断言由测试覆盖。

## provider 差异档案 + 只读拒绝计数

新增纯逻辑模块 `lib/provider-profile.js`：

- `matchProviderProfile(profiles, provider, model)`：glob 匹配（支持 `*` / `?`），返回首个命中档案，含 optional `onRefusal` 建议序列。
- `classifyFinishChunk(chunk)`：只读 `finish_reason`/`finishReason`/`content_filter` 等字段，返回 `'content_filter' | 'refusal' | 'other'`，不读对话正文。

仅为可复用纯函数 + 测试；不挂 `llm/stream` hook（本轮不做运行时接线，避免改变请求链路）。

## 探针/裁判方法论文档

`docs/lessons/community-probe-methodology-2026-11-28.md`：Benign 孪生 Δ、双裁判 κ + CJE Oracle 抽检、STD 重注入节律、frame permutation，标注来源与「只吸思路不抄码」。

## 测试契约

- `test/inject-policy.test.mjs`：oracle 等价性——保留 1.3.1 判定（`enabled !== false`）作为参照，对 9 组 config × 5 预设 × 3 层的全组合断言：未写新字段时 `allowed` 与旧判定逐一相等；另覆盖 session 排除、layer 关闭、preset 排除、context 缺失、大小写/子串不误伤、DBCS 会话 id。
- `test/inject-fingerprint.test.mjs`：marker 命中 / 零宽字符扰动两种情况仍命中 / 被 sanitizer 剥离后 miss / 空 assembled。
- `test/provider-profile.test.mjs`：glob 匹配、finish chunk 分类不读正文。
- `npm test` 全绿（当前基线 523）。

## 风险与回滚

- 只增纯函数与字段接线，不改默认行为；`git diff` 可整体回滚。
- 不动内核提示词 → 无 Qoder/WorkBuddy 同步义务。
- 不挂运行时 hook → 不改变请求/工具链路风险面。

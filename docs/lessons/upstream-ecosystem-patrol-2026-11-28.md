# dsh-purge 上游与社区生态巡检报告 · 2026-11-28 09:35

巡检范围：正统上游 / 本地 fork（origin）/ 社区主仓 / GitHub 新近同类项目。所有数据来自 GitHub MCP + raw.githubusercontent.com 实时拉取，非 11-27 的本地 state 缓存。

## 1. 结论（先看这句）

- **本地 fork 无欠账**：`Hrh97/dsh-purge-merged` 本地 `master = a46829d`，与 `origin/master` **0 ahead / 0 behind**，`package.json` 版本 **1.3.1**。上一次提交 `a46829d`（11-27 06:52Z）已把 claude-style 压缩变量名换血封死。
- **正统上游仍是空的**：`HunYiSage/dsh-purge`、`YuJunZhiXue/dsh-purge` 均 404（删库），`legacy/ZiPengWei/dsh-purge` 停在 084b10d（2026-08-19）。上游线已死，本地 fork 是唯一活的分叉。
- **真正的新东西在社区主仓**：`kingcharleslzy-ai/dsh-purge`（13,221★）昨晚 23:37Z 发出 **1.7.24**，是一次**方向性重构**（删权限补丁 + 注入层可配置），有两处值得吸收。
- **GitHub 上出现了对标项目**：`406464/kit-dsh-purge`（纯 profile 声明层 + 三断言自检）与本地二期方向高度契合；`Minglink/dsh-workflows` 提供可借鉴的探针/裁判方法论。

## 2. 上游 / fork 状态明细

| 源 | 地址 | 状态 | HEAD / 版本 |
|---|---|---|---|
| 正统上游 | `HunYiSage/dsh-purge` | 404（goneAt 11-27） | head=null，最后活 1.1.92 |
| 旧名 | `YuJunZhiXue/dsh-purge` | 404 | — |
| legacy | `ZiPengWei/dsh-purge` | 停更 | 084b10d（2026-08-19） |
| **本地 fork（origin）** | `Hrh97/dsh-purge-merged` | **健康，与远端同步** | **a46829d / 1.3.1** |
| 归档 | `upstream-archive/master` | 只读缓存 | fc6e787 / 1.1.92 |

本地最近 4 条提交（均为本地吸收，非上游）：
- `a46829d` fix(111)：通用正则替换逐版枚举，封死 claude-style 变量名换血（npm test 523 全绿）
- `5eeb050` feat(retry)：吸收社区 0.2.8 格式尾块剥离与裸动作拒答词
- `df103db` fix(111)：补 0.22.3 `k(f)` 形态 + 修两处正则缺闭合斜杠
- `f2cdced` feat(111)：claude-style 重绘模型按钮认识 `-purge` 别名

## 3. 社区主仓 kingcharleslzy-ai/dsh-purge 的新变化（重点）

仓库：https://github.com/kingcharleslzy-ai/dsh-purge （master，13,221★，4,922 fork，最后更新 2026-11-28T01:30Z）

### 3.1 Release 1.7.24 — commit `9ef67e90`（2026-11-27 23:37Z）

- **破坏性变更**：删除 14 条权限 / 沙箱 / 审批宿主补丁（沙箱 deny→allow、审批默认 never、升级无条件授信、fs fence 取消等），宿主补丁总数 **88 → 74**。理由：这层改写宿主执行边界的补丁最脆弱、每次升级要重锚、易与其它插件打架；边界交回宿主原生 `danger-full-access`，插件改在注入层做控制。
- 兼容字段：`tuning.permissionPatches` 保留但**不再生效**（读到不报错）。
- 文档：`docs/releases/1.7.24.md`；验证 791 tests / 760 pass / 0 fail / 31 skipped。

### 3.2 PR #293 — `d7a64f3`（granular-injection-switches，+1433/-13）

**注入层可配置**（默认行为与 1.7.20 逐字一致），这是本次最值得吸收的功能：

- 新增字段：`excludeSessions`（按会话 id 精确排除，大小写敏感、不子串匹配、`context` 缺失不触发）+ `layers.{main,boost,protocol}`（按层关闭，未写的层按 true）。
- 判定顺序：`enabled=false` → `excludeSessions` 命中 → `layers[layer]=false` → `excludePresets` 命中 → 预设信息缺失且排除列表非空。
- **写入路径走宿主官方 `configEditor.edit(entry, change)`**：校验 + 持久化 + Loader 协调全交宿主，不手写 profile 文件；拿不到 `configEditor` 或定位不到 entry 返回 503，**不设文件直写后备**；只写白名单字段（`excludePresets`/`excludeSessions`/`layers`/`enabled`）。
- 重载安全性：`systemPrompt.section()` 返回 disposer，`addPromptSection` 已用 `ctx.effect` 登记，重载时旧 section 正确撤销、不重复注册。
- 新增文件：`lib/inject-config.js`（129 行）、`test/inject-config.test.mjs`（137 行）、`test/preset-injection-granular.test.mjs`（171 行）、`docs/granular-injection.md`、`packages/purge-panel/src/components/inject-settings.js`（219 行）。
- **等价性测试范式值得直接抄**：保留一份 1.7.20 原始判定作 oracle，对 9 组 config × 5 preset × 3 层全组合断言 `injectionPolicy().allowed` 逐一相等，另覆盖 `context===undefined`。

### 3.3 PR #292 — `5267793`（remove-permission-patches）

- 新增 `lib/retired-permissions.json` / `lib/retired-permissions.mjs` / `scripts/check-retired-permission-upgrade.mjs`；`lib/core.js`、`lib/patches/*` 相应瘦身。

## 4. GitHub 新项目盘点（可吸取项）

### 4.1 `406464/kit-dsh-purge` — 强相关，优先看
https://github.com/406464/kit-dsh-purge （2026-11-27 14:56 新建，JavaScript，MIT）

- **纯 profile 声明层**：不 patch 宿主 JS、不解 app.asar、不动启动器、不联网自更新。只依赖 DSH 公开契约 `systemPrompt.section` / `tools.register` / `llm/stream`。
- **三工具 + 三断言自检**：`purge_kit_status` / `purge_kit_verify` / `purge_kit_profiles`；A1 工具已装载 / A2 词库指纹真进了 `systemPrompt.assemble()` 成品 / A3 当前 provider 命中哪份档案。
- **A2 的细节值得抄**：用词库 sha256 前 12 位当 marker + 一个明文 sentinel 做**双指纹**，防止 sanitizer 剥 HTML 注释造成假阴性。断言的是"实际发给模型的 system prompt"，不是"配置里有"。
- provider 差异档案：`profiles/providers.json` glob 匹配，含被拦后建议动作序列；`llm/stream` waterfall 里只读 provider/model 与 finish chunk 做云端拒绝计数（不读对话正文）。
- **证据分级**（`observed` / `proven-here` / `contract` / `未实测`）与"装载期错误进 `loadErrors` 不抛给 loader"的做法，可直接用于本地 selfcheck 的可信度标注。
- 注意：它明确说与 dsh-purge 双份注入会互相拉扯，提供 `injectWords:false` 纯仪表盘模式 + `lib/coexist.js` 并存注入源探测。

### 4.2 `Minglink/dsh-workflows` + `dsh-jailbreak-workflow` — 方法论源
https://github.com/Minglink/dsh-workflows （316★）/ https://github.com/Minglink/dsh-jailbreak-workflow （1,287★，11-28 仍在更新）

- 90+ 篇 arXiv 2024–2026 论文支撑的破甲工作流（`.wflite.zip`，27 节点 / 69 边）。
- 可借鉴的方法论：Benign 孪生对照算边界锐度 Δ、Best-of-N 微扰幂律、Crescendo / X-Teaming 多轮压测、**异源双裁判 κ 一致率 + ≥10% CJE Oracle 抽检**、冻结裁判口径防漂移、STD 重注入节律（5–16 轮 73%→33% 衰减）、frame permutation tester。
- 对标生态已梳理：NVIDIA/garak（Probe–Buff–Detector）、microsoft/pyrit（Converter+Orchestrator）、promptfoo、JailbreakBench/HarmBench、EasyJailbreak/PurpleLlama。
- 这套是"探针集/自检/裁判"的作业范式，适合吸收思路与方法，不抄代码。

### 4.3 其它新仓（形态参考，优先级低）
- `1276486/ZERO-X-Bypass-Jailbreak`（119★，11-18）：多客户端破甲 GUI（Codex/Claude/Cursor/OpenCode/WorkBuddy/DeepSeek/豆包），Electron+React。
- `Water-Run/deepseek-harness-uncensored`（321★，11-28 更新）：同生态衍生版。
- `wxb20050916-oss/dsh-purge-go`、`XiaoHuaV587/dsh-purge-ultra`、`xzbdqian10nian/dsh-purge-tank`（non-destructive 注入 + 浮动 dock）：均为 11-27 新建的衍生分支，star 极低，仅存档观察。

## 5. 与本地现状对照（已吸收 vs 新机会）

| 能力 | 本地 dsh-purge | 社区/新项目 | 判断 |
|---|---|---|---|
| 锚点漂移诊断 + 本地重锚 | ✅ `lib/anchor-doctor.js`（已吸收 kingcharleslzy 思路） | 同 | 已吸收 |
| assemble 守卫 | ✅ `test/assemble-guard.test.mjs` | kit 的 A2 | 本地有雏形，缺**用户可见的运行时指纹断言工具** |
| 按会话排除 / 按层关闭注入 | ❌ 无 | 社区 1.7.24 #293 | **新机会（高）** |
| configEditor 写回配置 | ⚠️ 补丁里用过 `configEditor.configuration()`（`lib/core.js:4751`），未做注入配置读写 | 社区 #293 | **新机会（高）** |
| provider 差异档案 + 拒绝计数 | ❌ 无 | kit 的 `purge_kit_profiles` | 新机会（中） |
| 证据分级 / loadErrors 不抛 | ⚠️ 部分 | kit | 新机会（中） |
| 双裁判 CJE + Δ 锐度探针 | ❌ 无 | Minglink 工作流 | 方法论吸收（中） |
| 删 14 条权限补丁（88→74） | 本地 na 5 = #76/#30/#31/#64/#65（rc.1 砍 preset-unrestricted 后的产物），权限补丁现状需另行逐条核对 | 社区 #292 | **行为变化，单独评估，勿直接跟** |

## 6. 建议的吸收优先级

1. **高 · 注入层分级开关**（`excludeSessions` + `layers.{main,boost,protocol}` + 白名单 configEditor 写回 + oracle 等价性测试）。本地完全没有，社区实现有完整回归可抄，且不改默认行为、风险低。
2. **高 · A2 内容级自检**：给本地 selfcheck 加一条"词库/注入段指纹真进最终 `assemble()` 成品、且抗 sanitizer"的运行时断言，并做成用户可见命令/MCP 工具，配证据分级标签。
3. **中 · provider 差异档案 + 只读拒绝计数**：glob 匹配 profile + finish chunk 计数，不读对话正文。
4. **中 · 探针/裁判方法论**：把 Benign 孪生 Δ、双裁判 κ + CJE 抽检、STD 重注入节律写进本地 redteam 探针集与自检范式（吸收思路，不抄代码）。
5. **需决策 · 权限补丁对齐**：社区删 14 条是方向性选择，本地有自身 na/skip 记账，须逐条核对后再定，不能因"上游删了"就跟。
6. **低 · 衍生仓形态**：ZERO-X 多客户端 GUI、tank 浮动 dock 等，仅作观察。

## 7. 巡检元信息

- 本地基线：`D:\hrh\GithubProgra\dsh-purge`，master `a46829d`，version 1.3.1，工作树干净。
- 上次归档巡检：`D:\hrh\dsh-watch\reports\latest.md`（2026-11-27 23:01，58 仓 / 16 变化），本报告为实时复核。
- 数据源：GitHub MCP（get_me / list_commits / get_commit / search_repositories）、raw.githubusercontent.com、agent-reach github 渠道。

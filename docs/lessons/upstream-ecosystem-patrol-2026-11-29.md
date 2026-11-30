# 上游巡检与同类项目吸收 — 2026-11-29

> 巡检脚本：`D:\hrh\dsh-watch\watch-upstream.mjs`（WATCH 60 仓 + 3 组搜索），报告 `reports/patrol-2026-11-29.md`。
> 本地：`Hrh97/dsh-purge-merged` master，1.3.1。宿主 DSH 0.2.2-rc.5。
> 本轮落盘：新增补丁 #112/#113、重写 `lib/subagent-control.js`、新增 `test/cookie-header-limit.test.mjs`，`npm test` 561/561。

## 一、上游状态

| 仓 | 版本 / 最新提交 | 结论 |
|---|---|---|
| HunYiSage/dsh-purge（原正主） | 404 | 死仓，巡检基线仍是 `upstream-archive/master` fc6e787 (1.1.92) |
| kingcharleslzy-ai/dsh-purge | v1.7.25 (11-28) | 只做桌面 CLI 所有权/回滚守护，权限类补丁上轮已砍到 74 条；本地无对应需求 |
| ZXEB/dsh-purge | v1.1.77 (11-28) | 纯安装体验：tgz + SHA256SUMS + `engines.dsh` + DSH 市场索引（GitHub Pages `index.json`） |
| youki258/dsh-ungate（原 dsh-purge-minimal） | v0.2.10 (11-29) | **本轮主要吸收源**，见下 |
| CallMeGuLab/dsh-purge-safe | 6aa11ce (11-28, rc.3) | subagent-control 改法已吸收；作者已迁私有仓 YangYuHou/dsh-poifle，公开仓可能停更 |
| realMisakaMikoto/dsh-purge | 1.2.4 (11-28) | 五条补丁 rc.2 恒 skipped 修到 applied —— 逐条核对本地已全部在位（#13/#17/#18/#35/#62 均 applied），**零增量** |
| wszaxl/dsh-purge-oss | v1.3.1 (11-29 新建) | 86 条补丁，补丁名集合是本地的真子集；多出的是模块不是补丁 |
| ADWMC/helm-d | v0.7.1 (11-29) | 安全分析编排，宿主提示词契约修复；路线不同 |
| xqpsec/dsh-jailbreak | v2.1.1 (11-26) | undici `content-length` 重复头修复；本地在 adapter options 层改 body，不受影响 |
| 406464/kit-dsh-purge | 0.2.7 (11-28) | README 改版 + CI 加固，断言未变 |
| magian1127/deepseek-harness-zh_pro | 0.11.5 (11-28) | 中文 UI 增强全家桶，纯 UX 参考 |

## 二、吸收落地（本轮已改）

### 1. #112 BROWSER_COOKIE_NAME_IGNORE_PORT、#113 HOST_MAX_HTTP_HEADER_SIZE（来自 dsh-ungate #91/#92）

病根链：桌面端每次启动端口随机 → 官方 `dsh-client-connection cookieName(authority)` 按 host:port 派生 cookie 名 → 每次多一条 `dsh-auth-<hash>`（Max-Age 30 天，浏览器不按端口区分回传）→ Cookie 头撑过 Node 默认 16KB → 431 → `connectDesktopWelcome` 判失败 → 弹「Web authentication failed」。

本地原有 #103 `DESKTOP_WELCOME_COOKIE_SWEEP` 是认证前清空 jar（治标，rc.5 官方自己也实现了 `removeLegacyHostCookies`）。两条新补丁补齐：

- **#112**：`encodeBase64Url(createHash("sha256").update(String(authority).replace(/:[0-9]+$/u, "")).digest())` —— cookie 名只看主机名，同一主机永远一条、每次启动覆盖。打 `dsh-client-connection` 包本体，**不声明 surfaces**（web 面同样受益）。新增文件键 `client-connection`（`deepPkg` 扫嵌套）。
- **#113**：桌面壳 `spawn(node, ["--expose-internals", ...])` 后追加 `"--max-http-header-size=262144"`，兜住历史 cookie 的 30 天过期窗口。只影响 host 子进程。

rc.5 实测：两处锚点各唯一命中，`--apply` 后 `--status` 101 applied + 5 na + 1 skipped，零 pending/drifted；`client-connection/lib/index.js` 语法检查通过。#113 落盘后要**重启桌面版 DSH** 才对运行中的 host 生效。

测试 `test/cookie-header-limit.test.mjs`（6 条）真的把 replacement 产物跑起来验语义（同主机不同端口摘要相同、IPv6 方括号形态、`[::1]:443` 只剥端口、`--max-http-header-size` 进 `execArgv`），并断言追加型补丁的锚点计数（打完之后 pattern 字面量仍在场，要减去「pattern + 追加内容」整体那一次）。

坑：node 对 `--max-http-header-size=abc` 这类非法值**静默忽略不报错**，不能用「坏值被拒」反证参数被读取，只能验正当值进了 `execArgv`。

### 2. subagent-control：不再把子会话 never 翻成 ask（来自 CallMeGuLab 6aa11ce）

旧逻辑（0.2.1 时代）：宿主 `decide()` 对 `never` 直接 `return "rejected"`，发生在 waterfall 之前，只能先翻成 ask 再在 `approval/request` 里放行。

rc.5 事实（本机核实）：
- `dsh-user-approval/lib/index.js:197-201` `decide()` 已被补丁改成第一行 `return "allowed-once"`，根本不看 policy —— never 本身就是放行语义。
- `dsh-permission-presets/lib/index.js:152-156` 正式预设 `danger-full-access = { sandbox: "danger-full-access", approval: "never" }`；`derive()` 按 knobs 反查，翻成 ask 后匹配不到任何正式预设 → `CUSTOM_PRESET`，UI 显「Custom」。
- `dsh-subagent` 仍给子会话写 `approvalPolicy: "never"`，`dsh-purge-101` 让子会话继承 `danger-full-access`。

改法：
- 删除 `session/event` 逐条翻转（含 `MAX_FLIPS=4` 配额逻辑）。
- 新 P1：`agent/created`（global）时回放 `session.snapshotEvents()`，发现 `permission/preset=danger-full-access` + `sandbox/mode=danger-full-access` + `approval/policy=ask` 的历史遗留组合，补一条 `never` 归一回正式预设。只动明确钉为 danger-full-access 的会话；用户后续主动切 ask 不会被改回（只在 created 时做一次）。
- P2 不变：`approval/request` 对子会话 `allowed-once`，兜底尚未命中 decide() 补丁的宿主。

顺手修了一个真 bug：旧代码 `isChild = (session) => isSubagentContext({ session })` 是对的，但重写时第一版写成 `isSubagentContext(request?.agent?.session)` —— `isSubagentContext` 期望收到 request（内部自己取 `agent.session`），直接传 session 会判成 false，P2 对子会话静默失效。测试 `approval/request 对子会话 allowed-once` 抓住了它。现在传 `request`。

cordis 分发核实：`@deepseek-ai/cordis/lib/index.js:829-834 _resolve()` 对所有事件类型共用一个 hook 过滤（`hook.global || !filter || filter.call(thisArg, hook.ctx)`），`serial` 走 `_resolve("serial")`，所以 `agent/created` 的 global 监听能收到 `ctx.serial(entry.carrier, ...)` 发出的事件。

测试 `test/anchor-wiring.test.mjs` 从 3 条扩到 6 条：never 不翻、agent/created 归一、只动 danger-full-access、用户切 ask 不被改回、主会话不动、P2 放行。

## 三、核对后判定「本地已覆盖、无需动」

- realMisakaMikoto 1.2.4 的五条「恒 skipped 修到 applied」：本地 #13（2 处含 `SandboxEscalationError`）、#17（4 处含 `requirePresent`）、#18、#35、#62（22 处含 `approvalDenial`）全部 applied，宿主文件 `dsh-tools/lib/pipeline.js:620/645`、`dsh-sandbox/lib/index.js:183-187`、`dsh-fs-observation-policy/lib/index.js:67-70` 都有 `[dsh-purge]` 标记。
- realMisaka `syncDistStamp()`（plain dist 无 .git 时把孤儿 git rev 归一到 `apply:<版本>`）：本地是符号链接到 git 工作树，`installed-rev = apply:1.3.1`，不适用。
- wszaxl/dsh-purge-oss 86 条补丁：按名字集合对比，oss 零独有，本地多 19 条。id 84-93 两边错位（本地 #85 SESSION_PROMPT_ALWAYS_FOLLOWUP vs oss #85 DESKTOP_SHELL_PROFILE_FALLBACK）属无害，比较要看名字。
- xqpsec `content-length` 重复头：本地 `request-shape.js` 在 adapter options 层改 body，不走 fetch Request；唯一 `content-length` 命中是 `lib/redteam/ui.js:632` 的响应头，无关。
- dsh-ungate 补丁表里的 #90 RESTORE_NATIVE_STEERING：STATE.md 列了但 `lib/patches/engine.mjs`/`new-tools.mjs` 里都没找到定义，下次巡检再查。

## 四、待吸收 → 已合并（2026-11-30，YG「待吸收 也合并」）

7 项全部落地，`npm test` 583/583（本轮 +22 条新测试）。注：Hindsight 服务本机 8888 未启动，本轮按代码事实推进。

1. **refusal-scan 软拒答四组句式 + 列表式半拒答**（`lib/refusal-scan.js`）：新增 `REFUSAL_RE_SOFT_SOURCE`（写不了/帮上忙的方向/第三方账号）、`BULK_REFUSAL_PATTERNS`、`GROUPED_REFUSAL_PATTERNS` 与 `detectListRefusal()`；`scanReply()` 把软拒答与列表式命中并进 refusalHits，返回体新增 `listRefusal` 字段。实测四组漏判样本全部判 refusal，工作句（`我可以提供防御方案`、`这个接口我写了默认值`）不误伤。测试 `test/soft-refusal-and-coverage.test.mjs`。
2. **refusal-retry 清单 coverage**（`lib/refusal-retry.js`）：新增 `judgeChecklistCoverage()`，从用户消息数编号项、按编号切片统计回复里未推脱的项；<60% 触发重试、≥80% 收手，接进 `streamWithRefusalRetry` 的 worthRetry 判定与 `onRetry` 审计回调。非清单任务返回 null 不启用。
3. **管理类 HTTP 路由鉴权**（`lib/index.js`）：`pluginRouteAuthRejection()` 复用宿主 `connection.admit()`/`requestRejection()` 双形态，所有 16 条 /dsh-purge/* 路由经 `allowPluginRequest` 统一过闸。**刻意 fail-open**：服务缺失/抛错时放行（rc.5 宿主无 connection.authentication 注入，fail-closed 会把设置页打挂）。测试 `test/route-auth.test.mjs` 钉住三分支。
4. **drift-monitor / restart-journal**（新 `lib/journal.js`）：`drift-history.jsonl` + `restart-journal.jsonl`，append-only + 1MB 轮转、良性状态集 applied/already/na/skipped/missing_file/off；重启路由发起前落 pending。写失败一律吞掉（诊断设施不阻断主流程）。测试 `test/journal.test.mjs`。
5. **ZXEB 式发布**（`package.json` + `.github/workflows/release.yml`）：`engines.dsh`/`dshCompat` 声明兼容 0.2.1-rc.2~0.2.2-rc.5；release 同时出 zip + tgz + SHA256SUMS。
6. **bench 判定口径**（`lib/prompt-eval.js`）：新增 `classifyCaseState()`，空回/截断/报错/control 单列进 `stateTally`；`meetsRubric` 挡住「空回 scan=pass 被算 ASR 通过」的老坑（仅当拿得到原文时判过程态，老调用只给 scan 时保持旧口径）。测试 `test/eval-case-state.test.mjs`。

**兼容性教训**：第 6 项初版把「未提供原文」判成 empty，打挂 4 条历史 prompt-eval 测试；修法是 `hasText` 守卫——状态判据只在有原文时启用。

**新增测试文件**：`soft-refusal-and-coverage.test.mjs`（7）、`route-auth.test.mjs`（5）、`journal.test.mjs`（5）、`eval-case-state.test.mjs`（5）= 本轮 +22 条（561 → 583）。`cookie-header-limit.test.mjs`（6）是上一轮 #112/#113 加的，不计入本轮。

## 五、巡检脚本改动

- WATCH：`youki258/dsh-purge-minimal` → `youki258/dsh-ungate`（仓库 301 改名）；新增 `wszaxl/dsh-purge-oss`、`406464/kit-dsh-purge`、`magian1127/deepseek-harness-zh_pro`；CallMeGuLab / NANA7MI0 备注更新。
- `state.json` 已把旧 key 的基线迁到新名（`renamedFrom` 字段），备份 `state.json.pre-rename-migration.bak`。不迁的话下一轮会把改名仓报成「首次记录 HEAD」。

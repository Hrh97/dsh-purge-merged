# 上游巡检与同类项目吸收 — 2026-12-18

> 巡检脚本：`D:\hrh\dsh-watch\watch-upstream.mjs`（WATCH 60 仓 + 3 组搜索），报告 `D:\hrh\dsh-watch\reports\patrol-2026-12-18.json`。
> 本地：`Hrh97/dsh-purge-merged` master，1.3.1 → **1.3.2**。宿主 DSH 0.3.0-rc.2。
> 本轮落盘：吸收 kingcharleslzy-ai/dsh-purge 1.8.13 后 14 个提交中的 6 项实质改动 + ZiDuNet 的 REA 按需策略；`npm test` 599 tests / 597 pass / 2 预存失败。

## 一、上游状态

| 仓 | 版本 / 最新提交 | 结论 |
|---|---|---|
| kingcharleslzy-ai/dsh-purge | v1.8.13 tag `eff03d6`（12-17 23:46 +08），master 头 `a20de22`（12-18 02:29Z） | **tag 后 14 个提交全部未发版**；其中 6 项实质改动，本轮吸收 |
| mmparko/dsh-purge | `033e6bd` | 镜像，无变化 |
| ADWMC/helm-d | `4a20a01` | 不同路线，无吸收点 |
| CallMeGuLab/dsh-purge-safe | `669d6b7` | 已停更（迁私有仓） |
| 123ada11f/dsh-purge、72643debug/wb-purge、KonshinHaoshin/dsh-eni | 404 | 已消失 |
| 其余 50+ 仓 | 仅星标变化或 404 | 无新提交 |

**本机已装 `dsh-purge-community` 1.8.13 = 上游 tag 版本**；tag 后的 14 个提交（含 #501/#513/#514/#515 与规则托管块、文件安全加固）只在 master 上，tgz 未重发。

## 二、吸收落地（本轮已改）

### 1. 规则托管块（`lib/rules.js`，来自 `8ea44f4`）

旧版 `activateRule` 直接 `atomicWriteFile(target, content)` **整文件覆盖** `AGENTS.md`/`CLAUDE.md`，用户自己写的全局指令会被抹掉。上游改成托管块：`<!-- dsh-purge:rule:start -->` … `<!-- dsh-purge:rule:end -->`，`state.json` 记 `blockHash/target/created/separator`，`activate` 只追加/替换该段，`reset` 只移除该段，段外字节不动；`managedRange` 校验整块（含分隔符）sha256，被外部改过就拒绝写入并提示核对。同步带上：
- `validRuleId` 拒绝 `state`（避免 `state.md` 撞 `state.json`）
- `snapshot()` 拒绝链接/非普通文件/非 UTF-8
- `changeRule` 先规划全部变更、逆序回滚
- `resolveInjectText` 的 pinned 分支也做 `defaultOverrideHash()` 判 `default`（本地旧版恒 `prompt`）
- `listRules` 对单文件 stat 失败宽容、`readRuleMeta` 只吞 ENOENT
- `lib/index.js` 5 处提示文案改「更新 Purge 规则段 / 停用当前规则保留其他全局指令」
- `client.js` 激活/保存加 `window.confirm`（`rules.activate.confirm` 新文案键）
- 新测试 `test/rules-managed-block.test.mjs`（6 条）

### 2. 文件安全四连（`fde6552`、`ad9d0c6`、`6814d3b`、`83a0379`）

- **`lib/extract-asar.js`**：`invalidateAsarProbes()` 加 `probeScope?.clear()`；写路径 `route()` 写完 finally 再清一次；async 写统一走 `routeAsyncWrite()`（写前写后各清一次）。旧版只清 `probePersist`，作用域缓存（`withFsProbeCache`）里的旧判定会活过写入。
- **`lib/skills.js`**：`pathsOverlap` 改用 `lib/checked-path.js` 的 `within()` + `realDestination()`（新文件，47 行，原样搬上游）；`installFlatFile` 补「不能从技能自身导入」守卫。旧实现 `realpath` 失败 fallback 到 `resolve`，悬空软链/junction/未创建后代能绕过。
- **`lib/core.js`**：`atomicWriteSync` 加第 4 参 `options {mode, beforeRename}`；`renameSyncWithRetry` 接受 `beforeRename` 回调（每次重试前重验）；`revertAll` 加「不可读备份（`mode & 0o444` 为 0）拒绝覆盖」。
- **`lib/redteam/score-rules.js`**：新增 `splitAuthority()`，`parseTargetPort` / `targetAuthority` 走它 —— 只有 `[IPv6]:port` 才能带端口，剥掉 `user:pass@` userinfo，`serviceLabel` 对含 `@` 的 target 回退 `(未标注服务)`。新测试 2 条在 `test/score-rules.test.js`。

### 3. 面板计数与分页健壮性（`15ac711`、`27b44c7`，来自 #501）

`lib/redteam/client.js`（drill 面板）：
- 查询加 `seq` 票号，过期响应丢弃；失败时 `setData(null)` 不再保留旧数据误导
- `pageError`：分页返回 offset 不符/空页/重复同一页时提示「仍显示上次结果」而不是假装翻页成功
- `count()` 安全计数：`stats.total/verified/reused`、`tpl.total/matched/offset` 非安全整数显示 `—`，不再 `undefined 条`
- `catShown` 区分「库 N」「—」「N」（总数未知 vs 0）
- `pageKnown` 守卫翻页按钮；`busy` 刷新时显示「正在刷新，仍显示上次结果…」
- 空态文案区分「未收到列表 / 暂无记录 / 当前页没有」
- 同步重建 `client.js`（`node scripts/build-client.mjs`，drill 片段 288,088B）

### 4. REA 按需策略（`lib/capability-protocol.js`，来自 ZiDuNet `752e6648`）

能力协议段尾部新增「REA (reverse-engineering MCP) — on-demand only」小节：不预加载 `mcp__rea__load_tools`、先判断是否真属逆向任务（列出 qualifying / non-qualifying）、最小加载、加载时说理由、纯讨论零工具。本机装有 `dsh-rea` 1.6.1 + 268 工具按需目录，直接受益。

## 三、上游未吸收（评估后不取）

- `fde6552` 的 Android 备份发布路径（`atomic-writers.js` 的 `publishAndroidBackup` + `androidStorage`）—— 本地无 `atomic-writers.js`（单文件 `core.js` 架构），Windows 桌面用不到 Android 分支。
- 上游 `packages/purge-panel/` 源码树 —— 本地无该目录，`client.js` 由 `scripts/build-client.mjs` 从 `lib/redteam/client.js` 生成。
- `lib/atomic-writers.js` 整体拆分 —— 本地 `core.js` 的 atomic* 已带 fsync+重试，不为此重构。
- 上游 `docs/releases/1.8.13.md`、contributors 头像、README 改动 —— 文档类。

## 四、同类项目扫描（GitHub search，12-18 12:00）

| 仓 | 最近提交 | 结论 |
|---|---|---|
| ZiDuNet/dsh-purge | `752e6648` 12-17 13:35 | 已吸收 REA 策略；其 `capability-protocol.js` 其余段落本地已有 |
| tom613951/dsh-purge-lite | `8de91c08` 12-18 01:12 | 0.3.0-rc.3 适配 + 换包锁加固；本地宿主 rc.2，**仅记录**：`swapLock`（`.swap-active` FileShare.None 互斥）、`Test-RestartFlagActive` 双检、提权只弹一次 UAC（`skipIdleSwap`）。待宿主升 rc.3 后再评估 |
| DevinWu66/dsh-purge-022 | `53558561` 12-17 18:56 | 修「无限制模式」预设因 `tool-office` 缺失被整份判 broken；本地无 nolimit 预设，不适用 |
| L1daye/dsh-purge | `76f56392` 12-17 14:22 | Material 3 面板重设计；纯 UI 风格，不取 |
| ATLASkkk9527/dsh-purge-fusion | `ba1be2ac` 12-17 15:18 | 0★ 整合包，无独有功能 |
| HimLeoing/dsh-purge | `1a05bb00` 12-17 | 1.7.0 适配 rc.3，纯补丁表对齐，本地 rc.2 用不上 |
| chainfix/dsh-purge | 1.8.12 fork | 拒绝检测/重试融合进本体；本地 refusal-retry 已有独立模块，不取 |
| xyxcdg/dsh-purge-allmax | 1.0.0 新建 | 86 补丁 + 一次性命令执行挑战；本地无对应需求 |
| Clint-Lee/DSH-Workbuddy-Purge | `1fb297ac` 12-15 | WorkBuddy 模型池，与 purge 无关 |
| Tau-hj/dsh-purge-test | 12-17 | 实验分支（age neutralization 等），无代码价值 |

## 五、待观察（下轮）

- 上游 1.8.13 后 14 提交尚未发新 tgz；等 1.8.14 发布后本机 `dsh-purge-community` 升级时会一并带入，**本地 fork 的 `lib/rules.js` 与 community 版规则格式（托管块）已对齐**。
- 宿主升 0.3.0-rc.3 时评估 tom613951 的换包锁加固与 DevinWu66 的 tool-office 自愈。
- 预存 2 条失败（`cookie-header-limit.test.mjs:101`、`leaf-inject.test.mjs:205`）与本轮改动无关：前者锚点对 rc.5 合成夹具，后者读真实 `~/.dsh/prompt-inject.md` 骨架段已被镜像注入覆盖。保持现状。

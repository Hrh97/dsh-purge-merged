# dsh-purge 上游巡检 + 同类项目吸收调研（2026-12-17 09:00）

## 一、上游状态（kingcharleslzy-ai/dsh-purge）

- **本机已装 community 1.8.11 = 上游最新**。master 头 `5e05c79`（Release 1.8.11，2026-12-16 14:36Z 发布 tgz+SHA256SUMS），v1.8.11 之后 **零新提交**；本机磁盘 package.json、pkgs hash、`checkUpdate() hasUpdate:false` 三重确认。
- v1.8.11 内容：profile 级 pause/resume（maintenance/full-pause 分支合入 #484）、in-turn bundle 切换不再重建 agent loop（#479）、attachment/tool/auxiliary turn 直传不重发（#469）、Windows installer 退出码先解释再记录（#473）。
- 仓库热度：19,287 stars / 6,009 forks / 39 open issues，pushed_at 12-16 14:32。
- 开放 issue 方向：#480（DS v4.1 flash 适配呼声）、#150（按会话/工作区粒度开关 purge）、#460（解包不完整）、#366（WMI handoff 提前退出）。

## 二、同类项目扫描结论（GitHub，2026-12-17）

生态规模：topic:dsh 2,262 仓库；dsh-purge 直接同赛道 fork 线 2 条。

### A. 值得吸收（与 community 1.8.11 互补，按价值排序）

| # | 来源 | 内容 | 价值判断 | 整合形态 |
|---|---|---|---|---|
| 1 | [ZiDuNet/dsh-purge](https://github.com/ZiDuNet/dsh-purge)（⭐122，12-15 仍更新）`lib/redteam/kb-import.js` | ExploitDB 全量一键入库（files_exploits.csv → SQLite FTS5，实测 46,709 条 1 秒、幂等）+ 本机 nuclei 模板批量转条目 | **高**：本机 community 有 `redteam_poc_*` 6 工具 + store-core poc 表，但**无批量导入管道**，空库只能手工回填 | kb-import.js 自称零第三方依赖（child_process + CSV 状态机），可平移；面板 3 个 op（kbStatus/kbImportExploitdb/kbImportNuclei）需在 community 的 dispatch 补 |
| 2 | [yaklang/hack-skills](https://github.com/yaklang/hack-skills)（MIT，103 攻击 playbook）+ yak-skills（12） | 每技能 SKILL.md+SCENARIOS/TRICKS，「只讲基础模型不会的招」 | **高**：本机 community `skills/redteam/` 仅 23 个技能，无 hack-skills/yak-skills | 纯 .md 技能，直接拷入 `skills/redteam/`（或按 ZiDuNet 的索引技能法加 3 个 index），不动代码 |
| 3 | ZiDuNet 三件套：镜像注入段（`dsh-purge-mirror` 独立标记精简纪律段）+ 自证口令（「破甲自检」→固定回复）+ AES-256-GCM 出厂槽重封（sealSlot） | 解决两个真实痛点：宿主升级/回写冲掉 prompt-inject.md；长对话注意力稀释主注入块 | **中**：本机 prompt-inject.md 确有托管回写问题（AGENTS.md 记载）；community lib 里 grep `dsh-purge-mirror|破甲自检` 零命中=无此能力 | 需移植+适配 community 的 section 注册机制；出厂槽重封改动深，先只上镜像段+口令 |
| 4 | [MDX-Tom/gpt-instruct](https://github.com/MDX-Tom/gpt-instruct)（⭐11k） | Codex 破甲提示词+对抗测试包 | **中**：喂给 purge 自检/probe 做对抗验证，检验注入健壮性 | 测试集引用，不合码 |
| 5 | 上游 issue #150（按会话/工作区开关 purge） | 需求方向 | **观察**：等上游实现 | — |

### B. 不吸收 / 仅备查

| 来源 | 原因 |
|---|---|
| [feeling6667/dsh-purge-pro](https://github.com/feeling6667/dsh-purge-pro)（⭐7） | 基线停在 0.2.1-rc.2 时代，11-25 后未动，落后 community 两代 |
| mmparko/dsh-purge（⭐3.3k 镜像，100 历史 tag） | 考古用 |
| z91772524-ai/pojia-next-mac（⭐117） | macOS 专用，本机 Windows |
| [shenwei322/dsh-purge-ports](https://github.com/shenwei322/dsh-purge-ports) | WorkBuddy/ZCode 端口包；本机 WorkBuddy 走 workbuddy-purge.mjs 直打，不缺 |
| dsh-session-firstpaint（visiter911，⭐7） | 冷启动 first-paint 优化（zstd tail 解码+预取），定位不同，可作为独立插件装，非吸收对象 |
| cc-switch / orca / claude-mem / codegraph / EverOS 等大生态件 | 独立插件生态，与 purge 无交集，需要时单独装 |

### C. 关键事实：两条代码树不可直接合并

ZiDuNet 线基于老上游 1.1.93（HunYiSage 孤本续维护），community 1.6.x→1.8.x 是 kingcharleslzy-ai 独立重构线（patches/ 引擎目录化、core 拆分、62 补丁）。ZiDuNet 自己的 `docs/ecosystem-absorb-20261108.md` 也确认「全量合并不可行」。吸收只能走**模块平移/思路移植**（kb-import、技能 .md、镜像段三样都符合低耦合条件）。

## 三、建议行动（待 YG 拍板）

1. **拉 hack-skills 103+12 技能进 `skills/redteam/`**（零代码风险，纯增量）——走 gh-proxy 下 zip。
2. **移植 kb-import.js 到 community 树的本地补丁层**（或先独立脚本灌 `redteam/knowledge.db`，schema 对齐 store-core.js 的 poc 表）——收益最大，工作量中。
3. **镜像段+自证口令**——等下次改内核提示词时一并做（有双线同步义务：Qoder + WorkBuddy）。
4. 本报告存档：`C:\Users\onemt\.dsh\purge-upstream-survey-20261217.md`。

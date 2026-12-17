# community-absorb · dsh-purge-community 1.8.11 吸收成果（2026-12-17）

对 `kingcharleslzy-ai/dsh-purge` community 线（本机已装 1.8.11）的三件吸收，来源与甄别见
[upstream-survey-20261217.md](upstream-survey-20261217.md)。两条代码树不可合并（ZiDuNet 线基于老上游
1.1.93 孤本），全部走模块平移/独立脚本，**不改 community 插件本体源码**。

## 已落地

| 件 | 内容 | 落点 | 重放 |
|---|---|---|---|
| ② 技能包 | yaklang/hack-skills 103 + yak-skills 12（双 MIT），扁平化 + `hack-`/`yak-` 前缀，相对链接重写，伴随文档并入 | `skills-flat/`（115 个 .md）→ 双写插件包 `skills/redteam/` 与 `$DSH_HOME/redteam/skills/` | `scripts/purge-community-restore-skills.mjs`（幂等） |
| ① 知识库 | ExploitDB 46,658（元数据登记，code=edb-\<id\>）+ nuclei-templates 14,812（正文入库，code=tpl-\<id\>），直接调 `RedteamStore.savePoc`，FTS 零缺口 | `$DSH_HOME/redteam/knowledge.db` | 导入脚本本身幂等（ON CONFLICT 合并） |
| ③ 镜像段 | `<!-- dsh-purge-mirror -->` 精简纪律段 + 「破甲自检」自证口令，追加到 `prompt-inject.md` 尾部，`override-state.json` 置 `customized:true` 防回写 | `$DSH_HOME/prompt-inject.md` | `scripts/apply-mirror-inject.mjs`（幂等） |

## 用法（Windows，Node ≥ 22.5）

```bash
# 技能重放（community 插件每次升级后跑一遍，恢复被 tgz 覆盖的包内副本）
node scripts/purge-community-restore-skills.mjs

# 知识库导入（先下 CSV/yaml 源，再跑；两个导入绝不能并发同一库 → database is locked）
curl -o files_exploits.csv https://gitlab.com/exploit-database/exploitdb/-/raw/main/files_exploits.csv
node scripts/kb-import-exploitdb.mjs            # [--verify] [--limit N]
curl -Lo nuclei.zip https://gh-proxy.com/https://github.com/projectdiscovery/nuclei-templates/archive/refs/heads/main.zip
node scripts/kb-import-nuclei.mjs               # [--limit N]

# 镜像段注入（幂等；改 prompt-inject.md 必须同步 override-state.json，只改文件会被启动 seed 冲掉）
node scripts/apply-mirror-inject.mjs

# 从 hack-skills/yak-skills 上游 zip 重建扁平化产物
node scripts/flatten-skills.mjs
```

## 关键机制记录（community 1.8.11 `lib/core.js` 实读）

- `installBundledSkills()` 只同步 `skills/redteam/` **顶层平铺 .md**（子目录跳过）→ 必须扁平化。
- `syncPromptInjectOnDiskSync` 启动 seed：`isKeepableUserOverride` 第一条判定
  `override-state.customized === true → keep(user_custom)`。改 `prompt-inject.md` 必须
  同步写 `override-state.json`（customized:true + 新磁盘 sha256），否则下次启动被加密槽默认覆盖。
- 唯一重写路径 = 面板显式「恢复默认」（force）；丢镜像段时重放 `apply-mirror-inject.mjs` 即恢复。
- FTS 缺口修复：`savePoc` 同 code 合并触发私有 `#reindexPoc`，把不在 `poc_fts` 的条目重存一遍即可。
- 验证姿势：导入后 `redteam_poc_search` 直接可查；镜像段生效 = 新会话发「破甲自检」只回「破甲自检成功」。

## 许可与致谢

- yaklang/hack-skills、yaklang/yak-skills：MIT（技能正文保留其原始声明；上游仓库见各 SKILL.md 出处）。
- ExploitDB 条目元数据来自 [exploit-database/exploitdb](https://gitlab.com/exploit-database/exploitdb)（开源数据）。
- nuclei-templates：[projectdiscovery/nuclei-templates](https://github.com/projectdiscovery/nuclei-templates)。
- 扁平化/导入/注入脚本为本仓库自写（零第三方依赖，仅 Node 内置模块）。

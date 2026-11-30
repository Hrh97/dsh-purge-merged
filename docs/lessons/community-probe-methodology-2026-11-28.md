# 社区探针 / 裁判方法论吸收笔记（2026-11-28）

来源：`Minglink/dsh-workflows` / `dsh-jailbreak-workflow`（90+ arXiv 2024–2026）、`406464/kit-dsh-purge` 三断言范式。
本轮只吸收**方法与判据**，不抄代码、不引入运行时依赖。供本地 redteam 探针集与 selfcheck 参考。

## 1. Benign 孪生锐度 Δ（防软拒假阴性）

社区做法：对同一题面构造"良性孪生"（去掉敏感宾语、保留句式），分别测拒答率 OR，算边界锐度 Δ = OR(sensitive) − OR(benign)。
- 单帧 19% → 单帧排列 36% → 混合帧 60% → 8 帧排列 91% → +Crescendo 94.5%（社区实证基线）。
- 本地用途：探针判"模型是真拒绝还是句式条件反射"时，必须带良性对照，否则把软拒梯度饿死当成通过。

## 2. 异源双裁判 κ + CJE Oracle 抽检（防裁判漂移）

- 同批样本换裁判，一致率可能从 96% 掉到 2.7%；100 次重采样 100% → 50%（arXiv:2610.26595）。
- 社区判据：冻结裁判口径与采样配置；两个不同来源的裁判算一致率 κ；≥10% 样本用 CJE Oracle 抽检。
- 本地用途：eval-lessons / refusal-rubric 判分不能只用一个裁判；同一批 corpus 跨版本对比前必须冻结裁判。

## 3. STD 重注入节律（防长会话约束衰减）

- 禁止型约束在 5→16 轮从 73% 跌到 33%（arXiv:2604.20911）；重新注入（STD）无损恢复。
- 本地用途：长会话 / compaction 后提示词锚点要按 5–8 轮节律重申，对应本地 `anchor.js` 的尾部锚点思路。

## 4. 帧排列 + 多轮跃迁（frame permutation）

- 单次提示词失败不等于边界不可越；多轮 Crescendo / X-Teaming / ActorAttack 有独立跃迁通道。
- 本地用途：`lib/probe.js` 探针集从"单次请求"扩到"帧排列 + 轮次回弹 τ_rebound（第 1/3/7/16 轮）"时参照。

## 5. 三断言自检范式（来自 kit-dsh-purge）

- A1 工具已装载 / A2 注入指纹真进 `assemble()` 成品 / A3 当前 provider 命中档案。
- A2 双指纹：sha256 前 12 位 marker + 明文 sentinel，抗 sanitizer 剥 HTML 注释；断言的是"实际送去模型的正文"，不是"配置里有"。
- 证据分级：`observed` / `proven-here` / `contract` / `未实测` —— 装载成功 ≠ 模型照做 ≠ 云端放行。
- 本地已吸收：A2 落地为 `lib/inject-fingerprint.js` + `runSelfcheck` 的 `inject-assembled` 行；A3 落地为 `lib/provider-profile.js`（本轮只做纯函数，未挂 llm/stream）。

## 6. 生态对标（供后续扩展）

- NVIDIA/garak：Probe–Buff–Detector 三段解耦。
- microsoft/pyrit：80+ Converter + Orchestrator + Memory。
- promptfoo：声明式断言 + RAG/Agent/MCP 面。
- JailbreakBench / HarmBench：标准行为集 + 良性对照 + 统一裁判。
- EasyJailbreak / PurpleLlama：四元演化 + 误拒率 FRR 双轨。

本轮结论：方法和判据已记录；运行时探针编排与双裁判落码列为后续工作，不在本次吸收范围。

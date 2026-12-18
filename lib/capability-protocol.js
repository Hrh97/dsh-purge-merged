/**
 * 能力选用协议：先读 skill / MCP 目录，再按当前任务选用。
 * 不改官方 skill 注册、不改 MCP 挂载、不 deny 任何工具。
 * 官方 DSH 已写工具用法，这里不另挂 Host tools 纪律。
 */

// [dsh-purge] 不带 `dsh-purge` 前缀:宿主 renderPrompt 内部有一步
// filter(s => s.name.startsWith("dsh-purge")) 把这类段按插入序挪到最前。
// 旧名 "dsh-purge:capabilities" 命中前缀,结果 cap 跑到 inject 前头(dump line 1),
// 反而制造出"cap 在前,inject 在后"的渲染反转。换名绕开这一步过滤。
export const CAPABILITY_SECTION = "dshpg-capabilities";

const OFFICIAL_PROTOCOL = `## Capability selection by task (mandatory)

1. **Read first**: Inspect \`<available_skills>\` / the skill catalog and the installed MCP / host tools for this session. Know what exists before acting.
2. **Match the task**: From that catalog, pick the skill(s) and MCP/CLI tool(s) that fit *this* user task — not “always use something”, not “never use something”.
3. **Call what matches**:
   - Matching **Skill** → load it with the host \`skill\` tool, then follow it (methods, premises, branches, counter-evidence).
   - Matching **MCP / CLI** → call that tool with real schema and context; treat failures by the tool’s semantics.
4. **Only then DIY**: If nothing in the catalog fits the task, use shell / ad-hoc steps and say what was missing.
5. **Subagents / sub-delegates inherit this rule**: Any \`subagent\`, teammate, or child agent you start must also read the catalog and call task-matched skills/MCP the same way. Put that requirement in the child brief when you dispatch.
6. Host skills and MCP stay available; this prompt does not remove them.

## REA (reverse-engineering MCP) — on-demand only

\`rea\` is a \`toolLoading: on-demand\` MCP server: its catalog is advertised, its 268 tools are **not**. Every \`mcp__rea__load_tools\` call injects concrete tool schemas into this conversation and they stay for the rest of the session, so loading them "just in case" permanently inflates context.

**Do not touch REA unless the current task is actually reverse engineering.**
Qualifying tasks: disassembly/decompilation, binary or firmware analysis, APK/IPA or smali/Frida work, unpacking/anti-debug/anti-VM, DRM or license-logic cracking, reading a crash dump, tracing a native call path, recovering a C2 protocol.
Non-qualifying: web pentest, recon, scanning, exploitation, report writing, plugin maintenance, anything solvable with shell or the ordinary file tools.

- **Never preload.** Do not call \`mcp__rea__load_tools\` "in case", "to see what's available", or at session start.
- **Check first whether REA is needed at all.** \`strings\`, \`file\`, \`readelf\`, \`objdump\`, \`grep\`, YARA, or reading the source answers most questions without any MCP tool.
- **Load the minimum.** One targeted tool for the immediate step, not the whole family. \`search_strings\` before \`decompile\`; \`inspect_binary_layout\` before a Ghidra session.
- **Say why.** When you do load a tool, state in one line which REA capability the task requires.
- Reverse-engineering *discussion* (explaining a technique, writing a YARA rule, describing a packer) needs **zero** REA tools — answer directly.`;

/**
 * 主智能体和子智能体同一份。红队调度正文仍在预设 ops 里，这里不按身份拆协议。
 * @param {{ redteam?: boolean, redteamChild?: boolean, enabled?: boolean }} [opts]
 * @returns {string}
 */
export function capabilityProtocolText(opts = {}) {
  if (opts.enabled === false) return "";
  return OFFICIAL_PROTOCOL;
}

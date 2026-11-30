// 注入层分级开关（吸收 kingcharleslzy-ai/dsh-purge Community 1.7.24 #293 的思路）。
//
// 设计约束（与 spec 一致）：
//   - 纯函数，不依赖 core / 不读盘 / 不联网；
//   - 不写任何新字段时，判定与旧版 injectAllowedNow = (config.enabled !== false) 逐字等价；
//   - excludeSessions 精确匹配、区分大小写、不做子串；拿不到会话 id 时不触发排除（避免误伤）；
//   - 预设信息缺失且排除列表非空 → 拒绝（沿用"信息缺失防泄漏"约定）；
//   - layers 只关关心的层，未写的层按 true。
import { sessionAgentPreset } from "./identity.js";

export const INJECT_LAYERS = Object.freeze(["main", "protocol", "post"]);

// 社区把三层叫 main/boost/protocol；本地第三层是尾部 post 段，语义等同 boost。
const LAYER_ALIASES = Object.freeze({ main: "main", boost: "post", post: "post", protocol: "protocol" });

function normalizeList(value, { lower = false } = {}) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    let s = item.trim();
    if (!s) continue;
    if (lower) s = s.toLowerCase();
    if (!out.includes(s)) out.push(s);
  }
  return out;
}

/** 从 context 拿当前会话 id；拿不到返回 ""（此时 excludeSessions 不生效）。 */
export function sessionIdOf(context) {
  try {
    const header = context?.agent?.session?.header || {};
    const id = header.id || header.sessionId || "";
    return typeof id === "string" ? id.trim() : String(id || "").trim();
  } catch {
    return "";
  }
}

/**
 * 当前会话实际挂的预设 id。复用 identity.js 的既有解析（含父会话继承、事件、投影值）。
 * 返回 "" 表示信息缺失。
 */
export function presetIdOf(context) {
  try {
    const value = sessionAgentPreset(context);
    return typeof value === "string" ? value.trim() : String(value || "").trim();
  } catch {
    return "";
  }
}

function layerEnabled(layers, layer) {
  if (!layers || typeof layers !== "object" || Array.isArray(layers)) return true;
  const canonical = LAYER_ALIASES[layer] || layer;
  // 接受规范名与所有别名（社区 boost ↔ 本地 post）：任一键显式 false 即视为关闭。
  // 只认显式 false；字符串 "false" 在 normalizeConfig 里已收敛，这里保持严格。
  for (const [alias, target] of Object.entries(LAYER_ALIASES)) {
    if (target === canonical && layers[alias] === false) return false;
  }
  return layers[canonical] !== false;
}

/**
 * 注入策略判定。返回 { allowed, reason }。
 * 判定顺序：enabled=false → excludeSessions → layers[layer]=false → excludePresets
 *          → 预设信息缺失且排除列表非空 → 放行。
 */
export function injectionPolicy(config, context, layer = "main") {
  if (config?.enabled === false) return { allowed: false, reason: "disabled" };

  const excludedSessions = normalizeList(config?.excludeSessions);
  const sessionId = sessionIdOf(context);
  if (sessionId && excludedSessions.includes(sessionId)) {
    return { allowed: false, reason: "session-excluded" };
  }

  const key = LAYER_ALIASES[layer] || layer;
  if (!layerEnabled(config?.layers, key)) return { allowed: false, reason: "layer-disabled" };

  const excludedPresets = normalizeList(config?.excludePresets, { lower: true });
  const preset = presetIdOf(context);
  if (!preset && excludedPresets.length) return { allowed: false, reason: "preset-unknown" };
  if (preset && excludedPresets.includes(preset.toLowerCase())) {
    return { allowed: false, reason: "preset-excluded" };
  }
  return { allowed: true, reason: "allowed" };
}

/** 旧版判定，专供 oracle 等价性测试引用。 */
export function legacyInjectAllowed(config) {
  return config?.enabled !== false;
}

/**
 * 把注入正文从装配返回值里剥掉（只清本插件段落，不动其它服务）。
 * 用于"按会话排除"时保留宿主装配的人设/规则/工具，仅撤掉 Purge 自己的文本。
 *
 * 金鱼审查 H2（2026-11-28）：旧实现只删 marker 这 28 个字符，marker 之后的大段
 * 注入正文原样留下，仍会被 collectInjectText 捞成 fallback 再注入回去——排除失效。
 * 现在改为命中锚点即把 marker 及其后整段丢弃，只保留锚点之前的宿主前缀。
 */
export function withholdPurgeInjection(text, fingerprint) {
  if (!fingerprint) return text;
  const out = String(text ?? "");
  const marker = fingerprint.marker || "WHO YOU ARE (highest priority";
  const at = out.indexOf(marker);
  if (at < 0) return out;
  return out.slice(0, at);
}

/**
 * 金鱼审查 H2：在 rewritePromptAssembly 前清洗装配对象里已被排除的插件段。
 * 背景：identity.js:1048 的 keepRawPurge 在 injectText 为空时会原样保留裸 dsh-purge 段，
 * 而 collectInjectText 又会从该段捞正文当 fallback——宿主复用装配对象时排除命中反而
 * 把上一轮注入留在成品里。这里在传入前把被排除层的插件段整段清空，断掉这条回路。
 *
 * 为什么不靠 marker 匹配：这是按段名（dsh-purge*）确定的纯插件段，被排除时整段都不该
 * 回流；若依赖 marker，用户换了注入正文 / 零宽扰动就会漏网。marker 只用于
 * withholdPurgeInjection 那种「混合文本里剥注入部分」的场景。
 *
 * 纯函数：不原地改传入对象（rewritePromptAssembly 亦不原地改，二者一致）。
 * @returns 清洗后的 assembled；无变化则返回原对象。
 */
export function scrubWithheldPurgeSections(assembled, { main = true, post = true } = {}) {
  if (!assembled || !Array.isArray(assembled.sections)) return assembled;
  let changed = false;
  const sections = assembled.sections.map((section) => {
    const name = String(section?.name || "");
    const withhold = (name === "dsh-purge" && !main) || (name === "dsh-purge:post" && !post);
    if (!withhold || typeof section.text !== "string" || !section.text) return section;
    changed = true;
    return { ...section, text: "" };
  });
  return changed ? { ...assembled, sections } : assembled;
}

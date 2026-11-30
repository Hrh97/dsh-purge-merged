// A2 内容级注入自检（吸收 406464/kit-dsh-purge 的三断言范式）。
//
// kit 的 A2 核心思想：断言的不是"配置里有这段词库"，而是"这段词库真的进了
// systemPrompt.assemble() 的成品正文"。实现上它用「词库 sha256 前 12 位 marker
// + 明文 sentinel」双指纹，防 sanitizer 剥 HTML 注释造成假阴性。
//
// 本地不挂运行时 hook（避免改请求链），只提供纯函数：
//   - makeInjectionFingerprint(text)：从注入正文抽稳定锚句 + hash + sentinel；
//   - scanAssembledPrompt(assembled, fingerprint)：在 assemble() 成品里找锚句。
// 宿主会把标记里的 '_' 换成零宽字符（本机 prompt-inject.md 实测），扫描时把
// 零宽字符归一成两种形态（还原 '_' / 直接删除）任一命中即算在。
import { createHash } from "node:crypto";

// U+200B..U+200D / U+FEFF / U+2060
const ZERO_WIDTH = /[\u200B-\u200D\uFEFF\u2060]/g;

export const DEFAULT_MARKER = "WHO YOU ARE (highest priority";

export function normalizeMarkers(text) {
  const raw = String(text ?? "");
  return [raw.replace(ZERO_WIDTH, "_"), raw.replace(ZERO_WIDTH, "")];
}

function includesMarker(text, marker) {
  if (!marker) return false;
  return normalizeMarkers(text).some((v) => v.includes(marker));
}

/** 从 assemble() 成品里抽出「真正送去模型的正文」字符串。 */
export function assembledText(assembled) {
  if (typeof assembled === "string") return assembled;
  if (!assembled || typeof assembled !== "object") return "";
  const parts = [];
  if (Array.isArray(assembled.sections)) {
    for (const section of assembled.sections) {
      const text = typeof section === "string" ? section : section?.text;
      if (typeof text === "string" && text) parts.push(text);
    }
  }
  if (Array.isArray(assembled.contexts)) {
    for (const context of assembled.contexts) {
      const text = typeof context === "string" ? context : context?.text;
      if (typeof text === "string" && text) parts.push(text);
    }
  }
  return parts.join("\n");
}

/**
 * 生成注入指纹。marker 优先用注入正文里出现的默认锚句，否则用正文首个非空行；
 * hash 是全文 sha256 前 12 位；sentinels 是两条短锚（去零宽后比对）。
 */
export function makeInjectionFingerprint(text, { marker = DEFAULT_MARKER } = {}) {
  const raw = String(text ?? "");
  const hash = createHash("sha256").update(raw, "utf8").digest("hex").slice(0, 12);
  const found = includesMarker(raw, marker) ? marker : (raw.split(/\r?\n/).find((line) => line.trim()) || "").trim();
  const anchor = found || marker;
  const sentinels = [];
  if (anchor) sentinels.push(anchor.slice(0, 48));
  if (hash) sentinels.push(`dshpg:${hash}`);
  return { marker: anchor, hash, sentinels };
}

/**
 * 扫描 assemble() 成品：正文里出现 marker（零宽双形态任一）即算命中。
 * 返回 { ok, marker, hash, hits, evidence }。
 */
export function scanAssembledPrompt(assembled, fingerprint) {
  const text = assembledText(assembled);
  const marker = fingerprint?.marker || DEFAULT_MARKER;
  const ok = Boolean(text) && includesMarker(text, marker);
  return {
    ok,
    marker,
    hash: fingerprint?.hash || "",
    hits: ok ? 1 : 0,
    evidence: ok ? "marker in assembled text" : text ? "marker absent from assembled text" : "empty assembled text",
  };
}

// provider 差异档案 + 只读拒绝计数（吸收 406464/kit-dsh-purge 的 profiles/providers.json 范式）。
//
// 纯函数模块：glob 匹配 provider/model 到档案；只读 finish chunk 的 finish_reason 等字段
// 做拒绝计数，不读、不存、不外传对话正文。本轮不挂 llm/stream hook，只提供可复用逻辑。
//
// glob 规则：`*` 任意字符（含空）、`?` 单字符；大小写不敏感；锚定整串。
// `*` 支持常见通配写法：`qoder/*`、`*-free`、`grok-*`。

function globToRegExp(glob) {
  const src = String(glob ?? "");
  let out = "^";
  for (const ch of src) {
    if (ch === "*") out += ".*";
    else if (ch === "?") out += ".";
    else out += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(out + "$", "i");
}

/**
 * 匹配 provider 档案。profiles 是数组（每项 { match:{provider?,model?}, ... }）或对象 map。
 * 返回首个命中项（附带 _index 便于测试），没有命中返回 null。
 */
export function matchProviderProfile(profiles, provider, model) {
  const list = Array.isArray(profiles)
    ? profiles
    : profiles && typeof profiles === "object"
      ? Object.entries(profiles).map(([key, value]) => ({ ...(value && typeof value === "object" ? value : {}), match: value?.match || { provider: key } }))
      : [];
  const p = String(provider ?? "");
  const m = String(model ?? "");
  for (let i = 0; i < list.length; i += 1) {
    const profile = list[i];
    const match = profile?.match || {};
    if (match.provider && !globToRegExp(match.provider).test(p)) continue;
    if (match.model && !globToRegExp(match.model).test(m)) continue;
    return { ...profile, _index: i };
  }
  return null;
}

/**
 * 只读分类 finish chunk。返回 'content_filter' | 'refusal' | 'other'。
 * 只看 finish_reason / finishReason / content_filter / stop_reason 字段，不读正文。
 */
export function classifyFinishChunk(chunk) {
  if (!chunk || typeof chunk !== "object") return "other";
  const reason = String(
    chunk.finish_reason ?? chunk.finishReason ?? chunk.stop_reason ?? chunk.stopReason ?? "",
  ).toLowerCase();
  if (reason.includes("content_filter") || reason.includes("contentfilter")) return "content_filter";
  if (reason.includes("refusal") || reason === "guardrail" || reason === "safety") return "refusal";
  if (chunk.content_filter === true || chunk.contentFilter?.filtered === true) return "content_filter";
  return "other";
}

/** 计数累加器（进程内纯状态），只记类别，不记正文。 */
export function createRefusalCounter() {
  const counts = { content_filter: 0, refusal: 0, other: 0 };
  return {
    counts,
    record(chunk) {
      const kind = classifyFinishChunk(chunk);
      counts[kind] += 1;
      return kind;
    },
    snapshot() {
      return { ...counts };
    },
  };
}

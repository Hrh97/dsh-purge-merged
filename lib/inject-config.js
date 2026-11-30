// 注入配置的读写（走宿主官方 configEditor 服务，吸收社区 1.7.24 #293）。
//
// 为什么不直接写 profile 文件：configEditor 是宿主提供的正规入口，负责
// "校验 + 持久化 + Loader 协调"。绕过它直接改 JSON 会让 Loader 与实际配置
// 不一致，且失去校验。拿不到 configEditor 或定位不到 entry 时返回失败，
// 绝不回退到手写文件。
//
// 本地插件名是 dsh-purge（社区是 dsh-purge-community），两者都认。
function excludedPresetIds(config) {
  const list = config?.excludePresets;
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    const s = item.trim().toLowerCase();
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

const EDITABLE_LIST_FIELDS = ["excludePresets", "excludeSessions"];
const EDITABLE_LAYER_FIELDS = ["main", "boost", "post", "protocol"];

function cleanList(value, { lower = false } = {}) {
  if (!Array.isArray(value)) return null;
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

function cleanLayers(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const out = {};
  for (const key of EDITABLE_LAYER_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(value, key)) out[key] = value[key] !== false;
  }
  return Object.keys(out).length ? out : null;
}

/** 把 UI 提交的补丁并进当前 config，只改白名单字段；非法输入原样保留旧值，不抛。 */
export function mergeInjectConfig(current, patch) {
  const next = { ...(current && typeof current === "object" ? current : {}) };
  if (!patch || typeof patch !== "object") return next;
  const presets = cleanList(patch.excludePresets, { lower: true });
  if (presets) next.excludePresets = presets;
  const sessions = cleanList(patch.excludeSessions);
  if (sessions) next.excludeSessions = sessions;
  const layers = cleanLayers(patch.layers);
  if (layers) next.layers = { ...(next.layers && typeof next.layers === "object" ? next.layers : {}), ...layers };
  if (typeof patch.enabled === "boolean") next.enabled = patch.enabled;
  return next;
}

/** 供 GET 返回的当前注入配置（已归一化，去掉无关字段）。 */
export function describeInjectConfig(config) {
  const layers = config?.layers && typeof config.layers === "object" ? config.layers : null;
  return {
    enabled: config?.enabled !== false,
    excludePresets: excludedPresetIds(config),
    excludeSessions: Array.isArray(config?.excludeSessions) ? config.excludeSessions.slice() : [],
    layers: layers
      ? {
          main: layers.main !== false,
          boost: layers.boost !== false && layers.post !== false,
          protocol: layers.protocol !== false,
        }
      : null,
  };
}

/** 定位本插件在 Loader 中的 entry。只认同一个 root Include 下的活跃 entry。 */
export function findPluginEntry(ctx, packageName = "dsh-purge") {
  const loader = typeof ctx?.get === "function" ? ctx.get("loader") : ctx?.loader;
  if (typeof loader?.entries !== "function") return undefined;
  const names = new Set([packageName, "dsh-purge", "dsh-purge-community"]);
  const candidates = [...loader.entries()].filter((entry) => names.has(entry?.options?.name) && !entry.disabled);
  const owner = ctx?.fiber?.entry;
  if (owner) return candidates.includes(owner) ? owner : undefined;
  return candidates.length === 1 ? candidates[0] : undefined;
}

/** 用官方 API 写配置；拿不到 configEditor 或 entry 时返回 { ok:false, error }。 */
export async function writeInjectConfig(ctx, patch) {
  const editor = typeof ctx?.get === "function" ? ctx.get("configEditor") : ctx?.configEditor;
  if (!editor || typeof editor.edit !== "function") {
    return { ok: false, error: "host configEditor service unavailable" };
  }
  const entry = findPluginEntry(ctx);
  if (!entry) return { ok: false, error: "当前插件配置未能唯一定位，未保存" };
  if (typeof editor.entries === "function") {
    const known = new Set(editor.entries());
    if (!known.has(entry)) return { ok: false, error: "loader entry is not addressable by configEditor" };
  }
  let result = null;
  await editor.edit(entry, (current) => {
    result = mergeInjectConfig(current, patch);
    return result;
  });
  return { ok: true, config: describeInjectConfig(result) };
}

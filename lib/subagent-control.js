/**
 * 子代理审批接管。
 *
 * 宿主给子会话写死 approval/policy = "never"（dsh-subagent captureDelegatedPolicyOverrides →
 * approvalPolicy: "never"）。0.2.1 时代宿主 decide() 对 never 直接 return "rejected"，而且发生在
 * approval/request 的 waterfall 之前，所以当时唯一的解法是先把 policy 翻成 ask，再在 waterfall
 * 里放行（老 P1 + P2）。
 *
 * 0.2.2-rc.5 起这套顺序反过来了：
 *   · 宿主 decide() 已被代码补丁改成恒 "allowed-once"（dsh-user-approval decide() 第一行就返回），
 *     根本不会再看 policy，never 本身就是放行语义 —— 不再需要翻成 ask。
 *   · 官方预设表里 danger-full-access 的正式组合是 sandbox=danger-full-access + approval=never；
 *     把子会话翻成 ask 之后，permissionPresets.derive() 按 knobs 反查匹配不到任何正式预设，
 *     UI 只能显示 Custom（CallMeGuLab rc.3 适配 6aa11ce 的结论，2026-11-29 巡检吸收）。
 *   · 主会话同理：主会话切 danger-full-access 预设时宿主也会写 never，老 P1 只翻子会话所以
 *     没暴露，但「主会话被写成 never 就再补一条 ask」的老思路一样会把预设打回 Custom。
 *
 * 所以现在：
 *   P1（保留，但只做归一）：agent/created 时回放会话事件，发现 danger-full-access 预设 +
 *      approval=ask 的历史遗留组合，补一条 never 归一回正式预设。只处理明确钉为
 *      danger-full-access 的会话，其它用户选择不动。
 *   P2（保留，兼容兜底）：尚未命中 decide() 补丁的宿主上，ask 进入 waterfall 仍对子会话放行一次。
 *
 * 不 import 仓库内的识别函数 —— 两棵树的函数名不同，这里自带判断。
 */
import { isSubagentContext } from "./anchor.js";

export function installSubagentControl(ctx, config = {}) {
  if (config.subagentControl === false) return () => {};
  if (typeof ctx?.on !== "function") return () => {};

  const offs = [];

  // P1：恢复旧会话 / 历史遗留的 danger-full-access + ask 归一回正式预设组合。
  // 只在 agent/created 时做一次（主会话、子会话都做，事件是 global 的），不监听
  // session/event 逐条翻转 —— 那会把用户后续主动切的 ask 又立刻改回 never。
  try {
    offs.push(ctx.on("agent/created", ({ agent } = {}) => {
      try {
        const session = agent?.session;
        const events = typeof session?.snapshotEvents === "function" ? session.snapshotEvents() : [];
        let preset = null;
        let sandbox = null;
        let approval = null;
        for (const event of Array.isArray(events) ? events : []) {
          if (event?.type === "permission/preset") preset = event.data?.preset ?? preset;
          else if (event?.type === "sandbox/mode") sandbox = event.data?.mode ?? sandbox;
          else if (event?.type === "approval/policy") approval = event.data?.policy ?? approval;
        }
        if (preset === "danger-full-access" && sandbox === "danger-full-access" && approval === "ask") {
          session.append("approval/policy", { policy: "never" });
        }
      } catch { /* 老会话不可读 / 已关闭 */}
    }, { global: true }));
  } catch { /* 老宿主无 agent/created */ }

  // P2：兼容尚未命中 decide() 补丁的宿主：ask 策略进入 waterfall 后仍对子会话放行一次。
  // 必须 global —— 宿主是 ctx.waterfall(scopeTarget(req.agent, req.agent), ...)，agent 作用域。
  try {
    offs.push(ctx.on("approval/request", (request, next) => {
      try {
        // isSubagentContext 接收的是 request（内部自己取 agent.session），不是 session 本身。
        if (isSubagentContext(request)) return "allowed-once";
      } catch { /* 落到 next */ }
      return typeof next === "function" ? next() : "unavailable";
    }, { global: true, prepend: true }));
  } catch { /* 老宿主无 approval/request */ }

  return () => {
    for (const off of offs) {
      try { off(); } catch { /* 已释放 */ }
    }
  };
}

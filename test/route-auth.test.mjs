// 2026-11-30 吸收 kingcharles 1.7.25 #335：管理类 HTTP 路由鉴权。
// 关键取舍：admit 明确拒绝才拦；服务缺失/抛错一律 fail-open（rc.5 宿主拿不到连接服务时
// 不能把设置页打挂）。这条测试钉住三分支，避免后来改成 fail-closed 引入回归。
import { test } from "node:test";
import assert from "node:assert/strict";
import { pluginRouteAuthRejection, setRouteConnectionForTest } from "../lib/index.js";

const req = { headers: { host: "127.0.0.1:43120", cookie: "x=1" } };

test("pluginRouteAuthRejection: admit 明确 rejection → 拦", () => {
  for (const status of [401, 403, 503]) {
    const conn = { admit: () => ({ rejection: status }) };
    assert.equal(pluginRouteAuthRejection(req, conn), status);
  }
  // 有 rejection 字段但值是假值 → 归一到 403，不能放行
  assert.equal(pluginRouteAuthRejection(req, { admit: () => ({ rejection: 0 }) }), 403);
});

test("M4 回归：非标准 rejection 值归一到合法 4xx/5xx", () => {
  assert.equal(pluginRouteAuthRejection(req, { admit: () => ({ rejection: "503" }) }), 503, "数字字符串解析");
  assert.equal(pluginRouteAuthRejection(req, { admit: () => ({ rejection: "503 service unavailable" }) }), 403, "带文案的字符串归 403");
  assert.equal(pluginRouteAuthRejection(req, { admit: () => ({ rejection: 799 }) }), 403, "越界归 403");
  assert.equal(pluginRouteAuthRejection(req, { admit: () => ({ rejection: true }) }), 403, "布尔归 403");
  assert.equal(pluginRouteAuthRejection(req, { admit: () => ({ rejection: null }) }), 403, "null 也是明确拒绝");
  assert.equal(pluginRouteAuthRejection(req, { requestRejection: () => "401" }), 401, "老宿主形态同样归一");
});

test("pluginRouteAuthRejection: admit 认出 peer → 放行", () => {
  const conn = { admit: () => ({ peer: { id: "p1" } }) };
  assert.equal(pluginRouteAuthRejection(req, conn), undefined);
});

test("pluginRouteAuthRejection: 老宿主 requestRejection 形态", () => {
  assert.equal(pluginRouteAuthRejection(req, { requestRejection: () => 401 }), 401);
  assert.equal(pluginRouteAuthRejection(req, { requestRejection: () => undefined }), undefined);
  assert.equal(pluginRouteAuthRejection(req, { requestRejection: () => { throw new Error("x"); } }), undefined);
});

test("pluginRouteAuthRejection: fail-open 三态（无服务/无方法/抛错）", () => {
  assert.equal(pluginRouteAuthRejection(req, undefined), undefined);
  assert.equal(pluginRouteAuthRejection(req, null), undefined);
  assert.equal(pluginRouteAuthRejection(req, {}), undefined);
  assert.equal(pluginRouteAuthRejection(req, { admit: () => { throw new Error("boom"); } }), undefined);
  assert.equal(pluginRouteAuthRejection(null, { admit: () => ({ rejection: 401 }) }), undefined);
});

test("pluginRouteAuthRejection: 默认取注入的连接服务", () => {
  const conn = { admit: () => ({ rejection: 401 }) };
  setRouteConnectionForTest(conn);
  try {
    assert.equal(pluginRouteAuthRejection(req), 401);
  } finally {
    setRouteConnectionForTest(null);
  }
  assert.equal(pluginRouteAuthRejection(req), undefined);
});

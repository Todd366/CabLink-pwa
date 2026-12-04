const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { request, loadRealBackend } = require("./helpers/mini_express.js");
const ADMINKEY = "e2e-admin-key-0123456789";

test("admin-key PIN reset: wrong key refused, short PIN refused, unknown phone refused, real reset works and old PIN stops working", async () => {
  const be = loadRealBackend(path.join(__dirname, ".."));
  const call = (method, url, body, headers = {}) => request(be.app, { method, url, body, headers: Object.assign({ "x-forwarded-for": "10.9.9.9" }, headers) });
  await call("POST", "/api/auth/register", { name: "Forgot Pin", phone: "71900001", pin: "1234" });
  assert.equal((await call("POST", "/api/auth/login", { phone: "71900001", pin: "1234" })).status, 200);

  assert.equal((await call("POST", "/api/admin/reset-pin", { phone: "71900001", newPin: "654321" })).status, 401, "no key");
  assert.equal((await call("POST", "/api/admin/reset-pin", { phone: "71900001", newPin: "654321" }, { "x-admin-key": "wrong" })).status, 401, "wrong key");
  assert.equal((await call("POST", "/api/admin/reset-pin", { phone: "71900001", newPin: "1234" }, { "x-admin-key": ADMINKEY })).status, 400, "too short");
  assert.equal((await call("POST", "/api/admin/reset-pin", { phone: "79999999", newPin: "654321" }, { "x-admin-key": ADMINKEY })).status, 404, "unknown phone");

  const ok = await call("POST", "/api/admin/reset-pin", { phone: "71900001", newPin: "654321" }, { "x-admin-key": ADMINKEY });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.account.name, "Forgot Pin");
  assert.ok(!("pinHash" in ok.body.account));
  assert.equal((await call("POST", "/api/auth/login", { phone: "71900001", pin: "1234" })).status, 401, "old PIN must stop working");
  assert.equal((await call("POST", "/api/auth/login", { phone: "71900001", pin: "654321" })).status, 200, "new PIN works");
});

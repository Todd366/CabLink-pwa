const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { request, loadRealBackend } = require("./helpers/mini_express.js");

test("admin can reset a rider's PIN: temporary PIN works once, old PIN stops, nobody else can, admins are protected", async () => {
  const be = loadRealBackend(path.join(__dirname, ".."));
  const call = (method, url, body, token, extra) => request(be.app, { method, url, body, headers: Object.assign({ "x-forwarded-for": "10.4.4.4" }, token ? { authorization: "Bearer " + token } : {}, extra || {}) });
  await call("POST", "/api/auth/register", { name: "Locked Out", phone: "71700001", pin: "1234" });
  await call("POST", "/api/auth/register", { name: "Boss", phone: "71700002", pin: "1234" });
  await call("POST", "/api/auth/register", { name: "Other Admin", phone: "71700003", pin: "1234" });
  const login = async (phone, pin) => (await call("POST", "/api/auth/login", { phone, pin }));
  const boss = await login("71700002", "1234"), other = await login("71700003", "1234"), locked = await login("71700001", "1234");
  await call("POST", "/api/admin/bootstrap", {}, boss.body.token, { "x-admin-key": "e2e-admin-key-0123456789" });
  await call("POST", "/api/admin/bootstrap", {}, other.body.token, { "x-admin-key": "e2e-admin-key-0123456789" });
  const bossToken = (await login("71700002", "1234")).body.token;

  const lockedId = locked.body.account.id, otherId = other.body.account.id;
  assert.ok([401, 403].includes((await call("POST", "/api/admin/accounts/" + lockedId + "/reset-pin", {}, locked.body.token)).status), "a rider cannot");
  const r = await call("POST", "/api/admin/accounts/" + lockedId + "/reset-pin", {}, bossToken, { "x-admin-key": "e2e-admin-key-0123456789" });
  assert.equal(r.status, 200);
  assert.match(r.body.pin, /^\d{6}$/);
  assert.equal((await login("71700001", "1234")).status, 401, "old PIN stops working");
  assert.equal((await login("71700001", r.body.pin)).status, 200, "temporary PIN works");

  const protectedReset = await call("POST", "/api/admin/accounts/" + otherId + "/reset-pin", {}, bossToken, { "x-admin-key": "e2e-admin-key-0123456789" });
  assert.equal(protectedReset.status, 403, "one admin cannot take over another");
  assert.equal((await call("POST", "/api/admin/accounts/NOPE/reset-pin", {}, bossToken, { "x-admin-key": "e2e-admin-key-0123456789" })).status, 404);
});

test("admin People tab has a Reset PIN button for everyone except admins", () => {
  const a = fs.readFileSync(path.join(__dirname, "..", "app/js/screens/admin.js"), "utf8");
  assert.ok(/a\.role === "ADMIN" \? null : h\("button", \{ class: "chip", onClick: \(\) => resetPin\(a\)/.test(a));
});

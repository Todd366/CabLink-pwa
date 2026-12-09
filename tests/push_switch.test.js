const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { request, loadRealBackend } = require("./helpers/mini_express.js");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("alerts can be switched off: the server forgets this phone's subscription, and only this account's", async () => {
  const be = loadRealBackend(path.join(__dirname, ".."));
  const call = (method, url, body, token) => request(be.app, { method, url, body, headers: Object.assign({ "x-forwarded-for": "10.5.5.5" }, token ? { authorization: "Bearer " + token } : {}) });
  const a = await call("POST", "/api/auth/register", { name: "Alert A", phone: "71800001", pin: "1234" });
  const b = await call("POST", "/api/auth/register", { name: "Alert B", phone: "71800002", pin: "1234" });
  const la = await call("POST", "/api/auth/login", { phone: "71800001", pin: "1234" });
  const lb = await call("POST", "/api/auth/login", { phone: "71800002", pin: "1234" });
  const ta = la.body.token, tb = lb.body.token;
  assert.ok(ta && tb, "both log in");
  const subA = { endpoint: "https://push.example/a", keys: { p256dh: "x", auth: "y" } };
  const subB = { endpoint: "https://push.example/b", keys: { p256dh: "x", auth: "y" } };
  assert.equal((await call("POST", "/api/push/subscribe", { subscription: subA }, ta)).status, 200);
  assert.equal((await call("POST", "/api/push/subscribe", { subscription: subB }, tb)).status, 200);
  const auth = require(path.join(be.dir, "backend/services/auth_service.js"));
  const idA = la.body.account.id, idB = lb.body.account.id;
  assert.equal((await auth.getPushSubscriptions(idA)).length, 1);

  assert.equal((await call("POST", "/api/push/unsubscribe", { endpoint: subA.endpoint })).status, 401, "needs a login");
  assert.equal((await call("POST", "/api/push/unsubscribe", {}, ta)).status, 400, "needs an endpoint");
  // B cannot remove A's subscription: it only touches the caller's own list
  await call("POST", "/api/push/unsubscribe", { endpoint: subA.endpoint }, tb);
  assert.equal((await auth.getPushSubscriptions(idA)).length, 1, "another account cannot switch A's alerts off");
  assert.equal((await call("POST", "/api/push/unsubscribe", { endpoint: subA.endpoint }, ta)).status, 200);
  assert.equal((await auth.getPushSubscriptions(idA)).length, 0, "A's subscription is gone");
  assert.equal((await auth.getPushSubscriptions(idB)).length, 1, "B is untouched");
});

test("the Account memory screen has a working alerts switch", () => {
  const a = read("app/js/screens/account.js"), p = read("app/js/push.js");
  assert.ok(/alertRow/.test(a) && /pushState\(\)/.test(a) && /disablePush\(\)/.test(a) && /enablePush\(\{ ask: true \}\)/.test(a));
  assert.ok(/export async function disablePush/.test(p) && /\/push\/unsubscribe/.test(p));
});

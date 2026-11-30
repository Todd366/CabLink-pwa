const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { request, loadRealBackend } = require("./helpers/mini_express.js");

test("trip PIN and chat: wrong car is refused, the code stays private, only the two people on the trip can talk, only while it is live", async () => {
  const be = loadRealBackend(path.join(__dirname, ".."));
  let n = 1;
  const call = (tok, method, url, body, extra = {}) => request(be.app, { method, url, body, headers: Object.assign(tok ? { authorization: "Bearer " + tok } : {}, extra), ip: "8.8.8." + (n++ % 200 + 1) });
  const reg = async (name, phone) => { await call(null, "POST", "/api/auth/register", { name, phone, pin: "1234", consent: true }); const l = await call(null, "POST", "/api/auth/login", { phone, pin: "1234" }); return { tok: l.body.token, acc: l.body.account }; };
  const R = await reg("Pin Rider", "71600001"), X = await reg("Stranger", "71600002"), D = await reg("Pin Driver", "72600001"), A = await reg("Pin Admin", "70600001");
  await call(D.tok, "POST", "/api/drivers/apply", { license: "BW611", vehicle: "Toyota Corolla B 611 AAA" });
  await call(A.tok, "POST", "/api/admin/bootstrap", {}, { "x-admin-key": "e2e-admin-key-0123456789" });
  const at = (await call(null, "POST", "/api/auth/login", { phone: "70600001", pin: "1234" })).body.token;
  for (const a of (await call(at, "GET", "/api/admin/driver-applications?status=PENDING")).body.applications) await call(at, "POST", "/api/admin/driver-applications/" + a.id + "/approve", {});
  for (const v of ((await call(at, "GET", "/api/admin/vehicles")).body.vehicles || [])) await call(at, "PATCH", "/api/admin/vehicles/" + v.id, { verificationStatus: "VERIFIED" });
  const d = (await call(null, "POST", "/api/auth/login", { phone: "72600001", pin: "1234" })).body.token;
  await call(d, "POST", "/api/drivers/online", { lat: -24.65, lng: 25.91 });

  const id = (await call(R.tok, "POST", "/api/rides", { pickup: "Mochudi", dropoff: "Gaborone", vehicle: "standard", distanceKm: 40, paymentMethod: "cash" })).body.ride.id;
  // chat is closed until a driver is on the trip
  assert.equal((await call(R.tok, "POST", `/api/rides/${id}/messages`, { text: "hi" })).status, 409);
  assert.equal((await call(d, "PATCH", `/api/rides/${id}/accept`, {})).status, 200);

  // the rider sees a 4-digit code; the driver and strangers never do
  const pin = (await call(R.tok, "GET", "/api/rides/" + id)).body.ride.pin;
  assert.match(pin, /^\d{4}$/);
  const seen = (await call(d, "GET", "/api/rides/" + id)).body.ride;
  assert.equal(seen.pin, undefined); assert.equal(seen.pinRequired, true);
  assert.ok(!JSON.stringify((await call(d, "GET", "/api/rides/mine")).body).includes(`"pin":"${pin}"`), "driver list must not carry the code");
  assert.equal((await call(X.tok, "GET", "/api/rides/" + id)).status, 403);

  // pickup needs the right code
  assert.equal((await call(d, "PATCH", "/api/rides/" + id, { status: "DRIVER_ARRIVED" })).status, 200);
  const none = await call(d, "PATCH", "/api/rides/" + id, { status: "PICKED_UP" });
  assert.equal(none.status, 403); assert.equal(none.body.code, "PIN_REQUIRED");
  const wrong = await call(d, "PATCH", "/api/rides/" + id, { status: "PICKED_UP", pin: pin === "0000" ? "1111" : "0000" });
  assert.equal(wrong.status, 403);
  assert.equal((await call(d, "PATCH", "/api/rides/" + id, { status: "PICKED_UP", pin })).status, 200);

  // chat: both sides talk, strangers cannot read or write, long text is cut, empty is refused
  assert.equal((await call(R.tok, "POST", `/api/rides/${id}/messages`, { text: "I am at the gate" })).status, 201);
  assert.equal((await call(d, "POST", `/api/rides/${id}/messages`, { text: "Two minutes" })).status, 201);
  assert.equal((await call(R.tok, "POST", `/api/rides/${id}/messages`, { text: "   " })).status, 400);
  assert.equal((await call(X.tok, "POST", `/api/rides/${id}/messages`, { text: "hello" })).status, 404);
  assert.equal((await call(X.tok, "GET", `/api/rides/${id}/messages`)).status, 404);
  const long = await call(R.tok, "POST", `/api/rides/${id}/messages`, { text: "x".repeat(900) });
  assert.equal(long.body.message.text.length, 300);
  const list = (await call(d, "GET", `/api/rides/${id}/messages`)).body;
  assert.equal(list.messages.length, 3); assert.equal(list.messages[0].mine, false); assert.equal(list.messages[1].mine, true); assert.equal(list.live, true);

  // after the trip the chat closes but history stays readable to the two people
  assert.equal((await call(d, "PATCH", "/api/rides/" + id, { status: "STARTED" })).status, 200);
  assert.equal((await call(d, "PATCH", `/api/rides/${id}/complete`, {})).status, 200);
  assert.equal((await call(R.tok, "POST", `/api/rides/${id}/messages`, { text: "thanks" })).status, 409);
  assert.equal((await call(R.tok, "GET", `/api/rides/${id}/messages`)).body.live, false);
});

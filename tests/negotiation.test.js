const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { request, loadRealBackend } = require("./helpers/mini_express.js");
const nego = require("../backend/pricing/negotiation");
const { calcFare } = require("../backend/pricing/fare");

test("band: floor 85% and ceiling 130% of the fair fare, never below P10", () => {
  assert.deepEqual(nego.band(100), { min: 85, max: 130 });
  assert.equal(nego.band(5).min, 10);
  assert.ok(nego.inBand(100, 85) && nego.inBand(100, 130));
  assert.ok(!nego.inBand(100, 84) && !nego.inBand(100, 131) && !nego.inBand(100, NaN) && !nego.inBand(100, 99.5));
});

test("negotiation end to end: offer, counter, raise, accept, decline, and every guardrail", async () => {
  const be = loadRealBackend(path.join(__dirname, ".."));
  let n = 1;
  const call = (tok, method, url, body, extra = {}) => request(be.app, { method, url, body, headers: Object.assign(tok ? { authorization: "Bearer " + tok } : {}, extra), ip: "9.9.9." + (n++ % 200 + 1) });
  const reg = async (name, phone) => { await call(null, "POST", "/api/auth/register", { name, phone, pin: "1234", consent: true }); const l = await call(null, "POST", "/api/auth/login", { phone, pin: "1234" }); return { tok: l.body.token, acc: l.body.account }; };
  const R = await reg("Rider N", "71500001"), R2 = await reg("Rider M", "71500002");
  const D1 = await reg("Driver N1", "72500001"), D2 = await reg("Driver N2", "72500002"), A = await reg("Admin N", "70500001");
  await call(D1.tok, "POST", "/api/drivers/apply", { license: "BW511", vehicle: "Toyota Corolla B 511 AAA" });
  await call(D2.tok, "POST", "/api/drivers/apply", { license: "BW522", vehicle: "Nissan Note B 522 BBB" });
  await call(A.tok, "POST", "/api/admin/bootstrap", {}, { "x-admin-key": "e2e-admin-key-0123456789" });
  const at = (await call(null, "POST", "/api/auth/login", { phone: "70500001", pin: "1234" })).body.token;
  for (const a of (await call(at, "GET", "/api/admin/driver-applications?status=PENDING")).body.applications) await call(at, "POST", "/api/admin/driver-applications/" + a.id + "/approve", {});
  for (const v of ((await call(at, "GET", "/api/admin/vehicles")).body.vehicles || [])) await call(at, "PATCH", "/api/admin/vehicles/" + v.id, { verificationStatus: "VERIFIED" });
  const d1 = (await call(null, "POST", "/api/auth/login", { phone: "72500001", pin: "1234" })).body.token;
  const d2 = (await call(null, "POST", "/api/auth/login", { phone: "72500002", pin: "1234" })).body.token;
  await call(d1, "POST", "/api/drivers/online", { lat: -24.65, lng: 25.91 });
  await call(d2, "POST", "/api/drivers/online", { lat: -24.66, lng: 25.92 });

  const fair = calcFare({ vehicle: "standard", distanceKm: 40 }).total, bd = nego.band(fair);
  const book = (tok, extra) => call(tok, "POST", "/api/rides", Object.assign({ pickup: "Mochudi", dropoff: "Gaborone", vehicle: "standard", distanceKm: 40, paymentMethod: "cash" }, extra));

  // out-of-band offers are refused with the allowed range
  const low = await book(R.tok, { offer: bd.min - 1 }), high = await book(R.tok, { offer: bd.max + 1 });
  assert.equal(low.status, 400); assert.equal(high.status, 400);
  assert.deepEqual(low.body.band, bd);

  // a fair offer in band is the starting price, the fair fare is remembered
  const offer = bd.min + 1;
  const c = await book(R.tok, { offer });
  assert.equal(c.status, 201, JSON.stringify(c.body));
  const id = c.body.ride.id;
  assert.equal(c.body.ride.fare, offer); assert.equal(c.body.ride.fairFare, fair);

  // drivers see the offer, the fair fare and the band
  const open = (await call(d1, "GET", "/api/rides/open")).body.rides.find(r => r.id === id);
  assert.equal(open.fare, offer); assert.equal(open.fairFare, fair); assert.deepEqual(open.band, bd);

  // counter rules: in band, not the same price, drivers only, riders cannot counter
  assert.equal((await call(d1, "POST", `/api/rides/${id}/counter`, { price: bd.max + 5 })).status, 400);
  assert.equal((await call(d1, "POST", `/api/rides/${id}/counter`, { price: offer })).status, 400);
  assert.equal((await call(R.tok, "POST", `/api/rides/${id}/counter`, { price: bd.max })).status, 403);
  const k1 = await call(d1, "POST", `/api/rides/${id}/counter`, { price: bd.max });
  const k2 = await call(d2, "POST", `/api/rides/${id}/counter`, { price: bd.max - 1 });
  assert.equal(k1.status, 200); assert.equal(k2.status, 200);

  // the rider sees both counters; another rider cannot touch them
  const mine = (await call(R.tok, "GET", "/api/rides/" + id)).body.ride;
  assert.equal(mine.counters.length, 2);
  assert.equal((await call(R2.tok, "POST", `/api/rides/${id}/counter/${D1.acc.id}/accept`, {})).status, 404);
  assert.equal((await call(R2.tok, "PATCH", `/api/rides/${id}/offer`, { price: bd.max })).status, 404);

  // the rider may raise their own offer, inside the band only
  assert.equal((await call(R.tok, "PATCH", `/api/rides/${id}/offer`, { price: bd.max + 1 })).status, 400);
  assert.equal((await call(R.tok, "PATCH", `/api/rides/${id}/offer`, { price: offer + 1 })).body.ride.fare, offer + 1);

  // decline one driver: they cannot counter again
  assert.equal((await call(R.tok, "POST", `/api/rides/${id}/counter/${D2.acc.id}/decline`, {})).status, 200);
  assert.equal((await call(d2, "POST", `/api/rides/${id}/counter`, { price: bd.max - 2 })).status, 409);

  // accept the other: ride is assigned to that driver at the agreed price
  const acc = await call(R.tok, "POST", `/api/rides/${id}/counter/${D1.acc.id}/accept`, {});
  assert.equal(acc.status, 200, JSON.stringify(acc.body));
  const done = (await call(R.tok, "GET", "/api/rides/" + id)).body.ride;
  assert.equal(done.status, "DRIVER_ASSIGNED"); assert.equal(done.fare, bd.max); assert.equal(done.driverId, D1.acc.id);
  // and nothing can be negotiated once assigned
  assert.equal((await call(d2, "POST", `/api/rides/${id}/counter`, { price: bd.max - 1 })).status, 409);
  assert.equal((await call(R.tok, "PATCH", `/api/rides/${id}/offer`, { price: offer })).status, 409);

  // deliveries keep the fixed BSTM rule: no offers
  const del = await call(R2.tok, "POST", "/api/rides", { pickup: "A", dropoff: "B", distanceKm: 10, taskType: "delivery", paymentMethod: "cash", offer: 1 });
  assert.equal(del.status, 201); assert.equal(del.body.ride.fare, 70);
});

const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { request, loadRealBackend } = require("./helpers/mini_express.js");
const { calcFare } = require("../backend/pricing/fare");

const json = (b, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => b });
const task = (orderId, extra) => Object.assign({ orderId, pickup: "Kgale View Shop, Gaborone", dropoff: "2226 Mmopane Block 1, Gaborone", customerPhone: "73333333" }, extra || {});

test("Mall delivery is priced by road distance when both addresses can be placed", async () => {
  const be = loadRealBackend(path.join(__dirname, ".."));
  const call = body => request(be.app, { method: "POST", url: "/api/marketplace/tasks", body, headers: { "x-marketplace-key": "e2e-market-key", "x-forwarded-for": "10.7.7.7" } });
  globalThis.__cablinkFetch = async url => {
    const u = String(url);
    if (u.includes("/api/?q=")) {
      const q = decodeURIComponent(u.split("q=")[1].split("&")[0]).toLowerCase();
      return json({ features: [{ properties: { name: q.includes("mmopane") ? "Mmopane" : "Kgale View", city: "Gaborone", countrycode: "BW" }, geometry: { coordinates: q.includes("mmopane") ? [25.98, -24.46] : [25.87, -24.69] } }] });
    }
    if (u.includes("/route/v1/driving/")) {
      const pair = u.split("/route/v1/driving/")[1].split("?")[0].split(";");
      const from = pair[0].split(",").map(Number), to = pair[1].split(",").map(Number);
      return json({ routes: [{ distance: 18400, duration: 1500, geometry: { coordinates: [from, to] } }] });
    }
    return json({}, false);
  };
  const r = await call(task("MALL-1"));
  assert.equal(r.status, 200);
  const km = r.body.ride.distanceKm;
  assert.ok(km >= 18, "road distance is used, got " + km);
  assert.equal(r.body.ride.fare, calcFare({ distanceKm: km, taskType: "delivery" }).total);
  assert.ok(r.body.ride.fare > 25, "a long delivery costs more than the flat minimum");
  assert.equal(r.body.distanceKnown, true);
});

test("If an address cannot be placed the delivery still works, at the flat minimum, and says the distance is unknown", async () => {
  const be = loadRealBackend(path.join(__dirname, ".."));
  const call = body => request(be.app, { method: "POST", url: "/api/marketplace/tasks", body, headers: { "x-marketplace-key": "e2e-market-key", "x-forwarded-for": "10.7.7.8" } });
  globalThis.__cablinkFetch = async () => { throw new Error("offline"); };
  const r = await call(task("MALL-2", { pickup: "BSTM Digital Mall Room 22", dropoff: "Somewhere nobody can find" }));
  assert.equal(r.status, 200);
  assert.equal(r.body.ride.fare, 25);
  assert.equal(r.body.distanceKnown, false);
});

test("Mall order stays idempotent: the same order twice returns the same ride", async () => {
  const be = loadRealBackend(path.join(__dirname, ".."));
  const call = body => request(be.app, { method: "POST", url: "/api/marketplace/tasks", body, headers: { "x-marketplace-key": "e2e-market-key", "x-forwarded-for": "10.7.7.9" } });
  globalThis.__cablinkFetch = async () => { throw new Error("offline"); };
  const a = await call(task("MALL-3")), b = await call(task("MALL-3"));
  assert.equal(a.body.ride.id, b.body.ride.id);
  assert.equal(b.body.duplicate, true);
});

test("Digital Mall can authenticate and poll delivery progress without exposing unauthorised task data", async () => {
  const be = loadRealBackend(path.join(__dirname, ".."));
  globalThis.__cablinkFetch = async () => { throw new Error("offline"); };
  const headers = { "x-marketplace-key": "e2e-market-key" };
  try {
    const created = await request(be.app, {
      method: "POST",
      url: "/api/marketplace/tasks",
      headers,
      body: task("MALL-PROGRESS-1")
    });
    assert.equal(created.status, 200);
    const id = created.body.ride.id;

    const denied = await request(be.app, {
      method: "GET",
      url: "/api/marketplace/tasks/" + id + "/status"
    });
    assert.equal(denied.status, 401);

    const first = await request(be.app, {
      method: "GET",
      url: "/api/marketplace/tasks/" + id + "/status",
      headers
    });
    assert.equal(first.status, 200);
    assert.equal(first.body.externalRef, "MALL-PROGRESS-1");
    assert.equal(first.body.status, "MATCHING");

    const engine = require(path.join(be.dir, "backend/canonical/ride_engine.js"));
    await engine.acceptRide(id, "DRIVER-TEST", "Test Driver");
    const progressed = await request(be.app, {
      method: "GET",
      url: "/api/marketplace/tasks/" + id + "/status",
      headers
    });
    assert.equal(progressed.status, 200);
    assert.equal(progressed.body.status, "DRIVER_ASSIGNED");
    assert.equal(progressed.body.driverName, "Test Driver");
  } finally {
    be.restore();
  }
});

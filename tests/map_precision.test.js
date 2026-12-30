const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { request, loadRealBackend } = require("./helpers/mini_express.js");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const json = (b, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => b });

async function session(be, phone) {
  const call = (method, url, body, token) => request(be.app, { method, url, body, headers: Object.assign({ "x-forwarded-for": "10.3.3." + phone.slice(-2) }, token ? { authorization: "Bearer " + token } : {}) });
  await call("POST", "/api/auth/register", { name: "Map Tester", phone, pin: "1234" });
  const l = await call("POST", "/api/auth/login", { phone, pin: "1234" });
  return { call, token: l.body.token };
}

test("snap: the pin moves to the nearest drivable road and says which road and how far", async () => {
  const be = loadRealBackend(path.join(__dirname, ".."));
  const { call, token } = await session(be, "71600001");
  globalThis.__cablinkFetch = async url => {
    if (String(url).includes("/nearest/v1/driving/")) return json({ waypoints: [{ location: [25.9101, -24.6502], distance: 23.4, name: "Julius Nyerere Drive" }] });
    return json({}, false);
  };
  const r = await call("GET", "/api/geo/snap?lat=-24.65&lng=25.91", null, token);
  assert.equal(r.status, 200);
  assert.equal(r.body.snapped, true);
  assert.equal(r.body.metres, 23);
  assert.equal(r.body.road, "Julius Nyerere Drive");
  assert.ok(Math.abs(r.body.lat - -24.6502) < 1e-6 && Math.abs(r.body.lng - 25.9101) < 1e-6);
});

test("snap: if no router answers, the pin is returned unchanged and booking is never blocked", async () => {
  const be = loadRealBackend(path.join(__dirname, ".."));
  const { call, token } = await session(be, "71600002");
  globalThis.__cablinkFetch = async () => { throw new Error("offline"); };
  const r = await call("GET", "/api/geo/snap?lat=-24.7&lng=25.92", null, token);
  assert.equal(r.status, 200);
  assert.equal(r.body.snapped, false);
  assert.equal(r.body.lat, -24.7); assert.equal(r.body.lng, 25.92);
});

test("snap: needs a login and refuses points outside Botswana", async () => {
  const be = loadRealBackend(path.join(__dirname, ".."));
  const { call, token } = await session(be, "71600003");
  assert.equal((await call("GET", "/api/geo/snap?lat=-24.65&lng=25.91")).status, 401);
  assert.equal((await call("GET", "/api/geo/snap?lat=51.5&lng=-0.12", null, token)).status, 400);
  assert.equal((await call("GET", "/api/geo/snap?lat=abc&lng=25.9", null, token)).status, 400);
});

test("routing: if the first router is down the next one answers, and a bad host is skipped afterwards", async () => {
  const be = loadRealBackend(path.join(__dirname, ".."));
  const routing = require(path.join(be.dir, "backend/geo/routing.js"));
  routing._clear();
  const seen = [];
  globalThis.__cablinkFetch = async url => {
    seen.push(String(url));
    if (String(url).startsWith("https://router.project-osrm.org")) throw new Error("demo server down");
    return json({ routes: [{ distance: 9000, duration: 780, geometry: { coordinates: [[25.9, -24.6], [25.95, -24.65]] } }] });
  };
  const r1 = await routing.routeBetween({ lat: -24.6, lng: 25.9 }, { lat: -24.65, lng: 25.95 });
  assert.equal(r1.source, "osrm"); assert.ok(r1.distanceKm >= 9);
  assert.ok(seen.some(u => u.startsWith("https://routing.openstreetmap.de/routed-car/route/v1/driving/")));
  seen.length = 0;
  await routing.routeBetween({ lat: -24.61, lng: 25.91 }, { lat: -24.66, lng: 25.96 });
  assert.ok(!seen.some(u => u.startsWith("https://router.project-osrm.org")), "the failed host is not retried straight away");
});

test("pin screen uses the snapped road point only when it is close, and says what it did", () => {
  const r = read("app/js/screens/rider.js");
  assert.ok(/\/geo\/snap\?lat=/.test(r) && /SNAP_MAX_M = 60/.test(r) && /found\.at = onRoad/.test(r));
  assert.ok(/lat: found\.at\.lat, lng: found\.at\.lng/.test(r));
});

test("home map shows how sure the phone's location is", () => {
  const m = read("app/js/map.js"), r = read("app/js/screens/rider.js");
  assert.ok(/setUser\(lat, lng, accuracy(?:, follow = false)?\)/.test(m) && /L\.circle/.test(m));
  assert.ok(/p\.coords\.accuracy/.test(r));
});

test("live map can follow an initial location, refresh markers without recentering, and dispose cleanly", () => {
  const m = read("app/js/map.js"), r = read("app/js/screens/rider.js");
  assert.ok(/setUser\(lat, lng, accuracy, follow = false\)/.test(m));
  assert.ok(/if \(follow \|\| !hasCentered\)/.test(m));
  assert.ok(/onView\(cb\).*return \(\) => map\.off\("moveend", fire\)/.test(m));
  assert.ok(/geoWatch = navigator\.geolocation\.watchPosition/.test(r));
  assert.ok(/clearWatch\(geoWatch\)/.test(r) && /viewOff\(\)/.test(r));
  assert.ok(/mapRefresh = setInterval/.test(r) && /clearInterval\(mapRefresh\)/.test(r));
});

test("map library failure is non-blocking and does not force a full-page reload", () => {
  const m = read("app/js/map.js");
  assert.ok(/Map unavailable right now/.test(m));
  assert.ok(/Search or enter an address to continue without it/.test(m));
  assert.ok(!/location\.reload\(\)/.test(m));
});

test("live rider and driver trip maps cannot recreate timers or map instances after navigation", () => {
  const r = read("app/js/screens/rider.js"), d = read("app/js/screens/driver.js");
  assert.ok(/mapGeneration\+\+/.test(r) && /gone \|\| generation !== mapGeneration/.test(r));
  assert.ok(/gone = true; stop\(\); stopMap\(\)/.test(r));
  assert.ok(/gone \|\| !el\.isConnected \|\| generation !== mapGeneration/.test(d));
  assert.ok(/mapGeneration\+\+/.test(d));
  assert.ok(/gone = true; stop\(\); stopMap\(\)/.test(d));
});

test("map recenter control is absent when the rider disables maps", () => {
  const r = read("app/js/screens/rider.js");
  assert.ok(/if \(store\.maps\) \{\s*body\.append\(locateButton\)/.test(r));
});

test("map route rendering refuses estimated straight-line geometry and accepts OSRM road geometry only", () => {
  const m = read("app/js/map.js");
  assert.match(m, /currentRouteSource === "osrm"/);
  assert.match(m, /const road = currentRouteSource === "osrm"/);
  assert.match(m, /L\.polyline\(road/);
  assert.doesNotMatch(m, /L\.polyline\(route,/);
  const rider = read("app/js/screens/rider.js");
  const driver = read("app/js/screens/driver.js");
  assert.match(rider, /routeSource: route && route\.source/);
  assert.match(driver, /routeSource: rt\.source/);
});

test("routing rejects incomplete or out-of-Botswana road geometry and returns an estimate", async () => {
  const be = loadRealBackend(path.join(__dirname, ".."));
  const routing = require(path.join(be.dir, "backend/geo/routing.js"));
  routing._clear();
  globalThis.__cablinkFetch = async () => json({ routes: [{
    distance: 12000, duration: 600,
    geometry: { coordinates: [[25.9, -24.65], [0, 51.5]] }
  }] });
  const result = await routing.routeBetween({ lat: -24.65, lng: 25.9 }, { lat: -24.6, lng: 25.95 });
  assert.equal(result.source, "estimate");
  assert.deepEqual(result.geometry, [[-24.65, 25.9], [-24.6, 25.95]]);
});

test("route cache does not merge distinct pickup pins separated by several metres", async () => {
  const be = loadRealBackend(path.join(__dirname, ".."));
  const routing = require(path.join(be.dir, "backend/geo/routing.js"));
  routing._clear();
  let calls = 0;
  globalThis.__cablinkFetch = async () => {
    calls++;
    return json({ routes: [{ distance: 5000 + calls * 100, duration: 120, geometry: { coordinates: [[25.9, -24.65], [25.91, -24.64]] } }] });
  };
  const to = { lat: -24.64, lng: 25.91 };
  const a = await routing.routeBetween({ lat: -24.65001, lng: 25.90001 }, to);
  const b = await routing.routeBetween({ lat: -24.65008, lng: 25.90008 }, to);
  assert.equal(calls, 2, "different high-precision pins get independent route results");
  assert.notEqual(a.distanceKm, b.distanceKm);
});

test("GPS uncertainty is never visually capped to imply a more accurate fix", () => {
  const m = read("app/js/map.js");
  assert.match(m, /r >= 10 && r <= 400/);
  assert.match(m, /Never draw a capped accuracy circle/);
  assert.doesNotMatch(m, /Math\.min\(Math\.max\(Number\(accuracy\)/);
});

test("rider map removes driver markers after live position updates go stale", () => {
  const m = read("app/js/map.js");
  assert.match(m, /driverExpiry = setTimeout/);
  assert.match(m, /Date\.now\(\) - driverUpdatedAt >= 90000/);
  assert.match(m, /if \(driverExpiry\) clearTimeout\(driverExpiry\)/);
  assert.match(m, /if \(driverExpiry\) clearTimeout\(driverExpiry\); driverExpiry = null/);
});

test("live trip map accepts route provenance when its asynchronous route request completes", () => {
  const m = read("app/js/map.js");
  assert.match(m, /routeSource: nextRouteSource/);
  assert.match(m, /if \(nextRouteSource !== undefined\) currentRouteSource = nextRouteSource/);
  assert.match(m, /update\(\{ from, to, route, routeSource \}\)/);
});

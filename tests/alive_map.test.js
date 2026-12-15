const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");
const { request, loadRealBackend } = require("./helpers/mini_express.js");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const json = (b, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => b });
const gm = () => import(pathToFileURL(path.join(__dirname, "..", "app/js/geomath.js")).href);

test("heading: north is 0, east 90, south 180, west 270", async () => {
  const { bearing } = await gm();
  const o = { lat: -24.65, lng: 25.9 };
  assert.ok(Math.abs(bearing(o, { lat: -24.64, lng: 25.9 }) - 0) < 0.5);
  assert.ok(Math.abs(bearing(o, { lat: -24.65, lng: 25.91 }) - 90) < 0.5);
  assert.ok(Math.abs(bearing(o, { lat: -24.66, lng: 25.9 }) - 180) < 0.5);
  assert.ok(Math.abs(bearing(o, { lat: -24.65, lng: 25.89 }) - 270) < 0.5);
});

test("distance and part-way points are right", async () => {
  const { metres, lerpPoint, easeOut } = await gm();
  const a = { lat: -24.65, lng: 25.9 }, b = { lat: -24.64, lng: 25.9 };
  assert.ok(Math.abs(metres(a, b) - 1112) < 12, "0.01 degree of latitude is about 1.11 km");
  const mid = lerpPoint(a, b, 0.5);
  assert.ok(Math.abs(mid.lat - -24.645) < 1e-9 && mid.lng === 25.9);
  assert.equal(easeOut(0), 0); assert.equal(easeOut(1), 1); assert.ok(easeOut(0.5) > 0.5);
});

test("cars keep their identity between updates: each new position goes to the nearest old car, none twice", async () => {
  const { matchCars } = await gm();
  const olds = [{ lat: -24.650, lng: 25.900 }, { lat: -24.700, lng: 25.950 }];
  const news = [{ lat: -24.7003, lng: 25.9502 }, { lat: -24.6502, lng: 25.9001 }, { lat: -24.5, lng: 25.8 }];
  assert.deepEqual(matchCars(olds, news), [[0, 1], [1, 0], [2, -1]]);
  assert.deepEqual(matchCars([], news).map(x => x[1]), [-1, -1, -1]);
});

test("landmarks: real OpenStreetMap places are sorted by distance, capped by type, and cached for a day", async () => {
  const be = loadRealBackend(path.join(__dirname, ".."));
  const call = (method, url, body, token) => request(be.app, { method, url, body, headers: Object.assign({ "x-forwarded-for": "10.2.2.2" }, token ? { authorization: "Bearer " + token } : {}) });
  await call("POST", "/api/auth/register", { name: "Landmark Tester", phone: "71500001", pin: "1234" });
  const token = (await call("POST", "/api/auth/login", { phone: "71500001", pin: "1234" })).body.token;
  let calls = 0;
  const els = [];
  for (let i = 0; i < 12; i++) els.push({ type: "node", id: i, lat: -24.65 + i * 0.001, lon: 25.91, tags: { name: "Mall " + i, shop: "mall" } });
  els.push({ type: "way", id: 99, center: { lat: -24.651, lon: 25.911 }, tags: { name: "Princess Marina Hospital", amenity: "hospital" } });
  els.push({ type: "node", id: 100, lat: -24.652, lon: 25.912, tags: { amenity: "hospital" } });                       // no name: dropped
  els.push({ type: "node", id: 101, lat: 51.5, lon: -0.12, tags: { name: "Far away", shop: "mall" } });              // outside Botswana: dropped
  els.push({ type: "node", id: 102, lat: -24.653, lon: 25.913, tags: { name: "Corner shop", shop: "convenience" } });  // not a landmark type: dropped
  globalThis.__cablinkFetch = async (url, opts) => { calls++; assert.ok(String(url).includes("overpass")); assert.equal(opts.method, "POST"); return json({ elements: els }); };
  const r = await call("GET", "/api/geo/landmarks?lat=-24.65&lng=25.91", null, token);
  assert.equal(r.status, 200);
  const malls = r.body.places.filter(p => p.type === "mall");
  assert.equal(malls.length, 8, "malls are capped at 8");
  assert.ok(r.body.places.some(p => p.name === "Princess Marina Hospital" && p.type === "hospital"));
  assert.ok(!r.body.places.some(p => /Far away|Corner shop/.test(p.name)));
  assert.ok(r.body.places.every(p => p.name && Number.isFinite(p.lat) && Number.isFinite(p.lng)));
  const again = await call("GET", "/api/geo/landmarks?lat=-24.651&lng=25.911", null, token);
  assert.equal(calls, 1, "a nearby second request is served from the cache");
  assert.equal(again.body.places.length, r.body.places.length);
});

test("landmarks: if no Overpass server answers the list is empty, never an error; login and Botswana are required", async () => {
  const be = loadRealBackend(path.join(__dirname, ".."));
  const call = (method, url, body, token) => request(be.app, { method, url, body, headers: Object.assign({ "x-forwarded-for": "10.2.2.3" }, token ? { authorization: "Bearer " + token } : {}) });
  await call("POST", "/api/auth/register", { name: "Landmark Tester 2", phone: "71500002", pin: "1234" });
  const token = (await call("POST", "/api/auth/login", { phone: "71500002", pin: "1234" })).body.token;
  globalThis.__cablinkFetch = async () => { throw new Error("offline"); };
  const r = await call("GET", "/api/geo/landmarks?lat=-24.9&lng=25.5", null, token);
  assert.equal(r.status, 200); assert.deepEqual(r.body.places, []);
  assert.equal((await call("GET", "/api/geo/landmarks?lat=-24.9&lng=25.5")).status, 401);
  assert.equal((await call("GET", "/api/geo/landmarks?lat=51&lng=0", null, token)).status, 400);
});

test("the home map shows landmarks and offers Go here or Pickup here; cars glide; the route line draws in", () => {
  const r = read("app/js/screens/rider.js"), m = read("app/js/map.js"), css = read("app/css/app.css");
  assert.ok(/\/geo\/landmarks\?lat=/.test(r) && /lmGo/.test(r) && /lmPickup/.test(r) && /ctl\.onView\(/.test(r));
  assert.ok(/setLandmarks\(list, onPick\)/.test(m) && /function glide\(/.test(m) && /matchCars\(olds, news\)/.test(m));
  assert.ok(/className: "route-line"/.test(m) && /\.route-line \{/.test(css));
  assert.ok(/prefers-reduced-motion/.test(m) && /calm\(\)/.test(m), "motion is switched off for people who ask");
});

test("every app file the screens load is in the offline file list, so the app opens with no signal", () => {
  const sw = read("sw.js");
  const files = [];
  for (const dir of ["app/js", "app/js/screens"]) for (const f of fs.readdirSync(path.join(__dirname, "..", dir))) if (f.endsWith(".js")) files.push("/" + dir + "/" + f);
  const missing = files.filter(f => !sw.includes('"' + f + '"'));
  assert.deepEqual(missing, []);
});

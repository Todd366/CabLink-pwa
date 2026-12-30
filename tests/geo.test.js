const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { request, loadRealBackend } = require("./helpers/mini_express.js");

const json = body => ({ ok: true, status: 200, json: async () => body });

test("place search and route preview", async () => {
  const be = loadRealBackend(path.join(__dirname, ".."));
  let ip = 1;
  const call = (tok, url) => request(be.app, { method: "GET", url, headers: tok ? { authorization: "Bearer " + tok } : {}, ip: "3.3.3." + (ip++ % 200 + 1) });

  await request(be.app, { method: "POST", url: "/api/auth/register", body: { name: "Geo", phone: "71300001", pin: "1234", consent: true }, ip: "3.3.0.1" });
  const tok = (await request(be.app, { method: "POST", url: "/api/auth/login", body: { phone: "71300001", pin: "1234" }, ip: "3.3.0.2" })).body.token;

  assert.equal((await call(null, "/api/geo/search?q=game")).status, 401, "search needs a login");

  // Only the explicitly public MapTiler key may appear in public configuration.
  const priorMapPublic = process.env.MAPTILER_PUBLIC_KEY, priorMapSecret = process.env.MAPTILER_API_KEY;
  delete process.env.MAPTILER_PUBLIC_KEY;
  process.env.MAPTILER_API_KEY = "server-only-map-key";
  const secretConfig = await call(null, "/api/config");
  assert.equal(secretConfig.body.mapTileTemplate, null);
  process.env.MAPTILER_PUBLIC_KEY = "browser-restricted-map-key";
  const publicConfig = await call(null, "/api/config");
  assert.equal(publicConfig.body.mapProvider, "maptiler");
  assert.match(publicConfig.body.mapTileTemplate, /browser-restricted-map-key/);
  if (priorMapPublic === undefined) delete process.env.MAPTILER_PUBLIC_KEY; else process.env.MAPTILER_PUBLIC_KEY = priorMapPublic;
  if (priorMapSecret === undefined) delete process.env.MAPTILER_API_KEY; else process.env.MAPTILER_API_KEY = priorMapSecret;

  // map service answers: results are Botswana only, cleaned, and merged after our own known places
  globalThis.__cablinkFetch = (async () => json({ features: [
    { properties: { name: "Game City Mall", city: "Gaborone", countrycode: "BW" }, geometry: { coordinates: [25.9, -24.65] } },
    { properties: { name: "Far Away Cafe", city: "Johannesburg", countrycode: "ZA" }, geometry: { coordinates: [28.0, -26.2] } },
    { properties: { street: "Kgale View Road" }, geometry: { coordinates: [25.87, -24.69] } } ] }));
  const ok = await call(tok, "/api/geo/search?q=game%20city");
  assert.equal(ok.status, 200);
  assert.ok(ok.body.results.some(r => r.name === "Game City Mall" && r.source === "map"));
  assert.ok(!ok.body.results.some(r => /Far Away/.test(r.name)), "outside Botswana is dropped");

  // Geoapify is the configured commercial geocoder; the server keeps its key private.
  const priorGeoKey = process.env.GEOAPIFY_API_KEY;
  process.env.GEOAPIFY_API_KEY = "server-geocoding-test-key";
  globalThis.__cablinkFetch = async url => {
    assert.match(String(url), /api\.geoapify\.com\/v1\/geocode\/search/);
    assert.match(String(url), /filter=countrycode%3Abw/);
    assert.match(String(url), /server-geocoding-test-key/);
    return json({ results: [{ name: "Kgale Hill", city: "Gaborone", country_code: "bw", lat: -24.68, lon: 25.89 }] });
  };
  const commercialSearch = await call(tok, "/api/geo/search?q=Kgale%20Hill");
  assert.equal(commercialSearch.body.results[0].name, "Kgale Hill");
  if (priorGeoKey === undefined) delete process.env.GEOAPIFY_API_KEY; else process.env.GEOAPIFY_API_KEY = priorGeoKey;

  // map service down: our own list still answers, no error
  globalThis.__cablinkFetch = (async () => { throw new Error("offline"); });
  const down = await call(tok, "/api/geo/search?q=gaborone");
  assert.equal(down.status, 200);
  assert.ok(down.body.results.length > 0 && down.body.results.every(r => r.source === "local"));
  assert.equal((await call(tok, "/api/geo/search?q=a")).body.results.length, 0, "one letter returns nothing");

  // route: road distance from the routing service, estimate when it fails, validation
  globalThis.__cablinkFetch = (async () => json({ routes: [{ distance: 12345, duration: 1080, geometry: { coordinates: [[25.9, -24.65], [25.95, -24.6]] } }] }));
  const r1 = await call(tok, "/api/geo/route?fromLat=-24.65&fromLng=25.9&toLat=-24.6&toLng=25.95");
  assert.equal(r1.body.source, "osrm");
  assert.equal(r1.body.distanceKm, 12.3);
  assert.equal(r1.body.durationMin, 18);

  // Geoapify commercial routing adapter: metres and seconds are normalized to CabLink's response.
  const priorKey = process.env.GEOAPIFY_API_KEY;
  process.env.GEOAPIFY_API_KEY = "server-side-test-key";
  globalThis.__cablinkFetch = async (url, options) => {
    assert.match(String(url), /api\.geoapify\.com\/v1\/routing/);
    assert.equal(options.headers.Accept, "application/geo+json, application/json");
    assert.match(String(url), /mode=drive/);
    assert.match(String(url), /traffic=approximated/);
    assert.match(String(url), /server-side-test-key/);
    return json({ type: "FeatureCollection", features: [{ type: "Feature",
      properties: { distance: 12400, time: 900 },
      geometry: { type: "MultiLineString", coordinates: [[[25.91, -24.64], [25.93, -24.62]], [[25.93, -24.62], [25.96, -24.59]]] }
    }] });
  };
  const commercial = await call(tok, "/api/geo/route?fromLat=-24.64&fromLng=25.91&toLat=-24.59&toLng=25.96");
  assert.equal(commercial.body.source, "geoapify");
  assert.equal(commercial.body.distanceKm, 12.4);
  assert.equal(commercial.body.durationMin, 15);
  const rideEngine = require("../backend/canonical/ride_engine");
  await assert.rejects(() => rideEngine.createRide({ paymentMethod: "card" }), /Payment method is not enabled yet/);
  if (priorKey === undefined) delete process.env.GEOAPIFY_API_KEY; else process.env.GEOAPIFY_API_KEY = priorKey;
  globalThis.__cablinkFetch = (async () => { throw new Error("offline"); });
  const r2 = await call(tok, "/api/geo/route?fromLat=-24.65&fromLng=25.9&toLat=-24.55&toLng=25.99");
  assert.equal(r2.body.source, "estimate");
  assert.ok(r2.body.distanceKm > 10);
  assert.equal((await call(tok, "/api/geo/route?fromLat=-24.65&fromLng=25.9&toLat=51.5&toLng=-0.1")).status, 400, "outside Botswana is refused");
  assert.equal((await call(tok, "/api/geo/route?fromLat=x")).status, 400);
});

test("nearby drivers: approximate positions only", async () => {
  const be = loadRealBackend(path.join(__dirname, ".."));
  await request(be.app, { method: "POST", url: "/api/auth/register", body: { name: "N", phone: "71300002", pin: "1234", consent: true }, ip: "3.4.0.1" });
  const tok = (await request(be.app, { method: "POST", url: "/api/auth/login", body: { phone: "71300002", pin: "1234" }, ip: "3.4.0.2" })).body.token;
  const r = await request(be.app, { method: "GET", url: "/api/drivers/nearby?lat=-22.5467&lng=27.125", headers: { authorization: "Bearer " + tok }, ip: "3.4.0.3" });
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.body.drivers));
  assert.equal((await request(be.app, { method: "GET", url: "/api/drivers/nearby?lat=-22.5467&lng=27.125", ip: "3.4.0.4" })).status, 401);
});

test("booked fare uses the routed road distance, never the client's number", async () => {
  const be = loadRealBackend(path.join(__dirname, ".."));
  const { calcFare } = require("../backend/pricing/fare");
  await request(be.app, { method: "POST", url: "/api/auth/register", body: { name: "Rt", phone: "71300003", pin: "1234", consent: true }, ip: "3.5.0.1" });
  const tok = (await request(be.app, { method: "POST", url: "/api/auth/login", body: { phone: "71300003", pin: "1234" }, ip: "3.5.0.2" })).body.token;
  globalThis.__cablinkFetch = (async () => json({ routes: [{ distance: 25000, duration: 1800, geometry: { coordinates: [[25.9, -24.65], [25.93, -24.62]] } }] }));
  const book = body => request(be.app, { method: "POST", url: "/api/rides", body, headers: { authorization: "Bearer " + tok }, ip: "3.5.0.3" });
  const res = await book({ pickup: "Pin A", dropoff: "Pin B", vehicle: "standard", distanceKm: 1, paymentMethod: "cash",
    pickupPoint: { lat: -24.65, lng: 25.9 }, dropoffPoint: { lat: -24.62, lng: 25.93 } });
  assert.ok(res.status === 200 || res.status === 201, JSON.stringify(res.body));
  const ride = res.body.ride || res.body;
  assert.equal(ride.fare, calcFare({ vehicle: "standard", distanceKm: 25 }).total, "fare comes from the 25 km road, not the client's 1 km");
  assert.equal(ride.paymentStatus, "UNVERIFIED", "ride completion must not imply payment received");
  assert.equal(ride.pickupPoint, undefined, "raw points are not stored on the ride");
  // route quote returns server fares for every vehicle
  const q = await request(be.app, { method: "GET", url: "/api/geo/route?fromLat=-24.65&fromLng=25.9&toLat=-24.62&toLng=25.93", headers: { authorization: "Bearer " + tok }, ip: "3.5.0.4" });
  assert.equal(q.body.fares.standard, calcFare({ vehicle: "standard", distanceKm: 25 }).total);
  assert.ok(q.body.fares.premium > q.body.fares.standard && q.body.fares.xl >= q.body.fares.premium);
});

test("nearby driver map returns the closest 15 first without exposing driver identity", async () => {
  const be = loadRealBackend(path.join(__dirname, ".."));
  await request(be.app, { method: "POST", url: "/api/auth/register", body: { name: "Map Rank", phone: "71300991", pin: "1234", consent: true }, ip: "3.9.0.1" });
  const tok = (await request(be.app, { method: "POST", url: "/api/auth/login", body: { phone: "71300991", pin: "1234" }, ip: "3.9.0.2" })).body.token;
  const registry = require(path.join(be.dir, "backend/services/driver_registry_service.js"));
  for (let i = 15; i >= 1; i--) {
    await registry.goOnline({ id: "MAP-RANK-" + i, name: "Driver " + i, lat: -22.5467 + i * 0.001, lng: 27.125 });
  }
  const r = await request(be.app, { method: "GET", url: "/api/drivers/nearby?lat=-22.5467&lng=27.125", headers: { authorization: "Bearer " + tok }, ip: "3.9.0.3" });
  assert.equal(r.status, 200);
  assert.equal(r.body.drivers.length, 15);
  assert.ok(Math.abs(r.body.drivers[0].lat - -22.5467) < 0.0011, "nearest driver appears first");
  assert.ok(!("id" in r.body.drivers[0]) && !("name" in r.body.drivers[0]), "rider map receives no driver identity");
});

test("online driver map positions expire quickly when a driver heartbeat stops", () => {
  const source = require("fs").readFileSync(path.join(__dirname, "..", "backend/routes/driver_online_api.js"), "utf8");
  assert.equal((source.match(/120 \* 1000/g) || []).length, 2, "nearby markers and nearby counts share a two-minute freshness window");
  assert.doesNotMatch(source, /10 \* 60000/, "the old ten-minute stale-location window is gone");
});

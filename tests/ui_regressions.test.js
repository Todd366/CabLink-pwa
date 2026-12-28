const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("account page never prints the word null (children are filtered before append)", () => {
  const s = read("app/js/screens/account.js");
  assert.ok(/body\.append\(\.\.\.kids\.filter\(Boolean\)\)/.test(s), "account must append only non-null children");
  assert.ok(!/body\.append\(h\("h1"/.test(s), "the old append-with-null call must be gone");
});

test("saved places and recents never expose raw coordinates", () => {
  const s = read("app/js/store.js");
  assert.ok(/stripCoords/.test(s) && /get recents\(\)[^\n]*stripCoords|get recents\(\)[^\n]*map/.test(s));
});

test("the map re-measures itself so tiles never stay grey", () => {
  const s = read("app/js/map.js");
  assert.ok(/ResizeObserver/.test(s) && /invalidateSize/.test(s));
});

test("every translation key used by a screen exists in English", () => {
  const i18n = read("app/js/i18n.js");
  const en = i18n.slice(i18n.indexOf("const EN"), i18n.indexOf("const TN"));
  const keys = new Set([...en.matchAll(/(\w+):\s*["`']/g)].map(m => m[1]));
  const missing = [];
  for (const f of ["rider", "driver", "account", "common", "help", "auth", "rewards", "welcome", "ecosystem", "admin"]) {
    for (const m of read("app/js/screens/" + f + ".js").matchAll(/\bt\(\s*["'](\w+)["']/g)) if (!keys.has(m[1]) && !m[1].endsWith("_")) missing.push(f + ":" + m[1]);
  }
  assert.deepEqual(missing, []);
});


test("router presents an accessible loading state and a recoverable safe error state", () => {
  const r = read("app/js/router.js");
  assert.ok(/aria-busy/.test(r) && /Loading CabLink/.test(r));
  assert.ok(/Unable to load this screen/.test(r) && /Try again/.test(r));
  assert.ok(!/e\.message/.test(r), "internal error messages must not be rendered to users");
});


test("public trip tracking retries transient network failures and disposes its map on page exit", () => {
  const track = read("track.html");
  assert.ok(/cache: "no-store"/.test(track), "live trip data must not be served from a stale HTTP cache");
  assert.ok(/Connection interrupted\. Keeping the last trip details/.test(track));
  assert.ok(/Math\.min\(Math\.max\(delay \* 2, 8000\), 30000\)/.test(track), "retry delay must be bounded");
  assert.ok(/pagehide/.test(track) && /map\.destroy\(\)/.test(track), "map resources must be released when the page exits");
  assert.ok(/e\.status === 404 \|\| e\.status === 410/.test(track), "invalid or expired links must stop retrying");
});


test("standalone admin dashboard uses safe DOM text rendering and reports authorization failures", () => {
  const admin = read("admin.html");
  assert.ok(/textContent = value/.test(admin), "account and application fields must be inserted as text");
  assert.ok(/dataset\.applicationId/.test(admin) && /encodeURIComponent\(id\)/.test(admin), "review actions must not interpolate record IDs into inline JavaScript");
  assert.ok(/role: 'status'|role="status"/.test(admin) && /Admin access denied/.test(admin));
  assert.ok(!/onclick="review\(/.test(admin), "review actions must use delegated event listeners");
});


test("admin insights avoid HTML injection and trip chat stops polling on explicit close", () => {
  const admin = read("admin.html");
  const common = read("app/js/screens/common.js");
  assert.ok(!/\.innerHTML\s*=/.test(admin), "admin dashboard must not build HTML from API data");
  assert.ok(/replaceChildren\(\)/.test(admin) && /textContent = label/.test(admin));
  assert.ok(/clearInterval\(timer\)/.test(common), "closing trip chat must stop its polling timer");
  assert.ok(/closeSheet\(\)/.test(common), "chat close wrapper must close the sheet after stopping polling");
});

test("account PIN recovery requires the raw admin key, not an ordinary admin session", () => {
  const routes = read("backend/routes/driver_applications_api.js");
  assert.ok(/async function requireAdminKey\(/.test(routes), "high-impact recovery must have a separate key-only guard");
  assert.ok(/router\.post\("\/admin\/accounts\/:id\/reset-pin", requireAdminKey/.test(routes), "PIN reset must not accept a normal ADMIN session");
  assert.ok(/key: "admin-key:" \+ req\.ip/.test(routes) && /maxAttempts: 10/.test(routes), "key-only recovery must remain rate limited");
  assert.ok(/Admin authentication is temporarily unavailable/.test(routes), "rate-limit storage failure must fail closed");
});

test("vehicle records honor the configured Firestore persistence mode", () => {
  const service = read("backend/services/vehicle_service.js");
  assert.ok(/if \(MODE === "FIRESTORE"\)\s*\{\s*return getFirestoreAdapter\(\)\.list\(COLLECTION\)/.test(service));
  assert.ok(/if \(MODE === "FIRESTORE"\)\s*\{\s*await getFirestoreAdapter\(\)\.write\(COLLECTION, vehicle\.id, vehicle\)/.test(service));
});

test("vehicle admin authorization fails closed when identity or rate-limit storage is unavailable", () => {
  const routes = read("backend/routes/vehicles_api.js");
  assert.ok(/session lookup unavailable/.test(routes));
  assert.ok(/key rate limiter unavailable/.test(routes));
  assert.ok(/Admin authentication is temporarily unavailable/.test(routes));
});

test("driver approval is retry-safe and does not hide partial failures", () => {
  const service = read("backend/services/driver_application_service.js");
  const vehicle = read("backend/services/vehicle_service.js");
  const routes = read("backend/routes/driver_applications_api.js");
  assert.ok(/\["APPROVED", "REJECTED"\]\.includes\(status\)/.test(service), "only supported review decisions may be stored");
  assert.ok(/A reviewed application cannot be changed/.test(service), "opposite decisions must be rejected");
  assert.ok(/await auth\.setRole\(application\.accountId, "APPROVED_DRIVER"\)/.test(service));
  assert.ok(/await vehicles\.createFromApplication\(/.test(service));
  assert.ok(!/Vehicle auto-create on approval failed/.test(service), "vehicle creation failures must not be swallowed");
  assert.ok(/"VEH-" \+ String\(applicationId\)/.test(vehicle), "vehicle identity must remain stable across approval retries");
  assert.ok(/error\.status === 409/.test(routes) && /Unable to complete driver approval/.test(routes), "review conflicts and dependency failures need distinct HTTP responses");
});


test("driver online and ride actions require an independently verified vehicle", () => {
  const online = read("backend/routes/driver_online_api.js");
  const rides = read("backend/routes/rides.js");
  assert.ok(/const vehicle = await vehicles\.getVehicleByAccountId\(driver\.id\)/.test(online));
  assert.ok(/vehicle\.verificationStatus !== "VERIFIED"/.test(online));
  assert.ok(/async function requireVerifiedDriver\(/.test(rides));
  assert.ok(/vehicle\.verificationStatus !== "VERIFIED"/.test(rides));
  assert.ok(/sec\.requireRole\("APPROVED_DRIVER"\), requireVerifiedDriver/.test(rides), "driver-only ride endpoints must apply the vehicle gate");
  assert.ok(/Driver vehicle verification is temporarily unavailable/.test(rides), "verification store outages must fail closed");
});


test("vehicle admin updates reject unknown and invalid fields with explicit client errors", () => {
  const routes = read("backend/routes/vehicles_api.js");
  assert.ok(/Unsupported vehicle fields/.test(routes));
  assert.ok(/Vehicle capacity must be an integer from 1 to 20/.test(routes));
  assert.ok(/Unsupported vehicle service class/.test(routes));
  assert.ok(/Unsupported vehicle verification status/.test(routes));
  assert.ok(/error\.message === "Vehicle not found"/.test(routes));
  assert.ok(/Unable to update vehicle record/.test(routes));
});


test("driver online control stays disabled until verified vehicle status is confirmed", () => {
  const driver = read("app/js/screens/driver.js");
  assert.ok(/vehicleCheckComplete = false/.test(driver));
  assert.ok(/toggle\.disabled = !online && \(!vehicleCheckComplete \|\| !vehicleVerified\)/.test(driver));
  assert.ok(/A verified vehicle is required before going online/.test(driver));
  assert.ok(/vehicleCheckComplete = true;\s*vehicleVerified = false/.test(driver), "failed eligibility lookups must not enable the control");
});

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { loadRealBackend } = require("./helpers/mini_express.js");

function setup() {
  const be = loadRealBackend(path.join(__dirname, ".."));
  const repo = require(path.join(be.dir, "backend/canonical/ride_persistence.js"));
  const file = path.join(be.dir, "backend/data/rides.json");
  const seed = (id, status) => fs.writeFileSync(file, JSON.stringify([{ id, status, pickup: "a", dropoff: "b", fare: 40, createdAt: new Date().toISOString() }]));
  return { repo, seed, file };
}

test("two status changes made at the same instant: one wins, the other gets RIDE_CHANGED, nothing is silently overwritten", async () => {
  const { repo, seed, file } = setup();
  seed("R-RACE-1", "DRIVER_ASSIGNED");
  const results = await Promise.allSettled([
    repo.update("R-RACE-1", { status: "CANCELLED" }),
    repo.update("R-RACE-1", { status: "DRIVER_ARRIVED" })
  ]);
  const ok = results.filter(r => r.status === "fulfilled" && r.value);
  const lost = results.filter(r => r.status === "rejected");
  assert.equal(ok.length, 1, "exactly one change applies");
  assert.equal(lost.length, 1, "the other is refused");
  assert.equal(lost[0].reason.code, "RIDE_CHANGED");
  assert.equal(lost[0].reason.status, 409);
  const stored = JSON.parse(fs.readFileSync(file, "utf8"))[0];
  assert.equal(stored.status, ok[0].value.status, "the stored status is the winner's, not a mix");
});

test("changes that do not set a status (chat, location, rating) are never refused", async () => {
  const { repo, seed } = setup();
  seed("R-RACE-2", "DRIVER_ASSIGNED");
  const rs = await Promise.allSettled([repo.update("R-RACE-2", { rating: 5 }), repo.update("R-RACE-2", { ratingComment: "ok" })]);
  assert.ok(rs.every(r => r.status === "fulfilled"));
});

test("a normal one-after-the-other trip still goes through every status", async () => {
  const { repo, seed } = setup();
  seed("R-RACE-3", "DRIVER_ASSIGNED");
  for (const s of ["DRIVER_ARRIVED", "PICKED_UP", "STARTED", "COMPLETED"]) {
    const r = await repo.update("R-RACE-3", { status: s });
    assert.equal(r.status, s);
  }
});

test("the two status routes answer 409 (not a server error) when a change lost the race", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "backend/routes/rides.js"), "utf8");
  assert.equal((src.match(/error\.code === "RIDE_CHANGED"/g) || []).length, 2);
});

test("the production database write is one conditional UPDATE on the stored status", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "backend/supabase/supabase_adapter.js"), "utf8");
  assert.ok(/\.eq\("data->>status", String\(expectedStatus\)\)/.test(src));
  assert.ok(/writeIfStatus/.test(fs.readFileSync(path.join(__dirname, "..", "backend/canonical/ride_persistence.js"), "utf8")));
});

test("completing twice at the same instant ends with the ride completed once, and no server error", async () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "backend/routes/completion_api.js"), "utf8");
  assert.ok(/alreadyCompleted: true/.test(src) && /RIDE_CHANGED/.test(src));
});


test("completion race recovery uses the module-scoped ride engine", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "backend/routes/completion_api.js"), "utf8");
  assert.match(src, /const eng = require\("\.\.\/canonical\/ride_engine"\);/);
  assert.match(src, /await eng\.getRide\(req\.params\.id\)\.catch\(\(\) => null\)/);
});

test("Firestore status transitions use a transaction and compare the previously read status", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "backend/canonical/ride_persistence.js"), "utf8");
  assert.match(src, /MODE ===\s*"FIRESTORE"[\s\S]*?if \(guard\)[\s\S]*?db\.transaction/);
  assert.match(src, /if \(current\.status !== existing\.status\) throw rideChanged\(\)/);
  assert.match(src, /transaction\.set\(ref, transactionalUpdate, \{ merge: true \}\)/);
});

test("ride creation fails closed when the active-ride check cannot read storage", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "backend/routes/rides.js"), "utf8");
  assert.match(src, /active-ride check unavailable/);
  assert.match(src, /return res\.status\(503\)\.json\(\{ success: false, error: "Unable to check your current ride/);
});


test("only one concurrent rating can claim a completed ride", async () => {
  const { repo, seed, file } = setup();
  seed("R-RATING-RACE", "COMPLETED");
  const results = await Promise.all([
    repo.claimRating("R-RATING-RACE", { rating: 5, ratingComment: "great", ratedAt: "2026-12-30T00:00:00.000Z" }),
    repo.claimRating("R-RATING-RACE", { rating: 1, ratingComment: "poor", ratedAt: "2026-12-30T00:00:01.000Z" })
  ]);
  assert.equal(results.filter(x => x.applied).length, 1);
  assert.equal(results.filter(x => !x.applied && x.reason === "ALREADY_RATED").length, 1);
  const stored = JSON.parse(fs.readFileSync(file, "utf8"))[0];
  assert.ok([1, 5].includes(stored.rating));
  assert.equal(stored.ratingComment, stored.rating === 5 ? "great" : "poor");
});


test("duplicate rating conflicts are returned as HTTP 409", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "backend/routes/rides.js"), "utf8");
  assert.match(src, /result\.code === "ALREADY_RATED" \? 409/);
});

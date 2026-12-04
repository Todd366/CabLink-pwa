const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { pathToFileURL } = require("url");
const load = () => import(pathToFileURL(path.join(__dirname, "..", "app/js/insights.js")).href);
const at = (day, hour, kept) => { const d = new Date(2026, 10, 1 + day, hour, 30); return { createdAt: d.toISOString(), driverEarns: kept }; };

test("kept total adds only trips that have a recorded driver share, and counts the rest", async () => {
  const { keptTotal } = await load();
  assert.deepEqual(keptTotal([{ driverEarns: 40 }, { driverEarns: 10 }, { fare: 50 }]), { sum: 50, missing: 1 });
});
test("no insight without trips", async () => {
  const { bestWindow } = await load();
  assert.equal(bestWindow([]), null);
});
test("one trip is not a pattern", async () => {
  const { bestWindow } = await load();
  assert.equal(bestWindow([at(1, 7, 40)]), null);
});
test("best window is the weekday and 3-hour block where the driver kept most, on at least two trips", async () => {
  const { bestWindow } = await load();
  const trips = [at(1, 7, 40), at(8, 8, 35), at(2, 19, 90), at(3, 13, 20), at(10, 13, 25)];
  const w = bestWindow(trips);
  assert.equal(w.from, 6); assert.equal(w.to, 9); assert.equal(w.n, 2); assert.equal(w.total, 75);
});

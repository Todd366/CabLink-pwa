const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { pathToFileURL } = require("url");

async function freshStore() {
  const mem = {};
  global.localStorage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
  global.navigator = global.navigator || {};
  const mod = await import(pathToFileURL(path.join(__dirname, "..", "app/js/store.js")).href + "?t=" + Math.random());
  return mod.store;
}
const at = h => new Date(2026, 11, 3, h, 0, 0);

test("no suggestion for a new rider", async () => {
  const s = await freshStore();
  assert.equal(s.suggestion(at(7)), null);
});

test("one visit is not a habit: no suggestion", async () => {
  const s = await freshStore();
  s.logTrip({ name: "Main Mall" }, at(7));
  assert.equal(s.suggestion(at(7)), null);
});

test("two visits near the same hour suggest that place", async () => {
  const s = await freshStore();
  s.logTrip({ name: "Main Mall", region: "Gaborone" }, at(7));
  s.logTrip({ name: "Main Mall", region: "Gaborone" }, at(8));
  const g = s.suggestion(at(7));
  assert.ok(g && g.name === "Main Mall");
});

test("a habit at a different time of day is not suggested", async () => {
  const s = await freshStore();
  s.logTrip({ name: "Main Mall" }, at(7)); s.logTrip({ name: "Main Mall" }, at(7));
  assert.equal(s.suggestion(at(19)), null);
});

test("the on-device log is capped so storage cannot grow forever", async () => {
  const s = await freshStore();
  for (let i = 0; i < 200; i++) s.logTrip({ name: "P" + (i % 5) }, at(9));
  assert.ok(s.usage.length <= 60);
});

test("the offer meter shows where the offer sits against the fair price", () => {
  const src = require("fs").readFileSync(path.join(__dirname, "..", "app/js/screens/common.js"), "utf8");
  assert.ok(/fairtick/.test(src) && /offerBelow/.test(src) && /offerAbove/.test(src) && /atFair/.test(src));
});

test("map tint is CSS only (no new tile host, no extra data)", () => {
  const css = require("fs").readFileSync(path.join(__dirname, "..", "app/css/app.css"), "utf8");
  assert.ok(/\.leaflet-tile-pane\s*\{[^}]*filter:/.test(css));
  const map = require("fs").readFileSync(path.join(__dirname, "..", "app/js/map.js"), "utf8");
  assert.ok(!/maplibre|openfreemap|cartocdn/i.test(map));
});

test("app.css defines every selector once (no layered overrides, no new generation on top of the old)", () => {
  const css = require("fs").readFileSync(path.join(__dirname, "..", "app/css/app.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const seen = {}, dups = [];
  let depth = 0, buf = "";
  for (const ch of css) {
    if (ch === "{") { if (depth === 0) { const sel = buf.trim(); if (sel && !sel.startsWith("@")) { if (seen[sel]) dups.push(sel); seen[sel] = 1; } } depth++; buf = ""; }
    else if (ch === "}") { depth--; buf = ""; }
    else if (depth === 0) buf += ch;
  }
  assert.deepEqual(dups, []);
});

test("starting offer follows the rider's own habit, but only after three offers", async () => {
  const s = await freshStore();
  assert.equal(s.habitRatio(), null);
  s.noteOffer(44, 48); s.noteOffer(43, 48);
  assert.equal(s.habitRatio(), null);
  s.noteOffer(45, 48);
  const r = s.habitRatio();
  assert.ok(r > 0.89 && r < 0.94, "middle of 0.917, 0.896, 0.9375 is about 0.917, got " + r);
});

test("offer memory ignores nonsense and stays small", async () => {
  const s = await freshStore();
  s.noteOffer(0, 48); s.noteOffer(40, 0); s.noteOffer("x", 48);
  assert.equal(s.offerRatios.length, 0);
  for (let i = 0; i < 30; i++) s.noteOffer(40 + (i % 5), 48);
  assert.ok(s.offerRatios.length <= 8);
});

test("the trip screen uses the habit as a starting point and records each request", () => {
  const src = require("fs").readFileSync(path.join(__dirname, "..", "app/js/screens/rider.js"), "utf8");
  assert.ok(/store\.habitRatio\(\)/.test(src) && /store\.noteOffer\(/.test(src));
});

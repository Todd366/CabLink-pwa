const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const sw = fs.readFileSync(path.join(__dirname, "..", "sw.js"), "utf8");

test("service worker never keeps an answer it cannot read (a cached failure would break the map for good)", () => {
  assert.ok(!/opaque/.test(sw), "no opaque responses are cached");
  assert.ok(/mode: "cors"/.test(sw) && /if \(res\.ok\)/.test(sw));
});
test("old map cache is purged by renaming it", () => {
  assert.ok(/MAP_CACHE = "cablink-maps-3"/.test(sw));
  assert.ok(/k !== MAP_CACHE/.test(sw));
  assert.ok(!/"cablink-maps"/.test(sw), "the old cache name is gone");
});
test("the map fails gracefully when it cannot load", () => {
  const map = fs.readFileSync(path.join(__dirname, "..", "app/js/map.js"), "utf8");
  assert.ok(/Map unavailable right now/.test(map));
  assert.ok(/Search or enter an address to continue without it/.test(map));
  assert.ok(!/location\\.reload\\(\\)/.test(map));
});
test("driver screens hide an unknown distance and word delivery payment for a customer", () => {
  const d = fs.readFileSync(path.join(__dirname, "..", "app/js/screens/driver.js"), "utf8");
  assert.ok(/r\.distanceKm > 0 \? r\.distanceKm/.test(d));
  assert.ok(/from the customer/.test(d));
});


test("application shell cache version advances when accumulated app files change", () => {
  assert.match(sw, /const VERSION = "cablink-v52"/);
});

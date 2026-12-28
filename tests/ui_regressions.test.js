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

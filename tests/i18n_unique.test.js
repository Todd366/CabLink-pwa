const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "..", "app/js/i18n.js"), "utf8");
function block(name) {
  const a = src.indexOf("const " + name + " = {");
  const b = src.indexOf("\n};", a);
  return src.slice(a, b);
}
function dups(b) {
  const keys = [...b.matchAll(/(?:^|[,{\s])([A-Za-z_][A-Za-z0-9_]*)\s*:\s*["`]/g)].map(m => m[1]);
  const seen = {}, d = [];
  for (const k of keys) { if (seen[k]) d.push(k); seen[k] = 1; }
  return d;
}

test("English translations: every key is defined once (a later duplicate silently overrides the first)", () => {
  assert.deepEqual(dups(block("EN")), []);
});
test("Setswana translations: every key is defined once", () => {
  assert.deepEqual(dups(block("TN")), []);
});

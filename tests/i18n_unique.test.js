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

test("the language switch is honest: a language with under 80 percent of the texts is labelled partial", async () => {
  global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  global.navigator = global.navigator || {};
  const mod = await import(require("url").pathToFileURL(path.join(__dirname, "..", "app/js/i18n.js")).href + "?t=" + Math.random());
  assert.equal(mod.coverage("en"), 1);
  const tn = mod.LANGS.find(l => l[0] === "tn")[1];
  assert.equal(/partial/.test(tn), mod.coverage("tn") < 0.8);
});

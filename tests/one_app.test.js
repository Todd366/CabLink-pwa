const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const SKIP = new Set(["node_modules", ".git", ".vercel"]);
function walk(d, out = []) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) { out.push(p + "/"); walk(p, out); } else out.push(p);
  }
  return out;
}
const files = walk(ROOT).map(p => path.relative(ROOT, p));

test("one app: no archive folders and no old copies kept inside the repo", () => {
  const old = files.filter(f => /(^|\/)archive\/|(^|[._-])(before|backup|bak|old|legacy)([._-]|$)/i.test(f) && f !== "database/supabase/002_backup_all_persistent_collections.sql");
  assert.deepEqual(old, []);
});

test("one app: exactly one front end entry and one backend entry", () => {
  assert.ok(fs.existsSync(path.join(ROOT, "app/js/main.js")) || fs.existsSync(path.join(ROOT, "app/js/app.js")) || fs.existsSync(path.join(ROOT, "app/js")));
  assert.ok(fs.existsSync(path.join(ROOT, "backend/server.js")));
  const html = files.filter(f => /^index.*\.html$/i.test(f) || /^frontend\//.test(f));
  assert.deepEqual(html.filter(f => f !== "index.html"), []);
});

test("one app: package scripts only point at files that exist", () => {
  const sc = require("../package.json").scripts;
  for (const [k, v] of Object.entries(sc)) {
    const m = /node\s+([^\s]+\.js)/.exec(v);
    if (m) assert.ok(fs.existsSync(path.join(ROOT, m[1])), `${k} -> ${m[1]} is missing`);
  }
});

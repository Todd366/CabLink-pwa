const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");

test("every path named in docs/ARCHITECTURE.md exists", () => {
  const paths = [...read("docs/ARCHITECTURE.md").matchAll(/`([A-Za-z0-9_./-]+\.(?:js|html|css|sql|md)|[A-Za-z0-9_-]+\/(?:[A-Za-z0-9_.-]+\/)*)`/g)].map(m => m[1]);
  assert.ok(paths.length > 20);
  const names = new Set();
  (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name === "node_modules" || e.name === ".git") continue; names.add(e.name); if (e.isDirectory()) walk(path.join(d, e.name)); } })(root);
  const missing = paths.filter(p => (p.includes("/") ? !fs.existsSync(path.join(root, p)) : !names.has(p)) && !/^backend\/data\/$/.test(p));
  assert.deepEqual(missing, []);
});

test("README describes the app as it is (no React, Vite or Tailwind)", () => {
  assert.ok(!/react|vite|tailwind|walletconnect/i.test(read("README.md")));
});

test("docs folder holds only current documents", () => {
  const files = fs.readdirSync(path.join(root, "docs"), { withFileTypes: true }).filter(e => e.isFile()).map(e => e.name).sort();
  assert.deepEqual(files, ["ARCHITECTURE.md", "LAUNCH_CHECKLIST.md", "REALITY_REVIEW.md", "ROADMAP.md"]);
  assert.ok(!fs.existsSync(path.join(root, "docs/architecture")));
});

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
  assert.deepEqual(files, ["ARCHITECTURE.md", "CLAUDE_HANDOVER.md", "LAUNCH_CHECKLIST.md", "MAP_PROVIDER_SETUP.md", "REALITY_REVIEW.md", "RECOVERY.md", "ROADMAP.md"]);
  assert.ok(!fs.existsSync(path.join(root, "docs/architecture")));
});

test("Help answers match how fares work now (negotiated for rides, fixed for parcels)", () => {
  const help = read("app/js/screens/help.js");
  assert.ok(!/cannot be changed from the phone/i.test(help));
  assert.ok(/counter/i.test(help) && /offer/i.test(help) && /fixed price/i.test(help));
  assert.ok(/does not process or verify cash or mobile-money payments yet/i.test(help));
  assert.ok(/not proof that payment was received/i.test(help));
  assert.ok(/CabLink does not collect or verify it/i.test(help));
  assert.ok(!/Nobody is charged a price they did not agree to/i.test(help));
});

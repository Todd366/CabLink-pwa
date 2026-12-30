const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const vercel = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));
const sw = fs.readFileSync(path.join(root, "sw.js"), "utf8");

// Which security policy header Vercel sends for a given file path (the last matching rule wins for each header name).
function policyFor(file) {
  const out = [];
  for (const h of vercel.headers || []) {
    const re = new RegExp("^" + h.source.replace(/\(\.\*\)/g, "(.*)") + "$");
    if (re.test(file)) for (const x of h.headers) if (x.key.toLowerCase() === "content-security-policy") out.push(x.value);
  }
  return out;
}
const directive = (policy, name) => ((policy.split(";").map(s => s.trim()).find(s => s.startsWith(name + " ")) || "").slice(name.length).trim().split(/\s+/)).filter(Boolean);
const allows = (list, host) => list.some(src => src === "https://" + host || (src.startsWith("https://*.") && host.endsWith(src.slice(9))));

test("the service worker file is covered by a security policy (so its own connections are checked)", () => {
  assert.ok(policyFor("/sw.js").length >= 1);
});

test("every host the service worker fetches for the map is allowed by connect-src, or the map silently never loads", () => {
  const hosts = [...sw.matchAll(/url\.hostname === "([^"]+)"/g)].map(m => m[1]);
  assert.ok(hosts.includes("tile.openstreetmap.org") && hosts.includes("api.maptiler.com") && hosts.includes("cdnjs.cloudflare.com"));
  for (const policy of policyFor("/sw.js")) {
    const connect = directive(policy, "connect-src");
    for (const host of hosts) assert.ok(allows(connect, host), host + " must be in connect-src, found: " + connect.join(" "));
  }
});

test("the page itself may load the map library, its stylesheet and the tiles", () => {
  for (const policy of policyFor("/index.html")) {
    assert.ok(allows(directive(policy, "script-src"), "cdnjs.cloudflare.com"));
    assert.ok(allows(directive(policy, "style-src"), "cdnjs.cloudflare.com"));
    assert.ok(allows(directive(policy, "img-src"), "tile.openstreetmap.org"));
    assert.ok(allows(directive(policy, "img-src"), "a.tile.openstreetmap.org"));
    assert.ok(allows(directive(policy, "img-src"), "api.maptiler.com"), "MapTiler tiles must be allowed by img-src");
    assert.ok(allows(directive(policy, "connect-src"), "api.maptiler.com"), "MapTiler tile requests must be allowed by connect-src");
  }
});

test("if the worker's own fetch fails it falls back to a plain request instead of failing the map", () => {
  assert.ok(/cacheFirst\(e\.request\)\.catch\(\(\) => fetch\(e\.request\)\)/.test(sw));
});

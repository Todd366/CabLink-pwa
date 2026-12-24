const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const svcPath = path.join(__dirname, "..", "backend/services/driver_wallet_service.js");
const adapterPath = path.join(__dirname, "..", "backend/supabase/supabase_adapter.js");

function loadWith(env, stub) {
  const keep = { a: process.env.CABLINK_ACCOUNT_PERSISTENCE, w: process.env.CABLINK_WALLET_PERSISTENCE };
  if (env.a === undefined) delete process.env.CABLINK_ACCOUNT_PERSISTENCE; else process.env.CABLINK_ACCOUNT_PERSISTENCE = env.a;
  if (env.w === undefined) delete process.env.CABLINK_WALLET_PERSISTENCE; else process.env.CABLINK_WALLET_PERSISTENCE = env.w;
  delete require.cache[svcPath];
  if (stub) require.cache[adapterPath] = { id: adapterPath, filename: adapterPath, loaded: true, exports: stub };
  const svc = require(svcPath);
  return { svc, restore() { if (keep.a === undefined) delete process.env.CABLINK_ACCOUNT_PERSISTENCE; else process.env.CABLINK_ACCOUNT_PERSISTENCE = keep.a; if (keep.w === undefined) delete process.env.CABLINK_WALLET_PERSISTENCE; else process.env.CABLINK_WALLET_PERSISTENCE = keep.w; delete require.cache[svcPath]; delete require.cache[adapterPath]; } };
}

test("in production (Supabase) a driver's wallet is saved to and read from the database, not a local file", async () => {
  const store = {};
  const stub = {
    write: async (c, id, d) => { store[c + "/" + id] = d; },
    read: async (c, id) => ({ exists: (c + "/" + id) in store, data: store[c + "/" + id] })
  };
  const { svc, restore } = loadWith({ a: "SUPABASE" }, stub);
  try {
    assert.equal(await svc.getWallet("D-1"), null);
    const rec = await svc.setWallet("D-1", "0x1111111111111111111111111111111111111111");
    assert.equal(rec.id, "D-1");
    assert.deepEqual(Object.keys(store), ["cablink_driver_wallets/D-1"]);
    assert.equal(await svc.getWallet("D-1"), "0x1111111111111111111111111111111111111111");
  } finally { restore(); }
});

test("the wallet follows CABLINK_ACCOUNT_PERSISTENCE unless CABLINK_WALLET_PERSISTENCE overrides it", () => {
  const src = require("fs").readFileSync(svcPath, "utf8");
  assert.ok(/CABLINK_WALLET_PERSISTENCE \|\| process\.env\.CABLINK_ACCOUNT_PERSISTENCE \|\| "LOCAL"/.test(src));
});

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

async function freshStore() {
  const mem = {};
  global.localStorage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
  global.navigator = global.navigator || {};
  const mod = await import(pathToFileURL(path.join(__dirname, "..", "app/js/store.js")).href + "?t=" + Math.random());
  return { store: mod.store, mem };
}
const at = h => new Date(2026, 11, 3, h, 0, 0);
const place = { name: "Main Mall", region: "Gaborone", lat: -24.65, lng: 25.91 };

test("learning switch: off means nothing is logged, suggested or assumed", async () => {
  const { store } = await freshStore();
  store.logTrip(place, at(7)); store.logTrip(place, at(7)); store.noteOffer(44, 48); store.noteOffer(44, 48); store.noteOffer(44, 48);
  assert.ok(store.suggestion(at(7)) && store.habitRatio());
  store.setLearning(false);
  assert.equal(store.learning, false);
  assert.equal(store.suggestion(at(7)), null);
  assert.equal(store.habitRatio(), null);
  const before = store.usage.length; store.logTrip(place, at(7)); store.noteOffer(44, 48);
  assert.equal(store.usage.length, before, "nothing new is logged while off");
  store.saveDraft({ dest: place, task: "ride" });
  assert.equal(store.loadDraft(), null, "no draft is kept while learning is off");
  store.setLearning(true);
  assert.equal(store.learning, true);
});

test("unfinished booking is kept for a day, restored, and cleared", async () => {
  const { store, mem } = await freshStore();
  assert.equal(store.loadDraft(), null);
  store.saveDraft({ task: "ride", dest: place, pickup: null, km: 6.4, vehicle: "standard", pay: "cash", notes: "", stops: [], offer: 44 });
  const d = store.loadDraft();
  assert.equal(d.dest.name, "Main Mall"); assert.equal(d.offer, 44);
  mem["cl.draft"] = JSON.stringify(Object.assign({}, d, { at: Date.now() - 25 * 3600 * 1000 }));
  assert.equal(store.loadDraft(), null, "older than a day is ignored");
  store.saveDraft({ dest: place }); store.clearDraft();
  assert.equal(store.loadDraft(), null);
});

test("logging out clears what was learned, but not saved Home/Work or the language", async () => {
  const { store, mem } = await freshStore();
  store.setSession("T", { id: "A1", name: "X" }); store.setLang("tn"); store.setSaved("home", place);
  store.logTrip(place, at(7)); store.noteOffer(44, 48); store.addRecent(place); store.saveDraft({ dest: place });
  store.clear();
  assert.equal(store.token, null);
  assert.equal(store.usage.length, 0); assert.equal(store.offerRatios.length, 0);
  assert.equal(store.recents.length, 0); assert.equal(store.loadDraft(), null);
  assert.equal(store.saved.home.name, "Main Mall"); assert.equal(store.lang, "tn");
});

test("clearing what the phone learned keeps the session and saved places", async () => {
  const { store } = await freshStore();
  store.setSession("T", { id: "A1" }); store.setSaved("work", place); store.logTrip(place, at(7));
  store.clearLearning();
  assert.equal(store.token, "T"); assert.equal(store.usage.length, 0); assert.equal(store.saved.work.name, "Main Mall");
});

test("haptics switch exists, defaults on, and the buzz is guarded", async () => {
  const { store } = await freshStore();
  assert.equal(store.haptics, true); store.setHaptics(false); assert.equal(store.haptics, false);
  const ui = read("app/js/ui.js");
  assert.ok(/navigator\.vibrate && localStorage\.getItem\("cl\.haptics"\) !== "off"/.test(ui));
});

test("rider screens save the booking as it is built, offer to continue it, and clear it once requested", () => {
  const r = read("app/js/screens/rider.js");
  assert.ok((r.match(/store\.saveDraft\(draft\)/g) || []).length >= 3);
  assert.ok(/store\.loadDraft\(\)/.test(r) && /contT/.test(r));
  assert.ok(/const resetDraft = \(\) => \{ store\.clearDraft\(\)/.test(r));
  assert.ok(/ride\.taskType === "delivery" \? t\("quickParcel"\)/.test(r), "delivery in progress is named on home");
});

test("Account has the 'What this phone remembers' screen wired to a route", () => {
  assert.ok(/route\("\/account\/memory"/.test(read("app/js/main.js")));
  const a = read("app/js/screens/account.js");
  assert.ok(/export async function memory\(/.test(a) && /store\.clearLearning\(\)/.test(a) && /store\.setLearning\(/.test(a));
  assert.ok(/go\("\/account\/memory"\)/.test(a));
});

test("trip screen tells the rider what share the driver keeps, taken from the server", () => {
  assert.ok(/route\.driverSharePct/.test(read("app/js/screens/rider.js")));
  const { ECONOMY, splitFare } = require("../backend/pricing/fare");
  assert.equal(Math.round(100 / (1 + ECONOMY.platformFeePct)), Math.round(100 * splitFare(1000, "ride").driverEarns / 1000));
  assert.ok(/driverSharePct/.test(read("backend/routes/geo_api.js")));
});

// Session + preferences. localStorage is wrapped because some
// browsers (private mode, full storage) throw on access.
const mem = {};
const ls = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return mem[k] ?? null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { mem[k] = v; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { delete mem[k]; } }
};
const stripCoords = n => String(n || "").replace(/\s*\(-?\d+\.\d+,\s*-?\d+\.\d+\)/, "").trim();
const json = (k, d) => { try { return JSON.parse(ls.get(k)) ?? d; } catch (e) { return d; } };

export const store = {
    get token() { return ls.get("cl.token"); },
    get account() { return json("cl.account", null); },
    get lang() { return ls.get("cl.lang") || "en"; },
    get recents() { return json("cl.recents", []).map(p => Object.assign({}, p, { name: stripCoords(p.name) })); },
    get contact() { return json("cl.contact", null); },
    get activeRide() { return ls.get("cl.ride"); },
    get intent() { return ls.get("cl.intent") || "rider"; },
    get saved() { const v = json("cl.saved", {}); for (const k in v) if (v[k]) v[k] = Object.assign({}, v[k], { name: stripCoords(v[k].name) }); return v; },
    setSaved(key, place) { const v = this.saved; v[key] = { name: place.name, region: place.region || "", lat: place.lat ?? null, lng: place.lng ?? null, km: place.km ?? null }; ls.set("cl.saved", JSON.stringify(v)); },
    get dismissed() { return json("cl.dismissed", []); },
    dismiss(id) { ls.set("cl.dismissed", JSON.stringify([...this.dismissed, id].slice(-30))); },
    // Maps are on by default on a good connection and off on 2G or Data Saver;
    // an explicit choice in Account always wins.
    get maps() {
        const v = ls.get("cl.maps");
        if (v === "1") return true;
        if (v === "0") return false;
        const c = navigator.connection;
        return !(c && (c.saveData || /(^|-)2g/.test(c.effectiveType || "")));
    },
    get ref() { return ls.get("cl.ref") || ""; },
    get asPassenger() { return ls.get("cl.asPassenger") === "1"; },
    setSession(token, account) { ls.set("cl.token", token); ls.set("cl.account", JSON.stringify(account)); },
    setAccount(account) { ls.set("cl.account", JSON.stringify(account)); },
    setLang(l) { ls.set("cl.lang", l); },
    setActiveRide(id) { id ? ls.set("cl.ride", id) : ls.del("cl.ride"); },
    setContact(c) { ls.set("cl.contact", JSON.stringify(c)); },
    setMaps(v) { ls.set("cl.maps", v ? "1" : "0"); },
    setRef(v) { v ? ls.set("cl.ref", v) : ls.del("cl.ref"); },
    setIntent(v) { ls.set("cl.intent", v); },
    setAsPassenger(v) { v ? ls.set("cl.asPassenger", "1") : ls.del("cl.asPassenger"); },
    // Learning switch: on unless the person turned it off (Account, "What this phone remembers").
    get learning() { return ls.get("cl.learn") !== "off"; },
    setLearning(on) { on ? ls.del("cl.learn") : ls.set("cl.learn", "off"); },
    get haptics() { return ls.get("cl.haptics") !== "off"; },
    setHaptics(on) { on ? ls.del("cl.haptics") : ls.set("cl.haptics", "off"); },
    // An unfinished booking, kept on this phone for a day so a reload does not lose it.
    saveDraft(d) {
        if (!d || !d.dest || !this.learning) return;
        const keep = { task: d.task, dest: d.dest, pickup: d.pickup, km: d.km, vehicle: d.vehicle, pay: d.pay, notes: d.notes, stops: d.stops, offer: d.offer, at: Date.now() };
        ls.set("cl.draft", JSON.stringify(keep));
    },
    loadDraft() {
        const d = json("cl.draft", null);
        return d && d.dest && Date.now() - Number(d.at || 0) < 24 * 60 * 60 * 1000 ? d : null;
    },
    clearDraft() { ls.del("cl.draft"); },
    // Forget everything this phone learned about the rider. Saved Home/Work, language and settings stay.
    clearLearning() { ["cl.usage", "cl.offers", "cl.recents", "cl.draft"].forEach(k => ls.del(k)); },
    get offerRatios() { return json("cl.offers", []); },
    // Remembers what share of the fair price this rider tends to offer (on this phone only).
    noteOffer(offer, fair) {
        const o = Number(offer), f = Number(fair);
        if (!this.learning || !(o > 0) || !(f > 0)) return;
        const r = this.offerRatios; r.push(+(o / f).toFixed(3));
        ls.set("cl.offers", JSON.stringify(r.slice(-8)));
    },
    // The rider's usual offer as a share of the fair price: the middle of their last offers, only after three of them.
    habitRatio() {
        if (!this.learning) return null;
        const r = this.offerRatios.slice().sort((a, b) => a - b);
        return r.length >= 3 ? r[Math.floor(r.length / 2)] : null;
    },
    get usage() { return json("cl.usage", []); },
    // On-device memory of where this rider goes and when. Never leaves the phone.
    logTrip(place, now = new Date()) {
        if (!this.learning || !place || !place.name) return;
        const u = this.usage; u.push({ n: place.name, r: place.region || "", h: now.getHours(), d: now.getDay() });
        ls.set("cl.usage", JSON.stringify(u.slice(-60)));
    },
    // A place the rider has gone to at least twice around this hour (within 2h). Otherwise nothing.
    suggestion(now = new Date()) {
        if (!this.learning) return null;
        const near = h => Math.min(Math.abs(h - now.getHours()), 24 - Math.abs(h - now.getHours())) <= 2;
        const c = {};
        for (const x of this.usage) if (near(x.h)) { const k = x.n; c[k] = c[k] || { name: x.n, region: x.r, n: 0 }; c[k].n++; }
        const best = Object.values(c).sort((a, b) => b.n - a.n)[0];
        return best && best.n >= 2 ? best : null;
    },
    addRecent(place) {
        this.logTrip(place);
        const list = this.recents.filter(p => p.name !== place.name);
        list.unshift({ name: place.name, region: place.region || "", lat: place.lat ?? null, lng: place.lng ?? null, km: place.km ?? null });
        ls.set("cl.recents", JSON.stringify(list.slice(0, 5)));
    },
    clear() { ["cl.token", "cl.account", "cl.ride", "cl.asPassenger"].forEach(k => ls.del(k)); this.clearLearning(); }
};

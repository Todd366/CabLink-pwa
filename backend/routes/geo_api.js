// Place search and route preview for the passenger app. The browser never talks to the map services
// directly: we ask, cache, rate-limit and return only what the app needs.
const router = require("express").Router();
const rateLimiter = require("../services/rate_limiter_service");
const sec = require("../middleware/security");
const geo = require("../geo/geo");
const routing = require("../geo/routing");
const PLACES = require("../geo/places.json");
const { calcFare } = require("../pricing/fare");
const nego = require("../pricing/negotiation");

const PHOTON = process.env.PHOTON_URL || "https://photon.komoot.io/api/";
const BBOX = [19.9, -26.95, 29.4, -17.78];   // Botswana: minLng, minLat, maxLng, maxLat
// tests can swap the network call through globalThis.__cablinkFetch
const fetchImpl = (...a) => (globalThis.__cablinkFetch || fetch)(...a);
const cache = new Map();

const inBw = (lat, lng) => lat >= BBOX[1] && lat <= BBOX[3] && lng >= BBOX[0] && lng <= BBOX[2];
const norm = s => String(s || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

function localMatches(q) {
    const n = norm(q);
    return PLACES.filter(p => norm(p.name).includes(n) || norm(p.region).includes(n)).slice(0, 5)
        .map(p => ({ name: p.name, region: p.region || "Botswana", lat: p.lat, lng: p.lng, source: "local" }));
}

async function remoteMatches(q, near) {
    const k = norm(q);
    const hit = cache.get(k);
    if (hit && Date.now() - hit.t < 10 * 60 * 1000) return hit.v;
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 3000);
    try {
        const bias = near && inBw(near.lat, near.lng) ? near : { lat: -24.6541, lng: 25.9086 };
        const url = `${PHOTON}?q=${encodeURIComponent(q)}&limit=8&lang=en&lat=${bias.lat}&lon=${bias.lng}&bbox=${BBOX.join(",")}`;
        const r = await fetchImpl(url, { signal: ac.signal, headers: { "User-Agent": "CabLink/1.0 (+https://cab-link-pwa.vercel.app)" } });
        if (!r.ok) return [];
        const j = await r.json();
        const out = (j.features || []).map(f => {
            const p = f.properties || {}, c = (f.geometry && f.geometry.coordinates) || [];
            const lat = Number(c[1]), lng = Number(c[0]);
            const name = p.name || [p.street, p.housenumber].filter(Boolean).join(" ");
            if (!name || !Number.isFinite(lat) || !inBw(lat, lng)) return null;
            if (p.countrycode && String(p.countrycode).toUpperCase() !== "BW") return null;   // the box also covers parts of South Africa and Zimbabwe
            return { name: String(name).slice(0, 80), region: String(p.city || p.district || p.county || p.state || "Botswana").slice(0, 60), lat, lng, source: "map" };
        }).filter(Boolean);
        if (cache.size > 300) cache.clear();
        cache.set(k, { t: Date.now(), v: out });
        return out;
    } catch (e) { return []; } finally { clearTimeout(timer); }
}

router.get("/geo/search", sec.requireAuth, async (req, res) => {
    const q = String(req.query.q || "").trim().slice(0, 80);
    if (q.length < 2) return res.json({ success: true, results: [] });
    const lim = await rateLimiter.checkAndRecord({ key: "geo:" + (req.account && req.account.id || req.ip), maxAttempts: 90, windowMs: 60 * 1000 });
    if (!lim.allowed) return res.status(429).json({ success: false, error: "Slow down a little" });
    const lat = Number(req.query.lat), lng = Number(req.query.lng);
    const local = localMatches(q);
    const remote = await remoteMatches(q, Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null);
    const seen = new Set(), results = [];
    for (const r of [...local, ...remote]) {
        const k = norm(r.name) + "|" + r.lat.toFixed(3) + "|" + r.lng.toFixed(3);
        if (!seen.has(norm(r.name)) && !seen.has(k)) { seen.add(norm(r.name)); seen.add(k); results.push(r); }
    }
    res.json({ success: true, results: results.slice(0, 8) });
});

router.get("/geo/route", sec.requireAuth, async (req, res) => {
    const a = { lat: Number(req.query.fromLat), lng: Number(req.query.fromLng) };
    const b = { lat: Number(req.query.toLat), lng: Number(req.query.toLng) };
    if (![a.lat, a.lng, b.lat, b.lng].every(Number.isFinite) || !inBw(a.lat, a.lng) || !inBw(b.lat, b.lng)) return res.status(400).json({ success: false, error: "Both points must be in Botswana" });
    const lim = await rateLimiter.checkAndRecord({ key: "route:" + (req.account && req.account.id || req.ip), maxAttempts: 60, windowMs: 60 * 1000 });
    if (!lim.allowed) return res.status(429).json({ success: false, error: "Slow down a little" });
    const r = await routing.routeBetween(a, b);
    // Fares come from the server, from the routed distance, for every vehicle at once.
    const stops = Math.min(Math.max(parseInt(req.query.stops, 10) || 0, 0), 3);
    const task = req.query.task === "delivery" ? "delivery" : "ride";
    const fares = {};
    for (const v of task === "delivery" ? ["delivery"] : ["standard", "premium", "xl"]) {
        fares[v] = calcFare({ vehicle: v, distanceKm: r.distanceKm, stops: Array.from({ length: stops }, () => "x"), taskType: task === "delivery" ? "delivery" : undefined }).total;
    }
    res.json({ success: true, ...r, fares, offerBand: task === "ride" ? { floor: nego.FLOOR, ceil: nego.CEIL, minAbs: nego.MIN_ABS } : null });
});

// Name for a spot on the map (pin picker): the map service first, our own nearest place if it is down.
router.get("/geo/reverse", sec.requireAuth, async (req, res) => {
    const lat = Number(req.query.lat), lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !inBw(lat, lng)) return res.status(400).json({ success: false, error: "Point must be in Botswana" });
    const lim = await rateLimiter.checkAndRecord({ key: "rev:" + (req.account && req.account.id || req.ip), maxAttempts: 90, windowMs: 60 * 1000 });
    if (!lim.allowed) return res.status(429).json({ success: false, error: "Slow down a little" });
    const k = "r:" + lat.toFixed(4) + "," + lng.toFixed(4), hit = cache.get(k);
    if (hit && Date.now() - hit.t < 10 * 60 * 1000) return res.json({ success: true, ...hit.v });
    let out = null;
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 3000);
    try {
        const base = PHOTON.replace(/\/api\/?$/, "");
        const r = await fetchImpl(`${base}/reverse?lat=${lat}&lon=${lng}&lang=en`, { signal: ac.signal, headers: { "User-Agent": "CabLink/1.0 (+https://cab-link-pwa.vercel.app)" } });
        if (r.ok) {
            const j = await r.json(), p = j.features && j.features[0] && j.features[0].properties;
            if (p && (!p.countrycode || String(p.countrycode).toUpperCase() === "BW")) {
                const name = p.name || [p.housenumber, p.street].filter(Boolean).join(" ") || p.district || p.city;
                if (name) out = { name: String(name).slice(0, 80), region: String(p.city || p.district || p.county || p.state || "Botswana").slice(0, 60), source: "map" };
            }
        }
    } catch (e) { /* fall through to our own list */ } finally { clearTimeout(timer); }
    if (!out) {
        let best = null, bd = Infinity;
        for (const p of PLACES) { const d = geo.haversineKm({ lat, lng }, p); if (d < bd) { bd = d; best = p; } }
        out = best && bd <= 25 ? { name: "Near " + best.name, region: best.region || "Botswana", source: "local" } : { name: "Pinned spot", region: "Botswana", source: "local" };
    }
    if (cache.size > 300) cache.clear();
    cache.set(k, { t: Date.now(), v: out });
    res.json({ success: true, ...out });
});

module.exports = router;

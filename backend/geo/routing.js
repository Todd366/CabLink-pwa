// Real road distance and drive time for fares and trip previews.
// OSRM (OpenStreetMap routing) over HTTPS; falls back to a straight-line estimate so booking never breaks.
const geo = require("./geo");

// Public routing services, tried in order. One that failed is skipped for two minutes so a bad host never slows booking.
// Set OSRM_URL to your own router later; it is tried first.
const HOSTS = [process.env.OSRM_URL, "https://router.project-osrm.org", "https://routing.openstreetmap.de/routed-car"].filter(Boolean).map(h => h.replace(/\/$/, ""));
const down = new Map();   // host -> time it failed
const isDown = h => down.has(h) && Date.now() - down.get(h) < 2 * 60 * 1000;
const ROAD_FACTOR = 1.3;       // straight line -> typical road distance
const AVG_KMH = 38;            // town + highway blend, used only for the fallback estimate
// tests can swap the network call through globalThis.__cablinkFetch
const fetchImpl = (...a) => (globalThis.__cablinkFetch || fetch)(...a);
const cache = new Map();       // key -> { t, v }
const TTL_MS = 10 * 60 * 1000;

function key(a, b) { return [a.lat, a.lng, b.lat, b.lng].map(n => Number(n).toFixed(5)).join(","); }

async function routeBetween(a, b, { timeoutMs = 3000 } = {}) {
    const k = key(a, b), hit = cache.get(k);
    if (hit && Date.now() - hit.t < TTL_MS) return hit.v;
    const straight = geo.haversineKm(a, b);
    let out = { distanceKm: round1(Math.max(straight * ROAD_FACTOR, straight)), durationMin: Math.max(1, Math.round(straight * ROAD_FACTOR / AVG_KMH * 60)), geometry: [[a.lat, a.lng], [b.lat, b.lng]], source: "estimate" };
    for (const host of HOSTS.filter(h => !isDown(h))) {
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), timeoutMs);
        try {
            const url = `${host}/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=simplified&geometries=geojson`;
            const r = await fetchImpl(url, { signal: ac.signal, headers: { "User-Agent": "CabLink/1.0 (+https://cab-link-pwa.vercel.app)" } });
            if (!r.ok) throw new Error("router " + r.status);
            const j = await r.json();
            const route = j && j.routes && j.routes[0];
            if (!route || !Number.isFinite(route.distance)) throw new Error("no route");
            const raw = route.geometry && route.geometry.coordinates || [];
            const pts = raw
                .filter(p => Array.isArray(p) && p.length >= 2 && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1])))
                .map(([lng, lat]) => [Number(lat), Number(lng)])
                .filter(([lat, lng]) => geo.PLACES.length && lat >= -26.95 && lat <= -17.78 && lng >= 19.9 && lng <= 29.4);
            // A road route is only labelled OSRM-backed when its geometry is usable.
            // Otherwise retain the clearly-labelled estimate rather than drawing a fake straight road.
            if (pts.length < 2 || !Number.isFinite(route.duration) || route.duration <= 0) throw new Error("incomplete route geometry");
            out = { distanceKm: round1(Math.max(route.distance / 1000, straight)), durationMin: Math.max(1, Math.round(route.duration / 60)), geometry: thin(pts, 160), source: "osrm" };
            break;
        } catch (e) { down.set(host, Date.now()); } finally { clearTimeout(timer); }
    }
    if (cache.size > 400) cache.clear();
    cache.set(k, { t: Date.now(), v: out });
    return out;
}

const round1 = n => Math.round(n * 10) / 10;
function thin(pts, max) { if (pts.length <= max) return pts; const step = Math.ceil(pts.length / max); const o = pts.filter((_, i) => i % step === 0); o.push(pts[pts.length - 1]); return o; }

// The nearest drivable road to a point: where a driver can actually stop. Never throws; returns null if no router answers.
async function nearestRoad(p, { timeoutMs = 2500 } = {}) {
    for (const host of HOSTS.filter(h => !isDown(h))) {
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), timeoutMs);
        try {
            const r = await fetchImpl(`${host}/nearest/v1/driving/${p.lng},${p.lat}?number=1`, { signal: ac.signal, headers: { "User-Agent": "CabLink/1.0 (+https://cab-link-pwa.vercel.app)" } });
            if (!r.ok) throw new Error("router " + r.status);
            const j = await r.json();
            const w = j && j.waypoints && j.waypoints[0];
            if (!w || !Array.isArray(w.location) || !Number.isFinite(w.distance)) throw new Error("no road");
            return { lat: w.location[1], lng: w.location[0], metres: Math.round(w.distance), road: w.name ? String(w.name).slice(0, 80) : "" };
        } catch (e) { down.set(host, Date.now()); } finally { clearTimeout(timer); }
    }
    return null;
}

module.exports = { routeBetween, nearestRoad, _clear: () => { cache.clear(); down.clear(); } };

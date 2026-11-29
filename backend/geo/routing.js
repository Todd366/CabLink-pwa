// Real road distance and drive time for fares and trip previews.
// OSRM (OpenStreetMap routing) over HTTPS; falls back to a straight-line estimate so booking never breaks.
const geo = require("./geo");

const OSRM = process.env.OSRM_URL || "https://router.project-osrm.org";
const ROAD_FACTOR = 1.3;       // straight line -> typical road distance
const AVG_KMH = 38;            // town + highway blend, used only for the fallback estimate
// tests can swap the network call through globalThis.__cablinkFetch
const fetchImpl = (...a) => (globalThis.__cablinkFetch || fetch)(...a);
const cache = new Map();       // key -> { t, v }
const TTL_MS = 10 * 60 * 1000;

function key(a, b) { return [a.lat, a.lng, b.lat, b.lng].map(n => Number(n).toFixed(4)).join(","); }

async function routeBetween(a, b, { timeoutMs = 3000 } = {}) {
    const k = key(a, b), hit = cache.get(k);
    if (hit && Date.now() - hit.t < TTL_MS) return hit.v;
    const straight = geo.haversineKm(a, b);
    let out = { distanceKm: round1(Math.max(straight * ROAD_FACTOR, straight)), durationMin: Math.max(1, Math.round(straight * ROAD_FACTOR / AVG_KMH * 60)), geometry: [[a.lat, a.lng], [b.lat, b.lng]], source: "estimate" };
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
        const url = `${OSRM}/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=simplified&geometries=geojson`;
        const r = await fetchImpl(url, { signal: ac.signal, headers: { "User-Agent": "CabLink/1.0 (+https://cab-link-pwa.vercel.app)" } });
        if (r.ok) {
            const j = await r.json();
            const route = j && j.routes && j.routes[0];
            if (route && Number.isFinite(route.distance)) {
                const pts = (route.geometry && route.geometry.coordinates || []).map(([lng, lat]) => [lat, lng]);
                out = { distanceKm: round1(Math.max(route.distance / 1000, straight)), durationMin: Math.max(1, Math.round(route.duration / 60)), geometry: thin(pts, 160), source: "osrm" };
            }
        }
    } catch (e) { /* keep the estimate */ } finally { clearTimeout(timer); }
    if (cache.size > 400) cache.clear();
    cache.set(k, { t: Date.now(), v: out });
    return out;
}

const round1 = n => Math.round(n * 10) / 10;
function thin(pts, max) { if (pts.length <= max) return pts; const step = Math.ceil(pts.length / max); const o = pts.filter((_, i) => i % step === 0); o.push(pts[pts.length - 1]); return o; }

module.exports = { routeBetween, _clear: () => cache.clear() };

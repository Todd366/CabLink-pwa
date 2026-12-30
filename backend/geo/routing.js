// Server-side routing adapter. Production uses a contracted provider or a privately operated OSRM endpoint.
// Public OSRM demo hosts are development-only; never send commercial production traffic to them.
const geo = require("./geo");
const down = new Map();
const isDown = h => down.has(h) && Date.now() - down.get(h) < 2 * 60 * 1000;
const ROAD_FACTOR = 1.3, AVG_KMH = 38;
const fetchImpl = (...a) => (globalThis.__cablinkFetch || fetch)(...a);
const cache = new Map(), TTL_MS = 10 * 60 * 1000;
const HOSTS = () => [process.env.OSRM_URL, ...(process.env.NODE_ENV === "production" ? [] : [
    "https://router.project-osrm.org", "https://routing.openstreetmap.de/routed-car"
])].filter(Boolean).map(h => h.replace(/\/$/, ""));
function key(a, b) { return [a.lat, a.lng, b.lat, b.lng].map(n => Number(n).toFixed(5)).join(","); }
const round1 = n => Math.round(n * 10) / 10;
function thin(pts, max) {
    if (pts.length <= max) return pts;
    const step = Math.ceil(pts.length / max), out = pts.filter((_, i) => i % step === 0);
    out.push(pts[pts.length - 1]); return out;
}
function validGeometry(raw, a, b) {
    if (!Array.isArray(raw) || raw.length < 2) return null;
    const pts = [];
    for (const p of raw) {
        if (!Array.isArray(p) || p.length < 2) return null;
        const lng = Number(p[0]), lat = Number(p[1]);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -26.95 || lat > -17.78 || lng < 19.9 || lng > 29.4) return null;
        pts.push([lat, lng]);
    }
    if (geo.haversineKm(a, { lat: pts[0][0], lng: pts[0][1] }) > 2 ||
        geo.haversineKm(b, { lat: pts.at(-1)[0], lng: pts.at(-1)[1] }) > 2) return null;
    return thin(pts, 160);
}
async function mapTilerRoute(a, b, timeoutMs) {
    const apiKey = String(process.env.MAPTILER_API_KEY || "").trim();
    if (!apiKey) return null;
    const ac = new AbortController(), timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
        const response = await fetchImpl("https://api.maptiler.com/routing/v1/directions?key=" + encodeURIComponent(apiKey), {
            method: "POST", signal: ac.signal,
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({ profile: "car", locations: [{ lon: a.lng, lat: a.lat }, { lon: b.lng, lat: b.lat }],
                profileOptions: { mode: "fastest" }, response: { units: "km", language: "en", additionalData: { detailLevel: "legs" }, encodePoints: false } })
        });
        if (!response.ok) throw new Error("MapTiler routing " + response.status);
        const data = await response.json(), route = data && data.route, summary = route && route.summary;
        const distanceKm = Number(summary && summary.totalLength), durationSeconds = Number(summary && summary.totalTime);
        const raw = (route && Array.isArray(route.legs) ? route.legs : []).flatMap(leg => leg.geometry || []);
        const geometry = validGeometry(raw, a, b);
        if (!geometry || !Number.isFinite(distanceKm) || distanceKm <= 0 || !Number.isFinite(durationSeconds) ||
            durationSeconds <= 0 || distanceKm < geo.haversineKm(a, b)) throw new Error("MapTiler returned invalid route data");
        return { distanceKm: round1(distanceKm), durationMin: Math.max(1, Math.round(durationSeconds / 60)), geometry, source: "maptiler" };
    } finally { clearTimeout(timer); }
}
async function routeBetween(a, b, { timeoutMs = 3500 } = {}) {
    const k = key(a, b), hit = cache.get(k);
    if (hit && Date.now() - hit.t < TTL_MS) return hit.v;
    const straight = geo.haversineKm(a, b);
    let out = { distanceKm: round1(Math.max(straight * ROAD_FACTOR, straight)), durationMin: Math.max(1, Math.round(straight * ROAD_FACTOR / AVG_KMH * 60)), geometry: [[a.lat, a.lng], [b.lat, b.lng]], source: "estimate" };
    if (process.env.MAPTILER_API_KEY) {
        try { out = await mapTilerRoute(a, b, timeoutMs); } catch (error) { /* never fall through to an uncontracted demo router */ }
    } else {
        for (const host of HOSTS().filter(h => !isDown(h))) {
            const ac = new AbortController(), timer = setTimeout(() => ac.abort(), timeoutMs);
            try {
                const url = host + "/route/v1/driving/" + a.lng + "," + a.lat + ";" + b.lng + "," + b.lat + "?overview=simplified&geometries=geojson";
                const response = await fetchImpl(url, { signal: ac.signal, headers: { "User-Agent": "CabLink/1.0 (+https://cab-link-pwa.vercel.app)" } });
                if (!response.ok) throw new Error("router " + response.status);
                const data = await response.json(), route = data && data.routes && data.routes[0];
                if (!route || !Number.isFinite(route.distance) || !Number.isFinite(route.duration) || route.duration <= 0) throw new Error("no route");
                const geometry = validGeometry(route.geometry && route.geometry.coordinates, a, b);
                if (!geometry) throw new Error("invalid route geometry");
                out = { distanceKm: round1(Math.max(route.distance / 1000, straight)), durationMin: Math.max(1, Math.round(route.duration / 60)), geometry, source: "osrm" };
                break;
            } catch (error) { down.set(host, Date.now()); } finally { clearTimeout(timer); }
        }
    }
    if (cache.size > 400) cache.clear();
    cache.set(k, { t: Date.now(), v: out }); return out;
}
// MapTiler Directions has no OSRM-compatible nearest-road endpoint. Production snapping needs private OSRM.
async function nearestRoad(p, { timeoutMs = 2500 } = {}) {
    const hosts = process.env.OSRM_URL ? [process.env.OSRM_URL.replace(/\/$/, "")] :
        (process.env.NODE_ENV === "production" ? [] : HOSTS());
    for (const host of hosts.filter(h => !isDown(h))) {
        const ac = new AbortController(), timer = setTimeout(() => ac.abort(), timeoutMs);
        try {
            const response = await fetchImpl(host + "/nearest/v1/driving/" + p.lng + "," + p.lat + "?number=1", { signal: ac.signal });
            if (!response.ok) throw new Error("router " + response.status);
            const data = await response.json(), waypoint = data && data.waypoints && data.waypoints[0];
            if (!waypoint || !Array.isArray(waypoint.location) || !Number.isFinite(waypoint.distance)) throw new Error("no road");
            return { lat: waypoint.location[1], lng: waypoint.location[0], metres: Math.round(waypoint.distance), road: waypoint.name ? String(waypoint.name).slice(0, 80) : "" };
        } catch (error) { down.set(host, Date.now()); } finally { clearTimeout(timer); }
    }
    return null;
}
module.exports = { routeBetween, nearestRoad, _clear: () => { cache.clear(); down.clear(); } };

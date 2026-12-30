// Place search and reverse geocoding. Production uses Geoapify; public Photon is development-only.
const PHOTON = process.env.PHOTON_URL || "https://photon.komoot.io/api/";
const BBOX = [19.9, -26.95, 29.4, -17.78];
const fetchImpl = (...a) => (globalThis.__cablinkFetch || fetch)(...a);
const cache = new Map();
const inBw = (lat, lng) => lat >= BBOX[1] && lat <= BBOX[3] && lng >= BBOX[0] && lng <= BBOX[2];
const norm = s => String(s || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
const regionOf = p => String(p.city || p.district || p.county || p.state || "Botswana").slice(0, 60);
function normalizeGeoapify(p) {
    if (!p || (p.country_code && String(p.country_code).toLowerCase() !== "bw")) return null;
    const lat = Number(p.lat), lng = Number(p.lon), name = p.name || p.address_line1 || p.formatted;
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lng) || !inBw(lat, lng)) return null;
    return { name: String(name).slice(0, 80), region: regionOf(p), lat, lng, source: "map" };
}
async function geoapifyRequest(url, timeoutMs = 3000) {
    const ac = new AbortController(), timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
        const response = await fetchImpl(url, { signal: ac.signal, headers: { Accept: "application/json" } });
        if (!response.ok) return null;
        return await response.json();
    } finally { clearTimeout(timer); }
}
async function remoteMatches(q, near) {
    const apiKey = String(process.env.GEOAPIFY_API_KEY || "").trim();
    const cacheKey = norm(q) + "|" + (near && inBw(near.lat, near.lng) ? Number(near.lat).toFixed(2) + "," + Number(near.lng).toFixed(2) : "bw");
    const hit = cache.get(cacheKey);
    if (hit && Date.now() - hit.t < 10 * 60 * 1000) return hit.v;
    if (apiKey) {
        const params = new URLSearchParams({ text: q, filter: "countrycode:bw", limit: "8", lang: "en", format: "json", apiKey });
        if (near && inBw(near.lat, near.lng)) params.set("bias", "proximity:" + near.lng + "," + near.lat);
        try {
            const data = await geoapifyRequest("https://api.geoapify.com/v1/geocode/search?" + params.toString());
            const out = (data && Array.isArray(data.results) ? data.results : []).map(normalizeGeoapify).filter(Boolean);
            if (cache.size > 300) cache.clear();
            cache.set(cacheKey, { t: Date.now(), v: out });
            return out;
        } catch (error) { return []; }
    }
    if (process.env.NODE_ENV === "production") return [];
    const ac = new AbortController(), timer = setTimeout(() => ac.abort(), 3000);
    try {
        const bias = near && inBw(near.lat, near.lng) ? near : { lat: -24.6541, lng: 25.9086 };
        const url = PHOTON + "?q=" + encodeURIComponent(q) + "&limit=8&lang=en&lat=" + bias.lat + "&lon=" + bias.lng + "&bbox=" + BBOX.join(",");
        const response = await fetchImpl(url, { signal: ac.signal, headers: { "User-Agent": "CabLink/1.0 (+https://cab-link-pwa.vercel.app)" } });
        if (!response.ok) return [];
        const data = await response.json();
        const out = (data.features || []).map(f => {
            const p = f.properties || {}, c = f.geometry && f.geometry.coordinates || [];
            const lat = Number(c[1]), lng = Number(c[0]), name = p.name || [p.street, p.housenumber].filter(Boolean).join(" ");
            if (!name || !Number.isFinite(lat) || !inBw(lat, lng) || (p.countrycode && String(p.countrycode).toUpperCase() !== "BW")) return null;
            return { name: String(name).slice(0, 80), region: regionOf({ city: p.city, district: p.district, county: p.county, state: p.state }), lat, lng, source: "map" };
        }).filter(Boolean);
        if (cache.size > 300) cache.clear();
        cache.set(cacheKey, { t: Date.now(), v: out });
        return out;
    } catch (error) { return []; } finally { clearTimeout(timer); }
}
async function reverseLookup(lat, lng) {
    const apiKey = String(process.env.GEOAPIFY_API_KEY || "").trim();
    if (apiKey) {
        const params = new URLSearchParams({ lat: String(lat), lon: String(lng), format: "json", limit: "1", apiKey });
        try {
            const data = await geoapifyRequest("https://api.geoapify.com/v1/geocode/reverse?" + params.toString());
            const p = data && data.results && data.results[0];
            const normalized = normalizeGeoapify(p);
            return normalized ? { name: normalized.name, region: normalized.region, source: "map" } : null;
        } catch (error) { return null; }
    }
    if (process.env.NODE_ENV === "production") return null;
    const ac = new AbortController(), timer = setTimeout(() => ac.abort(), 3000);
    try {
        const base = PHOTON.replace(/\/api\/?$/, "");
        const response = await fetchImpl(base + "/reverse?lat=" + lat + "&lon=" + lng + "&lang=en", { signal: ac.signal });
        if (!response.ok) return null;
        const data = await response.json(), p = data.features && data.features[0] && data.features[0].properties;
        if (!p || (p.countrycode && String(p.countrycode).toUpperCase() !== "BW")) return null;
        const name = p.name || [p.housenumber, p.street].filter(Boolean).join(" ") || p.district || p.city;
        return name ? { name: String(name).slice(0, 80), region: regionOf(p), source: "map" } : null;
    } catch (error) { return null; } finally { clearTimeout(timer); }
}
module.exports = { PHOTON, BBOX, fetchImpl, inBw, norm, remoteMatches, reverseLookup };

// Place lookup against the Photon map service, shared by the passenger app and the Digital Mall hand-off.
const PHOTON = process.env.PHOTON_URL || "https://photon.komoot.io/api/";
const BBOX = [19.9, -26.95, 29.4, -17.78];   // Botswana: minLng, minLat, maxLng, maxLat
// tests can swap the network call through globalThis.__cablinkFetch
const fetchImpl = (...a) => (globalThis.__cablinkFetch || fetch)(...a);
const cache = new Map();

const inBw = (lat, lng) => lat >= BBOX[1] && lat <= BBOX[3] && lng >= BBOX[0] && lng <= BBOX[2];
const norm = s => String(s || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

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


module.exports = { PHOTON, BBOX, fetchImpl, inBw, norm, remoteMatches };

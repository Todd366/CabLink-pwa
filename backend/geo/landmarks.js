// Landmarks near a point, from OpenStreetMap through the Overpass service: malls, hospitals, transport hubs,
// schools, markets, police, hotels. Real data with real coordinates, cached for a day, and it never blocks anything:
// if no Overpass server answers the list is simply empty.
const { fetchImpl, inBw } = require("./photon");

const HOSTS = [process.env.OVERPASS_URL, "https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"].filter(Boolean);
const down = new Map();
const isDown = h => down.has(h) && Date.now() - down.get(h) < 5 * 60 * 1000;
const cache = new Map();
const DAY = 24 * 60 * 60 * 1000;
const CAPS = { mall: 8, hospital: 8, transport: 10, education: 8, market: 6, police: 4, hotel: 8 };
const TOTAL = 45;
const cell = v => Math.round(v * 100) / 100;     // about 1 km, so nearby requests share one answer

function classify(tags = {}) {
    if (tags.shop === "mall") return "mall";
    if (tags.amenity === "hospital" || tags.amenity === "clinic") return "hospital";
    if (tags.amenity === "bus_station" || tags.railway === "station" || tags.aeroway === "terminal" || tags.public_transport === "station") return "transport";
    if (tags.amenity === "university" || tags.amenity === "college" || tags.amenity === "school") return "education";
    if (tags.amenity === "marketplace") return "market";
    if (tags.amenity === "police") return "police";
    if (tags.tourism === "hotel") return "hotel";
    return null;
}

function query(lat, lng, r) {
    const a = `(around:${r},${lat},${lng})`;
    return `[out:json][timeout:8];(nwr${a}[shop=mall];nwr${a}[amenity~"^(hospital|clinic|bus_station|university|college|school|marketplace|police)$"];nwr${a}[tourism=hotel];nwr${a}[railway=station];nwr${a}[aeroway=terminal];nwr${a}[public_transport=station];);out center 150;`;
}

function km(a, b) {
    const R = 6371, rad = x => x * Math.PI / 180;
    const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
}

function shape(elements, centre) {
    const seen = new Set(), counts = {}, out = [];
    const items = (elements || []).map(e => {
        const tags = e.tags || {}, type = classify(tags), name = String(tags.name || "").trim().slice(0, 70);
        const lat = Number(e.lat ?? (e.center && e.center.lat)), lng = Number(e.lon ?? (e.center && e.center.lon));
        return { id: e.type + e.id, name, type, lat, lng };
    }).filter(x => x.name && x.type && Number.isFinite(x.lat) && Number.isFinite(x.lng) && inBw(x.lat, x.lng));
    items.sort((a, b) => km(centre, a) - km(centre, b));
    for (const x of items) {
        const key = x.type + "|" + x.name.toLowerCase();
        if (seen.has(key)) continue;
        if ((counts[x.type] || 0) >= CAPS[x.type]) continue;
        seen.add(key); counts[x.type] = (counts[x.type] || 0) + 1; out.push(x);
        if (out.length >= TOTAL) break;
    }
    return out;
}

async function landmarksNear(lat, lng) {
    const centre = { lat: cell(lat), lng: cell(lng) };
    const key = centre.lat + "," + centre.lng, hit = cache.get(key);
    if (hit && Date.now() - hit.t < DAY) return hit.v;
    for (const host of HOSTS.filter(h => !isDown(h))) {
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), 9000);
        try {
            const r = await fetchImpl(host, { method: "POST", signal: ac.signal, headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "CabLink/1.0 (+https://cab-link-pwa.vercel.app)" }, body: "data=" + encodeURIComponent(query(centre.lat, centre.lng, 1800)) });
            if (!r.ok) throw new Error("overpass " + r.status);
            const j = await r.json();
            const v = shape(j.elements, centre);
            if (cache.size > 200) cache.clear();
            cache.set(key, { t: Date.now(), v });
            return v;
        } catch (e) { down.set(host, Date.now()); } finally { clearTimeout(timer); }
    }
    return [];
}

module.exports = { landmarksNear, classify, shape, _clear: () => { cache.clear(); down.clear(); } };

// Small pure helpers for the map: where a car is heading, and where it is part-way along a short move.
const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;

// Compass heading in degrees (0 = north, 90 = east) from point a to point b.
export function bearing(a, b) {
    const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
    const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
    return (deg(Math.atan2(y, x)) + 360) % 360;
}

export function metres(a, b) {
    const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

export const easeOut = t => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);

// A point part-way (t from 0 to 1) between a and b. Short moves only, so a straight line is right.
export function lerpPoint(a, b, t) {
    return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
}

// Which new position belongs to which existing car: nearest first, never further than maxM. Returns [[newIndex, oldIndex|-1], ...].
export function matchCars(olds, news, maxM = 400) {
    const used = new Set(), out = [];
    news.forEach((n, i) => {
        let best = -1, bestD = maxM;
        olds.forEach((o, j) => { if (used.has(j)) return; const d = metres(o, n); if (d < bestD) { bestD = d; best = j; } });
        if (best >= 0) used.add(best);
        out.push([i, best]);
    });
    return out;
}

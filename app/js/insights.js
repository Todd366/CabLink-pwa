// Plain facts worked out from a driver's own completed trips. Nothing is guessed: no trips, no insight.
export const keptOf = r => (Number(r.driverEarns) > 0 ? Number(r.driverEarns) : null);

export function keptTotal(rides) {
    let sum = 0, missing = 0;
    for (const r of rides) { const k = keptOf(r); if (k == null) missing++; else sum += k; }
    return { sum, missing };
}

// The weekday and 3-hour window where this driver kept the most, only when it happened on at least `minTrips` trips.
export function bestWindow(rides, minTrips = 2) {
    const b = {};
    for (const r of rides) {
        const k = keptOf(r), d = new Date(r.createdAt);
        if (k == null || isNaN(d)) continue;
        const key = d.getDay() + "-" + Math.floor(d.getHours() / 3);
        (b[key] = b[key] || { day: d.getDay(), from: Math.floor(d.getHours() / 3) * 3, n: 0, total: 0 });
        b[key].n++; b[key].total += k;
    }
    const best = Object.values(b).filter(x => x.n >= minTrips).sort((x, y) => y.total - x.total)[0];
    return best ? { day: best.day, from: best.from, to: best.from + 3, n: best.n, total: best.total } : null;
}

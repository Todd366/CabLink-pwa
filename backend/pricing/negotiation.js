// Fair negotiation: the server works out the fair fare from the road distance; the rider may
// offer a price and drivers may counter, but only inside a band around the fair fare, so
// neither side can be pushed below running costs or charged far above the fair price.
const FLOOR = Number(process.env.OFFER_FLOOR) > 0 ? Number(process.env.OFFER_FLOOR) : 0.85;
const CEIL = Number(process.env.OFFER_CEIL) > 1 ? Number(process.env.OFFER_CEIL) : 1.30;
const MIN_ABS = 10;

const price = v => { const n = Number(v); return Number.isFinite(n) ? Math.round(n) : NaN; };
function band(fair) {
    const f = Number(fair) || 0;
    const min = Math.max(MIN_ABS, Math.ceil(f * FLOOR));
    return { min, max: Math.max(min, Math.floor(f * CEIL)) };
}
const inBand = (fair, p) => Number.isInteger(p) && p >= band(fair).min && p <= band(fair).max;
module.exports = { FLOOR, CEIL, MIN_ABS, band, inBand, price };

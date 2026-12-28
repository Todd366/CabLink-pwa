const router = require("express").Router();
const { safeEqual } = require("../middleware/security");
const rideEngine = require("../canonical/ride_engine");
const geo = require("../geo/geo");
const { calcFare } = require("../pricing/fare");
const routing = require("../geo/routing");
const photon = require("../geo/photon");

// A shop sends addresses as text. Known places first, then the map service, so a delivery is priced by
// real road distance instead of a flat fee. Unknown address = no distance, and we say so.
async function pointFor(label) {
    const known = geo.coordsFromLabel(label);
    if (known) return known;
    const q = String(label || "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (q.length < 3) return null;
    const hits = await photon.remoteMatches(q, null);
    return hits[0] ? { lat: hits[0].lat, lng: hits[0].lng } : null;
}

// ============================================================
// DIGITAL MALL (bstm-marketplace-app) INTEGRATION
//
// This lets any other BSTM Ecosystem property — starting with
// the Digital Mall marketplace — hand a delivery task to CabLink
// and have it dispatched through the exact same real driver
// network as a normal passenger ride (same map, same accept
// flow, same THB reward pipeline). It is NOT a separate system —
// a marketplace task IS a canonical ride, just tagged with
// source: "digital_mall" and taskType: "delivery" so the driver
// app and admin panel can show it differently.
//
// AUTH: server-to-server only. Requires a shared secret in the
// x-marketplace-key header, set via MARKETPLACE_API_KEY in .env.
// This is NOT meant to be called from a browser — it's meant to
// be called from the Digital Mall's own backend.
// ============================================================

const MARKETPLACE_API_KEY = process.env.MARKETPLACE_API_KEY || "";

function requireMarketplaceAuth(req, res, next) {
    if (!MARKETPLACE_API_KEY) {
        return res.status(503).json({
            success: false,
            error: "Marketplace integration not configured — set MARKETPLACE_API_KEY in .env"
        });
    }

    if (!safeEqual(req.headers["x-marketplace-key"], MARKETPLACE_API_KEY)) {
        return res.status(401).json({ success: false, error: "Invalid marketplace API key" });
    }

    next();
}

// POST /api/marketplace/tasks
//
// body: {
//   orderId: string          — Digital Mall's own order/reference ID (required)
//   pickup: string            — where the driver collects the item (required)
//   dropoff: string           — where it's delivered (required)
//   itemDescription: string   — what's being delivered
//   customerName: string
//   customerPhone: string
//   fare: number               — BWP amount, in whole units
//   notes: string
// }
//
// Returns the created ride, including its id, which the
// marketplace should store to poll status later.
router.post("/marketplace/tasks", requireMarketplaceAuth, async (req, res) => {
    try {
        const {
            orderId,
            pickup,
            dropoff,
            itemDescription,
            customerName,
            customerPhone,
            fare,
            notes
        } = req.body || {};

        if (!orderId || !pickup || !dropoff) {
            return res.status(400).json({
                success: false,
                error: "orderId, pickup, and dropoff are required"
            });
        }

        // Road distance from the two addresses, so the driver sees a real fare and distance.
        // If either address cannot be placed on the map the ride is created with no distance and
        // the shop's own fare (or the flat minimum), and is marked distanceKnown: false.
        const [a, b] = await Promise.all([pointFor(pickup), pointFor(dropoff)]);
        let km = 0;
        if (a && b) {
            const r = await routing.routeBetween(a, b);
            km = r && r.distanceKm > 0 ? Math.max(1, r.distanceKm) : 0;
        }
        const given = Number(fare);
        const price = given > 0 && given <= 20000 ? Math.round(given) : (km ? calcFare({ distanceKm: km, taskType: "delivery" }).total : 25);
        const phone = String(customerPhone || "").replace(/[^\d+]/g, "").slice(0, 16) || null;

        // Idempotent: a retry or double click for the same Mall order returns the ride that already exists.
        const prior = (await rideEngine.getAllRides()).find(r => r && r.source === "digital_mall" && String(r.externalRef) === String(orderId) && r.status !== "CANCELLED");
        if (prior) return res.json({ success: true, ride: prior, statusUrl: `/api/marketplace/tasks/${prior.id}/status`, duplicate: true });

        const created = await rideEngine.createRide({
            pickup,
            dropoff,
            distanceKm: km,
            customerPhone: phone,
            fare: price,
            notes: [itemDescription, notes].filter(Boolean).join(" — "),
            source: "digital_mall",
            taskType: "delivery",
            externalRef: orderId,
            passenger: customerName || "Digital Mall customer",
            passengerName: customerName || null
        });

        // Put the order in front of drivers (the app does the same for its own rides).
        const moved = await rideEngine.transition(created.id, "MATCHING");
        const ride = moved && moved.success ? moved.ride : created;

        res.json({
            success: true,
            ride,
            distanceKnown: km > 0,
            statusUrl: `/api/marketplace/tasks/${ride.id}/status`
        });

    } catch (error) {
        res.status(500).json({ success: false, error: "Unable to process marketplace task" });
    }
});

// GET /api/marketplace/tasks/:id/status
router.get("/marketplace/tasks/:id/status", requireMarketplaceAuth, async (req, res) => {
    try {
        const ride = await rideEngine.getRide(req.params.id);

        if (!ride) {
            return res.status(404).json({ success: false, error: "Task not found" });
        }

        res.json({
            success: true,
            taskId: ride.id,
            externalRef: ride.externalRef,
            status: ride.status,
            driverName: ride.driverName || null,
            updatedAt: ride.updatedAt
        });

    } catch (error) {
        res.status(500).json({ success: false, error: "Unable to process marketplace task" });
    }
});

module.exports = router;

// =========================================
// CABLINK DRIVER ONLINE API
// =========================================
//
// PATCH 12: rewired onto the persistent driver registry
// (backend/services/driver_registry_service.js) instead of a
// plain in-memory array. The array approach lost every online
// driver on each Vercel serverless cold start, which meant ride
// matching could silently see zero drivers in production even
// with real drivers logged in and online. See
// driver_registry_service.js for the LOCAL/FIRESTORE dual-mode
// persistence this now goes through.
// =========================================

const express = require("express");
const router = express.Router();
const sec = require("../middleware/security");

const registry = require("../services/driver_registry_service");
const applications = require("../services/driver_application_service");
const vehicles = require("../services/vehicle_service");

// GET ONLINE DRIVERS

router.get("/drivers/online", sec.requireAdmin, async (req, res) => {
    try {
        const drivers = await registry.all();
        res.json({ success: true, drivers });
    } catch (error) {
        res.status(500).json({ success: false, error: "Unable to update driver availability" });
    }
});

// DRIVER GO ONLINE
//
// Gated on driver-application approval: an account can only go
// online (and therefore appear in matching / receive ride
// requests) if their driver application has status APPROVED.
// Without this check, any account — including one that never
// applied at all — could mark itself online and start receiving
// real ride requests. This enforces Role 2's "not allowed to go
// online until approved" rule from the architecture doc.
//
// Uses driver.id from the request body (the logged-in account's
// real id, set by the frontend — see the `driver` object built
// in frontend/index.html's goOnline flow) rather than requiring
// a Bearer token, since this endpoint doesn't send one today. An
// anonymous/local-only id (the "DRV-<timestamp>" fallback used
// when nobody is logged in) will correctly fail this check, since
// no driver application will exist for it.

router.post("/drivers/online", sec.requireRole("APPROVED_DRIVER"), async (req, res) => {
    try {
        const body = req.body || {};
        const hasLat = body.lat !== undefined && body.lat !== null && body.lat !== "";
        const hasLng = body.lng !== undefined && body.lng !== null && body.lng !== "";
        if (hasLat !== hasLng) {
            return res.status(400).json({ success: false, error: "Both latitude and longitude are required together" });
        }
        const lat = hasLat ? Number(body.lat) : null;
        const lng = hasLng ? Number(body.lng) : null;
        if (hasLat && (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180)) {
            return res.status(400).json({ success: false, error: "Location coordinates are invalid" });
        }

        // Accept only the driver's current location. Identity, role and registry
        // fields always come from the authenticated account and server state.
        const driver = { id: req.account.id, name: req.account.name };
        if (hasLat) Object.assign(driver, { lat, lng });

        const approved = await applications.isApprovedDriver(driver.id);

        if (!approved) {
            return res.status(403).json({
                success: false,
                error: "Driver application not approved yet"
            });
        }

        const vehicle = await vehicles.getVehicleByAccountId(driver.id);
        if (!vehicle || vehicle.verificationStatus !== "VERIFIED") {
            return res.status(403).json({
                success: false,
                error: "A verified vehicle is required before going online"
            });
        }

        const result = await registry.goOnline(driver);
        res.json({ success: true, driver: result });
    } catch (error) {
        res.status(500).json({ success: false, error: "Unable to update driver availability" });
    }
});

// DRIVER GO OFFLINE

router.post("/drivers/offline", sec.requireAuth, async (req, res) => {
    try {
        const id = req.account.id;

        if (!id) {
            return res.status(400).json({ success: false, error: "id is required" });
        }

        await registry.goOffline(id);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false, error: "Unable to update driver availability" });
    }
});

// How many drivers are online (optionally within 25 km of a point).
// Counts only: no identities or exact positions are shared with riders.
router.get("/drivers/nearby-count", sec.requireAuth, async (req, res) => {
    try {
        const geo = require("../geo/geo");
        const all = (await registry.all()).filter(d => d.status === "ONLINE" && Date.now() - new Date(d.updatedAt || 0).getTime() < 10 * 60000);
        const lat = Number(req.query.lat), lng = Number(req.query.lng);
        const point = Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
        const near = point ? all.filter(d => Number.isFinite(Number(d.lat)) && geo.haversineKm(point, { lat: Number(d.lat), lng: Number(d.lng) }) <= 25) : all;
        res.json({ success: true, count: near.length, total: all.length });
    } catch (e) { res.status(500).json({ success: false, error: "Failed to count drivers" }); }
});

// Approximate positions of online drivers for the rider's map (about 200 m grid, no identities).
router.get("/drivers/nearby", sec.requireAuth, async (req, res) => {
    try {
        const geo = require("../geo/geo");
        const lat = Number(req.query.lat), lng = Number(req.query.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return res.json({ success: true, drivers: [] });
        const snap = n => Math.round(Number(n) / 0.002) * 0.002;
        const centre = { lat, lng };
        const drivers = (await registry.all())
            .filter(d => d.status === "ONLINE" && Date.now() - new Date(d.updatedAt || 0).getTime() < 10 * 60000 && Number.isFinite(Number(d.lat)) && Number.isFinite(Number(d.lng)))
            .map(d => ({ driver: d, distanceKm: geo.haversineKm(centre, { lat: Number(d.lat), lng: Number(d.lng) }) }))
            .filter(x => x.distanceKm <= 15)
            .sort((a, b) => a.distanceKm - b.distanceKm)
            .slice(0, 15)
            .map(x => ({ lat: snap(x.driver.lat), lng: snap(x.driver.lng) }));
        res.json({ success: true, drivers });
    } catch (e) { res.status(500).json({ success: false, error: "Failed to load drivers" }); }
});

module.exports = router;

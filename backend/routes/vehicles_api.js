// ============================================================
// VEHICLES API
//
// GET   /api/vehicles/mine              — the logged-in driver's own vehicle
// GET   /api/admin/vehicles             — admin: list all (optional ?status=)
// PATCH /api/admin/vehicles/:id         — admin: correct serviceClass/capacity/
//                                          makeModel/plate, or verify/reject
//
// Same requireAdmin pattern as driver_applications_api.js — accepts
// either the x-admin-key header or a Bearer session whose account
// role is ADMIN.
// ============================================================

const router = require("express").Router();
const vehicles = require("../services/vehicle_service");
const auth = require("../services/auth_service");
const rateLimiter = require("../services/rate_limiter_service");

const { adminKeyValid } = require("../middleware/security");

async function requireAdmin(req, res, next) {
    let account;
    try {
        account = await auth.accountFromRequest(req);
    } catch (error) {
        console.error("[VEHICLE_ADMIN_AUTH] session lookup unavailable:", error);
        return res.status(503).json({ success: false, error: "Admin authentication is temporarily unavailable" });
    }

    if (account && account.role === "ADMIN") {
        req.adminAccount = account;
        return next();
    }

    let limit;
    try {
        limit = await rateLimiter.checkAndRecord({
            key: "admin-key:" + req.ip,
            maxAttempts: 10,
            windowMs: 15 * 60 * 1000
        });
    } catch (error) {
        console.error("[VEHICLE_ADMIN_AUTH] key rate limiter unavailable:", error);
        return res.status(503).json({ success: false, error: "Admin authentication is temporarily unavailable" });
    }
    if (!limit.allowed) {
        return res.status(429).json({ success: false, error: "Too many attempts — try again later" });
    }

    if (adminKeyValid(req)) {
        req.adminAccount = null;
        return next();
    }

    return res.status(401).json({ success: false, error: "Admin access required" });
}

router.get("/vehicles/mine", async (req, res) => {
    try {
        const account = await auth.accountFromRequest(req);
        if (!account) {
            return res.status(401).json({ success: false, error: "Log in first" });
        }

        const vehicle = await vehicles.getVehicleByAccountId(account.id);
        res.json({ success: true, vehicle: vehicle || null });
    } catch (error) {
        res.status(500).json({ success: false, error: "Unable to process vehicle request" });
    }
});

router.get("/admin/vehicles", requireAdmin, async (req, res) => {
    try {
        res.json({
            success: true,
            vehicles: await vehicles.listVehicles(req.query.status)
        });
    } catch (error) {
        res.status(500).json({ success: false, error: "Unable to process vehicle request" });
    }
});

router.patch("/admin/vehicles/:id", requireAdmin, async (req, res) => {
    try {
        const updated = await vehicles.updateVehicle(
            req.params.id,
            req.body || {},
            req.adminAccount ? req.adminAccount.id : null
        );
        res.json({ success: true, vehicle: updated });
    } catch (error) {
        res.status(404).json({ success: false, error: "Vehicle record was not found" });
    }
});

module.exports = router;

// ============================================================
// DRIVER APPLICATIONS API
//
// PATCH 13: driver_application_service.js's functions are now
// async (Firestore-capable), so every handler here needs
// await + try/catch instead of calling them synchronously.
// Same routes, same response shapes — just correctly awaited.
// ============================================================

const router = require("express").Router();
const sec = require("../middleware/security");
const applications = require("../services/driver_application_service");
const auth = require("../services/auth_service");
const rateLimiter = require("../services/rate_limiter_service");

const { adminKeyValid } = require("../middleware/security");

// requireAdmin now accepts EITHER:
//   - the x-admin-key header (unchanged, kept for admin.html /
//     scripting / recovery if session auth is ever broken), OR
//   - a valid Bearer session token whose account.role === "ADMIN"
// This is what lets admin capability live inside the main app
// (using the same login every other screen uses) instead of a
// separate page with a typed-in key as the only option.
async function requireAdmin(req, res, next) {
    // Check the session-token path first — a valid Bearer token
    // isn't a short guessable secret (logging in to get one is
    // already rate-limited separately), so a legitimate admin
    // making many requests in a session should never be throttled
    // here. Fail closed if identity storage is unavailable.
    let account;
    try {
        account = await auth.accountFromRequest(req);
    } catch (error) {
        console.error("[ADMIN_AUTH] session lookup unavailable:", error);
        return res.status(503).json({ success: false, error: "Admin authentication is temporarily unavailable" });
    }

    if (account && account.role === "ADMIN") {
        return next();
    }

    // Only the x-admin-key path is actually guessable — one static
    // shared secret with no other protection — so only requests
    // relying on it get rate-limited. A limiter outage must also
    // fail closed rather than becoming an unhandled async rejection.
    let limit;
    try {
        limit = await rateLimiter.checkAndRecord({
            key: "admin-key:" + req.ip,
            maxAttempts: 10,
            windowMs: 15 * 60 * 1000
        });
    } catch (error) {
        console.error("[ADMIN_AUTH] key rate limiter unavailable:", error);
        return res.status(503).json({ success: false, error: "Admin authentication is temporarily unavailable" });
    }
    if (!limit.allowed) {
        return res.status(429).json({ success: false, error: "Too many attempts — try again later" });
    }

    if (adminKeyValid(req)) {
        return next();
    }

    return res.status(401).json({ success: false, error: "Admin access required" });
}

// PIN recovery is a high-impact account takeover operation. Unlike
// routine administration, it must always require the raw bootstrap key;
// an ADMIN session alone is deliberately insufficient.
async function requireAdminKey(req, res, next) {
    let limit;
    try {
        limit = await rateLimiter.checkAndRecord({
            key: "admin-key:" + req.ip,
            maxAttempts: 10,
            windowMs: 15 * 60 * 1000
        });
    } catch (error) {
        console.error("[ADMIN_AUTH] key rate limiter unavailable:", error);
        return res.status(503).json({ success: false, error: "Admin authentication is temporarily unavailable" });
    }
    if (!limit.allowed) {
        return res.status(429).json({ success: false, error: "Too many attempts — try again later" });
    }
    if (!adminKeyValid(req)) {
        return res.status(401).json({ success: false, error: "Admin key required" });
    }
    return next();
}

router.get("/drivers/application-status", sec.requireAuth, async (req, res) => {
    try {
        const phone = String(req.account.phone || "").replace(/[^\d+]/g, "");

        if (!phone) {
            return res.status(400).json({ success: false, error: "phone query param required" });
        }

        const all = await applications.list();
        const mine = all
            .filter(a => a.phone === phone)
            .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

        res.json({
            success: true,
            status: mine[0] ? mine[0].status : "NONE"
        });
    } catch (error) {
        res.status(500).json({ success: false, error: "Unable to process driver application request" });
    }
});

router.post("/drivers/apply", sec.requireAuth, sec.limit("driver-apply", 3, 24 * 60 * 60 * 1000), async (req, res) => {
    try {
        const application = await applications.apply(Object.assign({}, req.body || {}, { name: req.account.name, phone: req.account.phone }));
        res.json({ success: true, application });
    } catch (error) {
        res.status(error.status || 400).json({ success: false, error: sec.publicError(error, "Unable to process driver application request") });
    }
});

router.get("/admin/driver-applications", requireAdmin, async (req, res) => {
    try {
        res.json({
            success: true,
            applications: await applications.list(req.query.status)
        });
    } catch (error) {
        res.status(500).json({ success: false, error: "Unable to process driver application request" });
    }
});

router.post("/admin/driver-applications/:id/approve", requireAdmin, async (req, res) => {
    try {
        res.json({ success: true, application: await applications.setStatus(req.params.id, "APPROVED") });
    } catch (error) {
        res.status(error.status || 500).json({
            success: false,
            error: error.status === 404 ? "Requested driver application record was not found"
                : error.status === 400 || error.status === 409 ? error.message
                : "Unable to complete driver approval"
        });
    }
});

router.post("/admin/driver-applications/:id/reject", requireAdmin, async (req, res) => {
    try {
        res.json({ success: true, application: await applications.setStatus(req.params.id, "REJECTED") });
    } catch (error) {
        res.status(error.status || 500).json({
            success: false,
            error: error.status === 404 ? "Requested driver application record was not found"
                : error.status === 400 || error.status === 409 ? error.message
                : "Unable to complete driver rejection"
        });
    }
});

router.get("/admin/accounts", requireAdmin, async (req, res) => {
    try {
        res.json({ success: true, accounts: await auth.allAccounts() });
    } catch (error) {
        res.status(500).json({ success: false, error: "Unable to process driver application request" });
    }
});

// ============================================================
// ADMIN: RESET SOMEONE'S PIN
// ============================================================
// For a rider or driver who is locked out (no SMS provider yet). Makes a random 6-digit temporary PIN, shows
// it once to the admin, who passes it on; the person then changes it in Account. Admin accounts cannot be
// reset this way, so one admin cannot take over another; those need the raw ADMIN_KEY.
router.post("/admin/accounts/:id/reset-pin", requireAdminKey, async (req, res) => {
    try {
        const accounts = await auth.allAccounts();
        const target = accounts.find(a => a.id === req.params.id);
        if (!target) {
            return res.status(404).json({ success: false, error: "Account not found" });
        }
        if (target.role === "ADMIN") {
            return res.status(403).json({ success: false, error: "Admin accounts can only be reset with the admin key" });
        }
        const admin = await auth.accountFromRequest(req);
        const pin = String(require("crypto").randomInt(100000, 1000000));
        await auth.resetPin(target.phone, pin, admin ? admin.id : null);
        console.log("[ADMIN] PIN reset for", target.id, "by", admin ? admin.id : "?");
        res.json({ success: true, pin, name: target.name, phone: target.phone });
    } catch (error) {
        res.status(error.status || 400).json({ success: false, error: sec.publicError(error, "Unable to process driver application request") });
    }
});

// ============================================================
// ADMIN BOOTSTRAP
// ============================================================
// One-time (or rare) action: promote a logged-in account to the
// ADMIN role. Requires the raw ADMIN_KEY specifically — not just
// an existing admin session — so granting NEW admins always
// requires the key, the same way it always has. Once an account
// is ADMIN, it uses its normal session token for everything else
// above, no key needed day to day.
router.post("/admin/bootstrap", async (req, res) => {
    try {
        // This endpoint always requires the raw key by design (see
        // comment above) — meaning it's always the guessable-secret
        // path, never the session-token exception the other
        // requireAdmin checks make for it.
        const limit = await rateLimiter.checkAndRecord({
            key: "admin-key:" + req.ip,
            maxAttempts: 10,
            windowMs: 15 * 60 * 1000
        });
        if (!limit.allowed) {
            return res.status(429).json({ success: false, error: "Too many attempts — try again later" });
        }

        if (!adminKeyValid(req)) {
            return res.status(401).json({ success: false, error: "Admin key required" });
        }

        const account = await auth.accountFromRequest(req);

        if (!account) {
            return res.status(401).json({ success: false, error: "Log in first, then bootstrap that session" });
        }

        const updated = await auth.setRole(account.id, "ADMIN");
        res.json({ success: true, account: updated });
    } catch (error) {
        res.status(500).json({ success: false, error: "Unable to process driver application request" });
    }
});

module.exports = router;

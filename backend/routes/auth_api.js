const router = require("express").Router();
const auth = require("../services/auth_service");
const rateLimiter = require("../services/rate_limiter_service");
const sec = require("../middleware/security");

router.post("/auth/register", async (req, res) => {
    try {
        // Cheap to spam otherwise — 10 accounts per phone number per
        // hour is generous for a real user, restrictive for a script.
        const phone = String((req.body || {}).phone || "").trim();
        if (phone) {
            const limit = await rateLimiter.checkAndRecord({
                key: "register:" + phone,
                maxAttempts: 10,
                windowMs: 60 * 60 * 1000
            });
            if (!limit.allowed) {
                return res.status(429).json({
                    success: false,
                    error: "Too many attempts — try again in " + limit.retryAfterSeconds + " seconds"
                });
            }
        }
        const account = await auth.register(req.body || {});
        res.json({ success: true, account });
    } catch (error) {
        res.status(error.status || 400).json({ success: false, error: error.status === 503 ? "Security service temporarily unavailable" : sec.publicError(error, "Unable to process request") });
    }
});

router.post("/auth/login", async (req, res) => {
    try {
        // A PIN can be as short as 4 digits — 10,000 combinations,
        // trivially brute-forceable with no protection at all. 5
        // attempts per 15 minutes per phone number is enough for a
        // real person who fat-fingered their PIN twice, nowhere near
        // enough to brute-force it.
        const phone = String((req.body || {}).phone || "").trim();
        if (phone) {
            const perDevice = await rateLimiter.checkAndRecord({ key: "login:" + phone + ":" + req.ip, maxAttempts: 5, windowMs: 15 * 60 * 1000 });
            const perPhone = perDevice.allowed ? await rateLimiter.checkAndRecord({ key: "login-phone:" + phone, maxAttempts: 10, windowMs: 60 * 60 * 1000 }) : perDevice;
            const limit = perDevice.allowed ? perPhone : perDevice;
            if (!limit.allowed) {
                return res.status(429).json({
                    success: false,
                    error: "Too many attempts — try again in " + limit.retryAfterSeconds + " seconds"
                });
            }
        }
        const result = await auth.login(req.body || {});
        res.json({ success: true, ...result });
    } catch (error) {
        res.status(error.status || 401).json({ success: false, error: sec.publicError(error, "Unable to authenticate") });
    }
});



router.post("/auth/logout", async (req, res) => {
    try {
        const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
        if (token) await auth.revokeSession(token);
        res.json({ success: true });
    } catch (error) {
        res.status(error.status || 503).json({
            success: false,
            error: error.status === 503 ? "Session service temporarily unavailable" : "Unable to end session"
        });
    }
});



// Export the authenticated user's CabLink data. Secrets, session tokens,
// PIN material and push credentials are deliberately excluded.
function safeExport(value) {
    const blocked = new Set(["pin", "pinhash", "pinsalt", "token", "tokenhash", "authorization", "secret", "privatekey", "pushsubscriptions", "subscription"]);
    if (Array.isArray(value)) return value.map(safeExport);
    if (!value || typeof value !== "object") return value;
    const out = {};
    for (const [key, item] of Object.entries(value)) {
        if (blocked.has(key.toLowerCase())) continue;
        out[key] = safeExport(item);
    }
    return out;
}

router.get("/auth/export", sec.requireAuth, sec.limit("account-export", 2, 60 * 60 * 1000), async (req, res) => {
    try {
        const account = req.account;
        const [allRides, allIncidents, applications, vehicle, wallet, ledger] = await Promise.all([
            require("../canonical/ride_engine").getAllRides(),
            require("../services/incident_service").listIncidentsForAccount(account.id),
            require("../services/driver_application_service").list(),
            require("../services/vehicle_service").getVehicleByAccountId(account.id),
            require("../services/driver_wallet_service").getWallet(account.id),
            require("../services/ledger_store").loadLedger()
        ]);
        const rides = (allRides || []).filter(ride =>
            ride.passengerAccountId === account.id ||
            ride.driverAccountId === account.id ||
            ride.driverId === account.id
        );
        const driverApplications = (applications || []).filter(item => item.accountId === account.id);
        const transactions = (ledger.transactions || []).filter(item =>
            item.passengerAccountId === account.id || item.driverId === account.id || item.driver === account.id
        );
        const payload = safeExport({
            schemaVersion: 1,
            exportedAt: new Date().toISOString(),
            application: "CabLink",
            account,
            rides,
            incidents: allIncidents || [],
            driverApplications,
            vehicle: vehicle || null,
            wallet: wallet || null,
            economyTransactions: transactions
        });
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Content-Disposition", "attachment; filename=\"cablink-my-data.json\"");
        res.setHeader("Cache-Control", "no-store");
        return res.status(200).json(payload);
    } catch (error) {
        console.error("[" + (req.id || "-") + "] account export failed:", error);
        return res.status(500).json({ success: false, error: "Unable to prepare your data export. Please try again." });
    }
});

router.get("/auth/me", async (req, res) => {
    try {
        const account = await auth.accountFromRequest(req);

        if (!account) {
            return res.status(401).json({ success: false, error: "Not logged in" });
        }

        // Real referral counts — computed from actual accounts that
        // registered with this account's code, not a local counter
        // nothing ever incremented.
        const referralStats = await auth.getReferralStats(account.id);

        res.json({ success: true, account: { ...account, referralStats } });
    } catch (error) {
        res.status(500).json({ success: false, error: "Unable to process request" });
    }
});

// ============================================================
// PATCH /api/auth/profile
// Real profile editing (name, avatar). Requires a valid
// session token. Backend half of the real profile page.
// ============================================================
router.patch("/auth/profile", async (req, res) => {
    try {
        const account = await auth.accountFromRequest(req);

        if (!account) {
            return res.status(401).json({ success: false, error: "Not logged in" });
        }

        const updated = await auth.updateProfile(account.id, req.body || {});
        res.json({ success: true, account: updated });
    } catch (error) {
        res.status(error.status || 400).json({ success: false, error: sec.publicError(error, "Unable to process request") });
    }
});

// ============================================================
// PATCH /api/auth/pin
// Real PIN change — requires current PIN, same session-token
// auth as the rest of the account. Nothing in the app could
// change a PIN before this; the Profile page only offered name
// editing.
// ============================================================
router.patch("/auth/pin", async (req, res) => {
    try {
        const account = await auth.accountFromRequest(req);

        if (!account) {
            return res.status(401).json({ success: false, error: "Not logged in" });
        }

        const { currentPin, newPin } = req.body || {};
        const updated = await auth.changePin(account.id, currentPin, newPin);
        res.json({ success: true, account: updated });
    } catch (error) {
        res.status(error.status || 400).json({ success: false, error: sec.publicError(error, "Unable to process request") });
    }
});

// ============================================================
// PATCH /api/auth/wallet
// Persists a connected wallet address to the account — the missing
// link that made real THB rewards impossible for passengers.
// connectWallet() on the frontend used to only keep the address in
// local browser state; the backend had no way to know it existed,
// so no server-side payout (referral bonus, ride-claim reward)
// could ever find where to actually send tokens.
// ============================================================
router.patch("/auth/wallet", sec.limit("wallet-pin", 5, 15 * 60 * 1000), async (req, res) => {
    try {
        const account = await auth.accountFromRequest(req);

        if (!account) {
            return res.status(401).json({ success: false, error: "Not logged in" });
        }

        const { walletAddress, pin } = req.body || {};
        if (!(await auth.verifyPin(account.id, pin))) {
            return res.status(403).json({ success: false, error: "Enter your PIN to change your wallet" });
        }
        const updated = await auth.saveWalletAddress(account.id, walletAddress);
        res.json({ success: true, account: updated });
    } catch (error) {
        res.status(error.status || 400).json({ success: false, error: sec.publicError(error, "Unable to process request") });
    }
});

router.post("/auth/block", sec.limit("block", 20, 60 * 60 * 1000), async (req, res) => {
    try {
        const account = await auth.accountFromRequest(req);
        if (!account) return res.status(401).json({ success: false, error: "Not logged in" });
        const { accountId, blocked } = req.body || {};
        await auth.setBlock(account.id, String(accountId || ""), blocked !== false);
        res.json({ success: true });
    } catch (error) {
        res.status(error.status || 400).json({ success: false, error: sec.publicError(error, "Unable to process request") });
    }
});

router.delete("/auth/account", sec.limit("account-delete", 3, 60 * 60 * 1000), async (req, res) => {
    try {
        const account = await auth.accountFromRequest(req);
        if (!account) return res.status(401).json({ success: false, error: "Not logged in" });
        await auth.deleteAccount(account.id, (req.body || {}).pin);
        res.json({ success: true });
    } catch (error) {
        res.status(error.status || 400).json({ success: false, error: sec.publicError(error, "Unable to process request") });
    }
});

// ============================================================
// POST /api/admin/reset-pin
// Forgotten-PIN recovery for the pilot (no SMS provider yet).
// Needs the raw ADMIN_KEY, never just a session, and is rate limited.
// ============================================================
router.post("/admin/reset-pin", async (req, res) => {
    try {
        const limit = await rateLimiter.checkAndRecord({ key: "admin-key:" + req.ip, maxAttempts: 10, windowMs: 15 * 60 * 1000 });
        if (!limit.allowed) {
            return res.status(429).json({ success: false, error: "Too many attempts — try again later" });
        }
        if (!sec.adminKeyValid(req)) {
            return res.status(401).json({ success: false, error: "Admin key required" });
        }
        const { phone, newPin } = req.body || {};
        const account = await auth.resetPin(phone, newPin);
        res.json({ success: true, account: { name: account.name, role: account.role } });
    } catch (error) {
        const code = error.status || (/not found/i.test(error.message) ? 404 : 400);
        res.status(code).json({ success: false, error: error.status === 503 ? "Security service temporarily unavailable" : sec.publicError(error, "Unable to process request") });
    }
});

module.exports = router;

const express = require("express");
const path = require("path");
const sec = require("../middleware/security");

const app = express();

// Required for req.ip to reflect the real client address rather than
// Vercel's proxy — without this, every request looks like it comes
// from the same internal IP, which would make any IP-based rate
// limiting (see rate_limiter_service.js) completely meaningless.
// Trust exactly the single Vercel ingress proxy. Trusting the full
// forwarded chain would let a client spoof the left-most X-Forwarded-For value.
app.set("trust proxy", 1);

app.disable("x-powered-by");
app.use(sec.requestId);
app.use(sec.requestResponseLog);
app.use(sec.securityHeaders);
app.use(sec.cors);
app.use(express.json({ limit: "100kb" }));
app.use("/api", sec.validateJsonBody);
app.use("/api", sec.attachAccount);
app.use("/api", sec.limit("api", 240, 60 * 1000));


// ============================================================
// ROUTES
// ============================================================

const rideRoutes =
    require("../routes/rides");

const canonicalRewardRoutes =
    require("../routes/canonical_reward_api");

const completionRoutes =
    require("../routes/completion_api");

const driverOnlineRoutes =
    require("../routes/driver_online_api");

const geoRoutes =
    require("../routes/geo_api");

const driverWalletRoutes =
    require("../routes/driver_wallet_api");

const driverEconomyRoutes =
    require("../routes/driver_economy_api");

const driverDemandRoutes =
    require("../routes/driver_demand_api");

const authRoutes =
    require("../routes/auth_api");

const driverApplicationRoutes =
    require("../routes/driver_applications_api");

const leaderboardRoutes =
    require("../routes/leaderboard_api");

const pushRoutes =
    require("../routes/push_api");

const marketplaceRoutes =
    require("../routes/marketplace_api");

const safetyRoutes =
    require("../routes/safety_api");

const vehicleRoutes =
    require("../routes/vehicles_api");


// ============================================================
// HEALTH
// ============================================================

function healthResponse(req, res) {

    res.json({
        system: "CabLink API",
        status: "ONLINE",
        version: require("../../package.json").version,
        time: new Date().toISOString()
    });

}


app.get(
    "/health",
    healthResponse
);


app.get(
    "/api/health",
    healthResponse
);

app.get("/api/ready", async (req, res) => {
    const problems = [];
    if (sec.IS_PROD) {
        if ((process.env.ADMIN_KEY || "").length < 16) problems.push("ADMIN_KEY missing or shorter than 16 characters");

        // Rate limiting is deliberately fail-closed and requires Supabase RPC
        // storage even when the primary application records use Firestore.
        if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
            problems.push("Supabase credentials are required for durable atomic rate limiting");
        } else {
            try {
                const rateLimitReady = await require("../supabase/supabase_adapter").rateLimitReady();
                if (!rateLimitReady) problems.push("Atomic rate-limit migration is not installed");
            } catch (error) {
                problems.push("Atomic rate-limit storage is unavailable");
            }
        }

        const accountMode = process.env.CABLINK_ACCOUNT_PERSISTENCE || "LOCAL";
        const durableMode = key => process.env[key] || accountMode;
        const stores = [
            ["CABLINK_RIDE_PERSISTENCE", "Rides"],
            ["CABLINK_ACCOUNT_PERSISTENCE", "Accounts"],
            ["CABLINK_APPLICATION_PERSISTENCE", "Driver applications"],
            ["CABLINK_DRIVER_PERSISTENCE", "Online driver registry"],
            ["CABLINK_VEHICLE_PERSISTENCE", "Vehicles"],
            ["CABLINK_INCIDENT_PERSISTENCE", "Incidents"],
            ["CABLINK_EVENT_PERSISTENCE", "Operational events"],
            ["CABLINK_LEDGER_PERSISTENCE", "Economy ledger"],
            ["CABLINK_WALLET_PERSISTENCE", "Driver wallets"],
            ["CABLINK_ANNOUNCEMENT_PERSISTENCE", "Announcements"]
        ];
        for (const [key, label] of stores) {
            const mode = durableMode(key);
            if (mode !== "FIRESTORE" && mode !== "SUPABASE") {
                problems.push(label + " are not using durable storage");
            }
        }

        const firestoreNeeded = stores.some(([key]) => durableMode(key) === "FIRESTORE");
        if (firestoreNeeded && !(
            process.env.FIREBASE_PROJECT_ID &&
            process.env.FIREBASE_CLIENT_EMAIL &&
            process.env.FIREBASE_PRIVATE_KEY
        )) {
            problems.push("Firebase Admin credentials are required by one or more Firestore stores");
        }
    }
    res.status(problems.length ? 503 : 200).json({ ready: problems.length === 0, problems });
});


// ============================================================
// CANONICAL RIDE API
//
// PRIMARY RIDE SYSTEM
//
// POST  /api/rides
// GET   /api/rides
// GET   /api/rides/:id
// PATCH /api/rides/:id
// PATCH /api/rides/:id/accept
// PATCH /api/rides/:id/complete
// ============================================================

app.use(
    "/api/rides",
    rideRoutes
);


// ============================================================
// USERS
// ============================================================
//
// The old /api/users route (routes/users.js) was a dead
// duplicate identity system talking to a separate
// user_repository that nothing else used. Archived. Real
// identity is /api/auth/* only — see auth_service.js.
// ============================================================


// ============================================================
// REWARDS
// ============================================================

app.use(
    "/api/rewards",
    canonicalRewardRoutes
);


// ============================================================
// RIDE COMPLETION
//
// Legacy-compatible endpoint:
//
// POST /api/ride/complete
//
// Canonical endpoint:
//
// PATCH /api/rides/:id/complete
// ============================================================

app.use(
    "/api",
    completionRoutes
);


// ============================================================
// DISPATCH — REMOVED
//
// The legacy dispatch system (/api/dispatch/*) has been
// quarantined to:
//   archive/quarantined_dead_systems/dispatch_system_2026-08-05/
//
// It was a disconnected parallel ride system with no completion
// step or reward integration. The app now uses /api/rides only.
// ============================================================


// ============================================================
// DRIVER ONLINE REGISTRY
// ============================================================

app.use(
    "/api",
    driverOnlineRoutes
);

app.use(
    "/api",
    geoRoutes
);


// ============================================================
// DRIVER WALLET LINKING
// ============================================================

app.use(
    "/api",
    driverWalletRoutes
);


// ============================================================
// DRIVER ECONOMY + DEMAND
// ============================================================

app.use(
    "/api",
    driverEconomyRoutes
);

app.use(
    "/api",
    driverDemandRoutes
);

app.use(
    "/api",
    require("../routes/announcements_api")
);

app.use(
    "/api",
    require("../routes/client_errors_api")
);

app.use(
    "/api",
    require("../routes/settlements_api")
);

app.use(
    "/api",
    require("../routes/config_api")
);

app.use(
    "/api",
    require("../routes/rewards_summary_api")
);

app.use(
    "/api",
    require("../routes/track_api")
);


// ============================================================
// AUTH + DRIVER APPLICATIONS
// ============================================================

app.use(
    "/api",
    authRoutes
);

app.use(
    "/api",
    driverApplicationRoutes
);

app.use(
    "/api",
    leaderboardRoutes
);

app.use(
    "/api",
    pushRoutes
);

app.use(
    "/api",
    marketplaceRoutes
);

app.use(
    "/api",
    safetyRoutes
);


// ============================================================
// VEHICLES
// ============================================================

app.use(
    "/api",
    vehicleRoutes
);


// ============================================================
// EXPORT
// ============================================================

// Local development only: serve the app when running `npm start`.
// On Vercel the static files are served by the platform.
if (!process.env.VERCEL) {
    app.use(express.static(path.join(__dirname, "..", "..")));
}

app.use("/api", sec.notFound);
app.use(sec.errorHandler);

module.exports = app;

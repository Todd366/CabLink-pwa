// Shared, durable rate limiting for serverless production.
const memoryStore = new Map();

function production() {
    return process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL);
}

function supabaseConfigured() {
    return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

async function checkAndRecord({ key, maxAttempts, windowMs }) {
    if (!key || !Number.isInteger(maxAttempts) || maxAttempts < 1 || !Number.isFinite(windowMs) || windowMs <= 0) {
        throw new TypeError("A valid rate-limit key, positive attempt limit and positive window are required");
    }

    if (supabaseConfigured()) {
        const supabase = require("../supabase/supabase_adapter");
        return supabase.consumeRateLimit(key, maxAttempts, windowMs);
    }

    if (production()) {
        throw Object.assign(new Error("Durable rate-limit storage is not configured"), {
            status: 503,
            code: "RATE_LIMIT_STORAGE_UNAVAILABLE"
        });
    }

    const now = Date.now();
    const recent = (memoryStore.get(key) || []).filter(timestamp => now - timestamp < windowMs);
    if (recent.length >= maxAttempts) {
        const retryAfterSeconds = Math.max(1, Math.ceil((windowMs - (now - Math.min(...recent))) / 1000));
        memoryStore.set(key, recent);
        return { allowed: false, retryAfterSeconds };
    }
    recent.push(now);
    memoryStore.set(key, recent);
    return { allowed: true, retryAfterSeconds: 0 };
}

module.exports = { checkAndRecord };

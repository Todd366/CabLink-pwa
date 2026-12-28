const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { EventEmitter } = require("events");

// Stub the two services so the middleware can be tested without storage.
let currentAccount = null;
let limiterFailure = false;
const stub = (rel, exp) => {
    const p = require.resolve(path.join("..", "backend", "services", rel));
    require.cache[p] = { id: p, filename: p, loaded: true, exports: exp };
};
stub("auth_service.js", { accountFromRequest: async () => currentAccount });
stub("rate_limiter_service.js", { checkAndRecord: async ({ key }) => {
    if (limiterFailure) throw Object.assign(new Error("storage unavailable"), { status: 503 });
    return { allowed: !key.startsWith("api:blocked"), retryAfterSeconds: 30 };
} });

process.env.ADMIN_KEY = "a-very-long-test-admin-key";
const sec = require("../backend/middleware/security");

const mkRes = () => {
    const r = { code: 200, body: null, headers: {} };
    r.status = c => { r.code = c; return r; };
    r.json = b => { r.body = b; return r; };
    r.setHeader = (k, v) => { r.headers[k] = v; };
    return r;
};
const run = async (mw, req) => { const res = mkRes(); let passed = false; await mw(req, res, () => { passed = true; }); return { res, passed }; };

test("requireAuth blocks anonymous and passes logged-in users", async () => {
    currentAccount = null;
    let r = await run(sec.requireAuth, { headers: {} });
    assert.equal(r.passed, false); assert.equal(r.res.code, 401);
    currentAccount = { id: "A1", role: "PASSENGER" };
    r = await run(sec.requireAuth, { headers: {} });
    assert.equal(r.passed, true);
});

test("requireRole refuses passengers on driver routes", async () => {
    currentAccount = { id: "A1", role: "PASSENGER" };
    let r = await run(sec.requireRole("APPROVED_DRIVER"), { headers: {} });
    assert.equal(r.passed, false); assert.equal(r.res.code, 403);
    currentAccount = { id: "D1", role: "APPROVED_DRIVER" };
    r = await run(sec.requireRole("APPROVED_DRIVER"), { headers: {} });
    assert.equal(r.passed, true);
});

test("admin key: wrong, missing and right", async () => {
    currentAccount = null;
    assert.equal((await run(sec.requireAdmin, { headers: { "x-admin-key": "nope" } })).passed, false);
    assert.equal((await run(sec.requireAdmin, { headers: {} })).passed, false);
    assert.equal((await run(sec.requireAdmin, { headers: { "x-admin-key": "a-very-long-test-admin-key" } })).passed, true);
});

test("the old default admin key no longer works", async () => {
    currentAccount = null;
    assert.equal((await run(sec.requireAdmin, { headers: { "x-admin-key": "cablink-admin-dev-key" } })).passed, false);
});

test("selfOrAdmin lets a driver touch only their own record", async () => {
    currentAccount = { id: "D1", role: "APPROVED_DRIVER" };
    assert.equal((await run(sec.selfOrAdmin("id"), { headers: {}, params: { id: "D1" } })).passed, true);
    assert.equal((await run(sec.selfOrAdmin("id"), { headers: {}, params: { id: "D2" } })).passed, false);
});

test("rate limit returns 429", async () => {
    const r = await run(sec.limit("api:blocked", 1, 1000), { ip: "1.1.1.1", headers: {} });
    assert.equal(r.passed, false); assert.equal(r.res.code, 429);
});


test("rate limiter fails closed when durable storage is unavailable", async () => {
    limiterFailure = true;
    try {
        const r = await run(sec.limit("protected", 5, 60000), { ip: "1.1.1.1", headers: {}, id: "test-request" });
        assert.equal(r.passed, false);
        assert.equal(r.res.code, 503);
        assert.match(r.res.body.error, /temporarily unavailable/i);
    } finally {
        limiterFailure = false;
    }
});


test("request-response logger records metadata without credentials or query values", () => {
    const res = new EventEmitter();
    res.statusCode = 200;
    res.getHeader = () => undefined;
    let line = "";
    const original = console.info;
    console.info = value => { line = value; };
    try {
        let passed = false;
        sec.requestResponseLog({
            id: "request-123",
            method: "GET",
            path: "/api/rides",
            originalUrl: "/api/rides?access_token=must-not-log",
            headers: { authorization: "Bearer must-not-log" }
        }, res, () => { passed = true; });
        assert.equal(passed, true);
        res.emit("finish");
        const record = JSON.parse(line);
        assert.equal(record.requestId, "request-123");
        assert.equal(record.path, "/api/rides");
        assert.equal(record.status, 200);
        assert.equal(line.includes("must-not-log"), false);
    } finally {
        console.info = original;
    }
});


test("global JSON body validation rejects non-object and prototype-polluting payloads", async () => {
    const good = await run(sec.validateJsonBody, { method: "POST", body: { name: "Todd", count: 2 } });
    assert.equal(good.passed, true);
    const array = await run(sec.validateJsonBody, { method: "POST", body: [] });
    assert.equal(array.passed, false);
    assert.equal(array.res.code, 400);
    const polluted = JSON.parse('{"__proto__":{"admin":true}}');
    const attack = await run(sec.validateJsonBody, { method: "PATCH", body: polluted });
    assert.equal(attack.passed, false);
    assert.equal(attack.res.code, 400);
    const tooDeep = {};
    let cursor = tooDeep;
    for (let i = 0; i < 10; i++) { cursor.next = {}; cursor = cursor.next; }
    const deep = await run(sec.validateJsonBody, { method: "PUT", body: tooDeep });
    assert.equal(deep.passed, false);
});


test("public error formatter preserves simple validation messages and hides internal details", () => {
    assert.equal(sec.publicError(new Error("PIN must be at least 4 digits"), "Request failed"), "PIN must be at least 4 digits");
    assert.equal(sec.publicError(new Error("database connection failed at /var/app/backend/db.js"), "Request failed"), "Request failed");
    assert.equal(sec.publicError(new Error("SUPABASE_SERVICE_ROLE_KEY missing"), "Request failed"), "Request failed");
    assert.equal(sec.publicError(new Error("Error: failed\\n    at handler (/srv/app/server.js:12:2)"), "Request failed"), "Request failed");
});


test("CORS emits allow-origin only for explicitly configured origins", async () => {
    process.env.CORS_ORIGINS = "https://allowed.example";
    const allowed = await run(sec.cors, { method: "GET", headers: { origin: "https://allowed.example" } });
    assert.equal(allowed.res.headers["Access-Control-Allow-Origin"], "https://allowed.example");
    const denied = await run(sec.cors, { method: "GET", headers: { origin: "https://attacker.example" } });
    assert.equal(denied.res.headers["Access-Control-Allow-Origin"], undefined);
    delete process.env.CORS_ORIGINS;
});

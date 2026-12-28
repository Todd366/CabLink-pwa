// Guards against "the whole API crashes on startup" — loads every route
// with stand-ins for third-party packages, so a missing import or an
// undefined handler fails here instead of in production.
const test = require("node:test");
const assert = require("node:assert");
const Module = require("module");

test("backend loads without errors", () => {
    const proxy = new Proxy(function () {}, { get: (t, k) => (k === "__esModule" ? false : proxy), apply: () => proxy, construct: () => proxy });
    const router = () => {
        const r = function () {};
        for (const m of ["use", "get", "post", "patch", "put", "delete", "all", "disable", "set", "listen", "param"])
            r[m] = (...a) => { for (const f of a.flat()) assert.ok(f !== undefined, "undefined handler passed to " + m); };
        return r;
    };
    const express = () => router();
    express.Router = router; express.json = () => (q, s, n) => n(); express.static = () => (q, s, n) => n();
    const orig = Module._load;
    Module._load = function (req, ...rest) {
        if (req === "express") return express;
        if (["cors", "dotenv", "ethers", "web-push"].includes(req) || req.startsWith("firebase-admin") || req.startsWith("@supabase")) return proxy;
        return orig.call(this, req, ...rest);
    };
    process.env.VERCEL = "1";
    try { assert.doesNotThrow(() => require("../api/index.js")); } finally { Module._load = orig; }
});


test("handles 12 simultaneous authenticated users without request failures", async () => {
    const path = require("path");
    const { request, loadRealBackend } = require("./helpers/mini_express.js");
    const be = loadRealBackend(path.join(__dirname, ".."));
    const users = [];
    for (let i = 0; i < 12; i++) {
        const phone = "71" + String(300000 + i);
        const reg = await request(be.app, { method: "POST", url: "/api/auth/register", body: { name: "Load User " + i, phone, pin: "1234" }, ip: "10.20.0." + (i + 1) });
        assert.equal(reg.status, 200);
        const login = await request(be.app, { method: "POST", url: "/api/auth/login", body: { phone, pin: "1234" }, ip: "10.20.0." + (i + 1) });
        assert.equal(login.status, 200);
        users.push({ token: login.body.token, id: login.body.account.id });
    }
    const responses = await Promise.all(users.map(user => request(be.app, {
        method: "GET",
        url: "/api/auth/me",
        headers: { authorization: "Bearer " + user.token },
        ip: "10.20.1.1"
    })));
    assert.equal(responses.length, 12);
    assert.ok(responses.every((response, index) => response.status === 200 && response.body.account.id === users[index].id));
});

const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const { request, loadRealBackend } = require("./helpers/mini_express.js");

test("logout revokes the server-side bearer session", async () => {
    const be = loadRealBackend(path.join(__dirname, ".."));
    const phone = "717" + String(Date.now()).slice(-5);
    const call = (method, url, body, token) => request(be.app, {
        method,
        url,
        body,
        headers: Object.assign({ "x-forwarded-for": "10.4.4.5" }, token ? { authorization: "Bearer " + token } : {})
    });

    const registered = await call("POST", "/api/auth/register", { name: "Logout Test", phone, pin: "1234" });
    assert.equal(registered.status, 200);
    const login = await call("POST", "/api/auth/login", { phone, pin: "1234" });
    assert.equal(login.status, 200);
    const token = login.body.token;
    assert.ok(token);

    assert.equal((await call("GET", "/api/auth/me", undefined, token)).status, 200);
    const logout = await call("POST", "/api/auth/logout", undefined, token);
    assert.equal(logout.status, 200);
    assert.equal(logout.body.success, true);
    assert.equal((await call("GET", "/api/auth/me", undefined, token)).status, 401);
});

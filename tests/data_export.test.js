const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const { request, loadRealBackend } = require("./helpers/mini_express.js");

test("authenticated data export contains owned data and excludes authentication secrets", async () => {
    const be = loadRealBackend(path.join(__dirname, ".."));
    const phone = "718" + String(Date.now()).slice(-5);
    const call = (method, url, body, token) => request(be.app, {
        method, url, body,
        headers: token ? { authorization: "Bearer " + token } : {},
        ip: "10.8.8.8"
    });

    const registered = await call("POST", "/api/auth/register", { name: "Export Tester", phone, pin: "1234", consent: true });
    assert.equal(registered.status, 200);
    const login = await call("POST", "/api/auth/login", { phone, pin: "1234" });
    assert.equal(login.status, 200);
    const token = login.body.token;

    const exported = await call("GET", "/api/auth/export", undefined, token);
    assert.equal(exported.status, 200);
    assert.equal(exported.body.application, "CabLink");
    assert.equal(exported.body.account.name, "Export Tester");
    assert.ok(Array.isArray(exported.body.rides));
    assert.ok(Array.isArray(exported.body.incidents));
    assert.equal(exported.headers["content-disposition"], 'attachment; filename="cablink-my-data.json"');

    const serialized = JSON.stringify(exported.body).toLowerCase();
    for (const forbidden of ["pinhash", "pinsalt", "tokenhash", "pushsubscriptions", "authorization"]) {
        assert.equal(serialized.includes(forbidden), false, "export must not contain " + forbidden);
    }
    assert.equal(Object.prototype.hasOwnProperty.call(exported.body.account, "pin"), false);
});

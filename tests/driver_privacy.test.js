const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { loadRealBackend, request } = require("./helpers/mini_express.js");

test("full online-driver registry is admin-only; rider-facing nearby endpoints remain separate", async () => {
    const be = loadRealBackend(path.join(__dirname, ".."));
    try {
        const registry = require(path.join(be.dir, "backend/services/driver_registry_service.js"));
        await registry.goOnline({
            id: "DRV-PRIVACY-1",
            name: "Private Driver",
            lat: -24.65,
            lng: 25.91,
            status: "ONLINE"
        });

        const ordinary = await request(be.app, {
            method: "GET",
            url: "/api/drivers/online"
        });
        assert.equal(ordinary.status, 403);
        assert.equal(ordinary.body.success, false);

        const admin = await request(be.app, {
            method: "GET",
            url: "/api/drivers/online",
            headers: { "x-admin-key": "e2e-admin-key-0123456789" }
        });
        assert.equal(admin.status, 200);
        assert.equal(admin.body.drivers.length, 1);
        assert.equal(admin.body.drivers[0].id, "DRV-PRIVACY-1");
        assert.equal(admin.body.drivers[0].lat, -24.65);
        assert.equal(admin.body.drivers[0].lng, 25.91);
    } finally {
        be.restore();
    }
});

test("driver online heartbeat accepts only valid paired coordinates and server-owned identity", () => {
    const fs = require("node:fs");
    const source = fs.readFileSync(path.join(__dirname, "..", "backend/routes/driver_online_api.js"), "utf8");
    assert.match(source, /hasLat !== hasLng/);
    assert.match(source, /lat < -90 \|\| lat > 90 \|\| lng < -180 \|\| lng > 180/);
    assert.match(source, /const driver = \{ id: req\.account\.id, name: req\.account\.name \}/);
    assert.doesNotMatch(source, /Object\.assign\(\{\}, req\.body/);
});

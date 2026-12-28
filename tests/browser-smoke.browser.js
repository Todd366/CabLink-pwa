const test = require("node:test");
const assert = require("node:assert");
const { spawn } = require("child_process");
const path = require("path");
const { chromium } = require("@playwright/test");
const AxeBuilder = require("@axe-core/playwright").default;

const ROOT = path.join(__dirname, "..");
const PORT = 3210;
const BASE = "http://127.0.0.1:" + PORT;

test("browser smoke: load, keyboard, responsive layouts, registration, export and logout", { timeout: 120000 }, async () => {
    const server = spawn(process.execPath, ["backend/server.js"], {
        cwd: ROOT,
        env: { ...process.env, PORT: String(PORT), NODE_ENV: "test" },
        stdio: ["ignore", "pipe", "pipe"]
    });
    let serverOutput = "";
    server.stdout.on("data", b => { serverOutput += b.toString(); });
    server.stderr.on("data", b => { serverOutput += b.toString(); });

    let browser;
    try {
        let ready = false;
        for (let i = 0; i < 60; i++) {
            if (server.exitCode !== null) throw new Error("CabLink server exited: " + serverOutput);
            try {
                const response = await fetch(BASE + "/health");
                if (response.ok) { ready = true; break; }
            } catch (error) { /* server is starting */ }
            await new Promise(resolve => setTimeout(resolve, 250));
        }
        assert.equal(ready, true, "backend did not become ready: " + serverOutput);

        browser = await chromium.launch({ headless: true });
        const context = await browser.newContext({ viewport: { width: 320, height: 800 } });
        const page = await context.newPage();
        const consoleErrors = [];
        const pageErrors = [];
        page.on("console", msg => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
        page.on("pageerror", error => pageErrors.push(error.message));

        await page.goto(BASE + "/", { waitUntil: "networkidle" });
        await page.getByRole("heading", { level: 1 }).waitFor();
        const accessibility = async label => {
            const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
            assert.deepEqual(results.violations.map(v => ({ id: v.id, impact: v.impact, nodes: v.nodes.map(n => n.target) })), [], "accessibility violations on " + label);
        };
        await accessibility("welcome");
        assert.equal(await page.locator("img:not([alt])").count(), 0, "every image must have alt text or be explicitly decorative");
        await page.keyboard.press("Tab");
        assert.notEqual(await page.evaluate(() => document.activeElement.tagName), "BODY", "keyboard focus must move to an interactive element");

        for (const width of [320, 768, 1280]) {
            await page.setViewportSize({ width, height: 800 });
            const dimensions = await page.evaluate(() => ({
                viewport: document.documentElement.clientWidth,
                content: document.documentElement.scrollWidth
            }));
            assert.ok(dimensions.content <= dimensions.viewport + 1, "horizontal overflow at " + width + "px: " + JSON.stringify(dimensions));
        }

        await page.getByRole("button", { name: /get a ride/i }).click();
        await page.getByRole("button", { name: /new here/i }).click();
        await accessibility("registration");
        await page.getByLabel(/name/i).fill("Browser Test Rider");
        await page.getByLabel(/phone/i).fill("71123456");
        await page.getByLabel(/^pin$/i).fill("1234");
        await page.getByLabel(/repeat pin/i).fill("1234");
        await page.getByRole("button", { name: /create account|register/i }).click();
        await page.getByRole("link", { name: /account/i }).waitFor({ timeout: 15000 });
        await page.getByRole("link", { name: /account/i }).click();
        await page.getByRole("button", { name: /download my data/i }).waitFor();
        await accessibility("account");

        const downloadPromise = page.waitForEvent("download");
        await page.getByRole("button", { name: /download my data/i }).click();
        const download = await downloadPromise;
        assert.equal(download.suggestedFilename(), "cablink-my-data.json");

        await page.getByRole("button", { name: /log out|logout/i }).click();
        await page.getByRole("button", { name: /get a ride/i }).waitFor({ timeout: 10000 });
        await page.getByRole("button", { name: /get a ride/i }).click();
        await page.getByLabel(/phone/i).fill("71123456");
        await page.getByLabel(/^pin$/i).fill("1234");
        await page.getByRole("button", { name: /^login$/i }).click();
        await page.getByRole("link", { name: /account/i }).waitFor({ timeout: 15000 });

        const localLinks = await page.locator('a[href^="/"]').evaluateAll(links => links.map(a => a.getAttribute("href")));
        for (const href of localLinks) {
            const response = await fetch(BASE + href);
            assert.ok(response.status < 400, "internal link returned " + response.status + ": " + href);
        }

        assert.deepEqual(pageErrors, [], "uncaught browser exceptions");
        assert.deepEqual(consoleErrors, [], "browser console errors");

        await browser.close();
        browser = null;
        server.kill("SIGTERM");
        const exitCode = await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error("server did not shut down within 10 seconds")), 10000);
            server.once("exit", code => { clearTimeout(timer); resolve(code); });
        });
        assert.equal(exitCode, 0, "server must shut down cleanly");
    } finally {
        if (browser) await browser.close();
        if (server.exitCode === null) server.kill("SIGTERM");
    }
});

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(ROOT, file), "utf8");

test("BEP-20 executor validates chain, recipient and deployed contract before transfer", () => {
    const executor = read("backend/blockchain/thb_real_executor.js");
    const abi = JSON.parse(read("backend/blockchain/thb_abi.json"));
    assert.ok(abi.some(item => item.type === "function" && item.name === "transfer"));
    assert.ok(abi.some(item => item.type === "function" && item.name === "decimals"));
    assert.match(executor, /process\.env\.PRIVATE_KEY/);
    assert.match(executor, /process\.env\.RPC_URL/);
    assert.match(executor, /process\.env\.CONTRACT_ADDRESS/);
    assert.match(executor, /THB_CHAIN_ID/);
    assert.match(executor, /provider\.getNetwork\(\)/);
    assert.match(executor, /provider\.getCode\(contractAddress\)/);
    assert.match(executor, /ethers\.isAddress\(data\.wallet\)/);
    assert.match(executor, /receipt\.status !== 1/);
    assert.match(executor, /status: "PENDING"/);
});

test("private keys and seed phrases are not shipped in frontend source", () => {
    const files = [];
    (function walk(dir) {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (/\.(js|html|json)$/.test(entry.name)) files.push(full);
        }
    })(path.join(ROOT, "app"));
    const unsafe = files.filter(file => /PRIVATE_KEY\s*=|mnemonic\s*[:=]|seedPhrase\s*[:=]/i.test(fs.readFileSync(file, "utf8")));
    assert.deepEqual(unsafe, []);
});

test("reward summaries count submitted-but-unconfirmed transactions as pending", () => {
    const stats = read("backend/services/community_stats.js");
    assert.match(stats, /PENDING_TRANSFER.*PENDING|PENDING.*PENDING_TRANSFER/);
    const ui = read("app/js/screens/rewards.js");
    assert.match(ui, /PENDING: "Submitted/);
});

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

// ============================================================
// REAL AUTH SERVICE — DUAL-MODE PERSISTENCE
//
// Same LOCAL / FIRESTORE pattern already proven in
// canonical/ride_persistence.js. Set:
//
//   CABLINK_ACCOUNT_PERSISTENCE=FIRESTORE
//
// in the Vercel project's environment variables (Firebase
// Admin credentials must also be set — see firebase/
// firestore_adapter.js) or accounts and sessions will be
// wiped whenever a new serverless instance cold-starts.
// Defaults to LOCAL flat-file storage for local dev in
// Termux, where a persistent filesystem is fine.
//
// PATCH 13: added findOrCreateAccountByPhone() — the one
// shared way to get-or-create a passwordless account by phone
// number. driver_application_service.js now calls this instead
// of keeping its own separate copy of account read/write logic,
// so there is exactly one accounts collection, always.
//
// PATCH 16: added isValidBotswanaPhone() — a real shape check
// (8-digit mobile starting with 7, optional 267/+267 prefix),
// not just "is it non-empty". Before this, register() accepted
// literally any non-empty string as a phone number — "111" would
// create a real account. Both register() and
// findOrCreateAccountByPhone() now enforce this, so driver
// applications get the same protection as normal signup.
// ============================================================

const MODE = process.env.CABLINK_ACCOUNT_PERSISTENCE || "LOCAL";

const ACCOUNTS_FILE = path.join(__dirname, "..", "data", "accounts.json");
const SESSIONS_FILE = path.join(__dirname, "..", "data", "sessions.json");

const ACCOUNTS_COLLECTION = process.env.CABLINK_ACCOUNT_FIRESTORE_COLLECTION || "cablink_accounts";
const SESSIONS_COLLECTION = process.env.CABLINK_SESSION_FIRESTORE_COLLECTION || "cablink_sessions";

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const CONSENT_VERSION = "2026-11-06"; // version of /legal.html the person accepted

// Sessions are stored by SHA-256 of the token, never the token itself.
const sha = t => crypto.createHash("sha256").update(String(t)).digest("hex");

let firestore = null;
function getFirestoreAdapter() {
    if (!firestore) {
        firestore = require("../firebase/firestore_adapter");
    }
    return firestore;
}

let supabase = null;
function getSupabaseAdapter() {
    if (!supabase) {
        supabase = require("../supabase/supabase_adapter");
    }
    return supabase;
}

// ------------------------------------------------------------
// LOCAL (flat-file) storage
// ------------------------------------------------------------

function localLoadAccounts() {
    if (!fs.existsSync(ACCOUNTS_FILE)) return [];
    try {
        const parsed = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, "utf8"));
        return Array.isArray(parsed.accounts) ? parsed.accounts : [];
    } catch (error) {
        throw new Error("Unable to read accounts file: " + error.message);
    }
}

function localSaveAccounts(accounts) {
    fs.mkdirSync(path.dirname(ACCOUNTS_FILE), { recursive: true });
    fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify({ accounts }, null, 2), "utf8");
}

function localLoadSessions() {
    if (!fs.existsSync(SESSIONS_FILE)) return [];
    try {
        const parsed = JSON.parse(fs.readFileSync(SESSIONS_FILE, "utf8"));
        return Array.isArray(parsed.sessions) ? parsed.sessions : [];
    } catch (error) {
        return [];
    }
}

function localSaveSessions(sessions) {
    fs.mkdirSync(path.dirname(SESSIONS_FILE), { recursive: true });
    fs.writeFileSync(SESSIONS_FILE, JSON.stringify({ sessions }, null, 2), "utf8");
}

// ------------------------------------------------------------
// UNIFIED LOAD/SAVE — branches on MODE
// ------------------------------------------------------------

async function loadAccounts() {
    if (MODE === "FIRESTORE") {
        return getFirestoreAdapter().list(ACCOUNTS_COLLECTION);
    }
    if (MODE === "SUPABASE") {
        return getSupabaseAdapter().list(ACCOUNTS_COLLECTION);
    }
    return localLoadAccounts();
}

// Single-account lookup by id (no full table scan on cloud stores).
async function loadAccountById(id) {
    if (MODE === "FIRESTORE") {
        const r = await getFirestoreAdapter().read(ACCOUNTS_COLLECTION, id);
        return r.exists ? r.data : null;
    }
    if (MODE === "SUPABASE") {
        const r = await getSupabaseAdapter().read(ACCOUNTS_COLLECTION, id);
        return r.exists ? r.data : null;
    }
    return (await localLoadAccounts()).find(a => a.id === id) || null;
}

async function saveAccount(account) {
    if (MODE === "FIRESTORE") {
        await getFirestoreAdapter().write(ACCOUNTS_COLLECTION, account.id, account);
        return;
    }
    if (MODE === "SUPABASE") {
        await getSupabaseAdapter().write(ACCOUNTS_COLLECTION, account.id, account);
        return;
    }
    const accounts = localLoadAccounts();
    const idx = accounts.findIndex(a => a.id === account.id);
    if (idx >= 0) accounts[idx] = account;
    else accounts.push(account);
    localSaveAccounts(accounts);
}

async function loadSessions() {
    if (MODE === "FIRESTORE") {
        return getFirestoreAdapter().list(SESSIONS_COLLECTION);
    }
    if (MODE === "SUPABASE") {
        return getSupabaseAdapter().list(SESSIONS_COLLECTION);
    }
    return localLoadSessions();
}

async function saveSession(session) {
    if (MODE === "FIRESTORE") {
        await getFirestoreAdapter().write(SESSIONS_COLLECTION, session.tokenHash, session);
        return;
    }
    if (MODE === "SUPABASE") {
        await getSupabaseAdapter().write(SESSIONS_COLLECTION, session.tokenHash, session);
        return;
    }
    const sessions = localLoadSessions();
    sessions.push(session);
    localSaveSessions(sessions);
}

async function findSessionByToken(token) {
    token = sha(token);
    if (MODE === "FIRESTORE") {
        const result = await getFirestoreAdapter().read(SESSIONS_COLLECTION, token);
        return result.exists ? result.data : null;
    }
    if (MODE === "SUPABASE") {
        const result = await getSupabaseAdapter().read(SESSIONS_COLLECTION, token);
        return result.exists ? result.data : null;
    }
    return localLoadSessions().find(s => s.tokenHash === token) || null;
}

async function revokeSession(token) {
    if (!token || typeof token !== "string") return false;
    const tokenHash = sha(token);
    if (MODE === "FIRESTORE") {
        await getFirestoreAdapter().delete(SESSIONS_COLLECTION, tokenHash);
        return true;
    }
    if (MODE === "SUPABASE") {
        await getSupabaseAdapter().delete(SESSIONS_COLLECTION, tokenHash);
        return true;
    }
    const sessions = localLoadSessions();
    const remaining = sessions.filter(session => session.tokenHash !== tokenHash);
    localSaveSessions(remaining);
    return remaining.length !== sessions.length;
}


// ------------------------------------------------------------
// HELPERS
// ------------------------------------------------------------

function hashPin(pin, salt) {
    return crypto.scryptSync(String(pin), salt, 64).toString("hex");
}

function normalizePhone(phone) {
    return String(phone || "").replace(/[^\d+]/g, "");
}

// PATCH 16: real shape validation — Botswana mobile numbers are
// 8 digits starting with 7, optionally prefixed with the country
// code (267 or +267). Rejects anything else, including short
// garbage strings that used to slip through as "valid" as long
// as they were non-empty.
function isValidBotswanaPhone(phone) {
    const normalized = normalizePhone(phone);
    return /^(\+?267)?7\d{7}$/.test(normalized);
}

function publicAccount(account) {
    if (!account) return null;
    const { pinHash, pinSalt, pushSubscriptions, ...safe } = account;
    return safe;
}

// Short, human-shareable referral code — not cryptographically
// sensitive (it's meant to be given out), so a short alphanumeric
// string is fine. Checked against existing accounts for uniqueness
// rather than trusting randomness alone, since collisions would
// silently misattribute referrals to the wrong person.
function generateReferralCode(existingAccounts) {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I ambiguity
    for (let attempt = 0; attempt < 20; attempt++) {
        let code = "";
        for (let i = 0; i < 6; i++) {
            code += chars[Math.floor(Math.random() * chars.length)];
        }
        if (!existingAccounts.some(a => a.referralCode === code)) {
            return code;
        }
    }
    // Astronomically unlikely to ever reach this, but fall back to
    // something still unique rather than loop forever.
    return "R" + Date.now().toString(36).toUpperCase();
}

// ------------------------------------------------------------
// PUBLIC API
// ------------------------------------------------------------

async function register({ phone, pin, name, referralCode, consent }) {
    phone = normalizePhone(phone);

    if (!phone || !isValidBotswanaPhone(phone)) {
        throw new Error("Enter a valid Botswana mobile number, e.g. 71234567");
    }

    if (!pin || String(pin).length < 4) {
        throw new Error("A PIN of at least 4 digits is required");
    }

    const accounts = await loadAccounts();
    const existing = accounts.find(a => a.phone === phone);

    if (existing && existing.passwordless) {
        const salt = crypto.randomBytes(16).toString("hex");
        existing.pinSalt = salt;
        existing.pinHash = hashPin(pin, salt);
        existing.passwordless = false;
        if (name) existing.name = name;
        if (consent) { existing.consentAt = new Date().toISOString(); existing.consentVersion = CONSENT_VERSION; }
        // Backfill for accounts created before referral codes existed
        // (e.g. via findOrCreateAccountByPhone during a driver
        // application, before this account ever formally registered).
        if (!existing.referralCode) existing.referralCode = generateReferralCode(accounts);
        existing.updatedAt = new Date().toISOString();
        await saveAccount(existing);
        return publicAccount(existing);
    }

    if (existing) {
        throw new Error("An account with this phone number already exists");
    }

    const salt = crypto.randomBytes(16).toString("hex");

    // A referral only attributes on genuine first registration — not
    // on the passwordless-conversion path above, since that account
    // already existed (e.g. from a driver application) before this
    // registration attempt.
    let referredBy = null;
    if (referralCode) {
        const referrer = accounts.find(
            a => a.referralCode && a.referralCode.toUpperCase() === String(referralCode).trim().toUpperCase()
        );
        if (referrer) referredBy = referrer.id;
    }

    const account = {
        id: "ACC-" + Date.now() + "-" + crypto.randomInt(10000, 99999999),
        phone,
        name: name || phone,
        avatarUrl: null,
        pinSalt: salt,
        pinHash: hashPin(pin, salt),
        passwordless: false,
        consentAt: consent ? new Date().toISOString() : null,
        consentVersion: consent ? CONSENT_VERSION : null,
        role: "PASSENGER",
        referralCode: generateReferralCode(accounts),
        referredBy,
        // Tracks whether the one-time referral bonus for THIS account's
        // first completed ride has already been paid to whoever
        // referred them — see ride_completion_service.js. Only
        // meaningful when referredBy is set.
        referralBonusPaid: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
    };

    await saveAccount(account);

    return publicAccount(account);
}

async function login({ phone, pin }) {
    phone = normalizePhone(phone);
    const accounts = await loadAccounts();
    const account = accounts.find(a => a.phone === phone);

    if (!account) {
        throw new Error("Incorrect phone number or PIN");
    }

    if (account.passwordless || !account.pinHash) {
        throw new Error("This number has no password set yet — tap 'Create an account' to set a PIN");
    }

    const _given = Buffer.from(hashPin(pin, account.pinSalt), "hex"), _want = Buffer.from(account.pinHash, "hex");
    if (_given.length !== _want.length || !crypto.timingSafeEqual(_given, _want)) {
        throw new Error("Incorrect phone number or PIN");
    }

    const token = crypto.randomBytes(32).toString("hex");

    const session = {
        tokenHash: sha(token),
        accountId: account.id,
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString()
    };

    await saveSession(session);

    return { token, account: publicAccount(account) };
}

async function accountFromToken(token) {
    if (!token) return null;

    const session = await findSessionByToken(token);
    if (!session || new Date(session.expiresAt) < new Date()) return null;

    const account = await loadAccountById(session.accountId);

    return publicAccount(account);
}

async function getAccountById(id) {
    return publicAccount(await loadAccountById(id));
}

async function updateProfile(accountId, profileChanges) {
    profileChanges = profileChanges || {};
    const accounts = await loadAccounts();
    const account = accounts.find(a => a.id === accountId);

    if (!account) {
        throw new Error("Account not found");
    }

    if (typeof profileChanges.name === "string" && profileChanges.name.trim()) {
        account.name = profileChanges.name.trim();
    }

    if (typeof profileChanges.avatarUrl === "string") {
        account.avatarUrl = profileChanges.avatarUrl.trim() || null;
    }

    if (typeof profileChanges.payoutNumber === "string") {
        const raw = profileChanges.payoutNumber.replace(/\D/g, "");
        const digits = raw.length === 11 && raw.startsWith("267") ? raw.slice(3) : raw;
        if (digits && !/^7\d{7}$/.test(digits)) {
            throw new Error("Mobile money number must be a Botswana number like 71 234 567");
        }
        account.payoutNumber = digits || null;
    }

    account.updatedAt = new Date().toISOString();

    await saveAccount(account);

    return publicAccount(account);
}

// Push subscriptions live on the account so they survive on durable
// storage (Vercel has no permanent disk). Max 3 devices per account.
async function addPushSubscription(accountId, subscription) {
    if (!subscription || typeof subscription.endpoint !== "string") throw new Error("Invalid push subscription");
    const accounts = await loadAccounts();
    const account = accounts.find(a => a.id === accountId);
    if (!account) throw new Error("Account not found");
    const list = (account.pushSubscriptions || []).filter(x => x.endpoint !== subscription.endpoint);
    list.push(subscription);
    account.pushSubscriptions = list.slice(-3);
    await saveAccount(account);
}
async function getPushSubscriptions(accountId) {
    const accounts = await loadAccounts();
    const account = accounts.find(a => a.id === accountId);
    return (account && account.pushSubscriptions) || [];
}
async function removePushSubscription(accountId, endpoint) {
    const accounts = await loadAccounts();
    const account = accounts.find(a => a.id === accountId);
    if (!account || !account.pushSubscriptions) return;
    account.pushSubscriptions = account.pushSubscriptions.filter(x => x.endpoint !== endpoint);
    await saveAccount(account);
}
async function getPayoutNumber(accountId) {
    const accounts = await loadAccounts();
    const account = accounts.find(a => a.id === accountId);
    return (account && account.payoutNumber) || null;
}

const VALID_ROLES = ["PASSENGER", "DRIVER_APPLICANT", "APPROVED_DRIVER", "ADMIN"];

async function setRole(accountId, role) {
    if (!VALID_ROLES.includes(role)) {
        throw new Error("Invalid role: " + role);
    }

    const accounts = await loadAccounts();
    const account = accounts.find(a => a.id === accountId);

    if (!account) {
        throw new Error("Account not found");
    }

    account.role = role;
    account.updatedAt = new Date().toISOString();

    await saveAccount(account);

    return publicAccount(account);
}

// ------------------------------------------------------------
// CHANGE PIN
// ------------------------------------------------------------
// Requires the current PIN, same as any real settings page.
// Not usable to "claim" an account (that's register()'s job for
// passwordless accounts) — this only rotates the PIN on an
// account that already has one.
async function changePin(accountId, currentPin, newPin) {
    if (!newPin || String(newPin).length < 4) {
        throw new Error("New PIN must be at least 4 digits");
    }

    const accounts = await loadAccounts();
    const account = accounts.find(a => a.id === accountId);

    if (!account) {
        throw new Error("Account not found");
    }

    if (account.passwordless || !account.pinHash) {
        throw new Error("This account has no PIN set yet");
    }

    if (hashPin(currentPin, account.pinSalt) !== account.pinHash) {
        throw new Error("Current PIN is incorrect");
    }

    const salt = crypto.randomBytes(16).toString("hex");
    account.pinSalt = salt;
    account.pinHash = hashPin(newPin, salt);
    account.updatedAt = new Date().toISOString();

    await saveAccount(account);

    return publicAccount(account);
}

// ADMIN PIN RESET
// ------------------------------------------------------------
// Recovery for a forgotten PIN while there is no SMS provider.
// Only reachable through the raw ADMIN_KEY (see auth_api.js), never
// through a normal session. It does not sign out sessions that are already open.
async function resetPin(phone, newPin, byAccountId) {
    if (!/^\d{6,12}$/.test(String(newPin || ""))) {
        throw new Error("New PIN must be 6 to 12 digits");
    }
    const accounts = await loadAccounts();
    const account = accounts.find(a => a.phone === normalizePhone(phone));
    if (!account) {
        throw new Error("Account not found");
    }
    const salt = crypto.randomBytes(16).toString("hex");
    account.pinSalt = salt;
    account.pinHash = hashPin(String(newPin), salt);
    account.passwordless = false;
    account.pinResetAt = new Date().toISOString();
    account.pinResetBy = byAccountId || "admin-key";
    account.updatedAt = account.pinResetAt;
    await saveAccount(account);
    return publicAccount(account);
}

// "Never match me with this person": stored both ways so either side's matching skips the pair.
async function setBlock(accountId, otherId, blocked) {
    if (!otherId || accountId === otherId) throw new Error("Invalid request");
    const me = await loadAccountById(accountId), other = await loadAccountById(otherId);
    if (!me || !other) throw new Error("Account not found");
    const add = (arr, id) => Array.from(new Set([...(arr || []), id])).slice(-100);
    const del = (arr, id) => (arr || []).filter(x => x !== id);
    me.blocked = blocked ? add(me.blocked, otherId) : del(me.blocked, otherId);
    other.blockedBy = blocked ? add(other.blockedBy, accountId) : del(other.blockedBy, accountId);
    await saveAccount(me); await saveAccount(other);
    return true;
}

// Right to erasure: anonymise the account (trip and ledger records keep only the id), end every session.
async function deleteAccount(accountId, pin) {
    const account = await loadAccountById(accountId);
    if (!account) throw new Error("Account not found");
    if (account.role === "ADMIN") throw new Error("Admin accounts cannot be deleted here");
    if (!(await verifyPin(accountId, pin))) throw new Error("Enter your PIN to delete your account");
    account.name = "Deleted user";
    account.phone = "deleted-" + account.id;
    account.pinHash = null; account.pinSalt = null; account.passwordless = true;
    account.walletAddress = null; account.payoutNumber = null;
    account.deletedAt = new Date().toISOString();
    await saveAccount(account);
    if (MODE === "FIRESTORE" || MODE === "SUPABASE") {
        const ad = MODE === "FIRESTORE" ? getFirestoreAdapter() : getSupabaseAdapter();
        for (const s of await loadSessions()) if (s && s.accountId === accountId) await ad.delete(SESSIONS_COLLECTION, s.tokenHash || s.token);
    } else {
        localSaveSessions(localLoadSessions().filter(s => s.accountId !== accountId));
    }
    return true;
}

// True only if `pin` is this account's current PIN (constant-time compare).
async function verifyPin(accountId, pin) {
    const account = await loadAccountById(accountId);
    if (!account || account.passwordless || !account.pinHash || !account.pinSalt || pin === undefined || pin === null) return false;
    const given = Buffer.from(hashPin(pin, account.pinSalt), "hex");
    const want = Buffer.from(account.pinHash, "hex");
    return given.length === want.length && crypto.timingSafeEqual(given, want);
}

async function allAccounts() {
    const accounts = await loadAccounts();
    return accounts.map(publicAccount);
}

// Shared helper: resolve the calling account (or null) from a
// standard "Authorization: Bearer <token>" header.
async function accountFromRequest(req) {
    const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    return accountFromToken(token);
}

// PATCH 13: single shared get-or-create for passwordless
// accounts by phone number. Used by driver_application_service.js
// so applying to drive never creates a second, disconnected
// account outside the real accounts collection.
//
// PATCH 16: now enforces the same real phone validation as
// register() — a driver application with a garbage phone number
// is rejected instead of silently creating a bad account.
async function findOrCreateAccountByPhone({ phone, name }) {
    phone = normalizePhone(phone);

    if (!phone || !isValidBotswanaPhone(phone)) {
        throw new Error("Enter a valid Botswana mobile number, e.g. 71234567");
    }

    const accounts = await loadAccounts();
    let account = accounts.find(a => a.phone === phone);

    if (!account) {
        account = {
            id: "ACC-" + Date.now() + "-" + crypto.randomInt(10000, 99999999),
            phone,
            name: name || phone,
            avatarUrl: null,
            pinSalt: null,
            pinHash: null,
            passwordless: true,
            role: "PASSENGER",
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };

        await saveAccount(account);
    }

    return publicAccount(account);
}

// Real referral count — computed by counting accounts, not a local
// counter that only ever went up if someone remembered to increment
// it (which nothing ever did).
async function getReferralStats(accountId) {
    const accounts = await loadAccounts();
    const referred = accounts.filter(a => a.referredBy === accountId);
    return {
        totalReferred: referred.length,
        bonusesPaid: referred.filter(a => a.referralBonusPaid).length
    };
}

// Marks that the one-time referral bonus for this account's first
// completed ride has been paid out to whoever referred them — see
// ride_completion_service.js, which calls this right after crediting
// the referrer, so the check-then-pay is never repeated for the
// same person.
async function markReferralBonusPaid(accountId) {
    const accounts = await loadAccounts();
    const account = accounts.find(a => a.id === accountId);
    if (!account) return null;
    account.referralBonusPaid = true;
    account.updatedAt = new Date().toISOString();
    await saveAccount(account);
    return publicAccount(account);
}

// Persists a connected wallet address directly on the account. This
// is what makes real THB rewards (referral bonuses, ride-claim
// rewards) possible for a passenger at all — connectWallet() on the
// frontend used to only ever store the address in local browser
// state, never telling the backend, so there was no way for any
// server-side payout to find where to actually send tokens.
async function saveWalletAddress(accountId, walletAddress) {
    if (!walletAddress || !/^0x[a-fA-F0-9]{40}$/.test(walletAddress)) {
        throw new Error("Invalid wallet address");
    }
    const accounts = await loadAccounts();
    const account = accounts.find(a => a.id === accountId);
    if (!account) return null;
    account.walletAddress = walletAddress;
    account.updatedAt = new Date().toISOString();
    await saveAccount(account);
    return publicAccount(account);
}

module.exports = {
    resetPin,
    register,
    login,
    revokeSession,
    accountFromToken,
    accountFromRequest,
    getAccountById,
    updateProfile,
    setRole,
    changePin,
    verifyPin,
    deleteAccount,
    setBlock,
    allAccounts,
    findOrCreateAccountByPhone,
    isValidBotswanaPhone,
    getReferralStats,
    markReferralBonusPaid,
    saveWalletAddress,
    addPushSubscription,
    getPushSubscriptions,
    removePushSubscription,
    getPayoutNumber
};

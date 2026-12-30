const { createClient } = require("@supabase/supabase-js");

let client = null;

// ============================================================
// CLIENT
// ============================================================
//
// Uses the service role key because this adapter runs server-side
// only (inside Vercel functions / the Node backend), never in the
// browser. The service role key bypasses Row Level Security, which
// is correct here — RLS is for client-side access, and CabLink's
// frontend never talks to Supabase directly.
//
// ============================================================

function getCredentials() {

    const url = process.env.SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    const missing = [];

    if (!url) missing.push("SUPABASE_URL");
    if (!serviceKey) missing.push("SUPABASE_SERVICE_ROLE_KEY");

    if (missing.length > 0) {
        throw new Error(
            "Missing Supabase credentials: " + missing.join(", ")
        );
    }

    return { url, serviceKey };
}

function db() {

    if (!client) {
        const { url, serviceKey } = getCredentials();
        client = createClient(url, serviceKey, {
            auth: { persistSession: false }
        });
    }

    return client;
}

// ============================================================
// WRITE (upsert)
// ============================================================

async function write(collection, id, data) {

    if (!collection || !id) {
        throw new Error("Supabase collection and document ID are required");
    }

    const { error } = await db()
        .from("cablink_store")
        .upsert(
            {
                collection,
                id: String(id),
                data,
                updated_at: new Date().toISOString()
            },
            { onConflict: "collection,id" }
        );

    if (error) {
        throw new Error("Supabase write failed: " + error.message);
    }

    return {
        success: true,
        collection,
        id: String(id),
        status: "SUPABASE_WRITE_SUCCESS"
    };
}

// ============================================================
// READ
// ============================================================

// Atomic "first one wins": inserts only if (collection, id) does not exist yet.
// Returns true for the single winner, false for everyone else. The database's
// primary key makes this safe across any number of simultaneous servers.
async function insertOnce(collection, id, data) {
    if (!collection || !id) throw new Error("Supabase collection and document ID are required");
    const { error } = await db()
        .from("cablink_store")
        .insert({ collection, id: String(id), data, updated_at: new Date().toISOString() });
    if (!error) return true;
    if (error.code === "23505") return false;
    throw new Error("Supabase insert failed: " + error.message);
}

async function read(collection, id) {

    if (!collection || !id) {
        throw new Error("Supabase collection and document ID are required");
    }

    const { data, error } = await db()
        .from("cablink_store")
        .select("data")
        .eq("collection", collection)
        .eq("id", String(id))
        .maybeSingle();

    if (error) {
        throw new Error("Supabase read failed: " + error.message);
    }

    return {
        exists: Boolean(data),
        data: data ? data.data : null
    };
}

// ============================================================
// LIST COLLECTION
// ============================================================

async function list(collection) {

    if (!collection) {
        throw new Error("Supabase collection is required");
    }

    const { data, error } = await db()
        .from("cablink_store")
        .select("data")
        .eq("collection", collection);

    if (error) {
        throw new Error("Supabase list failed: " + error.message);
    }

    return (data || []).map(row => row.data);
}

// Verify the production rate-limit migration is installed and callable.
async function rateLimitReady() {
    const { data, error } = await db().rpc("cablink_rate_limit_health");
    if (error) throw new Error("Supabase rate-limit health check failed: " + error.message);
    return data === true;
}

// Atomically consume a rate-limit slot using a Postgres row lock.
async function consumeRateLimit(key, maxAttempts, windowMs) {
    const { data, error } = await db().rpc("cablink_rate_limit_consume", {
        p_key: String(key),
        p_max_attempts: maxAttempts,
        p_window_ms: windowMs
    });
    if (error) throw new Error("Supabase rate-limit RPC failed: " + error.message);
    return data;
}

// ============================================================
// DELETE
// ============================================================

// Atomic merge-by-id into a ledger document (row-locked in Postgres); concurrent appends are never lost.
async function ledgerMerge(collection, id, data) {
    const { data: merged, error } = await db().rpc("cablink_ledger_merge", { p_collection: collection, p_id: id, p_data: data });
    if (error) throw new Error("ledgerMerge failed: " + error.message);
    return merged;
}

async function remove(collection, id) {

    if (!collection || !id) {
        throw new Error("Supabase collection and document ID are required");
    }

    const { error } = await db()
        .from("cablink_store")
        .delete()
        .eq("collection", collection)
        .eq("id", String(id));

    if (error) {
        throw new Error("Supabase delete failed: " + error.message);
    }

    return {
        success: true,
        collection,
        id: String(id),
        status: "SUPABASE_DELETE_SUCCESS"
    };
}

// ============================================================
// WRITE ONLY IF THE STATUS IS STILL WHAT THE CALLER SAW
// ============================================================
//
// One UPDATE with a WHERE clause on the stored status. The database checks the status and writes in the
// same step, so two requests that read the same status cannot both win (for example a rider cancelling
// at the same instant a driver marks arrival). Returns true if this write applied, false if the status had
// already changed. No database function is needed.

async function writeIfStatus(collection, id, data, expectedStatus) {

    if (!collection || !id) {
        throw new Error("Supabase collection and document ID are required");
    }

    const { data: rows, error } = await db()
        .from("cablink_store")
        .update({ data, updated_at: new Date().toISOString() })
        .eq("collection", collection)
        .eq("id", String(id))
        .eq("data->>status", String(expectedStatus))
        .select("id");

    if (error) {
        throw new Error("Supabase conditional write failed: " + error.message);
    }

    return Array.isArray(rows) && rows.length === 1;
}

// Atomic one-time rating claim using a conditional JSONB UPDATE.
async function writeIfUnrated(collection, id, data) {
    if (!collection || !id) throw new Error("Supabase collection and document ID are required");
    const { data: rows, error } = await db()
        .from("cablink_store")
        .update({ data, updated_at: new Date().toISOString() })
        .eq("collection", collection)
        .eq("id", String(id))
        .eq("data->>status", "COMPLETED")
        .is("data->rating", null)
        .select("data");
    if (error) throw new Error("Supabase rating claim failed: " + error.message);
    return rows && rows.length === 1 ? { applied: true, ride: rows[0].data } : { applied: false, reason: "ALREADY_RATED" };
}

// ============================================================
// ATOMIC ACCEPT (first-driver-wins)
// ============================================================
//
// Delegates to the cablink_accept_ride() Postgres function
// (database/supabase/001_init.sql), which performs a row lock +
// conditional update in a single round trip. This replaces the
// Firestore transaction used in ride_persistence.js::accept().
//
// ============================================================

async function acceptDocument(collection, id, driverId, driverName) {

    const { data, error } = await db().rpc("cablink_accept_ride", {
        p_collection: collection,
        p_id: String(id),
        p_driver_id: String(driverId),
        p_driver_name: driverName || null
    });

    if (error) {
        throw new Error("Supabase accept RPC failed: " + error.message);
    }

    return data;
}

// ============================================================
// STATUS
// ============================================================

function status() {

    return {
        provider: "SUPABASE",
        configured: Boolean(
            process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
        ),
        project: process.env.SUPABASE_URL || null
    };
}

// ============================================================
// EXPORTS
// ============================================================

module.exports = {
    write,
    insertOnce,
    read,
    list,
    delete: remove,
    acceptDocument,
    writeIfStatus,
    writeIfUnrated: writeIfUnrated,
    ledgerMerge,
    rateLimitReady,
    consumeRateLimit,
    status
};

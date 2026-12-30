// ============================================================
// VERCEL SERVERLESS ENTRYPOINT
//
// This used to be a completely separate, in-memory-only
// reimplementation of the ride API (rides stored in a plain
// JS array — wiped on every cold start, no persistence, no
// reward logic, no blockchain). It has been archived at:
//   archive/legacy_root_scripts_and_backups_2026-08-05/api_index_old_inmemory.js
//
// This file now simply exports the real canonical backend
// (backend/server/app.js) so that whichever way CabLink is
// deployed — a normal Node process (`npm start`) or Vercel
// serverless — every request runs through the exact same
// ride engine, persistence, and reward pipeline.
//
// IMPORTANT — persistence mode on Vercel:
// Vercel's serverless filesystem is not reliably persistent.
// Production uses the Supabase adapter, with CABLINK_RIDE_PERSISTENCE
// and the other CABLINK_*_PERSISTENCE settings set to SUPABASE.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be present in
// the server environment. Firebase remains a compatibility adapter,
// not the production source of truth.
// ============================================================

module.exports = require("../backend/server/app");

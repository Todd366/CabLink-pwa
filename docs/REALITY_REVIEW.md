# Reality review (pilot readiness)

Method: the real backend was run end to end with real storage (no mocks) and attacked; the real app was driven in a
browser against it (rider, driver, admin). `tests/e2e.test.js` keeps these checks permanent.

## Fixed in this review
| Finding | Fix |
|---|---|
| Rider could stack unlimited open requests | One live ride per rider (409 with the live ride's id; app jumps to it) |
| Driver could hold two jobs | One active job per driver |
| Driver cancelling killed the rider's request | Request returns to other drivers; that driver is excluded |
| Driver who accepts and never arrives stuck the rider forever | Released after 30 min (ASSIGN_TIMEOUT_MIN) |
| A trip stuck mid-ride could never be closed | Admin can force-close; riders/drivers cannot cancel once in the car |
| Reward/application/driver IDs built from the clock alone (same-millisecond collisions overwrite records) | Collision-proof IDs |
| Unverified cars could take rides | Vehicle must be VERIFIED (REQUIRE_VERIFIED_VEHICLE=false to override) |
| Empty number-plate chip | Plate captured separately and shown only if present |
| "Today" and daily charts used the UTC day | Botswana local day (UTC+2) |
| Phantom online drivers inflated counts | Rider-facing driver markers and nearby counts now expire after two minutes without a heartbeat; admin alert freshness remains separately configured |
| Drivers missed requests on phones without push | Screen stays awake + sound/vibration on new requests |
| Signed-in users could read the full online-driver registry, including precise locations | Full registry is now admin-only; rider-facing nearby endpoints continue to expose only approximate positions or counts |
| Driver online heartbeat accepted arbitrary body fields and unchecked coordinates | Heartbeat now stores only authenticated identity plus paired, range-checked coordinates |
| Ride creation continued if the active-ride duplicate check failed | Booking now returns a retryable 503 instead of failing open when that check is unavailable |
| Rider map could show an arbitrary first 15 drivers rather than the nearest 15 | Nearby drivers are distance-ranked before the 15-marker cap; identities remain hidden |
| Rider map could leave old car markers visible after repeated network failures | Driver markers now expire after 90 seconds without a successful fresh response; a successful empty response also clears the live set |
| Estimated straight-line fallback geometry could be drawn like a real road | Map renders route lines only when OSRM road geometry is validated; incomplete/out-of-Botswana geometry falls back to an explicitly estimated route |
| Route cache merged pickup pins rounded to roughly 10 m | Route cache coordinate precision increased to five decimal places (roughly 1 m latitude scale) |

## Open risks (ranked)
1. **PIN-only accounts, no phone verification.** Anyone can register someone else's number. Admin must phone each
   driver applicant before approving. SMS verification is the fix (needs an SMS provider account).
2. **Ride transition concurrency.** Status changes now compare the previously observed status atomically in Supabase and Firestore. The local JSON adapter has a race regression test, but it is not a multi-process production store. Verify the exact configured production adapter and run concurrent conflicting-write tests against it before treating this as fully proven.
3. **Every poll loads the whole ride table.** Fine for hundreds of rides; slow and costly at thousands.
   Fix: query by status in the database, and rely on push instead of polling.
4. **Web push depends on Google services.** Huawei phones without Google services may never receive pushes. The
   screen-awake + sound fallback covers drivers; riders see updates while the app is open.
5. **Tariff is calculated, not observed.** Compare against real local taxi prices for 3-4 routes before launch.
6. **Distances are estimates** (village centres x road factor). Fares for villages may differ from what drivers expect.
7. **Digital Mall:** MARKETPLACE_WEBHOOK_URL is not set, so the shop is never told about delivery progress.
   ELOS_INGEST_KEY is not set either.
8. **Leftover credentials:** Firebase variables exist in production but rides, accounts and rewards live in Supabase.
9. **Operations, not code:** check drivers hold valid taxi/PSV permits and insurance; set a way for riders to reach CabLink.
10. **Map service dependency.** Production map tiles use MapTiler Cloud through the browser-restricted MAPTILER_PUBLIC_KEY and MAPTILER_MAP_ID. Production place search, reverse geocoding and route calculations use Geoapify through the server-only GEOAPIFY_API_KEY; the key is never returned to the browser. Geoapify documents commercial production use on its free tier within the 3,000-credit/day and 5-requests/second limits, with paid tiers available as usage grows. Production does not fall through to public OSRM demo routers. Without a configured Geoapify key, route distance/time remain explicitly labelled estimates. Geoapify routing does not provide live observed traffic; its optional traffic model is approximated. A private OSRM-compatible endpoint can be configured with OSRM_URL for nearest-road pin snapping. The provider accounts, key restrictions, quotas, attribution and actual Botswana route coverage must be verified before launch.


11. **Passenger payment confirmation.** Cash and mobile-money are the only enabled ride payment methods. Completed rides are explicitly stored as UNVERIFIED for payment: CabLink does not yet receive provider settlement events or collect a dual-party receipt confirmation. The rider share action is a trip summary, not proof of payment. Do not represent ride completion as money received until a receipt/confirmation workflow is implemented and reconciled.

12. **Vercel map-provider policy.** The Content Security Policy now permits MapTiler's `api.maptiler.com` tile host for image and connection requests. This is necessary for the commercial tile adapter to load in the browser. Geoapify calls remain server-side and its key must not be exposed in public configuration. Vercel's existing Supabase credentials and CabLink persistence flags were found in the production environment; provider keys `MAPTILER_PUBLIC_KEY` and `GEOAPIFY_API_KEY` are not yet configured. The Supabase production URL value was not readable through the environment inspection result, so its exact project binding is not independently confirmed by that check.
13. **Supabase function search path.** The two CabLink rate-limit RPCs had mutable search paths. Their production definitions have now been pinned to `public, pg_temp`; this change is recorded in `database/supabase/003_cablink_pin_rate_limit_function_search_path.sql`. Both functions are SECURITY INVOKER, and the CabLink store and backup tables have RLS and FORCE RLS enabled.

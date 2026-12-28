CABLINK ROADMAP (source of next direction)
Owner: Todd. Architect: Claude. Updated 2026-12-03. A thing is only CONFIRMED when Todd says so or a terminal shows it.

RULES THAT DO NOT CHANGE
One CabLink, one repo, one front end, one backend, built in place. No archive folders, no old copies (tests fail the build if one appears). Every button works end to end or is not shown. No invented numbers, ratings, driver counts or user counts. Pilot look: invite-only drivers. Delivery: patchNN.sh, Todd runs it, then pushes. THB stays testnet. STRIPE_ENABLED stays false.

PRICING (decided)
Negotiated fares for rides, no surge. Deliveries fixed. Offer band 0.85 to 1.30 of the fair fare, minimum P10 (PROPOSED, not yet confirmed by Todd). Driver keeps about 89 percent of a ride fare in the current code (12 percent fee on cost); deliveries 80/20. Not yet confirmed as the number to promise.

BUILT AND PUSHED (patches 01 to 19; 20 packaged)
01 map-first home, pin picker, place search, road-distance fares, Help. 02 negotiated fares. 03 pending-driver fix. 04 trip code, trip chat. 05 null text, coordinates, map tiles, grouped Account. 06 redesign drop 1. 07 one-app cleanup. 08 restored rider trip code and chat lost in 05. 09 live ride screen. 10 Trips history. 11 driver home. 12 driver Earnings. 13 driver job screen. 14 usual offer, roadmap in repo. 15 honest README and architecture. 16 admin-key PIN reset. 17 Help matches negotiated fares. 18 Mall deliveries priced by road distance, map cache fix. 19 living-apps stages 1 to 3 (memory screen, saved booking, vibration), driver share shown.
20 status changes can no longer overwrite each other.
Mall function dispatch-to-cablink v13 (live) sends the shop's real address as pickup. Verified on a real phone 5 Dec: Mall order to driver to completed delivery.

PLAN TO FINISH BY 31 DEC 2026 (pilot launch first, public launch items after)
By 12 Dec: Todd approves his own driver application and vehicle in admin; runs one full rider trip (offer, counter, accept, code, pickup, drop-off, rating) and one Mall delivery with a room that has an address; checks the map on the phone; sets SUPPORT_PHONE and SUPPORT_WHATSAPP. Claude fixes whatever those tests show.
By 19 Dec: Mall delivery progress flowing back to the Mall order page (needs a small Mall database change and Todd's yes); notification switches and the driver idle tip (stage 4); 10 real rides with 2 or 3 drivers; read the admin App errors tab.
By 26 Dec: compare the fare with 3 or 4 real taxi prices and adjust; off-site backup copy; query rides by status instead of the whole table; Huawei push test with the app closed.
By 31 Dec: pilot is open to invited drivers and riders. Public launch items stay open until Todd supplies them: SMS provider account, paid hosting plans, lawyer review of terms, store accounts, removal of unused Firebase variables.

OPEN, NEEDS TODD
Approve your own driver application and vehicle in admin (log in as the admin 78355551). Set SUPPORT_PHONE and SUPPORT_WHATSAPP in Vercel. Add addresses to Mall rooms 23 to 26 so their deliveries are priced by distance. Yes or no on the Mall progress-sync database change. Setswana wording for the new lines. SMS provider account for phone verification. Git history clean (needs a backup and an explicit yes).

NEXT BUILD
Show the driver share on the driver and rider screens once confirmed. Account and Help restyle. Pickup pin snapping to the nearest road. ETA from real trip times once there are trips. Driver idle tip from busy areas. Admin screens left as they are. A real map style needs a free tile provider (OpenFreeMap vector tiles would add a heavy map library; decide after the pilot).

ALIVE LAYER (rules only, no AI model, on-device memory)
Built: suggestion from repeat trips, usual offer, THB line, driver kept and best time. Everything needs real trips to get smarter, and stays silent until it has them.


## Accumulation update — 28 December 2026

Verified source changes on `main`:
- Production rate limiting now uses a row-locked Supabase RPC instead of a non-atomic read/write sequence. It fails closed when durable storage is unavailable.
- `/api/ready` checks durable storage modes for the ride, account, driver application, online-driver, vehicle, incident, event and economy-ledger stores. It also verifies the atomic rate-limit migration is installed.
- Account logout now calls `POST /api/auth/logout`; the backend revokes the bearer session in the configured persistence provider. A regression test confirms the revoked token cannot access `/api/auth/me`.
- The FlowLedger description in CabLink now says logistics and warehousing. Architecture documentation makes the ownership boundary explicit: FlowLedger owns warehouse/inventory movement; CabLink owns transport execution; Digital Mall owns commerce orders.
- FlowLedger remains a navigation-only link from CabLink. No authenticated FlowLedger API or event contract was found in the inspected repositories; its current repository documentation says backend API integration is still future work. Do not claim live CabLink↔FlowLedger integration until a versioned contract and end-to-end test exist.
- GitHub Actions test workflow passed for the latest code commit at the time of this update. This is automated Node test evidence, not a live-browser or production acceptance test.
- The atomic rate-limit migration was applied to the Supabase project containing the existing `cablink_store` table; the database readiness function returned `true`.

Still open:
- Deploy the latest `main` commit to Vercel after its build quota is available; the latest observed production deployment predates these accumulated commits.
- Run the production `/api/ready` check against the new deployment and verify all durable stores and the database RPC from the deployed runtime.
- Execute browser-level 320/768/1280 viewport, keyboard, screen-reader, contrast, route, and full passenger/driver/delivery workflows.
- Validate FlowLedger integration only after its backend and event/API contract exist.


## Engineering readiness accumulation — 28 December 2026

### Verified implementation and evidence

- Global API JSON body-shape limits now reject arrays, primitives, excessive nesting, oversized strings/arrays/objects, and prototype-polluting keys. This is a baseline for all API mutations; it does not replace endpoint-specific required-field and range validation.
- Request/response logging records request ID, method, path, status, duration and content length. It intentionally excludes request bodies, query strings, authorization headers and cookies.
- API error responses in authentication, driver applications, vehicles, safety, marketplace, driver availability, wallets, push, announcements and settlements have been changed to avoid returning raw internal errors. A shared public-error formatter rejects likely secrets, stack traces and filesystem/database details.
- CORS emits an allow-origin header only for exact configured origins. Vercel ingress trust is restricted to one proxy hop rather than the entire forwarded chain.
- Production rate limiting is atomic in Supabase. A live concurrency check sent 12 simultaneous attempts against a four-attempt limit: exactly four were allowed and eight rejected. The test key was removed afterwards.
- A SQL injection probe passed through the parameterized rate-limit RPC; the canonical store table remained present.
- Supabase reported row-level security and forced row-level security enabled for both `cablink_store` and `cablink_backup`; no public table policies were present. Table grants observed were limited to the database owner and `service_role`.
- The daily backup job is active at 02:10 UTC. Its latest scheduled run on 28 December succeeded. The updated backup function snapshots all durable collections while deliberately excluding sessions, rate-limit counters and locks. A manual run produced 100 records across eight collections for 28 December.
- A transaction-scoped temporary restore reconstruction read all 100 rows across eight collections from that snapshot and matched the source count. This is a same-project restore verification, **not** a staging-project restore.
- Authenticated JSON data export is implemented and has a download action in Account. The export excludes PIN hashes/salts, session tokens, private keys and push credentials. The automated API test passed.
- Logout now revokes the server-side session. The regression test verifies that the old bearer token is rejected.
- The API test suite includes a 12-user simultaneous authenticated-read smoke test and ride-state race tests. The 12-user test passed in GitHub Actions.
- The frontend router now presents an accessible loading state and a retryable, non-sensitive error state.
- A BEP-20 executor now checks recipient and contract addresses, expected chain ID (BSC Testnet 97 by default), deployed bytecode, receipt status and pending confirmation. The UI and reward summary recognise pending transfers. No real transfer was executed.
- Vercel project Node version was aligned to 22.x, matching package engines. Source-map protection was enabled at project level.
- Dependency remediation updated the lockfile to patched versions, including Express 4.22.3. A full npm audit on the dependency tree before the later axe test dependency reported zero vulnerabilities. The final workflow re-audit is still pending.

### Current three-way readiness diff

**PASS — source or infrastructure evidence observed**
- Central frontend rendering and navigation; loading and retryable error states.
- Shared API error handling, request IDs, structured request/response metadata logging.
- Global JSON object/shape limits and existing endpoint-specific validation on core workflows.
- Exact-origin CORS allowlist behaviour in middleware.
- PIN hashing with scrypt; bearer tokens stored as SHA-256 hashes; 30-day session expiry enforcement.
- Role checks and ownership checks on protected workflows.
- Server-side logout/session revocation.
- Parameterized Supabase adapter operations; row-locked atomic rate limiter.
- Conditional ride-state writes and race-conflict handling.
- Daily in-database backup schedule and latest successful snapshot.
- User data export endpoint and Account download action.
- Versioned rate-limiter migration and rollback SQL.
- Automated Node test suite and 12-user concurrent authenticated-read test (latest observed completed run passed).

**FAIL — present but incomplete or not fully proven**
- Account PIN remains four to six digits, with four digits accepted; scrypt protects the stored value, but the minimum credential strength is weak and phone ownership verification is not implemented.
- Global JSON shape validation does not yet prove every endpoint's required fields, types and ranges have a dedicated schema.
- Responsive layout, keyboard use and WCAG contrast have browser/axe automation being added; final browser run has not completed.
- Request logging is metadata-only; it is not a full business audit trail for every state-changing action.
- Production database credentials and storage modes exist in Vercel environment metadata, but the latest deployed runtime has not been checked against the expanded readiness route.
- Backups are in the same Supabase project and retained for 14 days; there is no verified independent off-site copy.
- Temporary restore reconstruction succeeded, but no isolated staging-project restore has been performed.
- Concurrency coverage proves 12 authenticated reads, atomic rate limiting and ride-state race rejection; it does not yet prove ten-plus production users across all writes or crash recovery mid-transaction.
- Graceful shutdown and Firestore cleanup are implemented; final process-level shutdown test is still in the browser workflow.
- Dependency retry/backoff exists; a general circuit breaker for dependent services is not implemented.
- The browser smoke and WCAG 2.1 AA suite is being executed in CI; final result is pending.
- Vercel Node 22.x and protected source maps are configured, but the latest main commit is not yet confirmed as the production deployment. The last inspected production deployment was on an earlier commit.
- HTTPS is provided by Vercel's hosting edge, but an HTTP-to-HTTPS live redirect smoke test has not been completed.
- THB remains simulation/testnet-first. No production contract address was configured or verified on BscScan; no local/deployed ABI equality proof was recorded. The app accepts a wallet address rather than connecting a browser wallet, so wallet rejection/wrong-network UI tests are not applicable to the current flow.

**ABSENT — remaining build and verification queue**
1. Complete route-by-route request schemas for every endpoint, including required fields, types, ranges and unknown-field policy.
2. Run and pass the final Chromium browser suite at 320, 768 and 1280 px, including no-console-error, internal navigation, export, login/logout and accessibility checks.
3. Complete a full keyboard and screen-reader audit on every screen and interactive component.
4. Add a durable business audit trail for sensitive state-changing actions, distinct from HTTP request logs.
5. Add an isolated staging environment and perform a real restore from a selected daily snapshot.
6. Establish and verify an independent off-site backup/export, separate from the primary Supabase project.
7. Run production-like 10+ concurrent-user write/load tests and conflicting updates across rides, accounts, vehicles, settlements and inventory-related events.
8. Add process-crash/fault-injection tests for in-flight writes and recovery.
9. Add circuit breakers and bounded retry policies for external service dependencies.
10. Complete deployed-runtime readiness and post-deploy smoke tests against the latest production commit.
11. Complete the HTTP-to-HTTPS redirect check and confirm production source-map access is blocked.
12. Verify a real THB contract address on BscScan, compare the deployed ABI with the repository ABI, and test wrong-chain/rejected-wallet flows if a browser-wallet integration is introduced.
13. Verify the full transaction lifecycle against the intended testnet contract, including pending, confirmed and reverted outcomes.
14. Add a formal backup/restore drill record and disaster-recovery sign-off.

### Deployment and integration boundary

The last inspected Vercel production deployment was READY but referenced an earlier Git commit. The latest accumulated main-branch changes have not yet been confirmed deployed. Vercel deployment quota previously prevented creating a deployment for the current source. Do not treat GitHub Actions success as production deployment or live acceptance.

FlowLedger is logistics and warehousing. CabLink owns transport execution; Digital Mall owns commerce orders. CabLink currently has no verified authenticated FlowLedger API/event integration. The FlowLedger repository inspected for this audit still documents localStorage-backed application state and future backend integration. The CabLink ecosystem link is navigation only.


### Frontend, map and lifecycle polish — 28 December 2026

**Implemented on main**
- Consolidated visual interaction polish: consistent focus rings, keyboard-focusable scroll regions, clearer card depth, hover/pressed feedback, safe-area-aware controls and compact-screen adjustments.
- Added a rider map recenter control that is only present when maps are enabled.
- Rider home map now follows the first valid location fix, then allows free panning; location updates do not keep snapping the user's viewport back to their position.
- Nearby-driver markers refresh when the viewed area changes and on a 30-second refresh cycle. Landmarks refresh when zoomed into a useful area. Sequence guards prevent older network responses from overwriting newer map state.
- Added explicit unsubscribe/teardown for map viewport listeners, geolocation watches, polling timers, marker animations and Leaflet instances when screens are left.
- Rider pin picker, rider trip preview, rider live-trip tracking and driver live-job tracking now guard asynchronous map initialization and updates against stale screen generations.
- Map failure is non-blocking and now presents an honest fallback message instead of forcing a full-page reload or offering a retry that would not reconnect the screen's map controller.
- Scrollable main regions are keyboard-focusable. The browser acceptance test now creates an explicit Playwright browser context for axe.
- Added map lifecycle regression tests for refresh, stale async responses, map teardown and map preference handling.

**Verified CI**
- Commit: `8ad2cc6a7d91be91ed4c90652ff57289bab395bf`
- GitHub Actions run: `52324991482`
- Result: workflow completed successfully. Dependency audit, Node tests, Chromium installation and browser smoke/accessibility checks all passed.
- Browser smoke covers welcome, registration, account, responsive widths (320/768/1280), keyboard focus, axe WCAG 2.1 AA checks, data export, logout/login, internal links, browser errors and graceful server shutdown.

**Verification boundary**
The browser suite does not yet constitute a real-device field test of live GPS, external map tile availability, moving driver markers, routing-provider outages or production traffic. Those still require device/operator acceptance. A passing CI run is not a production deployment or pilot approval.


## Whole-app accumulation — 28 December 2026

- Hardened the standalone admin dashboard: API-derived table values and insight summaries are rendered as text nodes, not HTML strings; review actions are delegated and IDs are URL-encoded; keyboard submission, live status feedback, focus visibility and mobile table overflow are supported.
- Admin authorization middleware now fails closed with controlled service-unavailable responses if identity lookup or the admin-key rate limiter is unavailable.
- Shared trip tracking now avoids stale HTTP caching, preserves the last known view during transient outages, retries with a bounded delay, stops on invalid/expired links and releases resources on page exit.
- Trip chat polling now stops on explicit close and ignores responses that arrive after dismissal.
- Service worker shell cache version advanced to cablink-v52.
- Added regression assertions for admin safe rendering, chat polling teardown, tracking retry/cleanup and service-worker version.
- Verification must be read against the exact latest commit. Baseline 09845e92cd488fc1df8aec14c90b52e6dc3bd0d3 passed test run 52328622432 and Pages run 52328620402. Later commits triggered new workflows; do not transfer the earlier pass to newer SHAs.
- Repository description currently identifies the product as a TESTNET DEMO with simulated rides only and no real passenger trips or payments. This is a scope statement, not evidence that production payment or live transport operations exist.
- Real-device GPS, operator workflow, live transport, payment settlement, legal/regulatory and public-launch acceptance remain separate gates.

## Backend hardening — 28 December 2026

- PIN recovery now requires the raw admin bootstrap key, not merely an authenticated ADMIN session; attempts are rate-limited and authorization fails closed on limiter failure.
- Vehicle persistence now honours FIRESTORE through the Firestore adapter rather than falling through to local JSON. Vehicle-admin identity and rate-limit storage failures return controlled 503 responses.
- Regression tests added for these behaviours. Latest code revision: 47e01c6326827e0cbb18181fb327cbedefd10399. CI status for this latest revision is pending/unavailable; the prior revision 379d37f7c6870afa407df368f4fe8dd9a7fb7f7f passed CI.

## Driver approval lifecycle hardening

- Approval/rejection decisions are validated; conflicting post-review decisions return 409. Same-decision retries repair downstream work.
- Approval role and vehicle synchronization must succeed before APPROVED is persisted; failures are surfaced for retry rather than swallowed.
- Application-derived vehicle IDs are stable across retries. Admin routes distinguish 404, 400/409 and unexpected 500 errors.
- Regression tests added. Latest functional revision: 6db17778a85924747cd21f74745811ffac7f5722. CI pending/unavailable.

## Verified-driver gate and vehicle administration — 28 December 2026

- Driver go-online and driver ride operations now require a linked vehicle with VERIFIED status, not only an approved driver role.
- Admin vehicle updates now reject unknown fields and invalid service class, capacity, make/model, plate and verification status; HTTP errors distinguish invalid input, missing records and persistence failure.
- Regression checks cover the vehicle gate and admin input validation. Functional revision: 6a2716925e0b2d345221d5e3522e985a4828fa4b. CI pending verification.

## Driver eligibility UX — 28 December 2026

- Driver home disables Go Online until vehicle eligibility is loaded and verified; missing, pending, rejected or unavailable status keeps the control disabled. Server-side checks remain authoritative.
- Regression test added. Latest functional revision: b6e8f8d5062998d4199a74e47460f135a2937af0. CI pending.

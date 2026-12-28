# CabLink independent engineering inspection handover

Repository: https://github.com/Todd366/CabLink-pwa
Primary branch: main
Application: Botswana-focused ride-hailing and delivery-execution PWA, BSTM ecosystem
Inspection posture: independent verification required; do not assume roadmap or comments are correct merely because they are in the repository.

## Mission

Perform a fresh, adversarial, evidence-led review of the entire CabLink repository. Establish what works, what is incomplete, what is unsafe, what is duplicated or dead, and what must change before a controlled pilot or public launch. Prefer direct source inspection and executable tests over documentation claims.

Do not deploy to Vercel as part of this review. Do not introduce a new branch unless the repository owner explicitly changes the direct-to-main instruction. Preserve the existing single-app architecture unless evidence demonstrates a necessary change.

## System boundaries

- CabLink is authoritative for passenger rides, delivery execution, driver/vehicle assignment, pickup, transit, delivery confirmation, movement events, fares, reward records and driver settlement operations.
- Digital Mall is authoritative for commerce catalogue, checkout and customer orders. CabLink accepts delivery tasks through its marketplace API. Verify callbacks and Mall-side synchronization rather than assuming they are complete.
- FlowLedger is logistics and warehousing: inventory custody, receiving, dispatch and stock movement. It is not an accounting/finance ledger. No live CabLink↔FlowLedger API/event integration is currently evidenced.
- ELOS is an evidence/learning consumer. It must not silently make or override safety-critical operational decisions.
- THB rewards are simulation/testnet-first. Never represent them as real-value payouts without independent contract and operational verification.

## Architecture entry points

- Frontend: app/, plain JavaScript modules; index.html, admin.html, track.html, legal.html.
- Backend: backend/server.js, backend/server/app.js, backend/routes/, backend/services/, backend/canonical/, backend/storage/, backend/supabase/, backend/firebase/.
- Vercel function entry: api/index.js.
- Database migrations: database/supabase/.
- CI: .github/workflows/test.yml.
- Current engineering notes: docs/ARCHITECTURE.md, docs/REALITY_REVIEW.md, docs/ROADMAP.md, docs/RECOVERY.md, docs/LAUNCH_CHECKLIST.md.

## Required inspection sequence

1. Read package scripts, configuration, deployment routing, environment variable use and all database migrations.
2. Map every frontend screen/action to its backend endpoint and every endpoint to its service/storage implementation.
3. Enumerate every API route and audit authentication, authorization, ownership, input validation, rate limiting, error handling, idempotency, race safety and audit logging.
4. Trace canonical ride, driver, delivery, incident, settlement, account and reward lifecycles.
5. Verify all persistence adapters and fail-closed behaviour. Search for accidental local-memory/file fallbacks in production paths.
6. Inspect PWA installability, offline behaviour, service-worker caching, accessibility, responsive layout, localization and user-facing error states.
7. Run the complete Node suite, dependency audit, browser suite and build/lint checks. Record exact commit SHA, command, exit code and failures.
8. Review SQL/RLS/grants/RPCs, backup schedule, backup coverage, restore process and disaster-recovery assumptions. Do not perform destructive operations.
9. Verify Digital Mall integration boundaries and document the absence of FlowLedger integration as a separate dependency.
10. Produce a prioritized findings report with file/line evidence, severity, impact, reproduction steps, recommended fix and retest.

## Known state to independently re-check

- A public-error sanitizer regular-expression defect was found by CI in commit 79c6ea9 and corrected in 0769793. Confirm the fix and run all tests.
- The latest prior CI failure was in backend/middleware/security.js; the module could not load, causing the security test file to fail. The failure was not a product-wide 28-test logic failure; 28 was the aggregate count from the test runner's file-level failure cascade.
- Frontend/map lifecycle polish was committed through 8ad2cc6. The GitHub Actions run 52324991482 passed, including Node tests, dependency audit, Chromium browser smoke, responsive widths, keyboard focus and axe WCAG 2.1 AA checks. The browser suite does not replace real-device GPS/map-tile/provider testing.
- Supabase daily backups were observed in the same project, with 14-day retention. A temporary same-project reconstruction is not a staging restore.
- No independent off-site backup was verified.
- No durable business audit trail for every sensitive state change was verified.
- No general circuit breaker was verified.
- The Vercel production deployment was older than accumulated source. Deployment is outside this inspection scope.
- The app's 4-digit PIN acceptance and lack of phone ownership verification remain material identity risks.
- The route-wide JSON shape guard is not a substitute for endpoint-specific schemas and business-rule validation.
- FlowLedger is logistics/warehousing, never describe it as accounting.

These are starting hypotheses, not final findings. Re-check the actual current main branch before relying on any item.

## Latest frontend/map work to inspect\n\n- `app/css/app.css`: interaction states, focus visibility, responsive/safe-area polish and map control styling.\n- `app/js/map.js`: live marker validation, first-fix centering, non-blocking map failure fallback, viewport unsubscribe, explicit locate and resource teardown.\n- `app/js/screens/rider.js`: rider home map viewport refresh, geolocation watch cleanup, stale-response sequence guards, recenter control, and rider pin/live-trip map generation guards.\n- `app/js/screens/driver.js`: driver job map generation guards and polling teardown.\n- `tests/map_precision.test.js`: map lifecycle regression coverage.\n- `tests/browser-smoke.browser.js`: explicit Playwright context, accessibility and user-flow checks.\n\n## Required output

Return three separate lists:

1. PASS / VERIFIED: capability, exact source/test/infrastructure evidence, and the limit of what that evidence proves.
2. FAIL / INCOMPLETE: present but defective, weak, unsafe or not fully verified; include severity and reproduction.
3. ABSENT / BUILD: missing implementation or evidence, ordered by dependency and risk.

Then provide a system map and critical data-flow diagrams; route-by-route endpoint inventory and authorization matrix; test results and exact commit SHA; prioritized remediation plan with acceptance criteria; operational/legal/provider dependencies that code cannot satisfy; and explicit controlled-pilot and public-launch hold/release recommendations.

Do not inflate readiness percentages. Do not turn source-level implementation into a claim of live operation. Distinguish VERIFIED, CLAIMED, INFERRED, UNKNOWN and UNAVAILABLE. Do not change or remove the repository's safety and evidence boundaries merely to make a checklist appear green.


## Additional whole-app accumulation — 28 December 2026

Latest direct-to-main inspection and changes after the map/frontend pass:

- admin.html: admin application/account tables use DOM text nodes for record data; review actions use delegated listeners and encoded IDs; access errors are surfaced in live status text; tables scroll horizontally on narrow screens; keyboard submission and focus states are supported.
- Admin insights now use DOM-created elements and text nodes rather than assembling HTML strings from API response fields. This reduces the risk of API-controlled content becoming markup.
- backend/routes/driver_applications_api.js: administrator identity lookup and admin-key rate-limit failures return controlled 503 responses (fail closed) instead of leaving rejected async middleware operations unhandled.
- track.html: public trip tracking requests bypass HTTP cache, retains last known trip details on transient failures, retries with bounded backoff, stops for invalid/expired links, and disposes map/timer resources on page exit.
- app/js/screens/common.js: trip-chat polling is stopped on explicit sheet close; an in-flight response is ignored if the sheet has already been dismissed.
- sw.js: cache version advanced to cablink-v52 after the accumulated app changes.
- Regression tests added for admin rendering/access interactions, chat timer cleanup, shared-trip retry/teardown, and service-worker version.

Latest commits:
- 3d5bbd14e1de023f25b65fccb7301fc252a8bf4c — admin insights DOM rendering and chat lifecycle regression tests.
- 5b28055443dbbe8ef8fa12bb84efac329f788f38 — ignore in-flight chat responses after sheet dismissal.

Verification status:
- Earlier baseline commit 09845e92cd488fc1df8aec14c90b52e6dc3bd0d3 had a successful test workflow (run 52328622432) and Pages build/deployment workflow (run 52328620402).
- The latest commit and its workflow must be checked independently; intermediate runs were cancelled as newer commits superseded them.
- The repository's GitHub description states the current deployment is a TESTNET DEMO with simulated rides only and no real passenger trips or payments. Treat that as a repository-maintained scope statement, not proof of live operational capability.
- Do not equate CI or a Pages build with real-world field acceptance, production payment processing, regulatory approval, or launch authorization.

## Accumulation — 28 December 2026 (latest code batch)

- Restricted account PIN recovery to a dedicated raw-admin-key guard. An ordinary ADMIN session is no longer sufficient for this high-impact recovery action. The key path is rate-limited and fails closed when limiter storage is unavailable.
- Added regression coverage for PIN-recovery authorization.
- Implemented the configured Firestore adapter path for vehicle reads and writes. Previously, the vehicle service only handled SUPABASE explicitly and otherwise fell through to local JSON, even when FIRESTORE was selected.
- Hardened vehicle-admin authorization so session-store and rate-limiter outages return controlled 503 responses.
- Added regression coverage for Firestore vehicle persistence and fail-closed vehicle-admin authorization.
- Code commits: 63f09c2cfa0bc13d45e58e16a1a17e5d4a703545; 415cbc854ee4b9402578a064eccbc124e0bb84a3; 802b5455f0cc1c6631f61ad16e21e7ad48034b0c; 35391bcd7be5078a06e351b82526692ec294d02f; 11417874f3b34e8f01b70579e585ef7b4f806c4b; 2679e82be3e579e87b01777320ea2bdbe5042980; 47e01c6326827e0cbb18181fb327cbedefd10399.
- Verification boundary: the earlier revision 379d37f7c6870afa407df368f4fe8dd9a7fb7f7f passed its GitHub Actions workflow. This later code batch has not yet returned a workflow run at the time this note was written; do not treat it as CI-verified.

## Accumulation — driver approval lifecycle

- Approval now validates supported decisions and rejects attempts to reverse an already reviewed application. Repeating the same decision is safe and retries downstream synchronization.
- Approval assigns the APPROVED_DRIVER role and creates the linked vehicle before persisting the final APPROVED application status. Dependency failures are no longer swallowed; the application remains pending and can be retried.
- Vehicle IDs created from applications are deterministic from the application ID, preventing duplicate vehicle identities on repeated approval attempts.
- Admin approval/rejection routes now distinguish not-found, invalid/conflicting decisions, and unexpected dependency failures instead of reporting every error as 404.
- Regression coverage added for decision validation, retry-safe role/vehicle synchronization, stable vehicle identity, and HTTP error mapping.
- Latest functional commit: 6db17778a85924747cd21f74745811ffac7f5722. CI has not yet returned a workflow run for this revision; do not mark it verified.

## Accumulation — verified-driver operational gate (28 December 2026)

- Added a shared verified-vehicle middleware to the canonical ride routes. Driver-only ride acceptance and counter-offer operations now require both APPROVED_DRIVER role and a vehicle record whose verificationStatus is VERIFIED.
- Driver go-online now independently checks the linked vehicle record after checking application approval. A driver cannot enter the online registry with a pending, missing or rejected vehicle.
- Vehicle admin PATCH now validates the request object, rejects unknown fields, validates service class, capacity (integer 1–20), make/model, plate and verification status, and returns 400 for invalid input, 404 for missing vehicle and 500 for unexpected persistence errors.
- Added regression checks for online/ride vehicle gating and strict vehicle-admin validation.
- Functional commits: a6ee0506d48b9dd26077da922850f830d76fb8fa; 2d1fe0de64071a29eed84b09eddb4dc6085bf98b; f0f01ddf23ac54967119575e2e3f64e177b9c7e9; 0f437c97757db14a3d41764f303b12af23009dc1; 6a2716925e0b2d345221d5e3522e985a4828fa4b.
- CI has not yet been checked for this exact functional revision. Do not mark it verified until its workflow completes.

## Driver eligibility UX accumulation — 28 December 2026

- Driver home now keeps the Go Online control disabled until the linked vehicle check completes and confirms VERIFIED. Missing, pending, rejected or unavailable vehicle status keeps the control disabled and shows an explanatory status. Backend checks remain authoritative.
- Added a regression assertion for the initial disabled state and fail-closed UI state on lookup failure.
- Latest functional commit: b6e8f8d5062998d4199a74e47460f135a2937af0. CI run 52350165600 was still in progress at the previous check; later commits may supersede it. Verify the newest workflow before claiming a pass.

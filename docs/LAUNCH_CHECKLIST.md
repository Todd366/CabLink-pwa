# CabLink release and pilot readiness checklist

**Current classification: engineering handover candidate — not cleared for public launch.**

A checked item means evidence exists in source, tests or the named infrastructure record. It does not prove that the current production deployment contains the latest source.

## 1. Source-level capabilities

- [x] One PWA codebase with rider, driver, admin and delivery-task journeys.
- [x] Server-authoritative fare calculation and role/ownership checks on protected operations.
- [x] One active ride per rider and one active job per driver constraints.
- [x] Conditional ride-state transitions and race-conflict handling.
- [x] Driver/vehicle approval controls and vehicle verification gates.
- [x] Server-side session revocation on logout.
- [x] Authenticated account data export with credential/secret-field exclusions.
- [x] Durable-storage adapters and fail-closed production rate limiting.
- [x] Daily in-project backup mechanism and documented recovery runbook.
- [x] Pending/confirmed/reverted-aware reward transaction handling; simulation remains the safe default.
- [x] Loading, retryable error and request-correlation behaviour.
- [x] English/Setswana translation coverage checks.

## 2. Automated verification

- [x] Node test suite exists and runs in GitHub Actions.
- [x] Dependency audit is a CI gate (npm audit --audit-level=high).
- [x] Concurrent authenticated-read and rate-limit tests exist.
- [x] Ride-state race regression coverage exists.
- [x] Latest main Node test run is green.
- [x] Chromium browser suite passes at 320, 768 and 1280 px.
- [x] Browser console/page-error checks pass.
- [x] Automated axe WCAG 2.1 AA checks pass.
**Latest automated evidence:** commit `9a84f3a797075ec4e778f0411767102e1d428091`; GitHub Actions test run [52776032038](https://github.com/Todd366/CabLink-pwa/actions/runs/52776032038) completed successfully, including `npm audit --audit-level=high`, `node --test tests/*.test.js`, Chromium installation and `npm run test:browser`. This does not sign off manual screen-reader review or production-like load/fault testing.

- [ ] Full keyboard and screen-reader review is signed off.
- [ ] Production-like write/load and fault-injection tests are complete.

## 3. Live service and data controls

- [ ] MapTiler Cloud account and commercial map plan are active; browser API key is restricted to CabLink's exact production origin.
- [ ] Geoapify Routing and Geocoding APIs are configured; server-only API key is stored as GEOAPIFY_API_KEY and combined quota/rate limits are monitored.
- [ ] Representative Botswana routes (urban, peri-urban, inter-town and rural) are compared with actual roads and driver feedback; route coverage and wrong-road cases are recorded.
- [ ] Route fallback behaviour is tested with provider timeout, quota exhaustion and invalid geometry; estimates are never presented as verified road routes.
- [ ] Pin snapping is tested separately; production snapping requires a privately operated OSRM-compatible endpoint configured as OSRM_URL.


- [x] Supabase RLS and forced RLS were observed enabled for CabLink store and backup tables.
- [x] Atomic rate-limit RPC passed a 12-concurrent-request test (4 allowed, 8 rejected).
- [x] Daily backup schedule and latest snapshot were observed active/successful.
- [x] Same-project snapshot reconstruction matched the recorded row count.
- [ ] Separate staging project restore drill is completed and recorded.
- [ ] Independent off-site backup/export is configured and restore-tested.
- [ ] Durable business audit trail for sensitive state changes is implemented and verified.
- [ ] Crash/restart recovery during in-flight operations is tested.
- [ ] General circuit breakers and bounded dependency retry policies are implemented.

## 4. Pilot operations — owner action required

- [ ] Confirm support phone and WhatsApp contacts are configured and tested.
- [ ] Verify each driver applicant's identity, licence, vehicle permit and insurance before approval.
- [ ] Confirm local taxi/PSV regulatory requirements and operational permissions with relevant authorities.
- [ ] Compare calculated fares against observed local fares on representative routes; document adjustments.
- [ ] Complete a controlled pilot with real operators and consenting participants; capture incidents and app errors.
- [ ] Test push delivery on supported Android devices, including Huawei devices without Google services.
- [ ] Confirm passenger support, emergency escalation and incident-response ownership.
- [ ] Have terms, privacy notice, data retention and consumer-facing claims reviewed by Botswana counsel.
- [ ] Confirm hosting/database plan suitability for intended commercial use and expected traffic.

## 5. Integrations and ecosystem boundaries

- **Digital Mall:** CabLink exposes a task-creation/status interface. End-to-end delivery-progress synchronization still depends on configured callbacks and the Mall-side implementation. Verify with a live test order before claiming complete integration.
- **FlowLedger:** logistics and warehousing system. No authenticated CabLink↔FlowLedger API/event contract or verified data exchange is implemented. The current CabLink link is navigation only.
- **ELOS:** any future event feed must be evidence-oriented and must not autonomously override safety-critical operations.
- **THB:** simulation/testnet-first. Before real-value use, independently verify the deployed contract, ABI, ownership/admin controls, token economics, transaction lifecycle and legal treatment. No production token/payment capability is claimed here.

## 6. Release boundary

A source commit, green CI run, successful staging restore and production deployment are four different facts. Record each independently.

The latest Vercel deployment is intentionally outside this engineering accumulation. Do not describe latest main source as production-live until the deployed commit SHA and live readiness/smoke checks are verified.

**Release decision:** hold public launch until sections 2–5 have the required evidence and accountable sign-off.


## 6. Passenger payment and receipt controls

- [ ] Implement and test a payment-received acknowledgement for cash and mobile-money rides, with both parties' confirmation or an auditable dispute path.
- [ ] Store payment method, amount, reference where applicable, confirmation timestamps and confirming account IDs against the canonical ride.
- [ ] Issue a receipt only after payment is confirmed; keep unconfirmed trips clearly labelled as unpaid/unverified.
- [ ] Reconcile completed rides, passenger payments and driver/platform balances without treating ride completion as proof of payment.

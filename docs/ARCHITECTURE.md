# Architecture

How the one CabLink app is laid out. `tests/docs.test.js` checks that every path named here exists.

## Front end (`app/`)
- `app/js/main.js` starts the app and sets up routes; `router.js` is the router; `shell.js` is the page frame and tab bar.
- `app/js/screens/` has one file per area: `welcome.js`, `auth.js`, `rider.js` (home, search, trip, live ride, trips), `driver.js` (home, job, earnings), `account.js`, `help.js`, `rewards.js`, `ecosystem.js`, `admin.js`, and `common.js` (parts shared between them).
- `app/js/` helpers: `api.js` (calls to the server), `store.js` (what this phone remembers), `i18n.js` (English and Setswana text), `map.js`, `places.js`, `fare.js`, `eta.js`, `insights.js`, `alerts.js`, `push.js`, `reporter.js`, `ui.js`.
- `app/css/app.css` is the only stylesheet. `sw.js` is the service worker; its version is raised with every release so phones refresh.

## Back end (`backend/`)
- `backend/server.js` starts Express; `backend/server/` holds the app setup.
- `backend/routes/` has one file per group of endpoints (rides, geo, drivers, vehicles, rewards, safety, marketplace for Digital Mall, and so on).
- `backend/canonical/` is the ride engine and its storage; `backend/pricing/` is fares, the offer band and negotiation.
- `backend/geo/` is place search and road routing; `backend/services/` is the shared business logic; `backend/rewards/` and `backend/blockchain/` are THB rewards.
- `backend/storage/`, `backend/supabase/` and `backend/firebase/` are the storage adapters. `api/index.js` is the Vercel entry point.

## Data
- `database/supabase/001_init.sql` is the table the production adapter uses. Local development writes to `backend/data/`, which is not committed.

## Rules the tests enforce
One stylesheet with each rule defined once; each translation key defined once; no archive folders or old copies; the rider screen shows the trip code the driver must enter; every package script points at a file that exists.


## BSTM ecosystem ownership and integration boundaries

- **CabLink owns movement execution:** passenger rides, delivery jobs, driver/vehicle assignment, pickup, transit, delivery confirmation and movement-event history.
- **Digital Mall owns commerce:** product listings, carts, checkout and canonical customer orders. Its server-to-server integration creates CabLink delivery tasks through `POST /api/marketplace/tasks`; it can read task status through `GET /api/marketplace/tasks/:id/status`. CabLink's completion webhook is optional and requires `MARKETPLACE_WEBHOOK_URL`.
- **FlowLedger owns logistics and warehousing:** warehouse operations, stock custody, inventory movement, dispatch/receiving and fulfilment records. It is not CabLink's accounting ledger. CabLink must not create or mutate FlowLedger inventory records directly.
- **ELOS owns learning and evidence analysis:** it may consume structured operational events and produce analysis; it must not autonomously override safety-critical live operations.
- **Current integration status:** CabLink has a Digital Mall task-creation/status interface. No FlowLedger API client, authenticated FlowLedger endpoint, event contract or verified CabLink↔FlowLedger data exchange was found in this repository. The FlowLedger repository inspected for this audit documents localStorage-backed application state and says backend API integration remains future work. Therefore the FlowLedger link in the CabLink ecosystem screen is navigation only, not a live integration.
- **Future FlowLedger integration gate:** agree and version an authenticated event/API contract first. Send delivery and custody events with stable event IDs, source IDs, timestamps and idempotency keys. FlowLedger remains authoritative for warehouse/inventory state; CabLink remains authoritative for transport execution. Retries must not duplicate stock movements.
- **Financial ownership:** fare calculation, payment state and driver settlement are CabLink operational records. They must not be sent to FlowLedger under the assumption that FlowLedger is an accounting ledger. Any future finance integration requires a separately identified owner and approved contract.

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

# CabLink

Status: [ENGINEERING HANDOVER CANDIDATE — CI AND LIVE ACCEPTANCE GATES REMAIN]

Ride-hailing for Botswana, part of the BSTM ecosystem. One installable web app (PWA) for riders, drivers and admins, with negotiated fares, trip codes, trip chat and THB rewards on BSC testnet. Rides are paid in cash.

- Front end: plain JavaScript modules in `app/`, no build step. Pages: `index.html` (app), `admin.html`, `track.html`, `legal.html`.
- Back end: Node 22 and Express in `backend/`, served on Vercel through `api/index.js`.
- Data: Supabase in production, local JSON files in `backend/data/` for development.
- Tests: `npm test` (Node's built-in runner); `npm run test:browser` (Playwright + axe, Chromium required); CI also runs `npm audit --audit-level=high`.

Run locally: `npm install`, copy `.env.example` to `.env`, then `npm start`.

Where things are written down: `docs/ARCHITECTURE.md` (what lives where), `docs/ROADMAP.md` (what we are building next and what is waiting on a decision), `docs/LAUNCH_CHECKLIST.md` (release gates), `docs/REALITY_REVIEW.md` (open risks), and `docs/CLAUDE_HANDOVER.md` (independent inspection brief).

One app, one repo. The tests fail the build if an archive folder, a backup or old copy, a second front end, or a duplicated style rule or translation key appears.

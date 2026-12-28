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

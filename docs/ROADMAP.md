CABLINK ROADMAP (source of next direction)
Owner: Todd. Architect: Claude. Updated 2026-12-03. A thing is only CONFIRMED when Todd says so or a terminal shows it.

RULES THAT DO NOT CHANGE
One CabLink, one repo, one front end, one backend, built in place. No archive folders, no old copies (tests fail the build if one appears). Every button works end to end or is not shown. No invented numbers, ratings, driver counts or user counts. Pilot look: invite-only drivers. Delivery: patchNN.sh, Todd runs it, then pushes. THB stays testnet. STRIPE_ENABLED stays false.

PRICING (decided)
Negotiated fares for rides, no surge. Deliveries fixed. Offer band 0.85 to 1.30 of the fair fare, minimum P10 (PROPOSED, not yet confirmed by Todd). Driver keeps about 89 percent of a ride fare in the current code (12 percent fee on cost); deliveries 80/20. Not yet confirmed as the number to promise.

BUILT AND PUSHED (patches 01 to 12; 13 and 14 packaged)
01 map-first home, pin picker, place search, road-distance fares, Help. 02 negotiated fares. 03 pending-driver fix. 04 trip code, trip chat. 05 null text, coordinates, map tiles, grouped Account. 06 redesign drop 1 (welcome, map home, offer meter, calm map, on-device suggestions). 07 one-app cleanup. 08 restored rider trip code and chat lost in 05. 09 live ride screen. 10 Trips history, duplicate translation keys. 11 driver home request cards. 12 driver Earnings (kept after fee, best time). 13 driver job screen. 14 usual-offer memory.

OPEN, NEEDS TODD
bstm-marketplace-app zip, so the Mall's server can send deliveries with the new MARKETPLACE_API_KEY.
Second ADMIN account (POST /api/admin/bootstrap), then approve the driver application and verify the vehicle, so a full real trip can be tested.
Confirm the driver share to promise (about 89 percent rides).
Setswana wording for the new lines (they show in English until then).
Real-phone check of the calmer map tint and the new screens.
Git history clean (removes old generations from history; needs a backup and an explicit yes).

NEXT BUILD
Show the driver share on the driver and rider screens once confirmed. Account and Help restyle. Pickup pin snapping to the nearest road. ETA from real trip times once there are trips. Driver idle tip from busy areas. Admin screens left as they are. A real map style needs a free tile provider (OpenFreeMap vector tiles would add a heavy map library; decide after the pilot).

ALIVE LAYER (rules only, no AI model, on-device memory)
Built: suggestion from repeat trips, usual offer, THB line, driver kept and best time. Everything needs real trips to get smarter, and stays silent until it has them.

# CabLink map provider setup

**Status:** integration code is present on the working branch. Provider accounts, keys, billing plans and real Botswana coverage have not yet been activated or verified.

## 1. Map display — MapTiler Cloud

1. Create a MapTiler Cloud account.
2. Select a commercial subscription such as Flex. The Free plan is for testing and non-commercial use; Flex is currently listed at USD 30/month, with extra usage billed separately.
3. Create a dedicated API key for CabLink.
4. Restrict the key to CabLink's exact production web origin. This key is intentionally used by the browser to request map tiles; it must not be treated as a server secret.
5. Choose the map style. The current default is `streets-v4`.

Set these Vercel environment variables:

- `MAPTILER_PUBLIC_KEY` — browser key, restricted by allowed origin.
- `MAPTILER_MAP_ID` — map style ID, normally `streets-v4`.

The app uses MapTiler's documented raster tile URL through Leaflet. MapTiler attribution remains visible in the map.

## 2. Search, reverse geocoding and route calculations — Geoapify

1. Create a Geoapify MyProjects account and project.
2. Create an API key for the server-side CabLink integration.
3. Ensure the project has the Geocoding and Routing APIs available.
4. Store the key only as a Vercel server environment variable. Do not prefix it with `VITE_`, place it in browser code, or commit it.
5. Restrict the key to the APIs CabLink uses. If the hosting environment has stable outbound IP addresses, add those to the key's IP restrictions.

Set:

- `GEOAPIFY_API_KEY` — server-only key used by place search, reverse geocoding and routing.

Geoapify documents commercial use on its Free plan within its published limits (currently 3,000 credits/day and up to 5 requests/second). Its API 10 plan is currently listed at USD 59/month with 10,000 credits/day and up to 12 requests/second. Routing, forward geocoding and reverse geocoding all consume the same project quota, so monitor combined usage and upgrade before the pilot exceeds the plan.

The route request uses Geoapify's `approximated` traffic option. This is a modeled traffic estimate, not live observed traffic.

## 3. Optional road snapping — private OSRM-compatible service

Geoapify's Routing API does not provide the OSRM-compatible nearest-road endpoint CabLink currently uses for pin snapping. Production does not call the public OSRM demo server.

If production pin snapping is required, provision a private OSRM-compatible routing endpoint and set:

- `OSRM_URL` — private endpoint base URL, without a trailing slash.

Until this is configured, a pickup pin is retained as selected rather than being silently snapped by a public demonstration service.

## 4. Vercel configuration

Add the variables to the correct Vercel environments (Production and Preview as appropriate), then redeploy only when the deployment is explicitly approved:

- `MAPTILER_PUBLIC_KEY`
- `MAPTILER_MAP_ID=streets-v4`
- `GEOAPIFY_API_KEY`
- `OSRM_URL` only if a private compatible router has been provisioned

The code supports development fallbacks, but production does not use public OSRM or Photon demonstration endpoints. If production credentials are missing, the app reports that the map provider is unavailable or labels route distance/time as estimates.

## 5. Verification before commercial pilot

- Confirm the map loads from the CabLink production origin and attribution is visible.
- Confirm the public MapTiler key is rejected from an unapproved origin.
- Confirm Geoapify keys are absent from browser bundles and public configuration responses.
- Test place search and reverse geocoding in Gaborone, Palapye, Francistown, Maun, smaller settlements and rural pickup points.
- Compare routed roads and distances with real driver journeys; record wrong-road, missing-road and access-restriction cases.
- Test provider timeout, 429 quota responses, invalid geometry and network loss.
- Confirm route estimates are visibly distinguished from provider-backed road routes.
- Monitor the combined Geoapify credit quota and MapTiler tile usage before expanding the pilot.

**Important limitations:** provider coverage and road quality in Botswana still require field validation. Geoapify's approximated traffic is not a live traffic feed. A configured API key proves connectivity, not commercial readiness, route accuracy, regulatory approval or service availability.
// Optional maps (Leaflet + OpenStreetMap). Loaded only when someone taps
// "Show map", so people on weak or expensive data never pay for it.
// If the library or tiles cannot load, the app keeps working without it.
import { bearing, metres, easeOut, lerpPoint, matchCars } from "./geomath.js";
const LEAFLET = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/";
let loading = null;

export function loadLeaflet() {
    if (window.L) return Promise.resolve(window.L);
    if (loading) return loading;
    loading = new Promise((resolve, reject) => {
        const css = document.createElement("link");
        css.rel = "stylesheet"; css.href = LEAFLET + "leaflet.min.css"; document.head.append(css);
        const js = document.createElement("script");
        js.src = LEAFLET + "leaflet.min.js"; js.async = true;
        js.onload = () => (window.L ? resolve(window.L) : reject(new Error("map library missing")));
        js.onerror = () => { loading = null; reject(new Error("offline")); };
        document.head.append(js);
    });
    return loading;
}

const dot = (L, cls, label) => L.divIcon({ className: "mk " + cls, html: "<span>" + (label || "") + "</span>", iconSize: [28, 28], iconAnchor: [14, 14] });
const GABORONE = [-24.6541, 25.9086];
const LM_ICON = { mall: "🛍", hospital: "✚", transport: "🚌", education: "🎓", market: "🧺", police: "🛡", hotel: "🛏" };
const calm = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const carIcon = L => L.divIcon({ className: "mk mk-car2", html: '<svg class="car-arrow" viewBox="0 0 24 24" width="30" height="30"><path d="M12 2.5 20 21l-8-4.2L4 21z" fill="#06502f" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>', iconSize: [30, 30], iconAnchor: [15, 15] });

// Move a car marker smoothly to a new position and turn it to face the way it is going.
// A jump of more than 2 km, or reduced-motion, just places it.
function glide(marker, to, ms = 1800) {
    const from = marker.getLatLng(), a = { lat: from.lat, lng: from.lng }, d = metres(a, to);
    const arrow = marker.getElement && marker.getElement() && marker.getElement().querySelector(".car-arrow");
    if (arrow && d >= 3) arrow.style.transform = "rotate(" + Math.round(bearing(a, to)) + "deg)";
    if (marker._glide) cancelAnimationFrame(marker._glide);
    if (d < 1 || d > 2000 || calm()) { marker.setLatLng([to.lat, to.lng]); return; }
    const t0 = performance.now();
    const step = now => {
        const k = easeOut((now - t0) / ms), p = lerpPoint(a, to, k);
        marker.setLatLng([p.lat, p.lng]);
        marker._glide = k < 1 ? requestAnimationFrame(step) : null;
    };
    marker._glide = requestAnimationFrame(step);
}

let mapConfigPromise = null;
async function getMapConfig() {
    if (!mapConfigPromise) mapConfigPromise = fetch("/api/config", { headers: { Accept: "application/json" } })
        .then(r => r.ok ? r.json() : null).catch(() => null);
    return mapConfigPromise;
}
async function base(container, { center = GABORONE, zoom = 12, zoomControl = true } = {}) {
    try {
        const [L, config] = await Promise.all([loadLeaflet(), getMapConfig()]);
        container.replaceChildren();
        const map = L.map(container, { zoomControl, attributionControl: true }).setView(center, zoom);
        if (config && config.mapTileTemplate && config.mapProvider === "maptiler") {
            L.tileLayer(config.mapTileTemplate, { maxZoom: 20, attribution: '© MapTiler · © OpenStreetMap contributors · <a href="https://www.geoapify.com/" target="_blank" rel="noopener">Powered by Geoapify</a>' }).addTo(map);
        } else if (config && config.mapProvider === "osm-community") {
            L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "© OpenStreetMap contributors" }).addTo(map);
        } else {
            const notice = document.createElement("div");
            notice.className = "map-service-notice";
            notice.textContent = "Map service is not configured. You can still search for a place or enter a pickup.";
            container.append(notice);
        }
        // Phones lay the page out late: re-measure after layout settles and whenever the box changes size,
        // otherwise the map shows grey strips where tiles never loaded.
        [50, 300, 900].forEach(ms => setTimeout(() => { if (container.isConnected) map.invalidateSize(); }, ms));
        if (window.ResizeObserver) {
            const ro = new ResizeObserver(() => { if (container.isConnected) map.invalidateSize(); });
            ro.observe(container);
            map.on("unload", () => ro.disconnect());
        }
        return { L, map };
    } catch (e) {
        loading = null;
        const msg = document.createElement("span");
        msg.textContent = "Map unavailable right now. Search or enter an address to continue without it.";
        container.replaceChildren(msg);
        container.classList.add("map-off");
        return null;
    }
}

// Route preview / live tracking. update() can be called repeatedly.
// `route` is a list of [lat, lng] points drawn as the road line.
export async function routeMap(container, { from, to, route, routeSource } = {}) {
    const m = await base(container, { zoomControl: false });
    if (!m) return { update() {}, destroy() {} };
    const { L, map } = m;
    const marks = {};
    let line = null, lineKey = "";
    const place = (key, pt, icon) => {
        if (!pt) { if (marks[key]) { marks[key].remove(); delete marks[key]; } return; }
        if (marks[key] && key === "car") glide(marks[key], pt);
        else if (marks[key]) marks[key].setLatLng([pt.lat, pt.lng]);
        else marks[key] = L.marker([pt.lat, pt.lng], { icon, interactive: false }).addTo(map);
    };
    const fit = () => {
        const pts = Object.values(marks).map(x => x.getLatLng());
        if (line) line.getLatLngs().forEach(p => pts.push(p));
        if (pts.length > 1) map.fitBounds(L.latLngBounds(pts), { padding: [48, 48], maxZoom: 16 });
        else if (pts.length === 1) map.setView(pts[0], 14);
    };
    let currentRouteSource = routeSource;
    const update = ({ from, to, driver, route, routeSource: nextRouteSource } = {}) => {
        place("from", from, dot(L, "mk-a", "A")); place("to", to, dot(L, "mk-b", "B")); place("car", driver, carIcon(L));
        if (nextRouteSource !== undefined) currentRouteSource = nextRouteSource;
        // Only draw geometry returned by a real road router. Straight-line fallback
        // geometry is an estimate, not a road, and must never look like turn-by-turn data.
        const road = currentRouteSource === "osrm" && Array.isArray(route) && route.length >= 2 ? route : null;
        const k = road ? "road:" + road.length + ":" + road[0] + ":" + road[road.length - 1] : "";
        if (k !== lineKey) {
            lineKey = k;
            if (line) { line.remove(); line = null; }
            if (k) line = L.polyline(road, { color: "#05667f", weight: 5, opacity: .9, className: "route-line" }).addTo(map);
            update.fitted = false;
        }
        if (!update.fitted) { fit(); update.fitted = Object.keys(marks).length > 1; }
    };
    update({ from, to, route, routeSource });
    return { update, destroy: () => map.remove() };
}

// Pin picker, Uber style: the pin stays in the middle and you move the map under it.
// onMove({lat,lng}) fires when the map settles. Returns {get(), locate(lat,lng), destroy()}.
export async function pinPicker(container, start, onMove) {
    const m = await base(container, { center: start ? [start.lat, start.lng] : GABORONE, zoom: start ? 16 : 13, zoomControl: false });
    if (!m) return null;
    const { map } = m;
    const pin = document.createElement("div");
    pin.className = "centerpin"; pin.innerHTML = "<i></i><b></b>";
    container.append(pin);
    const read = () => { const c = map.getCenter(); return { lat: c.lat, lng: c.lng }; };
    map.on("movestart", () => pin.classList.add("lift"));
    map.on("moveend", () => { pin.classList.remove("lift"); onMove(read()); });
    onMove(read());
    return { get: read, locate: (lat, lng) => map.setView([lat, lng], 17), destroy: () => map.remove() };
}

// Full-screen background map for the passenger home: your position plus nearby drivers.
export async function liveMap(container) {
    const m = await base(container, { center: GABORONE, zoom: 13, zoomControl: false });
    if (!m) return { setUser() {}, setDrivers() {}, setLandmarks() {}, onView() {}, destroy() {} };
    const { L, map } = m;
    let me = null, ring = null, hasCentered = false, destroyed = false, driverExpiry = null, driverUpdatedAt = 0;
    const cars = [], lms = [];
    const you = L.divIcon({ className: "mk mk-me", html: "<span></span>", iconSize: [22, 22], iconAnchor: [11, 11] });
    return {
        // accuracy (metres) draws the soft circle: how sure the phone is. Capped so a bad fix does not flood the map.
        setUser(lat, lng, accuracy, follow = false) {
            if (destroyed || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) return;
            if (me) me.setLatLng([lat, lng]); else me = L.marker([lat, lng], { icon: you, interactive: false }).addTo(map);
            const r = Number(accuracy);
            // Never draw a capped accuracy circle: that would visually claim a better GPS fix
            // than the device actually supplied. Hide the ring when uncertainty is excessive.
            if (Number.isFinite(r) && r >= 10 && r <= 400) {
                if (ring) ring.setLatLng([lat, lng]).setRadius(r); else ring = L.circle([lat, lng], { radius: r, color: "#05667f", weight: 1, opacity: .35, fillColor: "#05667f", fillOpacity: .08, interactive: false }).addTo(map);
            } else if (ring) { ring.remove(); ring = null; }
            if (follow || !hasCentered) { map.setView([lat, lng], r > 120 ? 15 : 16); hasCentered = true; }
        },
        // Cars keep their marker between updates, so they glide and turn instead of blinking to a new spot.
        setDrivers(list) {
            if (destroyed || !Array.isArray(list)) return;
            list = list.filter(d => Number.isFinite(Number(d.lat)) && Number.isFinite(Number(d.lng)));
            const olds = cars.map(c => c.getLatLng()), news = list.map(d => ({ lat: d.lat, lng: d.lng }));
            const match = matchCars(olds, news), taken = new Set();
            const next = [];
            match.forEach(([i, j]) => {
                if (j >= 0) { taken.add(j); glide(cars[j], news[i], 2400); next.push(cars[j]); }
                else next.push(L.marker([news[i].lat, news[i].lng], { icon: carIcon(L), interactive: false }).addTo(map));
            });
            cars.forEach((c, j) => { if (!taken.has(j)) c.remove(); });
            cars.splice(0, cars.length, ...next);

            // If the network stops returning fresh driver positions, do not leave
            // old cars looking live forever. Successful empty responses are fresh too.
            driverUpdatedAt = Date.now();
            if (driverExpiry) clearTimeout(driverExpiry);
            driverExpiry = setTimeout(() => {
                if (!destroyed && Date.now() - driverUpdatedAt >= 90000) {
                    cars.forEach(c => { if (c._glide) cancelAnimationFrame(c._glide); c.remove(); });
                    cars.length = 0;
                    driverExpiry = null;
                }
            }, 90000);
        },
        // Real places from the server. Tapping one calls onPick(place). Labels show only when zoomed in.
        setLandmarks(list, onPick) {
            if (destroyed || !Array.isArray(list)) return;
            lms.splice(0).forEach(m => m.remove());
            list.forEach(p => {
                const icon = L.divIcon({ className: "mk mk-lm lm-" + p.type, html: "<span>" + LM_ICON[p.type] + "</span><b>" + p.name.replace(/[<>&]/g, "") + "</b>", iconSize: [24, 24], iconAnchor: [12, 12] });
                lms.push(L.marker([p.lat, p.lng], { icon, keyboard: false }).on("click", () => onPick(p)).addTo(map));
            });
        },
        // Called when the map settles after being moved; gives the centre and zoom. The first call is the current view.
        onView(cb) { const fire = () => { if (destroyed) return; const c = map.getCenter(); container.classList.toggle("zoomed-in", map.getZoom() >= 16); cb({ lat: c.lat, lng: c.lng, zoom: map.getZoom() }); }; map.on("moveend", fire); fire(); return () => map.off("moveend", fire); },
        locate(lat, lng) { if (!destroyed && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))) map.setView([lat, lng], 16, { animate: !calm() }); },
        destroy() { if (destroyed) return; destroyed = true; if (driverExpiry) clearTimeout(driverExpiry); driverExpiry = null; cars.forEach(c => { if (c._glide) cancelAnimationFrame(c._glide); c.remove(); }); lms.forEach(m => m.remove()); if (ring) ring.remove(); if (me) me.remove(); map.remove(); }
    };
}

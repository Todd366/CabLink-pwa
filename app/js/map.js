// Optional maps (Leaflet + OpenStreetMap). Loaded only when someone taps
// "Show map", so people on weak or expensive data never pay for it.
// If the library or tiles cannot load, the app keeps working without it.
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

async function base(container, { center = GABORONE, zoom = 12, zoomControl = true } = {}) {
    try {
        const L = await loadLeaflet();
        container.replaceChildren();
        const map = L.map(container, { zoomControl, attributionControl: true }).setView(center, zoom);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "© OpenStreetMap" }).addTo(map);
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
        const msg = document.createElement("span"); msg.textContent = "Map not available right now. You can continue without it.";
        const again = document.createElement("button"); again.type = "button"; again.className = "btn ghost"; again.textContent = "Try the map again";
        again.onclick = () => location.reload();
        container.replaceChildren(msg, again);
        container.classList.add("map-off");
        return null;
    }
}

// Route preview / live tracking. update() can be called repeatedly.
// `route` is a list of [lat, lng] points drawn as the road line.
export async function routeMap(container, { from, to, route } = {}) {
    const m = await base(container, { zoomControl: false });
    if (!m) return { update() {}, destroy() {} };
    const { L, map } = m;
    const marks = {};
    let line = null, lineKey = "";
    const place = (key, pt, icon) => {
        if (!pt) { if (marks[key]) { marks[key].remove(); delete marks[key]; } return; }
        if (marks[key]) marks[key].setLatLng([pt.lat, pt.lng]); else marks[key] = L.marker([pt.lat, pt.lng], { icon, interactive: false }).addTo(map);
    };
    const fit = () => {
        const pts = Object.values(marks).map(x => x.getLatLng());
        if (line) line.getLatLngs().forEach(p => pts.push(p));
        if (pts.length > 1) map.fitBounds(L.latLngBounds(pts), { padding: [48, 48], maxZoom: 16 });
        else if (pts.length === 1) map.setView(pts[0], 14);
    };
    const update = ({ from, to, driver, route } = {}) => {
        place("from", from, dot(L, "mk-a", "A")); place("to", to, dot(L, "mk-b", "B")); place("car", driver, dot(L, "mk-car", "●"));
        const k = route && route.length ? route.length + ":" + route[0] + ":" + route[route.length - 1] : "";
        if (k !== lineKey) {
            lineKey = k;
            if (line) { line.remove(); line = null; }
            if (k) line = L.polyline(route, { color: "#05667f", weight: 5, opacity: .9 }).addTo(map);
            update.fitted = false;
        }
        if (!update.fitted) { fit(); update.fitted = Object.keys(marks).length > 1; }
    };
    update({ from, to, route });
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
    if (!m) return { setUser() {}, setDrivers() {}, destroy() {} };
    const { L, map } = m;
    let me = null, ring = null;
    const cars = [];
    const you = L.divIcon({ className: "mk mk-me", html: "<span></span>", iconSize: [22, 22], iconAnchor: [11, 11] });
    return {
        // accuracy (metres) draws the soft circle: how sure the phone is. Capped so a bad fix does not flood the map.
        setUser(lat, lng, accuracy) {
            if (me) me.setLatLng([lat, lng]); else me = L.marker([lat, lng], { icon: you, interactive: false }).addTo(map);
            const r = Math.min(Math.max(Number(accuracy) || 0, 0), 400);
            if (r >= 10) {
                if (ring) ring.setLatLng([lat, lng]).setRadius(r); else ring = L.circle([lat, lng], { radius: r, color: "#05667f", weight: 1, opacity: .35, fillColor: "#05667f", fillOpacity: .08, interactive: false }).addTo(map);
            } else if (ring) { ring.remove(); ring = null; }
            map.setView([lat, lng], r > 120 ? 15 : 16);
        },
        setDrivers(list) {
            cars.splice(0).forEach(c => c.remove());
            list.forEach(d => cars.push(L.marker([d.lat, d.lng], { icon: dot(L, "mk-car", "●"), interactive: false }).addTo(map)));
        },
        destroy: () => map.remove()
    };
}

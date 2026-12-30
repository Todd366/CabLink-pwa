import { h, icon, money, toast, busy, spinner, ago, logo, avatar, plate, skeleton } from "../ui.js";
import { t } from "../i18n.js";
import { store } from "../store.js";
import { api, poll } from "../api.js";
import { go } from "../router.js";
import { screen, riderTabs } from "../shell.js";
import { search, roadKm, describeGps, describePin, coordsFromLabel } from "../places.js";
import { routeMap, pinPicker, liveMap } from "../map.js";
import { estimateFare } from "../fare.js";
import { enablePush } from "../push.js";
import { etaMinutes } from "../eta.js";
import { shareTrip, announcements, put, ticket, routeBlock, statusLabel, isActive, sosSheet, stars, openSheet, clean, bandOf, priceStepper, chatSheet, unreadChat } from "./common.js";

// The trip being built. Lives in memory so each screen only asks one thing.
export const draft = { task: "ride", dest: null, pickup: null, km: null, vehicle: "standard", pay: "cash", notes: "", stops: [], offer: null };
const resetDraft = () => { store.clearDraft(); return Object.assign(draft, { task: "ride", dest: null, pickup: null, km: null, vehicle: "standard", pay: "cash", notes: "", stops: [], offer: null }); };
const placeLabel = p => p ? (p.region ? p.name + ", " + p.region : p.name) : "";
const KM_CHOICES = [2, 5, 10, 20, 40, 80];

// ---------------------------------------------------------------- home
// Map first, like every ride-hailing app people already know: the map fills the screen,
// a bottom sheet holds "Where to?", saved places and recent trips.
export async function home() {
    const me = store.account;
    const mapBox = h("div", { class: "stagemap" });
    const startTask = task => { draft.task = task; go("/rider/where/dest"); };
    const pick = place => { draft.task = "ride"; draft.dest = place; draft.km = place.km || null; store.saveDraft(draft); go("/rider/trip"); };
    const saved = store.saved, recents = store.recents.slice(0, 3);
    const tiles = [
        ["home", "pin", t("home"), saved.home, () => pick(saved.home)],
        ["work", "briefcase", t("work"), saved.work, () => pick(saved.work)]
    ].filter(x => x[3]).map(([k, ic, label, place, fn]) => h("button", { class: "tile", onClick: fn }, h("span", { class: "tic" }, icon(ic, 20)), h("b", null, label), h("small", null, place.name)));
    tiles.push(h("button", { class: "tile", onClick: () => startTask("delivery") }, h("span", { class: "tic alt" }, icon("box", 20)), h("b", null, t("quickParcel")), h("small", null, t("parcelShort"))));
    const unfinished = store.loadDraft();
    const sugg = unfinished ? null : store.suggestion();
    const sheet = h("div", { class: "stagesheet" },
        h("button", { class: "grab", "aria-label": "Expand or collapse", onClick: () => sheet.classList.toggle("min") }),
        h("div", { id: "active" }),
        h("button", { class: "whereto", onClick: () => startTask("ride") },
            h("span", { class: "wpin" }, icon("search", 22)),
            h("span", { class: "grow" }, h("b", null, t("whereTo")), h("small", null, t("whereToSub")))),
        h("div", { class: "tiles" }, tiles),
        recents.length ? h("div", { class: "list recents" }, recents.map(r =>
            h("button", { class: "item", onClick: () => pick(r) },
                h("span", { class: "lead" }, icon("clock")), h("span", { class: "grow" }, h("b", null, clean(r.name)), h("small", null, r.region))))) : null,
        unfinished ? h("button", { class: "sugg", onClick: () => { Object.assign(draft, unfinished); go("/rider/trip"); } },
            h("span", { class: "sicon" }, icon("pin", 20)),
            h("span", { class: "grow" }, h("b", null, t("contT", { name: clean(unfinished.dest.name) })), h("small", null, t("contS"))),
            h("span", { class: "sgo" }, t("contGo"))) : null,
        sugg ? h("button", { class: "sugg", onClick: () => pick(sugg) },
            h("span", { class: "sicon" }, icon("clock", 20)),
            h("span", { class: "grow" }, h("b", null, t("sugT", { name: sugg.name })), h("small", null, t("sugS"))),
            h("span", { class: "sgo" }, t("sugGo"))) : null,
        h("div", { class: "strips" },
            h("a", { class: "strip", href: "#/rewards", id: "thb" }, h("span", { class: "coin" }, "T"), h("span", { id: "thbtxt" }, t("thbNone"))),
            h("a", { class: "strip fam", href: "#/ecosystem" }, icon("pin", 16), t("family"))),
        h("div", { class: "livebar" }, h("span", { class: "live" }), h("span", { id: "online" }, t("loadingMap")), h("span", { class: "pilotmini" }, t("pilotTag"))));
    const body = h("div", { class: "stage" },
        mapBox,
        h("div", { class: "stagetop" },
            h("a", { class: "round", href: "#/account", "aria-label": t("account") }, avatar(me.name || "?")),
            h("span", { class: "greetpill" }, t("hello", { name: (me.name || "").split(" ")[0] })),
            h("a", { class: "round", href: "#/help", "aria-label": t("help") }, icon("help"))),
        sheet);
    const el = screen({ body, tabs: riderTabs(), cls: "stagepage" });

    // The map is a screen resource: watches, timers and handlers end with this screen.
    let mapCtl = null, mapDisposed = false, geoWatch = null, mapRefresh = null, viewOff = null, lastAt = null, lastDriversAt = null, driverSeq = 0, landmarkSeq = 0, lmCard = null;
    const closeLandmark = () => { if (lmCard) { lmCard.remove(); lmCard = null; } };
    const locateButton = h("button", { class: "round maplocate", "aria-label": t("useMyLocation"), title: t("useMyLocation") }, icon("nav", 21));
    locateButton.onclick = () => {
        if (!mapCtl || !navigator.geolocation) return toast(t("locationDenied"), "error");
        navigator.geolocation.getCurrentPosition(p => mapCtl && mapCtl.locate(p.coords.latitude, p.coords.longitude), () => toast(t("locationDenied"), "error"), { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 });
    };
    const here = (lat, lng, acc, follow = false) => {
        if (mapDisposed || !mapCtl) return;
        mapCtl.setUser(lat, lng, acc, follow);
    };
    const pickLandmark = p => {
        closeLandmark();
        const place = { name: p.name, region: t("lm_" + p.type), lat: p.lat, lng: p.lng };
        lmCard = h("div", { class: "lmcard" }, h("button", { class: "lmx", "aria-label": t("back"), onClick: closeLandmark }, "\u00d7"),
            h("b", null, p.name), h("small", null, t("lm_" + p.type)),
            h("div", { class: "lmact" },
                h("button", { class: "btn", onClick: () => { closeLandmark(); pick(place); } }, t("lmGo")),
                h("button", { class: "btn ghost", onClick: () => { closeLandmark(); draft.pickup = place; store.saveDraft(draft); startTask("ride"); } }, t("lmPickup"))));
        body.append(lmCard);
    };
    const refreshMapArea = v => {
        if (mapDisposed || !mapCtl) return;
        if (v.zoom >= 14 && (!lastAt || Math.abs(lastAt.lat - v.lat) > 0.006 || Math.abs(lastAt.lng - v.lng) > 0.006)) {
            lastAt = { lat: v.lat, lng: v.lng };
            const seq = ++landmarkSeq;
            api("/geo/landmarks?lat=" + v.lat + "&lng=" + v.lng).then(r => { if (!mapDisposed && mapCtl && seq === landmarkSeq) mapCtl.setLandmarks(r.places || [], pickLandmark); }).catch(() => {});
        }
        if (!lastDriversAt || Math.abs(lastDriversAt.lat - v.lat) > 0.008 || Math.abs(lastDriversAt.lng - v.lng) > 0.008) {
            lastDriversAt = { lat: v.lat, lng: v.lng };
            const seq = ++driverSeq;
            api("/drivers/nearby?lat=" + v.lat + "&lng=" + v.lng).then(({ drivers }) => { if (!mapDisposed && mapCtl && seq === driverSeq) mapCtl.setDrivers(drivers || []); }).catch(() => {});
        }
    };
    if (store.maps) {
        body.append(locateButton);
        liveMap(mapBox).then(ctl => {
            if (mapDisposed) { ctl.destroy(); return; }
            mapCtl = ctl;
            viewOff = ctl.onView(refreshMapArea);
            if (navigator.geolocation && navigator.geolocation.watchPosition) {
                geoWatch = navigator.geolocation.watchPosition(p => here(p.coords.latitude, p.coords.longitude, p.coords.accuracy), () => {}, { enableHighAccuracy: false, timeout: 12000, maximumAge: 60000 });
            } else if (navigator.geolocation) {
                navigator.geolocation.getCurrentPosition(p => here(p.coords.latitude, p.coords.longitude, p.coords.accuracy, true), () => {}, { timeout: 8000, maximumAge: 60000 });
            }
            mapRefresh = setInterval(() => {
                if (mapDisposed || !mapCtl || !lastDriversAt) return;
                const seq = ++driverSeq;
                api("/drivers/nearby?lat=" + lastDriversAt.lat + "&lng=" + lastDriversAt.lng).then(({ drivers }) => { if (!mapDisposed && mapCtl && seq === driverSeq) mapCtl.setDrivers(drivers || []); }).catch(() => {});
            }, 30000);
        });
    } else mapBox.classList.add("stagemap-off");

    announcements().then(box => sheet.querySelector("#active").before(box));
    api("/rewards/mine").then(d => { const n = Number(d.confirmed || 0) + Number(d.pending || 0) + Number(d.testMode || 0); if (n > 0) el.querySelector("#thbtxt").textContent = t("thbLine", { n: n.toFixed(2).replace(/\.?0+$/, "") }) + (d.testMode ? " · " + t("thbTest") : ""); }).catch(() => {});
    api("/drivers/nearby-count").then(({ total }) => { el.querySelector("#online").textContent = total === 0 ? t("noDriversNear") : total === 1 ? t("oneDriverNear") : t("driversNear", { n: total }); }).catch(() => {});
    // Resume an unfinished ride.
    const rid = store.activeRide;
    if (rid) {
        try {
            const { ride } = await api("/rides/" + encodeURIComponent(rid));
            if (isActive(ride.status)) {
                el.querySelector("#active").append(h("button", { class: "status", style: "margin-bottom:12px;width:100%;border:0;cursor:pointer", onClick: () => go("/rider/ride/" + rid) },
                    h("span", { class: "pulse" }), (ride.taskType === "delivery" ? t("quickParcel") + " \u00b7 " : "") + statusLabel(ride.status)));
            } else store.setActiveRide(null);
        } catch (e) { if (e.status === 404 || e.status === 403) store.setActiveRide(null); }
    }
    return { el, dispose: () => { mapDisposed = true; driverSeq++; landmarkSeq++; if (geoWatch != null && navigator.geolocation) navigator.geolocation.clearWatch(geoWatch); if (mapRefresh) clearInterval(mapRefresh); if (viewOff) viewOff(); closeLandmark(); if (mapCtl) mapCtl.destroy(); } };
}

// --------------------------------------------------------------- where
export function where({ kind }) {
    const isDest = kind === "dest";
    const input = h("input", { type: "search", autofocus: true, placeholder: t("whereToHint"), "aria-label": t("whereToHint"), autocomplete: "off", style: "width:100%;min-height:56px;border-radius:14px;border:2px solid var(--line);padding:0 16px;background:var(--surface)" });
    const results = h("div", { class: "list", style: "margin-top:14px" });
    const body = h("div", null, input, results);

    const choose = (place, km) => {
        const p = Object.assign({}, place);
        if (km) { p.km = km; draft.km = km; } else { draft.km = null; }
        if (isDest) { draft.dest = p; store.addRecent(p); } else draft.pickup = p;
        store.saveDraft(draft);
        go("/rider/trip", true);
    };
    const askDistance = name => {
        results.replaceChildren();
        body.replaceChildren(h("h1", null, t("howFar")), h("p", { class: "muted" }, name),
            h("div", { class: "chips" }, KM_CHOICES.map(k => h("button", { class: "chip", onClick: () => choose({ name }, k) }, k + " " + t("km")))));
    };
    const useGps = () => {
        results.replaceChildren(spinner(t("locating")));
        if (!navigator.geolocation) return draw(), toast(t("locationDenied"), "error");
        navigator.geolocation.getCurrentPosition(
            pos => { const { latitude: lat, longitude: lng } = pos.coords; choose({ name: describeGps(lat, lng), lat, lng }); },
            () => { toast(t("locationDenied"), "error"); draw(); }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
    };
    const near = () => { const p = draft.pickup && draft.pickup.lat != null ? draft.pickup : null; return p ? "&lat=" + p.lat + "&lng=" + p.lng : ""; };
    let remote = [], remoteFor = "", seq = 0, timer = null;
    const row = (p, ic) => h("button", { class: "item", onClick: () => choose(p) },
        h("span", { class: "lead" }, icon(ic || "pin")), h("span", { class: "grow" }, h("b", null, p.name), h("small", null, p.region)));
    const draw = () => {
        const q = input.value.trim();
        results.replaceChildren();
        if (!q) results.append(h("button", { class: "item", onClick: () => go("/rider/pin/" + kind) }, h("span", { class: "lead" }, icon("pin")), h("span", { class: "grow" }, h("b", null, t("dropPin")), h("small", null, t("dropPinSub")))));
        if (!isDest && !q) results.append(h("button", { class: "item", onClick: useGps }, h("span", { class: "lead" }, icon("nav")), h("span", { class: "grow" }, h("b", null, t("useMyLocation")))));
        const shown = new Set();
        const add = p => { const k = p.name.toLowerCase(); if (shown.has(k)) return; shown.add(k); results.append(row(p)); };
        search(q).forEach(add);
        if (remoteFor === q) remote.forEach(add);
        if (q.length >= 2 && remoteFor !== q) results.append(h("p", { class: "muted small", style: "margin:10px 4px" }, t("searching")));
        if (q.length >= 2) results.append(h("button", { class: "item", onClick: () => askDistance(q) },
            h("span", { class: "lead" }, icon("pin")), h("span", { class: "grow" }, h("b", null, t("cantFind")), h("small", null, q))));
    };
    // Live address search on the server (shops, streets, landmarks); our own list answers instantly meanwhile.
    const lookup = () => {
        const q = input.value.trim();
        clearTimeout(timer);
        if (q.length < 2) { remote = []; remoteFor = ""; return; }
        const mine = ++seq;
        timer = setTimeout(async () => {
            try { const r = await api("/geo/search?q=" + encodeURIComponent(q) + near()); if (mine === seq) { remote = r.results || []; remoteFor = q; draw(); } }
            catch (e) { if (mine === seq) { remote = []; remoteFor = q; draw(); } }
        }, 280);
    };
    input.addEventListener("input", () => { draw(); lookup(); });
    draw();
    const el = screen({ title: isDest ? t("dropoff") : t("setPickup"), back: () => (isDest ? go("/rider/home") : go("/rider/trip")), body });
    return { el };
}

// ----------------------------------------------------------------- pin
// Uber-style: the pin stays in the middle, you move the map under it. The name under the pin comes from the server.
export function pin({ kind }) {
    const isDest = kind === "dest";
    const mapBox = h("div", { class: "stagemap" }, spinner());
    const name = h("b", null, t("locating")), region = h("small", null, ""), snapNote = h("small", { class: "snapnote" }, "");
    const use = h("button", { class: "btn go", disabled: true }, t("useSpot"));
    const locate = h("button", { class: "round locate", "aria-label": t("useMyLocation") }, icon("nav", 22));
    let ctl = null, disposed = false, spot = null, found = null, seq = 0, timer = null;
    const moved = p => {
        spot = p; found = null; use.disabled = true; name.textContent = t("locating"); region.textContent = ""; snapNote.textContent = "";
        clearTimeout(timer);
        const mine = ++seq;
        timer = setTimeout(async () => {
            let r = null, sn = null;
            await Promise.all([
                api("/geo/reverse?lat=" + p.lat + "&lng=" + p.lng).then(x => { r = x; }).catch(() => {}),
                api("/geo/snap?lat=" + p.lat + "&lng=" + p.lng).then(x => { sn = x; }).catch(() => {})
            ]);
            if (mine !== seq) return;
            // Use the road point only when it is close: a pin deep inside a plot should not jump far away.
            const onRoad = sn && sn.snapped && sn.metres <= SNAP_MAX_M ? sn : null;
            found = r && r.name ? { name: r.name, region: r.region || "" } : { name: describePin(p.lat, p.lng).replace(/\s*\(.*\)$/, ""), region: "" };
            found.at = onRoad ? { lat: onRoad.lat, lng: onRoad.lng } : { lat: p.lat, lng: p.lng };
            snapNote.textContent = !sn || !sn.snapped ? "" : !onRoad ? t("snapFar", { m: sn.metres }) : sn.metres < 6 ? t("snapExact") : t("snapMoved", { m: sn.metres, road: sn.road || t("snapRoad") });
            name.textContent = found.name; region.textContent = found.region; use.disabled = false;
        }, 350);
    };
    use.onclick = () => {
        if (!spot || !found) return;
        const place = { name: found.name, region: found.region, lat: found.at.lat, lng: found.at.lng };
        draft.km = null;
        if (isDest) { draft.dest = place; store.addRecent(place); } else draft.pickup = place;
        store.saveDraft(draft);
        go("/rider/trip", true);
    };
    locate.onclick = () => {
        if (!navigator.geolocation) return toast(t("locationDenied"), "error");
        navigator.geolocation.getCurrentPosition(pos => ctl && ctl.locate(pos.coords.latitude, pos.coords.longitude), () => toast(t("locationDenied"), "error"), { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 });
    };
    const body = h("div", { class: "stage" }, mapBox,
        h("div", { class: "stagetop" }, h("button", { class: "round", "aria-label": t("back"), onClick: () => go("/rider/where/" + kind) }, icon("back")), h("span", { class: "greetpill" }, isDest ? t("dropoff") : t("pickup")), locate),
        h("div", { class: "stagesheet" }, h("div", { class: "grab" }), h("p", { class: "muted small", style: "margin:0 0 8px" }, t("pinHint")),
            h("div", { class: "item", style: "cursor:default;margin-bottom:12px" }, h("span", { class: "lead" }, icon("pin")), h("span", { class: "grow" }, name, region, snapNote)), use));
    const el = screen({ body, cls: "stagepage" });
    const start = (isDest ? draft.dest : draft.pickup);
    const open = start && start.lat != null ? start : null;
    pinPicker(mapBox, open, moved).then(c => {
        if (disposed || !el.isConnected) { if (c) c.destroy(); return; }
        ctl = c;
        if (!c) { mapBox.classList.add("stagemap-off"); name.textContent = t("mapOff"); return; }
        if (!open && navigator.geolocation) navigator.geolocation.getCurrentPosition(pos => c.locate(pos.coords.latitude, pos.coords.longitude), () => {}, { enableHighAccuracy: true, timeout: 8000, maximumAge: 120000 });
    });
    return { el, dispose: () => { disposed = true; seq++; clearTimeout(timer); ctl && ctl.destroy(); } };
}

// ---------------------------------------------------------------- trip
// The label sent to the server carries "(lat,lng)" so drivers' maps and ETAs can place it.
const tag = p => p.lat != null ? clean(placeLabel(p)) + " (" + Number(p.lat).toFixed(5) + "," + Number(p.lng).toFixed(5) + ")" : placeLabel(p);
const pt = p => p && p.lat != null && p.lng != null ? { lat: Number(p.lat), lng: Number(p.lng) } : null;
const STOP_FEE = 5;
const SNAP_MAX_M = 60;     // a road point further than this from the pin is shown as a note, not used

export function trip() {
    if (!draft.dest) { go("/rider/home", true); return null; }
    const mapBox = h("div", { class: "tripmap" });
    const sheet = h("div", { class: "tripsheet" });
    const body = h("div", { class: "tripwrap" }, mapBox, sheet);
    const actions = h("div", { style: "display:grid;gap:10px" });
    const el = screen({ title: draft.task === "delivery" ? t("sendParcel") : t("requestRide"), back: () => go("/rider/home"), body, actions, cls: "tripage" });

    let route = null, routing = false, routeFailed = false, mapCtl = null, mapStarted = false, gone = false;
    const A = () => pt(draft.pickup), B = () => pt(draft.dest);
    const kmNow = () => draft.km ?? (route ? route.distanceKm : (A() && B() ? roadKm(A(), B()) : null));
    const fareFor = v => {
        const km = kmNow();
        if (route && route.fares && route.fares[v] != null) return route.fares[v] + (draft.task === "ride" ? Math.min(draft.stops.length, 3) * STOP_FEE : 0);
        return estimateFare({ vehicle: v, km, task: draft.task, stops: draft.stops.length });
    };

    const showMap = () => {
        if (!store.maps || !A() || !B()) { mapBox.hidden = true; return; }
        mapBox.hidden = false;
        if (mapStarted) { if (mapCtl) mapCtl.update({ from: A(), to: B(), route: route && route.geometry, routeSource: route && route.source }); return; }
        mapStarted = true;
        routeMap(mapBox, { from: A(), to: B(), route: route && route.geometry, routeSource: route && route.source }).then(c => { if (gone) { c.destroy(); return; } mapCtl = c; });
    };
    const loadRoute = async () => {
        if (route || routing || draft.km != null || !A() || !B()) return;
        routing = true;
        try {
            const q = "fromLat=" + A().lat + "&fromLng=" + A().lng + "&toLat=" + B().lat + "&toLng=" + B().lng + "&task=" + (draft.task === "delivery" ? "delivery" : "ride");
            route = await api("/geo/route?" + q);
        } catch (e) { routeFailed = true; }
        routing = false;
        if (!gone) { showMap(); paint(); }
    };

    const paint = () => {
        const km = kmNow();
        sheet.replaceChildren();
        put(sheet, h("div", { class: "grab" }), routeBlock(draft.pickup ? clean(draft.pickup.name) : t("setPickup"), placeLabel(draft.dest), () => go("/rider/where/pickup"), () => go("/rider/where/dest")));
        if (km == null) {
            if (routing) put(sheet, spinner(t("findingRoute")));
            else put(sheet, h("h3", null, t("howFar")), h("div", { class: "chips" }, KM_CHOICES.map(k => h("button", { class: "chip", onClick: () => { draft.km = k; paint(); } }, k + " " + t("km")))));
            actions.replaceChildren();
            return;
        }
        put(sheet, h("p", { class: "muted small", style: "margin:10px 2px 0" },
            km + " " + t("km") + (route && route.durationMin ? " · " + route.durationMin + " " + t("minutes") : "") + " · " + (route && route.source === "osrm" ? t("roadDistance") : t("approxDistance"))));
        const fare = fareFor(draft.task === "delivery" ? "delivery" : draft.vehicle);
        if (draft.task === "ride") {
            put(sheet, h("h3", null, t("rideType")), h("div", { class: "opts cars" },
                [["standard", "standardSub"], ["premium", "premiumSub"], ["xl", "xlSub"]].map(([v, sub]) =>
                    h("button", { class: "opt", "aria-pressed": draft.vehicle === v ? "true" : "false", onClick: () => { draft.vehicle = v; draft.offer = null; paint(); } },
                        icon("car"), h("span", { class: "grow" }, h("b", null, t(v)), h("small", null, t(sub))), h("b", null, money(fareFor(v)))))));
        } else put(sheet, h("div", { style: "margin:14px 0" }, ticket(fare, [h("b", null, t("estimate")), "≈ " + km + " " + t("km")])));
        // Negotiation: the rider names a price inside the fair band; drivers accept or counter.
        const canOffer = draft.task === "ride" && route && route.offerBand;
        const bd = canOffer ? bandOf(fare, route.offerBand) : null;
        const usual = canOffer ? store.habitRatio() : null;
        const offer = canOffer ? Math.min(bd.max, Math.max(bd.min, draft.offer == null ? (usual ? Math.round(fare * usual) : fare) : draft.offer)) : fare;
        if (canOffer) {
            const hint = h("p", { class: "muted small", style: "margin:8px 2px 0" }, t("fairPrice") + " " + money(fare) + " · " + t("offerRange", { min: money(bd.min), max: money(bd.max) }) + (route.driverSharePct ? " \u00b7 " + t("driverKeeps", { n: route.driverSharePct }) : ""));
            put(sheet, h("h3", null, t("yourOffer")), priceStepper({ value: offer, min: bd.min, max: bd.max, fair: fare, onChange: v => { draft.offer = v; const b = el.querySelector("#reqbtn"); if (b) b.textContent = t("requestRide") + " · " + money(v); } }), hint);
        }
        if (draft.task === "ride") {
            const rows = draft.stops.map((st, i) => h("div", { style: "display:flex;gap:8px;margin-top:8px" },
                h("input", { value: st, maxlength: "60", placeholder: "Stop " + (i + 1) + " (place or landmark)", "aria-label": "Stop " + (i + 1), style: "flex:1;min-height:50px;border-radius:14px;border:2px solid var(--line);padding:0 14px;background:var(--surface)", onInput: e => { draft.stops[i] = e.target.value; } }),
                h("button", { class: "icon-btn", "aria-label": "Remove stop", onClick: () => { draft.stops.splice(i, 1); draft.offer = null; paint(); } }, icon("x", 18))));
            put(sheet, h("div", { style: "margin-top:6px" }, rows, draft.stops.length < 2 ? h("button", { class: "link", onClick: () => { draft.stops.push(""); draft.offer = null; paint(); } }, "+ Add a stop (P5 each)") : null));
        }
        put(sheet, h("div", { class: "chips", style: "margin-top:12px" }, [["home", "home"], ["work", "work"]].map(([k, l]) => {
            const b = h("button", { class: "chip", style: "min-height:40px;font-size:14px" }, t("saveAs", { label: t(l) }));
            b.onclick = () => { store.setSaved(k, draft.dest); b.textContent = "✓ " + t("savedAs", { label: t(l) }); b.disabled = true; };
            return b;
        })));
        put(sheet, h("h3", null, t("payWith")), h("div", { class: "opts" },
            [["cash", "cash", "cashSub"], ["mobile_money", "mobileMoney", "mobileMoneySub"]].map(([v, l, s2]) =>
                h("button", { class: "opt", "aria-pressed": draft.pay === v ? "true" : "false", onClick: () => { draft.pay = v; paint(); } },
                    icon("wallet"), h("span", { class: "grow" }, h("b", null, t(l)), h("small", null, t(s2)))))));
        const notes = h("textarea", { id: "notes", rows: "2", maxlength: "300", placeholder: t("notesHint"), value: draft.notes, style: "width:100%;border-radius:14px;border:2px solid var(--line);padding:12px 16px;background:var(--surface)" });
        notes.addEventListener("input", () => { draft.notes = notes.value; });
        put(sheet, h("h3", null, t("notes")), notes, h("p", { class: "muted small", style: "margin:10px 2px 0" }, t("fareFinal")));

        const go2 = h("button", { class: "btn go", id: "reqbtn" }, (draft.task === "delivery" ? t("requestParcel") : t("requestRide")) + " · " + money(offer));
        go2.onclick = () => busy(go2, async () => {
            if (!draft.pickup) return go("/rider/where/pickup");
            try {
                const { ride } = await api("/rides", { method: "POST", body: {
                    pickup: tag(draft.pickup), dropoff: tag(draft.dest), pickupPoint: A(), dropoffPoint: B(), vehicle: draft.vehicle, distanceKm: km, stops: draft.stops.filter(x => x && x.trim()),
                    notes: draft.notes, paymentMethod: draft.pay, offer: canOffer ? (draft.offer == null ? offer : draft.offer) : undefined, taskType: draft.task === "delivery" ? "delivery" : undefined } });
                if (canOffer) store.noteOffer(draft.offer == null ? offer : draft.offer, fare);
                store.setActiveRide(ride.id); resetDraft(); enablePush(); go("/rider/ride/" + ride.id, true);
            } catch (e) {
                if (e.status === 409 && e.data && e.data.rideId) { store.setActiveRide(e.data.rideId); toast(e.message, "info"); return go("/rider/ride/" + e.data.rideId, true); }
                if (e.status === 400 && e.data && e.data.band) draft.offer = null;
                toast(e.message, "error"); paint();
            }
        });
        actions.replaceChildren(go2);
    };

    mapBox.hidden = true;
    paint();
    const ready = () => { showMap(); loadRoute(); paint(); };
    if (!draft.pickup && navigator.geolocation) {
        sheet.prepend(spinner(t("locating")));
        navigator.geolocation.getCurrentPosition(
            pos => { const { latitude: lat, longitude: lng } = pos.coords; draft.pickup = { name: t("myLocation"), lat, lng }; ready(); },
            () => { toast(t("locationDenied"), "error"); go("/rider/where/pickup", true); },
            { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
    } else if (!draft.pickup) { go("/rider/where/pickup", true); }
    else ready();
    return { el, dispose: () => { gone = true; if (mapCtl) mapCtl.destroy(); } };
}

// ---------------------------------------------------------------- ride
export function ride({ id }) {
    const holder = h("div", null);
    const actions = h("div", { style: "display:grid;gap:10px" });
    const el = screen({ title: t("ride"), back: () => go("/rider/home"), body: holder, actions });
    let lastKey = "", startedAt = Date.now(), banner = null, mapCtl = null, locTimer = null, etaTimer = null, mapGeneration = 0, gone = false;
    const startEta = (r, line) => {
        const to = coordsFromLabel(r.pickup);
        if (!to) return;
        const tick = async () => { try { const { location } = await api("/rides/" + encodeURIComponent(id) + "/driver-location"); if (gone) return; const m = etaMinutes(location, to); line.textContent = m ? t("etaAbout", { n: m }) : ""; } catch (e) { /* keep last value */ } };
        tick(); etaTimer = setInterval(tick, 10000);
    };
    const stopMap = () => { mapGeneration++; if (etaTimer) clearInterval(etaTimer); etaTimer = null; if (locTimer) clearInterval(locTimer); locTimer = null; if (mapCtl) { mapCtl.destroy(); mapCtl = null; } };
    const startMap = (r, box) => {
        const from = coordsFromLabel(r.pickup), to = coordsFromLabel(r.dropoff);
        const generation = ++mapGeneration;
        routeMap(box, { from, to }).then(c => {
            if (gone || generation !== mapGeneration) { c.destroy(); return; }
            mapCtl = c;
            let line = null;
            if (from && to) api("/geo/route?fromLat=" + from.lat + "&fromLng=" + from.lng + "&toLat=" + to.lat + "&toLng=" + to.lng).then(rt => { if (!gone && generation === mapGeneration) { line = rt.geometry; c.update({ from, to, route: line }); } }).catch(() => {});
            const tick = async () => { try { const { location } = await api("/rides/" + encodeURIComponent(id) + "/driver-location"); if (!gone && generation === mapGeneration) c.update({ from, to, driver: location, route: line }); } catch (e) { /* keep last position */ } };
            tick(); locTimer = setInterval(tick, 8000);
        });
    };

    const callOther = async () => {
        try { const c = await api("/rides/" + encodeURIComponent(id) + "/contact"); location.href = "tel:" + c.phone; }
        catch (e) { toast(e.message, "error"); }
    };
    const cancel = () => {
        const close = openSheet(h("h2", null, t("cancelRide") + "?"),
            h("button", { class: "btn danger", onClick: async () => { try { await api("/rides/" + encodeURIComponent(id), { method: "PATCH", body: { status: "CANCELLED" } }); close(); refresh(); } catch (e) { toast(e.message, "error"); close(); } } }, t("cancelRide")),
            h("button", { class: "btn ghost", onClick: () => close() }, t("back")));
    };

    const draw = r => {
        stopMap(); holder.replaceChildren(); actions.replaceChildren();
        const route = routeBlock(r.pickup, r.dropoff, null, null, r.stops);
        if (r.status === "MATCHING" || r.status === "REQUESTED") {
            put(holder, h("div", { class: "status", style: "margin-bottom:16px" }, h("span", { class: "pulse" }), t("finding")),
                h("p", { class: "muted", id: "wait" }, t("findingSub")), route);
            const fair = r.fairFare || r.fare;
            if (r.taskType !== "delivery" && fair) {
                const bd = bandOf(fair);
                let tm = null;
                const cs = r.counters || [];
                if (cs.length) put(holder, h("h3", null, t("counterOffers")), cs.map(c => {
                    const yes = h("button", { class: "btn go" }, t("acceptPrice") + " · " + money(c.price));
                    yes.onclick = () => busy(yes, async () => { try { await api("/rides/" + encodeURIComponent(id) + "/counter/" + encodeURIComponent(c.driverId) + "/accept", { method: "POST", body: {} }); refresh(); } catch (e) { toast(e.message, "error"); refresh().catch(() => {}); } });
                    const no = h("button", { class: "link", style: "padding:6px" }, t("declinePrice"));
                    no.onclick = () => busy(no, async () => { try { await api("/rides/" + encodeURIComponent(id) + "/counter/" + encodeURIComponent(c.driverId) + "/decline", { method: "POST", body: {} }); refresh(); } catch (e) { toast(e.message, "error"); } });
                    return h("div", { class: "counter" }, avatar(c.driverName), h("span", { class: "grow" }, h("b", null, c.driverName || t("driver")), h("small", null, c.vehicle ? [c.vehicle.makeModel, c.vehicle.plate].filter(Boolean).join(" · ") : "")), h("div", { style: "display:grid;gap:2px;justify-items:end" }, yes, no));
                }));
                put(holder, h("h3", null, t("yourOffer")), priceStepper({ value: r.fare, min: bd.min, max: bd.max, fair, onChange: v => {
                    clearTimeout(tm);
                    tm = setTimeout(async () => { try { await api("/rides/" + encodeURIComponent(id) + "/offer", { method: "PATCH", body: { price: v } }); toast(t("offerUpdated"), "ok"); } catch (e) { toast(e.message, "error"); } }, 700);
                } }), h("p", { class: "muted small", style: "margin:8px 2px 0" }, t("fairPrice") + " " + money(fair) + " · " + (r.paymentMethod === "cash" ? t("cash") : t("mobileMoney")) + ". " + t("waitingCounters")));
            } else put(holder, h("div", { style: "margin-top:18px" }, ticket(r.fare, [h("b", null, money(r.fare)), r.paymentMethod === "cash" ? t("cash") : t("mobileMoney")])));
            put(actions, h("button", { class: "btn danger", onClick: cancel }, t("cancelRide")));
        } else if (["DRIVER_ASSIGNED", "DRIVER_ARRIVED", "PICKED_UP", "STARTED"].includes(r.status)) {
            const head = r.status === "DRIVER_ASSIGNED" ? t("driverComing") : r.status === "DRIVER_ARRIVED" ? t("driverArrived") : t("onTrip");
            const lvl = { DRIVER_ASSIGNED: 1, DRIVER_ARRIVED: 2, PICKED_UP: 3, STARTED: 3 }[r.status];
            const liveBox = h("div", { class: "map", hidden: !store.maps });
            const mapBtn = h("button", { class: "link", style: "margin-bottom:8px" }, store.maps ? t("hideMap") : t("showMap"));
            mapBtn.onclick = () => { if (liveBox.hidden) { liveBox.hidden = false; store.setMaps(true); mapBtn.textContent = t("hideMap"); if (!mapCtl) startMap(r, liveBox); } else { liveBox.hidden = true; mapBtn.textContent = t("showMap"); } };
            if (store.maps) startMap(r, liveBox);
            const etaLine = h("p", { class: "muted", style: "margin:-2px 0 10px", id: "eta" });
            if (r.status === "DRIVER_ASSIGNED") startEta(r, etaLine);
            const pinCard = r.pin && ["DRIVER_ASSIGNED", "DRIVER_ARRIVED"].includes(r.status) ? h("div", { class: "pincard" }, h("small", null, t("tripCode")), h("b", null, r.pin), h("small", null, t("tripCodeHelp"))) : null;
            const drv = h("div", { class: "drvcard" }, avatar(r.driverName),
                h("span", { class: "grow" }, h("b", null, r.driverName || t("driver")), h("small", null, r.assignedVehicle ? r.assignedVehicle.makeModel : "")),
                r.assignedVehicle ? plate(r.assignedVehicle.plate) : null);
            put(holder, liveBox, h("h1", { class: "rhead" }, head), etaLine, drv, pinCard,
                h("div", { class: "steps" }, [t("status_DRIVER_ASSIGNED"), t("status_DRIVER_ARRIVED"), t("status_STARTED")].map((s, i) => h("div", { class: i + 1 <= lvl ? "on" : "" }, s))),
                mapBtn, route, h("div", { style: "margin-top:18px" }, ticket(r.fare, [h("b", null, money(r.fare)), r.paymentMethod === "cash" ? t("cash") : t("mobileMoney")])));
            put(actions, h("div", { class: "qrow" },
                h("button", { class: "qa", onClick: callOther }, icon("phone", 22), t("callShort")),
                h("button", { class: "qa" + (unreadChat(r, "passenger") ? " unread" : ""), onClick: () => chatSheet(id, "passenger") }, icon("chat", 22), t("message")),
                h("button", { class: "qa", onClick: () => shareTrip(r) }, icon("share", 22), t("shareShort")),
                h("button", { class: "qa alert", onClick: () => sosSheet(r) }, icon("shield", 22), t("safety"))));
            if (r.status === "DRIVER_ASSIGNED" || r.status === "DRIVER_ARRIVED") put(actions, h("button", { class: "link", onClick: cancel }, t("cancelRide")));
        } else if (r.status === "COMPLETED") {
            store.setActiveRide(null);
            let rating = 0, comment = "";
            const note = h("textarea", { rows: "2", maxlength: "200", placeholder: "Add a comment (optional)", style: "width:100%;border-radius:14px;border:2px solid var(--line);padding:12px 16px;background:var(--surface)" });
            note.addEventListener("input", () => { comment = note.value; });
            const payBox = h("div", { style: "margin-top:14px" });
            if (r.paymentMethod === "mobile_money") {
                api("/rides/" + encodeURIComponent(id) + "/payment").then(p => {
                    put(payBox, p.number
                        ? h("div", { class: "list" }, h("a", { class: "item", href: "tel:" + p.number }, h("span", { class: "lead" }, icon("wallet")),
                            h("span", { class: "grow" }, h("b", null, "+267 " + p.number.slice(0, 2) + " " + p.number.slice(2, 5) + " " + p.number.slice(5)), h("small", null, t("payThisNumber", { fare: money(r.fare) })))))
                        : h("p", { class: "muted" }, t("noPayoutNumber")));
                }).catch(() => put(payBox, h("p", { class: "muted" }, t("noPayoutNumber"))));
            }
            put(holder, h("h1", null, t("tripDone")), h("p", { class: "muted" }, t("payDriver")),
                ticket(r.fare, [h("b", null, r.paymentMethod === "cash" ? t("cash") : t("mobileMoney")), r.paymentMethod === "cash" ? "" : "via mobile money"]),
                h("p", { class: "muted small", style: "margin-top:8px" }, t("paymentNotVerified")), payBox,
                
                r.rating ? h("p", { class: "muted", style: "margin-top:16px" }, t("thanks")) : [h("h3", null, t("rateDriver")), stars(n => { rating = n; }), note]);
            const claim = h("button", { class: "btn quiet" }, t("claimThb"));
            claim.onclick = () => busy(claim, async () => {
                try { await api("/rewards/claim-ride", { method: "POST", body: { rideId: id } }); toast(t("claimed"), "ok"); claim.disabled = true; }
                catch (e) { toast(/wallet/i.test(e.message) ? t("needWallet") : e.message, "error"); }
            });
            put(actions, claim);
            const share = h("button", { class: "btn ghost" }, icon("share"), t("receipt"));
            share.onclick = () => {
                const text = "CabLink trip summary — payment not verified by CabLink\n" + clean(r.pickup) + " → " + clean(r.dropoff) + "\nFare: " + money(r.fare) + " (" + (r.paymentMethod === "cash" ? "cash" : "mobile money") + ")" +
                    (r.driverName ? "\nDriver: " + r.driverName : "") + (r.assignedVehicle ? " · " + r.assignedVehicle.makeModel + (r.assignedVehicle.plate ? " " + r.assignedVehicle.plate : "") : "") +
                    "\n" + new Date(r.completedAt || r.updatedAt || Date.now()).toLocaleString("en-GB") + "\nTrip ID: " + r.id;
                window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank", "noopener");
            };
            put(actions, share);
            if (r.driverId) {
                const nb = h("button", { class: "btn quiet" }, "Never match me with this driver");
                nb.onclick = () => busy(nb, async () => {
                    try { await api("/auth/block", { method: "POST", body: { accountId: r.driverId, blocked: true } }); toast("Done. You will not be matched with this driver again.", "ok"); nb.disabled = true; }
                    catch (e) { toast(e.message, "error"); }
                });
                put(actions, nb);
            }
            if (!r.rating) {
                const send = h("button", { class: "btn" }, t("sendRating"));
                send.onclick = () => busy(send, async () => {
                    if (!rating) return toast("Tap a star first", "error");
                    try { await api("/rides/" + encodeURIComponent(id) + "/rate", { method: "PATCH", body: { rating, comment } }); toast(t("thanks"), "ok"); go("/rider/home"); }
                    catch (e) { toast(e.message, "error"); }
                });
                put(actions, send);
            }
            put(actions, h("button", { class: r.rating ? "btn" : "link", onClick: () => go("/rider/home") }, t("done")));
        } else {
            store.setActiveRide(null);
            put(holder, h("div", { class: "empty" }, h("b", null, t("status_CANCELLED")), h("p", null, clean(r.pickup) + " → " + clean(r.dropoff))));
            put(actions, h("button", { class: "btn", onClick: () => go("/rider/home") }, t("done")));
        }
    };

    const refresh = async () => {
        const { ride: r } = await api("/rides/" + encodeURIComponent(id));
        const key = r.status + "|" + (r.driverId || "") + "|" + (r.rating || "") + "|" + (r.counters || []).map(c => c.driverId + c.price).join(",") + "|" + (r.chat || []).length;
        if (key !== lastKey) { lastKey = key; draw(r); }
        const w = el.querySelector("#wait");
        if (w && Date.now() - startedAt > 180000) w.textContent = t("stillLooking");
        if (banner) { banner.remove(); banner = null; }
        return r;
    };
    put(holder, spinner());
    const stop = poll(async () => {
        try { const r = await refresh(); if (["COMPLETED", "CANCELLED"].includes(r.status)) stop(); }
        catch (e) {
            if (e.status === 404 || e.status === 403) { store.setActiveRide(null); go("/rider/home", true); return; }
            if (!banner) { banner = h("div", { class: "banner" }, t("weakConnection")); el.querySelector("#net").append(banner); }
            throw e;
        }
    }, 4000);
    return { el, dispose: () => { gone = true; stop(); stopMap(); } };
}

// --------------------------------------------------------------- trips
const tripChip = r => {
    const stale = r.status === "MATCHING" && Date.now() - new Date(r.createdAt) > 45 * 60 * 1000;
    if (r.status === "COMPLETED") return h("span", { class: "chipst done" }, t("statusDone"));
    if (r.status === "CANCELLED") return h("span", { class: "chipst mute" }, t("statusCancelled"));
    if (stale) return h("span", { class: "chipst bad" }, t("statusExpired"));
    return h("span", { class: "chipst" }, t("statusActive"));
};
export async function trips() {
    const body = h("div", null, skeleton(4));
    const el = screen({ title: t("trips"), body, tabs: riderTabs() });
    const empty = () => h("div", { class: "emptycard" }, h("div", { class: "big" }, icon("car", 44)), h("h2", null, t("noTripsTitle")), h("p", null, t("noTripsHelp")),
        h("button", { class: "btn go", onClick: () => go("/rider/home") }, t("bookFirst")));
    api("/rides/mine").then(({ rides }) => {
        const mine = rides.filter(r => r.passengerAccountId === store.account.id).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        const isLive = r => isActive(r.status) && !(r.status === "MATCHING" && Date.now() - new Date(r.createdAt) > 45 * 60 * 1000);
        const card = r => h("button", { class: "tripcard" + (isLive(r) ? " live" : ""), onClick: () => go("/rider/ride/" + r.id) },
            h("span", { class: "lead" }, icon(r.taskType === "delivery" ? "box" : "car")),
            h("span", { class: "grow" }, h("b", null, clean(r.pickup) + " \u2192 " + clean(r.dropoff)), h("small", null, tripChip(r), ago(r.createdAt))),
            h("b", { class: "tfare" }, money(r.fare)));
        if (!mine.length) { body.replaceChildren(empty()); return; }
        const done = mine.filter(r => r.status === "COMPLETED");
        const spent = done.reduce((n, r) => n + Number(r.fare || 0), 0);
        const live = mine.filter(isLive), past = mine.filter(r => !isLive(r));
        body.replaceChildren(
            done.length ? h("div", { class: "tripstats" }, h("div", null, h("b", null, String(done.length)), h("small", null, t("tripsTaken"))), h("div", null, h("b", null, money(spent)), h("small", null, t("tripsSpent")))) : null,
            live.length ? h("h3", { class: "tsec" }, t("inProgress")) : null, ...live.map(card),
            past.length ? h("h3", { class: "tsec" }, t("history")) : null, ...past.map(card));
    }).catch(e => body.replaceChildren(h("div", { class: "empty" }, h("b", null, e.message), h("button", { class: "link", onClick: () => location.reload() }, t("retry")))));
    return { el };
}

import { h, icon, money, toast, busy, spinner, ago, dayKey, skeleton } from "../ui.js";
import { t } from "../i18n.js";
import { store } from "../store.js";
import { api, poll } from "../api.js";
import { go } from "../router.js";
import { screen, driverTabs } from "../shell.js";
import { enablePush } from "../push.js";
import { routeMap } from "../map.js";
import { prime, ping, keepAwake, release } from "../alerts.js";
import { coordsFromLabel } from "../places.js";
import { announcements, put, ticket, routeBlock, isActive, sosSheet, openSheet, clean, priceStepper, chatSheet, unreadChat } from "./common.js";
import { keptTotal, bestWindow } from "../insights.js";

const coordsIn = text => { const m = /\((-?\d+\.\d+),(-?\d+\.\d+)\)/.exec(text || ""); return m ? m[1] + "," + m[2] : null; };
const navUrl = place => "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(coordsIn(place) || place + ", Botswana");
const completedBy = (rides, me) => rides.filter(r => (r.driverId === me.id || r.driverAccountId === me.id) && r.status === "COMPLETED");
const sum = rides => rides.reduce((a, r) => a + (Number(r.fare) || 0), 0);

// ---------------------------------------------------------------- apply
export async function apply() {
    const me = store.account;
    const body = h("div", null, spinner());
    const leave = () => { store.setAsPassenger(true); go("/", true); };
    const el = screen({ title: t("applyTitle"), back: leave, body });
    const draw = async () => {
        let status = "NONE";
        try { status = (await api("/drivers/application-status")).status; } catch (e) { toast(e.message, "error"); }
        body.replaceChildren(); const actions = [];
        if (status === "PENDING") {
            const check = h("button", { class: "btn quiet" }, t("refresh"));
            check.onclick = () => busy(check, async () => {
                try {
                    const a = (await api("/auth/me")).account; store.setAccount(a);
                    if (a.role === "APPROVED_DRIVER") { store.setAsPassenger(false); go("/", true); } else { toast(t("stillChecking"), "info"); draw(); }
                } catch (e) { toast(e.message, "error"); }
            });
            put(body, h("div", { class: "empty" }, h("span", { class: "status", style: "justify-content:center;margin-bottom:16px" }, h("span", { class: "pulse" }), t("pendingTitle")), t("pendingSub")),
                h("div", { style: "display:grid;gap:12px" }, check,
                    h("button", { class: "btn ghost", onClick: leave }, t("useAsPassenger")),
                    h("button", { class: "link", onClick: () => { store.clear(); go("/welcome", true); } }, t("logout"))));
        } else {
            if (status === "REJECTED") put(body, h("h1", null, t("rejectedTitle")), h("p", { class: "muted" }, t("rejectedSub")),
                h("button", { class: "btn ghost", onClick: () => { store.setAsPassenger(true); go("/", true); } }, t("useAsPassenger")), h("h3", null, t("applyAgain")));
            const lic = h("input", { id: "lic", maxlength: "40", autocomplete: "off" }), veh = h("input", { id: "veh", maxlength: "60", autocomplete: "off", placeholder: "e.g. Toyota Corolla" }), plateIn = h("input", { id: "plate", maxlength: "14", autocomplete: "off", placeholder: "e.g. B 123 ABC", style: "text-transform:uppercase" });
            const send = h("button", { class: "btn" }, t("submitApplication"));
            send.onclick = () => busy(send, async () => {
                if (!lic.value.trim() || !veh.value.trim() || !plateIn.value.trim()) return toast(t("required"), "error");
                try { await api("/drivers/apply", { method: "POST", body: { license: lic.value.trim(), vehicle: veh.value.trim() + " " + plateIn.value.trim().toUpperCase() } }); toast(t("saved"), "ok"); draw(); }
                catch (e) { toast(e.message, "error"); }
            });
            put(body, h("div", { class: "field" }, h("label", { for: "lic" }, t("license")), lic), h("div", { class: "field" }, h("label", { for: "veh" }, t("vehicleMake")), veh), h("div", { class: "field" }, h("label", { for: "plate" }, t("plateNumber")), plateIn), send,
                h("button", { class: "link", onClick: () => { store.setAsPassenger(true); go("/", true); } }, t("useAsPassenger")));
        }
    };
    draw();
    return { el };
}

// ----------------------------------------------------------------- home
export async function home() {
    const me = store.account;
    let online = false, stopPoll = null, beat = null, vehicleVerified = false, vehicleCheckComplete = false;
    const body = h("div", null);
    const el = screen({ title: t("drive"), body, tabs: driverTabs() });
    const jobSlot = h("div"), requests = h("div", { style: "margin-top:12px" });
    const statsEl = h("div", { class: "big-stat" });
    const toggle = h("button", { class: "switch" });
    const infoSlot = h("div", { style: "margin-top:14px" });
    put(body, toggle, jobSlot, infoSlot, statsEl, requests);
    announcements().then(box => body.prepend(box));
    (async () => {
        try {
            const { vehicle } = await api("/vehicles/mine");
            vehicleVerified = !!vehicle && vehicle.verificationStatus === "VERIFIED";
            vehicleCheckComplete = true;
            if (!vehicle) put(infoSlot, h("div", { class: "status", style: "background:#fff3e0;color:var(--warn);margin-bottom:10px" }, icon("alert"), t("vehicleMissing")));
            else if (!vehicleVerified) put(infoSlot, h("div", { class: "status", style: "background:#fff3e0;color:var(--warn);margin-bottom:10px" }, icon("alert"), t("vehiclePending")));
            paintToggle();
        } catch (e) {
            vehicleCheckComplete = true;
            vehicleVerified = false;
            put(infoSlot, h("div", { class: "status", style: "background:#fff3e0;color:var(--warn);margin-bottom:10px" }, icon("alert"), "Vehicle verification status is unavailable. Try again later."));
            paintToggle();
        }
        try {
            const d = await api("/driver/hotspots");
            if (d.places && d.places.length) put(infoSlot, h("div", { class: "list" }, h("div", { class: "item", style: "cursor:default" }, h("span", { class: "lead" }, icon("pin")),
                h("span", { class: "grow" }, h("b", null, t("busyAreas")), h("small", null, d.places.map(p => p.place).join(" · ") + (d.openRequests ? " — " + t("openRequestsNow", { n: d.openRequests }) : ""))))));
        } catch (e) { /* optional */ }
    })();

    const position = () => new Promise(res => navigator.geolocation ? navigator.geolocation.getCurrentPosition(p => res({ lat: p.coords.latitude, lng: p.coords.longitude }), () => res({}), { timeout: 8000, maximumAge: 60000 }) : res({}));
    const heartbeat = async () => { try { await api("/drivers/online", { method: "POST", body: await position() }); } catch (e) { /* retry next beat */ } };
    const paintToggle = () => { toggle.className = "switch" + (online ? " on" : ""); toggle.disabled = !online && (!vehicleCheckComplete || !vehicleVerified); toggle.setAttribute("aria-disabled", String(toggle.disabled)); toggle.replaceChildren(icon("power", 30), online ? t("youAreOnline") : t("goOnline")); };

    let known = null;
    const loadRequests = async () => {
        const { rides } = await api("/rides/open");
        const ids = new Set(rides.map(r => r.id));
        if (known && rides.some(r => !known.has(r.id))) ping();
        known = ids;
        requests.replaceChildren(rides.length ? h("div", null, rides.map(r => {
            const b = h("button", { class: "btn go" }, t("accept") + " · " + money(r.fare));
            const meta = (r.source === "digital_mall" ? t("digitalMall") + " · " : "") + (r.pickupKm != null ? t("kmAway", { km: r.pickupKm }) + " · " : "") + (r.distanceKm > 0 ? r.distanceKm + " " + t("km") : t("distanceUnknown")) + " · " + t("earnsYou") + " " + money(r.driverEarns) + " · " + (r.paymentMethod === "cash" ? t("cash") : t("mobileMoney")) + (r.taskType === "delivery" ? " · " + t("sendParcel") : "") + (r.notes ? " · " + r.notes : "");
            b.onclick = () => busy(b, async () => {
                try { await api("/rides/" + encodeURIComponent(r.id) + "/accept", { method: "PATCH", body: {} }); go("/driver/job/" + r.id); }
                catch (e) { toast(e.status === 409 ? "Another driver took this ride" : e.message, "error"); loadRequests().catch(() => {}); }
            });
            const fair = r.fairFare || r.fare;
            const pct = fair ? Math.round(Math.abs(r.fare - fair) / fair * 100) : 0;
            const tagline = !r.band ? null : r.fare === fair || pct === 0 ? t("fairLabel") + " " + money(fair) : (r.fare > fair ? t("aboveFair", { n: pct }) : t("belowFair", { n: pct })) + " · " + t("fairLabel") + " " + money(fair);
            let counterBtn = null;
            if (r.band) {
                counterBtn = h("button", { class: "btn quiet" }, r.myCounter ? t("yourCounter") + " · " + money(r.myCounter.price) : t("counter"));
                counterBtn.onclick = () => {
                    let price = r.myCounter ? r.myCounter.price : Math.min(r.band.max, Math.max(r.band.min, r.fare === fair ? r.fare + 5 : fair));
                    if (price === r.fare) price = Math.min(r.band.max, r.fare + 2);
                    const send = h("button", { class: "btn go" }, t("sendCounter"));
                    const close = openSheet(h("h2", null, t("counterPrompt")), h("p", { class: "muted small" }, t("fairLabel") + " " + money(fair) + " · " + money(r.band.min) + " – " + money(r.band.max)),
                        priceStepper({ value: price, min: r.band.min, max: r.band.max, fair, onChange: v => { price = v; } }), send);
                    send.onclick = () => busy(send, async () => {
                        if (price === r.fare) return toast(t("counterSame"), "error");
                        try { await api("/rides/" + encodeURIComponent(r.id) + "/counter", { method: "POST", body: { price } }); toast(t("counterSent"), "ok"); close(); loadRequests().catch(() => {}); }
                        catch (e) { toast(e.message, "error"); }
                    });
                };
            }
            const dir = r.fare === fair || pct === 0 ? "fair" : r.fare > fair ? "high" : "low";
            const chips = [r.source === "digital_mall" ? t("digitalMall") : null, r.pickupKm != null ? t("kmAway", { km: r.pickupKm }) : null, r.distanceKm > 0 ? r.distanceKm + " " + t("km") : null, r.paymentMethod === "cash" ? t("cash") : t("mobileMoney"), r.taskType === "delivery" ? t("sendParcel") : null].filter(Boolean);
            return h("div", { class: "reqcard" },
                h("div", { class: "reqtop" }, h("div", null, h("b", { class: "reqprice" }, money(r.fare)), h("small", null, t("earnsYou") + " " + money(r.driverEarns))),
                    tagline ? h("span", { class: "fairchip", "data-k": dir }, tagline) : null),
                routeBlock(r.pickup, r.dropoff, null, null, r.stops),
                h("div", { class: "chips2" }, chips.map(c => h("span", null, c)), r.notes ? h("span", null, r.notes) : null),
                h("div", { class: "reqact" }, counterBtn, b));
        })) : h("div", { class: "empty" }, h("b", null, t("noRequests")), t("waitingRequests")));
    };
    const setOnline = async on => {
        if (on && (!vehicleCheckComplete || !vehicleVerified)) return toast("A verified vehicle is required before going online.", "error");
        try {
            if (on) { await api("/drivers/online", { method: "POST", body: {} }); heartbeat(); } else { await api("/drivers/offline", { method: "POST", body: {} }); }
            online = on; paintToggle();
            if (on) { enablePush(); keepAwake(); } else { release(); known = null; }
            if (stopPoll) { stopPoll(); stopPoll = null; } if (beat) { clearInterval(beat); beat = null; }
            if (on) { stopPoll = poll(loadRequests, 5000); beat = setInterval(heartbeat, 30000); } else requests.replaceChildren();
        } catch (e) { toast(e.message, "error"); }
    };
    toggle.onclick = () => { prime(); return busy(toggle, () => setOnline(!online)); };
    const onVisible = () => { if (!document.hidden && online) heartbeat(); };
    document.addEventListener("visibilitychange", onVisible);
    paintToggle();

    try {
        const [{ rides }, { drivers }] = await Promise.all([api("/rides/mine"), api("/drivers/online").catch(() => ({ drivers: [] }))]);
        const done = completedBy(rides, me), todayKey = dayKey(new Date().toISOString());
        const today = done.filter(r => dayKey(r.createdAt) === todayKey);
        statsEl.append(h("div", null, h("b", null, money(sum(today))), h("small", { class: "muted" }, t("today"))), h("div", null, h("b", null, String(today.length)), h("small", { class: "muted" }, t("tripsDone"))));
        const active = rides.find(r => (r.driverId === me.id || r.driverAccountId === me.id) && isActive(r.status) && r.status !== "MATCHING");
        if (active) jobSlot.append(h("button", { class: "status", style: "margin-top:14px;width:100%;border:0;cursor:pointer", onClick: () => go("/driver/job/" + active.id) }, h("span", { class: "pulse" }), t("status_" + active.status)));
        else if ((drivers || []).some(d => d.id === me.id && d.status === "ONLINE")) setOnline(true);
    } catch (e) { toast(e.message, "error"); }
    return { el, dispose: () => { if (stopPoll) stopPoll(); if (beat) clearInterval(beat); document.removeEventListener("visibilitychange", onVisible); release(); } };
}

// ------------------------------------------------------------------ job
const NEXT = {
    DRIVER_ASSIGNED: ["DRIVER_ARRIVED", "arrived"], DRIVER_ARRIVED: ["PICKED_UP", "pickedUp"],
    PICKED_UP: ["STARTED", "startTrip"], STARTED: ["COMPLETED", "completeTrip"]
};
export function job({ id }) {
    const holder = h("div"), actions = h("div", { style: "display:grid;gap:10px" });
    const el = screen({ title: t("drive"), back: () => go("/driver/home"), body: holder, actions });
    let lastKey = "", banner = null, mapCtl = null, beat = null, gone = false, mapGeneration = 0;
    const stopMap = () => { mapGeneration++; if (mapCtl) { mapCtl.destroy(); mapCtl = null; } };
    const here = () => new Promise(res => navigator.geolocation ? navigator.geolocation.getCurrentPosition(p => res({ lat: p.coords.latitude, lng: p.coords.longitude }), () => res(null), { timeout: 8000, maximumAge: 20000 }) : res(null));
    const startMap = (r, box) => {
        const from = coordsFromLabel(r.pickup), to = coordsFromLabel(r.dropoff);
        const generation = ++mapGeneration;
        routeMap(box, { from, to }).then(c => {
            if (gone || !el.isConnected || generation !== mapGeneration) { c.destroy(); return; }
            mapCtl = c;
            let line = null;
            if (from && to) api("/geo/route?fromLat=" + from.lat + "&fromLng=" + from.lng + "&toLat=" + to.lat + "&toLng=" + to.lng).then(rt => { if (!gone && generation === mapGeneration && mapCtl === c) { line = rt.geometry; c.update({ from, to, route: line, routeSource: rt.source }); } }).catch(() => {});
            const tick = async () => { const me = await here(); if (!gone && generation === mapGeneration && mapCtl === c && me) { c.update({ from, to, driver: me, route: line }); api("/drivers/online", { method: "POST", body: me }).catch(() => {}); } };
            tick(); beat = setInterval(tick, 15000);
        });
    };
    const callPassenger = async () => { try { const c = await api("/rides/" + encodeURIComponent(id) + "/contact"); location.href = "tel:" + c.phone; } catch (e) { toast(e.message, "error"); } };

    const advance = async (r, btn) => {
        const [to] = NEXT[r.status];
        if (to === "PICKED_UP" && r.pinRequired) return askCode(r);
        try {
            if (to === "COMPLETED") await api("/rides/" + encodeURIComponent(id) + "/complete", { method: "PATCH", body: {} });
            else await api("/rides/" + encodeURIComponent(id), { method: "PATCH", body: { status: to } });
            await refresh();
        } catch (e) { toast(e.message, "error"); }
    };
    // The rider shows a 4-digit code; entering it proves this is the right person in the right car.
    const askCode = r => {
        const code = h("input", { class: "pininput", inputmode: "numeric", pattern: "[0-9]*", maxlength: "4", autocomplete: "one-time-code", "aria-label": t("enterCode") });
        const ok = h("button", { class: "btn go" }, t("confirmPickup"));
        const close = openSheet(h("h2", null, t("enterCode")), h("p", { class: "muted small" }, t("enterCodeHelp")), code, ok);
        ok.onclick = () => busy(ok, async () => {
            if (!/^\d{4}$/.test(code.value.trim())) return toast(t("enterCode"), "error");
            try { await api("/rides/" + encodeURIComponent(id), { method: "PATCH", body: { status: "PICKED_UP", pin: code.value.trim() } }); close(); await refresh(); }
            catch (e) { toast(e.message, "error"); code.value = ""; code.focus(); }
        });
    };
    const cancel = () => {
        const close = openSheet(h("h2", null, t("cancel") + "?"),
            h("button", { class: "btn danger", onClick: async () => { try { await api("/rides/" + encodeURIComponent(id), { method: "PATCH", body: { status: "CANCELLED" } }); close(); go("/driver/home"); } catch (e) { toast(e.message, "error"); close(); } } }, t("cancel")),
            h("button", { class: "btn ghost", onClick: () => close() }, t("back")));
    };

    const draw = r => {
        stopMap(); if (beat) { clearInterval(beat); beat = null; } holder.replaceChildren(); actions.replaceChildren();
        if (r.status === "COMPLETED") {
            put(holder, h("h1", null, t("tripDone")), ticket(r.fare, [h("b", null, r.paymentMethod === "cash" ? "Collect cash" : "Mobile money"), r.paymentMethod === "cash" ? (r.taskType === "delivery" ? "from the customer" : "from the passenger") : "ask the passenger to pay your number"]), h("p", { class: "muted small", style: "margin-top:8px" }, t("paymentNotVerified")), r.reward && r.reward.amount ? h("p", { class: "muted", style: "margin-top:12px" }, "THB reward for this trip: " + r.reward.amount + " THB. See Rewards in Account.") : null);
            put(actions, h("button", { class: "btn", onClick: () => go("/driver/home") }, t("done")));
            if (r.passengerAccountId) {
                const nb = h("button", { class: "btn quiet" }, "Never match me with this passenger");
                nb.onclick = () => busy(nb, async () => {
                    try { await api("/auth/block", { method: "POST", body: { accountId: r.passengerAccountId, blocked: true } }); toast("Done. You will not be matched with this passenger again.", "ok"); nb.disabled = true; }
                    catch (e) { toast(e.message, "error"); }
                });
                put(actions, nb);
            }
            return;
        }
        if (r.status === "CANCELLED") { put(holder, h("div", { class: "empty" }, h("b", null, t("status_CANCELLED")))); put(actions, h("button", { class: "btn", onClick: () => go("/driver/home") }, t("done"))); return; }
        const toPickup = ["DRIVER_ASSIGNED", "DRIVER_ARRIVED"].includes(r.status);
        const liveBox = h("div", { class: "map", hidden: !store.maps });
        const mapBtn = h("button", { class: "link", style: "margin-bottom:8px" }, store.maps ? t("hideMap") : t("showMap"));
        mapBtn.onclick = () => { if (liveBox.hidden) { liveBox.hidden = false; store.setMaps(true); mapBtn.textContent = t("hideMap"); if (!mapCtl) startMap(r, liveBox); } else { liveBox.hidden = true; mapBtn.textContent = t("showMap"); } };
        if (store.maps) startMap(r, liveBox);
        const headKey = { DRIVER_ASSIGNED: "jobGoPickup", DRIVER_ARRIVED: "jobWait", PICKED_UP: "jobDrive", STARTED: "jobDrive" }[r.status] || "status_" + r.status;
        put(holder, h("h1", { class: "rhead" }, t(headKey)),
            h("p", { class: "muted", style: "margin:0 0 10px;font-weight:700" }, (r.passengerName ? r.passengerName + " \u00b7 " : "") + t("earnsYou") + " " + money(r.driverEarns != null ? r.driverEarns : r.fare)),
            liveBox, mapBtn, routeBlock(r.pickup, r.dropoff, null, null, r.stops), r.notes ? h("p", { class: "muted", style: "margin-top:12px" }, "“" + r.notes + "”") : null,
            h("div", { style: "margin-top:16px" }, ticket(r.fare, [h("b", null, r.paymentMethod === "cash" ? t("cash") : t("mobileMoney")), r.distanceKm > 0 ? r.distanceKm + " " + t("km") : ""])));
        const [, labelKey] = NEXT[r.status] || [];
        if (labelKey) { const b = h("button", { class: "btn go" }, t(labelKey)); b.onclick = () => busy(b, () => advance(r, b)); put(actions, b); }
        put(actions, h("div", { class: "qrow" },
            h("a", { class: "qa", href: navUrl(toPickup ? r.pickup : r.dropoff), target: "_blank", rel: "noopener" }, icon("nav", 22), t("navShort")),
            h("button", { class: "qa", onClick: callPassenger }, icon("phone", 22), t("callShort")),
            h("button", { class: "qa" + (unreadChat(r, "driver") ? " unread" : ""), onClick: () => chatSheet(id, "driver") }, icon("chat", 22), t("message")),
            h("button", { class: "qa alert", onClick: () => sosSheet(r) }, icon("shield", 22), t("safety"))));
        if (toPickup) put(actions, h("button", { class: "link", onClick: cancel }, t("cancel")));
    };
    const refresh = async () => {
        const { ride: r } = await api("/rides/" + encodeURIComponent(id));
        const key = r.status + "|" + (r.chat || []).length; if (key !== lastKey) { lastKey = key; draw(r); }
        if (banner) { banner.remove(); banner = null; } return r;
    };
    put(holder, spinner());
    const stop = poll(async () => {
        try { const r = await refresh(); if (["COMPLETED", "CANCELLED"].includes(r.status)) stop(); }
        catch (e) { if (!banner) { banner = h("div", { class: "banner" }, t("weakConnection")); el.querySelector("#net").append(banner); } throw e; }
    }, 5000);
    return { el, dispose: () => { gone = true; stop(); stopMap(); if (beat) clearInterval(beat); } };
}

// ------------------------------------------------------------- earnings
export async function earnings() {
    const me = store.account, body = h("div", null, skeleton(4));
    const el = screen({ title: t("earnings"), body, tabs: driverTabs() });
    api("/rides/mine").then(({ rides }) => {
        const done = completedBy(rides, me).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        const now = Date.now(), week = done.filter(r => now - new Date(r.createdAt) < 7 * 864e5), todayKey = dayKey(new Date().toISOString()), today = done.filter(r => dayKey(r.createdAt) === todayKey);
        const rated = done.filter(r => Number(r.rating) > 0), avg = rated.length ? (rated.reduce((a, r) => a + Number(r.rating), 0) / rated.length).toFixed(1) : null;
        const kt = keptTotal(done), bw = bestWindow(done);
        const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], hh = n => String(n).padStart(2, "0") + ":00";
        const insight = kt.sum > 0 ? h("div", { class: "keptcard" },
            h("small", null, t("youKept")), h("b", null, money(kt.sum)),
            h("span", null, t("keptSub", { fares: money(sum(done.filter(r => Number(r.driverEarns) > 0))) })),
            bw ? h("p", null, h("b", null, t("bestTime") + ": "), days[bw.day] + " " + hh(bw.from) + "\u2013" + hh(bw.to) + " \u00b7 " + t("bestSub", { n: bw.n, kept: money(bw.total) })) : null) : null;
        body.replaceChildren(insight, avg ? h("p", { class: "muted", style: "margin:0 0 6px" }, "★ " + avg + " · " + rated.length + " " + t("ratings")) : "", h("h3", { class: "tsec" }, t("faresCollected")), h("div", { class: "big-stat" },
            h("div", null, h("b", null, money(sum(today))), h("small", { class: "muted" }, t("today"))), h("div", null, h("b", null, money(sum(week))), h("small", { class: "muted" }, t("thisWeek"))),
            h("div", null, h("b", null, money(sum(done))), h("small", { class: "muted" }, t("allTime"))), h("div", null, h("b", null, String(done.length)), h("small", { class: "muted" }, t("tripsDone")))),
            done.length ? h("div", { class: "list" }, done.slice(0, 30).map(r => h("div", { class: "item" }, h("span", { class: "grow" }, h("b", null, clean(r.dropoff)), h("small", null, ago(r.createdAt))), h("b", null, money(r.fare)))))
                : h("div", { class: "empty" }, h("b", null, t("noTrips")), t("noTripsSub")));
        api("/driver/balance").then(b => {
            if (!b.rides) return;
            body.prepend(h("div", { class: "list", style: "margin-bottom:14px" },
                h("div", { class: "item", style: "cursor:default" }, h("span", { class: "lead" }, icon("wallet")),
                    h("span", { class: "grow" }, h("b", null, b.owed > 0 ? t("feesOwed") + ": " + money(b.owed) : t("feesClear")), h("small", null, t("feesNote"))))));
        }).catch(() => {});
        api("/driver/" + encodeURIComponent(me.id) + "/economy").then(e => {
            if (!e || !e.rides) return;
            body.prepend(h("div", { class: "list", style: "margin-bottom:14px" },
                h("div", { class: "item", style: "cursor:default" }, h("span", { class: "lead" }, icon("wallet")),
                    h("span", { class: "grow" }, h("b", null, t("rewards") + ": " + Number(e.thbEarned || 0) + " THB"), h("small", null, e.completed + " / " + e.rides + " " + t("trips"))),
                    h("b", null, money(e.totalFare || 0)))));
        }).catch(() => {});
        api("/leaderboard").then(({ drivers }) => {
            if (!drivers.length) return;
            const rows = drivers.map(d => h("div", { class: "item", style: "cursor:default" },
                h("span", { class: "lead" }, "#" + d.rank),
                h("span", { class: "grow" },
                    h("b", null, d.name + (d.driverId === me.id ? " (you)" : "")),
                    h("small", null, d.rides + " " + t("tripsDone") + (d.rating ? " · ★ " + d.rating : "")))));
            put(body, h("h3", null, t("leaderboard")), h("p", { class: "muted small" }, t("leaderboardSub")), h("div", { class: "list" }, rows));
        }).catch(() => {});
    }).catch(e => body.replaceChildren(h("div", { class: "empty" }, h("b", null, e.message))));
    return { el };
}

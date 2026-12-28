import { h, icon, money, toast, busy } from "../ui.js";
import { t } from "../i18n.js";
import { store } from "../store.js";
import { api } from "../api.js";

export function openSheet(...kids) {
    const bg = h("div", { class: "sheet-bg", onClick: e => { if (e.target === bg) close(); } });
    const onKey = e => { if (e.key === "Escape") close(); };
    const close = () => { document.removeEventListener("keydown", onKey); bg.remove(); };
    document.addEventListener("keydown", onKey);
    bg.append(h("div", { class: "sheet", role: "dialog", "aria-modal": "true" }, ...kids));
    document.body.append(bg);
    setTimeout(() => { const f = bg.querySelector("input, select, textarea, button"); if (f) f.focus(); }, 0);
    return close;
}

// Trip chat between the rider and the driver. Polls while the sheet is open.
const seenKey = id => "cl.chatseen." + id;
export const unreadChat = (r, side) => {
    const theirs = (r.chat || []).filter(m => m.from !== side).length;
    let seen = 0; try { seen = Number(localStorage.getItem(seenKey(r.id))) || 0; } catch (e) { /* private mode */ }
    return theirs > seen;
};
export function chatSheet(rideId, side) {
    const list = h("div", { class: "chatlist", "aria-live": "polite" });
    const input = h("input", { class: "chatin", maxlength: "300", placeholder: t("typeMessage"), "aria-label": t("typeMessage"), autocomplete: "off", enterkeyhint: "send" });
    const send = h("button", { class: "btn go chatsend" }, t("send"));
    let timer = null, shown = -1, live = true;
    const render = msgs => {
        if (msgs.length === shown) return;
        shown = msgs.length; list.replaceChildren();
        if (!msgs.length) list.append(h("p", { class: "muted small" }, t("noMessages")));
        msgs.forEach(m => list.append(h("div", { class: "bubble" + (m.mine ? " mine" : "") }, m.text)));
        list.scrollTop = list.scrollHeight;
        try { localStorage.setItem(seenKey(rideId), String(msgs.filter(m => !m.mine).length)); } catch (e) { /* ignore */ }
    };
    const load = async () => {
        if (!list.isConnected) { clearInterval(timer); return; }
        try {
            const r = await api("/rides/" + encodeURIComponent(rideId) + "/messages");
            if (!list.isConnected) { clearInterval(timer); timer = null; return; }
            live = r.live; render(r.messages || []); input.disabled = send.disabled = !live; if (!live) input.placeholder = t("chatClosed");
        } catch (e) { /* keep what we have */ }
    };
    const submit = () => busy(send, async () => {
        const text = input.value.trim(); if (!text || !live) return;
        try { await api("/rides/" + encodeURIComponent(rideId) + "/messages", { method: "POST", body: { text } }); input.value = ""; shown = -1; await load(); input.focus(); }
        catch (e) { toast(e.message, "error"); }
    });
    send.onclick = submit;
    input.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); submit(); } });
    const closeSheet = openSheet(h("h2", null, t("message")), list, h("div", { class: "chatrow" }, input, send));
    load(); timer = setInterval(load, 4000);
    return () => {
        if (!list.isConnected) return;
        clearInterval(timer);
        timer = null;
        closeSheet();
    };
}
export const ticket = (amount, lines) => h("div", { class: "ticket", role: "group", "aria-label": t("estimate") },
    h("div", { class: "amt" }, money(amount)),
    h("div", { class: "rest" }, lines.map(l => h("div", null, l))));

export function routeBlock(from, to, onFrom, onTo, stops) {
    const mid = (stops || []).filter(Boolean).map((s, i) => h("div", { class: "stop" }, h("span", { class: "dot", style: "width:12px;height:12px;margin:3px;background:var(--muted)" }), h("span", null, h("small", null, "Stop " + (i + 1)), h("b", null, s))));
    const row = (cls, label, value, fn) => h(fn ? "button" : "div", { class: "stop", onClick: fn || null },
        h("span", { class: cls }), h("span", null, h("small", null, label), h("b", null, String(value || "—").replace(/\s*\(-?\d+\.\d+,-?\d+\.\d+\)/, ""))));
    return h("div", { class: "route" }, row("dot", t("pickup"), from, onFrom), ...mid, row("sq", t("dropoff"), to, onTo));
}

// Labels carry "(lat,lng)" so drivers and maps can place them; people never need to see it.
export const clean = v => String(v == null ? "" : v).replace(/\s*\(-?\d+\.\d+,\s*-?\d+\.\d+\)/, "");
// Negotiation band, same rule as the server (the server always has the final say).
export const bandOf = (fair, b = {}) => { const min = Math.max(b.minAbs || 10, Math.ceil(fair * (b.floor || 0.85))); return { min, max: Math.max(min, Math.floor(fair * (b.ceil || 1.3))) }; };
export const stepFor = max => (max >= 150 ? 5 : 2);
// A price control: big minus and plus buttons that stay inside [min, max].
export function priceStepper({ value, min, max, onChange, fair }) {
    let v = Math.min(max, Math.max(min, Math.round(value)));
    const step = stepFor(max);
    const out = h("b", { class: "stepval", "aria-live": "polite" }, money(v));
    const cap = h("small", { class: "stepcap" });
    const thumb = h("i", { class: "thumb" });
    const pct = x => max > min ? Math.round(((x - min) / (max - min)) * 100) : 50;
    const meter = h("div", { class: "band", "aria-hidden": "true" }, h("span", { class: "bar" }, thumb),
        fair != null ? h("span", { class: "fairtick", style: "left:" + pct(fair) + "%" }) : null,
        h("span", { class: "bl" }, money(min)), h("span", { class: "br" }, money(max)));
    const mk = (label, aria, d) => { const b = h("button", { class: "stepbtn", type: "button", "aria-label": aria }, label); b.onclick = () => { const nv = Math.min(max, Math.max(min, v + d * step)); if (nv !== v) { v = nv; out.textContent = money(v); onChange(v); } paint(); }; return b; };
    const minus = mk("\u2212", t("lowerPrice"), -1), plus = mk("+", t("raisePrice"), 1);
    const paint = () => {
        minus.disabled = v <= min; plus.disabled = v >= max;
        thumb.style.left = pct(v) + "%";
        if (fair != null) {
            const d = v - Math.round(fair);
            cap.textContent = d === 0 ? t("atFair") : t(d < 0 ? "offerBelow" : "offerAbove", { n: money(Math.abs(d)) });
            cap.dataset.k = d === 0 ? "fair" : d < 0 ? "low" : "high";
        }
    };
    paint();
    return h("div", { class: "stepcard" }, h("div", { class: "stepper" }, minus, h("div", { class: "stepmid" }, out, cap), plus), meter);
}
export const statusLabel = s => t("status_" + s);
export const isActive = s => ["REQUESTED", "MATCHING", "DRIVER_ASSIGNED", "DRIVER_ARRIVED", "PICKED_UP", "STARTED"].includes(s);

// Shares a link family can open to watch the trip live (riders only), with a
// plain-text fallback for drivers or when sharing is not set up.
export async function shareTrip(ride) {
    const contact = store.contact;
    let link = "";
    try { const r = await api("/rides/" + encodeURIComponent(ride.id) + "/share", { method: "POST" }); link = location.origin + r.path; } catch (e) { /* fall back to text only */ }
    const text = "I'm on a CabLink trip from " + clean(ride.pickup) + " to " + clean(ride.dropoff) +
        (ride.driverName ? ". Driver: " + ride.driverName : "") + (ride.assignedVehicle ? " (" + ride.assignedVehicle.makeModel + (ride.assignedVehicle.plate ? ", " + ride.assignedVehicle.plate : "") + ")" : "") +
        (link ? "\nFollow my trip live: " + link : "\nTrip ID: " + ride.id);
    window.open("https://wa.me/" + (contact && contact.phone ? "267" + contact.phone : "") + "?text=" + encodeURIComponent(text), "_blank", "noopener");
}

// Safety sheet shared by riders and drivers.
export function sosSheet(ride) {
    let close;
    const shareText = ride
        ? "I'm on a CabLink trip from " + ride.pickup + " to " + ride.dropoff +
          (ride.driverName ? ". Driver: " + ride.driverName : "") +
          (ride.assignedVehicle ? " (" + ride.assignedVehicle.makeModel + ", " + ride.assignedVehicle.plate + ")" : "") + ". Trip ID: " + ride.id
        : "";
    const contact = store.contact;
    const wa = () => shareTrip(ride);
    const alertBtn = h("button", { class: "btn sos" }, icon("alert"), "Alert CabLink");
    alertBtn.onclick = () => busy(alertBtn, async () => {
        try {
            await api("/incidents", { method: "POST", body: { type: "SOS", description: "Emergency alert from trip screen", rideId: ride && ride.id } });
            toast("CabLink has been alerted", "ok"); close();
        } catch (e) { toast(e.message, "error"); }
    });
    const sup = h("div", { style: "display:grid;gap:12px" });
    supportButtons().then(b => sup.append(...b));
    close = openSheet(
        h("h2", null, t("emergency")),
        h("a", { class: "btn sos", href: "tel:999" }, icon("phone"), "Police 999"),
        h("a", { class: "btn ghost", href: "tel:997" }, icon("phone"), "Ambulance 997"),
        ride ? h("button", { class: "btn quiet", onClick: wa }, icon("share"), t("shareTrip")) : null,
        alertBtn,
        sup,
        h("button", { class: "link", onClick: () => close() }, t("cancel")));
}

export function stars(onPick) {
    let value = 0;
    const btns = [1, 2, 3, 4, 5].map(n => {
        const b = h("button", { type: "button", "aria-label": n + " / 5", "aria-pressed": "false" }, icon("star", 44));
        b.onclick = () => { value = n; btns.forEach((x, i) => x.setAttribute("aria-pressed", i < n ? "true" : "false")); onPick(n); };
        return b;
    });
    return h("div", { class: "stars", role: "group", "aria-label": t("rateDriver") }, btns);
}

// append() that skips null/false (native append would print "null").
export const put = (el, ...kids) => el.append(...kids.flat(Infinity).filter(x => x != null && x !== false));

// Team announcements (pilot news, safety notices). Dismissible per device.
export async function announcements() {
    const box = h("div", { style: "margin:4px 0 8px" });
    try {
        const { announcements: list } = await api("/announcements");
        const gone = store.dismissed;
        list.filter(a => !gone.includes(a.id)).slice(0, 2).forEach(a => {
            const card = h("div", { class: "status", style: "align-items:flex-start;margin-bottom:10px;background:var(--taxi);color:var(--taxi-ink)" },
                icon("alert"), h("span", { style: "flex:1" }, h("b", null, a.title), h("br"), a.message),
                h("button", { class: "icon-btn", style: "width:36px;height:36px;margin:-6px -8px 0 0", "aria-label": t("close"), onClick: () => { store.dismiss(a.id); card.remove(); } }, icon("x", 18)));
            box.append(card);
        });
    } catch (e) { /* announcements are optional */ }
    return box;
}

let cfg = null;
export async function getConfig() {
    if (cfg) return cfg;
    try { cfg = await api("/config", { auth: false }); } catch (e) { cfg = {}; }
    return cfg;
}
// "Call CabLink" / "WhatsApp CabLink" buttons, shown only if a support number is configured.
export async function supportButtons(kind = "ghost") {
    const c = await getConfig();
    const out = [];
    if (c.supportPhone) out.push(h("a", { class: "btn " + kind, href: "tel:+" + c.supportPhone }, icon("phone"), "Call CabLink"));
    if (c.supportWhatsapp) out.push(h("a", { class: "btn " + kind, href: "https://wa.me/" + c.supportWhatsapp, target: "_blank", rel: "noopener" }, icon("share"), "WhatsApp CabLink"));
    return out;
}

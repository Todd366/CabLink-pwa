import { h, icon, toast, busy, showPhone, cleanPhone } from "../ui.js";
import { t } from "../i18n.js";
import { store } from "../store.js";
import { api } from "../api.js";
import { pushState, disablePush, enablePush } from "../push.js";
import { go } from "../router.js";
import { screen, riderTabs, driverTabs } from "../shell.js";
import { openSheet, supportButtons } from "./common.js";
import { langSwitch } from "./welcome.js";

let installEvent = null;
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvent = e; });

const field = (id, label, props) => { const input = h("input", Object.assign({ id }, props)); return { input, el: h("div", { class: "field" }, h("label", { for: id }, label), input) }; };

export async function account() {
    const me = store.account, isDriver = me.role === "APPROVED_DRIVER", isAdmin = me.role === "ADMIN";
    const body = h("div", null);
    const el = screen({ title: t("account"), body, tabs: isAdmin ? null : isDriver ? driverTabs() : riderTabs(), back: isAdmin ? () => go("/admin") : null });
    const row = (ic, title, sub, fn) => h("button", { class: "item", onClick: fn }, h("span", { class: "lead" }, icon(ic)), h("span", { class: "grow" }, h("b", null, title), sub ? h("small", null, sub) : null));

    const section = (title, ...rows) => { const kept = rows.filter(Boolean); return kept.length ? h("div", null, h("h3", { class: "grp" }, title), h("div", { class: "list" }, kept)) : null; };
    const initials = (me.name || "?").split(/\s+/).map(w => w[0]).slice(0, 2).join("").toUpperCase();
    const kids = [
        h("div", { class: "profile" }, h("span", { class: "avatar-lg", "aria-hidden": "true" }, initials),
            h("div", { class: "grow" }, h("b", { class: "pname" }, me.name), h("small", null, "+267 " + showPhone(me.phone) + (isDriver ? " · " + t("driver") : isAdmin ? " · Admin" : "")))),
        h("div", { id: "stats", style: "margin:-4px 0 12px" }),
        section(t("grpMoney"),
            isAdmin ? null : row("star", t("rewards"), "THB, streak, referrals", () => go("/rewards")),
            row("wallet", t("wallet"), me.walletAddress ? me.walletAddress.slice(0, 8) + "…" + me.walletAddress.slice(-4) : t("walletHint"), () => {
                const f = field("w", t("walletHint"), { value: me.walletAddress || "", autocomplete: "off", spellcheck: "false" });
                const save = h("button", { class: "btn" }, t("save"));
                const pf = field("wp", t("currentPin"), { type: "password", inputmode: "numeric", maxlength: "6" });
                const close = openSheet(h("h2", null, t("wallet")), h("p", { class: "muted small" }, t("rewards") + ": THB"), f.el, pf.el, save);
                save.onclick = () => busy(save, async () => {
                    const w = f.input.value.trim();
                    if (!/^0x[a-fA-F0-9]{40}$/.test(w)) return toast("Wallet address must start with 0x and be 42 characters", "error");
                    try {
                        if (isDriver) await api("/driver/" + encodeURIComponent(me.id) + "/wallet", { method: "POST", body: { wallet: w, pin: pf.input.value } });
                        else await api("/auth/wallet", { method: "PATCH", body: { walletAddress: w, pin: pf.input.value } });
                        store.setAccount(Object.assign({}, me, { walletAddress: w })); toast(t("saved"), "ok"); close();
                    } catch (e) { toast(e.message, "error"); }
                });
            }),
            isDriver ? row("phone", t("payoutNumber"), me.payoutNumber ? "+267 " + showPhone(me.payoutNumber) : t("payoutSub"), () => {
                const f = field("po", t("payoutNumber"), { type: "tel", inputmode: "numeric", value: me.payoutNumber || "" });
                const save = h("button", { class: "btn" }, t("save"));
                const close = openSheet(h("h2", null, t("payoutNumber")), h("p", { class: "muted small" }, t("payoutSub")), f.el, save);
                save.onclick = () => busy(save, async () => {
                    try { const r = await api("/auth/profile", { method: "PATCH", body: { payoutNumber: f.input.value } }); store.setAccount(r.account); toast(t("saved"), "ok"); close(); location.reload(); }
                    catch (e) { toast(e.message, "error"); }
                });
            }) : null,
            row("share", t("invite"), me.referralCode ? t("referralCode").replace(" (optional)", "") + ": " + me.referralCode : t("inviteSub"), () => {
                const link = location.origin + "/?ref=" + (me.referralCode || "");
                window.open("https://wa.me/?text=" + encodeURIComponent("Join me on CabLink, rides across Botswana. Use my code " + (me.referralCode || "") + ": " + link), "_blank", "noopener");
            })),
        section(t("grpSafety"),
            row("alert", t("help"), t("helpSub"), () => {
                const types = [["SAFETY", "Safety concern"], ["DRIVER_ISSUE", "Driver issue"], ["PASSENGER_ISSUE", "Passenger issue"], ["LOST_PROPERTY", "Lost item"], ["PAYMENT_DISPUTE", "Payment problem"], ["SUPPORT", "Something else"]];
                let kind = "SUPPORT";
                const sel = h("select", { id: "kind", style: "width:100%;min-height:54px;padding:0 14px;border-radius:14px;border:2px solid var(--line);background:var(--surface)" }, types.map(([v, l]) => h("option", { value: v }, l)));
                sel.value = kind; sel.onchange = () => { kind = sel.value; };
                const msg = h("textarea", { rows: "4", maxlength: "400", placeholder: t("helpPlaceholder"), style: "width:100%;border-radius:14px;border:2px solid var(--line);padding:12px 16px;background:var(--surface)" });
                const send = h("button", { class: "btn" }, t("helpSend"));
                const sup = h("div", { style: "display:grid;gap:12px" }); supportButtons("quiet").then(b => sup.append(...b));
                const close = openSheet(h("h2", null, t("helpTitle")), sup, sel, msg, send);
                send.onclick = () => busy(send, async () => {
                    if (msg.value.trim().length < 5) return toast(t("required"), "error");
                    try { await api("/incidents", { method: "POST", body: { type: kind, description: msg.value.trim() } }); toast(t("helpSent"), "ok"); close(); }
                    catch (e) { toast(e.message, "error"); }
                });
            }),
            row("phone", t("safetyContact"), store.contact ? store.contact.name : t("safetyContactSub"), () => {
                const n = field("cn", t("contactName"), { value: (store.contact || {}).name || "", maxlength: "40" }), p = field("cp", t("contactPhone"), { type: "tel", inputmode: "numeric", value: (store.contact || {}).phone || "" });
                const save = h("button", { class: "btn" }, t("save"));
                const close = openSheet(h("h2", null, t("safetyContact")), h("p", { class: "muted small" }, t("safetyContactSub")), n.el, p.el, save);
                save.onclick = () => { const ph = cleanPhone(p.input.value); if (!ph) return toast(t("badPhone"), "error"); store.setContact({ name: n.input.value.trim(), phone: ph }); toast(t("saved"), "ok"); close(); };
            })),
        section(t("grpApp"),
            row("pin", t("mapsPref"), store.maps ? "On" : t("mapsPrefSub"), () => { store.setMaps(!store.maps); go("/account", true); location.reload(); }),
            row("clock", t("memTitle"), t("memSub"), () => go("/account/memory")),
            row("box", t("ecosystem"), t("ecosystemSub"), () => go("/ecosystem"))),
        section(t("grpAccount"),
            row("share", "Download my data", "Export your CabLink records as JSON", e => busy(e.currentTarget, async () => {
                try {
                    const data = await api("/auth/export");
                    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
                    const url = URL.createObjectURL(blob);
                    const link = h("a", { href: url, download: "cablink-my-data.json" });
                    document.body.append(link);
                    link.click();
                    link.remove();
                    setTimeout(() => URL.revokeObjectURL(url), 1000);
                    toast("Your data export is ready", "ok");
                } catch (error) {
                    toast(error.message || "Unable to export your data", "error");
                }
            })),
            row("user", t("name"), me.name, () => {
                const f = field("nm", t("name"), { value: me.name, maxlength: "60" });
                const save = h("button", { class: "btn" }, t("save"));
                const close = openSheet(h("h2", null, t("name")), f.el, save);
                save.onclick = () => busy(save, async () => { try { const r = await api("/auth/profile", { method: "PATCH", body: { name: f.input.value } }); store.setAccount(r.account); close(); go("/account", true); setTimeout(() => location.reload(), 0); } catch (e) { toast(e.message, "error"); } });
            }),
            row("shield", t("changePin"), "", () => {
                const a = field("p1", t("currentPin"), { type: "password", inputmode: "numeric", maxlength: "6" }), b = field("p2", t("newPin"), { type: "password", inputmode: "numeric", maxlength: "6" });
                const save = h("button", { class: "btn" }, t("save"));
                const close = openSheet(h("h2", null, t("changePin")), a.el, b.el, save);
                save.onclick = () => busy(save, async () => {
                    if (!/^\d{4,6}$/.test(b.input.value)) return toast(t("pinShort"), "error");
                    try { await api("/auth/pin", { method: "PATCH", body: { currentPin: a.input.value, newPin: b.input.value } }); toast(t("saved"), "ok"); close(); } catch (e) { toast(e.message, "error"); }
                });
            }),
            isAdmin || isDriver ? null : row("car", t("driveWithUs"), t("driveWithUsSub"), () => go("/driver/apply")),
            row("shield", "Delete my account", "", () => {
                const a = field("dp", t("currentPin"), { type: "password", inputmode: "numeric", maxlength: "6" });
                const del = h("button", { class: "btn" }, "Delete my account");
                const close = openSheet(h("h2", null, "Delete my account"), h("p", { class: "muted small" }, "This removes your name, phone number and wallet and logs you out everywhere. Past trip records stay without your details. This cannot be undone."), a.el, del);
                del.onclick = () => busy(del, async () => {
                    try { await api("/auth/account", { method: "DELETE", body: { pin: a.input.value } }); close(); store.clear(); go("/welcome"); } catch (e) { toast(e.message, "error"); }
                });
            })),
        h("h3", null, t("language")), langSwitch(),
        installEvent ? h("button", { class: "btn quiet", style: "margin-top:20px", onClick: async () => { installEvent.prompt(); installEvent = null; } }, t("install")) : null,
        h("button", { class: "btn ghost", style: "margin-top:28px", onClick: async e => { const button = e.currentTarget; button.disabled = true; try { await api("/auth/logout", { method: "POST", timeout: 8000 }); } catch (error) { toast("Could not confirm server logout. Local session cleared on this device.", "error"); } finally { store.clear(); go("/welcome"); } } }, t("logout"))];
    body.append(...kids.filter(Boolean));
    if (me.role === "PASSENGER") {
        api("/rides/mine").then(({ rides }) => {
            const done = rides.filter(r => r.passengerAccountId === me.id && r.status === "COMPLETED");
            if (!done.length) return;
            const total = done.reduce((a, r) => a + (Number(r.fare) || 0), 0);
            el.querySelector("#stats").append(h("div", { class: "big-stat" }, h("div", null, h("b", null, String(done.length)), h("small", { class: "muted" }, t("trips"))), h("div", null, h("b", null, "P" + Math.round(total)), h("small", { class: "muted" }, t("spent")))));
        }).catch(() => {});
    }
    return { el };
}

// What this phone remembers: show it, switch it off, clear it. All of it stays on this phone.
export async function memory() {
    const me = store.account, isDriver = me.role === "APPROVED_DRIVER";
    const body = h("div", null);
    const el = screen({ title: t("memTitle"), body, back: () => go("/account") });
    const again = () => go("/account/memory", true);
    const toggle = (ic, title, sub, on, set) => h("button", { class: "item", onClick: () => { set(!on); again(); } },
        h("span", { class: "lead" }, icon(ic)), h("span", { class: "grow" }, h("b", null, title), h("small", null, sub)),
        h("b", { class: on ? "memon" : "memoff" }, on ? t("memOn") : t("memOff")));
    const fact = (title, value) => h("div", { class: "item" }, h("span", { class: "grow" }, h("b", null, title)), h("span", { class: "muted" }, value));
    const trips = store.usage.length, offers = store.offerRatios.length;
    const alertSub = h("small", null, t("alertsSub")), alertState = h("b", { class: "memoff" }, "\u2026");
    const alertRow = h("button", { class: "item" }, h("span", { class: "lead" }, icon("phone")), h("span", { class: "grow" }, h("b", null, t("alertsTitle")), alertSub), alertState);
    pushState().then(st => {
        if (!st.supported) { alertState.textContent = t("alertsNo"); alertSub.textContent = t("alertsNoSub"); return; }
        if (st.blocked) { alertState.textContent = t("memOff"); alertSub.textContent = t("alertsBlocked"); return; }
        const paint = on => { alertState.textContent = on ? t("memOn") : t("memOff"); alertState.className = on ? "memon" : "memoff"; };
        paint(st.on);
        let on = st.on;
        alertRow.onclick = async () => {
            alertRow.disabled = true;
            const ok = on ? await disablePush() : await enablePush({ ask: true });
            on = on ? !ok : !!ok; paint(on); alertRow.disabled = false;
            if (!ok) toast(t("alertsFail"), "error");
        };
    });
    body.append(
        h("p", { class: "muted", style: "margin:4px 2px 14px" }, t("memIntro")),
        h("div", { class: "list" }, alertRow, toggle("star", t("memLearn"), t("memLearnSub"), store.learning, v => store.setLearning(v)),
            toggle("phone", t("memHaptics"), t("memHapticsSub"), store.haptics, v => store.setHaptics(v))),
        isDriver ? null : h("div", null, h("h3", { class: "grp" }, t("memHeld")),
            h("div", { class: "list" },
                fact(t("memTrips"), String(trips)),
                fact(t("memOffers"), offers >= 3 ? String(offers) : t("memNotEnough")),
                fact(t("memRecents"), String(store.recents.length)),
                fact(t("memDraft"), store.loadDraft() ? t("memYes") : t("memNo")))),
        isDriver ? null : h("button", { class: "btn ghost", style: "margin-top:22px", onClick: () => { store.clearLearning(); toast(t("memCleared"), "ok"); again(); } }, t("memClear")));
    return { el };
}

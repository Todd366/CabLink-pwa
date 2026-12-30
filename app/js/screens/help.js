import { h, icon, toast, busy } from "../ui.js";
import { t } from "../i18n.js";
import { store } from "../store.js";
import { api } from "../api.js";
import { go } from "../router.js";
import { screen, riderTabs, driverTabs } from "../shell.js";
import { put, supportButtons, openSheet } from "./common.js";

// Answers describe what the app really does today. If a rule changes, change it here.
const FAQ = [
    ["How is my fare worked out?", "CabLink works out a fair price from the road distance, fuel and running costs, plus a small platform fee, and shows it before you request. For rides you can offer a different price inside the range shown on screen. The server checks the range, so an offer outside it is refused. Extra stops add P5 each. Parcel deliveries have one fixed price."],
    ["Can I choose my price?", "For rides, yes. Set your offer on the trip screen. A driver can accept it, or counter with their own price inside the same range, and you choose whether to accept. The agreed fare is recorded on the trip. Payment is handled directly between you and the driver; CabLink does not collect or verify it."],
    ["How do I pay?", "Agree the amount and payment method directly with your driver. CabLink does not process or verify cash or mobile-money payments yet. A completed trip is not proof that payment was received. Keep your payment proof and contact CabLink through Help if there is a payment dispute. There is no card payment."],
    ["Can I cancel a ride?", "Yes, any time before your driver picks you up. Once you are in the car only CabLink can close the trip, so contact us from Help if there is a problem."],
    ["My driver has not arrived", "Check the live map and the ETA on your ride screen, and call your driver from there. If you still cannot reach them, cancel and request again."],
    ["How do I stay safe?", "Share your trip so family can follow it live, check the plate number before you get in, and use the Safety button to alert us. Report anything that felt wrong afterwards."],
    ["What is the trip code?", "Each trip has a private 4-digit code shown only on the rider's screen. Give it to your driver when you get in. The driver must enter it to start the trip, so you only ever ride with the driver you booked."],
    ["Who can see my messages?", "Only you and your driver, and only while the trip is under way. If there is a safety report or dispute, CabLink support may read the messages for that trip."],
    ["Can I block a driver or passenger?", "Yes. After a trip choose 'Never match me with this driver'. You will not be matched with them again."],
    ["What are THB rewards?", "THB is the BSTM Ecosystem token. You can claim a reward for a completed trip once your wallet is saved in Account. THB is on a test network for now and has no cash value yet."],
    ["How do I become a driver?", "Choose Drive with CabLink, add your licence and vehicle details, and wait for approval. You can start taking requests once you are verified."],
    ["How do I delete my account?", "Open Account, then delete my account. Your personal details are removed and your sessions end."]
];

export function help() {
    const me = store.account;
    const tabs = me && me.role === "APPROVED_DRIVER" ? driverTabs() : riderTabs();
    const body = h("div", null);
    const el = screen({ title: t("faqTitle"), back: () => history.length > 1 ? history.back() : go("/"), body, tabs });
    put(body, h("div", { class: "list" }, FAQ.map(([q, a]) => {
        const ans = h("p", { class: "muted", style: "margin:0;padding:0 16px 14px" }, a);
        ans.hidden = true;
        const row = h("button", { class: "item", "aria-expanded": "false" }, h("span", { class: "grow" }, h("b", null, q)), icon("back", 18));
        row.querySelector("svg").style.transform = "rotate(-90deg)";
        row.onclick = () => { ans.hidden = !ans.hidden; row.setAttribute("aria-expanded", ans.hidden ? "false" : "true"); row.querySelector("svg").style.transform = ans.hidden ? "rotate(-90deg)" : "rotate(90deg)"; };
        return h("div", null, row, ans);
    })));
    put(body, h("h3", null, t("stillNeedHelp")));
    const sup = h("div", { style: "display:grid;gap:12px" });
    supportButtons("quiet").then(b => sup.append(...b));
    const report = h("button", { class: "btn" }, icon("alert"), t("reportProblem"));
    report.onclick = () => {
        const types = [["SAFETY", "Safety concern"], ["DRIVER_ISSUE", "Driver issue"], ["PASSENGER_ISSUE", "Passenger issue"], ["LOST_PROPERTY", "Lost item"], ["PAYMENT_DISPUTE", "Payment problem"], ["SUPPORT", "Something else"]];
        const sel = h("select", { style: "width:100%;min-height:54px;padding:0 14px;border-radius:14px;border:2px solid var(--line);background:var(--surface)" }, types.map(([v, l]) => h("option", { value: v }, l)));
        sel.value = "SUPPORT";
        const msg = h("textarea", { rows: "4", maxlength: "400", placeholder: t("helpPlaceholder"), style: "width:100%;border-radius:14px;border:2px solid var(--line);padding:12px 16px;background:var(--surface)" });
        const send = h("button", { class: "btn" }, t("helpSend"));
        const close = openSheet(h("h2", null, t("helpTitle")), sel, msg, send);
        send.onclick = () => busy(send, async () => {
            if (msg.value.trim().length < 5) return toast(t("required"), "error");
            try { await api("/incidents", { method: "POST", body: { type: sel.value, description: msg.value.trim() } }); toast(t("helpSent"), "ok"); close(); }
            catch (e) { toast(e.message, "error"); }
        });
    };
    put(body, sup, h("div", { style: "margin-top:12px" }, report));
    return { el };
}

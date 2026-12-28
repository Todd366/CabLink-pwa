import { h, icon, logo } from "../ui.js";
import { t, LANGS } from "../i18n.js";
import { store } from "../store.js";
import { go, render } from "../router.js";
import { screen } from "../shell.js";

export function langSwitch() {
    return h("div", { class: "lang", role: "group", "aria-label": t("language") },
        LANGS.map(([code, label]) => h("button", {
            "aria-pressed": store.lang === code ? "true" : "false",
            onClick: () => { store.setLang(code); document.documentElement.lang = code === "tn" ? "tn" : "en"; render(); }
        }, label)));
}

export function welcome() {
    const choose = intent => { store.setIntent(intent); go("/auth/login"); };
    const value = [["tag", "vOfferT", "vOfferS"], ["shield", "vTrustT", "vTrustS"], ["phone", "vLightT", "vLightS"]];
    const el = h("div", { class: "screen welcome2" },
        h("div", { class: "panel hero" },
            h("div", { class: "herotop" }, logo(36), langSwitch()),
            h("span", { class: "pilot" }, h("i"), t("pilotTag")),
            h("h1", null, t("welcomeTitle")), h("p", null, t("welcomeSub")),
            h("div", { class: "deal", "aria-label": t("exampleTag") },
                h("span", { class: "dealtag" }, t("exampleTag")),
                h("div", { class: "dealrow" },
                    h("div", null, h("small", null, t("exOffer")), h("b", null, "P45")),
                    h("span", { class: "dealarrow" }),
                    h("div", null, h("small", null, t("exCounter")), h("b", null, "P52")),
                    h("span", { class: "dealarrow" }),
                    h("div", { class: "ok" }, h("small", null, t("exAgree")), h("b", null, "P48"))))),
        h("main", { class: "page", tabindex: "0" }, h("ul", { class: "values" },
            value.map(([ic, a, b]) => h("li", null, h("span", { class: "lead" }, icon(ic)), h("div", null, h("b", null, t(a)), h("small", null, t(b))))))),
        h("div", { class: "actions" },
            h("button", { class: "btn go", onClick: () => choose("rider") }, t("getRide")),
            h("button", { class: "btn ghost", onClick: () => choose("driver") }, t("driveWith")),
            h("p", { class: "muted small foot" }, h("a", { href: "/legal.html", target: "_blank", rel: "noopener" }, t("terms")), " · A BSTM Ecosystem app")));
    return { el };
}

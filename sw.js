// CabLink service worker.
// - App shell is cached on install so the app opens with no signal.
// - Static files: serve from cache, refresh in the background.
// - API calls are never cached (ride data must be live).
const VERSION = "cablink-v53";
const MAP_CACHE = "cablink-maps-3";   // new name on purpose: the old cache could hold a failed map library that never expires
const SHELL = [
    "/", "/index.html", "/manifest.json", "/app/css/app.css",
    "/app/js/main.js", "/app/js/store.js", "/app/js/api.js", "/app/js/i18n.js", "/app/js/ui.js",
    "/app/js/router.js", "/app/js/push.js", "/app/js/reporter.js", "/app/js/alerts.js", "/app/js/eta.js", "/app/js/map.js", "/app/js/shell.js", "/app/js/places.js", "/app/js/fare.js", "/app/js/geomath.js", "/app/js/insights.js",
    "/app/js/screens/welcome.js", "/app/js/screens/auth.js", "/app/js/screens/common.js",
    "/app/js/screens/rider.js", "/app/js/screens/driver.js", "/app/js/screens/account.js", "/app/js/screens/admin.js", "/app/js/screens/ecosystem.js", "/app/js/screens/rewards.js", "/app/js/screens/help.js",
    "/app/icons/logo-emblem.png", "/app/icons/icon-192.png", "/app/icons/icon-512.png"
];

self.addEventListener("install", e => {
    e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
    e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== MAP_CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Map tiles and the map library: cache as they are used so places you have
// already seen still show with no signal. Capped so it never fills the phone.
async function cacheFirst(req) {
    const c = await caches.open(MAP_CACHE);
    const hit = await c.match(req.url);
    if (hit) return hit;
    // Ask with CORS so we can SEE the status. A reply we cannot read could be an error page and, once cached,
    // would break the map on this phone for good. Only good answers are kept.
    const res = await fetch(req.url, { mode: "cors", credentials: "omit" });
    if (res.ok) {
        c.put(req.url, res.clone());
        c.keys().then(keys => { if (keys.length > 300) c.delete(keys[0]); });
    }
    return res;
}
self.addEventListener("fetch", e => {
    const url = new URL(e.request.url);
    if (e.request.method === "GET" && ((url.hostname === "tile.openstreetmap.org" || url.hostname === "api.maptiler.com") || (url.hostname === "cdnjs.cloudflare.com" && url.pathname.includes("/leaflet/")))) {
        e.respondWith(cacheFirst(e.request).catch(() => fetch(e.request)).catch(() => Response.error()));
        return;
    }
    if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
    e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => {
        const net = fetch(e.request).then(res => {
            if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
            return res;
        }).catch(() => hit || caches.match("/index.html"));
        return hit || net;
    }));
});

self.addEventListener("push", e => {
    let data = {};
    try { data = e.data ? e.data.json() : {}; } catch (err) { /* plain text */ }
    e.waitUntil(self.registration.showNotification(data.title || "CabLink", {
        body: data.body || "", tag: data.tag || "cablink", data: data.data || {},
        icon: "/app/icons/icon-192.png", badge: "/app/icons/icon-192.png"
    }));
});
self.addEventListener("notificationclick", e => {
    e.notification.close();
    e.waitUntil(self.clients.matchAll({ type: "window" }).then(cs => {
        for (const c of cs) if ("focus" in c) return c.focus();
        return self.clients.openWindow("/");
    }));
});

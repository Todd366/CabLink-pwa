const router = require("express").Router();

// Public, non-secret settings the app needs. Set in Vercel:
//   SUPPORT_PHONE=267xxxxxxxx   SUPPORT_WHATSAPP=267xxxxxxxx
router.get("/config", (req, res) => {
    const digits = v => String(v || "").replace(/\D/g, "").slice(0, 15) || null;
    const key = String(process.env.MAPTILER_PUBLIC_KEY || process.env.MAPTILER_API_KEY || "").trim();
    const mapId = /^[a-z0-9-]{1,64}$/i.test(process.env.MAPTILER_MAP_ID || "") ? process.env.MAPTILER_MAP_ID : "streets-v4";
    const production = process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL);
    res.json({
        success: true, supportPhone: digits(process.env.SUPPORT_PHONE),
        supportWhatsapp: digits(process.env.SUPPORT_WHATSAPP || process.env.SUPPORT_PHONE),
        mapProvider: key ? "maptiler" : production ? "unavailable" : "osm-community",
        mapTileTemplate: key ? "https://api.maptiler.com/maps/" + mapId + "/256/{z}/{x}/{y}.png?key=" + encodeURIComponent(key) : null
    });
});
module.exports = router;

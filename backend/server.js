// ============================================================
// CABLINK CANONICAL BACKEND SERVER ENTRY
// ============================================================

require("dotenv").config();
const app = require("./server/app");
const PORT = process.env.PORT || 3000;
const server = app.listen(PORT, () => {
    console.log("CabLink backend running on port " + PORT);
});

let shuttingDown = false;
function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.info("CabLink graceful shutdown requested", { signal });
    const forceExit = setTimeout(() => {
        console.error("CabLink shutdown deadline reached; forcing exit");
        process.exit(1);
    }, 10000);
    forceExit.unref();

    if (typeof server.closeIdleConnections === "function") server.closeIdleConnections();
    server.close(error => {
        clearTimeout(forceExit);
        if (error) {
            console.error("CabLink HTTP server close failed:", error.message);
            process.exitCode = 1;
        } else {
            console.info("CabLink HTTP server closed cleanly");
        }
    });
}

process.once("SIGTERM", () => shutdown("SIGTERM"));
process.once("SIGINT", () => shutdown("SIGINT"));

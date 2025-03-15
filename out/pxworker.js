import fs from "fs";
import https from "https";
import worker from "worker_threads";
import process from "process";
import hammerhead from "testcafe-hammerhead";
function handleSignal() {
    server.closeAllConnections();
    server.closeIdleConnections();
    server.close((err) => {
        if (err != null)
            console.error(err);
        process.exit(0);
    });
}
const port = worker.parentPort;
if (worker.isMainThread || port == null)
    throw new Error("Invalid script context");
port.on("messageerror", (err) => {
    console.error("Message port error: ", err);
});
port.on("message", (data) => {
    if (typeof data === "string" && data.startsWith("http"))
        port.postMessage(data + webproxy.openSession(data, new webproxysession()), []);
});
port.on("close", handleSignal);
//////////////////////////////////////////////////
// Proxy Init
//////////////////////////////////////////////////
const webproxy = new hammerhead.Proxy();
const webproxyinfo = webproxy.server1Info = webproxy.server2Info = {
    port: 9441,
    domain: "https://x.linu.gq:9441",
    protocol: "https:",
    hostname: "x.linu.gq",
    cacheRequests: false,
    crossDomainPort: 9441
};
webproxy.proxyOptions = {
    cache: false,
    port1: 9441,
    port2: 9441,
    hostname: "x.linu.gq",
    disableHttp2: false,
    developmentMode: false,
    nativeAutomation: false
};
webproxy._registerServiceRoutes(false);
class webproxysession extends hammerhead.Session {
    constructor() {
        super(["./local/upload/"], { allowMultipleWindows: false });
    }
    getIframePayloadScript() {
        return Promise.resolve("");
    }
    getAuthCredentials() {
        return {};
    }
    getPayloadScript() {
        return Promise.resolve("");
    }
    handleFileDownload() {
    }
    handleAttachment() {
    }
    handlePageError() {
    }
}
//////////////////////////////////////////////////
// HTTP Server
//////////////////////////////////////////////////
const server = https.createServer({
    key: fs.readFileSync("./local/ssl/key.txt", "utf-8"),
    cert: fs.readFileSync("./local/ssl/cert.txt", "utf-8"),
    noDelay: false,
    keepAlive: false,
    minVersion: "TLSv1.3",
    maxVersion: "TLSv1.3",
    maxHeaderSize: 32768,
    requestTimeout: 10000,
    rejectUnauthorized: true,
    joinDuplicateHeaders: true
}, void 0);
server.on("request", (req, res) => {
    const method = req.method;
    const headers = req.headers;
    const rawPath = req.url;
    const host = headers.host;
    if (method == null || rawPath == null || host == null || rawPath[0] !== "/") {
        res.writeHead(400, "", { "Content-Type": "text/plain" });
        res.end("400 Bad Request", "utf-8");
        return;
    }
    if (host === "x.linu.gq:9441" && (headers["user-agent"] || "").startsWith("Mozilla/5.0 ") && (headers["sec-fetch-site"] === "same-origin" || headers["sec-fetch-dest"] === "embed")) {
        webproxy._onRequest(req, res, webproxyinfo);
        return;
    }
    res.writeHead(404, "", { "Content-Type": "text/plain" });
    res.end("404 Not Found", "utf-8");
});
server.on("upgrade", (req, sock, head) => {
    const path = req.url;
    const host = req.headers.host;
    if (path == null || host == null || path[0] !== "/") {
        sock.end("Bad Request", "utf-8");
        return;
    }
    if (host === "x.linu.gq:9441")
        webproxy._onUpgradeRequest(req, sock, head, webproxyinfo);
    else
        sock.end("Forbidden", "utf-8");
});
server.on("error", (err) => {
    console.error("HTTP Server Error: ", err);
});
server.listen(9441, "0.0.0.0", 255, () => {
    let address = server.address() || "unknown address";
    if (typeof address !== "string")
        address = address.address + ":" + address.port;
    console.log("HTTP server started on " + address);
});
//////////////////////////////////////////////////
// Error Handlers
//////////////////////////////////////////////////
process.on("SIGHUP", handleSignal);
process.on("SIGINT", handleSignal);
process.on("SIGTERM", handleSignal);
process.on("SIGQUIT", handleSignal);
process.on("unhandledRejection", () => {
    // ignore
});

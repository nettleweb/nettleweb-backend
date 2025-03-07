import BG from "bgutils-js";
import http from "http";
import process from "process";
import { JSDOM } from "jsdom";
import { Session } from "youtubei.js";
let hash;
const dom = new JSDOM();
const server = http.createServer({
    noDelay: true,
    keepAlive: true,
    maxHeaderSize: 65536,
    requestTimeout: 2500,
    joinDuplicateHeaders: true
}, (req, res) => {
    if (req.url === "/" && req.method === "GET" && req.headers.host === "127.0.0.1:9412") {
        generatePoToken().then((token) => {
            res.writeHead(200, "", { "Content-Type": "text/plain" });
            res.end(token, "utf-8");
        }).catch((err) => {
            console.error("PoToken Error: Failed to generate poToken: ", err);
            res.writeHead(500, "", { "Content-Type": "text/plain" });
            res.end("500 Internal Server Error", "utf-8");
        });
    }
    else {
        res.writeHead(404, "", { "Content-Type": "text/plain" });
        res.end("404 Not Found", "utf-8");
    }
});
server.listen(9412, "127.0.0.1", 255, () => {
    let address = server.address() || "unknown address";
    if (typeof address !== "string")
        address = address.address + ":" + address.port;
    console.log("HTTP server started on " + address);
});
async function generatePoToken() {
    const window = Object.assign(global, { window: dom.window, document: dom.window.document });
    const session = await Session.create({ fetch: fetch, retrieve_player: false });
    const visitorData = session.context.client.visitorData;
    if (visitorData == null)
        throw new Error("Visitor data has not been set");
    const bgConfig = {
        fetch: fetch,
        globalObj: window,
        identifier: visitorData,
        requestKey: "O43z0dpjhgX20SCx4KAo",
        useYouTubeAPI: true
    };
    const challenge = await BG.Challenge.create(bgConfig, hash);
    if (challenge == null)
        throw new Error("Failed to parse challenge data");
    hash = challenge.interpreterHash;
    const script = challenge.interpreterJavascript.privateDoNotAccessOrElseSafeScriptWrappedValue;
    if (script != null && script.length > 0)
        new Function("window", "arguments", "globalThis", script).apply(window, [window, void 0, window]);
    return visitorData + "\0" + (await BG.PoToken.generate({
        program: challenge.program,
        bgConfig: bgConfig,
        globalName: challenge.globalName
    })).poToken;
}
function shutdown() {
    server.closeAllConnections();
    server.close((err) => {
        if (err != null)
            console.error(err);
        process.exit(0);
    });
}
process.on("SIGHUP", shutdown);
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
process.on("SIGQUIT", shutdown);
process.on("unhandledRejection", () => {
    // ignore
});

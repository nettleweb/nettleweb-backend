import BG from "bgutils-js";
import http from "http";
import Path from "path";
import process from "process";
import subprocess from "child_process";
import { JSDOM } from "jsdom";
import { Session } from "youtubei.js";
const { argv: args, stdin, stdout, stderr } = process;
args.splice(0, 2);
stdin.setEncoding("utf-8");
stdout.setDefaultEncoding("utf-8");
stderr.setDefaultEncoding("utf-8");
let hash;
const dom = new JSDOM();
const proxy = subprocess.spawn("java", [
    "-Xms256m",
    "-Xmx1024m",
    "-jar", Path.resolve("./res/YTProxy-0.1.0.jar"),
    "-host", "127.0.0.1",
    "-port", "8080",
    "-paddr", "http://127.0.0.1:9412"
], {
    cwd: "/",
    stdio: "pipe",
    shell: false,
    detached: false,
    killSignal: "SIGKILL",
    windowsHide: true
});
proxy.stdin.end();
proxy.stdout.pipe(stdout, { end: true });
proxy.stderr.pipe(stderr, { end: true });
proxy.on("exit", (code, signal) => {
    if (code !== 0)
        console.error("YTProxy process exited with error code: ", code, "Signal: ", signal);
});
proxy.on("disconnect", () => {
    console.warn("YTProxy process disconnected: ", proxy.pid);
});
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
function handleSignal() {
    proxy.kill(15);
    server.closeAllConnections();
    server.closeIdleConnections();
    server.close((err) => {
        if (err != null)
            console.error(err);
        if (proxy.exitCode == null)
            proxy.kill(9);
        process.exit(0);
    });
}
process.on("SIGHUP", handleSignal);
process.on("SIGINT", handleSignal);
process.on("SIGTERM", handleSignal);
process.on("SIGQUIT", handleSignal);
process.on("unhandledRejection", () => {
    // ignore
});

import fs from "fs";
import dns from "dns";
import Path from "path";
import https from "https";
import crypto from "crypto";
import worker from "worker_threads";
import process from "process";
import AsyncLock from "./AsyncLock.js";
import * as discord from "discord.js";
import { Server } from "socket.io";
import { getLlama } from "node-llama-cpp";
import { ClassicLevel } from "classic-level";
function sendHttpRequest(url, body, method, headers, signal) {
    const outgoing = https.request(url, {
        protocol: "https:",
        host: url.host,
        port: url.port,
        path: url.href.slice(url.origin.length),
        signal: signal,
        method: method,
        headers: headers,
        setHost: true,
        maxHeaderSize: 8192
    });
    body.pipe(outgoing, { end: true });
    return new Promise((resolve, reject) => {
        outgoing.on("response", (res) => resolve(res));
        outgoing.on("error", (err) => reject(err));
    });
}
function handleRequest(req, res) {
    const method = req.method;
    const headers = req.headers;
    const rawPath = req.url;
    const host = headers.host;
    if (method == null || rawPath == null || host == null) {
        res.writeHead(400, "", { "Content-Type": "text/plain" });
        res.end("400 Bad Request", "utf-8");
        return;
    }
    if (host === "gh.whitespider.dev") {
        const controller = new AbortController();
        req.on("error", (err) => controller.abort(err));
        res.on("error", (err) => controller.abort(err));
        res.on("close", () => controller.abort());
        delete headers["host"];
        const url = new URL("https://github.com" + rawPath);
        if (url.pathname === "/robots.txt") {
            res.writeHead(200, "", { "Content-Type": "text/plain" });
            if (method === "HEAD")
                res.end();
            else
                res.end("User-agent: *\nDisallow: /\n");
            return;
        }
        sendHttpRequest(url, req, method, headers, controller.signal).then((msg) => {
            const status = msg.statusCode || 200;
            const headers = msg.headers;
            if (status >= 200 && status < 300) {
                delete headers["x-frame-options"];
                delete headers["content-security-policy"];
                delete headers["access-control-allow-origin"];
                delete headers["access-control-allow-methods"];
                delete headers["access-control-allow-headers"];
                headers["Referrer-Policy"] = "no-referrer";
                headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(), accelerometer=(), display-capture=(), browsing-topics=(), screen-wake-lock=()";
                headers["Content-Security-Policy"] = "base-uri 'self'; sandbox allow-forms allow-modals allow-pointer-lock allow-popups allow-same-origin allow-scripts; upgrade-insecure-requests";
                res.writeHead(200, "", headers);
                if (method === "HEAD")
                    res.end();
                else
                    msg.pipe(res, { end: true });
            }
            else {
                const loc = headers.location || "";
                const smsg = msg.statusMessage || "";
                if (status >= 300 && status < 400 && loc.length > 0)
                    res.writeHead(status, smsg, { "Location": loc, "Content-Type": "text/plain" });
                else
                    res.writeHead(status, smsg, { "Content-Type": "text/plain" });
                if (method === "HEAD")
                    res.end();
                else if (smsg.length > 0)
                    res.end(status.toString(10) + " " + smsg, "utf-8");
                else
                    res.end(status.toString(10), "utf-8");
            }
        }).catch((err) => {
            console.error("HTTP relay request error", err);
            res.writeHead(500, "", { "Content-Type": "text/plain" });
            res.end("500 Internal Server Error", "utf-8");
        });
        return;
    }
    switch (method) {
        case "GET":
        case "HEAD":
            break;
        case "OPTIONS":
            res.writeHead(200, "", {
                "Allow": "GET, HEAD, OPTIONS"
            });
            res.end();
            return;
        default:
            res.writeHead(405, "", {
                "Allow": "GET, HEAD, OPTIONS",
                "Content-Type": "text/plain"
            });
            res.end("405 Method Not Allowed", "utf-8");
            return;
    }
    if (host.endsWith(".unbioctium.com"))
        res.writeHead(301, "", { "Content-Type": "text/plain", "Location": "https://unbioctium.com/" });
    else
        res.writeHead(301, "", { "Content-Type": "text/plain", "Location": "https://whitespider.dev/" });
    if (method === "HEAD")
        res.end();
    else
        res.end("301 Moved Permanently", "utf-8");
}
async function fetchJSON(url) {
    try {
        const res = await fetch(url, {
            method: "GET",
            headers: {
                "Accept": "application/json"
            }
        });
        return res.ok ? await res.json() : null;
    }
    catch (err) {
        console.error(err);
        return null;
    }
}
async function fetchBuffer(url) {
    try {
        const res = await fetch(url, {
            method: "GET",
            headers: {
                "Accept": "application/json"
            }
        });
        return res.ok ? await res.arrayBuffer() : null;
    }
    catch (err) {
        console.error(err);
        return null;
    }
}
async function handleLogin(token) {
    if (typeof token !== "string" || token.length === 0)
        throw new Error("Invalid token");
    const user = await fetchJSON("https://www.googleapis.com/oauth2/v1/userinfo?alt=json&access_token=" + encodeURIComponent(token));
    if (user == null)
        throw new Error("Failed to retrieve user data.");
    const email = user.email;
    if (typeof email !== "string")
        throw new Error("Failed to retrieve user email.");
    if (!user.verified_email)
        throw new Error("The account does not have a verified email.");
    let uid = await emailDB.get(email);
    if (uid != null)
        return (await userDB.get(uid)).secrets;
    // generate uid
    uid = Date.now().toString(36);
    // generate username
    let id;
    {
        const i = email.indexOf("@", 4);
        if (i >= 4)
            id = email.slice(0, i);
        else
            id = "User" + Date.now().toString(16);
        while ((await idDB.get(id)) != null)
            id += Math.floor(Math.random() * 36).toString(36);
    }
    // generate account access token
    let secrets = "";
    for (const n of crypto.getRandomValues(new Uint8Array(new ArrayBuffer(1024), 0, 1024)))
        secrets += n.toString(16).padStart(2, "0");
    // write account data to database
    await idDB.put(id, uid);
    await emailDB.put(email, uid);
    await secretsDB.put(secrets, uid);
    await userDB.put(uid, {
        id: id,
        uid: uid,
        vip: null,
        name: user.name || "",
        email: email,
        secrets: secrets,
        password: null
    });
    // save user avatar
    {
        const buf = await fetchBuffer(user.picture);
        if (buf != null) {
            fs.writeFileSync("./local/avatar/" + uid + ".jpg", Buffer.from(buf), {
                mode: 0o600,
                flush: true
            });
        }
    }
    return secrets;
}
async function handleLogin2(user, pass) {
    if (typeof user !== "string" || (user = user.trim().toLowerCase()).length < 4 || user.length > 20 || !/^[\-a-z0-9]+$/.test(user))
        throw new Error("Invalid user ID");
    if (typeof pass !== "string" || pass.length < 8 || pass.length > 30)
        throw new Error("Invalid password");
    const uid = await idDB.get(user);
    if (uid == null)
        throw new Error("User does not exist: " + user);
    const info = await userDB.get(uid);
    if (info == null)
        throw new Error("Internal database error.");
    {
        const pw = info.password;
        if (pw == null || pw !== pass)
            throw new Error("Incorrect password.");
    }
    return info.secrets;
}
async function handleRegister(user, pass) {
    if (typeof user !== "string" || (user = user.trim().toLowerCase()).length < 4 || user.length > 20 || !/^[\-a-z0-9]+$/.test(user))
        throw new Error("Invalid user ID");
    if (typeof pass !== "string" || pass.length < 8 || pass.length > 30)
        throw new Error("Invalid password");
    // if (typeof email !== "string" || email.length < 6 || email.length > 320 || !/(?:[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*|"(?:[\x01-\x08\x0b\x0c\x0e-\x1f\x21\x23-\x5b\x5d-\x7f]|\\[\x01-\x09\x0b\x0c\x0e-\x7f])*")@(?:(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?|\[(?:(?:(2(5[0-5]|[0-4][0-9])|1[0-9][0-9]|[1-9]?[0-9]))\.){3}(?:(2(5[0-5]|[0-4][0-9])|1[0-9][0-9]|[1-9]?[0-9])|[a-z0-9-]*[a-z0-9]:(?:[\x01-\x08\x0b\x0c\x0e-\x1f\x21-\x5a\x53-\x7f]|\\[\x01-\x09\x0b\x0c\x0e-\x7f])+)\])/.test(email))
    // 	throw new Error("Invalid email");
    // check for user existance
    let uid = await idDB.get(user);
    if (uid != null)
        throw new Error("User already exists: " + user);
    // generate uid
    uid = Date.now().toString(10);
    // generate account access token
    let secrets = "";
    for (const n of crypto.getRandomValues(new Uint8Array(new ArrayBuffer(1024), 0, 1024)))
        secrets += n.toString(16).padStart(2, "0");
    // write account data to database
    await idDB.put(user, uid);
    await secretsDB.put(secrets, uid);
    await userDB.put(uid, {
        id: user,
        uid: uid,
        vip: null,
        name: "",
        email: "",
        secrets: secrets,
        password: pass
    });
    return secrets;
}
async function handleValidate(secrets) {
    if (typeof secrets === "string" && secrets.length === 2048) {
        return (await secretsDB.get(secrets)) != null;
    }
    return false;
}
async function handleUserInfo(uid) {
    if (typeof uid !== "string" || uid.length === 0 || uid.length > 100)
        throw new Error("Invalid UID");
    const info = await userDB.get(uid);
    if (info == null)
        throw new Error("No matching users found: " + uid);
    const avatar = "./local/avatar/" + uid + ".jpg";
    return {
        id: info.id,
        uid: info.uid,
        vip: info.vip,
        avatar: fs.existsSync(avatar) ? fs.readFileSync(avatar) : defaultAvatar
    };
}
async function handleUserData(secrets) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    const uid = await secretsDB.get(secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const info = await userDB.get(uid);
    if (info == null)
        throw new Error("Internal database error");
    const avatar = "./local/avatar/" + uid + ".jpg";
    return {
        id: info.id,
        uid: info.uid,
        vip: info.vip,
        name: info.name,
        email: info.email,
        avatar: fs.existsSync(avatar) ? fs.readFileSync(avatar) : defaultAvatar
    };
}
async function handleChangeId(secrets, newId) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof newId !== "string" || (newId = newId.trim().toLowerCase()).length < 4 || newId.length > 20 || !/^[\-a-z0-9]+$/.test(newId))
        throw new Error("Invalid new ID");
    const uid = await secretsDB.get(secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    if ((await idDB.get(newId)) != null)
        throw new Error("User already exists: " + user);
    const info = await userDB.get(uid);
    if (info == null)
        throw new Error("Internal database error");
    await idDB.del(info.id);
    await idDB.put(newId, uid);
    info.id = newId;
    await userDB.put(uid, info);
}
async function handleChangeAvatar(secrets, img) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (!ArrayBuffer.isView(img) || img.byteLength < 1 || img.byteLength > 2097152)
        throw new Error("Invalid image data");
    const uid = await secretsDB.get(secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    fs.writeFileSync("./local/avatar/" + uid + ".jpg", img, {
        mode: 0o700,
        flush: true
    });
}
async function handleChangePassword(secrets, curPass, newPass) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof curPass !== "string" || curPass.length < 8 || curPass.length > 30)
        throw new Error("Invalid password");
    if (typeof newPass !== "string" || newPass.length < 8 || newPass.length > 30)
        throw new Error("Invalid password");
    const uid = await secretsDB.get(secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const info = await userDB.get(uid);
    if (info == null)
        throw new Error("Internal database error");
    {
        const p = info.password;
        if ((p == null && curPass !== "CHANGEME!") || (p != null && curPass !== p))
            throw new Error("Incorrect current password");
        info.password = newPass;
    }
    await userDB.put(uid, info);
}
async function handleRequestMessages(chId, bef, aft) {
    if (typeof chId !== "string" || chId.length === 0)
        throw new Error("Invalid channel ID");
    const channel = await client.channels.fetch(chId, {
        cache: true,
        force: true,
        allowUnknownGuild: false
    });
    if (channel == null)
        throw new Error("Failed to resolve channel: " + chId);
    switch (channel.type) {
        case discord.ChannelType.GuildText:
        case discord.ChannelType.PublicThread:
        case discord.ChannelType.PrivateThread:
            break;
        default:
            throw new Error("Unsupported channel type: " + channel.type);
    }
    const messages = [];
    for (const msg of (await channel.messages.fetch({
        before: bef,
        after: aft,
        limit: 20,
        cache: true
    })).values()) {
        const text = msg.content.trim();
        const msgId = msg.id;
        const author = msg.author;
        const files = [];
        for (const f of msg.attachments.values()) {
            files.push({
                type: f.contentType || "application/octet-stream",
                name: f.name,
                url: f.url
            });
        }
        if (author.id === user.id) {
            const uid = await msgDB.get(msgId);
            if (uid != null) {
                const { id, vip, avatar } = await handleUserInfo(uid);
                messages.push({
                    id: msgId,
                    msg: text.slice(text.indexOf("\n") + 1),
                    vip: vip,
                    uid: uid,
                    user: id,
                    icon: avatar,
                    files: files
                });
            }
        }
        else {
            messages.push({
                id: msgId,
                msg: text,
                user: author.username,
                icon: author.avatarURL({
                    size: 64,
                    extension: "jpg",
                    forceStatic: true
                }) || "/res/user.svg",
                files: files
            });
        }
    }
    return messages;
}
async function handlePostFileMessage(secrets, chId, files) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof chId !== "string" || chId.length === 0)
        throw new Error("Invalid channel ID");
    if (!Array.isArray(files) || files.length < 1 || files.length > 10)
        throw new Error("Invalid attachment data");
    const uid = await secretsDB.get(secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const info = await userDB.get(uid);
    if (info == null)
        throw new Error("Internal database error");
    const channel = await client.channels.fetch(chId, {
        cache: true,
        force: true,
        allowUnknownGuild: false
    });
    if (channel == null)
        throw new Error("Failed to resolve channel: " + chId);
    if (channel.type !== discord.ChannelType.GuildText || !channel.nsfw)
        throw new Error("Invalid channel for posting files.");
    const msg = await channel.send({
        files: files,
        content: "",
        allowedMentions: {
            parse: [],
            roles: [],
            users: []
        }
    });
    const msgId = msg.id;
    const avatar = "./local/avatar/" + uid + ".jpg";
    const avatarBuf = fs.existsSync(avatar) ? fs.readFileSync(avatar) : defaultAvatar;
    {
        files.length = 0;
        for (const f of msg.attachments.values()) {
            files.push({
                type: f.contentType || "application/octet-stream",
                name: f.name,
                url: f.url
            });
        }
    }
    {
        const { id, vip } = info;
        for (const socket of chatSockets) {
            socket.emit("msg", chId, {
                id: msgId,
                msg: "",
                uid: uid,
                vip: vip,
                user: id,
                icon: avatarBuf,
                files: files
            });
        }
    }
    await msgDB.put(msgId, uid);
}
async function handlePostMessage(secrets, chId, text) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof chId !== "string" || chId.length === 0)
        throw new Error("Invalid channel ID");
    if (typeof text !== "string" || ((text = text.trim())).length === 0)
        throw new Error("Invalid message");
    const uid = await secretsDB.get(secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const info = await userDB.get(uid);
    if (info == null)
        throw new Error("Internal database error");
    const channel = await client.channels.fetch(chId, {
        cache: true,
        force: true,
        allowUnknownGuild: false
    });
    if (channel == null)
        throw new Error("Failed to resolve channel: " + chId);
    switch (channel.type) {
        case discord.ChannelType.GuildText:
        case discord.ChannelType.PublicThread:
        case discord.ChannelType.PrivateThread:
            break;
        default:
            throw new Error("Unsupported channel type: " + channel.type);
    }
    const msgId = (await channel.send({
        content: "**" + user + ":**\n" + text,
        allowedMentions: {
            parse: [],
            roles: [],
            users: []
        }
    })).id;
    const avatar = "./local/avatar/" + uid + ".jpg";
    const avatarBuf = fs.existsSync(avatar) ? fs.readFileSync(avatar) : defaultAvatar;
    {
        const { id, vip } = info;
        for (const socket of chatSockets) {
            socket.emit("msg", chId, {
                id: msgId,
                msg: "",
                uid: uid,
                vip: vip,
                user: id,
                icon: avatarBuf,
                files: []
            });
        }
    }
    await msgDB.put(msgId, uid);
}
async function handleUploadGame(secrets, name, type, tags, desc, buffer) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof name !== "string" || (name = name.trim()).length < 1 || name.length > 256)
        throw new Error("Invalid game name");
    if (typeof tags !== "string" || (tags = tags.toLowerCase().trim()).length > 300)
        throw new Error("Invalid game labels");
    if (typeof desc !== "string" || (desc = desc.trim()).length > 5000)
        throw new Error("Invalid game description");
    if (!ArrayBuffer.isView(buffer) || buffer.byteLength < 1 || buffer.byteLength > 26214400)
        throw new Error("Invalid game file buffer");
    const uid = await secretsDB.get(secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    let ext;
    switch (type) {
        case "html5":
            ext = ".zip";
            break;
        case "flash":
            ext = ".swf";
            break;
        case "dos":
            ext = ".jsdos";
            break;
        default:
            throw new Error("Invalid game type");
    }
    const file = Path.join("/games/", type, name.toLowerCase().replace(/[^0-9a-z\-]/g, (ch) => {
        switch (ch) {
            case "-":
            case " ":
            case "\t":
            case "\n":
                return "-";
            default:
                return "";
        }
    }) + ext);
    {
        const absFile = Path.join("./local/", file);
        if (fs.existsSync(absFile))
            throw new Error("Game already exists on the server");
        // do not use sync here, this could increase server latency
        await fs.promises.writeFile(absFile, buffer, {
            mode: 0o600,
        });
        const list = JSON.parse(fs.readFileSync("./local/games/index.json", "utf-8"));
        list.push({
            name: name,
            type: type,
            tags: tags,
            desc: desc,
            file: file,
            date: Date.now(),
            user: uid
        });
        fs.writeFileSync("./local/games/index.json", JSON.stringify(list, void 0, "\t"), {
            mode: 0o600,
            flush: true,
            encoding: "utf-8"
        });
    }
}
function handleGetCount() {
    return JSON.parse(fs.readFileSync("./local/count.txt", "utf-8"));
}
function handleCount(id) {
    if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1640995200000 || id > Date.now())
        throw new Error("Invalid entry ID");
    const data = JSON.parse(fs.readFileSync("./local/count.txt", "utf-8"));
    id = id.toString(36);
    data[id] = (data[id] || 0) + 1;
    fs.writeFileSync("./local/count.txt", JSON.stringify(data, void 0, "\t"), {
        mode: 0o600,
        flush: true,
        encoding: "utf-8"
    });
}
async function handleFetch(path, data) {
    switch (path) {
        case 0 /* SIOPath.login */:
            return await handleLogin(data);
        case 10 /* SIOPath.login2 */:
            return await handleLogin2(data[0], data[1]);
        case 11 /* SIOPath.register */:
            return await handleRegister(data[0], data[1]);
        case 16 /* SIOPath.validate */:
            return await handleValidate(data);
        case 1 /* SIOPath.userinfo */:
            return await handleUserInfo(data);
        case 2 /* SIOPath.userdata */:
            return await handleUserData(data);
        case 3 /* SIOPath.changeid */:
            return await handleChangeId(data[0], data[1]);
        case 4 /* SIOPath.changeavatar */:
            return await handleChangeAvatar(data[0], data[1]);
        case 9 /* SIOPath.changePassword */:
            return await handleChangePassword(data[0], data[1], data[2]);
        case 7 /* SIOPath.requestmessages */:
            return await handleRequestMessages(data[0], data[1], data[2]);
        case 12 /* SIOPath.postFileMessage */:
            return await handlePostFileMessage(data[0], data[1], data[2]);
        case 8 /* SIOPath.postmessage */:
            return await handlePostMessage(data[0], data[1], data[2]);
        case 13 /* SIOPath.uploadGame */:
            return await handleUploadGame(data[0], data[1], data[2], data[3], data[4], data[5]);
        case 15 /* SIOPath.getCount */:
            return handleGetCount();
        case 14 /* SIOPath.count */:
            return handleCount(data);
        default:
            throw new Error("Invalid path: " + path);
    }
}
async function handleSignal(signal) {
    await gpuLock;
    gpuLock.lock();
    stderr.write("Received signal: " + signal + "\n");
    stderr.write("Stopping services...");
    httpServer.closeAllConnections();
    await httpServer[Symbol.asyncDispose]();
    await idDB.close();
    await msgDB.close();
    await emailDB.close();
    await secretsDB.close();
    await client.destroy();
    await userDB.close();
    process.exit(0);
}
function requestCB(req, res) {
    try {
        handleRequest(req, res);
    }
    catch (err) {
        console.error(err);
        res.writeHead(500, "", { "Content-Type": "text/plain" });
        res.end("500 Internal Server Error", "utf-8");
    }
}
function upgradeCB(req, socket, head) {
    const path = req.url;
    if (path == null || !path.startsWith("/_api_/"))
        socket.end("Forbidden", "utf-8");
}
function errorCB(err) {
    console.error(err);
}
////////////////////////////////////////////////////////////
// INIT
////////////////////////////////////////////////////////////
const { env, stdin, stdout, stderr } = process;
stdin.setEncoding("utf-8");
stdin.setDefaultEncoding("utf-8");
stdout.setEncoding("utf-8");
stdout.setDefaultEncoding("utf-8");
stderr.setEncoding("utf-8");
stderr.setDefaultEncoding("utf-8");
for (const k of Object.getOwnPropertyNames(Object.setPrototypeOf(env, null)))
    delete env[k];
env["HOME"] = "/tmp/__tmp_" + Date.now().toString(36);
env["PATH"] = "/sbin:/bin";
env["LANG"] = "C.UTF-8";
env["LC_ALL"] = "C.UTF-8";
process.chdir(Path.dirname(import.meta.dirname));
process.on("unhandledRejection", () => {
    // ignore
});
process.on("uncaughtException", (error, origin) => {
    stderr.write("Uncaught error: " + origin + "\n");
    console.error(error);
});
dns.setDefaultResultOrder("ipv4first");
dns.setServers(["1.1.1.1", "1.0.0.1"]);
dns.promises.setDefaultResultOrder("ipv4first");
dns.promises.setServers(["1.1.1.1", "1.0.0.1"]);
fs.rmSync("./local/sessions", { force: true, recursive: true });
fs.mkdirSync("./local/games", { mode: 0o700, recursive: true });
fs.mkdirSync("./local/avatar", { mode: 0o700, recursive: true });
fs.mkdirSync("./local/chrome", { mode: 0o700, recursive: true });
fs.mkdirSync("./local/models", { mode: 0o700, recursive: true });
fs.mkdirSync("./local/sessions", { mode: 0o700, recursive: true });
//////////////////////////////////////////////////
// Pre-init files
//////////////////////////////////////////////////
// const transport = nodemailer.createTransport({
// 	host: "smtp.gmail.com",
// 	port: 465,
// 	secure: true,
// 	service: "Gmail",
// 	auth: {
// 		type: "login",
// 		user: "noreply7154de0e@gmail.com",
// 		pass: "zhuk cpqv fmuu yjtu",
// 	}
// });
const defaultAvatar = fs.readFileSync("./res/user.png");
//////////////////////////////////////////////////
// User Database
//////////////////////////////////////////////////
const userDB = new ClassicLevel("./local/users/secrets/", {
    keyEncoding: "utf8",
    valueEncoding: "json",
    errorIfExists: false,
    createIfMissing: true
});
await userDB.open({
    cacheSize: 8388608,
    maxFileSize: 1048576,
    maxOpenFiles: 500,
    multithreading: false,
    writeBufferSize: 2097152
});
const idDB = userDB.sublevel("!_id_!", {
    separator: "\n",
    keyEncoding: "utf8",
    valueEncoding: "utf8"
});
const msgDB = userDB.sublevel("!_ms_!", {
    separator: "\n",
    keyEncoding: "utf8",
    valueEncoding: "utf8"
});
const emailDB = userDB.sublevel("!_em_!", {
    separator: "\n",
    keyEncoding: "utf8",
    valueEncoding: "utf8"
});
const secretsDB = userDB.sublevel("!_sc_!", {
    separator: "\n",
    keyEncoding: "utf8",
    valueEncoding: "utf8"
});
await idDB.open({
    passive: false,
    errorIfExists: false,
    createIfMissing: true
});
await msgDB.open({
    passive: false,
    errorIfExists: false,
    createIfMissing: true
});
await emailDB.open({
    passive: false,
    errorIfExists: false,
    createIfMissing: true
});
await secretsDB.open({
    passive: false,
    errorIfExists: false,
    createIfMissing: true
});
//////////////////////////////////////////////////
// GPU Worker
//////////////////////////////////////////////////
const gpuLock = new AsyncLock();
const llama = await getLlama({
    gpu: "cuda",
    build: "auto",
    usePrebuiltBinaries: false,
    existingPrebuiltBinaryMustMatchBuildOptions: true
});
const model = await llama.loadModel({
    useMmap: false,
    useMlock: false,
    modelPath: "./local/models/Nous-Hermes-2-Mistral-7B-DPO.Q4_0.gguf",
    gpuLayers: 32
});
const bos = model.tokens.bosString || "<|im_start|>";
const eos = model.tokens.eosString || "<|im_end|>";
//////////////////////////////////////////////////
// Discord Bot
//////////////////////////////////////////////////
const client = new discord.Client({
    intents: 33280,
    closeTimeout: 2000,
    failIfNotExists: true,
    waitGuildTimeout: 5000
});
await client.login(fs.readFileSync("./local/token.txt", "utf-8"));
await new Promise((resolve) => {
    client.once("ready", resolve);
});
const user = client.user;
try {
    await user.setBanner("./res/banner.png");
    await user.setAvatar("./res/logo512.png");
    await user.setUsername("WhiteSpider\ud83d\udc8e");
}
catch (err) {
}
user.setPresence({
    afk: true,
    status: "idle",
    shardId: 0,
    activities: [
        {
            url: "https://whitespider.dev/",
            name: "Loading...",
            type: discord.ActivityType.Custom,
            state: "Online",
        }
    ]
});
console.log("Logged in as " + user.tag);
const chatSockets = [];
client.on("messageCreate", async (msg) => {
    const text = msg.content.trim();
    const msgId = msg.id;
    const author = msg.author;
    const channel = msg.channelId;
    const files = [];
    for (const f of msg.attachments.values()) {
        files.push({
            type: f.contentType || "application/octet-stream",
            name: f.name,
            url: f.url
        });
    }
    if (author.id === user.id) {
        const uid = await msgDB.get(msgId);
        if (uid != null) {
            const { id, vip, avatar } = await handleUserInfo(uid);
            const content = text.slice(text.indexOf("\n", 1) + 1);
            for (const socket of chatSockets) {
                socket.emit("msg", channel, {
                    id: msgId,
                    msg: content,
                    uid: uid,
                    vip: vip,
                    user: id,
                    icon: avatar,
                    files: files
                });
            }
        }
    }
    else {
        const user = author.username;
        const icon = author.avatarURL({
            size: 64,
            extension: "jpg",
            forceStatic: true
        }) || "/res/user.svg";
        for (const socket of chatSockets) {
            socket.emit("msg", channel, {
                id: msgId,
                msg: text,
                user: user,
                icon: icon,
                files: files
            });
        }
    }
});
client.on("messageDelete", (msg) => {
    const msgId = msg.id;
    const channel = msg.channelId;
    for (const socket of chatSockets)
        socket.emit("msgdel", channel, msgId);
});
client.on("messageUpdate", (omsg, nmsg) => {
    const text = (nmsg.content || "").trim();
    const msgId = omsg.id;
    const channel = omsg.channelId;
    for (const socket of chatSockets)
        socket.emit("msgupd", channel, msgId, text);
});
//////////////////////////////////////////////////
// HTTP Server
//////////////////////////////////////////////////
const httpServer = https.createServer({
    key: fs.readFileSync("./local/ssl/key.txt", "utf-8"),
    cert: fs.readFileSync("./local/ssl/cert.txt", "utf-8"),
    noDelay: true,
    keepAlive: false,
    maxHeaderSize: 8192,
    requestTimeout: 15000,
}, void 0);
httpServer.listen(443, "0.0.0.0", 255, () => {
    let address = httpServer.address() || "unknown address";
    if (typeof address !== "string")
        address = address.address + ":" + address.port;
    console.log("HTTP server started on " + address);
});
httpServer.on("request", requestCB);
httpServer.on("upgrade", upgradeCB);
httpServer.on("error", errorCB);
//////////////////////////////////////////////////
// socket.io
//////////////////////////////////////////////////
const io = new Server(httpServer, {
    path: "/_api_/",
    cors: {
        origin: true,
        maxAge: 7200,
        methods: ["GET", "HEAD"],
        credentials: false
    },
    pingTimeout: 10000,
    pingInterval: 15000,
    connectTimeout: 20000,
    upgradeTimeout: 10000,
    httpCompression: true,
    perMessageDeflate: true,
    maxHttpBufferSize: 28000000,
    destroyUpgrade: true,
    destroyUpgradeTimeout: 1000,
    cleanupEmptyChildNamespaces: true
});
io.on("connection", (socket) => {
    let endSession;
    socket.on("error", (err) => {
        console.error("socket error: ", err);
        socket.disconnect(true);
        if (endSession != null)
            endSession();
    });
    socket.on("end_session", () => {
        if (endSession != null)
            endSession();
    });
    socket.on("disconnect", () => {
        socket.disconnect(true);
        if (endSession != null)
            endSession();
    });
    socket.on("ns", (options) => {
        if (endSession != null || options == null || typeof options !== "object") {
            socket.disconnect(true);
            return;
        }
        const { width, height, touch } = options;
        if (typeof width !== "number" || typeof height !== "number" || typeof touch !== "boolean") {
            socket.disconnect(true);
            return;
        }
        const landscape = width > height;
        const dataDir = "./local/sessions/" + Date.now().toString(16);
        fs.cpSync("./local/chrome/data", dataDir, {
            force: true,
            recursive: true,
            errorOnExist: true
        });
        const thread = new worker.Worker(Path.join(import.meta.dirname, "worker.unbl.js"), {
            name: "Handler",
            stdin: false,
            stdout: false,
            stderr: false,
            workerData: {
                touch: touch,
                width: Math.max(Math.min(width, landscape ? 1280 : 720), 300),
                height: Math.max(Math.min(height, landscape ? 720 : 1280), 300),
                dataDir: dataDir,
                landscape: landscape
            }
        });
        const callback = (...args) => {
            thread.postMessage(args);
        };
        const es = endSession = () => {
            endSession = null;
            socket.offAny(callback);
            thread.removeAllListeners();
            thread.postMessage(["stop"]);
        };
        socket.onAny(callback);
        thread.on("message", (args) => {
            socket.emit(...args);
        });
        thread.on("error", (err) => {
            console.error("Worker Error: ", err);
            if (endSession === es) {
                endSession = null;
                socket.offAny(callback);
                thread.removeAllListeners();
            }
            if (fs.existsSync(dataDir)) {
                fs.rmSync(dataDir, {
                    force: true,
                    recursive: true
                });
            }
        });
        thread.on("exit", () => {
            if (endSession === es) {
                socket.offAny(callback);
                thread.removeAllListeners();
            }
            if (fs.existsSync(dataDir)) {
                fs.rmSync(dataDir, {
                    force: true,
                    recursive: true
                });
            }
        });
    });
    socket.on("ncs", () => {
        if (endSession != null) {
            socket.disconnect(true);
            return;
        }
        endSession = () => {
            const i = chatSockets.indexOf(socket);
            if (i >= 0)
                chatSockets.splice(i, 1);
            endSession = null;
        };
        chatSockets.push(socket);
    });
    socket.on("fetch", (id, path, data) => {
        if (typeof id !== "string" || typeof path !== "number") {
            socket.disconnect(true);
            return;
        }
        handleFetch(path, data)
            .then((data) => {
            socket.emit("res", id, data);
        }).catch((err) => {
            console.error(err);
            socket.emit("res", id, void 0, String(err));
        });
    });
    socket.on("gptreq", async (messages) => {
        if (endSession != null || !Array.isArray(messages)) {
            socket.disconnect(true);
            return;
        }
        try {
            let prompt = "";
            for (const e of messages) {
                if (typeof e !== "object")
                    throw new Error("Message entry must be an object.");
                const { role, text } = e;
                if (typeof text !== "string")
                    throw new Error("Invalid message text: " + text);
                switch (role) {
                    case "u":
                        prompt += bos + "user\n" + text + eos + "\n";
                        break;
                    case "a":
                        prompt += bos + "assistant\n" + text + eos + "\n";
                        break;
                    default:
                        throw new Error("Invalid message role: " + role);
                }
            }
            {
                const length = prompt.length;
                if (length === 0)
                    throw new Error("Message must not be empty.");
                if (length > 65536) {
                    const i = prompt.indexOf(eos + "\n", length - 65536);
                    prompt = i >= 0 ? prompt.slice(i + 11, length) : "";
                }
                prompt += bos + "assistant\n";
            }
            const controller = new AbortController();
            const signal = controller.signal;
            endSession = () => controller.abort();
            await gpuLock;
            gpuLock.lock();
            signal.throwIfAborted();
            const context = await model.createContext({
                seed: 0,
                threads: 4,
                sequences: 1,
                batchSize: 128,
                contextSize: 2048,
                createSignal: signal
            });
            const sequence = context.getSequence({
                contextShift: {
                    size: 8192,
                    strategy: "eraseBeginning"
                }
            });
            const tokens = [];
            for await (const token of sequence.evaluate(model.tokenize(prompt, true), {
                minP: 0,
                topK: 40,
                topP: 0.4,
                temperature: 0.8,
                evaluationPriority: 5
            })) {
                signal.throwIfAborted();
                tokens.push(token);
                socket.emit("gptres", model.detokenize(tokens));
            }
            sequence.dispose();
            await context.dispose();
            socket.emit("gptend");
        }
        catch (err) {
            console.error(err);
            socket.emit("gpterr", String(err));
        }
        gpuLock.unlock();
        endSession = null;
    });
    // socket.on("netreq", async (id: string, url: string | URL, method: string, headers: any) => {
    // 	if (typeof url !== "string" || typeof method !== "string" || headers == null || typeof headers !== "object") {
    // 		socket.disconnect(true);
    // 		return;
    // 	}
    // 	const controller = new AbortController();
    // 	const signal = controller.signal;
    // 	const disCb = () => controller.abort();
    // 	socket.on("disconnect", disCb);
    // 	let outgoing: http.ClientRequest;
    // 	switch ((url = new URL(url)).protocol) {
    // 		case "http:":
    // 			outgoing = http.request({
    // 				protocol: "http:",
    // 				host: url.host,
    // 				port: url.port,
    // 				path: url.href.slice(url.origin.length),
    // 				signal: signal,
    // 				method: method,
    // 				headers: headers,
    // 				setHost: true
    // 			});
    // 			break;
    // 		case "https:":
    // 			outgoing = https.request({
    // 				signal: signal,
    // 				method: method,
    // 				headers: headers,
    // 				setHost: true
    // 			});
    // 			break;
    // 		default:
    // 			throw new Error("Unsupport URL protocol: " + url.protocol);
    // 	}
    // 	{
    // 		const dataCb = (msgId: string, data: ArrayBufferView) => {
    // 			if (msgId === id)
    // 				outgoing.write(data);
    // 		};
    // 		const endCb = (msgId: string) => {
    // 			if (msgId === id) {
    // 				socket.off("data", dataCb);
    // 				socket.off("end", endCb);
    // 				outgoing.end();
    // 			}
    // 		};
    // 		socket.on("data", dataCb);
    // 		socket.on("end", endCb);
    // 	}
    // 	outgoing.on("response", (res) => {
    // 		socket.off("disconnect", disCb);
    // 		const headers: Record<string, any> = res.headers;
    // 		for (const k of Object.keys(headers)) {
    // 			const v = headers[k];
    // 			if (typeof v === "string")
    // 				headers[k] = [v];
    // 		}
    // 		socket.emit("head", id, res.statusCode || 200, res.statusMessage || "", headers);
    // 		const abortCb = (msgId: string) => {
    // 			if (msgId === id) {
    // 				res.removeAllListeners();
    // 				res.destroy();
    // 				socket.off("abort", abortCb);
    // 				controller.abort();
    // 			}
    // 		};
    // 		socket.on("abort", abortCb);
    // 		socket.on("disconnect", abortCb);
    // 		res.on("error", (err) => {
    // 			socket.off("disconnect", abortCb);
    // 			socket.off("abort", abortCb);
    // 			res.removeAllListeners();
    // 			res.destroy();
    // 			console.error("Response read error: ", err);
    // 			socket.emit("err", id, String(err));
    // 		});
    // 		res.on("data", (data) => {
    // 			socket.emit("data", id, data);
    // 		});
    // 		res.on("end", () => {
    // 			res.removeAllListeners();
    // 			res.destroy();
    // 			socket.off("disconnect", abortCb);
    // 			socket.off("abort", abortCb);
    // 			socket.emit("end", id);
    // 		});
    // 	});
    // 	outgoing.on("upgrade", (res, dup, head) => {
    // 		res.destroy();
    // 		dup.destroy();
    // 		socket.emit("err", id, "Invalid remote response");
    // 	});
    // 	outgoing.on("error", (err) => {
    // 		console.error("Network request error: ", err);
    // 		socket.emit("err", id, String(err));
    // 	});
    // });
});
process.on("SIGHUP", handleSignal);
process.on("SIGINT", handleSignal);
process.on("SIGTERM", handleSignal);
process.on("SIGQUIT", handleSignal);

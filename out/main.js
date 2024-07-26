import fs from "fs";
import dns from "dns";
import Path from "path";
import https from "https";
import crypto from "crypto";
import worker from "worker_threads";
import process from "process";
import AsyncLock from "./AsyncLock.js";
import * as discord from "discord.js";
import * as nodemailer from "nodemailer";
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
        maxHeaderSize: 32768
    });
    body.pipe(outgoing, { end: true });
    return new Promise((resolve, reject) => {
        outgoing.on("response", (res) => resolve(res));
        outgoing.on("error", (err) => reject(err));
    });
}
function unsafeHeaders(headers) {
    const ip = headers["cf-connecting-ipv6"] || headers["cf-connecting-ip"];
    if (typeof ip !== "string" || ip.length < 2)
        return true;
    if (ip.indexOf(".", 1) > 1) { // ipv4
        const parts = ip.split(".", 4).map(BigInt);
        const num = ((parts[0] & 0xffn) << 24n) +
            ((parts[1] & 0xffn) << 16n) +
            ((parts[2] & 0xffn) << 8n) +
            (parts[3] & 0xffn);
        for (const [i1, i2] of ipv4asn) {
            if (num >= i1 && num <= i2) {
                console.log("Rejected: " + ip + "; " + num);
                return true;
            }
        }
    }
    else {
        const parts = ip.split(":", 8);
        {
            const i = parts.indexOf("");
            if (i >= 0) {
                while (parts.length < 8)
                    parts.splice(i, 0, "");
            }
        }
        for (let i = 0; i < 8; i++)
            parts[i] = BigInt(parseInt(parts[i], 16) || 0);
        const num = ((parts[0] & 0xffffn) << 112n) +
            ((parts[1] & 0xffffn) << 96n) +
            ((parts[2] & 0xffffn) << 80n) +
            ((parts[3] & 0xffffn) << 64n) +
            ((parts[4] & 0xffffn) << 48n) +
            ((parts[5] & 0xffffn) << 32n) +
            ((parts[6] & 0xffffn) << 16n) +
            (parts[7] & 0xffffn);
        for (const [i1, i2] of ipv6asn) {
            if (num >= i1 && num <= i2) {
                console.log("Rejected: " + ip + "; " + num);
                return true;
            }
        }
    }
    return false;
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
    const __gotoGhProxy = () => {
        const url = new URL(rawPath, "https://github.com/");
        switch (url.pathname) {
            case "/robots.txt":
                res.writeHead(200, "", { "Content-Type": "text/plain" });
                res.end("User-agent: *\nDisallow: \n\n", "utf-8");
                return;
            case "/favicon.ico":
                res.writeHead(200, "", { "Content-Type": "image/x-icon" });
                res.end(favicon, "utf-8");
                return;
            default:
                break;
        }
        const controller = new AbortController();
        req.on("error", (err) => controller.abort(err));
        res.on("error", (err) => controller.abort(err));
        res.on("close", () => controller.abort());
        for (const k of Object.keys(headers)) {
            if (k.startsWith("sec-") || k.startsWith("cf-"))
                delete headers[k];
        }
        delete headers["host"];
        delete headers["referer"];
        delete headers["user-agent"];
        sendHttpRequest(url, req, method, headers, controller.signal).then((msg) => {
            const status = msg.statusCode || 200;
            const headers = msg.headers;
            if (status >= 200 && status < 300) {
                delete headers["referrer-policy"];
                delete headers["x-frame-options"];
                delete headers["permissions-policy"];
                delete headers["content-security-policy"];
                delete headers["access-control-allow-origin"];
                delete headers["access-control-allow-methods"];
                delete headers["access-control-allow-headers"];
                headers["Referrer-Policy"] = "no-referrer";
                headers["Permissions-Policy"] = "camera=(), gyroscope=(), microphone=(), geolocation=(), local-fonts=(), accelerometer=(), browsing-topics=(), display-capture=(), screen-wake-lock=()";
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
    };
    if (host === "gh.whitespider.dev") {
        if (unsafeHeaders(headers)) {
            res.writeHead(403, "", { "Content-Type": "text/plain" });
            res.end("403 Forbidden", "utf-8");
            return;
        }
        switch (headers["cf-ipcountry"]) {
            case "XX":
                res.writeHead(403, "", { "Content-Type": "text/plain" });
                res.end("403 Forbidden", "utf-8");
                break;
            case "T1":
            case "CN":
            case "HK":
            case "TW":
                __gotoGhProxy();
                break;
            default:
                res.writeHead(302, "", { "Content-Type": "text/plain", "Location": "https://" + Math.floor(Date.now() / 900000).toString(34) + ".catfish.gq" + rawPath });
                res.end("302 Found", "utf-8");
                break;
        }
        return;
    }
    if (host.endsWith(".catfish.gq")) {
        const seed = host.slice(0, host.indexOf(".", 1));
        if (seed === Math.floor(Date.now() / 900000).toString(34)) {
            __gotoGhProxy();
            return;
        }
        else {
            res.writeHead(404, "", { "Content-Type": "text/plain" });
            res.end("Link Expired\n\nPlease request a new link from the upstream.");
            return;
        }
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
    if (host === "secure.nettleweb.com") {
        if (unsafeHeaders(headers) || !(headers["user-agent"] || "").startsWith("Mozilla/5.0 ")) {
            res.writeHead(403, "", { "Content-Type": "text/plain" });
            res.end("403 Forbidden", "utf-8");
            return;
        }
        const url = new URL(rawPath, "https://nettleweb.com/");
        switch (url.pathname) {
            case "/reset":
                {
                    const token = url.searchParams.get("token");
                    if (token == null || token.length < 100 || token.length > 10000) {
                        res.writeHead(400, "", { "Content-Type": "text/plain" });
                        res.end("400 Bad Request (invalid access token)", "utf-8");
                        return;
                    }
                    res.writeHead(200, "", { "Content-Type": "application/xml" });
                    res.end(resetTemplate.replace("$TOKEN", token), "utf-8");
                }
                break;
            case "/resets2":
                {
                    const pas = url.searchParams.get("p");
                    const tok = url.searchParams.get("t");
                    if (pas == null || tok == null || pas.length < 8 || pas.length > 30 || tok.length < 100 || tok.length > 10000) {
                        res.writeHead(400, "", { "Content-Type": "text/plain" });
                        res.end("400 Bad Request", "utf-8");
                        return;
                    }
                    const now = Date.now();
                    for (let i = 0; i < verifyEmailCodes.length; i++) {
                        const it = verifyEmailCodes[i];
                        if ("uid" in it && it.code === tok) {
                            if ((now - it.date) > 300000)
                                break;
                            verifyEmailCodes.splice(i, 1);
                            const uid = it.uid;
                            (async () => {
                                const info = await optUserInfo(uid);
                                if (info == null)
                                    throw new Error("Internal database error");
                                info.password = pas;
                                await putUserInfo(uid, info);
                            })().then(() => {
                                res.writeHead(200, "", { "Content-Type": "text/plain" });
                                res.end("Success", "utf-8");
                            }).catch((err) => {
                                console.error("password reset handler error: ", err);
                                res.writeHead(500, "", { "Content-Type": "text/plain" });
                                res.end("500 Internal Server Error", "utf-8");
                            });
                            return;
                        }
                    }
                    res.writeHead(400, "", { "Content-Type": "text/plain" });
                    res.end("400 Bad Request (token invalid or expired)", "utf-8");
                }
                break;
            case "/robots.txt":
                res.writeHead(200, "", { "Content-Type": "text/plain" });
                res.end("User-agent: *\nDisallow: /\n", "utf-8");
                break;
            case "/favicon.ico":
                res.writeHead(200, "", { "Content-Type": "image/x-icon" });
                res.end(favicon, "utf-8");
                break;
            default:
                res.writeHead(404, "", { "Content-Type": "text/plain" });
                res.end("404 Not Found", "utf-8");
                break;
        }
    }
    else {
        if (host.endsWith(".unbioctium.com"))
            res.writeHead(301, "", { "Content-Type": "text/plain", "Location": "https://unbioctium.com/" });
        else
            res.writeHead(301, "", { "Content-Type": "text/plain", "Location": "https://nettleweb.com/" });
        res.end("301 Moved Permanently", "utf-8");
    }
}
async function optGet(db, key) {
    try {
        return await db.get(key);
    }
    catch (err) {
        return null;
    }
}
async function optUserInfo(uid) {
    try {
        return JSON.parse(await userDB.get(uid));
    }
    catch (err) {
        return null;
    }
}
async function putUserInfo(uid, info) {
    await userDB.put(uid, JSON.stringify(info, void 0, "\t"));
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
    let uid = await optGet(emailDB, email);
    if (uid != null)
        return (JSON.parse(await userDB.get(uid))).secrets;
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
        while ((await optGet(idDB, id)) != null)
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
    await putUserInfo(uid, {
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
    if (typeof user !== "string" || (user = user.trim().toLowerCase()).length < 4)
        throw new Error("Invalid user ID");
    if (typeof pass !== "string" || pass.length < 8 || pass.length > 30)
        throw new Error("Invalid password");
    let uid;
    if (user.indexOf("@", 1) >= 0 && emailRegex.test(user))
        uid = await optGet(emailDB, user);
    else if (user.length < 20 && userRegex.test(user))
        uid = await optGet(idDB, user);
    else
        throw new Error("User format error: " + user);
    if (uid == null)
        throw new Error("User does not exist: " + user);
    const info = await optUserInfo(uid);
    if (info == null)
        throw new Error("Internal database error.");
    {
        const pw = info.password;
        if (pw == null || pw !== pass)
            throw new Error("Incorrect password.");
    }
    return info.secrets;
}
async function handleRegister(user, pass, email) {
    if (typeof user !== "string" || (user = user.trim().toLowerCase()).length < 4 || user.length > 20 || !userRegex.test(user))
        throw new Error("Invalid user ID");
    if (typeof pass !== "string" || pass.length < 8 || pass.length > 30)
        throw new Error("Invalid password");
    if (typeof email !== "string" || email.length < 6 || email.length > 320 || !emailRegex.test(email))
        throw new Error("Invalid email");
    // check for user existance
    if ((await optGet(idDB, user)) != null)
        throw new Error("User already exists: " + user);
    if ((await optGet(emailDB, email)) != null)
        throw new Error("Email is already linked to another account: " + email);
    const now = Date.now();
    for (let i = 0; i < verifyEmailCodes.length; i++) {
        const it = verifyEmailCodes[i];
        if ((now - it.date) > 300000) { // expired
            verifyEmailCodes.splice(i, 1);
            continue;
        }
        if (it.email === email) {
            // It is safe to return here since expire check clean is an
            // optional task. It will be revalidated in `handleVerifyEm`
            return;
        }
    }
    // generate 6 digit verification code
    let code = "";
    for (const n of crypto.getRandomValues(new Uint8Array(new ArrayBuffer(6), 0, 6)))
        code += (n % 10).toString(10);
    await transport.sendMail({
        to: email,
        from: "NettleWeb <noreply@nettleweb.com>",
        date: new Date(now),
        html: verifyEmailTemplate.replace("$CODE", code),
        sender: "noreply@nettleweb.com",
        subject: "Email Verification Code",
        priority: "normal",
        textEncoding: "base64"
    });
    verifyEmailCodes.push({
        email: email,
        date: now,
        code: code,
        user: user,
        pass: pass
    });
}
async function handleVerifyEmail(user, code) {
    if (typeof user !== "string" || (user = user.trim().toLowerCase()).length < 4 || user.length > 20 || !userRegex.test(user))
        throw new Error("Invalid user ID");
    if (typeof code !== "string" || code.length !== 6)
        throw new Error("Invalid code");
    const now = Date.now();
    for (let i = 0; i < verifyEmailCodes.length; i++) {
        const it = verifyEmailCodes[i];
        const date = it.date;
        if ("user" in it && it.user === user) {
            if ((now - date) > 300000)
                throw new Error("Session expired. Please refresh this page.");
            if (it.code !== code)
                throw new Error("Incorrect code");
            verifyEmailCodes.splice(i, 1);
            const email = it.email;
            // generate uid
            const uid = Date.now().toString(10);
            // generate account access token
            let secrets = "";
            for (const n of crypto.getRandomValues(new Uint8Array(new ArrayBuffer(1024), 0, 1024)))
                secrets += n.toString(16).padStart(2, "0");
            // write account data to database
            await idDB.put(user, uid);
            await emailDB.put(email, uid);
            await secretsDB.put(secrets, uid);
            await putUserInfo(uid, {
                id: user,
                uid: uid,
                vip: null,
                name: "",
                email: email,
                secrets: secrets,
                password: it.pass
            });
            return secrets;
        }
        if ((now - it.date) > 300000) // expired
            verifyEmailCodes.splice(i, 1);
    }
    throw new Error("Invalid request");
}
async function handleVerifyEmail2(secrets, code) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof code !== "string" || code.length !== 6)
        throw new Error("Invalid code");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const now = Date.now();
    for (let i = 0; i < verifyEmailCodes.length; i++) {
        const it = verifyEmailCodes[i];
        if ("uid" in it && it.uid === uid) {
            if ((now - it.date) > 300000)
                throw new Error("Session expired. Please refresh this page.");
            if (it.code !== code)
                throw new Error("Incorrect code");
            verifyEmailCodes.splice(i, 1);
            const email = it.email;
            const info = await optUserInfo(uid);
            if (info == null)
                throw new Error("Internal database error");
            await emailDB.del(info.email);
            await emailDB.put(email, uid);
            info.email = email;
            await putUserInfo(uid, info);
            return;
        }
    }
    throw new Error("Invalid request");
}
async function handleResetPassword(email) {
    if (typeof email !== "string" || email.length < 6 || email.length > 320 || !emailRegex.test(email))
        throw new Error("Invalid email");
    const uid = await optGet(emailDB, email);
    if (uid == null)
        throw new Error("No users found with the email: " + email);
    const now = Date.now();
    for (let i = 0; i < verifyEmailCodes.length; i++) {
        const it = verifyEmailCodes[i];
        if (it.email === email)
            return;
        if ((now - it.date) > 300000) // expired
            verifyEmailCodes.splice(i, 1);
    }
    const code = crypto.getRandomValues(Buffer.alloc(256)).toString("base64");
    await transport.sendMail({
        to: email,
        from: "NettleWeb <noreply@nettleweb.com>",
        date: new Date(now),
        html: resetEmailTemplate.replace("$TOKEN", encodeURIComponent(code)),
        sender: "noreply@nettleweb.com",
        subject: "Reset Password",
        priority: "normal",
        textEncoding: "base64"
    });
    verifyEmailCodes.push({
        uid: uid,
        date: now,
        code: code,
        email: email
    });
}
async function handleUserInfo(uid) {
    if (typeof uid !== "string" || uid.length === 0 || uid.length > 100)
        throw new Error("Invalid UID");
    const info = await optUserInfo(uid);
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
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const info = await optUserInfo(uid);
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
    if (typeof newId !== "string" || (newId = newId.trim().toLowerCase()).length < 4 || newId.length > 20 || !userRegex.test(newId))
        throw new Error("Invalid new ID");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    if ((await optGet(idDB, newId)) != null)
        throw new Error("User already exists: " + newId);
    const info = await optUserInfo(uid);
    if (info == null)
        throw new Error("Internal database error");
    await idDB.del(info.id);
    await idDB.put(newId, uid);
    info.id = newId;
    await putUserInfo(uid, info);
}
async function handleChangeName(secrets, name) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof name !== "string" || (name = name.trim()).length < 2 || name.length > 30)
        throw new Error("Invalid value");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const info = await optUserInfo(uid);
    if (info == null)
        throw new Error("Internal database error");
    info.name = name;
    await putUserInfo(uid, info);
}
async function handleChangeEmail(secrets, email) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof email !== "string" || email.length < 6 || email.length > 320 || !emailRegex.test(email))
        throw new Error("Invalid email");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    if ((await optGet(emailDB, email)) != null)
        throw new Error("Email is already linked to another account: " + email);
    const now = Date.now();
    for (let i = 0; i < verifyEmailCodes.length; i++) {
        const it = verifyEmailCodes[i];
        if (it.email === email)
            return;
        if ((now - it.date) > 300000) // expired
            verifyEmailCodes.splice(i, 1);
    }
    // generate 6 digit verification code
    let code = "";
    for (const n of crypto.getRandomValues(new Uint8Array(new ArrayBuffer(6), 0, 6)))
        code += (n % 10).toString(10);
    await transport.sendMail({
        to: email,
        from: "NettleWeb <noreply@nettleweb.com>",
        date: new Date(now),
        html: verifyEmailTemplate.replace("$CODE", code),
        sender: "noreply@nettleweb.com",
        subject: "Email Verification Code",
        priority: "normal",
        textEncoding: "base64"
    });
    verifyEmailCodes.push({
        uid: uid,
        date: now,
        code: code,
        email: email
    });
}
async function handleChangeAvatar(secrets, img) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (!ArrayBuffer.isView(img) || img.byteLength < 1 || img.byteLength > 2097152)
        throw new Error("Invalid image data");
    const uid = await optGet(secretsDB, secrets);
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
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const info = await optUserInfo(uid);
    if (info == null)
        throw new Error("Internal database error");
    {
        const p = info.password;
        if ((p == null && curPass !== "CHANGEME!") || (p != null && curPass !== p))
            throw new Error("Incorrect current password");
        info.password = newPass;
    }
    await putUserInfo(uid, info);
}
async function handleNewChannel(secrets, users, name) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (!Array.isArray(users) || users.length < 2)
        throw new Error("Invalid member list");
    if (typeof name !== "string" || (name = name.trim()).length === 0)
        throw new Error("Invalid channel name");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    if (users.indexOf(uid) < 0)
        throw new Error("Member list must include the owner");
    const chId = "m" + Date.now().toString(36);
    for (const user of users) {
        const list = await optGet(channelsDB, user);
        if (list == null)
            await channelsDB.put(user, chId);
        else
            await channelsDB.put(user, list + "," + chId);
    }
    await chnlInfoDB.put(chId, name + ";" + (users.length === 2 ? "d" : "g") + ";" + users.join(","));
    return chId;
}
async function handleGetChannels(secrets) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const data = await optGet(channelsDB, uid);
    if (data == null)
        return [];
    const list = data.split(",", 65536 /* Chat.standardLimit */);
    for (let i = 0; i < list.length; i++) {
        const id = list[i];
        const info = await optGet(chnlInfoDB, id);
        if (info == null)
            throw new Error("Internal chat database error. Missing: " + id);
        const [name, type, users] = info.split(";", 3);
        const ulist = users.split(",", 65536 /* Chat.standardLimit */);
        {
            const i = ulist.indexOf(uid, 0);
            if (i < 0)
                throw new Error("Internal chat database error. Missing owner UID");
            ulist.splice(i, 1);
        }
        list[i] = {
            id: id,
            name: name,
            type: type,
            users: ulist
        };
    }
    return list;
}
async function handleGetMessages(secrets, chId) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof chId !== "string" || chId.length === 0 || chId.charAt(0) !== "m")
        throw new Error("Invalid channel ID");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const info = await optGet(chnlInfoDB, chId);
    if (info == null)
        throw new Error("Channel does not exist: " + chId);
    if (info.split(";", 3)[2].split(",", 65536 /* Chat.standardLimit */).indexOf(uid, 0) < 0)
        throw new Error("Invalid channel access: " + chId);
    return (await optGet(messagesDB, chId))?.split(",", 65536 /* Chat.standardLimit */) || [];
}
async function handleGetMsgTexts(secrets, msgId) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof msgId !== "string" || msgId.length === 0 || msgId.charAt(0) !== "m")
        throw new Error("Invalid message ID");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const msg = await optGet(chatDB, msgId);
    if (msg == null)
        throw new Error("Message does not exist: " + msgId);
    const [chId, user, text] = msg.split("\0", 3);
    const chinfo = await optGet(chnlInfoDB, chId);
    if (chinfo == null)
        throw new Error("Channel does not exist: " + chId);
    if (chinfo.split(";", 3)[2].split(",", 65536 /* Chat.standardLimit */).indexOf(uid, 0) < 0)
        throw new Error("Invalid channel access: " + chId);
    const { id, vip, avatar } = await handleUserInfo(user);
    return {
        id: msgId,
        msg: text,
        uid: user,
        vip: vip,
        user: id,
        icon: avatar,
        files: []
    };
}
async function handlePostMessage(secrets, chId, text) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof chId !== "string" || chId.length === 0)
        throw new Error("Invalid channel ID");
    if (typeof text !== "string" || ((text = text.trim())).length === 0)
        throw new Error("Invalid message content");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const info = await optUserInfo(uid);
    if (info == null)
        throw new Error("Internal database error");
    const { id, vip } = info;
    const avatar = "./local/avatar/" + uid + ".jpg";
    const avatarBuf = fs.existsSync(avatar) ? fs.readFileSync(avatar) : defaultAvatar;
    if (chId.charAt(0) !== "m") {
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
        const msg = await channel.send({
            content: "**" + id + ":**\n" + text,
            allowedMentions: {
                parse: [],
                roles: [],
                users: []
            },
        });
        await msg.suppressEmbeds(true);
        const msgId = msg.id;
        for (const socket of sockets.values()) {
            socket.emit("msg", chId, {
                id: msgId,
                msg: text,
                uid: uid,
                vip: vip,
                user: id,
                icon: avatarBuf,
                files: []
            });
        }
        await msgDB.put(msgId, uid);
    }
    else {
        const chinfo = await optGet(chnlInfoDB, chId);
        if (chinfo == null)
            throw new Error("Channel does not exist: " + chId);
        const users = chinfo.split(";", 3)[2].split(",", 65536 /* Chat.standardLimit */);
        if (users.indexOf(uid, 0) < 0)
            throw new Error("Invalid channel access: " + chId);
        const msgId = "m" + Date.now().toString(36);
        await chatDB.put(msgId, chId + "\0" + uid + "\0" + text);
        {
            const msgs = await optGet(messagesDB, chId);
            if (msgs == null)
                await messagesDB.put(chId, msgId);
            else
                await messagesDB.put(chId, msgs + "," + msgId);
        }
        for (const user of users) {
            const sock = sockets.get(user);
            if (sock != null) {
                sock.emit("msg", chId, {
                    id: msgId,
                    msg: text,
                    uid: uid,
                    vip: vip,
                    user: id,
                    icon: avatarBuf,
                    files: []
                });
            }
        }
    }
}
async function handlePostFileMessage(secrets, chId, files) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof chId !== "string" || chId.length === 0)
        throw new Error("Invalid channel ID");
    if (!Array.isArray(files) || files.length < 1 || files.length > 10)
        throw new Error("Invalid attachment data");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const info = await optUserInfo(uid);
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
    await msg.suppressEmbeds(true);
    files = Array.from(msg.attachments.values(), (f) => ({
        type: f.contentType || "application/octet-stream",
        name: f.name,
        url: f.url
    }));
    {
        const { id, vip } = info;
        const msgId = msg.id;
        const avatar = "./local/avatar/" + uid + ".jpg";
        const avatarBuf = fs.existsSync(avatar) ? fs.readFileSync(avatar) : defaultAvatar;
        for (const socket of sockets.values()) {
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
        await msgDB.put(msgId, uid);
    }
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
        const files = Array.from(msg.attachments.values(), (f) => ({
            type: f.contentType || "application/octet-stream",
            name: f.name,
            url: f.url
        }));
        if (author.id === user.id) {
            const uid = await optGet(msgDB, msgId);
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
function handleRequestChannels() {
    return config.channels;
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
function handleGetCount() {
    return JSON.parse(fs.readFileSync("./local/count.txt", "utf-8"));
}
async function handleEditInfo(secrets, id, name, tags, desc) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 0)
        throw new Error("Invalid game id");
    if (typeof name !== "string" || (name = name.trim()).length < 1 || name.length > 256)
        throw new Error("Invalid game name");
    if (typeof tags !== "string" || (tags = tags.toLowerCase().trim()).length > 300)
        throw new Error("Invalid game labels");
    if (typeof desc !== "string" || (desc = desc.trim()).length > 5000)
        throw new Error("Invalid game description");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    let game;
    for (const it of gameList) {
        if (it.date === id) {
            game = it;
            break;
        }
    }
    if (game == null)
        throw new Error("Game does not exist: " + id);
    game.name = name;
    game.tags = tags;
    game.desc = desc;
    {
        const list = JSON.parse(fs.readFileSync("./local/games/index.json", "utf-8"));
        list.unshift(game);
        fs.writeFileSync("./local/games/index.json", JSON.stringify(list, void 0, "\t"), {
            mode: 0o600,
            flush: true,
            encoding: "utf-8"
        });
    }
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
    const uid = await optGet(secretsDB, secrets);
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
async function handleFetch(path, data) {
    switch (path) {
        case 0 /* SIOPath.login */:
            return await handleLogin(data);
        case 10 /* SIOPath.login2 */:
            return await handleLogin2(data[0], data[1]);
        case 11 /* SIOPath.register */:
            return await handleRegister(data[0], data[1], data[2]);
        case 17 /* SIOPath.verifyemail */:
            return await handleVerifyEmail(data[0], data[1]);
        case 18 /* SIOPath.verifyemail2 */:
            return await handleVerifyEmail2(data[0], data[1]);
        case 21 /* SIOPath.resetpassword */:
            return await handleResetPassword(data);
        case 1 /* SIOPath.userinfo */:
            return await handleUserInfo(data);
        case 2 /* SIOPath.userdata */:
            return await handleUserData(data);
        case 3 /* SIOPath.changeid */:
            return await handleChangeId(data[0], data[1]);
        case 20 /* SIOPath.changename */:
            return await handleChangeName(data[0], data[1]);
        case 19 /* SIOPath.changeemail */:
            return await handleChangeEmail(data[0], data[1]);
        case 4 /* SIOPath.changeavatar */:
            return await handleChangeAvatar(data[0], data[1]);
        case 9 /* SIOPath.changePassword */:
            return await handleChangePassword(data[0], data[1], data[2]);
        case 30 /* SIOPath.newchannel */:
            return await handleNewChannel(data[0], data[1], data[2]);
        case 27 /* SIOPath.getchannels */:
            return await handleGetChannels(data);
        case 28 /* SIOPath.getmessages */:
            return await handleGetMessages(data[0], data[1]);
        case 29 /* SIOPath.getmsgtexts */:
            return await handleGetMsgTexts(data[0], data[1]);
        case 8 /* SIOPath.postmessage */:
            return await handlePostMessage(data[0], data[1], data[2]);
        case 12 /* SIOPath.postFileMessage */:
            return await handlePostFileMessage(data[0], data[1], data[2]);
        case 7 /* SIOPath.requestmessages */:
            return await handleRequestMessages(data[0], data[1], data[2]);
        case 22 /* SIOPath.requestchannels */:
            return handleRequestChannels();
        case 14 /* SIOPath.count */:
            return handleCount(data);
        case 15 /* SIOPath.getCount */:
            return handleGetCount();
        case 13 /* SIOPath.uploadGame */:
            return await handleUploadGame(data[0], data[1], data[2], data[3], data[4], data[5]);
        case 23 /* SIOPath.editGameInfo */:
            return await handleEditInfo(data[0], data[1], data[2], data[3], data[4]);
        default:
            throw new Error("Invalid path: " + path);
    }
}
async function handleSignal(signal) {
    if (Reflect.get(process, "__closing", void 0) == null) {
        Reflect.set(process, "__closing", 1, void 0);
        stderr.write("Received signal: " + signal + "\n");
        stderr.write("Stopping services...");
        await idDB.close();
        await msgDB.close();
        await emailDB.close();
        await secretsDB.close();
        await friendsDB.close();
        await chnlInfoDB.close();
        await channelsDB.close();
        await messagesDB.close();
        await client.destroy();
        await userDB.close();
        await chatDB.close();
        await model.dispose();
        await llama.dispose();
        process.exit(0);
    }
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
    if (path == null || !path.startsWith("/api-v2/"))
        socket.end("Forbidden", "utf-8");
}
function errorCB(err) {
    console.error(err);
}
////////////////////////////////////////////////////////////
// INIT
////////////////////////////////////////////////////////////
const { stdin, stdout, stderr } = process;
stdin.setEncoding("utf-8");
stdin.setDefaultEncoding("utf-8");
stdout.setEncoding("utf-8");
stdout.setDefaultEncoding("utf-8");
stderr.setEncoding("utf-8");
stderr.setDefaultEncoding("utf-8");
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
Object.defineProperty(BigInt.prototype, "toJSON", {
    value: function () {
        return this.toString(10);
    },
    writable: false,
    enumerable: false,
    configurable: false
});
const config = JSON.parse(fs.readFileSync("./local/config.json", "utf-8"));
const gameList = JSON.parse(fs.readFileSync("./local/list_static.json", "utf-8"));
const sockets = new Map();
const favicon = fs.readFileSync("./res/favicon.ico");
const userRegex = /^[\-a-z0-9]+$/;
const emailRegex = /(?:[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*|"(?:[\x01-\x08\x0b\x0c\x0e-\x1f\x21\x23-\x5b\x5d-\x7f]|\\[\x01-\x09\x0b\x0c\x0e-\x7f])*")@(?:(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?|\[(?:(?:(2(5[0-5]|[0-4][0-9])|1[0-9][0-9]|[1-9]?[0-9]))\.){3}(?:(2(5[0-5]|[0-4][0-9])|1[0-9][0-9]|[1-9]?[0-9])|[a-z0-9-]*[a-z0-9]:(?:[\x01-\x08\x0b\x0c\x0e-\x1f\x21-\x5a\x53-\x7f]|\\[\x01-\x09\x0b\x0c\x0e-\x7f])+)\])/;
const defaultAvatar = fs.readFileSync("./res/user.png");
const resetTemplate = fs.readFileSync("./res/reset.html", "utf-8");
const resetEmailTemplate = fs.readFileSync("./res/resetemail.html", "utf-8");
const verifyEmailTemplate = fs.readFileSync("./res/verifyemail.html", "utf-8");
//////////////////////////////////////////////////
// Misc Init
//////////////////////////////////////////////////
const transport = nodemailer.createTransport({
    auth: config.emailAuth,
    host: "smtp.zoho.eu",
    port: 465,
    secure: true,
    requireTLS: true
});
const verifyEmailCodes = [];
const ipv4asn = await (async () => {
    if (fs.existsSync("./local/ipv4asn.txt") && fs.statSync("./local/ipv4asn.txt", { bigint: true, throwIfNoEntry: true }).mtimeMs > (Date.now() - 604800000))
        return JSON.parse(fs.readFileSync("./local/ipv4asn.txt", "utf-8"), (_, v) => typeof v === "string" ? BigInt(v) : v);
    const res = await fetch("https://cdn.jsdelivr.net/npm/@ip-location-db/iptoasn-asn/iptoasn-asn-ipv4-num.csv");
    if (!res.ok)
        throw new Error("Failed to update ipv4-asn database. Remote returned error status code: " + res.status);
    const data = [];
    for (const [i1, i2, ...val] of (await res.text()).trim().split("\n").map((e) => e.split(","))) {
        const str = val.join(",").trim().toLowerCase();
        if (str.indexOf("bot") >= 0 || str.indexOf("google") >= 0 || str.indexOf("safety") >= 0 || str.indexOf("security") >= 0 || str.indexOf("netcraft") >= 0)
            data.push([BigInt(i1), BigInt(i2)]);
    }
    fs.writeFileSync("./local/ipv4asn.txt", JSON.stringify(data, void 0, "\t"), {
        mode: 0o600,
        flush: true,
        encoding: "utf-8"
    });
    return data;
})();
const ipv6asn = await (async () => {
    if (fs.existsSync("./local/ipv6asn.txt") && fs.statSync("./local/ipv6asn.txt", { bigint: true, throwIfNoEntry: true }).mtimeMs > (Date.now() - 604800000))
        return JSON.parse(fs.readFileSync("./local/ipv6asn.txt", "utf-8"), (_, v) => typeof v === "string" ? BigInt(v) : v);
    const res = await fetch("https://cdn.jsdelivr.net/npm/@ip-location-db/iptoasn-asn/iptoasn-asn-ipv6-num.csv");
    if (!res.ok)
        throw new Error("Failed to update ipv4-asn database. Remote returned error status code: " + res.status);
    const data = [];
    for (const [i1, i2, ...val] of (await res.text()).trim().split("\n").map((e) => e.split(","))) {
        const str = val.join(",").trim().toLowerCase();
        if (str.indexOf("bot") >= 0 || str.indexOf("google") >= 0 || str.indexOf("safety") >= 0 || str.indexOf("security") >= 0 || str.indexOf("netcraft") >= 0)
            data.push([BigInt(i1), BigInt(i2)]);
    }
    fs.writeFileSync("./local/ipv6asn.txt", JSON.stringify(data, void 0, "\t"), {
        mode: 0o600,
        flush: true,
        encoding: "utf-8"
    });
    return data;
})();
//////////////////////////////////////////////////
// User Database
//////////////////////////////////////////////////
const userDB = new ClassicLevel("./local/users/", {
    keyEncoding: "utf8",
    valueEncoding: "utf8",
    errorIfExists: false,
    createIfMissing: true
});
await userDB.open({
    cacheSize: 8388608,
    maxFileSize: 4194304,
    maxOpenFiles: 500,
    multithreading: false,
    writeBufferSize: 6291456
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
// Chat Database
//////////////////////////////////////////////////
const chatDB = new ClassicLevel("./local/chats/", {
    keyEncoding: "utf8",
    valueEncoding: "utf8",
    errorIfExists: false,
    createIfMissing: true
});
await chatDB.open({
    cacheSize: 8388608,
    maxFileSize: 4194304,
    maxOpenFiles: 500,
    multithreading: false,
    writeBufferSize: 6291456
});
await chatDB.clear();
const friendsDB = chatDB.sublevel("2", {
    separator: "\t",
    keyEncoding: "utf8",
    valueEncoding: "utf8"
});
const chnlInfoDB = chatDB.sublevel("4", {
    separator: "\t",
    keyEncoding: "utf8",
    valueEncoding: "utf8"
});
const channelsDB = chatDB.sublevel("1", {
    separator: "\t",
    keyEncoding: "utf8",
    valueEncoding: "utf8"
});
const messagesDB = chatDB.sublevel("3", {
    separator: "\t",
    keyEncoding: "utf8",
    valueEncoding: "utf8"
});
await friendsDB.open({
    passive: false,
    errorIfExists: false,
    createIfMissing: true
});
await chnlInfoDB.open({
    passive: false,
    errorIfExists: false,
    createIfMissing: true
});
await channelsDB.open({
    passive: false,
    errorIfExists: false,
    createIfMissing: true
});
await messagesDB.open({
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
    progressLogs: true,
    usePrebuiltBinaries: false,
    existingPrebuiltBinaryMustMatchBuildOptions: true
});
const model = await llama.loadModel({
    useMmap: false,
    useMlock: false,
    modelPath: "./local/models/Nous-Hermes-2-Mistral-7B-DPO.Q4_0.gguf",
    gpuLayers: 32,
    checkTensors: true
});
//////////////////////////////////////////////////
// Discord Bot
//////////////////////////////////////////////////
const client = new discord.Client({
    intents: 33280,
    closeTimeout: 2000,
    failIfNotExists: true,
    waitGuildTimeout: 5000
});
await client.login(config.discordToken);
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
client.on("messageCreate", async (msg) => {
    const text = msg.content.trim();
    const msgId = msg.id;
    const author = msg.author;
    const channel = msg.channelId;
    const files = Array.from(msg.attachments.values(), (f) => ({
        type: f.contentType || "application/octet-stream",
        name: f.name,
        url: f.url
    }));
    if (author.id === user.id) {
        const uid = await optGet(msgDB, msgId);
        if (uid != null) {
            const { id, vip, avatar } = await handleUserInfo(uid);
            const content = text.slice(text.indexOf("\n", 1) + 1);
            for (const socket of sockets.values()) {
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
        for (const socket of sockets.values()) {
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
    for (const socket of sockets.values())
        socket.emit("msgdel", channel, msgId);
});
client.on("messageUpdate", (omsg, nmsg) => {
    const text = (nmsg.content || "").trim();
    const msgId = omsg.id;
    const author = omsg.author;
    const channel = omsg.channelId;
    if (author != null && author.id === user.id) {
        const content = text.slice(text.indexOf("\n", 1) + 1);
        for (const socket of sockets.values())
            socket.emit("msgupd", channel, msgId, content);
    }
    else {
        for (const socket of sockets.values())
            socket.emit("msgupd", channel, msgId, text);
    }
});
//////////////////////////////////////////////////
// HTTP Server
//////////////////////////////////////////////////
const httpServer = https.createServer({
    key: fs.readFileSync("./local/ssl/key.txt", "utf-8"),
    cert: fs.readFileSync("./local/ssl/cert.txt", "utf-8"),
    noDelay: false,
    keepAlive: false,
    maxHeaderSize: 32768,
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
    path: "/api-v2/",
    cors: {
        origin: "*",
        maxAge: 7200,
        methods: ["GET", "HEAD"],
        credentials: false,
        preflightContinue: true,
        optionsSuccessStatus: 200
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
    if (Reflect.get(process, "__closing", void 0) != null) {
        socket.disconnect(true);
        return;
    }
    let socketId = Date.now();
    let endSession;
    socket.on("end_session", () => {
        if (endSession != null)
            endSession();
    });
    socket.on("disconnect", () => {
        if (endSession != null)
            endSession();
        socket.disconnect(true);
        sockets.delete(socketId);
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
            try {
                fs.rmSync(dataDir, {
                    force: true,
                    recursive: true,
                    maxRetries: 20,
                    retryDelay: 200
                });
            }
            catch (err) {
                // ignore
            }
        });
        thread.on("exit", () => {
            if (endSession === es) {
                socket.offAny(callback);
                thread.removeAllListeners();
            }
            try {
                fs.rmSync(dataDir, {
                    force: true,
                    recursive: true,
                    maxRetries: 20,
                    retryDelay: 200
                });
            }
            catch (err) {
                // ignore
            }
        });
    });
    socket.on("login", (token) => {
        if (typeof token !== "string" || token.length !== 2048) {
            socket.disconnect(true);
            return;
        }
        secretsDB.get(token, (err, res) => {
            if (err != null) {
                socket.emit("le", String(err));
                return;
            }
            if (typeof res === "string") {
                socket.emit("lr", res);
                if (typeof socketId === "number") {
                    sockets.delete(socketId);
                    sockets.set(socketId = res, socket);
                }
            }
        });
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
        let prompt = "";
        try {
            for (const e of messages) {
                if (typeof e !== "object")
                    throw new Error("Message entry must be an object.");
                const { role, text } = e;
                if (typeof text !== "string")
                    throw new Error("Invalid message text: " + text);
                switch (role) {
                    case "u":
                        prompt += "<|im_start|>user\n" + text + "<|im_end|>\n";
                        break;
                    case "a":
                        prompt += "<|im_start|>assistant\n" + text + "<|im_end|>\n";
                        break;
                    default:
                        throw new Error("Invalid message role: " + role);
                }
            }
            const length = prompt.length;
            if (length === 0)
                throw new Error("Message must not be empty.");
            if (length > 65536) {
                const i = prompt.indexOf("<|im_end|>\n", length - 65536);
                prompt = i >= 0 ? prompt.slice(i + 11, length) : "";
            }
            prompt += "<|im_start|>assistant\n";
        }
        catch (err) {
            // This should never happen if the client sends the request correctly
            console.error("GPT message parse error: ", err);
            socket.disconnect(true);
            return;
        }
        const controller = new AbortController();
        const signal = controller.signal;
        endSession = () => controller.abort();
        await gpuLock;
        gpuLock.lock();
        if (signal.aborted)
            return;
        let context;
        let sequence;
        try {
            context = await model.createContext({
                seed: 0,
                threads: 4,
                sequences: 1,
                batchSize: 128,
                contextSize: 2048,
                createSignal: signal
            });
            sequence = context.getSequence({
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
                socket.emit("gptres", model.detokenize(tokens, true));
            }
        }
        catch (err) {
            console.error(err);
            socket.emit("gpterr", String(err));
        }
        try {
            if (sequence != null)
                sequence.dispose();
            if (context != null)
                await context.dispose();
        }
        catch (err) {
            // ignore
        }
        gpuLock.unlock();
        endSession = null;
        socket.emit("gptend");
    });
    {
        const msg = config.announce;
        if (msg != null)
            socket.emit("an", msg);
        sockets.set(socketId, socket);
    }
});
process.on("SIGHUP", handleSignal);
process.on("SIGINT", handleSignal);
process.on("SIGTERM", handleSignal);
process.on("SIGQUIT", handleSignal);

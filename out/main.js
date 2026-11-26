import fs from "fs";
import dns from "dns";
import uWS from "uWebSockets.js";
import Path from "path";
import crypto from "crypto";
import worker from "worker_threads";
import process from "process";
import NettleWeb from "@nettleweb/core";
import subprocess from "child_process";
import * as discord from "discord.js";
import * as nodemailer from "nodemailer";
import { unzip } from "fflate";
import { uServer as Engine } from "engine.io";
import { getLlama } from "node-llama-cpp";
import { ClassicLevel } from "classic-level";
function optJSON(data) {
    try {
        const obj = JSON.parse(data);
        return obj != null && typeof obj === "object" ? obj : null;
    }
    catch (err) {
        return null;
    }
}
function escapeHTML(text) {
    return text.replace(/[&<"']/g, (ch) => {
        switch (ch) {
            case "&":
                return "&amp;";
            case "<":
                return "&lt;";
            case ">":
                return "&gt;";
            case "\"":
                return "&quot;";
            default:
                return "";
        }
    });
}
function genGroupCode() {
    const ch = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    return Array.from(crypto.getRandomValues(new Uint8Array(12)), (e) => ch[(e & 63)]).join("");
}
function generateTOTP(key, time) {
    // Convert time step to a buffer
    const timeBuf = new DataView(new ArrayBuffer(8), 0, 8);
    timeBuf.setBigUint64(0, BigInt(time) / 30000n, false);
    // Create a HMAC-SHA1 hash
    const hmac = new NettleWeb.HmacSha1Stream(NettleWeb.Base32.decode(key));
    hmac.update(new Uint8Array(timeBuf.buffer, 0, 8));
    const hash = hmac.hash();
    const offset = hash[hash.length - 1] & 0xf;
    return (((hash[offset] & 0x7f) << 24 |
        (hash[offset + 1] & 0xff) << 16 |
        (hash[offset + 2] & 0xff) << 8 |
        (hash[offset + 3] & 0xff)) % 1e6).toString(10).padStart(6, "0");
}
function handleRequest(host, path, query, res) {
    if (host === "secure.nettleweb.com") {
        switch (path) {
            case "/dns":
                {
                    const data = new URLSearchParams(query);
                    const name = data.get("n") || "";
                    const family = data.get("f") || "4";
                    if (name.length < 3 || family.length !== 1) {
                        res.writeStatus("400").writeHeader("Content-Type", "text/plain").end("400 Bad Request", true);
                        return;
                    }
                    const callback = (err, addr) => {
                        if (err != null)
                            console.error("Failed to resolve DNS name: " + name + ", Message: ", err);
                        if (!res.aborted) {
                            let data = "";
                            for (const e of addr || [])
                                data += e.address + ";" + e.ttl + "\n";
                            res.cork(() => {
                                res.writeStatus("200").writeHeader("Content-Type", "text/plain").end(data);
                            });
                        }
                    };
                    if (family === "6")
                        dns.resolve6(name, { ttl: true }, callback);
                    else
                        dns.resolve4(name, { ttl: true }, callback);
                }
                break;
            case "/dyn":
                {
                    const path = new URLSearchParams(query).get("p") || "";
                    if (path.length < 1) {
                        res.writeStatus("400").writeHeader("Content-Type", "text/plain").end("400 Bad Request", true);
                        return;
                    }
                    if (path in pages) {
                        res.writeStatus("200").writeHeader("Content-Type", "text/plain").end(pages[path]);
                        return;
                    }
                    switch (path.slice(0, 3)) {
                        case "/u/":
                            {
                                const uid = path.slice(3);
                                if (uid.length < 50) {
                                    optUserInfo(uid).then((info) => {
                                        if (!res.aborted) {
                                            res.cork(() => {
                                                if (info != null)
                                                    res.writeStatus("301").writeHeader("Content-Type", "text/plain").writeHeader("Location", "/@" + info.id).end("301 Moved Permanently");
                                                else
                                                    res.writeStatus("404").writeHeader("Content-Type", "text/plain").end("404 Not Found");
                                            });
                                        }
                                    });
                                    return;
                                }
                            }
                            break;
                        case "/g/":
                            {
                                const id = parseInt(path.slice(3), 36);
                                if (Number.isSafeInteger(id) && id > 0) {
                                    for (const game of gameList) {
                                        if (game.date === id) {
                                            res.writeStatus("301").writeHeader("Content-Type", "text/plain").writeHeader("Location", "/" + id.toString(36)).end("301 Moved Permanently");
                                            return;
                                        }
                                    }
                                }
                            }
                            break;
                        case "/v/":
                            // return 404
                            break;
                        default:
                            if (path.slice(0, 2) === "/@") {
                                const user = path.slice(2);
                                if (user.length <= 50) {
                                    optGet(idDB, user).then((uid) => {
                                        if (!res.aborted) {
                                            res.cork(() => {
                                                if (uid != null) {
                                                    res.writeStatus("200").writeHeader("Content-Type", "text/plain").end(nettleTemplate
                                                        .replace("$KW", "")
                                                        .replace("$DESC", "View @" + user + "'s profile at NettleWeb; Join NettleWeb today to play, chat and share within our community!")
                                                        .replace("$LINK", "https://nettleweb.com/@" + user)
                                                        .replace("$TITLE", "NettleWeb")
                                                        .replace("$CONTENT", "<h1> - NettleWeb -  User Profile -- @" + user + "</h1><hr /><br /><div>Loading...</div>"));
                                                }
                                                else
                                                    res.writeStatus("404").writeHeader("Content-Type", "text/plain").end("404 Not Found");
                                            });
                                        }
                                    });
                                    return;
                                }
                            }
                            else if (path.slice(0, 6) === "/join/") {
                                const code = path.slice(6);
                                if (code.length === 12) {
                                    const chId = optGet(groupCodeDB, code);
                                    if (chId != null) {
                                        res.writeStatus("200").writeHeader("Content-Type", "text/plain").writeHeader("X-Robots-Tag", "noindex").end(nettleTemplate
                                            .replace("$KW", "")
                                            .replace("$DESC", "Join the private group channel through this invite!")
                                            .replace("$LINK", "https://nettleweb.com/join/" + code)
                                            .replace("$TITLE", "NettleWeb")
                                            .replace("$CONTENT", "<div>Loading...</div>"));
                                        return;
                                    }
                                }
                            }
                            else if (path.slice(0, 7) === "/reset/") {
                                const token = path.slice(7);
                                if (token.length === 256) {
                                    res.writeStatus("200").writeHeader("Content-Type", "text/plain").writeHeader("X-Robots-Tag", "noindex").end(nettleTemplate
                                        .replace("$KW", "")
                                        .replace("$DESC", "")
                                        .replace("$LINK", "https://nettleweb.com/")
                                        .replace("$TITLE", "NettleWeb")
                                        .replace("$CONTENT", "<div>Loading...</div>"));
                                    return;
                                }
                            }
                            else if (path.indexOf(".", 1) < 0 && path.indexOf("/", 1) < 0 && path.length > 4 && path.length < 20) {
                                const id = parseInt(path.slice(1), 36);
                                if (Number.isSafeInteger(id) && id > 0) {
                                    for (const { name, date, desc } of gameList) {
                                        if (date === id) {
                                            const esn = escapeHTML(name);
                                            let n = "<h1>" + esn + "</h1><br /><div>Loading...</div><br /><h2>About this game</h2><p>" + escapeHTML(desc) + "</p><br /><h2>Comments</h2><div>Loading...</div><br /><h2>More Games</h2>";
                                            let i = Math.floor(Math.random() * (gameList.length - 7));
                                            for (const game of gameList.slice(i, i + 5))
                                                n += "<div><a href=\"/" + game.date.toString(36) + "\">" + escapeHTML(game.name) + "</a></div>";
                                            res.writeStatus("200").writeHeader("Content-Type", "text/plain").end(nettleTemplate
                                                .replace("$KW", "")
                                                .replace("$DESC", "Play " + esn + " online for free at NettleWeb! No plugins/download required. " + escapeHTML(desc.slice(0, 100)) + "...")
                                                .replace("$LINK", "https://nettleweb.com/" + id.toString(36))
                                                .replace("$TITLE", esn + " - NettleWeb")
                                                .replace("$CONTENT", n + "<br /><br /><div>Loading...</div><br />"));
                                            return;
                                        }
                                    }
                                }
                            }
                            break;
                    }
                    res.writeStatus("404").writeHeader("Content-Type", "text/plain").end("404 Not Found");
                }
                break;
            case "/user.jpg":
                {
                    const id = new URLSearchParams(query).get("q") || "";
                    if (id.length < 1 || id.length > 50) {
                        res.writeStatus("400").writeHeader("Content-Type", "text/plain").end("400 Bad Request", true);
                        return;
                    }
                    const path = "./local/avatar/" + id + ".jpg";
                    if (fs.existsSync(path))
                        res.writeStatus("200").writeHeader("Content-Type", "image/jpeg").end(fs.readFileSync(path));
                    else
                        res.writeStatus("200").writeHeader("Content-Type", "image/jpeg").end(defaultAvatar);
                }
                break;
            case "/prev.jpg":
                {
                    const id = new URLSearchParams(query).get("q") || "";
                    if (id.length < 8 || id.length > 20) {
                        res.writeStatus("400").writeHeader("Content-Type", "text/plain").end("400 Bad Request", true);
                        return;
                    }
                    const path = "./local/previews/" + id + ".jpg";
                    if (fs.existsSync(path))
                        res.writeStatus("200").writeHeader("Content-Type", "image/jpeg").end(fs.readFileSync(path));
                    else
                        res.writeStatus("404").writeHeader("Content-Type", "text/plain").end("404 Not Found");
                }
                break;
            case "/robots.txt":
                res.writeStatus("200").writeHeader("Content-Type", "text/plain").end("User-agent: *\nDisallow: /\n");
                break;
            case "/favicon.ico":
                res.writeStatus("200").writeHeader("Content-Type", "image/x-icon").end(favicon);
                break;
            default:
                res.writeStatus("404").writeHeader("Content-Type", "text/plain").end("404 Not Found");
                break;
        }
    }
    else
        res.writeStatus("301").writeHeader("Content-Type", "text/plain").writeHeader("Location", "https://nettleweb.com/").end("301 Moved Permanently");
}
async function genID(ml) {
    const latest = parseInt(await optGet(userDB, "__id_latest") || "0", 36) || 0;
    await userDB.put("__id_latest", (latest + 1).toString(36));
    return (ml ? latest + 1e10 : latest).toString(10);
}
async function optGet(db, key) {
    try {
        return await db.get(key) || null;
    }
    catch (err) {
        return null;
    }
}
async function optUserInfo(uid) {
    try {
        return JSON.parse(await userDB.get(uid) || "null");
    }
    catch (err) {
        return null;
    }
}
async function putUserInfo(uid, info) {
    await userDB.put(uid, JSON.stringify(info, void 0, "\t"));
}
async function fetchCDN(buf, sid, ext) {
    const url = new URL("https://cdn.unbioctium.com/upload");
    url.searchParams.set("k", config.uploadKey);
    if (sid.length > 0)
        url.searchParams.set("s", sid);
    if (ext.length > 0)
        url.searchParams.set("e", ext);
    try {
        const res = await fetch(url.href, {
            body: buf,
            method: "POST",
            signal: AbortSignal.timeout(10000)
        });
        if (!res.ok)
            throw new Error("Remote returned error status code: " + res.status);
        if (res.headers.get("content-type") !== "text/plain")
            throw new Error("Remote returned invalid response message.");
        return await res.text();
    }
    catch (err) {
        console.error(err);
        return null;
    }
}
async function fetchJSON(url) {
    try {
        const res = await fetch(url, {
            method: "GET",
            signal: AbortSignal.timeout(8000),
            headers: {
                "Accept": "application/json"
            }
        });
        return res.ok ? JSON.parse(await res.text()) : null;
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
            signal: AbortSignal.timeout(8000),
            headers: {
                "Accept": "application/json"
            }
        });
        return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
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
    if (uid != null) {
        const info = await optUserInfo(uid);
        if (info == null)
            throw new Error("Internal database error.");
        if (info.totpkey == null)
            return info.secrets;
        else
            return twoFactorTokens[info.secrets] = crypto.getRandomValues(Buffer.alloc(32)).toString("base64");
    }
    // generate uid
    uid = await genID();
    // generate username
    let id;
    {
        const i = email.indexOf("@", 4);
        if (i >= 4)
            id = email.slice(0, Math.min(i, 20));
        else
            id = email.slice(0, i) + Date.now().toString(36);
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
        bio: null,
        uid: uid,
        vip: null,
        name: user.name || "",
        email: email,
        paycc: null,
        secrets: secrets,
        paydesc: null,
        totpkey: null,
        password: null
    });
    // save user avatar
    {
        const buf = await fetchBuffer(user.picture);
        if (buf != null) {
            fs.writeFileSync("./local/avatar/" + uid + ".jpg", buf, {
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
    if (info.totpkey == null)
        return info.secrets;
    else
        return twoFactorTokens[info.secrets] = crypto.getRandomValues(Buffer.alloc(32)).toString("base64");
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
            const uid = (await genID(true));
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
                bio: null,
                uid: uid,
                vip: null,
                name: "",
                email: email,
                paycc: null,
                secrets: secrets,
                paydesc: null,
                totpkey: null,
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
async function handleRevokeSecrets(secrets) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const info = await optUserInfo(uid);
    if (info == null)
        throw new Error("Internal database error");
    // delete old access token
    await secretsDB.del(secrets);
    // generate new access token
    secrets = "";
    for (const n of crypto.getRandomValues(new Uint8Array(new ArrayBuffer(1024), 0, 1024)))
        secrets += n.toString(16).padStart(2, "0");
    // save new access token
    secretsDB.put(secrets, uid);
    info.secrets = secrets;
    await putUserInfo(uid, info);
    // return new access token to the client
    return secrets;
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
    let code = "";
    for (const n of crypto.getRandomValues(new Uint8Array(new ArrayBuffer(128), 0, 128)))
        code += n.toString(16).padStart(2, "0");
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
async function handleResetPassword2(token, pass) {
    if (typeof token !== "string" || token.length !== 256)
        throw new Error("Invalid token");
    if (typeof pass !== "string" || pass.length < 8 || pass.length > 30)
        throw new Error("Invalid password");
    const now = Date.now();
    for (let i = 0; i < verifyEmailCodes.length; i++) {
        const it = verifyEmailCodes[i];
        if ("uid" in it && it.code === token) {
            if ((now - it.date) > 300000)
                break;
            verifyEmailCodes.splice(i, 1);
            const uid = it.uid;
            const info = await optUserInfo(uid);
            if (info == null)
                throw new Error("Internal database error");
            info.password = pass;
            await putUserInfo(uid, info);
            return;
        }
    }
    throw new Error("Token invalid or expired");
}
async function handleEnableTwoFactor(secrets, key, otp) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof key !== "string" || key.length !== 56)
        throw new Error("Invalid key");
    if (typeof otp !== "string" || otp.length !== 6)
        throw new Error("Invalid OTP");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const info = await optUserInfo(uid);
    if (info == null)
        throw new Error("Internal database error");
    const time = Date.now();
    if (generateTOTP(key, time) !== otp && generateTOTP(key, time - 30000) !== otp)
        throw new Error("Incorrect verification code");
    info.totpkey = key;
    await putUserInfo(uid, info);
}
async function handleVerifyTwoFactor(token, otp) {
    if (typeof token !== "string" || token.length < 32)
        throw new Error("Invalid token");
    if (typeof otp !== "string" || otp.length !== 6)
        throw new Error("Invalid OTP");
    for (const k of Object.keys(twoFactorTokens)) {
        const value = twoFactorTokens[k];
        if (token === value) {
            token = k;
            break;
        }
    }
    const uid = await optGet(secretsDB, token);
    if (uid == null)
        throw new Error("Invalid credentials");
    const info = await optUserInfo(uid);
    if (info == null)
        throw new Error("Internal database error");
    const key = info.totpkey;
    const time = Date.now();
    if (key == null)
        throw new Error("TOTP key not set for this user");
    if (generateTOTP(key, time) !== otp && generateTOTP(key, time - 30000) !== otp)
        throw new Error("Incorrect verification code");
    return token;
}
async function handleDisableTwoFactor(secrets, otp) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof otp !== "string" || otp.length !== 6)
        throw new Error("Invalid OTP");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const info = await optUserInfo(uid);
    if (info == null)
        throw new Error("Internal database error");
    const key = info.totpkey;
    const time = Date.now();
    if (key == null)
        throw new Error("TOTP key not set for this user");
    if (generateTOTP(key, time) !== otp && generateTOTP(key, time - 30000) !== otp)
        throw new Error("Incorrect verification code");
    info.totpkey = null;
    await putUserInfo(uid, info);
}
async function handleUserInfo(uid) {
    if (typeof uid !== "string" || uid.length < 1 || uid.length > 50)
        throw new Error("Invalid UID");
    if (uid.charAt(0) === "@")
        uid = await optGet(idDB, uid.slice(1)) || "";
    if (uid.length < 1)
        throw new Error("User does not exist: " + uid);
    const info = await optUserInfo(uid);
    if (info == null)
        throw new Error("No matching users found: " + uid);
    return {
        id: info.id,
        uid: info.uid,
        bio: info.bio,
        vip: info.vip,
        icon: "https://secure.nettleweb.com/user.jpg?q=" + uid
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
    return {
        id: info.id,
        uid: info.uid,
        bio: info.bio,
        vip: info.vip,
        name: info.name,
        icon: "https://secure.nettleweb.com/user.jpg?q=" + uid,
        likes: (await optGet(userLikeDB, uid) || null)?.split(";").map((e) => parseInt(e, 36) || 0) || [],
        email: info.email,
        paycc: info.paycc,
        unread: (await optGet(notificationDB, "_$" + uid)) != null,
        paydesc: info.paydesc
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
async function handleChangeBio(secrets, bio) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof bio !== "string" || (bio = bio.trim()).length > 500)
        throw new Error("Invalid value");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const info = await optUserInfo(uid);
    if (info == null)
        throw new Error("Internal database error");
    info.bio = bio;
    await putUserInfo(uid, info);
}
async function handleChangeName(secrets, name) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof name !== "string" || (name = name.trim()).length > 30)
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
async function handleAddFriend(secrets, fuid) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof fuid !== "string" || fuid.length < 1 || fuid.length > 50)
        throw new Error("Invalid user ID");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    if (await optUserInfo(fuid) == null)
        throw new Error("User does not exist: " + fuid);
    const list = (await optGet(friendsDB, uid) || null)?.split(",") || [];
    const flist = (await optGet(friendsDB, fuid) || null)?.split(",") || [];
    if (list.indexOf(fuid) < 0) { // check to prevent duplicates
        const i2 = list.indexOf("?" + fuid);
        const i3 = list.indexOf("!" + fuid);
        if (i2 >= 0) { // requested, waiting to be accepted
            if (i3 >= 0 || flist.indexOf("?" + uid) < 0)
                throw new Error("Internal data error");
            // nothing to do here as already requested
        }
        else if (i3 >= 0) { // received a request, so we are accepting it
            const i = flist.indexOf("?" + uid);
            if (i < 0)
                throw new Error("Internal data error");
            list[i3] = fuid;
            flist[i] = uid;
            await friendsDB.put(uid, list.join(","));
            await friendsDB.put(fuid, flist.join(","));
        }
        else { // does not exist yet in any form, so we are creating a request
            for (const it of flist) {
                switch (it) {
                    case uid:
                    case "?" + uid:
                    case "!" + uid:
                        throw new Error("Internal data error");
                }
            }
            list.push("?" + fuid);
            flist.push("!" + uid);
            await friendsDB.put(uid, list.join(","));
            await friendsDB.put(fuid, flist.join(","));
            {
                const list = JSON.parse(await optGet(notificationDB, fuid) || "[]");
                list.unshift({
                    type: 4 /* NotifType.addfriend */,
                    date: Date.now(),
                    fuid: uid // not to be confused
                });
                while (list.length > 1000)
                    list.pop();
                await notificationDB.put(fuid, JSON.stringify(list, void 0, 0));
                await notificationDB.put("_$" + fuid, "1");
                sockets.get(fuid)?.send(Buffer.of(4));
            }
        }
    }
}
async function handleDelFriend(secrets, fuid) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof fuid !== "string" || fuid.length < 1 || fuid.length > 50)
        throw new Error("Invalid user ID");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    if (await optUserInfo(fuid) == null)
        throw new Error("User does not exist: " + fuid);
    const flist = (await optGet(friendsDB, fuid) || null)?.split(",") || [];
    const list = (await optGet(friendsDB, uid) || null)?.split(",") || [];
    const i1 = list.indexOf(fuid);
    const i2 = list.indexOf("?" + fuid);
    const i3 = list.indexOf("!" + fuid);
    if (i1 >= 0) {
        if (i2 >= 0 || i3 >= 0)
            throw new Error("Internal data error");
        const i = flist.indexOf(uid);
        if (i < 0)
            throw new Error("Internal data error");
        list.splice(i1, 1);
        flist.splice(i, 1);
        await friendsDB.put(uid, list.join(","));
        await friendsDB.put(fuid, flist.join(","));
    }
    else if (i2 >= 0) {
        if (i3 >= 0)
            throw new Error("Internal data error");
        const i = flist.indexOf("!" + uid);
        if (i < 0)
            throw new Error("Internal data error");
        list.splice(i2, 1);
        flist.splice(i, 1);
        await friendsDB.put(uid, list.join(","));
        await friendsDB.put(fuid, flist.join(","));
    }
    else if (i3 >= 0) {
        const i = flist.indexOf("?" + uid);
        if (i < 0)
            throw new Error("Internal data error");
        list.splice(i2, 1);
        flist.splice(i, 1);
        await friendsDB.put(uid, list.join(","));
        await friendsDB.put(fuid, flist.join(","));
    } // else nothing to do
}
async function handleGetFriends(secrets, index) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (!Number.isSafeInteger(index) || index < 0)
        throw new Error("Invalid index");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const list = (await optGet(friendsDB, uid) || null)?.split(",").slice(index, index + 10) || [];
    for (let i = 0; i < list.length; i++) {
        const uid = list[i];
        switch (uid[0]) {
            case "!":
                {
                    const e = await handleUserInfo(uid.slice(1));
                    e.state = 2;
                    list[i] = e;
                }
                break;
            case "?":
                {
                    const e = await handleUserInfo(uid.slice(1));
                    e.state = 1;
                    list[i] = e;
                }
                break;
            default:
                list[i] = await handleUserInfo(uid);
                break;
        }
    }
    return list;
}
async function handleGetChannels(secrets) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const list = (await optGet(channelsDB, uid) || null)?.split(",") || [];
    for (let i = 0; i < list.length; i++) {
        const [chId, unread] = list[i].split(";", 2);
        const info = await optGet(chnlInfoDB, chId) || "";
        if (info.length < 1)
            throw new Error("Internal chat database error. Missing channel: " + chId);
        const [name, users, mode, code] = info.split(";", 4);
        const ulist = users.split(",");
        const index = ulist.indexOf(uid, 0);
        if (index < 0)
            throw new Error("Internal chat database error. Missing owner UID");
        if (mode === "0")
            ulist.splice(index, 1);
        list[i] = {
            id: chId,
            name: name,
            mode: mode,
            code: code || "",
            users: ulist,
            unread: Boolean(unread)
        };
    }
    return list;
}
async function handleGetComments(id, bef, aft) {
    if (!Number.isSafeInteger(id) || id < 1640995200000 || id > Date.now())
        throw new Error("Invalid entry ID");
    const list = [];
    const msgDB = chatDB.sublevel("com_" + id.toString(36), {
        separator: "\0",
        keyEncoding: "utf8",
        valueEncoding: "utf8"
    });
    await msgDB.open({
        passive: false,
        errorIfExists: false,
        createIfMissing: true
    });
    const options = {
        limit: 20,
        reverse: true
    };
    if (typeof bef === "string") {
        if (bef.length !== 12)
            throw new Error("Invalid before message ID");
        options.lt = bef;
    }
    if (typeof aft === "string") {
        if (aft.length !== 12)
            throw new Error("Invalid after message ID");
        options.gt = aft;
    }
    for await (const [k, v] of msgDB.iterator(options)) {
        const [, uid, text] = v.split("\0", 3);
        const info = await handleUserInfo(uid);
        list.push({
            id: k,
            uid: uid,
            msg: text,
            vip: info.vip,
            user: info.id,
            icon: info.icon
        });
    }
    await msgDB.close();
    return list;
}
async function handleGetMessages(secrets, chId, bef, aft) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof chId !== "string" || chId.length < 2 || chId[0] !== "m")
        throw new Error("Invalid channel ID");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const info = await optGet(chnlInfoDB, chId);
    if (info == null)
        throw new Error("Channel does not exist: " + chId);
    if (info.split(";", 3)[1].split(",").indexOf(uid, 0) < 0)
        throw new Error("Invalid channel access: " + chId);
    {
        const list = (await optGet(channelsDB, uid) || null)?.split(",");
        if (list == null)
            throw new Error("Internal database error: missing channels");
        const length = list.length;
        for (let i = 0; i < length; i++) {
            const channel = list[i];
            let end = channel.indexOf(";", 1);
            if (end < 1)
                end = channel.length;
            if (channel.slice(0, end) === chId) {
                list[i] = chId; // remove unread attribute
                break;
            }
        }
        await channelsDB.put(uid, list.join(","));
    }
    const list = [];
    const msgDB = chatDB.sublevel("msg_" + chId, {
        separator: "\0",
        keyEncoding: "utf8",
        valueEncoding: "utf8"
    });
    await msgDB.open({
        passive: false,
        errorIfExists: false,
        createIfMissing: true
    });
    const options = {
        limit: 20,
        reverse: true
    };
    if (typeof bef === "string") {
        if (bef.length !== 12)
            throw new Error("Invalid before message ID");
        options.lt = bef;
    }
    if (typeof aft === "string") {
        if (aft.length !== 12)
            throw new Error("Invalid after message ID");
        options.gt = aft;
    }
    for await (const [k, v] of msgDB.iterator(options)) {
        const [, uid, text] = v.split("\0", 3);
        const { id, vip, icon } = await handleUserInfo(uid);
        if (text.startsWith("<insfile>\x7f") && text.endsWith("\x7f</insfile>")) {
            list.push({
                id: k,
                uid: uid,
                msg: "",
                vip: vip,
                user: id,
                icon: icon,
                files: text.slice(10, text.length - 11).split(":").map((e) => {
                    const [name, type, url] = e.split(";", 3);
                    return {
                        name: name,
                        type: type,
                        url: new URL(url, "https://cdn.unbioctium.com/").href
                    };
                })
            });
        }
        else {
            list.push({
                id: k,
                uid: uid,
                msg: text,
                vip: vip,
                user: id,
                icon: icon,
                files: []
            });
        }
    }
    await msgDB.close();
    return list;
}
async function handlePostComment(secrets, id, text) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (!Number.isSafeInteger(id) || id < 1640995200000 || id > Date.now())
        throw new Error("Invalid entry ID");
    if (typeof text !== "string" || ((text = text.trim())).length < 1 || text.length > 1000)
        throw new Error("Invalid message content");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const info = await optUserInfo(uid);
    if (info == null)
        throw new Error("Internal database error");
    const { id: user, vip } = info;
    const channel = id.toString(36);
    const latest = parseInt(await optGet(chatDB, "_c" + channel) || "0", 36) || 0;
    const msgId = latest.toString(10).padStart(12, "0");
    {
        const msgDB = chatDB.sublevel("com_" + channel, {
            separator: "\0",
            keyEncoding: "utf8",
            valueEncoding: "utf8"
        });
        await msgDB.open({
            passive: false,
            errorIfExists: false,
            createIfMissing: true
        });
        await msgDB.put(msgId, channel + "\0" + uid + "\0" + text);
        await msgDB.close();
    }
    await chatDB.put("_c" + channel, (latest + 1).toString(36));
    for (const mention of text.match(mentionRegex) || []) {
        const user = mention.slice(1, 30);
        const fuid = await optGet(idDB, user);
        if (fuid != null) {
            const list = JSON.parse(await optGet(notificationDB, fuid) || "[]");
            list.unshift({
                type: 3 /* NotifType.mentionc */,
                date: Date.now(),
                fuid: uid, // not to be confused
                game: id
            });
            while (list.length > 1000)
                list.pop();
            await notificationDB.put(fuid, JSON.stringify(list, void 0, 0));
            await notificationDB.put("_$" + fuid, "1");
            sockets.get(fuid)?.send(Buffer.of(4));
        }
    }
    const buf = Buffer.from("\x05" + JSON.stringify([id, {
            id: msgId,
            msg: text,
            uid: uid,
            vip: vip,
            user: user,
            icon: "https://secure.nettleweb.com/user.jpg?q=" + uid
        }], void 0, 0), "utf-8");
    for (const socket of sockets.values())
        socket.send(buf, { compress: true });
}
async function handlePostMessage(secrets, chId, text) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof chId !== "string" || chId.length < 2)
        throw new Error("Invalid channel ID");
    if (typeof text !== "string" || ((text = text.trim())).length < 1 || text.length > 1000)
        throw new Error("Invalid message content");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const info = await optUserInfo(uid);
    if (info == null)
        throw new Error("Internal database error");
    const { id, vip } = info;
    const icon = "https://secure.nettleweb.com/user.jpg?q=" + uid;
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
        const msgId = msg.id;
        await msg.suppressEmbeds(true);
        await msgDB.put(msgId, uid);
        for (const mention of text.match(mentionRegex) || []) {
            const user = mention.slice(1, 30);
            const fuid = await optGet(idDB, user);
            if (fuid != null) {
                const list = JSON.parse(await optGet(notificationDB, fuid) || "[]");
                list.unshift({
                    type: 2 /* NotifType.mention */,
                    date: Date.now(),
                    chId: chId,
                    fuid: uid // not to be confused
                });
                while (list.length > 1000)
                    list.pop();
                await notificationDB.put(fuid, JSON.stringify(list, void 0, 0));
                await notificationDB.put("_$" + fuid, "1");
                sockets.get(fuid)?.send(Buffer.of(4));
            }
        }
        const buf = Buffer.from("\x07" + JSON.stringify([chId, {
                id: msgId,
                msg: text,
                uid: uid,
                vip: vip,
                user: id,
                icon: icon,
                files: []
            }], void 0, 0), "utf-8");
        for (const socket of sockets.values())
            socket.send(buf, { compress: true });
    }
    else {
        const chInfo = await optGet(chnlInfoDB, chId);
        if (chInfo == null)
            throw new Error("Channel does not exist: " + chId);
        const parts = chInfo.split(";", 3);
        const users = parts[1].split(",");
        const index = users.indexOf(uid, 0);
        if (index < 0)
            throw new Error("Invalid channel access: " + chId);
        const latest = parseInt(await optGet(chatDB, chId) || "", 36) || 0;
        const msgId = latest.toString(10).padStart(12, "0");
        {
            const msgDB = chatDB.sublevel("msg_" + chId, {
                separator: "\0",
                keyEncoding: "utf8",
                valueEncoding: "utf8"
            });
            await msgDB.open({
                passive: false,
                errorIfExists: false,
                createIfMissing: true
            });
            await msgDB.put(msgId, chId + "\0" + uid + "\0" + text);
            await msgDB.close();
        }
        await chatDB.put(chId, (latest + 1).toString(36));
        const buf = Buffer.from("\x07" + JSON.stringify([chId, {
                id: msgId,
                msg: text,
                uid: uid,
                vip: vip,
                user: id,
                icon: icon,
                files: []
            }], void 0, 0), "utf-8");
        for (const user of users) { // push channel to the first
            const list = (await optGet(channelsDB, user) || null)?.split(",");
            if (list == null)
                throw new Error("Internal database error: missing channels");
            const length = list.length;
            for (let i = 0; i < length; i++) {
                const [id] = list[i].split(";", 2);
                if (id === chId) {
                    list.splice(i, 1);
                    break;
                }
            }
            list.unshift(user === uid ? chId : chId + ";u");
            await channelsDB.put(user, list.join(","));
        }
        if (parts[2] === "0") { // dm channel
            const fuid = users[index === 0 ? 1 : 0];
            const list = JSON.parse(await optGet(notificationDB, fuid) || "[]");
            list.unshift({
                type: 1 /* NotifType.message */,
                date: Date.now(),
                fuid: uid // not to be confused
            });
            while (list.length > 1000)
                list.pop();
            await notificationDB.put(fuid, JSON.stringify(list, void 0, 0));
            await notificationDB.put("_$" + fuid, "1");
            {
                const sock = sockets.get(fuid);
                if (sock != null) {
                    sock.send(Buffer.of(4), { compress: false });
                    sock.send(buf, { compress: true });
                }
            }
            // emit to sender is required by client gui
            sockets.get(uid)?.send(buf, { compress: true });
        }
        else { // group channel
            for (const mention of text.match(mentionRegex) || []) {
                const user = mention.slice(1, 30);
                const fuid = await optGet(idDB, user);
                if (fuid != null && users.indexOf(fuid) >= 0) {
                    const list = JSON.parse(await optGet(notificationDB, fuid) || "[]");
                    list.unshift({
                        type: 2 /* NotifType.mention */,
                        date: Date.now(),
                        chId: chId,
                        fuid: uid // not to be confused
                    });
                    while (list.length > 1000)
                        list.pop();
                    await notificationDB.put(fuid, JSON.stringify(list, void 0, 0));
                    await notificationDB.put("_$" + fuid, "1");
                    sockets.get(fuid)?.send(Buffer.of(4));
                }
            }
            for (const uid of users)
                sockets.get(uid)?.send(buf, { compress: true });
        }
    }
}
async function handleEditComment(secrets, msgId, id, text) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof msgId !== "string" || msgId.length < 4)
        throw new Error("Invalid message ID");
    if (!Number.isSafeInteger(id) || id < 1640995200000 || id > Date.now())
        throw new Error("Invalid entry ID");
    if (typeof text !== "string" || ((text = text.trim())).length > 1000)
        throw new Error("Invalid message content");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const chId = id.toString(36);
    {
        const msgDB = chatDB.sublevel("com_" + chId, {
            separator: "\0",
            keyEncoding: "utf8",
            valueEncoding: "utf8"
        });
        await msgDB.open({
            passive: false,
            errorIfExists: false,
            createIfMissing: true
        });
        const msg = await optGet(msgDB, msgId);
        if (msg == null)
            throw new Error("Message does not exist: " + msgId);
        if (msg.split("\0", 3)[1] !== uid)
            throw new Error("Invalid message access");
        await msgDB.put(msgId, chId + "\0" + uid + "\0" + (text ||= "[Comment Deleted]"));
        await msgDB.close();
    }
    const buf = Buffer.from("\x06" + JSON.stringify([id, msgId, text], void 0, 0), "utf-8");
    for (const socket of sockets.values())
        socket.send(buf, { compress: true });
}
async function handleEditMessage(secrets, msgId, chId, text) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof msgId !== "string" || msgId.length < 4)
        throw new Error("Invalid message ID");
    if (typeof chId !== "string" || chId.length < 2)
        throw new Error("Invalid channel ID");
    if (typeof text !== "string" || ((text = text.trim())).length > 1000)
        throw new Error("Invalid message content");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const info = await optUserInfo(uid);
    if (info == null)
        throw new Error("Internal database error");
    if (chId.charAt(0) !== "m") {
        if (await optGet(msgDB, msgId) !== uid)
            throw new Error("Invalid message access");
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
        if (text.length > 0) {
            await (await channel.messages.edit(msgId, {
                content: "**" + info.id + ":**\n" + text,
                allowedMentions: {
                    parse: [],
                    roles: [],
                    users: []
                }
            })).suppressEmbeds(true);
            const buf = Buffer.from("\x09" + JSON.stringify([chId, msgId, text], void 0, 0), "utf-8");
            for (const socket of sockets.values())
                socket.send(buf, { compress: true });
        }
        else {
            await channel.messages.delete(msgId);
            const buf = Buffer.from("\x08" + JSON.stringify([chId, msgId], void 0, 0), "utf-8");
            for (const socket of sockets.values())
                socket.send(buf, { compress: true });
        }
    }
    else {
        const chInfo = await optGet(chnlInfoDB, chId);
        if (chInfo == null)
            throw new Error("Channel does not exist: " + chId);
        const parts = chInfo.split(";", 3);
        const users = parts[1].split(",");
        const index = users.indexOf(uid, 0);
        if (index < 0)
            throw new Error("Invalid channel access: " + chId);
        {
            const msgDB = chatDB.sublevel("msg_" + chId, {
                separator: "\0",
                keyEncoding: "utf8",
                valueEncoding: "utf8"
            });
            await msgDB.open({
                passive: false,
                errorIfExists: false,
                createIfMissing: true
            });
            const msg = await optGet(msgDB, msgId);
            if (msg == null)
                throw new Error("Message does not exist: " + msgId);
            if ((parts[2] === "0" || uid !== users[0]) && msg.split("\0", 3)[1] !== uid)
                throw new Error("Invalid message access");
            await msgDB.put(msgId, chId + "\0" + uid + "\0" + (text ||= "[Message Deleted]"));
            await msgDB.close();
        }
        const buf = Buffer.from("\x09" + JSON.stringify([chId, msgId, text], void 0, 0), "utf-8");
        for (const uid of users)
            sockets.get(uid)?.send(buf, { compress: true });
    }
}
async function handleNewDMChannel(secrets, user) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof user !== "string" || user.length < 1 || user.length > 50)
        throw new Error("Invalid user ID");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    if (await optUserInfo(user) == null)
        throw new Error("User does not exist: " + user);
    const chId = "m" + await genID();
    {
        const list = await optGet(channelsDB, uid);
        await channelsDB.put(uid, list == null ? chId : list + "," + chId);
    }
    {
        const list = await optGet(channelsDB, user);
        await channelsDB.put(user, list == null ? chId : list + "," + chId);
    }
    await chnlInfoDB.put(chId, "dm_channel;" + uid + "," + user + ";0");
    return chId;
}
async function handleNewGroupChat(secrets, name) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof name !== "string" || name.length < 2 || name.length > 30 || name.indexOf(";", 0) >= 0)
        throw new Error("Invalid channel name");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const chId = "m" + await genID();
    const code = genGroupCode();
    const text = `Welcome to ${name}! This is the beginning of this channel.

You can invite more people into your group by sharing the link below:
Invite Code: ${code}
Invite Link: https://nettleweb.com/join/${code}
`;
    {
        const list = await optGet(channelsDB, uid);
        await channelsDB.put(uid, list == null ? chId : list + "," + chId);
    }
    {
        const msgDB = chatDB.sublevel("msg_" + chId, {
            separator: "\0",
            keyEncoding: "utf8",
            valueEncoding: "utf8"
        });
        await msgDB.open({
            passive: false,
            errorIfExists: false,
            createIfMissing: true
        });
        await msgDB.put("000000000000", chId + "\0" + uid + "\0" + text);
        await msgDB.close();
    }
    await chatDB.put(chId, "1");
    await chnlInfoDB.put(chId, name + ";" + uid + ";1;" + code);
    await groupCodeDB.put(code, chId);
    return {
        id: chId,
        name: name,
        code: code,
        users: [uid]
    };
}
async function handleGetGroupInfo(code) {
    if (typeof code !== "string" || code.length !== 12)
        throw new Error("Invalid invite code");
    const chId = await optGet(groupCodeDB, code);
    if (chId == null)
        throw new Error("Invite code invalid or expired");
    const chInfo = await optGet(chnlInfoDB, chId);
    if (chInfo == null)
        throw new Error("Internal chat database error. Missing channel: " + chId);
    const [name, users, mode] = chInfo.split(";", 3);
    if (mode !== "1")
        throw new Error("Invalid channel type");
    return {
        id: chId,
        name: name,
        // only return the number of users here for better protection
        users: users.split(",").length
    };
}
async function handleGetGroupUsers(secrets, chId, i) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof chId !== "string" || chId.length < 2)
        throw new Error("Invalid channel ID");
    if (!Number.isSafeInteger(i) || i < 0)
        throw new Error("Invalid user index");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const chInfo = await optGet(chnlInfoDB, chId);
    if (chInfo == null)
        throw new Error("Channel does not exist: " + chId);
    const users = chInfo.split(";", 3)[1].split(",");
    if (users.indexOf(uid, 0) < 0)
        throw new Error("Invalid channel access");
    const list = users.slice(i, i + 10);
    for (let i = 0; i < list.length; i++)
        list[i] = await handleUserInfo(list[i]);
    return list;
}
async function handleKickGroupUser(secrets, chId, fuid) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof chId !== "string" || chId.length < 2)
        throw new Error("Invalid channel ID");
    if (typeof fuid !== "string" || fuid.length < 1 || fuid.length > 50)
        throw new Error("Invalid user ID");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const chInfo = await optGet(chnlInfoDB, chId);
    if (chInfo == null)
        throw new Error("Channel does not exist: " + chId);
    const parts = chInfo.split(";", 4);
    if (parts[2] !== "1")
        throw new Error("Invalid channel type");
    const users = parts[1].split(",");
    if (users[0] !== uid)
        throw new Error("Invalid channel access");
    const index = users.indexOf(fuid, 0);
    if (index < 0)
        return; // nothing to do as the user is not in the group
    users.splice(index, 1);
    await chnlInfoDB.put(chId, parts[0] + ";" + users.join(",") + ";1;" + parts[3]);
    {
        const list = (await optGet(channelsDB, fuid) || null)?.split(",");
        if (list == null)
            throw new Error("Internal chat database error");
        const index = list.indexOf(chId, 0);
        if (index < 0)
            throw new Error("Internal chat database error: invalid user state");
        list.splice(index, 1);
        await channelsDB.put(fuid, list.join(","));
    }
}
async function handleJoinGroupChat(secrets, code) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof code !== "string" || code.length !== 12)
        throw new Error("Invalid invite code");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const chId = await optGet(groupCodeDB, code);
    if (chId == null)
        throw new Error("Invite code invalid or expired");
    const chInfo = await optGet(chnlInfoDB, chId);
    if (chInfo == null)
        throw new Error("Internal chat database error. Missing channel: " + chId);
    const parts = chInfo.split(";", 3);
    const users = (parts[1] || null)?.split(",") || [];
    const info = {
        id: chId,
        name: parts[0],
        mode: "1",
        users: users
    };
    if (users.indexOf(uid, 0) >= 0)
        return info; // prevent duplicated members
    users.push(uid);
    await chnlInfoDB.put(chId, parts[0] + ";" + users.join(",") + ";1;" + code);
    {
        const list = (await optGet(channelsDB, uid) || null)?.split(",");
        if (list != null && list.length > 0) {
            list.push(chId);
            await channelsDB.put(uid, list.join(","));
        }
        else
            await channelsDB.put(uid, chId);
    }
    return info;
}
async function handleLeaveGroupChat(secrets, chId) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof chId !== "string" || chId.length < 2)
        throw new Error("Invalid channel ID");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const chInfo = await optGet(chnlInfoDB, chId);
    if (chInfo == null)
        throw new Error("Channel does not exist: " + chId);
    {
        const parts = chInfo.split(";", 4);
        if (parts[2] !== "1")
            throw new Error("Invalid channel type");
        const users = parts[1].split(",");
        const index = users.indexOf(uid, 0);
        if (index < 0)
            return; // nothing to do as the user is not in the group
        users.splice(index, 1);
        await chnlInfoDB.put(chId, parts[0] + ";" + users.join(",") + ";1;" + parts[3]);
    }
    {
        const list = (await optGet(channelsDB, uid) || null)?.split(",");
        if (list == null)
            throw new Error("Internal chat database error");
        const index = list.indexOf(chId, 0);
        if (index < 0)
            throw new Error("Internal chat database error: invalid user state");
        list.splice(index, 1);
        await channelsDB.put(uid, list.join(","));
    }
}
async function handleChangeGroupName(secrets, chId, name) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof chId !== "string" || chId.length < 2)
        throw new Error("Invalid channel ID");
    if (typeof name !== "string" || name.length < 2 || name.length > 30 || name.indexOf(";", 0) >= 0)
        throw new Error("Invalid channel name");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const chInfo = await optGet(chnlInfoDB, chId);
    if (chInfo == null)
        throw new Error("Channel does not exist: " + chId);
    const parts = chInfo.split(";", 4);
    if (parts[2] !== "1")
        throw new Error("Invalid channel type");
    const users = parts[1].split(",");
    if (users[0] !== uid)
        throw new Error("Invalid channel access");
    await chnlInfoDB.put(chId, name + ";" + users.join(",") + ";1;" + parts[3]);
}
async function handlePostFileMessage(secrets, chId, files) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof chId !== "string" || chId.length < 2)
        throw new Error("Invalid channel ID");
    if (!Array.isArray(files) || files.length < 1 || files.length > 10)
        throw new Error("Invalid attachment data");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const info = await optUserInfo(uid);
    if (info == null)
        throw new Error("Internal database error");
    const { id, vip } = info;
    const icon = "https://secure.nettleweb.com/user.jpg?q=" + uid;
    if (chId.charAt(0) !== "m") {
        const channel = await client.channels.fetch(chId, {
            cache: true,
            force: true,
            allowUnknownGuild: false
        });
        if (channel == null)
            throw new Error("Failed to resolve channel: " + chId);
        if (channel.type !== discord.ChannelType.GuildText)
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
        await msg.suppressEmbeds(true);
        await msgDB.put(msgId, uid);
        const buf = Buffer.from("\x07" + JSON.stringify([chId, {
                id: msgId,
                msg: "",
                uid: uid,
                vip: vip,
                user: id,
                icon: icon,
                files: Array.from(msg.attachments.values(), (f) => ({
                    type: f.contentType || "application/octet-stream",
                    name: f.name,
                    url: f.url
                }))
            }], void 0, 0), "utf-8");
        for (const socket of sockets.values())
            socket.send(buf, { compress: true });
    }
    else {
        const chInfo = await optGet(chnlInfoDB, chId);
        if (chInfo == null)
            throw new Error("Channel does not exist: " + chId);
        const parts = chInfo.split(";", 3);
        const users = parts[1].split(",");
        const index = users.indexOf(uid, 0);
        if (index < 0)
            throw new Error("Invalid channel access: " + chId);
        for (let i = 0; i < files.length; i++) {
            const file = files[i];
            const name = file.name;
            const ext = Path.extname(name);
            const url = await fetchCDN(file.attachment, "", (ext !== "." && ext.length < 10 && userRegex.test(ext.slice(1))) ? ext : "null");
            if (url == null)
                throw new Error("Failed to upload file to storage server.");
            if (url.slice(0, 3) !== "/r/")
                throw new Error("Storage server returned invalid response.");
            files[i] = name + ";" + ((await fetchBuffer("https://cdn.unbioctium.com/mime?f=file" + ext))?.toString("utf-8") || "application/octet-stream") + ";" + url;
        }
        const latest = parseInt(await optGet(chatDB, chId) || "", 36) || 0;
        const msgId = latest.toString(10).padStart(12, "0");
        {
            const msgDB = chatDB.sublevel("msg_" + chId, {
                separator: "\0",
                keyEncoding: "utf8",
                valueEncoding: "utf8"
            });
            await msgDB.open({
                passive: false,
                errorIfExists: false,
                createIfMissing: true
            });
            await msgDB.put(msgId, chId + "\0" + uid + "\0<insfile>\x7f" + files.join(":") + "\x7f</insfile>");
            await msgDB.close();
        }
        await chatDB.put(chId, (latest + 1).toString(36));
        for (let i = 0; i < files.length; i++) {
            const [name, type, url] = files[i].split(";", 3);
            files[i] = {
                name: name,
                type: type,
                url: new URL(url, "https://cdn.unbioctium.com/").href
            };
        }
        for (const user of users) { // push channel to the first
            const list = (await optGet(channelsDB, user) || null)?.split(",");
            if (list == null)
                throw new Error("Internal database error: missing channels");
            const length = list.length;
            for (let i = 0; i < length; i++) {
                const [id] = list[i].split(";", 2);
                if (id === chId) {
                    list.splice(i, 1);
                    break;
                }
            }
            list.unshift(user === uid ? chId : chId + ";u");
            await channelsDB.put(user, list.join(","));
        }
        const buf = Buffer.from("\x07" + JSON.stringify([chId, {
                id: msgId,
                msg: "",
                uid: uid,
                vip: vip,
                user: id,
                icon: icon,
                files: files
            }], void 0, 0), "utf-8");
        if (parts[2] === "0") { // dm channel
            const fuid = users[index === 0 ? 1 : 0];
            const list = JSON.parse(await optGet(notificationDB, fuid) || "[]");
            list.unshift({
                type: 1 /* NotifType.message */,
                date: Date.now(),
                fuid: uid // not to be confused
            });
            while (list.length > 1000)
                list.pop();
            await notificationDB.put(fuid, JSON.stringify(list, void 0, 0));
            await notificationDB.put("_$" + fuid, "1");
            {
                const sock = sockets.get(fuid);
                if (sock != null) {
                    sock.send(Buffer.of(4), { compress: false });
                    sock.send(buf, { compress: true });
                }
            }
            // emit to sender is required by client gui
            sockets.get(uid)?.send(buf, { compress: true });
        }
        else {
            for (const uid of users)
                sockets.get(uid)?.send(buf, { compress: true });
        }
    }
}
async function handleRequestMessages(chId, bef, aft) {
    if (typeof chId !== "string" || chId.length < 2)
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
                const { id, vip, icon } = await handleUserInfo(uid);
                messages.push({
                    id: msgId,
                    msg: text.slice(text.indexOf("\n") + 1),
                    vip: vip,
                    uid: uid,
                    user: id,
                    icon: icon,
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
                }) || "https://secure.nettleweb.com/user.jpg?q=dummy",
                files: files
            });
        }
    }
    return messages;
}
async function handleRequestChannels() {
    return config.channels;
}
async function handleGetNotifications(secrets) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const list = JSON.parse(await optGet(notificationDB, uid) || "[]");
    for (let i = 0; i < list.length; i++) {
        const item = list[i];
        if ("fuid" in item) {
            const info = await optUserInfo(item.fuid);
            if (info == null)
                throw new Error("Internal database error");
            item.user = info.id;
        }
    }
    await notificationDB.del("_$" + uid); // remove unread flag
    return list;
}
async function handleClearNotifications(secrets) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    await notificationDB.del(uid); // delete the list
    await notificationDB.del("_$" + uid); // remove unread flag
}
async function handleStore() {
    return JSON.parse(await fs.promises.readFile("./local/store.json", "utf-8"), void 0);
}
async function handleAddProduct(secrets, id, name, tags, desc, prev, stock, price, deliv1, deliv2) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof id !== "string" || id.length > 20)
        throw new Error("Invalid item ID");
    if (typeof name !== "string" || (name = name.trim()).length < 1 || name.length > 256)
        throw new Error("Invalid item name");
    if (typeof tags !== "string" || (tags = tags.toLowerCase().trim()).length > 300)
        throw new Error("Invalid item labels");
    if (typeof desc !== "string" || (desc = desc.trim()).length > 5000)
        throw new Error("Invalid item description");
    if (!Array.isArray(prev) || prev.length < 1 || prev.length > 10)
        throw new Error("Invalid item preview");
    if (typeof stock !== "number" || stock < 1 || stock > 99999)
        throw new Error("Invalid item stock");
    if (typeof price !== "number" || price < 0.01 || price > 999.99)
        throw new Error("Invalid item price");
    if (typeof deliv1 !== "number" || deliv1 < 0 || deliv1 > 99.99)
        throw new Error("Invalid national delivery price");
    if (typeof deliv2 !== "number" || deliv2 < 0 || deliv2 > 99.99)
        throw new Error("Invalid international delivery price");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const info = await optUserInfo(uid);
    if (info == null)
        throw new Error("Internal database error");
    if (info.vip == null)
        throw new Error("Only manually approved users can add items");
    const { cats, pros } = JSON.parse(fs.readFileSync("./local/store.json", "utf-8"));
    for (const tag of tags.split(",", 30)) {
        if (cats.indexOf(tag, 0) < 0)
            cats.push(tag);
    }
    const time = Date.now();
    const proid = (id = parseInt(id, 36) || time).toString(36);
    for (let i = 0; i < prev.length; i++) {
        const buf = prev[i];
        const pid = proid + "-" + i;
        if (!ArrayBuffer.isView(buf) || buf.byteLength < 1 || buf.byteLength > 2097152)
            throw new Error("Invalid preview buffer");
        fs.writeFileSync("./local/previews/" + pid + ".jpg", buf, {
            mode: 0o600,
            flush: true
        });
        prev[i] = "https://secure.nettleweb.com/prev.jpg?q=" + pid;
    }
    if (id !== time) {
        for (const pro of pros) {
            if (pro.date === id) {
                if (pro.user !== uid)
                    throw new Error("Not allowed override items added by other users");
                pro.name = name;
                pro.cats = tags;
                pro.desc = desc;
                pro.prev = prev;
                pro.stock = stock;
                pro.price = price;
                pro.deliv1 = deliv1;
                pro.deliv2 = deliv2;
                break;
            }
        }
    }
    else {
        pros.push({
            name: name,
            cats: tags,
            desc: desc,
            date: id,
            prev: prev,
            user: uid,
            stock: stock,
            price: price,
            deliv1: deliv1,
            deliv2: deliv2
        });
    }
    fs.writeFileSync("./local/store.json", JSON.stringify({ cats, pros }, void 0, "\t"), {
        mode: 0o600,
        flush: true,
        encoding: "utf-8"
    });
}
async function handleGetBOrders(secrets) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const list = [];
    const data = (await optGet(bOrderDB, uid) || "");
    if (data.length > 0) {
        for (const e of data.split(";", 50)) {
            const info = await optGet(orderDB, e);
            if (info == null)
                throw new Error("Internal database errror");
            list.push(JSON.parse(info));
        }
    }
    return list;
}
async function handleGetSOrders(secrets) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const list = [];
    const data = (await optGet(sOrderDB, uid) || "");
    if (data.length > 0) {
        for (const e of data.split(";", 50)) {
            const info = await optGet(orderDB, e);
            if (info == null)
                throw new Error("Internal database error");
            list.push(JSON.parse(info));
        }
    }
    return list;
}
async function handleCancelOrder(secrets, order, passive) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof order !== "string" || order.length < 8)
        throw new Error("Invalid order");
    if (typeof passive !== "boolean")
        throw new Error("Invalid arguments");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    // order ownership check
    if (passive) {
        const id = await optGet(sOrderDB, uid);
        if (id == null)
            throw new Error("Invalid context");
        if (id.split(";", 100).indexOf(order, 0) < 0)
            throw new Error("Unknown order ID");
    }
    else {
        const id = await optGet(bOrderDB, uid);
        if (id == null)
            throw new Error("Invalid context");
        if (id.split(";", 100).indexOf(order, 0) < 0)
            throw new Error("Unknown order ID");
    }
    const data = await optGet(orderDB, order);
    if (data == null)
        throw new Error("Invalid order ID");
    const info = JSON.parse(data);
    if (info.state !== 0)
        throw new Error("Invalid order state");
    const list = JSON.parse(fs.readFileSync("./local/store.json", "utf-8"));
    for (const e of info.pros) {
        for (const it of list.pros) {
            if (e === it.date.toString(36)) {
                it.stock++;
                break;
            }
        }
    }
    info.state = 1;
    await orderDB.put(order, JSON.stringify(info, void 0, "\t"));
    fs.writeFileSync("./local/store.json", JSON.stringify(list, void 0, "\t"), {
        mode: 0o600,
        flush: true,
        encoding: "utf-8"
    });
}
async function handleConfirmOrder(secrets, order) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof order !== "string" || order.length < 8)
        throw new Error("Invalid order");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    // ownership check
    {
        const id = await optGet(sOrderDB, uid);
        if (id == null)
            throw new Error("Invalid context");
        if (id.split(";", 100).indexOf(order, 0) < 0)
            throw new Error("Unknown order ID");
    }
    const data = await optGet(orderDB, order);
    if (data == null)
        throw new Error("Invalid order ID");
    const info = JSON.parse(data);
    if (info.state !== 0)
        throw new Error("Invalid order state");
    info.state = 2;
    await orderDB.put(order, JSON.stringify(info, void 0, "\t"));
}
async function handleUpdatePayment(secrets, desc, cc) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof desc !== "string" || (desc = desc.trim()).length > 1000)
        throw new Error("Invalid description");
    if (typeof cc !== "string" || (cc = cc.toUpperCase()).length !== 2)
        throw new Error("Invalid country code");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const info = await optUserInfo(uid);
    if (info == null)
        throw new Error("Internal database error");
    info.paycc = cc;
    info.paydesc = desc;
    await putUserInfo(uid, info);
}
async function handleYtSearch(q, page, sort, filter, service) {
    if (typeof q !== "string" || q.length > 100)
        throw new Error("Invalid query string");
    if (typeof page !== "string")
        throw new Error("Invalid page token");
    if (typeof sort !== "string")
        throw new Error("Invalid sort options");
    if (typeof filter !== "string")
        throw new Error("Invalid search filter");
    if (typeof service !== "string" || service.length !== 1)
        throw new Error("Invalid streaming service");
    const res = await fetchJSON("http://127.0.0.1:8080/search?q=" + encodeURIComponent(q || " ") + "&p="
        + encodeURIComponent(page) + "&s=" + encodeURIComponent(sort) + "&f=" + encodeURIComponent(filter)
        + "&t=" + encodeURIComponent(service));
    if (res == null)
        throw new Error("API server returned error response.");
    return res;
}
async function handleYtStream(url, service) {
    if (typeof url !== "string" || url.length < 4)
        throw new Error("Invalid video URL");
    if (typeof service !== "string" || service.length !== 1)
        throw new Error("Invalid streaming service");
    const res = await fetchJSON("http://127.0.0.1:8080/stream?u=" + encodeURIComponent(url) + "&t=" + encodeURIComponent(service));
    if (res == null)
        throw new Error("API server returned error response.");
    return res;
}
async function handleYtChannel(url, service) {
    if (typeof url !== "string" || url.length < 4)
        throw new Error("Invalid video URL");
    if (typeof service !== "string" || service.length !== 1)
        throw new Error("Invalid streaming service");
    const res = await fetchJSON("http://127.0.0.1:8080/stream?u=" + encodeURIComponent(url) + "&t=" + encodeURIComponent(service));
    if (res == null)
        throw new Error("API server returned error response.");
    return res;
}
async function handleYtPlaylist(url, page, service) {
    if (typeof url !== "string" || url.length < 4)
        throw new Error("Invalid target URL");
    if (typeof page !== "string")
        throw new Error("Invalid page token");
    if (typeof service !== "string" || service.length !== 1)
        throw new Error("Invalid streaming service");
    const res = await fetchJSON("http://127.0.0.1:8080/playlist?u=" + encodeURIComponent(url) + "&p="
        + encodeURIComponent(page) + "&t=" + encodeURIComponent(service));
    if (res == null)
        throw new Error("API server returned error response.");
    return res;
}
async function handleYtTrending(page, service) {
    if (typeof page !== "string")
        throw new Error("Invalid page token");
    if (typeof service !== "string" || service.length !== 1)
        throw new Error("Invalid streaming service");
    const res = await fetchJSON("http://127.0.0.1:8080/trending?p=" + encodeURIComponent(page) + "&t=" + encodeURIComponent(service));
    if (res == null)
        throw new Error("API server returned error response.");
    return res;
}
async function handleYtServices() {
    const res = await fetchJSON("http://127.0.0.1:8080/services");
    if (res == null)
        throw new Error("API server returned error response.");
    return res;
}
async function handleLike(secrets, id) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (!Number.isSafeInteger(id) || id < 1640995200000 || id > Date.now())
        throw new Error("Invalid entry ID");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const gid = id.toString(36);
    const list = (await optGet(userLikeDB, uid) || null)?.split(";") || [];
    const likeCount = (parseInt(await optGet(likesDB, gid) || "0", 36) || 1);
    const i = list.indexOf(gid);
    if (i >= 0) {
        list.splice(i, 1);
        await likesDB.put(gid, (likeCount - 1).toString(36));
    }
    else {
        list.push(gid);
        await likesDB.put(gid, (likeCount + 1).toString(36));
    }
    await userLikeDB.put(uid, list.join(";"));
}
async function handleTunnel(url, mode) {
    if (typeof url !== "string" || !url.startsWith("http") || url.length > 2048)
        throw new Error("Invalid URL");
    if (typeof mode !== "number" || mode < 0)
        throw new Error("Invalid mode");
    return mode === 20 ? "https://relay.unbioctium.com/?q=" + encodeURIComponent(url) : await new Promise((resolve, reject) => {
        const len = url.length;
        const cb1 = (data) => {
            if (data.slice(0, len) === url) {
                pxThread.off("exit", cb2);
                pxThread.off("error", cb2);
                pxThread.off("message", cb1);
                resolve(data.slice(len));
            }
        };
        const cb2 = (data) => {
            pxThread.off("exit", cb2);
            pxThread.off("error", cb2);
            pxThread.off("message", cb1);
            reject(typeof data === "number" ? "Worker process exited with code: " + data : data);
        };
        pxThread.on("exit", cb2);
        pxThread.on("error", cb2);
        pxThread.on("message", cb1);
        pxThread.postMessage(url, []);
    });
}
async function handleArticles() {
    return JSON.parse(await fs.promises.readFile("./local/articles.json", "utf-8"));
}
async function handleGameList() {
    return gameList;
}
async function handleGameInfo(id) {
    if (!Number.isSafeInteger(id) || id < 1640995200000 || id > Date.now())
        throw new Error("Invalid game ID");
    for (const it of gameList) {
        if (it.date === id) {
            const gid = id.toString(36);
            const info = await handleUserInfo(it.user || "anonymous");
            const count = parseInt(await optGet(countDB, gid) || "0", 36) || 1;
            info.count = count;
            info.likes = parseInt(await optGet(likesDB, gid) || "0", 36) || 1;
            await countDB.put(gid, (count + 1).toString(36));
            return info;
        }
    }
    throw new Error("Game does not exist: " + id);
}
async function handleUploadGame(secrets, name, type, tags, desc) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof name !== "string" || (name = name.trim()).length < 1 || name.length > 256)
        throw new Error("Invalid game name");
    if (typeof tags !== "string" || (tags = tags.toLowerCase().trim()).length > 300)
        throw new Error("Invalid game labels");
    if (typeof desc !== "string" || (desc = desc.trim()).length > 5000)
        throw new Error("Invalid game description");
    switch (type) {
        case "dos":
        case "flash":
        case "html5":
            break;
        default:
            throw new Error("Invalid game type");
    }
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    const sid = process.hrtime.bigint().toString(36);
    ugameSessions[sid] = {
        name: name,
        type: type,
        tags: tags,
        desc: desc,
        user: uid
    };
    return sid;
}
async function handleUploadGame2(secrets, sid, buf, end) {
    if (typeof secrets !== "string" || secrets.length !== 2048)
        throw new Error("Invalid token");
    if (typeof sid !== "string" || sid.length < 1)
        throw new Error("Invalid session ID");
    if (!ArrayBuffer.isView(buf) || buf.byteLength > 10485760)
        throw new Error("Invalid upload buffer");
    if (typeof end !== "boolean")
        throw new Error("Invalid end attribute");
    const session = ugameSessions[sid];
    if (session == null)
        throw new Error("Session expired or does not exist");
    const uid = await optGet(secretsDB, secrets);
    if (uid == null)
        throw new Error("Invalid credentials");
    if (session.user !== uid)
        throw new Error("Invalid session access");
    const path = "./local/sessions/" + sid;
    const fd = await fs.promises.open(path, "a+", 0o600);
    await fd.appendFile(buf);
    await fd.sync();
    if (!end) {
        await fd.close();
        return;
    }
    const type = session.type;
    const file = Path.join("/games/", type, session.name.toLowerCase().replace(/[^0-9a-z\-]/g, (ch) => {
        switch (ch) {
            case "-":
            case " ":
            case "\t":
            case "\n":
                return "-";
            default:
                return "";
        }
    }) + (type === "flash" ? ".swf" : type === "dos" ? ".jsdos" : "/"));
    const absFile = Path.join("./local/", file);
    if (fs.existsSync(absFile))
        throw new Error("Game already exists on the server");
    if (type === "html5") {
        const size = fs.lstatSync(path, { throwIfNoEntry: true }).size;
        const buf = Buffer.allocUnsafe(size);
        await fd.read(buf, 0, size, 0);
        await fd.close();
        await fs.promises.rm(path, { force: true, maxRetries: 5 });
        const data = await new Promise((resolve, reject) => {
            unzip(buf, (err, data) => {
                if (err != null)
                    reject(err);
                else
                    resolve(data);
            });
        });
        const index = data["index.html"];
        if (index == null)
            throw new Error("Missing index.html entry within the ZIP file.");
        delete data["index.html"];
        await fs.promises.mkdir(absFile, { mode: 0o700, recursive: true });
        await fs.promises.writeFile(absFile + "index.html", index, { mode: 0o600, flush: true });
        for (const e of Object.keys(data)) {
            const file = Path.join(absFile, e);
            if (e[e.length - 1] === "/")
                await fs.promises.mkdir(file, { mode: 0o700, recursive: true });
            else
                await fs.promises.writeFile(file, data[e], { mode: 0o600, flush: true });
        }
    }
    else {
        const buf = Buffer.allocUnsafe(4);
        await fd.read(buf, 0, 4, 0);
        await fd.close();
        // validate game file magic values
        switch (type) {
            case "dos":
                if (buf[0] !== 0x50 || buf[1] !== 0x4B || buf[2] != 0x03 || buf[3] !== 0x04)
                    throw new Error("Invalid archive file");
                break;
            case "flash":
                if ((buf[0] !== 0x43 && buf[0] !== 0x46) || buf[1] !== 0x57 || buf[2] !== 0x53) // 43 57 53 "CWS" 46 57 53 "FWS"
                    throw new Error("Invalid swf file");
                break;
            default:
                throw new Error("Internal error: unexpected internal logic");
        }
        await fs.promises.rename(path, absFile);
    }
    const list = JSON.parse(fs.readFileSync("./local/games/index.json", "utf-8"));
    session.file = file;
    session.date = Date.now();
    list.push(session);
    fs.writeFileSync("./local/games/index.json", JSON.stringify(list, void 0, "\t"), {
        mode: 0o600,
        flush: true,
        encoding: "utf-8"
    });
}
async function handleEditGameInfo(secrets, id, name, tags, desc) {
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
    for (const game of gameList) {
        if (game.date === id) {
            if (game.user !== uid)
                throw new Error("Invalid access");
            game.name = name;
            game.tags = tags;
            game.desc = desc;
            break;
        }
    }
    // TODO! This is broken as the index file is moved, however not fixed as we may remove
    // support for edit game info via this api
    fs.writeFileSync("./local/list_static.json", JSON.stringify(gameList, void 0, "\t"), {
        mode: 0o600,
        flush: true,
        encoding: "utf-8"
    });
}
const sioPaths = {
    [0 /* SIOPath.login */]: handleLogin,
    [10 /* SIOPath.login2 */]: handleLogin2,
    [11 /* SIOPath.register */]: handleRegister,
    [17 /* SIOPath.verifyemail */]: handleVerifyEmail,
    [18 /* SIOPath.verifyemail2 */]: handleVerifyEmail2,
    [43 /* SIOPath.revokesecrets */]: handleRevokeSecrets,
    [21 /* SIOPath.resetpassword */]: handleResetPassword,
    [76 /* SIOPath.resetpassword2 */]: handleResetPassword2,
    [44 /* SIOPath.enabletwofactor */]: handleEnableTwoFactor,
    [45 /* SIOPath.verifytwofactor */]: handleVerifyTwoFactor,
    [46 /* SIOPath.disabletwofactor */]: handleDisableTwoFactor,
    [1 /* SIOPath.userinfo */]: handleUserInfo,
    [2 /* SIOPath.userdata */]: handleUserData,
    [3 /* SIOPath.changeid */]: handleChangeId,
    [55 /* SIOPath.changebio */]: handleChangeBio,
    [20 /* SIOPath.changename */]: handleChangeName,
    [19 /* SIOPath.changeemail */]: handleChangeEmail,
    [4 /* SIOPath.changeavatar */]: handleChangeAvatar,
    [9 /* SIOPath.changePassword */]: handleChangePassword,
    [24 /* SIOPath.addfriend */]: handleAddFriend,
    [25 /* SIOPath.delfriend */]: handleDelFriend,
    [26 /* SIOPath.getfriends */]: handleGetFriends,
    [27 /* SIOPath.getchannels */]: handleGetChannels,
    [58 /* SIOPath.getcomments */]: handleGetComments,
    [28 /* SIOPath.getmessages */]: handleGetMessages,
    [59 /* SIOPath.postcomment */]: handlePostComment,
    [8 /* SIOPath.postmessage */]: handlePostMessage,
    [61 /* SIOPath.editcomment */]: handleEditComment,
    [62 /* SIOPath.editmessage */]: handleEditMessage,
    [69 /* SIOPath.newdmchannel */]: handleNewDMChannel,
    [68 /* SIOPath.newgroupchat */]: handleNewGroupChat,
    [73 /* SIOPath.getgroupinfo */]: handleGetGroupInfo,
    [72 /* SIOPath.getgroupusers */]: handleGetGroupUsers,
    [75 /* SIOPath.kickgroupuser */]: handleKickGroupUser,
    [70 /* SIOPath.joingroupchat */]: handleJoinGroupChat,
    [71 /* SIOPath.leavegroupchat */]: handleLeaveGroupChat,
    [74 /* SIOPath.changegroupname */]: handleChangeGroupName,
    [12 /* SIOPath.postFileMessage */]: handlePostFileMessage,
    [7 /* SIOPath.requestmessages */]: handleRequestMessages,
    [22 /* SIOPath.requestchannels */]: handleRequestChannels,
    [60 /* SIOPath.getnotifications */]: handleGetNotifications,
    [81 /* SIOPath.clearnotifications */]: handleClearNotifications,
    [48 /* SIOPath.store */]: handleStore,
    [49 /* SIOPath.addproduct */]: handleAddProduct,
    [50 /* SIOPath.getBOrders */]: handleGetBOrders,
    [51 /* SIOPath.getSOrders */]: handleGetSOrders,
    [52 /* SIOPath.cancelorder */]: handleCancelOrder,
    [53 /* SIOPath.confirmorder */]: handleConfirmOrder,
    [54 /* SIOPath.updatepayment */]: handleUpdatePayment,
    [40 /* SIOPath.ytsearch */]: handleYtSearch,
    [63 /* SIOPath.ytstream */]: handleYtStream,
    [67 /* SIOPath.ytchannel */]: handleYtChannel,
    [66 /* SIOPath.ytplaylist */]: handleYtPlaylist,
    [65 /* SIOPath.yttrending */]: handleYtTrending,
    [78 /* SIOPath.ytservices */]: handleYtServices,
    [57 /* SIOPath.like */]: handleLike,
    [41 /* SIOPath.tunnel */]: handleTunnel,
    [47 /* SIOPath.articles */]: handleArticles,
    [80 /* SIOPath.gamelist */]: handleGameList,
    [56 /* SIOPath.gameinfo */]: handleGameInfo,
    [13 /* SIOPath.uploadgame */]: handleUploadGame,
    [64 /* SIOPath.uploadgame2 */]: handleUploadGame2,
    [23 /* SIOPath.editgameinfo */]: handleEditGameInfo
};
async function handleGPTReq(socket, messages) {
    const { llamaModelB1: b1, llamaModelB2: b2, llamaModelEOS: eos } = config;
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
                    prompt += b1 + text + eos;
                    break;
                case "a":
                    prompt += b2 + text + eos;
                    break;
                default:
                    throw new Error("Invalid message role: " + role);
            }
        }
        const length = prompt.length;
        if (length === 0)
            throw new Error("Message must not be empty.");
        if (length > 65536) {
            const i = prompt.indexOf(eos, length - 65536);
            prompt = i >= 0 ? prompt.slice(i + 11, length) : "";
        }
        prompt += b2;
    }
    catch (err) {
        console.error("GPT Messages Parse Error: ", err);
        return;
    }
    await gpuLock;
    if (socket._readyState !== "open")
        return;
    const controller = new AbortController();
    const signal = controller.signal;
    const cb = () => {
        controller.abort("client disconnected");
    };
    gpuLock.lock();
    socket.on("close", cb);
    let context;
    let sequence;
    try {
        context = await model.createContext({
            threads: {
                min: 4,
                ideal: 512
            },
            sequences: 1,
            batchSize: 512,
            contextSize: "auto",
            createSignal: signal,
            flashAttention: true,
            failedCreationRemedy: {
                retries: 10,
                autoContextSizeShrink: 0.14
            }
        });
        sequence = context.getSequence({
            contextShift: {
                size: 8192,
                strategy: "eraseBeginning"
            }
        });
        const tokens = [];
        for await (const token of sequence.evaluate(model.tokenize(prompt, true, "trimLeadingSpace"), {
            seed: 0,
            minP: 0,
            topK: 40,
            topP: 0.4,
            temperature: 0.6,
            evaluationPriority: 5
        })) {
            if (signal.aborted)
                break;
            tokens.push(token);
            //if ((tokens.length % 10) === 0)
            socket.send(Buffer.from("\x0a" + model.detokenize(tokens, true), "utf-8"), { compress: true });
        }
    }
    catch (err) {
        console.error("GPT Model Evaluation Error: ", err);
        socket.send(Buffer.from("\x0b" + String(err), "utf-8"), { compress: true });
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
    socket.off("close", cb);
    socket.send(Buffer.of(10), { compress: false });
}
async function handleSignal(signal) {
    if (__state__ === 0) {
        __state__ = 1;
        stderr.write("\n\nReceived signal: " + signal + "\n");
        stderr.write("Stopping services...\n");
        httpServer.close();
        if (ytproxy != null) {
            ytproxy.removeAllListeners("exit");
            ytproxy.kill(15);
        }
        await idDB.close();
        await msgDB.close();
        await emailDB.close();
        await orderDB.close();
        await bOrderDB.close();
        await sOrderDB.close();
        await secretsDB.close();
        await countDB.close();
        await likesDB.close();
        await friendsDB.close();
        await userLikeDB.close();
        await chnlInfoDB.close();
        await channelsDB.close();
        await groupCodeDB.close();
        await notificationDB.close();
        await userDB.close();
        await chatDB.close();
        await model.dispose();
        await llama.dispose();
        await client.destroy();
        await pxThread.terminate();
        if (localWorker != null) {
            localWorker.removeAllListeners("exit");
            await localWorker.terminate();
        }
        await new Promise((resolve) => setTimeout(resolve, 1000, null));
        fs.rmSync("./local/sessions", { force: true, recursive: true });
        ytproxy?.kill(9);
        process.exit(0);
    }
}
function startLocalWorker() {
    const thread = localWorker = new worker.Worker(Path.resolve("./local/worker.js"), {
        name: "LocalWorker",
        resourceLimits: {
            stackSizeMb: 4,
            codeRangeSizeMb: 8,
            maxOldGenerationSizeMb: 1024,
            maxYoungGenerationSizeMb: 8
        }
    });
    thread.on("exit", (code) => {
        if (code !== 0)
            console.error("Local worker exited with error code: ", code);
        if (__state__ === 0)
            startLocalWorker();
    });
    thread.on("error", (err) => {
        console.error("Local worker error: ", err);
    });
    thread.on("messageerror", (err) => {
        console.error("Local worker message error: ", err);
    });
    return thread;
}
function startYTProxyServer() {
    const proc = ytproxy = subprocess.spawn("java", [
        "-Xms256m",
        "-Xmx1024m",
        "-jar", Path.resolve("./res/video-backend-0.1.0.jar"),
        "-host", "127.0.0.1",
        "-port", "8080",
        //"-proxy", "socks5://127.0.0.1:9050"
    ], {
        env: {
            "PATH": Path.dirname(process.execPath) + ":" + (env["PATH"] || "/sbin:/bin"),
            "HOME": "/tmp/user",
            "LANG": "C.UTF-8",
            "LC_ALL": "C.UTF-8"
        },
        cwd: Path.resolve("."),
        stdio: "pipe",
        shell: false,
        detached: true,
        windowsHide: true
    });
    proc.on("exit", (code, signal) => {
        if (code !== 0)
            console.error("YTProxy server process exited with error code: ", code, "Signal: ", signal);
        if (__state__ === 0)
            setTimeout(startYTProxyServer, 5000);
    });
    proc.on("error", (err) => {
        console.error("YTProxy server error: ", err);
    });
    proc.stdout.pipe(stdout, { end: true });
    proc.stderr.pipe(stderr, { end: true });
    proc.stdin.end("NettleWeb", "utf-8");
    return proc;
}
////////////////////////////////////////////////////////////
// INIT
////////////////////////////////////////////////////////////
let __state__ = 0;
const { env, argv: args, stdin, stdout, stderr } = process;
env["LANG"] = "C.UTF-8";
env["LC_ALL"] = "C.UTF-8";
args.splice(0, 2);
stdin.setEncoding("utf-8");
stdout.setDefaultEncoding("utf-8");
stderr.setDefaultEncoding("utf-8");
process.chdir(Path.dirname(import.meta.dirname));
dns.setDefaultResultOrder("ipv4first");
dns.setServers(["1.1.1.1", "1.0.0.1"]);
dns.promises.setDefaultResultOrder("ipv4first");
dns.promises.setServers(["1.1.1.1", "1.0.0.1"]);
fs.rmSync("./local/sessions", { force: true, recursive: true });
fs.mkdirSync("./local/games", { mode: 0o700, recursive: true });
fs.mkdirSync("./local/avatar", { mode: 0o700, recursive: true });
fs.mkdirSync("./local/models", { mode: 0o700, recursive: true });
fs.mkdirSync("./local/previews", { mode: 0o700, recursive: true });
fs.mkdirSync("./local/sessions", { mode: 0o700, recursive: true });
Object.defineProperty(BigInt.prototype, "toJSON", {
    value: function () {
        return this.toString(10);
    },
    writable: false,
    enumerable: false,
    configurable: false
});
for (const arg of args) {
    if (arg[0] === "-") {
        const op = arg[1] === "-" ? arg.slice(2) : arg.slice(1);
        switch (op) {
            case "help":
                stdout.write("Usage: ubo-relay [OPTION...]\n\n");
                stdout.write("\t--help			Show this help message and exit.\n");
                stdout.write("\t--version		Show version information and exit.\n\n");
                process.exit(0);
                break;
            case "version":
                stdout.write("v0.1.0\n");
                process.exit(0);
                break;
            default:
                stderr.write("Error: Invalid option: -" + op + "\n");
                stderr.write("Try '--help' for more information.\n");
                process.exit(1);
                break;
        }
    }
    else {
        stderr.write("Error: Invalid arguments.\n");
        stderr.write("Try '--help' for more information.\n");
        process.exit(1);
    }
}
//////////////////////////////////////////////////
// Constants
//////////////////////////////////////////////////
const config = Object.freeze(Object.setPrototypeOf(JSON.parse(fs.readFileSync("./local/config.json", "utf-8")), null));
const favicon = fs.readFileSync("./res/favicon.ico");
const sockets = new Map();
const userRegex = /^[\-a-z0-9]+$/;
const emailRegex = /(?:[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*|"(?:[\x01-\x08\x0b\x0c\x0e-\x1f\x21\x23-\x5b\x5d-\x7f]|\\[\x01-\x09\x0b\x0c\x0e-\x7f])*")@(?:(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?|\[(?:(?:(2(5[0-5]|[0-4][0-9])|1[0-9][0-9]|[1-9]?[0-9]))\.){3}(?:(2(5[0-5]|[0-4][0-9])|1[0-9][0-9]|[1-9]?[0-9])|[a-z0-9-]*[a-z0-9]:(?:[\x01-\x08\x0b\x0c\x0e-\x1f\x21-\x5a\x53-\x7f]|\\[\x01-\x09\x0b\x0c\x0e-\x7f])+)\])/;
const mentionRegex = /\@[\-a-z0-9]+/g;
const defaultAvatar = fs.readFileSync("./res/user.png");
const nettleTemplate = fs.readFileSync("./res/nettle.html", "utf-8");
const redirectTemplate = fs.readFileSync("./res/redirect.html", "utf-8");
const resetEmailTemplate = fs.readFileSync("./res/resetemail.html", "utf-8");
const verifyEmailTemplate = fs.readFileSync("./res/verifyemail.html", "utf-8");
//////////////////////////////////////////////////
// Cached Pagemap
//////////////////////////////////////////////////
const pages = Object.freeze(Object.setPrototypeOf({
    "/": nettleTemplate
        .replace("$KW", "nettleweb,games,videos,chat,free,online")
        .replace("$DESC", "Play free online games, watch exclusive videos, and interact with a community that values your privacy. Explore our collection of HTML5, Flash, and classic games, engage in live chat, and enjoy a social experience without the snooping.")
        .replace("$LINK", "https://nettleweb.com/")
        .replace("$TITLE", "NettleWeb")
        .replace("$CONTENT", `<div id="banner"></div>
	<div id="notice"></div>
	<form id="search" class="search" action="null" method="post">
		<input name="q" type="text" maxlength="50" placeholder="Search the internet" autocomplete="off" />
		<button type="submit" title="Search"></button>
	</form>
	<div id="menu">
		<div id="goto-games">
			<img src="res/games.svg" width="96" height="96" loading="lazy" decoding="async" draggable="false" alt="Games" />
			<div>Games</div>
		</div>
		<div id="goto-video">
			<img src="res/video.svg" width="96" height="96" loading="lazy" decoding="async" draggable="false" alt="Video" />
			<div>Videos</div>
		</div>
		<div id="goto-apps">
			<img src="res/apps.svg" width="96" height="96" loading="lazy" decoding="async" draggable="false" alt="Apps" />
			<div>Apps</div>
		</div>
		<div id="goto-chat">
			<img src="res/chat.svg" width="96" height="96" loading="lazy" decoding="async" draggable="false" alt="Chat" />
			<div>Chat</div>
		</div>
	</div>
	<div id="discover">
		<h3>Weather</h3>
		<div id="weather">
			<embed type="text/plain" width="1024" height="768" src="weather.html" />
		</div>
		<hr />
		<h3>Top Headlines</h3>
		<div id="headlines" class="list-body">Loading...</div>
	</div>`),
    "/apps": nettleTemplate
        .replace("$KW", "nettleweb,games,videos,chat,free,online")
        .replace("$DESC", "Discover a treasure trove of useful tools and apps, including game emulators, PC emulators, and private search engines. Explore the website for a variety of online resources and features.")
        .replace("$LINK", "https://nettleweb.com/apps")
        .replace("$TITLE", "NettleWeb Apps")
        .replace("$CONTENT", `<h1>Apps</h1>
	<div id="e">
		<div>Game Emulator</div>
		<span>Play Flash, PS2, NES and other console games in browser without additional plugins or downloads.</span>
	</div>
	<div id="d">
		<div>Calculator</div>
		<span>A simple, easy to use graphical calculator designed for people who love math.</span>
	</div>
	<div id="p">
		<div>PC Emulator</div>
		<span>Run MS-DOS, Windows 95 and Windows 98 directly in browser. (For fun only, practically useless)</span>
	</div>
	<div id="c">
		<div>Debug Console</div>
		<span>Run the JS console in Chrome DevTools on restricted browsers or devices. (For advanced users only)</span>
	</div>`),
    "/shop": nettleTemplate
        .replace("$KW", "")
        .replace("$DESC", "")
        .replace("$LINK", "https://nettleweb.com/")
        .replace("$TITLE", "NettleWeb")
        .replace("$CONTENT", ""),
    "/chat": nettleTemplate
        .replace("$KW", "nettleweb,chat,free,online")
        .replace("$DESC", "")
        .replace("$LINK", "https://nettleweb.com/")
        .replace("$TITLE", "NettleWeb Chat")
        .replace("$CONTENT", "<h1>Chat</h1><div>Loading...</div>"),
    "/about": nettleTemplate
        .replace("$KW", "nettleweb,about,games,videos,chat,free,online")
        .replace("$DESC", "")
        .replace("$LINK", "https://nettleweb.com/about")
        .replace("$TITLE", "About NettleWeb")
        .replace("$CONTENT", `<h1>About &amp; FAQ</h1>
	<div class="text-body">
		<h3>About NettleWeb</h3>
		<p>The NettleWeb Project is a free, open-source, community-maintained project. It aims to provide every internet user a private and unrestricted web browsing environment, with the focus of liberty, privacy and community. We believe that it is incorrect to steal user data without their proper consent, and everyone deserves the right to do whatever they want.</p>
		<h3>The NettleWeb Website</h3>
		<p>The NettleWeb Website (nettleweb.com) is a free, open-source online community platform. It allows users to chat, watch videos and play games, without any privacy or censorship concerns. nettleweb.com is more than just a website, but a hub of creativity, socialization, and fun.</p>
		<h3>Frequently Asked Questions (FAQ)</h3>
		<h4>Is NettleWeb free to use?</h4>
		<p>Yes, NettleWeb is completely free to use. All features within NettleWeb can be accessed with absolutely no charge.</p>
		<h4>Where can I find the source code?</h4>
		<p>NettleWeb, as a free, open-source project, has most of its source code published on the official <a href="https://github.com/nettleweb" target="_blank" rel="noopener">GitHub</a> profile. You can access it by following the links.</p>
		<p>Note: Some parts of the project have not been released due to security concerns, we will release these parts once these issues have been resolved.</p>
		<h4>What are the rules for posting messages across the website?</h4>
		<p>NettleWeb aims to bring everyone a liberal, uncensored online social environment, so we are not willing to restrict our users freedom.</p>
		<p>However as a basic requirement of building a healthy community, you are required to follow the rules below:</p>
		<p>- No illegal contents - Posting any illegal or extreme contents publicly is strictly prohibited, as required by the law.</p>
		<p>- No NSFW / adult-only contents - The NettleWeb community is inclusive to people at all age, so you are not permitted to post any explicit content which could be harmful to certain users.</p>
		<p>- No over-advertising / repetitive messages - Do not post messages with the same content more than once. Although this is usually acceptable for reactions, attempts to fill the screen and prevent others from scrolling back to older messages are strictly prohibited. This includes the use of third-party clients for bypassing the rate limits or using automatic tools that slow down the server.</p>
		<p>If you did not comply with the rules above while using the platform, you may receive content deletion, account suspension or a permanent restriction of a certain feature depending on the severity.</p>
		<h4>I have discovered contents that appear to violate the rules, how should I report them?</h4>
		<p>You can always report to the admins by following the 'report abuse' link in the footer. Attaching screenshots within your report could help us to better understand the case, especially when dealing with end-to-end encrypted contents.</p>
		<h4>Is NettleWeb designed for bypassing network restrictions?</h4>
		<p>No, NettleWeb is an online community platform or an internet hub with social features. It has its main focus on improving chat features and how they can be integrated with other features on the website. Although there is an unblосkеr in the apps page, it is a leftover from the legacy WhiteSpider project, which is not yet removed due to dependency breakage. It has not been updated and may be removed in the future. You should always comply with your network policies.</p>
		<h4>Why I can't give likes or post comments in the videos?</h4>
		<p>The NettleWeb Videos service currently acts as a crawler that collects data from other streaming sites. It does not store any video related data on its own. Until NettleWeb releases its own streaming platform, all videos will be view-only with no interactions allowed.</p>
	</div>`),
    "/games": nettleTemplate
        .replace("$KW", "nettleweb,games,free,online")
        .replace("$DESC", "Play 3500+ HTML5, Flash, and classic DOS games online, plus console game emulators and a community-driven game sharing platform. Join the ultimate gaming experience on NettleWeb!")
        .replace("$LINK", "https://nettleweb.com/games")
        .replace("$TITLE", "NettleWeb Games")
        .replace("$CONTENT", "<h1>Games</h1><div>Loading...</div>"),
    "/videos": nettleTemplate
        .replace("$KW", "nettleweb,videos,free,online")
        .replace("$DESC", "Watch and stream videos on NettleWeb, featuring a vast collection of user-uploaded content, including music, movies, and TV shows. Explore and get information about videos from other sites, all in one place!")
        .replace("$LINK", "https://nettleweb.com/videos")
        .replace("$TITLE", "NettleWeb Videos")
        .replace("$CONTENT", "<h1>Videos</h1><div>Loading...</div>"),
    "/terms": fs.readFileSync("./res/terms.html", "utf-8"),
    "/privacy": fs.readFileSync("./res/privacy.html", "utf-8"),
    "/mirrors": redirectTemplate.replace("$URL", "https://docs.google.com/document/d/1qh4VDIIYyi37f4nYaUqEiYd-CbI7dN6Bsaoy0X4hsQ0/edit"),
    "/feedback": redirectTemplate.replace("$URL", "https://docs.google.com/forms/d/e/1FAIpQLSfm3Fzhp1R4GCidei6l-FEA2yujuXuUBf_Sd50EJ5J7GN02oQ/viewform?embedded=true"),
    "/reportbug": redirectTemplate.replace("$URL", "https://github.com/nettleweb/nettleweb/issues/new")
}, null));
//////////////////////////////////////////////////
// User Database
//////////////////////////////////////////////////
const tmpDB = new ClassicLevel("./local/tmp/", {
    keyEncoding: "utf8",
    valueEncoding: "utf8",
    errorIfExists: false,
    createIfMissing: true
});
await tmpDB.open({
    cacheSize: 8388608,
    maxFileSize: 4194304,
    maxOpenFiles: 500,
    multithreading: false,
    writeBufferSize: 6291456
});
await tmpDB.clear();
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
const orderDB = userDB.sublevel("!_or_!", {
    separator: "\n",
    keyEncoding: "utf8",
    valueEncoding: "utf8"
});
const bOrderDB = userDB.sublevel("!_bo_!", {
    separator: "\n",
    keyEncoding: "utf8",
    valueEncoding: "utf8"
});
const sOrderDB = userDB.sublevel("!_so_!", {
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
await orderDB.open({
    passive: false,
    errorIfExists: false,
    createIfMissing: true
});
await bOrderDB.open({
    passive: false,
    errorIfExists: false,
    createIfMissing: true
});
await sOrderDB.open({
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
const countDB = chatDB.sublevel("c", {
    separator: "\t",
    keyEncoding: "utf8",
    valueEncoding: "utf8"
});
const likesDB = chatDB.sublevel("l", {
    separator: "\t",
    keyEncoding: "utf8",
    valueEncoding: "utf8"
});
const friendsDB = chatDB.sublevel("2", {
    separator: "\t",
    keyEncoding: "utf8",
    valueEncoding: "utf8"
});
const userLikeDB = chatDB.sublevel("u", {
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
const groupCodeDB = chatDB.sublevel("5", {
    separator: "\t",
    keyEncoding: "utf8",
    valueEncoding: "utf8"
});
const notificationDB = chatDB.sublevel("n", {
    separator: "\t",
    keyEncoding: "utf8",
    valueEncoding: "utf8"
});
await countDB.open({
    passive: false,
    errorIfExists: false,
    createIfMissing: true
});
await likesDB.open({
    passive: false,
    errorIfExists: false,
    createIfMissing: true
});
await friendsDB.open({
    passive: false,
    errorIfExists: false,
    createIfMissing: true
});
await userLikeDB.open({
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
await groupCodeDB.open({
    passive: false,
    errorIfExists: false,
    createIfMissing: true
});
await notificationDB.open({
    passive: false,
    errorIfExists: false,
    createIfMissing: true
});
//////////////////////////////////////////////////
// Services
//////////////////////////////////////////////////
let ytproxy;
let localWorker;
ytproxy = startYTProxyServer();
if (fs.existsSync("./local/worker.js"))
    localWorker = startLocalWorker();
const pxThread = new worker.Worker(Path.join(import.meta.dirname, "pxworker.js"), {
    name: "PXWorker",
    resourceLimits: {
        stackSizeMb: 4,
        codeRangeSizeMb: 8,
        maxOldGenerationSizeMb: 4096,
        maxYoungGenerationSizeMb: 16
    }
});
pxThread.on("error", (err) => {
    console.error("PXWorker error: ", err);
});
pxThread.on("messageerror", (err) => {
    console.error("PXWorker error: ", err);
});
const transport = nodemailer.createTransport({
    auth: config.emailAuth,
    host: "smtp.resend.com",
    port: 465,
    name: "",
    secure: true,
    requireTLS: true
});
const ugameSessions = Object.create(null);
const twoFactorTokens = Object.create(null);
const verifyEmailCodes = [];
//////////////////////////////////////////////////
// Gane List
//////////////////////////////////////////////////
const gameList = JSON.parse(fs.readFileSync("./res/game_list.json", "utf-8"));
for (let i = 0; i < gameList.length; i++) {
    const e = gameList[i];
    if (e.hidden)
        gameList.splice(i, 1);
    else
        e.count = parseInt(await optGet(countDB, e.date.toString(36)) || "0", 36) || 1;
}
//////////////////////////////////////////////////
// GPU Worker
//////////////////////////////////////////////////
const gpuLock = new NettleWeb.AsyncLock();
const llama = await getLlama({
    gpu: "cuda",
    build: "auto",
    maxThreads: 512,
    progressLogs: true,
    usePrebuiltBinaries: false,
    existingPrebuiltBinaryMustMatchBuildOptions: true
}).then(_ => _, (err) => {
    console.error("Failed to initialize llama.cpp with cuda, falling back to software.", err);
    return getLlama({
        gpu: false,
        build: "auto",
        maxThreads: 16,
        usePrebuiltBinaries: true
    });
});
const model = await llama.loadModel({
    useMmap: false,
    useMlock: false,
    modelPath: config.llamaModelPath,
    gpuLayers: 96,
    checkTensors: false,
    ignoreMemorySafetyChecks: true,
    defaultContextFlashAttention: true
});
//////////////////////////////////////////////////
// Discord Bot
//////////////////////////////////////////////////
const client = new discord.Client({
    shards: 0,
    intents: 33280,
    closeTimeout: 2000,
    failIfNotExists: true,
    waitGuildTimeout: 5000,
    presence: {
        afk: true,
        status: "idle",
        shardId: 0,
        activities: [
            {
                url: "https://nettleweb.com/",
                name: "Loading...",
                type: discord.ActivityType.Custom,
                state: "Online",
            }
        ]
    },
    allowedMentions: {
        users: [],
        roles: [],
        repliedUser: true
    }
});
await client.login(config.discordToken);
const user = client.user;
try {
    await user.setUsername("WhiteSpider\ud83d\udc8e");
}
catch (err) {
    console.warn("Failed to update discord bot username: ", err);
}
console.log("Discord Bot: Logged in as " + user.tag);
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
            const { id, vip, icon } = await handleUserInfo(uid);
            const buf = Buffer.from("\x07" + JSON.stringify([channel, {
                    id: msgId,
                    msg: text.slice(text.indexOf("\n", 1) + 1),
                    uid: uid,
                    vip: vip,
                    user: id,
                    icon: icon,
                    files: files
                }], void 0, 0), "utf-8");
            for (const socket of sockets.values())
                socket.send(buf, { compress: true });
        }
    }
    else {
        const buf = Buffer.from("\x07" + JSON.stringify([channel, {
                id: msgId,
                msg: text,
                user: author.username,
                icon: author.avatarURL({
                    size: 64,
                    extension: "jpg",
                    forceStatic: true
                }) || "https://secure.nettleweb.com/user.jpg?q=dummy",
                files: files
            }], void 0, 0), "utf-8");
        for (const socket of sockets.values())
            socket.send(buf, { compress: true });
    }
});
client.on("messageDelete", (msg) => {
    const buf = Buffer.from("\x08" + JSON.stringify([msg.channelId, msg.id], void 0, 0), "utf-8");
    for (const socket of sockets.values())
        socket.send(buf, { compress: true });
});
client.on("messageUpdate", (omsg, nmsg) => {
    const text = (nmsg.content || "").trim();
    const msgId = omsg.id;
    const author = omsg.author;
    const channel = omsg.channelId;
    if (author != null && author.id === user.id) {
        const buf = Buffer.from("\x09" + JSON.stringify([channel, msgId, text.slice(text.indexOf("\n", 1) + 1)], void 0, 0), "utf-8");
        for (const socket of sockets.values())
            socket.send(buf, { compress: true });
    }
    else {
        const buf = Buffer.from("\x09" + JSON.stringify([channel, msgId, text], void 0, 0), "utf-8");
        for (const socket of sockets.values())
            socket.send(buf, { compress: true });
    }
});
//////////////////////////////////////////////////
// HTTP Server + Socket.io
//////////////////////////////////////////////////
const httpServer = uWS.SSLApp({
    passphrase: "nettleweb",
    key_file_name: "./local/ssl/key.txt",
    cert_file_name: "./local/ssl/cert.txt"
}).ws("/K7e8UQ1JqnTj/*", {
    open: (ws) => {
        const transport = ws.getUserData().transport;
        transport.socket = ws;
        transport.writable = true;
        transport.emit("ready");
    },
    close: (ws, code, msg) => {
        ws.getUserData().transport.onClose(code, msg);
    },
    message: (ws, msg, bin) => {
        ws.getUserData().transport.onData(bin ? msg.slice(0, msg.byteLength) : Buffer.from(msg).toString("utf-8"));
    },
    upgrade: (res, req, ctx) => {
        const host = req.getHeader("host");
        if (host.length < 3) {
            res.writeStatus("400").writeHeader("Content-Type", "text/plain").end("400 Bad Request", true);
            return;
        }
        if (host === "service.nettleweb.com" || host === "api-v3.sharstonbooks.co.uk") {
            eio.handleUpgrade(res, req, ctx);
            return;
        }
        res.writeStatus("403").writeHeader("Content-Type", "text/plain").end("403 Forbidden", true);
    },
    compression: uWS.SHARED_COMPRESSOR | uWS.SHARED_DECOMPRESSOR,
    idleTimeout: 60,
    maxPayloadLength: 15000000,
    sendPingsAutomatically: true,
    closeOnBackpressureLimit: true
}).any("/*", (res, req) => {
    const path = req.getUrl();
    const host = req.getHeader("host");
    if (host.length < 3) {
        res.writeStatus("400").writeHeader("Content-Type", "text/plain").end("400 Bad Request", true);
        return;
    }
    if ((host === "service.nettleweb.com" || host === "api-v3.sharstonbooks.co.uk") && path.startsWith("/K7e8UQ1JqnTj/")) {
        eio.handleRequest(res, req);
        return;
    }
    switch (req.getCaseSensitiveMethod()) {
        case "GET":
        case "HEAD":
            break;
        case "OPTIONS":
            res.writeStatus("200").writeHeader("Allow", "GET, HEAD, OPTIONS").end();
            return;
        default:
            res.writeStatus("405")
                .writeHeader("Allow", "GET, HEAD, OPTIONS")
                .writeHeader("Content-Type", "text/plain")
                .end("405 Method Not Allowed", true);
            return;
    }
    res.onAborted(() => {
        // most request don't support abortsignal so ignoring the listener
        res.aborted = true;
    });
    try {
        handleRequest(host, path, req.getQuery(), res);
    }
    catch (err) {
        console.error("HTTP Request Handler Error: ", err);
        res.writeStatus("500").writeHeader("Content-Type", "text/plain").end("500 Internal Server Error", true);
    }
}).listen("0.0.0.0", 443, () => {
    console.log("HTTP server started!");
});
const eio = new Engine({
    cors: {
        origin: true,
        maxAge: 7200,
        methods: ["GET", "HEAD"]
    },
    transports: ["polling", "websocket"],
    pingTimeout: 10000,
    pingInterval: 15000,
    upgradeTimeout: 10000,
    perMessageDeflate: true,
    maxHttpBufferSize: 15000000
});
eio.on("connection", (socket) => {
    if (__state__ !== 0) {
        socket.close(true);
        return;
    }
    {
        const msg = config.announce;
        if (msg != null)
            socket.send(Buffer.from("\x03" + msg, "utf-8"), { compress: true });
    }
    let socketId = process.hrtime.bigint().toString(36);
    socket.on("close", () => {
        socket.close(true);
        sockets.delete(socketId);
    });
    socket.on("message", (buf) => {
        switch (buf[0]) {
            case 1: // login
                {
                    const token = buf.toString("utf-8", 1, buf.byteLength);
                    if (token.length !== 2048) {
                        socket.close(true);
                        return;
                    }
                    secretsDB.get(token).then((res) => {
                        if (typeof res === "string") {
                            sockets.delete(socketId);
                            sockets.set(socketId = res, socket);
                            socket.send(Buffer.from("\x01" + res, "utf-8"), { compress: true });
                        }
                        else
                            socket.send(Buffer.from("\x02Token expired", "utf-8"), { compress: false });
                    }).catch((err) => {
                        socket.send(Buffer.from("\x02" + String(err), "utf-8"), { compress: true });
                    });
                }
                break;
            case 2: // gpt request
                {
                    const data = optJSON(buf.toString("utf-8", 1, buf.byteLength));
                    if (data == null || !Array.isArray(data)) {
                        socket.close(true);
                        return;
                    }
                    handleGPTReq(socket, data);
                }
                break;
            case 3: // fetch
                {
                    const length = buf.byteLength;
                    if (length < 11) {
                        socket.close(true);
                        return;
                    }
                    const func = sioPaths[buf[9]];
                    if (func == null) {
                        socket.close(true);
                        return;
                    }
                    let data = NettleWeb.NTON.decode(buf.subarray(10, length)) || [];
                    if (!Array.isArray(data))
                        data = [data];
                    Reflect.apply(func, void 0, data).then((data) => {
                        const raw = NettleWeb.NTON.encode(data);
                        const res = Buffer.allocUnsafe(raw.byteLength + 9);
                        res[0] = 12;
                        res.set(raw, 9);
                        res.set(buf.subarray(1, 9), 1);
                        socket.send(res, { compress: true });
                    }).catch((err) => {
                        console.error("API Request Error: ", err);
                        const raw = Buffer.from(String(err), "utf-8");
                        const res = Buffer.allocUnsafe(raw.byteLength + 9);
                        res[0] = 13;
                        res.set(raw, 9);
                        res.set(buf.subarray(1, 9), 1);
                        socket.send(res, { compress: true });
                    });
                }
                break;
            default:
                console.error("Invalid API request ID: ", buf[0]);
                break;
        }
    });
    sockets.set(socketId, socket);
});
//////////////////////////////////////////////////
// Error Handlers
//////////////////////////////////////////////////
process.on("SIGHUP", handleSignal);
process.on("SIGINT", handleSignal);
process.on("SIGTERM", handleSignal);
process.on("SIGQUIT", handleSignal);
process.on("uncaughtException", (error, origin) => {
    stderr.write("Uncaught error: " + origin + "\n");
    console.error(error);
});
process.on("unhandledRejection", () => {
    // ignore
});
//////////////////////////////////////////////////
// Finalize Init
//////////////////////////////////////////////////
stdout.write("\n\x1b[1;11;44;97mNettleWeb v0.0.1\x1b[0m\n\n", "utf-8");

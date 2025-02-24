import fs from "fs";
import dns from "dns";
import Path from "path";
import https from "https";
import crypto from "crypto";
import process from "process";
import NettleWeb from "@nettleweb/core";
import subprocess from "child_process";
import * as discord from "discord.js";
import * as nodemailer from "nodemailer";
import { Server as Engine } from "engine.io";
import { getLlama } from "node-llama-cpp";
import { ClassicLevel } from "classic-level";
async function tick(firstTime) {
    // DDNS Client
    try {
        const myip = (await fetchBuffer("https://ipinfo.io/ip"))?.toString("utf-8");
        if (myip == null)
            throw new Error("Failed to get current IP address");
        {
            const res = await fetch("https://api.cloudflare.com/client/v4/zones/8b7cdd310723cd60f59fe545122f4a9c/dns_records/c3f6761b12bfe5c3507c425801f83200", {
                body: JSON.stringify({
                    ttl: 300,
                    type: "A",
                    name: "mlx",
                    proxied: true,
                    content: myip,
                    comment: "Updated automatically by Cloudflare DDNS client"
                }, void 0, "\t"),
                method: "PUT",
                signal: AbortSignal.timeout(10000),
                headers: {
                    "Accept": "application/json",
                    "X-Auth-Key": config.cfAuthKey,
                    "X-Auth-Email": config.cfAuthEm
                }
            });
            if (!res.ok)
                throw new Error("Failed to fetch Cloudflare API");
            if (!JSON.parse(await res.text()).success)
                throw new Error("Remote returned unexpected response");
        }
        {
            const res = await fetch("https://api.cloudflare.com/client/v4/zones/57c5f63c270b082eb501284db92505fb/dns_records/fa67c7b96c05fd706d81e82f7509233c", {
                body: JSON.stringify({
                    ttl: 300,
                    type: "A",
                    name: "x",
                    proxied: false,
                    content: myip,
                    comment: "Updated automatically by Cloudflare DDNS client"
                }, void 0, "\t"),
                method: "PUT",
                signal: AbortSignal.timeout(10000),
                headers: {
                    "Accept": "application/json",
                    "X-Auth-Key": config.cfAuthKey,
                    "X-Auth-Email": config.cfAuthEm
                }
            });
            if (!res.ok)
                throw new Error("Failed to fetch Cloudflare API");
            if (!JSON.parse(await res.text()).success)
                throw new Error("Remote returned unexpected response");
        }
    }
    catch (err) {
        console.error("DDNS Client Address Update Error: ", err);
    }
    {
        if (firstTime && fs.existsSync("./local/articles.json") && (Date.now() - fs.lstatSync("./local/articles.json", { bigint: false, throwIfNoEntry: true }).mtimeMs) < 86400000) {
            const results = JSON.parse(fs.readFileSync("./local/articles.json", "utf-8"));
            const rate = results[0];
            if (typeof rate === "number") {
                usd2gbp = rate;
                results.shift();
            }
            articles = results;
        }
        const apiKey = config.newsapiKey;
        const results = [];
        const r1 = await fetchJSON("https://newsapi.org/v2/top-headlines?country=us&category=general&pageSize=50&apiKey=" + apiKey);
        if (r1 != null && r1.status === "ok") {
            for (const e of r1.articles) {
                if (e.title !== "[Removed]")
                    results.push(e);
            }
        }
        const r2 = await fetchJSON("https://newsapi.org/v2/top-headlines?country=us&category=business&pageSize=50&apiKey=" + apiKey);
        if (r2 != null && r2.status === "ok") {
            for (const e of r2.articles) {
                if (e.title !== "[Removed]")
                    results.push(e);
            }
        }
        const r3 = await fetchJSON("https://newsapi.org/v2/top-headlines?country=us&category=entertainment&pageSize=50&apiKey=" + apiKey);
        if (r3 != null && r3.status === "ok") {
            for (const e of r3.articles) {
                if (e.title !== "[Removed]")
                    results.push(e);
            }
        }
        if (results.length === 0)
            throw new Error("Failed to fetch articles");
        try {
            const r = await fetchJSON("https://open.er-api.com/v6/latest/USD");
            if (r != null && r.result === "success")
                results.unshift(usd2gbp = r.rates.GBP);
        }
        catch (err) {
            console.error("Failed to update currency exchange rate: ", err);
        }
        fs.writeFileSync("./local/articles.json", JSON.stringify(results, void 0, "\t"), {
            mode: 0o600,
            flush: true,
            encoding: "utf-8"
        });
        results.shift();
        articles = results;
    }
    setTimeout(tick, firstTime ? 86400000 - (Date.now() % 86400000) : 86400000, false);
}
function unsafeIP(ip) {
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
    else { // ipv6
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
    const hmac = crypto.createHmac("sha1", NettleWeb.Base32.decode(key));
    hmac.update(new Uint8Array(timeBuf.buffer, 0, 8));
    const hash = hmac.digest();
    const offset = hash[hash.length - 1] & 0xf;
    return (((hash[offset] & 0x7f) << 24 |
        (hash[offset + 1] & 0xff) << 16 |
        (hash[offset + 2] & 0xff) << 8 |
        (hash[offset + 3] & 0xff)) % 1e6).toString(10).padStart(6, "0");
}
function handleRequest(req, res) {
    const method = req.method;
    const headers = req.headers;
    const rawPath = req.url;
    const host = headers.host;
    if (method == null || rawPath == null || host == null || rawPath[0] !== "/") {
        res.writeHead(400, "", { "Content-Type": "text/plain" });
        res.end("400 Bad Request", "utf-8");
        return;
    }
    if (host === "service.nettleweb.com" || host === "api-v3.sharstonbooks.co.uk") {
        if (!(headers["user-agent"] || "").startsWith("Mozilla/5.0 ") || !rawPath.startsWith("/K7e8UQ1JqnTj/")) {
            res.writeHead(404, "", { "Content-Type": "text/plain" });
            res.end("404 Not Found", "utf-8");
        }
        else
            eio.handleRequest(req, res);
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
    if (host === "secure.nettleweb.com") {
        const url = new URL(rawPath, "https://nettleweb.com/");
        switch (url.pathname) {
            case "/dyn":
                {
                    const path = url.searchParams.get("p") || "";
                    if (path.length < 1) {
                        res.writeHead(400, "", { "Content-Type": "text/plain" });
                        res.end("400 Bad Request", "utf-8");
                        return;
                    }
                    switch (path) {
                        case "/":
                            res.writeHead(200, "", { "Content-Type": "text/plain" });
                            res.end(nettleTemplate
                                .replace("$KW", "nettleweb,free,online,game,games,html,html5,flash,dos,n64,nes,snes,classic,emulator,chat,store,chatgpt")
                                .replace("$DESC", "Play free online games, watch exclusive videos, and interact with a community that values your privacy. Explore our collection of HTML5, Flash, and classic games, engage in live chat, and enjoy a social experience without the snooping.")
                                .replace("$LINK", "https://nettleweb.com/")
                                .replace("$TITLE", "NettleWeb")
                                .replace("$CONTENT", "<h1>NettleWeb - A one-stop platform for gaming, shopping, and socializing</h1><p>Play over 3000 HTML5, Flash, and classic DOS games online, plus console game emulators and a community-driven game sharing platform. Join the ultimate gaming experience on NettleWeb!</p><p>Our vast collection includes a wide range of genres, from classic arcade titles to modern web-based games. Plus, with our easy-to-use game uploading and sharing features, you can play and share games with the community like never before.</p><p>And that's not all! NettleWeb also offers a range of console game emulators, so you can relive classic gaming experiences on your PC. Join our community today and discover a new world of gaming possibilities!</p><p>NettleWeb's vast library is home to games across all genres—action, adventure, puzzle, sports, and more. With HTML5, Flash, and DOS games, players can dive into everything from retro classics to innovative new titles that run seamlessly on modern browsers. For those who love console games, NettleWeb also includes a selection of emulators, offering a smooth gaming experience that captures the charm of your favorite consoles.</p>"), "utf-8");
                            break;
                        case "/apps":
                            res.writeHead(200, "", { "Content-Type": "text/plain" });
                            res.end(nettleTemplate
                                .replace("$KW", "")
                                .replace("$DESC", "Discover a treasure trove of useful tools and apps, including unblocker, game emulators, PC emulators, and private search engines. Explore the website for a variety of online resources and features.")
                                .replace("$LINK", "https://nettleweb.com/apps")
                                .replace("$TITLE", "NettleWeb Apps")
                                .replace("$CONTENT", "<h1>Apps</h1><h2>Unblocker</h2><p>A tool that enables you to access certain websites within a restricted network environment.</p><h2>YouTube Unblocked</h2><p>A private focused YouTube search client that allows you to view restricted videos as well as removing ads.</p><h2>PC Emulator</h2><p> </p><h2>Game Emulator</h2><p> </p><h2>Debug Console</h2><p> </p>"), "utf-8");
                            break;
                        case "/shop":
                            res.writeHead(200, "", { "Content-Type": "text/plain" });
                            res.end(nettleTemplate
                                .replace("$KW", "")
                                .replace("$DESC", "Shop with us! NettleWeb Store is an online marketplace where buyers and sellers connect. Browse and purchase a wide variety of items from our community of users.")
                                .replace("$LINK", "https://nettleweb.com/shop")
                                .replace("$TITLE", "NettleWeb Store")
                                .replace("$CONTENT", "<h1>Store</h1><div>Loading...</div><h2>Popular</h2><div>Loading...</div><h2>Trending</h2><div>Loading...</div><h2>Newly Added</h2><div>Loading...</div>"), "utf-8");
                            break;
                        case "/games":
                            {
                                let content = "<h1>Games</h1><div>Loading...</div>";
                                content += "<h2>Popular</h2><div>Loading...</div>";
                                content += "<h2>Trending</h2><div>Loading...</div>";
                                content += "<h2>Newly Added</h2><div>Loading...</div>";
                                content += "<h2>All Game Index</h2><br />";
                                for (const game of gameList)
                                    content += "<div><a href=\"/" + game.date.toString(36) + "\">" + escapeHTML(game.name) + "</a></div>";
                                res.writeHead(200, "", { "Content-Type": "text/plain" });
                                res.end(nettleTemplate
                                    .replace("$KW", "")
                                    .replace("$DESC", "Play 3500+ HTML5, Flash, and classic DOS games online, plus console game emulators and a community-driven game sharing platform. Join the ultimate gaming experience on NettleWeb!")
                                    .replace("$LINK", "https://nettleweb.com/games")
                                    .replace("$TITLE", "NettleWeb Games")
                                    .replace("$CONTENT", content), "utf-8");
                            }
                            break;
                        case "/videos":
                            res.writeHead(200, "", { "Content-Type": "text/plain" });
                            res.end(nettleTemplate
                                .replace("$KW", "")
                                .replace("$DESC", "Watch and stream videos on NettleWeb, featuring a vast collection of user-uploaded content, including music, movies, and TV shows. Explore and get information about videos from other sites, all in one place!")
                                .replace("$LINK", "https://nettleweb.com/videos")
                                .replace("$TITLE", "NettleWeb Videos")
                                .replace("$CONTENT", "<h1>Videos</h1><div>Loading...</div><h2>Popular</h2><div>Loading...</div><h2>Trending</h2><div>Loading...</div><h2>Newly Added</h2><div>Loading...</div>"), "utf-8");
                            break;
                        case "/terms":
                            res.writeHead(200, "", { "Content-Type": "text/plain" });
                            res.end(fs.readFileSync("./res/terms.html", "utf-8"), "utf-8");
                            break;
                        case "/privacy":
                            res.writeHead(200, "", { "Content-Type": "text/plain" });
                            res.end(fs.readFileSync("./res/privacy.html", "utf-8"), "utf-8");
                            break;
                        case "/feedback":
                            res.writeHead(200, "", { "Content-Type": "text/plain" });
                            res.end(redirectTemplate.replace("$URL", "https://docs.google.com/forms/d/e/1FAIpQLSfm3Fzhp1R4GCidei6l-FEA2yujuXuUBf_Sd50EJ5J7GN02oQ/viewform?embedded=true"), "utf-8");
                            break;
                        case "/reportbug":
                            res.writeHead(200, "", { "Content-Type": "text/plain" });
                            res.end(redirectTemplate.replace("$URL", "https://github.com/nettleweb/nettleweb/issues/new"), "utf-8");
                            break;
                        default:
                            switch (path.slice(0, 3)) {
                                case "/u/":
                                    {
                                        const uid = path.slice(3);
                                        if (uid.length < 50) {
                                            optUserInfo(uid).then((info) => {
                                                if (info == null) {
                                                    res.writeHead(404, "", { "Content-Type": "text/plain" });
                                                    res.end("404 Not Found", "utf-8");
                                                }
                                                else {
                                                    res.writeHead(301, "", { "Content-Type": "text/plain", "Location": "/@" + info.id });
                                                    res.end("301 Moved Permanently", "utf-8");
                                                }
                                            });
                                        }
                                        else {
                                            res.writeHead(404, "", { "Content-Type": "text/plain" });
                                            res.end("404 Not Found", "utf-8");
                                        }
                                    }
                                    return;
                                case "/g/":
                                    {
                                        const id = parseInt(path.slice(3), 36);
                                        if (Number.isSafeInteger(id) && id > 0) {
                                            for (const game of gameList) {
                                                if (game.date === id) {
                                                    res.writeHead(301, "", { "Content-Type": "text/plain", "Location": "/" + id.toString(36) });
                                                    res.end("301 Moved Permanently", "utf-8");
                                                    return;
                                                }
                                            }
                                        }
                                        res.writeHead(404, "", { "Content-Type": "text/plain" });
                                        res.end("404 Not Found", "utf-8");
                                    }
                                    return;
                                case "/v/":
                                    res.writeHead(404, "", { "Content-Type": "text/plain" });
                                    res.end("404 Not Found", "utf-8");
                                    return;
                                default:
                                    break;
                            }
                            if (path.slice(0, 2) === "/@") {
                                const user = path.slice(2);
                                if (user.length <= 50) {
                                    optGet(idDB, user).then((uid) => {
                                        if (uid != null) {
                                            res.writeHead(200, "", { "Content-Type": "text/plain" });
                                            res.end(nettleTemplate
                                                .replace("$KW", "")
                                                .replace("$DESC", "View @" + user + "'s profile at NettleWeb; Join NettleWeb today to play, chat and share within our community!")
                                                .replace("$LINK", "https://nettleweb.com/@" + user)
                                                .replace("$TITLE", "NettleWeb")
                                                .replace("$CONTENT", "<h1> - NettleWeb -  User Profile -- @" + user + "</h1><hr /><br /><div>Loading...</div>"), "utf-8");
                                        }
                                        else {
                                            res.writeHead(404, "", { "Content-Type": "text/plain" });
                                            res.end("404 Not Found", "utf-8");
                                        }
                                    });
                                }
                                else {
                                    res.writeHead(404, "", { "Content-Type": "text/plain" });
                                    res.end("404 Not Found", "utf-8");
                                }
                            }
                            else if (path.slice(0, 6) === "/join/") {
                                const code = path.slice(6);
                                if (code.length === 12) {
                                    optGet(groupCodeDB, code).then((chId) => {
                                        if (chId != null) {
                                            res.writeHead(200, "", { "Content-Type": "text/plain" });
                                            res.end(nettleTemplate
                                                .replace("$KW", "")
                                                .replace("$DESC", "Join the private group channel through this invite!")
                                                .replace("$LINK", "https://nettleweb.com/join/" + code)
                                                .replace("$TITLE", "NettleWeb")
                                                .replace("$CONTENT", "<div>Loading...</div>"), "utf-8");
                                        }
                                        else {
                                            res.writeHead(404, "", { "Content-Type": "text/plain" });
                                            res.end("404 Not Found", "utf-8");
                                        }
                                    });
                                }
                                else {
                                    res.writeHead(404, "", { "Content-Type": "text/plain" });
                                    res.end("404 Not Found", "utf-8");
                                }
                            }
                            else if (path.slice(0, 7) === "/reset/") {
                                const token = path.slice(7);
                                if (token.length === 256) {
                                    res.writeHead(200, "", { "Content-Type": "text/plain", "X-Robots-Tag": "noindex" });
                                    res.end(nettleTemplate
                                        .replace("$KW", "")
                                        .replace("$DESC", "")
                                        .replace("$LINK", "https://nettleweb.com/")
                                        .replace("$TITLE", "NettleWeb")
                                        .replace("$CONTENT", "<div>Loading...</div>"), "utf-8");
                                }
                                else {
                                    res.writeHead(404, "", { "Content-Type": "text/plain" });
                                    res.end("404 Not Found", "utf-8");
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
                                            res.writeHead(200, "", { "Content-Type": "text/plain" });
                                            res.end(nettleTemplate
                                                .replace("$KW", "")
                                                .replace("$DESC", "Play " + esn + " online for free at NettleWeb! No plugins/download required. " + escapeHTML(desc.slice(0, 100)) + "...")
                                                .replace("$LINK", "https://nettleweb.com/" + id.toString(36))
                                                .replace("$TITLE", esn + " - NettleWeb")
                                                .replace("$CONTENT", n + "<br /><br /><div>Loading...</div><br />"), "utf-8");
                                            return;
                                        }
                                    }
                                }
                                res.writeHead(404, "", { "Content-Type": "text/plain" });
                                res.end("404 Not Found", "utf-8");
                            }
                            else {
                                res.writeHead(404, "", { "Content-Type": "text/plain" });
                                res.end("404 Not Found", "utf-8");
                            }
                            break;
                    }
                }
                break;
            case "/pay.xml":
                // {
                // 	const a1 = (url.searchParams.get("a1") || "").trim();
                // 	const a2 = (url.searchParams.get("a2") || "").trim();
                // 	const c = (url.searchParams.get("c") || "").trim();
                // 	const r = (url.searchParams.get("r") || "").trim();
                // 	const n = (url.searchParams.get("n") || "").trim();
                // 	const p = (url.searchParams.get("p") || "").trim();
                // 	const i = url.searchParams.get("i") || "";
                // 	const u = url.searchParams.get("u") || "";
                // 	if (a1.length < 2 || c.length < 2 || r.length < 2 || n.length !== 2 || p.length < 2 || i.length < 4 || u.length !== 2048) {
                // 		res.writeHead(400, "", { "Content-Type": "text/plain" });
                // 		res.end("400 Bad Request", "utf-8");
                // 		return;
                // 	}
                // 	(async () => {
                // 		const uid = await optGet(secretsDB, u);
                // 		if (uid == null)
                // 			throw new Error("Invalid credentials");
                // 		const email = (await optUserInfo(uid))?.email;
                // 		if (email == null)
                // 			throw new Error("Internal database error");
                // 		const time = Date.now();
                // 		const list = JSON.parse(fs.readFileSync("./local/store.json", "utf-8"));
                // 		const orders: Record<string, OrderInfo> = Object.create(null);
                // 		const address = a1 + ", " + a2 + ", " + c + ", " + r + ", " + n + " (" + p + ")";
                // 		for (const e of i.split(";", 60)) {
                // 			for (const item of list.pros) {
                // 				const id = item.date.toString(36);
                // 				const user = item.user;
                // 				if (e === id && item.stock > 0) {
                // 					const order = (orders[user] ||= {
                // 						id: time.toString(36) + crypto.getRandomValues(Uint16Array.of(0))[0].toString(36),
                // 						pros: [],
                // 						date: time,
                // 						state: 0,
                // 						price: 0,
                // 						seller: user,
                // 						address: address,
                // 						buyerEmail: email,
                // 						sellerEmail: ""
                // 					});
                // 					const info = (order as any).sinfo || await optUserInfo(user);
                // 					if (info == null)
                // 						throw new Error("Internal database error");
                // 					(order as any).sellerEmail = info.email;
                // 					(order as any).price += item.price + ((info.paycc || "US") === n ? item.deliv1 : item.deliv2);
                // 					(order as any).sinfo = info;
                // 					order.pros.push(id);
                // 					item.stock--;
                // 					break;
                // 				}
                // 			}
                // 		}
                // 		let html: string = "<ul>";
                // 		for (const k of Object.keys(orders)) {
                // 			const order = orders[k];
                // 			const oid = order.id;
                // 			{
                // 				const info: UserInfo = (order as any).sinfo;
                // 				// Create page from template
                // 				html += "<li><h3>Order ID: " + oid + "</h3><div>Items: " + order.pros.length + "</div><div>Total: <b>" + (n === "GB" ? ("\xa3" + (order.price * usd2gbp).toFixed(2)) : ("$" + order.price)) + "</b> (including additional delivery fee)</div><h4>Seller Information</h4><div>UID: " + k + "</div><div>Name: " + escapeHTML(info.name || info.id) + "</div><div>Email: " + info.email + "</div><h4>How to pay?</h4><pre>" + escapeHTML(info.paydesc || "This seller has not specified any payment methods. Please contact the seller manually via the email provided above to continue your purchase.") + "</pre></li>";
                // 			}
                // 			await orderDB.put(oid, JSON.stringify(order, void 0, "\t"));
                // 			{
                // 				const data = (await optGet(sOrderDB, k) || "");
                // 				if (data.length > 0) {
                // 					const list = data.split(";");
                // 					list.unshift(oid);
                // 					await sOrderDB.put(k, list.join(";"));
                // 				} else await sOrderDB.put(k, oid);
                // 			}
                // 			{
                // 				const data = (await optGet(bOrderDB, uid) || "");
                // 				if (data.length > 0) {
                // 					const list = data.split(";");
                // 					list.unshift(oid);
                // 					await bOrderDB.put(uid, list.join(";"));
                // 				} else await bOrderDB.put(uid, oid);
                // 			}
                // 		}
                // 		fs.writeFileSync("./local/store.json", JSON.stringify(list, void 0, "\t"), {
                // 			mode: 0o600,
                // 			flush: true,
                // 			encoding: "utf-8"
                // 		});
                // 		res.writeHead(200, "", { "Content-Type": "application/xml" });
                // 		res.end(paymentTemplate.replace("$LIST", html + "</ul>"), "utf-8");
                // 	})().catch((err) => {
                // 		console.error("Order Payment Handler Error: ", err);
                // 		res.writeHead(500, "", { "Content-Type": "text/plain" });
                // 		res.end("500 Internal Server Error", "utf-8");
                // 	});
                // }
                res.writeHead(503, "", { "Content-Type": "text/plain" });
                res.end("503 Service Unavailable", "utf-8");
                break;
            case "/user.jpg":
                {
                    const id = url.searchParams.get("q") || "";
                    if (id.length < 1 || id.length > 50) {
                        res.writeHead(400, "", { "Content-Type": "text/plain" });
                        res.end("400 Bad Request", "utf-8");
                        return;
                    }
                    const path = "./local/avatar/" + id + ".jpg";
                    if (fs.existsSync(path)) {
                        res.writeHead(200, "", { "Content-Type": "image/jpeg" });
                        res.end(fs.readFileSync(path), "utf-8");
                    }
                    else {
                        res.writeHead(200, "", { "Content-Type": "image/jpeg" });
                        res.end(defaultAvatar, "utf-8");
                    }
                }
                break;
            case "/prev.jpg":
                {
                    const id = url.searchParams.get("q") || "";
                    if (id.length < 8 || id.length > 20) {
                        res.writeHead(400, "", { "Content-Type": "text/plain" });
                        res.end("400 Bad Request", "utf-8");
                        return;
                    }
                    const path = "./local/previews/" + id + ".jpg";
                    if (fs.existsSync(path)) {
                        res.writeHead(200, "", { "Content-Type": "image/jpeg" });
                        res.end(fs.readFileSync(path), "utf-8");
                    }
                    else {
                        res.writeHead(404, "", { "Content-Type": "text/plain" });
                        res.end("404 Not Found", "utf-8");
                    }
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
        res.writeHead(301, "", { "Content-Type": "text/plain", "Location": "https://nettleweb.com/" });
        res.end("301 Moved Permanently", "utf-8");
    }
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
        return JSON.parse(await userDB.get(uid));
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
        const chId = list[i];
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
            users: ulist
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
    const users = parts[1].split(",");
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
async function handleLike(id) {
    if (!Number.isSafeInteger(id) || id < 1640995200000 || id > Date.now())
        throw new Error("Invalid entry ID");
    const gid = id.toString(36);
    await likesDB.put(gid, ((parseInt(await optGet(likesDB, gid) || "0", 36) || 1) + 1).toString(36));
}
async function handleTunnel(url, mode) {
    if (typeof url !== "string" || !url.startsWith("http") || url.length > 2048)
        throw new Error("Invalid URL");
    if (typeof mode !== "number" || mode < 0)
        throw new Error("Invalid mode");
    return (mode === 20 ? "https://relay.unbioctium.com/?q=" : "https://x.linu.gq:9441/ns?u=") + encodeURIComponent(url);
}
async function handleArticles() {
    return articles;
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
        const list = JSON.parse(fs.readFileSync("./local/games/edit.json", "utf-8"));
        list.unshift(game);
        fs.writeFileSync("./local/games/edit.json", JSON.stringify(list, void 0, "\t"), {
            mode: 0o600,
            flush: true,
            encoding: "utf-8"
        });
    }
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
    await fs.promises.appendFile(path, buf, {
        mode: 0o600,
        flush: true
    });
    if (end) {
        const { name, type } = session;
        const ext = type === "dos" ? ".jsdos" : type === "flash" ? ".swf" : ".zip";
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
        const absFile = Path.join("./local/", file);
        if (fs.existsSync(absFile))
            throw new Error("Game already exists on the server");
        fs.renameSync(path, absFile);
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
}
function handleFetch(path, data) {
    switch (path) {
        case 0 /* SIOPath.login */:
            return handleLogin(data);
        case 10 /* SIOPath.login2 */:
            return handleLogin2(data[0], data[1]);
        case 11 /* SIOPath.register */:
            return handleRegister(data[0], data[1], data[2]);
        case 17 /* SIOPath.verifyemail */:
            return handleVerifyEmail(data[0], data[1]);
        case 18 /* SIOPath.verifyemail2 */:
            return handleVerifyEmail2(data[0], data[1]);
        case 43 /* SIOPath.revokesecrets */:
            return handleRevokeSecrets(data);
        case 21 /* SIOPath.resetpassword */:
            return handleResetPassword(data);
        case 76 /* SIOPath.resetpassword2 */:
            return handleResetPassword2(data[0], data[1]);
        case 44 /* SIOPath.enabletwofactor */:
            return handleEnableTwoFactor(data[0], data[1], data[2]);
        case 45 /* SIOPath.verifytwofactor */:
            return handleVerifyTwoFactor(data[0], data[1]);
        case 46 /* SIOPath.disabletwofactor */:
            return handleDisableTwoFactor(data[0], data[1]);
        case 1 /* SIOPath.userinfo */:
            return handleUserInfo(data);
        case 2 /* SIOPath.userdata */:
            return handleUserData(data);
        case 3 /* SIOPath.changeid */:
            return handleChangeId(data[0], data[1]);
        case 55 /* SIOPath.changebio */:
            return handleChangeBio(data[0], data[1]);
        case 20 /* SIOPath.changename */:
            return handleChangeName(data[0], data[1]);
        case 19 /* SIOPath.changeemail */:
            return handleChangeEmail(data[0], data[1]);
        case 4 /* SIOPath.changeavatar */:
            return handleChangeAvatar(data[0], data[1]);
        case 9 /* SIOPath.changePassword */:
            return handleChangePassword(data[0], data[1], data[2]);
        case 24 /* SIOPath.addfriend */:
            return handleAddFriend(data[0], data[1]);
        case 25 /* SIOPath.delfriend */:
            return handleDelFriend(data[0], data[1]);
        case 26 /* SIOPath.getfriends */:
            return handleGetFriends(data[0], data[1]);
        case 27 /* SIOPath.getchannels */:
            return handleGetChannels(data);
        case 58 /* SIOPath.getcomments */:
            return handleGetComments(data[0], data[1], data[2]);
        case 28 /* SIOPath.getmessages */:
            return handleGetMessages(data[0], data[1], data[2], data[3]);
        case 59 /* SIOPath.postcomment */:
            return handlePostComment(data[0], data[1], data[2]);
        case 8 /* SIOPath.postmessage */:
            return handlePostMessage(data[0], data[1], data[2]);
        case 61 /* SIOPath.editcomment */:
            return handleEditComment(data[0], data[1], data[2], data[3]);
        case 62 /* SIOPath.editmessage */:
            return handleEditMessage(data[0], data[1], data[2], data[3]);
        case 69 /* SIOPath.newdmchannel */:
            return handleNewDMChannel(data[0], data[1]);
        case 68 /* SIOPath.newgroupchat */:
            return handleNewGroupChat(data[0], data[1]);
        case 73 /* SIOPath.getgroupinfo */:
            return handleGetGroupInfo(data);
        case 72 /* SIOPath.getgroupusers */:
            return handleGetGroupUsers(data[0], data[1], data[2]);
        case 75 /* SIOPath.kickgroupuser */:
            return handleKickGroupUser(data[0], data[1], data[2]);
        case 70 /* SIOPath.joingroupchat */:
            return handleJoinGroupChat(data[0], data[1]);
        case 71 /* SIOPath.leavegroupchat */:
            return handleLeaveGroupChat(data[0], data[1]);
        case 74 /* SIOPath.changegroupname */:
            return handleChangeGroupName(data[0], data[1], data[2]);
        case 12 /* SIOPath.postFileMessage */:
            return handlePostFileMessage(data[0], data[1], data[2]);
        case 7 /* SIOPath.requestmessages */:
            return handleRequestMessages(data[0], data[1], data[2]);
        case 22 /* SIOPath.requestchannels */:
            return handleRequestChannels();
        case 60 /* SIOPath.getnotifications */:
            return handleGetNotifications(data);
        case 48 /* SIOPath.store */:
            return handleStore();
        case 49 /* SIOPath.addproduct */:
            return handleAddProduct(data[0], data[1], data[2], data[3], data[4], data[5], data[6], data[7], data[8], data[9]);
        case 50 /* SIOPath.getBOrders */:
            return handleGetBOrders(data);
        case 51 /* SIOPath.getSOrders */:
            return handleGetSOrders(data);
        case 52 /* SIOPath.cancelorder */:
            return handleCancelOrder(data[0], data[1], data[2]);
        case 53 /* SIOPath.confirmorder */:
            return handleConfirmOrder(data[0], data[1]);
        case 54 /* SIOPath.updatepayment */:
            return handleUpdatePayment(data[0], data[1], data[2]);
        case 40 /* SIOPath.ytsearch */:
            return handleYtSearch(data[0], data[1], data[2], data[3], data[4]);
        case 63 /* SIOPath.ytstream */:
            return handleYtStream(data[0], data[1]);
        case 67 /* SIOPath.ytchannel */:
            return handleYtChannel(data[0], data[1]);
        case 66 /* SIOPath.ytplaylist */:
            return handleYtPlaylist(data[0], data[1], data[2]);
        case 65 /* SIOPath.yttrending */:
            return handleYtTrending(data[0], data[1]);
        case 57 /* SIOPath.like */:
            return handleLike(data);
        case 41 /* SIOPath.tunnel */:
            return handleTunnel(data[0], data[1]);
        case 47 /* SIOPath.articles */:
            return handleArticles();
        case 56 /* SIOPath.gameinfo */:
            return handleGameInfo(data);
        case 13 /* SIOPath.uploadgame */:
            return handleUploadGame(data[0], data[1], data[2], data[3], data[4]);
        case 64 /* SIOPath.uploadgame2 */:
            return handleUploadGame2(data[0], data[1], data[2], data[3]);
        case 23 /* SIOPath.editgameinfo */:
            return handleEditInfo(data[0], data[1], data[2], data[3], data[4]);
        default:
            return Promise.reject("Error: Invalid operation: " + path);
    }
}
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
            threads: 4,
            sequences: 1,
            batchSize: 256,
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
            seed: 0,
            minP: 0,
            topK: 40,
            topP: 0.4,
            temperature: 0.8,
            evaluationPriority: 5
        })) {
            signal.throwIfAborted();
            tokens.push(token);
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
        httpServer.closeAllConnections();
        httpServer.closeIdleConnections();
        for (const proc of subprocesses) {
            if (!proc.kill(15))
                console.warn("Failed to stop child process: ", proc.pid);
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
        await chnlInfoDB.close();
        await channelsDB.close();
        await groupCodeDB.close();
        await notificationDB.close();
        await client.destroy();
        await userDB.close();
        await chatDB.close();
        await model.dispose();
        await llama.dispose();
        await new Promise((resolve) => setTimeout(resolve, 1000, null));
        fs.rmSync("./local/sessions", { force: true, recursive: true });
        for (const proc of subprocesses) {
            if (proc.exitCode == null)
                proc.kill(9);
        }
        process.exit(0);
    }
}
////////////////////////////////////////////////////////////
// INIT
////////////////////////////////////////////////////////////
let __state__ = 0;
const { argv: args, stdin, stdout, stderr } = process;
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
const ipv4asn = Object.freeze(JSON.parse(fs.readFileSync("./local/ipv4asn.txt", "utf-8")));
const ipv6asn = Object.freeze(JSON.parse(fs.readFileSync("./local/ipv6asn.txt", "utf-8")));
const favicon = fs.readFileSync("./res/favicon.ico");
const sockets = new Map();
const gameList = Object.freeze(JSON.parse(fs.readFileSync("./local/list_static.json", "utf-8")));
const userRegex = /^[\-a-z0-9]+$/;
const emailRegex = /(?:[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*|"(?:[\x01-\x08\x0b\x0c\x0e-\x1f\x21\x23-\x5b\x5d-\x7f]|\\[\x01-\x09\x0b\x0c\x0e-\x7f])*")@(?:(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?|\[(?:(?:(2(5[0-5]|[0-4][0-9])|1[0-9][0-9]|[1-9]?[0-9]))\.){3}(?:(2(5[0-5]|[0-4][0-9])|1[0-9][0-9]|[1-9]?[0-9])|[a-z0-9-]*[a-z0-9]:(?:[\x01-\x08\x0b\x0c\x0e-\x1f\x21-\x5a\x53-\x7f]|\\[\x01-\x09\x0b\x0c\x0e-\x7f])+)\])/;
const mentionRegex = /\@[\-a-z0-9]+/g;
const defaultAvatar = fs.readFileSync("./res/user.png");
const nettleTemplate = fs.readFileSync("./res/nettle.html", "utf-8");
const paymentTemplate = fs.readFileSync("./res/pay.html", "utf-8");
const redirectTemplate = fs.readFileSync("./res/redirect.html", "utf-8");
const resetEmailTemplate = fs.readFileSync("./res/resetemail.html", "utf-8");
const verifyEmailTemplate = fs.readFileSync("./res/verifyemail.html", "utf-8");
//////////////////////////////////////////////////
// Misc Init
//////////////////////////////////////////////////
let usd2gbp = 1;
let articles = [];
tick(true); // let it go! don't add await here!
const transport = nodemailer.createTransport({
    auth: config.emailAuth,
    host: "smtp.resend.com",
    port: 465,
    name: "",
    secure: true,
    requireTLS: true
});
const subprocesses = [];
for (const service of [{
        cmd: "java",
        args: [
            "-Xms256m",
            "-Xmx1024m",
            "-jar", Path.resolve("./res/YTProxy-0.1.0.jar"),
            "-host", "127.0.0.1",
            "-port", "8080",
            "-proxy", config.ytProxy
        ]
    }, ...config.services]) {
    const proc = subprocess.spawn(service.cmd, service.args, {
        cwd: "/",
        stdio: "pipe",
        shell: false,
        detached: false,
        killSignal: "SIGKILL",
        windowsHide: true
    });
    proc.stdin.end();
    proc.stdout.pipe(stdout, { end: true });
    proc.stderr.pipe(stderr, { end: true });
    proc.on("exit", (code, signal) => {
        if (code !== 0)
            console.error("Child process exited with error code: ", code, "Signal: ", signal);
        const i = subprocesses.indexOf(proc, 0);
        if (i >= 0)
            subprocesses.splice(i, 1);
    });
    proc.on("disconnect", () => {
        console.warn("Child process disconnected: ", proc.pid);
        const i = subprocesses.indexOf(proc, 0);
        if (i >= 0)
            subprocesses.splice(i, 1);
    });
    subprocesses.push(proc);
}
const ugameSessions = Object.create(null);
const twoFactorTokens = Object.create(null);
const verifyEmailCodes = [];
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
// GPU Worker
//////////////////////////////////////////////////
const gpuLock = new NettleWeb.AsyncLock();
const llama = await getLlama({
    gpu: "cuda",
    build: "auto",
    maxThreads: 32,
    progressLogs: true,
    usePrebuiltBinaries: false,
    existingPrebuiltBinaryMustMatchBuildOptions: true
});
const model = await llama.loadModel({
    useMmap: false,
    useMlock: false,
    modelPath: config.llamaModelPath,
    gpuLayers: 32,
    checkTensors: true,
    ignoreMemorySafetyChecks: true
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
await new Promise((resolve) => {
    client.once("ready", resolve);
});
const user = client.user;
try {
    await user.edit({
        banner: "./res/banner.png",
        avatar: "./res/logo512.png",
        username: "WhiteSpider\ud83d\udc8e"
    });
}
catch (err) {
}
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
const httpServer = https.createServer({
    key: fs.readFileSync("./local/ssl/key.txt", "utf-8"),
    cert: fs.readFileSync("./local/ssl/cert.txt", "utf-8"),
    noDelay: false,
    keepAlive: false,
    minVersion: "TLSv1.3",
    maxVersion: "TLSv1.3",
    maxHeaderSize: 32768,
    requestTimeout: 15000,
    rejectUnauthorized: true,
    joinDuplicateHeaders: true
}, void 0);
httpServer.on("secureConnection", (sock) => {
    if (unsafeIP(sock.remoteAddress))
        sock.end("Forbidden", "utf-8");
});
httpServer.on("request", (req, res) => {
    try {
        handleRequest(req, res);
    }
    catch (err) {
        console.error("HTTP Request Handler Error: ", err);
        res.writeHead(500, "", { "Content-Type": "text/plain" });
        res.end("500 Internal Server Error", "utf-8");
    }
});
httpServer.on("upgrade", (req, sock, head) => {
    const path = req.url;
    const host = req.headers.host;
    if (path == null || host == null || path[0] !== "/") {
        sock.end("Bad Request", "utf-8");
        return;
    }
    if ((host === "service.nettleweb.com" || host === "api-v3.sharstonbooks.co.uk") && path.startsWith("/K7e8UQ1JqnTj/"))
        eio.handleUpgrade(req, sock, head);
    else
        sock.end("Forbidden", "utf-8");
});
httpServer.on("error", (err) => {
    console.error("HTTP Server Error: ", err);
});
httpServer.listen(443, "0.0.0.0", 255, () => {
    let address = httpServer.address() || "unknown address";
    if (typeof address !== "string")
        address = address.address + ":" + address.port;
    console.log("HTTP server started on " + address);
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
    httpCompression: true,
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
                    handleFetch(buf[9], NettleWeb.NTON.decode(buf.subarray(10, length))).then((data) => {
                        const raw = NettleWeb.NTON.encode(data);
                        const res = Buffer.alloc(raw.byteLength + 9);
                        res[0] = 12;
                        res.set(raw, 9);
                        res.set(buf.subarray(1, 9), 1);
                        socket.send(res, { compress: true });
                    }).catch((err) => {
                        console.error("API Request Error: ", err);
                        const raw = Buffer.from(String(err), "utf-8");
                        const res = Buffer.alloc(raw.byteLength + 9);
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

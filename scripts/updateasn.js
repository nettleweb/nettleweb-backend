#!/bin/env node
import fs from "fs";
import Path from "path";

const baseDir = Path.resolve(Path.dirname(import.meta.dirname));

Object.defineProperty(BigInt.prototype, "toJSON", {
	value: function () {
		return this.toString(10);
	},
	writable: false,
	enumerable: false,
	configurable: false
});

console.log("Updating IPv4 ASN database...");

{
	const res = await fetch("https://cdn.jsdelivr.net/npm/@ip-location-db/iptoasn-asn/iptoasn-asn-ipv4-num.csv");
	if (!res.ok)
		throw new Error("Failed to update ipv4-asn database. Remote returned error status code: " + res.status);

	const data = [];

	for (const [i1, i2, ...val] of (await res.text()).trim().split("\n").map((e) => e.split(","))) {
		const str = val.join(",").trim().toLowerCase();
		if (str.indexOf("bot") >= 0 || str.indexOf("google") >= 0 || str.indexOf("safety") >= 0 || str.indexOf("security") >= 0 || str.indexOf("netcraft") >= 0)
			data.push([BigInt(i1), BigInt(i2)]);
	}

	fs.writeFileSync(Path.join(baseDir, "/local/ipv4asn.txt"), JSON.stringify(data, void 0, "\t"), {
		mode: 0o600,
		flush: true,
		encoding: "utf-8"
	});
}

console.log("Updating IPv6 ASN database...");

{
	const res = await fetch("https://cdn.jsdelivr.net/npm/@ip-location-db/iptoasn-asn/iptoasn-asn-ipv6-num.csv");
	if (!res.ok)
		throw new Error("Failed to update ipv4-asn database. Remote returned error status code: " + res.status);

	const data = [];

	for (const [i1, i2, ...val] of (await res.text()).trim().split("\n").map((e) => e.split(","))) {
		const str = val.join(",").trim().toLowerCase();
		if (str.indexOf("bot") >= 0 || str.indexOf("google") >= 0 || str.indexOf("safety") >= 0 || str.indexOf("security") >= 0 || str.indexOf("netcraft") >= 0)
			data.push([BigInt(i1), BigInt(i2)]);
	}

	fs.writeFileSync(Path.join(baseDir, "/local/ipv6asn.txt"), JSON.stringify(data, void 0, "\t"), {
		mode: 0o600,
		flush: true,
		encoding: "utf-8"
	});
}

#!/bin/env node
import fs from "fs";
import Path from "path";
import { ClassicLevel } from "classic-level";

const baseDir = Path.resolve(Path.dirname(import.meta.dirname));

const chatDB = new ClassicLevel(Path.join(baseDir, "/local/chats/"), {
	keyEncoding: "utf8",
	valueEncoding: "utf8",
	errorIfExists: false,
	createIfMissing: true,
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
await countDB.open({
	passive: false,
	errorIfExists: false,
	createIfMissing: true
});

const list = Object.create(null);

for await (const [k, v] of countDB.iterator())
	list[k] = parseInt(v, 36) || -1;

fs.writeFileSync(Path.join(baseDir, "/local/count.txt"), JSON.stringify(list, void 0, "\t"), {
	mode: 0o600,
	flush: true,
	encoding: "utf-8"
});

await countDB.close();
await chatDB.close();

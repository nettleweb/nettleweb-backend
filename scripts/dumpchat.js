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

const stream = fs.createWriteStream(Path.join(baseDir, "dump.txt"), {
	mode: 0o600,
	start: 0,
	flush: true,
	encoding: "utf-8"
});

for await (const [k, v] of chatDB.iterator())
	stream.write("[" + k + "] : [" + v + "]\n");

stream.end("\n\nChatDB Dump " + Date() + " keep this file secure!", "utf-8");

await chatDB.close();

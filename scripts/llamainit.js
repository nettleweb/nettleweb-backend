#!/bin/env node
import { getLlama } from "node-llama-cpp";

const llama = await getLlama({
	gpu: "cuda",
	build: "auto",
	maxThreads: 32,
	progressLogs: true,
	usePrebuiltBinaries: false,
	existingPrebuiltBinaryMustMatchBuildOptions: true
});

await llama.dispose();

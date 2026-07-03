// Slice 14 of the reimagine-tend plan (the droppable dedupe, minimum viable
// scope): ONE FNV implementation for the JS side of the duplicated
// tend.ts / tend-runtime.mjs pair. The golden-vector fixture that already
// locks 5 implementations gains fnv-core as a consumer, and tend-runtime's
// re-export is identity-locked so a silent fork is impossible. (The full
// session/RPC/board lifecycle dedupe stays deferred by design — the plan's
// DROPPABLE marker and the design-review guidance both put it after the
// journal has survived daily use.)

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { fnv32Hex, fnv64Hex } from "../src/fnv-core.mjs";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = JSON.parse(readFileSync(path.join(DIR, "..", "src", "fnv-golden-vectors.json"), "utf8"));

test("fnv-core matches the shared golden vectors (both widths)", () => {
	for (const { input, hex } of FIXTURE.fnv32) {
		assert.equal(fnv32Hex(input), hex, `fnv32 ${JSON.stringify(input)}`);
	}
	for (const { input, hex } of FIXTURE.fnv64) {
		assert.equal(fnv64Hex(input), hex, `fnv64 ${JSON.stringify(input)}`);
	}
});

test("tend-runtime's hashText IS fnv-core's fnv32Hex — identity, not equivalence", async () => {
	const url = new URL(pathToFileURL(path.join(DIR, "..", "..", "..", "tools", "tend-runtime.mjs")));
	url.searchParams.set("t", `fnv-${Date.now()}`);
	const runtime = await import(url.href);
	assert.equal(runtime.hashText, fnv32Hex, "tend-runtime must re-export the shared function itself");
});

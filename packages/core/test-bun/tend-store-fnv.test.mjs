/**
 * Characterization test: tend-store.ts hashText FNV-32 cross-language parity (P1)
 *
 * Pins the PRODUCTION hashText in tend-store.ts to the same shared golden
 * fixture used by workspace-resolver.mjs (spec-mirror) and tend_workspace.rs
 * (Rust). Any future drift — including a revert to UTF-16 charCodeAt — will fail
 * here immediately.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const EXT_DIR = path.dirname(fileURLToPath(import.meta.url));

// Load the shared golden-vector fixture (one directory up from agent/extensions/).
const FIXTURE_PATH = path.join(EXT_DIR, "..", "..", "packages", "core", "src", "fnv-golden-vectors.json");
const FIXTURE = JSON.parse(readFileSync(FIXTURE_PATH, "utf8"));

// Bun resolves .ts imports directly — no build step needed.
const { hashText } = await import("./tend-store.ts");

test("hashText (tend-store) matches FNV-32 golden vectors for all entries including non-ASCII", () => {
	for (const { input, hex } of FIXTURE.fnv32) {
		const actual = hashText(input);
		assert.equal(
			actual,
			hex,
			`FNV-32 mismatch for input ${JSON.stringify(input)}: got ${actual}, expected ${hex}`,
		);
	}
});

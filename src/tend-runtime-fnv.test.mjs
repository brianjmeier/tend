/**
 * Pin the CLI runtime's FNV-32 hashText to the shared golden-vector fixture.
 *
 * tools/tend-runtime.mjs computes the cross-process manual session key
 * `manual:${contextId}:${hashText(repoUrl)}:${branch}`. That key must match the
 * extension (agent/extensions/contexts-store.ts), the spec-mirror
 * (src/workspace-resolver.mjs) and Rust (src-tauri/src/tend_workspace.rs) so
 * the CLI board and the extension resolve to the SAME session for a given repo.
 * This test fails the moment the CLI hash drifts back to UTF-16 code units.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { hashText } from "../tools/tend-runtime.mjs";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = JSON.parse(readFileSync(path.join(DIR, "..", "packages", "core", "src", "fnv-golden-vectors.json"), "utf8"));

test("CLI runtime hashText matches the shared FNV-32 golden vectors (incl. non-ASCII)", () => {
	for (const { input, hex } of FIXTURE.fnv32) {
		assert.equal(
			hashText(input),
			hex,
			`CLI hashText mismatch for ${JSON.stringify(input)}: got ${hashText(input)}, expected ${hex}`,
		);
	}
});

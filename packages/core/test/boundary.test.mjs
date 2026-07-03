// The boundary ratchet — the enforced "Definition of 100%" from
// docs/core-package-plan.md. Delegates to scripts/boundary-scan.mjs: fails on
// any NEW violation (logic leaked across a boundary) and on any STALE
// allowlist entry (a violation was fixed — delete its entry so the fix is
// locked in). The allowlist only ever shrinks; when it reaches empty, this
// test IS the permanent decoupling guard.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

test("boundary ratchet: no new violations, no stale allowlist entries", () => {
	const result = spawnSync(process.execPath, [path.join(ROOT, "scripts", "boundary-scan.mjs")], {
		encoding: "utf8",
		timeout: 30_000,
	});
	assert.equal(
		result.status,
		0,
		`boundary drift:\n${result.stdout}${result.stderr}`,
	);
});

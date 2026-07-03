// Vendor-sync ratchet — the no-build webview can only import inside app/
// (frontendDist: "../app"), so webview-safe core modules ship as committed
// byte-identical mirrors under app/vendor/core/. Canonical lives in
// packages/core/src; this test makes a silent fork impossible.
//
// Out of sync? Run:  cp packages/core/src/<name> app/vendor/core/<name>

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

// Every module mirrored into the webview: [canonical, mirror]
const MIRRORS = [["packages/core/src/diff-doc.js", "app/vendor/core/diff-doc.js"]];

for (const [canonical, mirror] of MIRRORS) {
	test(`vendor mirror ${mirror} is byte-identical to ${canonical}`, () => {
		assert.equal(
			readFileSync(path.join(ROOT, mirror), "utf8"),
			readFileSync(path.join(ROOT, canonical), "utf8"),
			`stale mirror — run: cp ${canonical} ${mirror}`,
		);
	});
}

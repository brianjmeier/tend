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
const MIRRORS = [
	["packages/core/src/diff-doc.js", "app/vendor/core/diff-doc.js"],
	["packages/core/src/session-names.js", "app/vendor/core/session-names.js"],
	["packages/core/src/terminal-bridge.js", "app/vendor/core/terminal-bridge.js"],
	["packages/core/src/transport-profile.js", "app/vendor/core/transport-profile.js"],
	["packages/core/src/transport-invoke.js", "app/vendor/core/transport-invoke.js"],
	["packages/core/src/transport-state.js", "app/vendor/core/transport-state.js"],
	["packages/core/src/provision-remote.js", "app/vendor/core/provision-remote.js"],
	["packages/core/src/feed-channel.js", "app/vendor/core/feed-channel.js"],
	["packages/core/src/feed-source.js", "app/vendor/core/feed-source.js"],
	["packages/core/src/board-reduce.js", "app/vendor/core/board-reduce.js"],
	["packages/core/src/rail-groups.js", "app/vendor/core/rail-groups.js"],
	["packages/core/src/attention-route.js", "app/vendor/core/attention-route.js"],
	["packages/core/src/board-screen.js", "app/vendor/core/board-screen.js"],
	["packages/core/src/context-screen.js", "app/vendor/core/context-screen.js"],
	["packages/core/src/screen-model.js", "app/vendor/core/screen-model.js"],
	["packages/core/src/pane-layout.js", "app/vendor/core/pane-layout.js"],
	["packages/core/src/canvas-layout.js", "app/vendor/core/canvas-layout.js"],
	["packages/core/src/morph-rects.js", "app/vendor/core/morph-rects.js"],
	["packages/core/src/board-layout.js", "app/vendor/core/board-layout.js"],
	["packages/core/src/ask-form.js", "app/vendor/core/ask-form.js"],
	["packages/core/src/model-label.js", "app/vendor/core/model-label.js"],
	["packages/core/src/view-schema.js", "app/vendor/core/view-schema.js"],
	["packages/core/src/view-html.js", "app/vendor/core/view-html.js"],
	["packages/core/src/client.mjs", "app/vendor/core/client.js"],
];

for (const [canonical, mirror] of MIRRORS) {
	test(`vendor mirror ${mirror} is byte-identical to ${canonical}`, () => {
		assert.equal(
			readFileSync(path.join(ROOT, mirror), "utf8"),
			readFileSync(path.join(ROOT, canonical), "utf8"),
			`stale mirror — run: cp ${canonical} ${mirror}`,
		);
	});
}

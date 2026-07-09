// React/Vite bundles canonical core modules directly. The old static renderer
// mirror lives only under reference/static-renderer for migration archaeology.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");

test("React renderer imports canonical core modules instead of app vendor mirrors", () => {
	assert.equal(existsSync(path.join(ROOT, "app", "vendor", "core")), false);

	const rendererState = read("react-app/src/state/useTendBoardData.ts");
	const contextOverview = read("react-app/src/state/contextOverview.js");
	const sessionPane = read("react-app/src/state/sessionPane.js");
	const combined = `${rendererState}\n${contextOverview}\n${sessionPane}`;

	for (const moduleName of [
		"client.mjs",
		"transport-profile.js",
		"pane-layout.js",
		"screen-model.js",
		"context-screen.js",
		"rail-groups.js",
	]) {
		assert.match(combined, new RegExp(`packages/core/src/${moduleName.replace(".", "\\.")}`));
	}
	assert.doesNotMatch(combined, /app\/vendor|vendor\/core|reference\/static-renderer/);
});

test("legacy vendor mirrors are quarantined as static migration reference only", () => {
	assert.equal(existsSync(path.join(ROOT, "reference", "static-renderer", "vendor", "core", "client.js")), true);
});

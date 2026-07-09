import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const LEGACY_STATIC_RENDERER = "reference/static-renderer";

test("legacy static renderer is quarantined, not booted as Tend", () => {
	assert.equal(existsSync("app"), false, "tend/app must not exist as a runnable renderer path");
	assert.equal(existsSync(`${LEGACY_STATIC_RENDERER}/index.html`), true);
	assert.equal(existsSync(`${LEGACY_STATIC_RENDERER}/main.js`), true);

	const legacyHtml = readFileSync(`${LEGACY_STATIC_RENDERER}/index.html`, "utf8");
	const legacyJs = readFileSync(`${LEGACY_STATIC_RENDERER}/main.js`, "utf8");
	assert.match(legacyHtml, /<main class="board-shell"/);
	assert.match(legacyJs, /invokeTend/);
});

test("React owns the Tend boot path", () => {
	const reactHtml = readFileSync("react-app/index.html", "utf8");
	const reactEntry = readFileSync("react-app/src/main.tsx", "utf8");
	const vite = readFileSync("vite.config.ts", "utf8");
	const tauri = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));

	assert.match(reactHtml, /<div id="root"><\/div>/);
	assert.match(reactEntry, /<TendBoardShell \/>/);
	assert.match(vite, /root: "react-app"/);
	assert.match(vite, /outDir: "\.\.\/dist\/renderer"/);
	assert.equal(tauri.build.frontendDist, "../dist/renderer");
});

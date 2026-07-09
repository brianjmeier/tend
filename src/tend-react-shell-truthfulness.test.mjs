import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(path, "utf8");

test("shell selection stays empty on the board so the first context can activate", () => {
	const shell = read("react-app/src/state/useTendShellState.ts");

	assert.match(shell, /board\.activeContextId\s*\?\s*board\.contexts\.find/);
	assert.match(shell, /:\s*EMPTY_CONTEXT/);
	assert.doesNotMatch(shell, /\?\?\s*board\.contexts\[0\]/);
});

test("shell and app expose demo data as a prominent non-live state", () => {
	const shell = read("react-app/src/state/useTendShellState.ts");
	const app = read("react-app/src/App.tsx");

	assert.match(shell, /isDemoData:\s*board\.isDemoData/);
	assert.match(app, /shell\.isDemoData\s*\?\s*\(/);
	assert.match(app, /Demo data/);
	assert.match(app, /The Tend bridge is unavailable/);
});

test("partial context creation opens the created context and preserves the session failure reason", () => {
	const shell = read("react-app/src/state/useTendShellState.ts");

	assert.match(shell, /sessionStartFailure/);
	assert.match(shell, /board\.openContext\(result\.contextId\)/);
	assert.match(shell, /created; session could not start/);
});

test("active profile location is visible, not only embedded in an accessible name", () => {
	const app = read("react-app/src/App.tsx");

	assert.match(app, /className="profile-location">\{activeProfile\.location\}<\/span>/);
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(path, "utf8");

test("React workspace renders the locked Fractal board projection instead of a blank pane", () => {
	const app = read("react-app/src/App.tsx");
	const state = read("react-app/src/state/useTendBoardData.ts");

	assert.match(state, /import \{ buildBoardOverview \} from "\.\/boardOverview\.js";/);
	assert.match(state, /board:\s*pane\.screenState\.level === "empty"\s*\? buildBoardOverview\(\{ board, records \}\)\s*:\s*undefined/);
	assert.match(app, /function BoardOverview\(/);
	assert.match(app, /const headline = overview\.headline/);
	assert.match(app, /headline\.total/);
	assert.match(app, /headline\.causeText/);
	assert.match(app, /overview\.contexts\.map/);
	assert.match(app, /onOpenContext\(context\.id\)/);
	assert.match(app, /pane\.board \? \(/);
});

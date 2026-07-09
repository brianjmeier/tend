import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(path, "utf8");

test("React board data keeps real empty boards empty instead of showing demo seeds", () => {
	const boardData = read("react-app/src/state/useTendBoardData.ts");
	const shellState = read("react-app/src/state/useTendShellState.ts");

	assert.match(boardData, /export function emptyBoard\(\)/);
	assert.match(boardData, /contexts:\s*\[\]/);
	assert.match(boardData, /export function mapContexts\(board: TendBoardData\)/);
	assert.match(boardData, /if \(contexts\.length === 0\) return \[\];/);
	assert.doesNotMatch(boardData, /if \(contexts\.length === 0\) return BOARD_CONTEXT_SEEDS/);
	assert.match(boardData, /setBoard\(emptyBoard\(\)\)/);
	assert.match(boardData, /response\.code === "TAURI_UNAVAILABLE"[\s\S]*setBoard\(sampleBoard\(\)\)/);
	assert.match(shellState, /EMPTY_CONTEXT/);
	assert.doesNotMatch(shellState, /firstSeed\(board\.contexts\)/);
});

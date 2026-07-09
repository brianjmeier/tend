import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
	activeContextIdForWorkspace,
	contextCreationResult,
} from "../react-app/src/state/boardState.js";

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

test("board-level workspace does not select the first context before activation", () => {
	const workspace = {
		focusedId: "p1",
		panes: [{ id: "p1", screenState: { level: "empty" } }],
	};

	assert.equal(activeContextIdForWorkspace(workspace), undefined);
});

test("focused context and session screens report their owning context", () => {
	assert.equal(
		activeContextIdForWorkspace(
			{
				focusedId: "p2",
				panes: [
					{ id: "p1", screenState: { level: "empty" } },
					{ id: "p2", screenState: { level: "context", contextId: "build" } },
				],
			},
		),
		"build",
	);
	assert.equal(
		activeContextIdForWorkspace(
			{
				focusedId: "p1",
				panes: [{ id: "p1", screenState: { level: "session", contextId: "review", sessionId: "s1" } }],
			},
		),
		"review",
	);
});

test("offline sample content is explicitly exposed as demo data", () => {
	const boardData = read("react-app/src/state/useTendBoardData.ts");

	assert.match(boardData, /isDemoData: boolean/);
	assert.match(boardData, /setIsDemoData\(true\)/);
	assert.match(boardData, /connectionState,\s*contexts,\s*isDemoData,/);
});

test("context creation reports session-start failure as an honest partial success", () => {
	const startFailure = {
		ok: false,
		code: "SESSION_START_FAILED",
		message: "tmux is unavailable",
		data: { contextId: "research" },
	};

	assert.deepEqual(contextCreationResult("research", startFailure), {
		ok: true,
		data: {
			contextId: "research",
			sessionStarted: false,
			partial: true,
			sessionStartFailure: startFailure,
		},
	});
});

test("context creation preserves the successful session-start outcome", () => {
	assert.deepEqual(contextCreationResult("research", { ok: true, data: { session: { id: "s1" } } }), {
		ok: true,
		data: { contextId: "research", sessionStarted: true },
	});
});

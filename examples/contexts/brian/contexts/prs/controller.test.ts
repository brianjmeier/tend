/**
 * The board file's mutes (PR-07): a mute is one PR at one head, kept on
 * board.json so it survives a restart; a board saved before mutes existed
 * reads as none muted; and the loop's comparison against the market read
 * drops a record whose PR moved on or left, never one it cannot check.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { emptyBoardState, loadBoardState, mutesStanding, saveBoardState } from "./controller";

const directories: string[] = [];
afterEach(() => {
	for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});
const boardPath = (): string => {
	const directory = mkdtempSync(join(tmpdir(), "prs-board-"));
	directories.push(directory);
	return join(directory, "board.json");
};

describe("the board's mutes", () => {
	test("a board saved before mutes existed reads as none muted; a saved mute reads back", async () => {
		const path = boardPath();
		const { muted: _legacy, ...before } = emptyBoardState();
		writeFileSync(path, JSON.stringify(before));
		const legacy = await loadBoardState(path);
		expect(legacy.ok && legacy.state.muted).toEqual({});
		await saveBoardState(path, { ...emptyBoardState(), muted: { "3473": "a".repeat(40) } });
		const saved = await loadBoardState(path);
		expect(saved.ok && saved.state.muted).toEqual({ "3473": "a".repeat(40) });
	});

	test("a record that is not PR → head fails the board closed like any other", async () => {
		const path = boardPath();
		writeFileSync(path, JSON.stringify({ ...emptyBoardState(), muted: { "3473": 7 } }));
		expect((await loadBoardState(path)).ok).toBe(false);
	});

	test("against the market read a mute stands at its head, drops when the head moved or the PR left, and nothing drops without a read", () => {
		const muted = { "1": "a".repeat(40), "2": "b".repeat(40), "3": "c".repeat(40) };
		const prs = [
			{ pr: 1, headSha: "a".repeat(40) },
			{ pr: 2, headSha: "d".repeat(40) },
		];
		expect(mutesStanding(muted, prs)).toEqual({ "1": "a".repeat(40) });
		expect(mutesStanding(muted, null)).toEqual(muted);
	});
});

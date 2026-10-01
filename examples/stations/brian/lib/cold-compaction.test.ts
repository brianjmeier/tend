/**
 * A cold conversation is compacted only when its own reading says it is
 * big enough for every program to do it: a small or unmeasured one is left
 * as it is, and a resting one is revived before it is asked.
 */

import { expect, test } from "bun:test";

import { COMPACTION_FLOOR_PERCENT } from "tend";
import { compactIfWorthIt, type CompactingSessions } from "./cold-compaction";

const recorder = () => {
	const calls: string[] = [];
	const sessions: CompactingSessions = {
		revive: async (id) => { calls.push(`revive ${id}`); },
		configure: async ({ id }) => { calls.push(`compact ${id}`); },
	};
	return { calls, sessions };
};

test("a conversation under the floor, or one whose size its program never reported, is left uncompacted", async () => {
	const { calls, sessions } = recorder();
	await compactIfWorthIt(sessions, "small", { alive: true, conversation: { contextPercent: COMPACTION_FLOOR_PERCENT - 1 } });
	await compactIfWorthIt(sessions, "unmeasured", { alive: true, conversation: {} });
	await compactIfWorthIt(sessions, "not-a-conversation", { alive: true });
	await compactIfWorthIt(sessions, "unknown", undefined);
	expect(calls).toEqual([]);
});

test("a conversation at the floor or over is compacted; a resting one is revived first", async () => {
	const { calls, sessions } = recorder();
	await compactIfWorthIt(sessions, "awake", { alive: true, conversation: { contextPercent: COMPACTION_FLOOR_PERCENT } });
	await compactIfWorthIt(sessions, "resting", { alive: false, conversation: { contextPercent: 64 } });
	expect(calls).toEqual(["compact awake", "revive resting", "compact resting"]);
});

test("a refusal the program still gives is the caller's to hear", async () => {
	const sessions: CompactingSessions = {
		revive: async () => {},
		configure: async () => { throw new Error("Nothing to compact (session too small)"); },
	};
	await expect(compactIfWorthIt(sessions, "pi", { alive: true, conversation: { contextPercent: 30 } })).rejects.toThrow("Nothing to compact");
});

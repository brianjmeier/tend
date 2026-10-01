/**
 * A cold conversation is compacted only when its own reading says it is
 * big enough against the agent policy's one floor: a small or unmeasured
 * one is left as it is, a resting one is revived before it is asked, and
 * with no fallback written there is no floor and nothing is compacted.
 */

import { expect, test } from "bun:test";

import type { AgentFallback } from "tend";
import { compactIfWorthIt, type CompactingSessions } from "./cold-compaction";

const FALLBACK: AgentFallback = {
	rungs: [{ program: "pi" }],
	rules: { onWarning: "stay", compactFromPercent: 30, returnOnReset: true },
};

const recorder = () => {
	const calls: string[] = [];
	const sessions: CompactingSessions = {
		revive: async (id) => { calls.push(`revive ${id}`); },
		configure: async ({ id }) => { calls.push(`compact ${id}`); },
	};
	return { calls, sessions };
};

test("a conversation under the policy's floor, or one whose size its program never reported, is left uncompacted", async () => {
	const { calls, sessions } = recorder();
	await compactIfWorthIt(sessions, "small", { alive: true, conversation: { contextPercent: 29 } }, FALLBACK);
	await compactIfWorthIt(sessions, "unmeasured", { alive: true, conversation: {} }, FALLBACK);
	await compactIfWorthIt(sessions, "not-a-conversation", { alive: true }, FALLBACK);
	await compactIfWorthIt(sessions, "unknown", undefined, FALLBACK);
	expect(calls).toEqual([]);
});

test("a conversation at the policy's floor or over is compacted; a resting one is revived first", async () => {
	const { calls, sessions } = recorder();
	await compactIfWorthIt(sessions, "awake", { alive: true, conversation: { contextPercent: 30 } }, FALLBACK);
	await compactIfWorthIt(sessions, "resting", { alive: false, conversation: { contextPercent: 64 } }, FALLBACK);
	expect(calls).toEqual(["compact awake", "revive resting", "compact resting"]);
});

test("with no fallback written there is no floor, and cold compaction is off", async () => {
	const { calls, sessions } = recorder();
	await compactIfWorthIt(sessions, "full", { alive: true, conversation: { contextPercent: 95 } }, null);
	expect(calls).toEqual([]);
});

test("a refusal the program still gives is the caller's to hear", async () => {
	const sessions: CompactingSessions = {
		revive: async () => {},
		configure: async () => { throw new Error("Nothing to compact (session too small)"); },
	};
	await expect(compactIfWorthIt(sessions, "pi", { alive: true, conversation: { contextPercent: 30 } }, FALLBACK)).rejects.toThrow("Nothing to compact");
});

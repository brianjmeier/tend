/**
 * Compacting a conversation nobody is at — a lane waking a worker whose
 * prompt cache went cold — only where compacting is worth it and the
 * program will do it.
 *
 * Each program sets its own floor, and says it differently: pi refuses
 * anything under about 20k tokens since its last compaction ("Nothing to
 * compact (session too small)", thrown); Claude Code refuses fewer than two
 * turns, silently; Codex and OpenCode have none and spend a model call on
 * any size. So Tend checks the conversation's own reading first, with the
 * one predicate every handoff uses (`isWorthCompacting` from tend) against
 * the one floor, the agent policy's `fallback.rules.compactFromPercent`
 * (`ctx.fallback`): an unknown size is left alone, and so is anything under
 * that floor. With no fallback written there is no floor, and cold
 * compaction is off.
 */

import { isWorthCompacting, type AgentFallback } from "tend";

/** A session as the station's props show it: whether its process is up, and the context-window share its program last reported. */
export type CompactionTarget = { alive: boolean; conversation?: { contextPercent?: number } }

export type CompactingSessions = {
	revive(id: string): Promise<unknown>;
	configure(input: { id: string; setting: "compact"; value: null }): Promise<void>;
};

/** A resting conversation has no process to compact in, so it is revived first. */
export const compactIfWorthIt = async (sessions: CompactingSessions, id: string, target: CompactionTarget | undefined, fallback: AgentFallback | null): Promise<void> => {
	if (target === undefined || fallback === null || !isWorthCompacting(target.conversation?.contextPercent, fallback.rules.compactFromPercent)) return;
	if (!target.alive) await sessions.revive(id);
	await sessions.configure({ id, setting: "compact", value: null });
};

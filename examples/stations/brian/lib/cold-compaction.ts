/**
 * Compacting a conversation nobody is at — a lane waking a worker whose
 * prompt cache went cold — only where compacting is worth it and the
 * program will do it.
 *
 * Each program sets its own floor, and says it differently: pi refuses
 * anything under about 20k tokens since its last compaction ("Nothing to
 * compact (session too small)", thrown); Claude Code refuses fewer than two
 * turns, silently; Codex and OpenCode have none and spend a model call on
 * any size. So Tend checks the conversation's own reading first: an unknown
 * size is left alone, and so is anything under COMPACTION_FLOOR_PERCENT of
 * its window — above pi's floor for any window of 100k tokens or more, and
 * cheap to re-read cold anyway.
 *
 * Integrate with tend#452 (agent policy): it makes the move of a
 * conversation to another program a user-configured HandoffStrategy, whose
 * default `compactOnTarget` compacts too and meets the same floors. When it
 * lands, this check belongs beside that strategy — one place that decides
 * whether a conversation compacts — rather than here.
 */

/** Below this share of its context window a conversation is not compacted. */
export const COMPACTION_FLOOR_PERCENT = 20

/** A session as the station's props show it: whether its process is up, and the context-window share its program last reported. */
export type CompactionTarget = { alive: boolean; conversation?: { contextPercent?: number } }

export type CompactingSessions = {
	revive(id: string): Promise<unknown>;
	configure(input: { id: string; setting: "compact"; value: null }): Promise<void>;
};

export const isWorthCompacting = (target: CompactionTarget | undefined): target is CompactionTarget => {
	const percent = target?.conversation?.contextPercent;
	return percent !== undefined && percent >= COMPACTION_FLOOR_PERCENT;
};

/** A resting conversation has no process to compact in, so it is revived first. */
export const compactIfWorthIt = async (sessions: CompactingSessions, id: string, target: CompactionTarget | undefined): Promise<void> => {
	if (!isWorthCompacting(target)) return;
	if (!target.alive) await sessions.revive(id);
	await sessions.configure({ id, setting: "compact", value: null });
};

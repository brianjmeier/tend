import type { DotState } from "tend/kit";

export type RowLife =
	"working" | "stopping" | "settled" | "queued" | "needs" | "returned" | "resting" | "gone" | "broken";

export const ROW_WORD: Readonly<Record<RowLife, string>> = {
	working: "working",
	stopping: "stopping",
	settled: "settled",
	queued: "queued",
	needs: "needs you",
	returned: "returned",
	resting: "resting",
	gone: "gone",
	broken: "failed",
};

export type LifeSession = {
	alive?: boolean;
	conversation?: { status?: string; pendingRequests?: number; asks: { waiting: number; open: number }; waitingForMemory?: { since: string; for?: string } };
};

/** A session whose program has ended: its terminal is gone or its conversation exited. */
export const isExited = (session: { alive: boolean; conversation?: { status?: string } }): boolean =>
	!session.alive || session.conversation?.status === "exited";

/** A conversation that really ended: its program exited or failed. A rest Tend parked between turns has not ended. */
export const hasStopped = (session: { conversation?: { status?: string; turnEnd?: { kind: string } } }): boolean =>
	session.conversation?.status === "failed" || session.conversation?.turnEnd?.kind === "exited";

/** How long a session may rest before what it holds is taken back: long enough to restart or revive it. */
export const EXITED_GRACE_MS = 30 * 60_000;

/** A worker whose program waits to start until its machine has the memory, or its CPU is no longer saturated. */
export const isWaitingForMemory = (session: LifeSession | undefined): boolean =>
	session?.alive !== false && session?.conversation?.waitingForMemory !== undefined;

/** What a waiting worker waits for, in words; a tend too old to say waits only for memory. */
export const machineWaitWord = (session: LifeSession | undefined): string =>
	session?.conversation?.waitingForMemory?.for === "cpu" ? "waiting for CPU" : "waiting for memory";

export const sessionLife = (session: LifeSession | undefined): RowLife => {
	if (session === undefined) return "working";
	if (session.alive === false) return "resting";
	const conversation = session.conversation;
	if (conversation === undefined) return "settled";
	if (conversation.waitingForMemory !== undefined) return "queued";
	if (conversation.status === "stopping") return "stopping";
	if ((conversation.pendingRequests ?? 0) > 0 || conversation.asks.waiting > 0 || conversation.status === "waiting") return "needs";
	if (conversation.status === "running" || conversation.status === "compacting") return "working";
	if (conversation.status === "exited") return "resting";
	if (conversation.status === "failed") return "broken";
	return "settled";
};

export type Standing = { readonly dot: DotState; readonly word: string };

/** A session's dot and word, read the same wherever a station shows it. */
export const sessionStanding = (session: LifeSession): Standing => {
	const life = sessionLife(session);
	return { dot: life, word: isWaitingForMemory(session) ? machineWaitWord(session) : ROW_WORD[life] };
};

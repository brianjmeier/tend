import { messageOf } from "./errors";
import type { WorkerTend } from "./worker-tend";

export type SessionAwait = NonNullable<WorkerTend["sessions"]["await"]>;

const answeredNow = async (sessionAwait: SessionAwait, id: string, until: "gone" | "running" | "resting"): Promise<boolean> => {
	try {
		return (await sessionAwait({ session: { id, until }, timeoutMs: 1 })).kind === "session";
	} catch {
		return false;
	}
};

export const answeredGone = (sessionAwait: SessionAwait, id: string): Promise<boolean> => answeredNow(sessionAwait, id, "gone");

export const answeredRunning = (sessionAwait: SessionAwait, id: string): Promise<boolean> => answeredNow(sessionAwait, id, "running");

export const answeredResting = (sessionAwait: SessionAwait, id: string): Promise<boolean> => answeredNow(sessionAwait, id, "resting");

export const runningOrUnread = async (sessionAwait: SessionAwait, id: string): Promise<boolean> => {
	try {
		return (await sessionAwait({ session: { id, until: "running" }, timeoutMs: 1 })).kind === "session";
	} catch {
		return true;
	}
};

export type CardDrawn = { kind: "drawn" } | { kind: "gone" } | { kind: "skipped" } | { kind: "refused"; words: string };

export const CARD_REFUSAL_PREFIX = "Could not draw the worker card of ";

const RETIRED_ACTIVATION = /was reloaded; this handle belongs to a retired activation/;

export const drawUnlessGone = async (sessionAwait: SessionAwait, id: string, draw: () => Promise<unknown>): Promise<CardDrawn> => {
	try {
		await draw();
		return { kind: "drawn" };
	} catch (error) {
		if (RETIRED_ACTIVATION.test(messageOf(error))) return { kind: "skipped" };
		if (await answeredGone(sessionAwait, id)) return { kind: "gone" };
		return { kind: "refused", words: `${CARD_REFUSAL_PREFIX}${id}: ${messageOf(error)}` };
	}
};

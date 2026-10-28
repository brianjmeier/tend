import { messageOf } from "./errors";
import type { WorkerTend } from "./worker-tend";

export type SessionAwait = NonNullable<WorkerTend["sessions"]["await"]>;

const answeredNow = async (sessionAwait: SessionAwait, id: string, until: "gone" | "running"): Promise<boolean> => {
	try {
		return (await sessionAwait({ session: { id, until }, timeoutMs: 1 })).kind === "session";
	} catch {
		return false;
	}
};

export const answeredGone = (sessionAwait: SessionAwait, id: string): Promise<boolean> => answeredNow(sessionAwait, id, "gone");

export const answeredRunning = (sessionAwait: SessionAwait, id: string): Promise<boolean> => answeredNow(sessionAwait, id, "running");

export type CardDrawn = { kind: "drawn" } | { kind: "gone" } | { kind: "refused"; words: string };

export const drawUnlessGone = async (sessionAwait: SessionAwait, id: string, draw: () => Promise<unknown>): Promise<CardDrawn> => {
	try {
		await draw();
		return { kind: "drawn" };
	} catch (error) {
		if (await answeredGone(sessionAwait, id)) return { kind: "gone" };
		return { kind: "refused", words: `Could not draw the worker card of ${id}: ${messageOf(error)}` };
	}
};

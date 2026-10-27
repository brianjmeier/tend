import { messageOf } from "./errors";
import type { WorkerTend } from "./worker-tend";

export type SessionAwait = NonNullable<WorkerTend["sessions"]["await"]>;

export const answeredGone = async (sessionAwait: SessionAwait, id: string): Promise<boolean> => {
	try {
		return (await sessionAwait({ session: { id, until: "gone" }, timeoutMs: 1 })).kind === "session";
	} catch {
		return false;
	}
};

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

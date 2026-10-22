import type { WorkerTend } from "./worker-tend";

export type SessionAwait = NonNullable<WorkerTend["sessions"]["await"]>;

export const answeredGone = async (sessionAwait: SessionAwait, id: string): Promise<boolean> => {
	try {
		return (await sessionAwait({ session: { id, until: "gone" }, timeoutMs: 1 })).kind === "session";
	} catch {
		return false;
	}
};

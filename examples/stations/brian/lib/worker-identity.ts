import { identityFromDisplayName } from "./display-name";

const WORKER_PREFIX = "worker:";

export const workerIdentity = (slot: string): string => `${WORKER_PREFIX}${slot}`;

export const slotFromDisplayName = (displayName: string): string | undefined => {
	const identity = identityFromDisplayName(displayName);
	return identity?.startsWith(WORKER_PREFIX) === true
		? identity.slice(WORKER_PREFIX.length)
		: undefined;
};

export const workerTitle = (
	worker: { readonly goal: string; readonly sessionId: string | null },
	sessions: ReadonlyMap<string, { readonly displayName: string }>,
): string => {
	const session = worker.sessionId === null ? undefined : sessions.get(worker.sessionId);
	if (session === undefined) return worker.goal;
	return slotFromDisplayName(session.displayName) === undefined ? session.displayName : worker.goal;
};

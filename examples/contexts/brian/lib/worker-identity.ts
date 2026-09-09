import { identityFromDisplayName } from "./display-name";

/* The crash-safe join key a lane is born with — pure string work, kept apart
   from the roster so the Workers view-model can read it (view bundles forbid
   `node:` imports, and the roster is a file). */
const WORKER_PREFIX = "worker:";

/** The join key: `worker:<slot>`. */
export const workerIdentity = (slot: string): string => `${WORKER_PREFIX}${slot}`;

/** The slot a session's display name carries, when it still wears the join
 *  key — the one place the `worker:` prefix is read. */
export const slotFromDisplayName = (displayName: string): string | undefined => {
	const identity = identityFromDisplayName(displayName);
	return identity?.startsWith(WORKER_PREFIX) === true
		? identity.slice(WORKER_PREFIX.length)
		: undefined;
};

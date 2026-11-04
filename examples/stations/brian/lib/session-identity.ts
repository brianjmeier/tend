import { renameFrom, RENAME_ATTEMPTS, type IdentityChange, type SessionIdentityAt, type SessionRename } from "tend";

export type Renaming = {
	identity(id: string): Promise<SessionIdentityAt>;
	rename(id: string, rename: SessionRename): Promise<unknown>;
};

export const renameSession = async (sessions: Renaming, id: string, change: IdentityChange): Promise<void> =>
	renameFrom((identity, expectedIdentityRevision) => sessions.rename(id, { ...identity, expectedIdentityRevision }), await sessions.identity(id), change, RENAME_ATTEMPTS);

export const renamedTo =
	(displayName: string): IdentityChange =>
	(identity) => ({ ...identity, displayName });

export const subtitled =
	(subtitle: string | null): IdentityChange =>
	(identity) => ({ ...identity, subtitle });

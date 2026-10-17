import { renameFrom, RENAME_ATTEMPTS, type IdentityChange, type SessionIdentityAt, type SessionRef, type SessionRename } from "tend";

import { isSameRef } from "./same-ref";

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

export const wearing =
	(ref: SessionRef): IdentityChange =>
	(identity) => (identity.refs.some((worn) => isSameRef(worn, ref)) ? identity : { ...identity, refs: [...identity.refs, ref] });

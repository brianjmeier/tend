import { renameFrom, RENAME_ATTEMPTS, type IdentityChange, type IdentityOf, type SessionIdentityAt, type SessionRef, type SessionRename } from "tend";

export { RENAME_ATTEMPTS, type IdentityChange };

/** A session's identity whole: a null subtitle and empty refs clear them. */
export type Identity = IdentityOf;

export type Renaming = {
	identity(id: string): Promise<SessionIdentityAt>;
	rename(id: string, rename: SessionRename): Promise<unknown>;
};

/** Reads the session's identity, renames it by `change`, and when another
 *  rename landed first applies `change` to the identity that stands and
 *  tries again, a bounded number of times. A change that changes nothing
 *  renames nothing. */
export const renameSession = async (sessions: Renaming, id: string, change: IdentityChange): Promise<void> =>
	renameFrom((identity, expectedIdentityRevision) => sessions.rename(id, { ...identity, expectedIdentityRevision }), await sessions.identity(id), change, RENAME_ATTEMPTS);

export const renamedTo =
	(displayName: string): IdentityChange =>
	(identity) => ({ ...identity, displayName });

export const subtitled =
	(subtitle: string | null): IdentityChange =>
	(identity) => ({ ...identity, subtitle });

const isWorn = (refs: readonly SessionRef[], ref: SessionRef): boolean => refs.some((worn) => worn.kind === ref.kind && worn.id === ref.id);

export const wearing =
	(ref: SessionRef): IdentityChange =>
	(identity) => (isWorn(identity.refs, ref) ? identity : { ...identity, refs: [...identity.refs, ref] });

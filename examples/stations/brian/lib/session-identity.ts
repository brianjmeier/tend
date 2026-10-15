import type { IdentityRevisionMoved, SessionIdentityAt, SessionRef, SessionRename } from "tend";

/** A session's identity whole: a null subtitle and empty refs clear them. */
export type Identity = Omit<SessionIdentityAt, "identityRevision">;

/** What a writer does to an identity, applied again to whatever stands
 *  whenever another rename lands first. */
export type IdentityChange = (identity: Identity) => Identity;

export type Renaming = {
	identity(id: string): Promise<SessionIdentityAt>;
	rename(id: string, rename: SessionRename): Promise<unknown>;
};

export const RENAME_ATTEMPTS = 4;

const MOVED: IdentityRevisionMoved["code"] = "identity-revision-moved";

const isIdentityRevisionMoved = (error: unknown): error is IdentityRevisionMoved => error instanceof Error && (error as { code?: unknown }).code === MOVED;

const isSameIdentity = (a: Identity, b: Identity): boolean =>
	a.displayName === b.displayName && a.subtitle === b.subtitle && JSON.stringify(a.refs) === JSON.stringify(b.refs);

const renameAt = async (sessions: Renaming, id: string, { identityRevision, ...identity }: SessionIdentityAt, change: IdentityChange, attemptsLeft: number): Promise<void> => {
	const next = change(identity);
	if (isSameIdentity(identity, next)) return;
	try {
		await sessions.rename(id, { ...next, expectedIdentityRevision: identityRevision });
	} catch (error) {
		if (!isIdentityRevisionMoved(error) || attemptsLeft === 1) throw error;
		await renameAt(sessions, id, error.current, change, attemptsLeft - 1);
	}
};

/** Reads the session's identity, renames it by `change`, and when another
 *  rename landed first applies `change` to the identity that stands and
 *  tries again, a bounded number of times. A change that changes nothing
 *  renames nothing. */
export const renameSession = async (sessions: Renaming, id: string, change: IdentityChange): Promise<void> =>
	renameAt(sessions, id, await sessions.identity(id), change, RENAME_ATTEMPTS);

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

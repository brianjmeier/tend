import type { IdentityChange, SessionRef } from "tend";

import { wearing } from "./same-ref";

export const COMMITS_ONLY_REF = "commits-only";

export const COMMITS_ONLY_REFUSAL = "The station pushes this after a second pass: commit, and file your report.";

export const commitsOnlyRefOf = (pr: number): SessionRef => ({ kind: COMMITS_ONLY_REF, id: String(pr) });

export const isCommitsOnly = (refs: readonly SessionRef[] | undefined): boolean => (refs ?? []).some((ref) => ref.kind === COMMITS_ONLY_REF);

export const wearsCommitsOnly = (sessions: readonly { readonly id: string; readonly refs?: readonly SessionRef[] }[], sessionId: string): boolean =>
	isCommitsOnly(sessions.find((session) => session.id === sessionId)?.refs);

/** Whether any session that delegated this one, however far up, wears commits-only, read from the sessions as they stand. */
export const isDelegatedByCommitsOnly = (sessions: readonly { readonly id: string; readonly refs?: readonly SessionRef[]; readonly parentId?: string }[], sessionId: string): boolean => {
	const parentOf = (id: string) => sessions.find((session) => session.id === id)?.parentId;
	const seen = new Set([sessionId]);
	for (let id = parentOf(sessionId); id !== undefined && !seen.has(id); id = parentOf(id)) {
		if (wearsCommitsOnly(sessions, id)) return true;
		seen.add(id);
	}
	return false;
};

export const wearingCommitsOnly = (pr: number): IdentityChange => wearing(commitsOnlyRefOf(pr));

export const shedCommitsOnly: IdentityChange = (identity) => ({ ...identity, refs: identity.refs.filter((ref) => ref.kind !== COMMITS_ONLY_REF) });

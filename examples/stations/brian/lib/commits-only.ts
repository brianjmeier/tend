import type { IdentityChange, SessionRef } from "tend";

import { wearing } from "./session-identity";

export const COMMITS_ONLY_REF = "commits-only";

export const COMMITS_ONLY_REFUSAL = "The station pushes this after a second pass: commit, and file your report.";

export const commitsOnlyRefOf = (pr: number): SessionRef => ({ kind: COMMITS_ONLY_REF, id: String(pr) });

export const isCommitsOnly = (refs: readonly SessionRef[] | undefined): boolean => (refs ?? []).some((ref) => ref.kind === COMMITS_ONLY_REF);

export const wearsCommitsOnly = (sessions: readonly { readonly id: string; readonly refs?: readonly SessionRef[] }[], sessionId: string): boolean =>
	isCommitsOnly(sessions.find((session) => session.id === sessionId)?.refs);

export const wearingCommitsOnly = (pr: number): IdentityChange => wearing(commitsOnlyRefOf(pr));

export const shedCommitsOnly: IdentityChange = (identity) => ({ ...identity, refs: identity.refs.filter((ref) => ref.kind !== COMMITS_ONLY_REF) });

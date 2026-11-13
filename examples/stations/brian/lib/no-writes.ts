import type { IdentityChange, SessionRef } from "tend";

import { wearing } from "./same-ref";

export const NO_WRITES_REF = "no-writes";

export const noWritesRefOf = (pr: number): SessionRef => ({ kind: NO_WRITES_REF, id: String(pr) });

export const wearingNoWrites = (pr: number): IdentityChange => wearing(noWritesRefOf(pr));

export const shedNoWrites: IdentityChange = (identity) => ({ ...identity, refs: identity.refs.filter((ref) => ref.kind !== NO_WRITES_REF) });

export const noWritesRefusal = (pr: string): string =>
	`#${pr}'s review round makes no commits, no pushes and no GitHub writes: it was pressed with writes: false. Put the change in your report instead.`;

type Worn = { readonly id: string; readonly refs?: readonly SessionRef[]; readonly parentId?: string };
const roundIn = (refs: readonly SessionRef[] | undefined): string | null => (refs ?? []).find((ref) => ref.kind === NO_WRITES_REF)?.id ?? null;

/** The PR whose no-writes round this session, or any session that delegated it however far up, is in. */
export const noWritesRoundOf = (sessions: readonly Worn[], sessionId: string, refs?: readonly SessionRef[]): string | null => {
	const byId = new Map(sessions.map((session) => [session.id, session]));
	const own = roundIn(refs ?? byId.get(sessionId)?.refs);
	if (own !== null) return own;
	const seen = new Set([sessionId]);
	for (let id = byId.get(sessionId)?.parentId; id !== undefined && !seen.has(id); id = byId.get(id)?.parentId) {
		const round = roundIn(byId.get(id)?.refs);
		if (round !== null) return round;
		seen.add(id);
	}
	return null;
};

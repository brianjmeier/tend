import { identityFromDisplayName } from "./display-name";
import { UUID_SLOT } from "./slot";

/**
 * What a reactive specialist session's name says about it.
 *
 * A session started from an object wears `subject · title`: the subject is the
 * external object it belongs to (`TEN-16`, `#42`), and nothing else rides the
 * name — a person reads it on the stage exactly as written. The Tend-managed
 * clone the session runs in is recovered by recomputation instead: every
 * specialist context now keys its clones deterministically by subject, so the
 * context that knows its own naming answers `slotFor(subject)` and no clone
 * fact needs to be worn.
 *
 * Sessions from before this scheme wear `subject:slot · title` with the slot
 * spelled out; the parser still reads them, and a parsed slot outranks a
 * recomputed one, so standing sessions keep reclaiming the exact clone they
 * were given.
 *
 * This module is deliberately pure: the region's React imports it too, so it
 * may never reach for the filesystem.
 */

export type SpecialistIdentity = {
	subject: string;
	/** Only a legacy name carries this; absent means "ask the context". */
	slot?: string;
};

export const specialistIdentityFrom = (
	displayName: string,
): SpecialistIdentity | undefined => {
	const identity = identityFromDisplayName(displayName);
	if (identity === undefined) return undefined;
	const separator = identity.lastIndexOf(":");
	if (separator >= 1 && UUID_SLOT.test(identity.slice(separator + 1))) {
		return { subject: identity.slice(0, separator), slot: identity.slice(separator + 1) };
	}
	return { subject: identity };
};

/** The clone a session owns: a legacy name spells its slot out; a current
 *  name carries only the subject, and the owning context answers for it. */
export const specialistSlotOf = (
	session: { displayName: string },
	slotFor?: (subject: string) => string | undefined,
): string | undefined => {
	const identity = specialistIdentityFrom(session.displayName);
	if (identity === undefined) return undefined;
	return identity.slot ?? slotFor?.(identity.subject);
};

/** The session an object already has, if it has one. */
export const sessionForSubject = <
	Session extends { displayName: string },
>(
	sessions: readonly Session[],
	subject: string,
): Session | undefined =>
	sessions.find(
		(session) => specialistIdentityFrom(session.displayName)?.subject === subject,
	);

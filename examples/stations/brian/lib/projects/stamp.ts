import type { IdentityChange, SessionRef } from "tend";

import { messageOf, quietly } from "../errors";
import { isLeadRef } from "../lead-ref";
import { renameSession, type Renaming } from "../session-identity";
import { ticketOfRefs, wornOnTicket, type ProjectIndex, type TicketKey } from "./index";

type Worn = { readonly id: string; readonly refs?: readonly SessionRef[] };

export type StampFailure = { readonly session: string; readonly why: string };

const isSameRefs = (a: readonly SessionRef[], b: readonly SessionRef[]): boolean => JSON.stringify(a) === JSON.stringify(b);

const ticketsToWear = <S extends Worn>(sessions: readonly S[], index: ProjectIndex, backlog: string, otherTicketOf: (session: S) => TicketKey | null): { session: S; ticket: TicketKey }[] =>
	sessions.flatMap((session) => {
		const worn = session.refs ?? [];
		const ticket = worn.some(isLeadRef) ? null : ticketOfRefs(worn) ?? otherTicketOf(session);
		return ticket === null || isSameRefs(worn, wornOnTicket(worn, ticket, index, backlog)) ? [] : [{ session, ticket }];
	});

const wearingWork =
	(ticket: TicketKey, index: ProjectIndex, backlog: string): IdentityChange =>
	(identity) => ({ ...identity, refs: wornOnTicket(identity.refs, ticketOfRefs(identity.refs) ?? ticket, index, backlog) });

const stampOne = (sessions: Renaming, session: string, change: IdentityChange): Promise<StampFailure[]> =>
	renameSession(sessions, session, change).then(
		() => [],
		(error: unknown) => [{ session, why: messageOf(error) }],
	);

/** Each session on a ticket — its ticket ref's, else `otherTicketOf`'s —
 *  is renamed to wear the ticket's ref pointing at Backlog and the project
 *  the ticket belongs to now, in place of one it left, every other ref
 *  kept, over whatever another rename landed meanwhile. A lead is never
 *  stamped; a refused rename is answered and waits for the next pass. */
export const stampTickets = async <S extends Worn>(sessions: Renaming, onBoard: readonly S[], index: ProjectIndex, backlog: string, otherTicketOf: (session: S) => TicketKey | null): Promise<StampFailure[]> => {
	const failures: StampFailure[] = [];
	for (const { session, ticket } of ticketsToWear(onBoard, index, backlog, otherTicketOf)) failures.push(...(await stampOne(sessions, session.id, wearingWork(ticket, index, backlog))));
	return failures;
};

/** Writes a pass's stamp failures to `log`: a session's once while it fails
 *  the same way, again when its reason changes or it fails anew. */
export const stampFailuresTraced = (log: (line: string) => void): ((failures: readonly StampFailure[]) => void) => {
	let traced = new Map<string, string>();
	return (failures) => {
		const failing = new Map(failures.map(({ session, why }) => [session, why]));
		for (const [session, why] of failing) if (traced.get(session) !== why) log(`${session} could not wear its ticket's project, and is tried again each pass: ${why}`);
		traced = failing;
	};
};

export const NO_OTHER_TICKET = (): null => null;

/** Stamps a session as it arrives: by its ticket ref alone. */
export const stampArrival = (sessions: Renaming, session: Worn, indexOf: () => Promise<ProjectIndex>, backlog: string): Promise<unknown> =>
	quietly(indexOf().then((index) => stampTickets(sessions, [session], index, backlog, NO_OTHER_TICKET)));

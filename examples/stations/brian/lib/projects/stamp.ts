import type { SessionRef } from "tend";

import { quietly } from "../errors";
import { isLeadRef } from "../lead-ref";
import { renameSession, type IdentityChange, type Renaming } from "../session-identity";
import { ticketOfRefs, wornOnTicket, type ProjectIndex, type TicketKey } from "./index";

type Worn = { readonly id: string; readonly refs?: readonly SessionRef[] };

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

/** Each session on a ticket — its ticket ref's, else `otherTicketOf`'s —
 *  is renamed to wear the ticket's ref pointing at Backlog and, when it
 *  wears no project yet, the project the ticket belongs to, every ref kept,
 *  over whatever another rename landed meanwhile. A lead is never stamped;
 *  a refused rename waits for the next pass. */
export const stampTickets = async <S extends Worn>(sessions: Renaming, onBoard: readonly S[], index: ProjectIndex, backlog: string, otherTicketOf: (session: S) => TicketKey | null): Promise<void> => {
	for (const { session, ticket } of ticketsToWear(onBoard, index, backlog, otherTicketOf)) await quietly(renameSession(sessions, session.id, wearingWork(ticket, index, backlog)));
};

export const NO_OTHER_TICKET = (): null => null;

/** Stamps a session as it arrives: by its ticket ref alone. */
export const stampArrival = (sessions: Renaming, session: Worn, indexOf: () => Promise<ProjectIndex>, backlog: string): Promise<unknown> =>
	quietly(indexOf().then((index) => stampTickets(sessions, [session], index, backlog, NO_OTHER_TICKET)));


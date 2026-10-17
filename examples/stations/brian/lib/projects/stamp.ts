import { canonicalJson, type IdentityChange, type SessionRef } from "tend";

import { messageOf, quietly } from "../errors";
import { isLeadRef } from "../lead-ref";
import { renameSession, type Renaming } from "../session-identity";
import { projectOfSession, ticketOfRefs, wornOnTicket, wornUnderParent, type ProjectIndex, type TicketKey } from "./index";

type OnBoard = { readonly id: string; readonly refs?: readonly SessionRef[] };

/** What a station knows of a session besides its refs: the ticket it works
 *  (its branch, its launch), and the session it is a sub-Worker of. */
export type Worn<S> = { readonly ticketOf: (session: S) => TicketKey | null; readonly parentOf: (session: S) => string | null };

export const BY_TICKET_REF: Worn<unknown> = { ticketOf: () => null, parentOf: () => null };

export type StampFailure = { readonly session: string; readonly why: string };

type RefsChange = (refs: readonly SessionRef[]) => SessionRef[];

const isSameRefs = (a: readonly SessionRef[], b: readonly SessionRef[]): boolean => canonicalJson(a) === canonicalJson(b);

const refsOf = (session: OnBoard): readonly SessionRef[] => session.refs ?? [];

/** Each session's refs follow its work: on a ticket it wears the ticket's
 *  project, a sub-Worker on none wears its parent's as the parent will wear
 *  it, and a session with neither is left be. `stamped` holds no lead. */
const changesOf = <S extends OnBoard>(stamped: readonly S[], index: ProjectIndex, backlog: string, worn: Worn<S>): ((session: S) => RefsChange | null) => {
	const byId = new Map(stamped.map((session) => [session.id, session]));
	const changeOf = (session: S, seen: ReadonlySet<string>): RefsChange | null => {
		const refs = refsOf(session);
		const ticket = ticketOfRefs(refs) ?? worn.ticketOf(session);
		if (ticket !== null) return (landed) => wornOnTicket(landed, ticketOfRefs(landed) ?? ticket, index, backlog);
		const parent = byId.get(worn.parentOf(session) ?? "");
		if (parent === undefined || seen.has(parent.id)) return null;
		const parentChange = changeOf(parent, new Set([...seen, session.id]));
		const project = projectOfSession(parentChange === null ? refsOf(parent) : parentChange(refsOf(parent)));
		return (landed) => wornUnderParent(landed, project);
	};
	return (session) => changeOf(session, new Set([session.id]));
};

const refsToChange = <S extends OnBoard>(onBoard: readonly S[], index: ProjectIndex, backlog: string, worn: Worn<S>): { session: S; change: RefsChange }[] => {
	const stamped = onBoard.filter((session) => !refsOf(session).some(isLeadRef));
	const changeOf = changesOf(stamped, index, backlog, worn);
	return stamped.flatMap((session) => {
		const change = changeOf(session);
		return change === null || isSameRefs(refsOf(session), change(refsOf(session))) ? [] : [{ session, change }];
	});
};

const wearingWork =
	(change: RefsChange): IdentityChange =>
	(identity) => ({ ...identity, refs: change(identity.refs) });

const stampOne = (sessions: Renaming, session: string, change: IdentityChange): Promise<StampFailure[]> =>
	renameSession(sessions, session, change).then(
		() => [],
		(error: unknown) => [{ session, why: messageOf(error) }],
	);

/** Renames land over whatever another rename landed meanwhile; a lead is
 *  never stamped; a refused rename is answered and waits for the next pass. */
export const stampTickets = async <S extends OnBoard>(sessions: Renaming, onBoard: readonly S[], index: ProjectIndex, backlog: string, worn: Worn<S>): Promise<StampFailure[]> => {
	const failures: StampFailure[] = [];
	for (const { session, change } of refsToChange(onBoard, index, backlog, worn)) failures.push(...(await stampOne(sessions, session.id, wearingWork(change))));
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

export const stampArrival = (sessions: Renaming, session: OnBoard, indexOf: () => Promise<ProjectIndex>, backlog: string): Promise<unknown> =>
	quietly(indexOf().then((index) => stampTickets(sessions, [session], index, backlog, BY_TICKET_REF)));

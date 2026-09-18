// worker-messaging.ts — who a Worker may address with Workers' `message`
// verb, read off the two records that know its relations: the roster (its
// direct sub-Workers and its supervisor) and its workflow record (whoever
// stands in its nodes). The person addresses any session on the board.
import type { Caller } from "./caller";
import { deliveryInput } from "./message-delivery";
import type { RosterEntry } from "./worker-roster";

export type Addressee = {
	readonly sessionId: string;
	readonly relation: "your sub-Worker" | "your supervisor" | "standing in your workflow";
};

export type BoardSession = { readonly id: string; readonly alive: boolean };

export type Recipient = { readonly sessionId: string; readonly isAlive: boolean };

export const messageInput = {
	to: { type: "string", description: "The recipient: a session id, or a Worker's roster slot as delegate and inspect answer it." },
	body: { type: "string", description: "What you say, in your own words." },
	delivery: deliveryInput,
} as const;

export type MessageInput = { readonly to: string; readonly body: string; readonly delivery: string };

type Standing = RosterEntry & { sessionId: string };

const isStanding = (entry: RosterEntry): entry is Standing =>
	entry.sessionId !== undefined && entry.archived !== true && entry.departed !== true;

const isSubWorkerOf = (entry: RosterEntry, caller: string): boolean => entry.role === "background" && entry.supervisor === caller;

const supervisorOf = (caller: string, entries: readonly Standing[]): Addressee[] => {
	const own = entries.find((entry) => entry.sessionId === caller);
	if (own === undefined || own.supervisor === null) return [];
	return [{ sessionId: own.supervisor, relation: "your supervisor" }];
};

const isFirstOfItsSession = (addressee: Addressee, index: number, all: readonly Addressee[]): boolean =>
	all.findIndex((candidate) => candidate.sessionId === addressee.sessionId) === index;

/** Every session a Worker may address, each with the relation that admits it. */
export const addressableOf = (caller: string, entries: readonly RosterEntry[], standing: readonly string[]): Addressee[] => {
	const rostered = entries.filter(isStanding);
	const subWorkers: Addressee[] = rostered.filter((entry) => isSubWorkerOf(entry, caller)).map((entry) => ({ sessionId: entry.sessionId, relation: "your sub-Worker" }));
	const siblings: Addressee[] = standing.filter((session) => session !== caller).map((session) => ({ sessionId: session, relation: "standing in your workflow" }));
	return [...supervisorOf(caller, rostered), ...subWorkers, ...siblings].filter(isFirstOfItsSession);
};

/** The session `to` names: a roster slot's session, else the id itself. */
const sessionNamed = (to: string, entries: readonly RosterEntry[]): string => {
	const rostered = entries.filter(isStanding).find((entry) => entry.slot === to || entry.sessionId === to);
	return rostered === undefined ? to : rostered.sessionId;
};

/** A session the board does not show — one standing in a node — is taken as
 *  live: mail wakes it on its own, and a steer it cannot take is the daemon's
 *  refusal. */
const isAliveOn = (sessions: readonly BoardSession[], sessionId: string): boolean => {
	const onBoard = sessions.find((session) => session.id === sessionId);
	return onBoard === undefined ? true : onBoard.alive;
};

/**
 * The recipient a message reaches, or the refusal that says who may be
 * addressed. A Worker reaches its direct sub-Workers, its supervisor and
 * the sessions standing in its workflow — never itself, never a stranger.
 * The person reaches any session on the board.
 */
export const recipientOf = (input: {
	readonly to: string;
	readonly caller: Caller;
	readonly entries: readonly RosterEntry[];
	readonly standing: readonly string[];
	readonly sessions: readonly BoardSession[];
}): Recipient => {
	const sessionId = sessionNamed(input.to, input.entries);
	if (input.caller.kind === "user") {
		if (!input.sessions.some((session) => session.id === sessionId)) throw new Error(`No session "${input.to}" is on this board.`);
		return { sessionId, isAlive: isAliveOn(input.sessions, sessionId) };
	}
	if (sessionId === input.caller.sessionId) throw new Error("A message is for another session; you are its sender.");
	const addressable = addressableOf(input.caller.sessionId, input.entries, input.standing);
	if (!addressable.some((addressee) => addressee.sessionId === sessionId)) {
		const named = addressable.map((addressee) => `${addressee.sessionId} (${addressee.relation})`).join(", ");
		const standing = named === "" ? "; none stand right now" : `: ${named}`;
		throw new Error(`"${input.to}" is not one of the sessions you may address — your sub-Workers, your supervisor and the sessions standing in your workflow${standing}.`);
	}
	return { sessionId, isAlive: isAliveOn(input.sessions, sessionId) };
};

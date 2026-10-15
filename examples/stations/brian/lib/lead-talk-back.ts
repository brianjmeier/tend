import { omit } from "./decode";
import { titleFromDisplayName } from "./display-name";
import { messageOf } from "./errors";
import { goalTitle } from "./text";
import { finalMessageOf } from "./worker-diagnostics";
import { laneAtRest, reconciledEntries } from "./worker-projection";
import type { RosterEntry, WorkerRoster } from "./worker-roster";
import type { Seen, WorkerStation, WorkerTend } from "./worker-tend";

export type TalkBackFailure = { slot: string; message: string };

type Carry = {
	slot: string;
	ended: "rested" | "was archived";
	sessionId: string;
	title: string;
	lead: string;
	relayAt: string;
	finalMessage: string | null;
};

type Claimed = Carry & { carriedAt: string };

type Relayed = RosterEntry & { sessionId: string; leadRelayAt: string };

/** Which session is the standing lead among these, by the ref it wears. */
export const standingLead = (ref: string, sessions: Iterable<{ id: string; refs?: readonly { kind: string }[] }>): string | null =>
	[...sessions].find((session) => session.refs?.some((worn) => worn.kind === ref) ?? false)?.id ?? null;

const isOwed = (entry: RosterEntry, sessions: Seen): entry is Relayed =>
	entry.sessionId !== undefined &&
	entry.leadRelayAt !== undefined &&
	entry.leadCarriedAt === undefined &&
	(entry.archived === true || laneAtRest(sessions.get(entry.sessionId)));

const titleOf = (entry: Relayed, sessions: Seen): string => {
	const session = sessions.get(entry.sessionId);
	return session === undefined ? entry.named?.title ?? goalTitle(entry.goal) : titleFromDisplayName(session.displayName);
};

const bodyOf = (carry: Carry): string => {
	const lane = `Worker lane "${carry.title}" (${carry.slot}; session ${carry.sessionId})`;
	if (carry.finalMessage === null) return `${lane} ${carry.ended} after your relay, with no last message to read. Relay claim ${carry.relayAt}.`;
	return `${lane} ${carry.ended} after your relay. Its last message:\n\n${carry.finalMessage}\n\nRelay claim ${carry.relayAt}.`;
};

/** A lead's talk-back: the roster records each Worker a lead spoke to, and
 *  when that Worker rests its last message goes back to the standing lead,
 *  once per relay. The record is durable, so a restart between the relay and
 *  the rest still carries it. */
export const createLeadTalkBack = ({ roster, now, leadRef }: { roster: WorkerRoster; now: () => string; leadRef: string | null }) => {
	const lastMessageOf = async (tend: WorkerTend, sessionId: string): Promise<string | null> => {
		try {
			return finalMessageOf(await tend.sessions.transcript({ id: sessionId }));
		} catch {
			return null;
		}
	};

	const scan = async (tend: WorkerTend, sessions: Seen, entries: readonly RosterEntry[]): Promise<Carry[]> => {
		const lead = leadRef === null ? null : standingLead(leadRef, sessions.values());
		if (lead === null) return [];
		const carries: Carry[] = [];
		for (const entry of entries.filter((candidate) => isOwed(candidate, sessions))) {
			carries.push({ slot: entry.slot, ended: entry.archived === true ? "was archived" : "rested", sessionId: entry.sessionId, title: titleOf(entry, sessions), lead, relayAt: entry.leadRelayAt, finalMessage: await lastMessageOf(tend, entry.sessionId) });
		}
		return carries;
	};

	const claim = (ctx: WorkerStation, sessions: Seen, carries: readonly Carry[]): Promise<Claimed[]> => {
		const bySlot = new Map(carries.map((carry) => [carry.slot, carry]));
		return roster.mutate((current) => {
			const claimed: Claimed[] = [];
			const entries = reconciledEntries(current, ctx.sessions).map((entry): RosterEntry => {
				const carry = bySlot.get(entry.slot);
				if (carry === undefined || !isOwed(entry, sessions) || entry.leadRelayAt !== carry.relayAt) return entry;
				const carriedAt = now();
				claimed.push({ ...carry, carriedAt });
				return { ...entry, leadCarriedAt: carriedAt };
			});
			return { entries, result: claimed };
		});
	};

	const rolledBack = async (carry: Claimed, message: string): Promise<string> => {
		try {
			await roster.patch(carry.slot, (entry) => (entry.leadCarriedAt === carry.carriedAt ? omit(entry, "leadCarriedAt") : entry));
			return message;
		} catch (rollbackError) {
			return `${message}; claim rollback failed: ${messageOf(rollbackError)}`;
		}
	};

	const mailOne = async (tend: WorkerTend, carry: Claimed): Promise<TalkBackFailure | null> => {
		try {
			await tend.sessions.send({ id: carry.lead, body: bodyOf(carry), delivery: "queue", tags: ["lead-carry"] });
			return null;
		} catch (error) {
			return { slot: carry.slot, message: await rolledBack(carry, messageOf(error)) };
		}
	};

	return {
		/** Records that the lead spoke to this Worker, by slot or session id. */
		note: (workerId: string): Promise<void> =>
			roster.mutate((current) => {
				const relayed = current.find((entry) => entry.slot === workerId || entry.sessionId === workerId);
				const entries = current.map((entry) => (entry === relayed ? { ...omit(entry, "leadCarriedAt"), leadRelayAt: now() } : entry));
				return { entries, result: undefined };
			}),
		/** One rest pass: every relayed Worker now at rest mails the lead. */
		pass: async (tend: WorkerTend, ctx: WorkerStation, sessions: Seen, entries: readonly RosterEntry[]): Promise<TalkBackFailure[]> => {
			const claimed = await claim(ctx, sessions, await scan(tend, sessions, entries));
			const failures: TalkBackFailure[] = [];
			for (const carry of claimed) {
				const failure = await mailOne(tend, carry);
				if (failure !== null) failures.push(failure);
			}
			return failures;
		},
	};
};

export type LeadTalkBack = ReturnType<typeof createLeadTalkBack>;

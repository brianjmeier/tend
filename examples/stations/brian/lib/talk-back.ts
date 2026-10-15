import { MAIL_DELIVERY_HEADER } from "tend";

import { omit } from "./decode";
import { titleFromDisplayName } from "./display-name";
import { messageOf } from "./errors";
import { goalTitle } from "./text";
import { finalMessageOf, itemOf, textOf, type WorkerTranscript } from "./worker-diagnostics";
import { mailboxAfter } from "./worker-mailbox";
import { laneAtRest } from "./worker-projection";
import type { RosterEntry, WorkerRoster } from "./worker-roster";
import type { Seen, WorkerTend } from "./worker-tend";

export type TalkBackFailure = { slot: string; message: string };

type Relay = NonNullable<RosterEntry["relay"]>;

type Relayed = RosterEntry & { sessionId: string; relay: Relay };

type Heard = { slot: string; heard: NonNullable<RosterEntry["heard"]>; relay: Relay | null };

type Carry = { slot: string; relay: Relay; sessionId: string; title: string; ended: "rested" | "was archived"; reply: string | null };

export const TALK_BACK_TAG = "talk-back";

const isOnBoard = (entry: RosterEntry, sessions: Seen): entry is RosterEntry & { sessionId: string } =>
	entry.sessionId !== undefined && entry.archived !== true && entry.departed !== true && sessions.has(entry.sessionId);

type Mail = Awaited<ReturnType<typeof mailboxAfter>>["messages"][number];
type AgentMail = Mail & { from: { kind: "agent"; sessionId: string } };

/** The sessions a Worker answers through the supervision protocol instead:
 *  itself, its supervisor, and the background Workers it delegated. */
const kinOf = (entry: RosterEntry, entries: readonly RosterEntry[]): Set<string | null | undefined> =>
	new Set([entry.sessionId, entry.supervisor, ...entries.filter((candidate) => candidate.supervisor === entry.sessionId).map((child) => child.sessionId)]);

/** Mail that asks for a reply: from an agent on this station's board, not
 *  from the Worker's kin, and never a talk-back reply itself. */
const asksAReply = (kin: Set<string | null | undefined>, sessions: Seen) => (message: Mail): message is AgentMail =>
	message.from.kind === "agent" &&
	sessions.has(message.from.sessionId) &&
	!kin.has(message.from.sessionId) &&
	!(message.meta?.tags ?? []).includes(TALK_BACK_TAG);

const heardOf = (entry: RosterEntry): NonNullable<RosterEntry["heard"]> => entry.heard ?? { input: 0, mail: 0 };

/** A Worker on the board whose input moved since talk-back last read it: mail
 *  admitted to it advances its input revision. */
const hasNewInput = (entry: RosterEntry, sessions: Seen): entry is RosterEntry & { sessionId: string } =>
	isOnBoard(entry, sessions) && (sessions.get(entry.sessionId)?.inputRevision ?? 0) > heardOf(entry).input;

const isOwed = (entry: RosterEntry, sessions: Seen): entry is Relayed =>
	entry.sessionId !== undefined &&
	entry.relay !== undefined &&
	entry.departed !== true &&
	(entry.archived === true || laneAtRest(sessions.get(entry.sessionId)));

const titleOf = (entry: Relayed, sessions: Seen): string => {
	const session = sessions.get(entry.sessionId);
	return session === undefined ? entry.named?.title ?? goalTitle(entry.goal) : titleFromDisplayName(session.displayName);
};

/** Whether the transcript holds the turn that handed the agent's mail to the
 *  program: a delivery turn whose header names that message. */
const isDelivered = (items: readonly unknown[], mail: number): boolean =>
	items.some((row) => {
		const item = itemOf(row);
		const text = textOf(item.parts);
		return item.role === "user" && text.startsWith(MAIL_DELIVERY_HEADER) &&
			text.split("\n").some((line) => line.startsWith("from session ") && line.endsWith(` · message ${mail}`));
	});

/** The Worker's own reply to the mail: its last message, and only one written
 *  after the mail reached it — found by the delivery turn, or, when that turn
 *  is beyond the transcript page, by a later conversation revision. */
const replyOf = (relay: Relay, snapshot: WorkerTranscript): string | null => {
	const reply = finalMessageOf(snapshot);
	if (isDelivered(snapshot.items, relay.mail)) return reply;
	return snapshot.revision !== undefined && snapshot.revision > relay.revision ? reply : null;
};

const bodyOf = (carry: Carry): string => {
	const lane = `Worker "${carry.title}" (${carry.slot}; session ${carry.sessionId})`;
	if (carry.reply === null) return `${lane} ${carry.ended} after your message ${carry.relay.mail}, with no reply to read.`;
	return `${lane} ${carry.ended} after your message ${carry.relay.mail}. Its last message:\n\n${carry.reply}`;
};

/** Talk-back: a Worker an agent mailed answers that agent when it rests, or
 *  once it is archived. Only an agent's mail asks for it — not the person's,
 *  not a station's — and the reply goes as the station's own mail, so a reply
 *  never asks for a reply and two agents cannot loop. The Worker's supervisor
 *  hears its rest through the completion notice instead. The relay is on the
 *  roster, so a restart between the mail and the rest still carries it. */
export const createTalkBack = ({ roster, now }: { roster: WorkerRoster; now: () => string }) => {
	const hear = async (tend: WorkerTend, sessions: Seen, entries: readonly RosterEntry[]): Promise<Heard[]> => {
		const heard: Heard[] = [];
		for (const entry of entries.filter((candidate) => hasNewInput(candidate, sessions))) {
			const session = sessions.get(entry.sessionId);
			const mailbox = await mailboxAfter(tend, entry.sessionId, heardOf(entry).mail);
			const asked = [...mailbox.messages].reverse().find(asksAReply(kinOf(entry, entries), sessions));
			const relay = asked === undefined ? null : { from: asked.from.sessionId, mail: asked.revision, revision: session?.conversation?.revision ?? 0, at: now() };
			heard.push({ slot: entry.slot, heard: { input: session?.inputRevision ?? 0, mail: mailbox.revision }, relay });
		}
		return heard;
	};

	const isSenderGone = (entry: RosterEntry, sessions: Seen): boolean =>
		entry.relay !== undefined && !sessions.has(entry.relay.from);

	const record = (heard: readonly Heard[], sessions: Seen): Promise<void> => {
		const bySlot = new Map(heard.map((each) => [each.slot, each]));
		return roster.mutate((current) => ({
			entries: current.map((entry) => {
				const kept = isSenderGone(entry, sessions) ? omit(entry, "relay") : entry;
				const each = bySlot.get(entry.slot);
				if (each === undefined) return kept;
				return each.relay === null ? { ...kept, heard: each.heard } : { ...kept, heard: each.heard, relay: each.relay };
			}),
			result: undefined,
		}));
	};

	const readOf = async (tend: WorkerTend, sessionId: string): Promise<WorkerTranscript | null> => {
		try {
			return await tend.sessions.transcript({ id: sessionId });
		} catch {
			return null;
		}
	};

	const carriesOf = async (tend: WorkerTend, sessions: Seen): Promise<Carry[]> => {
		const carries: Carry[] = [];
		for (const entry of (await roster.entries()).filter((candidate) => isOwed(candidate, sessions))) {
			const snapshot = await readOf(tend, entry.sessionId);
			const reply = snapshot === null ? null : replyOf(entry.relay, snapshot);
			const isArchived = entry.archived === true;
			if (isArchived || reply !== null) carries.push({ slot: entry.slot, relay: entry.relay, sessionId: entry.sessionId, title: titleOf(entry, sessions), ended: isArchived ? "was archived" : "rested", reply });
		}
		return carries;
	};

	const isTheRelay = (entry: RosterEntry, relay: Relay): boolean =>
		entry.relay !== undefined && entry.relay.from === relay.from && entry.relay.mail === relay.mail;

	const claim = (carries: readonly Carry[]): Promise<Carry[]> => {
		const bySlot = new Map(carries.map((carry) => [carry.slot, carry]));
		return roster.mutate((current) => {
			const claimed: Carry[] = [];
			const entries = current.map((entry) => {
				const carry = bySlot.get(entry.slot);
				if (carry === undefined || !isTheRelay(entry, carry.relay)) return entry;
				claimed.push(carry);
				return omit(entry, "relay");
			});
			return { entries, result: claimed };
		});
	};

	const rolledBack = async (carry: Carry, message: string): Promise<string> => {
		try {
			await roster.patch(carry.slot, (entry) => (entry.relay === undefined ? { ...entry, relay: carry.relay } : entry));
			return message;
		} catch (rollbackError) {
			return `${message}; claim rollback failed: ${messageOf(rollbackError)}`;
		}
	};

	const mailOne = async (tend: WorkerTend, carry: Carry): Promise<TalkBackFailure | null> => {
		try {
			await tend.sessions.send({ id: carry.relay.from, body: bodyOf(carry), delivery: "queue", tags: [TALK_BACK_TAG] });
			return null;
		} catch (error) {
			return { slot: carry.slot, message: await rolledBack(carry, messageOf(error)) };
		}
	};

	return {
		/** One pass: hear the agent mail each Worker on the board received, then
		 *  answer every sender whose Worker has replied and rested, or was
		 *  archived. */
		pass: async (tend: WorkerTend, sessions: Seen, entries: readonly RosterEntry[]): Promise<TalkBackFailure[]> => {
			await record(await hear(tend, sessions, entries), sessions);
			const failures: TalkBackFailure[] = [];
			for (const carry of await claim(await carriesOf(tend, sessions))) {
				const failure = await mailOne(tend, carry);
				if (failure !== null) failures.push(failure);
			}
			return failures;
		},
	};
};

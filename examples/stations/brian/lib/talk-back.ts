import { MAIL_DELIVERY_HEADER } from "tend";

import { omit } from "./decode";
import { messageOf } from "./errors";
import { laneTitleOf } from "./supervisor-mail";
import { finalMessageOf, itemOf, textOf, type WorkerTranscript } from "./worker-diagnostics";
import { mailboxAfter } from "./worker-mailbox";
import { laneAtRest } from "./worker-projection";
import type { Answering, Owed, RosterEntry, WorkerRoster } from "./worker-roster";
import type { Seen, WorkerTend } from "./worker-tend";

export type TalkBackFailure = { slot: string; message: string };

type Relayed = RosterEntry & { sessionId: string; owed: readonly Owed[] };

type Answered = { slot: string; relay: Owed };

type Heard = { slot: string; heard: NonNullable<RosterEntry["heard"]>; asked: readonly Owed[] };

type Carry = { noun: Noun; slot: string; relay: Owed; sessionId: string; title: string; ended: "rested" | "was archived"; reply: string | null };

export const TALK_BACK_TAG = "talk-back";

/** The sessions a reply may be carried to. */
export type Reach = { has(sessionId: string): boolean };

export type Noun = "Worker" | "Lead";

const isOnBoard = (entry: RosterEntry, sessions: Seen): entry is RosterEntry & { sessionId: string } =>
	entry.sessionId !== undefined && entry.archived !== true && entry.departed !== true && sessions.has(entry.sessionId);

type Mail = Awaited<ReturnType<typeof mailboxAfter>>["messages"][number];
type AgentMail = Mail & { from: { kind: "agent"; sessionId: string } };

/** The sessions a Worker answers through the supervision protocol instead:
 *  itself, its supervisor, and the background Workers it delegated. */
const kinOf = (entry: RosterEntry, entries: readonly RosterEntry[]): Set<string | null | undefined> =>
	new Set([entry.sessionId, entry.supervisor, ...entries.filter((candidate) => candidate.supervisor === entry.sessionId).map((child) => child.sessionId)]);

/** Talk-back's reach: whether a sender may hear this session's reply. The
 *  caller names who is in reach: a Worker's station its own board, a lead
 *  the other station leads. */
export const mayHearReply = (sender: string, worker: RosterEntry, reach: Reach): boolean =>
	sender !== worker.sessionId && reach.has(sender);

/** Mail that asks for a reply: from an agent within reach, not from the
 *  Worker's kin, and never a talk-back reply itself. */
const asksAReply = (worker: RosterEntry, kin: Set<string | null | undefined>, reach: Reach) => (message: Mail): message is AgentMail =>
	message.from.kind === "agent" &&
	mayHearReply(message.from.sessionId, worker, reach) &&
	!kin.has(message.from.sessionId) &&
	!(message.meta?.tags ?? []).includes(TALK_BACK_TAG);

/** A Worker on the board talk-back has never read — one that stood before
 *  talk-back did, or moved in — or whose input moved since it last read it:
 *  mail admitted to a Worker advances its input revision. */
const hasNewInput = (entry: RosterEntry, sessions: Seen): entry is RosterEntry & { sessionId: string } =>
	isOnBoard(entry, sessions) && (entry.heard === undefined || (sessions.get(entry.sessionId)?.inputRevision ?? 0) > entry.heard.input);

/** The senders still owed a reply once new mail is heard: each sender once,
 *  at its newest message. */
const owedAfter = (owed: readonly Owed[], asked: readonly Owed[]): Owed[] =>
	[...new Map([...owed, ...asked].map((relay) => [relay.from, relay])).values()];

const withOwed = (entry: RosterEntry, owed: readonly Owed[]): RosterEntry => (owed.length === 0 ? omit(entry, "owed") : { ...entry, owed });

const withAnswering = (entry: RosterEntry, answering: readonly Answering[]): RosterEntry => (answering.length === 0 ? omit(entry, "answering") : { ...entry, answering });

const isOwed = (entry: RosterEntry, sessions: Seen): entry is Relayed =>
	entry.sessionId !== undefined &&
	(entry.owed?.length ?? 0) > 0 &&
	entry.departed !== true &&
	(entry.archived === true || laneAtRest(sessions.get(entry.sessionId)));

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
const replyOf = (relay: Owed, snapshot: WorkerTranscript): string | null => {
	const reply = finalMessageOf(snapshot);
	if (isDelivered(snapshot.items, relay.mail)) return reply;
	return snapshot.revision !== undefined && snapshot.revision > relay.revision ? reply : null;
};

const bodyOf = (carry: Carry): string => {
	const lane = `${carry.noun} "${carry.title}" (${carry.slot}; session ${carry.sessionId})`;
	if (carry.reply === null) return `${lane} ${carry.ended} after your message ${carry.relay.mail}, with no reply to read.`;
	return `${lane} ${carry.ended} after your message ${carry.relay.mail}. Its last message:\n\n${carry.reply}`;
};

/** Talk-back: a Worker an agent mailed answers that agent when it rests, or
 *  once it is archived. Only an agent's mail asks for it — not the person's,
 *  not a station's — and the reply goes as the station's own mail, so a reply
 *  never asks for a reply and two agents cannot loop. The Worker's supervisor
 *  hears its rest through the completion notice instead. The relay is on the
 *  roster, so a restart between the mail and the rest still carries it. A
 *  Worker talk-back has never read — one from before an upgrade, or one that
 *  moved in — is first read up to its mailbox's current end and owes nobody,
 *  so only mail after that asks for a reply. */
export const createTalkBack = ({ roster, noun }: { roster: WorkerRoster; noun: Noun }) => {
	const mailRevisionOf = async (tend: WorkerTend, sessionId: string): Promise<number | null> => {
		try {
			const mailbox = await mailboxAfter(tend, sessionId, 0);
			return mailbox.isComplete ? mailbox.revision : null;
		} catch {
			return null;
		}
	};

	const hear = async (tend: WorkerTend, sessions: Seen, entries: readonly RosterEntry[], reach: Reach): Promise<Heard[]> => {
		const heard: Heard[] = [];
		for (const entry of entries.filter((candidate) => hasNewInput(candidate, sessions))) {
			const session = sessions.get(entry.sessionId);
			const mailbox = await mailboxAfter(tend, entry.sessionId, entry.heard?.mail ?? 0);
			const revision = session?.conversation?.revision ?? 0;
			const asking = entry.heard === undefined ? [] : mailbox.messages.filter(asksAReply(entry, kinOf(entry, entries), reach));
			const asked: Owed[] = [];
			for (const message of asking) asked.push({ from: message.from.sessionId, mail: message.revision, revision, askerMail: await mailRevisionOf(tend, message.from.sessionId) });
			heard.push({ slot: entry.slot, heard: { input: session?.inputRevision ?? 0, mail: mailbox.revision }, asked });
		}
		return heard;
	};

	const hasGoneSender = (entry: RosterEntry, reach: Reach): boolean =>
		(entry.owed ?? []).some((relay) => !mayHearReply(relay.from, entry, reach));

	const record = async (heard: readonly Heard[], reach: Reach, entries: readonly RosterEntry[]): Promise<void> => {
		if (heard.length === 0 && !entries.some((entry) => hasGoneSender(entry, reach))) return;
		const bySlot = new Map(heard.map((each) => [each.slot, each]));
		return roster.mutate((current) => ({
			entries: current.map((entry) => {
				const each = bySlot.get(entry.slot);
				const owed = owedAfter((entry.owed ?? []).filter((relay) => mayHearReply(relay.from, entry, reach)), each?.asked ?? []);
				const kept = withOwed(entry, owed);
				return each === undefined ? kept : { ...kept, heard: each.heard };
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

	const hasAnswered = async (tend: WorkerTend, sessionId: string, relay: Owed): Promise<boolean> => {
		if (relay.askerMail === null) return false;
		try {
			const mailbox = await mailboxAfter(tend, relay.from, relay.askerMail);
			return mailbox.messages.some((message) => message.from.kind === "agent" && message.from.sessionId === sessionId);
		} catch {
			return false;
		}
	};

	const carriesOf = async (tend: WorkerTend, sessions: Seen): Promise<{ carries: Carry[]; answered: Answered[] }> => {
		const carries: Carry[] = [];
		const answered: Answered[] = [];
		for (const entry of (await roster.entries()).filter((candidate) => isOwed(candidate, sessions))) {
			const snapshot = await readOf(tend, entry.sessionId);
			const isArchived = entry.archived === true;
			for (const relay of entry.owed) {
				if (await hasAnswered(tend, entry.sessionId, relay)) {
					answered.push({ slot: entry.slot, relay });
				} else {
					const reply = snapshot === null ? null : replyOf(relay, snapshot);
					if (isArchived || reply !== null) carries.push({ noun, slot: entry.slot, relay, sessionId: entry.sessionId, title: laneTitleOf(entry, sessions), ended: isArchived ? "was archived" : "rested", reply });
				}
			}
		}
		return { carries, answered };
	};

	const isTheRelay = (relay: Owed, other: Owed): boolean => relay.from === other.from && relay.mail === other.mail;

	const release = async (answered: readonly Answered[]): Promise<void> => {
		if (answered.length === 0) return;
		await roster.mutate((current) => ({
			entries: current.map((entry) => {
				const mine = answered.filter((each) => each.slot === entry.slot);
				if (mine.length === 0) return entry;
				return withOwed(entry, (entry.owed ?? []).filter((relay) => !mine.some((each) => isTheRelay(relay, each.relay))));
			}),
			result: undefined,
		}));
	};

	/** Claims each carry: its relay leaves `owed` and its reply, worded now,
	 *  waits in `answering` under a key of its own until its mail is sent. */
	const claim = async (carries: readonly Carry[]): Promise<void> => {
		if (carries.length === 0) return;
		await roster.mutate((current) => ({
			entries: current.map((entry) => {
				const mine = carries.filter((carry) => carry.slot === entry.slot && (entry.owed ?? []).some((relay) => isTheRelay(relay, carry.relay)));
				if (mine.length === 0) return entry;
				const owed = (entry.owed ?? []).filter((relay) => !mine.some((carry) => isTheRelay(relay, carry.relay)));
				const claimed = mine.map((carry): Answering => ({ from: carry.relay.from, mail: carry.relay.mail, key: `talk-back-${carry.slot}-${carry.relay.from}-${carry.relay.mail}`, body: bodyOf(carry) }));
				return withAnswering(withOwed(entry, owed), [...(entry.answering ?? []), ...claimed]);
			}),
			result: undefined,
		}));
	};

	const sent = (slot: string, key: string): Promise<void> =>
		roster.patch(slot, (entry) => withAnswering(entry, (entry.answering ?? []).filter((claimed) => claimed.key !== key)));

	/** Sends every claimed reply under its key, so a send repeated after a
	 *  crash is the same send. One whose sender left reach is let go. */
	const answer = async (tend: WorkerTend, reach: Reach): Promise<TalkBackFailure[]> => {
		const failures: TalkBackFailure[] = [];
		for (const entry of await roster.entries()) {
			for (const claimed of entry.answering ?? []) {
				try {
					if (mayHearReply(claimed.from, entry, reach)) await tend.sessions.send({ id: claimed.from, body: claimed.body, delivery: "steer", when: "now", requestId: claimed.key, tags: [TALK_BACK_TAG] });
					await sent(entry.slot, claimed.key);
				} catch (error) {
					failures.push({ slot: entry.slot, message: messageOf(error) });
				}
			}
		}
		return failures;
	};

	return {
		/** One pass: hear the agent mail each Worker on the board received, then
		 *  answer every sender whose Worker has replied and rested, or was
		 *  archived. */
		pass: async (tend: WorkerTend, sessions: Seen, entries: readonly RosterEntry[], reach: Reach): Promise<TalkBackFailure[]> => {
			await record(await hear(tend, sessions, entries, reach), reach, entries);
			const { carries, answered } = await carriesOf(tend, sessions);
			await release(answered);
			await claim(carries);
			return answer(tend, reach);
		},
	};
};

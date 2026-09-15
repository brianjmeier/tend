// asks-actions.ts — the two verbs a context mounts: `ask` records and routes by
// recipient, `answer` settles the record and mails the asker. Imports asks,
// asks-record, caller. Node only through the record.

import { randomUUID } from "node:crypto";
import type { ActionProps, ActionSection, InferActionInput, Tend } from "tend";

import { callerOf } from "./caller";
import { ASK_KINDS, OPTIONS_AT_MOST, OPTION_CHARS, QUESTION_CHARS, answerText, decodeParty, decodeRef, isUndelivered, responseOf, type Ask, type AskAnswer, type Party, type Ref, type Response } from "./asks";
import type { AsksRecord } from "./asks-record";

/** Where an ask to a subject goes: the context that owns the subject mounts its adapter (the ticket adapter is Backlog's). It may answer with the recipient as delivered — the comment the question was posted as — and that is what the record keeps. */
export type AskAdapter = { deliver: (ask: Ask, words: { asker: string }) => Promise<Party | void> };

export type AskAdapters = Partial<Record<"ticket", AskAdapter>>;

/** The mail seam the answer rides: a running agent hears it at the end of its turn, a resting one is revived to. */
export type Mail = { send: (input: { id: string; body: string }) => Promise<unknown> };

export const askInput = {
	to: {
		type: "object",
		description: 'Whom you ask: {kind: "you"} for Brian (answered on your row, delivered to you as mail); {kind: "ticket", id} to post the question on a ticket and hear its next comment; {kind: "slack", channel, thread} to record a question you already posted in a thread through your own Slack tool.',
		properties: {
			kind: { type: "string", enum: ["you", "ticket", "slack"] },
			id: { type: "string", optional: true, description: "The ticket's id, for a ticket." },
			channel: { type: "string", optional: true, description: "The Slack channel you posted in." },
			thread: { type: "string", optional: true, description: "The thread's timestamp, so you can watch it." },
		},
	},
	question: { type: "string", description: "The question, in your own words, one paragraph at most." },
	kind: { type: "string", enum: [...ASK_KINDS], optional: true, description: "text (the default): a reply in words; select: one of your options; confirm: yes or no." },
	options: { type: "array", items: { type: "string" }, optional: true, description: "A select's options, up to twelve, one line each." },
	about: {
		type: "object",
		optional: true,
		description: "What the question is about — a ticket, a PR — when it is not what your session is already on: {kind, id, url?}. Omitted, your session's own first ref stands.",
		properties: { kind: "string", id: "string", url: { type: "string", optional: true } },
	},
} as const;

export const answerInput = {
	sessionId: { type: "string", description: "The session whose ask or dialog is answered, as its row names it." },
	requestId: { type: "string", description: "The ask's id, or the pending dialog's request, as the row's ask names it." },
	value: { type: "string", optional: true, description: "A select's chosen option, or the reply to a free-text ask." },
	confirmed: { type: "boolean", optional: true, description: "A confirm's answer: true for yes, false for no." },
} as const;

export type AskInput = InferActionInput<typeof askInput>;
export type AnswerInput = InferActionInput<typeof answerInput>;

/** The row's answer, in the daemon's one shape (`{value}` or `{confirmed}`): one of them, always one. */
export const responseIn = (input: Pick<AnswerInput, "value" | "confirmed">): Response => {
	if (input.value !== undefined && input.confirmed !== undefined) throw new Error("Answer with a value or with confirmed, not both.");
	if (input.value !== undefined) return { value: input.value };
	if (input.confirmed !== undefined) return { confirmed: input.confirmed };
	throw new Error("Answer with a value or with confirmed.");
};

const WHO: Readonly<Record<Party["kind"], (party: Party) => string>> = {
	you: () => "Brian",
	session: (party) => `Session ${(party as { id: string }).id}`,
	ticket: (party) => `A comment on ${(party as { id: string }).id}`,
	slack: (party) => `#${(party as { channel: string }).channel.replace(/^#/, "")}`,
};

/** What the asker reads in its mail: who answered, which question, and the answer. */
export const answerMail = (ask: Ask, answer: Pick<AskAnswer, "by" | "value" | "confirmed">): string =>
	[`${WHO[answer.by.kind](answer.by)} answered your ask ${ask.id} — "${ask.question}"`, `Answer: ${answerText(answer)}`].join("\n");

/** Settle an ask and mail the asker; the answer stands whether or not the mail lands, and the record says which. An exact retry delivers again where it did not; a different answer is refused. */
export const settleAndDeliver = async (
	record: AsksRecord,
	mail: Mail,
	id: string,
	answer: { by: Party } & Pick<AskAnswer, "value" | "confirmed">,
	now: () => string = () => new Date().toISOString(),
): Promise<Ask> => {
	const settled = record.settle(id, answer);
	if (settled.answer === null || !isUndelivered(settled) || settled.from.kind !== "session") return settled;
	try {
		await mail.send({ id: settled.from.id, body: answerMail(settled, settled.answer) });
	} catch (error) {
		record.delivered(id, { error: error instanceof Error ? error.message : String(error) });
		throw new Error(`The answer to ${id} is recorded, but ${settled.from.id} could not be reached: ${error instanceof Error ? error.message : String(error)}. Answer again to retry.`);
	}
	return record.delivered(id, { at: now() });
};

type Delivered = { words: string; to: Party };

type Route = {
	holds: (to: Party) => boolean;
	deliver: (ask: Ask, world: { adapters: AskAdapters; asker: string; context: string }) => Promise<Delivered>;
};

/** Where an ask goes by recipient, read top-down; the last entry always holds. Only a ticket has an adapter here — Brian answers on the row, and a Slack thread was posted by the asker before the ask was recorded. */
const ROUTES: readonly Route[] = [
	{
		holds: (to) => to.kind === "you",
		deliver: async (ask) => ({ to: ask.to, words: "Recorded. Brian answers it on your row; the answer reaches you as mail. End your turn and wait for it." }),
	},
	{
		holds: (to) => to.kind === "ticket",
		deliver: async (ask, world) => {
			const adapter = world.adapters.ticket;
			if (adapter === undefined) throw new Error(`${world.context} delivers no ask to a ticket; ask through the context that owns the ticket.`);
			const delivered = await adapter.deliver(ask, { asker: world.asker });
			return { to: delivered ?? ask.to, words: `Posted on ${(ask.to as { id: string }).id}. The next comment on it answers it and reaches you as mail. End your turn and wait for it.` };
		},
	},
	{
		holds: (to) => to.kind === "slack",
		deliver: async (ask) => ({ to: ask.to, words: "Recorded with the thread you posted. Add a monitor that watches the thread and mails you its reply; Brian can also paste the reply on your row." }),
	},
	{
		holds: () => true,
		deliver: async (ask) => { throw new Error(`Nothing delivers an ask to ${ask.to.kind}.`); },
	},
];

const recipientOf = (to: AskInput["to"]): Party => {
	if (to.kind === "you") return { kind: "you" };
	if (to.kind === "ticket") {
		if (to.id === undefined) throw new Error("Name the ticket: {kind: \"ticket\", id}.");
		return decodeParty({ kind: "ticket", id: to.id }, "recipient");
	}
	if (to.channel === undefined || to.thread === undefined) throw new Error("Name the thread you posted: {kind: \"slack\", channel, thread}.");
	return decodeParty({ kind: "slack", channel: to.channel, thread: to.thread }, "recipient");
};

const optionsOf = (kind: Ask["kind"], options: readonly string[] | undefined): readonly string[] => {
	if (kind !== "select") return [];
	if (options === undefined || options.length < 2) throw new Error("A select needs at least two options.");
	if (options.length > OPTIONS_AT_MOST) throw new Error(`A select takes at most ${OPTIONS_AT_MOST} options.`);
	if (options.some((option) => option.trim() === "" || option.length > OPTION_CHARS)) throw new Error(`Each option is one line of at most ${OPTION_CHARS} characters.`);
	return options.map((option) => option.trim());
};

const questionOf = (question: string): string => {
	const trimmed = question.trim();
	if (trimmed === "" || trimmed.length > QUESTION_CHARS) throw new Error(`The question is between 1 and ${QUESTION_CHARS} characters.`);
	return trimmed;
};

/** The subject: what the caller named, else what its session is on. */
const aboutOf = (named: AskInput["about"], session: { refs?: readonly Ref[] } | undefined): Ref | null => {
	if (named !== undefined) return decodeRef(named);
	const own = session?.refs?.[0];
	return own === undefined ? null : { kind: own.kind, id: own.id, ...(own.url === undefined ? {} : { url: own.url }) };
};

const nameOf = (sessions: ActionProps["sessions"], sessionId: string): string => sessions.find((session) => session.id === sessionId)?.displayName ?? sessionId;

export type AskActionsOptions<Region, Card> = {
	record: AsksRecord;
	adapters?: AskAdapters;
	/** An answer whose request the record does not know: Workers hands it to pi's dialog through `sessions.respond`. Absent, it is refused by name. */
	otherwise?: (tend: Tend<Region, Card>, input: AnswerInput, ctx: ActionProps) => Promise<unknown>;
	now?: () => string;
};

/** The `ask` and `answer` sections a context mounts. `ask` is served to every agent; `answer` is Brian's alone. */
export const askActions = <Region, Card>({ record, adapters = {}, otherwise, now = () => new Date().toISOString() }: AskActionsOptions<Region, Card>) => {
	const ask: ActionSection<Region, Card> = {
		description:
			"Ask a question that needs an answer before you go on, and wait for it: to Brian ({kind: \"you\"} — it stands on your row until he answers; use this when only he can decide), on a ticket ({kind: \"ticket\", id} — posted as a comment; the reporter's reply answers it), or a question you already posted in a Slack thread through your own Slack tool ({kind: \"slack\", channel, thread} — record it after posting). The answer reaches you as mail: end your turn after asking. kind is text, select (with options) or confirm.",
		input: askInput,
		access: "all",
		run: async (_tend, input: AskInput, ctx) => {
			const caller = callerOf(ctx.caller);
			const from: Party = caller.kind === "agent" ? { kind: "session", id: caller.sessionId } : { kind: "you" };
			const kind = input.kind ?? "text";
			const to = recipientOf(input.to);
			const asker = caller.kind === "agent" ? nameOf(ctx.sessions, caller.sessionId) : "Brian";
			const draft: Ask = {
				id: `ask:${randomUUID()}`,
				from,
				about: aboutOf(input.about, caller.kind === "agent" ? ctx.sessions.find((session) => session.id === caller.sessionId) : undefined),
				to,
				question: questionOf(input.question),
				kind,
				options: optionsOf(kind, input.options),
				askedAt: now(),
				answer: null,
			};
			const route = ROUTES.find((candidate) => candidate.holds(to)) ?? ROUTES[ROUTES.length - 1]!;
			const delivered = await route.deliver(draft, { adapters, asker, context: ctx.title });
			const opened = record.open({ ...draft, to: delivered.to });
			return { id: opened.id, to: opened.to, words: delivered.words };
		},
	};
	const answer: ActionSection<Region, Card> = {
		description: "Answer an ask or a Worker's pending dialog from its row: a select by one of its options, a confirm or permission by confirmed true or false, a free-text ask by a reply. User only.",
		input: answerInput,
		access: "user",
		run: async (tend, input: AnswerInput, ctx) => {
			const standing = record.find(input.requestId);
			if (standing === null) {
				if (otherwise === undefined) throw new Error(`No ask "${input.requestId}" stands.`);
				return otherwise(tend, input, ctx);
			}
			const response = responseOf(standing, responseIn(input));
			await settleAndDeliver(record, tend.sessions, standing.id, { by: { kind: "you" }, ...response }, now);
			return {};
		},
	};
	return { ask, answer };
};

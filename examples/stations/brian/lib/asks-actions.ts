// asks-actions.ts — the two verbs a station mounts: `ask` records and routes by
// recipient, `answer` settles the record and mails the asker. Imports asks,
// asks-record, caller. Node only through the record.

import { createHash, randomUUID } from "node:crypto";
import type { ActionProps, ActionSection, ConversationAnswer, ConversationQuestionAnswer, InferActionInput, Tend } from "tend";

import { callerOf, type Caller } from "./caller";
import { ASK_KINDS, OPTIONS_AT_MOST, OPTION_CHARS, QUESTION_CHARS, answerText, channelOf, decodeParty, decodeRef, isUndelivered, ofParty, responseOf, type Ask, type AskAnswer, type Party, type Ref, type Response } from "./asks";
import type { AsksRecord } from "./asks-record";
import { isRecord, opt } from "./decode";
import { messageOf } from "./errors";

/** Where an ask to a subject goes: the station that owns the subject mounts its adapter (the ticket adapter is Backlog's). It may answer with the recipient as delivered — the comment the question was posted as — and that is what the record keeps. */
export type AskAdapter = { deliver: (ask: Ask, words: { asker: string }) => Promise<Party | void> };

export type AskAdapters = Partial<Record<"ticket", AskAdapter>>;

/** The mail seam the answer rides: a running agent hears it at the end of its turn, a resting one is revived to. */
export type Mail = { send: (input: { id: string; body: string; delivery: "queue"; tags: string[]; requestId?: string; advanceInputRevision?: true }) => Promise<unknown> };

export const askInput = {
	to: {
		type: "object",
		description: 'Whom you ask: {kind: "you"} for the person (answered on your row, delivered to you as mail); {kind: "ticket", id} to post the question on a ticket and hear its next comment; {kind: "slack", channel, thread} to record a question you already posted in a thread through your own Slack tool.',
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
	answer: {
		type: "object",
		optional: true,
		description: 'The answer in the common closed shape: {kind:"choice", value} for one option — its exact value, never its label or position; {kind:"choices", values} for a select that takes several; {kind:"text", text} for words or a secret; {kind:"cancelled"} to withdraw the whole dialog; {kind:"answers", answers:[{questionId, answer}]} for a dialog that asks several, one leaf per question. Name exactly one shape and only its own field.',
		properties: {
			kind: { type: "string", enum: ["choice", "choices", "text", "cancelled", "answers"] },
			value: { type: "string", optional: true, description: "The chosen option's exact value, for a choice." },
			values: { type: "array", items: { type: "string" }, optional: true, description: "The chosen options' exact values, for a select that takes several." },
			text: { type: "string", optional: true, description: "The person's own words, for a text answer." },
			answers: { type: "array", optional: true, description: "One answer per question, named by its question id, for a dialog that asks several.", items: { type: "object", properties: {
				questionId: { type: "string" },
				answer: { type: "object", properties: {
					kind: { type: "string", enum: ["choice", "choices", "text"] },
					value: { type: "string", optional: true },
					values: { type: "array", items: { type: "string" }, optional: true },
					text: { type: "string", optional: true },
				} },
			} } },
		},
	},
	confirmed: { type: "boolean", optional: true, description: "A confirm's answer on this station's own recorded ask: true for yes, false for no (never a program's dialog)." },
} as const;

export type AskInput = InferActionInput<typeof askInput>;
export type AnswerInput = InferActionInput<typeof answerInput>;

/** An object carrying exactly these keys — the strict discriminator check a
 *  schema of optional fields cannot make on its own. */
const keysAre = (value: Record<string, unknown>, keys: readonly string[]): boolean =>
	Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));

const chosenValues = (value: unknown): value is readonly string[] =>
	Array.isArray(value) && value.length > 0 && value.every((entry) => typeof entry === "string" && entry !== "");

/** One question's leaf, whole: exactly one discriminator and its own field,
 *  never a second shape's and never a nested group or a leaf cancel. */
const leafIn = (value: unknown, where: string): ConversationQuestionAnswer => {
	if (!isRecord(value)) throw new Error(`${where} is not an answer.`);
	if (value.kind === "choice" && keysAre(value, ["kind", "value"]) && typeof value.value === "string" && value.value !== "") return { kind: "choice", value: value.value };
	if (value.kind === "choices" && keysAre(value, ["kind", "values"]) && chosenValues(value.values)) return { kind: "choices", values: [...value.values] };
	if (value.kind === "text" && keysAre(value, ["kind", "text"]) && typeof value.text === "string" && value.text !== "") return { kind: "text", text: value.text };
	throw new Error(`${where} is exactly one of {kind:"choice", value}, {kind:"choices", values} or {kind:"text", text}, carrying only its own field.`);
};

/** The common closed answer, decoded exactly: the discriminator names the one
 *  field it requires and no other may ride along. */
const decodeCommonAnswer = (value: unknown): ConversationAnswer => {
	if (!isRecord(value)) throw new Error('Answer with {kind: …}.');
	if (value.kind === "cancelled" && keysAre(value, ["kind"])) return { kind: "cancelled" };
	if (value.kind !== "answers") return leafIn(value, "The answer");
	if (!keysAre(value, ["kind", "answers"]) || !Array.isArray(value.answers)) throw new Error('A dialog that asks several answers with {kind:"answers", answers:[{questionId, answer}]}.');
	const seen = new Set<string>();
	const answers = value.answers.map((entry, index) => {
		const where = `Answer ${String(index + 1)}`;
		if (!isRecord(entry) || !keysAre(entry, ["questionId", "answer"]) || typeof entry.questionId !== "string" || entry.questionId === "") throw new Error(`${where} names its question by a non-empty id and carries exactly one answer.`);
		if (seen.has(entry.questionId)) throw new Error(`The group answers the question "${entry.questionId}" more than once.`);
		seen.add(entry.questionId);
		return { questionId: entry.questionId, answer: leafIn(entry.answer, `${where}'s leaf`) };
	});
	return { kind: "answers", answers };
};

/** The daemon's closed shape for a program's own dialog (`sessions.respond`),
 *  from the explicit `answer`: a choice, a select's values, a reply, a group,
 *  or a cancel. A program's permission has no yes and no of Tend's: the
 *  station's own `confirmed` is refused here. */
export const answerIn = (input: Pick<AnswerInput, "answer" | "confirmed">): ConversationAnswer => {
	if (input.confirmed !== undefined) throw new Error("A program's dialog has no confirmed: name one of its answer's options by value.");
	return decodeCommonAnswer(input.answer);
};

/** The row's answer, in the record's one shape (`{value}` or `{confirmed}`): one of them, always one. A reply's words name the record's value too — the record's own asks take words. */
export const responseIn = (input: Pick<AnswerInput, "answer" | "confirmed">): Response => {
	if (input.confirmed !== undefined) {
		if (input.answer !== undefined) throw new Error("Answer with the answer or with confirmed, not both.");
		return { confirmed: input.confirmed };
	}
	const answer = decodeCommonAnswer(input.answer);
	if (answer.kind === "choice") return { value: answer.value };
	if (answer.kind === "text") return { value: answer.text };
	throw new Error("This station's own ask takes one of its options or a reply.");
};

/** Where an answer came from when the mail's signer is not who gave it:
 *  a ticket comment or a Slack thread the station relays. The person and a
 *  session sign their own answers. */
const RELAYED = ofParty<string | null>({
	you: () => null,
	session: () => null,
	ticket: (party) => `Answered in a comment on ${party.id}.`,
	slack: (party) => `Answered in #${channelOf(party)}.`,
});

/** What the asker reads in its mail, tagged an ask answer: which question,
 *  and the answer. */
export const answerMail = (ask: Ask, answer: Pick<AskAnswer, "by" | "value" | "confirmed">): string => {
	const relayed = RELAYED(answer.by);
	return [`Your ask ${ask.id} — "${ask.question}"`, `Answer: ${answerText(answer)}`, ...(relayed === null ? [] : [relayed])].join("\n");
};

const answerDeliveryId = (askId: string): string =>
	`ask-answer-${createHash("sha256").update(askId).digest("hex")}`;

/** Settle an ask and mail the asker; the answer stands whether or not the mail lands, and the record says which. An exact retry delivers again where it did not; a different answer is refused. */
export const settleAndDeliver = async (
	record: AsksRecord,
	mail: Mail,
	id: string,
	answer: { by: Party } & Pick<AskAnswer, "value" | "confirmed">,
	now: () => string,
): Promise<Ask> => {
	const settled = record.settle(id, answer);
	if (settled.answer === null || !isUndelivered(settled) || settled.from.kind !== "session") return settled;
	try {
		await mail.send({
			id: settled.from.id,
			body: answerMail(settled, settled.answer),
			delivery: "queue",
			tags: ["ask-answer"],
			requestId: answerDeliveryId(settled.id),
			...(settled.answer.by.kind === "you" ? { advanceInputRevision: true as const } : {}),
		});
	} catch (error) {
		record.delivered(id, { error: messageOf(error) });
		throw new Error(`The answer to ${id} is recorded, but ${settled.from.id} could not be reached: ${messageOf(error)}. Answer again to retry.`);
	}
	return record.delivered(id, { at: now() });
};

type Delivered = { words: string; to: Party };

type World = { adapters: AskAdapters; asker: string; station: string };

/** Where an ask goes, by recipient. Only a ticket has an adapter here — the person answers on the row, and a Slack thread was posted by the asker before the ask was recorded. */
const DELIVERY = ofParty<(ask: Ask, world: World) => Promise<Delivered>>({
	you: () => async (ask) => ({ to: ask.to, words: "Recorded. The person answers it on your row; the answer reaches you as mail. End your turn and wait for it." }),
	ticket: (to) => async (ask, world) => {
		const adapter = world.adapters.ticket;
		if (adapter === undefined) throw new Error(`${world.station} delivers no ask to a ticket; ask through the station that owns the ticket.`);
		const delivered = await adapter.deliver(ask, { asker: world.asker });
		return { to: delivered ?? ask.to, words: `Posted on ${to.id}. The next comment on it answers it and reaches you as mail. End your turn and wait for it.` };
	},
	slack: () => async (ask) => ({ to: ask.to, words: "Recorded with the thread you posted. Add a monitor that watches the thread and mails you its reply; the person can also paste the reply on your row." }),
	session: (to) => async () => { throw new Error(`Nothing delivers an ask to ${to.kind}.`); },
});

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
	return own === undefined ? null : { kind: own.kind, id: own.id, ...opt("url", own.url) };
};

/** Who asks: the party the record names, the name the delivery speaks, and the session it is on (none for the person). */
type Asker = { from: Party; name: string; session: ActionProps["sessions"][number] | undefined };

const askerOf = (caller: Caller, sessions: ActionProps["sessions"]): Asker => {
	if (caller.kind === "user") return { from: { kind: "you" }, name: "The person", session: undefined };
	const session = sessions.find((candidate) => candidate.id === caller.sessionId);
	return { from: { kind: "session", id: caller.sessionId }, name: session?.displayName ?? caller.sessionId, session };
};

export type AskActionsOptions<Region, Card> = {
	record: AsksRecord;
	adapters?: AskAdapters;
	/** An answer whose request the record does not know: Workers hands it to pi's dialog through `sessions.respond`. Absent, it is refused by name. */
	otherwise?: (tend: Tend<Region, Card>, input: AnswerInput, ctx: ActionProps) => Promise<unknown>;
	/** The owning station chooses who may answer what. Workers supplies its person and double audiences here. */
	audienceFor?: (ctx: ActionProps) => AnswerAudience;
	/** The instant as an ISO stamp: when an ask was asked and an answer given. */
	now: () => string;
};

/** The same Worker interaction has two audiences. Both settle through the
 * same ask record and mail delivery; their authority and attribution differ. */
export type AnswerAudience = {
	by: Party;
	assertAsk(ask: Ask, input: AnswerInput): void;
	assertDialog(ctx: ActionProps, input: AnswerInput): void;
};

const personAudience: AnswerAudience = {
	by: { kind: "you" },
	assertAsk: () => {},
	assertDialog: () => {},
};

const assertDoubleDialog = (ctx: ActionProps, input: AnswerInput): void => {
	const pending = ctx.sessions.find((session) => session.id === input.sessionId)?.conversation?.ask;
	if (pending?.requestId !== input.requestId) throw new Error("The session's dialog is no longer waiting at that request.");
	if (pending.kind === "permission" || pending.kind === "secret" ||
		(pending.kind === "questions" && (pending.questions === undefined || pending.questions.some((question) => question.kind === "secret")))) {
		throw new Error("Only the person may answer a permission or secret dialog.");
	}
};

const doubleAudience = (sessionId: string): AnswerAudience => ({
	by: { kind: "session", id: sessionId },
	assertAsk: (ask, input) => {
		if (ask.kind === "confirm") throw new Error("The person must answer a confirmation.");
		if (ask.to.kind !== "you" || ask.from.kind !== "session" || ask.from.id !== input.sessionId) throw new Error("This ask is not the named Worker's question to the person.");
	},
	assertDialog: assertDoubleDialog,
});

export const answerAudienceFor = (ctx: ActionProps): AnswerAudience =>
	ctx.caller.kind === "user" ? personAudience : doubleAudience(ctx.caller.sessionId);

/** The `ask` and `answer` sections a station mounts. `ask` is served to every agent; `answer` shares one record and delivery for the person and a granted double. */

export const askActions = <Region, Card>({ record, adapters = {}, otherwise, audienceFor = answerAudienceFor, now }: AskActionsOptions<Region, Card>) => {
	const ask: ActionSection<Region, Card> = {
		description:
			"Ask a question that needs an answer before you go on, and wait for it: to the person ({kind: \"you\"} — it stands on your row until they answer; use this when only they can decide), on a ticket ({kind: \"ticket\", id} — posted as a comment; the reporter's reply answers it), or a question you already posted in a Slack thread through your own Slack tool ({kind: \"slack\", channel, thread} — record it after posting). The answer reaches you as mail: end your turn after asking. kind is text, select (with options) or confirm.",
		input: askInput,
		access: "all",
		run: async (_tend, input: AskInput, ctx) => {
			const asker = askerOf(callerOf(ctx.caller), ctx.sessions);
			const kind = input.kind ?? "text";
			const to = recipientOf(input.to);
			const draft: Ask = {
				id: `ask:${randomUUID()}`,
				from: asker.from,
				about: aboutOf(input.about, asker.session),
				to,
				question: questionOf(input.question),
				kind,
				options: optionsOf(kind, input.options),
				askedAt: now(),
				answer: null,
			};
			const delivered = await DELIVERY(to)(draft, { adapters, asker: asker.name, station: ctx.title });
			const opened = record.open({ ...draft, to: delivered.to });
			return { id: opened.id, to: opened.to, words: delivered.words };
		},
	};
	const answer: ActionSection<Region, Card> = {
		description: "Answer an ask or a Worker's pending dialog from its row: the common answer object — a select, permission or confirm option by its exact value, a reply by its words, a multi-select by its values, a several-question dialog by one leaf per question, or cancelled. A specifically granted agent may answer a recorded nonconfirm ask to the person or a dialog kind the owning station permits.",
		input: answerInput,
		access: "user",
		delegable: true,
		grantResource: "sessionId",
		run: async (tend, input: AnswerInput, ctx) => {
			const audience = audienceFor(ctx);
			const standing = record.find(input.requestId);
			if (standing === null) {
				if (otherwise === undefined) throw new Error(`No ask "${input.requestId}" stands.`);
				audience.assertDialog(ctx, input);
				return otherwise(tend, input, ctx);
			}
			audience.assertAsk(standing, input);
			const response = responseOf(standing, responseIn(input));
			await settleAndDeliver(record, tend.sessions, standing.id, { by: audience.by, ...response }, now);
			return {};
		},
	};
	return { ask, answer };
};

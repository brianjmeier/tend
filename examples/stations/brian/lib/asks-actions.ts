
import { createHash } from "node:crypto";
import type { ActionProps, ActionSection, AskAnswerer, ConversationAnswer, ConversationQuestionAnswer, InferActionInput, SessionAsk, Tend } from "tend";

import { callerOf, type Caller } from "./caller";
import { ASK_KINDS, OPTIONS_AT_MOST, OPTION_CHARS, QUESTION_CHARS, answerText, channelOf, decodeParty, decodeRef, isUndelivered, ofParty, responseOf, type Ask, type AskAnswer, type Party, type Ref, type Response } from "./asks";
import type { AsksRecord } from "./asks-record";
import { isRecord, opt } from "./decode";
import { messageOf } from "./errors";
import { slackThreadOf } from "./slack-link";

export type AskAdapter = { deliver: (ask: Ask, words: { asker: string; link: string | null }) => Promise<Party | void> };

export type AskAdapters = Partial<Record<"ticket" | "slack", AskAdapter>>;

export type Mail = { send: (input: { id: string; body: string; delivery: "steer"; when: "now"; tags: string[]; requestId: string; advanceInputRevision?: true }) => Promise<unknown> };

export const askInput = {
	to: {
		type: "object",
		description: 'Whom you ask: {kind: "ticket", id} to post the question on a ticket and hear its next comment; {kind: "slack", link} to record a question you already posted in Slack through your own tool, naming its message link. The person is asked with sessions_ask, never here.',
		properties: {
			kind: { type: "string", enum: ["you", "ticket", "slack"] },
			id: { type: "string", optional: true, description: "The ticket's id, for a ticket." },
			link: { type: "string", optional: true, description: "The link to the Slack message you posted, for slack." },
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

const keysAre = (value: Record<string, unknown>, keys: readonly string[]): boolean =>
	Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));

const chosenValues = (value: unknown): value is readonly string[] =>
	Array.isArray(value) && value.length > 0 && value.every((entry) => typeof entry === "string" && entry !== "");

const leafIn = (value: unknown, where: string): ConversationQuestionAnswer => {
	if (!isRecord(value)) throw new Error(`${where} is not an answer.`);
	if (value.kind === "choice" && keysAre(value, ["kind", "value"]) && typeof value.value === "string" && value.value !== "") return { kind: "choice", value: value.value };
	if (value.kind === "choices" && keysAre(value, ["kind", "values"]) && chosenValues(value.values)) return { kind: "choices", values: [...value.values] };
	if (value.kind === "text" && keysAre(value, ["kind", "text"]) && typeof value.text === "string" && value.text !== "") return { kind: "text", text: value.text };
	throw new Error(`${where} is exactly one of {kind:"choice", value}, {kind:"choices", values} or {kind:"text", text}, carrying only its own field.`);
};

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

export const answerIn = (input: Pick<AnswerInput, "answer" | "confirmed">): ConversationAnswer => {
	if (input.confirmed !== undefined) throw new Error("A program's dialog has no confirmed: name one of its answer's options by value.");
	return decodeCommonAnswer(input.answer);
};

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

export const ASK_THE_PERSON = "Ask the person with sessions_ask; it puts your question on your board.";

const RELAYED = ofParty<string | null>({
	you: () => null,
	session: () => null,
	ticket: (party) => `Answered in a comment on ${party.id}.`,
	slack: (party) => `Answered in #${channelOf(party)}.`,
});

export const answerMail = (ask: Ask, answer: Pick<AskAnswer, "by" | "value" | "confirmed">): string => {
	const relayed = RELAYED(answer.by);
	return [`Your ask ${ask.id} — "${ask.question}"`, `Answer: ${answerText(answer)}`, ...(relayed === null ? [] : [relayed])].join("\n");
};

const answerDeliveryId = (askId: string): string =>
	`ask-answer-${createHash("sha256").update(askId).digest("hex")}`;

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
			delivery: "steer",
			when: "now",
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

type World = { adapters: AskAdapters; asker: string; station: string; link: string | null };

const SLACK_RECORDED = "Recorded with the thread you posted. Add a monitor that watches the thread and mails you its reply; the person can also paste the reply on your row.";

const DELIVERY = ofParty<(ask: Ask, world: World) => Promise<Delivered>>({
	you: () => async () => { throw new Error(ASK_THE_PERSON); },
	ticket: (to) => async (ask, world) => {
		const adapter = world.adapters.ticket;
		if (adapter === undefined) throw new Error(`${world.station} delivers no ask to a ticket; ask through the station that owns the ticket.`);
		const delivered = await adapter.deliver(ask, { asker: world.asker, link: null });
		return { to: delivered ?? ask.to, words: `Posted on ${to.id}. The next comment on it answers it and reaches you as mail. End your turn and wait for it.` };
	},
	slack: () => async (ask) => ({ to: ask.to, words: SLACK_RECORDED }),
	session: (to) => async () => { throw new Error(`Nothing delivers an ask to ${to.kind}.`); },
});

const recipientOf = (input: AskInput["to"]): { to: Party; link: string | null } => {
	if (input.kind === "you") throw new Error(ASK_THE_PERSON);
	if (input.kind === "ticket") {
		if (input.id === undefined) throw new Error("Name the ticket: {kind: \"ticket\", id}.");
		return { to: decodeParty({ kind: "ticket", id: input.id }, "recipient"), link: null };
	}
	if (input.link === undefined) throw new Error("Name the message you posted: {kind: \"slack\", link}.");
	const { channel, thread } = slackThreadOf(input.link);
	if (thread === null) throw new Error("Pass the link to the message you posted, not to a channel: right-click the message and copy its link.");
	return { to: decodeParty({ kind: "slack", channel, thread }, "recipient"), link: input.link };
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

const aboutOf = (named: AskInput["about"], session: { refs?: readonly Ref[] } | undefined): Ref | null => {
	if (named !== undefined) return decodeRef(named);
	const own = session?.refs?.[0];
	return own === undefined ? null : { kind: own.kind, id: own.id, ...opt("url", own.url) };
};

type Asker = { from: Party; name: string; session: ActionProps["sessions"][number] | undefined };

const askerOf = (caller: Caller, sessions: ActionProps["sessions"]): Asker => {
	if (caller.kind === "user") throw new Error("Only a Worker asks.");
	const session = sessions.find((candidate) => candidate.id === caller.sessionId);
	return { from: { kind: "session", id: caller.sessionId }, name: session?.displayName ?? caller.sessionId, session };
};

export type AskActionsOptions<Region, Card> = {
	record: AsksRecord;
	adapters?: AskAdapters;
	otherwise?: (tend: Tend<Region, Card>, input: AnswerInput, ctx: ActionProps) => Promise<unknown>;
	audienceFor?: (ctx: ActionProps) => AnswerAudience;
	now: () => string;
	newId: () => string;
};

export type AnswerAudience = {
	by: Party;
	core: Extract<AskAnswerer, { kind: "session" }> | null;
	assertAsk(ask: Ask, input: AnswerInput): void;
	assertDialog(ctx: ActionProps, input: AnswerInput): void;
};

const personAudience: AnswerAudience = {
	by: { kind: "you" },
	core: null,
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
	core: { kind: "session", sessionId },
	assertAsk: (ask, input) => {
		if (ask.kind === "confirm") throw new Error("The person must answer a confirmation.");
		if (ask.to.kind !== "you" || ask.from.kind !== "session" || ask.from.id !== input.sessionId) throw new Error("This ask is not the named Worker's question to the person.");
	},
	assertDialog: assertDoubleDialog,
});

const valueOfLeaf = (leaf: ConversationQuestionAnswer): string => {
	if (leaf.kind === "choice") return leaf.value;
	if (leaf.kind === "text") return leaf.text;
	throw new Error("A board question takes one option's label or words, never several values.");
};

export const coreValuesOf = (ask: SessionAsk, answer: ConversationAnswer): string[] => {
	if (answer.kind === "answers") {
		if (answer.answers.length !== ask.questions.length) throw new Error(`That ask has ${ask.questions.length} questions; answer each, naming its number as questionId.`);
		return ask.questions.map((_, index) => {
			const entry = answer.answers.find((candidate) => candidate.questionId === String(index + 1));
			if (entry === undefined) throw new Error(`Answer question ${index + 1}: its questionId is "${index + 1}".`);
			return valueOfLeaf(entry.answer);
		});
	}
	if (ask.questions.length !== 1) throw new Error(`That ask has ${ask.questions.length} questions; answer with {kind: "answers"}, one leaf per question, its number as questionId.`);
	if (answer.kind === "choice" || answer.kind === "text") return [valueOfLeaf(answer)];
	throw new Error("A board question takes one option's label or words.");
};

const coreAskOf = (ctx: ActionProps, sessionId: string, askId: string): SessionAsk | null =>
	ctx.sessions.find((session) => session.id === sessionId)?.asks.find((candidate) => candidate.id === askId) ?? null;

export const answerAudienceFor = (ctx: ActionProps): AnswerAudience =>
	ctx.caller.kind === "user" ? personAudience : doubleAudience(ctx.caller.sessionId);


export const askActions = <Region, Card>({ record, adapters = {}, otherwise, audienceFor = answerAudienceFor, now, newId }: AskActionsOptions<Region, Card>) => {
	const ask: ActionSection<Region, Card> = {
		description:
			"Ask a question that needs an answer before you go on, and wait for it: on a ticket ({kind: \"ticket\", id} — posted as a comment; the reporter's reply answers it), or a question you already posted in a Slack thread through your own Slack tool ({kind: \"slack\", link} — record it after posting). The answer reaches you as mail: end your turn after asking. kind is text, select (with options) or confirm. To ask the person, call sessions_ask: it puts the question on your board.",
		input: askInput,
		access: "all",
		run: async (_tend, input: AskInput, ctx) => {
			const asker = askerOf(callerOf(ctx.caller), ctx.sessions);
			const kind = input.kind ?? "text";
			const { to, link } = recipientOf(input.to);
			const draft: Ask = {
				id: `ask:${newId()}`,
				from: asker.from,
				about: aboutOf(input.about, asker.session),
				to,
				question: questionOf(input.question),
				kind,
				options: optionsOf(kind, input.options),
				askedAt: now(),
				answer: null,
				movedTo: null,
			};
			const delivered = await DELIVERY(to)(draft, { adapters, asker: asker.name, station: ctx.title, link });
			const opened = record.open({ ...draft, to: delivered.to });
			if (to.kind === "slack") {
				await adapters.slack?.deliver(opened, { asker: asker.name, link }).catch((error: unknown) => {
					console.error(`[${ctx.title}] could not tell the ticket about ${opened.id}'s Slack thread: ${messageOf(error)}`);
				});
			}
			return { id: opened.id, to: opened.to, words: delivered.words };
		},
	};
	const answer: ActionSection<Region, Card> = {
		description: "Answer an ask or a Worker's pending dialog from its row: the common answer object — a select, permission or confirm option by its exact value, a reply by its words, a multi-select by its values, a several-question dialog by one leaf per question, or cancelled. A specifically granted agent may answer a question a Worker put to the person on its board (a core ask: an option's label or words; a several-question ask by one leaf per question, its questionId the question's number) or a dialog kind the owning station permits. The person answers a board question on the board.",
		input: answerInput,
		access: "user",
		delegable: true,
		grantResource: "sessionId",
		run: async (tend, input: AnswerInput, ctx) => {
			const audience = audienceFor(ctx);
			const standing = record.find(input.requestId);
			if (standing !== null && standing.movedTo === null) {
				audience.assertAsk(standing, input);
				const response = responseOf(standing, responseIn(input));
				await settleAndDeliver(record, tend.sessions, standing.id, { by: audience.by, ...response }, now);
				return {};
			}
			const core = coreAskOf(ctx, input.sessionId, standing === null ? input.requestId : standing.movedTo ?? input.requestId);
			if (core !== null) {
				if (audience.core === null) throw new Error("The person answers a question on the session's board.");
				if (input.confirmed !== undefined) throw new Error("A board question has no confirmed: name one of its options by label, or answer in words.");
				await tend.sessions.answerAsk(input.sessionId, { ask: core.id, values: coreValuesOf(core, decodeCommonAnswer(input.answer)), by: audience.core });
				return {};
			}
			if (standing !== null) throw new Error(`The ask "${input.requestId}" moved to its session's board and is not open there.`);
			if (otherwise === undefined) throw new Error(`No ask "${input.requestId}" stands.`);
			audience.assertDialog(ctx, input);
			return otherwise(tend, input, ctx);
		},
	};
	return { ask, answer };
};

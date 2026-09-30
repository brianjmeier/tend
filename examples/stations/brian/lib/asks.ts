// asks.ts — one question with an answer slot: who asked, whom, about what, and
// what came back. Imports the decode vocabulary and a kit type; safe in a view.

import type { ConversationAsk } from "tend/kit";

import { boundedLine, isRecord, isStringArray, isTimestamp, opt } from "./decode";

/** What an ask is about: a subject another station draws a row for (`{kind: "ticket", id: "THE-1"}`). The same shape a session refs. */
export type Ref = { kind: string; id: string; url?: string };

/** Everyone an ask can pass between. `to` takes you, a ticket or a Slack thread here; a session recipient is L7's, and adding it changes no other field. */
export type Party =
	| { kind: "you" }
	| { kind: "session"; id: string }
	/** `comment` is the question as posted, so the ticket's own reply is told from it. */
	| { kind: "ticket"; id: string; comment?: string }
	| { kind: "slack"; channel: string; thread: string };

/** One answer per kind of party, each arm handed its own arm of the union — the one place `to.kind` is read. */
export type ByParty<R> = { readonly [K in Party["kind"]]: (party: Extract<Party, { kind: K }>) => R };

export const ofParty = <R>(table: ByParty<R>) => (party: Party): R => (table[party.kind] as (party: Party) => R)(party);

/** The Slack channel as it is printed: without its `#`. */
export const channelOf = (party: Extract<Party, { kind: "slack" }>): string => party.channel.replace(/^#/, "");

export type AskKind = "text" | "select" | "confirm";
export const ASK_KINDS: readonly AskKind[] = ["text", "select", "confirm"];

export type AskAnswer = {
	by: Party;
	at: string;
	value: string | null;
	confirmed: boolean | null;
	/** When the asking session heard it; null until the mail lands, with the reason beside it while it will not. */
	deliveredAt: string | null;
	deliveryError: string | null;
};

export type Ask = {
	id: string;
	from: Party;
	about: Ref | null;
	to: Party;
	question: string;
	kind: AskKind;
	options: readonly string[];
	askedAt: string;
	answer: AskAnswer | null;
};

export const QUESTION_CHARS = 2000;
export const OPTION_CHARS = 200;
export const OPTIONS_AT_MOST = 12;

export const isOpen = (ask: Ask): boolean => ask.answer === null;
export const isAnswered = (ask: Ask): boolean => ask.answer !== null;
export const isTo = (kind: Party["kind"]) => (ask: Ask): boolean => ask.to.kind === kind;
export const isFromSession = (sessionId: string) => (ask: Ask): boolean => ask.from.kind === "session" && ask.from.id === sessionId;
export const isAbout = (ref: Pick<Ref, "kind" | "id">) => (ask: Ask): boolean => ask.about !== null && ask.about.kind === ref.kind && ask.about.id === ref.id;
export const isUndelivered = (ask: Ask): boolean => ask.answer !== null && ask.answer.deliveredAt === null;

/** The words a landing verb speaks when the person's ask is not a yes: `again` retries the staging, `refused` names what they refused, `fresh` is the new attempt. */
export type LandingWords = { readonly again: string; readonly refused: string; readonly fresh: string };

/** The ask the person confirmed, or the refusal in their words: gone from the record, still open, or refused. */
export const confirmedAsk = (asks: { find(id: string): Ask | null }, askId: string, words: LandingWords): Ask & { answer: AskAnswer } => {
	const ask = asks.find(askId);
	if (ask === null) throw new Error(`Ask "${askId}" is gone from the record; ${words.again} again.`);
	if (ask.answer === null) throw new Error(`Ask "${askId}" is still open: the person has not pressed. End your turn and wait for their mail.`);
	if (ask.answer.by.kind !== "you" || ask.answer.confirmed !== true) throw new Error(`The person refused ${words.refused} (ask ${askId}). Say so and stop; a new attempt is a new ${words.fresh} and a new ask.`);
	return { ...ask, answer: ask.answer };
};

/** The first twelve of a source digest, as the asks and receipts quote it. */
export const shortDigest = (digest: string): string => digest.slice(0, 12);

/** A load's request id from the ask it lands: `<prefix>-<ask id without its prefix or punctuation>`. */
export const requestIdOf = (prefix: string, askId: string): string => `${prefix}-${askId.replace(/^ask:/, "").replace(/[^A-Za-z0-9_-]/g, "")}`;

const ID = /^[a-z0-9][a-z0-9._:-]{0,127}$/i;
const REF_KIND = /^[a-z][a-z0-9-]{0,39}$/;

export const isAskId = (value: unknown): value is string => typeof value === "string" && ID.test(value);

const invalid = (what: string): never => {
	throw new Error(`An ask's ${what} does not read as one.`);
};

export const decodeRef = (value: unknown): Ref => {
	if (!isRecord(value) || typeof value.kind !== "string" || !REF_KIND.test(value.kind) || !boundedLine(value.id, 200)) return invalid("subject");
	if (value.url !== undefined && !boundedLine(value.url, 2048)) return invalid("subject url");
	return { kind: value.kind, id: value.id, ...opt("url", value.url) };
};

export const decodeParty = (value: unknown, what = "party"): Party => {
	if (!isRecord(value)) return invalid(what);
	if (value.kind === "you") return { kind: "you" };
	if (value.kind === "session" && boundedLine(value.id, 200)) return { kind: "session", id: value.id };
	if (value.kind === "ticket" && boundedLine(value.id, 200) && (value.comment === undefined || boundedLine(value.comment, 200))) {
		return { kind: "ticket", id: value.id, ...opt("comment", value.comment) };
	}
	if (value.kind === "slack" && boundedLine(value.channel, 200) && boundedLine(value.thread, 200)) return { kind: "slack", channel: value.channel, thread: value.thread };
	return invalid(what);
};

const decodeAnswer = (value: unknown): AskAnswer | null => {
	if (value === null) return null;
	if (!isRecord(value) || !isTimestamp(value.at)) return invalid("answer");
	if (!(typeof value.value === "string" || value.value === null) || !(typeof value.confirmed === "boolean" || value.confirmed === null)) return invalid("answer");
	if (!(value.deliveredAt === null || isTimestamp(value.deliveredAt)) || !(value.deliveryError === null || typeof value.deliveryError === "string")) return invalid("delivery");
	return { by: decodeParty(value.by, "answerer"), at: value.at, value: value.value, confirmed: value.confirmed, deliveredAt: value.deliveredAt, deliveryError: value.deliveryError };
};

const isAskKind = (value: unknown): value is AskKind => ASK_KINDS.includes(value as AskKind);

export const decodeAsk = (value: unknown): Ask => {
	if (!isRecord(value) || !isAskId(value.id)) return invalid("id");
	if (typeof value.question !== "string" || value.question.trim() === "" || value.question.length > QUESTION_CHARS) return invalid("question");
	if (!isAskKind(value.kind)) return invalid("kind");
	if (!isStringArray(value.options) || value.options.length > OPTIONS_AT_MOST || !value.options.every((option) => boundedLine(option, OPTION_CHARS))) return invalid("options");
	if (!isTimestamp(value.askedAt)) return invalid("time");
	return {
		id: value.id,
		from: decodeParty(value.from, "asker"),
		about: value.about === null || value.about === undefined ? null : decodeRef(value.about),
		to: decodeParty(value.to, "recipient"),
		question: value.question,
		kind: value.kind,
		options: [...value.options],
		askedAt: value.askedAt,
		answer: decodeAnswer(value.answer ?? null),
	};
};

/** A confirm stands on the row as a Yes/No select: the kit's permission shape says Allow · Deny, which reads wrong for "Should I split this?". */
export const CONFIRM_OPTIONS: readonly string[] = ["Yes", "No"];

/** The ask as the row answers it (`AskAnswer`): the record's id is the request an answer names. The record's option is one string, so it is both the exact value an answer names and the label the row prints. */
export const shapeOf = (ask: Pick<Ask, "id" | "kind" | "options">): ConversationAsk => {
	if (ask.kind === "text") return { requestId: ask.id, kind: "text" };
	if (ask.kind === "confirm") return { requestId: ask.id, kind: "select", options: CONFIRM_OPTIONS.map((option) => ({ value: option, label: option })) };
	return { requestId: ask.id, kind: "select", options: ask.options.map((option) => ({ value: option, label: option })) };
};

/** The row's answer, in the daemon's one shape. */
export type Response = { value: string } | { confirmed: boolean };

/** What the row's answer records for this ask: a confirm's Yes/No press becomes `confirmed`, a select's press must be one of its options, and words answer a text ask. */
export const responseOf = (ask: Pick<Ask, "kind" | "options">, response: Response): Pick<AskAnswer, "value" | "confirmed"> => {
	if (ask.kind === "confirm") {
		if ("confirmed" in response) return { value: null, confirmed: response.confirmed };
		if (response.value === "Yes") return { value: null, confirmed: true };
		if (response.value === "No") return { value: null, confirmed: false };
		throw new Error("Answer a confirm with Yes or No.");
	}
	if (!("value" in response)) throw new Error("Answer with words, or one of the options.");
	if (ask.kind === "select" && !ask.options.includes(response.value)) throw new Error(`Answer with one of: ${ask.options.join(", ")}.`);
	return { value: response.value, confirmed: null };
};

/** The answer as words: the option or the reply, Yes or No for a confirm. */
export const answerText = (answer: Pick<AskAnswer, "value" | "confirmed">): string => {
	if (answer.value !== null) return answer.value;
	if (answer.confirmed === true) return "Yes";
	if (answer.confirmed === false) return "No";
	return "";
};

export type AskWords = { text: string; needsYou: boolean };

const waits = (text: string): AskWords => ({ text, needsYou: false });

/** The state word a row wears for an open ask, by whom it asks. Only an ask to you is attention. */
const ASKING = ofParty<AskWords>({
	you: () => ({ text: "Asks you", needsYou: true }),
	session: () => waits("Asked"),
	ticket: (to) => waits(`Asked on ${to.id}`),
	slack: (to) => waits(`Asked #${channelOf(to)}`),
});

export const wordsOf = (ask: Ask): AskWords => (isAnswered(ask) ? waits("Answered") : ASKING(ask.to));

/** The question needing the person stands first when a Worker has also asked
 * elsewhere. Both audiences see that same question; other waits remain
 * visible once it is answered. */
export const openAskFrom = (asks: readonly Ask[], sessionId: string): Ask | null => {
	const standing = asks.filter(isOpen).filter(isFromSession(sessionId)).sort(byAsking);
	return standing.find(isTo("you")) ?? standing[0] ?? null;
};

export const byAsking = (left: Ask, right: Ask): number => left.askedAt.localeCompare(right.askedAt) || left.id.localeCompare(right.id);

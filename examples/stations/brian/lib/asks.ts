
import type { SessionAsk } from "tend";
import type { ConversationAsk } from "tend/kit";

import { boundedLine, isRecord, isStringArray, isTimestamp, opt } from "./decode";

export type Ref = { kind: string; id: string; url?: string };

export type Party =
	| { kind: "you" }
	| { kind: "session"; id: string }
	| { kind: "ticket"; id: string; comment?: string }
	| { kind: "slack"; channel: string; thread: string };

export type ByParty<R> = { readonly [K in Party["kind"]]: (party: Extract<Party, { kind: K }>) => R };

export const ofParty = <R>(table: ByParty<R>) => (party: Party): R => (table[party.kind] as (party: Party) => R)(party);

export const channelOf = (party: Extract<Party, { kind: "slack" }>): string => party.channel.replace(/^#/, "");

export type AskKind = "text" | "select" | "confirm";
export const ASK_KINDS: readonly AskKind[] = ["text", "select", "confirm"];

export type AskAnswer = {
	by: Party;
	at: string;
	value: string | null;
	confirmed: boolean | null;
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
	movedTo: string | null;
};

export const QUESTION_CHARS = 2000;
export const OPTION_CHARS = 200;
export const OPTIONS_AT_MOST = 12;

export const isOpen = (ask: Ask): boolean => ask.answer === null && ask.movedTo === null;
export const isAnswered = (ask: Ask): boolean => ask.answer !== null;
export const isTo = (kind: Party["kind"]) => (ask: Ask): boolean => ask.to.kind === kind;
export const isFromSession = (sessionId: string) => (ask: Ask): boolean => ask.from.kind === "session" && ask.from.id === sessionId;
export const isAbout = (ref: Pick<Ref, "kind" | "id">) => (ask: Ask): boolean => ask.about !== null && ask.about.kind === ref.kind && ask.about.id === ref.id;
export const isUndelivered = (ask: Ask): boolean => ask.answer !== null && ask.answer.deliveredAt === null;

export type LandingWords = { readonly again: string; readonly refused: string; readonly fresh: string };

export const CONFIRMED_ANSWER = "Yes";

export const ASKS_SHAPE = "tend-asks";

const NO_ASKS: readonly SessionAsk[] = [];

/** The questions a session holds on its board; none when it is not on the board. */
export const boardAsksOn = (sessions: readonly { readonly id: string; readonly asks: readonly SessionAsk[] }[], sessionId: string): readonly SessionAsk[] => {
	const held = sessions.find((session) => session.id === sessionId);
	return held === undefined ? NO_ASKS : held.asks;
};

export const confirmedAsk = (asks: readonly SessionAsk[], stationId: string, askId: string, words: LandingWords): SessionAsk & { answer: NonNullable<SessionAsk["answer"]> } => {
	const ask = asks.find((candidate) => candidate.id === askId);
	if (ask === undefined) throw new Error(`Ask "${askId}" is gone from the board; ${words.again} again.`);
	if (ask.raisedBy.kind !== "station" || ask.raisedBy.stationId !== stationId) throw new Error(`Ask "${askId}" was not raised by ${stationId}.`);
	if (ask.answer === null) throw new Error(`Ask "${askId}" is still open: the person has not pressed. End your turn and wait for their mail.`);
	if (ask.answer.by.kind !== "person" || ask.answer.values[0] !== CONFIRMED_ANSWER) throw new Error(`The person refused ${words.refused} (ask ${askId}). Say so and stop; a new attempt is a new ${words.fresh} and a new ask.`);
	return { ...ask, answer: ask.answer };
};

export const shortDigest = (digest: string): string => digest.slice(0, 12);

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

const movedOf = (value: unknown, version: number): string | null => {
	if (version === 1 || value === null) return null;
	return isAskId(value) ? value : invalid("moved mark");
};

export const decodeAsk = (value: unknown, version: number): Ask => {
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
		movedTo: movedOf(value.movedTo, version),
	};
};

export const CONFIRM_OPTIONS: readonly string[] = ["Yes", "No"];

export const shapeOf = (ask: Pick<Ask, "id" | "kind" | "options">): ConversationAsk => {
	if (ask.kind === "text") return { requestId: ask.id, kind: "text" };
	if (ask.kind === "confirm") return { requestId: ask.id, kind: "select", options: CONFIRM_OPTIONS.map((option) => ({ value: option, label: option })) };
	return { requestId: ask.id, kind: "select", options: ask.options.map((option) => ({ value: option, label: option })) };
};

export type Response = { value: string } | { confirmed: boolean };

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

export const answerText = (answer: Pick<AskAnswer, "value" | "confirmed">): string => {
	if (answer.value !== null) return answer.value;
	if (answer.confirmed === true) return "Yes";
	if (answer.confirmed === false) return "No";
	return "";
};

export type AskWords = { text: string; needsYou: boolean };

const waits = (text: string): AskWords => ({ text, needsYou: false });

const ASKING = ofParty<AskWords>({
	you: () => ({ text: "Asks you", needsYou: true }),
	session: () => waits("Asked"),
	ticket: (to) => waits(`Asked on ${to.id}`),
	slack: (to) => waits(`Asked #${channelOf(to)}`),
});

export const wordsOf = (ask: Ask): AskWords => (isAnswered(ask) ? waits("Answered") : ASKING(ask.to));

export const openAskFrom = (asks: readonly Ask[], sessionId: string): Ask | null =>
	asks.filter(isOpen).filter(isFromSession(sessionId)).filter((ask) => !isTo("you")(ask)).sort(byAsking)[0] ?? null;

export const byAsking = (left: Ask, right: Ask): number => left.askedAt.localeCompare(right.askedAt) || left.id.localeCompare(right.id);

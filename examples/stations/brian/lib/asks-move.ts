import type { SessionAsk, SessionAskRequest, StationProps } from "tend";

import { CONFIRM_OPTIONS, isFromSession, type Ask } from "./asks";
import type { AsksRecord } from "./asks-record";

const QUESTION_CHARS = 600;
const REASON_CHARS = 600;
const OPTIONS_AT_MOST = 6;
const LABEL_CHARS = 80;
const NO_OUTCOME = "Moved without a stated outcome.";

const clipped = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

const possessive = (title: string): string => (title.endsWith("s") ? `${title}'` : `${title}'s`);

export const movedWords = (title: string): string => `Moved from ${possessive(title)} earlier question.`;

const choicesOf = (ask: Ask): readonly string[] => {
	if (ask.kind === "confirm") return CONFIRM_OPTIONS;
	if (ask.kind === "select") return ask.options;
	return [];
};

const leftOut = (choices: readonly string[]): string => (choices.length > OPTIONS_AT_MOST ? ` Further options: ${choices.slice(OPTIONS_AT_MOST).join("; ")}.` : "");

const overflow = (ask: Ask): string => (ask.question.length > QUESTION_CHARS ? ` The question went on: ${ask.question.slice(QUESTION_CHARS - 1)}` : "");

export const coreAskOf = (ask: Ask, title: string): SessionAskRequest => {
	const choices = choicesOf(ask);
	return {
		context: clipped(`${movedWords(title)}${overflow(ask)}${leftOut(choices)}`, REASON_CHARS),
		questions: [{
			question: clipped(ask.question, QUESTION_CHARS),
			options: choices.slice(0, OPTIONS_AT_MOST).map((label) => ({ label: clipped(label, LABEL_CHARS), consequence: NO_OUTCOME })),
		}],
		waits: true,
	};
};

export type MovedAsk = { readonly from: string; readonly to: string };

type Raise = (sessionId: string, request: SessionAskRequest) => Promise<SessionAsk>;

const standingMove = (session: StationProps["sessions"][number], request: SessionAskRequest, station: string, askedAt: string): SessionAsk | undefined =>
	session.asks.find((candidate) =>
		candidate.raisedBy.kind === "station" && candidate.raisedBy.stationId === station &&
		(candidate.answer === null || candidate.askedAt >= askedAt) &&
		candidate.context === request.context && candidate.questions[0]?.question === request.questions[0]?.question);

export const moveOpenAsks = async (world: {
	readonly record: AsksRecord;
	readonly sessions: StationProps["sessions"];
	readonly raise: Raise;
	readonly station: string;
	readonly title: string;
	readonly requestFor: (ask: Ask) => Promise<SessionAskRequest | null>;
}): Promise<readonly MovedAsk[]> => {
	const moved: MovedAsk[] = [];
	for (const ask of world.record.openTo("you")) {
		const session = world.sessions.find((candidate) => isFromSession(candidate.id)(ask));
		if (session !== undefined) {
			const request = (await world.requestFor(ask)) ?? coreAskOf(ask, world.title);
			const core = standingMove(session, request, world.station, ask.askedAt) ?? await world.raise(session.id, request);
			world.record.moved(ask.id, core.id);
			moved.push({ from: ask.id, to: core.id });
		}
	}
	return moved;
};

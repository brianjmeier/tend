import type { SessionAsk, SessionAskRequest, StationProps } from "tend";

import { CONFIRM_OPTIONS, isFromSession, type Ask } from "./asks";
import type { AsksRecord } from "./asks-record";

const QUESTION_CHARS = 600;
const OPTIONS_AT_MOST = 6;
const LABEL_CHARS = 80;

const clipped = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

export const movedWords = (station: string): string => `Moved from ${station}'s earlier question.`;

const optionsOf = (ask: Ask): readonly string[] => (ask.kind === "confirm" ? CONFIRM_OPTIONS : ask.kind === "select" ? ask.options : []);

export const coreAskOf = (ask: Ask, station: string): SessionAskRequest => ({
	context: movedWords(station),
	questions: [{
		question: clipped(ask.question, QUESTION_CHARS),
		options: optionsOf(ask).slice(0, OPTIONS_AT_MOST).map((label) => ({ label: clipped(label, LABEL_CHARS), consequence: clipped(label, LABEL_CHARS) })),
	}],
	waits: true,
});

export type MovedAsk = { readonly from: string; readonly to: string };

type Raise = (sessionId: string, request: SessionAskRequest) => Promise<SessionAsk>;

const standingMove = (session: StationProps["sessions"][number], request: SessionAskRequest, station: string): SessionAsk | undefined =>
	session.asks.find((candidate) =>
		candidate.raisedBy.kind === "station" && candidate.raisedBy.stationId === station && candidate.answer === null &&
		candidate.context === request.context && candidate.questions[0]?.question === request.questions[0]?.question);

export const moveOpenAsks = async (world: {
	readonly record: AsksRecord;
	readonly sessions: StationProps["sessions"];
	readonly raise: Raise;
	readonly station: string;
	readonly title: string;
}): Promise<readonly MovedAsk[]> => {
	const moved: MovedAsk[] = [];
	for (const ask of world.record.openTo("you")) {
		const session = world.sessions.find((candidate) => isFromSession(candidate.id)(ask));
		if (session !== undefined) {
			const request = coreAskOf(ask, world.title);
			const core = standingMove(session, request, world.station) ?? await world.raise(session.id, request);
			world.record.moved(ask.id, core.id);
			moved.push({ from: ask.id, to: core.id });
		}
	}
	return moved;
};

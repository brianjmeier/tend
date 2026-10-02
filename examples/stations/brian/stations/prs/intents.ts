// intents.ts — how a press on a PR shows before the daemon answers: Fix and Review queue the row as Pending, Stop says stopping, the Draft switch flips, a choice on the call — Push, Post, Send, Discard, an answer — takes the call off at once; the snapshot settles each and a refusal rolls it back (tend/kit useIntents). Imports view.

import { untilAnswered, type Projection } from "tend/kit";

import type { Choice, Row } from "./view";

export const rowKey = (row: Row): string => String(row.number);

const outcomeOf = (row: Row) => JSON.stringify([row.question, row.draft]);
const hasStartedSince = (row: Row, asked: Row) =>
	row.session?.running === true && (asked.session?.running !== true || row.session.startedAt !== asked.session.startedAt);
const isRefusedSince = (row: Row, asked: Row) => row.actionError !== null && row.actionError !== asked.actionError;

/** Fix or Review where the lane would take the press: Pending at once, until the daemon records the press, a worker starts, the outcome moves or the row carries a new refusal. */
const launch = (asked: Row, kind: "fix" | "review"): Projection<Row> => ({
	subject: rowKey(asked),
	project: (row) => ({ ...row, plate: "working", pending: kind, actionError: null, press: null, headline: `Pending ${kind}`, headlineTone: "none" }),
	isSettled: (row, isAnswered) => {
		if (row === undefined) return isAnswered;
		return row.pending === kind || hasStartedSince(row, asked) || (isAnswered && outcomeOf(row) !== outcomeOf(asked)) || isRefusedSince(row, asked);
	},
});

/** Stop: stopping at once, until the daemon draws the turn ending or nothing left to stop. */
const stopping = (asked: Row): Projection<Row> => ({
	subject: rowKey(asked),
	project: (row) => ({ ...row, plate: "working", pending: null, isStopping: true, press: null, headline: "stopping", headlineTone: "none" }),
	isSettled: (row, isAnswered) => {
		if (row === undefined) return isAnswered;
		return row.isStopping || (row.session?.running !== true && row.pending === null);
	},
});

const callOf = (row: Row) => JSON.stringify(row.decision);

/** A choice on the call: the call leaves at once and the row says what the choice is doing, until the daemon draws another call or none, or the row carries a new refusal. */
const decided = (asked: Row, doing: string): Projection<Row> => ({
	subject: rowKey(asked),
	project: (row) => ({ ...row, plate: "working", decision: null, held: null, question: null, reviewOnDesk: row.held?.side === "review" ? null : row.reviewOnDesk, actionError: null, press: null, headline: doing, headlineTone: "none", headlineGate: null }),
	isSettled: (row, isAnswered) => {
		if (row === undefined) return isAnswered;
		return callOf(row) !== callOf(asked) || isRefusedSince(row, asked);
	},
});

const choiceOf = (asked: Row, action: string, input: object): Choice | undefined =>
	(asked.decision === null ? [] : asked.decision.choices).find((choice) => choice.act !== null && choice.act.verb.action === action && JSON.stringify(choice.act.verb.input) === JSON.stringify(input));

/** The Draft switch flips on the press (PR lane density, 2026-09-14) and stays flipped until GitHub agrees. */
const drafted = (asked: Row, draft: boolean): Projection<Row> => ({
	subject: rowKey(asked),
	project: (row) => ({ ...row, isDraft: draft }),
	isSettled: (row) => row === undefined || row.isDraft === draft,
});

/** How a press shows before the daemon answers it; a press that changes nothing the row shows is busy until answered. */
export const projectionOf = (rows: readonly Row[]) => (action: string, input: object): Projection<Row> => {
	const asked = rows.find((row) => row.number === (input as { pr?: number }).pr);
	if (asked === undefined) return untilAnswered();
	if ((action === "fix" || action === "review") && asked.whyNot[action].length === 0) return launch(asked, action);
	if (action === "set-draft") return drafted(asked, (input as { draft: boolean }).draft);
	if (action === "stop") return stopping(asked);
	if (action === "answer" && asked.question !== null) return decided(asked, `Answering “${(input as { text: string }).text}”`);
	const choice = choiceOf(asked, action, input);
	if (choice !== undefined && choice.act !== null) return decided(asked, choice.act.doing);
	return untilAnswered();
};

/** A press the daemon already holds pending stands as Working with no lead: the worker is coming. */
export const asDrawn = (rows: readonly Row[]): Row[] => rows.map((row) => (row.pending ? { ...row, plate: "working", press: null } : row));

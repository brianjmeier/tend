
import { untilAnswered, type Projection } from "tend/kit";

import { placed } from "./view-presentation";
import type { Choice, Row } from "./view";

export const rowKey = (row: Row): string => String(row.number);

const outcomeOf = (row: Row) => JSON.stringify([row.question, row.draft]);
const hasStartedSince = (row: Row, asked: Row) =>
	row.session?.running === true && (asked.session?.running !== true || row.session.startedAt !== asked.session.startedAt);
const isRefusedSince = (row: Row, asked: Row) => row.actionError !== null && row.actionError !== asked.actionError;

const launch = (asked: Row, kind: "fix" | "review"): Projection<Row> => ({
	subject: rowKey(asked),
	project: (row) => ({ ...row, ...placed("working", "working"), pending: kind, actionError: null, press: null, headline: `Pending ${kind}`, headlineTone: "none" }),
	isSettled: (row, isAnswered) => {
		if (row === undefined) return isAnswered;
		return row.pending === kind || hasStartedSince(row, asked) || (isAnswered && outcomeOf(row) !== outcomeOf(asked)) || isRefusedSince(row, asked);
	},
});

const stopping = (asked: Row): Projection<Row> => ({
	subject: rowKey(asked),
	project: (row) => ({ ...row, ...placed("working", "working"), pending: null, isStopping: true, press: null, headline: "stopping", headlineTone: "none" }),
	isSettled: (row, isAnswered) => {
		if (row === undefined) return isAnswered;
		return row.isStopping || (row.session?.running !== true && row.pending === null);
	},
});

const callOf = (row: Row) => JSON.stringify(row.decision);

const decided = (asked: Row, doing: string): Projection<Row> => ({
	subject: rowKey(asked),
	project: (row) => ({ ...row, ...placed("working", "working"), decision: null, held: null, question: null, reviewOnDesk: row.held?.side === "review" ? null : row.reviewOnDesk, actionError: null, press: null, headline: doing, headlineTone: "none", headlineGate: null }),
	isSettled: (row, isAnswered) => {
		if (row === undefined) return isAnswered;
		return callOf(row) !== callOf(asked) || isRefusedSince(row, asked);
	},
});

const choiceOf = (asked: Row, action: string, input: object): Choice | undefined =>
	(asked.decision === null ? [] : asked.decision.choices).find((choice) => choice.act !== null && choice.act.verb.action === action && JSON.stringify(choice.act.verb.input) === JSON.stringify(input));

const drafted = (asked: Row, draft: boolean): Projection<Row> => ({
	subject: rowKey(asked),
	project: (row) => ({ ...row, isDraft: draft }),
	isSettled: (row) => row === undefined || row.isDraft === draft,
});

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

export const asDrawn = (rows: readonly Row[]): Row[] => rows.map((row) => (row.pending ? { ...row, ...placed("working", "working"), press: null } : row));

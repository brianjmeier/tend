
import { controlKey, untilAnswered, type Projection } from "tend/kit";

import { placed } from "./view-presentation";
import type { Choice, Gate, Row } from "./view";

export const rowKey = (row: Row): string => String(row.number);

const CONTROL_OF: Readonly<Record<string, string>> = { unmute: "mute" };
export const controlOf = (action: string, pr: number): string => controlKey(CONTROL_OF[action] ?? action, String(pr));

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

const AUTO_MERGE_ON: ReadonlySet<string> = new Set(["in the merge queue", "auto merge on"]);
const landFactsOf = (row: Pick<Row, "gates">): readonly string[] => row.gates.find((gate) => gate.id === "land")?.facts ?? [];
export const isAutoMergeOn = (row: Pick<Row, "gates">): boolean => landFactsOf(row).some((fact) => AUTO_MERGE_ON.has(fact));
const isQueueSaying = (row: Row): boolean => landFactsOf(row).some((fact) => fact === "in the merge queue" || fact.startsWith("dropped from the merge queue"));
const landGate = (on: boolean): Gate => (on ? { id: "land", tone: "ok", facts: ["auto merge on"] } : { id: "land", tone: "none", facts: ["auto merge off"] });

const settledBy = (asked: Row, isConfirmed: (row: Row, isAnswered: boolean) => boolean) => (row: Row | undefined, isAnswered: boolean): boolean =>
	row === undefined || isRefusedSince(row, asked) || isConfirmed(row, isAnswered);

const saying = (headline: string) => ({ press: null, headline, headlineTone: "none" as const, headlineGate: null });

const autoMerging = (asked: Row, on: boolean): Projection<Row> => ({
	subject: rowKey(asked),
	project: (row) => {
		const gates = row.gates.map((gate) => (gate.id === "land" ? landGate(on) : gate));
		if (!on || row.press !== "autoMerge") return { ...row, gates };
		return { ...row, gates, ...placed(row.plate, "working"), press: null, headline: "auto merge on", headlineTone: "ok", headlineGate: "land" };
	},
	isSettled: settledBy(asked, (row, isAnswered) => isAutoMergeOn(row) === on || (isAnswered && isQueueSaying(row))),
});

const reviewOf = (row: Row) => JSON.stringify(row.reviewOnDesk);

const reviewLeaving = (asked: Row, doing: string, isWork: boolean): Projection<Row> => ({
	subject: rowKey(asked),
	project: (row) => ({ ...row, ...(isWork ? placed("working", "working") : {}), reviewOnDesk: null, ...saying(doing) }),
	isSettled: settledBy(asked, (row, isAnswered) => reviewOf(row) !== reviewOf(asked) || (isAnswered && asked.draft === null)),
});

const muting = (asked: Row): Projection<Row> => ({
	subject: rowKey(asked),
	project: (row) => ({ ...row, ...placed("muted", "resting"), laterGroup: null, isMuted: true, ...saying("muted"), press: "unmute" }),
	isSettled: settledBy(asked, (row) => row.isMuted),
});

const unmuting = (asked: Row): Projection<Row> => ({
	subject: rowKey(asked),
	project: (row) => ({ ...row, isMuted: false, ...saying("unmuting") }),
	isSettled: settledBy(asked, (row) => !row.isMuted),
});

const sendingToWorkers = (asked: Row, sessionId: string): Projection<Row> => ({
	subject: rowKey(asked),
	project: (row) => ({ ...row, canSendToWorkers: false, departure: { sessionId, by: "person", reason: null, left: false } }),
	isSettled: settledBy(asked, (row) => row.departure?.sessionId === sessionId || !row.canSendToWorkers),
});

const closing = (asked: Row): Projection<Row> => ({
	subject: rowKey(asked),
	project: (row) => ({ ...row, ...saying("closing") }),
	isSettled: settledBy(asked, () => false),
});

const rewriting = (asked: Row, doing: string): Projection<Row> => ({
  subject: rowKey(asked),
  project: (row) => ({ ...row, ...placed(row.plate, "working"), ...saying(doing) }),
  isSettled: settledBy(asked, (row, isAnswered) => isAnswered || row.head !== asked.head || row.pending === "fix"),
})

const verifying = (asked: Row): Projection<Row> => ({
	subject: rowKey(asked),
	project: (row) => ({ ...row, ...saying("verifying the outcome") }),
	isSettled: settledBy(asked, (row) => !row.canVerifyOutcome),
});

const onlyFor = (asked: Row): Readonly<Record<string, (input: object) => Projection<Row>>> => ({
	"auto-merge": (input) => autoMerging(asked, (input as { on: boolean }).on),
	post: () => reviewLeaving(asked, "Posting the review", true),
	"send-review": () => reviewLeaving(asked, "Sending to the worker", true),
	discard: () => reviewLeaving(asked, "Discarding the draft", false),
	mute: () => muting(asked),
	unmute: () => unmuting(asked),
	"to-workers": () => (asked.session === null ? untilAnswered() : sendingToWorkers(asked, asked.session.id)),
	close: () => closing(asked),
	rebase: () => rewriting(asked, `rebasing onto ${asked.base}`),
	squash: () => rewriting(asked, "squashing to one commit"),
	reconcile: () => verifying(asked),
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
	const only = onlyFor(asked)[action];
	return only === undefined ? untilAnswered() : only(input);
};

export const asDrawn = (rows: readonly Row[]): Row[] => rows.map((row) => (row.pending ? { ...row, ...placed("working", "working"), press: null } : row));

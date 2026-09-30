// report.ts — a worker's report as the action reads it: born in the shape the lane settles, or refused in its own sentence and said on the row. Imports memory, store.

import type { InferActionInput } from "tend";

import type { Report, Verdict } from "./memory";
import type { Store } from "./store";

export const reportInput = {
	kind: { type: "string", enum: ["pushed", "ready", "reviewed", "question", "nothing", "failed"], description: "pushed (the fix is pushed; head, summary, why), ready (the fix is committed and held for a person's eyes, not pushed; summary, why), reviewed (a verdict with findings; land says whether it is posted as filed or held as a draft, why says why), question (only a person can decide), nothing (nothing to do at this head), failed." },
	head: { type: "string", optional: true, description: "The full 40-hex SHA you pushed or reviewed. Required for pushed and reviewed." },
	summary: { type: "string", optional: true, description: "What you did, or the review body." },
	verdict: { type: "string", enum: ["APPROVE", "REQUEST_CHANGES"], optional: true, description: "Required for reviewed." },
	findings: { type: "array", items: "string", optional: true, description: "One line per finding; [] when none. Reviewed only." },
	simplification: { type: "string", optional: true, description: "Required for a self-review: what Claude Code simplified, what the reviewer kept or discarded, or that usage ran out and the pass was skipped. Delivered to the author." },
	land: { type: "boolean", optional: true, description: "Reviewed only: true lands it — a review of someone else's PR is posted as filed; a self-review of a draft marks it ready and posts nothing. False holds it as a draft on the desk. Required for reviewed." },
	why: { type: "string", optional: true, description: "One specific sentence on why the work landed or held — the fact, not the category. Required for pushed, ready and reviewed." },
	question: { type: "string", optional: true, description: "Required for question: one concrete question." },
	reason: { type: "string", optional: true, description: "Required for nothing and failed." },
} as const;

/** A report filed in a shape the action cannot read: `why` is the row's word for it, the message the worker's. */
export class ReportRefused extends Error {
	constructor(readonly why: string) { super(`The report ${why}.`); }
}
const required = (value: string | undefined, field: string): string => {
	if (value === undefined || value === "") throw new ReportRefused(`needs \`${field}\``);
	return value;
};
const requiredFlag = (value: boolean | undefined, field: string): boolean => {
	if (value === undefined) throw new ReportRefused(`needs \`${field}\``);
	return value;
};

export const reportOf = (input: InferActionInput<typeof reportInput>): Report => {
	switch (input.kind) {
		case "pushed": return { kind: "pushed", head: required(input.head, "head"), summary: input.summary ?? "", why: required(input.why, "why") };
		case "ready": return { kind: "ready", summary: input.summary ?? "", why: required(input.why, "why") };
		case "reviewed": return { kind: "reviewed", head: required(input.head, "head"), summary: input.summary ?? "", verdict: required(input.verdict, "verdict") as Verdict, findings: input.findings ?? [], land: requiredFlag(input.land, "land"), why: required(input.why, "why"), ...(input.simplification?.trim() ? { simplification: input.simplification.trim() } : {}) };
		case "question": return { kind: "question", question: required(input.question, "question") };
		case "nothing": return { kind: "nothing", reason: input.reason ?? "" };
		case "failed": return { kind: "failed", reason: input.reason ?? "" };
	}
};

/** The report as the lane settles it — or, where its shape cannot be read, the refusal written onto the PR's row before the worker hears it: a `failed` row in the daemon's Inbox feed, which nothing drew, was the only trace, and the worker's word went unread. */
export const reportOnto = async (standing: { actions: Pick<Store["actions"], "refuse"> }, pr: number, input: InferActionInput<typeof reportInput>, requiresSimplification = false): Promise<Report> => {
	try {
		const report = reportOf(input);
		if (requiresSimplification && report.kind === "reviewed" && report.simplification === undefined) throw new ReportRefused("needs `simplification`");
		return report;
	}
	catch (error) {
		if (!(error instanceof ReportRefused)) throw error;
		await standing.actions.refuse(pr, error.why);
		throw error;
	}
};

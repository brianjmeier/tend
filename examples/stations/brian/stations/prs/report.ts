
import type { InferActionInput } from "tend";

import { HELD_FOR_NAMES, type HeldFor } from "./lib/landing-judgment";
import type { ReportIdentity } from "./lib/lanes/bridge";
import { OPTION_PRESSES, type LaneName, type OptionPress, type Armed, type PullRequest, type QuestionOption, type Report, type Verdict } from "./memory";
import type { Store } from "./store";

export const reportInput = {
	kind: { type: "string", enum: ["pushed", "ready", "reviewed", "question", "nothing", "failed"], description: "pushed (the fix is pushed; head, summary, why), ready (the fix is committed and held for a person's eyes, not pushed; summary, why, heldFor), reviewed (a verdict with findings; land says whether it is posted as filed or held as a draft, why says why, heldFor names what held it), question (only a person can decide; options offers up to 3 choices, each saying its words to you or running one of Tend's presses), nothing (nothing to do at this head), failed." },
	assignmentId: { type: "string", optional: true, description: "The assignment ID given in your brief. Required for work started after migration; keep the same ID when filing pushed after ready." },
	phase: { type: "string", enum: ["initial", "continuation"], optional: true, description: "Use continuation when reporting again after a person pressed Push or when revising a held review at the same head; keep the original assignment ID." },
	head: { type: "string", optional: true, description: "The full 40-hex SHA you pushed, prepared or reviewed. Required for pushed, ready (the local commit you prepared and did not push) and reviewed; on a question, the commit or review a `push`, `approve` or `request-changes` option acts on." },
	summary: { type: "string", optional: true, description: "What you did, or the review body." },
	verdict: { type: "string", enum: ["APPROVE", "REQUEST_CHANGES"], optional: true, description: "Required for reviewed, and for a question with an `approve` or `request-changes` option: the verdict you lean to." },
	findings: { type: "array", items: "string", optional: true, description: "One line per finding; [] when none. Reviewed only." },
	simplification: { type: "string", optional: true, description: "Required for a self-review: what Claude Code simplified, what the reviewer kept or discarded, or that usage ran out and the pass was skipped. Delivered to the author." },
	land: { type: "boolean", optional: true, description: "Reviewed only: true lands it — a review of someone else's PR is posted as filed; a self-review of a draft marks it ready and posts nothing. False holds it as a draft on the desk. Required for reviewed." },
	why: { type: "string", optional: true, description: "One specific sentence on why the work landed or held — the fact, not the category. Required for pushed, ready and reviewed." },
	heldFor: { type: "array", items: { type: "string", enum: HELD_FOR_NAMES }, optional: true, description: "The landing criteria the hold is for, one or more. Required for ready, and for reviewed with land false." },
	question: { type: "string", optional: true, description: "Required for question: one concrete question." },
	options: {
		type: "array",
		items: {
			type: "object",
			properties: {
				label: "string",
				consequence: "string",
				press: { type: "string", enum: ["say", ...OPTION_PRESSES], description: "What picking it does. say: its label reaches you as the person's answer and you resume. push (fixer): Tend pushes the commit at `head` without waking you. approve, request-changes (reviewer): Tend posts the review at `head` with that verdict, your `summary` and `findings`, without waking you. mark-ready, convert-to-draft: Tend changes the person's PR without waking you. guided (fixer): a fresh session on a cheaper model carries out this option's `guidance` in your checkout, without waking you." },
				guidance: { type: "string", optional: true, description: "Required for a guided option, and only for one: the exact steps that carry the pick out — commands, files, what to check, what to file — written for a cheaper model that knows none of what you know." },
			},
		},
		optional: true,
		description: "Question only, up to 3: the choices a person can pick with one click, each a short label, what picking it does, and its press.",
	},
	reason: { type: "string", optional: true, description: "Required for nothing and failed." },
} as const;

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
const requiredHeldFor = (value: readonly HeldFor[] | undefined): HeldFor[] => {
	if (value === undefined || value.length === 0) throw new ReportRefused("needs `heldFor`");
	return [...new Set(value)];
};
const heldForOf = (land: boolean, value: readonly HeldFor[] | undefined): HeldFor[] => (land ? [] : requiredHeldFor(value));

const QUESTION_OPTIONS_AT_MOST = 3;
type OptionInput = { label: string; consequence: string; press: "say" | OptionPress; guidance?: string };
const guidanceOf = (option: OptionInput): string | null => {
	const guidance = option.guidance?.trim() ?? "";
	if (option.press === "guided" && guidance === "") throw new ReportRefused(`offers the guided option “${option.label.trim()}” without its \`guidance\``);
	if (option.press !== "guided" && guidance !== "") throw new ReportRefused(`gives \`guidance\` to “${option.label.trim()}”, which is not a guided option`);
	return option.press === "guided" ? guidance : null;
};
const optionsOf = (value: readonly OptionInput[] | undefined): QuestionOption[] => {
	const options = (value ?? []).map((option) => ({ label: option.label.trim(), consequence: option.consequence.trim(), press: option.press === "say" ? null : option.press, guidance: guidanceOf(option) }));
	if (options.length > QUESTION_OPTIONS_AT_MOST) throw new ReportRefused(`offers more than ${QUESTION_OPTIONS_AT_MOST} \`options\``);
	if (options.some((option) => option.label === "")) throw new ReportRefused("names an option without its `label`");
	return options;
};

const REVIEW_PRESSES: readonly string[] = ["approve", "request-changes"];
const preparedOf = (input: InferActionInput<typeof reportInput>, options: readonly QuestionOption[], lane: LaneName | null): Armed => {
	const presses = options.map((option) => option.press);
	if (presses.includes("guided") && lane !== "fix") throw new ReportRefused("offers a guided option, which only a fixer's question carries");
	if (presses.includes("push")) {
		if (lane !== "fix") throw new ReportRefused("offers `push`, which only a fixer's question carries");
		return { kind: "commit", head: required(input.head, "head") };
	}
	if (presses.some((press) => press !== null && REVIEW_PRESSES.includes(press))) {
		if (lane !== "review") throw new ReportRefused("offers `approve` or `request-changes`, which only a reviewer's question on someone else's PR carries");
		return { kind: "review", head: required(input.head, "head"), summary: input.summary ?? "", verdict: required(input.verdict, "verdict") as Verdict, findings: input.findings ?? [] };
	}
	return { kind: "nothing" };
};

export const reportOf = (input: InferActionInput<typeof reportInput>, lane: LaneName | null): Report => {
	const identity = { ...(input.assignmentId === undefined ? {} : { assignmentId: required(input.assignmentId, "assignmentId") }), ...(input.phase === undefined ? {} : { phase: input.phase }) };
	const isSelfReview = lane === "self-review";
	switch (input.kind) {
		case "pushed": return { ...identity, kind: "pushed", head: required(input.head, "head"), summary: input.summary ?? "", why: required(input.why, "why") };
		case "ready": return { ...identity, kind: "ready", head: required(input.head, "head"), summary: input.summary ?? "", why: required(input.why, "why"), heldFor: requiredHeldFor(input.heldFor) };
		case "reviewed": {
			const land = requiredFlag(input.land, "land");
			return { ...identity, kind: "reviewed", head: required(input.head, "head"), summary: input.summary ?? "", verdict: required(input.verdict, "verdict") as Verdict, findings: input.findings ?? [], land, why: required(input.why, "why"), heldFor: isSelfReview ? [] : heldForOf(land, input.heldFor), ...(input.simplification?.trim() ? { simplification: input.simplification.trim() } : {}) };
		}
		case "question": {
			const options = optionsOf(input.options);
			return { ...identity, kind: "question", question: required(input.question, "question"), options, prepared: preparedOf(input, options, lane) };
		}
		case "nothing": return { ...identity, kind: "nothing", reason: input.reason ?? "" };
		case "failed": return { ...identity, kind: "failed", reason: input.reason ?? "" };
	}
};

export const reportRefusalOf = (pr: PullRequest, lane: LaneName, report: Report): string | null => {
	if (report.kind === "pushed" || report.kind === "ready") return lane === "fix" ? null : `cannot file ${report.kind} from the ${lane} assignment`;
	if (report.kind !== "reviewed") return null;
	if (lane !== "review" && lane !== "self-review") return `cannot file reviewed from the ${lane} assignment`;
	if (lane === "review" && report.land && pr.memory.draft !== null) {
		const held = pr.memory.heldBindings.review;
		const binding = pr.memory.bindings.review;
		const heldAssignment = report.assignmentId !== undefined && (held?.assignmentId === report.assignmentId || (binding?.assignmentId === report.assignmentId && binding.phase === "drafted"));
		if (pr.memory.draft.head === report.head || heldAssignment) return "cannot publish a held review; only the person's Post can publish it";
	}
	return null;
};

export const reportIdentityOf = (report: Report): ReportIdentity => report.assignmentId === undefined
	? { kind: "missing" }
	: { kind: "assigned", assignmentId: report.assignmentId, phase: report.phase ?? (report.kind === "pushed" ? "either" : "initial") };

export const reportOnto = async (standing: { actions: Pick<Store["actions"], "refuse"> }, pr: number, input: InferActionInput<typeof reportInput>, lane: LaneName | null, canGuide: boolean): Promise<Report> => {
	try {
		const report = reportOf(input, lane);
		if (!canGuide && report.kind === "question" && report.options.some((option) => option.press === "guided")) throw new ReportRefused("offers a guided option, but no guided model is set (`guidedModel` in the workflow settings); offer it as `say`");
		if (lane === "self-review" && report.kind === "reviewed" && report.simplification === undefined) throw new ReportRefused("needs `simplification`");
		return report;
	}
	catch (error) {
		if (!(error instanceof ReportRefused)) throw error;
		await standing.actions.refuse(pr, error.why);
		throw error;
	}
};

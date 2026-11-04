
import type { InferActionInput } from "tend";

import { CONSEQUENCE_CHARS, LABEL_CHARS, QUESTION_CHARS } from "./ask-shape";
import { clip } from "../text";
import { HELD_FOR_NAMES, type HeldFor } from "../landing-judgment";
import type { ReportIdentity, Staleness } from "../lanes/bridge";
import { HELD_SECTION, OPTION_PRESSES, type HeldReply, type LaneName, type OptionPress, type Armed, type Followup, type PullRequest, type QuestionOption, type Report, type Verdict } from "./memory";
import { REPLY_OUTCOMES, type ReplyOutcome } from "./reply-outcome";
import type { Store } from "./store";
import { readWaitsOn, WAITS_ON_SHAPE, waitsOnInput, type WaitsOn, type WaitsOnInput } from "../lanes/parking";
import { Refusal } from "../refusal";

export const reportInput = {
	kind: { type: "string", enum: ["committed", "escalate", "second-pass", "pushed", "ready", "reviewed", "question", "nothing", "failed", "blocked", "ejection", "followups"], description: `blocked (a fixer whose work waits on something outside its reach that the station can check — another pull request merging, or a database it asked for: reason, waitsOn), ejection (why the merge queue ejected the PR: isFlaky, check, why), followups (the work an approval asks for beyond the PR: followups), committed (a first-line fix is committed on the branch, not pushed: head, summary), escalate (a first-line fix is past what a first line does: tried, why), second-pass (the second pass read the first line's work, took it over where it was not good, and files the commit the station pushes: head, summary, land, why, heldFor when held), pushed (the fix is pushed; head, summary, why), ready (the fix is committed and held for a person's eyes, not pushed; summary, why, heldFor), reviewed (a verdict with findings; land says whether it is posted as filed or held as a draft, why says why, heldFor names what held it), question (only a person can decide; the line is one glance at the decision and the depth is the board's \`${HELD_SECTION.ask}\` section you drew; options offers up to 3 choices, each saying its words to you or running one of Tend's presses), nothing (nothing to do at this head), failed.` },
	pr: { type: "number", optional: true, description: "The pull request this session works on; a report naming another is refused." },
	head: { type: "string", optional: true, description: "The full 40-hex SHA you pushed, prepared or reviewed. Required for committed, second-pass, pushed, ready (the local commit you prepared and did not push) and reviewed; on a question, the commit or review a `push`, `approve` or `request-changes` option acts on." },
	summary: { type: "string", optional: true, description: "What you did, or the review body." },
	verdict: { type: "string", enum: ["APPROVE", "REQUEST_CHANGES"], optional: true, description: "Required for reviewed, and for a question with an `approve` or `request-changes` option: the verdict you lean to." },
	findings: { type: "array", items: "string", optional: true, description: "One line per finding; [] when none. Reviewed only." },
	simplification: { type: "string", optional: true, description: "Required for a self-review: what the simplify sub-Worker changed, what the reviewer kept or discarded, the leanness candidates it took or left and why, or why the pass did not run. Delivered to the author." },
	land: { type: "boolean", optional: true, description: "Second-pass: true has the station push the commit at `head`; false holds it for a person's Push. Reviewed: true lands it — a review of someone else's PR is posted as filed; a self-review of a draft marks it ready and posts nothing. False holds it as a draft on the desk. Required for reviewed." },
	why: { type: "string", optional: true, description: "One specific sentence on why the work landed or held — the fact, not the category. Required for second-pass, pushed, ready and reviewed; on escalate, why you stopped." },
	tried: { type: "string", optional: true, description: "Escalate only, required: what you tried, and what it left in the checkout." },
	heldFor: { type: "array", items: { type: "string", enum: HELD_FOR_NAMES }, optional: true, description: "The landing criteria the hold is for, one or more. Required for ready, and for second-pass or reviewed with land false." },
	question: { type: "string", optional: true, description: `Required for question: the decision in one glance, at most ${QUESTION_CHARS} characters — what you want decided and why it matters. What the PR does, what is at stake and what each answer leads to belongs in the \`${HELD_SECTION.ask}\` section you drew on your board, not in the line; a question with no \`options\` is refused unless that section is already drawn.` },
	replies: {
		type: "array",
		items: {
			type: "object",
			properties: {
				threadId: "string",
				outcome: { type: "string", enum: [...REPLY_OUTCOMES] },
				body: "string",
				resolve: "boolean",
			},
		},
		optional: true,
		description: "Required for second-pass, empty when no thread is answered: one per review thread this push answers — its `threadId`, `outcome` (fixed: the station names the commit it pushes; no-change; asked), `body` (only what follows the opening the station writes), and `resolve` (true to resolve the thread, as for a bot's). The station posts them after it pushes, and not before.",
	},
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
		description: `Question only, up to 3: the choices a person can pick with one click, each a \`label\` of at most ${LABEL_CHARS} characters, a \`consequence\` of at most ${CONSEQUENCE_CHARS} characters on what picking it does, and its \`press\`.`,
	},
	reason: { type: "string", optional: true, description: "Required for nothing, failed and blocked." },
	waitsOn: waitsOnInput,
	isFlaky: { type: "boolean", optional: true, description: "Ejection only, required: true when the merge queue's failure is a flaky test or flaky infrastructure, false when the failure is real." },
	check: { type: "string", optional: true, description: "Ejection only, required: the failing check, and the test in it where one failed." },
	followups: {
		type: "array",
		items: {
			type: "object",
			properties: {
				title: { type: "string", description: "The work, in a few words: the ticket's title." },
				notes: { type: "string", description: "What the reviewer said, where in the code, and how to tell it is done." },
				isQuickWin: { type: "boolean", description: "True for a small, low-risk, clearly scoped change with an obvious acceptance check: Backlog builds it now. False when it needs a design or scope decision: Backlog asks Brian first." },
			},
		},
		optional: true,
		description: "Followups only, required: one entry per follow-up the approvals ask for, [] when they ask for nothing more.",
	},
} as const;

export class ReportRefused extends Refusal {
	constructor(readonly why: string) { super(`The report ${why}.`); }
}

export type RefusedAdmission = { kind: "unknown" } | { kind: "stale"; assignmentId: string; staleness: Staleness } | { kind: "refused"; why: string };
const explainOf = (pr: number): string => `actions.fixers.explain shows what #${pr} owes now`;
const staleWhy = (pr: number, staleness: Staleness): string => {
	if (staleness.why === "settled") return `comes after an earlier report from this session already settled its assignment: it was recorded, even if the call that filed it timed out. Nothing more is owed; ${explainOf(pr)}`;
	if (staleness.why === "replaced") return `is for an assignment this session no longer works: file only the work its latest brief asks for`;
	if (staleness.why === "reopened") return `comes after the lane reopened: that work is owed again under a new assignment a new brief names; ${explainOf(pr)}`;
	if (staleness.why === "not-held") return `continues a report nothing holds; ${explainOf(pr)}`;
	return `comes after the station closed this session's assignment: a person stopped it, the pull request moved on, or its program kept failing until the station gave up. Nothing filed reaches the board; ${explainOf(pr)}, and a person's press on that row starts a fresh assignment that a new brief names`;
};
export const admissionRefusal = (pr: number, admission: RefusedAdmission): { why: string; marksPr: boolean } => {
	if (admission.kind === "stale") return { why: staleWhy(pr, admission.staleness), marksPr: false };
	if (admission.kind === "refused") return { why: admission.why, marksPr: true };
	return { why: `comes from a session with no current assignment on #${pr}; ${explainOf(pr)}`, marksPr: false };
};
const required = (value: string | undefined, field: string): string => {
	if (value === undefined || value === "") throw new ReportRefused(`needs \`${field}\``);
	return value;
};
const FULL_HEAD = /^[0-9a-f]{40}$/;
const fullHead = (value: string | undefined): string => {
	const head = required(value, "head");
	if (!FULL_HEAD.test(head)) throw new ReportRefused(`names \`head\` ${head}, and head must be the full 40-character commit id`);
	return head;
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

const heldRepliesOf = (value: readonly { threadId: string; outcome: string; body: string; resolve: boolean }[] | undefined): HeldReply[] => {
	if (value === undefined) throw new ReportRefused("needs `replies` (empty when no thread is answered)");
	return value.map((reply) => {
		if (reply.threadId.trim() === "" || reply.body.trim() === "") throw new ReportRefused("has a reply without `threadId` or `body`");
		if (!(REPLY_OUTCOMES as readonly string[]).includes(reply.outcome)) throw new ReportRefused(`has a reply with outcome ${reply.outcome}; give fixed, no-change or asked`);
		return { threadId: reply.threadId, outcome: reply.outcome as ReplyOutcome, body: reply.body, resolve: reply.resolve };
	});
};
const waitsOnOf = (value: WaitsOnInput | undefined): WaitsOn => {
	const waitsOn = readWaitsOn(value);
	if (waitsOn === null) throw new ReportRefused(`needs ${WAITS_ON_SHAPE}`);
	return waitsOn;
};

const followupsOf = (value: readonly Followup[] | undefined): Followup[] => {
	if (value === undefined) throw new ReportRefused("needs `followups`");
	return value.map((followup) => ({ title: required(followup.title.trim(), "followups[].title"), notes: required(followup.notes.trim(), "followups[].notes"), isQuickWin: followup.isQuickWin }));
};

const QUESTION_OPTIONS_AT_MOST = 3;
export type OptionInput = { label: string; consequence: string; press: "say" | OptionPress; guidance?: string };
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

const ASK_NOT_DRAWN = `asks in words without drawing the ask: draw the \`${HELD_SECTION.ask}\` section on your board before you file, so a person decides beside it`;

const askRefusalOf = (question: string, options: readonly QuestionOption[]): string | null => {
	if (question.length > QUESTION_CHARS) return `asks a ${question.length}-character question, and a question is one glance at the decision, at most ${QUESTION_CHARS} characters: the depth belongs in the board's \`${HELD_SECTION.ask}\` section`;
	for (const option of options) {
		if (option.label.length > LABEL_CHARS) return `gives the option “${clip(option.label, LABEL_CHARS)}” a ${option.label.length}-character label, and a label is at most ${LABEL_CHARS} characters: name the idea, and leave what picking it does to its \`consequence\``;
		if (option.consequence.length > CONSEQUENCE_CHARS) return `gives “${clip(option.label, LABEL_CHARS)}” a ${option.consequence.length}-character \`consequence\`, and a consequence is at most ${CONSEQUENCE_CHARS} characters: one line on what the pick does, with the depth on the board's \`${HELD_SECTION.ask}\` section`;
	}
	return null;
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
	const isSelfReview = lane === "self-review";
	switch (input.kind) {
		case "pushed": return { kind: "pushed", head: fullHead(input.head), summary: input.summary ?? "", why: required(input.why, "why") };
		case "committed": return { kind: "committed", head: fullHead(input.head), summary: required(input.summary, "summary") };
		case "escalate": return { kind: "escalate", tried: required(input.tried, "tried"), why: required(input.why, "why") };
		case "second-pass": {
			const land = requiredFlag(input.land, "land");
			return { kind: "second-pass", head: fullHead(input.head), summary: required(input.summary, "summary"), land, why: required(input.why, "why"), heldFor: heldForOf(land, input.heldFor), replies: heldRepliesOf(input.replies) };
		}
		case "ready": return { kind: "ready", head: fullHead(input.head), summary: input.summary ?? "", why: required(input.why, "why"), heldFor: requiredHeldFor(input.heldFor) };
		case "reviewed": {
			const land = requiredFlag(input.land, "land");
			return { kind: "reviewed", head: fullHead(input.head), summary: input.summary ?? "", verdict: required(input.verdict, "verdict") as Verdict, findings: input.findings ?? [], land, why: required(input.why, "why"), heldFor: isSelfReview ? [] : heldForOf(land, input.heldFor), ...(input.simplification?.trim() ? { simplification: input.simplification.trim() } : {}) };
		}
		case "question": {
			const options = optionsOf(input.options);
			const question = required(input.question, "question");
			const refusal = askRefusalOf(question, options);
			if (refusal !== null) throw new ReportRefused(refusal);
			return { kind: "question", question, options, prepared: preparedOf(input, options, lane) };
		}
		case "nothing": return { kind: "nothing", reason: input.reason ?? "" };
		case "failed": return { kind: "failed", reason: input.reason ?? "" };
		case "blocked": return { kind: "blocked", reason: required(input.reason, "reason"), waitsOn: waitsOnOf(input.waitsOn) };
		case "ejection": return { kind: "ejection", isFlaky: requiredFlag(input.isFlaky, "isFlaky"), check: required(input.check, "check"), why: required(input.why, "why") };
		case "followups": return { kind: "followups", followups: followupsOf(input.followups) };
	}
};

const ONLY_FROM: Readonly<Record<Report["kind"], LaneName | null>> = { committed: "fix", escalate: "fix", "second-pass": "second-pass", pushed: "fix", ready: "fix", blocked: "fix", ejection: "verdict", followups: "followups", reviewed: null, question: null, nothing: null, failed: null };

export const reportRefusalOf = (pr: PullRequest, lane: LaneName, report: Report): string | null => {
	const only = ONLY_FROM[report.kind];
	if (only !== null) return lane === only ? null : `cannot file ${report.kind} from the ${lane} assignment`;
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

const PUSHES_ITSELF: readonly Report["kind"][] = ["pushed", "ready"];
const offersPush = (report: Report): boolean => report.kind === "question" && report.options.some((option) => option.press === "push");
export const commitsOnlyRefusalOf = (report: Report): string | null => {
	if (PUSHES_ITSELF.includes(report.kind)) return `cannot file ${report.kind}: the station pushes this fix after a second pass, so file \`committed\``;
	if (offersPush(report)) return "offers `push`, and the station pushes this fix after a second pass: offer `say` instead";
	return null;
};

const sameWords = (left: readonly string[], right: readonly string[]): boolean => JSON.stringify([...left].sort()) === JSON.stringify([...right].sort());

export const repeatsHeld = (pr: PullRequest, lane: LaneName, report: Report): boolean => {
	const { landing, draft } = pr.memory;
	if (report.kind === "ready") return lane === "fix" && landing !== null && landing.by === "fix" && !landing.land && landing.why === report.why && sameWords(landing.heldFor, report.heldFor);
	if (report.kind !== "reviewed" || draft === null) return false;
	return !report.land && draft.head === report.head && draft.verdict === report.verdict && draft.why === report.why && draft.summary === report.summary
		&& sameWords(draft.findings, report.findings) && sameWords(draft.heldFor, report.heldFor);
};

export const reportIdentityOf = (report: Report): ReportIdentity => report.assignmentId === undefined
	? { kind: "missing" }
	: { kind: "assigned", assignmentId: report.assignmentId, phase: report.phase ?? (report.kind === "pushed" ? "either" : "initial") };

export const reportOnto = async (standing: { actions: Pick<Store["actions"], "refuse"> }, pr: number, input: InferActionInput<typeof reportInput>, lane: LaneName | null, station: { canGuide: boolean; askDrawn: () => Promise<boolean>; isCommitsOnly: boolean }): Promise<Report> => {
	try {
		const report = reportOf(input, lane);
		const commitsOnly = station.isCommitsOnly ? commitsOnlyRefusalOf(report) : null;
		if (commitsOnly !== null) throw new ReportRefused(commitsOnly);
		if (!station.canGuide && report.kind === "question" && report.options.some((option) => option.press === "guided")) throw new ReportRefused("offers a guided option, but no guided model is set (`guidedModel` in the workflow settings); offer it as `say`");
		if (lane === "self-review" && report.kind === "reviewed" && report.simplification === undefined) throw new ReportRefused("needs `simplification`");
		if (report.kind === "question" && report.options.length === 0 && !(await station.askDrawn())) throw new ReportRefused(ASK_NOT_DRAWN);
		return report;
	}
	catch (error) {
		if (!(error instanceof ReportRefused)) throw error;
		await standing.actions.refuse(pr, error.why);
		throw error;
	}
};

import {
	defineContext,
	type ActionProps,
	type InferActionInput,
	type Tend,
} from "tend";
import { callerOf } from "./lib/caller";

import {
	createPrsController,
	prsConfigFromEnvironment,
	removePrsWorker,
	restorePrsWorker,
	REVIEW_WORKER_VERDICTS,
	REVIEW_PUBLICATION_POLICIES,
	type PrsBoard,
} from "./controller";
import type { WorkerCard } from "./lib/worker-delegation";
import { FIX_REPORT_CI_STATUSES, FIX_REPORT_RULES, FIX_VERDICTS } from "./internal/fix-runtime";
import type { WorkflowProfile } from "./lib/workflow-profile";

export type { PrsBoard } from "./controller";

const switchInput = {
	on: { type: "boolean", description: "true switches it on, false off." },
} as const;

const reviewPublicationInput = {
	policy: {
		type: "string",
		enum: REVIEW_PUBLICATION_POLICIES,
		description: "How future review rounds publish: agent-choice, auto-post, or approval-required.",
	},
} as const;

const prInput = {
	pr: { type: "number", description: "The pull request number." },
} as const;

/** The desk composer's words ride the verb press (B4): Fix/Watch keeps them
 *  on the lane for every fold; Review hands them to the reviewer as its
 *  focus; on a lane already live they reach the running worker instead. */
const prPressInput = {
	...prInput,
	instruction: { type: "string", optional: true, description: "Brian's words for the worker, from the desk composer." },
} as const;

const draftPatchInput = {
	...prInput,
	ops: {
		type: "array",
		description:
			"One edit per finding of the pull request's review draft. `finding` is the finding's zero-based index in the draft as reported; findings are never removed, `dropped` takes one out of the review and `dropped: false` restores it; `note` is one short line of why.",
		items: {
			type: "object",
			properties: {
				finding: "number",
				severity: {
					type: "string",
					enum: ["blocker", "concern", "suggestion", "praise"],
					optional: true,
				},
				title: { type: "string", optional: true },
				why_it_matters: { type: "string", optional: true },
				suggested_fix: { type: "string", optional: true },
				dropped: { type: "boolean", optional: true },
				note: { type: "string", optional: true },
			},
		},
	},
} as const;

const answerInput = {
	...prInput,
	answer: { type: "string", description: "Brian's answer to the stopped fix fold." },
} as const;

const delegateInput = {
	goal: {
		type: "string",
		description: "The single review lane this subreviewer owns, in the delegating reviewer's words.",
	},
	model: {
		type: "string",
		optional: true,
		description: "An explicit Pi model route for this subreviewer.",
	},
} as const;

const findingInput = {
	type: "object",
	properties: {
		severity: {
			type: "string",
			enum: ["blocker", "concern", "suggestion", "praise"],
		},
		title: "string",
		file: "string",
		lines: "string",
		why_it_matters: "string",
		suggested_fix: "string",
	},
} as const;

const reportInput = {
	...prInput,
	verdict: {
		type: "string",
		/* One report tool serves both halves. Review workers may hand back a
		   draft or block; `posted` is deliberately absent because only the
		   context publishes. Fix workers keep their complete verdict set. */
		description:
			"For a review lane, report drafted or blocked; the PRs context alone produces posted. Fix lanes use their fix verdicts.",
		enum: [...new Set([...REVIEW_WORKER_VERDICTS, ...FIX_VERDICTS])],
	},
	/* The fix half's contract is declared once, in `internal/fix-runtime.ts`
	   (B1.a): the enum and the rule texts below are the ones the decoder
	   enforces, so the schema a worker's tool shows refuses `ciStatus:
	   "pending"` before the context does, and names the field when it does. */
	summary: { type: "string", description: FIX_REPORT_RULES.summary },
	questions: { type: "array", items: "string", optional: true, description: FIX_REPORT_RULES.questions },
	event: {
		type: "string",
		enum: ["APPROVE", "REQUEST_CHANGES", "COMMENT"],
		optional: true,
		description: "Required for review verdicts (including blocked); omit for fix verdicts.",
	},
	findings: {
		type: "array",
		items: findingInput,
		optional: true,
		description:
			"Required for review verdicts. Use [] when none; a blocked review keeps any verified findings already established. Omit for fix verdicts.",
	},
	observedAt: { type: "string", optional: true, description: FIX_REPORT_RULES.observedAt },
	headSha: { type: "string", optional: true, description: FIX_REPORT_RULES.headSha },
	ciStatus: {
		type: "string",
		enum: FIX_REPORT_CI_STATUSES,
		optional: true,
		description: FIX_REPORT_RULES.ciStatus,
	},
	pushedSha: { type: "string", optional: true, description: FIX_REPORT_RULES.pushedSha },
	threadsAnswered: { type: "array", items: "string", optional: true, description: FIX_REPORT_RULES.threadsAnswered },
	publication: {
		type: "string",
		enum: ["post", "hold"],
		optional: true,
		description: "Required for a drafted review when the run's publication policy is agent-choice.",
	},
	followUps: { type: "array", items: "string", optional: true, description: FIX_REPORT_RULES.followUps },
} as const;

const dismissInput = {
	sessionId: { type: "string", optional: true },
	slot: { type: "string", optional: true },
} as const;

const inspectInput = {
	sessionId: { type: "string", optional: true },
	root: { type: "string", optional: true },
} as const;

const refreshInput = {
	pr: { type: "number", optional: true },
} as const;

const talkInput = {
	pr: { type: "number" },
	message: { type: "string" },
} as const;

const reportPayload = (input: InferActionInput<typeof reportInput>): unknown => {
	if (
		input.verdict === "drafted" ||
		(input.verdict === "blocked" && (input.event !== undefined || input.findings !== undefined))
	) {
		return {
			pr: input.pr,
			verdict: input.verdict,
			summary: input.summary,
			event: input.event,
			findings: input.findings,
			...(input.publication === undefined ? {} : { publication: input.publication }),
			/* The head the lane reviewed pins its draft (B3.a). */
			...(input.headSha === undefined ? {} : { headSha: input.headSha }),
		};
	}
	return {
		pr: input.pr,
		verdict: input.verdict,
		summary: input.summary,
		observedAt: input.observedAt,
		headSha: input.headSha,
		ciStatus: input.ciStatus,
		...(input.pushedSha === undefined ? {} : { pushedSha: input.pushedSha }),
		...(input.threadsAnswered === undefined
			? {}
			: { threadsAnswered: input.threadsAnswered }),
		...(input.questions === undefined ? {} : { questions: input.questions }),
		...(input.followUps === undefined ? {} : { followUps: input.followUps }),
	};
};

export const createTeamPrsContext = (profile: WorkflowProfile) => {
	const controller = createPrsController({
		config: prsConfigFromEnvironment(process.env),
	});

	return defineContext<PrsBoard, WorkerCard>({
		id: profile.state.contextId("prs"),
	title: "Pull Requests",
	/* The icon the shell wears for this context (ledger 177). */
	icon: "git",
	inbox: (draw) => draw.inbox ?? [],
	/* The devbox holds the monorepo, so that is where review lanes belong. A
	   context aimed at another repository has to run where that repository is
	   reachable — unset keeps the devbox. */
	machine: profile.execution.machine(),
	loop: {
		every: "30s",
		run: async (tend, ctx) => {
			await controller.observe(tend, ctx);
		},
	},
	sessionLifecycle: {
		remove: (tend, event, ctx) => removePrsWorker(tend, event, ctx),
		restore: (tend, session) => restorePrsWorker(tend, session),
	},
	actions: {
		review: {
			description: "Review one unclaimed market pull request in its pinned checkout.",
			input: prPressInput,
			access: "user",
			run: (tend: Tend<PrsBoard, WorkerCard>, input: InferActionInput<typeof prPressInput>, ctx: ActionProps) =>
				controller.review(tend, ctx, { pr: input.pr, ...(input.instruction === undefined ? {} : { instruction: input.instruction }) }),
		},
		"re-review": {
			description: "Re-review one changed market pull request in its pinned checkout — the prior review session resumes when it is still around.",
			input: prPressInput,
			access: "user",
			run: (tend: Tend<PrsBoard, WorkerCard>, input: InferActionInput<typeof prPressInput>, ctx: ActionProps) =>
				controller.review(tend, ctx, { pr: input.pr, ...(input.instruction === undefined ? {} : { instruction: input.instruction }) }),
		},
		watch: {
			description: "Watch one authored pull request through its deterministic fix folds.",
			input: prPressInput,
			access: "all",
			run: (tend: Tend<PrsBoard, WorkerCard>, input: InferActionInput<typeof prPressInput>, ctx: ActionProps) =>
				controller.fix(tend, ctx, input.pr, input.instruction),
		},
		babysit: {
			description: "After opening your own PR, compact this calling session after this turn and watch the PR using the same session and checkout. Use when the user requested babysitting; otherwise ask once after opening the PR. End your turn after acceptance. Do not call Watch separately or start another worker.",
			input: prInput,
			access: "context",
			run: (tend: Tend<PrsBoard, WorkerCard>, input: InferActionInput<typeof prInput>, ctx: ActionProps) =>
				controller.babysit(tend, ctx, input.pr, callerOf(ctx.caller)),
		},
		"stop-fixing": {
			description: "Stop the live fix fold and remove the pull request from the durable fix watch.",
			input: prInput,
			access: "user",
			run: (tend: Tend<PrsBoard, WorkerCard>, input: InferActionInput<typeof prInput>, ctx: ActionProps) =>
				controller.stop(tend, ctx, input.pr),
		},
		merge: {
			description: "Switch GitHub auto merge on for an authored pull request that is ready now.",
			input: prInput,
			access: "user",
			run: (tend: Tend<PrsBoard, WorkerCard>, input: InferActionInput<typeof prInput>) =>
				controller.merge(tend, input.pr),
		},
		disarm: {
			description: "Switch GitHub auto merge off before the merge queue owns the pull request.",
			input: prInput,
			access: "user",
			run: (tend: Tend<PrsBoard, WorkerCard>, input: InferActionInput<typeof prInput>) =>
				controller.disarm(tend, input.pr),
		},
		post: {
			description: "Post one reviewed draft's standing findings — every finding not dropped — if its head has not moved.",
			input: prInput,
			access: "user",
			run: (tend: Tend<PrsBoard, WorkerCard>, input: InferActionInput<typeof prInput>) =>
				controller.post(tend, input),
		},
		"draft-patch": {
			description:
				"Revise one review draft's findings — severity, text, dropped, a note — by index. Brian from the desk, or the lane that drafted it when he writes back.",
			input: draftPatchInput,
			run: (tend: Tend<PrsBoard, WorkerCard>, input: InferActionInput<typeof draftPatchInput>, ctx: ActionProps) =>
				controller.draftPatch(tend, input, callerOf(ctx.caller)),
		},
		discard: {
			description: "Discard one review draft, preserving resources owned by a live replacement review.",
			input: prInput,
			access: "user",
			run: (tend: Tend<PrsBoard, WorkerCard>, input: InferActionInput<typeof prInput>) =>
				controller.discard(tend, input.pr),
		},
		answer: {
			description: "Record Brian's answer and delegate a fresh fix fold carrying it and the prior report.",
			input: answerInput,
			access: "user",
			run: (tend: Tend<PrsBoard, WorkerCard>, input: InferActionInput<typeof answerInput>, ctx: ActionProps) =>
				controller.answer(tend, ctx, input),
		},
		skip: {
			description: "Acknowledge and close one fix-fold question without starting another writer.",
			input: prInput,
			access: "user",
			run: (tend: Tend<PrsBoard, WorkerCard>, input: InferActionInput<typeof prInput>, ctx: ActionProps) =>
				controller.skip(tend, ctx, input.pr),
		},
		"dismiss-report": {
			description: "Dismiss the last fix report kept on one authored pull request's desk; the lane, if any, is untouched.",
			input: prInput,
			access: "user",
			run: (tend: Tend<PrsBoard, WorkerCard>, input: InferActionInput<typeof prInput>) =>
				controller.dismissReport(tend, input.pr),
		},
		report: {
			description: "Report one bounded review or fix pass for the pull request owned by this context lane.",
			input: reportInput,
			run: (tend: Tend<PrsBoard, WorkerCard>, input: InferActionInput<typeof reportInput>, ctx: ActionProps) =>
				controller.report(tend, ctx, reportPayload(input), callerOf(ctx.caller)),
		},
		delegate: {
			description: "Delegate one review pass into this review lane's attached checkout and report back by mail.",
			input: delegateInput,
			run: (tend: Tend<PrsBoard, WorkerCard>, input: InferActionInput<typeof delegateInput>, ctx: ActionProps) =>
				controller.delegate(tend, ctx, input, callerOf(ctx.caller)),
		},
		inspect: {
			description: "Inspect one review lane or its complete delegated review tree.",
			input: inspectInput,
			run: (tend: Tend<PrsBoard, WorkerCard>, input: InferActionInput<typeof inspectInput>, ctx: ActionProps) =>
				controller.inspect(tend, ctx, input),
		},
		dismiss: {
			description: "Acknowledge and dismiss one returned review lane.",
			input: dismissInput,
			access: "user",
			run: (tend: Tend<PrsBoard, WorkerCard>, input: InferActionInput<typeof dismissInput>, ctx: ActionProps) =>
				controller.dismiss(tend, ctx, input),
		},
		reviewing: {
			description: "Switch autonomous reviewing on or off: the pilot launches reviews on its own only while on.",
			input: switchInput,
			access: "user",
			run: (tend: Tend<PrsBoard, WorkerCard>, input: InferActionInput<typeof switchInput>, ctx: ActionProps) =>
				controller.setSwitch(tend, ctx, { name: "reviewing", on: input.on }),
		},
		mute: {
			description: "Mute one market pull request at its current head — not for me — until its head moves. GitHub is not touched.",
			input: prInput,
			access: "user",
			run: (tend: Tend<PrsBoard, WorkerCard>, input: InferActionInput<typeof prInput>) =>
				controller.mute(tend, { pr: input.pr }),
		},
		unmute: {
			description: "Unmute one market pull request: it files under its obligation again.",
			input: prInput,
			access: "user",
			run: (tend: Tend<PrsBoard, WorkerCard>, input: InferActionInput<typeof prInput>) =>
				controller.unmute(tend, { pr: input.pr }),
		},
		"review-publication": {
			description: "Choose the publication contract snapshotted by future review rounds.",
			input: reviewPublicationInput,
			access: "user",
			run: (tend: Tend<PrsBoard, WorkerCard>, input: InferActionInput<typeof reviewPublicationInput>) =>
				controller.setReviewPublication(tend, input),
		},
		fixing: {
			description: "Switch autonomous fixing on or off: the fix list hands queued folds to workers on its own only while on.",
			input: switchInput,
			access: "user",
			run: (tend: Tend<PrsBoard, WorkerCard>, input: InferActionInput<typeof switchInput>, ctx: ActionProps) =>
				controller.setSwitch(tend, ctx, { name: "fixing", on: input.on }),
		},
		refresh: {
			description: "Refresh stale pull-request facts when the board or one row receives attention.",
			input: refreshInput,
			/* ⌘K's verb for this context; no + — PRs come from GitHub. */
			title: "Refresh pull requests",
			access: "user",
			run: (tend: Tend<PrsBoard, WorkerCard>, input: InferActionInput<typeof refreshInput>, ctx: ActionProps) =>
				controller.refresh(tend, ctx, input.pr),
		},
		talk: {
			description:
				"Open Brian's own conversation on one pull request — an agent in that PR's checkout, briefed by the PR's facts and this first message. One session per PR.",
			input: talkInput,
			access: "user",
			run: (tend: Tend<PrsBoard, WorkerCard>, input: InferActionInput<typeof talkInput>, ctx: ActionProps) =>
				controller.talk(tend, ctx, input),
		},
		"stop-hand": {
			description: "End one PR session: stop its worker tree, close its conversation, and release its checkout.",
			input: prInput,
			access: "user",
			run: (tend: Tend<PrsBoard, WorkerCard>, input: InferActionInput<typeof prInput>, ctx: ActionProps) =>
				controller.stopHand(tend, ctx, input.pr),
		},
	},
	});
};

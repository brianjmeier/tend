import type { ActionSection, InferActionInput } from "tend";

import { originOf } from "./caller";
import { inspectInput, modelsInput, stopTreeInput, workerIdInput } from "./delegation-inputs";
import type { WorkerCard, WorkerDelegation } from "./worker-delegation";
import type { WaitTiming } from "./worker-recovery";

const asksForBrief = (input: InferActionInput<typeof inspectInput>): boolean =>
	input.workerId === undefined &&
	input.slot === undefined &&
	input.sessionId === undefined &&
	input.ticket === undefined &&
	input.self !== true;

export const recoveryActions = <Region, Card extends WorkerCard>(workerController: WorkerDelegation, timing: WaitTiming): Record<string, ActionSection<Region, Card>> => ({
	inspect: {
		title: "Inspect Workers",
		access: "all",
		description:
			"Inspect Workers: canonical workerId, lifecycle state, separate terminal result and lastError, origin, supervisor, goal, workspace, mail, and retry lineage — for one workerId, slot or sessionId, or every Worker that works a ticket. With {} it answers the roster in brief instead, and with root that tree in brief: every Worker, archived ones included, as workerId, title, state, tickets, supervisor and lastChangedAt, a page at a time with \`next\` for the following page, and how many are archived. self: true answers your own record, and its supervisor is who you report to.",
		input: inspectInput,
		run: (tend, input: InferActionInput<typeof inspectInput>, ctx) => {
			const reader = originOf(ctx.caller);
			if (asksForBrief(input)) return workerController.rosterBrief(ctx, { root: input.root ?? null, page: input.page ?? null }, reader);
			if (input.self !== true) return workerController.inspect(tend, ctx, input, reader);
			if (ctx.caller.kind !== "agent") throw new Error("Only a Worker can inspect itself.");
			return workerController.inspect(tend, ctx, { sessionId: ctx.caller.sessionId }, reader);
		},
	},
	models: {
		description:
			"Discover exact model values from a live conversation on the requested program, filtered by this profile. The answer names its source program; thinkingLevels describes that conversation, not every target model.",
		input: modelsInput,
		delegable: true,
		run: (tend, input: InferActionInput<typeof modelsInput>, ctx) => workerController.models(tend, ctx, { ...input, program: input.program ?? ctx.start?.program ?? (ctx.agentChoice.kind === "available" ? ctx.agentChoice.choice.program : undefined) }),
	},
	logs: {
		title: "Read a Worker's log",
		access: "all",
		description:
			"Read the transcript of a Worker below you — your child, or one of its own, archived ones included — and its latest terminal error, without filesystem access. Each item carries its index, role, timestamp (at, null when the transcript has none) and text; `tools` lists every tool call in it with the tool's name, its input (a bash command, a codemode program, otherwise its arguments as JSON), its output, and whether it errored; `mail` lists the mail it received, each with its sender and text. Inputs, outputs and mail are cut to 4,000 characters each, keeping the head and the tail; pass full: true to get them whole for that page. Defaults to the last 20 items (limit at most 50); use previousCursor for older pages. nextCursor is always set: pass the last nextCursor on your next beat to read only what is new, and an empty items list means nothing is. A transcript changed underneath, by a restart or a rewrite, answers cursor_expired: read again without a cursor.",
		input: {
			...workerIdInput,
			cursor: { type: "string", optional: true },
			limit: { type: "number", optional: true },
			full: { type: "boolean", optional: true },
		},
		run: (tend, input, ctx) => workerController.logs(tend, ctx, input, originOf(ctx.caller)),
	},
	cancel: {
		description:
			"End a background Worker below you — your child, or one of its own: its running turn is aborted, its session archived so later mail and monitors never wake it, and its monitors removed. Its workspace and transcript are kept; retry starts a linked replacement. Returns cancelling until a fresh snapshot observes stopped; cancelling it again answers the same.",
		input: workerIdInput,
		run: (tend, input, ctx) => workerController.cancel(tend, ctx, input, originOf(ctx.caller)),
	},
	wait: {
		title: "Wait for a Worker to rest",
		access: "all",
		description:
			"Wait up to 45 seconds (timeoutMs at most 45000) for a Worker below you to rest — your child, or one of its own, wherever it stands — and return its terminal diagnostics. Typed unavailable/unsupported results include recovery guidance; do not repeat unavailable calls.",
		input: { ...workerIdInput, timeoutMs: { type: "number", optional: true } },
		run: (tend, input, ctx) => workerController.wait(tend, ctx, input, originOf(ctx.caller), timing),
	},
	retry: {
		description:
			"Create a linked new attempt of a stopped Worker with optional configured model/thinking overrides. Preserves the previous workspace; the new clone starts from the recorded branch, without copying uncommitted edits. Refuses running or still-provisioning Workers.",
		input: {
			...workerIdInput,
			model: { type: "string", optional: true },
			thinkingLevel: { type: "string", optional: true },
		},
		run: (tend, input, ctx) => workerController.retry(tend, ctx, input, originOf(ctx.caller)),
	},
	clearSettled: {
		description:
			"Clear your list of settled background subworkers in one call. Marks your failed launches and direct returned children and their returned background descendants leaving; Tend archives them in the background, preserving history and reclaiming only clones with no local work, and mails you if one cannot leave. Answers the Workers now leaving, the trees skipped because a Worker in them is unfinished, and the ones refused. Agents call with {}; the parent is the authenticated caller.",
		input: {
			parentSessionId: { type: "string", optional: true, description: "For the user: parent session whose settled children to clear. Agents may omit this or name only themselves." },
		},
		run: (tend, input, ctx) => workerController.clearSettled(tend, ctx, input, originOf(ctx.caller)),
	},
	stopTree: {
		description:
			"Stop the visible background work in one Worker tree, deepest first; background Workers that have not started yet never start. Frontline Workers in the tree are peers and are left running.",
		input: stopTreeInput,
		access: "user",
		delegable: true,
		run: (tend, input: InferActionInput<typeof stopTreeInput>, ctx) => workerController.stopTree(tend, ctx, input),
	},
});

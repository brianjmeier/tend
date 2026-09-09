import { defineContext, type ActionProps, type InferActionInput, type Tend } from "tend";

import { budgetedRunner } from "./lib/github-budget";
import { cautiousGitHubRunner } from "./lib/github-service";
import { createManagedCommandRunner, type ManagedCommandRunner } from "./lib/managed-command";
import { createProfileWorkers } from "./lib/profile-workers";
import type { WorkflowProfile } from "./lib/workflow-profile";
import type { WorkerCard } from "./lib/worker-delegation";
import { createSoloPrController, type SoloPrBoard, type SoloPrTend } from "./controller";
import { createSoloPrReader, type SoloPrReader } from "./reader";

const workInput = { pr: { type: "number", description: "Open pull request number to review and repair." } } as const;
const reportInput = {
	pr: { type: "number" },
	summary: { type: "string", description: "Concise outcome of this review and repair pass." },
} as const;
const delegateInput = {
	goal: { type: "string", description: "Bounded task for a collaborator in this pull request checkout." },
	model: { type: "string", optional: true, description: "Profile-permitted model route." },
} as const;
const inspectInput = {
	slot: { type: "string", optional: true },
	sessionId: { type: "string", optional: true },
	root: { type: "string", optional: true },
} as const;
const dismissInput = {
	sessionId: { type: "string", optional: true },
	slot: { type: "string", optional: true },
} as const;

const agentSession = (ctx: ActionProps): string => {
	if (ctx.caller.kind !== "agent") throw new Error("Only a PR lane may use this action.");
	return ctx.caller.sessionId;
};

export const createSoloPrsContext = (profile: WorkflowProfile) => {
	const workers = createProfileWorkers(profile, { namespace: "prs" });
	const runners = new WeakMap<object, ManagedCommandRunner>();
	const readers = new WeakMap<object, SoloPrReader>();
	const readerFor = (tend: SoloPrTend): SoloPrReader => {
		const existing = readers.get(tend);
		if (existing !== undefined) return existing;
		const runner = runners.get(tend) ?? budgetedRunner(cautiousGitHubRunner(createManagedCommandRunner(tend)));
		runners.set(tend, runner);
		const reader = createSoloPrReader({ repository: profile.repositories.pr.name, runner });
		readers.set(tend, reader);
		return reader;
	};
	const controller = createSoloPrController({ profile, workers, readerFor });

	return defineContext<SoloPrBoard, WorkerCard>({
		id: profile.state.contextId("prs"),
		title: "Pull Requests",
		icon: "git",
		machine: profile.execution.machine(),
		inbox: (draw) => draw.workers.inbox ?? [],
		loop: { every: "30s", run: async (tend, ctx) => { await controller.observe(tend, ctx); } },
		sessionLifecycle: {
			remove: (tend, event, ctx) => controller.delegation.remove(tend, event, ctx),
			restore: (tend, session) => controller.delegation.restore(tend, session),
		},
		actions: {
			work: {
				description: "Review and repair one open pull request in its durable lane.",
				input: workInput,
				access: "user",
				run: (tend: Tend<SoloPrBoard, WorkerCard>, input: InferActionInput<typeof workInput>, ctx: ActionProps) => controller.work(tend, ctx, input),
			},
			refresh: {
				description: "Refresh the open pull request list.", input: {}, access: "user",
				run: (tend: Tend<SoloPrBoard, WorkerCard>, _input: {}, ctx: ActionProps) => controller.observe(tend, ctx),
			},
			report: {
				description: "Record the outcome for this root pull request lane.", input: reportInput, access: "context",
				run: (tend: Tend<SoloPrBoard, WorkerCard>, input: InferActionInput<typeof reportInput>, ctx: ActionProps) => controller.report(tend, ctx, input, agentSession(ctx)),
			},
			delegate: {
				description: "Delegate one bounded task in this pull request checkout.", input: delegateInput, access: "context",
				run: (tend: Tend<SoloPrBoard, WorkerCard>, input: InferActionInput<typeof delegateInput>, ctx: ActionProps) => controller.delegate(tend, ctx, input, agentSession(ctx)),
			},
			inspect: {
				description: "Inspect PR lanes and their delegated workers.", input: inspectInput,
				run: (tend: Tend<SoloPrBoard, WorkerCard>, input: InferActionInput<typeof inspectInput>, ctx: ActionProps) => controller.delegation.inspect(tend, ctx, input),
			},
			dismiss: {
				description: "Dismiss one returned PR lane or failed pending slot.", input: dismissInput, access: "user",
				run: (tend: Tend<SoloPrBoard, WorkerCard>, input: InferActionInput<typeof dismissInput>, ctx: ActionProps) => controller.delegation.dismiss(tend, ctx, input, { kind: "user" }),
			},
		},
	});
};

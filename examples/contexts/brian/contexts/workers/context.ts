import { defineContext, local, ssh, type ActionProps, type InferActionInput, type Tend } from "tend";

import type { WorkerCard, WorkersProjection, WorkspaceChoice } from "./controller";
import { originOf } from "./lib/caller";
import { opt } from "./lib/decode";
import type { WorkflowProfile } from "./lib/workflow-profile";
import { workerCard } from "./lib/worker-delegation";
import { createProfileWorkers } from "./lib/profile-workers";
import { boardActions } from "./board-actions";
import { withBoardGuidance } from "./board-guidance";

export type WorkerRegion = WorkersProjection;

const delegateInput = (profile: WorkflowProfile) =>
	({
		role: {
			type: "string",
			enum: ["frontline", "background"],
			description:
				"Choose explicitly: frontline creates a durable top-level sibling; background creates a bounded child grouped under the Worker that delegates it.",
		},
		goal: {
			type: "string",
			description: "The single goal this Worker owns, in its own words.",
		},
		model: {
			type: "string",
			optional: true,
			description:
				"Run this Worker on an explicit Pi provider/model route permitted by this profile. Defaults to the profile's own main model.",
		},
		thinkingLevel: {
			type: "string",
			optional: true,
			description:
				"Run this Worker at an explicit Pi reasoning level, such as xhigh. Defaults to the model profile's own level.",
		},
		interactive: {
			type: "boolean",
			optional: true,
			description:
				"Start this Worker with no brief: Pi opens waiting and the goal is spoken at the terminal. The Board's + uses this; an agent delegating real work should not.",
		},
		link: {
			type: "object",
			optional: true,
			description:
				"Link the new Worker to a shape on a board at spawn (delegate from a shape): the shape becomes its card the moment the session exists.",
			properties: {
				session: {
					type: "string",
					optional: true,
					description: "The conversation whose board holds the shape.",
				},
				board: { type: "string" },
				shape: { type: "string" },
			},
		},
		workspace: {
			type: "object",
			optional: true,
			description:
				"Workspace choice. Both roles default to a private isolated shallow clone of this profile's default repository.",
			properties: {
				mode: { type: "string", enum: ["shared", "isolated"] },
				repository: {
					type: "string",
					enum: [...profile.repositories.allowed],
					optional: true,
					description: "Repository to work in. Defaults to this profile's configured repository.",
				},
				branch: {
					type: "string",
					optional: true,
					description: "Remote branch to work from. Defaults to main.",
				},
			},
		},
	}) as const;

const modelsInput = { sessionId: { type: "string", optional: true } } as const;
const workerIdInput = {
	workerId: {
		type: "string",
		description:
			"Canonical workerId returned by delegate or inspect (legacy session ids also accepted for recovery actions).",
	},
} as const;

const inspectInput = {
	workerId: {
		type: "string",
		optional: true,
		description: "Canonical Worker id returned by delegate.",
	},
	slot: {
		type: "string",
		optional: true,
		description: "Inspect one accepted Worker by its durable roster slot.",
	},
	sessionId: {
		type: "string",
		optional: true,
		description: "Inspect one Worker by its Tend session id.",
	},
	root: {
		type: "string",
		optional: true,
		description: "Inspect every Worker in one tree.",
	},
} as const;

const dismissInput = {
	workerId: {
		type: "string",
		optional: true,
		description: "Canonical id of a returned Worker to dismiss.",
	},
	sessionId: {
		type: "string",
		optional: true,
		description: "The Tend session id of the Worker to dismiss.",
	},
	slot: {
		type: "string",
		optional: true,
		description:
			"The roster slot of a Worker that never started, to reclaim the clone its lost delegation prepared. Name either a session id or a slot.",
	},
} as const;

const deleteCloneInput = { workerId: { type: "string" }, confirmDelete: { type: "boolean" } } as const;

const cleanupClonesInput = {
	workerIds: { type: "array", items: { type: "string" }, optional: true, description: "Worker ids to retry. Omit to check all removed Workers." },
} as const;

const stopTreeInput = {
	root: {
		type: "string",
		description: "The root identity of the Worker tree whose background work should stop.",
	},
} as const;

const workspaceChoice = (
	workspace: InferActionInput<ReturnType<typeof delegateInput>>["workspace"],
): WorkspaceChoice | undefined =>
	workspace === undefined
		? undefined
		: {
				mode: workspace.mode,
				...opt("repository", workspace.repository),
				...opt("branch", workspace.branch),
			};

export const createWorkersContext = (profile: WorkflowProfile) => {
	const workerController = createProfileWorkers(profile).delegation;
	const baseMachine = profile.execution.machine();
	const machine = !baseMachine.agent ? baseMachine : baseMachine.transport === "local"
		? local({ terminal: baseMachine.terminal, agent: withBoardGuidance(baseMachine.agent) })
		: ssh({ host: baseMachine.host, terminal: baseMachine.terminal, agent: withBoardGuidance(baseMachine.agent) });
	return defineContext<WorkerRegion, WorkerCard>({
		id: profile.state.contextId("workers"),
		title: "Workers",
		/* The icon and the verbs are this file's (Brian: contexts are user
	   configuration, ledger 177): the shell reads them off the wire. */
		icon: "users",
		inbox: (draw) => draw.inbox ?? [],
		machine,
		loop: {
			every: "30s",
			run: async (tend, ctx) => tend.draw(await workerController.reconcile(tend, ctx)),
		},
		/**
		 * A session arriving here — moved in, or returning to its own roster —
		 * is drawn immediately: a Worker re-adopts its `worker:<slot>` identity,
		 * and anything else stays visible in the ungrouped lane rather than
		 * silently joining a tree.
		 */
		arrival: {
			run: async (tend, session, ctx) => {
				/* A session nobody here rostered — dragged in from another context —
			   becomes a frontline Worker of the user's; a Worker returning to its
			   own roster is simply re-adopted by reconcile. */
				await workerController.adopt(session);
				const projection = await workerController.reconcile(tend, ctx);
				const worker = projection.workers.find((candidate) => candidate.sessionId === session.id);
				await tend.sessions.draw(session.id, workerCard(worker));
				await tend.draw(projection);
			},
		},
		/**
		 * Tend's one archive/kill path calls this before it commits; it is the
		 * only place a Worker's managed clone is reclaimed, and its refusal is
		 * what keeps a Worker visible when cleanup cannot finish.
		 */
		sessionLifecycle: {
			remove: (tend, event, ctx) => workerController.remove(tend, event, ctx),
			restore: (tend, session) => workerController.restore(tend, session),
		},
		actions: {
			...boardActions,
			delegate: {
				description:
					"This is the Tend delegation tool; do not call subagent. Use models for configured model ids and workerId for inspect, logs, wait, cancel, retry, and dismiss. Durably accept one goal for a visible Worker and return immediately; a lane in any other context may hand a task off with it — the new Worker is a peer in Workers, never that lane's child, and it does not report back; workspace provisioning and session startup continue in managed background work and resume after activation replacement. Frontline Workers are durable peers; background Workers are grouped under the Worker that delegated them. There is no Worker limit. A Worker report is its success notification. If startup fails or a Worker comes to rest without reporting, the controller durably notifies its supervisor and wakes that session if it is resting. Silence is never reported as success.",
				input: delegateInput(profile),
				/* The +: 'New worker…' in the sidebar and ⌘K; the intake answers it. */
				title: "New worker…",
				primary: true,
				/* Served to every context's agents: the PR lanes hand tasks off here. */
				access: "all",
				run: (
					tend: Tend<WorkerRegion, WorkerCard>,
					input: InferActionInput<ReturnType<typeof delegateInput>>,
					ctx: ActionProps,
				) => {
					return workerController.enqueue(tend, ctx, {
						role: input.role,
						goal: input.goal,
						origin: originOf(ctx.caller),
						...opt("workspace", workspaceChoice(input.workspace)),
						...opt("model", input.model),
						...opt("thinkingLevel", input.thinkingLevel),
						...opt("interactive", input.interactive),
						...opt("link", input.link),
					});
				},
			},
			inspect: {
				description:
					"Inspect Workers: canonical workerId, lifecycle state, separate terminal result and lastError, origin, supervisor, goal, workspace, and retry lineage. Answers every Worker when no id or root is named.",
				input: inspectInput,
				run: (
					tend: Tend<WorkerRegion, WorkerCard>,
					input: InferActionInput<typeof inspectInput>,
					ctx: ActionProps,
				) => workerController.inspect(tend, ctx, input),
			},
			models: {
				description:
					"Discover configured model ids and names from a live conversation, filtered by this profile. Use exact ids for delegate/retry; thinkingLevels describes the source conversation, not every target model.",
				input: modelsInput,
				run: (
					tend: Tend<WorkerRegion, WorkerCard>,
					input: InferActionInput<typeof modelsInput>,
					ctx: ActionProps,
				) => workerController.models(tend, ctx, input.sessionId),
			},
			logs: {
				description:
					"Read bounded worker transcript excerpts and its latest terminal error without filesystem access. Defaults to the last 20 items; use previousCursor for older pages. A changed transcript expires cursors.",
				input: {
					...workerIdInput,
					cursor: { type: "string", optional: true },
					limit: { type: "number", optional: true },
				},
				run: (tend, input, ctx) => workerController.logs(tend, ctx, input, originOf(ctx.caller)),
			},
			cancel: {
				description:
					"Abort your direct background child's running turn, preserving its workspace and transcript. Returns cancelling until a fresh snapshot observes stopped. Does not archive or reclaim files.",
				input: workerIdInput,
				run: (tend, input, ctx) => workerController.cancel(tend, ctx, input, originOf(ctx.caller)),
			},
			wait: {
				description:
					"Wait up to 60 seconds for your direct child's rest and return its terminal diagnostics. Typed unavailable/unsupported results include recovery guidance; do not repeat unavailable calls.",
				input: { ...workerIdInput, timeoutMs: { type: "number", optional: true } },
				run: (tend, input, ctx) => workerController.wait(tend, ctx, input, originOf(ctx.caller)),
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
			dismiss: {
				description:
					"Archive a Worker that has reported and returned, preserving its record and mail while reclaiming its Tend-managed clone. A Worker may dismiss only its own direct background child after it returns or fails to launch; the user may dismiss any Worker or pending slot. Mail wakes a Worker to handle a message; use dismiss to archive a completed child and reclaim its clone.",
				input: dismissInput,
				run: async (
					tend: Tend<WorkerRegion, WorkerCard>,
					input: InferActionInput<typeof dismissInput>,
					ctx: ActionProps,
				) => {
					const result = await workerController.dismiss(tend, ctx, input, originOf(ctx.caller));
					await tend.draw(await workerController.reconcile(tend, ctx));
					return result;
				},
			},
			clearSettled: {
				description:
					"Clear your list of settled background subworkers in one call. Archives your failed launches and direct returned children and their returned background descendants, preserving history and reclaiming only clones with no local work. Skips trees with unfinished Workers and reports cleanup failures. Agents call with {}; the parent is the authenticated caller.",
				input: {
					parentSessionId: { type: "string", optional: true, description: "For the user: parent session whose settled children to clear. Agents may omit this or name only themselves." },
				},
				run: (tend, input, ctx) => workerController.clearSettled(tend, ctx, input, originOf(ctx.caller)),
			},

			clones: {
				description: "Inspect managed clones and why they can be reclaimed or must be retained. Never deletes files.",
				input: {}, access: "user",
				run: (tend, _input, ctx) => workerController.clones(tend, ctx),
			},
			deleteClone: {
				description: "Permanently delete an archived Worker's isolated clone, including local edits and unpushed commits. User only; requires explicit confirmation.",
				access: "user",
				input: deleteCloneInput,
				run: async (tend: Tend<WorkerRegion, WorkerCard>, input: InferActionInput<typeof deleteCloneInput>, ctx: ActionProps) => {
					if (input.confirmDelete !== true) throw new Error("Confirm permanent deletion of the clone and its local work.");
					const result = await workerController.deleteClone(tend, ctx, input.workerId);
					await tend.draw(await workerController.reconcile(tend, ctx));
					return result;
				},
			},
			cleanupClones: {
				description: "Retry cleanup for removed Workers' managed clones. Only clean checkouts with no local-only commits are removed; retained work and unknown owners are reported. No force deletion.",
				input: cleanupClonesInput,
				access: "user",
				run: async (tend: Tend<WorkerRegion, WorkerCard>, input: InferActionInput<typeof cleanupClonesInput>, ctx: ActionProps) => {
					const result = await workerController.cleanupClones(tend, ctx, input.workerIds);
					await tend.draw(await workerController.reconcile(tend, ctx));
					return result;
				},
			},

			stopTree: {
				description:
					"Stop the visible background work in one Worker tree, deepest first. Frontline Workers in the tree are peers and are left running.",
				input: stopTreeInput,
				access: "user",
				run: (
					tend: Tend<WorkerRegion, WorkerCard>,
					input: InferActionInput<typeof stopTreeInput>,
					ctx: ActionProps,
				) => workerController.stopTree(tend, ctx, input),
			},
		},
	});
};

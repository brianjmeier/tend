import { defineContext, local, ssh, type ActionProps, type ContextProps, type InferActionInput, type Tend } from "tend";

import { isForeign, withDeskFacts, workerRoot, type WorkerCard, type WorkersDraw, type WorkersProjection, type WorkspaceChoice } from "./controller";
import { requestWorkerPrBabysitting, workerPrBabysitting } from "./prs/controller";
import { callerOf } from "./lib/caller";
import { originOf } from "./lib/caller";
import { opt } from "./lib/decode";
import { quietly } from "./lib/errors";
import { createManagedCommandRunner } from "./lib/managed-command";
import { createMonitorActions } from "./lib/monitor-actions";
import { monitorChip, type MonitorFacts } from "./lib/monitor-facts";
import { createMonitorRunner } from "./lib/monitor-runner";
import type { WorkflowProfile } from "./lib/workflow-profile";
import { projectWorkers, workerCard } from "./lib/worker-delegation";
import { createProfileWorkers, workspaceTypeScript } from "./lib/profile-workers";
import { createDeskBackend, type DeskBackend, type DeskRoot, type RevealInput } from "./lib/desk-backend";
import type { FilesCompleteInput, FilesListInput, FilesReadInput, FilesSaveInput } from "./lib/desk-types";
import { boardActions } from "./board-actions";
import { withBoardGuidance } from "./board-guidance";
import { withMonitorGuidance } from "./monitor-guidance";

/** The draw: the roster's projection with its pairing facts (files, reveal) and its monitors. */
export type WorkerRegion = WorkersDraw;

/** The one refusal with words of its own: a foreign checkout has no Files here. */
export const FOREIGN_WORKSPACE =
	"This Worker works in a foreign workspace Tend never provisioned; there are no Files to pair on.";

/** The file actions' shared input (backend-contract.md): the whole identity. */
const fileReference = { sessionId: "string", machine: "string", root: "string", path: "string" } as const;
const revealInput = {
	root: { type: "string", optional: true, description: "Omit: your own workspace." },
	path: { type: "string", description: "The file, relative to your workspace root." },
	startLine: { type: "number", optional: true },
	startColumn: { type: "number", optional: true },
	endLine: { type: "number", optional: true },
	endColumn: { type: "number", optional: true },
	note: { type: "string", optional: true, description: "A short note in your own words; it wears the hand on the desk." },
	revision: { type: "string", optional: true, description: "The saved revision you read, when you know it." },
} as const;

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

/* ————— monitors (docs/worker-monitors.md): the four actions' inputs ————— */
const addMonitorInput = {
	name: { type: "string", description: "1–40 lowercase letters, digits and hyphens; unique among your monitors." },
	description: { type: "string", optional: true, description: "What it watches, in your own words." },
	source: {
		type: "string",
		description:
			'The body of async function check(api), in TypeScript, returning { status: "ok" | "alert", summary, data? }. No imports; api.run, api.fetch, api.previous, api.signal, api.log.',
	},
	timeoutSeconds: { type: "number", optional: true, description: "Per run; default 20, at most 60." },
	notify: {
		type: "string",
		enum: ["change", "alert", "never"],
		optional: true,
		description: "When to mail you: on a status change (default), on every alert, or never.",
	},
} as const;
const listMonitorsInput = {
	workerId: { type: "string", optional: true, description: "For the user: one Worker's monitors. A Worker lists only its own." },
	includeSource: { type: "boolean", optional: true },
} as const;
const setMonitorInput = { monitorId: "string", enabled: "boolean" } as const;
const monitorIdInput = { monitorId: "string" } as const;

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
	const { delegation: workerController, roster, monitors: monitorStore } = createProfileWorkers(profile);
	const babysitting = profile.prs.kind === "team" ? workerPrBabysitting() : undefined;
	const baseMachine = profile.execution.machine();

	/* ————— monitors (docs/worker-monitors.md) ————— */

	const monitorRunner = createMonitorRunner({
		store: monitorStore,
		roster,
		runnerFor: (tend) => createManagedCommandRunner(tend),
	});
	const monitorActions = createMonitorActions({ store: monitorStore, roster, runner: monitorRunner });
	/* The last monitor facts the loop drew: a cue redraws with them. */
	let standingMonitors: MonitorFacts = {};
	/* The monitor chips each session's card wears, so a card is redrawn
	   only when its chips changed. */
	const wornChips = new Map<string, string>();
	/** A Worker's card with its monitors as chips, redrawn on change only. */
	const wearMonitors = async (tend: Tend<WorkerRegion, WorkerCard>, ctx: ContextProps, projection: WorkersProjection, monitors: MonitorFacts) => {
		const onBoard = new Set(ctx.sessions.map((session) => session.id));
		for (const worker of projection.workers) {
			const id = worker.sessionId;
			if (id === null || !onBoard.has(id)) continue;
			const chips = (monitors[id] ?? []).map(monitorChip);
			const worn = chips.join("\n");
			if ((wornChips.get(id) ?? "") === worn) continue;
			wornChips.set(id, worn);
			const card = workerCard(worker);
			await quietly(tend.sessions.draw(id, { ...card, chips: [...(card.chips ?? []), ...chips] }));
		}
	};

	/* ————— pairing on Workers (docs/pairing-on-workers.md) ————— */

	/** A Worker's root, read off the roster: its managed clone or shared
	 *  checkout; null while it has no workspace yet; a foreign one refuses
	 *  with its own words. The roster is the one record, so nothing here is
	 *  configured twice. */
	const rootFor = async (sessionId: string): Promise<DeskRoot | null> => {
		const entries = await roster.entries();
		const entry = entries.find((candidate) => candidate.sessionId === sessionId && candidate.archived !== true);
		if (entry === undefined) return null;
		if (isForeign(entry)) throw new Error(FOREIGN_WORKSPACE);
		return workerRoot(entry);
	};
	/* The last projection this activation drew: a cue redraws from it, so
	   the region never loses a cleanup failure between reconciles. */
	let standing: WorkersProjection | undefined;
	const backends = new WeakMap<object, DeskBackend>();
	/** One backend per Tend handle — its completion servers live with it. */
	const pairing = (tend: Tend<WorkerRegion, WorkerCard>): DeskBackend => {
		let backend = backends.get(tend);
		if (backend === undefined) {
			backend = createDeskBackend(tend, {
				rootFor,
				typescriptFor: (root) => workspaceTypeScript(profile, root),
				cued: async (ctx) => {
					const projection = standing ?? projectWorkers(await roster.entries(), ctx.sessions);
					await tend.draw({ ...withDeskFacts(projection, ctx.sessions, backend!), monitors: standingMonitors });
				},
			});
			backends.set(tend, backend);
		}
		return backend;
	};
	/** Every draw of the region carries the pairing facts and the monitors. */
	const publish = async (tend: Tend<WorkerRegion, WorkerCard>, ctx: ContextProps, projection: WorkersProjection) => {
		standing = projection;
		await tend.draw({ ...withDeskFacts(projection, ctx.sessions, pairing(tend)), monitors: standingMonitors });
	};
	const guided = (agent: NonNullable<typeof baseMachine.agent>) => withMonitorGuidance(withBoardGuidance(agent));
	const machine = !baseMachine.agent ? baseMachine : baseMachine.transport === "local"
		? local({ terminal: baseMachine.terminal, agent: guided(baseMachine.agent) })
		: ssh({ host: baseMachine.host, terminal: baseMachine.terminal, agent: guided(baseMachine.agent) });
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
			run: async (tend, ctx) => {
				await babysitting?.advance({
					contextId: profile.state.contextId("workers"), destination: profile.state.contextId("prs"), sessions: ctx.sessions,
					compact: (id) => tend.sessions.configure({ id, compact: true }),
					move: (id) => tend.sessions.move(id, profile.state.contextId("prs")),
					revive: (id) => tend.sessions.revive(id),
					watch: async () => { throw new Error("Only PRs can bind the watch."); },
				});
				const projection = await workerController.reconcile(tend, ctx);
				/* The monitors' pass never fails the loop: an unreadable store
				   reads as no monitors this tick. */
				standingMonitors = (await quietly(monitorRunner.tick(tend))) ?? {};
				await wearMonitors(tend, ctx, projection, standingMonitors);
				return publish(tend, ctx, projection);
			},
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
				/* A plain card again: the next tick wears its monitors afresh. */
				wornChips.delete(session.id);
				await publish(tend, ctx, projection);
			},
		},
		/**
		 * Tend's one archive/kill path calls this before it commits; it is the
		 * only place a Worker's managed clone is reclaimed, and its refusal is
		 * what keeps a Worker visible when cleanup cannot finish.
		 */
		sessionLifecycle: {
			remove: async (tend, event, ctx) => {
				/* A dismissed Worker's monitors go with it, best-effort, before
				   the clone is reclaimed. */
				await quietly(monitorActions.dismissed(event.session.id));
				return workerController.remove(tend, event, ctx);
			},
			restore: (tend, session) => workerController.restore(tend, session),
		},
		actions: {
			...boardActions,
			...(profile.prs.kind === "team" ? { babysit: {
				description: "After opening your own PR, compact this session after the turn ends, move it into PRs, and watch using the same session and checkout. Use existing user authorization; if unspecified, ask once after opening the PR. End your turn after acceptance.",
				access: "context" as const,
				input: { pr: { type: "number" as const, description: "Your authored PR number." } },
				run: (tend: Tend<WorkerRegion, WorkerCard>, input: { pr: number }, ctx: ActionProps) =>
					requestWorkerPrBabysitting({ ...tend, draw: async () => {} }, ctx, input.pr, callerOf(ctx.caller)),
			} } : {}),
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
					await publish(tend, ctx, await workerController.reconcile(tend, ctx));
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
					await publish(tend, ctx, await workerController.reconcile(tend, ctx));
					return result;
				},
			},
			cleanupClones: {
				description: "Retry cleanup for removed Workers' managed clones. Only clean checkouts with no local-only commits are removed; retained work and unknown owners are reported. No force deletion.",
				input: cleanupClonesInput,
				access: "user",
				run: async (tend: Tend<WorkerRegion, WorkerCard>, input: InferActionInput<typeof cleanupClonesInput>, ctx: ActionProps) => {
					const result = await workerController.cleanupClones(tend, ctx, input.workerIds);
					await publish(tend, ctx, await workerController.reconcile(tend, ctx));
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

			/* ————— monitors: a Worker's own watchers (docs/worker-monitors.md) ————— */
			addMonitor: {
				description:
					"Reach for this whenever you are waiting on something outside this conversation (CI, a review, a merge, a deploy, a job, a row) instead of polling or sleeping. Adds a monitor: the body of async function check(api) that Tend runs every ~30 s on this machine while you rest, mailing you when its status changes. Compiled and dry-run now; broken code is refused with the error. At most 5 per Worker. See the brian-worker-monitors skill.",
				access: "context",
				input: addMonitorInput,
				run: (tend: Tend<WorkerRegion, WorkerCard>, input: InferActionInput<typeof addMonitorInput>, ctx: ActionProps) =>
					monitorActions.add(tend, input, callerOf(ctx.caller)),
			},
			listMonitors: {
				description: "Your monitors with their last run (status, summary, data, log) and whether one is paused. The user sees every Worker's, or one Worker's by workerId.",
				access: "context",
				input: listMonitorsInput,
				run: (_tend: Tend<WorkerRegion, WorkerCard>, input: InferActionInput<typeof listMonitorsInput>, ctx: ActionProps) =>
					monitorActions.list(input, callerOf(ctx.caller)),
			},
			setMonitor: {
				description: "Disable one of your monitors, or enable it again — which also clears an auto-pause.",
				access: "context",
				input: setMonitorInput,
				run: (_tend: Tend<WorkerRegion, WorkerCard>, input: InferActionInput<typeof setMonitorInput>, ctx: ActionProps) =>
					monitorActions.set(input, callerOf(ctx.caller)),
			},
			removeMonitor: {
				description: "Delete one of your monitors. The user may delete any Worker's.",
				access: "context",
				input: monitorIdInput,
				run: (_tend: Tend<WorkerRegion, WorkerCard>, input: InferActionInput<typeof monitorIdInput>, ctx: ActionProps) =>
					monitorActions.remove(input, callerOf(ctx.caller)),
			},

			/* ————— pairing on Workers: the desk's five actions ————— */
			filesList: {
				description: "List a folder of a Worker's own workspace (its managed clone or shared checkout), without following links. User only.",
				access: "user",
				input: { sessionId: "string", root: "string", path: "string" },
				run: (tend, input: FilesListInput, ctx) => pairing(tend).list(input, ctx),
			},
			filesRead: {
				description: "Read exact UTF-8 from a file of a Worker's own workspace. User only.",
				access: "user",
				input: fileReference,
				run: (tend, input: FilesReadInput, ctx) => pairing(tend).read(input, ctx),
			},
			filesSave: {
				description: "Save up to 8 KiB of UTF-8 into a Worker's own workspace at the expected saved revision; a conflict never overwrites. User only.",
				access: "user",
				input: { ...fileReference, expectedRevision: "string", text: "string" },
				run: (tend, input: FilesSaveInput, ctx) => pairing(tend).save(input, ctx),
			},
			filesComplete: {
				description: "Complete an editor buffer of up to 8 KiB through the TypeScript server over a Worker's workspace; off, with the reason, where none is served. User only.",
				access: "user",
				input: { ...fileReference, editorId: "string", version: "number", text: "string", line: "number", column: "number" },
				run: (tend, input: FilesCompleteInput, ctx) => pairing(tend).complete(input, ctx),
			},
			filesMoved: {
				description:
					"Say that you have changed your own workspace's working tree — a checkout, a branch switch, a file written or removed. Tend watches no filesystem, so this is the only way the desk hears: Brian's file explorer lists its folders again and any file card of yours that would not open is given another chance. Call it after you put on disk something a card of yours was pointing at. It reads nothing, writes nothing and moves nothing; only your own session's tree can be said to have moved.",
				access: "context",
				input: {},
				run: (tend, _input: Record<string, never>, ctx) => pairing(tend).moved(ctx),
			},
			filesReveal: {
				description:
					"Point Brian at a file (and lines) of your own workspace as a cue on the pairing desk. This opens nothing, writes nothing and moves nothing; a new cue replaces the last. Only your own session can be cued.",
				access: "context",
				input: revealInput,
				run: (tend, input: RevealInput, ctx) => pairing(tend).reveal(input, ctx),
			},
		},
	});
};

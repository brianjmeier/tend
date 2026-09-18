import { defineContext, local, ssh, type ActionProps, type ActionSection, type ContextProps, type InferActionInput, type Tend } from "tend";

import { isForeign, withDeskFacts, workerRoot, type WorkerCard, type WorkersDraw, type WorkersProjection, type WorkspaceChoice } from "./controller";
import { babysittingOf } from "./lib/prs-babysit";
import { settingsOf as prsSettingsOf } from "./lib/prs-settings";
import { isManagedRepository, type ManagedRepository } from "./lib/managed-workspaces";
import { launchRequested } from "./lib/delegate-requests";
import { requests } from "./lib/requests";
import { callerOf } from "./lib/caller";
import { originOf } from "./lib/caller";
import { opt } from "./lib/decode";
import { boundedProse } from "./lib/durable-file";
import { quietly } from "./lib/errors";
import { createManagedCommandRunner } from "./lib/managed-command";
import { deliverMessage, deliveryOf } from "./lib/message-delivery";
import { createMonitorActions } from "./lib/monitor-actions";
import { monitorsChip, type MonitorFacts } from "./lib/monitor-facts";
import { createMonitorRunner } from "./lib/monitor-runner";
import type { WorkflowProfile } from "./lib/workflow-profile";
import { projectWorkers, workerCard } from "./lib/worker-delegation";
import { createProfileWorkers, workspaceTypeScript } from "./lib/profile-workers";
import { askActions, responseIn } from "./lib/asks-actions";
import type { Ask } from "./lib/asks";
import { asksRecord } from "./lib/asks-record";
import { replacementActions } from "./lib/context-replacement";
import { workflowActions } from "./lib/workflow-actions";
import { HANDOFF_TEXT_CHARS } from "./lib/workflow-handoff";
import type { WorkflowRecord } from "./lib/workflow-record";
import { messageInput, recipientOf, type MessageInput } from "./lib/worker-messaging";
import type { RosterEntry, WorkerRole } from "./lib/worker-roster";
import { requestTunnel, tunnelPortInput } from "./lib/tunnel-requests";
import { inboxRowsOf } from "./lib/asks-rows";
import { createDeskBackend, type DeskBackend, type DeskRoot, type RevealInput } from "./lib/desk-backend";
import type { FilesCompleteInput, FilesListInput, FilesReadInput, FilesSaveInput } from "./lib/desk-types";
import { boardActions } from "./lib/board-actions";
import { withBoardGuidance } from "./board-guidance";
import { withGcloudAuth } from "./gcloud-guidance";
import { withMonitorGuidance } from "./monitor-guidance";
import { withTendGuidance } from "./tend-guidance";
import { withWorkflowGuidance } from "./workflow-guidance";

import { mayFile, mayShape, refuse, type FilingWorker, type StewardRule } from "./lib/folder-access";
import { createFolderId, createFolderStore } from "./lib/worker-folders-store";
import {
	addFolder,
	groupWorkersBy,
	NO_FOLDERS,
	fileWorker,
	FOLDER_SORTS,
	orderFolders,
	prune,
	removeFolder,
	renameFolder,
	slotsIn,
	sortFolder,
	type FolderRecord,
	type FolderSort,
} from "./lib/worker-folders";

/** The draw: the roster's projection with its pairing facts (files,
 *  reveal), its monitors, and the folders its Workers are filed in.
 *  Folders are this context's own record — Tend core never reads a field
 *  of them (concepts.md). */
export type WorkerRegion = WorkersDraw & {
	folders?: FolderRecord;
	/** The open asks of the shared record (lib/asks): a row whose session asked reads its word and its answer off them. */
	asks?: readonly Ask[];
};

/** The one refusal with words of its own: a foreign checkout has no Files here. */
export const FOREIGN_WORKSPACE =
	"This Worker works in a foreign workspace Tend never provisioned; there are no Files to pair on.";

/** The file actions' shared input (backend-contract.md): the whole identity. */
const fileReference = { sessionId: "string", machine: "string", root: "string", path: "string" } as const;
const filesReadInput = {
	...fileReference,
	expectedRootPath: { type: "string", optional: true, description: "Refuse if the configured root no longer resolves to this canonical path." },
	expectedRevision: { type: "string", optional: true, description: "Refuse if the bytes read no longer have this SHA-256 revision." },
} as const;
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
		node: {
			type: "string",
			optional: true,
			description: "A node of your workflow to spawn the Worker straight into (background only): it is entered the moment its session lands. See the brian-worker-workflows skill.",
		},
		handoff: {
			type: "object",
			optional: true,
			description: "With node: the artefact the edge into it declares — { name, text } for a text, { name, paths } for files (absolute paths); from Workers, { name } alone names the latest one you stored with leave. Refused when the edge declares none, or declares one and this is missing.",
			properties: {
				name: { type: "string" },
				text: { type: "string", optional: true },
				paths: { type: "array", optional: true, items: { type: "string" } },
			},
		},
		refs: {
			type: "array",
			optional: true,
			description:
				"What the Worker is on — a ticket, a PR — worn as chips from the start: [{kind, id, url?}], at most eight.",
			items: { type: "object", properties: { kind: "string", id: "string", url: { type: "string", optional: true } } },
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

const doneInput = {
	summary: { type: "string", description: "What was done, in one sentence: what landed and where." },
	pr: { type: "number", optional: true, description: "Your pull request's number, when the work is on one." },
} as const;

/** Whose session is handed over: an agent's own; for the user, the one named. */
const babysitterOf = (caller: { kind: "user" } | { kind: "agent"; sessionId: string }, named: string | undefined): string => {
	if (caller.kind === "agent") return caller.sessionId;
	if (named === undefined) throw new Error("Name the Worker session to hand over.");
	return named;
};

const archiveInput = {
	workerId: {
		type: "string",
		optional: true,
		description: "Canonical id of a returned Worker to archive.",
	},
	sessionId: {
		type: "string",
		optional: true,
		description: "The Tend session id of the Worker to archive.",
	},
	slot: {
		type: "string",
		optional: true,
		description:
			"The roster slot of a Worker that never started, to reclaim the clone its lost delegation prepared. Name either a session id or a slot.",
	},
} as const;

const deleteCloneInput = { workerId: { type: "string" }, confirmDelete: { type: "boolean" } } as const;

const cleanUpInput = { sessionId: { type: "string", description: "The Tend session id of the Worker to clean up." } } as const;

const cleanupClonesInput = {
	workerIds: { type: "array", items: { type: "string" }, optional: true, description: "Worker ids to retry. Omit to check all removed Workers." },
} as const;

const folderInput = { folder: { type: "string", description: "The folder's id, as the folders read answers it." } } as const;

const fileWorkerInput = {
	workerId: {
		type: "string",
		description: "The Worker to file: its roster slot, or its Tend session id.",
	},
	folder: {
		type: "string",
		optional: true,
		description:
			"The folder's id. Omit (or send null) to take the Worker back to Unfiled.",
	},
	before: {
		type: "string",
		optional: true,
		description:
			"Put it above this Worker inside the folder; omit for no particular place. Naming a place puts the folder on Manual order.",
	},
} as const;

const groupWorkersInput = {
	by: {
		type: "string",
		description: "How the page groups its Workers — its own vocabulary (state, folder, branch, machine, none). The sidebar follows it.",
	},
} as const;

const newFolderInput = {
	label: { type: "string", description: "What the folder is called. An existing folder of that name is answered instead of a second one." },
} as const;

const renameFolderInput = { ...folderInput, label: { type: "string" } } as const;

const orderFoldersInput = {
	folders: { type: "array", items: { type: "string" }, description: "Folder ids, in the order their plates should stand." },
} as const;

const sortFolderInput = {
	folder: {
		type: "string",
		optional: true,
		description: "The folder's id. Omit to set the order every folder keeps.",
	},
	by: { type: "string", enum: [...FOLDER_SORTS], description: "The order a folder keeps." },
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

/** A repository another context names for a Worker of its own; the same set the delegate tool offers. */
const repositoryOf = (name: string): ManagedRepository => {
	if (!isManagedRepository(name)) throw new Error(`The repository is not managed here: ${name}.`);
	return name;
};

/** The session's refs with the pull request it opened added once: `#212`, at the PR's page, on PRs' desk. */
const wearPr = (tend: Tend<WorkerRegion, WorkerCard>, ctx: ActionProps, sessionId: string, pr: number, prs: { owner: string; repo: string; context: string }) => {
	const session = ctx.sessions.find((candidate) => candidate.id === sessionId);
	if (session === undefined) throw new Error("The session is not on this board.");
	const id = `#${pr}`;
	const worn = session.refs ?? [];
	if (worn.some((ref) => ref.kind === "pr" && ref.id === id)) return Promise.resolve();
	return tend.sessions.rename(sessionId, { displayName: session.displayName, refs: [...worn, { kind: "pr", id, url: `https://github.com/${prs.owner}/${prs.repo}/pull/${pr}`, target: { context: prs.context, desk: String(pr) } }] });
};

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

export const createWorkersContext = (
	profile: WorkflowProfile,
	/** A Worker this context trusts to file anyone — its own decision, in
	 *  its own source. None by default: a Worker files itself and what it
	 *  delegated (folders, decided). */
	steward: StewardRule = () => false,
) => {
	const { delegation: workerController, roster, monitors: monitorStore } = createProfileWorkers(profile);
	const prsSettings = prsSettingsOf();
	const babysitting = babysittingOf(prsSettings, { me: profile.state.contextId("workers"), prs: profile.state.contextId("prs") });
	const login = prsSettings.me;
	/* This context's inbox (lib/requests): what other contexts ask of it. */
	const inbox = requests(profile.state.contextId("workers"));
	const baseMachine = profile.execution.machine();
	/* The folders, beside the roster in this context's private state. */
	const folders = createFolderStore({ namespace: profile.state.namespace("workers") });
	/* The asks: one record shared with every context that mounts them
	   (lib/asks). Workers delivers to no ticket — a builder asks a ticket
	   through the backlog context's own `ask`. */
	const asks = asksRecord();
	/** The record as the page draws it: an unreadable record costs the
	 *  asks this draw, never the page — the next ask says why. */
	const openAsksOrNone = (): readonly Ask[] => {
		try {
			return asks.openAsks();
		} catch {
			return [];
		}
	};
	/* A request the record does not know is pi's dialog (R10): the row's
	   answer rides `sessions.respond`, the verb the desk's cards and
	   composer ride, so there is one way a dialog is answered. A denied
	   permission is `confirmed: false`, never a cancel — the agent hears
	   no, not nothing. */
	const askVerbs = askActions<WorkerRegion, WorkerCard>({
		record: asks,
		otherwise: async (tend, input) => {
			await tend.sessions.respond({ id: input.sessionId, requestId: input.requestId, response: responseIn(input) });
			return {};
		},
	});

	/* ————— a Worker changing the context that runs it (ADR 2026-09-16) ————— */
	const replacement = replacementActions<WorkerRegion, WorkerCard>({ asks });
	/* ————— a Worker's workflow: nodes it owns, on its board (workflows design v3) ————— */
	const workflows = workflowActions<WorkerRegion, WorkerCard>({
		home: profile.state.contextId("workers"),
		machine: profile.execution.machine(),
		resolveModel: (route) => profile.models.resolve(route) ?? route,
		roster,
		asks,
	});
	/* A delegate { node } is entered the moment its session lands; the loop's
	   land is the fallback. The controller sees this context's handle narrowly. */
	workerController.onLanded((tend, ctx, launched) => workflows.landed(tend as Tend<WorkerRegion, WorkerCard>, ctx, launched));
	/** The records as the page draws them: an unreadable one costs the workflows this draw, never the page. */
	const workflowsOrNone = async (): Promise<readonly WorkflowRecord[]> => (await quietly(workflows.facts())) ?? [];
	/* ————— monitors (docs/worker-monitors.md) ————— */

	const monitorRunner = createMonitorRunner({
		store: monitorStore,
		roster,
		runnerFor: (tend) => createManagedCommandRunner(tend),
	});
	const monitorActions = createMonitorActions({ store: monitorStore, roster, runner: monitorRunner });
	/* The last monitor facts the loop drew: a cue redraws with them. */
	let standingMonitors: MonitorFacts = {};
	/* The monitor chip each session's card wears, so a card is redrawn
	   only when it changed. */
	const wornChips = new Map<string, string>();
	/** A Worker's card with its monitors as one chip (R1), redrawn on change only. */
	const wearMonitors = async (tend: Tend<WorkerRegion, WorkerCard>, ctx: ContextProps, projection: WorkersProjection, monitors: MonitorFacts) => {
		const onBoard = new Set(ctx.sessions.map((session) => session.id));
		for (const worker of projection.workers) {
			const id = worker.sessionId;
			if (id === null || !onBoard.has(id)) continue;
			const worn = monitorsChip(monitors[id] ?? [])?.text ?? "";
			if ((wornChips.get(id) ?? "") === worn) continue;
			wornChips.set(id, worn);
			const card = workerCard(worker);
			await quietly(tend.sessions.draw(id, { ...card, chips: [...(card.chips ?? []), ...(worn === "" ? [] : [worn])] }));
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
	/** The rostered Worker an archive names — by session id, or a workerId that is a slot or a session — when it has a session. */
	const workerNamed = async (input: { workerId?: string; sessionId?: string }): Promise<(RosterEntry & { sessionId: string }) | null> => {
		const entries = await roster.entries();
		const entry = entries.find((candidate) => candidate.archived !== true && candidate.sessionId !== undefined && (candidate.sessionId === input.sessionId || candidate.slot === input.workerId || candidate.sessionId === input.workerId));
		return entry?.sessionId === undefined ? null : { ...entry, sessionId: entry.sessionId };
	};
	const archiveDirectly = async (tend: Tend<WorkerRegion, WorkerCard>, entry: RosterEntry & { sessionId: string }): Promise<{ slot: string; sessionId: string; role: WorkerRole }> => {
		await tend.sessions.archive(entry.sessionId);
		return { slot: entry.slot, sessionId: entry.sessionId, role: entry.role };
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
				/* A cue redraws the whole region, so it carries everything a
				   draw carries — the folders included, or a cue would quietly
				   un-group the page until the next loop. */
				cued: async (ctx) => {
					const projection = standing ?? projectWorkers(await roster.entries(), ctx.sessions);
					await tend.draw(await regionOf(projection, ctx, backend!));
				},
			});
			backends.set(tend, backend);
		}
		return backend;
	};
	/** The record as the page draws it: an unreadable record costs the
	 *  folders this draw, never the page — a filing's own refusal says why. */
	const foldersOrNone = async (): Promise<FolderRecord> => (await quietly(folders.read())) ?? NO_FOLDERS;
	/** The region as every draw carries it: the pairing facts, the monitors,
	 *  the folders, and the record's open asks — each one to Brian from a
	 *  session on this board an inbox row beside the roster's own. */
	const regionOf = async (projection: WorkersProjection, ctx: ContextProps, backend: DeskBackend): Promise<WorkerRegion> => {
		const open = openAsksOrNone();
		const facts = withDeskFacts(projection, ctx.sessions, backend);
		const [folders, workflowRecords] = await Promise.all([foldersOrNone(), workflowsOrNone()]);
		return {
			...facts,
			inbox: [...(facts.inbox ?? []), ...inboxRowsOf(open, ctx.sessions)],
			login,
			monitors: standingMonitors,
			folders,
			asks: open,
			workflows: workflowRecords,
		};
	};
	/** Every draw of the region carries the pairing facts and the monitors. */
	const publish = async (tend: Tend<WorkerRegion, WorkerCard>, ctx: ContextProps, projection: WorkersProjection) => {
		standing = projection;
		await tend.draw(await regionOf(projection, ctx, pairing(tend)));
	};
	/** A verb whose record the page draws — an ask on a row, a node's colour — redrawn the moment it answers, the same redraw `ask` earns, so the press is there when Brian looks. */
	const redrawing = (section: ActionSection<WorkerRegion, WorkerCard>): ActionSection<WorkerRegion, WorkerCard> => ({
		...section,
		run: async (tend, input, ctx) => {
			const answered = await section.run(tend, input, ctx);
			await publish(tend, ctx, standing ?? (await workerController.reconcile(tend, ctx)));
			return answered;
		},
	});

	/* ————— folders (the page's fifth grouping) ————— */

	/** The Workers the filing rules read: slot, session, and who delegated it.
	 *  The roster records a supervisor by SESSION (the forest reads it that
	 *  way too), and the rules speak in slots — so it is resolved here, once. */
	const filingWorkers = async (): Promise<readonly FilingWorker[]> => {
		const entries = await roster.entries();
		const slotBySession = new Map(
			entries.flatMap((entry) => (entry.sessionId === undefined ? [] : [[entry.sessionId, entry.slot] as const])),
		);
		return entries.map((entry) => ({
			slot: entry.slot,
			sessionId: entry.sessionId ?? null,
			supervisor: entry.supervisor === null ? null : (slotBySession.get(entry.supervisor) ?? null),
			goal: entry.goal,
		}));
	};

	/** A Worker named by slot or by session id — an agent holds its session
	 *  id and nothing else, so both are answers. */
	const slotOf = (workers: readonly FilingWorker[], workerId: string): string => {
		const found =
			workers.find((worker) => worker.slot === workerId) ??
			workers.find((worker) => worker.sessionId === workerId);
		if (found === undefined) throw new Error("No Worker here answers to that id.");
		return found.slot;
	};

	/** What the page can still see, stamped — and a filing nobody has seen
	 *  for a month forgotten. Written only when it would change, so a loop
	 *  every 30s does not rewrite the record forever. */
	const sweep = async (): Promise<void> => {
		const seen = (await filingWorkers()).map((worker) => worker.slot);
		const record = await folders.read();
		if (JSON.stringify(prune(record, seen).filed) === JSON.stringify(record.filed)) return;
		/* The read above only decides whether to write; the write itself
		   prunes the record the store hands it, so a filing that landed in
		   between is not overwritten. */
		await folders.update((held) => prune(held, seen));
	};

	/** A folder change, drawn the moment it lands so the page never waits for
	 *  the loop. The shelf's own verbs are the person's and a steward's. */
	const reshelve = async (
		tend: Tend<WorkerRegion, WorkerCard>,
		ctx: ActionProps,
		change: (record: FolderRecord) => FolderRecord,
	): Promise<FolderRecord> => {
		refuse(mayShape({ caller: ctx.caller, workers: await filingWorkers(), steward }));
		const record = await folders.update(change);
		await publish(tend, ctx, standing ?? (await workerController.reconcile(tend, ctx)));
		return record;
	};
	const guided = (agent: NonNullable<typeof baseMachine.agent>) => withGcloudAuth(withTendGuidance(withWorkflowGuidance(withMonitorGuidance(withBoardGuidance(agent)))));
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
				await babysitting.advance({
					sessions: ctx.sessions,
					compact: (id) => tend.sessions.configure({ id, compact: true }),
					move: (id) => tend.sessions.move(id, profile.state.contextId("prs")),
					revive: (id) => tend.sessions.revive(id),
					watch: async () => { throw new Error("Only PRs can bind the watch."); },
				});
				/* A Worker another context asked for (Backlog's builder) is
				   launched here as this context's own, and the request answered
				   with its slot; an unreadable inbox costs this tick's launches,
				   never the loop. */
				await quietly(launchRequested(inbox, async (request) => {
					const accepted = await workerController.enqueue(tend, ctx, {
						role: request.input.role,
						goal: request.input.goal,
						origin: { kind: "context", contextId: request.from, goal: request.input.goal.split("\n")[0] ?? request.input.goal },
						workspace: { mode: "isolated", repository: repositoryOf(request.input.workspace.repository), branch: request.input.workspace.branch },
						refs: request.input.refs,
					});
					return { slot: accepted.slot };
				}));
				const projection = await workerController.reconcile(tend, ctx);
				/* The kit's traversal lines and the Workers that landed in a
				   node this tick: neither fails the loop. */
				await quietly(workflows.settleInbox(tend, inbox));
				await quietly(roster.entries().then((entries) => workflows.land(tend, ctx, entries)));
				/* The sweep never fails the loop either: a record that will not
				   read is swept on the tick it reads again. */
				await quietly(sweep());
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
				await quietly(roster.entries().then((entries) => workflows.land(tend, ctx, entries)));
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
				/* An archived Worker's monitors go with it, best-effort, before
				   the clone is reclaimed — and its workflow, nodes and all. */
				await quietly(monitorActions.dismissed(event.session.id));
				await quietly(workflows.remove(event.session.id));
				return workerController.remove(tend, event, ctx);
			},
			restore: (tend, session) => workerController.restore(tend, session),
		},
		actions: {
			...boardActions,
			done: {
				description:
					"Say that your work is done — pushed, merged, or nowhere it needs to be — in one sentence, naming your PR when there is one (opened as a draft; PRs marks it ready after its self-review, never you). Then end your turn and wait. Brian is offered to clean this session up — archive it and delete its clone, local work included — or keeps it to babysit the PR, or replaces it with a fresh session on the PR. Never kill yourself; never call this before the work is really on GitHub and nothing in the clone is still needed.",
				input: doneInput,
				run: (tend, input: InferActionInput<typeof doneInput>, ctx) => workerController.done(ctx, input, originOf(ctx.caller)).then(async (said) => {
					await publish(tend, ctx, await workerController.reconcile(tend, ctx));
					return said;
				}),
			},
			message: {
				description:
					"Send words to another session — one of your sub-Workers, your supervisor, or a session standing in the workflow you own; the user may address any session here. Name the delivery every time, there is no default: queue lands as mail the recipient reads at its next turn boundary (a resting one is woken) — reports, answers, findings, anything that can wait for a natural pause; steer interrupts its running turn after the current tool call and redirects it now (a resting one is revived and takes it as its next turn) — only to stop or redirect work in flight. steer reaches your sub-Workers and supervisor here; a session standing in a workflow node is another context's today and takes only queue. Never call sessions.send or sessions.prompt for this.",
				access: "context",
				input: messageInput,
				run: async (tend: Tend<WorkerRegion, WorkerCard>, input: MessageInput, ctx: ActionProps) => {
					const delivery = deliveryOf(input.delivery);
					const body = boundedProse(input.body, "message", HANDOFF_TEXT_CHARS);
					const caller = callerOf(ctx.caller);
					const [entries, standing] = await Promise.all([roster.entries(), caller.kind === "agent" ? workflows.standingUnder(caller.sessionId) : []]);
					const recipient = recipientOf({ to: input.to, caller, entries, standing, sessions: ctx.sessions });
					await deliverMessage(tend.sessions, { to: recipient.sessionId, body, delivery, isAlive: recipient.isAlive });
					return { to: recipient.sessionId, delivery };
				},
			},
			babysit: {
				description: "After opening your own PR as a draft, compact this session after the turn ends, move it into PRs, and watch using the same session and checkout. The PR stays a draft: PRs' self-review lane reviews it and marks it ready — never run `gh pr ready` or mark it ready yourself. Use existing user authorization; if unspecified, ask once after opening the PR. End your turn after acceptance. The user may hand a Worker over the same way by naming its session.",
				input: { pr: { type: "number" as const, description: "Your authored PR number." }, sessionId: { type: "string" as const, optional: true, description: "For the user: the Worker session to hand over. An agent hands over only itself." } },
				run: async (tend: Tend<WorkerRegion, WorkerCard>, input: { pr: number; sessionId?: string }, ctx: ActionProps) => {
					const babysitter = babysitterOf(callerOf(ctx.caller), input.sessionId);
					const accepted = await babysitting.request(tend, ctx, input.pr, babysitter);
					/* The session wears the PR it opened from here on (the ruling:
					   the owning context sets a ref after spawn, through its
					   handle); a daemon that knows no refs keeps the handoff. */
					await quietly(wearPr(tend, ctx, babysitter, input.pr, { owner: prsSettings.owner, repo: prsSettings.repo, context: profile.state.contextId("prs") }));
					return accepted;
				},
			},
			delegate: {
				description:
					"This is the Tend delegation tool; do not call subagent. Use models for configured model ids and workerId for inspect, logs, wait, cancel, retry, and archive. Durably accept one goal for a visible Worker and return immediately; a lane in any other context may hand a task off with it — the new Worker is a peer in Workers, never that lane's child, and it does not report back; workspace provisioning and session startup continue in managed background work and resume after activation replacement. Frontline Workers are durable peers; background Workers are grouped under the Worker that delegated them. There is no Worker limit. A Worker report is its success notification. If startup fails or a Worker comes to rest without reporting, the controller durably notifies its supervisor and wakes that session if it is resting. Silence is never reported as success.",
				input: delegateInput(profile),
				/* The +: 'New worker…' in the sidebar and ⌘K; the intake answers it. */
				title: "New worker…",
				primary: true,
				/* Served to every context's agents: the PR lanes hand tasks off here. */
				access: "all",
				run: async (
					tend: Tend<WorkerRegion, WorkerCard>,
					input: InferActionInput<ReturnType<typeof delegateInput>>,
					ctx: ActionProps,
				) => {
					const sent = await workflows.delegating(tend, ctx, { role: input.role, goal: input.goal, ...opt("node", input.node), ...opt("workspace", workspaceChoice(input.workspace)), ...opt("handoff", input.handoff) });
					return workerController.enqueue(tend, ctx, {
						role: input.role,
						goal: sent.goal ?? input.goal,
						origin: originOf(ctx.caller),
						...opt("workspace", workspaceChoice(input.workspace)),
						...opt("model", input.model),
						...opt("thinkingLevel", input.thinkingLevel),
						...opt("interactive", input.interactive),
						...opt("link", input.link),
						...opt("refs", input.refs),
						...opt("node", sent.node),
						...opt("handoff", sent.handoff),
					});
				},
			},
			folders: {
				description:
					"The folders this context's Workers are filed in: each folder's id, name, the Workers in it in order, and the order it keeps — plus the unfiled. Read this before filing so you name a folder that exists.",
				input: {},
				title: "Folders",
				run: async (tend: Tend<WorkerRegion, WorkerCard>) => {
					const record = await folders.read();
					return {
						folders: record.folders.map((folder) => ({
							...folder,
							sort: record.sort[folder.id] ?? "newest",
							workers: slotsIn(record, folder.id),
						})),
						unfiled: (await filingWorkers())
							.filter((worker) => record.filed[worker.slot] === undefined)
							.map((worker) => worker.slot),
					};
				},
			},
			groupWorkers: {
				description:
					"Choose how the Workers page groups its rows. The sidebar files its rows the same way, so this is one choice for both.",
				input: groupWorkersInput,
				access: "context",
				run: (tend: Tend<WorkerRegion, WorkerCard>, input: InferActionInput<typeof groupWorkersInput>, ctx: ActionProps) =>
					reshelve(tend, ctx, (held) => groupWorkersBy(held, input.by)).then(() => ({ by: input.by })),
			},
			fileWorker: {
				description:
					"File a Worker in a folder — the page's grouping, and the sidebar's. Keep house: put each Worker you delegate in the folder for the work it belongs to, and put yourself where you belong. You may file yourself and any Worker you delegated; the folders themselves are the person's. Naming `before` places it above that Worker and puts the folder on Manual order.",
				input: fileWorkerInput,
				access: "context",
				run: async (
					tend: Tend<WorkerRegion, WorkerCard>,
					input: InferActionInput<typeof fileWorkerInput>,
					ctx: ActionProps,
				) => {
					const workers = await filingWorkers();
					const slot = slotOf(workers, input.workerId);
					refuse(mayFile({ caller: ctx.caller, slot, workers, steward }));
					const record = await folders.update((held) =>
						fileWorker(held, slot, input.folder ?? null, ...(input.before === undefined ? [] : [slotOf(workers, input.before)])),
					);
					await publish(tend, ctx, standing ?? (await workerController.reconcile(tend, ctx)));
					return { folder: record.filed[slot]?.folder ?? null, place: record.filed[slot]?.place ?? null };
				},
			},
			newFolder: {
				description:
					"Make a folder to file Workers in, or answer the one that already wears that name. Anyone here may make a folder; renaming, removing and reordering them is the person's.",
				input: newFolderInput,
				title: "New folder…",
				access: "context",
				run: async (
					tend: Tend<WorkerRegion, WorkerCard>,
					input: InferActionInput<typeof newFolderInput>,
					ctx: ActionProps,
				) => {
					let made: { id: string; label: string } | undefined;
					await folders.update((held) => {
						const next = addFolder(held, input.label, createFolderId);
						made = next.folder;
						return next.record;
					});
					await publish(tend, ctx, standing ?? (await workerController.reconcile(tend, ctx)));
					return made!;
				},
			},
			renameFolder: {
				description: "Rename a folder.",
				input: renameFolderInput,
				access: "context",
				run: (tend: Tend<WorkerRegion, WorkerCard>, input: InferActionInput<typeof renameFolderInput>, ctx: ActionProps) =>
					reshelve(tend, ctx, (held) => renameFolder(held, input.folder, input.label)).then(() => ({ folder: input.folder })),
			},
			removeFolder: {
				description:
					"Remove a folder. The Workers in it come back to Unfiled — removing a folder never archives, kills or touches a Worker.",
				input: folderInput,
				access: "context",
				run: (tend: Tend<WorkerRegion, WorkerCard>, input: InferActionInput<typeof folderInput>, ctx: ActionProps) =>
					reshelve(tend, ctx, (held) => removeFolder(held, input.folder)).then(() => ({ removed: input.folder })),
			},
			orderFolders: {
				description: "Put the folders' plates in an order.",
				input: orderFoldersInput,
				access: "context",
				run: (tend: Tend<WorkerRegion, WorkerCard>, input: InferActionInput<typeof orderFoldersInput>, ctx: ActionProps) =>
					reshelve(tend, ctx, (held) => orderFolders(held, input.folders)).then((record) => ({
						folders: record.folders.map((folder) => folder.id),
					})),
			},
			sortFolder: {
				description: "Choose the order a folder keeps: manual, name, newest, active or state.",
				input: sortFolderInput,
				access: "context",
				run: (tend: Tend<WorkerRegion, WorkerCard>, input: InferActionInput<typeof sortFolderInput>, ctx: ActionProps) =>
					reshelve(tend, ctx, (held) =>
						(input.folder === undefined ? held.folders.map((folder) => folder.id) : [input.folder]).reduce(
							(record, id) => sortFolder(record, id, input.by as FolderSort),
							held,
						),
					).then(() => ({ folder: input.folder ?? null, by: input.by })),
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
			archive: {
				description:
					"Archive a Worker that has reported and returned, preserving its record and mail while reclaiming its Tend-managed clone. A Worker may archive only its own direct background child after it returns or fails to launch; the user may archive any Worker or pending slot. Mail wakes a Worker to handle a message; archive a completed child to take it off the board and reclaim its clone.",
				input: archiveInput,
				run: async (
					tend: Tend<WorkerRegion, WorkerCard>,
					input: InferActionInput<typeof archiveInput>,
					ctx: ActionProps,
				) => {
					/* A Worker standing in a node comes home first: the daemon
					   refuses archive on a session another context holds, and
					   only move has the owner door. It is not among this tick's
					   sessions yet, so its archive is direct — the same one
					   path, this context's lifecycle hook and all. */
					const named = await workerNamed(input);
					const cameHome = named !== null && (await workflows.comeHome(tend, ctx, named.sessionId));
					const result = cameHome ? await archiveDirectly(tend, named) : await workerController.archive(tend, ctx, input, originOf(ctx.caller));
					await publish(tend, ctx, await workerController.reconcile(tend, ctx));
					return result;
				},
			},
			cleanUp: {
				description:
					"End a Worker that said it is done: archive it through the one lifecycle path and delete its clone, local work included, with the clones of the background subworkers the archive takes along. A clone another session still works in stays with that session. User only.",
				input: cleanUpInput, access: "user",
				run: async (tend: Tend<WorkerRegion, WorkerCard>, input: InferActionInput<typeof cleanUpInput>, ctx: ActionProps) => {
					/* The Worker and the sub-workers standing in its nodes come
					   home first, so the hook's cascade finds every one of them
					   here when it archives. */
					for (const sessionId of await workflows.standingUnder(input.sessionId)) await workflows.comeHome(tend, ctx, sessionId);
					const result = await workerController.cleanUp(tend, ctx, input);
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

			/* An agent's question with an answer slot (lib/asks): recorded,
			   drawn on its row, answered there, and delivered as mail. Drawn
			   the moment it lands, so the row never waits for the loop. */
			ask: {
				...askVerbs.ask,
				run: async (tend: Tend<WorkerRegion, WorkerCard>, input: never, ctx: ActionProps) => {
					const asked = await askVerbs.ask.run(tend, input, ctx);
					await publish(tend, ctx, standing ?? (await workerController.reconcile(tend, ctx)));
					return asked;
				},
			},
			/* The row's answer (R10): one verb — a request the record knows is
			   answered on the record and mailed to the asker; any other is
			   pi's dialog over `sessions.respond`. User only: Tend relays an
			   answer, never gives one. */
			answer: {
				...askVerbs.answer,
				run: async (tend: Tend<WorkerRegion, WorkerCard>, input: never, ctx: ActionProps) => {
					const answered = await askVerbs.answer.run(tend, input, ctx);
					await publish(tend, ctx, standing ?? (await workerController.reconcile(tend, ctx)));
					return answered;
				},
			},

			/* ————— a port on Brian's Mac: the ask is a mailbox line the Mac's tunnels context drains ————— */
			requestTunnel: {
				description: "Ask Brian's Mac to forward a devbox port so http://localhost:<port> opens there. The Mac's tunnels context serves the request within 60 s; you cannot read the outcome yourself.",
				access: "all",
				input: tunnelPortInput,
				run: (tend: Tend<WorkerRegion, WorkerCard>, input: { port: number }) => requestTunnel(createManagedCommandRunner(tend), "open", input.port),
			},
			releaseTunnel: {
				description: "Ask Brian's Mac to stop forwarding a devbox port.",
				access: "all",
				input: tunnelPortInput,
				run: (tend: Tend<WorkerRegion, WorkerCard>, input: { port: number }) => requestTunnel(createManagedCommandRunner(tend), "close", input.port),
			},

			/* ————— the context's own source, behind one press (brian-worker-tend-changes) ————— */
			contextSource: replacement.contextSource,
			replaceContext: redrawing(replacement.replaceContext),
			landReplacement: replacement.landReplacement,

			/* ————— a Worker's workflow: nodes it owns, moved through on its board (brian-worker-workflows) ————— */
			define: redrawing(workflows.define),
			lock: redrawing(workflows.lock),
			enter: redrawing(workflows.enter),
			promote: redrawing(workflows.promote),
			landPromotion: redrawing(workflows.landPromotion),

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
				input: filesReadInput,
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

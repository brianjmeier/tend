import type { StationIo } from "./lib/station-io";
import type { KitTimers } from "tend/kit";
import { type ActionProps, type ActionSection, type StationProps, type InferActionInput, type Tend } from "tend";

import {
	addMonitorInput,
	archiveInput,
	archiveNameOf,
	deleteInput,
	delegateInput,
	doneInput,
	listMonitorsInput,
	monitorIdInput,
	setMonitorInput,
	workspaceChoice,
	workerTranscriptInput,
	replyToWorkerInput,
	prestartInput,
	draftInput,
	draftWordsInput,
	proposalInput,
	type DelegateInput,
} from "./action-inputs";
import { isForeign, withDeskFacts, workerRoot, type WorkerCard, type WorkerRegion, type WorkersProjection, type WorkerSummary } from "./controller";
import { deskActions } from "./desk-actions";
import { folderActions } from "./folder-actions";
import { babysittingOf } from "./lib/babysit";
import { settingsOf as prsSettingsOf } from "./lib/prs-settings";
import { isManagedRepository, type ManagedRepository } from "./lib/managed-workspaces";
import { DELEGATE, launchRequested } from "./lib/delegate-requests";
import { answerCarried, legacyQueue, legacyRequestsRoot } from "./lib/legacy-requests";
import { isStillPending, refuseUnread, settleOnce } from "./lib/request-pass";
import { answerTidy, isConfirmed, TIDY, type ConfirmedKind, type Tidy, type TidyProposal, type TidyResult } from "./lib/tidy-requests";
import { messageOf } from "./lib/errors";
import { agentSessionOf, callerOf, handOf, originOf, type Caller } from "./lib/caller";
import { opt } from "./lib/decode";
import { quietly } from "./lib/errors";

import { recoverGitHubRequests } from "./lib/github-requests";
import { createClaudeCodeAction } from "./lib/claude-code-action";
import { createMonitorActions } from "./monitors/monitor-actions";
import { monitorsChip, type MonitorFacts } from "./monitors/monitor-facts";
import { createMonitorRunner } from "./monitors/monitor-runner";
import type { WorkflowProfile } from "./lib/workflow-profile";
import { LOGIN_NOT_CONFIGURED } from "./lib/workflow-settings";
import { projectWorkers, workerCard } from "./lib/worker-delegation";
import { DRAFT_GOAL } from "./lib/worker-drafts";
import { admissionPolicyOf, createProfileWorkers, defineWorkerStation, workspaceTypeScript } from "./lib/profile-workers";
import { answerIn, askActions } from "./lib/asks-actions";
import type { Ask } from "./lib/asks";
import { asksPath, asksRecord } from "./lib/asks-record";
import { stateRoot } from "./lib/private-state";
import { replacementActions, replacementsPath, replacementsRecord } from "./replacement/station-replacement";
import { workflowActions } from "./workflows/workflow-actions";
import { workflowRecords } from "./workflows/workflow-record";
import { relationTagsOf } from "./mail-relations";
import type { RosterEntry } from "./lib/worker-roster";
import { clonesOwnedBy, handingOver, takingOver } from "./lib/clone-transfer";
import { requestTunnel, tunnelPortInput } from "./lib/tunnel-requests";
import { createDeskBackend, type DeskBackend, type DeskRoot } from "./lib/desk-backend";
import { boardActions } from "tend/kit";
import { dayFactsOf, dayFoldersOf } from "./day-feed";
import { dayWorkerFeedRoot, publishDayWorkerFeed } from "./lib/day-worker-feed";
import type { StewardRule } from "./folders/folder-access";
import { createFolderStore } from "./folders/worker-folders-store";
import { NO_FOLDERS, type FolderRecord } from "./folders/worker-folders";
import { recoveryActions } from "./lib/recovery-actions";
import { createTidyStore, type DaySuggestion } from "./tidy-proposals";
import { WORKERS_SETTINGS } from "./settings";
import { createDatabases, databaseInput, refuseDatabaseDrift, type DatabaseHolder } from "./database";
import { installSupabaseShim, shimDirectoryOf } from "./supabase-shim";
import { DATABASE_CONFIGURE, type LeaseMode } from "./lib/pantry-protocol";
import { createWorkerRoster, defaultRosterRoot } from "./lib/worker-roster";
import { databaseWritesOf } from "./lib/database-writes";
import { guidedMachine } from "./worker-program";
import { workerInteractionFor } from "./worker-interaction";
import type { ActionEffect } from "tend";
import { titled } from "./lib/action-titles";

/** What acts outside Tend or deletes something (DAY-05 answer 3), by this station's own word. */
const WORKERS_EFFECTS: Readonly<Record<string, ActionEffect>> = {
	archive: "deletes",
	delete: "deletes",
	removeFolder: "deletes",
	confirmTidy: "deletes",
};

/** Whether a rostered Worker is the one an archive's name names; a slot names a Worker that never started, so no session. */
const NAMED_BY: Readonly<Record<InferActionInput<typeof archiveInput>["by"], (candidate: RosterEntry, id: string) => boolean>> = {
	workerId: (candidate, id) => candidate.slot === id || candidate.sessionId === id,
	sessionId: (candidate, id) => candidate.sessionId === id,
	slot: () => false,
};

/** Every agent-callable action's title (DAY-05 answer 5), applied by lib/action-titles. */
const WORKERS_TITLES: Readonly<Record<string, string>> = {
	babysit: "Babysit a pull request",
	groupWorkers: "Group the Workers page",
	fileWorker: "File a Worker in a folder",
	renameFolder: "Rename a folder",
	removeFolder: "Remove a folder",
	sortFolder: "Sort a folder",
	models: "List the models",
	stopTree: "Stop a Worker tree's work",
	archive: "Archive a Worker",
	delete: "Delete an archived Worker",
	newWorker: "Open a New worker draft",
	prestart: "Start a New worker draft",
	holdDraftWords: "Keep a draft's typed words",
	discardDraft: "Discard a New worker draft",
	restDraft: "Rest a New worker draft",
	reviveDraft: "Bring a New worker draft back",
	next: "Move on to the next workflow stage",
	leave: "Leave a workflow stage",
	confirmTidy: "Do Day's tidy proposal",
	dismissTidy: "Let Day's tidy proposal go",
	ask: "Ask a question",
	answer: "Answer an ask",
	readWorkerTranscript: "Read a Worker's conversation",
	replyToWorker: "Reply to a Worker",
	stationSource: "Copy a station's source",
	replaceStation: "Stage a station change",
	landReplacement: "Land a station change",
	filesList: "List a Worker's files",
	filesStatus: "Read a Worker's changes",
	filesIndex: "Index a Worker's files",
	filesGrep: "Search a Worker's files",
	filesSymbols: "List a file's symbols",
	filesRead: "Read a Worker's file",
	filesSave: "Save a Worker's file",
	filesComplete: "Complete a path in a Worker",
};

export type { WorkerRegion } from "./controller";

/** The request kinds Workers' protocols read: a delegation, Day's tidy proposals, and Pantry's configure when its switch is on. */
const workersReads = (profile: WorkflowProfile): readonly string[] => (profile.providers.pantry ? [DELEGATE, TIDY, DATABASE_CONFIGURE] : [DELEGATE, TIDY]);
/** What a stale call of the retired `message` action hears, for one alpha. */
export const MESSAGE_GONE =
	"actions.workers.message is gone. Send mail with sessions.send { id, body, delivery } — it reaches any session on this daemon, and a report to your supervisor is any mail you send it.";

/** What Workers reads from outside itself, bound by `tend.station.ts`. */
export type WorkersIo = {
	/** The station's clock: the instant, in epoch milliseconds, and the timers waits are armed on. */
	readonly clock: KitTimers;
	readonly wait: StationIo["wait"];
	readonly processes: StationIo["processes"];
	readonly newId: StationIo["newId"];
	/** The HTTP a monitor's checker reaches. */
	readonly fetch: typeof fetch;
	/** Where every state root this station keeps or reads stands. */
	readonly environment: Readonly<Record<string, string | undefined>>;
};

/** The one refusal with words of its own: a foreign checkout has no Files here. */
export const FOREIGN_WORKSPACE =
	"This Worker works in a foreign workspace Tend never provisioned; there are no Files to pair on.";

/** The person's Mac-tunnel verbs — the ask is a mailbox line the Mac's tunnels station drains — registered only when the station's tunnels switch is on. */
const tunnelActions = (profile: WorkflowProfile): Record<string, ActionSection<WorkerRegion, WorkerCard>> =>
	profile.providers.tunnels
		? {
				requestTunnel: {
					description: "Ask the person's Mac to forward a devbox port so http://localhost:<port> opens there. The Mac's tunnels station serves the request within 60 s; you cannot read the outcome yourself.",
					access: "all" as const,
					input: tunnelPortInput,
					run: (tend: Tend<WorkerRegion, WorkerCard>, input: { port: number }) => requestTunnel(profile.execution.commands(tend), "open", input.port),
				},
				releaseTunnel: {
					description: "Ask the person's Mac to stop forwarding a devbox port.",
					access: "all" as const,
					input: tunnelPortInput,
					run: (tend: Tend<WorkerRegion, WorkerCard>, input: { port: number }) => requestTunnel(profile.execution.commands(tend), "close", input.port),
				},
			}
		: {};

const modeOf = (mode: string | undefined): LeaseMode => (mode === "isolated" ? "isolated" : "shared");

/** Whose session is handed over: an agent's own; for the user, the one named. */
const babysitterOf = (caller: Caller, named: string | undefined): string => {
	if (caller.kind === "agent") return caller.sessionId;
	if (named === undefined) throw new Error("Name the Worker session to hand over.");
	return named;
};

/** The session's refs with the pull request it opened added once: `#212`, at the PR's page, on PRs' desk. */
const wearPr = (tend: Tend<WorkerRegion, WorkerCard>, ctx: ActionProps, sessionId: string, pr: number, prs: { owner: string; repo: string; station: string }) => {
	const session = ctx.sessions.find((candidate) => candidate.id === sessionId);
	if (session === undefined) throw new Error("The session is not on this board.");
	const id = `#${pr}`;
	const worn = session.refs ?? [];
	if (worn.some((ref) => ref.kind === "pr" && ref.id === id)) return Promise.resolve();
	return tend.sessions.rename(sessionId, { displayName: session.displayName, refs: [...worn, { kind: "pr", id, url: `https://github.com/${prs.owner}/${prs.repo}/pull/${pr}`, target: { station: prs.station, desk: String(pr) } }] });
};

export const createWorkersStation = (
	profile: WorkflowProfile,
	io: WorkersIo,
	/** A Worker this station trusts to file anyone — its own decision, in
	 *  its own source. None by default: a Worker files itself and what it
	 *  delegated (folders, decided). */
	steward: StewardRule = () => false,
) => {
	const id = profile.state.stationId("workers");
	const { environment } = io;
	const now = (): number => io.clock.now();
	const stamp = (): string => new Date(now()).toISOString();
	const sleep = io.wait;
	const dayFeedRoot = dayWorkerFeedRoot(environment, profile.state.namespace("workers"));
	const machine = guidedMachine(profile);
	const prsId = profile.state.stationId("prs");
	const { delegation: workerController, roster, monitors: monitorStore, cloneNamespace } = createProfileWorkers(profile, {
		environment,
		now,
		machine,
		runnerFor: (tend) => profile.execution.commands(tend as Tend<WorkerRegion, WorkerCard>, { githubRequests: { to: prsId } }),
	});
	const claudeCode = createClaudeCodeAction<WorkerRegion, WorkerCard>(roster, { runnerFor: profile.execution.commands, environment });
	const prsSettings = prsSettingsOf(environment, profile.identity.login, profile.repositories.catalog);
	const babysitting = babysittingOf(prsSettings, { me: id, prs: profile.state.stationId("prs") }, profile.repositories.catalog, cloneNamespace, environment, profile.execution.commands);
	const login = profile.identity.login;
	/* The folders, beside the roster in this station's private state. */
	const folders = createFolderStore({ namespace: profile.state.namespace("workers"), environment });
	/* Day's confirmed tidy proposals (rulings 9, 10): the acts Brian presses row by row, beside the roster. */
	const tidy = createTidyStore({ namespace: profile.state.namespace("workers"), environment });
	/* Only Day's assistant proposes a tidy; Brian confirms each row here. */
	const tidyPolicy = { asker: profile.state.stationId("day") };
	/* The asks: one record shared with every station that mounts them
	   (lib/asks). Workers delivers to no ticket — a builder asks a ticket
	   through the backlog station's own `ask`. */
	const asks = asksRecord({ path: asksPath(environment), now: stamp });
	/** The record as the page draws it: an unreadable record costs the
	 *  asks this draw, never the page — the next ask says why. */
	const openAsksOrNone = (): readonly Ask[] => {
		try {
			return asks.openAsks();
		} catch {
			return [];
		}
	};
	const interactionFor = (ctx: ActionProps) => workerInteractionFor(ctx, {
		openAsks: asks.openAsks,
		isRostered: async (sessionId) => (await workerNamed({ by: "sessionId", id: sessionId })) !== null,
	});
	/* A request the record does not know is pi's dialog (R10): the row's
	   answer rides `sessions.respond`, the verb the desk's cards and
	   composer ride, so there is one way a dialog is answered. The row's
	   common answer object names the program's own option by value: a
	   denied permission is that option, never a cancel — the agent hears
	   no, not nothing. */
	const askVerbs = askActions<WorkerRegion, WorkerCard>({
		record: asks,
		now: stamp,
		audienceFor: (ctx) => interactionFor(ctx).answers,
		otherwise: async (tend, input) => {
			await tend.sessions.respond({ id: input.sessionId, requestId: input.requestId, answer: answerIn(input) });
			return {};
		},
	});

	/* ————— a Worker changing the station that runs it (ADR 2026-09-16) ————— */
	const replacement = replacementActions<WorkerRegion, WorkerCard>({ asks, environment, record: replacementsRecord({ path: replacementsPath(environment), now: stamp }) });
	/* ————— a Worker's workflow: stage boxes on its board, each a station its sub-Workers work in ————— */
	const workflows = workflowActions<WorkerRegion, WorkerCard>({ home: id, machine, offeredPrograms: admissionPolicyOf(profile, machine).offeredPrograms, records: workflowRecords({ root: stateRoot(environment, "workflows") }), roster, now: stamp });
	/* The controller sees this station's handle narrowly. */
	workerController.onLanded((tend, _ctx, launched) => workflows.landed(tend as Tend<WorkerRegion, WorkerCard>, launched));
	/* ————— monitors (docs/worker-monitors.md) ————— */

	const monitorRunner = createMonitorRunner({
		store: monitorStore,
		roster,
		runnerFor: (tend) => profile.execution.commands(tend as Tend<WorkerRegion, WorkerCard>, { githubRequests: { to: prsId } }),
		clock: io.clock,
		fetch: io.fetch,
	});
	const monitorActions = createMonitorActions({ store: monitorStore, roster, runner: monitorRunner, now: stamp });
	/* The last monitor facts the loop drew: a cue redraws with them. */
	let standingMonitors: MonitorFacts = {};
	/* The chips each session's card wears beyond its own, so a card is
	   redrawn only when they changed. */
	const wornChips = new Map<string, string>();
	/** A Worker's card with its monitors as one chip (R1) and its wait for a database as another, redrawn on change only. */
	const wearChips = async (tend: Tend<WorkerRegion, WorkerCard>, ctx: StationProps, projection: WorkersProjection, monitors: MonitorFacts, waiting: ReadonlyMap<string, string>) => {
		const onBoard = new Set(ctx.sessions.map((session) => session.id));
		const isOnBoard = (worker: WorkerSummary): worker is WorkerSummary & { sessionId: string } => worker.sessionId !== null && onBoard.has(worker.sessionId);
		const chipsOf = (sessionId: string): string[] => [monitorsChip(monitors[sessionId] ?? [])?.text ?? "", waiting.get(sessionId) ?? ""].filter((chip) => chip !== "");
		const wearing = projection.workers.filter(isOnBoard).map((worker) => ({ worker, worn: chipsOf(worker.sessionId) }));
		const hasChanged = ({ worker, worn }: (typeof wearing)[number]): boolean => wornChips.get(worker.sessionId) !== worn.join("\n");
		for (const { worker, worn } of wearing.filter(hasChanged)) {
			wornChips.set(worker.sessionId, worn.join("\n"));
			const card = workerCard(worker);
			await quietly(tend.sessions.draw(worker.sessionId, { ...card, chips: [...(card.chips ?? []), ...worn] }));
		}
	};

	/* ————— databases from the Pantry station (backlog/pantry/design.md) ————— */
	/* A PRs session stands in a checkout too (a reviewer's, a babysitter's): it is found on PRs' roster. */
	const prsRoster = createWorkerRoster({ root: defaultRosterRoot(environment, profile.state.namespace("prs")), catalog: profile.repositories.catalog });
	const standingIn = async (): Promise<DatabaseHolder[]> => {
		const holders: DatabaseHolder[] = [];
		for (const [station, held] of [[id, roster], [prsId, prsRoster]] as const) {
			for (const entry of await held.entries()) {
				const workspace = entry.workspace;
				if (entry.archived !== true && entry.sessionId !== undefined && workspace !== undefined && "cwd" in workspace) {
					holders.push({ sessionId: entry.sessionId, station, cwd: workspace.cwd, ...(workspace.mode === "isolated" ? { repository: workspace.repository } : {}) });
				}
			}
		}
		return holders;
	};
	const holderOf = async (sessionId: string): Promise<DatabaseHolder | null> => (await standingIn()).find((holder) => holder.sessionId === sessionId) ?? null;
	const databases = createDatabases({
		pantry: profile.state.stationId("pantry"),
		workers: id,
		holderOf,
		liveHolders: async () => [...new Set((await standingIn()).map((holder) => holder.sessionId))],
		writes: databaseWritesOf(profile, environment),
		newId: io.newId,
		sleep,
		now,
	});
	/** The database verbs, registered only when the station's Pantry switch is on. Published like delegate, so PRs' reviewers lease through the same tool. */
	const databaseActions = (): Record<string, ActionSection<WorkerRegion, WorkerCard>> =>
		profile.providers.pantry
			? {
					database: {
						description: "Get a local database for your checkout from the Pantry station and point your clone's .env at it; answers with the URLs. Call it before running the app, tests or migrations, and again after changing a migration. mode isolated for migrations, resets, truncation or bulk data. Never run supabase start/stop/status/db reset yourself. See the worker-databases skill.",
						access: "all" as const,
						input: databaseInput,
						run: (tend: Tend<WorkerRegion, WorkerCard>, input: { mode?: string }, ctx: ActionProps) =>
							databases.ask(tend.requests, agentSessionOf(ctx.caller, "A database is asked for by the Worker that needs it."), modeOf(input.mode)),
					},
					releaseDatabase: {
						description: "Give back every database you hold from the Pantry station (an isolated one is dropped).",
						access: "all" as const,
						input: {},
						run: (tend: Tend<WorkerRegion, WorkerCard>, _input: unknown, ctx: ActionProps) =>
							databases.release(tend.requests, agentSessionOf(ctx.caller, "A database is released by the Worker that holds it.")),
					},
				}
			: {};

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
	const workerNamed = async (input: InferActionInput<typeof archiveInput>): Promise<(RosterEntry & { sessionId: string }) | null> => {
		const isNamedBy = (candidate: RosterEntry): candidate is RosterEntry & { sessionId: string } =>
			candidate.archived !== true && candidate.sessionId !== undefined && NAMED_BY[input.by](candidate, input.id);
		return (await roster.entries()).find(isNamedBy) ?? null;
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
				commands: profile.execution.commands(tend),
				runtime: io,
				rootFor,
				typescriptFor: (root) => workspaceTypeScript(profile, root),
				/* A cue redraws the whole region, so it carries everything a
				   draw carries — the folders included, or a cue would quietly
				   un-group the page until the next loop. */
				cued: async (ctx) => {
					const projection = standing ?? projectWorkers(await roster.entries(), ctx.sessions);
					await tend.draw(await regionOf(tend, projection, ctx));
				},
			});
			backends.set(tend, backend);
		}
		return backend;
	};
	/** The record as the page draws it: an unreadable record costs the
	 *  folders this draw, never the page — a filing's own refusal says why. */
	const foldersOrNone = async (): Promise<FolderRecord> => (await quietly(folders.read())) ?? NO_FOLDERS;
	/** Day's proposals as the page draws them: an unreadable record costs the rows this draw, never the page. */
	const suggestionsOrNone = async (projection: WorkersProjection): Promise<readonly DaySuggestion[]> => (await quietly(tidy.suggestions(projection.workers))) ?? [];
	/** The region as every draw carries it: the pairing facts, the monitors,
	 *  the folders, and the record's open asks. */
	const regionOf = async (tend: Tend<WorkerRegion, WorkerCard>, projection: WorkersProjection, ctx: StationProps): Promise<WorkerRegion> => {
		const open = openAsksOrNone();
		const facts = withDeskFacts(projection, ctx.sessions, pairing(tend));
		const [folders, suggestions] = await Promise.all([foldersOrNone(), suggestionsOrNone(projection)]);
		/* An unset optional fact is left out, never carried as undefined: the
		   daemon refuses a draw JSON cannot carry, and a fresh install ships no
		   login and no repository (LD-09). */
		const defaultRepository = profile.repositories.default;
		return {
			...facts,
			...(login === undefined ? {} : { login }),
			monitors: standingMonitors,
			folders,
			tidy: suggestions,
			asks: open,
			repositories: profile.repositories.allowed,
			...(defaultRepository === undefined ? {} : { defaultRepository }),
			machine: machine.transport === "local" ? "local" : machine.host,
		};
	};
	/** Every draw of the region carries the pairing facts and the monitors. */
	const publish = async (tend: Tend<WorkerRegion, WorkerCard>, ctx: StationProps, projection: WorkersProjection) => {
		standing = projection;
		/* An unreadable folder record publishes no folders at all, so Day reads them as unknown rather than as none. */
		const [held, filed] = await Promise.all([quietly(tidy.held()), quietly(folders.read())]);
		const at = now();
		const facts = dayFactsOf(projection, ctx.sessions, openAsksOrNone(), at, held ?? [], filed ?? NO_FOLDERS);
		await publishDayWorkerFeed(dayFeedRoot, facts, at, filed === undefined ? undefined : dayFoldersOf(filed));
		await tend.draw(await regionOf(tend, projection, ctx));
	};
	/** The page with the roster as it stands, its drafts included, without a reconcile pass: a draft is answered at once.
	 *  Drafts are off the rows, so the Day feed they would rewrite stands as it is. */
	const drafted = async (tend: Tend<WorkerRegion, WorkerCard>, ctx: StationProps) => {
		standing = projectWorkers(await roster.entries(), ctx.sessions, standing?.cleanupFailures ?? []);
		await tend.draw(await regionOf(tend, standing, ctx));
	};
	const prestart = async (tend: Tend<WorkerRegion, WorkerCard>, input: InferActionInput<ReturnType<typeof prestartInput>>, ctx: ActionProps) => {
		const selected = await workerController.validateSelection(tend, ctx, { program: ctx.start?.program });
		const accepted = await workerController.enqueue(tend, ctx, {
			role: "frontline",
			goal: DRAFT_GOAL,
			origin: originOf(ctx.caller),
			...opt("program", ctx.start?.program),
			...opt("workspace", workspaceChoice(input.workspace)),
			...opt("link", input.link),
			interactive: true,
			provisional: true,
			requestId: input.requestId,
		}, selected);
		await drafted(tend, ctx);
		return accepted;
	};
	/** The page again from the projection this activation last drew; reconciled afresh only before the first tick. */
	const redrawn = async (tend: Tend<WorkerRegion, WorkerCard>, ctx: StationProps) => publish(tend, ctx, standing ?? (await workerController.settle(tend, ctx)));
	/** The page from a fresh reconcile: the verb changed what the roster holds. */
	const reconciled = async (tend: Tend<WorkerRegion, WorkerCard>, ctx: StationProps) => publish(tend, ctx, await workerController.settle(tend, ctx));
	const republishing = (section: ActionSection<WorkerRegion, WorkerCard>, republish: typeof redrawn): ActionSection<WorkerRegion, WorkerCard> => ({
		...section,
		run: async (tend, input, ctx) => {
			const answered = await section.run(tend, input, ctx);
			await republish(tend, ctx);
			return answered;
		},
	});
	/** A verb whose record the page draws — an ask on a row — redrawn the moment it answers, the same redraw `ask` earns, so the press is there when the person looks. */
	const redrawing = (section: ActionSection<WorkerRegion, WorkerCard>): ActionSection<WorkerRegion, WorkerCard> => republishing(section, redrawn);
	/** A verb that changed the roster — an archive, a clean-up — reconciled and redrawn the moment it answers. */
	const reconciling = (section: ActionSection<WorkerRegion, WorkerCard>): ActionSection<WorkerRegion, WorkerCard> => republishing(section, reconciled);

	/** A repository another station names for a Worker of its own; the same set the delegate tool offers. */
	const repositoryOf = (name: string): ManagedRepository => {
		if (!isManagedRepository(name, profile.repositories.catalog)) throw new Error(`The repository is not managed here: ${name}.`);
		return name;
	};

	/** A Worker another station asked for (Backlog's builder, Day's Start) is launched
	 *  here as this station's own, admitted once per request id, and the request answered with its slot;
	 *  an unreadable inbox costs this tick's launches, never the loop. */
	const launchRequests = (tend: Tend<WorkerRegion, WorkerCard>, ctx: StationProps) =>
		launchRequested({ tend, ctx }, async (request) => {
			const accepted = await workerController.enqueue(tend, ctx, {
				role: request.input.role,
				goal: request.input.goal,
				origin: { kind: "station", stationId: request.from.kind === "station" ? request.from.stationId : id, goal: request.input.goal.split("\n")[0] ?? request.input.goal },
				workspace: request.input.workspace.mode === "conversation"
					? { mode: "conversation" }
					: { mode: "isolated", repository: repositoryOf(request.input.workspace.repository), branch: request.input.workspace.branch },
				refs: request.input.refs,
				requestId: request.id,
			});
			return { slot: accepted.slot };
		});
	/** One of Day's proposals: a folder act applied now, or a row raised for Brian's press — each answered, a refusal saying why. */
	const tidyResultOf = async (proposal: TidyProposal, projection: WorkersProjection): Promise<TidyResult> => {
		if (isConfirmed(proposal)) return tidy.record(proposal, projection.workers, stamp());
		try {
			await shelf.applyDirect(proposal);
			return { id: proposal.id, state: "applied" };
		} catch (error) {
			return { id: proposal.id, state: "refused", reason: messageOf(error) };
		}
	};
	/** A tidy's proposals in Day's order, so a folder made first can be filed into by name. */
	const applyTidy = (projection: WorkersProjection) => async (asked: Tidy): Promise<TidyResult[]> => {
		const results: TidyResult[] = [];
		for (const proposal of asked.proposals) results.push(await tidyResultOf(proposal, projection));
		return results;
	};
	/** Each tidy Day asked is applied or raised over the Workers standing now and answered per proposal, or refused whole saying why. */
	const settleTidies = async (tend: Tend<WorkerRegion, WorkerCard>, ctx: StationProps, projection: WorkersProjection) => {
		for (const request of ctx.requests.filter((candidate) => candidate.kind === TIDY)) {
			if (await isStillPending(tend.requests, request.id)) await settleOnce(tend.requests, request.id, await answerTidy(request, tidyPolicy, applyTidy(projection)));
		}
	};

	type Handle = Tend<WorkerRegion, WorkerCard>;
	const archiveWorker = (tend: Handle, input: InferActionInput<typeof archiveInput>, ctx: ActionProps) =>
		workerController.archive(tend, ctx, archiveNameOf(input), originOf(handOf(ctx.caller, ctx.sessions)));
	/* Tend's Delete, reachable as an action: a Worker's record goes, live
	   or archived, and the removal hook takes its clone with it, local work
	   included. */
	const deleteWorker = async (tend: Handle, input: InferActionInput<typeof deleteInput>) => {
		if (input.confirmed !== true) throw new Error("Confirm deleting the Worker's record and its clone, local work included.");
		const isNamedAs = (candidate: RosterEntry): candidate is RosterEntry & { sessionId: string } =>
			candidate.sessionId !== undefined && (candidate.slot === input.workerId || candidate.sessionId === input.workerId);
		const entry = (await roster.entries()).find(isNamedAs);
		if (entry === undefined) throw new Error(`No Worker here answers to ${input.workerId}.`);
		await tend.sessions.delete(entry.sessionId);
		return { slot: entry.slot, sessionId: entry.sessionId };
	};
	/** Where a fresh session works: the same checkout, or no checkout for a conversation. */
	const sameWorkspace = (entry: RosterEntry): { mode: "attached"; cwd: string } | { mode: "conversation" } => {
		if (entry.workspace === undefined || entry.workspace.mode === "foreign") throw new Error("That Worker has no workspace Tend keeps to start afresh in.");
		return "cwd" in entry.workspace ? { mode: "attached", cwd: entry.workspace.cwd } : { mode: "conversation" };
	};
	/* Ruling 9 (2026-09-30): a fresh session is a new Worker on the same
	   goal, route and refs, in the same checkout and folder — like /new. The
	   old one takes an ordinary archive, its clone kept because the new one
	   works in it; its background sub-workers too, their local work kept. Answer 8 (2026-10-01): it opens on a
	   blank conversation, no brief — it reads the goal itself. */
	/** The new Worker takes the old one's clone over before the old one is archived: one owner per clone (ADR 2026-10-01). */
	const handOverClone = (from: string, to: string): Promise<void> =>
		roster.mutate((entries) => {
			const giver = entries.find((entry) => entry.slot === from);
			const clones = giver === undefined ? [] : clonesOwnedBy(giver, cloneNamespace);
			return {
				entries: entries.map((entry) => {
					if (entry.slot === to) return clones.reduce(takingOver, entry);
					if (entry.slot === from) return handingOver(entry);
					return entry;
				}),
				result: undefined,
			};
		});
	const startAfresh = async (tend: Handle, slot: string, ctx: ActionProps) => {
		const named = await workerNamed({ by: "workerId", id: slot });
		if (named === null) throw new Error("That Worker has no session left to start afresh.");
		const recipe = named.recipe ?? named.launch;
		const fresh = await workerController.delegate(tend, ctx, {
			role: "frontline",
			goal: named.goal,
			origin: named.origin,
			workspace: sameWorkspace(named),
			...opt("program", recipe?.program),
			...opt("model", recipe?.model),
			...opt("thinkingLevel", recipe?.thinkingLevel),
			interactive: true,
			...opt("refs", recipe?.refs),
		});
		await quietly(shelf.carryFiling(named.slot, fresh.slot));
		await handOverClone(named.slot, fresh.slot);
		await archiveWorker(tend, { by: "workerId", id: named.slot }, ctx);
		return { slot: fresh.slot, sessionId: fresh.sessionId, replaced: named.slot };
	};
	/** The act each kind of Day's confirmed proposal names, done as the person's own press does it. */
	const TIDY_ACTS: Record<ConfirmedKind, (tend: Handle, slot: string, ctx: ActionProps) => Promise<unknown>> = {
		fresh: startAfresh,
		archive: (tend, slot, ctx) => archiveWorker(tend, { by: "workerId", id: slot }, ctx),
		delete: (tend, slot) => deleteWorker(tend, { workerId: slot, confirmed: true }),
	};

	/* ————— folders (the page's fifth grouping) ————— */
	const shelf = folderActions({ roster, folders, steward, redrawn, redrawing, now });

	return defineWorkerStation<WorkerRegion, WorkerCard>(workerController, {
		id,
		title: "Workers",
		/* The icon and the verbs are this file's (stations are user
	   configuration, ledger 177): the shell reads them off the wire. */
		icon: "users",
		settings: WORKERS_SETTINGS,
		machine,
		mail: { relations: (sender, recipient) => relationTagsOf(standing?.workers ?? [], sender, recipient) },
		loop: {
			every: "30s",
			run: async (tend, ctx) => {
				profile.models.watchCatalog(tend);
				/* A retired or timed-out read leaves its pending request with PRs.
				 * Once PRs answers, this sender drops that answer without taking it
				 * from a waiter still running in this activation. */
				await quietly(recoverGitHubRequests(tend.requests, prsId));
				await babysitting.advance({
					pass: { tend, ctx },
					sessions: ctx.sessions,
					compact: (id) => tend.sessions.configure({ id, setting: "compact", value: null }),
					move: (id) => tend.sessions.move(id, profile.state.stationId("prs")),
					revive: (id) => tend.sessions.revive(id),
					watch: async () => { throw new Error("Only PRs can bind the watch."); },
					legacy: legacyQueue(profile.state.stationId("prs"), legacyRequestsRoot(environment)),
				});
				/* The old on-disk queue's delegations (SDK-08 carry-over): one it
				   already answered is answered through the verb as it said, and
				   not launched again. */
				const carried = (await quietly(answerCarried({ tend, ctx }, legacyQueue(id, legacyRequestsRoot(environment)), [DELEGATE]))) ?? new Set<string>();
				const uncarried = { ...ctx, requests: ctx.requests.filter((request) => !carried.has(request.id)) };
				const unwanted = (await quietly(launchRequests(tend, uncarried))) ?? [];
				/* Refused, or dropped, by the person while its Worker was
				   admitted: the refusal stands for the asker, and the Worker the
				   launch had already begun stands here — the log says where, for
				   the person to archive it on this page. */
				for (const stray of unwanted) console.error(`[${id}] ${stray.id} was ${stray.refusal === null ? "dropped" : `refused ("${stray.refusal}")`} while its Worker was launched; the Worker stands in ${stray.slot} as Workers' own — archive it here if it should not run.`);
				/* Unlisted sessions no draft owns go first; the default repository
				   keeps a spare so a New worker claims, not clones. */
				await quietly(workerController.drafts.reap(tend, ctx));
				if (profile.repositories.default !== undefined) await quietly(workerController.warmSpare(tend, profile.repositories.default));
				const projection = await workerController.reconcile(tend, ctx);
				/* Workers launched for a workflow node that landed while no
				   landing hook heard them — a reload in between — go in now. */
				await quietly(workflows.settle(tend));
				/* Pantry's asks back, the leases' renewal, and answers nobody waits for. */
				if (profile.providers.pantry) {
					await quietly(installSupabaseShim(shimDirectoryOf(environment)));
					await quietly(databases.tick(tend, ctx));
				}
				/* What no protocol here reads is refused, not left to hold Workers' room. */
				await quietly(refuseUnread({ tend, ctx: uncarried }, workersReads(profile), "Workers"));
				/* Day's proposals are recorded before the sweep, over the same projection. */
				await quietly(settleTidies(tend, uncarried, projection));
				await quietly(tidy.sweep(projection.workers));
				/* The sweep never fails the loop either: a record that will not
				   read is swept on the tick it reads again. */
				await quietly(shelf.sweep());
				/* The monitors' pass never fails the loop: an unreadable store
				   reads as no monitors this tick. */
				standingMonitors = (await quietly(monitorRunner.tick(tend))) ?? {};
				await wearChips(tend, ctx, projection, standingMonitors, profile.providers.pantry ? await databases.chips(ctx.asked) : new Map());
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
				/* A session nobody here rostered — dragged in from another station —
			   becomes a frontline Worker of the user's; a Worker returning to its
			   own roster is simply re-adopted by reconcile. */
				await workerController.adopt(session);
				const projection = await workerController.settle(tend, ctx);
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
				await claudeCode.stop(event.session.id, ctx.sessions.find((session) => session.id === event.session.id));
				/* An archived Worker's monitors go with it, best-effort, before
				   the clone is reclaimed. */
				await quietly(monitorActions.dismissed(event.session.id));
				await quietly(workflows.removed(tend, event.session.id));
				/* A handoff to PRs it had not yet taken is withdrawn, so it holds no PR. */
				await quietly(babysitting.withdraw({ tend, ctx }, event.session.id));
				/* Its databases go back to Pantry and its clone's env is put back before the reclaim reads it; renewal is the backstop if this is missed. */
				await quietly<unknown>(profile.providers.pantry ? databases.release(tend.requests, event.session.id) : databases.restore(event.session.id));
				return workerController.remove(tend, event, ctx);
			},
			restore: async (tend, session) => {
				await workerController.restore(tend, session);
				claudeCode.resume(session.id);
			},
		},
		actions: titled(WORKERS_TITLES, WORKERS_EFFECTS, {
			...boardActions,
			claudeCode: claudeCode.action,
			done: reconciling({
				description:
					"Say that your work is done — pushed, merged, or nowhere it needs to be — in one sentence, naming your PR when there is one (opened as a draft; PRs marks it ready after its self-review, never you). Then end your turn and wait: the person decides whether this session babysits the PR, carries on, or is archived. Never archive yourself; never call this before the work is really on GitHub.",
				input: doneInput,
				run: async (tend, input: InferActionInput<typeof doneInput>, ctx) => {
					if (profile.providers.pantry && ctx.caller.kind === "agent") await refuseDatabaseDrift(profile.execution.commands(tend), await holderOf(ctx.caller.sessionId));
					return workerController.done(ctx, input, originOf(ctx.caller));
				},
			}),
			message: {
				description: MESSAGE_GONE,
				access: "station",
				input: {
					to: { type: "string", optional: true },
					body: { type: "string", optional: true },
					delivery: { type: "string", optional: true },
				},
				run: () => {
					throw new Error(MESSAGE_GONE);
				},
			},
			babysit: {
				description: "After opening your own PR as a draft, compact this session after the turn ends, move it into PRs, and watch using the same session and checkout. The PR stays a draft: PRs' self-review lane reviews it and marks it ready — never run `gh pr ready` or mark it ready yourself. Use existing user authorization; if unspecified, ask once after opening the PR. End your turn after acceptance. The user may hand a Worker over the same way by naming its session.",
				delegable: true,
				input: { pr: { type: "number" as const, description: "Your authored PR number." }, sessionId: { type: "string" as const, optional: true, description: "For the user: the Worker session to hand over. An agent hands over only itself." } },
				run: async (tend: Tend<WorkerRegion, WorkerCard>, input: { pr: number; sessionId?: string }, ctx: ActionProps) => {
					if (login === undefined) throw new Error(LOGIN_NOT_CONFIGURED);
					const babysitter = babysitterOf(handOf(ctx.caller, ctx.sessions), input.sessionId);
					/* The handoff is a request to PRs, durable before the action answers. */
					const accepted = await babysitting.request(tend, ctx, input.pr, babysitter);
					/* The session wears the PR it opened from here on (the ruling:
					   the owning station sets a ref after spawn, through its
					   handle); a daemon that knows no refs keeps the handoff. */
					await quietly(wearPr(tend, ctx, babysitter, input.pr, { owner: prsSettings.owner, repo: prsSettings.repo, station: profile.state.stationId("prs") }));
					return accepted;
				},
			},
			delegate: {
				description:
					"This is the Tend delegation tool; do not call subagent. Use models for configured model ids and workerId for inspect, logs, wait, cancel, and retry, and by workerId with that id for archive. Durably accept one goal for a visible Worker and return immediately; a lane in any other station may hand a task off with it — the new Worker is a peer in Workers, never that lane's child, and it does not report back; workspace provisioning and session startup continue in managed background work and resume after activation replacement. Frontline Workers are durable peers; background Workers are grouped under the Worker that delegated them. There is no Worker limit. A Worker report is its success notification. If startup fails or a Worker comes to rest without reporting, the controller durably notifies its supervisor and wakes that session if it is resting. Silence is never reported as success.",
				input: delegateInput(profile),
				/* The +: 'New worker…' in the sidebar and ⌘K; the intake answers it. */
				title: "New worker…",
				primary: true,
				/* Served to every station's agents: the PR lanes hand tasks off here. */
				access: "all",
				run: async (
					tend: Tend<WorkerRegion, WorkerCard>,
					input: DelegateInput,
					ctx: ActionProps,
				) => {
					const named = ctx.start?.program ?? input.program;
					const toNode = input.node === undefined ? null : await workflows.delegating(ctx, { role: input.role, node: input.node, ...opt("program", named), ...opt("model", input.model), ...opt("thinkingLevel", input.thinkingLevel), ...opt("handoff", input.handoff) });
					const program = toNode?.program ?? named;
					const model = toNode?.model ?? input.model;
					const thinkingLevel = toNode?.thinkingLevel ?? input.thinkingLevel;
					const selected = await workerController.validateSelection(tend, ctx, { program, model, thinkingLevel });
					/* The node rides the durable launch; its handoff is stored
					   for it, and goes again if the launch is refused. */
					const workflow = toNode === null ? undefined : workflows.carry(toNode);
					try {
						return await workerController.enqueue(tend, ctx, {
							role: input.role,
							goal: input.goal,
							origin: originOf(ctx.caller),
							...opt("program", program),
							...opt("workspace", workspaceChoice(input.workspace)),
							...opt("model", model),
							...opt("thinkingLevel", thinkingLevel),
							...opt("interactive", input.interactive),
							...opt("link", input.link),
							...opt("refs", input.refs),
							...opt("workflow", workflow),
						}, selected);
					} catch (error) {
						if (workflow !== undefined) workflows.discard(workflow);
						throw error;
					}
				},
			},
			...shelf.actions,
			...recoveryActions<WorkerRegion, WorkerCard>(workerController),
			archive: reconciling({
				description:
					"Archive a Worker that has reported and returned, preserving its record and mail. Its Tend-managed clone is removed unless it holds work nothing else does (edits, unpushed commits, stashes, ignored files that are not build output); then the clone stays with the archived record until it is restored or deleted. A Worker may archive only its own direct background child after it returns or fails to launch; the user may archive any Worker or pending slot. Mail wakes a Worker to handle a message; archive a completed child to take it off the board.",
				input: archiveInput,
				delegable: true,
				run: archiveWorker,
			}),
			delete: reconciling({
				description: "Permanently delete a Worker, live or archived — Tend's Delete: its record and its clone go, local edits and unpushed commits included. Requires confirmed: true.",
				input: deleteInput,
				access: "user",
				delegable: true,
				confirm: "confirmed",
				run: (tend, input: InferActionInput<typeof deleteInput>) => deleteWorker(tend, input),
			}),
			/* Day's confirmed proposals (ruling 9): Brian's press on one row does its act; dismiss lets it go. */
			confirmTidy: reconciling({
				description: "Do what one of Day's tidy proposals on this page proposes — replace the Worker with a fresh session (a blank conversation) in the same checkout, archive it, or delete its retained clone — and take the row off. Day proposes; the person confirms, or an agent the person granted this to.",
				input: proposalInput,
				access: "user",
				delegable: true,
				run: async (tend, input: InferActionInput<typeof proposalInput>, ctx) => {
					const held = await tidy.pending(input.id);
					const done = await TIDY_ACTS[held.kind](tend, held.slot, ctx);
					await tidy.settle(held.id);
					return done;
				},
			}),
			dismissTidy: redrawing({
				description: "Let one of Day's tidy proposals on this page go without doing it; the same proposal is not raised again.",
				input: proposalInput,
				access: "user",
				delegable: true,
				run: async (_tend, input: InferActionInput<typeof proposalInput>) => {
					await tidy.dismiss(input.id);
					return { dismissed: input.id };
				},
			}),

			/* An agent's question with an answer slot (lib/asks): recorded,
			   drawn on its row, answered there, and delivered as mail. Drawn
			   the moment it lands, so the row never waits for the loop. */
			ask: redrawing(askVerbs.ask),
			/* The row's answer (R10): a recorded ask or a pending program dialog.
			   A grant admits only the exact Worker session in the input. */
			answer: redrawing(askVerbs.answer),
			readWorkerTranscript: {
				description: "Read one bounded page of a Worker's conversation, its standing ask, and the durable input revision a conditional reply may name. The validated workerId must match the caller's current grant; use returned cursors for older or newer pages and contentId for exact oversized content.",
				input: workerTranscriptInput,
				access: "user",
				delegable: true,
				grantResource: "workerId",
				run: (tend, input: InferActionInput<typeof workerTranscriptInput>, ctx) =>
					interactionFor(ctx).read(tend, input),
			},
			replyToWorker: {
				description: "Reply to a Worker. The Worker receives it as an ordinary chat prompt, the person's own or a granted double's for its claim alike; the double stays recorded as the caller, and its exact retry is not sent twice.",
				input: replyToWorkerInput,
				access: "user",
				delegable: true,
				grantResource: "workerId",
				run: async (tend, input: InferActionInput<typeof replyToWorkerInput>, ctx) => {
					/* A draft's first word from the person locks it into the Worker it asks for. */
					const isDraft = ctx.caller.kind === "user" && ctx.sessions.some((session) => session.id === input.workerId && session.unlisted === true);
					const answered = await interactionFor(ctx).reply(tend, input);
					const isLocked = isDraft && (await workerController.drafts.lock(tend, input.workerId, input.text));
					if (isLocked) await publish(tend, ctx, projectWorkers(await roster.entries(), ctx.sessions, standing?.cleanupFailures ?? []));
					return answered;
				},
			},
			newWorker: {
				description: "New worker: the draft the person stepped away from, its program standing again, or else a new one on the chosen workspace. Answers the draft's slot, and its session once one stands. User only.",
				input: prestartInput(profile),
				access: "user",
				delegable: true,
				run: async (tend, input: InferActionInput<ReturnType<typeof prestartInput>>, ctx) =>
					(await workerController.drafts.reopen(tend, ctx)) ?? { slot: (await prestart(tend, input, ctx)).slot },
			},
			prestart: {
				description: "Start a New worker draft before its first word: a waiting conversation on the chosen workspace, kept off the lists until the person's first message. User only.",
				input: prestartInput(profile),
				access: "user",
				delegable: true,
				run: (tend, input: InferActionInput<ReturnType<typeof prestartInput>>, ctx) => prestart(tend, input, ctx),
			},
			restDraft: {
				description: "The person stepped away from a New worker draft's screen: its program stops, and the draft keeps its words for when its screen is back. User only.",
				input: draftInput,
				access: "user",
				delegable: true,
				run: async (tend, input: InferActionInput<typeof draftInput>, ctx) => {
					await workerController.drafts.rest(tend, ctx, input.slot);
					return {};
				},
			},
			reviveDraft: {
				description: "A New worker draft's screen is back in front of the person: its rested program stands again behind its words. User only.",
				input: draftInput,
				access: "user",
				delegable: true,
				run: async (tend, input: InferActionInput<typeof draftInput>, ctx) => {
					await workerController.drafts.revive(tend, ctx, input.slot);
					return {};
				},
			},
			holdDraftWords: {
				description: "Carry words typed while a New worker was starting into its session's composer, including words typed as its first message was sent. User only.",
				input: draftWordsInput,
				access: "user",
				delegable: true,
				grantResource: "workerId",
				run: async (tend, input: InferActionInput<typeof draftWordsInput>, ctx) => {
					if (!ctx.sessions.some((session) => session.id === input.workerId)) throw new Error("That Worker session is not on Workers' board.");
					await tend.sessions.draft({ id: input.workerId, draft: input.words });
					return {};
				},
			},
			discardDraft: {
				description: "Let a New worker draft go: its session and clone are discarded, leaving nothing behind. User only.",
				input: draftInput,
				access: "user",
				delegable: true,
				run: async (tend, input: InferActionInput<typeof draftInput>, ctx) => {
					await workerController.drafts.discard(tend, ctx, input.slot);
					await drafted(tend, ctx);
					return {};
				},
			},

			/* ————— a port on the person's Mac: the ask is a mailbox line the Mac's tunnels station drains ————— */
			...tunnelActions(profile),

			/* ————— a database from the Pantry station ————— */
			...databaseActions(),

			/* ————— the station's own source, behind one press (worker-tend-changes) ————— */
			stationSource: replacement.stationSource,
			replaceStation: redrawing(replacement.replaceStation),
			landReplacement: replacement.landReplacement,

			/* ————— a Worker's workflow (worker-workflows) ————— */
			defineWorkflow: workflows.defineWorkflow,
			enter: workflows.enter,
			next: workflows.next,
			leave: workflows.leave,

			/* ————— monitors: a Worker's own watchers (docs/worker-monitors.md) ————— */
			addMonitor: {
				description:
					"Reach for this whenever you are waiting on something outside this conversation (CI, a review, a merge, a deploy, a job, a row) instead of polling or sleeping. Adds a monitor: the body of async function check(api) that Tend runs every ~30 s on this machine while you rest, mailing you when its status changes. Compiled and dry-run now; broken code is refused with the error. At most 5 per Worker. See the worker-monitors skill.",
				access: "station",
				input: addMonitorInput,
				run: (tend: Tend<WorkerRegion, WorkerCard>, input: InferActionInput<typeof addMonitorInput>, ctx: ActionProps) =>
					monitorActions.add(tend, input, callerOf(ctx.caller)),
			},
			listMonitors: {
				description: "Your monitors with their last run (status, summary, data, log) and whether one is paused. The user sees every Worker's, or one Worker's by workerId.",
				access: "station",
				input: listMonitorsInput,
				run: (_tend: Tend<WorkerRegion, WorkerCard>, input: InferActionInput<typeof listMonitorsInput>, ctx: ActionProps) =>
					monitorActions.list(input, callerOf(ctx.caller)),
			},
			setMonitor: {
				description: "Disable one of your monitors, or enable it again — which also clears an auto-pause.",
				access: "station",
				input: setMonitorInput,
				run: (_tend: Tend<WorkerRegion, WorkerCard>, input: InferActionInput<typeof setMonitorInput>, ctx: ActionProps) =>
					monitorActions.set(input, callerOf(ctx.caller)),
			},
			removeMonitor: {
				description: "Delete one of your monitors. The user may delete any Worker's.",
				access: "station",
				input: monitorIdInput,
				run: (_tend: Tend<WorkerRegion, WorkerCard>, input: InferActionInput<typeof monitorIdInput>, ctx: ActionProps) =>
					monitorActions.remove(input, callerOf(ctx.caller)),
			},

			/* ————— pairing on Workers: the desk's six actions ————— */
			...deskActions(pairing),
		}),
	});
};

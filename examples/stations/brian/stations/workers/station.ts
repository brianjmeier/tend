import type { StationIo } from "./lib/station-io";
import type { KitTimers } from "tend/kit";
import { modelValueOf, type ActionProps, type ActionSection, type StationProps, type InferActionInput, type Tend } from "tend";

import {
	addMonitorInput,
	archiveInput,
	deleteInput,
	delegateInput,
	doneInput,
	listMonitorsInput,
	monitorIdInput,
	watchSlackInput,
	setMonitorInput,
	workspaceChoice,
	workerTranscriptInput,
	replyToWorkerInput,
	renameWorkerInput,
	workerBoardsInput,
	prestartInput,
	draftInput,
	draftWordsInput,
	readSavedCodeInput,
	type DelegateInput,
} from "./action-inputs";
import { type WorkerCard, type WorkerRegion, type WorkersProjection, type WorkerSummary } from "./controller";
import { folderActions } from "./folder-actions";
import { babysittingOf, NO_HANDBACK, type HandbackWords } from "./lib/babysit";
import { settingsOf as prsSettingsOf } from "./lib/prs-settings";
import { deterministicSlot, isManagedRepository, repositoryOfCheckout, type ManagedRepository } from "./lib/managed-workspaces";
import { currentBranch, trackingRef } from "./lib/git-branch";
import { createOwnCheckouts } from "./lib/own-checkout";
import { createWorkCarrier } from "./lib/carry-work";
import type { ManagedCommandRunner } from "./lib/managed-command";
import { DELEGATE, launchRequested, refsAsked, type Delegation, type Launched } from "./lib/delegate-requests";
import type { Held } from "./lib/request-pass";
import { BATCH_COMPACT_LINE, batchGoal, COMPACT_LINE, CONVERSATION_ONLY, placementOf, queuedAt, queuedWords, ticketsOfRefs, toldOf, untoldOf } from "./lib/worker-batches";
import type { BatchTicket, WorkerBatch } from "./lib/roster-entry";
import { answerCarried, legacyQueue, legacyRequestsRoot } from "./lib/legacy-requests";
import { isStillPending, refuseUnread, settleOnce } from "./lib/request-pass";
import { REPOSITORY_NOT_CONFIGURED } from "./lib/workflow-settings";
import { createRevising, decodeProgresses, decodeRevision, REVISE, REVISE_UNMOVED } from "./lib/revise-requests";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { boundedProse, loadDurableFile, saveDurableFile } from "./lib/durable-file";
import { messageOf } from "./lib/errors";
import { runChecked } from "./lib/managed-command";
import { managedDefaultBranch } from "./lib/managed-repositories";
import { agentSessionOf, callerOf, handOf, originOf, type Caller } from "./lib/caller";
import { opt } from "./lib/decode";
import { quietly } from "./lib/errors";
import { namedSteps, PassStopped } from "./lib/pass-step";
import { createChipWearing } from "./chip-wearing";

import { recoverGitHubRequests } from "./lib/github-requests";
import { createMonitorActions, type MonitorCaller } from "./monitors/monitor-actions";
import { createSessionMonitors, wakeAtInput } from "./lib/session-monitors";
import { slackWatchDescription, slackWatchOfLink, slackWatchSource } from "./monitors/slack-watch";
import { savedCodeFactsOf, type SavedCodeFacts } from "./code-facts";
import { createMonitorBoxes } from "./monitors/monitor-box";
import type { MonitorFacts } from "./monitors/monitor-facts";
import { createMonitorRunner, MONITOR_EVERY_MS } from "./monitors/monitor-runner";
import type { WorkflowProfile } from "./lib/workflow-profile";
import { LOGIN_NOT_CONFIGURED } from "./lib/workflow-settings";
import { projectWorkers, workerCard, type WorkerTend } from "./lib/worker-delegation";
import { onPage } from "./lib/worker-projection";
import { DRAFT_GOAL } from "./lib/worker-drafts";
import { admissionPolicyOf, createProfileWorkers, defineWorkerStation, type ProfileWorkersOptions } from "./lib/profile-workers";
import { answerIn, askActions } from "./lib/asks-actions";
import { boardAsksOn, isTo, openAskFrom, type Ask } from "./lib/asks";
import { moveOpenAsks } from "./lib/asks-move";
import { asksPath, asksRecord } from "./lib/asks-record";
import { stateRoot } from "./lib/private-state";
import { answerCarryConflicts, CARRY_CONFLICT, carryConflictsPath, carryConflictsRecord } from "./replacement/carried-replacement";
import { replacementActions, replacementsPath, replacementsRecord } from "./replacement/station-replacement";
import { workflowActions } from "./workflows/workflow-actions";
import type { NodeSpawn } from "./workflows/workflow-launch";
import { validRefs, type DelegateWorkerInput } from "./lib/delegation-admission";
import { standingIn as stageHolding, workflowRecords } from "./workflows/workflow-record";
import { relationTagsOf } from "./mail-relations";
import { branchOf } from "./lib/roster-entry";
import { createSessionRetirement, hasReclaimedClone, workerAboutOf } from "./lib/session-retirement";
import { createBatchesPage } from "./lib/batch-page";
import { keptClonesIn } from "./lib/kept-clones";
import { createRestedWorkPage, dismissRestedWork } from "./lib/rested-work";
import type { RosterEntry } from "./lib/worker-roster";
import { clonesOwnedBy, handingOver, registerArrival, takingOver } from "./lib/clone-transfer";
import { arrivalBrief } from "./arrival-guidance";
import { requestTunnel, tunnelPortInput } from "./lib/tunnel-requests";
import { askGcloud, gcloudInput, gcloudScopeInput, revokeGcloud, spawnedGcloud, type GcloudAsk, type GcloudDeps } from "./lib/gcloud-asks";
import { boardActions } from "tend/kit";
import type { StewardRule } from "./folders/folder-access";
import { createFolderStore } from "./folders/worker-folders-store";
import { NO_FOLDERS, slotsIn, type FolderRecord } from "./folders/worker-folders";
import { recoveryActions } from "./lib/recovery-actions";
import { WORKERS_SETTINGS } from "./settings";
import { createDatabases, DATABASE_WAIT_MS, databaseInput, holderReleaseRefusal, refuseDatabaseDrift, type DatabaseHolder, type LeaseChoice } from "./database";
import { DATABASE_ADAPTERS } from "./lib/database-adapters";
import { installSupabaseShim, shimDirectoryOf } from "./supabase-shim";
import { DATABASE_CONFIGURE, DATABASE_LOST, isNeed, isSlot, MAIN_SLOT, type LeaseMode, type Need } from "./lib/pantry-protocol";
import { createForeignRoster, defaultRosterRoot, rosterUpkeepOf } from "./lib/worker-roster";
import { databaseWritesOf } from "./lib/database-writes";
import { leaseMigrationsOf } from "./lib/lease-migrations";
import { guidedMachine } from "./worker-program";
import { workerInteractionFor } from "./worker-interaction";
import { askerOf, batchShownOf, GONE_WORKER, LEAD_REF, ORGANIZING, overviewOf, PRESSES, READS, STARTS, WORKER_FACTS, workerFactsOf, workerSubject, workersLead, type Named } from "./lead";
import { namesSubject, wordsOf, type Subject } from "./lib/lead";
import { ancestorsOf } from "./lib/worker-ancestry";
import { isGoneState, switchOnOtherStations, switchProgramInput, type Reach } from "./lib/switch-program";
import { workersScreen } from "./view-model";
import { codeChipOf, codeFactsOf, topRowsOf, type CodeFacts } from "./view-model-rows";
import type { ActionEffect } from "tend";
import * as tendSdk from "tend";
import { actionFieldsOf, readsMarked, titled } from "./lib/action-titles";
import { PR_REF_KIND, ticketOfRefs, wornOnTicket, type ProjectIndex } from "./lib/projects";
import { stampArrival, stampFailuresTraced, stampTickets } from "./lib/projects/stamp";
import { wearing } from "./lib/same-ref";
import { renamedTo, renameSession } from "./lib/session-identity";
import { retargetedFromPrs } from "./lib/pr-station/split-migration";
import { readProjectIndex } from "./lib/published-items";
import { workersFiled, workerWornTicketOf } from "./worker-filing";
import { OGIDOC_EFFECTS, OGIDOC_TITLES, ogidocActions } from "./ogidoc/actions";
import { OGIMAP_EFFECTS, OGIMAP_TITLES, ogimapActions } from "./ogimap/actions";
import { liveSendChecks, scheduledSendActions } from "./scheduled-send-actions";
import { createScheduledSendStore } from "./lib/scheduled-sends";
import { answeredGone } from "./lib/session-gone";
import { createWorkingHours } from "./lib/working-hours";

const WORKERS_EFFECTS: Readonly<Record<string, ActionEffect>> = {
	archive: "deletes",
	delete: "deletes",
	endWorkflow: "deletes",
	removeFolder: "deletes",
	...OGIDOC_EFFECTS,
	...OGIMAP_EFFECTS,
};

const WORKERS_READS = ["inspect", "logs", "models", "overview", "keptClones", "readWorkerTranscript", "readWorkerBoards", "listMonitors", "listScheduledSends"];

const WORKERS_TITLES: Readonly<Record<string, string>> = {
	lead: "Open the Lead Worker",
	resetLead: "Start the Lead Worker afresh",
	overview: "Read every Worker",
	keptClones: "Read the clones kept for archived Workers",
	scheduleSend: "Schedule a Slack message",
	listScheduledSends: "Read the scheduled Slack messages",
	editScheduledSend: "Change a scheduled Slack message",
	cancelScheduledSend: "Cancel a scheduled Slack message",
	markScheduledSent: "Record a scheduled Slack message as sent",
	readWorkerBoards: "Read a Worker's boards",
	rename: "Rename a Worker",
	switchProgram: "Move Workers to another program",
	"to-prs": "Send the Worker to Fixers",
	resolveRevision: "Give a PR's revision to its Worker",
	closeDone: "Close a Worker's done banner",
	dismissRestedWork: "Keep a Worker's work outside a PR",
	groupWorkers: "Group the Workers page",
	fileWorker: "File a Worker in a folder",
	fileWorkers: "File Workers in folders",
	renameFolder: "Rename a folder",
	removeFolder: "Remove a folder",
	newFolders: "New folders",
	sortFolder: "Sort a folder",
	models: "List the models",
	stopTree: "Stop a Worker tree's work",
	archive: "Archive a Worker",
	delete: "Delete an archived Worker",
	endWorkflow: "End a workflow",
	newWorker: "Open a New worker draft",
	prestart: "Start a New worker draft",
	holdDraftWords: "Keep a draft's typed words",
	discardDraft: "Discard a New worker draft",
	next: "Move on to the next workflow stage",
	leave: "Leave a workflow stage",
	ask: "Ask a question",
	answer: "Answer an ask",
	readWorkerTranscript: "Read a Worker's conversation",
	readSavedCode: "Read a Worker's saved code",
	replyToWorker: "Reply to a Worker",
	stationSource: "Copy a station's source",
	replaceStation: "Stage a station change",
	landReplacement: "Land a station change",
	...OGIDOC_TITLES,
	...OGIMAP_TITLES,
};

export type { WorkerRegion } from "./controller";

const workersReads = (profile: WorkflowProfile): readonly string[] => (profile.providers.pantry ? [DELEGATE, REVISE, REVISE_UNMOVED, CARRY_CONFLICT, DATABASE_CONFIGURE, DATABASE_LOST] : [DELEGATE, REVISE, REVISE_UNMOVED, CARRY_CONFLICT]);
export const MESSAGE_GONE =
	"actions.workers.message is gone. Send mail with sessions.send { id, body, delivery: \"steer\", when, requestId } — it reaches any session on this daemon, and a background Worker's last message is carried to its supervisor when it rests.";

export type WorkersIo = {
	readonly clock: KitTimers;
	readonly wait: StationIo["wait"];
	readonly processes: StationIo["processes"];
	readonly newId: StationIo["newId"];
	readonly fetch: typeof fetch;
	readonly environment: Readonly<Record<string, string | undefined>>;
};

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

type StationAsking = { askForStation?(id: string, input: GcloudAsk): Promise<{ readonly id: string }> };

const GCLOUD_NEEDS_INSTALL = "This Tend cannot take a sign-in code privately; Google Cloud sign-in needs the next Tend install.";

const gcloudDepsOf = (profile: WorkflowProfile, io: WorkersIo, tend: Tend<WorkerRegion, WorkerCard>, ctx: ActionProps): GcloudDeps => {
	const sessionId = agentSessionOf(ctx.caller, "Google Cloud access is asked for by the Worker that needs it.");
	const sessions = tend.sessions as unknown as StationAsking;
	const askForStation = sessions.askForStation;
	if (typeof askForStation !== "function") throw new Error(GCLOUD_NEEDS_INSTALL);
	return {
		ask: (request) => askForStation.call(sessions, sessionId, request),
		processes: spawnedGcloud(io.processes.spawn, io.environment, tend),
		commands: profile.execution.commands(tend),
	};
};

const gcloudActions = (profile: WorkflowProfile, io: WorkersIo): Record<string, ActionSection<WorkerRegion, WorkerCard>> =>
	profile.providers.gcloudAuth
		? {
				askGcloud: {
					title: "Ask for Google Cloud access",
					description: "Ask the person for Google Cloud access for one plainly stated scope (see the worker-gcloud skill). They allow or deny on your board; if they allow, they sign in and paste Google's code where you never see it, straight to gcloud. Answers at once; whether gcloud is authenticated reaches you as a message. Call revokeGcloud when the scoped work is done.",
					access: "all" as const,
					input: { ...gcloudInput, ...gcloudScopeInput },
					run: async (tend: Tend<WorkerRegion, WorkerCard>, input: { mode: string; scope: string }, ctx: ActionProps) => askGcloud(gcloudDepsOf(profile, io, tend, ctx), input),
				},
				revokeGcloud: {
					title: "Give back Google Cloud access",
					description: "Give back the Google Cloud access the person granted: asks them to confirm, then revokes the gcloud credential for that mode. The outcome reaches you as a message.",
					access: "all" as const,
					input: gcloudInput,
					run: async (tend: Tend<WorkerRegion, WorkerCard>, input: { mode: string }, ctx: ActionProps) => revokeGcloud(gcloudDepsOf(profile, io, tend, ctx), input),
				},
			}
		: {};

const noteOf = (answer: unknown, station: string): { note: string } => {
	if (typeof answer === "object" && answer !== null && "note" in answer && typeof answer.note === "string") return { note: answer.note };
	throw new Error(`${station} moved this session into a clone of its own but did not say where.`);
};

const SCHEMA_PATHS = ["supabase/migrations/", "supabase/seed"];

const needOf = (needs: unknown): Need => {
	if (!isNeed(needs)) throw new Error("Choose what the database needs: db, auth or full.");
	return needs;
};

const slotOf = (lease: unknown): string => {
	if (!isSlot(lease)) throw new Error("A lease is named in 1 to 24 lowercase letters, digits or dashes, like main, a or pr-3974.");
	return lease;
};

const leaseChoiceOf = (input: { lease?: unknown; fresh?: unknown; storage?: unknown }): LeaseChoice => {
	if (input.fresh !== undefined && typeof input.fresh !== "boolean") throw new Error("fresh is true or false.");
	if (input.storage !== undefined && input.storage !== "lease" && input.storage !== "none") throw new Error("storage is lease or none.");
	return { slot: input.lease === undefined ? MAIN_SLOT : slotOf(input.lease), fresh: input.fresh === true, storage: input.storage === "none" ? "none" : "lease" };
};

const babysitterOf = (caller: Caller, named: string | undefined): string => {
	if (caller.kind === "agent") return caller.sessionId;
	if (named === undefined) throw new Error("Name the Worker session to hand over.");
	return named;
};

const handbackWordsOf = (caller: Caller, input: { summary?: string; body?: string }): HandbackWords => {
	const spoken = (words: string | undefined) => (words === undefined || words.trim() === "" ? null : words.trim());
	const words = { summary: spoken(input.summary), body: spoken(input.body) };
	if (caller.kind !== "agent") return words;
	if (words.summary === null) throw new Error("`summary` is required: say in a few sentences what changed since the PR went to Workers, for its reviewers.");
	if (words.body === null) throw new Error("`body` is required: give the full updated PR description, checked against the final diff.");
	return words;
};

const wearPr = (tend: Tend<WorkerRegion, WorkerCard>, ctx: ActionProps, sessionId: string, pr: number, prs: { owner: string; repo: string; station: string }) => {
	const session = ctx.sessions.find((candidate) => candidate.id === sessionId);
	if (session === undefined) throw new Error("The session is not on this board.");
	return renameSession(tend.sessions, sessionId, wearing({ kind: PR_REF_KIND, id: `#${pr}`, url: `https://github.com/${prs.owner}/${prs.repo}/pull/${pr}`, target: { station: prs.station, desk: String(pr) } }));
};

export type WorkerSeams = {
	workspacesFor?: ProfileWorkersOptions["workspacesFor"];
	/** The runner the station's own git facts go through; the profile's by default. */
	commands?(tend: WorkerTend): ManagedCommandRunner;
	/** The action fields this Tend hears; the running Tend's by default. */
	actionFields?: readonly string[];
};

export const createWorkersStation = (
	profile: WorkflowProfile,
	io: WorkersIo,
	steward: StewardRule = () => false,
	seams: WorkerSeams = {},
) => {
	const id = profile.state.stationId("workers");
	const { environment } = io;
	const now = (): number => io.clock.now();
	const stamp = (): string => new Date(now()).toISOString();
	const sleep = io.wait;
	const machine = guidedMachine(profile);
	const prsId = profile.state.stationId("fixers");
	const { delegation: workerController, roster, stateRoot: workersRoot, monitors: monitorStore, cloneNamespace, cloneFor, peers } = createProfileWorkers(profile, {
		namespace: "workers",
		environment,
		now,
		machine,
		idleClones: "reclaim",
		finishedPrs: "station",
		checksRestedWork: true,
		runnerFor: (tend) => profile.execution.commands(tend as Tend<WorkerRegion, WorkerCard>, { githubRequests: { to: prsId } }),
		...(seams.workspacesFor === undefined ? {} : { workspacesFor: seams.workspacesFor }),
	});
	const prsSettings = prsSettingsOf("fixers", environment, profile.identity.login, profile.repositories.catalog, profile.models.guided, null);
	const workflowStore = workflowRecords({ root: stateRoot(environment, "workflows") });
	const babysitting = babysittingOf(prsSettings, { me: id, prs: profile.state.stationId("fixers") }, profile.repositories.catalog, cloneNamespace, environment, profile.execution.commands, rosterUpkeepOf(now, "workers"));
	const login = profile.identity.login;
	const prsTarget = { owner: prsSettings.owner, repo: prsSettings.repo, station: prsId };
	const handToPrs = async (tend: Tend<WorkerRegion, WorkerCard>, ctx: ActionProps, sessionId: string, pr: number, words: HandbackWords) => {
		const accepted = await babysitting.request(tend, ctx, pr, sessionId, words);
		await quietly(wearPr(tend, ctx, sessionId, pr, prsTarget));
		return accepted;
	};
	const handBranchPrToPrs = async (tend: Tend<WorkerRegion, WorkerCard>, ctx: ActionProps, sessionId: string) => {
		if (login === undefined) return;
		const pr = await babysitting.openPrOf(tend, sessionId).catch((error) => {
			console.error(`[${id}] could not read the branch's PR: ${messageOf(error)}`);
			return null;
		});
		if (pr === null) return;
		await handToPrs(tend, ctx, sessionId, pr, NO_HANDBACK).catch((error) => {
			console.error(`[${id}] could not hand #${pr} to Fixers: ${messageOf(error)}`);
		});
	};
	const folders = createFolderStore({ namespace: profile.state.namespace("workers"), environment });
	const asks = asksRecord({ path: asksPath(environment), now: stamp });
	const openAsksOrNone = (): readonly Ask[] => {
		try {
			return asks.openAsks().filter((ask) => !isTo("you")(ask));
		} catch {
			return [];
		}
	};
	const interactionFor = (ctx: ActionProps) => workerInteractionFor(ctx, { openAsks: asks.openAsks });
	const askVerbs = askActions<WorkerRegion, WorkerCard>({
		record: asks,
		newId: profile.execution.newId,
		now: stamp,
		audienceFor: (ctx) => interactionFor(ctx).answers,
		otherwise: async (tend, input) => {
			await tend.sessions.respond({ id: input.sessionId, requestId: input.requestId, answer: answerIn(input) });
			return {};
		},
	});

	const carryConflicts = carryConflictsRecord({ path: carryConflictsPath(environment) });
	const replacements = replacementsRecord({ path: replacementsPath(environment), now: stamp });
	const replacement = replacementActions<WorkerRegion, WorkerCard>({ asks, environment, record: replacements, conflicts: carryConflicts });
	const backlogId = profile.state.stationId("backlog");
	const readIndex = () => readProjectIndex(environment);
	const withTicketProject = async (input: DelegateWorkerInput): Promise<DelegateWorkerInput> => {
		if (input.role === "background" && input.origin.kind === "session") return input;
		const index = await readIndex();
		const refs = input.refs ?? [];
		const ticket = ticketOfRefs(refs) ?? index.ticketKeyOf(branchOf(input.workspace));
		return ticket === null ? input : { ...input, refs: wornOnTicket(refs, ticket, index, backlogId) };
	};
	const traceStamps = stampFailuresTraced((line) => console.error(`[${id}] ${line}`));
	const stampWorkers = async (tend: Tend<WorkerRegion, WorkerCard>, sessions: StationProps["sessions"], workers: WorkersProjection["workers"], index: ProjectIndex) => {
		const known = new Map(workers.flatMap((worker) => (worker.sessionId === null ? [] : [[worker.sessionId, worker] as const])));
		traceStamps(await stampTickets(tend.sessions, sessions, index, backlogId, {
			ticketOf: (session) => {
				const worker = known.get(session.id);
				return worker === undefined ? null : workerWornTicketOf(index.ticketKeyOf, worker);
			},
			parentOf: (session) => known.get(session.id)?.supervisor ?? null,
		}));
	};
	const compacts = (tend: Tend<WorkerRegion, WorkerCard>): boolean => typeof (tend.sessions as { configure?: unknown }).configure === "function";
	const batchCompact = (tend: Tend<WorkerRegion, WorkerCard>): string | null => (compacts(tend) ? BATCH_COMPACT_LINE : null);
	const briefed = (tend: Tend<WorkerRegion, WorkerCard>, input: DelegateWorkerInput): DelegateWorkerInput =>
		input.batch === undefined && compacts(tend) ? { ...input, goal: `${input.goal}\n\n${COMPACT_LINE}` } : input;
	const enqueue = async (tend: Tend<WorkerRegion, WorkerCard>, ctx: StationProps, input: DelegateWorkerInput, selected?: Parameters<typeof workerController.enqueue>[3]) =>
		workerController.enqueue(tend, ctx, await withTicketProject(briefed(tend, input)), selected);
	const launchWorker = async (tend: Tend<WorkerRegion, WorkerCard>, ctx: StationProps, input: DelegateWorkerInput) =>
		enqueue(tend, ctx, input, await workerController.validateSelection(tend, ctx, { program: input.program, model: input.model, thinkingLevel: input.thinkingLevel }));
	const wearsPr = (session: { refs?: readonly { kind: string; id: string }[] }, pr: number) => (session.refs ?? []).some((ref) => ref.kind === PR_REF_KIND && ref.id === `#${pr}`);
	const workerOnPr = (sessions: readonly { id: string; refs?: readonly { kind: string; id: string }[] }[], workers: readonly WorkerSummary[], pr: number): string | null =>
		workers.find((worker) => worker.sessionId !== null && !isGoneState(worker.state) && sessions.some((session) => session.id === worker.sessionId && !lead.isLead(session) && wearsPr(session, pr)))?.sessionId ?? null;
	const ogidoc = ogidocActions<WorkerRegion, WorkerCard>({ station: id, root: join(workersRoot, "ogidoc"), io, checkoutOf: async (sessionId) => (await holderOf(sessionId))?.cwd ?? null });
	const ogimap = ogimapActions<WorkerRegion, WorkerCard>({ station: id, root: join(workersRoot, "ogimap"), io, checkoutOf: async (sessionId) => (await holderOf(sessionId))?.cwd ?? null });
	const reviseProgressPath = join(workersRoot, "revise-progress.json");
	const revising = createRevising({
		read: async () => {
			const loaded = await loadDurableFile(reviseProgressPath, { decode: decodeProgresses, missing: () => ({}) });
			if (!loaded.ok) throw new Error(`The revision progress file could not be read: ${loaded.error}`);
			return loaded.value;
		},
		write: (all) => saveDurableFile(reviseProgressPath, all),
	});
	const workflows = workflowActions<WorkerRegion, WorkerCard>({ home: id, prs: profile.state.stationId("fixers"), authoring: profile.execution.authoring, offeredPrograms: admissionPolicyOf(profile, machine).offeredPrograms, records: workflowStore, roster, now: stamp, newId: profile.execution.newId,
		launch: (tend, ctx, spawn) => {
			const workspace = spawn.workspace.mode === "isolated" ? { workspace: { mode: "isolated" as const, repository: repositoryOf(spawn.workspace.repository), branch: spawn.workspace.branch } } : {};
			return launchWorker(tend, ctx, { role: "background", goal: spawn.goal, origin: { kind: "session", sessionId: spawn.owner }, ...workspace, ...opt("program", spawn.selection.program), ...opt("model", spawn.selection.model), ...opt("thinkingLevel", spawn.selection.thinkingLevel), workflow: spawn.workflow, requestId: spawn.requestId });
		},
		checkouts: {
			branchOf: (tend, cwd) => currentBranch(profile.execution.commands(tend), cwd),
			isPushed: async (tend, cwd, branch) => (await profile.execution.commands(tend).run(["git", "-C", cwd, "rev-parse", "--verify", "--quiet", trackingRef(branch)])).exitCode === 0,
		},
	});
	workerController.onLanded((tend, _ctx, launched) => workflows.landed(tend as Tend<WorkerRegion, WorkerCard>, launched));
	workerController.onSlotRetired((tend, slot) => workflows.slotRetired(tend as Tend<WorkerRegion, WorkerCard>, slot));

	const monitorRunner = createMonitorRunner({
		store: monitorStore,
		roster,
		runnerFor: (tend) => profile.execution.commands(tend as Tend<WorkerRegion, WorkerCard>, { githubRequests: { to: prsId } }),
		invokerFor: (tend) => (owner, operation, input) => (tend as Tend<WorkerRegion, WorkerCard>).actions.invoke({ as: owner, operation, input }),
		clock: io.clock,
		fetch: io.fetch,
		slackLogin: { home: environment.HOME, read: (path) => readFile(path, "utf8") },
	});
	const sessionMonitors = createSessionMonitors({ store: monitorStore, now, newId: profile.execution.newId });
	const monitorActions = createMonitorActions({
		store: monitorStore,
		roster,
		runner: monitorRunner,
		sessionMonitors,
		checkerFor: (tend) => (owner, operation, input) => (tend as Tend<WorkerRegion, WorkerCard>).actions.check({ as: owner, operation, input }),
		now: stamp,
		createId: profile.execution.newId,
	});
	const monitorBoxes = createMonitorBoxes({ drawnBy: id });
	const scheduledSends = scheduledSendActions({ station: id, store: createScheduledSendStore({ root: workersRoot, warn: (line) => console.warn(`[${id}] ${line}`) }), now, newId: profile.execution.newId, hours: createWorkingHours(prsSettings.workingHours) });
	let standingMonitors: MonitorFacts = {};
	let standingSaved: SavedCodeFacts = {};
	let standingHandoffs: Readonly<Record<string, string>> = {};
	const chipWearing = createChipWearing({ wait: io.wait, warn: (line) => console.warn(`[${id}] ${line}`) });
	const wearChips = async (tend: Tend<WorkerRegion, WorkerCard>, ctx: StationProps, projection: WorkersProjection, code: CodeFacts, waiting: ReadonlyMap<string, string>) => {
		const onBoard = new Set(ctx.sessions.map((session) => session.id));
		const isOnBoard = (worker: WorkerSummary): worker is WorkerSummary & { sessionId: string } => worker.sessionId !== null && onBoard.has(worker.sessionId);
		const chipsOf = (sessionId: string): string[] => [codeChipOf(sessionId, code)?.text ?? "", waiting.get(sessionId) ?? ""].filter((chip) => chip !== "");
		await chipWearing.wear(projection.workers.filter(isOnBoard).map((worker) => {
			const worn = chipsOf(worker.sessionId);
			const card = workerCard(worker);
			return { sessionId: worker.sessionId, chips: worn.join("\n"), draw: () => tend.sessions.draw(worker.sessionId, { ...card, chips: [...(card.chips ?? []), ...worn] }) };
		}));
	};

	const prsRoster = createForeignRoster({ root: defaultRosterRoot(environment, profile.state.namespace("fixers")), catalog: profile.repositories.catalog, warn: rosterUpkeepOf(now, "workers").warn });
	const reviewersId = profile.state.stationId("reviewers");
	const reviewersRoster = createForeignRoster({ root: defaultRosterRoot(environment, profile.state.namespace("reviewers")), catalog: profile.repositories.catalog, warn: rosterUpkeepOf(now, "workers").warn });
	const holdersIn = (rosters: readonly (readonly [string, readonly RosterEntry[]])[]): DatabaseHolder[] => {
		const holders = new Map<string, DatabaseHolder>();
		for (const [station, entries] of rosters) {
			for (const entry of entries) {
				const workspace = entry.workspace;
				if (entry.archived !== true && entry.sessionId !== undefined && workspace !== undefined && "cwd" in workspace) {
					const repository = workspace.mode === "isolated" || workspace.mode === "inherited" ? workspace.repository : undefined;
					const found = holders.get(entry.sessionId);
					if (found === undefined) holders.set(entry.sessionId, { sessionId: entry.sessionId, station, cwd: workspace.cwd, ...(repository === undefined ? {} : { repository }) });
					else if (found.repository === undefined && repository !== undefined) holders.set(entry.sessionId, { ...found, repository });
				}
			}
		}
		return [...holders.values()];
	};
	const standingRosters = [[id, roster], [prsId, prsRoster], [reviewersId, reviewersRoster]] as const;
	const standingIn = async (): Promise<DatabaseHolder[]> => holdersIn(await Promise.all(standingRosters.map(async ([station, each]) => [station, await each.entries()] as const)));
	const holderOf = async (sessionId: string): Promise<DatabaseHolder | null> => {
		const own = holdersIn([[id, await roster.entries()]]).find((candidate) => candidate.sessionId === sessionId);
		const everywhere = await standingIn().catch((error: unknown) => {
			if (own === undefined) throw error;
			console.warn(`[${id}] ${messageOf(error)} The holder of ${sessionId} was read from the Workers roster alone.`);
			return [own];
		});
		const holder = everywhere.find((candidate) => candidate.sessionId === sessionId);
		if (holder === undefined) return null;
		if (holder.repository !== undefined) return holder;
		const repository = await repositoryOfCheckout(profile.execution.workspaceStorage, profile.repositories.catalog, holder.cwd);
		return repository === undefined ? holder : { ...holder, repository };
	};
	const leaseModeOf = async (tend: Tend<WorkerRegion, WorkerCard>, sessionId: string): Promise<LeaseMode> => {
		const holder = await holderOf(sessionId);
		if (holder === null || holder.repository === undefined || !isManagedRepository(holder.repository, profile.repositories.catalog)) return "shared";
		const runner = seams.commands?.(tend) ?? profile.execution.commands(tend);
		const base = `origin/${managedDefaultBranch(holder.repository, profile.repositories.catalog)}`;
		const changed = await runChecked(runner, ["git", "-C", holder.cwd, "diff", "--name-only", base]).catch(() => null);
		const added = await runChecked(runner, ["git", "-C", holder.cwd, "ls-files", "--others", "--exclude-standard"]).catch(() => null);
		if (changed === null || added === null) return "isolated";
		return `${changed}\n${added}`.split("\n").some((path) => SCHEMA_PATHS.some((prefix) => path.startsWith(prefix))) ? "isolated" : "shared";
	};
	const databases = createDatabases({
		adapters: DATABASE_ADAPTERS,
		agentShell: profile.execution.agentShell,
		commandsOf: (tend) => seams.commands?.(tend) ?? profile.execution.commands(tend),
		waitMs: DATABASE_WAIT_MS,
		report: line => console.error(`[${id}] ${line}`),
		pantry: profile.state.stationId("pantry"),
		workers: id,
		holderOf,
		liveHolders: async () => [...new Set((await standingIn()).map((holder) => holder.sessionId))],
		finishedHolders: async () => {
			const entries = (await Promise.all(standingRosters.map(([, each]) => each.entries()))).flat();
			return entries.flatMap((entry) => (entry.sessionId !== undefined && (entry.done !== undefined || entry.leaving !== undefined || entry.departed === true) ? [entry.sessionId] : []));
		},
		monitorHolders: async () => new Set((await monitorStore.list()).map((record) => record.sessionId)),
		ownCheckout: async (tend, { station, sessionId }) => {
			if (station !== id) return noteOf(await tend.actions.invoke({ as: sessionId, operation: `actions.${station}.ownClone`, input: {} }), station);
			const commands = seams.commands?.(tend) ?? profile.execution.commands(tend);
			const carrier = createWorkCarrier({ runner: commands });
			return createOwnCheckouts({
				station: "workers",
				roster,
				commands,
				storage: profile.execution.workspaceStorage,
				catalog: profile.repositories.catalog,
				ownClone: (slot, repository, branch) => cloneFor(tend, slot, repository, branch),
				carry: (from, to) => carrier.into(from, to),
			}).give(sessionId);
		},
		writes: databaseWritesOf(profile, environment),
		leaseMigrations: leaseMigrationsOf(profile, environment),
		newId: io.newId,
		sleep,
		now,
	});
	const databaseActions = (): Record<string, ActionSection<WorkerRegion, WorkerCard>> =>
		profile.providers.pantry
			? {
					database: {
					description: "Request a local database from Pantry for your checkout. Choose needs explicitly: db for migrations, codegen and SQL-only tests; auth for integration tests and db:seed; full for the dashboard dev server and e2e. Your main database (lease main, the default) is written to your clone's gitignored .env; another lease name (a, b, pr-3974) gives you another database of your own, its keys written to .pantry/<name>.env in your checkout, up to 3 in all. fresh: true starts a clean one of your own from the schema with the repository's standard seed; otherwise you may get the shared database every Worker on this schema uses, with what earlier work left in it. Call once before app/tests/migrations, and again after changing a migration. It answers within a minute; if Pantry is still working you get a message when it is ready, and Workers keeps your place. Storage comes with an auth or full lease: the same file names its own fake GCS as STORAGE_EMULATOR_HOST, which sends every GCS client run in the checkout (Bun loads .env by itself) to that fake GCS, so never run gcs:start or gcs:stop; ask with storage: \"none\" for runs that must reach real GCS, such as a replay seeded to a real sandbox bucket. Never run supabase start, stop, status or db reset yourself.",
						access: "all" as const,
						input: databaseInput,
						run: async (tend: Tend<WorkerRegion, WorkerCard>, input: { needs: Need; lease?: string; fresh?: boolean }, ctx: ActionProps) => {
							const sessionId = agentSessionOf(ctx.caller, "A database is asked for by the Worker that needs it.");
							const session = ctx.sessions.find((candidate) => candidate.id === sessionId);
							const name = session === undefined ? sessionId : session.displayName.trim() === "" ? session.callsign : session.displayName;
							return databases.ask(tend, sessionId, name, await leaseModeOf(tend, sessionId), needOf(input.needs), leaseChoiceOf(input));
						},
					},
					releaseDatabase: {
						description: "Give back a database you hold from the Pantry station (an isolated one is dropped): name its lease, or name none to give back every one. Releasing main puts your .env back. Name a holder (a session id) to give back that Worker's databases instead: its supervisor and the person may.",
						access: "all" as const,
						input: { lease: databaseInput.lease, holder: { type: "string", optional: true, description: "The session id of a Worker you supervise whose databases to give back; leave it out for your own." } },
						run: async (tend: Tend<WorkerRegion, WorkerCard>, input: { lease?: string; holder?: string }, ctx: ActionProps) => {
							const slot = input.lease === undefined ? undefined : slotOf(input.lease);
							if (input.holder === undefined || input.holder.trim() === "") return databases.release(tend.requests, agentSessionOf(ctx.caller, "A database is released by the Worker that holds it, or by naming its holder."), slot);
							const refusal = holderReleaseRefusal(callerOf(ctx.caller), input.holder, standing?.workers ?? []);
							if (refusal !== null) throw new Error(refusal);
							return databases.release(tend.requests, input.holder, slot);
						},
					},
				}
			: {};


	let standing: WorkersProjection | undefined;
	let hasHeardSpokenDrafts = false;
	let hasMovedAsks = false;
	const foldersOrNone = async (): Promise<FolderRecord> => (await quietly(folders.read())) ?? NO_FOLDERS;
	const regionOf = async (projection: WorkersProjection, ctx: StationProps, index: ProjectIndex): Promise<WorkerRegion> => {
		const open = openAsksOrNone();
		const folders = await foldersOrNone();
		const defaultRepository = profile.repositories.default;
		const drawn = onPage(projection);
		return {
			...drawn,
			...workersFiled(drawn.workers, ctx.sessions, index),
			backlog: backlogId,
			...(login === undefined ? {} : { login }),
			monitors: standingMonitors,
			saved: standingSaved,
			handoffs: standingHandoffs,
			folders,
			asks: open,
			repositories: profile.repositories.allowed,
			...(defaultRepository === undefined ? {} : { defaultRepository }),
			machine: machine.transport === "local" ? "local" : machine.host,
			scheduledSends: await scheduledSends.upcoming(),
		};
	};
	const publishWith = async (tend: Tend<WorkerRegion, WorkerCard>, ctx: StationProps, projection: WorkersProjection, index: ProjectIndex) => {
		standing = projection;
		await tend.draw(await regionOf(projection, ctx, index));
	};
	const publish = async (tend: Tend<WorkerRegion, WorkerCard>, ctx: StationProps, projection: WorkersProjection) => publishWith(tend, ctx, projection, await readIndex());
	const drafted = async (tend: Tend<WorkerRegion, WorkerCard>, ctx: StationProps) => {
		standing = projectWorkers(await roster.entries(), ctx.sessions, standing?.cleanupFailures ?? []);
		await tend.draw(await regionOf(standing, ctx, await readIndex()));
	};
	const prestart = async (tend: Tend<WorkerRegion, WorkerCard>, input: InferActionInput<ReturnType<typeof prestartInput>>, ctx: ActionProps) => {
		if (ctx.agentChoice.kind !== "available") throw new Error(ctx.agentChoice.kind === "unavailable" ? ctx.agentChoice.reason : "Workers has no agent program to start this draft on.");
		const { choice, preview } = ctx.agentChoice;
		const model = choice.model === undefined ? undefined : modelValueOf(choice.model);
		const selection = { program: choice.program, ...opt("model", model), ...opt("thinkingLevel", choice.effort) };
		const selected = workerController.policySelection(selection);
		const accepted = await enqueue(tend, ctx, {
			role: "frontline",
			goal: DRAFT_GOAL,
			origin: originOf(ctx.caller),
			...selection,
			...opt("account", choice.account),
			launchPreview: preview,
			...opt("workspace", workspaceChoice(input.workspace)),
			...opt("link", input.link),
			interactive: true,
			provisional: true,
			requestId: input.requestId,
		}, selected);
		await drafted(tend, ctx);
		return { ...accepted, agentChoice: choice, launchPreview: preview };
	};
	const redrawn = async (tend: Tend<WorkerRegion, WorkerCard>, ctx: StationProps) => publish(tend, ctx, standing ?? (await workerController.settle(tend, ctx)));
	const reconciled = async (tend: Tend<WorkerRegion, WorkerCard>, ctx: StationProps) => publish(tend, ctx, await workerController.settle(tend, ctx));
	const republishing = (section: ActionSection<WorkerRegion, WorkerCard>, republish: typeof redrawn): ActionSection<WorkerRegion, WorkerCard> => ({
		...section,
		run: async (tend, input, ctx) => {
			const answered = await section.run(tend, input, ctx);
			await republish(tend, ctx);
			return answered;
		},
	});
	const redrawing = (section: ActionSection<WorkerRegion, WorkerCard>): ActionSection<WorkerRegion, WorkerCard> => republishing(section, redrawn);
	const reconciling = (section: ActionSection<WorkerRegion, WorkerCard>): ActionSection<WorkerRegion, WorkerCard> => republishing(section, reconciled);

	const repositoryOf = (name: string): ManagedRepository => {
		if (!isManagedRepository(name, profile.repositories.catalog)) throw new Error(`The repository is not managed here: ${name}.`);
		return name;
	};

	const requestedInput = (request: Held<Delegation, Launched>, goal: string, batch?: WorkerBatch): DelegateWorkerInput => ({
		role: request.input.role,
		goal,
		...opt("instruction", request.input.instruction),
		origin: { kind: "station", stationId: request.from.kind === "station" ? request.from.stationId : id, goal: goal.split("\n")[0] ?? goal },
		workspace: request.input.workspace.mode === "conversation"
			? { mode: "conversation" }
			: { mode: "isolated", repository: repositoryOf(request.input.workspace.repository), branch: request.input.workspace.branch },
		refs: refsAsked(request),
		requestId: request.id,
		...opt("program", request.input.program),
		...opt("model", request.input.model),
		...opt("thinkingLevel", request.input.thinkingLevel),
		...opt("batch", batch),
	});
	const tellQueued = async (tend: Tend<WorkerRegion, WorkerCard>, slot: string): Promise<void> => {
		const entry = (await roster.entries()).find((candidate) => candidate.slot === slot);
		if (entry?.sessionId === undefined) return;
		for (const queued of untoldOf(entry)) {
			await tend.sessions.send({ id: entry.sessionId, body: queuedWords(queued, batchCompact(tend)), delivery: "queue", when: "now", requestId: `batch-${slot}-${queued.ticket}`.toLowerCase() });
			await roster.patch(slot, (current) => toldOf(current, queued.ticket));
		}
	};
	const tellAllQueued = async (tend: Tend<WorkerRegion, WorkerCard>): Promise<void> => {
		for (const entry of await roster.entries()) if (untoldOf(entry).length > 0) await quietly(tellQueued(tend, entry.slot));
	};
	const joinBatch = async (tend: Tend<WorkerRegion, WorkerCard>, slot: string, queued: BatchTicket): Promise<void> => {
		await roster.patch(slot, (entry) => {
			const joined = queuedAt(entry, queued);
			return entry.sessionId === undefined ? { ...joined, goal: batchGoal(joined.batch!.queue, batchCompact(tend)) } : joined;
		});
		await tellQueued(tend, slot);
	};
	const batchRequest = async (tend: Tend<WorkerRegion, WorkerCard>, ctx: StationProps, request: Held<Delegation, Launched>, project: string): Promise<Launched | null> => {
		const repository = request.input.workspace.mode === "isolated" ? request.input.workspace.repository : CONVERSATION_ONLY;
		const ticket = ticketsOfRefs(request.input.refs)[0] ?? request.id;
		const queued: BatchTicket = { ticket, requestId: request.id, brief: request.input.goal, told: false };
		const placed = placementOf(await roster.entries(), ctx.sessions, { project, repository, ticket, requestId: request.id }, profile.batches).value;
		switch (placed.kind) {
			case "wait": return null;
			case "join":
				if (!placed.joined) await joinBatch(tend, placed.slot, queued);
				return { slot: placed.slot };
			case "open":
				return { slot: (await enqueue(tend, ctx, requestedInput(request, batchGoal([queued], batchCompact(tend)), { project, queue: [queued] }))).slot };
		}
	};
	const launchRequests = (tend: Tend<WorkerRegion, WorkerCard>, ctx: StationProps) =>
		launchRequested({ tend, ctx }, async (request) => {
			if (request.input.batch !== undefined) return batchRequest(tend, ctx, request, request.input.batch.project);
			return { slot: (await enqueue(tend, ctx, requestedInput(request, request.input.goal))).slot };
		});

	type Handle = Tend<WorkerRegion, WorkerCard>;
	type ArchiveItem = { by: "workerId" | "sessionId" | "slot"; id: string; reach: "worker" | "tree"; inFolder: boolean };
	const archiveItemsOf = async (input: InferActionInput<typeof archiveInput>, ctx: ActionProps): Promise<ArchiveItem[]> =>
		(await Promise.all(input.workers.map(async (item): Promise<ArchiveItem[]> => {
			if (item.by !== "folder") return [{ by: item.by, id: item.id, reach: item.reach, inFolder: false }];
			const members = await folderMembers(item.id, ctx);
			if (members.length === 0) throw new Error(`Folder ${item.id} holds no Worker to archive.`);
			return members.map((worker) => worker.sessionId === null
				? { by: "slot", id: worker.slot, reach: item.reach, inFolder: true }
				: { by: "sessionId", id: worker.sessionId, reach: item.reach, inFolder: true });
		}))).flat();
	const archiveItems = (items: readonly ArchiveItem[], skipsRunning: (item: ArchiveItem) => boolean) => async (tend: Handle, _input: unknown, ctx: ActionProps) => {
		const caller = originOf(callerOf(ctx.caller));
		const requests = items.map((item) => ({ by: item.by, id: item.id, reach: item.reach, skipRunning: skipsRunning(item) }));
		const answered = await workerController.archiveMany(tend, ctx, { workers: requests }, caller, standing);
		await drafted(tend, ctx);
		const [first] = answered.accepted;
		return first === undefined ? answered : { ...answered, slot: first.slot, sessionId: first.sessionId, role: first.role };
	};
	const deleteWorker = async (tend: Handle, input: InferActionInput<typeof deleteInput>) => {
		if (input.confirmed !== true) throw new Error("Confirm deleting the Worker's record and its clone, local work included.");
		const isNamedAs = (candidate: RosterEntry): candidate is RosterEntry & { sessionId: string } =>
			candidate.sessionId !== undefined && (candidate.slot === input.workerId || candidate.sessionId === input.workerId);
		const entry = (await roster.entries()).find(isNamedAs);
		if (entry === undefined) throw new Error(`No Worker here answers to ${input.workerId}.`);
		await tend.sessions.delete(entry.sessionId);
		return { slot: entry.slot, sessionId: entry.sessionId };
	};
	const sameWorkspace = (entry: RosterEntry): { mode: "attached"; cwd: string } | { mode: "conversation" } => {
		if (entry.workspace === undefined || entry.workspace.mode === "foreign") throw new Error("That Worker has no workspace Tend keeps to start afresh in.");
		return "cwd" in entry.workspace ? { mode: "attached", cwd: entry.workspace.cwd } : { mode: "conversation" };
	};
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

	const shelf = folderActions({ roster, folders, steward, redrawn, redrawing, now, newId: profile.execution.newId });

	const workerKeyed = (workers: readonly WorkerSummary[], key: string): WorkerSummary | undefined =>
		workers.find((candidate) => candidate.sessionId === key || candidate.slot === key || candidate.workerId === key);
	const workerFacts = async (ids: readonly string[]) => {
		if (standing === undefined) throw new Error("Workers has not read its Workers yet.");
		const { workers } = standing;
		return new Map(ids.map((key) => {
			const worker = workerKeyed(workers, key);
			return [key, worker === undefined ? GONE_WORKER : workerFactsOf(worker)] as const;
		}));
	};
	const heldWorkers = async (ids: readonly string[]) => {
		const workers = standing?.workers ?? [];
		return ids.filter((key) => workerKeyed(workers, key) !== undefined);
	};
	const lead = workersLead(id, { root: workersRoot, facts: { subject: "Worker", facts: WORKER_FACTS, held: heldWorkers, read: workerFacts }, now: stamp, newId: profile.execution.newId }, sessionMonitors, profile.caveman.lead);
	const monitorCallerOf = (ctx: ActionProps): MonitorCaller => {
		const leading = lead.leadOf(ctx.caller, ctx.sessions);
		return leading === null ? callerOf(ctx.caller) : { kind: "lead", sessionId: leading };
	};
	const leadRepository = profile.repositories.default;
	const leadClone = (tend: Handle) => async () => {
		if (leadRepository === undefined) throw new Error("The Lead Worker has no repository to clone: set Workers' default repository.");
		return cloneFor(tend, deterministicSlot(`${id}:lead`), leadRepository);
	};
	const reachFor = (tend: Handle, leadId: string | null): Reach => {
		const standing = (): string => {
			if (leadId === null) throw new Error("No Lead Worker stands to reach this station: open it first.");
			return leadId;
		};
		return {
			listing: () => tend.stations.actions(),
			grant: async (operations) => lead.reach(tend, standing(), operations),
			invoke: (operation, input) => tend.actions.invoke({ as: standing(), operation, input }),
		};
	};
	const warnLine = (line: string): void => console.warn(`[${id}] ${line}`);
	const retirement = createSessionRetirement<Tend<WorkerRegion, WorkerCard>>({ station: id, now, warn: warnLine, roster, commandsOf: (tend) => profile.execution.commands(tend), isLead: (session) => lead.isLead(session) });
	const drawRestedWork = createRestedWorkPage(id, { now, warn: warnLine });
	const drawBatches = createBatchesPage(id, { now, warn: warnLine });
	const retireSessions = async (tend: Tend<WorkerRegion, WorkerCard>, ctx: StationProps): Promise<void> => {
		const records = await workflowStore.all();
		const unstaged = ctx.sessions.filter((session) => records.every((record) => stageHolding(record, session.id) === null));
		await retirement.pass(tend, unstaged, { know: (entry, session) => ({ isSettled: hasReclaimedClone(entry) || workerController.hasFinishedPr(session.id), about: workerAboutOf(entry), heads: workerController.finishedHeadsOf(session.id) }), also: [], signal: ctx.signal });
	};
	const isLeadSession = (ctx: StationProps, sessionId: string): boolean => ctx.sessions.some((session) => session.id === sessionId && lead.isLead(session));
	const projectionNow = async (ctx: StationProps): Promise<WorkersProjection> => standing ?? projectWorkers(await roster.entries(), ctx.sessions);
	const sessionOfWorker = async (ctx: StationProps, key: string) => {
		const worker = workerKeyed((await projectionNow(ctx)).workers, key);
		return { worker, session: ctx.sessions.find((candidate) => candidate.id === (worker?.sessionId ?? key)) };
	};
	const namedFor = async (key: string, ctx: ActionProps): Promise<Named> => {
		const { worker, session } = await sessionOfWorker(ctx, key);
		if (worker === undefined && session === undefined) return { sessionId: key, slot: null };
		return {
			sessionId: session?.id ?? worker?.sessionId ?? null, slot: worker?.slot ?? null,
			...opt("workerId", worker?.workerId), ...opt("callsign", session?.callsign), ...opt("displayName", session?.displayName),
			ticket: worker?.ticket ?? null, launchTicket: worker?.launchTicket ?? null, pr: worker?.done?.pr ?? null,
		};
	};
	const subjectFor = async (key: string, ctx: ActionProps): Promise<Subject> => workerSubject(await namedFor(key, ctx));
	const groupSubjectFor = async (key: string, ctx: ActionProps): Promise<Subject> => {
		const own = await subjectFor(key, ctx);
		const { worker } = await sessionOfWorker(ctx, key);
		if (worker === undefined) return own;
		const record = await foldersOrNone();
		const folder = record.folders.find((candidate) => candidate.id === record.filed[worker.slot]?.folder);
		const ancestors = await Promise.all(ancestorsOf((await projectionNow(ctx)).workers, worker)
			.map(async (ancestor) => workerSubject({ ...await namedFor(ancestor.slot, ctx), pr: null }).names));
		return { ...own, names: [...new Set([...own.names, ...(folder === undefined ? [] : [folder.id, folder.label]), ...ancestors.flat()])] };
	};
	const folderMembers = async (folderId: string, ctx: ActionProps): Promise<WorkerSummary[]> => {
		const record = await foldersOrNone();
		if (!record.folders.some((folder) => folder.id === folderId)) throw new Error(`No folder ${folderId}: read its id from folders.`);
		const filed = new Set(slotsIn(record, folderId));
		return (await projectionNow(ctx)).workers.filter((worker) => filed.has(worker.slot) && worker.state !== "archived");
	};
	const monitorSubjectsOf = async (monitorId: string): Promise<readonly string[]> => {
		const record = (await monitorStore.list()).find((candidate) => candidate.id === monitorId);
		if (record === undefined) return [monitorId];
		return record.slot === undefined ? [] : [record.slot];
	};
	type Input = Record<string, unknown>;
	const field = (name: string) => (input: Input): readonly string[] => [String(input[name] ?? "")];
	const PRESS_KEYS: Record<Exclude<(typeof PRESSES)[number], "archive">, (input: Input) => readonly string[] | Promise<readonly string[]>> = {
		answer: field("sessionId"), closeDone: field("sessionId"), dismissRestedWork: field("sessionId"), delete: field("workerId"), endWorkflow: async (input) => [await workflows.ownerOf(String(input.workflow ?? ""))],
		"to-prs": field("sessionId"), retry: field("workerId"), cancel: field("workerId"), stopTree: field("root"),
		setMonitor: (input) => monitorSubjectsOf(String(input.monitorId)), removeMonitor: (input) => monitorSubjectsOf(String(input.monitorId)),
	};
	const isBoardQuestion = (ctx: ActionProps, input: Input): boolean => {
		const requestId = String(input.requestId ?? "");
		const asked = asks.find(requestId)?.movedTo ?? requestId;
		return boardAsksOn(ctx.sessions, String(input.sessionId ?? "")).some((ask) => ask.id === asked);
	};
	const isPress = (name: string): name is (typeof PRESSES)[number] => (PRESSES as readonly string[]).includes(name);
	const isPersonal = (name: string): boolean => name !== "delegate" && ((READS as readonly string[]).includes(name) || (STARTS as readonly string[]).includes(name) || (ORGANIZING as readonly string[]).includes(name));
	type Section = ActionSection<WorkerRegion, WorkerCard>;
	type Run = (tend: Handle, input: Input, ctx: ActionProps) => unknown;
	const guardedArchive: Run = async (tend, input, ctx) => {
		const items = await archiveItemsOf(input as InferActionInput<typeof archiveInput>, ctx);
		const leadId = lead.leadOf(ctx.caller, ctx.sessions);
		const words = leadId === null ? [] : wordsOf((await tend.sessions.transcript({ id: leadId })).items);
		const ownNames = new Map(await Promise.all(items.map(async (item) => [item.id, (await subjectFor(item.id, ctx)).names] as const)));
		const namedItself = (item: ArchiveItem): boolean => words.some((word) => namesSubject(word, ownNames.get(item.id) ?? []));
		const skipsRunning = (item: ArchiveItem): boolean => leadId !== null && (item.inFolder || item.reach === "tree" || !namedItself(item));
		return lead.press(archiveItems(items, skipsRunning), () => Promise.all(items.map((item) => groupSubjectFor(item.id, ctx))))(tend, input, ctx);
	};
	const guardedPress = (name: (typeof PRESSES)[number], run: Run): Run => {
		if (name === "archive") return guardedArchive;
		const subjects = async (input: Input, ctx: ActionProps) => Promise.all((await PRESS_KEYS[name](input)).map((named) => subjectFor(named, ctx)));
		if (name === "answer") return (tend, input, ctx) => {
			const called = ctx.caller;
			const onBoard = isBoardQuestion(ctx, input);
			if (called.kind === "agent" && !onBoard) throw new Error("Only the person answers a Worker's dialog.");
			return lead.press((t: Handle, i: Input, c: ActionProps) => run(t, i, onBoard ? { ...c, caller: called } : c), subjects)(tend, input, ctx);
		};
		return lead.press(run, subjects);
	};
	const leading = (sections: Record<string, Section>): Record<string, Section> => Object.fromEntries(Object.entries(sections).map(([name, section]) => {
		const run = section.run as Run;
		if (isPress(name)) return [name, { ...section, run: guardedPress(name, run) } as Section];
		return [name, isPersonal(name) ? ({ ...section, run: lead.asPerson(run) } as Section) : section];
	}));

	return defineWorkerStation<WorkerRegion, WorkerCard>(workerController, {
		id,
		sessionCapabilities: { forSession: (session, ctx) => (lead.isLead(session) ? lead.grants(session.id) : workerController.capabilitiesFor(session, ctx)) },
		title: "Workers",
		icon: "users",
		settings: WORKERS_SETTINGS,
		machine,
		mail: { relations: (sender, recipient) => relationTagsOf(standing?.workers ?? [], sender, recipient) },
		loop: {
			every: `${MONITOR_EVERY_MS / 1_000}s`,
			run: async (tend, ctx) => {
				const { step, end } = namedSteps(ctx.signal, { pass: "Workers", now, report: (line) => console.error(`[${id}] ${line}`) });
				let monitorsPassed = false;
				const passMonitors = async (): Promise<void> => {
					monitorsPassed = true;
					const ticked = await step("ticking monitors", () => quietly(monitorRunner.tick(tend, ctx.signal)));
					standingMonitors = ticked ?? {};
					if (ticked !== undefined) await step("keeping monitor boxes", () => monitorBoxes.keep(tend, ticked, ctx.sessions.map((session) => session.id)));
					await step("passing lead monitors", () => quietly(lead.passMonitors(tend, ctx.sessions)));
					const failures = await step("passing scheduled sends", () => quietly(scheduledSends.pass(
						liveSendChecks(profile.execution.commands(tend, { githubRequests: { to: prsId } }), `${prsSettings.owner}/${prsSettings.repo}`, prsSettings.reviewBot),
						{
							isGone: (sessionId) => answeredGone(tend.sessions.await, sessionId),
							fallback: async () => ctx.sessions.find((session) => lead.isLead(session))?.id ?? (await lead.open(tend, ctx.sessions, leadClone(tend))).sessionId,
							send: async (mail) => { await tend.sessions.send({ ...mail, delivery: "steer", when: "now" }); },
						},
					)));
					for (const failure of failures ?? []) console.warn(`[${id}] scheduled send ${failure.id} could not go out: ${failure.message}`);
				};
				try {
					await step("recovering GitHub requests", () => quietly(recoverGitHubRequests(tend.requests, prsId)));
					await step("retargeting sessions from PRs", async () => {
						for (const session of ctx.sessions) if (retargetedFromPrs(session.refs ?? []) !== null) await quietly(renameSession(tend.sessions, session.id, (identity) => ({ ...identity, refs: retargetedFromPrs(identity.refs) ?? identity.refs })));
					});
					const handoffs = await step("advancing babysitting", () => babysitting.advance({
						pass: { tend, ctx },
						sessions: ctx.sessions,
						compact: (id) => tend.sessions.configure({ id, setting: "compact", value: null }),
						move: (id) => tend.sessions.move(id, profile.state.stationId("fixers")),
						revive: (id) => tend.sessions.revive(id, { then: "continue" }),
						watch: async () => { throw new Error("Only Fixers can bind the watch."); },
						legacy: legacyQueue(profile.state.stationId("fixers"), legacyRequestsRoot(environment)),
					}));
					standingHandoffs = Object.fromEntries(handoffs);
					await step("ticking Ogidoc", () => quietly(ogidoc.tick(tend)));
					await step("ticking Ogimap", () => quietly(ogimap.tick(tend)));
					const carried = (await step("answering carried requests", () => quietly(answerCarried({ tend, ctx }, legacyQueue(id, legacyRequestsRoot(environment)), [DELEGATE])))) ?? new Set<string>();
					const uncarried = { ...ctx, requests: ctx.requests.filter((request) => !carried.has(request.id)) };
					const unwanted = (await step("launching requested Workers", () => quietly(launchRequests(tend, uncarried)))) ?? [];
					await step("telling queued Workers", () => quietly(tellAllQueued(tend)));
					await step("answering carry conflicts", () => quietly(answerCarryConflicts({ tend, ctx: uncarried }, { record: carryConflicts, workers: id, now: stamp,
						launch: async (conflict, brief) => ({ slot: (await enqueue(tend, uncarried, {
							role: "frontline", goal: brief, origin: { kind: "station", stationId: conflict.stationId, goal: brief.split("\n")[0] ?? brief },
							workspace: { mode: "conversation" }, refs: [], requestId: conflict.requestId,
						})).slot }) })));
					for (const stray of unwanted) console.error(`[${id}] ${stray.id} was ${stray.refusal === null ? "dropped" : `refused ("${stray.refusal}")`} while its Worker was launched; the Worker stands in ${stray.slot} as Workers' own — archive it here if it should not run.`);
					if (!hasMovedAsks) {
						const moved = await step("moving open asks", () => quietly(moveOpenAsks({ record: asks, sessions: ctx.sessions, raise: (sessionId, request) => tend.sessions.ask(sessionId, request), station: id, title: "Workers", requestFor: async (ask) => { const staged = await replacements.find(ask.id); return staged === null || staged.message === undefined ? null : replacement.confirmFor(staged); } })));
						hasMovedAsks = moved !== undefined;
					}
					if (!hasHeardSpokenDrafts) {
						hasHeardSpokenDrafts = true;
						await step("locking spoken drafts", () => quietly(workerController.drafts.lockSpoken(tend, ctx)));
					}
					await step("reaping drafts", () => quietly(workerController.drafts.reap(tend, ctx)));
					const repository = profile.repositories.default;
					if (repository !== undefined) await step("warming a spare clone", () => quietly(workerController.warmSpare(tend, repository)));
					const projection = await step("reconciling Workers and reading resting Workers' checkouts", () => workerController.reconcile(tend, ctx));
					const leadId = (): string | null => ctx.sessions.find((session) => lead.isLead(session))?.id ?? null;
					await step("drawing rested work", () => quietly(roster.entries().then((entries) => drawRestedWork(tend, leadId(), entries, ctx.sessions))));
					await step("drawing batches", () => quietly(roster.entries().then((entries) => drawBatches(tend, leadId(), entries, ctx.sessions))));
					await step("retiring sessions", () => quietly(retireSessions(tend, ctx)));
					await step("passing revise requests", () => quietly(revising.pass({ tend, ctx }, {
						station: id,
						ownerOf: (pr) => workerOnPr(ctx.sessions, projection.workers, pr),
						lead: async () => leadId() ?? (await lead.open(tend, ctx.sessions, leadClone(tend))).sessionId,
						send: (sessionId, body, requestId) => tend.sessions.send({ id: sessionId, body, delivery: "steer", when: "now", tags: ["revise"], requestId: `revise-${requestId}` }).then(() => {}),
						isComing: async (sessionId) => (await prsRoster.entries()).some((entry) => entry.sessionId === sessionId && entry.archived !== true),
						standing: async (sessionId, since) => {
							const worker = projection.workers.find((candidate) => candidate.sessionId === sessionId);
							const held = ctx.sessions.find((session) => session.id === sessionId);
							const isAsking = openAskFrom(openAsksOrNone(), sessionId) !== null || held?.conversation?.ask !== undefined || (held?.conversation !== undefined && held.conversation.asks.waiting > 0);
							const done = worker?.done;
							const isDone = done !== undefined && done.at >= since;
							return { isRunning: worker?.state === "running", isAsking, hasDone: isDone, reply: isDone ? done.summary : "" };
						},
					})));
					const index = await step("reading the ticket index", () => readIndex());
					await step("stamping Workers", () => quietly(stampWorkers(tend, ctx.sessions, projection.workers, index)));
					await step("settling workflows", () => quietly(workflows.settle(tend, ctx)));
					if (profile.providers.pantry) {
						await step("installing the Supabase shim", () => quietly(installSupabaseShim(shimDirectoryOf(environment))));
						await step("ticking databases", () => quietly(databases.tick(tend, ctx)));
					}
					await step("refusing unread requests", () => quietly(refuseUnread({ tend, ctx: uncarried }, workersReads(profile), "Workers")));
					await step("sweeping the shelf", () => quietly(shelf.sweep()));
					await step("ticking the lead", () => quietly(lead.tick(tend, ctx.sessions)));
					await passMonitors();
					standingSaved = await step("reading saved code", () => savedCodeFactsOf(ctx.sessions.map((session) => session.id), (session) => tend.code.heldList({ session })));
					const databaseChips = profile.providers.pantry ? await step("reading database chips", () => databases.chips(ctx)) : [];
					await step("wearing chips", () => wearChips(tend, ctx, projection, { monitors: standingMonitors, saved: standingSaved }, new Map([...databaseChips, ...handoffs])));
					await step("publishing the board", () => publishWith(tend, ctx, projection, index));
					await step("passing lead watches", () => lead.passWatches(tend, ctx.sessions));
					await step("passing lead talk-back", () => quietly(lead.passTalkBack(tend, ctx.sessions)));
				} catch (error) {
					if (error instanceof PassStopped) return;
					if (monitorsPassed) throw error;
					try { await passMonitors(); }
					catch (late) {
						if (late instanceof PassStopped) return;
						throw new AggregateError([error, late], "The Workers pass and its monitors failed.");
					}
					throw error;
				} finally {
					end();
				}
			},
		},
		prompted: {
			run: async (tend, { session, words }, ctx) => {
				if (!ctx.sessions.some((held) => held.id === session.id && held.unlisted === true)) return;
				if (await workerController.drafts.lockHeard(tend, session.id, words, sleep, ctx.signal)) await drafted(tend, ctx);
			},
		},
		arrival: {
			run: async (tend, session, ctx) => {
				await stampArrival(tend.sessions, session, readIndex, backlogId);
				const arrived = await quietly(peers().then((siblings) => registerArrival(roster, siblings, session.id)));
				await workerController.adopt(session);
				if (arrived != null) await quietly(tend.sessions.send({ id: session.id, body: arrivalBrief({ workers: id, prs: prsId }, arrived.goal), delivery: "steer", when: "now", tags: ["moved-in"], requestId: `moved-in-${session.id}-${now()}` }));
				const projection = await workerController.settle(tend, ctx);
				const worker = projection.workers.find((candidate) => candidate.sessionId === session.id);
				await tend.sessions.draw(session.id, workerCard(worker));
				chipWearing.forget(session.id);
				await publish(tend, ctx, projection);
			},
		},
		sessionLifecycle: {
			remove: async (tend, event, ctx) => {
				await quietly(monitorActions.dismissed(event.session.id));
				await quietly(workflows.removed(tend, event.session.id));
				await quietly(babysitting.withdraw({ tend, ctx }, event.session.id));
				await quietly<unknown>(profile.providers.pantry ? databases.release(tend.requests, event.session.id) : databases.restore(event.session.id));
				return workerController.remove(tend, event, ctx);
			},
			restore: async (tend, session) => {
				await workerController.restore(tend, session);
			},
		},
		actions: readsMarked(WORKERS_READS, seams.actionFields ?? actionFieldsOf(tendSdk), titled(WORKERS_TITLES, WORKERS_EFFECTS, lead.policed(leading({
			...boardActions,
			...ogidoc.actions,
			...ogimap.actions,
			done: reconciling({
				description:
					"Say that your work is done — pushed, merged, or nowhere it needs to be — in one sentence, naming your PR when there is one (opened as a draft; Fixers marks it ready once its self-review approves, never you). Then end your turn and wait: the person decides whether this session babysits the PR, carries on, or is archived. Never archive yourself; never call this before the work is really on GitHub.",
				input: doneInput,
				run: async (tend, input: InferActionInput<typeof doneInput>, ctx) => {
					if (profile.providers.pantry && ctx.caller.kind === "agent") await refuseDatabaseDrift(profile.execution.commands(tend), await holderOf(ctx.caller.sessionId), DATABASE_ADAPTERS);
					const said = await workerController.done(ctx, input, originOf(ctx.caller));
					if (profile.providers.pantry && ctx.caller.kind === "agent") await quietly(databases.release(tend.requests, ctx.caller.sessionId));
					if (ctx.caller.kind === "agent") await handBranchPrToPrs(tend, ctx, ctx.caller.sessionId);
					return said;
				},
			}),
			closeDone: reconciling({
				description: "Close a Worker's done banner: its done word is forgotten, so the Worker stops waiting on the person's call.",
				delegable: true,
				input: { sessionId: { type: "string" as const, description: "The Worker session whose done banner to close." } },
				run: (_tend: Tend<WorkerRegion, WorkerCard>, input: { sessionId: string }, ctx: ActionProps) => workerController.closeDone(ctx, input),
			}),
			dismissRestedWork: {
				description: "Keep a Worker's work outside a PR as it is, once Brian says so: its line leaves the lead's \"Rested with work outside a PR\" board until what it rested with changes.",
				access: "user",
				delegable: true,
				input: { sessionId: { type: "string" as const, description: "The Worker session whose line to take off the board." } },
				run: async (_tend: Tend<WorkerRegion, WorkerCard>, input: { sessionId: string }) => {
					if (!(await dismissRestedWork(roster, input.sessionId))) throw new Error("That Worker has no line on the board of work outside a PR.");
					return { dismissed: input.sessionId };
				},
			},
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
			"to-prs": {
				description: "Send this Worker and its PR to Fixers. An agent gives `summary` and `body`; a person may leave them out. Fixers posts `summary` on the PR and sets its description to `body` when it takes the PR.",
				delegable: true,
				input: {
					pr: { type: "number" as const, description: "Your authored PR number." },
					sessionId: { type: "string" as const, optional: true, description: "For the user: the Worker session to hand over. An agent hands over only itself." },
					summary: { type: "string" as const, optional: true, description: "What changed since the PR went to Workers, in a few sentences for its reviewers. Fixers posts it on the PR as \"Back for review: <summary>\". Required for an agent." },
					body: { type: "string" as const, optional: true, description: "The full updated PR description, checked against the final diff. Fixers sets the PR's description to it. Required for an agent." },
				},
				run: async (tend: Tend<WorkerRegion, WorkerCard>, input: { pr: number; sessionId?: string; summary?: string; body?: string }, ctx: ActionProps) => {
					if (login === undefined) throw new Error(LOGIN_NOT_CONFIGURED);
					const hand = handOf(ctx.caller, ctx.sessions);
					const words = handbackWordsOf(hand, input);
					const babysitter = babysitterOf(hand, input.sessionId);
					return handToPrs(tend, ctx, babysitter, input.pr, words);
				},
			},
			resolveRevision: {
				description: "Resolve a Fixers revision request that waits on you: give its requestId and the sessionId of the Worker that already works the PR, or leave sessionId out to start a Worker for it. Workers sends that Worker the findings and records which PR it works.",
				access: "all",
				input: { requestId: { type: "string" as const, description: "The request the mail names." }, sessionId: { type: "string" as const, optional: true, description: "The Worker that works the PR; leave out to start one." } },
				run: async (tend: Tend<WorkerRegion, WorkerCard>, input: { requestId: string; sessionId?: string }, ctx: ActionProps) => {
					const request = (await tend.requests.list({ id: input.requestId })).requests.find((candidate) => candidate.id === input.requestId && candidate.kind === REVISE && candidate.outcome.state === "pending");
					if (request === undefined) throw new Error("No revision request is waiting under that id.");
					const revision = decodeRevision(request.input);
					const entries = await roster.entries();
					const isHeld = ctx.sessions.some((session) => !lead.isLead(session) && wearsPr(session, revision.pr) && entries.some((entry) => entry.sessionId === session.id && entry.archived !== true));
					if (isHeld) throw new Error("A Worker already holds this PR.");
					const prs = { owner: prsSettings.owner, repo: prsSettings.repo, station: prsId };
					if (input.sessionId !== undefined) {
						const entry = entries.find((candidate) => candidate.sessionId === input.sessionId && candidate.archived !== true);
						const session = ctx.sessions.find((candidate) => candidate.id === input.sessionId);
						if (entry === undefined || session === undefined || lead.isLead(session)) throw new Error("That session is not a Worker here.");
						await wearPr(tend, ctx, input.sessionId, revision.pr, prs);
						return { requestId: request.id, sessionId: input.sessionId };
					}
					const repository = profile.repositories.default;
					if (repository === undefined) throw new Error(REPOSITORY_NOT_CONFIGURED);
					const accepted = await launchWorker(tend, ctx, {
						role: "frontline",
						goal: `Address the self-review of PR #${revision.pr} (${revision.branch})`,
						origin: originOf(ctx.caller),
						requestId: request.id,
						workspace: { mode: "isolated", repository, branch: revision.branch },
						refs: [{ kind: PR_REF_KIND, id: `#${revision.pr}`, url: `https://github.com/${prs.owner}/${prs.repo}/pull/${revision.pr}`, target: { station: prs.station, desk: String(revision.pr) } }],
					});
					return { requestId: request.id, slot: accepted.slot };
				},
			},
			delegate: {
				description:
					"This is the Tend delegation tool; do not call subagent or launch worker programs through a shell. For Claude Code, choose program: \"claude-code\" and role: \"background\"; discover its configured model ids with models({ program: \"claude-code\" }). Use workerId for inspect, logs, wait, cancel, and retry, and by workerId with that id for archive. Durably accept one goal for a visible Worker and return immediately; a lane in any other station may hand a task off with it: a frontline Worker is a peer in Workers and does not report back, and a background Worker is that lane's supervised child wherever the lane stands; workspace provisioning and session startup continue in managed background work and resume after activation replacement. A frontline Worker is a durable peer and does not report back. A background Worker delegated by a session is its visible supervised child, and its last message is carried to its supervisor when it rests. There is no Worker limit. The terminal report carries success or failure; a resting lifecycle state proves neither. If startup fails or a Worker comes to rest without reporting, the controller durably notifies its supervisor and wakes that session if it is resting. Silence is never reported as success.",
				input: delegateInput(profile),
				title: "New worker…",
				primary: true,
				access: "all",
				run: async (
					tend: Tend<WorkerRegion, WorkerCard>,
					input: DelegateInput,
					ctx: ActionProps,
				) => {
					const named = ctx.start?.program ?? input.program;
					const launch = (selection: NodeSpawn["selection"], workflow: NodeSpawn["workflow"] | undefined) =>
						launchWorker(tend, ctx, {
							role: input.role,
							goal: input.goal,
							origin: originOf(ctx.caller),
							...opt("program", selection.program),
							...opt("workspace", workspaceChoice(input.workspace)),
							...opt("model", selection.model),
							...opt("thinkingLevel", selection.thinkingLevel),
							...opt("interactive", input.interactive),
							...opt("link", input.link),
							...opt("refs", input.refs === undefined ? undefined : validRefs(input.refs)),
							...opt("workflow", workflow),
						});
					if (input.node === undefined) return launch({ ...opt("program", named), ...opt("model", input.model), ...opt("thinkingLevel", input.thinkingLevel) }, undefined);
					return workflows.delegate(tend, ctx, { role: input.role, node: input.node, ...opt("program", named), ...opt("model", input.model), ...opt("thinkingLevel", input.thinkingLevel), ...opt("handoff", input.handoff) }, (spawn) => launch(spawn.selection, spawn.workflow));
				},
			},
			...shelf.actions,
			...recoveryActions<WorkerRegion, WorkerCard>(workerController, { now, pause: sleep }),
			archive: {
				description:
					"Archive Workers by list. An agent in any station archives only the background Workers it started, once each has returned; a refusal names whoever started the Worker. Each item names one Worker, or a folder for every Worker filed there, and reach: worker for only that row, tree for that Worker plus every sub-Worker below it, including frontline Workers in the tree. When the Lead Worker archives a tree or a folder, its running Workers are skipped and answered under skipped. The action checks each Worker, marks accepted Workers as leaving, redraws once, and clone cleanup continues in the background after restarts. Kept clones and failures appear on the board with retry. Archiving a Worker already archived re-checks its kept clone, for the person or its supervisor: the clone is reclaimed once its commits are on origin, rebased or not, and alreadyArchived says reclaimed or still kept and why.",
				input: archiveInput,
				delegable: true,
				run: async (tend: Handle, input: InferActionInput<typeof archiveInput>, ctx: ActionProps) => archiveItems(await archiveItemsOf(input, ctx), () => false)(tend, input, ctx),
			},
			delete: reconciling({
				description: "Permanently delete a Worker, live or archived — Tend's Delete: its record and its clone go, local edits and unpushed commits included. Requires confirmed: true.",
				input: deleteInput,
				access: "user",
				delegable: true,
				confirm: "confirmed",
				run: (tend, input: InferActionInput<typeof deleteInput>) => deleteWorker(tend, input),
			}),

			ask: redrawing(askVerbs.ask),
			answer: redrawing(askVerbs.answer),
			readWorkerTranscript: {
				description: "Read one bounded page of a Worker's conversation, its standing ask, and its durable input revision. Use returned cursors for older or newer pages and contentId for exact oversized content.",
				input: workerTranscriptInput,
				access: "user",
				delegable: true,
				run: (tend, input: InferActionInput<typeof workerTranscriptInput>, ctx) =>
					interactionFor(ctx).read(tend, input),
			},
			replyToWorker: {
				description: "Reply to a Worker: it receives the words as the person's own chat prompt, as the composer sends them. Its answer's turn says what became of the words: handled means the program took them without starting a turn, so nothing runs and the person should be told.",
				input: replyToWorkerInput,
				access: "user",
				delegable: true,
				run: (tend, input: InferActionInput<typeof replyToWorkerInput>, ctx) => interactionFor(ctx).reply(tend, input),
			},
			newWorker: {
				description: "New worker: the draft the person stepped away from, its program standing again, or else a new one on the chosen workspace. Answers the draft's slot, and its session once one stands. User only.",
				input: prestartInput(profile),
				access: "user",
				delegable: true,
				run: async (tend, input: InferActionInput<ReturnType<typeof prestartInput>>, ctx) =>
					(await workerController.drafts.reopen(tend, ctx)) ?? prestart(tend, input, ctx),
			},
			prestart: {
				description: "Start a New worker draft before its first word: a waiting conversation on the chosen workspace, kept off the lists until the person's first message. User only.",
				input: prestartInput(profile),
				access: "user",
				delegable: true,
				run: (tend, input: InferActionInput<ReturnType<typeof prestartInput>>, ctx) => prestart(tend, input, ctx),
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

			...tunnelActions(profile),
			...gcloudActions(profile, io),

			...databaseActions(),

			stationSource: replacement.stationSource,
			replaceStation: redrawing(replacement.replaceStation),
			landReplacement: replacement.landReplacement,

			defineWorkflow: workflows.defineWorkflow,
			endWorkflow: workflows.endWorkflow,
			enter: workflows.enter,
			next: workflows.next,
			leave: workflows.leave,
			planTasks: workflows.planTasks,
			startTask: workflows.startTask,
			cancelTask: workflows.cancelTask,

			addMonitor: {
				description:
					'Add a monitor instead of polling. A check (kind "check", the default): Tend compiles and runs it once before saving, then repeats it about every 30 seconds while you rest; keep it fast, idempotent and read-only, and choose when it fires — on a status change, when the check turns to alert, on every alert, or never — whether it fires only once, and then: mail you, act — run an action you may call, as you (never one that asks for confirmation) — or wake — mail another session you may mail, such as your sub-Worker, and wake it. A refused action pauses it and mails you; it pauses after three consecutive errors. A timer (kind "timer"): at and/or everyMinutes, the same as wakeAt. You may hold at most 5 monitors; remove one when the wait is over. A Worker\'s are deleted when it is archived.',
				access: "station",
				input: addMonitorInput,
				run: (tend: Tend<WorkerRegion, WorkerCard>, input: InferActionInput<typeof addMonitorInput>, ctx: ActionProps) =>
					monitorActions.addAny(tend, input, monitorCallerOf(ctx), ctx.signal),
			},
			scheduleSend: redrawing(scheduledSends.actions.scheduleSend),
			listScheduledSends: scheduledSends.actions.listScheduledSends,
			editScheduledSend: redrawing(scheduledSends.actions.editScheduledSend),
			cancelScheduledSend: redrawing(scheduledSends.actions.cancelScheduledSend),
			markScheduledSent: redrawing(scheduledSends.actions.markScheduledSent),
			wakeAt: {
				description:
					"Wake yourself at a time, on a schedule, or both, without polling or a helper script: a mail \"[monitor <name>] it is <time>: <description>\" reaches you at `at` (a time with its offset) and then every `everyMinutes`, reviving you if you rest. A beat missed while Tend was down fires once, not once per beat. It counts toward your 5 monitors; remove it with removeMonitor.",
				access: "station",
				input: wakeAtInput,
				run: (_tend: Tend<WorkerRegion, WorkerCard>, input: InferActionInput<typeof wakeAtInput>, ctx: ActionProps) =>
					monitorActions.wakeAt(input, monitorCallerOf(ctx)),
			},
			watchSlack: {
				description:
					"Wait for people in Slack without polling: a monitor that reads a thread and the channel after it every 15 minutes (or everyMinutes) and mails you when anyone else replies, edits, deletes or reacts — your own new messages are not news. Give the channel and thread from the message link. It reads the person's Slack login where Pi keeps it and sends it only to slack.com. Remove it with removeMonitor once the wait is over.",
				access: "station",
				input: watchSlackInput,
				run: (tend: Tend<WorkerRegion, WorkerCard>, input: InferActionInput<typeof watchSlackInput>, ctx: ActionProps) => {
					const watch = slackWatchOfLink(input);
					return monitorActions.add(tend, {
						name: input.name,
						description: slackWatchDescription(watch),
						source: slackWatchSource(watch),
						timeoutSeconds: 30,
						when: "every-alert",
						once: false,
						then: { kind: "mail" },
					}, monitorCallerOf(ctx), ctx.signal);
				},
			},
			readSavedCode: {
				description: "Read what a Worker's session saved, sources included: {code: [{name, kind, source, args?, sha256, revision, savedBy, savedAt}]}.",
				access: "user",
				input: readSavedCodeInput,
				run: (tend: Tend<WorkerRegion, WorkerCard>, input: InferActionInput<typeof readSavedCodeInput>) => tend.code.held({ session: input.sessionId }),
			},
			listMonitors: {
				description: "Your monitors with their last run (status, summary, data, log) and whether one is paused. The user sees every Worker's, or one Worker's by workerId.",
				access: "station",
				input: listMonitorsInput,
				run: (_tend: Tend<WorkerRegion, WorkerCard>, input: InferActionInput<typeof listMonitorsInput>, ctx: ActionProps) =>
					monitorActions.list(input, monitorCallerOf(ctx)),
			},
			setMonitor: {
				description: "Disable one of your monitors, or enable it again — which also clears an auto-pause.",
				access: "station",
				input: setMonitorInput,
				run: (_tend: Tend<WorkerRegion, WorkerCard>, input: InferActionInput<typeof setMonitorInput>, ctx: ActionProps) =>
					monitorActions.set(input, monitorCallerOf(ctx)),
			},
			removeMonitor: {
				description: "Delete one of your monitors. The user may delete any Worker's.",
				access: "station",
				input: monitorIdInput,
				run: (_tend: Tend<WorkerRegion, WorkerCard>, input: InferActionInput<typeof monitorIdInput>, ctx: ActionProps) =>
					monitorActions.remove(input, monitorCallerOf(ctx)),
			},

			watch: {
				...lead.watches.actions.watch,
				run: async (tend, input: InferActionInput<typeof lead.watches.actions.watch.input>, ctx: ActionProps) => {
					standing = projectWorkers(await roster.entries(), ctx.sessions, standing?.cleanupFailures ?? []);
					return lead.watches.actions.watch.run(tend, input, ctx);
				},
			},
			unwatch: lead.watches.actions.unwatch,
			lead: {
				description: "Open the Lead Worker: one conversation beside the page that sees every Worker, maps them on its board, proposes what to finish first, and presses for you on your word.",
				input: {},
				access: "user",
				delegable: true,
				run: (tend: Handle, _input: Record<string, never>, ctx: ActionProps) => lead.open(tend, ctx.sessions, leadClone(tend)),
			},
			resetLead: {
				description: "Start the Lead Worker afresh: its conversation starts over with nothing said yet, keeping its board, clone and grants; with none standing, a new one opens in the lead's clone.",
				input: {},
				access: "user",
				delegable: true,
				run: (tend: Handle, _input: Record<string, never>, ctx: ActionProps) => lead.reset(tend, ctx.sessions, leadClone(tend)),
			},
			keptClones: {
				description: "Read the archived Workers whose clone Tend kept because it holds commits on no remote, changed files or something it could not verify: {clones: [{slot, sessionId, ticket, branch, commitsOnNoRemote, reason}], ignoredOnly}, where ignoredOnly counts clones kept only for ignored files. It reads git in each clone and changes nothing; delete one with delete and confirmed: true.",
				input: {},
				access: "user",
				delegable: true,
				run: async (tend: Tend<WorkerRegion, WorkerCard>) => keptClonesIn(profile.execution.commands(tend), await roster.entries()),
			},
			overview: {
				description: "Read every Worker as the page shows it: callsign, attention tier, its word and last line, an open question, a done banner, branch, ticket and project, a batch Worker's queue of tickets, with the Workers it delegated inside it.",
				input: {},
				access: "user",
				delegable: true,
				run: async (tend: Handle, _input: Record<string, never>, ctx: ActionProps) => {
					const region = await regionOf(await projectionNow(ctx), ctx, await readIndex());
					const rows = topRowsOf(workersScreen(region, ctx.sessions), region.workers, ctx.sessions, codeFactsOf(region), now(), region.login ?? null, region.asks ?? [], region.filed ?? {}, region.handoffs ?? {});
					const callsigns = new Map(ctx.sessions.map((session) => [session.id, session.callsign]));
					const summaries = new Map(region.workers.map((worker) => [worker.slot, worker]));
					return { workers: overviewOf(rows, (sessionId) => callsigns.get(sessionId), (sessionId) => isLeadSession(ctx, sessionId), (sessionId) => boardAsksOn(ctx.sessions, sessionId).filter((ask) => ask.answer === null).map((ask) => ({ id: ask.id, waits: ask.wait.waits, ...askerOf(ctx.sessions.find((session) => session.id === sessionId), ask.askedAt), questions: ask.questions.map((question) => ({ question: question.question, options: question.options.map(({ label, consequence }) => ({ label, consequence })) })) })), (slot) => batchShownOf(summaries.get(slot))) };
				},
			},
			switchProgram: {
				title: "Move Workers to another program",
				description: "Move Workers onto another program, such as claude-code, one after another: each conversation is handed over to the new program. scope all moves every Worker on every station that is not archived and not already there; scope named moves the sessions in ids on this station. Answers per station which switched, which were skipped and why, and which failed, so one refusal never stops the rest. A Worker whose turn is busy switches when its turn ends and is listed as pending until then. Lead sessions are never moved.",
				input: switchProgramInput,
				access: "user",
				delegable: true,
				run: async (tend: Handle, input: InferActionInput<typeof switchProgramInput>, ctx: ActionProps) => {
					const here = await workerController.switchOwn(tend, input, ctx);
					const leadId = ctx.sessions.find((session) => lead.isLead(session))?.id ?? null;
					const elsewhere = input.scope === "all" ? await switchOnOtherStations(reachFor(tend, leadId), id, input) : [];
					return { stations: [{ station: id, ...here }, ...elsewhere] };
				},
			},
			readWorkerBoards: {
				description: "Read a Worker's boards as geometry: every board its session draws.",
				input: workerBoardsInput,
				access: "user",
				delegable: true,
				run: async (tend: Handle, input: InferActionInput<typeof workerBoardsInput>, ctx: ActionProps) => {
					if (ctx.caller.kind !== "user") throw new Error("Only the person reads a Worker's boards here.");
					const { session } = await sessionOfWorker(ctx, input.workerId);
					if (session === undefined) throw new Error("That Worker session is not on Workers' board.");
					const answer = await tend.board.read({ session: session.id });
					return { boards: "boards" in answer ? answer.boards : {} };
				},
			},
			rename: redrawing({
				description: "Rename a Worker: the name its session carries on the page and in the sidebar.",
				input: renameWorkerInput,
				access: "user",
				delegable: true,
				run: async (tend: Handle, input: InferActionInput<typeof renameWorkerInput>, ctx: ActionProps) => {
					if (ctx.caller.kind !== "user") throw new Error("Only the person renames a Worker here.");
					const { session } = await sessionOfWorker(ctx, input.workerId);
					if (session === undefined) throw new Error("That Worker session is not on Workers' board.");
					if (input.name.trim() === "") throw new Error("A Worker's name needs words.");
					await renameSession(tend.sessions, session.id, renamedTo(input.name.trim()));
					return { sessionId: session.id, name: input.name.trim() };
				},
			}),
		})))),
	});
};

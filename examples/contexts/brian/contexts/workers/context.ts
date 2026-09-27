import { defineStation, type ActionProps, type ActionSection, type StationProps, type InferActionInput, type Tend } from "tend";

import {
	addMonitorInput,
	archiveInput,
	cleanUpInput,
	cleanupClonesInput,
	delegateInput,
	deleteCloneInput,
	doneInput,
	listMonitorsInput,
	monitorIdInput,
	setMonitorInput,
	workspaceChoice,
	workerTranscriptInput,
	replyToWorkerInput,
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
import { refuseUnread } from "./lib/request-pass";
import { HANDED, LEFT, TRAVERSED } from "./workflows/workflow-node";
import { callerOf, originOf, type Caller } from "./lib/caller";
import { opt } from "./lib/decode";
import { boundedProse } from "./lib/durable-file";
import { quietly } from "./lib/errors";
import { createManagedCommandRunner } from "./lib/managed-command";
import { recoverGitHubRequests } from "./lib/github-requests";
import { createClaudeCodeAction } from "./lib/claude-code-action";
import { deliverMessage, deliveryOf } from "./messaging/message-delivery";
import { createMonitorActions } from "./monitors/monitor-actions";
import { monitorsChip, type MonitorFacts } from "./monitors/monitor-facts";
import { createMonitorRunner } from "./monitors/monitor-runner";
import type { WorkflowProfile } from "./lib/workflow-profile";
import { LOGIN_NOT_CONFIGURED } from "./lib/workflow-settings";
import { projectWorkers, workerCard } from "./lib/worker-delegation";
import { createProfileWorkers, workspaceTypeScript } from "./lib/profile-workers";
import { answerIn, askActions } from "./lib/asks-actions";
import type { Ask } from "./lib/asks";
import { asksRecord } from "./lib/asks-record";
import { replacementActions } from "./replacement/context-replacement";
import { workflowActions } from "./workflows/workflow-actions";
import { HANDOFF_TEXT_CHARS } from "./workflows/workflow-handoff";
import type { WorkflowRecord } from "./workflows/workflow-record";
import { messageInput, recipientOf, reportingEntryOf, type MessageInput } from "./messaging/worker-messaging";
import type { RosterEntry, WorkerRole } from "./lib/worker-roster";
import { requestTunnel, tunnelPortInput } from "./lib/tunnel-requests";
import { createDeskBackend, type DeskBackend, type DeskRoot } from "./lib/desk-backend";
import { boardActions } from "tend/kit";
import { dayFactsOf } from "./day-feed";
import { dayWorkerFeedRoot, publishDayWorkerFeed } from "./lib/day-worker-feed";
import type { StewardRule } from "./folders/folder-access";
import { createFolderStore } from "./folders/worker-folders-store";
import { NO_FOLDERS, type FolderRecord } from "./folders/worker-folders";
import { recoveryActions } from "./recovery-actions";
import { WORKERS_SETTINGS } from "./settings";
import { guidedMachine } from "./worker-program";

export type { WorkerRegion } from "./controller";

/** The request kinds Workers' protocols read: a delegation, and the workflow kit's lines. */
const WORKERS_READS = [DELEGATE, TRAVERSED, LEFT, HANDED] as const;

const now = () => new Date().toISOString();

/** The one refusal with words of its own: a foreign checkout has no Files here. */
export const FOREIGN_WORKSPACE =
	"This Worker works in a foreign workspace Tend never provisioned; there are no Files to pair on.";

/** The person's Mac-tunnel verbs — the ask is a mailbox line the Mac's tunnels context drains — registered only when the station's tunnels switch is on. */
const tunnelActions = (profile: WorkflowProfile): Record<string, ActionSection<WorkerRegion, WorkerCard>> =>
	profile.providers.tunnels
		? {
				requestTunnel: {
					description: "Ask the person's Mac to forward a devbox port so http://localhost:<port> opens there. The Mac's tunnels context serves the request within 60 s; you cannot read the outcome yourself.",
					access: "all" as const,
					input: tunnelPortInput,
					run: (tend: Tend<WorkerRegion, WorkerCard>, input: { port: number }) => requestTunnel(createManagedCommandRunner(tend), "open", input.port),
				},
				releaseTunnel: {
					description: "Ask the person's Mac to stop forwarding a devbox port.",
					access: "all" as const,
					input: tunnelPortInput,
					run: (tend: Tend<WorkerRegion, WorkerCard>, input: { port: number }) => requestTunnel(createManagedCommandRunner(tend), "close", input.port),
				},
			}
		: {};

/** Whose session is handed over: an agent's own; for the user, the one named. */
const babysitterOf = (caller: Caller, named: string | undefined): string => {
	if (caller.kind === "agent") return caller.sessionId;
	if (named === undefined) throw new Error("Name the Worker session to hand over.");
	return named;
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

export const createWorkersContext = (
	profile: WorkflowProfile,
	/** A Worker this context trusts to file anyone — its own decision, in
	 *  its own source. None by default: a Worker files itself and what it
	 *  delegated (folders, decided). */
	steward: StewardRule = () => false,
) => {
	const id = profile.state.contextId("workers");
	const dayFeedRoot = dayWorkerFeedRoot(process.env, profile.state.namespace("workers"));
	const machine = profile.execution.machine();
	const prsId = profile.state.contextId("prs");
	const { delegation: workerController, roster, monitors: monitorStore } = createProfileWorkers(profile, {
		runnerFor: (tend) => createManagedCommandRunner(tend as Tend<WorkerRegion, WorkerCard>, { githubRequests: { to: prsId } }),
	});
	const claudeCode = createClaudeCodeAction<WorkerRegion, WorkerCard>(roster);
	const prsSettings = prsSettingsOf(process.env, profile.identity.login, profile.repositories.catalog);
	const babysitting = babysittingOf(prsSettings, { me: id, prs: profile.state.contextId("prs") }, profile.repositories.catalog);
	const login = profile.identity.login;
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
	   composer ride, so there is one way a dialog is answered. The row's
	   common answer object names the program's own option by value: a
	   denied permission is that option, never a cancel — the agent hears
	   no, not nothing. */
	const askVerbs = askActions<WorkerRegion, WorkerCard>({
		record: asks,
		otherwise: async (tend, input) => {
			await tend.sessions.respond({ id: input.sessionId, requestId: input.requestId, answer: answerIn(input) });
			return {};
		},
	});

	/* ————— a Worker changing the context that runs it (ADR 2026-09-16) ————— */
	const replacement = replacementActions<WorkerRegion, WorkerCard>({ asks });
	/* ————— a Worker's workflow: nodes it owns, on its board (workflows design v3) ————— */
	const workflows = workflowActions<WorkerRegion, WorkerCard>({
		home: id,
		machine,
		resolveModel: (route) => profile.models.resolve(route) ?? route,
		roster,
		asks,
		/* Node trees written before SDK-08 still file their lines on disk. */
		legacy: legacyQueue(id, legacyRequestsRoot()),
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
		runnerFor: (tend) => createManagedCommandRunner(tend as Tend<WorkerRegion, WorkerCard>, { githubRequests: { to: prsId } }),
	});
	const monitorActions = createMonitorActions({ store: monitorStore, roster, runner: monitorRunner });
	/* The last monitor facts the loop drew: a cue redraws with them. */
	let standingMonitors: MonitorFacts = {};
	/* The monitor chip each session's card wears, so a card is redrawn
	   only when it changed. */
	const wornChips = new Map<string, string>();
	/** A Worker's card with its monitors as one chip (R1), redrawn on change only. */
	const wearMonitors = async (tend: Tend<WorkerRegion, WorkerCard>, ctx: StationProps, projection: WorkersProjection, monitors: MonitorFacts) => {
		const onBoard = new Set(ctx.sessions.map((session) => session.id));
		const isOnBoard = (worker: WorkerSummary): worker is WorkerSummary & { sessionId: string } => worker.sessionId !== null && onBoard.has(worker.sessionId);
		const wearing = projection.workers.filter(isOnBoard).map((worker) => ({ worker, worn: monitorsChip(monitors[worker.sessionId] ?? [])?.text ?? "" }));
		const hasChanged = ({ worker, worn }: (typeof wearing)[number]): boolean => (wornChips.get(worker.sessionId) ?? "") !== worn;
		for (const { worker, worn } of wearing.filter(hasChanged)) {
			wornChips.set(worker.sessionId, worn);
			const card = workerCard(worker);
			await quietly(tend.sessions.draw(worker.sessionId, { ...card, chips: [...(card.chips ?? []), ...(worn === "" ? [] : [worn])] }));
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
		const isNamedBy = (candidate: RosterEntry): candidate is RosterEntry & { sessionId: string } =>
			candidate.archived !== true && candidate.sessionId !== undefined && (candidate.sessionId === input.sessionId || candidate.slot === input.workerId || candidate.sessionId === input.workerId);
		return (await roster.entries()).find(isNamedBy) ?? null;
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
	/** The region as every draw carries it: the pairing facts, the monitors,
	 *  the folders, and the record's open asks. */
	const regionOf = async (tend: Tend<WorkerRegion, WorkerCard>, projection: WorkersProjection, ctx: StationProps): Promise<WorkerRegion> => {
		const open = openAsksOrNone();
		const facts = withDeskFacts(projection, ctx.sessions, pairing(tend));
		const [folders, workflowRecords] = await Promise.all([foldersOrNone(), workflowsOrNone()]);
		/* An unset optional fact is left out, never carried as undefined: the
		   daemon refuses a draw JSON cannot carry, and a fresh install ships no
		   login and no repository (LD-09). */
		const defaultRepository = profile.repositories.default;
		return {
			...facts,
			...(login === undefined ? {} : { login }),
			monitors: standingMonitors,
			folders,
			asks: open,
			workflows: workflowRecords,
			repositories: profile.repositories.allowed,
			...(defaultRepository === undefined ? {} : { defaultRepository }),
			machine: machine.transport === "local" ? "local" : machine.host,
		};
	};
	/** Every draw of the region carries the pairing facts and the monitors. */
	const publish = async (tend: Tend<WorkerRegion, WorkerCard>, ctx: StationProps, projection: WorkersProjection) => {
		standing = projection;
		await publishDayWorkerFeed(dayFeedRoot, dayFactsOf(projection, ctx.sessions, openAsksOrNone(), Date.now()));
		await tend.draw(await regionOf(tend, projection, ctx));
	};
	/** The page again from the projection this activation last drew; reconciled afresh only before the first tick. */
	const redrawn = async (tend: Tend<WorkerRegion, WorkerCard>, ctx: StationProps) => publish(tend, ctx, standing ?? (await workerController.reconcile(tend, ctx)));
	/** The page from a fresh reconcile: the verb changed what the roster holds. */
	const reconciled = async (tend: Tend<WorkerRegion, WorkerCard>, ctx: StationProps) => publish(tend, ctx, await workerController.reconcile(tend, ctx));
	const republishing = (section: ActionSection<WorkerRegion, WorkerCard>, republish: typeof redrawn): ActionSection<WorkerRegion, WorkerCard> => ({
		...section,
		run: async (tend, input, ctx) => {
			const answered = await section.run(tend, input, ctx);
			await republish(tend, ctx);
			return answered;
		},
	});
	/** A verb whose record the page draws — an ask on a row, a node's colour — redrawn the moment it answers, the same redraw `ask` earns, so the press is there when the person looks. */
	const redrawing = (section: ActionSection<WorkerRegion, WorkerCard>): ActionSection<WorkerRegion, WorkerCard> => republishing(section, redrawn);
	/** A verb that changed the roster — an archive, a clean-up — reconciled and redrawn the moment it answers. */
	const reconciling = (section: ActionSection<WorkerRegion, WorkerCard>): ActionSection<WorkerRegion, WorkerCard> => republishing(section, reconciled);

	/** A repository another context names for a Worker of its own; the same set the delegate tool offers. */
	const repositoryOf = (name: string): ManagedRepository => {
		if (!isManagedRepository(name, profile.repositories.catalog)) throw new Error(`The repository is not managed here: ${name}.`);
		return name;
	};

	/** A Worker another context asked for (Backlog's builder, Day's Start) is launched
	 *  here as this context's own, admitted once per request id, and the request answered with its slot;
	 *  an unreadable inbox costs this tick's launches, never the loop. */
	const launchRequests = (tend: Tend<WorkerRegion, WorkerCard>, ctx: StationProps) =>
		launchRequested({ tend, ctx }, async (request) => {
			const accepted = await workerController.enqueue(tend, ctx, {
				role: request.input.role,
				goal: request.input.goal,
				origin: { kind: "context", contextId: request.from.kind === "context" ? request.from.contextId : id, goal: request.input.goal.split("\n")[0] ?? request.input.goal },
				workspace: request.input.workspace.mode === "conversation"
					? { mode: "conversation" }
					: { mode: "isolated", repository: repositoryOf(request.input.workspace.repository), branch: request.input.workspace.branch },
				refs: request.input.refs,
				requestId: request.id,
			});
			return { slot: accepted.slot };
		});
	/** The Workers that landed in a node since the roster was last read; never fails its caller. */
	const landWorkflows = async (tend: Tend<WorkerRegion, WorkerCard>, ctx: StationProps) => {
		await quietly(roster.entries().then((entries) => workflows.land(tend, ctx, entries)));
	};

	/* ————— folders (the page's fifth grouping) ————— */
	const shelf = folderActions({ roster, folders, steward, redrawn, redrawing });

	return defineStation<WorkerRegion, WorkerCard>({
		id,
		title: "Workers",
		/* The icon and the verbs are this file's (contexts are user
	   configuration, ledger 177): the shell reads them off the wire. */
		icon: "users",
		settings: WORKERS_SETTINGS,
		machine: guidedMachine(profile),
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
					move: (id) => tend.sessions.move(id, profile.state.contextId("prs")),
					revive: (id) => tend.sessions.revive(id),
					watch: async () => { throw new Error("Only PRs can bind the watch."); },
					legacy: legacyQueue(profile.state.contextId("prs"), legacyRequestsRoot()),
				});
				/* The old on-disk queue's delegations (SDK-08 carry-over): one it
				   already answered is answered through the verb as it said, and
				   not launched again. */
				const carried = (await quietly(answerCarried({ tend, ctx }, legacyQueue(id, legacyRequestsRoot()), [DELEGATE]))) ?? new Set<string>();
				const unwanted = (await quietly(launchRequests(tend, { ...ctx, requests: ctx.requests.filter((request) => !carried.has(request.id)) }))) ?? [];
				/* Refused, or dropped, by the person while its Worker was
				   admitted: the refusal stands for the asker, and the Worker the
				   launch had already begun stands here — the log says where, for
				   the person to archive it on this page. */
				for (const stray of unwanted) console.error(`[${id}] ${stray.id} was ${stray.refusal === null ? "dropped" : `refused ("${stray.refusal}")`} while its Worker was launched; the Worker stands in ${stray.slot} as Workers' own — archive it here if it should not run.`);
				const projection = await workerController.reconcile(tend, ctx);
				/* The kit's traversal lines and the Workers that landed in a
				   node this tick: neither fails the loop. */
				await quietly(workflows.settleInbox(tend, ctx));
				/* What no protocol here reads is refused, not left to hold Workers' room. */
				await quietly(refuseUnread({ tend, ctx: { ...ctx, requests: ctx.requests.filter((request) => !carried.has(request.id)) } }, WORKERS_READS, "Workers"));
				await landWorkflows(tend, ctx);
				/* The sweep never fails the loop either: a record that will not
				   read is swept on the tick it reads again. */
				await quietly(shelf.sweep());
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
				await landWorkflows(tend, ctx);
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
				   the clone is reclaimed — and its workflow, nodes and all. */
				await quietly(monitorActions.dismissed(event.session.id));
				await quietly(workflows.remove(event.session.id));
				/* A handoff to PRs it had not yet taken is withdrawn, so it holds no PR. */
				await quietly(babysitting.withdraw({ tend, ctx }, event.session.id));
				return workerController.remove(tend, event, ctx);
			},
			restore: async (tend, session) => {
				await workerController.restore(tend, session);
				claudeCode.resume(session.id);
			},
		},
		actions: {
			...boardActions,
			claudeCode: claudeCode.action,
			done: reconciling({
				description:
					"Say that your work is done — pushed, merged, or nowhere it needs to be — in one sentence, naming your PR when there is one (opened as a draft; PRs marks it ready after its self-review, never you). Then end your turn and wait. The person is offered to clean this session up — archive it and delete its clone, local work included — or keeps it to babysit the PR, or replaces it with a fresh session on the PR. Never kill yourself; never call this before the work is really on GitHub and nothing in the clone is still needed.",
				input: doneInput,
				run: (_tend, input: InferActionInput<typeof doneInput>, ctx) => workerController.done(ctx, input, originOf(ctx.caller)),
			}),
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
					const reporting = reportingEntryOf({ entries, caller, recipientSessionId: recipient.sessionId, delivery });
					if (reporting !== undefined) {
						await roster.patch(reporting.slot, (held) => ({ ...held, reportedToSupervisorAt: now() }));
					}
					return { to: recipient.sessionId, delivery };
				},
			},
			babysit: {
				description: "After opening your own PR as a draft, compact this session after the turn ends, move it into PRs, and watch using the same session and checkout. The PR stays a draft: PRs' self-review lane reviews it and marks it ready — never run `gh pr ready` or mark it ready yourself. Use existing user authorization; if unspecified, ask once after opening the PR. End your turn after acceptance. The user may hand a Worker over the same way by naming its session.",
				input: { pr: { type: "number" as const, description: "Your authored PR number." }, sessionId: { type: "string" as const, optional: true, description: "For the user: the Worker session to hand over. An agent hands over only itself." } },
				run: async (tend: Tend<WorkerRegion, WorkerCard>, input: { pr: number; sessionId?: string }, ctx: ActionProps) => {
					if (login === undefined) throw new Error(LOGIN_NOT_CONFIGURED);
					const babysitter = babysitterOf(callerOf(ctx.caller), input.sessionId);
					/* The handoff is a request to PRs, durable before the action answers. */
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
					input: DelegateInput,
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
			...shelf.actions,
			...recoveryActions(workerController),
			archive: reconciling({
				description:
					"Archive a Worker that has reported and returned, preserving its record and mail while reclaiming its Tend-managed clone. A Worker may archive only its own direct background child after it returns or fails to launch; the user may archive any Worker or pending slot. Mail wakes a Worker to handle a message; archive a completed child to take it off the board and reclaim its clone.",
				input: archiveInput,
				run: async (tend, input: InferActionInput<typeof archiveInput>, ctx) => {
					/* A Worker standing in a node comes home first: the daemon
					   refuses archive on a session another context holds, and
					   only move has the owner door. It is not among this tick's
					   sessions yet, so its archive is direct — the same one
					   path, this context's lifecycle hook and all. */
					const named = await workerNamed(input);
					const cameHome = named !== null && (await workflows.comeHome(tend, ctx, named.sessionId));
					return cameHome ? archiveDirectly(tend, named) : workerController.archive(tend, ctx, input, originOf(ctx.caller));
				},
			}),
			cleanUp: reconciling({
				description:
					"End a Worker that said it is done: archive it through the one lifecycle path and delete its clone, local work included, with the clones of the background subworkers the archive takes along. A clone another session still works in stays with that session. User only.",
				input: cleanUpInput, access: "user",
				run: async (tend, input: InferActionInput<typeof cleanUpInput>, ctx) => {
					/* The Worker and the sub-workers standing in its nodes come
					   home first, so the hook's cascade finds every one of them
					   here when it archives. */
					for (const sessionId of await workflows.standingUnder(input.sessionId)) await workflows.comeHome(tend, ctx, sessionId);
					return workerController.cleanUp(tend, ctx, input);
				},
			}),
			deleteClone: reconciling({
				description: "Permanently delete an archived Worker's isolated clone, including local edits and unpushed commits. User only; requires explicit confirmation.",
				access: "user",
				input: deleteCloneInput,
				run: (tend, input: InferActionInput<typeof deleteCloneInput>, ctx) => {
					if (input.confirmDelete !== true) throw new Error("Confirm permanent deletion of the clone and its local work.");
					return workerController.deleteClone(tend, ctx, input.workerId);
				},
			}),
			cleanupClones: reconciling({
				description: "Retry cleanup for removed Workers' managed clones. Only clean checkouts with no local-only commits are removed; retained work and unknown owners are reported. No force deletion.",
				input: cleanupClonesInput,
				access: "user",
				run: (tend, input: InferActionInput<typeof cleanupClonesInput>, ctx) => workerController.cleanupClones(tend, ctx, input.workerIds),
			}),

			/* An agent's question with an answer slot (lib/asks): recorded,
			   drawn on its row, answered there, and delivered as mail. Drawn
			   the moment it lands, so the row never waits for the loop. */
			ask: redrawing(askVerbs.ask),
			/* The row's answer (R10): a recorded ask or a pending program dialog.
			   A grant admits only the exact Worker session in the input. */
			answer: redrawing(askVerbs.answer),
			readWorkerTranscript: {
				description: "Read one bounded page of a Worker's conversation. The validated workerId must match the caller's current grant; use returned cursors for older or newer pages and contentId for exact oversized content.",
				input: workerTranscriptInput,
				access: "user",
				delegable: true,
				grantResource: "workerId",
				run: (tend, input: InferActionInput<typeof workerTranscriptInput>, ctx) => {
					if (!ctx.sessions.some((session) => session.id === input.workerId)) throw new Error("That Worker session is not on Workers' board.");
					if (input.read === undefined || input.read === "recent") return tend.sessions.transcript({ id: input.workerId });
					if (input.read === "content") {
						if (input.contentId === undefined) throw new Error("An exact transcript read needs its content id.");
						return tend.sessions.transcript({ id: input.workerId, read: "content", contentId: input.contentId, ...(input.offset === undefined ? {} : { offset: input.offset }) });
					}
					if (input.cursor === undefined) throw new Error("A transcript page read needs its cursor.");
					return tend.sessions.transcript({ id: input.workerId, read: input.read, cursor: input.cursor });
				},
			},
			replyToWorker: {
				description: "Relay one granted prose answer to a Worker as a durable message in the person's voice. The daemon records the double as the caller; the Worker receives no presence or delegation detail.",
				input: replyToWorkerInput,
				access: "user",
				delegable: true,
				grantResource: "workerId",
				run: async (tend, input: InferActionInput<typeof replyToWorkerInput>, ctx) => {
					if (ctx.caller.kind !== "agent") throw new Error("A granted double must send this reply.");
					if (!/^double-claim-[0-9a-f]{64}$/.test(input.claimId) || input.text.trim() === "" || input.text.length > 4_000) throw new Error("A double reply needs one claim and at most 4,000 characters of answer.");
					if (!ctx.sessions.some((session) => session.id === input.workerId) || await workerNamed({ sessionId: input.workerId }) === null) throw new Error("That Worker session is not on Workers' board.");
					await tend.sessions.send({ id: input.workerId, body: `The person answered: ${input.text}`, requestId: `reply-${input.claimId}` });
					return { claimId: input.claimId };
				},
			},

			/* ————— a port on the person's Mac: the ask is a mailbox line the Mac's tunnels context drains ————— */
			...tunnelActions(profile),

			/* ————— the context's own source, behind one press (worker-tend-changes) ————— */
			contextSource: replacement.contextSource,
			replaceContext: redrawing(replacement.replaceContext),
			landReplacement: replacement.landReplacement,

			/* ————— a Worker's workflow: nodes it owns, moved through on its board (worker-workflows) ————— */
			define: redrawing(workflows.define),
			lock: redrawing(workflows.lock),
			enter: redrawing(workflows.enter),
			promote: redrawing(workflows.promote),
			landPromotion: redrawing(workflows.landPromotion),

			/* ————— monitors: a Worker's own watchers (docs/worker-monitors.md) ————— */
			addMonitor: {
				description:
					"Reach for this whenever you are waiting on something outside this conversation (CI, a review, a merge, a deploy, a job, a row) instead of polling or sleeping. Adds a monitor: the body of async function check(api) that Tend runs every ~30 s on this machine while you rest, mailing you when its status changes. Compiled and dry-run now; broken code is refused with the error. At most 5 per Worker. See the worker-monitors skill.",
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

			/* ————— pairing on Workers: the desk's six actions ————— */
			...deskActions(pairing),
		},
	});
};

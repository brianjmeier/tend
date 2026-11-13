
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";

import { type ActionProps, type InferActionInput, type StationAgentsFence, type Tend } from "tend";

import { agentSessionOf, callerOf, handOf, speakerOf } from "../caller";
import { LEASE_VERBS, leaseOf, leaseVerbsOf, type Actor, type WaitsOn } from "../pr-leases";
import type { Speaker } from "../lanes/lane";
import { messageOf, quietly } from "../errors";
import { createSessionRetirement } from "../session-retirement";
import { passSteps } from "../pass-step";
import { subWorkerActions } from "../sub-worker-actions";
import { boardActions } from "tend/kit";
import { createProfileWorkers, defineWorkerStation, type ProfileWorkersOptions } from "../profile-workers";
import { stampArrival } from "../projects/stamp";
import { readProjectIndex } from "../published-items";
import { PRS_FILE, publishPrs, type PublishedPrs } from "../published-prs";
import { databaseWritesOf, putClonesBack, type DatabaseWritesStore } from "../database-writes";
import type { WorkerCard } from "../worker-delegation";
import type { WorkflowProfile } from "../workflow-profile";
import { BABYSIT_KINDS, babysittingOf, NO_HANDBACK, registerBabysitter } from "../babysit";
import { legacyQueue, legacyRequestsRoot } from "../legacy-requests";
import { refuseUnread } from "../request-pass";
import { gitHubAnswererOf, GITHUB_REQUEST } from "../github-requests";
import { activationScopeOf } from "../lane-session";
import { githubRunnersOf, tendIoOf, writePrsFile, type Activation, type PrsTend } from "./io";
import { keeperWorkdir, leaseIoOf, realLeaseFiles } from "./lease-io";
import { createForeignRoster, defaultRosterRoot, rosterUpkeepOf } from "../worker-roster";
import { createRateLimitGate } from "../github-budget";
import { runChecked } from "../managed-command";
import { DEFAULT_CHEAP_MODEL, stationPrices } from "../cheap-model";
import { findOrCreateSession } from "../find-or-create-session";
import { parseModelRoute } from "../model-route";
import { VERDICTS } from "../pr-keeper";
import { CHECKS_FIELDS, prMonitor, tickStation } from "./checks";
import { headChecksOf } from "./head-checks";
import { prsStatePath, type PrStationSettings } from "../prs-settings";
import { mailboxFiles, mailboxOf } from "../lanes/mailbox";
import { leaseBookPath } from "../lease-paths";
import { foldRetiredReports, monitorsRebound, splitFromPrs, splitLine, takeOverRetiredLead, withSetterRebound, type SplitFiles } from "./split-migration";
import { savedDecisionsIn } from "../reviewer-decisions";
import { READ_DECISIONS_ACTION } from "../decisions-guidance";
import { currentSession, type Mode, type Report } from "./memory";
import { answeredGone, answeredResting, runningOrUnread } from "../session-gone";
import { leadWatchPrs } from "../lead-monitors";
import { createSessionMonitors } from "../session-monitors";
import { overviewOf, PR_FACTS, prFactsOf, prsLead, prSubject, UNLISTED_PR } from "./lead";
import { hasGivenUp } from "./rules";
import { pageInput, readSession, speakable, type Hand, type HandKind } from "../lead";
import { deterministicSlot } from "../managed-workspaces";
import { reportAction } from "./report-action";
import { askerOfLead } from "./lead-asker";
import { makeStore, settleTargetOf, type Sender, type Store } from "./store";
import { knownOfPrWorker } from "./retirement";
import type { PrsDraw } from "./view";
import { prAgentsOf, type PrSide } from "./side";
import { wearsCommitsOnly } from "../commits-only";
import { noWritesRefusal, noWritesRoundOf } from "../no-writes";
import { Refusal } from "../refusal";
import type { ActionEffect } from "tend";
import * as tendSdk from "tend";
import { actionFieldsOf, readsMarked, titled } from "../action-titles";
import { githubNameOf } from "../managed-repositories";
import { FIND_STATES, LOG_LINES, PAGE_BYTES, prReads, VIEW_SECTIONS } from "./reads";
import { headAtOf } from "./progress";
import { prWrites, WRITE_ACTIONS, type DecisionsOf, type GateOf, type HeadPushOf, type ReviewerSourcesOf, type Wrote } from "./writes";
import { gateRefusal, openGateOf } from "../pr-gates";
import { blockingOf, isLeadCaller, rulesHoldOf } from "./leases";
import { RULE_KINDS, type ProofKind } from "../merge-rules";
import { isLeadSession } from "../lead-ref";
import type { PreviewCaller, PreviewOutcome } from "./preview-rounds";
import { writeActionsOf } from "./write-actions";
import { bodyFilesOnDisk } from "./pr-body-files";
import { SETTLE_OUTCOMES, settleEffectCall, type SettleOutcome } from "../lanes/store";
import { repliesAs } from "./reply-outcome";
import { progressInput, REVIEW_STEPS } from "./run-comment";

const GITHUB_ORIGIN = /^git@github\.com:[^/]+\/[^/]+\.git$/;

const PRS_EFFECTS: Readonly<Record<string, ActionEffect>> = {
	push: "outside",
	post: "outside",
	"set-draft": "outside",
	"auto-merge": "outside",
	rebase: "outside",
	squash: "outside",
	close: "outside",
	choose: "outside",
	...Object.fromEntries(WRITE_ACTIONS.filter((name) => name !== "openBody").map((name) => [name, "outside" as const])),
};

const PRS_READS = ["inspect", "logs", "leases", "overview", "inspectPr", "find", "view", "diff", "checkLogs"];

const PRS_TITLES: Readonly<Record<string, string>> = {
	fix: "Fix a pull request",
	review: "Review a pull request",
	verdict: "Ask again why the merge queue ejected a pull request",
	followups: "Read a pull request's approvals for follow-ups again",
	refile: "File a refused ticket again",
	explain: "Explain work on a pull request",
	send: "Send words to the PR worker",
	answer: "Answer the PR worker's question",
	choose: "Pick a choice the PR worker offered",
	stop: "Stop the PR worker",
	"to-workers": "Send the fixer to Workers",
	mute: "Mute a pull request",
	unmute: "Unmute a pull request",
	dismissFindings: "Dismiss a pull request's bot findings at its head",
	setRulings: "Set a pull request's standing rulings",
	push: "Push a held fix",
	post: "Post the drafted review",
	discard: "Discard the review on the desk",
	"set-draft": "Draft or ready a pull request",
	"auto-merge": "Switch auto merge",
	rebase: "Rebase a pull request onto its base",
	squash: "Squash a pull request to one commit",
	close: "Close a pull request",
	leases: "Read who holds each pull request",
	askLease: "Ask for a pull request's lease",
	releaseLease: "Let go of a pull request's lease",
	delegateLease: "Let Fixers write on your pull request",
	declineLease: "Decline a write Fixers asked of you",
	setGate: "Hold a pull request as a draft until something is done",
	liftGate: "Lift a gate on a pull request",
	block: "Keep a pull request in draft until a blocker clears",
	unblock: "Clear a blocker on a pull request",
	mergeRules: "Set what must hold before a pull request merges",
	ruleMet: "Record that a merge rule is met at this head",
	startPreview: "Start a preview round that holds a pull request's merge",
	previewAsk: "Ask Brian for what a preview round needs",
	finishPreview: "Record how a preview round ended",
	decideLease: "Decide who holds a contested pull request lease",
	reassignLease: "Give a pull request's lease to a session or to Fixers",
	settleEffect: "Settle a write Tend lost track of",
	fixing: "Set the Fixing switch",
	reviewing: "Set the Reviewing switch",
	models: "List the model choices",
	lead: "Open the lead",
	resetLead: "Start the lead afresh",
	overview: "Read every pull request",
	inspectPr: "Inspect one pull request",
	find: "Find pull requests",
	view: "Read a pull request",
	diff: "Read a pull request's diff",
	checkLogs: "Read a failed check's log",
	edit: "Edit a pull request",
	openBody: "Open a pull request's description in a file",
	saveBody: "Save a pull request's description from its file",
	reply: "Reply to review threads",
	resolve: "Resolve review threads",
	reviewPr: "Post a review on GitHub",
	comment: "Comment on a pull request",
	merge: "Merge or auto-merge a pull request",
	closePr: "Close a pull request on GitHub",
	reopen: "Reopen a pull request",
	requestReview: "Request reviewers",
	dismiss: "Dismiss a review",
	attach: "Put images on a pull request",
	resolveCodeRabbit: "Ask CodeRabbit to resolve its threads",
};

export type { PrsDraw, Row } from "./view";

export type PrsSeams = Pick<ProfileWorkersOptions, "workspacesFor"> & {
	readonly now: () => number;
	readonly environment: Readonly<Record<string, string | undefined>>;
	readonly sleep: (ms: number, signal: AbortSignal | undefined) => Promise<void>;
	readonly random: () => number;
	readonly checkoutExists: (path: string) => Promise<boolean>;
	/** The action fields this Tend hears; the running Tend's by default. */
	readonly actionFields?: readonly string[];
	/** The removed stations this side takes over; none by default. */
	readonly succeeds?: readonly string[];
};

const pickActions = <Action,>(names: readonly string[], table: Readonly<Record<string, Action>>): Record<string, Action> => {
	const missing = names.filter((name) => !(name in table));
	if (missing.length > 0) throw new Error(`This station names actions it has no code for: ${missing.join(", ")}.`);
	return Object.fromEntries(names.map((name) => [name, table[name]!]));
};


const previewCallerOf = (ctx: ActionProps): PreviewCaller => {
	const { caller } = ctx;
	if (caller.kind !== "agent") return { kind: "brian" };
	return { kind: "session", id: caller.sessionId, isLead: ctx.sessions.some((session) => session.id === caller.sessionId && isLeadSession(session)) };
};
const waitsOnOf = (input: { decision?: string; ask?: string }): WaitsOn | null => {
	if (input.decision !== undefined && input.ask !== undefined) throw new Error("A blocker waits on one thing: a decision or an ask, not both.");
	if (input.decision !== undefined) return { kind: "decision", id: input.decision };
	if (input.ask !== undefined) return { kind: "ask", id: input.ask };
	return null;
};
const leadsWorkersOf = (ctx: ActionProps) => (setBy: string): boolean =>
	isLeadCaller(ctx.caller, ctx.sessions) && ctx.sessions.some((session) => session.id === setBy && !isLeadSession(session));
const callerActor = (ctx: ActionProps): Actor => (ctx.caller.kind === "agent" ? { kind: "session", id: ctx.caller.sessionId } : { kind: "brian" });
export const LOCK_KEEPER_REF = "prs-lock-keeper";
const LOCK_KEEPER_GRANTS = [{ operations: ["actions.fixers.decideLease"], resources: ["@action"] }];
const isLockKeeper = (session: { refs?: readonly { kind: string }[] }): boolean => session.refs?.some((ref) => ref.kind === LOCK_KEEPER_REF) ?? false;


export const createPrsStation = (side: PrSide, profile: WorkflowProfile, settings: PrStationSettings, { now, environment, sleep, random, checkoutExists, actionFields, succeeds, ...seams }: PrsSeams) => {
	const gate = createRateLimitGate({ now, random });
	const githubRunnerOf = githubRunnersOf({ gate, now, sleep, warn: (line) => console.warn(line), runnerFor: profile.execution.commands });
	const { delegation, roster, stateRoot, cloneNamespace, cloneFor, ownCheckout, monitors: monitorStore } = createProfileWorkers(profile, { namespace: side.name, environment, now, idleClones: "reclaim", finishedPrs: "station", checksRestedWork: false, ...seams });
	const databaseWrites: DatabaseWritesStore = databaseWritesOf(profile, environment);
	const stationId = profile.state.stationId(side.name);
	const backlogStationId = profile.state.stationId("backlog");
	const babysitting = babysittingOf(settings, { me: stationId, prs: stationId }, profile.repositories.catalog, cloneNamespace, environment, profile.execution.commands, rosterUpkeepOf(now, side.name));
	const repository = `${settings.owner}/${settings.repo}`;
	const offersReviewerRule = side.actions.includes("setReviewerRule");
	const mailbox = mailboxOf<Report>(join(dirname(settings.statePath), "prs.reports.json"), { next: profile.execution.newId, file: mailboxFiles, log: (line) => console.warn(`[${side.name}] ${line}`), now });
	const { within, current } = activationScopeOf<Activation>(side.title);
	const headChecks = headChecksOf({ now, run: (argv) => runChecked(githubRunnerOf(current()), argv, { source: "prs.checks" }) });
	const monitor = prMonitor(
		{ patch: (input) => current().tend.board.patch(input), read: (input) => current().tend.board.read(input) },
		(pr) => runChecked(githubRunnerOf(current()), ["gh", "pr", "view", String(pr), "--repo", repository, "--json", CHECKS_FIELDS], { source: "prs.checks" }),
		(head, base) => headChecks(repository, head, base),
	);

	const workersRoster = createForeignRoster({ root: defaultRosterRoot(environment, profile.state.namespace("workers")), catalog: profile.repositories.catalog, warn: rosterUpkeepOf(now, side.name).warn });
	const leases = leaseIoOf({
		station: stationId,
		environment,
		files: realLeaseFiles(writePrsFile),
		workers: () => workersRoster.entries(),
		life: async (sessionId) => {
			const sessionAwait = current().tend.sessions.await;
			if (await answeredGone(sessionAwait, sessionId)) return null;
			if (await answeredResting(sessionAwait, sessionId)) {
				const conversation = current().ctx.sessions.find((session) => session.id === sessionId)?.conversation;
				return conversation === undefined ? { alive: false } : { alive: false, conversation: { status: conversation.status, ...(conversation.turnEnd === undefined ? {} : { turnEnd: conversation.turnEnd }) } };
			}
			return { alive: true, conversation: { status: (await runningOrUnread(sessionAwait, sessionId)) ? "running" : "idle" } };
		},
		now,
		own: () => current().ctx.sessions,
		send: async (to, body, requestId) => { await current().tend.sessions.send({ id: to, body, delivery: "steer", when: "now", requestId }); },
		wakeKeeper: async (project, body, requestId, standing) => {
			const { tend } = current();
			const model = settings.guided?.model ?? DEFAULT_CHEAP_MODEL;
			const spawn = async () => tend.sessions.spawn({ displayName: `${project} lock keeper`, refs: [{ kind: LOCK_KEEPER_REF, id: project }], conversation: { keepAlive: false, cwd: await keeperWorkdir(environment, project), program: "pi", model: parseModelRoute(model) ?? { modelId: model } } });
			const keeper = await findOrCreateSession(tend.sessions, standing, spawn);
			await tend.sessions.send({ id: keeper.id, body, delivery: "queue", when: "now", requestId });
			return keeper.id;
		},
		git: (argv, cwd, timeoutMs) => profile.execution.commands(current().tend).run(["git", ...argv], { cwd, source: "prs.leases", timeoutMs }),
		warn: (line) => console.warn(`[${side.name}] ${line}`),
		answered: (waitsOn) => askerOf(current().tend, current().ctx.sessions).answerOf(waitsOn.id) !== null,
	});

	const splitFiles: SplitFiles = { read: mailboxFiles.read, write: async (path, text) => { await mkdir(dirname(path), { recursive: true, mode: 0o700 }); await writePrsFile(path, text); } };
	const splitPaths = { from: prsStatePath(environment, "prs"), to: settings.statePath, leaseBook: leaseBookPath(environment), me: settings.me };
	let store: Store | null = null;
	let loaded = false;
	const standingOf = async (): Promise<{ kind: "readable"; store: Store } | { kind: "unreadable"; why: string }> => {
		store ??= makeStore(tendIoOf(settings, delegation, mailbox, current, { station: side.name, headChecks, now, pause: sleep, githubLine: profile.execution.githubLine, environment, gate, githubRunnerOf, databaseWrites, stationId, workersStationId: profile.state.stationId("workers"), backlogStationId, squashCheckout: () => stationClone(current().tend, "squash"), localRunnerOf: profile.execution.commands, cheapOf: (tend) => profile.models.cheap(profile.execution.commands(tend), stationPrices(tend, stationId)), newId: profile.execution.newId, leadMail, leases, checkoutExists, reply: async (pr, replies) => { await writes.reply({ pr, replies }) } }), side);
		if (!loaded) {
			try {
				console.warn(`[${side.name}] ${splitLine(side.name, await splitFromPrs(side.name, splitFiles, splitPaths))}`);
				await store.load();
			}
			catch (error) { return { kind: "unreadable", why: messageOf(error) }; }
			loaded = true;
		}
		return { kind: "readable", store };
	};
	const storeOf = async (): Promise<Store> => {
		const standing = await standingOf();
		if (standing.kind === "unreadable") throw new Error(standing.why);
		return standing.store;
	};


	const drawOf = (standing: Store): PrsDraw => {
		const state = standing.read();
		const rows = standing.rows();
		return {
			rows,
			projects: standing.projectsOf(rows),
			readings: monitor.readingsOf(standing.listed()),
			switch: { name: side.switchName, mode: state.switches[side.switchName] },
			lead: { ref: side.lead.ref, name: side.lead.name },
			repository,
			readAge: standing.readAt() === 0 ? null : now() - standing.readAt(),
			restingUntil: standing.restingUntil(),
			isSeeded: standing.isSeeded(),
			unreadable: null,
			backlog: backlogStationId,
			reviewerRule: standing.reviewers.read(),
			offersReviewerRule,
			leaseSessions: standing.leases.candidates().map((session) => ({ id: session.id, name: session.name, title: session.title })),
		};
	};
	const prsFile = join(dirname(settings.statePath), PRS_FILE);
	let publishedText: string | null = null;
	const publishedOf = (standing: Store): PublishedPrs => ({
		station: stationId,
		readAt: new Date(standing.read().refreshedAt).toISOString(),
		prs: standing.rows().map((row) => ({ number: row.number, title: row.title, url: row.url, ticket: row.ticket, project: row.project?.id ?? null, state: row.state, word: row.plateLabel })),
	});
	const publishRows = async (standing: Store) => {
		if (standing.read().refreshedAt === 0) return;
		const published = publishedOf(standing);
		const text = JSON.stringify(published);
		if (text === publishedText) return;
		await publishPrs(prsFile, published);
		publishedText = text;
	};
	const unreadableDraw = (why: string): PrsDraw => ({ rows: [], projects: [], readings: {}, switch: { name: side.switchName, mode: "off" }, lead: { ref: side.lead.ref, name: side.lead.name }, repository, readAge: null, restingUntil: null, isSeeded: false, unreadable: why, backlog: backlogStationId, reviewerRule: null, offersReviewerRule, leaseSessions: [] });

	const prInput = { pr: { type: "number", description: "The pull request number." } } as const;
	const wordsInput = { ...prInput, instruction: { type: "string", optional: true, description: "Your words for the worker, from the desk composer." } } as const;
	const reviewInput = { ...wordsInput, writes: { type: "boolean", optional: true, description: "false opens a round that makes no commits, pushes or GitHub writes; previews still run. Default true." } } as const;
	const toWorkersInput = { ...prInput, reason: { type: "string", optional: true, description: "What needs further work, posted on the PR for its reviewers. Required when the fixer sends itself; a person may leave it out." } } as const;
	const chooseInput = { ...prInput, option: { type: "number", description: "Which of the question's options, counted from 0." } } as const;
	const textInput = { ...prInput, text: { type: "string", description: "What you typed." } } as const;
	const switchInput = { on: { type: "boolean", description: "true switches it on, false off." } } as const;
	const modeInput = { mode: { type: "string", enum: ["off", "on"], description: "off: nothing starts by itself. on: workers start by themselves, and each decides whether its work lands or holds for your eyes, saying why." } } as const;
	const draftInput = { ...prInput, draft: { type: "boolean", description: "True to convert to draft; false to mark ready for review." } } as const;
	const autoMergeInput = { ...prInput, ...switchInput } as const;
	const askLeaseInput = { ...prInput, why: { type: "string", description: "What you would do with the PR, in a sentence its holder reads." } } as const;
	const setGateInput = {
		...prInput,
		name: { type: "string", description: "The gate's name, like attack: what the PR waits for, in a word." },
		file: { type: "string", optional: true, description: "Lift the gate once a file matching this path exists under the Workers state directory, like handoffs/the-6234/attack-*.md (a * only in the file name)." },
		check: { type: "string", optional: true, description: "Lift the gate once the check with this name passes at the PR's head. Give file or check, not both." },
	} as const;
	const mergeRulesInput = {
		...prInput,
		rules: { type: "array", items: "string", description: `Every rule this PR must meet before it merges. This replaces the whole list, so read the rules it has first in inspectPr's mergeRules and keep the ones you mean to keep: any of ${RULE_KINDS}. preview, testRecord and approvals count only at the current head, so a new head unmeets them. An empty list clears them.` },
	} as const;
	const ruleMetInput = {
		...prInput,
		rule: { type: "string", enum: ["preview", "testRecord"], description: "The rule met at the current head." },
		link: { type: "string", description: "The PR comment that records it, like https://github.com/owner/repo/pull/4101#issuecomment-123." },
	} as const;
	const previewAskInput = { ...prInput, question: { type: "string", description: "What the round needs from Brian, in one line he can act on, like: Send two emails with a fictional PDF to intake+acme+pr-4310+preview@email.theoai.ai." } } as const;
	const finishPreviewInput = {
		...prInput,
		outcome: { type: "string", enum: ["passed", "failed"], description: "passed when every check that ran passed and nothing blocks merging; failed otherwise." },
		report: { type: "string", description: "The round's verdict in a sentence or two, with its counts: it heads the PR comment." },
		tested: { type: "array", items: { type: "object", properties: { check: "string", result: "string", evidence: "string" } }, description: "Every check of the round, in order: result is PASS, FINDING or NOT RUN, and evidence names run IDs, traces or the reason it was not run." },
	} as const;
	const liftGateInput = { ...prInput, name: { type: "string", description: "The name of the gate to lift." } } as const;
	const blockInput = {
		...prInput,
		reason: { type: "string", description: "Why the PR must not leave draft, in a sentence shown on its row, its label and the Lead's feed, like: waits on Brian's GC naming decision." },
		decision: { type: "string", optional: true, description: "The id of the decision the blocker waits on: when it is answered, the blocker clears itself and you hear it." },
		ask: { type: "string", optional: true, description: "The id of the ask the blocker waits on: when it is answered, the blocker clears itself and you hear it. Give decision or ask, not both, or neither for a blocker only someone clears." },
	} as const;
	const unblockInput = { ...prInput, id: { type: "string", description: "The blocker's id, as block answered it or leases lists it among the PR's gates." } } as const;
	const decideLeaseInput = {
		...prInput,
		verdict: { type: "string", enum: [...VERDICTS], description: "grant gives the lease to an asker named in to; transfer gives it to another live session named in to; deny leaves it with its holder." },
		to: { type: "string", description: "The session's name, for grant or transfer." },
		reason: { type: "string", description: "Why, in a sentence everyone involved reads." },
	} as const;
	const rulingsInput = { ...prInput, rulings: { type: "array", items: "string", description: "The whole list of rulings, each one short sentence." } } as const;
	const delegateLeaseInput = { ...prInput, verbs: { type: "array", items: "string", description: `Which writes Fixers may make on your PR without asking: any of ${LEASE_VERBS.join(", ")}. An empty list takes them all back.` } } as const;
	const declineLeaseInput = { ...prInput, verb: { type: "string", description: `The write Fixers asked of you and you decline: one of ${LEASE_VERBS.join(", ")}.` }, why: { type: "string", description: "Why you decline it, in a sentence shown on the PR's row." } } as const;
	const reviewerRuleInput = {
		logins: { type: "array", items: "string", description: "The GitHub logins to request as reviewers, such as [\"tarun\"]." },
		project: { type: "string", optional: true, description: "A Linear project id from Backlog's index: only PRs filed under it. Leave out for all your PRs." },
	} as const;
	const settleEffectInput = {
		...prInput,
		lane: { type: "string", description: "The lane whose write was cut off, as the refusal names it: fix, self-review, review…" },
		outcome: { type: "string", enum: [...SETTLE_OUTCOMES], description: "never-ran: it did not happen, so the lane may start again. ran: it happened, so Tend accepts it and does not run it again." },
		reason: { type: "string", description: "Why you know, in a sentence kept with the settlement." },
	} as const;
	const reassignLeaseInput = { ...prInput, to: { type: "string", description: `The session id to give the lease to, or ${stationId} for Fixers.` } } as const;
	const leasesInput = { pr: { type: "number", optional: true, description: "One pull request; leave out for all of them." } } as const;
	const closeInput = { ...prInput, confirmed: { type: "boolean", optional: true, description: "True once the person said to close it: the page asks before it closes, so an agent's call says the same." } } as const;
	const inspectInput = {
		...prInput,
		lane: { type: "string", optional: true, description: "The worker to read: fix, review, self-review… Omit for the PR's current worker." },
		...pageInput,
	} as const;
	const github = {
		runner: { run: (argv: readonly string[], options?: Parameters<ReturnType<typeof githubRunnerOf>["run"]>[1]) => githubRunnerOf(current()).run(argv, options) },
		repository,
		managed: Object.entries(profile.repositories.catalog).filter(([, entry]) => GITHUB_ORIGIN.test(entry.origin)).map(([name]) => githubNameOf(name, profile.repositories.catalog)),
		headChecks,
	};
	const reads = prReads(github);
	const githubAnswerer = gitHubAnswererOf(stationId, {
		workers: profile.state.stationId("workers"), repository, repositories: [...new Set([repository, ...github.managed])],
	}, { wait: sleep, warn: (line) => console.warn(line) });
	let answeringAsTheyArrive: AbortSignal | null = null;
	const answerAsTheyArrive = ({ tend, ctx }: Activation): void => {
		if (typeof tend.manage !== "function" || (answeringAsTheyArrive !== null && !answeringAsTheyArrive.aborted)) return;
		const controller = new AbortController();
		const signal = AbortSignal.any([ctx.signal, controller.signal]);
		answeringAsTheyArrive = signal;
		void Promise.resolve(tend.manage(() => ({
			result: githubAnswerer.watch(tend.requests, githubRunnerOf({ tend, ctx }), signal),
			teardown: () => controller.abort(),
		}))).catch((error: unknown) => {
			controller.abort();
			console.warn(`[${side.name}] GitHub requests are answered only on the loop again: ${error instanceof Error ? error.message : String(error)}`);
		});
	};
	const gateOf: GateOf = async (repo, pr, head) => {
		if (repo !== repository) return null;
		const book = await leases.book();
		const gate = openGateOf(book, pr);
		return gate === null ? rulesHoldOf(book, pr, "merge", head) : gateRefusal(pr, gate);
	};
	const reviewerSourcesOf: ReviewerSourcesOf = async (repo, pr) => {
		return repo === repository ? (await storeOf()).reviewers.sourcesOf(pr) : [];
	};
	const headPushOf: HeadPushOf = async (repo, pr) => {
		const listed = repo === repository ? (await storeOf()).listed().find((candidate) => candidate.gh.number === pr) : undefined;
		return listed === undefined ? null : { head: listed.gh.head, pushedAt: headAtOf(listed, now()) };
	};
	const otherPrRosters = ["fixers", "reviewers"].filter((name) => name !== side.name).map((name) => createForeignRoster({ root: defaultRosterRoot(environment, profile.state.namespace(name)), catalog: profile.repositories.catalog, warn: rosterUpkeepOf(now, side.name).warn }));
	const checkoutOf = async (caller: ActionProps["caller"]): Promise<string | null> => {
		if (caller.kind !== "agent") return null;
		for (const each of [roster, workersRoster, ...otherPrRosters]) {
			const entry = (await each.entries()).find((candidate) => candidate.sessionId === caller.sessionId && candidate.archived !== true && candidate.workspace !== undefined && "cwd" in candidate.workspace);
			if (entry?.workspace !== undefined && "cwd" in entry.workspace) return entry.workspace.cwd;
		}
		return null;
	};
	const decisionsOf: DecisionsOf = async (sessionId) => {
		try {
			return savedDecisionsIn(await current().tend.actions.invoke({ as: sessionId, operation: READ_DECISIONS_ACTION, input: {} }));
		} catch (error) {
			console.warn(`[${side.name}] Safety's decisions were not read for a reviewer request: ${messageOf(error)}`);
			return [];
		}
	};
	const wrote: Wrote = async (repo, pr, what) => {
		if (repo !== repository) return;
		const { ctx } = current();
		const caller = "caller" in ctx ? (ctx as ActionProps).caller : null;
		const lease = leaseOf(await leases.book(), pr);
		if (lease === null) return;
		const session = caller?.kind === "agent" ? caller.sessionId : null;
		const reason = caller?.kind === "agent" ? `actions.${side.name} call by ${caller.callsign}` : "Brian's press";
		await leases.feed(lease.project, [{ pr, at: new Date(now()).toISOString(), by: session ?? "brian", what, fromHead: lease.head, toHead: lease.head, newWork: false, cause: { session, reason } }]);
	};
	const writes = prWrites({ ...github, gateOf, reviewerSourcesOf, headPushOf, decisionsOf, now, wrote, bodies: bodyFilesOnDisk, droppingAutoMerge: async (repo, pr, by, method) => {
		if (repo === repository) await (await storeOf()).droppingAutoMerge(pr, by, method);
	} });
	const repoInput = { repo: { type: "string", optional: true, description: `The repository as owner/name, one of: ${reads.repositories.join(", ")}. Default ${repository}.` } } as const;
	const findInput = {
		...repoInput,
		author: { type: "string", optional: true, description: "Only pull requests by this GitHub login; \"me\" is the signed-in gh user. Default: anyone." },
		state: { type: "string", enum: [...FIND_STATES], optional: true, description: "open, merged, closed (closed without merging) or all. Default open; with commit, default all." },
		head: { type: "string", optional: true, description: "Only pull requests from this head branch." },
		base: { type: "string", optional: true, description: "Only pull requests into this base branch." },
		text: { type: "string", optional: true, description: "Words to search titles and bodies for (GitHub search syntax)." },
		commit: { type: "string", optional: true, description: "A commit SHA: answers the pull requests that hold it." },
		limit: { type: "number", optional: true, description: "How many rows to answer, 1 to 100. Default 30." },
		after: { type: "string", optional: true, description: "Continue a partial answer: pass the answer's next back as the whole input instead of setting this." },
	} as const;
	const viewInput = {
		...repoInput, ...prInput,
		include: { type: "array", items: "string", optional: true, description: `Which parts to read, any of: ${VIEW_SECTIONS.join(", ")}. Default body, checks, threads.` },
		after: { type: "string", optional: true, description: "Continue one partial list: pass the list's next back as the whole input instead of setting this." },
		page: { type: "number", optional: true, description: "Which page of a long body, from 1. Default 1." },
	} as const;
	const diffInput = {
		...repoInput, ...prInput,
		files: { type: "array", items: "string", optional: true, description: "Only files matching these globs, such as src/**/*.ts. Default every file." },
		nameOnly: { type: "boolean", optional: true, description: "true answers the changed files with their line counts and no patches. Default false." },
		page: { type: "number", optional: true, description: "Which page of patches, from 1. Default 1." },
	} as const;
	const logsInput = {
		...repoInput, ...prInput,
		check: { type: "string", description: "The check's name as view's checks list it, such as \"test\"." },
		lines: { type: "number", optional: true, description: `How many log lines per page. Default ${LOG_LINES}.` },
		page: { type: "number", optional: true, description: "Page 1 is the end of the log; page 2 the lines before it, and so on. Default 1." },
	} as const;
	const reading = <I,>(read: (input: I) => Promise<unknown>) => (tend: Tend<PrsDraw, WorkerCard>, input: I, ctx: ActionProps) => within(activationOf(tend, ctx), () => read(input));
	const refuseNoWrites = (ctx: ActionProps) => {
		const round = ctx.caller.kind === "agent" ? noWritesRoundOf(ctx.sessions, ctx.caller.sessionId) : null;
		if (round !== null) throw new Refusal(noWritesRefusal(round));
	};
	const writing = <I,>(write: (input: I) => Promise<unknown>) => async (tend: Tend<PrsDraw, WorkerCard>, input: I, ctx: ActionProps) => {
		refuseNoWrites(ctx);
		return reading(write)(tend, input, ctx);
	};
	const writeActions = writeActionsOf(writes, repository, reads.repositories, writing, async (tend, input, ctx) => {
		refuseNoWrites(ctx);
		return within(activationOf(tend, ctx), () => writes.requestReview(input, ctx.caller, ctx.checked?.reason ?? null));
	}, <I,>(act: (input: I, checkout: string | null) => Promise<unknown>) => async (tend: Tend<PrsDraw, WorkerCard>, input: I, ctx: ActionProps) => {
		refuseNoWrites(ctx);
		return within(activationOf(tend, ctx), async () => act(input, await checkoutOf(ctx.caller)));
	});
	const prFacts = async (ids: readonly string[]) => {
		const standing = await storeOf();
		const subjects = new Map(standing.listed().map((pr) => [`${pr.gh.number}`, pr]));
		const rows = new Map(standing.rows().map((row) => [`${row.number}`, row]));
		return new Map(ids.map((id) => {
			const number = id.replace(/^#/, "");
			const subject = subjects.get(number);
			const row = rows.get(number);
			return [id, subject === undefined || row === undefined ? UNLISTED_PR : prFactsOf({ fixer: subject.memory.sessions.fix, gaveUp: hasGivenUp(subject), plate: row.plate })] as const;
		}));
	};
	const heldPrs = async (ids: readonly string[]) => {
		const listed = new Set((await storeOf()).listed().map((pr) => `${pr.gh.number}`));
		return ids.filter((id) => listed.has(id.replace(/^#/, "")));
	};
	const lead = prsLead(side, stationId, { root: stateRoot, facts: { subject: "pull request", facts: PR_FACTS, held: heldPrs, read: prFacts }, now: () => new Date(now()).toISOString(), newId: profile.execution.newId }, createSessionMonitors({ store: monitorStore, now, newId: profile.execution.newId }), profile.caveman.lead);
	const watchPrs = leadWatchPrs(lead.spec.monitors, lead.leadOf, { lastRead: async () => (await storeOf()).listed().map((pr) => pr.gh), live: reads.heads });
	const askerOf = askerOfLead(lead.isLead, stationId);
	const leadRepository = settings.workspaceRepo === "" ? profile.repositories.default : settings.workspaceRepo;
	const stationClone = async (tend: PrsTend, use: "lead" | "squash") => {
		if (leadRepository === undefined) throw new Error(`The ${side.title} ${use} has no repository to clone: set the ${side.title} workspace repository.`);
		return cloneFor(tend, deterministicSlot(`${stationId}:${use}`), leadRepository);
	};
	const leadClone = (tend: PrsTend) => () => stationClone(tend, "lead");
	const leadMail = async ({ tend, ctx }: Activation, body: string, requestId: string): Promise<void> => {
		await lead.mailTrouble(tend, ctx.sessions, leadClone(tend), body, requestId);
	};

	/** The old lead's monitors, watches and rules, carried by the split: this station's lead owns them, opened if none stands. */
	const takeOverFromRetiredLead = (tend: PrsTend, sessions: Activation["ctx"]["sessions"]) => takeOverRetiredLead({
		files: splitFiles,
		dir: stateRoot,
		lead: async () => sessions.find(lead.isLead)?.id ?? (await lead.open(tend, sessions, leadClone(tend))).sessionId,
		rebindMonitors: (from, to) => monitorStore.mutate((records) => ({ records: monitorsRebound(records, from, to), result: undefined })),
		rebindSetters: side.name === "fixers" ? (from, to) => leases.mutate((book) => ({ book: withSetterRebound(book, from, to), result: undefined })) : null,
	});
	const retirement = createSessionRetirement<PrsTend>({ station: stationId, now, warn: (line) => console.warn(`[${side.name}] ${line}`), roster, commandsOf: (tend) => profile.execution.commands(tend), isLead: (session) => lead.isLead(session) });
	const ranBy = (standing: Store, sessionId: string) => {
		const owner = standing.subjectOfSession(sessionId);
		const last = standing.lastAssignmentOf(sessionId);
		if (last !== null) return last;
		return owner === null ? null : { ...owner, head: standing.read().prs.find((pr) => pr.gh.number === owner.pr)?.gh.head ?? "" };
	};
	const retireSessions = async (tend: PrsTend, ctx: Activation["ctx"], standing: Store): Promise<void> => {
		const prs = standing.read().prs;
		const finishedOf = (sessionId: string) => ({ isFinished: delegation.hasFinishedPr(sessionId), heads: delegation.finishedHeadsOf(sessionId) });
		await retirement.pass(tend, ctx.sessions, { know: (entry, session) => knownOfPrWorker(prs, ranBy(standing, session.id), entry, finishedOf(session.id)), also: [], signal: ctx.signal });
	};

	const activationOf = (tend: Tend<PrsDraw, WorkerCard>, ctx: Activation["ctx"]): Activation => ({ tend: tend as PrsTend, ctx });

	const pressing = <I,>(act: (standing: Store, input: I, ctx: ActionProps) => Promise<unknown>) => (tend: Tend<PrsDraw, WorkerCard>, input: I, ctx: ActionProps) => within(activationOf(tend, ctx), async () => {
		const standing = await storeOf();
		const result = await act(standing, input, ctx);
		await tend.draw(drawOf(standing));
		return result;
	});

	const asCalled = (ctx: ActionProps): HandKind => ctx.caller.kind;
	const asHand = (ctx: ActionProps): HandKind => handOf(ctx.caller, ctx.sessions).kind;
	const handed = <I extends { pr: number },>(own: (ctx: ActionProps) => HandKind, act: (standing: Store, input: I, hand: Hand, speaker: Speaker) => Promise<unknown>) =>
		pressing<I>(async (standing, input, ctx) => {
			const workers = new Set(overviewOn(standing, standing.rows().filter((row) => row.number === input.pr)).flatMap((pr) => pr.workers.map((worker) => worker.sessionId)));
			const callsigns = ctx.sessions.filter((session) => workers.has(session.id)).map((session) => session.callsign);
			const subject = () => prSubject({ number: input.pr, isAdr: standing.listed().some((listed) => listed.gh.number === input.pr && listed.gh.isAdr), callsigns });
			const hand = await lead.hand(current().tend.sessions, ctx.caller, ctx.sessions, ctx.checked, subject, own(ctx));
			const speaksAsItself = hand.kind === "agent" || lead.leadOf(ctx.caller, ctx.sessions) !== null;
			return act(standing, input, hand, speaksAsItself ? speakerOf(ctx.caller) : { by: "user" });
		});
	const actorOf = (caller: ActionProps["caller"], hand: Hand): Actor => (hand.kind === "agent" && caller.kind === "agent" ? { kind: "session", id: caller.sessionId } : { kind: "brian" });
	const leased = <I extends { pr: number },>(act: (standing: Store, input: I, hand: Hand) => Promise<unknown>) => (tend: Tend<PrsDraw, WorkerCard>, input: I, ctx: ActionProps) =>
		handed<I>(asCalled, (standing, pressed, hand) => standing.leases.acting(actorOf(ctx.caller, hand), () => act(standing, pressed, hand)))(tend, input, ctx);
	const briefs = async (sessionId: string): Promise<boolean> => {
		const standing = await standingOf();
		return standing.kind === "readable" && standing.store.subjectOfSession(sessionId) !== null;
	};
	const reporting = reportAction<Tend<PrsDraw, WorkerCard>, ActionProps>({ storeOf: () => storeOf(), drawOf, file: (session, report) => mailbox.file(session, report) });
	const wordsOf = (hand: Hand, words: string | undefined): string | null => (words === undefined ? null : speakable(hand, words));
	const overviewOn = (standing: Store, rows = standing.rows()) => overviewOf(rows, (pr) => standing.read().memories.get(pr));

	const ownClone = {
		description: `Move out of a checkout you share with another session into a clone of your own, kept in ${side.title}: your branch must be on origin, and the work you have not committed comes with you. Workers' database does this for you when a database of your own needs it.`,
		input: {}, access: "station" as const,
		run: (tend: Tend<PrsDraw, WorkerCard>, _input: Record<string, never>, ctx: ActionProps) => ownCheckout(tend, agentSessionOf(ctx.caller, `A session of ${side.title} moves into a clone of its own.`)),
	};
	const everyStationActions = { ...subWorkerActions<PrsDraw, WorkerCard>(profile, delegation, { now, pause: sleep }), ...lead.monitors, ...boardActions, ownClone };

	return defineWorkerStation<PrsDraw, WorkerCard>(delegation, {
		id: stationId,
		sessionCapabilities: {
			forSession: async (session, ctx) => {
				if (isLockKeeper(session)) return LOCK_KEEPER_GRANTS;
				if (lead.isLead(session)) return lead.grants(session.id);
				const handed = babysitting.handedOver(ctx.requests, session.id);
				if (handed !== null) await quietly(registerBabysitter(roster, handed, stationId));
				return delegation.capabilitiesFor(session, { ...ctx, ...(await briefs(session.id) ? { briefedBy: stationId } : {}) });
			},
		},
		title: side.title,
		icon: "git",
		...(succeeds === undefined ? {} : { succeeds }),
		machine: profile.execution.machine(),
		agents: prAgentsOf(settings.leadLadder),
		loop: {
			every: "30s",
			run: (tend, ctx) => within(activationOf(tend, ctx), async () => {
				const step = passSteps(ctx.signal);
				const opened = await step("opening the store", standingOf());
				if (opened.kind === "unreadable") return tend.draw(unreadableDraw(opened.why));
				const standing = opened.store;
				await step("taking reports queued before the split", foldRetiredReports(side.name, splitFiles, splitPaths, (session, report) => mailbox.file(session, report as Report)).catch((error: unknown) => console.warn(`[${side.name}] reports queued before the split wait: ${messageOf(error)}`)));
				answerAsTheyArrive(activationOf(tend, ctx));
				await step("answering GitHub requests", githubAnswerer.answer(tend.requests, githubRunnerOf({ tend: tend as PrsTend, ctx })));
				await step("advancing babysitting", babysitting.advance({
					pass: { tend, ctx },
					sessions: ctx.sessions,
					move: (sessionId) => tend.sessions.move(sessionId, stationId),
					compact: (sessionId) => tend.sessions.configure({ id: sessionId, setting: "compact", value: null }),
					revive: (sessionId) => tend.sessions.revive(sessionId, { then: "continue" }),
					watch: async (item, requestId) => {
						await registerBabysitter(roster, item, stationId);
						const at = now();
						await standing.actions.adopt(item.pr, { id: item.sessionId, running: true, heldBy: null, checkout: item.checkout, startedAt: at, lastActiveAt: at }, { id: requestId, summary: item.summary, body: item.body });
					},
					legacy: legacyQueue(stationId, legacyRequestsRoot(environment)),
				}));
				for (const item of babysitting.standing({ tend, ctx }, ctx.sessions)) await step("registering babysitters", quietly(registerBabysitter(roster, item, stationId)));
				await step("refusing unread requests", quietly(refuseUnread({ tend, ctx }, [...BABYSIT_KINDS, GITHUB_REQUEST], side.title)));
				await step("the lead's tick", quietly(lead.tick(tend, ctx.sessions)));
				const tookOver = await step("taking over the retired lead's monitors", takeOverFromRetiredLead(tend as PrsTend, ctx.sessions).then((to) => ({ to }), (error: unknown) => {
					console.warn(`[${side.name}] the retired lead's monitors are not taken over yet, so its watches and monitors wait: ${messageOf(error)}`);
					return null;
				}));
				if (tookOver !== null) {
					const holders = tookOver.to === null || ctx.sessions.some((session) => session.id === tookOver.to) ? ctx.sessions : [...ctx.sessions, { id: tookOver.to }];
					await step("the lead's watches", quietly(lead.passWatches(tend, holders)));
					await step("the lead's monitors", quietly(lead.passMonitors(tend, holders, standing.listed().map((pr) => pr.gh))));
				}
				await step("the lead's talk-back", quietly(lead.passTalkBack(tend, ctx.sessions)));
				await step("the unblock ladder", quietly(standing.climb(askerOf(tend, ctx.sessions))));
				await step("archiving finished sessions", quietly(retireSessions(tend as PrsTend, ctx, standing)));
				const { monitor: reading } = await step(() => standing.where(), tickStation(standing, monitor, now()));
				void reading.then(async (failures) => {
					for (const failure of failures) console.warn(`[${side.name}] the old checks card on session ${failure.session} could not be taken off its board: ${failure.why}`);
					await quietly(tend.draw(drawOf(standing)));
				});
				await step("publishing rows", quietly(publishRows(standing)));
				await step("drawing", tend.draw(drawOf(standing)));
			}),
		},
		arrival: {
			run: async (tend, session) => {
				await stampArrival(tend.sessions, session, () => readProjectIndex(environment), backlogStationId);
			},
		},
		sessionLifecycle: {
			remove: async (tend, event, ctx) => {
				await quietly(babysitting.withdraw({ tend, ctx }, event.session.id));
				await quietly(putClonesBack(databaseWrites, event.session.id));
				return delegation.remove(tend, event, ctx);
			},
			restore: (tend, session) => delegation.restoreQuickly(tend, session),
		},
		actions: pickActions([...side.actions, ...Object.keys(everyStationActions)], readsMarked(PRS_READS, actionFields ?? actionFieldsOf(tendSdk), titled(PRS_TITLES, PRS_EFFECTS, lead.policed({
			...everyStationActions,
			fix: {
				description: "Fix this pull request of mine. Answers `pending` when a fixer starts on the next tick, `relayed` when the words reached the worker already on it, `started` when a worker woke for them, or `waiting` with `why` when nothing can start yet and the words wait. Refused while a worker runs or a press is pending.",
				input: wordsInput, access: "all",
				run: (tend, input: InferActionInput<typeof wordsInput>, ctx: ActionProps) => handed(asCalled, (standing, pressed: InferActionInput<typeof wordsInput>, hand, speaker) => standing.actions.fix(pressed.pr, wordsOf(hand, pressed.instruction), speaker, hand.kind, ctx.checked?.reason ?? null))(tend, input, ctx),
			},
			review: {
				description: "Review this pull request. Answers `pending` when a reviewer starts on the next tick, `relayed` when the words reached the reviewer already on it, `started` when a reviewer woke for them, or `waiting` with `why` when nothing can start yet and the words wait, and `posting` says up front what reaches GitHub without a Post: an approval of an author whose approvals are held waits for your Post; a request-changes review posts to GitHub directly; the reviewer holds only what it judges you should read first. Refused while a worker runs or a press is pending.",
				input: reviewInput, access: "user", delegable: true,
				run: handed(asCalled, (standing, input: InferActionInput<typeof reviewInput>, hand, speaker) => standing.actions.review(input.pr, wordsOf(hand, input.instruction), speaker, input.writes ?? true)),
			},
			explain: {
				description: "Read the pull request's current work, checks and receipts, plus the smallest sets of switch changes or presses that would start each lane.",
				input: prInput, access: "all",
				run: (tend, input: InferActionInput<typeof prInput>, ctx: ActionProps) => within(activationOf(tend, ctx), async () => {
					const standing = await storeOf();
					return standing.explain(input.pr);
				}),
			},
			send: {
				description: "Say something to the worker on this pull request; with none, the words wait for the worker to come.",
				input: textInput, access: "user", delegable: true,
				run: handed(asCalled, (standing, input: InferActionInput<typeof textInput>, hand, speaker) => standing.actions.send(input.pr, speakable(hand, input.text), speaker)),
			},
			answer: {
				description: "Answer the worker's question: the worker that asked hears it at once, in your own voice, and resumes.",
				input: textInput, access: "user", delegable: true,
				run: handed(asCalled, (standing, input: InferActionInput<typeof textInput>, hand, speaker) => standing.actions.answer(input.pr, speakable(hand, input.text), speaker)),
			},
			choose: {
				description: "Pick one of the options the worker's question offers. An option that names a press (push the prepared commit, approve, request changes, mark ready, convert to draft) runs here and the worker is not woken; any other option reaches the worker as your answer.",
				input: chooseInput, access: "user", delegable: true,
				run: handed(asHand, (standing, input: InferActionInput<typeof chooseInput>, hand, speaker) => standing.actions.choose(input.pr, input.option, speaker, hand.kind, (label) => speakable(hand, label))),
			},
			stop: {
				description: "Stop the worker on this pull request.",
				input: prInput, access: "user", delegable: true,
				run: handed(asCalled, (standing, input: InferActionInput<typeof prInput>) => standing.actions.stop(input.pr)),
			},
			"to-workers": {
				description: "Send this pull request's fixer to Workers: the same conversation, its checkout and its boards move there, and it finishes the work there as a frontline Worker. The PR is converted to draft so Fixers starts no other fixer on it; once the work is done the Worker files done and Workers hands the PR back, unless a question only the person can answer blocks it, and the self-review that follows marks it ready. Fixers posts on the PR \"Moved to draft for further work: <reason>\", or \"Moved to draft for further work.\" when a person gives no reason. A fixer may send itself, with `reason` (required): it moves once its turn ends, so end the turn after this call. A person's press stops a fixer mid-turn and moves it once it rests.",
				input: toWorkersInput, access: "all",
				run: (tend, input: InferActionInput<typeof toWorkersInput>, ctx: ActionProps) => handed(asCalled, (standing, pressed: InferActionInput<typeof toWorkersInput>, hand) => {
					const caller = callerOf(ctx.caller);
					const sender: Sender = hand.kind === "user" || caller.kind !== "agent" ? { kind: "person", reason: pressed.reason ?? null } : { kind: "fixer", sessionId: caller.sessionId, reason: pressed.reason ?? "" };
					return standing.actions.toWorkers(pressed.pr, sender);
				})(tend, input, ctx),
			},
			mute: {
				description: "Mute this pull request until Unmute, at every head: no worker starts on it or hears an agent's or the station's words, and a running one is stopped.",
				input: prInput, access: "user", delegable: true,
				run: handed(asCalled, (standing, input: InferActionInput<typeof prInput>) => standing.actions.mute(input.pr)),
			},
			verdict: {
				description: "Ask again whether the merge queue's failure on this pull request of mine is flaky: a verdict worker starts on the next tick.",
				input: prInput, access: "all",
				run: handed(asCalled, (standing, input: InferActionInput<typeof prInput>) => standing.actions.verdict(input.pr)),
			},
			followups: {
				description: "Read the outside approvals of this pull request of mine for follow-up work again: a follow-ups worker starts on the next tick, and the station files what it finds in Backlog.",
				input: prInput, access: "all",
				run: handed(asCalled, (standing, input: InferActionInput<typeof prInput>) => standing.actions.followups(input.pr)),
			},
			refile: {
				description: "Ask Backlog again to file the tickets this pull request of mine asked for and Backlog refused: the flaky test that ejected it from the merge queue, or the follow-ups its approvals asked for.",
				input: prInput, access: "all",
				run: handed(asCalled, (standing, input: InferActionInput<typeof prInput>) => standing.actions.refile(input.pr)),
			},
			dismissFindings: {
				description: "Record that the review bots' findings at this pull request's head get no change: they stop waiting, no fix round starts, and nothing is posted to GitHub. A new finding, or a new head, waits again.",
				input: prInput, access: "user", delegable: true,
				run: handed(asCalled, (standing, input: InferActionInput<typeof prInput>) => standing.actions.dismissFindings(input.pr)),
			},
			setRulings: {
				description: "Replace this pull request's standing rulings, only on Brian's word or a lane's stated ruling. Its row shows them and its fixer's brief lists them: a bot finding one covers gets a reply citing it, and no code. An empty list clears them.",
				input: rulingsInput, access: "user", delegable: true,
				run: handed(asCalled, (standing, input: InferActionInput<typeof rulingsInput>) => standing.actions.setRulings(input.pr, input.rulings)),
			},
			unmute: {
				description: "Unmute this pull request.",
				input: prInput, access: "user", delegable: true,
				run: handed(asCalled, (standing, input: InferActionInput<typeof prInput>) => standing.actions.unmute(input.pr)),
			},
			push: {
				description: "Push the fix the worker holds: it is told to push, and files pushed.",
				input: prInput, access: "user", delegable: true,
				run: handed(asHand, (standing, input: InferActionInput<typeof prInput>, hand) => standing.actions.push(input.pr, hand.kind)),
			},
			post: {
				description: "Post the drafted review at the head it reviewed.",
				input: prInput, access: "user", delegable: true,
				run: handed(asCalled, (standing, input: InferActionInput<typeof prInput>) => standing.actions.post(input.pr)),
			},
			discard: {
				description: "Discard the review on the desk.",
				input: prInput, access: "user", delegable: true,
				run: handed(asCalled, (standing, input: InferActionInput<typeof prInput>) => standing.actions.discard(input.pr)),
			},
			leases: {
				description: "Read who holds each of your pull requests' leases (only the holder pushes to, rebases or merges a PR), the holder's state (running, resting, returned, archived, stopped, the station, or free: the next writer takes it) and since when it has been idle, the writes Fixers let through for it, its open gates, and the recent writes to it: each with who made it (a session, prs, or unattributed for a push no one in Tend recorded) and whether it is new work (a rebase or other station write is not).",
				input: leasesInput, access: "all",
				run: reading(async (input: InferActionInput<typeof leasesInput>) => (await storeOf()).leases.read(input.pr ?? null)),
			},
			askLease: {
				description: "Ask for a pull request's lease, so you may push to it. An unheld lease is yours at once; a held one stays with its holder, which hears your why.",
				input: askLeaseInput, access: "all",
				run: (tend, input: InferActionInput<typeof askLeaseInput>, ctx: ActionProps) => within(activationOf(tend, ctx), async () => {
					if (ctx.caller.kind !== "agent") throw new Error("Only an agent session asks for a lease: it is the session that pushes.");
					return (await storeOf()).leases.ask(input.pr, { kind: "session", id: ctx.caller.sessionId, name: ctx.caller.callsign }, input.why);
				}),
			},
			releaseLease: {
				description: "Let go of a pull request's lease you hold, or one a stopped or resting Worker you supervise holds, once you are done with it. The Fixers lead also lets go of one Brian gave to Fixers, handing it to the oldest session asking.",
				input: prInput, access: "all",
				run: (tend, input: InferActionInput<typeof prInput>, ctx: ActionProps) => within(activationOf(tend, ctx), async () => (await storeOf()).leases.release(input.pr, agentSessionOf(ctx.caller, "Only the session holding a lease lets it go."), isLeadCaller(ctx.caller, ctx.sessions))),
			},
			delegateLease: {
				description: "Let Fixers make some writes on a pull request whose lease you hold, without asking you first; it tells you after each one.",
				input: delegateLeaseInput, access: "all",
				run: (tend, input: InferActionInput<typeof delegateLeaseInput>, ctx: ActionProps) => within(activationOf(tend, ctx), async () => {
					return (await storeOf()).leases.delegate(input.pr, agentSessionOf(ctx.caller, "Only the session holding a lease delegates its writes."), leaseVerbsOf(input.verbs), isLeadCaller(ctx.caller, ctx.sessions));
				}),
			},
			declineLease: {
				description: "Decline a write Fixers asked of you on a pull request whose lease you hold. Fixers stops asking and stops trying that write until the PR's head changes, and shows your reason on its row.",
				input: declineLeaseInput, access: "all",
				run: (tend, input: InferActionInput<typeof declineLeaseInput>, ctx: ActionProps) => within(activationOf(tend, ctx), async () => {
					const [verb] = leaseVerbsOf([input.verb]);
					return (await storeOf()).leases.decline(input.pr, agentSessionOf(ctx.caller, "Only the session holding a lease declines its writes."), verb!, input.why);
				}),
			},
			setGate: {
				description: "Gate a pull request: until a file is filed or a check passes, Fixers keeps it a draft with auto-merge off, refuses to merge it or switch auto-merge on, and puts both back if anyone changes them. The lease holder or Brian sets it; it lifts itself when its condition is met.",
				input: setGateInput, access: "all",
				run: (tend, input: InferActionInput<typeof setGateInput>, ctx: ActionProps) => within(activationOf(tend, ctx), async () => {
					const actor: Actor = ctx.caller.kind === "agent" ? { kind: "session", id: ctx.caller.sessionId } : { kind: "brian" };
					return (await storeOf()).leases.setGate(input.pr, actor, { name: input.name, ...(input.file === undefined ? {} : { file: input.file }), ...(input.check === undefined ? {} : { check: input.check }) });
				}),
			},
			mergeRules: {
				description: "Set what must hold before a pull request of mine merges, beyond approvals and checks, replacing the whole list; read it first in inspectPr's mergeRules: merge order, a preview round or test record at the current head, approvals at the current head, or a note only Brian clears. Fixers lists each rule as met or unmet on its page, never on GitHub, refuses to merge it or switch auto-merge on while a rule is unmet, keeps it a draft while a rule is unmet, approved or not, and marks it ready and queues it again once every rule holds. Only Brian or whoever set a rule removes it, and the Fixers lead may remove one a Worker of this station set, recorded as for that Worker; only Brian clears a note.",
				input: mergeRulesInput, access: "all",
				run: (tend, input: InferActionInput<typeof mergeRulesInput>, ctx: ActionProps) => within(activationOf(tend, ctx), async () => (await storeOf()).mergeRules.set(input.pr, callerActor(ctx), input.rules, leadsWorkersOf(ctx))),
			},
			ruleMet: {
				description: "Record that a pull request's preview or testRecord merge rule is met at its current head, with the PR comment that shows it. A new head unmeets it again.",
				input: ruleMetInput, access: "all",
				run: (tend, input: InferActionInput<typeof ruleMetInput>, ctx: ActionProps) => within(activationOf(tend, ctx), async () => (await storeOf()).mergeRules.met(input.pr, callerActor(ctx), input.rule as ProofKind, input.link)),
			},
			startPreview: {
				description: "Start a preview round on a pull request of mine: Fixers records the round at the current head as waiting for CI, comments /preview once required CI is green at the head (following any new head until then; a red CI goes to its fix as usual), and sets the PR's preview merge rule if it has none, so it does not merge or auto-merge until a round passes at its head. Fixers then reads the preview workflow's comments each pass and mails you when the preview deploys, goes live, fails or is torn down, and when a /preview never armed (it retries once after 10 minutes from the /preview comment first). Only the PR's lease holder, its self-reviewer, the Lead or Brian starts one. How to test on it is the preview-test-round skill. Example: actions.fixers.startPreview({ pr: 4310 }).",
				input: prInput, access: "all",
				run: (tend, input: InferActionInput<typeof prInput>, ctx: ActionProps) => within(activationOf(tend, ctx), async () => (await storeOf()).previews.start(input.pr, previewCallerOf(ctx))),
			},
			previewAsk: {
				description: "Put what a running preview round needs from Brian (send an email, fire an event, approve a delete) on his board as a question tied to the round. The round shows waiting on Brian until he answers, and Fixers mails his answer to the round's runner. Example: actions.fixers.previewAsk({ pr: 4310, question: \"Send two test emails to intake+acme+pr-4310+preview@email.theoai.ai\" }).",
				input: previewAskInput, access: "all",
				run: (tend, input: InferActionInput<typeof previewAskInput>, ctx: ActionProps) => within(activationOf(tend, ctx), async () => (await storeOf()).previews.ask(input.pr, previewCallerOf(ctx), input.question, askerOf(tend, ctx.sessions))),
			},
			finishPreview: {
				description: "Record how a pull request's preview round ended, at the round's head. A pass at the current head posts the \"How this PR was tested\" comment built from tested and meets the preview merge rule with it; any outcome then comments /preview down. A new head makes a pass stale, so the rule needs a round at the new head. Example: actions.fixers.finishPreview({ pr: 4310, outcome: \"passed\", report: \"7 checks passed on real storage and mail; 0 findings.\", tested: [{ check: \"(a) fresh bytes, once\", result: \"PASS\", evidence: \"run 01J…\" }] }).",
				input: finishPreviewInput, access: "all",
				run: (tend, input: InferActionInput<typeof finishPreviewInput>, ctx: ActionProps) => within(activationOf(tend, ctx), async () => (await storeOf()).previews.finish(input.pr, previewCallerOf(ctx), { outcome: input.outcome as PreviewOutcome, report: input.report, tested: input.tested })),
			},
			block: {
				description: "Keep a pull request in draft until a blocker clears: while any blocker is open, Fixers never takes it out of draft or merges it, labels it tend:blocked, and refuses an agent's ready or merge naming the blocker. Give the decision or ask it waits on, and it clears itself once answered; otherwise it clears with unblock. The Lead, the Worker that owns the PR (its lease holder or the Worker on its branch) and Brian may block. Example: actions.fixers.block({ pr: 4451, reason: \"waits on Brian's GC naming decision\", ask: \"ask-12\" }).",
				input: blockInput, access: "all",
				run: (tend, input: InferActionInput<typeof blockInput>, ctx: ActionProps) => within(activationOf(tend, ctx), async () => {
					return (await storeOf()).leases.block(input.pr, blockingOf(ctx.caller, ctx.sessions), { reason: input.reason, waitsOn: waitsOnOf(input) });
				}),
			},
			unblock: {
				description: "Clear a blocker on a pull request; its setter hears it. Once the last one clears, Fixers takes the PR out of draft if its self-review approved its head and CI is green there, with no new self-review. The Lead, the Worker that owns the PR and Brian may unblock.",
				input: unblockInput, access: "all",
				run: (tend, input: InferActionInput<typeof unblockInput>, ctx: ActionProps) => within(activationOf(tend, ctx), async () => (await storeOf()).leases.unblock(input.pr, blockingOf(ctx.caller, ctx.sessions), input.id)),
			},
			liftGate: {
				description: "Lift a gate on this pull request of mine before its condition is met.",
				input: liftGateInput, access: "user",
				run: (tend, input: InferActionInput<typeof liftGateInput>, ctx: ActionProps) => within(activationOf(tend, ctx), async () => (await storeOf()).leases.liftGate(input.pr, input.name)),
			},
			reassignLease: {
				description: `Give a pull request's lease to a session standing now, or to Fixers with to: "${stationId}". Brian's press; a lead makes it only on his word. The old holder and the new one hear it.`,
				input: reassignLeaseInput, access: "user", delegable: true,
				run: (tend, input: InferActionInput<typeof reassignLeaseInput>, ctx: ActionProps) =>
					handed<InferActionInput<typeof reassignLeaseInput>>(asHand, (standing, pressed, hand) => standing.leases.reassign(pressed.pr, actorOf(ctx.caller, hand), pressed.to))(tend, input, ctx),
			},
			settleEffect: {
				description: `Settle a write on this pull request that was cut off before Tend recorded whether it ran, such as a worker start lost to a crash. never-ran lets the lane start again; ran accepts it and does not run it again. Brian's press; a lead makes it only on his word. Example: ${settleEffectCall(settleTargetOf(side.name), 3902, "fix", "the start crashed before a session existed")}.`,
				input: settleEffectInput, access: "user", delegable: true,
				run: (tend, input: InferActionInput<typeof settleEffectInput>, ctx: ActionProps) =>
					handed<InferActionInput<typeof settleEffectInput>>(asHand, (standing, pressed, hand) => {
						if (hand.kind !== "user") throw new Error("Settling a cut-off write is Brian's call: a lead makes it only on his word.");
						const by = ctx.caller.kind === "agent" ? `${ctx.caller.callsign} on Brian's word` : "Brian";
						return standing.actions.settleEffect(pressed.pr, pressed.lane, { outcome: pressed.outcome as SettleOutcome, by, reason: pressed.reason });
					})(tend, input, ctx),
			},
			decideLease: {
				description: "Settle a contested pull request lease, as the project's lock keeper or as Brian: grant it to an asker, transfer it to another session, or deny the asks.",
				input: decideLeaseInput, access: "all",
				run: (tend, input: InferActionInput<typeof decideLeaseInput>, ctx: ActionProps) => within(activationOf(tend, ctx), async () => {
					const actor: Actor = ctx.caller.kind === "agent" ? { kind: "session", id: ctx.caller.sessionId } : { kind: "brian" };
					return (await storeOf()).leases.decide(input.pr, actor, { verdict: input.verdict, to: input.to ?? null, reason: input.reason });
				}),
			},
			"set-draft": {
				description: "Convert your PR to draft or mark it ready for review.", input: draftInput, access: "user", delegable: true,
				run: async (tend: Tend<PrsDraw, WorkerCard>, input: InferActionInput<typeof draftInput>, ctx: ActionProps) => {
					refuseNoWrites(ctx);
					return leased((standing, input: InferActionInput<typeof draftInput>) => standing.actions.setDraft(input.pr, input.draft))(tend, input, ctx);
				},
			},
			"auto-merge": {
				description: "Switch GitHub's auto merge on or off for this pull request of mine.",
				input: autoMergeInput, access: "user", delegable: true,
				run: async (tend: Tend<PrsDraw, WorkerCard>, input: InferActionInput<typeof autoMergeInput>, ctx: ActionProps) => {
					refuseNoWrites(ctx);
					return leased((standing, input: InferActionInput<typeof autoMergeInput>) => standing.actions.autoMerge(input.pr, input.on))(tend, input, ctx);
				},
			},
			rebase: {
				description: "Rebase this pull request of mine onto its base on GitHub. When it conflicts, a fixer starts to rebase it by hand.",
				input: prInput, access: "user", delegable: true,
				run: leased((standing, input: InferActionInput<typeof prInput>, hand) => standing.actions.rebase(input.pr, hand.kind)),
			},
			squash: {
				description: "Squash this pull request of mine to one commit with its title and body, rebase that commit onto its base and force-push it. When the rebase conflicts, a fixer starts to squash and rebase it by hand.",
				input: prInput, access: "user", delegable: true,
				run: leased((standing, input: InferActionInput<typeof prInput>, hand) => standing.actions.squash(input.pr, hand.kind)),
			},
			close: {
				description: "Close this pull request of mine on GitHub without merging it. Its branch and commits stay; it can be reopened on GitHub.",
				input: closeInput, access: "user", delegable: true, confirm: "confirmed",
				run: handed(asCalled, (standing, input: InferActionInput<typeof closeInput>) => standing.actions.close(input.pr)),
			},
			fixing: {
				description: "Whether fixing starts on its own for pull requests of mine: off, or on (every one that owes a fix gets a worker, which pushes or holds the fix for my eyes and says why).",
				input: modeInput, access: "user", delegable: true,
				run: pressing((standing, input: InferActionInput<typeof modeInput>) => standing.actions.setSwitch("fixing", input.mode as Mode)),
			},
			reviewing: {
				description: "Whether reviewing starts on its own: off, or on (every pull request that asks me, or wants an approval with green CI, gets a reviewer, which posts its review or holds it for my eyes and says why).",
				input: modeInput, access: "user", delegable: true,
				run: pressing((standing, input: InferActionInput<typeof modeInput>) => standing.actions.setSwitch("reviewing", input.mode as Mode)),
			},
			setReviewerRule: {
				description: "Set your reviewer rule: on every pass, each ready, green PR of yours with no approval and no reviewer asked gets these logins requested (never its own author), optionally only PRs filed under one project. It stands, shown on the Fixers page, until you clear it or set another, and applies at once to PRs already ready and green.",
				input: reviewerRuleInput, title: "Set reviewer rule", access: "user", delegable: true,
				run: (tend, input: InferActionInput<typeof reviewerRuleInput>, ctx: ActionProps) => pressing(async (standing) => {
					const rule = await standing.reviewers.set({ logins: input.logins, project: input.project ?? null }, ctx.caller.kind === "agent" ? ctx.caller.callsign : "brian");
					await standing.climb(askerOf(tend, ctx.sessions));
					return { rule };
				})(tend, input, ctx),
			},
			clearReviewerRule: {
				description: "Clear your reviewer rule: no further reviewers are requested by it; the requests it already made stay.",
				input: {}, title: "Clear reviewer rule", access: "user", delegable: true,
				run: pressing(async (standing) => ({ rule: await standing.reviewers.clear() })),
			},
			refresh: {
				description: "Read GitHub again now.",
				input: {}, title: "Refresh pull requests", access: "user", delegable: true,
				run: pressing(async (standing) => { standing.quicken(); await standing.tick(); }),
			},
			watch: { ...lead.watches.actions.watch, run: (tend, input: InferActionInput<typeof lead.watches.actions.watch.input>, ctx: ActionProps) => within(activationOf(tend, ctx), () => lead.watches.actions.watch.run(tend, input, ctx)) },
			unwatch: lead.watches.actions.unwatch,
			watchPrs: { ...watchPrs, run: (tend, input: InferActionInput<typeof watchPrs.input>, ctx: ActionProps) => within(activationOf(tend, ctx), () => watchPrs.run(tend, input, ctx)) },
			lead: {
				description: "Open the lead: one conversation beside the page that sees every pull request and its workers, proposes an order to close them, and presses for you on your word.",
				input: {}, access: "user", delegable: true,
				run: (tend, _input: Record<string, never>, ctx: ActionProps) => within(activationOf(tend, ctx), async () => {
					await storeOf();
					return lead.open(tend, ctx.sessions, leadClone(tend as PrsTend));
				}),
			},
			resetLead: {
				description: "Start the lead afresh: its conversation starts over with nothing said yet, keeping its board, clone and grants; with none standing, a new one opens in the lead's clone.",
				input: {}, access: "user", delegable: true,
				run: (tend, _input: Record<string, never>, ctx: ActionProps) => within(activationOf(tend, ctx), async () => {
					await storeOf();
					return lead.reset(tend, ctx.sessions, leadClone(tend as PrsTend));
				}),
			},
			overview: {
				description: "Read every pull request as the page shows it: attention tier, ticket and project, headline, the press it waits on, its held reason, draft, its merge rules (each met or unmet, who set it, and whether it holds the PR in draft), and the workers on it.",
				input: {}, access: "user", delegable: true,
				run: (tend, _input: Record<string, never>, ctx: ActionProps) => within(activationOf(tend, ctx), async () => ({ prs: overviewOn(await storeOf()) })),
			},
			inspectPr: {
				description: "Inspect one pull request: its row with its merge rules, its workers, a worker's boards and a page of that worker's transcript.",
				input: inspectInput, access: "user", delegable: true,
				run: (tend, input: InferActionInput<typeof inspectInput>, ctx: ActionProps) => within(activationOf(tend, ctx), async () => {
					const standing = await storeOf();
					const pr = overviewOn(standing, standing.rows().filter((row) => row.number === input.pr))[0];
					if (pr === undefined) throw new Error(`#${input.pr} is not on the ${side.title} page.`);
					const memory = standing.read().memories.get(input.pr);
					const worker = input.lane === undefined
						? (memory === undefined ? null : currentSession(memory)?.id ?? null)
						: pr.workers.find((candidate) => candidate.lane === input.lane)?.sessionId ?? null;
					if (worker === null) return { pr, worker: null };
					return { pr, worker, ...(await readSession(tend, worker, input)) };
				}),
			},
			find: {
				description: `Find pull requests in a repository, read from GitHub; no checkout or working directory needed. One row each: number, title, state (OPEN, MERGED or CLOSED; merged is never shown as closed), draft, base, head, headSha, ci (passing, failing, pending, none, "required-ci: not run at this head" on a stacked PR whose hand-dispatched CI has not run, which is not green, or "checks unknown" when they could not be read), reviewDecision, unresolvedThreads and updatedAt. Inputs, all optional: repo, author ("me" for the signed-in gh user), state (default open), head, base, text, commit (the pull requests holding that commit), limit (default 30, at most 100). Every answer says shown and total; when it is partial, next holds the input that reads the rest: call find again with next as the whole input. Example: actions.fixers.find({ author: "me", state: "all", limit: 10 }).`,
				input: findInput, access: "all",
				run: reading(reads.find),
			},
			view: {
				description: `Read one pull request from GitHub: its state, branches and head, plus the parts you include. include is any of ${VIEW_SECTIONS.join(", ")}; default body, checks, threads. body is the full description, paged by ${PAGE_BYTES} bytes (page); to change it, never pass what view read to edit: actions.fixers.openBody writes it whole to a file you edit, and actions.fixers.saveBody writes it back. checks lists every check on the head commit, failing first, each with its state, conclusion, url and commit, and a summary (passing, failing, pending, none, "required-ci: not run at this head" on a stacked PR whose hand-dispatched CI has not run, which is not green, or "checks unknown" when they could not be read; skipped checks never make it failing). threads lists every review thread, resolved and outdated ones too, each with its threadId, path:line and every comment's commentId, author and full body. comments are the general comments; reviews are every review with its state, PENDING included; timeline is merged, closed, reopened, review and draft events with times; files are the changed paths with line counts. Each list says shown and total; when partial, its next is the input that reads the rest: call view again with it. Example: actions.fixers.view({ pr: 123, include: ["checks", "reviews"] }).`,
				input: viewInput, access: "all",
				run: reading(reads.view),
			},
			diff: {
				description: `Read a pull request's diff from GitHub as one patch per file, in pages of about ${PAGE_BYTES} bytes. files narrows it to paths matching globs; nameOnly: true answers only the changed paths and their line counts. A file too large for one page is split across pages, each piece marked with its part. Each page names every file still to come under remaining and the input for the next page under next: call diff again with next to continue. No file is ever left out silently. Example: actions.fixers.diff({ pr: 123, files: ["src/**"] }).`,
				input: diffInput, access: "all",
				run: reading(reads.diff),
			},
			checkLogs: {
				description: `Read the log of one check on a pull request's head commit, from GitHub. Answers the failed step's name and the last ${LOG_LINES} lines up to the last error (lines changes the page size); page 2 is the lines before those, and next is the input for the earlier page. When the check is an external status, or GitHub keeps no log, log is null and why says so and where to read it instead. When the log is too large to fetch whole, only its end is read and cut says so, with the check's URL for the full log. check is the name view's checks list. Example: actions.fixers.checkLogs({ pr: 123, check: "test" }). (actions.fixers.logs is a different read: a sub-Worker's log.)`,
				input: logsInput, access: "all",
				run: reading(reads.logs),
			},
			...writeActions,
			reply: {
				...writeActions.reply,
				run: (tend: Tend<PrsDraw, WorkerCard>, input: InferActionInput<typeof writeActions.reply.input>, ctx: ActionProps) => within(activationOf(tend, ctx), async () => {
					refuseNoWrites(ctx);
					const caller = callerOf(ctx.caller);
					const isFixer = caller.kind === "agent" && (input.repo ?? repository) === repository && (await storeOf()).subjectOfSession(caller.sessionId)?.lane === "fix";
					const isCommitsOnly = caller.kind === "agent" && wearsCommitsOnly(ctx.sessions, caller.sessionId);
					return writes.reply({ ...input, replies: repliesAs(input.replies, { isFixer, isCommitsOnly, me: settings.me }) });
				}),
			},
			report: { ...reporting, run: (tend, input, ctx: ActionProps) => within(activationOf(tend, ctx), () => reporting.run(tend, input, ctx)) },
			progress: {
				description: `Tell ${side.title} where your review or fix stands; it keeps one comment on the pull request up to date for everyone watching, edited at most every 30 seconds. Call it when each step starts and when it ends: step names it (a review's steps, in order: ${REVIEW_STEPS.join(" · ")}; name a new one to add your own, placed after the step in after), detail is your own plain line on what you are checking, done: true with outcome ends it. For an experiment or check, add experiment { kind, line, symbol, counts }: your own label and sentence on what you tried and what happened. Findings, their count and the verdict stay in your report until the review is posted; a call marked finding: true is refused. Only the worker holding the PR's review or fix may call it; a self-review keeps no progress comment. Example: actions.fixers.progress({ pr: 123, step: "Security boundaries", detail: "can another workspace read pdf_chunks through RLS?" }).`,
				input: progressInput,
				run: (tend: Tend<PrsDraw, WorkerCard>, input: InferActionInput<typeof progressInput>, ctx: ActionProps) => within(activationOf(tend, ctx), async () => {
					const caller = callerOf(ctx.caller);
					if (caller.kind !== "agent") throw new Error("Only the worker on a pull request's review or fix reports its progress.");
					return (await storeOf()).progress(caller.sessionId, input);
				}),
			},
			babysit: {
				description: "After opening your own PR, compact this calling session after this turn and watch the PR using the same session and checkout. End your turn after acceptance.",
				input: prInput, access: "station",
				run: (tend, input: InferActionInput<typeof prInput>, ctx: ActionProps) => {
					const caller = callerOf(ctx.caller);
					if (caller.kind !== "agent") throw new Error("Babysit requires the calling Worker session.");
					return babysitting.request(tend as PrsTend, ctx, input.pr, caller.sessionId, NO_HANDBACK);
				},
			},
		})))),
	});
};

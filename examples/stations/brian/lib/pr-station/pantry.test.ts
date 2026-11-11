import { UNSPLIT } from "./testing/side"
import { memoryLeases } from "./testing/leases";
import { stationIoFixture } from "../../testing/station-io";

import { afterEach, beforeEach, expect, test } from "bun:test";
import { conversationTestKit, requestTestKit } from "tend/testing";
import type { StationProps, Tend } from "tend";
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { monorepo } from "../database-adapters/monorepo";
import { configureClone, databaseWritesOf } from "../database-writes";
import { leaseMigrationsOf } from "../lease-migrations";
import type { ManagedCommandRunner } from "../managed-command";
import { createManagedWorkspaces } from "../managed-workspaces";
import { createWorkerRoster, defaultRosterRoot } from "../worker-roster";
import { createWorkflowProfile, type WorkflowProfile } from "../workflow-profile";
import { EXAMPLE_WORKFLOW_SETTINGS } from "../../example-settings";
import { settingsOf } from "../prs-settings";
import { createPrsStation } from "./station";
import { createDatabases, DATABASE_WAIT_MS } from "../../stations/workers/database";
import { DATABASE_ADAPTERS } from "../database-adapters";
import { createProfileWorkers } from "../profile-workers";
import { workerCard, type WorkerCard, type WorkerTend } from "../worker-delegation";
import { mailboxFiles, mailboxOf } from "../lanes/mailbox";
import { createRateLimitGate } from "../github-budget";
import { tendIoOf, type PrsTend } from "./io";
import type { PrsDraw } from "./view";
import type { Report } from "./memory";
import { UNWATCHED } from "../tick-watch";
import { testClock } from "../../../../../packages/protocol/src/test-clock";

const CONNECT = { needs: "full" as const, apiUrl: "http://127.0.0.1:55021", dbUrl: "postgresql://postgres:postgres@127.0.0.1:55022/postgres", anonKey: "anon", serviceRoleKey: "service" };
const authored = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };

let scratch = "";
let environment: Readonly<Record<string, string>> = {};
beforeEach(async () => {
	scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-prs-pantry-")));
	environment = { XDG_STATE_HOME: join(scratch, "state"), PRS_REPOSITORY: "brianjmeier/repo" };
});
afterEach(async () => {
	await rm(scratch, { recursive: true, force: true });
});

const runner: ManagedCommandRunner = {
	run: async (argv, options = {}) => {
		if (argv[0] === "docker") return { exitCode: 0, stdout: "", stderr: "" };
		const child = Bun.spawn([...argv], { cwd: options.cwd ?? scratch, env: { ...process.env, ...authored }, stdout: "pipe", stderr: "pipe" });
		const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
		return { exitCode, stdout, stderr };
	},
};

const sh = async (cwd: string, ...argv: string[]) => {
	const result = await runner.run(argv, { cwd });
	if (result.exitCode !== 0) throw new Error(result.stderr);
};

const cardWorld = async () => {
	const clock = testClock({ startsAt: 0 });
	const kit = conversationTestKit();
	const requests = requestTestKit({ stations: ["workers", "pantry", "fixers"], now: () => new Date(clock.now()).toISOString() });
	const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io);
	const { delegation, roster } = createProfileWorkers(profile, { namespace: "fixers", environment, idleClones: "leave", finishedPrs: "archive", checksRestedWork: false, now: clock.now });
	const checkout = join(scratch, "checkout");
	await mkdir(checkout);
	await writeFile(join(checkout, ".env"), "OTHER=1\n");
	const slot = "11111111-1111-4111-8111-111111111111";
	const { id } = await kit.sessions.spawn({ displayName: `worker:${slot} · Review it`, conversation: { keepAlive: false, cwd: checkout, prompt: "Review it" } });
	const workspace = { mode: "isolated" as const, cwd: checkout, repository: "monorepo", branch: "main" };
	await roster.mutate(() => ({ entries: [{ slot, sessionId: id, role: "background", origin: { kind: "user" }, supervisor: null, root: slot, goal: "Review it", workspace, createdAt: new Date(clock.now()).toISOString() }], result: undefined }));
	const cards = new Map<string, WorkerCard>([[id, workerCard({ role: "background", workspace })]]);
	const unavailable = async (): Promise<never> => { throw new Error("The card world does not serve this operation."); };
	const stations: Tend["stations"] = { load: unavailable, source: unavailable, models: unavailable, ladder: unavailable, history: unavailable, health: unavailable, types: unavailable, actions: unavailable, calls: unavailable, host: unavailable, release: unavailable };
	const tend: PrsTend = {
		settings: {}, draw: async (_draw: PrsDraw) => {}, manage: unavailable, isolate: { run: unavailable }, ...{ files: { give: unavailable } },
		credentials: { read: unavailable, write: unavailable }, stations, contexts: stations, actions: { invoke: unavailable, check: unavailable },
		requests: requests.handle("fixers"), grants: { mint: unavailable, revoke: unavailable, calls: unavailable }, updates: { status: unavailable, install: unavailable, switch: unavailable } as Tend["updates"], permissions: { checks: unavailable, allowOnce: unavailable, judgeCommand: unavailable }, reports: { file: unavailable, list: unavailable }, code: { save: unavailable, list: unavailable, get: unavailable, remove: unavailable, run: unavailable, held: unavailable, heldList: unavailable }, logs: { groups: unavailable }, memory: { machines: unavailable, ask: unavailable, withdraw: unavailable, ...{ ahead: unavailable, settle: unavailable } },
		gardens: { board: { read: unavailable, propose: unavailable, drop: unavailable } },
		board: { read: unavailable, patch: unavailable, comments: { list: unavailable, draft: unavailable, send: unavailable, reply: unavailable, resolve: unavailable, ...{ clearResolved: unavailable }, delete: unavailable } },
		sessions: { ...kit.sessions, withdrawMail: unavailable, ...{ compact: unavailable },
			spawn: async (input) => {
				if (input.conversation === undefined) throw new Error("The card world serves conversations only.");
				return kit.sessions.spawn({ ...input, conversation: input.conversation });
			},
			draw: async (session, card) => { cards.set(session, card); },
			reveal: unavailable, ask: unavailable, askForStation: unavailable, withdrawAsk: unavailable, answerAsk: unavailable, askOpen: unavailable,
			move: unavailable, adopt: unavailable, restore: unavailable, deleteArchived: unavailable, transcript: unavailable, peers: unavailable, mailAmong: unavailable, agentInfo: unavailable, programs: unavailable,
			messages: async () => ({ messages: [], nextRevision: 0 }), await: async () => ({ kind: "timeout" }),
		},
	};
	const ctx = (): StationProps => ({ id: "fixers", title: "Pull Requests", machine: "local", sessions: kit.props(), ...requests.props("fixers"), fallback: null, signal: new AbortController().signal });
	const writes = databaseWritesOf(profile, environment);
	const owner = () => tendIoOf(settingsOf(UNSPLIT.name, environment, profile.identity.login, profile.repositories.catalog, null, null), delegation, mailboxOf<Report>(join(scratch, "reports.json"), { next: profile.execution.newId, file: mailboxFiles, log: () => {}, now: () => 0 }), () => ({ tend, ctx: ctx() }), { station: "fixers", headChecks: async () => ({ kind: "not-asked" as const }),
		now: clock.now, pause: () => new Promise(() => {}), githubLine: profile.execution.githubLine, environment, databaseWrites: writes, gate: createRateLimitGate({ now: clock.now, random: () => 0 }), githubRunnerOf: () => runner, stationId: "fixers", workersStationId: "workers", backlogStationId: "backlog", newId: () => "mail-1", squashCheckout: async () => { throw new Error("no clone here"); }, localRunnerOf: () => { throw new Error("no git here"); }, cheapOf: () => { throw new Error("no cheap model here"); }, leadMail: async () => { throw new Error("no lead here"); }, leases: memoryLeases(), checkoutExists: async () => true, reply: async () => {},
	});
	const holder = { sessionId: id, station: "fixers", cwd: checkout, repository: "monorepo" };
	let minted = 0;
	const newId = () => String(++minted);
	const controller = () => createDatabases({ adapters: DATABASE_ADAPTERS, agentShell: null, commandsOf: () => ({ run: async () => ({ exitCode: 0, stdout: "", stderr: "" }) }), waitMs: DATABASE_WAIT_MS, pantry: "pantry", workers: "workers", writes: databaseWritesOf(profile, environment), leaseMigrations: leaseMigrationsOf(profile, environment), now: clock.now, newId, sleep: clock.wait, holderOf: async () => holder, liveHolders: async () => [id], finishedHolders: async () => [], monitorHolders: async () => new Set(), ownCheckout: async () => { throw new Error("This fixture prepares no clone of its own."); }, report: () => {} });
	return { id, kit, clock, newId, checkout, writes, cards, requests, owner, controller };
};

test("cloneFor prepares at the given branch and at the repository's default without one", async () => {
	const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io);
	const prepared: unknown[] = [];
	const workspaces = { prepare: async (input: unknown) => { prepared.push(input); return { checkout: "/clones/prepared" }; } };
	const { cloneFor } = createProfileWorkers(profile, { namespace: "fixers", environment, idleClones: "leave", finishedPrs: "archive", checksRestedWork: false, now: Date.now, workspacesFor: () => workspaces as never });
	expect(await cloneFor({} as never, "slot-1", "monorepo", "feat/x")).toBe("/clones/prepared");
	await cloneFor({} as never, "slot-1", "monorepo");
	expect(prepared).toEqual([
		{ slot: "slot-1", repository: "monorepo", branch: "feat/x", warmSpare: true },
		{ slot: "slot-1", repository: "monorepo", warmSpare: true },
	]);
});

const drawsSettled = () => new Promise<void>((resolve) => setImmediate(resolve));

test("PRs' card owner wears persisted restore failures across fresh controllers and clears them without losing ordinary chips or state", async () => {
	const w = await cardWorld();
	await configureClone(w.writes, w.id, w.checkout, monorepo, "a", CONNECT, "isolated", w.clock.now, w.newId);
	const normal = w.cards.get(w.id);
	const before = await w.owner().roster(UNWATCHED.step);
	await drawsSettled();
	await chmod(join(w.checkout, ".env"), 0o400);
	const databases = w.controller();
	await databases.release(w.requests.handle("workers"), w.id);
	for (let pass = 0; pass < 2; pass++) await databases.tick({ requests: w.requests.handle("workers"), sessions: w.kit.sessions } as unknown as WorkerTend, { ...w.requests.props("workers"), sessions: [] });
	const failed = (await w.writes.list())[0]!;
	expect(failed).toMatchObject({ isLeased: false, failures: 3 });
	const warning = `needs you: its clone's .env would not go back after Pantry (${failed.failure})`;
	const fresh = w.controller();
	expect((await fresh.chips(w.requests.props("workers"))).get(w.id)).toBe(warning);
	expect(await w.owner().roster(UNWATCHED.step)).toEqual(before);
	await drawsSettled();
	expect(w.cards.get(w.id)).toEqual({ ...normal, chips: [...(normal?.chips ?? []), warning] });
	await chmod(join(w.checkout, ".env"), 0o600);
	await fresh.tick({ requests: w.requests.handle("workers"), sessions: w.kit.sessions } as unknown as WorkerTend, { ...w.requests.props("workers"), sessions: [] });
	expect(await w.writes.list()).toEqual([]);
	expect(await readFile(join(w.checkout, ".env"), "utf8")).toBe("OTHER=1\n");
	expect(await w.owner().roster(UNWATCHED.step)).toEqual(before);
	await drawsSettled();
	expect(w.cards.get(w.id)).toEqual(normal);
});

test("a PRs lane that leased a database, archived, leaves no Pantry keys and its clean clone is reclaimed; Workers then gives the lease back and drops the record", async () => {
	const clock = testClock({ startsAt: 0 });
	const seed = join(scratch, "seed");
	await mkdir(seed);
	await writeFile(join(seed, ".gitignore"), ".env\n");
	await sh(seed, "git", "init", "-q", "-b", "main");
	await sh(seed, "git", "add", ".");
	await sh(seed, "git", "commit", "-q", "-m", "init");
	await sh(scratch, "git", "clone", "-q", "--bare", seed, join(scratch, "origin.git"));
	const base = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io);
	const catalog = { repo: { origin: `file://${join(scratch, "origin.git")}`, defaultBranch: "main" } };
	const profile: WorkflowProfile = { ...base, repositories: { default: "repo", allowed: ["repo"], catalog } };
	await mkdir(join(scratch, "workspaces"), { recursive: true, mode: 0o700 });
	const workspaces = createManagedWorkspaces({ namespace: "prs-workers", root: join(scratch, "workspaces"), home: scratch, runner, repositories: catalog,
		storage: profile.execution.workspaceStorage,
		host: { manage: () => Promise.reject(new Error("This cleanup fixture admits no background work.")) },
		report: outcome => { if ("error" in outcome) throw outcome.error; },
	});
	const slot = "22222222-2222-4222-8222-222222222222";
	const { checkout } = await workspaces.prepare({ slot, repository: "repo", warmSpare: false });
	const roster = createWorkerRoster({ root: defaultRosterRoot(environment, profile.state.namespace("fixers")), catalog, upkeep: { now: () => 0, warn: () => {} } });
	await roster.mutate(() => ({
		entries: [{ slot, sessionId: "reviewer", role: "background", origin: { kind: "user" }, supervisor: null, root: slot, goal: "Review it", workspace: { mode: "isolated", cwd: checkout, repository: "repo", branch: "main" }, createdAt: new Date(clock.now()).toISOString() }],
		result: undefined,
	}));
	const writes = databaseWritesOf(profile, environment);
	let minted = 0;
	const newId = () => String(++minted);
	await configureClone(writes, "reviewer", checkout, monorepo, "l-1", CONNECT, "isolated", clock.now, newId);
	expect(await Bun.file(join(checkout, ".env")).text()).toContain("# tend pantry lease l-1");

	const station = createPrsStation(UNSPLIT, profile, { ...settingsOf(UNSPLIT.name, environment, profile.identity.login, catalog, null, null), leadLadder: "workers", firstLine: null }, { workspacesFor: () => workspaces, now: clock.now, environment, sleep: clock.wait, random: () => 0, checkoutExists: async () => true });
	const tend = { manage: (start: () => { result: Promise<unknown> }) => start().result, sessions: { archive: async () => {}, rename: async () => ({}) } };
	await station.sessionLifecycle!.remove(tend as never, { reason: "archive", session: { id: "reviewer", displayName: "Review it", alive: false } }, { sessions: [] } as never);
	expect(await readFile(join(checkout, ".env"), "utf8").catch(() => "")).not.toContain("# tend pantry lease l-1");

	const runs: Promise<unknown>[] = [];
	const passing = new Proxy({ manage: (start: () => { result: Promise<unknown> }) => { const { result } = start(); runs.push(result); return result } }, { get: (target, key) => key in target ? target[key as keyof typeof target] : new Proxy({}, { get: () => async () => ({}) }) });
	await createProfileWorkers(profile, { namespace: "fixers", environment, idleClones: "leave", finishedPrs: "archive", checksRestedWork: false, now: clock.now, workspacesFor: () => workspaces }).delegation.reconcile(passing as never, { sessions: [] });
	await Promise.all(runs);
	expect(await stat(checkout).then(() => "kept", () => "reclaimed")).toBe("reclaimed");
	expect(await writes.of(checkout)).toMatchObject({ lease: "l-1", isLeased: true });

	const kit = requestTestKit({ stations: ["workers", "pantry"], now: () => new Date(clock.now()).toISOString() });
	const databases = createDatabases({ adapters: DATABASE_ADAPTERS, agentShell: null, commandsOf: () => ({ run: async () => ({ exitCode: 0, stdout: "", stderr: "" }) }), waitMs: DATABASE_WAIT_MS, pantry: "pantry", workers: "workers", holderOf: async () => null, liveHolders: async () => [], finishedHolders: async () => [], monitorHolders: async () => new Set(), ownCheckout: async () => { throw new Error("This fixture prepares no clone of its own."); }, writes, leaseMigrations: leaseMigrationsOf(profile, environment), sleep: clock.wait, now: clock.now, newId, report: () => {} });
	await databases.tick({ requests: kit.handle("workers"), sessions: { send: async () => undefined } } as unknown as WorkerTend, { ...kit.props("workers"), sessions: [] });
	expect(kit.props("pantry").requests.map((request) => request.input)).toEqual([{ holder: "reviewer" }, { holders: [], paused: [], pausedSince: {}, names: {}, idle: [] }]);
	expect(await writes.list()).toEqual([]);
});

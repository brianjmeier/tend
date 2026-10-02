/**
 * A clone moves from Workers to PRs with its session (a babysitter stands in
 * the Worker's own clone), and a PRs lane leases through Workers' tool, so
 * Workers' configure wrote Pantry's keys into the lane's clone. When the lane
 * is archived or retired, PRs' remove hook puts the clone's env back from
 * Workers' record — reading it only — before its clone cleanup decides, so a
 * clean clone is reclaimed; Workers, the record's one writer, gives the lease
 * back and forgets the record on its next pass.
 */

import { afterEach, beforeEach, expect, test } from "bun:test";
import { requestTestKit } from "tend/testing";
import { mkdir, mkdtemp, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { monorepo } from "./lib/database-adapters/monorepo";
import { configureClone, databaseWritesOf } from "./lib/database-writes";
import type { ManagedCommandRunner } from "./lib/managed-command";
import { createManagedWorkspaces } from "./lib/managed-workspaces";
import { createWorkerRoster, defaultRosterRoot } from "./lib/worker-roster";
import { createWorkflowProfile, type WorkflowProfile } from "./lib/workflow-profile";
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings";
import { settingsOf } from "./lib/prs-settings";
import { createPrsStation } from "./station";
import { createDatabases } from "../workers/database";

const CONNECT = { apiUrl: "http://127.0.0.1:55021", dbUrl: "postgresql://postgres:postgres@127.0.0.1:55022/postgres", anonKey: "anon", serviceRoleKey: "service" };
const authored = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };

const saved = { XDG_STATE_HOME: process.env.XDG_STATE_HOME, PRS_REPOSITORY: process.env.PRS_REPOSITORY };
let scratch = "";
beforeEach(async () => {
	scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-prs-pantry-")));
	process.env.XDG_STATE_HOME = join(scratch, "state");
	process.env.PRS_REPOSITORY = "brianjmeier/repo";
});
afterEach(async () => {
	for (const [key, value] of Object.entries(saved)) {
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	}
	await rm(scratch, { recursive: true, force: true });
});

/** Git for real; Docker answers that nothing runs. */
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

test("a PRs lane that leased a database, archived, leaves no Pantry keys and its clean clone is reclaimed; Workers then gives the lease back and drops the record", async () => {
	const seed = join(scratch, "seed");
	await mkdir(seed);
	await writeFile(join(seed, ".gitignore"), ".env\n");
	await sh(seed, "git", "init", "-q", "-b", "main");
	await sh(seed, "git", "add", ".");
	await sh(seed, "git", "commit", "-q", "-m", "init");
	await sh(scratch, "git", "clone", "-q", "--bare", seed, join(scratch, "origin.git"));
	const base = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS);
	const catalog = { repo: { origin: `file://${join(scratch, "origin.git")}`, defaultBranch: "main" } };
	const profile: WorkflowProfile = { ...base, repositories: { default: "repo", allowed: ["repo"], catalog } };
	await mkdir(join(scratch, "workspaces"), { recursive: true, mode: 0o700 });
	const workspaces = createManagedWorkspaces({ namespace: "prs-workers", root: join(scratch, "workspaces"), runner, repositories: catalog });
	const slot = crypto.randomUUID();
	const { checkout } = await workspaces.prepare({ slot, repository: "repo", warmSpare: false });
	const roster = createWorkerRoster({ root: defaultRosterRoot(process.env, profile.state.namespace("prs")), catalog });
	await roster.mutate(() => ({
		entries: [{ slot, sessionId: "reviewer", role: "background", origin: { kind: "user" }, supervisor: null, root: slot, goal: "Review it", workspace: { mode: "isolated", cwd: checkout, repository: "repo", branch: "main" }, createdAt: "2026-10-01T00:00:00.000Z" }],
		result: undefined,
	}));
	const writes = databaseWritesOf(profile);
	await configureClone(writes, "reviewer", checkout, monorepo, "l-1", CONNECT, 0);
	expect(await Bun.file(join(checkout, ".env")).text()).toContain("# tend pantry lease l-1");

	const station = createPrsStation(profile, settingsOf(process.env, profile.identity.login, catalog), { workspacesFor: () => workspaces, now: () => 0, environment: process.env, sleep: async () => {}, random: () => 0 });
	const tend = { manage: (start: () => { result: Promise<unknown> }) => start().result, sessions: { archive: async () => {}, rename: async () => ({}) } };
	await station.sessionLifecycle!.remove(tend as never, { reason: "archive", session: { id: "reviewer", displayName: "Review it", alive: false } }, { sessions: [] } as never);

	expect(await stat(checkout).then(() => "kept", () => "reclaimed")).toBe("reclaimed");
	expect(await writes.of(checkout)).toMatchObject({ lease: "l-1", isLeased: true });

	const kit = requestTestKit({ stations: ["workers", "pantry"] });
	const databases = createDatabases({ pantry: "pantry", workers: "workers", holderOf: async () => null, liveHolders: async () => [], writes });
	await databases.tick({ requests: kit.handle("workers"), sessions: { send: async () => undefined } }, kit.props("workers"));
	expect(kit.props("pantry").requests.map((request) => request.input)).toEqual([{ holder: "reviewer" }, { holders: [] }]);
	expect(await writes.list()).toEqual([]);
});

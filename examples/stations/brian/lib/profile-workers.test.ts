import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Tend } from "tend";

import { passBoundTend } from "../../../../apps/daemon/src/stations/pass-handle";
import { stationIoFixture } from "../testing/station-io";
import type { ManagedCommandHost, ManagedCommandOptions, ManagedCommandRunner } from "./managed-command";
import { createProfileWorkers } from "./profile-workers";
import type { WorkerTend } from "./worker-tend";
import { createWorkflowProfile } from "./workflow-profile";

const GITHUB_ORIGIN = "git@github.com:brianjmeier/tend.git";
const SLOT = "00000000-0000-4000-8000-000000000001";
const authored = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };

let scratch = "";
let localOrigin = "";
beforeEach(async () => {
	scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-profile-workers-")));
	const seed = join(scratch, "seed");
	await mkdir(seed);
	await spawned(["git", "init", "-q", "-b", "main"], seed);
	await writeFile(join(seed, "README.md"), "main\n");
	await spawned(["git", "add", "."], seed);
	await spawned(["git", "commit", "-q", "-m", "main"], seed);
	localOrigin = join(scratch, "origin.git");
	await spawned(["git", "clone", "-q", "--bare", seed, localOrigin], scratch);
});
afterEach(async () => {
	await rm(scratch, { recursive: true, force: true });
});

const spawned = async (argv: readonly string[], cwd: string) => {
	const child = Bun.spawn([...argv], { cwd, env: { ...authored, HOME: scratch, PATH: process.env.PATH }, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
	const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	return { exitCode, stdout, stderr };
};

const githubFromDisk = async (argv: readonly string[], options: ManagedCommandOptions = {}) => {
	const cwd = options.cwd ?? scratch;
	if (argv[1] === "fetch") return { exitCode: 0, stdout: "", stderr: "" };
	if (argv[1] !== "clone") return spawned(argv, cwd);
	const result = await spawned(argv.map((arg) => arg === GITHUB_ORIGIN ? `file://${localOrigin}` : arg), cwd);
	if (result.exitCode !== 0) return result;
	return spawned(["git", "remote", "set-url", "origin", GITHUB_ORIGIN], join(cwd, argv.at(-1)!));
};

const refusalsSettled = () => new Promise<void>((resolve) => setImmediate(resolve));

const world = () => {
	const background: Promise<unknown>[] = [];
	const action = { manage: (start) => {
		const work = start();
		const settled = work.result.finally(() => work.teardown());
		background.push(settled.catch(() => undefined));
		return settled;
	} } as ManagedCommandHost as unknown as Tend;
	const runnerFor = (tend: WorkerTend): ManagedCommandRunner => ({
		run: (argv, options) => (tend as unknown as ManagedCommandHost).manage(() => ({ result: githubFromDisk(argv, options), teardown: () => {} })),
	});
	const profile = createWorkflowProfile({
		machine: "local", program: "opencode", repositories: ["brianjmeier/tend"],
		login: "brianjmeier", gcloudAuth: false, tunnels: false,
	}, stationIoFixture().io);
	const workers = createProfileWorkers(profile, {
		namespace: "workers", environment: { XDG_STATE_HOME: join(scratch, "state"), HOME: scratch },
		idleClones: "leave", finishedPrs: "archive", checksRestedWork: false, now: () => 0, runnerFor,
	});
	const pass = new AbortController();
	const passTend = passBoundTend(action, pass.signal, "workers") as unknown as WorkerTend;
	const settle = async () => { while (background.length > 0) await Promise.all(background.splice(0)); };
	return { workers, action: action as unknown as WorkerTend, pass, passTend, settle };
};

test("a stopped loop pass that first built the isolated clones does not refuse a later action's checkout", async () => {
	const { workers, action, pass, passTend, settle } = world();
	expect(await workers.clones(passTend).list()).toEqual([]);
	pass.abort(new Error("The pass ran past ten minutes."));

	const checkout = await workers.cloneFor(action, SLOT, "tend");

	expect(checkout).toBe(join(workers.clonesRoot, SLOT, "checkout"));
	expect(await workers.clones(action).list()).toEqual([SLOT]);
	await settle();
});

test("a spare warm refused by a stopped pass is warmed again under the next live caller", async () => {
	const { workers, action, pass, passTend, settle } = world();
	const passClones = workers.clones(passTend);
	await passClones.list();
	pass.abort(new Error("The pass ran past ten minutes."));
	await passClones.warm!("tend");
	await refusalsSettled();
	expect((await readdir(workers.clonesRoot)).filter((name) => name.startsWith(".spare-"))).toEqual([]);

	await workers.clones(action).pruneSpares!(1);
	await settle();

	expect((await readdir(workers.clonesRoot)).filter((name) => name.startsWith(".spare-"))).toHaveLength(1);
});

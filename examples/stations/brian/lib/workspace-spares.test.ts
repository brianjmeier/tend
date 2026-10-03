import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ManagedCommandHost, ManagedCommandOptions, ManagedCommandRunner } from "./managed-command";
import { createManagedWorkspaces } from "./managed-workspaces";
import { createWorkspaceStorage, type WorkspaceStorage } from "./workspace-storage";
import type { WorkspaceBackgroundOutcome } from "./workspace-spares";

const authored = { GIT_AUTHOR_NAME: "spares", GIT_AUTHOR_EMAIL: "spares@example.test", GIT_COMMITTER_NAME: "spares", GIT_COMMITTER_EMAIL: "spares@example.test", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };
const deferred = <T>() => Promise.withResolvers<T>();

const lifecycle = () => {
	const owned = new Map<{ result: Promise<unknown>; teardown(): void | Promise<void> }, Promise<unknown>>();
	let retired = false;
	const host: ManagedCommandHost = { manage: (start) => {
		if (retired) return Promise.reject(new Error("The station activation was retired."));
		const work = start();
		let drained: Promise<void> | undefined;
		const teardown = () => drained ??= Promise.resolve(work.teardown());
		const resource = { result: work.result, teardown };
		const settled = work.result.finally(teardown);
		owned.set(resource, settled);
		void settled.then(() => owned.delete(resource), () => owned.delete(resource));
		return settled;
	} };
	return {
		host,
		settle: async () => { while (owned.size > 0) await Promise.allSettled([...owned.values()]); },
		retire: async () => { retired = true; await Promise.all([...owned.keys()].map(work => work.teardown())); },
	};
};

/** A persisted ready spare from a prior activation, inside private repositories.
 *  Process and storage faults use the same ports as the station owner. */
const world = async (withStorage: (storage: WorkspaceStorage) => WorkspaceStorage = storage => storage) => {
	const scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-spare-custody-")));
	const environment = { ...authored, HOME: scratch, PATH: process.env.PATH };
	const run = async (argv: readonly string[], options: ManagedCommandOptions = {}) => {
		const child = Bun.spawn([...argv], { cwd: options.cwd, env: environment, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
		const exited = child.exited;
		const stdout = new Response(child.stdout).text();
		const stderr = new Response(child.stderr).text();
		const reaped = Promise.allSettled([exited, stdout, stderr]).then(() => undefined);
		options.onReaped?.(reaped);
		const cancel = () => child.kill();
		options.signal?.addEventListener("abort", cancel, { once: true });
		try {
			const [exitCode, out, err] = await Promise.all([exited, stdout, stderr]);
			return { exitCode, stdout: out, stderr: err };
		} finally { options.signal?.removeEventListener("abort", cancel); }
	};
	const git = async (cwd: string, ...args: string[]) => {
		const result = await run(["git", ...args], { cwd });
		if (result.exitCode !== 0) throw new Error(result.stderr);
		return result.stdout.trim();
	};
	const seed = join(scratch, "seed");
	await mkdir(seed);
	await git(seed, "init", "-q", "-b", "main");
	await writeFile(join(seed, "README.md"), "first\n");
	await git(seed, "add", ".");
	await git(seed, "commit", "-q", "-m", "first");
	const original = await git(seed, "rev-parse", "HEAD");
	await git(seed, "checkout", "-q", "-b", "feature");
	await writeFile(join(seed, "feature.md"), "feature\n");
	await git(seed, "add", ".");
	await git(seed, "commit", "-q", "-m", "feature");
	await git(seed, "checkout", "-q", "main");
	const origin = join(scratch, "origin.git");
	await git(scratch, "clone", "-q", "--bare", seed, origin);
	const root = join(scratch, "root");
	await mkdir(root, { mode: 0o700 });
	const stand = join(root, `.spare-tend-${createHash("sha256").update("main").digest("hex").slice(0, 16)}`);
	await mkdir(stand, { mode: 0o700 });
	await git(stand, "clone", "-q", "--depth", "1", "--branch", "main", `file://${origin}`, "checkout");
	await chmod(join(stand, "checkout"), 0o700);

	const owner = lifecycle();
	const outcomes: WorkspaceBackgroundOutcome[] = [];
	let intercept: ManagedCommandRunner["run"] | undefined;
	let ids = 0;
	const runner: ManagedCommandRunner = { run: (argv, options) => intercept === undefined ? run(argv, options) : intercept(argv, options) };
	const options = {
		namespace: "workers", root, home: scratch, runner, repositories: {
			tend: { origin: `file://${origin}`, defaultBranch: "main" },
			other: { origin: `file://${origin}`, defaultBranch: "feature" },
		},
		storage: withStorage(createWorkspaceStorage(() => `id-${++ids}`)), host: owner.host,
		report: (outcome: typeof outcomes[number]) => { outcomes.push(outcome); },
	};
	const workspaces = createManagedWorkspaces(options);
	const slot = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
	const prepare = (n = 1, branch = "main") => workspaces.prepare({ slot: slot(n), repository: "tend", branch, spareBranch: "main" });
	const advanceMain = async () => {
		await writeFile(join(seed, "upstream.md"), "latest\n");
		await git(seed, "add", ".");
		await git(seed, "commit", "-q", "-m", "next");
		await git(seed, "push", "-q", "origin", "main").catch(async () => { await git(seed, "remote", "add", "origin", origin); await git(seed, "push", "-q", "origin", "main"); });
		return git(seed, "rev-parse", "HEAD");
	};
	const gate = () => {
		const started = deferred<void>();
		const release = deferred<void>();
		return { started, release };
	};
	return {
		root, stand, original, git, run, workspaces, prepare, advanceMain, owner, outcomes, gate,
		intercept: (value: ManagedCommandRunner["run"]) => { intercept = value; },
		[Symbol.asyncDispose]: async () => { await owner.retire(); await owner.settle(); await rm(scratch, { recursive: true, force: true }); },
	};
};

describe("managed workspace spare custody", () => {
	test("a warm's subprocess still holds its cwd when a claim publishes the previous generation; nothing can write into the Worker", async () => {
		await using f = await world();
		await f.advanceMain();
		const held = f.gate();
		let late: Bun.Subprocess<"pipe", "pipe", "pipe"> | undefined;
		let reaped = Promise.resolve();
		let armed = true;
		f.intercept(async (argv, options = {}) => {
			const result = await f.run(argv, options);
			if (armed && (argv[1] === "clone" || argv[1] === "fetch")) {
				armed = false;
				const marker = argv[1] === "clone" ? "checkout/late-mutation.txt" : "late-mutation.txt";
				late = Bun.spawn([process.execPath, "-e", `console.log("started"); await Bun.stdin.stream().getReader().read(); await Bun.write(${JSON.stringify(marker)}, "warm");`], { cwd: options.cwd, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
				const reader = late.stdout.getReader();
				await reader.read();
				const cancel = () => late!.kill();
				options.signal?.addEventListener("abort", cancel, { once: true });
				reaped = Promise.all([late.exited, reader.read(), new Response(late.stderr).text()]).then(([exitCode, _tail, stderr]) => {
					reader.releaseLock();
					options.signal?.removeEventListener("abort", cancel);
					if (exitCode !== 0 && !options.signal?.aborted) throw new Error(`Late-write fixture failed: ${stderr}`);
				});
				options.onReaped?.(reaped);
				held.started.resolve();
			}
			return result;
		});
		await f.workspaces.warm!("tend");
		await held.started.promise;
		const prepared = await f.prepare();
		const second = await f.prepare(2);
		await f.git(prepared.checkout, "checkout", "-q", "-b", "worker");
		await writeFile(join(prepared.checkout, "draft.md"), "my work\n");
		const headWhileWarm = await f.git(prepared.checkout, "rev-parse", "HEAD");
		late!.stdin.write("go\n");
		late!.stdin.end();
		await reaped;
		await f.owner.settle();
		expect(headWhileWarm).toBe(f.original);
		expect(await f.git(prepared.checkout, "branch", "--show-current")).toBe("worker");
		expect(await f.git(prepared.checkout, "rev-parse", "HEAD")).toBe(f.original);
		expect(await readFile(join(prepared.checkout, "draft.md"), "utf8")).toBe("my work\n");
		expect(await readdir(prepared.checkout)).not.toContain("late-mutation.txt");
		expect(await readdir(second.checkout)).not.toContain("late-mutation.txt");
	});

	test("background catch-up fetches refs only, even when the Worker is pristine or switches branch while fetch is held", async () => {
		await using f = await world();
		const latest = await f.advanceMain();
		const held = f.gate();
		f.intercept(async (argv, options = {}) => {
			if (argv[1] === "fetch") { held.started.resolve(); await held.release.promise; }
			return f.run(argv, options);
		});
		const prepared = await f.prepare();
		await held.started.promise;
		await f.git(prepared.checkout, "checkout", "-q", "-b", "worker");
		const index = await readFile(join(prepared.checkout, ".git", "index"));
		held.release.resolve();
		await f.owner.settle();
		expect(await f.git(prepared.checkout, "branch", "--show-current")).toBe("worker");
		expect(await f.git(prepared.checkout, "rev-parse", "HEAD")).toBe(f.original);
		expect(await f.git(prepared.checkout, "rev-parse", "origin/main")).toBe(latest);
		expect(await readFile(join(prepared.checkout, ".git", "index"))).toEqual(index);
		expect(await readdir(prepared.checkout)).not.toContain("upstream.md");
	});

	test("a pristine claimed checkout also keeps its HEAD and files while origin/main catches up", async () => {
		await using f = await world();
		const latest = await f.advanceMain();
		const prepared = await f.prepare();
		await f.owner.settle();
		expect(await f.git(prepared.checkout, "rev-parse", "HEAD")).toBe(f.original);
		expect(await f.git(prepared.checkout, "rev-parse", "origin/main")).toBe(latest);
		expect(await readdir(prepared.checkout)).not.toContain("upstream.md");
	});

	test("failed background fetch is an owner-visible outcome, not a failed claim", async () => {
		await using f = await world();
		f.intercept((argv, options) => argv[1] === "fetch" ? Promise.resolve({ exitCode: 1, stdout: "", stderr: "origin is offline" }) : f.run(argv, options));
		const prepared = await f.prepare();
		await f.owner.settle();
		expect(prepared.head).toBe(f.original);
		const failure = f.outcomes.find(outcome => outcome.work.kind === "fetch" && outcome.status === "failed");
		expect(failure).toMatchObject({
			work: { kind: "fetch", workspace: { slot: prepared.slot } },
			status: "failed",
			error: expect.objectContaining({ message: expect.stringContaining("origin is offline") }),
		});
	});

	test("a private warm fails without moving or changing the last ready spare", async () => {
		await using f = await world();
		f.intercept((argv) => Promise.resolve({ exitCode: 1, stdout: "", stderr: `${argv[1]} could not reach origin` }));
		await f.workspaces.warm!("tend");
		await f.owner.settle();
		expect(await f.git(join(f.stand, "checkout"), "rev-parse", "HEAD")).toBe(f.original);
		expect(f.outcomes.some(outcome => outcome.work.kind === "warm" && outcome.status === "failed")).toBe(true);
	});

	test("primary warm failure, failed reaping and cleanup failure all reach the owner; no failed generation is published", async () => {
		await using f = await world(storage => ({
			...storage,
			remove: async path => {
				await storage.remove(path);
				throw new Error("temporary cleanup failed");
			},
		}));
		f.intercept(async (_argv, options = {}) => {
			options.onReaped?.(Promise.reject(new Error("process reaping failed")));
			return { exitCode: 1, stdout: "", stderr: "origin is offline" };
		});
		await f.workspaces.warm!("tend");
		await f.owner.settle();
		const failure = f.outcomes.find(outcome => outcome.work.kind === "warm" && outcome.status === "failed");
		const messages = (error: unknown): string[] => error instanceof AggregateError ? error.errors.flatMap(messages) : [String(error)];
		const error = failure && "error" in failure ? failure.error : undefined;
		expect(messages(error)).toEqual([
			expect.stringContaining("origin is offline"),
			expect.stringContaining("process reaping failed"),
			expect.stringContaining("temporary cleanup failed"),
		]);
		expect(await f.git(join(f.stand, "checkout"), "rev-parse", "HEAD")).toBe(f.original);
	});

	test("retirement aborts a warm before publication, joins its reaping, and reports cancellation", async () => {
		await using f = await world();
		await f.advanceMain();
		const held = f.gate();
		f.intercept(async (argv, options = {}) => {
			const result = await f.run(argv, options);
			options.onReaped?.(held.release.promise);
			held.started.resolve();
			return result;
		});
		await f.workspaces.warm!("tend");
		await held.started.promise;
		let retired = false;
		const retiring = f.owner.retire().then(() => { retired = true; });
		expect(retired).toBe(false);
		expect(await f.git(join(f.stand, "checkout"), "rev-parse", "HEAD")).toBe(f.original);
		held.release.resolve();
		await retiring;
		await f.owner.settle();
		expect(await f.git(join(f.stand, "checkout"), "rev-parse", "HEAD")).toBe(f.original);
		expect((await readdir(f.root)).filter(name => name.endsWith(".tmp"))).toEqual([]);
		expect(f.outcomes.some(outcome => outcome.status === "cancelled")).toBe(true);
	});

	test("a queued private warm replenishes the ready spare and two claims never receive the same checkout", async () => {
		await using f = await world();
		const latest = await f.advanceMain();
		const held = f.gate();
		let first = true;
		f.intercept(async (argv, options) => {
			if (first && (argv[1] === "clone" || argv[1] === "fetch")) { first = false; held.started.resolve(); await held.release.promise; }
			return f.run(argv, options);
		});
		await f.workspaces.warm!("tend");
		await held.started.promise;
		const claimed = await f.prepare(1);
		const queued = f.workspaces.warm!("tend");
		held.release.resolve();
		await queued;
		await f.owner.settle();
		const [one, two] = await Promise.all([f.prepare(2), f.prepare(3)]);
		expect(new Set([claimed.checkout, one.checkout, two.checkout]).size).toBe(3);
		await writeFile(join(one.checkout, "only-one.md"), "one\n");
		expect(await readdir(two.checkout)).not.toContain("only-one.md");
		expect(one.head).toBe(latest);
		expect(two.head).toBe(latest);
		await f.owner.settle();
	});

	test("a different repository/branch does not report the existing spare as its own ready generation", async () => {
		await using f = await world();
		await f.workspaces.warm!("other");
		await f.owner.settle();
		expect(f.outcomes).toContainEqual({ work: { kind: "warm", repository: "other", branch: "feature" }, status: "skipped" });
		const prepared = await f.prepare();
		await f.owner.settle();
		expect(prepared.head).toBe(f.original);
	});

	test("a feature checkout seeded from main's spare is prepared privately before transfer", async () => {
		await using f = await world();
		const prepared = await f.prepare(1, "feature");
		await f.owner.settle();
		expect(await f.git(prepared.checkout, "branch", "--show-current")).toBe("feature");
		expect(await f.git(prepared.checkout, "rev-parse", "HEAD")).toBe(await f.git(prepared.checkout, "rev-parse", "origin/feature"));
	});
});

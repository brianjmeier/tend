import { afterAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { chmod, cp, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ManagedCommandHost, ManagedCommandOptions, ManagedCommandRunner } from "./managed-command";
import { createManagedWorkspaces } from "./managed-workspaces";
import { createWorkspaceStorage, type WorkspaceStorage } from "./workspace-storage";
import type { WorkspaceBackgroundOutcome } from "./workspace-spares";

const authored = { GIT_AUTHOR_NAME: "spares", GIT_AUTHOR_EMAIL: "spares@example.test", GIT_COMMITTER_NAME: "spares", GIT_COMMITTER_EMAIL: "spares@example.test", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };
const deferred = <T>() => Promise.withResolvers<T>();
const failuresOf = (error: unknown): unknown[] => error instanceof AggregateError ? error.errors.flatMap(failuresOf) : [error];
const messagesOf = (error: unknown): string[] => failuresOf(error).map(String);
const isWarmPromotion = (from: string, to: string): boolean => from.includes("/.spare-id-") && to.includes("/.spare-tend-");
type SpareContents = "ready" | "absent" | "wrong-origin" | "missing-origin" | "missing-checkout" | "missing-git" | "invalid-git" | "missing-head" | "unowned-checkout" | "aliased-checkout";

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

const runIn = (scratch: string) => async (argv: readonly string[], options: ManagedCommandOptions = {}) => {
	const environment = { ...authored, HOME: scratch, PATH: process.env.PATH };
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

const gitIn = (run: ReturnType<typeof runIn>) => async (cwd: string, ...args: string[]) => {
	const result = await run(["git", ...args], { cwd });
	if (result.exitCode !== 0) throw new Error(result.stderr);
	return result.stdout.trim();
};

const STAND = `.spare-tend-${createHash("sha256").update("main").digest("hex").slice(0, 16)}`;

const prepared = async (): Promise<{ scratch: string; original: string }> => {
	const scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-spare-template-")));
	const git = gitIn(runIn(scratch));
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
	const stand = join(scratch, "root", STAND);
	await mkdir(stand, { recursive: true, mode: 0o700 });
	await git(stand, "clone", "-q", "--depth", "1", "--branch", "main", `file://${origin}`, "checkout");
	return { scratch, original };
};

let template: Promise<{ scratch: string; original: string }> | null = null;
afterAll(async () => { if (template !== null) await rm((await template).scratch, { recursive: true, force: true }); });

const copied = async (from: string, to: string, paths: readonly string[]) => {
	await cp(from, to, { recursive: true, verbatimSymlinks: true });
	for (const path of paths) await writeFile(path, (await readFile(path, "utf8")).replaceAll(from, to));
};

const world = async (withStorage: (storage: WorkspaceStorage) => WorkspaceStorage = storage => storage, spare: SpareContents = "ready") => {
	template ??= prepared();
	const { scratch: from, original } = await template;
	const scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-spare-custody-")));
	const run = runIn(scratch);
	const git = gitIn(run);
	const seed = join(scratch, "seed");
	const origin = join(scratch, "origin.git");
	const root = join(scratch, "root");
	const stand = join(root, STAND);
	await copied(from, scratch, [join(origin, "config"), join(stand, "checkout", ".git", "config")]);
	for (const directory of [root, stand, join(stand, "checkout")]) await chmod(directory, 0o700);
	if (spare === "absent") await rm(stand, { recursive: true });
	if (spare === "wrong-origin") await git(join(stand, "checkout"), "remote", "set-url", "origin", `file://${join(scratch, "different-origin.git")}`);
	if (spare === "missing-origin") await git(join(stand, "checkout"), "remote", "remove", "origin");
	if (spare === "missing-checkout") await rm(join(stand, "checkout"), { recursive: true });
	if (spare === "missing-head") await git(join(stand, "checkout"), "update-ref", "-d", "refs/heads/main");
	if (spare === "missing-git" || spare === "invalid-git") {
		await rm(join(stand, "checkout", ".git"), { recursive: true });
		if (spare === "invalid-git") await mkdir(join(stand, "checkout", ".git"));
	}
	if (spare === "unowned-checkout") await chmod(join(stand, "checkout"), 0o755);
	if (spare === "aliased-checkout") {
		await rm(join(stand, "checkout"), { recursive: true });
		await chmod(seed, 0o700);
		await symlink(seed, join(stand, "checkout"));
	}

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
		storage: withStorage(createWorkspaceStorage(() => `id-${++ids}`, () => 0)), host: owner.host,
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
		root, stand, seed, original, git, run, workspaces, prepare, advanceMain, owner, outcomes, gate,
		originOffline: () => rename(origin, `${origin}.offline`),
		retainedHeads: async () => Promise.all((await readdir(root)).filter(name => name.endsWith(".tmp")).map(name => git(join(root, name, "checkout"), "rev-parse", "HEAD"))),
		intercept: (value: ManagedCommandRunner["run"]) => { intercept = value; },
		[Symbol.asyncDispose]: async () => { await owner.retire(); await owner.settle(); await rm(scratch, { recursive: true, force: true }); },
	};
};

describe("managed workspace spare custody", () => {
	for (const previous of ["ready", "absent"] as const) {
		test(`retirement during the publication rename keeps ${previous === "ready" ? "the previous spare" : "the spare absent"} and never claims the cancelled generation`, async () => {
			const entered = deferred<void>();
			const release = deferred<void>();
			await using f = await world(storage => ({
				...storage,
				move: async (from, to) => {
					await storage.move(from, to);
					if (isWarmPromotion(from, to)) { entered.resolve(); await release.promise; }
				},
			}), previous);
			const latest = await f.advanceMain();
			await f.workspaces.warm!("tend");
			await entered.promise;
			const retiring = f.owner.retire();
			release.resolve();
			await retiring;
			await f.owner.settle();
			expect(f.outcomes).toContainEqual(expect.objectContaining({ work: { kind: "warm", repository: "tend", branch: "main" }, status: "cancelled" }));
			if (previous === "ready") {
				expect(await f.git(join(f.stand, "checkout"), "rev-parse", "HEAD")).toBe(f.original);
			} else {
				expect(await readdir(f.root)).not.toContain(f.stand.split("/").at(-1)!);
			}
			expect(await f.retainedHeads()).toEqual([]);
			const prepared = await f.prepare();
			expect(prepared.head).toBe(previous === "ready" ? f.original : latest);
		});
	}

	for (const compensation of ["detach", "restore", "custody"] as const) {
		test(`failed ${compensation} after cancelled publication preserves the primary error and recoverable generations, and refuses later claims`, async () => {
			const entered = deferred<void>();
			const release = deferred<void>();
			const failure = new Error(`${compensation} failed`);
			let promoted = false;
			await using f = await world(storage => ({
				...storage,
				standingAt: async path => {
					if (compensation === "custody" && promoted && path.includes("/.spare-tend-")) throw failure;
					return storage.standingAt(path);
				},
				move: async (from, to) => {
					if (promoted && compensation === "detach" && from.includes("/.spare-tend-")) throw failure;
					if (promoted && compensation === "restore" && from.includes("/.spare-retired-") && to.includes("/.spare-tend-")) throw failure;
					await storage.move(from, to);
					if (isWarmPromotion(from, to)) { promoted = true; entered.resolve(); await release.promise; }
				},
			}));
			const latest = await f.advanceMain();
			await f.workspaces.warm!("tend");
			await entered.promise;
			const retiring = f.owner.retire();
			release.resolve();
			await retiring;
			await f.owner.settle();
			const outcome = f.outcomes.find(outcome => outcome.status === "cancelled");
			const error = outcome && "error" in outcome ? outcome.error : undefined;
			expect(messagesOf(error)[0]).toContain("cancelled");
			expect(failuresOf(error)).toContain(failure);
			if (compensation === "restore") {
				expect((await f.retainedHeads()).sort()).toEqual([f.original, latest].sort());
			} else {
				expect(await f.git(join(f.stand, "checkout"), "rev-parse", "HEAD")).toBe(latest);
				expect(await f.retainedHeads()).toEqual([f.original]);
			}
			await expect(f.prepare()).rejects.toThrow("retained");
		});
	}

	for (const contents of ["wrong-origin", "missing-origin", "missing-checkout", "missing-git", "invalid-git", "missing-head"] as const) {
		test(`a safely owned ${contents} spare is cleaned and the same prepare returns a fresh checkout`, async () => {
			await using f = await world(storage => storage, contents);
			const latest = await f.advanceMain();
			const prepared = await f.prepare();
			expect(prepared.created).toBe(true);
			expect(prepared.head).toBe(latest);
			expect(await readFile(join(prepared.checkout, "upstream.md"), "utf8")).toBe("latest\n");
			await f.owner.settle();
			expect(await f.retainedHeads()).toEqual([]);
			expect(f.outcomes).toContainEqual({ work: { kind: "claim", repository: "tend", branch: "main", slot: prepared.slot }, status: "skipped" });
		});
	}

	test("a cache miss is not reported or returned while detached-candidate cleanup is still held", async () => {
		const entered = deferred<void>();
		const release = deferred<void>();
		await using f = await world(storage => ({
			...storage,
			remove: async path => {
				const candidate = await storage.standingAt(path);
				await storage.remove(path);
				if (candidate !== undefined) { entered.resolve(); await release.promise; }
			},
		}), "wrong-origin");
		const preparing = f.prepare();
		await entered.promise;
		try {
			expect(f.outcomes).toEqual([]);
			expect(await f.workspaces.list()).toEqual([]);
		} finally { release.resolve(); }
		const prepared = await preparing;
		expect(prepared.head).toBe(f.original);
		expect(f.outcomes).toContainEqual({ work: { kind: "claim", repository: "tend", branch: "main", slot: prepared.slot }, status: "skipped" });
	});

	for (const refusal of ["fatal: could not read config: Permission denied", "fatal: git was cancelled", "fatal: descriptor transport failed"] as const) {
		test(`a probe's non-content refusal stays fatal: ${refusal}`, async () => {
			await using f = await world();
			f.intercept((argv, options) => argv[1] === "remote" ? Promise.resolve({ exitCode: 128, stdout: "", stderr: refusal }) : f.run(argv, options));
			await expect(f.prepare()).rejects.toThrow(refusal);
			expect(await f.workspaces.list()).toEqual([]);
			expect(f.outcomes).toEqual([]);
		});
	}

	test("a rejected probe process stays fatal without being classified as unusable cache contents", async () => {
		await using f = await world();
		const failed = new Error("probe process failed to start");
		f.intercept((argv, options) => argv[1] === "remote" ? Promise.reject(failed) : f.run(argv, options));
		const [result] = await Promise.allSettled([f.prepare()]);
		expect(result.status).toBe("rejected");
		expect(result.status === "rejected" ? result.reason : undefined).toBe(failed);
		expect(await f.workspaces.list()).toEqual([]);
		expect(f.outcomes).toEqual([]);
	});

	test("an ambiguous claim publication stays visible and the already standing checkout can be recovered", async () => {
		const failure = new Error("claim publication acknowledgement failed");
		await using f = await world(storage => ({
			...storage,
			move: async (from, to) => {
				await storage.move(from, to);
				if (!to.split("/").at(-1)!.startsWith(".")) throw failure;
			},
		}));
		const [result] = await Promise.allSettled([f.prepare()]);
		expect(result.status).toBe("rejected");
		expect(result.status === "rejected" ? result.reason : undefined).toBe(failure);
		expect(f.outcomes).toEqual([]);
		const recovered = await f.prepare();
		expect(recovered.created).toBe(false);
		expect(recovered.head).toBe(f.original);
	});

	test("a valid ready spare can be claimed while origin is offline", async () => {
		await using f = await world();
		await f.originOffline();
		const prepared = await f.prepare();
		expect(prepared.created).toBe(true);
		expect(prepared.head).toBe(f.original);
		await f.owner.settle();
	});

	test("an unusable spare with failed cleanup keeps both errors visible instead of cloning or reporting a miss", async () => {
		const cleanup = new Error("detached candidate cleanup failed");
		await using f = await world(storage => ({
			...storage,
			remove: async path => {
				if (await storage.standingAt(path) !== undefined) throw cleanup;
				await storage.remove(path);
			},
		}), "wrong-origin");
		const [result] = await Promise.allSettled([f.prepare()]);
		expect(result.status).toBe("rejected");
		const error = result.status === "rejected" ? result.reason : undefined;
		expect(messagesOf(error)[0]).toContain("wrong origin");
		expect(failuresOf(error)).toContain(cleanup);
		expect(await f.workspaces.list()).toEqual([]);
		expect(await f.retainedHeads()).toEqual([f.original]);
		expect(f.outcomes).toEqual([]);
	});

	test("failed spare probe reaping stays fatal even when the candidate has the wrong origin", async () => {
		await using f = await world(storage => storage, "wrong-origin");
		const reaping = new Error("spare probe reaping failed");
		f.intercept(async (argv, options = {}) => {
			const result = await f.run(argv, options);
			if (argv[1] === "remote") options.onReaped?.(Promise.reject(reaping));
			return result;
		});
		const [result] = await Promise.allSettled([f.prepare()]);
		expect(result.status).toBe("rejected");
		expect(failuresOf(result.status === "rejected" ? result.reason : undefined)).toContain(reaping);
		expect(await f.workspaces.list()).toEqual([]);
		expect(f.outcomes).toEqual([]);
	});

	for (const contents of ["unowned-checkout", "aliased-checkout"] as const) {
		test(`a spare's ${contents} remains a visible ownership failure, not a cache miss`, async () => {
			await using f = await world(storage => storage, contents);
			await expect(f.prepare()).rejects.toThrow("not owned state");
			expect(await f.workspaces.list()).toEqual([]);
			expect(f.outcomes).toEqual([]);
			expect(await readFile(join(f.seed, "README.md"), "utf8")).toBe("first\n");
		});
	}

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

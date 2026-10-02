/**
 * A claimed spare is handed over at once and catches up behind the Worker:
 * the claim of the spare's own branch never fetches, the catch-up
 * fast-forwards only a checkout nobody touched, and every checkout proves
 * disposable afterwards — the fetches write the remote-tracking ref, so
 * nothing looks like local work to the cleanup's rev-list.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ManagedCommandOptions } from "./managed-command";
import type { ManagedRoot } from "./workspace-checkout";
import { claimSpare, trimSpares, warmSpare } from "./workspace-spares";

const shell = async (argv: readonly string[], cwd: string, env: Readonly<Record<string, string>> = {}): Promise<string> => {
	const child = Bun.spawn([...argv], { cwd, env: { ...process.env, ...env }, stdout: "pipe", stderr: "pipe" });
	const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	if (exitCode !== 0) throw new Error(`${argv.join(" ")} failed: ${stderr}`);
	return stdout;
};

const authored = { GIT_AUTHOR_NAME: "spares", GIT_AUTHOR_EMAIL: "spares@example.test", GIT_COMMITTER_NAME: "spares", GIT_COMMITTER_EMAIL: "spares@example.test" };

const isSpareStand = (name: string): boolean => name.startsWith(".spare-");

/** Git run for real, with every fetch held until the test lets fetches through. */
const heldFetches = (root: ManagedRoot) => {
	const fetches: string[] = [];
	let release = (): void => {};
	const released = new Promise<void>((resolve) => {
		release = resolve;
	});
	let started = (): void => {};
	const firstFetch = new Promise<void>((resolve) => {
		started = resolve;
	});
	const held: ManagedRoot = {
		...root,
		git: async (argv, options) => {
			if (argv[0] === "fetch") {
				fetches.push(argv.join(" "));
				started();
				await released;
			}
			return root.git(argv, options);
		},
	};
	return { root: held, fetches, release, firstFetch };
};

describe("spares", () => {
	let scratch = "";
	let origin = "";
	let upstream = "";
	let root: ManagedRoot;
	let slots = 0;
	let advances = 0;

	const headOf = async (checkout: string, ref = "HEAD"): Promise<string> => (await shell(["git", "rev-parse", ref], checkout)).trim();
	const commitTo = async (checkout: string, file: string): Promise<string> => {
		await writeFile(join(checkout, file), `${file}\n`);
		await shell(["git", "add", "."], checkout);
		await shell(["git", "commit", "-q", "-m", file], checkout, authored);
		return headOf(checkout);
	};
	const advanceMain = async (): Promise<string> => {
		advances += 1;
		const head = await commitTo(upstream, `next-${advances}.md`);
		await shell(["git", "push", "-q", "origin", "main"], upstream);
		return head;
	};
	const nextSlot = (branch: string) => {
		slots += 1;
		const slot = `slot-${slots}`;
		return { expected: { version: 1 as const, slot, repository: "tend" as const, origin, branch }, destination: join(root.path, slot) };
	};

	beforeAll(async () => {
		scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-spares-")));
		origin = join(scratch, "origin.git");
		const seed = join(scratch, "seed");
		await mkdir(seed);
		await shell(["git", "init", "-q", "-b", "main"], seed);
		await commitTo(seed, "README.md");
		await shell(["git", "checkout", "-q", "-b", "feature"], seed);
		await commitTo(seed, "feature.md");
		await shell(["git", "clone", "-q", "--bare", seed, origin], scratch);
		upstream = join(scratch, "upstream");
		await shell(["git", "clone", "-q", "-b", "main", origin, upstream], scratch);
		const path = join(scratch, "root");
		await mkdir(path, { mode: 0o700 });
		root = {
			path,
			configured: path,
			git: (argv: readonly string[], options: ManagedCommandOptions) => shell(["git", ...argv], options.cwd ?? path),
		};
	});

	beforeEach(async () => {
		await trimSpares(root, 0);
	});

	afterAll(async () => {
		await rm(scratch, { recursive: true, force: true });
	});

	test("a spare of main claimed for a feature branch reaches the feature head and owes no local commits", async () => {
		await warmSpare(root, "tend", origin, "main");
		const { expected, destination } = nextSlot("feature");
		const claimed = await claimSpare(root, expected, destination, "main");
		expect(claimed).toBeDefined();
		const checkout = join(destination, "checkout");
		expect((await shell(["git", "rev-parse", "--abbrev-ref", "HEAD"], checkout)).trim()).toBe("feature");
		expect(await headOf(checkout, "refs/remotes/origin/feature")).toBe(await headOf(checkout));
		const local = await shell(["git", "rev-list", "--max-count=1", "--all", "--reflog", "HEAD", "--not", "--remotes=origin"], checkout);
		expect(local.trim()).toBe("");
	});

	test("a claim takes the spare as it stands while a warm is still fetching into it, then catches up an untouched checkout", async () => {
		await warmSpare(root, "tend", origin, "main");
		const stood = await headOf(join(root.path, (await readdir(root.path)).find(isSpareStand)!, "checkout"));
		const latest = await advanceMain();
		const held = heldFetches(root);
		const warm = warmSpare(held.root, "tend", origin, "main");
		await held.firstFetch;

		const { expected, destination } = nextSlot("main");
		const claimed = await claimSpare(held.root, expected, destination, "main");
		expect(claimed?.prepared.head).toBe(stood);
		expect(held.fetches).toHaveLength(1);

		held.release();
		await warm;
		await claimed!.caughtUp;
		const checkout = join(destination, "checkout");
		expect(await headOf(checkout)).toBe(latest);
		const local = await shell(["git", "rev-list", "--max-count=1", "--all", "HEAD", "--not", "--remotes=origin"], checkout);
		expect(local.trim()).toBe("");
	});

	test("the catch-up leaves a Worker's commit where it is, with the fetched head ready to pull", async () => {
		await warmSpare(root, "tend", origin, "main");
		const latest = await advanceMain();
		const held = heldFetches(root);
		const { expected, destination } = nextSlot("main");
		const claimed = await claimSpare(held.root, expected, destination, "main");
		const checkout = join(destination, "checkout");
		await held.firstFetch;
		const worked = await commitTo(checkout, "worker.md");

		held.release();
		await claimed!.caughtUp;
		expect(await headOf(checkout)).toBe(worked);
		expect(await headOf(checkout, "refs/remotes/origin/main")).toBe(latest);
	});

	test("the catch-up leaves a Worker's uncommitted edit and its head alone", async () => {
		await warmSpare(root, "tend", origin, "main");
		await advanceMain();
		const held = heldFetches(root);
		const { expected, destination } = nextSlot("main");
		const claimed = await claimSpare(held.root, expected, destination, "main");
		const checkout = join(destination, "checkout");
		await held.firstFetch;
		await writeFile(join(checkout, "draft.md"), "draft\n");

		held.release();
		await claimed!.caughtUp;
		expect(await headOf(checkout)).toBe(claimed!.prepared.head);
		expect((await readdir(checkout)).includes("draft.md")).toBe(true);
	});

	test("a warm brings a standing spare forward, and a warm asked for mid-warm stands a spare back up after a claim", async () => {
		await warmSpare(root, "tend", origin, "main");
		const latest = await advanceMain();
		await warmSpare(root, "tend", origin, "main");
		const stand = (await readdir(root.path)).find(isSpareStand)!;
		expect(await headOf(join(root.path, stand, "checkout"))).toBe(latest);

		const held = heldFetches(root);
		const warm = warmSpare(held.root, "tend", origin, "main");
		await held.firstFetch;
		const { expected, destination } = nextSlot("main");
		const claimed = await claimSpare(held.root, expected, destination, "main");
		const again = warmSpare(held.root, "tend", origin, "main");
		held.release();
		await Promise.all([warm, again, claimed!.caughtUp]);
		expect((await readdir(root.path)).filter(isSpareStand)).toEqual([stand]);
	});
});

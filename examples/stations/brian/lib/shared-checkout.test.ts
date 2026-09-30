/**
 * One read-only checkout per repository, kept by the station itself (Q8):
 * the first ask clones it behind the answer, a later one past its age
 * catches it up to the default branch's head, a fresh one runs no git at
 * all, and a failure is logged and waits out the same age — never a crash,
 * never a half checkout left standing.
 */

import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ManagedCommandRunner } from "./managed-command";
import { repositoriesOf } from "./managed-repositories";
import { createSharedCheckouts, STALE_AFTER_MS } from "./shared-checkout";

const garbage: string[] = [];
afterEach(() => {
	for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true });
});

const REPOSITORIES = repositoriesOf(["acme/monorepo"]);

const harness = (behaviour: { failClone?: boolean } = {}) => {
	const state = realpathSync(mkdtempSync(join(tmpdir(), "tend-shared-checkout-")));
	garbage.push(state);
	const root = join(state, "checkouts");
	let clock = Date.parse("2026-09-30T09:00:00Z");
	const ran: { argv: readonly string[]; cwd: string | undefined }[] = [];
	const logged: string[] = [];
	const runner: ManagedCommandRunner = {
		run: async (argv, options) => {
			ran.push({ argv, cwd: options?.cwd });
			if (argv[1] === "clone") {
				const target = argv.at(-1)!;
				mkdirSync(join(target, ".git"), { recursive: true });
				if (behaviour.failClone === true) return { exitCode: 128, stdout: "", stderr: "Permission denied (publickey)." };
			}
			return { exitCode: 0, stdout: "", stderr: "" };
		},
	};
	const checkouts = createSharedCheckouts({ root, runner: () => runner, repositories: REPOSITORIES, now: () => clock, log: (line) => logged.push(line) });
	return { checkouts, root, ran, logged, pass: (ms: number) => { clock += ms; } };
};

test("the first ask answers none at once and clones the default branch behind it; once cloned, the path is the answer", async () => {
	const h = harness();
	expect(await h.checkouts.ready("monorepo")).toBeNull();
	await h.checkouts.settled();
	expect(h.ran).toHaveLength(1);
	expect(h.ran[0]!.argv).toEqual(["git", "clone", "--single-branch", "--no-tags", "--filter=blob:none", "--branch", "main", "git@github.com:acme/monorepo.git", join(h.root, ".monorepo.tmp")]);
	expect(await h.checkouts.ready("monorepo")).toBe(join(h.root, "monorepo"));
	expect(readdirSync(h.root)).toEqual(["monorepo"]);
});

test("a checkout asked for again within its age runs no git; past its age it is fetched and reset to the default branch's head in place", async () => {
	const h = harness();
	await h.checkouts.ready("monorepo");
	await h.checkouts.settled();
	h.pass(STALE_AFTER_MS - 1);
	await h.checkouts.ready("monorepo");
	await h.checkouts.settled();
	expect(h.ran).toHaveLength(1);
	h.pass(1);
	expect(await h.checkouts.ready("monorepo")).toBe(join(h.root, "monorepo"));
	await h.checkouts.settled();
	expect(h.ran.slice(1)).toEqual([
		{ argv: ["git", "fetch", "--no-tags", "origin", "main"], cwd: join(h.root, "monorepo") },
		{ argv: ["git", "reset", "--hard", "FETCH_HEAD"], cwd: join(h.root, "monorepo") },
	]);
});

test("asks that overlap share one clone", async () => {
	const h = harness();
	await Promise.all([h.checkouts.ready("monorepo"), h.checkouts.ready("monorepo"), h.checkouts.ready("monorepo")]);
	await h.checkouts.settled();
	expect(h.ran).toHaveLength(1);
});

test("warming keeps a standing checkout caught up and never clones one that is missing", async () => {
	const h = harness();
	await h.checkouts.warm("monorepo");
	await h.checkouts.settled();
	expect(h.ran).toEqual([]);
	await h.checkouts.ready("monorepo");
	await h.checkouts.settled();
	h.pass(STALE_AFTER_MS);
	await h.checkouts.warm("monorepo");
	await h.checkouts.settled();
	expect(h.ran.map((run) => run.argv[1])).toEqual(["clone", "fetch", "reset"]);
});

test("a clone that fails is logged, leaves nothing half-made behind, and is tried again only once its age has passed", async () => {
	const h = harness({ failClone: true });
	expect(await h.checkouts.ready("monorepo")).toBeNull();
	await h.checkouts.settled();
	expect(h.logged).toEqual(["[shared-checkout] Cloning monorepo failed: git exited with status 128. Permission denied (publickey)."]);
	expect(existsSync(join(h.root, "monorepo"))).toBe(false);
	expect(readdirSync(h.root)).toEqual([]);
	expect(await h.checkouts.ready("monorepo")).toBeNull();
	await h.checkouts.settled();
	expect(h.ran).toHaveLength(1);
	h.pass(STALE_AFTER_MS);
	await h.checkouts.ready("monorepo");
	await h.checkouts.settled();
	expect(h.ran).toHaveLength(2);
});

test("a repository the catalog does not manage is refused by name", async () => {
	const h = harness();
	await expect(h.checkouts.ready("elsewhere")).rejects.toThrow("No shared checkout of elsewhere: it is not a managed repository.");
});

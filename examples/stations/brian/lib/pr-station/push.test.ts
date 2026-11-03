import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { pushPrepared } from "./push";

let scratch = "";
beforeEach(async () => { scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-prs-push-"))); });
afterEach(async () => { await rm(scratch, { recursive: true, force: true }); });

const authored = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
const run = async (argv: readonly string[]): Promise<string> => {
	const child = Bun.spawn([...argv], { cwd: scratch, env: { ...process.env, ...authored }, stdout: "pipe", stderr: "pipe" });
	const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	if (code !== 0) throw new Error(stderr.trim() || `${argv.join(" ")} failed`);
	return stdout;
};
const git = (cwd: string, ...args: string[]) => run(["git", "-C", cwd, ...args]);

const world = async () => {
	const seed = join(scratch, "seed");
	const origin = join(scratch, "origin.git");
	const clone = join(scratch, "clone");
	await run(["git", "init", "-q", "-b", "main", seed]);
	await writeFile(join(seed, "a.ts"), "one\n");
	await git(seed, "add", ".");
	await git(seed, "commit", "-q", "-m", "one");
	await git(seed, "checkout", "-q", "-b", "brian/the-1");
	await run(["git", "clone", "-q", "--bare", seed, origin]);
	await run(["git", "clone", "-q", "-b", "brian/the-1", origin, clone]);
	const remoteHead = (await git(clone, "rev-parse", "HEAD")).trim();
	await writeFile(join(clone, "a.ts"), "two\n");
	await git(clone, "commit", "-q", "-am", "two");
	const local = (await git(clone, "rev-parse", "HEAD")).trim();
	const branchOnOrigin = async () => (await git(origin, "rev-parse", "refs/heads/brian/the-1")).trim();
	return { clone, origin, remoteHead, local, branchOnOrigin };
};

test("the prepared commit is pushed from the fixer's clone onto its branch", async () => {
	const w = await world();
	await pushPrepared(run, { checkout: w.clone, local: w.local, branch: "brian/the-1", remoteHead: w.remoteHead });
	expect(await w.branchOnOrigin()).toBe(w.local);
});

test("a clone with uncommitted changes is refused, and nothing is pushed", async () => {
	const w = await world();
	await writeFile(join(w.clone, "a.ts"), "three\n");
	await expect(pushPrepared(run, { checkout: w.clone, local: w.local, branch: "brian/the-1", remoteHead: w.remoteHead })).rejects.toThrow("uncommitted changes");
	expect(await w.branchOnOrigin()).toBe(w.remoteHead);
});

test("a clone no longer at the prepared commit is refused, and nothing is pushed", async () => {
	const w = await world();
	await writeFile(join(w.clone, "a.ts"), "three\n");
	await git(w.clone, "commit", "-q", "-am", "three");
	await expect(pushPrepared(run, { checkout: w.clone, local: w.local, branch: "brian/the-1", remoteHead: w.remoteHead })).rejects.toThrow("no longer at the prepared commit");
	expect(await w.branchOnOrigin()).toBe(w.remoteHead);
});

test("a branch that moved on GitHub since the hold is refused by the lease, and stays where it went", async () => {
	const w = await world();
	const other = join(scratch, "other");
	await run(["git", "clone", "-q", "-b", "brian/the-1", w.origin, other]);
	await writeFile(join(other, "b.ts"), "theirs\n");
	await git(other, "add", ".");
	await git(other, "commit", "-q", "-m", "theirs");
	await git(other, "push", "-q", "origin", "brian/the-1");
	const moved = (await git(other, "rev-parse", "HEAD")).trim();
	await expect(pushPrepared(run, { checkout: w.clone, local: w.local, branch: "brian/the-1", remoteHead: w.remoteHead })).rejects.toThrow();
	expect(await w.branchOnOrigin()).toBe(moved);
});

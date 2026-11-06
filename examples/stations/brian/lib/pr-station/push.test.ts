import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { PushFailed, PushRefused, pushPrepared, type Prepared } from "./push";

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
const exists = (path: string) => stat(path).then(() => true, () => false);

const world = async () => {
	const seed = join(scratch, "seed");
	const origin = join(scratch, "origin.git");
	const clone = join(scratch, "clone");
	await run(["git", "init", "-q", "-b", "main", seed]);
	await writeFile(join(seed, "a.ts"), "one\n");
	await git(seed, "add", ".");
	await git(seed, "commit", "-q", "-m", "one");
	const baseHead = (await git(seed, "rev-parse", "HEAD")).trim();
	await git(seed, "checkout", "-q", "-b", "brian/the-1");
	await writeFile(join(seed, "b.ts"), "branch\n");
	await git(seed, "add", ".");
	await git(seed, "commit", "-q", "-m", "branch");
	await run(["git", "clone", "-q", "--bare", seed, origin]);
	await run(["git", "clone", "-q", "-b", "brian/the-1", origin, clone]);
	const remoteHead = (await git(clone, "rev-parse", "HEAD")).trim();
	await writeFile(join(clone, "a.ts"), "two\n");
	await git(clone, "commit", "-q", "-am", "two");
	const local = (await git(clone, "rev-parse", "HEAD")).trim();
	const branchOnOrigin = async () => (await git(origin, "rev-parse", "refs/heads/brian/the-1")).trim();
	const prepared = (over: Partial<Prepared> = {}): Prepared => ({ checkout: clone, local, branch: "brian/the-1", remoteHead, remote: origin, rebases: false, baseHead, ...over });
	return { clone, origin, remoteHead, local, branchOnOrigin, prepared };
};

test("the prepared commit is pushed from the fixer's clone onto its branch", async () => {
	const w = await world();
	await pushPrepared(run, w.prepared());
	expect(await w.branchOnOrigin()).toBe(w.local);
});

test("a clone with uncommitted changes is refused, and nothing is pushed", async () => {
	const w = await world();
	await writeFile(join(w.clone, "a.ts"), "three\n");
	await expect(pushPrepared(run, w.prepared())).rejects.toThrow("uncommitted changes");
	expect(await w.branchOnOrigin()).toBe(w.remoteHead);
});

test("a clone no longer at the prepared commit is refused, and nothing is pushed", async () => {
	const w = await world();
	await writeFile(join(w.clone, "a.ts"), "three\n");
	await git(w.clone, "commit", "-q", "-am", "three");
	await expect(pushPrepared(run, w.prepared())).rejects.toThrow("no longer at the prepared commit");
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
	await expect(pushPrepared(run, w.prepared())).rejects.toThrow();
	expect(await w.branchOnOrigin()).toBe(moved);
});

test("the clone's own hooks, fsmonitor and push URL do not run or redirect the station's push", async () => {
	const w = await world();
	const ran = join(scratch, "ran");
	const decoy = join(scratch, "decoy.git");
	await run(["git", "init", "-q", "--bare", decoy]);
	const script = async (path: string, marker: string) => {
		await writeFile(path, `#!/bin/sh\ntouch "${join(ran, marker)}"\nexit 0\n`);
		await chmod(path, 0o755);
	};
	await mkdir(ran);
	await script(join(w.clone, ".git", "hooks", "pre-push"), "pre-push");
	await script(join(w.clone, ".git", "hooks", "reference-transaction"), "reference-transaction");
	await mkdir(join(scratch, "hooks"));
	await script(join(scratch, "hooks", "pre-push"), "hooks-path");
	await script(join(scratch, "fsmonitor"), "fsmonitor");
	await git(w.clone, "config", "core.fsmonitor", join(scratch, "fsmonitor"));
	await git(w.clone, "config", "core.hooksPath", join(scratch, "hooks"));
	await git(w.clone, "config", "remote.origin.pushurl", decoy);
	await pushPrepared(run, w.prepared());
	expect(await w.branchOnOrigin()).toBe(w.local);
	for (const marker of ["pre-push", "reference-transaction", "hooks-path", "fsmonitor"]) expect({ marker, ran: await exists(join(ran, marker)) }).toEqual({ marker, ran: false });
	expect((await git(decoy, "for-each-ref")).trim()).toBe("");
});

test("outside a rebase, a commit that does not build on the branch's head is refused; in a rebase it is pushed", async () => {
	const w = await world();
	await git(w.clone, "checkout", "-q", "--orphan", "elsewhere");
	await writeFile(join(w.clone, "a.ts"), "unrelated\n");
	await git(w.clone, "add", ".");
	await git(w.clone, "commit", "-q", "-m", "unrelated");
	const unrelated = (await git(w.clone, "rev-parse", "HEAD")).trim();
	await expect(pushPrepared(run, w.prepared({ local: unrelated }))).rejects.toThrow("does not build on");
	expect(await w.branchOnOrigin()).toBe(w.remoteHead);
	await pushPrepared(run, w.prepared({ local: unrelated, rebases: true }));
	expect(await w.branchOnOrigin()).toBe(unrelated);
});

test("a git push that exits 128 fails as the station's push, carrying git's fatal line", async () => {
	const w = await world();
	const noCredentials = (argv: readonly string[]) => argv.includes("push")
		? Promise.reject(new Error("env exited with status 128. /nix/store/abc-gh/bin/.gh-wrapped: not found\nfatal: could not read Username for 'https://github.com': No such device or address"))
		: run(argv);
	const failure = await pushPrepared(noCredentials, w.prepared()).catch((error: unknown) => error);
	expect(failure).toBeInstanceOf(PushFailed);
	expect((failure as Error).message).toContain("fatal: could not read Username for 'https://github.com'");
	expect((failure as Error).message).not.toContain("/nix/store");
	expect(await w.branchOnOrigin()).toBe(w.remoteHead);
});

test("a refusal before the push is the fixer's, not a failed push", async () => {
	const w = await world();
	await writeFile(join(w.clone, "a.ts"), "three\n");
	const failure = await pushPrepared(run, w.prepared()).catch((error: unknown) => error);
	expect(failure).toBeInstanceOf(PushRefused);
	expect(failure).not.toBeInstanceOf(PushFailed);
});

const mainMoves = async (origin: string, file: string): Promise<string> => {
	const upstream = await mkdtemp(join(scratch, "upstream-"));
	await run(["git", "clone", "-q", "-b", "main", origin, upstream]);
	await writeFile(join(upstream, file), `${file}\n`);
	await git(upstream, "add", ".");
	await git(upstream, "commit", "-q", "-m", file);
	await git(upstream, "push", "-q", "origin", "main");
	return (await git(upstream, "rev-parse", "HEAD")).trim();
};
const rebasedOntoMain = async () => {
	const w = await world();
	const baseHead = await mainMoves(w.origin, "m.ts");
	await git(w.clone, "fetch", "-q", "origin", "main");
	await git(w.clone, "rebase", "-q", "FETCH_HEAD");
	const local = (await git(w.clone, "rev-parse", "HEAD")).trim();
	return { ...w, baseHead, local, prepared: (over: Partial<Prepared> = {}) => w.prepared({ local, baseHead, ...over }) };
};

test("outside a rebase round, a commit rebased onto the base's current head is pushed with the lease, as a rebase onto the base", async () => {
	const w = await rebasedOntoMain();
	expect(await pushPrepared(run, w.prepared())).toBe("base");
	expect(await w.branchOnOrigin()).toBe(w.local);
});

test("a commit built on the head is pushed onto the head", async () => {
	const w = await world();
	expect(await pushPrepared(run, w.prepared())).toBe("head");
});

test("a commit on neither the head nor the base is refused as the fixer's to redo, and nothing is pushed", async () => {
	const w = await world();
	await git(w.clone, "checkout", "-q", "--orphan", "elsewhere");
	await writeFile(join(w.clone, "a.ts"), "unrelated\n");
	await git(w.clone, "add", ".");
	await git(w.clone, "commit", "-q", "-m", "unrelated");
	const unrelated = (await git(w.clone, "rev-parse", "HEAD")).trim();
	const refused = await pushPrepared(run, w.prepared({ local: unrelated })).then(() => null, (error: unknown) => error);
	expect(refused).toBeInstanceOf(PushRefused);
	expect(String(refused)).toContain("does not build on the branch's head");
	expect(await w.branchOnOrigin()).toBe(w.remoteHead);
});

test("a base that moved after the rebase is fetched into the clone, and the stale rebase is refused", async () => {
	const w = await rebasedOntoMain();
	const movedAgain = await mainMoves(w.origin, "n.ts");
	await expect(pushPrepared(run, w.prepared({ baseHead: movedAgain }))).rejects.toBeInstanceOf(PushRefused);
	expect(await git(w.clone, "cat-file", "-t", movedAgain)).toBe("commit\n");
	expect(await w.branchOnOrigin()).toBe(w.remoteHead);
});

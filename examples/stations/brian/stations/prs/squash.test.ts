import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { squashBranch } from "./squash";

let scratch = "";
beforeEach(async () => { scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-prs-squash-"))); });
afterEach(async () => { await rm(scratch, { recursive: true, force: true }); });

const authored = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
const run = async (argv: readonly string[]): Promise<string> => {
	const child = Bun.spawn([...argv], { cwd: scratch, env: { ...process.env, ...authored }, stdout: "pipe", stderr: "pipe" });
	const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	if (code !== 0) throw new Error(stderr.trim() || `${argv.join(" ")} failed`);
	return stdout;
};
const git = (cwd: string, ...args: string[]) => run(["git", "-C", cwd, ...args]);
const commit = async (cwd: string, file: string, text: string, message: string) => {
	await writeFile(join(cwd, file), text);
	await git(cwd, "add", ".");
	await git(cwd, "commit", "-q", "-m", message);
};

const BRANCH = "me/the-1";
const target = { branch: BRANCH, base: "main", title: "EXAMPLE-1 keep work visible", body: "Keeps the work on the board.\n\nCloses EXAMPLE-1." };

const world = async (theirs: { file: string; text: string }) => {
	const seed = join(scratch, "seed");
	const origin = join(scratch, "origin.git");
	const station = join(scratch, "station");
	await run(["git", "init", "-q", "-b", "main", seed]);
	await commit(seed, "a.ts", "one\n", "one");
	await git(seed, "checkout", "-q", "-b", BRANCH);
	await commit(seed, "b.ts", "two\n", "two\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>");
	await commit(seed, "b.ts", "two, fixed\n", "fix two\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>\nCo-Authored-By: A Teammate <teammate@example.com>");
	await git(seed, "checkout", "-q", "main");
	await commit(seed, theirs.file, theirs.text, "main moved");
	await run(["git", "clone", "-q", "--bare", seed, origin]);
	await run(["git", "clone", "-q", origin, station]);
	const onOrigin = async (ref: string) => (await git(origin, "rev-parse", ref)).trim();
	return { origin, station, onOrigin };
};

test("the branch is squashed to one commit carrying the PR's title and body and every co-author, rebased onto its base, and force-pushed", async () => {
	const w = await world({ file: "c.ts", text: "theirs\n" });
	const squashed = await squashBranch({ local: run, remote: run }, w.station, 1, target);
	const head = await w.onOrigin(`refs/heads/${BRANCH}`);
	expect(squashed).toEqual({ kind: "squashed", head });
	expect(await w.onOrigin(`${head}^`)).toBe(await w.onOrigin("refs/heads/main"));
	expect((await git(w.origin, "log", "-1", "--format=%B", head)).trim()).toBe("EXAMPLE-1 keep work visible (#1)\n\nKeeps the work on the board.\n\nCloses EXAMPLE-1.\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>\nCo-Authored-By: A Teammate <teammate@example.com>");
	expect(await git(w.origin, "show", `${head}:b.ts`)).toBe("two, fixed\n");
	expect(await git(w.origin, "show", `${head}:c.ts`)).toBe("theirs\n");
});

test("a rebase that conflicts answers conflict, pushes nothing, and leaves the clone ready for the next squash", async () => {
	const w = await world({ file: "b.ts", text: "theirs\n" });
	const before = await w.onOrigin(`refs/heads/${BRANCH}`);
	expect(await squashBranch({ local: run, remote: run }, w.station, 1, target)).toEqual({ kind: "conflict" });
	expect(await w.onOrigin(`refs/heads/${BRANCH}`)).toBe(before);
	expect((await git(w.station, "status", "--porcelain")).trim()).toBe("");
	await writeFile(join(w.station, "b.ts"), "left behind\n");
	await git(w.station, "fetch", "-q", "origin");
	const elsewhere = join(scratch, "elsewhere");
	await run(["git", "clone", "-q", "-b", "main", w.origin, elsewhere]);
	await git(elsewhere, "revert", "--no-edit", "HEAD");
	await git(elsewhere, "push", "-q", "origin", "main");
	expect(await squashBranch({ local: run, remote: run }, w.station, 1, target)).toMatchObject({ kind: "squashed" });
	expect(await readFile(join(w.station, "b.ts"), "utf8")).toBe("two, fixed\n");
});

test("a branch with nothing on top of its base is refused, and stays where it is", async () => {
	const w = await world({ file: "c.ts", text: "theirs\n" });
	const elsewhere = join(scratch, "elsewhere");
	await run(["git", "clone", "-q", "-b", "main", w.origin, elsewhere]);
	await git(elsewhere, "push", "-q", "--force", "origin", `main:refs/heads/${BRANCH}`);
	const before = await w.onOrigin(`refs/heads/${BRANCH}`);
	await expect(squashBranch({ local: run, remote: run }, w.station, 1, target)).rejects.toThrow("no commits on top of main");
	expect(await w.onOrigin(`refs/heads/${BRANCH}`)).toBe(before);
});

const fresh = async () => {
	const seed = join(scratch, "seed");
	const origin = join(scratch, "origin.git");
	const station = join(scratch, "station");
	await run(["git", "init", "-q", "-b", "main", seed]);
	await commit(seed, "a.ts", "top\nmiddle\nbottom\n", "one");
	return { seed, origin, station };
};
const published = async (w: Awaited<ReturnType<typeof fresh>>) => {
	await git(w.seed, "checkout", "-q", "main");
	await run(["git", "clone", "-q", "--bare", w.seed, w.origin]);
	await run(["git", "clone", "-q", w.origin, w.station]);
	return (ref: string) => git(w.origin, "show", ref);
};

test("a branch behind its base, whose base changed the same files since, squashes without undoing the base's changes", async () => {
	const w = await fresh();
	await git(w.seed, "checkout", "-q", "-b", BRANCH);
	await commit(w.seed, "a.ts", "top\nmiddle\nbottom, mine\n", "mine");
	await git(w.seed, "checkout", "-q", "main");
	await commit(w.seed, "a.ts", "top, theirs\nmiddle\nbottom\n", "theirs");
	await commit(w.seed, "d.ts", "theirs too\n", "theirs too");
	const show = await published(w);
	expect(await squashBranch({ local: run, remote: run }, w.station, 1, target)).toMatchObject({ kind: "squashed" });
	expect(await show(`refs/heads/${BRANCH}:a.ts`)).toBe("top, theirs\nmiddle\nbottom, mine\n");
	expect(await show(`refs/heads/${BRANCH}:d.ts`)).toBe("theirs too\n");
	expect(await show(`refs/heads/${BRANCH}^:a.ts`)).toBe(await show("refs/heads/main:a.ts"));
});

test("a migration re-dated across the branch's commits, while its base took the old date, squashes once without a commit-by-commit conflict", async () => {
	const w = await fresh();
	await git(w.seed, "checkout", "-q", "-b", BRANCH);
	await commit(w.seed, "20261001_add.sql", "create table mine;\n", "add migration");
	await git(w.seed, "mv", "20261001_add.sql", "20261003_add.sql");
	await git(w.seed, "commit", "-q", "-m", "re-date migration");
	await commit(w.seed, "20261003_add.sql", "create table mine (id int);\n", "fix migration");
	await git(w.seed, "checkout", "-q", "main");
	await commit(w.seed, "20261001_add.sql", "create table theirs;\n", "their migration");
	const show = await published(w);
	expect(await squashBranch({ local: run, remote: run }, w.station, 1, target)).toMatchObject({ kind: "squashed" });
	expect(await show(`refs/heads/${BRANCH}:20261003_add.sql`)).toBe("create table mine (id int);\n");
	expect(await show(`refs/heads/${BRANCH}:20261001_add.sql`)).toBe("create table theirs;\n");
});

test("a branch whose changes its base already took is refused rather than pushed as the base, and stays where it is", async () => {
	const w = await fresh();
	await git(w.seed, "checkout", "-q", "-b", BRANCH);
	await commit(w.seed, "a.ts", "top\nmiddle\nbottom, shared\n", "mine");
	await git(w.seed, "checkout", "-q", "main");
	await commit(w.seed, "a.ts", "top\nmiddle\nbottom, shared\n", "theirs, the same");
	const show = await published(w);
	const before = (await git(w.origin, "rev-parse", `refs/heads/${BRANCH}`)).trim();
	await expect(squashBranch({ local: run, remote: run }, w.station, 1, target)).rejects.toThrow("already on main");
	expect((await git(w.origin, "rev-parse", `refs/heads/${BRANCH}`)).trim()).toBe(before);
	expect(await show(`refs/heads/${BRANCH}:a.ts`)).toBe("top\nmiddle\nbottom, shared\n");
});

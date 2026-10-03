import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, readdir, rmdir, stat, symlink, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { StationProps } from "tend";

import { tendIoOf, writePrsFile, type PrsTend } from "./io";
import { createRateLimitGate } from "./lib/github-budget";
import type { Mailbox } from "./lib/lanes/mailbox";
import type { WorkerDelegation } from "./lib/worker-delegation";
import type { Report } from "./memory";
import { createDatabaseWrites } from "./lib/database-writes";

test("a stack watch replaces a complete owner-only file and never follows an existing file symlink", async () => {
	const dir = await mkdtemp(join(tmpdir(), "tend-prs-watch-"));
	const watch = join(dir, "prs.json.stacks.json");
	const other = join(dir, "other.json");
	try {
		await writePrsFile(other, "outside");
		await symlink(other, watch);
		await writePrsFile(watch, '{"version":1,"watches":{"2":{"parent":1,"branch":"base","merged":false}}}');
		expect(await readFile(other, "utf8")).toBe("outside");
		await writePrsFile(watch, '{"version":1,"watches":{}}');
		expect(await readFile(watch, "utf8")).toBe('{"version":1,"watches":{}}');
		const info = await stat(watch);
		expect(info.isFile()).toBe(true);
		expect(info.mode & 0o777).toBe(0o600);
		expect(info.uid).toBe(process.getuid!());
		expect((await readdir(dir)).sort()).toEqual(["other.json", "prs.json.stacks.json"]);
	} finally {
		await unlink(watch).catch((error: NodeJS.ErrnoException) => { if (error.code !== "ENOENT") throw error; });
		await unlink(other).catch((error: NodeJS.ErrnoException) => { if (error.code !== "ENOENT") throw error; });
		await rmdir(dir);
	}
});

test("a refused replacement leaves the old entry and removes its private stage", async () => {
	const dir = await mkdtemp(join(tmpdir(), "tend-prs-watch-"));
	const occupied = join(dir, "occupied");
	try {
		await mkdir(occupied);
		await expect(writePrsFile(occupied, "new")).rejects.toThrow();
		expect(await readdir(dir)).toEqual(["occupied"]);
	} finally {
		await rmdir(occupied);
		await rmdir(dir);
	}
});

test("a merged PR's worker is retired as any finished session is: archived, its conversation and clone kept there", async () => {
	const asked: string[] = [];
	const tend = { sessions: { archive: async (id: string) => { asked.push(`archive ${id}`); } } } as unknown as PrsTend;
	const delegation = {} as WorkerDelegation;
	const settings = { me: "brian", reviewBot: "coderabbitai", owner: "acme", repo: "repo", workspaceRepo: "monorepo", capacity: 30, statePath: "/state/prs.json" };
	const dir = await mkdtemp(join(tmpdir(), "tend-prs-retire-"));
	try {
		const io = tendIoOf(settings, delegation, {} as Mailbox<Report>, () => ({ tend, ctx: { sessions: [] } as unknown as StationProps }), { now: () => 0, environment: {}, databaseWrites: createDatabaseWrites({ root: dir }), gate: createRateLimitGate({ now: () => 0, random: () => 0 }), githubRunnerOf: () => { throw new Error("no gh here"); } });
		await io.workers.retire({ id: "sess-a", running: false, checkout: "/clones/a", startedAt: 1, lastActiveAt: 1 });
		expect(asked).toEqual(["archive sess-a"]);
	} finally {
		await rmdir(dir);
	}
});

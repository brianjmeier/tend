import { afterEach, describe, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, readdir, realpath, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createManagedWorkspaces } from "./managed-workspaces";
import type { ManagedCommandRunner } from "./managed-command";
import { createWorkspaceStorage } from "./workspace-storage";

const NOW = Date.parse("2026-10-23T12:00:00.000Z");
const MINUTE = 60_000;
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const STAND = ".spare-tend-0123456789abcdef";

const scratches: string[] = [];
afterEach(async () => { for (const scratch of scratches.splice(0)) await rm(scratch, { recursive: true, force: true }); });

const world = async (runner: ManagedCommandRunner = { run: async () => ({ exitCode: 1, stdout: "", stderr: "offline" }) }) => {
	const scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-sweep-")));
	scratches.push(scratch);
	const root = join(scratch, "root");
	await mkdir(root, { mode: 0o700 });
	let ids = 100;
	const workspaces = createManagedWorkspaces({
		namespace: "workers", root, home: scratch, runner,
		repositories: { tend: { origin: "file:///nonexistent/origin.git", defaultBranch: "main" } },
		storage: createWorkspaceStorage(() => uuid(++ids), () => NOW),
		host: { manage: () => Promise.reject(new Error("This sweep fixture admits no background work.")) },
		report: () => {},
	});
	const folder = async (name: string, ageMs: number) => {
		const path = join(root, name);
		await mkdir(join(path, "checkout"), { recursive: true, mode: 0o700 });
		const at = new Date(NOW - ageMs);
		await utimes(path, at, at);
		return path;
	};
	return { root, workspaces, folder, entries: async () => (await readdir(root)).sort() };
};

describe("pruneSpares sweeps abandoned temporary folders", () => {
	test("a 2-hour-old spare generation and an old removal quarantine are removed", async () => {
		const { workspaces, folder, entries } = await world();
		await folder(`.spare-${uuid(1)}.tmp`, 120 * MINUTE);
		await folder(`.${uuid(2)}-remove-${uuid(3)}.tmp`, 180 * MINUTE);
		await folder(`.spare-retired-${uuid(4)}.tmp`, 61 * MINUTE);
		await workspaces.pruneSpares!(1);
		expect(await entries()).toEqual([]);
	});

	test("an old removal quarantine holding read-only git-annex objects is removed", async () => {
		const { workspaces, folder, entries } = await world();
		const quarantine = await folder(`.${uuid(2)}-remove-${uuid(3)}.tmp`, 180 * MINUTE);
		const objects = join(quarantine, "checkout", ".git", "annex", "objects", "ab");
		await mkdir(objects, { recursive: true });
		await writeFile(join(objects, "object"), "annexed");
		await chmod(objects, 0o500);
		await chmod(join(quarantine, "checkout", ".git", "annex", "objects"), 0o500);
		const at = new Date(NOW - 180 * MINUTE);
		await utimes(quarantine, at, at);
		await workspaces.pruneSpares!(1);
		expect(await entries()).toEqual([]);
	});

	test("a temporary folder 5 minutes old is kept", async () => {
		const { workspaces, folder, entries } = await world();
		await folder(`.spare-${uuid(1)}.tmp`, 5 * MINUTE);
		await workspaces.pruneSpares!(1);
		expect(await entries()).toEqual([`.spare-${uuid(1)}.tmp`]);
	});

	test("an old temporary held by an in-flight clone is kept", async () => {
		const cloning = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const { workspaces, root, entries } = await world({
			run: async () => {
				cloning.resolve();
				await release.promise;
				return { exitCode: 1, stdout: "", stderr: "clone failed" };
			},
		});
		const prepared = workspaces.prepare({ slot: uuid(1), repository: "tend", warmSpare: false });
		await cloning.promise;
		const [held] = await entries();
		expect(held).toStartWith(`.${uuid(1)}-`);
		const old = new Date(NOW - 300 * MINUTE);
		await utimes(join(root, held!), old, old);
		await workspaces.pruneSpares!(1);
		expect(await entries()).toEqual([held!]);
		release.resolve();
		await expect(prepared).rejects.toThrow();
		expect(await entries()).toEqual([]);
	});

	test("UUID slots, the spare stand and other names are never touched", async () => {
		const { workspaces, folder, entries } = await world();
		await folder(uuid(1), 900 * MINUTE);
		await folder(STAND, 900 * MINUTE);
		await folder(".spare-not-a-uuid.tmp", 900 * MINUTE);
		await workspaces.pruneSpares!(1);
		expect(await entries()).toEqual([".spare-not-a-uuid.tmp", STAND, uuid(1)].sort());
	});
});

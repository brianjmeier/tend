import { afterEach, describe, expect, test } from "bun:test";
import { lstat, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createStorageDriver, storageOverrideOf, storagePortOf, storageProjectOf, storageProjectsOf } from "./storage";

const directories: string[] = [];
afterEach(async () => {
	await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe("a lease's storage under compose", () => {
	test("the override replaces the file's own ports with one loopback port from the lease's block", () => {
		expect(storageOverrideOf({ compose: "/clones/a/docker-compose.fake-gcs.yml", service: "fake-gcs", port: 4443 }, storagePortOf(3))).toBe(
			"services:\n  \"fake-gcs\":\n    ports: !override\n      - \"127.0.0.1:55399:4443\"\n",
		);
	});

	test("a link a clone left where the override goes is replaced, and what it pointed at is never written", async () => {
		const directory = await mkdtemp(join(tmpdir(), "tend-pantry-storage-"));
		directories.push(directory);
		const workdir = join(directory, "workdir");
		const outside = join(directory, "yours.txt");
		await writeFile(outside, "yours\n");
		await rm(workdir, { recursive: true, force: true });
		await Bun.write(join(workdir, ".keep"), "");
		await symlink(outside, join(workdir, "storage.compose.yml"));
		const ran: string[][] = [];
		const driver = createStorageDriver({ run: async (argv) => { ran.push([...argv]); return { exitCode: 0, stdout: "", stderr: "" }; } });
		await driver.up("pantry-1-gcs", workdir, { compose: "/clones/a/docker-compose.fake-gcs.yml", service: "fake-gcs", port: 4443 }, 55_099);
		expect(await readFile(outside, "utf8")).toBe("yours\n");
		expect((await lstat(join(workdir, "storage.compose.yml"))).isSymbolicLink()).toBe(false);
		expect(await readFile(join(workdir, "storage.compose.yml"), "utf8")).toContain("127.0.0.1:55099:4443");
		expect(ran).toHaveLength(1);
	});

	test("Pantry counts as its own storage only the compose projects it names", () => {
		expect(storageProjectsOf(`${storageProjectOf("abc12345")}\nmonorepo\npantry-abc12345\n${storageProjectOf("abc12345")}\n`)).toEqual(new Set(["pantry-abc12345-gcs"]));
	});
});

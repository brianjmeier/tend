import { afterEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import type { DatabaseWritesStore } from "./database-writes";

const directories: string[] = [];
afterEach(async () => {
	await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

const bundledStores = async (): Promise<{ writer: DatabaseWritesStore; reader: DatabaseWritesStore }> => {
	const directory = await mkdtemp(join(tmpdir(), "tend-database-writes-bundles-"));
	directories.push(directory);
	const builds = await Promise.all(["workers", "fixers"].map((name) => Bun.build({
		entrypoints: [join(import.meta.dir, "database-writes.ts")],
		outdir: join(directory, name),
		target: "bun",
		format: "esm",
		packages: "bundle",
		splitting: false,
		sourcemap: "none",
	})));
	const stores = await Promise.all(builds.map(async (build) => {
		if (!build.success || build.outputs.length === 0) throw new Error("The database record owner could not be bundled.");
		const module: typeof import("./database-writes") = await import(pathToFileURL(build.outputs[0]!.path).href);
		return module.createDatabaseWrites({ root: join(directory, "records") });
	}));
	return { writer: stores[0]!, reader: stores[1]! };
};

test("separately bundled stations cannot overlap changes to the same clone records", async () => {
	const { writer, reader } = await bundledStores();
	const entered = Promise.withResolvers<void>();
	const release = Promise.withResolvers<void>();
	let isWriterActive = false;
	const writing = writer.serial(async () => {
		isWriterActive = true;
		entered.resolve();
		await release.promise;
		isWriterActive = false;
	});
	await entered.promise;
	const overlapping = reader.serial(async () => isWriterActive);
	release.resolve();
	await writing;
	expect(await overlapping).toBe(false);
});

test("a failed transition does not block another bundled station", async () => {
	const { writer, reader } = await bundledStores();
	const entered = Promise.withResolvers<void>();
	const release = Promise.withResolvers<void>();
	const refusal = new Error("The clone could not be configured.");
	const writing = writer.serial(async () => {
		entered.resolve();
		await release.promise;
		throw refusal;
	});
	const failed = writing.catch((error: unknown) => error);
	await entered.promise;
	const reading = reader.serial(async () => "recovered");
	release.resolve();
	expect(await failed).toBe(refusal);
	expect(await reading).toBe("recovered");
});

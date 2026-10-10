import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { saveDurableFile, saveDurableFileSync } from "./durable-file";

const roots: string[] = [];
const freshRoot = (): string => {
	const root = mkdtempSync(join(tmpdir(), "durable-file-"));
	roots.push(root);
	return root;
};
const modeOf = (path: string): number => statSync(path).mode & 0o777;

afterEach(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

test("a saved station state creates its directory and file private, so a private roster can share the directory", async () => {
	const directory = join(freshRoot(), "upkeep");
	await saveDurableFile(join(directory, "upkeep.json"), { reports: [] });
	expect(modeOf(directory)).toBe(0o700);
	expect(modeOf(join(directory, "upkeep.json"))).toBe(0o600);
});

test("the synchronous save is private too", () => {
	const directory = join(freshRoot(), "asks");
	saveDurableFileSync(join(directory, "asks.json"), []);
	expect(modeOf(directory)).toBe(0o700);
	expect(modeOf(join(directory, "asks.json"))).toBe(0o600);
});

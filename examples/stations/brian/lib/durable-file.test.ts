import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { restoringReader, saveDurableFile, saveDurableFileSync, writeDurableText } from "./durable-file";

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

const counted = { decode: (value: unknown): number[] => {
	if (!Array.isArray(value) || !value.every((entry) => typeof entry === "number")) throw new Error("not a list of numbers");
	return value;
}, missing: (): number[] => [] };

test("a record whose file is corrupt is read from the backup its last save left, and the file is restored from it", async () => {
	const path = join(freshRoot(), "lives.json");
	await saveDurableFile(path, [1]);
	await saveDurableFile(path, [1, 2]);
	writeFileSync(path, "{ torn");
	const lines: string[] = [];
	expect(await restoringReader(path, counted, (line) => lines.push(line))()).toEqual([1]);
	expect(JSON.parse(readFileSync(path, "utf8"))).toEqual([1]);
	expect(lines).toHaveLength(1);
	expect(lines[0]).toStartWith(`${path} did not read (`);
	expect(lines[0]).toEndWith(`); restored it from ${path}.bak.`);
});

test("a record whose file and backup are both unreadable starts empty, says so once while they stay that way, and the next save heals it", async () => {
	const path = join(freshRoot(), "hearings.json");
	writeFileSync(path, "{ torn");
	writeFileSync(`${path}.bak`, "\"not a list\"");
	const lines: string[] = [];
	const read = restoringReader(path, counted, (line) => lines.push(line));
	expect(await read()).toEqual([]);
	expect(await read()).toEqual([]);
	expect(lines).toHaveLength(1);
	expect(lines[0]).toStartWith(`${path} and its backup did not read; it starts empty and the next save rewrites it:`);
	await saveDurableFile(path, [3]);
	expect(await read()).toEqual([3]);
	writeFileSync(path, "{ torn again");
	writeFileSync(`${path}.bak`, "{ torn too");
	expect(await read()).toEqual([]);
	expect(lines).toHaveLength(2);
});

test("a missing file is the record's empty value, said nowhere", async () => {
	const lines: string[] = [];
	expect(await restoringReader(join(freshRoot(), "none.json"), counted, (line) => lines.push(line))()).toEqual([]);
	expect(lines).toEqual([]);
});

test("durable text replaces the file whole through a renamed temporary file, private, and leaves no temporary behind", async () => {
	const directory = join(freshRoot(), "backlog");
	const path = join(directory, "backlog.json");
	await writeDurableText(path, "x".repeat(4096));
	const before = statSync(path).ino;
	await writeDurableText(path, "[]");
	expect(readFileSync(path, "utf8")).toBe("[]");
	expect(statSync(path).ino).not.toBe(before);
	expect(modeOf(path)).toBe(0o600);
	expect(readdirSync(directory)).toEqual(["backlog.json"]);
});

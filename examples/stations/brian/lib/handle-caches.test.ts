import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { Glob } from "bun";

const STATIONS = join(import.meta.dir, "..");
const BUILT_FROM_A_HANDLE = /\bhost:\s*tend\b|\b\w*(?:[Rr]unner|[Rr]unnerFor|commands)\(tend\b|\bcreate\w*\([^)]*\btend\b/;

const keptHandles = (path: string, source: string): string[] => {
	const caches = [...source.matchAll(/\bconst (\w+) = new Map\b/g)].map((match) => match[1]!);
	return caches.flatMap((cache) =>
		[...source.matchAll(new RegExp(`\\b${cache}\\.set\\([^,]+,\\s*([^)]+)\\)`, "g"))].flatMap((stored) => {
			const value = stored[1]!.trim();
			const declared = source.lastIndexOf(`const ${value} =`, stored.index);
			const built = declared === -1 ? value : source.slice(declared, stored.index);
			return BUILT_FROM_A_HANDLE.test(built) ? [`${relative(STATIONS, path)}: ${cache} keeps ${value}`] : [];
		}));
};

test("no station cache keeps a value built from a caller's tend handle across calls", async () => {
	const offenders: string[] = [];
	for await (const file of new Glob("{lib,stations}/**/*.ts").scan({ cwd: STATIONS, absolute: true })) {
		if (file.endsWith(".test.ts") || file.includes("/testing/")) continue;
		offenders.push(...keptHandles(file, await readFile(file, "utf8")));
	}
	expect(offenders).toEqual([]);
});

test("the check finds a cache that keeps a service built from a handle", () => {
	const source = "const kept = new Map<string, S>();\nconst of = (tend: T, key: string) => {\n\tconst made = build({ host: tend });\n\tkept.set(key, made);\n\treturn made;\n};";
	expect(keptHandles(join(STATIONS, "lib/example.ts"), source)).toEqual(["lib/example.ts: kept keeps made"]);
});

import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

export type Migrations = Readonly<Record<string, string>>;

const filesIn = (directory: string): Promise<string[]> =>
	readdir(directory, { withFileTypes: true }).then(
		(entries) => entries.filter((entry) => entry.isFile()).map((entry) => entry.name).sort(),
		() => [],
	);

export const migrationsIn = async (supabase: string): Promise<Migrations> => {
	const directory = join(supabase, "migrations");
	const hashed: Record<string, string> = {};
	for (const name of await filesIn(directory)) hashed[name] = createHash("sha256").update(await readFile(join(directory, name))).digest("hex");
	return hashed;
};

export const changedMigrations = (before: Migrations, after: Migrations): string[] =>
	[...new Set([...Object.keys(before), ...Object.keys(after)])].filter((name) => before[name] !== after[name]).sort();

const isMigrations = (value: unknown): value is Migrations =>
	typeof value === "object" && value !== null && !Array.isArray(value) && Object.values(value).every((hash) => typeof hash === "string");

export const migrationsOf = (input: unknown): Migrations | null => {
	const recorded = typeof input === "object" && input !== null ? (input as { migrations?: unknown }).migrations : undefined;
	return isMigrations(recorded) ? recorded : null;
};

const sourceOf = (input: unknown): string | null => {
	const source = typeof input === "object" && input !== null ? (input as { source?: unknown }).source : undefined;
	return typeof source === "string" ? source : null;
};

export const driftOf = async (input: unknown): Promise<string[]> => {
	const recorded = migrationsOf(input);
	const source = sourceOf(input);
	if (recorded === null || source === null) return [];
	return changedMigrations(recorded, await migrationsIn(source));
};

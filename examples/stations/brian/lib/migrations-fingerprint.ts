import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

export type Migrations = Readonly<Record<string, string>>;
export type Drift = { changed: false } | { changed: true; files: readonly string[] };

const UNCHANGED: Drift = { changed: false };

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

export const migrationsDigestOf = (migrations: Migrations): string =>
	createHash("sha256").update(Object.keys(migrations).sort().map((name) => `${name}:${migrations[name]}`).join("\n")).digest("hex");

export const changedMigrations = (before: Migrations, after: Migrations): string[] =>
	[...new Set([...Object.keys(before), ...Object.keys(after)])].filter((name) => before[name] !== after[name]).sort();

export const isMigrations = (value: unknown): value is Migrations =>
	typeof value === "object" && value !== null && !Array.isArray(value) && Object.values(value).every((hash) => typeof hash === "string");

const fieldOf = (input: unknown, key: string): unknown => (typeof input === "object" && input !== null ? (input as Record<string, unknown>)[key] : undefined);

export const migrationsOf = (input: unknown): Migrations | null => {
	const recorded = fieldOf(input, "migrations");
	return isMigrations(recorded) ? recorded : null;
};

export const recordedDigestOf = (input: unknown): string | null => {
	const digest = fieldOf(input, "migrationsDigest");
	return typeof digest === "string" ? digest : null;
};

export const driftOf = async (input: unknown): Promise<Drift> => {
	const source = fieldOf(input, "source");
	const recorded = migrationsOf(input);
	const digest = recordedDigestOf(input);
	if (typeof source !== "string" || (recorded === null && digest === null)) return UNCHANGED;
	const current = await migrationsIn(source);
	if (recorded !== null) {
		const files = changedMigrations(recorded, current);
		return files.length === 0 ? UNCHANGED : { changed: true, files };
	}
	return digest === migrationsDigestOf(current) ? UNCHANGED : { changed: true, files: [] };
};

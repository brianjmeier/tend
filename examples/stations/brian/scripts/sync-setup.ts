import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";

import { assign, discoverTestFiles, formatResults, machineRuntime, runShards, type ShardRuntime } from "../../../../tooling/test-shards";

export type SyncFs = {
	filesUnder(root: string): Promise<readonly string[]>;
	directoriesIn(root: string): Promise<readonly string[]>;
	read(path: string): Promise<Uint8Array>;
	write(path: string, bytes: Uint8Array): Promise<void>;
	remove(path: string): Promise<void>;
	temporary(): Promise<string>;
};

export type SyncExec = (argv: readonly string[], cwd: string) => Promise<{ exitCode: number; output: string }>;

export type SyncResult = { exitCode: number; lines: readonly string[] };

export type StationTests = { runtime: ShardRuntime; files: readonly string[] };

type Change = { path: string; bytes: Uint8Array | null; why: "missing" | "differs from tend main" | "not in tend main" };

const SETUP_OWNED = new Set(["types", "node_modules"]);
const SETTINGS = new Set(["settings.json", "example-settings.ts"]);
const TEST_FILES = ["**/*.test.ts", "**/*.test.tsx", "**/test-dom.ts"];

const sameBytes = (left: Uint8Array, right: Uint8Array): boolean =>
	left.length === right.length && left.every((byte, index) => byte === right[index]);

const mirror = async (fs: SyncFs, from: string, to: string, skip: (path: string, present: ReadonlySet<string>) => boolean): Promise<Change[]> => {
	const wanted = await fs.filesUnder(from);
	const present = new Set(await fs.filesUnder(to));
	const changes: Change[] = [];
	for (const path of wanted) {
		if (skip(path, present)) continue;
		const bytes = await fs.read(join(from, path));
		if (!present.has(path)) changes.push({ path: join(to, path), bytes, why: "missing" });
		else if (!sameBytes(bytes, await fs.read(join(to, path)))) changes.push({ path: join(to, path), bytes, why: "differs from tend main" });
	}
	const kept = new Set(wanted);
	for (const path of present) {
		if (!kept.has(path) && !skip(path, present)) changes.push({ path: join(to, path), bytes: null, why: "not in tend main" });
	}
	return changes;
};

const isSetupOwned = (path: string): boolean => SETUP_OWNED.has(path.split("/")[0]!);

const planOf = async (fs: SyncFs, source: string, stations: string): Promise<Change[]> => {
	const tree = dirname(stations);
	const names = await fs.directoriesIn(join(source, "stations"));
	const changes: Change[] = [];
	for (const name of names) {
		changes.push(...await mirror(fs, join(source, "stations", name), join(stations, name), (path, present) =>
			isSetupOwned(path) || path.split("/")[0] === "lib" || (SETTINGS.has(path) && present.has(path))));
	}
	for (const lib of [...names.map((name) => join(stations, name, "lib")), join(tree, "lib")]) {
		changes.push(...await mirror(fs, join(source, "lib"), lib, isSetupOwned));
	}
	for (const path of (await fs.filesUnder(join(source, "stations"))).filter((path) => !path.includes("/"))) {
		const bytes = await fs.read(join(source, "stations", path));
		const target = join(stations, path);
		const current = await fs.read(target).catch(() => null);
		if (current === null) changes.push({ path: target, bytes, why: "missing" });
		else if (!sameBytes(bytes, current)) changes.push({ path: target, bytes, why: "differs from tend main" });
	}
	return changes.sort((left, right) => left.path.localeCompare(right.path));
};

const apply = async (fs: SyncFs, changes: readonly Change[], rebase: (path: string) => string): Promise<void> => {
	for (const change of changes) {
		if (change.bytes === null) await fs.remove(rebase(change.path));
		else await fs.write(rebase(change.path), change.bytes);
	}
};

const typecheck = async (fs: SyncFs, exec: SyncExec, stations: string, changes: readonly Change[]): Promise<SyncResult | null> => {
	const tree = dirname(stations);
	const stage = await fs.temporary();
	try {
		for (const path of await fs.filesUnder(stations)) await fs.write(join(stage, "contexts", path), await fs.read(join(stations, path)));
		await apply(fs, changes.filter((change) => change.path.startsWith(`${stations}/`)), (path) => join(stage, "contexts", relative(stations, path)));
		const config = { extends: join(tree, "tsconfig.json"), include: ["contexts/**/*.ts", "contexts/**/*.tsx"], exclude: TEST_FILES };
		await fs.write(join(stage, "tsconfig.json"), new TextEncoder().encode(`${JSON.stringify(config, null, 2)}\n`));
		const checked = await exec(["tsc", "--noEmit", "-p", join(stage, "tsconfig.json")], stage);
		if (checked.exitCode === 0) return null;
		const failing = [...new Set([...checked.output.matchAll(/contexts\/([^/]+)\/[^\n]*\(\d+,\d+\): error/g)].map((match) => match[1]!))].sort();
		const subject = failing.length === 0 ? "the synced stations" : failing.join(", ");
		const one = failing.length === 1;
		const needs = one ? "It needs the next install, or must feature-detect what it newly calls" : "They need the next install, or must feature-detect what they newly call";
		return {
			exitCode: 1,
			lines: [`Refused: ${subject} ${one ? "does" : "do"} not type-check against the installed daemon's types in ${join(tree, "types")}. ${needs} and fall back to today's behaviour. Nothing was written.`, ...checked.output.trimEnd().split("\n")],
		};
	} finally {
		await fs.remove(stage);
	}
};

const runStationTests = async ({ runtime, files }: StationTests): Promise<{ passed: boolean; lines: string[] }> => {
	const outcome = await runShards({ ...runtime, targets: ["examples"], files: { examples: files } });
	if (outcome.empty.length > 0) return { passed: false, lines: ["The examples shard found no station tests to run."] };
	const seconds = Math.max(0, ...outcome.results.map((result) => result.seconds));
	const passed = outcome.exitCode === 0;
	return { passed, lines: [...formatResults(outcome.results).split("\n"), `The stations' tests ${passed ? "passed" : "failed"} in ${seconds.toFixed(1)}s.`] };
};

export const syncSetup = async ({ fs, exec, tests, source, stations, check }: { fs: SyncFs; exec: SyncExec; tests: StationTests; source: string; stations: string; check: boolean }): Promise<SyncResult> => {
	const tree = dirname(stations);
	const changes = await planOf(fs, source, stations);
	if (changes.length === 0) return { exitCode: 0, lines: ["The setup's stations match tend main."] };
	if (check) {
		return {
			exitCode: 1,
			lines: [
				...changes.map((change) => `drifted: ${relative(tree, change.path)} (${change.why})`),
				`${changes.length} files drift from tend main; run sync-setup without --check to bring them in step.`,
			],
		};
	}
	const refusedTypes = await typecheck(fs, exec, stations, changes);
	if (refusedTypes !== null) return refusedTypes;
	const tested = await runStationTests(tests);
	if (!tested.passed) {
		return { exitCode: 1, lines: [`Refused: the stations' tests fail in ${source}, and a test that fails its one rerun refuses the sync. Nothing was written.`, ...tested.lines] };
	}
	await apply(fs, changes, (path) => path);
	return {
		exitCode: 0,
		lines: [
			...changes.map((change) => `${change.bytes === null ? "deleted" : "wrote"} ${relative(tree, change.path)}`),
			`${changes.length} files brought in step with tend main.`,
			...tested.lines,
		],
	};
};

const nodeFs: SyncFs = {
	filesUnder: async (root) => {
		const entries = await readdir(root, { recursive: true, withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
			if (error.code === "ENOENT") return [];
			throw error;
		});
		return entries.filter((entry) => entry.isFile()).map((entry) => relative(root, join(entry.parentPath, entry.name))).sort();
	},
	directoriesIn: async (root) => (await readdir(root, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort(),
	read: async (path) => new Uint8Array(await readFile(path)),
	write: async (path, bytes) => {
		await mkdir(dirname(path), { recursive: true });
		await writeFile(path, bytes);
	},
	remove: (path) => rm(path, { recursive: true, force: true }),
	temporary: () => mkdtemp(join(tmpdir(), "tend-sync-setup-")),
};

const execIn = (tendRepo: string, environment: Readonly<Record<string, string | undefined>>): SyncExec => async (argv, cwd) => {
	const child = Bun.spawn([join(tendRepo, "node_modules", ".bin", argv[0]!), ...argv.slice(1)], { cwd, env: environment, stdout: "pipe", stderr: "pipe" });
	const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	return { exitCode, output: `${stdout}${stderr}` };
};

if (import.meta.main) {
	const args = Bun.argv.slice(2);
	const stations = args.find((arg) => !arg.startsWith("--"));
	if (stations === undefined) {
		console.error("Usage: bun scripts/sync-setup.ts <setup stations directory, e.g. ~/dev/ai-sharing/brian-setup/tend/contexts> [--check]");
		process.exit(2);
	}
	const source = resolve(import.meta.dir, "..");
	const tend = resolve(source, "../../..");
	const files = assign(await discoverTestFiles(tend)).targets.examples.filter((file) => file.startsWith(`${relative(tend, source)}/`));
	const tests = { runtime: machineRuntime(tend), files };
	const result = await syncSetup({ fs: nodeFs, exec: execIn(tend, process.env), tests, source, stations: resolve(stations), check: args.includes("--check") });
	for (const line of result.lines) console.log(line);
	process.exit(result.exitCode);
}

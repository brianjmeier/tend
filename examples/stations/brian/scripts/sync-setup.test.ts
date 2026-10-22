import { expect, test } from "bun:test";

import { syncSetup, type SyncExec, type SyncFs } from "./sync-setup";

const SOURCE = "/tend/examples/stations/brian";
const TREE = "/setup/tend";
const STATIONS = `${TREE}/contexts`;
const text = new TextEncoder();
const words = new TextDecoder();

const memoryFs = (seed: Record<string, string>) => {
	const files = new Map<string, Uint8Array>(Object.entries(seed).map(([path, body]) => [path, text.encode(body)]));
	let temporaries = 0;
	const under = (root: string) => [...files.keys()].filter((path) => path.startsWith(`${root}/`)).map((path) => path.slice(root.length + 1)).sort();
	const fs: SyncFs = {
		filesUnder: async (root) => under(root),
		directoriesIn: async (root) => [...new Set(under(root).filter((path) => path.includes("/")).map((path) => path.split("/")[0]!))].sort(),
		read: async (path) => {
			const bytes = files.get(path);
			if (bytes === undefined) throw new Error(`No file ${path}`);
			return bytes;
		},
		write: async (path, bytes) => { files.set(path, bytes); },
		remove: async (path) => {
			for (const key of [...files.keys()]) if (key === path || key.startsWith(`${path}/`)) files.delete(key);
		},
		temporary: async () => `/tmp/stage-${++temporaries}`,
	};
	return { fs, body: (path: string) => files.has(path) ? words.decode(files.get(path)!) : undefined };
};

const passingExec = () => {
	const runs: { argv: readonly string[]; cwd: string }[] = [];
	const exec: SyncExec = async (argv, cwd) => { runs.push({ argv, cwd }); return { exitCode: 0, output: "" }; };
	return { exec, runs };
};

const world = () => memoryFs({
	[`${SOURCE}/lib/ledger.ts`]: "export const ledger = 2;\n",
	[`${SOURCE}/lib/caveman.ts`]: "export const caveman = true;\n",
	[`${SOURCE}/stations/leads.test.ts`]: "leads\n",
	[`${SOURCE}/stations/workers/station.ts`]: "workers v2\n",
	[`${SOURCE}/stations/workers/settings.json`]: "{ \"machine\": \"dev-example\" }\n",
	[`${SOURCE}/stations/upkeep/station.ts`]: "upkeep v2\n",
	[`${SOURCE}/stations/upkeep/example-settings.ts`]: "export const machine = \"dev-example\";\n",
	[`${STATIONS}/leads.test.ts`]: "leads\n",
	[`${STATIONS}/workers/station.ts`]: "workers v2\n",
	[`${STATIONS}/workers/settings.json`]: "{ \"machine\": \"dev-brian\" }\n",
	[`${STATIONS}/workers/stale.ts`]: "a file tend main deleted\n",
	[`${STATIONS}/workers/lib/ledger.ts`]: "export const ledger = 1;\n",
	[`${STATIONS}/workers/lib/caveman.ts`]: "export const caveman = true;\n",
	[`${STATIONS}/workers/types/tend.d.ts`]: "setup types\n",
	[`${STATIONS}/workers/node_modules/x/index.js`]: "installed\n",
	[`${STATIONS}/upkeep/station.ts`]: "upkeep v1\n",
	[`${STATIONS}/upkeep/lib/ledger.ts`]: "export const ledger = 2;\n",
	[`${STATIONS}/upkeep/lib/caveman.ts`]: "export const caveman = true;\n",
	[`${STATIONS}/upkeep/lib/hand-patched.ts`]: "only here\n",
	[`${TREE}/lib/ledger.ts`]: "export const ledger = 2;\n",
	[`${TREE}/lib/caveman.ts`]: "export const caveman = true;\n",
	[`${TREE}/tsconfig.json`]: "{}\n",
	[`${TREE}/types/modules/tend.d.ts`]: "installed daemon types\n",
});

test("--check lists every drifted file and exits non-zero; the setup's own settings, types and node_modules are never drift", async () => {
	const { fs } = world();
	const { exec, runs } = passingExec();
	const checked = await syncSetup({ fs, exec, source: SOURCE, stations: STATIONS, check: true });
	expect(checked.exitCode).toBe(1);
	expect(checked.lines).toEqual([
		"drifted: contexts/upkeep/example-settings.ts (missing)",
		"drifted: contexts/upkeep/lib/hand-patched.ts (not in tend main)",
		"drifted: contexts/upkeep/station.ts (differs from tend main)",
		"drifted: contexts/workers/lib/ledger.ts (differs from tend main)",
		"drifted: contexts/workers/stale.ts (not in tend main)",
		"5 files drift from tend main; run sync-setup without --check to bring them in step.",
	]);
	expect(runs).toEqual([]);
});

test("a write brings every station and lib copy in step, deletes what tend main no longer has, and leaves the setup's own files alone", async () => {
	const { fs, body } = world();
	const { exec, runs } = passingExec();
	const written = await syncSetup({ fs, exec, source: SOURCE, stations: STATIONS, check: false });
	expect(written.exitCode).toBe(0);
	expect(body(`${STATIONS}/workers/lib/ledger.ts`)).toBe("export const ledger = 2;\n");
	expect(body(`${STATIONS}/upkeep/station.ts`)).toBe("upkeep v2\n");
	expect(body(`${STATIONS}/upkeep/example-settings.ts`)).toBe("export const machine = \"dev-example\";\n");
	expect(body(`${STATIONS}/workers/stale.ts`)).toBeUndefined();
	expect(body(`${STATIONS}/upkeep/lib/hand-patched.ts`)).toBeUndefined();
	expect(body(`${STATIONS}/workers/settings.json`)).toBe("{ \"machine\": \"dev-brian\" }\n");
	expect(body(`${STATIONS}/workers/types/tend.d.ts`)).toBe("setup types\n");
	expect(body(`${STATIONS}/workers/node_modules/x/index.js`)).toBe("installed\n");
	expect(runs.map((run) => run.argv[0])).toEqual(["tsc", "bun"]);
	expect((await syncSetup({ fs, exec, source: SOURCE, stations: STATIONS, check: true })).exitCode).toBe(0);
});

test("the type check runs the synced stations against the setup's installed-daemon types, and a station that fails them is refused by name and nothing is written", async () => {
	const { fs, body } = world();
	const runs: { argv: readonly string[]; cwd: string; config?: string; staged?: string }[] = [];
	const exec: SyncExec = async (argv, cwd) => {
		runs.push({ argv, cwd, config: body(`${cwd}/tsconfig.json`), staged: body(`${cwd}/contexts/upkeep/station.ts`) });
		if (argv[0] !== "tsc") return { exitCode: 0, output: "" };
		return { exitCode: 2, output: "../../private/var/folders/T/stage/contexts/upkeep/station.ts(1,10): error TS2305: Module '\"tend\"' has no exported member 'landing'.\n" };
	};
	const refused = await syncSetup({ fs, exec, source: SOURCE, stations: STATIONS, check: false });
	expect(refused.exitCode).toBe(1);
	expect(refused.lines[0]).toBe(`Refused: upkeep does not type-check against the installed daemon's types in ${TREE}/types. It needs the next install, or must feature-detect what it newly calls and fall back to today's behaviour. Nothing was written.`);
	const [typecheck] = runs;
	expect(typecheck!.argv).toEqual(["tsc", "--noEmit", "-p", `${typecheck!.cwd}/tsconfig.json`]);
	expect(JSON.parse(typecheck!.config!)).toMatchObject({ extends: `${TREE}/tsconfig.json`, include: ["contexts/**/*.ts", "contexts/**/*.tsx"] });
	expect(typecheck!.staged).toBe("upkeep v2\n");
	expect(body(`${typecheck!.cwd}/tsconfig.json`)).toBeUndefined();
	expect(body(`${STATIONS}/upkeep/station.ts`)).toBe("upkeep v1\n");
	expect(runs.map((run) => run.argv[0])).toEqual(["tsc"]);
});

test("stations whose tests fail in tend main are refused and nothing is written", async () => {
	const { fs, body } = world();
	const exec: SyncExec = async (argv) => argv[0] === "bun" ? { exitCode: 1, output: "(fail) a Worker lands\n 1 fail\n" } : { exitCode: 0, output: "" };
	const refused = await syncSetup({ fs, exec, source: SOURCE, stations: STATIONS, check: false });
	expect(refused.exitCode).toBe(1);
	expect(refused.lines[0]).toBe(`Refused: the stations' tests fail in ${SOURCE}. Nothing was written.`);
	expect(refused.lines).toContain("(fail) a Worker lands");
	expect(body(`${STATIONS}/upkeep/station.ts`)).toBe("upkeep v1\n");
});

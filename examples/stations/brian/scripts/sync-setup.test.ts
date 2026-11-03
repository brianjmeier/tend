import { expect, test } from "bun:test";

import { testClock } from "../../../../packages/protocol/src/test-clock";
import type { ShardRuntime } from "../../../../tooling/test-shards";
import { fixedSlots } from "../../../../tooling/test-slots";
import { syncSetup, type SyncExec, type SyncFs } from "./sync-setup";

const TEND = "/tend";
const SOURCE = `${TEND}/examples/stations/brian`;
const STATION_TESTS = ["examples/stations/brian/stations/upkeep/landing.test.ts", "examples/stations/brian/stations/fixers/squash.test.ts"];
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

type Scripted = { output: string; exitCode: number };
const passed: Scripted = { output: "\n 2 pass\n 0 fail\nRan 2 tests across 2 files. [1.00s]\n", exitCode: 0 };
const landingFails: Scripted = {
	output: "\nstations/brian/stations/upkeep/landing.test.ts:\n(fail) a Worker lands [5215.93ms]\n 1 pass\n 1 fail\nRan 2 tests across 2 files. [6.00s]\n",
	exitCode: 1,
};

const stationTests = (...attempts: Scripted[]) => {
	const commands: { command: readonly string[]; cwd: string }[] = [];
	const clock = testClock({ startsAt: 0 });
	const stream = (text: string) => new Response(text).body!;
	const runtime: ShardRuntime = {
		root: TEND,
		spawn: ({ command, cwd }) => {
			const { output, exitCode } = attempts[commands.length] ?? passed;
			commands.push({ command, cwd });
			return { stdout: stream(output), stderr: stream(""), exited: Promise.resolve(exitCode), kill: () => {} };
		},
		now: () => clock.now(),
		timers: clock.timers,
		slots: fixedSlots(8),
		timings: { directory: `${TEND}/.cache/test-timings`, read: async () => ({}), promote: async () => {}, discard: async () => {} },
		scratch: { create: async (name) => `/tmp/tend-tests-${name}`, remove: async () => {} },
		stdout: () => {},
		stderr: () => {},
	};
	return { tests: { runtime, files: STATION_TESTS }, commands };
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
	const { tests, commands } = stationTests();
	const checked = await syncSetup({ fs, exec, tests, source: SOURCE, stations: STATIONS, check: true });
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
	expect(commands).toEqual([]);
});

test("a write brings every station and lib copy in step, deletes what tend main no longer has, and leaves the setup's own files alone", async () => {
	const { fs, body } = world();
	const { exec, runs } = passingExec();
	const { tests } = stationTests();
	const written = await syncSetup({ fs, exec, tests, source: SOURCE, stations: STATIONS, check: false });
	expect(written.exitCode).toBe(0);
	expect(body(`${STATIONS}/workers/lib/ledger.ts`)).toBe("export const ledger = 2;\n");
	expect(body(`${STATIONS}/upkeep/station.ts`)).toBe("upkeep v2\n");
	expect(body(`${STATIONS}/upkeep/example-settings.ts`)).toBe("export const machine = \"dev-example\";\n");
	expect(body(`${STATIONS}/workers/stale.ts`)).toBeUndefined();
	expect(body(`${STATIONS}/upkeep/lib/hand-patched.ts`)).toBeUndefined();
	expect(body(`${STATIONS}/workers/settings.json`)).toBe("{ \"machine\": \"dev-brian\" }\n");
	expect(body(`${STATIONS}/workers/types/tend.d.ts`)).toBe("setup types\n");
	expect(body(`${STATIONS}/workers/node_modules/x/index.js`)).toBe("installed\n");
	expect(runs.map((run) => run.argv[0])).toEqual(["tend", "tsc"]);
	expect((await syncSetup({ fs, exec, tests, source: SOURCE, stations: STATIONS, check: true })).exitCode).toBe(0);
});

test("against a daemon that does not report its station types, the type check runs the synced stations against the setup's own types, and a station that fails them is refused by name and nothing is written", async () => {
	const { fs, body } = world();
	const runs: { argv: readonly string[]; cwd: string; config?: string; staged?: string }[] = [];
	const exec: SyncExec = async (argv, cwd) => {
		runs.push({ argv, cwd, config: body(`${cwd}/tsconfig.json`), staged: body(`${cwd}/contexts/upkeep/station.ts`) });
		if (argv[0] !== "tsc") return { exitCode: 0, output: "" };
		return { exitCode: 2, output: "../../private/var/folders/T/stage/contexts/upkeep/station.ts(1,10): error TS2305: Module '\"tend\"' has no exported member 'landing'.\n" };
	};
	const { tests, commands } = stationTests();
	const refused = await syncSetup({ fs, exec, tests, source: SOURCE, stations: STATIONS, check: false });
	expect(commands).toEqual([]);
	expect(refused.exitCode).toBe(1);
	expect(refused.lines[0]).toBe(`Refused: upkeep does not type-check against the installed daemon's types in ${TREE}/types. It needs the next install, or must feature-detect what it newly calls and fall back to today's behaviour. Nothing was written.`);
	const [, typecheck] = runs;
	expect(typecheck!.argv).toEqual(["tsc", "--noEmit", "-p", `${typecheck!.cwd}/tsconfig.json`]);
	expect(JSON.parse(typecheck!.config!)).toMatchObject({ extends: `${TREE}/tsconfig.json`, include: ["contexts/**/*.ts", "contexts/**/*.tsx"] });
	expect(typecheck!.staged).toBe("upkeep v2\n");
	expect(body(`${typecheck!.cwd}/tsconfig.json`)).toBeUndefined();
	expect(body(`${STATIONS}/upkeep/station.ts`)).toBe("upkeep v1\n");
	expect(runs.map((run) => run.argv[0])).toEqual(["tend", "tsc"]);
});

const RUNNING = "0.0.1-alpha.160+0123456789ab";
const CONFIG = "/home/.config/tend";
const daemonTsconfig = {
	compilerOptions: {
		typeRoots: ["./types/vendor"],
		types: ["node", "bun"],
		baseUrl: ".",
		paths: { tend: ["./types/modules/packages/tend/src/index.d.ts"], "@ui/*": ["./ui/*"] },
	},
};

const runningDaemon = (stamp: string) => {
	const { fs, body } = world();
	void fs.write(`${CONFIG}/types/.installed-by`, text.encode(stamp));
	void fs.write(`${CONFIG}/tsconfig.json`, text.encode(JSON.stringify(daemonTsconfig)));
	const runs: { argv: readonly string[]; cwd: string; config?: string }[] = [];
	const exec: SyncExec = async (argv, cwd) => {
		runs.push({ argv, cwd, config: body(`${cwd}/tsconfig.json`) });
		if (argv[0] === "tend") return { exitCode: 0, output: `${JSON.stringify({ directory: `${CONFIG}/types`, tsconfig: `${CONFIG}/tsconfig.json`, build: RUNNING })}\n` };
		return { exitCode: 0, output: "" };
	};
	return { fs, body, exec, runs };
};

test("the type check runs against the running daemon's station types: paths and typeRoots point there, the setup's own ui stays its own", async () => {
	const { fs, exec, runs } = runningDaemon(RUNNING);
	const { tests } = stationTests();
	const written = await syncSetup({ fs, exec, tests, source: SOURCE, stations: STATIONS, check: false });
	expect(written.exitCode).toBe(0);
	expect(runs.map((run) => run.argv)).toEqual([["tend", "call", "stations.types"], expect.arrayContaining(["tsc"])]);
	expect(JSON.parse(runs[1]!.config!)).toMatchObject({
		extends: `${TREE}/tsconfig.json`,
		compilerOptions: {
			typeRoots: [`${CONFIG}/types/vendor`],
			types: ["node", "bun"],
			paths: { tend: [`${CONFIG}/types/modules/packages/tend/src/index.d.ts`], "@ui/*": [`${TREE}/ui/*`] },
		},
	});
	expect(written.lines).toContain(`Type-checked against ${CONFIG}/types, installed by the running daemon ${RUNNING}.`);
});

test("station types the running daemon has not installed for its own build refuse the sync, naming both builds, before anything is checked or written", async () => {
	const { fs, body, exec, runs } = runningDaemon("0.0.1-alpha.129");
	const { tests, commands } = stationTests();
	const refused = await syncSetup({ fs, exec, tests, source: SOURCE, stations: STATIONS, check: false });
	expect(refused).toEqual({
		exitCode: 1,
		lines: [`Refused: the station types in ${CONFIG}/types were installed by 0.0.1-alpha.129, but the running daemon is ${RUNNING}. The daemon installs its own when it starts; its log says why it did not. Nothing was written.`],
	});
	expect(runs.map((run) => run.argv[0])).toEqual(["tend"]);
	expect(commands).toEqual([]);
	expect(body(`${STATIONS}/upkeep/station.ts`)).toBe("upkeep v1\n");
});

test("a daemon that refuses stations.types is checked as before, against the setup's own types, and says so", async () => {
	const { fs } = world();
	const exec: SyncExec = async (argv) => argv[0] === "tend"
		? { exitCode: 1, output: "tend: The Tend session credential cannot reach that procedure.\n" }
		: { exitCode: 0, output: "" };
	const { tests } = stationTests();
	const written = await syncSetup({ fs, exec, tests, source: SOURCE, stations: STATIONS, check: false });
	expect(written.exitCode).toBe(0);
	expect(written.lines).toContain(`The running daemon does not report its station types (tend: The Tend session credential cannot reach that procedure.); type-checked against ${TREE}/types as before.`);
});

test("the stations' tests run as the gate's examples shard: 30s per test, parallel workers, the gate's isolation, kept timings, from examples/", async () => {
	const { fs } = world();
	const { exec } = passingExec();
	const { tests, commands } = stationTests();
	const written = await syncSetup({ fs, exec, tests, source: SOURCE, stations: STATIONS, check: false });
	expect(written.exitCode).toBe(0);
	expect(commands).toHaveLength(1);
	const [run] = commands;
	expect(run!.cwd).toBe(`${TEND}/examples`);
	expect(run!.command).toEqual(expect.arrayContaining([
		"test", "--timeout=30000", "--parallel=8", "--isolate", `--timings=${TEND}/.cache/test-timings/examples.json`, "--update-timings",
		"./stations/brian/stations/upkeep/landing.test.ts", "./stations/brian/stations/fixers/squash.test.ts",
	]));
	expect(written.lines).toContain("The stations' tests passed in 0.0s.");
});

test("a station test that fails and then passes its one rerun lets the sync through, and is named as flaky", async () => {
	const { fs, body } = world();
	const { exec } = passingExec();
	const { tests, commands } = stationTests(landingFails, passed);
	const written = await syncSetup({ fs, exec, tests, source: SOURCE, stations: STATIONS, check: false });
	expect(written.exitCode).toBe(0);
	expect(commands.map(({ command }) => command.at(-1))).toEqual(["./stations/brian/stations/fixers/squash.test.ts", "./stations/brian/stations/upkeep/landing.test.ts"]);
	expect(written.lines).toContain("[examples] flaky, failed and then passed on its one rerun: stations/brian/stations/upkeep/landing.test.ts > a Worker lands");
	expect(body(`${STATIONS}/upkeep/station.ts`)).toBe("upkeep v2\n");
});

test("a station test that fails its rerun too refuses the sync by file and test, and nothing is written", async () => {
	const { fs, body } = world();
	const { exec } = passingExec();
	const { tests, commands } = stationTests(landingFails, landingFails);
	const refused = await syncSetup({ fs, exec, tests, source: SOURCE, stations: STATIONS, check: false });
	expect(commands).toHaveLength(2);
	expect(refused.exitCode).toBe(1);
	expect(refused.lines[0]).toBe(`Refused: the stations' tests fail in ${SOURCE}, and a test that fails its one rerun refuses the sync. Nothing was written.`);
	expect(refused.lines).toContain("[examples] failed: stations/brian/stations/upkeep/landing.test.ts > a Worker lands");
	expect(refused.lines).toContain("The stations' tests failed in 0.0s.");
	expect(body(`${STATIONS}/upkeep/station.ts`)).toBe("upkeep v1\n");
});

test("a write names every path it created, changed or deleted, the root lib included, and the one command that stages exactly those paths", async () => {
	const { fs } = world();
	await fs.write(`${SOURCE}/lib/reviewer-requests.ts`, text.encode("export const requests = [];\n"));
	const { exec } = passingExec();
	const { tests } = stationTests();
	const written = await syncSetup({ fs, exec, tests, source: SOURCE, stations: STATIONS, check: false });
	expect(written.exitCode).toBe(0);
	expect(written.lines).toEqual(expect.arrayContaining([
		"created lib/reviewer-requests.ts",
		"created contexts/upkeep/lib/reviewer-requests.ts",
		"created contexts/workers/lib/reviewer-requests.ts",
		"changed contexts/upkeep/station.ts",
		"deleted contexts/workers/stale.ts",
	]));
	expect(written.lines).toContain(`Stage exactly these with: git -C ${TREE} add -A -- contexts/upkeep contexts/workers lib`);
});

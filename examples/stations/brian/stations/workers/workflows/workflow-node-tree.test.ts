import { afterEach, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { local, type StationConfig } from "tend";
import { claudeCode } from "tend/agents";

import { collectStationTransferSnapshotInProcess } from "../../../../../../apps/daemon/src/stations/station-discovery";
import { shippedTmuxAuthoring, shippedZellijAuthoring, type WorkflowMachineAuthoring } from "../lib/workflow-machine-authoring";
import { MONITOR_ACTIONS, PR_SESSION_ACTIONS } from "../lib/worker-capabilities";
import { writeNodeTree } from "./workflow-node-tree";

const temps: string[] = [];
afterEach(() => { for (const path of temps.splice(0)) rmSync(path, { recursive: true, force: true }); });
const temp = (): string => { const path = mkdtempSync(join(tmpdir(), "tend-node-tree-")); temps.push(path); return path; };
const STARTS_PROCESSES_MS = 30_000;

const SDK = join(import.meta.dir, "../../../../../../packages/tend/src");
const resolvable = (text: string): string => text.replace(/from "tend"/g, `from "${join(SDK, "index.ts")}"`).replace(/from "tend\/terminals"/g, `from "${join(SDK, "terminals.ts")}"`);

const node = { stationId: "wf-1234abcd-build", title: "Build", home: "workers", prs: "my-prs" };

test("a node tree is a station the SDK admits: the orchestrator's machine and terminal with no program of its own, granting Workers' in-node verbs, its monitors among them, to whoever stands in it", async () => {
	const directory = temp();
	const authoring = shippedZellijAuthoring({ host: "local", agent: claudeCode(), agents: [], environmentDirectory: null, runner: null });
	writeNodeTree(directory, node, authoring);
	const source = readFileSync(join(directory, "tend.station.ts"), "utf8");
	writeFileSync(join(directory, "tend.station.ts"), resolvable(source));
	const station = (await import(join(directory, "tend.station.ts"))).default as StationConfig<unknown, unknown>;
	expect([station.id, station.title, station.icon]).toEqual([node.stationId, "Build", "shapes"]);
	expect(station.machine.transport).toBe("local");
	expect(station.machine.terminal.id).toBe("zellij");
	expect(station.machine.agent).toBeUndefined();
	expect(station.loop).toBeUndefined();
	expect(station.actions ?? {}).toEqual({});
	const granted = await station.sessionCapabilities!.forSession({ id: "sess-1", displayName: "w", alive: true } as never, {} as never);
	expect(granted).toEqual([{ resources: ["@action"], operations: [
		"actions.workers.next", "actions.workers.leave", "actions.workers.delegate", "actions.workers.database", "actions.workers.releaseDatabase",
		...MONITOR_ACTIONS.map((verb) => `actions.workers.${verb}`),
		...PR_SESSION_ACTIONS.map((verb) => `actions.my-prs.${verb}`),
	] }]);
	for (const verb of ["addMonitor", "wakeAt", "watchSlack", "listMonitors", "setMonitor", "removeMonitor"]) expect(granted[0]!.operations).toContain(`actions.workers.${verb}`);
	for (const verb of ["leases", "askLease", "releaseLease", "delegateLease", "declineLease"]) expect(granted[0]!.operations).toContain(`actions.my-prs.${verb}`);
});

test("a private authored node transfers its terminal module and transitive source under its own tree", async () => {
	const directory = temp();
	const terminal = `import { owner } from "./owner";\nexport const privateTerminal = () => ({ id: "private-terminal", spawn: () => ({ result: Promise.resolve("owned"), retire: async () => {} }), alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["/bin/false"], env: { OWNER: owner } }) });\n`;
	const authoring: WorkflowMachineAuthoring = {
		machine: () => local({ terminal: { id: "private-terminal", spawn: () => ({ result: Promise.resolve("owned"), retire: async () => {} }), alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["/bin/false"], env: { OWNER: directory } }) } }),
		materializeNodeMachine: (target) => {
			writeFileSync(join(target, "terminal.ts"), terminal);
			writeFileSync(join(target, "owner.ts"), `export const owner = ${JSON.stringify(directory)};\n`);
			return { imports: ['import { local } from "tend";', 'import { privateTerminal } from "./terminal";'], expression: "local({ terminal: privateTerminal() })" };
		},
	};
	writeNodeTree(directory, node, authoring);
	const snapshot = await collectStationTransferSnapshotInProcess(directory);
	expect(snapshot.files.map((file) => file.path)).toEqual(expect.arrayContaining(["tend.station.ts", "terminal.ts", "owner.ts"]));
	writeFileSync(join(directory, "tend.station.ts"), resolvable(readFileSync(join(directory, "tend.station.ts"), "utf8")));
	const station = (await import(join(directory, "tend.station.ts"))).default as StationConfig<unknown, unknown>;
	expect(station.machine.terminal.attach("owned")).toEqual(authoring.machine(false).terminal.attach("owned"));
});

test("a runtime-only custom runner is refused instead of silently replaced by the shipped terminal", () => {
	expect(() => shippedZellijAuthoring({ host: "local", agent: claudeCode(), agents: [], environmentDirectory: null,
		runner: { run: async () => ({ exitCode: 0, stdout: "", stderr: "" }) },
	})).toThrow("custom terminal runner needs transferable authored source");
});

test("a shipped tmux node retains the owner's remote host and terminal constructor", () => {
	const directory = temp();
	writeNodeTree(directory, node, shippedTmuxAuthoring({ host: "dev-brian", agent: claudeCode(), agents: [], environmentDirectory: null, runner: null }));
	expect(readFileSync(join(directory, "tend.station.ts"), "utf8")).toContain('machine: ssh({ host: "dev-brian", terminal: tmux() })');
});

test("a node uses its owner's remote host and preserves a configured terminal environment directory", async () => {
	const directory = temp();
	const wrappers = join(directory, "private-wrappers");
	const authoring = shippedZellijAuthoring({ host: "dev-brian", agent: claudeCode(), agents: [], environmentDirectory: wrappers, runner: null });
	writeNodeTree(directory, node, authoring);
	const source = readFileSync(join(directory, "tend.station.ts"), "utf8");
	expect(source).toContain(`ssh({ host: "dev-brian", terminal: zellij({ environmentDirectory: ${JSON.stringify(wrappers)} }) })`);
	writeFileSync(join(directory, "tend.station.ts"), resolvable(source));
	const station = (await import(join(directory, "tend.station.ts"))).default as StationConfig<unknown, unknown>;
	expect(station.machine).toMatchObject({ transport: "ssh", host: "dev-brian" });
	expect(station.machine.terminal.attach("owned-session")).toEqual(authoring.machine(false).terminal.attach("owned-session"));
});

test("a configured shipped owner and its generated node both create and remove launch wrappers under the same private directory", async () => {
	const root = temp();
	const directory = join(root, "node");
	const wrappers = join(root, "private-wrappers");
	const bin = join(root, "bin");
	mkdirSync(bin);
	const executable = join(bin, "zellij");
	writeFileSync(executable, '#!/bin/sh\ncase "$1" in\n  --layout-string) printf "%s\\n" "$2" >> "$LAB_ROOT/layouts"; exit 0 ;;\n  list-sessions) printf "No active zellij sessions found.\\n" >&2; exit 1 ;;\n  kill-session|delete-session) exit 0 ;;\n  *) exit 12 ;;\nesac\n');
	chmodSync(executable, 0o700);
	const authoring = shippedZellijAuthoring({ host: "local", agent: claudeCode(), agents: [], environmentDirectory: wrappers, runner: null });
	writeNodeTree(directory, node, authoring);
	writeFileSync(join(directory, "tend.station.ts"), resolvable(readFileSync(join(directory, "tend.station.ts"), "utf8")));
	const driver = join(root, "driver.ts");
	writeFileSync(driver, `import { shippedZellijAuthoring } from ${JSON.stringify(join(import.meta.dir, "../lib/workflow-machine-authoring.ts"))};\nimport { claudeCode } from ${JSON.stringify(join(SDK, "agents.ts"))};\nimport station from "./node/tend.station";\nconst authoring = shippedZellijAuthoring({ host: "local", agent: claudeCode(), agents: [], environmentDirectory: ${JSON.stringify(wrappers)}, runner: null });\nconst environment = ${JSON.stringify({ PATH: `${bin}:/usr/bin:/bin`, LAB_ROOT: root })};\nfor (const terminal of [authoring.machine(false).terminal, station.machine.terminal]) { const id = await terminal.spawn({ executable: "/bin/true", env: { CLAIM: "private" } }, environment).result; await terminal.kill(id, environment); }\n`);
	const child = Bun.spawn([process.execPath, "run", driver], { cwd: root, env: { PATH: `${bin}:/usr/bin:/bin`, HOME: root, LAB_ROOT: root }, stdout: "pipe", stderr: "pipe" });
	const [exitCode, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
	expect(exitCode, stderr).toBe(0);
	const layouts = readFileSync(join(root, "layouts"), "utf8").split("layout {").slice(1);
	expect(layouts).toHaveLength(2);
	for (const layout of layouts) expect(layout).toContain(wrappers);
	expect(readdirSync(wrappers)).toEqual([]);
}, STARTS_PROCESSES_MS);

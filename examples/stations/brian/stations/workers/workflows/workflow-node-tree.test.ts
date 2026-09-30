import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { local, ssh, type StationConfig } from "tend";
import { claudeCode } from "tend/agents";
import { tmux, zellij } from "tend/terminals";

import { nodeTreeSource, writeNodeTree } from "./workflow-node-tree";

const temps: string[] = [];
afterEach(() => { for (const path of temps.splice(0)) rmSync(path, { recursive: true, force: true }); });
const temp = (): string => { const path = mkdtempSync(join(tmpdir(), "tend-node-tree-")); temps.push(path); return path; };

/* The tree imports `tend` and `tend/terminals` the way a station does; here,
   outside the daemon's bundler, those names are pointed at the SDK's source. */
const SDK = join(import.meta.dir, "../../../../../../packages/tend/src");
const resolvable = (text: string): string => text.replace(/from "tend"/g, `from "${join(SDK, "index.ts")}"`).replace(/from "tend\/terminals"/g, `from "${join(SDK, "terminals.ts")}"`);

const node = { stationId: "wf-1234abcd-build", title: "Build", home: "workers" };

test("a node tree is a station the SDK admits: the orchestrator's machine and terminal with no program of its own, granting Workers' in-node verbs to whoever stands in it", async () => {
	const directory = temp();
	writeNodeTree(directory, node, local({ terminal: zellij(), agent: claudeCode() }));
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
	expect(granted).toEqual([{ resources: ["@action"], operations: ["actions.workers.next", "actions.workers.leave", "actions.workers.delegate"] }]);
});

test("a node on a remote orchestrator declares the same host; a terminal the kit does not name is refused", () => {
	expect(nodeTreeSource(node, ssh({ host: "dev-brian", terminal: tmux() }))).toContain('machine: ssh({ host: "dev-brian", terminal: tmux() })');
	expect(() => nodeTreeSource(node, local({ terminal: { ...zellij(), id: "wezterm" } }))).toThrow('the authored terminal "wezterm"');
});

import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { StationActionListing } from "tend";

import { testClock } from "../../../../../../packages/protocol/src/test-clock";
import type { ManagedCommandRunner } from "../lib/managed-command";
import { ensurePrivateDirectory, writePrivateJson } from "../lib/private-state";
import { createMonitorStore, MONITORS_FILE, type MonitorRecord } from "../lib/worker-monitors";
import type { RosterEntry } from "../lib/worker-roster";
import { createMonitorActions, type MonitorThenInput } from "./monitor-actions";
import { createMonitorRunner, type MonitorTend } from "./monitor-runner";

const garbage: string[] = [];
afterEach(() => {
	for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true });
});

const OWNER = "sess-owner";
const UPDATE = "actions.backlog.update";
const DELETE = "actions.workers.delete";
const SOURCE = 'const answer = await api.fetch("https://status.test/"); return await answer.json();';
const deleteListing: StationActionListing = {
	station: "workers", stationTitle: "Workers", action: "delete", operation: DELETE, description: "Delete.",
	access: "user", delegable: true, confirm: "confirmed", runsOn: "here",
};

type Call = { owner: string; operation: string; input: Record<string, unknown> };

const world = () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "tend-monitors-")));
	garbage.push(root);
	const stateRoot = join(root, "workers");
	const store = createMonitorStore({ root: stateRoot });
	const entry: RosterEntry = {
		slot: "s1", role: "frontline", origin: { kind: "user" }, supervisor: null, root: "s1", goal: "Wait",
		sessionId: OWNER, workspace: { mode: "foreign" }, createdAt: "2026-10-09T00:00:00.000Z",
	};
	const roster = { entries: async () => [entry] };
	const clock = testClock({ startsAt: Date.parse("2026-10-09T12:00:00.000Z") });
	let status: "ok" | "alert" = "ok";
	const fetcher = (async () => new Response(JSON.stringify({ status, summary: `upstream ${status}` }))) as unknown as typeof fetch;
	const calls: Call[] = [];
	let answer = async (): Promise<unknown> => ({ updated: true });
	const mail: string[] = [];
	const tend = {
		manage: () => Promise.reject(new Error("The monitor world runs no managed work.")),
		sessions: { send: async (input: { id: string; body: string }) => { mail.push(`${input.id}: ${input.body}`); } },
	} as unknown as MonitorTend;
	const noCommands: ManagedCommandRunner = { run: () => Promise.reject(new Error("The monitor world runs no commands.")) } as unknown as ManagedCommandRunner;
	const runner = () => createMonitorRunner({
		store,
		roster,
		runnerFor: () => noCommands,
		invokerFor: () => (owner, operation, input) => {
			calls.push({ owner, operation, input });
			return answer();
		},
		clock,
		fetch: fetcher,
	});
	let ids = 0;
	const actions = createMonitorActions({
		store,
		roster,
		runner: runner(),
		operationsFor: () => [UPDATE, DELETE],
		listingsOf: async () => [deleteListing],
		now: () => new Date(clock.now()).toISOString(),
		createId: () => `monitor-${++ids}`,
	});
	const add = (then: MonitorThenInput) =>
		actions.add(tend, { name: "upstream-done", source: SOURCE, timeoutSeconds: 5, then }, { kind: "agent", sessionId: OWNER });
	const only = async (): Promise<MonitorRecord> => {
		const [record] = await store.list();
		if (record === undefined) throw new Error("No monitor stands.");
		return record;
	};
	return {
		store, stateRoot, tend, calls, mail, runner, add, only,
		alert: () => { status = "alert"; },
		ok: () => { status = "ok"; },
		answerWith: (next: () => Promise<unknown>) => { answer = next; },
	};
};

const actOnce: MonitorThenInput = { kind: "act", action: UPDATE, input: '{"ticket":"THE-5844","state":"started"}', fires: "once" };

test("a once monitor acts as its owner on the first alert, turns itself off, and never acts again", async () => {
	const w = world();
	expect(await w.add(actOnce)).toMatchObject({ first: { status: "ok" }, wouldAct: false });
	const runner = w.runner();
	await runner.tick(w.tend);
	expect(w.calls).toEqual([]);
	w.alert();
	await runner.tick(w.tend);
	await runner.tick(w.tend);
	expect(w.calls).toEqual([{ owner: OWNER, operation: UPDATE, input: { ticket: "THE-5844", state: "started" } }]);
	expect(await w.only()).toMatchObject({ enabled: false, act: { state: "acted", outcome: "ran" } });
	expect(w.mail).toEqual([]);
	expect(await runner.tick(w.tend)).toMatchObject({ [OWNER]: [{ status: "disabled", ran: "backlog.update" }] });
});

test("a once monitor stopped mid-action is never retried: the next start mails its owner once that it may not have run", async () => {
	const w = world();
	w.alert();
	expect(await w.add(actOnce)).toMatchObject({ first: { status: "alert" }, wouldAct: true });
	expect(w.calls).toEqual([]);
	const reached = Promise.withResolvers<void>();
	w.answerWith(() => {
		reached.resolve();
		return new Promise(() => {});
	});
	void w.runner().tick(w.tend);
	await reached.promise;
	expect(await w.only()).toMatchObject({ enabled: false, act: { state: "acting" } });

	const restarted = w.runner();
	await restarted.tick(w.tend);
	await restarted.tick(w.tend);
	expect(w.calls).toHaveLength(1);
	expect(w.mail).toEqual([`${OWNER}: [monitor upstream-done] ${UPDATE} may not have run: Workers stopped while it was acting. It will not be retried; check whether it ran.\nInspect with actions.workers.listMonitors; remove with actions.workers.removeMonitor.`]);
	expect(await w.only()).toMatchObject({ act: { state: "acted", outcome: "unknown" } });
});

test("an on-each-alert monitor acts on each turn into alert, not on every run that stays alert", async () => {
	const w = world();
	await w.add({ ...actOnce, fires: "on-each-alert" });
	const runner = w.runner();
	w.alert();
	await runner.tick(w.tend);
	await runner.tick(w.tend);
	expect(w.calls).toHaveLength(1);
	w.ok();
	await runner.tick(w.tend);
	w.alert();
	await runner.tick(w.tend);
	expect(w.calls).toHaveLength(2);
	expect(await w.only()).toMatchObject({ enabled: true, act: { state: "acted", outcome: "ran" } });
});

test("a refused action pauses the monitor and mails its owner the reason", async () => {
	const w = world();
	await w.add({ ...actOnce, fires: "on-each-alert" });
	w.answerWith(() => Promise.reject(new Error("The Tend session credential has no current grant for that procedure.")));
	const runner = w.runner();
	w.alert();
	await runner.tick(w.tend);
	w.ok();
	await runner.tick(w.tend);
	w.alert();
	await runner.tick(w.tend);
	expect(w.calls).toHaveLength(1);
	expect(await w.only()).toMatchObject({
		act: { state: "acted", outcome: "refused" },
		paused: { reason: "The Tend session credential has no current grant for that procedure." },
	});
	expect(w.mail).toEqual([`${OWNER}: [monitor upstream-done] paused: ${UPDATE} was refused: The Tend session credential has no current grant for that procedure.\nEnable it again with actions.workers.setMonitor, or remove it with actions.workers.removeMonitor.`]);
});

test("adding refuses an action that asks for confirmation, one the owner may not call, and a then that mixes the two kinds", async () => {
	const w = world();
	await expect(w.add({ ...actOnce, action: DELETE, input: '{"workerId":"s2"}' })).rejects.toThrow("asks for confirmation (confirmed)");
	await expect(w.add({ ...actOnce, action: "actions.prs.merge" })).rejects.toThrow("actions.prs.merge is not one of yours");
	await expect(w.add({ ...actOnce, notify: "alert" })).rejects.toThrow('then is { kind: "mail", notify }');
	await expect(w.add({ ...actOnce, input: "[1]" })).rejects.toThrow("then.input is not a JSON object");
	await expect(w.add({ kind: "mail", notify: "alert", fires: "once" })).rejects.toThrow('then is { kind: "mail", notify }');
	expect(await w.store.list()).toEqual([]);
});

test("a monitor saved before monitors could act reads its notify as a mail policy, and still mails", async () => {
	const w = world();
	const legacy = {
		id: "old", slot: "s1", sessionId: OWNER, name: "ci", source: SOURCE, timeoutSeconds: 5, notify: "alert", enabled: true,
		createdAt: "2026-10-01T00:00:00.000Z", updatedAt: "2026-10-01T00:00:00.000Z", runs: 4, consecutiveFailures: 0,
	};
	await writePrivateJson(await ensurePrivateDirectory(w.stateRoot, "unused"), MONITORS_FILE, { version: 1, monitors: [legacy] });
	expect(await w.only()).toMatchObject({ id: "old", then: { kind: "mail", notify: "alert" } });
	w.alert();
	await w.runner().tick(w.tend);
	expect(w.calls).toEqual([]);
	expect(w.mail).toEqual([`${OWNER}: [monitor ci] alert: upstream alert\nInspect with actions.workers.listMonitors; remove with actions.workers.removeMonitor.`]);
});

import { NO_FALLBACKS } from "./provider-retry"
import { memoryPendingPrograms } from "./pending-programs";
import { stationIoFixture } from "../testing/station-io";
import { expect, test } from "bun:test";

import { createWorkerDelegation, type WorkerTend } from "./worker-delegation";
import { repositoriesOf } from "./managed-repositories";
import type { WorkerAdmissionPolicy } from "./delegation-admission";
const SAME_NAMED_STATIONS = { backlog: "backlog", fixers: "fixers", reviewers: "reviewers", retrospective: "retrospective", upkeep: "upkeep" }

const policy = (repositories: string[]): WorkerAdmissionPolicy => {
	const catalog = repositoriesOf(repositories);
	return {
		offeredPrograms: ["pi"],
		defaultRepository: Object.keys(catalog)[0],
		allowedRepositories: Object.keys(catalog),
		catalog,
		resolveModel: (model) => model,
	};
};

const fixture = (repositories: string[]) => {
	let entries: any[] = [];
	let slot = 0;
	const prepared: unknown[] = [];
	const spawned: any[] = [];
	const roster = {
		entries: async () => entries,
		mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => {
			const result = change(entries);
			entries = result.entries;
			return result.result;
		},
		patch: async (id: string, change: (entry: any) => any) => {
			entries = entries.map((entry) => entry.slot === id ? change(entry) : entry);
		},
	};
	const workspacesFor = () => ({
		prepare: async (input: unknown) => {
			prepared.push(input);
			return { checkout: `/clones/${(input as { slot: string }).slot}`, repository: (input as { repository: string }).repository, branch: (input as { branch: string }).branch, created: true };
		},
	});
	const tend = { manage: (start: () => { result: Promise<unknown> }) => start().result, sessions: {
		spawn: async (input: unknown) => { spawned.push(input); return { id: `sess-${spawned.length}` }; },
		draw: async () => undefined,
	} } as unknown as WorkerTend;
	const controller = () => createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {}, idleClones: "leave", peerEntries: async () => [],
		roster: roster as never,
		cleanup: { intents: async () => [], mutate: async () => undefined } as never,
		workspacesFor: workspacesFor as never,
		workspacesAt: workspacesFor as never,
		settleHandovers: async () => {},
		createSlot: () => `slot-${++slot}`,
		now: () => "2026-09-27T00:00:00.000Z",
		policy: policy(repositories),
	});
	const station = { sessions: [] };
	const input = { role: "frontline" as const, goal: "Discuss the plan", origin: { kind: "user" as const } };
	return { controller, roster, tend, station, input, prepared, spawned, entries: () => entries };
};

test("no managed repository launches and resumes a conversation-only Worker without preparing a checkout or choosing a cwd", async () => {
	const work = fixture([]);
	const accepted = await work.controller().enqueue(work.tend, work.station, work.input);
	expect(accepted.status).toBe("accepted");
	expect(work.entries()[0].launch.workspace).toEqual({ mode: "conversation" });
	await Bun.sleep(0);
	expect(work.prepared).toEqual([]);
	expect(work.spawned).toHaveLength(1);
	expect(work.spawned[0].conversation).toMatchObject({ prompt: expect.any(String) });
	expect(work.spawned[0].conversation).not.toHaveProperty("cwd");
	expect(work.entries()[0].workspace).toEqual({ mode: "conversation" });
	expect(work.entries()[0].sessionId).toBe("sess-1");
	const resumed = work.controller();
	await resumed.reconcile(work.tend, { sessions: [{ id: "sess-1", displayName: "worker:slot-1 Discuss the plan", alive: true }] as never });
	expect(work.spawned).toHaveLength(1);
});

test("one managed repository retains the isolated checkout default", async () => {
	const work = fixture(["me/app"]);
	await work.controller().delegate(work.tend, work.station, work.input);
	expect(work.prepared).toMatchObject([{ repository: "app", branch: "main" }]);
	expect(work.entries()[0].workspace).toMatchObject({ mode: "isolated", repository: "app" });
	expect(work.spawned[0].conversation.cwd).toBe("/clones/slot-1");
});

test("several managed repositories require an explicit repository, while an explicit conversation remains available", async () => {
	const work = fixture(["me/app", "me/other"]);
	await expect(work.controller().delegate(work.tend, work.station, work.input)).rejects.toThrow("Choose a repository");
	expect(work.entries()).toEqual([]);
	expect(work.prepared).toEqual([]);
	await work.controller().delegate(work.tend, work.station, { ...work.input, workspace: { mode: "isolated", repository: "other" } });
	expect(work.prepared).toMatchObject([{ repository: "other" }]);
	await work.controller().delegate(work.tend, work.station, { ...work.input, workspace: { mode: "conversation" } });
	expect(work.prepared).toHaveLength(1);
	expect(work.spawned[1].conversation).not.toHaveProperty("cwd");
});

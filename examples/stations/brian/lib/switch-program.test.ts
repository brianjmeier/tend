import { stationIoFixture } from "../testing/station-io";

import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { conversationTestKit } from "tend/testing";
import type { Tend } from "tend";

import { EXAMPLE_WORKFLOW_SETTINGS } from "../example-settings";
import { createProfileWorkers } from "./profile-workers";
import { switchOnOtherStations, OTHER_PROGRAM_STATIONS } from "./switch-program";
import { createWorkflowProfile } from "./workflow-profile";
import type { WorkerStation } from "./worker-tend";

let scratch = "";
beforeEach(async () => {
	scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-switch-program-")));
});
afterEach(async () => {
	await rm(scratch, { recursive: true, force: true });
});

const profile = () => createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io);

test("a PRs Worker is switched by its station's action, and a lead session standing there never is", async () => {
	const kit = conversationTestKit();
	const { delegation, roster } = createProfileWorkers(profile(), { namespace: "prs", environment: { XDG_STATE_HOME: join(scratch, "state") }, now: () => 0 });
	const worker = await kit.sessions.spawn({ displayName: "worker:slot-1 · Review it", conversation: { keepAlive: false } });
	const lead = await kit.sessions.spawn({ displayName: "Lead", refs: [{ kind: "leads", id: "lead" }], conversation: { keepAlive: false } });
	await roster.mutate(() => ({
		entries: [
			{ slot: "slot-1", sessionId: worker.id, role: "frontline", origin: { kind: "user" }, supervisor: null, root: "slot-1", goal: "Review it", workspace: { mode: "foreign" }, createdAt: "2026-09-09T00:00:00.000Z" },
			{ slot: "slot-2", sessionId: lead.id, role: "frontline", origin: { kind: "user" }, supervisor: null, root: "slot-2", goal: "Lead", workspace: { mode: "foreign" }, createdAt: "2026-09-09T00:00:00.000Z" },
		],
		result: undefined,
	}));
	const program = profile().execution.machine().agent!.id;
	const configured: string[] = [];
	const tend = { sessions: { ...kit.sessions, programs: async () => ({ currentProgram: "elsewhere", programs: [] }), configure: async ({ id }: { id: string }) => { configured.push(id); } } };
	const ctx = { sessions: kit.props() } as unknown as WorkerStation;
	const answer = await delegation.switchProgram.run(tend, { program, model: "", sessions: ["all"] }, ctx);
	expect(answer).toEqual({ switched: [worker.id], skipped: [], failed: [] });
	expect(configured).toEqual([worker.id]);
});

const ASK = { program: "claude-code", model: "", sessions: ["all"] };

test("one call reaches every other station through the Lead Worker, and a station that refuses lands in failed while the rest go on", async () => {
	const calls: { as: string; operation: string }[] = [];
	const tend = {
		actions: {
			invoke: async ({ as, operation }: { as: string; operation: string }) => {
				calls.push({ as, operation });
				if (operation === "actions.backlog.switchProgram") throw new Error("Backlog refuses.");
				return { switched: [`${operation}-worker`], skipped: [], failed: [] };
			},
		},
	} as unknown as Pick<Tend, "actions">;
	const answers = await switchOnOtherStations(tend, "lead-1", ASK, OTHER_PROGRAM_STATIONS);
	expect(calls.map((call) => call.operation)).toEqual(OTHER_PROGRAM_STATIONS.map((station) => `actions.${station}.switchProgram`));
	expect(calls.every((call) => call.as === "lead-1")).toBe(true);
	expect(answers.find((answer) => answer.station === "prs")).toEqual({ station: "prs", switched: ["actions.prs.switchProgram-worker"], skipped: [], failed: [] });
	expect(answers.find((answer) => answer.station === "backlog")).toEqual({ station: "backlog", switched: [], skipped: [], failed: [{ id: "backlog", message: "Backlog refuses." }] });
	expect(answers.filter((answer) => answer.failed.length === 0).map((answer) => answer.station)).toEqual(["prs", "retrospective", "upkeep"]);
});

test("with no Lead Worker standing, every other station answers failed instead of the call throwing", async () => {
	const tend = { actions: { invoke: async () => { throw new Error("never called"); } } } as unknown as Pick<Tend, "actions">;
	const answers = await switchOnOtherStations(tend, null, ASK, OTHER_PROGRAM_STATIONS);
	expect(answers.map((answer) => answer.failed.length)).toEqual([1, 1, 1, 1]);
});

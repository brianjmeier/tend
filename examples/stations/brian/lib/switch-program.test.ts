import { stationIoFixture } from "../testing/station-io";

import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { conversationTestKit } from "tend/testing";
import type { ActionProps, Tend } from "tend";

import { EXAMPLE_WORKFLOW_SETTINGS } from "../example-settings";
import { createProfileWorkers } from "./profile-workers";
import { switchOnOtherStations, type Reach } from "./switch-program";
import { createWorkflowProfile } from "./workflow-profile";

let scratch = "";
beforeEach(async () => {
	scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-switch-program-")));
});
afterEach(async () => {
	await rm(scratch, { recursive: true, force: true });
});

const profile = () => createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io);

const entry = (slot: string, sessionId: string) => ({ slot, sessionId, role: "frontline" as const, origin: { kind: "user" as const }, supervisor: null, root: slot, goal: slot, workspace: { mode: "foreign" as const }, createdAt: "2026-09-09T00:00:00.000Z" });

test("a PRs Worker is switched by its station's action, and a lead session standing there never is", async () => {
	const kit = conversationTestKit();
	const { delegation, roster } = createProfileWorkers(profile(), { namespace: "prs", environment: { XDG_STATE_HOME: join(scratch, "state") }, now: () => 0 });
	const worker = await kit.sessions.spawn({ displayName: "worker:slot-1 · Review it", conversation: { keepAlive: false } });
	const lead = await kit.sessions.spawn({ displayName: "Lead", refs: [{ kind: "leads", id: "lead" }], conversation: { keepAlive: false } });
	await roster.mutate(() => ({ entries: [entry("slot-1", worker.id), entry("slot-2", lead.id)], result: undefined }));
	const program = profile().execution.machine().agent!.id;
	const configured: string[] = [];
	const tend = { sessions: { ...kit.sessions, programs: async () => ({ currentProgram: "elsewhere", programs: [] }), configure: async ({ id }: { id: string }) => { configured.push(id); } } } as unknown as Tend<unknown, unknown>;
	const ctx = { sessions: kit.props() } as unknown as ActionProps;
	const answer = await delegation.switchProgram<unknown, unknown>().run(tend, { program, model: "", scope: "all", ids: [] } as never, ctx);
	expect(answer).toEqual({ switched: [worker.id], skipped: [], failed: [] });
	expect(configured).toEqual([worker.id]);
});

const ASK = { program: "claude-code", model: "", scope: "all" as const, ids: [] };

const reaching = (over: Partial<Reach>): Reach => ({
	listing: async () => [],
	grant: async () => {},
	invoke: async () => ({ switched: [], skipped: [], failed: [] }),
	...over,
});

test("only the stations that offer switchProgram are reached, never the caller's own, and never twice", async () => {
	const invoked: string[] = [];
	const answers = await switchOnOtherStations(reaching({
		listing: async () => [
			{ station: "workers", action: "switchProgram", operation: "actions.workers.switchProgram" },
			{ station: "prs", action: "switchProgram", operation: "actions.prs.switchProgram" },
			{ station: "tunnels", action: "open", operation: "actions.tunnels.open" },
		],
		invoke: async (operation) => { invoked.push(operation); return { switched: ["s-1"], skipped: [], failed: [] }; },
	}), "workers", ASK);
	expect(invoked).toEqual(["actions.prs.switchProgram"]);
	expect(answers).toEqual([{ station: "prs", switched: ["s-1"], skipped: [], failed: [] }]);
});

test("a station that refuses lands in failed while the rest go on", async () => {
	const answers = await switchOnOtherStations(reaching({
		listing: async () => ["prs", "backlog", "upkeep"].map((station) => ({ station, action: "switchProgram", operation: `actions.${station}.switchProgram` })),
		invoke: async (operation) => {
			if (operation === "actions.backlog.switchProgram") throw new Error("Backlog refuses.");
			return { switched: [operation], skipped: [], failed: [] };
		},
	}), "workers", ASK);
	expect(answers.map((answer) => [answer.station, answer.switched, answer.failed])).toEqual([
		["prs", ["actions.prs.switchProgram"], []],
		["backlog", [], [{ id: "backlog", message: "Backlog refuses." }]],
		["upkeep", ["actions.upkeep.switchProgram"], []],
	]);
});

test("when the grant cannot be held, every offering station answers failed with why", async () => {
	const answers = await switchOnOtherStations(reaching({
		listing: async () => ["prs", "backlog"].map((station) => ({ station, action: "switchProgram", operation: `actions.${station}.switchProgram` })),
		grant: async () => { throw new Error("No Lead Worker stands to reach this station: open it first."); },
		invoke: async () => { throw new Error("never called"); },
	}), "workers", ASK);
	expect(answers.map((answer) => answer.failed.map((failure) => failure.message))).toEqual([
		["No Lead Worker stands to reach this station: open it first."],
		["No Lead Worker stands to reach this station: open it first."],
	]);
});

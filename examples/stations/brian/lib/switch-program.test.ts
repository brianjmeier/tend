import { stationIoFixture } from "../testing/station-io";

import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { conversationTestKit } from "tend/testing";
import type { ActionProps, Tend } from "tend";

import { EXAMPLE_WORKFLOW_SETTINGS } from "../example-settings";
import { createProfileWorkers } from "./profile-workers";
import { SETTLE_REFUSAL } from "./pending-programs";
import { switchOnOtherStations, type Reach, type SwitchProgramInput } from "./switch-program";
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
	expect(answer).toEqual({ switched: [worker.id], pending: [], skipped: [], failed: [] });
	expect(configured).toEqual([worker.id]);
});

const ASK = { program: "claude-code", model: "", scope: "all" as const, ids: [] };

const reaching = (over: Partial<Reach>): Reach => ({
	listing: async () => [],
	grant: async () => {},
	invoke: async () => ({ switched: [], pending: [], skipped: [], failed: [] }),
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
		invoke: async (operation) => { invoked.push(operation); return { switched: ["s-1"], pending: [], skipped: [], failed: [] }; },
	}), "workers", ASK);
	expect(invoked).toEqual(["actions.prs.switchProgram"]);
	expect(answers).toEqual([{ station: "prs", switched: ["s-1"], pending: [], skipped: [], failed: [] }]);
});

test("a station that refuses lands in failed while the rest go on", async () => {
	const answers = await switchOnOtherStations(reaching({
		listing: async () => ["prs", "backlog", "upkeep"].map((station) => ({ station, action: "switchProgram", operation: `actions.${station}.switchProgram` })),
		invoke: async (operation) => {
			if (operation === "actions.backlog.switchProgram") throw new Error("Backlog refuses.");
			return { switched: [operation], pending: [], skipped: [], failed: [] };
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

const busyWorld = async (withLead = false) => {
	const kit = conversationTestKit();
	const { delegation, roster } = createProfileWorkers(profile(), { namespace: "prs", environment: { XDG_STATE_HOME: join(scratch, "state") }, now: () => 0 });
	const worker = await kit.sessions.spawn({ displayName: "worker:slot-1 · Review it", conversation: { keepAlive: false } });
	await roster.mutate(() => ({ entries: [entry("slot-1", worker.id)], result: undefined }));
	const lead = withLead ? await kit.sessions.spawn({ displayName: "Lead", refs: [{ kind: "leads", id: "lead" }], conversation: { keepAlive: false } }) : null;
	const program = profile().execution.machine().agent!.id;
	const world = { mailRefused: false, mail: [] as { id: string; body: string; delivery: string }[], busy: true, failure: null as string | null, onProgram: "elsewhere", configured: [] as { id: string; setting: string; value: string | null; targetModel?: { value: string } }[] };
	const tend = { sessions: { ...kit.sessions,
		send: async (input: { id: string; body: string; delivery: string }) => {
			if (world.mailRefused) throw new Error("The Lead is gone.");
			world.mail.push(input);
		},
		programs: async () => ({ currentProgram: world.onProgram, programs: [] }),
		configure: async (input: { id: string; setting: string; value: string | null; targetModel?: { value: string } }) => {
			if (world.failure !== null) throw new Error(world.failure);
			if (world.busy) throw new Error(SETTLE_REFUSAL);
			world.configured.push(input);
		},
	} } as unknown as Tend<unknown, unknown>;
	const ctx = { sessions: kit.props() } as unknown as ActionProps;
	const call = (over: Partial<SwitchProgramInput> = {}) => delegation.switchProgram<unknown, unknown>().run(tend, { program, model: "", scope: "all", ids: [], ...over } as never, ctx);
	const pass = () => delegation.applyPending(tend, ctx);
	return { worker, lead, program, world, call, pass };
};

test("a busy Worker is listed pending, then switched on the first pass after it settles", async () => {
	const { worker, program, world, call, pass } = await busyWorld();
	expect(await call()).toEqual({ switched: [], pending: [worker.id], skipped: [], failed: [] });
	await pass();
	expect(world.configured).toEqual([]);
	world.busy = false;
	await pass();
	expect(world.configured).toEqual([{ id: worker.id, setting: "program", value: program }]);
	world.configured.length = 0;
	await pass();
	expect(world.configured).toEqual([]);
});

test("a second settle refusal on a pass keeps the pending switch for the next one", async () => {
	const { worker, program, world, call, pass } = await busyWorld();
	await call();
	await pass();
	await pass();
	world.busy = false;
	await pass();
	expect(world.configured.map((applied) => [applied.id, applied.value])).toEqual([[worker.id, program]]);
});

test("any other error on a pass stops the switch, and the person's next switchProgram answer names it once", async () => {
	const { worker, world, call, pass } = await busyWorld();
	await call();
	world.failure = "The program is not installed.";
	await pass();
	world.failure = null;
	world.busy = false;
	await pass();
	expect(world.configured).toEqual([]);
	world.busy = true;
	expect((await call({ scope: "named", ids: ["other"] }) as { failed: unknown[] }).failed).toEqual([{ id: worker.id, message: "The program is not installed." }]);
	expect((await call({ scope: "named", ids: ["other"] }) as { failed: unknown[] }).failed).toEqual([]);
});

test("a newer call replaces the pending switch", async () => {
	const { worker, program, world, call, pass } = await busyWorld();
	await call({ model: "m-1" });
	await call({ model: "m-2" });
	world.busy = false;
	await pass();
	expect(world.configured).toEqual([{ id: worker.id, setting: "program", value: program, targetModel: { value: "m-2" } }]);
});

test("a switch to the program the Worker is already on clears the pending one", async () => {
	const { worker, program, world, call, pass } = await busyWorld();
	await call();
	world.onProgram = program;
	expect(await call()).toEqual({ switched: [], pending: [], skipped: [{ id: worker.id, reason: `already on ${program}` }], failed: [] });
	world.onProgram = "elsewhere";
	world.busy = false;
	await pass();
	expect(world.configured).toEqual([]);
});

test("a failed pending switch is mailed once to the Lead, steering, and is not kept for the next answer", async () => {
	const { lead, program, world, call, pass } = await busyWorld(true);
	await call();
	world.failure = "The program is not installed.";
	await pass();
	await pass();
	expect(world.mail).toEqual([expect.objectContaining({ id: lead!.id, delivery: "steer", body: `worker:slot-1 · Review it could not move to ${program}: The program is not installed.` })]);
	expect((await call({ scope: "named", ids: ["other"] }) as { failed: unknown[] }).failed).toEqual([]);
});

test("when the Lead cannot be mailed the failure is kept, and mailed on a later pass once it can", async () => {
	const { lead, program, world, call, pass } = await busyWorld(true);
	await call();
	world.failure = "The program is not installed.";
	world.mailRefused = true;
	await pass();
	expect(world.mail).toEqual([]);
	world.mailRefused = false;
	await pass();
	expect(world.mail).toEqual([expect.objectContaining({ id: lead!.id, body: `worker:slot-1 · Review it could not move to ${program}: The program is not installed.` })]);
	expect((await call({ scope: "named", ids: ["other"] }) as { failed: unknown[] }).failed).toEqual([]);
});

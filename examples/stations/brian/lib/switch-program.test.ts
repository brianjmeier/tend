import { stationIoFixture } from "../testing/station-io";

import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { conversationTestKit } from "tend/testing";
import type { ActionProps, Tend } from "tend";

import { EXAMPLE_WORKFLOW_SETTINGS } from "../example-settings";
import { createProfileWorkers, defineWorkerStation } from "./profile-workers";
import { memoryPendingPrograms, SETTLE_REFUSAL, type PendingPrograms } from "./pending-programs";
import { switchOnOtherStations, switchPrograms, type Reach, type SwitchProgramInput } from "./switch-program";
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
	const { delegation, roster } = createProfileWorkers(profile(), { namespace: "fixers", environment: { XDG_STATE_HOME: join(scratch, "state") }, now: () => 0, idleClones: "leave", finishedPrs: "archive", checksRestedWork: false });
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
			{ station: "workers", action: "switchProgram", operation: "actions.workers.switchProgram", runsOn: "here" as const },
			{ station: "fixers", action: "switchProgram", operation: "actions.fixers.switchProgram", runsOn: "here" as const },
			{ station: "tunnels", action: "open", operation: "actions.tunnels.open", runsOn: "here" as const },
		],
		invoke: async (operation) => { invoked.push(operation); return { switched: ["s-1"], pending: [], skipped: [], failed: [] }; },
	}), "workers", ASK);
	expect(invoked).toEqual(["actions.fixers.switchProgram"]);
	expect(answers).toEqual([{ station: "fixers", switched: ["s-1"], pending: [], skipped: [], failed: [] }]);
});

test("a station that refuses lands in failed while the rest go on", async () => {
	const answers = await switchOnOtherStations(reaching({
		listing: async () => ["fixers", "backlog", "upkeep"].map((station) => ({ station, action: "switchProgram", operation: `actions.${station}.switchProgram`, runsOn: "here" as const })),
		invoke: async (operation) => {
			if (operation === "actions.backlog.switchProgram") throw new Error("Backlog refuses.");
			return { switched: [operation], pending: [], skipped: [], failed: [] };
		},
	}), "workers", ASK);
	expect(answers.map((answer) => [answer.station, answer.switched, answer.failed])).toEqual([
		["fixers", ["actions.fixers.switchProgram"], []],
		["backlog", [], [{ id: "backlog", message: "Backlog refuses." }]],
		["upkeep", ["actions.upkeep.switchProgram"], []],
	]);
});

test("when the grant cannot be held, every offering station answers failed with why", async () => {
	const answers = await switchOnOtherStations(reaching({
		listing: async () => ["fixers", "backlog"].map((station) => ({ station, action: "switchProgram", operation: `actions.${station}.switchProgram`, runsOn: "here" as const })),
		grant: async () => { throw new Error("No Lead Worker stands to reach this station: open it first."); },
		invoke: async () => { throw new Error("never called"); },
	}), "workers", ASK);
	expect(answers.map((answer) => answer.failed.map((failure) => failure.message))).toEqual([
		["No Lead Worker stands to reach this station: open it first."],
		["No Lead Worker stands to reach this station: open it first."],
	]);
});

const busyWorld = async (leadRefs: { kind: string; id: string }[] | null = null, namespace: "fixers" | "backlog" = "fixers") => {
	const kit = conversationTestKit();
	const { delegation, roster } = createProfileWorkers(profile(), { namespace, environment: { XDG_STATE_HOME: join(scratch, "state") }, now: () => 0, idleClones: "leave", finishedPrs: "archive", checksRestedWork: false });
	const worker = await kit.sessions.spawn({ displayName: "worker:slot-1 · Review it", conversation: { keepAlive: false, prompt: "Review it" } });
	kit.settle(worker.id);
	await roster.mutate(() => ({ entries: [entry("slot-1", worker.id)], result: undefined }));
	const lead = leadRefs === null ? null : await kit.sessions.spawn({ displayName: "Lead", refs: leadRefs, conversation: { keepAlive: false } });
	const program = profile().execution.machine().agent!.id;
	const world = { during: null as (() => unknown) | null, reads: 0, mailRefused: false, mail: [] as { id: string; body: string; delivery: string }[], busy: true, failure: null as string | null, onProgram: "elsewhere", configured: [] as { id: string; setting: string; value: string | null; targetModel?: { value: string } }[] };
	const tend = { sessions: { ...kit.sessions,
		send: async (input: { id: string; body: string; delivery: string }) => {
			if (world.mailRefused) throw new Error("The Lead is gone.");
			world.mail.push(input);
		},
		programs: async () => { world.reads += 1; return { currentProgram: world.onProgram, programs: [] }; },
		configure: async (input: { id: string; setting: string; value: string | null; targetModel?: { value: string } }) => {
			if (world.failure !== null) throw new Error(world.failure);
			if (world.busy) throw new Error(SETTLE_REFUSAL);
			const during = world.during;
			world.during = null;
			if (during !== null) {
				world.busy = true;
				await during();
				world.busy = false;
			}
			world.configured.push(input);
		},
	} } as unknown as Tend<unknown, unknown>;
	const ctx = () => ({ sessions: kit.props() }) as unknown as ActionProps;
	const call = (over: Partial<SwitchProgramInput> = {}) => delegation.switchProgram<unknown, unknown>().run(tend, { program, model: "", scope: "all", ids: [], ...over } as never, ctx());
	const pass = () => delegation.applyPending(tend, ctx());
	const running = () => { kit.get(worker.id).glance.status = "running"; };
	return { worker, lead, program, world, call, pass, running };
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
	const { lead, program, world, call, pass } = await busyWorld([{ kind: "fixers-lead", id: "lead" }]);
	await call();
	world.failure = "The program is not installed.";
	await pass();
	await pass();
	expect(world.mail).toEqual([expect.objectContaining({ id: lead!.id, delivery: "steer", body: `worker:slot-1 · Review it could not move to ${program}: The program is not installed.` })]);
	expect((await call({ scope: "named", ids: ["other"] }) as { failed: unknown[] }).failed).toEqual([]);
});

test("when the Lead cannot be mailed the failure is kept, and mailed on a later pass once it can", async () => {
	const { lead, program, world, call, pass } = await busyWorld([{ kind: "fixers-lead", id: "lead" }]);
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

test("a Worker whose turn is running is never asked about its program, so no switching window opens on it", async () => {
	const { world, call, pass, running } = await busyWorld();
	await call();
	const reads = world.reads;
	running();
	await pass();
	expect(world.reads).toBe(reads);
	expect(world.configured).toEqual([]);
});

test("the failure mail goes to the station's own lead, never a project lead", async () => {
	const { world, call, pass } = await busyWorld([{ kind: "project-lead", id: "p-1" }, { kind: "leads", id: "lead" }], "backlog");
	await call();
	world.failure = "The program is not installed.";
	await pass();
	expect(world.mail).toEqual([]);
	expect((await call({ scope: "named", ids: ["other"] }) as { failed: unknown[] }).failed).toHaveLength(1);
});

test("a switch that lands does not erase a newer request set while it ran", async () => {
	const { worker, program, world, call, pass } = await busyWorld();
	await call({ model: "m-1" });
	world.busy = false;
	world.during = () => call({ model: "m-2" });
	await pass();
	expect(world.configured).toEqual([{ id: worker.id, setting: "program", value: program, targetModel: { value: "m-1" } }]);
	world.busy = false;
	await pass();
	expect(world.configured.map((applied) => applied.targetModel?.value)).toEqual(["m-1", "m-2"]);
});

const counting = (): { store: PendingPrograms; writes: () => number } => {
	const inner = memoryPendingPrograms();
	let writes = 0;
	return { store: { all: inner.all, change: (edit) => inner.change((all) => { const next = edit(all); if (next !== null) writes += 1; return next; }) }, writes: () => writes };
};

test("a call writes the pending file once at most, and not at all when nothing changed", async () => {
	const { store, writes } = counting();
	const sessions = { programs: async () => ({ currentProgram: "elsewhere", programs: [] }), configure: async () => { throw new Error(SETTLE_REFUSAL); } } as unknown as Tend["sessions"];
	const ask: SwitchProgramInput = { program: "claude-code", model: "", scope: "all", ids: [] };
	await switchPrograms(sessions, ["claude-code"], ask, ["a", "b"], store);
	expect(writes()).toBe(1);
	await switchPrograms(sessions, ["claude-code"], ask, ["a", "b"], store);
	expect(writes()).toBe(1);
	const idle = { programs: async () => ({ currentProgram: "claude-code", programs: [] }), configure: async () => {} } as unknown as Tend["sessions"];
	await switchPrograms(idle, ["claude-code"], ask, ["c"], store);
	expect(writes()).toBe(1);
});

test("a station another daemon hosts is not reached", async () => {
	const invoked: string[] = [];
	const answers = await switchOnOtherStations(reaching({
		listing: async () => [
			{ station: "fixers", action: "switchProgram", operation: "actions.fixers.switchProgram", runsOn: "here" as const },
			{ station: "far", action: "switchProgram", operation: "actions.far.switchProgram", runsOn: { host: "other-machine" } },
		],
		invoke: async (operation) => { invoked.push(operation); return { switched: [], pending: [], skipped: [], failed: [] }; },
	}), "workers", ASK);
	expect(invoked).toEqual(["actions.fixers.switchProgram"]);
	expect(answers.map((answer) => answer.station)).toEqual(["fixers"]);
});

const wearing = (program: string, model: string) => {
	const worn = { model, configured: [] as { id: string; setting: string; value: string | null; targetModel?: { value: string } }[] };
	const sessions = {
		programs: async () => ({ currentProgram: program, programs: [] }),
		configure: async (input: { id: string; setting: string; value: string | null; targetModel?: { value: string } }) => {
			if (input.setting === "program" && input.value === program && input.targetModel !== undefined) {
				if (input.targetModel.value === worn.model) return;
				throw new Error("The conversation already runs that program; configure its model directly.");
			}
			worn.configured.push(input);
			if (input.setting === "model" && input.value !== null) worn.model = input.value;
		},
	} as unknown as Tend["sessions"];
	return { worn, sessions };
};

test("a Worker on the program with another model gets the model, not a skip", async () => {
	const { worn, sessions } = wearing("claude-code", "opus");
	const answer = await switchPrograms(sessions, ["claude-code"], { program: "claude-code", model: "fable", scope: "named", ids: ["a"] }, ["a"], memoryPendingPrograms());
	expect(answer).toEqual({ switched: ["a"], pending: [], skipped: [], failed: [] });
	expect(worn.configured).toEqual([{ id: "a", setting: "model", value: "fable" }]);
	expect(worn.model).toBe("fable");
});

test("a Worker already on the program and the model is skipped", async () => {
	const { worn, sessions } = wearing("claude-code", "fable");
	const answer = await switchPrograms(sessions, ["claude-code"], { program: "claude-code", model: "fable", scope: "named", ids: ["a"] }, ["a"], memoryPendingPrograms());
	expect(answer).toEqual({ switched: [], pending: [], skipped: [{ id: "a", reason: "already on claude-code with fable" }], failed: [] });
	expect(worn.configured).toEqual([]);
});

type Configured = { id: string; setting: string; value: string | null; targetModel?: { value: string } };

const arrivalWorld = async (fence: readonly string[] | null) => {
	const kit = conversationTestKit();
	const { delegation } = createProfileWorkers(profile(), { namespace: "fixers", environment: { XDG_STATE_HOME: join(scratch, "state") }, now: () => 0, idleClones: "leave", finishedPrs: "archive", checksRestedWork: false });
	const arrived = await kit.sessions.spawn({ displayName: "Changed role", conversation: { keepAlive: false, prompt: "Fix it" } });
	kit.settle(arrived.id);
	const lead = await kit.sessions.spawn({ displayName: "Lead", refs: [{ kind: "fixers-lead", id: "lead" }], conversation: { keepAlive: false } });
	const world = { busy: false, failure: null as string | null, unreadable: false, onProgram: "claude-code", configured: [] as Configured[], mail: [] as { id: string; body: string }[], ownArrivals: [] as number[], present: true };
	const tend = { sessions: { ...kit.sessions,
		send: async (input: { id: string; body: string }) => { world.mail.push({ id: input.id, body: input.body }); },
		programs: async () => {
			if (world.unreadable) throw new Error("The record could not be read.");
			return { currentProgram: world.onProgram, programs: [] };
		},
		configure: async (input: Configured) => {
			if (world.failure !== null) throw new Error(world.failure);
			if (world.busy) throw new Error(SETTLE_REFUSAL);
			world.configured.push(input);
			if (input.setting === "program" && input.value !== null) world.onProgram = input.value;
		},
	} } as unknown as Tend<unknown, unknown>;
	const station = defineWorkerStation<unknown, unknown>(delegation, {
		id: "fixers",
		title: "Fixers",
		machine: profile().execution.machine(),
		...(fence === null ? {} : { agents: { programs: fence } }),
		arrival: { run: () => { world.ownArrivals.push(world.configured.length); } },
	});
	const ctx = () => ({ sessions: kit.props().filter((session) => world.present || session.id !== arrived.id) }) as unknown as ActionProps;
	const arrive = () => station.arrival!.run(tend, { id: arrived.id, displayName: "Changed role", alive: true }, ctx());
	const pass = () => delegation.applyPending(tend, ctx());
	return { arrived, lead, world, arrive, pass };
};

test("a Tendy that changes role on a program the role runs keeps it", async () => {
	const { world, arrive } = await arrivalWorld(["pi", "claude-code"]);
	await arrive();
	expect(world.configured).toEqual([]);
	expect(world.ownArrivals).toEqual([0]);
});

test("a Tendy that changes role outside the role's fence takes the role's first program, then the role's own arrival runs", async () => {
	const { arrived, world, arrive } = await arrivalWorld(["pi"]);
	await arrive();
	expect(world.configured).toEqual([{ id: arrived.id, setting: "program", value: "pi" }]);
	expect(world.ownArrivals).toEqual([1]);
});

test("a role with no fence switches an arriving Tendy to the first program its machine offers, and leaves one already on any of them", async () => {
	const outside = await arrivalWorld(null);
	outside.world.onProgram = "elsewhere";
	await outside.arrive();
	expect(outside.world.configured).toEqual([{ id: outside.arrived.id, setting: "program", value: "pi" }]);
	const inside = await arrivalWorld(null);
	inside.world.onProgram = "codex";
	await inside.arrive();
	expect(inside.world.configured).toEqual([]);
});

test("a busy Tendy the roster does not know switches on the first pass after its turn ends", async () => {
	const { arrived, world, arrive, pass } = await arrivalWorld(["pi"]);
	world.busy = true;
	await arrive();
	expect(world.ownArrivals).toEqual([0]);
	await pass();
	expect(world.configured).toEqual([]);
	world.busy = false;
	await pass();
	expect(world.configured).toEqual([{ id: arrived.id, setting: "program", value: "pi" }]);
	await pass();
	expect(world.configured).toHaveLength(1);
});

test("a pending switch for a Tendy that left the role is dropped", async () => {
	const { world, arrive, pass } = await arrivalWorld(["pi"]);
	world.busy = true;
	await arrive();
	world.present = false;
	await pass();
	world.present = true;
	world.busy = false;
	await pass();
	expect(world.configured).toEqual([]);
});

test("a switch that fails at arrival is told to the role's lead once", async () => {
	const { lead, world, arrive, pass } = await arrivalWorld(["pi"]);
	world.failure = "The program is not installed.";
	await arrive();
	expect(world.ownArrivals).toEqual([0]);
	await pass();
	await pass();
	expect(world.mail).toEqual([{ id: lead.id, body: "Changed role could not move to pi: The program is not installed." }]);
});

test("the role's own arrival still runs when the switch throws", async () => {
	const { world, arrive } = await arrivalWorld(["pi"]);
	world.unreadable = true;
	await arrive();
	expect(world.ownArrivals).toEqual([0]);
});

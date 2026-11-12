import { StoppedPassError } from "../../../../apps/daemon/src/stations/pass-handle";
import { stationIoFixture } from "../testing/station-io";
import { conversationTestKit } from "tend/testing";
import { expect, test } from "bun:test";

import { admissionOf } from "./delegation-admission";
import { createModelCatalog } from "./model-catalog";
import { createWorkerLaunches } from "./worker-launch";
import type { WorkerLaunch, RosterEntry } from "./worker-roster";
import type { WorkerTend } from "./worker-tend";
import { admissionPolicyOf } from "./profile-workers";
import { createWorkflowProfile } from "./workflow-profile";

const policy = () => admissionPolicyOf(createWorkflowProfile({
	machine: "local", program: "opencode", repositories: ["brianjmeier/tend"],
	login: "brianjmeier", gcloudAuth: false, tunnels: false,
}, stationIoFixture().io));

const persisted = (launch: WorkerLaunch): RosterEntry => ({
	slot: "old-slot", role: "frontline", origin: { kind: "user" }, supervisor: null,
	root: "old-slot", goal: "Finish the old accepted job", launch,
});

type HarnessOptions = {
	changePolicy?: (current: ReturnType<typeof policy>) => ReturnType<typeof policy>;
	sessions?: { id: string; displayName: string; alive: boolean; conversation: { program: string; status: "idle"; revision: number; epoch: number; pendingRequests: number; asks: { waiting: number; open: number } } }[];
	agentInfo?: (input: { id: string; program: string }) => Promise<unknown>;
	prepare?: () => Promise<void>;
	spawn?: (input: Parameters<ReturnType<typeof conversationTestKit>["sessions"]["spawn"]>[0]) => Promise<{ id: string }>;
	onSpawn?: (drop: () => void) => void;
};

const harness = (initial: RosterEntry[], options: HarnessOptions) => {
	let entries = initial;
	const prepared: unknown[] = [];
	const spawned: unknown[] = [];
	const letGo: string[] = [];
	const validated: unknown[] = [];
	let managed: Promise<unknown> | undefined;
	const basePolicy = policy();
	const currentPolicy = options.changePolicy?.(basePolicy) ?? basePolicy;
	const admission = admissionOf(currentPolicy);
	const catalog = createModelCatalog(admission);
	const launches = createWorkerLaunches({
		roster: {
			entries: async () => entries,
			mutate: async (change) => { const next = change(entries); entries = next.entries; return next.result; },
			archivedGoalOf: async () => undefined,
			archivedOf: async () => undefined,
			patch: async (slot, change) => { entries = entries.map((row) => row.slot === slot ? change(row) : row); },
		},
		admission,
		catalog: {
			...catalog,
			validateModel: async (...args: Parameters<typeof catalog.validateModel>) => {
				const [, , program, model] = args;
				validated.push({ program, model });
				await catalog.validateModel(...args);
			},
		},
		workspacesFor: () => ({
			prepare: async (request: unknown) => { prepared.push(request); await options.prepare?.(); return { checkout: "/clones/old-slot", repository: "tend", branch: "main", created: true }; },
			remove: async () => {},
		}) as never,
		now: () => "2026-09-28T00:00:00.000Z",
		createSlot: () => "new-slot",
		depthLimit: undefined,
		thinkingLevel: undefined,
		reconcile: async () => ({}) as never,
		discard: async () => {},
	});
	const tend = {
		sessions: {
			spawn: async (input: Parameters<ReturnType<typeof conversationTestKit>["sessions"]["spawn"]>[0]) => { spawned.push(input); options.onSpawn?.(() => { entries = []; }); return options.spawn?.(input) ?? { id: "session-1" }; },
			archive: async (id: string) => { letGo.push(`archive ${id}`); },
			delete: async (id: string) => { letGo.push(`delete ${id}`); },
			draw: async () => {},
			...(options.agentInfo === undefined ? {} : { agentInfo: options.agentInfo }),
		},
		manage: (work: () => { result: Promise<unknown> }) => { managed = work().result; return managed; },
	} as unknown as WorkerTend;
	return { launches, tend, managed: () => managed, prepared, spawned, letGo, validated, entries: () => entries };
};

const resume = (entry: RosterEntry, options: HarnessOptions = {}) => {
	const { launches, tend, managed, ...recorded } = harness([entry], options);
	launches.scheduleLaunch(tend, { sessions: options.sessions ?? [] }, entry.slot);
	return { outcome: managed()!, ...recorded };
};

const laneLaunch = { role: "background" as const, goal: "Review PR #12", origin: { kind: "station" as const, stationId: "fixers", goal: "Review PR #12" }, workspace: { mode: "isolated" as const, repository: "tend", branch: "feature" } };

test("a lane launch that selects nothing spawns with no program, model or effort: the daemon's agent policy decides", async () => {
	const { launches, tend, spawned, entries } = harness([], {});
	await launches.delegate(tend, { sessions: [] }, laneLaunch);
	expect(spawned).toHaveLength(1);
	const conversation = (spawned[0] as { conversation: Record<string, unknown> }).conversation;
	expect(conversation).not.toHaveProperty("program");
	expect(conversation).not.toHaveProperty("model");
	expect(conversation).not.toHaveProperty("thinkingLevel");
	expect(entries()[0]!.recipe).toEqual({ workspace: { mode: "isolated", repository: "tend", branch: "feature" } });
});

test("a lane launch that selects a program, model and effort spawns on exactly that selection", async () => {
	const { launches, tend, spawned, entries } = harness([], {});
	await launches.delegate(tend, { sessions: [] }, { ...laneLaunch, program: "claude-code", model: "anthropic/us/claude-opus-5-5", thinkingLevel: "high" });
	expect(spawned[0]).toMatchObject({ conversation: {
		program: "claude-code", model: { provider: "anthropic", modelId: "us/claude-opus-5-5" }, thinkingLevel: "high",
	} });
	expect(entries()[0]!.recipe).toMatchObject({ program: "claude-code", model: "anthropic/us/claude-opus-5-5", thinkingLevel: "high" });
});

test("a draft accepted on the own account still starts there after the account policy changes during cloning", async () => {
	const entered = Promise.withResolvers<void>();
	const release = Promise.withResolvers<void>();
	const kit = conversationTestKit();
	let policyAccount = "own";
	const { outcome } = resume(persisted({
		workspace: { mode: "isolated", repository: "tend" }, program: "opencode", account: "own", interactive: true,
	}), {
		prepare: async () => { entered.resolve(); await release.promise; },
		spawn: (input) => {
			if (input.conversation === undefined) throw new Error("A worker launch spawns a running conversation.");
			return kit.sessions.spawn({ ...input, conversation: { ...input.conversation, account: input.conversation.account ?? policyAccount } });
		},
	});
	await entered.promise;
	policyAccount = "changed";
	release.resolve();
	await outcome;
	expect(kit.conversations[0]?.details.account).toBe("own");
});

test("an accepted launch with no program resumes with no program and keeps its stored model", async () => {
	const launch: WorkerLaunch = {
		workspace: { mode: "isolated", repository: "tend" },
		model: "opencode-go/gpt-5.6-luna",
	};
	const { outcome, prepared, spawned, validated, entries } = resume(persisted(launch));
	await expect(outcome).resolves.toEqual({ sessionId: "session-1", slot: "old-slot" });
	expect(validated).toEqual([{ program: undefined, model: "opencode-go/gpt-5.6-luna" }]);
	expect(prepared).toHaveLength(1);
	expect(spawned).toHaveLength(1);
	expect(spawned[0]).toMatchObject({ conversation: { model: { provider: "opencode-go", modelId: "gpt-5.6-luna" } } });
	expect((spawned[0] as { conversation: object }).conversation).not.toHaveProperty("program");
	expect(entries()[0]!.sessionId).toBe("session-1");
});

test("replay refuses an unoffered stored program before provisioning", async () => {
	const { outcome, prepared, spawned, entries } = resume(persisted({
		workspace: { mode: "isolated", repository: "tend" }, program: "pi",
	}), { changePolicy: (current) => ({ ...current, offeredPrograms: ["opencode"] }) });
	await expect(outcome).rejects.toThrow('Workers does not offer the program "pi"');
	expect(prepared).toEqual([]);
	expect(spawned).toEqual([]);
	expect(entries()[0]!.launchFailure?.message).toContain('Workers does not offer the program "pi"');
});

test("an explicitly accepted program keeps its model when the live catalog changes before provisioning", async () => {
	let catalogReads = 0;
	const { outcome, prepared, spawned, validated } = resume(persisted({
		workspace: { mode: "isolated", repository: "tend" },
		program: "opencode", model: "opencode-go/accepted",
	}), {
		sessions: [{ id: "live-open", displayName: "OpenCode", alive: true, conversation: { program: "opencode", status: "idle", revision: 1, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } } }],
		agentInfo: async ({ id, program }) => {
			catalogReads++;
			return {
				status: "ok", sourceProgram: program, sourceSessionId: id,
				models: { models: [{ value: "opencode-go/new", label: "New", provider: "opencode-go", id: "new" }] },
				thinkingLevels: { levels: ["off"] },
			};
		},
	});
	await expect(outcome).resolves.toEqual({ sessionId: "session-1", slot: "old-slot" });
	expect(validated).toEqual([]);
	expect(catalogReads).toBe(0);
	expect(prepared).toHaveLength(1);
	expect(spawned[0]).toMatchObject({ conversation: {
		program: "opencode", model: { provider: "opencode-go", modelId: "accepted" },
	} });
});

test("replay refuses a stored model removed from policy without provisioning", async () => {
	const { outcome, prepared, spawned } = resume(persisted({
		workspace: { mode: "isolated", repository: "tend" }, model: "pi-only/model",
	}), { changePolicy: (current) => ({ ...current, resolveModel: () => undefined }) });
	await expect(outcome).rejects.toThrow("The worker model is refused by policy.");
	expect(prepared).toEqual([]);
	expect(spawned).toEqual([]);
});

test("a recipe still needs an admitted repository", async () => {
	const launch: WorkerLaunch = { workspace: { mode: "isolated", repository: "tend" }, model: "pi-only/model" };
	const noRepository = resume(persisted(launch), {
		changePolicy: (current) => ({ ...current, defaultRepository: undefined, allowedRepositories: [], resolveModel: () => undefined }),
	});
	await expect(noRepository.outcome).rejects.toThrow("The managed workspace repository is not allowed.");
	expect(noRepository.prepared).toEqual([]);
});

test("a delegated Worker's first message is its delegator's goal word for word — no supervisor, protocol or monitor text rides it", async () => {
	const supervised = { ...persisted({ workspace: { mode: "isolated", repository: "tend" }, program: "opencode" }), role: "background" as const, supervisor: "sess-boss" };
	const { outcome, spawned } = resume(supervised);
	await outcome;
	expect(spawned[0]).toMatchObject({ conversation: { prompt: "Finish the old accepted job", keepAlive: false } });
});

test("a supervisor that is one of Workers' own sessions parents its Worker; one present only through a hosted stage stays its roster supervisor and parents nothing", async () => {
	const boss = { ...persisted({ workspace: { mode: "conversation" } }), slot: "boss-slot", root: "boss-slot", sessionId: "sess-boss" };
	const supervised = { ...persisted({ workspace: { mode: "isolated", repository: "tend" }, program: "opencode" }), role: "background" as const, supervisor: "sess-boss" };
	const spawnUnder = async (session: { id: string; displayName: string; alive: boolean; hostedIn?: string }) => {
		const { launches, tend, managed, spawned, entries } = harness([boss, supervised], {});
		launches.scheduleLaunch(tend, { sessions: [session] }, supervised.slot);
		await managed();
		return { spawned, supervisor: entries().find((entry) => entry.slot === supervised.slot)!.supervisor };
	};
	const own = await spawnUnder({ id: "sess-boss", displayName: "boss", alive: true });
	expect(own.spawned[0]).toMatchObject({ parent: "sess-boss" });
	const staged = await spawnUnder({ id: "sess-boss", displayName: "boss", alive: true, hostedIn: "workers-node-review" });
	expect(staged.spawned[0]).not.toHaveProperty("parent");
	expect(staged.supervisor).toBe("sess-boss");
});

test("a New worker draft let go while its session was spawning takes that session down with it: deleted where it stands", async () => {
	const draft = { ...persisted({ workspace: { mode: "conversation" }, program: "opencode", interactive: true }), provisional: true };
	const { outcome, spawned, letGo, entries } = resume(draft, { onSpawn: (drop) => drop() });
	await expect(outcome).resolves.toBeUndefined();
	expect(spawned[0]).toMatchObject({ unlisted: true, conversation: { keepAlive: true } });
	expect(letGo).toEqual(["delete session-1"]);
	expect(entries()).toEqual([]);
});

const stoppedPass = () => new StoppedPassError("The workers loop pass was stopped; its Tend handle refuses every further call.", "workers", new Error("The pass ran long."));
const stoppingFirst = (stops: number) => {
	let left = stops;
	const isolated = persisted({ workspace: { mode: "isolated", repository: "tend" } });
	return harness([isolated], { prepare: async () => { if (left > 0) { left -= 1; throw stoppedPass(); } } });
};

test("a launch stopped with its loop pass records no failure, and the next live pass launches it", async () => {
	const { launches, tend, managed, entries } = stoppingFirst(1);
	launches.scheduleLaunch(tend, { sessions: [] }, "old-slot");
	await expect(managed()!).rejects.toThrow("loop pass was stopped");
	expect(entries()[0]!.launchFailure).toBeUndefined();

	launches.resumeLaunches(tend, { sessions: [] }, entries());

	await expect(managed()!).resolves.toEqual({ sessionId: "session-1", slot: "old-slot" });
	expect(entries()[0]).toMatchObject({ sessionId: "session-1" });
	expect(entries()[0]!.launchFailure).toBeUndefined();
});

test("a launch stopped twice is retried only once: the second stop is its recorded failure", async () => {
	const { launches, tend, managed, entries } = stoppingFirst(2);
	launches.scheduleLaunch(tend, { sessions: [] }, "old-slot");
	await expect(managed()!).rejects.toThrow("loop pass was stopped");
	launches.resumeLaunches(tend, { sessions: [] }, entries());

	await expect(managed()!).rejects.toThrow("loop pass was stopped");

	expect(entries()[0]!.launchFailure?.message).toContain("loop pass was stopped");
});

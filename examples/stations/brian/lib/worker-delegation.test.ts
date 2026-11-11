import { NO_FALLBACKS } from "./provider-retry"
import { memoryPendingPrograms } from "./pending-programs";
import { releaseLeasesOf } from "./lease-release";
import { NO_RULES } from "./merge-rules";
import type { Holder, LeaseBook } from "./pr-leases";
import { stationIoFixture } from "../testing/station-io";
import { expect, test } from "bun:test"

import { admissionPolicyOf } from "./profile-workers"
import type { Naming } from "./conversation-naming"
import { createWorkerDelegation, projectWorkers, type WorkerTend } from "./worker-delegation"
import { createWorkflowProfile } from "./workflow-profile"
import type { WorkflowSettings } from "./workflow-settings"

const EXAMPLE_WORKFLOW_SETTINGS: WorkflowSettings = {
	machine: "dev-example",
	login: "brianjmeier",
	repositories: ["example-org/monorepo", "example-org/ai-sharing", "brianjmeier/michiadas", "brianjmeier/tend"],
	namingModel: "litellm/openai/us/gpt-5.6-luna",
	agentShell: "nix develop --command",
	gcloudAuth: true,
	tunnels: true,
}

test("automatic naming sends a name-only identity so the session subtitle is preserved", async () => {
	const fixture = stationIoFixture();
	let entries: any[] = [{
		slot: "slot-1", sessionId: "sess-1", role: "frontline", origin: { kind: "user" },
		supervisor: null, root: "slot-1", depth: 0, goal: "Keep the authored subtitle", state: "running",
	}]
	const roster = {
		entries: async () => entries,
		mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => {
			const next = change(entries); entries = next.entries; return next.result
		},
		patch: async (slot: string, change: (entry: any) => any) => { entries = entries.map((entry) => entry.slot === slot ? change(entry) : entry) },
	}
	const renamed: unknown[] = []
	const sessions = new Proxy({
		messages: async () => ({ messages: [], nextRevision: 0 }),
		rename: async (id: string, identity: unknown) => { renamed.push({ id, identity }) },
		transcript: async () => ({ items: [{ item: { role: "user", parts: [{ kind: "text", text: "Name this work" }] } }] }),
	}, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => ({}) })
	const tend = { sessions } as unknown as WorkerTend
	const delegation = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {}, createSlot: fixture.io.newId,
		roster: roster as never,
		cleanup: { intents: async () => [], mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => change([]).result } as never,
		workspacesAt: () => ({}) as never, settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [], workspacesFor: () => new Proxy({ list: async () => [], pruneSpares: async () => {} }, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => undefined }) as never,
		namerFor: () => ({ name: async () => ({ title: "A literal name", settled: true, trouble: null }) }),
		now: () => new Date(fixture.clock.now()).toISOString(),
		policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
	})
	const ctx = { sessions: [{ id: "sess-1", displayName: "Old", subtitle: "Keep me", alive: true, conversation: { status: "idle", revision: 2, epoch: 1, pendingRequests: 0 } } as never] }
	await delegation.reconcile(tend, ctx)
	await delegation.reconcile(tend, ctx)
	expect(renamed).toEqual([{ id: "sess-1", identity: { displayName: "A literal name" } }])
})

test("an arrival's or a verb's settle never names a lane nor stamps its rest: a lane gone between the activation's sessions and the transcript read fails nothing, and the loop's reconcile still names it and stamps its rest, once each", async () => {
	const fixture = stationIoFixture();
	let entries: any[] = [{
		slot: "slot-1", sessionId: "sess-gone", role: "background", origin: { kind: "user" },
		supervisor: null, root: "slot-1", depth: 1, goal: "Report and return", state: "running",
	}]
	const roster = {
		entries: async () => entries,
		mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => {
			const next = change(entries); entries = next.entries; return next.result
		},
		patch: async (slot: string, change: (entry: any) => any) => { entries = entries.map((entry) => entry.slot === slot ? change(entry) : entry) },
	}
	const read: string[] = []
	const sessions = new Proxy({
		messages: async () => ({ messages: [], nextRevision: 0 }),
		transcript: async ({ id }: { id: string }) => { read.push(id); throw new Error(`The session "${id}" does not exist.`) },
	}, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => ({}) })
	const tend = { sessions } as unknown as WorkerTend
	const warnings: string[] = []
	const delegation = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: (line) => { warnings.push(line) }, createSlot: fixture.io.newId,
		roster: roster as never,
		cleanup: { intents: async () => [], mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => change([]).result } as never,
		workspacesAt: () => ({}) as never, settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [], workspacesFor: () => new Proxy({ list: async () => [], pruneSpares: async () => {} }, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => undefined }) as never,
		namerFor: () => ({ name: async () => ({ title: "Never asked", settled: true, trouble: null }) }),
		now: () => new Date(fixture.clock.now()).toISOString(),
		policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
	})
	const ctx = { sessions: [{ id: "sess-gone", displayName: "worker:slot-1 · Report and return", alive: false, conversation: { status: "idle", revision: 12, epoch: 1, pendingRequests: 0 } } as never] }
	await delegation.settle(tend, ctx)
	expect(read).toEqual([])
	await delegation.reconcile(tend, ctx)
	expect(read).toEqual(["sess-gone", "sess-gone"])
	await expect(delegation.reconcile(tend, ctx)).resolves.toHaveProperty("summary.leaving", 0)
	await delegation.reconcile(tend, ctx)
	await delegation.reconcile(tend, ctx)
	expect(warnings).toEqual(['Worker naming failed for slot-1: The session "sess-gone" does not exist.'])
	expect(read).toEqual(["sess-gone", "sess-gone"])
	expect(entries[0].rested).toEqual({ at: new Date(fixture.clock.now()).toISOString(), said: null })
})

test("a reconcile, and a settle behind it, answer while a lane's naming is still out; one naming runs at a time, and the next reconcile names again once it returned", async () => {
	const fixture = stationIoFixture();
	const { roster, read: entries } = rosterOf([{
		slot: "slot-1", sessionId: "sess-1", role: "background", origin: { kind: "user" },
		supervisor: null, root: "slot-1", depth: 1, goal: "Fix the PR", state: "running",
	}])
	const asked: string[] = []
	let answer = (_name: Naming | undefined) => {}
	const tend = { sessions: new Proxy({
		messages: async () => ({ messages: [], nextRevision: 0 }),
		transcript: async () => ({ items: [{ item: { role: "user", parts: [{ kind: "text", text: "Fix the PR" }] } }] }),
		rename: async () => {},
	}, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => ({}) }) } as unknown as WorkerTend
	const delegation = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {}, createSlot: fixture.io.newId,
		roster: roster as never,
		cleanup: { intents: async () => [], mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => change([]).result } as never,
		workspacesAt: () => ({}) as never, settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [], workspacesFor: () => new Proxy({ list: async () => [], pruneSpares: async () => {} }, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => undefined }) as never,
		namerFor: () => ({ name: ({ goal }) => { asked.push(goal); return new Promise((resolve) => { answer = resolve }) } }),
		now: () => new Date(fixture.clock.now()).toISOString(),
		policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
	})
	const ctx = { sessions: [{ id: "sess-1", displayName: "worker:slot-1 · Fix the PR", alive: true, conversation: { status: "idle", revision: 4, epoch: 1, pendingRequests: 0 } } as never] }
	await delegation.reconcile(tend, ctx)
	await delegation.settle(tend, ctx)
	await delegation.reconcile(tend, ctx)
	expect(asked).toEqual(["Fix the PR"])
	expect(entries()[0].named).toBeUndefined()
	answer({ title: "Fix the PR", settled: true, trouble: null })
	await delegation.reconcile(tend, ctx)
	expect(entries()[0].named).toMatchObject({ title: "Fix the PR", settled: true })
})

test("launch carries the authored goal as the session subtitle", async () => {
	const fixture = stationIoFixture();
	let entries: any[] = []
	const roster = {
		entries: async () => entries,
		mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => { const next = change(entries); entries = next.entries; return next.result },
		patch: async (slot: string, change: (entry: any) => any) => { entries = entries.map((entry) => entry.slot === slot ? change(entry) : entry) },
	}
	const spawned: any[] = []
	const sessions = new Proxy({
		messages: async () => ({ messages: [], nextRevision: 0 }),
		spawn: async (input: unknown) => { spawned.push(input); return { id: "sess-1" } },
		draw: async () => {},
	}, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => ({}) })
	const tend = { sessions } as unknown as WorkerTend
	const delegation = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {},
		roster: roster as never,
		cleanup: { intents: async () => [], mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => change([]).result } as never,
		workspacesAt: () => ({}) as never, settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [], workspacesFor: () => ({}) as never,
		createSlot: () => "slot-1",
		now: () => new Date(fixture.clock.now()).toISOString(),
		policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
	})
	await delegation.delegate(tend, { sessions: [] }, { role: "frontline", goal: "Keep the station workspace healthy", origin: { kind: "user" }, workspace: { mode: "attached", cwd: "/work/station" } })
	expect(spawned[0]).toMatchObject({ subtitle: "Keep the station workspace healthy" })
})

test("a new shared checkout is refused before admission", async () => {
	const fixture = stationIoFixture();
	const { roster, read } = rosterOf([])
	const delegation = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {}, createSlot: fixture.io.newId, now: () => new Date(fixture.clock.now()).toISOString(),
		roster: roster as never,
		cleanup: { intents: async () => [], mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => change([]).result } as never,
		workspacesAt: () => ({}) as never, settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [], workspacesFor: () => ({}) as never,
		policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
	})
	const tend = { sessions: {} } as unknown as WorkerTend
	await expect(delegation.delegate(tend, { sessions: [] }, {
		role: "frontline", goal: "Use a shared checkout", origin: { kind: "user" },
		workspace: { mode: "shared", branch: "main" },
	})).rejects.toThrow("New Workers require a private isolated clone.")
	expect(read()).toEqual([])
})

test("a selected OpenCode route cannot be refused by Pi's catalog; refusal and replay leave one workspace and session", async () => {
	const fixture = stationIoFixture();
	let entries: any[] = []
	const roster = {
		entries: async () => entries,
		mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => { const next = change(entries); entries = next.entries; return next.result },
		patch: async (slot: string, change: (entry: any) => any) => { entries = entries.map((entry) => entry.slot === slot ? change(entry) : entry) },
	}
	let prepared = 0
	const spawned: any[] = []
	const tend = { sessions: {
		agentInfo: async ({ id, program }: { id: string; program: string }) => {
			expect(id).toBe("sess-pi")
			return { status: "ok", sourceProgram: program, sourceSessionId: id, models: { models: [{ value: "litellm/pi-only", label: "Pi only", provider: "litellm", id: "pi-only" }] }, thinkingLevels: { levels: ["off"] } }
		},
		spawn: async (input: unknown) => { spawned.push(input); return { id: "sess-open" } },
		draw: async () => {},
	} } as unknown as WorkerTend
	const policy = admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io))
	const delegation = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {}, now: () => new Date(fixture.clock.now()).toISOString(),
		roster: roster as never,
		cleanup: { intents: async () => [], mutate: async () => undefined } as never,
		workspacesAt: () => ({}) as never, settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [], workspacesFor: () => ({
			prepare: async ({ repository, branch }: { repository: string; branch: string }) => {
				prepared++
				return { checkout: "/clones/open", repository, branch, created: true }
			},
			remove: async () => {},
		}) as never,
		createSlot: () => "slot-open",
		policy,
	})
	const ctx = { sessions: [{ id: "sess-pi", displayName: "Pi", alive: true, conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0 } }] } as never
	const input = { role: "frontline" as const, goal: "A Go reply", origin: { kind: "user" as const }, program: "opencode", model: "opencode-go/gpt-5.6-luna", requestId: "one-start", workspace: { mode: "isolated" as const, repository: "tend" } }
	await expect(delegation.delegate(tend, ctx, { ...input, program: "pi" })).rejects.toThrow("Unknown or disallowed configured model")
	expect(entries).toEqual([])
	expect(prepared).toBe(0)
	expect(spawned).toEqual([])
	const refusing = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {}, createSlot: fixture.io.newId, now: () => new Date(fixture.clock.now()).toISOString(),
		roster: roster as never,
		cleanup: { intents: async () => [], mutate: async () => undefined } as never,
		workspacesAt: () => ({}) as never, settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [], workspacesFor: () => { throw new Error("policy refusal must precede a workspace") },
		policy: { ...policy, resolveModel: (route) => route === "blocked/model" ? undefined : policy.resolveModel(route) },
	})
	await expect(refusing.delegate(tend, ctx, { ...input, model: "blocked/model" })).rejects.toThrow("The worker model is refused by policy")
	expect(entries).toEqual([])
	const first = await delegation.delegate(tend, ctx, input)
	const replay = await delegation.delegate(tend, ctx, input)
	expect(replay).toEqual(first)
	expect(prepared).toBe(1)
	expect(spawned).toHaveLength(1)
	expect(spawned[0].conversation).toMatchObject({ program: "opencode", model: { provider: "opencode-go", modelId: "gpt-5.6-luna" } })
	expect(entries).toHaveLength(1)
	expect(entries[0].recipe).toMatchObject({ program: "opencode", model: input.model })
	const defaulting = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {}, now: () => new Date(fixture.clock.now()).toISOString(),
		roster: roster as never,
		cleanup: { intents: async () => [], mutate: async () => undefined } as never,
		workspacesAt: () => ({}) as never, settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [], workspacesFor: () => { throw new Error("an attached workspace needs no provisioning") },
		createSlot: () => "slot-default",
		policy: { ...policy, resolveModel: requested => requested ?? "litellm/pi-only" },
	})
	await defaulting.delegate(tend, ctx, { role: "frontline", goal: "Use OpenCode's own default", origin: { kind: "user" }, program: "opencode", workspace: { mode: "attached", cwd: "/work/open" } })
	expect(spawned[1].conversation.program).toBe("opencode")
	expect(spawned[1].conversation).not.toHaveProperty("model")
	expect(entries[1].recipe).not.toHaveProperty("model")
	const aliases = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {}, now: () => new Date(fixture.clock.now()).toISOString(),
		roster: roster as never,
		cleanup: { intents: async () => [], mutate: async () => undefined } as never,
		workspacesAt: () => ({}) as never, settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [], workspacesFor: () => { throw new Error("an attached workspace needs no provisioning") },
		createSlot: () => "slot-claude",
		policy,
	})
	await expect(aliases.delegate(tend, ctx, { role: "frontline", goal: "Pi alias", origin: { kind: "user" }, program: "pi", model: "sonnet", workspace: { mode: "attached", cwd: "/work/pi" } })).rejects.toThrow("refused by policy")
	await aliases.delegate(tend, ctx, { role: "frontline", goal: "Claude alias", origin: { kind: "user" }, program: "claude-code", model: "sonnet", workspace: { mode: "attached", cwd: "/work/claude" } })
	expect(spawned[2].conversation).toMatchObject({ program: "claude-code", model: { modelId: "sonnet" } })
})

test("a Worker delegated on a ticket wears the ref from spawn: it rides the durable launch recipe, is bounded like the daemon bounds it, and is absent when none was given", async () => {
	const fixture = stationIoFixture();
	let entries: any[] = []
	const roster = {
		entries: async () => entries,
		mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => { const next = change(entries); entries = next.entries; return next.result },
		patch: async (slot: string, change: (entry: any) => any) => { entries = entries.map((entry) => entry.slot === slot ? change(entry) : entry) },
	}
	const spawned: any[] = []
	const sessions = new Proxy({
		messages: async () => ({ messages: [], nextRevision: 0 }),
		spawn: async (input: unknown) => { spawned.push(input); return { id: `sess-${spawned.length}` } },
		draw: async () => {},
	}, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => ({}) })
	const tend = { sessions } as unknown as WorkerTend
	let slots = 0
	const delegation = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {},
		roster: roster as never,
		cleanup: { intents: async () => [], mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => change([]).result } as never,
		workspacesAt: () => ({}) as never, settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [], workspacesFor: () => ({}) as never,
		createSlot: () => `slot-${++slots}`,
		now: () => new Date(fixture.clock.now()).toISOString(),
		policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
	})
	const ref = { kind: "ticket", id: "THE-1", url: "https://linear.app/the/issue/THE-1", target: { station: "backlog", desk: "THE-1" } }
	await delegation.delegate(tend, { sessions: [] }, { role: "frontline", goal: "Build ticket THE-1", origin: { kind: "station", stationId: "backlog", goal: "Build ticket THE-1" }, workspace: { mode: "attached", cwd: "/work/the-1" }, refs: [ref] })
	expect(spawned[0]).toMatchObject({ refs: [ref] })
	expect(entries[0].recipe ?? entries[0].launch).toMatchObject({ refs: [ref] })

	await delegation.delegate(tend, { sessions: [] }, { role: "frontline", goal: "No ticket", origin: { kind: "user" }, workspace: { mode: "attached", cwd: "/work/none" }, refs: [] })
	expect("refs" in spawned[1]).toBe(false)
	expect(projectWorkers(entries, []).workers.map((worker) => worker.launchTicket)).toEqual(["THE-1", undefined])

	await expect(delegation.delegate(tend, { sessions: [] }, { role: "frontline", goal: "Bad ref", origin: { kind: "user" }, workspace: { mode: "attached", cwd: "/work/bad" }, refs: [{ kind: "Ticket!", id: "x" }] })).rejects.toThrow("not a lowercase word")
	await expect(delegation.delegate(tend, { sessions: [] }, { role: "frontline", goal: "Posing as the lead", origin: { kind: "user" }, workspace: { mode: "attached", cwd: "/work/lead" }, refs: [{ kind: "project", id: "p1" }, { kind: "project-lead", id: "p1" }] })).rejects.toThrow("A lead's role is its station's to give")
	await expect(delegation.delegate(tend, { sessions: [] }, { role: "frontline", goal: "Posing as a station lead", origin: { kind: "user" }, workspace: { mode: "attached", cwd: "/work/lead" }, refs: [{ kind: "fixers-lead", id: "lead" }] })).rejects.toThrow("A lead's role is its station's to give")
	expect(spawned).toHaveLength(2)
	await expect(delegation.delegate(tend, { sessions: [] }, { role: "frontline", goal: "Too many",origin: { kind: "user" }, workspace: { mode: "attached", cwd: "/work/many" }, refs: Array.from({ length: 9 }, (_, index) => ({ kind: "ticket", id: `THE-${index}` })) })).rejects.toThrow("at most 8 refs")
})


import { WorkspacePreservedError } from "./managed-workspaces"
const SAME_NAMED_STATIONS = { backlog: "backlog", fixers: "fixers", reviewers: "reviewers", retrospective: "retrospective", upkeep: "upkeep" }

const isolated = (slot: string) => ({ mode: "isolated" as const, cwd: `/clones/${slot}`, repository: "tend", branch: "main" })
const rosterOf = (initial: any[], archived: any[] = []) => {
	let entries = initial
	return {
		read: () => entries,
		roster: {
			entries: async () => entries,
			archivedOf: async (id: string) => archived.find((entry) => entry.slot === id || entry.sessionId === id),
			archivedGoalOf: async (slot: string) => archived.find((entry) => entry.slot === slot)?.goal,
			mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => { const next = change(entries); entries = next.entries; return next.result },
			patch: async (slot: string, change: (entry: any) => any) => { entries = entries.map((entry) => entry.slot === slot ? change(entry) : entry) },
		},
	}
}
const cleanupOf = () => {
	let intents: any[] = []
	return { intents: async () => intents, mutate: async (change: (current: any[]) => { intents: any[]; result: unknown }) => { const next = change(intents); intents = next.intents; return next.result } }
}
const cleaning = async (delegation: ReturnType<typeof createWorkerDelegation>, tend: WorkerTend, sessions: never[]) => {
	const runs: Promise<unknown>[] = []
	const running = { ...tend, manage: (start: () => { result: Promise<unknown> }) => { const { result } = start(); runs.push(result); return result } } as unknown as WorkerTend
	await delegation.reconcile(running, { sessions })
	await Promise.allSettled(runs)
}
const clonesOf = (slots: string[]) => {
	const onDisk = new Set(slots)
	const discarded: string[] = []
	return {
		discarded,
		workspaces: new Proxy({
			list: async () => [...onDisk],
			pruneSpares: async () => {},
			inspectCleanup: async (slot: string) => ({ slot, checkout: `/clones/${slot}`, status: "clean", reason: "No local file changes or commits outside the recorded origin refs.", fragment: "clean" }),
			remove: async (slot: string, options?: { discardLocalWork: true }) => {
				if (options?.discardLocalWork !== true) throw new WorkspacePreservedError({ slot, checkout: `/clones/${slot}`, status: "preserved", reason: "The checkout contains changed, untracked, or ignored files.", fragment: "changed or untracked files" })
				onDisk.delete(slot); discarded.push(slot)
			},
		}, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => undefined }),
	}
}
const clonesOn = (slots: string[]) => {
	const onDisk = new Set(slots)
	const removed: string[] = []
	return {
		onDisk,
		removed,
		workspaces: new Proxy({
			list: async () => [...onDisk],
			pruneSpares: async () => {},
			remove: async (slot: string) => { onDisk.delete(slot); removed.push(slot) },
		}, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => undefined }),
	}
}
const glance = (id: string) => ({ id, displayName: id, alive: true, conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0 } })
const worker = (slot: string, sessionId: string, over: Record<string, unknown> = {}) => ({
	slot, sessionId, role: "frontline", origin: { kind: "user" }, supervisor: null, root: slot, goal: `Do ${slot}`, workspace: isolated(slot), ...over,
})

const standing = (entries: any[], archived: any[] = [], releaseLeases: (tend: WorkerTend, sessionId: string) => Promise<void> = async () => {}, clones: { workspaces: unknown; discarded: string[] } = clonesOf(entries.map((entry) => entry.slot))) => {
	const fixture = stationIoFixture();
	const { roster, read } = rosterOf(entries, archived)
	const dropped: string[] = []
	const delegation = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async (slot) => { dropped.push(slot) }, warn: () => {}, createSlot: fixture.io.newId,
		roster: roster as never,
		cleanup: cleanupOf() as never,
		workspacesFor: () => clones.workspaces as never,
		workspacesAt: () => clones.workspaces as never,
		settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [],
		now: () => new Date(fixture.clock.now()).toISOString(),
		policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
	})
	const isOnBoard = (entry: { sessionId?: string; archived?: boolean }) => entry.sessionId !== undefined && entry.archived !== true
	const ctx = { sessions: entries.filter(isOnBoard).map((entry) => glance(entry.sessionId)) as never[] }
	const deleted: string[] = []
	const sessions = new Proxy({
		archive: async (id: string) => { await delegation.remove(tend, { reason: "archive", session: { id, displayName: id, alive: false } }, ctx) },
		delete: async (id: string) => { deleted.push(id); await delegation.remove(tend, { reason: "delete", session: { id, displayName: id, alive: false } }, ctx) },
		messages: async () => ({ messages: [], revision: 0 }),
	}, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => ({}) })
	const tend = { sessions, manage: () => new Promise(() => {}) } as unknown as WorkerTend
	const retired: string[] = []
	delegation.onSlotRetired(async (_tend, slot) => { retired.push(slot) })
	const cleanedUp = () => cleaning(delegation, tend, read().filter(isOnBoard).map((entry) => glance(entry.sessionId)) as never[])
	return { delegation, tend, ctx, read, retired, deleted, discarded: clones.discarded, cleanedUp, dropped }
}

test("archiving a Worker takes its background subworker along through the lifecycle path; a clone with work of its own stays with each archived record, and nothing is discarded", async () => {
	const { delegation, tend, ctx, read, discarded, cleanedUp } = standing([
		worker("a", "sess-a"),
		worker("b", "sess-b", { role: "background", supervisor: "sess-a", root: "a" }),
		worker("c", "sess-c"),
	])
	await delegation.archiveMany(tend, ctx, { workers: [{ by: "sessionId", id: "sess-a", reach: "worker", skipRunning: false }] }, { kind: "user" })
	await delegation.drainLeaving(tend, ctx)
	await cleanedUp()
	expect(discarded).toEqual([])
	const after = read()
	expect(after.filter((entry) => entry.archived === true).map((entry) => entry.slot).sort()).toEqual(["a", "b"])
	expect(after.filter((entry) => entry.archived === true).every((entry) => entry.cloneRetention?.fragment === "changed or untracked files")).toBe(true)
	expect(after.find((entry) => entry.slot === "c").archived).toBeUndefined()
})

const ASKER: Holder = { kind: "session", id: "sess-asker", name: "asker" }
test("archiving a Worker by its Worker id frees the lease its session holds before the archive answers, and the session asking holds it", async () => {
	let book: LeaseBook = { version: 1, leases: [{ pr: 4337, branch: "brian/b", project: "packs", holder: { kind: "session", id: "sess-b", name: "b" }, since: "2026-11-05T00:00:00.000Z", head: "b".repeat(40), headAt: "2026-11-05T00:00:00.000Z", delegated: [], gates: [], rules: NO_RULES, pending: null, released: [], woke: null, kept: null, hold: null, declined: [] }] }
	const released = releaseLeasesOf({
		book: async () => book,
		release: async (as, pr) => { book = { ...book, leases: book.leases.map((lease) => lease.pr === pr && lease.holder?.id === as ? { ...lease, holder: ASKER } : lease) } },
		warn: () => {},
	})
	const { delegation, tend, ctx } = standing([
		worker("a", "sess-a"),
		worker("b", "sess-b", { role: "background", supervisor: "sess-a", root: "a" }),
	], [], async (_tend, sessionId) => released(sessionId))
	const answer = await delegation.archiveMany(tend, ctx, { workers: [{ by: "workerId", id: "b", reach: "worker", skipRunning: false }] }, { kind: "user" })
	expect(answer.accepted.map((entry) => entry.sessionId)).toEqual(["sess-b"])
	expect(book.leases[0]!.holder).toEqual(ASKER)
})

const KEPT_BECAUSE = "Local commits or stashes are not covered by the recorded origin refs."
const keptWorker = (slot: string, sessionId: string, over: Record<string, unknown> = {}) => worker(slot, sessionId, { archived: true, archivedAt: "2026-11-02T08:03:38.268Z", cloneRetention: { at: "2026-11-02T08:03:38.268Z", reason: KEPT_BECAUSE, fragment: "local commits outside origin" }, ...over })

const keptUntil = (slots: string[], covered: Set<string>) => {
	const onDisk = new Set(slots)
	return {
		onDisk,
		discarded: [] as string[],
		workspaces: new Proxy({
			list: async () => [...onDisk],
			pruneSpares: async () => {},
			dropRebuildable: async () => 2_000_000,
			remove: async (slot: string) => {
				if (!covered.has(slot)) throw new WorkspacePreservedError({ slot, checkout: `/clones/${slot}`, status: "preserved", reason: KEPT_BECAUSE, fragment: "local commits outside origin" })
				onDisk.delete(slot)
			},
		}, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => undefined }),
	}
}

test("archiving a Worker already archived re-checks its kept clone: still kept, it says why, accepts nothing, and frees its build output", async () => {
	const clones = keptUntil(["a", "c"], new Set())
	const { delegation, tend, read } = standing([keptWorker("a", "sess-a"), worker("c", "sess-c")], [], async () => {}, clones)
	const onBoard = { sessions: [{ ...glance("sess-a"), alive: false }, glance("sess-c")] as never[] }
	const answer = await delegation.archiveMany(tend, onBoard, { workers: [{ by: "sessionId", id: "sess-a", reach: "worker", skipRunning: false }] }, { kind: "user" })
	expect(answer.accepted).toEqual([])
	expect(answer.refused).toEqual([])
	expect(answer.alreadyArchived).toEqual([{ slot: "a", sessionId: "sess-a", at: "2026-11-02T08:03:38.268Z", cloneKeptBecause: KEPT_BECAUSE, cloneReclaimed: false, freedBytes: 2_000_000 }])
	expect(answer.said).toBe("It was already archived. Dependencies and build output removed from kept clones freed 2 MB. Its clone is kept: read keptClones.")
	expect(clones.onDisk.has("a")).toBe(true)
	expect(read()[0].cloneRetention).toMatchObject({ reason: KEPT_BECAUSE, freedBytes: 2_000_000 })
})

test("a supervisor re-archiving its archived child whose clone's work landed since reclaims the clone", async () => {
	const clones = keptUntil(["a", "b"], new Set(["b"]))
	const { delegation, tend, read } = standing([worker("a", "sess-a"), keptWorker("b", "sess-b", { role: "background", supervisor: "sess-a", root: "a" })], [], async () => {}, clones)
	const onBoard = { sessions: [glance("sess-a"), { ...glance("sess-b"), alive: false }] as never[] }
	const answer = await delegation.archiveMany(tend, onBoard, { workers: [{ by: "sessionId", id: "sess-b", reach: "worker", skipRunning: false }] }, { kind: "session", sessionId: "sess-a" })
	expect(answer.refused).toEqual([])
	expect(answer.alreadyArchived).toEqual([{ slot: "b", sessionId: "sess-b", at: "2026-11-02T08:03:38.268Z", cloneKeptBecause: null, cloneReclaimed: true, freedBytes: 0 }])
	expect(answer.said).toBe("It was already archived. Its clone's work is on origin now, so the clone is removed.")
	expect(clones.onDisk.has("b")).toBe(false)
	expect(read().find((entry) => entry.slot === "b")).toMatchObject({ archived: true })
	expect(read().find((entry) => entry.slot === "b").cloneRetention).toBeUndefined()
})

test("a session that does not supervise an archived Worker is refused, and its kept clone is not touched", async () => {
	const clones = keptUntil(["a", "b", "c"], new Set(["b"]))
	const { delegation, tend } = standing([worker("a", "sess-a"), keptWorker("b", "sess-b", { role: "background", supervisor: "sess-a", root: "a" }), worker("c", "sess-c")], [], async () => {}, clones)
	const onBoard = { sessions: [glance("sess-a"), { ...glance("sess-b"), alive: false }, glance("sess-c")] as never[] }
	const answer = await delegation.archiveMany(tend, onBoard, { workers: [{ by: "sessionId", id: "sess-b", reach: "worker", skipRunning: false }] }, { kind: "session", sessionId: "sess-c" })
	expect(answer.alreadyArchived).toEqual([])
	expect(answer.refused.map((entry) => entry.workerId)).toEqual(["b"])
	expect(clones.onDisk.has("b")).toBe(true)
})

test("a Worker the roster settled while its session still stands, clone gone, is already archived too, with no clone reason", async () => {
	const { delegation, tend } = standing([worker("a", "sess-a", { archived: true, archivedAt: "2026-11-02T08:00:00.000Z" })])
	const answer = await delegation.archiveMany(tend, { sessions: [glance("sess-a")] as never[] }, { workers: [{ by: "workerId", id: "a", reach: "worker", skipRunning: false }] }, { kind: "user" })
	expect(answer.accepted).toEqual([])
	expect(answer.alreadyArchived).toEqual([{ slot: "a", sessionId: "sess-a", at: "2026-11-02T08:00:00.000Z", cloneKeptBecause: null, cloneReclaimed: false, freedBytes: 0 }])
	expect(answer.said).toBe("It was already archived, so nothing changed.")
})

test("a call mixing the already archived with a real archive accepts the real one and carries no all-archived words", async () => {
	const { delegation, tend, ctx } = standing([keptWorker("a", "sess-a"), worker("c", "sess-c")])
	const answer = await delegation.archiveMany(tend, ctx, { workers: [
		{ by: "sessionId", id: "sess-a", reach: "worker", skipRunning: false },
		{ by: "sessionId", id: "sess-c", reach: "worker", skipRunning: false },
	] }, { kind: "user" })
	expect(answer.accepted.map((entry) => entry.slot)).toEqual(["c"])
	expect(answer.alreadyArchived.map((entry) => entry.slot)).toEqual(["a"])
	expect(answer.said).toBeNull()
})

test("a Worker only the archive file still holds is already archived, not refused", async () => {
	const { delegation, tend, ctx } = standing([worker("c", "sess-c")], [keptWorker("old", "sess-old")])
	const answer = await delegation.archiveMany(tend, ctx, { workers: [{ by: "sessionId", id: "sess-old", reach: "worker", skipRunning: false }] }, { kind: "user" })
	expect(answer.refused).toEqual([])
	expect(answer.alreadyArchived).toEqual([{ slot: "old", sessionId: "sess-old", at: "2026-11-02T08:03:38.268Z", cloneKeptBecause: KEPT_BECAUSE, cloneReclaimed: false, freedBytes: 0 }])
})

test("a supervisor reaching outside its tree is refused even for a Worker already archived", async () => {
	const { delegation, tend, ctx } = standing([keptWorker("a", "sess-a"), worker("c", "sess-c")])
	const answer = await delegation.archiveMany(tend, ctx, { workers: [{ by: "sessionId", id: "sess-a", reach: "worker", skipRunning: false }] }, { kind: "session", sessionId: "sess-c" })
	expect(answer.alreadyArchived).toEqual([])
	expect(answer.refused.map((entry) => entry.workerId)).toEqual(["a"])
})

test("a tree archive under an already archived head still takes the Workers below it", async () => {
	const { delegation, tend } = standing([keptWorker("a", "sess-a"), worker("b", "sess-b", { role: "background", supervisor: "sess-a", root: "a" })])
	const answer = await delegation.archiveMany(tend, { sessions: [{ ...glance("sess-a"), alive: false }, glance("sess-b")] as never[] }, { workers: [{ by: "sessionId", id: "sess-a", reach: "tree", skipRunning: false }] }, { kind: "user" })
	expect(answer.alreadyArchived.map((entry) => entry.slot)).toEqual(["a"])
	expect(answer.accepted.map((entry) => entry.slot)).toEqual(["b"])
})

test("archiveMany marks the whole requested tree leaving, including frontline sub-Workers, and returns before background archive finishes", async () => {
	const fixture = stationIoFixture();
	const entries = [
		worker("a", "sess-a"),
		worker("b", "sess-b", { role: "background", supervisor: "sess-a", root: "a" }),
		worker("front", "sess-front", { role: "frontline", supervisor: "sess-a", root: "a" }),
		worker("c", "sess-c"),
	];
	const { roster, read } = rosterOf(entries);
	const clones = clonesOf(entries.map((entry) => entry.slot));
	const ctx = { sessions: entries.map((entry) => glance(entry.sessionId)) as never[] };
	const firstArchiveMayFinish = Promise.withResolvers<void>();
	const archived: string[] = [];
	const managed: Promise<unknown>[] = [];
	let delegation!: ReturnType<typeof createWorkerDelegation>;
	const tend = {
		sessions: new Proxy({
			archive: async (id: string) => {
				archived.push(id);
				if (archived.length === 1) await firstArchiveMayFinish.promise;
				await delegation.remove(tend as never, { reason: "archive", session: { id, displayName: id, alive: false } }, ctx);
			},
			messages: async () => ({ messages: [], revision: 0 }),
		}, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => ({}) }),
		manage: (start: () => { result: Promise<unknown>; teardown(): void }) => {
			const result = start().result;
			managed.push(result);
			return result;
		},
	} as unknown as WorkerTend;
	delegation = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {}, createSlot: fixture.io.newId,
		roster: roster as never,
		cleanup: { intents: async () => [], mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => change([]).result } as never,
		workspacesFor: () => clones.workspaces as never,
		workspacesAt: () => clones.workspaces as never,
		settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [],
		now: () => new Date(fixture.clock.now()).toISOString(),
		policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
	});

	const answer = await delegation.archiveMany(tend, ctx, { workers: [{ by: "sessionId", id: "sess-a", reach: "tree", skipRunning: false }] }, { kind: "user" });
	expect(answer.refused).toEqual([]);
	expect(answer.accepted.map((entry) => entry.slot).sort()).toEqual(["a", "b", "front"]);
	expect(read().filter((entry) => entry.leaving !== undefined).map((entry) => entry.slot).sort()).toEqual(["a", "b", "front"]);
	expect(read().filter((entry) => entry.archived === true)).toEqual([]);
	expect(archived).toHaveLength(1);
	firstArchiveMayFinish.resolve();
	await Promise.all(managed);
	expect(read().filter((entry) => entry.archived === true).map((entry) => entry.slot).sort()).toEqual(["a", "b", "front"]);
	expect(read().find((entry) => entry.slot === "c")?.archived).toBeUndefined();
})

test("a leaving mark a daemon left behind is drained on the next pass, deepest first, one at a time", async () => {
	const fixture = stationIoFixture();
	const at = "2026-10-09T00:00:00.000Z";
	const entries = [
		worker("a", "sess-a"),
		worker("b", "sess-b", { role: "background", supervisor: "sess-a", root: "a", leaving: { at, reach: "worker", end: "archive" } }),
		worker("c", "sess-c", { role: "background", supervisor: "sess-b", root: "a", leaving: { at, reach: "worker", end: "archive" } }),
	];
	const { roster, read } = rosterOf(entries);
	const clones = clonesOf(entries.map((entry) => entry.slot));
	const ctx = { sessions: entries.map((entry) => glance(entry.sessionId)) as never[] };
	const firstArchiveMayFinish = Promise.withResolvers<void>();
	const firstArchiveStarted = Promise.withResolvers<void>();
	const archived: string[] = [];
	let delegation!: ReturnType<typeof createWorkerDelegation>;
	const tend = {
		sessions: new Proxy({
			archive: async (id: string) => {
				archived.push(id);
				firstArchiveStarted.resolve();
				if (archived.length === 1) await firstArchiveMayFinish.promise;
				await delegation.remove(tend as never, { reason: "archive", session: { id, displayName: id, alive: false } }, ctx);
			},
			messages: async () => ({ messages: [], revision: 0 }),
		}, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => ({}) }),
		manage: (start: () => { result: Promise<unknown>; teardown(): void }) => start().result,
	} as unknown as WorkerTend;
	delegation = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {}, createSlot: fixture.io.newId,
		roster: roster as never,
		cleanup: { intents: async () => [], mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => change([]).result } as never,
		workspacesFor: () => clones.workspaces as never,
		workspacesAt: () => clones.workspaces as never,
		settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [],
		now: () => new Date(fixture.clock.now()).toISOString(),
		policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
	});

	const draining = delegation.drainLeaving(tend, ctx);
	await firstArchiveStarted.promise;
	expect(archived).toEqual(["sess-c"]);
	expect(read().filter((entry) => entry.archived === true)).toEqual([]);
	firstArchiveMayFinish.resolve();
	await draining;
	expect(archived).toEqual(["sess-c", "sess-b"]);
	expect(read().filter((entry) => entry.archived === true).map((entry) => entry.slot).sort()).toEqual(["b", "c"]);
})

test("a leaving mark whose archive fails keeps its mark, records the failure, and does not hold up the others", async () => {
	const fixture = stationIoFixture();
	const at = "2026-10-09T00:00:00.000Z";
	const entries = [
		worker("a", "sess-a", { leaving: { at, reach: "worker", end: "archive" } }),
		worker("c", "sess-c"),
		worker("b", "sess-b", { role: "background", supervisor: "sess-c", root: "c", leaving: { at, reach: "worker", end: "archive" } }),
	];
	const { roster, read } = rosterOf(entries);
	const clones = clonesOn(entries.map((entry) => entry.slot));
	const ctx = { sessions: entries.map((entry) => glance(entry.sessionId)) as never[] };
	const archived: string[] = [];
	let failOnce = true;
	let delegation!: ReturnType<typeof createWorkerDelegation>;
	const tend = {
		sessions: new Proxy({
			archive: async (id: string) => {
				archived.push(id);
				if (id === "sess-b" && failOnce) { failOnce = false; throw new Error("the clone was busy"); }
				await delegation.remove(tend as never, { reason: "archive", session: { id, displayName: id, alive: false } }, ctx);
			},
			messages: async () => ({ messages: [], revision: 0 }),
		}, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => ({}) }),
		manage: () => new Promise(() => {}),
	} as unknown as WorkerTend;
	delegation = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {}, createSlot: fixture.io.newId,
		roster: roster as never,
		cleanup: cleanupOf() as never,
		workspacesFor: () => clones.workspaces as never,
		workspacesAt: () => clones.workspaces as never,
		settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [],
		now: () => new Date(fixture.clock.now()).toISOString(),
		policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
	});

	await delegation.drainLeaving(tend, ctx);

	const failed = read().find((entry) => entry.slot === "b");
	expect(failed?.leaving).toEqual({ at, reach: "worker", end: "archive" });
	expect(failed?.leavingFailure).toEqual({ at: new Date(fixture.clock.now()).toISOString(), message: "the clone was busy" });
	expect(read().find((entry) => entry.slot === "a")?.archived).toBe(true);
	await cleaning(delegation, tend, ctx.sessions.filter((session: { id: string }) => session.id !== "sess-a"));
	expect(clones.onDisk.has("b")).toBe(true);
	expect(clones.removed).toEqual(["a"]);
})

test("onLanded is told once per fresh spawn, with the session and slot, once the roster holds the recipe and before delegate answers; a handler's failure is not the launch's; unsubscribing stops the telling", async () => {
	const fixture = stationIoFixture();
	let entries: any[] = []
	const roster = {
		entries: async () => entries,
		mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => { const next = change(entries); entries = next.entries; return next.result },
		patch: async (slot: string, change: (entry: any) => any) => { entries = entries.map((entry) => entry.slot === slot ? change(entry) : entry) },
	}
	const spawned: any[] = []
	const sessions = new Proxy({
		messages: async () => ({ messages: [], nextRevision: 0 }),
		spawn: async (input: unknown) => { spawned.push(input); return { id: `sess-${spawned.length}` } },
		draw: async () => {},
	}, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => ({}) })
	const tend = { sessions } as unknown as WorkerTend
	let slots = 0
	const delegation = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {},
		roster: roster as never,
		cleanup: { intents: async () => [], mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => change([]).result } as never,
		workspacesAt: () => ({}) as never, settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [], workspacesFor: () => ({}) as never,
		createSlot: () => `slot-${++slots}`,
		now: () => new Date(fixture.clock.now()).toISOString(),
		policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
	})
	const told: { launched: unknown; adopted: boolean }[] = []
	const stop = delegation.onLanded(async (_tend, _ctx, launched) => {
		told.push({ launched, adopted: entries.some((entry) => entry.sessionId === launched.sessionId && entry.recipe !== undefined) })
	})
	delegation.onLanded(async () => { throw new Error("the handler failed") })

	const first = await delegation.delegate(tend, { sessions: [] }, { role: "background", goal: "Review it", origin: { kind: "session", sessionId: "sess-owner" }, workspace: { mode: "attached", cwd: "/work/review" } })
	expect(first).toEqual({ sessionId: "sess-1", slot: "slot-1" })
	expect(told).toEqual([{ launched: { sessionId: "sess-1", slot: "slot-1" }, adopted: true }])

	stop()
	await delegation.delegate(tend, { sessions: [] }, { role: "frontline", goal: "Plain", origin: { kind: "user" }, workspace: { mode: "attached", cwd: "/work/plain" } })
	expect(told).toHaveLength(1)
	expect(spawned).toHaveLength(2)
})

test("a Worker's log keeps speech, notices, and failed tool markers in order — notices included, redacted, and never cut at the namer's 400-char line", async () => {
	const fixture = stationIoFixture();
	let entries: any[] = [worker("a", "sess-a")]
	const roster = {
		entries: async () => entries,
		mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => { const next = change(entries); entries = next.entries; return next.result },
		patch: async (slot: string, change: (entry: any) => any) => { entries = entries.map((entry) => entry.slot === slot ? change(entry) : entry) },
	}
	const long = "x".repeat(2_500)
	const items = [
		{ item: { role: "agent", parts: [
			{ kind: "text", text: "Reading the test." },
			{ kind: "tool", callId: "c1", name: "read", state: "failed" },
			{ kind: "note", text: "503 provider unavailable", note: "system" },
			{ kind: "thinking", text: "private" },
		] } },
		{ item: { role: "user", parts: [{ kind: "text", text: long }] } },
		{ item: { role: "user", parts: [{ kind: "text", text: "authorization=Bearer sk-secret" }] } },
	]
	const sessions = new Proxy({
		messages: async () => ({ messages: [], nextRevision: 0 }),
		transcript: async () => ({ items, revision: 2, epoch: 1 }),
	}, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => ({}) })
	const tend = { sessions } as unknown as WorkerTend
	const delegation = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {}, createSlot: fixture.io.newId,
		roster: roster as never,
		cleanup: { intents: async () => [], mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => change([]).result } as never,
		workspacesAt: () => ({}) as never, settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [], workspacesFor: () => ({}) as never,
		now: () => new Date(fixture.clock.now()).toISOString(),
		policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
	})
	const answer = await delegation.logs(tend, { sessions: [glance("sess-a")] } as never, { workerId: "a", limit: 10 }, { kind: "user" })
	if (answer.status !== "ok") throw new Error(`expected an ok log, got ${answer.status}`)
	expect(answer.items[0]).toMatchObject({ role: "agent", text: "Reading the test. [read failed] 503 provider unavailable" })
	expect(answer.items[0]!.text).not.toContain("agent: ")
	expect(answer.items[1]!.role).toBe("user")
	expect(answer.items[1]!.text.length).toBe(2_000)
	expect(answer.items[2]!.text).not.toContain("sk-secret")
})


test("a delegate request replayed after the process dropped between admission and its answer answers with the slot that request already started: one slot, one session (WC-13)", async () => {
	const fixture = stationIoFixture();
	const { roster, read } = rosterOf([])
	const spawned: any[] = []
	const sessions = new Proxy({
		messages: async () => ({ messages: [], nextRevision: 0 }),
		spawn: async (input: { displayName: string }) => { spawned.push(input); return { id: `sess-${spawned.length}` } },
		draw: async () => {},
	}, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => ({}) })
	const launches: Promise<unknown>[] = []
	const tend = { sessions, manage: (work: () => { result: Promise<unknown> }) => { const launch = work().result; launches.push(launch); return launch } } as unknown as WorkerTend
	let slots = 0
	const activation = () => createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {},
		roster: roster as never,
		cleanup: { intents: async () => [], mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => change([]).result } as never,
		workspacesAt: () => ({}) as never, settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [], workspacesFor: () => ({}) as never,
		createSlot: () => `slot-${++slots}`,
		now: () => new Date(fixture.clock.now()).toISOString(),
		policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
	})
	const asked = { role: "frontline" as const, goal: "Work the block", origin: { kind: "station" as const, stationId: "backlog", goal: "Work the block" }, workspace: { mode: "attached" as const, cwd: "/work/backlog" }, requestId: "start-b-1-a" }
	const first = await activation().enqueue(tend, { sessions: [] }, asked)
	await Promise.all(launches)
	const ctx = { sessions: read().filter((entry) => entry.sessionId !== undefined).map((entry) => glance(entry.sessionId)) as never[] }
	const replayed = await activation().enqueue(tend, ctx, asked)
	await Promise.all(launches)
	expect(replayed.slot).toBe(first.slot)
	expect(read().map((entry) => [entry.slot, entry.requestId, entry.sessionId])).toEqual([[first.slot, "start-b-1-a", "sess-1"]])
	expect(spawned).toHaveLength(1)

	const other = await activation().enqueue(tend, ctx, { ...asked, requestId: "start-b-2-a" })
	expect(other.slot).not.toBe(first.slot)
})

test("a rostered Worker receives explicit scopes from one provider, including its stable linked board and only its own request", async () => {
	const fixture = stationIoFixture();
	const entry = {
		slot: "slot-1", role: "background", origin: { kind: "session", sessionId: "supervisor" },
		supervisor: "supervisor", root: "slot-1", goal: "Build it", workspace: { mode: "conversation" },
		recipe: { workspace: { mode: "conversation" }, link: { session: "linked", board: "plan", shape: "box" } },
	}
	const delegation = createWorkerDelegation({ fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {}, createSlot: fixture.io.newId, now: () => new Date(fixture.clock.now()).toISOString(),
		roster: { entries: async () => [entry] } as never,
		cleanup: {} as never,
		workspacesAt: () => ({}) as never, settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [], workspacesFor: () => ({}) as never,
		policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
		ownerStationId: "my-workers", workersStationId: "my-workers",
		actionStationIds: { backlog: "my-backlog", fixers: "my-prs", reviewers: "my-reviewers", retrospective: "my-retrospective", upkeep: "my-upkeep" },
	})
	const grants = await delegation.capabilitiesFor({ id: "sess-1", displayName: "worker:slot-1 · Build it", alive: true }, {
		asked: [
			{ id: "mine", from: { kind: "agent", sessionId: "sess-1" } },
			{ id: "other", from: { kind: "agent", sessionId: "sess-2" } },
		],
	})
	expect(grants.find((grant) => grant.operations.includes("actions.my-workers.message"))?.resources).toEqual(["@action"])
	expect(grants.find((grant) => grant.operations.includes("board.patch"))?.resources).toEqual(["@tool", "sess-1", "my-workers", "supervisor", "linked"])
	expect(grants.find((grant) => grant.operations.includes("requests.open"))?.resources).toEqual(["my-workers"])
	expect(grants.find((grant) => grant.operations.includes("requests.forget"))?.resources).toEqual(["mine"])
	expect(grants.flatMap((grant) => grant.operations)).not.toContain("actions.my-prs.send-review")
	expect(grants.flatMap((grant) => grant.operations)).not.toContain("actions.my-retrospective.report")
	expect(grants.flatMap((grant) => grant.operations)).not.toContain("actions.my-backlog.report")
	expect(grants.flatMap((grant) => grant.operations)).not.toContain("actions.my-workers.report")
	expect(grants.flatMap((grant) => grant.operations)).not.toContain("sessions.send")
	expect(grants.flatMap((grant) => grant.operations)).not.toContain("sessions.prompt")
	expect(grants.flatMap((grant) => grant.operations)).not.toContain("requests.settle")
	expect(await delegation.capabilitiesFor({ id: "stranger", displayName: "A stranger", alive: true })).toEqual([])
	const occupied = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {}, createSlot: fixture.io.newId, now: () => new Date(fixture.clock.now()).toISOString(),
		roster: { entries: async () => [{ ...entry, sessionId: "real-worker" }] } as never,
		cleanup: {} as never, workspacesAt: () => ({}) as never, settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [], workspacesFor: () => ({}) as never,
		policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
	})
	expect(await occupied.capabilitiesFor({ id: "stranger", displayName: "worker:slot-1 · Spoofed", alive: true })).toEqual([])
	const backlog = createWorkerDelegation({ fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {}, createSlot: fixture.io.newId, now: () => new Date(fixture.clock.now()).toISOString(),
		roster: { entries: async () => [{ ...entry, origin: { kind: "station", stationId: "my-backlog", goal: "Spec" } }] } as never,
		cleanup: {} as never, workspacesAt: () => ({}) as never, settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [], workspacesFor: () => ({}) as never,
		policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
		ownerStationId: "my-workers", workersStationId: "my-workers",
		actionStationIds: { backlog: "my-backlog", fixers: "my-prs", reviewers: "my-reviewers", retrospective: "my-retrospective", upkeep: "my-upkeep" },
	})
	const backlogGrants = await backlog.capabilitiesFor({ id: "sess-1", displayName: "worker:slot-1 · Spec", alive: true })
	expect(backlogGrants.flatMap((grant) => grant.operations)).toContain("actions.my-backlog.report")
	expect(backlogGrants.flatMap((grant) => grant.operations)).not.toContain("actions.my-prs.send-review")
	expect(backlogGrants.find((grant) => grant.operations.includes("requests.open"))?.resources).toEqual(["my-workers", "my-backlog"])
})

test("a background child clones its supervisor's repository and branch where it names neither, and wears its refs; a branch it names, another repository, or no checkout stands", async () => {
	const fixture = stationIoFixture();
	const pr = { kind: "pr", id: "#3805", url: "https://github.com/example-org/monorepo/pull/3805" }
	const reviewer = {
		slot: "slot-r", sessionId: "sess-reviewer", role: "background", origin: { kind: "station", stationId: "fixers", goal: "Review it" },
		supervisor: null, root: "slot-r", goal: "Review it",
		workspace: { mode: "isolated", cwd: "/clones/review", repository: "monorepo", branch: "tiago/the-4670" },
		recipe: { workspace: { mode: "isolated", repository: "monorepo", branch: "tiago/the-4670" }, refs: [pr] },
	}
	const { roster, read } = rosterOf([reviewer] as never)
	const tend = { sessions: new Proxy({}, { get: () => async () => ({}) }), manage: () => new Promise(() => {}) } as unknown as WorkerTend
	let slots = 0
	const delegation = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {},
		roster: roster as never,
		cleanup: { intents: async () => [], mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => change([]).result } as never,
		workspacesAt: () => ({}) as never, settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [], workspacesFor: () => ({}) as never,
		createSlot: () => `slot-${++slots}`,
		now: () => new Date(fixture.clock.now()).toISOString(),
		policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
	})
	const ctx = { sessions: [glance("sess-reviewer")] as never[] }
	const child = (workspace?: object) => delegation.enqueue(tend, ctx, { role: "background", goal: "Check security", origin: { kind: "session", sessionId: "sess-reviewer" }, ...(workspace === undefined ? {} : { workspace }) } as never)
	const launchOf = (slot: string) => read().find((entry) => entry.slot === slot)?.launch

	expect(launchOf((await child({ mode: "isolated" })).slot)).toMatchObject({ workspace: { mode: "isolated", repository: "monorepo", branch: "tiago/the-4670" }, refs: [pr] })
	expect(launchOf((await child()).slot)).toMatchObject({ workspace: { mode: "isolated", repository: "monorepo", branch: "tiago/the-4670" } })
	expect(launchOf((await child({ mode: "isolated", branch: "main" })).slot)?.workspace).toEqual({ mode: "isolated", repository: "monorepo", branch: "main" })
	expect(launchOf((await child({ mode: "isolated", repository: "tend" })).slot)?.workspace).toEqual({ mode: "isolated", repository: "tend" })
	expect(launchOf((await child({ mode: "conversation" })).slot)?.workspace).toEqual({ mode: "conversation" })
})

test("closing a Worker's done banner forgets its done word and leaves every other Worker's standing; a session that is no Worker here is refused", async () => {
	const said = { at: "2026-10-08T15:00:00.000Z", summary: "Pushed the fix; PR is up.", pr: 3820 }
	const { delegation, ctx, read } = standing([worker("a", "sess-a", { done: said }), worker("b", "sess-b", { done: said })])
	await delegation.closeDone(ctx, { sessionId: "sess-a" })
	expect(read().find((entry) => entry.slot === "a").done).toBeUndefined()
	expect(read().find((entry) => entry.slot === "b").done).toEqual(said)
	await expect(delegation.closeDone(ctx, { sessionId: "sess-z" })).rejects.toThrow("not a Worker")
})

test("a Worker's done word keeps the input revision it was said at", async () => {
	const { delegation, read } = standing([worker("a", "sess-a")])
	await delegation.done({ sessions: [{ ...glance("sess-a"), inputRevision: 7 }] } as never, { summary: "Pushed." }, { kind: "session", sessionId: "sess-a" })
	expect(read()[0].done).toEqual({ at: expect.any(String), summary: "Pushed.", pr: null, inputRevision: 7 })
})

test("archiving a Worker discards its background children that have not landed yet, as it archives the ones that have", async () => {
	const { delegation, tend, ctx, read, retired } = standing([
		worker("a", "sess-a"),
		{ slot: "p", role: "background", origin: { kind: "session", sessionId: "sess-a" }, supervisor: "sess-a", root: "a", goal: "Do p", launch: { workspace: { mode: "conversation" } } },
		{ slot: "q", role: "background", origin: { kind: "session", sessionId: "sess-c" }, supervisor: "sess-c", root: "c", goal: "Do q", launch: { workspace: { mode: "conversation" } } },
	])
	await delegation.archiveMany(tend, ctx, { workers: [{ by: "sessionId", id: "sess-a", reach: "worker", skipRunning: false }] }, { kind: "user" })
	await delegation.drainLeaving(tend, ctx)
	expect(read().filter((entry) => entry.archived === true).map((entry) => entry.slot).sort()).toEqual(["a", "p"])
	expect(retired).toEqual(["p"])
})

type Gate = ReturnType<typeof Promise.withResolvers<void>>
type Step = { readonly entered: Gate; readonly release: Gate }
const step = (): Step => ({ entered: Promise.withResolvers<void>(), release: Promise.withResolvers<void>() })
const passing = (): Step => {
	const open = step()
	open.release.resolve()
	return open
}

const pendingLaunch = (gates: { schedule: Step; prepare: Step; spawn: Step }) => {
	const fixture = stationIoFixture();
	const { roster, read } = rosterOf([])
	const onDisk = new Set<string>()
	const prepared: string[] = []
	const spawned: string[] = []
	const archived: string[] = []
	const landed: string[] = []
	const retired: string[] = []
	const names = new Map<string, string>()
	const launches: Promise<unknown>[] = []
	const ctx = { sessions: [] as never[] }
	const fallback = { get: (target: object, key: string | symbol) => key in target ? target[key as keyof typeof target] : async () => ({}) }
	const workspaces = new Proxy({
		list: async () => [...onDisk],
		prepare: async ({ slot, repository, branch }: { slot: string; repository: string; branch: string }) => {
			prepared.push(slot)
			gates.prepare.entered.resolve()
			await gates.prepare.release.promise
			onDisk.add(slot)
			return { checkout: `/clones/${slot}`, repository, branch, created: true }
		},
		remove: async (slot: string) => { onDisk.delete(slot) },
		stopServices: async () => [],
	}, fallback)
	const delegation = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {}, createSlot: () => "slot-late",
		roster: roster as never,
		cleanup: cleanupOf() as never,
		workspacesFor: () => workspaces as never,
		workspacesAt: () => workspaces as never,
		settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [],
		now: () => new Date(fixture.clock.now()).toISOString(),
		policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
	})
	const sessions = new Proxy({
		messages: async () => ({ messages: [], nextRevision: 0 }),
		spawn: async (input: { displayName: string }) => {
			gates.spawn.entered.resolve()
			await gates.spawn.release.promise
			const id = `sess-${spawned.length + 1}`
			spawned.push(id)
			names.set(id, input.displayName)
			return { id }
		},
		archive: async (id: string) => {
			archived.push(id)
			await delegation.remove(tend, { reason: "archive", session: { id, displayName: names.get(id) ?? id, alive: true } }, ctx)
		},
	}, fallback)
	const tend = {
		sessions,
		manage: (work: () => { result: Promise<unknown> }) => {
			gates.schedule.entered.resolve()
			const launch = gates.schedule.release.promise.then(() => work().result)
			launches.push(launch)
			return launch
		},
	} as unknown as WorkerTend
	delegation.onLanded(async (_tend, _ctx, launched) => { landed.push(launched.slot) })
	delegation.onSlotRetired(async (_tend, slot) => { retired.push(slot) })
	const start = () => delegation.enqueue(tend, ctx, { role: "frontline", goal: "Land late", origin: { kind: "user" }, workspace: { mode: "isolated", repository: "tend" } })
	const archive = async (slot: string) => {
		await delegation.archiveMany(tend, ctx, { workers: [{ by: "slot", id: slot, reach: "worker", skipRunning: false }] }, { kind: "user" })
		await delegation.drainLeaving(tend, ctx)
	}
	const settled = async () => {
		await Promise.allSettled(launches)
		await cleaning(delegation, tend, [])
	}
	return { start, archive, settled, read, onDisk, prepared, spawned, archived, landed, retired }
}

test("a Worker archived before its launch provisions never provisions nor spawns", async () => {
	const gates = { schedule: step(), prepare: passing(), spawn: passing() }
	const launch = pendingLaunch(gates)
	const { slot } = await launch.start()
	await gates.schedule.entered.promise
	await launch.archive(slot)
	gates.schedule.release.resolve()
	await launch.settled()
	expect(launch.prepared).toEqual([])
	expect(launch.spawned).toEqual([])
	expect(launch.landed).toEqual([])
	expect(launch.retired).toEqual([slot])
	expect(launch.read()).toMatchObject([{ slot, archived: true }])
})

test("a Worker archived while its clone is provisioning never spawns, and the clone it was given is reclaimed", async () => {
	const gates = { schedule: passing(), prepare: step(), spawn: passing() }
	const launch = pendingLaunch(gates)
	const { slot } = await launch.start()
	await gates.prepare.entered.promise
	await launch.archive(slot)
	gates.prepare.release.resolve()
	await launch.settled()
	expect(launch.prepared).toEqual([slot])
	expect(launch.spawned).toEqual([])
	expect(launch.landed).toEqual([])
	expect([...launch.onDisk]).toEqual([])
	expect(launch.retired).toEqual([slot])
	expect(launch.read()).toMatchObject([{ slot, archived: true }])
	expect(launch.read()[0].cloneRetention).toBeUndefined()
})

test("a Worker archived between its spawn and its adoption is archived through the archive path, never adopted alive, and no landed handler runs", async () => {
	const gates = { schedule: passing(), prepare: passing(), spawn: step() }
	const launch = pendingLaunch(gates)
	const { slot } = await launch.start()
	await gates.spawn.entered.promise
	await launch.archive(slot)
	gates.spawn.release.resolve()
	await launch.settled()
	expect(launch.spawned).toEqual(["sess-1"])
	expect(launch.archived).toEqual(["sess-1"])
	expect(launch.landed).toEqual([])
	expect([...launch.onDisk]).toEqual([])
	expect(launch.retired).toEqual([slot])
	expect(launch.read()).toMatchObject([{ slot, archived: true }])
	expect(launch.read()[0].sessionId).toBeUndefined()
})

const pendingChild = (slot: string, supervisor: string, root: string, over: Record<string, unknown> = {}) => ({
	slot, role: "background", origin: { kind: "session", sessionId: supervisor }, supervisor, root, goal: `Do ${slot}`, launch: { workspace: { mode: "conversation" } }, ...over,
})

test("deleting a Worker deletes its live background children the way a Worker is deleted, and discards the ones that have not landed", async () => {
	const { delegation, tend, ctx, read, retired, deleted, discarded, cleanedUp } = standing([
		worker("a", "sess-a"),
		worker("b", "sess-b", { role: "background", supervisor: "sess-a", root: "a" }),
		pendingChild("p", "sess-a", "a"),
		worker("c", "sess-c"),
	])
	await delegation.remove(tend, { reason: "delete", session: { id: "sess-a", displayName: "sess-a", alive: true } }, ctx)
	await delegation.drainLeaving(tend, ctx)
	await cleanedUp()
	expect(deleted).toEqual(["sess-b"])
	expect(discarded.sort()).toEqual(["a", "b"])
	expect(read().filter((entry) => entry.archived === true).map((entry) => entry.slot).sort()).toEqual(["a", "b", "p"])
	expect(retired).toEqual(["p"])
})

test("a lead's remove hook answers before its landed descendants are archived; the background drain archives them one by one, and a deleted lead's descendants are deleted", async () => {
	for (const reason of ["archive", "delete"] as const) {
		const fixture = stationIoFixture();
		const children = Array.from({ length: 45 }, (_, index) => worker(`k${index}`, `sess-k${index}`, { role: "background", supervisor: "sess-lead", root: "lead" }));
		const entries = [worker("lead", "sess-lead"), ...children];
		const { roster, read } = rosterOf(entries);
		const clones = clonesOn(entries.map((entry) => entry.slot));
		const ctx = { sessions: entries.map((entry) => glance(entry.sessionId)) as never[] };
		const ended: { how: string; id: string }[] = [];
		const childrenMayEnd = Promise.withResolvers<void>();
		const managed: Promise<unknown>[] = [];
		let delegation!: ReturnType<typeof createWorkerDelegation>;
		const endChild = (how: "archive" | "delete") => async (id: string) => {
			ended.push({ how, id });
			await childrenMayEnd.promise;
			await delegation.remove(tend as never, { reason: how, session: { id, displayName: id, alive: false } }, ctx);
		};
		const tend = {
			sessions: new Proxy({
				archive: endChild("archive"),
				delete: endChild("delete"),
				messages: async () => ({ messages: [], revision: 0 }),
			}, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => ({}) }),
			manage: (start: () => { result: Promise<unknown>; teardown(): void }) => {
				const result = start().result;
				managed.push(result);
				return result;
			},
		} as unknown as WorkerTend;
		delegation = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {}, createSlot: fixture.io.newId,
			roster: roster as never,
			cleanup: cleanupOf() as never,
			workspacesFor: () => clones.workspaces as never,
			workspacesAt: () => clones.workspaces as never,
			settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [],
			now: () => new Date(fixture.clock.now()).toISOString(),
			policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
		});

		await delegation.remove(tend, { reason, session: { id: "sess-lead", displayName: "sess-lead", alive: false } }, ctx);
		expect(ended).toHaveLength(1);
		expect(read().filter((entry) => entry.leaving !== undefined).map((entry) => entry.slot).sort()).toEqual(children.map((child) => child.slot).sort());
		childrenMayEnd.resolve();
		await Promise.all(managed);
		expect(ended).toHaveLength(45);
		expect(new Set(ended.map((each) => each.how))).toEqual(new Set([reason]));
		expect(read().filter((entry) => entry.archived === true)).toHaveLength(46);
	}
})

test("stopping a tree discards the background slots under it that have not landed, so none launches afterwards; a failed launch stays to be retried", async () => {
	const { delegation, tend, ctx, read, retired } = standing([
		worker("a", "sess-a"),
		worker("b", "sess-b", { role: "background", supervisor: "sess-a", root: "a" }),
		pendingChild("p", "sess-a", "a"),
		pendingChild("f", "sess-a", "a", { launchFailure: { at: "2026-10-09T00:00:00.000Z", message: "clone failed" } }),
	])
	const answer = await delegation.stopTree(tend, ctx, { root: "a" })
	expect(answer.stopped.sort()).toEqual(["b", "p"])
	expect(read().filter((entry) => entry.archived === true).map((entry) => entry.slot).sort()).toEqual(["b", "p"])
	expect(retired).toEqual(["p"])
})

test("retrying a Worker whose launch failed keeps the workflow node, arrow and handoff it was launched for", async () => {
	const workflow = { owner: "sess-a", node: "build", from: "research", handoff: "hd-1" }
	const { delegation, tend, ctx, read } = standing([
		worker("a", "sess-a"),
		pendingChild("f", "sess-a", "a", { launch: { workspace: { mode: "conversation" }, workflow }, launchFailure: { at: "2026-10-09T00:00:00.000Z", message: "clone failed" } }),
	])
	const { slot } = await delegation.retry(tend, ctx, { workerId: "f" }, { kind: "user" })
	expect(read().find((entry) => entry.slot === slot)).toMatchObject({ retryOf: "f", launch: { workflow } })
})

const recoveryOf = (initial: any[]) => {
  const fixture = stationIoFixture()
  const { roster, read } = rosterOf(initial)
  const delegation = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {}, createSlot: fixture.io.newId,
    roster: roster as never,
    cleanup: { intents: async () => [], mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => change([]).result } as never,
    workspacesAt: () => ({}) as never, settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [], workspacesFor: () => ({}) as never,
    now: () => new Date(fixture.clock.now()).toISOString(),
    policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
  })
  return { delegation, read }
}

test("a provisioning Worker's wait and logs answer JSON, carrying a launch failure only when there is one", async () => {
  const tend = { sessions: {} } as unknown as WorkerTend
  const ctx = { sessions: [] } as never

  const clean = recoveryOf([pendingChild("p", "sess-a", "a")])
  const logged = await clean.delegation.logs(tend, ctx, { workerId: "p", limit: 10 }, { kind: "user" })
  expect(logged.status).toBe("pending")
  expect(logged).not.toHaveProperty("failure")
  expect(JSON.parse(JSON.stringify(logged)).failure).toBeUndefined()
  const waited = await clean.delegation.wait(tend, ctx, { workerId: "p", timeoutMs: 0 }, { kind: "user" }, waitTiming().timing)
  expect(waited.status).toBe("pending")
  expect(waited).not.toHaveProperty("failure")

  const failed = recoveryOf([pendingChild("f", "sess-a", "a", { launchFailure: { at: "2026-10-09T00:00:00.000Z", message: "clone failed" } })])
  const failLog = await failed.delegation.logs(tend, ctx, { workerId: "f", limit: 10 }, { kind: "user" })
  expect(failLog).toMatchObject({ status: "pending", failure: { message: "clone failed" } })
  const failWait = await failed.delegation.wait(tend, ctx, { workerId: "f", timeoutMs: 0 }, { kind: "user" }, waitTiming().timing)
  expect(failWait).toMatchObject({ status: "failed", failure: { message: "clone failed" } })
})

test("a wait asks for at most 45 seconds, so it answers inside an agent's 60-second tool call", async () => {
  const tend = { sessions: {} } as unknown as WorkerTend
  const ctx = { sessions: [] } as never
  const { delegation } = recoveryOf([pendingChild("p", "sess-a", "a")])
  await expect(delegation.wait(tend, ctx, { workerId: "p", timeoutMs: 60000 }, { kind: "user" }, waitTiming().timing))
    .rejects.toThrow("Wait timeout must be between 0 and 45000 milliseconds; wait again for longer.")
  expect((await delegation.wait(tend, ctx, { workerId: "p", timeoutMs: 45000 }, { kind: "user" }, waitTiming().timing)).status).toBe("pending")
})

const waitTiming = () => {
  let at = 0
  const pauses: number[] = []
  return { pauses, timing: { now: () => at, pause: async (ms: number) => { pauses.push(ms); at += ms } } }
}

test("a wait whose machine was briefly out of reach waits again for the time it has left", async () => {
  const { delegation } = recoveryOf([worker("r", "sess-r")])
  const ctx = { sessions: [glance("sess-r")] } as never
  const transcript = { current: { items: [], status: "running", revision: 1, epoch: 1 } }
  const asked: number[] = []
  const tend = { sessions: {
    transcript: async () => transcript.current,
    await: async ({ timeoutMs }: { timeoutMs: number }) => {
      asked.push(timeoutMs)
      if (asked.length === 1) throw new Error('The machine "brian@dev.internal" is unreachable.')
      transcript.current = { items: [], status: "idle", revision: 2, epoch: 1 }
      return { kind: "session", state: "resting" }
    },
  } } as unknown as WorkerTend
  const { pauses, timing } = waitTiming()
  const waited = await delegation.wait(tend, ctx, { workerId: "r", timeoutMs: 30000 }, { kind: "user" }, timing)
  expect(waited.status).toBe("returned")
  expect(pauses).toEqual([1000])
  expect(asked).toEqual([30000, 29000])
})

test("a wait whose machine stays out of reach answers unavailable once its time is spent, without spinning", async () => {
  const { delegation } = recoveryOf([worker("r", "sess-r")])
  const ctx = { sessions: [glance("sess-r")] } as never
  let asked = 0
  const tend = { sessions: {
    transcript: async () => ({ items: [], status: "running", revision: 1, epoch: 1 }),
    await: async () => { asked++; throw new Error('The machine "brian@dev.internal" is unreachable.') },
  } } as unknown as WorkerTend
  const { pauses, timing } = waitTiming()
  const waited = await delegation.wait(tend, ctx, { workerId: "r", timeoutMs: 3000 }, { kind: "user" }, timing)
  expect(waited).toMatchObject({ status: "unavailable", retryable: true })
  expect(asked).toBe(3)
  expect(pauses).toEqual([1000, 1000])
})

test("logs carries a result only once the lane has settled", async () => {
  const { delegation } = recoveryOf([worker("r", "sess-r")])
  const ctx = { sessions: [glance("sess-r")] } as never
  const transcript = { current: { items: [{ item: { role: "user", parts: [{ kind: "text", text: "go" }] } }], status: "running", revision: 1, epoch: 1 } }
  const tend = { sessions: { transcript: async () => transcript.current } } as unknown as WorkerTend

  const running = await delegation.logs(tend, ctx, { workerId: "r", limit: 10 }, { kind: "user" })
  expect(running.status).toBe("ok")
  expect(running).not.toHaveProperty("result")

  transcript.current = { items: [{ item: { role: "user", parts: [{ kind: "text", text: "go" }] } }], status: "idle", revision: 2, epoch: 1 }
  const settled = await delegation.logs(tend, ctx, { workerId: "r", limit: 10 }, { kind: "user" })
  expect(settled).toMatchObject({ status: "ok" })
  expect((settled as { result?: unknown }).result).toBeDefined()
})

test("a running Worker's projection drops a stale result and lastError; a resting one keeps them", () => {
  const error = { category: "provider", message: "boom", retryable: false }
  const result = { status: "succeeded" as const, at: "2026-10-09T00:00:00.000Z", summary: "Done.", error }
  const entry = worker("a", "sess-a", { result })
  const running = { id: "sess-a", displayName: "a", alive: true, conversation: { program: "pi", status: "running", revision: 5, epoch: 1, pendingRequests: 0 } }

  const gone = projectWorkers([entry as never], [running as never], []).workers[0]!
  expect(gone.state).toBe("running")
  expect(gone.result).toBeUndefined()
  expect(gone.lastError).toBeUndefined()

  const idle = { ...running, conversation: { ...running.conversation, status: "idle" } }
  const atRest = projectWorkers([entry as never], [idle as never], []).workers[0]!
  expect(atRest.state).toBe("resting")
  expect(atRest.result).toEqual(result)
  expect(atRest.lastError).toEqual(error)
})


test("a reconcile that finds a Worker leaving starts the drain itself, so every station that archives through the batch retries it", async () => {
	const at = "2026-10-15T12:00:00.000Z"
	const { delegation, tend, ctx } = standing([worker("a", "sess-a", { leaving: { at, reach: "worker", end: "archive" } }), worker("b", "sess-b")])
	const managed: unknown[] = []
	const managing = { ...tend, manage: (start: unknown) => { managed.push(start); return new Promise(() => {}) } } as unknown as WorkerTend
	await delegation.reconcile(managing, ctx)
	expect(managed).toHaveLength(1)
	const quiet = standing([worker("b", "sess-b")])
	const unmanaged: unknown[] = []
	await quiet.delegation.reconcile({ ...quiet.tend, manage: (start: unknown) => { unmanaged.push(start); return new Promise(() => {}) } } as unknown as WorkerTend, quiet.ctx)
	expect(unmanaged).toEqual([])
})

test("a settle pass reads the roster store five times: once for the supervisors standing elsewhere, twice for talk-back, once for clone disposals, and once shared by its cleanup and the projection it answers", async () => {
	const fixture = stationIoFixture();
	const { roster, read } = rosterOf([worker("a", "sess-a")]);
	let reads = 0;
	const counted = { ...roster, entries: async () => { reads += 1; return roster.entries(); } };
	const clones = clonesOn(["a"]);
	const delegation = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {}, createSlot: fixture.io.newId,
		roster: counted as never,
		cleanup: cleanupOf() as never,
		workspacesFor: () => clones.workspaces as never,
		workspacesAt: () => clones.workspaces as never,
		settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [],
		now: () => new Date(fixture.clock.now()).toISOString(),
		policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
	});
	const tend = { sessions: new Proxy({ messages: async () => ({ messages: [], revision: 0 }) }, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => ({}) }), manage: () => new Promise(() => {}) } as unknown as WorkerTend;
	const projection = await delegation.settle(tend, { sessions: [glance("sess-a")] as never[] });
	expect(projection.workers.map((each) => each.slot)).toEqual(read().map((entry) => entry.slot));
	expect(reads).toBe(5);
})

test("a descendant restored after the drain archived it stays on the board: no later pass archives it again", async () => {
	const { delegation, tend, ctx, read } = standing([
		worker("lead", "sess-lead", { workspace: { mode: "conversation" } }),
		worker("k", "sess-k", { role: "background", supervisor: "sess-lead", root: "lead", workspace: { mode: "conversation" } }),
	])
	const archived: string[] = []
	const sessions = tend.sessions as unknown as Record<string, (id: string) => Promise<void>>
	const counting = { ...tend, sessions: new Proxy(sessions, { get: (target, key: string) => key === "archive" ? async (id: string) => { archived.push(id); await target.archive!(id) } : target[key] }) } as unknown as WorkerTend
	await delegation.remove(counting, { reason: "archive", session: { id: "sess-lead", displayName: "sess-lead", alive: false } }, ctx)
	await delegation.drainLeaving(counting, ctx)
	expect(archived).toEqual(["sess-k"])

	await delegation.restore(counting, { id: "sess-k", displayName: "sess-k" })
	const back = { sessions: [glance("sess-k")] as never[] }
	await delegation.reconcile(counting, back)
	await delegation.drainLeaving(counting, back)

	expect(archived).toEqual(["sess-k"])
	const restored = read().find((entry) => entry.slot === "k")
	expect(restored?.archived).toBeUndefined()
	expect(restored?.leaving).toBeUndefined()
})

test("a Worker's conversation carries the worker caveman voice, and one delegated under a running Worker carries the sub-Worker voice", async () => {
	const fixture = stationIoFixture();
	let entries: any[] = [{
		slot: "boss", sessionId: "sess-boss", role: "frontline", origin: { kind: "user" },
		supervisor: null, root: "boss", depth: 0, goal: "Build it", state: "running",
		workspace: { mode: "attached", cwd: "/work/boss" },
	}]
	const roster = {
		entries: async () => entries,
		mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => { const next = change(entries); entries = next.entries; return next.result },
		patch: async (slot: string, change: (entry: any) => any) => { entries = entries.map((entry) => entry.slot === slot ? change(entry) : entry) },
	}
	const spawned: any[] = []
	const sessions = new Proxy({
		messages: async () => ({ messages: [], nextRevision: 0 }),
		spawn: async (input: unknown) => { spawned.push(input); return { id: `sess-${spawned.length}` } },
		draw: async () => {},
	}, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => ({}) })
	const tend = { sessions } as unknown as WorkerTend
	let slots = 0
	const delegation = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {},
		roster: roster as never,
		cleanup: { intents: async () => [], mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => change([]).result } as never,
		workspacesAt: () => ({}) as never, settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [], workspacesFor: () => ({}) as never,
		createSlot: () => `slot-${++slots}`,
		now: () => new Date(fixture.clock.now()).toISOString(),
		policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
		voice: { worker: { caveman: "worker voice" }, subWorker: { ultracave: "sub voice" } },
	})
	const running = { sessions: [glance("sess-boss")] } as never
	await delegation.delegate(tend, running, { role: "frontline", goal: "Fix it", origin: { kind: "user" }, workspace: { mode: "attached", cwd: "/work/fix" } })
	await delegation.delegate(tend, running, { role: "background", goal: "Check it", origin: { kind: "session", sessionId: "sess-boss" }, workspace: { mode: "attached", cwd: "/work/check" } })
	expect(spawned.map((spawn) => spawn.conversation.skills)).toEqual([{ caveman: "worker voice" }, { ultracave: "sub voice" }])
	expect(spawned[1]).toMatchObject({ parent: "sess-boss" })
})

const spentDelegation = async (fallbackFrom: Record<string, unknown>) => {
	const fixture = stationIoFixture();
	const { roster, read } = rosterOf([])
	const asked: unknown[] = []
	const sessions = new Proxy({
		messages: async () => ({ messages: [], nextRevision: 0 }),
		landing: async (input: unknown) => {
			asked.push(input)
			return { program: "pi", model: { provider: "litellm", modelId: "gpt-6.1-sol" }, thinkingLevel: "medium", fallbackFrom }
		},
	}, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => ({}) })
	const tend = { sessions, manage: () => new Promise(() => {}) } as unknown as WorkerTend
	const delegation = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {}, createSlot: () => "slot-1",
		roster: roster as never,
		cleanup: { intents: async () => [], mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => change([]).result } as never,
		workspacesAt: () => ({}) as never, settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [], workspacesFor: () => ({}) as never,
		now: () => new Date(fixture.clock.now()).toISOString(),
		policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
	})
	const ctx = { id: "workers", sessions: [] }
	const input = { role: "frontline" as const, goal: "Restack the PRs", origin: { kind: "user" as const }, workspace: { mode: "attached" as const, cwd: "/work/prs" }, program: "claude-code" }
	const answer = await delegation.enqueue(tend, ctx, input, await delegation.validateSelection(tend, ctx, input))
	const inspected = (await delegation.inspect(tend, ctx, { workerId: "slot-1" }, { kind: "user" })).workers[0]
	return { asked, answer, recorded: read()[0], inspected }
}

test("a delegate naming a program whose account is spent says where it runs and why, and inspect keeps saying so", async () => {
	const { asked, answer, recorded, inspected } = await spentDelegation({ program: "claude-code", window: "seven_day", resetsAt: "2026-10-23T00:00:00.000Z" })
	const fellBack = { runsOn: "pi · litellm/gpt-6.1-sol · medium", because: "asked for claude-code; that account is spent until 2026-10-23T00:00:00.000Z" }
	expect(asked).toEqual([{ stationId: "workers", program: "claude-code" }])
	expect(answer).toEqual({ status: "accepted", slot: "slot-1", workerId: "slot-1", ...fellBack })
	expect(recorded).toMatchObject({ fellBack })
	expect(inspected).toMatchObject({ fellBack })
})

test("a delegate that fell past several rungs names each one it skipped, in order, and why", async () => {
	const { answer, inspected } = await spentDelegation({
		program: "claude-code",
		window: "seven_day",
		resetsAt: "2026-11-08T11:00:00.000Z",
		skipped: [
			{ program: "claude-code", account: "work", model: null, window: "seven_day", until: "2026-11-08T11:00:00.000Z" },
			{ program: "claude-code", account: "own", model: null, window: "signed_out", until: null },
		],
	})
	const fellBack = { runsOn: "pi · litellm/gpt-6.1-sol · medium", because: "asked for claude-code; skipped claude-code work (spent until 2026-11-08 11:00 UTC, seven_day) and claude-code own (signed out)" }
	expect(answer).toEqual({ status: "accepted", slot: "slot-1", workerId: "slot-1", ...fellBack })
	expect(inspected).toMatchObject({ fellBack })
})

test("a delegate whose fallback could not run the model it asked for says why the model changed", async () => {
	const { inspected } = await spentDelegation({
		program: "pi",
		window: "budget",
		resetsAt: "2026-11-10T00:00:00.000Z",
		skipped: [{ program: "pi", account: "tend-base", model: null, window: "budget", until: "2026-11-10T00:00:00.000Z" }],
		modelChanged: "pi tend-backup cannot run litellm/openai/us/gpt-6.1-sol (the provider \"openai\" is outside its fence), so it runs its rung's litellm/gpt-6.1-sol",
	})
	expect(inspected).toMatchObject({ fellBack: {
		runsOn: "pi · litellm/gpt-6.1-sol · medium",
		because: "asked for claude-code; skipped pi tend-base (spent until 2026-11-10 00:00 UTC, budget); pi tend-backup cannot run litellm/openai/us/gpt-6.1-sol (the provider \"openai\" is outside its fence), so it runs its rung's litellm/gpt-6.1-sol",
	} })
})

test("a delegate that names no program asks nowhere where it lands, and answers as before", async () => {
	const fixture = stationIoFixture();
	const { roster } = rosterOf([])
	const asked: unknown[] = []
	const sessions = new Proxy({
		landing: async (input: unknown) => { asked.push(input); return { program: "pi" } },
	}, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => ({}) })
	const tend = { sessions, manage: () => new Promise(() => {}) } as unknown as WorkerTend
	const delegation = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {}, createSlot: () => "slot-1",
		roster: roster as never,
		cleanup: { intents: async () => [], mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => change([]).result } as never,
		workspacesAt: () => ({}) as never, settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [], workspacesFor: () => ({}) as never,
		now: () => new Date(fixture.clock.now()).toISOString(),
		policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
	})
	const ctx = { id: "workers", sessions: [] }
	const input = { role: "frontline" as const, goal: "Restack the PRs", origin: { kind: "user" as const }, workspace: { mode: "attached" as const, cwd: "/work/prs" } }
	const answer = await delegation.enqueue(tend, ctx, input, await delegation.validateSelection(tend, ctx, { program: undefined }))
	expect(asked).toEqual([])
	expect(answer).toEqual({ status: "accepted", slot: "slot-1", workerId: "slot-1" })
})

test("on a daemon without sessions.landing a delegate naming a program is accepted as before", async () => {
	const fixture = stationIoFixture();
	const { roster } = rosterOf([])
	const tend = { sessions: { messages: async () => ({ messages: [], nextRevision: 0 }) }, manage: () => new Promise(() => {}) } as unknown as WorkerTend
	const delegation = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {}, createSlot: () => "slot-1",
		roster: roster as never,
		cleanup: { intents: async () => [], mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => change([]).result } as never,
		workspacesAt: () => ({}) as never, settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [], workspacesFor: () => ({}) as never,
		now: () => new Date(fixture.clock.now()).toISOString(),
		policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
	})
	const ctx = { id: "workers", sessions: [] }
	const input = { role: "frontline" as const, goal: "Restack the PRs", origin: { kind: "user" as const }, workspace: { mode: "attached" as const, cwd: "/work/prs" }, program: "claude-code" }
	const answer = await delegation.enqueue(tend, ctx, input, await delegation.validateSelection(tend, ctx, input))
	expect(answer).toEqual({ status: "accepted", slot: "slot-1", workerId: "slot-1" })
})

const recoveryWith = (initial: any[], peerRosters: () => Promise<{ stationId: string; entries: any[] }[]>, archived: any[] = []) => {
  const fixture = stationIoFixture()
  const { roster, read } = rosterOf(initial, archived)
  const delegation = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters, monitors: async () => [], dropMonitors: async () => {}, warn: () => {}, createSlot: fixture.io.newId,
    roster: roster as never,
    cleanup: { intents: async () => [], mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => change([]).result } as never,
    workspacesAt: () => ({}) as never, settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [], workspacesFor: () => ({}) as never,
    now: () => new Date(fixture.clock.now()).toISOString(),
    policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
  })
  return { delegation, read }
}

test("a session reads the logs of, then waits on, a returned grandchild whose entry has departed, and gets its transcript and its return", async () => {
  const { delegation } = recoveryWith([
    worker("a", "sess-a"),
    worker("b", "sess-b", { role: "background", supervisor: "sess-a", root: "a" }),
    worker("c", "sess-c", { role: "background", supervisor: "sess-b", root: "a", departed: true }),
  ], async () => [])
  const ctx = { sessions: [glance("sess-a")] } as never
  const tend = { sessions: {
    transcript: async () => ({ items: [{ item: { role: "assistant", parts: [{ kind: "text", text: "Done; PR #12." }] } }], status: "idle", revision: 2, epoch: 1 }),
  } } as unknown as WorkerTend

  const logged = await delegation.logs(tend, ctx, { workerId: "c" }, { kind: "session", sessionId: "sess-a" })
  expect(logged).toMatchObject({ status: "ok", workerId: "c", items: [{ text: "Done; PR #12." }] })
  const waited = await delegation.wait(tend, ctx, { workerId: "c", timeoutMs: 0 }, { kind: "session", sessionId: "sess-a" }, waitTiming().timing)
  expect(waited).toMatchObject({ status: "returned", workerId: "c", sessionId: "sess-c" })
})

test("a Worker its roster moved out to the archive is still read by its slot", async () => {
  const { delegation } = recoveryWith([worker("a", "sess-a")], async () => [], [worker("old", "sess-old", { role: "background", supervisor: "sess-a", root: "a", archived: true })])
  const ctx = { sessions: [glance("sess-a")] } as never
  const tend = { sessions: {
    transcript: async () => ({ items: [{ item: { role: "assistant", parts: [{ kind: "text", text: "Merged." }] } }], status: "idle", revision: 2, epoch: 1 }),
  } } as unknown as WorkerTend

  const logged = await delegation.logs(tend, ctx, { workerId: "old" }, { kind: "session", sessionId: "sess-a" })

  expect(logged).toMatchObject({ status: "ok", workerId: "old", items: [{ text: "Merged." }] })
})

test("a session outside the tree is refused by name, and an id no roster holds is refused as unknown", async () => {
  const { delegation } = recoveryWith([
    worker("a", "sess-a"),
    worker("b", "sess-b", { role: "background", supervisor: "sess-a", root: "a" }),
  ], async () => [])
  const ctx = { sessions: [glance("sess-a"), glance("sess-b")] } as never
  const tend = { sessions: { transcript: async () => ({ items: [], status: "idle" }) } } as unknown as WorkerTend
  await expect(delegation.logs(tend, ctx, { workerId: "b" }, { kind: "session", sessionId: "sess-z" })).rejects.toThrow("not in your tree")
  await expect(delegation.logs(tend, ctx, { workerId: "nope" }, { kind: "session", sessionId: "sess-a" })).rejects.toThrow("No Worker has the id nope")
})

test("a supervisor cancels its grandchild, and an archived one is refused as archived", async () => {
  const { delegation } = recoveryWith([
    worker("a", "sess-a"),
    worker("b", "sess-b", { role: "background", supervisor: "sess-a", root: "a" }),
    worker("c", "sess-c", { role: "background", supervisor: "sess-b", root: "a" }),
    worker("d", "sess-d", { role: "background", supervisor: "sess-b", root: "a", archived: true }),
  ], async () => [])
  const ctx = { sessions: [glance("sess-a")] } as never
  const tend = { sessions: {
    transcript: async () => ({ items: [], status: "idle" }),
    abort: async () => {},
    archive: async () => {},
    await: async () => ({ kind: "timeout" }),
  } } as unknown as WorkerTend
  expect(await delegation.cancel(tend, ctx, { workerId: "c" }, { kind: "session", sessionId: "sess-a" })).toMatchObject({ status: "stopped", workerId: "c" })
  await expect(delegation.cancel(tend, ctx, { workerId: "d" }, { kind: "session", sessionId: "sess-a" })).rejects.toThrow("Worker d is archived")
})

const cancelling = (tend: WorkerTend, status: () => string, aborted: string[]) => ({
  ...tend,
  sessions: new Proxy(tend.sessions, { get: (target, key) => {
    if (key === "transcript") return async () => ({ items: [], status: status(), revision: 1, epoch: 1 })
    if (key === "abort") return async (id: string) => { aborted.push(id) }
    if (key === "await") return async () => ({ kind: "timeout" })
    return target[key as keyof typeof target]
  } }),
}) as unknown as WorkerTend

test("cancelling a running Worker ends it: cancellation is kept before the abort, its session is archived, its monitors go, and its clone stays", async () => {
  const clones = clonesOn(["a", "c"])
  const { delegation, tend, ctx, read, dropped, cleanedUp } = standing([
    worker("a", "sess-a"),
    worker("c", "sess-c", { role: "background", supervisor: "sess-a", root: "a" }),
  ], [], async () => {}, { workspaces: clones.workspaces, discarded: clones.removed })
  const aborted: string[] = []
  let status = "running"
  const cancelledBeforeAbort: unknown[] = []
  const recorded = cancelling(tend, () => status, aborted)
  const watched = { ...recorded, sessions: new Proxy(recorded.sessions, { get: (target, key) => key === "abort"
    ? async (id: string) => { cancelledBeforeAbort.push(read().find((entry) => entry.slot === "c")?.cancelledAt); await target.abort!(id); status = "idle" }
    : target[key as keyof typeof target] }) } as unknown as WorkerTend

  const answer = await delegation.cancel(watched, ctx, { workerId: "c" }, { kind: "session", sessionId: "sess-a" })
  await cleanedUp()

  expect(answer).toMatchObject({ status: "stopped", workerId: "c", sessionId: "sess-c" })
  expect(aborted).toEqual(["sess-c"])
  expect(cancelledBeforeAbort).toEqual([expect.any(String)])
  expect(read().find((entry) => entry.slot === "c")).toMatchObject({ archived: true, cancelledAt: expect.any(String), result: { status: "cancelled" }, cloneRetention: { reason: expect.any(String) } })
  expect(dropped).toEqual(["c"])
  expect(clones.removed).toEqual([])
  expect(clones.onDisk.has("c")).toBe(true)
  expect(await delegation.capabilitiesFor({ id: "sess-c", displayName: "sess-c", alive: true })).not.toContainEqual(expect.objectContaining({ operations: expect.arrayContaining(["actions.workers.delegate"]) }))
})

test("cancelling a Worker already at rest still ends it, and cancelling it again is answered without a second abort or archive", async () => {
  const { delegation, tend, ctx, read, dropped } = standing([
    worker("a", "sess-a"),
    worker("c", "sess-c", { role: "background", supervisor: "sess-a", root: "a" }),
  ])
  const aborted: string[] = []
  const archived: string[] = []
  const counted = cancelling(tend, () => "idle", aborted)
  const watched = { ...counted, sessions: new Proxy(counted.sessions, { get: (target, key) => key === "archive"
    ? async (id: string) => { archived.push(id); await target.archive(id) }
    : target[key as keyof typeof target] }) } as unknown as WorkerTend

  const first = await delegation.cancel(watched, ctx, { workerId: "c" }, { kind: "session", sessionId: "sess-a" })
  const cancelledAt = read().find((entry) => entry.slot === "c")?.cancelledAt
  const again = await delegation.cancel(watched, ctx, { workerId: "c" }, { kind: "session", sessionId: "sess-a" })

  expect(first).toMatchObject({ status: "stopped", workerId: "c" })
  expect(again).toMatchObject({ status: "stopped", workerId: "c", sessionId: "sess-c" })
  expect(archived).toEqual(["sess-c"])
  expect(aborted).toEqual([])
  expect(dropped).toEqual(["c"])
  expect(read().find((entry) => entry.slot === "c")).toMatchObject({ archived: true, cancelledAt })
})

test("retry starts a linked new Worker from a cancelled one, which stays readable but answers no other control", async () => {
  const { delegation, tend, ctx, read } = standing([
    worker("a", "sess-a"),
    worker("c", "sess-c", { role: "background", supervisor: "sess-a", root: "a", launch: { workspace: { mode: "conversation" } } }),
  ])
  const watched = cancelling(tend, () => "idle", [])
  await delegation.cancel(watched, ctx, { workerId: "c" }, { kind: "session", sessionId: "sess-a" })

  const retried = await delegation.retry(watched, ctx, { workerId: "c" }, { kind: "session", sessionId: "sess-a" })

  expect(retried).toMatchObject({ status: "accepted", retryOf: "c" })
  expect(read().find((entry) => entry.slot === retried.slot)).toMatchObject({ retryOf: "c", goal: "Do c" })
  expect(await delegation.logs(watched, ctx, { workerId: "c" }, { kind: "session", sessionId: "sess-a" })).toMatchObject({ status: "ok", workerId: "c" })
  expect(read().find((entry) => entry.slot === "c")).toMatchObject({ archived: true, cancelledAt: expect.any(String) })
})

test("a PRs caller's wait on a Worker the Workers roster holds as its child answers, asked of Workers as that caller", async () => {
  const { delegation } = recoveryWith([], async () => [{
    stationId: "workers",
    entries: [worker("c", "sess-c", { role: "background", supervisor: "sess-p", root: "c" })],
  }])
  const ctx = { sessions: [glance("sess-p")] } as never
  const invoked: unknown[] = []
  const tend = {
    sessions: { transcript: async () => { throw new Error("a station reads only its own sessions") } },
    actions: { invoke: async (input: unknown) => { invoked.push(input); return { status: "returned", workerId: "c", sessionId: "sess-c" } } },
  } as unknown as WorkerTend
  const waited = await delegation.wait(tend, ctx, { workerId: "c", timeoutMs: 0 }, { kind: "session", sessionId: "sess-p" }, waitTiming().timing)
  expect(waited).toMatchObject({ status: "returned", workerId: "c" })
  expect(invoked).toEqual([{ as: "sess-p", operation: "actions.workers.wait", input: { workerId: "c", timeoutMs: 0 } }])
})

test("a background delegate from a session in another station records that session as its supervisor, and a reconcile keeps it while that session lives", async () => {
  const fixture = stationIoFixture()
  const { roster, read } = rosterOf([])
  const sessions = new Proxy({
    messages: async () => ({ messages: [], nextRevision: 0 }),
    spawn: async () => ({ id: "sess-child" }),
    draw: async () => {},
    transcript: async () => ({ items: [], status: "running" }),
    await: async ({ session }: { session: { id: string } }) => session.id === "sess-elsewhere" ? { kind: "timeout" } : { kind: "session", state: "gone" },
  }, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => ({}) })
  const tend = { sessions, manage: () => new Promise(() => {}) } as unknown as WorkerTend
  const delegation = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {},
    roster: roster as never,
    cleanup: { intents: async () => [], mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => change([]).result } as never,
    workspacesAt: () => ({}) as never, settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [], workspacesFor: () => new Proxy({ list: async () => [], pruneSpares: async () => {} }, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => undefined }) as never,
    createSlot: () => "slot-1",
    now: () => new Date(fixture.clock.now()).toISOString(),
    policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
  })
  await delegation.delegate(tend, { sessions: [] }, { role: "background", goal: "Hold a database lease", origin: { kind: "session", sessionId: "sess-elsewhere" }, workspace: { mode: "conversation" } })
  await delegation.reconcile(tend, { sessions: [glance("sess-child")] as never[] })
  expect(read()[0]).toMatchObject({ sessionId: "sess-child", supervisor: "sess-elsewhere" })
})

test("a supervisor archives a returned grandchild and a failed launch its child started; a session outside the tree is refused by name", async () => {
	const { delegation, tend, ctx } = standing([
		worker("a", "sess-a"),
		worker("b", "sess-b", { role: "background", supervisor: "sess-a", root: "a" }),
		worker("c", "sess-c", { role: "background", supervisor: "sess-b", root: "a" }),
		pendingChild("f", "sess-b", "a", { launchFailure: { at: "2026-10-09T00:00:00.000Z", message: "clone failed" } }),
	])
	const answer = await delegation.archiveMany(tend, ctx, { workers: [{ by: "workerId", id: "c", reach: "worker", skipRunning: false }, { by: "workerId", id: "f", reach: "worker", skipRunning: false }] }, { kind: "session", sessionId: "sess-a" })
	expect(answer.accepted.map((each) => each.slot).sort()).toEqual(["c", "f"])
	expect(answer.refused).toEqual([])
	const outsider = await delegation.archiveMany(tend, ctx, { workers: [{ by: "workerId", id: "b", reach: "worker", skipRunning: false }] }, { kind: "session", sessionId: "sess-z" })
	expect(outsider.refused[0]!.reason).toContain("not in your tree")
})

test("the loop archives an exited Worker whose PR merged, so its clone can be reclaimed", async () => {
	const fixture = stationIoFixture();
	const { roster } = rosterOf([{
		slot: "slot-1", sessionId: "sess-1", role: "background", origin: { kind: "user" }, supervisor: null, root: "slot-1", depth: 1, goal: "Fix the PR",
		workspace: { mode: "isolated", cwd: "/clones/slot-1", repository: "tend", branch: "main" },
		done: { at: "2026-10-22T10:00:00.000Z", summary: "Landed", pr: 4058, inputRevision: null },
	}])
	let archived = (_id: string) => {}
	const archive = new Promise<string>((resolve) => { archived = resolve })
	const tend = { sessions: new Proxy({
		messages: async () => ({ messages: [], nextRevision: 0 }),
		transcript: async () => ({ items: [] }),
		archive: async (id: string) => { archived(id) },
	}, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => ({}) }) } as unknown as WorkerTend
	const delegation = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {}, createSlot: fixture.io.newId,
		runnerFor: () => ({ run: async (argv) => ({ exitCode: 0, stdout: argv.join(" ") === "gh pr view 4058 --repo brianjmeier/tend --json state,headRefOid" ? JSON.stringify({ state: "MERGED" }) : "{}", stderr: "" }) }),
		roster: roster as never,
		cleanup: cleanupOf() as never,
		workspacesAt: () => ({}) as never, settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [], workspacesFor: () => new Proxy({ list: async () => [], pruneSpares: async () => {} }, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => undefined }) as never,
		namerFor: () => ({ name: async () => ({ title: "Fix the PR", settled: true, trouble: null }) }),
		now: () => new Date(fixture.clock.now()).toISOString(),
		policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
	})
	await delegation.reconcile(tend, { sessions: [{ id: "sess-1", displayName: "worker:slot-1 · Fix the PR", alive: false } as never] })
	expect(await archive).toBe("sess-1")
})

test("a PRs Worker archived while it was off the board is granted its station's actions again once its session is back at work", async () => {
	const fixture = stationIoFixture();
	let entries: any[] = [{
		slot: "slot-1", sessionId: "sess-1", role: "background", origin: { kind: "station", stationId: "my-prs", goal: "Fix it" },
		supervisor: null, root: "slot-1", goal: "Fix it", workspace: { mode: "conversation" }, departed: true, archived: true,
	}]
	const roster = {
		entries: async () => entries,
		mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => {
			const next = change(entries); entries = next.entries; return next.result
		},
		patch: async (slot: string, change: (entry: any) => any) => { entries = entries.map((entry) => entry.slot === slot ? change(entry) : entry) },
	}
	const sessions = new Proxy({ messages: async () => ({ messages: [], nextRevision: 0 }) }, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => ({}) })
	const tend = { sessions, manage: (work: () => { result: Promise<unknown> }) => work().result } as unknown as WorkerTend
	const delegation = createWorkerDelegation({ fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {}, createSlot: fixture.io.newId,
		roster: roster as never,
		cleanup: { intents: async () => [], mutate: async (change: (current: any[]) => { intents: any[]; result: unknown }) => change([]).result } as never,
		workspacesAt: () => ({}) as never, settleHandovers: async () => {}, idleClones: "reclaim", peerEntries: async () => [], workspacesFor: () => new Proxy({ list: async () => [], pruneSpares: async () => {} }, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => undefined }) as never,
		namerFor: () => ({ name: async () => ({ title: "Fix it", settled: true, trouble: null }) }),
		now: () => new Date(fixture.clock.now()).toISOString(),
		policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
		ownerStationId: "my-prs", workersStationId: "my-workers",
		actionStationIds: { backlog: "my-backlog", fixers: "my-prs", reviewers: "my-reviewers", retrospective: "my-retrospective", upkeep: "my-upkeep" },
	})
	const session = { id: "sess-1", displayName: "worker:slot-1 · Fix it", alive: true }
	const prsActionsOf = async (briefedBy?: string) => (await delegation.capabilitiesFor(session, briefedBy === undefined ? {} : { briefedBy })).flatMap((grant) => grant.operations).filter((operation) => operation.startsWith("actions.my-prs."))
	expect(await prsActionsOf()).toEqual(["actions.my-prs.report"])
	await delegation.reconcile(tend, { sessions: [{ ...session, alive: true, conversation: { status: "running", revision: 2, epoch: 1, pendingRequests: 0 } } as never] })
	expect(await prsActionsOf()).toContain("actions.my-prs.reply")
	expect(await prsActionsOf("my-prs")).toContain("actions.my-prs.report")
})

const archivedPrsDelegation = (entry: Record<string, unknown>) => {
	const fixture = stationIoFixture();
	let entries: any[] = [entry]
	let intents: any[] = [{ slot: "slot-1", reason: "archive", cwd: "/clones/slot-1", at: "2026-10-29T16:00:00.000Z", sessionId: "sess-1" }]
	const roster = {
		entries: async () => entries,
		mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => {
			const next = change(entries); entries = next.entries; return next.result
		},
		patch: async (slot: string, change: (entry: any) => any) => { entries = entries.map((each) => each.slot === slot ? change(each) : each) },
	}
	const cleanup = {
		intents: async () => intents,
		mutate: async (change: (current: any[]) => { intents: any[]; result: unknown }) => {
			const next = change(intents); intents = next.intents; return next.result
		},
	}
	const delegation = createWorkerDelegation({ fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {}, createSlot: fixture.io.newId,
		roster: roster as never, cleanup: cleanup as never,
		workspacesAt: () => ({}) as never, settleHandovers: async () => {}, idleClones: "reclaim", peerEntries: async () => [], workspacesFor: () => ({}) as never,
		now: () => new Date(fixture.clock.now()).toISOString(),
		policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
		ownerStationId: "my-prs", workersStationId: "my-workers",
		actionStationIds: { backlog: "my-backlog", fixers: "my-prs", reviewers: "my-reviewers", retrospective: "my-retrospective", upkeep: "my-upkeep" },
	})
	return { delegation, entries: () => entries, intents: () => intents }
}

test("a live PRs Worker whose roster entry was archived, and whose PR's lanes still name it, is restored and granted its worker actions at once", async () => {
	const archived = { slot: "slot-1", sessionId: "sess-1", role: "background", origin: { kind: "station", stationId: "my-prs", goal: "Fix it" }, supervisor: null, root: "slot-1", goal: "Fix it", workspace: { mode: "isolated", cwd: "/clones/slot-1", repository: "monorepo", branch: "b" }, archived: true }
	const s = archivedPrsDelegation(archived)
	const granted = (await s.delegation.capabilitiesFor({ id: "sess-1", displayName: "worker:slot-1 · Fix it", alive: true }, { briefedBy: "my-prs" })).flatMap((grant) => grant.operations)
	expect(granted).toContain("actions.my-prs.report")
	expect(granted).toContain("actions.my-prs.reply")
	expect(s.entries()[0]!.archived).toBeUndefined()
	expect(s.intents()).toEqual([])
})

test("an archived PRs Worker whose lanes no longer name it, or whose session is not alive, stays archived with only the report action", async () => {
	const archived = { slot: "slot-1", sessionId: "sess-1", role: "background", origin: { kind: "station", stationId: "my-prs", goal: "Fix it" }, supervisor: null, root: "slot-1", goal: "Fix it", workspace: { mode: "conversation" }, archived: true }
	const s = archivedPrsDelegation(archived)
	expect(await s.delegation.capabilitiesFor({ id: "sess-1", displayName: "worker:slot-1 · Fix it", alive: true }, {})).toEqual([{ operations: ["actions.my-prs.report"], resources: ["@action"] }])
	expect(await s.delegation.capabilitiesFor({ id: "sess-1", displayName: "worker:slot-1 · Fix it", alive: false }, { briefedBy: "my-prs" })).toEqual([{ operations: ["actions.my-prs.report"], resources: ["@action"] }])
	expect(s.entries()[0]!.archived).toBe(true)
})

test("a Worker its supervisor archives with reach tree lets go of its PR leases before its session is archived", async () => {
	const fixture = stationIoFixture();
	const entries = [
		worker("egret", "sess-egret"),
		worker("builder", "sess-builder", { role: "background", supervisor: "sess-egret", root: "egret" }),
		worker("helper", "sess-helper", { role: "background", supervisor: "sess-builder", root: "egret" }),
	];
	const { roster } = rosterOf(entries);
	const clones = clonesOf(entries.map((entry) => entry.slot));
	const ctx = { sessions: entries.map((entry) => glance(entry.sessionId)) as never[] };
	const happened: string[] = [];
	let delegation!: ReturnType<typeof createWorkerDelegation>;
	const tend = {
		sessions: new Proxy({
			archive: async (id: string) => {
				happened.push(`archive ${id}`);
				await delegation.remove(tend as never, { reason: "archive", session: { id, displayName: id, alive: false } }, ctx);
			},
			messages: async () => ({ messages: [], revision: 0 }),
		}, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => ({}) }),
		manage: (start: () => { result: Promise<unknown>; teardown(): void }) => start().result,
	} as unknown as WorkerTend;
	delegation = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {}, createSlot: fixture.io.newId,
		releaseLeases: async (_tend, sessionId) => { happened.push(`release ${sessionId}`) },
		roster: roster as never,
		cleanup: { intents: async () => [], mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => change([]).result } as never,
		workspacesFor: () => clones.workspaces as never,
		workspacesAt: () => clones.workspaces as never,
		settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [],
		now: () => new Date(fixture.clock.now()).toISOString(),
		policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
	});

	const answer = await delegation.archiveMany(tend, ctx, { workers: [{ by: "sessionId", id: "sess-builder", reach: "tree", skipRunning: false }] }, { kind: "session", sessionId: "sess-egret" });
	expect(answer.refused).toEqual([]);
	await delegation.drainLeaving(tend, ctx);
	expect(happened).toEqual(["release sess-builder", "release sess-helper", "release sess-helper", "archive sess-helper", "release sess-builder", "archive sess-builder"]);
})

const toolTreeOf = (items: unknown[], epoch = { current: 1 }) => {
  const { delegation } = recoveryWith([
    worker("a", "sess-a"),
    worker("b", "sess-b", { role: "background", supervisor: "sess-a", root: "a" }),
  ], async () => [])
  const ctx = { sessions: [glance("sess-a")] } as never
  const tend = { sessions: { transcript: async () => ({ items: [...items], status: "running", revision: items.length, epoch: epoch.current }) } } as unknown as WorkerTend
  const read = (input: { cursor?: string; limit?: number; full?: boolean }, sessionId = "sess-a") =>
    delegation.logs(tend, ctx, { workerId: "b", ...input }, { kind: "session", sessionId })
  return { read }
}

const toolItem = (part: Record<string, unknown>) => ({ item: { role: "tool", parts: [{ kind: "tool", callId: "c", state: "done", ...part }] } })

test("a supervisor reads its child's tool calls with their input and output, not just their names", async () => {
  const { read } = toolTreeOf([
    toolItem({ name: "bash", input: { command: "git status" }, output: "On branch x\nnothing to commit" }),
    toolItem({ name: "codemode", input: { code: "return await tools.Read({ file_path: 'a.ts' })" }, output: "export {}" }),
  ])
  const answer = await read({})
  if (answer.status !== "ok") throw new Error(`expected an ok log, got ${answer.status}`)
  expect(answer.items.map((item) => item.tools)).toEqual([
    [{ tool: "bash", input: "git status", output: "On branch x\nnothing to commit", error: false }],
    [{ tool: "codemode", input: "return await tools.Read({ file_path: 'a.ts' })", output: "export {}", error: false }],
  ])
})

test("a long tool output keeps its head and tail around a cut marker, and full returns it whole", async () => {
  const output = `HEAD${"m".repeat(20_000 - 8)}TAIL`
  const { read } = toolTreeOf([toolItem({ name: "bash", input: { command: "cat big.log" }, output })])
  const clipped = await read({})
  if (clipped.status !== "ok") throw new Error(`expected an ok log, got ${clipped.status}`)
  const shown = clipped.items[0]!.tools[0]!.output!
  expect(shown.startsWith("HEAD")).toBe(true)
  expect(shown.endsWith("TAIL")).toBe(true)
  expect(shown).toContain("… 16000 characters cut …")
  const whole = await read({ full: true })
  if (whole.status !== "ok") throw new Error(`expected an ok log, got ${whole.status}`)
  expect(whole.items[0]!.tools[0]!.output).toBe(output)
})

test("a failed tool call carries the error flag, and a secret in its output is redacted", async () => {
  const { read } = toolTreeOf([toolItem({ name: "bash", state: "failed", input: { command: "deploy" }, output: "authorization=Bearer sk-live-secret\nexit 1" })])
  const answer = await read({})
  if (answer.status !== "ok") throw new Error(`expected an ok log, got ${answer.status}`)
  const [call] = answer.items[0]!.tools
  expect(call).toMatchObject({ tool: "bash", input: "deploy", error: true })
  expect(call!.output).not.toContain("sk-live-secret")
  expect(call!.output).toContain("[redacted]")
})

test("tool logs page by cursor and limit as before, and a session outside the tree is still refused", async () => {
  const { read } = toolTreeOf(Array.from({ length: 5 }, (_, n) => toolItem({ name: "bash", input: { command: `echo ${n}` }, output: String(n) })))
  const newest = await read({ limit: 2 })
  if (newest.status !== "ok") throw new Error(`expected an ok log, got ${newest.status}`)
  expect(newest.items.map((item) => item.index)).toEqual([3, 4])
  const older = await read({ limit: 2, cursor: newest.previousCursor!, full: true })
  if (older.status !== "ok") throw new Error(`expected an ok log, got ${older.status}`)
  expect(older.items.map((item) => item.tools[0]!.input)).toEqual(["echo 1", "echo 2"])
  await expect(read({}, "sess-z")).rejects.toThrow("not in your tree")
})

test("every item carries its timestamp when the transcript has one", async () => {
  const { read } = toolTreeOf([
    { item: { role: "user", at: "2026-11-05T13:50:00.000Z", parts: [{ kind: "text", text: "go" }] } },
    { item: { role: "agent", parts: [{ kind: "text", text: "on it" }] } },
  ])
  const answer = await read({})
  if (answer.status !== "ok") throw new Error(`expected an ok log, got ${answer.status}`)
  expect(answer.items.map((item) => item.at)).toEqual(["2026-11-05T13:50:00.000Z", null])
})

test("mail the Worker received shows who sent it and its text, and a station notice stays as it was", async () => {
  const mail = "[tend mail] Coordination messages delivered to this session — not ordinary human chat in this conversation.\n\nfrom session steady-whale · message 1\nRebase on main first.\n\nfrom station prs · message 2\nCI is green."
  const { read } = toolTreeOf([
    { item: { role: "user", parts: [{ kind: "text", text: mail }] } },
    { item: { role: "note", parts: [{ kind: "note", text: "Compacted the conversation.", note: "compaction" }] } },
  ])
  const answer = await read({})
  if (answer.status !== "ok") throw new Error(`expected an ok log, got ${answer.status}`)
  expect(answer.items[0]!.mail).toEqual([
    { from: "session steady-whale", text: "Rebase on main first." },
    { from: "station prs", text: "CI is green." },
  ])
  expect(answer.items[0]!.text).toBe("[mail from session steady-whale] [mail from station prs]")
  expect(answer.items[1]).toMatchObject({ text: "Compacted the conversation.", mail: [], tools: [] })
})

test("a cursor taken at the end reads nothing until the Worker adds items, then exactly those; a new epoch expires it", async () => {
  const items: unknown[] = [toolItem({ name: "bash", input: { command: "echo 0" }, output: "0" })]
  const epoch = { current: 1 }
  const { read } = toolTreeOf(items, epoch)
  const first = await read({})
  if (first.status !== "ok") throw new Error(`expected an ok log, got ${first.status}`)
  expect(first.nextCursor).not.toBeNull()
  const quiet = await read({ cursor: first.nextCursor! })
  if (quiet.status !== "ok") throw new Error(`expected an ok log, got ${quiet.status}`)
  expect(quiet.items).toEqual([])
  expect(quiet.nextCursor).toBe(first.nextCursor)
  items.push(toolItem({ name: "bash", input: { command: "echo 1" }, output: "1" }), toolItem({ name: "bash", input: { command: "echo 2" }, output: "2" }))
  const fresh = await read({ cursor: first.nextCursor! })
  if (fresh.status !== "ok") throw new Error(`expected an ok log, got ${fresh.status}`)
  expect(fresh.items.map((item) => item.tools[0]!.input)).toEqual(["echo 1", "echo 2"])
  epoch.current = 2
  expect(await read({ cursor: fresh.nextCursor! })).toMatchObject({ status: "cursor_expired" })
})

test("a cursor whose earlier items were rewritten underneath answers cursor_expired", async () => {
  const items: unknown[] = [
    { item: { role: "user", at: "2026-11-05T13:50:00.000Z", parts: [{ kind: "text", text: "go" }] } },
    { item: { role: "agent", at: "2026-11-05T13:50:05.000Z", parts: [{ kind: "text", text: "on it" }] } },
  ]
  const { read } = toolTreeOf(items)
  const first = await read({})
  if (first.status !== "ok") throw new Error(`expected an ok log, got ${first.status}`)
  items.splice(0, 2, { item: { role: "note", at: "2026-11-05T13:51:00.000Z", parts: [{ kind: "note", text: "Compacted.", note: "compaction" }] } }, { item: { role: "agent", at: "2026-11-05T13:51:01.000Z", parts: [{ kind: "text", text: "resumed" }] } })
  expect(await read({ cursor: first.nextCursor! })).toMatchObject({ status: "cursor_expired", message: "Transcript changed; read again without a cursor." })
})

test("a spare sweep that cannot remove a leftover folder warns once and never stops reconcile", async () => {
	const fixture = stationIoFixture();
	let entries: any[] = []
	const roster = {
		entries: async () => entries,
		mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => {
			const next = change(entries); entries = next.entries; return next.result
		},
		patch: async () => {},
	}
	const sessions = new Proxy({ messages: async () => ({ messages: [], nextRevision: 0 }) }, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => ({}) })
	const tend = { sessions } as unknown as WorkerTend
	const warnings: string[] = []
	const stuck = "/root/.9ae98998-remove-fd4b6d3a.tmp"
	const delegation = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: (line) => { warnings.push(line) }, createSlot: fixture.io.newId,
		roster: roster as never,
		cleanup: { intents: async () => [], mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => change([]).result } as never,
		workspacesAt: () => ({}) as never, settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [],
		workspacesFor: () => new Proxy({ list: async () => [], pruneSpares: async () => { throw new Error(`EACCES: permission denied, rm '${stuck}'`) } }, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => undefined }) as never,
		now: () => new Date(fixture.clock.now()).toISOString(),
		policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
	})
	const ctx = { sessions: [] }
	await expect(delegation.reconcile(tend, ctx)).resolves.toHaveProperty("summary")
	await expect(delegation.reconcile(tend, ctx)).resolves.toHaveProperty("summary")
	expect(warnings).toHaveLength(1)
	expect(warnings[0]).toContain(stuck)
})

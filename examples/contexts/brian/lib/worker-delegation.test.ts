import { expect, test } from "bun:test"

import { createWorkerDelegation, type WorkerTend } from "./worker-delegation"

test("automatic naming sends a name-only identity so the session subtitle is preserved", async () => {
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
		rename: async (id: string, identity: unknown) => { renamed.push({ id, identity }) },
		transcript: async () => ({ items: [{ kind: "message", role: "user", content: "Name this work" }] }),
	}, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => ({}) })
	const tend = { sessions } as unknown as WorkerTend
	const delegation = createWorkerDelegation({
		roster: roster as never,
		cleanup: { intents: async () => [], mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => change([]).result } as never,
		workspacesFor: () => new Proxy({ list: async () => [], pruneSpares: async () => {} }, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => undefined }) as never,
		namerFor: () => ({ name: async () => "A literal name" }),
		now: () => "2026-09-14T00:00:00.000Z",
	})
	await delegation.reconcile(tend, { sessions: [{ id: "sess-1", displayName: "Old", subtitle: "Keep me", alive: true, conversation: { status: "idle", revision: 2, epoch: 1, pendingRequests: 0 } } as never] })
	expect(renamed).toEqual([{ id: "sess-1", identity: { displayName: "A literal name" } }])
})

test("launch carries the authored goal as the session subtitle", async () => {
	let entries: any[] = []
	const roster = {
		entries: async () => entries,
		mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => { const next = change(entries); entries = next.entries; return next.result },
		patch: async (slot: string, change: (entry: any) => any) => { entries = entries.map((entry) => entry.slot === slot ? change(entry) : entry) },
	}
	const spawned: any[] = []
	const sessions = new Proxy({
		spawn: async (input: unknown) => { spawned.push(input); return { id: "sess-1" } },
		draw: async () => {},
	}, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => ({}) })
	const tend = { sessions } as unknown as WorkerTend
	const delegation = createWorkerDelegation({
		roster: roster as never,
		cleanup: { intents: async () => [], mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => change([]).result } as never,
		workspacesFor: () => ({}) as never,
		createSlot: () => "slot-1",
		now: () => "2026-09-14T00:00:00.000Z",
	})
	await delegation.delegate(tend, { sessions: [] }, { role: "frontline", goal: "Keep the context workspace healthy", origin: { kind: "user" }, workspace: { mode: "attached", cwd: "/work/context" } })
	expect(spawned[0]).toMatchObject({ subtitle: "Keep the context workspace healthy" })
})

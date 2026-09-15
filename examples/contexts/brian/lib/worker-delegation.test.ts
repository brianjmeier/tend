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

test("a Worker delegated on a ticket wears the ref from spawn: it rides the durable launch recipe, is bounded like the daemon bounds it, and is absent when none was given", async () => {
	let entries: any[] = []
	const roster = {
		entries: async () => entries,
		mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => { const next = change(entries); entries = next.entries; return next.result },
		patch: async (slot: string, change: (entry: any) => any) => { entries = entries.map((entry) => entry.slot === slot ? change(entry) : entry) },
	}
	const spawned: any[] = []
	const sessions = new Proxy({
		spawn: async (input: unknown) => { spawned.push(input); return { id: `sess-${spawned.length}` } },
		draw: async () => {},
	}, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => ({}) })
	const tend = { sessions } as unknown as WorkerTend
	let slots = 0
	const delegation = createWorkerDelegation({
		roster: roster as never,
		cleanup: { intents: async () => [], mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => change([]).result } as never,
		workspacesFor: () => ({}) as never,
		createSlot: () => `slot-${++slots}`,
		now: () => "2026-09-14T00:00:00.000Z",
	})
	const ref = { kind: "ticket", id: "THE-1", url: "https://linear.app/the/issue/THE-1", target: { context: "backlog", desk: "THE-1" } }
	await delegation.delegate(tend, { sessions: [] }, { role: "frontline", goal: "Build ticket THE-1", origin: { kind: "context", contextId: "backlog", goal: "Build ticket THE-1" }, workspace: { mode: "attached", cwd: "/work/the-1" }, refs: [ref] })
	expect(spawned[0]).toMatchObject({ refs: [ref] })
	expect(entries[0].recipe ?? entries[0].launch).toMatchObject({ refs: [ref] })

	await delegation.delegate(tend, { sessions: [] }, { role: "frontline", goal: "No ticket", origin: { kind: "user" }, workspace: { mode: "attached", cwd: "/work/none" }, refs: [] })
	expect("refs" in spawned[1]).toBe(false)

	await expect(delegation.delegate(tend, { sessions: [] }, { role: "frontline", goal: "Bad ref", origin: { kind: "user" }, workspace: { mode: "attached", cwd: "/work/bad" }, refs: [{ kind: "Ticket!", id: "x" }] })).rejects.toThrow("not a lowercase word")
	await expect(delegation.delegate(tend, { sessions: [] }, { role: "frontline", goal: "Too many", origin: { kind: "user" }, workspace: { mode: "attached", cwd: "/work/many" }, refs: Array.from({ length: 9 }, (_, index) => ({ kind: "ticket", id: `THE-${index}` })) })).rejects.toThrow("at most 8 refs")
})

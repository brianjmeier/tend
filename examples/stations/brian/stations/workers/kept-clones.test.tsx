import { afterEach, expect, test } from "bun:test"

import { act, cleanup, fireEvent, render, waitFor } from "../../../../../packages/renderer/test-support/render"
import { TendViewProvider, sessionKey, type RegionStage, type TendViewRuntime } from "tend/kit"

import { KeptClonesPlate } from "./kept-clones"
import type { KeptCloneFacts } from "./lib/worker-projection"

afterEach(() => { cleanup() })

const KEPT = { sessionsOnBoard: ["sess-a"], slots: ["a", "gone", "env"], lines: 2 }
const ANSWER = {
	clones: [
		{ slot: "a", sessionId: "sess-a", ticket: "THE-6838", branch: "brian/the-6838", commitsOnNoRemote: 3, reason: "Local commits or stashes are not covered by the recorded origin refs." },
		{ slot: "gone", sessionId: "sess-gone", ticket: null, branch: "brian/x", commitsOnNoRemote: 0, reason: "The checkout contains changed or untracked files." },
	],
	ignoredOnly: 1,
}

const shown = (kept: KeptCloneFacts = KEPT) => {
	const calls: { action: string; input: object }[] = []
	const opened: string[] = []
	const stage = { key: null, open: (key: string) => opened.push(key), close: () => {} } as unknown as RegionStage
	const dispatch = async (action: string, input: object) => { calls.push({ action, input }); return action === "keptClones" ? ANSWER : {} }
	const view = render(<TendViewProvider runtime={{ station: { id: "workers" } } as unknown as TendViewRuntime}><KeptClonesPlate kept={kept} sessionIds={new Set(["sess-a"])} dispatch={dispatch} stage={stage} /></TendViewProvider>)
	return { view, calls, opened }
}

test("the plate counts the lines without reading anything, and nothing stands with no clone kept", () => {
	const { view, calls } = shown()
	expect(view.getByRole("button", { name: /^Kept clones/, expanded: false }).textContent).toBe("Kept clones2")
	expect(calls).toEqual([])
	cleanup()
	expect(shown({ sessionsOnBoard: [], slots: [], lines: 0 }).view.queryByRole("button", { name: /^Kept clones/ })).toBeNull()
})

test("opened, it reads the lines: ticket, branch, commits on no remote, reason, and ignored-only clones as a count", async () => {
	const { view, calls } = shown()
	fireEvent.click(view.getByRole("button", { name: /^Kept clones/ }))
	await waitFor(() => expect(view.getByText("THE-6838")).toBeDefined())
	expect(calls).toEqual([{ action: "keptClones", input: {} }])
	expect(view.getByText("brian/the-6838")).toBeDefined()
	expect(view.getByText("3 commits on no remote")).toBeDefined()
	expect(view.getByText("Local commits or stashes are not covered by the recorded origin refs.")).toBeDefined()
	expect(view.getByText("1 more kept for ignored files only")).toBeDefined()
	expect(view.queryByText("env")).toBeNull()
})

test("Open opens a session still on the board; one no longer there has no Open", async () => {
	const { view, opened } = shown()
	fireEvent.click(view.getByRole("button", { name: /^Kept clones/ }))
	await waitFor(() => expect(view.getByText("THE-6838")).toBeDefined())
	const opens = view.getAllByRole("button", { name: "Open" })
	expect(opens).toHaveLength(1)
	fireEvent.click(opens[0]!)
	expect(opened).toEqual([sessionKey("sess-a")])
})

test("Delete asks first and sends confirmed: true only on the second press, and the line leaves", async () => {
	const { view, calls } = shown()
	fireEvent.click(view.getByRole("button", { name: /^Kept clones/ }))
	await waitFor(() => expect(view.getByText("THE-6838")).toBeDefined())
	fireEvent.click(view.getAllByRole("button", { name: "Delete" })[0]!)
	expect(calls.filter((call) => call.action === "delete")).toEqual([])
	expect(view.getByText("Delete this clone, 3 commits included?")).toBeDefined()
	await act(async () => { fireEvent.click(view.getByRole("button", { name: "Delete clone" })) })
	expect(calls.filter((call) => call.action === "delete")).toEqual([{ action: "delete", input: { workerId: "a", confirmed: true } }])
	await waitFor(() => expect(view.queryByText("THE-6838")).toBeNull())
})

test("a refused Delete keeps the line and says why", async () => {
	const dispatch = async (action: string) => { if (action === "delete") throw new Error("the daemon said no"); return ANSWER }
	const stage = { key: null, open: () => {}, close: () => {} } as unknown as RegionStage
	const view = render(<TendViewProvider runtime={{ station: { id: "workers" } } as unknown as TendViewRuntime}><KeptClonesPlate kept={KEPT} sessionIds={new Set()} dispatch={dispatch} stage={stage} /></TendViewProvider>)
	fireEvent.click(view.getByRole("button", { name: /^Kept clones/ }))
	await waitFor(() => expect(view.getByText("THE-6838")).toBeDefined())
	fireEvent.click(view.getAllByRole("button", { name: "Delete" })[0]!)
	await act(async () => { fireEvent.click(view.getByRole("button", { name: "Delete clone" })) })
	await waitFor(() => expect(view.getByText("the daemon said no")).toBeDefined())
	expect(view.getByText("THE-6838")).toBeDefined()
})


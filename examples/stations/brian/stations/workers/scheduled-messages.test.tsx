import { afterEach, expect, test } from "bun:test"

import { act, cleanup, fireEvent, render, waitFor } from "../../../../../packages/renderer/test-support/render"
import { TendViewProvider, type TendViewRuntime } from "tend/kit"

import { ScheduledMessagesPlate } from "./scheduled-messages"
import type { ScheduledSend } from "./lib/scheduled-sends"

afterEach(() => { cleanup() })

const record = (id: string, over: Partial<ScheduledSend> = {}): ScheduledSend => ({
	id,
	channel: "C0BHS7JUP1B",
	thread: null,
	topic: `pr-market:#${id}`,
	intent: `Ask for a review of #${id}`,
	checks: { prs: [Number(id)], require: ["ci-green"] },
	at: "2026-11-13T17:00:00.000Z",
	createdBy: { sessionId: "sess-lead", callsign: "sandy-bear" },
	state: "scheduled",
	composer: null,
	lastCheck: null,
	unreadTries: 0,
	reason: null,
	link: null,
	createdAt: "2026-11-12T14:00:00.000Z",
	updatedAt: "2026-11-12T14:00:00.000Z",
	...over,
})

const shown = (sends: readonly ScheduledSend[], refusal: string | null = null) => {
	const calls: { action: string; input: object }[] = []
	const dispatch = async (action: string, input: object) => {
		calls.push({ action, input })
		if (refusal !== null) throw new Error(refusal)
		return {}
	}
	const view = render(<TendViewProvider runtime={{ station: { id: "workers" } } as unknown as TendViewRuntime}><ScheduledMessagesPlate sends={sends} dispatch={dispatch} /></TendViewProvider>)
	return { view, calls }
}

test("it lists the upcoming sends with channel, intent, who scheduled them and the last check", () => {
	const { view } = shown([
		record("4432", { lastCheck: { at: "2026-11-13T17:00:00.000Z", passed: [4432], failed: [{ pr: 4102, failed: ["ci-green"] }] }, state: "composing" }),
		record("4303"),
	])
	expect(view.getByRole("button", { name: /^Scheduled messages/ }).textContent).toBe("Scheduled messages2")
	expect(view.getByText("Ask for a review of #4432")).toBeDefined()
	expect(view.getByText("Ask for a review of #4303")).toBeDefined()
	expect(view.getAllByText("C0BHS7JUP1B")).toHaveLength(2)
	expect(view.getAllByText("by sandy-bear")).toHaveLength(2)
	expect(view.getByText("Last check: #4432 passed; #4102 failed ci-green")).toBeDefined()
	expect(view.getAllByRole("button", { name: "Edit" })).toHaveLength(1)
	expect(view.getAllByRole("button", { name: "Cancel" })).toHaveLength(2)
})

test("Cancel cancels the send", async () => {
	const { view, calls } = shown([record("4432")])
	fireEvent.click(view.getByRole("button", { name: "Cancel" }))
	await waitFor(() => expect(calls).toEqual([{ action: "cancelScheduledSend", input: { id: "4432" } }]))
})

test("a refused edit keeps the form and says why", async () => {
	const { view } = shown([record("4432")], "Scheduled send 4432 is composing; only a scheduled one changes.")
	fireEvent.click(view.getByRole("button", { name: "Edit" }))
	fireEvent.click(view.getByRole("button", { name: "Save" }))
	await waitFor(() => expect(view.getByText("Scheduled send 4432 is composing; only a scheduled one changes.")).toBeDefined())
	expect(view.getByRole("textbox", { name: "What it should say" })).toBeDefined()
})

test("Edit changes what the send should say and when, and closes once saved", async () => {
	const { view, calls } = shown([record("4432")])
	fireEvent.click(view.getByRole("button", { name: "Edit" }))
	fireEvent.change(view.getByLabelText("What it should say"), { target: { value: "Only #4432, CI is green now" } })
	fireEvent.change(view.getByLabelText("When"), { target: { value: "2026-11-13T10:00:00-08:00" } })
	await act(async () => { fireEvent.click(view.getByRole("button", { name: "Save" })) })
	expect(view.queryByLabelText("What it should say")).toBeNull()
	expect(calls).toEqual([{ action: "editScheduledSend", input: { id: "4432", intent: "Only #4432, CI is green now", at: "2026-11-13T10:00:00-08:00" } }])
})

test("nothing stands when no send is upcoming", () => {
	expect(shown([]).view.queryByRole("button", { name: /^Scheduled messages/ })).toBeNull()
})

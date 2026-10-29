import { expect, test } from "bun:test"

import type { RosterEntry } from "./roster-entry"
import { noteRests } from "./worker-rest"
import { resultFromTranscript } from "./worker-diagnostics"

const RESTED = "2026-10-28T17:40:00.000Z"
const NOW = "2026-10-29T19:02:00.000Z"
const items = [
	{ item: { role: "user", parts: [{ kind: "text", text: "Open the PR and hand it to PRs." }], at: "2026-10-28T17:30:00.000Z" } },
	{ item: { role: "agent", parts: [{ kind: "text", text: "Opened #4184 for review." }], at: RESTED } },
]
const entry: RosterEntry = { slot: "windy-puffin", sessionId: "sess-puffin", role: "frontline", origin: { kind: "user" }, supervisor: null, root: "windy-puffin", goal: "Open #4184" }
const rosterOf = (start: RosterEntry[]) => {
	let entries = start
	return {
		entries: () => entries,
		patch: async (slot: string, change: (entry: RosterEntry) => RosterEntry) => { entries = entries.map((each) => (each.slot === slot ? change(each) : each)) },
	}
}
const lane = (status: string) => new Map([["sess-puffin", { id: "sess-puffin", displayName: "windy-puffin", alive: true, conversation: { program: "pi", status, revision: 3, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } } } as never]])

test("a lane at rest is stamped with the time it came to rest and its last words, read once; working again clears the stamp", async () => {
	const roster = rosterOf([entry])
	let reads = 0
	const tend = { sessions: { transcript: async () => { reads += 1; return { items } } } }
	await noteRests(tend, roster, lane("idle"), roster.entries(), () => NOW)
	await noteRests(tend, roster, lane("idle"), roster.entries(), () => NOW)
	expect(roster.entries()[0]!.rested).toEqual({ at: RESTED, said: "Opened #4184 for review." })
	expect(reads).toBe(1)
	await noteRests(tend, roster, lane("running"), roster.entries(), () => NOW)
	expect(roster.entries()[0]!.rested).toBeUndefined()
})

test("a transcript that cannot be read stamps the rest at the time it was seen", async () => {
	const roster = rosterOf([entry])
	await noteRests({ sessions: { transcript: async () => { throw new Error("gone") } } }, roster, lane("idle"), roster.entries(), () => NOW)
	expect(roster.entries()[0]!.rested).toEqual({ at: NOW, said: null })
})

test("came to rest without reporting carries the time the Worker came to rest, not the time it was read", () => {
	expect(resultFromTranscript({ items }, NOW)).toMatchObject({ summary: "Worker came to rest without reporting.", at: RESTED })
	expect(resultFromTranscript({ items: [] }, NOW).at).toBe(NOW)
})

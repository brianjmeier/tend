import { expect, test } from "bun:test"

import { daemonBoards } from "../testing/daemon-boards"
import { BATCHES_BOARD, BATCHES_PAGE, createBatchesPage } from "./batch-page"
import type { BatchTicket, RosterEntry } from "./roster-entry"

const queued = (ticket: string, told: boolean): BatchTicket => ({ ticket, requestId: `start-${ticket}`, brief: `Build ${ticket}`, told })
const batch = (slot: string, sessionId: string | undefined, queue: BatchTicket[], rest: Partial<RosterEntry> = {}): RosterEntry => ({
	slot, role: "frontline", origin: { kind: "user" }, supervisor: null, root: slot, goal: "Work a batch", ...(sessionId === undefined ? {} : { sessionId }), batch: { project: "p-upkeep", queue }, ...rest,
})

const LEAD = "lead"
const boardWorld = () => {
	const boards = daemonBoards({ [LEAD]: { planning: "Planning prep" } })
	return { tend: boards.tend, boards, page: () => boards.pageOn(LEAD, BATCHES_BOARD, BATCHES_PAGE)?.html ?? null }
}

const SESSIONS = [{ id: "sess-1", displayName: "Small fixes" }]

test("the lead's board shows each open batch with its queue in order, with an Open press once its Worker runs; a batch that is done leaves it, and with none the page leaves", async () => {
	const world = boardWorld()
	const draw = createBatchesPage("workers", { now: () => 0, warn: () => {} })
	await draw(world.tend, LEAD, [
		batch("b1", "sess-1", [queued("THE-1", true), queued("THE-2", false)]),
		batch("b2", undefined, [queued("THE-3", false)]),
		batch("b3", "sess-3", [queued("THE-4", true)], { done: { at: "2026-11-02T00:00:00.000Z", summary: "PR open", pr: 7, inputRevision: null } }),
	], SESSIONS)
	const html = world.page()!
	expect(world.boards.boardOn(LEAD, BATCHES_BOARD)?.name).toBe("Batches of small tickets")
	expect(html).toContain('data-board-session="sess-1"')
	expect(html).toContain("Small fixes · p-upkeep · THE-1 (given), THE-2 (queued)")
	expect(html).toContain("Starting · p-upkeep · THE-3 (queued)")
	expect(html).not.toContain("THE-4")
	await draw(world.tend, LEAD, [], SESSIONS)
	expect(world.page()).toBeNull()
})

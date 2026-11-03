import { expect, test } from "bun:test"

import { daemonBoards } from "../testing/daemon-boards"
import { createLeadPage } from "./lead-page"

const LEAD = "sess-lead"
const AT = { station: "workers", board: "unsaved-work", page: "unsaved-work", name: "Unsaved work" }
const HELD = { [LEAD]: { "b-progress": "Progress", planning: "Planning prep" } }

const world = (held: Parameters<typeof daemonBoards>[0] = HELD) => {
	const boards = daemonBoards(held)
	const warned: string[] = []
	let at = 1_000_000
	const draw = createLeadPage(AT, { now: () => at, warn: (line) => warned.push(line) })
	return { boards, warned, draw: (lead: string | null, html: string) => draw(boards.tend, lead, html), wait: (ms: number) => { at += ms } }
}

test("a lead holding other boards but not this one gets the board on the next pass, with its name and the page", async () => {
	const w = world()
	await w.draw(LEAD, "<h1>Kept</h1>")
	expect(w.boards.boardOn(LEAD, AT.board)?.name).toBe("Unsaved work")
	expect(w.boards.pageOn(LEAD, AT.board, AT.page)?.html).toBe("<h1>Kept</h1>")
	expect(w.boards.boardOn(LEAD, "planning")?.name).toBe("Planning prep")
	expect(w.warned).toEqual([])
})

test("a lead holding no boards at all gets the board and the page the same way", async () => {
	const w = world({})
	await w.draw(LEAD, "<h1>Kept</h1>")
	expect(w.boards.pageOn(LEAD, AT.board, AT.page)?.html).toBe("<h1>Kept</h1>")
	expect(w.warned).toEqual([])
})

test("a second pass with the same html writes nothing, and neither does a new helper reading the page already there", async () => {
	const w = world()
	await w.draw(LEAD, "<h1>Kept</h1>")
	await w.draw(LEAD, "<h1>Kept</h1>")
	expect(w.boards.patches).toHaveLength(1)
	await createLeadPage(AT, { now: () => 0, warn: () => {} })(w.boards.tend, LEAD, "<h1>Kept</h1>")
	expect(w.boards.patches).toHaveLength(1)
})

test("an empty page on a lead without the board makes no board and logs nothing", async () => {
	const w = world()
	await w.draw(LEAD, "")
	expect(w.boards.boardOn(LEAD, AT.board)).toBeUndefined()
	expect(w.boards.patches).toEqual([])
	expect(w.warned).toEqual([])
})

test("a changed page replaces the old one where the person left it, and an empty page removes it", async () => {
	const w = world()
	await w.draw(LEAD, "<h1>one</h1>")
	w.boards.move(LEAD, AT.board, AT.page, { x: 400 })
	await w.draw(LEAD, "<h1>two</h1>")
	expect(w.boards.pageOn(LEAD, AT.board, AT.page)).toMatchObject({ html: "<h1>two</h1>", x: 400 })
	await w.draw(LEAD, "")
	expect(w.boards.pageOn(LEAD, AT.board, AT.page)).toBeUndefined()
})

test("a repeated failure logs once for the same lead, board and reason, then retries only after the backoff, and a new reason logs again", async () => {
	const w = world()
	w.boards.refuseWith("The shelf is full.")
	await w.draw(LEAD, "<h1>Kept</h1>")
	await w.draw(LEAD, "<h1>Kept</h1>")
	await w.draw(LEAD, "<h1>Kept</h1>")
	expect(w.boards.patches).toHaveLength(1)
	expect(w.warned).toHaveLength(1)
	expect(w.warned[0]).toContain(LEAD)
	expect(w.warned[0]).toContain(AT.board)
	expect(w.warned[0]).toContain("The shelf is full.")

	w.wait(60_000)
	await w.draw(LEAD, "<h1>Kept</h1>")
	expect(w.boards.patches).toHaveLength(2)
	expect(w.warned).toHaveLength(1)

	await w.draw(LEAD, "<h1>Kept</h1>")
	w.wait(60_000)
	await w.draw(LEAD, "<h1>Kept</h1>")
	expect(w.boards.patches).toHaveLength(2)

	w.wait(60_000)
	w.boards.refuseWith("The session is gone.")
	await w.draw(LEAD, "<h1>Kept</h1>")
	expect(w.boards.patches).toHaveLength(3)
	expect(w.warned).toHaveLength(2)
	expect(w.warned[1]).toContain("The session is gone.")
})

test("once the failure clears the page draws, and a later failure logs again", async () => {
	const w = world()
	w.boards.refuseWith("The shelf is full.")
	await w.draw(LEAD, "<h1>one</h1>")
	w.boards.refuseWith(null)
	w.wait(60_000)
	await w.draw(LEAD, "<h1>one</h1>")
	expect(w.boards.pageOn(LEAD, AT.board, AT.page)?.html).toBe("<h1>one</h1>")
	w.boards.refuseWith("The shelf is full.")
	await w.draw(LEAD, "<h1>two</h1>")
	expect(w.warned).toHaveLength(2)
})

test("a failure on one lead does not hold back another lead's page", async () => {
	const w = world({ [LEAD]: { planning: "Planning prep" }, "sess-next": { planning: "Planning prep" } })
	await w.draw(LEAD, "<h1>Kept</h1>")
	w.boards.refuseWith("The session is gone.")
	await w.draw("sess-next", "<h1>Kept</h1>")
	expect(w.warned).toHaveLength(2)
	w.boards.refuseWith(null)
	await w.draw(LEAD, "<h1>Back</h1>")
	expect(w.boards.pageOn(LEAD, AT.board, AT.page)?.html).toBe("<h1>Back</h1>")
})

test("the page leaves the old lead once another session leads, even while the old lead was backing off", async () => {
	const w = world({ [LEAD]: { planning: "Planning prep" }, "sess-next": {} })
	await w.draw(LEAD, "<h1>one</h1>")
	w.boards.refuseWith("A moment.")
	await w.draw(LEAD, "<h1>two</h1>")
	w.boards.refuseWith(null)
	await w.draw("sess-next", "<h1>two</h1>")
	expect(w.boards.pageOn(LEAD, AT.board, AT.page)).toBeUndefined()
	expect(w.boards.pageOn("sess-next", AT.board, AT.page)?.html).toBe("<h1>two</h1>")
})

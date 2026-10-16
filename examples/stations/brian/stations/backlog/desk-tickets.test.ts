import { expect, test } from "bun:test"

import { deskTickets, forgettingDeskTickets } from "./desk-tickets"
import type { TicketGlance, TicketSource, TicketStanding } from "./sources/contract"

const FRESH_MS = 5 * 60_000

const world = () => {
  let clock = 0
  const asked: { project: string; standing: TicketStanding }[] = []
  const glance = (id: string): TicketGlance => ({ id, title: id, url: null, priority: "none", status: "backlog", state: "Backlog", cycle: null, sortOrder: 0 })
  const source = {
    projectTickets: async (project: string, standing: TicketStanding) => {
      asked.push({ project, standing })
      return [glance(`THE-${asked.length}`)]
    },
    create: async () => "THE-100",
    update: async () => {},
  } as unknown as TicketSource
  return { asked, source, now: () => clock, pass: (ms: number) => { clock += ms } }
}

test("a cached read shares the project's tickets while they are fresh, and reads them again once they are not", async () => {
  const w = world()
  const cache = deskTickets(w.now, FRESH_MS)
  await cache.read(w.source, "p1", "open", "cached")
  w.pass(FRESH_MS - 1)
  await cache.read(w.source, "p1", "open", "cached")
  expect(w.asked).toHaveLength(1)
  w.pass(1)
  await cache.read(w.source, "p1", "open", "cached")
  expect(w.asked).toHaveLength(2)
})

test("a fresh read asks the source now, and the cached reads after it share what it read", async () => {
  const w = world()
  const cache = deskTickets(w.now, FRESH_MS)
  await cache.read(w.source, "p1", "open", "cached")
  expect((await cache.read(w.source, "p1", "open", "fresh")).map((ticket) => ticket.id)).toEqual(["THE-2"])
  expect((await cache.read(w.source, "p1", "open", "cached")).map((ticket) => ticket.id)).toEqual(["THE-2"])
  expect(w.asked).toHaveLength(2)
})

test("a ticket Backlog creates or changes through the source drops every desk's held tickets, so the next cached read asks again", async () => {
  const w = world()
  const cache = deskTickets(w.now, FRESH_MS)
  const writing = forgettingDeskTickets(w.source, cache)
  await cache.read(w.source, "p1", "open", "cached")
  await cache.read(w.source, "p1", "closed", "cached")
  await writing.update("THE-1", { priority: "high" })
  await cache.read(w.source, "p1", "open", "cached")
  await writing.create({ title: "A new one", body: "" })
  await cache.read(w.source, "p1", "closed", "cached")
  expect(w.asked.map(({ standing }) => standing)).toEqual(["open", "closed", "open", "closed"])
})

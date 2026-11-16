import { expect, test } from "bun:test"

import { done, type Hand, type TendyId } from "tend"
import { fixtureRole, fixtureSupervisor, fixtureTool, garden } from "tend/testing"

const DAY = 86_400_000
const HOUR = 3_600_000

const planted = () => garden({ tools: [fixtureTool], roles: [fixtureRole, fixtureSupervisor] })

const tendyOf = (who: Hand): TendyId => {
  if (who.kind !== "tendy") throw new Error("the test wore no Tendy")
  return who.tendy
}

test("a builder leases a database and gets the same one back until it gives it back", async () => {
  const builder = planted().wear("builder")
  expect(await builder.call("databases.lease", {})).toEqual(done("database", "db-1"))
  expect(await builder.call("databases.lease", {})).toEqual(done("database", "db-1"))
  expect(await builder.call("databases.held", {})).toEqual(done("database", "db-1"))
  await builder.call("databases.release", {})
  expect(await builder.call("databases.held", {})).toEqual(done("database", null))
})

test("the databases tool takes back a lease left idle past its limit, looking as the Builder that picks it", async () => {
  const g = planted()
  const builder = g.wear("builder")
  await builder.call("databases.lease", {})
  await g.advance(DAY)
  expect(await builder.call("databases.held", {})).toEqual(done("database", "db-1"))
  const looked = await g.advance(HOUR)
  expect(looked).toContainEqual({ listener: "take-back-idle" as never, for: builder.caller.who, seen: "acting" })
  await g.acted()
  expect(await builder.call("databases.held", {})).toEqual(done("database", null))
})

test("the idle limit is the person's to choose", async () => {
  const g = planted()
  g.choose("databases.idleLimit", HOUR / 2)
  const builder = g.wear("builder")
  await builder.call("databases.lease", {})
  await g.advance(HOUR)
  await g.acted()
  expect(await builder.call("databases.held", {})).toEqual(done("database", null))
})

test("Home's board reads the leases the databases tool publishes by name", async () => {
  const g = planted()
  const builder = g.wear("builder")
  await builder.call("databases.lease", {})
  expect(g.published("databases.leases")).toBeNull()
  await g.advance(60_000)
  const holder = tendyOf(builder.caller.who)
  expect(g.published("databases.leases")).toEqual({ from: "databases", items: [{ id: "db-1", title: "db-1", end: holder, word: null, tone: "plain" }] })
  expect(g.sources()).toEqual({ "databases.leases": { shape: "list", params: [] } })
})

test("a builder holding a database is reminded every hour to give it back, by mail to itself", async () => {
  const g = planted()
  const builder = g.wear("builder")
  await g.advance(HOUR)
  expect(g.record().mails).toEqual([])
  await builder.call("databases.lease", {})
  await g.advance(HOUR)
  await g.acted()
  const holder = tendyOf(builder.caller.who)
  expect(g.record().mails).toEqual([
    { by: { kind: "tendy", tendy: holder }, to: holder, body: "You still hold db-1. Give it back with `databases.release` once the tests pass." },
  ])
})

test("safety lets a read through, asks the person before a write, and settles the write from the answer", async () => {
  const g = planted()
  g.supervise(g.home, "safety")
  const builder = g.wear("builder")
  expect(await builder.call("databases.held", {})).toEqual(done("database", null))
  const asked = await builder.call("databases.lease", {})
  expect(asked.kind).toBe("queued")
  const ask = g.record().asks[0]!
  expect(ask.questions[0]?.question).toBe("Let it call databases.lease?")
  expect(await g.answer(ask.id, "Let it through")).toEqual(done("database", "db-1"))
  await builder.call("databases.release", {})
  const second = g.record().asks[1]!
  const kept = await g.answer(second.id, "Keep it out")
  expect(kept.kind === "refused" && kept.refusal.why).toBe("safety refused databases.release: the person kept it out")
  expect(g.record().mails).toEqual([])
})

test("a Tendy that leaves gives its database back", async () => {
  const g = planted()
  const builder = g.wear("builder")
  const other = g.wear("builder")
  await builder.call("databases.lease", {})
  await g.leave(tendyOf(builder.caller.who))
  expect(await other.call("databases.lease", {})).toEqual(done("database", "db-1"))
})

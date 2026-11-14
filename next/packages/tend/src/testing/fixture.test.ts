import { expect, test } from "bun:test"

import { done, type SessionId } from "tend"
import { fixtureRole, fixtureTool, garden } from "tend/testing"

const planted = () => garden({ tools: [fixtureTool], roles: [fixtureRole] })

test("the fixture role counts each start through its typed wrapper, as an agent's call would", async () => {
  const g = planted()
  const tend = g.wear("counter")
  expect(await g.emit(tend, { kind: "started" })).toEqual([{ rule: "count-starts" as never, outcome: { kind: "settled" } }])
  await g.emit(g.wear("counter"), { kind: "started" })
  expect(await tend.call("tally.read", { name: "starts" })).toEqual(done("count", 2))
})

test("a rule whose typed wrapper meets a queued call parks its caller, never fails", async () => {
  const g = planted()
  const tend = g.wear("counter")
  const ran = await g.emit(tend, { kind: "mail", from: { kind: "person" }, body: "count again" })
  expect(ran).toEqual([{ rule: "wait-for-tally" as never, outcome: { kind: "parked", condition: { waitsFor: "the person to open the tally", on: { kind: "authored" } } } }])
})

test("the fixture tool's store is shared by every caller and its step is the person's to choose", async () => {
  const g = planted()
  g.choose("tally.step", 5)
  await g.wear("counter").call("tally.add", { name: "cups" })
  expect(await g.wear("counter").call("tally.add", { name: "cups" })).toEqual(done("count", 10))
})

test("a session the roster holds is let go of by the fixture tool when it leaves", async () => {
  const g = planted()
  const started = await g.wear("counter").start("counter", "Count with `tally.add`.")
  const session = (started.kind === "done" ? started.done.started : null) as SessionId
  const worker = g.wearAs("counter", { kind: "session", session })
  await worker.call("tally.add", { name: "plates" })
  expect(await worker.call("tally.last", {})).toEqual(done("name", "plates"))
  await g.leave(session)
  expect(await worker.call("tally.last", {})).toEqual(done("name", null))
})

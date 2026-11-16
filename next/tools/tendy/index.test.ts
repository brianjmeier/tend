import { describe, expect, test } from "bun:test"

import { defineRole, done, doneAll, refused, type Answer, type Json, type Report, type RoleId, type Tend, type TendyId } from "tend"
import { garden } from "tend/testing"

import tendy from "./index"

const role = (id: string, tools: readonly string[]) =>
  defineRole({ id, tools, listens: [], supervises: [], skills: [], settings: [], secrets: [], template: "garden", helpers: [], supervisedBy: [], worksIn: { kind: "folder" } })

const ALL = ["tendy.start", "tendy.handOff", "tendy.listen", "tendy.unlisten", "tendy.listeners", "tendy.peers"]

const planted = () => garden({ tools: [tendy], roles: [role("builder", ALL), role("helper", []), role("bare", [])] })

const kindOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind)

const tendyOf = (tend: Tend): TendyId => {
  const who = tend.caller.who
  if (who.kind !== "tendy") throw new Error("the test wears a Tendy")
  return who.tendy
}

const LISTENER = { id: "pr-green", every: 1000, when: "async (tend) => 'green'", then: "async (tend, seen) => tend.mail('t-home', seen)" }

describe("tendy.start", () => {
  const parentOf = (g: ReturnType<typeof planted>, tendy: TendyId): TendyId | null => g.roster.roster().entries.find((entry) => entry.id === tendy)?.parent ?? null

  test("inside starts a Tendy as the caller, in the caller's own garden", async () => {
    const g = planted()
    const builder = g.wear("builder")
    const answer = await builder.call("tendy.start", { role: "helper", brief: "read the failing test", place: "inside" })
    expect(answer.kind).toBe("done")
    const started = g.record().starts
    expect(started).toEqual([{ by: builder.caller.who, tendy: started[0]!.tendy, role: "helper" as RoleId, brief: "read the failing test", place: "inside", once: null }])
    expect(answer).toEqual(done("started", started[0]!.tendy))
    expect(parentOf(g, started[0]!.tendy)).toBe(tendyOf(builder))
  })

  test("beside starts a Tendy as the caller, next to it in the garden it stands in", async () => {
    const g = planted()
    const builder = g.wear("builder")
    const answer = await builder.call("tendy.start", { role: "helper", brief: "review the change", place: "beside" })
    const started = g.record().starts
    expect(started).toEqual([{ by: builder.caller.who, tendy: started[0]!.tendy, role: "helper" as RoleId, brief: "review the change", place: "beside", once: null }])
    expect(answer).toEqual(done("started", started[0]!.tendy))
    expect([parentOf(g, started[0]!.tendy), parentOf(g, tendyOf(builder))]).toEqual([g.home, g.home])
  })

  test("a place that is neither inside nor beside is refused as invalid, naming both, and nothing starts", async () => {
    const g = planted()
    const builder = g.wear("builder")
    const answer = await builder.call("tendy.start", { role: "helper", brief: "read it", place: "below" })
    expect(answer).toEqual(refused("invalid", "a start's place is inside or beside, not \"below\": inside starts the Tendy in your own garden, beside starts it next to you in the garden you stand in"))
    expect(kindOf(await builder.call("tendy.start", { role: "helper", brief: "read it" }))).toBe("invalid")
    expect(g.record().starts).toEqual([])
  })

  test("its words name both places and what each is for", () => {
    const says = tendy.actions.start.says
    expect(["inside", "your own garden", "works for you alone", "beside", "the garden you stand in", "a peer on the same project"].filter((words) => !says.includes(words))).toEqual([])
  })

  test("an empty brief is refused and nothing starts", async () => {
    const g = planted()
    const builder = g.wear("builder")
    for (const brief of ["", " \n"]) expect(kindOf(await builder.call("tendy.start", { role: "helper", brief, place: "inside" }))).toBe("invalid")
    expect(g.record().starts).toEqual([])
  })

  test("a role the garden does not hold is refused by the owner, naming the closest", async () => {
    const g = planted()
    const answer = await g.wear("builder").call("tendy.start", { role: "helpr", brief: "read it", place: "inside" })
    expect(answer.kind === "refused" ? answer.refusal.kind : null).toEqual({ kind: "unknown", closest: expect.arrayContaining(["helper"]) })
    expect(g.record().starts).toEqual([])
  })
})

describe("tendy.listen, tendy.listeners and tendy.unlisten", () => {
  test("a listener added as the caller runs as the caller and acts while its when holds", async () => {
    const g = planted()
    const builder = g.wear("builder")
    g.isolate.teach(LISTENER.when, async () => "green")
    g.isolate.teach(LISTENER.then, async (tend, args) => {
      await tend.mail(g.home, String(args[0]))
      return null
    })
    expect(await builder.call("tendy.listen", LISTENER)).toEqual(done("listening", "pr-green"))
    await g.advance(2000)
    await g.acted()
    expect(g.isolate.ran().map((run) => run.by)).toEqual([builder.caller.who, builder.caller.who, builder.caller.who, builder.caller.who])
    expect(g.record().mails).toEqual([
      { by: builder.caller.who, to: g.home, body: "green" },
      { by: builder.caller.who, to: g.home, body: "green" },
    ])
  })

  test("listeners answers the caller's own listeners, as their source, and no other Tendy's", async () => {
    const g = planted()
    const builder = g.wear("builder")
    const other = g.wear("builder")
    await builder.call("tendy.listen", LISTENER)
    await other.call("tendy.listen", { ...LISTENER, id: "theirs" })
    expect(await builder.call("tendy.listeners", {})).toEqual(done("listeners", [LISTENER]))
  })

  test("a listener with no interval or no source is refused by the SDK and nothing listens", async () => {
    const g = planted()
    const builder = g.wear("builder")
    const inputs: readonly Json[] = [{ ...LISTENER, every: 0 }, { ...LISTENER, every: 1.5 }, { ...LISTENER, when: " " }, { ...LISTENER, id: "two words" }]
    for (const input of inputs) expect(kindOf(await builder.call("tendy.listen", input))).toBe("invalid")
    expect(await builder.call("tendy.listeners", {})).toEqual(done("listeners", []))
  })

  test("unlisten removes the caller's listener, and an id it does not hold is refused unknown", async () => {
    const g = planted()
    const builder = g.wear("builder")
    await builder.call("tendy.listen", LISTENER)
    expect(await builder.call("tendy.unlisten", { id: "pr-green" })).toEqual(done("unlistened", "pr-green"))
    expect(await builder.call("tendy.listeners", {})).toEqual(done("listeners", []))
    expect(kindOf(await builder.call("tendy.unlisten", { id: "pr-green" }))).toBe("unknown")
  })
})

describe("tendy.peers", () => {
  test("answers the caller, the Tendies beside it in its garden and those below it, never a helper or a Tendy of another garden", async () => {
    const g = planted()
    const builder = g.wear("builder")
    const other = tendyOf(g.wear("bare"))
    const home = g.roster.roster().entries[0]!
    g.roster.put({ ...home, id: "t-supervisor-help" as TendyId, name: "help", role: "helper" as RoleId, parent: other, helping: "helper" as RoleId })
    g.roster.put({ ...home, id: "t-elsewhere" as TendyId, name: "elsewhere", role: "bare" as RoleId, parent: other })
    g.roster.put({ ...home, id: "t-below" as TendyId, name: "below", role: "bare" as RoleId, parent: tendyOf(builder) })
    const answer = await builder.call("tendy.peers", {})
    expect(answer).toEqual(
      done("peers", [
        { id: tendyOf(builder), name: "sprout 1", role: "builder", parent: g.home, state: { kind: "idle" } },
        { id: other, name: "sprout 2", role: "bare", parent: g.home, state: { kind: "idle" } },
        { id: "t-below", name: "below", role: "bare", parent: tendyOf(builder), state: { kind: "idle" } },
      ]),
    )
  })
})

describe("tendy.handOff", () => {
  const WORK = { role: "helper", title: "Fix the shelf test", brief: "the shelf test fails on an empty shelf" }

  test("a hand-off to a role someone wears in the caller's garden reaches them, and answers who by name", async () => {
    const g = planted()
    const builder = g.wear("builder")
    const helper = tendyOf(g.wear("helper"))
    const answer = await builder.call("tendy.handOff", { ...WORK, report: "the empty case is not covered" })
    expect(answer).toEqual(doneAll({ handedTo: "helper", reached: "sprout 2" }))
    expect(g.record().handOffs).toEqual([{ by: builder.caller.who, to: "helper" as RoleId, reached: helper, work: { title: WORK.title, brief: WORK.brief, report: "the empty case is not covered" as Report } }])
  })

  test("a hand-off with no report carries none", async () => {
    const g = planted()
    const builder = g.wear("builder")
    g.wear("helper")
    await builder.call("tendy.handOff", WORK)
    expect(g.record().handOffs.map((one) => one.work)).toEqual([{ title: WORK.title, brief: WORK.brief, report: null }])
  })

  test("a hand-off to a role nobody wears waits, saying for whom, and reaches the first Tendy that wears it", async () => {
    const g = planted()
    const builder = g.wear("builder")
    const answer = await builder.call("tendy.handOff", { ...WORK, role: "bare" })
    expect(answer).toEqual({ kind: "queued", condition: { waitsFor: "someone wearing bare in the garden of home", on: { kind: "role" } } })
    expect(g.record().handOffs).toEqual([])
    const bare = tendyOf(g.wear("bare"))
    expect(g.record().handOffs.map((one) => one.reached)).toEqual([bare])
  })

  test("a blank title or a blank brief is refused in words, and nothing is handed off", async () => {
    const g = planted()
    const builder = g.wear("builder")
    g.wear("helper")
    expect(await builder.call("tendy.handOff", { ...WORK, title: " " })).toEqual(refused("invalid", "a hand-off needs a title: say in a few words what the work is"))
    expect(await builder.call("tendy.handOff", { ...WORK, brief: "\n" })).toEqual(refused("invalid", "a hand-off needs a brief: say what the work is for and what is known"))
    expect(g.record().handOffs).toEqual([])
  })

  test("a role the garden does not hold is refused, naming the closest", async () => {
    const g = planted()
    const answer = await g.wear("builder").call("tendy.handOff", { ...WORK, role: "helpr" })
    expect(answer).toEqual(refused({ kind: "unknown", closest: expect.arrayContaining(["helper"]) }, "no role is called helpr"))
    expect(g.record().handOffs).toEqual([])
  })

  test("its words tell an agent the work goes to a role, never to a Tendy it names, and waits when nobody wears it", () => {
    expect(tendy.actions.handOff.says).toBe(
      "Hands a piece of work to whoever wears the role you name: you name the role, never a Tendy, and Tend finds who wears it. When nobody wears it yet, the work waits and reaches the first Tendy that does. Give a short title, a brief that says what the work is for, and a report of what you found if you have one.",
    )
  })
})

describe("onlyReads", () => {
  test("only listeners and peers say they only read", () => {
    const reads = Object.entries(tendy.actions).filter(([, action]) => action.onlyReads).map(([name]) => name)
    expect(reads.sort()).toEqual(["listeners", "peers"])
  })
})

describe("admission", () => {
  test("a role that does not pick a tendy call is denied by the garden, and nothing starts or listens", async () => {
    const g = planted()
    const bare = g.wear("bare")
    const inputs: readonly [string, Json][] = [
      ["tendy.start", { role: "helper", brief: "go", place: "inside" }],
      ["tendy.handOff", { role: "helper", title: "go", brief: "go" }],
      ["tendy.listen", LISTENER],
      ["tendy.unlisten", { id: "pr-green" }],
      ["tendy.listeners", {}],
      ["tendy.peers", {}],
    ]
    for (const [call, input] of inputs) {
      expect(await bare.call(call, input)).toEqual({ kind: "refused", refusal: { kind: { kind: "denied" }, why: `bare does not pick ${call}` } })
    }
    expect(g.record().starts).toEqual([])
    expect(g.record().handOffs).toEqual([])
    expect(bare.listeners()).toEqual([])
  })
})

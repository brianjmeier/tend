import { describe, expect, test } from "bun:test"

import { defineRole, done, refused, type Answer, type Json, type RoleId, type Tend, type TendyId, type ToolId } from "tend"
import { garden } from "tend/testing"

import tendy from "./index"

const role = (id: string, tools: readonly string[]) =>
  defineRole({ id, tools, listens: [], skills: [], settings: [], secrets: [], template: "garden", helpers: [], worksIn: { kind: "folder" } })

const ALL = ["tendy.start", "tendy.startOnce", "tendy.listen", "tendy.unlisten", "tendy.listeners", "tendy.peers"]

const planted = () => garden({ tools: [tendy], roles: [role("builder", ALL), role("helper", []), role("bare", [])] })

const kindOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind)

const tendyOf = (tend: Tend): TendyId => {
  const who = tend.caller.who
  if (who.kind !== "tendy") throw new Error("the test wears a Tendy")
  return who.tendy
}

describe("tendy.startOnce", () => {
  const once = { key: "review 1", role: "helper", brief: "review the change", place: "beside" }

  test("the same key, role, brief and place start one Tendy and answer it again", async () => {
    const g = planted()
    const builder = g.wear("builder")
    const first = await builder.call("tendy.startOnce", once)
    const again = await builder.call("tendy.startOnce", once)
    const started = g.record().starts
    expect([started.map((start) => [start.role, start.place, start.once]), first, again]).toEqual([[["helper", "beside", "review 1"]], done("started", started[0]!.tendy), done("started", started[0]!.tendy)] as never)
  })

  test("another brief under a key that already started one is refused, and another key starts another", async () => {
    const g = planted()
    const builder = g.wear("builder")
    await builder.call("tendy.startOnce", once)
    const other = await builder.call("tendy.startOnce", { ...once, brief: "review it again" })
    const next = await builder.call("tendy.startOnce", { ...once, key: "review 2" })
    expect([kindOf(other), next.kind, g.record().starts.length]).toEqual(["invalid", "done", 2])
  })

  test("an empty key, an empty brief and a place that is neither are refused and nothing starts", async () => {
    const g = planted()
    const builder = g.wear("builder")
    const tries = [{ ...once, key: " " }, { ...once, brief: "" }, { ...once, place: "below" }]
    const kinds: string[] = []
    for (const input of tries) kinds.push(kindOf(await builder.call("tendy.startOnce", input)))
    expect([kinds, g.record().starts]).toEqual([["invalid", "invalid", "invalid"], []])
  })

  test("its words say what the key is for", () => {
    const says = tendy.actions.startOnce.says
    expect(["at most once", "key", "answers the Tendy it started", "inside", "beside"].filter((words) => !says.includes(words))).toEqual([])
  })
})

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
    g.roster.put({ ...home, id: "t-supervisor-help" as TendyId, name: "help", role: "helper" as RoleId, parent: other, helping: "safety-rules" as ToolId })
    g.roster.put({ ...home, id: "t-elsewhere" as TendyId, name: "elsewhere", role: "bare" as RoleId, parent: other })
    g.roster.put({ ...home, id: "t-below" as TendyId, name: "below", role: "bare" as RoleId, parent: tendyOf(builder) })
    const answer = await builder.call("tendy.peers", {})
    expect(answer).toEqual(
      done("peers", [
        { id: tendyOf(builder), name: "sprout 1", role: "builder", parent: g.home, state: { kind: "idle" }, result: null },
        { id: other, name: "sprout 2", role: "bare", parent: g.home, state: { kind: "idle" }, result: null },
        { id: "t-below", name: "below", role: "bare", parent: tendyOf(builder), state: { kind: "idle" }, result: null },
      ]),
    )
  })
})

describe("its actions", () => {
  test("are start, startOnce, takeRole, leaveResult, result, proposeName, listen, unlisten, listeners and peers, and a hand-off is answered as any action the tool lacks", async () => {
    expect(Object.keys(tendy.actions).sort()).toEqual(["leaveResult", "listen", "listeners", "peers", "proposeName", "result", "start", "startOnce", "takeRole", "unlisten"])
    const builder = planted().wear("builder")
    const asked = async (call: string): Promise<Answer> => builder.call(call, { role: "helper", title: "go", brief: "go" })
    expect(await asked("tendy.handOff")).toEqual(refused("denied", "builder does not pick tendy.handOff"))
    expect(await asked("tendy.nothing")).toEqual(refused("denied", "builder does not pick tendy.nothing"))
  })
})

describe("onlyReads", () => {
  test("listen says what its source is handed and its limits, so an agent can write one from the words alone", () => {
    const says = tendy.actions.listen.says
    for (const word of ["async (tend) =>", "async (tend, seen) =>", "null or false", "call(name, input)", "mail(caller.who.tendy, body) to wake yourself", "store.get, put, remove and keys", "1000", "16"]) expect(says).toContain(word)
  })

  test("only listeners, peers and result say they only read", () => {
    const reads = Object.entries(tendy.actions).filter(([, action]) => action.onlyReads).map(([name]) => name)
    expect(reads.sort()).toEqual(["listeners", "peers", "result"])
  })
})

describe("admission", () => {
  test("a role that does not pick a tendy call is denied by the garden, and nothing starts or listens", async () => {
    const g = planted()
    const bare = g.wear("bare")
    const inputs: readonly [string, Json][] = [
      ["tendy.start", { role: "helper", brief: "go", place: "inside" }],
      ["tendy.listen", LISTENER],
      ["tendy.unlisten", { id: "pr-green" }],
      ["tendy.listeners", {}],
      ["tendy.peers", {}],
    ]
    for (const [call, input] of inputs) {
      expect(await bare.call(call, input)).toEqual({ kind: "refused", refusal: { kind: { kind: "denied" }, why: `bare does not pick ${call}` } })
    }
    expect(g.record().starts).toEqual([])
    expect(bare.listeners()).toEqual([])
  })
})

describe("tendy.takeRole", () => {
  const takers = () => garden({ tools: [tendy], roles: [role("builder", [...ALL, "tendy.takeRole"]), role("fixer", ["tendy.peers"]), role("bare", [])] })

  test("changes the caller's own role, so its next call is admitted by the new role's picks", async () => {
    const g = takers()
    const builder = g.wear("builder")
    expect(await builder.call("tendy.takeRole", { role: "fixer" })).toEqual(done("role", "fixer"))
    expect(g.roster.roster().entries.find((entry) => entry.id === tendyOf(builder))?.role).toBe("fixer" as RoleId)
    expect([(await builder.call("tendy.peers", {})).kind, kindOf(await builder.call("tendy.takeRole", { role: "builder" }))]).toEqual(["done", "denied"])
  })

  test("takes one input, the role, and names no Tendy: another Tendy's role cannot be asked for", async () => {
    const g = takers()
    const builder = g.wear("builder")
    const other = g.wear("bare")
    expect(Object.keys(tendy.actions.takeRole.input)).toEqual(["role"])
    expect(kindOf(await builder.call("tendy.takeRole", { role: "fixer", tendy: tendyOf(other) }))).toBe("invalid")
    expect(g.roster.roster().entries.find((entry) => entry.id === tendyOf(other))?.role).toBe("bare" as RoleId)
  })

  test("its words say the turn it is called in ends with the tools it has, and the next turn has the new role's", () => {
    const says = tendy.actions.takeRole.says
    expect(["your own role", "this turn", "the tools you have now", "next turn", "new role's"].filter((words) => !says.includes(words))).toEqual([])
  })
})

describe("a result", () => {
  const leavers = () => garden({ tools: [tendy], roles: [role("builder", [...ALL, "tendy.leaveResult", "tendy.result"]), role("bare", ["tendy.peers"])] })
  const atOf = (tend: Tend): string => new Date(tend.world.clock.now()).toISOString()

  test("tendy.leaveResult leaves the caller's own and names its id; tendy.peers lists each one's whole result, words included; tendy.result reads it by id or name", async () => {
    const g = leavers()
    const builder = g.wear("builder")
    const peer = g.wear("builder")
    const at = atOf(builder)
    const left = await builder.call("tendy.leaveResult", { outcome: "approved", words: "Two tests added." })
    const id = left.kind === "done" ? (left.done["left"] as { readonly id: Json }).id : null
    const whole = { id, outcome: "approved", words: "Two tests added.", at }
    expect([typeof id, left]).toEqual(["string", done("left", { id, outcome: "approved", at })])
    const listed = await peer.call("tendy.peers", {})
    expect(listed.kind === "done" ? (listed.done.peers as readonly { readonly result: Json }[]).map((one) => one.result) : null).toEqual([null, whole])
    expect([await peer.call("tendy.result", { of: tendyOf(builder) }), await peer.call("tendy.result", { of: "sprout 1" }), await builder.call("tendy.result", { of: "sprout 2" })]).toEqual([
      done("result", whole),
      done("result", whole),
      done("none", "sprout 2 has left no result"),
    ])
  })

  test("tendy.leaveResult takes an outcome and words and names no Tendy; tendy.result takes the one input of", async () => {
    const g = leavers()
    const builder = g.wear("builder")
    expect([Object.keys(tendy.actions.leaveResult.input), Object.keys(tendy.actions.result.input), tendy.actions.result.onlyReads]).toEqual([["outcome", "words"], ["of"], true])
    expect(kindOf(await builder.call("tendy.leaveResult", { outcome: "approved", words: "ok", tendy: g.home }))).toBe("invalid")
  })

  test("a role that does not pick them is denied both", async () => {
    const g = leavers()
    const builder = g.wear("builder")
    const bare = g.wear("bare")
    expect([await bare.call("tendy.leaveResult", { outcome: "done", words: "" }), await bare.call("tendy.result", { of: tendyOf(builder) })]).toEqual([
      refused("denied", "bare does not pick tendy.leaveResult"),
      refused("denied", "bare does not pick tendy.result"),
    ])
  })

  test("their words say what each is for: a short outcome code branches on, words for the rest, and reading the result of a Tendy tendy.peers lists", () => {
    const leave = tendy.actions.leaveResult.says
    const read = tendy.actions.result.says
    expect([["your own", "outcome", "40", "words", "replaces"].filter((words) => !leave.includes(words)), ["tendy.peers", "only reads"].filter((words) => !read.includes(words))]).toEqual([[], []])
  })
})

describe("tendy.proposeName", () => {
  const namers = () => garden({ tools: [tendy], roles: [role("builder", [...ALL, "tendy.proposeName"]), role("bare", ["tendy.peers"])] })

  test("proposes a name for the caller's own garden and renames nothing; a second replaces the first", async () => {
    const g = namers()
    const builder = g.wear("builder")
    expect(await builder.call("tendy.proposeName", { name: "shelf keeper" })).toEqual(done("proposed", "shelf keeper"))
    expect(await builder.call("tendy.proposeName", { name: "jam shelf" })).toEqual(done("proposed", "jam shelf"))
    expect([g.proposedName(tendyOf(builder)), g.roster.roster().entries.find((entry) => entry.id === tendyOf(builder))?.name]).toEqual(["jam shelf", "sprout 1"])
  })

  test("takes the one input name and names no Tendy: another's name cannot be proposed", async () => {
    const g = namers()
    const builder = g.wear("builder")
    const other = g.wear("builder")
    expect(Object.keys(tendy.actions.proposeName.input)).toEqual(["name"])
    expect(kindOf(await builder.call("tendy.proposeName", { name: "keeper", tendy: tendyOf(other) }))).toBe("invalid")
    expect([g.proposedName(tendyOf(builder)), g.proposedName(tendyOf(other))]).toEqual([null, null])
  })

  test("a name another Tendy goes by is refused in words", async () => {
    const g = namers()
    const builder = g.wear("builder")
    g.wear("builder")
    expect(await builder.call("tendy.proposeName", { name: "Sprout 2" })).toEqual(refused("invalid", "Sprout 2 is taken by sprout 2: type a name no other Tendy here goes by."))
  })

  test("a role that does not pick it is denied, and nothing is proposed", async () => {
    const g = namers()
    const bare = g.wear("bare")
    expect([await bare.call("tendy.proposeName", { name: "keeper" }), g.proposedName(tendyOf(bare))]).toEqual([refused("denied", "bare does not pick tendy.proposeName"), null])
  })

  test("its words say what it is for: a name for your own garden that the person keeps or drops, which renames nothing by itself, within the name's rules", () => {
    const says = tendy.actions.proposeName.says
    expect([["your own garden", "The person keeps it", "keeps", "drops", "renames nothing", "64", "no other Tendy", "replaces"].filter((words) => !says.includes(words)), tendy.actions.proposeName.onlyReads]).toEqual([[], false])
  })
})

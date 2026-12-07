import { actsFor } from "./ports"
import { describe, expect, test } from "bun:test"

import { GARDENER, RoleId, TendyId, ToolkitId, type Answer, type Json, type Refusal } from "../../protocol/src/index"
import { done } from "./answers"
import { defineRole, type Role } from "./role"
import { defineToolkit, fill, type SupervisorDeclaration } from "./toolkit"
import { CallName } from "./ids"
import { personCaller, tendyCaller, type Admission, type Admit, type Caller, type RosterEntry } from "./ports"
import type { Tend } from "./tend"
import { garden, type Garden } from "./testing/index"
import { fakeRoster } from "./testing/fakes"
import { localMachine } from "../../world/src/index"
import { admission, admit, listing, reachTendy } from "./admission"

const REVIEW = { says: "Reviews the work.", input: {}, onlyReads: true, call: null } as const

type Verdict = "admitted" | Refusal

type Made = { readonly caller: Caller; readonly answers: { readonly [call: string]: Answer } }

const carrying = (id: string, tools: readonly string[], carries: readonly string[]): Role =>
  defineRole({ id, tools, listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries, worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })

const role = (id: string, tools: readonly string[]): Role => carrying(id, tools, [])

const INPUTS: { readonly [call: string]: Json } = { "shelf.put": { item: "jam" }, "shelf.peek": {}, "shelf.count": {}, "watch.seen": {}, "ledger.look": {}, "ledger.write": {}, "notes.read": {} }

const callAll = async (tend: Tend, calls: readonly string[]): Promise<Made> => {
  const answers: { [call: string]: Answer } = {}
  for (const call of calls) answers[call] = await tend.call(call, INPUTS[call]!)
  return { caller: tend.caller, answers }
}

const planted = () => {
  const bySupervisor: Made[] = []
  const byTool: Made[] = []
  const shelf = defineToolkit({
    id: "shelf",
    name: "Shelf",
    settings: [],
    secrets: [],
    tools: {
      put: { says: "Puts an item on the shelf.", input: { item: "string" }, onlyReads: false, call: async (_tend, input) => done("put", input.item) },
      peek: { says: "What is on the shelf.", input: {}, onlyReads: true, call: async () => done("items", []) },
      count: { says: "How many items the shelf holds.", input: {}, onlyReads: true, call: async () => done("count", 0) },
    },
    listens: [],
    publishes: {},
    base: false,
    supervises: null,
    parts: {},
    skills: [],
    components: {},
    ended: async (tend) => {
      byTool.push(await callAll(tend, ["shelf.put", "shelf.count"]))
    },
  })
  const look: SupervisorDeclaration<unknown> = {
    id: "look",
    when: async () => true,
    then: async (tend) => {
      bySupervisor.push(await callAll(tend, ["watch.seen", "shelf.put"]))
      return { kind: "allow", reason: "seen", words: null }
    },
  }
  const watch = defineToolkit({
    id: "watch",
    name: "Watch",
    settings: [],
    secrets: [],
    tools: { seen: { says: "What the watch has seen.", input: {}, onlyReads: true, call: async () => done("seen", []) } },
    listens: [],
    publishes: {},
    base: false,
    supervises: { covers: "owner", supervisors: [look], helpers: [] },
    parts: {},
    skills: [],
    components: {},
    ended: async () => {},
  })
  const g: Garden = garden({
    toolkits: [shelf, watch],
    roles: [role("builder", ["shelf.put", "shelf.peek"]), role("fixer", ["shelf.count"]), role("lister", ["shelf.put", "shelf.peek", "ghost.haunt"]), carrying("keeper", ["watch.seen"], ["shelf"])],
  })
  const port = admission(
    () => g.roster.roster(),
    () => g,
  )
  return { g, port, bySupervisor, byTool }
}

const fromGarden = (answer: Answer): Verdict => (answer.kind === "refused" ? answer.refusal : "admitted")

const fromAdmission = (answer: Admission): Verdict => (answer.kind === "refused" ? answer.refusal : "admitted")

const ask = (port: Admit, caller: Caller, call: string, input: Json = INPUTS[call] ?? {}): Verdict => fromAdmission(port.admit({ caller, call: CallName.spelled(call), input }))

const tendyOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("the garden wore no Tendy")
  return tend.caller.who.tendy
}

const entryIn = (g: Garden, tendy: TendyId): RosterEntry => {
  const found = g.roster.roster().entries.find((entry) => entry.id === tendy)
  if (found === undefined) throw new Error(`${tendy} is not on the garden's roster`)
  return found
}

const kindOf = (verdict: Verdict): string => (verdict === "admitted" ? verdict : verdict.kind.kind)

describe("admit, beside the fake garden", () => {
  test("a Tendy is admitted to a call its role picks and refused denied one it does not, naming the role and the call, as the garden refuses it", async () => {
    const { g, port } = planted()
    const builder = g.wear("builder")
    const made = await callAll(builder, ["shelf.put", "shelf.count"])
    const verdicts = ["shelf.put", "shelf.count"].map((call) => ask(port, builder.caller, call))
    expect(verdicts).toEqual(["shelf.put", "shelf.count"].map((call) => fromGarden(made.answers[call]!)))
    expect(verdicts).toEqual(["admitted", { kind: { kind: "denied" }, why: "builder does not pick shelf.count" }])
  })

  test("the role is read from the roster on each call: a Builder that becomes a Fixer is admitted to the Fixer's calls and refused the Builder's, whatever role its call still claims", async () => {
    const { g, port } = planted()
    const builder = g.wear("builder")
    const id = tendyOf(builder)
    expect(ask(port, builder.caller, "shelf.put")).toBe("admitted")
    g.roster.put({ ...entryIn(g, id), role: RoleId.spelled("fixer") })
    const made = await callAll(g.tendOf(id), ["shelf.put", "shelf.count"])
    const verdicts = ["shelf.put", "shelf.count"].map((call) => ask(port, builder.caller, call))
    expect(verdicts).toEqual(["shelf.put", "shelf.count"].map((call) => fromGarden(made.answers[call]!)))
    expect(verdicts).toEqual([{ kind: { kind: "denied" }, why: "fixer does not pick shelf.put" }, "admitted"])
  })

  test("the role book is read on each call: a reloaded role that picks one more call is admitted to it on the next call", async () => {
    const { g, port } = planted()
    const builder = g.wear("builder")
    expect(kindOf(ask(port, builder.caller, "shelf.count"))).toBe("denied")
    g.swap({ kind: "role", role: role("builder", ["shelf.put", "shelf.peek", "shelf.count"]) })
    expect(ask(port, builder.caller, "shelf.count")).toBe("admitted")
    expect(ask(port, builder.caller, "shelf.count")).toEqual(fromGarden(await builder.call("shelf.count", {})))
  })

  test("a caller not on the roster, ended or never there, is refused unknown, not denied", async () => {
    const { g, port } = planted()
    const builder = g.wear("builder")
    const left = entryIn(g, tendyOf(builder))
    await g.leave(left.id, { kind: "person" })
    const never = tendyCaller({ ...left, id: TendyId.spelled("t-never") })
    const verdicts = [ask(port, builder.caller, "shelf.put"), ask(port, never, "shelf.put")]
    expect(verdicts.map(kindOf)).toEqual(["unknown", "unknown"])
    expect(verdicts.map((verdict) => (verdict === "admitted" ? "" : verdict.why))).toEqual([`no Tendy ${left.id} is on the roster`, "no Tendy t-never is on the roster"])
  })

  test("no claim in the call widens it: a caller claiming another role or garden, or an input naming another caller, role or garden, is admitted or refused as the same call without it, and admitted as the roster has it", async () => {
    const { g, port } = planted()
    const builder = g.wear("builder")
    const entry = entryIn(g, tendyOf(builder))
    const claiming: Caller = { kind: "tendy", who: { kind: "tendy", tendy: entry.id }, role: GARDENER, garden: TendyId.spelled("t-elsewhere") }
    const claims: Json = { caller: g.home, role: GARDENER, garden: g.home, item: "jam" }
    ;["shelf.put", "shelf.count"].forEach((call) => {
      const plain = ask(port, builder.caller, call)
      expect([ask(port, claiming, call), ask(port, builder.caller, call, claims), ask(port, claiming, call, claims)]).toEqual([plain, plain, plain])
    })
    const admitted = port.admit({ caller: claiming, call: CallName.spelled("shelf.put"), input: claims })
    expect(admitted).toEqual({ kind: "admitted", admitted: { caller: tendyCaller(entry) } })
  })

  test("a supervisor is admitted to its own toolkit's tools and nothing more, as the garden admits it", async () => {
    const { g, port, bySupervisor } = planted()
    const builder = g.wear("builder")
    await builder.call("shelf.peek", {})
    const made = bySupervisor[0]!
    expect(made.caller.kind).toBe("supervisor")
    const verdicts = ["watch.seen", "shelf.put"].map((call) => ask(port, made.caller, call))
    expect(verdicts).toEqual(["watch.seen", "shelf.put"].map((call) => fromGarden(made.answers[call]!)))
    expect(verdicts).toEqual(["admitted", { kind: { kind: "denied" }, why: "a supervisor of watch calls only watch's own tools and the reads every role holds, and shelf.put is neither" }])
  })

  test("a supervisor is admitted to a read of a toolkit every role holds, and refused that toolkit's write and another toolkit's read, as the garden admits it", async () => {
    const heard: Made[] = []
    const toolkitOf = (id: string, tools: Parameters<typeof defineToolkit>[0]["tools"], base: boolean, supervises: Parameters<typeof defineToolkit>[0]["supervises"]) =>
      defineToolkit({ id, name: id, settings: [], secrets: [], tools, listens: [], publishes: {}, base, supervises, parts: {}, skills: [], components: {}, ended: async () => {} })
    const ledger = toolkitOf(
      "ledger",
      {
        look: { says: "Reads the ledger.", input: {}, onlyReads: true, call: async () => done("lines", []) },
        write: { says: "Writes the ledger.", input: {}, onlyReads: false, call: async () => done("written", true) },
      },
      true,
      null,
    )
    const notes = toolkitOf("notes", { read: { says: "Reads the notes.", input: {}, onlyReads: true, call: async () => done("notes", []) } }, false, null)
    const hearing: SupervisorDeclaration<unknown> = {
      id: "hear",
      when: async () => true,
      then: async (tend) => {
        heard.push(await callAll(tend, ["ledger.look", "ledger.write", "notes.read"]))
        return { kind: "allow", reason: "heard", words: null }
      },
    }
    const watch = toolkitOf("watch", { seen: { says: "What the watch has seen.", input: {}, onlyReads: true, call: async () => done("seen", []) } }, false, { covers: "owner", supervisors: [hearing], helpers: [] })
    const g = garden({ toolkits: [ledger, notes, watch], roles: [role("builder", ["notes.read"])] })
    const port = admission(() => g.roster.roster(), () => g)
    await g.wear("builder").call("notes.read", {})
    const made = heard[0]!
    const calls = ["ledger.look", "ledger.write", "notes.read"]
    const verdicts = calls.map((call) => ask(port, made.caller, call))
    expect(verdicts).toEqual(calls.map((call) => fromGarden(made.answers[call]!)))
    expect(verdicts).toEqual([
      "admitted",
      { kind: { kind: "denied" }, why: "a supervisor of watch calls only watch's own tools and the reads every role holds, and ledger.write is neither" },
      { kind: { kind: "denied" }, why: "a supervisor of watch calls only watch's own tools and the reads every role holds, and notes.read is neither" },
    ])
  })

  test("a toolkit, wearing no role, is admitted to every call, as the garden admits it", async () => {
    const { g, port, byTool } = planted()
    const builder = g.wear("builder")
    await g.leave(tendyOf(builder), { kind: "person" })
    const made = byTool[0]!
    expect(made.caller.kind).toBe("toolkit")
    const verdicts = ["shelf.put", "shelf.count"].map((call) => ask(port, made.caller, call))
    expect(verdicts).toEqual(["shelf.put", "shelf.count"].map((call) => fromGarden(made.answers[call]!)))
    expect(verdicts).toEqual(["admitted", "admitted"])
  })
  test("the person, wearing no role, is admitted to every call, a call no role picks too, as the garden admits them, and an unknown call is still refused unknown", async () => {
    const { g, port } = planted()
    const person = g.press(g.home)
    const made = await callAll(person, ["shelf.put", "shelf.count"])
    const verdicts = ["shelf.put", "shelf.count", "nobody.picks"].map((call) => ask(port, personCaller(g.home), call))
    expect(verdicts).toEqual(["admitted", "admitted", "admitted"])
    expect(["shelf.put", "shelf.count"].map((call) => fromGarden(made.answers[call]!))).toEqual(["admitted", "admitted"])
    expect(port.admit({ caller: person.caller, call: CallName.spelled("shelf.put"), input: {} })).toEqual({ kind: "admitted", admitted: { caller: personCaller(g.home) } })
    expect(kindOf(fromGarden(await person.call("nobody.picks", {})))).toBe("unknown")
  })
})

describe("listing", () => {
  test("answers each call the role picks with the input the book gives it, in the role's order, leaving out a call no tool holds", () => {
    const { g } = planted()
    const lister = tendyOf(g.wear("lister"))
    expect(listing(lister, g.roster.roster(), g)).toEqual({
      tools: [
        { call: CallName.spelled("shelf.put"), input: g.input(CallName.spelled("shelf.put"))! },
        { call: CallName.spelled("shelf.peek"), input: g.input(CallName.spelled("shelf.peek"))! },
      ],
    })
    expect(g.input(CallName.spelled("shelf.put"))).not.toBeNull()
  })

  test("follows the role the Tendy wears now, and lists nothing for a caller not on the roster", () => {
    const { g } = planted()
    const builder = tendyOf(g.wear("builder"))
    g.roster.put({ ...entryIn(g, builder), role: RoleId.spelled("fixer") })
    expect(listing(builder, g.roster.roster(), g).tools.map((listed) => listed.call)).toEqual([CallName.spelled("shelf.count")])
    expect(listing(TendyId.spelled("t-never"), g.roster.roster(), g)).toEqual({ tools: [] })
  })

  test("a role that carries a toolkit is listed every tool of it after its own picks, and admitted to each, though it picks none of them", () => {
    const { g, port } = planted()
    const keeper = g.wear("keeper")
    expect(listing(tendyOf(keeper), g.roster.roster(), g).tools.map((one) => one.call)).toEqual(["watch.seen", "shelf.put", "shelf.peek", "shelf.count"].map(CallName.spelled))
    expect(["shelf.put", "shelf.count", "watch.seen"].map((call) => ask(port, keeper.caller, call))).toEqual(["admitted", "admitted", "admitted"])
  })

  test("a part handed to a Tendy is listed to it, after its role's picks, as the toolkit's id, a dot and the part's tool, and an open tool its role picks is listed in its place while the part fills it; no other Tendy of its role is listed either", async () => {
    const crew = defineToolkit({
      id: "crew",
      name: "Crew",
      settings: [],
      secrets: [],
      tools: { start: { says: "Starts a worker holding the work part.", input: {}, onlyReads: false, call: async (tend) => tend.startHanded({ role: "worker", parent: actsFor(tend.caller), name: null, brief: "Do the work.", machine: null, route: null, once: null, from: "brief", reads: { kind: "tip" } }, ["work"]) }, review: REVIEW },
      listens: [],
      publishes: {},
      base: false,
      supervises: null,
      parts: { work: { tools: { finish: { says: "Finishes the work.", input: {}, onlyReads: false, call: async () => done("finished", true) } }, fills: { "crew.review": fill(REVIEW, async () => done("reviewed", true)) }, listens: [], skills: [], owes: null } },
      skills: [],
      components: {},
      ended: async () => {},
    })
    const g = garden({ toolkits: [crew], roles: [role("lead", ["crew.start"]), role("worker", ["crew.start", "crew.review"])] })
    const started = await g.wear("lead").call("crew.start", {})
    const worker = (started.kind === "done" ? started.done.started : null) as TendyId
    const other = g.wear("worker")
    expect([listing(worker, g.roster.roster(), g).tools.map((one) => one.call), listing(tendyOf(other), g.roster.roster(), g).tools.map((one) => one.call)]).toEqual([["crew.start", "crew.review", "crew.finish"].map(CallName.spelled), [CallName.spelled("crew.start")]])
  })

  test("an open tool filled by another toolkit's part is listed once, under the open tool's name and in the words of the toolkit that declared it", async () => {
    const crew = defineToolkit({ id: "crew", name: "Crew", settings: [], secrets: [], tools: { review: REVIEW }, listens: [], publishes: {}, base: false, supervises: null, parts: {}, skills: [], components: {}, ended: async () => {} })
    const desk = defineToolkit({
      id: "desk",
      name: "Desk",
      settings: [],
      secrets: [],
      tools: { start: { says: "Starts a reviewer holding the stamp.", input: {}, onlyReads: false, call: async (tend) => tend.startHanded({ role: "reviewer", parent: actsFor(tend.caller), name: null, brief: "Review.", machine: null, route: null, once: null, from: "brief", reads: { kind: "tip" } }, ["stamp"]) } },
      listens: [],
      publishes: {},
      base: false,
      supervises: null,
      parts: { stamp: { tools: {}, fills: { "crew.review": fill({ ...REVIEW, says: "Stamps the work." }, async () => done("stamped", true)) }, listens: [], skills: [], owes: null } },
      skills: [],
      components: {},
      ended: async () => {},
    })
    const g = garden({ toolkits: [crew, desk], roles: [role("lead", ["desk.start"]), role("reviewer", ["crew.review"])] })
    const started = await g.wear("lead").call("desk.start", {})
    const reviewer = (started.kind === "done" ? started.done.started : null) as TendyId
    const held = g.holds(g.roster.roster().entries.find((one) => one.id === reviewer)!).tools
    expect([listing(reviewer, g.roster.roster(), g).tools.map((one) => one.call), held.map((one) => [one.call, one.tool?.says ?? null])]).toEqual([[CallName.spelled("crew.review")], [[CallName.spelled("crew.review"), "Reviews the work."]]])
  })

  test("a part's fill of an open tool its Tendy's role does not pick gives that Tendy nothing: the open tool is neither listed nor admitted", async () => {
    const crew = defineToolkit({ id: "crew", name: "Crew", settings: [], secrets: [], tools: { review: REVIEW }, listens: [], publishes: {}, base: false, supervises: null, parts: {}, skills: [], components: {}, ended: async () => {} })
    const desk = defineToolkit({
      id: "desk",
      name: "Desk",
      settings: [],
      secrets: [],
      tools: { start: { says: "Starts a worker holding the stamp.", input: {}, onlyReads: false, call: async (tend) => tend.startHanded({ role: "worker", parent: actsFor(tend.caller), name: null, brief: "Work.", machine: null, route: null, once: null, from: "brief", reads: { kind: "tip" } }, ["stamp"]) } },
      listens: [],
      publishes: {},
      base: false,
      supervises: null,
      parts: { stamp: { tools: {}, fills: { "crew.review": fill(REVIEW, async () => done("stamped", true)) }, listens: [], skills: [], owes: null } },
      skills: [],
      components: {},
      ended: async () => {},
    })
    const g = garden({ toolkits: [crew, desk], roles: [role("lead", ["desk.start"]), role("worker", [])] })
    const started = await g.wear("lead").call("desk.start", {})
    const worker = (started.kind === "done" ? started.done.started : null) as TendyId
    const tend = g.tendOf(worker)
    expect([listing(worker, g.roster.roster(), g).tools.map((one) => one.call), admit({ caller: tend.caller, call: CallName.spelled("crew.review"), input: {} }, g.roster.roster(), g).kind]).toEqual([[], "refused"])
  })

  test("admit and listing agree on a direct call with the same roster and book", () => {
    const { g } = planted()
    const builder = g.wear("builder")
    const listed = listing(tendyOf(builder), g.roster.roster(), g).tools.map((one) => one.call)
    const admitted = [...listed, CallName.spelled("shelf.count")].filter((call) => admit({ caller: builder.caller, call, input: {} }, g.roster.roster(), g).kind === "admitted")
    expect(admitted).toEqual(listed)
  })
})

describe("reachTendy", () => {
  const at = (id: string, name: string, wears: string, parent: string | null, helping: string | null): RosterEntry => ({
    id: TendyId.spelled(id),
    name,
    role: RoleId.spelled(wears),
    parent: parent === null ? null : TendyId.spelled(parent),
    machine: localMachine(),
    worktree: null,
    state: { kind: "idle" },
    helping: helping === null ? null : ToolkitId.spelled(helping),
    turns: 0,
    result: null, runsOn: null,
  })
  const roster = fakeRoster([
    at("t-home", "home", GARDENER, null, null),
    at("t-ada", "ada", "builder", "t-home", null),
    at("t-fern1", "quiet fern", "fixer", "t-ada", null),
    at("t-fern2", "quiet fern", "reviewer", "t-fern1", null),
    at("t-moss1", "moss", "builder", "t-ada", null),
    at("t-help", "helper", "reviewer", "t-ada", "watch"),
    at("t-bea", "bea", "builder", "t-home", null),
    at("t-moss2", "moss", "builder", "t-bea", null),
  ]).roster()
  const ADA = TendyId.spelled("t-ada")
  const reached = (caller: TendyId, ref: string): string => {
    const reach = reachTendy(caller, ref, roster)
    return reach.kind === "reached" ? reach.entry.id : reach.refusal.kind.kind
  }

  test("a Tendy reaches itself and every Tendy below it in its tree, whatever each wears", () => {
    expect(["t-ada", "ada", "t-fern1", "t-fern2", "t-moss1"].map((ref) => reached(ADA, ref))).toEqual(["t-ada", "t-ada", "t-fern1", "t-fern2", "t-moss1"])
  })

  test("it does not reach its parent, a sibling or a Tendy in another garden", () => {
    expect(["t-home", "home", "t-bea", "t-moss2"].map((ref) => reached(ADA, ref))).toEqual(["denied", "denied", "denied", "denied"])
    expect(reached(TendyId.spelled("t-fern1"), "t-moss1")).toBe("denied")
  })

  test("a name that matches two Tendies it could reach is refused, naming both", () => {
    const reach = reachTendy(ADA, "quiet fern", roster)
    expect(reach).toEqual({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: "quiet fern names 2 Tendies: quiet fern (t-fern1), quiet fern (t-fern2). Name one by its full id." } })
  })

  test("a name that matches one it may reach and one it may not answers the one it may reach", () => {
    expect([reached(ADA, "moss"), reached(TendyId.spelled("t-bea"), "moss")]).toEqual(["t-moss1", "t-moss2"])
  })

  test("a supervisor's helper below it is not reached and reads as no Tendy at all", () => {
    expect([reached(ADA, "t-help"), reached(ADA, "helper")]).toEqual(["unknown", "unknown"])
  })

  test("a name no Tendy has, and a caller not on the roster, are refused unknown", () => {
    expect([reached(ADA, "nobody"), reached(TendyId.spelled("t-never"), "ada")]).toEqual(["unknown", "unknown"])
  })
})

describe("the one rule, on the fake garden", () => {
  test("a Tend opened while its Tendy wore builder is admitted as the role the roster names now, not the role it was opened with", async () => {
    const { g } = planted()
    const builder = g.wear("builder")
    g.roster.put({ ...entryIn(g, tendyOf(builder)), role: RoleId.spelled("fixer") })
    const made = await callAll(builder, ["shelf.put", "shelf.count"])
    expect(["shelf.put", "shelf.count"].map((call) => fromGarden(made.answers[call]!))).toEqual([{ kind: { kind: "denied" }, why: "fixer does not pick shelf.put" }, "admitted"])
  })

  test("a Tend whose Tendy left the roster is refused unknown, as admission refuses it", async () => {
    const { g } = planted()
    const builder = g.wear("builder")
    const id = tendyOf(builder)
    await g.leave(id, { kind: "person" })
    const answer = await builder.call("shelf.put", { item: "jam" })
    expect(fromGarden(answer)).toEqual({ kind: { kind: "unknown", closest: [g.home] }, why: `no Tendy ${id} is on the roster` })
  })
})

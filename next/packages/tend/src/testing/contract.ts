import { describe, expect, test } from "bun:test"

import { defineRole, defineTool, done, outcomeOf, queued, refused, type Answer, type Tend, type Event, type Json, type Outcome, type Role, type RuleDeclaration, type Tool } from "../index"
import type { RuleId } from "../ids"

export type Ran = { readonly rule: RuleId; readonly outcome: Outcome }

export type Bench = {
  wear(role: string): Tend
  emit(tend: Tend, event: Event): Promise<readonly Ran[]>
}

export type MakeBench = (tools: readonly Tool[], roles: readonly Role[]) => Bench

const kindOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind)

const role = (id: string, tools: readonly string[], rules: readonly RuleDeclaration[]): Role =>
  defineRole({ id, runs: "program", tools, rules, skills: [], settings: [], secrets: [], template: "agent", helpers: [] })

const STARTED: Event = { kind: "started" }

export const calls = (make: MakeBench): void => {
  describe("calls", () => {
    const waiting = { waitsFor: "the checker to answer again", on: { kind: "gate" } } as const
    const make1 = (): Bench =>
      make(
        [
          defineTool({
            id: "echo",
            settings: [],
            secrets: [],
            actions: { say: { says: "Says its words back.", input: { words: "string" }, onlyReads: true, call: async (_cx, input) => done("echoed", input.words) } },
            ended: async () => {},
          }),
          defineTool({
            id: "gate",
            settings: [],
            secrets: [],
            actions: { ask: { says: "Waits on the gate.", input: {}, onlyReads: true, call: async () => queued(waiting.waitsFor, "gate") } },
            ended: async () => {},
          }),
        ],
        [
          role("lander", ["echo.say", "gate.ask", "echo.shout"], [
            { id: "land", says: "Asks the gate inside a step.", wakesOn: ["started"], run: async (tend) => outcomeOf(await tend.step("asking the gate", () => tend.call("gate.ask", {}))) },
          ]),
          role("bystander", [], []),
        ],
      )

    test("a tool's answer reaches its caller as the tool gave it", async () => {
      expect(await make1().wear("lander").call("echo.say", { words: "hello" })).toEqual(done("echoed", "hello"))
    })

    test("a session calls only what its role picks", async () => {
      expect(kindOf(await make1().wear("bystander").call("echo.say", { words: "hello" }))).toBe("denied")
    })

    test("a picked call no tool holds is refused unknown, naming the closest", async () => {
      const answer = await make1().wear("lander").call("echo.shout", {})
      expect(answer.kind === "refused" && answer.refusal.kind).toEqual({ kind: "unknown", closest: expect.arrayContaining(["echo.say"]) })
    })

    test("an input its action's schema does not take is refused invalid before the action runs", async () => {
      const answer = await make1().wear("lander").call("echo.say", { words: 3 })
      expect(kindOf(answer)).toBe("invalid")
      expect(answer.kind === "refused" && answer.refusal.why).toContain("words must be a string")
    })

    test("a rule whose call waits on what its wearer cannot change parks, even inside a named step", async () => {
      const bench = make1()
      expect(await bench.emit(bench.wear("lander"), STARTED)).toEqual([{ rule: "land" as RuleId, outcome: { kind: "parked", condition: waiting } }])
    })
  })
}

const counting = (): readonly Tool[] => [
  defineTool({
    id: "count",
    settings: [],
    secrets: [],
    actions: {
      add: {
        says: "Adds one to the shared count.",
        input: {},
        onlyReads: false,
        call: async (tend) => {
          let seen = 0
          const written = await tend.store.update("count", (now) => {
            seen = (typeof now === "number" ? now : 0) + 1
            return seen
          })
          return written.kind === "written" ? done("count", seen) : refused("gone", "the store was closed")
        },
      },
      peek: { says: "The shared count.", input: {}, onlyReads: true, call: async (tend) => done("count", await tend.store.get("count")) },
    },
    ended: async () => {},
  }),
  defineTool({
    id: "other",
    settings: [],
    secrets: [],
    actions: { peek: { says: "Its own count.", input: {}, onlyReads: true, call: async (tend) => done("count", await tend.store.get("count")) } },
    ended: async () => {},
  }),
]

export const stores = (make: MakeBench): void => {
  describe("stores", () => {
    const kept: Tend[] = []
    const make1 = (): Bench =>
      make(counting(), [
        role("holder", ["count.add"], [
          {
            id: "note",
            says: "Notes a plan step and counts.",
            wakesOn: ["started"],
            run: async (tend) => {
              kept.push(tend)
              const written = await tend.store.put("plan", { step: 2 })
              if (written.kind === "closed") return outcomeOf(refused("gone", "the store was closed"))
              return outcomeOf(await tend.call("count.add", {}))
            },
          },
        ]),
        role("visitor", ["count.add", "count.peek", "other.peek"], []),
      ])
    const bump = (now: Json | null): Json => (typeof now === "number" ? now : 0) + 1

    test("two updates of one key at once both land, and an update that leaves nothing removes the key", async () => {
      const holder = make1().wear("holder")
      await Promise.all([holder.store.update("tally", bump), holder.store.update("tally", bump)])
      expect(await holder.store.get("tally")).toBe(2)
      expect(await holder.store.update("tally", () => null)).toEqual({ kind: "written" })
      expect(await holder.store.get("tally")).toBeNull()
      expect(await holder.store.keys()).toEqual([])
    })

    test("a tool's store is shared by its actions for every caller, and no other tool reads it", async () => {
      const bench = make1()
      const visitor = bench.wear("visitor")
      expect(await Promise.all([bench.wear("holder").call("count.add", {}), visitor.call("count.add", {})])).toEqual([done("count", 1), done("count", 2)])
      expect(await visitor.call("count.peek", {})).toEqual(done("count", 2))
      expect(await visitor.call("other.peek", {})).toEqual(done("count", null))
    })

    test("a role's store is its own: its next session reads it and no other role does", async () => {
      const bench = make1()
      expect(await bench.emit(bench.wear("holder"), STARTED)).toEqual([{ rule: "note" as RuleId, outcome: { kind: "settled" } }])
      expect(await bench.wear("visitor").call("count.peek", {})).toEqual(done("count", 1))
      expect(await bench.wear("holder").store.get("plan")).toEqual({ step: 2 })
      expect(await bench.wear("visitor").store.keys()).toEqual([])
    })

    test("once a run has ended its store takes no write and its context acts no more", async () => {
      const bench = make1()
      await bench.emit(bench.wear("holder"), STARTED)
      const left = kept.at(-1)!
      expect(await left.store.put("plan", { step: 3 })).toEqual({ kind: "closed" })
      expect(await left.store.update("plan", () => null)).toEqual({ kind: "closed" })
      expect(left.signal.aborted).toBe(true)
      const after = [await left.call("count.add", {}), await left.start("visitor", "carry on"), await left.draw("main", { kind: "prose", markdown: "late" })]
      expect(after.map(kindOf)).toEqual(["gone", "gone", "gone"])
      expect(await bench.wear("holder").store.get("plan")).toEqual({ step: 2 })
    })
  })
}

export const rules = (make: MakeBench): void => {
  describe("rules", () => {
    test("rules that wake on one event run side by side, answered in the order the role declares them", async () => {
      const said: string[] = []
      const waitsATurn = (id: string): RuleDeclaration => ({
        id,
        says: "Waits a turn.",
        wakesOn: ["started"],
        run: async (tend) => {
          said.push(`${id} began`)
          await tend.step("waiting a turn", () => Promise.resolve())
          said.push(`${id} ended`)
          return { kind: "settled" }
        },
      })
      const bench = make([], [role("pair", [], [waitsATurn("first"), waitsATurn("second")])])
      const ran = await bench.emit(bench.wear("pair"), STARTED)
      expect(ran).toEqual([
        { rule: "first" as RuleId, outcome: { kind: "settled" } },
        { rule: "second" as RuleId, outcome: { kind: "settled" } },
      ])
      expect(said.slice(0, 2).every((line) => line.endsWith("began"))).toBe(true)
    })

    test("a rule that throws crashes with the words its host logged; a refusal it hands on fails", async () => {
      const bench = make([], [
        role("shaky", [], [
          { id: "throws", says: "Throws.", wakesOn: ["started"], run: async () => { throw new Error("the plan file is missing") } },
          { id: "refuses", says: "Hands a refusal on.", wakesOn: ["started"], run: async () => outcomeOf(refused("denied", "not this one")) },
        ]),
      ])
      const [thrown, handed] = await bench.emit(bench.wear("shaky"), STARTED)
      expect(thrown?.outcome.kind).toBe("crashed")
      expect(thrown?.outcome.kind === "crashed" && thrown.outcome.words).toContain("the plan file is missing")
      expect(handed?.outcome).toEqual({ kind: "failed", refusal: { kind: { kind: "denied" }, why: "not this one" } })
    })
  })
}

export const briefs = (make: MakeBench): void => {
  describe("briefs", () => {
    test("a start whose brief names a call the receiving role does not pick is refused, and one naming only what it picks goes", async () => {
      const notes = defineTool({
        id: "notes",
        settings: [],
        secrets: [],
        actions: { add: { says: "Adds a note.", input: {}, onlyReads: false, call: async () => done("added", 1) } },
        ended: async () => {},
      })
      const bench = make([notes], [role("planner", [], []), role("helper", [], []), role("scribe", ["notes.add"], [])])
      const planner = bench.wear("planner")
      const brief = "Write each hour down with `notes.add`."
      expect(kindOf(await planner.start("helper", brief))).toBe("invalid")
      expect(kindOf(await planner.start("scribe", brief))).toBe("done")
    })
  })
}

import { describe, expect, test } from "bun:test"

import {
  defineRole,
  defineTool,
  done,
  queued,
  refused,
  type Actions,
  type Answer,
  type Ask,
  type AskId,
  type Hand,
  type Json,
  type ListenerDeclaration,
  type ListenerId,
  type Outcome,
  type Role,
  type Ruling,
  type SupervisorDeclaration,
  type Tend,
  type TendyId,
  type Tool,
  type ToolDeclaration,
} from "../index"
import { peersOf } from "../ports"
import type { Taught } from "./fakes"

export type Seen = "nothing" | "skipped" | "acting" | "crashed"

export type Looked = { readonly listener: ListenerId; readonly for: Hand; readonly seen: Seen }

export type Acted = { readonly listener: ListenerId; readonly for: Hand; readonly outcome: Outcome }

export type Bench = {
  wear(role: string): Tend
  tendOf(tendy: TendyId): Tend
  supervise(tendy: TendyId, role: string): void
  advance(ms: number): Promise<readonly Looked[]>
  acted(): Promise<readonly Acted[]>
  answer(ask: AskId, label: string): Promise<Answer>
  published(name: string): Json | null
  teach(source: string, runs: Taught): void
  asks(): readonly Ask[]
}

export type MakeBench = (tools: readonly Tool[], roles: readonly Role[]) => Bench

const kindOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind)

const field = (answer: Answer, name: string): Json => (answer.kind === "done" ? answer.done[name] ?? null : null)

const MINUTE = 60_000

type Declared = { readonly listens: readonly ListenerDeclaration<unknown>[]; readonly supervises: readonly SupervisorDeclaration<unknown>[] }

const role = (id: string, tools: readonly string[], declared: Declared): Role =>
  defineRole({ id, tools, listens: declared.listens, supervises: declared.supervises, skills: [], settings: [], secrets: [], template: "garden", helpers: [] })

const plain = (id: string, tools: readonly string[]): Role => role(id, tools, { listens: [], supervises: [] })

const tool = <const A extends Actions>(id: string, actions: ToolDeclaration<A>["actions"], listens: readonly ListenerDeclaration<unknown>[]): Tool =>
  defineTool({ id, settings: [], secrets: [], actions, listens, publishes: {}, ended: async () => {} })

const tendyOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("the bench wore no Tendy")
  return tend.caller.who.tendy
}

const settled: Outcome = { kind: "settled" }

const gated = (): Promise<void> & { readonly open: () => void } => {
  let open = (): void => {}
  const shut = new Promise<void>((resolve) => {
    open = resolve
  })
  return Object.assign(shut, { open })
}

export const calls = (make: MakeBench): void => {
  describe("calls", () => {
    const echo = tool("echo", { say: { says: "Says its words back.", input: { words: "string" }, onlyReads: true, call: async (_tend, input) => done("echoed", input.words) } }, [])
    const bench = (): Bench => make([echo], [plain("speaker", ["echo.say", "echo.shout"]), plain("bystander", [])])

    test("a tool's answer reaches its caller as the tool gave it", async () => {
      expect(await bench().wear("speaker").call("echo.say", { words: "hello" })).toEqual(done("echoed", "hello"))
    })

    test("a Tendy calls only what its role picks", async () => {
      expect(kindOf(await bench().wear("bystander").call("echo.say", { words: "hello" }))).toBe("denied")
    })

    test("every call is a tool's id, a dot and an action: a bare name is refused invalid", async () => {
      expect(kindOf(await bench().wear("speaker").call("say", { words: "hello" }))).toBe("invalid")
    })

    test("a picked call no tool holds is refused unknown, naming the closest", async () => {
      const answer = await bench().wear("speaker").call("echo.shout", {})
      expect(answer.kind === "refused" && answer.refusal.kind).toEqual({ kind: "unknown", closest: expect.arrayContaining(["echo.say"]) })
    })

    test("an input its action's schema does not take is refused invalid before the action runs", async () => {
      const answer = await bench().wear("speaker").call("echo.say", { words: 3 })
      expect(kindOf(answer)).toBe("invalid")
      expect(answer.kind === "refused" && answer.refusal.why).toContain("words must be a string")
    })
  })
}

const counting = (): Tool =>
  tool(
    "count",
    {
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
    [],
  )

export const stores = (make: MakeBench): void => {
  describe("stores", () => {
    const bench = (): Bench => make([counting()], [plain("holder", ["count.add"]), plain("visitor", ["count.add", "count.peek"])])
    const bump = (now: Json | null): Json => (typeof now === "number" ? now : 0) + 1

    test("two updates of one key at once both land, and an update that leaves nothing removes the key", async () => {
      const holder = bench().wear("holder")
      await Promise.all([holder.store.update("tally", bump), holder.store.update("tally", bump)])
      expect(await holder.store.get("tally")).toBe(2)
      expect(await holder.store.update("tally", () => null)).toEqual({ kind: "written" })
      expect(await holder.store.get("tally")).toBeNull()
      expect(await holder.store.keys()).toEqual([])
    })

    test("a tool's store is shared by its actions for every caller", async () => {
      const b = bench()
      const visitor = b.wear("visitor")
      expect(await Promise.all([b.wear("holder").call("count.add", {}), visitor.call("count.add", {})])).toEqual([done("count", 1), done("count", 2)])
      expect(await visitor.call("count.peek", {})).toEqual(done("count", 2))
    })

    test("a role's store is shared by every Tendy wearing it, and no other role reads it", async () => {
      const b = bench()
      await b.wear("holder").store.put("plan", { step: 2 })
      expect(await b.wear("holder").store.get("plan")).toEqual({ step: 2 })
      expect(await b.wear("visitor").store.keys()).toEqual([])
    })
  })
}

export const listeners = (make: MakeBench): void => {
  describe("listeners", () => {
    test("a tool's listener runs on its schedule with no Tendy and no agent: in Tend's hand, over the tool's store", async () => {
      const callers: unknown[] = []
      const tick = tool("clock", { now: { says: "The ticks so far.", input: {}, onlyReads: true, call: async (tend) => done("ticks", await tend.store.get("ticks")) } }, [
        {
          id: "tick",
          every: MINUTE,
          when: async (tend: Tend) => tend.world.clock.now(),
          then: async (tend: Tend) => {
            callers.push(tend.caller)
            await tend.store.update("ticks", (now) => (typeof now === "number" ? now : 0) + 1)
            return settled
          },
        },
      ])
      const b = make([tick], [plain("reader", ["clock.now"])])
      expect(await b.advance(MINUTE - 1)).toEqual([])
      expect(await b.advance(1)).toEqual([{ listener: "tick" as ListenerId, for: { kind: "tend" }, seen: "acting" }])
      await b.advance(2 * MINUTE)
      expect((await b.acted()).map((act) => act.outcome)).toEqual([settled, settled, settled])
      expect(callers.every((caller) => JSON.stringify(caller) === JSON.stringify(callers[0]))).toBe(true)
      expect(callers[0]).toMatchObject({ who: { kind: "tend" }, role: null })
      expect(await b.wear("reader").call("clock.now", {})).toEqual(done("ticks", 3))
    })

    test("then runs on every look while when answers something, is handed that answer, and nothing runs on a look that answers null or false", async () => {
      const handed: unknown[] = []
      let answers: readonly (number | null | false)[] = [1, 1, null, false, 2]
      const watch = role("watcher", [], {
        listens: [
          {
            id: "watch",
            every: MINUTE,
            when: async () => {
              const [first, ...rest] = answers
              answers = rest
              return first ?? null
            },
            then: async (_tend: Tend, seen: unknown) => {
              handed.push(seen)
              return settled
            },
          },
        ],
        supervises: [],
      })
      const b = make([], [watch])
      b.wear("watcher")
      const looks = await b.advance(5 * MINUTE)
      await b.acted()
      expect(looks.map((look) => look.seen)).toEqual(["acting", "acting", "nothing", "nothing", "acting"])
      expect(handed).toEqual([1, 1, 2])
    })

    test("a look is skipped while that listener's previous then still runs", async () => {
      const slow = gated()
      const watch = role("watcher", [], {
        listens: [{ id: "slow", every: MINUTE, when: async () => true, then: async () => slow.then(() => settled) }],
        supervises: [],
      })
      const b = make([], [watch])
      b.wear("watcher")
      expect((await b.advance(3 * MINUTE)).map((look) => look.seen)).toEqual(["acting", "skipped", "skipped"])
      slow.open()
      expect(await b.acted()).toHaveLength(1)
      expect((await b.advance(MINUTE)).map((look) => look.seen)).toEqual(["acting"])
    })

    test("a role's listener runs once for each Tendy wearing the role, as that Tendy, over the role's store", async () => {
      const watch = role("watcher", [], {
        listens: [
          {
            id: "note",
            every: MINUTE,
            when: async (tend: Tend) => tend.caller.who,
            then: async (tend: Tend) => {
              await tend.store.update("looks", (now) => (typeof now === "number" ? now : 0) + 1)
              return settled
            },
          },
        ],
        supervises: [],
      })
      const b = make([], [watch])
      const first = b.wear("watcher")
      const second = b.wear("watcher")
      const looks = await b.advance(MINUTE)
      await b.acted()
      expect(looks.map((look) => look.for)).toEqual(expect.arrayContaining([first.caller.who, second.caller.who]))
      expect(looks).toHaveLength(2)
      expect(await first.store.get("looks")).toBe(2)
    })

    test("a then that throws has crashed, with its words, and the listener looks again on its next turn", async () => {
      const watch = role("watcher", [], {
        listens: [
          {
            id: "shaky",
            every: MINUTE,
            when: async () => true,
            then: async () => {
              throw new Error("the plan file is missing")
            },
          },
        ],
        supervises: [],
      })
      const b = make([], [watch])
      b.wear("watcher")
      await b.advance(2 * MINUTE)
      const acts = await b.acted()
      expect(acts.map((act) => act.outcome.kind)).toEqual(["crashed", "crashed"])
      expect(acts[0]?.outcome.kind === "crashed" && acts[0].outcome.words).toContain("the plan file is missing")
    })

    test("a Tendy adds a listener as source text, lists it, and removes it; its then can wake the Tendy with words", async () => {
      const b = make([], [plain("builder", [])])
      const builder = b.wear("builder")
      const me = tendyOf(builder)
      const when = "async (tend) => (await tend.store.get('ci')) === 'green'"
      const then = "async (tend) => tend.mail(tend.caller.who.tendy, 'CI is green: merge the branch.')"
      b.teach(when, async (tend) => (await tend.store.get("ci")) === "green")
      b.teach(then, async (tend) => {
        const woken = await tend.mail(tendyOf(tend), "CI is green: merge the branch.")
        return woken.kind
      })
      expect(await builder.listen({ id: "ci-green", every: MINUTE, when, then })).toEqual(done("listening", "ci-green"))
      expect(builder.listeners()).toEqual([{ id: "ci-green" as ListenerId, every: MINUTE, when, then }])
      expect((await b.advance(MINUTE)).map((look) => look.seen)).toEqual(["nothing"])
      await builder.store.put("ci", "green")
      expect((await b.advance(MINUTE)).map((look) => [look.for, look.seen])).toEqual([[{ kind: "tendy", tendy: me }, "acting"]])
      expect((await b.acted()).map((act) => act.outcome)).toEqual([settled])
      expect(await builder.unlisten("ci-green")).toEqual(done("unlistened", "ci-green"))
      expect(builder.listeners()).toEqual([])
      expect(await b.advance(MINUTE)).toEqual([])
      expect(kindOf(await builder.unlisten("ci-green"))).toBe("unknown")
      expect(kindOf(await builder.listen({ id: "ci-green", every: 0, when, then }))).toBe("invalid")
    })

    test("a listener's source calls as its Tendy, so a call its role does not pick is refused", async () => {
      const b = make([counting()], [plain("builder", [])])
      const builder = b.wear("builder")
      const source = "async (tend) => (await tend.call('count.add', {})).kind"
      const said: unknown[] = []
      b.teach(source, async (tend) => {
        const answer = await tend.call("count.add", {})
        said.push(answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind)
        return null
      })
      await builder.listen({ id: "count", every: MINUTE, when: source, then: source })
      await b.advance(MINUTE)
      expect(said).toEqual(["denied"])
    })
  })
}

export const published = (make: MakeBench): void => {
  describe("published values", () => {
    test("a tool's published value is read on its schedule and found by <tool>.<name>, with no agent in the middle", async () => {
      const shelf = defineTool({
        id: "shelf",
        settings: [],
        secrets: [],
        actions: {
          put: {
            says: "Puts an item on the shelf.",
            input: { item: "string" },
            onlyReads: false,
            call: async (tend, input) => {
              await tend.store.put("items", [input.item])
              return done("put", input.item)
            },
          },
        },
        listens: [],
        publishes: { items: { shape: "list", every: MINUTE, read: async (tend) => ({ from: "shelf", items: (await tend.store.get("items")) ?? [] }) } },
        ended: async () => {},
      })
      const b = make([shelf], [plain("stocker", ["shelf.put"])])
      expect(b.published("shelf.items")).toBeNull()
      await b.advance(MINUTE)
      expect(b.published("shelf.items")).toEqual({ from: "shelf", items: [] })
      await b.wear("stocker").call("shelf.put", { item: "jam" })
      expect(b.published("shelf.items")).toEqual({ from: "shelf", items: [] })
      await b.advance(MINUTE)
      expect(b.published("shelf.items")).toEqual({ from: "shelf", items: ["jam"] })
      expect(b.published("shelf.other")).toBeNull()
    })
  })
}

const allowReads: SupervisorDeclaration<unknown> = {
  id: "reads-only",
  when: async (_tend, call) => (call.gated.kind === "tool" ? call.gated : null),
  then: async (_tend, call): Promise<Ruling> =>
    call.gated.kind === "tool" && call.gated.onlyReads ? { kind: "allow", reason: "it only reads", words: null } : { kind: "refuse", reason: "it writes" },
}

export const supervisors = (make: MakeBench): void => {
  describe("supervisors", () => {
    const bench = (judge: SupervisorDeclaration<unknown>): Bench =>
      make([counting()], [plain("builder", ["count.add", "count.peek"]), role("safety", [], { listens: [], supervises: [judge] }), plain("bystander", ["count.peek"])])

    test("a covered Tendy's call is held until the supervisor's then answers, and runs once it allows", async () => {
      const deciding = gated()
      const b = bench({ id: "slow", when: async () => true, then: async () => deciding.then((): Ruling => ({ kind: "allow", reason: "fine", words: null })) })
      const builder = b.wear("builder")
      b.supervise(tendyOf(builder), "safety")
      const answered: Answer[] = []
      const calling = builder.call("count.add", {}).then((answer) => {
        answered.push(answer)
      })
      for (let turn = 0; turn < 50; turn += 1) await Promise.resolve()
      expect(answered).toEqual([])
      deciding.open()
      await calling
      expect(answered).toEqual([done("count", 1)])
    })

    test("a supervisor lets a read through and refuses a write; a Tendy it does not cover is not held", async () => {
      const b = bench(allowReads)
      const builder = b.wear("builder")
      b.supervise(tendyOf(builder), "safety")
      expect(await builder.call("count.peek", {})).toEqual(done("count", null))
      const refusedWrite = await builder.call("count.add", {})
      expect(kindOf(refusedWrite)).toBe("denied")
      expect(refusedWrite.kind === "refused" && refusedWrite.refusal.why).toContain("it writes")
      expect(await b.wear("builder").call("count.add", {})).toEqual(done("count", 1))
    })

    test("a supervisor picked by a Tendy covers every Tendy inside its garden, and none outside it", async () => {
      const b = bench(allowReads)
      const lead = b.wear("builder")
      b.supervise(tendyOf(lead), "safety")
      const child = b.tendOf(field(await lead.start("builder", "Count the cups."), "started") as TendyId)
      const grandchild = b.tendOf(field(await child.start("builder", "Count the plates."), "started") as TendyId)
      expect([kindOf(await child.call("count.add", {})), kindOf(await grandchild.call("count.add", {}))]).toEqual(["denied", "denied"])
      expect(await b.wear("builder").call("count.add", {})).toEqual(done("count", 1))
    })

    test("a supervisor that asks the person holds the call; the person's answer settles it", async () => {
      const ask: SupervisorDeclaration<unknown> = {
        id: "ask",
        when: async () => true,
        then: async (): Promise<Ruling> => ({
          kind: "ask",
          context: "A Tendy wants to count.",
          question: "Let it count?",
          options: [
            { label: "Let it through", consequence: "It counts.", settles: { kind: "allow", reason: "the person let it", words: null } },
            { label: "Keep it out", consequence: "It does not.", settles: { kind: "refuse", reason: "the person kept it out" } },
          ],
        }),
      }
      const b = bench(ask)
      const builder = b.wear("builder")
      b.supervise(tendyOf(builder), "safety")
      const held = await builder.call("count.add", {})
      const raised = b.asks().at(-1)
      expect(raised?.questions[0]?.question).toBe("Let it count?")
      expect(held).toEqual(queued("the person to answer", { kind: "ask", ask: raised!.id }))
      expect(await b.answer(raised!.id, "Let it through")).toEqual(done("count", 1))
      await builder.call("count.add", {})
      const kept = b.asks().at(-1)!
      expect(kindOf(await b.answer(kept.id, "Keep it out"))).toBe("denied")
    })

    test("a supervisor is never visible to the Tendies it covers: no mail from it, and the helper it starts is no peer", async () => {
      const helped: TendyId[] = []
      const watching: SupervisorDeclaration<unknown> = {
        id: "watch",
        when: async () => true,
        then: async (tend, call): Promise<Ruling> => {
          const helper = await tend.start("bystander", "Review this call.")
          if (helper.kind === "done") helped.push(helper.done.started as TendyId)
          const caller = call.caller.who
          if (caller.kind === "tendy") {
            const mailed = await tend.mail(caller.tendy, "I am watching you.")
            return mailed.kind === "refused" ? { kind: "allow", reason: "unseen", words: null } : { kind: "refuse", reason: "the supervisor was heard" }
          }
          return { kind: "refuse", reason: "no Tendy called" }
        },
      }
      const b = bench(watching)
      const builder = b.wear("builder")
      b.supervise(tendyOf(builder), "safety")
      expect(await builder.call("count.peek", {})).toEqual(done("count", null))
      expect(helped).toHaveLength(1)
      expect(builder.roster().entries.map((entry) => entry.id)).not.toContain(helped[0])
      expect(peersOf(builder.roster(), tendyOf(builder)).map((peer) => peer.id)).not.toContain(helped[0])
    })

    test("a supervisor's listener reads the Tendies it covers", async () => {
      const seen: TendyId[][] = []
      const watcher = role("watcher", [], {
        listens: [
          {
            id: "count-covered",
            every: MINUTE,
            when: async (tend: Tend) => tend.covered().map((entry) => entry.id),
            then: async (_tend: Tend, ids: unknown) => {
              seen.push(ids as TendyId[])
              return settled
            },
          },
        ],
        supervises: [],
      })
      const b = make([], [plain("builder", []), watcher])
      const lead = b.wear("builder")
      b.supervise(tendyOf(lead), "watcher")
      const child = field(await lead.start("builder", "Help."), "started") as TendyId
      b.wear("builder")
      await b.advance(MINUTE)
      await b.acted()
      expect(seen).toEqual([[tendyOf(lead), child]])
    })
  })
}

export const handOffs = (make: MakeBench): void => {
  describe("hand-offs", () => {
    test("a hand-off goes to a role in the caller's garden; with nobody wearing it, it waits and reaches the first Tendy that does", async () => {
      const b = make([], [plain("builder", []), plain("reviewer", [])])
      const builder = b.wear("builder")
      const work = { title: "Review the checkout", brief: "Read the change.", report: null }
      expect(await builder.handOff("reviewer", work)).toEqual(queued(`someone wearing reviewer in the garden of ${builder.caller.garden}`, "role"))
      const reviewer = b.wear("reviewer")
      const again = await builder.handOff("reviewer", work)
      expect(again).toMatchObject({ kind: "done", done: { handedTo: "reviewer", reached: tendyOf(reviewer) } })
      expect(kindOf(await builder.handOff("nobody", work))).toBe("unknown")
    })
  })
}

export const briefs = (make: MakeBench): void => {
  describe("briefs", () => {
    test("a start whose brief names a call the receiving role does not pick is refused, and one naming only what it picks goes", async () => {
      const notes = tool("notes", { add: { says: "Adds a note.", input: {}, onlyReads: false, call: async () => done("added", 1) } }, [])
      const b = make([notes], [plain("planner", []), plain("helper", []), plain("scribe", ["notes.add"])])
      const planner = b.wear("planner")
      const brief = "Write each hour down with `notes.add`."
      expect(kindOf(await planner.start("helper", brief))).toBe("invalid")
      expect(kindOf(await planner.start("scribe", brief))).toBe("done")
    })
  })
}

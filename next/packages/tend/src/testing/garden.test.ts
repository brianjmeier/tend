import { describe, expect, test } from "bun:test"

import { defineRole, defineTool, done, json, queued, whole, type Answer, type Ask, type AskId, type GatedCall, type Hand, type Json, type Role, type Ruling, type Tend, type TendyId, type Tool } from "tend"
import { fixtureRole, fixtureTool, garden } from "tend/testing"
import { parseBranch, parseRefName, type Branch, type RefName } from "../../../world/src/index"
import { CallName, type ListenerId } from "../ids"

const why = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : "")
const kindOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind)
const field = (answer: Answer, name: string): Json => (answer.kind === "done" ? answer.done[name] ?? null : null)

const role = (id: string, tools: readonly string[]): Role =>
  defineRole({ id, tools, listens: [], supervises: [], skills: [], settings: [], secrets: [], template: "garden", helpers: [] })

const hours = defineTool({
  id: "hours",
  settings: [
    { id: "hours.week", label: "Working hours", default: { zone: "UTC", start: 9, end: 18 }, control: { kind: "json" } },
    { id: "hours.days", label: "Working days", default: 5, control: { kind: "json" } },
    { id: "hours.greeting", label: "Greeting", default: "hello", control: { kind: "text" } },
  ],
  secrets: [{ id: "hours.token", label: "Calendar token" }],
  actions: {
    week: {
      says: "The working week as the person set it.",
      input: {},
      onlyReads: true,
      call: async (tend) => {
        const week = tend.setting("hours.week", json)
        return week.kind === "refused" ? week : done("week", week.value)
      },
    },
    days: {
      says: "How many days the week works.",
      input: {},
      onlyReads: true,
      call: async (tend) => {
        const days = tend.setting("hours.days", whole)
        return days.kind === "refused" ? days : done("days", days.value)
      },
    },
    token: {
      says: "The calendar token, once given.",
      input: {},
      onlyReads: true,
      call: async (tend) => {
        const token = tend.setting("hours.token", json)
        return token.kind === "refused" ? token : done("token", token.value)
      },
    },
    checked: { says: "The allows this call runs under.", input: {}, onlyReads: true, call: async (tend) => done("checked", tend.checked()) },
    slow: {
      says: "Waits until its call is dropped.",
      input: {},
      onlyReads: true,
      call: async (tend) => {
        await new Promise((resolve) => tend.signal.addEventListener("abort", resolve, { once: true }))
        await tend.store.put("late", true)
        return done("finished", true)
      },
    },
    late: { says: "What the slow call left behind.", input: {}, onlyReads: true, call: async (tend) => done("late", await tend.store.get("late")) },
    ended: {
      says: "Who let go of each Tendy that left.",
      input: {},
      onlyReads: true,
      call: async (tend) => done("ended", await tend.store.get("ended")),
    },
  },
  listens: [],
  publishes: {},
  ended: async (tend, tendy) => {
    await tend.store.put("ended", { tendy, who: tend.caller.who.kind, garden: tend.caller.garden, role: tend.caller.role })
  },
})

const HOURS = ["hours.week", "hours.days", "hours.token", "hours.checked", "hours.slow", "hours.late", "hours.ended"]

const readsAllowed = async (_tend: Tend, call: GatedCall): Promise<true | null> => (call.gated.kind === "tool" && call.gated.onlyReads ? true : null)

const allowReads = async (): Promise<Ruling> => ({ kind: "allow", reason: "it only reads", words: null })

const reads = defineRole({
  id: "reads",
  tools: [],
  listens: [],
  supervises: [{ id: "reads-pass", when: readsAllowed, then: allowReads }],
  skills: [],
  settings: [],
  secrets: [],
  template: "blank",
  helpers: [],
})

const planted = () =>
  garden({
    tools: [hours, fixtureTool],
    roles: [fixtureRole, reads, role("planner", HOURS), role("counter", ["databases.lease", "databases.held"])],
  })

const askOf = (id: string, from: TendyId): Ask => ({
  id: id as AskId,
  from,
  context: "Which week?",
  questions: [],
  wait: { kind: "blocks" },
  raisedAt: "2026-01-05T09:00:00Z",
  answerBy: "2026-01-05T10:00:00Z",
  field: { kind: "choice" },
})

const tendyOf = (tend: Tend): TendyId => {
  const who: Hand = tend.caller.who
  if (who.kind !== "tendy") throw new Error("the test wore no Tendy")
  return who.tendy
}

const startedBy = async (tend: Tend, role: string, brief: string): Promise<TendyId> => field(await tend.start(role, brief), "started") as TendyId

describe("calls", () => {
  test("a call that runs past the tool deadline is dropped, its signal fires, and it is refused unreachable", async () => {
    const g = planted()
    const tend = g.wear("planner")
    const calling = tend.call("hours.slow", {})
    expect(g.clock.pending()).toEqual([60_000])
    g.clock.advance(59_999)
    g.clock.advance(1)
    const answer = await calling
    expect(kindOf(answer)).toBe("unreachable")
    expect(why(answer)).toBe("hours.slow did not answer within 60 s")
    expect(await tend.call("hours.late", {})).toEqual(done("late", null))
    expect(g.clock.pending()).toEqual([])
  })

  test("a call that answers in time leaves no deadline armed", async () => {
    const g = planted()
    expect(await g.wear("planner").call("hours.week", {})).toEqual(done("week", { zone: "UTC", start: 9, end: 18 }))
    expect(g.clock.pending()).toEqual([])
  })

  test("a call name outside the grammar is refused invalid, and one its role does not pick is denied", async () => {
    const tend = planted().wear("planner")
    expect(kindOf(await tend.call("hours", {}))).toBe("invalid")
    expect(why(await tend.call("databases.lease", {}))).toBe("planner does not pick databases.lease")
  })

  test("a call runs under no allow until a supervisor over its Tendy allows it", async () => {
    const g = planted()
    const tend = g.wear("planner")
    expect(await tend.call("hours.checked", {})).toEqual(done("checked", []))
    g.supervise(g.home, "reads")
    expect(await tend.call("hours.checked", {})).toEqual(done("checked", [{ reason: "it only reads", by: "reads", words: null }]))
    expect(tend.checked()).toEqual([])
  })

  test("picking a role that neither supervises nor listens as a supervisor is a bug its test meets", () => {
    const g = planted()
    expect(() => g.supervise(g.home, "planner")).toThrow("planner neither supervises nor listens")
  })
})

describe("settings", () => {
  test("a setting reads its declared default until the person chooses, and a null choice clears it", async () => {
    const g = planted()
    const tend = g.wear("planner")
    g.choose("hours.week", { zone: "Europe/Zurich", start: 8, end: 17 })
    expect(await tend.call("hours.week", {})).toEqual(done("week", { zone: "Europe/Zurich", start: 8, end: 17 }))
    g.choose("hours.week", null)
    expect(await tend.call("hours.week", {})).toEqual(done("week", { zone: "UTC", start: 9, end: 18 }))
  })

  test("a chosen setting that does not decode as the type its tool reads is refused invalid, naming the setting, never read as its default, and never repeating a text choice", async () => {
    const g = planted()
    const tend = g.wear("planner")
    g.choose("hours.days", "four")
    const text = await tend.call("hours.days", {})
    expect(kindOf(text)).toBe("invalid")
    expect(why(text)).toContain("hours.days")
    expect(why(text)).not.toContain("four")
    g.choose("hours.days", [4])
    expect(why(await tend.call("hours.days", {}))).toContain("must be a non-negative integer")
    g.choose("hours.days", 4)
    expect(await tend.call("hours.days", {})).toEqual(done("days", 4))
  })

  test("a secret reads null until it is given", async () => {
    const g = planted()
    const tend = g.wear("planner")
    expect(await tend.call("hours.token", {})).toEqual(done("token", null))
    g.choose("hours.token", "abc")
    expect(await tend.call("hours.token", {})).toEqual(done("token", "abc"))
  })

  test("choose refuses a setting nothing declares and a value its field cannot write", () => {
    const g = planted()
    expect(() => g.choose("hours.lunch", 1)).toThrow("nothing declares the setting hours.lunch")
    expect(() => g.choose("hours.greeting", 3)).toThrow("the setting hours.greeting is edited with a text field, which cannot write 3")
  })

  test("write puts a drawn field's value at its place inside the setting, and refuses a place it does not hold", async () => {
    const g = planted()
    const start = { id: "hours.week" as never, path: ["start"], label: "Start", value: 9, control: { kind: "json" } } as const
    g.write(start, 10)
    expect(await g.wear("planner").call("hours.week", {})).toEqual(done("week", { zone: "UTC", start: 10, end: 18 }))
    expect(() => g.write({ ...start, path: ["lunch"] }, 12)).toThrow("holds no place")
    expect(() => g.write({ ...start, control: { kind: "toggle" } }, 12)).toThrow("is a toggle field, which cannot write 12")
  })

  test("a tool that reads a setting nothing declares has a bug its tests meet", async () => {
    const stray = defineTool({
      id: "stray",
      settings: [],
      secrets: [],
      actions: { read: { says: "Reads what it never declared.", input: {}, onlyReads: true, call: async (tend) => done("read", tend.setting("stray.missing", json).kind) } },
      listens: [],
      publishes: {},
      ended: async () => {},
    })
    const g = garden({ tools: [stray], roles: [role("reader", ["stray.read"])] })
    expect(why(await g.wear("reader").call("stray.read", {}))).toContain("nothing declares the setting stray.missing")
  })
})

describe("Tendies", () => {
  test("Home's Tendy is the Gardener, has no parent, and is the only one that does", async () => {
    const g = planted()
    expect(g.roster.roster().entries).toEqual([expect.objectContaining({ id: g.home, role: "gardener", parent: null })])
    expect(() => g.wear("gardener")).toThrow("exactly one Tendy is the Gardener")
    expect(kindOf(await g.wear("planner").start("gardener", "Be the Gardener."))).toBe("denied")
  })

  test("leave takes a Tendy off the roster and runs every tool's ended, in Tend's hand in its garden, over its tool's store", async () => {
    const g = planted()
    const lead = g.wear("planner")
    const tendy = await startedBy(lead, "planner", "Plan the week.")
    await g.leave(tendy)
    expect(g.roster.roster().entries.map((entry) => entry.id)).not.toContain(tendy)
    expect(await lead.call("hours.ended", {})).toEqual(done("ended", { tendy, who: "tend", garden: tendyOf(lead), role: null }))
  })

  test("a start joins the roster under the Tendy that started it, told its brief", async () => {
    const g = planted()
    const lead = g.wear("planner")
    const tendy = await startedBy(lead, "planner", "Plan the week.")
    const entry = g.roster.roster().entries.find((one) => one.id === tendy)
    expect(entry?.parent).toBe(tendyOf(lead))
    expect(g.tendOf(tendy).caller.garden).toBe(tendyOf(lead))
    expect(await lead.told(tendy)).toEqual({ kind: "told", told: { brief: "Plan the week.", said: [] } })
  })

  test("a start made again under its key answers the Tendy its first started and starts none; another brief under the key is refused", async () => {
    const g = planted()
    const lead = g.wear("planner")
    const first = await lead.startOnce("week", "planner", "Plan the week.")
    expect(await lead.startOnce("week", "planner", "Plan the week.")).toEqual(first)
    expect(g.record().starts).toHaveLength(1)
    expect(kindOf(await lead.startOnce("week", "planner", "Plan the month."))).toBe("invalid")
  })

  test("a start of a role the garden lacks is refused unknown, naming the closest", async () => {
    const answer = await planted().wear("planner").start("planer", "Plan.")
    expect(answer.kind === "refused" && answer.refusal.kind.kind).toBe("unknown")
    expect(answer.kind === "refused" && answer.refusal.kind.kind === "unknown" && answer.refusal.kind.closest[0]).toBe("planner")
  })

  test("only the hand that started a Tendy ends it, and one that has ended is gone", async () => {
    const g = planted()
    const lead = g.wear("planner")
    const tendy = await startedBy(lead, "planner", "Plan the week.")
    expect(kindOf(await g.wear("planner").end(tendy, "not mine"))).toBe("denied")
    expect(await lead.end(tendy, "planned")).toEqual(done("ended", tendy))
    expect(kindOf(await lead.end(tendy, "again"))).toBe("gone")
    expect(g.record().ends).toEqual([{ tendy, why: "planned" }])
  })

  test("mail reaches a live Tendy; one that ended is gone and one the roster never held is unknown", async () => {
    const g = planted()
    const lead = g.wear("planner")
    const tendy = await startedBy(lead, "planner", "Plan the week.")
    expect(await lead.mail(tendy, "which days?")).toEqual(done("mailed", tendy))
    await g.leave(tendy)
    expect(kindOf(await lead.mail(tendy, "still there?"))).toBe("gone")
    expect(kindOf(await lead.mail("t-404" as TendyId, "hello?"))).toBe("unknown")
    const told = await lead.told(tendy)
    expect(told.kind === "refused" && told.refusal.kind.kind).toBe("gone")
  })

  test("what a Tendy was told includes each line the person typed there", async () => {
    const g = planted()
    const lead = g.wear("planner")
    const tendy = await startedBy(lead, "planner", "Plan the week.")
    g.words.say(tendy, { line: "skip Friday", answered: null, at: "2026-01-05T09:00:00Z" })
    expect(await lead.told(tendy)).toEqual({ kind: "told", told: { brief: "Plan the week.", said: [{ line: "skip Friday", answered: null, at: "2026-01-05T09:00:00Z" }] } })
  })
})

describe("hand-offs", () => {
  test("a hand-off goes to the role in the caller's garden: it waits while nobody there wears it, and reaches the first Tendy that starts wearing it", async () => {
    const g = planted()
    const lead = g.wear("planner")
    const work = { title: "Lease a database", brief: "Use `databases.lease`.", report: null }
    const below = await startedBy(lead, "counter", "Count.")
    expect(await lead.handOff("counter", work)).toEqual(queued(`someone wearing counter in the garden of ${g.home}`, "role"))
    expect(await g.tendOf(below).handOff("counter", work)).toEqual(queued(`someone wearing counter in the garden of ${tendyOf(lead)}`, "role"))
    const holder = tendyOf(g.wear("counter"))
    expect(g.record().handOffs).toEqual([{ by: lead.caller.who, to: "counter" as never, reached: holder, work }])
    const handed = await lead.handOff("counter", work)
    expect(handed.kind === "done" && handed.done).toEqual({ handedTo: "counter", reached: holder } as never)
  })

  test("a hand-off whose brief names a call its role does not pick is refused", async () => {
    const answer = await planted().wear("planner").handOff("counter", { title: "Read hours", brief: "Use `hours.week`.", report: null })
    expect(why(answer)).toBe("the brief names `hours.week`, which counter does not pick")
  })

  test("a hand-off to a role nobody has is refused unknown", async () => {
    expect(kindOf(await planted().wear("planner").handOff("countr", { title: "Count", brief: "Count.", report: null }))).toBe("unknown")
  })
})

describe("asks", () => {
  test("an ask is its asker's own, waits on the person, and only its raiser withdraws it", async () => {
    const g = planted()
    const tend = g.wear("planner")
    const other = g.wear("planner")
    expect(await tend.ask(askOf("ask-1", tendyOf(tend)))).toEqual(queued("the person to answer", { kind: "ask", ask: "ask-1" as AskId }))
    expect(kindOf(await other.withdraw("ask-1" as AskId, "mine now"))).toBe("denied")
    expect(await tend.withdraw("ask-1" as AskId, "found it")).toEqual(done("withdrawn", "ask-1"))
    expect(kindOf(await tend.withdraw("ask-1" as AskId, "again"))).toBe("gone")
    expect(kindOf(await tend.withdraw("ask-9" as AskId, "never raised"))).toBe("unknown")
  })

  test("another Tendy closes a Tendy's ask that was answered elsewhere", async () => {
    const g = planted()
    const tend = g.wear("planner")
    await tend.ask(askOf("ask-1", tendyOf(tend)))
    const other = g.wear("planner")
    expect(await other.close("ask-1" as AskId, "answered in chat", "Mon to Fri")).toEqual(done("closed", "ask-1"))
    expect(g.record().closes).toEqual([{ ask: "ask-1" as AskId, why: "answered in chat", answeredElsewhere: "Mon to Fri" }])
  })
})

describe("listeners, draws and the repository", () => {
  test("a Tendy lists and removes only its own listeners", async () => {
    const g = planted()
    const tend = g.wear("planner")
    const listener = { id: "look-again", every: 60_000, when: "async () => true", then: "async () => null" }
    expect(await tend.listen(listener)).toEqual(done("listening", "look-again"))
    expect(tend.listeners()).toEqual([listener as never])
    const other = g.wear("planner")
    expect(other.listeners()).toEqual([])
    const refusal = await other.unlisten("look-again")
    expect(refusal.kind === "refused" && refusal.refusal.kind).toEqual({ kind: "unknown", closest: [] })
    expect(await tend.unlisten("look-again")).toEqual(done("unlistened", "look-again" as ListenerId))
    expect(tend.listeners()).toEqual([])
  })

  test("draws, pages, replies, resolves, pushes and squashes are kept with the hand that made them", async () => {
    const g = planted()
    const tend = g.wear("planner")
    const view = { kind: "prose", markdown: "Nine to six." } as const
    expect(await tend.draw("main", view)).toEqual(done("drawn", "main"))
    expect(kindOf(await tend.draw("a region", view))).toBe("invalid")
    await tend.page("main", "plan", { kind: "markdown", markdown: "# Plan" })
    await tend.reply("th-1" as never, "done")
    await tend.resolve("th-1" as never)
    const to = parseRefName("refs/heads/planning") as RefName
    expect(await tend.push({ to, lease: null })).toEqual(done("pushed", to))
    const squashed = await tend.squash(parseBranch("main") as Branch, "Plan the week")
    expect(String(field(squashed, "squashed"))).toMatch(/^[0-9a-f]{40}$/)
    const record = g.record()
    expect([record.draws.length, record.pages.length, record.replies.length, record.resolves.length, record.pushes.length, record.squashes.length]).toEqual([1, 1, 1, 1, 1, 1])
    expect(record.pushes[0]?.by).toEqual(tend.caller.who)
  })
})

describe("the role book", () => {
  test("the garden lists each role and the JSON Schema each call's declared input shows an agent", () => {
    const g = planted()
    expect(g.roles()).toEqual(["builder", "counter", "gardener", "planner", "reads"] as never)
    expect(g.role("builder" as never)?.tools).toContain("databases.lease" as never)
    expect(g.input(CallName.spelled("databases.lease"))).toEqual({ type: "object", additionalProperties: false, required: [], properties: {} })
    expect(g.input(CallName.spelled("databases.nothing"))).toBeNull()
  })

  test("a garden given two tools with one id refuses them", () => {
    expect(() => garden({ tools: [hours, hours] as readonly Tool[], roles: [] })).toThrow("two tools called hours")
  })
})

describe("the clock", () => {
  test("every Tend of the garden reads its manual clock", () => {
    const g = planted()
    const tend = g.wear("planner")
    const before = tend.world.clock.now()
    g.clock.advance(1_000)
    expect(tend.world.clock.now()).toBe(before + 1_000)
  })
})

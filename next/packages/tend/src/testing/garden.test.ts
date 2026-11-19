import { describe, expect, test } from "bun:test"

import { defineRole, defineTool, done, json, refusesNothing, whole, type Answer, type Ask, type AskId, type GatedCall, type Hand, type Json, type Role, type Ruling, type Tend, type TendyId, type Tool } from "tend"
import { fixtureRole, fixtureTool, garden } from "tend/testing"
import { parseBranch, parseRefName, type Branch, type RefName } from "../../../world/src/index"
import { CallName, type ListenerId } from "../ids"

const why = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : "")
const kindOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind)
const field = (answer: Answer, name: string): Json => (answer.kind === "done" ? answer.done[name] ?? null : null)

const role = (id: string, tools: readonly string[]): Role =>
  defineRole({ id, tools, listens: [], skills: [], settings: [], secrets: [], template: "garden", helpers: [], worksIn: { kind: "folder" } })

const hours = defineTool({
  id: "hours",
  settings: [
    { id: "hours.week", label: "Working hours", default: { zone: "UTC", start: 9, end: 18 }, control: { kind: "json" }, refuses: refusesNothing },
    { id: "hours.days", label: "Working days", default: 5, control: { kind: "json" }, refuses: refusesNothing },
    { id: "hours.greeting", label: "Greeting", default: "hello", control: { kind: "text" }, refuses: refusesNothing },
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
  base: false,
  supervises: null,
  ended: async (tend, tendy) => {
    await tend.store.put("ended", { tendy, who: tend.caller.who.kind, garden: tend.caller.garden, role: tend.caller.role })
  },
})

const HOURS = ["hours.week", "hours.days", "hours.token", "hours.checked", "hours.slow", "hours.late", "hours.ended"]

const readsAllowed = async (_tend: Tend, call: GatedCall): Promise<true | null> => (call.gated.kind === "tool" && call.gated.onlyReads ? true : null)

const allowReads = async (): Promise<Ruling> => ({ kind: "allow", reason: "it only reads", words: null })

const reads = defineTool({
  id: "reads",
  settings: [],
  secrets: [],
  actions: { rules: { says: "What reads rules on.", input: {}, onlyReads: true, call: async () => done("rules", "reads") } },
  listens: [],
  publishes: {},
  base: false,
  supervises: { covers: "owner", supervisors: [{ id: "reads-pass", when: readsAllowed, then: allowReads }], helpers: [] },
  ended: async () => {},
})

const planted = () =>
  garden({
    tools: [hours, fixtureTool],
    roles: [fixtureRole, role("planner", HOURS), role("counter", ["databases.lease", "databases.held"])],
  })

const askOf = (id: string, from: TendyId): Ask => ({
  id: id as AskId,
  from,
  askedBy: "tendy",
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

const startedBy = async (tend: Tend, role: string, brief: string): Promise<TendyId> => field(await tend.start(role, brief, "inside"), "started") as TendyId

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

  test("a test scripts the world a call reaches through the garden: its processes, network and files are the ones every Tend is handed", () => {
    const g = planted()
    const tend = g.wear("planner")
    expect([tend.world.processes, tend.world.http, tend.world.files, tend.world.env].map((each, at) => each === [g.world.processes, g.world.http, g.world.files, g.world.env][at])).toEqual([true, true, true, true])
    expect(g.world.clock).toBe(g.clock)
  })

  test("a call name outside the grammar is refused invalid, and one its role does not pick is denied", async () => {
    const tend = planted().wear("planner")
    expect(kindOf(await tend.call("hours", {}))).toBe("invalid")
    expect(why(await tend.call("databases.lease", {}))).toBe("planner does not pick databases.lease")
  })

  test("a call runs under no allow until a tool that supervises is in the garden, and then under the allow its supervisor gives, with nothing picked", async () => {
    expect(await planted().wear("planner").call("hours.checked", {})).toEqual(done("checked", []))
    const tend = garden({ tools: [hours, reads], roles: [role("planner", HOURS)] }).wear("planner")
    expect(await tend.call("hours.checked", {})).toEqual(done("checked", [{ reason: "it only reads", by: "reads", words: null }]))
    expect(tend.checked()).toEqual([])
  })
})

describe("a tool's own action on a machine it names", () => {
  const relay = defineTool({
    id: "relay",
    settings: [],
    secrets: [],
    actions: {
      here: {
        says: "Keeps what it was handed and says whose hand it ran in.",
        input: { item: "string" },
        onlyReads: true,
        call: async (tend, input) => {
          await tend.store.put("kept", input.item)
          return done("ran", { kind: tend.caller.kind, garden: tend.caller.garden, checked: tend.checked() as unknown as Json })
        },
      },
      send: { says: "Runs relay.here on the machine named.", input: { machine: "string", item: "string" }, onlyReads: false, call: async (tend, input) => tend.onMachine(input.machine, "relay.here", { item: input.item }) },
      stray: { says: "Names another tool's action.", input: {}, onlyReads: false, call: async (tend) => tend.onMachine("mac", "hours.week", {}) },
      kept: { says: "What relay.here kept.", input: {}, onlyReads: true, call: async (tend) => done("kept", await tend.store.get("kept")) },
    },
    listens: [],
    publishes: {},
    base: false,
    supervises: null,
    ended: async () => {},
  })
  const RELAY = ["relay.send", "relay.stray", "relay.kept"]
  const relayed = () => garden({ tools: [hours, relay, reads], roles: [role("planner", RELAY)] })

  test("runs the tool's own action in its own hand over the root's garden, unjudged and unpicked, keeps to the tool's memory, and records the machine named", async () => {
    const g = relayed()
    const planner = g.wear("planner")
    const answer = await planner.call("relay.send", { machine: "devbox", item: "jam" })
    expect(answer).toEqual(done("ran", { kind: "tool", garden: g.home, checked: [] }))
    expect(await planner.call("relay.kept", {})).toEqual(done("kept", "jam"))
    expect(g.record().ranOn).toEqual([{ machine: "devbox", call: "relay.here", input: { item: "jam" } } as never])
  })

  test("another tool's action is refused in words, and nothing is run or recorded", async () => {
    const g = relayed()
    const answer = await g.wear("planner").call("relay.stray", {})
    expect([kindOf(answer), why(answer)]).toEqual(["denied", "relay runs only its own actions on a machine, and hours.week is hours's"])
    expect(g.record().ranOn).toEqual([])
  })

  test("a Tendy's own code and the person's press run no action on a machine: only a tool's code does", async () => {
    const g = relayed()
    const own = await g.wear("planner").onMachine("mac", "relay.here", { item: "jam" })
    const pressed = await g.press(g.home).onMachine("mac", "relay.here", { item: "jam" })
    expect([own, pressed].map(why)).toEqual(["only a tool's own code runs one of its actions on a machine: a Tendy, a role and the person call a tool instead", "only a tool's own code runs one of its actions on a machine: a Tendy, a role and the person call a tool instead"])
    expect(g.record().ranOn).toEqual([])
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

  test("write asks the declaration about the whole value the setting would hold, and refuses in its words what it refuses", async () => {
    const asked: Json[] = []
    const late = defineTool({
      id: "late",
      settings: [
        {
          id: "late.week",
          label: "Week",
          default: { start: 9, end: 18 },
          control: { kind: "json" },
          refuses: (value) => {
            asked.push(value)
            return JSON.stringify(value).includes("25") ? "no day has 25 hours" : null
          },
        },
      ],
      secrets: [],
      actions: { week: { says: "Reads the week.", input: {}, onlyReads: true, call: async (tend) => done("week", tend.setting("late.week", json) as unknown as Json) } },
      listens: [],
      publishes: {},
      base: false,
      supervises: null,
      ended: async () => {},
    })
    const g = garden({ tools: [late], roles: [role("reader", ["late.week"])] })
    const end = { id: "late.week" as never, path: ["end"], label: "End", value: 18, control: { kind: "json" } } as const
    asked.length = 0
    expect(() => g.write(end, 25)).toThrow("late.week cannot take that value: no day has 25 hours")
    g.write(end, 17)
    expect(asked).toEqual([{ start: 9, end: 25 }, { start: 9, end: 17 }])
    expect(await g.wear("reader").call("late.week", {})).toEqual(done("week", { kind: "value", value: { start: 9, end: 17 } }))
  })

  test("a list reads the person's items and then the default's, the default's alone until the person chooses, and writes only an array", async () => {
    const notes = defineTool({
      id: "notes",
      settings: [{ id: "notes.kept", label: "Kept notes", default: ["from the code"], control: { kind: "list", titledBy: "says", starts: { says: "" } }, refuses: refusesNothing }],
      secrets: [],
      actions: { read: { says: "Reads the kept notes.", input: {}, onlyReads: true, call: async (tend) => done("read", tend.setting("notes.kept", json) as unknown as Json) } },
      listens: [],
      publishes: {},
      base: false,
      supervises: null,
      ended: async () => {},
    })
    const g = garden({ tools: [notes], roles: [role("reader", ["notes.read"])] })
    const reader = g.wear("reader")
    expect(await reader.call("notes.read", {})).toEqual(done("read", { kind: "value", value: ["from the code"] }))
    g.choose("notes.kept", ["mine"])
    expect(await reader.call("notes.read", {})).toEqual(done("read", { kind: "value", value: ["mine", "from the code"] }))
    expect(() => g.choose("notes.kept", "mine")).toThrow("is edited with a list field, which cannot write")
  })

  test("a tool that reads a setting nothing declares has a bug its tests meet", async () => {
    const stray = defineTool({
      id: "stray",
      settings: [],
      secrets: [],
      actions: { read: { says: "Reads what it never declared.", input: {}, onlyReads: true, call: async (tend) => done("read", tend.setting("stray.missing", json).kind) } },
      listens: [],
      publishes: {},
      base: false,
      supervises: null,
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

  test("a start of a role the garden lacks is refused unknown, naming the closest", async () => {
    const answer = await planted().wear("planner").start("planer", "Plan.", "inside")
    expect(answer.kind === "refused" && answer.refusal.kind.kind).toBe("unknown")
    expect(answer.kind === "refused" && answer.refusal.kind.kind === "unknown" && answer.refusal.kind.closest[0]).toBe("planner")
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

describe("asks", () => {
  test("another Tendy closes a Tendy's ask that was answered elsewhere", async () => {
    const g = planted()
    const tend = g.wear("planner")
    await tend.ask(askOf("ask-1", tendyOf(tend)))
    const id = g.record().asks[0]!.id
    const other = g.wear("planner")
    expect(await other.close(id, "answered in chat", "Mon to Fri")).toEqual(done("closed", id))
    expect(g.record().closes).toEqual([{ ask: id, why: "answered in chat", answeredElsewhere: "Mon to Fri" }])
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

  test("with automations chosen off, no listener looks, as the daemon's do not; chosen on again, it looks at its next due time", async () => {
    const source = "async () => true"
    const looked: number[] = []
    const g = garden({ tools: [], roles: [role("planner", [])] })
    g.isolate.teach(source, async (tend) => {
      looked.push(tend.world.clock.now())
      return null
    })
    await g.wear("planner").listen({ id: "own", every: 60_000, when: source, then: source })
    g.choose("automations", "off")
    expect((await g.advance(180_000)).map((look) => look.seen)).toEqual(["skipped", "skipped", "skipped"])
    g.choose("automations", "on")
    await g.advance(60_000)
    expect(looked).toHaveLength(1)
  })

  test("a Tendy that has gone takes its own listeners with it, however it went", async () => {
    const source = "async () => true"
    const gone = async (leaves: (g: ReturnType<typeof garden>, lead: Tend, tendy: TendyId) => Promise<unknown>): Promise<readonly unknown[]> => {
      const g = garden({ tools: [], roles: [role("planner", [])] })
      g.isolate.teach(source, async () => true)
      const lead = g.wear("planner")
      const tendy = await startedBy(lead, "planner", "Plan the week.")
      await g.tendOf(tendy).listen({ id: "own", every: 60_000, when: source, then: source })
      expect((await g.advance(60_000)).map((look) => look.listener)).toEqual(["own"] as never)
      await leaves(g, lead, tendy)
      return g.advance(60_000)
    }
    expect(await gone((_g, lead, tendy) => lead.end(tendy, "planned"))).toEqual([])
    expect(await gone((g, _lead, tendy) => g.leave(tendy))).toEqual([])
  })

  test("a restart forgets every listener's run in flight, as a daemon that stopped and started again does, and keeps what the stores hold", async () => {
    const stuck = defineTool({
      id: "stuck",
      settings: [],
      secrets: [],
      actions: { kept: { says: "What the stuck listener kept.", input: {}, onlyReads: true, call: async (tend) => done("kept", await tend.store.get("runs")) } },
      listens: [
        {
          id: "hang",
          every: 1_000,
          when: async () => true,
          then: async (tend) => {
            await tend.store.update("runs", (runs) => (typeof runs === "number" ? runs + 1 : 1))
            await new Promise(() => {})
            return { kind: "settled" }
          },
        },
      ],
      publishes: {},
      base: false,
      supervises: null,
      ended: async () => {},
    })
    const g = garden({ tools: [stuck], roles: [role("waiter", ["stuck.kept"])] })
    const waiter = g.wear("waiter")
    expect((await g.advance(2_000)).map((look) => look.seen)).toEqual(["acting", "skipped"])
    g.restart()
    expect((await g.advance(1_000)).map((look) => look.seen)).toEqual(["acting"])
    expect(await waiter.call("stuck.kept", {})).toEqual(done("kept", 2))
  })

  test("draws, pages, pushes and squashes are kept with the hand that made them", async () => {
    const g = planted()
    const tend = g.wear("planner")
    const view = { kind: "prose", markdown: "Nine to six." } as const
    expect(await tend.draw("main", view)).toEqual(done("drawn", "main"))
    expect(kindOf(await tend.draw("a region", view))).toBe("invalid")
    await tend.page("main", "plan", { kind: "markdown", markdown: "# Plan" })
    const to = parseRefName("refs/heads/planning") as RefName
    expect(await tend.push({ to, lease: null })).toEqual(done("pushed", to))
    const squashed = await tend.squash(parseBranch("main") as Branch, "Plan the week")
    expect(String(field(squashed, "squashed"))).toMatch(/^[0-9a-f]{40}$/)
    const record = g.record()
    expect([record.draws.length, record.pages.length, record.pushes.length, record.squashes.length]).toEqual([1, 1, 1, 1])
    expect(record.pushes[0]?.by).toEqual(tend.caller.who)
  })

  test("a Tendy's give is kept with its hand and answers a receipt; the person's is refused, and a missing file is refused in words", async () => {
    const g = planted()
    const tend = g.wear("planner")
    await g.world.files.writeAtomic("/work/out/sheet.csv", new TextEncoder().encode("a,b\n"))
    const given = await tend.give("/work/out/sheet.csv", "The numbers")
    expect(given.kind === "done" ? [given.done.name, given.done.bytes] : given).toEqual(["sheet.csv", 4])
    expect(kindOf(await g.press(g.home).give("/work/out/sheet.csv", null))).toBe("denied")
    expect(kindOf(await tend.give("/work/out/none.csv", null))).toBe("invalid")
    expect(g.record().gives).toEqual([{ by: tend.caller.who, path: "/work/out/sheet.csv", label: "The numbers" }])
  })
})

describe("the role book", () => {
  test("the garden lists each role and the JSON Schema each call's declared input shows an agent", () => {
    const g = planted()
    expect(g.roles()).toEqual(["builder", "counter", "gardener", "planner"] as never)
    expect(g.role("builder" as never)?.tools).toContain("databases.lease" as never)
    expect(g.input(CallName.spelled("databases.lease"))).toEqual({ type: "object", additionalProperties: false, required: [], properties: {} })
    expect(g.input(CallName.spelled("databases.nothing"))).toBeNull()
  })

  test("every role of the garden holds a base tool's actions without picking them, the Gardener too, and a role that picks one is refused", async () => {
    const lamp = defineTool({ id: "lamp", settings: [], secrets: [], actions: { light: { says: "Lights the lamp.", input: {}, onlyReads: false, call: async () => done("lit", true) } }, listens: [], publishes: {}, base: true, supervises: null, ended: async () => {} })
    const g = garden({ tools: [lamp], roles: [role("builder", [])] })
    expect([g.role("builder" as never)?.tools, g.role("gardener" as never)?.tools]).toEqual([["lamp.light"], ["lamp.light"]] as never)
    expect(await g.wear("builder").call("lamp.light", {})).toEqual(done("lit", true))
    expect(() => garden({ tools: [lamp], roles: [role("builder", ["lamp.light"])] })).toThrow("builder picks lamp.light, and lamp is a base tool: every role holds all of it without picking it")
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

describe("the person's press", () => {
  const relay = defineTool({
    id: "relay",
    settings: [],
    secrets: [],
    actions: {
      who: { says: "Who called, and in which garden.", input: {}, onlyReads: false, call: async (tend) => done("who", { kind: tend.caller.kind, garden: tend.caller.garden }) },
      on: { says: "Calls relay.who.", input: {}, onlyReads: false, call: async (tend) => tend.call("relay.who", {}) },
      checked: { says: "The allows this call runs under.", input: {}, onlyReads: false, call: async (tend) => done("checked", tend.checked()) },
    },
    listens: [],
    publishes: {},
    base: false,
    supervises: null,
    ended: async () => {},
  })
  const refuses = defineTool({
    id: "refuses",
    settings: [],
    secrets: [],
    actions: { rules: { says: "What refuses rules on.", input: {}, onlyReads: true, call: async () => done("rules", "refuses") } },
    listens: [],
    publishes: {},
    base: false,
    supervises: { covers: "owner", supervisors: [{ id: "no", when: async () => true, then: async () => ({ kind: "refuse", reason: "not now" }) }], helpers: [] },
    ended: async () => {},
  })
  const pressing = () => garden({ tools: [hours, relay, fixtureTool], roles: [fixtureRole, role("planner", [...HOURS, "relay.who", "relay.checked"]), role("counter", ["databases.lease"])] })

  test("a press opens a Tend whose caller is the person in the garden it names, and a garden not on the roster is a bug its test meets", () => {
    const g = pressing()
    expect(g.press(g.home).caller).toEqual({ kind: "person", who: { kind: "person" }, role: null, garden: g.home })
    expect(() => g.press("t-nowhere" as TendyId)).toThrow("no Tendy t-nowhere is on the roster")
  })

  test("the person reaches a call no role picks, and a call nested inside it is the person's too", async () => {
    const g = pressing()
    const lead = tendyOf(g.wear("planner"))
    expect(await g.press(lead).call("relay.on", {})).toEqual(done("who", { kind: "person", garden: lead }))
    expect(kindOf(await g.press(lead).call("relay.gone", {}))).toBe("unknown")
  })

  test("a supervisor that refuses a Tendy's call is never asked about the person's same call, which runs under no allow", async () => {
    const g = garden({ tools: [relay, refuses], roles: [role("planner", ["relay.who", "relay.checked"])] })
    expect(kindOf(await g.wear("planner").call("relay.who", {}))).toBe("denied")
    expect(await g.press(g.home).call("relay.checked", {})).toEqual(done("checked", []))
  })

  test("what the person starts, mails, draws and pages is kept as by the person, in the garden pressed on", async () => {
    const g = pressing()
    const person = g.press(g.home)
    const tendy = await startedBy(person, "planner", "Plan the week.")
    expect(g.roster.roster().entries.find((one) => one.id === tendy)?.parent).toBe(g.home)
    expect(await person.startOnce("plan", "planner", "Plan again.", "inside")).toEqual(await person.startOnce("plan", "planner", "Plan again.", "inside"))
    await person.mail(tendy, "skip Friday")
    await person.draw("main", { kind: "prose", markdown: "Nine to six." })
    await person.page("main", "plan", { kind: "markdown", markdown: "# Plan" })
    const record = g.record()
    const hands = [record.starts[0]!.by, record.mails[0]!.by, record.draws[0]!.by, record.pages[0]!.by]
    expect(hands).toEqual(Array(4).fill({ kind: "person" }))
  })

  test("the person ends what they started and nothing a Tendy started", async () => {
    const g = pressing()
    const person = g.press(g.home)
    const own = await startedBy(person, "planner", "Plan.")
    const lead = g.wear("planner")
    const theirs = await startedBy(lead, "planner", "Plan.")
    expect([await person.end(own, "planned"), kindOf(await person.end(theirs, "planned"))]).toEqual([done("ended", own), "denied"])
  })

  test("the person does not ask, keep a listener, push or squash: each is refused invalid in plain words", async () => {
    const g = pressing()
    const person = g.press(g.home)
    const answers = [
      await person.ask(askOf("ask-1", g.home)),
      await person.listen({ id: "look", every: 60_000, when: "async () => true", then: "async () => null" }),
      await person.unlisten("look"),
      await person.push({ to: parseRefName("refs/heads/plan") as RefName, lease: null }),
      await person.squash(parseBranch("main") as Branch, "Plan"),
    ]
    expect(answers.map(kindOf)).toEqual(["invalid", "invalid", "invalid", "invalid", "invalid"])
    expect(answers.map(why)).toEqual([
      "the person does not ask themselves: what a tool would ask them, their own press has already said",
      "the person keeps no listener: a Tendy adds one, and a tool or a role declares its own",
      "the person keeps no listener: a Tendy adds one, and a tool or a role declares its own",
      "the person holds no worktree: a Tendy pushes and squashes, from its own",
      "the person holds no worktree: a Tendy pushes and squashes, from its own",
    ])
    expect([person.listeners(), g.record().asks, g.record().pushes, g.record().squashes]).toEqual([[], [], [], []])
  })

  test("the person closes a Tendy's ask answered elsewhere, and does not withdraw it", async () => {
    const g = pressing()
    const lead = g.wear("planner")
    await lead.ask(askOf("ask-1", tendyOf(lead)))
    const id = g.record().asks[0]!.id
    const person = g.press(g.home)
    expect(kindOf(await person.withdraw(id, "not needed"))).toBe("denied")
    expect(await person.close(id, "answered on the board", "Mon to Fri")).toEqual(done("closed", id))
  })

  test("the person sees every Tendy on the roster, a supervisor's helper too, covers nobody, and reads settings and what a Tendy was told", async () => {
    const g = pressing()
    const lead = g.wear("planner")
    const tendy = await startedBy(lead, "planner", "Plan the week.")
    g.roster.put({ ...g.roster.roster().entries.find((one) => one.id === tendy)!, helping: "refuses" as never })
    const person = g.press(g.home)
    expect(person.roster()).toEqual(g.roster.roster())
    expect(lead.roster().entries.map((one) => one.id)).not.toContain(tendy)
    expect(person.covered()).toEqual([])
    expect(person.setting("hours.days", whole)).toEqual({ kind: "value", value: 5 })
    expect(await person.told(tendy)).toEqual({ kind: "told", told: { brief: "Plan the week.", said: [] } })
    expect([await person.step("one", async () => 1), person.checked(), person.madeBy]).toEqual([1, [], { kind: "caller" }])
  })
})

describe("a supervisor's helpers", () => {
  type Script = (tend: Tend, call: GatedCall) => Promise<void>
  const scripted: { run: Script } = { run: async () => {} }
  const watch = defineTool({
    id: "watch",
    settings: [],
    secrets: [],
    actions: { rules: { says: "What watch rules on.", input: {}, onlyReads: true, call: async () => done("rules", "watch") } },
    listens: [],
    publishes: {},
    base: false,
    supervises: {
      covers: "owner",
      supervisors: [
        {
          id: "acts",
          when: async () => true,
          then: async (tend, call) => {
            await scripted.run(tend, call)
            return { kind: "allow", reason: "watched", words: null }
          },
        },
      ],
      helpers: ["aide"],
    },
    ended: async () => {},
  })
  const keeper = defineTool({
    id: "keeper",
    settings: [],
    secrets: [],
    actions: { ended: { says: "What the last ended ended.", input: {}, onlyReads: true, call: async (tend) => done("ended", await tend.store.get("ended")) } },
    listens: [],
    publishes: {},
    base: false,
    supervises: null,
    ended: async (tend, tendy) => {
      const entries = tend.roster().entries
      const helpers = entries.filter((one) => one.helping !== null)
      const ended = await Promise.all(helpers.map(async (one) => (field(await tend.end(one.id, "its Tendy left"), "ended") as string | null) ?? "refused"))
      const plain = entries.find((one) => one.helping === null && one.parent !== null)!
      await tend.store.put("ended", { tendy, ended, kept: kindOf(await tend.end(plain.id, "its Tendy left")) })
    },
  })
  const helped = () => garden({ tools: [hours, keeper, watch], roles: [role("aide", []), role("planner", [...HOURS, "keeper.ended"])] })
  const asSupervisor = async (g: ReturnType<typeof helped>, tendy: Tend, script: (tend: Tend) => Promise<Answer>): Promise<Answer> => {
    const kept: { answer: Answer | null } = { answer: null }
    scripted.run = async (tend) => {
      kept.answer = await script(tend)
    }
    await tendy.call("hours.days", {})
    scripted.run = async () => {}
    if (kept.answer === null) throw new Error(`no supervisor over ${tendyOf(tendy)} was asked`)
    return kept.answer
  }

  test("a supervisor starts a helper its tool lists: it stands under the Tendy it judges, helping the tool, started by Tend's hand", async () => {
    const g = helped()
    const planner = g.wear("planner")
    const aide = field(await asSupervisor(g, planner, (tend) => tend.start("aide", "Help watch.", "inside")), "started") as TendyId
    expect(g.roster.roster().entries.find((one) => one.id === aide)).toMatchObject({ role: "aide", parent: tendyOf(planner), helping: "watch" })
    expect(g.record().starts.find((one) => one.tendy === aide)?.by).toEqual({ kind: "tend" })
  })

  test("a supervisor's start of a role its tool does not list is refused naming the list", async () => {
    const g = helped()
    const answer = await asSupervisor(g, g.wear("planner"), (tend) => tend.start("planner", "Plan.", "inside"))
    expect([kindOf(answer), why(answer)]).toEqual(["denied", "watch starts only the helpers its supervises lists, and planner is not one: it lists aide"])
  })

  test("a start kept under a key is the supervisor's for the judged Tendy: the same key for another Tendy starts another helper, under that Tendy", async () => {
    const g = helped()
    const lead = g.wear("planner")
    const below = await startedBy(lead, "planner", "Plan below.")
    const once = (tend: Tend): Promise<Answer> => tend.startOnce("for-one", "aide", "Help watch.", "inside")
    const underHome = g.wear("planner")
    const first = await asSupervisor(g, underHome, once)
    const underLead = await asSupervisor(g, g.tendOf(below), once)
    const again = await asSupervisor(g, underHome, once)
    expect(again).toEqual(first)
    expect(field(underLead, "started")).not.toEqual(field(first, "started"))
    const helpers = g.roster.roster().entries.filter((one) => one.helping !== null)
    expect(helpers.map((one) => one.parent).sort()).toEqual([tendyOf(underHome), below].sort())
  })

  test("a Tendy and the person are refused a helper's start in the same words, naming the supervisor that starts it", async () => {
    const g = helped()
    const words = "aide is a helper watch starts for the Tendies it supervises, so a Tendy or the person never starts it"
    const byTendy = await g.wear("planner").start("aide", "Help.", "inside")
    const byPerson = await g.press(g.home).startOnce("aide", "aide", "Help.", "inside")
    expect([byTendy, byPerson].map((answer) => [kindOf(answer), why(answer)])).toEqual([["denied", words], ["denied", words]])
  })

  test("a supervisor mails its own helper, and never another Tendy it supervises", async () => {
    const g = helped()
    const planner = g.wear("planner")
    const aide = field(await asSupervisor(g, planner, (tend) => tend.start("aide", "Help watch.", "inside")), "started") as TendyId
    const mailed = await asSupervisor(g, planner, (tend) => tend.mail(aide, "a check"))
    const refusedMail = await asSupervisor(g, planner, (tend) => tend.mail(tendyOf(planner), "a word"))
    expect([mailed, kindOf(refusedMail)]).toEqual([done("mailed", aide), "denied"])
  })

  test("a supervisor or a tool's ended ends a helper, and neither ends a Tendy that helps nobody", async () => {
    const g = helped()
    const planner = g.wear("planner")
    const first = field(await asSupervisor(g, planner, (tend) => tend.start("aide", "Help watch.", "inside")), "started") as TendyId
    const second = field(await asSupervisor(g, planner, (tend) => tend.startOnce("second", "aide", "Help watch again.", "inside")), "started") as TendyId
    const other = await startedBy(planner, "planner", "Plan.")
    const bySupervisor = await asSupervisor(g, planner, (tend) => tend.end(first, "done"))
    const otherBySupervisor = await asSupervisor(g, planner, (tend) => tend.end(other, "done"))
    await g.leave(other)
    expect([bySupervisor, kindOf(otherBySupervisor)]).toEqual([done("ended", first), "denied"])
    expect(await planner.call("keeper.ended", {})).toEqual(done("ended", { tendy: other, ended: [second], kept: "denied" }))
  })

  test("ending a Tendy first ends the helpers standing under it, the helper of a judged child among them", async () => {
    const g = helped()
    const planner = g.wear("planner")
    const lead = await startedBy(planner, "planner", "Lead.")
    const below = await startedBy(g.tendOf(lead), "planner", "Plan below.")
    const aide = field(await asSupervisor(g, g.tendOf(below), (tend) => tend.start("aide", "Help watch.", "inside")), "started") as TendyId
    expect(await g.tendOf(lead).end(below, "planned")).toEqual(done("ended", below))
    expect(await planner.end(lead, "led")).toEqual(done("ended", lead))
    expect(g.record().ends.map((one) => one.tendy)).toEqual([aide, below, lead])
  })
})

import { describe, expect, test } from "bun:test"

import { defineRole, defineTool, done, json, queued, type Answer, type Ask, type AskId, type CheckId, type Tend, type Json, type Role, type SessionId, type Tool } from "tend"
import { fixtureRole, fixtureTool, garden } from "tend/testing"
import { gardenOfSession, type GardenId } from "../../../protocol/src/index"
import { parseBranch, parseRefName, type Branch, type RefName } from "../../../world/src/index"
import { CallName, type MonitorId } from "../ids"
import { byCaller } from "../ports"

const why = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : "")
const kindOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind)
const field = (answer: Answer, name: string): Json => (answer.kind === "done" ? answer.done[name] ?? null : null)

const role = (id: string, tools: readonly string[], runs: "program" | "code"): Role =>
  defineRole({ id, runs, tools, rules: [], skills: [], settings: [], secrets: [], template: "agent", helpers: [] })

const hours = defineTool({
  id: "hours",
  settings: [{ id: "hours.week", label: "Working hours", default: { zone: "UTC", start: 9, end: 18 }, control: { kind: "json" } }],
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
    token: {
      says: "The calendar token, once given.",
      input: {},
      onlyReads: true,
      call: async (tend) => {
        const token = tend.setting("hours.token", json)
        return token.kind === "refused" ? token : done("token", token.value)
      },
    },
    checked: { says: "The allow this call runs under.", input: {}, onlyReads: true, call: async (tend) => done("checked", tend.checked()) },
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
      says: "Who let go of each session that left.",
      input: {},
      onlyReads: true,
      call: async (tend) => done("ended", await tend.store.get("ended")),
    },
  },
  ended: async (tend, session) => {
    await tend.store.put("ended", { session, who: tend.caller.who.kind, garden: tend.caller.garden, role: tend.caller.role })
  },
})

const HOURS = ["hours.week", "hours.token", "hours.checked", "hours.slow", "hours.late", "hours.ended", "safety.verdict"]

const planted = () =>
  garden({
    tools: [hours, fixtureTool],
    roles: [fixtureRole, role("planner", [...HOURS, "tally.add"], "program"), role("watcher", [], "code")],
  })

const askOf = (id: string, session: SessionId): Ask => ({
  id: id as AskId,
  from: { kind: "session", session },
  context: "Which week?",
  questions: [],
  wait: { kind: "blocks" },
  raisedAt: "2026-01-05T09:00:00Z",
  answerBy: "2026-01-05T10:00:00Z",
  field: { kind: "choice" },
})

const sessionOf = (tend: Tend): SessionId => {
  if (tend.caller.who.kind !== "session") throw new Error("the test wore no session")
  return tend.caller.who.session
}

const startedBy = async (tend: Tend, role: string, brief: string): Promise<SessionId> => field(await tend.start(role, brief), "started") as SessionId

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

  test("a call name outside the grammar is refused invalid", async () => {
    expect(kindOf(await planted().wear("planner").call("hours", {}))).toBe("invalid")
  })

  test("a call runs under no allow until the test says the gate allowed it", async () => {
    const g = planted()
    const tend = g.wear("planner")
    expect(await tend.call("hours.checked", {})).toEqual(done("checked", null))
    const words = { session: sessionOf(tend), quote: "yes, read my calendar" }
    g.allow("the person said so", { kind: "person" }, words)
    expect(await tend.call("hours.checked", {})).toEqual(done("checked", { reason: "the person said so", by: { kind: "person" }, words }))
    expect(tend.checked()).toBeNull()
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
    const tend = g.wear("counter")
    g.choose("tally.step", "three")
    const text = await tend.call("tally.add", { name: "cups" })
    expect(kindOf(text)).toBe("invalid")
    expect(why(text)).toContain("tally.step")
    expect(why(text)).not.toContain("three")
    g.choose("tally.step", [3])
    expect(why(await tend.call("tally.add", { name: "cups" }))).toContain("must be a non-negative integer")
    g.choose("tally.step", 3)
    expect(await tend.call("tally.add", { name: "cups" })).toEqual(done("count", 3))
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
    expect(() => g.choose("counter.greeting", 3)).toThrow("the setting counter.greeting is edited with a text field, which cannot write 3")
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
      ended: async () => {},
    })
    const g = garden({ tools: [stray], roles: [role("reader", ["stray.read"], "program")] })
    expect(why(await g.wear("reader").call("stray.read", {}))).toContain("nothing declares the setting stray.missing")
  })
})

describe("sessions", () => {
  test("leave takes a session off the roster and runs every tool's ended, in Tend's hand where it stood, over its tool's store", async () => {
    const g = planted()
    const lead = g.wear("counter")
    const session = await startedBy(lead, "counter", "Count the cups.")
    const worker = g.wearAs("counter", { kind: "session", session })
    await worker.call("tally.add", { name: "cups" })
    expect(await worker.call("tally.last", {})).toEqual(done("name", "cups"))
    await g.leave(session)
    expect(g.roster.roster().entries.map((entry) => entry.id)).not.toContain(session)
    expect(await worker.call("tally.last", {})).toEqual(done("name", null))
    expect(await g.wear("planner").call("hours.ended", {})).toEqual(done("ended", { session, who: "tend", garden: gardenOfSession(sessionOf(lead)), role: "counter" }))
  })

  test("a start joins the roster in its starter's own garden, under the session that started it, told its brief", async () => {
    const g = planted()
    const lead = g.wear("counter")
    const session = await startedBy(lead, "counter", "Count the cups.")
    const entry = g.roster.roster().entries.find((one) => one.id === session)
    expect(entry?.parent).toBe(sessionOf(lead))
    expect(entry?.garden).toBe(gardenOfSession(sessionOf(lead)))
    expect(await lead.told(session)).toEqual({ kind: "told", told: { brief: "Count the cups.", said: [] } })
  })

  test("startIn stands the start in the garden named; a helper works in its planter's garden", async () => {
    const g = planted()
    const lead = g.wear("counter")
    const helper = g.wearHelper("counter", sessionOf(lead))
    expect(helper.caller.garden).toBe(gardenOfSession(sessionOf(lead)))
    expect(helper.gardenWorked()).toBe(g.id)
    expect(lead.gardenWorked()).toBe(g.id)
    const session = field(await helper.startIn(helper.gardenWorked(), "counter", "Count the plates."), "started") as SessionId
    expect(g.roster.roster().entries.find((one) => one.id === session)?.garden).toBe(g.id)
  })

  test("a start made again under its key answers the session its first started and starts none; another brief under the key is refused", async () => {
    const g = planted()
    const lead = g.wear("counter")
    const first = await lead.startOnce("cups", "counter", "Count the cups.")
    expect(await lead.startOnce("cups", "counter", "Count the cups.")).toEqual(first)
    expect(g.record().starts).toHaveLength(1)
    expect(kindOf(await lead.startOnce("cups", "counter", "Count the plates."))).toBe("invalid")
  })

  test("a start of a role the garden lacks is refused unknown, naming the closest", async () => {
    const answer = await planted().wear("counter").start("countr", "Count.")
    expect(answer.kind === "refused" && answer.refusal.kind).toEqual({ kind: "unknown", closest: ["counter", "planner", "watcher"] })
  })

  test("only the hand that started a session ends it, and one that has ended is gone", async () => {
    const g = planted()
    const lead = g.wear("counter")
    const session = await startedBy(lead, "counter", "Count the cups.")
    expect(kindOf(await g.wear("counter").end(session, "not mine"))).toBe("denied")
    expect(await lead.end(session, "done counting")).toEqual(done("ended", session))
    expect(kindOf(await lead.end(session, "again"))).toBe("gone")
    expect(g.record().ends).toEqual([{ session, why: "done counting" }])
  })

  test("mail reaches a live session; one that ended is gone and one the roster never held is unknown", async () => {
    const g = planted()
    const lead = g.wear("counter")
    const session = await startedBy(lead, "counter", "Count the cups.")
    expect(await lead.mail(session, "how many?")).toEqual(done("mailed", session))
    await g.leave(session)
    expect(kindOf(await lead.mail(session, "still there?"))).toBe("gone")
    expect(kindOf(await lead.mail("s-404" as SessionId, "hello?"))).toBe("unknown")
    const told = await lead.told(session)
    expect(told.kind === "refused" && told.refusal.kind.kind).toBe("gone")
  })

  test("what a session was told includes each line the person typed there", async () => {
    const g = planted()
    const lead = g.wear("counter")
    const session = await startedBy(lead, "counter", "Count the cups.")
    g.words.say(session, { line: "count the saucers too", answered: null, at: "2026-01-05T09:00:00Z" })
    expect(await lead.told(session)).toEqual({ kind: "told", told: { brief: "Count the cups.", said: [{ line: "count the saucers too", answered: null, at: "2026-01-05T09:00:00Z" }] } })
  })
})

describe("hand-offs", () => {
  test("a hand-off to a role no one holds waits; once bound it reaches that session", async () => {
    const g = planted()
    const tend = g.wear("planner")
    const work = { title: "Count the cups", brief: "Use `tally.add`.", report: null }
    expect(await tend.handOff(g.id, "counting", work)).toEqual(queued("someone to hold the counting role in garden", "role"))
    const holder = g.bind(g.id, "counting", "counter")
    const handed = await tend.handOff(g.id, "counting", work)
    expect(handed.kind === "done" && handed.done).toEqual({ handedTo: "counting", reached: holder } as never)
    expect(g.record().handOffs).toEqual([{ by: tend.caller.who, garden: g.id, to: "counting" as never, work }])
  })

  test("a hand-off whose brief names a call its holder does not pick is refused", async () => {
    const g = planted()
    g.bind(g.id, "counting", "counter")
    const answer = await g.wear("planner").handOff(g.id, "counting", { title: "Read hours", brief: "Use `hours.week`.", report: null })
    expect(why(answer)).toBe("the brief names `hours.week`, which counter does not pick")
  })

  test("bind refuses a role that runs code: a role is held only by a session", () => {
    expect(() => planted().bind("garden" as GardenId, "watching", "watcher")).toThrow("watcher runs code and no program")
  })
})

describe("asks", () => {
  test("an ask is its asker's own, waits on the person, and only its raiser withdraws it", async () => {
    const g = planted()
    const tend = g.wear("planner")
    const other = g.wear("planner")
    expect(kindOf(await tend.ask(askOf("ask-1", sessionOf(other))))).toBe("denied")
    expect(await tend.ask(askOf("ask-1", sessionOf(tend)))).toEqual(queued("the person to answer", { kind: "ask", ask: "ask-1" as AskId }))
    expect(kindOf(await g.wearAs("planner", { kind: "tendy", tendy: "t-1" as never }).withdraw("ask-1" as AskId, "mine now"))).toBe("denied")
    expect(await tend.withdraw("ask-1" as AskId, "found it")).toEqual(done("withdrawn", "ask-1"))
    expect(kindOf(await tend.withdraw("ask-1" as AskId, "again"))).toBe("gone")
    expect(kindOf(await tend.withdraw("ask-9" as AskId, "never raised"))).toBe("unknown")
  })

  test("another session closes a session's ask that was answered elsewhere; an answered ask stays answered", async () => {
    const g = planted()
    const tend = g.wear("planner")
    await tend.ask(askOf("ask-1", sessionOf(tend)))
    const other = g.wear("planner")
    expect(await other.close("ask-1" as AskId, "answered in chat", "Mon to Fri")).toEqual(done("closed", "ask-1"))
    expect(g.record().closes).toEqual([{ ask: "ask-1" as AskId, why: "answered in chat", answeredElsewhere: "Mon to Fri" }])
    await tend.ask(askOf("ask-2", sessionOf(tend)))
    await g.emit(tend, { kind: "answered", answered: { ask: "ask-2" as AskId, by: "person", at: "2026-01-05T09:00:00Z", values: ["yes"], undoUntil: "2026-01-05T09:01:00Z" } })
    expect(kindOf(await tend.withdraw("ask-2" as AskId, "too late"))).toBe("gone")
  })
})

describe("monitors, draws and the repository", () => {
  test("a Tendy lists and removes only its own monitors", async () => {
    const g = planted()
    const tend = g.wear("planner")
    const spec = { when: { kind: "every", everyMs: 60_000 }, then: { kind: "wake", to: sessionOf(tend), body: "look again" } } as const
    const monitor = field(await tend.monitor(spec), "monitor") as MonitorId
    expect(tend.monitors()).toEqual([{ id: monitor, spec }])
    const other = g.wear("planner")
    expect(other.monitors()).toEqual([])
    const refusal = await other.unmonitor(monitor)
    expect(refusal.kind === "refused" && refusal.refusal.kind).toEqual({ kind: "unknown", closest: [] })
    expect(await tend.unmonitor(monitor)).toEqual(done("removed", monitor))
    expect(tend.monitors()).toEqual([])
  })

  test("draws, pages, replies, resolves, pushes and squashes are kept with the hand that made them", async () => {
    const g = planted()
    const tend = g.wear("planner")
    const view = { kind: "prose", markdown: "Nine to six." } as const
    expect(await tend.draw("main", view)).toEqual(done("drawn", "main"))
    expect(kindOf(await tend.draw("a region", view))).toBe("invalid")
    await tend.page("main", "plan", { kind: "markdown", markdown: "# Plan" })
    await tend.reply("t-1" as never, "done")
    await tend.resolve("t-1" as never)
    const to = parseRefName("refs/heads/counting") as RefName
    expect(await tend.push({ to, lease: null })).toEqual(done("pushed", to))
    const squashed = await tend.squash(parseBranch("main") as Branch, "Count the cups")
    expect(String(field(squashed, "squashed"))).toMatch(/^[0-9a-f]{40}$/)
    const record = g.record()
    expect([record.draws.length, record.pages.length, record.replies.length, record.resolves.length, record.pushes.length, record.squashes.length]).toEqual([1, 1, 1, 1, 1, 1])
    expect(record.pushes[0]?.by).toEqual(tend.caller.who)
  })
})

describe("verdicts", () => {
  test("a reviewer settles the check a judge event waits on, by its own hand, once", async () => {
    const g = planted()
    const reviewer = g.wear("planner")
    const check = "check-1" as CheckId
    const call = byCaller(check, reviewer.caller, { kind: "tool", call: CallName.spelled("tally.add"), input: { name: "cups" } }, "2026-01-05T09:00:00Z")
    expect(kindOf(await reviewer.verdict(check, { kind: "allow", reason: "counts only", words: null }))).toBe("unknown")
    await g.emit(reviewer, { kind: "judge", call })
    expect(kindOf(await g.wear("counter").verdict(check, { kind: "refuse", reason: "no" }))).toBe("denied")
    expect(await reviewer.verdict(check, { kind: "allow", reason: "counts only", words: null })).toEqual(done("settled", check))
    expect(kindOf(await reviewer.verdict(check, { kind: "refuse", reason: "changed my mind" }))).toBe("gone")
    expect(g.record().verdicts).toEqual([{ check, verdict: { kind: "allow", reason: "counts only", by: reviewer.caller.who, words: null } }])
  })
})

describe("the role book", () => {
  test("the garden lists each role and the JSON Schema each call's declared input shows an agent", () => {
    const g = planted()
    expect(g.roles()).toEqual(["counter", "planner", "watcher"] as never)
    expect(g.role("counter" as never)?.tools).toContain("tally.add" as never)
    expect(g.input(CallName.spelled("tally.add"))).toEqual({
      type: "object",
      additionalProperties: false,
      required: ["name"],
      properties: { name: { type: "string", description: "The count to add to." } },
    })
    expect(g.input(CallName.spelled("tally.nothing"))).toBeNull()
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

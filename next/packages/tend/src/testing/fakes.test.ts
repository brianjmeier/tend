import { describe, expect, test } from "bun:test"

import { done, type CheckId, type SessionId } from "tend"
import { fakeAdmit, fakeChecker, fakeJudge, fakeLookup, fakeMcpTools, fakeRoster, fakeVerbs, fakeWords } from "tend/testing"
import { GardenId, RoleId } from "../../../protocol/src/index"
import type { MachineId } from "../../../world/src/index"
import { CallName, MonitorId } from "../ids"
import { byCaller, type Caller, type RosterEntry, type Verdict } from "../ports"

const entry = (id: string, callsign: string): RosterEntry => ({
  id: id as SessionId,
  callsign,
  role: RoleId.spelled("builder"),
  garden: GardenId.spelled("garden"),
  host: "mac" as MachineId,
  worktree: null,
  state: { kind: "idle" },
  parent: null,
})

const caller: Caller = { who: { kind: "session", session: "s-1" as SessionId }, role: RoleId.spelled("builder"), garden: GardenId.spelled("garden") }
const call = CallName.spelled("hours.now")
const gated = (check: string) => byCaller(check as CheckId, caller, { kind: "tool", call, input: {} }, "2026-01-05T09:00:00Z")
const allow: Verdict = { kind: "allow", reason: "reads only", by: { kind: "tend" }, words: null }

describe("FakeRoster and FakeLookup", () => {
  test("a removed session is ended for its id and callsign, and the roster lists it no more", () => {
    const roster = fakeRoster([entry("s-1", "quiet fern")])
    const lookup = fakeLookup(roster)
    roster.remove("s-1" as SessionId)
    expect(lookup.ended("s-1")).toBe(true)
    expect(lookup.ended("quiet-fern")).toBe(true)
    expect(lookup.find("s-1")).toBeNull()
    expect(lookup.ended("s-2")).toBe(false)
    expect(lookup.asked()).toEqual(["s-1", "quiet-fern", "s-1", "s-2"])
  })

  test("a watcher sees the roster now and every change until its signal fires", () => {
    const roster = fakeRoster([])
    const seen: number[] = []
    const stop = new AbortController()
    roster.watch((now) => seen.push(now.entries.length), stop.signal)
    roster.put(entry("s-1", "quiet fern"))
    stop.abort()
    roster.put(entry("s-2", "busy moss"))
    expect(seen).toEqual([0, 1])
  })
})

describe("FakeWords", () => {
  test("each listed session is told what the person typed; an ended one is gone and any other unknown", async () => {
    const roster = fakeRoster([entry("s-1", "quiet fern"), entry("s-2", "busy moss")])
    const words = fakeWords(roster)
    words.say("s-1" as SessionId, { line: "count the cups", answered: null, at: "2026-01-05T09:00:00Z" })
    expect(await words.told("s-1" as SessionId)).toEqual({ kind: "told", told: { brief: null, said: [{ line: "count the cups", answered: null, at: "2026-01-05T09:00:00Z" }] } })
    roster.remove("s-2" as SessionId)
    const gone = await words.told("s-2" as SessionId)
    expect(gone.kind === "refused" && gone.refusal.kind.kind).toBe("gone")
    const unknown = await words.told("s-9" as SessionId)
    expect(unknown.kind === "refused" && unknown.refusal.kind).toEqual({ kind: "unknown", closest: ["s-1"] })
  })
})

describe("FakeAdmit", () => {
  test("it admits a hand as the role it wears now, and refuses a call it was told to", () => {
    const admit = fakeAdmit()
    const now: Caller = { ...caller, role: RoleId.spelled("reviewer") }
    admit.wears(now)
    expect(admit.admit({ caller, call, input: {} })).toEqual({ kind: "admitted", admitted: { caller: now } })
    admit.refuse(call, { kind: { kind: "denied" }, why: "not today" })
    expect(admit.admit({ caller, call, input: {} }).kind).toBe("refused")
    expect(admit.asked()).toHaveLength(2)
  })
})

describe("FakeJudge and FakeChecker", () => {
  test("answering answers at once, held once the test answers its check, and silent never", async () => {
    expect(await fakeJudge.answering({ kind: "verdict", verdict: allow }).judge(gated("c-1"))).toEqual({ kind: "verdict", verdict: allow })
    const held = fakeChecker.held()
    const waiting = held.check(gated("c-2"))
    expect(held.answer("c-9" as CheckId, allow)).toBe(false)
    expect(held.answer("c-2" as CheckId, allow)).toBe(true)
    expect(await waiting).toEqual(allow)
    const silent = fakeChecker.silent()
    const never = await Promise.race([silent.check(gated("c-3")).then(() => "answered"), Promise.resolve("waiting")])
    expect(never).toBe("waiting")
    expect(silent.asked().map((asked) => asked.check)).toEqual(["c-3"] as CheckId[])
  })

  test("a judge gives its late verdict only on a check it was asked", async () => {
    const judge = fakeJudge.late(allow)
    void judge.judge(gated("c-1"))
    expect(await judge.late("c-1" as CheckId)).toEqual(allow)
    expect(await judge.late("c-2" as CheckId)).toBeNull()
  })
})

describe("FakeMcpTools", () => {
  test("it lists one listing, answers each call as told, and keeps every call and repeat", async () => {
    const tools = fakeMcpTools({ tools: [{ call, input: { type: "object", additionalProperties: false, required: [], properties: {} } }] })
    expect((await tools.call("s-1" as SessionId, call, {})).kind).toBe("refused")
    tools.answer(call, done("working", true))
    const repeat = { monitor: MonitorId.spelled("m-1"), allowed: "abc" as never }
    expect(await tools.check("s-1" as SessionId, repeat, call, {})).toEqual(done("working", true))
    const missing = await tools.call("s-1" as SessionId, CallName.spelled("hours.then"), {})
    expect(missing.kind === "refused" && missing.refusal.kind).toEqual({ kind: "unknown", closest: ["hours.now"] })
    expect(tools.list("s-1" as SessionId).tools).toHaveLength(1)
    expect([tools.listed().length, tools.called().length, tools.repeated().length]).toEqual([1, 3, 1])
  })
})

describe("FakeVerbs", () => {
  test("it answers every verb one way, keeping each with its caller, and lists the monitors a hand was given", async () => {
    const verbs = fakeVerbs.answering(done("ok", true))
    expect(await verbs.act(caller, { kind: "mail", to: "s-2" as SessionId, body: "hello" })).toEqual(done("ok", true))
    expect(verbs.asked()).toEqual([{ caller, verb: { kind: "mail", to: "s-2" as SessionId, body: "hello" } }])
    const spec = { when: { kind: "every", everyMs: 1_000 }, then: { kind: "wake", to: "s-1" as SessionId, body: "look" } } as const
    verbs.lists(caller.who, [{ id: MonitorId.spelled("m-1"), spec }])
    expect(verbs.monitors(caller)).toHaveLength(1)
    expect(verbs.monitors({ ...caller, who: { kind: "tend" } })).toEqual([])
  })
})

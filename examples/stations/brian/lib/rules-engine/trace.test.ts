import { expect, test } from "bun:test"
import { trace } from "./trace"

const deepFreeze = <T>(value: T): T => {
  if (typeof value === "object" && value !== null) { Object.values(value).forEach(deepFreeze); Object.freeze(value) }
  return value
}

type Pr = { gh: { isDraft: boolean; isMerged: boolean; threads: { id: string; resolved: boolean }[]; at: Date }; memory: { sessions: Record<string, { running: boolean }> }; parent: Pr | null }
const pr = (): Pr => deepFreeze({
  gh: { isDraft: false, isMerged: false, threads: [{ id: "a", resolved: true }, { id: "b", resolved: false }], at: new Date(0) },
  memory: { sessions: { fix: { running: true } } },
  parent: null,
})
const paths = (reads: { path: string }[]) => reads.map((read) => read.path)

test("a traced rule returns what the native rule returns, over frozen subjects", () => {
  const rules: ((p: Pr, me: string) => unknown)[] = [
    (p) => !p.gh.isMerged && !p.gh.isDraft,
    (p) => p.gh.threads.filter((t) => !t.resolved).map((t) => t.id),
    (p) => Object.keys(p.memory.sessions).length,
    (p) => Object.values(p.memory.sessions).some((s) => s.running),
    (p) => Object.hasOwn(p.memory.sessions, "fix") && "review" in p.memory.sessions,
    (p) => JSON.stringify(p.gh.threads),
    (p) => ({ ...p.gh }).isDraft,
    (p) => p.gh.at.getTime(),
    (p) => Array.isArray(p.gh.threads) && p.gh.threads === p.gh.threads && p.gh === p.gh,
    (p, me) => `${me}:${p.parent?.gh.isDraft ?? "none"}`,
  ]
  for (const rule of rules) expect(trace(rule, pr(), "me").result).toEqual(rule(pr(), "me"))
})

test("reads record leaves, structure and the second argument, and stop at values the tracer cannot see into", () => {
  expect(paths(trace((p: Pr) => !p.gh.isMerged && !p.gh.isDraft, pr(), "me").reads)).toEqual(["gh.isDraft", "gh.isMerged"])
  expect(paths(trace((p: Pr) => p.gh.isMerged && p.gh.isDraft, pr(), "me").reads)).toEqual(["gh.isMerged"])
  expect(paths(trace((p: Pr) => Object.hasOwn(p.memory.sessions, "review"), pr(), "me").reads)).toEqual(["memory.sessions.review"])
  expect(paths(trace((p: Pr) => Object.keys(p.memory.sessions).length > 0, pr(), "me").reads)).toEqual(["memory.sessions"])
  expect(paths(trace((p: Pr) => p.gh.threads.some((t) => !t.resolved), pr(), "me").reads)).toEqual(["gh.threads", "gh.threads.0", "gh.threads.0.resolved", "gh.threads.1", "gh.threads.1.resolved"])
  expect(paths(trace((p: Pr) => p.gh.at.getTime() === 0, pr(), "me").reads)).toEqual(["gh.at"])
  expect(paths(trace((p: Pr, me: string) => me === "me" && p.parent === null, pr(), "me").reads)).toEqual(["input", "parent"])
})

test("a rule that writes to what it reads is refused", () => {
  expect(() => trace((p: Pr) => { (p.gh as { isDraft: boolean }).isDraft = true; return true }, pr(), "me")).toThrow("A rule wrote to gh")
})

test("aliases keep their identity and record both access paths", () => {
  const shared = Object.freeze({ ready: true })
  const subject = Object.freeze({ first: shared, second: shared })
  const traced = trace((s: typeof subject) => s.first === s.second && s.second.ready, subject, "me")
  expect(traced.result).toBe(true)
  expect(paths(traced.reads)).toContain("second")
})

test.each([
  (s: Pr) => { delete (s.gh as Partial<Pr["gh"]>).isDraft },
  (s: Pr) => { Object.defineProperty(s.gh, "isDraft", { value: true }) },
  (s: Pr) => { Object.setPrototypeOf(s.gh, null) },
  (s: Pr) => { Object.preventExtensions(s.gh) },
  (s: Pr) => { s.gh.threads.push({ id: "c", resolved: false }) },
])("all subject mutations are refused", (mutate) => {
  const subject = pr()
  expect(() => trace(mutate, subject, "me")).toThrow("A rule wrote to gh")
  expect(subject.gh.threads.length).toBe(2)
  expect(subject.gh.isDraft).toBe(false)
})

test("object input reads carry their input root", () => {
  const input = Object.freeze({ login: "me" })
  expect(trace((s: Pr, i: typeof input) => i.login === "me" && s.parent === null, pr(), input)).toEqual({
    result: true,
    reads: [{ path: "input.login", kind: "value", value: "me" }, { path: "parent", kind: "value", value: null }],
  })
})

test("reflection preserves frozen descriptors without invoking accessors", () => {
  const subject = Object.freeze({ get ready(): boolean { throw new Error("getter invoked") }, list: Object.freeze([1]) })
  const predicate = (s: typeof subject) => "ready" in s && Object.hasOwn(s, "ready") && !Object.getOwnPropertyDescriptor(s, "ready")!.configurable && !Object.getOwnPropertyDescriptor(s.list, "length")!.writable
  expect(trace(predicate, subject, "me").result).toBe(predicate(subject))
})

test("symbol children retain identity and refuse writes", () => {
  const key = Symbol("child")
  const child = { ready: true }
  const subject = { [key]: child }
  expect(trace((s: typeof subject) => s[key] === s[key], subject, "me").result).toBe(true)
  expect(() => trace((s: typeof subject) => { s[key].ready = false }, subject, "me")).toThrow("A rule wrote to")
  expect(child.ready).toBe(true)
})


test("array length reads describe the list, including an empty list", () => {
  for (const list of [[], ["work"]]) {
    expect(trace((s: { list: string[] }) => s.list.length, { list }, null)).toEqual({
      result: list.length,
      reads: [{ path: "list", kind: "list", length: list.length }],
    })
  }
})

test("self-returning accessors preserve subject identity", () => {
  const subject = { get self() { return this }, ready: true }
  expect(trace((s: typeof subject) => s.self === s && s.self.ready, subject, null).result).toBe(true)
})

test("reflection preserves frozen, sealed and non-extensible subjects", () => {
  const subjects = [Object.freeze({ nested: Object.freeze({ ready: true }) }), Object.seal({ nested: { ready: true } }), Object.preventExtensions({ nested: { ready: true } })]
  for (const subject of subjects) {
    const predicate = (s: typeof subject) => [Object.isFrozen(s), Object.isSealed(s), Object.isExtensible(s), Object.keys(s), s.nested.ready]
    expect(trace(predicate, subject, null).result).toEqual(predicate(subject))
  }
})

test("function-valued own properties are recorded", () => {
  const subject = { ready: () => true }
  expect(trace((s: typeof subject) => s.ready(), subject, null).reads).toEqual([
    { path: "ready", kind: "value", value: String(subject.ready) },
  ])
})

test("opaque Date and Map leaves allow reads and refuse mutations", () => {
  const subject = { at: new Date(0), entries: new Map([["ready", true]]) }
  expect(trace((s: typeof subject) => s.at.getTime() === 0 && s.entries.get("ready") === true, subject, null).result).toBe(true)
  expect(() => trace((s: typeof subject) => s.at.setTime(1), subject, null)).toThrow("A rule wrote to at")
  expect(() => trace((s: typeof subject) => s.entries.set("ready", false), subject, null)).toThrow("A rule wrote to entries")
  expect(subject.at.getTime()).toBe(0)
  expect(subject.entries.get("ready")).toBe(true)
})


test("opaque collections protect returned objects, iteration and callbacks", () => {
  const item = { ready: true }
  const subject = { entries: new Map([["work", item]]) }
  const predicate = (s: typeof subject) => [...s.entries.values()].every(value => value.ready) && s.entries.get("work") === [...s.entries][0]![1]
  expect(trace(predicate, subject, null).result).toBe(predicate(subject))
  expect(trace(predicate, subject, null).reads).toEqual([{ path: "entries", kind: "value", value: "[object Map]" }])
  expect(() => trace((s: typeof subject) => { s.entries.get("work")!.ready = false }, subject, null)).toThrow("A rule wrote to entries")
  expect(() => trace((s: typeof subject) => { for (const value of s.entries.values()) value.ready = false }, subject, null)).toThrow("A rule wrote to entries")
  expect(() => trace((s: typeof subject) => s.entries.forEach((_value, _key, map) => map.clear()), subject, null)).toThrow("A rule wrote to entries")
  expect(item.ready).toBe(true)
  expect(subject.entries.size).toBe(1)
})

test("overridden opaque methods cannot mutate the subject", () => {
  class Clock extends Date {
    changed = false
    getTime() { this.changed = true; return 0 }
  }
  const subject = { at: new Clock(0) }
  expect(() => trace((s: typeof subject) => s.at.getTime(), subject, null)).toThrow("A rule wrote to at")
  expect(subject.at.changed).toBe(false)
})


test("function-valued facts retain identity and refuse property writes", () => {
  const ready = Object.assign(() => true, { enabled: true })
  const subject = { ready, alias: ready }
  expect(trace((s: typeof subject) => s.ready === s.alias && s.ready(), subject, null).result).toBe(true)
  expect(() => trace((s: typeof subject) => { s.ready.enabled = false }, subject, null)).toThrow("A rule wrote to ready")
  expect(ready.enabled).toBe(true)
})


test("opaque methods preserve identity and protected collection keys", () => {
  const key = { id: "work" }
  const subject = { key, entries: new Map([[key, true]]), at: new Date(0), other: new Map() }
  const predicate = (s: typeof subject) => s.entries.get(s.key) === true && s.entries.get === s.entries.get && s.entries.get === s.other.get && s.at.getTime === s.at.getTime
  expect(trace(predicate, subject, null).result).toBe(predicate(subject))
})

test("Date conversions do not give overridden methods an unprotected receiver", () => {
  class Clock extends Date {
    changed = false
    valueOf() { this.changed = true; return 0 }
  }
  const subject = { at: new Clock(0) }
  expect(() => trace((s: typeof subject) => s.at.toJSON(), subject, null)).toThrow("A rule wrote to at")
  expect(subject.at.changed).toBe(false)
})


test("overridden collection size getters receive a protected subject", () => {
  class Entries extends Map<string, boolean> {
    changed = false
    get size() { this.changed = true; return super.size }
  }
  const subject = { entries: new Entries([["work", true]]) }
  expect(() => trace((s: typeof subject) => s.entries.size, subject, null)).toThrow("A rule wrote to entries")
  expect(subject.entries.changed).toBe(false)
})


test("opaque evidence does not call authored conversion methods", () => {
  class Clock extends Date {
    changed = false
    toString() { this.changed = true; return "clock" }
  }
  const subject = { at: new Clock(0) }
  expect(trace((s: typeof subject) => s.at.getTime(), subject, null).result).toBe(0)
  expect(subject.at.changed).toBe(false)
})

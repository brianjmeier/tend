import { describe, expect, test } from "bun:test"

import { GARDENER, RoleId, TendyId, type Json, type RoleInfo } from "../../../../packages/protocol/src/index"
import { fakeTurnEvents } from "../../../../packages/programs/src/fake"
import { fakeRepo } from "../../../../packages/repo/src/fake"
import { admission } from "../../../../packages/tend/src/admission"
import { done, refused } from "../../../../packages/tend/src/answers"
import { defineRole, defineTool, type Role, type Tool } from "../../../../packages/tend/src/declare"
import { actionOf, toolOf } from "../../../../packages/tend/src/ids"
import type { Caller, MadeBy, RosterEntry } from "../../../../packages/tend/src/ports"
import { TOOL_DEADLINE_MS, type Tend } from "../../../../packages/tend/src/tend"
import { contract, type Bench } from "../../../../packages/tend/src/testing/index"
import { fakeLookup, fakeRoster, type FakeRoster } from "../../../../packages/tend/src/testing/fakes"
import { FAKE_START, fakeWorld, type FakeWorld } from "../../../../packages/world/src/fake"
import { localMachine } from "../../../../packages/world/src/index"
import gardener from "../../../../tests/acceptance/code/roles/gardener"
import pantry from "../../../../tests/acceptance/code/tools/pantry"
import type { Registry } from "../registry/index"
import { runtime, type Runtime } from "../runtime/index"
import { roleBookOf } from "../runtime/ports"
import { openWriter, type Writer } from "../state/index"
import { listeners, type Listeners } from "./index"

const HOME = TendyId.spelled("t-home")
const STOCKER = TendyId.spelled("t-stocker")
const DIR = "/bench/state"
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const STEP = 100

const entry = (id: TendyId, role: string, parent: TendyId | null): RosterEntry => ({ id, name: id, role: RoleId.spelled(role), parent, machine: localMachine(), worktree: null, state: { kind: "idle" }, helping: null })

const registryOf = (tools: readonly Tool[], roles: readonly Role[]): Registry => {
  const byTool = new Map(tools.map((tool) => [tool.id, tool]))
  const byRole = new Map(roles.map((role) => [role.id, role]))
  return {
    role: (id) => byRole.get(id) ?? null,
    roles: () => roles.map((role, slot): RoleInfo => ({ id: role.id, name: role.id, slot, base: true, pickable: true })),
    tool: (id) => byTool.get(id) ?? null,
    action: (call) => byTool.get(toolOf(call))?.actions[actionOf(call)] ?? null,
    listing: () => [],
  }
}

const picking = (id: string, tools: readonly string[]): Role =>
  defineRole({ id, tools, listens: [], supervises: [], skills: [], settings: [], secrets: [], template: "blank", helpers: [], supervisedBy: [], worksIn: { kind: "folder" } })

type Gate = { readonly wait: Promise<void>; open(): void }

const gate = (): Gate => {
  const held = Promise.withResolvers<void>()
  return { wait: held.promise, open: () => held.resolve() }
}

type Tally = {
  readonly looks: string[]
  readonly hands: { readonly caller: Caller; readonly madeBy: MadeBy }[]
  answer: () => Promise<Json>
  then: (tend: Tend) => Promise<void>
  read: (tend: Tend) => Promise<Json>
}

const tally = (version: string, t: Tally, listener: string): Tool =>
  defineTool({
    id: "tally",
    settings: [],
    secrets: [],
    actions: { count: { says: "The count so far.", input: {}, onlyReads: true, call: async (tend) => done("count", (await tend.store.get("n")) ?? 0) } },
    listens: [
      {
        id: listener,
        every: MINUTE,
        when: async (tend: Tend) => {
          t.looks.push(version)
          t.hands.push({ caller: tend.caller, madeBy: tend.madeBy })
          return t.answer()
        },
        then: async (tend: Tend) => {
          await t.then(tend)
          await tend.store.update("n", (now) => (typeof now === "number" ? now : 0) + 1)
          return { kind: "settled" }
        },
      },
    ],
    publishes: { count: { shape: "list", every: MINUTE, read: (tend) => t.read(tend) } },
    ended: async () => {},
  })

const tallied = (): Tally => ({
  looks: [],
  hands: [],
  answer: async () => true,
  then: async () => {},
  read: async (tend) => ({ n: (await tend.store.get("n")) ?? 0 }),
})

type Daemon = {
  readonly fake: FakeWorld
  readonly roster: FakeRoster
  readonly calls: Runtime
  readonly schedule: Listeners
  readonly writer: Writer
  readonly reports: string[]
  touches(): number
  failNextWrite(): void
  use(code: Registry): void
  stop(): Promise<void>
}

const settle = async (): Promise<void> => {
  for (let flush = 0; flush < 200; flush += 1) await Promise.resolve()
}

const startOn = async (fake: FakeWorld, roster: FakeRoster, first: Registry): Promise<Daemon> => {
  const opened = await openWriter(fake.world, DIR, "the listeners bench", [])
  if (opened.kind !== "opened") throw new Error(`the bench state did not open: ${opened.kind}`)
  let code = first
  const reports: string[] = []
  let touches = 0
  let failing = false
  const writer: Writer = {
    ...opened.writer,
    commit: async (change) => {
      if (!failing) return opened.writer.commit(change)
      failing = false
      throw new Error("the disk is full")
    },
  }
  const report = (what: string, error: unknown): void => {
    reports.push(`${what}: ${error instanceof Error ? error.message : String(error)}`)
  }
  const calls = runtime({
    world: fake.world,
    machine: localMachine(),
    registry: () => code,
    lookup: fakeLookup(roster),
    picks: () => new Map(),
    admit: admission(roster.roster, () => roleBookOf(code)),
    turns: fakeTurnEvents(),
    safety: () => "yolo",
    writer: opened.writer,
    repo: fakeRepo(),
    report,
    start: async () => done("started", "t-none"),
    end: async (_by, tendy) => done("ended", tendy),
    setting: () => null,
    mail: async (_from, to) => done("mailed", to),
    told: async () => ({ kind: "told", told: { brief: null, said: [] } }),
    ask: async () => done("asked", null),
    withdraw: async () => done("withdrawn", null),
    close: async () => done("closed", null),
    draw: async () => refused("unreachable", "no board is filled in this test"),
    page: async () => refused("unreachable", "no board is filled in this test"),
  })
  const schedule = listeners({
    world: fake.world,
    home: HOME,
    registry: () => code,
    hand: calls.toolHand,
    writer,
    report,
    touched: () => {
      touches += 1
    },
  })
  await settle()
  return {
    fake,
    roster,
    calls,
    schedule,
    writer: opened.writer,
    reports,
    touches: () => touches,
    failNextWrite: () => {
      failing = true
    },
    use: (next) => {
      code = next
      schedule.reload()
    },
    stop: async () => {
      schedule.stop()
      await calls.stop()
      await opened.writer.close()
    },
  }
}

const daemonOf = (code: Registry): Promise<Daemon> => startOn(fakeWorld(FAKE_START), fakeRoster([entry(HOME, GARDENER, null), entry(STOCKER, "stocker", HOME)]), code)

const stepped = async (d: Daemon, ms: number): Promise<void> => {
  for (let gone = 0; gone < ms; gone += STEP) {
    d.fake.clock.advance(Math.min(STEP, ms - gone))
    await settle()
  }
}

const jumped = async (d: Daemon, ms: number): Promise<void> => {
  d.fake.clock.advance(ms)
  await settle()
}

const valueOf = (d: Daemon, name: string): Json => d.schedule.published().find((one) => one.name === name)?.value ?? null

const countOf = async (d: Daemon): Promise<Json> => {
  const answer = await d.calls.call(STOCKER, "tally.count", {}, null)
  return answer.kind === "done" ? answer.done.count ?? null : null
}

const tallyCode = (t: Tally, listener = "look"): Registry => registryOf([tally("v1", t, listener)], [picking(GARDENER, []), picking("stocker", ["tally.count"])])

describe("a tool's listeners and published values, on the daemon's schedule", () => {
  test("the Gardener picks pantry.take, so pantry restocks a jar each hour and its stocked list follows within a minute", async () => {
    const d = await daemonOf(registryOf([pantry], [gardener]))
    const jars = (): number => {
      const value = valueOf(d, "pantry.stocked") as { readonly items: readonly unknown[] } | null
      return value === null ? -1 : value.items.length
    }
    expect(jars()).toBe(0)
    await jumped(d, HOUR)
    await stepped(d, MINUTE)
    expect(jars()).toBe(1)
    await jumped(d, HOUR)
    await stepped(d, MINUTE)
    expect(jars()).toBe(2)
    expect(d.reports).toEqual([])
    await d.stop()
  })

  test("a tool no loaded role picks neither looks nor publishes, and a pick of a tool that is not loaded is passed over", async () => {
    const t = tallied()
    const d = await daemonOf(registryOf([tally("v1", t, "look")], [picking(GARDENER, ["ghost.haunt"]), picking("stocker", [])]))
    await stepped(d, 3 * MINUTE)
    expect([t.looks, d.schedule.published(), d.reports]).toEqual([[], [], []])
    await d.stop()
  })

  test("a listener runs once per due time, in Tend's tool hand standing in Home, made by the listener, over the tool's own store", async () => {
    const t = tallied()
    const code = registryOf([tally("v1", t, "look")], [picking(GARDENER, ["tally.count"]), picking("stocker", ["tally.count"])])
    const d = await daemonOf(code)
    await stepped(d, MINUTE - STEP)
    expect(t.looks).toEqual([])
    await stepped(d, 2 * MINUTE + STEP)
    expect(t.looks).toEqual(["v1", "v1", "v1"])
    expect(t.hands.every((hand) => JSON.stringify(hand) === JSON.stringify(t.hands[0]))).toBe(true)
    expect(t.hands[0]).toEqual({ caller: { kind: "tool", who: { kind: "tend" }, role: null, garden: HOME }, madeBy: { kind: "listener", listener: "look" as never } })
    expect(await countOf(d)).toBe(3)
    await d.stop()
  })

  test("then runs only on a look whose when answers something", async () => {
    const t = tallied()
    let answers: readonly Json[] = [1, null, false, 2]
    t.answer = async () => {
      const [first, ...rest] = answers
      answers = rest
      return first ?? null
    }
    const d = await daemonOf(tallyCode(t))
    await stepped(d, 4 * MINUTE)
    expect([t.looks.length, await countOf(d)]).toEqual([4, 2])
    await d.stop()
  })

  test("a look that falls due while the last then still runs is skipped, and when is not asked", async () => {
    const t = tallied()
    const slow = gate()
    t.then = () => slow.wait
    const d = await daemonOf(tallyCode(t))
    await stepped(d, 3 * MINUTE)
    expect(t.looks).toHaveLength(1)
    slow.open()
    await settle()
    await stepped(d, MINUTE)
    expect([t.looks.length, await countOf(d)]).toEqual([2, 2])
    await d.stop()
  })

  test("periods missed by a jump of the clock are skipped: one look when the due time is reached, one more at once, then the schedule goes on after now", async () => {
    const t = tallied()
    const d = await daemonOf(tallyCode(t))
    await jumped(d, 10 * MINUTE)
    expect(t.looks).toHaveLength(1)
    await jumped(d, 0)
    expect(t.looks).toHaveLength(2)
    await jumped(d, MINUTE - 1)
    expect(t.looks).toHaveLength(2)
    await jumped(d, 1)
    expect(t.looks).toHaveLength(3)
    await d.stop()
  })

  test("a listener keeps its timing across a stop and a start: its last look is on the state document", async () => {
    const t = tallied()
    const fake = fakeWorld(FAKE_START)
    const roster = fakeRoster([entry(HOME, GARDENER, null), entry(STOCKER, "stocker", HOME)])
    const first = await startOn(fake, roster, tallyCode(t))
    await stepped(first, MINUTE + 30_000)
    expect(t.looks).toHaveLength(1)
    await first.stop()
    fake.clock.advance(20_000)
    const second = await startOn(fake, roster, tallyCode(t))
    await stepped(second, 10_000 - STEP)
    expect(t.looks).toHaveLength(1)
    await stepped(second, STEP)
    expect(t.looks).toHaveLength(2)
    expect(await countOf(second)).toBe(2)
    await second.stop()
  })

  test("a listener that has not looked yet keeps its first due time across a stop and a start", async () => {
    const t = tallied()
    const fake = fakeWorld(FAKE_START)
    const roster = fakeRoster([entry(HOME, GARDENER, null), entry(STOCKER, "stocker", HOME)])
    const first = await startOn(fake, roster, tallyCode(t))
    await stepped(first, 40_000)
    await first.stop()
    const second = await startOn(fake, roster, tallyCode(t))
    await stepped(second, 20_000 - STEP)
    expect(t.looks).toHaveLength(0)
    await stepped(second, STEP)
    expect(t.looks).toHaveLength(1)
    await second.stop()
  })

  test("a look the state document cannot take is reported with the tool and the listener, and the listener looks again at its next due time", async () => {
    const t = tallied()
    const d = await daemonOf(tallyCode(t))
    d.failNextWrite()
    await stepped(d, MINUTE)
    expect(t.looks).toHaveLength(0)
    expect(d.reports).toEqual(["the listener tally.look did not look: the disk is full"])
    await stepped(d, MINUTE)
    expect(t.looks).toHaveLength(1)
    await d.stop()
  })

  test("a reload runs the new code at the listener's next look, on its old timing; a listener no longer declared, and a tool no role picks any more, go quiet", async () => {
    const t = tallied()
    const d = await daemonOf(tallyCode(t))
    await stepped(d, MINUTE + 30_000)
    d.use(registryOf([tally("v2", t, "look")], [picking(GARDENER, []), picking("stocker", ["tally.count"])]))
    await stepped(d, 30_000)
    expect(t.looks).toEqual(["v1", "v2"])
    d.use(tallyCode(t, "glance"))
    await stepped(d, MINUTE)
    expect(t.looks).toEqual(["v1", "v2", "v1"])
    expect(t.hands.at(-1)?.madeBy).toEqual({ kind: "listener", listener: "glance" as never })
    const before = d.touches()
    d.use(registryOf([tally("v3", t, "glance")], [picking(GARDENER, []), picking("stocker", [])]))
    await settle()
    expect([d.schedule.published(), d.touches()]).toEqual([[], before + 1])
    await stepped(d, 3 * MINUTE)
    expect(t.looks).toEqual(["v1", "v2", "v1"])
    await d.stop()
  })

  test("a reload before a listener's first look does not put that look off", async () => {
    const t = tallied()
    const d = await daemonOf(tallyCode(t))
    await stepped(d, 30_000)
    d.use(tallyCode(t))
    await stepped(d, 30_000)
    expect(t.looks).toHaveLength(1)
    await d.stop()
  })

  test("a look still running when its listener goes quiet arms nothing after it and reports nothing", async () => {
    const t = tallied()
    const slow = gate()
    t.answer = async () => {
      await slow.wait
      return null
    }
    t.read = async () => ({ n: 0 })
    const d = await daemonOf(tallyCode(t))
    await stepped(d, MINUTE)
    d.use(registryOf([tally("v1", t, "look")], [picking(GARDENER, []), picking("stocker", [])]))
    slow.open()
    await settle()
    expect([d.fake.clock.pending(), d.reports]).toEqual([[], []])
    await d.stop()
  })

  test("a then that throws is reported with the tool and the listener, and the listener looks again at its next due time", async () => {
    const t = tallied()
    t.then = async () => {
      throw new Error("the jar broke")
    }
    const d = await daemonOf(tallyCode(t))
    await stepped(d, 2 * MINUTE)
    expect(t.looks).toHaveLength(2)
    expect(d.reports).toEqual(["the listener tally.look crashed: tally.look crashed: the jar broke", "the listener tally.look crashed: tally.look crashed: the jar broke"])
    await d.stop()
  })

  test("a when that throws, and one that runs past the tool deadline, are reported and the listener looks again", async () => {
    const t = tallied()
    let looks = 0
    t.answer = async () => {
      looks += 1
      if (looks === 1) throw new Error("no shelf")
      if (looks === 2) await new Promise(() => {})
      return null
    }
    const d = await daemonOf(tallyCode(t))
    await stepped(d, 2 * MINUTE)
    await jumped(d, TOOL_DEADLINE_MS)
    await jumped(d, 0)
    expect(t.looks).toHaveLength(3)
    expect(d.reports).toEqual([
      "the listener tally.look crashed: tally.look crashed while it looked: no shelf",
      `the listener tally.look did not answer when it looked, so nothing ran: tally.look ran past its ${TOOL_DEADLINE_MS / 1000} s deadline`,
    ])
    await d.stop()
  })

  test("a published value is read at start, after a reload and on its schedule; only a change moves the pulse", async () => {
    const t = tallied()
    const d = await daemonOf(tallyCode(t))
    t.answer = async () => null
    expect(valueOf(d, "tally.count")).toEqual({ n: 0 })
    const started = d.touches()
    expect(started).toBe(1)
    await stepped(d, MINUTE)
    expect(d.touches()).toBe(started)
    await d.calls.call(STOCKER, "tally.count", {}, null)
    t.read = async () => ({ n: 5 })
    await stepped(d, MINUTE)
    expect([valueOf(d, "tally.count"), d.touches()]).toEqual([{ n: 5 }, started + 1])
    t.read = async () => ({ n: 6 })
    d.use(tallyCode(t))
    await settle()
    expect([valueOf(d, "tally.count"), d.touches()]).toEqual([{ n: 6 }, started + 2])
    expect(d.schedule.published()[0]?.at).toBe(new Date(FAKE_START + 2 * MINUTE).toISOString())
    await d.stop()
  })

  test("a read that throws or runs past its deadline keeps the last value and is reported", async () => {
    const t = tallied()
    t.answer = async () => null
    const d = await daemonOf(tallyCode(t))
    t.read = async () => {
      throw new Error("the shelf is locked")
    }
    await stepped(d, MINUTE)
    t.read = () => new Promise(() => {})
    await stepped(d, MINUTE)
    await jumped(d, TOOL_DEADLINE_MS)
    expect(valueOf(d, "tally.count")).toEqual({ n: 0 })
    expect(d.reports).toEqual([
      "tally.count could not be read, so its last value is kept: the shelf is locked",
      `tally.count was not read in time, so its last value is kept: tally.count ran past its ${TOOL_DEADLINE_MS / 1000} s deadline`,
    ])
    t.read = async () => ({ n: 9 })
    await jumped(d, 0)
    expect(valueOf(d, "tally.count")).toEqual({ n: 9 })
    await d.stop()
  })

  test("a read still running when its tool goes quiet leaves no value behind", async () => {
    const t = tallied()
    t.answer = async () => null
    const d = await daemonOf(tallyCode(t))
    const slow = gate()
    t.read = async () => {
      await slow.wait
      return { n: 1 }
    }
    await stepped(d, MINUTE)
    d.use(registryOf([tally("v1", t, "look")], [picking(GARDENER, []), picking("stocker", [])]))
    slow.open()
    await settle()
    expect(d.schedule.published()).toEqual([])
    await d.stop()
  })

  test("after stop no look starts, a look already running arms nothing, and a reload changes nothing", async () => {
    const t = tallied()
    const slow = gate()
    t.answer = async () => {
      await slow.wait
      return null
    }
    let reads = 0
    t.read = async () => {
      reads += 1
      return { n: reads }
    }
    const d = await daemonOf(tallyCode(t))
    await stepped(d, MINUTE)
    d.schedule.stop()
    slow.open()
    await settle()
    d.schedule.reload()
    await stepped(d, 3 * MINUTE)
    expect([t.looks.length, reads, valueOf(d, "tally.count")]).toEqual([1, 2, { n: 2 }])
    expect(d.fake.clock.pending()).toEqual([])
    await d.calls.stop()
    await d.writer.close()
  })
})

const benchOf = (tools: readonly Tool[], roles: readonly Role[]): Bench => {
  const fake = fakeWorld(FAKE_START)
  const roster = fakeRoster([entry(HOME, GARDENER, null)])
  const all = roles.some((role) => role.id === GARDENER) ? roles : [picking(GARDENER, []), ...roles]
  let daemon: Daemon | null = null
  const started = startOn(fake, roster, registryOf(tools, all)).then((d) => {
    daemon = d
    return d
  })
  const unbuilt = (what: string) => (): never => {
    throw new Error(`${what} is not on the daemon's listeners bench`)
  }
  let worn = 0
  return {
    wear: (role) => {
      worn += 1
      const id = TendyId.spelled(`t-wearer-${worn}`)
      roster.put(entry(id, role, HOME))
      return { call: async (call: string, input: Json) => (await started).calls.call(id, call, input, null) } as unknown as Tend
    },
    tendOf: unbuilt("tendOf"),
    supervise: unbuilt("supervise"),
    advance: async (ms) => {
      await stepped(await started, ms)
      return []
    },
    acted: unbuilt("acted"),
    answer: unbuilt("answer"),
    published: (name) => (daemon === null ? null : valueOf(daemon, name)),
    teach: unbuilt("teach"),
    asks: unbuilt("asks"),
    handOffs: unbuilt("handOffs"),
  }
}

contract.published(benchOf)

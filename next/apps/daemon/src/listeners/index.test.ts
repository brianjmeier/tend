import { describe, expect, test } from "bun:test"

import { GARDENER, RoleId, TendyId, type Hand, type Json, type RoleInfo } from "../../../../packages/protocol/src/index"
import { fakeTurnEvents } from "../../../../packages/programs/src/fake"
import { fakeRepo } from "../../../../packages/repo/src/fake"
import { admission } from "../../../../packages/tend/src/admission"
import { done, refused } from "../../../../packages/tend/src/answers"
import { defineRole, defineTool, type ListenerDeclaration, type Role, type SupervisorDeclaration, type Tool } from "../../../../packages/tend/src/declare"
import { actionOf, toolOf } from "../../../../packages/tend/src/ids"
import { tendyCaller, type Caller, type GatedCall, type MadeBy, type Picks, type RosterEntry } from "../../../../packages/tend/src/ports"
import { openTend, TOOL_DEADLINE_MS, wordsOf, type Tend } from "../../../../packages/tend/src/tend"
import { contract, type Acted, type Bench, type Looked, type Seen } from "../../../../packages/tend/src/testing/index"
import { fakeLookup, fakeRoster, type FakeRoster } from "../../../../packages/tend/src/testing/fakes"
import { FAKE_START, fakeWorld, type FakeWorld } from "../../../../packages/world/src/fake"
import { localMachine, type MachineId } from "../../../../packages/world/src/index"
import gardener from "../../../../tests/acceptance/code/roles/gardener"
import pantry from "../../../../tests/acceptance/code/tools/pantry"
import type { Registry } from "../registry/index"
import type { Safety } from "../gate/index"
import { runtime, type Runtime } from "../runtime/index"
import { partKey } from "../runtime/stores"
import { roleBookOf } from "../runtime/ports"
import { openWriter, type Writer } from "../state/index"
import { listenerParts, listeners, type Listeners } from "./index"

const HOME = TendyId.spelled("t-home")
const STOCKER = TendyId.spelled("t-stocker")
const DIR = "/bench/state"
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const STEP = 100

const named = (id: TendyId, name: string, role: string, parent: TendyId | null, machine: MachineId): RosterEntry => ({ id, name, role: RoleId.spelled(role), parent, machine, worktree: null, state: { kind: "idle" }, helping: null })

const entry = (id: TendyId, role: string, parent: TendyId | null): RosterEntry => named(id, id, role, parent, localMachine())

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

const declaring = (id: string, tools: readonly string[], listens: readonly ListenerDeclaration<unknown>[], supervises: readonly SupervisorDeclaration<unknown>[]): Role =>
  defineRole({ id, tools, listens, supervises, skills: [], settings: [], secrets: [], template: "blank", helpers: [], supervisedBy: [], worksIn: { kind: "folder" } })

const picking = (id: string, tools: readonly string[]): Role => declaring(id, tools, [], [])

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

type Told = { readonly tendy: TendyId; readonly words: string }

type Setup = { readonly safety: Safety; readonly picks: Picks }

const YOLO: Setup = { safety: "yolo", picks: new Map() }

type Daemon = {
  readonly fake: FakeWorld
  readonly roster: FakeRoster
  readonly calls: Runtime
  readonly schedule: Listeners
  readonly writer: Writer
  readonly reports: string[]
  readonly told: Told[]
  touches(): number
  commits(): number
  failNextWrite(): void
  use(code: Registry): void
  stop(): Promise<void>
}

const settle = async (): Promise<void> => {
  for (let flush = 0; flush < 200; flush += 1) await Promise.resolve()
}

const startOn = async (fake: FakeWorld, roster: FakeRoster, first: Registry, setup: Setup): Promise<Daemon> => {
  const opened = await openWriter(fake.world, DIR, "the listeners bench", [])
  if (opened.kind !== "opened") throw new Error(`the bench state did not open: ${opened.kind}`)
  let code = first
  const reports: string[] = []
  const told: Told[] = []
  let touches = 0
  let commits = 0
  let failing = false
  const writer: Writer = {
    ...opened.writer,
    commit: async (change) => {
      commits += 1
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
    picks: () => setup.picks,
    admit: admission(roster.roster, () => roleBookOf(code)),
    turns: fakeTurnEvents(),
    safety: () => setup.safety,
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
    propose: async () => refused("unreachable", "no board is changed in this test"),
    handOff: async () => refused("unreachable", "no work is handed off in this test"),
  })
  const schedule = listeners({
    world: fake.world,
    home: HOME,
    machine: localMachine(),
    registry: () => code,
    lookup: fakeLookup(roster),
    hands: { tool: calls.toolHand, tendy: calls.tendyHand },
    writer,
    report,
    tell: async (tendy, words) => {
      told.push({ tendy, words })
      return done("mailed", tendy)
    },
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
    told,
    touches: () => touches,
    commits: () => commits,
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

const stocker = named(STOCKER, "Stocker", "stocker", HOME, localMachine())

const daemonOf = (code: Registry): Promise<Daemon> => startOn(fakeWorld(FAKE_START), fakeRoster([entry(HOME, GARDENER, null), stocker]), code, YOLO)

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

const partsOn = (d: Daemon, tendy: TendyId): readonly string[] => listenerParts(d.writer.doc(), tendy)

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

  test("each Tendy whose role picks the tool looks as itself, made by the listener, on its own timing, over the tool's one store; a Tendy whose role picks none of it has no look", async () => {
    const t = tallied()
    const ringer = named(FERN, "Fern", "ringer", HOME, localMachine())
    const d = await daemonOf(registryOf([tally("v1", t, "look")], [picking(GARDENER, []), picking("stocker", ["tally.count"]), picking("ringer", ["tally.count"])]))
    await stepped(d, MINUTE / 2)
    d.roster.put(ringer)
    await stepped(d, MINUTE / 2 - STEP)
    expect(t.looks).toEqual([])
    await stepped(d, STEP + MINUTE)
    const madeBy: MadeBy = { kind: "listener", listener: "look" as never }
    expect(t.hands).toEqual([
      { caller: tendyCaller(stocker), madeBy },
      { caller: tendyCaller(ringer), madeBy },
      { caller: tendyCaller(stocker), madeBy },
    ])
    expect(await countOf(d)).toBe(3)
    await d.stop()
  })

  test("a Tendy that takes a role picking nothing of the tool stops looking, and its last look goes in one write", async () => {
    const t = tallied()
    const d = await daemonOf(registryOf([tally("v1", t, "look")], [picking(GARDENER, []), picking("stocker", ["tally.count"]), picking("idler", [])]))
    await stepped(d, MINUTE + MINUTE / 2)
    expect(t.looks).toHaveLength(1)
    expect(partsOn(d, STOCKER)).toEqual([partKey(["listeners", "tools", STOCKER, "tally", "look"])])
    const before = d.commits()
    d.roster.put({ ...stocker, role: RoleId.spelled("idler") })
    await settle()
    expect([d.commits() - before, partsOn(d, STOCKER)]).toEqual([1, []])
    await stepped(d, 3 * MINUTE)
    expect(t.looks).toHaveLength(1)
    await d.stop()
  })

  test("a last look kept under the old key, one per tool, goes in the write that first keeps the Tendy's own", async () => {
    const fake = fakeWorld(FAKE_START)
    const roster = fakeRoster([entry(HOME, GARDENER, null), stocker])
    const old = partKey(["listeners", "tally", "look"])
    const first = await startOn(fake, roster, registryOf([tally("v1", tallied(), "look")], [picking(GARDENER, []), picking("stocker", [])]), YOLO)
    await first.writer.commit(() => new Map([[old, FAKE_START]]))
    await first.stop()
    const second = await startOn(fake, roster, tallyCode(tallied()), YOLO)
    expect([second.commits(), second.writer.doc().part(old), partsOn(second, STOCKER)]).toEqual([1, null, [partKey(["listeners", "tools", STOCKER, "tally", "look"])]])
    await second.stop()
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
    const roster = fakeRoster([entry(HOME, GARDENER, null), stocker])
    const first = await startOn(fake, roster, tallyCode(t), YOLO)
    await stepped(first, MINUTE + 30_000)
    expect(t.looks).toHaveLength(1)
    await first.stop()
    fake.clock.advance(20_000)
    const second = await startOn(fake, roster, tallyCode(t), YOLO)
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
    const roster = fakeRoster([entry(HOME, GARDENER, null), stocker])
    const first = await startOn(fake, roster, tallyCode(t), YOLO)
    await stepped(first, 40_000)
    await first.stop()
    const second = await startOn(fake, roster, tallyCode(t), YOLO)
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
    expect(d.reports).toEqual(["the listener tally.look looking as Stocker did not look: the disk is full"])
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
    expect(d.reports).toEqual(["the listener tally.look looking as Stocker crashed: tally.look crashed: the jar broke", "the listener tally.look looking as Stocker crashed: tally.look crashed: the jar broke"])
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
      "the listener tally.look looking as Stocker crashed: tally.look crashed while it looked: no shelf",
      `the listener tally.look looking as Stocker did not answer when it looked, so nothing ran: tally.look ran past its ${TOOL_DEADLINE_MS / 1000} s deadline`,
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


const FERN = TendyId.spelled("t-fern")
const MOSS = TendyId.spelled("t-moss")
const OAK = TendyId.spelled("t-oak")
const WATCHER = "watcher"
const KEEPER = "keeper"
const GUARD = "guard"
const DEVBOX = "devbox" as MachineId

type Seeing = { readonly tendy: TendyId | null; readonly caller: Caller; readonly madeBy: MadeBy; readonly at: number }

type Watch = {
  readonly looks: Seeing[]
  answer: (tend: Tend) => Promise<Json>
  then: (tend: Tend) => Promise<void>
}

const watched = (): Watch => ({ looks: [], answer: async () => true, then: async () => {} })

const tendyIn = (tend: Tend): TendyId | null => (tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : null)

const bump = (now: Json | null): Json => (typeof now === "number" ? now : 0) + 1

const watching = (id: string, tools: readonly string[], w: Watch, listener: string): Role =>
  declaring(
    id,
    tools,
    [
      {
        id: listener,
        every: MINUTE,
        when: async (tend: Tend) => {
          w.looks.push({ tendy: tendyIn(tend), caller: tend.caller, madeBy: tend.madeBy, at: tend.world.clock.now() })
          return w.answer(tend)
        },
        then: async (tend: Tend) => {
          await w.then(tend)
          await tend.store.update("looks", bump)
          return { kind: "settled" }
        },
      },
    ],
    [],
  )

const fern = named(FERN, "Fern", WATCHER, HOME, localMachine())
const moss = named(MOSS, "Moss", WATCHER, HOME, localMachine())
const oak = named(OAK, "Oak", WATCHER, FERN, localMachine())

const wornCode = (w: Watch, tools: readonly string[], more: readonly Role[]): Registry => registryOf([tally("v1", tallied(), "look")], [picking(GARDENER, []), watching(WATCHER, tools, w, "note"), ...more])

const wearing = (code: Registry, wearers: readonly RosterEntry[], setup: Setup): Promise<Daemon> => startOn(fakeWorld(FAKE_START), fakeRoster([entry(HOME, GARDENER, null), ...wearers]), code, setup)

const storeOf = (d: Daemon, wearer: RosterEntry): Tend => openTend(d.calls.tendyHand(wearer, { kind: "role", role: wearer.role }, { kind: "caller" })).tend

const lookedBy = (w: Watch): readonly (TendyId | null)[] => w.looks.map((one) => one.tendy)

const wornOn = (d: Daemon, tendy: TendyId): readonly string[] => listenerParts(d.writer.doc(), tendy)

describe("a role's listeners, once for each Tendy here that wears the role", () => {
  test("two wearers each look as themselves, made by the listener, one period after they were first seen, over the role's store in their own garden", async () => {
    const w = watched()
    const d = await wearing(wornCode(w, [], []), [fern, moss, oak], YOLO)
    await stepped(d, MINUTE - STEP)
    expect(w.looks).toEqual([])
    await stepped(d, STEP)
    expect([...lookedBy(w)].sort()).toEqual([FERN, MOSS, OAK].sort())
    expect(w.looks.find((one) => one.tendy === FERN)).toEqual({ tendy: FERN, caller: tendyCaller(fern), madeBy: { kind: "listener", listener: "note" as never }, at: FAKE_START + MINUTE })
    await stepped(d, MINUTE)
    expect(w.looks).toHaveLength(6)
    expect(await storeOf(d, fern).store.get("looks")).toBe(4)
    expect(await storeOf(d, oak).store.get("looks")).toBe(2)
    expect(d.reports).toEqual([])
    await d.stop()
  })

  test("a Tendy that starts is first seen at its start and first looks one period later; one on another machine never looks here", async () => {
    const w = watched()
    const d = await wearing(wornCode(w, [], []), [fern], YOLO)
    await stepped(d, MINUTE / 2)
    d.roster.put(moss)
    d.roster.put(named(TendyId.spelled("t-far"), "Far", WATCHER, HOME, DEVBOX))
    await stepped(d, MINUTE / 2)
    expect(lookedBy(w)).toEqual([FERN])
    await stepped(d, MINUTE / 2)
    expect(lookedBy(w)).toEqual([FERN, MOSS])
    await stepped(d, 2 * MINUTE)
    expect(lookedBy(w).filter((one) => one === TendyId.spelled("t-far"))).toEqual([])
    await d.stop()
  })

  test("a Tendy that takes another role loses the old role's listener and gets the new one's, first seen at the change, in one write that drops the old part", async () => {
    const w = watched()
    const k = watched()
    const d = await wearing(wornCode(w, [], [watching(KEEPER, [], k, "count")]), [fern], YOLO)
    await stepped(d, MINUTE + MINUTE / 2)
    expect([lookedBy(w), lookedBy(k)]).toEqual([[FERN], []])
    const before = d.commits()
    d.roster.put({ ...fern, role: RoleId.spelled(KEEPER) })
    await settle()
    expect(d.commits()).toBe(before + 1)
    expect(wornOn(d, FERN)).toEqual([partKey(["listeners", "roles", FERN, KEEPER, "count"])])
    await stepped(d, MINUTE - STEP)
    expect([lookedBy(w), lookedBy(k)]).toEqual([[FERN], []])
    await stepped(d, STEP)
    expect([lookedBy(w), lookedBy(k)]).toEqual([[FERN], [FERN]])
    expect(k.looks[0]?.caller).toEqual(tendyCaller({ ...fern, role: RoleId.spelled(KEEPER) }))
    await stepped(d, 2 * MINUTE)
    expect(lookedBy(w)).toEqual([FERN])
    await d.stop()
  })

  test("an ended Tendy has no listener and its part goes in one write; restored, it is first seen at the restore", async () => {
    const w = watched()
    const d = await wearing(wornCode(w, [], []), [fern], YOLO)
    await stepped(d, MINUTE)
    const before = d.commits()
    d.roster.remove(FERN)
    await settle()
    expect([d.commits(), wornOn(d, FERN)]).toEqual([before + 1, []])
    await stepped(d, 3 * MINUTE)
    expect(w.looks).toHaveLength(1)
    d.roster.put(fern)
    await stepped(d, MINUTE - STEP)
    expect(w.looks).toHaveLength(1)
    await stepped(d, STEP)
    expect(w.looks.map((one) => one.at)).toEqual([FAKE_START + MINUTE, FAKE_START + 5 * MINUTE])
    await d.stop()
  })

  test("a Tendy that ends just as its look falls due leaves no part behind", async () => {
    const w = watched()
    const d = await wearing(wornCode(w, [], []), [fern], YOLO)
    await stepped(d, MINUTE - STEP)
    d.fake.clock.advance(STEP)
    d.roster.remove(FERN)
    await settle()
    expect([w.looks, wornOn(d, FERN), d.fake.clock.pending()]).toEqual([[], [], []])
    await d.stop()
  })

  test("a wearer's listener keeps its timing across a stop and a start", async () => {
    const w = watched()
    const fake = fakeWorld(FAKE_START)
    const roster = fakeRoster([entry(HOME, GARDENER, null), fern])
    const first = await startOn(fake, roster, wornCode(w, [], []), YOLO)
    await stepped(first, MINUTE + MINUTE / 2)
    await first.stop()
    fake.clock.advance(MINUTE / 4)
    const second = await startOn(fake, roster, wornCode(w, [], []), YOLO)
    await stepped(second, MINUTE / 4 - STEP)
    expect(w.looks).toHaveLength(1)
    await stepped(second, STEP)
    expect(w.looks.map((one) => one.at)).toEqual([FAKE_START + MINUTE, FAKE_START + 2 * MINUTE])
    await second.stop()
  })

  test("a reload runs a role's new code at its next look on its old timing; a listener the role no longer declares goes quiet and its part goes", async () => {
    const w = watched()
    const v2 = watched()
    const d = await wearing(wornCode(w, [], []), [fern], YOLO)
    await stepped(d, MINUTE + MINUTE / 2)
    d.use(registryOf([], [picking(GARDENER, []), watching(WATCHER, [], v2, "note")]))
    await stepped(d, MINUTE / 2)
    expect([w.looks.length, v2.looks.map((one) => one.at)]).toEqual([1, [FAKE_START + 2 * MINUTE]])
    d.use(registryOf([], [picking(GARDENER, []), picking(WATCHER, [])]))
    await settle()
    expect(wornOn(d, FERN)).toEqual([])
    await stepped(d, 3 * MINUTE)
    expect(v2.looks).toHaveLength(1)
    await d.stop()
  })

  test("a look still running when its Tendy ends arms nothing and tells nobody; what its then calls after the end is refused, as the Tendy is not on the roster", async () => {
    const w = watched()
    const slow = gate()
    const answers: string[] = []
    w.then = async (tend) => {
      await slow.wait
      const answer = await tend.call("tally.count", {})
      answers.push(answer.kind === "refused" ? answer.refusal.why : answer.kind)
    }
    const d = await wearing(wornCode(w, ["tally.count"], []), [fern], YOLO)
    await stepped(d, MINUTE)
    d.roster.remove(FERN)
    slow.open()
    await settle()
    expect(answers).toEqual([`no Tendy ${FERN} is on the roster`])
    expect([d.told, d.fake.clock.pending().length]).toEqual([[], 1])
    await d.stop()
  })

  test("a call its role does not pick is refused and reported naming the Tendy, and the wearer is told once until the listener has worked and fails again", async () => {
    const w = watched()
    let failing = true
    w.answer = async () => failing
    w.then = async (tend) => {
      await tend.call("tally.count", {})
    }
    const d = await wearing(wornCode(w, [], []), [fern], YOLO)
    await stepped(d, 3 * MINUTE)
    const refusal = "the listener watcher.note looking as Fern was refused tally.count: watcher does not pick tally.count"
    expect(d.reports).toEqual([refusal, refusal, refusal])
    expect(d.told).toEqual([{ tendy: FERN, words: "Your role's listener watcher.note was refused tally.count: watcher does not pick tally.count" }])
    failing = false
    await stepped(d, MINUTE)
    failing = true
    await stepped(d, MINUTE)
    expect(d.told).toHaveLength(2)
    await d.stop()
  })

  test("a then that throws, a when past the deadline and a look the state document cannot take each tell the wearer once, naming the listener and why", async () => {
    const w = watched()
    let look = 0
    w.answer = async () => {
      look += 1
      if (look === 3) await new Promise(() => {})
      return look === 2 ? null : true
    }
    w.then = async () => {
      throw new Error("the plan is gone")
    }
    const d = await wearing(wornCode(w, [], []), [fern], YOLO)
    await stepped(d, MINUTE)
    await stepped(d, MINUTE)
    await stepped(d, MINUTE)
    await jumped(d, TOOL_DEADLINE_MS)
    await jumped(d, 0)
    d.failNextWrite()
    await stepped(d, MINUTE)
    expect(d.told.map((one) => [one.tendy, one.words])).toEqual([
      [FERN, "Your role's listener watcher.note crashed: watcher.note crashed: the plan is gone"],
      [FERN, `Your role's listener watcher.note did not answer when it looked, so nothing ran: watcher.note ran past its ${TOOL_DEADLINE_MS / 1000} s deadline`],
    ])
    expect(d.reports.at(-1)).toBe("the listener watcher.note looking as Fern did not look: the disk is full")
    await d.stop()
  })

  test("a supervisor picked over a wearer's garden judges its listener's call, seeing the Tendy and the listener that made it", async () => {
    const w = watched()
    const heard: { readonly tendy: Hand; readonly madeBy: MadeBy }[] = []
    const outcomes: string[] = []
    w.then = async (tend) => {
      const answer = await tend.call("tally.count", {})
      outcomes.push(answer.kind === "refused" ? answer.refusal.why : answer.kind)
    }
    const guard = declaring(GUARD, [], [], [
      {
        id: "counts",
        when: async (_tend: Tend, call: GatedCall) => (call.gated.kind === "tool" ? call : null),
        then: async (_tend: Tend, call: GatedCall) => {
          heard.push({ tendy: call.caller.who, madeBy: call.madeBy })
          return { kind: "refuse", reason: "no counting on a schedule" }
        },
      },
    ])
    const d = await wearing(wornCode(w, ["tally.count"], [guard]), [fern], { safety: "reviewing", picks: new Map([[HOME, [RoleId.spelled(GUARD)]]]) })
    await stepped(d, MINUTE)
    expect(outcomes).toEqual(["guard refused tally.count: no counting on a schedule"])
    expect(heard).toEqual([{ tendy: { kind: "tendy", tendy: FERN }, madeBy: { kind: "listener", listener: "note" as never } }])
    expect(d.told.map((one) => one.tendy)).toEqual([FERN])
    await d.stop()
  })
})

const bell = defineTool({
  id: "bell",
  settings: [],
  secrets: [],
  actions: { ring: { says: "Rings the bell.", input: {}, onlyReads: false, call: async () => done("rung", true) } },
  listens: [],
  publishes: {},
  ended: async () => {},
})

const ringer = named(FERN, "Fern", "ringer", HOME, localMachine())

const twoPickers = (t: Tally, more: readonly Role[]): Registry => registryOf([tally("v1", t, "look"), bell], [picking(GARDENER, []), picking("stocker", ["tally.count"]), picking("ringer", ["tally.count", "bell.ring"]), ...more])

const asWho = (tend: Tend): string => (tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : tend.caller.who.kind)

describe("a tool's listener is each picking Tendy's own, judged and told as that Tendy", () => {
  test("a call its Tendy's role does not pick is refused, reported naming the Tendy, and told to that Tendy alone, once", async () => {
    const t = tallied()
    const rang: string[] = []
    t.then = async (tend) => {
      const answer = await tend.call("bell.ring", {})
      rang.push(`${asWho(tend)} ${answer.kind}`)
    }
    const d = await startOn(fakeWorld(FAKE_START), fakeRoster([entry(HOME, GARDENER, null), stocker, ringer]), twoPickers(t, []), YOLO)
    await stepped(d, 3 * MINUTE)
    const refusal = "the listener tally.look looking as Stocker was refused bell.ring: stocker does not pick bell.ring"
    expect([...rang].sort()).toEqual([...[1, 2, 3].map(() => `${STOCKER} refused`), ...[1, 2, 3].map(() => `${FERN} done`)].sort())
    expect(d.reports).toEqual([refusal, refusal, refusal])
    expect(d.told).toEqual([{ tendy: STOCKER, words: "The listener tally.look of the tool tally, which your role picks, was refused bell.ring: stocker does not pick bell.ring" }])
    await d.stop()
  })

  test("a supervisor picked over one Tendy judges that Tendy's look, seeing the listener that made it, and not the other's; a published read in Tend's tool hand is not judged", async () => {
    const t = tallied()
    const outcomes: string[] = []
    const heard: { readonly tendy: Hand; readonly madeBy: MadeBy }[] = []
    t.then = async (tend) => {
      const answer = await tend.call("tally.count", {})
      outcomes.push(`${asWho(tend)} ${answer.kind === "refused" ? answer.refusal.why : answer.kind}`)
    }
    t.read = async (tend) => (await tend.call("tally.count", {})).kind
    const guard = declaring(GUARD, [], [], [
      {
        id: "counts",
        when: async (_tend: Tend, call: GatedCall) => (call.gated.kind === "tool" ? call : null),
        then: async (_tend: Tend, call: GatedCall) => {
          heard.push({ tendy: call.caller.who, madeBy: call.madeBy })
          return { kind: "refuse", reason: "no counting on a schedule" }
        },
      },
    ])
    const d = await startOn(fakeWorld(FAKE_START), fakeRoster([entry(HOME, GARDENER, null), stocker, ringer]), twoPickers(t, [guard]), { safety: "reviewing", picks: new Map([[STOCKER, [RoleId.spelled(GUARD)]]]) })
    await stepped(d, MINUTE)
    expect([...outcomes].sort()).toEqual([`${FERN} done`, `${STOCKER} guard refused tally.count: no counting on a schedule`].sort())
    expect(heard).toEqual([{ tendy: { kind: "tendy", tendy: STOCKER }, madeBy: { kind: "listener", listener: "look" as never } }])
    expect(valueOf(d, "tally.count")).toBe("done")
    expect(d.told.map((one) => one.tendy)).toEqual([STOCKER])
    await d.stop()
  })
})

type Unit = { readonly listener: string; readonly every: number; readonly since: number; readonly for: Hand }

type Call = { readonly listener: string; readonly for: Hand; readonly at: number; readonly seen: Seen }

const handOf = (tend: Tend): Hand => tend.caller.who

const benchOf = (tools: readonly Tool[], roles: readonly Role[]): Bench => {
  const fake = fakeWorld(FAKE_START)
  const roster = fakeRoster([entry(HOME, GARDENER, null)])
  const units: Unit[] = []
  const calls: Call[] = []
  const acts: Acted[] = []
  const thens = new Set<Promise<unknown>>()
  const observed = <D extends { readonly id: string; readonly every: number; readonly when: (tend: Tend) => Promise<unknown>; readonly then: (tend: Tend, seen: unknown) => Promise<never> }>(listener: D): D => ({
    ...listener,
    when: async (tend: Tend) => {
      const at = fake.clock.now()
      try {
        const seen = await listener.when(tend)
        calls.push({ listener: listener.id, for: handOf(tend), at, seen: seen === null || seen === false ? "nothing" : "acting" })
        return seen
      } catch (error) {
        calls.push({ listener: listener.id, for: handOf(tend), at, seen: "crashed" })
        throw error
      }
    },
    then: (tend: Tend, seen: unknown) => {
      const ran = listener.then(tend, seen).then(
        (outcome) => {
          acts.push({ listener: listener.id as never, for: handOf(tend), outcome })
          return outcome
        },
        (error: unknown) => {
          acts.push({ listener: listener.id as never, for: handOf(tend), outcome: { kind: "crashed", words: `${listener.id} crashed: ${wordsOf(error)}` } })
          throw error
        },
      )
      thens.add(ran)
      void ran.finally(() => thens.delete(ran)).catch(() => undefined)
      return ran as never
    },
  })
  const watchedTools = tools.map((tool) => ({ ...tool, listens: tool.listens.map((listener) => observed(listener as never)) }) as Tool)
  const watchedRoles = roles.map((role) => ({ ...role, listens: role.listens.map((listener) => observed(listener as never)) }) as Role)
  const all = roles.some((role) => role.id === GARDENER) ? watchedRoles : [picking(GARDENER, []), ...watchedRoles]
  const code = registryOf(watchedTools, all)
  const started = startOn(fake, roster, code, YOLO)
  let daemon: Daemon | null = null
  void started.then((d) => {
    daemon = d
  })
  const unbuilt = (what: string) => (): never => {
    throw new Error(`${what} is not on the daemon's listeners bench`)
  }
  let worn = 0
  const looksIn = (from: number, to: number): readonly Looked[] =>
    units.flatMap((unit) => {
      const own = calls.filter((call) => call.listener === unit.listener && JSON.stringify(call.for) === JSON.stringify(unit.for))
      const dues: number[] = []
      for (let due = unit.since + unit.every; due <= to; due += unit.every) dues.push(due)
      return dues
        .filter((due) => due > from)
        .map((due): Looked => {
          const call = own.find((one) => one.at >= due && one.at < due + unit.every)
          return { listener: unit.listener as never, for: unit.for, seen: call === undefined ? "skipped" : call.seen }
        })
    })
  return {
    wear: (role) => {
      worn += 1
      const id = TendyId.spelled(`t-wearer-${worn}`)
      const wearer = entry(id, role, HOME)
      roster.put(wearer)
      const wears = code.role(RoleId.spelled(role))
      const picked = new Set((wears?.tools ?? []).map(toolOf))
      const heard = [...(wears?.listens ?? []), ...watchedTools.filter((tool) => picked.has(tool.id)).flatMap((tool) => tool.listens)]
      heard.forEach((listener) => units.push({ listener: listener.id, every: listener.every, since: fake.clock.now(), for: { kind: "tendy", tendy: id } }))
      const opened = started.then((d) => openTend(d.calls.tendyHand(wearer, { kind: "role", role: wearer.role }, { kind: "caller" })).tend)
      const store = {
        get: async (key: string) => (await opened).store.get(key),
        keys: async () => (await opened).store.keys(),
        put: async (key: string, value: Json) => (await opened).store.put(key, value),
        remove: async (key: string) => (await opened).store.remove(key),
        update: async (key: string, change: (now: Json | null) => Json | null) => (await opened).store.update(key, change),
      }
      return { caller: tendyCaller(wearer), store, call: async (call: string, input: Json) => (await opened).call(call, input) } as unknown as Tend
    },
    tendOf: unbuilt("tendOf"),
    supervise: unbuilt("supervise"),
    advance: async (ms) => {
      const d = await started
      const from = fake.clock.now()
      await stepped(d, ms)
      return looksIn(from, fake.clock.now())
    },
    acted: async () => {
      await Promise.allSettled([...thens])
      await settle()
      return [...acts]
    },
    answer: unbuilt("answer"),
    published: (name) => (daemon === null ? null : valueOf(daemon, name)),
    teach: unbuilt("teach"),
    asks: unbuilt("asks"),
    handOffs: unbuilt("handOffs"),
  }
}

contract.listeners(benchOf)
contract.published(benchOf)

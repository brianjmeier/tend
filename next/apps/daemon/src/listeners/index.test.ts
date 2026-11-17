import { describe, expect, test } from "bun:test"

import { GARDENER, RoleId, TendyId, type Hand, type Json, type RoleInfo } from "../../../../packages/protocol/src/index"
import { fakeTurnEvents } from "../../../../packages/programs/src/fake"
import { fakeRepo } from "../../../../packages/repo/src/fake"
import { worktreeActs } from "../worktrees/acts"
import { admission } from "../../../../packages/tend/src/admission"
import { done, refused } from "../../../../packages/tend/src/answers"
import { defineRole, defineTool, type ListenerDeclaration, type Role, type SupervisorDeclaration, type Tool } from "../../../../packages/tend/src/declare"
import { actionOf, toolOf } from "../../../../packages/tend/src/ids"
import { supervisorCaller, tendyCaller, type Caller, type GatedCall, type MadeBy, type Picks, type RosterEntry } from "../../../../packages/tend/src/ports"
import { openTend, TOOL_DEADLINE_MS, type Tend } from "../../../../packages/tend/src/tend"
import { fakeIsolate, fakeLookup, fakeRoster, type FakeIsolate, type FakeRoster } from "../../../../packages/tend/src/testing/fakes"
import { FAKE_START, fakeWorld, type FakeWorld } from "../../../../packages/world/src/fake"
import { localMachine, type MachineId } from "../../../../packages/world/src/index"
import gardener from "../../../../tests/acceptance/code/roles/gardener"
import pantry from "../../../../tests/acceptance/code/tools/pantry"
import type { Registry } from "../registry/index"
import type { Safety } from "../gate/index"
import { runtime, type Runtime } from "../runtime/index"
import { partKey } from "../runtime/stores"
import { lookPart, writtenPart } from "../runtime/written"
import { roleBookOf } from "../runtime/ports"
import { openWriter, type Writer } from "../state/index"
import { listenerParts, listeners, type Listeners } from "./index"

const HOME = TendyId.spelled("t-home")
const STOCKER = TendyId.spelled("t-stocker")
const DIR = "/bench/state"
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const STEP = 100

const named = (id: TendyId, name: string, role: string, parent: TendyId | null, machine: MachineId): RosterEntry => ({ id, name, role: RoleId.spelled(role), parent, machine, worktree: null, state: { kind: "idle" }, helping: null, result: null })

const entry = (id: TendyId, role: string, parent: TendyId | null): RosterEntry => named(id, id, role, parent, localMachine())

const registryOf = (tools: readonly Tool[], roles: readonly Role[]): Registry => {
  const byTool = new Map(tools.map((tool) => [tool.id, tool]))
  const byRole = new Map(roles.map((role) => [role.id, role]))
  return {
    role: (id) => byRole.get(id) ?? null,
    roles: () => roles.map((role, slot): RoleInfo => ({ id: role.id, name: role.id, slot, pickable: true })),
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
  readonly isolate: FakeIsolate
  readonly writer: Writer
  readonly reports: string[]
  readonly told: Told[]
  touches(): number
  commits(): number
  failNextWrite(): void
  use(code: Registry): void
  pick(tendy: TendyId, roles: readonly string[]): void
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
  let picked = setup.picks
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
  const isolate = fakeIsolate()
  const calls = runtime({
    world: fake.world,
    registry: () => code,
    lookup: fakeLookup(roster),
    picks: () => picked,
    admit: admission(roster.roster, () => roleBookOf(code)),
    turns: fakeTurnEvents(),
    safety: () => setup.safety,
    writer: opened.writer,
    worktree: worktreeActs(fakeLookup(roster), fakeRepo()),
    report,
    start: async () => done("started", "t-none"),
    end: async (_by, tendy) => done("ended", tendy),
    takeRole: async () => refused("unreachable", "no role is taken on the listeners bench"),
    leaveResult: async () => refused("unreachable", "no result is left on the listeners bench"),
    proposeName: async () => refused("unreachable", "no name is proposed on the listeners bench"),
    resultOf: async () => refused("unreachable", "no result is read on the listeners bench"),
    setting: () => null,
    mail: async (_from, to) => done("mailed", to),
    told: async () => ({ kind: "told", told: { brief: null, said: [] } }),
    ask: async () => done("asked", null),
    withdraw: async () => done("withdrawn", null),
    close: async () => done("closed", null),
    draw: async () => refused("unreachable", "no board is filled in this test"),
    page: async () => refused("unreachable", "no board is filled in this test"),
    propose: async () => refused("unreachable", "no board is changed in this test"),
    comments: { reply: async () => refused("unreachable", "no comments in this test"), resolve: async () => refused("unreachable", "no comments in this test"), threads: () => [] },
    held: (_name, work) => work(),
    listened: () => schedule.changed(),
  })
  const schedule = listeners({
    world: fake.world,
    home: HOME,
    registry: () => code,
    lookup: fakeLookup(roster),
    picks: () => picked,
    hands: { tool: calls.toolHand, tendy: calls.tendyHand, supervisor: calls.supervisorHand },
    writer,
    report,
    tell: async (tendy, words) => {
      told.push({ tendy, words })
      return done("mailed", tendy)
    },
    touched: () => {
      touches += 1
    },
    held: (_name, work) => work(),
    isolate,
  })
  await settle()
  return {
    fake,
    roster,
    calls,
    schedule,
    isolate,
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
    pick: (tendy, roles) => {
      picked = new Map([...[...picked].filter(([by]) => by !== tendy), ...(roles.length === 0 ? [] : [[tendy, roles.map((role) => RoleId.spelled(role))] as const])])
      const picker = roster.roster().entries.find((one) => one.id === tendy)
      if (picker !== undefined) roster.put(picker)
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

  test("a Tendy on another machine whose role picks the tool looks as itself, over the tool's one store", async () => {
    const t = tallied()
    const far = named(TendyId.spelled("t-far"), "Far", "stocker", HOME, DEVBOX)
    const d = await wearing(registryOf([tally("v1", t, "look")], [picking(GARDENER, []), picking("stocker", ["tally.count"])]), [far], YOLO)
    await stepped(d, MINUTE)
    expect(t.hands).toEqual([{ caller: tendyCaller(far), madeBy: { kind: "listener", listener: "look" as never } }])
    expect(partsOn(d, far.id)).toEqual([partKey(["listeners", "tools", far.id, "tally", "look"])])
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

const STORED = `${partKey(["listeners", "store"])}/`

const wornOn = (d: Daemon, tendy: TendyId): readonly string[] => listenerParts(d.writer.doc(), tendy).filter((part) => !part.startsWith(STORED))

describe("a role's listeners, once for each Tendy here that wears the role", () => {
  test("two wearers each look as themselves, made by the listener, one period after they were first seen, each over its own store", async () => {
    const w = watched()
    const d = await wearing(wornCode(w, [], []), [fern, moss, oak], YOLO)
    await stepped(d, MINUTE - STEP)
    expect(w.looks).toEqual([])
    await stepped(d, STEP)
    expect([...lookedBy(w)].sort()).toEqual([FERN, MOSS, OAK].sort())
    expect(w.looks.find((one) => one.tendy === FERN)).toEqual({ tendy: FERN, caller: tendyCaller(fern), madeBy: { kind: "listener", listener: "note" as never }, at: FAKE_START + MINUTE })
    await stepped(d, MINUTE)
    expect(w.looks).toHaveLength(6)
    expect(await Promise.all([fern, moss, oak].map((one) => storeOf(d, one).store.get("looks")))).toEqual([2, 2, 2])
    expect(d.reports).toEqual([])
    await d.stop()
  })

  test("a Tendy that starts is first seen at its start and first looks one period later, on this machine or another", async () => {
    const w = watched()
    const d = await wearing(wornCode(w, [], []), [fern], YOLO)
    await stepped(d, MINUTE / 2)
    const far = named(TendyId.spelled("t-far"), "Far", WATCHER, HOME, DEVBOX)
    d.roster.put(moss)
    d.roster.put(far)
    await stepped(d, MINUTE / 2)
    expect(lookedBy(w)).toEqual([FERN])
    await stepped(d, MINUTE / 2)
    expect(lookedBy(w)).toEqual([FERN, MOSS, far.id])
    expect(w.looks.find((one) => one.tendy === far.id)).toEqual({ tendy: far.id, caller: tendyCaller(far), madeBy: { kind: "listener", listener: "note" as never }, at: FAKE_START + MINUTE + MINUTE / 2 })
    await d.stop()
  })

  test("a Tendy on another machine that ends loses its listener and its part, as one here does", async () => {
    const w = watched()
    const far = named(TendyId.spelled("t-far"), "Far", WATCHER, HOME, DEVBOX)
    const d = await wearing(wornCode(w, [], []), [far], YOLO)
    await stepped(d, MINUTE)
    expect([lookedBy(w), wornOn(d, far.id)]).toEqual([[far.id], [partKey(["listeners", "roles", far.id, WATCHER, "note"])]])
    d.roster.remove(far.id)
    await settle()
    await stepped(d, 3 * MINUTE)
    expect([lookedBy(w), wornOn(d, far.id), d.fake.clock.pending()]).toEqual([[far.id], [], []])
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

const LOOKOUT = "lookout"
const KEEPS = "keeps"
const LEAF = TendyId.spelled("t-leaf")
const AIDE = TendyId.spelled("t-aide")
const FAR = TendyId.spelled("t-far")
const FAR_LEAF = TendyId.spelled("t-far-leaf")

type Glance = { readonly caller: Caller; readonly madeBy: MadeBy; readonly at: number; readonly covered: readonly TendyId[] }

type Lookout = {
  readonly glances: Glance[]
  answer: (tend: Tend) => Promise<Json>
  then: (tend: Tend) => Promise<void>
}

const lookedOut = (): Lookout => ({ glances: [], answer: async () => true, then: async () => {} })

const lookout = (id: string, l: Lookout, supervises: readonly SupervisorDeclaration<unknown>[]): Role =>
  declaring(
    id,
    [],
    [
      {
        id: KEEPS,
        every: MINUTE,
        when: async (tend: Tend) => {
          l.glances.push({ caller: tend.caller, madeBy: tend.madeBy, at: tend.world.clock.now(), covered: tend.covered().map((one) => one.id) })
          return l.answer(tend)
        },
        then: async (tend: Tend) => {
          await l.then(tend)
          await tend.store.update("looks", bump)
          return { kind: "settled" }
        },
      },
    ],
    supervises,
  )

const leaf = named(LEAF, "Leaf", "stocker", FERN, localMachine())
const aide: RosterEntry = { ...named(AIDE, "Aide", "stocker", FERN, localMachine()), helping: RoleId.spelled(LOOKOUT) }
const builderFern = named(FERN, "Fern", "stocker", HOME, localMachine())

const lookoutCode = (l: Lookout, more: readonly Role[]): Registry => registryOf([tally("v1", tallied(), "look"), bell], [picking(GARDENER, []), picking("stocker", []), lookout(LOOKOUT, l, []), ...more])

const picksOn = (d: Daemon, tendy: TendyId): readonly string[] => listenerParts(d.writer.doc(), tendy)

const lookoutPart = (by: TendyId, role: string): string => partKey(["listeners", "picks", by, role, KEEPS])

const asLookout = (by: TendyId, role: string): Caller => supervisorCaller({ role: RoleId.spelled(role), by })

describe("a supervisor's listeners, once for each pick, on Home's daemon", () => {
  test("a pick looks as the supervisor, made by the listener, one period after the pick, and reads the Tendies it covers but not a helper", async () => {
    const l = lookedOut()
    const d = await wearing(lookoutCode(l, []), [builderFern, leaf, aide, moss], YOLO)
    await stepped(d, MINUTE / 2)
    d.pick(FERN, [LOOKOUT])
    await stepped(d, MINUTE - STEP)
    expect(l.glances).toEqual([])
    await stepped(d, STEP)
    expect(l.glances).toEqual([{ caller: asLookout(FERN, LOOKOUT), madeBy: { kind: "listener", listener: KEEPS as never }, at: FAKE_START + MINUTE / 2 + MINUTE, covered: [FERN, LEAF] }])
    expect(d.reports).toEqual([])
    await d.stop()
  })

  test("its then keeps in the store the supervisor's own then is handed when it judges a call", async () => {
    const l = lookedOut()
    const seen: Json[] = []
    const counts: SupervisorDeclaration<unknown> = {
      id: "counts",
      when: async (_tend: Tend, call: GatedCall) => (call.gated.kind === "tool" ? call : null),
      then: async (tend: Tend) => {
        seen.push(await tend.store.get("looks"))
        return { kind: "allow", reason: "it counts", words: null }
      },
    }
    const w = watched()
    w.then = async (tend) => {
      await tend.call("tally.count", {})
    }
    const code = registryOf([tally("v1", tallied(), "look")], [picking(GARDENER, []), lookout(LOOKOUT, l, [counts]), watching(WATCHER, ["tally.count"], w, "note")])
    const d = await wearing(code, [], { safety: "reviewing", picks: new Map([[HOME, [RoleId.spelled(LOOKOUT)]]]) })
    await stepped(d, MINUTE / 2)
    d.roster.put(fern)
    await stepped(d, MINUTE)
    expect([l.glances.length, w.looks.length, seen]).toEqual([1, 1, [1]])
    await d.stop()
  })

  test("two Tendies picking the one role look apart, each covering its own garden", async () => {
    const l = lookedOut()
    const d = await wearing(lookoutCode(l, []), [builderFern, leaf, moss], { safety: "yolo", picks: new Map([[FERN, [RoleId.spelled(LOOKOUT)]], [MOSS, [RoleId.spelled(LOOKOUT)]]]) })
    await stepped(d, MINUTE)
    expect([...l.glances].sort((a, b) => a.covered.length - b.covered.length).map((one) => [one.caller, one.covered])).toEqual([
      [asLookout(MOSS, LOOKOUT), [MOSS]],
      [asLookout(FERN, LOOKOUT), [FERN, LEAF]],
    ])
    await d.stop()
  })

  test("a dropped pick stops looking and its part goes; a changed pick looks as the new role one period after the change; a picker that ends takes its part with it", async () => {
    const l = lookedOut()
    const k = lookedOut()
    const d = await wearing(lookoutCode(l, [lookout("keeper", k, [])]), [builderFern], YOLO)
    d.pick(FERN, [LOOKOUT])
    await stepped(d, MINUTE)
    expect([l.glances.length, picksOn(d, FERN)]).toEqual([1, [lookoutPart(FERN, LOOKOUT)]])
    d.pick(FERN, [])
    await settle()
    expect(picksOn(d, FERN)).toEqual([])
    await stepped(d, 2 * MINUTE)
    expect(l.glances).toHaveLength(1)
    d.pick(FERN, [LOOKOUT])
    await stepped(d, MINUTE / 2)
    d.pick(FERN, ["keeper"])
    await settle()
    expect(picksOn(d, FERN)).toEqual([lookoutPart(FERN, "keeper")])
    await stepped(d, MINUTE - STEP)
    expect([l.glances.length, k.glances.length]).toEqual([1, 0])
    await stepped(d, STEP)
    expect([l.glances.length, k.glances.map((one) => one.caller)]).toEqual([1, [asLookout(FERN, "keeper")]])
    d.roster.remove(FERN)
    await settle()
    expect(picksOn(d, FERN)).toEqual([])
    await stepped(d, 2 * MINUTE)
    expect(k.glances).toHaveLength(1)
    await d.stop()
  })

  test("a pick's timing stands across a stop and a start, both before its first look and after it", async () => {
    const l = lookedOut()
    const fake = fakeWorld(FAKE_START)
    const roster = fakeRoster([entry(HOME, GARDENER, null), builderFern])
    const picks = new Map([[FERN, [RoleId.spelled(LOOKOUT)]]])
    const first = await startOn(fake, roster, lookoutCode(l, []), { safety: "yolo", picks })
    await stepped(first, MINUTE / 2)
    await first.stop()
    const second = await startOn(fake, roster, lookoutCode(l, []), { safety: "yolo", picks })
    await stepped(second, MINUTE / 2 - STEP)
    expect(l.glances).toHaveLength(0)
    await stepped(second, STEP + MINUTE / 4)
    await second.stop()
    fake.clock.advance(MINUTE / 2)
    const third = await startOn(fake, roster, lookoutCode(l, []), { safety: "yolo", picks })
    await stepped(third, MINUTE / 4 - STEP)
    expect(l.glances).toHaveLength(1)
    await stepped(third, STEP)
    expect(l.glances.map((one) => one.at)).toEqual([FAKE_START + MINUTE, FAKE_START + 2 * MINUTE])
    await third.stop()
  })

  test("a crash, a look past the deadline and a refused call are reported naming the role, the listener and the Tendy that picked it, nobody is mailed, and it keeps looking", async () => {
    const l = lookedOut()
    let look = 0
    l.answer = async () => {
      look += 1
      if (look === 2) await new Promise(() => {})
      return true
    }
    l.then = async (tend) => {
      if (look === 1) throw new Error("the shelf is gone")
      await tend.call("bell.ring", {})
    }
    const d = await wearing(lookoutCode(l, []), [builderFern, leaf], { safety: "yolo", picks: new Map([[FERN, [RoleId.spelled(LOOKOUT)]]]) })
    await stepped(d, 2 * MINUTE)
    await jumped(d, TOOL_DEADLINE_MS)
    await jumped(d, 0)
    const title = "the listener lookout.keeps looking as lookout, the supervisor Fern picked,"
    expect(d.reports).toEqual([
      `${title} crashed: lookout.keeps crashed: the shelf is gone`,
      `${title} did not answer when it looked, so nothing ran: lookout.keeps ran past its ${TOOL_DEADLINE_MS / 1000} s deadline`,
      `${title} was refused bell.ring: lookout does not pick bell.ring`,
    ])
    expect(d.told).toEqual([])
    await d.stop()
  })

  test("a pick made by a Tendy on the linked machine looks here, covering the Tendies Home lists in its garden", async () => {
    const l = lookedOut()
    const far = named(FAR, "Far", "stocker", HOME, DEVBOX)
    const farLeaf = named(FAR_LEAF, "Far Leaf", "stocker", FAR, DEVBOX)
    const d = await wearing(lookoutCode(l, []), [far, farLeaf], { safety: "yolo", picks: new Map([[FAR, [RoleId.spelled(LOOKOUT)]]]) })
    await stepped(d, MINUTE)
    expect(l.glances.map((one) => [one.caller, one.covered])).toEqual([[asLookout(FAR, LOOKOUT), [FAR, FAR_LEAF]]])
    await d.stop()
  })
})

describe("a listener a Tendy writes for itself", () => {
  const WHEN = "async (tend) => tend.store.get('ci')"
  const THEN = "async (tend, seen) => tend.store.put('seen', seen)"
  const LISTENER = { id: "ci", every: MINUTE, when: WHEN, then: THEN }
  const ONLY = "only a Tendy adds a listener, for itself: a tool and a role declare their own in listens"

  type Ran = { readonly whens: { readonly who: TendyId | null; readonly madeBy: MadeBy; readonly at: number }[]; readonly thens: Json[] }

  const ran = (): Ran => ({ whens: [], thens: [] })

  const quietCode = (): Registry => registryOf([tally("v1", tallied(), "look")], [picking(GARDENER, []), picking(WATCHER, [])])

  const own = (d: Daemon, wearer: RosterEntry): Tend => openTend(d.calls.tendyHand(wearer, { kind: "written" }, { kind: "caller" })).tend

  const teach = (d: Daemon, r: Ran, when: string, answer: (tend: Tend) => Promise<Json>, then: (tend: Tend, seen: Json) => Promise<Json>): void => {
    d.isolate.teach(when, async (tend) => {
      r.whens.push({ who: tendyIn(tend), madeBy: tend.madeBy, at: tend.world.clock.now() })
      return answer(tend)
    })
    d.isolate.teach(THEN, async (tend, [seen]) => {
      r.thens.push(seen ?? null)
      return then(tend, seen ?? null)
    })
  }

  const storing = (d: Daemon, r: Ran): void =>
    teach(
      d,
      r,
      WHEN,
      (tend) => tend.store.get("ci"),
      async (tend, seen) => (await tend.store.put("seen", seen)).kind,
    )

  test("it looks one period after it was written, as its Tendy and made by a listener it wrote, and while when answers, then runs with that answer over the Tendy's own store", async () => {
    const d = await wearing(quietCode(), [fern, moss], YOLO)
    const r = ran()
    storing(d, r)
    await stepped(d, MINUTE / 2)
    expect(await own(d, fern).listen(LISTENER)).toEqual(done("listening", "ci"))
    expect(own(d, fern).listeners()).toEqual([{ ...LISTENER, id: LISTENER.id as never }])
    await stepped(d, MINUTE - STEP)
    expect(r.whens).toEqual([])
    await stepped(d, STEP)
    expect([r.whens, r.thens]).toEqual([[{ who: FERN, madeBy: { kind: "written", listener: "ci" as never }, at: FAKE_START + MINUTE + MINUTE / 2 }], []])
    await own(d, fern).store.put("ci", "green")
    await stepped(d, 2 * MINUTE)
    expect(r.thens).toEqual(["green", "green"])
    expect([await own(d, fern).store.get("seen"), await own(d, moss).store.keys()]).toEqual(["green", []])
    expect([d.told, d.reports]).toEqual([[], []])
    await d.stop()
  })

  test("it is kept under its Tendy: after a stop and a start it looks on, on its old timing, and its source, look and store are the Tendy's parts", async () => {
    const fake = fakeWorld(FAKE_START)
    const roster = fakeRoster([entry(HOME, GARDENER, null), fern])
    const r = ran()
    const first = await startOn(fake, roster, quietCode(), YOLO)
    storing(first, r)
    await own(first, fern).listen(LISTENER)
    await own(first, fern).store.put("ci", "green")
    await stepped(first, MINUTE + MINUTE / 2)
    await first.stop()
    fake.clock.advance(MINUTE / 4)
    const second = await startOn(fake, roster, quietCode(), YOLO)
    storing(second, r)
    await stepped(second, MINUTE / 4 - STEP)
    expect(r.whens).toHaveLength(1)
    await stepped(second, STEP)
    expect(r.whens.map((one) => one.at)).toEqual([FAKE_START + MINUTE, FAKE_START + 2 * MINUTE])
    expect(listenerParts(second.writer.doc(), FERN)).toEqual(expect.arrayContaining([lookPart(FERN, "ci" as never), writtenPart(FERN, "ci" as never), partKey(["listeners", "store", FERN, "ci"]), partKey(["listeners", "store", FERN, "seen"])]))
    expect(listenerParts(second.writer.doc(), FERN)).toHaveLength(4)
    await second.stop()
  })

  test("it runs while its Tendy is on the list: ended, it stops and its look goes while its source stays; restored, it is first seen at the restore", async () => {
    const d = await wearing(quietCode(), [fern], YOLO)
    const r = ran()
    storing(d, r)
    await own(d, fern).listen(LISTENER)
    await stepped(d, MINUTE)
    d.roster.remove(FERN)
    await settle()
    await stepped(d, 2 * MINUTE)
    expect([r.whens.length, wornOn(d, FERN)]).toEqual([1, [writtenPart(FERN, "ci" as never)]])
    const restoredAt = d.fake.clock.now()
    d.roster.put(fern)
    await settle()
    await stepped(d, MINUTE)
    expect(r.whens.map((one) => one.at)).toEqual([FAKE_START + MINUTE, restoredAt + MINUTE])
    await d.stop()
  })

  test("only its own Tendy holds it: another Tendy neither lists nor removes it, a tool's or a supervisor's hand adds none, and unlisten ends it and its parts", async () => {
    const d = await wearing(quietCode(), [fern, moss], YOLO)
    const r = ran()
    storing(d, r)
    await own(d, fern).listen(LISTENER)
    const tool = openTend(d.calls.toolHand(HOME, "tally" as never, { kind: "caller" })).tend
    const supervisor = openTend(d.calls.supervisorHand({ role: RoleId.spelled(WATCHER), by: FERN }, { kind: "caller" })).tend
    expect(own(d, moss).listeners()).toEqual([])
    expect(await own(d, moss).unlisten("ci")).toEqual(refused({ kind: "unknown", closest: [] }, "no listener of yours is called ci"))
    expect([await tool.listen(LISTENER), await supervisor.listen(LISTENER), await tool.unlisten("ci")]).toEqual([refused("denied", ONLY), refused("denied", ONLY), refused("denied", ONLY)])
    await stepped(d, MINUTE)
    expect(await own(d, fern).unlisten("ci")).toEqual(done("unlistened", "ci"))
    await stepped(d, 2 * MINUTE)
    expect([r.whens.length, wornOn(d, FERN), own(d, fern).listeners(), d.fake.clock.pending()]).toEqual([1, [], [], []])
    await d.stop()
  })

  test("written again under its id, it is replaced: the new source runs from then on, first seen at the change", async () => {
    const d = await wearing(quietCode(), [fern], YOLO)
    const r = ran()
    const NEWER = "async (tend) => 'newer'"
    storing(d, r)
    teach(d, r, NEWER, async () => null, async () => null)
    await own(d, fern).listen(LISTENER)
    await stepped(d, MINUTE / 2)
    const replacedAt = d.fake.clock.now()
    expect(await own(d, fern).listen({ ...LISTENER, when: NEWER })).toEqual(done("listening", "ci"))
    await stepped(d, MINUTE)
    expect([r.whens.map((one) => one.at), own(d, fern).listeners().map((one) => one.when)]).toEqual([[replacedAt + MINUTE], [NEWER]])
    await d.stop()
  })

  test("a Tendy holds at most 16, and every is at least a second: each refused in words that name the limit", async () => {
    const d = await wearing(quietCode(), [fern], YOLO)
    const fernOwn = own(d, fern)
    const answers = await Promise.all(Array.from({ length: 17 }, (_, at) => fernOwn.listen({ ...LISTENER, id: `l-${String(at).padStart(2, "0")}` })))
    const refusedOnes = answers.filter((answer) => answer.kind === "refused")
    expect([answers.filter((answer) => answer.kind === "done").length, refusedOnes.length]).toEqual([16, 1])
    expect(refusedOnes[0]?.kind === "refused" && refusedOnes[0].refusal.why).toMatch(/^a Tendy holds at most 16 listeners, and you hold 16: remove one with unlisten before you add l-\d\d$/)
    expect(await fernOwn.listen({ ...LISTENER, id: "l-00", every: 2 * MINUTE })).toEqual(done("listening", "l-00"))
    expect(await fernOwn.listen({ ...LISTENER, id: "l-00", every: 999 })).toEqual(refused("invalid", "l-00: every is at least 1000 ms, the shortest a listener may wait between looks, and this one is 999 ms"))
    expect(await fernOwn.listen({ ...LISTENER, id: "l-00", every: 1_000 })).toEqual(done("listening", "l-00"))
    expect(fernOwn.listeners()).toHaveLength(16)
    await d.stop()
  })

  test("a listener that fails tells its Tendy once, naming it as one it wrote, and again only after it has worked and fails again", async () => {
    const d = await wearing(quietCode(), [fern], YOLO)
    const r = ran()
    let failing = true
    teach(
      d,
      r,
      WHEN,
      async () => {
        if (failing) throw new Error("the shelf is gone")
        return null
      },
      async () => null,
    )
    await own(d, fern).listen(LISTENER)
    await stepped(d, 3 * MINUTE)
    expect(d.told).toEqual([{ tendy: FERN, words: "Your listener ci, which you wrote with tendy.listen, crashed: ci crashed while it looked: the source failed: the shelf is gone" }])
    failing = false
    await stepped(d, MINUTE)
    failing = true
    await stepped(d, MINUTE)
    expect([d.told.length, r.whens.length]).toEqual([2, 5])
    await d.stop()
  })

  test("a when that never answers is cut at its deadline and told; a then still running when the next look is due is not started twice", async () => {
    const d = await wearing(quietCode(), [fern, moss], YOLO)
    const r = ran()
    const slow = gate()
    const HANGS = "async () => new Promise(() => {})"
    teach(d, r, HANGS, () => new Promise<Json>(() => {}), async () => null)
    teach(d, r, WHEN, async () => true, async () => {
      await slow.wait
      return null
    })
    await own(d, fern).listen({ ...LISTENER, when: HANGS })
    await own(d, moss).listen({ ...LISTENER, every: MINUTE / 2 })
    await stepped(d, MINUTE + MINUTE / 6)
    expect([r.whens.filter((one) => one.who === MOSS).length, r.thens.length]).toEqual([1, 1])
    slow.open()
    await stepped(d, MINUTE / 3)
    expect(r.thens).toHaveLength(2)
    await stepped(d, 2 * MINUTE)
    expect(d.told.map((one) => [one.tendy, one.words])).toEqual([[FERN, `Your listener ci, which you wrote with tendy.listen, did not answer when it looked, so nothing ran: ci ran past its ${TOOL_DEADLINE_MS / 1000} s deadline`]])
    await d.stop()
  })

  test("a call its role does not pick, made from its source, is refused as the Tendy's own, the Tendy is told, and the listener goes on", async () => {
    const d = await wearing(quietCode(), [fern], YOLO)
    const r = ran()
    const said: string[] = []
    teach(d, r, WHEN, async () => true, async (tend) => {
      const answer = await tend.call("tally.count", {})
      said.push(answer.kind === "refused" ? answer.refusal.why : answer.kind)
      return null
    })
    await own(d, fern).listen(LISTENER)
    await stepped(d, 3 * MINUTE)
    expect(said).toEqual(["watcher does not pick tally.count", "watcher does not pick tally.count", "watcher does not pick tally.count"])
    expect(d.told).toEqual([{ tendy: FERN, words: "Your listener ci, which you wrote with tendy.listen, was refused tally.count: watcher does not pick tally.count" }])
    await d.stop()
  })
})

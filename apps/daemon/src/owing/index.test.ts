import { describe, expect, test } from "bun:test"
import { GARDENER, ProgramName, RoleId, TendyId, type TendyId as Tendy } from "../../../../packages/protocol/src/index"
import { fakeTurnEvents } from "../../../../packages/programs/src/fake"
import type { Route, TurnEvent } from "../../../../packages/programs/src/index"
import { done, queued } from "../../../../packages/tend/src/answers"
import { holding, type Handed } from "../../../../packages/tend/src/holding"
import { PartName, ToolkitId } from "../../../../packages/tend/src/ids"
import { defineRole, defineToolkit } from "../../../../packages/tend/src/index"
import { owedContext, owedReminder, type Missed } from "../../../../packages/tend/src/owing"
import type { RosterEntry } from "../../../../packages/tend/src/ports"
import { CallName } from "../../../../packages/tend/src/ids"
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake"
import { owing } from "./index"

const LEAD = TendyId.spelled("t-lead")
const WORKER = TendyId.spelled("t-worker")
const FINISH = CallName.spelled("chore.finish")
const JOB: Handed = { toolkit: ToolkitId.spelled("chore"), part: PartName.spelled("job"), by: LEAD }

const chore = defineToolkit({
  id: "chore",
  name: "Chore",
  settings: [],
  secrets: [],
  tools: {},
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: { job: { tools: { finish: { says: "Says the job is finished.", input: {}, onlyReads: false, call: async () => done("finished", true) } }, fills: {}, listens: [], skills: [], owes: "chore.finish" } },
  skills: [],
  components: {},
  ended: async () => {},
})

const worker = defineRole({ id: "worker", tools: [], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })

const entry = (id: Tendy, name: string, parent: Tendy | null): RosterEntry => ({ id, name, role: parent === null ? GARDENER : RoleId.spelled("worker"), parent, machine: "local" as RosterEntry["machine"], worktree: null, state: { kind: "idle" }, helping: null, turns: 0, result: null, runsOn: null})

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 10; turn += 1) await new Promise<void>((resolve) => { setImmediate(resolve) })
}

const ON: Route = { program: ProgramName.spelled("stand-in"), credential: { kind: "own" }, model: null, effort: null }

const ENDED_BY_ITSELF: TurnEvent = { kind: "ended", of: "work", how: "itself", on: ON }

const ENDED_STOPPED: TurnEvent = { kind: "ended", of: "work", how: "stopped", on: ON }

const bench = () => {
  const fake = fakeWorld(FAKE_START)
  const turns = fakeTurnEvents()
  const handed = new Map<Tendy, readonly Handed[]>()
  const kept = new Map<Tendy, readonly Missed[]>()
  const told: string[] = []
  const writes: (readonly Missed[])[] = []
  const code = { role: (id: RoleId) => (id === worker.id ? worker : null), toolkit: (id: ToolkitId) => (id === chore.id ? chore : null) }
  const open = () =>
    owing({
      world: fake.world,
      turns,
      roster: () => ({ entries: [entry(LEAD, "lead", null), entry(WORKER, "fern", LEAD)] }),
      holding: holding(() => code, () => [], (one) => handed.get(one.id) ?? []),
      handedTo: (tendy) => handed.get(tendy) ?? [],
      missed: (tendy) => kept.get(tendy) ?? [],
      keepMissed: async (tendy, missed) => {
        writes.push(missed)
        kept.set(tendy, missed)
      },
      remind: async (tendy, words) => {
        told.push(`${tendy} reminded: ${words}`)
        return done("mailed", tendy)
      },
      raise: async (tendy, trouble) => {
        told.push(`${tendy} asked: ${trouble.context}`)
        return queued("the person to answer", { kind: "asks", asks: [] })
      },
      note: async (tendy, words) => {
        told.push(`${tendy} noted: ${words}`)
      },
      report: (what, error) => {
        throw new Error(`${what}: ${String(error)}`)
      },
    })
  let owed = open()
  let life = new AbortController()
  let following = owed.follow(life.signal)
  const stop = async (): Promise<void> => {
    life.abort()
    await following
  }
  const turn = async (...events: readonly TurnEvent[]): Promise<void> => {
    for (const event of events) turns.send(WORKER, event)
    await settle()
  }
  return {
    handed,
    told,
    writes,
    made: (call: CallName) => owed.made(WORKER, call),
    turn,
    stop,
    restart: async () => {
      await stop()
      owed = open()
      life = new AbortController()
      following = owed.follow(life.signal)
    },
  }
}

describe("a call a Tendy's work owes", () => {
  test("a part handed in the middle of a turn brings no reminder at that turn's end, and the next turn that ends by itself without the call is the first counted", async () => {
    const b = bench()
    await b.turn({ kind: "started" })
    b.handed.set(WORKER, [JOB])
    await b.turn(ENDED_BY_ITSELF)
    const handedMidTurn = [...b.told]
    await b.turn({ kind: "started" }, ENDED_BY_ITSELF)
    await b.stop()
    expect([handedMidTurn, b.told]).toEqual([[], [`${WORKER} reminded: ${owedReminder(FINISH)}`]])
  })

  test("a Tendy the person stops twice is reminded of nothing and asked nothing, and the next turn that ends by itself without the call is the first counted", async () => {
    const b = bench()
    b.handed.set(WORKER, [JOB])
    for (let stops = 0; stops < 2; stops += 1) await b.turn({ kind: "started" }, { kind: "stopped", by: { kind: "person" } }, { kind: "interrupted" }, ENDED_STOPPED)
    const stopped = [...b.told]
    await b.turn({ kind: "started" }, ENDED_BY_ITSELF)
    await b.stop()
    expect([stopped, b.told]).toEqual([[], [`${WORKER} reminded: ${owedReminder(FINISH)}`]])
  })

  test("a call made in a turn the person stopped does not pay for the next turn, which ends by itself without it", async () => {
    const b = bench()
    b.handed.set(WORKER, [JOB])
    await b.turn({ kind: "started" })
    b.made(FINISH)
    await b.turn({ kind: "stopped", by: { kind: "person" } }, { kind: "interrupted" }, ENDED_STOPPED)
    await b.turn({ kind: "started" }, ENDED_BY_ITSELF)
    await b.stop()
    expect(b.told).toEqual([`${WORKER} reminded: ${owedReminder(FINISH)}`])
  })

  test("a turn that ends by itself with the call made tells nobody", async () => {
    const b = bench()
    b.handed.set(WORKER, [JOB])
    await b.turn({ kind: "started" })
    b.made(FINISH)
    await b.turn(ENDED_BY_ITSELF)
    await b.stop()
    expect(b.told).toEqual([])
  })

  test("the count is written only when a turn changes it: not after a turn that made the call with nothing counted, once after a turn that missed it, once more when the call clears it", async () => {
    const b = bench()
    b.handed.set(WORKER, [JOB])
    await b.turn({ kind: "started" })
    b.made(FINISH)
    await b.turn(ENDED_BY_ITSELF)
    const afterMade = [...b.writes]
    await b.turn({ kind: "started" }, ENDED_BY_ITSELF)
    const afterMissed = [...b.writes]
    await b.turn({ kind: "started" })
    b.made(FINISH)
    await b.turn(ENDED_BY_ITSELF)
    await b.stop()
    expect([afterMade, afterMissed, b.writes]).toEqual([[], [[{ call: FINISH, missed: 1 }]], [[{ call: FINISH, missed: 1 }], []]])
  })

  test("the turns counted are kept, not held in memory: reminded once, a restart, and the next such turn raises the question; asked, a restart, and a further such turn raises nothing", async () => {
    const b = bench()
    b.handed.set(WORKER, [JOB])
    await b.turn({ kind: "started" }, ENDED_BY_ITSELF)
    await b.restart()
    await b.turn({ kind: "started" }, ENDED_BY_ITSELF)
    await b.restart()
    await b.turn({ kind: "started" }, ENDED_BY_ITSELF)
    await b.stop()
    expect(b.told).toEqual([`${WORKER} reminded: ${owedReminder(FINISH)}`, `${WORKER} asked: ${owedContext("fern", FINISH)}`])
  })
})

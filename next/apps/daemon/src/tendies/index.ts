import {
  closest,
  GARDENER,
  starterBoard,
  TendyId,
  type Answer,
  type At,
  type Refusal,
  type RoleId,
  type Saying,
  type Started,
  type TendyLine,
  type TendyStart,
} from "../../../../packages/protocol/src/index"
import { prompt, type Delivery } from "../../../../packages/programs/src/index"
import { done, refusal, refused } from "../../../../packages/tend/src/answers"
import type { Picks, Roster, RosterEntry } from "../../../../packages/tend/src/ports"
import type { Data, Tendy } from "../../../../packages/view/src/index"
import { localMachine, type World } from "../../../../packages/world/src/index"
import type { Registry } from "../registry/index"
import type { Runs } from "../runs/index"
import type { Turns } from "../turns/index"

export type TendiesOptions = {
  readonly world: World
  readonly registry: Registry
  readonly runs: Runs
  readonly turns: Turns
  readonly touched: () => void
}

type Entry = {
  readonly id: TendyId
  readonly name: string
  readonly role: RoleId
  readonly parent: TendyId | null
  readonly startedAt: At
}

export type Tendies = {
  readonly home: TendyId
  start(start: TendyStart): Promise<Started>
  say(saying: Saying): Promise<Answer>
  roster(): Roster
  picks(): Picks
  lines(): readonly TendyLine[]
  data(): Data
}

export const tendies = (options: TendiesOptions): Tendies => {
  const { world, registry, runs, turns, touched } = options
  const machine = localMachine()
  const at = (): At => new Date(world.clock.now()).toISOString()
  const home: Entry = { id: TendyId.spelled(`t-${world.ids.mint()}`), name: "home", role: GARDENER, parent: null, startedAt: at() }
  const entries: Entry[] = [home]
  let sprouted = 0

  const find = (id: TendyId): Entry | null => entries.find((entry) => entry.id === id) ?? null

  const line = (entry: Entry): TendyLine => ({ id: entry.id, name: entry.name, role: entry.role, parent: entry.parent, machine, supervisors: [], state: turns.state(entry.id) })

  const startRefusal = (start: TendyStart): Refusal | null => {
    if (start.role === GARDENER) return refusal("denied", "exactly one Tendy is the Gardener: the one with no parent")
    if (registry.role(start.role) === null) return refusal({ kind: "unknown", closest: closest(start.role, registry.roles().map((role) => role.id)) }, `no role is called ${start.role}`)
    if (find(start.parent) === null) return refusal({ kind: "unknown", closest: closest(start.parent, entries.map((entry) => entry.id)) }, `no Tendy ${start.parent} is on the roster`)
    if (start.machine !== machine) return refusal("unreachable", `${start.machine} is another machine; starting a Tendy there is not wired yet`)
    return null
  }

  const start = async (start: TendyStart): Promise<Started> => {
    const refusing = startRefusal(start)
    if (refusing !== null) return { kind: "refused", refusal: refusing }
    sprouted += 1
    const entry: Entry = { id: TendyId.spelled(`t-${world.ids.mint()}`), name: `${start.role} ${sprouted}`, role: start.role, parent: start.parent, startedAt: at() }
    entries.push(entry)
    const launched = await runs.launch({ tendy: entry.id, skills: registry.role(start.role)!.skills, brief: start.brief })
    if (launched.kind === "refused") {
      entries.splice(entries.indexOf(entry), 1)
      return { kind: "refused", refusal: refusal("unreachable", launched.why) }
    }
    touched()
    return { kind: "started", tendy: entry.id }
  }

  const deliveryFor = (tendy: TendyId, words: string): Delivery | null => {
    if (!turns.running(tendy)) return prompt(words)
    const can = runs.can()
    if (can.steer) return { ...prompt(words), mode: "steer" }
    if (can.queue) return { ...prompt(words), mode: "queue" }
    return null
  }

  const say = async (saying: Saying): Promise<Answer> => {
    const entry = find(saying.tendy)
    if (entry === null) return refused({ kind: "unknown", closest: closest(saying.tendy, entries.map((one) => one.id)) }, `no Tendy ${saying.tendy} is on the roster`)
    if (entry.parent === null) return refused("unreachable", "Home's Tendy runs no program yet")
    const delivery = deliveryFor(entry.id, saying.words)
    if (delivery === null) return refused("unreachable", `${entry.name} is in a turn and ${runs.program()} takes nothing more until it ends`)
    const delivered = await runs.deliver(entry.id, delivery)
    if (delivered.kind === "gone") return refused("gone", `${entry.name}'s run has ended`)
    if (delivered.kind !== "taken") return refused("unreachable", `${runs.program()} did not take the words: ${delivered.kind === "refused" ? delivered.why : delivered.kind}`)
    turns.said(entry.id, saying.words)
    return done("said", entry.id)
  }

  const rosterEntry = (entry: Entry): RosterEntry => ({ id: entry.id, name: entry.name, role: entry.role, parent: entry.parent, host: machine, worktree: null, state: turns.state(entry.id), helping: null })

  const tendyOf = (entry: Entry): Tendy => ({
    ...line(entry),
    line: turns.line(entry.id),
    startedAt: entry.startedAt,
    activeAt: entry.startedAt,
    board: starterBoard(registry.role(entry.role)?.template ?? "blank"),
  })

  return {
    home: home.id,
    start,
    say,
    roster: () => ({ entries: entries.map(rosterEntry) }),
    picks: () => new Map(),
    lines: () => entries.map(line),
    data: () => ({ roles: registry.roles(), tendies: entries.map(tendyOf), asks: [], drawn: [], pages: [], threads: [], published: [] }),
  }
}

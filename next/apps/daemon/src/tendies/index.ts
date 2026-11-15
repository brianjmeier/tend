import {
  closest,
  GARDENER,
  starterBoard,
  TendyId,
  type Answer,
  type At,
  type ProgramName,
  type Refusal,
  type RoleId,
  type Saying,
  type TendyLine,
  type TendyStart,
  type WorkState,
} from "../../../../packages/protocol/src/index"
import { done, queued, refusal, refused } from "../../../../packages/tend/src/answers"
import type { Picks, Roster, RosterEntry } from "../../../../packages/tend/src/ports"
import type { Data, Tendy } from "../../../../packages/view/src/index"
import { localMachine, type World } from "../../../../packages/world/src/index"
import type { Models } from "../models/index"
import type { Registry } from "../registry/index"
import type { Runs } from "../runs/index"
import type { Conversations, Delivered } from "../turns/index"

export type TendiesOptions = {
  readonly world: World
  readonly registry: () => Registry
  readonly program: ProgramName
  readonly models: Pick<Models, "resolveSpawn">
  readonly runs: Pick<Runs, "launch">
  readonly conversations: Pick<Conversations, "of" | "said">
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
  start(start: TendyStart): Promise<Answer>
  say(saying: Saying): Promise<Answer>
  state(tendy: TendyId): WorkState
  roster(): Roster
  picks(): Picks
  lines(): readonly TendyLine[]
  data(): Data
}

const HELD: Readonly<Record<Extract<Delivered, { readonly kind: "held" }>["why"], (name: string) => string>> = {
  stopped: (name) => `you to resume ${name}, which you stopped`,
  stopping: (name) => `${name}'s turn to finish stopping`,
  compacting: (name) => `${name} to finish compacting its conversation`,
  switching: (name) => `${name} to finish switching its program`,
}

export const tendies = (options: TendiesOptions): Tendies => {
  const { world, registry, program, models, runs, conversations, touched } = options
  const machine = localMachine()
  const at = (): At => new Date(world.clock.now()).toISOString()
  const home: Entry = { id: TendyId.spelled(`t-${world.ids.mint()}`), name: "home", role: GARDENER, parent: null, startedAt: at() }
  const entries: Entry[] = [home]
  let sprouted = 0

  const find = (id: TendyId): Entry | null => entries.find((entry) => entry.id === id) ?? null

  const state = (tendy: TendyId): WorkState => conversations.of(tendy)?.state() ?? { kind: "idle" }

  const line = (entry: Entry): TendyLine => ({ id: entry.id, name: entry.name, role: entry.role, parent: entry.parent, machine, supervisors: [], state: state(entry.id) })

  const startRefusal = (start: TendyStart): Refusal | null => {
    if (start.role === GARDENER) return refusal("denied", "exactly one Tendy is the Gardener: the one with no parent")
    if (registry().role(start.role) === null) return refusal({ kind: "unknown", closest: closest(start.role, registry().roles().map((role) => role.id)) }, `no role is called ${start.role}`)
    if (find(start.parent) === null) return refusal({ kind: "unknown", closest: closest(start.parent, entries.map((entry) => entry.id)) }, `no Tendy ${start.parent} is on the roster`)
    if (start.machine !== machine) return refusal("unreachable", `${start.machine} is another machine; starting a Tendy there is not wired yet`)
    return null
  }

  const start = async (start: TendyStart): Promise<Answer> => {
    const refusing = startRefusal(start)
    if (refusing !== null) return { kind: "refused", refusal: refusing }
    const spawn = models.resolveSpawn(start.role, program, null, null)
    if (spawn.kind === "refused") return { kind: "refused", refusal: spawn.refusal }
    sprouted += 1
    const entry: Entry = { id: TendyId.spelled(`t-${world.ids.mint()}`), name: `${start.role} ${sprouted}`, role: start.role, parent: start.parent, startedAt: at() }
    entries.push(entry)
    const launched = await runs.launch({ tendy: entry.id, skills: registry().role(start.role)!.skills, brief: start.brief, route: spawn.route })
    if (launched.kind === "refused") {
      entries.splice(entries.indexOf(entry), 1)
      return { kind: "refused", refusal: refusal("unreachable", launched.why) }
    }
    touched()
    return done("started", entry.id)
  }

  const answered = (entry: Entry, delivered: Delivered): Answer => {
    if (delivered.kind === "started" || delivered.kind === "steered") return done("said", entry.id)
    if (delivered.kind === "queued") return queued(`${entry.name}'s turn running now to end`, "delivery")
    if (delivered.kind === "refused") return { kind: "refused", refusal: delivered.refusal }
    return queued(HELD[delivered.why](entry.name), "delivery")
  }

  const say = async (saying: Saying): Promise<Answer> => {
    const entry = find(saying.tendy)
    if (entry === null) return refused({ kind: "unknown", closest: closest(saying.tendy, entries.map((one) => one.id)) }, `no Tendy ${saying.tendy} is on the roster`)
    if (entry.parent === null) return refused("unreachable", "Home's Tendy runs no program yet")
    const conversation = conversations.of(entry.id)
    if (conversation === null) return refused("gone", `${entry.name}'s run has ended`)
    return answered(entry, await conversation.deliver({ by: { kind: "person" }, words: saying.words, kind: "words" }))
  }

  const rosterEntry = (entry: Entry): RosterEntry => ({ id: entry.id, name: entry.name, role: entry.role, parent: entry.parent, machine, worktree: null, state: state(entry.id), helping: null })

  const tendyOf = (entry: Entry): Tendy => ({
    ...line(entry),
    line: conversations.said(entry.id),
    startedAt: entry.startedAt,
    activeAt: entry.startedAt,
    board: starterBoard(registry().role(entry.role)?.template ?? "blank"),
  })

  return {
    home: home.id,
    start,
    say,
    state,
    roster: () => ({ entries: entries.map(rosterEntry) }),
    picks: () => new Map(),
    lines: () => entries.map(line),
    data: () => ({ roles: registry().roles(), tendies: entries.map(tendyOf), asks: [], drawn: [], pages: [], threads: [], published: [] }),
  }
}

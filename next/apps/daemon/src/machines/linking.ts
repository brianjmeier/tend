import { closest, type Answer, type At, type Json, type MachineLink, type MachinePress } from "../../../../packages/protocol/src/index"
import type { Pipe } from "../../../../packages/pipe/src/index"
import { done, refused } from "../../../../packages/tend/src/answers"
import type { MachineId, World } from "../../../../packages/world/src/index"
import type { HomeServes, Link, LinkCredential, LinkState } from "../link/index"
import type { Report } from "../scope/task"
import { linksServing } from "./index"
import type { Listings } from "./listings"
import { readLinked } from "./linked"
import { press, wireLink } from "./press"
import { keepStarted, startFar, type FarCommand } from "./start"

export type LinkingOptions = {
  readonly credential: LinkCredential
  readonly serves: HomeServes
  readonly reach: (alias: string) => Pipe
  readonly far: FarCommand
  readonly world: Pick<World, "clock" | "ids">
  readonly report: Report
  readonly life: AbortSignal
  readonly listings: Pick<Listings, "follow" | "keepOnly">
}

export type Linking = {
  follow(value: Json): Promise<Answer>
  link(machine: MachineId): Link | null
  links(): readonly MachineLink[]
  press(pressed: MachinePress): Promise<Answer>
}

type Kept = {
  readonly alias: string
  readonly link: Link
  readonly keeping: AbortController
  start(signal: AbortSignal): Promise<Answer>
  starting: boolean
  seen: At | null
}

export const linking = (options: LinkingOptions): Linking => {
  const { credential, serves, reach, far, world, report, life, listings } = options
  const links = linksServing(credential, serves, world, report, life)
  const kept = new Map<MachineId, Kept>()
  let following: Promise<unknown> = Promise.resolve()

  const unlink = (machine: MachineId, was: Kept): void => {
    was.keeping.abort()
    links.remove(machine)
    kept.delete(machine)
  }

  const linkNew = (machine: MachineId, alias: string): void => {
    const pipe = reach(alias)
    const added = links.add(machine, pipe)
    const keeping = new AbortController()
    const signal = AbortSignal.any([life, keeping.signal])
    const one: Kept = {
      alias,
      link: added,
      keeping,
      starting: false,
      seen: null,
      start: async (by) => {
        one.starting = true
        try {
          return await startFar(pipe, machine, far, credential, world.clock, by)
        } finally {
          one.starting = false
        }
      },
    }
    let was: LinkState = added.state()
    added.watch((next) => {
      if (next.kind === "connected" || was.kind === "connected") one.seen = next.since
      was = next
    }, signal)
    kept.set(machine, one)
    listings.follow(machine, added, signal)
    void keepStarted(machine, added, one.start, world.clock, report, signal).catch((error: unknown) => report(`keeping the daemon on ${machine} started failed`, error))
  }

  const followNow = async (value: Json): Promise<Answer> => {
    const read = readLinked(value)
    if (read.kind === "refused") return refused("invalid", read.why)
    for (const [machine, was] of [...kept]) {
      if (read.linked.get(machine) !== was.alias) unlink(machine, was)
    }
    await listings.keepOnly([...read.linked.keys()])
    for (const [machine, alias] of read.linked) {
      if (!kept.has(machine)) linkNew(machine, alias)
    }
    return done("linked", [...read.linked.keys()])
  }

  return {
    follow: (value) => {
      const next = following.then(() => followNow(value))
      following = next.catch(() => undefined)
      return next
    },
    link: (machine) => links.get(machine),
    links: () => [...kept].map(([machine, one]) => ({ machine, link: wireLink(one.link.state()), seen: one.seen })),
    press: async (pressed) => {
      const machine = pressed.machine as MachineId
      const one = kept.get(machine)
      if (one === undefined) return refused({ kind: "unknown", closest: closest(pressed.machine, kept.keys()) }, `Tend links no machine ${pressed.machine}`)
      return press(pressed.verb, { machine, link: one.link, starting: one.starting, restart: () => one.start(one.keeping.signal) })
    },
  }
}

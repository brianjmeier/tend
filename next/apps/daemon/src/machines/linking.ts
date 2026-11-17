import { BuildId, closest, decodeWith, type Answer, type Hand, type Json, type MachineEntry, type MachineLink, type MachinePress } from "../../../../packages/protocol/src/index"
import type { Pipe } from "../../../../packages/pipe/src/index"
import { done, refused } from "../../../../packages/tend/src/answers"
import type { MachineId, World } from "../../../../packages/world/src/index"
import type { Entry } from "../diagnostics/index"
import type { Link, LinkCredential, LinkState, Served } from "../link/index"
import type { Report } from "../scope/task"
import { heardOver, type Heard } from "./heard"
import { linksServing } from "./index"
import type { Listings } from "./listings"
import { readLinked } from "./linked"
import { press, wireLink } from "./press"
import { keepStarted, startFar, type FarCommand } from "./start"

export type LinkingOptions = {
  readonly credential: LinkCredential
  readonly serves: Served
  readonly reach: (alias: string) => Pipe
  readonly far: FarCommand
  readonly world: Pick<World, "clock" | "ids">
  readonly report: Report
  readonly life: AbortSignal
  readonly listings: Pick<Listings, "follow" | "keepOnly">
  readonly build: BuildId
  readonly log: (entry: Entry) => void
  readonly touched: () => void
}

export const FAR_BUILD = "daemon.build"

export type Linking = {
  follow(value: Json): Promise<Answer>
  link(machine: MachineId): Link | null
  links(): readonly MachineLink[]
  entries(): readonly MachineEntry[]
  press(pressed: MachinePress): Promise<Answer>
}

type Kept = {
  readonly alias: string
  readonly link: Link
  readonly keeping: AbortController
  start(signal: AbortSignal): Promise<Answer>
  starting: boolean
  readonly heard: Heard
  build: BuildId | null
}

const TEND: Hand = { kind: "tend" }

export const linking = (options: LinkingOptions): Linking => {
  const { credential, serves, reach, far, world, report, life, listings, build, log, touched } = options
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
      heard: heardOver(machine, added, touched, signal),
      build: null,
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
    let connection = 0
    const hear = async (heard: number): Promise<void> => {
      const asked = await added.request(world.ids.mint(), TEND, FAR_BUILD, {}, signal)
      if (heard !== connection || signal.aborted) return
      const read = asked.kind === "fault" ? ({ kind: "refused", why: asked.fault.reason } as const) : decodeWith(BuildId, asked.value)
      if (read.kind === "refused") {
        report(`${machine} did not say which build it runs`, new Error(read.why))
        return
      }
      one.build = read.value
      if (read.value !== build) log({ kind: "link", reason: "another build", subject: machine, words: `${machine} runs build ${read.value}, and Home runs ${build}` })
    }
    added.watch((next) => {
      if (next.kind === "connected" && was.kind !== "connected") {
        connection += 1
        void hear(connection).catch((error: unknown) => report(`hearing which build ${machine} runs failed`, error))
      }
      if (next.kind !== "connected") one.build = null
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
    links: () => [...kept].map(([machine, one]) => ({ machine, link: wireLink(one.link.state()), seen: one.heard.seen(), build: one.build })),
    entries: () => [...kept.values()].map((one) => one.heard.entry()),
    press: async (pressed) => {
      const machine = pressed.machine as MachineId
      const one = kept.get(machine)
      if (one === undefined) return refused({ kind: "unknown", closest: closest(pressed.machine, kept.keys()) }, `Tend links no machine ${pressed.machine}`)
      return press(pressed.verb, { machine, link: one.link, starting: one.starting, restart: () => one.start(one.keeping.signal) })
    },
  }
}

import { BuildId, closest, decodeWith, type Answer, type Hand, type Json, type MachineEntry, type MachineLink, type MachinePress, type MachineStart } from "../../../../packages/protocol/src/index"
import type { Pipe } from "../../../../packages/pipe/src/index"
import { done, refused } from "../../../../packages/tend/src/answers"
import type { MachineId, World } from "../../../../packages/world/src/index"
import type { Entry } from "../diagnostics/index"
import type { Link, LinkCredential, LinkState, Served } from "../link/index"
import type { Report } from "../scope/task"
import { heardOver, type Heard, type HeardKept } from "./heard"
import { linksServing } from "./index"
import type { Listings } from "./listings"
import { readLinked } from "./linked"
import { press, wireLink } from "./press"
import { keepStarted, startFar, type FarCommand } from "./start"

export type Ready = { readonly kind: "ready"; readonly far: FarCommand } | { readonly kind: "refused"; readonly why: string }

export type Swept = { readonly kind: "done" } | { readonly kind: "refused"; readonly why: string }

export type Reached = {
  readonly pipe: Pipe
  readonly otherBuild: "logged" | "replaced"
  ready(doing: (start: MachineStart) => void, signal: AbortSignal): Promise<Ready>
  linked(signal: AbortSignal): Promise<Swept>
}

export const toldReach = (reach: (alias: string) => Pipe, far: FarCommand) => (_machine: MachineId, alias: string): Reached => ({
  pipe: reach(alias),
  otherBuild: "logged",
  ready: async () => ({ kind: "ready", far }),
  linked: async () => ({ kind: "done" }),
})

export type LinkingOptions = {
  readonly credential: LinkCredential
  readonly serves: Served
  readonly reach: (machine: MachineId, alias: string) => Reached
  readonly world: Pick<World, "clock" | "ids">
  readonly report: Report
  readonly life: AbortSignal
  readonly listings: Pick<Listings, "follow" | "keepOnly">
  readonly heard: HeardKept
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
  connected(heard: () => void, signal: AbortSignal): void
}

export const hearing = (): { readonly connected: Linking["connected"]; readonly tell: () => void } => {
  const hearers = new Set<() => void>()
  return {
    connected: (heard, signal) => {
      if (signal.aborted) return
      hearers.add(heard)
      signal.addEventListener("abort", () => hearers.delete(heard), { once: true })
    },
    tell: () => hearers.forEach((heard) => heard()),
  }
}

type Kept = {
  readonly alias: string
  readonly link: Link
  readonly keeping: AbortController
  start(signal: AbortSignal): Promise<Answer>
  starting: boolean
  readonly heard: Heard
  build: BuildId | null
  doing: MachineStart
  replacedFrom: BuildId | null
}

const TEND: Hand = { kind: "tend" }

export const linking = (options: LinkingOptions): Linking => {
  const { credential, serves, reach, world, report, life, listings, heard, build, log, touched } = options
  const links = linksServing(credential, serves, world, report, life)
  const kept = new Map<MachineId, Kept>()
  const connects = hearing()
  let following: Promise<unknown> = Promise.resolve()

  const unlink = (machine: MachineId, was: Kept): void => {
    was.keeping.abort()
    links.remove(machine)
    kept.delete(machine)
  }

  const linkNew = (machine: MachineId, alias: string): void => {
    const reached = reach(machine, alias)
    const { pipe } = reached
    const added = links.add(machine, pipe)
    const keeping = new AbortController()
    const signal = AbortSignal.any([life, keeping.signal])
    const one: Kept = {
      alias,
      link: added,
      keeping,
      starting: false,
      heard: heardOver(machine, added, touched, signal, heard, report, true),
      build: null,
      doing: { kind: "steady" },
      replacedFrom: null,
      start: async (by) => {
        one.starting = true
        try {
          doing({ kind: "asking" })
          const ready = await reached.ready(doing, by)
          if (ready.kind === "refused") {
            doing({ kind: "failed", why: ready.why })
            return refused("invalid", ready.why)
          }
          doing({ kind: "starting" })
          const answer = await startFar(pipe, machine, ready.far, credential, world.clock, by)
          doing(answer.kind === "refused" ? { kind: "failed", why: answer.refusal.why } : { kind: "steady" })
          return answer
        } finally {
          one.starting = false
        }
      },
    }
    const doing = (start: MachineStart): void => {
      one.doing = start
    }
    const replace = (other: BuildId): void => {
      if (reached.otherBuild !== "replaced" || one.starting) return
      if (one.replacedFrom === other) {
        report(`the build of the machine you sit at did not take the place of another on ${machine}`, new Error(`${machine} still runs build ${other} after the machine you sit at put ${build} there and started it`))
        return
      }
      one.replacedFrom = other
      void one.start(signal).then((answer) => {
        if (answer.kind === "refused" && !signal.aborted) report(`the build of the machine you sit at was not put in place of another on ${machine}`, new Error(answer.refusal.why))
      }, (error: unknown) => report(`putting the build of the machine you sit at in place of another on ${machine} failed`, error))
    }
    const sweep = (): void => {
      void reached.linked(signal).then((swept) => {
        if (swept.kind === "refused" && !signal.aborted) report(`the builds the machine you sit at no longer runs were left on ${machine}`, new Error(swept.why))
      }, (error: unknown) => report(`removing the builds the machine you sit at no longer runs from ${machine} failed`, error))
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
      if (read.value === build) {
        one.replacedFrom = null
        sweep()
        return
      }
      log({ kind: "link", reason: "another build", subject: machine, words: `${machine} runs build ${read.value}, and the machine you sit at runs ${build}` })
      replace(read.value)
    }
    added.watch((next) => {
      if (next.kind === "connected" && was.kind !== "connected") {
        connection += 1
        void hear(connection).catch((error: unknown) => report(`hearing which build ${machine} runs failed`, error))
        connects.tell()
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
    await heard.keepOnly([...read.linked.keys()])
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
    links: () => [...kept].map(([machine, one]) => ({ machine, host: one.alias, link: wireLink(one.link.state()), seen: one.heard.seen(), build: one.build, start: one.doing })),
    entries: () => [...kept.values()].map((one) => one.heard.entry()),
    press: async (pressed) => {
      const machine = pressed.machine as MachineId
      const one = kept.get(machine)
      if (one === undefined) return refused({ kind: "unknown", closest: closest(pressed.machine, kept.keys()) }, `Tend links no machine ${pressed.machine}`)
      return press(pressed.verb, { machine, link: one.link, starting: one.starting, restart: () => one.start(one.keeping.signal) })
    },
    connected: connects.connected,
  }
}

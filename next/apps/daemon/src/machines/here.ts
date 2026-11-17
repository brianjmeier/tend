import { closest, HOME_MACHINE, type Answer, type BuildId, type Json, type MachineEntry, type MachineLink, type MachinePress } from "../../../../packages/protocol/src/index"
import type { Pipe } from "../../../../packages/pipe/src/index"
import { done, refused } from "../../../../packages/tend/src/answers"
import type { MachineId, World } from "../../../../packages/world/src/index"
import type { Entry } from "../diagnostics/index"
import { mintLinkCredential, type Link, type LinkCredential, type Served } from "../link/index"
import type { Report } from "../scope/task"
import { heardOver, unheard, type Heard } from "./heard"
import { MACHINES_LINKED, readLinked } from "./linked"
import { linking } from "./linking"
import type { Listings } from "./listings"
import type { FarCommand } from "./start"

const HOME = HOME_MACHINE as MachineId

export type Told = { readonly kind: "told"; readonly far: FarCommand; readonly reach: (alias: string) => Pipe } | { readonly kind: "not-told" }

export type ThisMachine =
  | { readonly kind: "home"; readonly far: Told }
  | { readonly kind: "linked"; readonly machine: MachineId; readonly credential: LinkCredential; readonly askToStop: (pid: number) => void }

export const machineOf = (here: ThisMachine): MachineId => (here.kind === "home" ? HOME : here.machine)

export type Machines = {
  link(machine: MachineId): Link | null
  refusal(value: Json): string | null
  follow(value: Json): Promise<Answer>
  start(value: Json): Promise<void>
  links(): readonly MachineLink[]
  entries(): readonly MachineEntry[]
  reaches(): readonly MachineId[]
  press(pressed: MachinePress): Promise<Answer>
}

export type MachinesOptions = {
  readonly world: Pick<World, "clock" | "ids" | "random">
  readonly report: Report
  readonly life: AbortSignal
  readonly listings: Pick<Listings, "follow" | "keepOnly">
  readonly serves: Served
  readonly upward: () => Link | null
  readonly build: BuildId
  readonly log: (entry: Entry) => void
  readonly touched: () => void
}

const UNTOLD = "this daemon was started without --far, so it does not know how a linked machine runs Tend and links none"

const AT_START = `${MACHINES_LINKED} as it stands is not followed`

const shapeRefusal = (value: Json): string | null => {
  const read = readLinked(value)
  return read.kind === "refused" ? read.why : null
}

const ownEntry: MachineEntry = { kind: "here", machine: HOME }

const told = (far: Extract<Told, { readonly kind: "told" }>, options: MachinesOptions): Machines => {
  const { world, report, life, listings, serves, build, log, touched } = options
  const linked = linking({ credential: mintLinkCredential(world), serves, reach: far.reach, far: far.far, world, report, life, listings, build, log, touched })
  return {
    link: linked.link,
    refusal: shapeRefusal,
    follow: linked.follow,
    start: async (value) => {
      const followed = await linked.follow(value)
      if (followed.kind === "refused") report(AT_START, new Error(followed.refusal.why))
    },
    links: linked.links,
    entries: () => [ownEntry, ...linked.entries()],
    reaches: () => linked.links().map((one) => one.machine as MachineId),
    press: linked.press,
  }
}

const untoldRefusal = (value: Json): string | null => {
  const read = readLinked(value)
  if (read.kind === "refused") return read.why
  return read.linked.size > 0 ? `${MACHINES_LINKED} names ${[...read.linked.keys()].join(", ")}, but ${UNTOLD}` : null
}

const untold = (report: Report, listings: Pick<Listings, "keepOnly">): Machines => ({
  link: () => null,
  refusal: untoldRefusal,
  follow: async () => done("linked", []),
  start: async (value) => {
    await listings.keepOnly([])
    const why = untoldRefusal(value)
    if (why !== null) report(AT_START, new Error(why))
  },
  links: () => [],
  entries: () => [ownEntry],
  reaches: () => [],
  press: async (pressed) => refused({ kind: "unknown", closest: closest(pressed.machine, []) }, `Tend links no machine ${pressed.machine}: ${UNTOLD}`),
})

const elsewhere = (machine: MachineId, { upward, listings, life, touched }: MachinesOptions): Machines => {
  const away = `links run from Home, and this daemon is ${machine}'s`
  let home: Heard | null = null
  return {
    link: (to) => (to === HOME ? upward() : null),
    refusal: () => `${MACHINES_LINKED} is not written here: ${away}`,
    follow: async () => refused("invalid", `${MACHINES_LINKED} is not followed here: ${away}`),
    start: async () => {
      const up = upward()
      if (up === null) return
      home = heardOver(HOME, up, touched, life)
      listings.follow(HOME, up, life)
    },
    links: () => [],
    entries: () => [{ kind: "here", machine }, home === null ? unheard(HOME) : home.entry()],
    reaches: () => [HOME],
    press: async (pressed) => refused("invalid", `${pressed.machine} is not pressed here: ${away}`),
  }
}

export const machinesHere = (here: ThisMachine, options: MachinesOptions): Machines => {
  if (here.kind === "linked") return elsewhere(here.machine, options)
  if (here.far.kind === "told") return told(here.far, options)
  return untold(options.report, options.listings)
}

export const handedCredential = (here: ThisMachine): LinkCredential | null => (here.kind === "linked" ? here.credential : null)

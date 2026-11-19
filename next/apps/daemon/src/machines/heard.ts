import { at, decodeWith, list, struct, text, type At, type Json, type MachineEntry, type MachineReach } from "../../../../packages/protocol/src/index"
import type { MachineId } from "../../../../packages/world/src/index"
import type { Link, LinkState } from "../link/index"
import type { Report } from "../scope/task"
import { parsePartKey, type PartKey, type Writer } from "../state/index"

export const HEARD = parsePartKey("machines/heard") as PartKey

export type Heard = {
  seen(): At | null
  entry(): MachineEntry
}

export type HeardKept = {
  seen(machine: MachineId): At | null
  keep(machine: MachineId, seen: At): Promise<void>
  keepOnly(machines: readonly MachineId[]): Promise<void>
}

type Kept = { readonly machine: string; readonly seen: At }

const keptTimes = list(struct<Kept>({ machine: text, seen: at }))

export const heardKept = (writer: Writer, report: Report): HeardKept => {
  const read = decodeWith(keptTimes, writer.doc().part(HEARD) ?? [])
  if (read.kind === "refused") report(`the times the links were last heard, kept at ${HEARD}, do not read, so this daemon starts with none`, new Error(read.why))
  let times: readonly Kept[] = read.kind === "decoded" ? read.value : []

  const written = async (next: readonly Kept[]): Promise<void> => {
    times = next
    await writer.commit(() => new Map<PartKey, Json | null>([[HEARD, times.length === 0 ? null : (times as unknown as Json)]]))
  }

  return {
    seen: (machine) => times.find((one) => one.machine === machine)?.seen ?? null,
    keep: (machine, seen) => written([...times.filter((one) => one.machine !== machine), { machine, seen }]),
    keepOnly: async (machines) => {
      const left = times.filter((one) => machines.includes(one.machine as MachineId))
      if (left.length !== times.length) await written(left)
    },
  }
}

const isConnected = (state: LinkState): boolean => state.kind === "connected"

const TRYING: MachineReach = { kind: "trying" }

const reachOf = (state: LinkState, was: MachineReach, alerting: boolean): MachineReach => {
  if (state.kind === "connected") return TRYING
  if (state.kind === "down") return { kind: "down", since: state.since, cause: state.cause, alerting }
  if (state.kind === "signed-out") return { kind: "signedOut", since: state.since, cause: state.cause, alerting }
  return was
}

const alerted = (reach: MachineReach): MachineReach => (reach.kind === "trying" ? reach : { ...reach, alerting: true })

const alertingIn = (reach: MachineReach): boolean => reach.kind !== "trying" && reach.alerting

const sameEntry = (one: MachineEntry, other: MachineEntry): boolean => JSON.stringify(one) === JSON.stringify(other)

export const heardOver = (machine: MachineId, link: Link, touched: () => void, signal: AbortSignal, kept: HeardKept, report: Report, redials: boolean): Heard => {
  let was = link.state()
  let seen: At | null = isConnected(was) ? was.since : kept.seen(machine)
  let reach = reachOf(was, TRYING, false)
  const entry = (): MachineEntry => (isConnected(was) ? { kind: "connected", machine } : { kind: "notConnected", machine, lastConnected: seen, reach, redials })
  const changed = (change: () => void): void => {
    const before = entry()
    change()
    if (!sameEntry(before, entry())) touched()
  }
  link.watch((next) => changed(() => {
    if (isConnected(next) !== isConnected(was)) {
      seen = next.since
      void kept.keep(machine, next.since).catch((error: unknown) => report(`the time ${machine} was last heard was not kept, so a restart shows it as not heard from yet`, error))
    }
    was = next
    reach = reachOf(next, reach, alertingIn(reach))
  }), signal)
  link.away(() => changed(() => {
    reach = alerted(reach)
  }), signal)
  return {
    seen: () => seen,
    entry,
  }
}

export const unheard = (machine: MachineId): MachineEntry => ({ kind: "notConnected", machine, lastConnected: null, reach: TRYING, redials: false })

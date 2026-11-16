import { at, decodeGardenBoard, decodeWith, list, nullable, RoleId, struct, TendyId, text, workState, type Decoder, type GardenBoard, type Hand, type Json } from "../../../../packages/protocol/src/index"
import { tendiesNamed } from "../../../../packages/tend/src/ports"
import type { Tendy } from "../../../../packages/view/src/index"
import { sleep, type MachineId, type Timers } from "../../../../packages/world/src/index"
import type { Link } from "../link/index"
import { partKey } from "../runtime/stores"
import type { Report } from "../scope/task"
import type { PartKey, Writer } from "../state/index"

export const FAR_LISTED = "tendies.listed"

export const READ_AGAIN_MS = 5_000

export type FarEnded = { readonly machine: MachineId; readonly name: string }

export type Listed = {
  tendies(): readonly Tendy[]
  ended(tendy: TendyId): FarEnded | null
  endedNamed(ref: string): boolean
}

export type Listings = Listed & {
  follow(machine: MachineId, link: Link, signal: AbortSignal): void
  keepOnly(machines: readonly MachineId[]): Promise<void>
}

export type ListingsOptions = {
  readonly writer: Writer
  readonly clock: Timers
  readonly report: Report
  readonly touched: () => void
  readonly stopping: AbortSignal
}

type Kept = { readonly machine: string; readonly tendies: readonly Tendy[] }

const gardenBoard: Decoder<GardenBoard> = { decode: decodeGardenBoard }

export const farTendy = struct<Tendy>({
  id: TendyId,
  name: text,
  role: RoleId,
  parent: nullable(TendyId),
  machine: text,
  supervisors: list(RoleId),
  helping: nullable(RoleId),
  state: workState,
  line: text,
  startedAt: at,
  activeAt: at,
  board: gardenBoard,
})

const keptCodec = struct<Kept>({ machine: text, tendies: list(farTendy) })

const LISTED = ["machines", "listed"]

const PREFIX = `${partKey(LISTED)}/`

const keyOf = (machine: MachineId): PartKey => partKey([...LISTED, machine])

const HOME_READS: Hand = { kind: "tend" }

export const listings = (options: ListingsOptions): Listings => {
  const { writer, clock, report, touched, stopping } = options
  const held = new Map<MachineId, readonly Tendy[]>()
  const ended = new Map<TendyId, FarEnded>()

  const doc = writer.doc()
  doc.keys().filter((key) => key.startsWith(PREFIX)).forEach((key) => {
    const read = decodeWith(keptCodec, doc.part(key))
    if (read.kind === "decoded") held.set(read.value.machine as MachineId, read.value.tendies)
    else report(`the last listing kept at ${key} does not read, so it is not shown`, new Error(read.why))
  })

  const keep = async (machine: MachineId, tendies: readonly Tendy[]): Promise<void> => {
    const was = held.get(machine) ?? []
    if (JSON.stringify(was) === JSON.stringify(tendies)) return
    await writer.commit(() => new Map<PartKey, Json | null>([[keyOf(machine), { machine, tendies } as unknown as Json]]))
    held.set(machine, tendies)
    was.filter((one) => !tendies.some((now) => now.id === one.id)).forEach((one) => ended.set(one.id, { machine, name: one.name }))
    touched()
  }

  const readOnce = async (machine: MachineId, link: Link, signal: AbortSignal): Promise<boolean> => {
    const forwarded = await link.request(HOME_READS, FAR_LISTED, {}, signal).catch(() => null)
    if (forwarded === null || forwarded.kind === "fault" || signal.aborted) return signal.aborted
    const read = decodeWith(list(farTendy), forwarded.value)
    if (read.kind === "refused") {
      report(`${machine} listed its Tendies in a shape Home does not read`, new Error(read.why))
      return false
    }
    await keep(machine, read.value.filter((one) => one.machine === machine))
    return true
  }

  const follow = (machine: MachineId, link: Link, linked: AbortSignal): void => {
    const signal = AbortSignal.any([linked, stopping])
    let wanted = false
    let reading = false
    let waiting: AbortController | null = null
    let streaming: AbortController | null = null

    const readAll = async (): Promise<void> => {
      reading = true
      try {
        while (wanted && !signal.aborted) {
          wanted = false
          if (!(await readOnce(machine, link, signal))) {
            wanted = true
            const wait = new AbortController()
            waiting = wait
            await sleep(clock, READ_AGAIN_MS, AbortSignal.any([signal, wait.signal])).catch(() => undefined)
            waiting = null
          }
        }
      } finally {
        reading = false
      }
    }

    const want = (): void => {
      wanted = true
      waiting?.abort()
      if (!reading) void readAll().catch((error: unknown) => report(`reading the Tendies of ${machine} failed`, error))
    }

    const stream = (): void => {
      streaming?.abort()
      const mine = new AbortController()
      streaming = mine
      const both = AbortSignal.any([signal, mine.signal])
      void (async () => {
        for await (const _frame of link.frames(0, both)) want()
      })().catch((error: unknown) => report(`following the Tendies of ${machine} failed`, error))
    }

    link.watch((state) => {
      if (state.kind !== "connected") return
      want()
      stream()
    }, signal)
    want()
    stream()
  }

  const keepOnly = async (machines: readonly MachineId[]): Promise<void> => {
    const dropped = [...held.keys()].filter((machine) => !machines.includes(machine))
    if (dropped.length === 0) return
    await writer.commit(() => new Map<PartKey, Json | null>(dropped.map((machine) => [keyOf(machine), null])))
    dropped.forEach((machine) => held.delete(machine))
    for (const [id, one] of [...ended]) if (dropped.includes(one.machine)) ended.delete(id)
    touched()
  }

  return {
    tendies: () => [...held.values()].flat(),
    ended: (tendy) => ended.get(tendy) ?? null,
    endedNamed: (ref) => tendiesNamed(ref, [...ended].map(([id, one]) => ({ id, name: one.name }))).length > 0,
    follow,
    keepOnly,
  }
}

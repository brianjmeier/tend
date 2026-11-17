import { ask, at, decodeGardenBoard, decodeWith, flag, from, hand, json, list, nullable, PageId, pageFormat, RegionId, RoleId, SettingId, struct, TendyId, text, thread, ToolId, tendyResult, view, whole, workState, type ArchivedLine, type Ask, type Decoder, type GardenBoard, type Hand, type Json, type TendyResult, type Thread } from "../../../../packages/protocol/src/index"
import { tendiesNamed } from "../../../../packages/tend/src/ports"
import type { Drawn, DrawnPage, Tendy } from "../../../../packages/view/src/index"
import { sleep, type Ids, type MachineId, type Timers } from "../../../../packages/world/src/index"
import type { Link } from "../link/index"
import { partKey } from "../runtime/stores"
import type { Report } from "../scope/task"
import type { GardenValue, GardenValues } from "../settings/index"
import type { PartKey, Writer } from "../state/index"

export const FAR_LISTED = "tendies.listed"

export const READ_AGAIN_MS = 5_000

export type FarTendy = Tendy & { readonly result: TendyResult | null }

export type FarRoot = Omit<FarTendy, "board">

export type FarArchived = Omit<ArchivedLine, "role" | "parent">

export type FarListing = {
  readonly root: FarRoot
  readonly live: readonly FarTendy[]
  readonly archived: readonly FarArchived[]
  readonly settings: readonly GardenValues[]
  readonly asks: readonly Ask[]
  readonly drawn: readonly Drawn[]
  readonly pages: readonly DrawnPage[]
  readonly threads: readonly Thread[]
}

export type KeptByTendy = "ask" | "thread"

export type FarArchivedOn = FarArchived & { readonly machine: MachineId }

export type FarEnded = { readonly machine: MachineId; readonly name: string }

export type Listed = {
  tendies(): readonly FarTendy[]
  roots(): readonly FarRoot[]
  archived(): readonly FarArchivedOn[]
  ended(tendy: TendyId): FarEnded | null
  endedNamed(ref: string): boolean
  settings(garden: TendyId): readonly GardenValue[] | null
  asks(): readonly Ask[]
  drawn(): readonly Drawn[]
  pages(): readonly DrawnPage[]
  threads(): readonly Thread[]
  keeping(what: KeptByTendy, id: string): MachineId | null
}

export type Listings = Listed & {
  follow(machine: MachineId, link: Link, signal: AbortSignal): void
  keepOnly(machines: readonly MachineId[]): Promise<void>
}

export type ListingsOptions = {
  readonly writer: Writer
  readonly clock: Timers
  readonly ids: Ids
  readonly report: Report
  readonly touched: () => void
  readonly stopping: AbortSignal
}

type Kept = FarListing & { readonly machine: string }

const lineFields = {
  id: TendyId,
  name: text,
  role: RoleId,
  parent: nullable(TendyId),
  machine: text,
  helping: nullable(ToolId),
  state: workState,
  result: nullable(tendyResult),
  proposedName: nullable(text),
  line: text,
  startedAt: at,
  activeAt: at,
}

export const farTendy = struct<FarTendy>({ ...lineFields, board: { decode: decodeGardenBoard } as Decoder<GardenBoard> })

const farRoot = struct<FarRoot>(lineFields)

export const farArchived = struct<FarArchived>({
  id: TendyId,
  name: text,
  startedAt: at,
  endedAt: at,
  endedBy: hand,
  why: nullable(text),
  kept: flag,
})

const gardenValues = struct<GardenValues>({ garden: TendyId, values: list(struct<GardenValue>({ id: SettingId, value: json, from })) })

const drawn = struct<Drawn>({ by: TendyId, region: RegionId, view })

const drawnPage = struct<DrawnPage>({ tendy: TendyId, page: PageId, format: pageFormat, revision: whole })

const listingFields = { root: farRoot, live: list(farTendy), archived: list(farArchived), settings: list(gardenValues), asks: list(ask), drawn: list(drawn), pages: list(drawnPage), threads: list(thread) }

export const farListing = struct<FarListing>(listingFields)

const keptCodec = struct<Kept>({ machine: text, ...listingFields })

export const listingOf = (listing: FarListing): FarListing => {
  const lists = (tendy: TendyId): boolean => listing.live.some((one) => one.id === tendy)
  return {
    ...listing,
    asks: listing.asks.filter((one) => lists(one.from)),
    drawn: listing.drawn.filter((one) => lists(one.by)),
    pages: listing.pages.filter((one) => lists(one.tendy)),
    threads: listing.threads.filter((one) => lists(one.tendy)),
  }
}

const listedBy = (machine: MachineId, listing: FarListing): FarListing => listingOf({ ...listing, live: listing.live.filter((one) => one.machine === machine) })

const rootRefusal = (machine: MachineId, root: FarRoot): string | null => {
  if (root.machine !== machine) return `it names ${root.machine}, and a machine lists its own root`
  if (root.parent !== null) return `it stands under ${root.parent}, and a root stands under nothing`
  return null
}

const LISTED = ["machines", "listed"]

const PREFIX = `${partKey(LISTED)}/`

const keyOf = (machine: MachineId): PartKey => partKey([...LISTED, machine])

const HOME_READS: Hand = { kind: "tend" }

export const listings = (options: ListingsOptions): Listings => {
  const { writer, clock, ids, report, touched, stopping } = options
  const held = new Map<MachineId, FarListing>()

  const doc = writer.doc()
  doc.keys().filter((key) => key.startsWith(PREFIX)).forEach((key) => {
    const read = decodeWith(keptCodec, doc.part(key))
    if (read.kind === "decoded") {
      const { machine, ...listing } = read.value
      held.set(machine as MachineId, listing)
    }
    else report(`the last listing kept at ${key} does not read, so it is not shown`, new Error(read.why))
  })

  const keep = async (machine: MachineId, listing: FarListing): Promise<void> => {
    if (JSON.stringify(held.get(machine) ?? null) === JSON.stringify(listing)) return
    await writer.commit(() => new Map<PartKey, Json | null>([[keyOf(machine), { machine, ...listing } as unknown as Json]]))
    held.set(machine, listing)
    touched()
  }

  const readOnce = async (machine: MachineId, link: Link, signal: AbortSignal): Promise<boolean> => {
    const forwarded = await link.request(ids.mint(), HOME_READS, FAR_LISTED, {}, signal).catch(() => null)
    if (forwarded === null || forwarded.kind === "fault" || signal.aborted) return signal.aborted
    const read = decodeWith(farListing, forwarded.value)
    if (read.kind === "refused") {
      report(`${machine} listed its Tendies in a shape this daemon does not read`, new Error(read.why))
      return false
    }
    const unkept = rootRefusal(machine, read.value.root)
    if (unkept !== null) {
      report(`${machine} listed a root this daemon does not keep`, new Error(unkept))
      return false
    }
    await keep(machine, listedBy(machine, read.value))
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
    touched()
  }

  const archived = (): readonly FarArchivedOn[] =>
    [...held].flatMap(([machine, listing]) => listing.archived.map((one) => ({ ...one, machine }))).sort((one, other) => other.endedAt.localeCompare(one.endedAt))

  const all = (): readonly FarListing[] => [...held.values()]

  const keepsIt = (listing: FarListing, what: KeptByTendy, id: string): boolean => (what === "ask" ? listing.asks.some((one) => one.id === id) : listing.threads.some((one) => one.id === id))

  return {
    tendies: () => all().flatMap((listing) => listing.live),
    roots: () => all().map((listing) => listing.root),
    asks: () => all().flatMap((listing) => listing.asks),
    drawn: () => all().flatMap((listing) => listing.drawn),
    pages: () => all().flatMap((listing) => listing.pages),
    threads: () => all().flatMap((listing) => listing.threads),
    keeping: (what, id) => [...held].find(([, listing]) => keepsIt(listing, what, id))?.[0] ?? null,
    archived,
    ended: (tendy) => {
      const found = archived().find((one) => one.id === tendy)
      return found === undefined ? null : { machine: found.machine, name: found.name }
    },
    endedNamed: (ref) => tendiesNamed(ref, archived()).length > 0,
    settings: (garden) => {
      const hosting = all().filter((one) => one.root.id === garden || one.live.some((tendy) => tendy.id === garden))
      const speaking = hosting.length > 0 ? hosting : all().filter((one) => one.settings.some((listed) => listed.garden === garden))
      return speaking.length === 1 ? speaking[0]!.settings.find((one) => one.garden === garden)?.values ?? null : null
    },
    follow,
    keepOnly,
  }
}

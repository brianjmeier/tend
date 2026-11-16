import { decodeWith, list, RoleId, struct, TendyId, text, type Json } from "../../../../packages/protocol/src/index"
import type { MachineId } from "../../../../packages/world/src/index"
import { partKey } from "../runtime/stores"
import type { Report } from "../scope/task"
import type { Doc, PartKey, Writer } from "../state/index"

export type PlacedTendy = {
  readonly tendy: TendyId
  readonly machine: MachineId
  readonly role: RoleId
  readonly parent: TendyId
  readonly supervisors: readonly RoleId[]
}

export type PlacedChange =
  | { readonly kind: "role"; readonly role: RoleId; readonly supervisedBy: readonly RoleId[] }
  | { readonly kind: "parent"; readonly parent: TendyId }
  | { readonly kind: "supervisors"; readonly supervisors: readonly RoleId[] }

export type Placed = {
  of(tendy: TendyId): PlacedTendy | null
  note(placed: PlacedTendy): Promise<void>
  change(tendy: TendyId, change: PlacedChange): Promise<PlacedTendy | null>
  drop(tendy: TendyId, beside: (doc: Doc) => readonly PartKey[]): Promise<void>
}

export type PlacedOptions = {
  readonly writer: Writer
  readonly report: Report
  readonly touched: () => void
}

type Kept = { readonly tendy: TendyId; readonly machine: string; readonly role: RoleId; readonly parent: TendyId; readonly supervisors: readonly RoleId[] }

const kept = struct<Kept>({ tendy: TendyId, machine: text, role: RoleId, parent: TendyId, supervisors: list(RoleId) })

const PLACED = ["machines", "placed"]

const PREFIX = `${partKey(PLACED)}/`

const keyOf = (tendy: TendyId): PartKey => partKey([...PLACED, tendy])

const once = (roles: readonly RoleId[]): readonly RoleId[] => [...new Set(roles)]

const changed = (was: PlacedTendy, change: PlacedChange): PlacedTendy => {
  if (change.kind === "role") return { ...was, role: change.role, supervisors: once([...was.supervisors, ...change.supervisedBy]) }
  if (change.kind === "parent") return { ...was, parent: change.parent }
  return { ...was, supervisors: once(change.supervisors) }
}

export const placedOn = (options: PlacedOptions): Placed => {
  const { writer, report, touched } = options
  const held = new Map<TendyId, PlacedTendy>()

  const doc = writer.doc()
  doc.keys().filter((key) => key.startsWith(PREFIX)).forEach((key) => {
    const read = decodeWith(kept, doc.part(key))
    if (read.kind === "decoded") held.set(read.value.tendy, { ...read.value, machine: read.value.machine as MachineId })
    else report(`the note of where Home placed ${key.slice(PREFIX.length)} does not read, so Home does not judge it by it`, new Error(read.why))
  })

  const note = async (placed: PlacedTendy): Promise<void> => {
    await writer.commit(() => new Map<PartKey, Json | null>([[keyOf(placed.tendy), placed as unknown as Json]]))
    held.set(placed.tendy, placed)
    touched()
  }

  return {
    of: (tendy) => held.get(tendy) ?? null,
    note,
    change: async (tendy, change) => {
      const was = held.get(tendy)
      if (was === undefined) return null
      const next = changed(was, change)
      await note(next)
      return next
    },
    drop: async (tendy, beside) => {
      await writer.commit((doc) => new Map<PartKey, Json | null>([keyOf(tendy), ...beside(doc)].map((key) => [key, null])))
      held.delete(tendy)
      touched()
    },
  }
}

/**
 * One decided render's fixed face. Jev may change every word a station
 * draws — its plates, its states, its words, its reasons, its one press —
 * and never the shape: plates in the order the render names them, rows in
 * the order the render names them, each row a `Row`. The kit draws; the
 * decider decides.
 */

import type { LifeState } from "../../protocol/src/presentation"
import { Icon, type IconName } from "./icons"
import { Press } from "./primitives"
import { Plate, Row, type RowChip } from "./rows"

export type StationRender = {
  readonly plates: readonly { readonly label: string; readonly rowIds: readonly string[] }[]
  readonly rows: Readonly<
    Record<
      string,
      {
        readonly state: LifeState
        readonly word: string
        readonly name: string
        readonly second?: string
        readonly chips?: readonly string[]
        readonly attention: number
        readonly needsYou: number
        readonly lead?: { readonly verb: string; readonly label: string }
      }
    >
  >
  readonly note?: string
}

const NEEDS_YOU_AT = 0.7

const LEAD_ICON: Readonly<Record<string, IconName>> = {
  merge: "merge",
  fix: "wrench",
  review: "eye",
  open: "arrow_ur",
  ask: "send",
  wait: "clock",
}

const iconFor = (verb: string): IconName => LEAD_ICON[verb] ?? "dots"

const isDrawn = (id: string, rows: StationRender["rows"]): boolean => rows[id] !== undefined

/** Stable: rows of one attention keep the order the plate named them in. */
const byAttention = (ids: readonly string[], rows: StationRender["rows"]): readonly string[] =>
  [...ids].sort((left, right) => rows[right]!.attention - rows[left]!.attention)

const drawnIds = (plate: StationRender["plates"][number], rows: StationRender["rows"]): readonly string[] =>
  byAttention(plate.rowIds.filter((id) => isDrawn(id, rows)), rows)

const chipsOf = (row: NonNullable<StationRender["rows"][string]>): readonly RowChip[] => [
  ...(row.chips ?? []),
  ...(row.needsYou >= NEEDS_YOU_AT ? [{ text: "needs you", tone: "amber" as const }] : []),
]

export function StationView({
  render,
  onLead,
  ages = {},
}: {
  readonly render: StationRender
  readonly onLead?: (rowId: string, verb: string) => void
  readonly ages?: Readonly<Record<string, string>>
}) {
  return (
    <>
      {render.note === undefined ? null : <p className="px-3 py-2 text-meta text-muted">{render.note}</p>}
      {render.plates.map((plate, index) => {
        const ids = drawnIds(plate, render.rows)
        return (
          <div key={index}>
            <Plate label={plate.label} count={ids.length} />
            {ids.map((id) => {
              const row = render.rows[id]!
              const lead = row.lead
              return (
                <Row
                  key={id}
                  name={row.name}
                  state={row.state}
                  word={row.word}
                  age={ages[id] ?? ""}
                  chips={chipsOf(row)}
                  hand={row.second}
                  lead={
                    lead === undefined ? undefined : (
                      <Press kind="quiet" icon={iconFor(lead.verb)} onClick={onLead === undefined ? undefined : () => onLead(id, lead.verb)}>
                        {lead.label}
                      </Press>
                    )
                  }
                />
              )
            })}
          </div>
        )
      })}
    </>
  )
}

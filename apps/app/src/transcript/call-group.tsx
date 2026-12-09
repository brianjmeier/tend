import { useState } from "react"

import type { Row } from "../../../../packages/protocol/src/index"
import { Icon } from "../kit/icons"
import { groupWords, kindOf } from "./calls"
import { Entry, plainCall, type NameOf, type ProgramOf } from "./rows"
import { Trace } from "./trace"

const DONE = { words: "done", tone: "faint" } as const

export function CallGroup({ rows, nameOf, programOf }: { readonly rows: readonly Row[]; readonly nameOf: NameOf; readonly programOf: ProgramOf }) {
  const [open, setOpen] = useState(false)
  const words = groupWords(rows.flatMap((one) => (plainCall(one.row) ? [kindOf(one.row.tool)] : [])))
  const heading = (
    <>
      <span className="shrink-0">
        <Icon name="list" size={12} />
      </span>
      <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{words}</span>
    </>
  )
  const body = (
    <div data-calls-body="">
      {rows.map((one) => (
        <Entry key={one.n} n={one.n} row={one.row} above={null} nameOf={nameOf} programOf={programOf} edit={null} />
      ))}
    </div>
  )
  return (
    <div data-calls={rows.length}>
      <Trace kind="tool" heading={heading} word={DONE} fold={{ open, onToggle: () => setOpen((held) => !held), body }} />
    </div>
  )
}

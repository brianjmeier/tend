import { useState } from "react"

import { Icon } from "../kit/icons"
import { groupWords, kindOf, type Call } from "./calls"
import { Entry, type NameOf, type ProgramOf } from "./rows"
import { Trace, type TraceWord } from "./trace"

const DONE: TraceWord = [{ words: "done", tone: "faint" }]

export function CallGroup({ calls, nameOf, programOf }: { readonly calls: readonly Call[]; readonly nameOf: NameOf; readonly programOf: ProgramOf }) {
  const [open, setOpen] = useState(false)
  const words = groupWords(calls.map((one) => kindOf(one.row.called)))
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
      {calls.map((one) => (
        <Entry key={one.n} n={one.n} row={one.row} above={null} nameOf={nameOf} programOf={programOf} edit={null} />
      ))}
    </div>
  )
  return (
    <div data-calls={calls.length}>
      <Trace kind="tool" heading={heading} word={DONE} fold={{ open, onToggle: () => setOpen((held) => !held), body }} />
    </div>
  )
}

import { Fact } from "../../../../../../packages/kit/src/parts/fact/fact"
import { Cited } from "../../../../../../packages/kit/src/parts/cited/cited"
import { NO_NOTE_FACTS, type FactChanged, type NoteFacts, type Observed } from "../../../../../../packages/protocol/src/index"
import { Markdown as Shown } from "../../../transcript/markdown"
import { tendyIn, useLive } from "../../live"
import { BadgeChip } from "../badge/badge"
import { drawn, useDrawnIn } from "../drawing"

const useNotes = (): NoteFacts => {
  const live = useLive()
  return tendyIn(live.data, live.here)?.notes ?? NO_NOTE_FACTS
}

const failing = (since: string | null, why: string): string => `reads failing${since === null ? "" : ` since ${since}`}: ${why}`

const valueOf = (observed: Observed | null): string | null => (observed !== null && (observed.kind === "now" || observed.kind === "kept") ? observed.value : null)

const ageOf = (observed: Observed | null): string | null => {
  if (observed === null || observed.kind === "pending") return "Not read yet"
  if (observed.kind === "unavailable") return `Unavailable: ${observed.why}`
  if (observed.kind === "failed") return `No value: ${failing(observed.since, observed.why)}`
  if (observed.kind === "now") return null
  return `${observed.at === null ? "Last value kept" : `Last read ${observed.at}`}; ${failing(observed.since, observed.why)}`
}

function FactShown({ id, label }: { readonly id: string; readonly label: string }) {
  const observed = useNotes().facts.find((one) => one.id === id)?.observed ?? null
  const value = valueOf(observed)
  const age = ageOf(observed)
  return (
    <div role="group" aria-label={label} data-fact={id} className="flex min-w-0 flex-col gap-0.5 rounded-card border border-line bg-card px-4 py-3.5">
      <p className="m-0 text-meta font-semibold text-muted">{label}</p>
      {value === null ? null : <p className="m-0 text-row-title font-semibold text-ink [overflow-wrap:anywhere]">{value}</p>}
      {age === null ? null : <p className="m-0 text-meta text-muted [overflow-wrap:anywhere]">{age}</p>}
    </div>
  )
}

const changedWords = (one: FactChanged): string => `${one.label} was ${one.was} when written, now ${one.now}`

function CitedShown({ id, facts, text }: { readonly id: string; readonly facts: readonly string[]; readonly text: string }) {
  const notes = useNotes()
  const drawnIn = useDrawnIn()
  const cited = notes.cited.find((one) => one.id === id)?.cited ?? null
  const labels = facts.map((fact) => notes.facts.find((one) => one.id === fact)?.label ?? fact)
  return (
    <div role="group" aria-label={`Written against ${labels.join(", ")}`} data-cited={id} className="flex min-w-0 flex-col gap-1.5">
      {cited?.kind === "stale" ? <BadgeChip words={`May be stale · ${cited.changed.map(changedWords).join("; ")}`} tone="warn" /> : null}
      {cited?.kind === "unverified" ? <BadgeChip words={`Not checked against ${cited.unread.join(", ")}`} tone="plain" /> : null}
      <Shown text={text} drawnIn={drawnIn} />
    </div>
  )
}

export const DrawnFact = drawn(Fact, ({ props }) => <FactShown id={props.id} label={props.label} />)

export const DrawnCited = drawn(Cited, ({ props }) => <CitedShown id={props.id} facts={props.facts} text={props.text} />)

import { Holds } from "../../../../../../packages/kit/src/parts/holds/holds"
import { gardenFactsOf } from "../../../../../../packages/view/src/fill"
import type { HeldView, HoldingView, ListenerLine } from "../../../../../../packages/view/src/index"
import { cx } from "../../../kit/icons"
import { RoleChip } from "../../../regions/role-chip"
import { Reading, subjectOf, tendyIn, type Live } from "../../live"
import { drawn, Named } from "../drawing"

const NOT_HERE = { words: "The garden in view is not here.", id: null }

const holdsIn = (live: Live) => {
  const tendy = tendyIn(live.data, live.here)
  return tendy === null ? null : gardenFactsOf(subjectOf(live.data, tendy), live.data, live.now).holds
}

function Held({ held }: { readonly held: HeldView }) {
  if (held.kind === "only") return <p className="m-0 text-meta text-muted [overflow-wrap:anywhere]">{held.words}</p>
  return (
    <ul className="m-0 list-none p-0">
      {held.toolkits.map((toolkit) => (
        <li key={toolkit.key} className="flex min-w-0 flex-wrap items-baseline gap-x-2 py-0.5">
          <span className="text-ui font-medium text-ink">{toolkit.name}</span>
          <span className="min-w-0 text-meta text-muted [overflow-wrap:anywhere]">{toolkit.why}</span>
        </li>
      ))}
    </ul>
  )
}

function Listener({ line }: { readonly line: ListenerLine }) {
  return (
    <li className="py-0.5">
      <p className="m-0 text-ui text-ink [overflow-wrap:anywhere]">
        <span className="font-medium">{line.name}</span> {line.says}
      </p>
      {line.failed === null ? null : <p className={cx("m-0 text-meta [overflow-wrap:anywhere]", line.trouble ? "text-amber" : "text-muted")}>{line.failed}</p>}
    </li>
  )
}

function Holding({ holding }: { readonly holding: HoldingView }) {
  return (
    <li className="flex min-w-0 flex-col gap-1 py-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <h4 className="m-0 min-w-0 text-row-title font-medium text-ink [overflow-wrap:anywhere]">{holding.name}</h4>
        <RoleChip role={holding.role} palette={holding.palette} />
      </div>
      <Held held={holding.held} />
      {holding.stopped === null ? null : <p className="m-0 text-meta text-muted [overflow-wrap:anywhere]">{holding.stopped}</p>}
      {holding.listeners.length === 0 ? null : (
        <ul className="m-0 list-none p-0">
          {holding.listeners.map((line) => (
            <Listener key={line.key} line={line} />
          ))}
        </ul>
      )}
    </li>
  )
}

const worthSaying = (holding: HoldingView): boolean => holding.held.kind === "each" || holding.listeners.length > 0

function Shown({ name, tendies }: { readonly name: string; readonly tendies: readonly HoldingView[] }) {
  if (tendies.length === 0) return null
  return (
    <Named name={name} level="h3" className="flex min-w-0 flex-col gap-1">
      <ul className="m-0 list-none divide-y divide-line p-0">
        {tendies.map((holding) => (
          <Holding key={holding.tendy} holding={holding} />
        ))}
      </ul>
    </Named>
  )
}

export const DrawnHolds = drawn(Holds, ({ props }) => (
  <Reading find={holdsIn} missing={NOT_HERE}>
    {(holds) => <Shown name={props.name} tendies={holds.tendies.filter(worthSaying)} />}
  </Reading>
))

import { Head } from "../../../../../../packages/kit/src/parts/head/head"
import { machineWords } from "../../../../../../packages/view/src/machines"
import { RoleChip } from "../../../regions/role-chip"
import { gardenNameOf, Reading, tendyIn, whoIn } from "../../live"
import { drawn } from "../drawing"

const NOT_HERE = { words: "The garden in view is not here.", id: null }

export const DrawnHead = drawn(Head, ({ props, held }) => (
  <Reading find={(live) => tendyIn(live.data, live.here)} missing={NOT_HERE}>
    {(tendy, live) => {
      const who = whoIn(live.data, tendy.id)
      return (
        <header className="flex min-w-0 flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="m-0 min-w-0 text-page-heading font-semibold text-ink [overflow-wrap:anywhere]">{gardenNameOf(tendy)}</h1>
            <p className="m-0 flex min-w-0 flex-wrap items-center gap-2 text-meta text-muted">
              <span>{tendy.name}</span>
              {who === null ? null : <RoleChip role={who.role} palette={who.palette} />}
              <span>on {machineWords(live.data, tendy.machine)}</span>
            </p>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2">{held(props.children)}</div>
        </header>
      )
    }}
  </Reading>
))

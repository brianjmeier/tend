import type { ReactNode } from "react"

import { Head } from "../../../../../../packages/kit/src/parts/head/head"
import { machineWords } from "../../../../../../packages/view/src/machines"
import { RoleChip } from "../../../regions/role-chip"
import { gardenNameOf, Reading, tendyIn, whoIn } from "../../live"
import { drawn } from "../drawing"

const NOT_HERE = { words: "The garden in view is not here.", id: null }

export function PageHead({ title, under, ends }: { readonly title: string; readonly under: ReactNode; readonly ends: ReactNode }) {
  return (
    <header className="flex min-w-0 flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="m-0 min-w-0 text-page-heading font-semibold text-ink [overflow-wrap:anywhere]">{title}</h1>
        {under}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">{ends}</div>
    </header>
  )
}

export const DrawnHead = drawn(Head, ({ props, held }) => (
  <Reading find={(live) => tendyIn(live.data, live.here)} missing={NOT_HERE}>
    {(tendy, live) => {
      const who = whoIn(live.data, tendy.id)
      return (
        <PageHead
          title={gardenNameOf(tendy)}
          under={
            <p className="m-0 flex min-w-0 flex-wrap items-center gap-2 text-meta text-muted">
              <span>{tendy.name}</span>
              {who === null ? null : <RoleChip role={who.role} palette={who.palette} />}
              <span>on {machineWords(live.data, tendy.machine)}</span>
            </p>
          }
          ends={held(props.children)}
        />
      )
    }}
  </Reading>
))

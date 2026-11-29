import type { ReactNode } from "react"

import { Head } from "../../../../../../packages/kit/src/parts/head/head"
import { machineWords } from "../../../../../../packages/view/src/machines"
import { repositoryLineOf, repositoryWordsOf } from "../../../../../../packages/view/src/repository"
import { useOffered } from "../../../kit/offered"
import { useCorner } from "../../corner"
import { RoleChip } from "../../../kit/role-chip"
import { Reading, tendyIn, whoIn, type Live } from "../../live"
import { Icon } from "../../../kit/icons"
import { OutPress } from "../out/out"
import { Steps, stepsAround } from "../path/path"
import { gardenLineOf } from "../../../../../../packages/view/src/fill"
import { drawn } from "../drawing"
import { HEAD_SPOT, NameInPlace } from "../../name-in-place"
import { SayTo } from "../../region-kinds/say"

const NOT_HERE = { words: "The garden in view is not here.", id: null }

export function PageHead({ title, under, ends }: { readonly title: ReactNode; readonly under: ReactNode; readonly ends: ReactNode }) {
  const corner = useCorner()
  return (
    <header className="flex min-w-0 flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-1.5">
        <h1 className="m-0 min-w-0 text-garden-title text-ink [overflow-wrap:anywhere]">{title}</h1>
        {under}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {ends}
        <span data-head-corner="" ref={corner === null ? undefined : corner.place} className="contents" />
      </div>
    </header>
  )
}

function Folder({ data, garden }: { readonly data: Parameters<typeof repositoryLineOf>[0]; readonly garden: Parameters<typeof repositoryLineOf>[1] }) {
  const offers = useOffered()
  const line = offers.readSettings ? repositoryLineOf(data, garden) : null
  if (line === null) return null
  return (
    <span data-repository-shown="" className="[overflow-wrap:anywhere]">
      {repositoryWordsOf(line).shown}
      {line.from === null ? null : <span className="text-faint">{` ${line.from}`}</span>}
    </span>
  )
}

const OUT = "Out"

const WHERE = "Where you are"

function Strip({ live, children, ends }: { readonly live: Live; readonly children: ReactNode; readonly ends: ReactNode }) {
  const corner = useCorner()
  const around = stepsAround(live)
  return (
    <header data-garden-strip="" className="flex min-h-7 min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <OutPress word={OUT} live={live} />
      {around.length === 0 ? null : (
        <span className="flex min-w-0 flex-wrap items-center gap-1">
          <Steps name={WHERE} around={around} live={live} />
          <span aria-hidden="true" className="flex text-muted">
            <Icon name="chevron_r" size={14} />
          </span>
        </span>
      )}
      {children}
      <span className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
        {ends}
        <span data-head-corner="" ref={corner === null ? undefined : corner.place} className="contents" />
      </span>
    </header>
  )
}

export const DrawnHead = drawn(Head, ({ props, held }) => (
  <Reading find={(live) => tendyIn(live.data, live.here)} missing={NOT_HERE}>
    {(tendy, live) => {
      const who = whoIn(live.data, tendy.id)
      const line = gardenLineOf(live.data, tendy)
      const isName = line.subject.kind === "tendy"
      const named = (shown: string) => (
        <NameInPlace tendy={tendy.id} name={tendy.name} spot={HEAD_SPOT} act={live.act}>
          {shown}
        </NameInPlace>
      )
      return (
        <Strip
          live={live}
          ends={
            <>
              <SayTo tendy={tendy.id} name={tendy.name} waitsSaid="here" />
              {held(props.children)}
            </>
          }
        >
          <h1 className="m-0 min-w-0 text-pane-title font-semibold text-ink [overflow-wrap:anywhere]">{isName ? named(line.name) : line.name}</h1>
          <span className="flex min-w-0 flex-wrap items-center gap-2 text-meta text-muted">
            {isName ? null : named(tendy.name)}
            {who === null ? null : <RoleChip role={who.role} palette={who.palette} />}
            <span>on {machineWords(live.data, tendy.machine)}</span>
            <Folder data={live.data} garden={tendy.id} />
          </span>
        </Strip>
      )
    }}
  </Reading>
))

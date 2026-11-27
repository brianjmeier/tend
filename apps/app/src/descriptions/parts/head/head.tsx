import type { ReactNode } from "react"

import { Head } from "../../../../../../packages/kit/src/parts/head/head"
import { machineWords } from "../../../../../../packages/view/src/machines"
import { repositoryLineOf } from "../../../../../../packages/view/src/repository"
import { useOffered } from "../../../kit/offered"
import { useCorner } from "../../corner"
import { RoleChip } from "../../../regions/role-chip"
import { Reading, tendyIn, whoIn } from "../../live"
import { gardenLineOf } from "../../../../../../packages/view/src/fill"
import { drawn } from "../drawing"
import { PressButton } from "../press/press"
import { HEAD_SPOT, NameInPlace } from "../../../rename/name-in-place"
import { KeyHint } from "../../../shell/key-hint"

const NOT_HERE = { words: "The garden in view is not here.", id: null }

const RENAME = "Rename"

function Rename({ onPress }: { readonly onPress: () => void }) {
  const offers = useOffered()
  if (!offers.tendTendies) return null
  return (
    <PressButton look="plain" glyph="pencil" word={RENAME} onPress={onPress}>
      <KeyHint command="rename" />
    </PressButton>
  )
}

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
      {line.shown}
      {line.from === null ? null : <span className="text-faint">{` ${line.from}`}</span>}
    </span>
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
        <PageHead
          title={isName ? named(line.name) : line.name}
          under={
            <p className="m-0 flex min-w-0 flex-wrap items-center gap-2 text-meta text-muted">
              {isName ? <span>{tendy.name}</span> : named(tendy.name)}
              {who === null ? null : <RoleChip role={who.role} palette={who.palette} />}
              <span>on {machineWords(live.data, tendy.machine)}</span>
              <Folder data={live.data} garden={tendy.id} />
            </p>
          }
          ends={
            <>
              <Rename onPress={() => void live.act({ kind: "rename", tendy: tendy.id, spot: HEAD_SPOT })} />
              {held(props.children)}
            </>
          }
        />
      )
    }}
  </Reading>
))

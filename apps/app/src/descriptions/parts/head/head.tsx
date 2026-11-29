import { useLayoutEffect, useState, type ReactNode } from "react"

import { placedIn } from "../../../../../../packages/kit/src/index"
import { More } from "../../../../../../packages/kit/src/parts/more/more"
import type { Glyph } from "../../../../../../packages/kit/src/parts/press/press"
import type { Tendy as Planted } from "../../../../../../packages/view/src/index"
import { menuGroups, MenuPress, type MenuItem } from "../../../kit/menu"
import { IconButton, iconButtonClass } from "../../../kit/primitives"
import { printedFor } from "../../../shell/keys"
import { usePaneMore } from "../../../shell/pane-more"
import { usePresses } from "../../presses"
import { RepositoryPresses } from "../../region-kinds/repository-line"
import { MoreSheet, waitsHeldBy, WaitsCount } from "../more/more"

import { Head } from "../../../../../../packages/kit/src/parts/head/head"
import { machineWords } from "../../../../../../packages/view/src/machines"
import { repositoryLineOf } from "../../../../../../packages/view/src/repository"
import { useOffered } from "../../../kit/offered"
import { useCorner } from "../../corner"
import { RoleChip } from "../../../kit/role-chip"
import { Reading, tendyIn, whoIn, type Live } from "../../live"
import { Icon } from "../../../kit/icons"
import { Steps } from "../path/path"
import { OutPress } from "../out/out"
import { gardenLineOf } from "../../../../../../packages/view/src/fill"
import { drawn, Nothing } from "../drawing"
import { HEAD_SPOT, NamePress } from "../../name-in-place"

const NOT_HERE = { words: "The garden in view is not here.", id: null }

export function PageHead({ title }: { readonly title: ReactNode }) {
  const corner = useCorner()
  return (
    <header className="flex min-w-0 flex-wrap items-start justify-between gap-3">
      <h1 className="m-0 min-w-0 text-garden-title text-ink [overflow-wrap:anywhere]">{title}</h1>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span data-head-corner="" ref={corner === null ? undefined : corner.place} className="contents" />
      </div>
    </header>
  )
}

function Chip({ live, garden }: { readonly live: Live; readonly garden: Planted["id"] }) {
  const offers = useOffered()
  const presses = usePresses()
  const line = offers.readSettings ? repositoryLineOf(live.data, garden) : null
  if (line === null) return null
  return (
    <span data-repository-line={line.garden} className="contents">
      <RepositoryPresses line={line} presses={presses} />
    </span>
  )
}

type Opened = { readonly word: string; readonly glyph: Glyph; readonly waits: number; readonly held: ReactNode }

function MoreFor({ live, tendy, name, home, opens }: { readonly live: Live; readonly tendy: Planted["id"]; readonly name: string; readonly home: boolean; readonly opens: readonly Opened[] }) {
  const offers = useOffered()
  const pane = usePaneMore()
  const claim = pane?.claim ?? null
  useLayoutEffect(() => claim?.(), [claim])
  const [open, setOpen] = useState<Opened | null>(null)
  const waits = opens.reduce((sum, one) => sum + one.waits, 0)
  const tends = offers.tendTendies
  const gardenItems: readonly MenuItem[] = [
    ...opens.map((one): MenuItem => ({ kind: "counted", label: one.word, icon: one.glyph, count: <WaitsCount waits={one.waits} />, onSelect: () => setOpen(one) })),
    ...(tends ? [{ kind: "verb", label: RENAME, icon: "pencil", keys: printedFor("rename"), enabled: true, onSelect: () => void live.act({ kind: "rename", tendy, spot: HEAD_SPOT }) } as const] : []),
    ...(tends ? [{ kind: "glyph", label: START_OVER, icon: "retry", onSelect: () => void live.act({ kind: "restart", tendy }) } as const] : []),
    ...(tends && !home ? [{ kind: "glyph", label: ARCHIVE, icon: "archive", onSelect: () => void live.act({ kind: "archive", tendy }) } as const] : []),
  ]
  const items = menuGroups(gardenItems, pane === null ? [] : pane.items)
  if (items.length === 0) return null
  const label = waits === 0 ? `More for ${name}` : `More for ${name}, ${waits} waiting on you`
  return (
    <>
      <span title={label} className="flex flex-none">
        <MenuPress items={items} label={label} menuLabel={`More for ${name}`} describedBy={null} width={240} className={iconButtonClass(false, "h-6 min-w-6 gap-1 px-1")}>
          <Icon name="dots" size={14} />
          <WaitsCount waits={waits} />
        </MenuPress>
      </span>
      {open === null ? null : <MoreSheet word={open.word} onClose={() => setOpen(null)} held={open.held} />}
    </>
  )
}

const OUT = "Out"

const WHERE = "Where you are"

const OPEN_TERMINAL = "Open terminal"

const RENAME = "Rename"

const START_OVER = "Start over"

const ARCHIVE = "Archive"

function Strip({ live, children, beside, cluster }: { readonly live: Live; readonly children: ReactNode; readonly beside: ReactNode; readonly cluster: ReactNode }) {
  const corner = useCorner()
  return (
    <header data-garden-strip="" className="flex min-h-7 min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <OutPress word={OUT} live={live} />
      <Steps name={WHERE} live={live} />
      {children}
      <span className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2">
        {beside}
        <span data-head-corner="" ref={corner === null ? undefined : corner.place} className="contents" />
        {cluster}
      </span>
    </header>
  )
}

const isMore = (child: unknown): boolean => placedIn(child)?.part === More.name

export const DrawnHead = drawn(Head, ({ props, held, kept }) => {
  const offered = useOffered()
  return (
    <Reading find={(live) => tendyIn(live.data, live.here)} missing={NOT_HERE}>
      {(tendy, live) => {
        const who = whoIn(live.data, tendy.id)
        const line = gardenLineOf(live.data, tendy)
        const isName = line.subject.kind === "tendy"
        const named = (shown: string) => (
          <NamePress tendy={tendy.id} name={tendy.name} spot={HEAD_SPOT} act={live.act}>
            {shown}
          </NamePress>
        )
        const opens = kept(props.children, More).map((more): Opened => ({ word: more.props.word, glyph: more.props.glyph, waits: waitsHeldBy(live, offered, more.props.children, kept), held: held(more.props.children) ?? <Nothing /> }))
        return (
          <Strip
            live={live}
            beside={held(props.children.filter((child) => !isMore(child)))}
            cluster={
              <span data-head-cluster="" className="flex max-w-full items-center gap-1">
                <Chip live={live} garden={tendy.id} />
                {offered.openTerminals ? <IconButton name="terminal" label={OPEN_TERMINAL} size={14} box={24} className="" onClick={() => void live.act({ kind: "open", subject: { kind: "terminal", tendy: tendy.id } })} /> : null}
                <MoreFor live={live} tendy={tendy.id} name={line.name} home={!isName} opens={opens} />
              </span>
            }
          >
            <h1 aria-label={line.name} className="m-0 min-w-0 text-pane-title font-semibold text-ink [overflow-wrap:anywhere]">{isName ? named(line.name) : line.name}</h1>
            <span className="flex min-w-0 flex-wrap items-center gap-2 text-meta text-muted">
              {isName ? null : named(tendy.name)}
              {who === null ? null : <RoleChip role={who.role} palette={who.palette} />}
              <span>{machineWords(live.data, tendy.machine)}</span>
            </span>
          </Strip>
        )
      }}
    </Reading>
  )
})

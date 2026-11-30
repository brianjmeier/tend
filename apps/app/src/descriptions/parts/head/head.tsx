import { useLayoutEffect, useState, type ReactNode } from "react"

import { placedIn } from "../../../../../../packages/kit/src/index"
import { More } from "../../../../../../packages/kit/src/parts/more/more"
import type { Glyph } from "../../../../../../packages/kit/src/parts/press/press"
import { isListed, type Tendy as Planted } from "../../../../../../packages/view/src/index"
import { menuGroups, MenuPress, type MenuItem } from "../../../kit/menu"
import { IconButton, iconButtonClass } from "../../../kit/primitives"
import { printedFor } from "../../../shell/keys"
import { usePaneMore } from "../../../shell/pane-more"
import { usePresses } from "../../presses"
import { useRepositoryPress } from "../../region-kinds/repository-line"
import { useScroll, useSizeOf } from "../../../transcript/scroll"
import { MoreSheet, waitsHeldBy, WaitsCount } from "../more/more"
import { AnsweredHeld } from "../answered/answered"

import { Head } from "../../../../../../packages/kit/src/parts/head/head"
import { machineWords } from "../../../../../../packages/view/src/machines"
import { repositoryLineOf } from "../../../../../../packages/view/src/repository"
import { useOffered } from "../../../kit/offered"
import { RoleChip } from "../../../kit/role-chip"
import { Reading, tendyIn, whoIn, type Live } from "../../live"
import { Icon } from "../../../kit/icons"
import { Steps } from "../path/path"
import { OutPress } from "../out/out"
import { gardenLineOf } from "../../../../../../packages/view/src/fill"
import { drawn, Nothing } from "../drawing"
import { HEAD_SPOT, NamePress } from "../../name-in-place"

const NOT_HERE = { words: "The garden in view is not here." }

export function PageHead({ title }: { readonly title: ReactNode }) {
  return (
    <header className="flex min-w-0 flex-wrap items-start justify-between gap-3">
      <h1 className="m-0 min-w-0 text-garden-title text-ink [overflow-wrap:anywhere]">{title}</h1>
    </header>
  )
}

type Opened = { readonly word: string; readonly glyph: Glyph; readonly waits: number; readonly held: ReactNode }

function MoreFor({ live, tendy, name, home, opens, answered, overflow }: { readonly live: Live; readonly tendy: Planted["id"]; readonly name: string; readonly home: boolean; readonly opens: readonly Opened[]; readonly answered: Opened; readonly overflow: readonly MenuItem[] }) {
  const offers = useOffered()
  const pane = usePaneMore()
  const claim = pane?.claim ?? null
  useLayoutEffect(() => claim?.(), [claim])
  const [open, setOpen] = useState<Opened | null>(null)
  const waits = opens.reduce((sum, one) => sum + one.waits, 0)
  const tends = offers.tendTendies
  const gardenItems: readonly MenuItem[] = [
    ...opens.map((one): MenuItem => ({ kind: "counted", label: one.word, icon: one.glyph, count: <WaitsCount waits={one.waits} />, onSelect: () => setOpen(one) })),
    { kind: "glyph", label: answered.word, icon: answered.glyph, onSelect: () => setOpen(answered) },
    ...(tends ? [{ kind: "verb", label: RENAME, icon: "pencil", keys: printedFor("rename", "none"), enabled: true, onSelect: () => void live.act({ kind: "rename", tendy, spot: HEAD_SPOT }) } as const] : []),
    ...(tends ? [{ kind: "glyph", label: START_OVER, icon: "retry", onSelect: () => void live.act({ kind: "restart", tendy }) } as const] : []),
    ...(tends && !home ? [{ kind: "glyph", label: ARCHIVE, icon: "archive", onSelect: () => void live.act({ kind: "archive", tendy }) } as const] : []),
  ]
  const items = menuGroups(overflow, gardenItems, pane === null ? [] : pane.items)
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

const ANSWERED = "Answered"

const OUT = "Out"

const WHERE = "Where you are"

const OPEN_TERMINAL = "Open terminal"

const RENAME = "Rename"

const START_OVER = "Start over"

const ARCHIVE = "Archive"

const NARROW_PX = 560

type Shown = { readonly press: ReactNode; readonly item: MenuItem; readonly held: ReactNode }

type StripProps = { readonly live: Live; readonly tendy: Planted["id"]; readonly name: string; readonly home: boolean; readonly opens: readonly Opened[]; readonly answered: Opened; readonly beside: ReactNode; readonly children: ReactNode }

function Strip({ live, tendy, name, home, opens, answered, beside, children }: StripProps) {
  const offered = useOffered()
  const [strip, setStrip] = useState<HTMLElement | null>(null)
  const width = useSizeOf(strip, useScroll().size).width
  const narrow = width > 0 && width < NARROW_PX
  const repository = useRepositoryPress(offered.readSettings ? repositoryLineOf(live.data, tendy) : null, usePresses())
  const opensTerminal = () => void live.act({ kind: "open", subject: { kind: "terminal", tendy } })
  const terminal: Shown | null = offered.openTerminals
    ? { press: <IconButton name="terminal" label={OPEN_TERMINAL} size={14} box={24} className="" onClick={opensTerminal} />, item: { kind: "glyph", label: OPEN_TERMINAL, icon: "terminal", onSelect: opensTerminal }, held: null }
    : null
  const presses = [repository, terminal].filter((one): one is Shown => one !== null)
  const more = <MoreFor live={live} tendy={tendy} name={name} home={home} opens={opens} answered={answered} overflow={narrow ? presses.map((one) => one.item) : []} />
  const chip = repository === null ? null : (
    <span data-repository-line={tendy} className="contents">
      {narrow ? null : repository.press}
      {repository.held}
    </span>
  )
  const where = (
    <>
      <OutPress word={OUT} live={live} />
      <Steps name={WHERE} live={live} />
      {children}
    </>
  )
  if (narrow)
    return (
      <header ref={setStrip} data-garden-strip="" data-narrow="" className="flex min-h-7 min-w-0 flex-col gap-y-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">{where}</div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {beside}
          <span data-head-cluster="" className="flex max-w-full flex-wrap items-center gap-1">
            {chip}
            {more}
          </span>
        </div>
      </header>
    )
  return (
    <header ref={setStrip} data-garden-strip="" className="flex min-h-7 min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      {where}
      <span className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2">
        {beside}
        <span data-head-cluster="" className="flex max-w-full items-center gap-1">
          {chip}
          {terminal === null ? null : terminal.press}
          {more}
        </span>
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
          <Strip live={live} tendy={tendy.id} name={line.name} home={!isName} opens={opens} answered={{ word: ANSWERED, glyph: "clock", waits: 0, held: <AnsweredHeld live={live} tendy={tendy} /> }} beside={held(props.children.filter((child) => !isMore(child)))}>
            <h1 aria-label={line.name} className="m-0 min-w-0 text-pane-title font-semibold text-ink [overflow-wrap:anywhere]">{isName ? named(line.name) : line.name}</h1>
            <span className="flex min-w-0 flex-wrap items-center gap-2 text-meta text-muted">
              {isName ? null : named(tendy.name)}
              {who === null || !isListed(tendy) ? null : <RoleChip role={who.role} palette={who.palette} />}
              <span>{machineWords(tendy.machine)}</span>
            </span>
          </Strip>
        )
      }}
    </Reading>
  )
})

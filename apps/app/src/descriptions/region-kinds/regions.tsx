import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import { useHolds } from "../canvas-holds"

import type { COMPONENTS, CommentAbout, ComponentName, TendyId, View } from "../../../../../packages/protocol/src/index"
import type {
  Act,
  Acts,
  AsksView,
  AskView,
  CanvasView,
  DeletionView,
  Drawing,
  DrawingView,
  FaceState,
  GraphView,
  HeldView,
  HoldingView,
  HoldsView,
  LineTone,
  ListenerLine,
  ListView,
  NameView,
  Palette,
  Pose,
  RunningView,
  ShapeViews,
  TendiesView,
  TendyHeaderView,
  TendyRowView,
  Trouble,
  WaitingLine,
} from "../../../../../packages/view/src/index"
import { Sprite } from "../../face/sprite"
import { AskCard } from "../../asks/ask-card"
import { ClearTogether } from "../../asks/clear-all"
import { clearAllsOf } from "../../../../../packages/view/src/asks"
import { RoleChip } from "../../kit/role-chip"
import { LastHeard } from "../../kit/heard"
import { cx, Icon } from "../../kit/icons"
import { MenuButton, menuGroups, type MenuEntry, type MenuItem } from "../../kit/menu"
import { DownloadsDialog, downloadsOf, useDownloads } from "../../files/downloads"
import { Loader } from "../../kit/loader"
import { FOCUS_RING, IconButton, pressClass, StateDot } from "../../kit/primitives"
import { useOffered } from "../../kit/offered"
import { boardIn, useLive } from "../live"
import type { Offered } from "../../../../../packages/view/src/offered"
import { Tip } from "../../kit/tip"
import { CommentablePage } from "../../comments/page"
import { PageFetched, type PageBar, type PageDrawing } from "../../pages/shown"
import { useDrawingNamer } from "../drawing-name"
import { usePresses } from "../presses"
import { ListRow } from "../../kit/list-row"
import { COUNT_VOICE } from "./count-voice"
import { DrawnPieces } from "./press"
import { GraphShown } from "../parts/graph/graph"
import { ColumnsOf } from "../parts/columns/columns"
import { fedBy, fromWords, SourceHead } from "../parts/listed/listed"
import { gardenLines, pressingIn, ROW_STATE, shownOf, leafLine, startedLines, stateWordsOf, stepOf, type ListedLine } from "./lines"
import { useListing } from "../listing"

import { PageFrame } from "./page-frame"
import { printedFor } from "../../shell/keys"
import { lineSpot, NameInPlace } from "../name-in-place"
import { Card, regionAbout } from "../card"


const TONE_TEXT: Readonly<Record<LineTone, string>> = { plain: "", ok: "text-green", warn: "text-amber", waits: "text-waits-text" }

const FACT = "font-mono text-fact text-muted"

export function RegionHeading({
  title,
  count,
  said,
  voice,
  end,
}: {
  readonly title: string | null
  readonly count: number | null
  readonly said: string | null
  readonly voice: keyof typeof COUNT_VOICE
  readonly end: ReactNode
}) {
  if (title === null) return null
  return (
    <header className="mb-1 flex min-h-7 flex-none flex-wrap items-center gap-x-2">
      <h3 aria-label={said === null ? undefined : `${title}: ${said}`} className="m-0 [overflow-wrap:anywhere] text-meta font-semibold text-ink">
        {title}
      </h3>
      {count === null ? null : (
        <span aria-hidden={said === null ? undefined : true} className={COUNT_VOICE[voice]}>
          {count}
        </span>
      )}
      <span className="flex-1" />
      {end}
    </header>
  )
}

const Quiet = ({ words }: { readonly words: string }) => <p className="m-0 py-1 text-meta text-muted">{words}</p>

const terminalOf = (tendy: TendyId): Act => ({ kind: "open", subject: { kind: "terminal", tendy } })

function TendyHeader({ view }: { readonly view: TendyHeaderView }) {
  const act = usePresses().send
  const offers = useOffered()
  return (
    <div className="flex min-h-[38px] min-w-0 items-center gap-3">
      <Sprite palette={view.palette} size="small" pose="quiet" ahead={null} />
      <h1 className="m-0 min-w-0 [overflow-wrap:anywhere] text-row-title font-semibold" title={view.name}>
        {view.name}
      </h1>
      {view.role === null ? <span className="text-meta text-muted">Tendy</span> : <RoleChip role={view.role} palette={view.palette} />}
      {view.facts.length === 0 ? null : <span className="flex-none whitespace-nowrap text-meta text-muted">{view.facts.join(" · ")}</span>}
      <LastHeard words={view.heard} className="" />
      {offers.openTerminals ? <IconButton name="terminal" label="Open terminal" size={14} box={28} className="ml-auto" onClick={() => void act(terminalOf(view.tendy))} /> : null}
    </div>
  )
}

function TroubleLine({ trouble }: { readonly trouble: Trouble }) {
  return (
    <div data-trouble={trouble.role} className="flex h-8 min-w-0 items-center gap-2 text-ui">
      <span className="flex w-[30px] flex-none justify-center text-amber">
        <Icon name="wrench" size={14} />
      </span>
      <b className="ml-1 flex-none font-medium text-ink">{trouble.role}</b>
      <span className="min-w-0 [overflow-wrap:anywhere] text-amber">{trouble.words}</span>
    </div>
  )
}

type ProposalPress = { readonly label: string; readonly icon: "check" | "x" | "trash"; readonly act: Act }

function ProposalCard({ marks, who, words, under, presses }: { readonly marks: Readonly<Record<string, string>>; readonly who: AskView["who"]; readonly words: string; readonly under: readonly string[]; readonly presses: readonly ProposalPress[] }) {
  const act = usePresses().send
  const latch = useRef<number | null>(null)
  const [pressed, setPressed] = useState<number | null>(null)
  const press = (which: number, chosen: Act) => {
    if (latch.current !== null) return
    latch.current = which
    setPressed(which)
    Promise.resolve(act(chosen)).catch(() => {
      latch.current = null
      setPressed(null)
    })
  }
  return (
    <article {...marks} className="grid grid-cols-[30px_minmax(0,1fr)] gap-x-3 rounded-press py-3 first:pt-1 last:pb-1">
      <Sprite palette={who.palette} size="mini" pose="quiet" ahead={null} />
      <div className="min-w-0">
        <div className="flex min-h-[18px] min-w-0 flex-wrap items-center gap-x-2 text-meta text-muted">
          <span className="min-w-0 font-medium text-ink [overflow-wrap:anywhere]">{who.name}</span>
          <RoleChip role={who.role} palette={who.palette} />
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{who.garden}</span>
        </div>
        <p className="m-0 mt-1 text-ui font-medium text-ink">{words}</p>
        {under.map((line) => (
          <p key={line} className="m-0 mt-1 text-ui text-muted">
            {line}
          </p>
        ))}
        {presses.length === 0 ? null : (
          <div className="mt-2 flex flex-wrap items-center gap-1">
            {presses.map((each, which) => (
              <button key={each.label} type="button" aria-busy={pressed === which || undefined} disabled={pressed !== null && pressed !== which} className={pressClass("quiet")} onClick={() => press(which, each.act)}>
                {pressed === which ? (
                  <span className="-mx-[3px] inline-flex">
                    <Loader />
                  </span>
                ) : (
                  <Icon name={each.icon} size={14} />
                )}
                {each.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </article>
  )
}

export function NameCard({ name }: { readonly name: NameView }) {
  const offers = useOffered()
  return (
    <ProposalCard
      marks={{ "data-name": name.key }}
      who={name.who}
      words={`Proposes the name “${name.proposed}”`}
      under={[]}
      presses={offeredOnly(offers.tendTendies, [
        { label: "Keep", icon: "check", act: name.keep },
        { label: "Drop", icon: "x", act: name.drop },
      ])}
    />
  )
}

export function DeletionCard({ deletion }: { readonly deletion: DeletionView }) {
  const offers = useOffered()
  return (
    <ProposalCard
      marks={{ "data-deletion": deletion.key }}
      who={deletion.who}
      words={`${deletion.who.name} proposes deleting ${deletion.name} for good`}
      under={[deletion.why, deletion.stays]}
      presses={offeredOnly(offers.tendTendies, [
        { label: "Delete", icon: "trash", act: deletion.remove },
        { label: "Keep", icon: "check", act: deletion.keep },
      ])}
    />
  )
}

export function WaitingCallLine({ line }: { readonly line: WaitingLine }) {
  const act = usePresses().send
  const offers = useOffered()
  const latch = useRef(false)
  const [going, setGoing] = useState(false)
  const drop = () => {
    if (latch.current) return
    latch.current = true
    setGoing(true)
    Promise.resolve(act(line.drop)).catch(() => {
      latch.current = false
      setGoing(false)
    })
  }
  const refused = line.refused
  return (
    <div data-waiting-call={line.key} data-refused={refused === null ? undefined : ""} className="flex min-w-0 items-start gap-2 py-2 text-ui">
      <span className={cx("flex h-[24px] w-[30px] flex-none items-center justify-center", refused === null ? "text-faint" : "text-amber")}>
        <Icon name={refused === null ? "clock" : "x"} size={14} />
      </span>
      <span className="flex min-h-[24px] min-w-0 flex-1 flex-wrap items-center gap-x-2">
        <span className="min-w-0 font-medium text-ink">{line.what}</span>
        {refused === null ? (
          <span className="min-w-0 text-meta text-muted">Waits for the link to {line.machine}</span>
        ) : (
          <span role="alert" className="min-w-0 text-meta text-amber">
            Refused on {line.machine}: {refused}
          </span>
        )}
        <span className={cx(FACT, "flex-none")}>{line.since}</span>
      </span>
      {offers.dropWaiting ? (
        <button type="button" aria-label={`Drop ${line.what}`} aria-busy={going || undefined} className={cx(pressClass("ghost"), "flex-none")} onClick={drop}>
          {going ? (
            <span className="-mx-[3px] inline-flex">
              <Loader />
            </span>
          ) : (
            <Icon name="trash" size={14} />
          )}
          Drop
        </button>
      ) : null}
    </div>
  )
}

const wentAheadOn = (asks: readonly AskView[]): readonly string[] => [...new Set(asks.flatMap((ask) => (ask.wentAheadOn === null ? [] : [ask.wentAheadOn])))]

function WentAhead({ assumption, asks }: { readonly assumption: string; readonly asks: readonly AskView[] }) {
  const act = usePresses().send
  const line = useId()
  return (
    <section aria-labelledby={line} className="mt-3 flex min-w-0 flex-col">
      <p id={line} className="m-0 text-meta font-semibold text-muted [overflow-wrap:anywhere]">Went ahead on: {assumption}</p>
      <ClearTogether alls={clearAllsOf(asks)} said="named" onAct={act} />
      <div className="divide-y divide-line">
        {asks.map((ask) => (
          <AskCard key={ask.key} ask={ask} onAct={act} opens />
        ))}
      </div>
    </section>
  )
}

function NeedsYou({ title, view }: { readonly title: string | null; readonly view: AsksView }) {
  const act = usePresses().send
  const refused = view.waiting.filter((line) => line.refused !== null).length
  const blocking = view.asks.filter((ask) => ask.wentAheadOn === null)
  const wentAhead = view.asks.length - blocking.length
  const waiting = blocking.length + view.troubles.length + view.names.length + view.deletions.length + refused
  const shown = waiting + wentAhead + view.waiting.length - refused
  return (
    <>
      <RegionHeading
        title={title}
        count={waiting}
        said={[`${waiting} waiting on you`, ...(wentAhead === 0 ? [] : [`${wentAhead} went ahead`])].join(", ")}
        voice={waiting === 0 ? "quiet" : "loud"}
        end={
          wentAhead === 0 ? null : (
            <span aria-hidden className={COUNT_VOICE.quiet}>
              {wentAhead} went ahead
            </span>
          )
        }
      />
      {shown === 0 ? <Quiet words="Nothing waits on you." /> : null}
      {view.troubles.map((trouble) => (
        <TroubleLine key={trouble.role} trouble={trouble} />
      ))}
      <ClearTogether alls={clearAllsOf(blocking)} said="named" onAct={act} />
      <div className="divide-y divide-line">
        {blocking.map((ask) => (
          <AskCard key={ask.key} ask={ask} onAct={act} opens />
        ))}
        {view.names.map((name) => (
          <NameCard key={name.key} name={name} />
        ))}
        {view.deletions.map((deletion) => (
          <DeletionCard key={deletion.key} deletion={deletion} />
        ))}
        {view.waiting.map((line) => (
          <WaitingCallLine key={line.key} line={line} />
        ))}
      </div>
      {wentAheadOn(view.asks).map((assumption) => (
        <WentAhead key={assumption} assumption={assumption} asks={view.asks.filter((ask) => ask.wentAheadOn === assumption)} />
      ))}
    </>
  )
}

const POSE_OF: Readonly<Record<FaceState, Pose>> = { needs: "attentive", working: "working", idle: "quiet" }

const opened = (row: TendyRowView): Act => ({ kind: "open", subject: { kind: "tendy", tendy: row.id } })

const downloadsItem = (count: number, onSelect: () => void): readonly MenuItem[] => (count === 0 ? [] : [{ kind: "glyph", label: `Downloads (${String(count)})`, icon: "download", onSelect }])

const offeredOnly = <T,>(offered: boolean, items: readonly T[]): readonly T[] => (offered ? items : [])

const rowMenu = (row: TendyRowView, act: Acts, downloads: readonly MenuItem[], offers: Offered, spot: string): readonly MenuEntry[] => {
  const terminal: readonly MenuItem[] = offeredOnly(offers.openTerminals, [{ kind: "glyph", label: "Open terminal", icon: "terminal", onSelect: () => void act(terminalOf(row.id)) }])
  const rename: readonly MenuItem[] = offeredOnly(offers.tendTendies, [{ kind: "verb", label: "Rename", icon: "pencil", keys: printedFor("rename", "none"), enabled: true, onSelect: () => void act({ kind: "rename", tendy: row.id, spot }) }])
  const moves: readonly MenuItem[] = offeredOnly(offers.tendTendies, [
    {
      kind: "choice",
      label: "Role",
      value: row.moves.role,
      options: row.moves.roles.map(({ value, label }) => ({ value, label, onChoose: () => void act({ kind: "move", tendy: row.id, role: value }) })),
    },
    {
      kind: "choice",
      label: "Grows in",
      value: row.moves.parent,
      options: row.moves.parents.map(({ value, label }) => ({ value, label, onChoose: () => void act({ kind: "adopt", tendy: row.id, parent: value }) })),
    },
  ])
  const ends: readonly MenuItem[] = offeredOnly(offers.tendTendies, [
    { kind: "item", label: "Start over", onSelect: () => void act({ kind: "restart", tendy: row.id }) },
    { kind: "item", label: "Archive", onSelect: () => void act({ kind: "archive", tendy: row.id }) },
  ])
  return menuGroups([...terminal, ...rename, ...downloads], moves, ends)
}

const keep = (event: { readonly stopPropagation: () => void }) => event.stopPropagation()

export function RowMenu({ row, box, spot }: { readonly row: TendyRowView; readonly box: number; readonly spot: string }) {
  const act = usePresses().send
  const shelf = useDownloads()
  const [showing, setShowing] = useState(false)
  const count = downloadsOf(shelf, row.id).length
  const items = rowMenu(row, act, downloadsItem(count, () => setShowing(true)), useOffered(), spot)
  return (
    <>
      {items.length === 0 ? null : <MenuButton items={items} label="More" size={13} box={box} width={280} disabled={false} />}
      {showing && shelf !== null ? <DownloadsDialog tendy={row.id} name={row.name} view={shelf} onClose={() => setShowing(false)} /> : null}
    </>
  )
}

const LINE_STEP = 18

type Placed = { readonly row: TendyRowView; readonly depth: number }

export function WaitingCount({ row }: { readonly row: TendyRowView }) {
  const count = row.waiting.length
  if (count === 0) return null
  return (
    <span data-row-waiting="" className="ml-[6px] hidden flex-none items-center gap-[3px] whitespace-nowrap text-fact text-muted @[168px]:flex">
      <span aria-hidden="true" className="flex text-faint">
        <Icon name="clock" size={12} />
      </span>
      {count} waiting
    </span>
  )
}

const tipWords = (row: TendyRowView, words: readonly string[]): string => [...words, row.heard ?? "", ...row.waiting].filter((part) => part !== "").join(" · ")

type Stop = { readonly stop: boolean; readonly onStop: (tendy: TendyId) => void }

function LineTree({ label, lines, children }: { readonly label: string; readonly lines: readonly ListedLine[]; readonly children: (stopOf: (line: ListedLine) => Stop) => ReactNode }) {
  const act = usePresses().send
  const { current, fold } = useListing()
  const [cursor, setCursor] = useState<TendyId | null>(null)
  const stop = [cursor, current].find((id) => lines.some((line) => line.row.id === id)) ?? lines[0]?.row.id ?? null
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="treeitem"]')]
    const at = items.indexOf(event.target as HTMLElement)
    const step = at === -1 ? null : stepOf(lines, at, event.key)
    if (step === null) return
    event.preventDefault()
    if (step.kind === "go") items[step.to]?.focus()
    if (step.kind === "fold") fold(step.tendy, step.folded)
    if (step.kind === "open") void act(opened(lines[at]!.row))
  }
  return (
    <div role="tree" aria-label={label} className="@container" onKeyDown={onKeyDown}>
      {children((line) => ({ stop: line.row.id === stop, onStop: setCursor }))}
    </div>
  )
}

function FoldButton({ folded, onFold, className }: { readonly folded: boolean; readonly onFold: (folded: boolean) => void; readonly className: string }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={folded ? "Unfold" : "Fold"}
      className={cx("flex h-5 w-3 flex-none cursor-pointer items-center justify-center rounded-chip border-0 bg-transparent p-0 text-faint hover:text-ink", className)}
      onClick={(event) => {
        keep(event)
        onFold(!folded)
      }}
    >
      <Icon name={folded ? "chevron_r" : "chevron_d"} size={11} />
    </button>
  )
}

function TendyLine({ line, placed, stop, onStop }: { readonly line: ListedLine; readonly placed: boolean } & Stop) {
  const act = usePresses().send
  const { current, fold } = useListing()
  const { row, depth } = line
  const shown = shownOf(line, current)
  const folded = line.fold === "folded"
  return (
    <div
      role="treeitem"
      aria-level={depth + 1}
      aria-expanded={line.fold === "leaf" ? undefined : !folded}
      tabIndex={stop ? 0 : -1}
      data-tendy={row.id}
      data-depth={depth}
      title={tipWords(row, [row.line])}
      className={cx("flex min-h-9 min-w-0 cursor-pointer select-none items-center gap-2 rounded-press py-[6px] pr-1 text-ui hover:bg-hover touch:min-h-11", FOCUS_RING)}
      style={{ paddingLeft: 6 + depth * LINE_STEP }}
      onClick={() => act(opened(row))}
      onFocus={() => onStop(row.id)}
    >
      {line.fold === "leaf" ? <span className="w-3 flex-none" /> : <FoldButton folded={folded} onFold={(next) => fold(row.id, next)} className="" />}
      <StateDot state={ROW_STATE[shown.state]} size={6} className="" />
      <Sprite palette={row.palette} size="mini" pose={POSE_OF[shown.state]} ahead={null} />
      <span className="w-[92px] flex-none [overflow-wrap:anywhere] font-medium text-ink @[560px]:w-[128px]">
        <NameInPlace tendy={row.id} name={row.name} spot={lineSpot(row.id)} act={act}>
          {row.name}
        </NameInPlace>
      </span>
      <span className="sr-only">{shown.stateWords}</span>
      <RoleChip role={row.role} palette={row.palette} />
      <span className={cx("min-w-0 flex-1 [overflow-wrap:anywhere]", shown.state === "needs" ? "text-ink" : "text-muted")}>{placed ? `in ${row.place} · ${shown.words}` : shown.words}</span>
      {row.machine === null ? null : (
        <span className="hidden flex-none whitespace-nowrap text-meta text-muted @[560px]:inline" data-machine={row.machine}>
          on {row.machine}
        </span>
      )}
      <LastHeard words={row.heard} className="hidden @[560px]:inline-flex" />
      <WaitingCount row={row} />
      <NeedsCount count={shown.waiting} />
      <span className={cx(FACT, "flex-none")}>{row.age}</span>
      <span className="flex flex-none" onClick={keep} onKeyDown={keep}>
        <RowMenu row={row} box={24} spot={lineSpot(row.id)} />
      </span>
    </div>
  )
}

function NeedsCount({ count }: { readonly count: number }) {
  if (count < 2) return null
  return (
    <span data-waiting="" className="ml-[6px] flex-none font-semibold tabular-nums text-waits-text">
      {count}
    </span>
  )
}

const PLATES: readonly { readonly state: FaceState; readonly label: string }[] = [
  { state: "needs", label: "Needs you" },
  { state: "working", label: "Working" },
  { state: "idle", label: "Idle" },
]

const placedOf = (rows: readonly TendyRowView[], depth: number): readonly Placed[] => rows.flatMap((row) => [{ row, depth }, ...placedOf(row.started, depth + 1)])

const countTendies = (rows: readonly TendyRowView[]): number => placedOf(rows, 0).length

const STAGGER_MS = 400

const startedWords = (count: number): string => (count === 0 ? "" : ` · started ${count}`)

const saidOf = (row: TendyRowView): string => `${row.role} · ${row.line === "" ? stateWordsOf(row.state) : row.line}${startedWords(countTendies(row.started))}`

function TendyMark({ row, order }: { readonly row: TendyRowView; readonly order: number }) {
  const act = usePresses().send
  const state = row.state
  return (
    <Tip text={saidOf(row)}>
      <button
        type="button"
        data-tendy-mark={row.id}
        data-state={state}
        aria-label={`Open ${row.name}`}
        className={cx("relative flex flex-none cursor-pointer rounded-press border-0 bg-transparent p-[3px] hover:bg-hover", FOCUS_RING)}
        onClick={() => act(opened(row))}
      >
        <Sprite palette={row.palette} size="mark" pose={POSE_OF[state]} ahead={order * STAGGER_MS} />
        {state === "needs" ? <span aria-hidden="true" className="absolute right-0 top-0 h-[7px] w-[7px] rounded-full bg-waits" /> : null}
      </button>
    </Tip>
  )
}

function TendyCluster({ rows }: { readonly rows: readonly TendyRowView[] }) {
  return (
    <div className="flex flex-wrap items-end gap-x-2 gap-y-2 py-1" data-tendy-cluster="">
      {rows.map((row, index) => (
        <TendyMark key={row.id} row={row} order={index} />
      ))}
    </div>
  )
}

function TendyLines({ label, rows }: { readonly label: string; readonly rows: readonly TendyRowView[] }) {
  const lines = startedLines(rows, 0)
  return <LineTree label={label} lines={lines}>{(stopOf) => lines.map((line) => <TendyLine key={line.row.id} line={line} placed={false} {...stopOf(line)} />)}</LineTree>
}

type Filed = { readonly state: FaceState; readonly placed: boolean; readonly lines: readonly ListedLine[] }

function TendiesByState({ label, rows }: { readonly label: string; readonly rows: readonly TendyRowView[] }) {
  const filed: readonly Filed[] = placedOf(rows, 0).map(({ row, depth }) => ({ state: row.state, placed: depth > 0, lines: [leafLine(row, 0, [])] }))
  const plates = PLATES.map((plate) => ({ ...plate, held: filed.filter((each) => each.state === plate.state) })).filter((plate) => plate.held.length > 0)
  const lines = plates.flatMap((plate) => plate.held.flatMap((each) => each.lines))
  return (
    <LineTree label={label} lines={lines}>
      {(stopOf) =>
        plates.map(({ state, label: plateLabel, held }) => (
          <div key={state} data-plate={state}>
            <div className="flex h-7 items-center gap-2 px-[10px] text-meta font-medium text-muted">
              {plateLabel}
              <span className={FACT}>{held.length}</span>
            </div>
            {held.flatMap((each) => each.lines.map((line) => <TendyLine key={line.row.id} line={line} placed={each.placed && line.depth === 0} {...stopOf(line)} />))}
          </div>
        ))
      }
    </LineTree>
  )
}

function Folding({ label, rows, lines }: { readonly label: string; readonly rows: readonly TendyRowView[]; readonly lines: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <RegionHeading
        title={label}
        count={open ? countTendies(rows) : rows.length}
        said={null}
        voice="quiet"
        end={
          rows.length === 0 ? null : (
            <button
              type="button"
              aria-expanded={open}
              className={cx("inline-flex h-6 cursor-pointer items-center gap-[6px] whitespace-nowrap rounded-press border border-transparent bg-transparent px-2 text-ui font-medium text-muted enabled:hover:bg-hover", FOCUS_RING)}
              onClick={() => setOpen(!open)}
            >
              <Icon name="list" size={14} />
              {open ? "Hide details" : "Details"}
            </button>
          )
        }
      />
      {rows.length === 0 ? <Quiet words="None yet." /> : null}
      {open ? lines : <TendyCluster rows={rows} />}
    </>
  )
}

function Tendies({ title, view }: { readonly title: string | null; readonly view: TendiesView }) {
  const label = title ?? "Tendies"
  return <Folding label={label} rows={view.tendies} lines={<TendiesByState label={label} rows={view.tendies} />} />
}

function TendiesStarted({ title, view }: { readonly title: string | null; readonly view: TendiesView }) {
  const label = title ?? "Tendies it started"
  return <Folding label={label} rows={view.tendies} lines={<TendyLines label={label} rows={view.tendies} />} />
}

const GARDEN_INSET = 8

const WORDS_INSET = 42.5

const WORDS_VOICE: Readonly<Record<FaceState, string>> = { needs: "text-waits-text", working: "text-ink", idle: "text-muted" }

const tipOf = (row: TendyRowView): string => tipWords(row, [saidOf(row), row.machine === null ? "" : `on ${row.machine}`])

type LineProps = { readonly line: ListedLine; readonly current: TendyId | null } & Stop

const useItem = ({ line, stop, current, onStop }: LineProps) => {
  const act = usePresses().send
  const shown = shownOf(line, current)
  const item = {
    role: "treeitem",
    "aria-level": line.depth + 1,
    "aria-current": shown.marked ? "true" : undefined,
    "aria-expanded": line.fold === "leaf" ? undefined : line.fold === "open",
    tabIndex: stop ? 0 : -1,
    "data-garden": line.row.id,
    "data-name-spot": lineSpot(line.row.id),
    "data-depth": line.depth,
    onClick: () => act(opened(line.row)),
    onFocus: () => onStop(line.row.id),
  } as const
  return { ...shown, act, item, ground: cx("group/line relative min-w-0 cursor-pointer select-none rounded-press pr-[6px] text-meta touch:pr-11", shown.marked ? "bg-selected" : "hover:bg-hover", FOCUS_RING) }
}

const REACHED = "group-hover/line:opacity-100 group-focus-within/line:opacity-100 group-has-[[data-popup-open]]/line:opacity-100 [@media(hover:none)]:opacity-100"
const GIVEN_WAY = "group-hover/line:opacity-0 group-focus-within/line:opacity-0 group-has-[[data-popup-open]]/line:opacity-0 [@media(hover:none)]:opacity-0"

function LineEnd({ row, waits }: { readonly row: TendyRowView; readonly waits: boolean }) {
  return (
    <span className="relative ml-[6px] flex h-5 w-[30px] flex-none items-center justify-end touch:static touch:ml-0 touch:w-0">
      <span data-age="" className={cx("hidden tabular-nums @[168px]:inline touch:hidden", GIVEN_WAY, waits ? "text-waits-text" : "text-muted")}>
        {row.age}
      </span>
      <span className={cx("absolute inset-y-0 right-0 flex items-center opacity-0", REACHED)} onClick={keep} onKeyDown={keep}>
        <RowMenu row={row} box={20} spot={lineSpot(row.id)} />
      </span>
    </span>
  )
}

function GardenLine(props: LineProps) {
  const { row, fold } = props.line
  const { fold: folding } = useListing()
  const { words, state, stateWords, waiting, item, ground, act } = useItem(props)
  const pressing = pressingIn(row)
  return (
    <div {...item} title={tipOf(row)} className={cx(ground, "py-[3px] touch:min-h-11")} style={{ paddingLeft: GARDEN_INSET }}>
      <div className="flex h-6 min-w-0 items-center">
        {fold === "leaf" ? <span className="w-3 flex-none" /> : <FoldButton folded={fold === "folded"} onFold={(next) => folding(row.id, next)} className="" />}
        <span className={cx("relative ml-[2px] flex flex-none", pressing === "idle" && "opacity-50 dark:opacity-100")}>
          <Sprite palette={row.palette} size="small" pose={POSE_OF[pressing]} ahead={null} />
          {pressing === "idle" ? null : <StateDot state={ROW_STATE[pressing]} size={6} className="absolute -right-[2px] top-0" />}
        </span>
        <span className="ml-[6px] min-w-0 flex-1 [overflow-wrap:anywhere] text-ui font-medium text-ink">
          <NameInPlace tendy={row.id} name={row.name} spot={lineSpot(row.id)} act={act}>
            {row.name}
          </NameInPlace>
        </span>
        <WaitingCount row={row} />
        <NeedsCount count={waiting} />
        <LineEnd row={row} waits={state === "needs"} />
      </div>
      <div className={cx("[overflow-wrap:anywhere]", state === "needs" ? "text-waits-text" : "text-muted", words === "" && "hidden touch:block")} style={{ marginLeft: WORDS_INSET }}>
        <span data-state-words="" aria-hidden="true" className="hidden touch:inline">
          {words === "" ? stateWords : `${stateWords} · `}
        </span>
        {words === "" ? null : <span data-said={state}>{words}</span>}
      </div>
      <span className="sr-only">{stateWords}</span>
    </div>
  )
}

const insetOf = (depth: number): number => GARDEN_INSET + WORDS_INSET + (depth - 1) * LINE_STEP

const Rule = () => <span aria-hidden="true" className="absolute inset-y-0 w-px bg-line-strong" style={{ left: GARDEN_INSET + 6 }} />

function InsideLine(props: LineProps) {
  const { row, fold, depth } = props.line
  const { fold: folding } = useListing()
  const { words, state, stateWords, waiting, item, ground, act } = useItem(props)
  return (
    <div {...item} title={`${row.name} · ${tipOf(row)}`} className={cx(ground, "flex min-h-[26px] items-center py-[3px] touch:min-h-11")} style={{ paddingLeft: insetOf(depth) }}>
      <Rule />
      {fold === "leaf" ? null : <FoldButton folded={fold === "folded"} onFold={(next) => folding(row.id, next)} className="absolute -ml-[15px]" />}
      <span data-said={state} className={cx("min-w-0 flex-1 [overflow-wrap:anywhere]", WORDS_VOICE[state])}>
        <NameInPlace tendy={row.id} name={row.name} spot={lineSpot(row.id)} act={act}>
          {words === "" ? row.name : words}
        </NameInPlace>
      </span>
      <span className="sr-only">{stateWords}</span>
      <WaitingCount row={row} />
      <NeedsCount count={waiting} />
      <LineEnd row={row} waits={state === "needs"} />
    </div>
  )
}

function Gardens({ title, view }: { readonly title: string | null; readonly view: TendiesView }) {
  const listing = useListing()
  const lines = gardenLines(view.tendies, listing)
  const lineOf = (line: ListedLine, stop: Stop) => {
    const props = { line, current: listing.current, ...stop }
    if (line.depth === 0) return <GardenLine key={line.row.id} {...props} />
    return <InsideLine key={line.row.id} {...props} />
  }
  return (
    <>
      <RegionHeading title={title} count={view.tendies.length} said={null} voice="quiet" end={null} />
      <LineTree label={title ?? "Gardens"} lines={lines}>
        {(stopOf) => lines.map((line) => lineOf(line, stopOf(line)))}
      </LineTree>
    </>
  )
}

const NOTHING_LISTED = "Nothing is listed here yet."

const boundFrom = (title: string | null, from: string): string | null => {
  if (from === "") return null
  return title === null ? from : fromWords(title, from)
}

function BoundHeading({ title, count }: { readonly title: string | null; readonly count: number | null }) {
  if (title === null) return null
  return (
    <>
      <h3 className="m-0 [overflow-wrap:anywhere] text-meta font-semibold text-ink">{title}</h3>
      {count === null ? null : <span className={COUNT_VOICE.quiet}>{count}</span>}
    </>
  )
}

function BoundList({ title, view }: { readonly title: string | null; readonly view: ListView }) {
  const act = usePresses().send
  if (!view.here) return null
  return (
    <>
      <SourceHead heading={<BoundHeading title={title} count={view.items.length} />} from={boundFrom(title, view.from)} fed={fedBy(view)} />
      {view.unpressed === null ? null : (
        <p data-unpressed className="m-0 pb-2 text-meta text-amber [overflow-wrap:anywhere]">
          {view.unpressed}
        </p>
      )}
      {view.items.length === 0 && view.read.at !== null ? <p className="m-0 text-meta text-muted">{NOTHING_LISTED}</p> : null}
      {view.items.map((item) => (
        <ListRow key={item.id} item={item} on={view.on} onOpen={(tendy) => act({ kind: "open", subject: { kind: "tendy", tendy } })} />
      ))}
    </>
  )
}

function BoundColumns({ title, view }: { readonly title: string | null; readonly view: ListView }) {
  return <ColumnsOf title={title ?? view.from} view={view} act={usePresses().send} />
}

function BoundGraph({ view }: { readonly title: string | null; readonly view: GraphView }) {
  const head = <SourceHead heading={view.name === "" ? null : <h3 className="m-0 text-pane-title font-semibold text-ink">{view.name}</h3>} from={null} fed={{ name: view.name === "" ? view.read.source.name : view.name, on: view.on, read: view.read }} />
  if (view.drawn !== null) return <GraphShown name={view.name} head={head} graph={view.drawn} />
  return (
    <section data-graph-none="" className="flex min-w-0 flex-col gap-1">
      {head}
      {view.none === "" ? null : <p className="m-0 text-meta text-muted [overflow-wrap:anywhere]">{view.none}</p>}
    </section>
  )
}

function AlwaysRunning({ title, view }: { readonly title: string | null; readonly view: RunningView }) {
  return (
    <>
      <RegionHeading title={title} count={view.items.length} said={null} voice="quiet" end={null} />
      <div className="flex flex-wrap gap-x-8">
        {view.items.map((item) => (
          <div key={item.name} className="flex h-7 min-w-0 items-center gap-2 text-ui">
            <b className="flex-none font-medium text-ink">{item.name}</b>
            <span className={cx("[overflow-wrap:anywhere]", item.tone === "plain" ? "text-muted" : TONE_TEXT[item.tone])}>{item.line}</span>
          </div>
        ))}
      </div>
    </>
  )
}

function HeldRows({ held }: { readonly held: HeldView }) {
  if (held.kind === "only") return <p className="m-0 text-meta text-muted">{held.words}</p>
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

function ListenerRow({ line }: { readonly line: ListenerLine }) {
  return (
    <li className="py-0.5">
      <p data-listener="" className="m-0 text-ui text-ink [overflow-wrap:anywhere]">
        <span className="font-medium">{line.name}</span> {line.says}
      </p>
      {line.failed === null ? null : (
        <p data-failed={line.trouble ? "trouble" : "past"} className={cx("m-0 text-meta [overflow-wrap:anywhere]", line.trouble ? "text-amber" : "text-muted")}>
          {line.failed}
        </p>
      )}
    </li>
  )
}

function Holding({ holding }: { readonly holding: HoldingView }) {
  return (
    <li className="flex min-w-0 flex-col gap-1 border-t border-line py-2">
      <div className="flex h-6 min-w-0 items-center gap-2">
        <h4 className="m-0 min-w-0 [overflow-wrap:anywhere] text-row-title font-medium text-ink">{holding.name}</h4>
        <RoleChip role={holding.role} palette={holding.palette} />
      </div>
      <HeldRows held={holding.held} />
      {holding.stopped === null ? null : <p className="m-0 text-meta text-muted">{holding.stopped}</p>}
      {holding.listeners.length === 0 ? null : (
        <ul className="m-0 list-none p-0">
          {holding.listeners.map((line) => (
            <ListenerRow key={line.key} line={line} />
          ))}
        </ul>
      )}
    </li>
  )
}

function Holds({ title, view }: { readonly title: string | null; readonly view: HoldsView }) {
  return (
    <>
      <RegionHeading title={title} count={null} said={null} voice="quiet" end={null} />
      {view.says === null ? null : <Quiet words={view.says} />}
      <ul className="m-0 list-none p-0">
        {view.tendies.map((holding) => (
          <Holding key={holding.tendy} holding={holding} />
        ))}
      </ul>
    </>
  )
}

function PageShown({ maker, drawing, name, bar }: { readonly maker: string | null; readonly drawing: PageDrawing; readonly name: string; readonly bar: PageBar }) {
  const title = maker === null ? name : `${name}, by ${maker}`
  return (
    <PageFetched drawing={drawing} bar={bar}>
      {(body, above) => (
        <CommentablePage
          tendy={drawing.tendy}
          page={drawing.page}
          body={body}
          name={name}
          bar={bar}
          above={above}
          frame={body.kind === "markdown" ? null : <PageFrame title={title} name={name} body={body} on={drawing.on} tendyName={maker ?? "its Tendy"} />}
        />
      )}
    </PageFetched>
  )
}

const UNHELD = "The page's words have not arrived."

function NotPaged({ view, drawing }: { readonly view: DrawingView; readonly drawing: Exclude<Drawing, PageDrawing> }) {
  if (drawing.kind === "view") return <DrawnPieces key={JSON.stringify(drawing.pieces)} by={view.by} pieces={drawing.pieces} on={drawing.on} />
  return <Quiet words={UNHELD} />
}

const CARD_FACE = "box-content flex flex-col gap-2 rounded-card border border-line bg-card p-3"

export const CARD = cx(CARD_FACE, "w-auto min-w-0 max-w-[min(720px,calc(100%-26px))]")

export const WIDE_CARD = cx(CARD_FACE, "w-fit min-w-[calc(100%-26px)]")

const commentedOn = (drawing: Drawing, name: string): { readonly tendy: TendyId; readonly about: CommentAbout } | null => {
  if (drawing.kind === "page") return { tendy: drawing.tendy, about: { kind: "page", page: drawing.page, on: { kind: "page" } } }
  if (drawing.kind === "unheld" || drawing.on.board.kind !== "tendy") return null
  return { tendy: drawing.on.board.tendy, about: regionAbout(drawing.on.region, name) }
}

function CardHead({ name, line, end }: { readonly name: string; readonly line: string; readonly end: ReactNode }) {
  return (
    <header className="flex min-h-7 min-w-0 flex-none flex-wrap items-center gap-2 text-meta text-muted">
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <h3 className="m-0 inline text-meta font-semibold text-ink">{name}</h3>
        {line === "" ? null : ` · ${line}`}
      </div>
      <span className="flex-1" />
      {end}
    </header>
  )
}

export function DrawingCard({ title, view }: { readonly title: string | null; readonly view: DrawingView }) {
  const drawing = view.drawing
  const name = useDrawingNamer()(title, drawing)
  const bar: PageBar = (end, under) => (
    <>
      <CardHead name={name} line={view.line} end={end} />
      {under}
    </>
  )
  const commented = commentedOn(drawing, name)
  const shown =
    drawing.kind === "page" ? (
      <PageShown maker={view.maker} drawing={drawing} name={name} bar={bar} />
    ) : (
      <>
        {bar(null, null)}
        <NotPaged view={view} drawing={drawing} />
      </>
    )
  if (commented === null)
    return (
      <article data-drawing-card="" className={CARD}>
        {shown}
      </article>
    )
  return (
    <Card tendy={commented.tendy} about={commented.about} name={name} proposals={[]} as="article" look={CARD} marks={{ "data-drawing-card": "" }}>
      {shown}
    </Card>
  )
}

function Conversation() {
  return null
}

export const NOTHING_DRAWN = "Nothing is drawn on this board yet."

const NOTHING_ON_IT = "Nothing is drawn on it yet."

function Canvas({ title, view }: { readonly title: string | null; readonly view: CanvasView }) {
  return <CanvasShown title={title} view={view} />
}

function NothingDrawn() {
  const offered = useOffered()
  const board = boardIn(useLive(), offered)
  if (offered.arrangeBoards && board !== null && board.regions.some((shown) => shown.proposals.length > 0)) return null
  return <p className="m-0 text-meta text-muted">{NOTHING_DRAWN}</p>
}

export function CanvasShown({ title, view }: { readonly title: string | null; readonly view: CanvasView }) {
  const holds = useHolds()
  if (view.drawn === null && title === null && holds === "a card") return null
  if (view.drawn === null && title !== null)
    return (
      <article data-drawing-card="" className={CARD}>
        <CardHead name={title} line={view.emptyLine} end={null} />
        <p className="m-0 text-meta text-muted">{NOTHING_ON_IT}</p>
      </article>
    )
  if (view.drawn === null) return <NothingDrawn />
  return (
    <div className="relative flex min-w-0 flex-col" data-canvas={view.tendy}>
      <DrawingCard title={title} view={view.drawn} />
    </div>
  )
}

type Renders = {
  readonly [C in ComponentName]: (props: { readonly title: string | null; readonly view: ShapeViews[(typeof COMPONENTS)[C]] }) => ReactNode
}

export type Width = "reading" | "its columns"

export const WIDTHS: { readonly [C in ComponentName]: Width } = {
  "tendy-header": "reading",
  "needs-you": "reading",
  tendies: "reading",
  "tendies-started": "reading",
  gardens: "reading",
  "bound-list": "reading",
  "bound-columns": "its columns",
  "bound-graph": "reading",
  "always-running": "reading",
  drawn: "reading",
  conversation: "reading",
  canvas: "reading",
  holds: "reading",
}

export const RENDERS: Renders = {
  "tendy-header": TendyHeader,
  "needs-you": NeedsYou,
  tendies: Tendies,
  "tendies-started": TendiesStarted,
  gardens: Gardens,
  "bound-list": BoundList,
  "bound-columns": BoundColumns,
  "bound-graph": BoundGraph,
  "always-running": AlwaysRunning,
  drawn: DrawingCard,
  conversation: Conversation,
  canvas: Canvas,
  holds: Holds,
}


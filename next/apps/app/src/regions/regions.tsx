import { createContext, useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react"

import type { COMPONENTS, ComponentName, TendyId, View } from "../../../../packages/protocol/src/index"
import type {
  Act,
  Acts,
  AsksView,
  AskView,
  CanvasView,
  ConversationView,
  Drawing,
  DrawingView,
  FaceState,
  LetteredOption,
  LineTone,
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
} from "../../../../packages/view/src/index"
import { Sprite } from "../face/sprite"
import { LastHeard } from "../kit/heard"
import { cx, Icon } from "../kit/icons"
import { MenuButton, menuGroups, type MenuEntry } from "../kit/menu"
import { Loader } from "../kit/loader"
import { EmptyState, FOCUS_RING, pressClass, STATE_WORD, StateDot, type DotState } from "../kit/primitives"
import { Tip } from "../kit/tip"
import { CommentablePage } from "../comments/page"
import { PageFetched, type PageBar, type PageDrawing } from "../pages/shown"

export const Acting = createContext<Acts>(() => {})

const useAct = () => useContext(Acting)

const TONE_TEXT: Readonly<Record<LineTone, string>> = { plain: "", ok: "text-green", warn: "text-amber" }

const FACT = "font-mono text-fact text-muted"

const COUNT_VOICE = { quiet: "font-mono text-fact text-faint", loud: "rounded-full bg-amber-wash px-[7px] py-px font-mono text-fact font-medium text-amber" } as const

export function RegionHeading({
  title,
  count,
  voice,
  end,
}: {
  readonly title: string | null
  readonly count: number | null
  readonly voice: keyof typeof COUNT_VOICE
  readonly end: ReactNode
}) {
  if (title === null) return null
  return (
    <header className="mb-1 flex h-7 flex-none items-center gap-2">
      <h3 className="m-0 truncate text-meta font-semibold text-ink">{title}</h3>
      {count === null ? null : <span className={COUNT_VOICE[voice]}>{count}</span>}
      <span className="flex-1" />
      {end}
    </header>
  )
}

const Quiet = ({ words }: { readonly words: string }) => <p className="m-0 py-1 text-meta text-muted">{words}</p>

export function RoleChip({ role, palette }: { readonly role: string; readonly palette: Palette }) {
  return (
    <span
      data-role-chip={palette}
      className="inline-flex h-[18px] flex-none items-center whitespace-nowrap rounded-chip px-[6px] text-fact font-medium"
      style={{ color: `var(--color-${palette}-text)`, background: `var(--color-${palette}-wash)` }}
    >
      {role}
    </span>
  )
}

function TendyHeader({ view }: { readonly view: TendyHeaderView }) {
  const line = view.said
  return (
    <div className="flex h-[38px] min-w-0 items-center gap-3">
      <Sprite palette={view.palette} size="small" pose="quiet" ahead={null} />
      <h1 className="m-0 min-w-0 truncate text-row-title font-semibold" title={view.name}>
        {view.name}
      </h1>
      {view.role === null ? <span className="text-meta text-muted">Tendy</span> : <RoleChip role={view.role} palette={view.palette} />}
      {view.facts.length === 0 ? null : <span className="flex-none whitespace-nowrap text-meta text-muted">{view.facts.join(" · ")}</span>}
      <LastHeard words={view.heard} className="" />
      <span className="min-w-0 flex-1 truncate text-ui text-ink" title={line}>
        {line}
      </span>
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
      <span className="min-w-0 truncate text-amber">{trouble.words}</span>
    </div>
  )
}

const lettered = (ask: AskView, key: string): LetteredOption | null => (key.length === 1 ? (ask.options.find((option) => option.key === key.toUpperCase()) ?? null) : null)

const useWaitEnds = (waitsFor: string | null, free: () => void): void => {
  const was = useRef(waitsFor)
  const freed = useRef(free)
  freed.current = free
  useEffect(() => {
    if (was.current !== null && waitsFor === null) freed.current()
    was.current = waitsFor
  }, [waitsFor])
}

function AskCard({ ask }: { readonly ask: AskView }) {
  const act = useAct()
  const latch = useRef<string | null>(null)
  const [pressed, setPressed] = useState<string | null>(null)
  const who = ask.who
  const free = () => {
    latch.current = null
    setPressed(null)
  }
  useWaitEnds(ask.waitsFor, free)
  const held = ask.waitsFor !== null
  const answer = (option: LetteredOption) => {
    if (latch.current !== null || held) return
    latch.current = option.key
    setPressed(option.key)
    Promise.resolve(act(option.act)).catch(free)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const option = lettered(ask, event.key)
    if (option === null) return
    event.preventDefault()
    answer(option)
  }
  const answerable = ask.options.length > 0
  return (
    <article
      data-ask={ask.key}
      tabIndex={answerable ? 0 : undefined}
      aria-keyshortcuts={answerable ? ask.options.map((option) => option.key).join(" ") : undefined}
      className={cx("grid grid-cols-[30px_minmax(0,1fr)] gap-x-3 rounded-press py-3 first:pt-1 last:pb-1", FOCUS_RING)}
      onKeyDown={answerable ? onKeyDown : undefined}
    >
      <Sprite palette={who.palette} size="mini" pose="attentive" ahead={null} />
      <div className="min-w-0">
        <div className="flex h-[18px] min-w-0 items-center gap-2 text-meta text-muted">
          <span className="truncate font-medium text-ink">{who.name}</span>
          <RoleChip role={who.role} palette={who.palette} />
          <span className="min-w-0 flex-1 truncate">{who.garden}</span>
          <span className={cx(FACT, "flex-none")}>{ask.at}</span>
        </div>
        <p className="m-0 mt-1 text-ui font-medium text-ink">{ask.question}</p>
        {ask.questions === 1 ? null : <p className="m-0 mt-1 text-meta text-muted">{ask.questions} questions</p>}
        {ask.waitsFor === null ? null : (
          <p role="status" className="m-0 mt-1 flex items-center gap-[6px] text-meta text-muted">
            <span className="text-faint">
              <Icon name="clock" size={14} />
            </span>
            Your answer waits for the link to {ask.waitsFor}.
          </p>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {ask.options.map((option) => (
            <button
              key={option.key}
              type="button"
              aria-busy={(pressed === option.key && !held) || undefined}
              disabled={held || (pressed !== null && pressed !== option.key)}
              className={pressClass("quiet")}
              onClick={() => answer(option)}
            >
              {pressed === option.key && !held ? (
                <span className="-mx-[3px] inline-flex">
                  <Loader />
                </span>
              ) : (
                <Icon name="check" size={14} />
              )}
              {option.key} · {option.label}
            </button>
          ))}
          <button type="button" aria-label={`Open ${who.name}`} className={cx(pressClass("ghost"), "ml-auto")} onClick={() => act(ask.open)}>
            <Icon name="external" size={14} />
            Open
          </button>
        </div>
      </div>
    </article>
  )
}

function NameCard({ name }: { readonly name: NameView }) {
  const act = useAct()
  const latch = useRef<"keep" | "drop" | null>(null)
  const [pressed, setPressed] = useState<"keep" | "drop" | null>(null)
  const who = name.who
  const press = (which: "keep" | "drop", chosen: Act) => {
    if (latch.current !== null) return
    latch.current = which
    setPressed(which)
    Promise.resolve(act(chosen)).catch(() => {
      latch.current = null
      setPressed(null)
    })
  }
  const glyph = (which: "keep" | "drop", icon: "check" | "x") =>
    pressed === which ? (
      <span className="-mx-[3px] inline-flex">
        <Loader />
      </span>
    ) : (
      <Icon name={icon} size={14} />
    )
  return (
    <article data-name={name.key} className="grid grid-cols-[30px_minmax(0,1fr)] gap-x-3 rounded-press py-3 first:pt-1 last:pb-1">
      <Sprite palette={who.palette} size="mini" pose="quiet" ahead={null} />
      <div className="min-w-0">
        <div className="flex h-[18px] min-w-0 items-center gap-2 text-meta text-muted">
          <span className="truncate font-medium text-ink">{who.name}</span>
          <RoleChip role={who.role} palette={who.palette} />
          <span className="min-w-0 flex-1 truncate">{who.garden}</span>
        </div>
        <p className="m-0 mt-1 text-ui font-medium text-ink">Proposes the name “{name.proposed}”</p>
        <div className="mt-2 flex flex-wrap items-center gap-1">
          <button type="button" aria-busy={pressed === "keep" || undefined} disabled={pressed === "drop"} className={pressClass("quiet")} onClick={() => press("keep", name.keep)}>
            {glyph("keep", "check")}
            Keep
          </button>
          <button type="button" aria-busy={pressed === "drop" || undefined} disabled={pressed === "keep"} className={pressClass("quiet")} onClick={() => press("drop", name.drop)}>
            {glyph("drop", "x")}
            Drop
          </button>
        </div>
      </div>
    </article>
  )
}

function WaitingCallLine({ line }: { readonly line: WaitingLine }) {
  const act = useAct()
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
    </div>
  )
}

function NeedsYou({ title, view }: { readonly title: string | null; readonly view: AsksView }) {
  const refused = view.waiting.filter((line) => line.refused !== null).length
  const waiting = view.asks.length + view.troubles.length + view.names.length + refused
  const shown = waiting + view.waiting.length - refused
  return (
    <>
      <RegionHeading title={title} count={waiting} voice={waiting === 0 ? "quiet" : "loud"} end={null} />
      {shown === 0 ? <Quiet words="Nothing waits on you." /> : null}
      {view.troubles.map((trouble) => (
        <TroubleLine key={trouble.role} trouble={trouble} />
      ))}
      <div className="divide-y divide-line">
        {view.asks.map((ask) => (
          <AskCard key={ask.key} ask={ask} />
        ))}
        {view.names.map((name) => (
          <NameCard key={name.key} name={name} />
        ))}
        {view.waiting.map((line) => (
          <WaitingCallLine key={line.key} line={line} />
        ))}
      </div>
    </>
  )
}

const ROW_STATE: Readonly<Record<FaceState, DotState>> = { needs: "needs", working: "working", idle: "resting" }

const POSE_OF: Readonly<Record<FaceState, Pose>> = { needs: "attentive", working: "working", idle: "quiet" }

const opened = (row: TendyRowView): Act => ({ kind: "open", subject: { kind: "tendy", tendy: row.id } })

const rowMenu = (row: TendyRowView, act: Acts): readonly MenuEntry[] =>
  menuGroups(
    [{ kind: "item", label: "Rename", onSelect: () => void act({ kind: "rename", tendy: row.id }) }],
    [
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
    ],
    [
      { kind: "item", label: "Start over", onSelect: () => void act({ kind: "restart", tendy: row.id }) },
      { kind: "item", label: "Archive", onSelect: () => void act({ kind: "archive", tendy: row.id }) },
    ],
  )

const keep = (event: { readonly stopPropagation: () => void }) => event.stopPropagation()

const LINE_STEP = 18

type Placed = { readonly row: TendyRowView; readonly depth: number }

function WaitingCount({ row }: { readonly row: TendyRowView }) {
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

function TendyLine({ row, depth, placed }: { readonly row: TendyRowView; readonly depth: number; readonly placed: boolean }) {
  const act = useAct()
  const open = () => act(opened(row))
  return (
    <div
      role="button"
      tabIndex={0}
      data-tendy={row.id}
      data-depth={depth}
      title={tipWords(row, [row.line])}
      className={cx("flex h-9 min-w-0 cursor-pointer select-none items-center gap-2 rounded-press pr-1 text-ui hover:bg-hover", FOCUS_RING)}
      style={{ paddingLeft: 6 + depth * LINE_STEP }}
      onClick={open}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return
        event.preventDefault()
        open()
      }}
    >
      <StateDot state={ROW_STATE[row.state]} size={6} className="" />
      <Sprite palette={row.palette} size="mini" pose={POSE_OF[row.state]} ahead={null} />
      <span className="w-[92px] flex-none truncate font-medium text-ink @[560px]:w-[128px]">{row.name}</span>
      <span className="sr-only">{STATE_WORD[ROW_STATE[row.state]]}</span>
      <RoleChip role={row.role} palette={row.palette} />
      <span className={cx("min-w-0 flex-1 truncate", row.state === "needs" ? "text-ink" : "text-muted")}>{placed ? `in ${row.place} · ${row.line}` : row.line}</span>
      {row.machine === null ? null : (
        <span className="hidden flex-none whitespace-nowrap text-meta text-muted @[560px]:inline" data-machine={row.machine}>
          on {row.machine}
        </span>
      )}
      <LastHeard words={row.heard} className="hidden @[560px]:inline-flex" />
      <WaitingCount row={row} />
      <span className={cx(FACT, "flex-none")}>{row.age}</span>
      <span className="flex flex-none" onClick={keep} onKeyDown={keep}>
        <MenuButton items={rowMenu(row, act)} label="More" size={13} box={24} width={280} />
      </span>
    </div>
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

const saidOf = (row: TendyRowView): string => `${row.role} · ${row.line === "" ? STATE_WORD[ROW_STATE[row.state]] : row.line}${startedWords(countTendies(row.started))}`

function TendyMark({ row, order }: { readonly row: TendyRowView; readonly order: number }) {
  const act = useAct()
  return (
    <Tip text={saidOf(row)}>
      <button
        type="button"
        data-tendy-mark={row.id}
        data-state={row.state}
        aria-label={`Open ${row.name}`}
        className={cx("relative flex flex-none cursor-pointer rounded-press border-0 bg-transparent p-[3px] hover:bg-hover", FOCUS_RING)}
        onClick={() => act(opened(row))}
      >
        <Sprite palette={row.palette} size="mark" pose={POSE_OF[row.state]} ahead={order * STAGGER_MS} />
        {row.state === "needs" ? <span aria-hidden="true" className="absolute right-0 top-0 h-[7px] w-[7px] rounded-full bg-amber" /> : null}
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

function TendyLines({ rows }: { readonly rows: readonly TendyRowView[] }) {
  return (
    <div className="@container">
      {placedOf(rows, 0).map(({ row, depth }) => (
        <TendyLine key={row.id} row={row} depth={depth} placed={false} />
      ))}
    </div>
  )
}

function TendiesByState({ rows }: { readonly rows: readonly TendyRowView[] }) {
  const all = placedOf(rows, 0)
  return (
    <div className="@container">
      {PLATES.map(({ state, label }) => {
        const filed = all.filter(({ row }) => row.state === state)
        if (filed.length === 0) return null
        return (
          <div key={state} data-plate={state}>
            <div className="flex h-7 items-center gap-2 px-[10px] text-meta font-medium text-muted">
              {label}
              <span className={FACT}>{filed.length}</span>
            </div>
            {filed.map(({ row, depth }) => (
              <TendyLine key={row.id} row={row} depth={0} placed={depth > 0} />
            ))}
          </div>
        )
      })}
    </div>
  )
}

function Folding({ label, rows, lines }: { readonly label: string; readonly rows: readonly TendyRowView[]; readonly lines: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <RegionHeading
        title={label}
        count={open ? countTendies(rows) : rows.length}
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
  return <Folding label={title ?? "Tendies"} rows={view.tendies} lines={<TendiesByState rows={view.tendies} />} />
}

function TendiesStarted({ title, view }: { readonly title: string | null; readonly view: TendiesView }) {
  return <Folding label={title ?? "Tendies it started"} rows={view.tendies} lines={<TendyLines rows={view.tendies} />} />
}

const GARDEN_INSET = 8

const WORDS_INSET = 42.5

const URGENCY: readonly FaceState[] = PLATES.map((plate) => plate.state)

const insideOf = (row: TendyRowView): readonly TendyRowView[] => placedOf(row.started, 0).map((placed) => placed.row)

const pressingAmong = (rows: readonly TendyRowView[]): FaceState => URGENCY.find((state) => rows.some((row) => row.state === state)) ?? "idle"

const pressingIn = (row: TendyRowView): FaceState => pressingAmong([row, ...insideOf(row)])

const byPressing = (rows: readonly TendyRowView[]): readonly TendyRowView[] => [...rows].sort((left, right) => URGENCY.indexOf(pressingIn(left)) - URGENCY.indexOf(pressingIn(right)))

export type Listing = {
  readonly current: TendyId | null
  readonly folds: ReadonlyMap<TendyId, boolean>
  readonly fold: (tendy: TendyId, folded: boolean) => void
}

const Listed = createContext<Listing | null>(null)

export function ListingKept({ current, children }: { readonly current: TendyId | null; readonly children: ReactNode }) {
  const [folds, setFolds] = useState<ReadonlyMap<TendyId, boolean>>(new Map())
  const listing = useMemo<Listing>(() => ({ current, folds, fold: (tendy, folded) => setFolds((held) => new Map([...held, [tendy, folded]])) }), [current, folds])
  return <Listed.Provider value={listing}>{children}</Listed.Provider>
}

const useListing = (): Listing => {
  const listing = useContext(Listed)
  if (listing === null) throw new Error("A gardens list is drawn outside the shell that keeps its folds.")
  return listing
}

type Fold = "leaf" | "open" | "folded"

type ListedLine = { readonly row: TendyRowView; readonly depth: 0 | 1; readonly fold: Fold }

const foldOf = (row: TendyRowView, { current, folds }: Listing): Fold => {
  if (row.started.length === 0) return "leaf"
  const unasked = row.id !== current && !insideOf(row).some((each) => each.state === "needs" || each.id === current)
  return (folds.get(row.id) ?? unasked) ? "folded" : "open"
}

const linesIn = (rows: readonly TendyRowView[], listing: Listing): readonly ListedLine[] =>
  byPressing(rows).flatMap((row) => {
    const fold = foldOf(row, listing)
    const inside = fold === "open" ? byPressing(row.started).map((started): ListedLine => ({ row: started, depth: 1, fold: "leaf" })) : []
    return [{ row, depth: 0, fold }, ...inside]
  })

type Step = { readonly kind: "go"; readonly to: number } | { readonly kind: "fold"; readonly tendy: TendyId; readonly folded: boolean } | { readonly kind: "open" }

const stepOf = (lines: readonly ListedLine[], at: number, key: string): Step | null => {
  const line = lines[at]!
  const go = (to: number): Step => ({ kind: "go", to: Math.min(lines.length - 1, Math.max(0, to)) })
  const into = (): Step | null => {
    if (line.fold === "leaf") return null
    return line.fold === "folded" ? { kind: "fold", tendy: line.row.id, folded: false } : go(at + 1)
  }
  const out = (): Step | null => {
    if (line.fold === "open") return { kind: "fold", tendy: line.row.id, folded: true }
    const parent = lines
      .slice(0, at)
      .map((each): number => each.depth)
      .lastIndexOf(line.depth - 1)
    return parent === -1 ? null : go(parent)
  }
  const steps = new Map<string, () => Step | null>([
    ["ArrowDown", () => go(at + 1)],
    ["ArrowUp", () => go(at - 1)],
    ["Home", () => go(0)],
    ["End", () => go(lines.length - 1)],
    ["ArrowRight", into],
    ["ArrowLeft", out],
    ["Enter", () => ({ kind: "open" })],
    [" ", () => ({ kind: "open" })],
  ])
  return steps.get(key)?.() ?? null
}

const WORDS_VOICE: Readonly<Record<FaceState, string>> = { needs: "text-amber", working: "text-ink", idle: "text-muted" }

const tipOf = (row: TendyRowView): string => tipWords(row, [saidOf(row), row.machine === null ? "" : `on ${row.machine}`])

type Shown = {
  readonly words: string
  readonly state: FaceState
  readonly marked: boolean
  readonly waiting: number
}

const shownOf = ({ row, fold }: ListedLine, current: TendyId | null): Shown => {
  const away = fold === "open" ? [] : insideOf(row)
  const asking = [row, ...away].find((each) => each.state === "needs")
  return {
    words: (asking ?? row).line,
    state: pressingAmong([row, ...away]),
    marked: row.id === current || away.some((each) => each.id === current),
    waiting: away.filter((each) => each.state === "needs").length,
  }
}

type LineProps = {
  readonly line: ListedLine
  readonly stop: boolean
  readonly current: TendyId | null
  readonly onStop: (tendy: TendyId) => void
}

const useItem = ({ line, stop, current, onStop }: LineProps) => {
  const act = useAct()
  const shown = shownOf(line, current)
  const item = {
    role: "treeitem",
    "aria-level": line.depth + 1,
    "aria-current": shown.marked ? "true" : undefined,
    tabIndex: stop ? 0 : -1,
    "data-garden": line.row.id,
    "data-depth": line.depth,
    onClick: () => act(opened(line.row)),
    onFocus: () => onStop(line.row.id),
  } as const
  return { ...shown, item, ground: cx("group/line relative min-w-0 cursor-pointer select-none rounded-press pr-[6px] text-meta", shown.marked ? "bg-selected" : "hover:bg-hover", FOCUS_RING) }
}

const REACHED = "group-hover/line:opacity-100 group-focus-within/line:opacity-100 group-has-[[data-popup-open]]/line:opacity-100 [@media(hover:none)]:opacity-100"
const GIVEN_WAY = "group-hover/line:opacity-0 group-focus-within/line:opacity-0 group-has-[[data-popup-open]]/line:opacity-0 [@media(hover:none)]:opacity-0"

function LineEnd({ row, waits }: { readonly row: TendyRowView; readonly waits: boolean }) {
  const act = useAct()
  return (
    <span className="relative ml-[6px] flex h-5 w-[30px] flex-none items-center justify-end">
      <span data-age="" className={cx("hidden tabular-nums @[168px]:inline", GIVEN_WAY, waits ? "text-amber" : "text-muted")}>
        {row.age}
      </span>
      <span className={cx("absolute inset-y-0 right-0 flex items-center opacity-0", REACHED)} onClick={keep} onKeyDown={keep}>
        <MenuButton items={rowMenu(row, act)} label="More" size={13} box={20} width={280} />
      </span>
    </span>
  )
}

function GardenLine(props: LineProps & { readonly onFold: Listing["fold"] }) {
  const { row, fold } = props.line
  const { words, state, waiting, item, ground } = useItem(props)
  const pressing = pressingIn(row)
  const folded = fold === "folded"
  return (
    <div {...item} aria-expanded={fold === "leaf" ? undefined : !folded} title={tipOf(row)} className={cx(ground, "py-[3px]")} style={{ paddingLeft: GARDEN_INSET }}>
      <div className="flex h-6 min-w-0 items-center">
        {fold === "leaf" ? (
          <span className="w-3 flex-none" />
        ) : (
          <button
            type="button"
            tabIndex={-1}
            aria-label={folded ? "Unfold" : "Fold"}
            className="flex h-5 w-3 flex-none cursor-pointer items-center justify-center rounded-chip border-0 bg-transparent p-0 text-faint hover:text-ink"
            onClick={(event) => {
              keep(event)
              props.onFold(row.id, !folded)
            }}
          >
            <Icon name={folded ? "chevron_r" : "chevron_d"} size={11} />
          </button>
        )}
        <span className={cx("relative ml-[2px] flex flex-none", pressing === "idle" && "opacity-50 dark:opacity-100")}>
          <Sprite palette={row.palette} size="small" pose={POSE_OF[pressing]} ahead={null} />
          {pressing === "idle" ? null : <StateDot state={ROW_STATE[pressing]} size={6} className="absolute -right-[2px] top-0" />}
        </span>
        <span className="ml-[6px] min-w-0 flex-1 truncate text-ui font-medium text-ink">{row.name}</span>
        <WaitingCount row={row} />
        {waiting < 2 ? null : (
          <span data-waiting="" className="ml-[6px] flex-none font-semibold tabular-nums text-amber">
            {waiting}
          </span>
        )}
        <LineEnd row={row} waits={state === "needs"} />
      </div>
      {words === "" ? null : (
        <div data-said={state} className={cx("truncate", state === "needs" ? "text-amber" : "text-muted")} style={{ marginLeft: WORDS_INSET }}>
          {words}
        </div>
      )}
      <span className="sr-only">{STATE_WORD[ROW_STATE[state]]}</span>
    </div>
  )
}

function InsideLine(props: LineProps) {
  const { row } = props.line
  const { words, state, item, ground } = useItem(props)
  return (
    <div {...item} title={`${row.name} · ${tipOf(row)}`} className={cx(ground, "flex h-[26px] items-center")} style={{ paddingLeft: GARDEN_INSET + WORDS_INSET }}>
      <span aria-hidden="true" className="absolute inset-y-0 w-px bg-line-strong" style={{ left: GARDEN_INSET + 6 }} />
      <span data-said={state} className={cx("min-w-0 flex-1 truncate", WORDS_VOICE[state])}>
        {words === "" ? row.name : words}
      </span>
      <span className="sr-only">{STATE_WORD[ROW_STATE[state]]}</span>
      <WaitingCount row={row} />
      <LineEnd row={row} waits={state === "needs"} />
    </div>
  )
}

function Gardens({ title, view }: { readonly title: string | null; readonly view: TendiesView }) {
  const act = useAct()
  const listing = useListing()
  const { current, fold } = listing
  const [cursor, setCursor] = useState<TendyId | null>(null)
  const lines = linesIn(view.tendies, listing)
  const stop = [cursor, current].find((id) => lines.some((line) => line.row.id === id)) ?? lines[0]?.row.id ?? null
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = lines.findIndex((line) => line.row.id === (event.target as HTMLElement).getAttribute("data-garden"))
    const step = at === -1 ? null : stepOf(lines, at, event.key)
    if (step === null) return
    event.preventDefault()
    if (step.kind === "go") event.currentTarget.querySelectorAll<HTMLElement>('[role="treeitem"]')[step.to]?.focus()
    if (step.kind === "fold") fold(step.tendy, step.folded)
    if (step.kind === "open") void act(opened(lines[at]!.row))
  }
  return (
    <>
      <RegionHeading title={title} count={view.tendies.length} voice="quiet" end={null} />
      <div role="tree" aria-label={title ?? "Gardens"} className="@container" onKeyDown={onKeyDown}>
        {lines.map((line) => {
          const props = { line, stop: line.row.id === stop, current, onStop: setCursor }
          return line.depth === 0 ? <GardenLine key={line.row.id} {...props} onFold={fold} /> : <InsideLine key={line.row.id} {...props} />
        })}
      </div>
    </>
  )
}

function BoundList({ title, view }: { readonly title: string | null; readonly view: ListView }) {
  return (
    <>
      <RegionHeading title={title} count={view.items.length} voice="quiet" end={<span className={cx(FACT, "truncate")}>{view.from}</span>} />
      {view.items.map((item) => (
        <div key={item.id} className="grid grid-cols-[70px_minmax(0,1fr)_auto] items-baseline gap-x-2 border-t border-line py-2 text-ui">
          <span className={FACT}>{item.id}</span>
          <span className="truncate">{item.title}</span>
          <span className={FACT}>{item.end}</span>
          {item.word === null ? null : <span className={cx("col-start-2 text-meta", TONE_TEXT[item.tone])}>{item.word}</span>}
        </div>
      ))}
    </>
  )
}

function AlwaysRunning({ title, view }: { readonly title: string | null; readonly view: RunningView }) {
  return (
    <>
      <RegionHeading title={title} count={view.items.length} voice="quiet" end={null} />
      <div className="flex flex-wrap gap-x-8">
        {view.items.map((item) => (
          <div key={item.name} className="flex h-7 min-w-0 items-center gap-2 text-ui">
            <b className="flex-none font-medium text-ink">{item.name}</b>
            <span className={cx("truncate", item.tone === "plain" ? "text-muted" : TONE_TEXT[item.tone])}>{item.line}</span>
          </div>
        ))}
      </div>
    </>
  )
}

const wordsOf = (view: View): readonly string[] => {
  if (view.kind === "stack" || view.kind === "row" || view.kind === "card" || view.kind === "list") return view.items.flatMap(wordsOf)
  if (view.kind === "heading") return [view.text]
  if (view.kind === "prose") return [view.markdown]
  if (view.kind === "word") return [view.words]
  if (view.kind === "note") return [view.text]
  if (view.kind === "opens") return [view.label]
  return []
}

const PAGE_POLICY = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><base target="_blank">`

function Words({ by, view }: { readonly by: string; readonly view: View }) {
  return (
    <div data-drawn={by} className="flex min-h-[160px] flex-col gap-2 text-prose text-ink">
      {wordsOf(view).map((words, index) => (
        <p key={index} className="m-0 whitespace-pre-wrap">
          {words}
        </p>
      ))}
    </div>
  )
}

const framed = (by: string, page: string, html: string): ReactNode => (
  <iframe title={`${page}, by ${by}`} sandbox="" srcDoc={`${PAGE_POLICY}${html}`} className="block min-h-[160px] w-full flex-1 border-0" />
)

function PageShown({ by, drawing, bar }: { readonly by: string; readonly drawing: PageDrawing; readonly bar: PageBar }) {
  return (
    <PageFetched drawing={drawing} bar={bar}>
      {(body, above) => <CommentablePage tendy={drawing.tendy} page={drawing.page} body={body} bar={bar} above={above} frame={body.kind === "html" ? framed(by, drawing.page, body.html) : null} />}
    </PageFetched>
  )
}

function NotPaged({ view, drawing }: { readonly view: DrawingView; readonly drawing: Exclude<Drawing, PageDrawing> }) {
  if (drawing.kind === "view") return <Words by={view.by} view={drawing.view} />
  return <Quiet words={`${view.by} put the page ${drawing.page} here, but its words have not arrived.`} />
}

const drawnBy = (by: string) => <span className={cx(FACT, "truncate")}>drawn by {by}</span>

const pageBar: PageBar = (end, under) => (
  <>
    <header className="mb-1 flex h-7 flex-none items-center gap-2">
      <span className="flex-1" />
      {end}
    </header>
    {under}
  </>
)

function Drawn({ title, view }: { readonly title: string | null; readonly view: DrawingView }) {
  const drawing = view.drawing
  if (drawing.kind !== "page")
    return (
      <>
        <RegionHeading title={title} count={null} voice="quiet" end={drawnBy(view.by)} />
        <NotPaged view={view} drawing={drawing} />
      </>
    )
  const bar: PageBar = (end, under) =>
    title === null ? (
      pageBar(
        <>
          {drawnBy(view.by)}
          {end}
        </>,
        under,
      )
    ) : (
      <>
        <RegionHeading
          title={title}
          count={null}
          voice="quiet"
          end={
            <>
              {drawnBy(view.by)}
              {end}
            </>
          }
        />
        {under}
      </>
    )
  return <PageShown by={view.by} drawing={drawing} bar={bar} />
}

export type Surfaces = { readonly conversation: (tendy: TendyId, started: ReactNode) => ReactNode }

export const Surfacing = createContext<Surfaces>({ conversation: () => null })

function Started({ rows }: { readonly rows: readonly TendyRowView[] }) {
  if (rows.length === 0) return null
  return (
    <section data-started="" className="max-h-[40vh] overflow-y-auto">
      <Folding label="Tendies it started" rows={rows} lines={<TendyLines rows={rows} />} />
    </section>
  )
}

function Conversation({ view }: { readonly view: ConversationView }) {
  const { conversation } = useContext(Surfacing)
  return (
    <div className="relative min-h-[420px] flex-1" data-conversation={view.tendy}>
      <div className="absolute inset-0 flex flex-col">{conversation(view.tendy, <Started rows={view.started} />)}</div>
    </div>
  )
}

function Canvas({ view }: { readonly view: CanvasView }) {
  const drawn = view.drawn
  if (drawn === null)
    return (
      <div className="relative flex min-h-[420px] flex-1 flex-col items-center justify-center" data-canvas={view.tendy}>
        <EmptyState icon="shapes">This Tendy has no canvas yet.</EmptyState>
      </div>
    )
  const drawing = drawn.drawing
  if (drawing.kind === "page" && drawing.format === "html")
    return (
      <div className="relative flex min-h-[420px] flex-1 flex-col" data-canvas={view.tendy}>
        <PageShown by={drawn.by} drawing={drawing} bar={(end, under) => <div className="px-4 pt-2">{pageBar(end, under)}</div>} />
      </div>
    )
  if (drawing.kind === "page")
    return (
      <div className="relative flex min-h-[420px] flex-1 flex-col px-6 py-5" data-canvas={view.tendy}>
        <PageShown by={drawn.by} drawing={drawing} bar={pageBar} />
      </div>
    )
  return (
    <div className="relative flex min-h-[420px] flex-1 flex-col px-6 py-5" data-canvas={view.tendy}>
      {drawing.kind === "view" ? <div className="mb-2 flex">{drawnBy(drawn.by)}</div> : null}
      <NotPaged view={drawn} drawing={drawing} />
    </div>
  )
}

type Renders = {
  readonly [C in ComponentName]: (props: { readonly title: string | null; readonly view: ShapeViews[(typeof COMPONENTS)[C]] }) => ReactNode
}

export const RENDERS: Renders = {
  "tendy-header": TendyHeader,
  "needs-you": NeedsYou,
  tendies: Tendies,
  "tendies-started": TendiesStarted,
  gardens: Gardens,
  "bound-list": BoundList,
  "always-running": AlwaysRunning,
  drawn: Drawn,
  conversation: Conversation,
  canvas: Canvas,
}

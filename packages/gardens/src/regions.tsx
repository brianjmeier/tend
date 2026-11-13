import { createContext, useContext, useState, type ReactNode } from "react"

import { cx } from "../../kit/src/cx"
import { MenuButton } from "../../kit/src/menu-button"
import { menuGroups, type MenuEntry } from "../../kit/src/overlays"
import { Icon } from "../../kit/src/icons"
import { FOCUS_RING, Press, pressClass, STATE_WORD, StateDot, type LifeState } from "../../kit/src/primitives"
import { SidebarRow } from "../../kit/src/rows"
import { Tip } from "../../kit/src/tip"
import type { COMPONENTS, ComponentName } from "../../protocol/src/garden-template"
import type { BoardPlace } from "../../protocol/src/session-ask"
import { Sprite } from "./sprite"
import type { Pose } from "./sprite-poses"
import type { Palette } from "./garden"
import type {
  Act,
  Acts,
  Ask,
  AsksView,
  CanvasView,
  ConversationView,
  DrawingView,
  ListView,
  PlacedAsk,
  RunningView,
  ShapeViews,
  TendiesView,
  TendyHeaderView,
  TendyRowView,
  TendyState,
  Tone,
} from "./views"

export const Acting = createContext<Acts>(() => {})

const useAct = () => useContext(Acting)

const TONE_TEXT: Readonly<Record<Tone, string>> = { plain: "", ok: "text-green", warn: "text-amber" }

const FACT = "font-mono text-fact text-muted"

const DRAWN_POLICY = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><base target="_blank">`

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
      <span className="min-w-0 flex-1 truncate text-ui text-ink" title={line}>
        {line}
      </span>
    </div>
  )
}

function AskQuestion({ ask, className }: { readonly ask: Ask; readonly className: string }) {
  return (
    <>
      <p className={cx("m-0 text-ui font-medium text-ink", className)}>{ask.question}</p>
      {ask.questions === 1 ? null : <p className="m-0 mt-1 text-meta text-muted">{ask.questions} questions</p>}
    </>
  )
}

function AskPresses({ ask, end }: { readonly ask: Ask; readonly end: ReactNode }) {
  const act = useAct()
  const [pressed, setPressed] = useState<string | null>(null)
  const answer = (option: Ask["options"][number]) => {
    if (pressed !== null) return
    setPressed(option.key)
    Promise.resolve(act(option.act)).catch(() => setPressed(null))
  }
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1">
      {ask.options.map((option) => (
        <Press
          key={option.key}
          size="sm"
          icon="check"
          busy={pressed === option.key}
          disabled={pressed !== null && pressed !== option.key}
          onClick={() => answer(option)}
        >
          {option.key} · {option.label}
        </Press>
      ))}
      {end}
    </div>
  )
}

function AskCard({ ask }: { readonly ask: Ask }) {
  const act = useAct()
  const who = ask.who
  return (
    <article className="grid grid-cols-[30px_minmax(0,1fr)] gap-x-3 py-3 first:pt-1 last:pb-1" data-ask={ask.key}>
      <Sprite palette={who.palette} size="mini" pose="attentive" ahead={null} />
      <div className="min-w-0">
        <div className="flex h-[18px] min-w-0 items-center gap-2 text-meta text-muted">
          <span className="truncate font-medium text-ink">{who.name}</span>
          <RoleChip role={who.role} palette={who.palette} />
          <span className="min-w-0 flex-1 truncate">{who.garden}</span>
          {ask.about === null ? null : (
            <span className="inline-flex flex-none items-center gap-1">
              <Icon name="shapes" size={12} />
              on the canvas
            </span>
          )}
          <span className={cx(FACT, "flex-none")}>{ask.at}</span>
        </div>
        <AskQuestion ask={ask} className="mt-1" />
        <AskPresses
          ask={ask}
          end={
            <Press kind="ghost" size="sm" icon="external" label={`Open ${who.name}`} className="ml-auto" onClick={() => act(ask.open)}>
              Open
            </Press>
          }
        />
      </div>
    </article>
  )
}

function AskNote({ ask }: { readonly ask: Ask }) {
  return (
    <article className="w-[280px] rounded-pane border border-line bg-card p-3 shadow-card" data-ask-note={ask.key}>
      <AskQuestion ask={ask} className="" />
      <AskPresses ask={ask} end={null} />
    </article>
  )
}

function AsksUnread({ read }: { readonly read: AsksView["read"] }) {
  const act = useAct()
  if (read.phase === "failed") {
    return (
      <div className="flex items-center gap-2 py-1" data-asks-unread="">
        <p className="m-0 min-w-0 flex-1 text-meta text-amber">Tend's questions could not be read: {read.message}</p>
        <Press kind="ghost" size="sm" icon="refresh" onClick={() => act(read.retry)}>
          Retry
        </Press>
      </div>
    )
  }
  return null
}

function NeedsYou({ title, view }: { readonly title: string | null; readonly view: AsksView }) {
  const settled = view.read.phase === "ready"
  return (
    <>
      <RegionHeading title={title} count={settled || view.asks.length > 0 ? view.asks.length : null} voice={view.asks.length === 0 ? "quiet" : "loud"} end={null} />
      <AsksUnread read={view.read} />
      {settled && view.asks.length === 0 ? <Quiet words="Nothing waits on you." /> : null}
      <div className="divide-y divide-line">
        {view.asks.map((ask) => (
          <AskCard key={ask.key} ask={ask} />
        ))}
      </div>
    </>
  )
}

const ROW_STATE: Readonly<Record<TendyState, LifeState>> = { needs: "needs", working: "working", idle: "resting" }

const POSE_OF: Readonly<Record<TendyState, Pose>> = { needs: "attentive", working: "working", idle: "quiet" }

const rowMenu = (row: TendyRowView, act: (act: Act) => void): readonly MenuEntry[] =>
  menuGroups(
    [{ label: "Rename", onSelect: () => act({ kind: "rename", tendy: row.id }) }],
    [
      { label: "Role", choice: { value: row.moves.role, options: row.moves.roles, onChoose: (role) => act({ kind: "move", tendy: row.id, role }) } },
      { label: "Grows in", choice: { value: row.moves.parent, options: row.moves.parents, onChoose: (parent) => act({ kind: "adopt", tendy: row.id, parent }) } },
    ],
    [
      { label: "Start over", onSelect: () => act({ kind: "restart", tendy: row.id }) },
      { label: "Archive", onSelect: () => act({ kind: "archive", tendy: row.id }) },
    ],
  )

const keep = (event: { readonly stopPropagation: () => void }) => event.stopPropagation()

const LINE_STEP = 18

type Placed = { readonly row: TendyRowView; readonly depth: number }

function TendyLine({ row, depth, placed }: { readonly row: TendyRowView; readonly depth: number; readonly placed: boolean }) {
  const act = useAct()
  const open = () => act({ kind: "open", tab: { kind: "tendy", id: row.id, name: row.name } })
  return (
    <div
      role="button"
      tabIndex={0}
      data-tendy={row.id}
      data-depth={depth}
      title={row.line}
      className={cx("flex h-9 min-w-0 cursor-pointer select-none items-center gap-2 rounded-press pr-1 text-ui hover:bg-hover", FOCUS_RING)}
      style={{ paddingLeft: 6 + depth * LINE_STEP }}
      onClick={open}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return
        event.preventDefault()
        open()
      }}
    >
      <StateDot state={ROW_STATE[row.state]} size={6} />
      <Sprite palette={row.palette} size="mini" pose={POSE_OF[row.state]} ahead={null} />
      <span className="w-[92px] flex-none truncate font-medium text-ink @[560px]:w-[128px]">{row.name}</span>
      <span className="sr-only">{STATE_WORD[ROW_STATE[row.state]]}</span>
      <RoleChip role={row.role} palette={row.palette} />
      <span className={cx("min-w-0 flex-1 truncate", row.state === "needs" ? "text-ink" : "text-muted")}>
        {placed ? `in ${row.place} · ${row.line}` : row.line}
      </span>
      {row.machine === null ? null : (
        <span className="hidden flex-none whitespace-nowrap text-meta text-muted @[560px]:inline" data-machine={row.machine}>
          on {row.machine}
        </span>
      )}
      <span className={cx(FACT, "flex-none")}>{row.age}</span>
      <span className="flex flex-none" onClick={keep} onKeyDown={keep}>
        <MenuButton items={rowMenu(row, act)} label="More" size={13} box={24} width={280} />
      </span>
    </div>
  )
}

const PLATES: readonly { readonly state: TendyState; readonly label: string }[] = [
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
        onClick={() => act({ kind: "open", tab: { kind: "tendy", id: row.id, name: row.name } })}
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
            <button type="button" aria-expanded={open} className={pressClass("ghost", "sm")} onClick={() => setOpen(!open)}>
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

const GARDEN_STEP = 14

const URGENCY: readonly TendyState[] = PLATES.map((plate) => plate.state)

const urgentIn = (row: TendyRowView): TendyState =>
  placedOf(row.started, 0).reduce((most, { row: started }) => (URGENCY.indexOf(started.state) < URGENCY.indexOf(most) ? started.state : most), row.state)

function GardenLine({ row, depth }: { readonly row: TendyRowView; readonly depth: number }) {
  const act = useAct()
  const [folded, setFolded] = useState(false)
  return (
    <>
      <div data-garden={row.id} data-depth={depth} style={{ paddingLeft: Math.max(0, depth - 1) * GARDEN_STEP }}>
        <SidebarRow
          name={row.name}
          state={ROW_STATE[folded ? urgentIn(row) : row.state]}
          age={row.age}
          title={row.line}
          indent={false}
          child={depth > 0}
          folds={row.started.length > 0}
          folded={folded}
          onFold={() => setFolded(!folded)}
          onOpen={() => act({ kind: "open", tab: { kind: "tendy", id: row.id, name: row.name } })}
        />
      </div>
      {folded ? null : row.started.map((child) => <GardenLine key={child.id} row={child} depth={depth + 1} />)}
    </>
  )
}

function Gardens({ title, view }: { readonly title: string | null; readonly view: TendiesView }) {
  return (
    <>
      <RegionHeading title={title} count={countTendies(view.tendies)} voice="quiet" end={null} />
      {view.tendies.map((row) => (
        <GardenLine key={row.id} row={row} depth={0} />
      ))}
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

function Drawn({ title, view }: { readonly title: string | null; readonly view: DrawingView }) {
  return (
    <>
      <RegionHeading title={title} count={null} voice="quiet" end={<span className={cx(FACT, "truncate")}>drawn by {view.by}</span>} />
      <iframe title={`Drawn by ${view.by}`} sandbox="" srcDoc={`${DRAWN_POLICY}${view.html}`} className="h-full min-h-[160px] w-full border-0" />
    </>
  )
}

export type CanvasNote = BoardPlace & { readonly key: string; readonly content: ReactNode }

export type Surfaces = { readonly conversation: (tendy: string, started: ReactNode) => ReactNode; readonly canvas: (tendy: string, notes: readonly CanvasNote[]) => ReactNode }

export const Surfacing = createContext<Surfaces>({ conversation: () => null, canvas: () => null })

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
    <div className="flex min-h-[420px] flex-1 flex-col" data-conversation={view.tendy}>
      {conversation(view.tendy, <Started rows={view.started} />)}
    </div>
  )
}

const noteOf = (ask: PlacedAsk): CanvasNote => ({ key: ask.key, ...ask.about, content: <AskNote ask={ask} /> })

function Canvas({ view }: { readonly view: CanvasView }) {
  const { canvas } = useContext(Surfacing)
  return (
    <div className="relative flex min-h-[420px] flex-1 flex-col" data-canvas={view.tendy}>
      {canvas(view.tendy, view.asks.map(noteOf))}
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

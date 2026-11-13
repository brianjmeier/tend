import { createContext, useContext, useState, type ReactNode } from "react"

import { cx } from "../../kit/src/cx"
import { MenuButton } from "../../kit/src/menu-button"
import { menuGroups, type MenuEntry } from "../../kit/src/overlays"
import { FOCUS_RING, Press, STATE_WORD, StateDot, type LifeState } from "../../kit/src/primitives"
import { Plate, SidebarRow } from "../../kit/src/rows"
import { Tip } from "../../kit/src/tip"
import type { COMPONENTS, ComponentName } from "../../protocol/src/garden-template"
import { Sprite } from "./sprite"
import type { Palette } from "./garden"
import type {
  Act,
  Acts,
  Ask,
  AsksView,
  ConversationView,
  DrawingView,
  ListView,
  RunningView,
  ShapeViews,
  SurfaceView,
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

export function RegionHeading({ title, count, from }: { readonly title: string | null; readonly count: number | null; readonly from: string | null }) {
  if (title === null) return null
  return (
    <header className="flex h-7 flex-none items-center gap-2">
      <h3 className="m-0 truncate text-meta font-semibold text-ink">{title}</h3>
      {count === null ? null : <span className={FACT}>{count}</span>}
      <span className="flex-1" />
      {from === null ? null : <span className={cx(FACT, "truncate")}>{from}</span>}
    </header>
  )
}

export function RoleChip({ role, palette }: { readonly role: string; readonly palette: Palette }) {
  return (
    <span
      data-role-chip={palette}
      className="inline-flex h-[18px] flex-none items-center whitespace-nowrap rounded-chip px-[6px] font-mono text-fact"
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
      <Sprite palette={view.palette} size="small" />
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

function AskCard({ ask }: { readonly ask: Ask }) {
  const act = useAct()
  const [pressed, setPressed] = useState<string | null>(null)
  const who = ask.who
  const answer = (option: string) => {
    if (pressed !== null) return
    setPressed(option)
    Promise.resolve(act({ kind: "answer", ask: who.id, option })).catch(() => setPressed(null))
  }
  return (
    <div className="border-b border-line py-2" data-ask={who.id}>
      <div className="flex items-center gap-2 text-meta text-muted">
        <StateDot state="needs" />
        <Sprite palette={who.palette} size="mini" />
        <span className="font-medium text-ink">{who.name}</span>
        <RoleChip role={who.role} palette={who.palette} />
        <span className="truncate">{who.garden}</span>
        <span className="flex-1" />
        <span className={FACT}>{ask.at}</span>
      </div>
      <div className="py-1 text-ui">{ask.question}</div>
      <div className="flex flex-wrap gap-1">
        {ask.options.map((option) => (
          <Press
            key={option.key}
            size="sm"
            icon="check"
            busy={pressed === option.key}
            disabled={pressed !== null && pressed !== option.key}
            onClick={() => answer(option.key)}
          >
            {option.key} · {option.label}
          </Press>
        ))}
        <Press kind="ghost" size="sm" icon="external" onClick={() => act({ kind: "open", tab: { kind: "tendy", id: who.id, name: who.name } })}>
          Open {who.name}
        </Press>
      </div>
    </div>
  )
}

function NeedsYou({ title, view }: { readonly title: string | null; readonly view: AsksView }) {
  return (
    <>
      <RegionHeading title={title} count={view.asks.length} from={null} />
      {view.asks.map((ask) => (
        <AskCard key={ask.who.id} ask={ask} />
      ))}
    </>
  )
}

const ROW_STATE: Readonly<Record<TendyState, LifeState>> = { needs: "needs", working: "working", idle: "resting" }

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
      <Sprite palette={row.palette} size="mini" />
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

const MARK_MOTION: Readonly<Record<TendyState, string>> = {
  needs: "motion-safe:animate-tendy-asking",
  working: "motion-safe:animate-tendy-working",
  idle: "opacity-60",
}

const STAGGER_MS = 180

const saidOf = (row: TendyRowView): string => (row.line === "" ? `${row.role} · ${STATE_WORD[ROW_STATE[row.state]]}` : `${row.role} · ${row.line}`)

function TendyMark({ row, order }: { readonly row: TendyRowView; readonly order: number }) {
  const act = useAct()
  return (
    <Tip text={saidOf(row)}>
      <button
        type="button"
        data-tendy-mark={row.id}
        data-state={row.state}
        aria-label={`Open ${row.name}`}
        className={cx("relative flex flex-none cursor-pointer rounded-press border-0 bg-transparent p-[2px] hover:bg-hover", FOCUS_RING)}
        onClick={() => act({ kind: "open", tab: { kind: "tendy", id: row.id, name: row.name } })}
      >
        <span className={cx("flex", MARK_MOTION[row.state])} style={{ animationDelay: `${(order % 5) * STAGGER_MS}ms` }}>
          <Sprite palette={row.palette} size="mini" />
        </span>
        {row.state === "needs" ? <span aria-hidden="true" className="absolute right-0 top-0 h-[7px] w-[7px] rounded-full bg-amber" /> : null}
      </button>
    </Tip>
  )
}

function TendyGroup({ row, order }: { readonly row: TendyRowView; readonly order: number }) {
  return (
    <span className="inline-flex items-center" data-tendy-group={row.id}>
      <TendyMark row={row} order={order} />
      {row.started.length === 0 ? null : (
        <span className="ml-[2px] inline-flex items-center rounded-full border border-line-strong px-[3px]" data-started-by={row.id}>
          {row.started.map((child, index) => (
            <TendyGroup key={child.id} row={child} order={order + index + 1} />
          ))}
        </span>
      )}
    </span>
  )
}

function TendyCluster({ rows }: { readonly rows: readonly TendyRowView[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-[6px] py-1" data-tendy-cluster="">
      {rows.map((row, index) => (
        <TendyGroup key={row.id} row={row} order={index} />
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
      <Plate label={label} count={countTendies(rows)} open={open} onToggle={() => setOpen(!open)} />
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

function GardenLine({ row, depth }: { readonly row: TendyRowView; readonly depth: number }) {
  const act = useAct()
  const [folded, setFolded] = useState(false)
  return (
    <>
      <div data-garden={row.id} data-depth={depth} style={{ paddingLeft: Math.max(0, depth - 1) * GARDEN_STEP }}>
        <SidebarRow
          name={row.name}
          state={ROW_STATE[row.state]}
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
      <RegionHeading title={title} count={countTendies(view.tendies)} from={null} />
      {view.tendies.map((row) => (
        <GardenLine key={row.id} row={row} depth={0} />
      ))}
    </>
  )
}

function BoundList({ title, view }: { readonly title: string | null; readonly view: ListView }) {
  return (
    <>
      <RegionHeading title={title} count={view.items.length} from={view.from} />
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
      <RegionHeading title={title} count={view.items.length} from={null} />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-x-6">
        {view.items.map((item) => (
          <div key={item.name} className="flex h-7 items-center gap-[6px] text-ui">
            <b className="font-semibold">{item.name}</b>
            <span className={TONE_TEXT[item.tone]}>{item.line}</span>
          </div>
        ))}
      </div>
    </>
  )
}

function Drawn({ title, view }: { readonly title: string | null; readonly view: DrawingView }) {
  return (
    <>
      <RegionHeading title={title} count={null} from={`drawn by ${view.by}`} />
      <iframe title={`Drawn by ${view.by}`} sandbox="" srcDoc={`${DRAWN_POLICY}${view.html}`} className="h-full min-h-[160px] w-full border-0" />
    </>
  )
}

export type Surfaces = { readonly conversation: (tendy: string, started: ReactNode) => ReactNode; readonly canvas: (tendy: string) => ReactNode }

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

function Canvas({ view }: { readonly view: SurfaceView }) {
  const { canvas } = useContext(Surfacing)
  return (
    <div className="relative flex min-h-[420px] flex-1 flex-col" data-canvas={view.tendy}>
      {canvas(view.tendy)}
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

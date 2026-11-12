import { createContext, useContext, useState, type ReactNode } from "react"

import { cx } from "../../kit/src/cx"
import { Icon } from "../../kit/src/icons"
import { MenuButton } from "../../kit/src/menu-button"
import { menuGroups, type MenuEntry } from "../../kit/src/overlays"
import { Chip, Press, STATE_WORD, StateDot, StateWord, type LifeState } from "../../kit/src/primitives"
import { Plate, Row } from "../../kit/src/rows"
import type { COMPONENTS, ComponentName } from "../../protocol/src/garden-template"
import { Sprite } from "./sprite"
import type {
  Act,
  Acts,
  Ask,
  AsksView,
  DrawingView,
  Layout,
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

function LayoutState({ garden, layout }: { readonly garden: string; readonly layout: Layout }) {
  const act = useAct()
  if (layout.kind === "locked") {
    return (
      <StateWord state="resting" size={6}>
        layout locked
      </StateWord>
    )
  }
  return (
    <span className="flex flex-none items-center gap-2" data-layout="changes">
      <StateWord state="needs" size={6} className="!text-amber">
        {`${layout.count} ${layout.count === 1 ? "change" : "changes"}`}
      </StateWord>
      <Press kind="ghost" size="sm" icon="refresh" onClick={() => act({ kind: "discard", garden })}>
        Discard
      </Press>
      <Press kind="primary" size="sm" icon="check" onClick={() => act({ kind: "lock", garden })}>
        Lock layout
      </Press>
    </span>
  )
}

function TendyHeader({ view }: { readonly view: TendyHeaderView }) {
  const act = useAct()
  const line = view.said
  return (
    <div className="flex h-[38px] min-w-0 items-center gap-3">
      <Sprite palette={view.palette} size="small" />
      <h1 className="m-0 min-w-0 truncate text-row-title font-semibold" title={view.name}>
        {view.name}
      </h1>
      {view.role === null ? <span className="text-meta text-muted">Tendy</span> : <Chip tone="accent">{view.role}</Chip>}
      {view.facts.length === 0 ? null : <span className="flex-none whitespace-nowrap text-meta text-muted">{view.facts.join(" · ")}</span>}
      <span className="min-w-0 flex-1 truncate text-ui text-ink" title={line}>
        {line}
      </span>
      <LayoutState garden={view.garden} layout={view.layout} />
      {view.canStart ? (
        <span className="flex-none">
          <Press kind="primary" size="sm" icon="plus" onClick={() => act({ kind: "new-tendy", garden: view.garden })}>
            New Tendy
          </Press>
        </span>
      ) : null}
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
    Promise.resolve(act({ kind: "answer", ask: ask.id, option })).catch(() => setPressed(null))
  }
  return (
    <div className="border-b border-line py-2" data-ask={ask.id}>
      <div className="flex items-center gap-2 text-meta text-muted">
        <StateDot state="needs" />
        <span className="font-medium text-ink">{who.name}</span>
        <Chip tone="accent">{who.role}</Chip>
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
        <AskCard key={ask.id} ask={ask} />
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

function TendyRow({ row, depth }: { readonly row: TendyRowView; readonly depth: number }) {
  const act = useAct()
  const open = () => act({ kind: "open", tab: { kind: "tendy", id: row.id, name: row.name } })
  return (
    <>
      <Row
        data-tendy={row.id}
        name={row.name}
        state={ROW_STATE[row.state]}
        word={STATE_WORD[row.state]}
        age={row.age}
        chips={[row.role]}
        hand={row.line}
        depth={depth}
        actionLayout="visible"
        trailing={
          <span className="flex items-center gap-3" onClick={keep}>
            <MenuButton items={rowMenu(row, act)} label="More" size={13} box={28} width={280} />
            {row.machine === null ? null : (
              <span className="whitespace-nowrap text-meta text-muted" data-machine={row.machine}>
                on {row.machine}
              </span>
            )}
          </span>
        }
        lead={
          row.state === "needs" ? (
            <Press size="sm" icon="send" onClick={open}>
              Answer
            </Press>
          ) : undefined
        }
        onOpen={open}
      />
      {row.started.map((child) => (
        <TendyRow key={child.id} row={child} depth={depth + 1} />
      ))}
    </>
  )
}

const countTendies = (rows: readonly TendyRowView[]): number => rows.reduce((sum, row) => sum + 1 + countTendies(row.started), 0)

const PLATES: readonly { readonly state: TendyState; readonly label: string }[] = [
  { state: "needs", label: "Needs you" },
  { state: "working", label: "Working" },
  { state: "idle", label: "Idle" },
]

const membersOf = (row: TendyRowView): readonly TendyRowView[] => [row, ...row.started.flatMap(membersOf)]

const plateOf = (row: TendyRowView): TendyState => PLATES.find(({ state }) => membersOf(row).some((member) => member.state === state))!.state

function TendyPlate({ label, rows }: { readonly label: string; readonly rows: readonly TendyRowView[] }) {
  const [open, setOpen] = useState(true)
  return (
    <>
      <Plate label={label} count={countTendies(rows)} open={open} onToggle={() => setOpen(!open)} />
      {open ? rows.map((row) => <TendyRow key={row.id} row={row} depth={0} />) : null}
    </>
  )
}

function Tendies({ title, view }: { readonly title: string | null; readonly view: TendiesView }) {
  return (
    <>
      <RegionHeading title={title} count={countTendies(view.tendies)} from={null} />
      {PLATES.map(({ state, label }) => {
        const rows = view.tendies.filter((row) => plateOf(row) === state)
        return rows.length === 0 ? null : <TendyPlate key={state} label={label} rows={rows} />
      })}
    </>
  )
}

function TendiesStarted({ title, view }: { readonly title: string | null; readonly view: TendiesView }) {
  return (
    <>
      <RegionHeading title={title} count={countTendies(view.tendies)} from={null} />
      {view.tendies.map((row) => (
        <TendyRow key={row.id} row={row} depth={0} />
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

const drawingCount = (view: DrawingView): number | null => (view.drawing.kind === "checklist" ? view.drawing.items.length : null)

function DrawingBody({ view }: { readonly view: DrawingView }) {
  const drawing = view.drawing
  if (drawing.kind === "flow") {
    return (
      <div className="flex flex-wrap items-center gap-[10px]">
        {drawing.steps.map((step, index) => (
          <span key={step.lines.join(" ")} className="flex items-center gap-[10px]">
            {index === 0 ? null : <Icon name="forward" size={14} className="text-muted" />}
            <span className={cx("rounded-press border-[1.5px] bg-paper px-3 py-[10px] text-center text-meta", step.tone === "warn" ? "border-amber text-amber" : "border-ink")}>
              {step.lines.map((line) => (
                <span key={line} className="block">
                  {line}
                </span>
              ))}
            </span>
          </span>
        ))}
      </div>
    )
  }
  if (drawing.kind === "checklist") {
    return drawing.items.map((item) => (
      <div key={item.text} className="grid grid-cols-[20px_minmax(0,1fr)] items-center border-t border-line py-2 text-ui">
        {item.done ? <Icon name="check" size={13} className="text-green" /> : <StateDot state="needs" size={8} />}
        <span>{item.text}</span>
      </div>
    ))
  }
  return <iframe title={`Drawn by ${view.by}`} sandbox="" srcDoc={`${DRAWN_POLICY}${drawing.html}`} className="h-full min-h-[160px] w-full border-0" />
}

function Drawn({ title, view }: { readonly title: string | null; readonly view: DrawingView }) {
  return (
    <>
      <RegionHeading title={title} count={drawingCount(view)} from={`drawn by ${view.by}`} />
      <DrawingBody view={view} />
    </>
  )
}

export type Surfaces = { readonly conversation: (tendy: string) => ReactNode; readonly canvas: (tendy: string) => ReactNode }

export const Surfacing = createContext<Surfaces>({ conversation: () => null, canvas: () => null })

function Conversation({ view }: { readonly view: SurfaceView }) {
  const { conversation } = useContext(Surfacing)
  return (
    <div className="flex min-h-[420px] flex-1 flex-col" data-conversation={view.tendy}>
      {conversation(view.tendy)}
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

export const EDGE_TO_EDGE: ReadonlySet<ComponentName> = new Set<ComponentName>(["canvas"])

type Renders = {
  readonly [C in ComponentName]: (props: { readonly title: string | null; readonly view: ShapeViews[(typeof COMPONENTS)[C]] }) => ReactNode
}

export const RENDERS: Renders = {
  "tendy-header": TendyHeader,
  "needs-you": NeedsYou,
  tendies: Tendies,
  "tendies-started": TendiesStarted,
  "bound-list": BoundList,
  "always-running": AlwaysRunning,
  drawn: Drawn,
  conversation: Conversation,
  canvas: Canvas,
}

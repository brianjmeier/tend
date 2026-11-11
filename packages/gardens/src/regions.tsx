import { createContext, useContext, useState, type ReactNode } from "react"

import { cx } from "../../kit/src/cx"
import { Icon } from "../../kit/src/icons"
import { FOCUS_RING, IconButton, Press, StateDot, type DotState } from "../../kit/src/primitives"
import { Plate } from "../../kit/src/rows"
import type { COMPONENTS, ComponentName } from "./template"
import { ScarfChip, Sprite } from "./sprite"
import type {
  Act,
  Ask,
  AsksView,
  ConversationView,
  DrawingView,
  GardensView,
  Layout,
  ListView,
  RunningView,
  ShapeViews,
  StateView,
  TendiesView,
  TendyHeaderView,
  TendyRowView,
  TendyState,
  Tone,
} from "./views"

export const Acting = createContext<(act: Act) => void>(() => {})

const useAct = () => useContext(Acting)

const TONE_TEXT: Readonly<Record<Tone, string>> = { plain: "", ok: "text-green", warn: "text-amber" }

const STATE_TEXT: Readonly<Record<DotState, string>> = {
  working: "text-green",
  stopping: "text-muted",
  settled: "text-green",
  queued: "text-green",
  needs: "text-amber",
  returned: "text-muted",
  resting: "text-muted",
  gone: "text-muted",
  broken: "text-red",
  lost: "text-red",
  unread: "text-accent-text",
  idle: "text-muted",
}

const FACT = "font-mono text-fact text-muted"

export const DRAWN_POLICY = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">`

function Said({ state }: { readonly state: StateView }) {
  return (
    <span className={cx("inline-flex items-center gap-[6px] whitespace-nowrap text-meta", STATE_TEXT[state.state])}>
      <StateDot state={state.state} size={6} />
      {state.word}
    </span>
  )
}

export function RegionHeading({ title, count, from }: { readonly title: string | null; readonly count: number | null; readonly from: string | null }) {
  if (title === null) return null
  return (
    <header className="flex items-baseline gap-2 pb-2">
      <h3 className="m-0 truncate text-row-title font-semibold">{title}</h3>
      {count === null ? null : <span className={FACT}>{count}</span>}
      <span className="flex-1" />
      {from === null ? null : <span className={cx(FACT, "truncate")}>{from}</span>}
    </header>
  )
}

const LOCKED: StateView = { state: "resting", word: "layout locked" }

function LayoutState({ garden, layout }: { readonly garden: string; readonly layout: Layout }) {
  const act = useAct()
  if (layout.kind === "locked") return <Said state={LOCKED} />
  return (
    <span className="flex items-center gap-2" data-layout="changes">
      <Said state={{ state: "needs", word: `${layout.count} ${layout.count === 1 ? "change" : "changes"}` }} />
      <Press kind="ghost" icon="refresh" onClick={() => act({ kind: "discard", garden })}>
        Discard
      </Press>
      <Press kind="primary" icon="check" onClick={() => act({ kind: "lock", garden })}>
        Lock layout
      </Press>
    </span>
  )
}

function TendyHeader({ view }: { readonly view: TendyHeaderView }) {
  const act = useAct()
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
      <div className="flex min-w-0 items-center gap-4">
        <Sprite palette={view.palette} size="big" />
        <div className="min-w-0">
          <h1 className="m-0 mb-[2px] text-[18px] font-semibold leading-tight">{view.name}</h1>
          <p className="m-0 flex flex-wrap items-center gap-x-[6px] text-meta text-muted">
            {view.role === null ? <span>Tendy</span> : <ScarfChip scarf={{ label: view.role, palette: view.palette }} />}
            {view.facts.map((fact) => (
              <span key={fact}>· {fact}</span>
            ))}
          </p>
        </div>
      </div>
      {view.said.kind === "list" ? (
        <ol className="m-0 basis-full pl-[18px] text-ui">
          {view.said.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ol>
      ) : (
        <p className="m-0 min-w-[240px] flex-1 text-ui">{view.said.text}</p>
      )}
      <LayoutState garden={view.garden} layout={view.layout} />
      {view.canStart ? (
        <Press kind="primary" icon="plus" onClick={() => act({ kind: "new-tendy", garden: view.garden })}>
          New Tendy
        </Press>
      ) : null}
    </div>
  )
}

function Gardens({ title, view }: { readonly title: string | null; readonly view: GardensView }) {
  const act = useAct()
  return (
    <>
      <RegionHeading title={title} count={view.gardens.length} from={null} />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
        {view.gardens.map((garden) => (
          <button
            key={garden.id}
            type="button"
            data-garden={garden.id}
            onClick={() => act({ kind: "open", tab: { kind: "garden", id: garden.id, name: garden.name } })}
            className={cx("cursor-pointer rounded-card border border-line bg-paper px-[14px] py-3 text-left hover:bg-hover", FOCUS_RING)}
          >
            <span className="flex items-baseline justify-between gap-2 font-semibold">
              <span className="truncate">{garden.name}</span>
              <Said state={garden.state} />
            </span>
            <span className="flex gap-[2px] pb-[6px] pt-2">
              {garden.faces.map((palette, index) => (
                <Sprite key={`${palette}-${index}`} palette={palette} size="small" />
              ))}
            </span>
            <span className="block text-meta text-muted">{garden.line}</span>
          </button>
        ))}
        <div className="flex flex-col items-start justify-center gap-2 rounded-card border border-dashed border-line-strong px-[14px] py-3">
          <Press icon="plus" onClick={() => act({ kind: "new-garden", garden: view.garden })}>
            New garden
          </Press>
          {view.suggestion === null ? null : <span className="text-meta text-muted">{view.suggestion}</span>}
        </div>
      </div>
    </>
  )
}

function AskCard({ ask }: { readonly ask: Ask }) {
  const act = useAct()
  const who = ask.who
  return (
    <div className={cx(who === null ? "pt-1" : "mt-2 rounded-card border border-line px-3 py-[10px]")} data-ask={ask.id}>
      {who === null ? null : (
        <div className="flex items-center gap-2 text-meta text-muted">
          <Sprite palette={who.role.palette} size="small" />
          <span>{who.name}</span>·<ScarfChip scarf={who.role} />·<span className="truncate">{who.garden}</span>
          <span className="flex-1" />
          <span className={FACT}>{ask.at}</span>
        </div>
      )}
      <div className="py-[6px] text-ui font-medium">{ask.question}</div>
      <div className="flex flex-wrap gap-[6px]">
        {ask.options.map((option) => (
          <Press key={option.key} icon="check" onClick={() => act({ kind: "answer", ask: ask.id, option: option.key })}>
            {option.key} · {option.label}
          </Press>
        ))}
        {who === null ? null : (
          <Press kind="ghost" icon="external" onClick={() => act({ kind: "open", tab: { kind: "tendy", id: who.id, name: who.name } })}>
            Open {who.name}
          </Press>
        )}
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

function TendyRow({ row, depth }: { readonly row: TendyRowView; readonly depth: number }) {
  const act = useAct()
  const open = () => act({ kind: "open", tab: { kind: "tendy", id: row.id, name: row.name } })
  return (
    <>
      <div
        role="button"
        tabIndex={0}
        data-tendy={row.id}
        onClick={open}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return
          event.preventDefault()
          open()
        }}
        className={cx("grid cursor-pointer grid-cols-[30px_minmax(0,1fr)_auto] items-center gap-x-[10px] border-t border-line py-2 hover:bg-hover", FOCUS_RING)}
        style={{ marginLeft: depth * 40 }}
      >
        <span className="row-span-2">
          <Sprite palette={row.role.palette} size="small" />
        </span>
        <span className="flex min-w-0 items-center gap-2 text-row-title font-medium">
          <span className="truncate">{row.name}</span>
          <ScarfChip scarf={row.role} />
        </span>
        <span className="col-start-3 row-span-2 row-start-1 flex items-center gap-[10px]" onClick={(event) => event.stopPropagation()}>
          {row.machine === null ? null : (
            <span className="text-meta text-muted" data-machine={row.machine}>
              on {row.machine}
            </span>
          )}
          <span className={FACT}>{row.age}</span>
          {row.state === "needs" ? (
            <Press icon="send" onClick={() => act({ kind: "answer-tendy", tendy: row.id })}>
              Answer
            </Press>
          ) : null}
          <IconButton name="dots" label={`More for ${row.name}`} size={14} onClick={() => act({ kind: "more", tendy: row.id })} />
        </span>
        <span className="col-start-2 truncate text-meta text-muted">{row.line}</span>
      </div>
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
      <RegionHeading title={title} count={countTendies(view.tendies)} from={view.from} />
      {PLATES.map(({ state, label }) => {
        const rows = view.tendies.filter((row) => row.state === state)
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
      <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-x-6">
        {view.items.map((item) => (
          <div key={item.name} className="flex gap-[6px] py-[5px] text-ui">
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

export const Conversing = createContext<(tendy: string) => ReactNode>(() => null)

function Conversation({ view }: { readonly view: ConversationView }) {
  const conversation = useContext(Conversing)
  return (
    <div className="flex h-[min(640px,75vh)] min-h-0 flex-col" data-conversation={view.tendy}>
      {conversation(view.tendy)}
    </div>
  )
}

type Renders = {
  readonly [C in ComponentName]: (props: { readonly title: string | null; readonly view: ShapeViews[(typeof COMPONENTS)[C]] }) => ReactNode
}

export const RENDERS: Renders = {
  "tendy-header": ({ view }) => <TendyHeader view={view} />,
  gardens: Gardens,
  "needs-you": NeedsYou,
  tendies: Tendies,
  "tendies-started": TendiesStarted,
  "bound-list": BoundList,
  "always-running": AlwaysRunning,
  drawn: Drawn,
  conversation: ({ view }) => <Conversation view={view} />,
}

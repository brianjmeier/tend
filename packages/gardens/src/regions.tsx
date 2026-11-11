import { createContext, useContext, useState, type ReactNode } from "react"

import { cx } from "../../kit/src/cx"
import { Icon } from "../../kit/src/icons"
import { MenuButton } from "../../kit/src/menu-button"
import { menuGroups, type MenuEntry } from "../../kit/src/overlays"
import { Press, STATE_WORD, StateDot, type DotState, type LifeState } from "../../kit/src/primitives"
import { Plate, Row } from "../../kit/src/rows"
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
    <header className="flex h-7 flex-none items-center gap-2">
      <h3 className="m-0 truncate text-meta font-semibold text-ink">{title}</h3>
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
      <Press kind="ghost" size="sm" icon="refresh" onClick={() => act({ kind: "discard", garden })}>
        Discard
      </Press>
      <Press kind="primary" size="sm" icon="check" onClick={() => act({ kind: "lock", garden })}>
        Lock layout
      </Press>
    </span>
  )
}

const saidLine = (said: TendyHeaderView["said"]): string => (said.kind === "list" ? said.items.join(" · ") : said.text)

function TendyHeader({ view }: { readonly view: TendyHeaderView }) {
  const act = useAct()
  const line = saidLine(view.said)
  return (
    <div className="flex h-[38px] min-w-0 items-center gap-3">
      <Sprite palette={view.palette} size="small" />
      <h1 className="m-0 flex-none truncate text-row-title font-semibold">{view.name}</h1>
      {view.role === null ? <span className="text-meta text-muted">Tendy</span> : <ScarfChip scarf={{ label: view.role, palette: view.palette }} />}
      {view.facts.length === 0 ? null : <span className="flex-none whitespace-nowrap text-meta text-muted">{view.facts.join(" · ")}</span>}
      <span className="min-w-0 flex-1 truncate text-ui text-ink" title={line}>
        {line}
      </span>
      <LayoutState garden={view.garden} layout={view.layout} />
      {view.canStart ? (
        <Press kind="primary" size="sm" icon="plus" onClick={() => act({ kind: "new-tendy", garden: view.garden })}>
          New Tendy
        </Press>
      ) : null}
    </div>
  )
}

const lifeOf = (state: DotState): LifeState => (state === "idle" || state === "unread" ? "resting" : state)

function Gardens({ title, view }: { readonly title: string | null; readonly view: GardensView }) {
  const act = useAct()
  return (
    <>
      <RegionHeading title={title} count={view.gardens.length} from={null} />
      {view.gardens.map((garden) => (
        <Row
          key={garden.id}
          data-garden={garden.id}
          name={garden.name}
          state={lifeOf(garden.state.state)}
          word={garden.state.word}
          age=""
          hand={garden.line}
          actionLayout="visible"
          onOpen={() => act({ kind: "open", tab: { kind: "garden", id: garden.id, name: garden.name } })}
        />
      ))}
      {view.suggestion === null ? null : <span className="pt-2 text-meta text-muted">{view.suggestion}</span>}
    </>
  )
}

function AskCard({ ask }: { readonly ask: Ask }) {
  const act = useAct()
  const who = ask.who
  return (
    <div className="border-b border-line py-2" data-ask={ask.id}>
      {who === null ? null : (
        <div className="flex items-center gap-2 text-meta text-muted">
          <StateDot state="needs" />
          <span className="font-medium text-ink">{who.name}</span>
          <ScarfChip scarf={who.role} />
          <span className="truncate">{who.garden}</span>
          <span className="flex-1" />
          <span className={FACT}>{ask.at}</span>
        </div>
      )}
      <div className="py-1 text-ui">{ask.question}</div>
      <div className="flex flex-wrap gap-1">
        {ask.options.map((option) => (
          <Press key={option.key} size="sm" icon="check" onClick={() => act({ kind: "answer", ask: ask.id, option: option.key })}>
            {option.key} · {option.label}
          </Press>
        ))}
        {who === null ? null : (
          <Press kind="ghost" size="sm" icon="external" onClick={() => act({ kind: "open", tab: { kind: "tendy", id: who.id, name: who.name } })}>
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
        chips={[row.role.label]}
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
      <RegionHeading title={title} count={countTendies(view.tendies)} from={view.from} />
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

export const Conversing = createContext<(tendy: string) => ReactNode>(() => null)

function Conversation({ view }: { readonly view: ConversationView }) {
  const conversation = useContext(Conversing)
  return (
    <div className="flex min-h-[420px] flex-1 flex-col" data-conversation={view.tendy}>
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

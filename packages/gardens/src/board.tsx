import { Popover } from "@base-ui/react/popover"
import { Component, useContext, useState, type ReactNode } from "react"

import { cx } from "../../kit/src/cx"
import { Icon } from "../../kit/src/icons"
import { FOCUS_RING, Press } from "../../kit/src/primitives"
import { Acting, Conversing, EDGE_TO_EDGE, RegionHeading, RENDERS } from "./regions"
import { Sprite } from "./sprite"
import { COMPONENTS, GRID_COLUMNS, sourceKey, type Region } from "../../protocol/src/garden-template"
import type { Acts, Board, FloatingTendy, ProposalView, Sources, Talk } from "./views"

type Caught = { readonly error: Error | null }

class RegionBoundary extends Component<{ readonly name: string; readonly children: ReactNode }, Caught> {
  override state: Caught = { error: null }

  static getDerivedStateFromError(error: unknown): Caught {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }

  override render() {
    if (this.state.error === null) return this.props.children
    return <RegionTrouble words={`${this.props.name} could not draw: ${this.state.error.message}`} />
  }
}

function RegionTrouble({ words }: { readonly words: string }) {
  return (
    <div role="alert" data-region-failed="" className="flex items-center gap-2 text-meta text-red">
      <Icon name="x" size={13} />
      {words}
    </div>
  )
}

function RegionBody({ region, sources }: { readonly region: Region; readonly sources: Sources }) {
  const found = sources[sourceKey(region.source)]
  const name = region.title ?? region.id
  if (found === undefined) {
    return (
      <>
        <RegionHeading title={region.title} count={null} from={null} />
        <p className="m-0 flex items-center gap-2 text-meta text-muted">
          <Icon name="clock" size={13} />
          Nothing from {region.source.name} yet.
        </p>
      </>
    )
  }
  if (found.shape !== COMPONENTS[region.component]) {
    return <RegionTrouble words={`${name} could not draw: ${region.source.name} sent ${found.shape}, and ${region.component} shows ${COMPONENTS[region.component]}.`} />
  }
  const Render = RENDERS[region.component] as (props: { readonly title: string | null; readonly view: unknown }) => ReactNode
  return (
    <RegionBoundary name={name}>
      <Render title={region.title} view={found.view} />
    </RegionBoundary>
  )
}

const CHANGE_WORDS: Readonly<Record<ProposalView["change"], string>> = { add: "adds this", move: "moves this here", remove: "removes this" }

function Proposed({ proposal, kept, keep, drop }: { readonly proposal: ProposalView; readonly kept: boolean; readonly keep: () => void; readonly drop: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2" data-proposal={proposal.id}>
      <span className="min-w-0 flex-1 text-meta text-muted">
        {kept ? "Kept · " : ""}Proposed by {proposal.by} · {CHANGE_WORDS[proposal.change]}
      </span>
      {kept ? null : (
        <Press size="sm" icon="check" onClick={keep}>
          Keep
        </Press>
      )}
      <Press kind="ghost" size="sm" icon="x" onClick={drop}>
        Drop
      </Press>
    </div>
  )
}

function TrayBody({ talk, act }: { readonly talk: Talk; readonly act: Acts }) {
  const conversation = useContext(Conversing)
  if (talk.kind === "tendy") {
    return (
      <div className="flex h-[min(560px,70vh)] min-h-0 flex-col" data-tray-conversation={talk.tendy}>
        {conversation(talk.tendy)}
      </div>
    )
  }
  return (
    <div className="flex flex-wrap gap-1">
      {talk.tendies.map((tendy) => (
        <Press key={tendy.value} size="sm" icon="users" onClick={() => act({ kind: "home-tendy", tendy: tendy.value })}>
          {tendy.label}
        </Press>
      ))}
    </div>
  )
}

function Floating({ tendy, act, within }: { readonly tendy: FloatingTendy; readonly act: Acts; readonly within: HTMLElement | null }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover.Root open={open} onOpenChange={(next) => setOpen(next)}>
      <div data-board-tendy="" className="pointer-events-none absolute bottom-2 right-4 flex items-end gap-[6px]">
        {tendy.bubble === null || open ? null : (
          <span className="pointer-events-auto mb-8 rounded-[12px_12px_2px_12px] border border-line-strong bg-paper px-[10px] py-[6px] text-meta text-ink shadow-pop">{tendy.bubble}</span>
        )}
        <Popover.Trigger aria-label={`Talk to ${tendy.name}`} className={cx("pointer-events-auto cursor-pointer rounded-card border-0 bg-transparent p-0", FOCUS_RING)}>
          <Sprite palette={tendy.palette} size="big" />
        </Popover.Trigger>
      </div>
      <Popover.Portal container={within}>
        <Popover.Positioner side="top" align="end" sideOffset={6} className="z-[var(--z-menu)]">
          <Popover.Popup
            data-chat-tray=""
            className="w-[480px] rounded-palette border border-line-strong bg-paper px-3 py-3 shadow-pop outline-none"
            onKeyDownCapture={(event) => {
              if (event.key !== "Escape") return
              event.preventDefault()
              event.stopPropagation()
              setOpen(false)
            }}
          >
            <TrayBody talk={tendy.talk} act={act} />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

const rowsOf = (lastStart: number): string => (lastStart === 1 ? "1fr" : `repeat(${lastStart - 1}, auto) 1fr`)

export function GardenBoard({ board, onAct }: { readonly board: Board; readonly onAct: Acts }) {
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set())
  const [root, setRoot] = useState<HTMLDivElement | null>(null)
  const regions = [...board.template.regions].sort((a, b) => a.area.row - b.area.row || a.area.column - b.area.column)
  const lastStart = Math.max(1, ...regions.map((region) => region.area.row))
  const proposalsOf = (region: string): readonly ProposalView[] => board.proposals.filter((proposal) => proposal.region === region)
  return (
    <Acting.Provider value={onAct}>
      <div ref={setRoot} className="relative flex min-h-0 flex-1 flex-col bg-paper" data-board={board.template.id}>
        <div className="min-h-0 flex-1 overflow-auto">
          <div className="grid min-h-full grid-cols-12" style={{ gridTemplateRows: rowsOf(lastStart) }}>
            {regions.map((region) => {
              const proposals = proposalsOf(region.id)
              const waiting = proposals.some((proposal) => !kept.has(proposal.id))
              const latest = proposals.at(-1)
              return (
                <section
                  key={region.id}
                  data-region={region.id}
                  data-component={region.component}
                  className={cx(
                    "flex min-w-0 flex-col bg-paper",
                    !EDGE_TO_EDGE.has(region.component) && "px-3 py-2",
                    waiting ? "border border-dashed border-accent" : cx("border-b border-line", region.area.column + region.area.columns <= GRID_COLUMNS && "border-r"),
                    latest?.change === "remove" && !waiting && "opacity-60",
                  )}
                  style={{ gridColumn: `${region.area.column} / span ${region.area.columns}`, gridRow: `${region.area.row} / span ${region.area.rows}` }}
                >
                  <RegionBody region={region} sources={board.sources} />
                  {proposals.length === 0 ? null : (
                    <footer className="mt-auto flex flex-col gap-1 border-t border-line pt-2">
                      {proposals.map((proposal) => (
                        <Proposed
                          key={proposal.id}
                          proposal={proposal}
                          kept={kept.has(proposal.id)}
                          keep={() => setKept(new Set([...kept, proposal.id]))}
                          drop={() => onAct({ kind: "drop", garden: board.garden, proposal: proposal.id })}
                        />
                      ))}
                    </footer>
                  )}
                </section>
              )
            })}
          </div>
        </div>
        {board.tendy === null ? null : <Floating key={board.template.id} tendy={board.tendy} act={onAct} within={root} />}
      </div>
    </Acting.Provider>
  )
}

import { Popover } from "@base-ui/react/popover"
import { Component, useState, type ReactNode } from "react"

import { cx } from "../../kit/src/cx"
import { Icon } from "../../kit/src/icons"
import { FOCUS_RING, IconButton, Press } from "../../kit/src/primitives"
import { Acting, RegionHeading, RENDERS } from "./regions"
import { Sprite } from "./sprite"
import { COMPONENTS, sourceKey, type Region } from "./template"
import type { Act, Board, FloatingTendy, ProposalView, Sources } from "./views"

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

function Proposed({ proposal, kept, keep, act }: { readonly proposal: ProposalView; readonly kept: boolean; readonly keep: () => void; readonly act: () => void }) {
  return (
    <footer className="mt-auto flex flex-wrap items-center gap-2 border-t border-line pt-2">
      <span className="min-w-0 flex-1 text-meta text-muted">
        {kept ? "Kept · " : ""}Proposed by {proposal.by} · {CHANGE_WORDS[proposal.change]}
      </span>
      {kept ? null : (
        <Press size="sm" icon="check" onClick={keep}>
          Keep
        </Press>
      )}
      <Press kind="ghost" size="sm" icon="x" onClick={act}>
        Drop
      </Press>
    </footer>
  )
}

function Floating({ garden, tendy, act, within }: { readonly garden: string; readonly tendy: FloatingTendy; readonly act: (act: Act) => void; readonly within: HTMLElement | null }) {
  const [tray, setTray] = useState(tendy.tray)
  const [draft, setDraft] = useState("")
  const open = tray === "open"
  const send = () => {
    if (draft.trim() === "") return
    act({ kind: "message", to: garden, text: draft })
    setDraft("")
  }
  return (
    <Popover.Root open={open} onOpenChange={(next) => setTray(next ? "open" : "closed")}>
      <div data-board-tendy="" className="flex h-[72px] flex-none items-end justify-end gap-[6px] px-4 pb-1">
        {tendy.bubble === null || open ? null : (
          <span className="mb-5 rounded-[12px_12px_2px_12px] border border-line-strong bg-paper px-[10px] py-[6px] text-meta text-ink">{tendy.bubble}</span>
        )}
        <Popover.Trigger aria-label={`Talk to ${tendy.name}`} className={cx("cursor-pointer rounded-card border-0 bg-transparent p-0", FOCUS_RING)}>
          <Sprite palette={tendy.palette} size="big" />
        </Popover.Trigger>
      </div>
      <Popover.Portal container={within}>
        <Popover.Positioner side="top" align="end" sideOffset={6} className="z-[var(--z-menu)]">
          <Popover.Popup data-chat-tray="" className="w-[360px] rounded-palette border border-line-strong bg-paper px-3 py-3 shadow-pop outline-none">
            {tendy.chat.map((line, index) => (
              <div key={index} className={cx("mb-2 text-ui", line.from === "person" && "ml-10 rounded-card bg-accent-wash px-[10px] py-2")}>
                {line.text}
              </div>
            ))}
            <form
              className="flex h-[34px] items-center gap-2 rounded-press border border-line pl-[10px]"
              onSubmit={(event) => {
                event.preventDefault()
                send()
              }}
            >
              <input
                aria-label={`Message ${tendy.name}`}
                placeholder={`Message ${tendy.name}`}
                value={draft}
                onInput={(event) => setDraft((event.target as HTMLInputElement).value)}
                className="min-w-0 flex-1 border-0 bg-transparent p-0 text-ui text-ink outline-none placeholder:text-muted"
              />
              <IconButton name="send" label="Send" size={14} box={30} onClick={send} />
            </form>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

const LAST_COLUMN = 12

const rowsOf = (lastStart: number): string => (lastStart === 1 ? "1fr" : `repeat(${lastStart - 1}, auto) 1fr`)

export function GardenBoard({ board, onAct }: { readonly board: Board; readonly onAct: (act: Act) => void }) {
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set())
  const [root, setRoot] = useState<HTMLDivElement | null>(null)
  const regions = [...board.template.regions].sort((a, b) => a.area.row - b.area.row || a.area.column - b.area.column)
  const lastStart = Math.max(1, ...regions.map((region) => region.area.row))
  const proposalOf = (region: string): ProposalView | undefined => board.proposals.filter((proposal) => proposal.region === region).at(-1)
  return (
    <Acting.Provider value={onAct}>
      <div ref={setRoot} className="flex min-h-0 flex-1 flex-col bg-paper" data-board={board.template.id}>
        <div className="min-h-0 flex-1 overflow-auto">
          <div className="grid min-h-full grid-cols-12" style={{ gridTemplateRows: rowsOf(lastStart) }}>
            {regions.map((region) => {
              const proposal = proposalOf(region.id)
              const isKept = proposal !== undefined && kept.has(proposal.id)
              return (
                <section
                  key={region.id}
                  data-region={region.id}
                  data-component={region.component}
                  data-proposal={proposal?.id}
                  className={cx(
                    "flex min-w-0 flex-col bg-paper px-3 py-2",
                    proposal !== undefined && !isKept ? "border border-dashed border-accent" : cx("border-b border-line", region.area.column + region.area.columns <= LAST_COLUMN && "border-r"),
                    proposal?.change === "remove" && isKept && "opacity-60",
                  )}
                  style={{ gridColumn: `${region.area.column} / span ${region.area.columns}`, gridRow: `${region.area.row} / span ${region.area.rows}` }}
                >
                  <RegionBody region={region} sources={board.sources} />
                  {proposal === undefined ? null : (
                    <Proposed
                      proposal={proposal}
                      kept={isKept}
                      keep={() => setKept(new Set([...kept, proposal.id]))}
                      act={() => onAct({ kind: "drop", garden: board.garden, proposal: proposal.id })}
                    />
                  )}
                </section>
              )
            })}
          </div>
        </div>
        <Floating key={board.template.id} garden={board.garden} tendy={board.tendy} act={onAct} within={root} />
      </div>
    </Acting.Provider>
  )
}

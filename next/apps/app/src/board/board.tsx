import { Popover } from "@base-ui/react/popover"
import { Component, useContext, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react"

import { COMPONENTS, GRID_COLUMNS, type ComponentName, type Region, type TendyId } from "../../../../packages/protocol/src/index"
import type { Acts, Board, BoardRegion, FloatingTendy, ProposalView, SourceView, Talk } from "../../../../packages/view/src/index"
import { Sprite, spriteHeight } from "../face/sprite"
import { LastHeard } from "../kit/heard"
import { cx, Icon } from "../kit/icons"
import { FOCUS_RING, Press, StateDot } from "../kit/primitives"
import { Acting, RegionHeading, RENDERS, RoleChip, Surfacing } from "../regions/regions"
import { FootRoom } from "./foot"

type Guarded = { readonly name: string; readonly children: ReactNode }

type Caught = { readonly error: Error | null; readonly drawing: ReactNode }

class RegionBoundary extends Component<Guarded, Caught> {
  override state: Caught = { error: null, drawing: this.props.children }

  static getDerivedStateFromProps(props: Guarded, state: Caught): Caught | null {
    return props.children === state.drawing ? null : { error: null, drawing: props.children }
  }

  static getDerivedStateFromError(error: unknown): Pick<Caught, "error"> {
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

function RegionBody({ region, view }: { readonly region: Region; readonly view: SourceView | null }) {
  const name = region.title ?? region.id
  if (view === null) {
    return (
      <>
        <RegionHeading title={region.title} count={null} voice="quiet" end={null} />
        <p className="m-0 flex items-center gap-2 text-meta text-muted">
          <Icon name="clock" size={13} />
          Nothing from {region.source.name} yet.
        </p>
      </>
    )
  }
  if (view.shape !== COMPONENTS[region.component]) {
    return <RegionTrouble words={`${name} could not draw: ${region.source.name} sent ${view.shape}, and ${region.component} shows ${COMPONENTS[region.component]}.`} />
  }
  const Render = RENDERS[region.component] as (props: { readonly title: string | null; readonly view: unknown }) => ReactNode
  return (
    <RegionBoundary name={name}>
      <Render title={region.title} view={view.view} />
    </RegionBoundary>
  )
}

const CHANGE_WORDS: Readonly<Record<ProposalView["change"], string>> = { add: "adds this", move: "moves this here", remove: "removes this" }

function Proposed({ proposal, kept, keep, drop }: { readonly proposal: ProposalView; readonly kept: boolean; readonly keep: () => void; readonly drop: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2" data-proposal={proposal.id}>
      <span className="mr-2 min-w-0 text-meta text-muted">
        {kept ? "Kept · " : ""}Proposed by {proposal.by} · {CHANGE_WORDS[proposal.change]}
      </span>
      {kept ? null : (
        <Press kind="quiet" icon="check" onClick={keep}>
          Keep
        </Press>
      )}
      <Press kind="ghost" icon="x" onClick={drop}>
        Drop
      </Press>
    </div>
  )
}

function LayoutChanges({ of, count, act }: { readonly of: TendyId; readonly count: number; readonly act: Acts }) {
  return (
    <div className="mx-2 mt-2 flex h-10 flex-none items-center gap-2 rounded-pane bg-amber-wash pl-4 pr-[6px]" data-layout="changes">
      <span className="inline-flex items-center gap-[6px] whitespace-nowrap text-meta text-amber">
        <StateDot state="needs" size={6} className="" />
        {`${count} ${count === 1 ? "change" : "changes"} to this layout`}
      </span>
      <span className="flex-1" />
      <Press kind="ghost" icon="undo" onClick={() => void act({ kind: "discard", tendy: of })}>
        Discard
      </Press>
      <Press kind="primary" icon="check" onClick={() => void act({ kind: "lock", tendy: of })}>
        Lock layout
      </Press>
    </div>
  )
}

function AutomationsOff({ of, act }: { readonly of: TendyId; readonly act: Acts }) {
  return (
    <div className="mx-2 mt-2 flex h-10 flex-none items-center gap-2 rounded-pane bg-accent-wash pl-4 pr-[6px]" data-automations="off">
      <span className="min-w-0 flex-1 truncate text-meta text-muted">Automations are off. Nothing here starts by itself.</span>
      <Press kind="quiet" icon="settings" onClick={() => void act({ kind: "settings", garden: of })}>
        Open settings
      </Press>
    </div>
  )
}

function TrayBody({ talk, act }: { readonly talk: Talk; readonly act: Acts }) {
  const { conversation } = useContext(Surfacing)
  if (talk.kind === "tendy") {
    return (
      <div className="flex h-[min(560px,70vh)] min-h-0 flex-col" data-tray-conversation={talk.tendy}>
        {conversation(talk.tendy, null)}
      </div>
    )
  }
  return (
    <div className="flex flex-wrap gap-1">
      {talk.tendies.map((tendy) => (
        <Press key={tendy.value} kind="quiet" icon="users" onClick={() => void act({ kind: "open", subject: { kind: "tendy", tendy: tendy.value } })}>
          {tendy.label}
        </Press>
      ))}
    </div>
  )
}

export const CORNERS = ["bottom-right", "bottom-left", "top-right", "top-left"] as const

export type Corner = (typeof CORNERS)[number]

export type Seat = { readonly corner: Corner; readonly tucked: boolean }

const isRight = (corner: Corner): boolean => corner.endsWith("right")
const isBottom = (corner: Corner): boolean => corner.startsWith("bottom")

const regionAt = (regions: readonly BoardRegion[], corner: Corner): BoardRegion | undefined => {
  const onEdge = regions.filter(({ region }) => (isRight(corner) ? region.area.column + region.area.columns - 1 === GRID_COLUMNS : region.area.column === 1))
  const reach = ({ region }: BoardRegion): number => (isBottom(corner) ? -(region.area.row + region.area.rows) : region.area.row)
  return [...onEdge].sort((left, right) => reach(left) - reach(right))[0]
}

export const restingSeat = (regions: readonly BoardRegion[]): Seat => ({
  corner: CORNERS.find((corner) => regionAt(regions, corner)?.view?.shape !== "conversation") ?? "bottom-right",
  tucked: false,
})

type Box = { readonly left: number; readonly top: number; readonly width: number; readonly height: number }

const cornerAt = (box: Box, x: number, y: number): Corner => {
  const side = x < box.left + box.width / 2 ? "left" : "right"
  return y < box.top + box.height / 2 ? `top-${side}` : `bottom-${side}`
}

const CARRY_SLOP = 8

const SEAT_INSET = 16
const TUCKED_FRAME = 8

const footRoom = (seat: Seat): number => {
  if (!isBottom(seat.corner)) return 0
  return seat.tucked ? spriteHeight("small") + TUCKED_FRAME + SEAT_INSET : spriteHeight("big") + SEAT_INSET
}

const SAID = "pointer-events-auto flex items-center gap-2 whitespace-nowrap rounded-[12px] border border-line-strong bg-card px-[10px] py-[6px] text-meta text-ink shadow-pop"

const SEAT_PLACE: Readonly<Record<Corner, string>> = {
  "bottom-right": "bottom-4 right-5 flex-col items-end",
  "bottom-left": "bottom-4 left-5 flex-col items-start",
  "top-right": "top-4 right-5 flex-col-reverse items-end",
  "top-left": "top-4 left-5 flex-col-reverse items-start",
}

function Floating({
  tendy,
  of,
  act,
  within,
  seat,
  onSeat,
}: {
  readonly tendy: FloatingTendy
  readonly of: TendyId
  readonly act: Acts
  readonly within: HTMLElement | null
  readonly seat: Seat
  readonly onSeat: (seat: Seat) => void
}) {
  const [open, setOpen] = useState(false)
  const [carry, setCarry] = useState<{ readonly dx: number; readonly dy: number } | null>(null)
  const carried = useRef(false)
  const lift = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || within === null) return
    const from = { x: event.clientX, y: event.clientY }
    carried.current = false
    const move = (moved: PointerEvent) => {
      const dx = moved.clientX - from.x
      const dy = moved.clientY - from.y
      if (!carried.current && Math.hypot(dx, dy) < CARRY_SLOP) return
      carried.current = true
      setCarry({ dx, dy })
    }
    const land = (landed: PointerEvent) => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", land)
      setCarry(null)
      if (carried.current) onSeat({ corner: cornerAt(within.getBoundingClientRect(), landed.clientX, landed.clientY), tucked: seat.tucked })
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", land)
  }
  const pressed = (press: () => void) => {
    if (carried.current) {
      carried.current = false
      return
    }
    press()
  }
  const place = cx("absolute flex gap-[6px]", SEAT_PLACE[seat.corner], carry !== null && "cursor-grabbing")
  const offset = carry === null ? undefined : { transform: `translate(${carry.dx}px, ${carry.dy}px)` }
  if (seat.tucked) {
    return (
      <div data-board-tendy="tucked" data-corner={seat.corner} className={cx(place, "pointer-events-none")} style={offset}>
        {tendy.heard === null ? null : (
          <span className={SAID}>
            <LastHeard words={tendy.heard} className="" />
          </span>
        )}
        <button
          type="button"
          aria-label={`Bring ${tendy.name} back`}
          className={cx("pointer-events-auto relative flex cursor-pointer rounded-press border border-line bg-paper p-[3px] shadow-pop", FOCUS_RING)}
          onPointerDown={lift}
          onClick={() => pressed(() => onSeat({ corner: seat.corner, tucked: false }))}
        >
          <Sprite palette={tendy.palette} size="small" pose="quiet" ahead={null} />
          {tendy.bubble === null ? null : <span data-waiting="" className="absolute -right-[3px] -top-[3px] h-2 w-2 rounded-full bg-amber" title={tendy.bubble} />}
        </button>
      </div>
    )
  }
  return (
    <Popover.Root open={open} onOpenChange={(next) => pressed(() => setOpen(next))}>
      <div data-board-tendy="" data-corner={seat.corner} className={cx(place, "pointer-events-none")} style={offset}>
        {open || (tendy.bubble === null && tendy.heard === null) ? null : (
          <span className={SAID}>
            {tendy.bubble}
            <LastHeard words={tendy.heard} className="" />
          </span>
        )}
        <Popover.Trigger
          aria-label={tendy.talk === null ? tendy.name : `Talk to ${tendy.name}`}
          className={cx("pointer-events-auto cursor-pointer touch-none rounded-card border-0 bg-transparent p-0", FOCUS_RING)}
          onPointerDown={lift}
        >
          <Sprite palette={tendy.palette} size="big" pose={tendy.bubble === null ? "quiet" : "presenting"} ahead={0} />
        </Popover.Trigger>
      </div>
      <Popover.Portal container={within}>
        <Popover.Positioner side={isBottom(seat.corner) ? "top" : "bottom"} align={isRight(seat.corner) ? "end" : "start"} sideOffset={6} className="z-[var(--z-menu)]">
          <Popover.Popup
            data-chat-tray=""
            className={cx("flex flex-col gap-3 rounded-palette border border-line-strong bg-card px-3 py-3 shadow-pop outline-none", tendy.talk === null ? "w-[300px]" : "w-[480px]")}
            onKeyDownCapture={(event) => {
              if (event.key !== "Escape" || event.currentTarget.querySelector("[data-menu]") !== null) return
              event.preventDefault()
              event.stopPropagation()
              setOpen(false)
            }}
          >
            <div className="flex min-w-0 flex-col gap-1" data-tendy-card="">
              <div className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 truncate text-row-title font-semibold text-ink" title={tendy.name}>
                  {tendy.name}
                </span>
                {tendy.role === null ? null : <RoleChip role={tendy.role} palette={tendy.palette} />}
                <span className="min-w-0 flex-1 truncate text-meta text-muted">{tendy.facts.join(" · ")}</span>
              </div>
              <LastHeard words={tendy.heard} className="" />
            </div>
            <div className="flex flex-wrap gap-1">
              {tendy.canSpawn ? (
                <Press
                  kind="primary"
                  icon="plus"
                  onClick={() => {
                    setOpen(false)
                    void act({ kind: "spawn", parent: of })
                  }}
                >
                  Spawn a Tendy
                </Press>
              ) : null}
              <Press
                kind="ghost"
                icon="chevron_d"
                onClick={() => {
                  setOpen(false)
                  onSeat({ corner: seat.corner, tucked: true })
                }}
              >
                Tuck away
              </Press>
            </div>
            {tendy.talk === null ? null : <TrayBody talk={tendy.talk} act={act} />}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

const FILLS: ReadonlySet<ComponentName> = new Set(["canvas", "conversation", "gardens", "drawn"])

const PADDING: Readonly<Partial<Record<ComponentName, string>>> = { "tendy-header": "px-4 py-1", conversation: "px-2 py-2" }

const rowsOf = (lastStart: number): string => (lastStart === 1 ? "1fr" : `repeat(${lastStart - 1}, auto) 1fr`)

export function GardenBoard({ board, onAct, seat, onSeat }: { readonly board: Board; readonly onAct: Acts; readonly seat: Seat | null; readonly onSeat: (seat: Seat) => void }) {
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set())
  const [root, setRoot] = useState<HTMLDivElement | null>(null)
  const lastStart = Math.max(1, ...board.regions.map(({ region }) => region.area.row))
  const rests = seat ?? restingSeat(board.regions)
  const under = regionAt(board.regions, rests.corner)?.region.id
  return (
    <Acting.Provider value={onAct}>
      <div ref={setRoot} className="relative flex min-h-0 flex-1 flex-col bg-paper-deep" data-board={board.id}>
        {board.layout.kind === "changes" ? <LayoutChanges of={board.of} count={board.layout.count} act={onAct} /> : null}
        {board.tendy.automations === "on" ? null : <AutomationsOff of={board.of} act={onAct} />}
        <div className="min-h-0 flex-1 overflow-auto p-2">
          <div className="grid min-h-full grid-cols-12 gap-2" style={{ gridTemplateRows: rowsOf(lastStart) }}>
            {board.regions.map(({ region, view, proposals }) => {
              const leaving = proposals.at(-1)?.change === "remove" && proposals.every((proposal) => kept.has(proposal.id))
              return (
                <section
                  key={region.id}
                  data-region={region.id}
                  data-component={region.component}
                  className={cx("flex min-w-0 flex-col overflow-hidden rounded-pane border border-line bg-card", FILLS.has(region.component) ? "" : "self-start")}
                  style={{ gridColumn: `${region.area.column} / span ${region.area.columns}`, gridRow: `${region.area.row} / span ${region.area.rows}` }}
                >
                  {proposals.length === 0 ? null : (
                    <div className="flex flex-none flex-col gap-1 border-b border-line bg-accent-wash py-[6px] pl-4 pr-[6px]" data-proposals="">
                      {proposals.map((proposal) => (
                        <Proposed
                          key={proposal.id}
                          proposal={proposal}
                          kept={kept.has(proposal.id)}
                          keep={() => setKept(new Set([...kept, proposal.id]))}
                          drop={() => void onAct({ kind: "drop", tendy: board.of, proposal: proposal.id })}
                        />
                      ))}
                    </div>
                  )}
                  <div
                    data-leaving={leaving ? "" : undefined}
                    className={cx("flex min-h-0 min-w-0 flex-1 flex-col", region.component === "canvas" && view !== null ? "" : (PADDING[region.component] ?? "px-4 py-3"), leaving && "opacity-60")}
                  >
                    <FootRoom.Provider value={region.id === under ? footRoom(rests) : 0}>
                      <RegionBody region={region} view={view} />
                    </FootRoom.Provider>
                  </div>
                </section>
              )
            })}
          </div>
        </div>
        <Floating key={board.id} tendy={board.tendy} of={board.of} act={onAct} within={root} seat={rests} onSeat={onSeat} />
      </div>
    </Acting.Provider>
  )
}

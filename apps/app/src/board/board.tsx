import { Popover } from "@base-ui/react/popover"
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react"

import { GRID_COLUMNS, type TendyId } from "../../../../packages/protocol/src/index"
import { restingPose, type Board, type BoardRegion, type FloatingTendy, type Talk } from "../../../../packages/view/src/index"
import { Sprite, spriteHeight } from "../face/sprite"
import { LastHeard } from "../kit/heard"
import { cx, Icon } from "../kit/icons"
import { BackPress, CARRY_SLOP, FOCUS_RING, Press } from "../kit/primitives"
import type { Presses, Send as Acts } from "../descriptions/acts"
import { PressesIn } from "../descriptions/presses"
import { Proposed, placingOf, RegionSection } from "../descriptions/region-kinds/region-body"
import { RoleChip } from "../kit/role-chip"
import { Arranging, useSurfaces, type Arranged } from "../descriptions/room"
import { following } from "../kit/follow"
import { useScroll } from "../transcript/scroll"
import { useFollowedWhenShown } from "../transcript/visibility"
import { GROUND_UNDER_HOME_BAR } from "../screen/ground"
import { RepositoryLine } from "../descriptions/region-kinds/repository-line"
import { useOffered } from "../kit/offered"


function LayoutChanges({ of, count, act }: { readonly of: TendyId; readonly count: number; readonly act: Acts }) {
  return (
    <div className="mx-2 mt-2 flex h-10 flex-none items-center gap-2 rounded-pane bg-accent-wash pl-4 pr-[6px] touch:h-auto touch:flex-wrap touch:py-1" data-layout="changes">
      <span className="inline-flex min-w-0 items-center gap-[6px] text-meta text-ink [overflow-wrap:anywhere]">
        <span aria-hidden="true" className="inline-block size-1.5 flex-none rounded-full bg-accent" />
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

function AutomationsOff({ of, act, overTalk }: { readonly of: TendyId; readonly act: Acts | null; readonly overTalk: boolean }) {
  return (
    <div className={cx("mx-2 mt-2 flex min-h-10 flex-none items-center gap-2 rounded-pane bg-accent-wash py-1 pl-4 pr-[6px]", overTalk && "phone:hidden")} data-automations="off">
      <span className="min-w-0 flex-1 text-meta text-muted">Automations are off. Nothing here starts by itself.</span>
      {act === null ? null : (
        <Press kind="quiet" icon="settings" onClick={() => void act({ kind: "settings", garden: of })}>
          Open settings
        </Press>
      )}
    </div>
  )
}

function TrayBody({ talk, act, frame }: { readonly talk: Talk; readonly act: Acts; readonly frame: string }) {
  const { conversation } = useSurfaces()
  if (talk.kind === "tendy") {
    return (
      <div className={cx("flex min-h-0 flex-col", frame)} data-tray-conversation={talk.tendy}>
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
    following(
      move,
      (landed) => {
        setCarry(null)
        if (carried.current) onSeat({ corner: cornerAt(within.getBoundingClientRect(), landed.clientX, landed.clientY), tucked: seat.tucked })
      },
      () => {
        setCarry(null)
        carried.current = false
      },
    )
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
          {tendy.bubble === null ? null : <span data-waiting="" className="absolute -right-[3px] -top-[3px] h-2 w-2 rounded-full bg-waits" title={tendy.bubble} />}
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
          <Sprite palette={tendy.palette} size="big" pose={restingPose(tendy.bubble)} ahead={0} />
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
                  Start a Tendy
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
            {tendy.talk === null ? null : <TrayBody talk={tendy.talk} act={act} frame="h-[min(560px,70vh)]" />}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

export type { Arranged }


function OwnLine({ tendy, onTalk }: { readonly tendy: FloatingTendy; readonly onTalk: () => void }) {
  return (
    <button
      type="button"
      aria-label={`Talk to ${tendy.name}`}
      data-own-tendy=""
      className={cx("flex min-h-12 w-full flex-none cursor-pointer items-center gap-3 rounded-pane border border-line bg-card px-4 py-2 text-left", FOCUS_RING)}
      onClick={onTalk}
    >
      <Sprite palette={tendy.palette} size="small" pose={restingPose(tendy.bubble)} ahead={null} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-ui font-semibold text-ink">{tendy.name}</span>
        {tendy.bubble === null ? <span className="truncate text-meta text-muted">{tendy.facts.join(" · ")}</span> : <span className="truncate text-meta text-waits-text">{tendy.bubble}</span>}
      </span>
      <LastHeard words={tendy.heard} className="" />
      <span className="flex text-faint">
        <Icon name="chevron_r" size={14} />
      </span>
    </button>
  )
}

function TalkSheet({ tendy, talk, act, onBack }: { readonly tendy: FloatingTendy; readonly talk: Talk; readonly act: Acts; readonly onBack: () => void }) {
  return (
    <div data-talk-sheet="" className={cx("absolute inset-0 z-[var(--z-menu)] flex flex-col bg-paper", GROUND_UNDER_HOME_BAR)}>
      <header className="flex h-12 flex-none items-center gap-2 border-b border-line pl-1 pr-4">
        <BackPress onBack={onBack} />
        <Sprite palette={tendy.palette} size="mini" pose="quiet" ahead={null} />
        <h2 className="m-0 min-w-0 truncate text-pane-title font-semibold text-ink">{tendy.name}</h2>
      </header>
      <TrayBody talk={talk} act={act} frame="flex-1" />
    </div>
  )
}

const FOLLOWS_WITHIN_PX = 48

function KeptAtBottom({ scroller, content }: { readonly scroller: HTMLElement; readonly content: HTMLElement }) {
  const scroll = useScroll()
  const [following, setFollowing] = useState(true)
  useLayoutEffect(() => scroll.bottom(scroller), [scroll, scroller])
  useEffect(() => {
    const moved = () => setFollowing(scroll.near(scroller, FOLLOWS_WITHIN_PX))
    scroller.addEventListener("scroll", moved)
    return () => scroller.removeEventListener("scroll", moved)
  }, [scroll, scroller])
  useEffect(() => (following ? scroll.resized(content, () => scroll.bottom(scroller)) : undefined), [scroll, scroller, content, following])
  useFollowedWhenShown(following, () => {
    setFollowing(true)
    scroll.bottom(scroller)
  })
  return null
}

export function GardenBoard({ board, presses, seat, onSeat, arranged }: { readonly board: Board; readonly presses: Presses; readonly seat: Seat | null; readonly onSeat: (seat: Seat) => void; readonly arranged: Arranged }) {
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set())
  const [root, setRoot] = useState<HTMLDivElement | null>(null)
  const [talking, setTalking] = useState(false)
  const placing = placingOf(arranged, board.regions)
  const rests = seat ?? restingSeat(board.regions)
  const under = regionAt(board.regions, rests.corner)?.region.id
  const talk = board.tendy.talk
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const [content, setContent] = useState<HTMLDivElement | null>(null)
  const talksHere = arranged === "list" && board.holdsConversation
  const offers = useOffered()
  const onAct = presses.send
  return (
    <PressesIn presses={presses}>
      <Arranging.Provider value={arranged}>
        <div ref={setRoot} className={cx("flex min-h-0 flex-1 flex-col bg-paper-deep", GROUND_UNDER_HOME_BAR, arranged === "grid" && "relative")} data-board={board.id} data-arranged={arranged}>
          {board.layout.kind === "changes" && offers.arrangeBoards ? <LayoutChanges of={board.of} count={board.layout.count} act={onAct} /> : null}
          {board.tendy.automations === "on" ? null : <AutomationsOff of={board.of} act={offers.readSettings ? onAct : null} overTalk={talksHere} />}
          {board.repository !== null && offers.readSettings ? <RepositoryLine line={board.repository} presses={presses} /> : null}
          <div ref={setScroller} className={placing.scroller} data-board-scroller="">
            <div ref={setContent} className={cx(placing.content, "min-h-full")} style={placing.contentStyle}>
              {arranged === "list" && talk !== null ? <OwnLine tendy={board.tendy} onTalk={() => setTalking(true)} /> : null}
              {board.regions.map((shown) => {
                const { region, proposals } = shown
                const leaving = proposals.at(-1)?.change === "remove" && proposals.every((proposal) => kept.has(proposal.id))
                const top =
                  proposals.length === 0 || !offers.arrangeBoards ? null : (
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
                  )
                return <RegionSection key={region.id} shown={shown} placed={placing.region(region)} top={top} leaving={leaving} foot={region.id === under ? footRoom(rests) : 0} framed={true} />
              })}
            </div>
          </div>
          {talksHere && scroller !== null && content !== null ? <KeptAtBottom scroller={scroller} content={content} /> : null}
          {arranged === "grid" ? <Floating key={board.id} tendy={board.tendy} of={board.of} act={onAct} within={root} seat={rests} onSeat={onSeat} /> : null}
          {arranged === "list" && talk !== null && talking ? <TalkSheet tendy={board.tendy} talk={talk} act={onAct} onBack={() => setTalking(false)} /> : null}
        </div>
      </Arranging.Provider>
    </PressesIn>
  )
}

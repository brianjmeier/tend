import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type FocusEvent as ReactFocusEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react"
import { CARDS, HeardHolds, heldOn, HoldsContext, type Holds } from "../../canvas-holds"
import { cardsOn, OutlinedContext } from "../../outlined"

import { placedIn } from "../../../../../../packages/kit/src/index"
import { COMMENTS_ON_OLDER_BOARDS } from "../../../shipped/garden"
import { Comments } from "../../../../../../packages/kit/src/parts/comments/comments"
import { Conversation } from "../../../../../../packages/kit/src/parts/conversation/conversation"
import { samePlaced, type BoardPoint, type AskId, type TendyId } from "../../../../../../packages/protocol/src/index"
import type { Board } from "../../../../../../packages/view/src/index"
import { cx, Icon } from "../../../kit/icons"
import type { Size } from "../../../kit/measure"
import { capture } from "../../../kit/pointer"
import { MenuPress, type MenuItem } from "../../../kit/menu"
import { useOffered, usePhoneApp } from "../../../kit/offered"
import { CARRY_SLOP, FOCUS_RING, pressClass } from "../../../kit/primitives"
import { Tip } from "../../../kit/tip"
import { CardsContext, type CardsBeside } from "../../../transcript/cards"
import { useScroll, useSizeOf, type Box, type Scroll } from "../../../transcript/scroll"
import { isEditable, ownerOf } from "../../../shell/keys"
import { useWindowPorts } from "../../window"
import { boxInFrame } from "../../../comments/frame-words"
import { askIn, boardIn, helpersOf, tendyIn, useLive } from "../../live"
import { Corner, useBubble, type Bubble } from "../tendy/tendy"
import { aboveSmallest, besideOf, coversPane, onPhone, smallerOf, smallestOf } from "../tendy/sizes"
import { NOTHING_DRAWN } from "../../region-kinds/regions"
import { useDrawingNamer, type DrawingNamer } from "../../drawing-name"
import { drawn, Nothing } from "../drawing"
import { useKeeping } from "../keeping"
import { EmptyPlace } from "../empty/empty"
import { CanvasSeatContext, cardKeyOf, onCardWords, RING_OUT_PX, selectsWords, useSelection, wordsSelectedIn, type CanvasSeat } from "../../selection"
import { GroundComments } from "../../../comments/ground"
import { CommentsHere } from "../comments/comments"
import { DOCK_WIDTH, type Layout } from "../../../comments/panel"
import { NumbersContext, numbersOf, ResolvedShownContext } from "../../../comments/numbered"
import { useCommenting } from "../../../comments/context"
import { BoardCommentsContext } from "../../../comments/context"
import { COMMENTS_SEEN_KEY, useBoardComments } from "../../../comments/dots"
import { freeBeside, MARGIN_PX, placeBeside, placeClear } from "../../../comments/pins"
import { askWords, barBeside, broughtIn, clearOf, crowdedBy, compassOf, compassWords, inView, keptStill, marksIn, NO_BOX, onScreen, openPartOf, readableFloor, ringAround, slidClear, useSeenAfter, useSeenMarks, useShown, whollyOut, type Card, type Edge, type Pointer, liftForBar } from "./seen"
import type { BoardView } from "../../../../../../packages/protocol/src/index"
import { usePresses } from "../../presses"
import { askView } from "../../shows"
import { bounded, CANVAS_IN_PX, reachOf, zoomed, cameraKey, cameraOf, cameraTransformOf, centreOf, firstCamera, keptOf, percentOf, readCamera, columnOf, showsAny, pinchCamera, scaledAbout, wheelCamera, wheelPixels, zoomStepOf, type Camera, type Kept, type Point, type ZoomStep, type ZoomWay } from "./camera"
import { glyphPressClass } from "../../../kit/glyph-press"

const scrollsAside = (target: EventTarget | null, toward: number, until: Element): boolean => {
  if (!(target instanceof HTMLElement) || target === until) return false
  const scrolls = ["auto", "scroll"].includes(getComputedStyle(target).overflowX)
  const room = toward > 0 ? target.scrollLeft + target.clientWidth < target.scrollWidth : target.scrollLeft > 0
  return (scrolls && room) || scrollsAside(target.parentElement, toward, until)
}

const LEAST_TALL = 420

const LEAST_TALL_TOUCH = 120

const DOT_PX = 18

const PHONE_DOCK_PX = 88


const NOTHING_MEASURED: Size = { width: 0, height: 0 }

const NOT_MOVED: Point = { x: 0, y: 0 }

const CONTROLS = "button, a, input, textarea, select, label, summary, iframe, [contenteditable]"

const OWN_TOUCH = 'iframe, [aria-modal="true"], input[type="range"], [role="slider"], input:focus, textarea:focus, select:focus, [contenteditable]:focus-within'

const canStartPan = ({ pointerType, target }: ReactPointerEvent<HTMLDivElement>): boolean =>
  !(target instanceof Element) || target.closest(pointerType === "touch" ? OWN_TOUCH : CONTROLS) === null

const scrollsAcross = (event: ReactPointerEvent<HTMLDivElement>, from: Point, at: Point): boolean => {
  if (event.pointerType !== "touch" || Math.abs(at.x - from.x) <= Math.abs(at.y - from.y)) return false
  return event.target instanceof Element && event.target.closest("[data-scroll-x]:is([data-more-before], [data-more-after])") !== null
}

const onGround = (target: EventTarget | null, canvas: HTMLElement): boolean => {
  if (!(target instanceof Element) || target.closest(CONTROLS) !== null || target.closest("[data-board-dock]") !== null) return false
  return canvas.querySelector("[data-composer-head], [data-dot-thread], [data-spot-box]") === null
}

const onCard = (target: EventTarget | null): boolean => target instanceof Element && target.closest("[data-card]") !== null

const boxBetween = (from: Point, to: Point): Box => ({ x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), width: Math.abs(to.x - from.x), height: Math.abs(to.y - from.y) })

const cardsMet = (ground: HTMLElement, from: Point, to: Point): readonly string[] => {
  const at = ground.getBoundingClientRect()
  const box = boxBetween(from, to)
  const [left, top, right, bottom] = [at.left + box.x, at.top + box.y, at.left + box.x + box.width, at.top + box.y + box.height]
  return [...ground.querySelectorAll<HTMLElement>("[data-card-key]")].flatMap((card) => {
    const met = card.getBoundingClientRect()
    const touches = met.right >= left && met.left <= right && met.bottom >= top && met.top <= bottom
    return touches && card.dataset.cardKey !== undefined ? [card.dataset.cardKey] : []
  })
}


const sameSize = (one: Size, other: Size): boolean => one.width === other.width && one.height === other.height

type Viewed = { readonly pane: Size; readonly extent: Size; readonly kept: Kept | null; readonly moved: Camera | null }

type Moving = { readonly kind: "still" } | { readonly kind: "box"; readonly from: Point } | { readonly kind: "press" | "drag"; readonly from: Point; readonly camera: Camera } | { readonly kind: "pinch"; readonly camera: Camera; readonly a: Point; readonly b: Point }

const STILL: Moving = { kind: "still" }

type Measured = { readonly cards: readonly Card[]; readonly held: readonly Box[]; readonly asks: readonly Card[]; readonly covered: Box; readonly foot: readonly Box[]; readonly head: readonly Box[]; readonly selected: Box | null }

const NOTHING_MEASURED_YET: Measured = { cards: [], held: [], asks: [], covered: NO_BOX, foot: [], head: [], selected: null }

type Beside = (pane: Size) => number

const roomOf = (pane: Size, beside: Beside): Size => ({ ...pane, width: pane.width - beside(pane) })

const fitOf = (extent: Size, pane: Size, beside: Beside): Camera => firstCamera(extent, roomOf(pane, beside))

const shownBy = ({ kept, moved, extent, pane }: Viewed, beside: Beside): Camera => {
  if (moved !== null) return moved
  const camera = kept === null ? null : cameraOf(kept, pane)
  return camera !== null && showsAny(camera, extent, pane) ? camera : fitOf(extent, pane, beside)
}

const movedTo = (was: Viewed, camera: Camera): Viewed => ({ ...was, kept: keptOf(camera, was.pane), moved: camera })

const resized = (was: Viewed, pane: Size, extent: Size, shift: Point, beside: Beside): Viewed => {
  const still = (shift.x === 0 && shift.y === 0) || sameSize(was.pane, pane)
  if (still && sameSize(was.pane, pane) && sameSize(was.extent, extent)) return was
  if (still) return { ...was, pane, extent, moved: sameSize(was.pane, pane) ? was.moved : null }
  if (was.kept === null || was.pane.width === 0) return { ...was, pane, extent, moved: null }
  const shown = shownBy(was, beside)
  const camera = { scale: shown.scale, x: shown.x - shift.x, y: shown.y - shift.y }
  if (!showsAny(camera, extent, pane)) return { ...was, pane, extent, kept: null, moved: null }
  return { ...was, pane, extent, kept: keptOf(camera, pane), moved: camera }
}

const sameMeasured = (one: Measured, other: Measured): boolean => JSON.stringify(one) === JSON.stringify(other)

const EDGE_PX = 12

const BESIDE: Readonly<Record<Edge, string>> = { up: "translateX(calc(-150% - 4px))", down: "translateX(calc(-150% - 4px))", right: "translateY(calc(-150% - 4px))", left: "translateY(calc(-150% - 4px))" }

const BAR_GAP_PX = 4

const BESIDE_PX = 4

const backOf = (length: number, beside: boolean): number => (beside ? length * 1.5 + BESIDE_PX : length / 2)

const CHIP_BOX: Readonly<Record<Edge, (open: Box, size: Size, beside: boolean) => Box>> = {
  up: (open, size, beside) => ({ x: open.x + open.width / 2 - backOf(size.width, beside), y: open.y + EDGE_PX, ...size }),
  right: (open, size, beside) => ({ x: open.x + open.width - EDGE_PX - size.width, y: open.y + open.height / 2 - backOf(size.height, beside), ...size }),
  down: (open, size, beside) => ({ x: open.x + open.width / 2 - backOf(size.width, beside), y: open.y + open.height - EDGE_PX - size.height, ...size }),
  left: (open, size, beside) => ({ x: open.x + EDGE_PX, y: open.y + open.height / 2 - backOf(size.height, beside), ...size }),
}

const chipStyle = (edge: Edge, open: Box, pane: Size, size: Size, beside: boolean, covers: readonly Box[]): CSSProperties => {
  const slid = slidClear(CHIP_BOX[edge](open, size, beside), edge, covers, open, BAR_GAP_PX)
  if (slid !== null) return { left: slid.x, top: slid.y }
  const placed = PLACED[edge](open, pane)
  return beside ? { ...placed, transform: BESIDE[edge] } : placed
}

const PLACED: Readonly<Record<Edge, (open: Box, pane: Size) => CSSProperties>> = {
  up: (open) => ({ left: open.x + open.width / 2, top: open.y + EDGE_PX, transform: "translateX(-50%)" }),
  right: (open, pane) => ({ right: pane.width - open.x - open.width + EDGE_PX, top: open.y + open.height / 2, transform: "translateY(-50%)" }),
  down: (open, pane) => ({ left: open.x + open.width / 2, bottom: pane.height - open.y - open.height + EDGE_PX, transform: "translateX(-50%)" }),
  left: (open) => ({ left: open.x + EDGE_PX, top: open.y + open.height / 2, transform: "translateY(-50%)" }),
}

const panelLayoutOf = (frame: Size, beside: Beside): Layout => {
  const room = { ...frame, width: frame.width - DOCK_WIDTH }
  return onPhone(room) || room.width - beside(room) < 360 ? "sheet" : "dock"
}

const nameOn = (board: Board | null, region: string, nameOf: DrawingNamer): string | null => {
  const shown = board === null ? undefined : board.regions.find((one) => one.region.id === region)
  if (shown === undefined || shown.view === null) return null
  const { view } = shown
  if (view.shape === "drawing") return nameOf(shown.region.title, view.view.drawing)
  if (view.shape === "canvas" && view.view.drawn !== null) return nameOf(shown.region.title, view.view.drawn.drawing)
  return null
}

const cardIn = (world: HTMLElement, region: string): HTMLElement | null => cardsOn(world).find((card) => card.region === region)?.element ?? null

type Target = { readonly region: string; readonly element: HTMLElement; readonly box: Box }

type Brought = Extract<BoardView, { readonly kind: "bring" | "note" | "element" }>

const unfolded = (element: HTMLElement): HTMLElement => {
  const fold = element.closest<HTMLDetailsElement>("details:not([open])")
  if (fold === null) return element
  fold.open = true
  return unfolded(element)
}

const elementIn = (card: HTMLElement, element: string, world: HTMLElement, scroll: Scroll): Box | null => {
  const frame = card.querySelector("iframe")
  const inner = frame?.contentDocument?.getElementById(element) ?? null
  return frame === null || inner === null ? null : boxInFrame(frame, unfolded(inner), world, scroll)
}

const cardTarget = (world: HTMLElement, region: string, measured: Measured): Target | null => {
  const card = measured.cards.find((one) => one.region === region)
  const element = cardIn(world, region)
  return card === undefined || element === null ? null : { region, element, box: card.box }
}

const targetIn = (world: HTMLElement, view: Brought, measured: Measured, scroll: Scroll): Target | null => {
  if (view.kind === "note") {
    const element = world.querySelector<HTMLElement>(`[data-note="${CSS.escape(view.note)}"]`)
    const region = element?.dataset.card
    return element === null || region === undefined ? null : { region, element, box: scroll.box(element, world) }
  }
  const card = cardTarget(world, view.region, measured)
  if (card === null || view.kind === "bring") return card
  const box = elementIn(card.element, view.element, world, scroll)
  return box === null ? null : { ...card, box }
}

type Aimed = { readonly pointer: Pointer; readonly words: string; readonly look: string; readonly beside: boolean }

function Chip({ aimed, open, pane, covers, onGo }: { readonly aimed: Aimed; readonly open: Box; readonly pane: Size; readonly covers: readonly Box[]; readonly onGo: (box: Box) => void }) {
  const scroll = useScroll()
  const [chip, setChip] = useState<HTMLButtonElement | null>(null)
  const size = useSizeOf(chip, scroll.size)
  const { pointer, words, look, beside } = aimed
  return (
    <Tip keys={null} text={words}>
      <button
        ref={setChip}
        type="button"
        data-compass={pointer.edge}
        aria-label={words}
        className={cx("absolute z-[1] flex cursor-pointer items-center gap-1 rounded-press border border-line bg-paper px-1.5 py-1 text-meta shadow-card touch:min-h-11 touch:min-w-11 touch:justify-center touch:rounded-full", look, FOCUS_RING)}
        style={chipStyle(pointer.edge, open, pane, size, beside, covers)}
        onClick={() => onGo(pointer.nearest.box)}
      >
        <Icon name={pointer.edge} size={14} />
        {pointer.count > 1 ? <span className="tabular-nums">{pointer.count}</span> : null}
      </button>
    </Tip>
  )
}

function Compass({ changed, asked, askerOf, open, pane, covers, onGo }: { readonly changed: readonly Pointer[]; readonly asked: readonly Pointer[]; readonly askerOf: (ask: string) => string; readonly open: Box; readonly pane: Size; readonly covers: readonly Box[]; readonly onGo: (box: Box) => void }) {
  const aimed: readonly Aimed[] = [
    ...asked.map((pointer) => ({ pointer, words: askWords(pointer, askerOf(pointer.nearest.region)), look: "text-waits", beside: changed.some((one) => one.edge === pointer.edge) })),
    ...changed.map((pointer) => ({ pointer, words: compassWords(pointer), look: "text-accent", beside: false })),
  ]
  return aimed.map((one) => <Chip key={`${one.look} ${one.pointer.edge}`} aimed={one} open={open} pane={pane} covers={covers} onGo={onGo} />)
}

function Bare({ held, placed }: { readonly held: ReactNode; readonly placed: HTMLElement | null }) {
  const drawnOn = useRef<HTMLDivElement | null>(null)
  const [bare, setBare] = useState(false)
  useLayoutEffect(() => {
    const element = drawnOn.current
    if (element === null) return
    const read = (): void => setBare(element.childElementCount === 0 && (placed === null || placed.childElementCount === 0))
    read()
    const watching = new MutationObserver(read)
    watching.observe(element, { childList: true })
    if (placed !== null) watching.observe(placed, { childList: true })
    return () => watching.disconnect()
  }, [placed])
  return (
    <>
      <div ref={drawnOn} className="contents">
        {held}
      </div>
      {bare ? <EmptyPlace title={NOTHING_DRAWN} says={null} /> : null}
    </>
  )
}

const ZOOM_GLYPH = { in: "plus", out: "minus" } as const

const ZOOM_END = { in: "largest", out: "smallest" } as const

const FIT_WORDS = "Fit the widest card across the canvas, from the top"
const ZOOM_WORDED_PX = 440
const ZOOM_STEP_MIN_PX = 360

export const zoomWords = (way: ZoomWay, step: ZoomStep): string => (step.kind === "to" ? `Zoom ${way} to ${step.percent} %` : `Zoom ${way} no further: ${step.percent} % is the ${ZOOM_END[way]} size a press reaches`)

function ZoomPress({ way, camera, onView }: { readonly way: ZoomWay; readonly camera: Camera; readonly onView: (view: BoardView) => void }) {
  const step = zoomStepOf(camera, way)
  const words = zoomWords(way, step)
  return (
    <Tip keys={null} text={words}>
      <button
        type="button"
        aria-label={words}
        aria-disabled={step.kind === "end"}
        className={glyphPressClass("row")}
        onClick={() => {
          if (step.kind === "to") onView({ kind: "zoom", percent: step.percent })
        }}
      >
        <span className={cx(step.kind === "end" && "opacity-40")}>
          <Icon name={ZOOM_GLYPH[way]} size={14} />
        </span>
      </button>
    </Tip>
  )
}

export const COMMENT_MODE_WORDS = "Comment mode (N)"

function CommentMode({ on, onTurn }: { readonly on: boolean; readonly onTurn: (on: boolean) => void }) {
  return (
    <Tip keys={null} text={COMMENT_MODE_WORDS}>
      <button type="button" aria-label={COMMENT_MODE_WORDS} aria-pressed={on} className={glyphPressClass("row")} onClick={() => onTurn(!on)}>
        <Icon name="comment" size={14} />
      </button>
    </Tip>
  )
}

type ZoomActions = { readonly camera: Camera; readonly onView: (view: BoardView) => void }

function TouchZoom({ camera, onView, mode, width }: ZoomActions & { readonly mode: ReactNode; readonly width: number }) {
  const stepItem = (way: ZoomWay): MenuItem => {
    const step = zoomStepOf(camera, way)
    const move = () => {
      if (step.kind === "to") onView({ kind: "zoom", percent: step.percent })
    }
    return { kind: "verb", label: zoomWords(way, step), icon: ZOOM_GLYPH[way], enabled: step.kind === "to", keys: null, onSelect: move }
  }
  const reset: MenuItem = { kind: "glyph", label: "Back to 100 %", icon: "retry", onSelect: () => onView({ kind: "zoom", percent: 100 }) }
  const fit: MenuItem = { kind: "glyph", label: "Fit to board", icon: "fit", onSelect: () => onView({ kind: "fit" }) }
  const percent = percentOf(camera)
  return (
    <div data-zoom="" className={cx("absolute bottom-[19px] left-4 z-[1] flex items-center border border-line bg-surface p-0.5 shadow-card", width < 300 ? "max-w-[calc(100%-96px)] flex-wrap rounded-card" : "rounded-full")}>
      <MenuPress label={`Board zoom, ${percent} %`} menuLabel="Board zoom" width={218} items={[stepItem("in"), stepItem("out"), reset, fit]} describedBy={null} className={cx("inline-flex min-h-11 min-w-11 cursor-pointer justify-center items-center gap-2 rounded-full border-0 bg-transparent text-meta font-medium text-ink tabular-nums active:bg-turn", width < 300 ? "px-1" : "px-3", FOCUS_RING)}>
        {width < 360 ? null : <Icon name="fit" size={18} />}
        {percent}%
      </MenuPress>
      {mode === null ? null : <>{width >= 300 ? <span className="h-5 w-px bg-line" /> : null}{mode}</>}
    </div>
  )
}

function Zoom({ camera, onView, pane, mode, compact }: ZoomActions & { readonly pane: Size; readonly mode: ReactNode; readonly compact: boolean }) {
  const mobile = usePhoneApp()
  if (mobile || compact) return <TouchZoom camera={camera} onView={onView} mode={mode} width={pane.width} />
  const showSteps = pane.width === 0 || pane.width >= ZOOM_STEP_MIN_PX
  return (
    <div data-zoom="" className="absolute bottom-3 left-canvas-in z-[1] flex max-w-[max(144px,calc(100%-106px))] items-center gap-0.5 rounded-full border border-line bg-surface px-2 py-1 shadow-card">
      {showSteps ? <ZoomPress way="out" camera={camera} onView={onView} /> : null}
      <Tip keys={null} text="Back to 100 %">
        <button type="button" aria-label="Back to 100 %" className={cx(pressClass("ghost"), "flex-none tabular-nums")} onClick={() => onView({ kind: "zoom", percent: 100 })}>
          {`${percentOf(camera)} %`}
        </button>
      </Tip>
      {showSteps ? <ZoomPress way="in" camera={camera} onView={onView} /> : null}
      <Tip keys={null} text={FIT_WORDS}>
        {pane.width < ZOOM_WORDED_PX ? (
          <button type="button" aria-label={FIT_WORDS} className={glyphPressClass("row")} onClick={() => onView({ kind: "fit" })}>
            <Icon name="fit" size={14} />
          </button>
        ) : (
          <button type="button" aria-label={FIT_WORDS} className={pressClass("ghost")} onClick={() => onView({ kind: "fit" })}>
            <Icon name="fit" size={14} />
            Fit
          </button>
        )}
      </Tip>
      {mode}
    </div>
  )
}

type BoardParts = { readonly tendy: TendyId; readonly held: ReactNode; readonly panePart: ReactNode }

function Canvas({ tendy, held, panePart, bubble }: BoardParts & { readonly bubble: Bubble }) {
  const talk = (size: Size): number => besideOf(bubble.keptIn(size), size)
  const scroll = useScroll()
  const live = useLive()
  const offered = useOffered()
  const mobile = usePhoneApp()
  const named = useDrawingNamer()
  const [frame, setFrame] = useState<HTMLDivElement | null>(null)
  const full = useSizeOf(frame, scroll.size)
  const [placing, placePin] = useState<BoardPoint | null>(null)
  const ground = useRef<HTMLDivElement | null>(null)
  const world = useRef<HTMLDivElement | null>(null)
  const { stashes, stored, visibility, shows } = useWindowPorts()
  const place = useMemo(() => stashes(cameraKey(tendy)), [stashes, tendy])
  const [viewed, setViewed] = useState<Viewed>(() => ({ pane: NOTHING_MEASURED, extent: NOTHING_MEASURED, kept: readCamera(place), moved: null }))
  const { pane, extent, kept } = viewed
  useKeeping(place, kept)
  const [room, setRoom] = useState<number | null>(null)
  const [holds, setHolds] = useState<Holds>("no card")
  const heard = useContext(HeardHolds)
  const docked = mobile && !bubble.keptIn(pane).open
  const visible = docked ? { ...pane, height: Math.max(0, pane.height - PHONE_DOCK_PX) } : pane
  const saved = shownBy(viewed, talk)
  const camera = docked && visible.height > 0 && extent.height > 0 && !showsAny(saved, extent, visible) ? fitOf(extent, pane, talk) : saved
  const now = useRef({ camera, extent, pane, open: NO_BOX, held: [] as readonly Box[], talk })
  const moving = useRef<Moving>(STILL)
  const { select, add, adds, commenting, comment } = useSelection()
  const pointers = useRef(new Map<number, Point>())
  const panned = useRef(false)
  const fromWords = useRef(false)
  const [boxed, setBoxed] = useState<{ readonly from: Point; readonly to: Point } | null>(null)
  const onCanvas = (target: EventTarget | null): boolean => target === ground.current || (target instanceof HTMLElement && target.hasAttribute("data-board-dock")) || (target instanceof Node && world.current !== null && world.current.contains(target))
  const moveTo = (next: Camera): void => setViewed((was) => movedTo(was, bounded(next, now.current.extent, now.current.held, now.current.open)))
  useLayoutEffect(() => {
    const element = ground.current
    const content = world.current
    if (element === null || content === null) return
    const stood = { at: scroll.box(element, element.ownerDocument.documentElement) }
    const read = (): void => {
      const size = scroll.size(element)
      const measured = reachOf(scroll.place(content), [...content.querySelectorAll<HTMLElement>("[data-wide], [data-placed]")].map((wide) => scroll.box(wide, content)))
      const at = scroll.box(element, element.ownerDocument.documentElement)
      const shift = mobile ? NOT_MOVED : { x: at.x - stood.at.x, y: at.y - stood.at.y }
      stood.at = at
      setViewed((was) => resized(was, size, measured, shift, now.current.talk))
    }
    read()
    const around = element.parentElement
    const moves = new MutationObserver(read)
    const placedOn = content.querySelector("[data-placed-layer]")
    if (placedOn !== null) moves.observe(placedOn, { subtree: true, childList: true, attributeFilter: ["style"] })
    const stops = [scroll.resized(element, read), scroll.resized(content, read), around === null ? () => {} : scroll.resized(around, read), scroll.under(element, setRoom), () => moves.disconnect()]
    return () => stops.forEach((stop) => stop())
  }, [scroll, mobile])
  useLayoutEffect(() => {
    const content = world.current
    if (content === null) return
    const read = (): void => {
      const now = content.querySelector(CARDS) === null ? "no card" : "a card"
      setHolds(now)
      heard(now)
    }
    read()
    const watching = new MutationObserver(read)
    watching.observe(content, { childList: true, subtree: true })
    return () => watching.disconnect()
  }, [heard])
  useLayoutEffect(() => {
    const element = ground.current
    if (element === null) return
    const wheeled = (event: WheelEvent): void => {
      if (!onCanvas(event.target)) return
      const pixels = wheelPixels(event, now.current.pane.height)
      const zoom = event.ctrlKey || event.metaKey
      const sideways = !zoom && event.shiftKey && pixels.x === 0
      const deltaX = sideways ? pixels.y : pixels.x
      const deltaY = sideways ? 0 : pixels.y
      if (!zoom && Math.abs(deltaX) > Math.abs(deltaY) && scrollsAside(event.target, deltaX, element)) return
      event.preventDefault()
      const box = element.getBoundingClientRect()
      moveTo(wheelCamera(now.current.camera, { deltaX, deltaY, zoom, at: { x: event.clientX - box.left, y: event.clientY - box.top } }))
    }
    element.addEventListener("wheel", wheeled, { passive: false })
    return () => element.removeEventListener("wheel", wheeled)
  }, [])
  const pointOf = (event: ReactPointerEvent<HTMLDivElement>): Point => {
    const box = event.currentTarget.getBoundingClientRect()
    return { x: event.clientX - box.left, y: event.clientY - box.top }
  }
  const settled = (one: "press" | "drag"): Moving => {
    const [a, b] = [...pointers.current.values()]
    if (a !== undefined && b !== undefined) return { kind: "pinch", camera: now.current.camera, a, b }
    if (a !== undefined) return { kind: one, from: a, camera: now.current.camera }
    return STILL
  }
  const pressed = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (pointers.current.size === 0) panned.current = false
    fromWords.current = selectsWords(event.pointerType) && onCardWords(event.target)
    if (event.button !== 0 || !onCanvas(event.target) || !canStartPan(event) || fromWords.current) return
    if (adds(event) && !onCard(event.target)) {
      const from = pointOf(event)
      pointers.current.set(event.pointerId, from)
      moving.current = { kind: "box", from }
      capture(event.currentTarget, event.pointerId)
      setBoxed({ from, to: from })
      return
    }
    pointers.current.set(event.pointerId, pointOf(event))
    moving.current = settled("press")
    if (moving.current.kind !== "pinch") return
    panned.current = true
    for (const pointer of pointers.current.keys()) capture(event.currentTarget, pointer)
  }
  const moved = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (!pointers.current.has(event.pointerId)) return
    const at = pointOf(event)
    pointers.current.set(event.pointerId, at)
    const held = moving.current
    if (held.kind === "box") return setBoxed({ from: held.from, to: at })
    const [a, b] = [...pointers.current.values()]
    if (held.kind === "pinch" && a !== undefined && b !== undefined) return moveTo(pinchCamera(held, a, b))
    if (held.kind === "press" && Math.hypot(at.x - held.from.x, at.y - held.from.y) >= CARRY_SLOP) {
      panned.current = true
      if (scrollsAcross(event, held.from, at)) {
        moving.current = STILL
        return
      }
      capture(event.currentTarget, event.pointerId)
      moving.current = { ...held, kind: "drag" }
    }
    const dragging = moving.current
    if (dragging.kind === "drag") moveTo({ ...dragging.camera, x: dragging.camera.x + at.x - dragging.from.x, y: dragging.camera.y + at.y - dragging.from.y })
  }
  const released = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (!pointers.current.delete(event.pointerId)) return
    const held = moving.current
    if (held.kind === "box") {
      const at = pointOf(event)
      setBoxed(null)
      moving.current = STILL
      if (Math.hypot(at.x - held.from.x, at.y - held.from.y) < CARRY_SLOP) return
      panned.current = true
      add(cardsMet(event.currentTarget, held.from, at))
      return
    }
    moving.current = settled("drag")
  }
  const stopFocused = (event: ReactFocusEvent<HTMLDivElement>): void => {
    const stop = event.target
    if (pointers.current.size > 0 || world.current === null || !(stop instanceof HTMLElement) || !world.current.contains(stop)) return
    if (!stop.hasAttribute("data-stop") && !stop.matches("[data-ask] :focus-visible")) return
    moveTo(broughtIn(scroll.box(stop, world.current), now.current.camera, now.current.open))
  }
  const cancelled = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (moving.current.kind !== "box") return released(event)
    pointers.current.delete(event.pointerId)
    moving.current = STILL
    setBoxed(null)
  }
  // A short touch drag can still generate mousedown (focus) and click. Keyboard clicks have no click count.
  const suppressAfterPan = (event: ReactMouseEvent<HTMLDivElement>): void => {
    if (!panned.current || event.detail === 0) return
    if (event.type === "click") panned.current = false
    event.preventDefault()
    event.stopPropagation()
  }
  const turned = useRef(commenting)
  turned.current = commenting
  const mayComment = offered.commentPages
  useEffect(() => {
    if (!mayComment) return
    const keyed = (event: KeyboardEvent): void => {
      if (event.key.toLowerCase() !== "n" || event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented || isEditable(event.target) || ownerOf(event.target) !== "page") return
      event.preventDefault()
      comment(!turned.current)
    }
    window.addEventListener("keydown", keyed)
    return () => window.removeEventListener("keydown", keyed)
  }, [comment, mayComment])
  const grounded = (event: ReactMouseEvent<HTMLDivElement>): void => {
    if (adds(event) || !onCanvas(event.target) || (event.target instanceof Element && event.target.closest("[data-card]") !== null)) return
    if (fromWords.current && wordsSelectedIn(event.currentTarget)) return
    if (commenting && mayComment && onGround(event.target, event.currentTarget)) {
      const bounds = event.currentTarget.getBoundingClientRect()
      const x = Math.round((event.clientX - bounds.left - camera.x) / camera.scale)
      const y = Math.round((event.clientY - bounds.top - camera.y) / camera.scale)
      comments.board.showPins(true)
      placePin({ kind: "board", x, y })
    }
    select(null)
  }
  const board = boardIn(live, offered)
  const marks = marksIn(live.data, tendy, new Set(board === null ? [] : board.regions.map((shown) => shown.region.id)))
  const { unseen, see } = useSeenMarks(stored, tendy, marks)
  const shown = useShown(visibility)
  const [measured, setMeasured] = useState<Measured>(NOTHING_MEASURED_YET)
  const lastCards = useRef<readonly Card[]>([])
  const lastPlaced = useRef("")
  const latest = useRef<Measured>(NOTHING_MEASURED_YET)
  const lastStrip = useRef<number | null>(null)
  useLayoutEffect(() => {
    const element = ground.current
    const content = world.current
    if (element === null || content === null) return
    const onCards = cardsOn(content)
    const cards = onCards.map((card) => ({ region: card.region, box: scroll.box(card.element, content) }))
    const flowing = cards.filter((_card, index) => onCards[index]!.element.closest("[data-placed], [data-diagram-room], [data-graph-room]") === null)
    const asks = [...content.querySelectorAll<HTMLElement>("[data-ask]")].flatMap((ask) => {
      const card = ask.closest<HTMLElement>("[data-card]")
      return ask.dataset.ask === undefined || card === null ? [] : [{ region: ask.dataset.ask, box: scroll.box(card, content) }]
    })
    const before = lastCards.current
    lastCards.current = flowing
    const placedNow = cards.filter((card) => !flowing.includes(card)).map((card) => card.region).join("\u0000")
    const placedBefore = lastPlaced.current
    lastPlaced.current = placedNow
    setViewed((was) => {
      if (was.pane.width === 0 || placedNow !== placedBefore) return was
      const shown = shownBy(was, talk)
      const still = keptStill(before, flowing, shown, was.pane, mobile ? measured.covered : null)
      if (still.x === shown.x && still.y === shown.y) return was
      return movedTo(was, still)
    })
    const cover = element.querySelector<HTMLElement>("[data-bubble], [data-board-dock]")
    const foot = [...element.querySelectorAll<HTMLElement>("[data-zoom], [data-tendy-press]")].map((one) => scroll.box(one, element))
    const head = [...element.querySelectorAll<HTMLElement>("[data-aim-strip]")].map((one) => scroll.box(one, element))
    const measuredPane = now.current.pane
    if (measuredPane.width > 0) {
      const tall = onPhone(measuredPane) ? head.reduce((sum, one) => sum + one.height, 0) : 0
      const before = lastStrip.current
      lastStrip.current = tall
      const grew = tall - (before ?? 0)
      if (grew > 0) setViewed((was) => (before === null && (was.moved !== null || was.kept !== null) ? was : movedTo(was, { ...shownBy(was, talk), y: shownBy(was, talk).y + grew })))
    }
    const selected = content.querySelector<HTMLElement>("[data-selected]")
    const next: Measured = { cards, held: heldOn(content).map((one) => scroll.box(one, content)), asks, covered: cover === null ? NO_BOX : scroll.box(cover, element), foot, head, selected: selected === null ? null : scroll.box(selected, content) }
    latest.current = next
    setMeasured((was) => (sameMeasured(was, next) ? was : next))
  })
  const [lit, setLit] = useState<string | null>(null)
  const [focused, setFocused] = useState<string | null>(null)
  const outlinedKey = JSON.stringify([...new Set([...unseen, lit, focused])].filter((region) => region !== null).sort())
  const outlined = useMemo(() => new Set<string>(JSON.parse(outlinedKey)), [outlinedKey])
  const changed = measured.cards.filter((card) => unseen.has(card.region))
  const covering = coversPane(bubble.keptIn(pane), pane)
  const opening = fitOf(extent, pane, talk).scale
  const looked = shown === "shown" && !covering ? changed.filter((card) => inView(onScreen(card.box, camera), pane, measured.covered, camera.scale, opening)).map((card) => [card.region, marks.get(card.region) ?? ""] as const) : []
  useSeenAfter(looked, see)
  const phone = onPhone(pane)
  const openIn = (seen: Box): Box => {
    const free = clearOf(seen, measured.foot, [])
    return phone ? clearOf(free, [], measured.head) : clearOf(free, measured.head, [])
  }
  const seen = openPartOf(pane, measured.covered)
  const free = clearOf(seen, measured.foot, [])
  const open = openIn(seen)
  now.current = { camera, extent, pane, open: covering ? { x: 0, y: 0, ...pane } : open, held: measured.held, talk }
  useLayoutEffect(() => {
    const content = world.current
    if (!docked || content === null) return
    const field = content.ownerDocument.activeElement
    if (!(field instanceof HTMLElement) || !content.contains(field) || !isEditable(field)) return
    const lifted = broughtIn(scroll.box(field, content), camera, { x: 0, y: 0, ...visible })
    if (lifted !== camera) setViewed((was) => ({ ...was, moved: lifted }))
  }, [docked, pane.height])
  const focusOn = (element: HTMLElement, region: string): void => {
    setFocused(region)
    element.addEventListener("blur", () => setFocused((was) => (was === region ? null : was)), { once: true })
  }
  const goTo = ({ region, element, box }: Target, from: Camera): void => {
    element.tabIndex = -1
    element.focus({ preventScroll: true })
    moveTo(broughtIn(box, from, open))
    focusOn(element, region)
  }
  const goToAsk = (ask: AskId, from: Camera): void => {
    const found = measured.asks.find((one) => one.region === ask)
    const element = world.current === null ? null : world.current.querySelector<HTMLElement>(`[data-ask="${ask}"]`) ?? world.current.querySelector<HTMLElement>("[data-asks]")
    const card = element === null ? null : element.closest<HTMLElement>("[data-card]")
    if (element === null) return
    const asker = live.data.asks.find((one) => one.id === ask)?.from
    if (!commenting && asker !== undefined) {
      const about = { kind: "ask", ask } as const
      const key = cardKeyOf(asker, about)
      if (card?.dataset.cardKey === key) select({ card: key, tendy: asker, about, inner: null })
    }
    element.tabIndex = -1
    element.focus({ preventScroll: true })
    const box = found?.box ?? (card === null || world.current === null ? null : scroll.box(card, world.current))
    if (box !== null) moveTo(broughtIn(box, from, open))
    if (card?.dataset.card !== undefined) focusOn(element, card.dataset.card)
  }
  const beside: CardsBeside = {
    nameOf: (region) => (measured.cards.some((card) => card.region === region) ? nameOn(board, region, named) : null),
    light: setLit,
    go: (region) => {
      const target = world.current === null ? null : cardTarget(world.current, region, measured)
      if (target !== null) goTo(target, camera)
    },
    goAsk: (ask) => goToAsk(ask, camera),
  }
  const wished = useSyncExternalStore(shows.watch, () => shows.wanted(tendy))
  useLayoutEffect(() => {
    if (wished === null || pane.width === 0 || !sameMeasured(measured, latest.current)) return
    if (wished.kind === "zoom" || wished.kind === "fit") {
      shows.drop(tendy)
      return moveTo(wished.kind === "fit" ? fitOf(extent, pane, talk) : scaledAbout(camera, zoomed(wished.percent / 100), { x: open.x, y: open.y }))
    }
    if (wished.kind === "question") {
      if (askIn(live, wished.ask) === null) return shows.drop(tendy)
      if (covering) return bubble.keep({ ...bubble.keptIn(pane), open: false })
      if (!measured.asks.some((one) => one.region === wished.ask)) {
        if (!world.current?.querySelector("[data-asks], [data-ask]")) shows.drop(tendy)
        return
      }
      shows.drop(tendy)
      const from = camera.scale < readableFloor(opening) ? scaledAbout(camera, opening, centreOf(pane)) : camera
      return goToAsk(wished.ask, from)
    }
    const target = world.current === null ? null : targetIn(world.current, wished, measured, scroll)
    if (target === null) return
    const from = camera.scale < readableFloor(opening) ? scaledAbout(camera, opening, centreOf(pane)) : camera
    const smaller = smallerOf(bubble.keptIn(pane), pane)
    if (smaller !== null && (covering || crowdedBy(target.box, from.scale, open, openIn(openPartOf(pane, NO_BOX))))) return bubble.keep(smaller)
    shows.drop(tendy)
    goTo(target, from)
  }, [wished, measured, covering, pane.width])
  const { ask } = usePresses()
  const view = (asked: BoardView): void => askView(shows, ask, { tendy, view: asked })
  const [layer, setLayer] = useState<HTMLDivElement | null>(null)
  const [placedLayer, setPlacedLayer] = useState<HTMLDivElement | null>(null)
  const [launcher, setLauncher] = useState<HTMLDivElement | null>(null)
  const [strip, setStrip] = useState<HTMLDivElement | null>(null)
  const [sheet, setSheet] = useState<HTMLDivElement | null>(null)
  const commentsSeen = useMemo(() => stashes(COMMENTS_SEEN_KEY), [stashes])
  const comments = useBoardComments(commentsSeen)
  const [asked, setAsked] = useState<HTMLElement | null>(null)
  const [listed, setListed] = useState(false)
  const [showResolved, setShowResolved] = useState(false)
  const [, setStripTall] = useState(0)
  useLayoutEffect(() => {
    if (strip === null) return
    const read = (): void => setStripTall(scroll.box(strip, strip).height)
    read()
    return scroll.resized(strip, read)
  }, [strip, scroll])
  const barAt = (card: HTMLElement, bar: Size, moved: Point): Box | null => {
    if (covering || world.current === null) return null
    const box = scroll.box(card, world.current)
    const shown = onScreen({ ...box, x: box.x + moved.x, y: box.y + moved.y }, camera)
    if (whollyOut(shown, seen)) return null
    const placed = barBeside(ringAround(shown, camera.scale), bar, open, measured.cards.map((one) => onScreen(one.box, camera)), BAR_GAP_PX)
    return { x: placed.left, y: placed.top, ...bar }
  }
  const brought = useRef<{ readonly asked: HTMLElement | null; readonly top: number }>({ asked: null, top: 0 })
  const composingOnly = bubble.keptIn(pane).open && !aboveSmallest(bubble.keptIn(pane))
  useLayoutEffect(() => {
    if (asked === null || covering || world.current === null) return
    const placed = scroll.box(asked, world.current)
    const shown = onScreen(placed, camera)
    if (phone && composingOnly && open.height < LEAST_TALL_TOUCH && sameMeasured(measured, latest.current)) {
      bubble.keep({ ...bubble.keptIn(pane), open: false })
      return
    }
    makeRoom(shown)
    const next = broughtIn(placed, camera, open)
    const moves = next.x !== camera.x || next.y !== camera.y
    const lineCameOver = brought.current.asked === asked && brought.current.top !== open.y && shown.y < open.y
    if (!moves || (shown.height > open.height && !whollyOut(shown, open) && !lineCameOver)) return
    brought.current = { asked, top: open.y }
    moveTo(next)
  }, [asked, composingOnly, open.y, open.height, camera.x, camera.y, camera.scale])
  const makeRoom = (needed: Size): void => {
    if (phone && aboveSmallest(bubble.keptIn(pane)) && !covering && needed.height > open.height - 2 * MARGIN_PX) bubble.keep(smallestOf(bubble.keptIn(pane), pane))
  }
  const seat: CanvasSeat = {
    layer,
    room: roomOf(pane, talk),
    placed: placedLayer,
    placeOf: (owner, card) => {
      const kept = tendyIn(live.data, owner)?.board.places.find((one) => samePlaced(one.card, card))
      return kept === undefined ? null : { x: kept.x, y: kept.y }
    },
    at: (card) => {
      const box = world.current === null ? NO_BOX : scroll.box(card, world.current)
      return { x: box.x, y: box.y }
    },
    strip: phone && !covering ? strip : null,
    sheet: phone ? sheet : null,
    scale: camera.scale,
    barOf: (card, bar, moved) => {
      const placed = barAt(card, bar, moved)
      return placed === null ? null : { left: placed.x, top: placed.y }
    },
    besideOf: (drawing, at, pin, box, bar, about) => {
      if (covering || world.current === null) return null
      const card = drawing.closest<HTMLElement>("[data-card]") ?? drawing
      const shown = onScreen(scroll.box(drawing, world.current), camera)
      const seenPin = pin * camera.scale
      const anchor = { left: shown.x + at.left * camera.scale - open.x, top: shown.y + at.top * camera.scale - open.y }
      if (whollyOut({ x: open.x + anchor.left, y: open.y + anchor.top - seenPin, width: seenPin, height: seenPin }, open)) return null
      const barred = bar === null ? null : barAt(card, bar, NOT_MOVED)
      const kept = barred === null ? [] : [{ ...barred, x: barred.x - open.x, y: barred.y - open.y }]
      const words = about === null ? null : { x: shown.x + about.x * camera.scale - open.x, y: shown.y + about.y * camera.scale - open.y, width: about.width * camera.scale, height: about.height * camera.scale }
      const tallest = Math.max(0, open.height - 2 * MARGIN_PX)
      const maxWidth = Math.max(0, open.width - 2 * MARGIN_PX)
      const sized = { width: box.width, height: Math.min(box.height, tallest) }
      const free = freeBeside(anchor, seenPin, sized, open, kept, words)
      if (free !== null || barred === null) {
        const placed = free ?? placeBeside(anchor, seenPin, sized, open, kept, words)
        return { left: open.x + placed.left, top: open.y + placed.top, maxWidth, maxHeight: tallest }
      }
      const rowFoot = Math.max(0, barred.y + barred.height - open.y)
      const pinFoot = Math.max(rowFoot, anchor.top)
      const bands = [
        { top: rowFoot, height: anchor.top - seenPin - rowFoot },
        { top: pinFoot, height: open.height - pinFoot },
      ]
      const band = bands.reduce((most, one) => (one.height > most.height ? one : most))
      const lower = Math.max(0, band.height - 2 * MARGIN_PX)
      const placed = placeBeside({ left: anchor.left, top: anchor.top - band.top }, seenPin, { width: box.width, height: Math.min(box.height, lower) }, { width: open.width, height: Math.max(0, band.height) }, [], null)
      return { left: open.x + placed.left, top: open.y + band.top + placed.top, maxWidth, maxHeight: lower }
    },
    composerOf: (card, bar, composer, beside) => {
      const barred = barAt(card, bar, NOT_MOVED)
      if (barred === null || world.current === null) return null
      const shown = onScreen(scroll.box(card, world.current), camera)
      const under = beside === null ? null : onScreen(scroll.box(beside, world.current), camera)
      const from = under === null ? shown.y : under.y + under.height
      const maxWidth = Math.max(0, open.width - 2 * MARGIN_PX)
      const placed = placeClear({ ...shown, x: shown.x - open.x, y: shown.y - open.y }, { ...barred, x: barred.x - open.x, y: barred.y - open.y }, { width: Math.min(composer.width, maxWidth), height: composer.height }, open, from - open.y)
      return { left: open.x + placed.left, top: open.y + placed.top, maxWidth }
    },
    bring: (card) => {
      if (world.current !== null) moveTo(broughtIn(scroll.box(card, world.current), camera, open))
    },
    roomFor: (card, bar) => {
      if (covering || world.current === null) return
      const box = scroll.box(card, world.current)
      const ring = { x: box.x - RING_OUT_PX, y: box.y - RING_OUT_PX, width: box.width + 2 * RING_OUT_PX, height: box.height + 2 * RING_OUT_PX }
      const held = ring.width * camera.scale <= open.width && ring.height * camera.scale <= open.height
      const shown = held ? broughtIn(ring, camera, open) : camera
      const lift = liftForBar(ringAround(onScreen(box, shown), shown.scale), bar, open, measured.cards.map((one) => onScreen(one.box, shown)), BAR_GAP_PX)
      if (shown !== camera || lift > 0) moveTo({ ...shown, y: shown.y + lift })
    },
    zoomDrawing: (drawing, size) => {
      if (size === "fit") return moveTo(fitOf(extent, pane, talk))
      if (world.current === null) return
      const box = scroll.box(drawing, world.current)
      const scale = zoomed(size)
      moveTo({ x: open.x + open.width / 2 - (box.x + box.width / 2) * scale, y: open.y + EDGE_PX - box.y * scale, scale })
    },
    bringBeside: (element, right) => {
      if (world.current === null) return
      const box = scroll.box(element, world.current)
      moveTo(broughtIn({ ...box, width: box.width + right / camera.scale }, camera, open))
    },
    bringAbove: (element, below) => {
      if (world.current !== null) moveTo(broughtIn(scroll.box(element, world.current), camera, { ...open, height: Math.max(0, open.height - below) }))
    },
    makeRoom,
    ask: (drawing) => {
      if (phone) setAsked(drawing)
      return () => setAsked(null)
    },
    land: () => ground.current?.focus({ preventScroll: true }),
    stay: () => setViewed((was) => movedTo(was, shownBy(was, now.current.talk))),
  }
  const { drafting, threads } = useCommenting()
  const mine = [tendy, ...helpersOf(live.data, tendy)]
  const boardDrafts = drafting.book.drafts.filter((draft) => mine.includes(draft.tendy))
  const boardThreads = threads.filter((thread) => mine.includes(thread.tendy))
  const panelLayout: Layout | null = !listed || covering ? null : panelLayoutOf(full, talk)
  const showPins = comments.board.showPins
  useEffect(() => {
    if (commenting) showPins(true)
  }, [commenting, showPins])
  const barred = !covering && panelLayout === null && (commenting || boardDrafts.length > 0 || boardThreads.length > 0)
  const listing = panelLayout !== null
  const boardKept = comments.board
  const commentsShown = useMemo(() => ({ ...boardKept, listed: listing }), [boardKept, listing])
  const hold = boardKept.hold
  useEffect(() => {
    if (!listing) hold(null)
  }, [listing, hold])
  const pinOf = (key: string): HTMLElement | null => world.current?.querySelector<HTMLElement>(`[data-comment-pin="${CSS.escape(key)}"]`) ?? null
  const bringPin = (key: string): void => {
    const pin = pinOf(key)
    if (pin !== null) seat.bring(pin)
  }
  const mode = !mayComment && !barred ? null : (
    <>
      {mayComment ? <CommentMode on={commenting} onTurn={comment} /> : null}
      {barred ? <div ref={setLauncher} className="contents" /> : null}
    </>
  )
  const dots = DOT_PX * camera.scale
  const column = columnOf(pane, talk(pane))
  const leastTall = phone ? LEAST_TALL_TOUCH : LEAST_TALL
  const canvas = (
    <div
      ref={ground}
      data-conversation=""
      data-commenting={commenting ? "" : undefined}
      tabIndex={-1}
      style={{ height: room === null ? undefined : Math.max(leastTall, room), backgroundSize: `${dots}px ${dots}px`, backgroundPosition: `${camera.x}px ${camera.y}px` }}
      className={cx(
        "relative min-w-0 flex-none touch-none overflow-clip outline-none has-[[data-placed]]:bg-[radial-gradient(var(--color-line)_1px,transparent_1px)] touch:bg-none select-none",
        commenting && "cursor-crosshair [&_[data-card]]:cursor-crosshair",
        room === null && "h-[min(calc(var(--screen-height,100dvh)-220px),880px)]",
      )}
      onPointerDownCapture={(event) => {
        if (event.pointerType === "touch") pressed(event)
      }}
      onPointerDown={(event) => {
        if (event.pointerType !== "touch") pressed(event)
      }}
      onPointerMoveCapture={moved}
      onPointerUpCapture={released}
      onPointerCancelCapture={cancelled}
      onLostPointerCapture={(event) => {
        if (event.target === event.currentTarget) cancelled(event)
      }}
      onMouseDownCapture={suppressAfterPan}
      onClickCapture={suppressAfterPan}
      onClick={grounded}
      onFocus={stopFocused}
    >
      <div ref={world} data-board-column="" style={{ transform: cameraTransformOf(camera), width: column }} className="absolute top-0 left-0 flex origin-top-left flex-col gap-3 [&>:where(:not([data-placed-layer]))>*]:max-w-reading [&>*>[data-tendies-more]]:order-1 [&>*>*:has([data-wide])]:max-w-none">
        <HoldsContext.Provider value={holds}>
          <OutlinedContext.Provider value={outlined}>
            <CanvasSeatContext.Provider value={seat}>
              <BoardCommentsContext.Provider value={commentsShown}>
                <ResolvedShownContext.Provider value={showResolved}>
                  <NumbersContext.Provider value={numbersOf(boardDrafts, boardThreads)}>
                    <Bare held={held} placed={placedLayer} />
                    {mayComment && boardKept.pins ? <GroundComments tendy={tendy} drafts={boardDrafts} threads={boardThreads} placing={placing} onClose={() => placePin(null)} /> : null}
                  </NumbersContext.Provider>
                </ResolvedShownContext.Provider>
              </BoardCommentsContext.Provider>
            </CanvasSeatContext.Provider>
          </OutlinedContext.Provider>
        </HoldsContext.Provider>
        <div ref={setPlacedLayer} data-placed-layer="" className="absolute inset-x-0 top-0" />
      </div>
      <div ref={setLayer} data-canvas-layer="" className="pointer-events-none absolute inset-0 z-[1]" />
      {covering || !phone ? null : (
        <div ref={setStrip} data-aim-strip="" data-canvas-send={asked === null ? undefined : ""} className="pointer-events-none absolute z-[1] flex max-w-reading flex-col gap-1 [&>*]:pointer-events-auto" style={{ left: free.x + CANVAS_IN_PX, top: free.y + EDGE_PX, width: Math.max(0, free.width - 2 * CANVAS_IN_PX) }} />
      )}
      {docked ? <div data-board-dock="" aria-hidden="true" style={{ height: PHONE_DOCK_PX }} className="absolute inset-x-0 bottom-0 z-[1] border-t border-line bg-paper" /> : null}
      {covering ? null : <Zoom camera={camera} onView={view} pane={pane} mode={mode} compact={barred && pane.width < ZOOM_WORDED_PX} />}
      <Compass
        changed={covering ? [] : compassOf(changed, camera, pane, measured.covered, open)}
        asked={covering ? [] : compassOf(measured.asks, camera, pane, measured.covered, open)}
        askerOf={(ask) => askIn(live, ask)?.who.name ?? ""}
        open={open}
        pane={pane}
        covers={[...(measured.selected === null ? [] : [ringAround(onScreen(measured.selected, camera), camera.scale)]), ...measured.cards.map((card) => onScreen(card.box, camera))]}
        onGo={(box) => moveTo(broughtIn(box, camera, open))}
      />
      <CardsContext.Provider value={covering ? null : beside}><Corner tendy={tendy} pane={pane} bubble={bubble} /></CardsContext.Provider>
      {boxed === null ? null : <PickingBox box={boxBetween(boxed.from, boxed.to)} />}
      <div ref={setSheet} data-canvas-sheet="" className="pointer-events-none absolute inset-0 z-[3]" />
    </div>
  )
  return (
    <div ref={setFrame} data-comment-board="" className="grid min-w-0 flex-none grid-cols-[minmax(0,1fr)_auto] has-[[data-comment-panel=dock][data-comment-side=left]]:grid-cols-[auto_minmax(0,1fr)]">
      {canvas}
      <CommentsHere.Provider value={{
        board: commentsShown,
        drafts: boardDrafts,
        threads: boardThreads,
        entries: comments.entries,
        launcher: barred ? launcher : null,
        width: pane.width,
        sheet,
        layout: panelLayout,
        showResolved,
        onShowResolved: setShowResolved,
        onBring: bringPin,
        onList: setListed,
      }}>
        {panePart}
      </CommentsHere.Provider>
    </div>
  )
}

function Laid(parts: BoardParts) {
  const bubble = useBubble(parts.tendy)
  return <Canvas {...parts} bubble={bubble} />
}

export const DrawnConversation = drawn(Conversation, ({ props, held, kept }) => {
  const live = useLive()
  const cards = props.children.filter((child) => placedIn(child)?.part !== Comments.name)
  const pane = kept(props.children, Comments)[0] ?? kept([COMMENTS_ON_OLDER_BOARDS], Comments)[0]
  return <Laid key={live.here} tendy={live.here} held={held(cards) ?? <Nothing />} panePart={pane?.drawn} />
})

function PickingBox({ box }: { readonly box: Box }) {
  return <div data-picking-box="" className="pointer-events-none absolute z-[2] rounded-press border border-ink bg-ink/5" style={{ left: box.x, top: box.y, width: box.width, height: box.height }} />
}

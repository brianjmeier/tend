import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react"

import { Conversation } from "../../../../../../packages/kit/src/parts/conversation/conversation"
import type { TendyId } from "../../../../../../packages/protocol/src/index"
import { cx, Icon } from "../../../kit/icons"
import type { Size } from "../../../kit/measure"
import { IconButton, pressClass } from "../../../kit/primitives"
import { useTimers } from "../../../kit/timers"
import { writeKept } from "../../../composer/stash"
import { useScroll } from "../../../transcript/scroll"
import { useWindowPorts } from "../../window"
import type { Place } from "../../../shell/tabs"
import { standingIn, tendyIn, useLive, whoIn } from "../../live"
import { faceOf } from "../../../../../../packages/view/src/index"
import { Sprite } from "../../../face/sprite"
import { useSeats, type Seat } from "../../seats"
import { drawn, Nothing } from "../drawing"
import { EmptyPlace } from "../empty/empty"
import { cameraKey, cameraOf, cameraTransformOf, centreOf, firstCamera, fitCamera, keptOf, measuredKept, readCamera, pinchCamera, scaledAbout, wheelCamera, wheelPixels, type Camera, type Kept, type Point } from "./camera"

export const BESIDE_NARROWEST = 720

const LEAST_TALL = 420

const UNDER = 40

const PANEL_WIDE = 310

const PANEL_INSET = 16

const DOT_PX = 18

const BARE = "Nothing is drawn on this board yet."

const NOTHING_MEASURED: Size = { width: 0, height: 0 }

const KEPT_AFTER_MS = 300

const CAPTURED_PAST_PX = 4

const NOT_PANNED = "button, a, input, textarea, select, label, summary, iframe, [contenteditable]"

const pannedFrom = (target: EventTarget | null): boolean => !(target instanceof Element) || target.closest(NOT_PANNED) === null

const sameSize = (one: Size, other: Size): boolean => one.width === other.width && one.height === other.height

type Viewed = { readonly pane: Size; readonly extent: Size; readonly kept: Kept | null; readonly moved: boolean }

type Moving = { readonly kind: "still" } | { readonly kind: "press" | "drag"; readonly from: Point; readonly camera: Camera } | { readonly kind: "pinch"; readonly camera: Camera; readonly a: Point; readonly b: Point }

const STILL: Moving = { kind: "still" }

const capture = (element: HTMLElement, pointer: number): void => {
  if (typeof element.setPointerCapture === "function") element.setPointerCapture(pointer)
}

function Bare({ held }: { readonly held: ReactNode }) {
  const drawnOn = useRef<HTMLDivElement | null>(null)
  const [bare, setBare] = useState(false)
  useLayoutEffect(() => {
    const element = drawnOn.current
    if (element === null) return
    const read = (): void => setBare(element.childElementCount === 0)
    read()
    const watching = new MutationObserver(read)
    watching.observe(element, { childList: true })
    return () => watching.disconnect()
  }, [])
  return (
    <>
      <div ref={drawnOn} className="contents">
        {held}
      </div>
      {bare ? <EmptyPlace title={BARE} says={null} /> : null}
    </>
  )
}

function Corner({ camera, onCamera, pane, extent }: { readonly camera: Camera; readonly onCamera: (camera: Camera) => void; readonly pane: Size; readonly extent: Size }) {
  const stepped = (power: number): void => onCamera(wheelCamera(camera, { deltaX: 0, deltaY: -100 * power, zoom: true, at: centreOf(pane) }))
  return (
    <div className="absolute bottom-3 left-3 z-[1] flex items-center gap-0.5 rounded-press border border-line bg-paper p-0.5 shadow-card">
      <IconButton name="minus" label="Zoom out" size={14} box={24} className="" onClick={() => stepped(-1)} />
      <button type="button" aria-label="Back to 100 %" title="Back to 100 %" className={cx(pressClass("quiet"), "tabular-nums")} onClick={() => onCamera(scaledAbout(camera, 1, centreOf(pane)))}>
        {`${Math.round(camera.scale * 100)} %`}
      </button>
      <IconButton name="plus" label="Zoom in" size={14} box={24} className="" onClick={() => stepped(1)} />
      <button type="button" aria-label="Fit everything on the canvas in view" title="Fit everything on the canvas in view" className={pressClass("quiet")} onClick={() => onCamera(fitCamera(extent, pane))}>
        <Icon name="fit" size={14} />
        Fit
      </button>
    </div>
  )
}

function useKeeping(place: Place, kept: Kept | null): void {
  const timers = useTimers()
  const written = useRef(kept)
  const pending = useRef<Kept | null>(null)
  useEffect(() => {
    if (kept === null || kept === written.current) return
    pending.current = kept
    const timer = timers.setTimeout(() => {
      writeKept(place, kept)
      written.current = kept
      pending.current = null
    }, KEPT_AFTER_MS)
    return () => timers.clearTimeout(timer)
  }, [kept, place, timers])
  useEffect(
    () => () => {
      if (pending.current !== null) writeKept(place, pending.current)
    },
    [place],
  )
}

function Canvas({ tendy, held, over }: { readonly tendy: TendyId; readonly held: ReactNode; readonly over: (pane: Size) => ReactNode }) {
  const scroll = useScroll()
  const ground = useRef<HTMLDivElement | null>(null)
  const world = useRef<HTMLDivElement | null>(null)
  const { stashes } = useWindowPorts()
  const place = useMemo(() => stashes(cameraKey(tendy)), [stashes, tendy])
  const [{ pane, extent, kept }, setViewed] = useState<Viewed>(() => ({ pane: NOTHING_MEASURED, extent: NOTHING_MEASURED, kept: readCamera(place), moved: false }))
  useKeeping(place, kept)
  const [room, setRoom] = useState<number | null>(null)
  const camera = kept === null ? firstCamera(extent, pane) : cameraOf(kept, extent, pane)
  const now = useRef({ camera, extent, pane })
  now.current = { camera, extent, pane }
  const moving = useRef<Moving>(STILL)
  const pointers = useRef(new Map<number, Point>())
  const panned = useRef(false)
  const onCanvas = (target: EventTarget | null): boolean => target === ground.current || (target instanceof Node && world.current !== null && world.current.contains(target))
  const moveTo = (next: Camera): void => setViewed((was) => ({ ...was, kept: keptOf(next, now.current.extent, now.current.pane), moved: true }))
  useLayoutEffect(() => {
    const element = ground.current
    const content = world.current
    if (element === null || content === null) return
    const read = (): void => {
      const size = scroll.size(element)
      const measured = scroll.place(content)
      setViewed((was) => (sameSize(was.pane, size) && sameSize(was.extent, measured) ? was : { ...was, pane: size, extent: measured, kept: measuredKept(was.kept, was.moved, was.extent, measured, size) }))
    }
    read()
    const around = element.parentElement
    const stops = [scroll.resized(element, read), scroll.resized(content, read), around === null ? () => {} : scroll.resized(around, read), scroll.under(element, setRoom)]
    return () => stops.forEach((stop) => stop())
  }, [scroll])
  useLayoutEffect(() => {
    const element = ground.current
    if (element === null) return
    const wheeled = (event: WheelEvent): void => {
      if (!onCanvas(event.target)) return
      event.preventDefault()
      const box = element.getBoundingClientRect()
      const pixels = wheelPixels(event, now.current.pane.height)
      const sideways = !event.ctrlKey && !event.metaKey && event.shiftKey && pixels.x === 0
      moveTo(wheelCamera(now.current.camera, { deltaX: sideways ? pixels.y : pixels.x, deltaY: sideways ? 0 : pixels.y, zoom: event.ctrlKey || event.metaKey, at: { x: event.clientX - box.left, y: event.clientY - box.top } }))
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
    panned.current = false
    if (event.button !== 0 || !onCanvas(event.target) || !pannedFrom(event.target)) return
    pointers.current.set(event.pointerId, pointOf(event))
    moving.current = settled("press")
    if (moving.current.kind !== "pinch") return
    panned.current = true
    capture(event.currentTarget, event.pointerId)
  }
  const moved = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (!pointers.current.has(event.pointerId)) return
    const at = pointOf(event)
    pointers.current.set(event.pointerId, at)
    const held = moving.current
    const [a, b] = [...pointers.current.values()]
    if (held.kind === "pinch" && a !== undefined && b !== undefined) return moveTo(pinchCamera(held, a, b))
    if (held.kind === "press" && Math.hypot(at.x - held.from.x, at.y - held.from.y) >= CAPTURED_PAST_PX) {
      capture(event.currentTarget, event.pointerId)
      panned.current = true
      moving.current = { ...held, kind: "drag" }
    }
    const dragging = moving.current
    if (dragging.kind === "drag") moveTo({ ...dragging.camera, x: dragging.camera.x + at.x - dragging.from.x, y: dragging.camera.y + at.y - dragging.from.y })
  }
  const released = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (!pointers.current.delete(event.pointerId)) return
    moving.current = settled("drag")
  }
  const clicked = (event: ReactMouseEvent<HTMLDivElement>): void => {
    if (!panned.current) return
    panned.current = false
    event.preventDefault()
    event.stopPropagation()
  }
  const dots = DOT_PX * camera.scale
  return (
    <div
      ref={ground}
      data-conversation=""
      style={{ height: room === null ? undefined : Math.max(LEAST_TALL, room - UNDER), backgroundSize: `${dots}px ${dots}px`, backgroundPosition: `${camera.x}px ${camera.y}px` }}
      className={cx(
        "relative min-w-0 flex-none touch-none overflow-clip bg-[radial-gradient(var(--color-line)_1px,transparent_1px)] select-none",
        room === null && "h-[min(calc(var(--screen-height,100dvh)-220px),880px)]",
      )}
      onPointerDown={pressed}
      onPointerMove={moved}
      onPointerUp={released}
      onPointerCancel={released}
      onLostPointerCapture={released}
      onClickCapture={clicked}
    >
      <div ref={world} data-board-column="" style={{ transform: cameraTransformOf(camera) }} className="absolute top-0 left-0 flex w-max max-w-[720px] origin-top-left flex-col gap-3">
        <Bare held={held} />
      </div>
      <Corner camera={camera} onCamera={moveTo} pane={pane} extent={extent} />
      {over(pane)}
    </div>
  )
}

function Standing({ tendy }: { readonly tendy: TendyId }) {
  const live = useLive()
  const planted = tendyIn(live.data, tendy)
  const who = whoIn(live.data, tendy)
  const stands = standingIn(live, tendy)
  if (planted === null || who === null || stands === null) return null
  const standing = stands.standing !== ""
  return (
    <div data-standing="" className="flex min-w-0 flex-none items-center gap-2 border-b border-line pb-2 text-meta text-muted">
      <Sprite palette={who.palette} size="small" pose={faceOf(planted.state).pose} ahead={null} />
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
        {standing ? (
          <span data-stands="" className="min-w-0 [overflow-wrap:anywhere]">
            {stands.standing}
          </span>
        ) : null}
        <span data-state-words="" className={cx("min-w-0 [overflow-wrap:anywhere]", standing && "text-faint")}>
          {stands.state}
        </span>
      </span>
    </div>
  )
}

function Floating({ name, tendy, talk }: { readonly name: string; readonly tendy: TendyId; readonly talk: Seat }) {
  const { drawn: drawnBeside } = useSeats().beside
  const column = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => drawnBeside(tendy, () => column.current?.querySelector<HTMLElement>("textarea")?.focus()), [drawnBeside, tendy])
  return (
    <aside ref={column} aria-label={name} data-talk-column={tendy} style={{ width: PANEL_WIDE, top: PANEL_INSET, right: PANEL_INSET, bottom: PANEL_INSET }} className="absolute z-[2] flex min-h-0 min-w-0 flex-col gap-2 overflow-hidden rounded-card border border-line-strong bg-paper px-3 py-2.5 shadow-pop select-text">
      <Standing tendy={tendy} />
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{talk(tendy)}</div>
    </aside>
  )
}

function Laid({ name, tendy, held }: { readonly name: string; readonly tendy: TendyId; readonly held: ReactNode }) {
  const { talk } = useSeats().beside
  return <Canvas key={tendy} tendy={tendy} held={held} over={(pane) => (talk !== null && pane.width >= BESIDE_NARROWEST ? <Floating name={name} tendy={tendy} talk={talk} /> : null)} />
}

export const DrawnConversation = drawn(Conversation, ({ props, held }) => {
  const live = useLive()
  return <Laid name={props.name} tendy={live.here} held={held(props.children) ?? <Nothing />} />
})

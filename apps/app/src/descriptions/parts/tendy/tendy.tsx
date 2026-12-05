import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react"

import { Tendy } from "../../../../../../packages/kit/src/parts/tendy/tendy"
import type { TendyId } from "../../../../../../packages/protocol/src/index"
import { faceOf, shownNameOf } from "../../../../../../packages/view/src/index"
import { GlyphPress, withKey } from "../../../composer/glyph-press"
import { printedFor } from "../../../shell/keys"
import { Sprite } from "../../../face/sprite"
import { cx } from "../../../kit/icons"
import type { Size } from "../../../kit/measure"
import { capture } from "../../../kit/pointer"
import { FOCUS_RING } from "../../../kit/primitives"
import { Tip } from "../../../kit/tip"
import { readKept, writeKept, type Stashes } from "../../../composer/stash"
import { escStops } from "../../../conversation/stop"
import { useScroll } from "../../../transcript/scroll"
import { standingIn, tendyIn, Unread, useLive, waitsOnYou, whoIn } from "../../live"
import { useSeats } from "../../seats"
import { useWindowPorts } from "../../window"
import { drawn } from "../drawing"
import { useKeeping } from "../keeping"
import { useCanvasSeat } from "../../selection"
import { bubbleKey, bubbleStyleOf, CLOSED, draggedTo, firstBubbleIn, GAP_PX, grippedAt, INSET_PX, keptBubbleOf, onPhone, readingOf, shownIn, stepOf, type Grip, type Gripped, type Kept } from "./sizes"

const NOTHING_MEASURED: Size = { width: 0, height: 0 }

const NOT_HERE = { words: "The garden in view is not here." }

type Dragging = { readonly grip: Grip; readonly x: number; readonly y: number; readonly was: Kept; readonly gripped: Gripped }

const GRIPS: Readonly<Record<Grip, string>> = {
  corner: "absolute top-0 left-0 z-[1] size-3 cursor-nwse-resize touch-none",
  top: "absolute inset-x-3 top-0 h-2.5 cursor-ns-resize touch-none",
  side: "absolute inset-y-3 left-0 w-1.5 cursor-ew-resize touch-none",
}

const WIDE_GRIPS: readonly Grip[] = ["corner", "top", "side"]

const PHONE_GRIPS: readonly Grip[] = ["top"]

export type Bubble = { readonly unkept: boolean; readonly keptIn: (pane: Size) => Kept; readonly show: (kept: Kept) => void; readonly keep: (kept: Kept) => void }

export const openBubble = (stashes: Stashes, tendy: TendyId): void => {
  const place = stashes(bubbleKey(tendy))
  writeKept(place, readingOf(keptBubbleOf(readKept(place)) ?? CLOSED))
}

export const useBubble = (tendy: TendyId): Bubble => {
  const { stashes } = useWindowPorts()
  const place = useMemo(() => stashes(bubbleKey(tendy)), [stashes, tendy])
  const [held, setHeld] = useState<Kept | null>(() => keptBubbleOf(readKept(place)))
  const [shown, setShown] = useState<Kept | null>(null)
  useKeeping(place, held)
  const keep = useCallback((next: Kept): void => {
    setShown(null)
    setHeld(next)
  }, [])
  const keptIn = useCallback((pane: Size): Kept => shown ?? held ?? firstBubbleIn(pane), [shown, held])
  return { unkept: held === null, keptIn, show: setShown, keep }
}

function Standing({ tendy }: { readonly tendy: TendyId }) {
  const stands = standingIn(useLive(), tendy)
  if (stands === null) return null
  const standing = stands.standing !== ""
  return (
    <div data-standing="" className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 text-meta text-muted">
      {standing ? (
        <span data-stands="" className="min-w-0 [overflow-wrap:anywhere]">
          {stands.standing}
        </span>
      ) : null}
      <span data-state-words="" className={cx("min-w-0 [overflow-wrap:anywhere]", standing && "text-faint")}>
        {stands.state}
      </span>
    </div>
  )
}

export function Corner({ tendy, pane, bubble: { keptIn, show, keep } }: { readonly tendy: TendyId; readonly pane: Size; readonly bubble: Bubble }) {
  const kept = keptIn(pane)
  const live = useLive()
  const { beside } = useSeats()
  const { granted, stops } = useWindowPorts()
  const scroll = useScroll()
  const { talk, drawn: drawnBeside } = beside
  const latest = useRef(kept)
  latest.current = kept
  const press = useRef<HTMLButtonElement | null>(null)
  const drawnBubble = useRef<HTMLDivElement | null>(null)
  const wantsField = useRef(false)
  const dragging = useRef<Dragging | null>(null)
  const open = kept.open
  const talks = talk !== null
  useLayoutEffect(() => {
    if (!talks) return
    const opening = (): void => {
      wantsField.current = true
      keep({ ...latest.current, open: true })
    }
    const folding = (): void => {
      keep({ ...latest.current, open: false })
      press.current?.focus()
    }
    return drawnBeside(tendy, { open: opening, fold: open ? folding : null })
  }, [drawnBeside, tendy, open, talks, keep])
  useEffect(() => {
    if (!open || !wantsField.current) return
    wantsField.current = false
    drawnBubble.current?.querySelector<HTMLElement>("textarea")?.focus()
  }, [open])
  const pressing = useSyncExternalStore(stops.watch, () => stops.now(tendy))
  const escapeStops = escStops(granted.offered.stopTurns, live.data, tendy, pressing)
  const planted = tendyIn(live.data, tendy)
  const who = whoIn(live.data, tendy)
  if (talk === null) return null
  if (planted === null || who === null)
    return (
      <div data-tendy-corner="" className="pointer-events-none absolute inset-0 z-[2]">
        <div className="absolute" style={{ right: INSET_PX, bottom: INSET_PX }}>
          <Unread missing={NOT_HERE} />
        </div>
      </div>
    )
  const fold = (): void => {
    keep({ ...kept, open: false })
    press.current?.focus()
  }
  const toggle = (): void => {
    if (kept.open) return fold()
    wantsField.current = true
    keep({ ...kept, open: true })
  }
  const escaped = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== "Escape" || event.defaultPrevented) return
    event.preventDefault()
    fold()
  }
  const draggedBy = (held: Dragging, event: ReactPointerEvent<HTMLElement>): Kept => draggedTo(held.gripped, pane, { x: event.clientX - held.x, y: event.clientY - held.y }, held.grip)
  const letGo = (): void => {
    const held = dragging.current
    dragging.current = null
    if (held !== null) keep(held.was)
  }
  const grippedOf = (from: Kept): Gripped => {
    const shown = drawnBubble.current
    if (shown === null) return { from, least: 0 }
    const transcript = shown.querySelector<HTMLElement>("[role=log]")
    return grippedAt(from, pane, scroll.size(shown).height, transcript === null ? 0 : scroll.size(transcript).height)
  }
  const gripped = (grip: Grip) => ({
    onPointerDown: (event: ReactPointerEvent<HTMLElement>): void => {
      if (event.button !== 0) return
      event.preventDefault()
      capture(event.currentTarget, event.pointerId)
      dragging.current = { grip, x: event.clientX, y: event.clientY, was: latest.current, gripped: grippedOf(latest.current) }
    },
    onPointerMove: (event: ReactPointerEvent<HTMLElement>): void => {
      const held = dragging.current
      if (held === null) return
      if (event.buttons === 0) return letGo()
      show(draggedBy(held, event))
    },
    onPointerUp: (event: ReactPointerEvent<HTMLElement>): void => {
      const held = dragging.current
      dragging.current = null
      if (held !== null) keep(draggedBy(held, event))
    },
    onPointerCancel: letGo,
    onLostPointerCapture: (event: ReactPointerEvent<HTMLElement>): void => {
      if (event.target === event.currentTarget) letGo()
    },
  })
  const step = stepOf(kept, pane)
  const named = shownNameOf(live.data, planted)
  const foldWords = escapeStops ? `Fold ${named}'s bubble` : withKey(`Fold ${named}'s bubble`, printedFor("out", "none"))
  const words = kept.open ? foldWords : withKey(`Say something to ${named}`, printedFor("talk", "none"))
  return (
    <div data-tendy-corner="" className="pointer-events-none absolute inset-0 z-[2]">
      <div className="absolute flex flex-col items-end justify-end" style={{ top: INSET_PX, right: INSET_PX, bottom: INSET_PX, left: INSET_PX, gap: GAP_PX }}>
        {kept.open ? (
          <div
            ref={drawnBubble}
            data-bubble=""
            role="dialog"
            aria-modal="false"
            aria-label={`Talking to ${named}`}
            style={bubbleStyleOf(kept, pane)}
            className="pointer-events-auto relative flex max-h-full min-w-0 flex-col gap-2 overflow-hidden rounded-card border border-line-strong bg-paper px-3 pt-2.5 pb-1 shadow-pop select-text"
            onKeyDown={escaped}
          >
            <div className="flex min-w-0 flex-none items-center gap-2 border-b border-line pb-2">
              <Standing tendy={tendy} />
              <GlyphPress glyph={step.grows ? "grow" : "shrink"} words={step.words} look="quiet" disabled={false} onPress={() => keep(step.to)} />
              <GlyphPress glyph="fold" words={foldWords} look="quiet" disabled={false} onPress={fold} />
            </div>
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{talk(tendy, shownIn(kept, pane))}</div>
            {(onPhone(pane) ? PHONE_GRIPS : WIDE_GRIPS).map((grip) => (
              <span key={grip} data-grip={grip} aria-hidden="true" className={GRIPS[grip]} {...gripped(grip)}>
                {grip === "top" ? <span data-grab-bar="" aria-hidden="true" className="absolute top-1 left-1/2 h-1 w-8 -translate-x-1/2 rounded-full bg-line-strong" /> : null}
              </span>
            ))}
          </div>
        ) : null}
        <Tip text={words}>
          <button ref={press} type="button" data-tendy-press="" aria-label={words} aria-expanded={kept.open} className={cx("pointer-events-auto relative flex-none cursor-pointer rounded-full border-0 bg-transparent p-0", FOCUS_RING)} onClick={toggle}>
            <Sprite palette={who.palette} size="seated" pose={faceOf(planted.state).pose} ahead={null} />
            {waitsOnYou(live, tendy) ? <span data-waits-dot="" aria-hidden="true" className="absolute top-0 right-0 size-2.5 rounded-full bg-waits ring-2 ring-paper" /> : null}
          </button>
        </Tip>
      </div>
    </div>
  )
}

function Measured({ tendy }: { readonly tendy: TendyId }) {
  const scroll = useScroll()
  const bubble = useBubble(tendy)
  const layer = useRef<HTMLDivElement | null>(null)
  const [pane, setPane] = useState<Size>(NOTHING_MEASURED)
  const open = bubble.unkept || bubble.keptIn(pane).open
  useLayoutEffect(() => {
    const element = layer.current
    if (element === null || !open) return
    const read = (): void => {
      const size = scroll.size(element)
      setPane((was) => (was.width === size.width && was.height === size.height ? was : size))
    }
    read()
    return scroll.resized(element, read)
  }, [scroll, open])
  return (
    <div ref={layer} className="pointer-events-none absolute inset-0">
      <Corner tendy={tendy} pane={pane} bubble={bubble} />
    </div>
  )
}

export const DrawnTendy = drawn(Tendy, () => {
  const { here } = useLive()
  return useCanvasSeat() === null ? <Measured key={here} tendy={here} /> : null
})

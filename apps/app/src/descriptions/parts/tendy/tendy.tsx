import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react"

import type { TendyId } from "../../../../../../packages/protocol/src/index"
import { shownNameOf } from "../../../../../../packages/view/src/index"
import { faceIn } from "../../../../../../packages/view/src/calls"
import { printedFor } from "../../../shell/keys"
import { Sprite } from "../../../face/sprite"
import { cx } from "../../../kit/icons"
import type { Size } from "../../../kit/measure"
import { capture } from "../../../kit/pointer"
import { usePhoneApp } from "../../../kit/offered"
import { FOCUS_RING } from "../../../kit/primitives"
import { Tip } from "../../../kit/tip"
import { readKept, writeKept, type Stashes } from "../../../composer/stash"
import { escStops } from "../../../conversation/stop"
import { useScroll } from "../../../transcript/scroll"
import { standingIn, tendyIn, Unread, useLive, waitsOnYou, whoIn } from "../../live"
import { useSeats } from "../../seats"
import { useWindowPorts } from "../../window"
import { useKeeping } from "../keeping"
import { bubbleKey, bubbleStyleOf, CLOSED, coversPane, draggedTo, firstBubbleIn, GAP_PX, grippedAt, INSET_PX, keptBubbleOf, modeOf, onPhone, readingOf, shownIn, stepOf, type Grip, type Gripped, type Kept } from "./sizes"
import { GlyphPress } from "../../../kit/glyph-press"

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
  const wantsPress = useRef(false)
  const dragging = useRef<Dragging | null>(null)
  const open = kept.open
  const mobile = usePhoneApp()
  const talks = talk !== null
  const fold = useCallback(() => {
    wantsPress.current = true
    keep({ ...latest.current, open: false })
  }, [keep])
  useLayoutEffect(() => {
    if (open || !wantsPress.current) return
    wantsPress.current = false
    press.current?.focus({ preventScroll: true })
  }, [open])
  useLayoutEffect(() => {
    if (!talks) return
    const opening = (): void => {
      wantsField.current = true
      keep({ ...latest.current, open: true })
    }
    return drawnBeside(tendy, { open: opening, fold: open ? fold : null })
  }, [drawnBeside, tendy, open, talks, keep, fold])
  useEffect(() => {
    if (!open || !wantsField.current) return
    wantsField.current = false
    drawnBubble.current?.querySelector<HTMLElement>("[data-composer] textarea")?.focus()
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
  const mode = modeOf(pane)
  const fullTurn = coversPane(kept, pane) && onPhone(pane)
  const fullPhone = fullTurn && mobile
  const grips = mode === "side" ? WIDE_GRIPS : mode === "split" ? PHONE_GRIPS : []
  const named = shownNameOf(live.data, planted)
  const foldKeys = escapeStops ? null : printedFor("out", "none")
  const words = kept.open ? `Fold ${named}'s bubble` : `Say something to ${named}`
  const keys = kept.open ? foldKeys : printedFor("talk", "none")
  return (
    <div data-tendy-corner="" data-phone-talk={fullPhone ? "" : undefined} className="pointer-events-none absolute inset-0 z-[2]">
      <div className={cx("absolute flex flex-col items-end justify-end", fullTurn && "keyboard:inset-0! keyboard:gap-0!", fullPhone && "phone:inset-0! phone:gap-0!")} style={{ top: INSET_PX, right: INSET_PX, bottom: INSET_PX, left: INSET_PX, gap: GAP_PX }}>
        {kept.open ? (
          <div
            ref={drawnBubble}
            data-bubble=""
            role="dialog"
            aria-modal="false"
            aria-label={`Talking to ${named}`}
            style={bubbleStyleOf(kept, pane)}
            className={cx(
              "pointer-events-auto relative flex max-h-full min-w-0 flex-col gap-2 overflow-hidden rounded-card border border-line-strong bg-paper px-3 pt-2.5 pb-1 shadow-pop select-text touch:gap-0 touch:border-line touch:bg-surface touch:px-0 touch:pb-0",
              fullPhone && "phone:w-full! phone:h-full! phone:max-h-full! phone:rounded-none phone:border-0 phone:shadow-none",
              fullTurn && "keyboard:w-full! keyboard:h-full! keyboard:max-h-full! keyboard:rounded-none keyboard:border-0 keyboard:shadow-none",
            )}
            onKeyDown={escaped}
          >
            <div className="flex min-w-0 flex-none items-center gap-2 border-b border-line pb-2 touch:gap-2.5 touch:py-1 touch:pr-1 touch:pl-4">
              <span aria-hidden="true" className={cx("hidden flex-none touch:inline-flex", fullTurn && "keyboard:inline-flex")}>
                <Sprite palette={who.palette} size="mark" pose={faceIn(live.data, planted).pose} ahead={null} />
              </span>
              <div className="flex min-w-0 flex-1 flex-col">
                <span data-bubble-name="" className="hidden min-w-0 wrap-anywhere text-row-title font-semibold text-ink touch:block">
                  {named}
                </span>
                <Standing tendy={tendy} />
              </div>
              <GlyphPress glyph={step.grows ? "grow" : "shrink"} words={step.words} keys={null} look="quiet" current={false} disabled={false} onPress={() => keep(step.to)} />
              <GlyphPress glyph="fold" words={`Fold ${named}'s bubble`} keys={foldKeys} look="quiet" current={false} disabled={false} onPress={fold} />
            </div>
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{talk(tendy, shownIn(kept, pane))}</div>
            {grips.map((grip) => (
              <span key={grip} data-grip={grip} aria-hidden="true" className={GRIPS[grip]} {...gripped(grip)}>
                {grip === "top" ? <span data-grab-bar="" aria-hidden="true" className="absolute top-1 left-1/2 h-1 w-8 -translate-x-1/2 rounded-full bg-line-strong" /> : null}
              </span>
            ))}
          </div>
        ) : null}
        {fullPhone ? null : <Tip text={words} keys={keys}>
          <button ref={press} type="button" data-tendy-press="" aria-label={words} aria-expanded={kept.open} className={cx("pointer-events-auto relative flex-none cursor-pointer rounded-full", mobile ? "flex h-14 items-center justify-center gap-1.5 border border-line bg-surface py-0 pr-4 pl-2.5 text-ui font-semibold text-ink shadow-card press-feedback" : "border-0 bg-transparent p-0", fullTurn && "keyboard:hidden", FOCUS_RING)} onClick={toggle}>
            <Sprite palette={who.palette} size={mobile ? "mark" : "seated"} pose={faceIn(live.data, planted).pose} ahead={null} />
            {mobile ? <span>{kept.open ? "Fold" : "Talk"}</span> : null}
            {waitsOnYou(live, tendy) ? <span data-waits-dot="" aria-hidden="true" className="absolute top-0 right-0 size-2.5 rounded-full bg-waits ring-2 ring-paper touch:top-1 touch:right-1 touch:ring-surface" /> : null}
          </button>
        </Tip>}
      </div>
    </div>
  )
}

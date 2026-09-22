/**
 * Carrying a row: the one gesture behind filing and reordering (h5).
 *
 * A view says what its zones hold right now and what a drop means; this
 * decides everything in between — what is in the hand, where it would land,
 * and what to say about it. Presentational pieces (the grip, the plate that
 * takes a drop, the row that lifts) are the kit's; what a zone IS belongs to
 * whoever mounts it. Nothing here knows what a folder is.
 *
 * Pointer events, never HTML5 drag: the tablet and the phone carry a row on
 * a long press, and `dragstart` never fires there. The landing place is
 * HEARD — the row the pointer is over names it — and only refined by a rect
 * when one exists, so a DOM that measures nothing (a test, a first paint)
 * still drops where the hand let go.
 *
 * Every gesture has a keyboard twin on the grip: Space picks up, ↑↓ move
 * inside the zone, ⌥↑↓ cross zones, Enter drops, Esc puts it back.
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react"

import { cx } from "./cx"
import { FOCUS_RING } from "./primitives"

/** One zone as the view holds it right now: its rows, in their drawn order. */
export type CarryZone = {
  readonly zone: string
  /** What the zone is called when a move is spoken aloud. */
  readonly label: string
  readonly keys: readonly string[]
}

/** Where a carried row would land: an insertion index inside one zone. */
export type CarryTarget = { readonly zone: string; readonly index: number }

/** What a release means. `before` is the row it lands above — null = the end. */
export type CarryDrop = {
  readonly key: string
  readonly from: string
  readonly to: string
  readonly before: string | null
}

/** Nothing is a carry until the pointer has moved this far — a press on the
 *  grip stays a press (the board's card drag uses the same slop). */
export const CARRY_SLOP_PX = 4

type Held = {
  readonly key: string
  readonly from: string
  readonly pointerId: number | null
  readonly startX: number
  readonly startY: number
  /** Past the slop (or picked up by key / by hold): the row is in the hand. */
  readonly carrying: boolean
}

export type Carry = {
  /** The row in the hand, or null. */
  readonly carried: { readonly key: string; readonly from: string } | null
  /** Where the hand is, while it is a POINTER carrying something — what the
   *  pill under it is placed by. Null for a keyboard carry, which has no
   *  pointer and says where it is in words instead. */
  readonly at: { readonly x: number; readonly y: number } | null
  readonly target: CarryTarget | null
  /** What a live region should say — the move, in words. Empty at rest. */
  readonly announcement: string
  /** The plate (or any container) a drop can land on. */
  zoneProps(zone: string): {
    readonly onPointerEnter: () => void
    readonly "data-carry-zone": string
  }
  /** A row: where the pointer is, and how it draws while this is happening. */
  rowProps(
    zone: string,
    key: string,
  ): {
    readonly onPointerEnter: (event: ReactPointerEvent<HTMLElement>) => void
    readonly onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void
    readonly lifted: boolean
    readonly insertBefore: boolean
    readonly "data-carry-key": string
  }
  /** The handle itself — hand this to `Row`'s `grip`. */
  grip(zone: string, key: string, name: string): GripProps
  /** The line at the end of a zone, when the drop lands after every row. */
  insertAtEnd(zone: string): boolean
  /** Give the row back without dropping it (Esc, a lost pointer). */
  cancel(): void
}

export type GripProps = {
  readonly label: string
  readonly held: boolean
  readonly onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void
  readonly onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void
}

const indexOfKey = (zones: readonly CarryZone[], key: string): CarryTarget | null => {
  for (const zone of zones) {
    const at = zone.keys.indexOf(key)
    if (at >= 0) return { zone: zone.zone, index: at }
  }
  return null
}

/** The zone's keys without the row in the hand — the places a drop can take. */
const placesOf = (zones: readonly CarryZone[], zone: string, carried: string): readonly string[] =>
  (zones.find((candidate) => candidate.zone === zone)?.keys ?? []).filter((key) => key !== carried)

const clamp = (value: number, top: number): number => Math.max(0, Math.min(top, value))

export function useCarry({
  zones,
  onDrop,
  enabled = true,
}: {
  /** The zones as they stand at this render — read at every step. */
  readonly zones: readonly CarryZone[]
  readonly onDrop: (drop: CarryDrop) => void
  /** False keeps every gesture inert (a sorted list that cannot be arranged). */
  readonly enabled?: boolean
}): Carry {
  const [held, setHeld] = useState<Held | null>(null)
  const [target, setTarget] = useState<CarryTarget | null>(null)
  const [at, setAt] = useState<{ readonly x: number; readonly y: number } | null>(null)
  /* The gesture reads the live zones and the live hand without re-arming
     its window listeners on every render. */
  const state = useRef({ zones, held, target })
  state.current = { zones, held, target }

  const stop = useCallback(() => {
    setHeld(null)
    setTarget(null)
    setAt(null)
  }, [])

  const land = useCallback(() => {
    const { zones: live, held: hand, target: where } = state.current
    setHeld(null)
    setTarget(null)
    setAt(null)
    if (hand === null || !hand.carrying || where === null) return
    const places = placesOf(live, where.zone, hand.key)
    const before = places[where.index] ?? null
    /* Put back where it already was — a tap on the grip, a carry that
       changed its mind — is not a move, and must not be reported as one:
       a filing with a place would flip the group's order to manual. */
    const wasAt = indexOfKey(live, hand.key)
    if (where.zone === hand.from && wasAt !== null && wasAt.index === where.index) return
    onDrop({ key: hand.key, from: hand.from, to: where.zone, before })
  }, [onDrop])

  /* The carry is heard from the window: the pointer leaves the grip the
     moment it moves, and a release anywhere ends the gesture. */
  useEffect(() => {
    if (held === null) return
    const move = (event: PointerEvent) => {
      const hand = state.current.held
      if (hand === null) return
      setAt({ x: event.clientX, y: event.clientY })
      if (hand.carrying) return
      if (Math.hypot(event.clientX - hand.startX, event.clientY - hand.startY) < CARRY_SLOP_PX) return
      setHeld({ ...hand, carrying: true })
    }
    const up = () => {
      if (state.current.held?.carrying === true) land()
      else stop()
    }
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.preventDefault()
      stop()
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", stop)
    window.addEventListener("keydown", key)
    window.addEventListener("blur", stop)
    return () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", stop)
      window.removeEventListener("keydown", key)
      window.removeEventListener("blur", stop)
    }
  }, [held, land, stop])

  const aim = useCallback((zone: string, index: number) => {
    const hand = state.current.held
    if (hand === null || !hand.carrying) return
    const places = placesOf(state.current.zones, zone, hand.key)
    setTarget({ zone, index: clamp(index, places.length) })
  }, [])

  /** Where inside a row the pointer stands: above its middle lands before
   *  it, below lands after. A box with no height (a test DOM, a row not yet
   *  laid out) cannot say, so the drop goes before it — the place the
   *  pointer is certainly over. */
  const aimAtRow = useCallback(
    (zone: string, key: string, event: ReactPointerEvent<HTMLElement>) => {
      const hand = state.current.held
      if (hand === null || !hand.carrying) return
      const places = placesOf(state.current.zones, zone, hand.key)
      const at = places.indexOf(key)
      if (at < 0) return
      const box = event.currentTarget.getBoundingClientRect?.()
      const after = box !== undefined && box.height > 0 && event.clientY > box.top + box.height / 2
      aim(zone, after ? at + 1 : at)
    },
    [aim],
  )

  const move = useCallback(
    (by: number, across: boolean) => {
      const hand = state.current.held
      const where = state.current.target
      if (hand === null || where === null) return
      const live = state.current.zones
      if (!across) {
        aim(where.zone, where.index + by)
        return
      }
      const at = live.findIndex((zone) => zone.zone === where.zone)
      /* Past the first or the last group there is nowhere to go: the carry
         stays where it is rather than turning round. */
      const to = at + by
      if (at < 0 || to < 0 || to >= live.length) return
      const next = live[to]
      if (next === undefined) return
      aim(next.zone, by > 0 ? 0 : placesOf(live, next.zone, hand.key).length)
    },
    [aim],
  )

  const onKeyDown = useCallback(
    (zone: string, key: string) => (event: ReactKeyboardEvent<HTMLElement>) => {
      if (!enabled) return
      const hand = state.current.held
      if (event.key === " " || event.key === "Enter") {
        event.preventDefault()
        if (hand === null) {
          const from = indexOfKey(state.current.zones, key) ?? { zone, index: 0 }
          setHeld({ key, from: zone, pointerId: null, startX: 0, startY: 0, carrying: true })
          setTarget({ zone: from.zone, index: from.index })
          return
        }
        land()
        return
      }
      if (event.key === "Escape") {
        if (hand === null) return
        event.preventDefault()
        stop()
        return
      }
      if (hand === null) return
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return
      event.preventDefault()
      move(event.key === "ArrowDown" ? 1 : -1, event.altKey)
    },
    [enabled, land, move, stop],
  )

  const announcement = useMemo(() => {
    if (held === null || !held.carrying || target === null) return ""
    const zone = zones.find((candidate) => candidate.zone === target.zone)
    const places = placesOf(zones, target.zone, held.key)
    const where = `${target.index + 1} of ${places.length + 1}`
    return `Carrying — ${where} in ${zone?.label ?? target.zone}`
  }, [held, target, zones])

  return {
    carried: held !== null && held.carrying ? { key: held.key, from: held.from } : null,
    at: held !== null && held.carrying ? at : null,
    target,
    announcement,
    zoneProps: (zone) => ({
      onPointerEnter: () => aim(zone, placesOf(state.current.zones, zone, state.current.held?.key ?? "").length === 0 ? 0 : 0),
      "data-carry-zone": zone,
    }),
    rowProps: (zone, key) => ({
      onPointerEnter: (event) => aimAtRow(zone, key, event),
      onPointerMove: (event) => aimAtRow(zone, key, event),
      lifted: held?.key === key && held.carrying,
      insertBefore:
        target !== null &&
        target.zone === zone &&
        held !== null &&
        placesOf(zones, zone, held.key)[target.index] === key,
      "data-carry-key": key,
    }),
    grip: (zone, key, name) => ({
      label: `Carry ${name}`,
      held: held?.key === key && held.carrying,
      onPointerDown: (event) => {
        if (!enabled || event.button !== 0) return
        event.preventDefault()
        event.stopPropagation()
        setHeld({
          key,
          from: zone,
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          /* A finger has no hover to rehearse with, so touch picks the row
             up on contact; a mouse waits for the slop. */
          carrying: event.pointerType === "touch" || event.pointerType === "pen",
        })
        const from = indexOfKey(state.current.zones, key) ?? { zone, index: 0 }
        setTarget(from)
      },
      onKeyDown: onKeyDown(zone, key),
    }),
    insertAtEnd: (zone) =>
      target !== null &&
      target.zone === zone &&
      held !== null &&
      target.index === placesOf(zones, zone, held.key).length,
    cancel: stop,
  }
}

/**
 * The handle a row is carried by: six dots in the 12px gutter the row keeps
 * for it, drawn only under the pointer or the keyboard — like the row's own
 * verbs. A real button, so the whole gesture has a keyboard twin.
 */
export function Grip({ label, held, onPointerDown, onKeyDown, className }: GripProps & { readonly className?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      data-carry-grip=""
      className={cx(
        "inline-flex h-6 w-3 flex-none cursor-grab touch-none items-center justify-center rounded-chip border-0 bg-transparent p-0 text-faint",
        /* Absent until the row is under the pointer or holds focus — the
           same rule the row's verbs keep. Always drawn while carrying. */
        held ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100",
        /* Touch has no hover: the handle stands on every row (h7). */
        "touch:opacity-100",
        FOCUS_RING,
        /* Last, so a row that keeps its handle somewhere of its own — the
           sidebar section's icon slot — can say where and how big. */
        className,
      )}
      onPointerDown={onPointerDown}
      /* The press that starts a carry never reaches the row under it: a
         cancelled pointerdown still clicks, and the row's click opens it. */
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
      onKeyDown={onKeyDown}
    >
      <svg width="10" height="14" viewBox="0 0 10 14" aria-hidden="true" className="block">
        {[2, 7].map((x) =>
          [3, 7, 11].map((y) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1" fill="currentColor" />),
        )}
      </svg>
    </button>
  )
}

/**
 * What the hand is holding, under the hand (the drag the app already
 * speaks — S2 · Drag a row → split): the row as a pill, tilted, with the
 * ink label under it saying what the release will do. Placed by the
 * pointer, so a keyboard carry draws none — that one says where it is in
 * words instead.
 */
export function CarryGhost({
  at,
  children,
  intent,
}: {
  readonly at: { readonly x: number; readonly y: number } | null
  readonly children: ReactNode
  /** What letting go here does: "Move to Deep links". */
  readonly intent?: string
}) {
  if (at === null) return null
  return (
    <div
      aria-hidden="true"
      data-carry-ghost=""
      className="pointer-events-none fixed z-[var(--z-drag)] flex flex-col items-start gap-1"
      style={{ left: at.x + 12, top: at.y - 8 }}
    >
      <span className="flex h-[30px] max-w-[320px] items-center gap-2 truncate rounded-tab bg-surface px-3 text-ui text-ink shadow-pop [transform:rotate(-2deg)]">
        {children}
      </span>
      {intent === undefined ? null : (
        <span className="rounded-press bg-ink px-2 py-[3px] text-meta text-paper">{intent}</span>
      )}
    </div>
  )
}

/** The line a drop lands on: 2px of accent in the row's own gutter. */
export function DropLine() {
  return <div aria-hidden="true" data-drop-line="" className="mx-2 h-[2px] rounded-[1px] bg-accent" />
}

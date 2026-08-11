/**
 * Continuity for a session moved by a context or another client.
 *
 * The canvas publishes snapshots, not move events. This layer compares the
 * last committed locations with the next ones, then flies a lightweight ghost
 * between the two measured cards. Views composed from Tend's `SessionCard`
 * participate through its stable `data-session-id`; hand-written markup and
 * filtered destinations simply degrade to the ordinary snapshot swap.
 */

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react"
import { createPortal } from "react-dom"

import type { TendCanvasSnapshot } from "./client"

type SessionLocation = {
  readonly contextId: string
  readonly contextTitle: string
  readonly title: string
}

type SessionFlight = SessionLocation & {
  readonly key: string
  readonly sessionId: string
  readonly fromContextTitle: string
  readonly fromRect: DOMRect
  readonly toRect: DOMRect
}

const locationsOf = (
  snapshot: TendCanvasSnapshot,
): ReadonlyMap<string, SessionLocation> =>
  new Map(
    snapshot.contexts.flatMap((context) =>
      context.sessions.map((session) => [
        session.id,
        {
          contextId: context.id,
          contextTitle: context.title,
          title:
            session.displayName.length === 0
              ? session.id
              : session.displayName,
        },
      ] as const),
    ),
  )

const cardRectsIn = (canvas: HTMLElement): ReadonlyMap<string, DOMRect> =>
  new Map(
    Array.from(
      canvas.querySelectorAll<HTMLElement>("[data-session-id]"),
    ).flatMap((element) => {
      const sessionId = element.dataset.sessionId
      if (sessionId === undefined) return []
      const rect = element.getBoundingClientRect()
      return rect.width <= 0 || rect.height <= 0
        ? []
        : [[sessionId, rect] as const]
    }),
  )

const reducedMotionIsRequested = (): boolean =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true

export function SessionMoveTransitionLayer({
  snapshot,
  canvas,
  skipSessionIds,
}: {
  readonly snapshot: TendCanvasSnapshot | undefined
  readonly canvas: RefObject<HTMLElement | null>
  /** One-shot acknowledgements for moves the local drag preview already
   *  showed. The layer consumes an id when that move reaches the canvas. */
  readonly skipSessionIds: RefObject<Set<string>>
}) {
  const [flights, setFlights] = useState<readonly SessionFlight[]>([])
  const [announcement, setAnnouncement] = useState("")
  const previousLocations = useRef<ReadonlyMap<string, SessionLocation>>(
    new Map(),
  )
  const previousRects = useRef<ReadonlyMap<string, DOMRect>>(new Map())

  useLayoutEffect(() => {
    const canvasElement = canvas.current
    if (snapshot === undefined || canvasElement === null) {
      previousLocations.current = new Map()
      previousRects.current = new Map()
      setFlights([])
      setAnnouncement("")
      return
    }
    const nextLocations = locationsOf(snapshot)
    const moves: Array<{
      readonly sessionId: string
      readonly location: SessionLocation
      readonly previous: SessionLocation
    }> = []
    for (const [sessionId, location] of nextLocations) {
      const previous = previousLocations.current.get(sessionId)
      if (previous === undefined || previous.contextId === location.contextId) {
        continue
      }
      if (skipSessionIds.current.delete(sessionId)) continue
      moves.push({ sessionId, location, previous })
    }
    if (moves.length > 0) {
      setAnnouncement(
        moves
          .map(
            ({ location, previous }) =>
              `${location.title} moved from ${previous.contextTitle} to ${location.contextTitle}`,
          )
          .join(". "),
      )
    }

    const reducedMotion = reducedMotionIsRequested()
    const nextRects = reducedMotion
      ? new Map<string, DOMRect>()
      : cardRectsIn(canvasElement)
    if (!reducedMotion) {
      const nextFlights: SessionFlight[] = []
      for (const { sessionId, location, previous } of moves) {
        const fromRect = previousRects.current.get(sessionId)
        const toRect = nextRects.get(sessionId)
        if (fromRect !== undefined && toRect !== undefined) {
          nextFlights.push({
            ...location,
            key: `${snapshot.revision}:${sessionId}`,
            sessionId,
            fromContextTitle: previous.contextTitle,
            fromRect,
            toRect,
          })
        }
      }
      if (nextFlights.length > 0) {
        setFlights((current) => [
          ...current.filter(
            (flight) =>
              !nextFlights.some(
                (candidate) => candidate.sessionId === flight.sessionId,
              ),
          ),
          ...nextFlights,
        ])
      }
    } else {
      setFlights([])
    }
    previousLocations.current = nextLocations
    previousRects.current = nextRects
  }, [canvas, snapshot])

  /* Animation events are the ordinary cleanup path. The timer is a bounded
     fallback for a window hidden or closed during the transition. */
  useEffect(() => {
    if (flights.length === 0) return
    const timeout = window.setTimeout(() => setFlights([]), 800)
    return () => window.clearTimeout(timeout)
  }, [flights])

  return createPortal(
    <div className="session-move-layer">
      <div
        className="session-move-announcer"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {announcement}
      </div>
      {flights.map((flight) => {
        const style = {
          left: flight.toRect.left,
          top: flight.toRect.top,
          width: flight.toRect.width,
          minHeight: flight.toRect.height,
          "--session-move-x": `${flight.fromRect.left - flight.toRect.left}px`,
          "--session-move-y": `${flight.fromRect.top - flight.toRect.top}px`,
        } as CSSProperties
        return (
          <div
            key={flight.key}
            className="session-move-flight"
            aria-hidden="true"
            style={style}
            onAnimationEnd={() => {
              setFlights((current) =>
                current.filter((candidate) => candidate.key !== flight.key),
              )
            }}
          >
            <span>{flight.title}</span>
            <small>{flight.contextTitle}</small>
          </div>
        )
      })}
    </div>,
    document.body,
  )
}

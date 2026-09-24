/**
 * The hour rail and the time band — the day's grammar in the kit. Hours run
 * downward from a start to an end, a rule in the accent marks now, and a band
 * is a span laid on the rail holding kit Rows. Every position is elapsed time
 * from the rail's start, so whoever hands the bounds and the labels draws a
 * 23-, 24- or 25-hour day the same way; the kit never learns a zone.
 */

import { createContext, useContext, type HTMLAttributes, type ReactNode } from "react"

import { cx } from "./cx"

/** Where the rail starts and ends (instants) and how many hour rows it draws — the shape Day's `boundsOf` gives. */
export type RailBounds = { readonly start: number; readonly end: number; readonly hours: number }
/** A span on the rail: two instants. */
export type RailSpan = { readonly start: number; readonly end: number }

/** One hour's height, from the drawing (`--h 64`). */
export const RAIL_HOUR_PX = 64
const HOUR_MS = 60 * 60 * 1000
const RAIL_GUTTER_PX = 48
const RAIL_RULE_LEFT_PX = 44
const LABEL_RISE_PX = 6

export const railHeightOf = (bounds: RailBounds, hourPx: number = RAIL_HOUR_PX): number => bounds.hours * hourPx

/** An instant's distance from the rail's top, held to the rail's edges. */
export const railOffsetOf = (at: number, bounds: RailBounds, hourPx: number = RAIL_HOUR_PX): number =>
  Math.min(railHeightOf(bounds, hourPx), Math.max(0, ((at - bounds.start) / HOUR_MS) * hourPx))

/** A span's top and height on the rail; what falls outside the rail is cut, and a span with nothing on the rail has no height. */
export const railSpanOf = (span: RailSpan, bounds: RailBounds, hourPx: number = RAIL_HOUR_PX): { readonly top: number; readonly height: number } => {
  const top = railOffsetOf(span.start, bounds, hourPx)
  const bottom = railOffsetOf(span.end, bounds, hourPx)
  return { top, height: Math.max(0, bottom - top) }
}

type Rail = { readonly bounds: RailBounds; readonly hourPx: number }

const OFF_RAIL: Rail = { bounds: { start: 0, end: 0, hours: 0 }, hourPx: RAIL_HOUR_PX }
const RailContext = createContext<Rail>(OFF_RAIL)

const isOnRail = (at: number | undefined, bounds: RailBounds): at is number => at !== undefined && at >= bounds.start && at <= bounds.end

/** The hour column beside the lanes: a mono label at each hour, a rule across the rail under the lanes, and the now-line over them. */
export function HourRail({
  bounds,
  hours,
  now,
  nowLabel,
  hourPx = RAIL_HOUR_PX,
  className,
  children,
}: {
  readonly bounds: RailBounds
  /** One label per hour row, top to bottom, in the caller's zone. */
  readonly hours: readonly string[]
  readonly now?: number
  /** The stamp on the now-line, in the hour column, as the caller writes the time. */
  readonly nowLabel?: string
  readonly hourPx?: number
  readonly className?: string
  /** The lanes, on a column as tall as the rail; a positioned lane holds `TimeBand`s. */
  readonly children?: ReactNode
}) {
  const height = railHeightOf(bounds, hourPx)
  return (
    <RailContext.Provider value={{ bounds, hourPx }}>
      <div data-hour-rail="" className={cx("relative grid items-start gap-x-3", className)} style={{ gridTemplateColumns: `${RAIL_GUTTER_PX}px minmax(0, 1fr)` }}>
        {Array.from({ length: bounds.hours }, (_, index) => (
          <div key={index} data-hour-rule="" aria-hidden className="pointer-events-none absolute right-0 border-t border-line" style={{ top: index * hourPx, left: RAIL_RULE_LEFT_PX }} />
        ))}
        <div data-rail-hours="" className="relative font-mono text-fact text-muted" style={{ height }}>
          {hours.map((label, index) => (
            <span key={index} data-hour="" className="absolute left-0 leading-none" style={{ top: index * hourPx - LABEL_RISE_PX }}>
              {label}
            </span>
          ))}
        </div>
        <div data-rail-lanes="" className="relative" style={{ height }}>
          {children}
        </div>
        {isOnRail(now, bounds) ? <NowLine top={railOffsetOf(now, bounds, hourPx)} label={nowLabel} /> : null}
      </div>
    </RailContext.Provider>
  )
}

/** The rule across the rail, its stamp in the hour column — over the hour label there, never over a lane's right edge. */
function NowLine({ top, label }: { readonly top: number; readonly label?: string }) {
  return (
    <div data-now-line="" className="pointer-events-none absolute inset-x-0 z-10 border-t border-accent" style={{ top }}>
      {label === undefined ? null : (
        <span data-now-stamp="" className="absolute -top-2 bg-surface pr-1 text-right font-mono text-fact font-medium leading-none text-accent-text" style={{ left: 0, width: RAIL_RULE_LEFT_PX }}>
          {label}
        </span>
      )}
    </div>
  )
}

/** A span on the rail, drawn as a card that holds kit Rows; cut at the rail's edges, absent when nothing of it is on the rail. */
export function TimeBand({ span, className, style, children, ...rest }: { readonly span: RailSpan } & HTMLAttributes<HTMLDivElement>) {
  const { bounds, hourPx } = useContext(RailContext)
  const { top, height } = railSpanOf(span, bounds, hourPx)
  if (height === 0) return null
  return (
    <div
      data-time-band=""
      {...rest}
      className={cx("absolute inset-x-0 overflow-hidden rounded-card border border-line bg-card shadow-card", className)}
      style={{ ...style, top, height }}
    >
      {children}
    </div>
  )
}

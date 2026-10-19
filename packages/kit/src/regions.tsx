
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react"

import { cx } from "./cx"
import { dividerClass } from "./divider"
import { Icon, type IconName } from "./icons"
import { FOCUS_RING, Kbd, StateDot, type DotState } from "./primitives"

/** One region of the row. `node` is mounted for as long as the region is in
 *  the row — tucked or not, it is the same element. */
export type DeskRegion = {
  readonly key: string
  /** The word on the stub, in the tooltip, and above it when stacked. */
  readonly name: string
  readonly label?: string
  readonly icon: IconName
  /** The key that brings it back, drawn on the stub (e.g. `⌘P`). */
  readonly keyLabel?: string
  /** The width below which a drag tucks it instead of shrinking it. */
  readonly min?: number
  /** The same floor down the column: a height, because the divider between
   *  two stacked regions moves in the other direction and a width says
   *  nothing about it. The row reads it to decide whether a box too narrow
   *  to stand its regions across is at least tall enough to stand them
   *  down (DK-11), and again as the floor a drag tucks past there. */
  readonly minBlock?: number
  /** The stub's live state — a tucked conversation says it has activity. */
  readonly dot?: DotState
  readonly node: ReactNode
}

/** What a row holds: a share per open region, and who is on the rail. */
export type RegionLayout = {
  readonly sizes: Readonly<Record<string, number>>
  readonly tucked: readonly string[]
}

export const EMPTY_REGION_LAYOUT: RegionLayout = { sizes: {}, tucked: [] }

const DEFAULT_MIN = 260
const DEFAULT_MIN_BLOCK = 200
const STUB_SLOP_PX = 7

export type RegionAxis = "across" | "down" | "stacked"

type Point = { readonly clientX: number; readonly clientY: number }

const AXIS = {
  across: {
    point: (point: Point): number => point.clientX,
    along: (rect: DOMRect): number => rect.width,
    floor: (region: DeskRegion | undefined): number => region?.min ?? DEFAULT_MIN,
    orientation: "vertical",
    rail: { touch: "w-11", thin: "w-7" },
  },
  down: {
    point: (point: Point): number => point.clientY,
    along: (rect: DOMRect): number => rect.height,
    floor: (region: DeskRegion | undefined): number => region?.minBlock ?? DEFAULT_MIN_BLOCK,
    orientation: "horizontal",
    rail: { touch: "h-11", thin: "h-7" },
  },
} as const

const shareOf = (layout: RegionLayout, key: string): number => {
  const held = layout.sizes[key]
  return held === undefined || !Number.isFinite(held) || held <= 0 ? 1 : held
}

/** Every open region at the same share — the divider's double-click. */
export const evenLayout = (layout: RegionLayout, keys: readonly string[]): RegionLayout => ({
  sizes: Object.fromEntries(keys.filter((key) => !layout.tucked.includes(key)).map((key) => [key, 1])),
  tucked: layout.tucked,
})

/** Put a region on the rail. Its share is kept, not dropped: it comes back
 *  at the width it left. */
export const tuckRegion = (layout: RegionLayout, key: string): RegionLayout =>
  layout.tucked.includes(key) ? layout : { sizes: layout.sizes, tucked: [...layout.tucked, key] }

/** Bring one back at the share it was tucked at, or — with none to
 *  remember — at the average of the row, so it arrives visible rather than
 *  as a sliver. */
export const restoreRegion = (layout: RegionLayout, key: string, keys: readonly string[]): RegionLayout => {
  if (!layout.tucked.includes(key)) return layout
  const standing = keys.filter((candidate) => candidate !== key && !layout.tucked.includes(candidate))
  const average = standing.length === 0 ? 1 : standing.reduce((sum, candidate) => sum + shareOf(layout, candidate), 0) / standing.length
  return {
    sizes: { ...layout.sizes, [key]: layout.sizes[key] ?? average },
    tucked: layout.tucked.filter((candidate) => candidate !== key),
  }
}

/** Drop what the row no longer holds — a layout that outlives its regions
 *  (a remembered desk, DK-08) must not accumulate keys forever. */
export const pruneLayout = (layout: RegionLayout, keys: readonly string[]): RegionLayout => ({
  sizes: Object.fromEntries(Object.entries(layout.sizes).filter(([key]) => keys.includes(key))),
  tucked: layout.tucked.filter((key) => keys.includes(key)),
})

export const resizeRow = (
  widths: readonly number[],
  mins: readonly number[],
  index: number,
  deltaPx: number,
): { readonly widths: readonly number[]; readonly yielding: number | null } => {
  const next = [...widths]
  const order = next.map((_, at) => at)
  const giving = deltaPx >= 0 ? order.slice(index + 1) : order.slice(0, index + 1).reverse()
  const taking = deltaPx >= 0 ? index : index + 1
  let wanted = Math.abs(deltaPx)
  for (const at of giving) {
    if (wanted <= 0) break
    const spare = Math.max(0, (next[at] ?? 0) - (mins[at] ?? 0))
    const took = Math.min(spare, wanted)
    next[at] = (next[at] ?? 0) - took
    next[taking] = (next[taking] ?? 0) + took
    wanted -= took
  }
  return { widths: next, yielding: wanted > 0 ? (giving[0] ?? null) : null }
}

export const growRow = (
  widths: readonly number[],
  mins: readonly number[],
  index: number,
  wantedPx: number,
): readonly number[] => {
  const next = [...widths]
  const others = next
    .map((_, at) => at)
    .filter((at) => at !== index)
    .sort((a, b) => Math.abs(a - index) - Math.abs(b - index) || a - b)
  let wanted = Math.max(0, wantedPx - (next[index] ?? 0))
  for (const at of others) {
    if (wanted <= 0) break
    const spare = Math.max(0, (next[at] ?? 0) - (mins[at] ?? 0))
    const took = Math.min(spare, wanted)
    next[at] = (next[at] ?? 0) - took
    next[index] = (next[index] ?? 0) + took
    wanted -= took
  }
  return next
}

export function RegionRow({
  regions,
  layout: given,
  onLayout,
  grow = null,
  touch = false,
  stacked: forceStacked = false,
  label = "Regions",
  className,
}: {
  readonly regions: readonly DeskRegion[]
  readonly layout?: RegionLayout
  readonly onLayout?: (layout: RegionLayout) => void
  readonly grow?: { readonly key: string; readonly px: number; readonly nonce: number } | null
  readonly touch?: boolean
  readonly stacked?: boolean
  readonly label?: string
  readonly className?: string
}) {
  const [held, setHeld] = useState<RegionLayout>(EMPTY_REGION_LAYOUT)
  const layout = given ?? held
  const layoutRef = useRef(layout)
  layoutRef.current = layout
  const settle = useCallback(
    (next: RegionLayout) => {
      if (given === undefined) setHeld(next)
      onLayout?.(next)
    },
    [given, onLayout],
  )

  const keys = useMemo(() => regions.map((region) => region.key), [regions])
  const openKeys = keys.filter((key) => !layout.tucked.includes(key))
  const tuckedKeys = keys.filter((key) => layout.tucked.includes(key))
  const row = useRef<HTMLDivElement | null>(null)
  const [yielding, setYielding] = useState<string | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)

  const [box, setBox] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const element = row.current
    if (element === null || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver((entries) => {
      const measured = entries[0]?.contentRect
      if (measured !== undefined) {
        setBox((was) => (was.width === measured.width && was.height === measured.height ? was : { width: measured.width, height: measured.height }))
      }
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const axis: RegionAxis = useMemo(() => {
    if (forceStacked) return "stacked"
    const regionOf = (key: string): DeskRegion | undefined => regions.find((candidate) => candidate.key === key)
    const sum = (of: (region: DeskRegion | undefined) => number): number => openKeys.reduce((total, key) => total + of(regionOf(key)), 0)
    if (box.width === 0 || openKeys.length <= 1) return "across"
    if (box.width >= sum(AXIS.across.floor)) return "across"
    return box.height >= sum(AXIS.down.floor) ? "down" : "stacked"
  }, [forceStacked, regions, openKeys, box])

  const down = axis === "down"
  const stacked = axis === "stacked"
  const downward = down || stacked
  const runs = down ? AXIS.down : AXIS.across

  const at = useCallback((point: Point): number => (down ? AXIS.down.point(point) : AXIS.across.point(point)), [down])
  const minOf = useCallback(
    (key: string): number => {
      const region = regions.find((candidate) => candidate.key === key)
      return down ? AXIS.down.floor(region) : AXIS.across.floor(region)
    },
    [regions, down],
  )

  const grownNonce = useRef(-1)
  useEffect(() => {
    if (grow === null || grow.nonce === grownNonce.current) return
    grownNonce.current = grow.nonce
    if (axis === "stacked" || row.current === null) return
    const sections = openKeys.map((key) => row.current?.querySelector<HTMLElement>(`[data-region="${key}"]`) ?? null)
    const widths = sections.map((section) => (section === null ? 0 : runs.along(section.getBoundingClientRect())))
    if (widths.some((one) => one <= 0)) return
    const index = openKeys.indexOf(grow.key)
    if (index === -1) return
    const mins = openKeys.map(minOf)
    const shares = openKeys.map((key) => shareOf(layoutRef.current, key))
    const total = widths.reduce((sum, one) => sum + one, 0)
    const share = shares.reduce((sum, one) => sum + one, 0)
    const sized = growRow(widths, mins, index, grow.px)
    settle({
      ...layoutRef.current,
      sizes: {
        ...layoutRef.current.sizes,
        ...Object.fromEntries(openKeys.map((key, at) => [key, ((sized[at] ?? 0) / total) * share])),
      },
    })
  }, [grow?.nonce])

  const beginDrag = (index: number) => (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || row.current === null) return
    const sections = openKeys.map((key) => row.current?.querySelector<HTMLElement>(`[data-region="${key}"]`) ?? null)
    const widths = sections.map((section) => (section === null ? 0 : runs.along(section.getBoundingClientRect())))
    if (widths.some((one) => one <= 0)) return
    const mins = openKeys.map(minOf)
    const shares = openKeys.map((key) => shareOf(layoutRef.current, key))
    const total = widths.reduce((sum, one) => sum + one, 0)
    const share = shares.reduce((sum, one) => sum + one, 0)
    const from = at(event)
    const pointer = event.pointerId
    const handle = event.currentTarget
    event.preventDefault()
    handle.setPointerCapture?.(pointer)
    setDragging(openKeys[index] ?? null)

    let live: readonly number[] = widths
    let pressed: string | null = null
    let frame = 0
    const paint = () => {
      frame = 0
      sections.forEach((section, at) => {
        if (section !== null) section.style.flexGrow = String(((live[at] ?? 0) / total) * share)
      })
    }
    const move = (moved: PointerEvent) => {
      if (moved.pointerId !== pointer) return
      const sized = resizeRow(widths, mins, index, at(moved) - from)
      live = sized.widths
      const next = sized.yielding === null ? null : (openKeys[sized.yielding] ?? null)
      if (next !== pressed) {
        pressed = next
        setYielding(next)
      }
      if (frame === 0 && typeof requestAnimationFrame === "function") frame = requestAnimationFrame(paint)
      else if (typeof requestAnimationFrame !== "function") paint()
    }
    let finished = false
    const finish = (commit: boolean) => {
      if (finished) return
      finished = true
      handle.removeEventListener("lostpointercapture", lost)
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", stop)
      window.removeEventListener("keydown", escape)
      if (frame !== 0) cancelAnimationFrame(frame)
      setYielding(null)
      setDragging(null)
      sections.forEach((section, at) => {
        if (section !== null) section.style.flexGrow = String(shares[at] ?? 1)
      })
      if (!commit) return
      const sized: RegionLayout = {
        ...layoutRef.current,
        sizes: {
          ...layoutRef.current.sizes,
          ...Object.fromEntries(openKeys.map((key, at) => [key, ((live[at] ?? 0) / total) * share])),
        },
      }
      settle(pressed === null ? sized : tuckRegion(sized, pressed))
    }
    const up = (ended: PointerEvent) => {
      if (ended.pointerId === pointer) finish(true)
    }
    const stop = () => finish(false)
    const lost = () => finish(true)
    const escape = (key: KeyboardEvent) => {
      if (key.key === "Escape") finish(false)
    }
    handle.addEventListener("lostpointercapture", lost)
    window.addEventListener("pointermove", move, { passive: false })
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", stop)
    window.addEventListener("keydown", escape)
  }

  const body = regions.map((region) => {
    const isTucked = layout.tucked.includes(region.key)
    return (
      <section
        key={region.key}
        {...(isTucked ? { hidden: true, "data-region-held": region.key } : { "data-region": region.key })}
        aria-label={region.label ?? region.name}
        style={isTucked || stacked ? undefined : { flexGrow: shareOf(layout, region.key) }}
        className={cx(
          "relative min-h-0 min-w-0 flex-col",
          isTucked ? "hidden" : "flex",
          stacked ? "flex-none" : "basis-0",
          yielding === region.key && "opacity-40 transition-opacity",
        )}
      >
        {
}
        {stacked ? (
          <div className="flex h-6 flex-none items-center border-b border-line bg-paper px-3 text-eyebrow uppercase text-faint">{region.name}</div>
        ) : null}
        {region.node}
        {yielding === region.key ? (
          <span
            className="pointer-events-none absolute inset-x-0 top-1/2 z-[2] mx-auto w-fit -translate-y-1/2 rounded-press bg-accent px-2 py-1 text-meta text-paper"
            data-region-yielding={region.key}
          >
            release to tuck
          </span>
        ) : null}
      </section>
    )
  })
  const bodyOf = (key: string): ReactNode => body[regions.findIndex((region) => region.key === key)]

  const placed: ReactNode[] = []
  openKeys.forEach((key, index) => {
    placed.push(bodyOf(key))
    if (stacked || index === openKeys.length - 1) return
    placed.push(
      <span
        key={`divider-${key}`}
        role="separator"
        aria-orientation={runs.orientation}
        aria-label={`Resize ${regions.find((region) => region.key === key)?.name ?? key}`}
        data-region-divider={key}
        onPointerDown={beginDrag(index)}
        onDoubleClick={() => settle(evenLayout(layout, keys))}
        data-held={dragging === key ? "" : undefined}
        className={dividerClass(runs.orientation, touch ? "touch" : "thin")}
      />,
    )
  })
  for (const key of tuckedKeys) placed.push(bodyOf(key))

  return (
    <div
      ref={row}
      role="group"
      aria-label={label}
      className={cx("flex min-h-0 min-w-0 flex-1", downward && "flex-col", stacked && "overflow-y-auto", className)}
      data-region-row={axis}
    >
      {placed}
      {tuckedKeys.length === 0 ? null : (
        <div
          role="group"
          aria-label="Tucked regions"
          data-region-rail=""
          className={cx(
            "flex flex-none items-center gap-2 border-line bg-paper-deep",
            downward
              ? cx(
                  "flex-row justify-start border-t px-2",
                  stacked && "sticky bottom-0 z-[2]",
                  touch ? AXIS.down.rail.touch : AXIS.down.rail.thin,
                )
              : cx("flex-col border-l py-2", touch ? AXIS.across.rail.touch : AXIS.across.rail.thin),
          )}
        >
          {tuckedKeys.map((key) => {
            const region = regions.find((candidate) => candidate.key === key)
            if (region === undefined) return null
            return (
              <button
                key={key}
                type="button"
                data-region-stub={key}
                title={`Bring ${region.name} back`}
                aria-label={`Bring ${region.name} back`}
                onClick={() => settle(restoreRegion(layoutRef.current, key, keys))}
                onPointerDown={(event) => {
                  const from = at(event)
                  const pointer = event.pointerId
                  const handle = event.currentTarget
                  handle.setPointerCapture?.(pointer)
                  const done = () => {
                    handle.removeEventListener("lostpointercapture", done)
                    window.removeEventListener("pointermove", out)
                    window.removeEventListener("pointerup", done)
                    window.removeEventListener("pointercancel", done)
                  }
                  function out(moved: PointerEvent) {
                    if (moved.pointerId !== pointer || Math.abs(at(moved) - from) < STUB_SLOP_PX) return
                    done()
                    settle(restoreRegion(layoutRef.current, key, keys))
                  }
                  handle.addEventListener("lostpointercapture", done)
                  window.addEventListener("pointermove", out)
                  window.addEventListener("pointerup", done)
                  window.addEventListener("pointercancel", done)
                }}
                className={cx(
                  "flex cursor-pointer items-center gap-1 border-0 bg-transparent text-muted hover:text-ink",
                  downward ? "h-full flex-row px-2" : "w-full flex-col py-1",
                  FOCUS_RING,
                )}
              >
                <Icon name={region.icon} size={touch ? 18 : 14} />
                {region.dot === undefined ? null : <StateDot state={region.dot} />}
                {
}
                <span className={cx("truncate text-eyebrow uppercase", !downward && "[writing-mode:vertical-rl]")}>{region.name}</span>
                {region.keyLabel === undefined ? null : <Kbd>{region.keyLabel}</Kbd>}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

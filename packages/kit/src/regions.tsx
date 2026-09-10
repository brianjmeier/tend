/**
 * Peer regions in a row (DK-01): the desk's conversation, file, board, web
 * and terminal standing side by side, sized by dragging the hairlines
 * between them, and *tucked* to an edge rail when a drag takes one past its
 * floor instead of clamping there.
 *
 * "Region" is the desk's own word for these (the spec: "A desk is peer
 * regions — conversation, file, board, web, terminal"). It is not the
 * `RegionProps` / `RegionStage` of `view.tsx`, which are a *context view's*
 * props: that region is a whole page, this one is a column inside one desk.
 * Both words are the product's; neither is renamed to spare the other.
 *
 * The rules this primitive owns, and the reasons:
 *
 * - **No region is privileged.** Every one of them sizes, tucks and comes
 *   back the same way; the conversation is a peer like the rest (§12a,
 *   decided 2026-09-10 — the composer goes with it when it tucks, and a
 *   global compose binding is what brings it back, not an exception here).
 * - **A divider moves more than its two neighbours.** The side being pushed
 *   gives up space in order — the neighbour first, the region beyond it once
 *   the neighbour is at its floor — so growing one region does not shove its
 *   neighbour off the rail while the row still has room.
 * - **Past every floor is a tuck, not a clamp.** The region the drag is
 *   pressed against says so mid-gesture — it fades and prints *release to
 *   tuck* — and letting go puts it on the rail as a stub keeping its name,
 *   icon, key and live state.
 * - **One list, so nothing remounts.** Every region is rendered once, in the
 *   order given, whether it is in the row or on the rail; a tucked one is
 *   the same element wearing `hidden`. React reconciles it in place, so a
 *   draft, a scroll position and a running terminal survive the trip.
 * - **The gesture does not go through React.** A drag writes `flexGrow`
 *   straight to the elements and commits **once**, on release. `onLayout` is
 *   therefore a settled value: DK-08 can point it at the daemon without
 *   inventing a debouncer at the wrong layer.
 *
 * The layout is `{ sizes, tucked }` and may be lent from outside
 * (`layout` / `onLayout`); uncontrolled, the row keeps its own.
 */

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
import { Icon, type IconName } from "./icons"
import { FOCUS_RING, Kbd, StateDot, type DotState } from "./primitives"

/** One region of the row. `node` is mounted for as long as the region is in
 *  the row — tucked or not, it is the same element. */
export type DeskRegion = {
  readonly key: string
  /** The word on the stub, in the tooltip, and above it when stacked. */
  readonly name: string
  readonly icon: IconName
  /** The key that brings it back, drawn on the stub (e.g. `⌘P`). */
  readonly keyLabel?: string
  /** The width below which a drag tucks it instead of shrinking it. */
  readonly min?: number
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

/** A region's own floor when it names none. */
const DEFAULT_MIN = 260
/** The rail a tucked region stands on: 28px on the desk, 44 on touch (h7). */
const RAIL = "w-7"
const TOUCH_RAIL = "w-11"
/** Past this the stub is being dragged out, not pressed. */
const STUB_SLOP_PX = 7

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

/** The drag's arithmetic, kept out of the component so it can be read and
 *  tested on its own: the side being pushed gives up space in order, and
 *  the region the drag is pressed against is the one that *yields* once
 *  everything on that side is already at its floor. */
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

export function RegionRow({
  regions,
  layout: given,
  onLayout,
  touch = false,
  stacked: forceStacked = false,
  label = "Regions",
  className,
}: {
  readonly regions: readonly DeskRegion[]
  readonly layout?: RegionLayout
  /** The settled layout, on release — never mid-gesture. */
  readonly onLayout?: (layout: RegionLayout) => void
  /** Touch sizing: a wider rail and a 44px divider hit zone (DK-06). */
  readonly touch?: boolean
  /** Force the stacked column (the phone). The row also stacks itself when
   *  it is narrower than its open regions' floors together. */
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
  const minOf = useCallback(
    (key: string): number => regions.find((region) => region.key === key)?.min ?? DEFAULT_MIN,
    [regions],
  )

  const row = useRef<HTMLDivElement | null>(null)
  /* Which region says "release to tuck" right now: the only state a gesture
     writes, and it changes a handful of times rather than per event. */
  const [yielding, setYielding] = useState<string | null>(null)

  /* The row's own width, so it can stack itself when it is too narrow for
     its regions' floors — that decision belongs to the row, not to a media
     query about the window, because a desk is not the screen. */
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const element = row.current
    if (element === null || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver((entries) => {
      const measured = entries[0]?.contentRect.width
      if (measured !== undefined) setWidth(measured)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const floorSum = openKeys.reduce((sum, key) => sum + minOf(key), 0)
  const stacked = forceStacked || (width > 0 && openKeys.length > 1 && width < floorSum)

  const beginDrag = (index: number) => (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || row.current === null) return
    const sections = openKeys.map((key) => row.current?.querySelector<HTMLElement>(`[data-region="${key}"]`) ?? null)
    const widths = sections.map((section) => section?.getBoundingClientRect().width ?? 0)
    if (widths.some((one) => one <= 0)) return
    const mins = openKeys.map(minOf)
    const shares = openKeys.map((key) => shareOf(layoutRef.current, key))
    const total = widths.reduce((sum, one) => sum + one, 0)
    const share = shares.reduce((sum, one) => sum + one, 0)
    const from = event.clientX
    const pointer = event.pointerId
    event.preventDefault()

    /* The gesture writes flexGrow straight to the elements: the editor, the
       canvas and the conversation render zero times while the divider
       moves, and React hears about it once, on release. */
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
      const sized = resizeRow(widths, mins, index, moved.clientX - from)
      live = sized.widths
      const next = sized.yielding === null ? null : (openKeys[sized.yielding] ?? null)
      if (next !== pressed) {
        pressed = next
        setYielding(next)
      }
      if (frame === 0 && typeof requestAnimationFrame === "function") frame = requestAnimationFrame(paint)
      else if (typeof requestAnimationFrame !== "function") paint()
    }
    const finish = (commit: boolean) => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", stop)
      window.removeEventListener("keydown", escape)
      if (frame !== 0) cancelAnimationFrame(frame)
      setYielding(null)
      /* The inline sizes were the gesture's; React owns them again. */
      sections.forEach((section) => section?.style.removeProperty("flex-grow"))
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
    const escape = (key: KeyboardEvent) => {
      if (key.key === "Escape") finish(false)
    }
    window.addEventListener("pointermove", move, { passive: false })
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", stop)
    window.addEventListener("keydown", escape)
  }

  /* One list: a tucked region is the same element wearing `hidden`, so it is
     reconciled in place and nothing it holds is rebuilt. */
  const body = regions.map((region) => {
    const isTucked = layout.tucked.includes(region.key)
    return (
      <section
        key={region.key}
        {...(isTucked ? { hidden: true, "data-region-held": region.key } : { "data-region": region.key })}
        aria-label={region.name}
        style={isTucked || stacked ? undefined : { flexGrow: shareOf(layout, region.key) }}
        className={cx(
          "relative flex min-h-0 min-w-0 flex-col",
          stacked ? "flex-none" : "basis-0",
          yielding === region.key && "opacity-40 transition-opacity",
        )}
      >
        {/* Stacked, each region says its name once; in a row the hairline
            between them is the label, and the rail names what is tucked. */}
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

  if (stacked) {
    return (
      <div ref={row} role="group" aria-label={label} className={cx("flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto", className)} data-region-row="stacked">
        {body}
      </div>
    )
  }

  /* Region, divider, region, … then the tucked ones (hidden, in place), then
     the rail their stubs stand on. */
  const placed: ReactNode[] = []
  openKeys.forEach((key, index) => {
    placed.push(bodyOf(key))
    if (index === openKeys.length - 1) return
    placed.push(
      <span
        key={`divider-${key}`}
        role="separator"
        aria-orientation="vertical"
        aria-label={`Resize ${regions.find((region) => region.key === key)?.name ?? key}`}
        data-region-divider={key}
        onPointerDown={beginDrag(index)}
        onDoubleClick={() => settle(evenLayout(layout, keys))}
        className={cx(
          "relative z-[1] flex-none cursor-col-resize bg-line hover:bg-accent",
          touch ? "w-3" : "w-px",
          /* The hit zone is wider than the hairline at every size: a 1px
             target is not a target. */
          "after:absolute after:inset-y-0 after:-left-1 after:-right-1 after:content-['']",
          touch && "after:-left-4 after:-right-4",
        )}
      />,
    )
  })
  for (const key of tuckedKeys) placed.push(bodyOf(key))

  return (
    <div ref={row} role="group" aria-label={label} className={cx("flex min-h-0 min-w-0 flex-1", className)} data-region-row="row">
      {placed}
      {tuckedKeys.length === 0 ? null : (
        <div
          role="group"
          aria-label="Tucked regions"
          data-region-rail=""
          className={cx("flex flex-none flex-col items-center gap-2 border-l border-line bg-paper-deep py-2", touch ? TOUCH_RAIL : RAIL)}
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
                /* Dragging the stub off the rail is the same restore: past
                   the slop it comes back, without waiting for the release. */
                onPointerDown={(event) => {
                  const from = event.clientX
                  const pointer = event.pointerId
                  const done = () => {
                    window.removeEventListener("pointermove", out)
                    window.removeEventListener("pointerup", done)
                    window.removeEventListener("pointercancel", done)
                  }
                  function out(moved: PointerEvent) {
                    if (moved.pointerId !== pointer || Math.abs(moved.clientX - from) < STUB_SLOP_PX) return
                    done()
                    settle(restoreRegion(layoutRef.current, key, keys))
                  }
                  window.addEventListener("pointermove", out)
                  window.addEventListener("pointerup", done)
                  window.addEventListener("pointercancel", done)
                }}
                className={cx(
                  "flex w-full cursor-pointer flex-col items-center gap-1 border-0 bg-transparent py-1 text-muted hover:text-ink",
                  FOCUS_RING,
                )}
              >
                <Icon name={region.icon} size={touch ? 18 : 14} />
                {region.dot === undefined ? null : <StateDot state={region.dot} />}
                <span className="[writing-mode:vertical-rl] truncate text-eyebrow uppercase">{region.name}</span>
                {region.keyLabel === undefined ? null : <Kbd>{region.keyLabel}</Kbd>}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

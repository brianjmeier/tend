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
 *   draft, a running terminal and everything else the region holds survive
 *   the trip. `hidden` is a real `display:none` (DK-06): a tucked region is
 *   out of the tab order and out of the a11y tree, and paints nothing —
 *   what it costs is the scroll offset, which the browser drops with the
 *   box, and that is the right trade for a region that is not on screen.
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
  /** The same floor down the column (`axis="column"`, the iPad's portrait
   *  desk): a height, because the divider between two stacked regions moves
   *  in the other direction and a width says nothing about it. */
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

/** A region's own floor when it names none. */
const DEFAULT_MIN = 260
/** The same, down the column: a region wants fewer pixels of height than of
 *  width before it is better off on the rail. */
const DEFAULT_MIN_BLOCK = 200
/** The rail a tucked region stands on: 28px on the desk, 44 on touch (h7).
 *  Whenever the regions run downward — the iPad's column, the phone's
 *  stack — the rail lies along the foot instead, so the same two sizes are
 *  its height. */
const RAIL = "w-7"
const TOUCH_RAIL = "w-11"
const RAIL_BLOCK = "h-7"
const TOUCH_RAIL_BLOCK = "h-11"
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
  axis = "row",
  touch = false,
  stacked: forceStacked = false,
  label = "Regions",
  className,
}: {
  readonly regions: readonly DeskRegion[]
  readonly layout?: RegionLayout
  /** The settled layout, on release — never mid-gesture. */
  readonly onLayout?: (layout: RegionLayout) => void
  /** Which way the peers stand. `"row"` is the desk's: regions side by side,
   *  the rail at the right edge. `"column"` stands them one above another
   *  with the same dividers turned on their side and the rail at the foot —
   *  the iPad's portrait desk (DK-06), where 834px is one code line wide and
   *  a side-by-side squeeze buys nothing. It is not the phone's `stacked`,
   *  which scrolls and cannot be sized. */
  readonly axis?: "row" | "column"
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
  const down = axis === "column"
  /* Which coordinate the row runs along. Both gestures — the divider's drag
     and a stub dragged off the rail — read the pointer through this, so the
     axis is spelled once rather than at every `clientX`. */
  const at = useCallback(
    (point: { readonly clientX: number; readonly clientY: number }): number => (down ? point.clientY : point.clientX),
    [down],
  )
  const minOf = useCallback(
    (key: string): number => {
      const region = regions.find((candidate) => candidate.key === key)
      return down ? (region?.minBlock ?? DEFAULT_MIN_BLOCK) : (region?.min ?? DEFAULT_MIN)
    },
    [regions, down],
  )

  const row = useRef<HTMLDivElement | null>(null)
  /* Which region says "release to tuck" right now: the only state a gesture
     writes, and it changes a handful of times rather than per event. */
  const [yielding, setYielding] = useState<string | null>(null)

  /* The row's own width, so it can stack itself when it is too narrow for
     its regions' floors — that decision belongs to the row, not to a media
     query about the window, because a desk is not the screen. A column is
     already stacked, and measures nothing. */
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const element = row.current
    if (element === null || down || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver((entries) => {
      const measured = entries[0]?.contentRect.width
      if (measured !== undefined) setWidth(measured)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [down])
  const stacked =
    forceStacked || (!down && width > 0 && openKeys.length > 1 && width < openKeys.reduce((sum, key) => sum + minOf(key), 0))
  /* Both of the ways regions can run downward: the iPad's sized column and
     the phone's scrolling stack. What they share is where the rail goes and
     which way a stub's name reads. */
  const downward = down || stacked

  const beginDrag = (index: number) => (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || row.current === null) return
    const sections = openKeys.map((key) => row.current?.querySelector<HTMLElement>(`[data-region="${key}"]`) ?? null)
    /* One gesture, read along whichever axis the row runs: the arithmetic
       below is the same numbers either way. */
    const along = (rect: DOMRect): number => (down ? rect.height : rect.width)
    const widths = sections.map((section) => (section === null ? 0 : along(section.getBoundingClientRect())))
    if (widths.some((one) => one <= 0)) return
    const mins = openKeys.map(minOf)
    const shares = openKeys.map((key) => shareOf(layoutRef.current, key))
    const total = widths.reduce((sum, one) => sum + one, 0)
    const share = shares.reduce((sum, one) => sum + one, 0)
    const from = at(event)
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
    const finish = (commit: boolean) => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", stop)
      window.removeEventListener("keydown", escape)
      if (frame !== 0) cancelAnimationFrame(frame)
      setYielding(null)
      /* The inline sizes were the gesture's; hand the elements back to React
         at the shares it last RENDERED, so its own diff decides what to
         write next. Removing the property instead left a section at flex-grow
         0 wherever React saw no prop change to make — and an Escape or a
         pointercancel, which commit nothing, collapsed the whole row
         (review, #108). */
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
          "relative min-h-0 min-w-0 flex-col",
          /* `hidden` has to MEAN hidden: the attribute alone is a UA
             `display:none` rule, which a `flex` utility quietly outranks —
             so a tucked region used to stand at zero width, still in the
             tab order, still announced, and still painting anything of its
             own that escapes the box. DK-06 found it: a selection bubble in
             a tucked file region hung over the rail beside the board. */
          isTucked ? "hidden" : "flex",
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

  /* Region, divider, region, … then the tucked ones (hidden, in place), then
     the rail their stubs stand on.
     ONE structure for both layouts (review, #108). The stack used to be its
     own early return rendering `body` alone, so React reconciled an array of
     regions against this branch's `[placed, rail]` — two children against
     one — and threw the whole tree away. Crossing the width threshold, which
     a window resize does on its own, therefore remounted every region and
     took the drafts with it. That is the promise this primitive exists to
     make, so the two branches are now one: same container, same child slots,
     and only the classes and what goes in `placed` differ. */
  const placed: ReactNode[] = []
  openKeys.forEach((key, index) => {
    placed.push(bodyOf(key))
    /* Stacked there is nothing to drag: each region takes its own height. */
    if (stacked || index === openKeys.length - 1) return
    placed.push(
      <span
        key={`divider-${key}`}
        role="separator"
        aria-orientation={down ? "horizontal" : "vertical"}
        aria-label={`Resize ${regions.find((region) => region.key === key)?.name ?? key}`}
        data-region-divider={key}
        onPointerDown={beginDrag(index)}
        onDoubleClick={() => settle(evenLayout(layout, keys))}
        className={cx(
          "relative z-[1] flex-none bg-line hover:bg-accent",
          down ? "cursor-row-resize" : "cursor-col-resize",
          /* Drawn 12px on touch (the design record's §8), a hairline on the
             desk — thickness is across the axis it moves along. */
          down ? (touch ? "h-3" : "h-px") : touch ? "w-3" : "w-px",
          /* The hit zone is wider than the hairline at every size: a 1px
             target is not a target. On touch it is 44px deep. */
          "after:absolute after:content-['']",
          down
            ? cx("after:inset-x-0", touch ? "after:-top-4 after:-bottom-4" : "after:-top-1 after:-bottom-1")
            : cx("after:inset-y-0", touch ? "after:-left-4 after:-right-4" : "after:-left-1 after:-right-1"),
        )}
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
      data-region-row={stacked ? "stacked" : axis}
    >
      {placed}
      {tuckedKeys.length === 0 ? null : (
        <div
          role="group"
          aria-label="Tucked regions"
          data-region-rail=""
          /* The rail goes wherever the regions end: the right edge of a row,
             the foot of a column or a stack. In the phone's stack it also
             STICKS, because that one scrolls — otherwise a tucked board would
             be below the whole conversation. Without a rail in the stacked
             layout a tucked region had no way back at all (review, #108). */
          className={cx(
            "flex flex-none items-center gap-2 border-line bg-paper-deep",
            downward
              ? cx("flex-row justify-start border-t px-2", stacked && "sticky bottom-0 z-[2]", touch ? TOUCH_RAIL_BLOCK : RAIL_BLOCK)
              : cx("flex-col border-l py-2", touch ? TOUCH_RAIL : RAIL),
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
                /* Dragging the stub off the rail is the same restore: past
                   the slop it comes back, without waiting for the release. */
                onPointerDown={(event) => {
                  const from = at(event)
                  const pointer = event.pointerId
                  const done = () => {
                    window.removeEventListener("pointermove", out)
                    window.removeEventListener("pointerup", done)
                    window.removeEventListener("pointercancel", done)
                  }
                  function out(moved: PointerEvent) {
                    if (moved.pointerId !== pointer || Math.abs(at(moved) - from) < STUB_SLOP_PX) return
                    done()
                    settle(restoreRegion(layoutRef.current, key, keys))
                  }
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
                {/* The name reads along the rail: turned on its side beside a
                    row, upright under a column or a stack. */}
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

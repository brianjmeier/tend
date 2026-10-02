/**
 * The screen this renderer draws on — one read, one answer, spelled once.
 *
 * ONE code path (h7, ledger 178): desktop, tablet, phone, iOS and Android
 * render the same component tree; what differs is a WIDTH rule read here.
 * `kind`: phone under 700px (one screen at a time, stack navigation, the
 * sheet full screen), tablet 700–1099 (the sidebar as a slide-over, two
 * panes when they fit), desktop from 1100 (the sidebar beside N panes). `compact`: under
 * 1280 the sidebar folds to the rail while a session pane is open (T1: the
 * tablet landscape at 1180) — a desktop window that narrow does the same.
 *
 * JS owns the read; `installScreenMark` stamps `data-phone` / `data-tablet`
 * on <html> so the stylesheet's `phone:` / `tablet:` / `touch:` variants
 * (design-system.css) key on the same answer and never spell the predicate
 * a second time.
 */

import { useSyncExternalStore } from "react"

export const PHONE_MAX_WIDTH_PX = 699
export const TABLET_MAX_WIDTH_PX = 1099
export const COMPACT_MAX_WIDTH_PX = 1279
/** The renderer's two 480px pane floors; the actual pane still measures its
 * box before splitting. */
export const SPLIT_MIN_WIDTH_PX = 960
export const canSplitAt = (width: number): boolean => width >= SPLIT_MIN_WIDTH_PX

const PHONE_QUERY = `(max-width: ${PHONE_MAX_WIDTH_PX}px)`
const TABLET_QUERY = `(max-width: ${TABLET_MAX_WIDTH_PX}px)`
const COMPACT_QUERY = `(max-width: ${COMPACT_MAX_WIDTH_PX}px)`
const SPLIT_QUERY = `(min-width: ${SPLIT_MIN_WIDTH_PX}px)`

export type ScreenKind = "desktop" | "phone" | "tablet"

export interface Screen {
  readonly kind: ScreenKind
  /** The screen has room for two pane floors; the pane itself is measured
   * again before a particular split. */
  readonly canSplit: boolean
  /** A finger reads this screen — a phone's or an iPad's. The JS twin of the
   *  stylesheet's `touch:` variant (design-system.css), spelled here once so
   *  a component never re-derives it from `kind`. */
  readonly touch: boolean
  /** Under 1280: the sidebar folds while a session pane is open. */
  readonly compact: boolean
  /* There is deliberately no `portrait` here. It existed to tell the two
     iPads apart so the desk could stand its regions down at 834 and across
     at 1024 — a media query about the window standing in for the shape of a
     box. `RegionRow` measures its own box now (DK-11), which is the same
     answer where the desk IS the screen and the right one where it is not:
     Split View, Stage Manager, a detached window. Nothing else ever read
     the turn. */
}

/** The board companion (the whiteboard on a tablet or a phone): which
 *  palette the sheet wears. Absent is the desktop's — every tool, 33px
 *  presses, key hints. A touch hand gets 40px presses and no hints; the
 *  phone 44px cells, seven tools and a ⋯ sheet. */
export type BoardCompanion = "tablet" | "tablet-portrait" | "phone"

/** The companion a frame calls for. */
export const companionOf = ({
  width,
  height,
}: {
  readonly width: number
  readonly height: number
}): BoardCompanion =>
  width <= PHONE_MAX_WIDTH_PX ? "phone" : height > width ? "tablet-portrait" : "tablet"

/** The kind a width falls in (pure, for tests and the harness). */
export const screenKindOf = (width: number): ScreenKind =>
  width <= PHONE_MAX_WIDTH_PX ? "phone" : width <= TABLET_MAX_WIDTH_PX ? "tablet" : "desktop"

/* One MediaQueryList per query, made once — every consumer reads `.matches`
   off the same object and subscribes to it. A test that swaps
   `window.matchMedia` gets fresh lists: the cache is keyed on the function
   it was built from. */
const lists = new Map<string, { by: typeof window.matchMedia; list: MediaQueryList }>()

const mediaQuery = (query: string): MediaQueryList | undefined => {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return undefined
  }
  const held = lists.get(query)
  if (held !== undefined && held.by === window.matchMedia) return held.list
  const list = window.matchMedia(query)
  lists.set(query, { by: window.matchMedia, list })
  return list
}

const subscribeTo =
  (query: string) =>
  (listener: () => void): (() => void) => {
    const list = mediaQuery(query)
    if (list === undefined) return () => {}
    list.addEventListener("change", listener)
    return () => list.removeEventListener("change", listener)
  }

const subscribeScreen = (listener: () => void): (() => void) => {
  const stops = [PHONE_QUERY, TABLET_QUERY, COMPACT_QUERY, SPLIT_QUERY].map((query) => subscribeTo(query)(listener))
  return () => {
    for (const stop of stops) stop()
  }
}

/* ONE object per answer, kept until the answer changes: `readScreen` IS the
   `useSyncExternalStore` snapshot, called on every render of every consumer
   (a hundred-row list among them), and a fresh object each read would loop.
   There is only ever one live answer, so the last one is the whole cache —
   no key to build, no table to grow with the next field. A phone or a
   tablet is always compact; only a desktop window narrows. */
const DESKTOP: Screen = Object.freeze({ kind: "desktop", touch: false, compact: false, canSplit: true })
let last: Screen = DESKTOP
const screenOf = (kind: ScreenKind, compact: boolean, canSplit: boolean): Screen => {
  if (last.kind === kind && last.compact === compact && last.canSplit === canSplit) return last
  last = Object.freeze({ kind, touch: kind !== "desktop", compact, canSplit })
  return last
}

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)"

/** The person asked for less motion — read off the same cached list the
 *  screen keys use, so a test that swaps `window.matchMedia` is honoured
 *  here too. */
export const reducedMotionIsRequested = (): boolean => mediaQuery(REDUCED_MOTION_QUERY)?.matches === true

/** Hear the preference change — one listener on the one cached list per
 *  subscriber, removed by the returned function. */
export const subscribeReducedMotion = subscribeTo(REDUCED_MOTION_QUERY)

/** Whether the viewer wants motion, heard live. */
export const useWantsMotion = (): boolean => !useSyncExternalStore(subscribeReducedMotion, reducedMotionIsRequested, () => false)

export const readScreen = (): Screen => {
  const matches = (query: string): boolean => mediaQuery(query)?.matches === true
  if (matches(PHONE_QUERY)) return screenOf("phone", true, false)
  if (matches(TABLET_QUERY)) return screenOf("tablet", true, matches(SPLIT_QUERY))
  return screenOf("desktop", matches(COMPACT_QUERY), true)
}

export const useScreen = (): Screen =>
  useSyncExternalStore(subscribeScreen, readScreen, () => DESKTOP)

/** Stamps `data-phone` / `data-tablet` on the document root from the same
 *  read, now and on every change — the stylesheet's only screen keys.
 *  Returns the uninstall. */
export const installScreenMark = (): (() => void) => {
  const stamp = (): void => {
    const { kind } = readScreen()
    const root = document.documentElement
    if (kind === "phone") root.dataset.phone = ""
    else delete root.dataset.phone
    if (kind === "tablet") root.dataset.tablet = ""
    else delete root.dataset.tablet
  }
  stamp()
  return subscribeScreen(stamp)
}

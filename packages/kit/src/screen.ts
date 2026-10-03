
import { useSyncExternalStore } from "react"

export const PHONE_MAX_WIDTH_PX = 699
export const TABLET_MAX_WIDTH_PX = 1099
export const COMPACT_MAX_WIDTH_PX = 1279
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
}

export type BoardCompanion = "tablet" | "tablet-portrait" | "phone"

export const companionOf = ({
  width,
  height,
}: {
  readonly width: number
  readonly height: number
}): BoardCompanion =>
  width <= PHONE_MAX_WIDTH_PX ? "phone" : height > width ? "tablet-portrait" : "tablet"

export const screenKindOf = (width: number): ScreenKind =>
  width <= PHONE_MAX_WIDTH_PX ? "phone" : width <= TABLET_MAX_WIDTH_PX ? "tablet" : "desktop"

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

const DESKTOP: Screen = Object.freeze({ kind: "desktop", touch: false, compact: false, canSplit: true })
let last: Screen = DESKTOP
const screenOf = (kind: ScreenKind, compact: boolean, canSplit: boolean): Screen => {
  if (last.kind === kind && last.compact === compact && last.canSplit === canSplit) return last
  last = Object.freeze({ kind, touch: kind !== "desktop", compact, canSplit })
  return last
}

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)"

export const reducedMotionIsRequested = (): boolean => mediaQuery(REDUCED_MOTION_QUERY)?.matches === true

export const subscribeReducedMotion = subscribeTo(REDUCED_MOTION_QUERY)

export const useWantsMotion = (): boolean => !useSyncExternalStore(subscribeReducedMotion, reducedMotionIsRequested, () => false)

export const readScreen = (): Screen => {
  const matches = (query: string): boolean => mediaQuery(query)?.matches === true
  if (matches(PHONE_QUERY)) return screenOf("phone", true, false)
  if (matches(TABLET_QUERY)) return screenOf("tablet", true, matches(SPLIT_QUERY))
  return screenOf("desktop", matches(COMPACT_QUERY), true)
}

export const useScreen = (): Screen =>
  useSyncExternalStore(subscribeScreen, readScreen, () => DESKTOP)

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

/**
 * The screen this renderer draws on — one read, one answer, spelled once.
 *
 * `phone`: the board is drawn as the phone draws it — one column, three
 * depths — under the phone's shell (main-mobile.tsx marks the document) and,
 * for any renderer, under a phone-narrow viewport, so the vite harness at
 * 390px proves the same layout the daemon-served page shows. `tablet`: the
 * phone's shell with the room for two columns — Home's rows beside the
 * chosen context. `companionOf`: which palette a whiteboard wears on a touch
 * screen, from a frame's own size (a phone under 720px, a rail when the
 * tablet stands taller than wide, the foot palette otherwise).
 *
 * JS owns the read; `installScreenMark` stamps `data-phone` on <html> so
 * the stylesheet keys on the same answer and never spells the predicate a
 * second time.
 */

import { useSyncExternalStore } from "react"

export const PHONE_VIEWPORT_QUERY = "(max-width: 719px)"
export const TABLET_VIEWPORT_QUERY = "(min-width: 720px)"

/** The one breakpoint every phone/tablet decision shares. */
export const PHONE_MAX_WIDTH_PX = 719

export type ScreenKind = "desktop" | "phone" | "tablet"

export interface Screen {
  readonly kind: ScreenKind
  /** The phone's composition stands (the tablet included). */
  readonly phone: boolean
  /** Two columns' worth of the phone's shell. */
  readonly tablet: boolean
}

/** The board companion (the whiteboard on a tablet or a phone): which
 *  palette the sheet wears. Absent is the desktop's — every tool, 33px
 *  presses, key hints. A touch hand gets 44px presses and no hints; the
 *  phone keeps only Select and the pencil. */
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

const phoneShell = (): boolean =>
  typeof document !== "undefined" &&
  document.documentElement.dataset.shell === "mobile"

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

const subscribePhone = subscribeTo(PHONE_VIEWPORT_QUERY)
const subscribeTablet = subscribeTo(TABLET_VIEWPORT_QUERY)

const subscribeScreen = (listener: () => void): (() => void) => {
  const stopPhone = subscribePhone(listener)
  const stopTablet = subscribeTablet(listener)
  return () => {
    stopPhone()
    stopTablet()
  }
}

const DESKTOP: Screen = { kind: "desktop", phone: false, tablet: false }
const PHONE: Screen = { kind: "phone", phone: true, tablet: false }
const TABLET: Screen = { kind: "tablet", phone: true, tablet: true }

export const readScreen = (): Screen => {
  const shell = phoneShell()
  if (shell && mediaQuery(TABLET_VIEWPORT_QUERY)?.matches === true) return TABLET
  if (shell || mediaQuery(PHONE_VIEWPORT_QUERY)?.matches === true) return PHONE
  return DESKTOP
}

export const useScreen = (): Screen =>
  useSyncExternalStore(subscribeScreen, readScreen, () => DESKTOP)

/** Stamps `data-phone` on the document root from the same read, now and on
 *  every change — the stylesheet's only phone key. Returns the uninstall. */
export const installScreenMark = (): (() => void) => {
  const stamp = (): void => {
    if (readScreen().phone) document.documentElement.dataset.phone = ""
    else delete document.documentElement.dataset.phone
  }
  stamp()
  return subscribeScreen(stamp)
}

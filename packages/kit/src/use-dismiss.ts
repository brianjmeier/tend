/**
 * A menu or popover closes on a press outside it or on Esc (h3: Esc
 * follows focus — with a menu open it closes that first). The element is
 * whatever the caller renders; a press inside it is the caller's. A layer
 * inside it that holds its own Escape — a field being filled, marked
 * `data-holds-escape` — hears an Escape pressed within it first; the
 * overlay closes on the next.
 *
 * The same file holds the overlays' focus contract (ledger 15, UX-07):
 * an overlay remembers what opened it, takes focus as it opens, keeps Tab
 * inside itself, and hands focus back to its opener when it leaves —
 * unless a pick already moved focus into what it opened (a pane, a
 * field); then that focus stands. Menu, Palette, Confirm and the phone's
 * sheets all speak it; a shell hanging one needs no focus code of its own.
 */

import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react"

/**
 * The inside predicate of a menu that is only ever drawn as the phone's
 * sheet (a MenuButton, the strip's ⋯): the sheet is the hook's own rule
 * below, and the caller has nothing else a press could land on.
 */
export const nothingBesidesTheSheet = (): boolean => false

export const useDismiss = (
  open: boolean,
  inside: (target: EventTarget | null) => boolean,
  onDismiss: () => void,
): void => {
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      /* A sheet's scrim (the phone's menus) is outside whatever it wraps;
         the sheet itself is inside it, wherever the kit drew it. On the
         phone a Menu portals its sheet to the body (ledger 283), so a
         finger on a row lands outside the caller's own ref in the DOM —
         read as an outside press, the sheet left before the row's click
         could run (UX-20). The sheet is the menu wherever it is drawn. */
      const scrim = target instanceof Element && target.closest("[data-scrim]") !== null
      const sheet = target instanceof Element && target.closest("[data-menu-sheet]") !== null
      const ownTrigger = target instanceof Element && target.closest("[data-menu-trigger]") !== null
      if (scrim || (!ownTrigger && !sheet && !inside(target))) onDismiss()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      const holder = event.target instanceof Element ? event.target.closest("[data-holds-escape]") : null
      if (holder !== null && inside(holder)) return
      event.preventDefault()
      event.stopPropagation()
      onDismiss()
    }
    document.addEventListener("pointerdown", onPointerDown, true)
    document.addEventListener("keydown", onKeyDown, true)
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true)
      document.removeEventListener("keydown", onKeyDown, true)
    }
  }, [open, inside, onDismiss])
}

/* ——— the focus contract ——— */

const FOCUSABLE =
  'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [href], [tabindex]:not([tabindex="-1"])'

/** What Tab can reach inside a container, in document order. */
export const focusablesIn = (container: HTMLElement): readonly HTMLElement[] =>
  [...container.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (item) => item.closest("[hidden]") === null && item.closest('[aria-hidden="true"]') === null,
  )

/** Focus rests nowhere in particular: on the body, on nothing, or on an
 *  element that has left the document (an overlay that just closed). */
export const focusIsDropped = (): boolean => {
  const active = document.activeElement
  return active === null || active === document.body || !active.isConnected
}

/**
 * Remembers what had focus when the overlay mounted and, when the overlay
 * unmounts with focus dropped, hands it back. A pick that moved focus into
 * what it opened keeps that focus: the hook never takes it away from a
 * living element.
 *
 * Two readings of the opener, because the app's every Confirm is hung
 * from a menu row that leaves in the same commit: at render the row still
 * has focus (and is dead by the time the dialog closes); after commit the
 * closing menu's own cleanup has handed focus back to the ⋯ that hung it.
 * The first reading wins when it is still there (a live button, the ⌘K
 * key's field); the second stands in when it is not.
 */
export const useRestoreFocus = (enabled = true): void => {
  /* Read at mount, before anything inside the overlay (autoFocus, the
     first menu item) takes focus itself. */
  const [opener] = useState<Element | null>(() => (enabled && typeof document !== "undefined" ? document.activeElement : null))
  /* Read once committed — a passive effect, so a sibling overlay leaving
     in this commit has already restored its own opener — and before this
     overlay's own effect moves focus in (useOverlayFocus declares it after). */
  const fallback = useRef<Element | null>(null)
  useEffect(() => {
    if (!enabled) return
    const active = document.activeElement
    fallback.current = active !== null && active !== document.body ? active : null
    /* Once, as the overlay mounts. */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(
    () => () => {
      if (!focusIsDropped()) return
      const target = [opener, fallback.current].find((item) => item instanceof HTMLElement && item.isConnected)
      if (target instanceof HTMLElement) target.focus()
    },
    [opener],
  )
}

/** Keeps Tab cycling inside a container; call from its onKeyDown. */
export const trapTabKey = (event: ReactKeyboardEvent<HTMLElement>, container: HTMLElement): void => {
  if (event.key !== "Tab") return
  const items = focusablesIn(container)
  const first = items[0]
  const last = items[items.length - 1]
  if (first === undefined || last === undefined) {
    /* Nothing to reach: Tab stays on the overlay rather than leaving it. */
    event.preventDefault()
    return
  }
  const active = document.activeElement
  if (!container.contains(active)) {
    event.preventDefault()
    first.focus()
    return
  }
  if (event.shiftKey && active === first) {
    event.preventDefault()
    last.focus()
    return
  }
  if (!event.shiftKey && active === last) {
    event.preventDefault()
    first.focus()
  }
}

/**
 * The whole contract on one root: the opener remembered, focus moved in as
 * the overlay mounts (to the first match of `into`, else the root itself),
 * Tab kept inside, focus handed back when the overlay leaves. Returns the
 * root's onKeyDown. `enabled` false is an overlay drawn at rest (the design
 * sheet): it neither takes nor returns focus.
 */
export const useOverlayFocus = (
  root: RefObject<HTMLElement | null>,
  { into, enabled = true }: { readonly into?: string; readonly enabled?: boolean } = {},
): ((event: ReactKeyboardEvent<HTMLElement>) => void) => {
  useRestoreFocus(enabled)
  useEffect(() => {
    if (!enabled) return
    const element = root.current
    if (element === null) return
    const target = into === undefined ? null : [...element.querySelectorAll<HTMLElement>(into)].find((item) => !(item as HTMLButtonElement).disabled)
    ;(target ?? element).focus()
    /* Once, as the overlay mounts: what stands open keeps its own focus. */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return useCallback(
    (event: ReactKeyboardEvent<HTMLElement>) => {
      if (root.current !== null) trapTabKey(event, root.current)
    },
    [root],
  )
}

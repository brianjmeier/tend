
import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react"

export const nothingBesidesTheSheet = (): boolean => false

type Standing = {
  readonly order: number
  readonly inside: (target: EventTarget | null) => boolean
  readonly onDismiss: () => void
}

const standing: Standing[] = []
let mounted = 0

const onEscape = (event: KeyboardEvent): void => {
  if (event.key !== "Escape") return
  let owner = standing.at(-1)
  for (let index = standing.length - 1; index >= 0; index -= 1) {
    if (standing[index]!.inside(event.target)) {
      owner = standing[index]
      break
    }
  }
  if (owner === undefined) return
  const holder = event.target instanceof Element ? event.target.closest("[data-holds-escape]") : null
  if (holder !== null && owner.inside(holder)) return
  event.preventDefault()
  event.stopPropagation()
  owner.onDismiss()
}

export const useDismiss = (
  open: boolean,
  inside: (target: EventTarget | null) => boolean,
  onDismiss: () => void,
): void => {
  const [order] = useState(() => (mounted += 1))
  useEffect(() => {
    if (!open) return
    const entry: Standing = { order, inside, onDismiss }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null
      const scrim = target !== null && target.closest("[data-scrim]") !== null
      const sheet = target !== null && target.closest("[data-menu-sheet]") !== null
      if (scrim || sheet) {
        if (standing.at(-1) === entry && scrim) onDismiss()
        return
      }
      const ownTrigger = target !== null && target.closest("[data-menu-trigger]") !== null
      if (!ownTrigger && !inside(event.target)) onDismiss()
    }
    const at = standing.findIndex((other) => other.order > order)
    standing.splice(at === -1 ? standing.length : at, 0, entry)
    if (standing.length === 1) document.addEventListener("keydown", onEscape, true)
    document.addEventListener("pointerdown", onPointerDown, true)
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true)
      standing.splice(standing.indexOf(entry), 1)
      if (standing.length === 0) document.removeEventListener("keydown", onEscape, true)
    }
  }, [open, order, inside, onDismiss])
}


const FOCUSABLE =
  'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [href], [tabindex]:not([tabindex="-1"])'

export const focusablesIn = (container: HTMLElement): readonly HTMLElement[] =>
  [...container.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (item) => item.closest("[hidden]") === null && item.closest('[aria-hidden="true"]') === null,
  )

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
  const [opener] = useState<Element | null>(() => (enabled && typeof document !== "undefined" ? document.activeElement : null))
  const fallback = useRef<Element | null>(null)
  useEffect(() => {
    if (!enabled) return
    const active = document.activeElement
    fallback.current = active !== null && active !== document.body ? active : null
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
  }, [])
  return useCallback(
    (event: ReactKeyboardEvent<HTMLElement>) => {
      if (root.current !== null) trapTabKey(event, root.current)
    },
    [root],
  )
}

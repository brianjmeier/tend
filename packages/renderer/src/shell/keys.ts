/**
 * The shell's keyboard, as one pure map (h2, h3 KEY SCOPE).
 *
 * ⌘ chords fire from anywhere except where a surface owns its keys (the
 * terminal, a dialog — the caller says so). A bare letter (R, B) fires
 * only while focus is outside an editable field: the composer, a rename,
 * the palette, a filter. ⌘⇧B toggles the sheet from anywhere. Esc is not
 * here: it follows focus and every surface answers its own. ⌫ / ⌦ archive
 * only while a session row holds focus (WK-03) — the caller says so — and
 * stay inert everywhere else.
 */

export type ShellCommand =
  | { readonly kind: "palette" }
  | { readonly kind: "sidebar" }
  | { readonly kind: "split"; readonly edge: "right" | "bottom" }
  | { readonly kind: "close-tab" }
  | { readonly kind: "focus-pane"; readonly index: number }
  | { readonly kind: "tab"; readonly delta: 1 | -1 }
  | { readonly kind: "sheet" }
  | { readonly kind: "archive" }
  | { readonly kind: "rename" }
  /** ⌘, — the Settings page (macOS's convention; Brian, ledger 5d8c85d5). */
  | { readonly kind: "settings" }
  /** ⌘⇧R — Reload contexts (the ⌘K verb's key). */
  | { readonly kind: "reload" }
  /** ⌘[ / ⌘] — the focused pane's trail (page 5 G21). */
  | { readonly kind: "history"; readonly delta: -1 | 1 }

export type KeyFacts = {
  readonly key: string
  readonly metaKey: boolean
  readonly ctrlKey: boolean
  readonly shiftKey: boolean
  readonly altKey: boolean
}

/** Whether typing lands in this element: a field, or anything editable. */
export const isEditable = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  return target.closest("input, textarea, select, [contenteditable]") !== null
}

/** Whether a bare letter belongs to this element: an editable field, or a
 *  pi ask's option cards (their letters are ordinals; while one has focus no
 *  letter reaches the shell's R / B — ledger 74). ⌘ chords still pass. */
export const ownsLetters = (target: EventTarget | null): boolean =>
  isEditable(target) || (target instanceof HTMLElement && target.closest("[data-ask]") !== null)

/** ⌘K, ⌘⇧B, ⌘, and ⌘⇧R reach the shell from any surface, even one that
 *  owns its keys (h3); read off the raw event, not the command a bare B also
 *  maps to. ⌘⇧R must never fall through: the webview would reload. */
export const escapesOwnedSurface = (event: KeyFacts): boolean => {
  const cmd = event.metaKey || event.ctrlKey
  const key = event.key.toLowerCase()
  return (
    cmd &&
    !event.altKey &&
    ((key === "k" && !event.shiftKey) || (key === "b" && event.shiftKey) || (key === "," && !event.shiftKey) || (key === "r" && event.shiftKey))
  )
}

export const shellCommandOf = (
  event: KeyFacts,
  editable: boolean,
  /** The focused pane's sheet is open: its tool letters (R = rectangle,
   *  h4) win over the header's bare R. */
  sheetOpen = false,
  /** A session row holds keyboard focus (WK-03): a bare ⌫ / ⌦ archives it,
   *  with the same undo as ⌘E; Kill stays in the menu. */
  rowFocused = false,
): ShellCommand | null => {
  const cmd = event.metaKey || event.ctrlKey
  if (event.altKey) return null
  if (cmd) {
    const key = event.key.toLowerCase()
    if (event.shiftKey) {
      /* Shift+\ reports "|" on most layouts. */
      if (key === "\\" || key === "|") return { kind: "split", edge: "bottom" }
      if (key === "b") return { kind: "sheet" }
      if (key === "]" || key === "}") return { kind: "tab", delta: 1 }
      if (key === "[" || key === "{") return { kind: "tab", delta: -1 }
      if (key === "r") return { kind: "reload" }
      return null
    }
    if (key === "k") return { kind: "palette" }
    if (key === "b") return { kind: "sidebar" }
    if (key === "\\") return { kind: "split", edge: "right" }
    if (key === "w") return { kind: "close-tab" }
    if (key === "e") return { kind: "archive" }
    if (key === ",") return { kind: "settings" }
    if (key === "[") return { kind: "history", delta: -1 }
    if (key === "]") return { kind: "history", delta: 1 }
    if (/^[1-9]$/.test(key)) return { kind: "focus-pane", index: Number(key) - 1 }
    return null
  }
  if (editable || event.shiftKey) return null
  if ((event.key === "Backspace" || event.key === "Delete") && rowFocused) return { kind: "archive" }
  if ((event.key === "r" || event.key === "R") && !sheetOpen) return { kind: "rename" }
  if (event.key === "b" || event.key === "B") return { kind: "sheet" }
  return null
}

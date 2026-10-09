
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
  | { readonly kind: "settings" }
  | { readonly kind: "reload" }
  | { readonly kind: "history"; readonly delta: -1 | 1 }
  | { readonly kind: "place"; readonly delta: -1 | 1 }

export type KeyFacts = {
  readonly key: string
  readonly metaKey: boolean
  readonly ctrlKey: boolean
  readonly shiftKey: boolean
  readonly altKey: boolean
}

export const isEditable = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  return target.closest("input, textarea, select, [contenteditable]") !== null
}

export const writesText = (target: EventTarget | null): boolean => {
  const node = target as Partial<HTMLElement> | null
  return node?.tagName === "TEXTAREA" || node?.isContentEditable === true
}

export const ownsLetters = (target: EventTarget | null): boolean =>
  isEditable(target) || (target instanceof HTMLElement && target.closest("[data-ask]") !== null)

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
  sheetOpen = false,
  rowFocused = false,
): ShellCommand | null => {
  const cmd = event.metaKey || event.ctrlKey
  if (event.altKey) {
    if (cmd || event.shiftKey || editable) return null
    if (event.key === "ArrowLeft") return { kind: "place", delta: -1 }
    if (event.key === "ArrowRight") return { kind: "place", delta: 1 }
    return null
  }
  if (cmd) {
    const key = event.key.toLowerCase()
    if (event.shiftKey) {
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

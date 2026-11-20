import type { ComposerCommand } from "../composer/keys"

export type ShellCommand =
  | { readonly kind: "palette" }
  | { readonly kind: "tree" }
  | { readonly kind: "split"; readonly edge: "right" | "bottom" }
  | { readonly kind: "close-tab" }
  | { readonly kind: "focus-pane"; readonly index: number }
  | { readonly kind: "tab"; readonly delta: 1 | -1 }
  | { readonly kind: "history"; readonly delta: -1 | 1 }
  | { readonly kind: "beside" }
  | { readonly kind: "archive" }
  | { readonly kind: "rename" }
  | { readonly kind: "settings" }
  | { readonly kind: "reload" }
  | { readonly kind: "composer"; readonly command: ComposerCommand }

export type KeyFacts = {
  readonly key: string
  readonly metaKey: boolean
  readonly ctrlKey: boolean
  readonly shiftKey: boolean
  readonly altKey: boolean
  readonly repeat: boolean
}

export type Mods = "⌘" | "⌘⇧" | "⌥" | "none"

export type Chord = { readonly mods: Mods; readonly keys: readonly string[]; readonly printed: string }

export type Reach = "anywhere" | "page" | "page-or-palette" | "no-text" | "row" | "box" | "conversation"

export type KeyGroup = "Shell" | "Garden" | "Composer"

export type Shortcut = {
  readonly keys: Chord
  readonly group: KeyGroup
  readonly words: string
  readonly reach: Reach
  readonly command: (key: string) => ShellCommand
}

const chord = (mods: Mods, printed: string, keys: readonly string[]): Chord => ({ mods, keys, printed })

const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"]

const composer =
  (command: ComposerCommand) =>
  (): ShellCommand => ({ kind: "composer", command })

export const COMPOSER_KEYS: readonly Shortcut[] = [
  { keys: chord("none", "↵", ["enter"]), group: "Composer", words: "Send now, into the run if one is live", reach: "box", command: composer({ kind: "send" }) },
  { keys: chord("⌘", "⌘↵", ["enter"]), group: "Composer", words: "Send after the run", reach: "box", command: composer({ kind: "follow-up" }) },
  { keys: chord("none", "Tab", ["tab"]), group: "Composer", words: "Queue after the live run", reach: "box", command: composer({ kind: "queue" }) },
  { keys: chord("⌘", "⌘S", ["s"]), group: "Composer", words: "Stash the draft, or bring the latest back", reach: "box", command: composer({ kind: "stash" }) },
  { keys: chord("none", "↑", ["arrowup"]), group: "Composer", words: "Earlier message you sent", reach: "box", command: composer({ kind: "history", delta: -1 }) },
  { keys: chord("none", "↓", ["arrowdown"]), group: "Composer", words: "Later message, then your draft", reach: "box", command: composer({ kind: "history", delta: 1 }) },
  { keys: chord("⌥", "⌥↑", ["arrowup"]), group: "Composer", words: "Raise the effort", reach: "box", command: composer({ kind: "effort", delta: 1 }) },
  { keys: chord("⌥", "⌥↓", ["arrowdown"]), group: "Composer", words: "Lower the effort", reach: "box", command: composer({ kind: "effort", delta: -1 }) },
  { keys: chord("none", "Esc", ["escape"]), group: "Composer", words: "Stop the run", reach: "conversation", command: composer({ kind: "abort" }) },
]

const SHELL_KEYS: readonly Shortcut[] = [
  { keys: chord("⌘", "⌘K", ["k"]), group: "Shell", words: "Jump to…", reach: "page-or-palette", command: () => ({ kind: "palette" }) },
  { keys: chord("⌘", "⌘B", ["b"]), group: "Shell", words: "Hide or show the gardens", reach: "page", command: () => ({ kind: "tree" }) },
  { keys: chord("⌘", "⌘\\", ["\\"]), group: "Shell", words: "Split right", reach: "page", command: () => ({ kind: "split", edge: "right" }) },
  { keys: chord("⌘⇧", "⌘⇧\\", ["\\", "|"]), group: "Shell", words: "Split down", reach: "page", command: () => ({ kind: "split", edge: "bottom" }) },
  { keys: chord("⌘", "⌘W", ["w"]), group: "Shell", words: "Close tab", reach: "page", command: () => ({ kind: "close-tab" }) },
  { keys: chord("⌘", "⌘1…9", DIGITS), group: "Shell", words: "Focus pane", reach: "page", command: (key) => ({ kind: "focus-pane", index: Number(key) - 1 }) },
  { keys: chord("⌘⇧", "⌘⇧]", ["]", "}"]), group: "Shell", words: "Next tab", reach: "page", command: () => ({ kind: "tab", delta: 1 }) },
  { keys: chord("⌘⇧", "⌘⇧[", ["[", "{"]), group: "Shell", words: "Previous tab", reach: "page", command: () => ({ kind: "tab", delta: -1 }) },
  { keys: chord("⌘", "⌘[", ["["]), group: "Shell", words: "Back", reach: "page", command: () => ({ kind: "history", delta: -1 }) },
  { keys: chord("⌘", "⌘]", ["]"]), group: "Shell", words: "Forward", reach: "page", command: () => ({ kind: "history", delta: 1 }) },
  { keys: chord("⌘", "⌘↵", ["enter"]), group: "Shell", words: "Open beside", reach: "row", command: () => ({ kind: "beside" }) },
  { keys: chord("⌘", "⌘E", ["e"]), group: "Shell", words: "Archive", reach: "page", command: () => ({ kind: "archive" }) },
  { keys: chord("none", "⌫ · ⌦", ["backspace", "delete"]), group: "Shell", words: "Archive the focused row", reach: "row", command: () => ({ kind: "archive" }) },
  { keys: chord("⌘", "⌘,", [","]), group: "Shell", words: "Settings", reach: "anywhere", command: () => ({ kind: "settings" }) },
  { keys: chord("⌘⇧", "⌘⇧R", ["r"]), group: "Shell", words: "Reload Tend", reach: "anywhere", command: () => ({ kind: "reload" }) },
  { keys: chord("none", "R", ["r"]), group: "Garden", words: "Rename", reach: "no-text", command: () => ({ kind: "rename" }) },
]

export const SHORTCUTS: readonly Shortcut[] = [...SHELL_KEYS, ...COMPOSER_KEYS]

export type KeyRow = Pick<Shortcut, "keys" | "group" | "words">

const LISTED_ONLY: readonly KeyRow[] = [
  { keys: chord("none", "⇧↵", []), group: "Composer", words: "New line" },
  { keys: chord("none", "/", []), group: "Composer", words: "Commands" },
]

export const KEY_ROWS: readonly KeyRow[] = [...SHORTCUTS, ...LISTED_ONLY]

export const KEY_GROUPS: readonly KeyGroup[] = ["Shell", "Garden", "Composer"]

const REPEATS: ReadonlySet<ShellCommand["kind"]> = new Set(["tab", "history"])

export const isEditable = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  return target.closest("input, textarea, select, [contenteditable]") !== null
}

export const writesText = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false
  return target.tagName === "TEXTAREA" || target.isContentEditable
}

export const ownsLetters = (target: EventTarget | null): boolean => isEditable(target) || (target instanceof HTMLElement && target.closest("[data-ask]") !== null)

export const escapesOwnedSurface = (shortcut: Shortcut): boolean => shortcut.reach === "anywhere"

export type Owner = "page" | "palette" | "dialog"

export type Where = { readonly letters: boolean; readonly owner: Owner; readonly row: boolean }

export const modsOf = (event: Pick<KeyFacts, "metaKey" | "ctrlKey" | "shiftKey" | "altKey">): Mods | null => {
  if (event.altKey) return event.metaKey || event.ctrlKey || event.shiftKey ? null : "⌥"
  if (event.metaKey || event.ctrlKey) return event.shiftKey ? "⌘⇧" : "⌘"
  return event.shiftKey ? null : "none"
}

const reaches = (reach: Reach, where: Where): boolean => {
  if (reach === "box" || reach === "conversation") return false
  if (reach === "anywhere") return true
  if (reach === "page-or-palette") return where.owner !== "dialog"
  if (where.owner !== "page") return false
  if (reach === "page") return true
  if (where.letters) return false
  return reach === "no-text" || where.row
}

export const shortcutOf = (event: KeyFacts): Shortcut | null => {
  const mods = modsOf(event)
  const key = event.key.toLowerCase()
  return mods === null ? null : (SHELL_KEYS.find((each) => each.keys.mods === mods && each.keys.keys.includes(key)) ?? null)
}

export const shellCommandOf = (event: KeyFacts, where: Where): ShellCommand | null => {
  const shortcut = shortcutOf(event)
  if (shortcut === null || !reaches(shortcut.reach, where)) return null
  const command = shortcut.command(event.key.toLowerCase())
  return event.repeat && !REPEATS.has(command.kind) ? null : command
}

export const printedFor = (kind: ShellCommand["kind"]): string | null => SHORTCUTS.find((each) => each.command(each.keys.keys[0]!).kind === kind)?.keys.printed ?? null

export const ownerOf = (target: EventTarget | null): Owner => {
  if (!(target instanceof Element)) return modalOpen()
  if (target.closest("[data-palette]") !== null) return "palette"
  if (target.closest('[role="alertdialog"], [aria-modal="true"], [data-terminal]') !== null) return "dialog"
  return modalOpen()
}

const modalOpen = (): Owner => {
  const modals = [...document.querySelectorAll('[aria-modal="true"]')]
  if (modals.some((dialog) => dialog.closest("[data-palette]") === null)) return "dialog"
  return modals.length > 0 ? "palette" : "page"
}

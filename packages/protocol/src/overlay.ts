export const OVERLAY_ON_SETTING = "overlay.on"
export const OVERLAY_KEYS_SETTING = "overlay.keys"

export const MODIFIERS = ["Control", "Option", "Shift", "Command"] as const

export type Modifier = (typeof MODIFIERS)[number]

export type Keys = { readonly modifiers: readonly Modifier[]; readonly key: string }

export const OVERLAY_KEYS_DEFAULT: Keys = { modifiers: ["Control", "Option"], key: "Space" }

const command = (key: string, ...more: readonly Modifier[]): Keys => ({ modifiers: [...more, "Command"], key })

const THE_MACS_OWN: readonly Keys[] = [
  command("KeyQ"),
  command("KeyW"),
  command("KeyH"),
  command("KeyM"),
  command("Tab"),
  command("Tab", "Shift"),
  command("Space"),
  command("Space", "Option"),
  command("Space", "Control"),
  command("Backquote"),
  command("KeyH", "Option"),
  command("KeyD", "Option"),
  command("KeyQ", "Control"),
  command("KeyQ", "Shift"),
  command("KeyF", "Control"),
  command("Digit3", "Shift"),
  command("Digit4", "Shift"),
  command("Digit5", "Shift"),
  { modifiers: ["Control"], key: "Space" },
  { modifiers: ["Control"], key: "ArrowLeft" },
  { modifiers: ["Control"], key: "ArrowRight" },
  { modifiers: ["Control"], key: "ArrowUp" },
  { modifiers: ["Control"], key: "ArrowDown" },
]

const LETTERS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map((letter) => `Key${letter}`)
const DIGITS = [..."0123456789"].map((digit) => `Digit${digit}`)
const FUNCTIONS = Array.from({ length: 12 }, (_, at) => `F${at + 1}`)
const OTHERS = ["Space", "Enter", "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Backquote", "Minus", "Equal", "BracketLeft", "BracketRight", "Backslash", "Semicolon", "Quote", "Comma", "Period", "Slash"]

export const KEY_CODES: ReadonlySet<string> = new Set([...LETTERS, ...DIGITS, ...FUNCTIONS, ...OTHERS])

const modifierIn = (part: string): Modifier | null => MODIFIERS.find((modifier) => modifier === part) ?? null

const ordered = (modifiers: readonly Modifier[]): readonly Modifier[] => MODIFIERS.filter((modifier) => modifiers.includes(modifier))

export const spelledKeys = (keys: Keys): string => [...ordered(keys.modifiers), keys.key].join("+")

export const keysOf = (spelled: string): Keys | null => {
  const parts = spelled.split("+")
  const key = parts.at(-1) ?? ""
  const modifiers = parts.slice(0, -1).map(modifierIn)
  if (!KEY_CODES.has(key) || modifiers.length === 0) return null
  const known = modifiers.filter((modifier): modifier is Modifier => modifier !== null)
  if (known.length !== modifiers.length || new Set(known).size !== known.length) return null
  return { modifiers: ordered(known), key }
}

const SPELLED_OWN: ReadonlySet<string> = new Set(THE_MACS_OWN.map(spelledKeys))

export const keysRefusal = (value: unknown): string | null => {
  const keys = typeof value === "string" ? keysOf(value) : null
  if (keys === null) return "the overlay's keys are one or more of Control, Option, Shift and Command, then one letter, digit, F1 to F12, Space, an arrow or a punctuation key, joined by +"
  const spelled = spelledKeys(keys)
  return SPELLED_OWN.has(spelled) ? `${spelled} is the Mac's own, so Tend will not take it from every app: pick a combination with another modifier or key` : null
}

export const overlayOnRefusal = (value: unknown): string | null => (value === "on" || value === "off" ? null : "the overlay is on or off")

export type KeyDown = { readonly code: string; readonly ctrlKey: boolean; readonly altKey: boolean; readonly shiftKey: boolean; readonly metaKey: boolean }

export const pressedKeys = (down: KeyDown): Keys | null => {
  const held: readonly [Modifier, boolean][] = [["Control", down.ctrlKey], ["Option", down.altKey], ["Shift", down.shiftKey], ["Command", down.metaKey]]
  const modifiers = held.filter(([, on]) => on).map(([modifier]) => modifier)
  return modifiers.length > 0 && KEY_CODES.has(down.code) ? { modifiers, key: down.code } : null
}

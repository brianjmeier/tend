import type { Call } from "../../../../packages/client/src/index"
import { SettingId } from "../../../../packages/protocol/src/index"
import { keysOf, OVERLAY_KEYS_DEFAULT, OVERLAY_KEYS_SETTING, OVERLAY_ON_SETTING, spelledKeys, type Keys, type Modifier } from "../../../../packages/protocol/src/overlay"
import { thrownWords } from "../../../../packages/world/src/index"
import { noticeOf, outcomeOf } from "../outcome"
import type { Shell } from "../shell-bridge"

export type OverlayChoice = { readonly on: boolean; readonly keys: Keys }

export type OverlayKept = {
  readonly read: () => Promise<OverlayChoice | null>
  readonly write: (choice: OverlayChoice, was: OverlayChoice) => Promise<string | null>
}

export type OverlayShell = { readonly set: (choice: OverlayChoice) => Promise<string | null> }

export type OverlayEdge = OverlayKept & OverlayShell & { readonly onShown: (shown: () => void) => void }

export type OverlaySwitch = {
  readonly chosen: () => OverlayChoice
  readonly choose: (choice: OverlayChoice) => Promise<string | null>
  readonly watch: (changed: () => void) => () => void
}

export const OVERLAY_ON = SettingId.spelled(OVERLAY_ON_SETTING)
export const OVERLAY_KEYS = SettingId.spelled(OVERLAY_KEYS_SETTING)

const DEFAULT_KEYS: Keys = keysOf(OVERLAY_KEYS_DEFAULT) ?? { modifiers: ["Control", "Option"], key: "Space" }

const NOTHING_KEPT: OverlayChoice = { on: false, keys: DEFAULT_KEYS }

const MARKS: Readonly<Record<Modifier, string>> = { Control: "⌃", Option: "⌥", Shift: "⇧", Command: "⌘" }

const PRINTED: Readonly<Record<string, string>> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Enter: "Return",
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
}

const keyPrinted = (key: string): string => PRINTED[key] ?? key.replace(/^Key|^Digit/, "")

export const keysPrinted = (keys: Keys): readonly string[] => [...keys.modifiers.map((modifier) => MARKS[modifier]), keyPrinted(keys.key)]

export const keysSaid = (keys: Keys): string => [...keys.modifiers, keyPrinted(keys.key)].join(" ")

const sameChoice = (one: OverlayChoice, other: OverlayChoice): boolean => one.on === other.on && spelledKeys(one.keys) === spelledKeys(other.keys)

export const overlayKept = (call: Call): OverlayKept => ({
  read: async () => {
    const listed = outcomeOf(await call("settings.listHere", {}))
    if (listed.kind !== "answer") return null
    const valueOf = (id: SettingId): unknown => listed.answer.find((one) => one.setting.id === id)?.setting.value
    const keys = valueOf(OVERLAY_KEYS)
    return { on: valueOf(OVERLAY_ON) === "on", keys: (typeof keys === "string" ? keysOf(keys) : null) ?? DEFAULT_KEYS }
  },
  write: async (choice, was) => {
    const onRefused = choice.on === was.on ? null : noticeOf(await call("settings.writeHere", { id: OVERLAY_ON, path: [], value: choice.on ? "on" : "off" }))
    if (onRefused !== null) return onRefused
    const keys = spelledKeys(choice.keys)
    return keys === spelledKeys(was.keys) ? null : noticeOf(await call("settings.writeHere", { id: OVERLAY_KEYS, path: [], value: keys }))
  },
})

export const overlayShellOf = (shell: Shell): OverlayShell => ({
  set: (choice) =>
    shell.invoke("overlay_set", { on: choice.on, keys: spelledKeys(choice.keys) }).then(
      () => null,
      (error: unknown) => thrownWords(error),
    ),
})

export const keptOverlay = async (edge: OverlayEdge): Promise<OverlaySwitch> => {
  const read = await edge.read()
  let chosen = read ?? NOTHING_KEPT
  const watchers = new Set<() => void>()
  const become = (choice: OverlayChoice): void => {
    chosen = choice
    watchers.forEach((changed) => changed())
  }
  if (read !== null) await edge.set(read)
  edge.onShown(() => {
    void edge.read().then((again) => {
      if (again === null || sameChoice(again, chosen)) return
      become(again)
      void edge.set(again)
    })
  })
  return {
    chosen: () => chosen,
    choose: async (choice) => {
      const refused = await edge.write(choice, chosen)
      if (refused !== null) return refused
      become(choice)
      return edge.set(choice)
    },
    watch: (changed) => {
      watchers.add(changed)
      return () => {
        watchers.delete(changed)
      }
    },
  }
}

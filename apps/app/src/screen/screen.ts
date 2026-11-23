export type ScreenKind = "phone" | "tablet" | "desktop"

export type Layout = "panes" | "one" | "beside"

export type Screen = { readonly kind: ScreenKind; readonly layout: Layout }

export type Measured = {
  readonly width: number
  readonly height: number
  readonly touch: boolean
  readonly seen: { readonly height: number; readonly top: number }
}

export type ScreenWindow = {
  readonly measure: () => Measured
  readonly onChange: (changed: () => void) => () => void
  readonly reveal: () => void
}

export type Screens = {
  readonly now: () => Screen
  readonly watch: (changed: () => void) => () => void
  readonly stop: () => void
}

export const PHONE_WIDEST = 699

export const BESIDE_NARROWEST = 960

const KEYBOARD_LEAST = 120

const DESKTOP: Screen = { kind: "desktop", layout: "panes" }
const PHONE: Screen = { kind: "phone", layout: "one" }
const TABLET: Screen = { kind: "tablet", layout: "one" }
const TABLET_BESIDE: Screen = { kind: "tablet", layout: "beside" }

const screenOf = ({ width, touch }: Measured): Screen => {
  if (!touch) return DESKTOP
  if (width <= PHONE_WIDEST) return PHONE
  return width >= BESIDE_NARROWEST ? TABLET_BESIDE : TABLET
}

const keyboardUp = (measured: Measured): boolean => measured.touch && measured.seen.height < measured.height - KEYBOARD_LEAST

const MARKS = ["phone", "tablet"] as const

const SPACE = ["--screen-height", "--screen-top", "--screen-bottom"] as const

const unmarked = (root: HTMLElement): void => {
  MARKS.forEach((mark) => delete root.dataset[mark])
  SPACE.forEach((name) => root.style.removeProperty(name))
}

const marked = (root: HTMLElement, screen: Screen, measured: Measured, keyboard: boolean): void => {
  unmarked(root)
  if (screen.kind === "desktop") return
  root.dataset[screen.kind] = ""
  root.style.setProperty("--screen-height", `${measured.seen.height}px`)
  root.style.setProperty("--screen-top", `${measured.seen.top}px`)
  if (keyboard) root.style.setProperty("--screen-bottom", "0px")
}

export const screensOf = (window: ScreenWindow, root: HTMLElement): Screens => {
  const watchers = new Set<() => void>()
  const first = window.measure()
  let screen = screenOf(first)
  let keyboard = keyboardUp(first)
  marked(root, screen, first, keyboard)
  const changed = (): void => {
    const measured = window.measure()
    const next = screenOf(measured)
    const opened = keyboardUp(measured)
    marked(root, next, measured, opened)
    if (opened && !keyboard) window.reveal()
    keyboard = opened
    if (next === screen) return
    screen = next
    watchers.forEach((watcher) => watcher())
  }
  const unlisten = window.onChange(changed)
  return {
    now: () => screen,
    watch: (watcher) => {
      watchers.add(watcher)
      return () => watchers.delete(watcher)
    },
    stop: () => {
      unlisten()
      watchers.clear()
      unmarked(root)
    },
  }
}

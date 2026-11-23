import type { Layout, Screen, ScreenKind, Screens } from "../src/screen/screen"

export const heldScreens = (kind: ScreenKind, layout: Layout): Screens => {
  const screen: Screen = { kind, layout }
  return { now: () => screen, watch: () => () => {}, stop: () => {} }
}

export const DESK_SCREENS: Screens = heldScreens("desktop", "panes")

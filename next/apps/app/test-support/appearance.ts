import type { Appearance, AppearanceEdge, Appearances, Face } from "../src/settings/appearance"

export type FakeAppearanceEdge = AppearanceEdge & {
  readonly stored: () => Appearance | null
  readonly painted: () => readonly Face[]
  readonly machineTurns: (dark: boolean) => void
  readonly chosenElsewhere: (appearance: Appearance) => void
  readonly shownAgain: () => void
}

export type KeptBy = { readonly kind: "daemon"; readonly holds: Appearance | null; readonly refuses: string | null } | { readonly kind: "unreachable" }

export const fakeAppearanceEdge = (kept: KeptBy, machineDark: boolean): FakeAppearanceEdge => {
  let stored = kept.kind === "daemon" ? kept.holds : null
  let dark = machineDark
  const painted: Face[] = []
  const machine: (() => void)[] = []
  const shown: (() => void)[] = []
  return {
    read: async () => (kept.kind === "daemon" ? stored : null),
    write: async (appearance) => {
      if (kept.kind === "unreachable") return "The daemon is not reachable."
      if (kept.refuses !== null) return kept.refuses
      stored = appearance
      return null
    },
    machineDark: () => dark,
    onMachine: (changed) => void machine.push(changed),
    onShown: (again) => void shown.push(again),
    paint: (face) => void painted.push(face),
    stored: () => stored,
    painted: () => painted,
    machineTurns: (next) => {
      dark = next
      machine.forEach((changed) => changed())
    },
    chosenElsewhere: (appearance) => {
      stored = appearance
    },
    shownAgain: () => shown.forEach((again) => again()),
  }
}

export const DAEMON_HOLDS_NOTHING: KeptBy = { kind: "daemon", holds: null, refuses: null }

export const RESTING_APPEARANCE: Appearances = { chosen: () => "system", face: () => "light", choose: async () => null, watch: () => () => {} }

import type { AppearanceEdge, Face } from "../src/settings/appearance"

export type FakeAppearanceEdge = AppearanceEdge & {
  readonly stored: () => string | null
  readonly painted: () => readonly Face[]
  readonly machineTurns: (dark: boolean) => void
}

export type Storage = { readonly kind: "working"; readonly holds: string | null } | { readonly kind: "broken" }

export const fakeAppearanceEdge = (storage: Storage, machineDark: boolean): FakeAppearanceEdge => {
  let stored = storage.kind === "working" ? storage.holds : null
  let dark = machineDark
  const painted: Face[] = []
  const watchers: (() => void)[] = []
  return {
    read: () => {
      if (storage.kind === "broken") throw new Error("storage is not readable")
      return stored
    },
    write: (appearance) => {
      if (storage.kind === "broken") throw new Error("storage is not writable")
      stored = appearance
    },
    machineDark: () => dark,
    onMachine: (changed) => void watchers.push(changed),
    paint: (face) => void painted.push(face),
    stored: () => stored,
    painted: () => painted,
    machineTurns: (next) => {
      dark = next
      watchers.forEach((changed) => changed())
    },
  }
}

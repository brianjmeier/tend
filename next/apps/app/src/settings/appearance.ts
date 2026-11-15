export type Appearance = "light" | "dark" | "system"

export type Face = "light" | "dark"

export type AppearanceEdge = {
  readonly read: () => string | null
  readonly write: (appearance: Appearance) => void
  readonly machineDark: () => boolean
  readonly onMachine: (changed: () => void) => void
  readonly paint: (face: Face) => void
}

export type Appearances = { readonly chosen: () => Appearance; readonly choose: (appearance: Appearance) => void }

const APPEARANCES: readonly Appearance[] = ["light", "dark", "system"]

const kept = (edge: AppearanceEdge): Appearance => {
  try {
    const read = edge.read()
    return APPEARANCES.find((appearance) => appearance === read) ?? "system"
  } catch {
    return "system"
  }
}

const keep = (edge: AppearanceEdge, appearance: Appearance): void => {
  try {
    edge.write(appearance)
  } catch {
    return
  }
}

export const keptAppearance = (edge: AppearanceEdge): Appearances => {
  let chosen = kept(edge)
  const machine = (): Face => (edge.machineDark() ? "dark" : "light")
  const paint = (): void => edge.paint(chosen === "system" ? machine() : chosen)
  paint()
  edge.onMachine(() => {
    if (chosen === "system") paint()
  })
  return {
    chosen: () => chosen,
    choose: (appearance) => {
      chosen = appearance
      paint()
      keep(edge, appearance)
    },
  }
}

import type { Call } from "../../../../packages/client/src/index"
import { SettingId } from "../../../../packages/protocol/src/index"
import { noticeOf, outcomeOf } from "../outcome"

export type Appearance = "light" | "dark" | "system"

export type Face = "light" | "dark"

export const APPEARANCE_SETTING = SettingId.spelled("appearance")

export type AppearanceKept = {
  readonly read: () => Promise<Appearance | null>
  readonly write: (appearance: Appearance) => Promise<string | null>
}

export type AppearanceEdge = AppearanceKept & {
  readonly machineDark: () => boolean
  readonly onMachine: (changed: () => void) => void
  readonly onShown: (shown: () => void) => void
  readonly paint: (face: Face) => void
}

export type Appearances = {
  readonly chosen: () => Appearance
  readonly face: () => Face
  readonly choose: (appearance: Appearance) => Promise<string | null>
  readonly watch: (changed: () => void) => () => void
}

const APPEARANCES: readonly Appearance[] = ["light", "dark", "system"]

const appearanceIn = (value: unknown): Appearance | null => APPEARANCES.find((appearance) => appearance === value) ?? null

export const appearanceKept = (call: Call): AppearanceKept => ({
  read: async () => {
    const listed = outcomeOf(await call("settings.listHere", {}))
    if (listed.kind !== "answer") return null
    return appearanceIn(listed.answer.find((one) => one.setting.id === APPEARANCE_SETTING)?.setting.value)
  },
  write: async (appearance) => noticeOf(await call("settings.writeHere", { id: APPEARANCE_SETTING, path: [], value: appearance })),
})

export const keptAppearance = async (edge: AppearanceEdge): Promise<Appearances> => {
  let chosen = (await edge.read()) ?? "system"
  const watchers = new Set<() => void>()
  const machine = (): Face => (edge.machineDark() ? "dark" : "light")
  const face = (): Face => (chosen === "system" ? machine() : chosen)
  const paint = (): void => edge.paint(face())
  const become = (appearance: Appearance): void => {
    chosen = appearance
    paint()
    watchers.forEach((changed) => changed())
  }
  paint()
  edge.onMachine(() => {
    if (chosen !== "system") return
    paint()
    watchers.forEach((changed) => changed())
  })
  edge.onShown(() => {
    void edge.read().then((read) => {
      if (read !== null && read !== chosen) become(read)
    })
  })
  return {
    chosen: () => chosen,
    face,
    choose: async (appearance) => {
      const was = chosen
      become(appearance)
      const refusal = await edge.write(appearance)
      if (refusal !== null && chosen === appearance) become(was)
      return refusal
    },
    watch: (changed) => {
      watchers.add(changed)
      return () => {
        watchers.delete(changed)
      }
    },
  }
}

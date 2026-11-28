import { createContext, useContext, type ReactNode } from "react"

import type { Call } from "../../../../packages/client/src/index"
import type { TendyId } from "../../../../packages/protocol/src/index"
import type { OverlaySwitch } from "../overlay/switch"
import type { Appearances } from "../settings/appearance"
import type { UpdatesPort } from "../updates/updates"

export type NamedSection = "appearance" | "keyboard" | "machine" | "programs" | "phone" | "updates" | "home"

export type FirstSection = NamedSection | TendyId

export type SettingsPort =
  | { readonly kind: "none" }
  | {
      readonly kind: "open"
      readonly call: Call
      readonly appearance: Appearances
      readonly updates: UpdatesPort | null
      readonly overlay: OverlaySwitch | null
      readonly opensOn: FirstSection
      readonly onShown: (shown: FirstSection) => void
    }

export const NO_SETTINGS: SettingsPort = { kind: "none" }

const SettingsGiven = createContext<SettingsPort | null>(null)

export function SettingsHere({ settings, children }: { readonly settings: SettingsPort; readonly children: ReactNode }) {
  return <SettingsGiven.Provider value={settings}>{children}</SettingsGiven.Provider>
}

export const useSettingsPort = (): SettingsPort => {
  const settings = useContext(SettingsGiven)
  if (settings === null) throw new Error("Where Tend's settings open is handed in with the ports.")
  return settings
}

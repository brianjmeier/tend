import { createContext, useContext, useRef, useState, type ReactNode } from "react"

import type { Call } from "../../../../packages/client/src/index"
import type { TendyId } from "../../../../packages/protocol/src/index"
import type { OverlaySwitch } from "../overlay/switch"
import type { Appearances } from "../settings/appearance"
import { settingsReaders, type SettingsReaders } from "../settings/readers"
import type { UpdatesPort } from "../updates/updates"
import type { Ask } from "./acts"
import { usePresses } from "./presses"

export type NamedSection = "signins" | "secrets" | "gardens" | "machines" | "phone" | "look" | "updates"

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

const ReadersGiven = createContext<SettingsReaders | null>(null)

export const useReadersAsking = (ask: Ask): SettingsReaders => {
  const asking = useRef(ask)
  asking.current = ask
  const [readers] = useState(() => settingsReaders(() => asking.current))
  return readers
}

function ReadersHere({ readers, children }: { readonly readers: SettingsReaders; readonly children: ReactNode }) {
  return <ReadersGiven.Provider value={readers}>{children}</ReadersGiven.Provider>
}

export function SettingsHere({ settings, children }: { readonly settings: SettingsPort; readonly children: ReactNode }) {
  const readers = useReadersAsking(usePresses().ask)
  return (
    <SettingsGiven.Provider value={settings}>
      <ReadersHere readers={readers}>{children}</ReadersHere>
    </SettingsGiven.Provider>
  )
}

export const useSettingsPort = (): SettingsPort => {
  const settings = useContext(SettingsGiven)
  if (settings === null) throw new Error("Where Tend's settings open is handed in with the ports.")
  return settings
}

export const useSettingsReaders = (): SettingsReaders => {
  const readers = useContext(ReadersGiven)
  if (readers === null) throw new Error("A garden's settings are read through the readers handed in with the settings port.")
  return readers
}

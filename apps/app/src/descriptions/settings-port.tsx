import { createContext, useContext, useRef, useState, type ReactNode } from "react"

import type { Call } from "../../../../packages/client/src/index"
import type { TendyId } from "../../../../packages/protocol/src/index"
import { foldersOnMachine, type FoldersOn } from "../kit/folder-picker"
import type { OverlaySwitch } from "../overlay/switch"
import { machineSignInCalls, type MachineSignInCalls } from "../reach/sign-in"
import type { Appearances } from "../settings/appearance"
import { daemonCallsOf, type DaemonCalls } from "../settings/daemon-row"
import { mcpProxyCalls, type McpProxyCalls } from "../settings/mcp-proxy"
import { homeMovesOf, type HomeMoves } from "../settings/move-home"
import { phoneCalls, type Copy, type PhoneCalls } from "../settings/phone-section"
import { settingsReaders, type KeepSecret, type SettingsReaders } from "../settings/readers"
import { hostingOf, type ReadHosting } from "../settings/reviewers"
import { secretKept, type ReadListing, type WriteSetting } from "../settings/use-declared"
import { yourFolderOn, type YourFolderPlace } from "../settings/your-folder"
import type { UpdatesPort } from "../updates/updates"
import { linksOf, type ReadLinks } from "../use-machine-links"
import { useAskedFirst, type CriticalPresses } from "./asked-first"
import { accountCalls, type AccountCalls } from "./parts/settings/accounts"
import { placeCallsOn, type PlaceCalls } from "./parts/settings/places"
import { usePresses } from "./presses"

const NAMED_SECTIONS = ["signins", "secrets", "gardens", "machines", "phone", "look", "updates"] as const

export type NamedSection = (typeof NAMED_SECTIONS)[number]

export type FirstSection = NamedSection | TendyId

export const isNamed = (first: FirstSection): first is NamedSection => NAMED_SECTIONS.some((kind) => kind === first)

export const openedFor = (first: FirstSection): TendyId | null => (isNamed(first) ? null : first)

export type MachineSettingsCalls = { readonly read: ReadListing; readonly write: WriteSetting }

export type SectionCalls = {
  readonly places: (here: string | null) => PlaceCalls
  readonly keepSecret: KeepSecret
  readonly hosting: ReadHosting
  readonly links: ReadLinks
  readonly daemon: DaemonCalls
  readonly homeMoves: HomeMoves
  readonly settingsHere: MachineSettingsCalls
  readonly settingsOn: (machine: string) => MachineSettingsCalls
  readonly accounts: (machine: string) => AccountCalls
  readonly phone: (machine: string, copy: Copy) => PhoneCalls
  readonly mcpProxy: (machine: string) => McpProxyCalls
  readonly yourFolder: (machine: string) => YourFolderPlace
  readonly machineSignIn: (machine: string) => MachineSignInCalls
  readonly folders: (machine: string, where: string) => FoldersOn
}

export const sectionCallsOf = (call: Call): SectionCalls => ({
  places: (here) => placeCallsOn(call, here),
  keepSecret: secretKept(call),
  hosting: hostingOf(call),
  links: linksOf(call),
  daemon: daemonCallsOf(call),
  homeMoves: homeMovesOf(call),
  settingsHere: { read: () => call("settings.listHere", {}), write: (id, value) => call("settings.writeHere", { id, path: [], value }) },
  settingsOn: (machine) => ({ read: () => call("settings.listOn", { machine }), write: (id, value) => call("settings.writeOn", { machine, id, path: [], value }) }),
  accounts: (machine) => accountCalls(call, machine),
  phone: (machine, copy) => phoneCalls(call, machine, copy),
  mcpProxy: (machine) => mcpProxyCalls(call, machine),
  yourFolder: (machine) => yourFolderOn(call, machine),
  machineSignIn: (machine) => machineSignInCalls(call, machine),
  folders: (machine, where) => foldersOnMachine(call, machine, where),
})

export type SettingsPort =
  | { readonly kind: "none" }
  | {
      readonly kind: "open"
      readonly sections: SectionCalls
      readonly appearance: Appearances
      readonly updates: UpdatesPort | null
      readonly overlay: OverlaySwitch | null
      readonly opensAt: FirstSection
      readonly onShown: (shown: FirstSection) => void
      readonly garden: TendyId | null
      readonly critical: CriticalPresses
    }

export const NO_SETTINGS: SettingsPort = { kind: "none" }

const SettingsGiven = createContext<SettingsPort | null>(null)

const ReadersGiven = createContext<SettingsReaders | null>(null)

export function SettingsHere({ settings, children }: { readonly settings: SettingsPort; readonly children: ReactNode }) {
  const { ask } = usePresses()
  const asking = useRef(ask)
  asking.current = ask
  const first = useAskedFirst(settings.kind === "open" ? settings.critical : "writes at once")
  const [readers] = useState(() => settingsReaders(() => asking.current, first.asks))
  return (
    <SettingsGiven.Provider value={settings}>
      <ReadersGiven.Provider value={readers}>
        {children}
        {first.asking}
      </ReadersGiven.Provider>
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

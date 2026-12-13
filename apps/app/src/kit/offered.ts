import { createContext, useContext } from "react"

import { DIALING_MACHINE } from "../../../../packages/protocol/src/index"
import { PHONE_CALLS } from "../../../../packages/protocol/src/phone"
import type { Data } from "../../../../packages/view/src/index"
import { hereMachineOf, machineWords, machineWordsAt } from "../../../../packages/view/src/machines"
import { EVERY_CALL, offeredBy, type Offered } from "../../../../packages/view/src/offered"
import type { PhoneWords } from "../../../../packages/view/src/phone-line"
import type { HomeElsewhere } from "../../../../packages/view/src/set-up"
import { WHOLE_PAGES, wordsPages, type PageReader } from "../pages/book"

export type ThisPhone = { readonly name: string; readonly relay: string; readonly words: PhoneWords; readonly forget: () => Promise<void> }

export type SettingsHeld = { readonly kind: "every" } | { readonly kind: "own"; readonly phone: ThisPhone }

export type MachineNaming = (data: Pick<Data, "machines">) => (machine: string) => string

const windowMachineWords: MachineNaming = (data) => machineWordsAt(hereMachineOf(data))

export type GardenReach = {
  readonly offered: Offered
  readonly tellsTheLine: boolean
  readonly settings: SettingsHeld
  readonly homeElsewhere: HomeElsewhere | null
  readonly pages: PageReader
  readonly machineWords: MachineNaming
}

export const WINDOW_REACH: GardenReach = { offered: offeredBy(EVERY_CALL), tellsTheLine: true, settings: { kind: "every" }, homeElsewhere: null, pages: WHOLE_PAGES, machineWords: windowMachineWords }

const THROUGH_THE_RELAY: Offered = offeredBy((name) => PHONE_CALLS.has(name))

const phoneMachineWords = (machine: string): string => (machine === DIALING_MACHINE ? "the computer" : machineWords(machine))

export const relayReach = (phone: ThisPhone): GardenReach => ({
  offered: THROUGH_THE_RELAY,
  tellsTheLine: false,
  settings: { kind: "own", phone },
  homeElsewhere: phone.words.homeElsewhere,
  pages: wordsPages(phone.words),
  machineWords: () => phoneMachineWords,
})

export const ReachContext = createContext<GardenReach | null>(null)

export const useReach = (): GardenReach => {
  const reach = useContext(ReachContext)
  if (reach === null) throw new Error("What this client may do is handed in at the app's root.")
  return reach
}

export const useOffered = (): Offered => useReach().offered

export const useMachineWords = (): MachineNaming => useContext(ReachContext)?.machineWords ?? windowMachineWords

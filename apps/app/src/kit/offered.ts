import { createContext, useContext } from "react"

import { PHONE_CALLS } from "../../../../packages/protocol/src/phone"
import { EVERY_CALL, offeredBy, type Offered } from "../../../../packages/view/src/offered"
import type { PhoneWords } from "../../../../packages/view/src/phone-line"
import type { HomeElsewhere } from "../../../../packages/view/src/set-up"

export type ThisPhone = { readonly name: string; readonly relay: string; readonly words: PhoneWords; readonly forget: () => Promise<void> }

export type SettingsHeld = { readonly kind: "every" } | { readonly kind: "own"; readonly phone: ThisPhone }

export type GardenReach = { readonly offered: Offered; readonly tellsTheLine: boolean; readonly settings: SettingsHeld; readonly homeElsewhere: HomeElsewhere | null }

export const WINDOW_REACH: GardenReach = { offered: offeredBy(EVERY_CALL), tellsTheLine: true, settings: { kind: "every" }, homeElsewhere: null }

const THROUGH_THE_RELAY: Offered = offeredBy((name) => PHONE_CALLS.has(name))

export const relayReach = (phone: ThisPhone): GardenReach => ({ offered: THROUGH_THE_RELAY, tellsTheLine: false, settings: { kind: "own", phone }, homeElsewhere: phone.words.homeElsewhere })

export const ReachContext = createContext<GardenReach | null>(null)

export const useReach = (): GardenReach => {
  const reach = useContext(ReachContext)
  if (reach === null) throw new Error("What this client may do is handed in at the app's root.")
  return reach
}

export const useOffered = (): Offered => useReach().offered

import { createContext, useContext } from "react"

import { EVERY_CALL, offeredBy, type Offered } from "../../../../packages/view/src/offered"

export const EVERY_OFFER: Offered = offeredBy(EVERY_CALL)

export const OfferedContext = createContext<Offered>(EVERY_OFFER)

export const useOffered = (): Offered => useContext(OfferedContext)

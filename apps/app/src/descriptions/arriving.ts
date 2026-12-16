import { createContext } from "react"

import type { TendyId } from "../../../../packages/protocol/src/index"

export type StartedFrom = { readonly card: DOMRectReadOnly; readonly peek: DOMRectReadOnly }

export type Arriving = { readonly tendy: TendyId; readonly from: StartedFrom | null; readonly landed: () => void }

export const ArrivingTendy = createContext<Arriving | null>(null)

import { createContext } from "react"

import type { TendyId } from "../../../../packages/protocol/src/index"

export type Spot = { readonly left: number; readonly top: number; readonly width: number; readonly height: number }

export type StartedFrom = { readonly card: Spot; readonly peek: Spot }

export type Arriving = { readonly tendy: TendyId; readonly from: StartedFrom | null; readonly landed: () => void }

export const ArrivingTendy = createContext<Arriving | null>(null)

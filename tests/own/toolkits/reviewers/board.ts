import type { Json } from "tend"

import type { Hold } from "./hold"
import type { Facts, Intake } from "./intake"

export const GROUPS = { held: "Held for you", answered: "Answered by code", reading: "Being read", posted: "Posted, the author's move", notStarted: "Not started" } as const

export type Posted = { readonly head: string; readonly verdict: "approve" | "ask for changes"; readonly by: "reviewer" | "person" }

export type Standing = { readonly facts: Facts; readonly intake: Intake; readonly reading: string | null; readonly posted: Posted | null; readonly told: boolean; readonly hold: Hold | null }

export const boardOf = (_repository: string, _auto: boolean, _standings: readonly Standing[]): Json => ({ from: "", groups: [], items: [] })

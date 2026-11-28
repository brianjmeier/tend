import type { Ruled } from "../../../../packages/tend/src/ports"
import type { Clock } from "../../../../packages/world/src/index"
import type { LogGroup } from "../diagnostics/index"

export type Outage = { readonly cause: string; readonly count: number; readonly firstSeen: number; readonly lastSeen: number }

export type Outages = { heard(ruled: readonly Ruled[]): void; now(): Outage | null }

export const outages = (_clock: Pick<Clock, "now">): Outages => ({ heard: () => {}, now: () => null })

export const outageGroups = (_outage: Outage | null, _machine: string): readonly LogGroup[] => []

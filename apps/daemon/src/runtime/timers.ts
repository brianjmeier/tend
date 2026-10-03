
export { realClock, realTimers, type Clock, type Timers } from "../../../../packages/protocol/src/timers"

import type { Clock, Timers } from "../../../../packages/protocol/src/timers"

export type OwnerClock = Clock & { readonly timers: Timers }

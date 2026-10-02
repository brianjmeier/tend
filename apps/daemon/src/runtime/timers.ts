/**
 * The daemon's one injected clock seam — `packages/protocol/src/timers.ts`,
 * re-exported under the daemon's own path so every owner keeps importing it
 * from `runtime/`. A second `setTimeout`/`clearTimeout` pair anywhere else
 * is a copy, not a seam.
 */

export { realClock, realTimers, type Clock, type Timers } from "../../../../packages/protocol/src/timers"

import type { Clock, Timers } from "../../../../packages/protocol/src/timers"

/** What a daemon owner reads the time from and arms its timers on, bound
 *  once at the composition root. A test hands it a `testClock()`. */
export type OwnerClock = Clock & { readonly timers: Timers }

import { ladderDelay } from "./backoff"
import { isSustainedAway, isTransientFailure } from "./connection-state"
import type { Timers } from "./timers"

export const RIDE_OUT_LADDER_MS: readonly number[] = [1_000, 2_000, 4_000, 8_000, 15_000]

export class SustainedAway extends Error {
  override readonly name = "SustainedAway"
}

export type RideOut = <T>(attempt: (invocationId: string) => Promise<T>) => Promise<T>

export const createRideOut = (io: { readonly timers: Timers; readonly mintInvocationId: () => string }): RideOut =>
  async <T>(attempt: (invocationId: string) => Promise<T>): Promise<T> => {
    const invocationId = io.mintInvocationId()
    let waited = 0
    for (let rung = 0; ; rung += 1) {
      try {
        return await attempt(invocationId)
      } catch (error) {
        if (!isTransientFailure(error)) throw error
        if (isSustainedAway(waited)) throw new SustainedAway(error.message, { cause: error })
      }
      const delay = ladderDelay(RIDE_OUT_LADDER_MS, rung)
      waited += delay
      await new Promise<void>((resolve) => { io.timers.setTimeout(resolve, delay) })
    }
  }

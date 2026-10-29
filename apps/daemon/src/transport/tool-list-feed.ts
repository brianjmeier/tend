import { cappedExponentialDelay } from "../../../../packages/protocol/src/backoff"
import type { Timers } from "../runtime/timers"

const RETRY_DELAY_MS = 500
const MAX_RETRY_DELAY_MS = 15_000

export type ToolListFeed = {
  readonly poke: () => void
  readonly revision: () => string | undefined
  readonly stop: () => void
}

export const watchToolList = (io: {
  readonly readList: (signal: AbortSignal) => Promise<string>
  readonly inputs: () => string | undefined
  readonly changed: () => void
  readonly report: (message: string, error: unknown) => void
  readonly timers: Timers
}): ToolListFeed => {
  const abort = new AbortController()
  let heldInputs = io.inputs()
  let heldList: string | undefined
  let isReading = false
  let isDirty = false
  let failures = 0
  let retry: unknown
  const retryLater = (): void => {
    if (retry !== undefined) return
    retry = io.timers.setTimeout(() => {
      retry = undefined
      read()
    }, cappedExponentialDelay(failures - 1, RETRY_DELAY_MS, 2, MAX_RETRY_DELAY_MS))
  }
  const read = (): void => {
    if (abort.signal.aborted) return
    if (isReading) {
      isDirty = true
      return
    }
    isReading = true
    io.readList(abort.signal)
      .then((list) => {
        if (abort.signal.aborted) return
        const changedFrom = heldList
        heldList = list
        if (failures > 0 || changedFrom !== list) io.changed()
        failures = 0
      })
      .catch((error: unknown) => {
        if (abort.signal.aborted) return
        if (failures === 0) io.report("[tend] a session's tool list could not be read for its changes feed:", error)
        failures += 1
      })
      .finally(() => {
        isReading = false
        if (isDirty) {
          isDirty = false
          read()
          return
        }
        if (failures > 0) retryLater()
      })
  }
  read()
  return {
    poke: () => {
      const inputs = io.inputs()
      if (inputs === heldInputs) return
      heldInputs = inputs
      read()
    },
    revision: () => heldList,
    stop: () => {
      abort.abort()
      if (retry !== undefined) io.timers.clearTimeout(retry)
      retry = undefined
    },
  }
}

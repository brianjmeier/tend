import type { Clock } from "../../../../packages/protocol/src/clock"

export type ToolListFeed = {
  readonly poke: () => void
  readonly stop: () => void
}

export const watchToolList = (io: {
  readonly readList: (signal: AbortSignal) => Promise<string>
  readonly inputs: () => string | undefined
  readonly clock: Pick<Clock, "setTimeout" | "clearTimeout">
  readonly refreshMs: number
  readonly changed: () => void
  readonly report: (message: string, error: unknown) => void
}): ToolListFeed => {
  const abort = new AbortController()
  let heldInputs = io.inputs()
  let heldList: string | undefined
  let isReading = false
  let isDirty = false
  let refresh: unknown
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
        if (heldList !== undefined && list !== heldList) io.changed()
        heldList = list
      })
      .catch((error: unknown) => {
        if (!abort.signal.aborted) io.report("[tend] a session's tool list could not be read for its changes feed:", error)
      })
      .finally(() => {
        isReading = false
        if (!isDirty) return
        isDirty = false
        read()
      })
  }
  const arm = (): void => {
    refresh = io.clock.setTimeout(() => {
      read()
      arm()
    }, io.refreshMs)
  }
  read()
  arm()
  return {
    poke: () => {
      const inputs = io.inputs()
      if (inputs === heldInputs) return
      heldInputs = inputs
      read()
    },
    stop: () => {
      abort.abort()
      io.clock.clearTimeout(refresh)
    },
  }
}

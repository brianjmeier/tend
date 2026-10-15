export type ToolListFeed = {
  readonly poke: () => void
  readonly stop: () => void
}

export const watchToolList = (io: {
  readonly readList: (signal: AbortSignal) => Promise<string>
  readonly inputs: () => string | undefined
  readonly changed: () => void
  readonly report: (message: string, error: unknown) => void
}): ToolListFeed => {
  const abort = new AbortController()
  let heldInputs = io.inputs()
  let heldList: string | undefined
  let isReading = false
  let isDirty = false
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
  read()
  return {
    poke: () => {
      const inputs = io.inputs()
      if (inputs === heldInputs) return
      heldInputs = inputs
      read()
    },
    stop: () => abort.abort(),
  }
}

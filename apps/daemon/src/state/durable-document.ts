import type { DaemonScope } from "../runtime/daemon-runtime"
import { createSerialWorker } from "../runtime/serial-worker"
import { OwnerFileCommitUncertainError } from "./owner-file"

export const createDurableDocument = <T>(options: {
  scope: DaemonScope
  initial: T
  save: (next: T) => Promise<void>
}) => {
  let current = options.initial
  let uncertainty: unknown
  const worker = createSerialWorker({ parent: options.scope, closedMessage: "The document writer is closed." })

  return {
    current: (): T => current,
    update: (
      revise: (current: T) => T | undefined,
      publish?: (committed: T) => void,
    ): Promise<T> =>
      worker.serialize(async () => {
        if (uncertainty !== undefined) throw uncertainty
        const next = revise(current)
        if (next === undefined) return current
        try {
          await options.save(next)
        } catch (error) {
          if (error instanceof OwnerFileCommitUncertainError) uncertainty = error
          throw error
        }
        current = next
        publish?.(next)
        return next
      }),
    close: (): Promise<void> => worker.close(),
  }
}

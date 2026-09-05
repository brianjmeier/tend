import { OwnerFileCommitUncertainError } from "./owner-file"

/** A document has one queue and one publication point, after durable save.
 * Revisions, validation, and projections belong to the owning feature. */
export const createDurableDocument = <T>(options: {
  initial: T
  save: (next: T) => Promise<void>
}) => {
  let current = options.initial
  let tail: Promise<unknown> = Promise.resolve()
  let closed = false
  let uncertainty: unknown

  return {
    current: (): T => current,
    update: (
      revise: (current: T) => T | undefined,
      /** Synchronous handoff; callers own reporting and must not throw. */
      publish?: (committed: T) => void,
    ): Promise<T> => {
      if (closed) return Promise.reject(new Error("The document writer is closed."))
      const applied = tail.then(async () => {
        if (uncertainty !== undefined) throw uncertainty
        const next = revise(current)
        if (next === undefined) return current
        try {
          await options.save(next)
        } catch (error) {
          // A renamed but unacknowledged file cannot safely be overwritten
          // from the old in-memory revision. Reopening reconciles it.
          if (error instanceof OwnerFileCommitUncertainError) uncertainty = error
          throw error
        }
        current = next
        publish?.(next)
        return next
      })
      tail = applied.catch(() => {})
      return applied
    },
    close: async (): Promise<void> => {
      closed = true
      await tail
    },
  }
}

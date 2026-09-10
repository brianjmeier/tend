/**
 * One admitted operation under a scope: a child scope that holds the
 * operation until it settles, closed when it does, so the parent's drain
 * joins in-flight work and refuses new work synchronously. The inbox and
 * board presence each rolled this; an owner that consults `scope.accepting`
 * here keeps no `stopped` boolean beside it.
 */

import type { DaemonScope } from "./daemon-runtime"

export const admitOperation = <T>(
  parent: DaemonScope,
  operation: () => Promise<T>,
  /** Spoken when the parent is no longer accepting. */
  closedMessage: string,
): Promise<T> => {
  if (!parent.accepting) return Promise.reject(new Error(closedMessage))
  let work: DaemonScope
  try { work = parent.child() } catch (error) { return Promise.reject(error) }
  const settled = Promise.withResolvers<void>()
  work.own(() => settled.promise)
  return (async () => {
    try { return await operation() }
    finally { settled.resolve(); await work.close() }
  })()
}

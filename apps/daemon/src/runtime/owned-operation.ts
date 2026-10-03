
import type { DaemonScope } from "./daemon-runtime"

export const admitOperation = <T>(
  parent: DaemonScope,
  operation: () => Promise<T>,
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

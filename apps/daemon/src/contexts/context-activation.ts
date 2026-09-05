import type { LoopHost } from "./loop-host"
import { createManagedWorkScope } from "./managed-work"
import { makeTendHandle, retiredActivationError } from "../sessions/tend-handle"
import type { Tend } from "../../../../packages/tend/src/index"

export type ContextActivationLifetime = {
  readonly handle: Tend
  /** Install only in the writer's synchronous publication handoff. */
  install(): void
  /** Start the prepared loop after the committed activation pin is saved. */
  start(): void
  /** The complete, idempotent drain of this activation's resources. */
  retire(): Promise<void>
}

/** Construction and start preparation may refuse before publication. Once
 * prepared, the handle, managed scope, and loop have one lifetime owner. */
export const prepareContextActivation = (options: {
  contextId: string
  writer: Parameters<typeof makeTendHandle>[0]["writer"]
  sessionVerbs?: Parameters<typeof makeTendHandle>[0]["sessionVerbs"]
  inbox?: Parameters<typeof makeTendHandle>[0]["inbox"]
  prepareLoop?: (handle: Tend) => { host: LoopHost; prepareStart(): () => void }
  trackRetirement: (drain: Promise<void>) => void
}): ContextActivationLifetime => {
  let installed = false
  let revoked = false
  let retirement: Promise<void> | undefined
  const managedWork = createManagedWorkScope()
  const handle = makeTendHandle({
    contextId: options.contextId,
    writer: options.writer,
    sessionVerbs: options.sessionVerbs,
    inbox: options.inbox,
    revoked: () => !installed || revoked,
    managedWork,
  })
  const loop = options.prepareLoop?.(handle)
  const start = loop?.prepareStart()
  return {
    handle,
    install: () => { installed = true },
    start: () => { if (installed && !revoked) start?.() },
    retire: () => {
      if (retirement !== undefined) return retirement
      revoked = true
      const managedDrain = managedWork.retire(retiredActivationError(options.contextId))
      let loopDrain: Promise<void>
      try {
        loopDrain = Promise.resolve(loop?.host.stop())
      } catch (error) {
        loopDrain = Promise.reject(error)
      }
      retirement = Promise.allSettled([managedDrain, loopDrain]).then((results) => {
        const failed = results.find((result) => result.status === "rejected")
        if (failed?.status === "rejected") throw failed.reason
      })
      options.trackRetirement(retirement)
      return retirement
    },
  }
}

/** Callback-scoped custody for one or two ordered remote provision locks. */

import type { SshConnection } from "./machine-ssh"
import {
  type ProvisionGateFileDescriptor,
  type ProvisionLockIdentity,
  wrapProvisionLockCommands,
} from "./provision-lock-command"

export type ProvisionLockCustody = Readonly<{
  exited: Promise<unknown>
  release(): Promise<void>
}>

export type ProvisionLockTarget = Readonly<{
  identity: ProvisionLockIdentity
  acquire(signal: AbortSignal): Promise<ProvisionLockCustody>
}>

type ProvisionLockTargets =
  | readonly [ProvisionLockTarget]
  | readonly [ProvisionLockTarget, ProvisionLockTarget]

export type ProvisionLockLease = Readonly<{
  signal: AbortSignal
  checkpoint(): void
  runRemote: SshConnection["runRemote"]
}>

type AcquiredLock = Readonly<{
  target: ProvisionLockTarget
  custody: ProvisionLockCustody
}>

const throwFailures = (
  failures: readonly unknown[],
  fallbackMessage: string,
): never => {
  if (failures.length === 1) throw failures[0]
  const first = failures[0]
  throw new AggregateError(
    failures,
    first instanceof Error ? first.message : fallbackMessage,
  )
}

export const withProvisionLockLease = async <T>(input: {
  readonly targets: ProvisionLockTargets
  readonly execute: SshConnection["runRemote"]
  readonly holderScript: string
  readonly runnerScript: (
    gateFileDescriptor: ProvisionGateFileDescriptor,
  ) => string
  readonly lostError: () => unknown
  readonly isCancellation?: (error: unknown) => boolean
  readonly failureMessage?: string
  readonly operation: (lease: ProvisionLockLease) => Promise<T>
}): Promise<T> => {
  const acquired: AcquiredLock[] = []
  const inFlight = new Set<Promise<void>>()
  const abort = new AbortController()
  let closed = false
  let releasing = false
  let lost = false
  let lostFailure: unknown
  let publishLoss!: () => void
  const loss = new Promise<{ readonly kind: "lost" }>((resolve) => {
    publishLoss = () => resolve({ kind: "lost" })
  })
  const markLost = (): void => {
    if (releasing || lost) return
    lost = true
    try {
      lostFailure = input.lostError()
    } catch (error) {
      lostFailure = error
    }
    if (lostFailure === undefined) {
      lostFailure = new Error("Remote provision lock lease was lost.")
    }
    abort.abort()
    publishLoss()
  }
  const checkpoint = (): void => {
    if (lost) throw lostFailure
    if (closed) throw input.lostError()
  }
  const identities = ():
    | readonly [ProvisionLockIdentity]
    | readonly [ProvisionLockIdentity, ProvisionLockIdentity] => {
    const first = acquired[0]?.target.identity
    if (first === undefined) throw input.lostError()
    const second = acquired[1]?.target.identity
    return second === undefined ? [first] : [first, second]
  }
  const runRemote: SshConnection["runRemote"] = async (argv, options) => {
    checkpoint()
    const signal =
      options?.signal === undefined
        ? abort.signal
        : AbortSignal.any([options.signal, abort.signal])
    const command = Promise.resolve().then(() => {
      checkpoint()
      return input.execute(
        wrapProvisionLockCommands({
          locks: identities(),
          holderScript: input.holderScript,
          runnerScript: input.runnerScript,
          argv,
        }),
        { ...options, signal },
      )
    })
    const completed = command.then(
      (answer) => ({ kind: "completed" as const, answer }),
      (error: unknown) => ({ kind: "failed" as const, error }),
    )
    const drained = completed.then(() => undefined)
    inFlight.add(drained)
    void drained.finally(() => inFlight.delete(drained))
    const outcome = await Promise.race([completed, loss])
    if (outcome.kind === "lost") {
      await completed
      throw lostFailure
    }
    if (outcome.kind === "failed") throw outcome.error
    checkpoint()
    return outcome.answer
  }

  let value: T | undefined
  let primaryFailure: { readonly error: unknown } | undefined
  try {
    for (const target of input.targets) {
      checkpoint()
      const custody = await target.acquire(abort.signal)
      acquired.push({ target, custody })
      void custody.exited.then(markLost, markLost)
      await Promise.resolve()
      checkpoint()
    }
    value = await input.operation({
      signal: abort.signal,
      checkpoint,
      runRemote,
    })
    checkpoint()
  } catch (error) {
    primaryFailure = {
      error: lost ? lostFailure : error,
    }
  }

  closed = true
  abort.abort()
  await Promise.allSettled(inFlight)
  if (primaryFailure === undefined && lost) {
    primaryFailure = { error: lostFailure }
  }
  releasing = true
  const releaseFailures: unknown[] = []
  for (const lock of acquired.reverse()) {
    try {
      await lock.custody.release()
    } catch (error) {
      releaseFailures.push(error)
    }
  }

  const failures: unknown[] = []
  if (
    primaryFailure !== undefined &&
    !(
      releaseFailures.length > 0 &&
      input.isCancellation?.(primaryFailure.error) === true
    )
  ) {
    failures.push(primaryFailure.error)
  }
  failures.push(...releaseFailures)
  if (failures.length > 0) {
    throwFailures(
      failures,
      input.failureMessage ?? "Remote provision lock lease failed.",
    )
  }
  return value as T
}

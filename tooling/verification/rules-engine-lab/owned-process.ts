import type { Timers } from "../../../packages/protocol/src/timers"

export type GroupSignals = { send(pgid: number, signal: NodeJS.Signals): void }
export const hostGroupSignals: GroupSignals = { send: (pgid, signal) => { process.kill(-pgid, signal) } }

export type OwnedProcess = {
  readonly pid: number
  readonly exited: Promise<number>
  readonly exitCode: () => number | null
  stop(): Promise<void>
}

const signalGroup = (signals: GroupSignals, pid: number, signal: NodeJS.Signals, phase: string, exitCode: number | null): void => {
  try { signals.send(pid, signal) }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ESRCH") return
    throw new Error(`Owned process group ${pid} refused ${signal} during ${phase}; child exit code: ${exitCode ?? "pending"}.`, { cause: error })
  }
}

export const startReadyProcess = async (options: {
  command: readonly string[]
  cwd: string
  environment: Record<string, string>
  timers: Timers
  signals: GroupSignals
  signal: AbortSignal
  timeoutMs: number
  readiness: RegExp
  recordPid(pid: number): Promise<void>
  output(text: string): Promise<void>
}): Promise<OwnedProcess> => {
  const child = Bun.spawn([...options.command], { cwd: options.cwd, env: options.environment, detached: true, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
  const ready = Promise.withResolvers<void>()
  void ready.promise.catch(() => undefined)
  const onAbort = () => ready.reject(new Error("The owned process startup was cancelled."))
  options.signal.addEventListener("abort", onAbort, { once: true })
  if (options.signal.aborted) onAbort()
  let announced = false, stopping: Promise<void> | undefined
  const drain = async (stream: ReadableStream<Uint8Array>, checksReady: boolean): Promise<void> => {
    const decoder = new TextDecoder()
    let recent = ""
    for await (const chunk of stream) {
      const part = decoder.decode(chunk)
      await options.output(part)
      if (checksReady && !announced) {
        recent = (recent + part).slice(-2048)
        if (options.readiness.test(recent)) { announced = true; ready.resolve() }
      }
    }
  }
  const drains = [drain(child.stdout, true), drain(child.stderr, false)]
  const drainFailure = Promise.withResolvers<never>()
  void drainFailure.promise.catch(() => undefined)
  for (const running of drains) void running.catch((error) => { ready.reject(error); drainFailure.reject(error) })
  const exited = Promise.race([child.exited, drainFailure.promise])
  void exited.catch(() => undefined)
  const stop = (): Promise<void> => stopping ??= (async () => {
    const joined = Promise.all([child.exited, Promise.allSettled(drains)])
    const escalation = Promise.withResolvers<never>()
    let force: unknown, bound: unknown
    try {
      signalGroup(options.signals, child.pid, "SIGTERM", "stop", child.exitCode)
      force = options.timers.setTimeout(() => {
        try { signalGroup(options.signals, child.pid, "SIGKILL", "deadline", child.exitCode) }
        catch (error) { escalation.reject(error); return }
        bound = options.timers.setTimeout(() => escalation.reject(new Error(`Owned process group ${child.pid} did not join after SIGKILL.`)), 5000)
      }, 5000)
      const [, results] = await Promise.race([joined, escalation.promise])
      const failed = results.find((result): result is PromiseRejectedResult => result.status === "rejected")
      if (failed !== undefined) throw failed.reason
    } finally {
      if (force !== undefined) options.timers.clearTimeout(force)
      if (bound !== undefined) options.timers.clearTimeout(bound)
    }
  })()
  let timeout: unknown
  try {
    await options.recordPid(child.pid)
    await Promise.race([
      ready.promise,
      child.exited.then((code) => { throw new Error(`The child exited before ready (${code}).`) }),
      new Promise<never>((_, reject) => { timeout = options.timers.setTimeout(() => reject(new Error(`The child did not become ready within ${options.timeoutMs}ms.`)), options.timeoutMs) }),
    ])
    return { pid: child.pid, exited, exitCode: () => child.exitCode, stop }
  } catch (error) { await stop(); throw error }
  finally { if (timeout !== undefined) options.timers.clearTimeout(timeout); options.signal.removeEventListener("abort", onAbort) }
}

import { closeSync, openSync, readFileSync } from "node:fs"

export type CleanupError = [label: string, error: unknown]
export class HarnessFailure extends Error {
  constructor(readonly primary: unknown, readonly cleanupErrors: CleanupError[]) {
    super([...(primary === undefined ? [] : [`primary: ${primary}`]), ...cleanupErrors.map(([label, error]) => `${label}: ${error}`)].join("; "), { cause: primary })
  }
}

type Child = { pid: number; exited: Promise<number> }
type Spawn = (args: string[], options: { cwd: string; env: NodeJS.ProcessEnv; output: number }) => Child
export type CommandOptions = {
  cwd: string
  env: NodeJS.ProcessEnv
  log: string
  timeout?: number
  check?: boolean
  capture?: boolean
  observe?: () => Promise<void>
  signal?: AbortSignal
}
export type CommandResult = { returncode: number; stdout: string }
export type Command = (args: string[], options: CommandOptions) => Promise<CommandResult>

const spawn: Spawn = (args, { cwd, env, output }) => Bun.spawn(args, {
  cwd, env, stdin: "ignore", stdout: output, stderr: output, detached: true,
})

function waitForExit(exited: Promise<number>, milliseconds: number, signal?: AbortSignal): Promise<number | undefined> {
  return new Promise((resolve, reject) => {
    const done = () => { clearTimeout(timer); signal?.removeEventListener("abort", cancelled) }
    const cancelled = () => { done(); reject(signal!.reason) }
    const timer = setTimeout(() => { done(); resolve(undefined) }, Math.max(0, milliseconds))
    signal?.addEventListener("abort", cancelled, { once: true })
    if (signal?.aborted) cancelled()
    exited.then(code => { done(); resolve(code) }, error => { done(); reject(error) })
  })
}

/** One owner joins the process group before returning any timeout, cancellation or observer failure. */
export async function execute(args: string[], options: CommandOptions & {
  spawn?: Spawn
  signalGroup?: (pid: number, signal: NodeJS.Signals) => void
  joinTimeoutMs?: number
}): Promise<CommandResult> {
  options.signal?.throwIfAborted()
  console.log("Running:", args.join(" "))
  const output = openSync(options.log, "w", 0o600)
  let child: Child
  try { child = (options.spawn ?? spawn)(args, { cwd: options.cwd, env: options.env, output }) }
  finally { closeSync(output) }
  // An observer may await a nested command before the outer exit is consumed.
  void child.exited.catch(() => {})
  const deadline = performance.now() + (options.timeout ?? 1800) * 1000
  const checkDeadline = () => {
    options.signal?.throwIfAborted()
    if (performance.now() >= deadline) throw new Error(`Native command timed out after ${options.timeout ?? 1800}s`)
  }
  let code: number
  try {
    for (;;) {
      checkDeadline()
      await options.observe?.()
      checkDeadline()
      const remaining = deadline - performance.now()
      const result = await waitForExit(child.exited, options.observe ? Math.min(100, remaining) : remaining, options.signal)
      if (result !== undefined) {
        await options.observe?.()
        checkDeadline()
        code = result
        break
      }
    }
  } catch (primary) {
    const errors: CleanupError[] = []
    const signalGroup = options.signalGroup ?? ((pid, signal) => { process.kill(-pid, signal) })
    for (const signal of ["SIGTERM", "SIGKILL"] as const) {
      try { signalGroup(child.pid, signal) }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") errors.push([`signal ${signal}`, error]) }
      try {
        const joined = await waitForExit(child.exited, options.joinTimeoutMs ?? 10_000)
        if (joined !== undefined) break
        throw new Error(`Native command did not join after ${signal}`)
      } catch (error) { errors.push([`join after ${signal}`, error]) }
    }
    throw new HarnessFailure(primary, errors)
  }
  if (options.check !== false && code !== 0) throw new Error(`Native command exited ${code}: ${args.join(" ")}`)
  return { returncode: code, stdout: options.capture ? readFileSync(options.log, "utf8") : "" }
}

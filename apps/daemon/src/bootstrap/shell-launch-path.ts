import { Effect } from "effect"
import type { ProcessGroupSignals } from "../conversations/process-groups"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { withDeadline } from "../runtime/deadline"
import { foreignPromise, sleepOn } from "../runtime/foreign-work"
import type { Report } from "../runtime/report"
import type { Timers } from "../runtime/timers"
import { launchEnvironmentOf, pathDirectories, type LaunchEnvironment } from "../runtime/launch-environment"

export type LaunchShell = {
  readonly pid: number
  readonly stdout: ReadableStream<Uint8Array>
  readonly exited: Promise<number>
}

export const LAUNCH_PATH_BUDGET_MS = 10_000
export const LAUNCH_PATH_RETRY_FIRST_MS = 15_000
export const LAUNCH_PATH_RETRY_MAX_MS = 300_000
const STOP_BOUND_MS = 1_000
const OUTPUT_LIMIT = 64 * 1024
const MARK = "__TEND_LAUNCH_PATH__"
const ANSWER = new RegExp(`${MARK}([^\\n]*?)${MARK}`)

type Heard =
  | { readonly kind: "heard"; readonly text: string }
  | { readonly kind: "unreadable"; readonly failure: unknown }
  | { readonly kind: "expired" }

type Asked =
  | { readonly kind: "told"; readonly directories: readonly string[] }
  | { readonly kind: "missed"; readonly why: string; readonly failure?: unknown }

type ShellInput = {
  readonly scope: DaemonScope
  readonly shell: string | undefined
  readonly variables: Readonly<Record<string, string | undefined>>
  readonly spawn: (argv: string[]) => LaunchShell
  readonly groupSignals: ProcessGroupSignals
  readonly timers: Timers
  readonly report: Report
}

const listen = async (reader: ReadableStreamDefaultReader<Uint8Array>): Promise<Heard> => {
  const decoder = new TextDecoder()
  let text = ""
  try {
    for (;;) {
      const read = await reader.read()
      if (read.done) return { kind: "heard", text }
      text += decoder.decode(read.value, { stream: true })
      if (ANSWER.test(text) || text.length > OUTPUT_LIMIT) return { kind: "heard", text }
    }
  } catch (failure) {
    return { kind: "unreadable", failure }
  }
}

const askShell = async (shell: string, input: ShellInput): Promise<Asked> => {
  const { scope, spawn, groupSignals, timers, report } = input
  let child: LaunchShell
  let work: DaemonScope
  try {
    work = scope.child()
    child = spawn([shell, "-ilc", `printf '${MARK}%s${MARK}' "$PATH"`])
  } catch (failure) {
    return { kind: "missed", why: "could not start", failure }
  }
  const reader = child.stdout.getReader()
  work.own(async () => {
    groupSignals.signal(child.pid, "SIGKILL")
    await reader.cancel()
    await withDeadline(child.exited, {
      ms: STOP_BOUND_MS, timers,
      expired: () => { throw new Error(`${shell} did not exit within ${STOP_BOUND_MS} ms of its stop.`) },
    })
  })
  const heard = await withDeadline(listen(reader), { ms: LAUNCH_PATH_BUDGET_MS, timers, expired: (): Heard => ({ kind: "expired" }) })
  try { await work.close() }
  catch (failure) { report(`[tend] ${shell} was not stopped cleanly after telling the launch PATH.`, failure) }
  if (heard.kind === "expired") return { kind: "missed", why: `did not tell the launch PATH within ${LAUNCH_PATH_BUDGET_MS} ms` }
  if (heard.kind === "unreadable") return { kind: "missed", why: "could not tell the launch PATH", failure: heard.failure }
  const directories = pathDirectories(ANSWER.exec(heard.text)?.[1])
  if (directories.length === 0) return { kind: "missed", why: "answered no PATH" }
  return { kind: "told", directories }
}

export const shellLaunchEnvironment = async (input: ShellInput): Promise<LaunchEnvironment> => {
  const { scope, shell, variables, timers, report } = input
  let current = launchEnvironmentOf(variables)
  const environment: LaunchEnvironment = { variables: () => current.variables() }
  if (shell === undefined) return environment
  const learn = (told: readonly string[]): void => {
    current = launchEnvironmentOf({ ...variables, PATH: [...new Set([...told, ...pathDirectories(variables.PATH)])].join(":") })
  }
  const first = await askShell(shell, input)
  if (first.kind === "told") {
    learn(first.directories)
    return environment
  }
  report(`[tend] ${shell} ${first.why}; programs launch on the daemon's own PATH until it answers.`, first.failure)
  if (!scope.accepting) return environment
  scope.runFork(Effect.gen(function* () {
    let delayMs = LAUNCH_PATH_RETRY_FIRST_MS
    for (;;) {
      yield* sleepOn(timers, delayMs)
      const asked = yield* foreignPromise(() => askShell(shell, input), "settled")
      if (asked.kind === "told") {
        learn(asked.directories)
        report(`[tend] ${shell} told the launch PATH on a later ask; programs launch on it from now on.`)
        return
      }
      delayMs = Math.min(delayMs * 2, LAUNCH_PATH_RETRY_MAX_MS)
    }
  }))
  return environment
}

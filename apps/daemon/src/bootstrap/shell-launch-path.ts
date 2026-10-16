import type { ProcessGroupSignals } from "../conversations/process-groups"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { withDeadline } from "../runtime/deadline"
import type { Report } from "../runtime/report"
import type { Timers } from "../runtime/timers"

export type LaunchShell = {
  readonly pid: number
  readonly stdout: ReadableStream<Uint8Array>
  readonly exited: Promise<number>
}

export const LAUNCH_PATH_BUDGET_MS = 10_000
const STOP_BOUND_MS = 1_000
const OUTPUT_LIMIT = 64 * 1024
const MARK = "__TEND_LAUNCH_PATH__"
const ANSWER = new RegExp(`${MARK}([^\\n]*?)${MARK}`)

type Heard =
  | { readonly kind: "heard"; readonly text: string }
  | { readonly kind: "unreadable"; readonly failure: unknown }
  | { readonly kind: "expired" }

const directoriesOf = (path: string | undefined): readonly string[] =>
  (path ?? "").split(":").filter((directory) => directory.length > 0)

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

export const shellLaunchPath = async (input: {
  readonly scope: DaemonScope
  readonly shell: string | undefined
  readonly inherited: string | undefined
  readonly spawn: (argv: string[]) => LaunchShell
  readonly groupSignals: ProcessGroupSignals
  readonly timers: Timers
  readonly report: Report
}): Promise<string | undefined> => {
  const { scope, shell, inherited, spawn, groupSignals, timers, report } = input
  if (shell === undefined) return inherited
  const fallBack = (why: string, failure?: unknown): string | undefined => {
    report(`[tend] ${shell} ${why}; programs launch on the daemon's own PATH.`, failure)
    return inherited
  }
  let child: LaunchShell
  let work: DaemonScope
  try {
    work = scope.child()
    child = spawn([shell, "-ilc", `printf '${MARK}%s${MARK}' "$PATH"`])
  } catch (failure) {
    return fallBack("could not start", failure)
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
  if (heard.kind === "expired") return fallBack(`did not tell the launch PATH within ${LAUNCH_PATH_BUDGET_MS} ms`)
  if (heard.kind === "unreadable") return fallBack("could not tell the launch PATH", heard.failure)
  const told = directoriesOf(ANSWER.exec(heard.text)?.[1])
  if (told.length === 0) return fallBack("answered no PATH")
  return [...new Set([...told, ...directoriesOf(inherited)])].join(":")
}

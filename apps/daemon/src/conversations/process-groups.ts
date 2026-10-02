/**
 * A conversation's processes as one unit (CS-08). pi is spawned detached,
 * so it leads a process group of its own and everything it starts — a
 * shell, a test runner, a browser it backgrounds — stays in that group
 * unless it deliberately leaves. Ending the conversation signals the group,
 * not just pi: nothing a worker backgrounds survives it.
 *
 * The ledger is the durable half. A daemon that dies mid-conversation
 * cannot signal anything, so the group id is written beside the launch
 * files the moment the child stands and forgotten only once the group is
 * proven gone; the next boot reaps whatever is still recorded. A pid is
 * meaningless across a reboot, so each note carries the boot it was made
 * on and a note from another boot is dropped unsignalled.
 */

import { Duration, Effect, Option, Schedule } from "effect"
import { readdir, readFile, rm } from "node:fs/promises"
import { join } from "node:path"
import { writeOwnerFile } from "../state/owner-file"
import { foreignPromise } from "../runtime/foreign-work"
import { reporterOf, type Report } from "../runtime/report"

/** The host's view of one process group: `kill(-pgid, signal)`. Answers
 *  whether the group is still present. EPERM reads as present — Darwin
 *  keeps an exited, zombie-only group visible and refuses to signal it,
 *  and a group this daemon may not signal is not one it has proven gone. */
export type ProcessGroupSignals = {
  signal(pgid: number, signal: NodeJS.Signals | 0): boolean
}

export const hostProcessGroupSignals: ProcessGroupSignals = {
  signal: (pgid, signal) => {
    if (!Number.isSafeInteger(pgid) || pgid <= 1) throw new Error(`Not a process group: ${String(pgid)}.`)
    try { process.kill(-pgid, signal); return true }
    catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code === "ESRCH") return false
      if (code === "EPERM") return true
      throw error
    }
  },
}

export type ProcessGroupBudget = {
  /** How long the group gets to leave on SIGTERM before SIGKILL. */
  termGraceMs: number
  /** How long a SIGKILLed group gets to disappear — Linux keeps it present
   *  until the reaper collects its zombies, measured at up to ~1.9 s. */
  killGraceMs: number
}

const POLL = Duration.millis(50)

/**
 * TERM, a grace window, KILL, a grace window. `gone` is proven by ESRCH;
 * `survived` is a group still present at the end of the budget — reported
 * by the caller, never ignored, and its ledger note is kept for the next
 * boot to try again. An Effect, so a closing scope can interrupt the wait
 * and a test can run the budget against `TestClock`.
 */
export const retireProcessGroup = (
  pgid: number,
  signals: ProcessGroupSignals,
  budget: ProcessGroupBudget,
): Effect.Effect<"gone" | "survived"> => {
  const send = (signal: NodeJS.Signals | 0) => Effect.sync(() => signals.signal(pgid, signal))
  /* Polls until the group is gone, or the window closes on it. */
  const linger = (ms: number) => send(0).pipe(
    Effect.repeat({ until: present => !present, schedule: Schedule.spaced(POLL) }),
    Effect.as("gone" as const),
    Effect.timeoutOption(Duration.millis(ms)),
    Effect.map(Option.getOrElse(() => "survived" as const)),
  )
  return Effect.gen(function* () {
    if (!(yield* send("SIGTERM"))) return "gone"
    if ((yield* linger(budget.termGraceMs)) === "gone") return "gone"
    if (!(yield* send("SIGKILL"))) return "gone"
    return yield* linger(budget.killGraceMs)
  })
}

// ---------------------------------------------------------------------------
// The ledger
// ---------------------------------------------------------------------------

/** The boot a machine runs under, to the second: the instant minus the
 *  machine's uptime, both read at the composition root. Two readings on one
 *  boot agree within the jitter below. */
export const bootIdentity = (at: number, uptimeSeconds: number): number => Math.round(at / 1000 - uptimeSeconds)
const BOOT_JITTER_S = 5

export type ProcessGroupNote = { pgid: number; boot: number }

const SUFFIX = ".process-group"
const fileFor = (root: string, id: string) => {
  if (!/^sess-[a-zA-Z0-9-]+$/.test(id)) throw new Error("The process group session identity is invalid.")
  return join(root, `${id}${SUFFIX}`)
}

/** What a conversation host gives its pi client: the note's whole life. */
export type ProcessGroupLedger = {
  record(pgid: number): Promise<void>
  forget(): Promise<void>
}

export const processGroupLedger = (root: string, id: string, boot: number): ProcessGroupLedger => {
  const path = fileFor(root, id)
  return {
    record: pgid => writeOwnerFile(path, JSON.stringify({ pgid, boot } satisfies ProcessGroupNote), 0o600),
    forget: () => rm(path, { force: true }),
  }
}

const parseNote = (text: string): ProcessGroupNote | undefined => {
  try {
    const value: unknown = JSON.parse(text)
    if (typeof value !== "object" || value === null) return undefined
    const { pgid, boot } = value as Record<string, unknown>
    return Number.isSafeInteger(pgid) && (pgid as number) > 1 && Number.isSafeInteger(boot) ? { pgid: pgid as number, boot: boot as number } : undefined
  } catch { return undefined }
}

/**
 * Boot's sweep: every recorded group whose session this daemon does not
 * hold is retired. A note from another boot names nothing that exists any
 * more and is dropped; a group that survives the budget is reported and its
 * note kept, so the next boot tries again rather than forgetting it.
 */
export const reapProcessGroups = (
  root: string,
  retained: ReadonlySet<string>,
  options: {
    signals?: ProcessGroupSignals
    budget: ProcessGroupBudget
    report?: Report
    /** The boot this daemon runs under (`bootIdentity`). */
    boot: number
  },
): Effect.Effect<{ reaped: number[]; survived: number[] }, unknown> => Effect.gen(function* () {
  const signals = options.signals ?? hostProcessGroupSignals
  const report = reporterOf(options.report)
  const { boot } = options
  /* Filesystem calls settle on their own; the join retains custody. */
  const files = <A>(work: () => Promise<A>) => foreignPromise(work, "settled")
  const names = yield* files(() => readdir(root).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return []
    throw error
  }))
  const reaped: number[] = []
  const survived: number[] = []
  for (const name of names) {
    if (!name.endsWith(SUFFIX)) continue
    const id = name.slice(0, -SUFFIX.length)
    if (!/^sess-[a-zA-Z0-9-]+$/.test(id) || retained.has(id)) continue
    const path = join(root, name)
    const note = parseNote(yield* files(() => readFile(path, "utf8").catch(() => "")))
    if (note !== undefined && Math.abs(note.boot - boot) <= BOOT_JITTER_S) {
      if ((yield* retireProcessGroup(note.pgid, signals, options.budget)) === "survived") {
        survived.push(note.pgid)
        report(`[tend] the process group ${String(note.pgid)} left by conversation "${id}" survived SIGKILL; its note is kept for the next boot.`)
        continue
      }
      reaped.push(note.pgid)
    }
    yield* files(() => rm(path, { force: true }))
  }
  return { reaped, survived }
})

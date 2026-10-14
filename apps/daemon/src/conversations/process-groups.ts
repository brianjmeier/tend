
import { Duration, Effect, Schedule } from "effect"
import { readdir, readFile, rm } from "node:fs/promises"
import { join } from "node:path"
import { writeOwnerFile } from "../state/owner-file"
import { foreignPromise } from "../runtime/foreign-work"
import { reporterOf, type Report } from "../runtime/report"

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
  termGraceMs: number
  killGraceMs: number
}

const POLL = Duration.millis(50)

/** How long the group may linger after each signal, as a wait that ends
 *  when the grace is spent — one the caller may cut short. */
export type ProcessGroupGrace = {
  readonly term: Effect.Effect<void>
  readonly kill: Effect.Effect<void>
}

export const retireProcessGroup = (
  pgid: number,
  signals: ProcessGroupSignals,
  budget: ProcessGroupBudget,
): Effect.Effect<"gone" | "survived"> =>
  retireProcessGroupWithin(pgid, signals, {
    term: Effect.sleep(Duration.millis(budget.termGraceMs)),
    kill: Effect.sleep(Duration.millis(budget.killGraceMs)),
  })

export const retireProcessGroupWithin = (
  pgid: number,
  signals: ProcessGroupSignals,
  grace: ProcessGroupGrace,
): Effect.Effect<"gone" | "survived"> => {
  const send = (signal: NodeJS.Signals | 0) => Effect.sync(() => signals.signal(pgid, signal))
  const linger = (spent: Effect.Effect<void>) => Effect.raceFirst(
    send(0).pipe(
      Effect.repeat({ until: present => !present, schedule: Schedule.spaced(POLL) }),
      Effect.as("gone" as const),
    ),
    Effect.as(spent, "survived" as const),
  )
  return Effect.gen(function* () {
    if (!(yield* send("SIGTERM"))) return "gone"
    if ((yield* linger(grace.term)) === "gone") return "gone"
    if (!(yield* send("SIGKILL"))) return "gone"
    return yield* linger(grace.kill)
  })
}


export const bootIdentity = (at: number, uptimeSeconds: number): number => Math.round(at / 1000 - uptimeSeconds)
const BOOT_JITTER_S = 5

export type ProcessGroupNote = { pgid: number; boot: number }

const SUFFIX = ".process-group"
const fileFor = (root: string, id: string) => {
  if (!/^sess-[a-zA-Z0-9-]+$/.test(id)) throw new Error("The process group session identity is invalid.")
  return join(root, `${id}${SUFFIX}`)
}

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

export const reapProcessGroups = (
  root: string,
  retained: ReadonlySet<string>,
  options: {
    signals?: ProcessGroupSignals
    budget: ProcessGroupBudget
    report?: Report
    boot: number
  },
): Effect.Effect<{ reaped: number[]; survived: number[] }, unknown> => Effect.gen(function* () {
  const signals = options.signals ?? hostProcessGroupSignals
  const report = reporterOf(options.report)
  const { boot } = options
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

import type { StationHealth, StationHealthListing } from "tend"

import { isInstant, isRecord, isString } from "./lib/decode"
import { engineFor } from "./lib/rules-engine/table"

export type FixPhase = "fixing" | "waiting" | "watching" | "healthy" | "failed-again" | "needs-you" | "let-go"

export type Failure = { kind: string; detail: string; stack: readonly string[] }

export type Recorded =
  | { kind: "pushed"; commit: string }
  | { kind: "unpushed"; commit: string | null; reason: string }

export type Landing = { at: number; summary: string; sourceDigest: string; fingerprint: string; recorded: Recorded }

export type Fix = {
  id: string
  stationId: string
  machine: string
  title: string
  destinationName: string
  failure: Failure
  fixer: string | null
  expectedSourceDigest: string
  phase: FixPhase
  landings: readonly Landing[]
  watchingSince: number | null
  reason: string | null
  openedAt: number
}

export type FixBook = { next: number; fixes: readonly Fix[] }

export const EMPTY_BOOK: FixBook = { next: 1, fixes: [] }

export const FIX_HOLD_MS = 10 * 60 * 1000

export const FAILURE_KINDS: readonly string[] = Object.freeze(["stopped-after-failure", "restarted-after-failure", "reload-failing", "loop-failing", "arrival-failing"])

export const CLOSED_PHASES: readonly FixPhase[] = ["healthy", "let-go"]

export const isOpen = (fix: Fix): boolean => !CLOSED_PHASES.includes(fix.phase)


export const failureOf = (station: StationHealth): Failure | null => {
  const ranked = FAILURE_KINDS.flatMap((kind) => station.conditions.filter((condition) => condition.kind === kind))
  const first = ranked[0]
  return first === undefined ? null : { kind: first.kind, detail: first.detail, stack: station.stack }
}

export type FailingStation = { station: StationHealth; machine: string; failure: Failure }

export const failingStationsOf = (listing: StationHealthListing, own: string): readonly FailingStation[] =>
  listing.hosts.flatMap((host) => host.stations.flatMap((station) => {
    const failure = station.stationId === own ? null : failureOf(station)
    return failure === null ? [] : [{ station, machine: host.machine, failure }]
  }))

export const stationOn = (listing: StationHealthListing, machine: string, stationId: string): StationHealth | null =>
  listing.hosts.find((host) => host.machine === machine)?.stations.find((station) => station.stationId === stationId) ?? null

export const openFixOf = (book: FixBook, stationId: string, machine: string): Fix | null =>
  book.fixes.find((fix) => isOpen(fix) && fix.stationId === stationId && fix.machine === machine) ?? null

const replaced = (book: FixBook, next: Fix): FixBook => ({ ...book, fixes: book.fixes.map((fix) => fix.id === next.id ? next : fix) })

export const fixNamed = (book: FixBook, id: string): Fix => {
  const found = book.fixes.find((fix) => fix.id === id)
  if (found === undefined) throw new Error(`No fix ${id} is in Upkeep.`)
  return found
}

export const fixOfFixer = (book: FixBook, session: string): Fix => {
  const found = book.fixes.find((fix) => fix.fixer === session && isOpen(fix))
  if (found === undefined) throw new Error("No open fix in Upkeep belongs to this session.")
  return found
}

export type Opening = { stationId: string; machine: string; title: string; destinationName: string; failure: Failure; expectedSourceDigest: string; at: number }

export const opened = (book: FixBook, opening: Opening): { book: FixBook; fix: Fix } => {
  const standing = openFixOf(book, opening.stationId, opening.machine)
  if (standing !== null) return { book, fix: standing }
  const fix: Fix = { id: `F-${book.next}`, stationId: opening.stationId, machine: opening.machine, title: opening.title, destinationName: opening.destinationName,
    failure: opening.failure, fixer: null, expectedSourceDigest: opening.expectedSourceDigest, phase: "fixing", landings: [], watchingSince: null, reason: null, openedAt: opening.at }
  return { book: { next: book.next + 1, fixes: [...book.fixes, fix] }, fix }
}

export const withFixer = (book: FixBook, id: string, session: string): FixBook => replaced(book, { ...fixNamed(book, id), fixer: session })

const LANDABLE: readonly FixPhase[] = ["fixing", "failed-again", "needs-you"]

export const landable = (book: FixBook, session: string): Fix => {
  const fix = fixOfFixer(book, session)
  if (!LANDABLE.includes(fix.phase)) throw new Error(`${fix.id} already landed and Upkeep is watching it run; wait for its word.`)
  return fix
}

export const landedFix = (book: FixBook, session: string, landing: Landing): { book: FixBook; fix: Fix } => {
  const fix = landable(book, session)
  const next: Fix = { ...fix, phase: "waiting", landings: [...fix.landings, landing], expectedSourceDigest: landing.sourceDigest, watchingSince: null, reason: null }
  return { book: replaced(book, next), fix: next }
}

export const cannotFix = (book: FixBook, session: string, reason: string): { book: FixBook; fix: Fix } => {
  const fix = fixOfFixer(book, session)
  const next: Fix = { ...fix, phase: "needs-you", reason }
  return { book: replaced(book, next), fix: next }
}

export const letGo = (book: FixBook, id: string): { book: FixBook; fix: Fix } => {
  const fix = fixNamed(book, id)
  if (!isOpen(fix)) throw new Error(`${fix.id} is already ${fix.phase}.`)
  const next: Fix = { ...fix, phase: "let-go" }
  return { book: replaced(book, next), fix: next }
}

export type Move = "stay" | "watching" | "failed-again" | "needs-you" | "healthy"

type Facts = { fix: Fix; runs: string | null; failing: boolean; now: number }

const lastLanding = (fix: Fix): Landing | null => fix.landings.at(-1) ?? null
const runsLanded = (f: Facts): boolean => lastLanding(f.fix) !== null && f.runs === lastLanding(f.fix)?.fingerprint
const heldWindow = (f: Facts): boolean => f.fix.watchingSince !== null && f.now - f.fix.watchingSince >= FIX_HOLD_MS

const { check, branch, otherwise, table, show } = engineFor<Facts>()

const isWatched = check("isWatched", "nothing landed to watch", (f) => f.fix.phase === "waiting" || f.fix.phase === "watching")
const isWaiting = check("isWaiting", "not waiting for its reload", (f) => f.fix.phase === "waiting")
const isWatching = check("isWatching", "not watching a landed version", (f) => f.fix.phase === "watching")
const isSeen = check("isSeen", "its machine's health names no such station", (f) => f.runs !== null)
const runsTheLanding = check("runsTheLanding", "the landed version does not run yet", runsLanded)
const isFailing = check("isFailing", "no failure stands", (f) => f.failing)
const isSecondLanding = check("isSecondLanding", "its first landing", (f) => f.fix.landings.length >= 2)
const heldTheWindow = check("heldTheWindow", "the hold window is not over", heldWindow)

const MOVES = table<Move>([
  branch("Failed again after its second landing", [isWatched, runsTheLanding, isFailing, isSecondLanding], () => "needs-you"),
  branch("Failed again", [isWatched, runsTheLanding, isFailing], () => "failed-again"),
  branch("The landed version runs", [isWaiting, runsTheLanding], () => "watching"),
  branch("Held the window", [isWatching, isSeen, runsTheLanding, heldTheWindow], () => "healthy"),
], otherwise("Unchanged", () => "stay"))

export const moveOf = (fix: Fix, station: StationHealth | null, now: number): Move =>
  show(MOVES, { fix, runs: station?.activation?.fingerprint ?? null, failing: station !== null && failureOf(station) !== null, now }).value

const failedWith = (fix: Fix, phase: FixPhase, station: StationHealth | null): Fix => ({ ...fix, phase, failure: (station === null ? null : failureOf(station)) ?? fix.failure })

const APPLY: Readonly<Record<Move, (fix: Fix, station: StationHealth | null, now: number) => Fix>> = {
  stay: (fix) => fix,
  watching: (fix, _station, now) => ({ ...fix, phase: "watching", watchingSince: now }),
  "failed-again": (fix, station) => failedWith(fix, "failed-again", station),
  "needs-you": (fix, station) => failedWith(fix, "needs-you", station),
  healthy: (fix) => ({ ...fix, phase: "healthy" }),
}

const moved = (fix: Fix, move: Move, station: StationHealth | null, now: number): Fix => APPLY[move](fix, station, now)

export type Moved = { fix: Fix; move: Exclude<Move, "stay"> }

export const afterHealth = (book: FixBook, listing: StationHealthListing, now: number): { book: FixBook; moves: readonly Moved[] } => {
  const moves: Moved[] = []
  const fixes = book.fixes.map((fix) => {
    const station = stationOn(listing, fix.machine, fix.stationId)
    const move = isOpen(fix) ? moveOf(fix, station, now) : "stay"
    const next = moved(fix, move, station, now)
    if (move !== "stay") moves.push({ fix: next, move })
    return next
  })
  return { book: { ...book, fixes }, moves }
}

export const FIX_BOOK = { name: "fixes.json", version: 1 }

const refused = (): never => { throw new Error(`${FIX_BOOK.name} does not hold Upkeep's fixes.`) }
const record = (value: unknown): Record<string, unknown> => isRecord(value) ? value : refused()
const text = (value: unknown): string => isString(value) ? value : refused()
const textOrNull = (value: unknown): string | null => value === null ? null : text(value)
const instant = (value: unknown): number => isInstant(value) ? value : refused()
const instantOrNull = (value: unknown): number | null => value === null ? null : instant(value)
const list = (value: unknown): readonly unknown[] => Array.isArray(value) ? value : refused()
const PHASES: readonly FixPhase[] = ["fixing", "waiting", "watching", "healthy", "failed-again", "needs-you", "let-go"]
const phaseOf = (value: unknown): FixPhase => PHASES.includes(value as FixPhase) ? value as FixPhase : refused()

const decodeFailure = (value: unknown): Failure => {
  const failure = record(value)
  return { kind: text(failure.kind), detail: text(failure.detail), stack: list(failure.stack).map(text) }
}

const decodeRecorded = (value: unknown): Recorded => {
  const recorded = record(value)
  if (recorded.kind === "pushed") return { kind: "pushed", commit: text(recorded.commit) }
  if (recorded.kind === "unpushed") return { kind: "unpushed", commit: textOrNull(recorded.commit), reason: text(recorded.reason) }
  return refused()
}

const decodeLanding = (value: unknown): Landing => {
  const landing = record(value)
  return { at: instant(landing.at), summary: text(landing.summary), sourceDigest: text(landing.sourceDigest), fingerprint: text(landing.fingerprint), recorded: decodeRecorded(landing.recorded) }
}

const decodeFix = (value: unknown): Fix => {
  const fix = record(value)
  return {
    id: text(fix.id), stationId: text(fix.stationId), machine: text(fix.machine), title: text(fix.title), destinationName: text(fix.destinationName),
    failure: decodeFailure(fix.failure), fixer: textOrNull(fix.fixer), expectedSourceDigest: text(fix.expectedSourceDigest), phase: phaseOf(fix.phase),
    landings: list(fix.landings).map(decodeLanding), watchingSince: instantOrNull(fix.watchingSince), reason: textOrNull(fix.reason), openedAt: instant(fix.openedAt),
  }
}

export const decodeBook = (value: unknown): FixBook => {
  const stored = record(value)
  if (stored.version !== FIX_BOOK.version) refused()
  return { next: instant(stored.next), fixes: list(stored.fixes).map(decodeFix) }
}

export const encodeBook = (book: FixBook): unknown => ({ version: FIX_BOOK.version, next: book.next, fixes: book.fixes })

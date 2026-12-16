import type { Answer, TendyId } from "../../../../packages/protocol/src/index"
import type { TurnEvent, TurnEvents } from "../../../../packages/programs/src/index"
import { resultCallsWords } from "../../../../packages/tend/src/holding"
import type { CallName } from "../../../../packages/tend/src/ids"
import { getTendy, type Roster, type RosterEntry } from "../../../../packages/tend/src/ports"
import type { Report } from "../scope/task"
import { isOver, type Finishing } from "../tendies/finishing"

export type FinishingOptions = {
  readonly turns: Pick<TurnEvents, "subscribe">
  readonly roster: () => Roster
  readonly runs: (tendy: TendyId) => boolean
  readonly kept: (tendy: TendyId) => Finishing | "none"
  readonly keep: (tendy: TendyId, finishing: Finishing) => Promise<void>
  readonly send: (to: TendyId, words: string, key: string) => Promise<Answer>
  readonly owes: (entry: RosterEntry) => readonly CallName[]
  readonly own: (what: string, work: (signal: AbortSignal) => Promise<void>) => void
  readonly report: Report
}

export type Finished = {
  resulted(tendy: TendyId): void
  assigned(tendy: TendyId): void
  follow(signal: AbortSignal): Promise<void>
}

export const finishedWords = (name: string, outcome: string, words: string): string => `${name} finished: ${outcome}: ${words}`

export const idleTwiceWords = (name: string): string => `${name} went idle twice without a result`

const LEAVE_RESULT = "garden.leaveResult"

export const idleReminder = (calls: readonly CallName[], starter: string | null): string =>
  `Your turn ended with no result, and nothing you run or started still works toward it. When your work is finished, leave your result with ${calls.length === 0 ? LEAVE_RESULT : resultCallsWords(calls)}${starter === null ? "." : `: ${starter}, who started you, is woken by it.`}`

type Ended = Extract<TurnEvent, { readonly kind: "ended" }>

type Occasion = { readonly kind: "ended"; readonly ended: Ended } | { readonly kind: "settled" } | { readonly kind: "result" }

type Mail = { readonly to: TendyId; readonly words: string; readonly key: string }

type Judged = { readonly next: Finishing; readonly mail: Mail | null }

const closed = (finishing: Finishing): Finishing => ({ ...finishing, round: { ...finishing.round, state: "closed" } })

const missed = (finishing: Finishing): Finishing => ({ ...finishing, round: { ...finishing.round, state: "missed" } })

const nextRound = (finishing: Finishing): Finishing => ({ ...finishing, round: { n: finishing.round.n + 1, state: "open" } })

const keyOf = (tendy: TendyId, finishing: Finishing, what: "reminder" | "idle"): string => `finishing/${tendy}/${finishing.round.n}/${what}`

export const finishing = ({ turns, roster, runs, kept, keep, send, owes, own, report }: FinishingOptions): Finished => {
  const latest = new Map<TendyId, Finishing>()
  const open = new Set<TendyId>()
  const closedWhenBegun = new Set<TendyId>()

  const partOf = (tendy: TendyId): Finishing | "none" => latest.get(tendy) ?? kept(tendy)

  const owesThisRound = (child: Finishing | "none", tendy: TendyId, round: number): boolean =>
    child !== "none" && child.starter === tendy && !isOver(child.round) && (child.starterRound === null || child.starterRound === round)

  const waitsOnChildren = (tendy: TendyId, round: number, entries: readonly RosterEntry[]): boolean => entries.some((child) => owesThisRound(partOf(child.id), tendy, round))

  const resultPath = (entry: RosterEntry, part: Finishing, starter: RosterEntry | null): Judged | null => {
    const result = entry.result
    if (result === null || (part.told.kind === "result" && part.told.id === result.id)) return null
    const next: Finishing = { ...closed(part), told: { kind: "result", id: result.id } }
    return { next, mail: starter === null ? null : { to: starter.id, words: finishedWords(entry.name, result.outcome, result.words), key: `finishing/${entry.id}/result/${result.id}` } }
  }

  const idlePath = (entry: RosterEntry, part: Finishing, starter: RosterEntry | null): Judged | null => {
    if (isOver(part.round)) return null
    const calls = owes(entry)
    if (starter === null && calls.length === 0) return { next: closed(part), mail: null }
    if (part.round.state === "open") return { next: { ...part, round: { ...part.round, state: "reminded" } }, mail: { to: entry.id, words: idleReminder(calls, starter?.name ?? null), key: keyOf(entry.id, part, "reminder") } }
    return { next: missed(part), mail: starter === null ? null : { to: starter.id, words: idleTwiceWords(entry.name), key: keyOf(entry.id, part, "idle") } }
  }

  const waiting = (tendy: TendyId, round: number, occasion: Occasion, entries: readonly RosterEntry[]): boolean => {
    if (occasion.kind === "ended" && occasion.ended.after !== "nothing") return true
    return runs(tendy) || waitsOnChildren(tendy, round, entries)
  }

  const roundOf = (tendy: TendyId): number | null => {
    const part = partOf(tendy)
    return part === "none" ? null : part.round.n
  }

  const reopened = (tendy: TendyId, part: Finishing, occasion: Occasion): Finishing => {
    if (occasion.kind !== "ended" || !isOver(part.round) || !closedWhenBegun.has(tendy)) return part
    const begun = occasion.ended.begun
    return begun.kind === "tendy" && begun.tendy === part.starter ? { ...nextRound(part), starterRound: roundOf(begun.tendy) } : part
  }

  const settle = (tendy: TendyId, was: Finishing, next: Finishing, mails: readonly Mail[]): void => {
    if (next === was && mails.length === 0) return
    latest.set(tendy, next)
    own(`telling how ${tendy} finished`, async () => {
      for (const mail of mails) {
        const answer = await send(mail.to, mail.words, mail.key)
        if (answer.kind === "refused") {
          if (latest.get(tendy) === next) latest.delete(tendy)
          return report(`telling ${mail.to} how ${tendy} finished`, new Error(answer.refusal.why))
        }
      }
      if (latest.get(tendy) === next) await keep(tendy, next)
    })
  }

  const idleJudged = (occasion: Occasion, entry: RosterEntry, part: Finishing, starter: RosterEntry | null, entries: readonly RosterEntry[]): Judged | null => {
    if (occasion.kind === "result") return null
    if (occasion.kind === "ended" && occasion.ended.begun.kind === "person") return null
    return waiting(entry.id, part.round.n, occasion, entries) ? null : idlePath(entry, part, starter)
  }

  const judgeEntry = (entry: RosterEntry, occasion: Occasion, was: Finishing, starter: RosterEntry | null, entries: readonly RosterEntry[]): void => {
    const tendy = entry.id
    if (occasion.kind === "ended" && occasion.ended.how === "stopped") return settle(tendy, was, closed(was), [])
    const part = reopened(tendy, was, occasion)
    const result = resultPath(entry, part, starter)
    if (result !== null) closedWhenBegun.delete(tendy)
    const told = result?.next ?? part
    const idle = idleJudged(occasion, entry, told, starter, entries)
    settle(tendy, was, idle?.next ?? told, [result?.mail ?? null, idle?.mail ?? null].filter((mail): mail is Mail => mail !== null))
  }

  const judge = (tendy: TendyId, occasion: Occasion): void => {
    const was = partOf(tendy)
    if (was === "none") return
    const now = roster()
    const entry = getTendy(now, tendy)
    if (entry !== null) judgeEntry(entry, occasion, was, was.starter === null ? null : getTendy(now, was.starter), now.entries)
  }

  const resume = (): void => {
    const { entries } = roster()
    const listed = new Map<TendyId, RosterEntry>()
    for (const entry of entries) if (!listed.has(entry.id)) listed.set(entry.id, entry)
    listed.forEach((entry) => {
      if (entry.result === null) return
      const was = partOf(entry.id)
      if (was !== "none") judgeEntry(entry, { kind: "result" }, was, was.starter === null ? null : listed.get(was.starter) ?? null, entries)
    })
  }

  const begun = (tendy: TendyId): void => {
    open.add(tendy)
    const part = partOf(tendy)
    if (part !== "none" && isOver(part.round)) closedWhenBegun.add(tendy)
    else closedWhenBegun.delete(tendy)
  }

  const heard = (tendy: TendyId, event: TurnEvent): void => {
    if (event.kind === "started") begun(tendy)
    if (event.kind === "ended") open.delete(tendy)
    if (event.kind === "ended" && event.of === "work") judge(tendy, { kind: "ended", ended: event })
    if (event.kind === "ended") closedWhenBegun.delete(tendy)
    if (event.kind === "background" && event.work === "none" && !open.has(tendy)) judge(tendy, { kind: "settled" })
  }

  return {
    resulted: (tendy) => judge(tendy, { kind: "result" }),
    assigned: (tendy) => {
      const was = partOf(tendy)
      if (was === "none") return
      settle(tendy, was, nextRound(was), [])
    },
    follow: async (signal) => {
      resume()
      for await (const { tendy, event } of turns.subscribe(signal)) {
        try {
          heard(tendy, event)
        } catch (error) {
          report(`judging whether ${tendy} finished`, error)
        }
      }
    },
  }
}

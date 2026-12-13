import type { Answer, TendyId } from "../../../../packages/protocol/src/index"
import type { TurnEvent, TurnEvents } from "../../../../packages/programs/src/index"
import { getTendy, type Roster, type RosterEntry } from "../../../../packages/tend/src/ports"
import type { Report } from "../scope/task"
import type { Finishing } from "../tendies/finishing"

export type FinishingOptions = {
  readonly turns: Pick<TurnEvents, "subscribe">
  readonly roster: () => Roster
  readonly busy: (tendy: TendyId) => boolean
  readonly kept: (tendy: TendyId) => Finishing | "none"
  readonly keep: (tendy: TendyId, finishing: Finishing) => Promise<void>
  readonly send: (to: TendyId, words: string, key: string) => Promise<Answer>
  readonly own: (what: string, work: (signal: AbortSignal) => Promise<void>) => void
  readonly report: Report
}

export type Finished = {
  resulted(tendy: TendyId): void
  follow(signal: AbortSignal): Promise<void>
}

export const finishedWords = (name: string, outcome: string, words: string): string => `${name} finished: ${outcome}: ${words}`

export const idleTwiceWords = (name: string): string => `${name} went idle twice without a result`

export const idleReminder = (starter: string): string =>
  `Your turn ended with no result, and nothing you started is still running. When your work is finished, leave your result with garden.leaveResult: ${starter}, who started you, is woken by it.`

type Ended = Extract<TurnEvent, { readonly kind: "ended" }>

type Occasion = { readonly kind: "ended"; readonly ended: Ended } | { readonly kind: "settled" } | { readonly kind: "result" }

type Mail = { readonly to: TendyId; readonly words: string; readonly key: string }

type Judged = { readonly next: Finishing; readonly mail: Mail | null }

const closed = (finishing: Finishing): Finishing => ({ ...finishing, round: { ...finishing.round, state: "closed" } })

const keyOf = (tendy: TendyId, finishing: Finishing, what: "reminder" | "idle"): string => `finishing/${tendy}/${finishing.round.n}/${what}`

export const finishing = ({ turns, roster, busy, kept, keep, send, own, report }: FinishingOptions): Finished => {
  const latest = new Map<TendyId, Finishing>()
  const open = new Set<TendyId>()
  const closedWhenBegun = new Set<TendyId>()

  const partOf = (tendy: TendyId): Finishing | "none" => latest.get(tendy) ?? kept(tendy)

  const waitsOnChildren = (tendy: TendyId, entries: readonly RosterEntry[]): boolean =>
    entries.some((child) => {
      const part = partOf(child.id)
      return part !== "none" && part.starter === tendy && (part.round.state !== "closed" || child.state.kind !== "idle")
    })

  const resultPath = (entry: RosterEntry, part: Finishing, live: boolean): Judged | null => {
    const result = entry.result
    if (result === null || (part.told.kind === "result" && part.told.id === result.id)) return null
    const next: Finishing = { ...closed(part), told: { kind: "result", id: result.id } }
    return { next, mail: live ? { to: part.starter, words: finishedWords(entry.name, result.outcome, result.words), key: `finishing/${entry.id}/result/${result.id}` } : null }
  }

  const idlePath = (entry: RosterEntry, part: Finishing, starter: RosterEntry | null): Judged | null => {
    if (part.round.state === "closed") return null
    if (starter === null) return { next: closed(part), mail: null }
    if (part.round.state === "open") return { next: { ...part, round: { ...part.round, state: "reminded" } }, mail: { to: entry.id, words: idleReminder(starter.name), key: keyOf(entry.id, part, "reminder") } }
    return { next: closed(part), mail: { to: part.starter, words: idleTwiceWords(entry.name), key: keyOf(entry.id, part, "idle") } }
  }

  const waiting = (tendy: TendyId, occasion: Occasion, entries: readonly RosterEntry[]): boolean => {
    if (occasion.kind === "ended" && occasion.ended.after !== "nothing") return true
    return busy(tendy) || waitsOnChildren(tendy, entries)
  }

  const reopened = (tendy: TendyId, part: Finishing, occasion: Occasion): Finishing => {
    if (occasion.kind !== "ended" || part.round.state !== "closed" || !closedWhenBegun.has(tendy)) return part
    const begun = occasion.ended.begun
    return begun.kind === "tendy" && begun.tendy === part.starter ? { ...part, round: { n: part.round.n + 1, state: "open" } } : part
  }

  const settle = (tendy: TendyId, was: Finishing, next: Finishing, mails: readonly Mail[]): void => {
    if (next === was && mails.length === 0) return
    latest.set(tendy, next)
    own(`telling how ${tendy} finished`, async () => {
      for (const mail of mails) {
        const answer = await send(mail.to, mail.words, mail.key)
        if (answer.kind !== "refused") continue
        if (latest.get(tendy) === next) latest.delete(tendy)
        return report(`telling ${mail.to} how ${tendy} finished`, new Error(answer.refusal.why))
      }
      await keep(tendy, next)
    })
  }

  const idleJudged = (occasion: Occasion, entry: RosterEntry, part: Finishing, starter: RosterEntry | null, entries: readonly RosterEntry[]): Judged | null => {
    if (occasion.kind === "result") return null
    if (occasion.kind === "ended" && occasion.ended.begun.kind === "person") return null
    return waiting(entry.id, occasion, entries) ? null : idlePath(entry, part, starter)
  }

  const judge = (tendy: TendyId, occasion: Occasion): void => {
    const was = partOf(tendy)
    if (was === "none") return
    const entries = roster().entries
    const entry = getTendy({ entries }, tendy)
    if (entry === null) return
    const starter = getTendy({ entries }, was.starter)
    if (occasion.kind === "ended" && occasion.ended.how === "stopped") return settle(tendy, was, closed(was), [])
    const part = reopened(tendy, was, occasion)
    const result = resultPath(entry, part, starter !== null)
    if (result !== null) closedWhenBegun.delete(tendy)
    const told = result?.next ?? part
    const idle = idleJudged(occasion, entry, told, starter, entries)
    settle(tendy, was, idle?.next ?? told, [result?.mail ?? null, idle?.mail ?? null].filter((mail): mail is Mail => mail !== null))
  }

  const begun = (tendy: TendyId): void => {
    open.add(tendy)
    const part = partOf(tendy)
    if (part !== "none" && part.round.state === "closed") closedWhenBegun.add(tendy)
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
    follow: async (signal) => {
      for (const entry of roster().entries) judge(entry.id, { kind: "result" })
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

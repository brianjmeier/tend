import { A_FREE_TURN, type TendyId } from "../../../../packages/protocol/src/index"
import type { Report } from "../scope/task"
import { eachChange, type Pulse } from "../serve/pulse"
import type { Conversation } from "../turns/index"

export type AtOnce = "free" | number

export type Placed = { readonly id: TendyId; readonly parent: TendyId | null }

export type PaceParts = {
  readonly backyard: () => TendyId | null
  readonly placed: () => readonly Placed[]
  readonly atOnce: () => AtOnce
  readonly talk: (tendy: TendyId) => Pick<Conversation, "pace" | "carry"> | null
  readonly live: (tendy: TendyId) => boolean
  readonly heldByProgram: (tendy: TendyId) => boolean
  readonly wordsWaiting: (tendy: TendyId) => Promise<boolean>
  readonly wake: (tendy: TendyId) => Promise<unknown>
  readonly report: Report
}

export type Pacer = {
  paced(tendy: TendyId): boolean
  waitsFor(): string
  follow(changes: Pick<Pulse, "sequence" | "after">, signal: AbortSignal): Promise<void>
}

export const pacedWords = (atOnce: AtOnce): string =>
  atOnce === "free" ? `${A_FREE_TURN} in this machine's Backyard` : `${A_FREE_TURN} in this machine's Backyard, where ${atOnce} ${atOnce === 1 ? "runs" : "run"} at once`

export const pacing = (parts: PaceParts): Pacer => {
  const { backyard, placed, atOnce, talk, live, heldByProgram, wordsWaiting, wake, report } = parts
  const unopened = new Set<TendyId>()

  const sleepers = (): ReadonlySet<TendyId> => {
    const yard = backyard()
    if (yard === null) return new Set()
    const parents = new Map(placed().map((one) => [one.id, one.parent]))
    const asleep = (tendy: TendyId, seen: ReadonlySet<TendyId>): boolean => {
      const parent = parents.get(tendy) ?? null
      if (parent === null || seen.has(parent)) return false
      return parent === yard || asleep(parent, new Set([...seen, tendy]))
    }
    return new Set([...parents.keys()].filter((tendy) => asleep(tendy, new Set())))
  }

  const counts = (tendy: TendyId): boolean => talk(tendy)?.pace().kind === "runs" && live(tendy) && !heldByProgram(tendy)

  const sinceOf = (tendy: TendyId): number | null => {
    const pace = talk(tendy)?.pace()
    return pace?.kind === "waits" ? pace.since : null
  }

  const freeAmong = (sleeping: ReadonlySet<TendyId>): number => {
    const limit = atOnce()
    return limit === "free" ? Number.POSITIVE_INFINITY : limit - [...sleeping].filter(counts).length
  }

  const paced = (tendy: TendyId): boolean => {
    const sleeping = sleepers()
    if (!sleeping.has(tendy)) return false
    const free = freeAmong(sleeping)
    if (free <= 0) return true
    const mine = sinceOf(tendy) ?? Number.POSITIVE_INFINITY
    return [...sleeping].filter((other) => other !== tendy && (sinceOf(other) ?? Number.POSITIVE_INFINITY) < mine).length >= free
  }

  const carried = (tendy: TendyId): Promise<void> =>
    (talk(tendy)?.carry() ?? Promise.resolve()).catch((error: unknown) => report(`starting ${tendy}'s turn once a turn was free`, error))

  const released = async (): Promise<void> => {
    const sleeping = sleepers()
    const waiting = placed()
      .flatMap((one) => {
        const since = sinceOf(one.id)
        return since === null ? [] : [{ tendy: one.id, since }]
      })
      .sort((one, other) => one.since - other.since)
    let free = freeAmong(sleeping)
    const turned = waiting.filter((one) => sleeping.has(one.tendy)).slice(0, Math.max(0, free))
    free -= turned.length
    const awake = waiting.filter((one) => !sleeping.has(one.tendy))
    await Promise.all([...awake, ...turned].map((one) => carried(one.tendy)))
    const here = new Set(placed().map((one) => one.id))
    for (const tendy of [...unopened]) {
      if (!here.has(tendy)) unopened.delete(tendy)
      else if (!sleeping.has(tendy) || free > 0) {
        unopened.delete(tendy)
        free -= 1
        if (talk(tendy) === null) await wake(tendy).catch((error: unknown) => report(`waking ${tendy}, whose turn waited for a free one`, error))
        await carried(tendy)
      }
    }
  }

  const unopenedAtStart = async (): Promise<void> => {
    for (const tendy of sleepers()) {
      if (talk(tendy) === null && !live(tendy) && (await wordsWaiting(tendy))) unopened.add(tendy)
    }
  }

  return {
    paced,
    waitsFor: () => pacedWords(atOnce()),
    follow: async (changes, signal) => {
      await unopenedAtStart()
      await eachChange(changes, released, signal)
    },
  }
}

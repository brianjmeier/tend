import type { SessionSummary, Tend } from "tend"
import { createHash } from "node:crypto"
import { inSeries } from "./lib/in-series"
import { assertReviewSubject, reviewBriefOf, type ReviewKind, type ReviewSubject } from "./review-brief"
import { DAY_REVIEW_REF_KIND, isReviewSession } from "./review-scopes"

export type { ReviewKind, ReviewSubject } from "./review-brief"
export { reviewBriefOf } from "./review-brief"

const SPAWN_SETTLES_MS = 60_000

export type ReviewSessionOptions = {
  readonly dayId: string
  readonly workersId: string
  readonly backlogId: string
  readonly checkout: string
  readonly now: () => number
  readonly enabled: boolean
}

export type ReviewSessions = {
  open<Region>(tend: Tend<Region>, sessions: readonly SessionSummary[], subject: ReviewSubject): Promise<{ id: string }>
}

type Spawned = { readonly id: string; readonly at: number }

/** Day-owned normal conversation sessions, reused by their authored review ref. */
export const createReviewSessions = (options: ReviewSessionOptions): ReviewSessions => {
  const inTurn = inSeries()
  const opening = new Map<string, Promise<{ id: string }>>()
  const settling = new Map<string, Spawned>()

  const refIdOf = (subject: ReviewSubject): string => `${subject.kind}:${createHash("sha256").update(subject.id).digest("hex")}`
  const findStanding = (sessions: readonly SessionSummary[], refId: string): SessionSummary | undefined => {
    const matches = sessions.filter((session) => session.refs?.some((ref) => ref.kind === DAY_REVIEW_REF_KIND && ref.id === refId))
    return matches.find((session) => session.alive) ?? matches[0]
  }

  const open = <Region>(tend: Tend<Region>, sessions: readonly SessionSummary[], subject: ReviewSubject): Promise<{ id: string }> => {
    assertReviewSubject(subject)
    if (!options.enabled) return Promise.reject(new Error("This Day has review sessions disabled."))
    const at = options.now()
    for (const [key, held] of settling) if (at < held.at || at - held.at >= SPAWN_SETTLES_MS) settling.delete(key)
    const refId = refIdOf(subject)
    const pending = opening.get(refId)
    if (pending !== undefined) return pending

    const result = inTurn(async () => {
      const held = settling.get(refId)
      if (held !== undefined) {
        const age = options.now() - held.at
        if (age >= 0 && age < SPAWN_SETTLES_MS) {
          const current = await tend.sessions.await({ session: { id: held.id, until: "gone" }, timeoutMs: 1 })
          if (current.kind === "timeout") {
            const visible = sessions.find((session) => session.id === held.id)
            if (visible !== undefined && !visible.alive) await tend.sessions.revive(visible.id)
            return { id: held.id }
          }
          settling.delete(refId)
        }
        settling.delete(refId)
      }

      const standing = findStanding(sessions, refId)
      if (standing !== undefined && (await tend.sessions.await({ session: { id: standing.id, until: "gone" }, timeoutMs: 1 })).kind === "timeout") {
        if (!standing.alive) await tend.sessions.revive(standing.id)
        return { id: standing.id }
      }

      const checkout = options.checkout.trim()
      const spawned = await tend.sessions.spawn({
        displayName: `Day Assistant | ${subject.title}`,
        refs: [{ kind: DAY_REVIEW_REF_KIND, id: refId }],
        conversation: {
          prompt: reviewBriefOf({
            dayId: options.dayId,
            workersId: options.workersId,
            backlogId: options.backlogId,
            subject,
          }),
          ...(checkout === "" ? {} : { cwd: checkout }),
        },
      })
      settling.set(refId, { id: spawned.id, at: options.now() })
      return { id: spawned.id }
    })

    opening.set(refId, result)
    return result.finally(() => {
      if (opening.get(refId) === result) opening.delete(refId)
    })
  }

  return { open }
}

export { isReviewSession }

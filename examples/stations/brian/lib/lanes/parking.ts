

export type WaitsOn = { kind: "pr-merged"; pr: number } | { kind: "lease-ready"; requestId: string } | { kind: "checker-back"; at: number } | { kind: "decision-saved"; sessionId: string; since: number; failed: string }

/** A lane's assignment held, not failed, until what it waits on changes. */
export type Parked<L extends string = string> = { lane: L; assignmentId: string; waitsOn: WaitsOn; stamp: string; reason: string; met: boolean; pressed: boolean }

export type Conditions = { isMet: (waitsOn: WaitsOn) => Promise<boolean> }

export const waitingWordOf = (waitsOn: WaitsOn): string => {
  if (waitsOn.kind === "pr-merged") return `waiting on #${waitsOn.pr} to merge`
  if (waitsOn.kind === "checker-back") return "waiting for the Safety checker; it retries when it answers"
  if (waitsOn.kind === "decision-saved") return waitsOn.failed
  return "waiting for its database"
}
const metWordOf = (waitsOn: WaitsOn): string => {
  if (waitsOn.kind === "pr-merged") return `#${waitsOn.pr} is merged or closed`
  if (waitsOn.kind === "checker-back") return "the Safety checker may be answering again"
  if (waitsOn.kind === "decision-saved") return "Safety saved a decision for its reviewer"
  return "its database is ready"
}

export const isParkedAt = <L extends string>(parked: Parked<L> | null, stamp: string): parked is Parked<L> => parked !== null && !parked.met && parked.stamp === stamp

/** The line a brief opens with when work that parked starts again. */
export const changedSinceParked = <L extends string>(parked: Parked<L> | null, stamp: string): string | null => {
  if (parked === null) return null
  if (parked.met) return `What changed: ${metWordOf(parked.waitsOn)}.`
  if (parked.stamp !== stamp) return `What changed: the work moved on while it was ${waitingWordOf(parked.waitsOn)}.`
  return `What changed: a person pressed it on while it was ${waitingWordOf(parked.waitsOn)}.`
}

export const withChangeOpening = <L extends string>(brief: string, parked: Parked<L> | null, stamp: string): string => {
  const changed = changedSinceParked(parked, stamp)
  return changed === null ? brief : `${changed}\n\n${brief}`
}

type RequestsReader = { list: (query: { id: string }) => Promise<{ requests: readonly { outcome: { state: string } }[] }> }

/** A database request is ready once it is answered; one Tend no longer holds never reads as ready. */
export const isLeaseAnswered = async (requests: RequestsReader, requestId: string): Promise<boolean> => {
  const [request] = (await requests.list({ id: requestId })).requests
  return request !== undefined && request.outcome.state !== "pending"
}

type ChecksReader = { checks: (query: { limit: number }) => Promise<{ checks: readonly { verdict: string; by: string }[] }> }

/** The checker is answering once its newest own verdict judged a call instead of saying it could not. */
export const isCheckerAnswered = async (permissions: ChecksReader): Promise<boolean> => {
  const newest = (await permissions.checks({ limit: 50 })).checks.find((check) => check.by === "checker")
  return newest !== undefined && newest.verdict !== "unavailable"
}

/** Pull requests that left the open list after it was seen open.
 *  shortcut: what it saw lives in memory, so one that merges while the daemon is down waits for a person's press; persist it if that bites. */
export const mergeWatch = () => {
  const seenOpen = new Set<number>()
  return {
    hasLeft: (open: readonly number[], pr: number): boolean => {
      for (const number of open) seenOpen.add(number)
      return seenOpen.has(pr) && !open.includes(pr)
    },
  }
}

export type WaitsOnInput = { kind: string; pr?: number; requestId?: string }
export const WAITS_ON_SHAPE = "`waitsOn`: {kind: \"pr-merged\", pr} or {kind: \"lease-ready\", requestId}"
export const waitsOnInput = {
  type: "object",
  properties: {
    kind: { type: "string", enum: ["pr-merged", "lease-ready"], description: "pr-merged: another pull request has to merge first. lease-ready: the database you asked Workers for has to be ready." },
    pr: { type: "number", optional: true, description: "pr-merged: the pull request's number." },
    requestId: { type: "string", optional: true, description: "lease-ready: the database request's id, `lease-shared-<your session id>` (or `lease-isolated-…` for an isolated one)." },
  },
  optional: true,
  description: "blocked only: what the work waits on. The station holds the assignment and briefs you again only once it changes.",
} as const

export const readWaitsOn = (value: WaitsOnInput | undefined): WaitsOn | null => {
  if (value?.kind === "pr-merged" && value.pr !== undefined && Number.isSafeInteger(value.pr) && value.pr > 0) return { kind: "pr-merged", pr: value.pr }
  if (value?.kind === "lease-ready" && typeof value.requestId === "string" && value.requestId.trim() !== "") return { kind: "lease-ready", requestId: value.requestId.trim() }
  return null
}

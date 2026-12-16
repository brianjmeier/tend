import type { At, LadderStep, LimitShown, ProgramName, Row } from "../../../../packages/protocol/src/index"
import { instantWords, type ViewerClock } from "../transcript/turn-time"
import type { Fallen, Moved, Stuck, Waiting } from "./composer"

export type Shown = { readonly name: (program: ProgramName) => string; readonly kind: (program: ProgramName) => string | null }

const whenOf = (at: At | null, now: number, clock: ViewerClock): string | null => (at === null ? null : instantWords(Date.parse(at), now, clock))

const waitingOf = (steps: readonly LadderStep[], now: number, clock: ViewerClock, shown: Shown): Waiting | null => {
  const here = steps.findIndex((step) => step.state === "now")
  const spent = here <= 0 ? null : (steps.slice(0, here).find((step) => step.state === "spent") ?? null)
  return spent === null ? null : { kind: shown.kind(spent.program), program: shown.name(spent.program), back: whenOf(spent.frees, now, clock) }
}

type Frees = { readonly program: ProgramName; readonly at: At }

const stuckOf = (steps: readonly LadderStep[], limit: LimitShown | null, now: number, clock: ViewerClock, shown: Shown): Stuck | null => {
  if (limit === null || limit.kind !== "spent" || limit.then.kind !== "held") return null
  const runs = steps.find((step) => step.state === "now") ?? null
  const frees: readonly Frees[] = [
    ...(runs === null || limit.frees === null ? [] : [{ program: runs.program, at: limit.frees }]),
    ...steps.flatMap((step) => (step.state === "spent" && step.frees !== null ? [{ program: step.program, at: step.frees }] : [])),
  ]
  const first = [...frees].sort((one, other) => Date.parse(one.at) - Date.parse(other.at))[0] ?? null
  return first === null ? { program: null, back: null } : { program: shown.name(first.program), back: whenOf(first.at, now, clock) }
}

export const STILL: Moved = { kind: "still" }

export const movedOf = (rows: readonly Row[], seenUpTo: number | null, shown: Shown): Moved => {
  if (seenUpTo === null) return STILL
  const last = rows.filter((one) => one.row.kind === "switched").at(-1) ?? null
  if (last === null || last.n <= seenUpTo || last.row.kind !== "switched" || last.row.why === "pinned") return STILL
  return { kind: "just", from: shown.kind(last.row.from.program), key: last.n }
}

export const fallenOf = (steps: readonly LadderStep[], limit: LimitShown | null, moved: Moved, now: number, clock: ViewerClock, shown: Shown): Fallen => ({
  waiting: waitingOf(steps, now, clock, shown),
  stuck: stuckOf(steps, limit, now, clock, shown),
  moved,
})

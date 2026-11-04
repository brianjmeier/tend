import { defineStation, type InferActionInput, type MachineDeclaration, type SessionRef, type StationProps, type Tend } from "tend"

import { agentSessionOf } from "../caller"
import { wearingCommitsOnly } from "../commits-only"
import { leadRefOf } from "../lead-ref"
import { isSameRef } from "../same-ref"
import { renameSession } from "../session-identity"
import { isLockKeeper } from "./station"
import type { LaneName, Report } from "./memory"
import { reportInput, reportOf } from "./report"
import { sideOfLane } from "./side"
import type { SplitSide } from "./split-migration"

const OLD_LEAD_REF = leadRefOf("prs-lead")
export const RENAMED = "This station is now fixers and reviewers: use actions.fixers.<verb> for your own PRs and actions.reviewers.<verb> for others'."

type Session = StationProps["sessions"][number]
/** Where a session of the old station worked: the PR and lane its memory names it on, if any. */
export type Placement = { side: SplitSide; pr: number | null; lane: LaneName | null }
export type RetiringSeams = {
  /** The old station's `prs.json`, read-only. */
  readOldState: () => Promise<string | null>
  /** The new station's id for each side. */
  stationOf: (side: SplitSide) => string
  fileReport: (side: SplitSide, session: string, report: Report) => Promise<void>
}

const UNPLACED: Placement = { side: "fixers", pr: null, lane: null }
export const placementsOf = (stateText: string | null): ((sessionId: string) => Placement) => {
  const memories = stateText === null ? {} : ((JSON.parse(stateText) as { memories?: Record<string, { sessions?: Record<string, { id?: unknown } | undefined> }> }).memories ?? {})
  const placed = new Map(Object.entries(memories).flatMap(([pr, memory]) => Object.entries(memory.sessions ?? {}).map(([lane, session]): [unknown, Placement] => [session?.id, { side: sideOfLane(lane as LaneName), pr: Number(pr), lane: lane as LaneName }])).reverse())
  return (sessionId) => placed.get(sessionId) ?? UNPLACED
}

const isOldLead = (session: Session) => (session.refs ?? []).some((ref) => isSameRef(ref, OLD_LEAD_REF))
const isResting = (session: Session) => !session.alive || session.conversation?.status !== "running"

/** One pass: the old lead and lock keepers are archived; every other session moves to its side once it rests, a first-line fixer wearing commits-only. */
export const retirePass = async (tend: Tend, ctx: StationProps, seams: RetiringSeams): Promise<void> => {
  if (ctx.sessions.length === 0) return
  const placementOf = placementsOf(await seams.readOldState())
  for (const session of ctx.sessions) {
    if (isOldLead(session) || isLockKeeper(session)) await tend.sessions.archive(session.id)
    else if (isResting(session)) {
      const placement = placementOf(session.id)
      if (placement.lane === "fix" && placement.pr !== null) await renameSession(tend.sessions, session.id, wearingCommitsOnly(placement.pr))
      await tend.sessions.move(session.id, seams.stationOf(placement.side))
    }
  }
}

/** A session's refs with every desk of the old station pointed at Fixers, which holds Brian's PRs; null when none points there. */
export const retargetedFromPrs = (refs: readonly SessionRef[]): SessionRef[] | null => {
  if (!refs.some((ref) => ref.target?.station === RETIRING_STATION)) return null
  return refs.map((ref) => (ref.target?.station === RETIRING_STATION ? { ...ref, target: { ...ref.target, station: "fixers" } } : ref))
}

export const RETIRING_STATION = "prs"
export const createRetiringPrsStation = (machine: MachineDeclaration, seams: RetiringSeams) => defineStation({
  id: RETIRING_STATION,
  title: "Pull Requests (retiring)",
  icon: "git",
  machine,
  loop: { every: "30s", run: (tend, ctx) => retirePass(tend, ctx, seams) },
  actions: {
    report: {
      description: `Files a report from a turn that began before the split into the station that now holds its PR. ${RENAMED}`,
      input: reportInput,
      access: "station",
      run: async (_tend, input: InferActionInput<typeof reportInput>, ctx) => {
        const session = agentSessionOf(ctx.caller, RENAMED)
        const placement = placementsOf(await seams.readOldState())(session)
        await seams.fileReport(placement.side, session, reportOf(input, placement.lane))
        return { filed: placement.side }
      },
    },
    progress: { description: RENAMED, input: {}, access: "station", run: async () => { throw new Error(RENAMED) } },
  },
})

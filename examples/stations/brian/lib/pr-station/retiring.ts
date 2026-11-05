import { defineStation, frameTraitOf, type ActionAccess, type ActionInputSchema, type ActionProps, type ActionSection, type InferActionInput, type MachineDeclaration, type SessionRef, type StationHealthListing, type StationProps, type Tend } from "tend"

import { agentSessionOf } from "../caller"
import { wearingCommitsOnly } from "../commits-only"
import { messageOf } from "../errors"
import { leadRefOf } from "../lead-ref"
import { isSameRef } from "../same-ref"
import { renameSession } from "../session-identity"
import { PR_SESSION_ACTIONS } from "../worker-capabilities"
import { isLockKeeper } from "./station"
import type { Report } from "./memory"
import { reportInput, reportOf } from "./report"
import { placementRuleOf, type Placement, type SplitSide } from "./split-migration"

const OLD_LEAD_REF = leadRefOf("prs-lead")
export const RENAMED = "This station is now fixers and reviewers: use actions.fixers.<verb> for your own PRs and actions.reviewers.<verb> for others'."
const SIDES: readonly SplitSide[] = ["fixers", "reviewers"]
const TITLE: Readonly<Record<SplitSide, string>> = { fixers: "Fixers", reviewers: "Reviewers" }
/** The task verbs a PR worker holds on its own side, beside the PR verbs every worker holds on Fixers. */
const TASK_VERBS = ["fix", "to-workers", "explain"]

type Session = StationProps["sessions"][number]
type Declared = { description: string; input: ActionInputSchema; access?: ActionAccess }
export type RetiringDraw = { waiting: string | null }
export type { Placement }
export type RetiringSeams = {
  /** The old station's `prs.json` and last read, read-only. */
  readOld: () => Promise<{ state: string | null; lastRead: string | null }>
  me: string
  /** The new station's id for each side. */
  stationOf: (side: SplitSide) => string
  /** Queues a report in the old station's own mailbox, which each side takes its own reports from. */
  queueReport: (session: string, report: Report) => Promise<void>
  /** Takes archived lock keepers out of the lease keepers book. */
  forgetKeepers: (sessions: readonly string[]) => Promise<void>
  /** Each side's declared actions: what an old verb forwards to. */
  targets: Readonly<Record<SplitSide, Readonly<Record<string, Declared>>>>
}

const UNPLACED: Placement = { side: "fixers", pr: null, lane: null }
/** Where each old session worked, by the split's one placement rule; a session it does not know goes to Fixers. */
export const placementsOf = (stateText: string | null, lastReadText: string | null = null, me = ""): ((sessionId: string) => Placement) => {
  const rule = placementRuleOf(stateText, lastReadText, me)
  return (sessionId) => rule.sessionOf(sessionId) ?? UNPLACED
}

const isOldLead = (session: Session) => (session.refs ?? []).some((ref) => isSameRef(ref, OLD_LEAD_REF))
const isResting = (session: Session) => !session.alive || session.conversation?.status !== "running"

/** Why a side cannot take sessions yet: not loaded, or wearing a frame that is not plain running; null when it runs. */
const notRunning = (health: StationHealthListing, stationId: string): string | null => {
  const station = health.hosts.flatMap((host) => host.stations).find((each) => each.stationId === stationId)
  if (station === undefined || station.activation === null) return "it is not loaded."
  const frame = station.conditions.find((condition) => { const trait = frameTraitOf(condition.kind); return trait === null || trait.failure !== null || trait.busy })
  return frame === undefined ? null : frame.detail
}
const waitingFor = async (tend: Tend, seams: RetiringSeams): Promise<string | null> => {
  let health: StationHealthListing
  try { health = await tend.stations.health() }
  catch (error) { return `Waiting for Fixers and Reviewers to run before any session moves: this daemon cannot say whether they do (${messageOf(error)}).` }
  for (const side of SIDES) {
    const why = notRunning(health, seams.stationOf(side))
    if (why !== null) return `Waiting for ${TITLE[side]} to run before any session moves: ${why}`
  }
  return null
}

/** One pass, once Fixers and Reviewers both run: a resting old lead or lock keeper is archived (a keeper also leaves
 *  the keepers book); every other session moves once it rests to the side its PR went to, a first-line fixer wearing commits-only. */
export const retirePass = async (tend: Tend, ctx: StationProps, seams: RetiringSeams): Promise<void> => {
  const waiting = await waitingFor(tend, seams)
  await (tend as Tend<RetiringDraw>).draw({ waiting })
  if (waiting !== null || ctx.sessions.length === 0) return
  const old = await seams.readOld()
  const placementOf = placementsOf(old.state, old.lastRead, seams.me)
  const keepers: string[] = []
  for (const session of ctx.sessions.filter(isResting)) {
    if (isOldLead(session) || isLockKeeper(session)) {
      await tend.sessions.archive(session.id)
      if (isLockKeeper(session)) keepers.push(session.id)
    } else {
      const placement = placementOf(session.id)
      if (placement.lane === "fix" && placement.pr !== null) await renameSession(tend.sessions, session.id, wearingCommitsOnly(placement.pr))
      await tend.sessions.move(session.id, seams.stationOf(placement.side))
    }
  }
  if (keepers.length > 0) await seams.forgetKeepers(keepers)
}

/** A session's refs with every desk of the old station pointed at Fixers, which holds Brian's PRs; null when none points there. */
export const retargetedFromPrs = (refs: readonly SessionRef[]): SessionRef[] | null => {
  if (!refs.some((ref) => ref.target?.station === RETIRING_STATION)) return null
  return refs.map((ref) => (ref.target?.station === RETIRING_STATION ? { ...ref, target: { ...ref.target, station: "fixers" } } : ref))
}

const prOf = (input: unknown): string | null => {
  const pr = (input as { pr?: unknown }).pr
  return typeof pr === "number" ? String(pr) : null
}

export const RETIRING_STATION = "prs"
export const createRetiringPrsStation = (machine: MachineDeclaration, seams: RetiringSeams) => {
  const sidesOf = (verb: string) => SIDES.filter((side) => verb in seams.targets[side])
  const operation = (side: SplitSide, verb: string) => `actions.${seams.stationOf(side)}.${verb}`
  const sideFor = async (verb: string, input: unknown, session: string): Promise<SplitSide> => {
    const sides = sidesOf(verb)
    if (sides.length === 1) return sides[0]!
    const old = await seams.readOld()
    const rule = placementRuleOf(old.state, old.lastRead, seams.me)
    const pr = prOf(input)
    const side = pr !== null && rule.knows(pr) ? rule.ownerOf(pr) : rule.sessionOf(session)?.side
    if (side === undefined) throw new Error(`actions.prs.${verb} is now ${operation("fixers", verb)} for Brian's pull requests and ${operation("reviewers", verb)} for everyone else's; this call's PR is not one the old station held, and this session worked on none, so it cannot tell which.`)
    return side
  }
  const forward = (verb: string) => async (tend: Tend, input: Record<string, unknown>, ctx: ActionProps) => {
    const session = agentSessionOf(ctx.caller, RENAMED)
    const side = await sideFor(verb, input, session)
    if (seams.targets[side][verb]!.access !== "all") throw new Error(`actions.prs.${verb} is now ${operation(side, verb)}, which runs only for ${TITLE[side]}' own sessions or Brian: this session moves to ${TITLE[side]} when this turn ends; call it there. ${RENAMED}`)
    return tend.actions.invoke({ as: session, operation: operation(side, verb), input })
  }
  const verbs = [...new Set(SIDES.flatMap((side) => Object.keys(seams.targets[side])))].filter((verb) => verb !== "report")
  const forwarded: Record<string, ActionSection<RetiringDraw, unknown>> = Object.fromEntries(verbs.map((verb) => {
    const target = seams.targets[sidesOf(verb)[0]!][verb]!
    return [verb, { description: `From a turn begun before the split: forwards to the station that holds the PR. ${RENAMED} ${target.description}`, input: target.input, access: "station", run: forward(verb) }]
  }))
  const oldVerbs = [...verbs, "report"].map((verb) => `actions.${RETIRING_STATION}.${verb}`)
  /** The old verbs, and on the new stations what a PR worker holds there: the PR verbs on Fixers, its task verbs on its own side, and a keeper's decision. */
  const grantsOf = (session: Session, side: SplitSide): string[] => [
    ...oldVerbs,
    ...PR_SESSION_ACTIONS.map((verb) => operation("fixers", verb)),
    ...TASK_VERBS.filter((verb) => seams.targets[side][verb]?.access === "all").map((verb) => operation(side, verb)),
    ...(isLockKeeper(session) ? [operation("fixers", "decideLease")] : []),
  ]
  return defineStation<RetiringDraw>({
    id: RETIRING_STATION,
    title: "Pull Requests (retiring)",
    icon: "git",
    machine,
    loop: { every: "30s", run: (tend, ctx) => retirePass(tend as Tend, ctx, seams) },
    sessionCapabilities: {
      forSession: async (session) => {
        const old = await seams.readOld()
        return [{ operations: grantsOf(session as Session, placementsOf(old.state, old.lastRead, seams.me)(session.id).side), resources: ["@action"] }]
      },
    },
    actions: {
      ...forwarded,
      report: {
        description: `Queues a report from a turn that began before the split for the station that now holds its PR. ${RENAMED}`,
        input: reportInput,
        access: "station",
        run: async (_tend, input: InferActionInput<typeof reportInput>, ctx) => {
          const session = agentSessionOf(ctx.caller, RENAMED)
          const old = await seams.readOld()
          const placement = placementsOf(old.state, old.lastRead, seams.me)(session)
          const report = reportOf(input, placement.lane)
          await seams.queueReport(session, report)
          return { queued: placementRuleOf(old.state, old.lastRead, seams.me).reportSide({ session, report }) }
        },
      },
    },
  })
}

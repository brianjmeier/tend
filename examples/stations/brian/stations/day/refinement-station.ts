
import type { StationRequest } from "tend"

import type { CalendarOccurrence } from "./calendar/occurrence"
import { messageOf, quietly } from "./lib/errors"
import type { Items } from "./lib/published-items"
import { decodeProposeActionPoints, NO_REFINEMENT, PREPARE_REFINEMENT, PROPOSE_ACTION_POINTS, type Meeting, type Refinement } from "./lib/refinement-items"
import { isStillPending, settleOnce, type Answer, type RequestPass } from "./lib/request-pass"
import type { NeedRow } from "./needs-you"
import type { DrawnBlock, DrawnNeedStation, Hop } from "./presentation"
import { askPrep, heardPreps, keptAsks, laterProposalsOf, nextRefinementOf, refinementDrawnOf, refinementPatternOf, refinementRowsOf, reopeningsOf } from "./refinement"
import { refinementAsks } from "./refinement-store"
import type { Instant, PlanningClock } from "./time"

export type RefinementWorld = {
  backlogId: string
  title: string
  asksPath: string
  feed: () => Promise<Refinement>
  now: () => Instant
  clock: PlanningClock
  fileLater: (points: readonly { title: string; reason: string }[]) => Promise<number>
}

export type CalendarView = { occurrences: readonly CalendarOccurrence[]; selectedCalendarIds: readonly string[] }

const askerOf = (request: Pick<StationRequest, "from">): string => (request.from.kind === "station" ? request.from.stationId : "")

export const refinementStation = (world: RefinementWorld) => {
  const pattern = refinementPatternOf(world.title)
  const asks = refinementAsks(world.asksPath)
  const current = async (): Promise<Refinement> => (await quietly(world.feed())) ?? NO_REFINEMENT
  const meetingOf = (calendar: CalendarView, at: Instant): Meeting | null => nextRefinementOf(calendar.occurrences, calendar.selectedCalendarIds, pattern, at)

  const drawing = async (calendar: CalendarView, items: Items, stations: { day: DrawnNeedStation; backlog: DrawnNeedStation }, talkToDay: (compose: string) => Hop): Promise<{ rows: NeedRow[]; block: (drawn: DrawnBlock) => DrawnBlock }> => {
    const at = world.now()
    const refinement = await current()
    const rows = refinementRowsOf({ meeting: meetingOf(calendar, at), refinement, items, asks: await asks.read(), stations, clock: world.clock, now: at, talkToDay })
    return { rows, block: refinementDrawnOf(pattern, refinement) }
  }

  const prepare = async (tend: RequestPass["tend"], calendar: CalendarView, input: { id: string; projects: readonly string[] }): Promise<{ asked: readonly string[] }> => {
    const at = world.now()
    const meeting = meetingOf(calendar, at)
    if (meeting === null || String(meeting.start) !== input.id) throw new Error("That refinement meeting is no longer ahead on Day's calendar.")
    const asked = askPrep(await asks.read(), meeting, input.projects, at)
    await asks.save(asked.asks)
    await tend.requests.open({ to: world.backlogId, ...asked.opening })
    return { asked: asked.opening.input.projects }
  }

  const hear = async (pass: RequestPass): Promise<void> => {
    const held = pass.ctx.asked.filter((request) => request.to === world.backlogId && request.kind === PREPARE_REFINEMENT)
    const heard = heardPreps(await asks.read(), new Map(held.map((request) => [request.id, request.outcome])), world.now())
    await asks.save(keptAsks(heard.asks, world.now()))
    for (const id of heard.heard) await pass.tend.requests.forget({ id })
    for (const opening of reopeningsOf(heard.asks, new Set(held.map((request) => request.id)))) await quietly(pass.tend.requests.open({ to: world.backlogId, ...opening }))
  }

  const answerActionPoints = async (request: Pick<StationRequest, "from" | "input">): Promise<Answer<unknown>> => {
    if (askerOf(request) !== world.backlogId) return { refusal: `Only ${world.backlogId} proposes a meeting's action points to Day.` }
    const asked = decodeProposeActionPoints(request.input)
    if (asked === null) return { refusal: "A propose-action-points request carries the meeting and 1 to 20 points, each a title and a reason." }
    return { result: { proposed: await world.fileLater(laterProposalsOf(asked.meeting, asked.points)) } }
  }
  const settleActionPoints = async (pass: RequestPass): Promise<void> => {
    for (const request of pass.ctx.requests.filter((each) => each.kind === PROPOSE_ACTION_POINTS)) {
      if (await isStillPending(pass.tend.requests, request.id)) {
        let answer: Answer<unknown>
        try {
          answer = await answerActionPoints(request)
        } catch (error) {
          answer = { refusal: messageOf(error) }
        }
        await settleOnce(pass.tend.requests, request.id, answer)
      }
    }
  }

  return { drawing, prepare, hear, settleActionPoints, reads: [PROPOSE_ACTION_POINTS] as const }
}

/**
 * A planner that turns ticket assignments into planning sessions and hands
 * the region the grouping the tickets already had.
 *
 * The feed is the seam: this file never learns whether assignments came from
 * a JSON file (this example — see `assignment-feed.ts`) or a real tracker's
 * API. One session per ticket, identity derived from the ticket id, so a
 * re-poll is idempotent and a restart re-finds its own sessions in the
 * inventory instead of a state file.
 */

import { createHash } from "node:crypto"
import { Duration, Effect } from "effect"
import { supervisedLoop } from "tend"
import type {
  ContextDefinition,
  ContextPresentationStatus,
  SessionApi,
} from "tend"
import type { AssignmentFeed, LinearAssignment } from "./assignment-feed"
import type { PlannerViewData } from "./planner-view-data"

export const PLANNER_CONTEXT_ID = "planner"

export interface CreatePlannerPollerOptions {
  readonly feed: AssignmentFeed
  readonly launch: (assignment: LinearAssignment) => {
    readonly executable: string
    readonly args: readonly string[]
  }
  /** Receives what this poll knows at the end of each successful pass. */
  readonly onData?: (data: PlannerViewData) => Effect.Effect<void, unknown>
}

export interface CreatePlannerContextDefinitionOptions
  extends Omit<CreatePlannerPollerOptions, "onData"> {
  readonly pollInterval?: Duration.DurationInput
}

/** Stable per ticket: the same assignment never plans twice. */
export const plannerSessionId = (ticketId: string): string =>
  `plan-${createHash("sha256").update(ticketId).digest("hex").slice(0, 24)}`

/**
 * What the region says about the watching. Honestly labeled: the feed is a
 * simulation standing where Linear's API would.
 */
export const plannerStatus = (
  consecutiveFailures: number,
): ContextPresentationStatus =>
  consecutiveFailures === 0
    ? { text: "Watching assignments (simulated Linear)", tone: "neutral" }
    : {
        text: `feed read failed ×${consecutiveFailures}`,
        tone: consecutiveFailures >= 3 ? "critical" : "warning",
      }

export const createPlannerPoller = ({
  feed,
  launch,
  onData,
}: CreatePlannerPollerOptions) => ({
  poll: (sessions: SessionApi): Effect.Effect<void, unknown> =>
    Effect.gen(function* () {
      const assignments = yield* feed.read()
      const inventory = yield* sessions.inspect()
      const known = new Map(
        inventory.sessions.map((session) => [session.id, session]),
      )
      for (const assignment of assignments) {
        const sessionId = plannerSessionId(assignment.id)
        // Present at all — archived included — means this ticket was already
        // planned once; archiving the session is how a human says "done",
        // and the poller must not undo that.
        if (known.has(sessionId)) continue
        const created = yield* sessions.create({
          id: sessionId,
          contextId: PLANNER_CONTEXT_ID,
          displayName: `plan ${assignment.id}`,
          launch: launch(assignment),
        })
        known.set(created.id, created)
      }
      if (onData === undefined) return
      const tickets = assignments.flatMap((assignment) => {
        const session = known.get(plannerSessionId(assignment.id))
        return session === undefined || session.archived
          ? []
          : [
              {
                sessionId: session.id,
                ticket: assignment.id,
                title: assignment.title,
                project: assignment.project,
              },
            ]
      })
      // First-appearance order: the feed's own, which is the tracker's own.
      const projects: { readonly name: string }[] = []
      for (const { project } of tickets) {
        if (!projects.some(({ name }) => name === project)) {
          projects.push({ name: project })
        }
      }
      yield* onData({ projects, tickets })
    }),
})

export const createPlannerContextDefinition = ({
  feed,
  launch,
  pollInterval = "30 seconds",
}: CreatePlannerContextDefinitionOptions): ContextDefinition => {
  /* A publish replaces the whole presentation, so status and data travel
     together and identical consecutive payloads stay unsent — the same carry
     the PR Babysitters example keeps, for the same reason. */
  let lastStatus = plannerStatus(0)
  let lastData: PlannerViewData | undefined
  let lastPublished: string | undefined
  const publishCarried = (
    setPresentation: (presentation: {
      status: ContextPresentationStatus
      data?: PlannerViewData
    }) => Effect.Effect<void, unknown>,
  ) =>
    Effect.suspend(() => {
      const presentation = {
        status: lastStatus,
        ...(lastData === undefined ? {} : { data: lastData }),
      }
      const rendered = JSON.stringify(presentation)
      if (rendered === lastPublished) return Effect.void
      return setPresentation(presentation).pipe(
        Effect.tap(() =>
          Effect.sync(() => {
            lastPublished = rendered
          }),
        ),
      )
    })
  return {
    id: PLANNER_CONTEXT_ID,
    title: "Planner",
    setup: ({ run, sessions, setPresentation }) => {
      const poller = createPlannerPoller({
        feed,
        launch,
        onData: (data) =>
          Effect.suspend(() => {
            lastData = data
            lastStatus = plannerStatus(0)
            return publishCarried(setPresentation)
          }),
      })
      return publishCarried(setPresentation).pipe(
        Effect.zipRight(
          run(
            supervisedLoop(poller.poll(sessions), {
              interval: pollInterval,
              report: ({ consecutiveFailures }) =>
                Effect.suspend(() => {
                  lastStatus = plannerStatus(consecutiveFailures)
                  return publishCarried(setPresentation)
                }),
            }),
            { label: "poll assignments" },
          ),
        ),
      )
    },
  }
}

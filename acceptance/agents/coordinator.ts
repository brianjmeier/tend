/**
 * The frontline coordinator: the Worker a user delegates, which then delegates
 * its own visible background lanes and runs the tend-mode choreography.
 *
 * The plan rides in its goal (`[[plan:{...}]]`) because that is the one channel
 * a delegated Worker really has — the brief its launch carried. Everything it
 * then does is the real wire: `actions.workers.delegate`, `sessions.send`,
 * `sessions.await`.
 */

import { awaitUntil, goal, guard, instruction, log, ok, restAfter } from "./wire"

type Lane = {
  tag: string
  agent?: string
  goal?: string
  model?: string
  workspace?: Record<string, unknown>
}

type Plan = {
  lanes: Lane[]
  brief?: boolean
  synthesize?: boolean
  rest?: boolean
  linger?: number
}

guard()
log("start", { goal })

const plan = instruction<Plan>("plan", { lanes: [] })
const delegated: Array<{ tag: string; sessionId: string; slot: string }> = []

for (const lane of plan.lanes) {
  const answer = await ok(
    "actions.workers.delegate",
    {
      role: "background",
      goal: `${lane.goal ?? `lane ${lane.tag}`} [agent:${lane.agent ?? "reporter"}#${lane.tag}]`,
      ...(lane.model === undefined ? {} : { model: lane.model }),
      ...(lane.workspace === undefined ? {} : { workspace: lane.workspace }),
    },
    60_000,
  )
  delegated.push({ tag: lane.tag, ...answer })
  log("delegated", { lane: lane.tag, ...answer })
}

if (plan.brief === true) {
  for (const lane of delegated) {
    await ok("sessions.send", {
      id: lane.sessionId,
      body: `brief(${lane.tag}): read the change and report one finding.`,
    })
    log("briefed", { lane: lane.tag })
  }
}

if (plan.synthesize === true) {
  /* A fast lane can report before this coordinator has read its inbox even
     once, so the wait is stated over the whole conversation and never counts
     a report twice or misses one it already holds. It parks until every lane
     has reported; the script's `guard()` is the only way out, so a missing
     report is a loud failure rather than a quietly short synthesis. */
  const isReport = (body: string): boolean => body.startsWith("report(")
  const collected = await awaitUntil(
    0,
    (messages) =>
      messages.filter((message) => isReport(message.body)).length >=
      delegated.length,
  )
  const reports = collected.messages
    .map((message) => message.body)
    .filter(isReport)
  log("synthesized", {
    reports,
    parks: collected.parks,
    draft: `pr-tools review --dry-run :: ${reports.length} lane report(s) verified, nothing posted.`,
  })
}

if (plan.rest === true) {
  log("rest")
} else {
  await restAfter(plan.linger ?? 40_000)
}

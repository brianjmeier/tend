/**
 * The frontline coordinator: the Worker a user delegates, which then delegates
 * its own visible background lanes and runs the tend-mode choreography.
 *
 * The plan rides in its goal (`[[plan:{...}]]`) because that is the one channel
 * a delegated Worker really has — the brief its launch carried. Everything it
 * then does is the real wire: `actions.workers.delegate`, `sessions.send`,
 * `sessions.await`.
 */

import {
  awaitMail,
  goal,
  guard,
  inbox,
  instruction,
  log,
  ok,
  restAfter,
} from "./wire"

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
  const reports: string[] = []
  let after = (await inbox()).nextRevision
  while (reports.length < delegated.length) {
    const mail = await awaitMail(after, 30_000)
    if (mail.messages.length === 0) break
    after = mail.nextRevision
    for (const message of mail.messages) {
      if (message.body.startsWith("report(")) reports.push(message.body)
    }
  }
  log("synthesized", {
    reports,
    draft: `pr-tools review --dry-run :: ${reports.length} lane report(s) verified, nothing posted.`,
  })
}

if (plan.rest === true) {
  log("rest")
} else {
  await restAfter(plan.linger ?? 40_000)
}

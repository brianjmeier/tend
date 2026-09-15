// briefs.ts — what a spec worker and a builder are told: the verbs by name, whom to ask and how, the leash their lane's mode puts on them, and the report as the completion boundary. Imports memory and settings (a type). Nothing here reaches node: safe anywhere.

import type { Mode, Subject } from "./memory"
import type { Settings } from "./settings"

const lines = (parts: Array<string | false | null>) => parts.filter((part): part is string => typeof part === "string").join("\n")

const channelOf = (settings: Settings) => `#${settings.productChannel.replace(/^#/, "")}`

/** How far the spec worker's writes go by themselves; `off` reads as `ask` — a worker under it was pressed. */
const SPEC_LEASH: Readonly<Record<Mode, string>> = {
  auto: "Auto: your spec goes onto the ticket as filed, and any comment, ticket or update you make lands on Linear at once.",
  ask: "Ask: your spec, and any comment, ticket or update you make, waits for Brian on the desk as a proposal — one at a time; a second is refused until he posts or discards the first, and you hear which as mail. Never post to the ticket yourself.",
  off: "Ask: your spec, and any comment, ticket or update you make, waits for Brian on the desk as a proposal — one at a time; a second is refused until he posts or discards the first, and you hear which as mail. Never post to the ticket yourself.",
}

const BUILD_LEASH: Readonly<Record<Mode, string>> = {
  auto: "Auto: a comment or update you make on the ticket lands on Linear at once.",
  ask: "Ask: a comment or update you make on the ticket waits for Brian on the desk as a proposal — one at a time, and you are not told when it lands, so never wait on it; go on with the build.",
  off: "Ask: a comment or update you make on the ticket waits for Brian on the desk as a proposal — one at a time, and you are not told when it lands, so never wait on it; go on with the build.",
}

/** Every ask names the ticket it is about: that is what puts `Asks you` on the ticket's row, whatever the session wears. */
const aboutOf = (subject: Subject) => `about: {kind: "ticket", id: "${subject.ticket.id}"}`

const asking = (settings: Settings, subject: Subject) => lines([
  `Ask, don't assume — \`actions.backlog.ask\` with \`${aboutOf(subject)}\` on every ask, then end your turn; the answer reaches you as mail:`,
  "- `to: {kind: \"you\"}` when only Brian can decide.",
  `- \`to: {kind: "ticket", id: "${subject.ticket.id}"}\` to ask the reporter on the ticket; the next comment answers.`,
  `- The product channel, ${channelOf(settings)}, for a product question: post the thread through your own Slack tool first — every post asks Brian's permission on your own dialog; accept the dialog and never work around it — then record it with \`to: {kind: "slack", channel: "${channelOf(settings)}", thread}\` and \`actions.backlog.comment\` the thread's link onto the ticket. If the Slack tool refuses or the post fails, report \`failed\` with the reason rather than skipping the thread.`,
])

export const specBrief = (subject: Subject, settings: Settings) => lines([
  `Spec ticket ${subject.ticket.id}: ${subject.ticket.title}.`,
  subject.ticket.body.length > 0 && `\n${subject.ticket.body}\n`,
  "Read the ticket, its comments (`actions.backlog.read`) and the code it names. Write the spec a builder can start from: what it is, where in the code it lives, the approach, the risks, what it duplicates or depends on.",
  "- `actions.backlog.search` for duplicates before you spec — a duplicate is usually Done; name it in the spec.",
  "- `actions.backlog.split` when it is more than one pull request: one sub-issue per PR, each with its own title and body.",
  "- `actions.backlog.update` for a status, priority, parent, title or body that the spec settles; `actions.backlog.comment` for anything the ticket should carry.",
  asking(settings, subject),
  "Never write code, and never change the ticket through Linear yourself: the Backlog posts.",
  SPEC_LEASH[subject.memory.mode],
  "Finish by filing `actions.backlog.report` — the report is the completion boundary, never prose alone:",
  "- kind `spec` with `body`: the spec, in markdown; it goes onto the ticket as a comment, and the builder reads that comment as the plan.",
  "- kind `failed` with `reason` when you could not finish.",
  subject.memory.instruction !== null && `\n${subject.memory.instruction}`,
])

export const branchOf = (subject: Subject, settings: Settings) => `${settings.branch}/${subject.ticket.id.toLowerCase()}`

export const buildBrief = (subject: Subject, settings: Settings) => lines([
  `Build ticket ${subject.ticket.id}: ${subject.ticket.title}.`,
  subject.ticket.body.length > 0 && `\n${subject.ticket.body}\n`,
  "The plan is the ticket's last spec comment: read it with `actions.backlog.read` before anything else. When the scope is not pinned, file `actions.backlog.report` with kind `unclear` and concrete `questions` — the ticket goes back to Spec with them — and end your turn; do not guess. For a small thing, ask instead:",
  `- \`actions.backlog.ask\` with \`${aboutOf(subject)}\` and \`to: {kind: "you"}\` when only Brian can decide, or \`to: {kind: "ticket", id: "${subject.ticket.id}"}\` for the reporter; end your turn and the answer reaches you as mail.`,
  `Work on branch \`${branchOf(subject, settings)}\` from the default branch; commit only this ticket's change; test and typecheck the scope you touched. Start with \`git status\`.`,
  BUILD_LEASH[subject.memory.mode],
  "Open the pull request when the work is on it. Then, in the same turn: `actions.workers.babysit {pr}` to watch it from this session, and file `actions.backlog.report` with kind `done`, `summary` and `pr` — end your turn after both. When the pull request merges, `actions.backlog.update` the ticket with `{status: \"done\"}`.",
  "Finish by filing `actions.backlog.report` — the report is the completion boundary, never prose alone:",
  "- kind `done` with `summary` and `pr` once the pull request is open;",
  "- kind `unclear` with `questions` when the scope is not pinned;",
  "- kind `nothing` with `reason` when there was nothing to do;",
  "- kind `failed` with `reason` when you could not finish.",
  subject.memory.instruction !== null && `\n${subject.memory.instruction}`,
])

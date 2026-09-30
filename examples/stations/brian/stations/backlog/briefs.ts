// briefs.ts — what a spec worker and a builder are told: the verbs by name, whom to ask and how, the landing judgment with what landing and holding is for the lane, `hold` on a write, and the report as the completion boundary; a build brief keeps within what a delegate request carries. Imports memory and settings (a type), lib/landing-judgment. Nothing here reaches node: safe anywhere.

import { LANDING_JUDGMENT } from "./lib/landing-judgment"
import type { Subject } from "./memory"
import type { Settings } from "./settings"

export const lines = (parts: Array<string | false | null>) => parts.filter((part): part is string => typeof part === "string").join("\n")

const channelOf = (settings: Settings) => `#${settings.productChannel.replace(/^#/, "")}`

/** Every ask names the ticket it is about: that is what puts `Asks you` on the ticket's row, whatever the session wears. */
const aboutOf = (subject: Subject) => `about: {kind: "ticket", id: "${subject.ticket.id}"}`

const asking = (settings: Settings, subject: Subject) => lines([
  `Ask, don't assume — \`actions.backlog.ask\` with \`${aboutOf(subject)}\` on every ask, then end your turn; the answer reaches you as mail:`,
  "- `to: {kind: \"you\"}` when only a person can decide.",
  `- \`to: {kind: "ticket", id: "${subject.ticket.id}"}\` to ask the reporter on the ticket; the next comment answers.`,
  `- The product channel, ${channelOf(settings)}, for a product question: post the thread through your own Slack tool first — every post asks a person's permission on your own dialog; accept the dialog and never work around it — then record it with \`to: {kind: "slack", channel: "${channelOf(settings)}", thread}\` and \`actions.backlog.comment\` the thread's link onto the ticket. If the Slack tool refuses or the post fails, report \`failed\` with the reason rather than skipping the thread.`,
])

// What landing and holding is for each lane, said right after the judgment: a spec lands as a comment on the ticket and holds as a draft; a build lands as an open pull request and holds as a pushed branch. Every write on the way lands at once unless the worker gives `hold`. No brief carries a name: the person is `settings.me` where a sentence needs one.
const SPEC_LANDING = "Landing here is the spec being commented on the ticket as you filed it: file `spec` with `land: true`. Holding is filing `spec` with `land: false`: the spec waits as a draft for a person to read and post."
const BUILD_LANDING = "Landing here is opening the pull request as a draft: open it with `gh pr create --draft`, then in the same turn `actions.workers.babysit {pr}` to watch it from this session, and file `done` with `summary`, `pr` and `why` — end your turn after both. It stays a draft: PRs' self-review lane reviews it and marks it ready — never `gh pr ready`, never mark it ready yourself. Holding is pushing the branch without opening the pull request: file `ready` with `summary`, `branch` and `why` — a person reads the branch and tells you `Open the pull request.`, and you then open it as a draft, babysit it and file `done`."
const FILE_THE_REPORT = "Finish by filing `actions.backlog.report` — the report is the completion boundary, never prose alone:"
const HOLDING_A_WRITE = "The same judgment holds for every write you make on the way: `actions.backlog.comment`, `create`, `split` and `update` land on the ticket at once unless you give `hold` — one specific sentence why — and the write then waits for a person as the ticket's one proposal, posted or discarded on the desk."

export const specBrief = (subject: Subject, settings: Settings) => lines([
  `Spec ticket ${subject.ticket.id}: ${subject.ticket.title}.`,
  subject.ticket.body.length > 0 && `\n${subject.ticket.body}\n`,
  "Read the ticket, its comments (`actions.backlog.read`) and the code it names. Write the spec a builder can start from: what it is, where in the code it lives, the approach, the risks, what it duplicates or depends on.",
  "- `actions.backlog.search` for duplicates before you spec — a duplicate is usually Done; name it in the spec.",
  "- `actions.backlog.split` when it is more than one pull request: one sub-issue per PR, each with its own title and body.",
  "- `actions.backlog.update` for a status, priority, parent, title or body that the spec settles; `actions.backlog.comment` for anything the ticket should carry.",
  asking(settings, subject),
  "Never write code, and never change the ticket through Linear yourself: the Backlog posts.",
  LANDING_JUDGMENT,
  SPEC_LANDING,
  HOLDING_A_WRITE,
  FILE_THE_REPORT,
  "- kind `spec` with `body`, `land` and `why`: the spec, in markdown; it goes onto the ticket as a comment, and the builder reads that comment as the plan.",
  "- kind `failed` with `reason` when you could not finish.",
  subject.memory.instruction !== null && `\n${subject.memory.instruction}`,
])

export const branchOf = (subject: Subject, settings: Settings) => `${settings.branch}/${subject.ticket.id.toLowerCase()}`

/** A build brief travels as the goal of a `delegate` request to Workers,
 *  and a request's input is at most 16 KiB of JSON (tend.requests): the
 *  brief keeps within 12 KiB of it, leaving the rest to its refs and
 *  workspace. */
export const BUILD_BRIEF_MAX_BYTES = 12 * 1024

const encoder = new TextEncoder()
/** What `text` weighs as the JSON string a request carries. */
const jsonBytes = (text: string) => encoder.encode(JSON.stringify(text)).length

/** The longest head of `text`, cut between code points, that `fits` still takes. */
const longestHead = (text: string, fits: (head: string) => boolean): string => {
  const points = Array.from(text)
  let low = 0
  let high = points.length
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (fits(points.slice(0, mid).join(""))) low = mid
    else high = mid - 1
  }
  return points.slice(0, low).join("")
}

const BODY_CUT = "…\n\nThe ticket's body runs on past what a brief can carry: read it whole with `actions.backlog.read`."
const INSTRUCTION_CUT = "…\n\n(These words ran past what a brief can carry and were cut here.)"

const buildBriefOf = (subject: Subject, settings: Settings, body: string, instruction: string | null) => lines([
  `Build ticket ${subject.ticket.id}: ${subject.ticket.title}.`,
  body.length > 0 && `\n${body}\n`,
  "The plan is the ticket's last spec comment: read it with `actions.backlog.read` before anything else. When the scope is not pinned, file `actions.backlog.report` with kind `unclear` and concrete `questions` — the ticket goes back to Spec with them — and end your turn; do not guess. For a small thing, ask instead:",
  `- \`actions.backlog.ask\` with \`${aboutOf(subject)}\` and \`to: {kind: "you"}\` when only a person can decide, or \`to: {kind: "ticket", id: "${subject.ticket.id}"}\` for the reporter; end your turn and the answer reaches you as mail.`,
  `Work on branch \`${branchOf(subject, settings)}\` from the default branch; commit only this ticket's change; test and typecheck the scope you touched. Start with \`git status\`.`,
  LANDING_JUDGMENT,
  BUILD_LANDING,
  HOLDING_A_WRITE,
  "When the pull request merges, `actions.backlog.update` the ticket with `{status: \"done\"}`.",
  FILE_THE_REPORT,
  "- kind `done` with `summary`, `pr` and `why` once the pull request is open;",
  "- kind `ready` with `summary`, `branch` and `why` when you held it — the branch pushed, the pull request not opened;",
  "- kind `unclear` with `questions` when the scope is not pinned;",
  "- kind `nothing` with `reason` when there was nothing to do;",
  "- kind `failed` with `reason` when you could not finish.",
  instruction !== null && `\n${instruction}`,
])

/** The builder's brief, within `BUILD_BRIEF_MAX_BYTES`: a ticket body too
 *  long for it is cut, saying where the rest is; words for the builder too
 *  long even then are cut last, saying so. */
export const buildBrief = (subject: Subject, settings: Settings): string => {
  const { body } = subject.ticket
  const { instruction } = subject.memory
  const fits = (brief: string) => jsonBytes(brief) <= BUILD_BRIEF_MAX_BYTES
  const whole = buildBriefOf(subject, settings, body, instruction)
  if (fits(whole)) return whole
  const bodyCut = (head: string) => `${head}${BODY_CUT}`
  const bodyHead = longestHead(body, (head) => fits(buildBriefOf(subject, settings, bodyCut(head), instruction)))
  const withBodyCut = buildBriefOf(subject, settings, bodyCut(bodyHead), instruction)
  if (fits(withBodyCut) || instruction === null) return withBodyCut
  const instructionCut = (head: string) => `${head}${INSTRUCTION_CUT}`
  const instructionHead = longestHead(instruction, (head) => fits(buildBriefOf(subject, settings, bodyCut(""), instructionCut(head))))
  return buildBriefOf(subject, settings, bodyCut(""), instructionCut(instructionHead))
}

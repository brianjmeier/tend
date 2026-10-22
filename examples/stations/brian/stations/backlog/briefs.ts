
import { LANDING_JUDGMENT } from "./lib/landing-judgment"
import { othersWords, personsWords } from "./lib/lanes/lane"
import { projectPeerGuidance } from "./lib/projects/peer-guidance"
import { earlierRoundWords, needsChangesLine, reviseOrAsk } from "./lib/revision-loop"
import { reviewOf, SPEC_REVIEW_NOUNS } from "./loop"
import type { Subject } from "./memory"
import type { Settings } from "./settings"

export const lines = (parts: Array<string | false | null>) => parts.filter((part): part is string => typeof part === "string").join("\n")

const channelOf = (settings: Settings) => `#${settings.productChannel.replace(/^#/, "")}`

const aboutOf = (subject: Subject) => `about: {kind: "ticket", id: "${subject.ticket.id}"}`

const asking = (settings: Settings, subject: Subject) => lines([
  "Ask, don't assume — then end your turn; the answer reaches you as mail:",
  "- `sessions_ask` when only a person can decide: it puts your question on your board, with its options and what each would change.",
  `- \`actions.backlog.ask\` with \`${aboutOf(subject)}\` and \`to: {kind: "ticket", id: "${subject.ticket.id}"}\` to ask the reporter on the ticket; the next comment answers.`,
  `- The product channel, ${channelOf(settings)}, for a product question: post the thread through your own Slack tool first — every post asks a person's permission on your own dialog; accept the dialog and never work around it — then record it with \`actions.backlog.ask\`, \`${aboutOf(subject)}\` and \`to: {kind: "slack", link}\`, the link to your message. If the Slack tool refuses or the post fails, report \`failed\` with the reason rather than skipping the thread.`,
])

const SPEC_LANDING = "Landing here is the spec being commented on the ticket as you filed it: file `spec` with `land: true`. Holding is filing `spec` with `land: false`: the spec waits as a draft for a person to read and post."
const BUILD_LANDING = "Landing here is opening the pull request as a draft: open it with `gh pr create --draft`, then file `done` with `summary`, `pr` and `why` — PRs takes the pull request from there; end your turn. PRs marks the draft ready as it adopts the handoff — never `gh pr ready`, never mark it ready yourself. Holding is pushing the branch without opening the pull request: file `ready` with `summary`, `branch` and `why` — a person reads the branch and tells you `Open the pull request.`, and you then open it as a draft and file `done`."
const FILE_THE_REPORT = "Finish by filing `actions.backlog.report` — the report is the completion boundary, never prose alone:"
const HOLDING_A_WRITE = "The same judgment holds for every write you make on the way: `actions.backlog.comment`, `create`, `split` and `update` land on the ticket at once unless you give `hold` — one specific sentence why — and the write then waits for a person as the ticket's one proposal, posted or discarded on the desk."

const peersOf = (subject: Subject) => subject.ticket.project !== null && `\n${projectPeerGuidance("backlog")}\n`

const REVISE_ASK = "ask the person with `sessions_ask`, naming the finding, the change it would force and the choices, then end your turn; the answer reaches you as mail"

const revisionOf = (subject: Subject) => {
  const review = reviewOf(subject.memory)
  if (review === null || review.verdict !== "changes") return false
  return lines([
    needsChangesLine(SPEC_REVIEW_NOUNS, subject.ticket.id),
    ...review.findings.map((finding) => `- ${finding}`),
    "The spec it judged, in case you start from here:",
    review.spec.body,
    "Address each finding in a revised spec and file it again; the next round reviews the new spec. If you disagree with a finding, say why in the spec.",
    reviseOrAsk(REVISE_ASK),
  ])
}

export const specBrief = (subject: Subject, settings: Settings) => lines([
  `Spec ticket ${subject.ticket.id}: ${subject.ticket.title}.`,
  subject.ticket.body.length > 0 && `\n${subject.ticket.body}\n`,
  revisionOf(subject),
  "Read the ticket, its comments (`actions.backlog.read`) and the code it names. Write the spec a builder can start from: what it is, where in the code it lives, the approach, the risks, what it duplicates or depends on.",
  "- `actions.backlog.search` for duplicates before you spec — a duplicate is usually Done; name it in the spec.",
  "- `actions.backlog.split` when it is more than one pull request: one sub-issue per PR, each with its own title and body.",
  "- `actions.backlog.update` for a status, priority, parent, title or body that the spec settles; `actions.backlog.comment` for anything the ticket should carry.",
  asking(settings, subject),
  "Never write code, and never change the ticket through Linear yourself: the Backlog posts.",
  LANDING_JUDGMENT,
  SPEC_LANDING,
  HOLDING_A_WRITE,
  peersOf(subject),
  FILE_THE_REPORT,
  "- kind `spec` with `body`, `land` and `why`: the spec, in markdown; it goes onto the ticket as a comment, and the builder reads that comment as the plan.",
  "- kind `blocked` with `reason` and `waitsOn` when the work waits on something outside your reach the station can check — `{kind: \"pr-merged\", pr}` for a pull request that has to merge first, `{kind: \"lease-ready\", requestId}` for a database you asked Workers for; the station keeps the ticket and briefs you again once it changes, so do not file `failed` or an unchanged spec for it;",
  "- kind `failed` with `reason` when you could not finish.",
  othersWords(subject.memory.instruction) !== null && `\n${othersWords(subject.memory.instruction)}`,
])

export const specReviewBrief = (subject: Subject) => {
  const review = reviewOf(subject.memory)
  if (review === null) throw new Error(`${subject.ticket.id} has no spec under review`)
  return lines([
    `Review the spec filed for ticket ${subject.ticket.id}: ${subject.ticket.title}.`,
    subject.ticket.body.length > 0 && `\n${subject.ticket.body}\n`,
    "Read the ticket, its comments (`actions.backlog.read`) and the code it names. Ask what a builder would find unclear, wrong or missing in this spec, and check each claim it makes about the code against the code.",
    review.round > 1 && earlierRoundWords("The last spec review asked for these changes; check each one is addressed in this spec:", review.findings, null),
    "The spec:",
    review.spec.body,
    "You only judge the spec: never write code, never change the ticket, never rewrite the spec yourself.",
    FILE_THE_REPORT,
    "- kind `reviewed` with `verdict` (`approved` when a builder could start from the spec as it stands, `changes` when it needs work), `findings` (one line each; at least one with `changes`) and `why`;",
    "- kind `failed` with `reason` when you could not finish.",
  ])
}

export const branchOf = (subject: Subject, settings: Settings) => `${settings.branch}/${subject.ticket.id.toLowerCase()}`

export const BUILD_BRIEF_MAX_BYTES = 12 * 1024

const encoder = new TextEncoder()
const jsonBytes = (text: string) => encoder.encode(JSON.stringify(text)).length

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
  `- \`sessions_ask\` when only a person can decide, or \`actions.backlog.ask\` with \`${aboutOf(subject)}\` and \`to: {kind: "ticket", id: "${subject.ticket.id}"}\` for the reporter; end your turn and the answer reaches you as mail.`,
  `Work on branch \`${branchOf(subject, settings)}\` from the default branch; commit only this ticket's change; test and typecheck the scope you touched. Start with \`git status\`.`,
  LANDING_JUDGMENT,
  BUILD_LANDING,
  HOLDING_A_WRITE,
  peersOf(subject),
  FILE_THE_REPORT,
  "- kind `done` with `summary`, `pr` and `why` once the pull request is open;",
  "- kind `ready` with `summary`, `branch` and `why` when you held it — the branch pushed, the pull request not opened;",
  "- kind `unclear` with `questions` when the scope is not pinned;",
  "- kind `nothing` with `reason` when there was nothing to do;",
  "- kind `blocked` with `reason` and `waitsOn` when the work waits on something outside your reach the station can check — `{kind: \"pr-merged\", pr}` for a pull request that has to merge first, `{kind: \"lease-ready\", requestId}` for a database you asked Workers for; the station keeps the ticket and briefs you again once it changes, so do not file `failed` or an unchanged spec for it;",
  "- kind `failed` with `reason` when you could not finish.",
  instruction !== null && `\n${instruction}`,
])

/** A builder's brief, the station's turn, and the person's own words for
 *  the builder, said after it as their own turn (null when there are none). */
export type Briefing = { goal: string; instruction: string | null }

export const buildBrief = (subject: Subject, settings: Settings): Briefing => {
  const { body } = subject.ticket
  const said = subject.memory.instruction
  const instruction = said === null ? null : said.text
  const briefingOf = (bodyText: string, words: string | null): Briefing => personsWords(said) !== null
    ? { goal: buildBriefOf(subject, settings, bodyText, null), instruction: words }
    : { goal: buildBriefOf(subject, settings, bodyText, words), instruction: null }
  const fits = (briefing: Briefing) => jsonBytes(briefing.goal) + (briefing.instruction === null ? 0 : jsonBytes(briefing.instruction)) <= BUILD_BRIEF_MAX_BYTES
  const whole = briefingOf(body, instruction)
  if (fits(whole)) return whole
  const bodyCut = (head: string) => `${head}${BODY_CUT}`
  const bodyHead = longestHead(body, (head) => fits(briefingOf(bodyCut(head), instruction)))
  const withBodyCut = briefingOf(bodyCut(bodyHead), instruction)
  if (fits(withBodyCut) || instruction === null) return withBodyCut
  const instructionCut = (head: string) => `${head}${INSTRUCTION_CUT}`
  const instructionHead = longestHead(instruction, (head) => fits(briefingOf(bodyCut(""), instructionCut(head))))
  return briefingOf(bodyCut(""), instructionCut(instructionHead))
}

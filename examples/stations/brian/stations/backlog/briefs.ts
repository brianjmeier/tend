
import { LANDING_JUDGMENT } from "./lib/landing-judgment"
import { OFF_HOURS_SLACK_LINE } from "./lib/working-hours"
import { othersWords, personsWords } from "./lib/lanes/lane"
import { projectPeerGuidance } from "./lib/projects/peer-guidance"
import { MAIL_FITS_BYTES } from "./lib/text"
import { earlierRoundWords, needsChangesLine, reviseOrAsk } from "./lib/revision-loop"
import { reviewOf, SPEC_REVIEW_NOUNS } from "./loop"
import type { Subject } from "./memory"
import type { Settings } from "./settings"
import { collectedIdsOf } from "./follow-up-queue"

export const lines = (parts: Array<string | false | null>) => parts.filter((part): part is string => typeof part === "string").join("\n")

const channelOf = (settings: Settings) => `#${settings.productChannel.replace(/^#/, "")}`

const aboutOf = (subject: Subject) => `about: {kind: "ticket", id: "${subject.ticket.id}"}`

const asking = (settings: Settings, subject: Subject) => lines([
  "Ask, don't assume — then end your turn; the answer reaches you as mail:",
  "- `sessions_ask` when only a person can decide: it puts your question on your board, with its options and what each would change.",
  `- \`actions.backlog.ask\` with \`${aboutOf(subject)}\` and \`to: {kind: "ticket", id: "${subject.ticket.id}"}\` to ask the reporter on the ticket; the next comment answers.`,
  `- The product channel, ${channelOf(settings)}, for a product question: post the thread through your own Slack tool first — every post asks a person's permission on your own dialog; accept the dialog and never work around it — then record it with \`actions.backlog.ask\`, \`${aboutOf(subject)}\` and \`to: {kind: "slack", link}\`, the link to your message. If the Slack tool refuses or the post fails, report \`failed\` with the reason rather than skipping the thread — except Safety's working-hours refusal: ${OFF_HOURS_SLACK_LINE}`,
])

const SPEC_LANDING = "Landing here is the spec being commented on the ticket as you filed it: file `spec` with `land: true`. Holding is filing `spec` with `land: false`: the spec waits as a draft for a person to read and post."
const BUILD_LANDING = "Landing here is opening the pull request as a draft: open it with `gh pr create --draft`, then file `done` with `summary`, `pr` and `why` — PRs takes the pull request from there; end your turn. PRs marks the draft ready as it adopts the handoff — never `gh pr ready`, never mark it ready yourself. Holding is pushing the branch without opening the pull request: file `ready` with `summary`, `branch` and `why` — a person reads the branch and tells you `Open the pull request.`, and you then open it as a draft and file `done`."
const FILE_THE_REPORT = "Finish by filing `actions.backlog.report` — the report is the completion boundary, never prose alone:"
const HOLDING_A_WRITE = "The same judgment holds for every write you make on the way: `actions.backlog.comment`, `create`, `split` and `update` land on the ticket at once unless you give `hold` — one specific sentence why — and the write then waits for a person as the ticket's one proposal, posted or discarded on the desk."

const peersOf = (subject: Subject) => subject.ticket.project !== null && `\n${projectPeerGuidance("backlog")}\n`

const REVISE_ASK = "ask the person with `sessions_ask`, naming the finding, the change it would force and the choices, then end your turn; the answer reaches you as mail"

export const BRIEF_MAX_BYTES = MAIL_FITS_BYTES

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

/** A part of a brief that may be cut: `cut` turns the head kept into the
 *  text the brief carries, saying where the rest is. */
type Cuttable = { whole: string; cut: (head: string) => string }

/** Composes the brief whole; while it is over `BRIEF_MAX_BYTES`, cuts the
 *  parts in the order given, each to the longest head that still fits. */
const fitBrief = <K extends string, T>(compose: (texts: Record<K, string>) => T, size: (brief: T) => number, parts: Record<K, Cuttable>): T => {
  const texts = Object.fromEntries(Object.entries<Cuttable>(parts).map(([key, part]) => [key, part.whole])) as Record<K, string>
  const fits = (candidate: Record<K, string>) => size(compose(candidate)) <= BRIEF_MAX_BYTES
  for (const key of Object.keys(parts) as K[]) {
    if (fits(texts)) break
    const part = parts[key]
    if (part.whole.length === 0) continue
    texts[key] = part.cut(longestHead(part.whole, (head) => fits({ ...texts, [key]: part.cut(head) })))
  }
  return compose(texts)
}

const BODY_CUT = "…\n\nThe ticket's body runs on past what a brief can carry: read it whole with `actions.backlog.read`."
const INSTRUCTION_CUT = "…\n\n(These words ran past what a brief can carry and were cut here.)"
const EARLIER_SPEC_CUT = "The spec it judged is the ticket's last spec comment: read it with `actions.backlog.read`."
const SPEC_CUT = "…\n\nThe spec runs on past what a brief can carry: read the rest as the ticket's last spec comment with `actions.backlog.read`."
const FINDING_MAX_CHARS = 600

const cappedFindings = (findings: readonly string[]) => findings.map((finding) => {
  const points = Array.from(finding)
  return points.length > FINDING_MAX_CHARS ? `${points.slice(0, FINDING_MAX_CHARS).join("")}… (cut)` : finding
})

const revisionOf = (subject: Subject, earlierSpec: string) => {
  const review = reviewOf(subject.memory)
  if (review === null || review.verdict !== "changes") return false
  return lines([
    needsChangesLine(SPEC_REVIEW_NOUNS, subject.ticket.id),
    ...cappedFindings(review.findings).map((finding) => `- ${finding}`),
    earlierSpec,
    "Address each finding in a revised spec and file it again; the next round reviews the new spec. If you disagree with a finding, say why in the spec.",
    reviseOrAsk(REVISE_ASK),
  ])
}

const specBriefOf = (subject: Subject, settings: Settings, texts: Record<"earlierSpec" | "body" | "instruction", string>) => lines([
  `Spec ticket ${subject.ticket.id}: ${subject.ticket.title}.`,
  texts.body.length > 0 && `\n${texts.body}\n`,
  revisionOf(subject, texts.earlierSpec),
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
  texts.instruction.length > 0 && `\n${texts.instruction}`,
])

export const specBrief = (subject: Subject, settings: Settings): string => {
  const review = reviewOf(subject.memory)
  const earlierSpec = review === null ? "" : `The spec it judged, in case you start from here:\n${review.spec.body}`
  return fitBrief((texts) => specBriefOf(subject, settings, texts), jsonBytes, {
    earlierSpec: { whole: earlierSpec, cut: () => EARLIER_SPEC_CUT },
    body: { whole: subject.ticket.body, cut: (head) => `${head}${BODY_CUT}` },
    instruction: { whole: othersWords(subject.memory.instruction) ?? "", cut: (head) => `${head}${INSTRUCTION_CUT}` },
  })
}

export const specReviewBrief = (subject: Subject): string => {
  const review = reviewOf(subject.memory)
  if (review === null) throw new Error(`${subject.ticket.id} has no spec under review`)
  return fitBrief((texts) => lines([
    `Review the spec filed for ticket ${subject.ticket.id}: ${subject.ticket.title}.`,
    texts.body.length > 0 && `\n${texts.body}\n`,
    "Read the ticket, its comments (`actions.backlog.read`) and the code it names. Ask what a builder would find unclear, wrong or missing in this spec, and check each claim it makes about the code against the code.",
    review.round > 1 && earlierRoundWords("The last spec review asked for these changes; check each one is addressed in this spec:", cappedFindings(review.findings), null),
    "The spec:",
    texts.spec,
    "You only judge the spec: never write code, never change the ticket, never rewrite the spec yourself.",
    FILE_THE_REPORT,
    "- kind `reviewed` with `verdict` (`approved` when a builder could start from the spec as it stands, `changes` when it needs work), `findings` (one line each; at least one with `changes`) and `why`;",
    "- kind `failed` with `reason` when you could not finish.",
  ]), jsonBytes, {
    body: { whole: subject.ticket.body, cut: (head) => `${head}${BODY_CUT}` },
    spec: { whole: review.spec.body, cut: (head) => `${head}${SPEC_CUT}` },
  })
}

export const branchOf = (subject: Subject, settings: Settings) => `${settings.branch}/${subject.ticket.id.toLowerCase()}`

/** How a builder holds its ticket: on its own branch and PR, or as one commit in a batch Worker's shared branch and PR. */
export type BuildShape = "own" | "batch" | "queue"

export const QUEUE_LINES_AT_MOST = 1200

const workLine = (subject: Subject, settings: Settings): Record<BuildShape, string> => ({
  own: `Work on branch \`${branchOf(subject, settings)}\` from the default branch; commit only this ticket's change; test and typecheck the scope you touched. Start with \`git status\`.`,
  batch: `This ticket is one of a batch: give its change its own commit on the batch's branch, ${subject.ticket.id} in the commit's subject; test and typecheck the scope you touched. Start with \`git status\`.`,
  queue: lines([
    `This ticket collects follow-ups; build them on the batch's branch, one commit per follow-up, its ticket in the commit's subject, in this order: ${collectedIdsOf(subject.ticket.body).join(", ")}. Test and typecheck the scope each touched. Start with \`git status\`.`,
    `- Stop adding commits once the branch changes about ${QUEUE_LINES_AT_MOST.toLocaleString("en-US")} lines; leave the rest for the next collecting ticket.`,
    "- Skip a follow-up that turns out to need a product decision, with a note on it.",
  ]),
})

const planLine: Record<BuildShape, string> = {
  own: "The plan is the ticket's last spec comment: read it with `actions.backlog.read` before anything else.",
  batch: "The plan is the ticket's last spec comment: read it with `actions.backlog.read` before anything else.",
  queue: "The plan is the ticket's description: each follow-up with its ask and when it is done. Read the ticket with `actions.backlog.read` before anything else.",
}

const landingLine = (subject: Subject): Record<BuildShape, string> => ({
  own: BUILD_LANDING,
  batch: `The batch opens one pull request for every ticket in it, as a draft (\`gh pr create --draft\`), naming each ticket; PRs takes it from there and marks it ready, never you. Every report on this ticket names it: \`ticket: "${subject.ticket.id}"\`.`,
  queue: `The batch opens one pull request for every ticket in it, as a draft (\`gh pr create --draft\`), naming each follow-up; PRs takes it from there and marks it ready, never you. Every report on this ticket names it: \`ticket: "${subject.ticket.id}"\`.`,
})

const LANDED_LINES: Record<BuildShape, readonly string[]> = {
  own: [
    "- kind `done` with `summary`, `pr` and `why` once the pull request is open;",
    "- kind `ready` with `summary`, `branch` and `why` when you held it — the branch pushed, the pull request not opened;",
  ],
  batch: [
    "- kind `done` with `summary`, `pr` and `why` once the batch's pull request is open;",
    "- kind `ready` with `summary`, `branch` and `why` when the batch is held — the branch pushed, the pull request not opened;",
  ],
  queue: [
    "- kind `done` with `summary`, `pr` and `why` once the batch's pull request is open, and with `skipped` (one `\"THE-1: why it needs a decision\"` each) and `left` (the follow-ups you did not reach): when the pull request merges, Backlog marks the rest Done, reopens each skipped one for Brian, and collects each left one into the next collecting ticket;",
    "- kind `ready` with `summary`, `branch` and `why` when the batch is held — the branch pushed, the pull request not opened;",
  ],
}

const buildBriefOf = (subject: Subject, settings: Settings, body: string, instruction: string | null, shape: BuildShape) => lines([
  `Build ticket ${subject.ticket.id}: ${subject.ticket.title}.`,
  body.length > 0 && `\n${body}\n`,
  `${planLine[shape]} When the scope is not pinned, file \`actions.backlog.report\` with kind \`unclear\` and concrete \`questions\` — the ticket goes back to Spec with them — and end your turn; do not guess. For a small thing, ask instead:`,
  `- \`sessions_ask\` when only a person can decide, or \`actions.backlog.ask\` with \`${aboutOf(subject)}\` and \`to: {kind: "ticket", id: "${subject.ticket.id}"}\` for the reporter; end your turn and the answer reaches you as mail.`,
  workLine(subject, settings)[shape],
  LANDING_JUDGMENT,
  landingLine(subject)[shape],
  HOLDING_A_WRITE,
  peersOf(subject),
  FILE_THE_REPORT,
  ...LANDED_LINES[shape],
  "- kind `unclear` with `questions` when the scope is not pinned;",
  "- kind `nothing` with `reason` when there was nothing to do;",
  "- kind `blocked` with `reason` and `waitsOn` when the work waits on something outside your reach the station can check — `{kind: \"pr-merged\", pr}` for a pull request that has to merge first, `{kind: \"lease-ready\", requestId}` for a database you asked Workers for; the station keeps the ticket and briefs you again once it changes, so do not file `failed` or an unchanged spec for it;",
  "- kind `failed` with `reason` when you could not finish.",
  instruction !== null && `\n${instruction}`,
])

/** A builder's brief, the station's turn, and the person's own words for
 *  the builder, said after it as their own turn (null when there are none). */
export type Briefing = { goal: string; instruction: string | null }


export const buildBrief = (subject: Subject, settings: Settings, shape: BuildShape): Briefing => {
  const said = subject.memory.instruction
  const ownTurn = personsWords(said) !== null
  return fitBrief((texts): Briefing => {
    const words = said === null ? null : texts.instruction
    return ownTurn
      ? { goal: buildBriefOf(subject, settings, texts.body, null, shape), instruction: words }
      : { goal: buildBriefOf(subject, settings, texts.body, words, shape), instruction: null }
  }, (briefing) => jsonBytes(briefing.goal) + (briefing.instruction === null ? 0 : jsonBytes(briefing.instruction)), {
    body: { whole: subject.ticket.body, cut: (head) => `${head}${BODY_CUT}` },
    instruction: { whole: said === null ? "" : said.text, cut: (head) => `${head}${INSTRUCTION_CUT}` },
  })
}

import { obligations, type Owed } from "../rules-engine"
import { LANDING_JUDGMENT } from "../landing-judgment"
import { quietly } from "../errors"
import { REQUEST_REVIEWERS_LINE } from "../reviewer-requests"
import { fresh, othersWords } from "../lanes/lane"
import { HELD_EXPLANATION, lines, SECOND_PASS_REPORT } from "./briefs"
import { COMMIT_SHA, short } from "./facts"
import { lanes, startWorker, type Lane } from "./lanes"
import type { PullRequest, SecondPass, SecondPassHandoff } from "./memory"
import { receiptsOn, type OwedFacts } from "./routes"
import { isRebaseOnlyDraft } from "./obligations"
import { hasNoOpenQuestion, hasSecondPassOwed, isCaughtUp, isFirstLineDone, isLeasedHere, isMine, isNotGivenUp, isNotMerged, isNotMuted, isNotStopping, isParentNotOwingFix, isProviderUp, isSecondPassOwed } from "./rules"

export const SECOND_PASS = "second-pass:"
export const SECOND_PASS_WHY = "a second pass reads it"

export const secondPassPath = (statePath: string) => `${statePath}.second-pass.json`
export const secondPassText = (passes: ReadonlyMap<number, SecondPass>) => JSON.stringify({ version: 1, passes: Object.fromEntries(passes) })
const isHandoff = (value: unknown): value is SecondPassHandoff => {
  const handoff = value as Partial<Record<string, unknown>> | null
  if (handoff === null || typeof handoff !== "object") return false
  if (handoff.kind === "committed") return typeof handoff.head === "string" && COMMIT_SHA.test(handoff.head) && typeof handoff.summary === "string"
  return handoff.kind === "escalate" && typeof handoff.tried === "string" && typeof handoff.why === "string"
}
const isSaid = (value: unknown): boolean => value === undefined || value === null || (typeof value === "object" && typeof (value as { text?: unknown }).text === "string" && typeof (value as { by?: unknown }).by === "string")
export const readSecondPasses = (text: string | null): Map<number, SecondPass> => {
  if (text === null) return new Map()
  const value = JSON.parse(text) as { version?: number; passes?: Record<string, SecondPass> }
  if (value.version !== 1 || value.passes === undefined || typeof value.passes !== "object" || Array.isArray(value.passes)) throw new Error("Invalid PR second pass file.")
  const passes = new Map<number, SecondPass>()
  for (const [key, pass] of Object.entries(value.passes)) {
    const pr = Number(key)
    if (!Number.isSafeInteger(pr) || pr <= 0 || typeof pass?.assignmentId !== "string" || pass.assignmentId === "" || typeof pass.head !== "string" || !COMMIT_SHA.test(pass.head) || !Number.isFinite(pass.at) || !isHandoff(pass.handoff) || !isSaid(pass.said)) throw new Error("Invalid PR second pass file.")
    passes.set(pr, { ...pass, said: pass.said ?? null })
  }
  return passes
}
export const secondPassObligations: (f: OwedFacts) => Owed = obligations<OwedFacts>([
  { name: "handed", when: (f) => isSecondPassOwed(f.pr), owed: (f) => {
    const id = `${SECOND_PASS}${f.pr.secondPass!.assignmentId}@${f.pr.secondPass!.at}`
    return receiptsOn(f, "second-pass").some((receipt) => receipt.id === id) ? [] : [{ id, reason: "a second pass reads the first line's work" }]
  } },
], [], () => [])

const handoffWords = (handoff: SecondPassHandoff): string => handoff.kind === "committed"
  ? `The first line committed ${short(handoff.head)}: ${handoff.summary}`
  : lines([`The first line stopped before it was done. What it tried: ${handoff.tried}`, `Why it stopped: ${handoff.why}`])

export const isRebaseRound = (pr: PullRequest) => isRebaseOnlyDraft(pr) || pr.gh.promoteFrom !== null

const SECOND_PASS_LANDING = "Landing here is the station pushing the commit you file: file `second-pass` with `land: true`. Holding is filing it with `land: false` and `heldFor`: the commit waits for a person to read it and press Push, and the station pushes it then. Do not push yourself in either case."

export const secondPassBrief = (pr: PullRequest, pass: Pick<SecondPass, "handoff" | "said">) => lines([
  `Second pass on PR #${pr.gh.number} (${pr.gh.headRef} → ${pr.gh.baseRef}) at head ${short(pr.gh.head)}.`,
  handoffWords(pass.handoff),
  othersWords(pass.said),
  "You are the second pass. Read what is in this checkout against what the PR owes. If it is good, file it. If not, fix it yourself here, commit, then file it. Nobody else will touch this.",
  "Start with `git status` and `git log`. Use the `pr-fix-agent` skill for what the PR owes; test and typecheck what you keep or change.",
  isRebaseRound(pr) && `This round is a rebase: read it with \`git range-diff ${short(pr.gh.head)}...HEAD\`, and file.`,
  "Keep the checkout clean and at the commit you file: the station pushes exactly that commit.",
  REQUEST_REVIEWERS_LINE,
  LANDING_JUDGMENT,
  SECOND_PASS_LANDING,
  HELD_EXPLANATION,
  "If the fix turns into work well past what this PR asks — a design call, a long rework — file `question` saying so: a person can send it to Workers with this checkout.",
  ...SECOND_PASS_REPORT,
])

const withoutStaleSession = (pr: PullRequest, pass: SecondPass): PullRequest => {
  const remembered = pr.memory.sessions["second-pass"]
  if (remembered === undefined || remembered.startedAt >= pass.at) return pr
  const { "second-pass": _, ...others } = pr.memory.sessions
  return { ...pr, memory: { ...pr.memory, sessions: others } }
}

export const secondPassLane: Lane = {
  name: "second-pass",
  switch: "fixing",
  needsWorker: true,
  rebrief: null,
  hears: [isNotMuted],
  rules: [isCaughtUp, isMine, isNotMerged, isLeasedHere, isNotMuted, isNotStopping, hasNoOpenQuestion, hasSecondPassOwed, isFirstLineDone, isParentNotOwingFix, isNotGivenUp, isProviderUp],
  work: async (pr, io, _handoff, execution) => {
    const pass = pr.secondPass
    const fixer = pr.memory.sessions.fix
    if (pass === null || fixer === undefined) throw new Error(`#${pr.gh.number} has no first-line work for a second pass to read.`)
    const subject = withoutStaleSession(pr, pass)
    const stale = pr.memory.sessions["second-pass"]
    if (subject !== pr && stale !== undefined) await quietly(io.workers.retire(stale))
    return startWorker(subject, "second-pass", io, secondPassBrief(pr, pass), pass.said, fresh(), execution, { checkout: fixer.checkout })
  },
}

export const ALL_LANES: readonly Lane[] = [secondPassLane, ...lanes]

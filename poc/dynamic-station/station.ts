/**
 * The example station: Pull requests. It declares its verbs, the reading
 * it wants, and where its facts come from — eight fixtures, or whatever
 * GitHub says right now. Nothing here decides a plate.
 */

import { LANDING_JUDGMENT } from "../../examples/stations/brian/lib/landing-judgment"
import type { Brief } from "./decider"
import { ALL_FIXTURES, type Fixture, type PlateKind, type PrFact } from "./fixtures"
import { rowQuestions, stationQuestions } from "./render-schema"

export const VERBS = ["merge", "fix", "review", "open", "ask", "wait"] as const

export const PLATES = ["Needs you", "Working", "Landed", "Later"] as const

export const REPOSITORY = "brianjmeier/tend"

const GRAMMAR = [
  "You are drawing one page of a person's day: the pull requests they own or owe something to.",
  "",
  "How a row reads. A row is a state dot and a word, then what it is, then one second line. The word is the state in your own words, lowercase, never a sentence. The second line is the specific reason this row stands where it does — not \"risky\" but \"touches the deadline migration\", not \"small\" but \"one-line version bump, tests green\". A chip is a bare fact, two or three words at most.",
  "",
  "Plates are the person's reading order, not a taxonomy: what needs them first, then what is working on its own, then what landed, then what can wait. Leave a plate out entirely when nothing belongs in it. Omit a row only when it asks nothing of this person, and say why in a few words.",
  "",
  "A row a worker is already on reads as working, not as something that needs the person: the worker will report when it is done. A draft of the person's own rests until it opens.",
  "",
  "The lead is the one press the row offers — the next move, not a menu. A row whose next move is not the person's own carries no lead.",
  "",
  "How a worker decided to land or hold its work, which you will see as `lastReport`:",
  LANDING_JUDGMENT,
].join("\n")

export const INSTRUCTIONS = GRAMMAR

export const briefOf = (rows: readonly PrFact[]): Brief => ({
  station: "Pull requests",
  verbs: [...VERBS],
  plates: [...PLATES],
  instructions: INSTRUCTIONS,
  rowIds: rows.map((row) => row.id),
  rowQuestions: rowQuestions([...VERBS], [...PLATES]),
  stationQuestions: stationQuestions([...PLATES]),
})

export const fixtureAt = (index: number): Fixture => ALL_FIXTURES[Math.max(0, Math.min(index, ALL_FIXTURES.length - 1))]!

const KINDS: readonly (readonly [PlateKind, readonly string[]])[] = [
  ["needsYou", ["needs you", "needs-you", "needsyou", "your move", "you", "action", "urgent", "blocked on you"]],
  ["working", ["working", "in flight", "running", "underway", "in progress"]],
  ["landed", ["landed", "done", "merged", "shipped", "settled", "pushed", "reviewed"]],
  ["later", ["later", "waiting", "with the author", "drafts", "resting", "quiet", "watch", "others", "theirs"]],
]

/** Which reading a plate label belongs to, whatever the model called it. */
export const plateKindOf = (label: string): PlateKind => {
  const lowered = label.toLowerCase()
  for (const [kind, words] of KINDS) {
    if (words.some((word) => lowered.includes(word))) return kind
  }
  return "later"
}

const GH_FIELDS =
  "number,title,author,isDraft,headRefName,updatedAt,reviewDecision,statusCheckRollup,labels,mergeable,body"

type GhPull = {
  number: number
  title: string
  author: { login: string } | null
  isDraft: boolean
  headRefName: string
  updatedAt: string
  reviewDecision: string | null
  statusCheckRollup: { state?: string; conclusion?: string; name?: string; context?: string }[] | null
  labels: { name: string }[] | null
  mergeable: string | null
  body: string | null
}

const run = async (command: string[]): Promise<{ out: string; code: number }> => {
  const child = Bun.spawn(command, { stdout: "pipe", stderr: "pipe" })
  const out = await new Response(child.stdout).text()
  const code = await child.exited
  return { out, code }
}

const ciOf = (rollup: GhPull["statusCheckRollup"]): PrFact["ci"] => {
  if (!rollup || rollup.length === 0) return "unknown"
  const verdicts = rollup.map((check) => (check.conclusion ?? check.state ?? "").toUpperCase())
  if (verdicts.some((verdict) => verdict === "FAILURE" || verdict === "ERROR")) return "failing"
  if (verdicts.some((verdict) => verdict === "PENDING" || verdict === "IN_PROGRESS" || verdict === "QUEUED")) return "running"
  return "green"
}

const failingOf = (rollup: GhPull["statusCheckRollup"]): readonly string[] =>
  (rollup ?? [])
    .filter((check) => ["FAILURE", "ERROR"].includes((check.conclusion ?? check.state ?? "").toUpperCase()))
    .map((check) => check.name ?? check.context ?? "a check")
    .slice(0, 4)

const hoursSince = (when: string): number => Math.max(0, Math.round((Date.now() - Date.parse(when)) / 3_600_000))

const reviewOf = (decision: string | null): PrFact["reviewDecision"] => {
  if (decision === "APPROVED") return "approved"
  if (decision === "CHANGES_REQUESTED") return "changesRequested"
  return "none"
}

export type Live = { readonly rows: readonly PrFact[]; readonly why: string }

export const liveRows = async (me = "brianjmeier"): Promise<Live> => {
  const auth = await run(["gh", "auth", "status"])
  if (auth.code !== 0) return { rows: [], why: "gh is not signed in here — run `gh auth login` for live mode" }
  const listed = await run(["gh", "pr", "list", "--repo", REPOSITORY, "--state", "open", "--limit", "20", "--json", GH_FIELDS])
  if (listed.code !== 0) return { rows: [], why: "gh could not list pull requests for " + REPOSITORY }
  const pulls = JSON.parse(listed.out) as GhPull[]
  const rows = pulls.map((pull): PrFact => {
    const author = pull.author?.login ?? "unknown"
    return {
      id: `pr-${pull.number}`,
      number: pull.number,
      title: pull.title,
      author,
      isMine: author === me,
      isDraft: pull.isDraft,
      ci: ciOf(pull.statusCheckRollup),
      failingChecks: failingOf(pull.statusCheckRollup),
      reviewDecision: reviewOf(pull.reviewDecision),
      waitingHours: hoursSince(pull.updatedAt),
      branch: pull.headRefName,
      labels: (pull.labels ?? []).map((label) => label.name),
      body: (pull.body ?? "").slice(0, 600),
    }
  })
  return { rows, why: "" }
}

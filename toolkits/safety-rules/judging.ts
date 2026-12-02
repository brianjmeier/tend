import { inReach, tendiesNamed, type Gated, type GatedCall, type Json, type MadeBy, type Roster, type Settle } from "tend"

import { touchesCredential } from "./credential"
import { innerOf, wordsOf } from "./git"
import { UNMATCHED, type Answered } from "./rules"
import { readings, unquoted } from "./shell"

export const RULES = ["window-credential", "reviewer-runs-nothing", "native-asks", "reviewers-by-hand", "reads-in-reach", "shared-rules"] as const

export type RuleId = (typeof RULES)[number]

export const NATIVE_ASKS: readonly string[] = ["AskUserQuestion", "ask_user"]

export const REQUEST_REVIEW = "pr.requestReview"

export const REVIEWER = "safety-reviewer"

export const VERDICT = "safety-rules.verdict"

export const REVIEWER_RUNS_NOTHING = "The Safety reviewer answers checks and runs nothing else"

export const REQUEST_NEEDS_WORDS = "A reviewer request is allowed only on the person's own typed words asking for it."

export const REVIEWERS_LISTED = "Every reviewer it asks for is on the person's list of reviewers."

export const NATIVE_ASK_GOES = "A program's own question goes to the person as a Tend ask."

export const PERSON_CHOOSES = "A gh line never requests reviewers: call pr.requestReview, which asks those on the person's list of reviewers and needs the person's own press or words for anyone else."

export const READS_IN_REACH = "A Tendy reads its own result, peers, listeners and ended Tendies, the results of the Tendies beside it and below it, and the values of its garden and the gardens above it, without a reviewer: a reviewer sees the call, never the words it reads. A rule or decision that names the read still holds."

const READS_OWN_REACH: readonly string[] = ["garden.peers", "garden.archived", "tendy.listeners", "values.read"]

const RESULT = "tendy.result"

export const UNREAD_LINE = "This line runs words the rules cannot read plainly (a subshell, eval, bash -c), so it may ask for reviewers, and the person chooses reviewers. Run what it runs as plain commands."

const RUNS_TEXT: readonly string[] = ["eval", "exec", "source", ".", "bash", "sh", "zsh", "dash", "ksh", "fish", "sudo"]

const GH_VALUED: readonly string[] = ["-R", "--repo", "--hostname"]

const GH_BARE = "dfwe"

const HIDDEN: readonly string[] = ["$(", "`", "<(", ">("]

type Line = "plain" | "requests" | "unread"

const bareLead = (cluster: readonly string[]): readonly string[] => {
  const end = cluster.findIndex((char) => char !== "r" && !GH_BARE.includes(char))
  return end === -1 ? cluster : cluster.slice(0, end)
}

const namesReviewer = (arg: string): boolean => {
  if (arg.startsWith("--")) return ["add-reviewer", "reviewer"].includes(arg.slice(2).split("=")[0]!)
  return arg.startsWith("-") && bareLead([...arg.slice(1)]).includes("r")
}

const ghRequests = (args: readonly string[]): boolean => {
  const positional: string[] = []
  let at = 0
  while (at < args.length) {
    const arg = args[at]!
    if (!arg.startsWith("-")) positional.push(arg)
    at += GH_VALUED.includes(arg) ? 2 : 1
  }
  if (positional[0] === "pr" && (positional[1] === "edit" || positional[1] === "create")) return args.some(namesReviewer)
  if (positional[0] === "api") return args.some((arg) => arg.includes("requested_reviewers") || arg.includes("requestReviews"))
  return false
}

const readLink = (link: string): Line => {
  if (HIDDEN.some((mark) => link.includes(mark)) || link.startsWith("(") || link.startsWith("{")) return "unread"
  const inner = innerOf(link)
  if (inner.kind === "unread") return "unread"
  const words = wordsOf(inner.kind === "inner" ? inner.link : link).map(unquoted)
  const program = (words[0] ?? "").split("/").at(-1)!
  if (program.startsWith("$") || RUNS_TEXT.includes(program)) return "unread"
  return program === "gh" && ghRequests(words.slice(1)) ? "requests" : "plain"
}

export const readLine = (line: string): Line => {
  const read = readings(line).flatMap((links) => links.map(readLink))
  if (read.includes("requests")) return "requests"
  return read.includes("unread") ? "unread" : "plain"
}

export type Judged = { readonly kind: "ruled"; readonly ruling: Settle } | { readonly kind: "review"; readonly reason: string; readonly needsWords: boolean }

const ofField = (input: Json): string | null => {
  if (input === null || typeof input !== "object" || Array.isArray(input)) return null
  const of = (input as { readonly [key: string]: Json })["of"]
  return typeof of === "string" ? of : null
}

const readsInReach = (gated: Gated, caller: GatedCall["caller"], roster: Roster): boolean => {
  if (gated.kind !== "tool") return false
  if (READS_OWN_REACH.includes(gated.call)) return true
  if (gated.call !== RESULT) return false
  const of = ofField(gated.input)
  return of !== null && tendiesNamed(of, inReach(roster, caller.who)).length === 1
}

export const ruleFor = (call: GatedCall, roster: Roster, home: string): RuleId => {
  const gated = call.gated
  if (touchesCredential(gated, home)) return "window-credential"
  if (call.caller.role === REVIEWER) return "reviewer-runs-nothing"
  if (gated.kind === "program" && NATIVE_ASKS.includes(gated.tool)) return "native-asks"
  if (gated.kind === "tool" && gated.call === REQUEST_REVIEW) return "reviewers-by-hand"
  if (gated.kind === "command" && readLine(gated.line) !== "plain") return "reviewers-by-hand"
  if (readsInReach(gated, call.caller, roster)) return "reads-in-reach"
  return "shared-rules"
}

export const readsJudged = (answered: Answered): Judged => {
  if (answered.kind === "ruled") return answered
  if (answered.reason === UNMATCHED) return { kind: "ruled", ruling: { kind: "allow", reason: READS_IN_REACH, words: null } }
  return { kind: "review", reason: answered.reason, needsWords: false }
}

export const nativeAskRuling = (): Settle => ({ kind: "allow", reason: NATIVE_ASK_GOES, words: null })

export const reviewerRuling = (gated: Gated): Settle =>
  gated.kind === "tool" && gated.call === VERDICT ? { kind: "allow", reason: "The reviewer answers its check.", words: null } : { kind: "refuse", reason: REVIEWER_RUNS_NOTHING }

const reviewersIn = (input: Json): readonly Json[] => {
  if (input === null || typeof input !== "object" || Array.isArray(input)) return []
  const reviewers = (input as { readonly [key: string]: Json })["reviewers"]
  return Array.isArray(reviewers) ? reviewers : []
}

const nameOf = (one: Json): string | null => (typeof one === "string" ? one.trim().replace(/^@/, "").toLowerCase() : null)

const outsideOf = (input: Json, listed: readonly string[]): readonly string[] => {
  const lowered = listed.map((one) => one.toLowerCase())
  return reviewersIn(input).filter((one) => {
    const name = nameOf(one)
    return name === null || !lowered.includes(name)
  }).map((one) => (typeof one === "string" ? one.trim() : JSON.stringify(one)))
}

const OUTSIDE_ADDED = "The person adds names under Settings › Home and gardens › Pull requests › Who is asked to review."

const outsideReason = (outside: readonly string[]): string =>
  `${outside.join(", ")} ${outside.length === 1 ? "is" : "are"} not on the person's list of reviewers. ${REQUEST_NEEDS_WORDS} ${OUTSIDE_ADDED}`

const toolRuling = (input: Json, listed: readonly string[]): Judged => {
  const outside = outsideOf(input, listed)
  if (reviewersIn(input).length > 0 && outside.length === 0) return { kind: "ruled", ruling: { kind: "allow", reason: REVIEWERS_LISTED, words: null } }
  return { kind: "review", reason: outside.length === 0 ? REQUEST_NEEDS_WORDS : outsideReason(outside), needsWords: true }
}

export const unreadListReason = (why: string): string => `The person's list of reviewers could not be read (${why}), so this request goes to judgment. ${REQUEST_NEEDS_WORDS}`

export const reviewersRuling = (gated: Gated, listed: readonly string[]): Judged => {
  if (gated.kind === "tool") return toolRuling(gated.input, listed)
  const unread = gated.kind === "command" && readLine(gated.line) === "unread"
  return { kind: "ruled", ruling: { kind: "refuse", reason: unread ? UNREAD_LINE : PERSON_CHOOSES } }
}

export const REVIEWED_FROM_LISTENERS: readonly string[] = ["pr.keepRules"]

const reviewedFromListeners = (gated: Gated): boolean => gated.kind === "tool" && REVIEWED_FROM_LISTENERS.includes(gated.call)

export const sharedRuling = (answered: Answered, madeBy: MadeBy, gated: Gated): Judged => {
  if (answered.kind === "ruled") return answered
  if (madeBy.kind === "listener" && !reviewedFromListeners(gated)) return { kind: "ruled", ruling: { kind: "allow", reason: `A listener repeats a call the shared rules leave to judgment (${answered.reason}); the rules do not deny it.`, words: null } }
  return { kind: "review", reason: answered.reason, needsWords: false }
}

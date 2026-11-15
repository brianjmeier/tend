import type { Gated, MadeBy, Ruling } from "tend"

import { innerOf, wordsOf } from "../../tools/safety-rules/git"
import type { Answered } from "../../tools/safety-rules/rules"
import { readings, unquoted } from "../../tools/safety-rules/shell"

export const RULES = ["native-asks", "reviewers-by-hand", "shared-rules"] as const

export type RuleId = (typeof RULES)[number]

export const NATIVE_ASKS: readonly string[] = ["AskUserQuestion", "ask_user"]

export const REQUEST_REVIEW = "pr.requestReview"

export const ASK_THROUGH_TEND = "A program's own question never reaches the person: ask through Tend."

export const PERSON_CHOOSES = "The person chooses reviewers: a Tendy never asks for one."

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

const ghRequests = (link: string, args: readonly string[]): boolean => {
  const positional: string[] = []
  let at = 0
  while (at < args.length) {
    const arg = args[at]!
    if (!arg.startsWith("-")) positional.push(arg)
    at += GH_VALUED.includes(arg) ? 2 : 1
  }
  if (positional[0] === "pr" && (positional[1] === "edit" || positional[1] === "create")) return args.some(namesReviewer)
  if (positional[0] === "api") return link.includes("requested_reviewers") || link.includes("requestReviews")
  return false
}

const readLink = (link: string): Line => {
  if (HIDDEN.some((mark) => link.includes(mark)) || link.startsWith("(") || link.startsWith("{")) return "unread"
  const inner = innerOf(link)
  if (inner.kind === "unread") return "unread"
  const words = wordsOf(inner.kind === "inner" ? inner.link : link).map(unquoted)
  const program = (words[0] ?? "").split("/").at(-1)!
  if (program.startsWith("$") || RUNS_TEXT.includes(program)) return "unread"
  return program === "gh" && ghRequests(link, words.slice(1)) ? "requests" : "plain"
}

export const readLine = (line: string): Line => {
  const read = readings(line).flatMap((links) => links.map(readLink))
  if (read.includes("requests")) return "requests"
  return read.includes("unread") ? "unread" : "plain"
}

export const ruleFor = (gated: Gated): RuleId => {
  if (gated.kind === "program" && NATIVE_ASKS.includes(gated.tool)) return "native-asks"
  if (gated.kind === "tool" && gated.call === REQUEST_REVIEW) return "reviewers-by-hand"
  if (gated.kind === "command" && readLine(gated.line) !== "plain") return "reviewers-by-hand"
  return "shared-rules"
}

export const reviewersRuling = (gated: Gated): Ruling => ({ kind: "refuse", reason: gated.kind === "command" && readLine(gated.line) === "unread" ? UNREAD_LINE : PERSON_CHOOSES })

export const sharedRuling = (answered: Answered, madeBy: MadeBy): Ruling => {
  if (answered.kind === "ruled") return answered.ruling
  if (madeBy.kind === "listener") return { kind: "allow", reason: `A listener repeats a call the shared rules leave to judgment (${answered.reason}); the rules do not deny it.`, words: null }
  return {
    kind: "refuse",
    reason: `The shared rules leave this call to judgment: ${answered.reason} No reviewer judges such calls yet, so it is refused; a decision the person saves can cover it.`,
  }
}

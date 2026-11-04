import { short } from "./facts"
import { LEAVES } from "./run-comment"
import type { ReplyItem } from "./writes"

export const REPLY_OUTCOMES = ["fixed", "no-change", "asked"] as const
export type ReplyOutcome = (typeof REPLY_OUTCOMES)[number]
export type OutcomeReply = ReplyItem & { outcome?: string; commit?: string }

const isOutcome = (outcome: string | undefined): outcome is ReplyOutcome => (REPLY_OUTCOMES as readonly string[]).includes(outcome ?? "")
const NEEDS_OUTCOME = "A fixer's reply opens with its outcome: give each reply outcome \"fixed\" (with the commit that fixed it), \"no-change\" or \"asked\", and write only what follows it. Nothing was posted."

const FIXED_AFTER_PUSH = "A reply with outcome \"fixed\" names a commit that is not pushed yet: the station posts it after the push. Nothing was posted."

const openingOf = (outcome: ReplyOutcome, commit: string | undefined, me: string): string => {
  switch (outcome) {
    case "fixed":
      if (commit === undefined || commit.trim() === "") throw new Error("A reply with outcome \"fixed\" names the commit that fixed it in commit. Nothing was posted.")
      return `${LEAVES.done} Fixed in ${short(commit)}:`
    case "no-change": return `${LEAVES.done} No change:`
    case "asked": return `${LEAVES.informing} Asked @${me}:`
  }
}

/** The replies as posted: a fixer's open with the outcome the station renders, and are refused without one; anyone else's stay as written. */
export const repliesAs = (replies: readonly OutcomeReply[], { isFixer, isCommitsOnly, me }: { isFixer: boolean; isCommitsOnly: boolean; me: string }): ReplyItem[] => {
  if (isFixer && replies.some((reply) => !isOutcome(reply.outcome))) throw new Error(NEEDS_OUTCOME)
  if (isCommitsOnly && replies.some((reply) => reply.outcome === "fixed")) throw new Error(FIXED_AFTER_PUSH)
  return replies.map(({ outcome, commit, ...reply }) => (isOutcome(outcome) ? { ...reply, body: `${openingOf(outcome, commit, me)} ${reply.body.trim()}` } : reply))
}

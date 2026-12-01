const READ_AND_POST = "Read it with `review.work`, and post your review with `review.post`."

export const briefOf = (link: string, posted: string | null): string =>
  posted === null ? `Review the pull request ${link}. ${READ_AND_POST}` : `Review the pull request ${link} again: the last review of it was posted at \`${posted.slice(0, 7)}\`, so read most closely what changed since then. ${READ_AND_POST}`

export const changedLetter = "The pull request you review has a new head. Read it again with `review.work`, and post your review of it with `review.post`."

export const CLOSED_ENDS = "the pull request it reviewed is merged or closed"

export const HEAD_MOVED = "the pull request's head moved since you read it, or you have not read it, so this review is not posted: read it with `review.work`, then post your review of it with `review.post`"

export const NOTHING_HANDED = "no pull request is handed to you to review"

export const NOT_OPEN = "the pull request you review is merged or closed, so nothing is posted"

export const NOT_A_TENDY = "a review of a pull request opened by somebody else is read and posted by the Reviewer it was handed to"

export const UNKEPT = "the Reviewers toolkit could not keep what it did, so nothing changed: it looks again on its next look"

export const VERDICT_LINE = { approve: "Verdict: approve", "ask for changes": "Verdict: changes asked" } as const

export const reviewBody = (verdict: keyof typeof VERDICT_LINE, words: string): string => `${VERDICT_LINE[verdict]}\n\n${words}`

export const noRepositoryWords = (chosen: string): string => `The repository this garden works in is ${chosen}, which names no repository on GitHub, nor a checkout whose origin is one: choose another on the garden's board`

export const conflictLine = (base: string): string => `This pull request has conflicts with \`${base}\`, so it is not reviewed yet: it is reviewed once they are resolved.`

const listed = (names: readonly string[]): string => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`)

export const failingLine = (checks: readonly string[], head: string): string => {
  const at = `\`${head.slice(0, 7)}\``
  if (checks.length === 0) return `This pull request's checks fail at ${at}, so it is not reviewed yet: it is reviewed once they pass.`
  if (checks.length === 1) return `The check ${listed(checks)} fails at ${at}, so it is not reviewed yet: it is reviewed once it passes.`
  return `The checks ${listed(checks)} fail at ${at}, so it is not reviewed yet: it is reviewed once they pass.`
}

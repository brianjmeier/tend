export const briefOf = (link: string): string => `Review the pull request ${link}. Read it with \`review.work\`, and post your review with \`review.post\`.`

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

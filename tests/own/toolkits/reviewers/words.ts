const READ_AND_POST = "Read it with `review.work`, and post your review with `review.post`."

const firstBrief = (link: string, posted: string | null): string =>
  posted === null ? `Review the pull request ${link}. ${READ_AND_POST}` : `Review the pull request ${link} again: the last review of it was posted at \`${posted.slice(0, 7)}\`, so read most closely what changed since then. ${READ_AND_POST}`

export const briefOf = (link: string, posted: string | null, closer: boolean): string => (closer ? `${firstBrief(link, posted)} ${CLOSER_LOOK}` : firstBrief(link, posted))

export const changedLetter = "The pull request you review has a new head. Read it again with `review.work`, and post your review of it with `review.post`."

export const CLOSED_ENDS = "the pull request it reviewed is merged or closed"

export const HEAD_MOVED = "the pull request's head moved since you read it, or you have not read it, so this review is not posted: read it with `review.work`, then post your review of it with `review.post`"

export const NOTHING_HANDED = "no pull request is handed to you to review"

export const NOT_OPEN = "the pull request you review is merged or closed, so nothing is posted"

export const NOT_A_TENDY = "a review of a pull request opened by somebody else is read and posted by the Reviewer it was handed to"

export const UNKEPT = "the Reviewers toolkit could not keep what it did, so nothing changed: it looks again on its next look"

export const noRepositoryWords = (chosen: string): string => `The repository this garden works in is ${chosen}, which names no repository on GitHub, nor a checkout whose origin is one: choose another on the garden's board`

export const conflictLine = (base: string): string => `This pull request conflicts with \`${base}\`, so I'll review it once the conflicts are resolved.`

export const listed = (names: readonly string[]): string => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`)

export const failingLine = (checks: readonly string[], head: string): string => {
  const at = `\`${head.slice(0, 7)}\``
  if (checks.length === 0) return `This pull request's checks fail at ${at}, so I'll review it once they pass.`
  if (checks.length === 1) return `The check ${listed(checks)} fails at ${at}, so I'll review this pull request once it passes.`
  return `The checks ${listed(checks)} fail at ${at}, so I'll review this pull request once they pass.`
}

export const heldLine = (head: string): string => `I reviewed this pull request at \`${head.slice(0, 7)}\`, and I'll post the review once a person has read it: nothing is needed from you until then.`

export const HOLD_TAKEN = "Your hold is kept at the head you read. Now post \"approve\" with `review.post`: it is kept for the person instead of posted."

export const APPROVAL_KEPT = 'Your approval is kept for the person and not posted. If the person tells you what must change, post "ask for changes" with `review.post`.'

export const NO_REASON = "a hold names at least one reason, and nothing was kept: hold only for a reason your skill post-or-hold names, otherwise post \"approve\" with `review.post`"

export const ONLY_THE_PERSON = "only the person posts a held approval, with its press on the board of the Reviewer that held it"

export const NOTHING_HELD = "nothing is held at that commit of this pull request any more, so nothing was posted"

export const PRESS_MOVED = "the pull request has a new head since it was reviewed, so nothing was posted: its Reviewer reads it again"

export const STARTED_BY_THE_PERSON = "only the person starts a review with Auto Review off, with the press on its row of the garden's board"

export const NOT_WANTED = "this pull request is not waiting on a review now, so none was started"

export const NOT_SEEN = "this garden has not seen that pull request open in its repository, so no review was started"

export const STARTS_ON_THE_NEXT_LOOK = "Its review starts within five minutes."

export const CLOSER_LOOK = "The author gets the closer look: judge the change against the ticket it links, and read it for security more strictly than usual."

export const notAnAuthor = (login: string, seen: readonly string[]): string =>
  seen.length === 0 ? `${login} has opened no pull request this garden has seen, and nobody has yet, so nobody can be picked` : `${login} has opened no pull request this garden has seen: pick ${listed(seen)}`

export const ONLY_HERE = "an author is added to the list by the person, or by the Tendy that heads a garden looking at a repository, for that garden"

export const ALREADY_POSTED = "your review of this head is posted already, so nothing more was posted: the pull request waits on its author now"

export const waitsWords = (why: string): string => `${why}, so this is not posted: you are told when it can be reviewed again`

export const waitLetter = (why: string): string => `The pull request you review waits: ${why}. Do not post now; you are told when it can be reviewed again.`

export const CLEAR_LETTER = "The pull request you review can be reviewed again at its head. Read it with `review.work`, and post your review of it with `review.post`."

export const AUTO_OFF = "Auto Review is off, so this is not posted. It can be posted once Auto Review is on again."

export const DRAFT_WHY = "it is a draft"

export const UNKNOWN_WHY = "GitHub does not yet know whether it merges cleanly"

export const conflictWhy = (base: string): string => `it conflicts with \`${base}\``

export const failingWhy = (checks: readonly string[], head: string): string => {
  const at = `\`${head.slice(0, 7)}\``
  if (checks.length === 0) return `its checks fail at ${at}`
  if (checks.length === 1) return `the check ${listed(checks)} fails at ${at}`
  return `the checks ${listed(checks)} fail at ${at}`
}

export const ASKED_AGAIN_LETTER = "The author of the pull request you review asked for another review at the same head. Read it again with `review.work`, and post your review of it with `review.post`."

export const POST_ASKS = { question: "Post this approval?", says: "It is posted on GitHub under your name, at the commit that was read." }

export const ASK_INSTEAD = "To ask for changes instead, tell this Reviewer what must change. It posts the request."

export const POSTED_ENDS = "the person posted the approval it held"

export const ONLY_ITS_OWN_PRESS = "only a press the Reviewers toolkit drew on a board does this, and this one was drawn by something else, so nothing was done"

export const STOPPED_LETTER = "The pull request has new commits since the person started this review. Do not post; you are told if they start it again."

export const STOPPED = "the pull request has new commits since the person started this review, so this is not posted: you are told if they start it again"

export const REPOSITORY_MOVED = "this garden now looks at another repository than this pull request's, so this is not posted"

export const BEING_POSTED = "this review is being posted already, so nothing more was posted"

export const RECORD_GONE = "this pull request is no longer kept in this garden, so nothing was done"

export const ADR_WHY = "it carries the label adr"

export const TAKEN_OFF_BY_THE_PERSON = "only the person takes an author off the list, with the press on the author's row under Closer look on the Reviewers' board, so nothing changed: you may ask the person to"

const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`

const someOf = (names: readonly string[]): string => (names.length > 3 ? `${names.slice(0, 3).join(", ")}, …` : names.join(", "))

export const sharedFilesWords = (files: readonly string[]): string => `${plural(files.length, "file", "files")} it changes: ${someOf(files)}`

export const sharedFoldersWords = (folders: readonly string[]): string => `${plural(folders.length, "folder", "folders")} it changes in: ${someOf(folders)}`

export const keptWords = (count: number): string => `${plural(count, "memory", "memories")} of its garden about them`

export const noWorktreeWords = (repository: string): string => `no other Tendy works in a worktree of ${repository}`

export const NO_SHARED_PATHS = "no Tendy changes these paths"

export const awayWords = (name: string, machine: string): string => `${name} changes these paths on ${machine}, and a guardian on another machine is not picked yet`

export const notTakingWords = (name: string): string => `${name} changes these paths, but nothing takes reviews for it: its role carries no Reviewers, or its garden's Automations are off`

export const unseenWords = (why: string): string => `who works on what could not be read: ${why}`

export const unlistedWords = (why: string): string => `the pull request's files could not be read: ${why}`

export const wouldGuardWords = (name: string, reason: string): string => `${name} would guard it: ${reason}.`

export const askedWords = (name: string, reason: string): string => `Handed to ${name}, which takes it within a minute: ${reason}.`

export const guardsWords = (name: string, reason: string): string => `${name} guards it: ${reason}.`

export const hereWords = (why: string): string => `Read here: ${why}.`

export const untakenWords = (name: string, minutes: number): string => `${name} did not take it within ${minutes} minutes`

export const endedFirstWords = (name: string): string => `${name} ended before it took it`

export const lostWords = (name: string): string => `${name}'s Reviewer ended with no review posted`

export const staleWords = (name: string): string => `${name} no longer takes reviews: its role carries no Reviewers here, or its garden's Automations are off`

export const refusedStartWords = (name: string, why: string): string => `${name} could not start a Reviewer: ${why}`

export const refusedRowWords = (name: string, why: string): string => `${refusedStartWords(name, why)}. It is read here at the next look.`

export const WATCHER_ENDS = "the garden that watched its pull request ended"

export const reviewedAbout = (link: string, verdict: string): string => `Reviewed ${link}: ${verdict}`

export const HELD_FOR_THE_PERSON = "approve, held for a person"

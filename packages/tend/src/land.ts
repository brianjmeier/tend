import type { Answer } from "../../protocol/src/index"
import type { Branch, CommitId } from "../../world/src/index"
import { doneAll, refused } from "./answers"

export const LANDED_BY_ITS_TENDY = "tend.land() lands the worktree of the Tendy that calls it, in a toolkit's tool or in its own listener: it sends that worktree's HEAD to the default branch of its garden's repository as a fast-forward, never forced. No tool of Tend's offers it, so a toolkit that wants its Tendies to land gives them a tool of its own and decides who may call it. The Tend a part's hander holds, a toolkit's own hand and a supervisor land nothing"

export const PERSON_LANDS_NOTHING = "the person holds no worktree: a Tendy lands its own head, through a tool its toolkit gives it"

export const landedAnswer = (branch: Branch, commit: CommitId): Answer => doneAll({ landed: branch, commit })

export const alreadyAnswer = (branch: Branch, commit: CommitId): Answer => doneAll({ already: `${branch} already holds ${commit}, this worktree's HEAD, so nothing new landed`, commit })

export const movedWords = (branch: Branch): string =>
  `${branch} moved on since this worktree's branch left it, so its head is not a fast-forward of ${branch} and nothing landed: rebase on ${branch}, run your checks again and land again`

export const movedAnswer = (branch: Branch): Answer => refused("invalid", movedWords(branch))

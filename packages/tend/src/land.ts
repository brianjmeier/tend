import type { Answer } from "../../protocol/src/index"
import { doneAll, refused } from "./answers"

export const LANDED_BY_ITS_TENDY = "tend.land() sends the committed head of the calling Tendy's own worktree to the default branch of its garden's repository, as a fast-forward and never forced; no tool of Tend's offers it, so a toolkit that wants its Tendies to land gives them a tool of its own around it and decides who may call it; a toolkit's own hand, a listener and a supervisor hold no worktree and land nothing"

export const PERSON_LANDS_NOTHING = "the person holds no worktree: a Tendy lands its own head, through a tool its toolkit gives it"

export const landedAnswer = (branch: string, commit: string): Answer => doneAll({ landed: branch, commit })

export const alreadyAnswer = (branch: string, commit: string): Answer => doneAll({ already: `${branch} already holds ${commit}, this worktree's HEAD, so nothing new landed`, commit })

export const movedWords = (branch: string): string =>
  `${branch} moved on since this worktree's branch left it, so its head is not a fast-forward of ${branch} and nothing landed: rebase on ${branch}, run your checks again and land again`

export const movedAnswer = (branch: string): Answer => refused("invalid", movedWords(branch))

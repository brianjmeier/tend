import type { Json } from "tend"

import type { PrRef } from "./reads"
import type { Fixers } from "./record"
import { named } from "./send"

export const WAITS_ON_YOU = "Waits on you"

export const PULL_REQUESTS = "Pull requests"

export const FIXERS_IN_A_ROW = 3

export const LEFT_TITLE = "Left alone"

export const PICK_UP = "Pick it up again"

export const OWES_NOT_READ = "what it owes is read at the next look"

export const OWES_NOTHING = "it owes nothing"

export const LEAVE_SAYS =
  "Leave a pull request alone, with why: no Fixer is started for it until it is taken again. You may leave one you hold, one a Tendy one level down in your garden holds (it is told), or one nobody holds in your garden. Leaving one whose branch its holder's worktree stands on puts that worktree back on the holder's own branch; the others it holds stay held. Ending the Tendy that holds one hands it on to be fixed while the garden's Automations are on: leave it first only when it should not be fixed."

export const byPersonWords = (holder: string): string => `you ended ${holder}, which held it`

export const byHolderWords = (holder: string, why: string): string => `${holder} left it: ${why}`

export const byHeadWords = (head: string, holder: string, why: string): string => `${head} left it, which ${holder} held: ${why}`

export const unheldLeftWords = (head: string, why: string): string => `${head} left it, which nobody held: ${why}`

export const atBoundWords = `${FIXERS_IN_A_ROW} Fixers in a row were started for it and it still owes what it owed when the first was`

export const toldHolderWords = (head: string, link: string, why: string): string => `${head} left ${link} alone, which you held: ${why}. You no longer hold it, and nothing it owes is told to you.`

export const leftByYouWords = (ref: PrRef, why: string): string => `${named(ref)} was left alone while you held it (${why}), so you do not take it back: the person picks it up again with "${PICK_UP}" where it is listed`

export const pickedUpWords = (ref: PrRef): string => `${named(ref)} is held by nobody again: the next look that finds it owing starts a Fixer for it`

export const nextFixers = (was: Fixers | null, owing: string): Fixers => (was !== null && was.owing === owing ? { owing, count: was.count + 1 } : { owing, count: 1 })

export const atBound = (was: Fixers | null, owing: string): boolean => was !== null && was.owing === owing && was.count >= FIXERS_IN_A_ROW

export const leftLine = (ref: PrRef, why: string, owes: string | null): Json => ({
  id: named(ref),
  title: LEFT_TITLE,
  end: "",
  word: `${why}; ${owes ?? OWES_NOT_READ}`,
  tone: "warn",
  press: { label: PICK_UP, tool: "pr.take", input: { owner: ref.owner, repo: ref.repo, number: ref.number }, open: [], glyph: "play" },
  group: WAITS_ON_YOU,
  tags: [],
  progress: null,
})

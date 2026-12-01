import type { Json } from "tend"

import { reasonWords, type Hold } from "./hold"
import type { Facts, Intake } from "./intake"
import { listed, STARTS_ON_THE_NEXT_LOOK } from "./words"

export const GROUPS = { held: "Held for you", answered: "Answered by code", reading: "Being read", posted: "Posted, the author's move", notStarted: "Not started" } as const

type Group = (typeof GROUPS)[keyof typeof GROUPS]

export type Posted = { readonly head: string; readonly verdict: "approve" | "ask for changes"; readonly by: "reviewer" | "person" }

export type Standing = { readonly facts: Facts; readonly intake: Intake; readonly reading: string | null; readonly posted: Posted | null; readonly told: boolean; readonly hold: Hold | null; readonly asked: boolean }

const short = (head: string): string => head.slice(0, 7)

const POSTED_WORDS: Readonly<Record<Posted["verdict"], string>> = { approve: "Approved", "ask for changes": "Changes asked" }

const BY_WORDS: Readonly<Record<Posted["by"], string>> = { reviewer: "by its Reviewer", person: "by you" }

const blockedWords = (intake: Intake): string | null => {
  if (intake.kind === "conflicts") return `Conflicts with ${intake.base}.`
  if (intake.kind === "failing" && intake.checks.length === 0) return "Its checks fail."
  if (intake.kind === "failing") return `The ${intake.checks.length === 1 ? "check" : "checks"} ${listed(intake.checks)} ${intake.checks.length === 1 ? "fails" : "fail"}.`
  if (intake.kind === "unknown") return "GitHub has not said yet whether it merges cleanly."
  return null
}

const START = (link: string) => ({ label: "Start its review", tool: "reviewers.start", input: { pullRequest: link }, open: [], glyph: "play" })

type Placed = { readonly group: Group; readonly word: string | null; readonly tone: "plain" | "ok" | "warn" | "waits"; readonly tags: readonly string[]; readonly press: Json; readonly opens: string | null }

const START_ASKS = { question: "Start its review?", says: STARTS_ON_THE_NEXT_LOOK }

const placed = (auto: boolean, it: Standing): Placed | null => {
  const blocked = blockedWords(it.intake)
  if (it.hold !== null && it.hold.words !== null) return { group: GROUPS.held, word: null, tone: "waits", tags: it.hold.reasons.map(reasonWords), press: null, opens: it.reading }
  if (it.reading !== null) return { group: GROUPS.reading, word: null, tone: "plain", tags: [], press: null, opens: it.reading }
  if (it.told && blocked !== null) return { group: GROUPS.answered, word: `${blocked} The author was told at ${short(it.facts.head)}.`, tone: "warn", tags: [], press: null, opens: null }
  if (it.posted !== null) return { group: GROUPS.posted, word: `${POSTED_WORDS[it.posted.verdict]} ${BY_WORDS[it.posted.by]} at ${short(it.posted.head)}.`, tone: it.posted.verdict === "approve" ? "ok" : "warn", tags: [], press: null, opens: null }
  if (auto || it.intake.kind === "out") return null
  if (it.asked) return { group: GROUPS.notStarted, word: STARTS_ON_THE_NEXT_LOOK, tone: "plain", tags: [], press: null, opens: null }
  return { group: GROUPS.notStarted, word: blocked, tone: "plain", tags: [], press: it.intake.kind === "review" ? START(it.facts.url) : null, opens: null }
}

const rowOf = (auto: boolean, it: Standing): Json | null => {
  const at = placed(auto, it)
  if (at === null) return null
  return {
    id: `#${it.facts.number}`,
    title: it.facts.title,
    end: `Opened by ${it.facts.author.login}`,
    word: at.word,
    tone: at.tone,
    press: at.press,
    also: null,
    address: null,
    opens: at.opens,
    asks: at.press === null ? null : START_ASKS,
    group: at.group,
    tags: at.tags.map((word) => ({ word, tone: "warn" })),
    progress: null,
  }
}

const GROUPS_ON = [GROUPS.held, GROUPS.answered, GROUPS.reading, GROUPS.posted]

export const boardOf = (repository: string, auto: boolean, standings: readonly Standing[]): Json => ({
  from: `${repository}, Auto Review ${auto ? "on" : "off"}`,
  groups: (auto ? GROUPS_ON : [...GROUPS_ON, GROUPS.notStarted]).map((name) => ({ name, waits: name === GROUPS.held })),
  items: standings.flatMap((it) => {
    const row = rowOf(auto, it)
    return row === null ? [] : [row]
  }),
})

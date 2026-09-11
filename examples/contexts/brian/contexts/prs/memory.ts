// memory.ts — what only Tend knows about a PR, and how it changes. Imports facts.

import type { GitHubFacts, Head } from "./facts"

export type Session = { id: string; running: boolean; checkout: string; startedAt: number; lastActiveAt: number }

export type Verdict = "APPROVE" | "REQUEST_CHANGES" | "COMMENT"
export type Review = { kind: "reviewed"; head: Head; summary: string; verdict: Verdict; findings: string[] }
export type Report =
  | { kind: "pushed"; head: Head; summary: string }
  | Review
  | { kind: "question"; question: string }
  | { kind: "nothing"; reason: string }
  | { kind: "failed"; reason: string }

export type Memory = {
  session: Session | null
  question: string | null
  instruction: string | null
  draft: Review | null
  /** The head a worker of ours pushed or found nothing to do at — the one head stamp only Tend knows. */
  handledAt: Head | null
  mutedAt: Head | "*" | null
  pressed: boolean
  switchOn: boolean
}
export const EMPTY_MEMORY: Memory = { session: null, question: null, instruction: null, draft: null, handledAt: null, mutedAt: null, pressed: false, switchOn: false }

export type PullRequest = { gh: GitHubFacts; memory: Memory; parent: PullRequest | null }

export type Outcome =
  | { kind: "started"; session: Session }
  | { kind: "pushed"; session: Session; head: Head }
  | { kind: "reviewed"; session: Session; verdict: Verdict }
  | { kind: "drafted"; session: Session; draft: Review }
  | { kind: "question"; session: Session; question: string }
  | { kind: "nothing"; session: Session; head: Head }
  | { kind: "failed"; session: Session }
  | { kind: "retired"; session: null }
  | { kind: "commented" }

export const remember = (memory: Memory, outcome: Outcome): Memory => {
  if (outcome.kind === "commented") return { ...memory, switchOn: false }
  const settled = { ...memory, switchOn: false, pressed: false, session: outcome.session, draft: null, question: null, instruction: null }
  switch (outcome.kind) {
    case "started":  return { ...memory, switchOn: false, pressed: false, session: outcome.session }
    case "question": return { ...settled, question: outcome.question, instruction: memory.instruction }
    case "drafted":  return { ...settled, draft: outcome.draft }
    case "nothing": case "pushed": return { ...settled, handledAt: outcome.head }
    case "reviewed": case "failed": case "retired": return settled
  }
}

export const presses = {
  fix:      (m: Memory, words: string | null): Memory => ({ ...m, pressed: true, instruction: words ?? m.instruction, question: null }),
  review:   (m: Memory, words: string | null): Memory => ({ ...m, pressed: true, instruction: words ?? m.instruction, question: null }),
  answer:   (m: Memory, text: string): Memory => ({ ...m, pressed: true, instruction: text, question: null }),
  mute:     (m: Memory, head: Head, mine: boolean): Memory => ({ ...m, mutedAt: mine ? "*" : head }),
  unmute:   (m: Memory): Memory => ({ ...m, mutedAt: null }),
  discard:  (m: Memory): Memory => ({ ...m, draft: null }),
  postDone: (m: Memory): Memory => ({ ...m, draft: null }),
  stopped:  (m: Memory): Memory => ({ ...m, pressed: false, session: m.session && { ...m.session, running: false } }),
  adopt:    (m: Memory, session: Session): Memory => ({ ...m, pressed: true, session }),
}

export const STATE_VERSION = 1
export type Switches = { fixing: boolean; reviewing: boolean }
export type PersistedState = { version: number; switches: Switches; memories: Record<string, Memory> }

export const encodeState = (memories: Map<number, Memory>, switches: Switches): string =>
  JSON.stringify({ version: STATE_VERSION, switches, memories: Object.fromEntries(memories) } satisfies PersistedState, null, 2)

export const decodeState = (text: string): { memories: Map<number, Memory>; switches: Switches } => {
  const raw = JSON.parse(text) as PersistedState
  if (raw.version > STATE_VERSION) throw new Error(`prs.json is version ${raw.version}; this build reads ${STATE_VERSION}`)
  const current = migrate(raw)
  return {
    memories: new Map(Object.entries(current.memories).map(([number, memory]) => [Number(number), { ...EMPTY_MEMORY, ...memory }])),
    switches: current.switches,
  }
}

const migrate = (raw: PersistedState): PersistedState => raw

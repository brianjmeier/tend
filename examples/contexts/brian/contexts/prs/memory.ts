// memory.ts — what only Tend knows about a PR, and how it changes. Imports facts.

import type { GitHubFacts, Head } from "./facts"

export type Session = { id: string; running: boolean; checkout: string; startedAt: number; lastActiveAt: number }

export type Verdict = "APPROVE" | "REQUEST_CHANGES" | "COMMENT"
/** `needsBrian`: the reviewer thinks Brian should look before it is posted. */
export type Review = { kind: "reviewed"; head: Head; summary: string; verdict: Verdict; findings: string[]; needsBrian: boolean }

/** How far a lane may go on its own: never start · start, and always ask before posting or pushing · start and finish alone. */
export type Mode = "off" | "ask" | "auto"
/** How far Tend goes on one PR it is told to watch, whatever the lane's switch: ask before each push or review · push and post alone. */
export type Watch = "ask" | "auto"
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
  /** The head a worker of ours pushed, reviewed or found nothing to do at — the one head stamp only Tend knows. */
  handledAt: Head | null
  /** The head Tend asked the review bot to look at: a read shows the last ten comments, and a chatty bot can push the ask out of them. */
  nudgedAt: Head | null
  /** When Tend last changed this PR on GitHub — a comment, a review, a push it was told of. The snapshot is behind it until a read begins after. */
  actedAt: number
  /** The head a worker last failed or quit at, and the head it was already woken once at: a second failure there gives up. */
  failedAt: Head | null
  retriedAt: Head | null
  mutedAt: Head | "*" | null
  /** Brian's word on this one PR: Tend keeps it moving on its own, at this leash, until he says otherwise; null defers to the lane's switch. */
  watch: Watch | null
  pending: "fix" | "review" | null
  actionError: string | null
  pressed: boolean
  /** The lane's mode at tick time; persisted as off. */
  mode: Mode
}
export const EMPTY_MEMORY: Memory = { session: null, question: null, instruction: null, draft: null, handledAt: null, nudgedAt: null, actedAt: 0, failedAt: null, retriedAt: null, mutedAt: null, watch: null, pending: null, actionError: null, pressed: false, mode: "off" }

export type PullRequest = { gh: GitHubFacts; memory: Memory; parent: PullRequest | null }

/** The PR under the mode its lane runs it at this tick: Brian's watch on it, else the lane's switch. */
export const underMode = (pr: PullRequest, fallback: Mode): PullRequest => ({ ...pr, memory: { ...pr.memory, mode: pr.memory.watch ?? fallback } })

export type Outcome =
  | { kind: "started"; session: Session; head: Head }
  | { kind: "pushed"; session: Session; head: Head }
  | { kind: "reviewed"; session: Session; head: Head }
  | { kind: "drafted"; session: Session; draft: Review }
  | { kind: "question"; session: Session; question: string }
  | { kind: "nothing"; session: Session; head: Head }
  | { kind: "failed"; session: Session | null; head: Head }
  | { kind: "retired"; session: null }
  | { kind: "commented"; head: Head }

// A press stands until the lane's expected outcome; a failure keeps it for one wake at that head, then lets go.
export const remember = (memory: Memory, outcome: Outcome): Memory => {
  if (outcome.kind === "commented") return { ...memory, mode: "off", nudgedAt: outcome.head }
  const settled: Memory = { ...memory, mode: "off", pending: null, actionError: null, pressed: false, session: outcome.session, draft: null, question: null, instruction: null, failedAt: null, retriedAt: null }
  switch (outcome.kind) {
    case "started":  return { ...memory, mode: "off", pending: null, actionError: null, session: outcome.session, retriedAt: memory.failedAt === outcome.head ? outcome.head : memory.retriedAt }
    case "failed":   return { ...settled, pressed: memory.pressed && memory.retriedAt !== outcome.head, failedAt: outcome.head, retriedAt: memory.retriedAt, draft: memory.draft, instruction: memory.instruction }
    case "question": return { ...settled, question: outcome.question, instruction: memory.instruction }
    case "drafted":  return { ...settled, draft: outcome.draft }
    case "nothing": case "pushed": case "reviewed": return { ...settled, handledAt: outcome.head }
    case "retired": return settled
  }
}

// A start the daemon refused is a failure at this head with no session to show for it: the second refusal there gives up.
export const refused = (memory: Memory, head: Head, actionError: string): Memory =>
  ({ ...memory, pending: null, actionError, failedAt: head, retriedAt: memory.failedAt === head ? head : memory.retriedAt })

export const presses = {
  fix:      (m: Memory, words: string | null): Memory => ({ ...m, pressed: true, instruction: words ?? m.instruction, question: null }),
  review:   (m: Memory, words: string | null): Memory => ({ ...m, pressed: true, instruction: words ?? m.instruction, question: null }),
  answer:   (m: Memory, text: string): Memory => ({ ...m, pressed: true, instruction: text, question: null }),
  mute:     (m: Memory, head: Head, mine: boolean): Memory => ({ ...m, mutedAt: mine ? "*" : head, watch: null }),
  unmute:   (m: Memory): Memory => ({ ...m, mutedAt: null }),
  watch:    (m: Memory, how: Watch): Memory => ({ ...m, watch: how, mutedAt: null }),
  unwatch:  (m: Memory): Memory => ({ ...m, watch: null }),
  discard:  (m: Memory): Memory => ({ ...m, draft: null }),
  postDone: (m: Memory, head: Head): Memory => ({ ...m, draft: null, handledAt: head }),
  stopped:  (m: Memory, wasRunning: boolean): Memory => ({ ...m, pressed: false, pending: null, actionError: null, session: wasRunning ? null : m.session }),
  adopt:    (m: Memory, session: Session): Memory => ({ ...m, pressed: true, session }),
}

export const STATE_VERSION = 2
export type Switches = { fixing: Mode; reviewing: Mode }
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

const modeOf = (value: unknown): Mode => {
  if (value === true) return "ask"
  if (value === "ask" || value === "auto") return value
  return "off"
}
const migrate = (raw: PersistedState): PersistedState =>
  raw.version >= STATE_VERSION ? raw : { ...raw, version: STATE_VERSION, switches: { fixing: modeOf(raw.switches?.fixing), reviewing: modeOf(raw.switches?.reviewing) } }

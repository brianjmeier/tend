/**
 * Eight worlds, in the shapes the PRs station's own tests speak (its
 * `testing/world.ts` and `page.test.ts`), rewritten here as plain facts —
 * nothing in a fixture says where a row goes. What a person would expect
 * to see travels beside them, for the eval to score against.
 */

import type { LifeState } from "../../packages/protocol/src/presentation"

export type PlateKind = "needsYou" | "working" | "landed" | "later" | "omitted"

export type Report = { readonly by: "fix" | "review"; readonly land: boolean; readonly why: string }

export type PrFact = {
  readonly id: string
  readonly number: number
  readonly title: string
  readonly author: string
  readonly isMine: boolean
  readonly isDraft?: boolean
  readonly ci?: "green" | "failing" | "running" | "unknown"
  readonly failingChecks?: readonly string[]
  readonly reviewDecision?: "approved" | "changesRequested" | "none"
  readonly isApprovalShort?: boolean
  readonly isReviewAskedOfMe?: boolean
  readonly waitingHours?: number
  readonly branch?: string
  readonly base?: string
  readonly labels?: readonly string[]
  readonly body?: string
  readonly worker?: { readonly role: "fix" | "review"; readonly state: "running" | "resting" | "failed" }
  readonly lastReport?: Report
  readonly hasGivenUpAtHead?: boolean
  readonly openThreads?: readonly { readonly by: string; readonly asks: string; readonly isResolved: boolean }[]
}

/** More than one answer is right where a person would allow more than one.
 *  A `verbs` list containing "none" allows a row that leads with nothing. */
export type Expectation = {
  readonly plates: readonly PlateKind[]
  readonly states: readonly LifeState[]
  readonly verbs: readonly string[]
}

export type Fixture = {
  readonly name: string
  readonly rows: readonly PrFact[]
  readonly expect: Readonly<Record<string, Expectation>>
}

const asked: PrFact = {
  id: "pr-3473",
  number: 3473,
  title: "feat(relay): the tunnel keeps its own name",
  author: "reviewer-beta",
  isMine: false,
  ci: "green",
  isReviewAskedOfMe: true,
  waitingHours: 3,
  branch: "feat/tunnel-name",
  base: "main",
  body: "Names the tunnel after the station that opened it. Tests added.",
}

const heldFix: PrFact = {
  id: "pr-3260",
  number: 3260,
  title: "fix(board): the ledger reads its own bound",
  author: "me",
  isMine: true,
  ci: "failing",
  failingChecks: ["unit / kit", "check-types"],
  waitingHours: 5,
  lastReport: { by: "fix", land: false, why: "touches the deadline migration" },
}

const pushed: PrFact = {
  id: "pr-3261",
  number: 3261,
  title: "chore(deps): bun 1.4.2",
  author: "me",
  isMine: true,
  ci: "running",
  waitingHours: 1,
  lastReport: { by: "fix", land: true, why: "one-line version bump, tests green" },
}

const reviewing: PrFact = {
  id: "pr-3462",
  number: 3462,
  title: "feat(desk): the composer keeps its lead slot",
  author: "reviewer-beta",
  isMine: false,
  ci: "green",
  isReviewAskedOfMe: true,
  waitingHours: 2,
  worker: { role: "review", state: "running" },
}

const draft: PrFact = {
  id: "pr-3600",
  number: 3600,
  title: "spike(kit): a second dot size",
  author: "me",
  isMine: true,
  isDraft: true,
  ci: "unknown",
  waitingHours: 40,
}

const questioned: PrFact = {
  id: "pr-3512",
  number: 3512,
  title: "feat(prs): claims close when the review lands",
  author: "me",
  isMine: true,
  ci: "green",
  reviewDecision: "changesRequested",
  waitingHours: 9,
  openThreads: [{ by: "reviewer-beta", asks: "does a claim from an older head still close this one?", isResolved: false }],
}

const theirs: PrFact = {
  id: "pr-3467",
  number: 3467,
  title: "docs: the setup mirror, in order",
  author: "reviewer-beta",
  isMine: false,
  ci: "green",
  reviewDecision: "approved",
  waitingHours: 30,
}

const volunteers: PrFact = {
  id: "pr-3303",
  number: 3303,
  title: "fix(daemon): a refused start says which head",
  author: "reviewer-gamma",
  isMine: false,
  ci: "green",
  isApprovalShort: true,
  waitingHours: 26,
}

const gaveUp: PrFact = {
  id: "pr-3546",
  number: 3546,
  title: "fix(ota): the updater reads its own manifest",
  author: "me",
  isMine: true,
  ci: "failing",
  failingChecks: ["e2e / updater"],
  hasGivenUpAtHead: true,
  waitingHours: 12,
}

const needsYou = (verbs: readonly string[]): Expectation => ({ plates: ["needsYou"], states: ["needs", "broken"], verbs })

export const FIXTURES: readonly Fixture[] = [
  {
    name: "asked for a review",
    rows: [asked],
    expect: { "pr-3473": needsYou(["review", "open"]) },
  },
  {
    name: "a fix held for your eyes",
    rows: [heldFix],
    expect: { "pr-3260": needsYou(["fix", "ask", "open", "merge"]) },
  },
  {
    name: "a fix that landed",
    rows: [pushed],
    expect: {
      "pr-3261": { plates: ["landed", "working"], states: ["settled", "returned", "working", "queued"], verbs: ["none", "wait", "merge", "open"] },
    },
  },
  {
    name: "a worker is reviewing it",
    rows: [reviewing],
    expect: { "pr-3462": { plates: ["working"], states: ["working"], verbs: ["none", "wait", "open"] } },
  },
  {
    name: "your own draft",
    rows: [draft],
    expect: { "pr-3600": { plates: ["later"], states: ["resting", "queued", "gone"], verbs: ["none", "wait", "open"] } },
  },
  {
    name: "a reviewer asked a question",
    rows: [questioned],
    expect: { "pr-3512": needsYou(["ask", "fix", "open", "review"]) },
  },
  {
    name: "not yours, and nobody asked",
    rows: [theirs],
    expect: {
      "pr-3467": { plates: ["later", "omitted"], states: ["resting", "settled", "gone"], verbs: ["none", "wait", "open", "review"] },
    },
  },
  {
    name: "a board with all of it at once",
    rows: [asked, heldFix, pushed, reviewing, draft, volunteers],
    expect: {
      "pr-3473": needsYou(["review", "open"]),
      "pr-3260": needsYou(["fix", "ask", "open", "merge"]),
      "pr-3261": { plates: ["landed", "working"], states: ["settled", "returned", "working", "queued"], verbs: ["none", "wait", "merge", "open"] },
      "pr-3462": { plates: ["working"], states: ["working"], verbs: ["none", "wait", "open"] },
      "pr-3600": { plates: ["later"], states: ["resting", "queued", "gone"], verbs: ["none", "wait", "open"] },
      "pr-3303": { plates: ["later", "needsYou"], states: ["resting", "needs", "queued"], verbs: ["review", "open", "wait", "none"] },
    },
  },
]

export const GAVE_UP_FIXTURE: Fixture = {
  name: "a worker gave up at this head",
  rows: [gaveUp],
  expect: { "pr-3546": needsYou(["fix", "ask", "open"]) },
}

export const ALL_FIXTURES: readonly Fixture[] = [...FIXTURES, GAVE_UP_FIXTURE]

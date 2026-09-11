import type { ContextPresenter, ContextSearchVerb, LifeState } from "tend/kit"
import { prSearchCatalog, type PrSearchRecord } from "./pr-filters"
import { DAYS_FROM_HOURS } from "./lib/text"
import { lineFactsOf, type MarketGroupId, type StepTone } from "./view-model"

/** The five plates' labels (redesign ruling 1) — ⌘K's status facet names
 *  follow them (`Needs you PRs`, `Later PRs`). */
const PLATE_LABEL = { needsYou: "Needs you", working: "Working", yours: "Yours", volunteers: "Volunteers", later: "Later" } as const
type ScreenPlate = keyof typeof PLATE_LABEL
const isPlate = (value: unknown): value is ScreenPlate => typeof value === "string" && value in PLATE_LABEL

/** One line of the prs context's board (its view-model's PrsBoard, which
 *  the context publishes as its draw): every plate's rows carry the PR
 *  number and, bar a draft your-call, its title; the glance, the plate, the
 *  market group, the Next and the steps, the waiting hours and the presses
 *  ride along for ⌘K (CK-03/04; redesign ruling 24). */
type PrsBoardRow = {
  readonly pr: number
  readonly title?: string
  readonly head?: { readonly author: string; readonly waitingHours?: number | null }
  readonly glance?: { readonly word: string; readonly dot?: "live" | "warn" | "bad" | null }
  readonly url?: string
  readonly project?: string | null
  readonly target?: { readonly branch?: string; readonly sha?: string }
  readonly plate?: ScreenPlate
  readonly group?: MarketGroupId
  /** The Next sentence and the four gates' tones (Brian's rows). */
  readonly next?: string | null
  readonly steps?: readonly { readonly tone?: StepTone }[]
  readonly stack?: { readonly prs: readonly number[]; readonly parentPr: number | null } | null
  readonly waitingHours?: number
  readonly ctas?: readonly { readonly kind: string; readonly label: string; readonly action: string; readonly input: object }[]
}

type PrsBoardDraw = {
  readonly yourCall?: readonly PrsBoardRow[]
  readonly reviewing?: readonly PrsBoardRow[]
  readonly fixing?: readonly PrsBoardRow[]
  readonly yours?: readonly PrsBoardRow[]
  readonly market?: readonly PrsBoardRow[]
  readonly draftPrs?: readonly PrsBoardRow[]
  readonly switches?: { readonly reviewing: boolean; readonly fixing: boolean }
  /** owner/name and the publication policy (h5's subtitle and ⋯). */
  readonly repository?: string
  readonly reviewPublication?: string
  /** How old the GitHub read is — the subtitle's last clause (ruling 15). */
  readonly readAge?: string | null
}

export type PrRowFacts = {
  readonly number: number
  readonly title: string
  readonly state: LifeState
}

const isRows = (value: unknown): value is readonly PrsBoardRow[] =>
  Array.isArray(value) &&
  value.every((row) => typeof row === "object" && row !== null && typeof (row as PrsBoardRow).pr === "number")

/** Whether a context's draw is the prs board. */
export const prsBoardOf = (draw: unknown): PrsBoardDraw | null =>
  typeof draw === "object" &&
  draw !== null &&
  ["yourCall", "reviewing", "fixing", "yours"].every((plate) => isRows((draw as Record<string, unknown>)[plate]))
    ? (draw as PrsBoardDraw)
    : null

/** The sidebar dot from the row's glance (PR-07): red where the glance is
 *  red, amber where it is amber, green where something lives on the PR, and
 *  the plate's own state where the glance says nothing — so a red PR is
 *  findable from the sidebar, and every entry no longer wears one hollow
 *  dot. `stateOf` is the one mapping; ⌘K's authored rows read the same
 *  `state`. */
export const stateOf = (dot: "live" | "warn" | "bad" | null | undefined, plate: LifeState): LifeState =>
  dot === "bad" ? "broken" : dot === "warn" ? "needs" : dot === "live" ? "working" : plate

const prLine = (row: PrsBoardRow, plate: LifeState): PrRowFacts => ({
  number: row.pr,
  title: row.title ?? "",
  state: stateOf(row.glance?.dot, plate),
})

/** '#id title' — a title-less draft your-call prints its number alone. */
export const prName = (row: PrRowFacts): string =>
  row.title.length === 0 ? `#${row.number}` : `#${row.number} ${row.title}`

/** The sidebar's PRs (h2): the Needs you · Working · Yours plates in the
 *  board's order — Needs you first, then the lanes, then Yours by waiting —
 *  each row's dot its glance's (PR-07), the plate's state where the glance
 *  says nothing: amber · green · faint hollow. The shell ranks needs-you
 *  above the rest and keeps this order among equals. Market and Drafts stay
 *  on the page. */
export const prRowsOf = (draw: unknown): readonly PrRowFacts[] | null => {
  const board = prsBoardOf(draw)
  if (board === null) return null
  const seen = new Set<number>()
  const take = (rows: readonly PrsBoardRow[] | undefined, state: LifeState): PrRowFacts[] =>
    (rows ?? []).flatMap((row) => {
      if (seen.has(row.pr)) return []
      seen.add(row.pr)
      return [prLine(row, state)]
    })
  return [
    ...take(board.yourCall, "needs"),
    ...take(board.reviewing, "working"),
    ...take(board.fixing, "working"),
    ...take(board.yours, "resting"),
  ]
}

/** Every open PR the board lists, Drafts included (h5's subtitle). */
export const prOpenCount = (draw: unknown): number => {
  const board = prsBoardOf(draw)
  if (board === null) return 0
  return new Set(
    [board.yourCall, board.reviewing, board.fixing, board.yours, board.market, board.draftPrs].flatMap((rows) =>
      (rows ?? []).map((row) => row.pr),
    ),
  ).size
}


/** The row's state in one fact (CK-03; redesign ruling 24): the row's own
 *  word — `needs you` on a Needs-you row, else the first fact of its glance
 *  ('reviewing', 'ready to merge', 'CI + CodeRabbit at head') — never the
 *  plate's label and never the whole compound. A row with nothing to say
 *  says nothing; the catalog falls back to its plate. */
export const prStateWord = (row: PrsBoardRow): string | undefined => {
  if (row.plate === "needsYou") return "needs you"
  const fact = row.glance === undefined ? undefined : lineFactsOf(row.glance.word, false)[0]
  return fact === undefined || fact.length === 0 ? undefined : fact
}

/** The landing bar as text, for the fact card (ruling 24): `CI ✕ · Review
 *  ✓ · Rebase ✕ · Land ○` — one glyph per gate in landing order. */
const STEP_GLYPH: Readonly<Record<StepTone, string>> = { bad: "✕", warn: "◐", ok: "✓", none: "○" }
const LANDING_STEPS = ["CI", "Review", "Rebase", "Land"] as const
export const prLandingWord = (steps: PrsBoardRow["steps"]): string | undefined =>
  steps === undefined || steps.length === 0
    ? undefined
    : LANDING_STEPS.map((name, index) => `${name} ${STEP_GLYPH[steps[index]?.tone ?? "none"]}`).join(" · ")

/** Where a PR sits in its stack, for the fact card: `#3131 on top` under a
 *  root, `lands after #3075` under a child. */
const prStackWord = (row: PrsBoardRow): string | undefined => {
  const stack = row.stack
  if (stack === null || stack === undefined || stack.prs.length < 2) return undefined
  if (stack.parentPr !== null) return `lands after #${stack.parentPr}`
  const above = stack.prs.filter((pr) => pr !== row.pr)
  return `${above.map((pr) => `#${pr}`).join(", ")} on top`
}

/** How long a PR has waited, as rows print ages: minutes under an hour,
 *  hours to DAYS_FROM_HOURS, days past it. Nothing for no wait. */
export const prAge = (hours: number | null | undefined): string | undefined => {
  if (hours === null || hours === undefined || !(hours > 0)) return undefined
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`
  if (hours < DAYS_FROM_HOURS) return `${Math.round(hours)}h`
  return `${Math.max(1, Math.round(hours / 24))}d`
}

/** The row's presses as ⌘K's verbs (CK-04): the board decided them. */
const prVerbs = (row: PrsBoardRow): ContextSearchVerb[] =>
  (row.ctas ?? []).map((cta) => ({ id: cta.kind, label: cta.label, action: cta.action, input: cta.input }))

/** The life state a plate lends a row whose glance says nothing. */
const PLATE_STATE: Readonly<Record<ScreenPlate, LifeState>> = { needsYou: "needs", working: "working", yours: "resting", volunteers: "resting", later: "resting" }

/** ⌘K's records (CK-03 / CK-04): the status facet is the row's plate (the
 *  five of ruling 1; the list it came on where a row predates `plate`),
 *  the dot the sidebar's (`stateOf`, PR-07 — the glance's, else the
 *  plate's), the state in one word, the wait as an age, the row's presses
 *  as verbs; the fact card's Next, Landing and Stack ride as fields
 *  (ruling 24). */
export const prSearchRecords = (board: PrsBoardDraw): PrSearchRecord[] => ([
  [board.yourCall, "needsYou"], [board.reviewing, "working"], [board.fixing, "working"],
  [board.yours, "yours"], [board.market, "volunteers"], [board.draftPrs, "later"],
] as const).flatMap(([rows, listed]) => (rows ?? []).map((row) => {
  const plate: ScreenPlate = isPlate(row.plate) ? row.plate : listed
  const word = prStateWord(row)
  const age = prAge(row.waitingHours ?? row.head?.waitingHours)
  const landing = prLandingWord(row.steps)
  const stack = prStackWord(row)
  return {
    number: row.pr, title: row.title ?? "", author: row.head?.author ?? "", status: PLATE_LABEL[plate], summary: row.glance?.word,
    fields: [
      ...(typeof row.next === "string" && row.next.length > 0 ? [{ label: "Next", value: row.next }] : []),
      ...(landing === undefined || row.next === undefined ? [] : [{ label: "Landing", value: landing }]),
      ...(stack === undefined ? [] : [{ label: "Stack", value: stack }]),
      { label: "URL", value: row.url ?? "" }, { label: "Project", value: row.project ?? "No project" }, { label: row.target?.branch ? "Branch" : "Commit", value: row.target?.branch ?? row.target?.sha ?? "" },
    ],
    ...(word === undefined ? {} : { word }),
    state: stateOf(row.glance?.dot, PLATE_STATE[plate]),
    ...(age === undefined ? {} : { age }),
    verbs: prVerbs(row),
  }
}));

const toggleInput = (on: boolean | string) => ({ on })
const policyInput = (policy: boolean | string) => ({ policy })

/** Export this as `present` beside the view that owns this board shape. */
export const presentPullRequests: ContextPresenter = ({ draw }) => {
  const board = prsBoardOf(draw)
  if (board === null) return {}
  const rows = prRowsOf(draw) ?? []
  const policy = board.reviewPublication ?? "agent-choice"
  const options = [{ value: "agent-choice", label: "Agent decides" }, { value: "auto-post", label: "Auto post" }, { value: "approval-required", label: "Ask me" }]
  return {
    search: prSearchCatalog(prSearchRecords(board), board.repository),
    navigation: { label: "Pull requests", rows: rows.map((row) => ({ id: String(row.number), title: prName(row), state: row.state, target: { desk: String(row.number) } })) },
    /* The switches are the header's pills (ruling 14); the GitHub read's age
       is the subtitle's last clause, beside the refresh glyph (ruling 15):
       `get-theo-ai/monorepo · 18 open · read 2m ago`. */
    subtitle: [board.repository, `${prOpenCount(draw)} open`, ...(typeof board.readAge === "string" ? [`read ${board.readAge}`] : [])].join(" · "),
    menu: board.switches === undefined ? [] : [
      ...(["reviewing", "fixing"] as const).map((action) => ({ id: action, label: action === "reviewing" ? "Reviewing" : "Fixing", action, control: { value: board.switches![action], input: toggleInput } })),
      { id: "publication", label: "Post review", action: "review-publication", control: { value: policy, options, input: policyInput } },
      { id: "refresh", label: "Refresh", action: "refresh", input: {} },
    ],
  }
}

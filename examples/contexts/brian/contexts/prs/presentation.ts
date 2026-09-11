import type { ContextPresenter, LifeState } from "tend/kit"
import { prSearchCatalog, type PrSearchRecord } from "./pr-filters"

/** One line of the prs context's board (its view-model's PrsBoard, which
 *  the context publishes as its draw): every plate's rows carry the PR
 *  number and, bar a draft your-call, its title. */
type PrsBoardRow = { readonly pr: number; readonly title?: string; readonly head?: { readonly author: string }; readonly glance?: { readonly word: string; readonly dot?: "live" | "warn" | "bad" | null }; readonly url?: string; readonly project?: string | null; readonly target?: { readonly branch?: string; readonly sha?: string } }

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


export const prSearchRecords = (board: PrsBoardDraw): PrSearchRecord[] => ([
  [board.yourCall, "Needs you"], [board.reviewing, "Working"], [board.fixing, "Working"],
  [board.yours, "Yours"], [board.market, "Market"], [board.draftPrs, "Drafts"],
] as const).flatMap(([rows, status]) => (rows ?? []).map((row) => ({
  number: row.pr, title: row.title ?? "", author: row.head?.author ?? "", status, summary: row.glance?.word,
  fields: [{ label: "URL", value: row.url ?? "" }, { label: "Project", value: row.project ?? "No project" }, { label: row.target?.branch ? "Branch" : "Commit", value: row.target?.branch ?? row.target?.sha ?? "" }],
})));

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
    /* The switches left the subtitle for the page's status strip, where they
       are switches and their facts stand beside them (PR-04). */
    subtitle: [board.repository, `${prOpenCount(draw)} open`].join(" · "),
    menu: board.switches === undefined ? [] : [
      ...(["reviewing", "fixing"] as const).map((action) => ({ id: action, label: action === "reviewing" ? "Reviewing" : "Fixing", action, control: { value: board.switches![action], input: toggleInput } })),
      { id: "publication", label: "Post review", action: "review-publication", control: { value: policy, options, input: policyInput } },
      { id: "refresh", label: "Refresh", action: "refresh", input: {} },
    ],
  }
}

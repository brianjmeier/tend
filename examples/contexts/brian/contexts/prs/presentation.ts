// presentation.ts — the rows as the shell reads them: the sidebar, ⌘K, the subtitle. Imports view, page.

import type { ContextPresenter, ContextSearchVerb, LifeState } from "tend/kit"

import { DAYS_FROM_HOURS } from "./lib/text"
import { flatten, pageOf, PLATES } from "./page"
import { prSearchCatalog, type PrSearchRecord } from "./pr-filters"
import type { Mode, SwitchName } from "./memory"
import { GATE_LABEL, type Plate, type Press, type Row, type Tone } from "./view"

export const PLATE_LABEL: Readonly<Record<Plate, string>> = { needsYou: "Needs you", working: "Working", landed: "Landed", yours: "Yours", volunteers: "Volunteers", later: "Later", yourDrafts: "Your drafts", muted: "Muted" }

export type PrsDrawLike = { readonly rows: readonly Row[]; readonly repository: string; readonly readAge: number | null; readonly restingUntil?: number | null; readonly switches: { readonly fixing: Mode; readonly reviewing: Mode } }

const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && typeof (value as Row).number === "number" && typeof (value as Row).plate === "string"

/** Whether a context's draw is the prs draw. */
export const prsDrawOf = (draw: unknown): PrsDrawLike | null =>
  typeof draw === "object" && draw !== null && Array.isArray((draw as PrsDrawLike).rows) && (draw as PrsDrawLike).rows.every(isRow) ? (draw as PrsDrawLike) : null

export type PrRowFacts = { readonly number: number; readonly title: string; readonly state: LifeState }

/** The dot before a row: what needs him is amber, what works is green, what is broken is red, the rest — a landed row among them — hollow. */
export const stateOf = (row: Row): LifeState => {
  if (row.plate === "needsYou") return "needs"
  if (row.plate === "working" || row.press === "autoMerge") return "working"
  if (row.isMine && row.gates.some((gate) => gate.tone === "bad")) return "broken"
  return "resting"
}

/** '#id title'. */
export const prName = (row: PrRowFacts): string => `#${row.number} ${row.title}`

/** Every row on the page, in the page's order. */
export const rowsInOrder = (rows: readonly Row[]): Row[] => {
  const page = pageOf([...rows])
  return PLATES.flatMap((plate) => flatten(page[plate]))
}

const SIDEBAR_PLATES: ReadonlySet<Plate> = new Set(["needsYou", "working", "landed", "yours", "yourDrafts"])

/** The sidebar's PRs: Needs you, Working, Landed and Yours in the page's order — the market and Later stay on the page. */
export const prRowsOf = (draw: unknown): readonly PrRowFacts[] | null => {
  const drawn = prsDrawOf(draw)
  if (drawn === null) return null
  return rowsInOrder(drawn.rows)
    .filter((row) => SIDEBAR_PLATES.has(row.plate))
    .map((row) => ({ number: row.number, title: row.title, state: stateOf(row) }))
}

/** The row's state in one fact: `needs you` under Needs you, else the headline's first fact; nothing where the headline is empty. */
export const prStateWord = (row: Pick<Row, "plate" | "headline">): string | undefined => {
  if (row.plate === "needsYou") return "needs you"
  const fact = row.headline.split(" · ")[0]
  return fact === undefined || fact.length === 0 ? undefined : fact
}

const GATE_GLYPH: Readonly<Record<Tone, string>> = { bad: "✕", warn: "◐", ok: "✓", none: "○" }
/** The landing bar as text: `CI ✕ · Review ✓ · Rebase ✕ · Merge ○`. */
export const prLandingWord = (row: Pick<Row, "gates">): string => row.gates.map((gate) => `${GATE_LABEL[gate.id]} ${GATE_GLYPH[gate.tone]}`).join(" · ")

const prStackWord = (row: Row, rows: readonly Row[]): string | undefined => {
  if (row.parent !== null) return `lands after #${row.parent}`
  const above = rows.filter((candidate) => candidate.parent === row.number)
  return above.length === 0 ? undefined : `${above.map((candidate) => `#${candidate.number}`).join(", ")} on top`
}

/** How long a PR has waited, as rows print ages: minutes under an hour, hours to a day, days past it. */
export const prAge = (hours: number | null | undefined): string | undefined => {
  if (hours === null || hours === undefined || !(hours > 0)) return undefined
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`
  if (hours < DAYS_FROM_HOURS) return `${Math.round(hours)}h`
  return `${Math.max(1, Math.round(hours / 24))}d`
}

export const PRESS_LABEL: Readonly<Record<NonNullable<Press>, string>> = { fix: "Fix", review: "Review", answer: "Answer", post: "Post", push: "Push", autoMerge: "Auto merge", stop: "Stop", unmute: "Unmute" }

/** The press as ⌘K's verb, with the action and input it dispatches. Answer is no verb here — the action wants the words, which are typed on the desk, and the row's own target opens it. */
export const verbOf = (row: Pick<Row, "number" | "press">): ContextSearchVerb | null => {
  if (row.press === null || row.press === "answer") return null
  const action = row.press === "autoMerge" ? "auto-merge" : row.press
  const input = row.press === "autoMerge" ? { pr: row.number, on: true } : { pr: row.number }
  return { id: row.press, label: PRESS_LABEL[row.press], action, input }
}

/** ⌘K's records: the plate as the status facet, the row's word, the dot, the wait, the press as a verb, and the fact card's Next · Landing · Stack. */
export const prSearchRecords = (rows: readonly Row[]): PrSearchRecord[] =>
  rowsInOrder(rows).map((row) => {
    const word = prStateWord(row)
    const age = prAge(row.waitingHours)
    const stack = prStackWord(row, rows)
    const verb = verbOf(row)
    return {
      number: row.number, title: row.title, author: row.author, status: PLATE_LABEL[row.plate], summary: row.headline,
      fields: [
        ...(row.next === null ? [] : [{ label: "Next", value: row.next }, { label: "Landing", value: prLandingWord(row) }]),
        ...(stack === undefined ? [] : [{ label: "Stack", value: stack }]),
        { label: "URL", value: row.url }, { label: "Branch", value: row.branch },
      ],
      ...(word === undefined ? {} : { word }),
      state: stateOf(row),
      ...(age === undefined ? {} : { age }),
      verbs: verb === null ? [] : [verb],
    }
  })

/** How old the GitHub read is, as the subtitle and the Refresh tooltip say it. */
export const readAgeWord = (ms: number): string => {
  const minutes = Math.round(ms / 60_000)
  return minutes < 1 ? "just now" : `${minutes}m ago`
}

// The clock is UTC and says so: the daemon that reads GitHub keeps UTC while Brian's laptop is hours behind it.
const clockWord = (moment: number): string => {
  const when = new Date(moment)
  return `${String(when.getUTCHours()).padStart(2, "0")}:${String(when.getUTCMinutes()).padStart(2, "0")} UTC`
}

/** The read's standing, as the subtitle's last clause: its age, and while GitHub's hourly budget is spent, when the next read comes. */
export const readWord = (drawn: Pick<PrsDrawLike, "readAge" | "restingUntil">, now: number): string[] => {
  const resting = drawn.restingUntil ?? null
  const age = drawn.readAge === null ? [] : [`read ${readAgeWord(drawn.readAge)}`]
  return resting === null || resting <= now ? age : [...age, `GitHub budget spent · next read ${clockWord(resting)}`]
}

export const MODES: readonly { readonly value: Mode; readonly label: string }[] = [{ value: "off", label: "off" }, { value: "on", label: "on" }]
export const SWITCH_LABEL: Readonly<Record<SwitchName, string>> = { reviewing: "Reviewing", fixing: "Fixing" }
const modeInput = (mode: boolean | string) => ({ mode })

export const presentPullRequests: ContextPresenter = ({ draw }) => {
  const drawn = prsDrawOf(draw)
  if (drawn === null) return {}
  const rows = prRowsOf(draw) ?? []
  return {
    search: prSearchCatalog(prSearchRecords(drawn.rows), drawn.repository),
    navigation: { label: "Pull requests", rows: rows.map((row) => ({ id: String(row.number), title: prName(row), state: row.state, target: { desk: String(row.number) } })) },
    subtitle: [drawn.repository, `${drawn.rows.length} open`, ...readWord(drawn, Date.now())].join(" · "),
    menu: [
      ...(["reviewing", "fixing"] as const).map((action) => ({ id: action, label: SWITCH_LABEL[action], action, control: { value: drawn.switches[action], options: MODES, input: modeInput } })),
      { id: "refresh", label: "Refresh", action: "refresh", input: {} },
    ],
  }
}

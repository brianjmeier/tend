
import type { StationPresenter, StationSearchVerb, LifeState } from "tend/kit"

import { navigationOf, type NavigationRow, type NavigationRowSeed, type Project } from "./lib/inbox"
import { clockOf, DAYS_FROM_HOURS } from "./lib/text"
import { attentionOf, pageOf, rowsOfPage, type Node } from "./page"
import { prFilterKey, prSearchCatalog, type PrSearchRecord } from "./pr-filters"
import type { Mode, SwitchName } from "./memory"
import { GATE_LABEL, type Plate, type PrReading, type Press, type Row, type Tone } from "./view"

export const PLATE_WORD: Readonly<Record<Plate, string>> = { needsYou: "Needs you", working: "Working", landed: "Landed", yours: "Yours", volunteers: "Volunteers", later: "Later", yourDrafts: "Your drafts", muted: "Muted" }

const SAID_BY_TIER: ReadonlySet<Plate> = new Set(["needsYou", "working"])
export const plateFactOf = (row: Pick<Row, "plate">): string | null => (SAID_BY_TIER.has(row.plate) ? null : PLATE_WORD[row.plate].toLowerCase())

export type PrsDrawLike = { readonly rows: readonly Row[]; readonly projects: readonly Project[]; readonly readings: Readonly<Record<number, PrReading>>; readonly repository: string; readonly readAge: number | null; readonly restingUntil?: number | null; readonly switches: { readonly fixing: Mode; readonly reviewing: Mode } }

const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && typeof (value as Row).number === "number" && typeof (value as Row).plate === "string"

export const prsDrawOf = (draw: unknown): PrsDrawLike | null =>
  typeof draw === "object" && draw !== null && Array.isArray((draw as PrsDrawLike).rows) && (draw as PrsDrawLike).rows.every(isRow) ? (draw as PrsDrawLike) : null

export const stateOf = (row: Row): LifeState => {
  const attention = attentionOf(row)
  if (attention === "needs") return "needs"
  if (attention === "running") return "working"
  if (row.isMine && row.gates.some((gate) => gate.tone === "bad")) return "broken"
  return "resting"
}

export const prName = (row: Pick<Row, "number" | "title">): string => `#${row.number} ${row.title}`

export const rowsInOrder = (rows: readonly Row[], projects?: readonly Project[]): Row[] => rowsOfPage(pageOf([...rows], projects))

const seedOf = (row: Row): NavigationRowSeed => ({ id: String(row.number), title: prName(row), target: { desk: String(row.number) } })

/** A stack's members that need Brian or run, each under its nearest shown base. */
const stackRowsOf = (node: Node, parent: string): NavigationRow[] =>
  node.children.flatMap((child) => {
    if (attentionOf(child.row) === "idle") return stackRowsOf(child, parent)
    const seed = seedOf(child.row)
    return [{ ...seed, state: stateOf(child.row), parent }, ...stackRowsOf(child, seed.id)]
  })

/** The sidebar: what needs Brian or runs, under its project when two share
 *  one; the rest waits on the page and in ⌘K. */
export const prNavigationOf = (draw: unknown): readonly NavigationRow[] | null => {
  const drawn = prsDrawOf(draw)
  if (drawn === null) return null
  const page = pageOf([...drawn.rows], drawn.projects)
  const stacks = new Map(page.flat.map(({ item }) => [String(item.row.number), item]))
  return navigationOf(page, ({ item }) => seedOf(item.row), (project) => ({ desk: prFilterKey({ authors: [], statuses: [], projects: [project.name] }) }))
    .flatMap((row) => {
      const stack = stacks.get(row.id)
      return stack === undefined ? [row] : [row, ...stackRowsOf(stack, row.id)]
    })
}

export const prStateWord = (row: Pick<Row, "plate" | "headline">): string | undefined => {
  if (row.plate === "needsYou") return "needs you"
  const fact = row.headline.split(" · ")[0]
  return fact === undefined || fact.length === 0 ? undefined : fact
}

const GATE_GLYPH: Readonly<Record<Tone, string>> = { bad: "✕", warn: "◐", ok: "✓", none: "○" }
export const prLandingWord = (row: Pick<Row, "gates">): string => row.gates.map((gate) => `${GATE_LABEL[gate.id]} ${GATE_GLYPH[gate.tone]}`).join(" · ")

const prStackWord = (row: Row, rows: readonly Row[]): string | undefined => {
  if (row.parent !== null) return `lands after #${row.parent}`
  const above = rows.filter((candidate) => candidate.parent === row.number)
  return above.length === 0 ? undefined : `${above.map((candidate) => `#${candidate.number}`).join(", ")} on top`
}

export const prAge = (hours: number | null | undefined): string | undefined => {
  if (hours === null || hours === undefined || !(hours > 0)) return undefined
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`
  if (hours < DAYS_FROM_HOURS) return `${Math.round(hours)}h`
  return `${Math.max(1, Math.round(hours / 24))}d`
}

export const PRESS_LABEL: Readonly<Record<NonNullable<Press>, string>> = { fix: "Fix", review: "Review", answer: "Answer", post: "Post", push: "Push", autoMerge: "Auto merge", stop: "Stop", unmute: "Unmute" }

export const verbOf = (row: Pick<Row, "number" | "press">): StationSearchVerb | null => {
  if (row.press === null || row.press === "answer") return null
  const action = row.press === "autoMerge" ? "auto-merge" : row.press
  const input = row.press === "autoMerge" ? { pr: row.number, on: true } : { pr: row.number }
  return { id: row.press, label: PRESS_LABEL[row.press], action, input }
}

export const prSearchRecords = (rows: readonly Row[], projects?: readonly Project[]): PrSearchRecord[] =>
  rowsInOrder(rows, projects).map((row) => {
    const word = prStateWord(row)
    const age = prAge(row.waitingHours)
    const stack = prStackWord(row, rows)
    const verb = verbOf(row)
    return {
      number: row.number, title: row.title, author: row.author, status: PLATE_WORD[row.plate], summary: row.headline,
      ...(row.project === null ? {} : { project: row.project.name }),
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

export const readAgeWord = (ms: number): string => {
  const minutes = Math.round(ms / 60_000)
  return minutes < 1 ? "just now" : `${minutes}m ago`
}

export const readWord = (drawn: Pick<PrsDrawLike, "readAge" | "restingUntil">, now: number): string[] => {
  const resting = drawn.restingUntil ?? null
  const age = drawn.readAge === null ? [] : [`read ${readAgeWord(drawn.readAge)}`]
  return resting === null || resting <= now ? age : [...age, `GitHub budget spent · next read ${clockOf(resting)}`]
}

export const MODES: readonly { readonly value: Mode; readonly label: string }[] = [{ value: "off", label: "off" }, { value: "on", label: "on" }]
export const SWITCH_LABEL: Readonly<Record<SwitchName, string>> = { reviewing: "Reviewing", fixing: "Fixing" }
const modeInput = (mode: boolean | string) => ({ mode })

export const presentPullRequests: StationPresenter = ({ draw, now }) => {
  const drawn = prsDrawOf(draw)
  if (drawn === null) return {}
  return {
    search: prSearchCatalog(prSearchRecords(drawn.rows, drawn.projects), drawn.repository),
    navigation: { label: "Pull requests", rows: prNavigationOf(draw) ?? [] },
    subtitle: [drawn.repository, `${drawn.rows.length} open`, ...readWord(drawn, now)].join(" · "),
    menu: [
      ...(["reviewing", "fixing"] as const).map((action) => ({ id: action, label: SWITCH_LABEL[action], action, control: { value: drawn.switches[action], options: MODES, input: modeInput } })),
      { id: "refresh", label: "Refresh", action: "refresh", input: {} },
    ],
  }
}

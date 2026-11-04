
import type { StationPresenter, StationSearchVerb } from "tend/kit"

import { navigationOf, type NavigationRow, type NavigationRowSeed } from "../inbox"
import { projectDeskTarget, type Project } from "../projects"
import { clockOf, DAYS_FROM_HOURS } from "../text"
import { attentionOf, pageOf, rowsOfPage, type Node } from "./page"
import { prSearchCatalog, type PrSearchRecord } from "./pr-filters"
import type { Mode, SwitchName } from "./memory"
import { GATE_LABEL, leadOf, PLATE, type Plate } from "./view-presentation"
import type { PrReading, Row, Tone } from "./view"

const SAID_BY_TIER: ReadonlySet<Plate> = new Set(["ready", "needsYou", "working"])
export const plateFactOf = (row: Pick<Row, "plate">): string | null => (SAID_BY_TIER.has(row.plate) ? null : PLATE[row.plate].label.toLowerCase())

export type PrsDrawLike = { readonly rows: readonly Row[]; readonly projects: readonly Project[]; readonly readings: Readonly<Record<number, PrReading>>; readonly repository: string; readonly readAge: number | null; readonly restingUntil?: number | null; readonly switch: { readonly name: "fixing" | "reviewing"; readonly mode: Mode }; readonly lead: { readonly ref: string; readonly name: string }; readonly offersReviewerRule: boolean; readonly backlog: string }

const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && typeof (value as Row).number === "number" && typeof (value as Row).plate === "string" && Array.isArray((value as Row).why)

export const prsDrawOf = (draw: unknown): PrsDrawLike | null =>
  typeof draw === "object" && draw !== null && Array.isArray((draw as PrsDrawLike).rows) && (draw as PrsDrawLike).rows.every(isRow) ? (draw as PrsDrawLike) : null

export const prName = (row: Pick<Row, "number" | "title">): string => `#${row.number} ${row.title}`

export const rowsInOrder = (rows: readonly Row[], projects?: readonly Project[]): Row[] => rowsOfPage(pageOf([...rows], projects))

const seedOf = (row: Row): NavigationRowSeed => ({ id: String(row.number), title: prName(row), target: { desk: String(row.number) } })

/** A stack's members that need Brian or run, each under its nearest shown base. */
const stackRowsOf = (node: Node, parent: string): NavigationRow[] =>
  node.children.flatMap((child) => {
    if (attentionOf(child.row) === "idle") return stackRowsOf(child, parent)
    const seed = seedOf(child.row)
    return [{ ...seed, state: child.row.state, parent }, ...stackRowsOf(child, seed.id)]
  })

/** The sidebar: what needs Brian or runs, under its project when two share
 *  one, whose row opens Backlog's desk for it; the rest waits on the page
 *  and in ⌘K. */
export const prNavigationOf = (draw: unknown): readonly NavigationRow[] | null => {
  const drawn = prsDrawOf(draw)
  if (drawn === null) return null
  const page = pageOf([...drawn.rows], drawn.projects)
  const stacks = new Map(page.flat.map(({ item }) => [String(item.row.number), item]))
  return navigationOf(page, ({ item }) => seedOf(item.row), (project) => projectDeskTarget(project, drawn.backlog))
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

const verbOf = (row: Pick<Row, "number" | "press">): StationSearchVerb | null => {
  const verb = leadOf(row)
  return verb === null ? null : { id: verb.id, label: verb.label, action: verb.action, input: verb.input }
}

export const prSearchRecords = (rows: readonly Row[], projects?: readonly Project[]): PrSearchRecord[] =>
  rowsInOrder(rows, projects).map((row) => {
    const word = prStateWord(row)
    const age = prAge(row.waitingHours)
    const stack = prStackWord(row, rows)
    const verb = verbOf(row)
    return {
      number: row.number, title: row.title, author: row.author, status: row.plateLabel, summary: row.headline,
      ...(row.project === null ? {} : { project: row.project.name }),
      fields: [
        ...(row.next === null ? [] : [{ label: "Next", value: row.next }, { label: "Landing", value: prLandingWord(row) }]),
        ...(stack === undefined ? [] : [{ label: "Stack", value: stack }]),
        { label: "URL", value: row.url }, { label: "Branch", value: row.branch },
      ],
      ...(word === undefined ? {} : { word }),
      state: row.state,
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
  return resting === null || resting <= now ? age : [...age, `read paused · next read ${clockOf(resting)}`]
}

export const MODES: readonly { readonly value: Mode; readonly label: string }[] = [{ value: "off", label: "off" }, { value: "on", label: "on" }]
export const REVIEWER_RULE_OPENS = "reviewer-rule"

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
      { id: drawn.switch.name, label: SWITCH_LABEL[drawn.switch.name], action: drawn.switch.name, control: { value: drawn.switch.mode, options: MODES, input: modeInput } },
      ...(drawn.offersReviewerRule ? [{ id: REVIEWER_RULE_OPENS, label: "Set reviewer rule…", opens: REVIEWER_RULE_OPENS }] : []),
      { id: "refresh", label: "Refresh", action: "refresh", input: {} },
    ],
  }
}

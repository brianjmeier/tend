import { describe, expect, test } from "bun:test"

import {
  EMPTY_FILTER,
  EMPTY_STORED_FILTER,
  filterCommandCenter,
  filterWords,
  isDefaultFilter,
  matchFilter,
  type Filter,
  type FilterAdapter,
  type StoredFilter,
} from "./filters"
import type { CommandCenterItem, CommandCenterMode } from "./view"

type Pr = { readonly number: number; readonly title: string; readonly author: string; readonly status: string; readonly project?: string; readonly details?: readonly string[] }

const prs: FilterAdapter<Pr> = {
  title: "Pull requests",
  placeholder: "Search pull requests…",
  facets: [
    { id: "author", label: "Author", icon: "users", multi: true, any: "Anyone" },
    { id: "status", label: "Status", icon: "list", multi: true, any: "Any" },
    { id: "project", label: "Project", icon: "package", multi: false, any: "Any" },
  ],
  choices: (facet) => ({
    author: [{ value: "alan", title: "@alan" }, { value: "REDDITARUN", title: "@REDDITARUN" }],
    status: [{ value: "Review", title: "Review" }, { value: "Fixing", title: "Fixing" }],
    project: [{ value: "Worker namer", title: "Worker namer" }, { value: "Inbox", title: "Inbox" }],
  } as Record<string, { value: string; title: string }[]>)[facet]!,
  word: (facet, value) => (facet === "author" ? `@${value}` : value),
  options: [{ id: "sort", label: "Sort", icon: "list", choices: [{ value: "oldest", title: "Oldest first" }, { value: "newest", title: "Newest first" }], initial: "oldest" }],
  clauses: "many",
  matching: {
    kind: "items",
    values: (item, facet) => (facet === "author" ? [item.author] : facet === "status" ? [item.status] : item.project === undefined ? [] : [item.project]),
    text: (item) => [String(item.number), item.title, item.author, item.status, ...(item.project === undefined ? [] : [item.project]), ...(item.details ?? [])],
  },
}

const records: readonly Pr[] = [
  { number: 3394, title: "feat(review-bot): summarize threads", author: "alan", status: "Review", details: ["feat/review-bot"] },
  { number: 3401, title: "fix(inbox): quiet the badge", author: "REDDITARUN", status: "Fixing", project: "Inbox" },
  { number: 3402, title: "chore: bump deps", author: "alan", status: "Review", project: "Worker namer" },
]

const filterOf = (clauses: Filter["clauses"], text = ""): Filter => ({ clauses, text, options: {} })
const kept = (filter: Filter): number[] => records.filter((row) => matchFilter(prs, filter, row)).map((row) => row.number)

describe("one matcher for every page", () => {
  const cases: ReadonlyArray<{ readonly name: string; readonly filter: Filter; readonly kept: readonly number[] }> = [
    { name: "an empty filter shows everything", filter: EMPTY_FILTER, kept: [3394, 3401, 3402] },
    { name: "a clause with every facet empty shows everything", filter: filterOf([{ author: [], status: [] }]), kept: [3394, 3401, 3402] },
    { name: "a multi-value facet keeps either value", filter: filterOf([{ author: ["alan", "REDDITARUN"] }]), kept: [3394, 3401, 3402] },
    { name: "an author matches whatever its case or @", filter: filterOf([{ author: ["@redditarun"] }]), kept: [3401] },
    { name: "facets within a clause all hold (AND)", filter: filterOf([{ author: ["alan"], project: ["Worker namer"] }]), kept: [3402] },
    { name: "either clause holds (OR)", filter: filterOf([{ status: ["Fixing"] }, { project: ["Worker namer"] }]), kept: [3401, 3402] },
    { name: "an item with no project never matches a project", filter: filterOf([{ project: ["Inbox", "Worker namer"] }]), kept: [3401, 3402] },
    { name: "the text query searches every detail", filter: filterOf([], "review-bot"), kept: [3394] },
    { name: "every term of the text query holds", filter: filterOf([], "alan bump"), kept: [3402] },
    { name: "a PR number is text", filter: filterOf([], "3401"), kept: [3401] },
    { name: "text narrows within the facets", filter: filterOf([{ author: ["alan"] }], "inbox"), kept: [] },
  ]
  for (const each of cases) test(each.name, () => expect(kept(each.filter)).toEqual([...each.kept]))

  test("a page that filters through its own query is never matched item by item", () => {
    expect(() => matchFilter({ ...prs, matching: { kind: "query" } }, EMPTY_FILTER, records[0]!)).toThrow("filters through its query")
  })
})

const rowsOf = (mode: CommandCenterMode, query = ""): CommandCenterItem[] => mode.search(query).flatMap((section) => section.rows)
const pick = (mode: CommandCenterMode, title: string, query = ""): CommandCenterMode | void => {
  const row = rowsOf(mode, query).find((candidate) => candidate.title === title)
  if (row === undefined) throw new Error(`No row "${title}" in ${rowsOf(mode, query).map((candidate) => candidate.title).join(", ")}`)
  return row.onSelect()
}

const held = (start: StoredFilter = EMPTY_STORED_FILTER) => {
  const state = { stored: start }
  const mode = () => filterCommandCenter(prs, state.stored, (next) => { state.stored = next })
  return { state, mode }
}

describe("one command-center mode for every page", () => {
  test("its main mode lists each facet under Filters, its options under View, and Clear, Save and Reset", () => {
    const { mode } = held()
    expect(mode().search("").map((section) => section.label)).toEqual(["Filters", "View", "Filter settings"])
    expect(rowsOf(mode()).map((row) => `${row.title}: ${row.subtitle}`)).toEqual([
      "Author: Anyone", "Status: Any", "Project: Any", "Add an “or” clause: Show what matches either",
      "Sort: Oldest first",
      "Clear filters: Nothing to clear", "Save as default: This is the default", "Reset filters: Back to the saved default",
    ])
  })

  test("a multi-value facet toggles and stays open; a single one sets and goes back", () => {
    const { state, mode } = held()
    const authors = pick(mode(), "Author") as CommandCenterMode
    const after = pick(authors, "@alan") as CommandCenterMode
    expect(after.title).toBe("Filter by author")
    pick(after, "@REDDITARUN")
    expect(state.stored.current.clauses).toEqual([{ author: ["alan", "REDDITARUN"] }])
    const projects = pick(mode(), "Project") as CommandCenterMode
    expect((pick(projects, "Inbox") as CommandCenterMode).title).toBe("Pull requests")
    expect(state.stored.current.clauses).toEqual([{ author: ["alan", "REDDITARUN"], project: ["Inbox"] }])
    pick(pick(mode(), "Project") as CommandCenterMode, "Any")
    expect(state.stored.current.clauses).toEqual([{ author: ["alan", "REDDITARUN"], project: [] }])
  })

  test("typing a facet's name lists its values at once, and typing a value offers it to toggle", () => {
    const { state, mode } = held()
    expect(rowsOf(mode(), "status").map((row) => row.title)).toContain("Fixing")
    pick(mode(), "Inbox", "inbo")
    expect(state.stored.current.clauses).toEqual([{ project: ["Inbox"] }])
  })

  test("typed words become the text query, and Clear search drops it", () => {
    const { state, mode } = held()
    expect(pick(mode(), "Filter by “bump deps”", "bump deps")).toBeUndefined()
    expect(state.stored.current.text).toBe("bump deps")
    pick(mode(), "Clear search")
    expect(state.stored.current.text).toBe("")
  })

  test("an “or” clause is a second clause with its own facets", () => {
    const { state, mode } = held()
    pick(pick(mode(), "Status") as CommandCenterMode, "Fixing")
    pick(mode(), "Add an “or” clause")
    expect(mode().search("").map((section) => section.label)).toEqual(["Filters", "or", "View", "Filter settings"])
    const second = mode().search("")[1]!.rows.find((row) => row.title === "Project")!.onSelect() as CommandCenterMode
    pick(second, "Worker namer")
    expect(state.stored.current.clauses).toEqual([{ status: ["Fixing"] }, { project: ["Worker namer"] }])
    expect(filterWords(prs, state.stored.current)).toEqual([{ clause: 0, text: "Status · Fixing" }, { clause: 1, text: "Project · Worker namer" }])
  })

  test("a declared option rides in the same filter", () => {
    const { state, mode } = held()
    pick(pick(mode(), "Sort") as CommandCenterMode, "Newest first")
    expect(state.stored.current.options).toEqual({ sort: "newest" })
    expect(filterWords(prs, state.stored.current)).toEqual([{ clause: -1, text: "Sort · Newest first" }])
  })

  test("Save as default keeps this filter; Reset brings it back after an edit; Clear empties it", () => {
    const { state, mode } = held()
    pick(pick(mode(), "Status") as CommandCenterMode, "Review")
    pick(mode(), "Save as default")
    expect(isDefaultFilter(prs, state.stored)).toBe(true)
    pick(mode(), "Clear filters")
    expect(state.stored.current).toEqual(EMPTY_FILTER)
    expect(isDefaultFilter(prs, state.stored)).toBe(false)
    pick(mode(), "Reset filters")
    expect(state.stored.current.clauses).toEqual([{ status: ["Review"] }])
  })
})

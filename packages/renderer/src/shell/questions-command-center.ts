import type { CommandCenterItem, CommandCenterMode } from "../../../kit/src/index"
import type { AskSession, AskSort } from "./use-open-asks"

export type QuestionsView = { readonly session: string | null; readonly sort: AskSort; readonly grouped: boolean }

export const UNFILTERED: QuestionsView = { session: null, sort: "oldest", grouped: false }

export const SORTS: ReadonlyArray<{ readonly value: AskSort; readonly label: string }> = [
  { value: "oldest", label: "Oldest first" },
  { value: "newest", label: "Newest first" },
  { value: "waiting", label: "Waiting first" },
  { value: "session", label: "By session" },
]

const sortLabelOf = (sort: AskSort): string => SORTS.find((held) => held.value === sort)!.label

const placeOf = (session: AskSession): string => `${session.stationTitle} · ${session.machineName}`

const chosenOf = (view: QuestionsView, sessions: readonly AskSession[]): AskSession | undefined => sessions.find((held) => held.sessionId === view.session)

const isUnfiltered = (view: QuestionsView, sessions: readonly AskSession[]): boolean =>
  chosenOf(view, sessions) === undefined && view.sort === UNFILTERED.sort && view.grouped === UNFILTERED.grouped

export const filterLineOf = (view: QuestionsView, sessions: readonly AskSession[]): string => {
  const chosen = chosenOf(view, sessions)
  const who = chosen === undefined ? "all sessions" : `${chosen.sessionName} (${chosen.machineName})`
  return ["Showing " + who, sortLabelOf(view.sort).toLowerCase(), ...(view.grouped ? ["grouped by session"] : [])].join(" · ")
}

const matches = (row: CommandCenterItem, query: string): boolean => {
  const text = `${row.title} ${row.subtitle ?? ""}`.toLowerCase()
  return query.trim().toLowerCase().split(/\s+/).every((term) => text.includes(term))
}

export function questionsCommandCenter({ sessions, view, onView }: {
  readonly sessions: readonly AskSession[]
  readonly view: QuestionsView
  readonly onView: (view: QuestionsView) => void
}): CommandCenterMode {
  const chosen = chosenOf(view, sessions)
  const choose = (next: QuestionsView): CommandCenterMode => {
    onView(next)
    return questionsCommandCenter({ sessions, view: next, onView })
  }
  const back: CommandCenterItem = { id: "filters:back", title: "Back to filters", subtitle: "Choices apply immediately", icon: "chevron_l", onSelect: () => questionsCommandCenter({ sessions, view, onView }) }
  const submode = (title: string, placeholder: string, label: string, rows: readonly CommandCenterItem[]): CommandCenterMode => ({
    title,
    placeholder,
    search: (query) => [{ label: "Navigation", rows: [back] }, { label, rows: rows.filter((row) => matches(row, query)) }],
  })
  const sessionMode = (): CommandCenterMode =>
    submode("Filter by session", "Session…", "Sessions", [
      { id: "session:all", title: "All sessions", icon: "inbox", checked: chosen === undefined, onSelect: () => choose({ ...view, session: null }) },
      ...sessions.map((session) => ({
        id: `session:${session.sessionId}`,
        title: session.sessionName,
        subtitle: placeOf(session),
        icon: "inbox" as const,
        checked: chosen?.sessionId === session.sessionId,
        onSelect: () => choose({ ...view, session: session.sessionId }),
      })),
    ])
  const sortMode = (): CommandCenterMode =>
    submode("Sort", "Sort…", "Sort", SORTS.map((sort) => ({ id: `sort:${sort.value}`, title: sort.label, icon: "list" as const, checked: view.sort === sort.value, onSelect: () => choose({ ...view, sort: sort.value }) })))
  const filterRows: CommandCenterItem[] = [
    { id: "filter:session", title: "Filter by session", subtitle: chosen === undefined ? "All sessions" : `${chosen.sessionName} · ${placeOf(chosen)}`, icon: "users", onSelect: sessionMode },
    { id: "filter:sort", title: "Sort", subtitle: sortLabelOf(view.sort), icon: "list", onSelect: sortMode },
    view.grouped
      ? { id: "filter:ungroup", title: "Ungroup", subtitle: "Grouped by session", icon: "list", onSelect: () => choose({ ...view, grouped: false }) }
      : { id: "filter:group", title: "Group by session", subtitle: "One list", icon: "list", onSelect: () => choose({ ...view, grouped: true }) },
  ]
  const unfiltered = isUnfiltered(view, sessions)
  const pageRows: CommandCenterItem[] = [
    { id: "filters:clear", title: "Clear filters", subtitle: unfiltered ? "Nothing to clear" : "All sessions, oldest first, one list", icon: "x", disabled: unfiltered, onSelect: () => choose(UNFILTERED) },
  ]
  return {
    title: "Questions",
    placeholder: "Filter · sort · group…",
    search: (query) => [
      { label: "Filters", rows: filterRows.filter((row) => matches(row, query)) },
      { label: "Page", rows: pageRows.filter((row) => matches(row, query)) },
    ],
  }
}

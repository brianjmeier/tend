import type { Filter, FilterAdapter } from "../../../kit/src/index"
import type { AskSession, AskSort, OpenAskRow } from "./use-open-asks"

const SORTS: ReadonlyArray<{ readonly value: AskSort; readonly title: string }> = [
  { value: "oldest", title: "Oldest first" },
  { value: "newest", title: "Newest first" },
  { value: "waiting", title: "Waiting first" },
  { value: "session", title: "By session" },
]

const placeOf = (session: AskSession): string => `${session.stationTitle} · ${session.machineName}`

export const questionsFilter = (sessions: readonly AskSession[]): FilterAdapter<OpenAskRow> => ({
  title: "Questions",
  placeholder: "Filter · sort · group…",
  facets: [{ id: "session", label: "Session", icon: "users", multi: false, any: "All sessions" }],
  choices: () => sessions.map((session) => ({ value: session.sessionId, title: session.sessionName, subtitle: placeOf(session) })),
  word: (_facet, value) => {
    const session = sessions.find((held) => held.sessionId === value)
    return session === undefined ? "a session no longer asking" : `${session.sessionName} (${session.machineName})`
  },
  options: [
    { id: "sort", label: "Sort", icon: "list", choices: SORTS, initial: "oldest" },
    { id: "group", label: "Group", icon: "list", choices: [{ value: "none", title: "One list" }, { value: "session", title: "By session" }], initial: "none" },
  ],
  clauses: "one",
  matching: { kind: "items", values: (row, facet) => (facet === "session" ? [row.sessionId] : []), text: null },
})

export const askingSessionsOnly = (filter: Filter, sessions: readonly AskSession[]): Filter => ({
  ...filter,
  clauses: filter.clauses.map((clause) => ({ ...clause, session: (clause.session ?? []).filter((id) => sessions.some((session) => session.sessionId === id)) })),
})

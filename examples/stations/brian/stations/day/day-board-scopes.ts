/** The authored marker for Day's one standing assistant. */
export const ASSISTANT_REF_KIND = "day-assistant"

export type DayBoardSession = { readonly id: string; readonly refs?: readonly { readonly kind: string }[] | null }

export const DAY_BOARD_OPERATIONS = [
  "board.patch",
  "board.read",
  "board.comments.list",
  "board.comments.reply",
  "board.comments.resolve",
] as const

/** Forks can lose refs and lineage; a display name never grants authority. */
export const isDayBoardSession = (session: DayBoardSession): boolean =>
  session.refs == null || session.refs.length === 0 || session.refs.some((ref) => ref.kind === ASSISTANT_REF_KIND)

/** Board-only grant for Day's assistant/ref-less conversations. */
export const dayBoardScopesOf = (session: DayBoardSession, dayId: string): { resources: string[]; operations: string[] }[] =>
  isDayBoardSession(session) ? [
    { operations: [...DAY_BOARD_OPERATIONS], resources: ["@tool", session.id, dayId] },
    { operations: [`actions.${dayId}.boardPlace`], resources: ["@action"] },
  ] : []

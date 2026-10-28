import type { BoardComment } from "../../../boards/src/board-comments"

export type DraftCounts = { readonly answers: number; readonly comments: number }

export const draftCountsOf = (drafts: readonly BoardComment[]): DraftCounts => {
  const answers = drafts.filter((draft) => draft.answer !== undefined).length
  return { answers, comments: drafts.length - answers }
}

const counted = (count: number, one: string): string => `${count} ${one}${count === 1 ? "" : "s"}`

export const toSendWords = (counts: DraftCounts): string => {
  const parts = [
    ...(counts.answers === 0 ? [] : [counted(counts.answers, "answer")]),
    ...(counts.comments === 0 ? [] : [counted(counts.comments, "comment")]),
  ]
  return parts.length === 0 ? "Nothing to send" : `${parts.join(" · ")} to send`
}

export const sentWords = (sent: number, commentsTo: string | undefined, answering: boolean): string => {
  if (commentsTo === undefined) return `Sent ${sent}`
  return answering ? `Sent ${sent}, comments to ${commentsTo}` : `Sent ${sent} to ${commentsTo}`
}

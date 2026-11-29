import { useState } from "react"

import type { CommentAbout, TendyId } from "../../../../packages/protocol/src/index"
import { useOffered } from "../kit/offered"
import { useCanvasSeat } from "../descriptions/selection"
import type { Draft } from "./book"
import { useCommenting } from "./context"
import { Composer, DraftShown, holdsSendLine, SendLine } from "./composer"
import { ResolvedFold, ThreadShown } from "./thread"

const sameAbout = (one: CommentAbout, other: CommentAbout): boolean => JSON.stringify(one) === JSON.stringify(other)

export function CardComments({ tendy, about, name, writing, onClose }: { readonly tendy: TendyId; readonly about: CommentAbout; readonly name: string; readonly writing: boolean; readonly onClose: () => void }) {
  const { drafting, threads } = useCommenting()
  const comments = useOffered().commentPages
  const seat = useCanvasSeat()
  const [editing, setEditing] = useState<Draft | null>(null)
  if (!comments || about.kind === "page") return null
  const mine = threads.filter((thread) => thread.tendy === tendy && sameAbout(thread.about, about))
  const open = mine.filter((thread) => thread.resolved === null)
  const drafts = drafting.book.drafts.filter((draft) => draft.tendy === tendy && sameAbout(draft.about, about))
  const composing = writing || editing !== null
  if (mine.length + drafts.length === 0 && !composing) return null
  const unsentKey = JSON.stringify([tendy, about])
  const close = (): void => {
    setEditing(null)
    onClose()
  }
  return (
    <div data-card-comments="" className="flex min-w-0 flex-col gap-2">
      {open.map((thread) => (
        <ThreadShown key={thread.id} thread={thread} named={null} changed={null} />
      ))}
      {drafts.map((draft) => (
        <DraftShown key={draft.id} draft={draft} named={null} onEdit={() => setEditing(draft)} />
      ))}
      {composing ? (
        <Composer
          key={editing?.id ?? unsentKey}
          heading={`On ${name}`}
          spot={unsentKey}
          editing={editing}
          unsent={drafting.book.unsent.get(unsentKey) ?? ""}
          onKeep={(words) => drafting.keepUnsent(unsentKey, words)}
          onCommit={(words) => {
            if (editing === null) {
              drafting.add(tendy, about, words)
              drafting.keepUnsent(unsentKey, "")
            }
            if (editing !== null) drafting.reword(editing.id, words)
            close()
          }}
          onClose={close}
        />
      ) : null}
      <ResolvedFold threads={mine.filter((thread) => thread.resolved !== null)} />
      {seat === null && holdsSendLine(drafting.book.drafts, tendy, (one) => sameAbout(one, about)) ? <SendLine tendy={tendy} /> : null}
    </div>
  )
}

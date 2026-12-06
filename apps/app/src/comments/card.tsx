import { useEffect, useRef, useState, type ReactNode } from "react"

import { sameCard, WHOLE, type CardAbout, type CommentAbout, type TendyId } from "../../../../packages/protocol/src/index"
import { useOffered } from "../kit/offered"
import type { CardSeat } from "../descriptions/card"
import { useCanvasSeat } from "../descriptions/selection"
import type { Draft } from "./book"
import { useCommenting } from "./context"
import { Composer, DraftShown, holdsSendLine, SendLine } from "./composer"
import { Dotted, marksOf, THREAD_ROOM_PX, useCommented } from "./dots"
import { onLine, ResolvedFold, ThreadShown } from "./thread"

export function CardComments({ tendy, of, name, writing, card, onClose }: { readonly tendy: TendyId; readonly of: CardAbout; readonly name: string; readonly writing: boolean; readonly card: CardSeat; readonly onClose: () => void }) {
  const { drafting, threads } = useCommenting()
  const comments = useOffered().commentPages
  const seat = useCanvasSeat()
  const [editing, setEditing] = useState<Draft | null>(null)
  const [boxed, setBoxed] = useState(false)
  const holder = useRef<HTMLDivElement>(null)
  const about: CommentAbout = { ...of, on: WHOLE }
  const composing = comments && about.kind !== "page" && (writing || editing !== null)
  const unsentKey = JSON.stringify([tendy, about])
  const close = (): void => {
    setEditing(null)
    onClose()
  }
  const composer = useRef<ReactNode>(null)
  composer.current = composing ? (
    <Composer
      key={editing?.id ?? unsentKey}
      heading={`On ${name}`}
      spot={unsentKey}
      editing={editing}
      unsent={{ key: unsentKey, tendy, about, number: null }}
      onCommit={(words) => {
        if (editing === null) drafting.add(tendy, about, words)
        if (editing !== null) drafting.reword(editing.id, words)
        close()
      }}
      onClose={close}
    />
  ) : null
  const leftOpen = useRef(composing && editing === null)
  leftOpen.current = composing && editing === null
  useEffect(() => {
    if (!card.selected && leftOpen.current) drafting.keepAsDraft(unsentKey)
  }, [card.selected])
  const standIn = card.standIn
  useEffect(() => {
    if (!composing) return
    standIn({
      drawn: composer.current,
      bar: "with",
      close: () => {
        if (editing === null) drafting.keepAsDraft(unsentKey)
        close()
      },
    })
    return () => standIn(null)
  }, [composing, editing, standIn])
  const mine = comments && about.kind !== "page" ? threads.filter((thread) => thread.tendy === tendy && sameCard(thread.about, of)) : []
  const held = mine.some((thread) => thread.resolved === null) || drafting.book.drafts.some((draft) => draft.tendy === tendy && sameCard(draft.about, of))
  useEffect(() => {
    if (!held) setBoxed(false)
  }, [held])
  useCommented(unsentKey, name, mine, () => {
    const dot = holder.current?.querySelector<HTMLElement>("[data-comment-dot]")
    if (dot !== null && dot !== undefined) seat?.bringBeside(dot, THREAD_ROOM_PX)
    setBoxed(true)
  })
  if (!comments || about.kind === "page") return null
  const open = mine.filter((thread) => thread.resolved === null)
  const drafts = drafting.book.drafts.filter((draft) => draft.tendy === tendy && sameCard(draft.about, of))
  if (mine.length + drafts.length === 0) return null
  const edit = (draft: Draft): void => {
    if (!card.selected) card.pick(null)
    setEditing(draft)
  }
  const shown = (
    <>
      {open.map((thread) => (
        <ThreadShown key={thread.id} thread={thread} named={null} headed={true} changed={null} />
      ))}
      {drafts.map((draft) => (
        <DraftShown key={draft.id} draft={draft} onEdit={() => edit(draft)} />
      ))}
    </>
  )
  if (seat !== null) {
    if (open.length + drafts.length === 0) return null
    return (
      <div ref={holder} data-card-comments="" className="absolute right-1.5 top-1.5 z-[1]">
        <Dotted spot="card" place="relative" bar={card.bar} on={`on ${name}`} marks={marksOf(open, drafts)} threads={open} open={boxed} onToggle={() => setBoxed(!boxed)} onClose={() => setBoxed(false)}>
          {shown}
        </Dotted>
      </div>
    )
  }
  return (
    <div data-card-comments="" className="flex min-w-0 flex-col gap-2">
      {shown}
      <ResolvedFold threads={mine.filter((thread) => thread.resolved !== null)} lineOf={onLine} />
      {seat === null && holdsSendLine(drafting.book.drafts, tendy, (one) => sameCard(one, of)) ? <SendLine tendy={tendy} /> : null}
    </div>
  )
}

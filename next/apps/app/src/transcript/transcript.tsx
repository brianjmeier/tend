import { useLayoutEffect, useRef, type ReactNode } from "react"

import type { OpenItem, Row } from "../../../../packages/protocol/src/index"
import type { Transcript } from "../conversation/transcript"
import { Loader } from "../kit/loader"
import { Entry, PersonWords, Writing, type NameOf } from "./rows"
import type { Caption } from "./turns"
import { turnTimesOf, turnTimeWords, type ViewerClock } from "./turn-time"
import { TurnTime } from "./turns"

export const STICKS_WITHIN_PX = 48

function SkeletonRows() {
  return (
    <div role="status" aria-label="Loading" className="flex flex-col gap-3 py-2">
      <Loader />
      {[220, 360, 300].map((width) => (
        <div key={width} aria-hidden="true" className="h-3 max-w-full rounded-chip bg-hover" style={{ width }} />
      ))}
    </div>
  )
}

function Rows({ rows, nameOf, now, viewer }: { readonly rows: readonly Row[]; readonly nameOf: NameOf; readonly now: number; readonly viewer: ViewerClock }) {
  const times = turnTimesOf(rows)
  return (
    <>
      {rows.map((one) => {
        const at = times.get(one.n)
        return (
          <div key={one.n} data-entry-key={one.n} data-turn={one.row.kind === "agent" ? "agent" : undefined}>
            {at === undefined ? null : <TurnTime at={at} words={turnTimeWords(at, now, viewer)} side={one.row.kind === "person" ? "end" : "start"} />}
            <Entry row={one.row} nameOf={nameOf} />
          </div>
        )
      })}
    </>
  )
}

const shownOf = (transcript: Transcript, nameOf: NameOf, now: number, viewer: ViewerClock): ReactNode => {
  if (transcript.kind === "reading") return <SkeletonRows />
  if (transcript.kind === "refused")
    return (
      <p role="alert" className="my-3 text-meta text-red">
        The transcript could not be read: {transcript.why}
      </p>
    )
  return <Rows rows={transcript.rows} nameOf={nameOf} now={now} viewer={viewer} />
}

export type Mine = { readonly key: string; readonly words: string; readonly caption: Caption }

export const INTERRUPTED = "Live output was interrupted. Waiting for the completed message."

export function TranscriptView({
  label,
  transcript,
  open,
  interrupted,
  mine,
  nameOf,
  now,
  viewer,
}: {
  readonly label: string
  readonly transcript: Transcript
  readonly open: readonly OpenItem[]
  readonly interrupted: boolean
  readonly mine: readonly Mine[]
  readonly nameOf: NameOf
  readonly now: number
  readonly viewer: ViewerClock
}) {
  const scroller = useRef<HTMLDivElement | null>(null)
  const pinned = useRef(true)
  useLayoutEffect(() => {
    const element = scroller.current
    if (element !== null && pinned.current) element.scrollTop = element.scrollHeight
  }, [transcript, open, interrupted, mine])
  return (
    <div
      ref={scroller}
      role="log"
      aria-label={label}
      className="min-h-0 flex-1 overflow-y-auto px-5 pt-[14px] [overflow-anchor:none]"
      data-transcript=""
      tabIndex={-1}
      onScroll={(event) => {
        const element = event.currentTarget
        pinned.current = element.scrollTop + element.clientHeight >= element.scrollHeight - STICKS_WITHIN_PX
      }}
    >
      <div className="mx-auto w-full max-w-[800px]" data-column="">
        {shownOf(transcript, nameOf, now, viewer)}
        {open.map((item) => (
          <div key={item.item} data-open-item={item.kind}>
            <Writing open={item} />
          </div>
        ))}
        {interrupted ? (
          <p className="my-3 text-meta" role="status">
            {INTERRUPTED}
          </p>
        ) : null}
        {mine.map((one) => (
          <PersonWords key={one.key} words={one.words} caption={one.caption} />
        ))}
      </div>
    </div>
  )
}

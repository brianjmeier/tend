import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"

import type { Hand, MailAbout, OpenItem, Row } from "../../../../packages/protocol/src/index"
import type { AboveDrawn, AbovePart } from "../conversation/above"
import type { HistoryView } from "../conversation/live"
import type { Transcript } from "../conversation/transcript"
import { Guard, IN_PLACE } from "../descriptions/could-not-draw"
import { Loader } from "../kit/loader"
import { Press } from "../kit/primitives"
import { ConversationDetail, type Detailed } from "./detail"
import { DetailContext } from "./detail-context"
import { CallGroup } from "./call-group"
import { drawnOf } from "./calls"
import { DividerPress, Entry, Letter, PersonWords, Writing, type Carried, type LetterWaits, type ProgramOf, type NameOf } from "./rows"
import { Quoting } from "./quote"
import { useScroll, type Anchor } from "./scroll"
import { useFollowedWhenShown } from "./visibility"
import { AT_THE_END, readingAt, revealedTo, useKeptReading } from "./reading"
import type { Place } from "../shell/tabs"
import type { Caption } from "./turns"
import { turnTimesOf, turnTimeWords, type ViewerClock } from "./turn-time"
import { TurnTime } from "./turns"
import { earlierWords, NOTHING_REVEALED, revealedMore, shownOf, WINDOW, type Reveal } from "./window"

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

export type Paging = {
  readonly history: HistoryView
  readonly earlier: () => Promise<void>
  readonly gap: (after: number) => Promise<void>
  readonly pin: (seen: readonly number[]) => void
}

type Moves = {
  readonly reveal: (change: (reveal: Reveal) => Reveal) => void
  readonly hold: () => void
  readonly latest: () => void
}

export type Back = { readonly points: ReadonlySet<number>; readonly press: (row: number, words: string) => void }

export const NO_BACK: Back = { points: new Set(), press: () => {} }

const editOf = (back: Back, one: Row): (() => void) | null => {
  const row = one.row
  return row.kind === "person" && back.points.has(one.n) ? () => back.press(one.n, row.words) : null
}

type Keys = "entries" | "above"

function Rows({ rows, keys, gaps, loading, onGap, nameOf, programOf, now, viewer, back }: { readonly rows: readonly Row[]; readonly keys: Keys; readonly gaps: readonly number[]; readonly loading: boolean; readonly onGap: (after: number) => void; readonly nameOf: NameOf; readonly programOf: ProgramOf; readonly now: number; readonly viewer: ViewerClock; readonly back: Back }) {
  const times = turnTimesOf(rows)
  const aboveOf = new Map(rows.map((one, index) => [one.n, rows[index - 1]]))
  return (
    <>
      {drawnOf(rows, gaps).map((drawn) => {
        const one = drawn.kind === "row" ? drawn.row : drawn.first
        const last = drawn.kind === "row" ? drawn.row : drawn.last
        const at = times.get(one.n)
        const before = aboveOf.get(one.n)
        return (
          <div key={one.n}>
            <div data-entry-key={keys === "entries" ? one.n : undefined} data-entry-last={keys === "entries" ? last.n : undefined} data-above-entry={keys === "above" ? one.n : undefined} data-turn={one.row.kind === "agent" ? "agent" : undefined}>
              {at === undefined ? null : <TurnTime at={at} words={turnTimeWords(at, now, viewer)} side={one.row.kind === "person" || one.row.kind === "answer" ? "end" : "start"} />}
              <Guard name="This row" given={drawn.kind === "row" ? [one.row] : drawn.calls.map((call) => call.row)} failing={IN_PLACE}>
                {drawn.kind === "row" ? (
                  <Entry n={one.n} row={one.row} above={before !== undefined && before.n === one.n - 1 ? before.row : null} nameOf={nameOf} programOf={programOf} edit={editOf(back, one)} />
                ) : (
                  <CallGroup calls={drawn.calls} nameOf={nameOf} programOf={programOf} />
                )}
              </Guard>
            </div>
            {gaps.includes(last.n) ? (
              <DividerPress icon="chevron_d" expanded={null} onPress={() => onGap(last.n)}>
                {loading ? "Loading…" : "Load messages in this gap"}
              </DividerPress>
            ) : null}
          </div>
        )
      })}
    </>
  )
}

const NO_GAPS: readonly number[] = []

const noGap = (): void => {}

function StarterPress({ above, part }: { readonly above: AboveDrawn; readonly part: AbovePart }) {
  return (
    <Press kind="ghost" icon="arrow_ur" onClick={() => above.open(part.starter, part.name)}>
      {part.name}
    </Press>
  )
}

function Above({ above, moves, nameOf, programOf, now, viewer }: { readonly above: AboveDrawn; readonly moves: Moves; readonly nameOf: NameOf; readonly programOf: ProgramOf; readonly now: number; readonly viewer: ViewerClock }) {
  const shown = above.shown
  return (
    <>
      {shown.unreadable === null ? null : (
        <p role="status" className="my-2 text-meta text-muted" data-above-unreadable="">
          {shown.unreadable}
        </p>
      )}
      {shown.older === null ? null : (
        <DividerPress
          icon="up"
          expanded={null}
          onPress={() => {
            moves.hold()
            void above.earlier()
          }}
        >
          {shown.loading ? "Loading earlier…" : "Load earlier messages"}
        </DividerPress>
      )}
      {shown.parts.map((part, index) => {
        const forker = shown.parts[index + 1] ?? null
        return (
          <section key={part.starter} aria-label={`${part.name}'s conversation`} className="mb-3 border-b border-line pb-1" data-above={part.starter}>
            <div className="opacity-70" data-above-rows="">
              <Rows rows={part.rows} keys="above" gaps={NO_GAPS} loading={false} onGap={noGap} nameOf={nameOf} programOf={programOf} now={now} viewer={viewer} back={NO_BACK} />
            </div>
            <p className="mt-2 mb-0 flex items-center gap-x-1 whitespace-nowrap text-meta text-muted" data-above-line="">
              {forker === null ? <span>Forked from</span> : <StarterPress above={above} part={forker} />}
              {forker === null ? " " : <span> forked from </span>}
              <StarterPress above={above} part={part} />
              <span> at {turnTimeWords(part.at, now, viewer)}</span>
            </p>
          </section>
        )
      })}
    </>
  )
}

function Windowed({ rows, reveal, following, paging, above, moves, nameOf, programOf, now, viewer, back }: { readonly rows: readonly Row[]; readonly reveal: Reveal; readonly following: boolean; readonly paging: Paging; readonly above: AboveDrawn; readonly moves: Moves; readonly nameOf: NameOf; readonly programOf: ProgramOf; readonly now: number; readonly viewer: ViewerClock; readonly back: Back }) {
  const window = shownOf(rows, reveal, following)
  const history = paging.history
  const more = (count: number) => moves.reveal((held) => revealedMore(held, window.boundary, count))
  const loadEarlier = () => {
    moves.hold()
    void paging.earlier().then(() => more(WINDOW))
  }
  const loadGap = (after: number) => {
    moves.hold()
    void paging.gap(after)
  }
  return (
    <>
      {history.note === null ? null : (
        <p role="status" className="my-1 text-meta text-muted" data-history-note="">
          {history.note}
        </p>
      )}
      {window.start > 0 ? (
        <DividerPress
          icon="up"
          expanded={null}
          onPress={() => {
            moves.hold()
            more(WINDOW)
          }}
        >
          {earlierWords(window.start)}
        </DividerPress>
      ) : null}
      {window.start === 0 && history.earlier ? (
        <DividerPress icon="up" expanded={null} onPress={loadEarlier}>
          {history.loading ? "Loading earlier…" : "Load earlier messages"}
        </DividerPress>
      ) : null}
      {window.start === 0 && !history.earlier ? <Above above={above} moves={moves} nameOf={nameOf} programOf={programOf} now={now} viewer={viewer} /> : null}
      <Rows rows={window.shown} keys="entries" gaps={history.gaps} loading={history.loading} onGap={loadGap} nameOf={nameOf} programOf={programOf} now={now} viewer={viewer} back={back} />
      {window.below ? (
        <>
          <DividerPress
            icon="down"
            expanded={null}
            onPress={() => {
              moves.hold()
              more(-WINDOW)
            }}
          >
            Show newer loaded messages
          </DividerPress>
          <DividerPress icon="down" expanded={null} onPress={moves.latest}>
            Jump to latest
          </DividerPress>
        </>
      ) : null}
    </>
  )
}

const failedOf = (transcript: Transcript): ReactNode => {
  if (transcript.kind === "reading") return <SkeletonRows />
  if (transcript.kind === "refused")
    return (
      <p role="alert" className="my-3 text-meta text-red">
        The transcript could not be read: {transcript.why}
      </p>
    )
  return null
}

export type Mine =
  | { readonly kind: "words"; readonly key: string; readonly words: string; readonly carried: Carried; readonly pointed: readonly string[]; readonly caption: Caption }
  | { readonly kind: "letter"; readonly key: string; readonly from: Hand; readonly words: string; readonly about: MailAbout; readonly waits: LetterWaits }

const IN_THE_QUEUE: readonly Caption["kind"][] = ["queued", "held", "steering"]

const sentKeys = (mine: readonly Mine[]): readonly string[] => mine.flatMap((one) => (one.kind === "words" && !IN_THE_QUEUE.includes(one.caption.kind) ? [one.key] : []))

type Placed = { readonly top: number; readonly end: number }

export const INTERRUPTED = "Live output was interrupted. Waiting for the completed message."

export function TranscriptView({
  label,
  transcript,
  open,
  interrupted,
  mine,
  nameOf,
  programOf,
  now,
  viewer,
  paging,
  above,
  back,
  kept,
}: {
  readonly label: string
  readonly transcript: Transcript
  readonly open: readonly OpenItem[]
  readonly interrupted: boolean
  readonly mine: readonly Mine[]
  readonly nameOf: NameOf
  readonly programOf: ProgramOf
  readonly now: number
  readonly viewer: ViewerClock
  readonly paging: Paging
  readonly above: AboveDrawn
  readonly back: Back
  readonly kept: Place
}) {
  const scroll = useScroll()
  const keeping = useKeptReading(kept)
  const scroller = useRef<HTMLDivElement | null>(null)
  const column = useRef<HTMLDivElement | null>(null)
  const anchor = useRef<Anchor | null>(null)
  const restoring = useRef<Anchor | null>(keeping.first.kind === "at" ? keeping.first.at : null)
  const [following, setFollowing] = useState(keeping.first.kind === "end")
  const [reveal, setReveal] = useState<Reveal>(NOTHING_REVEALED)
  const [detailed, setDetailed] = useState<Detailed | null>(null)
  const pin = paging.pin
  const sent = useRef<readonly string[]>(sentKeys(mine))
  const placed = useRef<Placed | null>(null)
  const placing = (log: HTMLElement): Placed => ({ top: scroll.position(log), end: scroll.end(log) })
  const judged = (log: HTMLElement): boolean => {
    const was = placed.current
    const top = scroll.position(log)
    anchor.current = scroll.anchor(log)
    if (was !== null && top < was.top && !scroll.near(log, 1)) return false
    return scroll.near(log, STICKS_WITHIN_PX) || (was !== null && top > was.top && top >= was.end - STICKS_WITHIN_PX)
  }
  const latest = (): void => {
    anchor.current = null
    restoring.current = null
    keeping.note(AT_THE_END)
    setReveal(NOTHING_REVEALED)
    setFollowing(true)
  }
  useLayoutEffect(() => {
    const log = scroller.current
    if (log === null) return
    const back = restoring.current
    if (back !== null) {
      if (transcript.kind !== "read") return
      const wanted = revealedTo(transcript.rows, back.row)
      if (wanted === null) return latest()
      if (wanted.boundary !== reveal.boundary || wanted.count !== reveal.count) return setReveal(wanted)
      restoring.current = null
      anchor.current = back
    }
    const keys = sentKeys(mine)
    const fresh = keys.some((key) => !sent.current.includes(key))
    sent.current = keys
    if (fresh && !following) return latest()
    const moved = placed.current !== null && placed.current.top !== scroll.position(log)
    const follows = moved ? judged(log) : following
    if (follows) scroll.bottom(log)
    else if (anchor.current !== null && !scroll.hold(log, anchor.current)) anchor.current = scroll.anchor(log)
    placed.current = placing(log)
    if (follows !== following) setFollowing(follows)
    pin(scroll.seen(log))
  }, [scroll, pin, following, reveal, transcript, above.shown, open, interrupted, mine])
  useEffect(() => {
    const log = scroller.current
    const content = column.current
    if (log === null || content === null || !following) return
    const followed = (): void => {
      scroll.bottom(log)
      placed.current = placing(log)
    }
    const unwatched = [scroll.resized(log, followed), scroll.resized(content, followed)]
    return () => unwatched.forEach((unwatch) => unwatch())
  }, [scroll, following])
  useFollowedWhenShown(following, () => {
    const log = scroller.current
    anchor.current = null
    setFollowing(true)
    if (log !== null) scroll.bottom(log)
  })
  const moves: Moves = {
    reveal: (change) => {
      setFollowing(false)
      setReveal(change)
    },
    hold: () => {
      const log = scroller.current
      if (log !== null) anchor.current = scroll.anchor(log)
    },
    latest,
  }
  return (
    <div
      ref={scroller}
      role="log"
      aria-label={label}
      className="min-h-0 flex-1 overflow-y-auto px-5 pt-[14px] touch:px-4 [overflow-anchor:none]"
      data-transcript=""
      tabIndex={-1}
      onScroll={(event) => {
        if (restoring.current !== null) return
        const log = event.currentTarget
        const follows = judged(log)
        setFollowing(follows)
        keeping.note(readingAt(anchor.current, follows))
        placed.current = placing(log)
        pin(scroll.seen(log))
      }}
    >
      <div ref={column} className="mx-auto w-full max-w-[800px]" data-column="">
        <DetailContext.Provider value={setDetailed}>
          {transcript.kind === "read" ? <Windowed rows={transcript.rows} reveal={reveal} following={following} paging={paging} above={above} moves={moves} nameOf={nameOf} programOf={programOf} now={now} viewer={viewer} back={back} /> : failedOf(transcript)}
          {detailed === null || scroller.current === null ? null : createPortal(<ConversationDetail detailed={detailed} onClose={() => setDetailed(null)} />, scroller.current.ownerDocument.body)}
          {open.map((item) => (
            <div key={item.item} data-open-item={item.kind}>
              <Writing open={item} nameOf={nameOf} />
            </div>
          ))}
          {interrupted ? (
            <p className="my-3 text-meta" role="status">
              {INTERRUPTED}
            </p>
          ) : null}
          {mine.map((one) =>
            one.kind === "words" ? (
              <PersonWords key={one.key} words={one.words} caption={one.caption} carried={one.carried} pointed={one.pointed} edit={null} />
            ) : (
              <Letter key={one.key} from={one.from} words={one.words} about={one.about} waits={one.waits} nameOf={nameOf} />
            ),
          )}
        </DetailContext.Provider>
      </div>
      <Quoting log={scroller} />
    </div>
  )
}

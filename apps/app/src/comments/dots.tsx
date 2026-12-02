import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react"
import { createPortal } from "react-dom"

import type { CommentAbout, Thread, ThreadId } from "../../../../packages/protocol/src/index"
import { cx, Icon } from "../kit/icons"
import type { Size } from "../kit/measure"
import { FOCUS_RING, iconButtonClass, pressClass } from "../kit/primitives"
import { Tip } from "../kit/tip"
import { useCanvasSeat } from "../descriptions/selection"
import { readKept, writeKept } from "../composer/stash"
import type { Place } from "../shell/tabs"
import { useScroll, useSizeOf, type Box, type Scroll } from "../transcript/scroll"
import type { Draft } from "./book"
import { NumbersContext } from "./numbered"
import { BoxedContext, focusKept, useCommenting } from "./context"
import type { CardFacts } from "./naming"
import { onLine, ResolvedFold, timeOf } from "./thread"

const DOT_SEEN_PX = 24

export const COMMENTS_SEEN_KEY = "tend.comments.seen"

export const THREAD_ROOM_PX = 332

const CLOSE_WORDS = "Close the comments"

export type Commented = { readonly key: string; readonly name: string; readonly threads: readonly Thread[]; readonly open: (thread: ThreadId) => void }

export type BoardKept = {
  readonly enter: (entry: Commented) => () => void
  readonly unread: (thread: Thread) => boolean
  readonly fresh: (thread: Thread) => number
  readonly saw: (threads: readonly Thread[]) => void
  readonly inPanel: string | null
  readonly hold: (key: string | null) => void
  readonly onBoard: ReadonlySet<string>
  readonly edits: (draft: string) => () => void
}

export type BoardComments = BoardKept & { readonly listed: boolean }

export const BoardCommentsContext = createContext<BoardComments | null>(null)

const readSeen = (stash: Place): ReadonlyMap<string, number> => {
  const kept = readKept(stash)
  return typeof kept === "object" && kept !== null && !Array.isArray(kept) ? new Map(Object.entries(kept).filter((one): one is [string, number] => typeof one[1] === "number")) : new Map()
}

const lastHand = (thread: Thread) => thread.replies.at(-1)?.from ?? null

const freshIn = (seen: ReadonlyMap<string, number>, thread: Thread): number => (thread.resolved === null && lastHand(thread)?.kind !== "person" ? Math.max(0, thread.replies.length - (seen.get(thread.id) ?? 0)) : 0)

export const useBoardComments = (stash: Place): { readonly board: BoardKept; readonly entries: readonly Commented[] } => {
  const [entries, setEntries] = useState<ReadonlyMap<string, Commented>>(new Map())
  const [seen, setSeen] = useState(() => readSeen(stash))
  const [inPanel, hold] = useState<string | null>(null)
  const [onBoard, setOnBoard] = useState<ReadonlySet<string>>(new Set())
  const edits = useCallback((draft: string) => {
    setOnBoard((was) => new Set([...was, draft]))
    return () => setOnBoard((was) => new Set([...was].filter((one) => one !== draft)))
  }, [])
  const board = useMemo<BoardKept>(
    () => ({
      enter: (entry) => {
        setEntries((was) => new Map(was).set(entry.key, entry))
        return () =>
          setEntries((was) => {
            const next = new Map(was)
            next.delete(entry.key)
            return next
          })
      },
      unread: (thread) => freshIn(seen, thread) > 0,
      fresh: (thread) => freshIn(seen, thread),
      saw: (threads) => {
        const fresh = threads.filter((thread) => thread.replies.length !== (seen.get(thread.id) ?? 0))
        if (fresh.length === 0) return
        const next = new Map([...seen, ...fresh.map((thread) => [thread.id as string, thread.replies.length] as const)])
        writeKept(stash, Object.fromEntries(next))
        setSeen(next)
      },
      inPanel,
      hold,
      onBoard,
      edits,
    }),
    [seen, stash, inPanel, onBoard, edits],
  )
  return { board, entries: [...entries.values()] }
}

export const useCommented = (key: string, name: string, threads: readonly Thread[], open: (thread: ThreadId) => void): void => {
  const board = useContext(BoardCommentsContext)
  const opener = useRef(open)
  opener.current = open
  const told = JSON.stringify(threads)
  const enter = board?.enter
  useLayoutEffect(() => {
    if (enter === undefined || threads.length === 0) return
    return enter({ key, name, threads, open: (thread) => opener.current(thread) })
  }, [enter, key, name, told])
}

const DOT_PRESS = cx("flex flex-none size-6 cursor-pointer items-center justify-center rounded-full outline-none touch:size-11", "group")

const DOT_SEEN = cx("pointer-events-none flex size-6 items-center justify-center rounded-full bg-accent font-mono text-fact text-accent-foreground shadow-card", "group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-focus", "group-aria-expanded:outline-2 group-aria-expanded:outline-offset-2 group-aria-expanded:outline-focus")

const PANEL = "flex min-h-0 flex-col overflow-y-auto border border-line bg-paper shadow-card"

const SHEET_LOOK = "pointer-events-auto absolute inset-x-0 bottom-0 flex max-h-[70%] flex-col"

const commentsWord = (count: number): string => (count === 1 ? "1 comment" : `${count} comments`)

function CloseRow({ title, onClose }: { readonly title: string; readonly onClose: () => void }) {
  return (
    <div className="flex flex-none items-center gap-2 py-1">
      <span className="min-w-0 flex-1 text-meta font-medium text-muted">{title}</span>
      <Tip text={CLOSE_WORDS}>
        <button type="button" aria-label={CLOSE_WORDS} className={iconButtonClass(false, "size-6")} onClick={onClose}>
          <Icon name="x" size={14} />
        </button>
      </Tip>
    </div>
  )
}

export function Dimmed({ onTap }: { readonly onTap: (() => void) | null }) {
  return (
    <div
      data-scrim=""
      aria-hidden="true"
      className="pointer-events-auto absolute inset-0 dims-in bg-scrim"
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation()
        onTap?.()
      }}
    />
  )
}

const useClosedOutside = (own: HTMLElement | null, also: HTMLElement | null, onClose: () => void): void => {
  const closing = useRef(onClose)
  closing.current = onClose
  useEffect(() => {
    if (own === null) return
    const pressed = (event: MouseEvent): void => {
      if (!(event.target instanceof Node) || own.contains(event.target) || also?.contains(event.target) === true) return
      closing.current()
    }
    window.addEventListener("click", pressed, true)
    return () => window.removeEventListener("click", pressed, true)
  }, [own, also])
}

const escaped = (onClose: () => void) => (event: KeyboardEvent<HTMLElement>): void => {
  if (event.key !== "Escape") return
  event.preventDefault()
  event.stopPropagation()
  onClose()
}

const boxFrom = (scroll: Scroll, words: HTMLElement, dot: HTMLElement): Box => {
  const card = dot.closest<HTMLElement>("[data-card]") ?? document.body
  const block = scroll.box(words, card)
  const from = scroll.box(dot, card)
  return { ...block, x: block.x - from.x, y: block.y - from.y }
}

function DotThread({ dot, bar, title, name, threads, onClose, children }: { readonly dot: HTMLElement; readonly bar: Size | null; readonly title: string | null; readonly name: string; readonly threads: readonly Thread[]; readonly onClose: () => void; readonly children: ReactNode }) {
  const seat = useCanvasSeat()
  const board = useContext(BoardCommentsContext)
  const scroll = useScroll()
  const [own, setOwn] = useState<HTMLDivElement | null>(null)
  const [held, setHeld] = useState<HTMLDivElement | null>(null)
  const size = { width: useSizeOf(own, scroll.size).width, height: useSizeOf(held, scroll.size).height }
  const close = (): void => {
    onClose()
    focusKept(dot)
  }
  const wordsOn = dot.closest<HTMLElement>("[data-block]")
  const style = seat === null || seat.sheet !== null ? null : seat.besideOf(dot, { left: 0, top: DOT_SEEN_PX }, DOT_SEEN_PX, size, bar, wordsOn === null ? null : boxFrom(scroll, wordsOn, dot))
  const drawn = seat !== null && (seat.sheet !== null || (style !== null && seat.layer !== null))
  const read = JSON.stringify(threads.map((thread) => [thread.id, thread.replies.length]))
  const saw = board?.saw
  useEffect(() => {
    if (drawn) saw?.(threads)
  }, [read, saw, drawn])
  useEffect(() => {
    if (own !== null && !own.contains(document.activeElement)) focusKept(own)
  }, [own])
  useClosedOutside(own, dot, onClose)
  const sheeted = seat !== null && seat.sheet !== null && size.height > 0
  useLayoutEffect(() => {
    if (sheeted) seat.bringAbove(dot, size.height)
  }, [sheeted])
  if (seat === null) return null
  const panel = (
    <div ref={setOwn} data-dot-thread="" role="dialog" aria-label={name} tabIndex={-1} className={cx(PANEL, "w-80 max-w-full rounded-card px-2 outline-none")} onKeyDown={escaped(close)}>
      <div ref={setHeld} data-dot-held="" className="flex flex-none flex-col pb-2">
        {title === null ? null : <CloseRow title={title} onClose={close} />}
        <BoxedContext.Provider value={true}>{children}</BoxedContext.Provider>
      </div>
    </div>
  )
  if (seat.sheet !== null)
    return createPortal(
      <>
        <Dimmed onTap={null} />
        <div className={cx(SHEET_LOOK, "[&>[data-dot-thread]]:w-full [&>[data-dot-thread]]:rounded-b-none")}>{panel}</div>
      </>,
      seat.sheet,
    )
  if (style === null || seat.layer === null) return null
  return createPortal(
    <div className="pointer-events-auto absolute flex flex-col" style={style}>
      {panel}
    </div>,
    seat.layer,
  )
}

export type Mark = { readonly id: string; readonly state: "draft" | "sent" | "resolved"; readonly replies: number }

export const marksOf = (threads: readonly Thread[], drafts: readonly Draft[]): readonly Mark[] => [
  ...threads.map((thread): Mark => ({ id: thread.id, state: thread.resolved === null ? "sent" : "resolved", replies: thread.replies.length })),
  ...drafts.map((draft): Mark => ({ id: draft.id, state: "draft", replies: 0 })),
]

const NEW_MARK: Mark = { id: "new", state: "draft", replies: 0 }

const PIN_LOOK: Readonly<Record<Mark["state"], string>> = {
  draft: "border border-solid border-accent bg-paper text-accent",
  sent: "border border-solid border-accent bg-accent text-accent-foreground",
  resolved: "border border-solid border-line-strong bg-paper text-muted",
}

const PIN_PRESS = cx("absolute top-0 left-[calc(var(--pin-step)*var(--pin-index))] flex size-6 cursor-pointer items-center justify-center rounded-full outline-none touch:size-11", "group")

const PIN_SEEN = cx("pointer-events-none flex size-6 items-center justify-center rounded-full rounded-bl-[3px] font-mono text-fact shadow-card", "group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-focus", "group-aria-expanded:outline-2 group-aria-expanded:outline-offset-2 group-aria-expanded:outline-focus", "group-aria-[current=true]:outline-2 group-aria-[current=true]:outline-offset-2 group-aria-[current=true]:outline-focus")

const factsOf = (mark: Mark, unread: boolean): string => [mark.state, ...(mark.replies === 0 ? [] : [mark.replies === 1 ? "1 reply" : `${mark.replies} replies`]), ...(unread ? ["a reply not yet read"] : [])].join(" · ")

export function Dotted({ spot, place, bar, on, marks, threads, open, onToggle, onClose, children }: { readonly spot: string; readonly place: string; readonly bar: Size | null; readonly on: string; readonly marks: readonly Mark[]; readonly threads: readonly Thread[]; readonly open: boolean; readonly onToggle: () => void; readonly onClose: () => void; readonly children: ReactNode }) {
  const board = useContext(BoardCommentsContext)
  const numbers = useContext(NumbersContext)
  const seat = useCanvasSeat()
  const grow = 1 / Math.min(1, seat === null ? 1 : seat.scale)
  const [dot, setDot] = useState<HTMLButtonElement | null>(null)
  const unreadOf = (mark: Mark): boolean => board !== null && threads.some((thread) => thread.id === mark.id && board.unread(thread))
  const shown = marks.length === 0 ? [NEW_MARK] : marks
  const numberOf = (mark: Mark): number | undefined => (mark === NEW_MARK ? numbers.size + 1 : numbers.get(mark.id))
  return (
    <>
      <div data-comment-pins={spot} className={cx("flex size-6 flex-none [--pin-step:22px] touch:size-11 touch:[--pin-step:44px]", place)} style={{ transform: `scale(${grow})` }}>
        {shown.map((mark, index) => {
          const number = numberOf(mark)
          const unread = unreadOf(mark)
          const words = mark === NEW_MARK ? `New comment ${on}` : `Comment ${number ?? ""} (${factsOf(mark, unread)}) ${on}`
          return (
            <Tip key={mark.id} text={words}>
              <button
                ref={index === 0 ? setDot : undefined}
                type="button"
                data-comment-pin={mark.id}
                data-state={mark.state}
                data-comment-dot={index === 0 ? spot : undefined}
                data-unread={index === 0 && shown.some(unreadOf) ? "" : undefined}
                aria-expanded={open}
                aria-current={board?.inPanel === mark.id ? "true" : undefined}
                aria-label={words}
                className={PIN_PRESS}
                style={{ "--pin-index": index } as CSSProperties}
                onClick={(event) => {
                  if (board !== null && board.listed && mark.state !== "draft") {
                    board.hold(mark.id)
                    seat?.bring(event.currentTarget)
                    return
                  }
                  if (!open && dot !== null) seat?.bring(dot)
                  onToggle()
                }}
              >
                <span className={cx(PIN_SEEN, PIN_LOOK[mark.state])}>{mark.state === "resolved" ? <Icon name="check" size={12} /> : number}</span>
                {unread ? <span className="pointer-events-none absolute top-[calc(50%-14px)] right-[calc(50%-14px)] size-2.5 rounded-full bg-waits ring-2 ring-card" /> : null}
              </button>
            </Tip>
          )
        })}
      </div>
      {open && dot !== null ? (
        <DotThread dot={dot} bar={bar} title={marks.length === 0 ? null : commentsWord(marks.length)} name={`Comments ${on}`} threads={threads} onClose={onClose}>
          {children}
        </DotThread>
      ) : null}
    </>
  )
}

const listWords = (open: number): string => `Comments on this board: ${open} open`

const lineIn = (entry: Commented, thread: Thread): string => `${entry.name}, ${onLine(thread).replace(/^On /, "on ")}`

function Row({ entry, thread, onOpen }: { readonly entry: Commented; readonly thread: Thread; readonly onOpen: () => void }) {
  const commenting = useCommenting()
  const last = thread.replies.at(-1)
  const who = last === undefined ? "you" : commenting.whoOf(last.from)
  const when = timeOf(commenting, last?.at ?? thread.at)
  const first = thread.body.split("\n")[0] ?? ""
  const on = lineIn(entry, thread)
  return (
    <li>
      <button type="button" aria-label={`Open the comment on ${on}: ${first} (last from ${who}, ${when})`} className={cx("flex w-full cursor-pointer flex-col items-start gap-0.5 rounded-press px-2 py-1.5 text-left hover:bg-hover touch:min-h-11", FOCUS_RING)} onClick={onOpen}>
        <span className="flex w-full min-w-0 items-center gap-1.5 text-meta text-muted">
          <Icon name="comment" size={12} />
          <span className="min-w-0 [overflow-wrap:anywhere]">{on}</span>
        </span>
        <span className="w-full text-ui text-ink [overflow-wrap:anywhere]">{first}</span>
        <span className="flex items-center gap-2 text-meta text-muted">
          <span className="font-medium text-ink">{who}</span>
          <span className="font-mono text-fact">{when}</span>
        </span>
      </button>
    </li>
  )
}

export type Left = { readonly drafts: readonly Draft[]; readonly threads: readonly Thread[] }

const askLeftWords = (facts: CardFacts, about: CommentAbout & { readonly kind: "ask" }): string => {
  const kept = facts.ask(about.ask)
  if (kept === null) return "on an ask that is no longer kept"
  return kept.waiting ? `on the ask "${kept.question}"` : `on the ask "${kept.question}", answered`
}

const leftWords = (facts: CardFacts, about: CommentAbout): string => {
  if (about.kind === "ask") return askLeftWords(facts, about)
  if (about.kind === "region") return `on ${facts.region(about.region)}, taken off the board`
  if (about.kind === "page") return `on ${facts.page(about.page)}, no longer drawn`
  return `on ${about.name}`
}

function LeftDraft({ draft }: { readonly draft: Draft }) {
  const { drafting, naming } = useCommenting()
  return (
    <li data-left-draft={draft.id} className="flex flex-col gap-0.5 px-2 py-1.5">
      <span className="text-meta text-amber [overflow-wrap:anywhere]">Not sent, {leftWords(naming(draft.tendy), draft.about)}</span>
      <span className="text-ui text-ink whitespace-pre-wrap [overflow-wrap:anywhere]">{draft.body}</span>
      <span className="flex flex-wrap items-center gap-1">
        <button type="button" className={pressClass("primary")} onClick={() => drafting.sendDraft(draft.id)}>
          <Icon name="send" size={14} />
          Send
        </button>
        <button type="button" className={pressClass("ghost")} onClick={() => drafting.remove(draft.id)}>
          <Icon name="trash" size={14} />
          Discard
        </button>
      </span>
    </li>
  )
}

const leftLine = (commenting: ReturnType<typeof useCommenting>, thread: Thread): string => `${commenting.whoOf({ kind: "tendy", tendy: thread.tendy })}, ${leftWords(commenting.naming(thread.tendy), thread.about)}`

function LeftThread({ thread }: { readonly thread: Thread }) {
  const commenting = useCommenting()
  return (
    <li data-left-thread={thread.id} className="flex flex-col gap-0.5 px-2 py-1.5">
      <span className="text-meta text-muted [overflow-wrap:anywhere]">{leftLine(commenting, thread)}</span>
      <span className="text-ui text-ink [overflow-wrap:anywhere]">{thread.body.split("\n")[0] ?? ""}</span>
    </li>
  )
}

export function CommentsList({ entries, left, sheet }: { readonly entries: readonly Commented[]; readonly left: Left; readonly sheet: HTMLElement | null }) {
  const commenting = useCommenting()
  const [shown, setShown] = useState(false)
  const [press, setPress] = useState<HTMLButtonElement | null>(null)
  const [own, setOwn] = useState<HTMLDivElement | null>(null)
  const close = (): void => {
    setShown(false)
    focusKept(press)
  }
  useClosedOutside(own, press, () => setShown(false))
  useEffect(() => focusKept(own), [own])
  const all = entries.flatMap((entry) => entry.threads.map((thread) => ({ entry, thread })))
  const open = all.filter((one) => one.thread.resolved === null).sort((one, other) => Date.parse(one.thread.at) - Date.parse(other.thread.at))
  const leftOpen = left.threads.filter((thread) => thread.resolved === null)
  if (all.length + left.drafts.length + left.threads.length === 0) return null
  const words = listWords(open.length + leftOpen.length)
  const panel = (
    <div ref={setOwn} data-comments-list="" role="dialog" aria-label="Comments on this board" tabIndex={-1} className={cx(PANEL, "w-80 max-w-[calc(100vw-32px)] rounded-card px-1 pb-1 outline-none")} onKeyDown={escaped(close)}>
      <div className="px-1">
        <CloseRow title={words} onClose={close} />
      </div>
      <ul className="m-0 flex list-none flex-col p-0">
        {open.map(({ entry, thread }) => (
          <Row
            key={thread.id}
            entry={entry}
            thread={thread}
            onOpen={() => {
              setShown(false)
              entry.open(thread.id)
            }}
          />
        ))}
        {leftOpen.map((thread) => (
          <LeftThread key={thread.id} thread={thread} />
        ))}
        {left.drafts.map((draft) => (
          <LeftDraft key={draft.id} draft={draft} />
        ))}
      </ul>
      <div className="px-2">
        <ResolvedFold
          threads={[...all.flatMap((one) => (one.thread.resolved === null ? [] : [one.thread])), ...left.threads.filter((thread) => thread.resolved !== null)]}
          lineOf={(thread) => {
            const on = all.find((one) => one.thread.id === thread.id)
            return on === undefined ? leftLine(commenting, thread) : lineIn(on.entry, thread)
          }}
        />
      </div>
    </div>
  )
  return (
    <>
      <Tip text={words}>
        <button ref={setPress} type="button" data-comments-list-press="" aria-label={words} aria-expanded={shown} className={cx(pressClass("quiet"), "tabular-nums")} onClick={() => setShown(!shown)}>
          <Icon name="comment" size={14} />
          {open.length + leftOpen.length}
        </button>
      </Tip>
      {shown && sheet !== null ? createPortal(<div className={cx(SHEET_LOOK, "[&>[data-comments-list]]:w-full [&>[data-comments-list]]:max-w-full [&>[data-comments-list]]:rounded-b-none")}>{panel}</div>, sheet) : null}
      {shown && sheet === null ? <div className="absolute bottom-[calc(100%+8px)] left-0 flex max-h-[min(480px,calc(var(--screen-height,100dvh)-160px))] flex-col">{panel}</div> : null}
    </>
  )
}

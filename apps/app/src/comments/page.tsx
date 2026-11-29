import { useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react"

import { useOffered } from "../kit/offered"
import { onWords, type On, type PageBody, type PageId, type TendyId, type Thread, type ThreadId } from "../../../../packages/protocol/src/index"
import type { PageBar } from "../pages/shown"
import { cx, Icon } from "../kit/icons"
import { Loader } from "../kit/loader"
import { FOCUS_RING, Press, pressClass } from "../kit/primitives"
import { MARKDOWN_LOOK, MarkdownBlockShown } from "../transcript/markdown"
import { blocksOf, placeOn, quoteOf, type PageBlock } from "./blocks"
import { sendsAbout, type Draft } from "./book"
import { focusKept, useCommenting } from "./context"
import { ResolvedFold, ThreadShown } from "./thread"

const WHOLE_PAGE_ON: On = { kind: "page" }

const WHOLE = "page"

const LABEL_CHARS = 80

type Composing = { readonly spot: string; readonly on: On; readonly editing: Draft | null }

type Placed<T> = { readonly item: T; readonly spot: string; readonly changed: boolean }

const counted = (count: number, one: string): string => (count === 1 ? `1 ${one}` : `${count} ${one}s`)

const isTyping = (target: EventTarget): boolean => target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))

const isCommit = (event: KeyboardEvent<HTMLTextAreaElement>): boolean => event.key === "Enter" && (event.metaKey || event.ctrlKey)

const selectedIn = (element: HTMLElement): string => {
  const selection = document.getSelection()
  if (selection === null) return ""
  return element.contains(selection.anchorNode) && element.contains(selection.focusNode) ? selection.toString() : ""
}

const placed = <T,>(items: readonly T[], onOf: (item: T) => On, blocks: readonly PageBlock[]): readonly Placed<T>[] =>
  items.map((item) => {
    const spot = placeOn(onOf(item), blocks)
    return spot.kind === "block" ? { item, spot: blocks[spot.index]!.selector, changed: false } : { item, spot: WHOLE, changed: spot.changed }
  })

function Composer({ composing, unsent, onKeep, onCommit, onClose }: {
  readonly composing: Composing
  readonly unsent: string
  readonly onKeep: (words: string) => void
  readonly onCommit: (body: string) => void
  readonly onClose: () => void
}) {
  const [words, setWords] = useState(composing.editing === null ? unsent : composing.editing.body)
  const commit = (): void => {
    if (words.trim() !== "") onCommit(words)
  }
  return (
    <div data-composer={composing.spot} className="flex flex-col gap-2 rounded-card border border-line-strong bg-card px-3 py-2">
      <p className="m-0 text-meta text-muted">On {onWords(composing.on)}</p>
      <textarea
        ref={focusKept}
        aria-label="Comment"
        rows={2}
        value={words}
        className="w-full resize-y rounded-press border border-input-line bg-paper px-2 py-1 text-ui text-ink"
        onChange={(event) => {
          setWords(event.target.value)
          if (composing.editing === null) onKeep(event.target.value)
        }}
        onKeyDown={(event) => {
          if (isCommit(event)) {
            event.preventDefault()
            commit()
          }
          if (event.key !== "Escape") return
          event.preventDefault()
          onClose()
        }}
      />
      <div className="flex flex-wrap items-center gap-1">
        <Press kind="primary" icon="check" onClick={commit}>
          {composing.editing === null ? "Add comment" : "Keep wording"}
        </Press>
        <Press kind="ghost" icon="x" onClick={onClose}>
          Close
        </Press>
      </div>
    </div>
  )
}

function DraftShown({ draft, onEdit }: { readonly draft: Draft; readonly onEdit: () => void }) {
  const { drafting } = useCommenting()
  return (
    <div data-draft={draft.id} className="flex flex-col gap-1 rounded-card bg-amber-wash px-3 py-2">
      <div className="flex flex-wrap items-center gap-2 text-meta">
        <span className="font-medium text-amber">Not sent</span>
        <span className="min-w-0 flex-1 truncate text-muted">On {onWords(draft.on)}</span>
        <Press kind="ghost" icon="pencil" onClick={onEdit}>
          Edit
        </Press>
        <Press kind="ghost" icon="trash" onClick={() => drafting.remove(draft.id)}>
          Delete
        </Press>
      </div>
      <p className="m-0 whitespace-pre-wrap text-ui text-ink">{draft.body}</p>
    </div>
  )
}

const waitWords = (count: number): string => (count === 1 ? "1 comment waits" : `${count} comments wait`)

function Waits({ words }: { readonly words: string }) {
  return (
    <span role="status" className="flex min-w-0 items-center gap-[6px] text-muted">
      <span className="text-faint">
        <Icon name="clock" size={14} />
      </span>
      {words}
    </span>
  )
}

function SendLine({ tendy }: { readonly tendy: TendyId }) {
  const { drafting, waiting: calls } = useCommenting()
  const waiting = drafting.book.drafts.filter((draft) => draft.tendy === tendy).length
  const sending = drafting.book.sends.get(tendy)
  if (waiting === 0 && sending === undefined) return null
  const earlier = sendsAbout(calls, tendy).find((call) => call.refused === null)
  if (sending?.kind === "waits")
    return (
      <div data-send-line="" className="mb-2 flex flex-none flex-wrap items-center gap-2 rounded-press bg-surface py-1 pl-3 pr-1 text-meta">
        <Waits words={`${waitWords(waiting)} for the link to ${sending.machine}.`} />
      </div>
    )
  const going = sending?.kind === "going"
  const blocked = earlier !== undefined && sending === undefined
  return (
    <div data-send-line="" className="mb-2 flex flex-none flex-wrap items-center gap-2 rounded-press bg-amber-wash py-1 pl-3 pr-1 text-meta">
      <span className="font-medium text-amber">{counted(waiting, "comment")} not sent</span>
      {blocked ? <Waits words={`Earlier comments wait for the link to ${earlier.machine}.`} /> : null}
      {sending?.kind === "refused" ? (
        <span role="alert" className="min-w-0 text-red">
          {sending.why}
        </span>
      ) : null}
      <span className="flex-1" />
      {sending?.kind === "refused" ? (
        <Press kind="quiet" icon="retry" onClick={() => drafting.retry(tendy, sending.key)}>
          Try again
        </Press>
      ) : null}
      {sending?.kind === "refused" || blocked ? null : (
        <button type="button" aria-busy={going || undefined} disabled={going} className={pressClass("primary")} onClick={() => drafting.send(tendy)}>
          {going ? <Loader /> : <Icon name="send" size={14} />}
          {going ? "Sending" : "Send"}
        </button>
      )}
    </div>
  )
}

type Spots = {
  readonly threads: readonly Placed<Thread>[]
  readonly drafts: readonly Placed<Draft>[]
  readonly composing: Composing | null
  readonly composer: (composing: Composing) => ReactNode
  readonly edit: (draft: Draft, spot: string) => void
}

function Spot({ spot, spots }: { readonly spot: string; readonly spots: Spots }) {
  const threads = spots.threads.filter((each) => each.spot === spot)
  const drafts = spots.drafts.filter((each) => each.spot === spot)
  const composing = spots.composing?.spot === spot ? spots.composing : null
  if (threads.length === 0 && drafts.length === 0 && composing === null) return null
  return (
    <div data-comments-on={spot} className="my-2 flex flex-col gap-2">
      {threads.map(({ item, changed }) => (
        <ThreadShown key={item.id} thread={item} changed={changed} />
      ))}
      {drafts.map(({ item }) => (
        <DraftShown key={item.id} draft={item} onEdit={() => spots.edit(item, spot)} />
      ))}
      {composing === null ? null : spots.composer(composing)}
    </div>
  )
}

const ARROWS: ReadonlyMap<string, number> = new Map([
  ["ArrowDown", 1],
  ["ArrowUp", -1],
])

const TARGET = cx("cursor-pointer rounded-press outline-offset-2 hover:bg-hover", FOCUS_RING)

function BlockShown({
  block,
  index,
  mode,
  pin,
  open,
  spots,
  onPin,
  onPress,
}: {
  readonly block: PageBlock
  readonly index: number
  readonly mode: boolean
  readonly pin: number | null
  readonly open: boolean
  readonly spots: Spots
  readonly onPin: () => void
  readonly onPress: (selected: string) => void
}) {
  const shown = <MarkdownBlockShown block={block.block} index={index} drawnIn="page" />
  return (
    <div data-block={block.selector} className="relative pr-8">
      {mode ? (
        <div
          role="button"
          tabIndex={0}
          data-comment-target={block.selector}
          aria-label={`Comment on ${onWords({ kind: "element", selector: block.selector, quote: quoteOf(block.words, "").slice(0, LABEL_CHARS) })}`}
          className={TARGET}
          onClick={(event) => {
            if (selectedIn(event.currentTarget) === "") onPress("")
          }}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return
            event.preventDefault()
            onPress(selectedIn(event.currentTarget))
          }}
        >
          {shown}
        </div>
      ) : (
        shown
      )}
      {pin === null ? null : (
        <button
          type="button"
          data-pin={pin}
          aria-expanded={open}
          aria-label={`Comments ${pin}`}
          className={cx("absolute right-0 top-2 flex h-5 min-w-5 cursor-pointer items-center justify-center rounded-full bg-accent px-1 font-mono text-fact text-accent-foreground", FOCUS_RING)}
          onClick={onPin}
        >
          {pin}
        </button>
      )}
      {open ? <Spot spot={block.selector} spots={spots} /> : null}
    </div>
  )
}

export function CommentablePage({
  tendy,
  page,
  body,
  bar,
  above,
  frame,
}: {
  readonly tendy: TendyId
  readonly page: PageId
  readonly body: PageBody
  readonly bar: PageBar
  readonly above: ReactNode
  readonly frame: ReactNode
}) {
  const { drafting, threads, aim, spend } = useCommenting()
  const comments = useOffered().commentPages
  const [mode, setMode] = useState(false)
  const [composing, setComposing] = useState<Composing | null>(null)
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const region = useRef<HTMLDivElement>(null)
  const blocks = useMemo(() => (body.kind === "markdown" ? blocksOf(body.markdown) : []), [body])
  const mine = threads.filter((thread) => comments && thread.tendy === tendy && thread.about.kind === "page" && thread.about.page === page)
  const open = placed(
    mine.filter((thread) => thread.resolved === null),
    (thread) => (thread.about.kind === "page" ? thread.about.on : WHOLE_PAGE_ON),
    blocks,
  )
  const drafts = placed(
    drafting.book.drafts.filter((draft) => comments && draft.tendy === tendy && draft.page === page),
    (draft) => draft.on,
    blocks,
  )
  const [seek, setSeek] = useState<ThreadId | null>(null)
  useEffect(() => {
    if (aim === null || aim.tendy !== tendy || aim.page !== page) return
    spend(aim)
    const aimed = open.find((each) => each.item.id === aim.thread)
    if (aimed === undefined) return
    setOpened((was) => new Set([...was, aimed.spot]))
    setSeek(aim.thread)
  }, [aim])
  useEffect(() => {
    if (seek === null) return
    region.current?.querySelector(`[data-thread="${CSS.escape(seek)}"]`)?.scrollIntoView?.({ block: "center" })
    setSeek(null)
  }, [seek])
  const spotKey = (spot: string): string => `${tendy}\u0000${page}\u0000${spot}`
  const pinned = blocks.filter((block) => open.some((each) => each.spot === block.selector) || drafts.some((each) => each.spot === block.selector)).map((block) => block.selector)
  
  const backTo = (spot: string): void => focusKept(region.current?.querySelector<HTMLElement>(`[data-comment-target="${spot}"]`))
  const compose = (next: Composing): void => {
    setComposing(next)
    setOpened((was) => new Set([...was, next.spot]))
  }
  const closeComposer = (spot: string): void => {
    setComposing(null)
    backTo(spot)
  }
  const onWhole = (): void => compose({ spot: WHOLE, on: { kind: "page" }, editing: null })
  const turnOn = (): void => {
    if (!comments) return
    setMode(true)
    if (body.kind !== "markdown") onWhole()
  }
  const turnOff = (): void => {
    setMode(false)
    setComposing(null)
  }

  const spots: Spots = {
    threads: open,
    drafts,
    composing,
    edit: (draft, spot) => compose({ spot, on: draft.on, editing: draft }),
    composer: (now) => (
      <Composer
        key={now.editing?.id ?? now.spot}
        composing={now}
        unsent={drafting.book.unsent.get(spotKey(now.spot)) ?? ""}
        onKeep={(words) => drafting.keepUnsent(spotKey(now.spot), words)}
        onCommit={(words) => {
          if (now.editing === null) {
            drafting.add(tendy, page, now.on, words)
            drafting.keepUnsent(spotKey(now.spot), "")
          }
          if (now.editing !== null) drafting.reword(now.editing.id, words)
          closeComposer(now.spot)
        }}
        onClose={() => closeComposer(now.spot)}
      />
    ),
  }

  const onRegionKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target)) return
    if (event.key.toLowerCase() === "m") {
      event.preventDefault()
      turnOn()
    }
    if (event.key === "Escape" && mode) {
      event.preventDefault()
      turnOff()
    }
  }
  const onArrows = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step = ARROWS.get(event.key)
    const from = event.target as HTMLElement
    if (step === undefined || !from.hasAttribute("data-comment-target")) return
    const targets = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-comment-target]")]
    const to = targets[targets.indexOf(from) + step]
    if (to === undefined) return
    event.preventDefault()
    focusKept(to)
  }

  const openCount = open.length
  const end = (
    <>
      {openCount === 0 ? null : <span className="whitespace-nowrap font-mono text-fact text-muted">{counted(openCount, "open thread")}</span>}
      {comments ? (
        <button type="button" aria-pressed={mode} className={pressClass(mode ? "primary" : "quiet")} onClick={() => (mode ? turnOff() : turnOn())}>
          <Icon name="comment" size={14} />
          Comment
        </button>
      ) : null}
    </>
  )
  const whole = mode ? (
    <div className="flex-none">
      <button type="button" data-comment-target={WHOLE} className={pressClass("ghost")} onClick={onWhole}>
        <Icon name="comment" size={14} />
        The page as a whole
      </button>
    </div>
  ) : null
  const lead = (
    <>
      {comments ? <SendLine tendy={tendy} /> : null}
      <ResolvedFold threads={mine.filter((thread) => thread.resolved !== null)} />
    </>
  )

  const overFrame =
    body.kind !== "markdown" ? (
      <div className="flex-none" onKeyDown={onArrows}>
        {whole}
        <Spot spot={WHOLE} spots={spots} />
      </div>
    ) : null

  return (
    <div ref={region} tabIndex={-1} data-commentable={page} data-comment-mode={mode ? "on" : "off"} className="flex min-h-0 flex-1 flex-col outline-none" onKeyDown={onRegionKey}>
      {bar(
        end,
        <>
          {above}
          {lead}
          {overFrame}
        </>,
      )}
      {body.kind !== "markdown" ? (
        frame
      ) : (
        <div data-page={page} className="min-h-0 flex-1 overflow-y-auto" onKeyDown={onArrows}>
          {whole}
          <Spot spot={WHOLE} spots={spots} />
          <div className={MARKDOWN_LOOK}>
            {blocks.map((block, index) => {
              const pin = pinned.indexOf(block.selector)
              return (
                <BlockShown
                  key={`${index}-${block.selector}`}
                  block={block}
                  index={index}
                  mode={mode}
                  pin={pin === -1 ? null : pin + 1}
                  open={opened.has(block.selector)}
                  spots={spots}
                  onPin={() => setOpened((was) => new Set(was.has(block.selector) ? [...was].filter((spot) => spot !== block.selector) : [...was, block.selector]))}
                  onPress={(selected) => compose({ spot: block.selector, on: { kind: "element", selector: block.selector, quote: quoteOf(block.words, selected) }, editing: null })}
                />
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

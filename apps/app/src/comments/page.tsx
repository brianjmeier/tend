import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react"

import { useOffered } from "../kit/offered"
import { commentSentence, onWords, type On, type PageBody, type PageId, type TendyId, type Thread, type ThreadId } from "../../../../packages/protocol/src/index"
import type { PageBar } from "../pages/shown"
import { cx, Icon } from "../kit/icons"
import { Loader } from "../kit/loader"
import { FOCUS_RING, Press, pressClass } from "../kit/primitives"
import { MARKDOWN_LOOK, MarkdownBlockShown } from "../transcript/markdown"
import { useCard, useCommentClaim } from "../descriptions/card"
import { useCanvasSeat } from "../descriptions/selection"
import { blocksOf, placeOn, quoteOf, type PageBlock } from "./blocks"
import { sendsAbout, type Draft } from "./book"
import { focusKept, useCommenting } from "./context"
import { ResolvedFold, ThreadShown } from "./thread"

const WHOLE_PAGE_ON: On = { kind: "page" }

const WHOLE = "page"

const LABEL_CHARS = 80

type Composing = { readonly spot: string; readonly on: On; readonly editing: Draft | null }

type Placed<T> = { readonly item: T; readonly spot: string; readonly changed: boolean }

type Picked = { readonly selector: string; readonly quote: string }

const counted = (count: number, one: string): string => (count === 1 ? `1 ${one}` : `${count} ${one}s`)

const isCommit = (event: KeyboardEvent<HTMLTextAreaElement>): boolean => event.key === "Enter" && (event.metaKey || event.ctrlKey)

const selectedIn = (element: HTMLElement): string => {
  const selection = document.getSelection()
  if (selection === null) return ""
  return element.contains(selection.anchorNode) && element.contains(selection.focusNode) ? selection.toString() : ""
}

const onOf = (draft: Draft): On => (draft.about.kind === "page" ? draft.about.on : WHOLE_PAGE_ON)

const placed = <T,>(items: readonly T[], onOfItem: (item: T) => On, blocks: readonly PageBlock[]): readonly Placed<T>[] =>
  items.map((item) => {
    const spot = placeOn(onOfItem(item), blocks)
    return spot.kind === "block" ? { item, spot: blocks[spot.index]!.selector, changed: false } : { item, spot: WHOLE, changed: spot.changed }
  })

export function Composer({ where, spot, editing, unsent, onKeep, onCommit, onClose }: {
  readonly where: string
  readonly spot: string
  readonly editing: Draft | null
  readonly unsent: string
  readonly onKeep: (words: string) => void
  readonly onCommit: (body: string) => void
  readonly onClose: () => void
}) {
  const [words, setWords] = useState(editing === null ? unsent : editing.body)
  const commit = (): void => {
    if (words.trim() !== "") onCommit(words)
  }
  return (
    <div data-composer={spot} className="flex flex-col gap-2 rounded-card border border-line-strong bg-card px-3 py-2">
      <p className="m-0 text-meta text-muted">On {where}</p>
      <textarea
        ref={focusKept}
        aria-label="Comment"
        rows={2}
        value={words}
        className="w-full resize-y rounded-press border border-input-line bg-paper px-2 py-1 text-ui text-ink"
        onChange={(event) => {
          setWords(event.target.value)
          if (editing === null) onKeep(event.target.value)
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
          {editing === null ? "Add comment" : "Keep wording"}
        </Press>
        <Press kind="ghost" icon="x" onClick={onClose}>
          Close
        </Press>
      </div>
    </div>
  )
}

export function DraftShown({ draft, onEdit }: { readonly draft: Draft; readonly onEdit: () => void }) {
  const { drafting, whoOf, naming } = useCommenting()
  return (
    <div data-draft={draft.id} className="flex flex-col gap-1 rounded-card bg-amber-wash px-3 py-2">
      <div className="flex flex-wrap items-center gap-2 text-meta">
        <span className="font-medium text-amber">Not sent</span>
        <span className="min-w-0 flex-1 text-muted">{whoOf({ kind: "tendy", tendy: draft.tendy })} reads:</span>
        <Press kind="ghost" icon="pencil" onClick={onEdit}>
          Edit
        </Press>
        <Press kind="ghost" icon="trash" onClick={() => drafting.remove(draft.id)}>
          Delete
        </Press>
      </div>
      <p className="m-0 whitespace-pre-wrap text-ui text-ink">{commentSentence(draft.about, naming(draft.tendy), draft.body)}</p>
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

export function SendLine({ tendy }: { readonly tendy: TendyId }) {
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
  targets,
  picked,
  pin,
  open,
  spots,
  onPin,
  onPick,
}: {
  readonly block: PageBlock
  readonly index: number
  readonly targets: boolean
  readonly picked: boolean
  readonly pin: number | null
  readonly open: boolean
  readonly spots: Spots
  readonly onPin: () => void
  readonly onPick: (selected: string) => void
}) {
  const shown = <MarkdownBlockShown block={block.block} index={index} drawnIn="page" />
  return (
    <div data-block={block.selector} className="relative pr-8">
      {targets ? (
        <div
          role="button"
          tabIndex={0}
          data-comment-target={block.selector}
          aria-pressed={picked}
          aria-label={`Select ${onWords({ kind: "element", selector: block.selector, quote: quoteOf(block.words, "").slice(0, LABEL_CHARS) })}`}
          className={cx(TARGET, picked && "bg-selected")}
          onClick={(event) => onPick(selectedIn(event.currentTarget))}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return
            event.preventDefault()
            onPick(selectedIn(event.currentTarget))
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
  const card = useCard()
  const seat = useCanvasSeat()
  const [composing, setComposing] = useState<Composing | null>(null)
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const [picked, setPicked] = useState<Picked | null>(null)
  const region = useRef<HTMLDivElement>(null)
  const blocks = useMemo(() => (body.kind === "markdown" ? blocksOf(body.markdown) : []), [body])
  const mine = threads.filter((thread) => comments && thread.tendy === tendy && thread.about.kind === "page" && thread.about.page === page)
  const open = placed(
    mine.filter((thread) => thread.resolved === null),
    (thread) => (thread.about.kind === "page" ? thread.about.on : WHOLE_PAGE_ON),
    blocks,
  )
  const drafts = placed(
    drafting.book.drafts.filter((draft) => comments && draft.tendy === tendy && draft.about.kind === "page" && draft.about.page === page),
    onOf,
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
  useEffect(() => {
    if (!card.selected) setComposing(null)
  }, [card.selected])
  const spotKey = (spot: string): string => `${tendy}\u0000${page}\u0000${spot}`
  const pinned = blocks.filter((block) => open.some((each) => each.spot === block.selector) || drafts.some((each) => each.spot === block.selector)).map((block) => block.selector)

  const backTo = (spot: string): void => focusKept(region.current?.querySelector<HTMLElement>(`[data-comment-target="${spot}"]`) ?? region.current?.closest<HTMLElement>("[data-card]"))
  const compose = (next: Composing): void => {
    setComposing(next)
    setOpened((was) => new Set([...was, next.spot]))
  }
  const closeComposer = (spot: string): void => {
    setComposing(null)
    backTo(spot)
  }
  useCommentClaim(card, (_how, inner) => {
    if (!comments) return
    const block = blocks.find((one) => one.selector === inner)
    if (block === undefined) return compose({ spot: WHOLE, on: WHOLE_PAGE_ON, editing: null })
    const quote = picked !== null && picked.selector === block.selector ? picked.quote : quoteOf(block.words, "")
    compose({ spot: block.selector, on: { kind: "element", selector: block.selector, quote }, editing: null })
  })

  const spots: Spots = {
    threads: open,
    drafts,
    composing,
    edit: (draft, spot) => compose({ spot, on: onOf(draft), editing: draft }),
    composer: (now) => (
      <Composer
        key={now.editing?.id ?? now.spot}
        where={onWords(now.on)}
        spot={now.spot}
        editing={now.editing}
        unsent={drafting.book.unsent.get(spotKey(now.spot)) ?? ""}
        onKeep={(words) => drafting.keepUnsent(spotKey(now.spot), words)}
        onCommit={(words) => {
          if (now.editing === null) {
            drafting.add(tendy, { kind: "page", page, on: now.on }, words)
            drafting.keepUnsent(spotKey(now.spot), "")
          }
          if (now.editing !== null) drafting.reword(now.editing.id, words)
          closeComposer(now.spot)
        }}
        onClose={() => closeComposer(now.spot)}
      />
    ),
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

  const lead = (
    <>
      {comments && seat === null ? <SendLine tendy={tendy} /> : null}
      <ResolvedFold threads={mine.filter((thread) => thread.resolved !== null)} />
    </>
  )

  return (
    <div ref={region} data-commentable={page} className="flex min-h-0 flex-1 flex-col outline-none">
      {bar(
        null,
        <>
          {above}
          {lead}
          {body.kind !== "markdown" ? <Spot spot={WHOLE} spots={spots} /> : null}
        </>,
      )}
      {body.kind !== "markdown" ? (
        frame
      ) : (
        <div data-page={page} className="min-h-0 flex-1 overflow-y-auto" onKeyDown={onArrows}>
          <Spot spot={WHOLE} spots={spots} />
          <div className={MARKDOWN_LOOK}>
            {blocks.map((block, index) => {
              const pin = pinned.indexOf(block.selector)
              return (
                <BlockShown
                  key={`${index}-${block.selector}`}
                  block={block}
                  index={index}
                  targets={comments && card.selected}
                  picked={card.inner === block.selector}
                  pin={pin === -1 ? null : pin + 1}
                  open={opened.has(block.selector)}
                  spots={spots}
                  onPin={() => setOpened((was) => new Set(was.has(block.selector) ? [...was].filter((spot) => spot !== block.selector) : [...was, block.selector]))}
                  onPick={(selected) => {
                    setPicked({ selector: block.selector, quote: quoteOf(block.words, selected) })
                    card.pick(block.selector)
                  }}
                />
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

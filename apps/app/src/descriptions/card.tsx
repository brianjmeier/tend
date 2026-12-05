import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react"
import { createPortal } from "react-dom"

import { RegionId, type CommentAbout, type Erased, type TendyId } from "../../../../packages/protocol/src/index"
import type { ProposalView } from "../../../../packages/view/src/index"
import { CardComments } from "../comments/card"
import { Dimmed } from "../comments/dots"
import { cx, Icon, type IconName } from "../kit/icons"
import { useOffered } from "../kit/offered"
import { Loader } from "../kit/loader"
import { FOCUS_RING } from "../kit/primitives"
import { Tip } from "../kit/tip"
import { KEY_ROWS, ownsLetters } from "../shell/keys"
import type { Size } from "../kit/measure"
import { useScroll, useSizeOf } from "../transcript/scroll"
import { useWords } from "../transcript/markdown"
import { useLive } from "./live"
import { CARD_WORDS_SELECT, onCardWords, SELECTED_RING, selectsWords, useCanvasSeat, useSelection, wordsSelectedIn, type CanvasSeat } from "./selection"

export type How = "pointer" | "keyboard" | "press"

export type Commenter = (how: How, inner: string | null) => void

export type StandIn = { readonly drawn: ReactNode; readonly bar: "instead" } | { readonly drawn: ReactNode; readonly bar: "with"; readonly close: () => void }

export type CardSeat = {
  readonly selected: boolean
  readonly inner: string | null
  readonly pick: (inner: string | null) => void
  readonly claim: (commenter: Commenter | null) => void
  readonly standIn: (instead: StandIn | null) => void
  readonly bar: Size | null
  readonly offerWords: (words: string | null) => void
}

const CardContext = createContext<CardSeat | null>(null)

export const useCard = (): CardSeat => {
  const seat = useContext(CardContext)
  if (seat === null) throw new Error("A drawing is commented on through the card that holds it.")
  return seat
}

export const useCardSelected = (): boolean => useContext(CardContext)?.selected ?? false

export const useCardSeat = (): CardSeat | null => useContext(CardContext)

export const useCommentClaim = (seat: CardSeat, commenter: Commenter): void => {
  const held = useRef(commenter)
  held.current = commenter
  useLayoutEffect(() => {
    seat.claim((how, inner) => held.current(how, inner))
    return () => seat.claim(null)
  }, [seat.claim])
}

export const COMMENT_WORDS = "Comment on what is selected"

const commentKey = (): string => {
  const row = KEY_ROWS.find((one) => one.words === COMMENT_WORDS)
  if (row === undefined) throw new Error("The keys table names the key that comments on the selection.")
  return row.keys.printed
}

export const COMMENT_KEY = commentKey()

const PRESSES = "button, a, input, textarea, select, label, summary, iframe, [contenteditable], [role=button]"

const landsInside = (target: EventTarget | null): boolean => target instanceof Element && target.closest("[data-comment-target], [data-spot-layer], [data-composer], [data-card-bar]") !== null

export type CardShape = {
  readonly tendy: TendyId
  readonly about: CommentAbout
  readonly name: string
  readonly proposals: readonly ProposalView[]
  readonly erases: Erased | null
  readonly as: "section" | "article" | "div"
  readonly look: string
  readonly marks: Readonly<Record<`data-${string}` | `aria-${string}`, string>>
  readonly children: ReactNode
}

const CHANGES: Readonly<Record<ProposalView["change"], (name: string) => string>> = { add: (name) => `adds "${name}"`, move: (name) => `moves "${name}" here`, remove: (name) => `removes "${name}"` }

const quoted = (names: readonly string[]): string => {
  const each = names.map((name) => `"${name}"`)
  return each.length < 2 ? each.join("") : `${each.slice(0, -1).join(", ")} and ${each.at(-1)}`
}

const pushedWords = (pushed: readonly string[]): string => (pushed.length === 0 ? "" : `, and moves ${quoted(pushed)} down`)

export const changeWords = (proposal: ProposalView, name: string): string => `${CHANGES[proposal.change](name)}${pushedWords(proposal.pushed)}`

export const regionErased = (region: string, kind: "drawn" | "region"): Erased | null => {
  const parsed = RegionId.parse(region)
  return parsed.kind === "id" ? { kind, region: parsed.id } : null
}

const erasesNow = (shape: CardShape, arranges: boolean): Erased | null => (arranges && shape.proposals.length === 0 ? shape.erases : null)

export const regionAbout = (region: string, name: string): CommentAbout => {
  const parsed = RegionId.parse(region)
  return parsed.kind === "id" ? { kind: "region", region: parsed.id } : { kind: "part", name }
}

const keyOf = (tendy: TendyId, about: CommentAbout): string => JSON.stringify([tendy, about])

const pressedOn = (target: EventTarget, card: HTMLElement): boolean => {
  const press = target instanceof Element ? target.closest(PRESSES) : null
  return press !== null && press !== card && card.contains(press)
}

const BAR_PRESS_PX = 28

const BAR_STEP_PX = 2

const BAR_FRAME_PX = 6

const barSizeOf = (presses: number): Size => ({ width: presses * BAR_PRESS_PX + (presses - 1) * BAR_STEP_PX + BAR_FRAME_PX, height: BAR_PRESS_PX + BAR_FRAME_PX })

function BarPress({ glyph, words, going, off, onPress }: { readonly glyph: IconName; readonly words: string; readonly going: boolean; readonly off: boolean; readonly onPress: (how: How) => void }) {
  return (
    <Tip text={words}>
      <button type="button" aria-label={words} aria-busy={going || undefined} disabled={off} className={cx("flex size-7 cursor-pointer items-center justify-center rounded-press text-ink hover:bg-hover disabled:cursor-default touch:size-11", FOCUS_RING)} onClick={(event) => onPress(event.detail === 0 ? "keyboard" : "pointer")}>
        {going ? <Loader /> : <Icon name={glyph} size={14} />}
      </button>
    </Tip>
  )
}

function Choices({ shape, card, onRefused }: { readonly shape: CardShape; readonly card: HTMLElement | null; readonly onRefused: (words: string | null) => void }) {
  const live = useLive()
  const [going, setGoing] = useState<{ readonly proposal: string; readonly kind: "keep" | "drop" } | null>(null)
  const acted = (proposal: ProposalView, kind: "keep" | "drop"): void => {
    onRefused(null)
    setGoing({ proposal: proposal.id, kind })
    void Promise.resolve(live.act({ kind, tendy: live.here, proposal: proposal.id }))
      .then(() => card?.focus({ preventScroll: true }))
      .catch((why: unknown) => onRefused(why instanceof Error ? why.message : String(why)))
      .finally(() => setGoing(null))
  }
  const isGoing = (proposal: ProposalView, kind: "keep" | "drop"): boolean => going !== null && going.proposal === proposal.id && going.kind === kind
  return shape.proposals.map((proposal) => (
    <span key={proposal.id} className="contents">
      <BarPress glyph="check" words={`Keep what ${proposal.by} proposed: ${changeWords(proposal, shape.name)}`} going={isGoing(proposal, "keep")} off={going !== null} onPress={() => acted(proposal, "keep")} />
      <BarPress glyph="x" words={`Drop what ${proposal.by} proposed: ${changeWords(proposal, shape.name)}`} going={isGoing(proposal, "drop")} off={going !== null} onPress={() => acted(proposal, "drop")} />
    </span>
  ))
}

const notCopied = (name: string, why: unknown): string => {
  const reason = why instanceof Error ? why.message : String(why)
  return `The words of ${name} were not copied: ${reason.endsWith(".") ? reason : `${reason}.`}`
}

function CopyWords({ name, words }: { readonly name: string; readonly words: string }) {
  const { copy, notice } = useWords()
  const copied = (): void =>
    void copy(words).then(
      () => notice({ words: `Copied the words of ${name}`, tone: "info" }),
      (why: unknown) => notice({ words: notCopied(name, why), tone: "error" }),
    )
  return <BarPress glyph="copy" going={false} off={false} words={`Copy the words of ${name}`} onPress={copied} />
}

function Erase({ shape, card, erases, onRefused }: { readonly shape: CardShape; readonly card: HTMLElement | null; readonly erases: Erased; readonly onRefused: (words: string | null) => void }) {
  const live = useLive()
  const [going, setGoing] = useState(false)
  const erased = (): void => {
    onRefused(null)
    setGoing(true)
    void Promise.resolve(live.act({ kind: "erase", tendy: shape.tendy, card: erases }))
      .then(() => card?.blur())
      .catch((why: unknown) => onRefused(why instanceof Error ? why.message : String(why)))
      .finally(() => setGoing(false))
  }
  return <BarPress glyph="trash" words={`Delete "${shape.name}"`} going={going} off={going} onPress={erased} />
}

function Bar({ shape, inner, card, seat, commentable, commenting, words, instead, size, onOwn, onComment }: { readonly shape: CardShape; readonly inner: string | null; readonly card: HTMLElement | null; readonly seat: CanvasSeat | null; readonly commentable: boolean; readonly commenting: boolean; readonly words: string | null; readonly instead: StandIn | null; readonly size: Size; readonly onOwn: (own: HTMLDivElement | null) => void; readonly onComment: (how: How) => void }) {
  const arranges = useOffered().arrangeBoards
  const [refused, setRefused] = useState<string | null>(null)
  const scroll = useScroll()
  const [composing, setComposing] = useState<HTMLDivElement | null>(null)
  const composed = useSizeOf(composing, scroll.size)
  const choosing = arranges && shape.proposals.length > 0
  const erasing = erasesNow(shape, arranges)
  const barAt = seat === null || card === null ? null : seat.barOf(card, size)
  const composerAt = seat === null || card === null ? null : seat.composerOf(card, size, composed)
  const floating = instead !== null && instead.bar === "with" ? instead.drawn : null
  const placedFloating = (): ReactNode => {
    if (floating === null || seat === null) return floating
    if (barAt === null || composerAt === null) return null
    return (
      <div ref={setComposing} data-composer-at="" className="absolute w-80" style={{ left: composerAt.left - Number(barAt.left), top: composerAt.top - Number(barAt.top), maxWidth: composerAt.maxWidth }}>
        {floating}
      </div>
    )
  }
  const toolbar = commenting ? null : (
    <div role="toolbar" aria-label={`What you can do with ${shape.name}`} className="flex items-center gap-0.5 rounded-press border border-line bg-paper p-0.5 shadow-card">
      {commentable ? <BarPress glyph="comment" going={false} off={false} words={inner === null ? `Comment on ${shape.name} (${COMMENT_KEY})` : `Comment on the block you selected in ${shape.name} (${COMMENT_KEY})`} onPress={onComment} /> : null}
      {words === null ? null : <CopyWords name={shape.name} words={words} />}
      {choosing ? <Choices shape={shape} card={card} onRefused={setRefused} /> : null}
      {erasing === null ? null : <Erase shape={shape} card={card} erases={erasing} onRefused={setRefused} />}
    </div>
  )
  const drawn = (
    <div ref={onOwn} data-card-bar={commenting ? undefined : ""} className="flex max-w-[320px] flex-col items-end gap-1">
      {instead !== null && instead.bar === "instead" ? instead.drawn : toolbar}
      {placedFloating()}
      {refused === null ? null : (
        <p role="alert" className="m-0 rounded-press border border-line bg-paper px-2 py-1 text-meta text-red shadow-card">
          {refused}
        </p>
      )}
    </div>
  )
  if (seat !== null && seat.strip !== null && instead !== null && instead.bar === "instead") return createPortal(instead.drawn, seat.strip)
  if (instead === null && (commenting || (!commentable && !choosing && erasing === null && words === null))) return null
  if (seat === null) return <div className="absolute -top-4 right-2 z-[2]">{drawn}</div>
  if (barAt === null || seat.layer === null) return null
  return createPortal(
    <>
      {seat.sheet !== null && instead !== null && instead.bar === "with" ? <Dimmed onTap={instead.close} /> : null}
      <div className="pointer-events-auto absolute" style={barAt}>
        {drawn}
      </div>
    </>,
    seat.layer,
  )
}

function Selectable({ shape }: { readonly shape: CardShape }) {
  const { selected, select, commenting } = useSelection()
  const seat = useCanvasSeat()
  const key = keyOf(shape.tendy, shape.about)
  const mine = selected !== null && selected.card === key
  const ringed = mine && !commenting
  const inner = mine ? selected.inner : null
  const element = useRef<HTMLElement | null>(null)
  const fromWordsPress = useRef(false)
  const [claimed, setClaimed] = useState<Commenter | null>(null)
  const offered = useOffered()
  const commentable = offered.commentPages && (shape.about.kind !== "page" || claimed !== null)
  const [writing, setWriting] = useState(false)
  const [instead, setInstead] = useState<StandIn | null>(null)
  const [words, setWords] = useState<string | null>(null)
  const scroll = useScroll()
  const [bar, setBar] = useState<HTMLDivElement | null>(null)
  const barSize = useSizeOf(bar, scroll.size)
  useEffect(() => {
    if (!mine) setWriting(false)
  }, [mine])
  const held = useRef(mine)
  held.current = mine
  const seated = useRef(seat)
  seated.current = seat
  useEffect(
    () => () => {
      if (!held.current) return
      select(null)
      if (document.activeElement === null || document.activeElement === document.body) seated.current?.land()
    },
    [select],
  )
  const startComment = (how: How, at: string | null): void => {
    if (claimed !== null) return claimed(how, at)
    setWriting(true)
  }
  const comment = (how: How): void => {
    if (element.current !== null) seat?.bring(element.current)
    startComment(how, inner)
  }
  const claim = useCallback((commenter: Commenter | null): void => setClaimed(() => commenter), [])
  const given: CardSeat = { selected: mine, inner, pick: (next) => select({ card: key, inner: next }), claim, standIn: setInstead, bar: bar === null ? null : barSize, offerWords: setWords }
  const presses = [commentable, words !== null, ...(offered.arrangeBoards ? shape.proposals.flatMap(() => [true, true]) : []), erasesNow(shape, offered.arrangeBoards) !== null].filter((one) => one).length
  const selecting = (card: HTMLElement): void => {
    select({ card: key, inner: null })
    if (presses > 0) seat?.roomFor(card, barSizeOf(presses))
  }
  const pressed = (event: MouseEvent<HTMLElement>): void => {
    const fromWords = fromWordsPress.current
    fromWordsPress.current = false
    if (commenting && seat !== null) return pressedToComment(event)
    if (mine || pressedOn(event.target, event.currentTarget) || (fromWords && wordsSelectedIn(event.currentTarget))) return
    selecting(event.currentTarget)
  }
  const pressedToComment = (event: MouseEvent<HTMLElement>): void => {
    if (!commentable || landsInside(event.target) || pressedOn(event.target, event.currentTarget)) return
    if (!mine) select({ card: key, inner: null })
    startComment("press", null)
  }
  const turnedOn = useRef(commenting)
  useEffect(() => {
    const was = turnedOn.current
    turnedOn.current = commenting
    if (!commenting || was || !held.current || !commentable) return
    startComment("keyboard", inner)
  }, [commenting])
  const linked = (event: MouseEvent<HTMLElement>): void => {
    if (mine || !(event.target instanceof Element) || event.target.closest("a[href]") === null) return
    event.preventDefault()
    event.stopPropagation()
    selecting(event.currentTarget)
  }
  const keyed = (event: KeyboardEvent<HTMLElement>): void => {
    if (!mine || !commentable || event.key.toLowerCase() !== "m" || event.metaKey || event.ctrlKey || event.altKey || ownsLetters(event.target)) return
    event.preventDefault()
    comment("keyboard")
  }
  const Tag = shape.as
  return (
    <CardContext.Provider value={given}>
      <Tag
        ref={(node: HTMLElement | null) => {
          element.current = node
        }}
        data-card={shape.name}
        data-selected={ringed ? "" : undefined}
        tabIndex={0}
        className={cx(shape.look, "relative rounded-card", CARD_WORDS_SELECT, FOCUS_RING, ringed && SELECTED_RING)}
        {...shape.marks}
        onFocus={(event) => {
          if (event.target !== event.currentTarget || !event.currentTarget.matches(":focus-visible")) return
          if (!mine) select({ card: key, inner: null })
          seat?.bring(event.currentTarget)
        }}
        onClickCapture={linked}
        onPointerDown={(event) => {
          fromWordsPress.current = selectsWords(event.pointerType) && onCardWords(event.target)
        }}
        onClick={pressed}
        onKeyDown={keyed}
      >
        {shape.children}
        <CardComments
          tendy={shape.tendy}
          about={shape.about}
          name={shape.name}
          writing={writing}
          card={given}
          onClose={() => {
            setWriting(false)
            element.current?.focus({ preventScroll: true })
          }}
        />
        {mine ? <Bar shape={shape} inner={inner} card={element.current} seat={seat} commentable={commentable} commenting={commenting} words={words} instead={instead} size={barSize} onOwn={setBar} onComment={comment} /> : null}
      </Tag>
    </CardContext.Provider>
  )
}

function Held({ shape }: { readonly shape: CardShape }) {
  const Tag = shape.as
  return (
    <Tag className={shape.look} {...shape.marks}>
      {shape.children}
    </Tag>
  )
}

export function Card(shape: CardShape) {
  const outer = useContext(CardContext)
  return outer === null ? <Selectable shape={shape} /> : <Held shape={shape} />
}

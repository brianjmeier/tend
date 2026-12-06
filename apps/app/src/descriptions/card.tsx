import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react"
import { createPortal } from "react-dom"

import { commentWhere, RegionId, WHOLE, type CardAbout, type Erased, type On, type TendyId } from "../../../../packages/protocol/src/index"
import type { ProposalView } from "../../../../packages/view/src/index"
import { CardComments } from "../comments/card"
import { Dimmed } from "../comments/dots"
import { onIn, selectedOn } from "../comments/element"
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

export type Commenter = (how: How, on: On) => void

export type StandIn = { readonly drawn: ReactNode; readonly bar: "instead" } | { readonly drawn: ReactNode; readonly bar: "with"; readonly beside: HTMLElement | null; readonly close: () => void }

export type CardSeat = {
  readonly selected: boolean
  readonly inner: On | null
  readonly pick: (inner: On | null) => void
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
    seat.claim((how, on) => held.current(how, on))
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

const landsInside = (target: EventTarget | null): boolean => target instanceof Element && target.closest("[data-comment-target], [data-spot-layer], [data-composer], [data-card-bar], [data-comment-pins]") !== null

export type CardShape = {
  readonly tendy: TendyId
  readonly about: CardAbout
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

export const regionAbout = (region: string, name: string): CardAbout => {
  const parsed = RegionId.parse(region)
  return parsed.kind === "id" ? { kind: "region", region: parsed.id } : { kind: "part", name }
}

const keyOf = (tendy: TendyId, about: CardAbout): string => JSON.stringify([tendy, about])

const pressedOn = (target: EventTarget, card: HTMLElement): boolean => {
  const press = target instanceof Element ? target.closest(PRESSES) : null
  return press !== null && press !== card && card.contains(press)
}

const BAR_PRESS_PX = 28

const BAR_STEP_PX = 2

const BAR_FRAME_PX = 6

const BAR_LIFT_PX = 16

const BAR_INSIDE_PX = 6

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

function Bar({ shape, commentWords, card, seat, commentable, commenting, words, instead, size, onOwn, onComment }: { readonly shape: CardShape; readonly commentWords: string; readonly card: HTMLElement | null; readonly seat: CanvasSeat | null; readonly commentable: boolean; readonly commenting: boolean; readonly words: string | null; readonly instead: StandIn | null; readonly size: Size; readonly onOwn: (own: HTMLDivElement | null) => void; readonly onComment: (how: How) => void }) {
  const arranges = useOffered().arrangeBoards
  const [refused, setRefused] = useState<string | null>(null)
  const scroll = useScroll()
  const [composing, setComposing] = useState<HTMLDivElement | null>(null)
  const composed = useSizeOf(composing, scroll.size)
  const erasing = erasesNow(shape, arranges)
  const barAt = seat === null || card === null ? null : seat.barOf(card, size)
  const beside = instead !== null && instead.bar === "with" ? instead.beside : null
  const composerAt = seat === null || card === null ? null : seat.composerOf(card, size, composed, beside)
  const floating = instead !== null && instead.bar === "with" ? instead.drawn : null
  const roomAbove = seat === null && card !== null ? scroll.roomAbove(card) : null
  const flipped = roomAbove !== null && roomAbove < BAR_LIFT_PX
  const barTop = flipped ? BAR_INSIDE_PX : -BAR_LIFT_PX
  const besideBox = seat === null && card !== null && beside !== null ? scroll.box(beside, card) : null
  const besideTop = besideBox === null ? null : Math.max(besideBox.y + besideBox.height + BAR_STEP_PX, barTop + size.height + BAR_STEP_PX)
  const placedFloating = (): ReactNode => {
    if (besideTop !== null) return null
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
      {commentable ? <BarPress glyph="comment" going={false} off={false} words={`${commentWords} (${COMMENT_KEY})`} onPress={onComment} /> : null}
      {words === null ? null : <CopyWords name={shape.name} words={words} />}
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
  if (instead === null && (commenting || (!commentable && erasing === null && words === null))) return null
  if (seat === null)
    return (
      <>
        <div data-bar-inside={flipped ? "" : undefined} className="absolute right-2 z-[2]" style={{ top: barTop }}>
          {drawn}
        </div>
        {besideTop === null ? null : (
          <div data-composer-at="" className="absolute right-2 z-[2] w-80 max-w-[calc(100%-16px)]" style={{ top: besideTop }}>
            {floating}
          </div>
        )}
      </>
    )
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

const commentWordsOf = (shape: CardShape, inner: On | null): string => (inner === null ? `Comment on ${shape.name}` : `Comment on ${commentWhere({ ...shape.about, on: inner }, shape.name)}`)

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
  const [writing, setWriting] = useState<On | null>(null)
  const [instead, setInstead] = useState<StandIn | null>(null)
  const [words, setWords] = useState<string | null>(null)
  const scroll = useScroll()
  const [bar, setBar] = useState<HTMLDivElement | null>(null)
  const barSize = useSizeOf(bar, scroll.size)
  useEffect(() => {
    if (!mine) setWriting(null)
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
  const startComment = (how: How, on: On): void => {
    if (claimed !== null) return claimed(how, on)
    setWriting(on)
  }
  const comment = (how: How): void => {
    if (element.current !== null) seat?.bring(element.current)
    startComment(how, inner ?? WHOLE)
  }
  const claim = useCallback((commenter: Commenter | null): void => setClaimed(() => commenter), [])
  const given: CardSeat = { selected: mine, inner, pick: (next) => select({ card: key, inner: next }), claim, standIn: setInstead, bar: bar === null ? null : barSize, offerWords: setWords }
  const presses = [commentable, words !== null, erasesNow(shape, offered.arrangeBoards) !== null].filter((one) => one).length
  const selecting = (card: HTMLElement): void => {
    select({ card: key, inner: null })
    if (presses > 0) seat?.roomFor(card, barSizeOf(presses))
  }
  const inWords = (card: HTMLElement): void => {
    const on = selectedOn(card)
    if (!mine || JSON.stringify(on) !== JSON.stringify(inner)) select({ card: key, inner: on })
  }
  const wordsHeld = useRef(inWords)
  wordsHeld.current = inWords
  useEffect(() => {
    const changed = (): void => {
      const card = element.current
      if (card === null || fromWordsPress.current || ownsLetters(document.activeElement) || !wordsSelectedIn(card)) return
      wordsHeld.current(card)
    }
    document.addEventListener("selectionchange", changed)
    return () => document.removeEventListener("selectionchange", changed)
  }, [])
  const pressed = (event: MouseEvent<HTMLElement>): void => {
    const fromWords = fromWordsPress.current
    fromWordsPress.current = false
    if (commenting && seat !== null) return pressedToComment(event)
    if (pressedOn(event.target, event.currentTarget)) return
    if (fromWords && wordsSelectedIn(event.currentTarget)) return inWords(event.currentTarget)
    if (!mine) return selecting(event.currentTarget)
    if (inner !== null) select({ card: key, inner: null })
  }
  const pressedTo = (event: MouseEvent<HTMLElement>): On => (event.target instanceof Node ? onIn(event.currentTarget, event.target, "") : WHOLE)
  const pressedToComment = (event: MouseEvent<HTMLElement>): void => {
    if (!commentable || landsInside(event.target) || pressedOn(event.target, event.currentTarget)) return
    const on = pressedTo(event)
    select({ card: key, inner: on.kind === "element" ? on : null })
    startComment("press", on)
  }
  const turnedOn = useRef(commenting)
  useEffect(() => {
    const was = turnedOn.current
    turnedOn.current = commenting
    if (!commenting || was || !held.current || !commentable) return
    startComment("keyboard", inner ?? WHOLE)
  }, [commenting])
  const pressCommented = (event: MouseEvent<HTMLElement>): void => {
    if (!commenting || seat === null || !commentable || claimed !== null || landsInside(event.target) || !pressedOn(event.target, event.currentTarget)) return linked(event)
    event.preventDefault()
    event.stopPropagation()
    const on = pressedTo(event)
    select({ card: key, inner: on.kind === "element" ? on : null })
    startComment("press", on)
  }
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
        onClickCapture={pressCommented}
        onPointerDown={(event) => {
          fromWordsPress.current = selectsWords(event.pointerType) && onCardWords(event.target)
        }}
        onClick={pressed}
        onKeyDown={keyed}
      >
        {shape.children}
        <CardComments
          tendy={shape.tendy}
          of={shape.about}
          name={shape.name}
          writing={writing}
          card={given}
          cardElement={() => element.current}
          onClose={() => {
            setWriting(null)
            element.current?.focus({ preventScroll: true })
          }}
        />
        {mine ? <Bar shape={shape} commentWords={commentWordsOf(shape, inner)} card={element.current} seat={seat} commentable={commentable} commenting={commenting} words={words} instead={instead} size={barSize} onOwn={setBar} onComment={comment} /> : null}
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

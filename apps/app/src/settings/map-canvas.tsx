import { useEffect, useId, useLayoutEffect, useMemo, useState, type ReactNode } from "react"

import type { CardId, Place } from "../../../../packages/protocol/src/index"
import { cx, Icon } from "../kit/icons"
import { following } from "../kit/follow"
import type { Measure, Size } from "../kit/measure"
import { MenuPress, type MenuEntry } from "../kit/menu"
import { ARROW_WAYS, arrowStep, CARRY_SLOP, FOCUS_RING } from "../kit/primitives"
import { CARD_HEIGHT, CARD_WIDTH, keptPlace, restoreSentence } from "./fallback-map"
import { layout, stretchOf, type Measured } from "./map-layout"

const LIST_UNDER = 400

const WELL_PAD = 12

export type CanvasCard = {
  readonly id: CardId
  readonly at: Place
  readonly words: string
  readonly face: ReactNode
  readonly menu: ((move: (() => void) | null) => readonly MenuEntry[]) | null
  readonly restore: readonly string[]
  readonly proposed: boolean
}

export type CanvasLine = { readonly from: CardId; readonly to: CardId; readonly words: string; readonly press: string; readonly sentence: string; readonly open: (() => void) | null; readonly proposed: boolean }

export type Drawing = { readonly name: string; readonly start: CardId | null; readonly cards: readonly CanvasCard[]; readonly lines: readonly CanvasLine[] }

export type DrawActs = { readonly place: (id: CardId, at: Place) => void; readonly connect: (from: CardId, to: CardId) => void } | null

const CARD_BOX = "flex min-h-[52px] items-center rounded-press border px-2 py-1.5"

const toneOf = (card: CanvasCard): string => (card.proposed ? "border-board-accent bg-card bg-[linear-gradient(var(--color-board-accent-wash),var(--color-board-accent-wash))]" : "border-line-strong bg-card")

const pressWords = (drawing: Drawing, card: CanvasCard): string => `${drawing.start === card.id ? "Starts here: " : ""}${card.words}`

const describedOf = (drawing: Drawing, card: CanvasCard): string => {
  const said = [...drawing.lines.filter((line) => line.from === card.id).map((line) => line.sentence), ...(card.restore.length === 0 ? [] : [restoreSentence(card.restore)])]
  return said.length === 0 ? "No line leaves this card." : `${said.join(". ")}.`
}

function CardPress({ drawing, card, move }: { readonly drawing: Drawing; readonly card: CanvasCard; readonly move: (() => void) | null }) {
  const described = useId()
  return (
    <>
      <span id={described} hidden>
        {describedOf(drawing, card)}
      </span>
      {card.menu === null ? (
        <div data-card={card.id} aria-describedby={described} className={cx(CARD_BOX, toneOf(card), "w-full")}>
          {card.face}
        </div>
      ) : (
        <MenuPress items={card.menu(move)} label={pressWords(drawing, card)} menuLabel={`Card ${card.words}`} describedBy={described} width={220} className={cx(CARD_BOX, toneOf(card), "w-full cursor-pointer hover:bg-hover", FOCUS_RING)}>
          {card.face}
        </MenuPress>
      )}
    </>
  )
}

type Moving = { readonly card: CanvasCard; readonly at: Place }

type Pointer = { readonly button: number; readonly clientX: number; readonly clientY: number }

const useCarry = (shownOf: (card: CanvasCard) => Place, onPlace: (card: CanvasCard, at: Place) => void) => {
  const [carry, setCarry] = useState<Moving | null>(null)
  const lift = (card: CanvasCard, event: Pointer): void => {
    if (event.button !== 0) return
    const from = { x: event.clientX, y: event.clientY }
    const shown = shownOf(card)
    const placed = (to: Pointer): Place => ({ x: shown.x + to.clientX - from.x, y: shown.y + to.clientY - from.y })
    const kept = (to: Pointer): Place => keptPlace({ x: shown.x + to.clientX - from.x, y: card.at.y + to.clientY - from.y })
    const far = (to: Pointer): boolean => Math.hypot(to.clientX - from.x, to.clientY - from.y) >= CARRY_SLOP
    following(
      (moved) => {
        if (far(moved)) setCarry({ card, at: placed(moved) })
      },
      (landed) => {
        setCarry(null)
        if (far(landed)) onPlace(card, kept(landed))
      },
      () => setCarry(null),
    )
  }
  return { carry, lift }
}

function MovingCard({ moving, onMove, onDone }: { readonly moving: Moving; readonly onMove: (at: Place) => void; readonly onDone: (keep: boolean) => void }) {
  const words = moving.card.words
  return (
    <div
      role="application"
      aria-label={`Moving ${words}`}
      tabIndex={0}
      ref={(element) => element?.focus()}
      className={cx(CARD_BOX, toneOf(moving.card), "outline-2 outline-accent")}
      onBlur={() => onDone(false)}
      onKeyDown={(event) => {
        const arrow = ARROW_WAYS[event.key]
        if (event.key === "Enter" || event.key === "Escape") onDone(event.key === "Enter")
        if (arrow === undefined) return
        event.preventDefault()
        const step = arrowStep(event.shiftKey)
        onMove({ x: Math.max(0, moving.at.x + arrow.x * step), y: Math.max(0, moving.at.y + arrow.y * step) })
      }}
    >
      {moving.card.face}
      <span aria-live="polite" className="sr-only">{`${words} is ${moving.at.x} across and ${moving.at.y} down`}</span>
    </div>
  )
}

const LABEL = "relative block w-max max-w-[72px] rounded-press px-1 text-center text-fact leading-tight [overflow-wrap:anywhere]"

const wordsTone = (line: CanvasLine): string => (line.proposed ? "text-board-accent" : "text-muted")

function LineLabel({ line }: { readonly line: CanvasLine }) {
  if (line.open === null)
    return (
      <span data-line-label="" data-label-words="" data-proposed={line.proposed ? "" : undefined} className={cx(LABEL, wordsTone(line))}>
        {line.words}
      </span>
    )
  return (
    <button type="button" data-line-label="" data-label-words="" data-proposed={line.proposed ? "" : undefined} aria-label={line.press} className={cx(LABEL, wordsTone(line), "group/line cursor-pointer hover:text-ink", FOCUS_RING)} onClick={line.open}>
      <span aria-hidden="true" className="absolute -left-3 top-1/2 hidden -translate-y-1/2 group-hover/line:block group-focus-visible/line:block">
        <Icon name="pencil" size={10} />
      </span>
      {line.words}
    </button>
  )
}

type Sizes = { readonly cards: ReadonlyMap<CardId, number>; readonly words: ReadonlyMap<string, Size> }

const UNMEASURED: Sizes = { cards: new Map(), words: new Map() }

const NO_SIZE: Size = { width: 0, height: 0 }

const measuredOf = (sizes: Sizes): Measured => ({ tall: (id) => sizes.cards.get(id) ?? CARD_HEIGHT, words: (text) => sizes.words.get(text) ?? NO_SIZE })

const sizesIn = (frame: HTMLElement, measure: Measure): Sizes => ({
  cards: new Map([...frame.querySelectorAll<HTMLElement>("[data-card-at]")].map((one) => [one.getAttribute("data-card-at") as CardId, measure.size(one).height])),
  words: new Map([...frame.querySelectorAll<HTMLElement>("[data-label-words]")].map((one) => [one.textContent ?? "", measure.size(one)])),
})

const sameSizes = (a: Sizes, b: Sizes): boolean => JSON.stringify([[...a.cards], [...a.words]]) === JSON.stringify([[...b.cards], [...b.words]])

const useSizes = (frame: HTMLDivElement | null, measure: Measure, cards: readonly CardId[]): Sizes => {
  const [sizes, setSizes] = useState<Sizes>(UNMEASURED)
  const [, setChanges] = useState(0)
  useLayoutEffect(() => {
    if (frame === null) return
    const next = sizesIn(frame, measure)
    setSizes((now) => (sameSizes(now, next) ? now : next))
  })
  const watched = JSON.stringify(cards)
  useEffect(() => {
    if (frame === null) return undefined
    const stops = [...frame.querySelectorAll<HTMLElement>("[data-card-at]")].map((one) => measure.resized(one, () => setChanges((count) => count + 1)))
    return () => stops.forEach((stop) => stop())
  }, [frame, measure, watched])
  return sizes
}

const HANDLE = "absolute touch-none opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 touch:opacity-100"

const heldOf = (carry: Moving | null, moving: Moving | null, shownOf: (card: CanvasCard) => Place): { readonly id: CardId; readonly at: Place } | null => {
  if (carry !== null) return { id: carry.card.id, at: carry.at }
  if (moving === null) return null
  const shown = shownOf(moving.card)
  return { id: moving.card.id, at: { x: shown.x + moving.at.x - moving.card.at.x, y: shown.y + moving.at.y - moving.card.at.y } }
}

function MapCanvas({ drawing, width, acts, measure }: { readonly drawing: Drawing; readonly width: number; readonly acts: DrawActs; readonly measure: Measure }) {
  const marker = useId()
  const [moving, setMoving] = useState<Moving | null>(null)
  const [frame, setFrame] = useState<HTMLDivElement | null>(null)
  const keptCards = drawing.cards.map((card) => ({ id: card.id, at: card.at }))
  const laidLines = drawing.lines.map((line) => ({ from: line.from, to: line.to, words: line.words }))
  const sizes = useSizes(frame, measure, keptCards.map((card) => card.id))
  const measured = measuredOf(sizes)
  const shape = JSON.stringify([keptCards, laidLines, width, [...sizes.cards], [...sizes.words]])
  const extra = useMemo(() => stretchOf(keptCards, laidLines, width, measured), [shape])
  const still = useMemo(() => layout(keptCards, laidLines, width, null, extra, measured), [shape])
  const shownOf = (card: CanvasCard): Place => still.cards.get(card.id) ?? card.at
  const { carry, lift } = useCarry(shownOf, (card, at) => acts?.place(card.id, at))
  const held = heldOf(carry, moving, shownOf)
  const laid = held === null ? still : layout(keptCards, laidLines, width, held, extra, measured)
  const shownAt = (card: CanvasCard): Place => laid.cards.get(card.id) ?? card.at
  const [pulling, setPulling] = useState<{ readonly from: Place; readonly to: Place } | null>(null)
  const pull = (card: CanvasCard, event: Pointer): void => {
    if (event.button !== 0 || frame === null || acts === null) return
    const box = frame.getBoundingClientRect()
    const within = (at: Pointer): Place => ({ x: at.clientX - box.left, y: at.clientY - box.top })
    const shown = shownAt(card)
    const from = { x: shown.x + CARD_WIDTH, y: shown.y + measured.tall(card.id) / 2 }
    following(
      (moved) => setPulling({ from, to: within(moved) }),
      (landed) => {
        setPulling(null)
        const at = within(landed)
        const onto = drawing.cards.find((one) => {
          const place = shownAt(one)
          return one.id !== card.id && at.x >= place.x && at.x <= place.x + CARD_WIDTH && at.y >= place.y && at.y <= place.y + measured.tall(one.id)
        })
        if (onto !== undefined) acts.connect(card.id, onto.id)
      },
      () => setPulling(null),
    )
  }
  const moveOf = (card: CanvasCard): (() => void) | null => (acts === null ? null : () => setMoving({ card, at: card.at }))
  return (
    <div data-canvas-scroll="" className="overflow-x-auto" style={{ padding: WELL_PAD }}>
      <div ref={setFrame} data-canvas="" role="group" aria-label={`Fallback map ${drawing.name}`} className="relative select-none" style={{ width: laid.width, height: laid.height }}>
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 text-line-strong" width={laid.width} height={laid.height}>
          <defs>
            {(["line", "proposed"] as const).map((tone) => (
              <marker key={tone} id={`${marker}-${tone}`} viewBox="0 0 6 6" refX="5.5" refY="3" markerWidth="6" markerHeight="6" orient="auto-start-reverse" className={tone === "proposed" ? "text-board-accent" : undefined}>
                <path d="M 0 0 L 6 3 L 0 6 z" fill="currentColor" />
              </marker>
            ))}
          </defs>
          {laid.lines.map((one, at) => {
            if (one === null) return null
            const proposed = drawing.lines[at]!.proposed
            return <path key={at} data-line={at} d={one.path} fill="none" stroke="currentColor" strokeWidth="1.5" markerEnd={`url(#${marker}-${proposed ? "proposed" : "line"})`} className={proposed ? "text-board-accent" : undefined} />
          })}
          {pulling === null ? null : <path d={`M ${pulling.from.x} ${pulling.from.y} L ${pulling.to.x} ${pulling.to.y}`} fill="none" stroke="currentColor" strokeWidth="1.5" markerEnd={`url(#${marker}-line)`} />}
        </svg>
        {drawing.cards.map((card) => {
          const at = shownAt(card)
          return (
            <div key={card.id} data-card-at={card.id} data-proposed={card.proposed ? "" : undefined} className="group absolute" style={{ left: at.x, top: at.y, width: CARD_WIDTH }}>
              {moving !== null && moving.card.id === card.id ? (
                <MovingCard
                  moving={moving}
                  onMove={(next) => setMoving({ card, at: next })}
                  onDone={(keep) => {
                    setMoving(null)
                    if (keep) acts?.place(card.id, moving.at)
                  }}
                />
              ) : (
                <CardPress drawing={drawing} card={card} move={moveOf(card)} />
              )}
              {drawing.start === card.id ? (
                <span data-starts="" aria-hidden="true" className="absolute -left-3 top-1/2 flex -translate-y-1/2 text-accent">
                  <Icon name="play" size={9} />
                </span>
              ) : null}
              {acts === null ? null : (
                <>
                  <span data-grip="" aria-hidden="true" className={cx(HANDLE, "-right-2 -top-2 cursor-grab rounded-full border border-line bg-paper p-0.5 text-muted hover:bg-hover")} onPointerDown={(event) => lift(card, event)}>
                    <Icon name="grip" size={12} />
                  </span>
                  <span data-connect="" aria-hidden="true" className={cx(HANDLE, "-right-2.5 top-1/2 -translate-y-1/2 cursor-crosshair rounded-full border border-line bg-paper p-1 text-muted hover:bg-hover")} onPointerDown={(event) => pull(card, event)}>
                    <Icon name="right" size={10} />
                  </span>
                </>
              )}
            </div>
          )
        })}
        {laid.lines.map((one, at) =>
          one === null ? null : (
            <div key={at} data-label-at="" className="absolute" style={{ left: one.spot.x, top: one.spot.y, width: one.spot.width, height: one.spot.height }}>
              <LineLabel line={drawing.lines[at]!} />
            </div>
          ),
        )}
      </div>
    </div>
  )
}

function MapList({ drawing }: { readonly drawing: Drawing }) {
  return (
    <ol data-map-list="" aria-label={`Fallback map ${drawing.name}`} className="m-0 flex list-none flex-col gap-2 p-0">
      {drawing.cards.map((card) => (
        <li key={card.id} data-card-row={card.id} className="flex flex-col gap-1">
          <CardPress drawing={drawing} card={card} move={null} />
          {drawing.lines
            .filter((line) => line.from === card.id)
            .map((line, at) =>
              line.open === null ? (
                <p key={at} data-line-sentence="" className="m-0 pl-3 text-meta text-muted">
                  {line.sentence}
                </p>
              ) : (
                <button key={at} type="button" data-line-sentence="" aria-label={line.press} className={cx("ml-3 flex min-h-10 touch:min-h-11 cursor-pointer items-center gap-1 rounded-press border-0 bg-transparent px-1 text-left text-meta text-muted hover:bg-hover", FOCUS_RING)} onClick={line.open}>
                  <Icon name="pencil" size={10} />
                  {line.sentence}
                </button>
              ),
            )}
          {card.restore.length === 0 ? null : (
            <p data-restore-sentence="" className="m-0 flex items-center gap-1 pl-3 text-meta text-muted">
              <Icon name="up" size={10} />
              {restoreSentence(card.restore)}
            </p>
          )}
        </li>
      ))}
    </ol>
  )
}

const useWidth = (measure: Measure): { readonly ref: (element: HTMLDivElement | null) => void; readonly width: number } => {
  const [element, setElement] = useState<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    if (element === null) return undefined
    setWidth(measure.size(element).width)
    return measure.resized(element, () => setWidth(measure.size(element).width))
  }, [element, measure])
  return { ref: setElement, width }
}

const WELL = "min-w-0 rounded-row bg-paper bg-[radial-gradient(var(--color-line)_1px,transparent_1px)] bg-size-[14px_14px]"

export function MapDrawing({ drawing, acts, measure }: { readonly drawing: Drawing; readonly acts: DrawActs; readonly measure: Measure }) {
  const { ref, width } = useWidth(measure)
  return (
    <div ref={ref} data-canvas-well="" className={WELL}>
      {width < LIST_UNDER ? (
        <div style={{ padding: WELL_PAD }}>
          <MapList drawing={drawing} />
        </div>
      ) : (
        <MapCanvas drawing={drawing} width={width - WELL_PAD * 2} acts={acts} measure={measure} />
      )}
    </div>
  )
}

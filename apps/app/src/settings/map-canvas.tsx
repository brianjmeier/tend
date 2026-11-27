import { useEffect, useId, useMemo, useState, type ReactNode } from "react"

import type { CardId, Place } from "../../../../packages/protocol/src/index"
import { cx, Icon } from "../kit/icons"
import { MenuPress, type MenuEntry } from "../kit/menu"
import { CARRY_SLOP, FOCUS_RING } from "../kit/primitives"
import { useScroll } from "../transcript/scroll"
import { CARD_HEIGHT, CARD_WIDTH, keptPlace, restoreSentence } from "./fallback-map"
import { layout, stretchOf } from "./map-layout"

export const LIST_UNDER = 400

export type CanvasCard = {
  readonly id: CardId
  readonly at: Place
  readonly words: string
  readonly face: ReactNode
  readonly menu: ((move: (() => void) | null) => readonly MenuEntry[]) | null
  readonly restore: readonly string[]
}

export type CanvasLine = { readonly from: CardId; readonly to: CardId; readonly words: string; readonly press: string; readonly sentence: string; readonly open: (() => void) | null }

export type Drawing = { readonly name: string; readonly start: CardId | null; readonly cards: readonly CanvasCard[]; readonly lines: readonly CanvasLine[] }

export type DrawActs = { readonly place: (id: CardId, at: Place) => void; readonly connect: (from: CardId, to: CardId) => void } | null

const CARD_BOX = "rounded-card border border-line bg-card px-2.5 py-2 shadow-card"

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
        <div data-card={card.id} aria-describedby={described} className={cx(CARD_BOX, "w-full")}>
          {card.face}
        </div>
      ) : (
        <MenuPress items={card.menu(move)} label={pressWords(drawing, card)} menuLabel={`Card ${card.words}`} describedBy={described} width={220} className={cx(CARD_BOX, "flex w-full cursor-pointer hover:bg-hover", FOCUS_RING)}>
          {card.face}
        </MenuPress>
      )}
    </>
  )
}

type Moving = { readonly card: CanvasCard; readonly at: Place }

const STEP = 8
const BIG_STEP = 40

const ARROWS: Readonly<Record<string, Place>> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } }

type Pointer = { readonly button: number; readonly clientX: number; readonly clientY: number }

const following = (onMove: (event: PointerEvent) => void, onLand: (event: PointerEvent) => void): void => {
  const land = (landed: PointerEvent): void => {
    window.removeEventListener("pointermove", onMove)
    window.removeEventListener("pointerup", land)
    onLand(landed)
  }
  window.addEventListener("pointermove", onMove)
  window.addEventListener("pointerup", land)
}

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
      className={cx(CARD_BOX, "outline-2 outline-accent")}
      onKeyDown={(event) => {
        const arrow = ARROWS[event.key]
        if (event.key === "Enter" || event.key === "Escape") onDone(event.key === "Enter")
        if (arrow === undefined) return
        event.preventDefault()
        const step = event.shiftKey ? BIG_STEP : STEP
        onMove({ x: Math.max(0, moving.at.x + arrow.x * step), y: Math.max(0, moving.at.y + arrow.y * step) })
      }}
    >
      {moving.card.face}
      <span aria-live="polite" className="sr-only">{`${words} is ${moving.at.x} across and ${moving.at.y} down`}</span>
    </div>
  )
}

const LABEL = "h-full w-full rounded-press border border-line bg-paper px-1.5 py-0.5 text-center text-fact text-ink [overflow-wrap:anywhere]"

function LineLabel({ line }: { readonly line: CanvasLine }) {
  if (line.open === null)
    return (
      <span data-line-label="" className={cx(LABEL, "block")}>
        {line.words}
      </span>
    )
  return (
    <button type="button" data-line-label="" aria-label={line.press} className={cx(LABEL, "block cursor-pointer hover:bg-hover", FOCUS_RING)} onClick={line.open}>
      {line.words}
    </button>
  )
}

const RESTORE_LABEL = "flex h-full w-full items-center justify-center px-1 text-center text-fact text-muted [overflow-wrap:anywhere]"

function MapCanvas({ drawing, width, acts }: { readonly drawing: Drawing; readonly width: number; readonly acts: DrawActs }) {
  const marker = useId()
  const [moving, setMoving] = useState<Moving | null>(null)
  const keptCards = drawing.cards.map((card) => ({ id: card.id, at: card.at }))
  const laidLines = drawing.lines.map((line) => ({ from: line.from, to: line.to, words: line.words }))
  const restores = drawing.cards.map((card) => ({ card: card.id, words: card.restore }))
  const shape = JSON.stringify([keptCards, laidLines, restores, width])
  const extra = useMemo(() => stretchOf(keptCards, laidLines, restores, width), [shape])
  const placedCards = moving === null ? keptCards : keptCards.map((card) => (card.id === moving.card.id ? { id: card.id, at: moving.at } : card))
  const still = layout(placedCards, laidLines, restores, width, null, extra)
  const shownOf = (card: CanvasCard): Place => still.cards.get(card.id) ?? card.at
  const { carry, lift } = useCarry(shownOf, (card, at) => acts?.place(card.id, at))
  const laid = carry === null ? still : layout(placedCards, laidLines, restores, width, { id: carry.card.id, at: carry.at }, extra)
  const shownAt = (card: CanvasCard): Place => laid.cards.get(card.id) ?? card.at
  const [frame, setFrame] = useState<HTMLDivElement | null>(null)
  const [pulling, setPulling] = useState<{ readonly from: Place; readonly to: Place } | null>(null)
  const pull = (card: CanvasCard, event: Pointer): void => {
    if (event.button !== 0 || frame === null || acts === null) return
    const box = frame.getBoundingClientRect()
    const within = (at: Pointer): Place => ({ x: at.clientX - box.left, y: at.clientY - box.top })
    const shown = shownAt(card)
    const from = { x: shown.x + CARD_WIDTH / 2, y: shown.y + CARD_HEIGHT }
    following(
      (moved) => setPulling({ from, to: within(moved) }),
      (landed) => {
        setPulling(null)
        const at = within(landed)
        const onto = drawing.cards.find((one) => {
          const place = shownAt(one)
          return one.id !== card.id && at.x >= place.x && at.x <= place.x + CARD_WIDTH && at.y >= place.y && at.y <= place.y + CARD_HEIGHT
        })
        if (onto !== undefined) acts.connect(card.id, onto.id)
      },
    )
  }
  const movable = acts === null ? null : (card: CanvasCard) => () => setMoving({ card, at: card.at })
  return (
    <div data-canvas-scroll="" className="overflow-x-auto overflow-y-hidden">
      <div ref={setFrame} data-canvas="" role="group" aria-label={`Fallback map ${drawing.name}`} className="relative select-none" style={{ width: laid.width, height: laid.height }}>
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 text-muted" width={laid.width} height={laid.height}>
          <defs>
            <marker id={marker} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
              <path d="M 0 0 L 8 4 L 0 8 z" fill="currentColor" />
            </marker>
            <marker id={`${marker}-in`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="10" markerHeight="10" orient="auto-start-reverse">
              <path d="M 1 1 L 9 5 L 1 9" fill="none" stroke="currentColor" strokeWidth="1.5" />
            </marker>
          </defs>
          {laid.lines.map((one, at) => (one === null ? null : <path key={at} data-line={at} d={one.path} fill="none" stroke="currentColor" strokeWidth="1.5" markerEnd={`url(#${marker})`} />))}
          {laid.restores.map((one) => (
            <path key={`${one.card}-${one.words}`} data-restore={one.card} d={one.path} fill="none" stroke="currentColor" strokeWidth="1.5" markerEnd={`url(#${marker}-in)`} />
          ))}
          {pulling === null ? null : <path d={`M ${pulling.from.x} ${pulling.from.y} L ${pulling.to.x} ${pulling.to.y}`} fill="none" stroke="currentColor" strokeWidth="1.5" markerEnd={`url(#${marker})`} />}
        </svg>
        {drawing.cards.map((card) => {
          const at = shownAt(card)
          return (
            <div key={card.id} data-card-at={card.id} className="absolute [&>button]:min-h-26 [&>div]:min-h-26" style={{ left: at.x, top: at.y, width: CARD_WIDTH }}>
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
                <CardPress drawing={drawing} card={card} move={movable === null ? null : movable(card)} />
              )}
              {acts === null ? null : (
                <>
                  <span data-grip="" aria-hidden="true" className="absolute bottom-1 right-1 cursor-grab touch-none rounded-press p-0.5 text-faint hover:bg-hover" onPointerDown={(event) => lift(card, event)}>
                    <Icon name="grip" size={12} />
                  </span>
                  <span data-connect="" aria-hidden="true" className="absolute -bottom-2.5 left-1/2 -translate-x-1/2 cursor-crosshair touch-none rounded-full border border-line bg-paper p-1 text-muted hover:bg-hover" onPointerDown={(event) => pull(card, event)}>
                    <Icon name="down" size={10} />
                  </span>
                </>
              )}
            </div>
          )
        })}
        {laid.restores.map((one) => (
          <div key={`${one.card}-${one.words}`} data-label-at="" data-restore-label={one.card} className={cx("absolute", RESTORE_LABEL)} style={{ left: one.spot.x, top: one.spot.y, width: one.spot.width, height: one.spot.height }}>
            {one.words}
          </div>
        ))}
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
                <button key={at} type="button" data-line-sentence="" aria-label={line.press} className={cx("ml-3 cursor-pointer rounded-press border-0 bg-transparent px-1 text-left text-meta text-muted hover:bg-hover", FOCUS_RING)} onClick={line.open}>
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

const useWidth = (): { readonly ref: (element: HTMLDivElement | null) => void; readonly width: number } => {
  const scroll = useScroll()
  const [element, setElement] = useState<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    if (element === null) return undefined
    setWidth(scroll.width(element))
    return scroll.resized(element, () => setWidth(scroll.width(element)))
  }, [element, scroll])
  return { ref: setElement, width }
}

export function MapDrawing({ drawing, acts, onWidth }: { readonly drawing: Drawing; readonly acts: DrawActs; readonly onWidth: (listed: boolean) => void }) {
  const { ref, width } = useWidth()
  const listed = width < LIST_UNDER
  useEffect(() => onWidth(listed), [listed, onWidth])
  return (
    <div ref={ref} className="pt-2">
      {listed ? <MapList drawing={drawing} /> : <MapCanvas drawing={drawing} width={width} acts={acts} />}
    </div>
  )
}

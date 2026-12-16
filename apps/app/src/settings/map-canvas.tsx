import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useState, type ReactNode } from "react"

import type { CardId, Place } from "../../../../packages/protocol/src/index"
import { cx, Icon } from "../kit/icons"
import { Tip } from "../kit/tip"
import { following } from "../kit/follow"
import type { Measure } from "../kit/measure"
import { MenuPress, type MenuEntry } from "../kit/menu"
import { ARROW_WAYS, arrowStep, CARRY_SLOP, FOCUS_RING } from "../kit/primitives"
import { CARD_HEIGHT, CARD_WIDTH, keptPlace, restoreSentence } from "./fallback-map"
import { drawnAcross, keptAcross, layout, type Measured } from "./map-layout"

const WELL_PAD = 12

const START_PAD = 20

export type CanvasCard = {
  readonly id: CardId
  readonly at: Place
  readonly words: string
  readonly face: ReactNode
  readonly menu: ((move: (() => void) | null) => readonly MenuEntry[]) | null
  readonly restore: readonly string[]
  readonly proposed: boolean
}

export type CanvasLine = { readonly from: CardId; readonly to: CardId; readonly press: string; readonly sentence: string; readonly open: (() => void) | null; readonly proposed: boolean }

export type Drawing = { readonly name: string; readonly start: CardId | null; readonly cards: readonly CanvasCard[]; readonly lines: readonly CanvasLine[] }

export type DrawActs = { readonly place: (id: CardId, at: Place) => void; readonly connect: (from: CardId, to: CardId) => void } | null

const CARD_BOX = "flex min-h-[52px] min-w-0 items-center rounded-press border px-2.5 py-2"

const padOf = (drawing: Drawing): number => (drawing.start === null ? WELL_PAD : START_PAD)

const linesOf = (drawing: Drawing): readonly { readonly from: CardId; readonly to: CardId }[] => drawing.lines.map((line) => ({ from: line.from, to: line.to }))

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
    const kept = (to: Pointer): Place => keptPlace({ x: keptAcross(shown.x + to.clientX - from.x), y: card.at.y + to.clientY - from.y })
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

const MARKER_TONES = { line: undefined, proposed: "text-board-accent", pointed: "text-ink" } as const

const toneOfLine = (line: CanvasLine, pointed: boolean): keyof typeof MARKER_TONES => {
  if (pointed) return "pointed"
  return line.proposed ? "proposed" : "line"
}

const lineTone = (line: CanvasLine): string => (line.proposed ? "text-board-accent" : "text-muted")

type Sizes = ReadonlyMap<CardId, number>

const UNMEASURED: Sizes = new Map()

const measuredOf = (sizes: Sizes): Measured => ({ tall: (id) => sizes.get(id) ?? CARD_HEIGHT })

const sizesIn = (frame: HTMLElement, measure: Measure): Sizes => new Map([...frame.querySelectorAll<HTMLElement>("[data-card-at]")].map((one) => [one.getAttribute("data-card-at") as CardId, measure.size(one).height]))

const sameSizes = (a: Sizes, b: Sizes): boolean => JSON.stringify([...a]) === JSON.stringify([...b])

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
  return { id: moving.card.id, at: { x: shown.x + drawnAcross(moving.at.x - moving.card.at.x), y: shown.y + moving.at.y - moving.card.at.y } }
}

function MapCanvas({ drawing, width, acts, measure }: { readonly drawing: Drawing; readonly width: number; readonly acts: DrawActs; readonly measure: Measure }) {
  const marker = useId()
  const [moving, setMoving] = useState<Moving | null>(null)
  const [frame, setFrame] = useState<HTMLDivElement | null>(null)
  const keptCards = drawing.cards.map((card) => ({ id: card.id, at: card.at }))
  const laidLines = linesOf(drawing)
  const sizes = useSizes(frame, measure, keptCards.map((card) => card.id))
  const measured = measuredOf(sizes)
  const shape = JSON.stringify([keptCards, laidLines, width, [...sizes]])
  const still = useMemo(() => layout(keptCards, laidLines, width, null, measured), [shape])
  const shownOf = (card: CanvasCard): Place => still.cards.get(card.id) ?? card.at
  const { carry, lift } = useCarry(shownOf, (card, at) => acts?.place(card.id, at))
  const held = heldOf(carry, moving, shownOf)
  const laid = held === null ? still : layout(keptCards, laidLines, width, held, measured)
  const shownAt = (card: CanvasCard): Place => laid.cards.get(card.id) ?? card.at
  const [pulling, setPulling] = useState<{ readonly from: Place; readonly to: Place } | null>(null)
  const [pointed, setPointed] = useState<number | null>(null)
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
    <div data-canvas-scroll="" className="overflow-x-auto" style={{ padding: WELL_PAD, paddingLeft: padOf(drawing) }}>
      <div ref={setFrame} data-canvas="" role="group" aria-label={`Fallback map ${drawing.name}`} className="relative select-none" style={{ width: laid.width, height: laid.height }}>
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 text-line-strong" width={laid.width} height={laid.height}>
          <defs>
            {(["line", "proposed", "pointed"] as const).map((tone) => (
              <marker key={tone} id={`${marker}-${tone}`} viewBox="0 0 6 6" refX="5.5" refY="3" markerWidth="6" markerHeight="6" orient="auto-start-reverse" className={MARKER_TONES[tone]}>
                <path d="M 0 0 L 6 3 L 0 6 z" fill="currentColor" />
              </marker>
            ))}
          </defs>
          {laid.lines.map((path, at) => {
            if (path === null) return null
            const line = drawing.lines[at]!
            return (
              <g key={at}>
                <path data-line={at} data-proposed={line.proposed ? "" : undefined} d={path} fill="none" stroke="currentColor" strokeWidth="1.5" markerEnd={`url(#${marker}-${toneOfLine(line, pointed === at)})`} className={MARKER_TONES[toneOfLine(line, pointed === at)]} />
                {line.open === null ? null : <path data-line-press={at} d={path} fill="none" stroke="transparent" strokeWidth="12" className="cursor-pointer" style={{ pointerEvents: "stroke" }} onClick={line.open} onPointerEnter={() => setPointed(at)} onPointerLeave={() => setPointed(null)} />}
              </g>
            )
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
                <span data-starts="" aria-hidden="true" className="absolute -left-[14px] top-1/2 flex -translate-y-1/2 text-accent">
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
      </div>
    </div>
  )
}

export const isSequence = ({ cards, lines, start }: Drawing): boolean => {
  const first = cards[0]
  if (first === undefined || first.id !== start || cards.length < 2 || lines.length !== cards.length - 1) return false
  const next = new Map(lines.map((line) => [line.from, line.to]))
  return cards.slice(1).every((card, at) => next.get(cards[at]!.id) === card.id)
}

function StepArrow({ line, across }: { readonly line: CanvasLine; readonly across: boolean }) {
  const arrow = <Icon name={across ? "right" : "down"} size={16} />
  const look = cx("flex shrink-0 items-center justify-center", across ? "w-11" : "h-8 touch:min-h-11", lineTone(line))
  if (line.open === null) return <span data-line="" aria-hidden="true" className={look}>{arrow}</span>
  return (
    <Tip detail={null} text={line.press} keys={null}>
      <button type="button" data-line="" data-line-press="" aria-label={line.press} onClick={line.open} className={cx(look, "cursor-pointer rounded-press border-0 bg-transparent p-0 hover:bg-hover hover:text-ink", FOCUS_RING)}>
        {arrow}
      </button>
    </Tip>
  )
}

function MapOrder({ drawing, width }: { readonly drawing: Drawing; readonly width: number }) {
  const across = width >= drawing.cards.length * CARD_WIDTH + drawing.lines.length * 44
  const outgoing = new Map(drawing.lines.map((line) => [line.from, line]))
  return (
    <div role="group" aria-label={`Fallback map ${drawing.name}`} className={cx("flex min-w-0", !across && "flex-col")}>
      {drawing.cards.map((card) => {
        const next = outgoing.get(card.id)
        const first = card.id === drawing.start
        return (
          <Fragment key={card.id}>
            <div data-card-at={card.id} className={cx("relative flex min-w-0", across && "flex-1", first && "[&>[aria-describedby]]:border-accent [&>[aria-describedby]]:bg-accent-wash")}>
              <CardPress drawing={drawing} card={card} move={null} />
              {first ? (
                <span data-starts="" aria-hidden="true" className="pointer-events-none absolute -top-1.5 -left-1.5 flex size-4 items-center justify-center rounded-full bg-accent text-accent-foreground">
                  <Icon name="play" size={10} />
                </span>
              ) : null}
            </div>
            {next === undefined ? null : <StepArrow line={next} across={across} />}
          </Fragment>
        )
      })}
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
                <p key={at} data-line-sentence="" data-proposed={line.proposed ? "" : undefined} className={cx("m-0 pl-3 text-meta", lineTone(line))}>
                  {line.sentence}
                </p>
              ) : (
                <button key={at} type="button" data-line-sentence="" data-proposed={line.proposed ? "" : undefined} aria-label={line.press} className={cx("ml-3 flex min-h-10 touch:min-h-11 cursor-pointer items-center gap-1 rounded-press border-0 bg-transparent px-1 text-left text-meta hover:bg-hover hover:text-ink", lineTone(line), FOCUS_RING)} onClick={line.open}>
                  <Icon name="pencil" size={10} />
                  {line.sentence}
                </button>
              ),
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

const fits = (drawing: Drawing, width: number): boolean => width - padOf(drawing) - WELL_PAD >= layout(drawing.cards.map((card) => ({ id: card.id, at: card.at })), linesOf(drawing), 0, null, measuredOf(UNMEASURED)).width

export type MapView = "auto" | "order" | "map"

export function MapDrawing({ drawing, acts, measure, view }: { readonly drawing: Drawing; readonly acts: DrawActs; readonly measure: Measure; readonly view: MapView }) {
  const { ref, width } = useWidth(measure)
  if (view === "order")
    return (
      <div ref={ref} data-map-order="" className="min-w-0">
        <MapOrder drawing={drawing} width={width} />
      </div>
    )
  return (
    <div ref={ref} data-canvas-well="" className={WELL}>
      {view === "map" || fits(drawing, width) ? (
        <MapCanvas drawing={drawing} width={width - padOf(drawing) - WELL_PAD} acts={acts} measure={measure} />
      ) : (
        <div style={{ padding: WELL_PAD }}>
          <MapList drawing={drawing} />
        </div>
      )}
    </div>
  )
}

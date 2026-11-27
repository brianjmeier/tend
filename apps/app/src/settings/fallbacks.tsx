import { useEffect, useId, useState, type ReactNode } from "react"

import { CardId, isBack, onTheWayTo, REST, SettingId, type Json, type Line, type MapCondition, type Picked, type PickEntry, type Place, type RoleId } from "../../../../packages/protocol/src/index"
import { FIELD } from "../kit/field"
import { cx, Icon } from "../kit/icons"
import { MenuPress, type MenuEntry } from "../kit/menu"
import { CARRY_SLOP, FOCUS_RING, IconButton, Press, pressClass, TYPED } from "../kit/primitives"
import { kindIn, ProgramMark } from "../kit/program-mark"
import type { Notice } from "../kit/refusal"
import { accountWords, modelWords, OPENS_ON_ROUTE, pickedWords, RoutePicker, type PickerHost, type Picks, type RouteChoice } from "../kit/route-picker"
import { useScroll } from "../transcript/scroll"
import { addCard, addLine, CARD_HEIGHT, CARD_WIDTH, canvasHeight, cardOf, cardsInOrder, changeCard, CONDITION_WORDS, CONDITIONS_OFFERED, conditionsBetween, itemOf, keptPlace, lineAt, linesOf, mapOfItem, offeredTargets, placeCard, pruned, rankOf, removeCard, removeLine, retimed, shownPlace, tidy, withLine, type ShownCard, type ShownMap } from "./fallback-map"
import { Opener, useFocusBack } from "./focus-back"
import { allPicks, type MachinePicks } from "./machine-picks"
import { Note } from "./note"
import { MARK } from "./row"

export const MODELS_LADDERS = SettingId.spelled("models.ladders")

const LIST_UNDER = 400

type Save = (own: readonly Json[]) => Promise<Notice | null>

type Choice<T> = { readonly value: T; readonly label: string }

type Machines = readonly Choice<string>[]

export type KeptMap = { readonly value: Json; readonly keptAbove: string | null }

export type MapOffers = { readonly picks: MachinePicks; readonly machines: Machines; readonly roles: readonly Choice<RoleId>[] }

export type FallbackMapsProps = { readonly maps: readonly KeptMap[]; readonly offers: MapOffers; readonly picker: PickerHost; readonly write: Save }

const entriesOf = (picks: Picks): readonly PickEntry[] => (picks.kind === "read" ? picks.pickable.entries : [])

const hasAccount = (entry: PickEntry, picked: Picked): boolean => picked.credential.kind === "own" || entry.accounts.some((one) => picked.credential.kind !== "own" && one.kind === picked.credential.kind && one.name === picked.credential.name)

export const missingAccounts = (picked: Picked, held: MachinePicks, machines: Machines): readonly string[] => {
  if (picked.credential.kind === "own") return []
  const credential = picked.credential
  return [...held.entries()].flatMap(([machine, picks]) => {
    const entry = picks.kind === "read" ? picks.pickable.entries.find((one) => one.name === picked.program) : undefined
    if (entry === undefined || hasAccount(entry, picked)) return []
    const label = machines.find((one) => one.value === machine)?.label ?? machine
    return [`${label} has no ${picked.program} ${accountWords(credential)}: a start on it is refused, and a move passes it over.`]
  })
}

const unlistedWords = (picked: Picked, picks: Picks): readonly string[] => (picks.kind === "read" && !picks.pickable.entries.some((one) => one.name === picked.program) ? [`${picked.program} is not listed under Programs for this garden`] : [])

const asWritten = (item: Json): Json => {
  const read = mapOfItem(item)
  return read.kind === "decoded" ? itemOf(read.value) : item
}

type Seen = { readonly picks: Picks; readonly held: MachinePicks; readonly machines: Machines }

const named = (seen: Seen) => (route: Picked): string => pickedWords(route, entriesOf(seen.picks))

const describedLines = (map: ShownMap, card: ShownCard, seen: Seen): string => {
  const lines = linesOf(map, card.id).map((one) => one.words(named(seen)))
  return lines.length === 0 ? "No line leaves this card." : `${lines.join(". ")}.`
}

function CardFace({ map, card, seen }: { readonly map: ShownMap; readonly card: ShownCard; readonly seen: Seen }) {
  const entries = entriesOf(seen.picks)
  const refused = [...unlistedWords(card.route, seen.picks), ...missingAccounts(card.route, seen.held, seen.machines)]
  return (
    <span className="flex min-w-0 flex-col items-start gap-0.5 text-left">
      <span className="flex w-full items-center gap-1 pr-3 text-ui font-medium text-ink">
        <ProgramMark kind={kindIn(entries, card.route.program)} size={14} />
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{card.route.program}</span>
      </span>
      {map.start === card.id ? (
        <span data-starts="" className="flex items-center gap-0.5 text-meta text-muted">
          <Icon name="play" size={10} />
          Starts here
        </span>
      ) : null}
      <span className="text-meta text-muted [overflow-wrap:anywhere]">{accountWords(card.route.credential)}</span>
      <span className="text-meta text-ink [overflow-wrap:anywhere]">{modelWords(card.route, entries)}</span>
      {refused.map((words) => (
        <span key={words} data-card-refused="" className="text-meta text-red [overflow-wrap:anywhere]">
          {words}
        </span>
      ))}
    </span>
  )
}

type CardActs = {
  readonly change: (card: ShownCard) => void
  readonly start: (card: ShownCard) => void
  readonly remove: (card: ShownCard) => void
  readonly place: (card: ShownCard, at: Place) => void
  readonly move: ((card: ShownCard) => void) | null
  readonly connect: (card: ShownCard, to: CardId | null) => void
  readonly line: (at: number) => void
}

const cardItems = (map: ShownMap, card: ShownCard, acts: CardActs): readonly MenuEntry[] => [
  { kind: "item", label: "Change…", onSelect: () => acts.change(card) },
  { kind: "item", label: "Connect…", onSelect: () => acts.connect(card, null) },
  ...(acts.move === null ? [] : [{ kind: "item", label: "Move…", onSelect: () => acts.move?.(card) } as const]),
  ...(map.start === card.id ? [] : [{ kind: "item", label: "Make it the start", onSelect: () => acts.start(card) } as const]),
  { kind: "danger", label: "Remove", icon: "trash", onSelect: () => acts.remove(card) },
]

const CARD_BOX = "rounded-card border border-line bg-card px-2.5 py-2 shadow-card"

function CardPress({ map, card, seen, acts }: { readonly map: ShownMap; readonly card: ShownCard; readonly seen: Seen; readonly acts: CardActs | null }) {
  const described = useId()
  const words = named(seen)(card.route)
  return (
    <>
      <span id={described} hidden>
        {describedLines(map, card, seen)}
      </span>
      {acts === null ? (
        <div data-card={card.id} aria-describedby={described} className={cx(CARD_BOX, "w-full")}>
          <CardFace map={map} card={card} seen={seen} />
        </div>
      ) : (
        <MenuPress items={cardItems(map, card, acts)} label={`${map.start === card.id ? "Starts here: " : ""}${words}`} menuLabel={`Card ${words}`} describedBy={described} width={220} className={cx(CARD_BOX, "flex w-full cursor-pointer hover:bg-hover", FOCUS_RING)}>
          <CardFace map={map} card={card} seen={seen} />
        </MenuPress>
      )}
    </>
  )
}

type Box = { readonly x: number; readonly y: number }

const centre = (at: Box): Box => ({ x: at.x + CARD_WIDTH / 2, y: at.y + CARD_HEIGHT / 2 })

const edgeOf = (from: Box, towards: Box): Box => {
  const dx = towards.x - from.x
  const dy = towards.y - from.y
  const scale = Math.min(dx === 0 ? Infinity : CARD_WIDTH / 2 / Math.abs(dx), dy === 0 ? Infinity : CARD_HEIGHT / 2 / Math.abs(dy))
  return { x: from.x + dx * Math.min(1, scale), y: from.y + dy * Math.min(1, scale) }
}

const BEND = 28

type Drawn = { readonly path: string; readonly label: Box }

const drawnLine = (map: ShownMap, at: number, width: number): Drawn | null => {
  const line = map.lines[at]!
  const from = cardOf(map, line.from)
  const to = cardOf(map, line.to)
  if (from === null || to === null) return null
  const a = centre(shownPlace(from.at, width))
  if (from.id === to.id) {
    const right = a.x + CARD_WIDTH / 2
    return { path: `M ${right} ${a.y - 12} C ${right + 36} ${a.y - 24}, ${right + 36} ${a.y + 24}, ${right} ${a.y + 12}`, label: { x: right + 28, y: a.y } }
  }
  const b = centre(shownPlace(to.at, width))
  const reversed = map.lines.some((one) => one.from === line.to && one.to === line.from && map.lines.indexOf(one) < at)
  if (Math.abs(a.y - b.y) < 1) {
    const side = reversed ? -1 : 1
    const edge = (CARD_HEIGHT / 2) * side
    const control = { x: (a.x + b.x) / 2, y: a.y + edge + 56 * side }
    const start = { x: a.x + Math.sign(b.x - a.x) * 24, y: a.y + edge }
    const end = { x: b.x - Math.sign(b.x - a.x) * 24, y: b.y + edge }
    return { path: `M ${start.x} ${start.y} Q ${control.x} ${control.y} ${end.x} ${end.y}`, label: { x: control.x, y: 0.5 * start.y + 0.5 * control.y } }
  }
  const pair = map.lines.flatMap((one, index) => (one.from === line.from && one.to === line.to ? [index] : []))
  const reverse = map.lines.some((one) => one.from === line.to && one.to === line.from)
  const climbs = Math.abs(a.x - b.x) < 1 && b.y < a.y
  const bend = BEND * pair.indexOf(at) + (reverse ? BEND : 0) + (climbs ? BEND * 2 : 0)
  const length = Math.hypot(b.x - a.x, b.y - a.y)
  const normal = { x: (a.y - b.y) / length, y: (b.x - a.x) / length }
  const control = { x: (a.x + b.x) / 2 + normal.x * bend * 2, y: (a.y + b.y) / 2 + normal.y * bend * 2 }
  const start = edgeOf(a, control)
  const end = edgeOf(b, control)
  return { path: `M ${start.x} ${start.y} Q ${control.x} ${control.y} ${end.x} ${end.y}`, label: { x: 0.25 * start.x + 0.5 * control.x + 0.25 * end.x, y: 0.25 * start.y + 0.5 * control.y + 0.25 * end.y } }
}

const LABEL_MOST = 140
const CHAR = 6.4
const LABEL_LINE = 15

type Spot = { readonly at: number; readonly x: number; readonly y: number; readonly width: number; readonly height: number }

const linesIn = (words: string, width: number): number => Math.max(1, Math.ceil((words.length * CHAR) / (width - 14)))

const spread = (map: ShownMap, drawn: readonly (Drawn | null)[], wide: number, tall: number): readonly Spot[] => {
  const spots: Spot[] = []
  const boxes = map.cards.map((card) => shownPlace(card.at, wide))
  const shown = drawn.flatMap((one, at) => (one === null ? [] : [{ at, one }]))
  for (const { at, one } of shown) {
    const words = [conditionWords(map, at)]
    const width = Math.min(LABEL_MOST, Math.max(...words.map((line) => line.length)) * CHAR + 14)
    const height = 6 + LABEL_LINE * words.reduce((sum, line) => sum + linesIn(line, width), 0)
    const clear = (x: number, y: number): boolean => x - width / 2 >= 0 && x + width / 2 <= wide && y - height / 2 >= 0 && y + height / 2 <= tall && !spots.some((other) => Math.abs(other.x - x) < (other.width + width) / 2 + 4 && Math.abs(other.y - y) < (other.height + height) / 2 + 2)
    const offCards = (x: number, y: number): boolean => !boxes.some((box) => x + width / 2 > box.x && x - width / 2 < box.x + CARD_WIDTH && y + height / 2 > box.y && y - height / 2 < box.y + CARD_HEIGHT)
    const free = (x: number, y: number): boolean => clear(x, y) && offCards(x, y)
    const steps = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6].flatMap((across) => [0, 1, -1, 2, -2, 3, -3].map((down) => ({ x: one.label.x + across * (width / 4 + 4), y: one.label.y + down * (height / 2 + 4) })))
    const inside = { x: Math.min(Math.max(one.label.x, width / 2), Math.max(width / 2, wide - width / 2)), y: Math.min(Math.max(one.label.y, height / 2), Math.max(height / 2, tall - height / 2)) }
    const near = steps.filter((step) => Math.hypot(step.x - one.label.x, step.y - one.label.y) <= 48)
    const place = near.find((step) => free(step.x, step.y)) ?? near.find((step) => clear(step.x, step.y)) ?? steps.find((step) => free(step.x, step.y)) ?? steps.find((step) => clear(step.x, step.y)) ?? inside
    spots.push({ at, x: place.x, y: place.y, width, height })
  }
  return spots
}

const LABEL = "w-full rounded-press border border-line bg-paper px-1.5 py-0.5 text-center text-fact text-ink [overflow-wrap:anywhere]"

const conditionWords = (map: ShownMap, at: number): string => {
  const rank = rankOf(map, at)
  const on = CONDITION_WORDS[lineAt(map, at).on]
  return rank === null ? on : `${on}, tried ${rank}`
}

const endWords = (map: ShownMap, id: CardId, seen: Seen): string => {
  const card = cardOf(map, id)
  return card === null ? id : named(seen)(card.route)
}

const linePressWords = (map: ShownMap, at: number, seen: Seen): string => {
  const line = lineAt(map, at)
  return `${conditionWords(map, at)}, from ${endWords(map, line.from, seen)} to ${endWords(map, line.to, seen)}`
}

function LineLabel({ map, at, seen, acts }: { readonly map: ShownMap; readonly at: number; readonly seen: Seen; readonly acts: CardActs | null }) {
  const words = conditionWords(map, at)
  if (acts === null)
    return (
      <span data-line-label="" className={LABEL}>
        {words}
      </span>
    )
  return (
    <button type="button" data-line-label="" aria-label={linePressWords(map, at, seen)} className={cx(LABEL, "block cursor-pointer hover:bg-hover", FOCUS_RING)} onClick={() => acts.line(at)}>
      {words}
    </button>
  )
}

type Moving = { readonly card: ShownCard; readonly at: Place }

const STEP = 8
const BIG_STEP = 40

const ARROWS: Readonly<Record<string, Place>> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } }

const useCarry = (width: number, onPlace: (card: ShownCard, at: Place) => void) => {
  const [carry, setCarry] = useState<Moving | null>(null)
  const lift = (card: ShownCard, event: { readonly button: number; readonly clientX: number; readonly clientY: number }): void => {
    if (event.button !== 0) return
    const from = { x: event.clientX, y: event.clientY }
    const shown = shownPlace(card.at, width)
    const placed = (to: { readonly clientX: number; readonly clientY: number }): Place => ({ x: shown.x + to.clientX - from.x, y: shown.y + to.clientY - from.y })
    const far = (to: { readonly clientX: number; readonly clientY: number }): boolean => Math.hypot(to.clientX - from.x, to.clientY - from.y) >= CARRY_SLOP
    const move = (moved: PointerEvent): void => {
      if (far(moved)) setCarry({ card, at: placed(moved) })
    }
    const land = (landed: PointerEvent): void => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", land)
      setCarry(null)
      if (far(landed)) onPlace(card, keptPlace(placed(landed), width))
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", land)
  }
  return { carry, lift }
}

function MovingCard({ map, moving, seen, onMove, onDone }: { readonly map: ShownMap; readonly moving: Moving; readonly seen: Seen; readonly onMove: (at: Place) => void; readonly onDone: (keep: boolean) => void }) {
  const words = named(seen)(moving.card.route)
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
      <CardFace map={map} card={moving.card} seen={seen} />
      <span aria-live="polite" className="sr-only">{`${words} is ${moving.at.x} across and ${moving.at.y} down`}</span>
    </div>
  )
}

function MapCanvas({ map, width, seen, acts }: { readonly map: ShownMap; readonly width: number; readonly seen: Seen; readonly acts: CardActs | null }) {
  const marker = useId()
  const [moving, setMoving] = useState<Moving | null>(null)
  const { carry, lift } = useCarry(width, (card, at) => acts?.place(card, at))
  const held = carry ?? (moving === null ? null : { card: moving.card, at: shownPlace(moving.at, width) })
  const shownMap = held === null ? map : placeCard(map, held.card.id, keptPlace(held.at, width))
  const height = canvasHeight(shownMap)
  const drawn = shownMap.lines.map((_, at) => drawnLine(shownMap, at, width))
  const canvasActs: CardActs | null = acts === null ? null : { ...acts, move: (card) => setMoving({ card, at: card.at }) }
  const [frame, setFrame] = useState<HTMLDivElement | null>(null)
  const [pulling, setPulling] = useState<{ readonly from: Place; readonly to: Place } | null>(null)
  const pull = (card: ShownCard, event: { readonly button: number; readonly clientX: number; readonly clientY: number }): void => {
    if (event.button !== 0 || frame === null || acts === null) return
    const box = frame.getBoundingClientRect()
    const inside = (at: { readonly clientX: number; readonly clientY: number }): Place => ({ x: at.clientX - box.left, y: at.clientY - box.top })
    const from = centre(shownPlace(card.at, width))
    const move = (moved: PointerEvent): void => setPulling({ from, to: inside(moved) })
    const land = (landed: PointerEvent): void => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", land)
      setPulling(null)
      const at = inside(landed)
      const onto = map.cards.find((one) => {
        const place = shownPlace(one.at, width)
        return one.id !== card.id && at.x >= place.x && at.x <= place.x + CARD_WIDTH && at.y >= place.y && at.y <= place.y + CARD_HEIGHT
      })
      if (onto !== undefined) acts.connect(card, onto.id)
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", land)
  }
  return (
    <div ref={setFrame} data-canvas="" role="group" aria-label={`Fallback map ${map.name}`} className="relative select-none" style={{ height }}>
      <svg aria-hidden="true" className="pointer-events-none absolute inset-0 text-muted" width="100%" height={height}>
        <defs>
          <marker id={marker} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
            <path d="M 0 0 L 8 4 L 0 8 z" fill="currentColor" />
          </marker>
          <marker id={`${marker}-back`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="10" markerHeight="10" orient="auto-start-reverse">
            <path d="M 1 1 L 9 5 L 1 9" fill="none" stroke="currentColor" strokeWidth="1.5" />
          </marker>
        </defs>
        {drawn.map((one, at) => {
          if (one === null) return null
          const back = isBack(shownMap.lines[at]!.on)
          return <path key={at} data-line={at} data-back={back ? "" : undefined} d={one.path} fill="none" stroke="currentColor" strokeWidth="1.5" markerEnd={`url(#${back ? `${marker}-back` : marker})`} />
        })}
        {pulling === null ? null : <path d={`M ${pulling.from.x} ${pulling.from.y} L ${pulling.to.x} ${pulling.to.y}`} fill="none" stroke="currentColor" strokeWidth="1.5" markerEnd={`url(#${marker})`} />}
      </svg>
      {cardsInOrder(map).map((card) => {
        const at = held !== null && held.card.id === card.id ? held.at : shownPlace(card.at, width)
        return (
          <div key={card.id} data-card-at={card.id} className="absolute [&>button]:min-h-26 [&>div]:min-h-26" style={{ left: at.x, top: at.y, width: CARD_WIDTH }}>
            {moving !== null && moving.card.id === card.id ? (
              <MovingCard
                map={map}
                moving={moving}
                seen={seen}
                onMove={(next) => setMoving({ card, at: next })}
                onDone={(keep) => {
                  setMoving(null)
                  if (keep) acts?.place(card, moving.at)
                }}
              />
            ) : (
              <CardPress map={map} card={card} seen={seen} acts={canvasActs} />
            )}
            {canvasActs === null ? null : (
              <>
                <span data-grip="" aria-hidden="true" className="absolute bottom-1 right-1 cursor-grab touch-none rounded-press p-0.5 text-faint hover:bg-hover" onPointerDown={(event) => lift(card, event)}>
                  <Icon name="list" size={12} />
                </span>
                <span data-connect="" aria-hidden="true" className="absolute -right-2.5 top-1/2 -translate-y-1/2 cursor-crosshair touch-none rounded-full border border-line bg-paper p-1 text-muted hover:bg-hover" onPointerDown={(event) => pull(card, event)}>
                  <Icon name="arrow_ur" size={10} />
                </span>
              </>
            )}
          </div>
        )
      })}
      {spread(shownMap, drawn, width, height).map((spot) => (
        <div key={spot.at} className="absolute" style={{ left: spot.x - spot.width / 2, top: spot.y - spot.height / 2, width: spot.width }}>
          <LineLabel map={map} at={spot.at} seen={seen} acts={acts} />
        </div>
      ))}
    </div>
  )
}

function MapList({ map, seen, acts }: { readonly map: ShownMap; readonly seen: Seen; readonly acts: CardActs | null }) {
  return (
    <ol data-map-list="" aria-label={`Fallback map ${map.name}`} className="m-0 flex list-none flex-col gap-2 p-0">
      {cardsInOrder(map).map((card) => (
        <li key={card.id} data-card-row={card.id} className="flex flex-col gap-1">
          <CardPress map={map} card={card} seen={seen} acts={acts} />
          {linesOf(map, card.id).map((one) =>
            acts === null ? (
              <p key={one.at} data-line-sentence="" className="m-0 pl-3 text-meta text-muted">
                {one.words(named(seen))}
              </p>
            ) : (
              <button key={one.at} type="button" data-line-sentence="" aria-label={linePressWords(map, one.at, seen)} className={cx("ml-3 cursor-pointer rounded-press border-0 bg-transparent px-1 text-left text-meta text-muted hover:bg-hover", FOCUS_RING)} onClick={() => acts.line(one.at)}>
                {one.words(named(seen))}
              </button>
            ),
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

function NameField({ value, onCommit }: { readonly value: string; readonly onCommit: (name: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = (): void => {
    if (draft !== null && draft.trim() !== "" && draft !== value) onCommit(draft.trim())
    setDraft(null)
  }
  return (
    <input
      type="text"
      {...TYPED}
      aria-label="Fallback map name"
      className={cx(FIELD, "w-50 font-medium")}
      value={draft ?? value}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) commit()
      }}
    />
  )
}

function RoleChip({ label, on, onPress }: { readonly label: string; readonly on: boolean; readonly onPress: () => void }) {
  return (
    <button type="button" aria-pressed={on} className={cx(pressClass(on ? "quiet" : "ghost"), on && "bg-selected")} onClick={onPress}>
      <Icon name={on ? "check" : "plus"} size={12} />
      {label}
    </button>
  )
}

type Linking = { readonly kind: "new"; readonly label: string; readonly from: CardId; readonly on: MapCondition | null; readonly to: CardId | null } | { readonly kind: "edit"; readonly at: number }

function Choices<T extends string>({ label, choices, words, chosen, onChoose }: { readonly label: string; readonly choices: readonly T[]; readonly words: (choice: T) => string; readonly chosen: T | null; readonly onChoose: (choice: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1">
      <span className="w-28 flex-none text-meta text-muted">{label}</span>
      {choices.map((choice) => (
        <button key={choice} type="button" aria-pressed={chosen === choice} className={cx(pressClass(chosen === choice ? "quiet" : "ghost"), chosen === choice && "bg-selected")} onClick={() => onChoose(choice)}>
          {words(choice)}
        </button>
      ))}
    </div>
  )
}

function NewLine({ map, linking, seen, onStep, onCancel }: { readonly map: ShownMap; readonly linking: Extract<Linking, { readonly kind: "new" }>; readonly seen: Seen; readonly onStep: (next: Extract<Linking, { readonly kind: "new" }>) => void; readonly onCancel: () => void }) {
  const { on, to } = linking
  const targets = on === null ? [] : offeredTargets(map, linking.from, on)
  return (
    <div role="group" aria-label={linking.label} className="flex flex-col gap-2 rounded-card border border-line p-2">
      {on === null ? <Choices label="When" choices={CONDITIONS_OFFERED.filter((one) => offeredTargets(map, linking.from, one).some((card) => to === null || card.id === to))} words={(one) => CONDITION_WORDS[one]} chosen={null} onChoose={(one) => onStep({ ...linking, on: one })} /> : null}
      {on !== null && to === null ? (
        <div role="group" aria-label="Which card it goes to" className="flex flex-wrap items-center gap-1">
          <span className="w-28 flex-none text-meta text-muted">Goes to</span>
          {targets.map((card) => (
            <Press key={card.id} kind="ghost" icon="arrow_ur" onClick={() => onStep({ ...linking, to: card.id })}>
              {named(seen)(card.route)}
            </Press>
          ))}
          <Press kind="ghost" icon="chevron_l" onClick={() => onStep({ ...linking, on: null })}>
            Back
          </Press>
        </div>
      ) : null}
      <div>
        <Press kind="ghost" icon="x" onClick={onCancel}>
          Cancel
        </Press>
      </div>
    </div>
  )
}

function LineChoices({ map, at, seen, onWrite, onDone }: { readonly map: ShownMap; readonly at: number; readonly seen: Seen; readonly onWrite: (next: ShownMap) => void; readonly onDone: () => void }) {
  const line = lineAt(map, at)
  const free = conditionsBetween(map, at)
  const rank = rankOf(map, at)
  const earlier = retimed(map, at, -1)
  const later = retimed(map, at, 1)
  return (
    <div role="group" aria-label={`The line from ${endWords(map, line.from, seen)} on ${CONDITION_WORDS[line.on]} to ${endWords(map, line.to, seen)}`} className="flex flex-col gap-2 rounded-card border border-line p-2">
      <Choices label="When" choices={free} words={(one) => CONDITION_WORDS[one]} chosen={line.on} onChoose={(on) => onWrite(withLine(map, at, { ...line, on }))} />
      <div className="flex flex-wrap items-center gap-1">
        {rank !== null && earlier !== map ? (
          <Press kind="ghost" icon="up" onClick={() => onWrite(earlier)}>
            Try it earlier
          </Press>
        ) : null}
        {rank !== null && later !== map ? (
          <Press kind="ghost" icon="down" onClick={() => onWrite(later)}>
            Try it later
          </Press>
        ) : null}
        <Press kind="ghost" icon="trash" onClick={() => onWrite(removeLine(map, at))}>
          Remove this line
        </Press>
        <Press kind="ghost" icon="check" onClick={onDone}>
          Done
        </Press>
      </div>
    </div>
  )
}

type Picking = { readonly kind: "card"; readonly card: ShownCard } | { readonly kind: "new" } | null

const removedWords = (map: ShownMap, line: Line, seen: Seen): string => {
  const from = endWords(map, line.from, seen)
  const to = endWords(map, line.to, seen)
  const why = onTheWayTo(map, line.from).includes(line.to) ? `${from} is on ${to}'s account now` : `a Tendy no longer passes ${to} on its way to ${from}`
  return `The line back from ${from} to ${to} was removed: ${why}.`
}

const removedNotice = (map: ShownMap, removed: readonly Line[], seen: Seen): Notice | null => (removed.length === 0 ? null : { tone: "info", words: removed.map((line) => removedWords(map, line, seen)).join(" ") })

function StartInstead({ map, leaving, seen, onChoose, onCancel }: { readonly map: ShownMap; readonly leaving: ShownCard; readonly seen: Seen; readonly onChoose: (start: CardId) => void; readonly onCancel: () => void }) {
  return (
    <div role="group" aria-label="Which card starts instead" className="flex flex-wrap items-center gap-1 pt-1 text-meta text-muted">
      <span className="pr-1">Which card starts instead?</span>
      {cardsInOrder(map)
        .filter((one) => one.id !== leaving.id)
        .map((one) => (
          <Press key={one.id} kind="quiet" icon="play" onClick={() => onChoose(one.id)}>
            {named(seen)(one.route)}
          </Press>
        ))}
      <Press kind="ghost" icon="x" onClick={onCancel}>
        Cancel
      </Press>
    </div>
  )
}

function Unread({ why, onRemove }: { readonly why: string; readonly onRemove: (() => void) | null }) {
  return (
    <li data-fallback-unread="" className="flex min-h-7 items-center gap-3 border-b border-line py-2 pl-3 text-meta text-red">
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">This fallback map does not read: {why}</span>
      {onRemove === null ? null : <IconButton name="trash" label="Remove the fallback map that does not read" size={14} box={24} className="" onClick={onRemove} />}
    </li>
  )
}

type Row = { readonly value: Json; readonly at: number | null; readonly keptAbove: string | null }

function MapRow({ row, own, offers, picker, seen, save }: { readonly row: Row; readonly own: readonly Json[]; readonly offers: MapOffers; readonly picker: PickerHost; readonly seen: Seen; readonly save: Save }) {
  const { at } = row
  const [notice, setNotice] = useState<Notice | null>(null)
  const [picking, setPicking] = useState<Picking>(null)
  const [leaving, setLeaving] = useState<ShownCard | null>(null)
  const [linking, setLinking] = useState<Linking | null>(null)
  const { ref, width } = useWidth()
  const read = mapOfItem(row.value)
  const removed = (): void => void save(own.filter((_, index) => index !== at).map(asWritten)).then(setNotice)
  if (read.kind === "refused") return <Unread why={read.why} onRemove={at === null ? null : removed} />
  const map = read.value
  const written = async (next: ShownMap): Promise<void> => {
    if (at === null) return
    const kept = pruned(next)
    const said = await save(own.map((one, index) => (index === at ? itemOf(kept.map) : asWritten(one))))
    setNotice(said ?? removedNotice(next, kept.removed, seen))
  }
  const acts: CardActs | null =
    at === null
      ? null
      : {
          change: (card) => setPicking({ kind: "card", card }),
          start: (card) => void written({ ...map, start: card.id }),
          place: (card, place) => void written(placeCard(map, card.id, place)),
          move: null,
          connect: (card, to) => setLinking({ kind: "new", label: to === null ? `Connect ${named(seen)(card.route)}` : `Connect ${named(seen)(card.route)} to ${endWords(map, to, seen)}`, from: card.id, on: null, to }),
          line: (line) => setLinking({ kind: "edit", at: line }),
          remove: (card) => {
            if (map.start === card.id && map.cards.length > 1) return setLeaving(card)
            void written(removeCard(map, card.id, null))
          },
        }
  const chosen = (choice: RouteChoice): void => {
    const where = picking
    setPicking(null)
    if (where === null || choice.kind !== "picked") return
    void written(where.kind === "new" ? addCard(map, choice.picked) : changeCard(map, where.card.id, choice.picked))
  }
  const roleChoices = [...offers.roles, { value: REST, label: "Every other role" }]
  const served = (role: RoleId): void => void written({ ...map, serves: map.serves.includes(role) ? map.serves.filter((one) => one !== role) : [...map.serves, role] })
  const editing = picking?.kind === "card" ? picking.card.route : null
  return (
    <li data-fallback-map={map.name} className="border-b border-line py-2 pl-3">
      <div className="flex min-h-7 items-center gap-3 text-ui text-ink">
        {at === null ? <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{map.name}</span> : <NameField value={map.name} onCommit={(next) => void written({ ...map, name: next as never })} />}
        <span className="flex-1" />
        {at === null || map.cards.length < 2 || width < LIST_UNDER ? null : (
          <button type="button" aria-label={`Tidy ${map.name}`} className={pressClass("ghost")} onClick={() => void written(tidy(map))}>
            <Icon name="shapes" size={14} />
            Tidy
          </button>
        )}
        {at === null ? <span className={MARK}>{row.keptAbove}</span> : <IconButton name="trash" label={`Remove ${map.name}`} size={14} box={24} className="" onClick={removed} />}
      </div>
      <div role="group" aria-label={`Roles ${map.name} serves`} className="flex flex-wrap items-center gap-1 pt-1">
        <span className="pr-1 text-meta text-muted">Serves</span>
        {at === null
          ? roleChoices.filter((role) => map.serves.includes(role.value)).map((role) => <span key={role.value} className="text-meta text-ink">{role.label}</span>)
          : roleChoices.map((role) => <RoleChip key={role.value} label={role.label} on={map.serves.includes(role.value)} onPress={() => served(role.value)} />)}
      </div>
      {map.start === null && map.cards.length > 0 ? <p className="m-0 pt-1 text-meta text-red">No card starts this map</p> : null}
      <div ref={ref} className="pt-2">
        {width < LIST_UNDER ? <MapList map={map} seen={seen} acts={acts} /> : <MapCanvas map={map} width={width} seen={seen} acts={acts} />}
      </div>
      {linking?.kind === "new" ? (
        <NewLine
          map={map}
          linking={linking}
          seen={seen}
          onStep={(next) => {
            if (next.on === null || next.to === null) return setLinking(next)
            setLinking(null)
            void written(addLine(map, { from: next.from, on: next.on, to: next.to }))
          }}
          onCancel={() => setLinking(null)}
        />
      ) : null}
      {linking?.kind === "edit" && linking.at < map.lines.length ? (
        <LineChoices
          map={map}
          at={linking.at}
          seen={seen}
          onDone={() => setLinking(null)}
          onWrite={(next) => {
            setLinking(null)
            void written(next)
          }}
        />
      ) : null}
      {leaving === null ? null : (
        <StartInstead
          map={map}
          leaving={leaving}
          seen={seen}
          onCancel={() => setLeaving(null)}
          onChoose={(start) => {
            setLeaving(null)
            void written(removeCard(map, leaving.id, start))
          }}
        />
      )}
      {at === null ? null : (
        <div className="relative pt-1">
          <Press kind="ghost" icon="plus" onClick={() => setPicking({ kind: "new" })}>
            Add a configuration
          </Press>
          {picking === null ? null : (
            <RoutePicker title={picking.kind === "new" ? `New configuration of ${map.name}` : `Change ${named(seen)(picking.card.route)}`} picks={seen.picks} chosen={editing === null ? null : { kind: "picked", picked: editing }} ladders="none" opens={OPENS_ON_ROUTE} host={picker} working={false} onChoose={chosen} onSettings={() => setPicking(null)} onClose={() => setPicking(null)} />
          )}
        </div>
      )}
      <Note notice={notice} />
    </li>
  )
}

const readMap = (value: Json): ShownMap | null => {
  const read = mapOfItem(value)
  return read.kind === "decoded" ? read.value : null
}

const servesRest = (maps: readonly KeptMap[]): boolean => maps.some((one) => readMap(one.value)?.serves.includes(REST) === true)

function NewMap({ roles, picker, picks, restServed, onSave, onCancel }: { readonly roles: readonly Choice<RoleId>[]; readonly picker: PickerHost; readonly picks: Picks; readonly restServed: boolean; readonly onSave: (map: Json) => Promise<Notice | null>; readonly onCancel: () => void }) {
  const [name, setName] = useState("")
  const [first, setFirst] = useState<Picked | null>(null)
  const [serves, setServes] = useState<readonly RoleId[]>(restServed ? [] : [REST])
  const [picking, setPicking] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const roleChoices = [...roles, { value: REST, label: "Every other role" }]
  const complete = name.trim() !== "" && first !== null
  const save = async (): Promise<void> => {
    if (first === null) return
    const empty = { name: name.trim(), serves: roleChoices.map((role) => role.value).filter((role) => serves.includes(role)), start: null, cards: [], lines: [] } as unknown as ShownMap
    setNotice(await onSave(itemOf(addCard(empty, first))))
  }
  const said = first === null ? null : pickedWords(first, entriesOf(picks))
  return (
    <div role="group" aria-label="New fallback map" className="flex flex-col gap-2 border-b border-line py-2 pl-3">
      <label className="flex items-center gap-2 text-meta text-muted">
        <span className="w-28">Name</span>
        <input type="text" {...TYPED} aria-label="Name" autoFocus className={cx(FIELD, "flex-1")} value={name} onChange={(event) => setName(event.currentTarget.value)} />
      </label>
      <div className="relative flex min-h-7 items-center gap-2 text-ui text-ink">
        <span className="w-28 flex-none text-meta text-muted">Starts on</span>
        <Press kind="quiet" icon={said === null ? "plus" : "pencil"} onClick={() => setPicking(true)}>
          {said ?? "Choose where it starts"}
        </Press>
        {picking ? (
          <RoutePicker
            title="Where the new fallback map starts"
            picks={picks}
            chosen={first === null ? null : { kind: "picked", picked: first }}
            ladders="none"
            opens={OPENS_ON_ROUTE}
            host={picker}
            working={false}
            onChoose={(choice) => {
              setPicking(false)
              if (choice.kind === "picked") setFirst(choice.picked)
            }}
            onSettings={() => setPicking(false)}
            onClose={() => setPicking(false)}
          />
        ) : null}
      </div>
      <div role="group" aria-label="Roles the new fallback map serves" className="flex flex-wrap items-center gap-1">
        <span className="w-28 flex-none text-meta text-muted">Serves</span>
        {roleChoices.map((role) => (
          <RoleChip key={role.value} label={role.label} on={serves.includes(role.value)} onPress={() => setServes((was) => (was.includes(role.value) ? was.filter((one) => one !== role.value) : [...was, role.value]))} />
        ))}
      </div>
      <Note notice={notice} />
      <div className="flex items-center gap-2">
        <button type="button" className={pressClass("primary")} disabled={!complete} onClick={() => void save()}>
          <Icon name="check" size={14} />
          Save
        </button>
        <Press kind="ghost" icon="x" onClick={onCancel}>
          Cancel
        </Press>
      </div>
    </div>
  )
}

const rowsOf = (maps: readonly KeptMap[]): readonly Row[] => {
  const own = maps.filter((one) => one.keptAbove === null)
  return maps.map((one) => ({ value: one.value, at: one.keptAbove === null ? own.indexOf(one) : null, keptAbove: one.keptAbove }))
}

export function FallbackMaps({ maps, offers, picker, write }: FallbackMapsProps): ReactNode {
  const [adding, setAdding] = useState(false)
  const { root, backTo } = useFocusBack()
  const offered = allPicks(offers.picks)
  const seen: Seen = { picks: offered, held: offers.picks, machines: offers.machines }
  const own = maps.filter((one) => one.keptAbove === null).map((one) => one.value)
  const close = (): void => {
    backTo("add")
    setAdding(false)
  }
  const added = async (entry: Json): Promise<Notice | null> => {
    const told = await write([...own.map(asWritten), entry])
    if (told === null) close()
    return told
  }
  return (
    <div ref={root} className="contents">
      <ul aria-label="Fallback maps" className="m-0 list-none p-0">
        {rowsOf(maps).map((row, index) => (
          <MapRow key={`${index}-${readMap(row.value)?.name ?? "unread"}`} row={row} own={own} offers={offers} picker={picker} seen={seen} save={write} />
        ))}
      </ul>
      {adding ? (
        <NewMap roles={offers.roles} picker={picker} picks={offered} restServed={servesRest(maps)} onSave={added} onCancel={close} />
      ) : (
        <Opener name="add">
          <Press kind="quiet" icon="plus" onClick={() => setAdding(true)}>
            Add a fallback map
          </Press>
        </Opener>
      )}
    </div>
  )
}

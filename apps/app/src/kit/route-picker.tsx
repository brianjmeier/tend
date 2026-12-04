import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react"

import { accountNamed, OWN_SIGN_IN, PROGRAMS_OWN_CHOICE, sameCredential, standsOnWords, type Effort, type KeptModels, type LadderName, type MapCard, type ModelId, type ModelOffer, type Pickable, type Picked, type PickedCredential, type PickEntry, type ProgramName, type RecentModel } from "../../../../packages/protocol/src/index"
import { cx, Icon, type IconName } from "./icons"
import { kindIn, ProgramMark, shownIn } from "./program-mark"
import { ALWAYS_RETURNS_FOCUS, useOverlayFocus } from "./use-overlay-focus"
import { UNDERLINE_FOCUS_RING, Press } from "./primitives"
import { useRecentModels } from "./use-recent-models"

export type RouteChoice = { readonly kind: "picked"; readonly picked: Picked } | { readonly kind: "ladder"; readonly ladder: LadderName } | { readonly kind: "garden" }

export type LaddersOffered = "none" | "garden" | "each"

export type Picks = { readonly kind: "reading" } | { readonly kind: "read"; readonly pickable: Pickable } | { readonly kind: "refused"; readonly why: string }

export type PickerOpens = { readonly kind: "route" } | { readonly kind: "effort"; readonly program: ProgramName; readonly model: ModelId; readonly effort: Effort | null }

export const OPENS_ON_ROUTE: PickerOpens = { kind: "route" }

export type RunsNow = { readonly kind: "unstarted" } | { readonly kind: "runs"; readonly program: ProgramName; readonly credential: PickedCredential | null; readonly words: string; readonly held: string | null }

export const NOT_STARTED: RunsNow = { kind: "unstarted" }

export type Recents = { readonly read: () => Promise<readonly RecentModel[]>; readonly note: (model: RecentModel) => void }

export type PickerHost = { readonly recents: Recents }

export type RoutePickerProps = {
  readonly title: string
  readonly picks: Picks
  readonly chosen: RouteChoice | null
  readonly now: RunsNow
  readonly ladders: LaddersOffered
  readonly opens: PickerOpens
  readonly host: PickerHost
  readonly onModel: ((picked: Picked) => void) | null
  readonly onChoose: (choice: RouteChoice) => void
  readonly onSettings: () => void
  readonly onClose: () => void
}

export const MODELS_OWN = "the model's own"

export const FOLLOW_GARDEN = "Follow the garden's fallbacks"

const GARDENS_LADDER = "The garden's fallbacks"

export const MODEL_PREVIEW_UNAVAILABLE = "Model preview unavailable"

export const NO_MATCH = "No matching models"

const SETTINGS = "Open the garden's settings"

const effortPreview = (offer: ModelOffer | null): string => {
  if (offer !== null && offer.defaultEffort !== null) return offer.defaultEffort
  return offer !== null && offer.efforts.length === 0 ? "no effort setting" : "effort preview unavailable"
}

const modelWords = (picked: Picked, entries: readonly PickEntry[]): string => {
  const offers = entries.find((entry) => entry.name === picked.program)?.models?.listed?.models ?? []
  const offer = offers.find((one) => (picked.model === null ? one.preferred : one.id === picked.model)) ?? null
  if (picked.model === null && offer === null) return MODEL_PREVIEW_UNAVAILABLE
  return [offer?.name ?? picked.model, picked.effort ?? effortPreview(offer)].join(" · ")
}

export const pickedWords = (picked: Picked, entries: readonly PickEntry[]): string => [shownIn(entries, picked.program), accountNamed(picked.credential), modelWords(picked, entries)].filter((one) => one !== null).join(" · ")

export const routeChoiceWords = (choice: RouteChoice, picks: Picks): string => {
  if (choice.kind === "picked") return pickedWords(choice.picked, picks.kind === "read" ? picks.pickable.entries : [])
  return choice.kind === "garden" ? GARDENS_LADDER : choice.ladder
}

export function ChosenRoute({ kind, words }: { readonly kind: string | null; readonly words: string }) {
  return (
    <>
      <ProgramMark kind={kind} size={14} />
      <span className="min-w-0 whitespace-normal break-words text-left">{words}</span>
    </>
  )
}

export const failedLast = (models: KeptModels): boolean => models.failed !== null && (models.listed === null || models.failed.at >= models.listed.at)

const modelsOf = (entry: PickEntry): readonly ModelOffer[] => entry.models?.listed?.models ?? []

type Note = { readonly words: string; readonly tone: "plain" | "failed" }

const programNotes = (entry: PickEntry): readonly Note[] => {
  if (entry.models === null) return [{ words: `${entry.shown} has not been asked for its models yet.`, tone: "plain" }]
  const failed = entry.models.failed
  return failed !== null && failedLast(entry.models) ? [{ words: `${entry.shown}'s last ask for its models failed: ${failed.why}`, tone: "failed" }] : []
}

const money = (amount: number): string => (Number.isInteger(amount) ? `$${String(amount)}` : `$${amount.toFixed(2)}`)

const tokens = (count: number): string => count.toLocaleString("en-US")

export const offerFacts = (offer: ModelOffer): readonly string[] => [
  ...(offer.route === null ? [] : [offer.route]),
  ...(offer.price === null ? [] : [`${money(offer.price.input)} in · ${money(offer.price.output)} out / 1M`]),
]

export const offerHover = (offer: ModelOffer): string | null => {
  const said = [
    offer.context === null ? null : `Context ${tokens(offer.context)} tokens`,
    offer.output === null ? null : `Output up to ${tokens(offer.output)} tokens`,
    offer.reasoning === true ? "Reasoning" : null,
    offer.images === true ? "Images" : null,
  ].filter((one) => one !== null)
  return said.length === 0 ? null : said.join(" · ")
}

export const recentFirst = (offers: readonly ModelOffer[], program: ProgramName, recent: readonly RecentModel[]): readonly ModelOffer[] => {
  const leading = recent.filter((one) => one.program === program).flatMap((one) => offers.filter((offer) => offer.id === one.model))
  return [...leading, ...offers.filter((offer) => !leading.includes(offer))]
}

export const modelMatches = (offer: ModelOffer, program: ProgramName, query: string): boolean => {
  const terms = query.toLocaleLowerCase().trim().split(/\s+/).filter((term) => term !== "")
  const haystack = `${offer.name} ${offer.id} ${program}/${offer.id}`.toLocaleLowerCase()
  return terms.every((term) => haystack.includes(term))
}

type Path = { readonly program: ProgramName; readonly credential: PickedCredential }

type Follow = Extract<RouteChoice, { readonly kind: "garden" | "ladder" }>

type Look = { readonly kind: "follow"; readonly follow: Follow } | { readonly kind: "program"; readonly path: Path }

type Column = "rail" | "list" | "levels"

type RailItem = { readonly key: string; readonly label: string; readonly mark: { readonly kind: "program"; readonly of: string } | { readonly kind: "glyph"; readonly icon: IconName }; readonly badge: string | null; readonly chosen: boolean; readonly look: Look }

type ListRow = { readonly key: string; readonly label: string; readonly from: string | null; readonly mark: string | null; readonly facts: readonly string[]; readonly hover: string | null; readonly chosen: boolean; readonly path: Path; readonly offer: ModelOffer | null }

type LevelRow = { readonly key: string; readonly label: string; readonly chosen: boolean; readonly effort: Effort | null }

const pickedOf = (chosen: RouteChoice | null): Picked | null => (chosen !== null && chosen.kind === "picked" ? chosen.picked : null)

const sameChoice = (one: RouteChoice | null, other: RouteChoice): boolean => JSON.stringify(one) === JSON.stringify(other)

const credentialKey = (credential: PickedCredential): string => (credential.kind === "own" ? "own" : `${credential.kind}:${credential.name}`)

const pathKey = (path: Path): string => `${path.program}/${credentialKey(path.credential)}`

const followKey = (follow: Follow): string => (follow.kind === "garden" ? "follow-garden" : `follow-${follow.ladder}`)

const lookKey = (look: Look): string => (look.kind === "follow" ? followKey(look.follow) : `program-${pathKey(look.path)}`)

const rowKey = (path: Path, offer: ModelOffer | null): string => `${pathKey(path)}:${offer === null ? "own" : offer.id}`

const levelKey = (effort: Effort | null): string => `level-${effort ?? "own"}`

const samePath = (one: Path, other: Path): boolean => one.program === other.program && sameCredential(one.credential, other.credential)

const credentialsOf = (entry: PickEntry): readonly PickedCredential[] => [OWN_SIGN_IN, ...entry.accounts]

const programLabel = (entry: PickEntry, credential: PickedCredential): string => (entry.accounts.length === 0 ? entry.shown : `${entry.shown} · ${standsOnWords(credential)}`)

const initialsOf = (name: string): string => {
  const words = name.trim().split(/\s+/)
  return (words.length > 1 ? words.map((word) => word.charAt(0)).join("") : name.trim()).slice(0, 2).toLocaleLowerCase()
}

const badgesOf = (names: readonly string[]): readonly string[] => {
  const made = names.map(initialsOf)
  return made.map((badge, place) => (made.filter((one) => one === badge).length > 1 ? String(place + 1) : badge))
}

const badgeOf = (badges: readonly string[], place: number): string | null => badges[place] ?? null

const followsOf = (pickable: Pickable, ladders: LaddersOffered): readonly Follow[] => {
  if (ladders === "none" || pickable.ladders.length === 0) return []
  if (ladders === "garden" || pickable.ladders.length < 2) return [{ kind: "garden" }]
  return [{ kind: "garden" }, ...pickable.ladders.map((ladder): Follow => ({ kind: "ladder", ladder }))]
}

const railOf = (pickable: Pickable, ladders: LaddersOffered, chosen: RouteChoice | null): readonly RailItem[] => {
  const was = pickedOf(chosen)
  const offered = followsOf(pickable, ladders)
  const mapBadges = badgesOf(offered.flatMap((follow) => (follow.kind === "ladder" ? [follow.ladder] : [])))
  const follows = offered.map((follow, place): RailItem => ({ key: followKey(follow), label: follow.kind === "garden" ? GARDENS_LADDER : follow.ladder, mark: { kind: "glyph", icon: follow.kind === "garden" ? "sprout" : "retry" }, badge: follow.kind === "garden" ? null : badgeOf(mapBadges, place - 1), chosen: sameChoice(chosen, follow), look: { kind: "follow", follow } }))
  const programs = pickable.entries
    .filter((entry) => entry.on)
    .flatMap((entry) => {
      const accountBadges = badgesOf(entry.accounts.map((account) => account.name))
      return credentialsOf(entry).map((credential, place): RailItem => {
        const path: Path = { program: entry.name, credential }
        return { key: lookKey({ kind: "program", path }), label: programLabel(entry, credential), mark: { kind: "program", of: entry.kind }, badge: credential.kind === "own" ? null : badgeOf(accountBadges, place - 1), chosen: was !== null && samePath(was, path), look: { kind: "program", path } }
      })
    })
  return [...follows, ...programs]
}

type Seen = { readonly query: string; readonly recent: readonly RecentModel[]; readonly now: RunsNow }

const chosenModel = (was: Picked | null, path: Path, offer: ModelOffer | null): boolean => was !== null && samePath(was, path) && was.model === (offer?.id ?? null)

const modelRow = (path: Path, offer: ModelOffer | null, was: Picked | null, from: string | null, mark: string | null): ListRow => ({
  key: rowKey(path, offer),
  label: offer?.name ?? PROGRAMS_OWN_CHOICE,
  from,
  mark,
  facts: offer === null ? [] : offerFacts(offer),
  hover: offer === null ? null : offerHover(offer),
  chosen: chosenModel(was, path, offer),
  path,
  offer,
})

const listOf = (entry: PickEntry, path: Path, was: Picked | null, recent: readonly RecentModel[]): readonly ListRow[] => [modelRow(path, null, was, null, null), ...recentFirst(modelsOf(entry), entry.name, recent).map((offer) => modelRow(path, offer, was, null, null))]

const searchedOn = (entry: PickEntry, look: Look, was: Picked | null, now: RunsNow): PickedCredential => {
  if (look.kind === "program" && look.path.program === entry.name) return look.path.credential
  if (was !== null && was.program === entry.name) return was.credential
  return now.kind === "runs" && now.program === entry.name && now.credential !== null ? now.credential : OWN_SIGN_IN
}

const foundOf = (pickable: Pickable, look: Look, was: Picked | null, seen: Seen): readonly ListRow[] =>
  pickable.entries
    .filter((entry) => entry.on)
    .flatMap((entry) => {
      const path: Path = { program: entry.name, credential: searchedOn(entry, look, was, seen.now) }
      const from = programLabel(entry, path.credential)
      return recentFirst(modelsOf(entry), entry.name, seen.recent)
        .filter((offer) => modelMatches(offer, entry.name, seen.query))
        .map((offer) => modelRow(path, offer, was, from, entry.kind))
    })

const levelsOf = (row: ListRow | null, was: Picked | null): readonly LevelRow[] => {
  if (row === null || row.offer === null || row.offer.efforts.length === 0) return []
  const offer = row.offer
  return [null, ...offer.efforts].map((effort) => ({ key: levelKey(effort), label: effort ?? MODELS_OWN, chosen: chosenModel(was, row.path, offer) && was?.effort === effort, effort }))
}

const mapOf = (pickable: Pickable, follow: Follow): LadderName | null => {
  if (follow.kind === "ladder") return follow.ladder
  return pickable.ladders.length === 1 ? (pickable.ladders[0] ?? null) : null
}

const cardsOf = (pickable: Pickable, follow: Follow): readonly MapCard[] | null => {
  const named = mapOf(pickable, follow)
  return pickable.maps.find((map) => map.name === named)?.cards ?? null
}

const rowsOf = (pickable: Pickable | null, look: Look | null, entry: PickEntry | null, was: Picked | null, seen: Seen): readonly ListRow[] => {
  if (pickable === null || look === null) return []
  if (seen.query.trim() !== "") return foundOf(pickable, look, was, seen)
  return entry !== null && look.kind === "program" ? listOf(entry, look.path, was, seen.recent) : []
}

const listNameOf = (searching: boolean, entry: PickEntry | null, look: Look | null): string => {
  if (searching) return "Models found"
  if (entry === null || look === null || look.kind !== "program") return ""
  return entry.accounts.length === 0 ? `Models of ${entry.shown}` : `Models of ${entry.shown} on ${standsOnWords(look.path.credential)}`
}

const underOf = (active: Column, item: RailItem | null, row: ListRow | null, level: LevelRow | null): string | null => {
  if (active === "rail") return item?.key ?? null
  return active === "list" ? (row?.key ?? null) : (level?.key ?? null)
}

const onPath = (item: RailItem, program: ProgramName, credential: PickedCredential): boolean => item.look.kind === "program" && item.look.path.program === program && sameCredential(item.look.path.credential, credential)

const startLook = (rail: readonly RailItem[], opens: PickerOpens, now: RunsNow): Look | null => {
  const standing = now.kind === "runs" ? (now.credential ?? OWN_SIGN_IN) : OWN_SIGN_IN
  if (opens.kind === "effort") return (rail.find((item) => item.chosen && item.look.kind === "program" && item.look.path.program === opens.program) ?? rail.find((item) => onPath(item, opens.program, standing)))?.look ?? null
  const marked = rail.find((item) => item.chosen)
  if (marked !== undefined) return marked.look
  const first = rail[0]
  if (first !== undefined && first.look.kind === "follow") return first.look
  const running = now.kind === "runs" ? rail.find((item) => onPath(item, now.program, standing)) : undefined
  return (running ?? first)?.look ?? null
}

type Start = { readonly look: string | null; readonly row: string | null; readonly level: string | null; readonly column: Column }

const startOf = (rail: readonly RailItem[], chosen: RouteChoice | null, opens: PickerOpens, now: RunsNow): Start => {
  const look = startLook(rail, opens, now)
  if (look === null || look.kind === "follow") return { look: look === null ? null : lookKey(look), row: null, level: null, column: "rail" }
  if (opens.kind === "effort") return { look: lookKey(look), row: `${pathKey(look.path)}:${opens.model}`, level: levelKey(opens.effort), column: "levels" }
  const was = pickedOf(chosen)
  if (was === null || !samePath(was, look.path)) return { look: lookKey(look), row: null, level: null, column: "rail" }
  return { look: lookKey(look), row: `${pathKey(look.path)}:${was.model ?? "own"}`, level: levelKey(was.effort), column: was.effort === null ? "list" : "levels" }
}

const recorded = (choice: RouteChoice): RecentModel | null => (choice.kind === "picked" && choice.picked.model !== null ? { program: choice.picked.program, model: choice.picked.model } : null)

const at = <T extends { readonly key: string }>(items: readonly T[], key: string | null): number => Math.max(0, items.findIndex((item) => item.key === key))

const stepped = <T extends { readonly key: string }>(items: readonly T[], key: string | null, by: string): string | null => {
  const now = at(items, key)
  const to: Readonly<Record<string, number>> = { ArrowDown: now + 1, ArrowUp: now - 1, Home: 0, End: items.length - 1 }
  const next = to[by]
  return next === undefined || items.length === 0 ? null : items[(next + items.length) % items.length]!.key
}

const OPTION = "flex cursor-pointer items-center gap-2 rounded-tab text-ink phone:min-h-10"

const lit = (under: boolean): string => (under ? "bg-selected" : "bg-transparent hover:bg-hover")

function Check() {
  return (
    <span className="flex-none text-ink">
      <Icon name="check" size={13} />
    </span>
  )
}

function NoteLine({ note }: { readonly note: Note }) {
  return <p className={cx("m-0 px-3 py-1 text-meta", note.tone === "failed" ? "text-red" : "text-muted")}>{note.words}</p>
}

const described = (row: ListRow): Readonly<Record<string, string>> => {
  const told = [...row.facts, ...(row.hover === null ? [] : [row.hover])]
  if (told.length === 0) return {}
  return { "aria-description": told.join(" · "), ...(row.hover === null ? {} : { title: row.hover }) }
}

function RunsNowLine({ now, picks }: { readonly now: RunsNow; readonly picks: Picks }) {
  if (now.kind === "unstarted") return <div className="min-w-0 flex-1" />
  return (
    <div data-runs-now="" className="min-w-0 flex-1">
      <p className="m-0 flex items-start gap-2 text-ui text-ink">
        <span className="flex h-[1lh] flex-none items-center">
          <ProgramMark kind={picks.kind === "read" ? kindIn(picks.pickable.entries, now.program) : null} size={14} />
        </span>
        <span className="min-w-0 break-words">{now.words}</span>
      </p>
      {now.held === null ? null : <p className="m-0 pt-1 text-meta text-red">{now.held}</p>}
    </div>
  )
}

const standsOnCard = (now: RunsNow, card: MapCard): boolean => now.kind === "runs" && now.program === card.program && sameCredential(now.credential ?? card.credential, card.credential)

function Cards({ label, cards, pickable, now }: { readonly label: string; readonly cards: readonly MapCard[]; readonly pickable: Pickable; readonly now: RunsNow }) {
  const stands = cards.findIndex((card) => standsOnCard(now, card))
  return (
    <ol aria-label={label} className="m-0 flex list-none flex-col gap-1 p-0">
      {cards.map((card, place) => (
        <li key={`${card.program}/${credentialKey(card.credential)}`} data-stands={place === stands ? "" : undefined} className="flex flex-col rounded-tab px-3 py-[6px]">
          <span className="flex items-center gap-2 text-ui text-ink">
            <ProgramMark kind={kindIn(pickable.entries, card.program)} size={14} />
            <span className="min-w-0 break-words">
              {`${shownIn(pickable.entries, card.program)} · ${standsOnWords(card.credential)}`}
              {place === stands ? <span className="text-muted"> · now</span> : null}
            </span>
          </span>
          {place === stands && now.kind === "runs" && now.held !== null ? <p className="m-0 pl-[22px] pt-1 text-meta text-red">{now.held}</p> : null}
        </li>
      ))}
    </ol>
  )
}

export function RoutePicker(props: RoutePickerProps) {
  return (
    <div
      className="fixed inset-0 z-[var(--z-dialog)] grid place-items-center bg-scrim"
      onClick={(event) => {
        event.stopPropagation()
        if (event.target === event.currentTarget) props.onClose()
      }}
    >
      <Picker {...props} />
    </div>
  )
}

const SEARCH_FIRST = ':root:not([data-phone]):not([data-tablet]) input[type="search"]'

function Picker({ title, picks, chosen, now, ladders, opens, host, onModel, onChoose, onSettings, onClose }: RoutePickerProps) {
  const pickable = picks.kind === "read" ? picks.pickable : null
  const rail = pickable === null ? [] : railOf(pickable, ladders, chosen)
  const [start] = useState(() => startOf(rail, chosen, opens, now))
  const [lookAt, setLook] = useState<string | null>(start.look)
  const [rowAt, setRow] = useState<string | null>(start.row)
  const [levelAt, setLevel] = useState<string | null>(start.level)
  const [column, setColumn] = useState<Column>(start.column)
  const [query, setQuery] = useState("")
  const recent = useRecentModels(host.recents)
  const root = useRef<HTMLDivElement | null>(null)
  const search = useRef<HTMLInputElement | null>(null)
  const trap = useOverlayFocus(root, SEARCH_FIRST, ALWAYS_RETURNS_FOCUS)
  const ids = useId()
  const was = pickedOf(chosen)
  const searching = query.trim() !== ""
  const item = rail[at(rail, lookAt)] ?? null
  const look = item?.look ?? null
  const entry = pickable !== null && look !== null && look.kind === "program" ? (pickable.entries.find((one) => one.name === look.path.program) ?? null) : null
  const rows = rowsOf(pickable, look, entry, was, { query, recent, now })
  const row = rows.find((one) => one.key === rowAt) ?? (searching ? (rows[0] ?? null) : null)
  const levels = levelsOf(row, was)
  const shownColumn = levels.length === 0 && column === "levels" ? "list" : column
  const active = searching && shownColumn === "rail" ? "list" : shownColumn
  const underKey = underOf(active, item, row, levels[at(levels, levelAt)] ?? null)
  const optionId = (key: string): string => `${ids}-${active}-${key}`
  const underId = underKey === null ? null : optionId(underKey)
  useEffect(() => {
    const shown = underId === null ? null : document.getElementById(underId)
    shown?.scrollIntoView?.({ block: "nearest" })
  }, [underId])
  const choose = (choice: RouteChoice): void => {
    const model = recorded(choice)
    if (model !== null) host.recents.note(model)
    onChoose(choice)
  }
  const lookInto = (next: RailItem): void => {
    setLook(next.key)
    setRow(null)
    setColumn("rail")
  }
  const markedLevel = (next: ListRow): string => levelsOf(next, was).find((one) => one.chosen)?.key ?? levelKey(null)
  const pressRow = (next: ListRow): void => {
    setRow(next.key)
    setColumn("list")
    if (next.offer === null || next.offer.efforts.length === 0) return choose({ kind: "picked", picked: { ...next.path, model: next.offer?.id ?? null, effort: null } })
    setLevel(markedLevel(next))
    if (onModel !== null) onModel({ ...next.path, model: next.offer.id, effort: null })
  }
  const pressLevel = (level: LevelRow): void => {
    if (row === null || row.offer === null) return
    choose({ kind: "picked", picked: { ...row.path, model: row.offer.id, effort: level.effort } })
  }
  const enter = (): void => {
    if (active === "levels") return pressLevel(levels[at(levels, levelAt)]!)
    if (active === "list" && row !== null) return pressRow(row)
    if (look !== null && look.kind === "follow" && !sameChoice(chosen, look.follow)) return choose(look.follow)
    if (look !== null && look.kind === "program") intoList()
  }
  const intoList = (): void => {
    setRow(row?.key ?? rows[0]?.key ?? null)
    setColumn("list")
  }
  const across = (key: string): void => {
    if (key === "ArrowRight" && active === "rail" && look !== null && look.kind === "program") return intoList()
    if (key === "ArrowRight" && active === "list" && row !== null && levels.length > 0) {
      setLevel(markedLevel(row))
      return setColumn("levels")
    }
    if (key === "ArrowLeft" && active === "levels") return setColumn("list")
    if (key === "ArrowLeft" && active === "list" && !searching) setColumn("rail")
  }
  const along = (key: string): void => {
    if (active === "rail") {
      const next = rail.find((one) => one.key === stepped(rail, item?.key ?? null, key))
      return next === undefined ? undefined : lookInto(next)
    }
    if (active === "list") {
      const next = stepped(rows, row?.key ?? null, key)
      if (next !== null) setRow(next)
      return setColumn("list")
    }
    setLevel(stepped(levels, levels[at(levels, levelAt)]?.key ?? null, key))
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const typing = event.target instanceof HTMLInputElement
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      return onClose()
    }
    if (event.key === "Tab") {
      event.stopPropagation()
      return trap(event)
    }
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key) && !(typing && ["Home", "End"].includes(event.key) && searching)) {
      event.preventDefault()
      event.stopPropagation()
      return along(event.key)
    }
    if ((event.key === "ArrowRight" || event.key === "ArrowLeft") && !(typing && searching)) {
      event.preventDefault()
      event.stopPropagation()
      return across(event.key)
    }
    if (event.key === "Enter" || (event.key === " " && !typing)) {
      event.preventDefault()
      event.stopPropagation()
      return enter()
    }
    if (event.key.length === 1 && !typing && !event.metaKey && !event.ctrlKey) search.current?.focus()
  }
  const onAny = pickable !== null && pickable.entries.some((one) => one.on)
  const follow = look !== null && look.kind === "follow" && !searching ? look.follow : null
  const cards = follow === null || pickable === null ? null : cardsOf(pickable, follow)
  const listName = listNameOf(searching, entry, look)
  return (
    <div ref={root} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className="flex h-[min(440px,calc(100dvh-140px))] w-[600px] max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-palette bg-surface shadow-pop outline-none phone:h-[min(640px,calc(100dvh-96px))]" onKeyDown={onKeyDown} data-route-picker="">
      {now.kind === "unstarted" ? <div className="flex h-9 flex-none items-center border-b border-line px-3 text-meta font-semibold text-muted">{title}</div> : null}
      <div className="flex min-h-0 flex-1 phone:flex-col">
        {searching || rail.length === 0 ? null : (
          <div role="listbox" aria-label="Programs" aria-activedescendant={active === "rail" && underId !== null ? underId : undefined} className="flex w-[52px] flex-none flex-col items-center gap-1 overflow-y-auto border-r border-line p-[6px] phone:w-auto phone:flex-row phone:overflow-x-auto phone:border-b phone:border-r-0">
            {rail.map((one) => (
              <div
                key={one.key}
                role="option"
                id={optionId(one.key)}
                aria-label={one.label}
                title={one.label}
                aria-selected={active === "rail" && one.key === underKey}
                data-chosen={one.chosen ? "" : undefined}
                className={cx(OPTION, "relative size-10 flex-none justify-center", lit(one.key === item?.key))}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => lookInto(one)}
              >
                {one.mark.kind === "program" ? <ProgramMark kind={one.mark.of} size={16} /> : <Icon name={one.mark.icon} size={16} />}
                {one.badge === null ? null : (
                  <span data-account-badge="" className="absolute bottom-[2px] right-[2px] rounded-full bg-surface px-[3px] text-[9px] leading-[12px] text-muted">
                    {one.badge}
                  </span>
                )}
                {one.chosen ? <span aria-hidden="true" className="absolute bottom-[3px] left-1/2 size-[5px] -translate-x-1/2 rounded-full bg-ink" /> : null}
              </div>
            ))}
          </div>
        )}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {entry !== null && look !== null && look.kind === "program" && entry.accounts.length > 0 && !searching ? <div className="flex-none px-3 pt-2 text-eyebrow uppercase text-faint">{standsOnWords(look.path.credential)}</div> : null}
          {onAny ? (
            <div className={cx("flex h-10 flex-none items-center gap-2 border-b border-line px-3 text-muted", UNDERLINE_FOCUS_RING)}>
              <Icon name="search" size={14} />
              <input
                ref={search}
                type="search"
                aria-label="Search models"
                placeholder="Search models…"
                autoCorrect="off"
                autoCapitalize="off"
                autoComplete="off"
                spellCheck={false}
                className="min-w-0 flex-1 appearance-none border-0 bg-transparent p-0 font-sans text-ui text-ink outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:appearance-none"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value)
                  setRow(null)
                  setColumn("list")
                }}
              />
            </div>
          ) : null}
          <div data-picker-list="" className="min-h-0 flex-1 overflow-y-auto p-[6px]">
            {picks.kind === "reading" ? <p className="m-0 px-3 py-2 text-meta text-muted">Reading what may be picked…</p> : null}
            {picks.kind === "refused" ? (
              <p role="alert" className="m-0 px-3 py-2 text-meta text-red">
                {picks.why}
              </p>
            ) : null}
            {pickable !== null && !onAny ? <NoteLine note={{ words: "No program is on for this machine.", tone: "plain" }} /> : null}
            {follow === null || pickable === null ? null : (
              <div className="flex flex-col gap-2">
                {cards === null ? null : <Cards label={follow.kind === "garden" ? GARDENS_LADDER : follow.ladder} cards={cards} pickable={pickable} now={now} />}
                {sameChoice(chosen, follow) ? null : (
                  <div className="px-3">
                    <Press kind="quiet" icon={follow.kind === "garden" ? "sprout" : "retry"} onClick={() => choose(follow)}>
                      {follow.kind === "garden" ? FOLLOW_GARDEN : `Follow ${follow.ladder}`}
                    </Press>
                  </div>
                )}
              </div>
            )}
            {entry === null || searching ? null : programNotes(entry).map((note) => <NoteLine key={note.words} note={note} />)}
            {searching && rows.length === 0 ? <NoteLine note={{ words: NO_MATCH, tone: "plain" }} /> : null}
            {listName === "" || (searching && rows.length === 0) ? null : (
              <div role="listbox" aria-label={listName} aria-activedescendant={active === "list" && underId !== null ? underId : undefined} className="flex flex-col">
                {rows.map((one) => (
                  <div
                    key={one.key}
                    role="option"
                    id={optionId(one.key)}
                    aria-label={one.label}
                    aria-selected={active === "list" && one.key === underKey}
                    data-chosen={one.chosen ? "" : undefined}
                    {...described(one)}
                    className={cx(OPTION, "min-h-8 px-3 py-1", lit(active === "list" && one.key === underKey), one.key === row?.key && active !== "list" ? "bg-hover" : "")}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => pressRow(one)}
                  >
                    {one.mark === null ? null : <ProgramMark kind={one.mark} size={14} />}
                    <span className="min-w-0 flex-1 whitespace-normal break-words text-ui text-ink">
                      {one.label}
                      {one.from === null ? null : <span className="text-meta text-faint">{` · ${one.from}`}</span>}
                      {one.facts.length === 0 ? null : (
                        <span data-row-facts="" className="block text-meta text-faint">
                          {one.facts.join(" · ")}
                        </span>
                      )}
                    </span>
                    {one.chosen ? <Check /> : null}
                    {one.offer !== null && one.offer.efforts.length > 0 ? (
                      <span className="flex-none text-faint">
                        <Icon name="chevron_r" size={12} />
                      </span>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        {levels.length === 0 || row === null || row.offer === null ? null : (
          <div className="flex w-[168px] flex-none flex-col border-l border-line phone:w-auto phone:border-l-0 phone:border-t">
            <div className="flex-none px-3 pt-2">
              <div className="text-eyebrow uppercase text-faint">Effort</div>
              <div className="break-words text-meta text-muted">{row.offer.name}</div>
            </div>
            <div role="listbox" aria-label={`Effort of ${row.offer.name}`} aria-activedescendant={active === "levels" && underId !== null ? underId : undefined} className="flex min-h-0 flex-1 flex-col overflow-y-auto p-[6px] phone:flex-row phone:flex-wrap phone:gap-1">
              {levels.map((one) => (
                <div
                  key={one.key}
                  role="option"
                  id={optionId(one.key)}
                  aria-label={one.label}
                  aria-selected={active === "levels" && one.key === underKey}
                  data-chosen={one.chosen ? "" : undefined}
                  className={cx(OPTION, "min-h-8 px-3 py-1", lit(active === "levels" && one.key === underKey))}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => pressLevel(one)}
                >
                  <span className="min-w-0 flex-1 whitespace-normal break-words text-ui text-ink">{one.label}</span>
                  {one.chosen ? <Check /> : null}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className="flex flex-none items-start gap-2 border-t border-line px-3 py-2">
        <RunsNowLine now={now} picks={picks} />
        <button type="button" aria-label={SETTINGS} title={SETTINGS} className="inline-flex size-7 flex-none cursor-pointer items-center justify-center rounded-press border-0 bg-transparent text-muted hover:bg-hover phone:size-10" onClick={onSettings}>
          <Icon name="settings" size={14} />
        </button>
      </div>
    </div>
  )
}

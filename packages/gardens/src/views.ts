import { ageOf } from "../../kit/src/age"
import { STATE_WORD } from "../../kit/src/primitives"
import type { TendBoardSession, TendBoardStation } from "../../protocol/src/client"
import { regionOf, shownRegions, type GardenBoard, type Proposal, type Proposer } from "../../protocol/src/garden-board"
import { own } from "../../protocol/src/garden-starter-boards"
import { SHAPES, sourceKey, type Region, type Shape } from "../../protocol/src/garden-template"
import { HOME_GARDEN_ID, HOME_MACHINE } from "../../protocol/src/garden-home"
import { isRecord } from "../../protocol/src/wire-vocabulary"
import { askHoldsSecret, type AskAbout, type SessionAsk } from "../../protocol/src/session-ask"
import { HOME_NAME, LETTERS, tendiesWords, type Choice, type Garden, type Palette, type Tendy } from "./garden"

export type Tone = "plain" | "ok" | "warn"

export type Layout = { readonly kind: "locked" } | { readonly kind: "changes"; readonly count: number }

export type TendyHeaderView = {
  readonly garden: string
  readonly name: string
  readonly palette: Palette
  readonly role: string | null
  readonly facts: readonly string[]
  readonly said: string
}

type Lettered = { readonly key: string; readonly label: string }

type AskOption = Lettered & { readonly act: Act }

type AskWho = { readonly id: string; readonly name: string; readonly role: string; readonly palette: Palette; readonly garden: string }

export type Ask = {
  readonly key: string
  readonly who: AskWho
  readonly at: string
  readonly question: string
  readonly questions: number
  readonly options: readonly AskOption[]
  readonly open: Act
  readonly about: AskAbout | null
}

export type PlacedAsk = Ask & { readonly about: AskAbout }

export type TendAsk = { readonly key: string; readonly ask: SessionAsk }

export type TendAsks =
  | { readonly phase: "loading" }
  | { readonly phase: "failed"; readonly message: string }
  | { readonly phase: "ready"; readonly bySession: ReadonlyMap<string, readonly TendAsk[]> }

export type AsksRead = { readonly phase: "ready" } | { readonly phase: "loading" } | { readonly phase: "failed"; readonly message: string; readonly retry: Act }

export type Trouble = { readonly role: string; readonly words: string }

export type AsksView = { readonly asks: readonly Ask[]; readonly troubles: readonly Trouble[]; readonly read: AsksRead }

export type TendyState = "needs" | "working" | "idle"

type Moves = { readonly role: string; readonly roles: readonly Choice[]; readonly parent: string; readonly parents: readonly Choice[] }

export type TendyRowView = {
  readonly id: string
  readonly name: string
  readonly role: string
  readonly palette: Palette
  readonly place: string
  readonly line: string
  readonly age: string
  readonly state: TendyState
  readonly machine: string | null
  readonly moves: Moves
  readonly started: readonly TendyRowView[]
}

export type TendiesView = { readonly tendies: readonly TendyRowView[] }

type RunningItem = { readonly name: string; readonly line: string; readonly tone: Tone }

export type RunningView = { readonly items: readonly RunningItem[] }

type ListItem = { readonly id: string; readonly title: string; readonly end: string; readonly word: string | null; readonly tone: Tone }

export type ListView = { readonly from: string; readonly items: readonly ListItem[] }

export type DrawingView = { readonly by: string; readonly html: string }

export type SurfaceView = { readonly tendy: string }

export type ConversationView = SurfaceView & { readonly started: readonly TendyRowView[] }

export type CanvasView = SurfaceView & { readonly asks: readonly PlacedAsk[] }

export type ShapeViews = {
  readonly tendy: TendyHeaderView
  readonly asks: AsksView
  readonly tendies: TendiesView
  readonly list: ListView
  readonly running: RunningView
  readonly drawing: DrawingView
  readonly conversation: ConversationView
  readonly canvas: CanvasView
}

export type SourceView = { readonly [S in Shape]: { readonly shape: S; readonly view: ShapeViews[S] } }[Shape]

export type Talk = { readonly kind: "tendy"; readonly tendy: string } | { readonly kind: "choose"; readonly tendies: readonly Choice[] }

export type FloatingTendy = {
  readonly name: string
  readonly palette: Palette
  readonly role: string | null
  readonly facts: readonly string[]
  readonly bubble: string | null
  readonly talk: Talk | null
  readonly canSpawn: boolean
}

export type ProposalView = { readonly id: string; readonly change: "add" | "move" | "remove"; readonly by: string }

export type BoardRegion = { readonly region: Region; readonly view: SourceView | null; readonly proposals: readonly ProposalView[] }

export type Board = {
  readonly garden: string
  readonly id: string
  readonly regions: readonly BoardRegion[]
  readonly layout: Layout
  readonly tendy: FloatingTendy
}

export type Tab =
  | { readonly kind: "home" }
  | { readonly kind: "tendy"; readonly id: string; readonly name: string }
  | { readonly kind: "archive" }

export type OpenTab = Exclude<Tab, { readonly kind: "home" }>

export type TendyTab = Extract<Tab, { readonly kind: "tendy" }>

export const tabKey = (tab: Tab): string => (tab.kind === "tendy" ? `tendy:${tab.id}` : tab.kind)

export type Act =
  | { readonly kind: "open"; readonly tab: Tab }
  | { readonly kind: "close"; readonly tab: OpenTab }
  | { readonly kind: "answer"; readonly ask: string; readonly option: string }
  | { readonly kind: "answer-ask"; readonly tendy: string; readonly ask: string; readonly value: string }
  | { readonly kind: "open-at"; readonly tab: TendyTab; readonly about: AskAbout }
  | { readonly kind: "read-asks" }
  | { readonly kind: "rename"; readonly tendy: string }
  | { readonly kind: "move"; readonly tendy: string; readonly role: string }
  | { readonly kind: "adopt"; readonly tendy: string; readonly parent: string }
  | { readonly kind: "restart"; readonly tendy: string }
  | { readonly kind: "archive"; readonly tendy: string }
  | { readonly kind: "spawn"; readonly garden: string }
  | { readonly kind: "jump"; readonly garden: string }
  | { readonly kind: "home-tendy"; readonly tendy: string }
  | { readonly kind: "drop"; readonly garden: string; readonly proposal: string }
  | { readonly kind: "discard"; readonly garden: string }
  | { readonly kind: "lock"; readonly garden: string }

export type Acts = (act: Act) => Promise<void> | void

const isWords = (words: string | undefined): words is string => words !== undefined && words !== ""

const lineOf = (session: TendBoardSession): string =>
  [session.conversation?.question, session.conversation?.statusLine, session.subtitle].find(isWords) ?? ""

const isAsking = (session: TendBoardSession): boolean => {
  const conversation = session.conversation
  return conversation !== undefined && (conversation.question !== undefined || conversation.ask !== undefined || conversation.asks.waiting > 0)
}

const isWorking = (session: TendBoardSession): boolean => session.conversation?.status === "running" || session.conversation?.status === "compacting"

const stateOf = (session: TendBoardSession): TendyState => {
  if (isAsking(session)) return "needs"
  return isWorking(session) ? "working" : "idle"
}

const layoutOf = (board: GardenBoard): Layout => (board.proposals.length === 0 ? { kind: "locked" } : { kind: "changes", count: board.proposals.length })

const ROLE_PALETTES: readonly Palette[] = ["station-1", "station-2", "station-3", "station-4", "station-5", "station-6"]


const HOME_CHOICE: Choice = { value: HOME_GARDEN_ID, label: HOME_NAME }

const TENDY_SOURCE = sourceKey(own("garden.tendy"))
const TENDIES_SOURCE = sourceKey(own("garden.tendies"))
const ASKS_SOURCE = sourceKey(own("garden.asks"))
const RUNNING_SOURCE = sourceKey(own("garden.running"))
const CONVERSATION_SOURCE = sourceKey(own("garden.conversation"))
const CANVAS_SOURCE = sourceKey(own("garden.canvas"))

const bubbleOf = (asking: number): string | null => {
  if (asking === 0) return null
  return asking === 1 ? "1 ask waits on you." : `${asking} asks wait on you.`
}

const isPlaced = (ask: Ask): ask is PlacedAsk => ask.about !== null

const READ_ASKS: Act = { kind: "read-asks" }

const asksReadOf = (tendAsks: TendAsks): AsksRead => {
  if (tendAsks.phase === "failed") return { phase: "failed", message: tendAsks.message, retry: READ_ASKS }
  return { phase: tendAsks.phase }
}

const NO_TEND_ASKS: ReadonlyMap<string, readonly TendAsk[]> = new Map()

const isFed = (value: unknown): value is SourceView => isRecord(value) && (SHAPES as readonly unknown[]).includes(value.shape) && isRecord(value.view)

const feedsOf = (station: TendBoardStation): readonly (readonly [string, SourceView])[] => {
  const draw = station.draw
  if (!isRecord(draw) || !isRecord(draw.sources)) return []
  return Object.entries(draw.sources).flatMap(([name, fed]) => (isFed(fed) ? [[`${station.id}.${name}`, fed] as const] : []))
}

export const boardsOf = (garden: Garden, now: number, tendAsksIn: TendAsks): ((tab: Tab) => Board | null) => {
  const { tendies, tendy: tendyOf, childrenOf, stations } = garden
  const descendantsOf = (id: string): readonly Tendy[] => childrenOf(id).flatMap((child) => [child, ...descendantsOf(child.session.id)])
  const machineOf = (machine: string): string | null =>
    machine === HOME_MACHINE ? null : garden.pins.find((pin) => pin.machineId === machine)?.pinned ?? machine
  const homeTendy = garden.home.tendy.kind === "tendy" ? tendyOf(garden.home.tendy.id) : undefined
  const palettes = new Map(stations.map((station, index) => [station.id, ROLE_PALETTES[index % ROLE_PALETTES.length]!]))
  const paletteOf = (role: string): Palette => palettes.get(role)!

  const movesOf = (tendy: Tendy): Moves => {
    const parent = tendy.parent
    return {
      role: tendy.station.id,
      roles: tendy.session.conversation === undefined ? garden.rolesIn(parent) : garden.rolesOffered(parent),
      parent,
      parents: [
        HOME_CHOICE,
        ...garden.parentsFor(tendy).map((other) => ({ value: other.session.id, label: other.session.displayName })),
      ],
    }
  }

  const rowOf = (tendy: Tendy): TendyRowView => ({
    id: tendy.session.id,
    name: tendy.session.displayName,
    role: tendy.station.title,
    palette: paletteOf(tendy.station.id),
    place: garden.placeOf(tendy),
    line: lineOf(tendy.session),
    age: ageOf(tendy.session.lastActiveAt ?? tendy.session.createdAt, now),
    state: stateOf(tendy.session),
    machine: machineOf(tendy.session.machine),
    moves: movesOf(tendy),
    started: childrenOf(tendy.session.id).map(rowOf),
  })

  const whoOf = (tendy: Tendy): AskWho => ({ id: tendy.session.id, name: tendy.session.displayName, role: tendy.station.title, palette: paletteOf(tendy.station.id), garden: garden.placeOf(tendy) })

  const lettered = (labels: readonly string[], actOf: (option: Lettered) => Act): readonly AskOption[] =>
    labels.slice(0, LETTERS.length).map((label, index) => {
      const option = { key: LETTERS[index]!, label }
      return { ...option, act: actOf(option) }
    })

  const openOf = (tendy: Tendy, about: AskAbout | null): Act => {
    const tab: TendyTab = { kind: "tendy", id: tendy.session.id, name: tendy.session.displayName }
    return about === null ? { kind: "open", tab } : { kind: "open-at", tab, about }
  }

  const tendAsks = tendAsksIn.phase === "ready" ? tendAsksIn.bySession : NO_TEND_ASKS
  const asksRead = asksReadOf(tendAsksIn)

  const programAskOf = (tendy: Tendy): readonly Ask[] => {
    const question = tendy.session.conversation?.question
    if (question === undefined) return []
    return [
      {
        key: tendy.session.id,
        who: whoOf(tendy),
        at: ageOf(tendy.session.lastActiveAt ?? tendy.session.createdAt, now),
        question,
        questions: 1,
        options: lettered(
          (tendy.session.conversation?.ask?.options ?? []).map((option) => option.label),
          ({ key }) => ({ kind: "answer", ask: tendy.session.id, option: key }),
        ),
        open: openOf(tendy, null),
        about: null,
      },
    ]
  }

  const tendAskOf = (tendy: Tendy, { key, ask }: TendAsk): Ask => {
    const pressable = ask.questions.length === 1 && !askHoldsSecret(ask)
    const about = ask.about ?? null
    return {
      key,
      who: whoOf(tendy),
      at: ageOf(ask.askedAt, now),
      question: ask.questions[0]?.question ?? "",
      questions: ask.questions.length,
      options: pressable
        ? lettered(ask.questions[0]!.options.map((option) => option.label), ({ label }) => ({ kind: "answer-ask", tendy: tendy.session.id, ask: ask.id, value: label }))
        : [],
      open: openOf(tendy, about),
      about,
    }
  }

  const askOf = (tendy: Tendy): readonly Ask[] => [
    ...programAskOf(tendy),
    ...(tendAsks.get(tendy.session.id) ?? []).map((ask) => tendAskOf(tendy, ask)),
  ]

  const running: readonly RunningItem[] = stations.map((station) => ({
    name: station.title,
    line: station.frame?.detail ?? tendiesWords(station.sessions.length),
    tone: station.frame === null ? "plain" : "warn",
  }))

  const troubles: readonly Trouble[] = stations.flatMap((station) => (station.frame === null ? [] : [{ role: station.title, words: station.frame.detail }]))

  const proposerOf = (by: Proposer): string => {
    if (by.kind === "person") return "you"
    if (by.kind === "tendy") return tendyOf(by.sessionId)?.session.displayName ?? by.sessionId
    return stations.find((station) => station.id === by.role)?.title ?? by.role
  }

  const proposalOf = (proposal: Proposal): ProposalView => ({ id: proposal.id, change: proposal.edit.kind, by: proposerOf(proposal.by) })

  const feeds = new Map(stations.flatMap(feedsOf))

  const surfacesOf = (tendy: Tendy | undefined): readonly (readonly [string, () => SourceView])[] => {
    if (tendy === undefined) return []
    const id = tendy.session.id
    return [
      [CONVERSATION_SOURCE, () => ({ shape: "conversation", view: { tendy: id, started: childrenOf(id).map(rowOf) } })],
      [CANVAS_SOURCE, () => ({ shape: "canvas", view: { tendy: id, asks: askOf(tendy).filter(isPlaced) } })],
    ]
  }

  const regionsOf = (board: GardenBoard, id: string, header: TendyHeaderView, members: readonly Tendy[], troubled: readonly Trouble[], tendy: Tendy | undefined): readonly BoardRegion[] => {
    const core = new Map<string, () => SourceView>([
      [TENDY_SOURCE, () => ({ shape: "tendy", view: header })],
      [TENDIES_SOURCE, () => ({ shape: "tendies", view: { tendies: childrenOf(id).map(rowOf) } })],
      [ASKS_SOURCE, () => ({ shape: "asks", view: { asks: members.flatMap(askOf), troubles: troubled, read: asksRead } })],
      [RUNNING_SOURCE, () => ({ shape: "running", view: { items: running } })],
      ...surfacesOf(tendy),
    ])
    return [...shownRegions(board)]
      .sort((left, right) => left.area.row - right.area.row || left.area.column - right.area.column)
      .map((region) => ({
        region,
        view: core.get(sourceKey(region.source))?.() ?? feeds.get(region.source.name) ?? null,
        proposals: board.proposals.filter((proposal) => regionOf(proposal.edit) === region.id).map(proposalOf),
      }))
  }

  const talkOn = (regions: readonly BoardRegion[], talk: Talk): Talk | null => (regions.some(({ view }) => view?.shape === "conversation") ? null : talk)
  const homeTalk: Talk =
    homeTendy === undefined
      ? { kind: "choose", tendies: tendies.map((each) => ({ value: each.session.id, label: each.session.displayName })) }
      : { kind: "tendy", tendy: homeTendy.session.id }

  const homeBoard = (): Board => {
    const header: TendyHeaderView = {
      garden: HOME_GARDEN_ID,
      name: HOME_NAME,
      palette: "home",
      role: null,
      facts: [tendiesWords(tendies.length)],
      said: homeTendy === undefined ? "" : lineOf(homeTendy.session),
    }
    const regions = regionsOf(garden.home.board, HOME_GARDEN_ID, header, tendies, troubles, homeTendy)
    return {
      garden: HOME_GARDEN_ID,
      id: garden.home.board.template.id,
      regions,
      layout: layoutOf(garden.home.board),
      tendy: {
        name: homeTendy?.session.displayName ?? HOME_NAME,
        palette: "home",
        role: null,
        facts: header.facts,
        bubble: bubbleOf(tendies.filter((tendy) => isAsking(tendy.session)).length),
        talk: talkOn(regions, homeTalk),
        canSpawn: garden.rolesOffered(HOME_GARDEN_ID).length > 0,
      },
    }
  }

  const tendyBoard = (tendy: Tendy): Board => {
    const id = tendy.session.id
    const name = tendy.session.displayName
    const machine = machineOf(tendy.session.machine)
    const members = [tendy, ...descendantsOf(id)]
    const started = members.length - 1
    const header: TendyHeaderView = {
      garden: id,
      name,
      palette: paletteOf(tendy.station.id),
      role: tendy.station.title,
      facts: [STATE_WORD[stateOf(tendy.session)], `in ${garden.placeOf(tendy)}`, machine === null ? "" : `on ${machine}`, started === 0 ? "" : tendiesWords(started)].filter(isWords),
      said: lineOf(tendy.session),
    }
    const asking = members.filter((member) => isAsking(member.session)).length
    const regions = regionsOf(tendy.session.board, id, header, members, [], tendy)
    return {
      garden: id,
      id: tendy.session.board.template.id,
      regions,
      layout: layoutOf(tendy.session.board),
      tendy: {
        name,
        palette: header.palette,
        role: header.role,
        facts: header.facts,
        bubble: bubbleOf(asking),
        talk: talkOn(regions, { kind: "tendy", tendy: id }),
        canSpawn: garden.rolesOffered(id).length > 0,
      },
    }
  }

  return (tab) => {
    if (tab.kind === "home") return homeBoard()
    if (tab.kind === "archive") return null
    const tendy = tendyOf(tab.id)
    return tendy === undefined ? null : tendyBoard(tendy)
  }
}

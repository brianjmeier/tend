import { ageOf } from "../../kit/src/age"
import { STATE_WORD } from "../../kit/src/primitives"
import type { TendBoardSession, TendBoardStation } from "../../protocol/src/client"
import type { GardenBoard, Proposal, Proposer } from "../../protocol/src/garden-board"
import { own } from "../../protocol/src/garden-starter-boards"
import { SHAPES, sourceKey, type BoardEdit, type Region, type Shape } from "../../protocol/src/garden-template"
import { HOME_GARDEN_ID, HOME_MACHINE } from "../../protocol/src/garden-home"
import { isRecord } from "../../protocol/src/wire-vocabulary"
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
  readonly layout: Layout
  readonly canStart: boolean
}

type AskOption = { readonly key: string; readonly label: string }

type AskWho = { readonly id: string; readonly name: string; readonly role: string; readonly garden: string }

export type Ask = {
  readonly who: AskWho
  readonly at: string
  readonly question: string
  readonly options: readonly AskOption[]
}

export type AsksView = { readonly asks: readonly Ask[] }

export type TendyState = "needs" | "working" | "idle"

type Moves = { readonly role: string; readonly roles: readonly Choice[]; readonly parent: string; readonly parents: readonly Choice[] }

export type TendyRowView = {
  readonly id: string
  readonly name: string
  readonly role: string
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

export type ShapeViews = {
  readonly tendy: TendyHeaderView
  readonly asks: AsksView
  readonly tendies: TendiesView
  readonly list: ListView
  readonly running: RunningView
  readonly drawing: DrawingView
  readonly conversation: SurfaceView
  readonly canvas: SurfaceView
}

export type SourceView = { readonly [S in Shape]: { readonly shape: S; readonly view: ShapeViews[S] } }[Shape]

export type Talk = { readonly kind: "tendy"; readonly tendy: string } | { readonly kind: "choose"; readonly tendies: readonly Choice[] }

export type FloatingTendy = {
  readonly name: string
  readonly palette: Palette
  readonly bubble: string | null
  readonly talk: Talk
}

export type ProposalView = { readonly id: string; readonly change: "add" | "move" | "remove"; readonly by: string }

type BoardRegion = { readonly region: Region; readonly view: SourceView | null; readonly proposals: readonly ProposalView[] }

export type Board = {
  readonly garden: string
  readonly id: string
  readonly regions: readonly BoardRegion[]
  readonly tendy: FloatingTendy | null
}

export type Tab =
  | { readonly kind: "home" }
  | { readonly kind: "tendy"; readonly id: string; readonly name: string }
  | { readonly kind: "archive" }

export type OpenTab = Exclude<Tab, { readonly kind: "home" }>

export const tabKey = (tab: Tab): string => (tab.kind === "tendy" ? `tendy:${tab.id}` : tab.kind)

export type Act =
  | { readonly kind: "open"; readonly tab: Tab }
  | { readonly kind: "close"; readonly tab: OpenTab }
  | { readonly kind: "answer"; readonly ask: string; readonly option: string }
  | { readonly kind: "rename"; readonly tendy: string }
  | { readonly kind: "move"; readonly tendy: string; readonly role: string }
  | { readonly kind: "adopt"; readonly tendy: string; readonly parent: string }
  | { readonly kind: "restart"; readonly tendy: string }
  | { readonly kind: "archive"; readonly tendy: string }
  | { readonly kind: "new-tendy"; readonly garden: string }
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

const editedRegion = (edit: BoardEdit): string => (edit.kind === "add" ? edit.region.id : edit.region)

const drawnRegions = (regions: readonly Region[], edit: BoardEdit): readonly Region[] => {
  if (edit.kind === "add") return [...regions.filter((region) => region.id !== edit.region.id), edit.region]
  if (edit.kind === "move") return regions.map((region) => (region.id === edit.region ? { ...region, area: edit.area } : region))
  return regions
}

const ROLE_PALETTES: readonly Palette[] = ["station-1", "station-2", "station-3", "station-4", "station-5", "station-6"]

const paletteOf = (role: string): Palette => ROLE_PALETTES[[...role].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 7919, 0) % ROLE_PALETTES.length]!

const HOME_CHOICE: Choice = { value: HOME_GARDEN_ID, label: HOME_NAME }

const isFed = (value: unknown): value is SourceView => isRecord(value) && (SHAPES as readonly unknown[]).includes(value.shape) && isRecord(value.view)

const feedsOf = (station: TendBoardStation): readonly (readonly [string, SourceView])[] => {
  const draw = station.draw
  if (!isRecord(draw) || !isRecord(draw.sources)) return []
  return Object.entries(draw.sources).flatMap(([name, fed]) => (isFed(fed) ? [[`${station.id}.${name}`, fed] as const] : []))
}

export const boardsOf = (garden: Garden, now: number): ((tab: Tab) => Board | null) => {
  const { tendies, tendy: tendyOf, childrenOf, stations } = garden
  const descendantsOf = (id: string): readonly Tendy[] => childrenOf(id).flatMap((child) => [child, ...descendantsOf(child.session.id)])
  const machineOf = (machine: string): string | null =>
    machine === HOME_MACHINE ? null : garden.pins.find((pin) => pin.machineId === machine)?.pinned ?? machine
  const homeTendy = garden.home.tendy.kind === "tendy" ? tendyOf(garden.home.tendy.id) : undefined

  const movesOf = (tendy: Tendy): Moves => {
    const parent = tendy.parent
    return {
      role: tendy.station.id,
      roles: garden.rolesIn(parent),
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
    line: lineOf(tendy.session),
    age: ageOf(tendy.session.lastActiveAt ?? tendy.session.createdAt, now),
    state: stateOf(tendy.session),
    machine: machineOf(tendy.session.machine),
    moves: movesOf(tendy),
    started: childrenOf(tendy.session.id).map(rowOf),
  })

  const askOf = (tendy: Tendy): readonly Ask[] => {
    const question = tendy.session.conversation?.question
    if (question === undefined) return []
    return [
      {
        who: { id: tendy.session.id, name: tendy.session.displayName, role: tendy.station.title, garden: garden.placeOf(tendy) },
        at: ageOf(tendy.session.lastActiveAt ?? tendy.session.createdAt, now),
        question,
        options: (tendy.session.conversation?.ask?.options ?? []).slice(0, LETTERS.length).map((option, index) => ({ key: LETTERS[index]!, label: option.label })),
      },
    ]
  }

  const running: readonly RunningItem[] = stations.map((station) => ({
    name: station.title,
    line: station.frame?.detail ?? tendiesWords(station.sessions.length),
    tone: station.frame === null ? "plain" : "warn",
  }))

  const proposerOf = (by: Proposer): string => {
    if (by.kind === "person") return "you"
    if (by.kind === "tendy") return tendyOf(by.sessionId)?.session.displayName ?? by.sessionId
    return stations.find((station) => station.id === by.role)?.title ?? by.role
  }

  const proposalOf = (proposal: Proposal): ProposalView => ({ id: proposal.id, change: proposal.edit.kind, by: proposerOf(proposal.by) })

  const feeds = new Map(stations.flatMap(feedsOf))

  const surfacesOf = (tendy: Tendy | undefined): readonly (readonly [string, () => SourceView])[] => {
    if (tendy === undefined) return []
    const view = { tendy: tendy.session.id }
    return [
      [sourceKey(own("garden.conversation")), () => ({ shape: "conversation", view })],
      [sourceKey(own("garden.canvas")), () => ({ shape: "canvas", view })],
    ]
  }

  const regionsOf = (board: GardenBoard, id: string, header: TendyHeaderView, members: readonly Tendy[], tendy: Tendy | undefined): readonly BoardRegion[] => {
    const core = new Map<string, () => SourceView>([
      [sourceKey(own("garden.tendy")), () => ({ shape: "tendy", view: header })],
      [sourceKey(own("garden.tendies")), () => ({ shape: "tendies", view: { tendies: childrenOf(id).map(rowOf) } })],
      [sourceKey(own("garden.asks")), () => ({ shape: "asks", view: { asks: members.flatMap(askOf) } })],
      [sourceKey(own("garden.running")), () => ({ shape: "running", view: { items: running } })],
      ...surfacesOf(tendy),
    ])
    const drawn = board.proposals.reduce((regions, proposal) => drawnRegions(regions, proposal.edit), board.template.regions)
    return [...drawn]
      .sort((left, right) => left.area.row - right.area.row || left.area.column - right.area.column)
      .map((region) => ({
        region,
        view: core.get(sourceKey(region.source))?.() ?? feeds.get(region.source.name) ?? null,
        proposals: board.proposals.filter((proposal) => editedRegion(proposal.edit) === region.id).map(proposalOf),
      }))
  }

  const floatingOf = (regions: readonly BoardRegion[], name: string, palette: Palette, asking: number, talk: Talk): FloatingTendy | null => {
    if (regions.some(({ view }) => view?.shape === "conversation" || view?.shape === "canvas")) return null
    return { name, palette, bubble: asking === 0 ? null : `${asking} ${asking === 1 ? "ask waits" : "asks wait"} on you.`, talk }
  }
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
      layout: layoutOf(garden.home.board),
      canStart: garden.rolesOffered(HOME_GARDEN_ID).length > 0,
    }
    const regions = regionsOf(garden.home.board, HOME_GARDEN_ID, header, tendies, homeTendy)
    return {
      garden: HOME_GARDEN_ID,
      id: garden.home.board.template.id,
      regions,
      tendy: floatingOf(regions, homeTendy?.session.displayName ?? HOME_NAME, "home", tendies.filter((tendy) => isAsking(tendy.session)).length, homeTalk),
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
      layout: layoutOf(tendy.session.board),
      canStart: garden.rolesOffered(id).length > 0,
    }
    const asking = members.filter((member) => isAsking(member.session)).length
    const regions = regionsOf(tendy.session.board, id, header, members, tendy)
    return { garden: id, id: tendy.session.board.template.id, regions, tendy: floatingOf(regions, name, header.palette, asking, { kind: "tendy", tendy: id }) }
  }

  return (tab) => {
    if (tab.kind === "home") return homeBoard()
    if (tab.kind === "archive") return null
    const tendy = tendyOf(tab.id)
    return tendy === undefined ? null : tendyBoard(tendy)
  }
}

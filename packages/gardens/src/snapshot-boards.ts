import { ageOf } from "../../kit/src/age"
import type { TendBoardMachinePin, TendBoardSession, TendBoardSnapshot, TendBoardStation } from "../../protocol/src/client"
import type { GardenBoard, Proposer } from "../../protocol/src/garden-board"
import { HOME_GARDEN_ID, HOME_MACHINE, type WireGarden, type WireHomeGarden } from "../../protocol/src/garden-tree"
import { SHAPES, sourceKey, type BoardEdit, type Region, type Template } from "./template"
import type {
  Ask,
  Board,
  Choice,
  FloatingTendy,
  GardenCard,
  Layout,
  Moves,
  Palette,
  ProposalView,
  RunningItem,
  Scarf,
  SourceView,
  Sources,
  StateView,
  Tab,
  Talk,
  TendyHeaderView,
  TendyRowView,
  TendyState,
} from "./views"

export type GardenSnapshot = {
  readonly homeGarden: WireHomeGarden
  readonly gardens: readonly WireGarden[]
  readonly stations: readonly TendBoardStation[]
  readonly machinePins: readonly TendBoardMachinePin[]
}

export const gardenSnapshotOf = (snapshot: TendBoardSnapshot): GardenSnapshot | null => {
  if (snapshot.homeGarden === undefined || snapshot.gardens === undefined) return null
  return { homeGarden: snapshot.homeGarden, gardens: snapshot.gardens, stations: snapshot.stations, machinePins: snapshot.machinePins ?? [] }
}

type Tendy = { readonly garden: WireGarden; readonly session: TendBoardSession; readonly station: TendBoardStation }

const ROLE_PALETTES: readonly Palette[] = ["station-1", "station-2", "station-3", "station-4", "station-5", "station-6"]

const paletteOf = (role: string): Palette => ROLE_PALETTES[[...role].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 7919, 0) % ROLE_PALETTES.length]!

const scarfOf = (station: TendBoardStation): Scarf => ({ label: station.title, palette: paletteOf(station.id) })

const tendiesWords = (count: number): string => (count === 1 ? "1 Tendy" : `${count} Tendies`)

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

const STATE_WORDS: Readonly<Record<TendyState, string>> = { needs: "needs you", working: "working", idle: "idle" }

const LETTERS = ["A", "B", "C", "D", "E", "F"] as const

const layoutOf = (board: GardenBoard): Layout => (board.proposals.length === 0 ? { kind: "locked" } : { kind: "changes", count: board.proposals.length })

const editedRegion = (edit: BoardEdit): string => (edit.kind === "add" ? edit.region.id : edit.region)

const DRAWN: { readonly [K in BoardEdit["kind"]]: (regions: readonly Region[], edit: Extract<BoardEdit, { readonly kind: K }>) => readonly Region[] } = {
  add: (regions, edit) => [...regions, edit.region],
  move: (regions, edit) => regions.map((region) => (region.id === edit.region ? { ...region, area: edit.area } : region)),
  remove: (regions) => regions,
}

const drawnRegions = (regions: readonly Region[], edit: BoardEdit): readonly Region[] =>
  (DRAWN[edit.kind] as (regions: readonly Region[], edit: BoardEdit) => readonly Region[])(regions, edit)

const own = (name: string): string => sourceKey({ name, params: {} })

const HOME_CHOICE: Choice = { value: HOME_GARDEN_ID, label: "Home" }

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value)

const isFed = (value: unknown): value is SourceView => isRecord(value) && (SHAPES as readonly unknown[]).includes(value.shape) && isRecord(value.view)

const feedsOf = (station: TendBoardStation): readonly (readonly [string, SourceView])[] => {
  const draw = station.draw
  if (!isRecord(draw) || !isRecord(draw.sources)) return []
  return Object.entries(draw.sources).flatMap(([name, fed]) => (isFed(fed) ? [[`${station.id}.${name}`, fed] as const] : []))
}

export const boardsOf = (snapshot: GardenSnapshot, now: number): ((tab: Tab) => Board | null) => {
  const held = new Map(snapshot.stations.flatMap((station) => station.sessions.map((session) => [session.id, { session, station }] as const)))
  const tendies: readonly Tendy[] = snapshot.gardens.flatMap((garden) => {
    const found = held.get(garden.id)
    return found === undefined || found.session.unlisted === true ? [] : [{ garden, ...found }]
  })
  const byId = new Map(tendies.map((tendy) => [tendy.garden.id, tendy]))
  const parentOf = (garden: WireGarden): string => (garden.parent.kind === "home" ? HOME_GARDEN_ID : garden.parent.id)
  const childrenOf = (id: string): readonly Tendy[] => tendies.filter((tendy) => parentOf(tendy.garden) === id)
  const descendantsOf = (id: string): readonly Tendy[] => childrenOf(id).flatMap((child) => [child, ...descendantsOf(child.garden.id)])
  const nameOf = (id: string): string => (id === HOME_GARDEN_ID ? "Home" : byId.get(id)?.garden.name ?? id)
  const machineOf = (machine: string): string | null =>
    machine === HOME_MACHINE ? null : snapshot.machinePins.find((pin) => pin.machineId === machine)?.pinned ?? machine
  const homeTendy = snapshot.homeGarden.tendy.kind === "tendy" ? byId.get(snapshot.homeGarden.tendy.id) : undefined
  const roles = snapshot.stations.filter((station) => station.ownerSessionId === undefined)
  const offeredBy = (garden: string): readonly string[] => (garden === HOME_GARDEN_ID ? roles.map((station) => station.id) : byId.get(garden)?.garden.roles ?? [])

  const movesOf = (tendy: Tendy): Moves => {
    const parent = parentOf(tendy.garden)
    const inside = new Set([tendy.garden.id, ...descendantsOf(tendy.garden.id).map((member) => member.garden.id)])
    return {
      role: tendy.station.id,
      roles: roles.filter((station) => offeredBy(parent).includes(station.id)).map((station) => ({ value: station.id, label: station.title })),
      parent,
      parents: [HOME_CHOICE, ...tendies.filter((other) => !inside.has(other.garden.id) && other.garden.roles.includes(tendy.station.id)).map((other) => ({ value: other.garden.id, label: other.garden.name }))],
    }
  }

  const rowOf = (tendy: Tendy): TendyRowView => ({
    id: tendy.garden.id,
    name: tendy.garden.name,
    role: scarfOf(tendy.station),
    line: lineOf(tendy.session),
    age: ageOf(tendy.session.lastActiveAt ?? tendy.session.createdAt, now),
    state: stateOf(tendy.session),
    machine: machineOf(tendy.garden.machine),
    moves: movesOf(tendy),
    started: childrenOf(tendy.garden.id).map(rowOf),
  })

  const summaryOf = (members: readonly Tendy[]): StateView => {
    const asking = members.filter((member) => isAsking(member.session)).length
    if (asking > 0) return { state: "needs", word: `${asking} ${asking === 1 ? "needs" : "need"} you` }
    if (members.some((member) => isWorking(member.session))) return { state: "working", word: "working" }
    return { state: "resting", word: "resting" }
  }

  const cardOf = (tendy: Tendy): GardenCard => {
    const members = [tendy, ...descendantsOf(tendy.garden.id)]
    const machine = machineOf(tendy.garden.machine)
    return {
      id: tendy.garden.id,
      name: tendy.garden.name,
      state: summaryOf(members),
      faces: members.slice(0, 6).map((member) => paletteOf(member.station.id)),
      line: [lineOf(tendy.session), machine === null ? "" : `on ${machine}`].filter(isWords).join(" · "),
    }
  }

  const askOf = (tendy: Tendy): readonly Ask[] => {
    const question = tendy.session.conversation?.question
    if (question === undefined) return []
    return [
      {
        id: tendy.garden.id,
        who: { id: tendy.garden.id, name: tendy.garden.name, role: scarfOf(tendy.station), garden: nameOf(parentOf(tendy.garden)) },
        at: ageOf(tendy.session.lastActiveAt ?? tendy.session.createdAt, now),
        question,
        options: (tendy.session.conversation?.ask?.options ?? []).slice(0, LETTERS.length).map((option, index) => ({ key: LETTERS[index]!, label: option.label })),
      },
    ]
  }

  const running: readonly RunningItem[] = snapshot.stations.map((station) => ({
    name: station.title,
    line: station.frame?.detail ?? tendiesWords(station.sessions.length),
    tone: station.frame === null ? "plain" : "warn",
  }))

  const proposerOf = (by: Proposer): string => {
    if (by.kind === "person") return "you"
    if (by.kind === "tendy") return byId.get(by.sessionId)?.garden.name ?? by.sessionId
    return snapshot.stations.find((station) => station.id === by.role)?.title ?? by.role
  }

  const feeds = new Map(snapshot.stations.flatMap(feedsOf))
  const fedFor = (template: Template): Sources =>
    Object.fromEntries(template.regions.flatMap((region) => {
      const fed = feeds.get(region.source.name)
      return fed === undefined ? [] : [[sourceKey(region.source), fed] as const]
    }))

  const drawnOf = (board: GardenBoard): { readonly template: Template; readonly proposals: readonly ProposalView[] } => ({
    template: { ...board.template, regions: board.proposals.reduce((regions, proposal) => drawnRegions(regions, proposal.edit), board.template.regions) },
    proposals: board.proposals.map((proposal) => ({ id: proposal.id, region: editedRegion(proposal.edit), change: proposal.edit.kind, by: proposerOf(proposal.by) })),
  })

  const sourcesOf = (id: string, header: TendyHeaderView, members: readonly Tendy[], conversation: Tendy | undefined): Sources => {
    const entries: readonly (readonly [string, SourceView])[] = [
      [own("garden.tendy"), { shape: "tendy", view: header }],
      [own("garden.tendies"), { shape: "tendies", view: { from: "", tendies: childrenOf(id).map(rowOf) } }],
      [own("garden.gardens"), { shape: "gardens", view: { garden: id, gardens: childrenOf(id).map(cardOf), suggestion: null } }],
      [own("garden.asks"), { shape: "asks", view: { asks: members.flatMap(askOf) } }],
      [own("garden.running"), { shape: "running", view: { items: running } }],
      ...(conversation === undefined ? [] : [[own("garden.conversation"), { shape: "conversation", view: { tendy: conversation.garden.id } }] as const]),
    ]
    return Object.fromEntries(entries)
  }

  const floatingOf = (name: string, palette: Palette, asking: number, talk: Talk): FloatingTendy => ({
    name,
    palette,
    bubble: asking === 0 ? null : `${asking} ${asking === 1 ? "ask waits" : "asks wait"} on you.`,
    talk,
    tray: "closed",
  })
  const homeTalk: Talk =
    homeTendy === undefined ? { kind: "choose", tendies: tendies.map((tendy) => ({ value: tendy.garden.id, label: tendy.garden.name })) } : { kind: "tendy", tendy: homeTendy.garden.id }

  const homeBoard = (): Board => {
    const header: TendyHeaderView = {
      garden: HOME_GARDEN_ID,
      name: "Home",
      palette: "home",
      role: null,
      facts: [tendiesWords(tendies.length)],
      said: { kind: "line", text: homeTendy === undefined ? "" : lineOf(homeTendy.session) },
      layout: layoutOf(snapshot.homeGarden.board),
      canStart: true,
    }
    const drawn = drawnOf(snapshot.homeGarden.board)
    return {
      garden: HOME_GARDEN_ID,
      ...drawn,
      sources: { ...fedFor(drawn.template), ...sourcesOf(HOME_GARDEN_ID, header, tendies, homeTendy) },
      tendy: floatingOf(homeTendy?.garden.name ?? "Home", "home", tendies.filter((tendy) => isAsking(tendy.session)).length, homeTalk),
    }
  }

  const tendyBoard = (tendy: Tendy): Board => {
    const id = tendy.garden.id
    const machine = machineOf(tendy.garden.machine)
    const members = [tendy, ...descendantsOf(id)]
    const started = members.length - 1
    const header: TendyHeaderView = {
      garden: id,
      name: tendy.garden.name,
      palette: paletteOf(tendy.station.id),
      role: tendy.station.title,
      facts: [STATE_WORDS[stateOf(tendy.session)], `in ${nameOf(parentOf(tendy.garden))}`, machine === null ? "" : `on ${machine}`, started === 0 ? "" : tendiesWords(started)].filter(isWords),
      said: { kind: "line", text: lineOf(tendy.session) },
      layout: layoutOf(tendy.garden.board),
      canStart: tendy.garden.roles.length > 0,
    }
    const asking = members.filter((member) => isAsking(member.session)).length
    const drawn = drawnOf(tendy.garden.board)
    return { garden: id, ...drawn, sources: { ...fedFor(drawn.template), ...sourcesOf(id, header, members, tendy) }, tendy: floatingOf(tendy.garden.name, header.palette, asking, { kind: "tendy", tendy: id }) }
  }

  return (tab) => {
    if (tab.kind === "home") return homeBoard()
    const tendy = byId.get(tab.id)
    return tendy === undefined ? null : tendyBoard(tendy)
  }
}

export type Answer = { readonly session: string; readonly request: string; readonly value: string }

export const answerOf = (snapshot: GardenSnapshot, ask: string, key: string): Answer | null => {
  const session = snapshot.stations.flatMap((station) => station.sessions).find((candidate) => candidate.id === ask)
  const pending = session?.conversation?.ask
  const option = pending?.options?.[LETTERS.indexOf(key as (typeof LETTERS)[number])]
  if (session === undefined || pending === undefined || option === undefined) return null
  return { session: session.id, request: pending.requestId, value: option.value }
}

export const rolesOffered = (snapshot: GardenSnapshot, garden: string): readonly Choice[] => {
  const offered = garden === HOME_GARDEN_ID ? snapshot.stations.map((station) => station.id) : snapshot.gardens.find((each) => each.id === garden)?.roles ?? []
  return snapshot.stations
    .filter((station) => station.agent !== undefined && station.ownerSessionId === undefined && offered.includes(station.id))
    .map((station) => ({ value: station.id, label: station.title }))
}

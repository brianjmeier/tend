import {
  bindsSource,
  COMPONENT_DEPTH,
  coreSourceOf,
  shapeOfComponent,
  decodeWith,
  growsFrom,
  list,
  nullable,
  regionOf,
  RegionId,
  shownRegions,
  struct,
  text,
  words,
  type Ask,
  type AskId,
  type Decoder,
  type BoundRegion,
  type ComponentId,
  type GardenBoard,
  type Proposal,
  type Proposer,
  type Region,
  type RoleId,
  type RoleInfo,
  type Subject,
  type TendyId,
  type View,
  type WaitingCall,
  type WorkState,
  type ArchivedLine,
  type Deletion,
  type Leaves,
} from "../../protocol/src/index"
import {
  faceOf,
  HOME_NAME,
  homeOf,
  paletteOf,
  publishedAs,
  type AskView,
  type AsksView,
  type DeletionView,
  type NameView,
  type Board,
  type BoardRegion,
  type Choice,
  type Data,
  type Drawing,
  type DrawingView,
  type FillBoard,
  type FloatingTendy,
  type LineTone,
  type ListItem,
  type ListView,
  type Moves,
  type Palette,
  type ProposalView,
  type RunningItem,
  type SourceView,
  type Talk,
  type Tendy,
  type TendyHeaderView,
  type TendyRowView,
  type WaitingLine,
} from "./index"
import { ageOf } from "./age"
import { piecesOf } from "./press"
import { askViewOf, askWhoOf } from "./asks"
import { heardWords, machineWords } from "./machines"
import { isWaiting, tendyOfCall, waitingWords, waitsWords } from "./waiting"

export { heardWords, homeSettingsWords, machineChoices, machineWords, secretWords, type SecretWords } from "./machines"
export { homeKnownOf, linkedWith, linkedWithout, programEntryOf, programsWith, setUpMachinesOf, setUpOf, type ProgramsRead, type SetUp, type SetUpReads } from "./set-up"

export const staysWords = (leaves: Leaves): string => {
  if (leaves.kind === "commits") return `Its commits stay at ${leaves.ref}, since Tend cannot remove them from the remote yet.`
  if (leaves.kind === "checkout") return `Its checkout stays at ${leaves.at}: ${leaves.why}.`
  return "Nothing of it stays."
}

const isWords = (said: string): boolean => said !== ""

export const tendiesWords = (count: number): string => (count === 1 ? "1 Tendy" : `${count} Tendies`)

const listItem = struct<ListItem>({ id: text, title: text, end: text, word: nullable(text), tone: words<LineTone>(["plain", "ok", "warn"]) })

const listView: Decoder<ListView> = struct<ListView>({ from: text, items: list(listItem) })

const bubbleOf = (asking: number): string | null => {
  if (asking === 0) return null
  return asking === 1 ? "1 ask waits on you." : `${asking} asks wait on you.`
}

const askIdOf = (state: WorkState): AskId | null => (state.kind === "waitingOnYou" ? state.ask : null)

const inOrder = (regions: readonly Region[]): readonly Region[] => [...regions].sort((left, right) => left.area.row - right.area.row || left.area.column - right.area.column)

const layoutOf = (board: GardenBoard): Board["layout"] => (board.proposals.length === 0 ? { kind: "locked" } : { kind: "changes", count: board.proposals.length })

const talks = ({ view }: BoardRegion): boolean => {
  if (view?.shape === "component") return view.view.regions.some(talks)
  return view?.shape === "conversation"
}

const talkOn = (regions: readonly BoardRegion[], talk: Talk): Talk | null => (regions.some(talks) ? null : talk)

const tendyOf = (data: Data, subject: Subject): Tendy => {
  const tendy = subject.kind === "tendy" ? data.tendies.find((each) => each.id === subject.tendy) : homeOf(data)
  if (tendy === undefined || tendy === null) throw new Error(`No Tendy the data holds has the board of ${subject.kind === "tendy" ? subject.tendy : subject.kind}.`)
  return tendy
}

export const fillBoard: FillBoard = (subject, board, data, now) => {
  const home = homeOf(data)
  const owner = tendyOf(data, subject)
  const homeId = home === null ? null : home.id
  const byId = new Map<string, Tendy>(data.tendies.map((tendy) => [tendy.id, tendy]))
  const children = new Map<string, Tendy[]>()
  for (const tendy of data.tendies) if (tendy.parent !== null) children.set(tendy.parent, children.get(tendy.parent) ?? []).get(tendy.parent)!.push(tendy)
  const childrenOf = (id: TendyId): readonly Tendy[] => children.get(id) ?? []
  const startedOf = (id: TendyId): readonly Tendy[] => childrenOf(id).filter((tendy) => tendy.helping === null)
  const helpersOf = (id: TendyId): readonly Tendy[] => childrenOf(id).filter((tendy) => tendy.helping !== null)
  const insideOf = (id: TendyId): readonly Tendy[] => childrenOf(id).flatMap((child) => [child, ...insideOf(child.id)])
  const roles = new Map<string, RoleInfo>()
  for (const role of data.roles) if (!roles.has(role.id)) roles.set(role.id, role)
  const roleOf = (id: string): RoleInfo | undefined => roles.get(id)
  const waits = new Map<string, string[]>()
  for (const call of data.waiting) {
    const by = isWaiting(call) ? tendyOfCall(data, call) : null
    if (by !== null) waits.set(by, waits.get(by) ?? []).get(by)!.push(waitsWords(waitingWords(data, call), call.machine))
  }
  const roleName = (id: RoleId): string => roleOf(id)?.name ?? id
  const paletteFor = (id: RoleId): Palette => {
    const role = roleOf(id)
    return role === undefined ? "home" : paletteOf(role)
  }
  const placeOf = (tendy: Tendy): string => {
    if (tendy.parent === null || tendy.parent === homeId) return HOME_NAME
    return byId.get(tendy.parent)?.name ?? tendy.parent
  }
  const machineOf = (tendy: Tendy): string | null => (home === null || tendy.machine === home.machine ? null : machineWords(data, tendy.machine))
  const heardOf = (tendy: Tendy): string | null => heardWords(data, tendy.machine, now)
  const askOf = (tendy: Tendy): Ask | undefined => {
    const waits = askIdOf(tendy.state)
    return waits === null ? undefined : data.asks.find((each) => each.id === waits)
  }
  const lineOf = (tendy: Tendy): string => [askOf(tendy)?.questions[0]?.question ?? "", tendy.state.kind === "held" ? faceOf(tendy.state).word : "", tendy.line].find(isWords) ?? ""
  const asking = (tendies: readonly Tendy[]): number => tendies.filter((tendy) => tendy.state.kind === "waitingOnYou").length
  const pickable: readonly Choice<RoleId>[] = data.roles.filter((role) => role.pickable).map((role) => ({ value: role.id, label: role.name }))
  const homeChoice: readonly Choice<TendyId>[] = homeId === null ? [] : [{ value: homeId, label: HOME_NAME }]
  const mayHold = (tendy: Tendy, under: Tendy): boolean =>
    under.helping === null && under.machine === tendy.machine && !growsFrom((id) => byId.get(id)?.parent ?? undefined, under.id, tendy.id)
  const maySit = (tendy: Tendy, under: Tendy): boolean => under.id !== homeId && under.id !== tendy.id && (under.id === tendy.parent || mayHold(tendy, under))
  const movesOf = (tendy: Tendy): Moves => {
    const parent = tendy.parent ?? owner.id
    if (tendy.helping !== null) return { role: tendy.role, roles: [], parent, parents: [] }
    return { role: tendy.role, roles: pickable, parent, parents: [...homeChoice, ...data.tendies.filter((under) => maySit(tendy, under)).map((under) => ({ value: under.id, label: under.name }))] }
  }

  const rowOf = (tendy: Tendy): TendyRowView => ({
    id: tendy.id,
    name: tendy.name,
    role: roleName(tendy.role),
    palette: paletteFor(tendy.role),
    place: placeOf(tendy),
    line: lineOf(tendy),
    age: ageOf(tendy.activeAt, now),
    state: faceOf(tendy.state).state,
    machine: machineOf(tendy),
    heard: heardOf(tendy),
    waiting: waits.get(tendy.id) ?? [],
    moves: movesOf(tendy),
    started: startedOf(tendy.id).map(rowOf),
    helpers: helpersOf(tendy.id).map(rowOf),
  })

  const whoOf = (tendy: Tendy): AskView["who"] => askWhoOf(data, tendy)

  const isHome = owner.id === homeId
  const members = isHome ? data.tendies : [owner, ...insideOf(owner.id)]
  const nameViewOf = (tendy: Tendy, proposed: string): NameView => ({ key: `name-${tendy.id}`, who: whoOf(tendy), proposed, keep: { kind: "keepName", tendy: tendy.id }, drop: { kind: "dropName", tendy: tendy.id } })
  const names: readonly NameView[] = members.flatMap((tendy) => (tendy.proposedName === null ? [] : [nameViewOf(tendy, tendy.proposedName)]))
  const memberIds = new Set<string>(members.map((tendy) => tendy.id))
  const deletionViewOf = (line: ArchivedLine, deletion: Deletion): readonly DeletionView[] => {
    const proposer = members.find((tendy) => tendy.id === deletion.by)
    if (proposer === undefined) return []
    return [{ key: `deletion-${line.id}`, who: whoOf(proposer), name: line.name, why: deletion.why, stays: staysWords(line.leaves), remove: { kind: "forget", tendy: line.id }, keep: { kind: "dropDeletion", tendy: line.id } }]
  }
  const deletions: readonly DeletionView[] = data.deletions.flatMap((line) => (line.deletion === null ? [] : deletionViewOf(line, line.deletion)))
  const inGarden = (call: WaitingCall): boolean => {
    const tendy = tendyOfCall(data, call)
    return isHome || (tendy !== null && memberIds.has(tendy))
  }
  const lineOfCall = (call: WaitingCall): WaitingLine => ({
    key: call.id,
    what: waitingWords(data, call),
    machine: call.machine,
    since: ageOf(call.at, now),
    refused: call.refused === null ? null : call.refused.why,
    drop: { kind: "dropWaiting", waiting: call.id },
  })
  const asks: AsksView = { asks: members.flatMap((tendy) => data.asks.filter((ask) => ask.from === tendy.id).map((ask) => askViewOf(data, tendy, ask, now))), troubles: [], names, deletions, waiting: data.waiting.filter(inGarden).map(lineOfCall) }
  const running: readonly RunningItem[] = data.roles.map((role) => ({ name: role.name, line: tendiesWords(data.tendies.filter((tendy) => tendy.role === role.id).length), tone: "plain" }))
  const inside = insideOf(owner.id).filter((tendy) => tendy.helping === null).length
  const machine = machineOf(owner)
  const facts = isHome
    ? [tendiesWords(inside)]
    : [faceOf(owner.state).word, `in ${placeOf(owner)}`, machine === null ? "" : `on ${machine}`, inside === 0 ? "" : tendiesWords(inside)].filter(isWords)
  const heard = heardOf(owner)
  const header: TendyHeaderView = {
    tendy: owner.id,
    name: isHome ? HOME_NAME : owner.name,
    palette: isHome ? "home" : paletteFor(owner.role),
    role: isHome ? null : roleName(owner.role),
    facts,
    heard,
    said: lineOf(owner),
  }

  const drawingOf = (view: View, region: Region): Drawing => {
    if (view.kind !== "page") return { kind: "view", pieces: piecesOf(view), on: { board: subject, region: RegionId.spelled(region.id) } }
    const held = data.pages.find((page) => page.tendy === view.tendy && page.page === view.page)
    return held === undefined ? { kind: "unheld", page: view.page } : { kind: "page", tendy: view.tendy, page: view.page, format: held.format, revision: held.revision }
  }

  const drawnOn = (region: Region): DrawingView | null => {
    const drawn = data.drawn.find((each) => each.by === owner.id && each.region === region.id)
    return drawn === undefined ? null : { by: owner.name, drawing: drawingOf(drawn.view, region) }
  }

  type DrawnOn = (region: Region) => DrawingView | null

  const core = (region: BoundRegion, drawnFor: DrawnOn): SourceView | null => {
    switch (coreSourceOf(region.source.name)?.shape) {
      case "tendy":
        return { shape: "tendy", view: header }
      case "tendies":
        return { shape: "tendies", view: { tendies: startedOf(owner.id).map(rowOf) } }
      case "asks":
        return { shape: "asks", view: asks }
      case "running":
        return { shape: "running", view: { items: running } }
      case "drawing": {
        const drawn = drawnFor(region)
        return drawn === null ? null : { shape: "drawing", view: drawn }
      }
      case "conversation":
        return { shape: "conversation", view: { tendy: owner.id, started: startedOf(owner.id).map(rowOf) } }
      case "canvas":
        return { shape: "canvas", view: { tendy: owner.id, drawn: drawnFor(region) } }
      case "list":
      case undefined:
        return null
    }
  }

  const publishedIn = (region: BoundRegion): SourceView | null => {
    const value = publishedAs(data, region.source.name)
    if (value === null || shapeOfComponent(region.component) !== "list") return null
    const read = decodeWith(listView, value.value)
    return read.kind === "decoded" ? { shape: "list", view: read.value } : null
  }

  const proposerOf = (by: Proposer): string => {
    if (by.kind === "person") return "you"
    if (by.kind === "tendy") return byId.get(by.tendy)?.name ?? by.tendy
    return roleOf(by.role)?.name ?? by.role
  }

  const proposalOf = (proposal: Proposal): ProposalView => ({ id: proposal.id, change: proposal.edit.kind, by: proposerOf(proposal.by) })

  const troubleIn = (region: Region): string | null => owner.troubles.find((one) => one.region === region.id)?.why ?? null

  const undrawn: DrawnOn = () => null

  const innerOf = (depth: number) => (region: Region): BoardRegion => ({ region, view: viewIn(region, undrawn, depth), trouble: null, proposals: [] })

  const shownIn = (component: ComponentId, depth: number): SourceView | null => {
    const listed = owner.components.find((one) => one.id === component)
    if (listed === undefined || depth > COMPONENT_DEPTH) return null
    return { shape: "component", view: { id: component, regions: inOrder(listed.regions).map(innerOf(depth)) } }
  }

  const viewIn = (region: Region, drawnFor: DrawnOn, depth: number): SourceView | null => {
    if (!bindsSource(region)) return shownIn(region.component, depth + 1)
    return coreSourceOf(region.source.name) === null ? publishedIn(region) : core(region, drawnFor)
  }

  const regions: readonly BoardRegion[] = inOrder(shownRegions(board)).map((region) => {
    const trouble = troubleIn(region)
    return { region, view: trouble === null ? viewIn(region, drawnOn, 0) : null, trouble, proposals: board.proposals.filter((proposal) => regionOf(proposal.edit) === region.id).map(proposalOf) }
  })

  const tendy: FloatingTendy = {
    name: owner.name,
    palette: header.palette,
    role: header.role,
    facts,
    heard,
    bubble: bubbleOf(asking(members)),
    talk: talkOn(regions, { kind: "tendy", tendy: owner.id }),
    canSpawn: pickable.length > 0,
    automations: data.automations.find((one) => one.garden === owner.id)?.automations ?? "off",
  }

  return { of: owner.id, id: board.template.id, regions, layout: layoutOf(board), tendy }
}

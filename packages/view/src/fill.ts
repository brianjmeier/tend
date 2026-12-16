import {
  bindsSource,
  coreSourceOf,
  expandedBoard,
  listed,
  pressesIn,
  type RowSlot,
  shapeOfComponent,
  decodeWith,
  givenIn,
  givenTo,
  moveRefusal,
  andJoined,
  movedSettingLine,
  type After,
  list,
  nullable,
  readingOf,
  rowsOf,
  regionOf,
  regionWords,
  RegionId,
  roleNameIn,
  shownRegions,
  struct,
  text,
  words,
  type Ask,
  type AskId,
  type At,
  type Decoder,
  type Maker,
  isToolkitCard,
  type BoundRegion,
  type ComponentCatalogue,
  type ComponentId,
  type ListedComponent,
  type Params,
  type RegionTrouble,
  type GardenBoard,
  type Proposal,
  type Proposer,
  type Region,
  type RoleId,
  type Shape,
  type SourceRead,
  type SourceBinding,
  sourceKey,
  type Standing,
  type Subject,
  type TendyId,
  type View,
  type WaitingCall,
  type WorkState,
  type Leaves,
  orderedAfter,
} from "../../protocol/src/index"
import {
  faceOf,
  WAITS_FOR_THE_WAKE,
  WAITS_FOR_A_FREE_TURN,
  restingPose,
  type Pose,
  HOME_NAME,
  homeOf,
  isListed,
  shownNameOf,
  roleWordsIn,
  rolesOn,
  offeredOn,
  type AsksView,
  type Board,
  type BoardRegion,
  type Choice,
  type GardenChoice,
  type Data,
  type Drawing,
  type DrawingView,
  type FillBoard,
  type LineTone,
  type ListItem,
  type ListView,
  type Moves,
  type MoveAsked,
  type Palette,
  type ProposalView,
  type DetailsView,
  type HoldsView,
  type RunningView,
  type SourceView,
  type Tendy,
  type TendyHeaderView,
  type TendyRowHead,
  type RowSnooze,
  type TendyRowView,
  type WaitingLine,
  type RowsQuiet,
  type RowsRead,
} from "./index"
import { ageOf, whenWords } from "./age"
import { callsOf, callsOnYou, faceIn, stateCallWords } from "./calls"
import { callsReach, snoozeOf } from "./snooze"
import { piecesOf, presser, type PressedOn, type PressShown } from "./press"
import { askLineOf, askViewOf } from "./asks"
import { holdsViewOf } from "./holds"
import { heardWords, machineWords } from "./machines"
import { isWaiting, tendyOfCall, waitingWords, waitsWords } from "./waiting"
import { repositoryLineOf } from "./repository"
import { graphedOf } from "./graphed"

export { heardWords, homeSettingsWords, machineChoices, machineWords, secretWords } from "./machines"
export { homeKnownOf, linkedWith, linkedWithout, programEntryOf, programsWith, setUpMachinesOf, setUpOf, type ProgramsRead, type SetUp, type SetUpReads } from "./set-up"

export const staysWords = (leaves: Leaves): string => {
  if (leaves.kind === "commits") return `Its commits stay at ${leaves.ref}, since Tend cannot remove them from the remote yet.`
  if (leaves.kind === "checkout") return `Its checkout stays at ${leaves.at}: ${leaves.why}.`
  return "Nothing of it stays."
}

type Place = { readonly at: (within: readonly string[], row: number, slot: RowSlot) => PressShown | null; readonly on: PressedOn; readonly unpressed: string | null }

const UNLOCKED = "These rows can be pressed once you lock the layout."

const unpressedOf = (pressable: boolean, place: Place): string | null => (pressable ? place.unpressed : null)

const rowsReadOf = (source: SourceBinding, quiet: RowsQuiet | null, read: SourceRead | null, pressable: boolean): RowsRead => {
  if (read === null) return { source, at: null, failed: null, quiet }
  if (read.kind === "read") return { source, at: read.at, failed: null, quiet }
  if (read.kind === "kept") return { source, at: read.at, failed: { why: read.why, since: read.since, pressesWait: pressable }, quiet }
  return { source, at: null, failed: { why: read.why, since: read.since, pressesWait: false }, quiet }
}

const placeKey = (within: readonly string[], row: number, slot: RowSlot): string => JSON.stringify([within, row, slot])

const isWords = (said: string): boolean => said !== ""

export const tendiesWords = (count: number): string => (count === 1 ? "1 Tendy" : `${count} Tendies`)


export const homePoseOf = (data: Data): Pose => restingPose(bubbleOf(data.tendies.filter((tendy) => callsOnYou(data, tendy)).length))

const bubbleOf = (calling: number): string | null => {
  if (calling === 0) return null
  return calling === 1 ? "1 Tendy waits on you." : `${calling} Tendies wait on you.`
}

const askIdOf = (state: WorkState): AskId | null => (state.kind === "waitingOnYou" ? state.ask : null)

const layoutOf = (board: GardenBoard): Board["layout"] => (board.proposals.length === 0 ? { kind: "locked" } : { kind: "changes", count: board.proposals.length })

const cameWithout = (id: ComponentId): string => `${id} came without its regions from the daemon that lists this board.`

const LEFT_TO_THE_BOARD: Readonly<Partial<Record<Shape, string>>> = { drawing: "A drawing", canvas: "A canvas" }

export const onlyOnTheBoard = (shape: Shape): string | null => {
  const left = LEFT_TO_THE_BOARD[shape]
  return left === undefined ? null : `${left} shows on a board's own regions, not inside a component.`
}

const insideTrouble = (region: Region, troubles: readonly RegionTrouble[], listed: ReadonlyMap<ComponentId, ListedComponent>): string | null => {
  const named = troubles.find((one) => one.region === region.id)
  if (named !== undefined) return named.why
  if (!bindsSource(region)) return listed.has(region.component) ? null : cameWithout(region.component)
  const shape = coreSourceOf(region.source.name)?.shape
  return shape === undefined ? null : onlyOnTheBoard(shape)
}

const tendyOf = (data: Data, subject: Subject): Tendy => {
  const tendy = subject.kind === "tendy" ? data.tendies.find((each) => each.id === subject.tendy) : homeOf(data)
  if (tendy === undefined || tendy === null) throw new Error(`No Tendy the data holds has the board of ${subject.kind === "tendy" ? subject.tendy : subject.kind}.`)
  return tendy
}

const lookupsOf = (data: Data, now: number, owner: Tendy) => {
  const home = homeOf(data)
  const homeId = home === null ? null : home.id
  const byId = new Map<string, Tendy>(data.tendies.map((tendy) => [tendy.id, tendy]))
  const children = new Map<string, Tendy[]>()
  for (const tendy of data.tendies) if (tendy.parent !== null) children.set(tendy.parent, children.get(tendy.parent) ?? []).get(tendy.parent)!.push(tendy)
  const childrenOf = (id: TendyId): readonly Tendy[] => children.get(id) ?? []
  const yards = new Map(data.backyards.map((one) => [one.garden, one.machine]))
  const untils = new Map(data.snoozes.map((one) => [one.garden, one.until]))
  const wakeOf = (tendy: Tendy): number => {
    const until = untils.get(tendy.id)
    return until === undefined ? Number.MAX_SAFE_INTEGER : Date.parse(until)
  }
  const soonest = (rows: readonly Tendy[]): readonly Tendy[] => [...rows].sort((a, b) => wakeOf(a) - wakeOf(b))
  const startedOf = (id: TendyId): readonly Tendy[] => {
    const listed = childrenOf(id).filter(isListed)
    if (yards.has(id)) return soonest(listed)
    return id === homeId ? listed.filter((tendy) => !yards.has(tendy.id)) : listed
  }
  const backyardsOf = (id: TendyId): readonly Tendy[] => childrenOf(id).filter((tendy) => yards.has(tendy.id))
  const helpersOf = (id: TendyId): readonly Tendy[] => childrenOf(id).filter((tendy) => !isListed(tendy))
  const insideOf = (id: TendyId): readonly Tendy[] => childrenOf(id).flatMap((child) => [child, ...insideOf(child.id)])
  const waits = new Map<string, string[]>()
  for (const call of data.waiting) {
    const by = isWaiting(call) ? tendyOfCall(data, call) : null
    if (by !== null) waits.set(by, waits.get(by) ?? []).get(by)!.push(waitsWords(waitingWords(data, call), call.machine))
  }
  const placeOf = (tendy: Tendy): string => {
    if (tendy.parent === null || tendy.parent === homeId) return HOME_NAME
    return byId.get(tendy.parent)?.name ?? tendy.parent
  }
  const machineOf = (tendy: Tendy): string | null => (home === null || tendy.machine === home.machine ? null : machineWords(tendy.machine))
  const yardOn = (machine: string): TendyId | null => data.backyards.find((one) => one.machine === machine)?.garden ?? null
  const snoozeIn = (tendy: Tendy): RowSnooze => {
    if (yards.has(tendy.id)) return { kind: "backyard" }
    if (tendy.parent === null || tendy.helping !== null) return { kind: "never" }
    const until = untils.get(tendy.id)
    return until === undefined ? { kind: "snoozable", backyard: snoozeOf(data, tendy.id) === null ? yardOn(tendy.machine) : null } : { kind: "snoozed", until, wakesInto: choicesFor(tendy) }
  }
  const nameOf = (tendy: Tendy): string => {
    const machine = yards.get(tendy.id)
    return machine === undefined || home === null || machine === home.machine ? tendy.name : `${tendy.name} · ${machineWords(machine)}`
  }
  const heardOf = (tendy: Tendy): string | null => heardWords(data, tendy.machine, now)
  const askOf = (tendy: Tendy): Ask | undefined => {
    const waits = askIdOf(tendy.state)
    return waits === null ? data.asks.find((each) => each.from === tendy.id) : data.asks.find((each) => each.id === waits)
  }
  const askedOf = (tendy: Tendy): string => {
    const ask = askOf(tendy)
    return ask === undefined || ask.questions.length === 0 ? "" : askLineOf(ask)
  }
  const saidOf = (tendy: Tendy): string => [standingOf(tendy.standing, now), tendy.line].find(isWords) ?? ""
  const unrevivedOf = (tendy: Tendy): string | null => callsOf(data, tendy).flatMap((call) => (call.kind === "unrevived" ? [stateCallWords(tendy, call)] : []))[0] ?? null
  const lineOf = (tendy: Tendy): string => [askedOf(tendy), unrevivedOf(tendy) ?? "", tendy.state.kind === "held" || tendy.state.kind === "waits" ? faceOf(tendy.state, false).word : "", saidOf(tendy)].find(isWords) ?? ""
  const homeChoice: readonly GardenChoice[] = homeId === null ? [] : [{ value: homeId, label: HOME_NAME, depth: 0 }]
  const placedFrom = (id: TendyId, depth: number): readonly { readonly under: Tendy; readonly depth: number }[] => startedOf(id).flatMap((under) => [{ under, depth }, ...placedFrom(under.id, depth + 1)])
  const gardens = homeId === null ? [] : placedFrom(homeId, 1)
  const mayHold = (tendy: Tendy, under: Tendy): boolean =>
    moveRefusal({ tendy, parent: under.id, here: tendy.machine, seatOf: () => ({ name: under.name, machine: under.machine, helping: under.helping, ended: false }), live: data.tendies }) === null
  const maySit = (tendy: Tendy, under: Tendy): boolean => under.id !== homeId && (under.id === tendy.parent || mayHold(tendy, under))
  const choicesFor = (tendy: Tendy): readonly GardenChoice[] => [...homeChoice, ...gardens.filter(({ under }) => maySit(tendy, under)).map(({ under, depth }) => ({ value: under.id, label: under.name, depth }))]
  const stays = (tendy: Tendy): boolean => yards.has(tendy.id) || snoozeOf(data, tendy.id) !== null
  const gardenNamed = (id: TendyId): string => (id === homeId ? HOME_NAME : (byId.get(id)?.name ?? id))
  const stepsOf = (tendy: Tendy): Pick<Moves, "up" | "down" | "beside"> => {
    const beside = tendy.parent === null || home === null || tendy.machine !== home.machine || stays(tendy) ? [] : startedOf(tendy.parent).map((one) => one.id)
    const at = beside.indexOf(tendy.id)
    if (at < 0) return { up: null, down: null, beside: [] }
    return { up: at === 0 ? null : placedBefore(beside, tendy.id, beside[at - 1]!), down: at === beside.length - 1 ? null : placedBefore(beside, tendy.id, beside[at + 2] ?? null), beside }
  }
  const movingOf = (tendy: Tendy): string | null => {
    const move = data.moves.find((one) => one.tendy === tendy.id)
    return move === undefined ? null : `moving into ${gardenNamed(move.to)}, waiting on ${andJoined(move.waiting.map(gardenNamed))}`
  }
  const movesAskedOf = (tendy: Tendy): readonly MoveAsked[] =>
    data.moves
      .filter((move) => move.waiting.includes(tendy.id))
      .map((move) => {
        const [from, into] = [gardenNamed(move.from), gardenNamed(move.to)]
        const question = move.from === tendy.id ? `Let ${move.name} go to ${into}?` : `Take ${move.name} in from ${from}?`
        return { tendy: move.tendy, name: move.name, from, into, question, why: `${capital(move.asker)}: ${move.why}`, changes: move.changes.map(movedSettingLine) }
      })
  const movesOf = (tendy: Tendy): Moves => {
    const parent = tendy.parent ?? owner.id
    const waits = { moving: movingOf(tendy), asked: movesAskedOf(tendy) }
    if (tendy.helping !== null) return { role: tendy.role, roles: [], parent, parents: [], up: null, down: null, beside: [], ...waits }
    const roles = yards.has(tendy.id) ? [] : offeredOn(data, tendy.machine).roles
    const parents = stays(tendy) ? [] : choicesFor(tendy)
    return { role: tendy.role, roles, parent, parents, ...stepsOf(tendy), ...waits }
  }

  const rowHeadOf = (tendy: Tendy): TendyRowHead => {
    const role = roleWordsIn(data, tendy)
    const face = faceIn(data, tendy)
    return {
      id: tendy.id,
      name: nameOf(tendy),
      role: role.name,
      palette: role.palette,
      place: placeOf(tendy),
      line: lineOf(tendy),
      age: ageOf(tendy.activeAt, now),
      state: face.state,
      machine: machineOf(tendy),
      heard: heardOf(tendy),
      callsHeld: waits.get(tendy.id) ?? [],
      unrevived: snoozeOf(data, tendy.id) === null ? unrevivedOf(tendy) : null,
      wake: face === WAITS_FOR_THE_WAKE || face === WAITS_FOR_A_FREE_TURN ? face.word : null,
      snooze: snoozeIn(tendy),
      moves: movesOf(tendy),
    }
  }
  const rowOf = (tendy: Tendy): TendyRowView => ({ ...rowHeadOf(tendy), started: startedOf(tendy.id).map(rowOf) })
  return { home, homeId, byId, childrenOf, startedOf, backyardsOf, helpersOf, insideOf, placeOf, machineOf, heardOf, lineOf, rowHeadOf, rowOf }
}

export const placedBefore = (beside: readonly TendyId[], tendy: TendyId, before: TendyId | null): After | null => {
  const rest = beside.filter((id) => id !== tendy)
  const at = before === null ? rest.length : rest.indexOf(before)
  if (at < 0) return null
  const after: After = at === 0 ? "first" : rest[at - 1]!
  return orderedAfter(beside, tendy, after, () => true).join() === beside.join() ? null : after
}

export type GardenLine = { readonly id: TendyId; readonly name: string; readonly glyph: "home" | "sprout"; readonly palette: Palette; readonly subject: Subject }

type Named = { readonly id: TendyId; readonly name: string; readonly palette: Palette }

const lineIn = (home: TendyId | null, garden: Named): GardenLine =>
  garden.id === home
    ? { id: garden.id, name: HOME_NAME, glyph: "home", palette: garden.palette, subject: { kind: "home" } }
    : { id: garden.id, name: garden.name, glyph: "sprout", palette: garden.palette, subject: { kind: "tendy", tendy: garden.id } }

const paletteIn = (data: Data, tendy: Tendy): Palette => roleWordsIn(data, tendy).palette

export const gardenLineOf = (data: Data, garden: Tendy): GardenLine => lineIn(homeOf(data)?.id ?? null, { id: garden.id, name: shownNameOf(data, garden), palette: paletteIn(data, garden) })

export const gardenPathOf = (data: Data, here: TendyId): readonly GardenLine[] => {
  const tendy = data.tendies.find((one) => one.id === here)
  if (tendy === undefined) return []
  return [...(tendy.parent === null ? [] : gardenPathOf(data, tendy.parent)), gardenLineOf(data, tendy)]
}

export type GardenTree = { readonly home: TendyRowView; readonly gardens: readonly TendyRowView[]; readonly backyards: readonly TendyRowView[]; readonly lineOf: (row: TendyRowView) => GardenLine }

export const gardenTreeOf = (data: Data, now: number): GardenTree | null => {
  const home = homeOf(data)
  if (home === null) return null
  const { startedOf, backyardsOf, rowOf } = lookupsOf(data, now, home)
  return { home: rowOf(home), gardens: startedOf(home.id).map(rowOf), backyards: backyardsOf(home.id).map(rowOf), lineOf: (row) => lineIn(home.id, row) }
}


export const tendyRowOf = (data: Data, now: number, tendy: TendyId): TendyRowHead | null => {
  const home = homeOf(data)
  const found = data.tendies.find((one) => one.id === tendy)
  return home === null || found === undefined ? null : lookupsOf(data, now, home).rowHeadOf(found)
}

export const movableRow = (data: Data, now: number, tendy: TendyId): TendyRowHead | null => {
  const found = data.tendies.find((one) => one.id === tendy)
  const row = found === undefined || found.parent === null ? null : tendyRowOf(data, now, tendy)
  return row !== null && row.moves.parents.some((one) => one.value !== row.moves.parent) ? row : null
}

export const standingOf = (standing: Standing, now: number): string => (standing.kind === "set" ? `${standing.line} · ${whenWords(standing.at, now)}` : "")

const ENDED = "The Tendy that drew it has ended."

const drewWords = (maker: string | null, proposer: string): readonly string[] => (maker === null || maker === proposer ? [] : [`${maker} drew this`])

const proposedWords = (proposer: string): string => `Proposed by ${proposer}`

const whoWords = (maker: string | null, proposer: string | null, when: readonly string[]): readonly string[] => {
  if (proposer !== null) return [proposedWords(proposer), ...drewWords(maker, proposer), ...when]
  return maker === null ? when.map((one) => `Drawn ${one}`) : [`${maker} drew this`, ...when]
}

const drawnLineOf = (maker: string | null, proposer: string | null, ended: boolean, at: At | null, now: number): string => {
  const when = at === null ? [] : [whenWords(at, now)]
  const who = whoWords(maker, proposer, when)
  return capital([who.join(" · "), ...(ended ? [ENDED] : [])].filter((one) => one !== "").join(". "))
}

const capital = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1)

export const stateWordsOf = (data: Data, tendy: Tendy, now: number): { readonly word: string; readonly age: readonly string[] } => {
  const face = faceIn(data, tendy)
  return { word: capital(face.word), age: face.dot === "stall" ? [] : [ageOf(tendy.activeAt, now)] }
}

export const listWaits = (list: ListView): number => list.items.filter((item) => item.tone === "waits").length

export const holdsWaits = (holds: HoldsView): number => holds.tendies.flatMap((holding) => holding.listeners).filter((line) => line.trouble).length

export type GardenFacts = { readonly header: TendyHeaderView; readonly details: DetailsView; readonly running: RunningView; readonly holds: HoldsView }

export const gardenFactsOf = (subject: Subject, data: Data, now: number): GardenFacts => {
  const owner = tendyOf(data, subject)
  const { homeId, byId, startedOf, insideOf, placeOf, machineOf, heardOf } = lookupsOf(data, now, owner)
  const isHome = owner.id === homeId
  const here = startedOf(owner.id)
  const placeIn = (tendy: Tendy): number => {
    const roles = rolesOn(data, tendy.machine)
    const at = roles.findIndex((role) => role.id === tendy.role)
    return at === -1 ? roles.length : at
  }
  const wearing = [...here].sort((one, other) => placeIn(one) - placeIn(other)).map((tendy) => roleWordsIn(data, tendy).name)
  const running: RunningView = {
    items: [...new Set(wearing)].map((name) => ({ name, line: tendiesWords(wearing.filter((one) => one === name).length), tone: "plain" as const })),
  }
  const inside = insideOf(owner.id).filter(isListed).length
  const machine = machineOf(owner)
  const facts = isHome
    ? [tendiesWords(inside)]
    : [faceIn(data, owner).word, `in ${placeOf(owner)}`, machine === null ? "" : `on ${machine}`, inside === 0 ? "" : tendiesWords(inside)].filter(isWords)
  const heard = heardOf(owner)
  const role = roleWordsIn(data, owner)
  const header: TendyHeaderView = {
    tendy: owner.id,
    name: isHome ? HOME_NAME : shownNameOf(data, owner),
    palette: isHome ? "home" : role.palette,
    role: isHome || !isListed(owner) ? null : role.name,
    facts,
    heard,
  }
  const holds = holdsViewOf(
    { garden: header.name, machineOf: (tendy) => machineWords(tendy.machine), nameOf: (id) => (id === homeId ? HOME_NAME : (byId.get(id)?.name ?? null)), roleOf: (tendy) => roleWordsIn(data, tendy), now },
    owner,
    here,
  )

  const words = stateWordsOf(data, owner, now)
  const state = [words.word, ...words.age, inside === 0 ? "" : tendiesWords(inside), heard ?? ""].filter(isWords).join(" · ")
  return { header, details: { tendy: owner.id, state, standing: standingOf(owner.standing, now) }, running, holds }
}

const toolkitMakerIn = (data: Data, toolkit: string): string => {
  const named = data.tendies.flatMap((tendy) => tendy.holds?.toolkits ?? []).find((one) => one.toolkit === toolkit)
  return `the ${named?.name ?? toolkit} toolkit`
}

export const toolkitCardsOf = (data: Data, tendy: TendyId, now: number): readonly DrawingView[] => {
  const owner = data.tendies.find((one) => one.id === tendy)
  if (owner === undefined) return []
  return data.drawn
    .filter((drawn) => drawn.by === tendy && drawn.made.kind === "toolkit" && isToolkitCard(drawn.region, drawn.made) && drawn.view.kind !== "page")
    .map((drawn) => {
      const maker = toolkitMakerIn(data, drawn.region)
      return { by: owner.name, maker, line: drawnLineOf(maker, null, false, drawn.at, now), drawing: { kind: "view", pieces: piecesOf(drawn.view, "folded"), on: { board: { kind: "tendy", tendy }, region: RegionId.spelled(drawn.region) } } }
    })
}

export const fillBoard: FillBoard = (subject, board, data, now) => {
  const owner = tendyOf(data, subject)
  const { home, homeId, byId, childrenOf, startedOf, helpersOf, insideOf, placeOf, machineOf, heardOf, lineOf, rowOf } = lookupsOf(data, now, owner)

  const isHome = owner.id === homeId
  const members = isHome ? data.tendies : [owner, ...insideOf(owner.id)]
  const ownIds = new Set<string>([owner, ...helpersOf(owner.id)].map((tendy) => tendy.id))
  const inGarden = (call: WaitingCall): boolean => {
    const tendy = tendyOfCall(data, call)
    return tendy === null || byId.get(tendy) === undefined ? isHome : ownIds.has(tendy)
  }
  const lineOfCall = (call: WaitingCall): WaitingLine => ({
    key: call.id,
    what: waitingWords(data, call),
    machine: call.machine,
    since: ageOf(call.at, now),
    refused: call.refused === null ? null : call.refused.why,
    drop: { kind: "dropWaiting", waiting: call.id },
  })
  const called = members.filter((tendy) => callsReach(data, owner.id, tendy.id)).flatMap((tendy) => callsOf(data, tendy).map((call) => ({ tendy, call })))
  const refusedHere = new Set(called.flatMap(({ tendy, call }) => (call.kind === "refused" && ownIds.has(tendy.id) ? [call.call.id] : [])))
  const asks: AsksView = {
    asks: called.flatMap(({ tendy, call }) => (call.kind === "ask" ? [askViewOf(data, tendy, call.ask, now)] : [])),
    troubles: called.flatMap(({ tendy, call }) => (call.kind === "unrevived" || call.kind === "chooses" ? [{ who: shownNameOf(data, tendy), words: stateCallWords(tendy, call) }] : [])),
    waiting: data.waiting.filter((call) => (call.refused === null ? inGarden(call) : refusedHere.has(call.id))).map(lineOfCall),
  }
  const { header, running, holds } = gardenFactsOf(subject, data, now)

  const drawingOf = (view: View, region: Region, made: Maker): Drawing => {
    const on = { board: subject, region: RegionId.spelled(region.id) }
    if (view.kind !== "page") return { kind: "view", pieces: piecesOf(view, made.kind === "toolkit" ? "folded" : "open"), on }
    const held = data.pages.find((page) => page.tendy === view.tendy && page.page === view.page)
    return held === undefined ? { kind: "unheld", page: view.page } : { kind: "page", tendy: view.tendy, page: view.page, format: held.format, revision: held.revision, on }
  }

  const makerOf = (made: Maker): string | null => {
    if (made.kind === "tendy") return made.tendy === homeId ? HOME_NAME : (byId.get(made.tendy)?.name ?? null)
    if (made.kind === "unknown") return null
    return toolkitMakerIn(data, made.toolkit)
  }

  const addedBy = (region: Region): string | null => {
    const proposed = board.proposals.find((proposal) => proposal.edit.kind === "add" && proposal.edit.region.id === region.id)
    return proposed === undefined ? null : proposerOf(proposed.by)
  }

  const emptyLineOf = (region: Region): string => {
    const proposer = addedBy(region)
    return proposer === null ? "" : proposedWords(proposer)
  }

  const drawnOn = (region: Region): DrawingView | null => {
    const drawn = data.drawn.find((each) => each.by === owner.id && each.region === region.id && !isToolkitCard(each.region, each.made))
    if (drawn === undefined) return null
    const maker = makerOf(drawn.made)
    return { by: owner.name, maker, line: drawnLineOf(maker, addedBy(region), drawn.made.kind === "tendy" && maker === null, drawn.at, now), drawing: drawingOf(drawn.view, region, drawn.made) }
  }

  const core = (region: BoundRegion): SourceView | null => {
    switch (coreSourceOf(region.source.name)?.shape) {
      case "tendy":
        return { shape: "tendy", view: header }
      case "tendies":
        return { shape: "tendies", view: { tendies: startedOf(owner.id).map(rowOf) } }
      case "asks":
        return { shape: "asks", view: asks }
      case "running":
        return { shape: "running", view: running }
      case "drawing": {
        const drawn = drawnOn(region)
        return drawn === null ? null : { shape: "drawing", view: drawn }
      }
      case "conversation":
        return { shape: "conversation", view: { tendy: owner.id } }
      case "canvas":
        return { shape: "canvas", view: { tendy: owner.id, drawn: drawnOn(region), emptyLine: emptyLineOf(region) } }
      case "holds":
        return { shape: "holds", view: holds }
      case "list":
      case "graph":
      case undefined:
        return null
    }
  }

  const bindingIn = (region: BoundRegion, given: Params): SourceBinding => ({ name: region.source.name, params: givenTo(region.source.params, given) })

  const readIn = (region: BoundRegion, given: Params) => (owner.readings === null ? null : readingOf(owner.readings, bindingIn(region, given)))

  const everyIn = (binding: SourceBinding): number | null => owner.readings?.find((one) => sourceKey(one.source) === sourceKey(binding))?.every ?? null

  const headerShown = shownRegions(board).some((region) => bindsSource(region) && coreSourceOf(region.source.name)?.shape === "tendy")

  const quietOn = (binding: SourceBinding): RowsQuiet | null => {
    const every = everyIn(binding)
    const entry = data.machines.find((one) => one.machine === owner.machine) ?? null
    if (headerShown || every === null || entry === null || entry.kind !== "notConnected") return null
    if (entry.lastConnected === null) return { machine: machineWords(owner.machine), since: null }
    return now - Date.parse(entry.lastConnected) > 2 * every ? { machine: machineWords(owner.machine), since: entry.lastConnected } : null
  }

  const quietSaid = { already: false }

  const quietOf = (binding: SourceBinding, read: SourceRead): RowsQuiet | null => {
    const quiet = quietSaid.already || read.kind !== "read" ? null : quietOn(binding)
    if (quiet !== null) quietSaid.already = true
    return quiet
  }

  const publishedIn = (region: BoundRegion, given: Params, place: Place, within: readonly string[]): SourceView | null => {
    const read = readIn(region, given)
    const binding = bindingIn(region, given)
    const shape = shapeOfComponent(region.component)
    if (shape === "list" && read !== null && read.kind === "failed") return { shape: "list", view: { from: "", groups: [], items: [], on: place.on, unpressed: null, here: true, read: rowsReadOf(binding, null, read, false) } }
    if (shape === "graph" && read !== null && read.kind === "failed") return { shape: "graph", view: { name: region.title ?? "", none: "", drawn: null, on: place.on, read: rowsReadOf(binding, null, read, false) } }
    if (read === null || read.kind === "failed") return null
    if (shape === "graph") {
      const graphed = graphedOf(read.value)
      return graphed.kind === "graph" ? { shape: "graph", view: { ...graphed.view, on: place.on, read: rowsReadOf(binding, quietOf(binding, read), read, false) } } : null
    }
    if (shape !== "list") return null
    const decoded = decodeWith(listed, read.value)
    if (decoded.kind === "refused") return null
    const rows = rowsOf(decoded.value)
    const each = rows ?? []
    const items = each.map((row, index): ListItem => ({ id: row.id, reference: row.reference, title: row.title, end: row.end, word: row.word, tone: row.tone, press: place.at(within, index, "press"), also: place.at(within, index, "also"), address: row.address, opens: row.opens, asks: row.asks, group: row.group, tags: row.tags, progress: row.progress }))
    const unpressed = unpressedOf(each.some((row) => row.press !== null || row.also !== null), place)
    return { shape: "list", view: { from: decoded.value.from, groups: "groups" in decoded.value ? decoded.value.groups : [], items, on: place.on, unpressed, here: rows !== null, read: rowsReadOf(binding, quietOf(binding, read), read, each.some((row) => row.press !== null || row.also !== null)) } }
  }

  const readTrouble = (region: Region, given: Params): string | null => {
    if (!bindsSource(region) || coreSourceOf(region.source.name) !== null) return null
    if (owner.readings === null) return `${machineWords(owner.machine)} runs an older Tend, so it does not read ${region.source.name} for this board: update Tend there.`
    const read = readIn(region, given)
    if (read === null) return null
    if (read.kind === "failed") return null
    if (shapeOfComponent(region.component) === "graph") {
      const graphed = graphedOf(read.value)
      return graphed.kind === "wrong" ? `${region.source.name} sent a graph this board cannot draw: ${graphed.why}` : null
    }
    if (shapeOfComponent(region.component) !== "list") return null
    const rows = decodeWith(listed, read.value)
    return rows.kind === "refused" ? `${region.source.name} sent rows this board cannot read: ${rows.why}` : null
  }

  const proposerOf = (by: Proposer): string => {
    if (by.kind === "person") return "you"
    if (by.kind === "tendy") return byId.get(by.tendy)?.name ?? by.tendy
    return roleNameIn(rolesOn(data, owner.machine), by.role)
  }

  const proposalOf = (proposal: Proposal): ProposalView => ({ id: proposal.id, change: proposal.edit.kind, by: proposerOf(proposal.by) })

  const troubleIn = (region: Region): string | null => owner.troubles.find((one) => one.region === region.id)?.why ?? null

  const listing = new Map<ComponentId, ListedComponent>(owner.components.map((one) => [one.id, one]))

  const shownComponents: ComponentCatalogue = Object.fromEntries(owner.components.map((one) => [one.id, { params: one.params, regions: one.regions }]))

  const innerOf = (troubles: readonly RegionTrouble[], given: Params, place: Place, within: readonly string[]) => (region: Region): BoardRegion => {
    const trouble = insideTrouble(region, troubles, listing) ?? readTrouble(region, given)
    return { region, view: trouble === null ? viewIn(region, given, place, [...within, region.id]) : null, trouble, proposals: [] }
  }

  const shownIn = (id: ComponentId, given: Params, place: Place, within: readonly string[]): SourceView | null => {
    const component = listing.get(id)
    if (component === undefined) return null
    return { shape: "component", view: { id, regions: component.regions.map(innerOf(component.troubles, given, place, within)) } }
  }

  const viewIn = (region: Region, given: Params, place: Place, within: readonly string[]): SourceView | null => {
    if (!bindsSource(region)) return shownIn(region.component, givenTo(givenIn(region), given), place, within)
    return coreSourceOf(region.source.name) === null ? publishedIn(region, given, place, within) : core(region)
  }

  const pressedIn = (region: Region): Place => {
    const presses = pressesIn({ board, troubles: owner.troubles, components: owner.components, readings: owner.readings ?? [] }, region.id)
    const numbered = presser("open")
    const placed = new Map(presses.kind === "listed" ? presses.presses.map((one) => [placeKey(one.within, one.row, one.slot), numbered(one.press)]) : [])
    return { at: (within, row, slot) => placed.get(placeKey(within, row, slot)) ?? null, on: { board: subject, region: RegionId.spelled(region.id) }, unpressed: presses.kind === "unkept" ? UNLOCKED : null }
  }

  const boardTrouble = (region: Region, why: string | null): string | null => {
    if (bindsSource(region)) return troubleIn(region) ?? why ?? readTrouble(region, {})
    if (!listing.has(region.component)) return troubleIn(region) ?? cameWithout(region.component)
    return why
  }

  const shown = shownRegions(board)

  const regions: readonly BoardRegion[] = expandedBoard(shown, shownComponents).regions.map(({ region, why }) => {
    const trouble = boardTrouble(region, why)
    return { region, view: trouble === null ? viewIn(region, {}, pressedIn(region), []) : null, trouble, proposals: board.proposals.filter((proposal) => regionOf(proposal.edit) === region.id).map(proposalOf) }
  })

  return { of: owner.id, id: board.template.id, regions, layout: layoutOf(board), repository: repositoryLineOf(data, owner.id) }
}

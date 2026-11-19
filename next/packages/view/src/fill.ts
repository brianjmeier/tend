import {
  CORE_SOURCES,
  COMPONENTS,
  decodeWith,
  DIALING_MACHINE,
  GARDENER,
  growsFrom,
  list,
  nullable,
  regionOf,
  shownRegions,
  struct,
  text,
  words,
  type Ask,
  type AskId,
  type At,
  type MachineEntry,
  type Decoder,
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
  isRecord,
  linkRuns,
  machineStartWords,
  type Json,
  type MachineLink,
  type ProgramFound,
  type SshHosts,
} from "../../protocol/src/index"
import { takesPasses } from "../../programs/src/entries"
import {
  faceOf,
  HOME_NAME,
  homeOf,
  paletteOf,
  publishedAs,
  type AskView,
  type AsksView,
  type NameView,
  type Board,
  type BoardRegion,
  type Choice,
  type Data,
  type Drawing,
  type DrawingView,
  type FillBoard,
  type FloatingTendy,
  type LetteredOption,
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
import { isAboutKept, isWaiting, tendyOfCall, waitingWords, waitsWords } from "./waiting"

export { HOME_NAME }

const LETTERS = ["A", "B", "C", "D", "E", "F"] as const

const isWords = (said: string): boolean => said !== ""

export const tendiesWords = (count: number): string => (count === 1 ? "1 Tendy" : `${count} Tendies`)

const spanOf = (ms: number): string => {
  const minutes = Math.max(0, Math.round(ms / 60_000))
  if (minutes < 60) return `${minutes}m`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h`
  return `${Math.max(1, Math.round(hours / 24))}d`
}

export const ageOf = (iso: string, now: number): string => {
  const then = Date.parse(iso)
  return Number.isNaN(then) ? "" : spanOf(now - then)
}

export const HOME_MACHINE_WORDS = "Home's machine"

const rootMachine = (data: Data): string | null => homeOf(data)?.machine ?? null

export const machineWords = (data: Data, machine: string): string => (machine === rootMachine(data) ? HOME_MACHINE_WORDS : machine)

type NotConnected = Extract<MachineEntry, { readonly kind: "notConnected" }>

const lastHeardOf = (data: Data, machine: string): NotConnected | null => data.machines.find((one): one is NotConnected => one.machine === machine && one.kind === "notConnected") ?? null

const heardSince = (lastConnected: At | null, now: number): string => (lastConnected === null ? "not heard from yet" : `last heard ${ageOf(lastConnected, now)} ago`)

export const heardWords = (data: Data, machine: string, now: number): string | null => {
  const entry = lastHeardOf(data, machine)
  return entry === null ? null : heardSince(entry.lastConnected, now)
}

export const machineChoices = (data: Data, now: number): readonly Choice<string>[] =>
  data.machines.map((one) => ({ value: one.machine, label: [machineWords(data, one.machine), one.kind === "here" ? "this machine" : "", heardWords(data, one.machine, now) ?? ""].filter(isWords).join(" · ") }))

export type HomeKnown = { readonly kind: "home"; readonly home: Tendy } | { readonly kind: "place" } | { readonly kind: "unheard" }

export const homeKnownOf = (data: Data): HomeKnown => {
  const home = homeOf(data)
  if (home !== null) return { kind: "home", home }
  const dialing = data.machines.some((one) => one.kind === "here" && one.machine === DIALING_MACHINE)
  return dialing ? { kind: "place" } : { kind: "unheard" }
}

export type HostsRead = { readonly kind: "reading" } | { readonly kind: "read"; readonly hosts: SshHosts } | { readonly kind: "refused"; readonly why: string }

export type ProgramsRead = { readonly kind: "reading" } | { readonly kind: "read"; readonly found: readonly ProgramFound[] } | { readonly kind: "refused"; readonly why: string }

export type SetUpReads = {
  readonly hosts: HostsRead
  readonly links: readonly MachineLink[]
  readonly chosen: string | null
  readonly programs: ReadonlyMap<string, ProgramsRead>
  readonly listed: Json
}

export type LinkStage =
  | { readonly kind: "connected" }
  | { readonly kind: "connecting"; readonly words: string }
  | { readonly kind: "failed"; readonly words: string }
  | { readonly kind: "notConnected"; readonly heard: string }

export type PlaceRow =
  | { readonly kind: "here"; readonly machine: string; readonly label: string }
  | { readonly kind: "linked"; readonly machine: string; readonly label: string; readonly stage: LinkStage }
  | { readonly kind: "host"; readonly machine: string; readonly label: string }

export type PlacePress =
  | { readonly kind: "start"; readonly machine: string; readonly words: string }
  | { readonly kind: "connect"; readonly host: string; readonly words: string }
  | { readonly kind: "wait"; readonly machine: string; readonly words: string }

export type ProgramLine = { readonly key: string; readonly name: string; readonly machine: string; readonly where: string; readonly path: string; readonly listed: boolean; readonly entry: Json }

export type SetUp =
  | { readonly kind: "place"; readonly question: string; readonly rows: readonly PlaceRow[]; readonly chosen: string; readonly press: PlacePress; readonly hostsNotes: readonly string[] }
  | { readonly kind: "programs"; readonly question: string; readonly home: Tendy; readonly lines: readonly ProgramLine[]; readonly reading: boolean; readonly notes: readonly string[]; readonly later: string }

export const PLACE_QUESTION = "Where should Home run?"
export const PROGRAMS_QUESTION = "Which programs should Tendies use?"
export const PROGRAMS_LATER = "Programs can be added later in settings."
export const THIS_MACHINE = "This machine"
export const NO_SSH_HOSTS = "~/.ssh/config names no ssh host Tend can connect to."

const stageOf = (machine: string, entry: MachineEntry, link: MachineLink | null, now: number): LinkStage => {
  const words = link === null ? null : machineStartWords(machine, link.start)
  if (link !== null && (link.start.kind === "failed" || link.start.kind === "nothingToPlace")) return { kind: "failed", words: words! }
  if (words !== null) return { kind: "connecting", words }
  const runs = link === null ? entry.kind === "connected" : linkRuns(link.link)
  if (runs) return { kind: "connected" }
  return { kind: "notConnected", heard: entry.kind === "notConnected" ? heardSince(entry.lastConnected, now) : heardSince(null, now) }
}

const rowOf = (entry: MachineEntry, links: readonly MachineLink[], now: number): PlaceRow => {
  if (entry.kind === "here") return { kind: "here", machine: entry.machine, label: THIS_MACHINE }
  return { kind: "linked", machine: entry.machine, label: entry.machine, stage: stageOf(entry.machine, entry, links.find((one) => one.machine === entry.machine) ?? null, now) }
}

const pressOf = (row: PlaceRow): PlacePress => {
  if (row.kind === "here") return { kind: "start", machine: row.machine, words: "Start Home here" }
  if (row.kind === "host") return { kind: "connect", host: row.machine, words: `Connect to ${row.machine}` }
  const words = `Start Home on ${row.machine}`
  return row.stage.kind === "connected" ? { kind: "start", machine: row.machine, words } : { kind: "wait", machine: row.machine, words }
}

const hostsNotesOf = (hosts: HostsRead): readonly string[] => {
  if (hosts.kind === "reading") return []
  if (hosts.kind === "refused") return [hosts.why]
  return hosts.hosts.notes.length === 0 && hosts.hosts.hosts.length === 0 ? [NO_SSH_HOSTS] : hosts.hosts.notes
}

const placeOf = (data: Data, now: number, reads: SetUpReads): SetUp => {
  const known = data.machines.map((one) => one.machine)
  const offered = reads.hosts.kind === "read" ? reads.hosts.hosts.hosts.filter((host) => !known.includes(host)) : []
  const rows: readonly PlaceRow[] = [...data.machines.map((one) => rowOf(one, reads.links, now)), ...offered.map((host): PlaceRow => ({ kind: "host", machine: host, label: host }))]
  const chosen = rows.find((row) => row.machine === reads.chosen) ?? rows[0]!
  return { kind: "place", question: PLACE_QUESTION, rows, chosen: chosen.machine, press: pressOf(chosen), hostsNotes: hostsNotesOf(reads.hosts) }
}

const listedEntries = (listed: Json): readonly { readonly [key: string]: Json }[] => (Array.isArray(listed) ? listed.filter(isRecord).map((one) => one as { readonly [key: string]: Json }) : [])

const isListed = (listed: Json, adapter: string, machine: string, path: string): boolean => listedEntries(listed).some((one) => one["kind"] === adapter && one["machine"] === machine && one["executable"] === path)

const nameFor = (listed: Json, adapter: string, machine: string): string => (listedEntries(listed).some((one) => one["name"] === adapter) ? `${adapter}-${machine}` : adapter)

export const programEntryOf = (listed: Json, adapter: string, machine: string, path: string): Json => {
  const entry = { name: nameFor(listed, adapter, machine), kind: adapter, machine, executable: path, on: true }
  return takesPasses(adapter) ? { ...entry, passes: [] } : entry
}

export const programsWith = (listed: Json, entry: Json): Json => [...(Array.isArray(listed) ? listed : []), entry]

export const linkedWith = (linked: Json, host: string): Json => ({ ...(isRecord(linked) ? (linked as { readonly [key: string]: Json }) : {}), [host]: host })

export const linkedWithout = (linked: Json, machine: string): Json => Object.fromEntries(Object.entries(isRecord(linked) ? (linked as { readonly [key: string]: Json }) : {}).filter(([name]) => name !== machine))

export const setUpMachinesOf = (data: Data, home: Tendy): readonly string[] => {
  const here = data.machines.find((one) => one.kind === "here")?.machine ?? null
  return here === null || here === home.machine ? [home.machine] : [home.machine, here]
}

const programsOfStep = (data: Data, home: Tendy, reads: SetUpReads): SetUp => {
  const here = data.machines.find((one) => one.kind === "here")?.machine ?? null
  const machines = setUpMachinesOf(data, home)
  const readOf = (machine: string): ProgramsRead => reads.programs.get(machine) ?? { kind: "reading" }
  const lines = machines.flatMap((machine) => {
    const read = readOf(machine)
    if (read.kind !== "read") return []
    return read.found.flatMap((one): readonly ProgramLine[] =>
      one.kind === "found"
        ? [{ key: `${machine}:${one.adapter}`, name: one.adapter, machine, where: machine === here ? "this machine" : machine, path: one.path, listed: isListed(reads.listed, one.adapter, machine, one.path), entry: programEntryOf(reads.listed, one.adapter, machine, one.path) }]
        : [],
    )
  })
  const notes = machines.flatMap((machine) => {
    const read = readOf(machine)
    const named = machine === here ? "this machine" : machine
    if (read.kind === "refused") return [`The programs on ${named} could not be read: ${read.why}`]
    if (read.kind === "read" && read.found.every((one) => one.kind === "missing")) return [`No program Tend has an adapter for was found on ${named}.`]
    return []
  })
  return { kind: "programs", question: PROGRAMS_QUESTION, home, lines, reading: machines.some((machine) => readOf(machine).kind === "reading"), notes, later: PROGRAMS_LATER }
}

export const setUpOf = (data: Data, now: number, reads: SetUpReads): SetUp => {
  const home = homeOf(data)
  return home === null ? placeOf(data, now, reads) : programsOfStep(data, home, reads)
}

export type SecretWords = { readonly given: string; readonly notGiven: string }

export const secretWords = (data: Data): SecretWords => {
  const here = data.machines.find((one) => one.kind === "here") ?? null
  if (here === null || data.machines.length < 2) return { given: "given", notGiven: "not given" }
  const on = machineWords(data, here.machine)
  return { given: `given on ${on}`, notGiven: `not given on ${on}` }
}

export const homeSettingsWords = (data: Data, now: number): string | null => {
  const machine = rootMachine(data)
  const entry = machine === null ? null : lastHeardOf(data, machine)
  if (entry === null) return null
  return entry.lastConnected === null ? `${HOME_MACHINE_WORDS} has not been heard from yet.` : `Home's settings as ${heardSince(entry.lastConnected, now)}.`
}

const listItem = struct<ListItem>({ id: text, title: text, end: text, word: nullable(text), tone: words<LineTone>(["plain", "ok", "warn"]) })

const listView: Decoder<ListView> = struct<ListView>({ from: text, items: list(listItem) })

const bubbleOf = (asking: number): string | null => {
  if (asking === 0) return null
  return asking === 1 ? "1 ask waits on you." : `${asking} asks wait on you.`
}

const askIdOf = (state: WorkState): AskId | null => (state.kind === "waitingOnYou" ? state.ask : null)

const inOrder = (regions: readonly Region[]): readonly Region[] => [...regions].sort((left, right) => left.area.row - right.area.row || left.area.column - right.area.column)

const layoutOf = (board: GardenBoard): Board["layout"] => (board.proposals.length === 0 ? { kind: "locked" } : { kind: "changes", count: board.proposals.length })

const talkOn = (regions: readonly BoardRegion[], talk: Talk): Talk | null => (regions.some(({ view }) => view?.shape === "conversation") ? null : talk)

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
  const childrenOf = (id: TendyId): readonly Tendy[] => data.tendies.filter((tendy) => tendy.parent === id)
  const startedOf = (id: TendyId): readonly Tendy[] => childrenOf(id).filter((tendy) => tendy.helping === null)
  const helpersOf = (id: TendyId): readonly Tendy[] => childrenOf(id).filter((tendy) => tendy.helping !== null)
  const insideOf = (id: TendyId): readonly Tendy[] => childrenOf(id).flatMap((child) => [child, ...insideOf(child.id)])
  const roleOf = (id: string): RoleInfo | undefined => data.roles.find((role) => role.id === id)
  const roleName = (id: RoleId): string => roleOf(id)?.name ?? id
  const paletteFor = (id: RoleId): Palette => {
    const role = roleOf(id)
    return role === undefined || role.id === GARDENER ? "home" : paletteOf(role)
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
  const lineOf = (tendy: Tendy): string => [askOf(tendy)?.questions[0]?.question ?? "", tendy.line].find(isWords) ?? ""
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
    waiting: data.waiting.filter((call) => isWaiting(call) && tendyOfCall(data, call) === tendy.id).map((call) => waitsWords(waitingWords(data, call), call.machine)),
    moves: movesOf(tendy),
    started: startedOf(tendy.id).map(rowOf),
    helpers: helpersOf(tendy.id).map(rowOf),
  })

  const optionsOf = (ask: Ask): readonly LetteredOption[] => {
    const [only] = ask.questions
    if (ask.questions.length !== 1 || only === undefined || ask.field.kind !== "choice") return []
    return only.options.slice(0, LETTERS.length).map((option, index) => ({ key: LETTERS[index]!, label: option.label, act: { kind: "answer", ask: ask.id, value: option.label } }))
  }

  const whoOf = (tendy: Tendy): AskView["who"] => ({ id: tendy.id, name: tendy.name, role: roleName(tendy.role), palette: paletteFor(tendy.role), garden: placeOf(tendy) })

  const askViewOf = (tendy: Tendy, ask: Ask): AskView => ({
    key: ask.id,
    who: whoOf(tendy),
    at: ageOf(ask.raisedAt, now),
    question: ask.questions[0]?.question ?? "",
    questions: ask.questions.length,
    options: optionsOf(ask),
    open: { kind: "open", subject: { kind: "tendy", tendy: tendy.id } },
    waitsFor: data.waiting.find((call) => isWaiting(call) && call.procedure === "asks.answer" && isAboutKept(call, "ask", ask.id))?.machine ?? null,
  })

  const isHome = owner.id === homeId
  const members = isHome ? data.tendies : [owner, ...insideOf(owner.id)]
  const nameViewOf = (tendy: Tendy, proposed: string): NameView => ({ key: `name-${tendy.id}`, who: whoOf(tendy), proposed, keep: { kind: "keepName", tendy: tendy.id }, drop: { kind: "dropName", tendy: tendy.id } })
  const names: readonly NameView[] = members.flatMap((tendy) => (tendy.proposedName === null ? [] : [nameViewOf(tendy, tendy.proposedName)]))
  const memberIds = new Set<string>(members.map((tendy) => tendy.id))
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
  const asks: AsksView = { asks: members.flatMap((tendy) => data.asks.filter((ask) => ask.from === tendy.id).map((ask) => askViewOf(tendy, ask))), troubles: [], names, waiting: data.waiting.filter(inGarden).map(lineOfCall) }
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

  const drawingOf = (view: View): Drawing => {
    if (view.kind !== "page") return { kind: "view", view }
    const held = data.pages.find((page) => page.tendy === view.tendy && page.page === view.page)
    return held === undefined ? { kind: "unheld", page: view.page } : { kind: "page", tendy: view.tendy, page: view.page, format: held.format, revision: held.revision }
  }

  const drawnOn = (region: Region): DrawingView | null => {
    const drawn = data.drawn.find((each) => each.by === owner.id && each.region === region.id)
    return drawn === undefined ? null : { by: owner.name, drawing: drawingOf(drawn.view) }
  }

  const core = (region: Region): SourceView | null => {
    switch (CORE_SOURCES[region.source.name]?.shape) {
      case "tendy":
        return { shape: "tendy", view: header }
      case "tendies":
        return { shape: "tendies", view: { tendies: startedOf(owner.id).map(rowOf) } }
      case "asks":
        return { shape: "asks", view: asks }
      case "running":
        return { shape: "running", view: { items: running } }
      case "drawing": {
        const drawn = drawnOn(region)
        return drawn === null ? null : { shape: "drawing", view: drawn }
      }
      case "conversation":
        return { shape: "conversation", view: { tendy: owner.id, started: startedOf(owner.id).map(rowOf) } }
      case "canvas":
        return { shape: "canvas", view: { tendy: owner.id, drawn: drawnOn(region) } }
      case "list":
      case undefined:
        return null
    }
  }

  const publishedIn = (region: Region): SourceView | null => {
    const value = publishedAs(data, region.source.name)
    if (value === null || COMPONENTS[region.component] !== "list") return null
    const read = decodeWith(listView, value.value)
    return read.kind === "decoded" ? { shape: "list", view: read.value } : null
  }

  const proposerOf = (by: Proposer): string => {
    if (by.kind === "person") return "you"
    if (by.kind === "tendy") return byId.get(by.tendy)?.name ?? by.tendy
    return roleOf(by.role)?.name ?? by.role
  }

  const proposalOf = (proposal: Proposal): ProposalView => ({ id: proposal.id, change: proposal.edit.kind, by: proposerOf(proposal.by) })

  const regions: readonly BoardRegion[] = inOrder(shownRegions(board)).map((region) => ({
    region,
    view: CORE_SOURCES[region.source.name] === undefined ? publishedIn(region) : core(region),
    proposals: board.proposals.filter((proposal) => regionOf(proposal.edit) === region.id).map(proposalOf),
  }))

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

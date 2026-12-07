import {
  AUTOMATIONS_OPTIONS,
  type TendyStart,
  pageToldRefusal,
  type Automations,
  BOARD_COMPONENTS,
  BuildId,
  askerOf,
  ARGUMENT_WITHOUT_PAGE,
  NO_ASK_KEYED,
  NO_OPTIONS,
  lacksOptions,
  REVISE_THE_ASK,
  raisedQuestion,
  revised,
  closest,
  moveRefusal,
  NO_MOVES,
  orderedAfter,
  orderRefusal,
  type Moving,
  type Ordering,
  type Placed,
  type Refusal,
  type Seat,
  CORE_SOURCES,
  GARDENER,
  NOT_DESCRIBED,
  kindRefusal,
  letterRefusal,
  letterWords,
  inThread,
  letterFromWords,
  toldOfReply,
  othersThreadWords,
  regionNameOf,
  titleOf,
  askKeptOf,
  shownRegions,
  nameRefusal,
  NO_STANDING,
  standingRefusal,
  standingShown,
  tidiedStanding,
  type Standing,
  readsOf,
  boardShownOf,
  type BoardShown,
  replyRefusal,
  replyWords,
  sourceKey,
  ThreadId,
  tidiedName,
  withProposal,
  withoutRegion,
  withPlace,
  withoutProposal,
  locked,
  ResultId,
  TendyId,
  writeAt,
  type Answer,
  type Described,
  type Ask,
  type AskKept,
  type CardNaming,
  type AskId,
  type CheckId,
  type ComponentId,
  type Control,
  type GardenBoard,
  type Erased,
  type CardPlace,
  type GardenPress,
  type GateAnswer,
  type YourFolder,
  type Reading,
  type ReportedGroup,
  type Hand,
  handKey,
  sameHand,
  type HeldPage,
  type Json,
  type ListItem,
  type Letter,
  type Maker,
  type PageBody,
  type PageId,
  type Params,
  type Pressed,
  type PressKept,
  RegionId,
  REPOSITORY,
  type RoleId,
  type Setting,
  SettingId,
  type RaisedAs,
  type SourceCatalogue,
  type SourceBinding,
  type SourceRead,
  type AgainAnswer,
  type TendyResult,
  type Thread,
  type View,
  pressesOf,
} from "../../../protocol/src/index"
import { fakeWorld, FAKE_START, type FakeWorld, type ManualClock } from "../../../world/src/fake"
import { branchRef, FROM_UNKNOWN, parseBranch, parseCommitId, parseMachineId, stampOf, type Branch, type BuiltFrom, type CommitId, type MachineId, type Push, type ReadingAt, type RefName } from "../../../world/src/index"
import { expandToJsonSchema, type ToolJsonSchema } from "../tool-schema"
import { admit } from "../admission"
import { forkedRefusal, forkWaitingWords, handedParentRefusal, helperParentRefusal, onceRefusal, startsByTheTool, tendyStartRefusal } from "../starting"
import { derivedIn, derivedToolkit } from "../derived"
import { chooseThere, machinesHeld } from "../machines"
import { belowRefusal, callsOf, toolOfCall, type Carried, carriedRefusal, ROLES_CARRY_TITLE, type Code, type Handed, handedBy, type Handing, givenRoleRefusal, handerCaller, handRefusal, type Holding, holding, isOpen, type KeptCarry, listenerOfHeld, notOnRoster, openPicksOf, partRefusal, programToolRefusal, stillHeld, heldToolFor, type ToolFound, unfilledRefusal, unfilledWords } from "../holding"
import { done, doneAll, drawnAnswer, pagedAnswer, queued, refused, type Outcome } from "../answers"
import { agreedMoves, moveToolkits } from "../moves"
import { FYI_NOT_WAITING, FYI_SAYS_SOMETHING, gardenCalled } from "../ports"
import { cannotTake, keptAs, olderOf, refusesNothing, type Listener, type OlderItems, type Refuses } from "../declare"
import { chooserRefusal, choiceRefusal, HERE, heldRefusal, repositoriesAnswer, REPOSITORY_SETTING, repositoryOf, type Works } from "../repository"
import { heldAnswer, linkedEntries, linkedHeld, type Linked } from "./machines"
import { alreadyAnswer, landedAnswer, movedAnswer } from "../land"
import { fetchedIn, fetchesOf, UNREACHED_WORDS, type Fetching } from "../fetched"
import { defineRole, isOpening, noRoleWords, startableOf, type Role, type Startable } from "../role"
import { type Tool } from "../tool"
import { defineToolkit, type Ending, type Toolkit } from "../toolkit"
import { callName, sourceName, toolkitOf, CallName, type ToolName, type ListenerId, type PartName, type ToolkitId } from "../ids"
import {
  coveredFor,
  gardensAbove,
  gatedWords,
  getTendy,
  judgedAs,
  actsFor,
  personCaller,
  reaches,
  seenBy,
  standsIn,
  supervisorCaller,
  tendiesNamed,
  supervisorsOver,
  unheardWords,
  tendyCaller,
  toolkitCaller,
  voiceOf,
  weigh,
  callOutcomeFrom,
  CALLS_PER_TENDY,
  settledAnswer,
  type ArchivedEntry,
  type RecentCall,
  type Settled,
  type RefusedCall,
  type Caller,
  type Gated,
  type GatedCall,
  type MadeBy,
  type Over,
  type RoleBook,
  type Roster,
  type RosterEntry,
  type Ruled,
} from "../ports"
import { AUTOMATIONS_OFF, HANDED_BY_ITS_TOOLKIT, asItsTendy, COMMENTING, awayCallsWords, commentWithin, hear, notHeldWords, nobodyRuled, notPinnedWords, openTend, pinnedByWords, refusedBy, TOOLKIT_MOVES_OFF, readSource, runThen, runWhen, TOOL_DEADLINE_MS, unseenBoardWords, unseenCallsWords, withTend, type CallsRead, type CodeHere, type Host, type Opening, type Place, type Store, type Tend, type WorktreeLeaving, type Written } from "../tend"
import { runTool, settleTool, UNWATCHED } from "../run"
import { ownCommand, ownFetch, type OwnActs, type OwnJudged } from "../own-acts"
import { briefRefusal, type LastLook, type ListenerHeld, type ListenerSource } from "../work"
import { heldAfter, mayReadAgain, nextReadAt, notShownWords, type HeldRead } from "../source-reads"
import { boardRefusal, componentCatalogue, ROLES_BOARD_TITLE, startedBoard, startedFrom, startRefusal, startsOf, templateOf, publishedSources, toolkitSources, type KeptStart, type Starts } from "../starts"
import { owedAfter, type Missed, type Trouble } from "../owing"
import type { Offered } from "../offer"
import type { Acted, Looked } from "./contract"
import { fakeIsolate, fakeRoster, fakeWords, type FakeIsolate, type FakeRoster, type FakeWords } from "./fakes"
import { describedBy, keptText, notesIn, pressFoundIn, type Describer, type Describing, type TendyKept } from "../describe"
import { pageBodyRefusal } from "../../../protocol/src/page-check"
import { drawnStaysWords, eraser, nothingDrawnWords } from "../erase"
import { DRAWN_BY_ITS_TENDY, drawerOf, drawnRefusal, heldPress, pageRefusal, pagePresses, pressEndedOf, regionPresses, regionRefusal, tellWaitsWords, type Drawing, type InputOf, type Sent } from "../press"
import { basePicks, helperStartWords, holdingBase, notAHelperWords, startersOf } from "../helpers"
import { onceOf, startedAgain, type HandedPart, type StartedOnce } from "../once"

export type Drawn = { readonly by: Hand; readonly on: TendyId; readonly region: RegionId; readonly view: View; readonly made: Maker }
export type Paged = { readonly by: Hand; readonly region: RegionId; readonly page: PageId; readonly body: PageBody; readonly made: Maker }
export type Mailed = { readonly by: Hand; readonly to: TendyId; readonly body: string }
export type Fyied = { readonly id: string; readonly by: Hand; readonly to: TendyId; readonly body: string }
export type Breakable = { readonly keep: string } | "mail" | "changeRole" | "hand" | "takeBack" | "end" | "onMachine"

const breakKey = (what: Breakable): string => (typeof what === "string" ? what : `keep:${what.keep}`)

const NEVER_BROKEN = (): boolean => false
export type RoleChanged = { readonly tendy: TendyId; readonly role: RoleId; readonly by: Hand }
export type Started = { readonly by: Hand; readonly tendy: TendyId; readonly role: RoleId; readonly brief: string; readonly place: Place; readonly once: string | null }
export type Ended = { readonly tendy: TendyId; readonly why: string }
export type Closed = { readonly ask: AskId; readonly why: string; readonly answeredElsewhere: string | null }
export type Pushed = { readonly by: Hand; readonly push: Push }
export type Squashed = { readonly by: Hand; readonly base: Branch; readonly message: string }
export type Moved = { readonly by: Hand; readonly tendy: TendyId; readonly to: Branch; readonly leaving: WorktreeLeaving }
export type Listened = { readonly by: TendyId; readonly listener: ListenerSource }
export type RanOn = { readonly machine: string; readonly call: CallName; readonly input: Json }
export type Gave = { readonly by: Hand; readonly path: string; readonly label: string | null }
export type Noted = { readonly tendy: TendyId; readonly words: string }
export type Compacted = { readonly tendy: TendyId; readonly keep: string }
export type PressedOn = { readonly garden: TendyId; readonly kept: PressKept }

export type Recorded = {
  readonly asks: readonly Ask[]
  readonly closes: readonly Closed[]
  readonly mails: readonly Mailed[]
  readonly fyis: readonly Fyied[]
  readonly roleChanges: readonly RoleChanged[]
  readonly draws: readonly Drawn[]
  readonly pages: readonly Paged[]
  readonly threads: readonly Thread[]
  readonly starts: readonly Started[]
  readonly forks: readonly TendyId[]
  readonly ends: readonly Ended[]
  readonly pushes: readonly Pushed[]
  readonly squashes: readonly Squashed[]
  readonly moves: readonly Moved[]
  readonly ranOn: readonly RanOn[]
  readonly gives: readonly Gave[]
  readonly notes: readonly Noted[]
  readonly presses: readonly PressedOn[]
  readonly compactions: readonly Compacted[]
}

type Kept = { -readonly [Key in keyof Recorded]: Recorded[Key][number][] }

const FAKE_MAIN = ((): Branch => {
  const main = parseBranch("main")
  if (typeof main !== "string") throw new Error("main is no branch")
  return main
})()

export type Garden = RoleBook & Holding & {
  readonly home: TendyId
  readonly clock: ManualClock
  readonly world: FakeWorld
  readonly roster: FakeRoster
  readonly words: FakeWords
  readonly isolate: FakeIsolate
  wear(role: string): Tend
  worktree(tendy: TendyId, remote: string): void
  worktreeChanged(tendy: TendyId): void
  commitIn(tendy: TendyId): CommitId
  moveMain(remote: string): CommitId
  mainOf(remote: string): CommitId | null
  offer(remote: string): { readonly commit: CommitId; readonly ref: RefName }
  standsAt(tendy: TendyId): CommitId | null
  tendOf(tendy: TendyId): Tend
  own(tendy: TendyId, gated: Gated): Promise<GateAnswer>
  press(garden: TendyId): Tend
  pressOn(tendy: TendyId, sent: Sent): Promise<Answer>
  tellOn(tendy: TendyId, region: RegionId, words: string): Promise<Answer>
  described(tendy: TendyId): Described
  pressDescribed(press: GardenPress): Promise<Answer>
  board(tendy: TendyId): GardenBoard
  filled(tendy: TendyId): readonly RegionId[]
  erase(tendy: TendyId, card: Erased): Promise<Answer>
  place(tendy: TendyId, place: CardPlace): Promise<Answer>
  folder(yours: YourFolder): void
  lock(tendy: TendyId): Answer
  drop(tendy: TendyId, proposal: string): Answer
  proposedName(tendy: TendyId): string | null
  standing(tendy: TendyId): Standing
  advance(ms: number): Promise<readonly Looked[]>
  settle(): Promise<void>
  acted(): Promise<readonly Acted[]>
  answer(ask: AskId, label: string): Promise<Answer>
  comment(letter: Letter, key: string): Promise<Answer>
  published(name: string): Json | null
  reading(garden: TendyId, source: string, params: Params): SourceRead | null
  again(garden: TendyId, source: string, params: Params): Promise<AgainAnswer>
  sources(): SourceCatalogue
  choose(id: string, value: Json): void
  clone(remote: string): void
  link(machine: string, linked: Linked): void
  automate(garden: TendyId, automations: Automations): void
  write(field: Setting, value: Json): void
  leave(tendy: TendyId, by: Hand): Promise<void>
  endTurn(tendy: TendyId): void
  restart(): void
  built(from: BuiltFrom): void
  breakOnce(what: Breakable, after: number): void
  carry(garden: TendyId, role: string, toolkit: string): Answer
  startFrom(garden: TendyId, role: string, component: string): Answer
  swap(declaration: { readonly kind: "toolkit"; readonly toolkit: Toolkit } | { readonly kind: "role"; readonly role: Role }): void
  unload(role: string): void
  record(): Recorded
  keys(toolkit: string): Promise<readonly string[]>
  trouble(group: ReportedGroup): void
}

export type Planted = { readonly toolkits: readonly Toolkit[]; readonly roles: readonly Role[] }


const HOST: MachineId = parseMachineId("mac") as MachineId

const BUILT: BuildId = BuildId.spelled("garden.1")

const HOME = TendyId.spelled("t-home")
const UNWORN = "unworn" as RoleId

const ENDED_BY_TEND: Hand = { kind: "tend" }

export const FAKE_SDK = "/opt/tend/code"

const BOARD_TOOLKIT = defineToolkit({ id: "board", name: "Board", settings: [], secrets: [], tools: {}, listens: [], publishes: {}, base: false, supervises: null, parts: {}, skills: [], components: BOARD_COMPONENTS, ended: async () => {} })

export const withBoards = (toolkits: readonly Toolkit[]): readonly Toolkit[] => (toolkits.some((toolkit) => toolkit.id === BOARD_TOOLKIT.id) ? toolkits : [...toolkits, BOARD_TOOLKIT])

const BARE_GARDENER = defineRole({ id: GARDENER, tools: [], listens: [], skills: [], settings: [], secrets: [], board: "board.home", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "home", offeredFirst: false })

const CLOSED: Written = { kind: "closed" }

const BROKE: Answer = refused("unreachable", "the fake garden broke this once, as it was told to")

const memStore = (broken: () => boolean): Store => {
  const values = new Map<string, Json>()
  const written: Written = { kind: "written" }
  return {
    get: async (key) => values.get(key) ?? null,
    put: async (key, value) => {
      if (broken()) return CLOSED
      values.set(key, value)
      return written
    },
    remove: async (key) => {
      if (broken()) return CLOSED
      values.delete(key)
      return written
    },
    keys: async () => [...values.keys()].sort(),
    update: async (key, change) => {
      if (broken()) return CLOSED
      const next = change(values.get(key) ?? null)
      if (next === null) values.delete(key)
      else values.set(key, next)
      return written
    },
  }
}

const emptyRecord = (): Kept => ({
  asks: [],
  closes: [],
  mails: [],
  fyis: [],
  roleChanges: [],
  draws: [],
  pages: [],
  threads: [],
  starts: [],
  forks: [],
  ends: [],
  pushes: [],
  squashes: [],
  moves: [],
  ranOn: [],
  gives: [],
  notes: [],
  presses: [],
  compactions: [],
})

const unique = <T extends { readonly id: string }>(what: string, declared: readonly T[]): Map<T["id"], T> => {
  const byId = new Map<T["id"], T>()
  declared.forEach((one) => {
    if (byId.has(one.id)) throw new Error(`the garden was given two ${what}s called ${one.id}`)
    byId.set(one.id, one)
  })
  return byId
}

type Unit =
  | { readonly kind: "listener"; readonly key: string; readonly since: number; readonly every: number; readonly listener: ListenerId; readonly opening: Opening; readonly when: (tend: Tend) => Promise<unknown>; readonly then: (tend: Tend, seen: unknown) => Promise<Outcome> }
  | { readonly kind: "publish"; readonly key: string; readonly since: number; readonly every: number; readonly name: string; readonly opening: Opening; readonly read: (tend: Tend) => Promise<Json> }
  | { readonly kind: "reading"; readonly key: string; readonly since: number; readonly every: number; readonly name: string; readonly opening: Opening; readonly read: (tend: Tend) => Promise<Json> }

type Held = { readonly check: CheckId; readonly call: CallName; readonly tool: Tool; readonly toolkit: ToolkitId; readonly input: Json; readonly caller: Caller; readonly madeBy: MadeBy; readonly machine: MachineId }


const partsHanded = (handing: Handing): readonly HandedPart[] => (handing === null ? [] : handing.parts.map((part) => ({ toolkit: handing.toolkit, part })))

const handedAtStartBy = (by: Hand, handing: Handing): readonly Handed[] => (by.kind === "tendy" ? partsHanded(handing).map((one) => ({ ...one, by: by.tendy })) : [])

const MICROTASKS = 50

const settledSoon = async (work: Promise<void>): Promise<void> => {
  let settled = false
  void work.then(() => {
    settled = true
  })
  for (let turn = 0; turn < MICROTASKS && !settled; turn += 1) await Promise.resolve()
}

const AUTOMATIONS = SettingId.spelled("automations")

export const KEEPS_NO_DESCRIPTION = "this fake garden carries no kit to check a description with, so it keeps none: the daemon checks and keeps a garden's description"

const NO_KIT: Describer = { merged: () => ({ kind: "refused", reasons: [KEEPS_NO_DESCRIPTION] }), pressesIn: () => [], tendiesIn: () => [], noteParts: () => [], valueChars: 0, kit: 0 }

export const garden = (planted: Planted): Garden => gardenDescribedBy(planted, NO_KIT)

export const gardenDescribedBy = (planted: Planted, describer: Describer): Garden => {
  const fake = fakeWorld(FAKE_START)
  const daemonBuilt: { from: BuiltFrom } = { from: FROM_UNKNOWN }
  const starts = startsByTheTool(async (tend, input) => startFrom(tend, input, null))
  const machinesRead = derivedToolkit("machines.held", "Garden", "anyRole", async () => machinesHeld(linkedEntries(HOST, links), async (on) => heldAnswer(heldOn(on))))
  const orders = derivedToolkit("tendies.order", "Garden", "anyRole", async (tend, input) => orderNow(tend, input))
  const toolkits = unique("toolkit", withBoards([orders, ...moveToolkits(() => agreed)].reduce(derivedIn, derivedIn(derivedIn(planted.toolkits, starts), machinesRead)))) as Map<ToolkitId, Toolkit>
  const given = unique("role", planted.roles) as Map<RoleId, Role>
  if (!given.has(GARDENER)) given.set(GARDENER, BARE_GARDENER)
  given.forEach((role) =>
    basePicks(role, toolkits.values()).forEach((why) => {
      throw new Error(why)
    }),
  )
  given.forEach((role) => {
    const unstarted = boardRefusal(role, componentCatalogue(toolkits.values()))
    if (unstarted !== null) throw new Error(unstarted)
  })
  const roles = new Map([...given].map(([id, role]) => [id, holdingBase(role, toolkits.values())]))
  const declaredSettings = (): Map<SettingId, { readonly label: string; readonly default: Json; readonly control: Control; readonly refuses: Refuses; readonly older: OlderItems | null }> =>
    new Map([
      [AUTOMATIONS, { label: "Automations", default: "off", control: { kind: "select", options: AUTOMATIONS_OPTIONS }, refuses: refusesNothing, older: null }] as const,
      [REPOSITORY_SETTING.id, { label: REPOSITORY_SETTING.label, default: REPOSITORY_SETTING.default, control: REPOSITORY_SETTING.control, refuses: REPOSITORY_SETTING.refuses, older: null }] as const,
      ...[...toolkits.values(), ...roles.values()].flatMap((owner) => [
        ...owner.settings.map((setting) => [setting.id, { label: setting.label, default: setting.default, control: setting.control, refuses: setting.refuses, older: olderOf(setting) }] as const),
        ...owner.secrets.map((secret) => [secret.id, { label: secret.label, default: null, control: { kind: "secret" } as Control, refuses: refusesNothing, older: null }] as const),
      ]),
    ])
  let settings = declaredSettings()
  const roster = fakeRoster([{ id: HOME, name: "Yarrow", role: GARDENER, parent: null, machine: HOST, worktree: null, state: { kind: "idle" }, helping: null, turns: 0, result: null, runsOn: null }])
  const words = fakeWords(roster)
  const isolate = fakeIsolate()
  const stores = new Map<string, Store>()
  const broken = new Map<string, number>()
  const brokeOnce = (what: Breakable): boolean => {
    const key = breakKey(what)
    const left = broken.get(key)
    if (left === undefined) return false
    if (left > 0) broken.set(key, left - 1)
    else broken.delete(key)
    return left === 0
  }
  const chosen = new Map<SettingId, Json>([[AUTOMATIONS, "on"]])
  const automated = new Map<TendyId, Automations>()
  const automationsIn = (garden: TendyId): Json | null => automated.get(garden) ?? chosen.get(AUTOMATIONS) ?? null
  const openAsks = new Map<AskId, Hand>()
  const blockingOn = (tendy: TendyId) => {
    const mine = kept.asks.filter((raised) => raised.from === tendy && openAsks.has(raised.id) && raised.wait.kind === "blocks")
    return mine.find((raised) => raised.askedBy === "program") ?? mine[0] ?? null
  }
  const waitingIn = (seen: Roster): Roster => ({
    entries: seen.entries.map((entry) => {
      const open = blockingOn(entry.id)
      const waits = open !== null && (entry.state.kind === "idle" || open.askedBy === "program")
      return waits ? { ...entry, state: { kind: "waitingOnYou", ask: open.id, since: open.raisedAt } } : entry
    }),
  })
  const refusals: RefusedCall[] = []
  const recentCalls = new Map<TendyId, RecentCall[]>()
  const troubles: ReportedGroup[] = []
  const refusedAt = (call: GatedCall, reason: string): void => {
    if (call.caller.who.kind === "tendy") refusals.unshift({ tendy: call.caller.who.tendy, call: gatedWords(call.gated), reason, at: call.at })
  }
  const sources = new Map<string, Listened>()
  const since = new Map<string, number>([[`tendy:${HOME}`, FAKE_START]])
  const lastLook = new Map<string, number>()
  const looksOf = new Map<string, { readonly looks: number; readonly last: LastLook | null }>()
  const running = new Map<string, Promise<void>>()
  const everyone = new Map<string, HeldRead>()
  const readings = new Map<string, HeldRead>()
  const showings = new Map<string, object>()
  const inFlight = new Map<object, Promise<void>>()
  const kept = emptyRecord()
  const fills = new Map<string, Drawing>()
  const tellers = new Map<string, PageId | null>()
  const pagesShown = new Map<string, PageId | null>()
  const toldAt = new Map<string, number>()
  const boards = new Map<TendyId, GardenBoard>()
  const descriptions = new Map<TendyId, Described>()
  const keyed = new Map<string, StartedOnce>()
  const sends = new Map<string, Answer>()
  const acts: Acted[] = []
  let minted = 0

  const now = (): number => fake.clock.now()
  const runningSince = fake.clock.now() - fake.clock.monotonic()
  const ticks = (): number => runningSince + fake.clock.monotonic()
  const at = (): string => stampOf(now())
  const mint = (): number => {
    minted += 1
    return minted
  }
  const storeOf = (scope: string, breaks: () => boolean): Store => {
    const found = stores.get(scope)
    if (found !== undefined) return found
    const made = memStore(breaks)
    stores.set(scope, made)
    return made
  }
  const toolkitStore = (toolkit: ToolkitId, machine: MachineId): Store => storeOf(`tool:${machine}:${toolkit}`, () => brokeOnce({ keep: toolkit }))
  const tendyStore = (tendy: TendyId): Store => storeOf(`tendy:${tendy}`, NEVER_BROKEN)
  const calls = (): CallName[] => [...toolkits.values()].flatMap((toolkit) => Object.keys(toolkit.tools).map((tool) => callName(toolkit.id, tool as ToolName)))
  const toolAt = (call: CallName): Tool | null => toolOfCall({ toolkit: (id) => toolkits.get(id) ?? null }, call)
  const inputAt: InputOf = (tool) => {
    const parsed = CallName.parse(tool)
    return parsed.kind === "refused" ? null : (toolAt(parsed.id)?.input ?? null)
  }
  const heldOfSource = (source: Listened, looking: boolean): ListenerHeld => {
    const key = `source:${source.by}:${source.listener.id}`
    const kept = looksOf.get(key) ?? { looks: 0, last: null }
    const from = lastLook.get(key) ?? since.get(key) ?? ticks()
    return { ...source.listener, looks: kept.looks, last: kept.last, next: looking ? stampOf(from + source.listener.every) : null }
  }
  const looking = (key: string, last: LastLook): void => {
    looksOf.set(key, { looks: (looksOf.get(key)?.looks ?? 0) + 1, last })
  }
  const lookEnded = (key: string, outcome: Outcome): void => {
    const was = looksOf.get(key)
    if (was === undefined || was.last === null) return
    if (outcome.kind === "crashed") looksOf.set(key, { ...was, last: { answered: "threw", at: was.last.at, error: `crashed: ${outcome.words}` } })
    if (outcome.kind === "failed") looksOf.set(key, { ...was, last: { answered: "threw", at: was.last.at, error: `failed: ${outcome.refusal.why}` } })
  }
  const ownSources = (who: Hand): Listened[] => [...sources.values()].filter((source) => who.kind === "tendy" && source.by === who.tendy)
  const dropKeys = (from: Map<string, unknown>, starts: readonly string[]): void =>
    [...from.keys()].filter((key) => starts.some((start) => key.startsWith(start))).forEach((key) => from.delete(key))
  const forget = (tendy: TendyId): void => {
    since.delete(`tendy:${tendy}`)
    stores.delete(`tendy:${tendy}`)
    dropKeys(sources, [`${tendy}:`])
    dropKeys(since, [`source:${tendy}:`])
    dropKeys(lastLook, [`role:${tendy}:`, `tool:${tendy}:`, `source:${tendy}:`])
    dropKeys(looksOf, [`source:${tendy}:`])
    made.delete(tendy)
    missed.delete(tendy)
  }
  const roleOf = (role: string): Role => {
    const found = roles.get(role as RoleId)
    if (found === undefined) throw new Error(`no role is called ${role}; the closest are ${closest(role, roles.keys()).join(", ")}`)
    return found
  }
  const entryOf = (tendy: TendyId): RosterEntry => {
    const found = getTendy(roster.roster(), tendy)
    if (found === null) throw new Error(`no Tendy ${tendy} is on the roster`)
    return found
  }

  const code: Code = { role: (id) => roles.get(id) ?? null, toolkit: (id) => toolkits.get(id) ?? null }
  const carried = new Map<TendyId, readonly Carried[]>()
  const carriedOver = (entry: RosterEntry): readonly KeptCarry[] => [entry.id, ...gardensAbove(roster.roster(), entry.id)].flatMap((at) => (carried.get(at) ?? []).map((pair) => ({ ...pair, at })))
  const started = new Map<TendyId, readonly Starts[]>()
  const startsOver = (tendy: TendyId): readonly KeptStart[] => [tendy, ...gardensAbove(roster.roster(), tendy)].flatMap((at) => (started.get(at) ?? []).map((pair) => ({ ...pair, at })))
  const handed = new Map<TendyId, readonly Handed[]>()
  const handedTo = (tendy: TendyId): readonly Handed[] => handed.get(tendy) ?? []
  const held = holding(() => code, carriedOver, (entry) => handedTo(entry.id))
  const made = new Map<TendyId, readonly string[]>()
  const missed = new Map<TendyId, readonly Missed[]>()
  const ownAsks = new Set<AskId>()
  const pageless = (tendy: TendyId, argument: Ask["argument"]): Answer | null => (argument.kind === "page" && (pagesShown.get(`${tendy}\u0000${argument.region}`) ?? null) === null ? refused("invalid", ARGUMENT_WITHOUT_PAGE(argument.region)) : null)
  const openKeyed = (tendy: TendyId, key: string): Ask | undefined => kept.asks.find((one) => one.from === tendy && one.key === key && openAsks.has(one.id) && ownAsks.has(one.id))
  const raisedId = (tendy: TendyId, trouble: Trouble, askedBy: RaisedAs): AskId => {
    const id = `ask-${mint()}` as AskId
    openAsks.set(id, { kind: "tendy", tendy })
    kept.asks.push({ ...trouble, questions: trouble.questions.map(raisedQuestion), argument: { kind: "none" }, id, from: tendy, askedBy, raisedAt: at(), version: 1, changes: [], overdue: false })
    return id
  }
  const raiseAs = (tendy: TendyId, trouble: Trouble, askedBy: RaisedAs): Answer => queued("the person to answer", { kind: "asks", asks: [raisedId(tendy, trouble, askedBy)] })
  const OFFER_ANSWERED_WITHIN_MS = 24 * 60 * 60 * 1000
  type OfferHeld = { readonly tendy: TendyId; readonly toolkit: ToolkitId; readonly choice: Offered }
  const offeredAsks = new Map<AskId, OfferHeld>()
  const offeredOf = (tendy: TendyId, toolkit: ToolkitId): readonly [AskId, OfferHeld][] => [...offeredAsks].filter(([, held]) => held.tendy === tendy && held.toolkit === toolkit)
  const offerTrouble = (choice: Offered): Trouble => ({
    key: "proposals",
    holdsUp: null,
    context: "",
    questions: [{ question: choice.question, options: [choice.yes, choice.no].map((one) => ({ label: one.label, consequence: one.consequence, lean: false, whole: null })), several: false }],
    wait: { kind: "nothing" },
    answerBy: stampOf(now() + OFFER_ANSWERED_WITHIN_MS),
    field: { kind: "choice" },
  })
  const offerNow = (tendy: TendyId, toolkit: ToolkitId, choices: readonly Offered[]): Answer => {
    const held = offeredOf(tendy, toolkit)
    if (JSON.stringify(held.map(([, one]) => one.choice)) === JSON.stringify(choices)) return done("offered", choices.length)
    for (const [ask] of held) {
      offeredAsks.delete(ask)
      openAsks.delete(ask)
    }
    for (const choice of choices) offeredAsks.set(raisedId(tendy, offerTrouble(choice), "proposal"), { tendy, toolkit, choice })
    return done("offered", choices.length)
  }
  const offerAnswered = async (ask: AskId, label: string): Promise<Answer | null> => {
    const held = offeredAsks.get(ask)
    if (held === undefined) return null
    const option = label === held.choice.yes.label ? held.choice.yes : held.choice.no
    const answer = option.call === null ? done("kept", label) : await openTend(opening(personCaller(held.tendy), { kind: "offered", toolkit: held.toolkit, by: held.tendy }, memStore(NEVER_BROKEN), null, machineOf(held.tendy))).tend.call(option.call.tool, option.call.input)
    if (answer.kind !== "refused") offeredAsks.delete(ask)
    return answer
  }
  const madeAs = (caller: Caller, call: CallName, answer: Answer): void => {
    if (caller.kind === "tendy" && caller.who.kind === "tendy" && answer.kind !== "refused") made.set(caller.who.tendy, [...(made.get(caller.who.tendy) ?? []), call])
  }
  const turnOwed = (entry: RosterEntry): void => {
    const owes = held.holds(entry).owes
    const after = owedAfter(entry, owes, owes, made.get(entry.id) ?? [], missed.get(entry.id) ?? [], now())
    made.delete(entry.id)
    missed.set(entry.id, after.missed)
    for (const due of after.due) {
      if (due.kind === "remind") kept.mails.push({ by: { kind: "tend" }, to: due.tendy, body: due.words })
      if (due.kind === "ask") raiseAs(due.tendy, due.trouble, "reminder")
    }
  }
  const carryNow = (garden: TendyId, role: string, toolkit: string): Answer => {
    entryOf(garden)
    const pair = { role: role as RoleId, toolkit: toolkit as ToolkitId }
    const refusing = carriedRefusal([...roles.values()], [...toolkits.values()], pair)
    if (refusing !== null) return refused("invalid", cannotTake(SettingId.spelled("roles.carry"), { label: ROLES_CARRY_TITLE }, refusing))
    carried.set(garden, [...(carried.get(garden) ?? []), pair])
    return done("written", "roles.carry")
  }
  const startFromNow = (garden: TendyId, role: string, component: string): Answer => {
    entryOf(garden)
    const pair = { role: role as RoleId, component: component as ComponentId }
    const refusing = startRefusal([...roles.keys()], [...toolkits.values()], pair)
    if (refusing !== null) return refused("invalid", cannotTake(SettingId.spelled("roles.board"), { label: ROLES_BOARD_TITLE }, refusing))
    started.set(garden, [...(started.get(garden) ?? []), pair])
    return done("written", "roles.board")
  }
  const briefFor = (to: RoleId, brief: string, under: TendyId, handing: readonly Handed[]): Answer | null =>
    briefRefusal(
      [...toolkits.values()].flatMap(callsOf),
      held.starting(to, getTendy(roster.roster(), under), handing).tools.map((one) => one.call),
      to,
      brief,
    )

  const machineOf = (tendy: TendyId): MachineId => getTendy(roster.roster(), tendy)?.machine ?? HOST
  const opening = (caller: Caller, madeBy: MadeBy, store: Store, toolkit: ToolkitId | null, machine: MachineId): Opening => ({ host, caller, madeBy, machine, build: BUILT, builtFrom: daemonBuilt.from, world: fake.world, folders: `/machines/${machine}/toolkits`, store, toolkit })
  const handedHand = (one: Handed, holder: TendyId): Opening => opening(handerCaller(roster.roster(), one), handedBy(one, holder), toolkitStore(one.toolkit, machineOf(holder)), one.toolkit, machineOf(holder))
  const toolFor = (caller: Caller, call: CallName): ToolFound | null => heldToolFor(held, roster.roster(), caller, call, toolAt, handedHand)
  const pairOf = (by: TendyId, tendy: TendyId): { readonly kind: "pair"; readonly from: RosterEntry; readonly to: RosterEntry } | { readonly kind: "refused"; readonly answer: Answer } => {
    const from = getTendy(roster.roster(), by)
    const to = getTendy(roster.roster(), tendy)
    if (from === null) return { kind: "refused", answer: refused("denied", HANDED_BY_ITS_TOOLKIT) }
    if (to === null) return { kind: "refused", answer: refused({ kind: "unknown", closest: closest(tendy, roster.roster().entries.map((one) => one.id)) }, `no Tendy ${tendy} is alive`) }
    return { kind: "pair", from, to }
  }
  const handNow = (by: TendyId, toolkit: ToolkitId, tendy: TendyId, part: PartName): Answer => {
    const pair = pairOf(by, tendy)
    if (pair.kind === "refused") return pair.answer
    const refusing = handRefusal(code, toolkit, part, pair.from, pair.to, handedTo(tendy))
    if (refusing !== null) return refusing
    handed.set(tendy, [...handedTo(tendy), { toolkit, part, by: pair.from.id }])
    return done("handed", `${toolkit}.${part}`)
  }
  const takeBackNow = (by: TendyId, toolkit: ToolkitId, tendy: TendyId, part: PartName): Answer => {
    const pair = pairOf(by, tendy)
    if (pair.kind === "refused") return pair.answer
    const refusing = belowRefusal(pair.from, pair.to)
    if (refusing !== null) return refusing
    if (!handedTo(tendy).some((one) => one.toolkit === toolkit && one.part === part)) return refused("invalid", `${pair.to.name} does not hold ${toolkit}'s part ${part}`)
    handed.set(tendy, handedTo(tendy).filter((one) => one.toolkit !== toolkit || one.part !== part))
    return done("takenBack", `${toolkit}.${part}`)
  }

  const startable = (): readonly Startable[] => [...roles.values()].filter((one) => startersOf(toolkits.values(), one.id).length === 0 && openPicksOf(code, one).length === 0).sort((a, b) => (a.id < b.id ? -1 : 1)).map(startableOf)

  const plant = (role: RoleId, parent: TendyId, helping: ToolkitId | null, name: string | null, machine: string | null): TendyId => {
    const n = mint()
    const tendy = TendyId.spelled(`t-${n}`)
    roster.put({ id: tendy, name: name ?? `sprout ${n}`, role, parent, machine: (machine ?? HOST) as MachineId, worktree: code.role(role)?.worksIn.kind === "reading" ? `/worktrees/${tendy}` : null, state: { kind: "idle" }, helping, turns: 0, result: null, runsOn: null })
    since.set(`tendy:${tendy}`, ticks())
    return tendy
  }

  const scopeOf = (caller: Caller): string => (caller.kind === "supervisor" ? `supervisor:${caller.owner}:${caller.toolkit}` : handKey(caller.who))

  const supervising = (): Toolkit[] => [...toolkits.values()].filter((toolkit) => toolkit.supervises !== null)

  const helperRefusal = (caller: Caller, role: RoleId): Answer | null => {
    if (caller.kind === "supervisor") {
      const own = toolkits.get(caller.toolkit)
      if (own === undefined) return refused({ kind: "unknown", closest: [] }, `no tool is called ${caller.toolkit}`)
      return own.supervises?.helpers.includes(role) === true ? null : refused("denied", notAHelperWords(own, role))
    }
    const starters = startersOf(toolkits.values(), role)
    return starters.length === 0 ? null : refused("denied", helperStartWords(role, starters))
  }

  const parentOf = (caller: Caller, place: Place): TendyId => {
    if (caller.kind === "supervisor") return caller.owner
    return place === "beside" ? caller.garden : (askerOf(caller.who) ?? caller.garden)
  }

  const roleNow = (tendy: TendyId): RoleId => getTendy(roster.roster(), tendy)?.role ?? UNWORN

  const parentRefusal = (caller: Caller, input: TendyStart, handing: Handing): Answer | null => {
    if (caller.kind === "supervisor") return helperParentRefusal(caller.toolkit, caller.owner, input)
    return handing !== null && caller.who.kind === "tendy" ? handedParentRefusal(caller.who.tendy, input) : null
  }

  const startFrom = (tend: Tend, input: TendyStart, handing: Handing): Answer => {
    const unkeyed = onceRefusal(input)
    if (unkeyed !== null) return unkeyed
    const forking = handing !== null && handing.from === "conversation" ? forkedRefusal(input, tend.machine) : null
    if (forking !== null) return forking
    const by = tend.caller.who
    const handedAtStart = handedAtStartBy(by, handing)
    const briefed = (role: RoleId, brief: string, parent: TendyId): Answer | null => (roles.has(role) ? briefFor(role, brief, parent, handedAtStart) : null)
    const wrong = parentRefusal(tend.caller, input, handing)
    if (wrong !== null) return wrong
    const place = by.kind === "tendy" ? tendyStartRefusal(roster.roster(), code, by.tendy, input, briefed) : (briefed(input.role, input.brief, input.parent) ?? "inside")
    return typeof place === "string" ? startedWith(tend, input, place, handing) : place
  }

  const startedWith = (tend: Tend, input: TendyStart, place: Place, handing: Handing): Answer => {
    const { role, name, brief, once, parent } = input
    const by = tend.caller.who
    const handedAtStart = handedAtStartBy(by, handing)
    const missing = handing === null ? [] : handing.parts.flatMap((part) => partRefusal(code, handing.toolkit, part) ?? [])
    if (missing[0] !== undefined) return missing[0]
    const key = once === null ? null : `${scopeOf(tend.caller)}\u0000${once}`
    const asked = onceOf(input, tend.machine, partsHanded(handing))
    const first = key === null ? undefined : keyed.get(key)
    if (first !== undefined && once !== null) return startedAgain(once, first, asked, !archive.has(first.tendy))
    if (!roles.has(role)) return refused({ kind: "unknown", closest: closest(role, roles.keys()) }, noRoleWords(role, startable()))
    const helper = helperRefusal(tend.caller, role)
    if (helper !== null) return helper
    const unfilled = unfilledRefusal(code, roleOf(role), partsHanded(handing))
    if (unfilled !== null) return unfilled
    const tidied = name === null ? null : tidiedName(name)
    const misnamed = tidied === null ? null : nameRefused(tidied, "the new Tendy", null)
    if (misnamed !== null) return refused("invalid", misnamed)
    const unpinned = pinRefusal(role, parent, tidied ?? "the new Tendy", input.reads)
    if (unpinned !== null) return unpinned
    const helping = tend.caller.kind === "supervisor" ? tend.caller.toolkit : null
    const tendy = plant(role, parent, helping, tidied, input.machine)
    if (input.reads.kind === "commit") pins.set(tendy, input.reads.commit)
    if (handedAtStart.length > 0) handed.set(tendy, handedAtStart)
    const started: Started = { by, tendy, role, brief, place, once }
    kept.starts.push(started)
    if (handing !== null && handing.from === "conversation" && by.kind === "tendy") heldForTurn(by.tendy, tendy, brief)
    else words.brief(tendy, brief)
    if (key !== null) keyed.set(key, { kind: "asked", tendy, asked })
    return done("started", tendy)
  }

  const forksWaiting = new Map<TendyId, readonly { readonly tendy: TendyId; readonly brief: string }[]>()

  const heldForTurn = (starter: TendyId, tendy: TendyId, brief: string): void => {
    kept.forks.push(tendy)
    roster.put({ ...entryOf(tendy), state: { kind: "waits", forStep: `${entryOf(starter).name}'s turn to end` } })
    forksWaiting.set(starter, [...(forksWaiting.get(starter) ?? []), { tendy, brief }])
  }

  const forkWaitRefusal = (caller: Caller, madeBy: MadeBy): Answer | null => {
    if (caller.who.kind !== "tendy" || madeBy.kind !== "caller") return null
    const tendy = caller.who.tendy
    const starter = [...forksWaiting.entries()].find(([, waiting]) => waiting.some((one) => one.tendy === tendy))?.[0] ?? null
    return starter === null ? null : refused("unreachable", forkWaitingWords(entryOf(tendy).name, entryOf(starter).name))
  }

  const forksBegun = (starter: TendyId): void => {
    const waiting = forksWaiting.get(starter) ?? []
    forksWaiting.delete(starter)
    waiting.filter((one) => getTendy(roster.roster(), one.tendy) !== null).forEach((one) => {
      roster.put({ ...entryOf(one.tendy), state: { kind: "idle" } })
      words.brief(one.tendy, one.brief)
    })
  }

  const oneLevelDown = (who: Hand, target: { readonly parent: TendyId | null; readonly helping: ToolkitId | null }): boolean => who.kind === "tendy" && target.parent === who.tendy && target.helping === null

  const mayEnd = (tend: Tend, tendy: TendyId): boolean => {
    const entry = getTendy(roster.roster(), tendy)
    const helper = entry?.helping ?? null
    if (helper !== null) return tend.caller.kind === "supervisor" || tend.caller.kind === "toolkit"
    const who = tend.caller.who
    if (who.kind === "tendy") return entry !== null && oneLevelDown(who, entry)
    return kept.starts.some((start) => start.tendy === tendy && sameHand(start.by, who))
  }

  const archive = new Map<TendyId, { readonly entry: ArchivedEntry; readonly helping: ToolkitId | null }>()

  const archiveNow = (tendy: TendyId, why: string, by: Hand): void => {
    const entry = entryOf(tendy)
    archive.set(tendy, { entry: { id: entry.id, name: entry.name, role: entry.role, parent: entry.parent, endedAt: at(), endedBy: by, why, result: entry.result, deletion: null }, helping: entry.helping })
  }

  const helpersEnded = (tendy: TendyId, why: string): readonly Ending[] =>
    roster
      .roster()
      .entries.filter((entry) => entry.parent === tendy && entry.helping !== null)
      .flatMap((helper) => endNow(helper.id, why, ENDED_BY_TEND))

  const endNow = (tendy: TendyId, why: string, by: Hand): readonly Ending[] => {
    const helpers = helpersEnded(tendy, `${tendy}, which it stands under, ended`)
    archiveNow(tendy, why, by)
    roster.remove(tendy)
    handed.delete(tendy)
    pins.delete(tendy)
    forget(tendy)
    kept.ends.push({ tendy, why })
    return [...helpers, { tendy, by }]
  }

  const hearEnded = async (gone: readonly Ending[], caller: Caller, machine: MachineId): Promise<void> => {
    await agreed.seen()
    await Promise.all(gone.flatMap((ending) => [...toolkits.values()].map((toolkit) => withTend(opening(caller, { kind: "caller" }, toolkitStore(toolkit.id, machine), toolkit.id, machine), (tend) => toolkit.ended(tend, ending)))))
  }

  const nameRefused = (name: string, goesBy: string, self: TendyId | null): string | null => {
    const holder = tendiesNamed(name, [...roster.roster().entries, ...[...archive.values()].map((one) => one.entry)].filter((one) => one.id !== self))[0]
    const held = holder === undefined ? null : (getTendy(roster.roster(), holder) ?? archive.get(holder)?.entry ?? null)
    return nameRefusal(name, goesBy, held === null ? null : { name: held.name, ended: archive.has(held.id) })
  }

  const reachWords = (entry: RosterEntry, done: string): string =>
    entry.parent === null ? `${entry.name} grows in no garden` : `${entry.name} may be ${done} by the person or by ${getTendy(roster.roster(), entry.parent)?.name ?? entry.parent}, the Tendy whose garden it grows in`

  const seatOf = (here: MachineId) => (id: TendyId): Seat | null => {
    const live = getTendy(roster.roster(), id)
    if (live !== null) return { name: live.name, machine: live.machine, helping: live.helping, ended: false }
    const ended = archive.get(id)
    return ended === undefined ? null : { name: ended.entry.name, machine: here, helping: ended.helping, ended: true }
  }

  const renameNow = (tend: Tend, tendy: TendyId, asked: string): Answer => {
    const entry = getTendy(roster.roster(), tendy)
    if (entry === null) return refused("gone", `${tendy} has ended or never was`)
    const who = tend.caller.who
    if (who.kind !== "person" && entry.parent === null) return refused("denied", `${entry.name} is Home's Tendy, and is renamed by the person alone`)
    if (who.kind !== "person" && !oneLevelDown(who, entry)) return refused("denied", reachWords(entry, "renamed"))
    const name = tidiedName(asked)
    const refusing = nameRefused(name, entry.name, entry.id)
    if (refusing !== null) return refused("invalid", refusing)
    roster.put({ ...entry, name })
    return done("name", name)
  }

  const movable = ({ tendy, parent }: Moving): Answer | null => {
    const entry = getTendy(roster.roster(), tendy)
    if (entry === null) return refused("gone", `${tendy} has ended or never was`)
    const refusing = moveRefusal({ tendy: entry, parent, here: HOST, seatOf: seatOf(HOST), live: roster.roster().entries })
    return refusing === null ? null : refused(refusing.kind, refusing.why)
  }

  const adopt = async (moving: Moving): Promise<Answer> => {
    const refusing = movable(moving)
    if (refusing !== null) return refusing
    roster.put({ ...entryOf(moving.tendy), parent: moving.parent })
    roster.arrange([...roster.roster().entries.map((entry) => entry.id).filter((id) => id !== moving.tendy), moving.tendy])
    return done("parent", moving.parent)
  }

  let moveBook = NO_MOVES
  const agreed = agreedMoves({
    clock: fake.clock,
    ids: { mint: () => String(mint()) },
    roster: () => roster.roster(),
    ended: (tendy) => archive.get(tendy)?.entry.name ?? null,
    movable,
    changes: (from, to) => {
      const source = (garden: TendyId): string => {
        const at = [garden, ...gardensAbove(roster.roster(), garden)].find((one) => (carried.get(one) ?? []).length > 0)
        return at === undefined ? "its default" : `from ${gardenCalled(entryOf(at))}`
      }
      const [was, becomes] = [source(from), source(to)]
      return was === becomes ? [] : [{ id: "roles.carry", label: ROLES_CARRY_TITLE, critical: true, was, becomes }]
    },
    adopt,
    read: () => moveBook,
    write: async (book) => {
      moveBook = book
    },
    mail: async (from, to, body) => {
      kept.mails.push({ by: from, to, body })
      return done("mailed", to)
    },
    fyi: async (to, body) => {
      const id = `fyi-${mint()}`
      kept.fyis.push({ id, by: { kind: "tend" }, to, body })
      return done("fyi", id)
    },
    raise: async (tendy, trouble) => raiseAs(tendy, trouble, "reminder"),
    report: (what, error) => {
      throw new Error(`${what}: ${String(error)}`)
    },
    life: new AbortController().signal,
  })

  const placedNow = (id: TendyId): Placed | Refusal => {
    const entry = getTendy(roster.roster(), id)
    return entry === null ? roster.live(id)! : { id, name: entry.name, parent: entry.parent, machine: entry.machine }
  }

  const orderNow = (tend: Tend, { tendy, after }: Ordering): Answer => {
    const own = placedNow(tendy)
    if ("why" in own) return { kind: "refused", refusal: own }
    const before = after === "first" ? "first" : placedNow(after)
    if (before !== "first" && "why" in before) return { kind: "refused", refusal: before }
    const refusing = orderRefusal(own, before, tend.machine)
    if (refusing !== null) return refused(refusing.kind, refusing.why)
    roster.arrange(orderedAfter(roster.roster().entries.map((entry) => entry.id), tendy, after, (id) => getTendy(roster.roster(), id)?.parent === own.parent))
    return done("after", after)
  }

  const proposeDeletionNow = (tend: Tend, tendy: TendyId, why: string): Answer => {
    const who = tend.caller.who
    const found = archive.get(tendy)
    const live = getTendy(roster.roster(), tendy)
    if (found === undefined && live !== null) return refused("invalid", `${live.name} has not ended: a deletion is proposed for an ended Tendy`)
    if (found === undefined) return refused({ kind: "unknown", closest: [] }, `no ended Tendy ${tendy} is kept`)
    if (found.helping !== null) return refused("denied", `${found.entry.name} was a helper of ${found.helping}, so it is not yours to propose for deletion`)
    if (who.kind !== "tendy" || found.entry.parent !== who.tendy) return refused("denied", `${found.entry.name} may be proposed for deletion by the Tendy whose garden it grew in`)
    if (why.trim() === "") return refused("invalid", `say why ${found.entry.name} should be deleted for good: a proposal keeps its why`)
    archive.set(tendy, { ...found, entry: { ...found.entry, deletion: { by: who.tendy, why: why.trim(), at: at() } } })
    return done("proposed", tendy)
  }

  const standingOf = (id: string): TendyKept => {
    if (roster.roster().entries.some((entry) => entry.id === id)) return "here"
    return [...archive.keys()].some((ended) => ended === id) ? "ended" : "unknown"
  }

  const archivedFor = (tend: Tend): readonly ArchivedEntry[] => {
    const own = actsFor(tend.caller)
    return [...archive.values()].filter((one) => one.helping === null && one.entry.parent === own).map((one) => one.entry)
  }

  const takeRoleNow = (tend: Tend, by: TendyId, tendy: TendyId | null, role: RoleId): Answer => {
    const who = tend.caller.who
    const given = givenRoleRefusal(code, roleNow(by), role)
    if (given !== null) return given
    const asked = getTendy(roster.roster(), tendy ?? by)
    if (asked === null) return refused("gone", `${tendy} has ended or never was`)
    if (asked.id !== by && !oneLevelDown(who, asked)) return refused("denied", `${asked.name}'s role is changed by the person, by ${asked.name} itself or by the Tendy one level above it`)
    const entry = asked
    if (entry.parent === null) return refused("denied", "Home's Tendy is the Gardener and stays it")
    if (entry.helping !== null) return refused("denied", `${entry.name} is a helper of ${entry.helping} and keeps the role ${entry.helping} started it in`)
    if (role === entry.role) return done("role", role)
    const can = startable().map((one) => one.role)
    if (!roles.has(role)) return refused({ kind: "unknown", closest: closest(role, can) }, `no role is called ${role}: ${entry.name} can take ${can.join(", ")}`)
    if (!can.includes(role)) return refused("denied", `${role} cannot be worn: ${entry.name} can take ${can.join(", ")}`)
    roster.put({ ...entry, role })
    kept.roleChanges.push({ tendy: entry.id, role, by: voiceOf(who, tend.madeBy) })
    return done("role", role)
  }

  const leaveNow = (by: TendyId, outcome: string, words: string): Answer => {
    const result: TendyResult = { id: ResultId.spelled(`r-${fake.world.ids.mint()}`), outcome, words, at: at() }
    roster.put({ ...entryOf(by), result })
    return done("left", { id: result.id, outcome, at: result.at })
  }

  const proposals = new Map<TendyId, string>()

  const proposeNow = (by: TendyId, asked: string): Answer => {
    const entry = entryOf(by)
    if (entry.parent === null) return refused("denied", "Home's Tendy is named by the person alone, and proposes no name")
    const name = tidiedName(asked)
    const others = roster.roster().entries.filter((one) => one.id !== entry.id)
    const holder = tendiesNamed(name, others)[0]
    const held = holder === undefined ? null : getTendy(roster.roster(), holder)
    const refusing = nameRefusal(name, entry.name, held === null ? null : { name: held.name, ended: false })
    if (refusing !== null) return refused("invalid", refusing)
    if (name === entry.name) return done("name", name)
    proposals.set(entry.id, name)
    return done("proposed", name)
  }

  const compactNow = (by: TendyId, keep: string): Answer => {
    kept.compactions.push({ tendy: by, keep })
    return done("compactsWhenTurnEnds", by)
  }

  const standings = new Map<TendyId, Standing>()

  const standNow = (by: TendyId, said: string): Answer => {
    const line = tidiedStanding(said)
    const refusing = standingRefusal(line)
    if (refusing !== null) return refused("invalid", refusing)
    standings.set(by, { kind: "set", line, at: at() })
    return done("standing", standingShown(line))
  }

  const resultNow = (tendy: TendyId): Answer => {
    const entry = entryOf(tendy)
    return entry.result === null ? done("none", `${entry.name} has left no result`) : done("result", entry.result)
  }

  const withdrawNow = (tend: Tend, ask: AskId): Answer => {
    const raiser = openAsks.get(ask)
    if (raiser !== undefined && sameHand(raiser, tend.caller.who)) {
      openAsks.delete(ask)
      return done("withdrawn", ask)
    }
    if (raiser !== undefined) return refused("denied", `${ask} is its raiser's to withdraw`)
    if (kept.asks.some((raised) => raised.id === ask)) return refused("gone", `${ask} is already answered or withdrawn`)
    return refused({ kind: "unknown", closest: closest(ask, openAsks.keys()) }, `no ask ${ask} is open`)
  }

  const release = (held: Held): Promise<Settled> => settleTool(opening(held.caller, held.madeBy, toolkitStore(held.toolkit, held.machine), held.toolkit, held.machine), held.call, held.tool, held.input, UNWATCHED)

  const heardOver = (over: readonly Over[], gated: GatedCall, machine: MachineId): Promise<Ruled[]> =>
    hear(over, gated, (toolkit) => toolkits.get(toolkit)?.supervises?.supervisors ?? [], (one) => opening(supervisorCaller(roster.roster(), one), { kind: "caller" }, toolkitStore(one.toolkit, machine), one.toolkit, machine))

  const supervised = async (caller: Caller, madeBy: MadeBy, call: CallName, found: ToolFound, input: Json, machine: MachineId): Promise<Settled> => {
    const check = `check-${mint()}` as CheckId
    const held: Held = { check, call, tool: found.tool, toolkit: found.toolkit, input, caller, madeBy, machine }
    const subject = judgedAs(caller, madeBy)
    if (subject === null) return release(held)
    const over = supervisorsOver(roster.roster(), supervising(), subject)
    if (over.length === 0) return release(held)
    const gated: GatedCall = { check, caller, gated: { kind: "tool", call, input, onlyReads: found.tool.onlyReads }, at: at(), madeBy }
    const weighed = weigh(await heardOver(over, gated, machine))
    if (weighed.kind === "refused") {
      refusedAt(gated, weighed.reason)
      return { kind: "answered", answer: refusedBy(weighed.by, call, weighed.reason) }
    }
    return release(held)
  }

  const ownRepositories = new Map<TendyId, string>()
  const homeRepository = (): string | null => {
    const atHome = chosen.get(REPOSITORY)
    return typeof atHome === "string" && atHome !== "" ? atHome : null
  }
  const ownRepository = (garden: TendyId): string | null => (garden === HOME ? homeRepository() : (ownRepositories.get(garden) ?? null))
  const chosenOn = (machine: string): readonly string[] => [...ownRepositories].filter(([garden]) => machineOf(garden) === machine).map(([, repository]) => repository)
  const heldHere = (): readonly string[] => [...clones, ...chosenOn(HOST), ...[homeRepository()].flatMap((one) => one ?? [])]
  const heldOn = (machine: string): readonly string[] | string => (machine === HOST ? heldHere() : linkedHeld(links, machine, chosenOn(machine)))
  const chosenFor = async (garden: TendyId, repository: string): Promise<Answer> => {
    ownRepositories.set(garden, repository)
    return done("chosen", repository)
  }
  const worksIn = (garden: TendyId): Works => {
    const own = ownRepository(garden)
    if (own !== null) return { kind: "own", repository: own }
    const above = [...gardensAbove(roster.roster(), garden), HOME].map(ownRepository).find((one) => one !== null) ?? null
    return above === null ? { kind: "none" } : { kind: "above", repository: above }
  }
  const repositoryAt = (garden: TendyId): string | null => {
    const works = worksIn(garden)
    return works.kind === "none" ? null : works.repository
  }
  const repositoryChosen = (): boolean => repositoryOf({ chosen: chosen.get(REPOSITORY) ?? null, default: REPOSITORY_SETTING.default }) !== ""

  const ownJudged = async (entry: RosterEntry, gated: Gated, madeBy: MadeBy): Promise<Extract<OwnJudged, { readonly kind: "allowed" | "refused" }>> => {
    const holdsNone = programToolRefusal(code, entry, gated, repositoryChosen)
    if (holdsNone !== null) return { kind: "refused", reason: holdsNone }
    const over = supervisorsOver(roster.roster(), supervising(), entry.id)
    const call: GatedCall = { check: `check-${mint()}` as CheckId, caller: tendyCaller(entry), gated, at: at(), madeBy }
    const heard = await heardOver(over, call, entry.machine)
    if (heard.length === 0) return { kind: "refused", reason: nobodyRuled(over, entry.name) }
    const weighed = weigh(heard)
    if (weighed.kind === "refused") {
      refusedAt(call, weighed.reason)
      return { kind: "refused", reason: `${weighed.by} refused it: ${weighed.reason}` }
    }
    const still = stillHeld(code, roster.roster(), entry.id, gated, repositoryChosen)
    return still.kind === "allow" ? { kind: "allowed" } : { kind: "refused", reason: still.reason }
  }

  const own = async (tendy: TendyId, gated: Gated): Promise<GateAnswer> => {
    const entry = getTendy(roster.roster(), tendy)
    if (entry === null) return { kind: "refuse", reason: notOnRoster(tendy) }
    const judged = await ownJudged(entry, gated, { kind: "caller" })
    return judged.kind === "allowed" ? { kind: "allow" } : { kind: "refuse", reason: judged.reason }
  }

  const ownActs: OwnActs = {
    stopped: new AbortController().signal,
    entry: (tendy) => getTendy(roster.roster(), tendy),
    folder: async (entry) => entry.worktree ?? `/machines/${entry.machine}/work/${entry.id}`,
    judged: ownJudged,
  }

  const supervisorOf = (tend: Tend, to: TendyId): ToolkitId | null => {
    if (tend.caller.kind !== "supervisor") return null
    const toolkit = tend.caller.toolkit
    return supervisorsOver(roster.roster(), supervising(), to).some((one) => one.toolkit === toolkit) ? toolkit : null
  }

  const toolSources = (): SourceCatalogue => toolkitSources(toolkits.values())
  const worktrees = new Map<TendyId, { readonly remote: string; readonly branch: Branch; readonly changed: boolean; readonly head: CommitId }>()
  const parents = new Map<CommitId, CommitId | null>()
  const mains = new Map<string, CommitId>()
  const strandedOntoWords = (branch: Branch, onto: Branch, count: number): string =>
    count === 1
      ? `${branch} has 1 commit that is on no remote branch and ${onto} already exists, so the worktree stays on ${branch}, and so does the commit: push.stand a branch name no one has, and the commit comes along`
      : `${branch} has ${count} commits that are on no remote branch and ${onto} already exists, so the worktree stays on ${branch}, and so do they: push.stand a branch name no one has, and they come along`
  const pushed =new Map<string, Map<Branch, CommitId>>()
  const pushedOn = (remote: string): Map<Branch, CommitId> => {
    const on = pushed.get(remote) ?? new Map<Branch, CommitId>()
    pushed.set(remote, on)
    return on
  }
  const commitOn =(parent: CommitId | null): CommitId => {
    const commit = parseCommitId(mint().toString(16).padStart(40, "0"))
    if (typeof commit !== "string") throw new Error(`the fake garden minted ${commit.text}, which is no commit id`)
    parents.set(commit, parent)
    return commit
  }
  const lineOf = (tip: CommitId): readonly CommitId[] => {
    const parent = parents.get(tip) ?? null
    return parent === null ? [tip] : [tip, ...lineOf(parent)]
  }
  const mainTip = (remote: string): CommitId => {
    const tip = mains.get(remote) ?? commitOn(null)
    mains.set(remote, tip)
    return tip
  }
  const offers = new Map<string, Map<RefName, CommitId>>()
  const offeredOn = (remote: string): Map<RefName, CommitId> => {
    const on = offers.get(remote) ?? new Map<RefName, CommitId>()
    offers.set(remote, on)
    return on
  }
  const pins = new Map<TendyId, CommitId>()
  const reachedOn = (remote: string, commit: CommitId): boolean =>
    [mainTip(remote), ...pushedOn(remote).values(), ...offeredOn(remote).values(), ...[...worktrees.values()].filter((one) => one.remote === remote).map((one) => one.head)].some((tip) => lineOf(tip).includes(commit))
  const unheldWords = (remote: string, commit: CommitId): string => `${commit} is not a commit ${remote} holds`
  const pinRefusal = (role: RoleId, garden: TendyId, name: string, at: ReadingAt): Answer | null => {
    if (at.kind === "tip") return null
    if (code.role(role)?.worksIn.kind !== "reading") return refused("invalid", `${name} reads no checkout of its own, so there is none to put at a commit`)
    const remote = repositoryAt(garden)
    if (remote === null) return refused("invalid", `${name} was not started at ${at.commit}, as its garden has no repository`)
    return reachedOn(remote, at.commit) ? null : refused("unreachable", `${name} was not started, as its checkout of ${remote} could not be put at ${at.commit}: ${unheldWords(remote, at.commit)}`)
  }
  const worktreeName = (tendy: TendyId): string => getTendy(roster.roster(), tendy)?.name ?? tendy
  const codeHere: { now: CodeHere } = { now: { sdk: FAKE_SDK, yours: { kind: "unnamed", from: "here" } } }
  const boardOf = (tendy: TendyId): GardenBoard => boards.get(tendy) ?? startedBoard(code, entryOf(tendy).role, startsOf(entryOf(tendy), startsOver(tendy)))

  const describeOn = async (tendy: TendyId, describing: Describing): Promise<Answer> => {
    const written = describedBy(describer, keptText(gardenShows(tendy)), describing, { standingOf, kept: () => roster.roster().entries })
    if (written.described !== null) descriptions.set(tendy, written.described)
    return written.answer
  }

  const erasedBy = eraser({
    describe: describeOn,
    draws: {
      erase: async (tendy, region) => {
        const key = `${tendy}\u0000${region}`
        if (!fills.has(key)) return { kind: "refused", answer: refused("invalid", nothingDrawnWords(region)) }
        for (const held of [fills, tellers, pagesShown]) held.delete(key)
        return { kind: "erased" }
      },
    },
    boards: {
      remove: async (tendy, region) => {
        if (fills.has(`${tendy}\u0000${region}`)) return { kind: "refused", reasons: [drawnStaysWords(region)] }
        const changed = withoutRegion(boardOf(tendy), region, { sources: { ...toolSources(), ...CORE_SOURCES }, components: componentCatalogue(toolkits.values()) })
        if (changed.kind === "refused") return changed
        boards.set(tendy, changed.board)
        return { kind: "changed" }
      },
    },
    roster: () => roster.roster(),
    note: async (tendy, words) => {
      kept.notes.push({ tendy, words })
    },
  })

  const placedOn = async (tendy: TendyId, place: CardPlace): Promise<Answer> => {
    const changed = withPlace(boardOf(tendy), place, notesIn(keptText(gardenShows(tendy))))
    if (changed.kind === "refused") return refused("invalid", changed.reasons.join(" "))
    boards.set(tendy, changed.board)
    return done("placed", tendy)
  }

  const book: RoleBook = {
    role: (role) => roles.get(role) ?? null,
    roles: () => [...roles.keys()].sort(),
    input: (call): ToolJsonSchema | null => {
      const tool = toolAt(call)
      return tool === null ? null : expandToJsonSchema(tool.input)
    },
  }

  const recordedCall = (caller: Caller, call: CallName, settled: Settled): Answer => {
    if (caller.who.kind === "tendy") {
      const prior = recentCalls.get(caller.who.tendy) ?? []
      recentCalls.set(caller.who.tendy, [...prior, { call, at: at(), outcome: callOutcomeFrom(settled) }].slice(-CALLS_PER_TENDY))
    }
    return settledAnswer(settled)
  }

  const readCalls = (tend: Tend, tendy: TendyId): CallsRead => {
    const entry = getTendy(roster.roster(), tendy)
    if (entry === null || !reaches(roster.roster(), tend.caller.who, tendy)) return { kind: "refused", why: unseenCallsWords(tendy) }
    if (entry.machine !== tend.machine) return { kind: "refused", why: awayCallsWords(entry, tend.machine) }
    return { kind: "calls", calls: recentCalls.get(tendy) ?? [] }
  }

  const fetchOnly = async (remote: string, signal: AbortSignal, started: () => void): Promise<Fetching> => {
    started()
    if (!clones.has(remote)) return { kind: "uncloned" }
    const ran = await fake.world.processes.run({ program: "git", args: ["fetch", "--quiet", "--", remote], cwd: "/", env: [], stdin: new Uint8Array() }, signal)
    return ran.exit.kind === "code" && ran.exit.code === 0 ? { kind: "fetched" } : { kind: "failed", why: UNREACHED_WORDS }
  }
  const fetches = fetchesOf(fake.world.clock, fetchOnly)

  const host: Host = {
    call: async (tend, call, input) => {
      const admission = admit({ caller: tend.caller, call, input }, roster.roster(), held)
      if (admission.kind === "refused") return recordedCall(tend.caller, call, { kind: "answered", answer: { kind: "refused", refusal: admission.refusal } })
      const waiting = forkWaitRefusal(admission.admitted.caller, tend.madeBy)
      if (waiting !== null) return recordedCall(admission.admitted.caller, call, { kind: "answered", answer: waiting })
      const found = toolFor(admission.admitted.caller, call)
      if (found === null && isOpen(code, call)) return recordedCall(admission.admitted.caller, call, { kind: "answered", answer: refused("denied", unfilledWords(call)) })
      if (found === null) return recordedCall(admission.admitted.caller, call, { kind: "answered", answer: refused({ kind: "unknown", closest: closest(call, calls()) }, `no tool is called ${call}`) })
      const outcome = await supervised(admission.admitted.caller, tend.madeBy, call, found, input, tend.machine)
      madeAs(admission.admitted.caller, call, settledAnswer(outcome))
      return recordedCall(admission.admitted.caller, call, outcome)
    },
    onMachine: async (_tend, machine, call, input) => {
      if (brokeOnce("onMachine")) return BROKE
      const tool = toolAt(call)
      if (tool === null) return refused({ kind: "unknown", closest: closest(call, calls()) }, `no tool is called ${call}`)
      kept.ranOn.push({ machine, call, input })
      const on = machine as MachineId
      return runTool(opening(toolkitCaller(HOME), { kind: "caller" }, toolkitStore(toolkitOf(call), on), toolkitOf(call), on), call, tool, input)
    },
    start: async (tend, input, handing) => startFrom(tend, input, handing),
    fork: async (tend, _by, role, brief, place, name) => {
      const started = startFrom(tend, { role, parent: parentOf(tend.caller, place), name, brief, machine: null, route: null, once: null, reads: { kind: "tip" } }, null)
      if (started.kind === "done") kept.forks.push(started.done.started as TendyId)
      return started
    },
    hand: async (_tend, by, toolkit, tendy, part) => (brokeOnce("hand") ? BROKE : handNow(by, toolkit, tendy, part)),
    takeBack: async (_tend, by, toolkit, tendy, part) => (brokeOnce("takeBack") ? BROKE : takeBackNow(by, toolkit, tendy, part)),
    holds: (_tend, toolkit, tendy) => handedTo(tendy).filter((one) => one.toolkit === toolkit).map((one) => one.part),
    end: async (tend, tendy, why) => {
      if (brokeOnce("end")) return BROKE
      if (getTendy(roster.roster(), tendy) === null) return refused("gone", `${tendy} has ended already`)
      if (!mayEnd(tend, tendy)) return refused("denied", `${tendy} stands outside the caller's own garden`)
      const caller = toolkitCaller(standsIn(entryOf(tendy)))
      const on = machineOf(tendy)
      await hearEnded(endNow(tendy, why, tend.caller.who), caller, on)
      return done("ended", tendy)
    },
    rename: async (tend, tendy, name) => renameNow(tend, tendy, name),
    repositories: async (tend, by) => {
      const held = heldOn(tend.machine)
      return typeof held === "string" ? refused("unreachable", held) : doneAll(repositoriesAnswer(held, worksIn(by)))
    },
    chooseRepository: async (_tend, by, garden, repository) => {
      const why = chooserRefusal(roster.roster(), by, garden)
      if (why !== null) return refused("denied", why)
      const name = getTendy(roster.roster(), garden)?.name ?? garden
      const on = machineOf(garden)
      if (on !== HOST) return chooseThere({ works: worksIn(garden), heldOn: async (machine) => heldAnswer(heldOn(machine)), write: () => chosenFor(garden, repository) }, name, on, repository)
      const chosenAlready = choiceRefusal(name, worksIn(garden), garden === HOME)
      if (chosenAlready !== null) return refused("denied", chosenAlready)
      const unheld = heldRefusal(repository, heldHere(), HERE)
      return unheld === null ? chosenFor(garden, repository) : refused("invalid", unheld)
    },
    proposeDeletion: async (tend, tendy, why) => proposeDeletionNow(tend, tendy, why),
    archived: (tend) => archivedFor(tend),
    above: async () => ({ kind: "none" }),
    takeRole: async (tend, by, role) => takeRoleNow(tend, by, null, role),
    changeRole: async (tend, by, tendy, role) => (brokeOnce("changeRole") ? BROKE : takeRoleNow(tend, by, tendy, role)),
    leaveResult: async (_tend, by, outcome, words) => leaveNow(by, outcome, words),
    resultOf: async (_tend, tendy) => resultNow(tendy),
    proposeName: async (_tend, by, name) => proposeNow(by, name),
    stand: async (_tend, by, line) => standNow(by, line),
    compact: async (_tend, by, keep) => compactNow(by, keep),
    ask: async (tend, raising) => {
      const who = tend.caller.who
      if (who.kind !== "tendy") return refused("denied", "an ask is raised by a Tendy, as its own")
      const same = openKeyed(who.tendy, raising.key)
      if (same !== undefined) return refused("invalid", REVISE_THE_ASK(raising.key, same.id))
      if (lacksOptions(raising.questions)) return refused("invalid", NO_OPTIONS)
      const unpaged = pageless(who.tendy, raising.argument)
      if (unpaged !== null) return unpaged
      const id = `ask-${mint()}` as AskId
      openAsks.set(id, who)
      ownAsks.add(id)
      kept.asks.push({ ...raising, questions: raising.questions.map(raisedQuestion), id, from: who.tendy, askedBy: "tendy", raisedAt: at(), version: 1, changes: [], overdue: false })
      return queued("the person to answer", { kind: "asks", asks: [id] })
    },
    revise: async (tend, revision) => {
      const who = tend.caller.who
      if (who.kind !== "tendy") return refused("denied", "an ask is revised by the Tendy that raised it")
      const was = openKeyed(who.tendy, revision.key)
      if (was === undefined) return refused("invalid", NO_ASK_KEYED(revision.key))
      if (lacksOptions(revision.questions)) return refused("invalid", NO_OPTIONS)
      const unpaged = pageless(who.tendy, revision.argument)
      if (unpaged !== null) return unpaged
      kept.asks[kept.asks.indexOf(was)] = revised(was, revision, at())
      return queued("the person to answer the changed question", { kind: "asks", asks: [was.id] })
    },
    trouble: async (_tend, by, trouble) => raiseAs(by, trouble, "tendy"),
    offer: async (_tend, toolkit, by, choices) => offerNow(by, toolkit, choices),
    offered: (_tend, toolkit, by) => offeredOf(by, toolkit).map(([, held]) => held.choice),
    withdraw: async (tend, ask) => withdrawNow(tend, ask),
    close: async (tend, ask, why, answeredElsewhere) => {
      const raiser = openAsks.get(ask)
      const who = tend.caller.who
      const another = raiser !== undefined && raiser.kind === "tendy" && who.kind !== "tend" && !sameHand(raiser, who)
      if (!another) return withdrawNow(tend, ask)
      openAsks.delete(ask)
      kept.closes.push({ ask, why, answeredElsewhere })
      return done("closed", ask)
    },
    mail: async (tend, to, body) => {
      if (brokeOnce("mail")) return BROKE
      const refusing = roster.live(to)
      if (refusing !== null) return { kind: "refused", refusal: refusing }
      if (tend.caller.kind === "person" && tend.madeBy.kind === "pressed") {
        words.say(to, { line: body, answered: null, at: at(), how: { kind: "pressed", pressed: tend.madeBy.pressed } })
        return done("said", to)
      }
      const supervisor = supervisorOf(tend, to)
      const ownHelper = getTendy(roster.roster(), to)?.helping === supervisor
      if (supervisor !== null && !ownHelper) return refused("denied", unheardWords(roster.roster(), supervisor, to))
      kept.mails.push({ by: voiceOf(tend.caller.who, tend.madeBy), to, body })
      return done("mailed", to)
    },
    fyi: async (tend, to, body) => {
      if (body.trim() === "") return refused("invalid", FYI_SAYS_SOMETHING)
      const refusing = roster.live(to)
      if (refusing !== null) return { kind: "refused", refusal: refusing }
      const id = `fyi-${mint()}`
      kept.fyis.push({ id, by: voiceOf(tend.caller.who, tend.madeBy), to, body })
      return done("fyi", id)
    },
    unfyi: async (tend, to, id) => {
      const by = voiceOf(tend.caller.who, tend.madeBy)
      const found = kept.fyis.findIndex((one) => one.id === id && one.to === to && (by.kind === "person" || sameHand(one.by, by)))
      if (found === -1) return refused("invalid", FYI_NOT_WAITING)
      kept.fyis.splice(found, 1)
      return done("unfyied", id)
    },
    draw: async (tend, toolkit, region, view) => {
      const wrong = drawnRefusal(view, inputAt)
      if (wrong !== null) return refused("invalid", wrong)
      const drawer = drawerOf(tend.caller, tend.madeBy, toolkit)
      if (drawer === null) return refused("denied", DRAWN_BY_ITS_TENDY)
      const offBoard = regionRefusal(entryOf(drawer.board).name, boardOf(drawer.board), drawer.board, region, drawer.made)
      if (offBoard !== null) return refused("invalid", offBoard)
      kept.draws.push({ by: tend.caller.who, on: drawer.board, region, view, made: drawer.made })
      fills.set(`${drawer.board}\u0000${region}`, { presses: pressesOf(view), drawnBy: drawer.made })
      tellers.set(`${drawer.board}\u0000${region}`, null)
      pagesShown.set(`${drawer.board}\u0000${region}`, view.kind === "page" && view.tendy === drawer.board ? view.page : null)
      return drawnAnswer(region)
    },
    page: async (tend, toolkit, region, page, body) => {
      const wrong = pageRefusal(body, inputAt)
      if (wrong !== null) return refused("invalid", wrong)
      const drawer = tend.caller.kind === "tendy" ? drawerOf(tend.caller, tend.madeBy, toolkit) : null
      if (drawer === null) return refused("denied", DRAWN_BY_ITS_TENDY)
      const offLook = pageBodyRefusal(page, body)
      if (offLook !== null) return refused("invalid", offLook)
      const offBoard = regionRefusal(entryOf(drawer.board).name, boardOf(drawer.board), drawer.board, region, drawer.made)
      if (offBoard !== null) return refused("invalid", offBoard)
      kept.pages.push({ by: tend.caller.who, region, page, body, made: drawer.made })
      fills.set(`${drawer.board}\u0000${region}`, { presses: pagePresses(body), drawnBy: drawer.made })
      tellers.set(`${drawer.board}\u0000${region}`, body.kind === "scripted" && body.tells ? page : null)
      pagesShown.set(`${drawer.board}\u0000${region}`, page)
      return pagedAnswer(page, region)
    },
    describe: describeOn,
    described: (tendy) => gardenShows(tendy),
    erase: (tendy, card) => erasedBy(tendy, card, { kind: "tendy", tendy }),
    place: placedOn,
    propose: async (_tend, by, edit) => {
      const held = boardOf(by)
      const changed = withProposal(held, edit, { id: `proposal-${mint()}`, by: { kind: "tendy", tendy: by }, at: at() }, { sources: { ...toolSources(), ...CORE_SOURCES }, components: componentCatalogue(toolkits.values()) })
      if (changed.kind === "refused") return refused("invalid", changed.reasons.join(" "))
      boards.set(by, changed.board)
      return done("proposed", changed.board.proposals.at(-1)!.id)
    },
    comment: (tend, letter) => commentWithin(roster.roster(), tend, letter, (by) => commentAs(by, letter, `tool-${mint()}`)),
    reply: (tend, id, body) => asItsTendy(tend, COMMENTING, async (by) => {
      const found = threadFor(by, id)
      if (found.kind === "refused") return found.answer
      const wrong = replyRefusal(found.thread, body)
      if (wrong !== null) return refused("invalid", wrong)
      kept.threads[kept.threads.indexOf(found.thread)] = { ...found.thread, replies: [...found.thread.replies, { from: by, body, at: at() }] }
      const owner = found.thread.tendy
      toldOfReply(found.thread, by).forEach((tendy) => kept.mails.push({ by: { kind: "tend" }, to: tendy, body: replyWords(found.thread, body, namingOf(owner), handWords(by), tendy === owner ? "your" : `${entryOf(owner).name}'s`) }))
      return done("replied", id)
    }),
    resolve: (tend, id, resolved) => asItsTendy(tend, COMMENTING, async (by) => {
      const found = threadFor(by, id)
      if (found.kind === "refused") return found.answer
      const answer = done(resolved ? "resolved" : "reopened", id)
      if ((found.thread.resolved !== null) === resolved) return answer
      kept.threads[kept.threads.indexOf(found.thread)] = { ...found.thread, resolved: resolved ? { by, at: at() } : null }
      return answer
    }),
    board: (tend, tendy) => (reaches(roster.roster(), tend.caller.who, tendy) ? { kind: "board", regions: shownRegions(boardOf(tendy)) } : { kind: "refused", why: unseenBoardWords(tendy) }),
    sources: () => publishedSources(toolkits.values()),
    code: async () => codeHere.now,
    threads: (tend) => { const who = tend.caller.who; return kept.threads.filter((one) => who.kind === "tendy" && inThread(one, who.tendy)) },
    listen: async (tend, listener) => {
      const who = tend.caller.who
      if (who.kind !== "tendy") return refused("denied", "only a Tendy adds a listener; a toolkit or a role declares its own")
      const key = `${who.tendy}:${listener.id}`
      sources.set(key, { by: who.tendy, listener })
      since.set(`source:${key}`, ticks())
      lastLook.delete(`source:${key}`)
      looksOf.delete(`source:${key}`)
      return automationsIn(tend.caller.garden) === "on" ? doneAll({ listening: listener.id, firstLook: stampOf(now() + listener.every) }) : doneAll({ kept: listener.id, looks: AUTOMATIONS_OFF })
    },
    unlisten: async (tend, listener) => {
      const own = ownSources(tend.caller.who)
      const found = own.find((source) => source.listener.id === listener)
      if (found === undefined) return refused({ kind: "unknown", closest: closest(listener, own.map((source) => source.listener.id)) }, `no listener of yours is called ${listener}`)
      const key = `${found.by}:${listener}`
      sources.delete(key)
      since.delete(`source:${key}`)
      lastLook.delete(`source:${key}`)
      looksOf.delete(`source:${key}`)
      return done("unlistened", listener)
    },
    listeners: (tend) => ownSources(tend.caller.who).map((source) => heldOfSource(source, automationsIn(tend.caller.garden) === "on")),
    push: async (tend, by, push) => {
      const own = worktrees.get(by)
      if (own !== undefined && push.to !== branchRef(own.branch)) return refused("denied", notHeldWords(branchRef(own.branch), push.to))
      if (own !== undefined) pushedOn(own.remote).set(own.branch, own.head)
      kept.pushes.push({ by: tend.caller.who, push })
      return done("pushed", push.to)
    },
    squash: async (tend, _by, base, message) => {
      kept.squashes.push({ by: tend.caller.who, base, message })
      return done("squashed", mint().toString(16).padStart(40, "0"))
    },
    land: async (_tend, by) => {
      const own = worktrees.get(by)
      if (own === undefined) return refused("invalid", `${worktreeName(by)} has no worktree`)
      const main = mainTip(own.remote)
      if (lineOf(main).includes(own.head)) return alreadyAnswer(FAKE_MAIN, own.head)
      if (!lineOf(own.head).includes(main)) return movedAnswer(FAKE_MAIN)
      mains.set(own.remote, own.head)
      return landedAnswer(FAKE_MAIN, own.head)
    },
    fetched: (tend) => fetchedIn(worksIn(tend.caller.garden), machineOf(tend.caller.garden), HOST, fetches),
    worktree: async (tend) => {
      if (tend.caller.who.kind !== "tendy") return { kind: "none", why: `a ${tend.caller.kind} has no worktree of its own` }
      const own = worktrees.get(tend.caller.who.tendy)
      return own === undefined ? { kind: "none", why: `${worktreeName(tend.caller.who.tendy)} has no worktree` } : { kind: "worktree", remote: own.remote, branch: own.branch }
    },
    moveWorktree: async (tend, tendy, to, leaving) => {
      if (tend.caller.kind === "toolkit" && to.kind !== "off") return refused("invalid", TOOLKIT_MOVES_OFF)
      if (tend.caller.kind !== "toolkit" && tend.caller.who.kind !== "tendy") return refused("invalid", `a ${tend.caller.kind} has no worktree of its own; only a Tendy moves its worktree, or the worktree of a Tendy one level below it`)
      const me = tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : null
      if (me !== null && tendy !== me && getTendy(roster.roster(), tendy)?.parent !== me) return refused("denied", `${worktreeName(tendy)} is not you nor a Tendy one level below you: a worktree is moved by its own Tendy or the Tendy one level above it`)
      const target = to.kind === "branch" || to.kind === "make" ? to.branch : (tendy as string as Branch)
      const own = worktrees.get(tendy)
      if (own === undefined) return to.kind === "branch" || to.kind === "make" ? refused("invalid", `${worktreeName(tendy)} has no worktree`) : done("on", target)
      if (to.kind === "off" && own.branch !== to.branch) return done("on", own.branch)
      if (own.changed) return refused("invalid", `${worktreeName(tendy)}'s worktree has changes that are not committed, so it stays on ${own.branch}: commit them or drop them first`)
      if (target === FAKE_MAIN) return refused("denied", `${target} is the default branch of ${own.remote}, and a worktree is never moved onto it`)
      const holder = [...worktrees.entries()].find(([other, one]) => other !== tendy && one.remote === own.remote && one.branch === target)
      if (holder !== undefined) return refused("denied", `${target} is checked out in ${worktreeName(holder[0])}'s worktree, and a branch is checked out in one worktree at a time`)
      const remoteLines = [mainTip(own.remote), ...pushedOn(own.remote).values()].flatMap(lineOf)
      const left = lineOf(own.head).filter((commit) => !remoteLines.includes(commit)).length
      if (to.kind === "make" && pushedOn(own.remote).has(target) && left > 0) return refused("denied", strandedOntoWords(own.branch, target, left))
      worktrees.set(tendy, { ...own, branch: target })
      kept.moves.push({ by: tend.caller.who, tendy, to: target, leaving })
      return done("on", target)
    },
    moveReading: async (tend, tendy, at) => {
      if (tend.caller.who.kind !== "tendy") return refused("invalid", pinnedByWords(tend.caller.kind))
      const moved = getTendy(roster.roster(), tendy)
      if (tendy !== tend.caller.who.tendy && moved?.parent !== tend.caller.who.tendy) return refused("denied", notPinnedWords(moved?.name ?? tendy))
      if (moved === null || moved.worktree === null) return refused("invalid", `${worktreeName(tendy)} reads no checkout of its own, so there is none to put at a commit`)
      const remote = repositoryAt(tendy)
      if (remote === null) return refused("invalid", `${moved.name}'s garden has no repository, so there is no checkout to put at a commit`)
      if (at.kind === "tip") {
        pins.delete(tendy)
        return done("at", mainTip(remote))
      }
      if (!reachedOn(remote, at.commit)) return refused("unreachable", `${moved.name}'s checkout of ${remote} stays where it was: ${unheldWords(remote, at.commit)}`)
      pins.set(tendy, at.commit)
      return done("at", at.commit)
    },
    give: async (tend, _by, path, label) => {
      const bytes = await tend.world.files.size(path)
      if (bytes === null) return refused("invalid", `No file at ${path}: check the path, then give it again.`)
      kept.gives.push({ by: tend.caller.who, path, label })
      return doneAll({ id: `g-${mint()}`, name: path.slice(path.lastIndexOf("/") + 1), bytes })
    },
    run: (tend, by, line) => ownCommand(ownActs, tend, by, line),
    fetch: (tend, by, url) => ownFetch(ownActs, tend, by, url),
    step: (_tend, _name, work) => work(),
    setting: (tend, setting) => {
      const declared = settings.get(setting)
      if (declared === undefined) return null
      if (setting === REPOSITORY) return { chosen: repositoryAt(tend.caller.garden), default: declared.default }
      const own = chosen.get(setting) ?? null
      if (own === null || declared.control.kind !== "list" || !Array.isArray(own) || !Array.isArray(declared.default)) return { chosen: own, default: declared.default }
      return { chosen: [...own, ...declared.default], default: declared.default }
    },
    items: (_tend, setting) => {
      const declared = settings.get(setting)
      if (declared === undefined) throw new Error(`nothing declares the setting ${setting}`)
      const kept = keptAs(declared.older, chosen.get(setting) ?? [])
      const fallen = kept.kind === "replaces" ? [] : keptAs(declared.older, declared.default).items
      const items = (values: readonly Json[], from: ListItem["from"]): readonly ListItem[] => values.map((value) => ({ value, from }))
      return [...items(kept.items, { kind: "chosen", at: HOME }), ...items(fallen, { kind: "default" })]
    },
    roster: (tend) => seenBy(waitingIn(roster.roster()), tend.caller.who),
    startable: () => startable(),
    opensRole: (tend) => {
      const own = tend.caller.kind === "tendy" ? roles.get(tend.caller.role) : undefined
      return own !== undefined && own.programTools !== "none" && own.skills.some(isOpening)
    },
    covered: (tend) => coveredFor(roster.roster(), tend.caller),
    told: (tendy) => words.told(tendy),
    refused: (tend) => {
      const seen = new Set(seenBy(roster.roster(), tend.caller.who).entries.map((entry) => entry.id))
      return refusals.filter((one) => seen.has(one.tendy))
    },
    supervises: (toolkit) => (toolkits.get(toolkit)?.supervises ?? null) !== null,
    calls: readCalls,
    troubles: () => [...troubles],
    openAsks: () => kept.asks.filter((one) => openAsks.has(one.id)),
  }

  const heldPages = (tendy: TendyId): HeldPage[] => {
    const latest = new Map(kept.pages.filter((one) => one.by.kind === "tendy" && one.by.tendy === tendy).map((one) => [one.page, one.body.kind] as const))
    return [...latest].map(([page, kind]) => ({ page, kind }))
  }

  type Found = { readonly kind: "thread"; readonly thread: Thread } | { readonly kind: "refused"; readonly answer: Answer }

  const threadFor = (by: Hand, id: ThreadId): Found => {
    const thread = kept.threads.find((one) => one.id === id)
    if (thread === undefined) return { kind: "refused", answer: refused({ kind: "unknown", closest: closest(id, kept.threads.map((one) => one.id)) }, `no comment thread ${id} is kept`) }
    const own = by.kind === "person" || (by.kind === "tendy" && inThread(thread, by.tendy))
    return own ? { kind: "thread", thread } : { kind: "refused", answer: refused("denied", othersThreadWords(thread, entryOf(thread.tendy).name)) }
  }

  const regionName = (tendy: TendyId, page: PageId): string => {
    const regions = boardOf(tendy).template.regions
    return regionNameOf(regions, regions.filter((one) => pagesShown.get(`${tendy}\u0000${one.id}`) === page).map((one) => one.id), page)
  }

  const askedHere = (ask: AskId): AskKept | null => {
    const raised = kept.asks.find((one) => one.id === ask)
    return raised === undefined ? null : askKeptOf(raised, openAsks.has(ask))
  }

  const handWords = (by: Hand): string => letterFromWords(by, { person: "The person", tendy: (tendy) => entryOf(tendy).name })

  const namingOf = (tendy: TendyId): CardNaming => ({ page: (page) => regionName(tendy, page), region: (region) => titleOf(shownRegions(boardOf(tendy)), region), ask: askedHere })

  const commentAs = async (by: Hand, letter: Letter, key: string): Promise<Answer> => {
    const sent = `${letter.to}\u0000${key}`
    const first = sends.get(sent)
    if (first !== undefined) return first
    const refusing = roster.live(letter.to)
    if (refusing !== null) return { kind: "refused", refusal: refusing }
    const wrong = letterRefusal(letter, { pages: heldPages(letter.to), regions: shownRegions(boardOf(letter.to)).map((one) => RegionId.spelled(one.id)), asks: letter.comments.flatMap((one) => (one.about.kind === "ask" && askedHere(one.about.ask)?.from === letter.to ? [one.about.ask] : [])) }, entryOf(letter.to).name, kept.threads.filter((one) => one.tendy === letter.to).length)
    if (wrong !== null) return refused("invalid", wrong)
    const minted = letter.comments.map((one): Thread => ({ id: ThreadId.spelled(`th-${mint()}`), tendy: letter.to, from: by, about: one.about, body: one.body, at: at(), replies: [], resolved: null }))
    kept.threads.push(...minted)
    kept.mails.push({ by: { kind: "tend" }, to: letter.to, body: letterWords(minted, namingOf(letter.to), handWords(by)) })
    const answer = done("sent", minted.length)
    sends.set(sent, answer)
    return answer
  }

  const tendOf = (tendy: TendyId): Tend => {
    const entry = entryOf(tendy)
    return openTend(opening(tendyCaller(entry), { kind: "caller" }, tendyStore(entry.id), null, entry.machine)).tend
  }

  const press = (garden: TendyId): Tend => {
    entryOf(garden)
    return openTend(opening(personCaller(garden), { kind: "caller" }, memStore(NEVER_BROKEN), null, machineOf(garden))).tend
  }

  const drawnIn = (tendy: TendyId, region: RegionId): Drawing => fills.get(`${tendy}\u0000${region}`) ?? null

  const everyOf = (name: string): readonly number[] => [...toolkits.values()].flatMap((toolkit) => toolkit.publishes.filter((one) => sourceName(toolkit.id, one.name) === name).map((one) => one.every))

  const heldFor = (garden: TendyId, source: SourceBinding): HeldRead | null => readings.get(`read:${garden}:${sourceKey(source)}`) ?? everyone.get(source.name) ?? null

  const shownOf = (tendy: TendyId): BoardShown =>
    boardShownOf(boardOf(tendy), { sources: { ...toolSources(), ...CORE_SOURCES }, components: componentCatalogue(toolkits.values()) }, (sources) =>
      sources.flatMap((source): readonly Reading[] => {
        const held = heldFor(tendy, source)
        return held === null ? [] : everyOf(source.name).map((every) => ({ source, every, read: held.read }))
      }),
    )

  const pressOn = async (tendy: TendyId, sent: Sent): Promise<Answer> => {
    const entry = entryOf(tendy)
    const held = heldPress(entry.name, regionPresses(shownOf(tendy), sent.region, drawnIn(tendy, sent.region)), sent, inputAt)
    if (held.kind === "refused") return held.answer
    const pressed: Pressed = { label: held.press.label, tool: held.press.tool, input: held.input, region: sent.region, drawnBy: held.drawnBy, at: at() }
    const answer = await openTend(opening(personCaller(tendy), { kind: "pressed", pressed }, memStore(NEVER_BROKEN), null, entry.machine)).tend.call(held.press.tool, held.input)
    const made: PressKept = { pressed, ended: pressEndedOf(answer) }
    kept.presses.push({ garden: tendy, kept: made })
    words.press(tendy, made)
    return answer
  }

  const describedOf = (tendy: TendyId): Described => descriptions.get(tendy) ?? NOT_DESCRIBED

  const gardenShows = (tendy: TendyId): Described => {
    const kept = describedOf(tendy)
    if (kept.kind === "described") return kept
    const entry = entryOf(tendy)
    const template = templateOf(code, startedFrom(code, entry.role, startsOf(entry, startsOver(tendy))))
    return template === null ? NOT_DESCRIBED : { kind: "described", text: template, kit: describer.kit }
  }

  const pressDescribed = async ({ tendy, ...pressing }: GardenPress): Promise<Answer> => {
    const found = pressFoundIn(describer, entryOf(tendy).name, gardenShows(tendy), pressing)
    if (found.kind === "refused") return found.answer
    kept.mails.push({ by: { kind: "tend" }, to: tendy, body: found.words })
    return done("told", tendy)
  }

  const tellOn = async (tendy: TendyId, region: RegionId, words: string): Promise<Answer> => {
    const entry = entryOf(tendy)
    const page = tellers.get(`${tendy}\u0000${region}`) ?? null
    if (page === null) return refused("denied", `${region} on ${entry.name}'s board holds no page drawn to send it words, so nothing was sent`)
    const over = pageToldRefusal(words)
    if (over !== null) return refused("invalid", over)
    if (toldAt.get(`${tendy}\u0000${region}`) === entry.turns) return refused("denied", tellWaitsWords(entry.name, region))
    toldAt.set(`${tendy}\u0000${region}`, entry.turns)
    kept.mails.push({ by: { kind: "tend" }, to: tendy, body: words })
    return done("mailed", tendy)
  }

  const listenerUnit = (key: string, from: number, listener: Listener, on: Opening): Unit => ({
    kind: "listener",
    key,
    since: from,
    every: listener.every,
    listener: listener.id,
    opening: on,
    when: (tend) => listener.when(tend),
    then: (tend, seen) => listener.then(tend, seen),
  })

  const isolated = async (source: string, tend: Tend, args: readonly Json[]): Promise<Json> => {
    const ran = await isolate.run(source, tend, args, TOOL_DEADLINE_MS)
    if (ran.kind === "refused") throw new Error(ran.refusal.why)
    return ran.value
  }

  const sourceUnit = (key: string, source: Listened): Unit | null => {
    const entry = getTendy(roster.roster(), source.by)
    if (entry === null) return null
    const { id, every, when, then } = source.listener
    const on = opening(tendyCaller(entry), { kind: "written", listener: id }, tendyStore(entry.id), null, entry.machine)
    return {
      kind: "listener",
      key: `source:${key}`,
      since: since.get(`source:${key}`) ?? now(),
      every,
      listener: id,
      opening: on,
      when: (tend) => isolated(when, tend, []),
      then: async (tend, seen) => {
        await isolated(then, tend, [seen as Json])
        return { kind: "settled" }
      },
    }
  }

  const units = (): Unit[] => {
    const entries = roster.roster().entries
    const ofToolkits = [...toolkits.values()].flatMap((toolkit) =>
      toolkit.publishes.filter((one) => one.readsFor.kind === "everyone").map(
        (one): Unit => ({
          kind: "publish",
          key: `publish:${toolkit.id}:${one.name}`,
          since: FAKE_START,
          every: one.every,
          name: sourceName(toolkit.id, one.name),
          opening: opening(toolkitCaller(HOME), { kind: "caller" }, toolkitStore(toolkit.id, machineOf(HOME)), toolkit.id, machineOf(HOME)),
          read: (tend) => one.read(tend, {}),
        }),
      ),
    )
    const catalogue = { sources: { ...toolSources(), ...CORE_SOURCES }, components: componentCatalogue(toolkits.values()) }
    const ofReadings = entries.flatMap((entry) =>
      readsOf(boardOf(entry.id), catalogue).flatMap((source) =>
        [...toolkits.values()].flatMap((toolkit) =>
          toolkit.publishes
            .filter((one) => one.readsFor.kind === "garden" && sourceName(toolkit.id, one.name) === source.name)
            .map(
              (one): Unit => ({
                kind: "reading",
                key: `read:${entry.id}:${sourceKey(source)}`,
                since: FAKE_START,
                every: one.every,
                name: source.name,
                opening: opening(toolkitCaller(entry.id), { kind: "caller" }, toolkitStore(toolkit.id, entry.machine), toolkit.id, entry.machine),
                read: (tend) => one.read(tend, source.params),
              }),
            ),
        ),
      ),
    )
    const ofWearers = entries.flatMap((entry) =>
      (roles.get(entry.role)?.listens ?? []).map((listener) =>
        listenerUnit(`role:${entry.id}:${listener.id}`, since.get(`tendy:${entry.id}`) ?? FAKE_START, listener, opening(tendyCaller(entry), { kind: "listener", listener: listener.id }, tendyStore(entry.id), null, entry.machine)),
      ),
    )
    const ofPicked = entries.flatMap((entry) =>
      held.holds(entry).listens.map((one) =>
        listenerUnit(`tool:${entry.id}:${one.toolkit}:${one.listener.id}`, since.get(`tendy:${entry.id}`) ?? FAKE_START, listenerOfHeld(one, (by) => handedHand(by, entry.id)), opening(tendyCaller(entry), { kind: "listener", listener: one.listener.id }, toolkitStore(one.toolkit, entry.machine), one.toolkit, entry.machine)),
      ),
    )
    const ofSources = [...sources].flatMap(([key, source]) => {
      const unit = sourceUnit(key, source)
      return unit === null ? [] : [unit]
    })
    return [...ofToolkits, ...ofReadings, ...ofWearers, ...ofPicked, ...ofSources]
  }

  const heldOf = (unit: Unit): HeldRead | null => {
    if (unit.kind === "publish") return everyone.get(unit.name) ?? null
    if (unit.kind === "reading") return readings.get(unit.key) ?? null
    return null
  }

  const dueAt = (unit: Unit): number => {
    const last = lastLook.get(unit.key) ?? unit.since
    if (unit.kind === "listener") return last + unit.every
    return nextReadAt(heldOf(unit), unit.every, last)
  }

  const againFor = async (garden: TendyId, source: string, params: Params): Promise<AgainAnswer> => {
    await showing()
    const binding = { name: source, params }
    const catalogue = { sources: { ...toolSources(), ...CORE_SOURCES }, components: componentCatalogue(toolkits.values()) }
    const shown = readsOf(boardOf(garden), catalogue).some((one) => sourceKey(one) === sourceKey(binding))
    const unit = units().find((one) => (one.kind === "reading" && one.key === `read:${garden}:${sourceKey(binding)}`) || (one.kind === "publish" && one.name === source))
    if (!shown || unit === undefined) return notShownWords(binding, entryOf(garden).name)
    const may = mayReadAgain(heldOf(unit), now())
    if (may.kind !== "read") return may
    lastLook.set(unit.key, ticks())
    await lookAt(unit)
    return may
  }

  const lookAt = async (unit: Unit): Promise<Looked | null> => {
    if (unit.kind === "publish") {
      const outcome = await readSource(fake.clock, unit.opening, unit.read)
      everyone.set(unit.name, heldAfter(everyone.get(unit.name) ?? null, outcome, now()))
      return null
    }
    if (unit.kind === "reading") {
      const showing = showings.get(unit.key)
      if (showing === undefined || inFlight.has(showing)) return null
      const landing = readSource(fake.clock, unit.opening, unit.read).then((outcome) => {
        inFlight.delete(showing)
        if (showings.get(unit.key) === showing) readings.set(unit.key, heldAfter(readings.get(unit.key) ?? null, outcome, now()))
      })
      inFlight.set(showing, landing)
      await settledSoon(landing)
      return null
    }
    const by = unit.opening.caller.who
    if (running.has(unit.key) || automationsIn(unit.opening.caller.garden) !== "on") return { listener: unit.listener, for: by, seen: "skipped" }
    const look = await runWhen(unit.opening, unit.when)
    const lookedAt = at()
    if (look.kind === "nothing") {
      looking(unit.key, { answered: "nothing", at: lookedAt })
      return { listener: unit.listener, for: by, seen: "nothing" }
    }
    if (look.kind === "crashed") {
      looking(unit.key, { answered: "threw", at: lookedAt, error: `crashed while it looked: ${look.words}` })
      acts.push({ listener: unit.listener, for: by, outcome: { kind: "crashed", words: look.words } })
      return { listener: unit.listener, for: by, seen: "crashed" }
    }
    looking(unit.key, { answered: "fired", at: lookedAt, thenRan: lookedAt })
    const acting = runThen(unit.opening, (tend) => unit.then(tend, look.seen)).then((outcome) => {
      lookEnded(unit.key, outcome)
      acts.push({ listener: unit.listener, for: by, outcome })
      running.delete(unit.key)
    })
    running.set(unit.key, acting)
    await settledSoon(acting)
    return { listener: unit.listener, for: by, seen: "acting" }
  }

  const showing = async (): Promise<void> => {
    const reads = new Map(units().flatMap((unit) => (unit.kind === "reading" ? [[unit.key, unit] as const] : [])))
    const unshown = [...showings.keys()].filter((key) => !reads.has(key))
    unshown.forEach((key) => {
      showings.delete(key)
      readings.delete(key)
      lastLook.delete(key)
    })
    const fresh = [...reads.values()].filter((unit) => !showings.has(unit.key))
    fresh.forEach((unit) => {
      showings.set(unit.key, {})
      lastLook.set(unit.key, ticks())
    })
    await Promise.all(fresh.map(lookAt))
  }

  const settle = async (): Promise<void> => {
    await showing()
    await Promise.all([...inFlight.values()].map(settledSoon))
  }

  const advance = async (ms: number): Promise<readonly Looked[]> => {
    const target = ticks() + ms
    const looked: Looked[] = []
    await showing()
    let due = units().filter((unit) => dueAt(unit) <= target)
    while (due.length > 0) {
      const next = Math.min(...due.map(dueAt))
      fake.clock.advance(next - ticks())
      for (const unit of due.filter((one) => dueAt(one) === next)) {
        lastLook.set(unit.key, next)
        const seen = await lookAt(unit)
        if (seen !== null) looked.push(seen)
      }
      await showing()
      due = units().filter((unit) => dueAt(unit) <= target)
    }
    fake.clock.advance(target - ticks())
    await settle()
    return looked
  }

  const acted = async (): Promise<readonly Acted[]> => {
    while (running.size > 0) await Promise.all(running.values())
    return structuredClone(acts)
  }

  const ownLabels = (ask: AskId): readonly string[] => {
    const questions = kept.asks.find((raised) => raised.id === ask)?.questions ?? []
    return questions.length === 1 ? questions[0]!.options.map((one) => one.label) : []
  }

  const answer = async (ask: AskId, label: string): Promise<Answer> => {
    if (!openAsks.has(ask)) return refused({ kind: "unknown", closest: closest(ask, openAsks.keys()) }, `no ask ${ask} is open`)
    const labels = ownLabels(ask)
    if (!labels.includes(label)) return refused("invalid", `${ask} offers ${labels.join(", ")}, not ${label}`)
    const acted = await offerAnswered(ask, label)
    if (acted !== null && acted.kind === "refused") return acted
    openAsks.delete(ask)
    const raised = kept.asks.find((one) => one.id === ask)
    if (raised !== undefined) words.say(raised.from, { line: label, answered: null, at: at(), how: { kind: "answered", ask, context: raised.context, question: raised.questions[0]!.question, options: raised.questions[0]!.options.map((one) => ({ label: one.label, consequence: one.consequence })), picked: [label], words: "", page: raised.argument.kind === "page" ? { kind: "unkept", region: raised.argument.region } : { kind: "none" } } })
    return done("answered", ask)
  }

  const clones = new Set<string>()
  const links = new Map<string, Linked>()
  const choose = (setting: string, value: Json): void => {
    const declared = settings.get(setting as SettingId)
    if (declared === undefined) throw new Error(`nothing declares the setting ${setting}`)
    if (value === null) {
      chosen.delete(setting as SettingId)
      return
    }
    const unwritable = keptAs(declared.older, value).kind === "replaces" ? null : kindRefusal(declared.control, value)
    if (unwritable !== null) throw new Error(`the setting ${setting} is edited with a ${declared.control.kind} field, which cannot write ${JSON.stringify(value)}: ${unwritable}`)
    chosen.set(setting as SettingId, value)
  }

  return {
    home: HOME,
    clock: fake.clock,
    world: fake,
    roster,
    words,
    isolate,
    wear: (role) => {
      const worn = roleOf(role)
      if (worn.id === GARDENER) throw new Error("exactly one Tendy is the Gardener, and the garden planted it")
      return tendOf(plant(worn.id, HOME, null, null, null))
    },
    worktree: (tendy, remote) => {
      worktrees.set(tendy, { remote, branch: tendy as string as Branch, changed: false, head: mainTip(remote) })
    },
    commitIn: (tendy) => {
      const own = worktrees.get(tendy)
      if (own === undefined) throw new Error(`${tendy} has no worktree to commit in`)
      const head = commitOn(own.head)
      worktrees.set(tendy, { ...own, head, changed: false })
      return head
    },
    moveMain: (remote) => {
      const tip = commitOn(mainTip(remote))
      mains.set(remote, tip)
      return tip
    },
    mainOf: (remote) => mains.get(remote) ?? null,
    offer: (remote) => {
      const on = offeredOn(remote)
      const commit = commitOn(mainTip(remote))
      const ref = `refs/pull/${on.size + 1}/head` as RefName
      on.set(ref, commit)
      return { commit, ref }
    },
    standsAt: (tendy) => {
      const remote = getTendy(roster.roster(), tendy)?.worktree === null ? null : repositoryAt(tendy)
      return remote === null ? null : (pins.get(tendy) ?? mainTip(remote))
    },
    worktreeChanged: (tendy) => {
      const own = worktrees.get(tendy)
      if (own === undefined) throw new Error(`${tendy} has no worktree to change`)
      worktrees.set(tendy, { ...own, changed: true })
    },
    tendOf,
    own,
    press,
    pressOn,
    tellOn,
    described: gardenShows,
    pressDescribed,
    board: boardOf,
    filled: (tendy) => [...fills.keys()].flatMap((key) => (key.startsWith(`${tendy}\u0000`) ? [RegionId.spelled(key.slice(tendy.length + 1))] : [])),
    erase: (tendy, card) => erasedBy(tendy, card, { kind: "person" }),
    place: placedOn,
    folder: (yours) => {
      codeHere.now = { ...codeHere.now, yours }
    },
    lock: (tendy) => {
      const changed = locked(boardOf(tendy), { sources: { ...toolSources(), ...CORE_SOURCES }, components: componentCatalogue(toolkits.values()) })
      if (changed.kind === "refused") return refused("invalid", changed.reasons.join(" "))
      boards.set(tendy, changed.board)
      return done("locked", tendy)
    },
    drop: (tendy, proposal) => {
      const changed = withoutProposal(boardOf(tendy), proposal, { kind: "person" })
      if (changed.kind === "refused") return refused("invalid", changed.reasons.join(" "))
      boards.set(tendy, changed.board)
      return done("dropped", proposal)
    },
    proposedName: (tendy) => proposals.get(tendy) ?? null,
    standing: (tendy) => standings.get(tendy) ?? NO_STANDING,
    advance,
    settle,
    acted,
    answer,
    comment: (letter: Letter, key: string) => commentAs({ kind: "person" }, letter, key),
    published: (name) => {
      const held = everyone.get(name)?.read ?? null
      return held === null || held.kind === "failed" ? null : held.value
    },
    reading: (garden, source, params) => {
      const key = `read:${garden}:${sourceKey({ name: source, params })}`
      if (units().some((unit) => unit.key === key)) return readings.get(key)?.read ?? null
      return everyone.get(source)?.read ?? null
    },
    again: againFor,
    sources: toolSources,
    choose,
    clone: (remote) => void clones.add(remote),
    link: (machine, linked) => void links.set(machine, linked),
    automate: (garden, automations) => {
      automated.set(garden, automations)
    },
    write: (field, value) => {
      const declared = settings.get(field.id)
      if (declared === undefined) throw new Error(`nothing declares the setting ${field.id}`)
      const unwritable = kindRefusal(field.control, value)
      if (unwritable !== null) throw new Error(`the field on ${field.id} at ${JSON.stringify(field.path)} is a ${field.control.kind} field, which cannot write ${JSON.stringify(value)}: ${unwritable}`)
      const written = writeAt(chosen.get(field.id) ?? declared.default, field.path, value)
      if (written === null) throw new Error(`the setting ${field.id} holds no place ${JSON.stringify(field.path)}`)
      const refusal = declared.refuses(written)
      if (refusal !== null) throw new Error(cannotTake(field.id, declared, refusal))
      choose(field.id, written)
    },
    leave: async (tendy, by) => {
      const left = getTendy(roster.roster(), tendy)
      if (left === null) return
      const helpers = helpersEnded(tendy, `${left.name}, which it stands under, ended`)
      archiveNow(tendy, "it left", by)
      roster.remove(tendy)
      forget(tendy)
      await hearEnded([...helpers, { tendy, by }], toolkitCaller(standsIn(left)), left.machine)
    },
    endTurn: (tendy) => {
      const entry = entryOf(tendy)
      roster.put({ ...entry, turns: entry.turns + 1, state: { kind: "idle" } })
      forksBegun(tendy)
      turnOwed(entry)
    },
    restart: () => {
      refusals.length = 0
      running.clear()
      made.clear()
    },
    built: (from) => {
      daemonBuilt.from = from
    },
    breakOnce: (what, after) => {
      if (typeof what !== "string" && !toolkits.has(what.keep as ToolkitId)) throw new Error(`the garden holds no toolkit ${what.keep} whose store could break`)
      broken.set(breakKey(what), after)
    },
    swap: (declaration) => {
      if (declaration.kind === "toolkit") {
        if (!toolkits.has(declaration.toolkit.id)) throw new Error(`the garden holds no toolkit ${declaration.toolkit.id} to swap`)
        toolkits.set(declaration.toolkit.id, declaration.toolkit)
      }
      if (declaration.kind === "role") {
        if (!roles.has(declaration.role.id)) throw new Error(`the garden holds no role ${declaration.role.id} to swap`)
        roles.set(declaration.role.id, declaration.role)
      }
      settings = declaredSettings()
    },
    unload: (role) => {
      if (!roles.delete(role as RoleId)) throw new Error(`the garden holds no role ${role} to unload`)
      settings = declaredSettings()
    },
    record: () => structuredClone(kept),
    trouble: (group) => {
      troubles.push(group)
    },
    keys: async (toolkit) => [...new Set((await Promise.all([...stores].filter(([scope]) => scope.startsWith("tool:") && scope.endsWith(`:${toolkit}`)).map(([, store]) => store.keys()))).flat())].sort(),
    ...book,
    holds: held.holds,
    starting: held.starting,
    everyRoleReads: held.everyRoleReads,
    carry: carryNow,
    startFrom: startFromNow,
  }
}

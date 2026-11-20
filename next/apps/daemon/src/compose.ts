import { ABOUT_NOTHING, AUTOMATIONS_CHOICES, closest, NEW_MCP_PROXY_SERVER, pinnedToolsOf, mcpProxyServersIn, mcpProxyServersRefusal, type McpProxyServer, done as doneOf, CORE_SOURCES, type Automations, type GardenAutomations, type ArchivedLine, type Answering, type AskId, type KeptName, type ThreadId, markOf, type At, type BuildId, type DaemonReport, SettingId, writeAt, type Answer, type Done, type GateAnswer, type Hand, type InputOf, type AnswerOf, type ProcedureName, type ProgramName, type Json, type LadderName, type Pickable, type PickAccount, type ProgramCall, type Download, type Refusal, type RoleId, type TendyId, type TendyLine, type TendyStart } from "../../../packages/protocol/src/index"
import { programOf, programsFound, type Adapters } from "../../../packages/programs/src/adapters"
import { chosenEntry, entriesIn, programsRefusal, type ProgramEntry } from "../../../packages/programs/src/entries"
import { parseRemote, type Repo } from "../../../packages/repo/src/index"
import { admission } from "../../../packages/tend/src/admission"
import { done, queued, refusal as refusalWith, refused, type Refusing } from "../../../packages/tend/src/answers"
import { refusesNothing, type SettingDecl } from "../../../packages/tend/src/declare"
import { getTendy, standsIn, type Gated, type Roster, type RosterEntry } from "../../../packages/tend/src/ports"
import type { SettingValue } from "../../../packages/tend/src/tend"
import { appCredential, installedTendFolders, installUnder } from "../../../packages/world/src/install"
import type { Data, Tendy } from "../../../packages/view/src/index"
import type { MachineId, World } from "../../../packages/world/src/index"
import { HIDDEN_ANSWER, hiddenAnswer, openAsks, SAID_INSTEAD, type Asks } from "./asks/index"
import { openPaletteRuns } from "./palette/index"
import { reviveCut } from "./boot/revive"
import { catalogs, type Catalogs } from "./catalogs/index"
import { answerOf, boards, catalogueOf, starterOf, type Place } from "./boards/index"
import { comments } from "./comments/index"
import type { Diagnostics, Stamp } from "./diagnostics/index"
import { draws } from "./draws/index"
import { isolate, type IsolateCommand } from "./isolate/index"
import { listeners, type Listeners } from "./listeners/index"
import { reachedAgain, type Link, type ListedAt, type Served } from "./link/index"
import { loadCode, type Build } from "./loader/index"
import { appliedOn } from "./machines/applied"
import { callerOf, farServed, onceStarted, serveFar, ticksOf, type Procedure } from "./machines/far"
import { endedRefusal } from "./machines/forwarded"
import { joined } from "./machines/joined"
import { FAR_LISTED, listingOf, listings, type FarTendy, type KeptByTendy, type Relayed } from "./machines/listings"
import { askedAgain, forPeers, route, type Host, type RouteOptions } from "./machines/route"
import { heardKept } from "./machines/heard"
import { handedCredential, machineOf, machinesHere, type ThisMachine } from "./machines/here"
import { LINKED_SETTING, MACHINES_LINKED } from "./machines/linked"
import { FAR_BUILD } from "./machines/linking"
import { FAR_LIVE, farLive, liveFollow } from "./machines/live"
import type { LiveNext } from "./turns/live"
import { sshHostsOf } from "./machines/ssh-hosts"
import { openHere } from "./machines/take-over"
import { openWaits } from "./machines/waiting"
import { mail, type Waited } from "./mail/index"
import { ANYTHING, laddersIn, laddersRefusal, models, unlistedRefusal, type Ladder, type ModelsOptions, type Usable } from "./models/index"
import { accounts } from "./models/accounts"
import { recents } from "./models/recents"
import { toolsPicked, type Listed, type Registry } from "./registry/index"
import { runs, type Helper } from "./runs/index"
import type { Safety } from "./gate/index"
import { runtime as callRuntime, type Runtime } from "./runtime/index"
import { roleBookOf, rosterLookup } from "./runtime/ports"
import type { DaemonRuntime } from "./scope/daemon-runtime"
import { ownTask, type Report } from "./scope/task"
import { doorOf, handOf, procedure, reading, serve, type Caller, type Handler, type Read as Answered, type ReadError } from "./serve/index"
import { pulse } from "./serve/pulse"
import { declarationsOf, settingsOn, type Declarations, type Scope, type SecretStore } from "./settings/index"
import { fetchOver, MCP_PROXY_REDIRECT_URL, mcpProxy, mcpProxyAnswer, mcpProxyListed, mcpProxyNamesFor, targetedInput, type Proxying } from "./mcp-proxy/index"
import { holderLine, holderWords, type Holder } from "./state/holder"
import { keptWords, openBuildWriter } from "./state/index"
import { templates } from "./templates/index"
import { homeRunsWords, openTendies } from "./tendies/index"
import { releaseMinutes, RELEASE_CHOICES, releasing, NEVER_RELEASED } from "./tendies/release"
import { routing, type Routing } from "./tendies/routing"
import { conversations } from "./turns/index"
import { fenced, holdDoor, updates } from "./update/index"
import { attached, sweepEvery as sweepFilesEvery } from "./attached/index"
import { downloads, localSource, whenEnded, remoteSource, type Asking, type Changed } from "./downloads/index"
import { gives } from "./gives/index"
import { worktreeActs } from "./worktrees/acts"
import { sweepEvery, worktrees } from "./worktrees/index"
import { terminals, type Launch, type Read as TerminalReading } from "./terminals/index"

export type Composition = {
  readonly world: World
  readonly runtime: DaemonRuntime
  readonly adapters: Adapters
  readonly helper: Helper
  readonly isolate: IsolateCommand
  readonly build: Build
  readonly report: Report
  readonly repo: Repo
  readonly worktrees: string
  readonly holder: Holder
  readonly machine: ThisMachine
  readonly under: string
  readonly code: string
  readonly home: string
  readonly models: ModelSettings
  readonly secrets: SecretStore
  readonly buildId: BuildId
  readonly diagnostics: Pick<Diagnostics, "phase" | "held" | "stamps" | "log" | "groups">
}

export type ModelSettings = Pick<ModelsOptions, "fenceOf" | "credentials">

export const NO_MODEL_SETTINGS: ModelSettings = { fenceOf: () => ANYTHING, credentials: () => [] }

export type Composed =
  | { readonly kind: "running"; readonly socket: string; readonly credential: string; readonly swapped: Promise<void> }
  | { readonly kind: "refused"; readonly why: string }

const CREDENTIAL_BYTES = 32

export const GATE_SAFETY = SettingId.spelled("gate.safety")

export const AUTOMATIONS = SettingId.spelled("automations")

export const PROGRAMS = SettingId.spelled("programs")

export const MODELS_LADDERS = SettingId.spelled("models.ladders")

export const APPEARANCE = SettingId.spelled("appearance")

export const MODELS_RELEASE = SettingId.spelled("models.release")

const NEW_PROGRAM = { name: "", kind: "", machine: "", executable: "", on: true }

const NEW_LADDER = { name: "", rungs: [], onRefusal: null, serves: [] }

export const MCP_PROXY_SERVERS = SettingId.spelled("mcpProxy.servers")

const TEND_SETTINGS: readonly SettingDecl[] = [
  { id: GATE_SAFETY, label: "Safety", default: "reviewing", control: { kind: "select", options: ["reviewing", "yolo"] }, refuses: refusesNothing },
  { id: AUTOMATIONS, label: "Automations", default: "off", control: { kind: "select", options: AUTOMATIONS_CHOICES }, refuses: refusesNothing },
  { id: PROGRAMS, label: "Programs", default: [], control: { kind: "list", titledBy: "name", starts: NEW_PROGRAM }, refuses: programsRefusal },
  { id: MODELS_LADDERS, label: "Models", default: [], control: { kind: "list", titledBy: "name", starts: NEW_LADDER }, refuses: laddersRefusal },
  { id: MODELS_RELEASE, label: "Stop a rested Tendy's program", default: NEVER_RELEASED, control: { kind: "select", options: RELEASE_CHOICES }, refuses: refusesNothing },
  LINKED_SETTING,
  { id: APPEARANCE, label: "Appearance", default: "system", control: { kind: "select", options: ["light", "dark", "system"] }, refuses: refusesNothing },
  { id: MCP_PROXY_SERVERS, label: "MCP servers", default: [], control: { kind: "list", titledBy: "name", starts: NEW_MCP_PROXY_SERVER }, refuses: (value) => mcpProxyServersRefusal(value, []) },
]

export const safetyOf = (value: SettingValue | null): Safety => ((value?.chosen ?? value?.default) === "yolo" ? "yolo" : "reviewing")

export const automationsOf = (value: SettingValue | null): Automations => ((value?.chosen ?? value?.default) === "on" ? "on" : "off")

const aboveOf = (roster: Roster, garden: TendyId): readonly TendyId[] => {
  const chain: TendyId[] = []
  let at = getTendy(roster, garden)?.parent ?? null
  while (at !== null && !chain.includes(at)) {
    chain.push(at)
    at = getTendy(roster, at)?.parent ?? null
  }
  return chain
}

const KEY_BYTES = 16

const unguessable = (world: World): string => {
  const bytes = new Uint8Array(KEY_BYTES)
  world.random.fill(bytes)
  return hex(bytes)
}

const MADE_HERE = "tend-daemon-folder"

const hex = (bytes: Uint8Array): string => [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")

const within = (path: string, folder: string): boolean => path === folder || path.startsWith(`${folder}/`)

const trimmed = (path: string): string => (path.length > 1 ? path.replace(/\/+$/, "") : path)

const canonicalOf = async (world: World, path: string): Promise<string> => {
  const parts = trimmed(path).split("/").filter((part) => part !== "")
  const left: string[] = []
  while (parts.length > 0 && (await world.files.kind(`/${parts.join("/")}`)).kind === "missing") left.unshift(parts.pop()!)
  const found = await world.files.canonicalize(`/${parts.join("/")}`)
  return [trimmed(found), ...left].join("/")
}

export const refusedUnder = async (world: World, under: string, home: string): Promise<string | null> => {
  if (!under.startsWith("/") || under.split("/").includes("..")) return `--under must be an absolute path with no "..", not ${under}`
  const canonical = await canonicalOf(world, under)
  for (const folder of installedTendFolders(home)) {
    const real = await canonicalOf(world, folder)
    if (within(trimmed(under), folder) || within(canonical, real)) return `--under ${under} is inside ${folder}, which belongs to the installed Tend`
  }
  const found = await world.files.kind(canonical)
  if (found.kind === "missing") return null
  if (found.kind !== "folder") return `--under ${under} is a file, not a folder`
  const held = await world.files.list(canonical)
  if (held.length > 0 && !held.includes(`${canonical}/${MADE_HERE}`)) return `--under ${under} holds files no Tend daemon put there: give it a new or an empty folder`
  return null
}

const madeHere = async (world: World, under: string): Promise<void> => {
  const mark = `${under}/${MADE_HERE}`
  if ((await world.files.kind(mark)).kind !== "missing") return
  await world.files.writePrivate(mark, new TextEncoder().encode("a Tend daemon keeps its files in this folder\n"))
}

const repositoriesOf = (registry: Registry): readonly SettingId[] =>
  registry.roles().flatMap((info) => {
    const role = registry.role(info.id)
    return role !== null && role.worksIn.kind === "worktree" ? [role.worksIn.repository] : []
  })

export const repositoryRefusal = (id: SettingId, value: Json | null): string | null => {
  if (value === null || value === "") return null
  if (typeof value === "string" && typeof parseRemote(value) === "string") return null
  return `${id} names the repository a Tendy's worktree is checked out from, and ${JSON.stringify(value)} is not a repository git can fetch`
}

export const callOf =
  (registry: () => Pick<Registry, "roles" | "listing">): ((programTool: string) => string) =>
  (programTool) => {
    const now = registry()
    const listed = now.roles().flatMap((role) => now.listing(role.id))
    return listed.find((one) => programTool === one.mcp || programTool.endsWith(`__${one.mcp}`))?.call ?? programTool
  }

type Read = { readonly kind: "gated"; readonly gated: Gated } | { readonly kind: "refused"; readonly answer: GateAnswer }

export const gatedOf = (call: ProgramCall): Read => {
  if (call.call !== "command") return { kind: "gated", gated: { kind: "program", tool: call.tool, input: call.input, callKind: call.call, subject: call.subject, cwd: call.cwd } }
  if (call.subject === null) return { kind: "refused", answer: { kind: "refuse", reason: `${call.tool} was sent as a command with no command line` } }
  return { kind: "gated", gated: { kind: "command", line: call.subject, cwd: call.cwd } }
}

const PERSON: Hand = { kind: "person" }

const TEND: Hand = { kind: "tend" }

const valueOf = (read: SettingValue | null): Json => (read === null ? {} : (read.chosen ?? read.default))

const writtenValue = (read: SettingValue | null, path: readonly string[], value: Json | null): Json | null => {
  if (path.length === 0) return value ?? read?.default ?? null
  return writeAt(valueOf(read), path, value ?? null)
}

const believedEntry = (one: FarTendy): RosterEntry => ({ id: one.id, name: one.name, role: one.role, parent: one.parent, machine: one.machine as MachineId, worktree: null, state: one.state, helping: one.helping, turns: one.turns, result: one.result })

const believedLine = (one: FarTendy): TendyLine => ({ id: one.id, name: one.name, role: one.role, parent: one.parent, machine: one.machine, helping: one.helping, state: one.state, turns: one.turns, result: markOf(one.result), proposedName: one.proposedName })

const believedTendy = ({ result: _result, turns: _turns, ...tendy }: FarTendy): Tendy => tendy

const answered = <A>(answer: A): Answered<A> => ({ kind: "read", answer })

const keptDraft = (tendy: TendyId): Done => doneOf("kept", tendy)

const errorOf = (refusing: Refusal): ReadError => {
  if (refusing.kind.kind === "gone") return "gone"
  return refusing.kind.kind === "invalid" ? "invalid" : "unknown"
}

const unread = <A>(refusing: Refusal): Answered<A> => ({ kind: "refused", error: errorOf(refusing), why: refusing.why })

const REFUSING: Readonly<Record<ReadError, Refusing>> = { gone: "gone", invalid: "invalid", machine: "unreachable", unknown: { kind: "unknown", closest: [] } }

type RefusedIn = { readonly kind: "refused"; readonly refusal: Refusal }

const outcomeIn = <A>(read: Answered<A>): A | RefusedIn | Waited => {
  if (read.kind === "read") return read.answer
  if (read.kind === "waits") return { kind: "waits", machine: read.machine }
  return { kind: "refused", refusal: refusalWith(REFUSING[read.error], read.why) }
}

const linkWaited = (asked: Answer | Waited): Answer => (asked.kind === "waits" ? queued(`the link to ${asked.machine}`, "delivery") : asked)

const untold = (why: string): AnswerOf<"tendies.told"> => ({ kind: "refused", refusal: refusalWith("denied", why) })

const toldIn = (asked: AnswerOf<"tendies.told"> | Waited): AnswerOf<"tendies.told"> =>
  asked.kind === "waits" ? { kind: "refused", refusal: refusalWith("invalid", `tendies.told is a read and is never kept, yet it was answered that it waits for the link to ${asked.machine}`) } : asked

const TERMINAL_OWNER = "person"

const NO_SHELL = "This daemon's environment names no SHELL, so it opens no terminal."

const terminalRefusal = <A>(why: string): Answered<A> => ({ kind: "refused", error: "invalid", why })

const terminalRead = (read: TerminalReading): Answered<AnswerOf<"terminals.read">> => (read.kind === "refused" ? terminalRefusal(read.why) : answered(read))

const terminalDone = (did: { readonly kind: "done" } | { readonly kind: "refused"; readonly why: string }, field: string, lease: string): Answered<Done> => (did.kind === "done" ? answered(doneOf(field, lease)) : terminalRefusal(did.why))

const ranIn = (asked: Answer | Waited): Answer => (asked.kind === "waits" ? refused("invalid", `tools.run is never kept, yet it was answered that it waits for the link to ${asked.machine}`) : asked)

const GIVES_IN_TENDS_HAND = "the files a machine gives are read in Tend's hand alone, by the daemon on the machine the person sits at"

const inTendsHand = (as: Caller): boolean => as.kind === "runtime" && as.hand.kind === "tend"

const DOWNLOADS_HERE = "downloads run on the machine the person sits at, and this daemon is one it links"

const noShelf = <A>(): Answered<A> => ({ kind: "refused", error: "invalid", why: DOWNLOADS_HERE })

const changedRead = (changed: Changed): Answered<Download> => (changed.kind === "download" ? answered(changed.download) : { kind: "refused", error: "invalid", why: changed.why })

const RUN_IN_TENDS_HAND = "tools.run is asked in Tend's hand alone: a tool runs one of its own actions on a machine through its own code, never in a Tendy's hand"

const mcpProxyRead = <A>(read: Proxying<A>): Answered<A> => (read.kind === "answered" ? answered(read.value) : { kind: "refused", error: "invalid", why: read.why })

const mcpProxyDone = <A>(read: Proxying<A>, field: string, value: (answer: A) => Json): Answer => (read.kind === "answered" ? done(field, value(read.value)) : refused("invalid", read.why))

const doneRead = (answer: Answer): Answered<Done> => {
  if (answer.kind === "done") return answered(answer.done)
  if (answer.kind === "refused") return unread(answer.refusal)
  return { kind: "refused", error: "unknown", why: `it waits on ${answer.condition.waitsFor}` }
}

export const START_PHASES = ["the folder", "the state document", "the code", "the Tendies", "the modules", "the socket", "the revive"] as const

type StartPhase = (typeof START_PHASES)[number]

type Steps = {
  next(name: StartPhase): Promise<void>
  end(): Promise<void>
}

const stepsOf = (phase: Diagnostics["phase"]): Steps => {
  let open: { readonly done: () => void; readonly ran: Promise<void> } | null = null
  const end = async (): Promise<void> => {
    const was = open
    open = null
    if (was === null) return
    was.done()
    await was.ran
  }
  return {
    next: async (name) => {
      await end()
      const ended = Promise.withResolvers<void>()
      open = { done: () => ended.resolve(), ran: phase(name, () => ended.promise) }
    },
    end,
  }
}

const isStartPhase = (name: string): name is StartPhase => (START_PHASES as readonly string[]).includes(name)

const stampAt = (ms: number): At => new Date(ms).toISOString()

const reportOf = (buildId: BuildId, startedAt: At, phases: readonly Stamp[], diagnostics: Pick<Diagnostics, "groups">): DaemonReport => ({
  build: buildId,
  startedAt,
  phases: phases.map((stamp) => ({ name: stamp.name, ms: Math.round(stamp.ms) })),
  groups: diagnostics.groups().map((group) => ({ kind: group.kind, reason: group.reason, subject: group.subject, words: group.words, count: group.count, firstSeen: stampAt(group.firstSeen), lastSeen: stampAt(group.lastSeen) })),
})

export const compose = async (composition: Composition): Promise<Composed> => {
  const { diagnostics, world } = composition
  const startedAt = world.clock.monotonic()
  const before = diagnostics.stamps().length
  const steps = stepsOf(diagnostics.phase)
  const phases = (): readonly Stamp[] => diagnostics.stamps().slice(before).filter((stamp) => isStartPhase(stamp.name))
  const composed = await composeIn(composition, steps, phases).finally(() => steps.end())
  if (composed.kind === "refused") return composed
  const stamped = phases()
  const words = `started in ${Math.round(world.clock.monotonic() - startedAt)} ms: ${stamped.map((stamp) => `${stamp.name} ${Math.round(stamp.ms)} ms`).join(", ")}`
  diagnostics.log({ kind: "start", reason: "started", subject: "the daemon", words })
  return composed
}

const composeIn = async (composition: Composition, steps: Steps, phases: () => readonly Stamp[]): Promise<Composed> => {
  const { world, runtime, adapters, helper, build, report, repo, holder, machine: here, under, code, home, models: modelSettings, secrets, buildId, diagnostics } = composition
  const machine = machineOf(here)
  await steps.next("the folder")
  const refusal = await refusedUnder(world, under, home)
  if (refusal !== null) return { kind: "refused", why: refusal }
  await madeHere(world, under)
  const trees = worktrees(repo, composition.worktrees)
  if ("kind" in trees) return { kind: "refused", why: trees.why }
  const state = `${under}/state`
  await steps.next("the state document")
  const opened = await openHere(here, () => openBuildWriter(world, state, holderLine(holder), buildId), world.clock)
  if (opened.kind === "held") return { kind: "refused", why: `${state} is held by ${holderWords(opened.holder)}: another daemon runs on this folder` }
  if (opened.kind === "still-held") return { kind: "refused", why: `${state} is still held by ${holderWords(opened.holder)}, which was asked to stop and did not let go` }
  if (opened.kind === "newer") return { kind: "refused", why: `${state} was written by a newer daemon (state version ${opened.version})` }
  const writer = opened.writer
  if (opened.kept !== null) diagnostics.log({ kind: "start", reason: "kept the state document", subject: state, words: keptWords(opened.kept) })
  let calls: Runtime | null = null
  let schedule: Listeners | null = null
  let asking: Asks | null = null
  let routed: Routing | null = null
  let catalogued: Catalogs | null = null
  let followed: Promise<void> = Promise.resolve()
  let strayed: Promise<void> = Promise.resolve()
  const unrouting = new AbortController()
  runtime.scope("serve").own(async () => {
    unrouting.abort()
    await followed
    await strayed
    schedule?.stop()
    await catalogued?.stop()
    await calls?.stop()
    await asking?.stop()
    await writer.close()
  })
  const loading = new AbortController()
  runtime.scope("serve").own(() => loading.abort())
  await steps.next("the code")
  const loaded = await loadCode(world, build, code, loading.signal)
  if (loaded.kind === "refused") return { kind: "refused", why: loaded.why }
  const registry = (): Registry => loaded.code.now()
  const declared = declarationsOf(registry(), TEND_SETTINGS)
  if (declared.kind === "refused") return { kind: "refused", why: declared.why }
  let declarations: Declarations = declared.declarations
  loaded.code.watch((next) => {
    const read = declarationsOf(next, TEND_SETTINGS)
    if (read.kind === "refused") {
      report("the reloaded code's settings were refused, so the settings before it are kept", new Error(read.why))
      return
    }
    declarations = read.declarations
  }, loading.signal)
  const placed = installUnder(under)
  const { socket, linkSocket } = placed
  const credential = appCredential(placed)
  const app = new Uint8Array(CREDENTIAL_BYTES)
  world.random.fill(app)

  const changes = pulse()
  const life = new AbortController()
  runtime.scope("runs").own(() => life.abort())
  const farListings = listings({ writer, clock: world.clock, ids: world.ids, report, touched: () => {
    changes.touch()
    catalogued?.heard()
  }, stopping: unrouting.signal, holdsRoot: () => roster.homeOn() === machine })
  const farEntries = (): readonly RosterEntry[] => farListings.tendies().map(believedEntry)
  const joinedOf = <T extends { readonly id: TendyId; readonly parent: TendyId | null }>(own: readonly T[], far: readonly T[]): readonly T[] => joined(roster.root(), own, far)
  const judged = async (tendy: TendyId, call: ProgramCall, signal: AbortSignal): Promise<GateAnswer> => {
    const read = gatedOf(call)
    return read.kind === "refused" ? read.answer : running.judge(tendy, read.gated, signal)
  }
  const toolsOf = async (tendy: TendyId): Promise<readonly Listed[]> => {
    const entry = getTendy(roster.roster(), tendy)
    if (entry === null) return []
    const code = registry()
    const names = mcpProxyNamesFor(code.role(entry.role)?.tools ?? [], pinnedToolsOf(mcpProxyServersHere()))
    return [...code.listing(entry.role), ...(names.length === 0 ? [] : mcpProxyListed(await proxying.tools(names)))]
  }
  let upward: Link | null = null
  let started = false
  const instance = world.ids.mint()
  const listedAt = (): ListedAt => ({ instance, revision: changes.sequence() })
  const fromPeers: Served = { call: (id, by, procedure, input, signal, from, listed) => peersServed.call(id, by, procedure, input, signal, from, listed), frames: (from, signal) => peersServed.frames(from, signal), listedAt }
  const machines = machinesHere(here, { world, report, life: life.signal, listings: farListings, heard: heardKept(writer, report), serves: fromPeers, upward: () => upward, build: buildId, log: diagnostics.log, touched: changes.touch })
  const programsIn = (garden: TendyId): readonly ProgramEntry[] => entriesIn(valueOf(settings.read(garden, PROGRAMS)))
  const laddersFor = (garden: TendyId): readonly Ladder[] => laddersIn(valueOf(settings.read(garden, MODELS_LADDERS)))
  const standing = (tendy: TendyId): TendyId => {
    const entry = getTendy(roster.roster(), tendy)
    return entry === null ? tendy : standsIn(entry)
  }
  const usable = (garden: TendyId, program: ProgramName): Usable => {
    const chosen = chosenEntry(programsIn(garden), machine, program)
    return chosen.kind === "chosen" ? { kind: "here" } : chosen
  }
  const choices = models({ world, writer, ladders: laddersFor, gardenOf: standing, usable, ...modelSettings })
  const listedHere = (): readonly ProgramEntry[] => {
    const all = joinedRoster().entries.flatMap((entry) => programsIn(entry.id)).filter((entry) => entry.machine === machine)
    return all.filter((entry, at) => all.findIndex((one) => one.name === entry.name) === at)
  }
  const accountsHere = accounts({ world, homes: `${under}/homes`, programs: listedHere, adapters, models: choices })
  const picked = recents(writer)
  const handed = attached(world, `${under}/conversations`)
  const given = gives({ world, under: `${under}/conversations`, writer })
  await given.start()
  const talks = conversations(world, `${under}/conversations`, handed.prepare, callOf(registry), life.signal, changes.touch, async (tendy, to, handover) => {
    const moved = await ran.replace(tendy, to, handover)
    return moved.kind === "launched" ? null : moved.why
  }, report)
  const updating = updates({ tendies: () => roster.atWork(), linked: () => applied.running(), placing: () => machines.links().find((one) => one.start.kind === "asking" || one.start.kind === "placing" || one.start.kind === "starting")?.machine ?? null }, world.clock, world.ids)
  const fencedTalks = fenced(talks, updating.fence)
  const programAsks = talks.events.subscribe(life.signal)
  const ran = runs({
    world,
    adapters,
    machine,
    entries: (tendy) => programsIn(standing(tendy)),
    scope: runtime.scope("programs"),
    report,
    under,
    socket,
    helper,
    opened: (tendy, _run, running, can, limits) => {
      talks.open(tendy, running, can, limits)
    },
    fresh: (tendy, why, folder) => talks.handOff(tendy, why, folder),
  })
  await steps.next("the Tendies")
  const opening = await openTendies({
    world,
    machine,
    writer,
    registry,
    models: choices,
    runs: ran,
    conversations: {
      ...fencedTalks,
      forget: async (tendy) => {
        await talks.forget(tendy)
        await given.forgotten(tendy)
      },
    },
    repinned: (tendy) => following.repinned(tendy),
    forget: async (tendy) => {
      following.forget(tendy)
      releaser.forget(tendy)
      await choices.forget(tendy)
      await settings.forget(tendy)
    },
    elsewhere: farEntries,
    endedElsewhere: (tendy) => farListings.ended(tendy)?.name ?? null,
    worktrees: trees,
    setting: (garden, id) => settings.read(garden, id),
    touched: changes.touch,
    waiting: (tendy) => (asking === null ? null : asking.waiting(tendy)),
    held: (tendy) => (routed === null ? null : routed.held(tendy)),
    dismissAsks: async (tendy) => {
      await asking?.dismissAll(tendy, SAID_INSTEAD)
    },
    report,
  })
  if (opening.kind === "refused") return { kind: "refused", why: `${state}: ${opening.why}` }
  const roster = opening.tendies
  await steps.next("the modules")
  ownTask(runtime.scope("runs"), "sweeping the files given to Tendies", report, (signal) => sweepFilesEvery(handed, world.clock, report, signal))
  ownTask(runtime.scope("runs"), "sweeping worktrees", report, (signal) => sweepEvery(trees, () => roster.roster().entries.map((entry) => entry.id), world.clock, report, signal))
  const joinedRoster = (): Roster => ({ entries: joinedOf(roster.roster().entries, farEntries()) })
  const joinedLines = (): readonly TendyLine[] => joinedOf(roster.lines(), farListings.tendies().map(believedLine))
  const placeOf = (tendy: TendyId): Place => roster.boardPlace(tendy)
  const gardenOf = (tendy: TendyId): Place => {
    const own = roster.boardPlace(tendy)
    if (own.kind !== "unknown") return own
    const far = getTendy(joinedRoster(), tendy)
    if (far !== null) return { kind: "here", name: far.name, starter: starterOf(registry().role(far.role)) }
    const ended = farListings.ended(tendy)
    return ended === null ? own : { kind: "ended", name: ended.name }
  }
  const drawing = draws({ writer, place: placeOf, live: () => roster.roster().entries.map((entry) => entry.id), touched: changes.touch, report })
  const shownFar = <T>(kept: readonly T[], tendyOf: (one: T) => TendyId): readonly T[] => {
    const held = joinedRoster()
    return kept.filter((one) => getTendy(held, tendyOf(one)) !== null)
  }
  const joinedData = (): Data => {
    const own = roster.data()
    return {
      ...own,
      tendies: joinedOf(own.tendies, farListings.tendies().map(believedTendy)),
      asks: [...(asking === null ? [] : asking.open()), ...shownFar(farListings.asks(), (one) => one.from)],
      drawn: [...drawing.drawn(), ...shownFar(farListings.drawn(), (one) => one.by)],
      pages: [...drawing.pages(), ...shownFar(farListings.pages(), (one) => one.tendy)],
      threads: [...commenting.shown(), ...shownFar(farListings.threads(), (one) => one.tendy)],
      published: schedule === null ? [] : schedule.published(),
      waiting: waits.listed(),
      machines: machines.entries(),
      automations: joinedRoster().entries.map((entry): GardenAutomations => ({ garden: entry.id, automations: automationsOf(settings.read(entry.id, AUTOMATIONS)) })),
      deletions: [...own.deletions, ...farListings.archived().filter((line) => line.deletion !== null)],
    }
  }
  const settingsOpening = await settingsOn({ writer, declarations: () => declarations, above: (garden) => aboveOf(joinedRoster(), garden), root: roster.root, secrets, thisMachine: [MACHINES_LINKED, APPEARANCE, MCP_PROXY_SERVERS], gardenAlone: [], hosts: (garden) => roster.known(garden), far: (garden) => farListings.settings(garden), touched: () => {
    changes.touch()
    catalogued?.heard()
  } })
  if (settingsOpening.kind === "refused") return { kind: "refused", why: settingsOpening.why }
  const settings = settingsOpening.settings
  const mcpProxyServersHere = (): readonly McpProxyServer[] => mcpProxyServersIn(valueOf(settings.here(MCP_PROXY_SERVERS)))
  const proxying = mcpProxy({ machine, servers: mcpProxyServersHere, secrets, fetch: fetchOver(world.http), randomKey: () => unguessable(world), redirectUrl: MCP_PROXY_REDIRECT_URL, clientVersion: buildId })
  catalogued = catalogs({ writer, clock: world.clock, machine, gardens: () => joinedRoster().entries.map((entry) => entry.id), entries: programsIn, ask: (entry, signal) => programOf(adapters, { world, homes: `${under}/homes` }, entry).models(signal), report })
  const automationsFor = (tendy: TendyId): Automations => {
    const entry = getTendy(joinedRoster(), tendy)
    return entry === null ? "off" : automationsOf(settings.read(standsIn(entry), AUTOMATIONS))
  }
  const kept = templates({ writer, catalogue: CORE_SOURCES })
  const layouts = boards({ writer, world, root: roster.root, place: placeOf, catalogue: () => catalogueOf(registry()), touched: changes.touch })
  const commenting = comments({ world, writer, place: placeOf, pages: () => drawing.pages(), mail: (from, to, body, key, about) => letters.send(from, to, body, key, about), touched: changes.touch, report })
  const lookup = rosterLookup(joinedRoster, (ref) => roster.ended(ref) || farListings.endedNamed(ref), changes, report)
  const letters = mail({
    world,
    lookup,
    roles: { roles: () => registry().roles().map((info) => info.id) },
    conversations: fencedTalks,
    wake: roster.wake,
    asked: async (by, letter) => outcomeIn(await asked("mail.deliver", letter, by)),
    under: `${under}/mail`,
    machine,
    life: life.signal,
    report,
  })
  const tell = async (tendy: TendyId, words: string, key: string): Promise<void> => {
    const told = await letters.send(TEND, tendy, words, key, ABOUT_NOTHING)
    if (told.kind === "refused") throw new Error(told.refusal.why)
  }
  const waits = openWaits({ writer, clock: world.clock, link: machines.link, tell, touched: changes.touch, report })
  const askOpening = await openAsks({
    world,
    writer,
    lookup,
    mail: (from, to, body, key) => letters.send(from, to, body, key, ABOUT_NOTHING),
    program: (tendy, asked, answer) => talks.answer(tendy, asked, answer),
    programAsks,
    touched: changes.touch,
    report,
    life: life.signal,
  })
  if (askOpening.kind === "refused") return { kind: "refused", why: `${state}: ${askOpening.why}` }
  const asks = askOpening.asks
  asking = asks
  const paletteRuns = openPaletteRuns(writer, world.clock)
  const following = routing({
    world,
    models: choices,
    turns: talks.events,
    runs: ran,
    conversations: talks,
    roleOf: (tendy) => roster.roster().entries.find((entry) => entry.id === tendy)?.role ?? null,
    touched: changes.touch,
    report,
  })
  routed = following
  const releaser = releasing({
    world,
    turns: talks.events,
    minutesOf: (tendy) => releaseMinutes(valueOf(settings.read(standing(tendy), MODELS_RELEASE))),
    release: async (tendy) => {
      if (!following.owes(tendy)) await roster.release(tendy)
    },
    report,
  })
  followed = Promise.all([
    following.follow(unrouting.signal).catch((error: unknown) => report("routing Tendies", error)),
    releaser.follow(unrouting.signal).catch((error: unknown) => report("releasing idle Tendies", error)),
    roster.follow(unrouting.signal).catch((error: unknown) => report("keeping Tendies' records", error)),
  ]).then(() => undefined)
  const onEachChange = async (work: () => Promise<void>, signal: AbortSignal): Promise<void> => {
    let seen = changes.sequence()
    await work()
    while (!signal.aborted) {
      const next = await changes.after(seen, signal)
      if (next === null) return
      seen = next
      await work()
    }
  }
  const running = callRuntime({
    world,
    machine,
    registry,
    lookup,
    admit: admission(joinedRoster, () => roleBookOf(registry())),
    turns: talks.events,
    safety: (garden) => safetyOf(settings.read(garden, GATE_SAFETY)),
    writer,
    worktree: worktreeActs(lookup, repo),
    report,
    start: async (by, parent, role, brief, helping) => roster.start({ name: null, role, parent, brief, machine, route: null }, by, helping),
    end: async (by, tendy, why) => linkWaited(outcomeIn(await asked("tendies.end", { tendy, why }, by))),
    takeRole: (tendy, role, madeBy) => roster.takeRole({ tendy, role }, { kind: "tendy", tendy }, madeBy),
    leaveResult: (tendy, outcome, words) => roster.leaveResult(tendy, outcome, words),
    proposeName: async (tendy, name) => roster.proposeName(tendy, name),
    rename: (by, tendy, name) => roster.rename({ tendy, name }, by),
    proposeDeletion: (by, tendy, why) => roster.proposeDeletion(tendy, by, why),
    archived: () => roster.archivedEntries(),
    resultOf: async (tendy) => {
      const listed = hostOf(tendy).kind === "away" ? farListings.tendies().find((one) => one.id === tendy) : undefined
      if (listed === undefined) return roster.resultOf(tendy)
      return listed.result === null ? done("none", `${listed.name} has left no result`) : done("result", listed.result as unknown as Json)
    },
    setting: (garden, id) => settings.secret(id) ?? settings.read(garden, id),
    mail: (from, to, body) => letters.send(from, to, body, null, ABOUT_NOTHING),
    told: async (tendy) => toldIn(outcomeIn(await asked("tendies.told", { tendy }, TEND))),
    ask: (by, ask) => asks.raise(by, ask),
    withdraw: (by, ask, why) => asks.withdraw(by, ask, why),
    close: (by, ask, why, answeredElsewhere) => asks.close(by, ask, why, answeredElsewhere),
    draw: (tendy, region, view) => drawing.draw(tendy, region, view),
    page: (tendy, region, page, body) => drawing.page(tendy, region, page, body),
    propose: async (tendy, edit) => answerOf(await layouts.propose({ kind: "tendy", tendy }, edit, { kind: "tendy", tendy })),
    comments: commenting,
    held: diagnostics.held,
    listened: () => schedule?.changed(),
    automations: automationsFor,
    root: roster.root,
    onMachine: async (on, call, input, signal) => ranIn(outcomeIn(await askedIn("tools.run", { machine: on, call, input }, TEND, signal))),
    give: async (tendy, path, label) => {
      const entry = getTendy(roster.roster(), tendy)
      return entry === null ? refused({ kind: "unknown", closest: [] }, `no Tendy ${tendy} is kept on ${machine}, so it gives nothing from here`) : given.give(tendy, entry.name, path, label)
    },
    mcpProxy: (asked) => mcpProxyAnswer(proxying, asked),
  })
  calls = running
  const looking = listeners({ world, root: roster.root, registry, lookup, hosts: (tendy) => getTendy(roster.roster(), tendy) !== null, hands: { tool: running.toolHand, tendy: running.tendyHand }, writer, report, tell: (tendy, words) => letters.send(TEND, tendy, words, null, ABOUT_NOTHING), touched: changes.touch, held: diagnostics.held, isolate: isolate(world.processes, composition.isolate), automations: automationsFor })
  schedule = looking
  loaded.code.watch(() => looking.reload(), loading.signal)

  const writeSetting = async (garden: TendyId, id: SettingId, path: readonly string[], value: Json | null): Promise<Answer> => {
    const at: Scope = garden === roster.root() ? { kind: "home" } : { kind: "garden", garden }
    if (repositoriesOf(registry()).includes(id)) {
      const refusing = repositoryRefusal(id, writtenValue(settings.read(garden, id), path, value))
      if (refusing !== null) return refused("invalid", refusing)
    }
    if (id === MODELS_LADDERS) {
      const whole = writtenValue(settings.read(garden, id), path, value)
      const unlisted = whole === null ? null : unlistedRefusal(laddersIn(whole), programsIn(garden).map((entry) => entry.name))
      if (unlisted !== null) return refused("invalid", `${id} cannot take that value: ${unlisted}`)
    }
    return settings.write(at, id, path, value)
  }

  const writeMcpProxy = async (path: readonly string[], value: Json | null): Promise<Answer> => {
    const whole = writtenValue(settings.here(MCP_PROXY_SERVERS), path, value)
    const refusal = whole === null ? null : mcpProxyServersRefusal(whole, toolsPicked(registry()))
    if (refusal !== null) return refused("invalid", `${MCP_PROXY_SERVERS} cannot take that value: ${refusal}`)
    const before = mcpProxyServersHere()
    const written = await settings.write({ kind: "machine" }, MCP_PROXY_SERVERS, path, value)
    if (written.kind !== "done") return written
    const kept = mcpProxyServersHere()
    const removed = before.filter((one) => !kept.some((now) => now.name === one.name))
    for (const server of removed) await proxying.signOut(server.name)
    return written
  }

  const writeHere = async (id: SettingId, path: readonly string[], value: Json | null): Promise<Answer> => {
    if (id === MCP_PROXY_SERVERS) return writeMcpProxy(path, value)
    if (id !== MACHINES_LINKED) return settings.write({ kind: "machine" }, id, path, value)
    const whole = writtenValue(settings.here(id), path, value)
    const refusal = whole === null ? null : machines.refusal(whole)
    if (refusal !== null) return refused("invalid", refusal)
    const written = await settings.write({ kind: "machine" }, id, path, value)
    if (written.kind !== "done") return written
    const followed = await machines.follow(valueOf(settings.here(id)))
    return followed.kind === "refused" ? followed : written
  }

  const accountsOf = (program: ProgramName): readonly PickAccount[] =>
    choices.accounts().flatMap(({ account }) => (account.program === program && account.credential.kind !== "own" ? [{ kind: account.credential.kind, name: account.credential.name }] : []))
  const picksFor = (garden: TendyId, ladders: readonly LadderName[]): Pickable => ({
    entries: programsIn(garden)
      .filter((entry) => entry.machine === machine)
      .map((entry) => ({ name: entry.name, kind: entry.kind, on: entry.on, models: catalogued?.kept(garden, entry.name) ?? null, accounts: accountsOf(entry.name) })),
    ladders,
  })

  const launchOf = async (tendy: TendyId): Promise<Launch> => {
    const shell = world.env.var("SHELL")
    if (shell === null || shell === "") return { kind: "refused", why: NO_SHELL }
    const read = roster.hosting(tendy)
    if (read.kind !== "hosting") return { kind: "refused", why: read.refusal.kind.kind === "gone" ? `${read.refusal.why}, so it has no terminal.` : read.refusal.why }
    const folder = getTendy(roster.roster(), tendy)?.worktree ?? `${under}/work/${tendy}`
    await world.files.createDirAll(folder)
    const env = Object.entries({ ...world.env.vars(), TERM: "xterm-256color" })
    return { kind: "launch", command: { program: shell, args: ["-l"], cwd: folder, env, stdin: new Uint8Array() } }
  }
  const shells = terminals({ scope: runtime.scope("programs"), launch: launchOf, start: world.processes.terminal, timers: world.clock, report })
  const hostedHere = (tendy: TendyId): boolean => roster.hosting(tendy).kind === "hosting"
  ownTask(runtime.scope("runs"), "ending the terminals of Tendies that ended", report, (signal) => onEachChange(() => shells.keepFor(hostedHere), signal))
  const terminalVerbs: readonly Handler[] = [
    reading("terminals.open", "app", async (input, _as, signal) => {
      const opened = await shells.open(TERMINAL_OWNER, input, signal)
      return opened.kind === "opened" ? answered({ machine }) : terminalRefusal(opened.why)
    }),
    reading("terminals.read", "app", async (input, _as, signal) => terminalRead(await shells.read(TERMINAL_OWNER, input.lease, signal))),
    reading("terminals.write", "app", async (input) => terminalDone(shells.write(TERMINAL_OWNER, input.lease, input.bytes), "written", input.lease)),
    reading("terminals.resize", "app", async (input) => terminalDone(shells.resize(TERMINAL_OWNER, input.lease, input.rows, input.cols), "resized", input.lease)),
    reading("terminals.close", "app", async (input) => {
      await shells.close(TERMINAL_OWNER, input.lease)
      return answered(doneOf("closed", input.lease))
    }),
  ]

  const notHere = (tendy: TendyId) => ({ kind: "refused", refusal: { kind: { kind: "unknown", closest: [] }, why: `no Tendy ${tendy} is kept here` } }) as const

  const tendyVerbs: readonly Handler[] = [
    procedure("tendies.say", "app", async (input) => {
      const held = await handed.held(input.tendy, input.files)
      if (held.kind === "refused") return refused("invalid", held.why)
      const answer = await roster.say(input, held.files.map((file) => ({ id: file.id, name: file.name, mimeType: file.mimeType, sizeBytes: file.sizeBytes })))
      if (answer.kind !== "refused") await handed.mark(input.tendy, input.files, "sent")
      return answer
    }),
    procedure("files.begin", "app", async (input) => (roster.known(input.tendy) ? handed.begin(input.tendy, { name: input.name, mimeType: input.mimeType, sizeBytes: input.sizeBytes }) : notHere(input.tendy))),
    procedure("files.append", "app", async (input) => (roster.known(input.tendy) ? handed.append(input.tendy, input.upload, input.offset, new Uint8Array(Buffer.from(input.data, "base64"))) : notHere(input.tendy))),
    procedure("files.complete", "app", async (input) => (roster.known(input.tendy) ? handed.complete(input.tendy, input.upload) : notHere(input.tendy))),
    procedure("files.discard", "app", async (input) => (roster.known(input.tendy) ? handed.discard(input.tendy, input.file) : notHere(input.tendy))),
    reading("tendies.transcript", "app", async (input) => (roster.known(input.tendy) ? answered(await talks.pages(input.tendy).page(input.at)) : { kind: "refused", error: "unknown", why: `no Tendy ${input.tendy} is kept here` })),
    reading("tendies.whole", "app", async (input) => {
      if (!roster.known(input.tendy)) return { kind: "refused", error: "unknown", why: `no Tendy ${input.tendy} is kept here` }
      const read = await talks.pages(input.tendy).whole(input.row, input.part, input.from)
      return read.kind === "read" ? answered(read.segment) : { kind: "refused", error: "invalid", why: read.why }
    }),
    reading("tendies.draft", "app", async (input) => (roster.known(input.tendy) ? answered(await talks.draft(input.tendy)) : { kind: "refused", error: "unknown", why: `no Tendy ${input.tendy} is kept here` })),
    reading("tendies.keepDraft", "app", async (input) => {
      if (!roster.known(input.tendy)) return { kind: "refused", error: "unknown", why: `no Tendy ${input.tendy} is kept here` }
      await talks.keepDraft(input.tendy, input.draft)
      return answered(keptDraft(input.tendy))
    }),
    reading("tendies.sent", "app", async (input) => (roster.known(input.tendy) ? answered(await talks.sent(input.tendy)) : { kind: "refused", error: "unknown", why: `no Tendy ${input.tendy} is kept here` })),
    procedure("tendies.state", "app", async (input) => roster.state(input.tendy)),
    procedure("tendies.end", "app", (input, as) => roster.end(input.tendy, handOf(as), input.why)),
    procedure("tendies.end", "runtime", (input, as) => roster.end(input.tendy, handOf(as), input.why)),
    procedure("tendies.told", "runtime", async (input, as) => (as.kind === "runtime" && as.hand.kind === "tend" ? roster.told(input.tendy) : untold(`what ${input.tendy} was told is read in Tend's hand alone`))),
    procedure("tendies.stop", "app", async (input, as) => {
      const stopped = await roster.stop(input.tendy, handOf(as))
      if (stopped.kind === "stopped") await handed.mark(input.tendy, stopped.withdrawn.flatMap((back) => back.files.map((file) => file.id)), "back")
      return stopped
    }),
    procedure("tendies.withdraw", "app", async (input) => {
      const taken = await roster.withdraw(input)
      if (taken.kind === "taken") await handed.mark(input.tendy, taken.files.map((file) => file.id), "back")
      return taken
    }),
    procedure("tendies.steer", "app", (input) => roster.steer(input)),
    procedure("tendies.compact", "app", (input, as) => roster.compact(input.tendy, handOf(as))),
    procedure("tendies.resume", "app", (input, as) => roster.resume(input.tendy, handOf(as))),
    procedure("tendies.continue", "app", (input, as) => roster.carryOn(input.tendy, handOf(as))),
    procedure("tendies.pin", "app", (input, as) => roster.pin(input, handOf(as))),
    procedure("tendies.unpin", "app", (input, as) => roster.unpin(input.tendy, handOf(as))),
    procedure("tendies.rename", "app", (input, as) => roster.rename(input, handOf(as))),
    procedure("tendies.startOver", "app", (input, as) => roster.startOver(input.tendy, handOf(as))),
    procedure("tendies.goBack", "app", (input, as) => roster.goBack(input.tendy, input.row, handOf(as))),
    procedure("tendies.takeRole", "app", (input, as) => roster.takeRole(input, handOf(as), { kind: "caller" })),
    procedure("tendies.adopt", "app", (input, as) => roster.adopt(input, handOf(as))),
    reading("tendies.hosting", "app", async (input) => {
      const read = roster.hosting(input.tendy)
      if (read.kind === "hosting") return answered(read.hosting)
      return { kind: "refused", error: read.refusal.kind.kind === "gone" ? "gone" : "unknown", why: read.refusal.why }
    }),
    procedure("tendies.keepName", "app", (input) => roster.keepName(input.tendy, PERSON)),
    procedure("tendies.dropName", "app", (input) => roster.dropName(input.tendy, PERSON)),
    procedure("tendies.dropDeletion", "app", (input) => roster.dropDeletion(input.tendy, PERSON)),
  ]

  const gardenSettings: readonly Handler[] = [
    reading("tendies.settings", "app", async (input) => {
      const at = hostOf(input.tendy)
      if (at.kind === "ended") return unread(endedRefusal(at.name, at.machine))
      return answered(getTendy(joinedRoster(), input.tendy) === null ? [] : settings.listed(input.tendy))
    }),
    reading("settings.write", "app", async (input) => {
      const at = hostOf(input.tendy)
      if (at.kind === "ended") return answered({ kind: "refused", refusal: endedRefusal(at.name, at.machine) })
      const held = joinedRoster()
      if (getTendy(held, input.tendy) === null) return answered(refused({ kind: "unknown", closest: closest(input.tendy, held.entries.map((entry) => entry.id)) }, `no Tendy ${input.tendy} is on the roster`))
      return answered(await writeSetting(input.tendy, input.id, input.path, input.value))
    }),
  ]

  const hostOf = (tendy: TendyId): Host => {
    const entry = getTendy(joinedRoster(), tendy)
    if (entry !== null) return entry.machine === machine ? { kind: "here" } : { kind: "away", machine: entry.machine }
    const ended = farListings.ended(tendy)
    return ended === null ? { kind: "here" } : { kind: "ended", ...ended }
  }

  const keptHere = (what: KeptByTendy, id: string): TendyId | null => (what === "ask" ? asks.belongsTo(id as AskId) : commenting.belongsTo(id as ThreadId))
  const keeps = (what: KeptByTendy, id: string): MachineId | null => (keptHere(what, id) === null ? farListings.keeping(what, id) : machine)

  const told = new Set<TendyId>()
  const rosterWords = `${machine}'s roster`
  const straysTold = async (): Promise<void> => {
    const held = joinedRoster()
    const strays = farListings.tendies().filter((one) => getTendy(held, one.id) === null)
    ;[...told].filter((id) => !strays.some((one) => one.id === id)).forEach((id) => told.delete(id))
    strays
      .filter((one) => !told.has(one.id))
      .forEach((one) => {
        told.add(one.id)
        report(`${one.name} is listed on ${one.machine}, but it is not on ${rosterWords}, so ${machine} does not show it`, new Error(`nothing it stands under is on ${rosterWords}`))
      })
  }
  strayed = onEachChange(straysTold, unrouting.signal).catch((error: unknown) => report(`telling of Tendies another machine lists that are not on ${rosterWords}`, error))

  const fencedStart = async (start: () => Promise<Answer>): Promise<Answer> => {
    const why = updating.fence()
    return why === null ? start() : refused("invalid", why)
  }
  const table: readonly Handler[] = [
    procedure("roles.list", "app", async () => registry().roles()),
      reading("roles.words", "app", async (input) => {
        const role = registry().role(input.role)
        if (role === null) return { kind: "refused", error: "unknown", why: `no role is called ${input.role}: the code folder holds ${registry().roles().map((one) => one.id).join(", ")}` }
        return answered({ tools: role.tools, listens: role.listens.map((one) => one.id) })
      }),
      procedure("settings.list", "app", async () => {
        const root = roster.root()
        return root === null ? [] : settings.listed(root)
      }),
      procedure("settings.listHere", "app", async () => settings.listedHere()),
      procedure("settings.writeHere", "app", (input) => writeHere(input.id, input.path, input.value)),
      procedure("settings.secret", "app", (input) => settings.keepSecret(input.id, input.value)),
      reading("palette.history", "app", async () => {
        const read = paletteRuns.read()
        return read.kind === "read" ? answered(read.history) : { kind: "refused", error: "invalid", why: read.why }
      }),
      procedure("updates.commit", "app", async (input) => updating.commit(input.lease)),
      reading("palette.record", "app", async (input) => {
        const recorded = await paletteRuns.record(input)
        return recorded.kind === "recorded" ? answered(doneOf("recorded", input.row)) : { kind: "refused", error: "invalid", why: recorded.why }
      }),
      procedure("machines.links", "app", async () => machines.links()),
      procedure("daemon.report", "app", async () => reportOf(buildId, startedAt, phases(), diagnostics)),
      procedure("machines.press", "app", (input) => machines.press(input)),
      reading("machines.hosts", "app", async () => (here.kind === "linked" ? { kind: "refused", error: "invalid", why: `the ssh hosts are read on the machine you sit at, and ${machine} is a machine it links` } : answered(await sshHostsOf(world)))),
      procedure("machines.programs", "app", async () => programsFound(adapters, world.files, world.env.var("PATH"))),
      procedure("settings.listOn", "app", async () => settings.listedHere()),
      procedure("settings.writeOn", "app", (input) => writeHere(input.id, input.path, input.value)),
      procedure("accounts.list", "app", async () => accountsHere.list()),
      procedure("accounts.add", "app", (input) => accountsHere.add(input.program, input.name)),
      procedure("accounts.remove", "app", (input) => accountsHere.remove(input.program, input.name)),
      procedure("accounts.schedule", "app", (input) => accountsHere.schedule(input.program, input.name, input.reset)),
      reading("mcpProxy.list", "app", async () => mcpProxyRead(await proxying.rows())),
      reading("mcpProxy.signIn.begin", "app", async (input) => mcpProxyRead(await proxying.beginSignIn(input.server))),
      procedure("mcpProxy.signIn.complete", "app", async (input) => mcpProxyDone(await proxying.completeSignIn(input.key, input.landing), "signedIn", (row) => row.name)),
      procedure("mcpProxy.signOut", "app", async (input) => mcpProxyDone(await proxying.signOut(input.server), "signedOut", (server) => server)),
      procedure("templates.list", "app", async () => kept.list()),
      procedure("templates.write", "app", (input) => kept.write(input.template, PERSON)),
      procedure("boards.propose", "app", (input) => layouts.propose(input.board, input.edit, { kind: "person" })),
      procedure("boards.drop", "app", (input) => layouts.drop(input.board, input.proposal)),
      procedure("boards.discard", "app", (input) => layouts.discard(input.board)),
      procedure("boards.lock", "app", (input) => layouts.lock(input.board)),
      reading("boards.page", "app", async (input) => {
        const held = drawing.read(input.tendy, input.page)
        return held.kind === "held" ? answered(held.read) : unread(held.refusal)
      }),
      procedure("tendies.list", "app", async () => joinedLines()),
      procedure("tendies.archived", "app", async () => [...roster.archived(), ...farListings.archived()].sort((one, other) => other.endedAt.localeCompare(one.endedAt))),
      procedure("tendies.restore", "app", (input, as) => roster.restore(input.tendy, handOf(as))),
      procedure("tendies.forget", "app", (input, as) => roster.forget(input.tendy, handOf(as))),
      procedure("asks.list", "app", async () => asks.open()),
      reading("asks.answer", "app", async (input) => {
        const read = await asks.answer(input)
        return read.kind === "answered" ? answered(read.answered) : unread(read.refusal)
      }),
      reading("asks.undo", "app", async (input) => unread(await asks.undo(input.ask))),
      reading("asks.dismiss", "app", async (input) => doneRead(await asks.dismiss(input.ask))),
      reading("comments.send", "app", async (input) => doneRead(await commenting.deliver(PERSON, input.letter, input.key))),
      reading("comments.reply", "app", async (input) => doneRead(await commenting.reply(PERSON, input.thread, input.body))),
      reading("comments.resolve", "app", async (input) => doneRead(await commenting.resolve(PERSON, input.thread, input.resolved))),
      procedure("tendies.start", "app", (input, as) => fencedStart(() => roster.start(input, handOf(as), null))),
      procedure("tendies.startHome", "app", (input, as) => fencedStart(() => roster.startHome(input.machine, handOf(as)))),
      reading("tendies.picks", "app", async (input) => {
        if (input.kind === "tendy") {
          const read = roster.hosting(input.tendy)
          if (read.kind !== "hosting") return { kind: "refused", error: read.refusal.kind.kind === "gone" ? "gone" : "unknown", why: read.refusal.why }
          const garden = standing(input.tendy)
          return answered(picksFor(garden, choices.pinnable(garden, read.hosting.role)))
        }
        if (input.machine !== machine) return { kind: "refused", error: "invalid", why: `this read names ${input.machine}, and it reached ${machine}, which reads only what its own programs offer` }
        if (input.kind === "garden") return answered(picksFor(input.garden, laddersFor(input.garden).map((ladder) => ladder.name)))
        if (registry().role(input.role) === null) return { kind: "refused", error: "unknown", why: `no role is called ${input.role}` }
        const serving = choices.serving(input.parent, input.role)
        return answered(picksFor(input.parent, serving === null ? [] : [serving]))
      }),
      procedure("models.recents", "app", async () => picked.list()),
      procedure("models.recent", "app", async (input) => {
        await picked.note(input)
        return doneOf("kept", `${input.program} ${input.model}`)
      }),
      ...tendyVerbs,
      ...gardenSettings,
      ...terminalVerbs,
      procedure("gate.judge", "tendy", async (input, as, signal): Promise<GateAnswer> => (as.kind === "tendy" ? judged(as.tendy, input, signal) : { kind: "refuse", reason: "the gate judges a Tendy's own call, by the credential its run was given" })),
      procedure("tools.published", "app", async () => looking.published()),
      procedure("tools.call", "tendy", async (input, as, signal) => (as.kind === "tendy" ? running.call(as.tendy, input.call, input.input, signal) : refused("denied", "a tool is called by a Tendy"))),
      procedure("tools.run", "runtime", async (input, as, signal) => (as.kind === "runtime" && as.hand.kind === "tend" ? running.run(input.call, input.input, signal) : refused("denied", RUN_IN_TENDS_HAND))),
      procedure("mail.deliver", "runtime", (input, as) => letters.deliver(handOf(as), input)),
      procedure("waiting.drop", "app", (input) => waits.drop(input.id)),
      reading("files.given", "runtime", async (input, as, signal) => (inTendsHand(as) ? answered(await given.waitFor(input.after, input.waitMs, signal)) : { kind: "refused", error: "invalid", why: GIVES_IN_TENDS_HAND })),
      reading("files.read", "runtime", async (input, as) => {
        if (!inTendsHand(as)) return { kind: "refused", error: "invalid", why: GIVES_IN_TENDS_HAND }
        const piece = await given.read(input.id, input.offset, input.length)
        return piece.kind === "read" ? answered({ data: Buffer.from(piece.bytes).toString("base64") }) : { kind: "refused", error: "invalid", why: piece.why }
      }),
      reading("downloads.list", "app", async () => (shelf === null ? noShelf() : answered(shelf.list()))),
      reading("downloads.retry", "app", async (input) => (shelf === null ? noShelf() : changedRead(await shelf.retry(input.id)))),
      reading("downloads.again", "app", async (input) => (shelf === null ? noShelf() : changedRead(await shelf.again(input.id)))),
  ]
  const neverWritten = (name: KeptName, input: unknown): string | null => (name === "asks.answer" && hiddenAnswer(farListings.asks(), input as Answering) ? HIDDEN_ANSWER : null)
  const tableRoute: RouteOptions = { machine, host: hostOf, keeps, root: roster.root, link: machines.link, linked: machines.reaches, clock: world.clock, ids: world.ids, waits, neverWritten }
  const homeKnownFirst = (handler: Handler): Handler => {
    if (handler.name !== "tendies.startHome") return handler
    return {
      ...handler,
      run: async (input, as, signal) => {
        const on = roster.homeOn()
        return on === null ? handler.run(input, as, signal) : answered(refused("invalid", homeRunsWords(on)))
      },
    }
  }
  const handlers = route(table, tableRoute).map(homeKnownFirst)

  const askedIn = async <N extends ProcedureName>(name: N, input: InputOf<N>, by: Hand, signal: AbortSignal): Promise<Answered<AnswerOf<N>>> => {
    const as = callerOf(by)
    const door = doorOf(handlers, name, as)
    if (door.kind === "open") return (await door.handler.run(input, as, AbortSignal.any([unrouting.signal, signal]))) as Answered<AnswerOf<N>>
    return { kind: "refused", error: "invalid", why: door.kind === "closed" ? door.why : `${name} is not served by this daemon` }
  }

  const asked = <N extends ProcedureName>(name: N, input: InputOf<N>, by: Hand): Promise<Answered<AnswerOf<N>>> => askedIn(name, input, by, unrouting.signal)

  const readOrThrown = <A>(read: Answered<A>): A => {
    if (read.kind === "read") return read.answer
    throw new Error(read.kind === "waits" ? `the link to ${read.machine} gave no answer` : read.why)
  }
  const reaching: Asking = {
    given: async (on, after, waitMs, signal) => readOrThrown(await askedIn("files.given", { machine: on, after, waitMs }, TEND, signal)),
    read: async (on, id, offset, length, signal) => readOrThrown(await askedIn("files.read", { machine: on, id, offset, length }, TEND, signal)).data,
    back: (on, signal) => {
      const reached = machines.link(on as MachineId)
      return reached === null ? whenEnded(signal) : reachedAgain(reached, signal)
    },
  }
  const linksMoved = async (signal: AbortSignal): Promise<void> => {
    const was = machines.reaches().join(" ")
    let seen = changes.sequence()
    let moved = false
    while (!moved && !signal.aborted) {
      const next = await changes.after(seen, signal)
      seen = next ?? seen
      moved = machines.reaches().join(" ") !== was
    }
  }
  const shelf =
    here.kind === "dialing"
      ? downloads({
          world,
          writer,
          root: `${home}/Downloads/Tend`,
          sources: {
            machines: () => [machine, ...machines.reaches()],
            of: (on) => {
              if (on === machine) return localSource(given, world.files)
              return machines.link(on as MachineId) === null ? null : remoteSource(on, reaching, world.files)
            },
          },
          own: (what, work) => ownTask(runtime.scope("runs"), what, report, work),
          log: diagnostics.log,
          report,
          touched: changes.touch,
          rewatch: linksMoved,
        })
      : null

  const peers = { machine, hosts: (tendy: TendyId) => roster.known(tendy), root: roster.root }
  const relayedTo = (to: MachineId): Relayed | null => {
    const relaying = farListings.relayable()
    return relaying === null || relaying.line.machine === to ? null : relaying
  }
  const liveHere = (tendy: TendyId): LiveNext | null => (roster.known(tendy) ? talks.live(tendy) : null)
  const servedBoth: Readonly<Record<string, Procedure>> = {
    [FAR_LIVE]: farLive(liveHere),
    [FAR_LISTED]: async (_by, _input, _signal, from) => {
      const listed = listedAt()
      const entries = new Map(roster.roster().entries.map((entry) => [entry.id, entry]))
      const live = roster.data().tendies.flatMap((one) => {
        const entry = entries.get(one.id)
        return entry === undefined ? [] : [{ ...one, turns: entry.turns, result: entry.result }]
      })
      const values = settings.listing(roster.roster().entries.map((entry) => entry.id))
      const listing = listingOf({ live, archived: roster.archived(), settings: values, asks: asks.open(), drawn: drawing.drawn(), pages: drawing.pages(), threads: commenting.shown(), relayed: relayedTo(from), listed })
      return { kind: "answered", value: listing as unknown as Json }
    },
  }
  const ownProcedures: Readonly<Record<string, Procedure>> =
    here.kind === "dialing"
      ? servedBoth
      : {
          [FAR_BUILD]: async () => ({ kind: "answered", value: buildId }),
          ...servedBoth,
        }
  const listedOn = (tendy: TendyId): readonly MachineId[] => farListings.tendies().filter((one) => one.id === tendy).map((one) => one.machine as MachineId)
  const runsOn = (tendy: TendyId): readonly MachineId[] => [...(roster.known(tendy) ? [machine] : []), ...listedOn(tendy)]
  const applied = appliedOn({ files: world.files, under: `${under}/applied`, report, machine })
  const peersServed = onceStarted(farServed(ownProcedures, forPeers(handlers, { ...peers, keptFor: keptHere }), ticksOf(changes), runsOn, applied, { machine, at: listedAt, caughtUp: farListings.caughtUp }), () => started)

  const farLife = new AbortController()
  runtime.scope("serve").own(() => farLife.abort())
  const far = await serveFar(
    {
      machine,
      credential: handedCredential(here),
      socket: linkSocket,
      served: peersServed,
    },
    world,
    report,
    farLife.signal,
  )
  if (far.kind === "refused") return { kind: "refused", why: `the link socket ${linkSocket}: ${far.why}` }
  if (here.kind === "linked" && far.kind !== "serving") return { kind: "refused", why: `${machine} serves no link to the machine you sit at, so that machine cannot reach it or the Tendies it hosts: ${far.why}` }
  if (far.kind === "serving") upward = far.link
  await machines.start(valueOf(settings.here(MACHINES_LINKED)))

  await steps.next("the socket")
  const startedAt = stampAt(world.clock.now())
  const closing = new AbortController()
  const door = serve({
    health: { status: "ready", instance, build: buildId, startedAt },
    app: hex(app),
    holder: ran.holder,
    procedures: handlers,
    mcp: {
      list: toolsOf,
      call: (tendy, listed, input, signal) => running.call(tendy, listed.call, targetedInput(listed, input), signal),
    },
    data: joinedData,
    live: liveFollow({ local: liveHere, host: hostOf, link: machines.link, ids: world.ids }),
    pulse: changes,
    closing: closing.signal,
    held: diagnostics.held,
    holds: holdDoor(updating, world.clock, closing.signal),
  })
  const listening = await world.sockets.listen(socket, door)
  if (listening.kind === "refused") return { kind: "refused", why: listening.why }
  runtime.scope("serve").own(async () => {
    closing.abort()
    await listening.listener.close()
  })
  await world.files.writePrivate(credential, new TextEncoder().encode(hex(app)))
  asks.resume()
  await steps.next("the revive")
  await shelf?.start()
  ownTask(runtime.scope("serve"), "reviving the Tendies a restart cut off", report, (signal) => reviveCut(roster, automationsFor, world.clock, report, signal))
  ownTask(runtime.scope("serve"), "asking again the calls a link could not carry", report, (signal) => waits.follow(askedAgain(table, tableRoute), signal))
  ownTask(runtime.scope("serve"), "running again the tools' ended hooks that did not finish", report, (signal) => running.endAgain(machines.connected, signal))
  started = true
  catalogued.start()
  changes.touch()
  return { kind: "running", socket, credential, swapped: updating.committed() }
}

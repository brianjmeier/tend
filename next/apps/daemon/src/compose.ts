import { closest, CORE_SOURCES, decodeWith, tendyResult, type TendyResult, type ArchivedLine, type AskId, type ThreadId, type ResultMark, type At, type BuildId, type DaemonReport, SettingId, writeAt, type Answer, type Done, type GateAnswer, type Hand, type InputOf, type AnswerOf, type ProcedureName, type Json, type ProgramCall, type Refusal, type TendyId, type TendyLine, type TendyStart } from "../../../packages/protocol/src/index"
import type { Program } from "../../../packages/programs/src/index"
import { parseRemote, type Repo } from "../../../packages/repo/src/index"
import { admission } from "../../../packages/tend/src/admission"
import { done, queued, refusal as refusalWith, refused, type Refusing } from "../../../packages/tend/src/answers"
import type { SettingDecl } from "../../../packages/tend/src/declare"
import { getTendy, type Gated, type Roster, type RosterEntry } from "../../../packages/tend/src/ports"
import type { SettingValue } from "../../../packages/tend/src/tend"
import { installForHome, type System } from "../../../packages/world/src/install"
import type { Data, Tendy } from "../../../packages/view/src/index"
import type { MachineId, World } from "../../../packages/world/src/index"
import { openAsks, type Asks } from "./asks/index"
import { reviveCut } from "./boot/revive"
import { answerOf, boards, catalogueOf, starterOf, type Place } from "./boards/index"
import { comments } from "./comments/index"
import type { Diagnostics, Stamp } from "./diagnostics/index"
import { draws } from "./draws/index"
import { isolate, type IsolateCommand } from "./isolate/index"
import { listeners, type Listeners } from "./listeners/index"
import type { Link, Served } from "./link/index"
import { loadCode, type Build } from "./loader/index"
import { appliedOn } from "./machines/applied"
import { callerOf, farServed, onceStarted, serveFar, ticksOf, type Procedure } from "./machines/far"
import { byHost, fromHomeOverLink, type Host, type Prepared } from "./machines/forward"
import { endedRefusal } from "./machines/forwarded"
import { beside, joined } from "./machines/joined"
import { FAR_LISTED, listingOf, listings, type FarArchived, type FarArchivedOn, type FarRoot, type FarTendy, type KeptByTendy } from "./machines/listings"
import { placedOn, type PlacedTendy } from "./machines/placed"
import { askedAgain, forPeers, route, type RouteOptions } from "./machines/route"
import { handedCredential, machineOf, machinesHere, type ThisMachine } from "./machines/here"
import { LINKED_SETTING, MACHINES_LINKED } from "./machines/linked"
import { FAR_BUILD } from "./machines/linking"
import { openHere } from "./machines/take-over"
import { openWaits } from "./machines/waiting"
import { mail, type Waited } from "./mail/index"
import { ANYTHING, models, type ModelsOptions } from "./models/index"
import type { Listed, Registry } from "./registry/index"
import { runs, type Helper } from "./runs/index"
import type { Safety } from "./gate/index"
import { runtime as callRuntime, type Runtime } from "./runtime/index"
import { roleBookOf, rosterLookup } from "./runtime/ports"
import type { DaemonRuntime } from "./scope/daemon-runtime"
import { ownTask, type Report } from "./scope/task"
import { doorOf, handOf, procedure, reading, serve, type Handler, type Read as Answered, type ReadError } from "./serve/index"
import { pulse } from "./serve/pulse"
import { declarationsOf, settingsOn, type Declarations, type Scope, type SecretStore } from "./settings/index"
import { holderLine, holderWords, type Holder } from "./state/holder"
import { openWriter } from "./state/index"
import { templates } from "./templates/index"
import { openTendies } from "./tendies/index"
import { placeOf as placeIn } from "./tendies/place"
import { routing } from "./tendies/routing"
import { conversations } from "./turns/index"
import { worktreeActs } from "./worktrees/acts"
import { sweepEvery, worktrees } from "./worktrees/index"

export type Composition = {
  readonly world: World
  readonly runtime: DaemonRuntime
  readonly program: Program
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
  readonly system: System
  readonly models: ModelSettings
  readonly secrets: SecretStore
  readonly buildId: BuildId
  readonly diagnostics: Pick<Diagnostics, "phase" | "held" | "stamps" | "log" | "groups">
}

export type ModelSettings = Pick<ModelsOptions, "ladders" | "fenceOf" | "credentials">

export const NO_MODEL_SETTINGS: ModelSettings = { ladders: () => [], fenceOf: () => ANYTHING, credentials: () => [] }

export type Composed =
  | { readonly kind: "running"; readonly socket: string; readonly credential: string }
  | { readonly kind: "refused"; readonly why: string }

const CREDENTIAL_BYTES = 32

export const GATE_SAFETY = SettingId.spelled("gate.safety")

const TEND_SETTINGS: readonly SettingDecl[] = [{ id: GATE_SAFETY, label: "Safety", default: "reviewing", control: { kind: "select", options: ["reviewing", "yolo"] } }, LINKED_SETTING]

export const safetyOf = (value: SettingValue | null): Safety => ((value?.chosen ?? value?.default) === "yolo" ? "yolo" : "reviewing")

const aboveOf = (roster: Roster, garden: TendyId): readonly TendyId[] => {
  const chain: TendyId[] = []
  let at = getTendy(roster, garden)?.parent ?? null
  while (at !== null && !chain.includes(at)) {
    chain.push(at)
    at = getTendy(roster, at)?.parent ?? null
  }
  return chain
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

export const refusedUnder = async (world: World, under: string, home: string, system: System): Promise<string | null> => {
  if (!under.startsWith("/") || under.split("/").includes("..")) return `--under must be an absolute path with no "..", not ${under}`
  const kept = [`${home}/.config/tend`, installForHome(home, system).dataDir]
  const canonical = await canonicalOf(world, under)
  for (const folder of kept) {
    const real = await canonicalOf(world, folder)
    if (within(trimmed(under), folder) || within(canonical, real)) return `--under ${under} is inside ${folder}, which belongs to the installed app`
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

const callOf =
  (registry: () => Registry): ((programTool: string) => string) =>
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

export const misplacedWhy = (listed: FarTendy, placed: PlacedTendy | null): string | null => (placed !== null && placed.machine !== listed.machine ? `Home placed it on ${placed.machine}` : null)

const markOf = (result: TendyResult | null): ResultMark | null => (result === null ? null : { outcome: result.outcome, at: result.at })

const resultIn = (answer: Answer): TendyResult | null => {
  if (answer.kind !== "done") return null
  const read = decodeWith(tendyResult, answer.done["result"] ?? null)
  return read.kind === "decoded" ? read.value : null
}

const believedEntry = (one: FarRoot): RosterEntry => ({ id: one.id, name: one.name, role: one.role, parent: one.parent, machine: one.machine as MachineId, worktree: null, state: one.state, helping: one.helping, result: markOf(one.result) })

const believedLine = (one: FarTendy): TendyLine => ({ id: one.id, name: one.name, role: one.role, parent: one.parent, machine: one.machine, helping: one.helping, state: one.state, result: markOf(one.result), proposedName: one.proposedName })

const believedTendy = ({ result: _result, ...tendy }: FarTendy): Tendy => tendy

const farArchivedOf = ({ role: _role, parent: _parent, ...line }: ArchivedLine): FarArchived => line

const archivedOf = ({ machine: _machine, ...line }: FarArchivedOn, placed: PlacedTendy): ArchivedLine => ({ ...line, role: placed.role, parent: placed.parent })

const answered = <A>(answer: A): Answered<A> => ({ kind: "read", answer })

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
  const { world, runtime, program, helper, build, report, repo, holder, machine: here, under, code, home, system, models: modelSettings, secrets, buildId, diagnostics } = composition
  const machine = machineOf(here)
  await steps.next("the folder")
  const refusal = await refusedUnder(world, under, home, system)
  if (refusal !== null) return { kind: "refused", why: refusal }
  await madeHere(world, under)
  const trees = worktrees(repo, composition.worktrees)
  if ("kind" in trees) return { kind: "refused", why: trees.why }
  const state = `${under}/state`
  await steps.next("the state document")
  const opened = await openHere(here, () => openWriter(world, state, holderLine(holder), []), world.clock)
  if (opened.kind === "held") return { kind: "refused", why: `${state} is held by ${holderWords(opened.holder)}: another daemon runs on this folder` }
  if (opened.kind === "still-held") return { kind: "refused", why: `${state} is still held by ${holderWords(opened.holder)}, which was asked to stop and did not let go` }
  if (opened.kind === "newer") return { kind: "refused", why: `${state} was written by a newer daemon (state version ${opened.version})` }
  const writer = opened.writer
  let calls: Runtime | null = null
  let schedule: Listeners | null = null
  let asking: Asks | null = null
  let followed: Promise<void> = Promise.resolve()
  let strayed: Promise<void> = Promise.resolve()
  const unrouting = new AbortController()
  runtime.scope("serve").own(async () => {
    unrouting.abort()
    await followed
    await strayed
    schedule?.stop()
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
  const socket = `${under}/tend.sock`
  const credential = `${under}/credentials/app`
  const app = new Uint8Array(CREDENTIAL_BYTES)
  world.random.fill(app)

  const changes = pulse()
  const life = new AbortController()
  runtime.scope("runs").own(() => life.abort())
  const farListings = listings({ writer, clock: world.clock, ids: world.ids, report, touched: changes.touch, stopping: unrouting.signal })
  const notes = placedOn({ writer, report, touched: changes.touch })
  const farLive = (): readonly FarTendy[] => (here.kind === "home" ? farListings.tendies().filter((one) => misplacedWhy(one, notes.of(one.id)) === null) : farListings.tendies())
  const onRosterNotInData = (): readonly FarRoot[] => [...farListings.roots(), ...farLive()]
  const farEntries = (): readonly RosterEntry[] => onRosterNotInData().map(believedEntry)
  const joinedOf = <T extends { readonly id: TendyId; readonly parent: TendyId | null }>(own: readonly T[], far: readonly T[]): readonly T[] => (here.kind === "home" ? joined(own, far) : beside(own, far))
  const notedOn = (tendy: TendyId, machine: MachineId): PlacedTendy | null => {
    const placed = notes.of(tendy)
    return placed !== null && placed.machine === machine ? placed : null
  }
  const farArchive = (): readonly ArchivedLine[] =>
    farListings.archived().flatMap((one) => {
      const placed = notedOn(one.id, one.machine)
      return placed === null ? [] : [archivedOf(one, placed)]
    })
  const judged = async (tendy: TendyId, call: ProgramCall, signal: AbortSignal): Promise<GateAnswer> => {
    const read = gatedOf(call)
    return read.kind === "refused" ? read.answer : running.judge(tendy, read.gated, signal)
  }
  const toolsOf = async (tendy: TendyId): Promise<readonly Listed[]> => {
    const entry = getTendy(roster.roster(), tendy)
    return entry === null ? [] : registry().listing(entry.role)
  }
  let upward: Link | null = null
  let started = false
  const fromPeers: Served = { call: (id, by, procedure, input, signal, from) => peersServed.call(id, by, procedure, input, signal, from), frames: (from, signal) => peersServed.frames(from, signal) }
  const machines = machinesHere(here, { world, report, life: life.signal, listings: farListings, serves: fromPeers, upward: () => upward, build: buildId, log: diagnostics.log })
  const choices = models({ world, writer, ...modelSettings })
  const talks = conversations(world, `${under}/conversations`, callOf(registry), life.signal, changes.touch, async (tendy, to) => {
    const moved = await ran.replace(tendy, to)
    return moved.kind === "launched" ? null : moved.why
  })
  const ran = runs({
    world,
    program,
    scope: runtime.scope("programs"),
    report,
    under,
    socket,
    helper,
    opened: (tendy, _run, running, can) => {
      talks.open(tendy, running, can)
    },
  })
  await steps.next("the Tendies")
  const opening = await openTendies({
    world,
    machine,
    writer,
    registry,
    program: program.name,
    models: choices,
    runs: ran,
    conversations: talks,
    forget: async (tendy) => {
      following.forget(tendy)
      await choices.forget(tendy)
      await settings.forget(tendy)
    },
    elsewhere: farEntries,
    worktrees: trees,
    setting: (garden, id) => settings.read(garden, id),
    touched: changes.touch,
    waiting: (tendy) => (asking === null ? null : asking.waiting(tendy)),
    report,
  })
  if (opening.kind === "refused") return { kind: "refused", why: `${state}: ${opening.why}` }
  const roster = opening.tendies
  await steps.next("the modules")
  ownTask(runtime.scope("runs"), "sweeping worktrees", report, (signal) => sweepEvery(trees, () => roster.roster().entries.map((entry) => entry.id), world.clock, report, signal))
  const joinedRoster = (): Roster => ({ entries: joinedOf(roster.roster().entries, farEntries()) })
  const joinedLines = (): readonly TendyLine[] => joinedOf(roster.lines(), farLive().map(believedLine))
  const placeOf = (tendy: TendyId): Place => roster.boardPlace(tendy)
  const gardenOf = (tendy: TendyId): Place => {
    const own = roster.boardPlace(tendy)
    if (own.kind !== "unknown") return own
    const far = getTendy(joinedRoster(), tendy)
    if (far !== null) return { kind: "here", name: far.name, starter: starterOf(registry().role(far.role)) }
    const ended = farListings.ended(tendy)
    return ended === null || notedOn(tendy, ended.machine) === null ? own : { kind: "ended", name: ended.name }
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
      tendies: joinedOf(own.tendies, farLive().map(believedTendy)),
      asks: [...(asking === null ? [] : asking.open()), ...shownFar(farListings.asks(), (one) => one.from)],
      drawn: [...drawing.drawn(), ...shownFar(farListings.drawn(), (one) => one.by)],
      pages: [...drawing.pages(), ...shownFar(farListings.pages(), (one) => one.tendy)],
      threads: [...commenting.shown(), ...shownFar(farListings.threads(), (one) => one.tendy)],
      published: schedule === null ? [] : schedule.published(),
      waiting: waits.listed(),
    }
  }
  const settingsOpening = await settingsOn({ writer, declarations: () => declarations, above: (garden) => aboveOf(joinedRoster(), garden), home: roster.home, secrets, homeAlone: [MACHINES_LINKED], gardenAlone: [], hosts: (garden) => roster.known(garden), far: (garden) => farListings.settings(garden), touched: changes.touch })
  if (settingsOpening.kind === "refused") return { kind: "refused", why: settingsOpening.why }
  const settings = settingsOpening.settings
  const kept = templates({ writer, catalogue: CORE_SOURCES })
  const layouts = boards({ writer, world, home: roster.home, place: placeOf, catalogue: () => catalogueOf(registry()), touched: changes.touch })
  const commenting = comments({ world, writer, place: placeOf, pages: () => drawing.pages(), mail: (from, to, body, key) => letters.send(from, to, body, key), touched: changes.touch, report })
  const lookup = rosterLookup(joinedRoster, (ref) => roster.ended(ref) || farListings.endedNamed(ref), changes, report)
  const letters = mail({
    world,
    lookup,
    roles: { roles: () => registry().roles().map((info) => info.id) },
    conversations: talks,
    wake: roster.wake,
    asked: async (by, letter) => outcomeIn(await asked("mail.deliver", letter, by)),
    under: `${under}/mail`,
    machine,
    life: life.signal,
    report,
  })
  const tell = async (tendy: TendyId, words: string, key: string): Promise<void> => {
    const told = await letters.send(TEND, tendy, words, key)
    if (told.kind === "refused") throw new Error(told.refusal.why)
  }
  const waits = openWaits({ writer, clock: world.clock, link: machines.link, tell, touched: changes.touch, report })
  const askOpening = await openAsks({ world, writer, lookup, mail: (from, to, body, key) => letters.send(from, to, body, key), touched: changes.touch, report, life: life.signal })
  if (askOpening.kind === "refused") return { kind: "refused", why: `${state}: ${askOpening.why}` }
  const asks = askOpening.asks
  asking = asks
  const following = routing({
    world,
    models: choices,
    turns: talks.events,
    runs: ran,
    conversations: talks,
    roleOf: (tendy) => roster.roster().entries.find((entry) => entry.id === tendy)?.role ?? null,
    report,
  })
  followed = Promise.all([
    following.follow(unrouting.signal).catch((error: unknown) => report("routing Tendies", error)),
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
    registry,
    lookup,
    admit: admission(joinedRoster, () => roleBookOf(registry())),
    turns: talks.events,
    safety: (garden) => safetyOf(settings.read(garden, GATE_SAFETY)),
    writer,
    worktree: worktreeActs(lookup, repo),
    report,
    start: async (by, parent, role, brief, helping) => roster.start({ name: null, role, parent, brief, machine }, by, helping),
    end: async (by, tendy, why) => linkWaited(outcomeIn(await asked("tendies.end", { tendy, why }, by))),
    takeRole: (tendy, role, madeBy) => roster.takeRole({ tendy, role }, { kind: "tendy", tendy }, madeBy),
    leaveResult: (tendy, outcome, words) => roster.leaveResult(tendy, outcome, words),
    proposeName: async (tendy, name) => roster.proposeName(tendy, name),
    resultOf: async (tendy) => {
      const listed = hostOf(tendy).kind === "away" ? farLive().find((one) => one.id === tendy) : undefined
      if (listed === undefined) return roster.resultOf(tendy)
      return listed.result === null ? done("none", `${listed.name} has left no result`) : done("result", listed.result as unknown as Json)
    },
    setting: (garden, id) => settings.secret(id) ?? settings.read(garden, id),
    mail: (from, to, body) => letters.send(from, to, body, null),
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
  })
  calls = running
  const looking = listeners({ world, home: roster.home, registry, lookup, hosts: (tendy) => getTendy(roster.roster(), tendy) !== null, hands: { tool: running.toolHand, tendy: running.tendyHand }, writer, report, tell: (tendy, words) => letters.send(TEND, tendy, words, null), touched: changes.touch, held: diagnostics.held, isolate: isolate(world.processes, composition.isolate) })
  schedule = looking
  loaded.code.watch(() => looking.reload(), loading.signal)

  const writeSetting = async (at: Scope, id: SettingId, path: readonly string[], value: Json | null): Promise<Answer> => {
    if (repositoriesOf(registry()).includes(id)) {
      const refusing = repositoryRefusal(id, writtenValue(settings.read(at.kind === "home" ? roster.home : at.garden, id), path, value))
      if (refusing !== null) return refused("invalid", refusing)
    }
    if (id !== MACHINES_LINKED || at.kind !== "home") return settings.write(at, id, path, value)
    const whole = writtenValue(settings.read(roster.home, id), path, value)
    const refusal = whole === null ? null : machines.refusal(whole)
    if (refusal !== null) return refused("invalid", refusal)
    const written = await settings.write(at, id, path, value)
    if (written.kind !== "done") return written
    const followed = await machines.follow(valueOf(settings.read(roster.home, id)))
    return followed.kind === "refused" ? followed : written
  }

  const tendyVerbs: readonly Handler[] = [
    procedure("tendies.say", "app", (input) => roster.say(input)),
    reading("tendies.transcript", "app", async (input) => (roster.known(input.tendy) ? answered(await talks.pages(input.tendy).page(input.at)) : { kind: "refused", error: "unknown", why: `no Tendy ${input.tendy} is kept here` })),
    procedure("tendies.state", "app", async (input) => roster.state(input.tendy)),
    procedure("tendies.end", "app", (input, as) => roster.end(input.tendy, handOf(as), input.why)),
    procedure("tendies.end", "runtime", (input, as) => roster.end(input.tendy, handOf(as), input.why)),
    procedure("tendies.told", "runtime", async (input, as) => (as.kind === "runtime" && as.hand.kind === "tend" ? roster.told(input.tendy) : untold(`what ${input.tendy} was told is read in Tend's hand alone`))),
    procedure("tendies.stop", "app", (input, as) => roster.stop(input.tendy, handOf(as))),
    procedure("tendies.resume", "app", (input, as) => roster.resume(input.tendy, handOf(as))),
    procedure("tendies.pin", "app", (input, as) => roster.pin(input, handOf(as))),
    procedure("tendies.unpin", "app", (input, as) => roster.unpin(input.tendy, handOf(as))),
    procedure("tendies.rename", "app", (input, as) => roster.rename(input, handOf(as))),
    procedure("tendies.startOver", "app", (input, as) => roster.startOver(input.tendy, handOf(as))),
    procedure("tendies.takeRole", "app", (input, as) => roster.takeRole(input, handOf(as), { kind: "caller" })),
    procedure("tendies.adopt", "app", (input, as) => roster.adopt(input, handOf(as))),
    reading("tendies.hosting", "app", async (input) => {
      const read = roster.hosting(input.tendy)
      if (read.kind === "hosting") return answered(read.hosting)
      return { kind: "refused", error: read.refusal.kind.kind === "gone" ? "gone" : "unknown", why: read.refusal.why }
    }),
    procedure("tendies.keepName", "app", (input) => roster.keepName(input.tendy, PERSON)),
    procedure("tendies.dropName", "app", (input) => roster.dropName(input.tendy, PERSON)),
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
      return answered(await writeSetting(input.tendy === roster.home ? { kind: "home" } : { kind: "garden", garden: input.tendy }, input.id, input.path, input.value))
    }),
  ]

  const hostOf = (tendy: TendyId): Host => {
    const entry = getTendy(joinedRoster(), tendy)
    if (entry !== null) return entry.machine === machine ? { kind: "here" } : { kind: "away", machine: entry.machine }
    const ended = farListings.ended(tendy)
    return ended === null ? { kind: "here" } : { kind: "ended", ...ended }
  }

  const prepare = (start: TendyStart): Prepared => {
    const held = joinedRoster()
    if (getTendy(held, start.parent) === null) return { kind: "refused", refusal: { kind: { kind: "unknown", closest: closest(start.parent, held.entries.map((entry) => entry.id)) }, why: `no Tendy ${start.parent} is on the roster` } }
    const role = registry().role(start.role)
    if (role === null) return { kind: "refused", refusal: { kind: { kind: "unknown", closest: closest(start.role, registry().roles().map((one) => one.id)) }, why: `no role is called ${start.role}` } }
    const place = placeIn(role, start.parent, (garden, id) => settings.read(garden, id), (garden) => (garden === roster.home ? null : getTendy(held, garden)?.name ?? null))
    if (place.kind === "refused") return place
    return { kind: "ready", place }
  }

  const keptHere = (what: KeptByTendy, id: string): TendyId | null => (what === "ask" ? asks.belongsTo(id as AskId) : commenting.belongsTo(id as ThreadId))
  const keeps = (what: KeptByTendy, id: string): MachineId | null => (keptHere(what, id) === null ? farListings.keeping(what, id) : machine)

  const router = byHost({ machine, host: hostOf, link: machines.link, linked: () => machines.links().map((one) => one.machine), prepare, clock: world.clock, ids: world.ids, placed: notes, own: (tendy) => getTendy(roster.roster(), tendy)?.name ?? null, garden: gardenOf, endedAway: async () => {}, report })
  const told = new Set<TendyId>()
  const strayWhy = (one: FarTendy): string => misplacedWhy(one, notes.of(one.id)) ?? "nothing it stands under is on Home's roster"
  const straysTold = async (): Promise<void> => {
    const held = joinedRoster()
    const strays = here.kind === "home" ? farListings.tendies().filter((one) => getTendy(held, one.id) === null) : []
    ;[...told].filter((id) => !strays.some((one) => one.id === id)).forEach((id) => told.delete(id))
    strays
      .filter((one) => !told.has(one.id) && !router.settling(one.machine as MachineId, one.id))
      .forEach((one) => {
        told.add(one.id)
        report(`${one.name} is listed on ${one.machine}, but it is not on Home's roster, so Home does not show it`, new Error(strayWhy(one)))
      })
  }
  strayed = onEachChange(straysTold, unrouting.signal).catch((error: unknown) => report("telling of Tendies another machine lists that are not on Home's roster", error))

  const table: readonly Handler[] = [
    procedure("roles.list", "app", async () => registry().roles()),
      reading("roles.words", "app", async (input) => {
        const role = registry().role(input.role)
        if (role === null) return { kind: "refused", error: "unknown", why: `no role is called ${input.role}: the code folder holds ${registry().roles().map((one) => one.id).join(", ")}` }
        return answered({ tools: role.tools, listens: role.listens.map((one) => one.id) })
      }),
      procedure("settings.list", "app", async () => settings.listed(roster.home)),
      procedure("settings.secret", "app", (input) => settings.keepSecret(input.id, input.value)),
      procedure("machines.links", "app", async () => machines.links()),
      procedure("daemon.report", "app", async () => reportOf(buildId, startedAt, phases(), diagnostics)),
      procedure("machines.press", "app", (input) => machines.press(input)),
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
      procedure("tendies.archived", "app", async () => [...roster.archived(), ...farArchive()].sort((one, other) => other.endedAt.localeCompare(one.endedAt))),
      ...router.archive(roster),
      procedure("asks.list", "app", async () => asks.open()),
      reading("asks.answer", "app", async (input) => {
        const read = await asks.answer(input)
        return read.kind === "answered" ? answered(read.answered) : unread(read.refusal)
      }),
      reading("asks.undo", "app", async (input) => unread(await asks.undo(input.ask))),
      reading("comments.send", "app", async (input) => doneRead(await commenting.deliver(PERSON, input.letter, input.key))),
      reading("comments.reply", "app", async (input) => doneRead(await commenting.reply(PERSON, input.thread, input.body))),
      reading("comments.resolve", "app", async (input) => doneRead(await commenting.resolve(PERSON, input.thread, input.resolved))),
      router.start((input, by) => roster.start(input, by, null)),
      ...tendyVerbs,
      ...gardenSettings,
      procedure("gate.judge", "tendy", async (input, as, signal): Promise<GateAnswer> => (as.kind === "tendy" ? judged(as.tendy, input, signal) : { kind: "refuse", reason: "the gate judges a Tendy's own call, by the credential its run was given" })),
      procedure("tools.published", "app", async () => looking.published()),
      procedure("tools.call", "tendy", async (input, as, signal) => (as.kind === "tendy" ? running.call(as.tendy, input.call, input.input, signal) : refused("denied", "a tool is called by a Tendy"))),
      procedure("mail.deliver", "runtime", (input, as) => letters.deliver(handOf(as), input)),
      procedure("waiting.drop", "app", (input) => waits.drop(input.id)),
  ]
  const tableRoute: RouteOptions = { machine, host: hostOf, keeps, link: machines.link, clock: world.clock, ids: world.ids, answered: router.answered, waits }
  const handlers = route(table, tableRoute)

  const asked = async <N extends ProcedureName>(name: N, input: InputOf<N>, by: Hand): Promise<Answered<AnswerOf<N>>> => {
    const as = callerOf(by)
    const door = doorOf(handlers, name, as)
    if (door.kind === "open") return (await door.handler.run(input, as, unrouting.signal)) as Answered<AnswerOf<N>>
    return { kind: "refused", error: "invalid", why: door.kind === "closed" ? door.why : `${name} is not served by this daemon` }
  }

  const peers = { machine, hosts: (tendy: TendyId) => roster.known(tendy), root: roster.home }
  const servedBoth: Readonly<Record<string, Procedure>> = {
    [FAR_LISTED]: async () => {
      const lines = roster.data().tendies.map((one) => ({ ...one, result: resultIn(roster.resultOf(one.id)) }))
      const { board: _board, ...root } = lines.find((one) => one.id === roster.home)!
      const live = lines.filter((one) => one.parent !== null)
      const values = settings.listing(roster.roster().entries.map((entry) => entry.id))
      const listing = listingOf({ root, live, archived: roster.archived().map(farArchivedOf), settings: values, asks: asks.open(), drawn: drawing.drawn(), pages: drawing.pages(), threads: commenting.shown() })
      return { kind: "answered", value: listing as unknown as Json }
    },
  }
  const ownProcedures: Readonly<Record<string, Procedure>> =
    here.kind === "home"
      ? servedBoth
      : {
          [FAR_BUILD]: async () => ({ kind: "answered", value: buildId }),
          ...fromHomeOverLink(roster),
          ...servedBoth,
        }
  const listedOn = (tendy: TendyId): readonly MachineId[] => [...farListings.roots(), ...farListings.tendies()].filter((one) => one.id === tendy).map((one) => one.machine as MachineId)
  const runsOn = (tendy: TendyId): readonly MachineId[] => [...(roster.known(tendy) ? [machine] : []), ...listedOn(tendy)]
  const peersServed = onceStarted(farServed(ownProcedures, forPeers(handlers, { ...peers, keptFor: keptHere }), ticksOf(changes), runsOn, appliedOn({ files: world.files, under: `${under}/applied`, report })), () => started)

  const farLife = new AbortController()
  runtime.scope("serve").own(() => farLife.abort())
  const far = await serveFar(
    {
      machine,
      credential: handedCredential(here),
      socket: `${under}/link.sock`,
      served: peersServed,
    },
    world,
    report,
    farLife.signal,
  )
  if (far.kind === "refused") return { kind: "refused", why: `the link socket ${under}/link.sock: ${far.why}` }
  if (here.kind === "linked" && far.kind !== "serving") return { kind: "refused", why: `${machine} serves no link to Home, so Home cannot reach it or the Tendies it hosts: ${far.why}` }
  if (far.kind === "serving") upward = far.link
  await machines.start(valueOf(settings.read(roster.home, MACHINES_LINKED)))

  await steps.next("the socket")
  const startedAt = stampAt(world.clock.now())
  const closing = new AbortController()
  const door = serve({
    health: { status: "ready", instance: world.ids.mint(), build: buildId, startedAt },
    app: hex(app),
    holder: ran.holder,
    procedures: handlers,
    mcp: {
      list: toolsOf,
      call: (tendy, call, input, signal) => running.call(tendy, call, input, signal),
    },
    data: joinedData,
    pulse: changes,
    closing: closing.signal,
    held: diagnostics.held,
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
  ownTask(runtime.scope("serve"), "reviving the Tendies a restart cut off", report, (signal) => reviveCut(roster, world.clock, report, signal))
  ownTask(runtime.scope("serve"), "asking again the calls a link could not carry", report, (signal) => waits.follow(askedAgain(table, tableRoute), signal))
  started = true
  changes.touch()
  return { kind: "running", socket, credential }
}

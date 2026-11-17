import { closest, CORE_SOURCES, type ArchivedLine, type ResultMark, type At, type BuildId, type DaemonReport, HOME_MACHINE, SettingId, writeAt, type Answer, type Done, type GateAnswer, type Hand, type Json, type ProgramCall, type Refusal, type TendyId, type TendyHosting, type TendyLine, type TendyStart } from "../../../packages/protocol/src/index"
import type { Program } from "../../../packages/programs/src/index"
import { parseRemote, type Repo } from "../../../packages/repo/src/index"
import { admission } from "../../../packages/tend/src/admission"
import { refused } from "../../../packages/tend/src/answers"
import type { SettingDecl } from "../../../packages/tend/src/declare"
import { getTendy, supervisorsOver, type Gated, type Picks, type Roster, type RosterEntry } from "../../../packages/tend/src/ports"
import type { SettingValue } from "../../../packages/tend/src/tend"
import { installForHome, type System } from "../../../packages/world/src/install"
import type { Data, Tendy } from "../../../packages/view/src/index"
import type { MachineId, World } from "../../../packages/world/src/index"
import { openAsks, type Asks } from "./asks/index"
import { reviveCut } from "./boot/revive"
import { answerOf, boards, catalogueOf, shownBoard, starterOf, type Place } from "./boards/index"
import { comments } from "./comments/index"
import type { Diagnostics, Stamp } from "./diagnostics/index"
import { draws } from "./draws/index"
import { isolate, type IsolateCommand } from "./isolate/index"
import { listeners, type Listeners } from "./listeners/index"
import type { Link, Served } from "./link/index"
import { loadCode, type Build } from "./loader/index"
import { homeServes, toHome, type TendyCalls } from "./machines/calls"
import { farServed, onceStarted, serveFar, ticksOf, type Procedure } from "./machines/far"
import { byHost, fromHomeOverLink, type Host, type Prepared } from "./machines/forward"
import { endedRefusal } from "./machines/forwarded"
import { beside, joined } from "./machines/joined"
import { FAR_LISTED, listings, type FarArchived, type FarArchivedOn, type FarListing, type FarTendy } from "./machines/listings"
import { placedOn, type PlacedTendy } from "./machines/placed"
import { forPeers, route } from "./machines/route"
import { handedCredential, machineOf, machinesHere, type ThisMachine } from "./machines/here"
import { LINKED_SETTING, MACHINES_LINKED } from "./machines/linked"
import { FAR_BUILD } from "./machines/linking"
import { openHere } from "./machines/take-over"
import { toldCalls, toldOverLink } from "./machines/told"
import { homeTurns, spokenHere, turnsOverLink } from "./machines/turns"
import { worktreeCalls, worktreesOverLink } from "./machines/worktree-calls"
import { mail, MAIL_COLLECT, MAIL_DELIVER } from "./mail/index"
import { ANYTHING, models, type ModelsOptions } from "./models/index"
import type { Registry } from "./registry/index"
import { runs, type Helper } from "./runs/index"
import type { Safety } from "./gate/index"
import { runtime as callRuntime, type Runtime } from "./runtime/index"
import { roleBookOf, rosterLookup } from "./runtime/ports"
import type { DaemonRuntime } from "./scope/daemon-runtime"
import { ownTask, type Report } from "./scope/task"
import { handOf, procedure, reading, serve, type Handler, type Read as Answered, type ReadError } from "./serve/index"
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

type FarPlaced = { readonly listed: FarTendy; readonly placed: PlacedTendy }

type Stray = { readonly kind: "stray"; readonly listed: FarTendy; readonly why: string }

export type Paired = { readonly kind: "placed"; readonly listed: FarTendy; readonly placed: PlacedTendy } | Stray

export const pairedWith = (listed: readonly FarTendy[], noteOf: (tendy: TendyId) => PlacedTendy | null): readonly Paired[] =>
  listed.map((one) => {
    const placed = noteOf(one.id)
    if (placed === null) return { kind: "stray", listed: one, why: "Home keeps no note of it" }
    if (placed.machine !== one.machine) return { kind: "stray", listed: one, why: `Home placed it on ${placed.machine}` }
    return { kind: "placed", listed: one, placed }
  })

const entryOf = ({ listed, placed }: FarPlaced): RosterEntry => ({ id: listed.id, name: listed.name, role: placed.role, parent: placed.parent, machine: placed.machine, worktree: null, state: listed.state, helping: null, result: null })

const listedOf = ({ board: _board, ...listed }: Tendy, result: ResultMark | null): FarTendy => ({ ...listed, result })

const believedEntry = (one: FarTendy): RosterEntry => ({ id: one.id, name: one.name, role: one.role, parent: one.parent, machine: one.machine as MachineId, worktree: null, state: one.state, helping: one.helping, result: one.result })

const believedLine = (one: FarTendy): TendyLine => ({ id: one.id, name: one.name, role: one.role, parent: one.parent, machine: one.machine, supervisors: one.supervisors, helping: one.helping, state: one.state, result: one.result, proposedName: one.proposedName })

const believedTendy = ({ result: _result, ...tendy }: FarTendy): Omit<Tendy, "board"> => tendy

const farArchivedOf = ({ role: _role, parent: _parent, ...line }: ArchivedLine): FarArchived => line

const archivedOf = ({ machine: _machine, ...line }: FarArchivedOn, placed: PlacedTendy): ArchivedLine => ({ ...line, role: placed.role, parent: placed.parent })

const lineOf = ({ listed, placed }: FarPlaced): TendyLine => ({ id: listed.id, name: listed.name, role: placed.role, parent: placed.parent, machine: placed.machine, supervisors: placed.supervisors, helping: null, state: listed.state, result: null, proposedName: null })

const answered = <A>(answer: A): Answered<A> => ({ kind: "read", answer })

const errorOf = (refusing: Refusal): ReadError => {
  if (refusing.kind.kind === "gone") return "gone"
  return refusing.kind.kind === "invalid" ? "invalid" : "unknown"
}

const unread = <A>(refusing: Refusal): Answered<A> => ({ kind: "refused", error: errorOf(refusing), why: refusing.why })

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
  let carried: Promise<void> = Promise.resolve()
  let helped: Promise<void> = Promise.resolve()
  let strayed: Promise<void> = Promise.resolve()
  const unrouting = new AbortController()
  runtime.scope("serve").own(async () => {
    unrouting.abort()
    await followed
    await carried
    await helped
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
  const farListings = listings({ writer, clock: world.clock, report, touched: changes.touch, stopping: unrouting.signal })
  const notes = placedOn({ writer, report, touched: changes.touch })
  const farPaired = (): readonly Paired[] => (here.kind === "home" ? pairedWith(farListings.tendies(), notes.of) : [])
  const believed = (): readonly FarTendy[] => (here.kind === "home" ? [] : farListings.tendies())
  const farPlaced = (): readonly FarPlaced[] => farPaired().flatMap((one) => (one.kind === "placed" ? [one] : []))
  const farStrays = (): readonly Stray[] => farPaired().flatMap((one) => (one.kind === "stray" ? [one] : []))
  const notedEntries = (): readonly RosterEntry[] => farPlaced().map(entryOf)
  const farEntries = (): readonly RosterEntry[] => [...notedEntries(), ...believed().map(believedEntry)]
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
  const strayName = (tendy: TendyId): string | null => farStrays().find((one) => one.listed.id === tendy)?.listed.name ?? null
  const local: TendyCalls = {
    call: (tendy, call, signal) => running.call(tendy, call.call, call.input, signal),
    judge: async (tendy, call, signal) => {
      const read = gatedOf(call)
      return read.kind === "refused" ? read.answer : running.judge(tendy, read.gated, signal)
    },
    tools: async (tendy) => {
      const entry = getTendy(joinedRoster(), tendy)
      return entry === null ? [] : registry().listing(entry.role)
    },
  }
  let upward: Link | null = null
  let started = false
  const fromPeers: Served = { call: (by, procedure, input, signal, from) => peersServed.call(by, procedure, input, signal, from), frames: (from, signal) => peersServed.frames(from, signal) }
  const machines = machinesHere(here, { world, report, life: life.signal, listings: farListings, serves: fromPeers, upward: () => upward, build: buildId, log: diagnostics.log })
  const choices = models({ world, writer, ...modelSettings })
  const talks = conversations(world, `${under}/conversations`, callOf(registry), life.signal, changes.touch, async (tendy, to) => {
    const moved = await ran.replace(tendy, to)
    return moved.kind === "launched" ? null : moved.why
  })
  const spokenTo = spokenHere(talks.events, report, life.signal)
  const heardTurns = homeTurns({ own: talks.events, host: (tendy) => hostOf(tendy), link: (to) => machines.link(to), clock: world.clock, signal: unrouting.signal })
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
    elsewhere: notedEntries,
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
  const joinedLines = (): readonly TendyLine[] => joinedOf(roster.lines(), [...farPlaced().map(lineOf), ...believed().map(believedLine)])
  const placeOf = (tendy: TendyId): Place => {
    const own = roster.boardPlace(tendy)
    if (own.kind !== "unknown") return own
    const far = getTendy(joinedRoster(), tendy)
    if (far !== null) return { kind: "here", name: far.name, starter: starterOf(registry().role(far.role)) }
    const ended = farListings.ended(tendy)
    return ended === null || notedOn(tendy, ended.machine) === null ? own : { kind: "ended", name: ended.name }
  }
  const drawing = draws({ writer, place: placeOf, live: () => joinedRoster().entries.map((entry) => entry.id), touched: changes.touch, report })
  const farShown = (): readonly Tendy[] => [
    ...farPlaced().map((one) => ({ ...one.listed, ...lineOf(one), board: shownBoard(writer.doc(), one.listed.id, starterOf(registry().role(one.placed.role))) })),
    ...believed().map((one) => ({ ...believedTendy(one), board: shownBoard(writer.doc(), one.id, starterOf(registry().role(one.role))) })),
  ]
  const joinedData = (): Data => {
    const own = roster.data()
    return { ...own, tendies: joinedOf(own.tendies, farShown()), asks: asking === null ? [] : asking.open(), drawn: drawing.drawn(), pages: drawing.pages(), threads: commenting.shown(), published: schedule === null ? [] : schedule.published() }
  }
  const joinedPicks = (): Picks => new Map([...roster.picks(), ...farPlaced().filter((one) => one.placed.supervisors.length > 0).map((one) => [one.listed.id, one.placed.supervisors] as const)])
  const settingsOpening = await settingsOn({ writer, declarations: () => declarations, above: (garden) => aboveOf(joinedRoster(), garden), home: roster.home, secrets, homeAlone: [MACHINES_LINKED], gardenAlone: [GATE_SAFETY], hosts: (garden) => roster.known(garden), far: (garden) => farListings.settings(garden), touched: changes.touch })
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
    links: here.kind === "home" ? machines.link : () => null,
    writer,
    under: `${under}/mail`,
    machine,
    home: HOME_MACHINE as MachineId,
    life: life.signal,
    report,
  })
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
  carried = letters.courier(unrouting.signal).catch((error: unknown) => report("carrying mail", error))
  const farHelpersEnd = async (): Promise<void> => {
    const left = roster.roster().entries.flatMap((helper) => {
      const gone = helper.helping === null || helper.parent === null ? null : farListings.ended(helper.parent)
      return gone === null ? [] : [{ helper, gone }]
    })
    for (const { helper, gone } of left) {
      const ended = await roster.end(helper.id, TEND, `${gone.name}, which it helped in, ended`)
      if (ended.kind === "refused") report(`ending ${helper.name}, a helper of ${helper.helping} in ${gone.name}'s garden, after ${gone.name} ended on ${gone.machine}`, new Error(ended.refusal.why))
    }
  }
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
  if (here.kind === "home") helped = onEachChange(farHelpersEnd, unrouting.signal).catch((error: unknown) => report("ending the helpers of Tendies that ended on another machine", error))
  const acts = worktreeActs(lookup, repo)
  const running = callRuntime({
    world,
    registry,
    lookup,
    picks: joinedPicks,
    admit: admission(joinedRoster, () => roleBookOf(registry())),
    turns: heardTurns,
    safety: (garden) => safetyOf(settings.read(garden, GATE_SAFETY)),
    writer,
    worktree: worktreeCalls({ host: (tendy) => hostOf(tendy), here: acts, link: (to) => machines.link(to), clock: world.clock }),
    report,
    start: async (by, parent, role, brief, helping) => {
      const at = hostOf(by.kind === "tendy" ? by.tendy : parent)
      if (at.kind === "ended") return { kind: "refused", refusal: endedRefusal(at.name, at.machine) }
      if (at.kind === "here" || helping !== null) return roster.start({ name: null, role, parent, brief, machine }, by, helping)
      return router.startAway(at.machine, { name: null, role, parent, brief, machine: at.machine }, by, unrouting.signal)
    },
    end: async (by, tendy, why) => {
      const at = hostOf(tendy)
      if (at.kind === "ended") return { kind: "refused", refusal: endedRefusal(at.name, at.machine) }
      return at.kind === "here" ? roster.end(tendy, by, why) : router.endAway(at.machine, tendy, by, why, unrouting.signal)
    },
    takeRole: (tendy, role, madeBy) => roster.takeRole({ tendy, role }, { kind: "tendy", tendy }, madeBy),
    leaveResult: (tendy, outcome, words) => roster.leaveResult(tendy, outcome, words),
    proposeName: async (tendy, name) => {
      const at = hostOf(tendy)
      return at.kind === "away" ? refused("unreachable", `${getTendy(joinedRoster(), tendy)?.name ?? tendy} runs on ${at.machine}, and a name is not proposed across machines yet`) : roster.proposeName(tendy, name)
    },
    resultOf: async (tendy) => {
      const at = hostOf(tendy)
      return at.kind === "away" ? refused("unreachable", `${getTendy(joinedRoster(), tendy)?.name ?? tendy} runs on ${at.machine}, and a result is not read across machines yet`) : roster.resultOf(tendy)
    },
    setting: (garden, id) => settings.secret(id) ?? settings.read(garden, id),
    mail: (from, to, body) => letters.send(from, to, body, null),
    told: toldCalls({ host: (tendy) => hostOf(tendy), here: roster, link: (to) => machines.link(to), clock: world.clock, signal: unrouting.signal }).told,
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
  if (here.kind === "home") {
    const looking = listeners({ world, home: roster.home, registry, lookup, picks: joinedPicks, hands: { tool: running.toolHand, tendy: running.tendyHand, supervisor: running.supervisorHand }, writer, report, tell: (tendy, words) => letters.send(TEND, tendy, words, null), touched: changes.touch, held: diagnostics.held, isolate: isolate(world.processes, composition.isolate) })
    schedule = looking
    loaded.code.watch(() => looking.reload(), loading.signal)
  }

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

  const supervised = (tendy: TendyId): boolean => supervisorsOver(joinedRoster(), joinedPicks(), tendy).length > 0

  const tendyVerbs: readonly Handler[] = [
    procedure("tendies.say", "app", (input) => roster.say(input)),
    reading("tendies.transcript", "app", async (input) => (roster.known(input.tendy) ? answered(await talks.pages(input.tendy).page(input.at)) : { kind: "refused", error: "unknown", why: `no Tendy ${input.tendy} is kept here` })),
    procedure("tendies.state", "app", async (input) => roster.state(input.tendy)),
    procedure("tendies.end", "app", (input, as) => roster.end(input.tendy, handOf(as), input.why)),
    procedure("tendies.stop", "app", (input, as) => roster.stop(input.tendy, handOf(as))),
    procedure("tendies.resume", "app", (input, as) => roster.resume(input.tendy, handOf(as))),
    procedure("tendies.pin", "app", (input, as) => roster.pin(input, handOf(as))),
    procedure("tendies.unpin", "app", (input, as) => roster.unpin(input.tendy, handOf(as))),
    procedure("tendies.supervise", "app", (input) => roster.supervise(input)),
    procedure("tendies.rename", "app", (input, as) => roster.rename(input, handOf(as))),
    procedure("tendies.startOver", "app", (input, as) => roster.startOver(input.tendy, handOf(as))),
    procedure("tendies.takeRole", "app", (input, as) => roster.takeRole(input, handOf(as), { kind: "caller" })),
    procedure("tendies.adopt", "app", (input, as) => roster.adopt(input, handOf(as))),
    reading("tendies.hosting", "app", async (input) => {
      const read = roster.hosting(input.tendy)
      if (read.kind === "hosting") return answered({ ...read.hosting, supervised: supervised(input.tendy) })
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

  const router = byHost({ machine, host: hostOf, link: machines.link, linked: () => machines.links().map((one) => one.machine), prepare, clock: world.clock, placed: notes, own: (tendy) => getTendy(roster.roster(), tendy)?.name ?? null, supervisedBy: (role) => registry().role(role)?.supervisedBy ?? [], garden: placeOf, endedAway: async () => {}, supervised, report })
  const told = new Set<TendyId>()
  const straysTold = async (): Promise<void> => {
    const strays = farStrays()
    ;[...told].filter((id) => !strays.some((one) => one.listed.id === id)).forEach((id) => told.delete(id))
    strays
      .filter((one) => !told.has(one.listed.id) && !router.settling(one.listed.machine as MachineId, one.listed.id))
      .forEach((one) => {
        told.add(one.listed.id)
        report(`${one.listed.name} is listed on ${one.listed.machine}, but Home never placed it there, so it is not on Home's roster and its calls are refused`, new Error(one.why))
      })
  }
  strayed = onEachChange(straysTold, unrouting.signal).catch((error: unknown) => report("telling of Tendies another machine lists that Home never placed", error))

  const handlers = route(
    [
      procedure("roles.list", "app", async () => registry().roles()),
      reading("roles.words", "app", async (input) => {
        const role = registry().role(input.role)
        if (role === null) return { kind: "refused", error: "unknown", why: `no role is called ${input.role}: the code folder holds ${registry().roles().map((one) => one.id).join(", ")}` }
        return answered({ tools: role.tools, listens: role.listens.map((one) => one.id), supervises: role.supervises.map((one) => one.id) })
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
      procedure("gate.judge", "tendy", async (input, as, signal): Promise<GateAnswer> => (as.kind === "tendy" ? calling.judge(as.tendy, input, signal) : { kind: "refuse", reason: "the gate judges a Tendy's own call, by the credential its run was given" })),
      procedure("tools.published", "app", async () => (schedule === null ? [] : schedule.published())),
      procedure("tools.call", "tendy", async (input, as, signal) => (as.kind === "tendy" ? calling.call(as.tendy, input, signal) : refused("denied", "a tool is called by a Tendy"))),
    ],
    { machine, host: hostOf, link: machines.link, clock: world.clock, answered: router.answered },
  )

  const listedHere: Readonly<Record<string, Procedure>> = {
    [FAR_LISTED]: async () => {
      const lines = roster.lines()
      const live = roster.data().tendies.filter((one) => one.parent !== null).map((one) => listedOf(one, lines.find((line) => line.id === one.id)?.result ?? null))
      const values = settings.listing(roster.roster().entries.map((entry) => entry.id))
      return { kind: "answered", value: { live, archived: roster.archived().map(farArchivedOf), settings: values } satisfies FarListing as unknown as Json }
    },
  }
  const ownProcedures: Readonly<Record<string, Procedure>> =
    here.kind === "home"
      ? { ...homeServes(() => joinedRoster(), local, strayName, (tendy, count) => heardTurns.spoken(tendy, count)), ...listedHere }
      : {
          [MAIL_DELIVER]: async (by, input) => ({ kind: "answered", value: await letters.deliver(by, input) }),
          [MAIL_COLLECT]: async (by, input) => ({ kind: "answered", value: await letters.collect(by, input) }),
          ...listedHere,
          [FAR_BUILD]: async () => ({ kind: "answered", value: buildId }),
          ...fromHomeOverLink(roster),
          ...worktreesOverLink(acts),
          ...toldOverLink(roster),
          ...turnsOverLink(talks.events),
        }
  const peersServed = onceStarted(farServed(ownProcedures, forPeers(handlers, { machine, hosts: (tendy) => roster.known(tendy), root: roster.home }), ticksOf(changes)), () => started)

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
  if (here.kind === "linked" && far.kind !== "serving") return { kind: "refused", why: `${machine} serves no link to Home, so its Tendies' calls reach nothing: ${far.why}` }
  if (far.kind === "serving") upward = far.link
  const calling: TendyCalls = far.kind === "serving" && here.kind === "linked" ? toHome(far.home, spokenTo) : local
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
      list: (tendy) => calling.tools(tendy),
      call: (tendy, call, input, signal) => calling.call(tendy, { call, input }, signal),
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
  started = true
  changes.touch()
  return { kind: "running", socket, credential }
}

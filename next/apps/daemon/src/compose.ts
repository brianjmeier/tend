import { closest, CORE_SOURCES, HOME_MACHINE, SettingId, writeAt, type Answer, type GateAnswer, type Hand, type Json, type ListedSetting, type ProgramCall, type TendyId } from "../../../packages/protocol/src/index"
import type { Program } from "../../../packages/programs/src/index"
import type { Repo } from "../../../packages/repo/src/index"
import { admission } from "../../../packages/tend/src/admission"
import { refused } from "../../../packages/tend/src/answers"
import type { SettingDecl } from "../../../packages/tend/src/declare"
import { getTendy, type Gated, type Roster } from "../../../packages/tend/src/ports"
import type { SettingValue } from "../../../packages/tend/src/tend"
import { installForHome, type System } from "../../../packages/world/src/install"
import type { MachineId, World } from "../../../packages/world/src/index"
import { loadCode, type Build } from "./loader/index"
import { farServed, serveFar } from "./machines/far"
import { handedCredential, machineOf, machinesHere, type ThisMachine } from "./machines/here"
import { LINKED_SETTING, MACHINES_LINKED } from "./machines/linked"
import { openHere } from "./machines/take-over"
import { mail, MAIL_COLLECT, MAIL_DELIVER } from "./mail/index"
import { ANYTHING, models, type ModelsOptions } from "./models/index"
import type { Registry } from "./registry/index"
import { runs, type Helper } from "./runs/index"
import type { Safety } from "./gate/index"
import { runtime as callRuntime, type Runtime } from "./runtime/index"
import { roleBookOf, rosterLookup } from "./runtime/ports"
import type { DaemonRuntime } from "./scope/daemon-runtime"
import type { Report } from "./scope/task"
import { procedure, reading, serve } from "./serve/index"
import { pulse } from "./serve/pulse"
import { declarationsOf, settingsOn, type Declarations, type Listed, type Scope, type SecretStore } from "./settings/index"
import { holderLine, holderWords, type Holder } from "./state/holder"
import { openWriter } from "./state/index"
import { templates } from "./templates/index"
import { openTendies } from "./tendies/index"
import { routing } from "./tendies/routing"
import { conversations } from "./turns/index"

export type Composition = {
  readonly world: World
  readonly runtime: DaemonRuntime
  readonly program: Program
  readonly helper: Helper
  readonly build: Build
  readonly report: Report
  readonly repo: Repo
  readonly holder: Holder
  readonly machine: ThisMachine
  readonly under: string
  readonly code: string
  readonly home: string
  readonly system: System
  readonly models: ModelSettings
  readonly secrets: SecretStore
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

const onWire = (listed: Listed): ListedSetting => ({ setting: listed.setting, chosen: listed.chosen })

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
  return null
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

const valueOf = (read: SettingValue | null): Json => (read === null ? {} : (read.chosen ?? read.default))

const writtenValue = (read: SettingValue | null, path: readonly string[], value: Json | null): Json | null => {
  if (path.length === 0) return value ?? read?.default ?? null
  return writeAt(valueOf(read), path, value ?? null)
}

const NO_FRAMES = async function* () {}

export const compose = async (composition: Composition): Promise<Composed> => {
  const { world, runtime, program, helper, build, report, repo, holder, machine: here, under, code, home, system, models: modelSettings, secrets } = composition
  const machine = machineOf(here)
  const refusal = await refusedUnder(world, under, home, system)
  if (refusal !== null) return { kind: "refused", why: refusal }
  const state = `${under}/state`
  const opened = await openHere(here, () => openWriter(world, state, holderLine(holder), []), world.clock)
  if (opened.kind === "held") return { kind: "refused", why: `${state} is held by ${holderWords(opened.holder)}: another daemon runs on this folder` }
  if (opened.kind === "still-held") return { kind: "refused", why: `${state} is still held by ${holderWords(opened.holder)}, which was asked to stop and did not let go` }
  if (opened.kind === "newer") return { kind: "refused", why: `${state} was written by a newer daemon (state version ${opened.version})` }
  const writer = opened.writer
  let calls: Runtime | null = null
  let followed: Promise<void> = Promise.resolve()
  let carried: Promise<void> = Promise.resolve()
  const unrouting = new AbortController()
  runtime.scope("serve").own(async () => {
    unrouting.abort()
    await followed
    await carried
    await calls?.stop()
    await writer.close()
  })
  const loading = new AbortController()
  runtime.scope("serve").own(() => loading.abort())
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
  const machines = machinesHere(here, { world, report, life: life.signal })
  const choices = models({ world, writer, ...modelSettings })
  const talks = conversations(world, `${under}/conversations`, callOf(registry), life.signal, changes.touch, async (tendy, to) => {
    const moved = await ran.replace(tendy, to)
    return moved.kind === "launched" ? null : moved.why
  })
  const ran = runs({
    world,
    program,
    scope: runtime.scope("runs"),
    report,
    under,
    socket,
    helper,
    opened: (tendy, _run, running, can) => {
      talks.open(tendy, running, can)
    },
  })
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
    touched: changes.touch,
    report,
  })
  if (opening.kind === "refused") return { kind: "refused", why: `${state}: ${opening.why}` }
  const roster = opening.tendies
  const settings = settingsOn({ writer, declarations: () => declarations, above: (garden) => aboveOf(roster.roster(), garden), home: roster.home, secrets, homeAlone: [MACHINES_LINKED], gardenAlone: [GATE_SAFETY] })
  const kept = templates({ writer, catalogue: CORE_SOURCES })
  const lookup = rosterLookup(roster.roster, roster.ended, changes, report)
  const letters = mail({
    world,
    lookup,
    roles: { roles: () => registry().roles().map((info) => info.id) },
    conversations: talks,
    wake: roster.wake,
    links: machines.link,
    writer,
    under: `${under}/mail`,
    machine,
    home: HOME_MACHINE as MachineId,
    life: life.signal,
    report,
  })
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
  const running = callRuntime({
    world,
    machine,
    registry,
    lookup,
    picks: roster.picks,
    admit: admission(roster.roster, () => roleBookOf(registry())),
    turns: talks.events,
    safety: (garden) => safetyOf(settings.read(garden, GATE_SAFETY)),
    writer,
    repo,
    report,
    start: (by, parent, role, brief) => roster.start({ role, parent, brief, machine }, by),
    end: (by, tendy) => roster.end(tendy, by),
    setting: (garden, id) => settings.read(garden, id),
    mail: (from, to, body) => letters.send(from, to, body, null),
  })
  calls = running

  const writeSetting = async (at: Scope, id: SettingId, path: readonly string[], value: Json | null): Promise<Answer> => {
    if (id !== MACHINES_LINKED || at.kind !== "home") return settings.write(at, id, path, value)
    const whole = writtenValue(settings.read(roster.home, id), path, value)
    const refusal = whole === null ? null : machines.refusal(whole)
    if (refusal !== null) return refused("invalid", refusal)
    const written = await settings.write(at, id, path, value)
    if (written.kind !== "done") return written
    const followed = await machines.follow(valueOf(settings.read(roster.home, id)))
    return followed.kind === "refused" ? followed : written
  }

  const farLife = new AbortController()
  runtime.scope("serve").own(() => farLife.abort())
  const far = await serveFar(
    {
      machine,
      credential: handedCredential(here),
      socket: `${under}/link.sock`,
      served: farServed({
        [MAIL_DELIVER]: async (by, input) => ({ kind: "answered", value: await letters.deliver(by, input) }),
        [MAIL_COLLECT]: async (by, input) => ({ kind: "answered", value: await letters.collect(by, input) }),
      }, NO_FRAMES),
    },
    world,
    report,
    farLife.signal,
  )
  if (far.kind === "refused") return { kind: "refused", why: `the link socket ${under}/link.sock: ${far.why}` }
  await machines.start(valueOf(settings.read(roster.home, MACHINES_LINKED)))

  const closing = new AbortController()
  const door = serve({
    instance: world.ids.mint(),
    app: hex(app),
    holder: ran.holder,
    procedures: [
      procedure("roles.list", "app", async () => registry().roles()),
      procedure("settings.list", "app", async () => settings.listed(roster.home).map(onWire)),
      procedure("tendies.settings", "app", async (input) => (getTendy(roster.roster(), input.tendy) === null ? [] : settings.listed(input.tendy).map(onWire))),
      procedure("settings.secret", "app", (input) => settings.keepSecret(input.id, input.value)),
      procedure("settings.write", "app", async (input) => {
        const listed = roster.roster().entries
        if (getTendy(roster.roster(), input.tendy) === null) return refused({ kind: "unknown", closest: closest(input.tendy, listed.map((entry) => entry.id)) }, `no Tendy ${input.tendy} is on the roster`)
        return writeSetting(input.tendy === roster.home ? { kind: "home" } : { kind: "garden", garden: input.tendy }, input.id, input.path, input.value)
      }),
      procedure("machines.links", "app", async () => machines.links()),
      procedure("machines.press", "app", (input) => machines.press(input)),
      procedure("templates.list", "app", async () => kept.list()),
      procedure("templates.write", "app", (input) => kept.write(input.template, PERSON)),
      procedure("tendies.list", "app", async () => roster.lines()),
      procedure("tendies.start", "app", (input) => roster.start(input, PERSON)),
      procedure("tendies.end", "app", (input) => roster.end(input.tendy, PERSON)),
      procedure("tendies.say", "app", (input) => roster.say(input)),
      procedure("tendies.transcript", "app", (input) => talks.pages(input.tendy).page(input.at)),
      procedure("tendies.state", "app", async (input) => roster.state(input.tendy)),
      procedure("tendies.supervise", "app", (input) => roster.supervise(input)),
      procedure("tendies.pin", "app", (input) => roster.pin(input, PERSON)),
      procedure("tendies.unpin", "app", (input) => roster.unpin(input.tendy, PERSON)),
      reading("tendies.hosting", "app", async (input) => {
        const read = roster.hosting(input.tendy)
        if (read.kind === "hosting") return { kind: "read", answer: read.hosting }
        return { kind: "refused", error: read.refusal.kind.kind === "gone" ? "gone" : "unknown", why: read.refusal.why }
      }),
      procedure("tendies.stop", "app", (input) => roster.stop(input.tendy, PERSON)),
      procedure("tendies.resume", "app", (input) => roster.resume(input.tendy, PERSON)),
      procedure("gate.judge", "tendy", async (input, as, signal): Promise<GateAnswer> => {
        if (as.kind !== "tendy") return { kind: "refuse", reason: "the gate judges a Tendy's own call, by the credential its run was given" }
        const read = gatedOf(input)
        return read.kind === "refused" ? read.answer : running.judge(as.tendy, read.gated, signal)
      }),
      procedure("tools.call", "tendy", async (input, as, signal) => (as.kind === "tendy" ? running.call(as.tendy, input.call, input.input, signal) : refused("denied", "a tool is called by a Tendy"))),
    ],
    mcp: {
      list: (tendy) => {
        const entry = roster.roster().entries.find((one) => one.id === tendy)
        return entry === undefined ? [] : registry().listing(entry.role)
      },
      call: (tendy, call, input, signal) => running.call(tendy, call, input, signal),
    },
    data: roster.data,
    pulse: changes,
    closing: closing.signal,
  })
  const listening = await world.sockets.listen(socket, door)
  if (listening.kind === "refused") return { kind: "refused", why: listening.why }
  runtime.scope("serve").own(async () => {
    closing.abort()
    await listening.listener.close()
  })
  await world.files.writePrivate(credential, new TextEncoder().encode(hex(app)))
  return { kind: "running", socket, credential }
}

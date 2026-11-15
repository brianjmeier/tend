import type { Program } from "../../../packages/programs/src/index"
import type { Repo } from "../../../packages/repo/src/index"
import { admission } from "../../../packages/tend/src/admission"
import { refused } from "../../../packages/tend/src/answers"
import { installForHome, type System } from "../../../packages/world/src/install"
import { localMachine, type World } from "../../../packages/world/src/index"
import { loadCode, type Build } from "./loader/index"
import type { Registry } from "./registry/index"
import { runs, type Helper } from "./runs/index"
import type { Safety } from "./gate/index"
import { runtime as callRuntime, type Runtime } from "./runtime/index"
import { roleBookOf, rosterLookup } from "./runtime/ports"
import type { DaemonRuntime } from "./scope/daemon-runtime"
import type { Report } from "./scope/task"
import { procedure, serve } from "./serve/index"
import { pulse } from "./serve/pulse"
import { openWriter } from "./state/index"
import { tendies } from "./tendies/index"
import { conversations } from "./turns/index"

export type Composition = {
  readonly world: World
  readonly runtime: DaemonRuntime
  readonly program: Program
  readonly helper: Helper
  readonly build: Build
  readonly report: Report
  readonly repo: Repo
  readonly holder: string
  readonly under: string
  readonly code: string
  readonly home: string
  readonly system: System
}

export type Composed =
  | { readonly kind: "running"; readonly socket: string; readonly credential: string }
  | { readonly kind: "refused"; readonly why: string }

const CREDENTIAL_BYTES = 32

const reviewing = (): Safety => "reviewing"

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

export const compose = async (composition: Composition): Promise<Composed> => {
  const { world, runtime, program, helper, build, report, repo, holder, under, code, home, system } = composition
  const refusal = await refusedUnder(world, under, home, system)
  if (refusal !== null) return { kind: "refused", why: refusal }
  const state = `${under}/state`
  const opened = await openWriter(world, state, holder, [])
  if (opened.kind === "held") return { kind: "refused", why: `${state} is held by ${opened.holder}: another daemon runs on this folder` }
  if (opened.kind === "newer") return { kind: "refused", why: `${state} was written by a newer daemon (state version ${opened.version})` }
  const writer = opened.writer
  let calls: Runtime | null = null
  runtime.scope("serve").own(async () => {
    await calls?.stop()
    await writer.close()
  })
  const loading = new AbortController()
  runtime.scope("serve").own(() => loading.abort())
  const loaded = await loadCode(world, build, code, loading.signal)
  if (loaded.kind === "refused") return { kind: "refused", why: loaded.why }
  const registry = (): Registry => loaded.code.now()
  const socket = `${under}/tend.sock`
  const credential = `${under}/credentials/app`
  const app = new Uint8Array(CREDENTIAL_BYTES)
  world.random.fill(app)

  const changes = pulse()
  const life = new AbortController()
  runtime.scope("runs").own(() => life.abort())
  const talks = conversations(world, `${under}/conversations`, callOf(registry), life.signal, changes.touch)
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
  const roster = tendies({ world, registry, runs: ran, conversations: talks, touched: changes.touch })
  const running = callRuntime({
    world,
    registry,
    lookup: rosterLookup(roster.roster, changes, report),
    picks: roster.picks,
    admit: admission(roster.roster, () => roleBookOf(registry())),
    turns: talks.events,
    safety: reviewing,
    writer,
    repo,
    report,
    start: (by, role, brief) => roster.start({ role, parent: by, brief, machine: localMachine() }),
  })
  calls = running

  const closing = new AbortController()
  const door = serve({
    instance: world.ids.mint(),
    app: hex(app),
    holder: ran.holder,
    procedures: [
      procedure("roles.list", "app", async () => registry().roles()),
      procedure("tendies.list", "app", async () => roster.lines()),
      procedure("tendies.start", "app", (input) => roster.start(input)),
      procedure("tendies.say", "app", (input) => roster.say(input)),
      procedure("tendies.transcript", "app", (input) => talks.pages(input.tendy).page(input.at)),
      procedure("tendies.state", "app", async (input) => roster.state(input.tendy)),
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

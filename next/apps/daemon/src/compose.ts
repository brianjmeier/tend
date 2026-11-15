import type { Program } from "../../../packages/programs/src/index"
import { done } from "../../../packages/tend/src/answers"
import { installForHome, type System } from "../../../packages/world/src/install"
import type { World } from "../../../packages/world/src/index"
import { loadRegistry, type Load, type Registry } from "./registry/index"
import { runs, type Helper } from "./runs/index"
import { runtime as callRuntime } from "./runtime/index"
import type { DaemonRuntime } from "./scope/daemon-runtime"
import type { Report } from "./scope/task"
import { procedure, serve } from "./serve/index"
import { pulse } from "./serve/pulse"
import { tendies } from "./tendies/index"
import { turns } from "./turns/index"

export type Composition = {
  readonly world: World
  readonly runtime: DaemonRuntime
  readonly program: Program
  readonly helper: Helper
  readonly load: Load
  readonly report: Report
  readonly under: string
  readonly code: string
  readonly home: string
  readonly system: System
}

export type Composed =
  | { readonly kind: "running"; readonly socket: string; readonly credential: string }
  | { readonly kind: "refused"; readonly why: string }

const CREDENTIAL_BYTES = 32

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

const callOf = (registry: Registry): ((programTool: string) => string) => {
  const listed = registry.roles().flatMap((role) => registry.listing(role.id))
  return (programTool) => listed.find((one) => programTool === one.mcp || programTool.endsWith(`__${one.mcp}`))?.call ?? programTool
}

export const compose = async (composition: Composition): Promise<Composed> => {
  const { world, runtime, program, helper, load, report, under, code, home, system } = composition
  const refusal = await refusedUnder(world, under, home, system)
  if (refusal !== null) return { kind: "refused", why: refusal }
  const loaded = await loadRegistry(world.files, load, code)
  if (loaded.kind === "refused") return { kind: "refused", why: loaded.why }
  const { registry } = loaded
  const socket = `${under}/tend.sock`
  const credential = `${under}/credentials/app`
  const app = new Uint8Array(CREDENTIAL_BYTES)
  world.random.fill(app)
  await world.files.createDirAll(under)
  await world.files.writePrivate(credential, new TextEncoder().encode(hex(app)))

  const changes = pulse()
  const said = turns(callOf(registry), changes.touch)
  const ran = runs({ world, program, scope: runtime.scope("runs"), report, under, socket, helper, heard: said.heard })
  const roster = tendies({ world, registry, runs: ran, turns: said, touched: changes.touch })
  const calls = callRuntime({
    world,
    registry,
    roster: roster.roster,
    picks: roster.picks,
    start: async (by, role, brief) => {
      const started = await roster.start({ role, parent: by, brief, machine: "local" })
      return started.kind === "started" ? done("started", started.tendy) : { kind: "refused", refusal: started.refusal }
    },
  })

  const closing = new AbortController()
  const door = serve({
    instance: world.ids.mint(),
    app: hex(app),
    holder: ran.holder,
    procedures: [
      procedure("roles.list", "app", async () => registry.roles()),
      procedure("home.tendy", "app", async () => roster.home),
      procedure("tendies.list", "app", async () => roster.lines()),
      procedure("tendies.start", "app", (input) => roster.start(input)),
      procedure("tendies.say", "app", (input) => roster.say(input)),
      procedure("tendies.transcript", "app", async (input) => said.transcript(input.tendy)),
      procedure("tendies.state", "app", async (input) => said.state(input.tendy)),
      procedure("tools.call", "tendy", (input, as) => calls.call(as.kind === "tendy" ? as.tendy : roster.home, input.tool, input.input)),
    ],
    mcp: {
      list: (tendy) => {
        const entry = roster.roster().entries.find((one) => one.id === tendy)
        return entry === undefined ? [] : registry.listing(entry.role)
      },
      call: (tendy, call, input) => calls.call(tendy, call, input),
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
  return { kind: "running", socket, credential }
}

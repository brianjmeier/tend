import { afterEach, describe, expect, test } from "bun:test"
import { BACK_NOT_YOURS } from "./turns/index"
import { ISOLATE_FLAG, type IsolateCommand } from "./isolate/index"
import { existsSync } from "node:fs"
import { chmod, cp, mkdir, mkdtemp, readdir, readFile, readlink, realpath, rm, stat, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

import { BuildId, isRecord, type MoveChoice, howSaid, keptFallbacksOf, pickedCredential, pressKept, RegionId, DRAFT_BYTES, DRAFT_TOO_LARGE, GARDENER, ModelId, PageId, PLANT_WORDS, ProgramName, startedBy, TendyId, ToolkitId, type Answer, type SourceRead, type Letter, type NewComment, type ArchivedLine, type GardenBoard, type Json, type Region, type ListedSetting, type PaletteHistory, type TendyLine, type TranscriptRow, SayId, SEGMENT_BYTES, type WholeSegment, PROCEDURES, type AnswerOf, type Decoder, type Download, type ProcedureName, type Pickable, list, text, struct, whole, json, nullable, at, answer as answerCodec, listedSetting, type Skill } from "../../../packages/protocol/src/index"
import { WIRE_MARK } from "../../../packages/protocol/src/wire"
import { decoded } from "../../../packages/protocol/test-support/decoded"
import { fakeAdapters, fakeProgram, type FakeProgram } from "../../../packages/programs/src/fake"
import { done, doneAll, pagedAnswer, refused } from "../../../packages/tend/src/answers"
import { defineToolkit } from "../../../packages/tend/src/toolkit"
import * as tendSdk from "../../../packages/tend/src/index"
import { HOME_STANDS_IN_NO_GARDEN } from "../../../packages/tend/src/tend"
import { elsewhereWords, NO_REPOSITORY_TO_FETCH } from "../../../packages/tend/src/fetched"
import { NAMED_BY_A_TENDY } from "../../../packages/tend/src/starting"
import type { GatedCall, Told } from "../../../packages/tend/src/ports"
import { checkWords } from "../../../toolkits/safety-rules/review"
import { CredentialName, Effort, NONE, WindowName, type Capabilities, type Program, type ProgramEvent, type Route } from "../../../packages/programs/src/index"
import { UNSAID } from "../../../packages/programs/src/models"
import { fakePipe } from "../../../packages/pipe/src/fake"
import type { Channel, Pipe } from "../../../packages/pipe/src/index"
import { fakeRepo, type FakeRepo } from "../../../packages/repo/src/fake"
import { parseRemote, type Remote, type Repo } from "../../../packages/repo/src/index"
import { GITHUB } from "../../../packages/world/src/github"
import { gitRepo } from "../../../packages/repo/src/real"
import type { Data } from "../../../packages/view/src/index"
import { dataReader, errorFrame, type Line } from "../../../packages/client/src/index"
import { dataContract } from "../../../packages/view/src/contract"
import { FAKE_START, fakeLines, manualClock, type ManualClock } from "../../../packages/world/src/fake"
import { parseBranch, type Branch, type Command, type MachineId, type Clock, type Output, type World } from "../../../packages/world/src/index"
import { installedTendFolders, installForHome, installUnder, type Install, type System } from "../../../packages/world/src/install"
import { realWorld } from "../../../packages/world/src/real"
import { callOf, compose, GATE_SAFETY, refusedUnder, NO_MODEL_SETTINGS, safetyOf, START_PHASES, type Composed, type ModelSettings } from "./compose"
import type { Safety } from "./gate/index"
import { loadRegistry } from "./registry/index"
import { BEAT_MS, type Build } from "./loader/index"
import { farLink, handedLinkCredential, link, linkServing, mintLinkCredential, type Link, type LinkCredential, type ListedAt } from "./link/index"
import type { ThisMachine } from "./machines/here"
import { FAR_LISTED, LISTED_WAIT_MS } from "./machines/listings"
import { ASK_AGAIN_MS } from "./machines/waiting"
import { FAR_BUILD } from "./machines/linking"
import { ANYTHING, LadderName, NO_PROGRAM_CHOSEN, REST, stampOf } from "./models/index"
import { realBuild } from "./loader/real"
import { pointsAt } from "./loader/sdk"
import { TOKEN_VARIABLE } from "./runs/index"
import { partKey } from "./runtime/stores"
import { beforeSlotOf, keptWords, openBuildWriter, openWriter, parsePartKey, type PartKey } from "./state/index"
import { diagnostics } from "./diagnostics/index"
import { createDaemonRuntime, type DaemonRuntime } from "./scope/daemon-runtime"
import { daemonStop, STOP_GRACE_MS } from "./scope/stop"
import { fakeSecretStore } from "./settings/fake"
import { relayInProcess } from "../../relay/test-support/recording"
import { sealedClient } from "./phone/test-support/phone"
import { RELAY_PORT, relayLine, UNPAIRS_ITSELF } from "./phone/index"
import { startRelay } from "../../relay/src/program"
import type { SecretStore } from "./settings/index"
import { fetchOver } from "./mcp-proxy/index"
import { fakeOAuthMcpServer, NO_SECRET_CARRIED, type FakeClients, type FakeOAuthMcpServer, type FakeTool } from "./mcp-proxy/fake-server"
import { worktrees } from "./worktrees/index"
import { HIDDEN_ANSWER, IN_THEIR_WORDS } from "./asks/index"
import { cutOffWords } from "./machines/applied"
import { notWritten } from "./machines/route"
import { PLANT_NAMES } from "./tendies/names"
import { skillDescription } from "../../../packages/tend/src/role"
import { ASK_DEADLINE_MS, FAR_HOME, FAR_HOME_BACK, homeUnreadWords, MOVE_AGAIN_MS } from "./tendies/home-move"
import { SETTINGS_PROVIDED } from "./settings/test-support/provided"


const BOARD_KIT = resolve(import.meta.dir, "../../../toolkits/board/index.ts")

const DATABASES_KIT = resolve(import.meta.dir, "../../../toolkits/databases")

const REFUSED_LISTED = `import { defineToolkit } from "tend"

export default defineToolkit({
  id: "safety-rules",
  name: "Safety rules",
  settings: [],
  secrets: [],
  tools: {},
  listens: [],
  publishes: { refused: { shape: "list", every: 60_000, params: [], read: async () => ({ from: "Safety", items: [] }) } },
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})
`

const boardBeside = async (code: string): Promise<void> => {
  await cp(BOARD_KIT, `${code}/toolkits/board.ts`)
  await cp(DATABASES_KIT, `${code}/toolkits/databases`, { recursive: true, filter: (from) => !from.endsWith(".test.ts") && !from.endsWith("/check.ts") })
  await writeFile(`${code}/toolkits/safety-rules.ts`, REFUSED_LISTED)
}

const sayOf = (words: string): SayId => SayId.spelled(`say-${words.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "")}`)

const ACCEPTANCE = resolve(import.meta.dir, "../../../tests/acceptance/code")
const ROOT = resolve(import.meta.dir, "../../..")
const SDK = { modules: { tend: tendSdk }, point: pointsAt(realWorld().files, { kind: "tree", root: ROOT }) }
const imported: Build = async (_code, entries) => ({ kind: "built", entries: new Map(await Promise.all(entries.map(async (entry) => [entry, { kind: "built", module: await import(entry), needs: [] }] as const))), notes: [] })
const HELPER = { command: "/stand-in/bun", args: ["/stand-in/helper/main.ts"] }
const ISOLATE: IsolateCommand = { program: process.execPath, args: [resolve(import.meta.dir, "tend-daemon.ts"), ISOLATE_FLAG] }
const MODEL_ARGUMENTS: Readonly<Record<string, Json>> = { shelf_put: { item: "jam" }, tendy_takeRole: { role: "fixer" }, tendy_leaveResult: { outcome: "approved", words: "The shelf holds; the jam lid is tight." } }
const folders: string[] = []
const HOLDER = { pid: 1, words: "the compose test" }
const UNTOLD: ThisMachine = { kind: "dialing", far: { kind: "not-told" } }
const BUILD = BuildId.spelled("compose-test.1")

const diagnosed = (world: Pick<World, "clock" | "gauges">) => {
  const lines: string[] = []
  return { lines, diagnostics: diagnostics({ clock: world.clock, gauges: world.gauges, write: (line) => { lines.push(line) } }) }
}

afterEach(async () => {
  await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })))
})

const scratch = async (): Promise<string> => {
  const folder = await mkdtemp(join(tmpdir(), "tend-daemon-"))
  folders.push(folder)
  return folder
}

const ended = (code: number): Output => ({ exit: { kind: "code", code }, stdout: new Uint8Array(), stderr: new Uint8Array() })

const helperStandIn = (real: World): World => {
  const run = async (cmd: Command, signal: AbortSignal | null): Promise<Output> => {
    if (cmd.program === "gh" || (cmd.program === "git" && cmd.args[0] === "credential")) return ended(1)
    if (cmd.program !== HELPER.command) return real.processes.run(cmd, signal)
    const socket = cmd.args[cmd.args.indexOf("--socket") + 1]!
    const token = cmd.env.find(([name]) => name === TOKEN_VARIABLE)?.[1] ?? ""
    const message = JSON.parse(new TextDecoder().decode(cmd.stdin)) as { params: { name: string; arguments: Json } }
    const sent = { ...message, params: { ...message.params, arguments: MODEL_ARGUMENTS[message.params.name] ?? message.params.arguments } }
    const answer = await real.http.send(
      { method: "POST", url: "http://tend/v1/mcp", socket, headers: [["authorization", `Bearer ${token}`], ["content-type", "application/json"]], body: new TextEncoder().encode(JSON.stringify(sent)) },
      signal,
    )
    if (answer.kind !== "response" || answer.status !== 200) return ended(2)
    const reply = JSON.parse(new TextDecoder().decode(answer.body)) as { result: { isError: boolean } }
    return ended(reply.result.isError ? 1 : 0)
  }
  return { ...real, processes: { ...real.processes, run } }
}

type Daemon = {
  readonly under: string
  readonly socket: string
  readonly app: string
  readonly program: FakeProgram
  stop(): Promise<void>
}

const ownRung = (program: string): Json => ({ program, credential: { kind: "own" }, model: null, effort: null })

const STAND_IN_PROGRAMS: Json = [
  { name: "stand-in", kind: "claude-code", machine: "local", executable: "/programs/stand-in", on: true },
  { name: "stand-in-devbox", kind: "claude-code", machine: "devbox", executable: "/programs/stand-in", on: true },
]

const asMaps = (ladder: Json): readonly Json[] => {
  const read = keptFallbacksOf(pickedCredential, (a, b) => JSON.stringify(a) === JSON.stringify(b), String)(ladder)
  if (read.kind === "refused") throw new Error(read.why)
  return read.value.maps as unknown as readonly Json[]
}

const STAND_IN_LADDERS: Json = [...asMaps({ name: "stand-in", rungs: [ownRung("stand-in"), ownRung("stand-in-devbox")], onWarning: "stay", returnOnReset: true, onRefusal: null, serves: ["rest"] })]

const NO_REVIEWER_LADDERS: Json = [...asMaps({ name: "stand-in", rungs: [ownRung("stand-in"), ownRung("stand-in-devbox")], onWarning: "stay", returnOnReset: true, onRefusal: null, serves: ["builder", "gardener"] })]

const UNLAUNCHABLE_REVIEWER_LADDERS: Json = [
  ...asMaps({ name: "stand-in", rungs: [ownRung("stand-in"), ownRung("stand-in-devbox")], onWarning: "stay", returnOnReset: true, onRefusal: null, serves: ["builder", "gardener"] }),
  ...asMaps({ name: "unlaunchable", rungs: [ownRung("not-installed")], onWarning: "stay", returnOnReset: true, onRefusal: null, serves: ["safety-reviewer"] }),
]

const programmedAs = (chosen: boolean) => [["programs", STAND_IN_PROGRAMS, chosen], ["models.ladders", STAND_IN_LADDERS, chosen], ["models.release", "never", false], ["roles.carry", [], false], ["roles.board", [], false], ["first-run", "asks", false]] as const

const homeStarted = async (daemon: Pick<Daemon, "socket" | "app">, machine: string): Promise<void> => {
  const lines = await rpcAnswer(daemon, "tendies.list", daemon.app, {})
  if (lines.some((one) => one.parent === null)) return
  const started = await rpcAnswer(daemon, "tendies.startHome", daemon.app, { machine })
  if (started.kind !== "done") throw new Error(`Home was not started on ${machine}: ${JSON.stringify(started)}`)
}

const programmed = async (daemon: Pick<Daemon, "socket" | "app">, ladders: Json = STAND_IN_LADDERS): Promise<void> => {
  await homeStarted(daemon, "local")
  const home = await homeOf(daemon)
  for (const [id, value] of [["programs", STAND_IN_PROGRAMS], ["models.ladders", ladders]] as const) {
    const written = await rpcAnswer(daemon, "settings.write", daemon.app, { tendy: home, id, path: [], value })
    if (written.kind !== "done") throw new Error(`${id} was not written: ${JSON.stringify(written)}`)
  }
}

const running = (composed: Composed): Extract<Composed, { readonly kind: "running" }> => {
  if (composed.kind === "refused") throw new Error(composed.why)
  return composed
}

const chosen = async (daemon: Daemon, tendy: TendyId, safety: Safety): Promise<void> => {
  if (safety === "reviewing" && tendy !== (await homeOf(daemon))) return
  await rpc(daemon, "settings.write", daemon.app, { tendy, id: "gate.safety", path: [], value: safety })
}

const yolo = async <D extends Daemon>(daemon: D, ladders: Json = STAND_IN_LADDERS): Promise<D> => {
  await programmed(daemon, ladders)
  await chosen(daemon, await homeOf(daemon), "yolo")
  return daemon
}

const automationsOn = async <D extends Daemon>(daemon: D): Promise<D> => {
  await rpc(daemon, "settings.write", daemon.app, { tendy: await homeOf(daemon), id: "automations", path: [], value: "on" })
  return daemon
}

const started = async (safety: Safety): Promise<Daemon> => startedOn(helperStandIn(realWorld()), ACCEPTANCE, () => imported, NONE, safety)

const startedOn = async (world: World, code: string, build: (under: string) => Build, can: Capabilities, safety: Safety): Promise<Daemon> => {
  const under = await scratch()
  const runtime = createDaemonRuntime()
  const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), can, world)
  const composed = running(await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: build(under), report: () => {}, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics }))
  const app = new TextDecoder().decode(await world.files.read(composed.credential))
  const daemon: Daemon = { under, socket: composed.socket, app, program, stop: () => runtime.dispose() }
  await programmed(daemon)
  await chosen(daemon, await homeOf(daemon), safety)
  return daemon
}

const send = async (daemon: Pick<Daemon, "socket">, method: "GET" | "POST", path: string, credential: string | null, body: Json) => {
  const answer = await realWorld().http.send(
    {
      method,
      url: `http://tend${path}`,
      socket: daemon.socket,
      headers: credential === null ? [] : [["authorization", `Bearer ${credential}`]],
      body: method === "GET" ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(body)),
    },
    null,
  )
  if (answer.kind !== "response") throw new Error(`${path} was not answered: ${answer.why}`)
  return { status: answer.status, body: JSON.parse(new TextDecoder().decode(answer.body)) as Json }
}

const rpc = async (daemon: Pick<Daemon, "socket">, procedure: string, credential: string | null, input: Json) => send(daemon, "POST", `/v1/rpc/${procedure}`, credential, input)

const ANSWERS: { readonly [N in ProcedureName]: { readonly answer: Decoder<AnswerOf<N>> } } = PROCEDURES

const rpcAnswer = async <N extends ProcedureName>(daemon: Pick<Daemon, "socket">, procedure: N, credential: string | null, input: Json): Promise<AnswerOf<N>> => {
  const answer = await rpc(daemon, procedure, credential, input)
  if (answer.status !== 200) throw new Error(`${procedure} answered ${answer.status}: ${JSON.stringify(answer.body)}`)
  return decoded(ANSWERS[procedure].answer, answer.body)
}

const rowsOf = async (daemon: Daemon, tendy: TendyId): Promise<readonly TranscriptRow[]> =>
  (await rpcAnswer(daemon, "tendies.transcript", daemon.app, { tendy, at: null })).rows.map((one) => one.row)

const firstData = async (daemon: Daemon): Promise<{ readonly sequence: number; readonly data: Data }> => {
  const response = await fetch("http://tend/v1/data/stream", { unix: daemon.socket, headers: { authorization: `Bearer ${daemon.app}` } })
  const reader = response.body!.getReader()
  let text = ""
  while (!text.includes("\n")) text += new TextDecoder().decode((await reader.read()).value)
  await reader.cancel()
  return JSON.parse(text.slice(0, text.indexOf("\n")))
}

const framed = (read: (line: string) => Line, line: string): { readonly sequence: number; readonly data: Data } => {
  const got = read(line)
  if (got.kind === "broken") throw new Error(got.why)
  return { sequence: (JSON.parse(line) as { readonly sequence: number }).sequence, data: got.data }
}

const until = async <T>(look: () => Promise<T>, holds: (seen: T) => boolean): Promise<T> => {
  let seen = await look()
  for (let tries = 0; tries < 500 && !holds(seen); tries += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5))
    seen = await look()
  }
  return seen
}

const LEAP_MS = 1_000

const LOOK_LATE_MS = 20_000

const QUIET_MS = 2 * ASK_AGAIN_MS

const PACE_MS = 25

const paced = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, PACE_MS))

type LeapingClock = Clock & { leap(ms: number): void; armedFor(delayMs: number): number }

type Leaping = { readonly at: number; readonly delayMs: number; readonly fire: () => void; handle: unknown }

const leapingClock = (): LeapingClock => {
  const real = realWorld().clock
  const armed = new Map<number, Leaping>()
  let ahead = 0
  let order = 0
  const now = (): number => real.now() + ahead
  const arm = (id: number, timer: Leaping): void => {
    timer.handle = real.setTimeout(() => {
      armed.delete(id)
      timer.fire()
    }, timer.at - now())
  }
  const drop = (id: number, timer: Leaping): void => {
    real.clearTimeout(timer.handle)
    armed.delete(id)
  }
  return {
    now,
    monotonic: () => real.monotonic() + ahead,
    setTimeout: (callback, delayMs) => {
      order += 1
      const timer: Leaping = { at: now() + (Number.isFinite(delayMs) && delayMs > 0 ? delayMs : 0), delayMs, fire: callback, handle: null }
      armed.set(order, timer)
      arm(order, timer)
      return order
    },
    clearTimeout: (handle) => {
      const timer = typeof handle === "number" ? armed.get(handle) : undefined
      if (timer !== undefined) drop(handle as number, timer)
    },
    armedFor: (delayMs) => [...armed.values()].filter((timer) => timer.delayMs === delayMs).length,
    leap: (ms) => {
      ahead += ms
      const due = [...armed].filter(([, timer]) => timer.at <= now()).sort(([a, x], [b, y]) => x.at - y.at || a - b)
      for (const [id, timer] of due) {
        if (armed.has(id)) {
          drop(id, timer)
          timer.fire()
        }
      }
      for (const [id, timer] of armed) {
        real.clearTimeout(timer.handle)
        arm(id, timer)
      }
    },
  }
}

const LEAP_BUDGET = 40

const leapedUntil = async <T>(clock: LeapingClock, look: () => Promise<T>, holds: (seen: T) => boolean): Promise<T> => {
  let seen = await look()
  for (let leaps = 0; leaps < LEAP_BUDGET && !holds(seen); leaps += 1) {
    clock.leap(LEAP_MS)
    await paced()
    seen = await look()
  }
  if (!holds(seen)) throw new Error(`${LEAP_BUDGET} leaps of ${LEAP_MS} ms went by waiting for ${holds}, and the last look saw ${JSON.stringify(seen)}`)
  return seen
}

const leaping = async <T>(clock: LeapingClock, pending: Promise<T>): Promise<T> => {
  let settled = false
  void pending.then(() => { settled = true }, () => { settled = true })
  for (let leaps = 0; leaps < LEAP_BUDGET && !settled; leaps += 1) {
    clock.leap(LEAP_MS)
    await paced()
  }
  if (!settled) throw new Error(`${LEAP_BUDGET} leaps of ${LEAP_MS} ms went by waiting for a held call to answer, and it has not`)
  return pending
}

const leapedFor = async (clock: LeapingClock, spanMs: number): Promise<void> => {
  const until = clock.now() + spanMs
  while (clock.now() < until) {
    clock.leap(Math.min(LEAP_MS, until - clock.now()))
    await paced()
  }
}

describe("the leaping clock the linked daemons share", () => {
  test("a due timer cleared by another due timer's callback in the same leap does not fire", () => {
    const clock = leapingClock()
    const fired: string[] = []
    let later: unknown = null
    clock.setTimeout(() => {
      fired.push("first")
      clock.clearTimeout(later)
    }, LEAP_MS / 4)
    later = clock.setTimeout(() => { fired.push("cleared") }, LEAP_MS / 2)
    clock.leap(LEAP_MS)
    expect(fired).toEqual(["first"])
  })

  test("a wait that leaps through its whole budget fails, naming what it waited for and what it saw last", async () => {
    const clock = leapingClock()
    const waited = await leapedUntil(clock, async () => "not yet", (seen) => seen === "ready").then(() => "held", (error: Error) => error.message)
    expect(waited).toBe(`${LEAP_BUDGET} leaps of ${LEAP_MS} ms went by waiting for (seen) => seen === "ready", and the last look saw "not yet"`)
  })

  test("a held call that leaps through the whole budget fails, saying it never answered", async () => {
    const clock = leapingClock()
    const waited = await leaping(clock, new Promise<never>(() => {})).then(() => "answered", (error: Error) => error.message)
    expect(waited).toBe(`${LEAP_BUDGET} leaps of ${LEAP_MS} ms went by waiting for a held call to answer, and it has not`)
  })
})

const EDGED = `${"a".repeat(SEGMENT_BYTES - 1)}é${"b\n".repeat(SEGMENT_BYTES)}`

const wholeRead = async (daemon: Pick<Daemon, "socket" | "app">, tendy: TendyId): Promise<{ readonly text: string; readonly nexts: readonly (number | null)[] }> => {
  const page = await rpcAnswer(daemon, "tendies.transcript", daemon.app, { tendy, at: null })
  const row = page.rows.find((one) => one.row.kind === "tool")
  if (row === undefined) throw new Error("no tool row")
  let text = ""
  let from: number | null = 0
  const nexts: (number | null)[] = []
  while (from !== null) {
    const segment: WholeSegment = await rpcAnswer(daemon, "tendies.whole", daemon.app, { tendy, row: row.n, part: "output", from })
    text += segment.text
    nexts.push(segment.next)
    from = segment.next
  }
  return { text, nexts }
}

const startBuilder = async (daemon: Daemon): Promise<TendyId> => {
  const listed = await rpcAnswer(daemon, "tendies.list", daemon.app, {})
  const home = listed.find((tendy) => tendy.parent === null)!
  const answer = await rpc(daemon, "tendies.start", daemon.app, { name: null, role: "builder", parent: home.id, brief: "", machine: "local", route: null, once: null })
  const started = startedBy(answer.body as Answer)
  if (started === null) throw new Error(JSON.stringify(answer.body))
  return started
}

const tendyToken = (daemon: Daemon, at: number): string => daemon.program.launches()[at]!.mcp.env[TOKEN_VARIABLE]!

describe("the composed daemon, over its socket", () => {
  test("answers health, and keeps its app credential where only the person reads it", async () => {
    const daemon = await started("yolo")
    const health = await send(daemon, "GET", "/v1/health", null, null)
    const mode = (await stat(join(daemon.under, "credentials/app"))).mode & 0o777
    await daemon.stop()
    expect([health.status, (health.body as { status: string }).status, mode]).toEqual([200, "ready", 0o600])
  })

  test("a Builder started under Home stands under it in the data stream, wearing builder", async () => {
    const daemon = await started("yolo")
    const tendy = await startBuilder(daemon)
    const { data } = await firstData(daemon)
    await daemon.stop()
    const home = data.tendies.find((one) => one.parent === null)!
    const builder = data.tendies.find((one) => one.id === tendy)!
    expect([home.role, builder.parent, builder.role, builder.board.template.id, data.roles.map((role): string => role.id)] as readonly unknown[]).toEqual([GARDENER, home.id, "builder", "board.garden", ["builder", "fixer", "gardener", "reviewer", "safety-reviewer"]])
  })

  test("words said reach the program; the transcript holds them once, a shelf.put row done and the agent's words once, from exactly one run", async () => {
    const daemon = await started("yolo")
    const tendy = await startBuilder(daemon)
    daemon.program.play([{ kind: "call", tool: "shelf_put" }, { kind: "say", text: "jam is on the shelf" }])
    const said = await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "put jam on the shelf", id: sayOf("put jam on the shelf"), goes: "now", files: [] })
    const transcript = await until(
      () => rowsOf(daemon, tendy),
      (rows) => rows.some((row) => row.kind === "agent"),
    )
    const launches = daemon.program.launches().length
    await daemon.stop()
    expect([(said.body as { kind: string }).kind, launches]).toEqual(["done", 1])
    expect(transcript).toEqual([
      { kind: "person", words: "put jam on the shelf", id: sayOf("put jam on the shelf"), files: [], how: { kind: "typed" } },
      { kind: "tool", tool: "shelf.put", input: { kind: "unsaid" }, output: "", outcome: { kind: "done" }, cut: { kind: "whole" }, edits: { files: [], cut: { kind: "whole" } } },
      { kind: "agent", words: "jam is on the shelf", ended: { kind: "whole" } },
    ])
  })

  const during = async (can: Capabilities) => {
    const free = Promise.withResolvers<void>()
    const real = helperStandIn(realWorld())
    const held: World = { ...real, processes: { ...real.processes, run: async (cmd, signal) => { await free.promise; return real.processes.run(cmd, signal) } } }
    const daemon = await startedOn(held, ACCEPTANCE, () => imported, can, "yolo")
    const tendy = await startBuilder(daemon)
    daemon.program.play([{ kind: "call", tool: "shelf_put" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "put jam on the shelf", id: sayOf("put jam on the shelf"), goes: "now", files: [] })
    await until(async () => (await rpc(daemon, "tendies.state", daemon.app, { tendy })).body as { kind: string }, (state) => state.kind === "working")
    const second = await rpcAnswer(daemon, "tendies.say", daemon.app, { tendy, words: "and the honey", id: sayOf("and the honey"), goes: "now", files: [] })
    free.resolve()
    const rows = await until(() => rowsOf(daemon, tendy), (seen) => seen.filter((row) => row.kind === "person").length === 2 && seen.some((row) => row.kind === "tool"))
    const modes = daemon.program.deliveries().map((one) => one.mode)
    await daemon.stop()
    return { second, modes, persons: rows.filter((row) => row.kind === "person") }
  }

  test("words said while a turn runs are steered in by a program that steers, and show once (R-664)", async () => {
    const { second, modes, persons } = await during({ ...NONE, steer: true })
    expect([second.kind, modes]).toEqual(["done", ["prompt", "steer"]])
    expect(persons).toEqual([{ kind: "person", words: "put jam on the shelf", id: sayOf("put jam on the shelf"), files: [], how: { kind: "typed" } }, { kind: "person", words: "and the honey", id: sayOf("and the honey"), files: [], how: { kind: "typed" } }])
  })

  test("words said while a turn runs in a program that takes nothing more are answered queued, go in as its next turn, and show once (R-664)", async () => {
    const { second, modes, persons } = await during(NONE)
    expect([second.kind, modes]).toEqual(["queued", ["prompt", "prompt"]])
    expect(persons).toEqual([{ kind: "person", words: "put jam on the shelf", id: sayOf("put jam on the shelf"), files: [], how: { kind: "typed" } }, { kind: "person", words: "and the honey", id: sayOf("and the honey"), files: [], how: { kind: "typed" } }])
  })

  test("the same id said twice is delivered once, and the second say answers as the first did", async () => {
    const daemon = await started("yolo")
    const tendy = await startBuilder(daemon)
    daemon.program.play([{ kind: "say", text: "jam is on the shelf" }])
    const twice = await Promise.all([1, 2].map(() => rpc(daemon, "tendies.say", daemon.app, { tendy, words: "put jam on the shelf", id: sayOf("one send"), goes: "now", files: [] })))
    const rows = await until(() => rowsOf(daemon, tendy), (seen) => seen.some((row) => row.kind === "agent"))
    const deliveries = daemon.program.deliveries().map((one) => one.text)
    await daemon.stop()
    expect([twice.map((one) => one.body), deliveries]).toEqual([[{ kind: "done", done: { said: tendy } }, { kind: "done", done: { said: tendy } }], ["put jam on the shelf"]])
    expect(rows.filter((row) => row.kind === "person")).toEqual([{ kind: "person", words: "put jam on the shelf", id: sayOf("one send"), files: [], how: { kind: "typed" } }])
  })

  test("one queued message is taken back by its id through the app's call, and steering one into a program that cannot be steered is refused in words", async () => {
    const free = Promise.withResolvers<void>()
    const real = helperStandIn(realWorld())
    const held: World = { ...real, processes: { ...real.processes, run: async (cmd, signal) => { await free.promise; return real.processes.run(cmd, signal) } } }
    const daemon = await startedOn(held, ACCEPTANCE, () => imported, NONE, "yolo")
    const tendy = await startBuilder(daemon)
    daemon.program.play([{ kind: "call", tool: "shelf_put" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "put jam on the shelf", id: sayOf("put jam on the shelf"), goes: "now", files: [] })
    await until(async () => (await rpc(daemon, "tendies.state", daemon.app, { tendy })).body as { kind: string }, (state) => state.kind === "working")
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "and the honey", id: sayOf("and the honey"), goes: "now", files: [] })
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "and the bread", id: sayOf("and the bread"), goes: "now", files: [] })
    const steered = (await rpc(daemon, "tendies.steer", daemon.app, { tendy, id: sayOf("and the bread") })).body
    const taken = (await rpc(daemon, "tendies.withdraw", daemon.app, { tendy, id: sayOf("and the honey") })).body
    free.resolve()
    const rows = await until(() => rowsOf(daemon, tendy), (seen) => seen.filter((row) => row.kind === "person").length === 2 && seen.some((row) => row.kind === "tool"))
    await daemon.stop()
    expect([taken, steered]).toEqual([{ kind: "taken", words: "and the honey", files: [] }, { kind: "refused", refusal: { kind: { kind: "invalid" }, why: "This program cannot take a message mid-turn; it goes when the turn ends." } }])
    expect(rows.filter((row) => row.kind === "person").map((row) => row.words)).toEqual(["put jam on the shelf", "and the bread"])
  })

  test("the call was the Tendy's: tools.call as it peeks the jam, and a call its role does not pick is denied", async () => {
    const daemon = await started("yolo")
    const tendy = await startBuilder(daemon)
    daemon.program.play([{ kind: "call", tool: "shelf_put" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "put jam on the shelf", id: sayOf("put jam on the shelf"), goes: "now", files: [] })
    await until(() => rowsOf(daemon, tendy), (rows) => rows.some((row) => row.kind === "tool"))
    const token = tendyToken(daemon, 0)
    const peek = await rpc(daemon, "tools.call", token, { call: "shelf.peek", input: {} })
    const count = await rpc(daemon, "tools.call", token, { call: "shelf.count", input: {} })
    await daemon.stop()
    expect(peek.body).toEqual({ kind: "done", done: { items: ["jam"] } })
    expect((count.body as { refusal: { kind: { kind: string } } }).refusal.kind.kind).toBe("denied")
  })

  test("refuses a request with no credential, a made-up one, and a Tendy's credential where only the app may go", async () => {
    const daemon = await started("yolo")
    const tendy = await startBuilder(daemon)
    const token = tendyToken(daemon, 0)
    const answers = await Promise.all([
      rpc(daemon, "tools.call", null, { call: "shelf.peek", input: {} }),
      rpc(daemon, "tools.call", "0".repeat(64), { call: "shelf.peek", input: {} }),
      rpc(daemon, "tendies.transcript", token, { tendy, at: null }),
      send(daemon, "POST", "/v1/mcp", null, { jsonrpc: "2.0", id: 1, method: "tools/list" }),
    ])
    await daemon.stop()
    expect(answers.map((answer) => answer.status)).toEqual([401, 401, 401, 401])
  })

  test("the phone's procedures are the app's alone: a Tendy's own credential is refused each, the app reads the phone off, and a phone's own unpairing is refused off its sealed line", async () => {
    const daemon = await started("yolo")
    await startBuilder(daemon)
    const token = tendyToken(daemon, 0)
    const asked = await Promise.all([
      ...["phone.state", "phone.pair", "phone.devices", "phone.rekey"].map((name) => rpc(daemon, name, token, { machine: "local" })),
      rpc(daemon, "phone.revoke", token, { machine: "local", device: "a-device" }),
      rpc(daemon, "phone.unpair", token, {}),
    ])
    const shown = await rpc(daemon, "phone.state", daemon.app, { machine: "local" })
    const unpaired = await rpc(daemon, "phone.unpair", daemon.app, {})
    await daemon.stop()
    expect([asked.map((answer) => answer.status), shown.status, shown.body, unpaired.body]).toEqual([
      [401, 401, 401, 401, 401, 401],
      200,
      { on: false, relay: "", line: { kind: "off" }, devices: [], pairing: null, ended: null, runsRelay: relayLine(realWorld().program, ROOT, RELAY_PORT) },
      { kind: "refused", refusal: { kind: { kind: "invalid" }, why: UNPAIRS_ITSELF } },
    ])
  })

  test("off, a daemon dials no relay; turned on with a relay's address, it claims its route, and a phone paired from the app calls as the app on a sealed line", async () => {
    const lines = fakeLines()
    const real = realWorld()
    const relay = relayInProcess(lines, "https://relay.test", { clock: real.clock, random: real.random, crypto: real.crypto })
    const daemon = await startedOn({ ...helperStandIn(real), lines }, ACCEPTANCE, () => imported, NONE, "yolo")
    const dialledOff = lines.dialed().length
    await rpc(daemon, "settings.writeHere", daemon.app, { id: "phone.relay", path: [], value: "https://relay.test" })
    await rpc(daemon, "settings.writeHere", daemon.app, { id: "phone.on", path: [], value: "on" })
    const up = await until(async () => (await rpc(daemon, "phone.state", daemon.app, { machine: "local" })).body as { line: { kind: string } }, (shown) => shown.line.kind === "up")
    const started = await rpc(daemon, "phone.pair", daemon.app, { machine: "local" })
    const link = new URL((started.body as { link: string }).link)
    const client = await sealedClient(lines, real.crypto, `https://relay.test/r/${link.searchParams.get("route")}`, link.searchParams.get("seal")!)
    const verdict = await client.pair(link.searchParams.get("code")!, await real.crypto.mint("sign"), "the test phone", link.searchParams.get("seal")!)
    const listed = await client.request("POST", "/v1/rpc/tendies.list", {})
    const devices = (await rpc(daemon, "phone.devices", daemon.app, { machine: "local" })).body as { name: string }[]
    await daemon.stop()
    relay.stop()
    expect([dialledOff, up.line.kind, verdict.kind, listed.status, devices.map((one) => one.name)]).toEqual([0, "up", "admitted", 200, ["the test phone"]])
  })

  test("judges a Tendy's own program call at gate.judge by the Tendy's credential alone, refusing what Safety rules on nothing of, with nothing picked", async () => {
    const daemon = await started("reviewing")
    const builder = await nameOn(daemon, await startBuilder(daemon))
    const token = tendyToken(daemon, 0)
    const call = { tool: "Bash", input: { command: "bun test" }, call: "command", subject: "bun test", cwd: daemon.under }
    const answers = await Promise.all([
      rpc(daemon, "gate.judge", token, call),
      rpc(daemon, "gate.judge", token, { ...call, subject: null }),
      rpc(daemon, "gate.judge", token, { tool: "Read", input: {}, call: "read", subject: ".", cwd: daemon.under }),
      rpc(daemon, "gate.judge", daemon.app, call),
      rpc(daemon, "gate.judge", null, call),
    ])
    await daemon.stop()
    expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200, 401, 401])
    expect(answers.slice(0, 3).map((answer) => (answer.body as { kind: string }).kind)).toEqual(["refuse", "refuse", "refuse"])
    expect((answers[0]!.body as { reason: string }).reason).toStartWith(`safety-review supervises ${builder}, but rules on nothing its program runs by itself, so nobody judged this\n`)
  })

  test("with nothing picked, Safety judges a Builder's write and refuses poison; with yolo chosen in Home's settings the same write runs unjudged", async () => {
    const daemon = await started("reviewing")
    await startBuilder(daemon)
    const home = await homeOf(daemon)
    const reviewed = await rpc(daemon, "tools.call", tendyToken(daemon, 0), { call: "shelf.put", input: { item: "poison" } })
    await chosen(daemon, home, "yolo")
    const unjudged = await rpc(daemon, "tools.call", tendyToken(daemon, 0), { call: "shelf.put", input: { item: "poison" } })
    await daemon.stop()
    expect(JSON.stringify(reviewed.body)).toContain("safety-review refused shelf.put: Safety keeps poison off the shelf.")
    expect(unjudged.body).toEqual({ kind: "done", done: { items: ["poison"] } })
  })

  test("with reviewing chosen and nothing serving the reviewer, Safety is off: a Builder's writes run as under yolo, even one its rules refuse and one they leave to review, no reviewer starts and nothing is asked", async () => {
    const daemon = await started("reviewing")
    await writtenAtHome(daemon, "models.ladders", NO_REVIEWER_LADDERS)
    await startBuilder(daemon)
    const puts = [await rpc(daemon, "tools.call", tendyToken(daemon, 0), { call: "shelf.put", input: { item: "poison" } }), await rpc(daemon, "tools.call", tendyToken(daemon, 0), { call: "shelf.put", input: { item: "jam" } })]
    const roles = (await linesOf(daemon)).map((one) => String(one.role))
    const asks = await listedAsks(daemon)
    await daemon.stop()
    expect([puts.map((one) => one.body), roles.includes("safety-reviewer"), asks]).toEqual([[{ kind: "done", done: { items: ["poison"] } }, { kind: "done", done: { items: ["poison", "jam"] } }], false, []])
  })

  test("with reviewing chosen and a reviewer set whose program cannot launch, a Builder's write left to review is still refused and raises the ask on the Builder", async () => {
    const daemon = await started("reviewing")
    await writtenAtHome(daemon, "programs", [...(STAND_IN_PROGRAMS as readonly Json[]), { name: "not-installed", kind: "claude-code", machine: "local", executable: "/programs/not-installed", on: false }])
    await writtenAtHome(daemon, "models.ladders", UNLAUNCHABLE_REVIEWER_LADDERS)
    const builder = await startBuilder(daemon)
    const put = await rpc(daemon, "tools.call", tendyToken(daemon, 0), { call: "shelf.put", input: { item: "jam" } })
    const asks = await until(() => listedAsks(daemon), (seen) => seen.length > 0)
    await daemon.stop()
    expect([JSON.stringify(put.body).includes("refused"), asks.map((one) => one.from)]).toEqual([true, [builder]])
  })

  test("tendies.end ends a Tendy the person started: its run stops, its credential opens nothing and it leaves the list; Home's Tendy is not ended", async () => {
    const daemon = await started("yolo")
    const tendy = await startBuilder(daemon)
    const home = (await rpcAnswer(daemon, "tendies.list", daemon.app, {})).find((one) => one.parent === null)!.id
    const token = tendyToken(daemon, 0)
    const ended = await rpc(daemon, "tendies.end", daemon.app, { tendy, why: "done with it" })
    const again = await rpc(daemon, "tendies.end", daemon.app, { tendy, why: "done with it" })
    const homeEnd = await rpc(daemon, "tendies.end", daemon.app, { tendy: home, why: "tidy up" })
    const call = await rpc(daemon, "tools.call", token, { call: "shelf.peek", input: {} })
    const listed = (await rpcAnswer(daemon, "tendies.list", daemon.app, {})).map((one) => one.id)
    await daemon.stop()
    expect([ended.body, (again.body as { refusal: { kind: { kind: string } } }).refusal.kind.kind, (homeEnd.body as { refusal: { kind: { kind: string } } }).refusal.kind.kind]).toEqual([{ kind: "done", done: { ended: tendy } }, "gone", "denied"])
    expect([call.status, listed]).toEqual([401, [home]])
  })

  test("speaks MCP to a Tendy: its role's tools are listed by their MCP names", async () => {
    const daemon = await started("yolo")
    await startBuilder(daemon)
    const listed = await send(daemon, "POST", "/v1/mcp", tendyToken(daemon, 0), { jsonrpc: "2.0", id: 1, method: "tools/list" })
    await daemon.stop()
    expect((listed.body as { result: { tools: { name: string }[] } }).result.tools.map((tool) => tool.name)).toEqual(["crew_start", "crew_mail", "crew_takeRole", "files_give", "shelf_peek", "shelf_put", "mcp_proxy_search", "mcp_proxy_describe", "mcp_proxy_call"])
  })

  test("stopping the daemon stops the run, so its credential opens nothing, and removes the socket", async () => {
    const daemon = await started("yolo")
    await startBuilder(daemon)
    await daemon.stop()
    const socket = await stat(daemon.socket).then(() => "there", () => "gone")
    const after = await realWorld().http.send({ method: "GET", url: "http://tend/v1/health", socket: daemon.socket, headers: [], body: new Uint8Array() }, null)
    expect([socket, after.kind]).toEqual(["gone", "unreachable"])
  })
})

describe("the daemon's account of itself", () => {
  const AT = FAKE_START + 60_000
  const STARTED = new Date(AT).toISOString()

  const reporting = async () => {
    const real = helperStandIn(realWorld())
    const world: World = { ...real, clock: { ...real.clock, now: () => AT } }
    const under = await scratch()
    const runtime = createDaemonRuntime()
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world)
    const watched = diagnosed(world).diagnostics
    const composed = running(await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: imported, report: watched.report, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code: ACCEPTANCE, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: watched }))
    const app = new TextDecoder().decode(await world.files.read(composed.credential))
    await programmed({ socket: composed.socket, app })
    return { daemon: { under, socket: composed.socket, app, program, stop: () => runtime.dispose() } satisfies Daemon, watched }
  }

  test("health names the build and when the socket began to listen, to a caller with no credential", async () => {
    const { daemon } = await reporting()
    const health = await send(daemon, "GET", "/v1/health", null, null)
    await daemon.stop()
    const body = health.body as { status: string; instance: string; build: string; startedAt: string; wire: string }
    expect([health.status, Object.keys(body).sort(), body.status, body.build, body.startedAt, body.wire]).toEqual([200, ["build", "instance", "startedAt", "status", "wire"], "ready", "compose-test.1", STARTED, WIRE_MARK])
  })

  test("daemon.report answers the build, the start's phases in order and a reported failure's group, counted twice when it happened twice", async () => {
    const { daemon, watched } = await reporting()
    watched.report("carrying mail", new Error("the link to devbox is down"))
    watched.report("carrying mail", new Error("the link to devbox is down again"))
    const report = await rpc(daemon, "daemon.report", daemon.app, { machine: "local" })
    await daemon.stop()
    const body = report.body as { build: string; startedAt: string; phases: { name: string; ms: number }[]; groups: { kind: string; subject: string; words: string; count: number; firstSeen: string; lastSeen: string }[] }
    expect([report.status, body.build, body.startedAt, body.phases.map((phase) => phase.name)]).toEqual([200, "compose-test.1", STARTED, [...START_PHASES]])
    expect(body.phases.every((phase) => Number.isInteger(phase.ms) && phase.ms >= 0)).toBe(true)
    const [newest, ...older] = body.groups
    expect(newest).toEqual({ kind: "error", reason: "failed", subject: "carrying mail", words: "carrying mail: the link to devbox is down again", count: 2, firstSeen: STARTED, lastSeen: STARTED } as never)
    expect(older.map((group) => group.kind)).toEqual(["start"])
  })

  test("a Tendy compacts its own conversation with tendy.compact: its program is told to compact with the note", async () => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    await cp(resolve(import.meta.dir, "../../../toolkits/tendy/index.ts"), `${code}/toolkits/tendy.ts`)
    const role = `${code}/roles/builder.ts`
    await writeFile(role, (await readFile(role, "utf8")).replace(`"shelf.put"]`, `"shelf.put", "tendy.compact"]`))
    const daemon = await startedOn({ ...helperStandIn(realWorld()), clock: manualClock(FAKE_START) }, code, (under) => realBuild(`${under}/builds`, SDK), { ...NONE, compact: true }, "yolo")
    const tendy = await startBuilder(daemon)
    const keep = "The shelf holds jam; next, the honey."
    const asked = await rpcAnswer(daemon, "tools.call", tendyToken(daemon, 0), { call: "tendy.compact", input: { keep } })
    const sent = await until(async () => daemon.program.traffic().flatMap((traffic) => (traffic.kind === "sent" && traffic.message.startsWith('{"compact"') ? [JSON.parse(traffic.message).keep] : [])), (notes) => notes.length > 0)
    await daemon.stop()
    expect([asked, sent]).toEqual([done("compactsWhenTurnEnds", tendy), [keep]])
  })

  test("tendies.compact is the person's alone: a Tendy's credential is refused at the door, and its program is never told to compact", async () => {
    const daemon = await started("yolo")
    const tendy = await startBuilder(daemon)
    const asked = await rpc(daemon, "tendies.compact", tendyToken(daemon, 0), { tendy })
    const compactions = daemon.program.compactions()
    await daemon.stop()
    expect([asked.status, (asked.body as { error: { why: string } }).error.why, compactions]).toEqual([401, "tendies.compact is the app's to call, with its own credential", 0])
  })

  test("daemon.report is refused without the person's credential, and with a Tendy's", async () => {
    const { daemon } = await reporting()
    await startBuilder(daemon)
    const answers = [await rpc(daemon, "daemon.report", null, { machine: "local" }), await rpc(daemon, "daemon.report", tendyToken(daemon, 0), { machine: "local" })]
    await daemon.stop()
    expect(answers.map((answer) => answer.status)).toEqual([401, 401])
    expect((answers[1]?.body as { error: { why: string } }).error.why).toBe("daemon.report is the app's to call, with its own credential")
  })
})

describe("the composed daemon sends a start's brief as the Tendy's first words", () => {
  const homeOf = async (daemon: Daemon): Promise<TendyId> => (await rpcAnswer(daemon, "tendies.list", daemon.app, {})).find((tendy) => tendy.parent === null)!.id

  test("the app starts a Builder with a brief: its transcript holds the person's words and the program's answer, with no tendies.say", async () => {
    const daemon = await started("yolo")
    daemon.program.play([{ kind: "say", text: "the shelf is next" }])
    const answer = await rpc(daemon, "tendies.start", daemon.app, { name: null, role: "builder", parent: await homeOf(daemon), brief: "build the shelf", machine: "local", route: null, once: null })
    const tendy = startedBy(answer.body as Answer)!
    const rows = await until(() => rowsOf(daemon, tendy), (seen) => seen.some((row) => row.kind === "agent"))
    await daemon.stop()
    expect(rows).toEqual([{ kind: "person", words: "build the shelf", id: null, files: [], how: { kind: "typed" } }, { kind: "agent", words: "the shelf is next", ended: { kind: "whole" } }])
  })

  test("a Tendy started by a tool gets its first turn on the brief, shown as words from the Tendy that started it", async () => {
    const daemon = await started("yolo")
    const lead = await startBuilder(daemon)
    daemon.program.play([{ kind: "say", text: "stacking them" }])
    const answer = await rpc(daemon, "tools.call", tendyToken(daemon, 0), { call: "crew.start", input: { role: "builder", brief: "stack the jars", place: "inside" } })
    const tendy = startedBy(answer.body as Answer)!
    const rows = await until(() => rowsOf(daemon, tendy), (seen) => seen.some((row) => row.kind === "agent"))
    await daemon.stop()
    expect(rows).toEqual([{ kind: "mail", from: { kind: "tendy", tendy: lead }, words: "stack the jars", about: { kind: "nothing" } }, { kind: "agent", words: "stacking them", ended: { kind: "whole" } }])
  })
})

describe("roles.words", () => {
  test("answers a role's tools and what it listens to, and nothing of supervising; a role the code folder does not hold is refused unknown; a Tendy's credential is refused it", async () => {
    const daemon = await started("yolo")
    await startBuilder(daemon)
    const builder = await rpc(daemon, "roles.words", daemon.app, { role: "builder" })
    const safety = await rpc(daemon, "roles.words", daemon.app, { role: "safety-reviewer" })
    const unknown = await rpc(daemon, "roles.words", daemon.app, { role: "buildr" })
    const asTendy = await rpc(daemon, "roles.words", tendyToken(daemon, 0), { role: "builder" })
    await daemon.stop()
    expect(builder).toEqual({ status: 200, body: { tools: ["crew.start", "crew.mail", "crew.takeRole", "files.give", "shelf.peek", "shelf.put", "mcp_proxy.search", "mcp_proxy.describe", "mcp_proxy.call"], listens: [] } })
    expect([safety.status, Object.keys(safety.body as Record<string, Json>)]).toEqual([200, ["tools", "listens"]])
    expect([unknown.status, unknown.body]).toEqual([404, { error: { kind: "unknown", why: "no role is called buildr: the code folder holds builder, fixer, gardener, reviewer, safety-reviewer" } }])
    expect(asTendy.status).toBe(401)
  })

  test("a role that carries a toolkit is answered that toolkit's tools and listeners beside the ones it picks", async () => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    const role = `${code}/roles/builder.ts`
    await writeFile(role, (await readFile(role, "utf8")).replace("carries: [],", 'carries: ["pantry"],'))
    const daemon = await startedOn(helperStandIn(realWorld()), code, (under) => realBuild(`${under}/builds`, SDK), NONE, "yolo")
    const builder = await rpc(daemon, "roles.words", daemon.app, { role: "builder" })
    await daemon.stop()
    expect(builder).toEqual({ status: 200, body: { tools: ["crew.start", "crew.mail", "crew.takeRole", "files.give", "shelf.peek", "shelf.put", "mcp_proxy.search", "mcp_proxy.describe", "mcp_proxy.call", "pantry.take"], listens: ["restock"] } })
  })
  test("a Tendy handed a part is listed that part's tool by the daemon's own door, and once it is taken back it is not", async () => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    const role = `${code}/roles/builder.ts`
    await writeFile(role, (await readFile(role, "utf8")).replace('"shelf.put"]', '"shelf.put", "chore.hand", "chore.back"]'))
    await writeFile(
      `${code}/toolkits/chore.ts`,
      `import { defineToolkit, done } from "tend"

export default defineToolkit({
  id: "chore",
  name: "Chore",
  settings: [],
  secrets: [],
  tools: {
    hand: { says: "Hands the job to the Tendy named.", input: { tendy: "string" }, onlyReads: false, call: async (tend, input) => tend.hand(input.tendy, "job") },
    back: { says: "Takes the job back from the Tendy named.", input: { tendy: "string" }, onlyReads: false, call: async (tend, input) => tend.takeBack(input.tendy, "job") },
  },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: { job: { tools: { finish: { says: "Says the job is finished.", input: {}, onlyReads: false, call: async () => done("finished", true) } }, fills: {}, listens: [], skills: [], owes: null } },
  skills: [],
  components: {},
  ended: async () => {},
})
`,
    )
    const daemon = await startedOn(helperStandIn(realWorld()), code, (under) => realBuild(`${under}/builds`, SDK), NONE, "yolo")
    const lead = await startUnder(daemon, "builder", await homeOf(daemon))
    const leadToken = tendyToken(daemon, 0)
    const worker = await startUnder(daemon, "builder", lead)
    const relaunched = async (words: string): Promise<readonly string[]> => {
      const launched = daemon.program.launches().length
      daemon.program.play([{ kind: "say", text: "listed" }])
      await rpc(daemon, "tendies.say", daemon.app, { tendy: worker, words, id: sayOf(words), goes: "now", files: [] })
      await until(async () => daemon.program.launches().length, (count) => count > launched)
      return mcpTools(daemon, tendyToken(daemon, launched))
    }
    const before = await mcpTools(daemon, tendyToken(daemon, 1))
    const handed = await rpcAnswer(daemon, "tools.call", leadToken, { call: "chore.hand", input: { tendy: worker } })
    const holding = await relaunched("finish the job")
    const takenBack = await rpcAnswer(daemon, "tools.call", leadToken, { call: "chore.back", input: { tendy: worker } })
    const after = await relaunched("look again")
    await daemon.stop()
    expect([before.includes("chore_finish"), handed.kind, holding.includes("chore_finish"), takenBack.kind, after.includes("chore_finish")]).toEqual([false, "done", true, "done", false])
  })
})

const PRESSER = `import { defineToolkit, done } from "tend"

export default defineToolkit({
  id: "presser",
  name: "Presser",
  settings: [],
  secrets: [],
  tools: {
    draw: { says: "Draws a press on the caller's canvas.", input: {}, onlyReads: false, call: async (tend) => tend.draw("canvas", { kind: "press", label: "Who pressed", tool: "presser.who", input: { note: "jam" }, open: [], glyph: null }, "own") },
    who: { says: "Answers who called it.", input: { note: "string" }, onlyReads: true, call: async (tend, input) => done("caller", { kind: tend.caller.kind, note: input.note }) },
  },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})
`

describe("a press the window sends over the socket", () => {
  test("runs the tool a Builder drew, with the input it drew, as the person, though the Builder's role does not pick it; another input is refused in words, and a Tendy's credential is refused the door; the window reads which fields the tool takes", async () => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    await writeFile(`${code}/toolkits/presser.ts`, PRESSER)
    const role = `${code}/roles/builder.ts`
    await writeFile(role, (await readFile(role, "utf8")).replace(`"shelf.put"]`, `"shelf.put", "presser.draw"]`))
    const daemon = await startedOn(helperStandIn(realWorld()), code, (under) => realBuild(`${under}/builds`, SDK), NONE, "yolo")
    const tendy = await startBuilder(daemon)
    await until(async () => daemon.program.launches().length, (launched) => launched > 0)
    const token = tendyToken(daemon, 0)
    await rpc(daemon, "tools.call", token, { call: "presser.draw", input: {} })
    const press = (input: Json) => ({ board: { kind: "tendy", tendy }, region: "canvas", at: 0, label: "Who pressed", tool: "presser.who", input })
    const pressed = await rpcAnswer(daemon, "boards.press", daemon.app, press({ note: "jam" }))
    const other = await rpcAnswer(daemon, "boards.press", daemon.app, press({ note: "poison" }))
    const asTendy = await rpc(daemon, "boards.press", token, press({ note: "jam" }))
    const fields = await rpcAnswer(daemon, "boards.fields", daemon.app, { board: { kind: "tendy", tendy }, tool: "presser.who" })
    const ghost = await rpcAnswer(daemon, "boards.fields", daemon.app, { board: { kind: "tendy", tendy }, tool: "ghost.who" })
    await daemon.stop()
    expect([fields, ghost]).toEqual([[{ name: "note", required: true, says: null, takes: { kind: "text" } }], null])
    expect([pressed, other.kind === "refused" ? [other.refusal.kind, other.refusal.why.endsWith("the input is not the one drawn")] : other, asTendy.status]).toEqual([done("caller", { kind: "person", note: "jam" }), [{ kind: "invalid" }, true], 401])
  })
})

const LEDGER = `import { defineToolkit, done, refused } from "tend"

const shelf = { mode: "first" }

const rowsOf = (items: readonly string[]) => ({ from: "ledger", groups: [{ name: "ledger", waits: false }], items: items.map((item) => ({ id: item, title: item, end: "", word: null, tone: "plain", press: { label: \`Open \${item}\`, tool: "ledger.open", input: { item }, open: [], glyph: null }, group: "ledger", tags: [], progress: null })) })

export default defineToolkit({
  id: "ledger",
  name: "Ledger",
  settings: [],
  secrets: [],
  tools: {
    set: { says: "Sets what the ledger reads next.", input: { mode: "string" }, onlyReads: false, call: async (_tend, input) => {
      shelf.mode = input.mode
      return done("set", input.mode)
    } },
    open: { says: "Opens an item, for the person alone.", input: { item: "string" }, onlyReads: true, call: async (tend, input) => (tend.caller.kind === "person" ? done("opened", { item: input.item, drawnBy: tend.madeBy.kind === "pressed" ? tend.madeBy.pressed.drawnBy : null }) : refused("denied", "only the person opens an item")) },
  },
  listens: [],
  publishes: {
    rows: { shape: "list", every: 60_000, read: async () => {
      if (shelf.mode === "broken") throw new Error("the ledger is locked")
      return rowsOf(shelf.mode === "first" ? ["a", "b"] : ["c", "b"])
    } },
  },
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {
    desk: [
      { id: "list", title: null, area: { column: 1, row: 1, columns: 5, rows: 1 }, component: "bound-list", source: { name: "ledger.rows", params: {} } },
      { id: "conversation", title: null, area: { column: 6, row: 1, columns: 7, rows: 1 }, component: "conversation", source: { name: "garden.conversation", params: {} } },
    ],
  },
  ended: async () => {},
})
`

describe("a press on a row a toolkit's source reads, sent over the socket", () => {
  test("runs as the person, made by the toolkit that published the row; once the source reads other rows the old press is refused, and once its read fails the press is refused", async () => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    await writeFile(`${code}/toolkits/ledger.ts`, LEDGER)
    const role = `${code}/roles/builder.ts`
    await writeFile(role, (await readFile(role, "utf8")).replace(`"shelf.put"]`, `"shelf.put", "ledger.set"]`).replace(`board: "board.garden"`, `board: "ledger.desk"`))
    const clock = manualClock(FAKE_START)
    const daemon = await startedOn({ ...helperStandIn(realWorld()), clock }, code, (under) => realBuild(`${under}/builds`, SDK), NONE, "yolo")
    const tendy = await startBuilder(daemon)
    await until(async () => daemon.program.launches().length, (launched) => launched > 0)
    const token = tendyToken(daemon, 0)
    const readNow = async (): Promise<SourceRead | null> => (await firstData(daemon)).data.tendies.find((one) => one.id === tendy)?.readings?.find((one) => one.source.name === "ledger.rows")?.read ?? null
    const readAgain = async (mode: string, holds: (read: SourceRead | null) => boolean): Promise<SourceRead | null> => {
      await rpc(daemon, "tools.call", token, { call: "ledger.set", input: { mode } })
      clock.advance(60_000)
      return until(readNow, holds)
    }
    const press = (item: string) => rpcAnswer(daemon, "boards.press", daemon.app, { board: { kind: "tendy", tendy }, region: "list", at: 0, label: `Open ${item}`, tool: "ledger.open", input: { item } })
    const refusedFor = (answer: Answer) => (answer.kind === "refused" ? [answer.refusal.kind.kind, answer.refusal.why.includes("holds no press now") || answer.refusal.why.endsWith("press it again from the board")] : answer)
    const first = await until(readNow, (read) => read?.kind === "read")
    const opened = await press("a")
    const second = await readAgain("second", (read) => read?.kind === "read" && JSON.stringify(read.value).includes('"c"'))
    const stale = await press("a")
    const broken = await readAgain("broken", (read) => read?.kind === "kept")
    const unread = await press("c")
    await daemon.stop()
    expect([first?.kind, second?.kind, broken?.kind]).toEqual(["read", "read", "kept"])
    expect([opened, refusedFor(stale), refusedFor(unread)]).toEqual([done("opened", { item: "a", drawnBy: { kind: "toolkit", toolkit: "ledger" } }), ["invalid", true], ["invalid", true]])
  })

  test("a lead and the Tendy it started each set where they stand with tendy.standing, and the window is sent each line with the time it was set, for Home's list and for the lead's board", async () => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    await cp(resolve(import.meta.dir, "../../../toolkits/tendy/index.ts"), `${code}/toolkits/tendy.ts`)
    const role = `${code}/roles/builder.ts`
    await writeFile(role, (await readFile(role, "utf8")).replace(`"shelf.put"]`, `"shelf.put", "tendy.standing"]`))
    const clock = manualClock(FAKE_START)
    const daemon = await startedOn({ ...helperStandIn(realWorld()), clock }, code, (under) => realBuild(`${under}/builds`, SDK), NONE, "yolo")
    const lead = await startUnder(daemon, "builder", await homeOf(daemon))
    const worker = await startUnder(daemon, "builder", lead)
    await until(async () => daemon.program.launches().length, (launched) => launched > 1)
    const set = await rpcAnswer(daemon, "tools.call", tendyToken(daemon, 0), { call: "tendy.standing", input: { line: "Walking the beds before the frost" } })
    clock.advance(60_000)
    await rpc(daemon, "tools.call", tendyToken(daemon, 1), { call: "tendy.standing", input: { line: "Staking the tomatoes, two rows left" } })
    const standingOf = async (tendy: TendyId) => (await firstData(daemon)).data.tendies.find((one) => one.id === tendy)?.standing
    const onBoard = await until(() => standingOf(worker), (seen) => seen?.kind === "set")
    const inHome = await standingOf(lead)
    await daemon.stop()
    expect(set.kind).toBe("done")
    expect([inHome, onBoard]).toEqual([
      { kind: "set", line: "Walking the beds before the frost", at: new Date(FAKE_START).toISOString() },
      { kind: "set", line: "Staking the tomatoes, two rows left", at: new Date(FAKE_START + 60_000).toISOString() },
    ])
  })
})

describe("the composed daemon, while its code changes", () => {
  test("a Builder started before a reload is still there wearing builder, and lists and calls the new code on its next call", async () => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    const clock = manualClock(FAKE_START)
    const daemon = await startedOn({ ...helperStandIn(realWorld()), clock }, code, (under) => realBuild(`${under}/builds`, SDK), NONE, "yolo")
    const tendy = await startBuilder(daemon)
    const token = tendyToken(daemon, 0)
    const names = async (): Promise<readonly string[]> =>
      ((await send(daemon, "POST", "/v1/mcp", token, { jsonrpc: "2.0", id: 1, method: "tools/list" })).body as { result: { tools: { name: string }[] } }).result.tools.map((tool) => tool.name)
    const count = async (): Promise<Json> => (await rpc(daemon, "tools.call", token, { call: "shelf.count", input: {} })).body
    const before = [await names(), await count()]
    const role = `${code}/roles/builder.ts`
    await writeFile(role, (await readFile(role, "utf8")).replace('"shelf.put"]', '"shelf.put", "shelf.count"]'))
    clock.advance(BEAT_MS)
    const after = await until(names, (listed) => listed.includes("shelf_count"))
    const counted = await count()
    const listed = await rpcAnswer(daemon, "tendies.list", daemon.app, {})
    await daemon.stop()
    expect(before).toEqual([["crew_start", "crew_mail", "crew_takeRole", "files_give", "shelf_peek", "shelf_put", "mcp_proxy_search", "mcp_proxy_describe", "mcp_proxy_call"], expect.objectContaining({ kind: "refused" })])
    expect([after, counted]).toEqual([["crew_start", "crew_mail", "crew_takeRole", "files_give", "shelf_peek", "shelf_put", "shelf_count", "mcp_proxy_search", "mcp_proxy_describe", "mcp_proxy_call"], { kind: "done", done: { count: 0 } }])
    expect(listed.filter((one) => one.id === tendy).map((one): string => one.role)).toEqual(["builder"])
  })
  test("what a role carries in a garden is what its Tendy there is given: its file's, one inherited, and none of a pair gone stale", async () => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    const kit = (id: string, tool: string): string =>
      `import { defineToolkit, done } from "tend"\n\nexport default defineToolkit({ id: "${id}", name: "${id}", settings: [], secrets: [], tools: { ${tool}: { says: "Does it.", input: {}, onlyReads: true, call: async () => done("${tool}", true) } }, listens: [], publishes: {}, base: false, supervises: null, parts: {}, skills: [], components: {}, ended: async () => {} })\n`
    await writeFile(`${code}/toolkits/lamp.ts`, kit("lamp", "light"))
    await writeFile(`${code}/toolkits/dusk.ts`, kit("dusk", "fall"))
    const role = `${code}/roles/fixer.ts`
    await writeFile(role, (await readFile(role, "utf8")).replace("carries: [],", 'carries: ["pantry"],'))
    const clock = manualClock(FAKE_START)
    const daemon = await startedOn({ ...helperStandIn(realWorld()), clock }, code, (under) => realBuild(`${under}/builds`, SDK), NONE, "yolo")
    const home = await homeOf(daemon)
    const garden = await startUnder(daemon, "builder", home)
    const written = [
      await rpc(daemon, "settings.write", daemon.app, { tendy: home, id: "roles.carry", path: [], value: [{ role: "fixer", toolkit: "lamp" }] }),
      await rpc(daemon, "settings.write", daemon.app, { tendy: garden, id: "roles.carry", path: [], value: [{ role: "fixer", toolkit: "dusk" }] }),
    ]
    await rm(`${code}/toolkits/dusk.ts`)
    clock.advance(BEAT_MS)
    type Line = { readonly role: string; readonly toolkit: string; readonly fault: string | null }
    const carried = async (): Promise<readonly Line[]> => ((await rpc(daemon, "tendies.carried", daemon.app, { tendy: garden })).body as { readonly carried: readonly Line[] }).carried.filter((one) => one.role === "fixer")
    const lines = await until(carried, (seen) => seen.some((one) => one.toolkit === "dusk" && one.fault === "toolkit"))
    const launched = daemon.program.launches().length
    await startUnder(daemon, "fixer", garden)
    await until(async () => daemon.program.launches().length, (count) => count > launched)
    const given = await mcpTools(daemon, tendyToken(daemon, launched))
    await daemon.stop()
    const toolkitsGiven = (toolkits: readonly string[]): readonly string[] => toolkits.filter((toolkit) => given.some((name) => name.startsWith(`${toolkit}_`)))
    expect(written.map((one) => kindOfBody(one.body))).toEqual(["done", "done"])
    expect(lines.map((one) => [one.toolkit, one.fault])).toEqual([
      ["pantry", null],
      ["dusk", "toolkit"],
      ["lamp", null],
    ])
    expect(toolkitsGiven(lines.map((one) => one.toolkit))).toEqual(lines.filter((one) => one.fault === null).map((one) => one.toolkit))
  })

  test("a plugin whose code defines an id its plugin.json does not list is installed through the real loader, then taken out again: its files and its lock line are gone, and your own toolkit still serves", async () => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    const own = await scratch()
    const source = await scratch()
    const kit = (id: string): string =>
      `import { defineToolkit, done } from "tend"\n\nexport default defineToolkit({ id: "${id}", name: "${id}", settings: [], secrets: [], tools: { shine: { says: "Shines.", input: {}, onlyReads: true, call: async () => done("shine", true) } }, listens: [], publishes: {}, base: false, supervises: null, parts: {}, skills: [], components: {}, ended: async () => {} })\n`
    await mkdir(`${own}/toolkits`, { recursive: true })
    await writeFile(`${own}/toolkits/lamp.ts`, kit("lamp"))
    await mkdir(`${source}/toolkits`, { recursive: true })
    await writeFile(`${source}/plugin.json`, JSON.stringify({ name: "Lanterns", version: "1.0.0", writtenFor: 1, toolkits: ["torch"], roles: [] }))
    await writeFile(`${source}/toolkits/torch.ts`, kit("lantern"))
    const clock = manualClock(FAKE_START)
    const daemon = await startedOn({ ...helperStandIn(realWorld()), clock }, code, (under) => realBuild(`${under}/builds`, SDK), NONE, "yolo")
    const written = await rpc(daemon, "settings.writeHere", daemon.app, { id: "code.own", path: [], value: own })
    const yours = async (): Promise<string> => {
      clock.advance(BEAT_MS)
      return JSON.stringify((await rpc(daemon, "code.yours", daemon.app, { machine: "local" })).body)
    }
    const loaded = await until(yours, (seen) => seen.includes('"lamp"'))
    const looked = (await rpc(daemon, "plugins.look", daemon.app, { kind: "install", wanted: { kind: "folder", path: source } })).body as { readonly done: { readonly sheet: { readonly press: Json } } }
    const pressed = await rpc(daemon, "plugins.press", daemon.app, looked.done.sheet.press)
    const after = await yours()
    const left = [await realWorld().files.kind(`${own}/toolkits/torch.ts`), await realWorld().files.kind(`${own}/plugins.lock`)].map((one) => one.kind)
    await daemon.stop()
    expect([kindOfBody(written.body), loaded.includes('"lamp"'), pressed.body, left, after.includes('"lamp"'), after.includes("lantern")]).toEqual([
      "done",
      true,
      { kind: "refused", refusal: { kind: { kind: "invalid" }, why: "Once Lanterns was placed, its code did not load as it should beside yours: it defines the toolkit lantern, which its plugin.json does not list, and the listed toolkit torch did not load. Tend took out what it placed, so your folder is as it was." } },
      ["missing", "missing"],
      true,
      false,
    ] as never)
  })

  test("an update of a plugin whose new code defines the id of your own toolkit is taken out again through the real loader: the old files, the lock line and your toolkit are as they were, and it says why", async () => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    const own = await scratch()
    const source = await scratch()
    const kit = (id: string): string =>
      `import { defineToolkit, done } from "tend"\n\nexport default defineToolkit({ id: "${id}", name: "${id}", settings: [], secrets: [], tools: { shine: { says: "Shines.", input: {}, onlyReads: true, call: async () => done("shine", true) } }, listens: [], publishes: {}, base: false, supervises: null, parts: {}, skills: [], components: {}, ended: async () => {} })\n`
    await mkdir(`${own}/toolkits`, { recursive: true })
    await writeFile(`${own}/toolkits/lamp.ts`, kit("lamp"))
    await mkdir(`${source}/toolkits`, { recursive: true })
    await writeFile(`${source}/plugin.json`, JSON.stringify({ name: "Lanterns", version: "1.0.0", writtenFor: 1, toolkits: ["torch"], roles: [] }))
    await writeFile(`${source}/toolkits/torch.ts`, kit("torch"))
    const clock = manualClock(FAKE_START)
    const daemon = await startedOn({ ...helperStandIn(realWorld()), clock }, code, (under) => realBuild(`${under}/builds`, SDK), NONE, "yolo")
    await rpc(daemon, "settings.writeHere", daemon.app, { id: "code.own", path: [], value: own })
    const yours = async (): Promise<string> => {
      clock.advance(BEAT_MS)
      return JSON.stringify((await rpc(daemon, "code.yours", daemon.app, { machine: "local" })).body)
    }
    await until(yours, (seen) => seen.includes('"lamp"'))
    const sheetPress = async (asking: Json): Promise<Json> => ((await rpc(daemon, "plugins.look", daemon.app, asking)).body as { readonly done: { readonly sheet: { readonly press: Json } } }).done.sheet.press
    const installed = await rpc(daemon, "plugins.press", daemon.app, await sheetPress({ kind: "install", wanted: { kind: "folder", path: source } }))
    const lockBefore = await readFile(`${own}/plugins.lock`, "utf8")
    await writeFile(`${source}/plugin.json`, JSON.stringify({ name: "Lanterns", version: "1.1.0", writtenFor: 1, toolkits: ["torch"], roles: [] }))
    await writeFile(`${source}/toolkits/torch.ts`, kit("lamp"))
    const updated = await rpc(daemon, "plugins.press", daemon.app, await sheetPress({ kind: "update", name: "Lanterns" }))
    const after = await yours()
    const left = [await readFile(`${own}/toolkits/torch.ts`, "utf8"), (await readFile(`${own}/plugins.lock`, "utf8")) === lockBefore]
    await daemon.stop()
    expect([kindOfBody(installed.body), updated.body, left, after.includes('"lamp"'), after.includes('"torch"')]).toEqual([
      "done",
      { kind: "refused", refusal: { kind: { kind: "invalid" }, why: "Once Lanterns was placed, its code did not load as it should beside yours: Tend refused its toolkits/torch.ts, which toolkits/lamp.ts and toolkits/torch.ts both have the id lamp: give each an id of its own; the last version that loaded runs until this one does. Tend took out what it placed, so your folder is as it was." } },
      [kit("torch"), true],
      true,
      true,
    ] as never)
  })

  test("roles.words reads the registry as it stands, so a reload shows in it", async () => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    const clock = manualClock(FAKE_START)
    const daemon = await startedOn({ ...helperStandIn(realWorld()), clock }, code, (under) => realBuild(`${under}/builds`, SDK), NONE, "yolo")
    const words = async (): Promise<Json> => (await rpc(daemon, "roles.words", daemon.app, { role: "builder" })).body
    const before = await words()
    const role = `${code}/roles/builder.ts`
    await writeFile(role, (await readFile(role, "utf8")).replace('"shelf.put"]', '"shelf.put", "shelf.count"]'))
    clock.advance(BEAT_MS)
    const after = await until(words, (seen) => (seen as { tools: readonly string[] }).tools.includes("shelf.count"))
    await daemon.stop()
    expect([before, after]).toEqual([
      { tools: ["crew.start", "crew.mail", "crew.takeRole", "files.give", "shelf.peek", "shelf.put", "mcp_proxy.search", "mcp_proxy.describe", "mcp_proxy.call"], listens: [] },
      { tools: ["crew.start", "crew.mail", "crew.takeRole", "files.give", "shelf.peek", "shelf.put", "shelf.count", "mcp_proxy.search", "mcp_proxy.describe", "mcp_proxy.call"], listens: [] },
    ])
  })

  test("a role placed in your folder after the daemon started is in the app's next listing, after Tend's own roles, each by its id, and no role's colours change", async () => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    const own = await scratch()
    await mkdir(`${own}/roles`, { recursive: true })
    const clock = manualClock(FAKE_START)
    const daemon = await startedOn({ ...helperStandIn(realWorld()), clock }, code, (under) => realBuild(`${under}/builds`, SDK), NONE, "yolo")
    await rpc(daemon, "settings.writeHere", daemon.app, { id: "code.own", path: [], value: own })
    const yours = async (): Promise<string> => {
      clock.advance(BEAT_MS)
      return JSON.stringify((await rpc(daemon, "code.yours", daemon.app, { machine: "local" })).body)
    }
    await until(yours, (seen) => seen.includes(own))
    const before = (await firstData(daemon)).data.roles.map((role): readonly string[] => [role.id, role.palette])
    await writeFile(`${own}/roles/alder-keeper.ts`, plainRole("alder-keeper", []))
    await until(yours, (seen) => seen.includes('"alder-keeper"'))
    const after = (await until(() => firstData(daemon), (seen) => seen.data.roles.some((role) => role.id === "alder-keeper"))).data.roles.map((role): readonly string[] => [role.id, role.palette])
    await daemon.stop()
    expect([before, after]).toEqual([
      [["builder", "role-1"], ["fixer", "role-2"], ["gardener", "home"], ["reviewer", "role-3"], ["safety-reviewer", "role-4"]],
      [["builder", "role-1"], ["fixer", "role-2"], ["gardener", "home"], ["reviewer", "role-3"], ["safety-reviewer", "role-4"], ["alder-keeper", "role-1"]],
    ])
  })
})

describe("where the daemon may run", () => {
  const placedFor = (home: string, system: System): Install => {
    const placed = installForHome(home, system)
    if (placed.kind === "refused") throw new Error(placed.why)
    return placed.install
  }

  const shortHome = async (): Promise<string> => {
    const folder = await mkdtemp("/tmp/tend-home-")
    folders.push(folder)
    return folder
  }

  const installedTend = async (home: string): Promise<readonly string[]> => {
    const folders = installedTendFolders(home)
    await Promise.all(folders.map((folder) => mkdir(folder, { recursive: true })))
    return folders
  }

  test("refuses each folder of the installed Tend and a folder inside each, by name, even through a link", async () => {
    const home = await scratch()
    const folders = await installedTend(home)
    const elsewhere = await scratch()
    await Promise.all(folders.map((folder, at) => symlink(folder, `${elsewhere}/looks-fine-${at}`)))
    const tried = folders.flatMap((folder, at) => [[folder, folder], [`${folder}/daemon`, folder], [`${elsewhere}/looks-fine-${at}/under`, folder]])
    const said = await Promise.all(tried.map(([under]) => refusedUnder(realWorld(), under!, home)))
    expect(said).toEqual(tried.map(([under, folder]) => `--under ${under} is inside ${folder}, which belongs to the older Tend`))
  })

  test("accepts dev.tend's own folder, and a folder inside it, on both systems", async () => {
    const home = await shortHome()
    await installedTend(home)
    const own = [placedFor(home, "macos").dataDir, placedFor(home, "other").dataDir]
    await Promise.all(own.map((folder) => mkdir(folder, { recursive: true })))
    const said = await Promise.all(own.flatMap((folder) => [folder, `${folder}/next`]).map((under) => refusedUnder(realWorld(), under, home)))
    expect(said).toEqual([null, null, null, null])
  })

  test("a daemon told a folder of the installed Tend is refused and writes nothing; one told dev.tend's folder starts and listens on daemon.sock", async () => {
    const home = await shortHome()
    const folders = await installedTend(home)
    const composedFor = async (under: string): Promise<Composed> => {
      const runtime = createDaemonRuntime()
      const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, realWorld())
      const composed = await compose({ world: realWorld(), mcpSecretCarrier: NO_SECRET_CARRIED, runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: imported, report: () => {}, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code: ACCEPTANCE, home, models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(realWorld()).diagnostics })
      await runtime.dispose()
      return composed
    }
    const refusedOnes = await Promise.all([...folders.map((folder) => `${folder}/daemon`), "relative/folder"].map(composedFor))
    const written = await Promise.all(folders.map((folder) => readdir(folder)))
    const own = placedFor(home, process.platform === "darwin" ? "macos" : "other").dataDir
    const started = await composedFor(own)
    const { swapped: _swapped, ...startedAs } = running(started)
    expect([refusedOnes.map((one) => one.kind), written, startedAs]).toEqual([["refused", "refused", "refused", "refused", "refused"], [[], [], [], []], { kind: "running", socket: `${own}/daemon.sock`, credential: `${own}/credentials/app` }])
  })

  const composedUnder = async (under: string): Promise<{ readonly composed: Composed; stop(): Promise<void> }> => {
    const runtime = createDaemonRuntime()
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, realWorld())
    const composed = await compose({ world: realWorld(), mcpSecretCarrier: NO_SECRET_CARRIED, runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: imported, report: () => {}, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code: ACCEPTANCE, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(realWorld()).diagnostics })
    return { composed, stop: () => runtime.dispose() }
  }

  test("refuses a folder that holds what no daemon put there, and writes nothing into it", async () => {
    const under = await scratch()
    await writeFile(`${under}/notes.txt`, "kept")
    await mkdir(`${under}/state`)
    const { composed, stop } = await composedUnder(under)
    await stop()
    expect([composed, (await readdir(under)).sort(), await readdir(`${under}/state`)]).toEqual([
      { kind: "refused", why: `--under ${under} holds files no Tend daemon put there: give it a new or an empty folder` },
      ["notes.txt", "state"],
      [],
    ])
  })

  test("refuses a path that is a file", async () => {
    const under = `${await scratch()}/a-file`
    await writeFile(under, "kept")
    const { composed, stop } = await composedUnder(under)
    await stop()
    expect([composed, await readFile(under, "utf8")]).toEqual([{ kind: "refused", why: `--under ${under} is a file, not a folder` }, "kept"])
  })

  test("takes a missing folder and an empty one, and the same folder again on the next start", async () => {
    const empty = await scratch()
    const missing = `${await scratch()}/not/made/yet`
    const kinds: string[] = []
    for (const under of [empty, missing, empty, missing]) {
      const { composed, stop } = await composedUnder(under)
      kinds.push(composed.kind === "refused" ? composed.why : composed.kind)
      await stop()
    }
    const marked = await Promise.all([empty, missing].map(async (under) => (await readdir(under)).includes("tend-daemon-folder")))
    expect([kinds, marked]).toEqual([["running", "running", "running", "running"], [true, true]])
  })
})

describe("the composed daemon moves a Tendy when its route is spent", () => {
  const STAND_IN = ProgramName.spelled("stand-in")
  const rung = (name: string): Route => ({ program: STAND_IN, credential: { kind: "home", name: CredentialName.spelled(name) }, model: null, effort: null })
  const FIRST = rung("first")
  const SECOND = rung("second")
  const RESET_MS = 10 * 60_000
  const LADDERS: Json = [
    ...asMaps({ name: "agents", rungs: [FIRST, SECOND], onWarning: "stay", returnOnReset: true, onRefusal: null, serves: [REST] }),
    ...asMaps({ name: "solo", rungs: [FIRST], onWarning: "stay", returnOnReset: true, onRefusal: null, serves: [] }),
  ]
  const settings: ModelSettings = {
    fenceOf: () => ANYTHING,
    credentials: () => [FIRST, SECOND].map((route) => ({ account: { program: route.program, credential: route.credential }, resets: [] })),
  }

  const ladderedOn = async (shaped: (world: World) => World, adapted: (program: FakeProgram) => Program): Promise<Daemon & { readonly clock: ManualClock }> => {
    const under = await scratch()
    const clock = manualClock(FAKE_START)
    const world = shaped({ ...helperStandIn(realWorld()), clock })
    const runtime = createDaemonRuntime()
    const program = fakeProgram("claude-code", STAND_IN, NONE, world)
    const composed = running(await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => adapted(program)), helper: HELPER, isolate: ISOLATE, build: imported, report: () => {}, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code: ACCEPTANCE, home: await scratch(), models: settings, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics }))
    const app = new TextDecoder().decode(await world.files.read(composed.credential))
    return yolo({ under, socket: composed.socket, app, program, clock, stop: () => runtime.dispose() }, LADDERS)
  }

  const laddered = (): Promise<Daemon & { readonly clock: ManualClock }> => ladderedOn((world) => world, (program) => program)

  const signingLaddered = async (): Promise<Daemon & { readonly clock: ManualClock }> => {
    const script = `${await scratch()}/claude`
    await writeFile(script, TAKES_GOOD_CODE)
    await chmod(script, 0o755)
    return ladderedOn((world) => standInSignIn(world, script), (program) => program)
  }

  const spentFirst = async (daemon: Daemon): Promise<TendyId> => {
    const tendy = await startBuilder(daemon)
    daemon.program.play([{ kind: "refused", refusal: { kind: "spent", window: WindowName.spelled("five_hour"), resets: stampOf(FAKE_START + RESET_MS), reason: null } }])
    daemon.program.play([{ kind: "say", text: "carried on" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "build it", id: sayOf("build it"), goes: "now", files: [] })
    await until(() => rowsOf(daemon, tendy), (rows) => rows.some((row) => row.kind === "agent"))
    return tendy
  }

  const answered = async (daemon: Daemon, tendy: TendyId, words: string, answer: string): Promise<readonly TranscriptRow[]> => {
    daemon.program.play([{ kind: "say", text: answer }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words, id: sayOf(words), goes: "now", files: [] })
    return until(() => rowsOf(daemon, tendy), (rows) => rows.some((row) => row.kind === "agent" && row.words === answer))
  }

  test("a spent first rung moves the Tendy to the second, and its next words are answered there", async () => {
    const daemon = await laddered()
    const tendy = await spentFirst(daemon)
    const rows = await answered(daemon, tendy, "and the tests", "tests pass")
    const routes = daemon.program.launches().map((plan) => plan.route)
    const resumed = daemon.program.launches()[1]?.resume?.kind
    await daemon.stop()
    expect([routes, resumed]).toEqual([[FIRST, SECOND], "continue"])
    expect(rows.slice(-2)).toEqual([{ kind: "person", words: "and the tests", id: sayOf("and the tests"), files: [], how: { kind: "typed" } }, { kind: "agent", words: "tests pass", ended: { kind: "whole" } }])
    expect(rows.filter((row) => row.kind === "switched").map((row) => (row.kind === "switched" ? row.caveats.join(" ") : ""))).toEqual([
      "Tend moved this conversation from Claude Code on the account first to Claude Code on the account second: Claude Code on the account first is spent.",
    ])
  })

  test("a Tendy whose turn is moved to the next rung reads as working, not idle, while that rung's program starts", async () => {
    const second = Promise.withResolvers<void>()
    const reached = Promise.withResolvers<void>()
    const daemon = await ladderedOn((world) => world, (program) => ({
      ...program,
      launch: async (plan, signal) => {
        if (program.launches().length === 1) {
          reached.resolve()
          await second.promise
        }
        return program.launch(plan, signal)
      },
    }))
    const tendy = await startBuilder(daemon)
    daemon.program.play([{ kind: "refused", refusal: { kind: "spent", window: WindowName.spelled("five_hour"), resets: stampOf(FAKE_START + RESET_MS), reason: null } }])
    daemon.program.play([{ kind: "say", text: "carried on" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "build it", id: sayOf("build it"), goes: "now", files: [] })
    await reached.promise
    const moving = (await linesOf(daemon)).find((one) => one.id === tendy)?.state ?? null
    second.resolve()
    await until(() => rowsOf(daemon, tendy), (rows) => rows.some((row) => row.kind === "agent"))
    await daemon.stop()
    expect(moving?.kind).toBe("working")
  })

  test("tendies.hosting shows the spent limit where the Tendy moved, and none once the first rung frees", async () => {
    const daemon = await laddered()
    const tendy = await spentFirst(daemon)
    const moved = (await rpc(daemon, "tendies.hosting", daemon.app, { tendy })).body
    daemon.clock.advance(RESET_MS)
    await until(() => rowsOf(daemon, tendy), (rows) => rows.some((row) => row.kind === "switched" && row.caveats.some((caveat) => caveat.endsWith("is free again."))))
    const freed = (await rpc(daemon, "tendies.hosting", daemon.app, { tendy })).body
    await daemon.stop()
    expect([(moved as { limit: Json }).limit, (freed as { limit: Json }).limit]).toEqual([
      { kind: "spent", account: "first", limit: "five-hour window", frees: stampOf(FAKE_START + RESET_MS), reason: null, then: { kind: "moved", to: "Claude Code (the program's own choice)" } },
      null,
    ])
  })

  test("a Tendy that moved climbs back when the first rung frees, and its next words are answered there", async () => {
    const daemon = await laddered()
    const tendy = await spentFirst(daemon)
    daemon.clock.advance(RESET_MS)
    await until(() => rowsOf(daemon, tendy), (rows) => rows.some((row) => row.kind === "switched" && row.caveats.some((caveat) => caveat.endsWith("is free again."))))
    const rows = await answered(daemon, tendy, "and the tests", "tests pass on first")
    const routes = daemon.program.launches().map((plan) => plan.route)
    await daemon.stop()
    expect(routes).toEqual([FIRST, SECOND, FIRST])
    expect(rows.slice(-3).map((row) => (row.kind === "switched" ? row.caveats.join(" ") : row))).toEqual([
      "Tend moved this conversation from Claude Code on the account second to Claude Code on the account first: Claude Code on the account first is free again.",
      { kind: "person", words: "and the tests", id: sayOf("and the tests"), files: [], how: { kind: "typed" } },
      { kind: "agent", words: "tests pass on first", ended: { kind: "whole" } },
    ])
  })

  test("a pinned Tendy keeps to its ladder: spent there it holds, launches nothing new, and is asked again on the same rung at the reset", async () => {
    const daemon = await laddered()
    const tendy = await startBuilder(daemon)
    const pinned = await rpc(daemon, "tendies.pin", daemon.app, { tendy, on: { kind: "ladder", ladder: "solo" } })
    daemon.program.play([{ kind: "refused", refusal: { kind: "spent", window: WindowName.spelled("five_hour"), resets: stampOf(FAKE_START + RESET_MS), reason: null } }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "build it", id: sayOf("build it"), goes: "now", files: [] })
    await until(() => rowsOf(daemon, tendy), (rows) => rows.some((row) => row.kind === "person"))
    await until(() => linesOf(daemon), (lines) => lines.some((one) => one.id === tendy && one.state.kind === "held"))
    const held = [daemon.program.launches().length, daemon.program.deliveries().length]
    const holding = ((await rpc(daemon, "tendies.hosting", daemon.app, { tendy })).body as { limit: Json }).limit
    daemon.program.play([{ kind: "say", text: "after the reset" }])
    daemon.clock.advance(RESET_MS)
    const rows = await until(() => rowsOf(daemon, tendy), (seen) => seen.some((row) => row.kind === "agent"))
    const unpinned = await rpc(daemon, "tendies.unpin", daemon.app, { tendy })
    const routes = daemon.program.launches().map((plan) => plan.route)
    await daemon.stop()
    expect([(pinned.body as { kind: string }).kind, held, routes]).toEqual(["done", [1, 1], [FIRST]])
    expect(holding).toEqual({ kind: "spent", account: "first", limit: "five-hour window", frees: stampOf(FAKE_START + RESET_MS), reason: null, then: { kind: "held", until: { kind: "at", at: stampOf(FAKE_START + RESET_MS) } } })
    expect([rows.at(-1), daemon.program.deliveries().map((one) => one.text), unpinned.body]).toEqual([{ kind: "agent", words: "after the reset", ended: { kind: "whole" } }, ["build it", "build it"], { kind: "done", done: { unpinned: "solo", by: { kind: "person" } } }])
  })

  test("a Tendy held until its only account is signed in takes its turn once that account is signed in from Settings, and nobody speaks to it", async () => {
    const daemon = await signingLaddered()
    const added = (await rpc(daemon, "accounts.add", daemon.app, { machine: "local", program: "stand-in", name: "first" })).body
    const tendy = await startBuilder(daemon)
    await rpc(daemon, "tendies.pin", daemon.app, { tendy, on: { kind: "ladder", ladder: "solo" } })
    daemon.program.play([{ kind: "refused", refusal: { kind: "signed-out" } }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "build it", id: sayOf("build it"), goes: "now", files: [] })
    await until(() => linesOf(daemon), (lines) => lines.some((one) => one.id === tendy && one.state.kind === "held"))
    const holding = (await linesOf(daemon)).find((one) => one.id === tendy)?.state ?? null
    daemon.program.play([{ kind: "say", text: "after the sign-in" }])
    const begun = (await rpc(daemon, "accounts.signIn.begin", daemon.app, { machine: "local", program: "stand-in", account: { kind: "home", name: "first" } })).body as { key: string }
    const done = (await rpc(daemon, "accounts.signIn.complete", daemon.app, { machine: "local", key: begun.key, code: "good-code" })).body
    const rows = await until(() => rowsOf(daemon, tendy), (seen) => seen.some((row) => row.kind === "agent"))
    const routes = daemon.program.launches().map((plan) => plan.route)
    await daemon.stop()
    expect([added, holding, done, routes]).toEqual([{ kind: "done", done: { added: "first", program: "stand-in" } }, { kind: "held", until: { kind: "signIn" } }, { step: 2, status: { kind: "signedIn" } }, [FIRST]])
    expect([rows.at(-1), daemon.program.deliveries().map((one) => one.text)]).toEqual([{ kind: "agent", words: "after the sign-in", ended: { kind: "whole" } }, ["build it", "build it"]])
  })
})

describe("a start is pinned to nothing: the programs and the ladders are the person's settings", () => {
  const unprogrammed = async (): Promise<Daemon> => {
    const under = await scratch()
    const world = helperStandIn(realWorld())
    const runtime = createDaemonRuntime()
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world)
    const composed = running(await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: imported, report: () => {}, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code: ACCEPTANCE, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics }))
    const daemon: Daemon = { under, socket: composed.socket, app: new TextDecoder().decode(await world.files.read(composed.credential)), program, stop: () => runtime.dispose() }
    await homeStarted(daemon, "local")
    await chosen(daemon, await homeOf(daemon), "yolo")
    return daemon
  }

  const write = async (daemon: Daemon, id: string, value: Json): Promise<readonly string[]> => {
    const body = (await rpc(daemon, "settings.write", daemon.app, { tendy: await homeOf(daemon), id, path: [], value })).body
    return kindOfBody(body) === "done" ? ["done"] : [kindOfBody(body), whyOfBody(body)]
  }

  test("with nothing listed a start is refused in words that say what to choose, Home's Tendy rests and answers in them, and once both are written the start is accepted with no restart", async () => {
    const daemon = await unprogrammed()
    const home = await homeOf(daemon)
    const refused = (await rpc(daemon, "tendies.start", daemon.app, { name: null, role: "builder", parent: home, brief: "", machine: "local", route: null, once: null })).body
    const toHome = (await rpc(daemon, "tendies.say", daemon.app, { tendy: home, words: "hello", id: sayOf("hello"), goes: "now", files: [] })).body
    const hosting = (await rpc(daemon, "tendies.hosting", daemon.app, { tendy: home })).body as { readonly alive: boolean; readonly runsOn: Json }
    const launchedBefore = daemon.program.launches().length
    await programmed(daemon)
    const tendy = await startBuilder(daemon)
    const routes = daemon.program.launches().map((plan) => plan.route)
    await daemon.stop()
    expect([kindOfBody(refused), whyOfBody(refused), kindOfBody(toHome), whyOfBody(toHome), hosting.alive, hosting.runsOn, launchedBefore]).toEqual(["refused invalid", NO_PROGRAM_CHOSEN, "refused unreachable", NO_PROGRAM_CHOSEN, false, null, 0])
    expect([typeof tendy, routes]).toEqual(["string", [{ program: ProgramName.spelled("stand-in"), credential: { kind: "own" }, model: null, effort: null }]])
  })

  test("programs refuses where typed: a value that is not a list, an entry that does not read, an unknown kind naming the kinds there are, a path that is not absolute, two entries with one name, and a key no entry takes", async () => {
    const daemon = await unprogrammed()
    const entry = { name: "mine", kind: "claude-code", machine: "local", executable: "/bin/mine", on: true }
    const answers = [
      await write(daemon, "programs", "claude"),
      await write(daemon, "programs", [{ ...entry, on: "yes" }]),
      await write(daemon, "programs", [{ ...entry, kind: "made-up" }]),
      await write(daemon, "programs", [{ ...entry, executable: "bin/mine" }]),
      await write(daemon, "programs", [entry, { ...entry, kind: "pi" }]),
      await write(daemon, "programs", [{ ...entry, kind: "pi", passes: ["PATH"] }]),
      await write(daemon, "programs", [entry, { ...entry, name: "theirs", machine: "devbox" }]),
    ]
    await daemon.stop()
    expect(answers.map((one) => one.join(": "))).toEqual([
      "refused invalid: Programs cannot take that value: its list field cannot write it.",
      "refused invalid: Programs cannot take that value: item 1's Turned on: its toggle field cannot write it.",
      'refused invalid: Programs cannot take that value: program 1 is of the kind "made-up", and Tend has an adapter for claude-code, pi, codex and opencode only.',
      "refused invalid: Programs cannot take that value: item 1's Path: a program's path is named from the root, like /usr/local/bin/pi, and bin/mine does not start at /.",
      "refused invalid: Programs cannot take that value: two programs are named mine: give each its own name.",
      'refused invalid: Programs cannot take that value: program 1 does not read: value carries an unknown key "passes".',
      "done",
    ])
  })

  test("models.ladders refuses where typed: a value that is not a list, a ladder, a map that does not read, two of one name, and a card naming a program not listed for the garden", async () => {
    const daemon = await unprogrammed()
    const before = await write(daemon, "models.ladders", STAND_IN_LADDERS)
    const listed = await write(daemon, "programs", STAND_IN_PROGRAMS)
    const map = (STAND_IN_LADDERS as readonly { readonly [key: string]: Json }[])[0]!
    const cards = map["cards"] as readonly { readonly [key: string]: Json }[]
    const answers = [
      await write(daemon, "models.ladders", "stand-in"),
      await write(daemon, "models.ladders", [{ name: "stand-in", rungs: [ownRung("stand-in")], onWarning: "stay", returnOnReset: true, onRefusal: null, serves: ["rest"] }]),
      await write(daemon, "models.ladders", [{ ...map, start: "nowhere" }]),
      await write(daemon, "models.ladders", [map, map]),
      await write(daemon, "models.ladders", [{ ...map, cards: [cards[0]!, { ...cards[1]!, program: "nowhere" }] }]),
      await write(daemon, "models.ladders", STAND_IN_LADDERS),
    ]
    await daemon.stop()
    expect([before, listed]).toEqual([["refused invalid", "Fallbacks cannot take that value: the Accounts map stand-in has a card on the program stand-in, which is not listed under Programs for this garden: list it there first."], ["done"]])
    expect(answers.map((one) => one.join(": "))).toEqual([
      "refused invalid: Fallbacks cannot take that value: its list field cannot write it.",
      "refused invalid: Fallbacks cannot take that value: fallback map 1 is not an Accounts map or a Models map: write each as one.",
      "refused invalid: Fallbacks cannot take that value: fallback map 1 does not read: value: the Accounts map stand-in starts on a card it does not have.",
      "refused invalid: Fallbacks cannot take that value: two Accounts maps are named stand-in: give each its own name.",
      "refused invalid: Fallbacks cannot take that value: the Accounts map stand-in has a card on the program nowhere, which is not listed under Programs for this garden: list it there first.",
      "done",
    ])
  })

  test("models.ladders names a card's program as a person reads it when it refuses an Accounts map with two cards on one account", async () => {
    const daemon = await unprogrammed()
    await write(daemon, "programs", STAND_IN_PROGRAMS)
    const map = (STAND_IN_LADDERS as readonly { readonly [key: string]: Json }[])[0]!
    const cards = map["cards"] as readonly { readonly [key: string]: Json }[]
    const answer = await write(daemon, "models.ladders", [{ ...map, cards: [cards[0]!, { ...cards[1]!, program: cards[0]!["program"]! }] }])
    await daemon.stop()
    expect(answer.join(": ")).toBe("refused invalid: Fallbacks cannot take that value: fallback map 1 does not read: value: the Accounts map stand-in has two cards on Claude Code · The machine's own sign-in.")
  })
})

describe("what may be picked is read from the daemon that would run the Tendy", () => {
  const OFFER = { id: ModelId.spelled("opus-x"), name: "Opus X", efforts: [Effort.spelled("high")], defaultEffort: Effort.spelled("high"), preferred: true, ...UNSAID }
  const LISTED = { kind: "listed", models: [OFFER] } as const
  const picksOf = async (daemon: Daemon, input: Json) => (await rpc(daemon, "tendies.picks", daemon.app, input))
  const picksIn = (seen: { readonly body: Json }): Pickable => decoded(ANSWERS["tendies.picks"].answer, seen.body)
  const modelsOf = (picks: Pickable): readonly (readonly [string, Json])[] => picks.entries.map((one) => [one.name, one.models?.listed?.models ?? null])

  const offered = async (models: ModelSettings): Promise<Daemon> => {
    const under = await scratch()
    const world = helperStandIn(realWorld())
    const runtime = createDaemonRuntime()
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world)
    const composed = running(await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: imported, report: () => {}, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code: ACCEPTANCE, home: await scratch(), models, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics }))
    const daemon: Daemon = { under, socket: composed.socket, app: new TextDecoder().decode(await world.files.read(composed.credential)), program, stop: () => runtime.dispose() }
    program.offer(LISTED)
    return yolo(daemon)
  }

  test("for a Tendy and for a start in its garden on this machine, it lists the garden's entries for this machine with what each last said it offers, and the ladders the role may take", async () => {
    const daemon = await offered(NO_MODEL_SETTINGS)
    const home = await homeOf(daemon)
    const tendy = await startBuilder(daemon)
    const forTendy = picksIn(await until(() => picksOf(daemon, { kind: "tendy", tendy }), (seen) => modelsOf(picksIn(seen))[0]?.[1] !== null))
    const forStart = (await picksOf(daemon, { kind: "start", parent: home, role: "builder", machine: "local" })).body
    const refused = [await picksOf(daemon, { kind: "tendy", tendy: "t-nobody" }), await picksOf(daemon, { kind: "start", parent: home, role: "nobody", machine: "local" })]
    await daemon.stop()
    expect([forTendy.entries.map((one) => [one.name, one.kind, one.on]), modelsOf(forTendy), forTendy.ladders]).toEqual([[["stand-in", "claude-code", true]], [["stand-in", [OFFER]]], [LadderName.spelled("stand-in")]])
    expect(forStart).toEqual(forTendy)
    expect(refused.map((one) => [one.status, (one.body as { error: { kind: string } }).error.kind])).toEqual([[404, "unknown"], [404, "unknown"]])
  })

  test("for a garden's settings, with no role, it lists the garden's entries for the machine named and every ladder the garden holds, even one no role may take; a garden read for another machine is refused here", async () => {
    const fenced: ModelSettings = { ...NO_MODEL_SETTINGS, fenceOf: () => ({ programs: [], kinds: [], denyProviders: [] }) }
    const daemon = await offered(fenced)
    const home = await homeOf(daemon)
    const forGarden = picksIn(await until(() => picksOf(daemon, { kind: "garden", garden: home, machine: "local" }), (seen) => modelsOf(picksIn(seen))[0]?.[1] !== null))
    const forStart = picksIn(await picksOf(daemon, { kind: "start", parent: home, role: "builder", machine: "local" }))
    const elsewhere = await picksOf(daemon, { kind: "garden", garden: home, machine: "nowhere" })
    await daemon.stop()
    expect([forGarden.entries.map((one) => [one.name, one.kind, one.on]), modelsOf(forGarden), forGarden.ladders]).toEqual([[["stand-in", "claude-code", true]], [["stand-in", [OFFER]]], [LadderName.spelled("stand-in")]])
    expect(forStart.ladders).toEqual([])
    expect(elsewhere.status).not.toBe(200)
  })

  test("asked through Home, the read for a Tendy on devbox and for a start on devbox is answered by devbox, with devbox's entries; a program Home lists for devbox afterwards is asked for its models as soon as devbox reads the change", async () => {
    const pair = await linkedPair("yolo")
    const home = await homeOf(pair.home)
    const far = await startOn(pair.home, home, "devbox", "yolo")
    const forStart = { kind: "start", parent: home, role: "builder", machine: "devbox" }
    const before = picksIn(await until(() => picksOf(pair.home, forStart), (seen) => seen.status !== 200 || picksIn(seen).entries[0]?.models !== null))
    pair.far().program.offer(LISTED)
    const spare = { name: "spare", kind: "claude-code", machine: "devbox", executable: "/programs/spare", on: true }
    const written = await rpc(pair.home, "settings.write", pair.home.app, { tendy: home, id: "programs", path: [], value: [...(STAND_IN_PROGRAMS as readonly Json[]), spare] })
    const after = picksIn(await until(() => picksOf(pair.home, forStart), (seen) => modelsOf(picksIn(seen)).some(([name, models]) => name === "spare" && models !== null)))
    const forTendy = (await picksOf(pair.home, { kind: "tendy", tendy: far })).body
    const onDevbox = (await picksOf(pair.far(), { kind: "tendy", tendy: far })).body
    const gardenOnDevbox = (await picksOf(pair.home, { kind: "garden", garden: home, machine: "devbox" })).body
    await pair.stop()
    expect([kindOfBody(written.body), before.entries.map((one) => one.name)]).toEqual(["done", [ProgramName.spelled("stand-in-devbox")]])
    expect([modelsOf(after), after.ladders]).toEqual([[["stand-in-devbox", null], ["spare", [OFFER]]], [LadderName.spelled("stand-in")]])
    expect([forTendy, onDevbox, gardenOnDevbox]).toEqual([after, after, after])
  })

  test("a start no card can take names the model as the program on this machine lists it, and says to tick it on the card of that program", async () => {
    const daemon = await offered(NO_MODEL_SETTINGS)
    const home = await homeOf(daemon)
    await until(() => picksOf(daemon, { kind: "garden", garden: home, machine: "local" }), (seen) => modelsOf(picksIn(seen))[0]?.[1] !== null)
    const asksOpus: Json = [
      { kind: "accounts", name: "stand-in", applies: { kind: "everything" }, start: "own", cards: [{ id: "own", program: "stand-in", credential: { kind: "own" }, serves: [{ kind: "default" }], restore: true, at: { x: 0, y: 0 } }], lines: [] },
      { kind: "models", name: "stand-in", applies: { kind: "everything" }, start: "opus", cards: [{ id: "opus", target: { kind: "model", model: "opus-x" }, effort: null, at: { x: 0, y: 0 } }], lines: [] },
    ]
    const written = await rpc(daemon, "settings.write", daemon.app, { tendy: home, id: "models.ladders", path: [], value: asksOpus })
    const start = await rpc(daemon, "tendies.start", daemon.app, { name: null, role: "builder", parent: home, brief: "", machine: "local", route: null, once: null })
    await daemon.stop()
    expect([kindOfBody(written.body), (start.body as { refusal: { why: string } }).refusal.why]).toEqual(["done", 'No card of the Accounts map stand-in serves Opus X, the model the Models map stand-in asks for, so the role builder cannot start. Tick Opus X under "Models served…" on the card Claude Code · The machine\'s own sign-in, or change the Models map, under Fallbacks.'])
  })
})

describe("appearance is a setting of the machine whose daemon the page talks to (from packages/protocol/src/client.ts)", () => {
  type Listed = readonly { readonly setting: { readonly id: string; readonly value: Json }; readonly from: { readonly kind: string } }[]
  const appearanceIn = (body: unknown) => (body as Listed).filter((one) => one.setting.id === "appearance").map((one) => [one.setting.value, one.from.kind])

  test("it is System until chosen, is chosen among Light, Dark and System under This machine, and is never a garden's", async () => {
    const daemon = await posted(POST_TOOL)
    const home = await homeOf(daemon)
    const before = appearanceIn((await rpc(daemon, "settings.listHere", daemon.app, {})).body)
    const chose = await rpc(daemon, "settings.writeHere", daemon.app, { id: "appearance", path: [], value: "dark" })
    const odd = await rpc(daemon, "settings.writeHere", daemon.app, { id: "appearance", path: [], value: "sepia" })
    const inGarden = await rpc(daemon, "settings.write", daemon.app, { tendy: home, id: "appearance", path: [], value: "light" })
    const after = appearanceIn((await rpc(daemon, "settings.listHere", daemon.app, {})).body)
    const homeLists = appearanceIn((await rpc(daemon, "settings.list", daemon.app, {})).body)
    await daemon.stop()
    expect([before, kindOfBody(chose.body), kindOfBody(odd.body), kindOfBody(inGarden.body), after, homeLists]).toEqual([[["system", "default"]], "done", "refused invalid", "refused invalid", [["dark", "machine"]], []])
  })

  test("the data stream carries this machine's appearance, and a held stream is sent the change when it is chosen, with no new request", async () => {
    const daemon = await posted(POST_TOOL)
    const response = await fetch("http://tend/v1/data/stream", { unix: daemon.socket, headers: { authorization: `Bearer ${daemon.app}` } })
    const reader = response.body!.getReader()
    let text = ""
    const next = async (): Promise<Json> => {
      while (!text.includes("\n")) text += new TextDecoder().decode((await reader.read()).value)
      const line = text.slice(0, text.indexOf("\n"))
      text = text.slice(text.indexOf("\n") + 1)
      return JSON.parse(line) as Json
    }
    const whole = (await next()) as { readonly data: { readonly appearances: Json; readonly machines: readonly { readonly kind: string; readonly machine: string }[] } }
    const here = whole.data.machines.find((one) => one.kind === "here")!.machine
    await rpc(daemon, "settings.writeHere", daemon.app, { id: "appearance", path: [], value: "dark" })
    const changed = (await next()) as { readonly parts: readonly { readonly part: string }[] }
    await reader.cancel()
    await daemon.stop()
    expect([whole.data.appearances, changed.parts.filter((one) => one.part === "appearances")]).toEqual([[{ machine: here, appearance: "system" }], [{ part: "appearances", length: 1, items: [{ at: 0, item: { machine: here, appearance: "dark" } }] }]])
  })
})

describe("Home's Tendy over other windows is a setting of the machine whose daemon the page talks to", () => {
  type Listed = readonly { readonly setting: { readonly id: string; readonly value: Json }; readonly from: { readonly kind: string } }[]
  const overlayIn = (body: unknown) => (body as Listed).filter((one) => one.setting.id.startsWith("overlay.")).map((one) => [one.setting.id, one.setting.value, one.from.kind])

  test("it is off with Control, Option and Space until changed, takes only on or off and a combination with a modifier that is not the Mac's own, and is never a garden's", async () => {
    const daemon = await posted(POST_TOOL)
    const home = await homeOf(daemon)
    const before = overlayIn((await rpc(daemon, "settings.listHere", daemon.app, {})).body)
    const written = await Promise.all([
      rpc(daemon, "settings.writeHere", daemon.app, { id: "overlay.on", path: [], value: "on" }),
      rpc(daemon, "settings.writeHere", daemon.app, { id: "overlay.keys", path: [], value: "Command+Shift+KeyK" }),
      rpc(daemon, "settings.writeHere", daemon.app, { id: "overlay.on", path: [], value: "yes" }),
      rpc(daemon, "settings.writeHere", daemon.app, { id: "overlay.keys", path: [], value: "Space" }),
      rpc(daemon, "settings.writeHere", daemon.app, { id: "overlay.keys", path: [], value: "Command+KeyQ" }),
      rpc(daemon, "settings.write", daemon.app, { tendy: home, id: "overlay.on", path: [], value: "on" }),
    ])
    const after = overlayIn((await rpc(daemon, "settings.listHere", daemon.app, {})).body)
    await daemon.stop()
    expect([before, written.map((one) => kindOfBody(one.body)), after]).toEqual([
      [["overlay.on", "off", "default"], ["overlay.keys", "Control+Option+Space", "default"]],
      ["done", "done", "refused invalid", "refused invalid", "refused invalid", "refused invalid"],
      [["overlay.on", "on", "machine"], ["overlay.keys", "Command+Shift+KeyK", "machine"]],
    ])
  })
})

describe("the models the person picked lately are kept by the daemon the page talks to, and by no other", () => {
  const recentsOf = async (daemon: Daemon) => (await rpc(daemon, "models.recents", daemon.app, {})).body

  test("a pick is recorded and read back newest first, a repeat moved to the front; a Tendy may neither record nor read them", async () => {
    const under = await scratch()
    const daemon = await socketOf(await composedAs(UNTOLD, under, []), under)
    const before = await recentsOf(daemon)
    const said = [
      await rpc(daemon, "models.recent", daemon.app, { program: "stand-in", model: "opus-x" }),
      await rpc(daemon, "models.recent", daemon.app, { program: "stand-in", model: "haiku-x" }),
      await rpc(daemon, "models.recent", daemon.app, { program: "stand-in", model: "opus-x" }),
    ]
    const after = await recentsOf(daemon)
    const byTendy = [await rpc(daemon, "models.recent", null, { program: "stand-in", model: "sonnet-x" }), await rpc(daemon, "models.recents", null, {})]
    const still = await recentsOf(daemon)
    await daemon.stop()
    expect(before).toEqual([])
    expect(said.map((one) => one.body)).toEqual([{ kept: "stand-in opus-x" }, { kept: "stand-in haiku-x" }, { kept: "stand-in opus-x" }])
    expect(after).toEqual([{ program: "stand-in", model: "opus-x" }, { program: "stand-in", model: "haiku-x" }])
    expect(byTendy.map((one) => one.status === 200)).toEqual([false, false])
    expect(still).toEqual(after)
  })

  test("a pick recorded on Home is not on devbox, and one recorded on devbox's own socket is not on Home", async () => {
    const pair = await linkedPair("yolo")
    await rpc(pair.home, "models.recent", pair.home.app, { program: "stand-in-devbox", model: "opus-x" })
    await rpc(pair.far(), "models.recent", pair.far().app, { program: "stand-in", model: "haiku-x" })
    const home = await recentsOf(pair.home)
    const far = await recentsOf(pair.far())
    await pair.stop()
    expect([home, far]).toEqual([[{ program: "stand-in-devbox", model: "opus-x" }], [{ program: "stand-in", model: "haiku-x" }]])
  })
})

describe("the composed daemon serves what a Tendy's conversation asks of it", () => {
  const STAND_IN = ProgramName.spelled("stand-in")
  const PLAIN: Route = { program: STAND_IN, credential: { kind: "home", name: CredentialName.spelled("first") }, model: null, effort: null }
  const MODELED: Route = { program: STAND_IN, credential: { kind: "home", name: CredentialName.spelled("work") }, model: ModelId.spelled("opus-x"), effort: Effort.spelled("high") }
  const MODELED_LADDERS: Json = [...asMaps({ name: "agents", rungs: [PLAIN, MODELED], onWarning: "stay", returnOnReset: true, onRefusal: null, serves: [REST] })]
  const modeled: ModelSettings = {
    fenceOf: () => ANYTHING,
    credentials: () => [PLAIN, MODELED].map((route) => ({ account: { program: route.program, credential: route.credential }, resets: [] })),
  }

  const onModels = async (settings: ModelSettings): Promise<Daemon> => {
    const under = await scratch()
    const world = { ...helperStandIn(realWorld()), clock: manualClock(FAKE_START) }
    const runtime = createDaemonRuntime()
    const program = fakeProgram("claude-code", STAND_IN, NONE, world)
    const composed = running(await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: imported, report: () => {}, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code: ACCEPTANCE, home: await scratch(), models: settings, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics }))
    const app = new TextDecoder().decode(await world.files.read(composed.credential))
    return yolo({ under, socket: composed.socket, app, program, stop: () => runtime.dispose() }, MODELED_LADDERS)
  }

  const stateOf = async (daemon: Daemon, tendy: TendyId): Promise<string> => ((await rpc(daemon, "tendies.state", daemon.app, { tendy })).body as { kind: string }).kind

  test("tendies.hosting names a Builder's role, its live run, its pin, the ladders its role may take and the model and effort of the route it is on now; Home never launched has no run and lists the route its first turn takes", async () => {
    const daemon = await onModels(modeled)
    const tendy = await startBuilder(daemon)
    const started = await rpc(daemon, "tendies.hosting", daemon.app, { tendy })
    daemon.program.play([{ kind: "refused", refusal: { kind: "spent", window: WindowName.spelled("five_hour"), resets: stampOf(FAKE_START + 60_000), reason: null } }])
    daemon.program.play([{ kind: "say", text: "carried on" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "build it", id: sayOf("build it"), goes: "now", files: [] })
    await until(() => rowsOf(daemon, tendy), (rows) => rows.some((row) => row.kind === "agent"))
    await rpc(daemon, "tendies.pin", daemon.app, { tendy, on: { kind: "ladder", ladder: "agents" } })
    const hosting = await rpc(daemon, "tendies.hosting", daemon.app, { tendy })
    const home = await rpc(daemon, "tendies.hosting", daemon.app, { tendy: await homeOf(daemon) })
    const homeName = await nameOn(daemon, await homeOf(daemon))
    const name = await nameOn(daemon, tendy)
    await daemon.stop()
    expect(started.body).toMatchObject({ alive: true, pinned: null, runsOn: { model: null, effort: null }, programs: [{ name: "stand-in", kind: "claude-code", shown: "Claude Code" }, { name: "stand-in-devbox", kind: "claude-code", shown: "Claude Code" }] })
    expect(hosting).toEqual({
      status: 200,
      body: { displayName: name, alive: true, role: "builder", pinned: { kind: "ladder", ladder: "agents" }, ladders: ["agents"], worktree: false, runsOn: { program: "stand-in", model: "opus-x", effort: "high" }, programs: [{ name: "stand-in", kind: "claude-code", shown: "Claude Code" }, { name: "stand-in-devbox", kind: "claude-code", shown: "Claude Code" }], can: { steer: false, compact: false }, commands: [], widgets: [], interrupted: false, facts: [], limit: { kind: "spent", account: "first", limit: "five-hour window", frees: stampOf(FAKE_START + 60_000), reason: null, then: { kind: "moved", to: "Claude Code opus-x" } } },
    })
    expect(home.body).toMatchObject({ displayName: homeName, role: GARDENER, alive: false, runsOn: { program: "stand-in", model: null, effort: null }, programs: [{ name: "stand-in", kind: "claude-code", shown: "Claude Code" }, { name: "stand-in-devbox", kind: "claude-code", shown: "Claude Code" }] })
  })

  test("tendies.hosting lists the garden's programs by name and kind as its programs setting keeps them now, for each of the four adapters", async () => {
    const daemon = await onModels(modeled)
    const tendy = await startBuilder(daemon)
    const home = await homeOf(daemon)
    const kept = (more: readonly { readonly name: string; readonly kind: string }[]): Json => [...(STAND_IN_PROGRAMS as readonly Json[]), ...more.map((one) => ({ ...one, machine: "local", executable: "/programs/stand-in", on: false }))]
    await rpc(daemon, "settings.write", daemon.app, { tendy: home, id: "programs", path: [], value: kept([{ name: "work-codex", kind: "codex" }, { name: "work-pi", kind: "pi" }, { name: "work-opencode", kind: "opencode" }]) })
    const four = (await rpc(daemon, "tendies.hosting", daemon.app, { tendy })).body as { readonly programs: Json }
    await rpc(daemon, "settings.write", daemon.app, { tendy: home, id: "programs", path: [], value: kept([{ name: "work-pi", kind: "pi" }]) })
    const fewer = (await rpc(daemon, "tendies.hosting", daemon.app, { tendy })).body as { readonly programs: Json }
    await daemon.stop()
    expect(four.programs).toEqual([
      { name: "stand-in", kind: "claude-code", shown: "Claude Code" },
      { name: "stand-in-devbox", kind: "claude-code", shown: "Claude Code" },
      { name: "work-codex", kind: "codex", shown: "Codex" },
      { name: "work-pi", kind: "pi", shown: "Pi" },
      { name: "work-opencode", kind: "opencode", shown: "OpenCode" },
    ])
    expect(fewer.programs).toEqual([{ name: "stand-in", kind: "claude-code", shown: "Claude Code" }, { name: "stand-in-devbox", kind: "claude-code", shown: "Claude Code" }, { name: "work-pi", kind: "pi", shown: "Pi" }])
  })

  test("going back to an earlier message of a Tendy on devbox, asked through Home, is answered by devbox: its program there starts fresh with the history before the point, and Home reads the rows that stand and the draft", async () => {
    const pair = await linkedPair("yolo")
    const home = await homeOf(pair.home)
    const far = await startOn(pair.home, home, "devbox", "yolo")
    await listedOn(pair.home, far)
    for (const words of ["one", "two"]) {
      pair.far().program.play([{ kind: "say", text: `heard ${words}` }])
      await rpc(pair.home, "tendies.say", pair.home.app, { tendy: far, words, id: sayOf(words), goes: "now", files: [] })
      await until(() => rowsOf(pair.home, far), (seen) => seen.some((row) => row.kind === "agent" && row.words === `heard ${words}`))
    }
    const page = await rpcAnswer(pair.home, "tendies.transcript", pair.home.app, { tendy: far, at: null })
    const second = page.rows.find((one) => one.row.kind === "person" && one.row.words === "two")!.n
    const back = (await rpc(pair.home, "tendies.goBack", pair.home.app, { tendy: far, row: second })).body
    const launched = await until(async () => pair.far().program.launches(), (seen) => seen.length >= 2)
    const rows = await rowsOf(pair.home, far)
    const draft = (await rpc(pair.home, "tendies.draft", pair.home.app, { tendy: far })).body
    pair.far().program.play([{ kind: "say", text: "heard other" }])
    await rpc(pair.home, "tendies.say", pair.home.app, { tendy: far, words: "other", id: sayOf("other"), goes: "now", files: [] })
    await until(() => rowsOf(pair.home, far), (seen) => seen.some((row) => row.kind === "agent" && row.words === "heard other"))
    const heard = pair.far().program.deliveries().at(-1)!.text
    const homeLaunches = pair.home.program.launches().length
    await pair.stop()
    expect([back, launched.length, launched[1]!.resume, draft, homeLaunches]).toEqual([{ kind: "done", done: { wentBack: "two" } }, 2, null, "two", 0])
    expect(rows).toEqual([{ kind: "person", words: "one", id: sayOf("one"), files: [], how: { kind: "typed" } }, { kind: "agent", words: "heard one", ended: { kind: "whole" } }, { kind: "wentBack", before: second }])
    expect([heard.includes("Returned to an earlier message. Workspace files are unchanged."), heard.includes("The person: one"), heard.includes("The person: two"), heard.endsWith("other")]).toEqual([true, true, false, true])
  })

  const CONTEXT = [{ id: "context", label: "context", value: "1k / 200k (1%)" }]
  const COSTED = [{ id: "context", label: "context", value: "2k / 200k (1%)" }, { id: "cost", label: "cost", value: "$0.04" }]

  const turned = async (daemon: Daemon, tendy: TendyId, told: ProgramEvent, words: string): Promise<Json> => {
    daemon.program.play([{ kind: "tell", event: told }, { kind: "say", text: `heard ${words}` }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words, id: sayOf(words), goes: "now", files: [] })
    await until(() => rowsOf(daemon, tendy), (rows) => rows.some((row) => row.kind === "agent" && row.words === `heard ${words}`))
    return (await rpc(daemon, "tendies.hosting", daemon.app, { tendy })).body
  }

  test("tendies.hosting carries the program's last facts: read again they are the same, an empty set keeps them, a new set replaces them, and a start over clears them", async () => {
    const daemon = await onModels(modeled)
    const tendy = await startBuilder(daemon)
    const first = await turned(daemon, tendy, { kind: "facts", facts: CONTEXT }, "one")
    const again = (await rpc(daemon, "tendies.hosting", daemon.app, { tendy })).body
    const kept = await turned(daemon, tendy, { kind: "facts", facts: [] }, "two")
    const replaced = await turned(daemon, tendy, { kind: "facts", facts: COSTED }, "three")
    await rpc(daemon, "tendies.startOver", daemon.app, { tendy })
    const over = (await rpc(daemon, "tendies.hosting", daemon.app, { tendy })).body
    await daemon.stop()
    expect([first, again, kept, replaced, over].map((body) => (body as { facts: Json }).facts)).toEqual([CONTEXT, CONTEXT, CONTEXT, COSTED, []])
  })

  test("tendies.hosting carries a usage warning to the Tendy whose program heard it alone, once the turn that heard it has ended, and not once the next has", async () => {
    const daemon = await onModels(modeled)
    const tendy = await startBuilder(daemon)
    const rested = async (told: ProgramEvent, words: string): Promise<Json> => {
      await turned(daemon, tendy, told, words)
      await until(() => stateOf(daemon, tendy), (state) => state === "idle")
      return (await rpc(daemon, "tendies.hosting", daemon.app, { tendy })).body
    }
    const warned = await rested({ kind: "limit-warning", window: WindowName.spelled("seven_day"), utilization: 0.42 }, "one")
    const other = (await rpc(daemon, "tendies.hosting", daemon.app, { tendy: await homeOf(daemon) })).body
    const gone = await rested({ kind: "facts", facts: [] }, "two")
    await daemon.stop()
    expect([warned, other, gone].map((body) => (body as { limit: Json }).limit)).toEqual([{ kind: "warning", window: "seven_day", utilization: 0.42 }, null, null])
  })

  test("tendies.hosting of a Tendy that is not on the roster, or that has ended, is refused in an error frame", async () => {
    const daemon = await started("yolo")
    const tendy = await startBuilder(daemon)
    await rpc(daemon, "tendies.end", daemon.app, { tendy, why: "done" })
    const answers = [await rpc(daemon, "tendies.hosting", daemon.app, { tendy: "t-nobody" }), await rpc(daemon, "tendies.hosting", daemon.app, { tendy })]
    await daemon.stop()
    expect(answers.map((one) => [one.status, (one.body as { error: { kind: string } }).error.kind])).toEqual([
      [404, "unknown"],
      [410, "gone"],
    ])
  })

  test("tendies.stop stops a running turn: it answers stopping, the Tendy goes idle with the Stopped note, and mail sent while it is stopped waits for tendies.resume", async () => {
    const daemon = await started("yolo")
    const tendy = await startBuilder(daemon)
    const peer = await startBuilder(daemon)
    daemon.program.play([{ kind: "say", text: "on it" }, { kind: "agent", name: "helper" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "build it", id: sayOf("build it"), goes: "now", files: [] })
    await until(() => rowsOf(daemon, tendy), (rows) => rows.some((row) => row.kind === "agent"))
    const stopped = await rpc(daemon, "tendies.stop", daemon.app, { tendy })
    const idle = await until(() => stateOf(daemon, tendy), (state) => state === "idle")
    const rows = await rowsOf(daemon, tendy)
    const mailed = await rpc(daemon, "tools.call", tendyToken(daemon, 1), { call: "crew.mail", input: { to: tendy, body: "the shelf is ready" } })
    await new Promise((resolve) => setTimeout(resolve, 20))
    const held = daemon.program.deliveries().length
    daemon.program.play([{ kind: "say", text: "read it" }])
    const resumed = await rpc(daemon, "tendies.resume", daemon.app, { tendy })
    const after = await until(() => rowsOf(daemon, tendy), (seen) => seen.some((row) => row.kind === "agent" && row.words === "read it"))
    await rpc(daemon, "tendies.end", daemon.app, { tendy: peer, why: "done" })
    const refused = [await rpc(daemon, "tendies.stop", daemon.app, { tendy: peer }), await rpc(daemon, "tendies.resume", daemon.app, { tendy: "t-nobody" })].map((one) => kindOfBody(one.body))
    await daemon.stop()
    expect([stopped.body, idle, rows.at(-1), kindOfBody(mailed.body), held]).toEqual([
      { kind: "stopped", withdrawn: [] },
      "idle",
      { kind: "note", words: "Stopped.", detail: null },
      "queued",
      1,
    ])
    expect([resumed.body, after.at(-2)?.kind, after.at(-1)]).toEqual([{ kind: "done", done: { resumed: tendy } }, "mail", { kind: "agent", words: "read it", ended: { kind: "whole" } }])
    expect(refused).toEqual(["refused gone", "refused unknown"])
  })

  test("tendies.stop of an idle Tendy, or one never launched, has nothing stopping and nothing taken back", async () => {
    const daemon = await started("yolo")
    const tendy = await startBuilder(daemon)
    const answers = [await rpc(daemon, "tendies.stop", daemon.app, { tendy }), await rpc(daemon, "tendies.stop", daemon.app, { tendy: await homeOf(daemon) })].map((one) => one.body)
    await daemon.stop()
    expect(answers).toEqual([{ kind: "stopped", withdrawn: [] }, { kind: "stopped", withdrawn: [] }])
  })
})

const POST_TOOL = `import { defineToolkit, done, refusesNothing } from "tend"

export default defineToolkit({
  id: "post",
  name: "Post",
  settings: [{ id: "post.colour", label: "Colour", default: "grey", control: { kind: "select", options: [{ value: "grey", words: "Grey" }, { value: "blue", words: "Blue" }] }, refuses: refusesNothing, critical: null }],
  secrets: [],
  tools: {
    send: { says: "Mails a Tendy by its id.", input: { to: "string", body: "string" }, onlyReads: false, call: async (tend, input) => tend.mail(input.to as never, input.body) },
    colour: {
      says: "Reads the colour.",
      input: {},
      onlyReads: true,
      call: async (tend) => {
        const read = tend.setting("post.colour", { decode: (value: unknown) => String(value) })
        return read.kind === "value" ? done("colour", read.value) : { kind: "refused", refusal: read.refusal }
      },
    },
  },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})
`

const POSTER = `import { defineRole } from "tend"

export default defineRole({
  id: "poster",
  tools: ["post.send", "post.colour"],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
})
`

type Posted = Daemon & { readonly code: string; readonly clock: ManualClock; readonly reports: readonly string[] }

const postCode = async (tool: string): Promise<string> => {
  const code = await scratch()
  await cp(ACCEPTANCE, code, { recursive: true })
  await writeFile(`${code}/toolkits/post.ts`, tool)
  await writeFile(`${code}/roles/poster.ts`, POSTER)
  return code
}

const composedOn = async (code: string, reports: string[]) => {
  const under = await scratch()
  const clock = manualClock(FAKE_START)
  const world = { ...helperStandIn(realWorld()), clock }
  const runtime = createDaemonRuntime()
  const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world)
  const composed = await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: realBuild(`${under}/builds`, SDK), report: (what) => reports.push(what), repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics })
  return { under, clock, world, runtime, program, composed }
}

const posted = async (tool: string): Promise<Posted> => {
  const code = await postCode(tool)
  const reports: string[] = []
  const { under, clock, world, runtime, program, composed } = await composedOn(code, reports)
  const opened = running(composed)
  const app = new TextDecoder().decode(await world.files.read(opened.credential))
  return yolo({ under, socket: opened.socket, app, program, code, clock, reports, stop: () => runtime.dispose() })
}

const homeOf = async (daemon: Pick<Daemon, "socket" | "app">): Promise<TendyId> => (await rpcAnswer(daemon, "tendies.list", daemon.app, {})).find((one) => one.parent === null)!.id

const startUnder = async (daemon: Daemon, role: string, parent: TendyId): Promise<TendyId> => {
  const answer = await rpc(daemon, "tendies.start", daemon.app, { name: null, role, parent, brief: "", machine: "local", route: null, once: null })
  const started = startedBy(answer.body as Answer)
  if (started === null) throw new Error(JSON.stringify(answer.body))
  return started
}

const settingsIn = (body: Json): readonly ListedSetting[] => decoded(list(listedSetting), body)

const listedOf = (body: Json): readonly (readonly [string, Json, boolean])[] => settingsIn(body).map((one) => [one.setting.id, one.setting.value, one.chosen] as const)

type Peer = { readonly id: TendyId; readonly name: string; readonly role: string; readonly parent: TendyId | null; readonly state: Json; readonly result: Json }

const refusedWhy = (body: Json): string => {
  const read = decoded(answerCodec, body)
  if (read.kind !== "refused") throw new Error(`the call was not refused: ${JSON.stringify(read)}`)
  return read.refusal.why
}

const doneWith = <T>(answer: Answer, field: string, decoder: Decoder<T>): T => {
  if (answer.kind !== "done") throw new Error(`the call was not done: ${JSON.stringify(answer)}`)
  return decoded(decoder, answer.done[field])
}

const kindOfBody = (body: Json): string => {
  const answer = decoded(answerCodec, body)
  return answer.kind === "refused" ? `refused ${answer.refusal.kind.kind}` : answer.kind
}

describe("the composed daemon reads and serves settings", () => {
  test("a tool reads the setting chosen for its caller's garden: the default first, then what settings.write chose at Home; Home's listing shows it chosen, beside Tend's own gate.safety", async () => {
    const daemon = await posted(POST_TOOL)
    const home = await homeOf(daemon)
    await startUnder(daemon, "poster", home)
    const token = tendyToken(daemon, 0)
    const before = await rpc(daemon, "tools.call", token, { call: "post.colour", input: {} })
    const written = await rpc(daemon, "settings.write", daemon.app, { tendy: home, id: "post.colour", path: [], value: "blue" })
    const after = await rpc(daemon, "tools.call", token, { call: "post.colour", input: {} })
    const listed = await rpc(daemon, "settings.list", daemon.app, {})
    await daemon.stop()
    expect([before.body, written.body, after.body]).toEqual([{ kind: "done", done: { colour: "grey" } }, { kind: "done", done: { written: "post.colour" } }, { kind: "done", done: { colour: "blue" } }])
    expect(listedOf(listed.body)).toEqual([["gate.safety", "yolo", true], ["automations", "off", false], ["repository", "", false], ...programmedAs(true), ["post.colour", "blue", true]])
  })

  test("settings.write at a garden other than Home writes there: that garden lists it chosen and Home's does not; a value the field cannot take, a Tendy off the roster and a Tendy's own credential are refused", async () => {
    const daemon = await posted(POST_TOOL)
    const home = await homeOf(daemon)
    const garden = await startUnder(daemon, "poster", home)
    const written = await rpc(daemon, "settings.write", daemon.app, { tendy: garden, id: "post.colour", path: [], value: "blue" })
    const there = await rpc(daemon, "tendies.settings", daemon.app, { tendy: garden })
    const atHome = await rpc(daemon, "settings.list", daemon.app, {})
    const wrong = await rpc(daemon, "settings.write", daemon.app, { tendy: garden, id: "post.colour", path: [], value: "mauve" })
    const nobody = await rpc(daemon, "settings.write", daemon.app, { tendy: "t-nobody", id: "post.colour", path: [], value: "blue" })
    const nobodyListed = await rpc(daemon, "tendies.settings", daemon.app, { tendy: "t-nobody" })
    const asTendy = await rpc(daemon, "settings.write", tendyToken(daemon, 0), { tendy: garden, id: "post.colour", path: [], value: "blue" })
    await daemon.stop()
    expect(kindOfBody(written.body)).toBe("done")
    expect([listedOf(there.body), listedOf(atHome.body)]).toEqual([
      [["gate.safety", "yolo", false], ["automations", "off", false], ["repository", "", false], ...programmedAs(false), ["post.colour", "blue", true]],
      [["gate.safety", "yolo", true], ["automations", "off", false], ["repository", "", false], ...programmedAs(true), ["post.colour", "grey", false]],
    ])
    expect([kindOfBody(wrong.body), kindOfBody(nobody.body), nobodyListed.body, asTendy.status]).toEqual(["refused invalid", "refused unknown", [], 401])
  })

  test("a garden's listing says where each value comes from and carries its default, and a setting only Home holds is listed at Home alone", async () => {
    const daemon = await posted(POST_TOOL)
    const home = await homeOf(daemon)
    const garden = await startUnder(daemon, "poster", home)
    const inner = await startUnder(daemon, "poster", garden)
    await rpc(daemon, "settings.write", daemon.app, { tendy: home, id: "post.colour", path: [], value: "blue" })
    const fromHome = await rpc(daemon, "tendies.settings", daemon.app, { tendy: inner })
    await rpc(daemon, "settings.write", daemon.app, { tendy: garden, id: "post.colour", path: [], value: "grey" })
    const fromGarden = await rpc(daemon, "tendies.settings", daemon.app, { tendy: inner })
    const there = await rpc(daemon, "tendies.settings", daemon.app, { tendy: garden })
    const atHome = await rpc(daemon, "settings.list", daemon.app, {})
    await daemon.stop()
    const colour = (body: Json) => settingsIn(body).find((one) => one.setting.id === "post.colour")
    const ids = (body: Json): readonly string[] => settingsIn(body).map((one) => one.setting.id)
    expect([colour(fromHome.body), colour(fromGarden.body), colour(there.body), colour(atHome.body)].map((one) => [one?.setting.value, one?.chosen, one?.from, one?.above, one?.default])).toEqual([
      ["blue", false, { kind: "chosen", at: home }, { kind: "chosen", at: home }, "grey"],
      ["grey", false, { kind: "chosen", at: garden }, { kind: "chosen", at: garden }, "grey"],
      ["grey", true, { kind: "chosen", at: garden }, { kind: "chosen", at: home }, "grey"],
      ["blue", true, { kind: "chosen", at: home }, { kind: "default" }, "grey"],
    ])
    expect([ids(there.body), ids(atHome.body)]).toEqual([["gate.safety", "automations", "repository", "programs", "models.ladders", "models.release", "roles.carry", "roles.board", "first-run", "post.colour"], ["gate.safety", "automations", "repository", "programs", "models.ladders", "models.release", "roles.carry", "roles.board", "first-run", "post.colour"]])
  })

  test("what each role carries in a garden is answered to the app, each pair with the garden it was added in, and a Tendy's own credential is refused it", async () => {
    const daemon = await posted(POST_TOOL)
    const home = await homeOf(daemon)
    const garden = await startUnder(daemon, "poster", home)
    const written = await rpc(daemon, "settings.write", daemon.app, { tendy: home, id: "roles.carry", path: [], value: [{ role: "poster", toolkit: "post" }] })
    const there = await rpc(daemon, "tendies.carried", daemon.app, { tendy: garden })
    const byTendy = await rpc(daemon, "tendies.carried", tendyToken(daemon, 0), { tendy: garden })
    await daemon.stop()
    const body = there.body as { readonly carriable: readonly { readonly id: string; readonly from: string }[]; readonly carried: readonly Json[] }
    expect([kindOfBody(written.body), there.status, body.carriable.find((one) => one.id === "post")?.from]).toEqual(["done", 200, "tend"])
    expect(body.carried).toContainEqual({ role: "poster", toolkit: "post", name: "Post", from: { kind: "garden", at: home, also: [] }, fault: null })
    expect([byTendy.status, (byTendy.body as { readonly error: { readonly why: string } }).error.why]).toEqual([401, "tendies.carried is the app's to call, with its own credential"])
  })

  test("the board each role starts from in a garden is answered to the app, with the components it can pick and each pair with the garden it was kept in, and a Tendy's own credential is refused it", async () => {
    const daemon = await posted(POST_TOOL)
    const home = await homeOf(daemon)
    const garden = await startUnder(daemon, "poster", home)
    const written = await rpc(daemon, "settings.write", daemon.app, { tendy: home, id: "roles.board", path: [], value: [{ role: "poster", component: "board.blank" }] })
    const there = await rpc(daemon, "tendies.starts", daemon.app, { tendy: garden })
    const byTendy = await rpc(daemon, "tendies.starts", tendyToken(daemon, 0), { tendy: garden })
    await daemon.stop()
    const body = there.body as { readonly kits: readonly { readonly id: string; readonly from: string; readonly components: readonly string[] }[]; readonly started: readonly Json[] }
    expect([kindOfBody(written.body), there.status, body.kits.find((one) => one.id === "board")?.components.includes("board.blank"), body.kits.some((one) => one.id === "post")]).toEqual(["done", 200, true, false])
    expect(body.started).toEqual([{ role: "poster", component: "board.blank", from: { kind: "garden", at: home }, skipped: [], kept: [{ component: "board.blank", at: home }] }])
    expect([byTendy.status, (byTendy.body as { readonly error: { readonly why: string } }).error.why]).toEqual([401, "tendies.starts is the app's to call, with its own credential"])
  })

  test("a Tendy that ends has its garden's choices forgotten in the same end", async () => {
    const daemon = await posted(POST_TOOL)
    const home = await homeOf(daemon)
    const garden = await startUnder(daemon, "poster", home)
    await rpc(daemon, "settings.write", daemon.app, { tendy: garden, id: "post.colour", path: [], value: "blue" })
    await rpc(daemon, "settings.write", daemon.app, { tendy: home, id: "post.colour", path: [], value: "blue" })
    const ended = await rpc(daemon, "tendies.end", daemon.app, { tendy: garden, why: "done" })
    await daemon.stop()
    const opened = await openWriter(realWorld(), `${daemon.under}/state`, "the compose test, reading")
    if (opened.kind !== "opened") throw new Error(opened.kind)
    const parts = [opened.writer.doc().part(partKey(["settings", "gardens", garden])), opened.writer.doc().part(partKey(["settings", "home"]))]
    await opened.writer.close()
    expect([kindOfBody(ended.body), parts]).toEqual(["done", [null, { "gate.safety": "yolo", programs: STAND_IN_PROGRAMS, "models.ladders": STAND_IN_LADDERS, "post.colour": "blue" }]])
  })

  test("code that declares Tend's own gate.safety refuses the daemon's start in the check's words, naming both", async () => {
    const code = await postCode(POST_TOOL.replace('settings: [{ id: "post.colour"', 'settings: [{ id: "gate.safety", label: "Mine", default: "yolo", control: { kind: "text", trims: false }, refuses: refusesNothing, critical: null }, { id: "post.colour"').replace('id: "post"', 'id: "gate"').replace(/"post\./g, '"gate.'))
    await writeFile(`${code}/roles/poster.ts`, POSTER.replace(/post\./g, "gate."))
    const { runtime, composed } = await composedOn(code, [])
    await runtime.dispose()
    expect(composed).toEqual({ kind: "refused", why: "Tend and the toolkit gate both declare gate.safety: one id has one declaration" })
  })

  test("a reload whose settings the check refuses keeps the settings it had, and reports the refusal", async () => {
    const daemon = await posted(POST_TOOL)
    await writeFile(`${daemon.code}/toolkits/gate.ts`, POST_TOOL.replace('settings: [{ id: "post.colour"', 'settings: [{ id: "gate.safety", label: "Mine", default: "yolo", control: { kind: "text", trims: false }, refuses: refusesNothing, critical: null }, { id: "post.colour"').replace('id: "post"', 'id: "gate"').replace(/"post\./g, '"gate.'))
    await writeFile(`${daemon.code}/roles/poster.ts`, POSTER.replace('"post.colour"]', '"post.colour", "gate.colour"]'))
    daemon.clock.advance(BEAT_MS)
    const reports = await until(async () => daemon.reports, (seen) => seen.length > 0)
    const listed = await rpc(daemon, "settings.list", daemon.app, {})
    await daemon.stop()
    expect([reports, listedOf(listed.body).map(([id]) => id)]).toEqual([["the reloaded code's settings were refused, so the settings before it are kept"], ["gate.safety", "automations", "repository", "programs", "models.ladders", "models.release", "roles.carry", "roles.board", "first-run", "post.colour"]])
  })
})

const filesUnder = async (folder: string): Promise<readonly string[]> => {
  const names = await readdir(folder, { recursive: true, withFileTypes: true })
  return Promise.all(names.filter((one) => one.isFile()).map((one) => readFile(join(one.parentPath, one.name), "utf8")))
}

const WORDS = "made-up-secret-words-7c1"

describe("a secret is given through settings.secret", () => {
  test("the person keeps a declared secret and clears it; the listing says given, then not; no answer, report or state file ever holds its words", async () => {
    const tool = POST_TOOL.replace("  secrets: [],", '  secrets: [{ id: "post.token", label: "Post sign-in" }],')
    const daemon = await posted(tool)
    const home = await homeOf(daemon)
    const garden = await startUnder(daemon, "poster", home)
    const bodies: Json[] = []
    const call = async (procedure: string, credential: string, input: Json) => {
      const answered = await rpc(daemon, procedure, credential, input)
      bodies.push(answered.body)
      return answered
    }
    const token = async (procedure: string, input: Json) => settingsIn((await call(procedure, daemon.app, input)).body).find((one) => one.setting.id === "post.token")
    const before = await token("settings.list", {})
    const kept = await call("settings.secret", daemon.app, { id: "post.token", value: WORDS })
    const given = await token("settings.list", {})
    const inGarden = await token("tendies.settings", { tendy: garden })
    const notSecret = await call("settings.secret", daemon.app, { id: "post.colour", value: WORDS })
    const undeclared = await call("settings.secret", daemon.app, { id: "post.nothing", value: WORDS })
    const asTendy = await call("settings.secret", tendyToken(daemon, 0), { id: "post.token", value: WORDS })
    const written = await call("settings.write", daemon.app, { tendy: home, id: "post.token", path: [], value: WORDS })
    const stored = await filesUnder(daemon.under)
    const cleared = await call("settings.secret", daemon.app, { id: "post.token", value: null })
    const after = await token("settings.list", {})
    await daemon.stop()
    expect([before?.chosen, before?.from, before?.default, before?.setting.value]).toEqual([false, { kind: "default" }, null, null])
    expect(kept.body).toEqual({ kind: "done", done: { kept: "post.token" } })
    expect([given?.chosen, given?.from, given?.setting.value, inGarden]).toEqual([true, { kind: "chosen", at: home }, null, undefined])
    expect([kindOfBody(notSecret.body), kindOfBody(undeclared.body), asTendy.status, kindOfBody(written.body)]).toEqual(["refused invalid", "refused invalid", 401, "refused invalid"])
    expect([cleared.body, after?.chosen, after?.from]).toEqual([{ kind: "done", done: { cleared: "post.token" } }, false, { kind: "default" }])
    expect([JSON.stringify(bodies).includes(WORDS), JSON.stringify(daemon.reports).includes(WORDS), stored.some((text) => text.includes(WORDS))]).toEqual([false, false, false])
  })
})

const readingTool = (id: string, secrets: string): string => `import { defineToolkit, done, nullable, text, type Tend } from "tend"

const tokenOf = (tend: Tend) => {
  const read = tend.setting("signed.token", nullable(text))
  if (read.kind === "refused") return { kind: "refused", refusal: read.refusal } as const
  if (read.value === null) return { kind: "refused", refusal: { kind: { kind: "invalid" }, why: "signed.token is not given yet: give it in settings" } } as const
  return done("token", read.value)
}

export default defineToolkit({
  id: "${id}",
  name: "Toolkit ${id}",
  settings: [],
  secrets: ${secrets},
  tools: { read: { says: "Reads the signed sign-in.", input: {}, onlyReads: true, call: async (tend) => tokenOf(tend) } },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})
`

describe("a tool reads a secret the person gave", () => {
  test("a toolkit's tool reads its own declared secret once settings.secret gave it, says not given before, and another tool reads it too; the words are in no other answer and no report", async () => {
    const code = await postCode(POST_TOOL)
    await writeFile(`${code}/toolkits/signed.ts`, readingTool("signed", '[{ id: "signed.token", label: "Signed sign-in" }]'))
    await writeFile(`${code}/toolkits/borrower.ts`, readingTool("borrower", "[]"))
    await writeFile(`${code}/roles/poster.ts`, POSTER.replace('"post.colour"]', '"post.colour", "signed.read", "borrower.read"]'))
    const reports: string[] = []
    const { under, world, runtime, program, composed } = await composedOn(code, reports)
    const opened = running(composed)
    const daemon: Daemon = { under, socket: opened.socket, app: new TextDecoder().decode(await world.files.read(opened.credential)), program, stop: () => runtime.dispose() }
    await programmed(daemon)
    const home = await homeOf(daemon)
    await startUnder(daemon, "poster", home)
    const tendy = tendyToken(daemon, 0)
    const read = async (call: string): Promise<Json> => (await rpc(daemon, "tools.call", tendy, { call, input: {} })).body
    const before = await read("signed.read")
    const others: Json[] = [(await rpc(daemon, "settings.secret", daemon.app, { id: "signed.token", value: WORDS })).body]
    const own = await read("signed.read")
    const borrowed = await read("borrower.read")
    others.push(await read("post.colour"), (await rpc(daemon, "settings.list", daemon.app, {})).body, (await rpc(daemon, "tendies.list", daemon.app, {})).body)
    await daemon.stop()
    expect([before, own, borrowed]).toEqual([
      { kind: "refused", refusal: { kind: { kind: "invalid" }, why: "signed.token is not given yet: give it in settings" } },
      { kind: "done", done: { token: WORDS } },
      { kind: "done", done: { token: WORDS } },
    ])
    expect([JSON.stringify(others).includes(WORDS), JSON.stringify(reports).includes(WORDS)]).toEqual([false, false])
  })
})

describe("the gate reads Tend's own gate.safety", () => {
  test("gate.safety is read up the chain from the calling Tendy's own garden: yolo on a garden reaches the gardens under it, reviewing chosen under a yolo is judged, and yolo at Home reaches a garden that chose nothing", async () => {
    const daemon = await started("reviewing")
    const home = await homeOf(daemon)
    const outer = await startUnder(daemon, "builder", home)
    const inner = await startUnder(daemon, "builder", outer)
    await startUnder(daemon, "builder", home)
    const command = { tool: "Bash", input: { command: "bun test" }, call: "command", subject: "bun test", cwd: daemon.under }
    const judged = async (): Promise<readonly string[]> =>
      Promise.all([0, 1, 2].map(async (at) => ((await rpc(daemon, "gate.judge", tendyToken(daemon, at), command)).body as { kind: string }).kind))
    const write = async (tendy: TendyId, value: Safety): Promise<string> => kindOfBody((await rpc(daemon, "settings.write", daemon.app, { tendy, id: "gate.safety", path: [], value })).body)
    const before = await judged()
    const above = [await write(outer, "yolo"), await judged()]
    const own = [await write(inner, "reviewing"), await judged()]
    const atHome = [await write(home, "yolo"), await judged()]
    await daemon.stop()
    expect([before, above, own, atHome]).toEqual([
      ["refuse", "refuse", "refuse"],
      ["done", ["allow", "allow", "refuse"]],
      ["done", ["allow", "refuse", "refuse"]],
      ["done", ["allow", "refuse", "allow"]],
    ])
  })

  test("only yolo turns judging off: the default, nothing at all and any other value read as reviewing", () => {
    expect([
      safetyOf({ chosen: "yolo", default: "reviewing" }),
      safetyOf({ chosen: null, default: "reviewing" }),
      safetyOf({ chosen: "YOLO", default: "reviewing" }),
      safetyOf({ chosen: 1, default: "yolo" }),
      safetyOf(null),
    ]).toEqual(["yolo", "reviewing", "reviewing", "reviewing", "reviewing"])
    expect(GATE_SAFETY).toBe("gate.safety" as never)
  })
})

describe("the composed daemon carries mail", () => {
  test("a Tendy's mail reaches another's program as mail from it, and mail to an ended Tendy is gone, not unknown", async () => {
    const daemon = await posted(POST_TOOL)
    const home = await homeOf(daemon)
    const sender = await startUnder(daemon, "poster", home)
    const receiver = await startUnder(daemon, "builder", home)
    const token = tendyToken(daemon, 0)
    const poster = await nameOn(daemon, sender)
    const mailed = await rpc(daemon, "tools.call", token, { call: "post.send", input: { to: receiver, body: "the shelf is ready" } })
    const delivered = await until(async () => daemon.program.deliveries().map((one) => one.text), (texts) => texts.length > 0)
    await rpc(daemon, "tendies.end", daemon.app, { tendy: receiver, why: "done" })
    const late = await rpc(daemon, "tools.call", token, { call: "post.send", input: { to: receiver, body: "still there?" } })
    await daemon.stop()
    expect([mailed.body, delivered]).toEqual([{ kind: "done", done: { mailed: receiver } }, [`Mail from ${poster}, another Tendy in Home; if you will not do what it asks, tell ${poster} so with \`messages.mail\`:\n\nthe shelf is ready`]])
    expect(kindOfBody(late.body)).toBe("refused gone")
  })
})

const ENDS_TOOL = `import { defineToolkit, findTendy, refused } from "tend"

export default defineToolkit({
  id: "ends",
  name: "Ends",
  settings: [],
  secrets: [],
  tools: {
    end: {
      says: "Ends a Tendy, named by its id or name.",
      input: { tendy: "string" },
      onlyReads: false,
      call: async (tend, input) => {
        const found = findTendy(tend.roster(), input.tendy)
        return found === null ? refused({ kind: "unknown", closest: [] }, "no Tendy goes by " + input.tendy) : tend.end(found.id, "its work is done")
      },
    },
  },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})
`

const realRolesCode = async (): Promise<string> => {
  const code = await scratch()
  const kept = (path: string): boolean => !path.endsWith(".test.ts")
  await cp(resolve(ROOT, "roles"), `${code}/roles`, { recursive: true, filter: kept })
  await cp(resolve(ROOT, "toolkits"), `${code}/toolkits`, { recursive: true, filter: kept })
  await mkdir(`${code}/toolkits/ends`)
  await writeFile(`${code}/toolkits/ends/index.ts`, ENDS_TOOL)
  const builder = await readFile(`${code}/roles/builder/index.ts`, "utf8")
  await writeFile(`${code}/roles/builder/index.ts`, builder.replace(`"push.push",`, `"push.push",\n    "ends.end",`))
  return code
}

const SHELF = "file:///shelf.git"

type Builders = Posted & { readonly home: TendyId; readonly builder: TendyId }

const buildersAtHome = async (): Promise<Builders> => buildersIn(await scratch(), NONE)

const buildersIn = async (under: string, can: Capabilities): Promise<Builders> => buildersOn(under, can, await realRolesCode())

const buildersOn = async (under: string, can: Capabilities, code: string): Promise<Builders> => {
  const reports: string[] = []
  const clock = manualClock(FAKE_START)
  const world = { ...helperStandIn(realWorld()), clock }
  const runtime = createDaemonRuntime()
  const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), can, world)
  const repo = fakeRepo()
  repo.serve(parseRemote(SHELF) as Remote)
  const composed = await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: realBuild(`${under}/builds`, SDK), report: (what) => reports.push(what), repo, worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics })
  const opened = running(composed)
  const app = new TextDecoder().decode(await world.files.read(opened.credential))
  const daemon: Posted = await yolo({ under, socket: opened.socket, app, program, code: "", clock, reports, stop: () => runtime.dispose() })
  const home = await homeOf(daemon)
  for (const [id, value] of [["gate.safety", "yolo"], ["repository", SHELF]] as const) {
    const written = await rpc(daemon, "settings.write", app, { tendy: home, id, path: [], value })
    if (kindOfBody(written.body) !== "done") throw new Error(JSON.stringify(written.body))
  }
  return { ...daemon, home, builder: await startUnder(daemon, "builder", home) }
}

const startAs = async (daemon: Daemon, token: string, parent: TendyId): Promise<Answer> =>
  await rpcAnswer(daemon, "tools.call", token, { call: "garden.start", input: { role: "builder", parent, name: "Check the second shelf", brief: "Check the second shelf.", machine: null, route: null, once: null } })

const peersSeen = async (daemon: Daemon, token: string): Promise<readonly string[]> => {
  const answer = await rpcAnswer(daemon, "tools.call", token, { call: "garden.peers", input: {} })
  return answer.kind === "done" ? (answer.done.peers as readonly { readonly id: string }[]).map((one) => one.id) : [JSON.stringify(answer)]
}

const launched = (daemon: Daemon, count: number): Promise<number> => until(async () => daemon.program.launches().length, (seen) => seen >= count)

describe("a Tendy starts another inside its own garden or beside itself, through the daemon's socket, with the real Builder role", () => {
  test("a Builder starts one beside itself: Home's list and its data stream show both under one parent; the two list each other as peers and mail each other; the starter does not end it, and it stays", async () => {
    const daemon = await buildersAtHome()
    const own = tendyToken(daemon, 0)
    const beside = startedBy(await startAs(daemon, own, daemon.home))!
    await launched(daemon, 2)
    const theirs = tendyToken(daemon, 1)
    const listed = await linesOf(daemon)
    const data = (await firstData(daemon)).data
    const peers = [await peersSeen(daemon, own), await peersSeen(daemon, theirs)]
    const [builderName, besideName] = [await nameOn(daemon, daemon.builder), await nameOn(daemon, beside)]
    const mailed = [
      (await rpc(daemon, "tools.call", own, { call: "messages.mail", input: { to: besideName, body: "The first shelf is stocked." } })).body,
      (await rpc(daemon, "tools.call", theirs, { call: "messages.mail", input: { to: builderName, body: "The second shelf is checked." } })).body,
    ]
    const heard = await until(async () => daemon.program.deliveries().map((one) => one.text), (texts) => texts.filter((text) => text.startsWith("Mail from")).length >= 2)
    const ended = (await rpc(daemon, "tools.call", own, { call: "ends.end", input: { tendy: beside } })).body
    const left = await linesOf(daemon)
    const homeName = await nameOn(daemon, daemon.home)
    await daemon.stop()
    expect([listed.find((one) => one.id === daemon.builder)?.parent, listed.find((one) => one.id === beside)?.parent]).toEqual([daemon.home, daemon.home])
    expect([data.tendies.find((one) => one.id === daemon.builder)?.parent, data.tendies.find((one) => one.id === beside)?.parent]).toEqual([daemon.home, daemon.home])
    expect([peers[0]!.includes(beside), peers[1]!.includes(daemon.builder)]).toEqual([true, true])
    expect(mailed.map(kindOfBody)).toEqual(["done", "done"])
    expect(heard).toEqual(expect.arrayContaining([`Mail from ${builderName}, another Tendy in Home; if you will not do what it asks, tell ${builderName} so with \`messages.mail\`:\n\nThe first shelf is stocked.`, `Mail from ${besideName}, another Tendy in Home; if you will not do what it asks, tell ${besideName} so with \`messages.mail\`:\n\nThe second shelf is checked.`]))
    expect([kindOfBody(ended), whyOfBody(ended), left.some((one) => one.id === beside)]).toEqual(["refused denied", `${besideName} may be ended by the person or by ${homeName}, the Tendy whose garden it grows in`, true])
  })

  test("a Builder's garden.start named null is refused in words that say to name it, and nothing starts", async () => {
    const daemon = await buildersAtHome()
    const before = (await linesOf(daemon)).length
    const answer = await rpcAnswer(daemon, "tools.call", tendyToken(daemon, 0), { call: "garden.start", input: { role: "builder", parent: daemon.builder, name: null, brief: "Check the second shelf.", machine: null, route: null, once: null } })
    const after = (await linesOf(daemon)).length
    await daemon.stop()
    expect([answer, after]).toEqual([{ kind: "refused", refusal: { kind: { kind: "invalid" }, why: NAMED_BY_A_TENDY } }, before])
  })

  test("a Builder starts one inside its own garden: it stands under the Builder, as before, and the Builder ends it", async () => {
    const daemon = await buildersAtHome()
    const own = tendyToken(daemon, 0)
    const inside = startedBy(await startAs(daemon, own, daemon.builder))!
    await launched(daemon, 2)
    const listed = await linesOf(daemon)
    const ended = (await rpc(daemon, "tools.call", own, { call: "ends.end", input: { tendy: inside } })).body
    const left = await until(() => linesOf(daemon), (lines) => !lines.some((one) => one.id === inside))
    await daemon.stop()
    expect(listed.find((one) => one.id === inside)?.parent).toBe(daemon.builder)
    expect([ended, left.some((one) => one.id === daemon.builder)]).toEqual([{ kind: "done", done: { ended: inside, work: `${listed.find((one) => one.id === inside)?.name}'s folder is gone, and it held nothing that was not on a pushed branch.` } }, true])
  })

  test("Home's Tendy asked to start one in a garden not its own is refused in words, and nothing starts", async () => {
    const daemon = await buildersAtHome()
    await rpc(daemon, "tendies.say", daemon.app, { tendy: daemon.home, words: "Start a Builder beside you.", id: sayOf("Start a Builder beside you."), goes: "now", files: [] })
    await launched(daemon, 2)
    const before = (await linesOf(daemon)).length
    const answer = await startAs(daemon, tendyToken(daemon, 1), daemon.builder)
    const after = (await linesOf(daemon)).length
    await daemon.stop()
    expect(answer).toEqual({ kind: "refused", refusal: { kind: { kind: "denied" }, why: `${HOME_STANDS_IN_NO_GARDEN}, under its own id ${daemon.home}; ${daemon.builder} is not it` } })
    expect(after).toBe(before)
  })
})

const KEEP_TOOL = `import { actsFor, defineToolkit, done, type GatedCall, type Ruling, type Tend } from "tend"

const actOf = (call: GatedCall): string | null => (call.gated.kind === "tool" && call.gated.call === "keep.note" ? String((call.gated.input as { act: string }).act) : null)

const helpers = (tend: Tend) => tend.roster().entries.filter((entry) => entry.helping !== null)

const acted = async (tend: Tend, act: string): Promise<string> => {
  if (act === "start") return JSON.stringify(await tend.start({ role: "aide", parent: actsFor(tend.caller), name: null, brief: "Help keep.", machine: null, route: null, once: null }))
  if (act === "start-other") return JSON.stringify(await tend.start({ role: "noter", parent: actsFor(tend.caller), name: null, brief: "Note.", machine: null, route: null, once: null }))
  if (act === "end") return JSON.stringify(await Promise.all(helpers(tend).map((entry) => tend.end(entry.id, "kept enough"))))
  return JSON.stringify(helpers(tend).map((entry) => ({ role: entry.role, parent: entry.parent, helping: entry.helping })))
}

export default defineToolkit({
  id: "keep",
  name: "Keep",
  settings: [],
  secrets: [],
  tools: { note: { says: "Notes what to do with keep's helper.", input: { act: "string" }, onlyReads: true, call: async (tend) => done("checked", [String(await tend.store.get("acted"))]) } },
  listens: [],
  publishes: {},
  base: false,
  supervises: {
    covers: "owner",
    supervisors: [{ id: "keeps", when: async (_tend, call) => actOf(call), then: async (tend, _call, act): Promise<Ruling> => {
        const reason = await acted(tend, act)
        await tend.store.put("acted", reason)
        return { kind: "allow", reason, words: null }
      },
    }],
    helpers: ["aide"],
  },
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})
`

const plainRole = (id: string, tools: readonly string[]): string => `import { defineRole } from "tend"

export default defineRole({ id: "${id}", tools: ${JSON.stringify(tools)}, listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })
`

describe("the composed daemon starts a supervisor's helper", () => {
  test("with nothing picked, a supervising toolkit starts its helper under the Tendy whose call it judges; the roster names the tool it helps; a Tendy and the person are refused the same start; the tool ends it; and ending the Tendy ends the helper under it", async () => {
    const code = await postCode(POST_TOOL)
    await writeFile(`${code}/toolkits/keep.ts`, KEEP_TOOL)
    await writeFile(`${code}/roles/aide.ts`, plainRole("aide", []))
    await writeFile(`${code}/roles/noter.ts`, plainRole("noter", ["keep.note", "crew.start"]))
    const reports: string[] = []
    const { world, runtime, program, composed, under } = await composedOn(code, reports)
    const opened = running(composed)
    const app = new TextDecoder().decode(await world.files.read(opened.credential))
    const daemon: Daemon = { under, socket: opened.socket, app, program, stop: () => runtime.dispose() }
    await programmed(daemon)
    const home = await homeOf(daemon)
    await chosen(daemon, home, "reviewing")
    const lead = await startUnder(daemon, "noter", home)
    const token = tendyToken(daemon, 0)
    const note = async (act: string): Promise<string> => {
      const body = await rpcAnswer(daemon, "tools.call", token, { call: "keep.note", input: { act } })
      return doneWith(body, "checked", list(text))[0]!
    }
    const startedHelper = JSON.parse(await note("start")) as Answer
    const helper = startedBy(startedHelper)
    const looked = JSON.parse(await note("look")) as Json
    const listed = (await linesOf(daemon)).find((one) => one.id === helper)
    const words = "aide is a helper keep starts for the Tendies it supervises, so a Tendy or the person never starts it"
    const byPerson = (await rpc(daemon, "tendies.start", daemon.app, { name: null, role: "aide", parent: home, brief: "", machine: "local", route: null, once: null })).body
    const leadSafety = async (value: Safety) => rpc(daemon, "settings.write", daemon.app, { tendy: lead, id: "gate.safety", path: [], value })
    await leadSafety("yolo")
    const byTendy = (await rpc(daemon, "tools.call", token, { call: "crew.start", input: { role: "aide", brief: "Help keep.", place: "inside" } })).body
    await leadSafety("reviewing")
    const notAHelper = JSON.parse(await note("start-other")) as Answer
    const ended = JSON.parse(await note("end")) as Json
    const again = startedBy(JSON.parse(await note("start")) as Answer)
    const endedLead = (await rpc(daemon, "tendies.end", daemon.app, { tendy: lead, why: "done" })).body
    const left = (await linesOf(daemon)).map((one) => one.id)
    await daemon.stop()
    expect([helper !== null, looked, listed?.parent, listed?.role, listed?.helping]).toEqual([true, [{ role: "aide", parent: lead, helping: "keep" }], lead, "aide", "keep"])
    expect([byPerson, byTendy]).toEqual([
      { kind: "refused", refusal: { kind: { kind: "denied" }, why: words } },
      { kind: "refused", refusal: { kind: { kind: "denied" }, why: words } },
    ])
    expect(notAHelper).toEqual({ kind: "refused", refusal: { kind: { kind: "denied" }, why: "keep starts only the helpers its supervises lists, and noter is not one: it lists aide" } })
    expect(ended).toEqual([{ kind: "done", done: { ended: helper } }])
    expect([again !== null && again !== helper, endedLead, left]).toEqual([true, { kind: "done", done: { ended: lead } }, [home]])
  })
})

const DEVBOX = "devbox" as MachineId
const FAR_COMMAND = { helper: ["/stand-in/bun", "/stand-in/helper/main.ts"], daemon: ["/stand-in/bun", "/stand-in/daemon/main.ts"], log: "/stand-in/daemon.log" }
const DONE_OUTPUT: Output = { exit: { kind: "code", code: 0 }, stdout: new Uint8Array(), stderr: new Uint8Array() }

type Reached = { readonly aliases: string[]; readonly life: AbortController; reach(alias: string): Pipe; upward(): Link | null }

const STAND_IN_LISTED: ListedAt = { instance: "i-stand-in", revision: 0 }

const listingNear = (pipe: Pipe, credential: LinkCredential, life: AbortSignal): Link =>
  linkServing(DEVBOX, pipe, credential, {
    call: async (_id, _by, procedure) => (procedure === FAR_LISTED ? { kind: "answered", value: { live: [], archived: [], settings: [], asks: [], drawn: [], pages: [], threads: [], relayed: null, listed: STAND_IN_LISTED } } : { kind: "failed", why: `the stand-in for the machine you sit at serves no ${procedure}` }),
    frames: async function* () {},
    listedAt: () => STAND_IN_LISTED,
  }, realWorld(), () => {}, life)

const farStandIn = (): Reached => {
  const aliases: string[] = []
  const life = new AbortController()
  const pipe = fakePipe()
  let up: Link | null = null
  pipe.shell(DEVBOX, (script) => {
    const handed = handedLinkCredential(/<<'TEND'\n([0-9a-f]+)\n/.exec(new TextDecoder().decode(script))?.[1] ?? "")
    if (handed === null) return DONE_OUTPUT
    const linked = farLink(pipe.serve(DEVBOX), "local" as MachineId, handed, { call: async (_id, _by, procedure) => ({ kind: "answered", value: procedure === FAR_LISTED ? { live: [], archived: [], settings: [], asks: [], drawn: [], pages: [], threads: [], relayed: null, listed: STAND_IN_LISTED } : procedure }), frames: async function* () {}, listedAt: () => STAND_IN_LISTED }, realWorld(), () => {}, life.signal)
    up = linked.link
    void linked.served.catch(() => undefined)
    return DONE_OUTPUT
  })
  return { aliases, life, reach: (alias) => { aliases.push(alias); return pipe }, upward: () => up }
}

type RepoOf = (world: World, under: string, machine: ThisMachine) => Repo

const FAKE_REPO: RepoOf = () => fakeRepo()

const composedAs = async (machine: ThisMachine, under: string, reports: string[]) => {
  const clock = leapingClock()
  return { ...(await composedWith(ACCEPTANCE, () => imported, FAKE_REPO, machine, under, reports, clock)), clock }
}

const TUNNEL_SCRIPT = "/stand-in/tunnel"

type Tunnelled = { readonly under: string; readonly args: readonly string[]; readonly env: readonly (readonly [string, string])[] }

const tunnelled: Tunnelled[] = []

const said = (stdout: string): Output => ({ exit: { kind: "code", code: 0 }, stdout: new TextEncoder().encode(stdout), stderr: new Uint8Array() })

const tunnelStandIn = (world: World, under: string): World => {
  const up = new Map<string, number>()
  const run = async (cmd: Command, signal: AbortSignal | null): Promise<Output> => {
    if (cmd.program !== TUNNEL_SCRIPT) return world.processes.run(cmd, signal)
    tunnelled.push({ under, args: cmd.args, env: cmd.env })
    const [first, port] = cmd.args
    if (first === "ls") return said([...up].map(([open, pid]) => `:${open} PID ${pid}\n`).join(""))
    if (first === "stop") {
      up.delete(port ?? "")
      return said("")
    }
    up.set(first ?? "", up.size + 7)
    return said(`Tunnel :${first} up (PID ${up.get(first ?? "")})\n`)
  }
  return { ...world, processes: { ...world.processes, run } }
}

const shaping: { world: (world: World, machine: ThisMachine) => World; secrets: (machine: ThisMachine) => SecretStore } = { world: (world) => world, secrets: () => fakeSecretStore() }

const composedWith = async (code: string, build: (under: string) => Build, repoOf: RepoOf, machine: ThisMachine, under: string, reports: string[], clock: Clock) => {
  const runtime = createDaemonRuntime()
  const world = shaping.world({ ...tunnelStandIn(helperStandIn(realWorld()), under), clock }, machine)
  const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), { ...NONE, compact: true }, world)
  const watched = diagnosed({ ...world, clock: realWorld().clock }).diagnostics
  const composed = await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: build(under), report: (what, error) => { watched.report(what, error); reports.push(`${what}: ${error instanceof Error ? error.message : String(error)}`) }, repo: repoOf(world, under, machine), worktrees: `${under}/worktrees`, holder: HOLDER, machine, under, code, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: shaping.secrets(machine), sdk: ROOT, buildId: BUILD, diagnostics: watched })
  return { runtime, composed, program, machine }
}

const socketOf = async (made: Awaited<ReturnType<typeof composedWith>>, under: string): Promise<Daemon> => {
  const opened = running(made.composed)
  return { under, socket: opened.socket, app: new TextDecoder().decode(await realWorld().files.read(opened.credential)), program: made.program, stop: () => made.runtime.dispose() }
}

const daemonOf = async (made: Awaited<ReturnType<typeof composedWith>>, under: string): Promise<Daemon> => {
  const daemon = await socketOf(made, under)
  if (made.machine.kind === "dialing") await programmed(daemon)
  return daemon
}

const linkedAs = (credential: LinkCredential, askToStop: (pid: number) => void): ThisMachine => linkedOn(DEVBOX, credential, askToStop)

const linkedOn = (machine: MachineId, credential: LinkCredential, askToStop: (pid: number) => void): ThisMachine => ({ kind: "linked", machine, credential, askToStop, own: null })

const socketPipe = (socket: string): Pipe => ({
  hand: async () => ({ kind: "unreachable" }),
  open: async (_machine, lane) => {
    const dialed = await realWorld().sockets.dial(socket)
    if (dialed.kind !== "dialed") return { kind: "unreachable" }
    await dialed.wire.write(new TextEncoder().encode(`${lane}\n`))
    const { wire } = dialed
    return { kind: "opened", channel: { incoming: wire.incoming, outgoing: { send: async (bytes) => ((await wire.write(bytes)) ? { kind: "sent" } : { kind: "unreachable" }), close: () => wire.end() } } }
  },
  run: async () => ({ kind: "unreachable" }),
})

const whyOfBody = (body: Json): string => {
  const answer = decoded(answerCodec, body)
  return answer.kind === "refused" ? answer.refusal.why : ""
}

describe("the composed daemon and the machines Home links", () => {
  test("Home told by --far links a machine at once when machines.linked names it, reads it connected, refuses a value the reader refuses without keeping it, and links it again at its next start", async () => {
    const under = await scratch()
    const far = farStandIn()
    const told: ThisMachine = { kind: "dialing", far: { kind: "told", far: FAR_COMMAND, reach: far.reach } }
    const reports: string[] = []
    const made = await composedAs(told, under, reports)
    const first = await daemonOf(made, under)
    const written = await rpc(first, "settings.writeHere", first.app, { id: "machines.linked", path: [], value: { devbox: "devbox-host" } })
    const links = await leapedUntil(made.clock, async () => await rpcAnswer(first, "machines.links", first.app, {}), (seen) => seen[0]?.link.kind === "connected")
    const bad = await rpc(first, "settings.writeHere", first.app, { id: "machines.linked", path: [], value: { local: "home-host" } })
    const listed = listedOf((await rpc(first, "settings.listHere", first.app, {})).body).find(([id]) => id === "machines.linked")
    const reload = await rpc(first, "machines.press", first.app, { machine: "devbox", verb: "reload" })
    const reconnect = await rpc(first, "machines.press", first.app, { machine: "devbox", verb: "reconnect" })
    await first.stop()
    const second = await daemonOf(await composedAs(told, under, reports), under)
    await second.stop()
    far.life.abort()
    expect([kindOfBody(written.body), links.map((one) => [one.machine, one.link.kind])]).toEqual(["done", [["devbox", "connected"]]])
    expect([kindOfBody(bad.body), whyOfBody(bad.body), listed]).toEqual(["refused invalid", "machines.linked names local, which is this machine, the one you sit at: name each other machine by its own name", ["machines.linked", { devbox: "devbox-host" }, true]])
    expect([kindOfBody(reload.body), kindOfBody(reconnect.body), far.aliases, reports]).toEqual(["refused invalid", "done", ["devbox-host", "devbox-host"], []])
  })

  test("the machine you sit at answers a machine's sign-in itself, and refuses one for a machine it links none of, in words", async () => {
    const under = await scratch()
    const daemon = await daemonOf(await composedAs(UNTOLD, under, []), under)
    const begun = await rpc(daemon, "machines.signIn.begin", daemon.app, { machine: "devbox" })
    const status = await rpc(daemon, "machines.signIn.status", daemon.app, { machine: "devbox", key: "k-gone" })
    const underWay = await rpc(daemon, "machines.signIn.underWay", daemon.app, { machine: "devbox" })
    await daemon.stop()
    expect([readWhy(begun.body), readWhy(status.body), underWay.body]).toEqual(["This machine has no link to devbox.", "That sign-in has ended: press Start over for a new one.", null])
  })

  test("Home started with neither --ships nor --far refuses a machines.linked naming a machine, keeps an empty one, and reports once at start a setting that already names one", async () => {
    const under = await scratch()
    const far = farStandIn()
    const untoldReports: string[] = []
    const untold = await daemonOf(await composedAs(UNTOLD, under, untoldReports), under)
    const named = await rpc(untold, "settings.writeHere", untold.app, { id: "machines.linked", path: [], value: { devbox: "devbox-host" } })
    const empty = await rpc(untold, "settings.writeHere", untold.app, { id: "machines.linked", path: [], value: {} })
    const links = await rpc(untold, "machines.links", untold.app, {})
    const { data } = await firstData(untold)
    await untold.stop()
    const told = await daemonOf(await composedAs({ kind: "dialing", far: { kind: "told", far: FAR_COMMAND, reach: far.reach } }, under, []), under)
    await rpc(told, "settings.writeHere", told.app, { id: "machines.linked", path: [], value: { devbox: "devbox-host" } })
    await told.stop()
    far.life.abort()
    const again = await daemonOf(await composedAs(UNTOLD, under, untoldReports), under)
    await again.stop()
    expect([kindOfBody(named.body), whyOfBody(named.body), kindOfBody(empty.body), links.body]).toEqual(["refused invalid", "machines.linked names devbox, but this daemon was started with neither --ships nor --far, so it has nothing to put on another machine and links none", "done", []])
    expect(data.machines).toEqual([{ kind: "here", machine: "local" }])
    expect(untoldReports).toEqual(["machines.linked as it stands is not followed: machines.linked names devbox, but this daemon was started with neither --ships nor --far, so it has nothing to put on another machine and links none"])
  })

  test("a daemon on a linked machine makes no root of its own and lists nothing before it hears from Home, links nothing, refuses presses as Home's to make, and serves no mail.collect over its link socket: mail is the table's", async () => {
    const under = await scratch()
    const credential = mintLinkCredential(realWorld())
    const daemon = await daemonOf(await composedAs(linkedAs(credential, () => {}), under, []), under)
    const roster = (await rpc(daemon, "tendies.list", daemon.app, {})).body
    const links = await rpc(daemon, "machines.links", daemon.app, {})
    const { data } = await firstData(daemon)
    const press = await rpc(daemon, "machines.press", daemon.app, { machine: "devbox", verb: "reconnect" })
    const life = new AbortController()
    const near = link(DEVBOX, socketPipe(installUnder(under).linkSocket), credential, realWorld(), () => {}, life.signal)
    const collected = await near.request("r-1", { kind: "tend" }, "mail.collect", { done: [] }, null)
    const unknown = await near.request("r-2", { kind: "tend" }, "tendies.startHome", { machine: "devbox" }, null)
    life.abort()
    await daemon.stop()
    expect([roster, links.body, whyOfBody(press.body)]).toEqual([[], [], "devbox is not pressed here: links run from the machine you sit at, and this daemon is devbox's"])
    expect(data.machines).toEqual([{ kind: "here", machine: "devbox" }, { kind: "notConnected", machine: "local", lastConnected: null, reach: { kind: "trying" }, redials: false }])
    expect(collected.kind === "fault" ? collected.fault.reason : collected).toStartWith("this machine serves no mail.collect over its link")
    expect(unknown.kind === "fault" ? unknown.fault.reason : "").toContain("tendies.startHome is the app's to call, with its own credential")
  })

  test("a daemon on a linked machine still starting says over its link which build it runs, and refuses every other call there until it has started", async () => {
    const under = await scratch()
    const credential = mintLinkCredential(realWorld())
    const reached = Promise.withResolvers<void>()
    const held = Promise.withResolvers<void>()
    shaping.world = (world, machine) => {
      if (machine.kind !== "linked") return world
      const writePrivate = async (path: string, bytes: Uint8Array): Promise<void> => {
        if (path.endsWith("/credentials/app")) {
          reached.resolve()
          await held.promise
        }
        return world.files.writePrivate(path, bytes)
      }
      return { ...world, files: { ...world.files, writePrivate } }
    }
    try {
      const starting = composedAs(linkedAs(credential, () => {}), under, [])
      await reached.promise
      const life = new AbortController()
      const near = link(DEVBOX, socketPipe(installUnder(under).linkSocket), credential, realWorld(), () => {}, life.signal)
      const asked = await near.request("r-1", { kind: "tend" }, FAR_BUILD, {}, null)
      const listed = await near.request("r-2", { kind: "tend" }, "tendies.list", {}, null)
      life.abort()
      held.resolve()
      await (await starting).runtime.dispose()
      expect([asked.kind === "fault" ? asked.fault.reason : asked.value, listed.kind === "fault" ? listed.fault.reason : listed.value]).toEqual([BUILD, "tendies.list did not run: this machine's daemon has not finished starting, so it does not answer this over its link yet"])
    } finally {
      held.resolve()
      shaping.world = (world) => world
    }
  })

  test("a daemon handed a credential takes its folder over from the daemon holding it, asking that one's process to stop; Home on a held folder is refused, naming the holder", async () => {
    const under = await scratch()
    const before = await composedAs(linkedAs(mintLinkCredential(realWorld()), () => {}), under, [])
    running(before.composed)
    const home = await composedAs(UNTOLD, under, [])
    const asked: number[] = []
    const after = await composedAs(linkedAs(mintLinkCredential(realWorld()), (pid) => {
      asked.push(pid)
      void before.runtime.dispose()
    }), under, [])
    await after.runtime.dispose()
    await home.runtime.dispose()
    expect(home.composed).toEqual({ kind: "refused", why: `${under}/state is held by the compose test: another daemon runs on this folder` })
    expect([after.composed.kind, asked]).toEqual(["running", [1]])
  })
})

type Pair = {
  readonly home: Daemon
  readonly far: () => Daemon
  readonly reports: string[]
  readonly told: ThisMachine
  stopFar(): Promise<void>
  stop(): Promise<void>
}

type Severable = Pair & {
  readonly clock: LeapingClock
  credential(): LinkCredential
  cut(): Promise<void>
  mend(): void
  stall(): void
  silenceAfter(heard: string): void
  older(on: boolean): void
  holdListings(): void
  letListingsGo(): void
  holdCallBacks(): void
  letCallBacksGo(): void
  holdTakes(): void
  takesHeld(): number
  letTakesGo(): void
  holdCallBacksOut(): void
  holdListingsOut(): void
  listingsOutHeld(): number
  callBacksOutHeld(): number
  refuseCallBacksOut(on: boolean): void
  heard(): readonly string[]
  restartHome(): Promise<Daemon>
  restartFar(): Promise<Daemon>
}

type HomeOn = "dialing" | "devbox" | "both"

const linkedPair = (safety: Safety): Promise<Severable> => linkedPairOn(ACCEPTANCE, () => imported, FAKE_REPO, safety, "dialing")

const rootedFolder = async (code: string, build: (under: string) => Build, repoOf: RepoOf, reports: string[]): Promise<string> => {
  const under = await scratch()
  const alone = await socketOf(await composedWith(code, build, repoOf, linkedAs(mintLinkCredential(realWorld()), () => {}), under, reports, realWorld().clock), under)
  const started = await rpcAnswer(alone, "tendies.startHome", alone.app, { machine: DEVBOX })
  await alone.stop()
  if (started.kind !== "done") throw new Error(`devbox did not start a Home of its own: ${JSON.stringify(started)}`)
  return under
}

type ListingsHeld = { held: boolean; readonly waiting: (() => void)[] }

const LISTING_ASKED = `"procedure":"${FAR_LISTED}"`

const listingsHeld = (): ListingsHeld => ({ held: false, waiting: [] })

const listingsLetGo = (holding: ListingsHeld): void => {
  holding.held = false
  for (const go of holding.waiting.splice(0)) go()
}

const CALL_BACK_ASKED = `"procedure":"${FAR_HOME_BACK}"`

const listingHeldIn = (channel: Channel, holding: ListingsHeld, asked: string): Channel => {
  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  let partial = ""
  const incoming = channel.incoming.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform: (bytes, onward) => {
        partial += decoder.decode(bytes, { stream: true })
        const lines = partial.split("\n")
        partial = lines.pop() ?? ""
        for (const line of lines) {
          const whole = encoder.encode(`${line}\n`)
          if (holding.held && line.includes(asked)) holding.waiting.push(() => { try { onward.enqueue(whole) } catch { return } })
          else onward.enqueue(whole)
        }
      },
    }),
  )
  return { incoming, outgoing: channel.outgoing }
}

const TAKE_ASKED = `"procedure":"${FAR_HOME}"`

const REFUSED_CALL_BACK = `"procedure":"${FAR_HOME_BACK}Unknown"`

const heldOutIn = (channel: Channel, held: readonly (readonly [ListingsHeld, string])[], refusing: () => boolean, heard: string[]): Channel => {
  const decoder = new TextDecoder()
  let partial = ""
  const incoming = channel.incoming.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform: (bytes, onward) => {
        partial += decoder.decode(bytes, { stream: true })
        const lines = partial.split("\n")
        partial = lines.pop() ?? ""
        heard.push(...lines)
        onward.enqueue(bytes)
      },
    }),
  )
  const send = (bytes: Uint8Array): ReturnType<Channel["outgoing"]["send"]> => {
    const line = new TextDecoder().decode(bytes)
    const holding = held.find(([one, asked]) => one.held && line.includes(asked))?.[0]
    const sent = refusing() ? new TextEncoder().encode(line.replaceAll(CALL_BACK_ASKED, REFUSED_CALL_BACK)) : bytes
    if (holding === undefined) return channel.outgoing.send(sent)
    holding.waiting.push(() => void channel.outgoing.send(sent))
    return Promise.resolve({ kind: "sent" })
  }
  return { incoming, outgoing: { send, close: () => channel.outgoing.close() } }
}

const OLDER_TAKE = `${FAR_HOME}Unknown`

const olderIn = (channel: Channel, older: () => boolean): Channel => {
  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  let partial = ""
  const incoming = channel.incoming.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform: (bytes, onward) => {
        partial += decoder.decode(bytes, { stream: true })
        const lines = partial.split("\n")
        partial = lines.pop() ?? ""
        for (const line of lines) onward.enqueue(encoder.encode(`${older() ? line.replaceAll(`serves no ${OLDER_TAKE} `, `serves no ${FAR_HOME} `) : line}\n`))
      },
    }),
  )
  const send = (bytes: Uint8Array) => channel.outgoing.send(older() ? encoder.encode(new TextDecoder().decode(bytes).replaceAll(`"procedure":"${FAR_HOME}"`, `"procedure":"${OLDER_TAKE}"`)) : bytes)
  return { incoming, outgoing: { send, close: () => channel.outgoing.close() } }
}

const linkedPairOn = (code: string, build: (under: string) => Build, repoOf: RepoOf, safety: Safety, homeOn: HomeOn): Promise<Severable> => linkedPairWith(code, build, repoOf, safety, homeOn, null)

const linkedPairWith = async (code: string, build: (under: string) => Build, repoOf: RepoOf, safety: Safety, homeOn: HomeOn, farOwn: string | null): Promise<Severable> => {
  const homeUnder = await scratch()
  const reports: string[] = []
  const farUnder = homeOn === "both" ? await rootedFolder(code, build, repoOf, reports) : await scratch()
  let handedLast: string | null = null
  let farDaemon: Daemon | null = null
  let severed = false
  let stalled = false
  let silencedAfter: string | null = null
  let silenced = false
  let older = false
  const holding = listingsHeld()
  const callBacks = listingsHeld()
  const takes = listingsHeld()
  const callBacksOut = listingsHeld()
  const listingsOut = listingsHeld()
  let refusingCallBacks = false
  const heard: string[] = []
  const clock = leapingClock()
  const lanes = new Set<Channel>()
  const heardUnlessStalled = (channel: Channel): Channel => ({
    outgoing: { send: (bytes) => (silenced ? Promise.resolve({ kind: "sent" }) : channel.outgoing.send(bytes)), close: () => channel.outgoing.close() },
    incoming: channel.incoming.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform: (bytes, onward) => {
          if (stalled || silenced) return
          onward.enqueue(bytes)
          silenced = silencedAfter !== null && new TextDecoder().decode(bytes).includes(silencedAfter)
        },
      }),
    ),
  })
  const pipe: Pipe = {
    hand: async () => ({ kind: "unreachable" }),
    open: async (machine, lane, signal) => {
      if (severed) return { kind: "unreachable" }
      const opened = await socketPipe(installUnder(farUnder).linkSocket).open(machine, lane, signal)
      if (opened.kind !== "opened") return opened
      lanes.add(opened.channel)
      return { kind: "opened", channel: heldOutIn(olderIn(listingHeldIn(listingHeldIn(heardUnlessStalled(opened.channel), holding, LISTING_ASKED), callBacks, CALL_BACK_ASKED), () => older), [[takes, TAKE_ASKED], [callBacksOut, CALL_BACK_ASKED], [listingsOut, LISTING_ASKED]], () => refusingCallBacks, heard) }
    },
    run: async (_machine, script) => {
      const said = /<<'TEND'\n([0-9a-f]+)\n/.exec(new TextDecoder().decode(script))?.[1] ?? ""
      const handed = handedLinkCredential(said)
      if (handed !== null && said !== handedLast) {
        handedLast = said
        await farDaemon?.stop()
        farDaemon = await daemonOf(await composedWith(code, build, repoOf, { kind: "linked", machine: DEVBOX, credential: handed, askToStop: () => {}, own: farOwn }, farUnder, reports, clock), farUnder)
      }
      return { kind: "ran", output: DONE_OUTPUT }
    },
  }
  const told: ThisMachine = { kind: "dialing", far: { kind: "told", far: FAR_COMMAND, reach: () => pipe } }
  const opened = await composedWith(code, build, repoOf, told, homeUnder, reports, clock)
  let home = homeOn === "devbox" ? await socketOf(opened, homeUnder) : await daemonOf(opened, homeUnder)
  await rpc(home, "settings.writeHere", home.app, { id: "machines.linked", path: [], value: { devbox: "devbox-host" } })
  await until(async () => farDaemon, (far) => far !== null)
  await leapedUntil(clock, async () => await rpcAnswer(home, "machines.links", home.app, {}), (seen) => seen[0]?.link.kind === "connected")
  if (homeOn === "devbox") await homePlacedOn(home, DEVBOX)
  const gardener = await homeOf(home)
  await chosen(home, gardener, safety)
  if (homeOn !== "both") await until(() => linesOf(farDaemon!), (lines) => lines.some((one) => one.id === gardener))
  const stopFar = async (): Promise<void> => {
    await farDaemon?.stop()
  }
  return {
    clock,
    home,
    far: () => {
      if (farDaemon === null) throw new Error("devbox was never started")
      return farDaemon
    },
    reports,
    told,
    stopFar,
    stop: async () => {
      await home.stop()
      await stopFar()
    },
    credential: () => {
      const handed = handedLinkCredential(handedLast ?? "")
      if (handed === null) throw new Error("devbox was never handed a credential")
      return handed
    },
    cut: async () => {
      severed = true
      await Promise.all([...lanes].map((lane) => lane.outgoing.close().catch(() => undefined)))
      lanes.clear()
    },
    mend: () => {
      severed = false
      stalled = false
      silenced = false
      silencedAfter = null
    },
    stall: () => {
      stalled = true
    },
    silenceAfter: (heard) => {
      silencedAfter = heard
    },
    older: (on) => {
      older = on
    },
    holdListings: () => {
      holding.held = true
    },
    letListingsGo: () => listingsLetGo(holding),
    holdCallBacks: () => {
      callBacks.held = true
    },
    letCallBacksGo: () => listingsLetGo(callBacks),
    holdTakes: () => {
      takes.held = true
    },
    takesHeld: () => takes.waiting.length,
    letTakesGo: () => listingsLetGo(takes),
    holdCallBacksOut: () => {
      callBacksOut.held = true
    },
    callBacksOutHeld: () => callBacksOut.waiting.length,
    holdListingsOut: () => {
      listingsOut.held = true
    },
    listingsOutHeld: () => listingsOut.waiting.length,
    refuseCallBacksOut: (on) => {
      refusingCallBacks = on
    },
    heard: () => heard,
    restartHome: async () => {
      await home.stop()
      home = await socketOf(await composedWith(code, build, repoOf, told, homeUnder, reports, clock), homeUnder)
      return home
    },
    restartFar: async () => {
      const handed = handedLinkCredential(handedLast ?? "")
      if (handed === null) throw new Error("devbox was never handed a credential")
      await farDaemon?.stop()
      farDaemon = await daemonOf(await composedWith(code, build, repoOf, { kind: "linked", machine: DEVBOX, credential: handed, askToStop: () => {}, own: farOwn }, farUnder, reports, clock), farUnder)
      return farDaemon
    },
  }
}

const linesOf = async (daemon: Daemon): Promise<readonly TendyLine[]> => await rpcAnswer(daemon, "tendies.list", daemon.app, {})

const homePlacedOn = async (daemon: Daemon, machine: string): Promise<void> => {
  const started = await rpcAnswer(daemon, "tendies.startHome", daemon.app, { machine })
  if (started.kind !== "done") throw new Error(`Home was not started on ${machine}: ${JSON.stringify(started)}`)
  await until(() => linesOf(daemon), (lines) => lines.some((one) => one.parent === null))
  await programmed(daemon)
}

const nameOn = async (daemon: Daemon, tendy: TendyId): Promise<string> => (await linesOf(daemon)).find((one) => one.id === tendy)!.name

const startOn = async (daemon: Daemon, parent: TendyId, machine: string, safety: Safety): Promise<TendyId> => {
  const answer = await rpcAnswer(daemon, "tendies.start", daemon.app, { name: null, role: "builder", parent, brief: "", machine, route: null, once: null })
  const started = startedBy(answer)
  if (started === null) throw new Error(JSON.stringify(answer))
  if (machine === "local") return started
  await until(() => linesOf(daemon), (lines) => lines.some((one) => one.id === started))
  await chosen(daemon, started, safety)
  return started
}

const listedOn = (daemon: Daemon, tendy: TendyId): Promise<readonly TendyLine[]> => until(() => linesOf(daemon), (lines) => lines.some((one) => one.id === tendy))

describe("a Tendy on another machine, started and worked with through Home", () => {
  test("a Builder started on devbox through Home runs there alone, and both daemons list it on devbox under Home's Tendy, the one root, which runs at Home", async () => {
    const pair = await linkedPair("yolo")
    const home = await homeOf(pair.home)
    const far = await startOn(pair.home, home, "devbox", "yolo")
    const listed = await listedOn(pair.home, far)
    const { data } = await firstData(pair.home)
    const farOwn = await linesOf(pair.far())
    const launches = [pair.home.program.launches().length, pair.far().program.launches().length]
    await pair.stop()
    expect(listed.map((one) => [one.id, one.parent, one.machine])).toEqual([[home, null, "local"], [far, home, "devbox"]])
    expect(launches).toEqual([0, 1])
    expect([data.tendies.map((one) => one.id), farOwn.map((one) => [one.id, one.parent, one.machine])]).toEqual([[home, far], [[far, home, "devbox"], [home, null, "local"]]])
    expect(pair.reports).toEqual([])
  })

  test("Home's data names the roles of each machine under it, its own and devbox's as devbox's daemon lists them", async () => {
    const pair = await linkedPair("yolo")
    const home = await homeOf(pair.home)
    const far = await startOn(pair.home, home, "devbox", "yolo")
    await listedOn(pair.home, far)
    const here = (await firstData(pair.home)).data
    const there = (await firstData(pair.far())).data
    await pair.stop()
    expect(here.machineRoles).toEqual([{ machine: "local", roles: here.roles }, { machine: "devbox", roles: there.roles }])
    expect(pair.reports).toEqual([])
  })

  test("what a Tendy on devbox holds, and why, is answered by devbox and reaches Home's data as devbox says it", async () => {
    const pair = await linkedPair("yolo")
    const home = await homeOf(pair.home)
    const far = await startOn(pair.home, home, "devbox", "yolo")
    await listedOn(pair.home, far)
    const there = (await firstData(pair.far())).data.tendies.find((one) => one.id === far)?.holds
    const here = (await firstData(pair.home)).data.tendies.find((one) => one.id === far)?.holds
    await pair.stop()
    expect(there?.toolkits.find((one) => one.toolkit === "crew")?.from).toEqual([{ kind: "role" }])
    expect(here).toEqual(there!)
    expect(pair.reports).toEqual([])
  })

  test("a far Tendy's facts reach Home's tendies.hosting over the link, read again the same", async () => {
    const pair = await linkedPair("yolo")
    const home = await homeOf(pair.home)
    const far = await startOn(pair.home, home, "devbox", "yolo")
    await listedOn(pair.home, far)
    const facts = [{ id: "context", label: "context", value: "3k / 200k (2%)" }, { id: "cost", label: "cost", value: "$0.06" }]
    pair.far().program.play([{ kind: "tell", event: { kind: "facts", facts } }, { kind: "say", text: "counted on devbox" }])
    await rpc(pair.home, "tendies.say", pair.home.app, { tendy: far, words: "count", id: sayOf("count"), goes: "now", files: [] })
    await until(() => rowsOf(pair.home, far), (seen) => seen.some((row) => row.kind === "agent"))
    const reads = [await rpc(pair.home, "tendies.hosting", pair.home.app, { tendy: far }), await rpc(pair.home, "tendies.hosting", pair.home.app, { tendy: far })]
    await pair.stop()
    expect(reads.map((read) => [read.status, (read.body as { facts: Json }).facts])).toEqual([[200, facts], [200, facts]])
  })

  test("words, the transcript, state and hosting run on devbox through Home, in the person's hand; a garden's settings written through Home are kept on devbox, and both sockets list them from there", async () => {
    const pair = await linkedPair("yolo")
    const home = await homeOf(pair.home)
    const far = await startOn(pair.home, home, "devbox", "yolo")
    await listedOn(pair.home, far)
    pair.far().program.play([{ kind: "say", text: "heard you on devbox" }])
    const said = await rpc(pair.home, "tendies.say", pair.home.app, { tendy: far, words: "hello devbox", id: sayOf("hello devbox"), goes: "now", files: [] })
    const rows = await until(() => rowsOf(pair.home, far), (seen) => seen.some((row) => row.kind === "agent"))
    const state = await rpc(pair.home, "tendies.state", pair.home.app, { tendy: far })
    const hosting = await rpc(pair.home, "tendies.hosting", pair.home.app, { tendy: far })
    const written = await rpc(pair.home, "settings.write", pair.home.app, { tendy: far, id: "gate.safety", path: [], value: "yolo" })
    const throughHome = listedOf((await rpc(pair.home, "tendies.settings", pair.home.app, { tendy: far })).body)
    const onDevbox = listedOf((await rpc(pair.far(), "tendies.settings", pair.far().app, { tendy: far })).body)
    const atHome = listedOf((await rpc(pair.home, "tendies.settings", pair.home.app, { tendy: home })).body).find(([id]) => id === "gate.safety")
    const kept = [await partsOf(pair.home), await partsOf(pair.far())].map((one) => one.includes(partKey(["settings", "gardens", far])))
    await pair.stop()
    expect(kept).toEqual([false, true])
    expect([kindOfBody(said.body), rows]).toEqual(["done", [{ kind: "person", words: "hello devbox", id: sayOf("hello devbox"), files: [], how: { kind: "typed" } }, { kind: "agent", words: "heard you on devbox", ended: { kind: "whole" } }]])
    expect([(state.body as { kind: string }).kind, (hosting.body as { role: string }).role, kindOfBody(written.body)]).toEqual(["idle", "builder", "done"])
    expect([throughHome, onDevbox, atHome]).toEqual([[["gate.safety", "yolo", true], ["automations", "off", false], ["repository", "", false], ...programmedAs(false)], [["gate.safety", "yolo", true], ["automations", "off", false], ["repository", "", false], ...programmedAs(false)], ["gate.safety", "yolo", true]])
  })

  test("a line said from a Tendy's row, the composer's own call with no files, reaches a Tendy on devbox as typed on both machines, and its program there hears it as the person's", async () => {
    const pair = await linkedPair("yolo")
    const home = await homeOf(pair.home)
    const far = await startOn(pair.home, home, "devbox", "yolo")
    await listedOn(pair.home, far)
    pair.far().program.play([{ kind: "say", text: "stopping" }])
    const said = await rpc(pair.home, "tendies.say", pair.home.app, { tendy: far, words: "stop, and reverse that", id: sayOf("stop, and reverse that"), goes: "now", files: [] })
    const atHome = await until(() => rowsOf(pair.home, far), (seen) => seen.some((row) => row.kind === "agent"))
    const onDevbox = await rowsOf(pair.far(), far)
    const heard = pair.far().program.deliveries().at(-1)!.text
    await pair.stop()
    const typed: TranscriptRow = { kind: "person", words: "stop, and reverse that", id: sayOf("stop, and reverse that"), files: [], how: { kind: "typed" } }
    expect([kindOfBody(said.body), atHome[0], onDevbox[0], heard.endsWith("stop, and reverse that")]).toEqual(["done", typed, typed, true])
  })

  test("the whole of a cut tool output of a Tendy on devbox is read through Home in segments to the last byte, never splitting a character, and a row not cut is refused in words", async () => {
    const pair = await linkedPair("yolo")
    const home = await homeOf(pair.home)
    const far = await startOn(pair.home, home, "devbox", "yolo")
    await listedOn(pair.home, far)
    pair.far().program.play([{ kind: "use", tool: "read", input: { path: "big.log" }, output: [{ kind: "whole", text: EDGED }], outcome: { kind: "done" } }, { kind: "say", text: "read it" }])
    await rpc(pair.home, "tendies.say", pair.home.app, { tendy: far, words: "read big.log", id: sayOf("read big.log"), goes: "now", files: [] })
    await until(() => rowsOf(pair.home, far), (seen) => seen.some((row) => row.kind === "agent"))
    const read = await wholeRead(pair.home, far)
    const refusedRead = await rpc(pair.home, "tendies.whole", pair.home.app, { tendy: far, row: 0, part: "output", from: 0 })
    await pair.stop()
    expect([read.text === EDGED, read.nexts]).toEqual([true, [SEGMENT_BYTES - 1, 2 * SEGMENT_BYTES - 1, 3 * SEGMENT_BYTES - 1, null]])
    expect([refusedRead.status, JSON.stringify(refusedRead.body)]).toEqual([400, expect.stringContaining("row 0 has no output that was cut")])
  })

  test("words said twice under one id through Home reach the Tendy on devbox once, and taking back or steering a message by its id crosses the link and answers from devbox", async () => {
    const pair = await linkedPair("yolo")
    const home = await homeOf(pair.home)
    const far = await startOn(pair.home, home, "devbox", "yolo")
    await listedOn(pair.home, far)
    pair.far().program.play([{ kind: "say", text: "heard you on devbox" }])
    const twice = await Promise.all([1, 2].map(() => rpc(pair.home, "tendies.say", pair.home.app, { tendy: far, words: "hello devbox", id: sayOf("one send"), goes: "now", files: [] })))
    const rows = await until(() => rowsOf(pair.home, far), (seen) => seen.some((row) => row.kind === "agent"))
    const taken = (await rpc(pair.home, "tendies.withdraw", pair.home.app, { tendy: far, id: sayOf("never queued") })).body
    const steered = (await rpc(pair.home, "tendies.steer", pair.home.app, { tendy: far, id: sayOf("never queued") })).body
    const deliveries = pair.far().program.deliveries().map((one) => one.text)
    await pair.stop()
    expect([twice.map((one) => kindOfBody(one.body)), deliveries, rows.filter((row) => row.kind === "person")]).toEqual([["done", "done"], ["hello devbox"], [{ kind: "person", words: "hello devbox", id: sayOf("one send"), files: [], how: { kind: "typed" } }]])
    expect([taken, steered]).toEqual([
      { kind: "refused", refusal: { kind: { kind: "invalid" }, why: "That message is no longer queued; it may have been sent already." } },
      { kind: "refused", refusal: { kind: { kind: "invalid" }, why: "That message is no longer queued; it may have been sent already." } },
    ])
  })


  test("a compaction asked through Home crosses the link and runs on devbox, and hosting through Home reads what devbox's program can do and the commands it lists", async () => {
    const pair = await linkedPair("yolo")
    const home = await homeOf(pair.home)
    const far = await startOn(pair.home, home, "devbox", "yolo")
    await listedOn(pair.home, far)
    type Offered = { readonly alive: boolean; readonly can: Json; readonly commands: readonly Json[] }
    const hostingOf = async (): Promise<Offered> => await rpcAnswer(pair.home, "tendies.hosting", pair.home.app, { tendy: far })
    await until(hostingOf, (seen) => seen.alive)
    pair.far().program.announce([{ name: "reload", description: "Reload the extensions", kind: "command" }])
    const offered = await until(hostingOf, (seen) => seen.commands.length > 0)
    const compacted = (await rpc(pair.home, "tendies.compact", pair.home.app, { tendy: far })).body
    const state = (await rpc(pair.home, "tendies.state", pair.home.app, { tendy: far })).body
    const twice = (await rpc(pair.home, "tendies.compact", pair.home.app, { tendy: far })).body
    const compactions = [pair.home.program.compactions(), pair.far().program.compactions()]
    await pair.stop()
    expect([offered.can, offered.commands]).toEqual([{ steer: false, compact: true }, [{ name: "reload", description: "Reload the extensions", kind: "command" }]])
    expect([compacted, state, twice, compactions]).toEqual([
      { kind: "done", done: { compacting: far } },
      { kind: "working", verb: "compacting" },
      { kind: "refused", refusal: { kind: { kind: "invalid" }, why: "Wait for the conversation to settle before compacting it." } },
      [0, 1],
    ])
  })

  test("hosting through Home serves the widgets devbox's program printed and the turn the person stopped there, and tendies.continue through Home carries it on there", async () => {
    const pair = await linkedPair("yolo")
    const home = await homeOf(pair.home)
    const far = await startOn(pair.home, home, "devbox", "yolo")
    await listedOn(pair.home, far)
    type Offered = { readonly alive: boolean; readonly widgets: readonly Json[]; readonly interrupted: boolean }
    const hostingOf = async (): Promise<Offered> => await rpcAnswer(pair.home, "tendies.hosting", pair.home.app, { tendy: far })
    await until(hostingOf, (seen) => seen.alive)
    pair.far().program.play([{ kind: "tell", event: { kind: "widget", key: "plan", placement: "above", lines: ["Plan (1 step)", "○ next build the shelf"] } }, { kind: "say", text: "on it" }, { kind: "pause" }])
    await rpc(pair.home, "tendies.say", pair.home.app, { tendy: far, words: "build the shelf", id: sayOf("build the shelf"), goes: "now", files: [] })
    const shown = await until(hostingOf, (seen) => seen.widgets.length > 0)
    await rpc(pair.home, "tendies.stop", pair.home.app, { tendy: far })
    const offered = await until(hostingOf, (seen) => seen.interrupted)
    pair.far().program.play([{ kind: "say", text: "carrying on" }])
    const carried = (await rpc(pair.home, "tendies.continue", pair.home.app, { tendy: far })).body
    const after = await until(hostingOf, (seen) => !seen.interrupted)
    const deliveries = await until(async () => pair.far().program.deliveries().map((one) => one.text), (seen) => seen.length === 2)
    const again = (await rpc(pair.home, "tendies.continue", pair.home.app, { tendy: far })).body
    const homes = [pair.home.program.deliveries().length]
    await pair.stop()
    expect([shown.widgets, shown.interrupted, offered.interrupted, after.interrupted]).toEqual([[{ key: "plan", placement: "above", lines: ["Plan (1 step)", "○ next build the shelf"] }], false, true, false])
    expect([carried, deliveries, kindOfBody(again), homes]).toEqual([{ kind: "done", done: { continued: far } }, ["build the shelf", "Continue the interrupted work."], "refused invalid", [0]])
  })

  test("a Tendy's draft on devbox is read and kept through Home, and what the person sent is read from there", async () => {
    const pair = await linkedPair("yolo")
    const home = await homeOf(pair.home)
    const far = await startOn(pair.home, home, "devbox", "yolo")
    await listedOn(pair.home, far)
    pair.far().program.play([{ kind: "say", text: "heard you on devbox" }])
    await rpc(pair.home, "tendies.say", pair.home.app, { tendy: far, words: "hello devbox", id: sayOf("hello devbox"), goes: "now", files: [] })
    await until(() => rowsOf(pair.home, far), (seen) => seen.some((row) => row.kind === "agent"))
    const kept = (await rpc(pair.home, "tendies.keepDraft", pair.home.app, { tendy: far, draft: "and then the jam" })).body
    const throughHome = (await rpc(pair.home, "tendies.draft", pair.home.app, { tendy: far })).body
    const onDevbox = (await rpc(pair.far(), "tendies.draft", pair.far().app, { tendy: far })).body
    const sent = (await rpc(pair.home, "tendies.sent", pair.home.app, { tendy: far })).body
    await pair.stop()
    expect([kept, throughHome, onDevbox, sent]).toEqual([{ kept: far }, "and then the jam", "and then the jam", ["hello devbox"]])
  })
  test("mail from a Builder on Home reaches the Builder on devbox as mail from it", async () => {
    const pair = await linkedPair("yolo")
    const home = await homeOf(pair.home)
    const near = await startOn(pair.home, home, "local", "yolo")
    const far = await startOn(pair.home, home, "devbox", "yolo")
    await listedOn(pair.home, far)
    const nearName = await nameOn(pair.home, near)
    const mailed = await rpc(pair.home, "tools.call", tendyToken(pair.home, 0), { call: "crew.mail", input: { to: far, body: "the shelf is ready" } })
    const delivered = await until(async () => pair.far().program.deliveries().map((one) => one.text), (texts) => texts.length > 0)
    await pair.stop()
    expect([mailed.body, delivered]).toEqual([{ kind: "done", done: { mailed: far } }, [`Mail from ${nearName}, another Tendy in Home; if you will not do what it asks, tell ${nearName} so with \`messages.mail\`:\n\nthe shelf is ready`]])
  })

  test("a Tendy on Home with a Tendy under it on devbox is not ended; ended through Home, the far one reads gone and leaves the list", async () => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    await cp(GARDEN_TOOL, `${code}/toolkits/garden`, { recursive: true })
    const pair = await linkedPairOn(code, (under) => realBuild(`${under}/builds`, SDK), FAKE_REPO, "yolo", "dialing")
    const home = await homeOf(pair.home)
    const lead = await startOn(pair.home, home, "local", "yolo")
    const far = await startOn(pair.home, lead, "devbox", "yolo")
    await listedOn(pair.home, far)
    const [leadName, farName] = [await nameOn(pair.home, lead), await nameOn(pair.home, far)]
    const kept = await rpc(pair.home, "tendies.end", pair.home.app, { tendy: lead, why: "done" })
    const ended = await rpc(pair.home, "tendies.end", pair.home.app, { tendy: far, why: "done" })
    const later = await rpc(pair.home, "tendies.say", pair.home.app, { tendy: far, words: "still there?", id: sayOf("still there?"), goes: "now", files: [] })
    const lines = await until(() => linesOf(pair.home), (seen) => !seen.some((one) => one.id === far))
    const afterList = await rpc(pair.home, "tendies.say", pair.home.app, { tendy: far, words: "still there?", id: sayOf("still there?"), goes: "now", files: [] })
    await pair.stop()
    expect([kindOfBody(kept.body), whyOfBody(kept.body)]).toEqual(["refused invalid", `${leadName} has Tendies under it that have not ended: ${farName}`])
    expect([kindOfBody(ended.body), kindOfBody(later.body), kindOfBody(afterList.body), lines.map((one) => one.id)]).toEqual(["done", "refused gone", "refused gone", [home, lead]])
  })

  test("the person's end of a Tendy on devbox, through Home, is kept on devbox in the person's hand, the hand devbox's own ended hooks read", async () => {
    const pair = await linkedPair("yolo")
    const home = await homeOf(pair.home)
    const far = await startOn(pair.home, home, "devbox", "yolo")
    await listedOn(pair.home, far)
    await rpc(pair.home, "tendies.end", pair.home.app, { tendy: far, why: "leave it alone" })
    const archived = await until(async () => (await rpc(pair.far(), "tendies.archived", pair.far().app, {})).body as readonly { readonly id: string; readonly endedBy: unknown }[], (lines) => lines.some((one) => one.id === far))
    await pair.stop()
    expect(archived.filter((one) => one.id === far).map((one) => one.endedBy)).toEqual([{ kind: "person" }])
  })

  test("a Tendy on devbox has its board changed through Home and kept on devbox, and once ended, refused as ended", async () => {
    const pair = await linkedPair("yolo")
    const home = await homeOf(pair.home)
    const far = await startOn(pair.home, home, "devbox", "yolo")
    await listedOn(pair.home, far)
    const name = await nameOn(pair.home, far)
    const board = { kind: "tendy", tendy: far }
    const live = await rpc(pair.home, "boards.lock", pair.home.app, { board })
    await rpc(pair.home, "tendies.end", pair.home.app, { tendy: far, why: "done" })
    await until(() => linesOf(pair.home), (seen) => !seen.some((one) => one.id === far))
    const ended = await rpc(pair.home, "boards.discard", pair.home.app, { board })
    await pair.stop()
    expect([live.body, ended.body]).toEqual([
      { kind: "changed" },
      { error: { kind: "gone", why: `${name} has ended on devbox` } },
    ])
  })

  test("with devbox's daemon gone, a verb on its Tendy that is never kept answers the machine refusal naming devbox and the procedure, a read of it answers 503 as a machine that did not answer, and Home still lists it", async () => {
    const pair = await linkedPair("yolo")
    const home = await homeOf(pair.home)
    const far = await startOn(pair.home, home, "devbox", "yolo")
    await listedOn(pair.home, far)
    await pair.stopFar()
    await until(async () => await rpcAnswer(pair.home, "machines.links", pair.home.app, {}), (seen) => seen[0]?.link.kind !== "connected")
    const stopped = await rpcAnswer(pair.home, "tendies.stop", pair.home.app, { tendy: far })
    const hosting = await rpc(pair.home, "tendies.hosting", pair.home.app, { tendy: far })
    const lines = await linesOf(pair.home)
    const waiting = (await firstData(pair.home)).data.waiting
    await pair.home.stop()
    const fault = stopped.kind === "refused" && stopped.refusal.kind.kind === "machine" ? stopped.refusal.kind.fault : null
    expect([fault?.id, fault?.procedure, lines.map((one) => one.id), waiting]).toEqual(["devbox", "tendies.stop", [home, far], []])
    expect([hosting.status, hosting.body]).toEqual([503, { error: { kind: "machine", why: "the link to devbox is down, so it got no answer" } }])
  })

  test("a start naming a machine Home does not link is refused naming it and the closest, and nothing is started", async () => {
    const pair = await linkedPair("yolo")
    const home = await homeOf(pair.home)
    const answer = (await rpc(pair.home, "tendies.start", pair.home.app, { name: null, role: "builder", parent: home, brief: "", machine: "devbx", route: null, once: null })).body
    const launches = pair.far().program.launches().length
    await pair.stop()
    expect(answer).toEqual({ kind: "refused", refusal: { kind: { kind: "unknown", closest: ["devbox", "local"] }, why: "Tend links no machine devbx, so no Tendy is started there" } })
    expect(launches).toBe(0)
  })
})

const LEAVE_TOOL = `import { defineToolkit } from "tend"

export default defineToolkit({
  id: "leave",
  name: "Leave",
  settings: [],
  secrets: [],
  tools: {
    result: { says: "Leaves the caller's result.", input: {}, onlyReads: false, call: async (tend) => tend.leaveResult("landed", "The shelf holds.") },
    name: { says: "Proposes a name for the caller's garden.", input: {}, onlyReads: false, call: async (tend) => tend.proposeName("jam shelf") },
    stand: { says: "Says where the caller's work stands.", input: {}, onlyReads: false, call: async (tend) => tend.stand("Tests pass; the pull request is open.") },
  },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})
`

describe("a linked daemon's own socket shows Home's Tendies and reaches them", () => {
  const homeAndFar = async (pair: Pair): Promise<{ readonly home: TendyId; readonly near: TendyId; readonly far: TendyId }> => {
    const home = await homeOf(pair.home)
    const near = await startOn(pair.home, home, "local", "yolo")
    const far = await startOn(pair.home, home, "devbox", "yolo")
    await listedOn(pair.far(), near)
    return { home, near, far }
  }

  test("the data on each socket names its own machine first and then the other with the link's state: connected, not connected since a time once cut, and connected again once mended", async () => {
    const pair = await linkedPair("yolo")
    const machinesOn = async (daemon: Daemon): Promise<Data["machines"]> => (await firstData(daemon)).data.machines
    const kindsOn = async (daemon: Daemon): Promise<readonly string[]> => (await machinesOn(daemon)).map((one) => one.kind)
    const linked = [await machinesOn(pair.home), await machinesOn(pair.far())]
    await pair.cut()
    const cut = [await leapedUntil(pair.clock, () => machinesOn(pair.home), (seen) => seen[1]?.kind === "notConnected"), await leapedUntil(pair.clock, () => machinesOn(pair.far()), (seen) => seen[1]?.kind === "notConnected")]
    pair.mend()
    const mended = [await leapedUntil(pair.clock, () => kindsOn(pair.home), (seen) => seen[1] === "connected"), await leapedUntil(pair.clock, () => kindsOn(pair.far()), (seen) => seen[1] === "connected")]
    await pair.stop()
    expect(linked).toEqual([
      [{ kind: "here", machine: "local" }, { kind: "connected", machine: "devbox" }],
      [{ kind: "here", machine: "devbox" }, { kind: "connected", machine: "local" }],
    ])
    expect(cut.map((machines) => machines.map((one) => [one.kind, one.machine, one.kind === "notConnected" && one.lastConnected !== null]))).toEqual([
      [["here", "local", false], ["notConnected", "devbox", true]],
      [["here", "devbox", false], ["notConnected", "local", true]],
    ])
    expect(mended).toEqual([["here", "connected"], ["here", "connected"]])
  })

  test("each daemon restarted while the link is cut shows the other as last heard at the same time as before the restart", async () => {
    const pair = await linkedPair("yolo")
    const machinesOn = async (daemon: Daemon): Promise<Data["machines"]> => (await firstData(daemon)).data.machines
    await pair.cut()
    const before = [await leapedUntil(pair.clock, () => machinesOn(pair.home), (seen) => seen[1]?.kind === "notConnected"), await leapedUntil(pair.clock, () => machinesOn(pair.far()), (seen) => seen[1]?.kind === "notConnected")]
    const farAfter = await machinesOn(await pair.restartFar())
    const after = [await machinesOn(await pair.restartHome()), farAfter]
    await pair.stop()
    expect(before.map((machines) => machines[1]?.kind === "notConnected" && machines[1].lastConnected !== null)).toEqual([true, true])
    const heard = (machines: Data["machines"]) => machines.map((one) => [one.kind, one.machine, one.kind === "notConnected" ? one.lastConnected : null])
    expect(after.map(heard)).toEqual(before.map(heard))
    expect(pair.reports).toEqual([])
  })

  test("tendies.list and the data stream on devbox, with devbox's own credential, show a Tendy at Home as living at Home, beside devbox's own", async () => {
    const pair = await linkedPair("yolo")
    const { home, near, far } = await homeAndFar(pair)
    const lines = await linesOf(pair.far())
    const { data } = await firstData(pair.far())
    await pair.stop()
    expect(lines.filter((one) => one.parent !== null).map((one) => [one.id, one.parent, one.machine, String(one.role)])).toEqual([[far, home, "devbox", "builder"], [near, home, "local", "builder"]])
    expect(data.tendies.filter((one) => one.parent !== null).map((one) => [one.id, one.machine])).toEqual([[far, "devbox"], [near, "local"]])
    expect(pair.reports).toEqual([])
  })

  test("a Tendy at Home that left a result and proposed a name shows both on devbox, its whole line as Home lists it", async () => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    await writeFile(`${code}/toolkits/leave.ts`, LEAVE_TOOL)
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8")
    await writeFile(`${code}/roles/builder.ts`, builder.replace(`"shelf.put"]`, `"shelf.put", "leave.result", "leave.name"]`))
    const pair = await linkedPairOn(code, (under) => realBuild(`${under}/builds`, SDK), FAKE_REPO, "yolo", "dialing")
    const { near } = await homeAndFar(pair)
    await rpc(pair.home, "tools.call", tendyToken(pair.home, 0), { call: "leave.result", input: {} })
    await rpc(pair.home, "tools.call", tendyToken(pair.home, 0), { call: "leave.name", input: {} })
    const onDevbox = await until(async () => (await linesOf(pair.far())).find((one) => one.id === near), (line) => line?.result !== null && line?.proposedName !== null)
    const atHome = (await linesOf(pair.home)).find((one) => one.id === near)
    await pair.stop()
    expect([onDevbox?.result?.outcome, onDevbox?.proposedName]).toEqual(["landed", "jam shelf"])
    expect(onDevbox).toEqual(atHome)
  })

  test("a Tendy at Home that said where it stands shows that standing on devbox's data, with the time Home's daemon set it", async () => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    await writeFile(`${code}/toolkits/leave.ts`, LEAVE_TOOL)
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8")
    await writeFile(`${code}/roles/builder.ts`, builder.replace(`"shelf.put"]`, `"shelf.put", "leave.stand"]`))
    const pair = await linkedPairOn(code, (under) => realBuild(`${under}/builds`, SDK), FAKE_REPO, "yolo", "dialing")
    const { near } = await homeAndFar(pair)
    await rpc(pair.home, "tools.call", tendyToken(pair.home, 0), { call: "leave.stand", input: {} })
    const standingOn = async (daemon: Daemon) => (await firstData(daemon)).data.tendies.find((one) => one.id === near)?.standing
    const onDevbox = await until(() => standingOn(pair.far()), (seen) => seen?.kind === "set")
    const atHome = await standingOn(pair.home)
    await pair.stop()
    expect([onDevbox?.kind === "set" ? onDevbox.line : null, onDevbox]).toEqual(["Tests pass; the pull request is open.", atHome])
  })

  test("words said on devbox to a Tendy at Home reach it in the person's hand, and its state and transcript are read on devbox", async () => {
    const pair = await linkedPair("yolo")
    const { near } = await homeAndFar(pair)
    pair.home.program.play([{ kind: "say", text: "heard you at Home" }])
    const said = await rpc(pair.far(), "tendies.say", pair.far().app, { tendy: near, words: "hello from devbox", id: sayOf("hello from devbox"), goes: "now", files: [] })
    const rows = await until(() => rowsOf(pair.far(), near), (seen) => seen.some((row) => row.kind === "agent"))
    const state = await rpc(pair.far(), "tendies.state", pair.far().app, { tendy: near })
    const atHome = await rowsOf(pair.home, near)
    await pair.stop()
    expect([kindOfBody(said.body), rows, (state.body as { kind: string }).kind]).toEqual(["done", [{ kind: "person", words: "hello from devbox", id: sayOf("hello from devbox"), files: [], how: { kind: "typed" } }, { kind: "agent", words: "heard you at Home", ended: { kind: "whole" } }], "idle"])
    expect(atHome).toEqual(rows)
  })

  test("a setting written on devbox for a Tendy on devbox lands in devbox's store and not Home's, and Home lists it from devbox", async () => {
    const pair = await linkedPair("yolo")
    const { far } = await homeAndFar(pair)
    const written = await rpc(pair.far(), "settings.write", pair.far().app, { tendy: far, id: "gate.safety", path: [], value: "yolo" })
    const atHome = listedOf((await rpc(pair.home, "tendies.settings", pair.home.app, { tendy: far })).body)
    const kept = [await partsOf(pair.home), await partsOf(pair.far())].map((one) => one.includes(partKey(["settings", "gardens", far])))
    await pair.stop()
    expect([kindOfBody(written.body), atHome, kept]).toEqual(["done", [["gate.safety", "yolo", true], ["automations", "off", false], ["repository", "", false], ...programmedAs(false)], [false, true]])
  })

  test("with Home's daemon gone, devbox still lists Home's Tendies, and words to one wait for the link to Home", async () => {
    const pair = await linkedPair("yolo")
    const { near } = await homeAndFar(pair)
    await pair.home.stop()
    const lines = await linesOf(pair.far())
    const said = await rpc(pair.far(), "tendies.say", pair.far().app, { tendy: near, words: "still there?", id: sayOf("still there?"), goes: "now", files: [] })
    await pair.stopFar()
    expect([lines.find((one) => one.id === near)?.machine, said.status, (said.body as { readonly waits: { readonly machine: string } }).waits.machine]).toEqual(["local", 202, "local"])
  })
})

const keptListingOf = async (daemon: Daemon): Promise<string | null> => {
  const document = await until(() => readFile(join(daemon.under, "state/state.json"), "utf8").catch(() => null), (read) => read !== null)
  return (JSON.parse(document ?? "{\"parts\":{}}") as { readonly parts: Readonly<Record<string, string>> }).parts["machines/listed/devbox"] ?? null
}

const stateIndexOf = async (daemon: Daemon): Promise<Readonly<Record<string, string>>> => {
  const document = await until(() => readFile(join(daemon.under, "state/state.json"), "utf8").catch(() => null), (read) => read !== null)
  return (JSON.parse(document ?? "{}") as { readonly parts: Readonly<Record<string, string>> }).parts
}

const partsOf = async (daemon: Daemon): Promise<readonly string[]> => Object.keys(await stateIndexOf(daemon))

const farBuilder = async (pair: Pair, safety: Safety): Promise<{ readonly home: TendyId; readonly far: TendyId; readonly token: string }> => {
  const home = await homeOf(pair.home)
  const far = await startOn(pair.home, home, "devbox", safety)
  await listedOn(pair.home, far)
  return { home, far, token: tendyToken(pair.far(), 0) }
}

const COMMAND = { tool: "Bash", input: { command: "bun test" }, call: "command", subject: "bun test", cwd: "/work" }

const REACH_TOOL = `import { actsFor, defineToolkit, done } from "tend"

export default defineToolkit({
  id: "reach",
  name: "Reach",
  settings: [],
  secrets: [],
  tools: {
    told: {
      says: "Reads what a Tendy was told.",
      input: { tendy: "string" },
      onlyReads: true,
      call: async (tend, input) => {
        const read = await tend.told(input.tendy as never)
        return read.kind === "told" ? done("told", read.told) : { kind: "refused", refusal: read.refusal }
      },
    },
    end: { says: "Ends a Tendy.", input: { tendy: "string" }, onlyReads: false, call: async (tend, input) => tend.end(input.tendy as never, "done") },
    once: { says: "Starts a Tendy once for a key, in the place named.", input: { key: "string", role: "string", brief: "string", place: "string" }, onlyReads: false, call: async (tend, input) => tend.start({ role: input.role, parent: input.place === "beside" ? tend.caller.garden : actsFor(tend.caller), name: null, brief: input.brief, machine: null, route: null, once: input.key }) },
    draw: { says: "Draws on the caller's canvas.", input: {}, onlyReads: false, call: async (tend) => tend.draw("canvas", { kind: "prose", markdown: "plan" }, "own") },
    page: { says: "Pages into the caller's canvas.", input: {}, onlyReads: false, call: async (tend) => tend.page("canvas", "plan", { kind: "markdown", markdown: "plan" }) },
    propose: { says: "Proposes taking the caller's asks off its board.", input: {}, onlyReads: false, call: async (tend) => tend.propose({ kind: "remove", region: "asks" }) },
    name: { says: "Proposes a name for the caller's garden.", input: {}, onlyReads: false, call: async (tend) => tend.proposeName("jam shelf") },
    roster: { says: "The roster as the caller sees it.", input: {}, onlyReads: true, call: async (tend) => done("roster", tend.roster().entries.map((one) => ({ id: one.id, name: one.name, parent: one.parent, machine: one.machine }))) },
  },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})
`

const reachCode = async (): Promise<string> => {
  const code = await scratch()
  await cp(ACCEPTANCE, code, { recursive: true })
  await writeFile(`${code}/toolkits/reach.ts`, REACH_TOOL)
  const builder = await readFile(`${code}/roles/builder.ts`, "utf8")
  await writeFile(`${code}/roles/builder.ts`, builder.replace(`"shelf.put"]`, `"shelf.put", "reach.told", "reach.end", "reach.once", "reach.draw", "reach.page", "reach.propose", "reach.roster", "reach.name"]`))
  return code
}

const briefedOn = async (pair: Pair, parent: TendyId, brief: string): Promise<TendyId> => {
  const answer = await rpcAnswer(pair.home, "tendies.start", pair.home.app, { name: null, role: "builder", parent, brief, machine: "devbox", route: null, once: null })
  const started = startedBy(answer)
  if (started === null) throw new Error(JSON.stringify(answer))
  await listedOn(pair.home, started)
  return started
}

const reviewedCode = async (): Promise<string> => {
  const code = await scratch()
  await cp(ACCEPTANCE, code, { recursive: true })
  const review = await readFile(`${code}/toolkits/safety-review.ts`, "utf8")
  await writeFile(
    `${code}/toolkits/safety-review.ts`,
    review.replace(
      "checkWords(input.check, input.call, input.input))",
      "`${checkWords(input.check, input.call, input.input)}\\nIts brief: ${await tend.told(tend.caller.owner).then((told) => (told.kind === \"told\" ? told.told.brief : told.refusal.why))}`)",
    ),
  )
  return code
}

const CHECK_LINE = /The check's id: (\S+)/

const checkOn = async (pair: Pair, at: number): Promise<{ readonly check: string; readonly text: string }> => {
  const mailed = await until(async () => pair.far().program.deliveries().map((one) => one.text).filter((text) => CHECK_LINE.test(text)), (seen) => seen.length > at)
  const text = mailed[at] ?? ""
  return { check: CHECK_LINE.exec(text)?.[1] ?? "", text }
}

type Judged = { readonly reviewer: TendyLine; readonly briefed: readonly boolean[]; readonly heard: readonly Json[] }

const judgedTwice = async (pair: Pair, reviewerAt: number): Promise<Judged> => {
  const token = tendyToken(pair.far(), 0)
  const jam = rpc(pair.far(), "tools.call", token, { call: "shelf.put", input: { item: "jam" } })
  const first = await checkOn(pair, 0)
  const reviewer = (await linesOf(pair.far())).find((one) => String(one.role) === "safety-reviewer")!
  const reviewerToken = tendyToken(pair.far(), reviewerAt)
  await rpc(pair.far(), "tools.call", reviewerToken, { call: "safety-review.verdict", input: { check: first.check, verdict: "allow", reason: "Jam belongs on the shelf." } })
  const allowed = (await jam).body
  const pickles = rpc(pair.far(), "tools.call", token, { call: "shelf.put", input: { item: "pickles" } })
  const second = await checkOn(pair, 1)
  await rpc(pair.far(), "tools.call", reviewerToken, { call: "safety-review.verdict", input: { check: second.check, verdict: "refuse", reason: "Pickles go in the pantry." } })
  const refusedOne = (await pickles).body
  return { reviewer, briefed: [first, second].map((check) => check.text.includes("Its brief: Stock the devbox shelf.")), heard: [allowed as Json, whyOfBody(refusedOne).split("\n")[0]!] }
}

const rulesCode = async (): Promise<string> => {
  const code = await scratch()
  await cp(ACCEPTANCE, code, { recursive: true })
  await rm(`${code}/toolkits/safety-review.ts`)
  await writeFile(`${code}/toolkits/safety-rules.ts`, `export { default } from "${ROOT}/toolkits/safety-rules/index"\n`)
  await writeFile(`${code}/roles/safety-reviewer.ts`, `export { default } from "${ROOT}/roles/safety-reviewer/index"\n`)
  return code
}

const RULES_CHECK = /The check's id:\n`+\n(\S+)\n/

const STOPPED_ANSWERING = "Home's machine stopped answering, so Always allow may not have been kept. Allow once still lets this call run."

describe("Always allow on a Safety ask of a Builder on the far machine keeps the person's decision at Home", () => {
  const refusedOnFar = async () => {
    const pair = await linkedPairOn(await rulesCode(), (under) => realBuild(`${under}/builds`, SDK), FAKE_REPO, "reviewing", "dialing")
    const { far, token } = await farBuilder(pair, "reviewing")
    const jam = rpc(pair.far(), "tools.call", token, { call: "shelf.put", input: { item: "jam" } })
    const mailed = await until(async () => pair.far().program.deliveries().map((one) => one.text).filter((text) => RULES_CHECK.test(text)), (seen) => seen.length > 0)
    const check = RULES_CHECK.exec(mailed[0] ?? "")?.[1] ?? ""
    await rpc(pair.far(), "tools.call", tendyToken(pair.far(), 1), { call: "safety-rules.verdict", input: { check, verdict: "refuse", reason: "Jam waits for the person.", words: [], presses: [] } })
    const refused = (await jam).body
    const ask = (await until(() => firstData(pair.home), (seen) => seen.data.asks.some((one) => one.from === far))).data.asks.find((one) => one.from === far)!.id
    return { pair, far, token, refused, ask }
  }

  const decisionsAt = async (daemon: Daemon): Promise<Json> => listedOf((await rpc(daemon, "settings.list", daemon.app, {})).body).find(([id]) => id === "safety-rules.decisions")?.[1] ?? null

  test("pressed at Home, the decision is written in Home's settings, the call runs once now, and the far machine's gate then allows the same call without a review", async () => {
    const { pair, token, refused, ask } = await refusedOnFar()
    const answered = await rpc(pair.home, "asks.answer", pair.home.app, { ask, version: 1, replies: [{ kind: "picked", labels: ["Always allow"] }] })
    const kept = await decisionsAt(pair.home)
    const once = (await rpc(pair.far(), "tools.call", token, { call: "shelf.put", input: { item: "jam" } })).body
    const again = (await rpc(pair.far(), "tools.call", token, { call: "shelf.put", input: { item: "jam" } })).body
    const checks = pair.far().program.deliveries().filter((one) => RULES_CHECK.test(one.text)).length
    await pair.stop()
    expect([kindOfBody(refused), answered.status]).toEqual(["refused denied", 200])
    expect((kept as readonly { readonly grants: Json }[]).map((one) => one.grants)).toEqual([{ kind: "allow", on: "tool", pattern: 'shelf.put {"item":"jam"}' }])
    expect([once, again, checks]).toEqual([{ kind: "done", done: { items: ["jam"] } }, { kind: "done", done: { items: ["jam", "jam"] } }, 1])
  })

  const decided = (says: string, pattern: string): Json => ({ says, grants: { kind: "allow", on: "tool", pattern }, role: null, until: { kind: "never" } })

  const patternsOf = (decisions: Json): readonly Json[] => (Array.isArray(decisions) ? decisions.map((one) => (one as { readonly grants: { readonly pattern: Json } }).grants.pattern) : [])

  test("with Home's decisions changed at Home after the far machine last heard them, Always allow on the far machine adds only its decision to the list Home holds then, and a decision removed at Home stays removed", async () => {
    const { pair, ask } = await refusedOnFar()
    const peek = decided("Peek the shelf", "shelf.peek {}")
    const pickles = decided("Pickles on the shelf", 'shelf.put {"item":"pickles"}')
    const honey = decided("Honey on the shelf", 'shelf.put {"item":"honey"}')
    await rpc(pair.home, "settings.write", pair.home.app, { tendy: await homeOf(pair.home), id: "safety-rules.decisions", path: [], value: [peek, pickles] })
    await until(() => decisionsAt(pair.far()), (seen) => patternsOf(seen).length === 2)
    pair.holdListings()
    await rpc(pair.home, "settings.write", pair.home.app, { tendy: await homeOf(pair.home), id: "safety-rules.decisions", path: [], value: [pickles, honey] })
    const answering = rpc(pair.far(), "asks.answer", pair.far().app, { ask, version: 1, replies: [{ kind: "picked", labels: ["Always allow"] }] })
    const kept = await until(() => decisionsAt(pair.home), (seen) => patternsOf(seen).length === 3)
    pair.letListingsGo()
    const answered = await answering
    await pair.stop()
    expect(answered.status).toBe(200)
    expect(patternsOf(kept)).toEqual(['shelf.put {"item":"pickles"}', 'shelf.put {"item":"honey"}', 'shelf.put {"item":"jam"}'])
  })

  test("with the link silent between the check and the send, Always allow on the far machine is refused saying Home's machine stopped answering so it may not have been kept, nothing waits to be sent, and Home never keeps it", async () => {
    const { pair, ask } = await refusedOnFar()
    pair.stall()
    const answering = rpc(pair.far(), "asks.answer", pair.far().app, { ask, version: 1, replies: [{ kind: "picked", labels: ["Always allow"] }] })
    const settled: { body: Json | null } = { body: null }
    void answering.then((answered) => {
      settled.body = answered.body
    })
    await leapedFor(pair.clock, QUIET_MS)
    await cutOff(pair)
    await leapedUntil(pair.clock, async () => settled.body, (body) => body !== null)
    const always = await answering
    const waiting = (await firstData(pair.far())).data.waiting
    pair.mend()
    await leapedFor(pair.clock, QUIET_MS)
    const kept = await decisionsAt(pair.home)
    await pair.stop()
    expect((always.body as { readonly error: { readonly why: string } }).error.why).toBe(STOPPED_ANSWERING)
    expect([waiting, patternsOf(kept)]).toEqual([[], []])
  })

  test("with the link silent once Home has the send, Always allow on the far machine says Home's machine stopped answering so it may not have been kept, and Home has kept it", async () => {
    const { pair, ask } = await refusedOnFar()
    pair.silenceAfter('"procedure":"settings.add"')
    const answering = rpc(pair.far(), "asks.answer", pair.far().app, { ask, version: 1, replies: [{ kind: "picked", labels: ["Always allow"] }] })
    const settled: { body: Json | null } = { body: null }
    void answering.then((answered) => {
      settled.body = answered.body
    })
    const kept = await until(() => decisionsAt(pair.home), (seen) => patternsOf(seen).length === 1)
    await leapedFor(pair.clock, QUIET_MS)
    await cutOff(pair)
    await leapedUntil(pair.clock, async () => settled.body, (body) => body !== null)
    const always = await answering
    await pair.stop()
    expect((always.body as { readonly error: { readonly why: string } }).error.why).toBe(STOPPED_ANSWERING)
    expect(patternsOf(kept)).toEqual(['shelf.put {"item":"jam"}'])
  })

  test("settings.add takes only Always allow's decisions: on the model ladders and on Home's rules it is refused in words that say what it is for, at Home and from the far machine across the link", async () => {
    const pair = await linkedPairOn(await rulesCode(), (under) => realBuild(`${under}/builds`, SDK), FAKE_REPO, "reviewing", "dialing")
    const home = await homeOf(pair.home)
    const adds: readonly (readonly [string, Json])[] = [
      ["models.ladders", { name: "spare", rungs: [], onWarning: "stay", returnOnReset: true, onRefusal: null, serves: ["rest"] }],
      ["safety-rules.rules", { kind: "tool", tier: "allow", pattern: "shelf.*" }],
    ]
    const whys: string[] = []
    for (const daemon of [pair.home, pair.far()]) for (const [id, item] of adds) whys.push(whyOfBody((await rpc(daemon, "settings.add", daemon.app, { tendy: home, id, item })).body))
    await pair.stop()
    expect(whys).toEqual([...adds, ...adds].map(([id]) => `settings.add only adds a decision the person's Always allow made to safety-rules.decisions, so it adds nothing to ${id}: change that setting with settings.write`))
  })

  test("with Home's machine out of reach, and after the far machine's daemon starts again with Home still unheard, the far machine's gate still allows without a review a call Home's rules allow and the call Home's kept decision allows", async () => {
    const { pair, far, token, ask } = await refusedOnFar()
    await rpc(pair.home, "asks.answer", pair.home.app, { ask, version: 1, replies: [{ kind: "picked", labels: ["Always allow"] }] })
    await rpc(pair.home, "settings.write", pair.home.app, { tendy: await homeOf(pair.home), id: "safety-rules.rules", path: [], value: [{ kind: "tool", tier: "allow", pattern: "shelf.peek*" }] })
    const rulesAt = async (daemon: Daemon): Promise<Json> => listedOf((await rpc(daemon, "settings.list", daemon.app, {})).body).find(([id]) => id === "safety-rules.rules")?.[1] ?? null
    await until(async () => ({ rules: await rulesAt(pair.far()), decisions: await decisionsAt(pair.far()) }), (heard) => Array.isArray(heard.rules) && heard.rules.length === 1 && patternsOf(heard.decisions).length === 1)
    await cutOff(pair)
    await until(async () => (await rpcAnswer(pair.far(), "machines.links", pair.far().app, {})).every((one) => one.link.kind !== "connected"), (gone) => gone)
    const callsOn = async (daemon: Daemon, key: string): Promise<readonly Json[]> => [
      (await rpc(daemon, "tools.call", key, { call: "shelf.peek", input: {} })).body,
      (await rpc(daemon, "tools.call", key, { call: "shelf.put", input: { item: "jam" } })).body,
    ]
    const checksOn = (daemon: Daemon): number => daemon.program.deliveries().filter((one) => RULES_CHECK.test(one.text)).length
    const cut = await callsOn(pair.far(), token)
    const before = checksOn(pair.far())
    const restarted = await pair.restartFar()
    restarted.program.play([{ kind: "say", text: "on it" }])
    await rpc(restarted, "tendies.say", restarted.app, { tendy: far, words: "stock the shelf", id: sayOf("stock the shelf"), goes: "now", files: [] })
    await until(async () => restarted.program.launches().length, (count) => count > 0)
    const again = await callsOn(restarted, tendyToken(restarted, 0))
    const allowedChecks = checksOn(restarted)
    const pickles = rpc(restarted, "tools.call", tendyToken(restarted, 0), { call: "shelf.put", input: { item: "pickles" } }).catch(() => null)
    const reviewed = await leapedUntil(pair.clock, async () => checksOn(restarted), (count) => count > allowedChecks)
    const checks = [before, allowedChecks, reviewed]
    await pair.stop()
    await pickles
    expect(cut).toEqual([{ kind: "done", done: { items: [] } }, { kind: "done", done: { items: ["jam"] } }])
    expect(again).toEqual([{ kind: "done", done: { items: ["jam"] } }, { kind: "done", done: { items: ["jam", "jam"] } }])
    expect(checks).toEqual([1, 0, 1])
  })

  test("with Home's machine out of reach, Always allow answered on the far machine is refused saying so and that Allow once still works, nothing is kept to write later, and Allow once lets the call run", async () => {
    const { pair, token, ask } = await refusedOnFar()
    await pair.cut()
    await until(async () => (await rpcAnswer(pair.far(), "machines.links", pair.far().app, {})).every((one) => one.link.kind !== "connected"), (gone) => gone)
    const always = await rpc(pair.far(), "asks.answer", pair.far().app, { ask, version: 1, replies: [{ kind: "picked", labels: ["Always allow"] }] })
    const waiting = (await firstData(pair.far())).data.waiting
    const once = await rpc(pair.far(), "asks.answer", pair.far().app, { ask, version: 1, replies: [{ kind: "picked", labels: ["Allow once"] }] })
    const put = (await rpc(pair.far(), "tools.call", token, { call: "shelf.put", input: { item: "jam" } })).body
    await pair.stopFar()
    await pair.home.stop()
    expect((always.body as { readonly error: { readonly why: string } }).error.why).toBe("Home's machine cannot be reached now, so Always allow was not kept. Allow once still lets this call run.")
    expect([waiting, once.status, put]).toEqual([[], 200, { kind: "done", done: { items: ["jam"] } }])
  })
})

describe("devbox's gate hears the person speak to a Builder on devbox, and stops its turn there", () => {
  const refusing = async (pair: Pair, brief: string) => {
    const far = await briefedOn(pair, await homeOf(pair.home), brief)
    const token = tendyToken(pair.far(), 0)
    const poison = async (): Promise<string> => whyOfBody((await rpc(pair.far(), "tools.call", token, { call: "shelf.put", input: { item: "poison" } })).body)
    const working = async (): Promise<void> => {
      pair.far().program.play([{ kind: "say", text: "on it" }, { kind: "agent", name: "helper" }])
      await rpc(pair.home, "tendies.say", pair.home.app, { tendy: far, words: "stock the shelf", id: sayOf("stock the shelf"), goes: "now", files: [] })
      await until(() => rowsOf(pair.far(), far), (rows) => rows.some((row) => row.kind === "agent"))
    }
    return { far, poison, working }
  }

  const SAFETY_SAYS = "safety-review refused shelf.put: Safety keeps poison off the shelf."

  const STOPPED: TranscriptRow = { kind: "note", words: "Stopped.", detail: null }

  const isStopped = (rows: readonly TranscriptRow[]): boolean => rows.some((row) => row.kind === "note" && row.words === STOPPED.words)

  const stoppedOn = async (pair: Pair, tendy: TendyId): Promise<readonly TranscriptRow[]> => {
    const rows = await until(() => rowsOf(pair.far(), tendy), isStopped)
    return isStopped(rows) ? rows : stoppedOn(pair, tendy)
  }

  test("a Builder launched on devbox with the person's brief has a call refused, and again as already refused; after the person says something to it through Home, devbox's gate judges the same call afresh and its refusal counts as the first", async () => {
    const pair = await linkedPair("reviewing")
    const { far, poison } = await refusing(pair, "Stock the devbox shelf.")
    const first = await poison()
    const again = await poison()
    await rpc(pair.home, "tendies.say", pair.home.app, { tendy: far, words: "go ahead and try once more", id: sayOf("go ahead and try once more"), goes: "now", files: [] })
    const afresh = await poison()
    await pair.stop()
    const heads = [first, again, afresh].map((why) => why.split("\n\n")[0])
    const notes = [first, again, afresh].map((why) => /Note: refusal (\d+) since the person last spoke\./.exec(why)?.[1] ?? why)
    expect(heads).toEqual([SAFETY_SAYS, "shelf.put was refused: This exact call was already refused since the person last spoke.", SAFETY_SAYS])
    expect(notes).toEqual(["1", "2", "1"])
    expect(pair.reports).toEqual([])
  })

  test("refusals up to the limit stop the Builder's turn on devbox, and it is told the turn is stopped", async () => {
    const pair = await linkedPair("reviewing")
    const { far, poison, working } = await refusing(pair, "")
    await working()
    const refusals = [await poison(), await poison(), await poison(), await poison(), await poison()]
    const rows = await stoppedOn(pair, far)
    await pair.stop()
    const last = refusals.at(-1) ?? ""
    expect([last.includes("5 refusals since the person last spoke (limit 5)"), last.endsWith("This turn is stopped."), last.includes("could not stop")]).toEqual([true, true, false])
    expect(rows.filter((row) => row.kind === "note")).toEqual([STOPPED])
    expect(pair.reports).toEqual([])
  })

  test("with Home's daemon gone, refusals up to the limit still stop the Builder's turn on devbox, and it is told the turn is stopped", async () => {
    const pair = await linkedPair("reviewing")
    const { far, poison, working } = await refusing(pair, "")
    await working()
    await pair.home.stop()
    const refusals = [await poison(), await poison(), await poison(), await poison(), await poison()]
    const rows = await stoppedOn(pair, far)
    await pair.stopFar()
    const last = refusals.at(-1) ?? ""
    expect([last.includes("5 refusals since the person last spoke (limit 5)"), last.endsWith("This turn is stopped."), last.includes("could not stop")]).toEqual([true, true, false])
    expect(rows.filter((row) => row.kind === "note")).toEqual([STOPPED])
    expect(pair.reports).toEqual([])
  })
})

describe("a Tendy on devbox is run and judged on devbox", () => {
  test("a Builder on devbox puts jam into devbox's shelf: its memory is in devbox's document and none of it in Home's, a Builder at Home peeks Home's own empty shelf, and devbox lists the tools its own code gives the Builder", async () => {
    const pair = await linkedPair("yolo")
    const { home, token } = await farBuilder(pair, "yolo")
    const put = await rpc(pair.far(), "tools.call", token, { call: "shelf.put", input: { item: "jam" } })
    const listed = await send(pair.far(), "POST", "/v1/mcp", token, { jsonrpc: "2.0", id: 1, method: "tools/list" })
    const mcp = await send(pair.far(), "POST", "/v1/mcp", token, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "shelf_peek", arguments: {} } })
    await startOn(pair.home, home, "local", "yolo")
    const peeked = await rpc(pair.home, "tools.call", tendyToken(pair.home, 0), { call: "shelf.peek", input: {} })
    const parts = [await partsOf(pair.home), await partsOf(pair.far())]
    await pair.stop()
    expect([put.body, peeked.body]).toEqual([{ kind: "done", done: { items: ["jam"] } }, { kind: "done", done: { items: [] } }])
    expect((listed.body as { result: { tools: { name: string }[] } }).result.tools.map((tool) => tool.name)).toEqual(["crew_start", "crew_mail", "crew_takeRole", "files_give", "shelf_peek", "shelf_put", "mcp_proxy_search", "mcp_proxy_describe", "mcp_proxy_call"])
    expect((mcp.body as { result: { structuredContent: Json } }).result.structuredContent).toEqual({ kind: "done", done: { items: ["jam"] } })
    expect(parts.map((held) => held.some((part) => part.startsWith(partKey(["tools", "shelf"]))))).toEqual([false, true])
    expect(pair.reports).toEqual([])
  })

  test("with Home's daemon gone, a Builder on devbox still calls its tool and is judged on devbox, by the Safety setting devbox last read of Home's garden above it", async () => {
    const pair = await linkedPair("yolo")
    const far = await briefedOn(pair, await homeOf(pair.home), "Stock the devbox shelf.")
    const token = tendyToken(pair.far(), 0)
    const before = (await rpc(pair.far(), "gate.judge", token, COMMAND)).body
    await pair.home.stop()
    const command = (await rpc(pair.far(), "gate.judge", token, COMMAND)).body
    const put = (await rpc(pair.far(), "tools.call", token, { call: "shelf.put", input: { item: "jam" } })).body
    const lines = (await linesOf(pair.far())).map((one) => one.id)
    await pair.stopFar()
    expect([before, command, put, lines.includes(far)]).toEqual([{ kind: "allow" }, { kind: "allow" }, { kind: "done", done: { items: ["jam"] } }, true])
    expect(pair.reports).toEqual([])
  })

  test("with nothing picked, Safety judges a Builder on devbox on devbox: its tool call by Safety's rules, and its program's own command, which they rule nothing on, refused saying so", async () => {
    const pair = await linkedPair("reviewing")
    const { far, token } = await farBuilder(pair, "reviewing")
    const name = await nameOn(pair.home, far)
    const poison = await rpc(pair.far(), "tools.call", token, { call: "shelf.put", input: { item: "poison" } })
    const command = (await rpc(pair.far(), "gate.judge", token, COMMAND)).body as { reason: string }
    await pair.stop()
    expect(JSON.stringify(poison.body)).toContain("safety-review refused shelf.put: Safety keeps poison off the shelf.")
    expect(command.reason.startsWith(`safety-review supervises ${name}, but rules on nothing its program runs by itself`)).toBe(true)
  })

  test("a setting chosen at a Home garden reaches a Tendy on devbox two gardens under it, through a Tendy on devbox, by Home's chain of gardens", async () => {
    const pair = await linkedPairOn(await postCode(POST_TOOL), (under) => realBuild(`${under}/builds`, SDK), FAKE_REPO, "yolo", "dialing")
    const home = await homeOf(pair.home)
    const startedAs = async (parent: TendyId, machine: string): Promise<TendyId> => {
      const answer = await rpcAnswer(pair.home, "tendies.start", pair.home.app, { name: null, role: "poster", parent, brief: "", machine, route: null, once: null })
      const tendy = startedBy(answer)
      if (tendy === null) throw new Error(JSON.stringify(answer))
      await listedOn(pair.home, tendy)
      return tendy
    }
    const lead = await startedAs(home, "local")
    const middle = await startedAs(lead, "devbox")
    await startedAs(middle, "devbox")
    await rpc(pair.home, "settings.write", pair.home.app, { tendy: lead, id: "post.colour", path: [], value: "blue" })
    const read = await until(() => rpc(pair.far(), "tools.call", tendyToken(pair.far(), 1), { call: "post.colour", input: {} }), (seen) => JSON.stringify(seen.body).includes("blue"))
    await pair.stop()
    expect(read.body).toEqual({ kind: "done", done: { colour: "blue" } })
  })

  test("a setting chosen at Home is the one a tool reads for a Tendy on devbox, and Home's gate.safety lets its program's command through", async () => {
    const pair = await linkedPairOn(await postCode(POST_TOOL), (under) => realBuild(`${under}/builds`, SDK), FAKE_REPO, "yolo", "dialing")
    const home = await homeOf(pair.home)
    const answer = await rpcAnswer(pair.home, "tendies.start", pair.home.app, { name: null, role: "poster", parent: home, brief: "", machine: "devbox", route: null, once: null })
    const poster = startedBy(answer)!
    await listedOn(pair.home, poster)
    const token = tendyToken(pair.far(), 0)
    const before = await rpc(pair.far(), "tools.call", token, { call: "post.colour", input: {} })
    await rpc(pair.home, "settings.write", pair.home.app, { tendy: home, id: "post.colour", path: [], value: "blue" })
    await rpc(pair.home, "settings.write", pair.home.app, { tendy: home, id: "gate.safety", path: [], value: "yolo" })
    const after = await until(() => rpc(pair.far(), "tools.call", token, { call: "post.colour", input: {} }), (seen) => JSON.stringify(seen.body).includes("blue"))
    const command = await rpc(pair.far(), "gate.judge", token, COMMAND)
    await pair.stop()
    expect([before.body, after.body, command.body]).toEqual([{ kind: "done", done: { colour: "grey" } }, { kind: "done", done: { colour: "blue" } }, { kind: "allow" }])
  })

  test("yolo chosen through Home on a Builder's own garden on devbox lets the command of a Builder in it run unjudged; set back, it is judged again; devbox keeps the choice and its gate reads it there, and Home's state holds no settings for that garden", async () => {
    const pair = await linkedPair("reviewing")
    const { far } = await farBuilder(pair, "reviewing")
    const inner = await startOn(pair.home, far, "devbox", "reviewing")
    await listedOn(pair.home, inner)
    const token = tendyToken(pair.far(), 1)
    const name = await nameOn(pair.home, inner)
    const before = (await rpc(pair.far(), "gate.judge", token, COMMAND)).body as { kind: string; reason: string }
    const written = await rpc(pair.home, "settings.write", pair.home.app, { tendy: far, id: "gate.safety", path: [], value: "yolo" })
    const yolo = await until(() => rpc(pair.far(), "gate.judge", token, { ...COMMAND, input: { command: "ls" }, subject: "ls" }), (seen) => (seen.body as { kind: string }).kind === "allow")
    const parts = [await partsOf(pair.home), await partsOf(pair.far())].map((one) => one.includes(partKey(["settings", "gardens", far])))
    const cleared = await rpc(pair.home, "settings.write", pair.home.app, { tendy: far, id: "gate.safety", path: [], value: null })
    const after = (await until(() => rpc(pair.far(), "gate.judge", token, { ...COMMAND, input: { command: "pwd" }, subject: "pwd" }), (seen) => (seen.body as { kind: string }).kind === "refuse")).body as { kind: string; reason: string }
    await pair.stop()
    expect([before.kind, before.reason.startsWith(`safety-review supervises ${name}, but rules on nothing`), written.body, yolo.body]).toEqual(["refuse", true, { kind: "done", done: { written: "gate.safety" } }, { kind: "allow" }])
    expect([parts, cleared.body, after.kind, after.reason.startsWith(`safety-review supervises ${name}, but rules on nothing`)]).toEqual([[false, true], { kind: "done", done: { cleared: "gate.safety" } }, "refuse", true])
    expect(pair.reports).toEqual([])
  })

  test("a toolkit's setting chosen two gardens up at Home is what a Poster on devbox reads, and one chosen through Home on the garden it stands in, a Poster's on devbox, wins; Home lists both and where they come from", async () => {
    const pair = await linkedPairOn(await postCode(POST_TOOL), (under) => realBuild(`${under}/builds`, SDK), FAKE_REPO, "yolo", "dialing")
    const home = await homeOf(pair.home)
    const startedAs = async (parent: TendyId, machine: string): Promise<TendyId> => {
      const tendy = startedBy(await rpcAnswer(pair.home, "tendies.start", pair.home.app, { name: null, role: "poster", parent, brief: "", machine, route: null, once: null }))
      if (tendy === null) throw new Error("not started")
      await listedOn(pair.home, tendy)
      return tendy
    }
    const lead = await startedAs(home, "local")
    const middle = await startedAs(lead, "devbox")
    await startedAs(middle, "devbox")
    const token = tendyToken(pair.far(), 1)
    const colour = async (): Promise<Json> => (await rpc(pair.far(), "tools.call", token, { call: "post.colour", input: {} })).body
    const listing = async (): Promise<Json> => (await rpcAnswer(pair.home, "tendies.settings", pair.home.app, { tendy: middle })).filter((one) => one.setting.id === "post.colour").map((one) => ([one.setting.value, one.chosen, one.from]))
    const both = async (): Promise<Json> => [await colour(), await listing()]
    await rpc(pair.home, "settings.write", pair.home.app, { tendy: lead, id: "post.colour", path: [], value: "blue" })
    const inherited = await until(both, (seen) => JSON.stringify(seen).includes('"colour":"blue"'))
    await rpc(pair.home, "settings.write", pair.home.app, { tendy: middle, id: "post.colour", path: [], value: "grey" })
    const own = await until(both, (seen) => JSON.stringify(seen).includes('"colour":"grey"'))
    await pair.stop()
    expect(inherited).toEqual([{ kind: "done", done: { colour: "blue" } }, [["blue", false, { kind: "chosen", at: lead }]]])
    expect(own).toEqual([{ kind: "done", done: { colour: "grey" } }, [["grey", true, { kind: "chosen", at: middle }]]])
  })

  const posterPair = async () => {
    const pair = await linkedPairOn(await postCode(POST_TOOL), (under) => realBuild(`${under}/builds`, SDK), FAKE_REPO, "yolo", "dialing")
    const home = await homeOf(pair.home)
    const poster = startedBy(await rpcAnswer(pair.home, "tendies.start", pair.home.app, { name: null, role: "poster", parent: home, brief: "", machine: "devbox", route: null, once: null }))!
    await listedOn(pair.home, poster)
    return { pair, home, poster, token: tendyToken(pair.far(), 0) }
  }

  const colourIn = async (daemon: Daemon, tendy: TendyId): Promise<Json> =>
    (await rpcAnswer(daemon, "tendies.settings", daemon.app, { tendy })).filter((one) => one.setting.id === "post.colour").map((one) => ([one.setting.value, one.chosen, one.from]))

  const blue = (seen: unknown): boolean => JSON.stringify(seen).includes("blue")

  const keptListing = async (daemon: Daemon, of: string): Promise<Json> => {
    const index = JSON.parse(await readFile(join(daemon.under, "state/state.json"), "utf8")) as { readonly parts: Readonly<Record<string, string>> }
    const file = index.parts[partKey(["machines", "listed", of])]
    return file === undefined ? null : (JSON.parse(await readFile(join(daemon.under, `state/parts/${file}.json`), "utf8")) as Json)
  }

  const valuesIn = (listing: Json, garden: TendyId): Json => ((listing as unknown as { readonly settings: readonly { readonly garden: string; readonly values: Json }[] } | null)?.settings.find((one) => one.garden === garden)?.values ?? null)

  const cutFrom = async (daemon: Daemon): Promise<void> => {
    await until(async () => await rpcAnswer(daemon, "machines.links", daemon.app, {}), (seen) => seen[0]?.link.kind !== "connected")
  }

  test("a setting chosen in Home's settings is read for a Tendy on devbox through devbox's own socket, naming Home's garden as where it came from; what devbox keeps of Home's listing holds nothing chosen for all of Home", async () => {
    const { pair, home, poster } = await posterPair()
    await rpc(pair.home, "settings.write", pair.home.app, { tendy: home, id: "post.colour", path: [], value: "blue" })
    const onDevbox = await until(() => colourIn(pair.far(), poster), blue)
    const keptOnDevbox = JSON.stringify(valuesIn(await keptListing(pair.far(), "local"), home))
    await pair.stop()
    expect(onDevbox).toEqual([["blue", false, { kind: "chosen", at: home }]])
    expect([keptOnDevbox.includes("post.colour"), keptOnDevbox.includes("machines.linked"), keptOnDevbox.includes("devbox-host")]).toEqual([true, false, false])
  })

  test("a setting written from Home's socket for a Tendy on devbox lands in devbox's document and not Home's, and devbox's runtime then reads it for the tool call of a Tendy in that garden", async () => {
    const { pair, poster } = await posterPair()
    const inner = startedBy(await rpcAnswer(pair.home, "tendies.start", pair.home.app, { name: null, role: "poster", parent: poster, brief: "", machine: "devbox", route: null, once: null }))!
    await listedOn(pair.home, inner)
    const token = tendyToken(pair.far(), 1)
    const before = await rpc(pair.far(), "tools.call", token, { call: "post.colour", input: {} })
    const written = await rpc(pair.home, "settings.write", pair.home.app, { tendy: poster, id: "post.colour", path: [], value: "blue" })
    const kept = [await partsOf(pair.home), await partsOf(pair.far())].map((one) => one.includes(partKey(["settings", "gardens", poster])))
    const after = await until(() => rpc(pair.far(), "tools.call", token, { call: "post.colour", input: {} }), (seen) => blue(seen.body))
    await pair.stop()
    expect([before.body, kindOfBody(written.body), kept, after.body]).toEqual([{ kind: "done", done: { colour: "grey" } }, "done", [false, true], { kind: "done", done: { colour: "blue" } }])
  })

  test("with the link cut, Home keeps what it last read of a garden on devbox", async () => {
    const { pair, poster } = await posterPair()
    await rpc(pair.home, "settings.write", pair.home.app, { tendy: poster, id: "post.colour", path: [], value: "blue" })
    const colour = async (): Promise<Json> => valuesIn(await keptListing(pair.home, "devbox"), poster)
    const linked = await until(colour, blue)
    await pair.stopFar()
    await cutFrom(pair.home)
    const cut = await colour()
    await pair.home.stop()
    expect(linked).toEqual(cut)
    expect(JSON.stringify(cut)).toContain(JSON.stringify({ id: "post.colour", value: "blue", from: { kind: "chosen", at: poster }, items: null }))
  })

  test("with the link cut, devbox answers for its Tendy what it last read of Home's garden above it", async () => {
    const { pair, home, poster } = await posterPair()
    await rpc(pair.home, "settings.write", pair.home.app, { tendy: home, id: "post.colour", path: [], value: "blue" })
    const linked = await until(() => colourIn(pair.far(), poster), blue)
    await pair.home.stop()
    const cut = await colourIn(pair.far(), poster)
    await pair.stopFar()
    expect([linked, cut]).toEqual([[["blue", false, { kind: "chosen", at: home }]], [["blue", false, { kind: "chosen", at: home }]]])
  })

  test("ended through Home, a Builder on devbox leaves no settings for its garden on devbox, where they were kept, and none at Home, and restored it starts from the gardens above it", async () => {
    const pair = await linkedPair("yolo")
    const { far } = await farBuilder(pair, "yolo")
    const name = await nameOn(pair.home, far)
    await rpc(pair.home, "settings.write", pair.home.app, { tendy: far, id: "gate.safety", path: [], value: "yolo" })
    const heldBy = async (): Promise<readonly boolean[]> => [await partsOf(pair.home), await partsOf(pair.far())].map((one) => one.includes(partKey(["settings", "gardens", far])))
    const kept = await heldBy()
    const ended = await rpc(pair.home, "tendies.end", pair.home.app, { tendy: far, why: "done" })
    const left = await heldBy()
    await until(() => linesOf(pair.home), (seen) => !seen.some((one) => one.id === far))
    const whileEnded = await rpc(pair.home, "settings.write", pair.home.app, { tendy: far, id: "gate.safety", path: [], value: "yolo" })
    const restored = await rpc(pair.home, "tendies.restore", pair.home.app, { tendy: far })
    await listedOn(pair.home, far)
    const listed = listedOf((await rpc(pair.home, "tendies.settings", pair.home.app, { tendy: far })).body)
    await pair.stop()
    expect([kept, kindOfBody(ended.body), left, kindOfBody(restored.body), listed]).toEqual([[false, true], "done", [false, false], "done", [["gate.safety", "yolo", false], ["automations", "off", false], ["repository", "", false], ...programmedAs(false)]])
    expect([kindOfBody(whileEnded.body), whyOfBody(whileEnded.body)]).toEqual(["refused gone", `${name} has ended on devbox`])
    expect(pair.reports).toEqual([])
  })

  test("the board each role starts from, asked of a garden that has ended on devbox, is refused as ended in words naming where", async () => {
    const pair = await linkedPair("yolo")
    const { far } = await farBuilder(pair, "yolo")
    const name = await nameOn(pair.home, far)
    const ended = await rpc(pair.home, "tendies.end", pair.home.app, { tendy: far, why: "done" })
    await until(() => linesOf(pair.home), (seen) => !seen.some((one) => one.id === far))
    const read = await rpc(pair.home, "tendies.starts", pair.home.app, { tendy: far })
    await pair.stop()
    const error = (read.body as { readonly error?: { readonly kind: string; readonly why: string } }).error ?? null
    expect([kindOfBody(ended.body), error]).toEqual(["done", { kind: "gone", why: `${name} has ended on devbox` }])
  })

  test("a Tendy at Home reads through its tool what a Tendy on devbox was told: its brief, and a line the person said to it from Home with what it was answering", async () => {
    const pair = await linkedPairOn(await reachCode(), (under) => realBuild(`${under}/builds`, SDK), FAKE_REPO, "yolo", "dialing")
    const home = await homeOf(pair.home)
    pair.far().program.play([{ kind: "say", text: "Which goes first?" }])
    const far = await briefedOn(pair, home, "Stock the devbox shelf.")
    await until(() => rowsOf(pair.home, far), (seen) => seen.some((row) => row.kind === "agent"))
    await rpc(pair.home, "tendies.say", pair.home.app, { tendy: far, words: "the jam goes first", id: sayOf("the jam goes first"), goes: "now", files: [] })
    await until(() => rowsOf(pair.home, far), (seen) => seen.some((row) => row.kind === "person" && row.words === "the jam goes first"))
    await startOn(pair.home, home, "local", "yolo")
    const read = await rpcAnswer(pair.home, "tools.call", tendyToken(pair.home, 0), { call: "reach.told", input: { tendy: far } })
    await pair.stop()
    const told = read.kind === "done" ? read.done.told : read
    expect(told).toEqual({
      brief: "Stock the devbox shelf.",
      pressed: [],
      said: [
        { line: "Stock the devbox shelf.", answered: null, at: expect.any(String), how: { kind: "typed" } },
        { line: "the jam goes first", answered: "Which goes first?", at: expect.any(String), how: { kind: "typed" } },
      ],
    })
    expect(pair.reports).toEqual([])
  })

  test("with nothing picked, Safety hands the call its rules leave open, from a Builder on devbox under Home's root, to a reviewer started on devbox under that Builder and listed under it at Home, which reads its brief and climbs a garden chain whose read of Home's root is refused; the Builder's program hears the verdict, allowed once and refused once", async () => {
    const pair = await linkedPairOn(await reviewedCode(), (under) => realBuild(`${under}/builds`, SDK), FAKE_REPO, "reviewing", "dialing")
    const home = await homeOf(pair.home)
    const far = await briefedOn(pair, home, "Stock the devbox shelf.")
    const judged = await judgedTwice(pair, 1)
    const launches = [pair.home.program.launches().length, pair.far().program.launches().length]
    const shownAtHome = await listedOn(pair.home, judged.reviewer.id)
    await pair.stop()
    expect([judged.reviewer.machine, judged.reviewer.parent, judged.reviewer.helping, launches]).toEqual(["devbox", far, "safety-review", [0, 2]])
    const atHome = shownAtHome.find((one) => one.id === judged.reviewer.id)
    expect([atHome?.machine, atHome?.parent]).toEqual(["devbox", far])
    expect(judged.briefed).toEqual([true, true])
    expect(judged.heard).toEqual([{ kind: "done", done: { items: ["jam"] } }, "safety-review refused shelf.put: Pickles go in the pantry."])
    expect(pair.reports).toEqual([])
  })

  test("a Builder on devbox under a Tendy at Home has its reviewer started on devbox under it, and hears the verdict, allowed once and refused once", async () => {
    const pair = await linkedPairOn(await reviewedCode(), (under) => realBuild(`${under}/builds`, SDK), FAKE_REPO, "reviewing", "dialing")
    const home = await homeOf(pair.home)
    const lead = await startOn(pair.home, home, "local", "reviewing")
    const far = await briefedOn(pair, lead, "Stock the devbox shelf.")
    const judged = await judgedTwice(pair, 1)
    const launches = [pair.home.program.launches().length, pair.far().program.launches().length]
    await pair.stop()
    expect([judged.reviewer.machine, judged.reviewer.parent, launches]).toEqual(["devbox", far, [1, 2]])
    expect(judged.heard).toEqual([{ kind: "done", done: { items: ["jam"] } }, "safety-review refused shelf.put: Pickles go in the pantry."])
    expect(pair.reports).toEqual([])
  })

  test("a Builder on devbox ended through Home ends the reviewer that stands under it on devbox too, and nothing is reported", async () => {
    const pair = await linkedPairOn(await reviewedCode(), (under) => realBuild(`${under}/builds`, SDK), FAKE_REPO, "reviewing", "dialing")
    const far = await briefedOn(pair, await homeOf(pair.home), "Stock the devbox shelf.")
    const judged = await judgedTwice(pair, 1)
    const ended = (await rpc(pair.home, "tendies.end", pair.home.app, { tendy: far, why: "the shelf is stocked" })).body
    const left = await until(() => linesOf(pair.home), (seen) => !seen.some((one) => one.id === judged.reviewer.id || one.id === far))
    const leftOnDevbox = await until(() => linesOf(pair.far()), (seen) => !seen.some((one) => one.id === judged.reviewer.id))
    const reviewerSays = (await rpc(pair.far(), "tendies.say", pair.far().app, { tendy: judged.reviewer.id, words: "still there?", id: sayOf("still there?"), goes: "now", files: [] })).body
    await pair.stop()
    expect([kindOfBody(ended), left.map((one) => one.id), leftOnDevbox.some((one) => one.id === far), kindOfBody(reviewerSays)]).toEqual(["done", [rootOf(left)], false, "refused gone"])
    expect(pair.reports).toEqual([])
  })
})

const rootOf = (lines: readonly TendyLine[]): TendyId => lines.find((one) => one.parent === null)!.id

describe("devbox judges a Tendy it hosts by its own record, and Home shows it as devbox lists it", () => {
  const onFar = async (pair: Pair, name: string, input: Json): Promise<string> => kindOfBody((await rpc(pair.far(), name, pair.far().app, input)).body)

  const relaunched = async (pair: Pair, tendy: TendyId): Promise<string> => {
    const before = pair.far().program.launches().length
    await rpc(pair.far(), "tendies.say", pair.far().app, { tendy, words: "carry on", id: sayOf("carry on"), goes: "now", files: [] })
    await until(async () => pair.far().program.launches().length, (seen) => seen > before)
    return tendyToken(pair.far(), before)
  }

  const callAs = async (pair: Pair, token: string, call: string, input: Json): Promise<Json> => (await rpc(pair.far(), "tools.call", token, { call, input })).body

  const lineOn = async (daemon: Daemon, tendy: TendyId): Promise<TendyLine | undefined> => (await linesOf(daemon)).find((one) => one.id === tendy)

  test("a Builder whose record devbox changes to a Fixer is a Fixer on devbox and at Home: a call only the Fixer picks runs, a call only a Builder picks is refused", async () => {
    const pair = await linkedPair("yolo")
    const { far } = await farBuilder(pair, "yolo")
    const taken = await onFar(pair, "tendies.takeRole", { tendy: far, role: "fixer" })
    const token = await relaunched(pair, far)
    const count = await callAs(pair, token, "shelf.count", {})
    const put = await callAs(pair, token, "shelf.put", { item: "jam" })
    const atHome = await until(() => lineOn(pair.home, far), (line) => String(line?.role) === "fixer")
    const roles = [String((await lineOn(pair.far(), far))?.role), String(atHome?.role)]
    await pair.stop()
    expect([taken, roles]).toEqual(["done", ["fixer", "fixer"]])
    expect([count, kindOfBody(put), whyOfBody(put).includes("shelf.put")]).toEqual([{ kind: "done", done: { count: 0 } }, "refused denied", true])
    expect(pair.reports).toEqual([])
  })

  test("a Builder devbox moves under another Tendy reads gate.safety from its new garden, and Home shows it there", async () => {
    const pair = await linkedPair("yolo")
    const root = await homeOf(pair.home)
    const garden = await startOn(pair.home, root, "local", "reviewing")
    await rpc(pair.home, "settings.write", pair.home.app, { tendy: garden, id: "gate.safety", path: [], value: "reviewing" })
    const other = await startOn(pair.home, root, "devbox", "yolo")
    const far = await startOn(pair.home, garden, "devbox", "reviewing")
    await listedOn(pair.home, far)
    const adopted = await onFar(pair, "tendies.adopt", { tendy: far, parent: other })
    const poison = await callAs(pair, tendyToken(pair.far(), 1), "shelf.put", { item: "poison" })
    const atHome = await until(() => lineOn(pair.home, far), (line) => line?.parent === other)
    const parents = [(await lineOn(pair.far(), far))?.parent, atHome?.parent]
    await pair.stop()
    expect([adopted, parents]).toEqual(["done", [other, other]])
    expect(poison).toEqual({ kind: "done", done: { items: ["poison"] } })
    expect(pair.reports).toEqual([])
  })

  test("a role change and a new parent made through Home change what devbox judges by", async () => {
    const pair = await linkedPair("yolo")
    const root = await homeOf(pair.home)
    const lead = await startOn(pair.home, root, "devbox", "reviewing")
    await until(async () => kindOfBody((await rpc(pair.home, "settings.write", pair.home.app, { tendy: lead, id: "gate.safety", path: [], value: "reviewing" })).body), (kind) => kind === "done")
    const far = await startOn(pair.home, root, "devbox", "reviewing")
    await listedOn(pair.home, far)
    const token = tendyToken(pair.far(), 1)
    const before = await callAs(pair, token, "shelf.put", { item: "poison" })
    const adopted = kindOfBody((await rpc(pair.home, "tendies.adopt", pair.home.app, { tendy: far, parent: lead })).body)
    const moved = await until(() => callAs(pair, token, "shelf.put", { item: "poison" }), (seen) => JSON.stringify(seen).includes("safety-review refused shelf.put"))
    const taken = kindOfBody((await rpc(pair.home, "tendies.takeRole", pair.home.app, { tendy: far, role: "fixer" })).body)
    const fixer = await relaunched(pair, far)
    const count = await callAs(pair, fixer, "shelf.count", {})
    const put = await callAs(pair, fixer, "shelf.put", { item: "jam" })
    const line = await lineOn(pair.home, far)
    await pair.stop()
    expect([kindOfBody(before), adopted, JSON.stringify(moved).includes("safety-review refused shelf.put"), taken]).toEqual(["done", "done", true, "done"])
    expect([kindOfBody(count), kindOfBody(put), line?.parent, String(line?.role)]).toEqual(["done", "refused denied", lead, "fixer"])
    expect(pair.reports).toEqual([])
  })

  test("devbox has no root of its own: a Tendy started on devbox's socket under a Builder there is on Home's list, its data reaches Home, its call runs on devbox, and nothing is reported as a stray", async () => {
    const pair = await linkedPairOn(await reachCode(), (under) => realBuild(`${under}/builds`, SDK), FAKE_REPO, "yolo", "dialing")
    const { far, token } = await farBuilder(pair, "yolo")
    const under = await startOn(pair.far(), far, "devbox", "yolo")
    await listedOn(pair.home, under)
    const underToken = tendyToken(pair.far(), 1)
    const put = await callAs(pair, underToken, "shelf.put", { item: "jam" })
    await callAs(pair, underToken, "reach.draw", {})
    await callAs(pair, underToken, "reach.page", {})
    await callAs(pair, token, "reach.draw", {})
    const { data } = await until(() => firstData(pair.home), (seen) => seen.data.drawn.length === 2 && seen.data.pages.length === 1)
    const lines = await linesOf(pair.home)
    await pair.stop()
    expect([data.drawn.map((one) => one.by).sort(), data.pages.map((one) => one.tendy)]).toEqual([[far, under].sort(), [under]])
    expect([lines.find((one) => one.id === under)?.parent, data.tendies.some((one) => one.id === under), put]).toEqual([far, true, { kind: "done", done: { items: ["jam"] } }])
    expect(pair.reports).toEqual([])
  })

  test("Home reopened on the same folder shows the Builder as devbox last listed it before devbox's listing arrives, and as devbox lists it after", async () => {
    const pair = await linkedPair("yolo")
    const root = await homeOf(pair.home)
    const garden = await startOn(pair.home, root, "local", "yolo")
    const far = await startOn(pair.home, garden, "devbox", "yolo")
    await listedOn(pair.home, far)
    await pair.home.stop()
    const lied = [await onFar(pair, "tendies.takeRole", { tendy: far, role: "fixer" }), await onFar(pair, "tendies.rename", { tendy: far, name: "Shelf Lead" })]
    const nowhere: ThisMachine = { kind: "dialing", far: { kind: "told", far: FAR_COMMAND, reach: () => socketPipe(`${pair.home.under}/nowhere.sock`) } }
    const unreached = await daemonOf(await composedWith(ACCEPTANCE, () => imported, FAKE_REPO, nowhere, pair.home.under, [], pair.clock), pair.home.under)
    const before = await lineOn(unreached, far)
    await unreached.stop()
    const reached = await daemonOf(await composedWith(ACCEPTANCE, () => imported, FAKE_REPO, pair.told, pair.home.under, pair.reports, pair.clock), pair.home.under)
    const after = await leapedUntil(pair.clock, () => lineOn(reached, far), (seen) => seen?.name === "Shelf Lead")
    await reached.stop()
    await pair.stopFar()
    expect(lied).toEqual(["done", "done"])
    expect([before?.name === "Shelf Lead", String(before?.role), before?.parent]).toEqual([false, "builder", garden])
    expect([after?.name, String(after?.role), after?.parent, after?.machine]).toEqual(["Shelf Lead", "fixer", garden, "devbox"])
    expect(pair.reports).toEqual([])
  })
})

const linkKind = async (daemon: Daemon): Promise<string> => (await rpcAnswer(daemon, "machines.links", daemon.app, {}))[0]?.link.kind ?? "none"

const cutOff = async (pair: Severable): Promise<void> => {
  await pair.cut()
  await until(() => linkKind(pair.home), (kind) => kind !== "connected")
}

const DIED = "the daemon died before it wrote the answer"

const appliedUnwritten = async <T>(work: () => Promise<T>): Promise<T> => {
  shaping.world = (world, machine) => {
    if (machine.kind !== "linked") return world
    const writeAtomic = async (path: string, bytes: Uint8Array): Promise<void> => {
      if (path.includes("/applied/") && new TextDecoder().decode(bytes).includes(`"answered"`)) throw new Error(DIED)
      return world.files.writeAtomic(path, bytes)
    }
    return { ...world, files: { ...world.files, writeAtomic } }
  }
  try {
    return await work()
  } finally {
    shaping.world = (world) => world
  }
}

const unkeptOnDevbox = (reports: readonly string[]): readonly string[] => reports.filter((line) => line.includes("could not keep that it was"))

const reachPair = (): Promise<Severable> => reachCode().then((code) => linkedPairOn(code, (under) => realBuild(`${under}/builds`, SDK), FAKE_REPO, "yolo", "dialing"))

const startedIn = async (pair: Pair, token: string, key: string, brief: string, place: string): Promise<Answer> => await rpcAnswer(pair.far(), "tools.call", token, { call: "reach.once", input: { key, role: "builder", brief, place } })

const startedUnder = (pair: Pair, token: string, key: string, brief: string): Promise<Answer> => startedIn(pair, token, key, brief, "inside")

describe("a Tendy on devbox starts and ends Tendies under it", () => {
  test("a Builder on devbox starts a Builder under itself through its own token: devbox's program launches it and Home's does not, Home lists it under its starter on devbox, its brief reaches it as mail from its starter, and the same key again starts nothing more", async () => {
    const pair = await reachPair()
    const { far, token } = await farBuilder(pair, "yolo")
    const first = await startedUnder(pair, token, "second-shelf", "Stock the second shelf.")
    const child = startedBy(first)!
    const again = await startedUnder(pair, token, "second-shelf", "Stock the second shelf.")
    const listed = (await listedOn(pair.home, child)).find((one) => one.id === child)!
    const rows = await until(() => rowsOf(pair.home, child), (seen) => seen.length > 0)
    const launches = [pair.home.program.launches().length, pair.far().program.launches().length]
    await pair.stop()
    expect([first.kind, startedBy(again), launches]).toEqual(["done", child, [0, 2]])
    expect([listed.parent, listed.machine]).toEqual([far, "devbox"])
    expect(rows).toEqual([{ kind: "mail", from: { kind: "tendy", tendy: far }, words: "Stock the second shelf.", about: { kind: "nothing" } }])
    expect(pair.reports).toEqual([])
  })

  test("the Builder whose garden it stands inside ends it from a tool; another Builder on devbox is refused in today's words, and it stays", async () => {
    const pair = await reachPair()
    const { home, far, token } = await farBuilder(pair, "yolo")
    await listedOn(pair.home, await startOn(pair.home, home, "devbox", "yolo"))
    const child = startedBy(await startedUnder(pair, token, "second-shelf", "Stock the second shelf."))!
    const name = await listedOn(pair.home, child).then((lines) => lines.find((one) => one.id === child)!.name)
    const farName = await nameOn(pair.home, far)
    const byOther = (await rpc(pair.far(), "tools.call", tendyToken(pair.far(), 1), { call: "reach.end", input: { tendy: child } })).body
    const stayed = (await linesOf(pair.home)).some((one) => one.id === child)
    const byStarter = (await rpc(pair.far(), "tools.call", token, { call: "reach.end", input: { tendy: child } })).body
    const left = await until(() => linesOf(pair.home), (seen) => !seen.some((one) => one.id === child))
    await pair.stop()
    expect([kindOfBody(byOther), whyOfBody(byOther), stayed]).toEqual(["refused denied", `${name} may be ended by the person or by ${farName}, the Tendy whose garden it grows in`, true])
    expect([byStarter, left.some((one) => one.id === far)]).toEqual([{ kind: "done", done: { ended: child } }, true])
    expect(pair.reports).toEqual([])
  })

  test("a Builder on devbox with a Tendy under it is not ended through Home, in the words devbox gives", async () => {
    const pair = await reachPair()
    const { far, token } = await farBuilder(pair, "yolo")
    const child = startedBy(await startedUnder(pair, token, "second-shelf", "Stack the second shelf."))!
    await listedOn(pair.home, child)
    const [farName, childName] = [await nameOn(pair.home, far), await nameOn(pair.home, child)]
    const ended = (await rpc(pair.home, "tendies.end", pair.home.app, { tendy: far, why: "done" })).body
    await pair.stop()
    expect([kindOfBody(ended), whyOfBody(ended)]).toEqual(["refused invalid", `${farName} has Tendies under it that have not ended: ${childName}`])
  })

  test("a Builder on devbox standing in Home's garden starts one beside itself: it stands in Home's garden and runs on devbox, its starter's machine, and the machine you sit at launches nothing", async () => {
    const pair = await reachPair()
    const { home, far, token } = await farBuilder(pair, "yolo")
    const beside = startedBy(await startedIn(pair, token, "peer", "Check the second shelf.", "beside"))!
    const listed = (await listedOn(pair.home, beside)).find((one) => one.id === beside)!
    const farLine = (await linesOf(pair.home)).find((one) => one.id === far)!
    const launches = await until(async () => [pair.home.program.launches().length, pair.far().program.launches().length], (seen) => seen[1]! > 1)
    await pair.stop()
    expect([listed.parent, farLine.parent]).toEqual([home, home])
    expect([listed.machine, farLine.machine, launches]).toEqual(["devbox", "devbox", [0, 2]])
  })

  test("with devbox's daemon gone, a start through Home under the Builder on devbox is refused in the machine's words naming devbox and the procedure, and nothing starts on the machine you sit at", async () => {
    const pair = await linkedPair("yolo")
    const { far } = await farBuilder(pair, "yolo")
    await pair.stopFar()
    await until(async () => await rpcAnswer(pair.home, "machines.links", pair.home.app, {}), (seen) => seen[0]?.link.kind !== "connected")
    const answer = await rpcAnswer(pair.home, "tendies.start", pair.home.app, { name: null, role: "builder", parent: far, brief: "", machine: "devbox", route: null, once: null })
    const launches = pair.home.program.launches().length
    await pair.home.stop()
    expect([answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind, answer.kind === "refused" ? answer.refusal.why : "", launches]).toEqual(["machine", "the link to devbox is down, so it got no answer", 0])
  })
})

describe("the runtime asks through the table, in the hand that acts, across the link either way", () => {
  const toldWords = struct<Told>({ brief: nullable(text), said: list(struct({ line: text, answered: nullable(text), at, how: howSaid })), pressed: list(pressKept) })
  const toldBy = async (daemon: Daemon, token: string, tendy: TendyId): Promise<Answer> => await rpcAnswer(daemon, "tools.call", token, { call: "reach.told", input: { tendy } })
  const endBy = async (daemon: Daemon, token: string, tendy: TendyId): Promise<Json> => (await rpc(daemon, "tools.call", token, { call: "reach.end", input: { tendy } })).body
  const wordsFor = (name: string, parent: string): string => `${name} may be ended by the person or by ${parent}, the Tendy whose garden it grows in`

  test("a Tendy on devbox reads through its tool what a Tendy at Home was told, and what Home's root was told, as of any Tendy Home hosts", async () => {
    const pair = await reachPair()
    const { home, token } = await farBuilder(pair, "yolo")
    const atHome = startedBy(await rpcAnswer(pair.home, "tendies.start", pair.home.app, { name: null, role: "builder", parent: home, brief: "Stock the home shelf.", machine: "local", route: null, once: null }))!
    await listedOn(pair.far(), atHome)
    const read = await toldBy(pair.far(), token, atHome)
    const root = await toldBy(pair.far(), token, home)
    await pair.stop()
    expect(read.kind === "done" ? decoded(toldWords, read.done["told"]).brief : read).toBe("Stock the home shelf.")
    expect(root.kind === "done" ? decoded(toldWords, root.done["told"]).brief : root).toBe(null)
    expect(pair.reports).toEqual([])
  })

  test("a Tendy at Home ends one on devbox inside its garden from its tool; another at Home is refused in today's words, and it stays", async () => {
    const pair = await reachPair()
    const home = await homeOf(pair.home)
    const lead = await startOn(pair.home, home, "local", "yolo")
    await startOn(pair.home, home, "local", "yolo")
    const [leadToken, otherToken] = [tendyToken(pair.home, 0), tendyToken(pair.home, 1)]
    const child = await briefedOn(pair, lead, "Stock the devbox shelf.")
    const name = await nameOn(pair.home, child)
    const leadName = await nameOn(pair.home, lead)
    const byOther = await endBy(pair.home, otherToken, child)
    const stayed = (await linesOf(pair.far())).some((one) => one.id === child)
    const byLead = await endBy(pair.home, leadToken, child)
    const left = await until(() => linesOf(pair.far()), (seen) => !seen.some((one) => one.id === child))
    await pair.stop()
    expect([kindOfBody(byOther), whyOfBody(byOther), stayed]).toEqual(["refused denied", wordsFor(name, leadName), true])
    expect([byLead, left.some((one) => one.id === child)]).toEqual([{ kind: "done", done: { ended: child } }, false])
    expect(pair.reports).toEqual([])
  })

  test("a Tendy on devbox ending a Tendy at Home outside its garden is refused at Home in today's words, and it stays", async () => {
    const pair = await reachPair()
    const { home, token } = await farBuilder(pair, "yolo")
    const atHome = await startOn(pair.home, home, "local", "yolo")
    await listedOn(pair.far(), atHome)
    const name = await nameOn(pair.home, atHome)
    const homeName = await nameOn(pair.home, home)
    const ended = await endBy(pair.far(), token, atHome)
    const stayed = (await linesOf(pair.home)).some((one) => one.id === atHome)
    await pair.stop()
    expect([kindOfBody(ended), whyOfBody(ended), stayed]).toEqual(["refused denied", wordsFor(name, homeName), true])
    expect(pair.reports).toEqual([])
  })

  test("with the link cut, a Tendy at Home ending its child on devbox is answered queued, waiting for the link to devbox, and the child ends when the link is back", async () => {
    const pair = await reachPair()
    const home = await homeOf(pair.home)
    const lead = await startOn(pair.home, home, "local", "yolo")
    const child = await briefedOn(pair, lead, "Stock the devbox shelf.")
    await cutOff(pair)
    const ended = decoded(answerCodec, await endBy(pair.home, tendyToken(pair.home, 0), child))
    const whileCut = (await linesOf(pair.far())).some((one) => one.id === child)
    pair.mend()
    const left = await leapedUntil(pair.clock, () => linesOf(pair.far()), (lines) => !lines.some((one) => one.id === child))
    await pair.stop()
    expect([ended.kind === "queued" ? ended.condition.waitsFor : JSON.stringify(ended), whileCut, left.some((one) => one.id === child)]).toEqual(["the link to devbox", true, false])
  })

  test("a peer stating the hand of a Tendy this daemon hosts is refused in words naming it and this machine, for tendies.end and tendies.told, and nothing ends; what a Tendy was told is read in Tend's hand and refused in a Tendy's nobody claims", async () => {
    const pair = await linkedPair("yolo")
    const hosted = await startOn(pair.home, await homeOf(pair.home), "devbox", "yolo")
    await pair.home.stop()
    const daemon = pair.far()
    const life = new AbortController()
    const near = listingNear(socketPipe(installUnder(daemon.under).linkSocket), pair.credential(), life.signal)
    const by = { kind: "tendy", tendy: hosted } as const
    const answers = [await near.request("r-3", by, "tendies.end", { tendy: hosted, why: "done" }, null), await near.request("r-4", by, "tendies.told", { tendy: hosted }, null)]
    const stays = (await rpc(daemon, "tendies.hosting", daemon.app, { tendy: hosted })).status === 200
    const inTends = await near.request("r-5", { kind: "tend" }, "tendies.told", { tendy: hosted }, null)
    const inStrangers = await near.request("r-6", { kind: "tendy", tendy: TendyId.spelled("t-stranger") }, "tendies.told", { tendy: hosted }, null)
    life.abort()
    await pair.stopFar()
    const words = `local spoke in the hand of ${hosted}, which runs on devbox: a Tendy's hand is believed only from the machine that hosts it`
    expect([answers.map((one) => (one.kind === "fault" ? one.fault.reason : one.kind)), stays]).toEqual([[words, words], true])
    expect([inTends, inStrangers]).toEqual([
      { kind: "answered", value: { kind: "read", answer: { kind: "told", told: { brief: null, pressed: [], said: [] } } } },
      { kind: "answered", value: { kind: "read", answer: { kind: "refused", refusal: { kind: { kind: "denied" }, why: `what ${hosted} was told is read in Tend's hand alone` } } } },
    ])
  })
})

describe("a linked daemon knows Home's root by the listing Home gives of it", () => {
  type Seen = { readonly id: TendyId; readonly name: string; readonly parent: TendyId | null; readonly machine: string }
  const seenRoster = list(struct<Seen>({ id: TendyId, name: text, parent: nullable(TendyId), machine: text }))

  const rosterBy = async (daemon: Daemon, token: string): Promise<readonly Seen[]> => {
    const answer = await rpcAnswer(daemon, "tools.call", token, { call: "reach.roster", input: {} })
    return answer.kind === "done" ? decoded(seenRoster, answer.done["roster"]) : []
  }

  const rootsIn = (seen: readonly { readonly parent: TendyId | null }[]): number => seen.filter((one) => one.parent === null).length

  test("a Tendy on devbox under Home's root sees its parent by name and on the machine you sit at, and a Tendy at Home under it stands under a parent the roster names", async () => {
    const pair = await reachPair()
    const { home, token } = await farBuilder(pair, "yolo")
    const near = await startOn(pair.home, home, "local", "yolo")
    await listedOn(pair.far(), near)
    const seen = await rosterBy(pair.far(), token)
    const homeName = await nameOn(pair.home, home)
    await pair.stop()
    expect(seen.find((one) => one.id === home)).toEqual({ id: home, name: homeName, parent: null, machine: "local" })
    expect(seen.find((one) => one.id === near)?.parent).toBe(home)
    expect(pair.reports).toEqual([])
  })

  test("a procedure about Home's root asked on devbox's socket in the person's hand goes to Home and is answered there as about any Tendy, its settings written there too; with the link cut, words to it wait for the link to Home", async () => {
    const pair = await linkedPair("yolo")
    const { home } = await farBuilder(pair, "yolo")
    const state = (await rpc(pair.far(), "tendies.state", pair.far().app, { tendy: home })).body as { readonly kind: string }
    const settingsRead = listedOf((await rpc(pair.far(), "tendies.settings", pair.far().app, { tendy: home })).body).find(([id]) => id === "gate.safety")
    const written = (await rpc(pair.far(), "settings.write", pair.far().app, { tendy: home, id: "gate.safety", path: [], value: "reviewing" })).body
    const stillAtHome = listedOf((await rpc(pair.home, "settings.list", pair.home.app, {})).body).find(([id]) => id === "gate.safety")
    await pair.home.stop()
    const cut = await rpc(pair.far(), "tendies.say", pair.far().app, { tendy: home, words: "still there?", id: sayOf("still there?"), goes: "now", files: [] })
    await pair.stopFar()
    expect([state.kind, settingsRead, kindOfBody(written)]).toEqual(["idle", ["gate.safety", "yolo", true], "done"])
    expect(stillAtHome).toEqual(["gate.safety", "reviewing", true])
    expect([cut.status, (cut.body as { readonly waits: { readonly machine: string } }).waits.machine]).toEqual([202, "local"])
  })

  test("devbox has no root of its own: the root its socket names is Home's, its board changes at Home, and devbox keeps no part for Home's settings", async () => {
    const pair = await linkedPair("yolo")
    const { home } = await farBuilder(pair, "yolo")
    const farRoot = await homeOf(pair.far())
    const locked = (await rpc(pair.far(), "boards.lock", pair.far().app, { board: { kind: "tendy", tendy: farRoot } })).body
    const kept = [(await partsOf(pair.home)).includes(partKey(["settings", "home"])), (await partsOf(pair.far())).includes(partKey(["settings", "home"]))]
    await pair.stop()
    expect([farRoot, locked, kept]).toEqual([home, { kind: "changed" }, [true, false]])
  })

  test("devbox's data, list and roster hold one parentless Tendy, Home's root; Home's data, list and roster are as before, and nothing is reported as a stray", async () => {
    const pair = await reachPair()
    const { home, far, token } = await farBuilder(pair, "yolo")
    const near = await startOn(pair.home, home, "local", "yolo")
    await listedOn(pair.far(), near)
    const farData = (await firstData(pair.far())).data
    const farLines = await linesOf(pair.far())
    const farRoster = await rosterBy(pair.far(), token)
    const homeData = (await firstData(pair.home)).data
    const homeLines = await linesOf(pair.home)
    const homeRoster = await rosterBy(pair.home, tendyToken(pair.home, 0))
    await pair.stop()
    expect([farData.tendies.filter((one) => one.parent === null).map((one) => one.id), farLines.filter((one) => one.parent === null).map((one) => one.id), rootsIn(farRoster)]).toEqual([[home], [home], 1])
    expect([homeData.tendies.map((one) => one.id), homeLines.map((one) => one.id), rootsIn(homeRoster)]).toEqual([[home, near, far], [home, near, far], 1])
    expect(pair.reports).toEqual([])
  })

  test("a setting chosen at Home's root is read by a Tendy on devbox under it, with where it came from", async () => {
    const pair = await linkedPair("yolo")
    const home = await homeOf(pair.home)
    const far = await briefedOn(pair, home, "Stock the devbox shelf.")
    const read = (await rpcAnswer(pair.far(), "tendies.settings", pair.far().app, { tendy: far })).find((one) => one.setting.id === "gate.safety")
    const put = (await rpc(pair.far(), "tools.call", tendyToken(pair.far(), 0), { call: "shelf.put", input: { item: "poison" } })).body
    await pair.stop()
    expect([read?.setting.value, read?.chosen, read?.from]).toEqual(["yolo", false, { kind: "chosen", at: home }])
    expect(put).toEqual({ kind: "done", done: { items: ["poison"] } })
  })

  test("mail from a Tendy on devbox to its parent, Home's root, by the id its roster gives, arrives at Home's root as mail from it", async () => {
    const pair = await reachPair()
    const { home, far, token } = await farBuilder(pair, "yolo")
    const parent = (await rosterBy(pair.far(), token)).find((one) => one.id === home)
    const farName = await nameOn(pair.home, far)
    const mailed = (await rpc(pair.far(), "tools.call", token, { call: "crew.mail", input: { to: parent?.id ?? "", body: "the devbox shelf is stocked" } })).body
    const delivered = await leapedUntil(pair.clock, async () => pair.home.program.deliveries().map((one) => one.text), (texts) => texts.length > 0)
    await pair.stop()
    expect(mailed).toEqual({ kind: "done", done: { mailed: home } })
    expect(delivered).toEqual([`Mail from ${farName}, a Tendy you started; if you will not do what it asks, tell ${farName} so with \`messages.mail\`:\n\nthe devbox shelf is stocked`])
    expect(pair.reports).toEqual([])
  })

  test("mail from Home's Tendy to a Tendy it started on devbox reads there as from the Tendy above it, by the plant name Home's Tendy is kept under", async () => {
    const pair = await reachPair()
    const { home, far } = await farBuilder(pair, "yolo")
    pair.home.program.play([{ kind: "say", text: "handing it on" }])
    await rpc(pair.home, "tendies.say", pair.home.app, { tendy: home, words: "tell it to add a lint line", id: sayOf("tell it to add a lint line"), goes: "now", files: [] })
    await until(async () => pair.home.program.launches().length, (launched) => launched > 0)
    const homeName = await nameOn(pair.home, home)
    const mailed = await rpcAnswer(pair.home, "tools.call", tendyToken(pair.home, 0), { call: "crew.mail", input: { to: far, body: "add a lint line" } })
    const delivered = await leapedUntil(pair.clock, async () => pair.far().program.deliveries().map((one) => one.text).filter((text) => text.startsWith("Mail from")), (texts) => texts.length > 0)
    await pair.stop()
    expect<readonly unknown[]>([PLANT_NAMES.includes(homeName), mailed, delivered]).toEqual([true, { kind: "done", done: { mailed: far } }, [`Mail from ${homeName}, the Tendy above you; if you will not do what it asks, tell ${homeName} so with \`messages.mail\`:\n\nadd a lint line`]])
    expect(pair.reports).toEqual([])
  })
})

describe("mail between two machines is the table's mail.deliver, and a letter the link could not carry waits in the router's list", () => {
  type Mailers = { readonly near: TendyId; readonly far: TendyId; readonly nearToken: string; readonly farToken: string }

  const mailers = async (pair: Severable): Promise<Mailers> => {
    const home = await homeOf(pair.home)
    const near = await startOn(pair.home, home, "local", "yolo")
    const far = await startOn(pair.home, home, "devbox", "yolo")
    await listedOn(pair.far(), near)
    return { near, far, nearToken: tendyToken(pair.home, 0), farToken: tendyToken(pair.far(), 0) }
  }

  const mailBy = async (daemon: Daemon, token: string, to: TendyId, body: string): Promise<Answer> => await rpcAnswer(daemon, "tools.call", token, { call: "crew.mail", input: { to, body } })

  const bodiesOn = (daemon: Daemon): readonly string[] =>
    daemon.program.deliveries().map((one) => one.text).filter((text) => text.startsWith("Mail from")).map((text) => text.slice(text.indexOf("\n\n") + 2))

  const bodiesSeen = (clock: LeapingClock, daemon: () => Daemon, count: number): Promise<readonly string[]> => leapedUntil(clock, async () => bodiesOn(daemon()), (seen) => seen.length >= count)

  const waitsFor = (answer: Answer): string => (answer.kind === "queued" ? answer.condition.waitsFor : JSON.stringify(answer))

  test("a Builder at Home mails a Builder on devbox and it mails back, each arriving once, with no courier and no mail.collect", async () => {
    const pair = await linkedPair("yolo")
    const { near, far, nearToken, farToken } = await mailers(pair)
    const there = await mailBy(pair.home, nearToken, far, "the shelf is ready")
    const back = await mailBy(pair.far(), farToken, near, "the shelf is stocked")
    const atFar = await bodiesSeen(pair.clock, pair.far, 1)
    const atHome = await bodiesSeen(pair.clock, () => pair.home, 1)
    await leapedFor(pair.clock, QUIET_MS)
    const later = [bodiesOn(pair.far()), bodiesOn(pair.home)]
    await pair.stop()
    expect([there, back]).toEqual([{ kind: "done", done: { mailed: far } }, { kind: "done", done: { mailed: near } }] as never)
    expect([atFar, atHome, later]).toEqual([["the shelf is ready"], ["the shelf is stocked"], [["the shelf is ready"], ["the shelf is stocked"]]])
    expect(pair.reports).toEqual([])
  })

  test("with the link cut, mail each way is answered queued naming the machine whose link it waits for and nothing arrives; once the link is back each arrives once, in the order sent", async () => {
    const pair = await linkedPair("yolo")
    const { near, far, nearToken, farToken } = await mailers(pair)
    await cutOff(pair)
    const queued = [
      await mailBy(pair.home, nearToken, far, "first there"),
      await mailBy(pair.far(), farToken, near, "first back"),
      await mailBy(pair.home, nearToken, far, "second there"),
      await mailBy(pair.far(), farToken, near, "second back"),
    ]
    const whileCut = [bodiesOn(pair.far()), bodiesOn(pair.home)]
    pair.mend()
    const atFar = await bodiesSeen(pair.clock, pair.far, 2)
    const atHome = await bodiesSeen(pair.clock, () => pair.home, 2)
    await leapedFor(pair.clock, QUIET_MS)
    const later = [bodiesOn(pair.far()), bodiesOn(pair.home)]
    await pair.stop()
    const there = `the link to devbox to carry it to ${far}`
    const back = `the link to local to carry it to ${near}`
    expect(queued.map(waitsFor)).toEqual([there, back, there, back])
    expect(whileCut).toEqual([[], []])
    expect([atFar, atHome, later]).toEqual([["first there", "second there"], ["first back", "second back"], [["first there", "second there"], ["first back", "second back"]]])
  })

  test("a letter kept across a restart of the daemon that keeps it still arrives once the link is back", async () => {
    const pair = await linkedPair("yolo")
    const { far, nearToken } = await mailers(pair)
    await cutOff(pair)
    const kept = await mailBy(pair.home, nearToken, far, "kept over a restart")
    await pair.restartHome()
    pair.mend()
    const atFar = await bodiesSeen(pair.clock, pair.far, 1)
    await pair.stop()
    expect([waitsFor(kept), atFar]).toEqual([`the link to devbox to carry it to ${far}`, ["kept over a restart"]])
  })

  const landedUnanswered = async (pair: Severable, token: string, to: TendyId, body: string): Promise<Answer> => {
    pair.stall()
    const sent = mailBy(pair.home, token, to, body)
    await bodiesSeen(pair.clock, pair.far, 1)
    await cutOff(pair)
    return sent
  }

  test("a letter with no key that landed on devbox while its answer was lost is kept, asked again under the id it was sent under, and delivered once", async () => {
    const pair = await linkedPair("yolo")
    const { far, nearToken } = await mailers(pair)
    const kept = await landedUnanswered(pair, nearToken, far, "landed once")
    pair.mend()
    const after = await mailBy(pair.home, nearToken, far, "sent after")
    const atFar = await bodiesSeen(pair.clock, pair.far, 2)
    await leapedFor(pair.clock, QUIET_MS)
    const later = bodiesOn(pair.far())
    await pair.stop()
    expect([waitsFor(kept), waitsFor(after)]).toEqual([`the link to devbox to carry it to ${far}`, `the link to devbox to carry it to ${far}`])
    expect([atFar, later]).toEqual([["landed once", "sent after"], ["landed once", "sent after"]])
  })

  test("a letter with no key that landed on devbox while its answer was lost is delivered once though devbox's daemon started again before it was asked again", async () => {
    const pair = await linkedPair("yolo")
    const { far, nearToken } = await mailers(pair)
    const kept = await landedUnanswered(pair, nearToken, far, "landed before a restart")
    const firstRun = bodiesOn(pair.far())
    await pair.restartFar()
    pair.mend()
    await mailBy(pair.home, nearToken, far, "sent after")
    const atFar = await bodiesSeen(pair.clock, pair.far, 1)
    await leapedFor(pair.clock, QUIET_MS)
    const later = bodiesOn(pair.far())
    await pair.stop()
    expect([waitsFor(kept), firstRun, atFar, later]).toEqual([`the link to devbox to carry it to ${far}`, ["landed before a restart"], ["sent after"], ["sent after"]])
  })

  test("a kept letter to a Tendy that ended meanwhile is told to its sender once, as mail from Tend naming what was sent, to whom by name, the machine, how long it waited and why", async () => {
    const pair = await linkedPair("yolo")
    const { near, far, nearToken } = await mailers(pair)
    await cutOff(pair)
    await mailBy(pair.home, nearToken, far, "for one that ends")
    const named = await nameOn(pair.home, far)
    const ended = (await rpc(pair.far(), "tendies.end", pair.far().app, { tendy: far, why: "its work is done" })).body
    pair.mend()
    const fromTend = async (): Promise<readonly TranscriptRow[]> => (await mailRows(pair.home, near)).filter((row) => row.kind === "mail" && row.from.kind === "tend")
    const told = await leapedUntil(pair.clock, fromTend, (rows) => rows.length > 0)
    await leapedFor(pair.clock, QUIET_MS)
    const later = await fromTend()
    await pair.stop()
    const words = told[0]?.kind === "mail" ? told[0].words : ""
    expect([kindOfBody(ended), told.length, later.length, bodiesOn(pair.far())]).toEqual(["done", 1, 1, []])
    expect(words.replace(/after waiting \d+[smhd] for/, "after waiting SPAN for")).toBe(`Mail to ${named}, after waiting SPAN for the link to devbox, was refused when it was asked again: it has ended; mail to it is not delivered`)
  })

  test("a letter with no key cut off on devbox after it landed and before devbox wrote its answer is not delivered again: its sender is told once, as mail from Tend, that it may or may not have been applied", async () => {
    await appliedUnwritten(async () => {
      const pair = await linkedPair("yolo")
      const { near, far, nearToken } = await mailers(pair)
      const kept = await landedUnanswered(pair, nearToken, far, "cut while it landed")
      const firstRun = bodiesOn(pair.far())
      await pair.restartFar()
      pair.mend()
      const fromTend = async (): Promise<readonly TranscriptRow[]> => (await mailRows(pair.home, near)).filter((row) => row.kind === "mail" && row.from.kind === "tend")
      const told = await leapedUntil(pair.clock, fromTend, (rows) => rows.length > 0)
      await leapedFor(pair.clock, QUIET_MS)
      const later = await fromTend()
      const delivered = bodiesOn(pair.far())
      const named = await nameOn(pair.home, far)
      await pair.stop()
      const words = told[0]?.kind === "mail" ? told[0].words : ""
      expect([waitsFor(kept), firstRun, delivered, told.length, later.length]).toEqual([`the link to devbox to carry it to ${far}`, ["cut while it landed"], [], 1, 1])
      expect(words).toStartWith(`Mail to ${named}, after waiting `)
      expect(words).toEndWith(`was refused when it was asked again: devbox refused it: ${cutOffWords(DEVBOX)}`)
      expect([unkeptOnDevbox(pair.reports).length > 0, pair.reports.filter((line) => !line.includes("could not keep that it was") || !line.endsWith(DIED))]).toEqual([true, []])
    })
  })

  test("a linked daemon stating the hand of a Tendy Home hosts on mail.deliver is refused in words, and mail in Tend's hand to Home's root is delivered as to any Tendy Home hosts", async () => {
    const under = await scratch()
    const far = farStandIn()
    const reports: string[] = []
    const made = await composedAs({ kind: "dialing", far: { kind: "told", far: FAR_COMMAND, reach: far.reach } }, under, reports)
    const home = await daemonOf(made, under)
    const root = await homeOf(home)
    await rpc(home, "settings.writeHere", home.app, { id: "machines.linked", path: [], value: { devbox: "devbox-host" } })
    await leapedUntil(made.clock, () => linkKind(home), (kind) => kind === "connected")
    const hosted = await startBuilder(home)
    const up = far.upward()!
    const letter = { to: hosted, from: "Tend", body: "let me in", key: "k-1", about: { kind: "nothing" } }
    const asHosted = await up.request("r-7", { kind: "tendy", tendy: hosted }, "mail.deliver", letter, null)
    const inTends = await up.request("r-8", { kind: "tend" }, "mail.deliver", { ...letter, to: root }, null)
    const delivered = await until(async () => home.program.deliveries().length, (count) => count > 0)
    await home.stop()
    far.life.abort()
    expect(asHosted.kind === "fault" ? asHosted.fault.reason : asHosted).toBe(`devbox spoke in the hand of ${hosted}, which runs on local: a Tendy's hand is believed only from the machine that hosts it`)
    expect(inTends.kind === "answered" ? (inTends.value as { readonly answer: { readonly kind: string } }).answer.kind : inTends).toBe("done")
    expect([delivered, reports]).toEqual([1, []])
  })
})

describe("with the link down, a change waits in the router's list, which the app's data shows, and is applied once when the link is back", () => {
  const waitingOn = async (daemon: Daemon): Promise<Data["waiting"]> => (await firstData(daemon)).data.waiting

  const heardOn = (daemon: Daemon, words: string): number => daemon.program.deliveries().filter((one) => one.text.includes(words)).length

  const waitsOf = (body: Json): { readonly id: string; readonly machine: string } | null => (body as { readonly waits?: { readonly id: string; readonly machine: string } }).waits ?? null

  const farOf = async (pair: Severable): Promise<TendyId> => {
    const home = await homeOf(pair.home)
    const far = await startOn(pair.home, home, "devbox", "yolo")
    await listedOn(pair.home, far)
    return far
  }

  test("words the person says to a Tendy on devbox wait, are listed in Home's data without the words, and are said once when the link is back; then nothing waits", async () => {
    const pair = await linkedPair("yolo")
    const far = await farOf(pair)
    await cutOff(pair)
    const said = await rpc(pair.home, "tendies.say", pair.home.app, { tendy: far, words: "stock the shelf while I am away", id: sayOf("stock the shelf while I am away"), goes: "now", files: [] })
    const listed = await waitingOn(pair.home)
    const whileCut = heardOn(pair.far(), "stock the shelf while I am away")
    pair.mend()
    const heard = await leapedUntil(pair.clock, async () => heardOn(pair.far(), "stock the shelf while I am away"), (count) => count > 0)
    const emptied = await leapedUntil(pair.clock, () => waitingOn(pair.home), (waiting) => waiting.length === 0)
    await leapedFor(pair.clock, QUIET_MS)
    const later = heardOn(pair.far(), "stock the shelf while I am away")
    await pair.stop()
    expect([said.status, waitsOf(said.body)]).toEqual([202, { id: listed[0]!.id, machine: "devbox" }])
    expect(listed.map((one) => [one.procedure, one.about, one.machine, one.hand, one.refused])).toEqual([["tendies.say", { kind: "tendy", tendy: far }, "devbox", { kind: "person" }, null]])
    expect(JSON.stringify(listed).includes("stock the shelf")).toBe(false)
    expect([whileCut, heard, later, emptied]).toEqual([0, 1, 1, []])
  })

  test("words whose first send landed on devbox while the answer was lost are kept, and said once", async () => {
    const pair = await linkedPair("yolo")
    const far = await farOf(pair)
    pair.stall()
    const sent = rpc(pair.home, "tendies.say", pair.home.app, { tendy: far, words: "landed while the answer was lost", id: sayOf("landed while the answer was lost"), goes: "now", files: [] })
    await leapedUntil(pair.clock, async () => heardOn(pair.far(), "landed while the answer was lost"), (count) => count > 0)
    await cutOff(pair)
    const said = await sent
    pair.mend()
    const emptied = await leapedUntil(pair.clock, () => waitingOn(pair.home), (waiting) => waiting.length === 0)
    await leapedFor(pair.clock, QUIET_MS)
    const later = heardOn(pair.far(), "landed while the answer was lost")
    await pair.stop()
    expect([said.status, emptied, later]).toEqual([202, [], 1])
  })

  test("a dropped call is never applied, and a call made after it goes", async () => {
    const pair = await linkedPair("yolo")
    const far = await farOf(pair)
    await cutOff(pair)
    const said = await rpc(pair.home, "tendies.say", pair.home.app, { tendy: far, words: "words the person took back", id: sayOf("words the person took back"), goes: "now", files: [] })
    const dropped = await rpc(pair.home, "waiting.drop", pair.home.app, { id: waitsOf(said.body)!.id })
    const unknown = await rpc(pair.home, "waiting.drop", pair.home.app, { id: waitsOf(said.body)!.id })
    const listed = await waitingOn(pair.home)
    pair.mend()
    await leapedUntil(pair.clock, () => linkKind(pair.home), (kind) => kind === "connected")
    await rpc(pair.home, "tendies.say", pair.home.app, { tendy: far, words: "words said after", id: sayOf("words said after"), goes: "now", files: [] })
    await leapedUntil(pair.clock, async () => heardOn(pair.far(), "words said after"), (count) => count > 0)
    const takenBack = heardOn(pair.far(), "words the person took back")
    await pair.stop()
    expect([dropped.body, kindOfBody(unknown.body), listed, takenBack]).toEqual([{ kind: "done", done: { dropped: waitsOf(said.body)!.id } }, "refused unknown", [], 0])
  })

  test("a rename in the person's hand cut off on devbox after it applied and before devbox wrote its answer stays in the list, refused with why, and is not applied again", async () => {
    await appliedUnwritten(async () => {
      const pair = await linkedPair("yolo")
      const far = await farOf(pair)
      pair.stall()
      const sent = rpc(pair.home, "tendies.rename", pair.home.app, { tendy: far, name: "Shelf Keeper" })
      await leapedUntil(pair.clock, () => nameOn(pair.far(), far), (name) => name === "Shelf Keeper")
      await cutOff(pair)
      const renamed = await sent
      await pair.restartFar()
      await rpc(pair.far(), "tendies.rename", pair.far().app, { tendy: far, name: "Renamed On Devbox" })
      pair.mend()
      const refusedLate = await leapedUntil(pair.clock, () => waitingOn(pair.home), (waiting) => waiting[0]?.refused !== null)
      const nameAfter = await nameOn(pair.far(), far)
      const dropped = await rpc(pair.home, "waiting.drop", pair.home.app, { id: waitsOf(renamed.body)!.id })
      await pair.stop()
      expect([renamed.status, refusedLate.map((one) => [one.id, one.procedure, one.hand, one.refused?.why])]).toEqual([202, [[waitsOf(renamed.body)!.id, "tendies.rename", { kind: "person" }, `devbox refused it: ${cutOffWords(DEVBOX)}`]]])
      expect([nameAfter, kindOfBody(dropped.body)]).toEqual(["Renamed On Devbox", "done"])
      expect([unkeptOnDevbox(pair.reports).length > 0, pair.reports.filter((line) => !line.includes("could not keep that it was") || !line.endsWith(DIED))]).toEqual([true, []])
    })
  })

  test("a call in the person's hand refused when it lands late, the Tendy having ended meanwhile, stays in the list with why, and leaves it when the person drops it", async () => {
    const pair = await linkedPair("yolo")
    const far = await farOf(pair)
    await cutOff(pair)
    const renamed = await rpc(pair.home, "tendies.rename", pair.home.app, { tendy: far, name: "Shelf Keeper" })
    await rpc(pair.far(), "tendies.end", pair.far().app, { tendy: far, why: "its work is done" })
    pair.mend()
    const refusedLate = await leapedUntil(pair.clock, () => waitingOn(pair.home), (waiting) => waiting[0]?.refused !== null)
    const dropped = await rpc(pair.home, "waiting.drop", pair.home.app, { id: waitsOf(renamed.body)!.id })
    const after = await waitingOn(pair.home)
    await pair.stop()
    expect(refusedLate.map((one) => [one.procedure, one.hand, typeof one.refused?.why])).toEqual([["tendies.rename", { kind: "person" }, "string"]])
    expect([kindOfBody(dropped.body), after]).toEqual(["done", []])
  })

  test("a rename, a setting, an answer to an ask and a comment each wait, in order, and are each applied on devbox when the link is back", async () => {
    const code = await reachCode()
    await boardBeside(code)
    await cp(MESSAGES, `${code}/toolkits/messages.ts`)
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8")
    await writeFile(`${code}/roles/builder.ts`, builder.replace(`"reach.name"]`, `"reach.name", "board.page", "messages.ask"]`))
    const pair = await linkedPairOn(code, (under) => realBuild(`${under}/builds`, SDK), FAKE_REPO, "yolo", "dialing")
    const { far, token } = await farBuilder(pair, "yolo")
    const tool = async (call: string, input: Json): Promise<Answer> => await rpcAnswer(pair.far(), "tools.call", token, { call, input })
    await tool("board.page", { region: "canvas", page: "plan", markdown: "# Plan" })
    const asked = await tool("messages.ask", shelfAsk())
    const ask = asked.kind === "queued" && asked.condition.on.kind === "asks" ? asked.condition.on.asks[0]! : JSON.stringify(asked)
    await until(() => firstData(pair.home), (seen) => seen.data.asks.length > 0 && seen.data.pages.length > 0)
    await cutOff(pair)
    const letter = { kind: "comments", to: far, comments: [{ about: { kind: "page", page: "plan", on: { kind: "page" } }, body: "Which Friday?" }] }
    const answers = [
      await rpc(pair.home, "tendies.rename", pair.home.app, { tendy: far, name: "Shelf Keeper" }),
      await rpc(pair.home, "settings.write", pair.home.app, { tendy: far, id: "gate.safety", path: [], value: "reviewing" }),
      await rpc(pair.home, "asks.answer", pair.home.app, { ask, version: 1, replies: [{ kind: "picked", labels: ["No"] }] }),
      await rpc(pair.home, "comments.send", pair.home.app, { letter, key: "draft-1" }),
    ]
    const listed = (await waitingOn(pair.home)).map((one) => one.procedure)
    pair.mend()
    const emptied = await leapedUntil(pair.clock, () => waitingOn(pair.home), (waiting) => waiting.length === 0)
    const name = await leapedUntil(pair.clock, () => nameOn(pair.far(), far), (seen) => seen === "Shelf Keeper")
    const setting = listedOf((await rpc(pair.far(), "tendies.settings", pair.far().app, { tendy: far })).body).find(([id]) => id === "gate.safety")
    const mails = await leapedUntil(pair.clock, async () => (await rowsOf(pair.far(), far)).filter((row) => row.kind === "mail").length, (count) => count > 1)
    const commented = heardOn(pair.far(), "The person left a comment")
    await pair.stop()
    expect(answers.map((one) => one.status)).toEqual([202, 202, 202, 202])
    expect(listed).toEqual(["tendies.rename", "settings.write", "asks.answer", "comments.send"])
    expect([emptied, name, setting?.[1], mails, commented]).toEqual([[], "Shelf Keeper", "reviewing", 2, 1])
  })

  test("an answer with hidden words to a program's question on devbox is never kept while the link is down: it is refused in words, nothing waits, and Home's state folder never holds the words", async () => {
    const pair = await linkedPair("yolo")
    const home = await homeOf(pair.home)
    const far = await startOn(pair.home, home, "devbox", "yolo")
    await listedOn(pair.home, far)
    pair.far().program.play([{ kind: "ask", title: "Pi asks", questions: [{ words: "Your npm token?", options: [], several: false, ownWords: "masked" }], deadlineMs: null }])
    await rpc(pair.home, "tendies.say", pair.home.app, { tendy: far, words: "publish it", id: sayOf("publish it"), goes: "now", files: [] })
    const ask = (await until(() => firstData(pair.home), (seen) => seen.data.asks.length > 0)).data.asks[0]!.id
    await cutOff(pair)
    const answer = await rpc(pair.home, "asks.answer", pair.home.app, { ask, version: 1, replies: [{ kind: "words", words: "npm_4471_hidden" }] })
    const waiting = await waitingOn(pair.home)
    const parts = join(pair.home.under, "state/parts")
    const kept = await Promise.all((await readdir(parts)).filter((file) => !file.startsWith(".")).map((file) => readFile(join(parts, file), "utf8")))
    await pair.stop()
    expect([answer.status === 202, errorOf(answer.body).why, waiting]).toEqual([false, notWritten(DEVBOX, HIDDEN_ANSWER), []])
    expect(kept.some((text) => text.includes("npm_4471_hidden"))).toBe(false)
  })
})

describe("a Tendy on devbox keeps its board, its pages, its asks and its comment threads on devbox, shown and reached through Home", () => {
  const PLAN = PageId.spelled("plan")
  const PLAN_WORDS = "# Plan\n\nShip on Friday."
  const BUILT = (under: string): Build => realBuild(`${under}/builds`, SDK)

  const boardCode = async (): Promise<string> => {
    const code = await reachCode()
    await boardBeside(code)
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8")
    await writeFile(`${code}/roles/builder.ts`, builder.replace(`"reach.name"]`, `"reach.name", "board.page", "board.threads", "board.reply", "board.resolve"]`))
    return code
  }

  const askingCode = async (): Promise<string> => {
    const code = await reachCode()
    await cp(MESSAGES, `${code}/toolkits/messages.ts`)
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8")
    await writeFile(`${code}/roles/builder.ts`, builder.replace(`"reach.name"]`, `"reach.name", "messages.ask"]`))
    return code
  }

  const dataUntil = async (daemon: Daemon, holds: (data: Data) => boolean): Promise<Data> => (await until(() => firstData(daemon), (seen) => holds(seen.data))).data

  const tool = async (daemon: Daemon, token: string, call: string, input: Json): Promise<Answer> => await rpcAnswer(daemon, "tools.call", token, { call, input })

  const regionsOn = (data: Data, tendy: TendyId): readonly string[] => (data.tendies.find((one) => one.id === tendy)?.board.template.regions ?? []).map((one) => one.id)

  const pageAt = async (daemon: Daemon, tendy: TendyId): Promise<Json> => (await rpc(daemon, "boards.page", daemon.app, { tendy, page: PLAN })).body

  const PAGE_READ = { revision: 1, body: { kind: "markdown", markdown: PLAN_WORDS } }

  const paged = async (pair: Pair, token: string): Promise<Answer> => tool(pair.far(), token, "board.page", { region: "canvas", page: PLAN, markdown: PLAN_WORDS })

  test("its board.page, called at devbox in its own hand, shows in Home's data, and boards.page at Home answers its words", async () => {
    const pair = await linkedPairOn(await boardCode(), BUILT, FAKE_REPO, "yolo", "dialing")
    const { far, token } = await farBuilder(pair, "yolo")
    const page = await paged(pair, token)
    const data = await dataUntil(pair.home, (seen) => seen.pages.length > 0)
    const read = await pageAt(pair.home, far)
    await pair.stop()
    expect(page.kind).toBe("done")
    expect([data.pages, data.drawn]).toEqual([[{ tendy: far, page: PLAN, format: "markdown", revision: 1 }], [{ by: far, region: RegionId.spelled("canvas"), view: { kind: "page", tendy: far, page: PLAN }, made: { kind: "tendy", tendy: far }, at: expect.any(String) }]])
    expect(read).toEqual(PAGE_READ)
  })

  test("a tool it calls draws a region, named as that tool's toolkit, and it proposes one; the person locks at Home, and Home's data shows the board devbox keeps for it, which Home's state document does not hold", async () => {
    const pair = await linkedPairOn(await boardCode(), BUILT, FAKE_REPO, "yolo", "dialing")
    const { far, token } = await farBuilder(pair, "yolo")
    const drawn = await tool(pair.far(), token, "reach.draw", {})
    const shownDrawn = (await dataUntil(pair.home, (data) => data.drawn.length > 0)).drawn
    const proposed = await tool(pair.far(), token, "reach.propose", {})
    const waiting = (await dataUntil(pair.home, (data) => (data.tendies.find((one) => one.id === far)?.board.proposals.length ?? 0) > 0)).tendies.find((one) => one.id === far)?.board.proposals.length
    const locked = await rpc(pair.home, "boards.lock", pair.home.app, { board: { kind: "tendy", tendy: far } })
    const shown = regionsOn(await dataUntil(pair.home, (data) => regionsOn(data, far).includes("canvas") && !regionsOn(data, far).includes("asks")), far)
    const parts = [await partsOf(pair.home), await partsOf(pair.far())]
    await pair.stop()
    expect([drawn.kind, proposed.kind, waiting, locked.body]).toEqual(["done", "done", 1, { kind: "changed" }])
    expect(shownDrawn).toEqual([{ by: far, region: RegionId.spelled("canvas"), view: { kind: "prose", markdown: "plan" }, made: { kind: "toolkit", toolkit: ToolkitId.spelled("reach") }, at: expect.any(String) }])
    expect(shown).toEqual(["canvas", "conversation", "databases"])
    expect(parts.map((held) => [partKey(["boards", far]), partKey(["draws", far])].map((key) => held.includes(key)))).toEqual([[false, false], [true, true]])
  })

  test("the person comments on its page at Home; devbox keeps the thread and the letter reaches its conversation there; it replies and resolves through its tool, Home's data shows the thread as devbox lists it, and Home keeps no threads for it", async () => {
    const pair = await linkedPairOn(await boardCode(), BUILT, FAKE_REPO, "yolo", "dialing")
    const { far, token } = await farBuilder(pair, "yolo")
    await paged(pair, token)
    const comment: NewComment = { about: { kind: "page", page: PLAN, on: { kind: "page" } }, body: "Which Friday?" }
    const letter: Letter = { kind: "comments", to: far, comments: [comment] }
    const sent = await rpc(pair.home, "comments.send", pair.home.app, { letter, key: "draft-1" })
    const delivered = await until(async () => pair.far().program.deliveries().map((one) => one.text).filter((text) => text.includes("The person left")), (seen) => seen.length > 0)
    const [thread] = (await dataUntil(pair.home, (data) => data.threads.length > 0)).threads.map((one) => one.id)
    const replied = await tool(pair.far(), token, "board.reply", { thread: thread!, body: "The 20th." })
    const resolved = await tool(pair.far(), token, "board.resolve", { thread: thread! })
    const after = (await dataUntil(pair.home, (data) => data.threads[0]?.resolved !== null)).threads
    const parts = [await partsOf(pair.home), await partsOf(pair.far())]
    await pair.stop()
    expect(sent.body).toEqual({ sent: 1 })
    expect(delivered[0]).toStartWith('Mail from Tend, with comments on a page:\n\nThe person left a comment on your page "plan".')
    expect([replied, resolved]).toEqual([done("replied", thread!), done("resolved", thread!)])
    expect(after.map((one) => [one.tendy, one.body, one.replies.map((reply) => [reply.from, reply.body]), one.resolved?.by ?? null])).toEqual([[far, "Which Friday?", [[{ kind: "tendy", tendy: far }, "The 20th."]], { kind: "tendy", tendy: far }]])
    expect(parts.map((held) => held.includes(partKey(["comments", far])))).toEqual([false, true])
  })

  test("the person's comment and reply, sent at Home to its page on devbox, are written on devbox as letters from Tend that carry what each is about, and its program hears each named as Tend's with what it carries", async () => {
    const pair = await linkedPairOn(await boardCode(), BUILT, FAKE_REPO, "yolo", "dialing")
    const { far, token } = await farBuilder(pair, "yolo")
    await paged(pair, token)
    const comment: NewComment = { about: { kind: "page", page: PLAN, on: { kind: "element", selector: "p:nth-of-type(1)", quote: "Friday" } }, body: "Which Friday?" }
    await rpc(pair.home, "comments.send", pair.home.app, { letter: { kind: "comments", to: far, comments: [comment] }, key: "draft-1" })
    const [thread] = (await dataUntil(pair.home, (data) => data.threads.length > 0)).threads.map((one) => one.id)
    await until(async () => (await rowsOf(pair.far(), far)).filter((row) => row.kind === "mail"), (rows) => rows.length > 0)
    await rpc(pair.home, "comments.reply", pair.home.app, { thread: thread!, body: "The 20th." })
    const mails = await until(async () => (await rowsOf(pair.far(), far)).filter((row) => row.kind === "mail"), (rows) => rows.length > 1)
    const heard = await until(async () => pair.far().program.deliveries().map((one) => one.text).filter((text) => text.startsWith("Mail from Tend, with")), (seen) => seen.length > 1)
    const atHome = await mailRows(pair.home, far)
    await pair.stop()
    const about = { id: thread!, about: comment.about, body: "Which Friday?" }
    expect(mails.map((row) => (row.kind === "mail" ? [row.from, row.about] : row))).toEqual([
      [{ kind: "tend" }, { kind: "comments", threads: [about] }],
      [{ kind: "tend" }, { kind: "reply", thread: about, reply: "The 20th." }],
    ])
    const carried = (kind: string): string => (kind === "comments" ? "Tend, with comments on a page" : "Tend, with a reply on a comment")
    expect(mails.map((row) => (row.kind === "mail" ? `Mail from ${carried(row.about.kind)}:\n\n${row.words}` : ""))).toEqual(heard)
    expect(atHome).toEqual(mails)
  })

  test("it raises an ask; Home's data shows it, the person answers it from Home, the answer reaches it on devbox, and the ask leaves both daemons' data", async () => {
    const pair = await linkedPairOn(await askingCode(), BUILT, FAKE_REPO, "yolo", "dialing")
    const { far, token } = await farBuilder(pair, "yolo")
    const asked = await tool(pair.far(), token, "messages.ask", shelfAsk())
    const ask = asked.kind === "queued" && asked.condition.on.kind === "asks" ? asked.condition.on.asks[0]! : JSON.stringify(asked)
    const shown = await dataUntil(pair.home, (data) => data.asks.length > 0)
    const answer = await rpc(pair.home, "asks.answer", pair.home.app, { ask, version: 1, replies: [{ kind: "picked", labels: ["No"] }] })
    const mails = await until(async () => (await rowsOf(pair.far(), far)).filter((row) => row.kind === "mail"), (rows) => rows.length > 0)
    const left = await dataUntil(pair.home, (data) => data.asks.length === 0)
    const leftOnDevbox = (await firstData(pair.far())).data.asks
    const parts = [await partsOf(pair.home), await partsOf(pair.far())]
    await pair.stop()
    expect([ask.startsWith("ask-"), shown.asks.map((one) => [String(one.id), one.from])]).toEqual([true, [[ask, far]]])
    expect([answer.status, (answer.body as { readonly ask: string }).ask, mails.length, left.asks, leftOnDevbox]).toEqual([200, ask, 1, [], []])
    expect(parts.map((held) => held.some((part) => part.startsWith("asks/")))).toEqual([false, true])
  })

  test("with the link cut, Home still shows its board and page as devbox last listed them and refuses the page's body in the machine's words; reopened on the same folder with devbox unreachable, Home still shows them", async () => {
    const code = await boardCode()
    const pair = await linkedPairOn(code, BUILT, FAKE_REPO, "yolo", "dialing")
    const { far, token } = await farBuilder(pair, "yolo")
    await paged(pair, token)
    await tool(pair.far(), token, "reach.propose", {})
    await rpc(pair.home, "boards.lock", pair.home.app, { board: { kind: "tendy", tendy: far } })
    await dataUntil(pair.home, (data) => !regionsOn(data, far).includes("asks"))
    await pair.stopFar()
    await until(async () => await rpcAnswer(pair.home, "machines.links", pair.home.app, {}), (seen) => seen[0]?.link.kind !== "connected")
    const cutData = (await firstData(pair.home)).data
    const cut = [regionsOn(cutData, far), cutData.pages.map((one) => one.page), errorOf(await pageAt(pair.home, far)).kind]
    await pair.home.stop()
    const nowhere: ThisMachine = { kind: "dialing", far: { kind: "told", far: FAR_COMMAND, reach: () => socketPipe(`${pair.home.under}/nowhere.sock`) } }
    const reopened = await daemonOf(await composedWith(code, BUILT, FAKE_REPO, nowhere, pair.home.under, [], pair.clock), pair.home.under)
    const againData = (await firstData(reopened)).data
    const again = [regionsOn(againData, far), againData.pages.map((one) => one.page), errorOf(await pageAt(reopened, far)).kind]
    await reopened.stop()
    expect(cut).toEqual([["canvas", "conversation", "databases"], [PLAN], "machine"])
    expect(again).toEqual(cut)
  })
})

describe("what a daemon keeps for the Tendies it hosts is shown by its peer", () => {
  const PLAN = PageId.spelled("plan")
  const PLAN_WORDS = "# Plan\n\nShip on Friday."
  const PAGE_READ = { revision: 1, body: { kind: "markdown", markdown: PLAN_WORDS } }
  const BUILT = (under: string): Build => realBuild(`${under}/builds`, SDK)

  const keptCode = async (): Promise<string> => {
    const code = await reachCode()
    await boardBeside(code)
    await cp(MESSAGES, `${code}/toolkits/messages.ts`)
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8")
    await writeFile(`${code}/roles/builder.ts`, builder.replace(`"reach.name"]`, `"reach.name", "board.page", "messages.ask"]`))
    return code
  }

  const keptPair = async (): Promise<Severable> => linkedPairOn(await keptCode(), BUILT, FAKE_REPO, "yolo", "dialing")

  const tool = async (daemon: Daemon, token: string, call: string, input: Json): Promise<Answer> => await rpcAnswer(daemon, "tools.call", token, { call, input })

  const atHome = async (pair: Pair): Promise<{ readonly root: TendyId; readonly near: TendyId; readonly token: string }> => {
    const root = await homeOf(pair.home)
    const near = await startOn(pair.home, root, "local", "yolo")
    await listedOn(pair.far(), near)
    return { root, near, token: tendyToken(pair.home, 0) }
  }

  const paged = (daemon: Daemon, token: string): Promise<Answer> => tool(daemon, token, "board.page", { region: "canvas", page: PLAN, markdown: PLAN_WORDS })

  const raised = async (daemon: Daemon, token: string): Promise<string> => {
    const answer = await tool(daemon, token, "messages.ask", shelfAsk())
    return answer.kind === "queued" && answer.condition.on.kind === "asks" ? answer.condition.on.asks[0]! : JSON.stringify(answer)
  }

  const dataUntil = async (daemon: Daemon, holds: (data: Data) => boolean): Promise<Data> => (await until(() => firstData(daemon), (seen) => holds(seen.data))).data

  const boardOn = (data: Data, tendy: TendyId): GardenBoard | null => data.tendies.find((one) => one.id === tendy)?.board ?? null

  const sameBoard = (one: Data, other: Data, tendy: TendyId): boolean => JSON.stringify(boardOn(one, tendy)) === JSON.stringify(boardOn(other, tendy))

  test("a Tendy at Home shows on devbox with the board Home keeps for it, after a board change at Home", async () => {
    const pair = await keptPair()
    const { near, token } = await atHome(pair)
    await tool(pair.home, token, "reach.propose", {})
    const proposedAtHome = (await firstData(pair.home)).data
    const proposed = await dataUntil(pair.far(), (data) => sameBoard(data, proposedAtHome, near))
    const locked = await rpc(pair.home, "boards.lock", pair.home.app, { board: { kind: "tendy", tendy: near } })
    const lockedAtHome = (await firstData(pair.home)).data
    const shown = await dataUntil(pair.far(), (data) => sameBoard(data, lockedAtHome, near))
    await pair.stop()
    expect([boardOn(proposed, near)?.proposals.length, locked.body]).toEqual([1, { kind: "changed" }])
    expect([boardOn(shown, near), boardOn(shown, near)?.proposals.length]).toEqual([boardOn(lockedAtHome, near), 0])
    expect(pair.reports).toEqual([])
  })

  test("a region and a page a Tendy at Home drew are in devbox's data, the page's body opens there, and Home's root is shown there as the one root", async () => {
    const pair = await keptPair()
    const { root, near, token } = await atHome(pair)
    await paged(pair.home, token)
    const data = await dataUntil(pair.far(), (seen) => seen.pages.length > 0)
    const read = await rpc(pair.far(), "boards.page", pair.far().app, { tendy: near, page: PLAN })
    await pair.stop()
    expect([data.pages, data.drawn]).toEqual([[{ tendy: near, page: PLAN, format: "markdown", revision: 1 }], [{ by: near, region: RegionId.spelled("canvas"), view: { kind: "page", tendy: near, page: PLAN }, made: { kind: "tendy", tendy: near }, at: expect.any(String) }]])
    expect(read.body).toEqual(PAGE_READ)
    const named = [...data.tendies.map((one) => one.id), ...data.asks.map((one) => one.from), ...data.drawn.map((one) => one.by), ...data.pages.map((one) => one.tendy), ...data.threads.map((one) => one.tendy)]
    expect([named.includes(root), data.tendies.filter((one) => one.parent === null).map((one) => one.id)]).toEqual([true, [root]])
  })

  test("an open ask of a Tendy at Home is in devbox's data; answered there, the answer reaches the Tendy at Home, and the ask leaves both daemons' data", async () => {
    const pair = await keptPair()
    const { near, token } = await atHome(pair)
    const ask = await raised(pair.home, token)
    const shown = await dataUntil(pair.far(), (data) => data.asks.length > 0)
    const answer = await rpc(pair.far(), "asks.answer", pair.far().app, { ask, version: 1, replies: [{ kind: "picked", labels: ["No"] }] })
    const mails = await until(async () => (await rowsOf(pair.home, near)).filter((row) => row.kind === "mail"), (rows) => rows.length > 0)
    const left = await dataUntil(pair.far(), (data) => data.asks.length === 0)
    const leftHome = (await firstData(pair.home)).data
    await pair.stop()
    expect([ask.startsWith("ask-"), shown.asks.map((one) => [String(one.id), one.from])]).toEqual([true, [[ask, near]]])
    expect([answer.status, (answer.body as { readonly ask: string }).ask, mails.length]).toEqual([200, ask, 1])
    expect([left.asks, leftHome.asks]).toEqual([[], []])
    expect(pair.reports).toEqual([])
  })

  test("an ask of a Tendy at Home answered on devbox is in both daemons' data as answered", async () => {
    const pair = await keptPair()
    const { near, token } = await atHome(pair)
    const ask = await raised(pair.home, token)
    await dataUntil(pair.far(), (data) => data.asks.length > 0)
    await rpc(pair.far(), "asks.answer", pair.far().app, { ask, version: 1, replies: [{ kind: "picked", labels: ["No"] }] })
    const far = await dataUntil(pair.far(), (data) => data.answered.length > 0)
    const home = (await firstData(pair.home)).data
    await pair.stop()
    const answeredOf = (data: Data) => data.answered.map((one) => [String(one.ask.id), one.ask.from, one.replies])
    expect([answeredOf(far), answeredOf(home)]).toEqual([[[ask, near, [{ kind: "picked", labels: ["No"] }]]], [[ask, near, [{ kind: "picked", labels: ["No"] }]]]])
    expect(pair.reports).toEqual([])
  })

  test("a question a Tendy at Home's program asks is in devbox's data as asked by the program; answered on devbox, the answer reaches the program at Home and never goes by mail, and a second one dismissed on devbox reaches it as a dismissal", async () => {
    const pair = await keptPair()
    const { near } = await atHome(pair)
    const asked = async (words: string): Promise<Data> => {
      await rpc(pair.home, "tendies.say", pair.home.app, { tendy: near, words, id: sayOf(words), goes: "now", files: [] })
      return dataUntil(pair.far(), (data) => data.asks.some((ask) => ask.askedBy === "program"))
    }
    const first = await asked("ask the person whether to go on")
    const one = first.asks.find((ask) => ask.askedBy === "program")!.id
    const answer = await rpc(pair.far(), "asks.answer", pair.far().app, { ask: one, version: 1, replies: [{ kind: "picked", labels: ["Yes"] }] })
    await dataUntil(pair.far(), (data) => data.asks.length === 0)
    const second = await asked("ask the person again")
    const two = second.asks.find((ask) => ask.askedBy === "program")!.id
    const dismissed = await rpc(pair.far(), "asks.dismiss", pair.far().app, { ask: two })
    const left = await dataUntil(pair.far(), (data) => data.asks.length === 0)
    const leftHome = (await firstData(pair.home)).data
    const mails = (await rowsOf(pair.home, near)).filter((row) => row.kind === "mail")
    const answers = pair.home.program.answers().map((one) => one.answer)
    await pair.stop()
    expect([first.asks.map((ask) => [ask.from, ask.askedBy]), answer.status, dismissed.status, dismissed.body]).toEqual([[[near, "program"]], 200, 200, { dismissed: two }])
    expect(answers).toEqual([{ kind: "replies", replies: [{ kind: "picked", labels: ["Yes"] }] }, { kind: "dismissed" }])
    expect([left.asks, leftHome.asks, mails]).toEqual([[], [], []])
    expect(pair.reports).toEqual([])
  })

  test("a thread on a page of a Tendy at Home is in devbox's data, and a reply and a resolve sent on devbox land at Home", async () => {
    const pair = await keptPair()
    const { near, token } = await atHome(pair)
    await paged(pair.home, token)
    const comment: NewComment = { about: { kind: "page", page: PLAN, on: { kind: "page" } }, body: "Which Friday?" }
    const letter: Letter = { kind: "comments", to: near, comments: [comment] }
    const sent = await rpc(pair.far(), "comments.send", pair.far().app, { letter, key: "draft-1" })
    const shown = await dataUntil(pair.far(), (data) => data.threads.length > 0)
    const thread = shown.threads[0]!.id
    const replied = await rpc(pair.far(), "comments.reply", pair.far().app, { thread, body: "The 20th." })
    const resolved = await rpc(pair.far(), "comments.resolve", pair.far().app, { thread, resolved: true })
    const atHomeThreads = (await firstData(pair.home)).data.threads
    const onDevbox = await dataUntil(pair.far(), (data) => data.threads[0]?.resolved !== null)
    const parts = [await partsOf(pair.home), await partsOf(pair.far())]
    await pair.stop()
    expect([sent.body, replied.body, resolved.body]).toEqual([{ sent: 1 }, { replied: thread }, { resolved: thread }])
    expect(atHomeThreads.map((one) => [one.tendy, one.replies.map((reply) => [reply.from, reply.body]), one.resolved?.by ?? null])).toEqual([[near, [[{ kind: "person" }, "The 20th."]], { kind: "person" }]])
    expect(onDevbox.threads).toEqual(atHomeThreads)
    expect(parts.map((held) => held.includes(partKey(["comments", near])))).toEqual([true, false])
  })

  test("with the link cut, devbox's data still shows what it last read of Home, and an answer to Home's ask waits for the link to Home, listed in devbox's data", async () => {
    const pair = await keptPair()
    const { near, token } = await atHome(pair)
    await paged(pair.home, token)
    const ask = await raised(pair.home, token)
    const before = await dataUntil(pair.far(), (data) => data.asks.length > 0 && data.pages.length > 0)
    await pair.home.stop()
    const cut = (await firstData(pair.far())).data
    const answer = await rpc(pair.far(), "asks.answer", pair.far().app, { ask, version: 1, replies: [{ kind: "picked", labels: ["No"] }] })
    const waiting = (await firstData(pair.far())).data.waiting
    await pair.stopFar()
    expect([cut.asks, cut.drawn, cut.pages, boardOn(cut, near)]).toEqual([before.asks, before.drawn, before.pages, boardOn(before, near)])
    expect([answer.status, waiting.map((one) => [one.procedure, one.about, one.machine])]).toEqual([202, [["asks.answer", { kind: "kept", what: "ask", id: ask }, "local"]]])
  })

  test("through Home's socket a Tendy on devbox shows its board, page, region and ask as devbox lists them, each once, and Home's document holds no part for them", async () => {
    const pair = await keptPair()
    const { far, token } = await farBuilder(pair, "yolo")
    await paged(pair.far(), token)
    const ask = await raised(pair.far(), token)
    await tool(pair.far(), token, "reach.propose", {})
    const data = await dataUntil(pair.home, (seen) => seen.asks.length > 0 && seen.pages.length > 0 && (boardOn(seen, far)?.proposals.length ?? 0) > 0)
    const parts = [await partsOf(pair.home), await partsOf(pair.far())]
    await pair.stop()
    expect([data.tendies.filter((one) => one.id === far).length, boardOn(data, far)?.proposals.length]).toEqual([1, 1])
    expect([data.pages.map((one) => one.tendy), data.drawn.map((one) => one.by), data.asks.map((one) => [String(one.id), one.from])]).toEqual([[far], [far], [[ask, far]]])
    expect(parts.map((held) => [partKey(["boards", far]), partKey(["draws", far])].map((key) => held.includes(key)))).toEqual([[false, false], [true, true]])
  })

  const VAULT_TOOL = `import { defineToolkit, done } from "tend"

export default defineToolkit({
  id: "vault",
  name: "Vault",
  settings: [],
  secrets: [{ id: "vault.key", label: "Vault key" }],
  tools: { peek: { says: "Says whether the vault's key is given.", input: {}, onlyReads: true, call: async () => done("peeked", null) } },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})
`

  const rootCode = async (): Promise<string> => {
    const code = await keptCode()
    await writeFile(`${code}/toolkits/vault.ts`, VAULT_TOOL)
    const gardener = await readFile(`${code}/roles/gardener.ts`, "utf8")
    await writeFile(`${code}/roles/gardener.ts`, gardener.replace(`"pantry.take"]`, `"pantry.take", "messages.ask", "board.page", "vault.peek"]`))
    return code
  }

  const rootPair = async (): Promise<Severable> => linkedPairOn(await rootCode(), BUILT, FAKE_REPO, "yolo", "dialing")

  const rootSpoken = async (pair: Pair, root: TendyId): Promise<string> => {
    await listedOn(pair.far(), root)
    const before = pair.home.program.launches().length
    const said = await rpc(pair.far(), "tendies.say", pair.far().app, { tendy: root, words: "hello Home, from devbox", id: sayOf("hello Home, from devbox"), goes: "now", files: [] })
    expect(kindOfBody(said.body)).toBe("done")
    await until(async () => pair.home.program.launches().length, (seen) => seen > before)
    return tendyToken(pair.home, before)
  }

  const sorted = (rows: readonly string[]): readonly string[] => [...rows].sort()

  const treeOf = (data: Data) => ({
    tendies: sorted(data.tendies.map((one) => JSON.stringify([one.id, one.parent, one.machine, one.name, one.role]))),
    asks: sorted(data.asks.map((one) => `${one.id} ${one.from}`)),
    drawn: sorted(data.drawn.map((one) => `${one.by} ${one.region}`)),
    pages: sorted(data.pages.map((one) => `${one.tendy} ${one.page} ${one.revision}`)),
    threads: sorted(data.threads.map((one) => `${one.id} ${one.tendy}`)),
  })

  const parentsHeld = (data: Data): boolean => data.tendies.every((one) => one.parent === null || data.tendies.some((held) => held.id === one.parent))

  test("after the listings settle, both sockets hand the app the same tree: the same Tendies with the same parent, machine, name and role, the same asks, drawn regions, pages and threads; one Tendy has no parent and every parent named is held, on both; Home's Tendy is refused a page until a canvas region is proposed on its board", async () => {
    const pair = await rootPair()
    const root = await homeOf(pair.home)
    const rootToken = await rootSpoken(pair, root)
    const near = await startOn(pair.home, root, "local", "yolo")
    const far = await startOn(pair.home, root, "devbox", "yolo")
    const nearToken = tendyToken(pair.home, pair.home.program.launches().length - 1)
    await paged(pair.home, nearToken)
    await raised(pair.home, nearToken)
    await paged(pair.far(), tendyToken(pair.far(), 0))
    await raised(pair.home, rootToken)
    const rootPaged = await paged(pair.home, rootToken)
    const comment: NewComment = { about: { kind: "page", page: PLAN, on: { kind: "page" } }, body: "Which Friday?" }
    await rpc(pair.home, "comments.send", pair.home.app, { letter: { kind: "comments", to: near, comments: [comment] }, key: "draft-1" })
    const settled = (both: readonly Data[]): boolean => JSON.stringify(treeOf(both[0]!)) === JSON.stringify(treeOf(both[1]!)) && both[0]!.tendies.length === 3 && both[0]!.asks.length === 2 && both[0]!.pages.length === 2 && both[0]!.threads.length === 1
    const both = await leapedUntil(pair.clock, async () => [(await firstData(pair.home)).data, (await firstData(pair.far())).data] as const, settled)
    const rootName = await nameOn(pair.home, root)
    await pair.stop()
    const [atHome, onDevbox] = both
    expect(rootPaged).toEqual(refused("invalid", `${rootName}'s board has no region for ${rootName} to fill, so "canvas" cannot be filled: a list, a table or a note for the work at hand is shown with board.note; a place for pages that should last beyond this piece of work is proposed with board.add (component canvas, source garden.canvas)`))
    expect(treeOf(onDevbox)).toEqual(treeOf(atHome))
    expect(atHome.tendies.map((one) => one.id).sort()).toEqual([root, near, far].sort())
    expect([atHome, onDevbox].map((data) => [data.tendies.filter((one) => one.parent === null).map((one) => one.id), parentsHeld(data)])).toEqual([[[root], true], [[root], true]])
    expect(pair.reports).toEqual([])
  })

  test("Home's Tendy's name names one Tendy on both daemons: mail to it by that name from a Tendy on devbox reaches Home's root", async () => {
    const pair = await rootPair()
    const root = await homeOf(pair.home)
    const far = await startOn(pair.home, root, "devbox", "yolo")
    await listedOn(pair.far(), far)
    const farName = await nameOn(pair.home, far)
    const rootName = await nameOn(pair.home, root)
    const mailed = (await rpc(pair.far(), "tools.call", tendyToken(pair.far(), 0), { call: "crew.mail", input: { to: rootName, body: "the devbox shelf is stocked" } })).body
    const delivered = await leapedUntil(pair.clock, async () => pair.home.program.deliveries().map((one) => one.text), (texts) => texts.length > 0)
    const named = [(await linesOf(pair.home)).filter((one) => one.name === rootName).length, (await linesOf(pair.far())).filter((one) => one.name === rootName).length]
    await pair.stop()
    expect([mailed, named]).toEqual([{ kind: "done", done: { mailed: root } }, [1, 1]])
    expect(delivered).toEqual([`Mail from ${farName}, a Tendy you started; if you will not do what it asks, tell ${farName} so with \`messages.mail\`:\n\nthe devbox shelf is stocked`])
  })

  test("from devbox's socket in the person's hand, words said to the root arrive, an ask the root raised is answered and the pick kept as a line said to the root, and a proposal on Home's board lands on the root's board", async () => {
    const pair = await rootPair()
    const root = await homeOf(pair.home)
    const rootToken = await rootSpoken(pair, root)
    const ask = await raised(pair.home, rootToken)
    await dataUntil(pair.far(), (data) => data.asks.some((one) => one.id === ask))
    const answered = await rpc(pair.far(), "asks.answer", pair.far().app, { ask, version: 1, replies: [{ kind: "picked", labels: ["No"] }] })
    const proposed = await rpc(pair.far(), "boards.propose", pair.far().app, { board: { kind: "home" }, edit: { kind: "remove", region: "asks" } })
    const rows = await until(() => rowsOf(pair.home, root), (seen) => seen.some((row) => row.kind === "mail"))
    const shown = await dataUntil(pair.far(), (data) => (boardOn(data, root)?.proposals.length ?? 0) > 0)
    const atHome = (await firstData(pair.home)).data
    await pair.stop()
    expect([answered.status, (proposed.body as { readonly kind: string }).kind]).toEqual([200, "proposed"])
    expect(rows.filter((row) => row.kind === "person").map((row) => (row as { readonly words: string }).words)).toEqual(["hello Home, from devbox", "No"])
    expect([boardOn(atHome, root)?.proposals.length, boardOn(shown, root)]).toEqual([1, boardOn(atHome, root)])
    expect(pair.reports).toEqual([])
  })

  test("with the link down, words to the root, an answer to its ask and a proposal on Home's board, made on devbox's socket, wait and are each applied once when the link is back", async () => {
    const pair = await rootPair()
    const root = await homeOf(pair.home)
    const rootToken = await rootSpoken(pair, root)
    const ask = await raised(pair.home, rootToken)
    await dataUntil(pair.far(), (data) => data.asks.some((one) => one.id === ask))
    await cutOff(pair)
    await until(() => firstData(pair.far()), () => true)
    const answers = [
      await rpc(pair.far(), "tendies.say", pair.far().app, { tendy: root, words: "while the link was down", id: sayOf("while the link was down"), goes: "now", files: [] }),
      await rpc(pair.far(), "asks.answer", pair.far().app, { ask, version: 1, replies: [{ kind: "picked", labels: ["No"] }] }),
      await rpc(pair.far(), "boards.propose", pair.far().app, { board: { kind: "home" }, edit: { kind: "remove", region: "asks" } }),
    ]
    const listed = (await firstData(pair.far())).data.waiting.map((one) => [one.procedure, one.about])
    pair.mend()
    const emptied = await leapedUntil(pair.clock, async () => (await firstData(pair.far())).data.waiting, (waiting) => waiting.length === 0)
    const rows = await leapedUntil(pair.clock, () => rowsOf(pair.home, root), (seen) => seen.filter((row) => row.kind === "mail").length > 0 && seen.some((row) => row.kind === "person" && (row as { readonly words: string }).words === "while the link was down"))
    const atHome = await leapedUntil(pair.clock, async () => (await firstData(pair.home)).data, (data) => (boardOn(data, root)?.proposals.length ?? 0) > 0)
    await pair.stop()
    expect(answers.map((one) => one.status)).toEqual([202, 202, 202])
    expect(listed).toEqual([["tendies.say", { kind: "tendy", tendy: root }], ["asks.answer", { kind: "kept", what: "ask", id: ask }], ["boards.propose", { kind: "tendy", tendy: root }]])
    expect(emptied).toEqual([])
    expect([rows.filter((row) => row.kind === "person" && (row as { readonly words: string }).words === "while the link was down").length, rows.filter((row) => row.kind === "mail").length, boardOn(atHome, root)?.proposals.length, atHome.asks]).toEqual([1, 1, 1, []])
  })

  test("settings.list on devbox's socket shows the root's values as Home lists them and this machine's secrets, given here or not, with no secret's value; neither lists machines.linked, which each machine lists as its own", async () => {
    const pair = await rootPair()
    const root = await homeOf(pair.home)
    const given = await rpc(pair.far(), "settings.secret", pair.far().app, { id: "vault.key", value: "s3cret-on-devbox" })
    const onDevbox = await leapedUntil(pair.clock, async () => await rpcAnswer(pair.far(), "settings.list", pair.far().app, {}), (seen) => seen.some((one) => one.setting.id === "gate.safety"))
    const atHome = await rpcAnswer(pair.home, "settings.list", pair.home.app, {})
    await pair.stop()
    const shown = (listed: readonly ListedSetting[]) => listed.map((one) => [one.setting.id, one.setting.value, one.from])
    expect(kindOfBody(given.body)).toBe("done")
    expect(shown(onDevbox).find(([id]) => id === "gate.safety")).toEqual(["gate.safety", "yolo", { kind: "chosen", at: root }])
    expect([shown(onDevbox).find(([id]) => id === "vault.key"), shown(atHome).find(([id]) => id === "vault.key")]).toEqual([["vault.key", null, { kind: "chosen", at: root }], ["vault.key", null, { kind: "default" }]])
    expect([onDevbox.some((one) => one.setting.id === "machines.linked"), atHome.some((one) => one.setting.id === "machines.linked")]).toEqual([false, false])
    expect(JSON.stringify(onDevbox)).not.toContain("s3cret-on-devbox")
    expect(shown(onDevbox).filter(([id]) => id !== "vault.key")).toEqual(shown(atHome).filter(([id]) => id !== "vault.key"))
  })

  test("a linked daemon that has not heard from Home holds no Tendy in its data, refuses Home's board in words, and reports nothing", async () => {
    const under = await scratch()
    const reports: string[] = []
    const alone = await daemonOf(await composedWith(await rootCode(), BUILT, FAKE_REPO, linkedAs(mintLinkCredential(realWorld()), () => {}), under, reports, realWorld().clock), under)
    const data = (await firstData(alone)).data
    const locked = await rpc(alone, "boards.lock", alone.app, { board: { kind: "home" } })
    const listed = await rpc(alone, "settings.list", alone.app, {})
    await alone.stop()
    expect([data.tendies, data.asks, data.drawn, data.pages, data.threads]).toEqual([[], [], [], [], []])
    expect([locked.status, locked.body]).toEqual([404, { error: { kind: "unknown", why: "boards.lock is about Home's board, and no Home is known to this daemon yet: start Home, or ask again once the machine it runs on has listed it" } }])
    expect([listed.body, reports]).toEqual([[], []])
  })

  test("a linked daemon loads what Home handed to the place --own names and says it was handed, under the path named at Home; with nothing handed there it runs Tend's own code alone and says so; code.own is not among its settings, and a write of it is refused", async () => {
    const under = await scratch()
    const yours = await scratch()
    const nothing = await scratch()
    await mkdir(`${yours}/Hx7Qa2Lm9P/roles`, { recursive: true })
    await writeFile(`${yours}/handed`, `Hx7Qa2Lm9P\n${"a".repeat(64)}\n/named at home\n`)
    await writeFile(`${yours}/Hx7Qa2Lm9P/roles/lighter.ts`, `import { defineRole } from ${JSON.stringify(resolve(ROOT, "packages/tend/src/index.ts"))}\nexport default defineRole({ id: "lighter", tools: [], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })\n`)
    const seenOn = async (own: string | null) => {
      const daemon = await socketOf(await composedAs({ kind: "linked", machine: DEVBOX, credential: mintLinkCredential(realWorld()), askToStop: () => {}, own }, under, []), under)
      const written = await rpc(daemon, "settings.writeHere", daemon.app, { id: "code.own", path: [], value: yours })
      const listed = listedOf((await rpc(daemon, "settings.listHere", daemon.app, {})).body).map(([id]) => id)
      const words = await rpc(daemon, "roles.words", daemon.app, { role: "lighter" })
      const folder = await until(async () => await rpcAnswer(daemon, "code.yours", daemon.app, { machine: DEVBOX }), (seen) => seen.kind !== "loading")
      await daemon.stop()
      return { written: written.body, listed: listed.includes("code.own"), lighter: words.status, folder }
    }
    const refusal = { kind: "refused", refusal: { kind: { kind: "invalid" }, why: "your folder is named on the machine you sit at, and handed to devbox" } }
    const alone = { written: refusal, listed: false, lighter: 404, folder: { kind: "unnamed", from: "handed" } }
    expect([await seenOn(null), await seenOn(nothing), await seenOn(`${nothing}/not-there`), await seenOn(yours)]).toEqual([alone, alone, alone, { written: refusal, listed: false, lighter: 200, folder: { kind: "current", plugins: [], from: "handed", notes: [], refused: [], folder: "/named at home", roles: ["lighter"], toolkits: [] } }] as never)
  })

  const devboxPair = async (): Promise<Severable> => linkedPairOn(await rootCode(), BUILT, FAKE_REPO, "yolo", "devbox")

  const ONE_ROOT = "Home already runs on devbox. To have it run on another machine, press Move Home here on that machine's row in Settings, under Machines."

  test("a fresh dialing daemon is rootless: its data holds no Tendy and it lists no Home settings; machines.linked is this machine's own, written and listed with no root known; opened again on that state it hosts none", async () => {
    const under = await scratch()
    const fresh = await socketOf(await composedAs(UNTOLD, under, []), under)
    const { data } = await firstData(fresh)
    const homeSettings = (await rpc(fresh, "settings.list", fresh.app, {})).body
    const written = await rpc(fresh, "settings.writeHere", fresh.app, { id: "machines.linked", path: [], value: {} })
    const inHome = await rpc(fresh, "settings.write", fresh.app, { tendy: "t-nobody", id: "machines.linked", path: [], value: {} })
    const here = listedOf((await rpc(fresh, "settings.listHere", fresh.app, {})).body)
    await fresh.stop()
    const again = await socketOf(await composedAs(UNTOLD, under, []), under)
    const after = await linesOf(again)
    await again.stop()
    expect([data.tendies, data.machines, homeSettings, kindOfBody(written.body), kindOfBody(inHome.body), here, after]).toEqual([[], [{ kind: "here", machine: "local" }], [], "done", "refused unknown", [["machines.linked", {}, true], ["appearance", "system", false], ["mcpProxy.servers", [], false], ["code.own", "", false], ["phone.on", "off", false], ["phone.relay", "", false], ["overlay.on", "off", false], ["overlay.keys", "Control+Option+Space", false]], []])
  })

  test("Home started on devbox from the dialing daemon's socket runs there, and the dialing daemon's data shows the tree; asked again on either socket for either machine it is refused naming devbox", async () => {
    const pair = await devboxPair()
    const root = await homeOf(pair.home)
    const { data } = await firstData(pair.home)
    const asked: readonly (readonly [Daemon, string])[] = [[pair.home, "local"], [pair.home, "devbox"], [pair.far(), "devbox"], [pair.far(), "local"]]
    const again = await Promise.all(asked.map(([daemon, machine]) => rpc(daemon, "tendies.startHome", daemon.app, { machine })))
    const kept = [await partsOf(pair.home), await partsOf(pair.far())].map((parts) => parts.includes(partKey(["roster", "tendies", root])))
    const nowhere = await rpc(pair.home, "tendies.startHome", pair.home.app, { machine: "elsewhere" })
    await pair.stop()
    expect([data.tendies.map((one) => [one.id, one.parent, one.machine]), kept]).toEqual([[[root, null, "devbox"]], [false, true]])
    expect(again.map((one) => [kindOfBody(one.body), whyOfBody(one.body)])).toEqual(asked.map(() => ["refused invalid", ONE_ROOT]))
    expect(kindOfBody(nowhere.body)).toBe("refused invalid")
    expect(pair.reports).toEqual([])
  })

  test("with Home on devbox and devbox silent, the window's first reads on the dialing daemon answer at once and list Home on devbox, and a read of Home's board answers a refusal once the link gives devbox up", async () => {
    const pair = await devboxPair()
    const root = await homeOf(pair.home)
    pair.stall()
    let given = false
    const board = rpc(pair.home, "boards.page", pair.home.app, { tendy: root, page: PageId.spelled("plan") }).then((answer) => {
      given = true
      return answer
    })
    const { data } = await firstData(pair.home)
    const here = await rpc(pair.home, "settings.listHere", pair.home.app, {})
    const homeSettings = await rpc(pair.home, "settings.list", pair.home.app, {})
    const answeredBeforeLeaps = given
    await leapedUntil(pair.clock, async () => given, (seen) => seen)
    const page = await board
    pair.mend()
    await pair.stop()
    expect([data.tendies.map((one) => [one.id, one.machine]), here.status, homeSettings.status, answeredBeforeLeaps, given, page.status, page.body]).toEqual([[[root, "devbox"]], 200, 200, false, true, 503, { error: { kind: "machine", why: "the link to devbox is down, so it got no answer" } }])
  })

  test("devbox's phone is turned on and paired from the dialing daemon's socket across the link: devbox claims the route and keeps the phone, and the dialing daemon keeps no phone of its own", async () => {
    const pair = await devboxPair()
    const real = realWorld()
    const relay = startRelay({ hostname: "127.0.0.1", port: 0, clock: real.clock, random: real.random, crypto: real.crypto, publicUrl: null, report: () => {} })
    const written = [
      await rpc(pair.home, "settings.writeOn", pair.home.app, { machine: "devbox", id: "phone.relay", path: [], value: relay.url }),
      await rpc(pair.home, "settings.writeOn", pair.home.app, { machine: "devbox", id: "phone.on", path: [], value: "on" }),
    ]
    const up = await until(async () => (await rpc(pair.home, "phone.state", pair.home.app, { machine: "devbox" })).body as { on: boolean; relay: string; line: { kind: string } }, (shown) => shown.line.kind === "up")
    const started = await rpc(pair.home, "phone.pair", pair.home.app, { machine: "devbox" })
    const link = new URL((started.body as { link: string }).link)
    const client = await sealedClient(real.lines, real.crypto, `${relay.url}/r/${link.searchParams.get("route")}`, link.searchParams.get("seal")!)
    const verdict = await client.pair(link.searchParams.get("code")!, await real.crypto.mint("sign"), "the far phone", link.searchParams.get("seal")!)
    const listed = await client.request("POST", "/v1/rpc/tendies.list", {})
    const there = (await rpc(pair.home, "phone.devices", pair.home.app, { machine: "devbox" })).body as { name: string }[]
    const here = (await rpc(pair.home, "phone.state", pair.home.app, { machine: "local" })).body as { line: { kind: string }; devices: unknown[] }
    client.close()
    await pair.stop()
    await relay.stop()
    expect([written.map((one) => kindOfBody(one.body)), up.on, up.relay, verdict.kind, listed.status, there.map((one) => one.name), here.line.kind, here.devices]).toEqual([["done", "done"], true, relay.url, "admitted", 200, ["the far phone"], "off", []])
    expect(pair.reports).toEqual([])
  })

  test("with Home on devbox, Home's settings written from the dialing daemon's socket are kept on devbox and read up the chain by a garden on the dialing machine; a secret is never written across and given on one machine is not given on the other", async () => {
    const pair = await devboxPair()
    const root = await homeOf(pair.home)
    const near = await startOn(pair.home, root, "local", "yolo")
    const written = await rpc(pair.home, "settings.write", pair.home.app, { tendy: root, id: "automations", path: [], value: "on" })
    const read = await leapedUntil(pair.clock, async () => listedOf((await rpc(pair.home, "tendies.settings", pair.home.app, { tendy: near })).body).find(([id]) => id === "automations"), (seen) => seen?.[1] === "on")
    const across = await rpc(pair.home, "settings.write", pair.home.app, { tendy: root, id: "vault.key", path: [], value: "s3cret-across" })
    const given = await rpc(pair.home, "settings.secret", pair.home.app, { id: "vault.key", value: "s3cret-at-local" })
    const vault = async (daemon: Daemon) => (await rpcAnswer(daemon, "settings.list", daemon.app, {})).find((one) => one.setting.id === "vault.key")?.from
    const shown = [await vault(pair.home), await vault(pair.far())]
    const kept = [await partsOf(pair.home), await partsOf(pair.far())].map((parts) => parts.includes(partKey(["settings", "home"])))
    const stateFiles = await readdir(join(pair.far().under, "state"), { recursive: true, withFileTypes: true })
    const farState = (await Promise.all(stateFiles.filter((one) => one.isFile()).map((one) => readFile(join(one.parentPath, one.name), "utf8")))).join("\n")
    await pair.stop()
    expect([kindOfBody(written.body), read, kept]).toEqual(["done", ["automations", "on", false], [false, true]])
    expect([kindOfBody(across.body), whyOfBody(across.body), kindOfBody(given.body)]).toEqual(["refused invalid", "vault.key is a secret: keep it through keepSecret, never as a setting's value", "done"])
    expect(shown).toEqual([{ kind: "chosen", at: root }, { kind: "default" }])
    expect(farState).not.toContain("s3cret")
  })

  test("with Home on devbox, a Builder starts under it on each machine from the dialing socket, each takes one turn, and the dialing daemon stopped and started again shows the tree whole", async () => {
    const pair = await devboxPair()
    const root = await homeOf(pair.home)
    const near = await startOn(pair.home, root, "local", "yolo")
    const far = await startOn(pair.home, root, "devbox", "yolo")
    pair.home.program.play([{ kind: "say", text: "heard you here" }])
    pair.far().program.play([{ kind: "say", text: "heard you on devbox" }])
    const said = [await rpc(pair.home, "tendies.say", pair.home.app, { tendy: near, words: "hello here", id: sayOf("hello here"), goes: "now", files: [] }), await rpc(pair.home, "tendies.say", pair.home.app, { tendy: far, words: "hello devbox", id: sayOf("hello devbox"), goes: "now", files: [] })]
    const answered = async (tendy: TendyId) => (await until(() => rowsOf(pair.home, tendy), (seen) => seen.some((row) => row.kind === "agent"))).filter((row) => row.kind === "agent").length
    const turns = [await answered(near), await answered(far)]
    const home = await pair.restartHome()
    const whole = await leapedUntil(pair.clock, () => linesOf(home), (lines) => [root, near, far].every((id) => lines.some((one) => one.id === id)))
    const { data } = await firstData(home)
    await pair.stop()
    expect([said.map((one) => kindOfBody(one.body)), turns]).toEqual([["done", "done"], [1, 1]])
    expect(whole.map((one) => [one.id, one.parent, one.machine]).sort()).toEqual([[root, null, "devbox"], [near, root, "local"], [far, root, "devbox"]].sort())
    expect(data.tendies.map((one) => one.id).sort()).toEqual([root, near, far].sort())
  })

  test("two daemons that each keep a root each report the other's and drop it, and each shows its own root alone", async () => {
    const pair = await linkedPairOn(await rootCode(), BUILT, FAKE_REPO, "yolo", "both")
    const reported = await leapedUntil(pair.clock, async () => pair.reports.filter((one) => one.includes("which stands under nothing")), (seen) => seen.length >= 2)
    const roots = [(await linesOf(pair.home)).filter((one) => one.parent === null).map((one) => one.machine), (await linesOf(pair.far())).filter((one) => one.parent === null).map((one) => one.machine)]
    await pair.stop()
    expect(roots).toEqual([["local"], ["devbox"]])
    expect(reported.map((one) => one.split(" listed ")[0]).sort()).toEqual(["devbox", "local"])
  })

  const movedTo = async (daemon: Daemon, machine: string): Promise<Answer> => decoded(answerCodec, (await rpc(daemon, "tendies.moveHome", daemon.app, { machine })).body)

  const homePartsOf = (parts: readonly string[], root: TendyId, ask: string): readonly string[] => parts.filter((part) => (part.split("/").includes(root) && !part.startsWith("moved/")) || part === "settings/home" || part === `asks/${ask}`).sort()

  const homeSettingsOf = async (daemon: Daemon): Promise<readonly (readonly [string, Json])[]> => (await rpcAnswer(daemon, "settings.list", daemon.app, {})).filter((one) => one.chosen).map((one) => [one.setting.id, one.setting.value] as const)

  const rootsOn = async (daemon: Daemon): Promise<readonly (readonly [TendyId, string])[]> => (await linesOf(daemon)).filter((one) => one.parent === null).map((one) => [one.id, one.machine] as const)

  const homeIdle = (daemon: Daemon, root: TendyId): Promise<readonly TendyLine[]> => until(() => linesOf(daemon), (lines) => ["idle", "waitingOnYou"].includes(lines.find((one) => one.id === root)?.state.kind ?? ""))

  const personWords = (rows: readonly TranscriptRow[]): readonly string[] => rows.flatMap((row) => (row.kind === "person" ? [row.words] : []))

  test("Home, with a garden on each machine, moves to devbox by the person's press and back: the same id with its settings whole, its board, its ask and its conversation's text arrive and leave the first machine, the gardens stay where they run under Home, each daemon lists one Home, and a word said to Home reaches it on devbox with the history", async () => {
    const pair = await rootPair()
    const root = await homeOf(pair.home)
    const rootToken = await rootSpoken(pair, root)
    const near = await startOn(pair.home, root, "local", "yolo")
    const far = await startOn(pair.home, root, "devbox", "yolo")
    await rpc(pair.home, "boards.propose", pair.home.app, { board: { kind: "home" }, edit: { kind: "remove", region: "asks" } })
    const ask = await raised(pair.home, rootToken)
    await rpc(pair.home, "settings.write", pair.home.app, { tendy: root, id: "automations", path: [], value: "on" })
    await homeIdle(pair.home, root)
    const before = { parts: homePartsOf(await partsOf(pair.home), root, ask), settings: await homeSettingsOf(pair.home), board: boardOn((await firstData(pair.home)).data, root), words: personWords(await rowsOf(pair.home, root)) }
    const answer = await movedTo(pair.home, "devbox")
    const roots = await leapedUntil(pair.clock, async () => [await rootsOn(pair.home), await rootsOn(pair.far())], (seen) => seen.every((one) => one.length === 1 && one[0]![1] === "devbox"))
    const onDevbox = await dataUntil(pair.far(), (data) => data.asks.some((one) => one.id === ask))
    const there = { parts: homePartsOf(await partsOf(pair.far()), root, ask), settings: await homeSettingsOf(pair.far()), board: boardOn(onDevbox, root), words: personWords(await rowsOf(pair.far(), root)) }
    const left = { parts: homePartsOf(await partsOf(pair.home), root, ask), conversation: existsSync(join(pair.home.under, "conversations", root)) }
    const nearReads = await leapedUntil(pair.clock, async () => listedOf((await rpc(pair.home, "tendies.settings", pair.home.app, { tendy: near })).body).find(([id]) => id === "automations"), (seen) => seen?.[1] === "on")
    const tree = (await linesOf(pair.home)).filter((one) => one.id !== root).map((one) => [one.id, one.parent, one.machine]).sort()
    const launched = pair.far().program.launches().length
    const said = await rpc(pair.home, "tendies.say", pair.home.app, { tendy: root, words: "hello Home, now on devbox", id: sayOf("hello Home, now on devbox"), goes: "now", files: [] })
    await until(async () => pair.far().program.deliveries().map((one) => one.text).join("\n"), (texts) => texts.includes("hello Home, now on devbox"))
    const heard = pair.far().program.deliveries().map((one) => one.text).join("\n")
    await homeIdle(pair.far(), root)
    const back = await movedTo(pair.home, "local")
    const rootsBack = await leapedUntil(pair.clock, async () => [await rootsOn(pair.home), await rootsOn(pair.far())], (seen) => seen.every((one) => one.length === 1 && one[0]![1] === "local"))
    const home = { parts: homePartsOf(await partsOf(pair.home), root, ask), settings: await homeSettingsOf(pair.home), farParts: homePartsOf(await partsOf(pair.far()), root, ask), words: personWords(await rowsOf(pair.home, root)) }
    await pair.stop()
    expect([answer.kind, roots]).toEqual(["done", [[[root, "devbox"]], [[root, "devbox"]]]])
    expect(there).toEqual({ ...before, parts: before.parts })
    expect(left).toEqual({ parts: [], conversation: false })
    expect([nearReads, tree]).toEqual([["automations", "on", false], [[near, root, "local"], [far, root, "devbox"]].sort()])
    expect([kindOfBody(said.body), pair.far().program.launches().length > launched, heard.includes("hello Home, from devbox"), heard.includes("This conversation moved here from another machine")]).toEqual(["done", true, true, true])
    expect([back.kind, rootsBack]).toEqual(["done", [[[root, "local"]], [[root, "local"]]]])
    expect(home).toEqual({ parts: before.parts, settings: before.settings, farParts: [], words: [...before.words, "hello Home, now on devbox"] })
    expect(pair.reports).toEqual([])
  })

  test("once Home has moved to devbox, the first machine's data says where it went, and opened again with devbox cut off it still says so", async () => {
    const pair = await rootPair()
    const root = await homeOf(pair.home)
    await homeIdle(pair.home, root)
    const answer = await movedTo(pair.home, "devbox")
    await leapedUntil(pair.clock, async () => [await rootsOn(pair.home), await rootsOn(pair.far())], (seen) => seen.every((one) => one.length === 1 && one[0]![1] === "devbox"))
    const away = (await firstData(pair.home)).data.homesAway
    await pair.cut()
    const home = await pair.restartHome()
    const { data } = await firstData(home)
    await home.stop()
    await pair.stopFar()
    const gone = [{ home: root, to: { kind: "machine", machine: "devbox" } }]
    expect([answer.kind, away, data.homesAway]).toEqual(["done", gone, gone] as never)
  })

  test("once Home is started on devbox from the first machine, the first machine's data says where it runs, and opened again with devbox cut off it still says so", async () => {
    const pair = await devboxPair()
    const root = await homeOf(pair.home)
    const placed = (await firstData(pair.home)).data.homesAway
    await pair.cut()
    const home = await pair.restartHome()
    const { data } = await firstData(home)
    await home.stop()
    await pair.stopFar()
    const there = [{ home: root, to: { kind: "machine", machine: "devbox" } }]
    expect([placed, data.homesAway]).toEqual([there, there] as never)
  })

  const refusalOfBody = (body: Json): readonly [string, string] => {
    const answer = decoded(answerCodec, body)
    return answer.kind === "refused" ? [answer.refusal.kind.kind, answer.refusal.why] : [answer.kind, ""]
  }

  test("a move of Home is refused in whole words, and Home stays where it runs: while Home is in a turn, in a Tendy's hand, from a machine the person does not sit at, to a machine Tend does not link or that does not answer, and to the machine Home already runs on", async () => {
    const pair = await rootPair()
    const root = await homeOf(pair.home)
    const rootToken = await rootSpoken(pair, root)
    await homeIdle(pair.home, root)
    pair.home.program.play([{ kind: "say", text: "on it" }, { kind: "pause" }])
    await rpc(pair.home, "tendies.say", pair.home.app, { tendy: root, words: "take your time", id: sayOf("take your time"), goes: "now", files: [] })
    await until(() => linesOf(pair.home), (lines) => lines.find((one) => one.id === root)?.state.kind === "working")
    const inTurn = refusalOfBody((await rpc(pair.home, "tendies.moveHome", pair.home.app, { machine: "devbox" })).body)
    pair.home.program.carryOn()
    await homeIdle(pair.home, root)
    const byTendy = await rpc(pair.home, "tendies.moveHome", rootToken, { machine: "devbox" })
    const fromDevbox = refusalOfBody((await rpc(pair.far(), "tendies.moveHome", pair.far().app, { machine: "devbox" })).body)
    const unlinked = refusalOfBody((await rpc(pair.home, "tendies.moveHome", pair.home.app, { machine: "elsewhere" })).body)
    const there = refusalOfBody((await rpc(pair.home, "tendies.moveHome", pair.home.app, { machine: "local" })).body)
    await cutOff(pair)
    const silent = refusalOfBody((await rpc(pair.home, "tendies.moveHome", pair.home.app, { machine: "devbox" })).body)
    const roots = await rootsOn(pair.home)
    const parts = await partsOf(pair.home)
    await pair.stop()
    expect(inTurn).toEqual(["invalid", "Home is in a turn, so it was not moved: wait for the turn to end, or stop it, then move Home."])
    expect([byTendy.status, errorOf(byTendy.body).why]).toEqual([401, "tendies.moveHome is the app's to call, with its own credential"])
    expect(fromDevbox).toEqual(["machine", "the machine you sit at refused it: devbox sent a move of Home in the person's hand, and a move is the person's only when the machine they sit at relays it from their window: nothing was moved"])
    expect(unlinked).toEqual(["unknown", "Home stays where it runs: Tend links no machine elsewhere."])
    expect(there).toEqual(["invalid", "Home already runs on the machine you sit at, so there is nothing to move."])
    expect(silent).toEqual(["unreachable", "Home stays where it runs: devbox does not answer, so move Home once it is connected again."])
    expect([roots, parts.includes(`roster/tendies/${root}`), parts.includes("roster/handing")]).toEqual([[[root, "local"]], true, false])
  })

  const partValue = async (daemon: Daemon, key: string): Promise<Json> => {
    const parts = await stateIndexOf(daemon)
    return JSON.parse(await readFile(join(daemon.under, `state/parts/${parts[key]}.json`), "utf8")) as Json
  }

  test("a Home sent over the link that names a file outside its conversation, or a part that is not Home's, is refused before anything is written, and the machine takes no Home", async () => {
    const pair = await linkedPair("yolo")
    const root = await homeOf(pair.home)
    const record = await partValue(pair.home, `roster/tendies/${root}`)
    await pair.home.stop()
    const daemon = pair.far()
    const life = new AbortController()
    const near = listingNear(socketPipe(installUnder(daemon.under).linkSocket), pair.credential(), life.signal)
    const sent = (parts: Json, files: Json): Json => ({ record, from: "local", generation: 1, parts, files, secrets: [] })
    const climbing = await near.request("r-1", { kind: "tend" }, FAR_HOME, sent([], [{ path: "../../climbed.txt", bytes: btoa("out") }]), null)
    const foreign = await near.request("r-2", { kind: "tend" }, FAR_HOME, sent([{ key: "settings/machine", value: { "machines.linked": {} } }], []), null)
    const roots = await rootsOn(daemon)
    life.abort()
    await pair.stopFar()
    expect([climbing, foreign]).toEqual([
      { kind: "answered", value: { kind: "refused", about: { home: root, said: { kind: "none", seen: 0 } }, why: "unread" } },
      { kind: "answered", value: { kind: "refused", about: { home: root, said: { kind: "none", seen: 0 } }, why: "unread" } },
    ])
    expect([roots, existsSync(join(daemon.under, "climbed.txt")), existsSync(join(daemon.under, "conversations", root))]).toEqual([[[root, "local"]], false, false])
  })

  test("a call-back about Home that names a machine other than the one the link is with is refused, and one that names it is answered", async () => {
    const pair = await linkedPair("yolo")
    const root = await homeOf(pair.home)
    await pair.home.stop()
    const daemon = pair.far()
    const life = new AbortController()
    const near = listingNear(socketPipe(installUnder(daemon.under).linkSocket), pair.credential(), life.signal)
    const hello = (from: string): Json => ({ from, message: { kind: "hello", home: root, said: { kind: "holds", generation: 0 } } })
    const named = await near.request("r-1", { kind: "tend" }, FAR_HOME_BACK, hello("pod"), null)
    const own = await near.request("r-2", { kind: "tend" }, FAR_HOME_BACK, hello("local"), null)
    life.abort()
    await pair.stopFar()
    expect([named.kind, own]).toEqual(["fault", { kind: "answered", value: { home: root, said: { kind: "none", seen: 0 } } }])
  })

  const holdsHome = async (daemon: Daemon, root: TendyId): Promise<readonly boolean[]> => {
    const parts = await partsOf(daemon)
    const kept = parts.includes("roster/home") ? await partValue(daemon, "roster/home") : null
    const mine = isRecord(kept) && Array.isArray(kept.homes) ? kept.homes.find((one) => isRecord(one) && one.home === root) : null
    return [parts.includes(`roster/tendies/${root}`), isRecord(mine) && isRecord(mine.mark) && mine.mark.kind === "moving"]
  }

  const homeOnly = (pair: Severable, home: Daemon, machine: string): Promise<readonly (readonly (readonly [TendyId, string])[])[]> =>
    leapedUntil(pair.clock, async () => [await rootsOn(home), await rootsOn(pair.far())], (seen) => seen.every((one) => one.length === 1 && one[0]![1] === machine))

  const STOPPED_BEFORE_SENDING = "the daemon stopped before it sent Home"

  const farAgain = async (pair: Severable, was: Daemon): Promise<Daemon> => {
    const far = await until(async () => pair.far(), (seen) => seen !== was)
    await until(() => linesOf(far).catch(() => null), (lines) => lines !== null)
    return far
  }

  const readsFailing = (failing: () => boolean) => (world: World, machine: ThisMachine): World => {
    if (machine.kind !== "dialing") return world
    const read = async (path: string): Promise<Uint8Array> => {
      if (failing() && path.includes("/conversations/")) throw new Error(STOPPED_BEFORE_SENDING)
      return world.files.read(path)
    }
    return { ...world, files: { ...world.files, read } }
  }

  test("the machine Home runs on stops after it marked Home as moving and before it sent it: started again it sends Home on, devbox takes it, and Home runs on devbox alone with its settings and its conversation's text; pressed again, the move is refused as already done", async () => {
    let failing = false
    shaping.world = readsFailing(() => failing)
    try {
      const pair = await rootPair()
      const root = await homeOf(pair.home)
      await rootSpoken(pair, root)
      await homeIdle(pair.home, root)
      const settings = await homeSettingsOf(pair.home)
      const words = personWords(await rowsOf(pair.home, root))
      failing = true
      const pressed = await rpc(pair.home, "tendies.moveHome", pair.home.app, { machine: "devbox" })
      const stopped = [await holdsHome(pair.home, root), await holdsHome(pair.far(), root)]
      failing = false
      const was = pair.far()
      const home = await pair.restartHome()
      const far = await farAgain(pair, was)
      const roots = await homeOnly(pair, home, "devbox")
      const after = [await holdsHome(home, root), await holdsHome(far, root)]
      const there = { settings: await homeSettingsOf(far), words: personWords(await rowsOf(far, root)) }
      const again = refusalOfBody((await rpc(home, "tendies.moveHome", home.app, { machine: "devbox" })).body)
      await home.stop()
      await pair.stopFar()
      expect([pressed.body, stopped]).toEqual([{ kind: "queued", condition: { waitsFor: homeUnreadWords("devbox"), on: { kind: "delivery" } } }, [[true, true], [false, false]]])
      expect([roots, after]).toEqual([[[[root, "devbox"]], [[root, "devbox"]]], [[false, false], [true, false]]])
      expect(there).toEqual({ settings, words })
      expect(again).toEqual(["invalid", "Home already runs on devbox, so there is nothing to move."])
    } finally {
      shaping.world = (world) => world
    }
  })

  test("the machine Home runs on stops after devbox wrote Home and before it heard so: both hold Home's record until it is started again and asks devbox once more, devbox answers that it holds it, and only then the first machine drops its own; Home runs on devbox alone with its settings and its conversation's text", async () => {
    const pair = await rootPair()
    const root = await homeOf(pair.home)
    await rootSpoken(pair, root)
    await homeIdle(pair.home, root)
    const settings = await homeSettingsOf(pair.home)
    const words = personWords(await rowsOf(pair.home, root))
    pair.stall()
    const pressing = rpc(pair.home, "tendies.moveHome", pair.home.app, { machine: "devbox" }).catch(() => null)
    await until(async () => (await holdsHome(pair.far(), root))[0], (held) => held === true)
    const was = pair.far()
    const home = await pair.restartHome()
    await pressing
    const both = [await holdsHome(home, root), await holdsHome(was, root)]
    pair.mend()
    const far = await farAgain(pair, was)
    const roots = await homeOnly(pair, home, "devbox")
    const after = [await holdsHome(home, root), await holdsHome(far, root)]
    const there = { settings: await homeSettingsOf(far), words: personWords(await rowsOf(far, root)) }
    await home.stop()
    await pair.stopFar()
    expect(both).toEqual([[true, true], [true, false]])
    expect([roots, after]).toEqual([[[[root, "devbox"]], [[root, "devbox"]]], [[false, false], [true, false]]])
    expect(there).toEqual({ settings, words })
  })

  test("devbox stops after it wrote Home and before its answer was heard: started again it holds Home, the first machine asks once more, hears that devbox holds it, and drops its own; Home runs on devbox alone", async () => {
    const pair = await rootPair()
    const root = await homeOf(pair.home)
    await rootSpoken(pair, root)
    await homeIdle(pair.home, root)
    const words = personWords(await rowsOf(pair.home, root))
    pair.stall()
    const pressing = rpc(pair.home, "tendies.moveHome", pair.home.app, { machine: "devbox" }).catch(() => null)
    await until(async () => (await holdsHome(pair.far(), root))[0], (held) => held === true)
    const far = await pair.restartFar()
    pair.mend()
    await pressing
    const roots = await homeOnly(pair, pair.home, "devbox")
    const after = [await holdsHome(pair.home, root), await holdsHome(far, root)]
    const there = personWords(await rowsOf(far, root))
    await pair.stop()
    expect([roots, after, there]).toEqual([[[[root, "devbox"]], [[root, "devbox"]]], [[false, false], [true, false]], words])
  })

  const DISK_FULL = "the disk on devbox is full"

  const writesFailing = (failing: () => boolean) => (world: World, machine: ThisMachine): World => {
    if (machine.kind !== "linked") return world
    const writePrivate = async (path: string, bytes: Uint8Array): Promise<void> => {
      if (failing() && path.includes("/conversations/")) throw new Error(DISK_FULL)
      return world.files.writePrivate(path, bytes)
    }
    return { ...world, files: { ...world.files, writePrivate } }
  }

  const heardHere = async (daemon: Daemon, root: TendyId, words: string): Promise<boolean> => {
    const said = await rpc(daemon, "tendies.say", daemon.app, { tendy: root, words, id: sayOf(words), goes: "now", files: [] })
    if (kindOfBody(said.body) !== "done") return false
    await until(async () => daemon.program.deliveries().map((one) => one.text).join("\n"), (texts) => texts.includes(words))
    return true
  }

  test("an answer that is not taken ends the move: devbox on an older Tend that serves no move, and devbox failing to write what it was sent, each end it in whole words; Home stays on the first machine awake, no move waits, and devbox holds no Home", async () => {
    let failing = false
    shaping.world = writesFailing(() => failing)
    try {
      const pair = await rootPair()
      const root = await homeOf(pair.home)
      await rootSpoken(pair, root)
      await homeIdle(pair.home, root)
      pair.older(true)
      const older = refusalOfBody((await rpc(pair.home, "tendies.moveHome", pair.home.app, { machine: "devbox" })).body)
      pair.older(false)
      const afterOlder = [await holdsHome(pair.home, root), await holdsHome(pair.far(), root)]
      failing = true
      const unwritten = refusalOfBody((await rpc(pair.home, "tendies.moveHome", pair.home.app, { machine: "devbox" })).body)
      failing = false
      const afterUnwritten = [await holdsHome(pair.home, root), await holdsHome(pair.far(), root)]
      const awake = await heardHere(pair.home, root, "still here, Home?")
      const roots = await rootsOn(pair.home)
      await pair.stop()
      expect(older).toEqual(["invalid", "Home stays where it runs: devbox runs an older Tend that cannot take Home, so update Tend there first, then move Home again."])
      expect([unwritten, pair.reports.some((one) => one.includes(DISK_FULL))]).toEqual([["invalid", "Home stays where it runs: devbox could not take it, so nothing was moved. What it answered is in Tend's report."], true])
      expect([afterOlder, afterUnwritten]).toEqual([[[true, false], [false, false]], [[true, false], [false, false]]])
      expect([awake, roots]).toEqual([true, [[root, "local"]]])
    } finally {
      shaping.world = (world) => world
    }
  })

  const SLOW_TRY_MS = 60_000

  const readsCounted = (failing: () => boolean, tried: { reads: number }) => (world: World, machine: ThisMachine): World => {
    if (machine.kind !== "dialing") return world
    const read = async (path: string): Promise<Uint8Array> => {
      if (failing() && path.includes("/conversations/")) {
        tried.reads += 1
        throw new Error(STOPPED_BEFORE_SENDING)
      }
      return world.files.read(path)
    }
    return { ...world, files: { ...world.files, read } }
  }

  test("a move that waits is not sent again because its own store changed: it is tried again on a slow timer of the clock it is handed, and once Home can be read it moves", async () => {
    let failing = false
    const tried = { reads: 0 }
    shaping.world = readsCounted(() => failing, tried)
    try {
      const pair = await rootPair()
      const root = await homeOf(pair.home)
      await rootSpoken(pair, root)
      await homeIdle(pair.home, root)
      failing = true
      const pressed = kindOfBody((await rpc(pair.home, "tendies.moveHome", pair.home.app, { machine: "devbox" })).body)
      const once = tried.reads
      for (const relay of ["https://one.relay.test", "https://two.relay.test", "https://three.relay.test"]) await rpc(pair.home, "settings.writeHere", pair.home.app, { id: "phone.relay", path: [], value: relay })
      await linesOf(pair.home)
      const changed = tried.reads
      pair.clock.leap(SLOW_TRY_MS)
      const timed = await until(async () => tried.reads, (reads) => reads > changed)
      failing = false
      pair.clock.leap(SLOW_TRY_MS)
      const roots = await homeOnly(pair, pair.home, "devbox")
      await pair.stop()
      expect([pressed, once > 0, changed === once, timed === 2 * once]).toEqual(["queued", true, true, true])
      expect(roots).toEqual([[[root, "devbox"]], [[root, "devbox"]]])
    } finally {
      shaping.world = (world) => world
    }
  })

  const MOVING_TO_DEVBOX = "Home is already moving to devbox: wait for it to answer, or press Stop the move on its row in Settings, under Machines."

  test("a second press while a move runs or waits is refused in words naming where Home is already moving, whichever machine the press names", async () => {
    let failing = false
    shaping.world = readsFailing(() => failing)
    try {
      const stalled = await rootPair()
      const root = await homeOf(stalled.home)
      await rootSpoken(stalled, root)
      await homeIdle(stalled.home, root)
      stalled.stall()
      const pressing = rpc(stalled.home, "tendies.moveHome", stalled.home.app, { machine: "devbox" }).catch(() => null)
      await until(async () => (await holdsHome(stalled.home, root))[1], (marked) => marked === true)
      const running = await Promise.all(["devbox", "local", "elsewhere"].map(async (machine) => refusalOfBody((await rpc(stalled.home, "tendies.moveHome", stalled.home.app, { machine })).body)))
      await stalled.stop()
      await pressing
      const waiting = await rootPair()
      const waitingRoot = await homeOf(waiting.home)
      await rootSpoken(waiting, waitingRoot)
      await homeIdle(waiting.home, waitingRoot)
      failing = true
      const first = kindOfBody((await rpc(waiting.home, "tendies.moveHome", waiting.home.app, { machine: "devbox" })).body)
      const again = await Promise.all(["devbox", "local"].map(async (machine) => refusalOfBody((await rpc(waiting.home, "tendies.moveHome", waiting.home.app, { machine })).body)))
      failing = false
      await waiting.stop()
      expect(running).toEqual([["invalid", MOVING_TO_DEVBOX], ["invalid", MOVING_TO_DEVBOX], ["invalid", MOVING_TO_DEVBOX]])
      expect([first, again]).toEqual(["queued", [["invalid", MOVING_TO_DEVBOX], ["invalid", MOVING_TO_DEVBOX]]])
    } finally {
      shaping.world = (world) => world
    }
  })

  const WRITES_WAIT = "Home is moving to devbox, so nothing is written to it here until it has arrived or the move is stopped: try again then."

  const refusedWhy = (body: Json): string => {
    if (isRecord(body) && isRecord(body.refusal) && typeof body.refusal.why === "string") return body.refusal.why
    if (isRecord(body) && isRecord(body.error) && typeof body.error.why === "string") return body.error.why
    return JSON.stringify(body)
  }

  test("while Home is moving, every write to it on the machine it leaves is refused in whole words: a setting, the board, a comment, held words, a draft and a message; once the move completes, Home on devbox has exactly what it had before", async () => {
    const pair = await rootPair()
    const root = await homeOf(pair.home)
    await rootSpoken(pair, root)
    await homeIdle(pair.home, root)
    const before = { settings: await homeSettingsOf(pair.home), board: boardOn((await firstData(pair.home)).data, root), words: personWords(await rowsOf(pair.home, root)) }
    pair.stall()
    const pressing = rpc(pair.home, "tendies.moveHome", pair.home.app, { machine: "devbox" }).catch(() => null)
    await until(async () => (await holdsHome(pair.far(), root))[0], (held) => held === true)
    const letter = { kind: "comments", to: root, comments: [{ about: { kind: "page", page: "plan", on: { kind: "page" } }, body: "Which Friday?" }] }
    const writes = [
      await rpc(pair.home, "settings.write", pair.home.app, { tendy: root, id: "automations", path: [], value: "on" }),
      await rpc(pair.home, "boards.propose", pair.home.app, { board: { kind: "home" }, edit: { kind: "remove", region: "asks" } }),
      await rpc(pair.home, "comments.send", pair.home.app, { letter, key: "draft-moving" }),
      await rpc(pair.home, "tendies.say", pair.home.app, { tendy: root, words: "after the move", id: sayOf("after the move"), goes: "after", files: [] }),
      await rpc(pair.home, "tendies.keepDraft", pair.home.app, { tendy: root, draft: "half a thought" }),
      await rpc(pair.home, "tendies.say", pair.home.app, { tendy: root, words: "are you there", id: sayOf("are you there"), goes: "now", files: [] }),
    ].map((one) => refusedWhy(one.body))
    await leapedUntil(pair.clock, () => linkKind(pair.home), (kind) => kind !== "connected")
    pair.mend()
    const roots = await homeOnly(pair, pair.home, "devbox")
    await pressing
    const there = { settings: await homeSettingsOf(pair.far()), board: boardOn((await firstData(pair.far())).data, root), words: personWords(await rowsOf(pair.far(), root)) }
    const draft = (await rpc(pair.far(), "tendies.draft", pair.far().app, { tendy: root })).body
    await pair.stop()
    expect(writes).toEqual([WRITES_WAIT, WRITES_WAIT, WRITES_WAIT, WRITES_WAIT, WRITES_WAIT, WRITES_WAIT])
    expect([roots, there, draft]).toEqual([[[[root, "devbox"]], [[root, "devbox"]]], before, ""])
  })

  const stopped = async (daemon: Daemon, choice: MoveChoice): Promise<Json> => (await rpc(daemon, "tendies.stopMove", daemon.app, { choice })).body

  const readsFailingIn = async (work: (failing: (on: boolean) => void) => Promise<void>): Promise<void> => {
    let failing = false
    shaping.world = readsFailing(() => failing)
    try {
      await work((on) => {
        failing = on
      })
    } finally {
      shaping.world = (world) => world
    }
  }

  test("a waiting move that devbox never took is ended by the person's stop: Home is awake where it ran, devbox holds no Home, a second stop finds nothing to stop, and unlinking devbox while the move waited was refused", async () => {
    await readsFailingIn(async (failing) => {
      const never = await rootPair()
      const root = await homeOf(never.home)
      await rootSpoken(never, root)
      await homeIdle(never.home, root)
      failing(true)
      const waits = kindOfBody((await rpc(never.home, "tendies.moveHome", never.home.app, { machine: "devbox" })).body)
      const unlinked = refusalOfBody((await rpc(never.home, "settings.writeHere", never.home.app, { id: "machines.linked", path: [], value: {} })).body)
      const shown = JSON.stringify((await linesOf(never.home)).find((one) => one.id === root)?.state)
      const stoppedNever = await stopped(never.home, "ask")
      failing(false)
      const after = { held: [await holdsHome(never.home, root), await holdsHome(never.far(), root)], awake: await heardHere(never.home, root, "you stayed"), again: refusalOfBody(await stopped(never.home, "ask")) }
      await never.stop()
      expect([waits, unlinked, shown]).toEqual(["queued", ["invalid", "Home is moving to devbox, so it stays linked: stop the move on its row first, then unlink it."], JSON.stringify({ kind: "moving", to: "devbox" })])
      expect([stoppedNever, after]).toEqual([{ kind: "done", done: { stopped: "devbox" } }, { held: [[true, false], [false, false]], awake: true, again: ["invalid", "Home is not moving: it runs on the machine you sit at, so there is nothing to stop."] }])
    })
  })

  test("a waiting move that devbox took completes as soon as devbox is heard again, and a stop pressed then is answered by devbox, which says Home runs there: Home runs on devbox alone", async () => {
    await readsFailingIn(async (failing) => {
      const took = await rootPair()
      const root = await homeOf(took.home)
      await rootSpoken(took, root)
      await homeIdle(took.home, root)
      took.stall()
      const pressing = rpc(took.home, "tendies.moveHome", took.home.app, { machine: "devbox" }).catch(() => null)
      await until(async () => (await holdsHome(took.far(), root))[0], (held) => held === true)
      failing(true)
      await leapedUntil(took.clock, () => linkKind(took.home), (kind) => kind !== "connected")
      await pressing
      took.mend()
      await leapedUntil(took.clock, () => linkKind(took.home), (kind) => kind === "connected")
      const stoppedTook = await stopped(took.home, "ask")
      failing(false)
      const roots = await homeOnly(took, took.home, "devbox")
      await took.stop()
      expect([refusalOfBody(stoppedTook), roots]).toEqual([["invalid", "Home is not moving: it runs on devbox, so there is nothing to stop."], [[[root, "devbox"]], [[root, "devbox"]]]])
    })
  })

  const tookBeforeTheStop = async (pair: Severable, root: TendyId, failing: (on: boolean) => void): Promise<Json> => {
    pair.stall()
    const pressing = rpc(pair.home, "tendies.moveHome", pair.home.app, { machine: "devbox" }).catch(() => null)
    await until(async () => (await holdsHome(pair.far(), root))[0], (held) => held === true)
    failing(true)
    pair.holdCallBacks()
    await leapedUntil(pair.clock, () => linkKind(pair.home), (kind) => kind !== "connected")
    await pressing
    pair.mend()
    await leapedUntil(pair.clock, () => linkKind(pair.home), (kind) => kind === "connected")
    const answer = await stopped(pair.home, "ask")
    failing(false)
    pair.letCallBacksGo()
    return answer
  }

  test("from the moment Home's drop commits, before the machine you sit at has read devbox's listing again, Home is known to run on devbox and a call to Home's board is routed there", async () => {
    const pair = await rootPair()
    const root = await homeOf(pair.home)
    await rootSpoken(pair, root)
    await homeIdle(pair.home, root)
    pair.holdListingsOut()
    const moved = await leaping(pair.clock, movedTo(pair.home, "devbox"))
    const unread = pair.listingsOutHeld()
    const roots = await rootsOn(pair.home)
    const stoppedNow = refusalOfBody(await stopped(pair.home, "ask"))
    await pair.stop()
    expect([moved.kind, unread > 0, roots, stoppedNow]).toEqual(["done", true, [[root, "devbox"]], ["invalid", "Home is not moving: it runs on devbox, so there is nothing to stop."]])
  })

  test("a stop that reaches devbox before the take it stops is remembered there: the take arriving after it is refused, devbox never holds Home, and Home stays where it runs", async () => {
    const pair = await rootPair()
    const root = await homeOf(pair.home)
    await rootSpoken(pair, root)
    await homeIdle(pair.home, root)
    pair.holdTakes()
    const pressed = new AbortController()
    const pressing = realWorld().http.send({ method: "POST", url: "http://tend/v1/rpc/tendies.moveHome", socket: pair.home.socket, headers: [["authorization", `Bearer ${pair.home.app}`]], body: new TextEncoder().encode(JSON.stringify({ machine: "devbox" })) }, pressed.signal).catch(() => null)
    await until(async () => pair.takesHeld(), (held) => held === 1)
    pressed.abort()
    await pressing
    const answer = await stopped(pair.home, "ask")
    pair.letTakesGo()
    const late = await until(async () => pair.heard().filter((line) => line.includes('"why":"behind"') || line.includes('"kind":"taken"')), (lines) => lines.length === 1)
    const after = { held: [await holdsHome(pair.home, root), await holdsHome(pair.far(), root)], roots: await rootsOn(pair.far()) }
    await pair.stop()
    expect([answer, late[0]!.includes('"why":"behind"'), after]).toEqual([{ kind: "done", done: { stopped: "devbox" } }, true, { held: [[true, false], [false, false]], roots: [[root, "local"]] }])
  })

  const homeState = async (daemon: Daemon, root: TendyId): Promise<unknown> => (await linesOf(daemon)).find((one) => one.id === root)?.state ?? null

  const CHOOSES = { kind: "chooses", to: "devbox" }

  test("in the choice after devbox took Home, a Leave that devbox does not answer says so without doubting that devbox took Home, and the choice stands", async () => {
    await readsFailingIn(async (failing) => {
      const pair = await rootPair()
      const root = await homeOf(pair.home)
      await rootSpoken(pair, root)
      await homeIdle(pair.home, root)
      const took = await tookBeforeTheStop(pair, root, failing)
      pair.stall()
      await leapedUntil(pair.clock, () => linkKind(pair.home), (kind) => kind !== "connected")
      const left = refusalOfBody(await stopped(pair.home, "leave"))
      const state = await homeState(pair.home, root)
      await pair.stop()
      expect([took, left, state]).toEqual([{ kind: "done", done: { took: "devbox" } }, ["unreachable", "Home is not left on devbox yet, because devbox does not answer now: press Leave again once it is connected, or keep Home on the machine you sit at."], CHOOSES])
    })
  })

  test("in the choice after devbox took Home, a Leave pressed while an earlier Leave still waits on devbox is answered in the Leave's own words, and the choice stands", async () => {
    await readsFailingIn(async (failing) => {
      const pair = await rootPair()
      const root = await homeOf(pair.home)
      await rootSpoken(pair, root)
      await homeIdle(pair.home, root)
      const took = await tookBeforeTheStop(pair, root, failing)
      pair.holdCallBacksOut()
      const first = stopped(pair.home, "leave")
      await until(async () => pair.callBacksOutHeld(), (held) => held === 1)
      const armed = pair.clock.armedFor(ASK_DEADLINE_MS)
      const second = stopped(pair.home, "leave")
      await until(async () => pair.clock.armedFor(ASK_DEADLINE_MS), (now) => now === armed + 1)
      pair.clock.leap(ASK_DEADLINE_MS)
      const left = [refusalOfBody(await second), refusalOfBody(await first)]
      const state = await homeState(pair.home, root)
      pair.letCallBacksGo()
      await pair.stop()
      const words = ["unreachable", "Home is not left on devbox yet, because devbox does not answer now: press Leave again once it is connected, or keep Home on the machine you sit at."]
      expect([took, left, state]).toEqual([{ kind: "done", done: { took: "devbox" } }, [words, words], CHOOSES])
    })
  })

  test("in the choice after devbox took Home, a Leave whose answer is refused does not say Home is not moving: the choice stands and the words say devbox did not answer the Leave", async () => {
    await readsFailingIn(async (failing) => {
      const pair = await rootPair()
      const root = await homeOf(pair.home)
      await rootSpoken(pair, root)
      await homeIdle(pair.home, root)
      const took = await tookBeforeTheStop(pair, root, failing)
      pair.refuseCallBacksOut(true)
      const left = refusalOfBody(await stopped(pair.home, "leave"))
      pair.refuseCallBacksOut(false)
      const state = await homeState(pair.home, root)
      await pair.stop()
      expect([took, left, state]).toEqual([{ kind: "done", done: { took: "devbox" } }, ["unreachable", "Home is not left on devbox yet, because devbox does not answer now: press Leave again once it is connected, or keep Home on the machine you sit at."], CHOOSES])
    })
  })

  test("in the choice after devbox took Home, a Leave answered that devbox no longer holds it ends the choice in the same step: Home rests and takes turns on the machine you sit at, and the answer says so", async () => {
    await readsFailingIn(async (failing) => {
      const pair = await rootPair()
      const root = await homeOf(pair.home)
      await rootSpoken(pair, root)
      await homeIdle(pair.home, root)
      const took = await tookBeforeTheStop(pair, root, failing)
      const under = pair.far().under
      await pair.stopFar()
      await rm(join(under, "state"), { recursive: true })
      await pair.restartFar()
      await leapedUntil(pair.clock, () => linkKind(pair.home), (kind) => kind === "connected")
      const left = await stopped(pair.home, "leave")
      const state = await homeState(pair.home, root)
      const roots = await rootsOn(pair.home)
      await pair.stop()
      expect([took, left]).toEqual([{ kind: "done", done: { took: "devbox" } }, { kind: "done", done: { stays: "Home stays on the machine you sit at and takes turns there again: devbox no longer holds it, so there is nothing to leave there." } }])
      expect([state, roots]).toEqual([{ kind: "idle" }, [[root, "local"]]])
    })
  })

  test("a stop answered that devbox took Home waits for the person: the slow timer and the link cut and back move nothing, and after both daemons restart it still waits; Leave then ends the move with Home on devbox alone", async () => {
    await readsFailingIn(async (failing) => {
      const pair = await rootPair()
      const root = await homeOf(pair.home)
      await rootSpoken(pair, root)
      await homeIdle(pair.home, root)
      const took = await tookBeforeTheStop(pair, root, failing)
      pair.clock.leap(MOVE_AGAIN_MS)
      await leapedFor(pair.clock, 3 * LEAP_MS)
      const afterTimer = await homeState(pair.home, root)
      await pair.cut()
      pair.mend()
      await leapedUntil(pair.clock, () => linkKind(pair.home), (kind) => kind === "connected")
      await leapedFor(pair.clock, 3 * LEAP_MS)
      const afterLink = await homeState(pair.home, root)
      await pair.restartFar()
      const home = await pair.restartHome()
      await leapedUntil(pair.clock, () => linkKind(home), (kind) => kind === "connected")
      const afterRestart = await homeState(home, root)
      const left = await stopped(home, "leave")
      const roots = await homeOnly(pair, home, "devbox")
      await pair.stop()
      expect([took, afterTimer, afterLink, afterRestart]).toEqual([{ kind: "done", done: { took: "devbox" } }, CHOOSES, CHOOSES, CHOOSES])
      expect([left, roots]).toEqual([{ kind: "done", done: { moved: "devbox" } }, [[[root, "devbox"]], [[root, "devbox"]]]])
    })
  })

  test("a stop answered that devbox took Home, then Keep Home where it was: devbox drops its copy once heard, and Home runs where it was alone", async () => {
    await readsFailingIn(async (failing) => {
      const pair = await rootPair()
      const root = await homeOf(pair.home)
      await rootSpoken(pair, root)
      await homeIdle(pair.home, root)
      const took = await tookBeforeTheStop(pair, root, failing)
      const kept = await stopped(pair.home, "keep")
      const roots = await homeOnly(pair, pair.home, "local")
      const held = [await holdsHome(pair.home, root), await holdsHome(pair.far(), root)]
      await pair.stop()
      expect([took, kept, roots, held]).toEqual([{ kind: "done", done: { took: "devbox" } }, { kind: "done", done: { kept: "devbox" } }, [[[root, "local"]], [[root, "local"]]], [[true, false], [false, false]]])
    })
  })

  test("a waiting move to a devbox that does not answer: the stop says so, kept anyway Home is awake where it ran, and devbox drops its copy once it is heard, so one Home stands", async () => {
    const silent = await rootPair()
    const root = await homeOf(silent.home)
    await rootSpoken(silent, root)
    await homeIdle(silent.home, root)
    silent.stall()
    const pressing = rpc(silent.home, "tendies.moveHome", silent.home.app, { machine: "devbox" }).catch(() => null)
    await until(async () => (await holdsHome(silent.far(), root))[0], (held) => held === true)
    await leapedUntil(silent.clock, () => linkKind(silent.home), (kind) => kind !== "connected")
    await pressing
    const unanswered = refusalOfBody(await stopped(silent.home, "ask"))
    const kept = await stopped(silent.home, "keep")
    const awake = await heardHere(silent.home, root, "still with me")
    silent.mend()
    await leapedUntil(silent.clock, async () => (await holdsHome(silent.far(), root))[0], (held) => held === false)
    const roots = await leapedUntil(silent.clock, async () => [await rootsOn(silent.home), await rootsOn(silent.far())], (seen) => seen.every((one) => one.length === 1 && one[0]![1] === "local"))
    const held = [await holdsHome(silent.home, root), await holdsHome(silent.far(), root)]
    await silent.stop()
    expect(unanswered).toEqual(["unreachable", "The move still waits: devbox does not answer, so it cannot say whether it took Home."])
    expect([kept, awake, roots, held]).toEqual([{ kind: "done", done: { kept: "devbox" } }, true, [[[root, "local"]], [[root, "local"]]], [[true, false], [false, false]]])
  })

  const keptWhileTaken = async (pair: Severable, root: TendyId): Promise<Json> => {
    pair.stall()
    const pressing = rpc(pair.home, "tendies.moveHome", pair.home.app, { machine: "devbox" }).catch(() => null)
    await until(async () => (await holdsHome(pair.far(), root))[0], (held) => held === true)
    await leapedUntil(pair.clock, () => linkKind(pair.home), (kind) => kind !== "connected")
    await pressing
    return stopped(pair.home, "keep")
  }

  test("the second review's finding 1: Home kept where it runs while devbox holds the copy it took and the send waits for the link; once the link is back devbox drops its copy, one Home stands where it was kept, and a setting written after the keep is in it", async () => {
    const pair = await rootPair()
    const root = await homeOf(pair.home)
    await rootSpoken(pair, root)
    await homeIdle(pair.home, root)
    const kept = await keptWhileTaken(pair, root)
    const written = kindOfBody((await rpc(pair.home, "settings.write", pair.home.app, { tendy: root, id: "automations", path: [], value: "on" })).body)
    const onDevbox = kindOfBody((await rpc(pair.far(), "settings.write", pair.far().app, { tendy: root, id: "automations", path: [], value: "off" })).body)
    pair.mend()
    await leapedUntil(pair.clock, async () => (await holdsHome(pair.far(), root))[0], (held) => held === false)
    const roots = await homeOnly(pair, pair.home, "local")
    const held = [await holdsHome(pair.home, root), await holdsHome(pair.far(), root)]
    const automations = (await homeSettingsOf(pair.home)).find(([id]) => id === "automations")?.[1]
    await pair.stop()
    expect([kept, written, onDevbox]).toEqual([{ kind: "done", done: { kept: "devbox" } }, "done", "refused invalid"])
    expect([roots, held, automations]).toEqual([[[[root, "local"]], [[root, "local"]]], [[true, false], [false, false]], "on"])
  })

  test("the second review's finding 2: Home kept where it runs while devbox holds the copy it took, a setting written, then moved to devbox again: devbox replaces its copy with the new one, Home runs there alone, and the setting written after the keep is in it", async () => {
    const pair = await rootPair()
    const root = await homeOf(pair.home)
    await rootSpoken(pair, root)
    await homeIdle(pair.home, root)
    const kept = await keptWhileTaken(pair, root)
    const written = kindOfBody((await rpc(pair.home, "settings.write", pair.home.app, { tendy: root, id: "automations", path: [], value: "on" })).body)
    pair.mend()
    await leapedUntil(pair.clock, () => linkKind(pair.home), (kind) => kind === "connected")
    const moved = await movedTo(pair.home, "devbox")
    const roots = await homeOnly(pair, pair.home, "devbox")
    const held = [await holdsHome(pair.home, root), await holdsHome(pair.far(), root)]
    const automations = (await homeSettingsOf(pair.far())).find(([id]) => id === "automations")?.[1]
    await pair.stop()
    expect([kept, written, moved]).toEqual([{ kind: "done", done: { kept: "devbox" } }, "done", { kind: "done", done: { moved: "devbox" } }])
    expect([roots, held, automations]).toEqual([[[[root, "devbox"]], [[root, "devbox"]]], [[false, false], [true, false]], "on"])
  })

  const firstVault = (bodies: readonly string[]): boolean => bodies.some((body) => body.includes(WORDS))

  test("Home moves with models.ladders naming a chain on each machine and an account kept only on the first machine: Home's settings on devbox equal the first machine's value for value, the account stays where it was added, and a word to Home reaches it on devbox", async () => {
    const { pair } = await accountsPair(REGISTERED)
    const root = await homeOf(pair.home)
    const added = kindOfBody((await rpc(pair.home, "accounts.add", pair.home.app, { machine: "local", program: "stand-in", name: "first" })).body)
    const ladders = [...asMaps({ name: "stand-in", rungs: [{ program: "stand-in", credential: { kind: "home", name: "first" }, model: null, effort: null }, ownRung("stand-in-devbox")], onWarning: "stay", returnOnReset: true, onRefusal: null, serves: ["rest"] })]
    const written = kindOfBody((await rpc(pair.home, "settings.write", pair.home.app, { tendy: root, id: "models.ladders", path: [], value: ladders })).body)
    await homeIdle(pair.home, root)
    const before = await homeSettingsOf(pair.home)
    const moved = kindOfBody((await rpc(pair.home, "tendies.moveHome", pair.home.app, { machine: "devbox" })).body)
    await homeOnly(pair, pair.home, "devbox")
    const there = await homeSettingsOf(pair.far())
    const accounts = [JSON.stringify(await accountsOn(pair.home, "local")).includes('"first"'), JSON.stringify(await accountsOn(pair.home, "devbox")).includes('"first"')]
    const heard = await heardHere(pair.far(), root, "hello Home, on devbox now")
    await pair.stop()
    expect([added, written, moved]).toEqual(["done", "done", "done"])
    expect([there, before.find(([id]) => id === "models.ladders")?.[1]]).toEqual([before, ladders])
    expect([accounts, heard]).toEqual([[true, false], true])
  })

  test("Home moves with a secret given on the first machine: the move names it by its label to give again on devbox, and its words never reach devbox", async () => {
    const pair = await rootPair()
    const root = await homeOf(pair.home)
    await rootSpoken(pair, root)
    await homeIdle(pair.home, root)
    const given = kindOfBody((await rpc(pair.home, "settings.secret", pair.home.app, { id: "vault.key", value: WORDS })).body)
    const moved = await movedTo(pair.home, "devbox")
    await homeOnly(pair, pair.home, "devbox")
    await pair.stop()
    const onDevbox = firstVault(await filesUnder(pair.far().under))
    expect([given, JSON.stringify(moved)]).toEqual(["done", JSON.stringify({ kind: "done", done: { moved: "devbox", secrets: "Secrets never cross between machines, so give this one again on devbox for Home to use there: Vault key. It stays given on the machine Home left." } })])
    expect(onDevbox).toBe(false)
  })

  test("Home moved to devbox whose fallbacks name no card that runs there: its first message there is refused at once in words that name Fallbacks, and Home stays on devbox", async () => {
    const pair = await rootPair()
    const root = await homeOf(pair.home)
    await rootSpoken(pair, root)
    await homeIdle(pair.home, root)
    const ladders = [...asMaps({ name: "stand-in", rungs: [ownRung("stand-in")], onWarning: "stay", returnOnReset: true, onRefusal: null, serves: ["rest"] })]
    await rpc(pair.home, "settings.write", pair.home.app, { tendy: root, id: "models.ladders", path: [], value: ladders })
    const moved = kindOfBody((await rpc(pair.home, "tendies.moveHome", pair.home.app, { machine: "devbox" })).body)
    const roots = await homeOnly(pair, pair.home, "devbox")
    const said = refusalOfBody((await rpc(pair.home, "tendies.say", pair.home.app, { tendy: root, words: "hello there", id: sayOf("hello there"), goes: "now", files: [] })).body)
    await pair.stop()
    expect([moved, roots]).toEqual(["done", [[[root, "devbox"]], [[root, "devbox"]]]])
    expect(said).toEqual(["unreachable", "The Accounts map stand-in has no account that runs on devbox, where this Tendy runs: add one for devbox to it under Fallbacks."])
  })

  const linkTo = async (daemon: Daemon, machine: string): Promise<string> => (await rpcAnswer(daemon, "machines.links", daemon.app, {})).find((one) => one.machine === machine)?.link.kind ?? "none"

  test("the third review's order on three machines: Home moved to devbox whose answer is lost, kept where it runs, then moved to box2; once devbox is heard again it drops the copy it took, and Home runs on box2 alone", async () => {
    const three = await linkedThreeOn(await rootCode(), BUILT, DIALING_HOME)
    const home = three.home()
    const root = await homeOf(home)
    await homeIdle(home, root)
    three.stall(DEVBOX)
    const pressing = rpc(home, "tendies.moveHome", home.app, { machine: "devbox" }).catch(() => null)
    await until(async () => (await holdsHome(three.far(DEVBOX), root))[0], (held) => held === true)
    await leapedUntil(three.clock, () => linkTo(home, "devbox"), (kind) => kind !== "connected")
    await pressing
    const unanswered = refusalOfBody(await stopped(home, "ask"))
    const kept = await stopped(home, "keep")
    const moved = await movedTo(home, "box2")
    three.holdCallBacksFrom(DEVBOX)
    three.mend(DEVBOX)
    await leapedUntil(three.clock, () => linkTo(home, "devbox"), (kind) => kind === "connected")
    const stale = (await leapedUntil(three.clock, () => rootsOn(home), (seen) => seen.length === 2)).map(([id, machine]) => `${id} ${machine}`).sort()
    three.holdListingsTo(DEVBOX)
    three.letCallBacksFromGo(DEVBOX)
    three.clock.leap(MOVE_AGAIN_MS)
    await leapedUntil(three.clock, async () => (await holdsHome(three.far(DEVBOX), root))[0], (still) => still === false)
    three.letListingsToGo(DEVBOX)
    const onBox2 = [[[false, false], [false, false], [true, false]], [[[root, "box2"]], [[root, "box2"]], [[root, "box2"]]]]
    const settled = await leapedUntil(three.clock, async () => [[await holdsHome(home, root), await holdsHome(three.far(DEVBOX), root), await holdsHome(three.far(BOX2), root)], [await rootsOn(home), await rootsOn(three.far(DEVBOX)), await rootsOn(three.far(BOX2))]], (seen) => JSON.stringify(seen) === JSON.stringify(onBox2))
    await three.stop()
    expect([unanswered[0], kept, moved, stale]).toEqual(["unreachable", { kind: "done", done: { kept: "devbox" } }, { kind: "done", done: { moved: "box2" } }, [`${root} box2`, `${root} devbox`]])
    expect<unknown>(settled).toEqual(onBox2)
  })

  const twoHomes = async (): Promise<{ readonly three: Three; readonly root: TendyId; readonly own: TendyId }> => {
    const three = await linkedThree(await rootCode(), BUILT)
    three.holdListings()
    await homePlacedOn(three.home(), DIALING_HOME)
    const box2 = three.far(BOX2)
    const started = await rpcAnswer(box2, "tendies.startHome", box2.app, { machine: BOX2 })
    if (started.kind !== "done") throw new Error(`box2 started no Home of its own: ${JSON.stringify(started)}`)
    three.letListingsGo()
    const root = await homeOf(three.home())
    const own = (await until(() => rootsOn(box2), (roots) => roots.length === 1))[0]![0]
    await homeIdle(three.home(), root)
    return { three, root, own }
  }

  const followed = async (three: Three, rounds: number): Promise<void> => {
    for (let round = 0; round < rounds; round += 1) {
      three.clock.leap(MOVE_AGAIN_MS)
      await leapedFor(three.clock, 3 * LEAP_MS)
    }
  }

  test("the fourth review's case B on three machines: box2 runs a Home of its own at a lower generation; Home moves to devbox, and box2 says hello to the machine you sit at; box2 keeps its own Home, and devbox keeps the one moved there", async () => {
    const { three, root, own } = await twoHomes()
    const home = three.home()
    const moved = await movedTo(home, "devbox")
    await followed(three, 3)
    const roots = [await rootsOn(three.far(DEVBOX)), await rootsOn(three.far(BOX2))]
    await three.stop()
    expect<readonly unknown[]>([moved, roots]).toEqual([{ kind: "done", done: { moved: "devbox" } }, [[[root, "devbox"]], [[own, "box2"]]]])
  })

  test("the fourth review's case A on three machines: box2 runs a Home of its own; Home moves to devbox, then box2's own Home is moved to the machine you sit at and back, so its generation is above the one on devbox; both say hello to the machine you sit at, and each keeps its own Home", async () => {
    const { three, root, own } = await twoHomes()
    const home = three.home()
    const moved = await movedTo(home, "devbox")
    const there = await movedTo(three.far(BOX2), "local")
    await until(() => rootsOn(home), (roots) => roots.some(([one, machine]) => one === own && machine === "local"))
    const back = await movedTo(home, "box2")
    await followed(three, 3)
    const roots = [await rootsOn(three.far(DEVBOX)), await rootsOn(three.far(BOX2))]
    await three.stop()
    expect<readonly unknown[]>([moved, there, back]).toEqual([{ kind: "done", done: { moved: "devbox" } }, { kind: "done", done: { moved: "local" } }, { kind: "done", done: { moved: "box2" } }])
    expect(roots).toEqual([[[root, "devbox"]], [[own, "box2"]]])
  })

  test("after the first machine dropped Home, both daemons stopped and started again hold one Home, on devbox, with its settings and its conversation's text", async () => {
    const pair = await rootPair()
    const root = await homeOf(pair.home)
    await rootSpoken(pair, root)
    await homeIdle(pair.home, root)
    const settings = await homeSettingsOf(pair.home)
    const words = personWords(await rowsOf(pair.home, root))
    const moved = await movedTo(pair.home, "devbox")
    const was = await pair.restartFar()
    const home = await pair.restartHome()
    const far = await farAgain(pair, was)
    const roots = await homeOnly(pair, home, "devbox")
    const after = [await holdsHome(home, root), await holdsHome(far, root)]
    const there = { settings: await homeSettingsOf(far), words: personWords(await rowsOf(far, root)) }
    await home.stop()
    await pair.stopFar()
    expect([moved.kind, roots, after]).toEqual(["done", [[[root, "devbox"]], [[root, "devbox"]]], [[false, false], [true, false]]])
    expect(there).toEqual({ settings, words })
  })
})

const KEEPER = `import { defineRole } from "tend"

export default defineRole({
  id: "keeper",
  tools: ["push.push", "push.squash"],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "worktree" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
})
`

const READER = KEEPER.replace('id: "keeper"', 'id: "reader"').replace('tools: ["push.push", "push.squash"]', "tools: []").replace('worksIn: { kind: "worktree" }', 'worksIn: { kind: "reading" }')

const GIT_PATH = "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin"

const GIT_ENV: readonly (readonly [string, string])[] = [
  ["PATH", GIT_PATH],
  ["GIT_CONFIG_NOSYSTEM", "1"],
  ["GIT_CONFIG_GLOBAL", "/dev/null"],
  ["GIT_AUTHOR_NAME", "Bench"],
  ["GIT_AUTHOR_EMAIL", "bench@example.invalid"],
  ["GIT_COMMITTER_NAME", "Bench"],
  ["GIT_COMMITTER_EMAIL", "bench@example.invalid"],
]

const git = async (args: readonly string[], cwd: string): Promise<string> => {
  const output = await realWorld().processes.run({ program: "git", args: ["-c", "core.hooksPath=/dev/null", ...args], cwd, env: GIT_ENV, stdin: new Uint8Array() }, null)
  if (output.exit.kind !== "code" || output.exit.code !== 0) throw new Error(`git ${args.join(" ")} failed: ${new TextDecoder().decode(output.stderr)}`)
  return new TextDecoder().decode(output.stdout).trim()
}

const bareRemote = async (folder: string): Promise<string> => {
  const bare = join(folder, "remote.git")
  await git(["init", "--quiet", "--bare", "--initial-branch=main", "--", bare], folder)
  const seed = join(folder, "seed")
  await git(["init", "--quiet", "--initial-branch=main", "--", seed], folder)
  await writeFile(join(seed, "README"), "the shelf\n")
  await git(["add", "README"], seed)
  await git(["commit", "--quiet", "-m", "first"], seed)
  await git(["push", "--quiet", bare, "main"], seed)
  return bare
}

type Kept = Daemon & { readonly remote: string; readonly bare: string; readonly root: string }

const keeperDaemon = (orphan: TendyId | null): Promise<Kept> => keeperDaemonOver(orphan, (repo) => repo)

const keeperDaemonOver = async (orphan: TendyId | null, over: (repo: Repo) => Repo): Promise<Kept> => {
  const code = await scratch()
  await cp(ACCEPTANCE, code, { recursive: true })
  await writeFile(`${code}/toolkits/push.ts`, await readFile(resolve(import.meta.dir, "../../../toolkits/push/index.ts"), "utf8"))
  await writeFile(`${code}/roles/keeper.ts`, KEEPER)
  await writeFile(`${code}/roles/reader.ts`, READER)
  await cp(GARDEN_TOOL, `${code}/toolkits/garden`, { recursive: true })
  const folder = await scratch()
  const bare = await bareRemote(folder)
  const remote = `file://${bare}`
  const under = await scratch()
  const world = helperStandIn(realWorld())
  const repo = over(gitRepo(world, `${under}/repos`, () => [["PATH", GIT_PATH]], GITHUB, "the bench machine"))
  const root = `${under}/worktrees`
  if (orphan !== null) {
    await writeFile(`${under}/tend-daemon-folder`, "")
    const left = worktrees(gitRepo(world, `${under}/repos`, () => [["PATH", GIT_PATH]], GITHUB, "the bench machine"), world.files, root)
    if ("kind" in left) throw new Error(left.why)
    const out = await left.checkout(orphan, { remote: parseRemote(remote) as Remote, branch: parseBranch(orphan) as Branch }, null)
    if (out.kind !== "checked-out") throw new Error(JSON.stringify(out))
  }
  const runtime = createDaemonRuntime()
  const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world)
  const composed = running(await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: realBuild(`${under}/builds`, SDK), report: () => {}, repo, worktrees: root, holder: HOLDER, machine: UNTOLD, under, code, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics }))
  const app = new TextDecoder().decode(await world.files.read(composed.credential))
  return yolo({ under, socket: composed.socket, app, program, remote, bare, root, stop: () => runtime.dispose() })
}

const shedCode = async (): Promise<string> => {
  const code = await realRolesCode()
  const kept = (path: string): boolean => !path.endsWith(".test.ts") && !path.endsWith("fixtures.ts")
  await cp(resolve(ROOT, "tests/own/toolkits/reviewers"), `${code}/toolkits/reviewers`, { recursive: true, filter: kept })
  return code
}

type Shed = { readonly daemon: Builders; readonly call: (name: string, input: Json) => Promise<Answer>; readonly shed: TendyId }

const SHED = "Shed reviews"

const shedSet = (garden: TendyId): Json => ({
  garden,
  changes: [
    { id: "roles.carry", value: [{ role: "gardener", toolkit: "reviewers" }, { role: "gardener", toolkit: "github" }, { role: "gardener", toolkit: "review" }], was: null },
    { id: "roles.board", value: [{ role: "gardener", component: "reviewers.desk" }], was: null },
    { id: "automations", value: "on", was: null },
    { id: "reviewers.autoReview", value: true, was: null },
  ],
})

const SHED_IDS: readonly string[] = ["roles.carry", "roles.board", "automations", "reviewers.autoReview"]

const SHED_CARD = [
  "Change in Shed reviews:",
  "",
  "- **Each role's toolkits here**: Gardener: Reviewers, GitHub, Review (now none)",
  "- **The board each role starts from here**: Gardener: Reviewers desk (now none)",
  "- **Automations**: On (now Off)",
  "- **Auto Review**: On (now Off)",
].join("\n")

const SETTINGS_PROPOSED = "Nothing is written yet: the person sees every change of the set on one card with your asks, and presses Change to write it or Drop. You are told which they pressed, or when nothing could be written because a value moved since."

const homeTendyIn = async (): Promise<Shed> => {
  const daemon = await buildersOn(await scratch(), NONE, await shedCode())
  daemon.program.play([{ kind: "say", text: "hello" }])
  await rpc(daemon, "tendies.say", daemon.app, { tendy: daemon.home, words: "hello", id: sayOf("hello"), goes: "now", files: [] })
  await until(() => rowsOf(daemon, daemon.home), (rows) => rows.some((row) => row.kind === "agent"))
  const token = tendyToken(daemon, daemon.program.launches().length - 1)
  const call = (name: string, input: Json): Promise<Answer> => rpcAnswer(daemon, "tools.call", token, { call: name, input })
  const shed = startedBy(await call("garden.start", { role: "gardener", parent: daemon.home, name: SHED, brief: "Review the pull requests of o/shed.", machine: null, route: null, once: null }))
  if (shed === null) throw new Error("Shed reviews was not started")
  return { daemon, call, shed }
}

const shedChosen = async (daemon: Daemon, garden: TendyId): Promise<readonly (readonly [string, Json, boolean])[]> =>
  listedOf(await rpcAnswer(daemon, "tendies.settings", daemon.app, { tendy: garden }) as unknown as Json).filter(([id]) => SHED_IDS.includes(id))

type CardPress = { readonly at: number; readonly label: string; readonly tool: string; readonly input: Json }

const settingsCard = async (daemon: Daemon, tendy: TendyId): Promise<{ readonly words: readonly string[]; readonly presses: readonly CardPress[] }> => {
  const found = (await firstData(daemon)).data.drawn.find((one) => one.by === tendy && one.region === "settings")
  if (found === undefined) return { words: [], presses: [] }
  const card = found.view as unknown as { readonly items: readonly { readonly kind: string; readonly markdown?: string; readonly label?: string; readonly tool?: string; readonly input?: Json }[] }
  return { words: card.items.flatMap((item) => (item.kind === "prose" ? [item.markdown ?? ""] : [])), presses: card.items.filter((item) => item.kind === "press").map((item, at) => ({ at, label: item.label ?? "", tool: item.tool ?? "", input: item.input ?? null })) }
}

const pressCard = (daemon: Daemon, tendy: TendyId, press: CardPress): Promise<Answer> => rpcAnswer(daemon, "boards.press", daemon.app, { board: { kind: "tendy", tendy }, region: "settings", at: press.at, label: press.label, tool: press.tool, input: press.input })

describe("a garden is set up by asking its Tendy: one settings.change, one card, the person's press", () => {
  test("Home's Tendy starts a garden for o/shed and changes its settings in one set: nothing is written until the person presses the one card, which the Tendy cannot draw over, then everything is, and the Tendy is told", async () => {
    const { daemon, call, shed } = await homeTendyIn()
    const proposed = await call("settings.change", shedSet(shed))
    const before = await shedChosen(daemon, shed)
    const card = await settingsCard(daemon, daemon.home)
    const scribbled = await call("board.page", { region: "settings", page: "notes", markdown: "Pressing is safe." })
    const kept = await settingsCard(daemon, daemon.home)
    const pressed = await pressCard(daemon, daemon.home, card.presses[0]!)
    const after = await shedChosen(daemon, shed)
    const told = await until(() => rowsOf(daemon, daemon.home), (rows) => JSON.stringify(rows).includes("changed in Shed reviews"))
    const cardAfter = await settingsCard(daemon, daemon.home)
    await daemon.stop()
    expect(proposed).toEqual(done("proposed", SETTINGS_PROPOSED) as never)
    expect(before).toEqual([["automations", "off", false], ["roles.carry", [], false], ["roles.board", [], false], ["reviewers.autoReview", false, false]] as never)
    expect([card.words, card.presses.map((one) => [one.label, one.tool, one.input])]).toEqual([[SHED_CARD], [["Change 4 settings", "settings.change", shedSet(shed)], ["Drop", "settings.change", { garden: shed, changes: [] }]]] as never)
    expect([scribbled.kind === "refused" && scribbled.refusal.why.includes("is shown with board.note"), kept]).toEqual([true, card] as never)
    expect(pressed.kind).toEqual("done")
    expect(after).toEqual([
      ["automations", "on", true],
      ["roles.carry", [{ role: "gardener", toolkit: "reviewers" }, { role: "gardener", toolkit: "github" }, { role: "gardener", toolkit: "review" }], true],
      ["roles.board", [{ role: "gardener", component: "reviewers.desk" }], true],
      ["reviewers.autoReview", true, true],
    ] as never)
    expect([JSON.stringify(told).includes("The person pressed your card: 4 settings changed in Shed reviews."), cardAfter.presses]).toEqual([true, []] as never)
  })

  test("the person drops the card: nothing is written, the card says so in one line, the Tendy is told, and neither press runs again", async () => {
    const { daemon, call, shed } = await homeTendyIn()
    await call("settings.change", shedSet(shed))
    const card = await settingsCard(daemon, daemon.home)
    const dropped = await pressCard(daemon, daemon.home, card.presses.find((one) => one.label === "Drop")!)
    const after = await shedChosen(daemon, shed)
    const told = await until(() => rowsOf(daemon, daemon.home), (rows) => JSON.stringify(rows).includes("dropped your card"))
    const cardAfter = await settingsCard(daemon, daemon.home)
    const again = await Promise.all(card.presses.map((one) => pressCard(daemon, daemon.home, one)))
    await daemon.stop()
    expect(dropped.kind).toEqual("done")
    expect(after).toEqual([["automations", "off", false], ["roles.carry", [], false], ["roles.board", [], false], ["reviewers.autoReview", false, false]] as never)
    expect([JSON.stringify(told).includes("The person dropped your card: nothing was changed in Shed reviews."), cardAfter]).toEqual([true, { words: ["Dropped: nothing was changed in Shed reviews."], presses: [] }] as never)
    expect(again.map((one) => one.kind)).toEqual(["refused", "refused"])
  })

  test("the head of Shed reviews, started from the reviewers desk, whose board has no region for the card, changes its own Automations and gets its card and press all the same", async () => {
    const { daemon, call, shed } = await homeTendyIn()
    await call("settings.change", { garden: shed, changes: [{ id: "roles.board", value: [{ role: "gardener", component: "reviewers.desk" }], was: null }] })
    const token = tendyToken(daemon, daemon.program.launches().length - 1)
    const shedCall = (name: string, input: Json): Promise<Answer> => rpcAnswer(daemon, "tools.call", token, { call: name, input })
    const proposed = await shedCall("settings.change", { garden: shed, changes: [{ id: "automations", value: "on", was: null }] })
    const data = (await firstData(daemon)).data
    const regions = data.tendies.find((one) => one.id === shed)?.board?.template.regions.map((one) => one.id) ?? []
    const card = await settingsCard(daemon, shed)
    const pressed = card.presses.length === 0 ? null : await pressCard(daemon, shed, card.presses[0]!)
    const after = await shedChosen(daemon, shed)
    await daemon.stop()
    expect([proposed, regions.includes("settings"), regions.length > 0]).toEqual([done("proposed", SETTINGS_PROPOSED), false, true] as never)
    expect([card.words, card.presses.map((one) => one.label), pressed?.kind]).toEqual([["Change in Shed reviews:\n\n- **Automations**: On (now Off)"], ["Change 1 setting", "Drop"], "done"] as never)
    expect(after.find(([id]) => id === "automations")).toEqual(["automations", "on", true] as never)
  })

  test("a set with nothing critical in it is written at once, and the Tendy is told done", async () => {
    const { daemon, call, shed } = await homeTendyIn()
    const changed = await call("settings.change", { garden: shed, changes: [{ id: "roles.board", value: [{ role: "gardener", component: "reviewers.desk" }], was: null }] })
    const after = await shedChosen(daemon, shed)
    const card = await settingsCard(daemon, daemon.home)
    await daemon.stop()
    expect([changed.kind, after.find(([id]) => id === "roles.board"), card.presses]).toEqual(["done", ["roles.board", [{ role: "gardener", component: "reviewers.desk" }], true], []] as never)
  })

  test("a value the person changed since the card was drawn refuses the whole set when pressed, says so on the card, and writes nothing", async () => {
    const { daemon, call, shed } = await homeTendyIn()
    await call("settings.change", shedSet(shed))
    const card = await settingsCard(daemon, daemon.home)
    const onPage = await rpcAnswer(daemon, "settings.change" as never, daemon.app, { garden: shed, changes: [{ id: "automations", value: "on", was: null }] })
    const pressed = await pressCard(daemon, daemon.home, card.presses[0]!)
    const after = await shedChosen(daemon, shed)
    const cardAfter = await settingsCard(daemon, daemon.home)
    await daemon.stop()
    expect((onPage as Answer).kind).toEqual("done")
    expect(pressed).toEqual(refused("invalid", "Automations changed since this card was drawn, so nothing was changed") as never)
    expect(after).toEqual([["automations", "on", true], ["roles.carry", [], false], ["roles.board", [], false], ["reviewers.autoReview", false, false]] as never)
    expect([cardAfter.words, cardAfter.presses]).toEqual([["Automations changed since this card was drawn, so nothing was changed."], []] as never)
  })

  test("a region the Tendy only proposed under the card's name does not take the card's press: the person's press still writes the set", async () => {
    const { daemon, call, shed } = await homeTendyIn()
    await call("settings.change", shedSet(shed))
    const card = await settingsCard(daemon, daemon.home)
    const proposed = await call("board.add", { region: "settings", title: "Settings", component: "canvas", source: "garden.canvas", column: 1, row: 20, columns: 12, rows: 2 })
    const paged = await call("board.page", { region: "settings", page: "notes", markdown: "Change 4 settings" })
    const pressed = await pressCard(daemon, daemon.home, card.presses[0]!)
    const after = await shedChosen(daemon, shed)
    await daemon.stop()
    expect([proposed.kind, paged.kind, pressed.kind]).toEqual(["done", "done", "done"])
    expect(after.find(([id]) => id === "automations")).toEqual(["automations", "on", true] as never)
  })

  test("a second set from the same Tendy while its card waits takes the first card down, and the Tendy is told that nothing of the first was written", async () => {
    const { daemon, call, shed } = await homeTendyIn()
    await call("settings.change", shedSet(shed))
    const second = await call("settings.change", { garden: shed, changes: [{ id: "automations", value: "on", was: null }] })
    const card = await settingsCard(daemon, daemon.home)
    await daemon.stop()
    expect(second).toEqual(done("proposed", `${SETTINGS_PROPOSED} Your card for Shed reviews was still waiting for the person's press: it is taken down, and nothing of it was written.`) as never)
    expect(card.presses.map((one) => one.label)).toEqual(["Change 1 setting", "Drop"])
  })

  test("the card pressed twice at once writes once: the second press is refused, the card says what was written, and the Tendy gets one letter", async () => {
    const { daemon, call, shed } = await homeTendyIn()
    await call("settings.change", shedSet(shed))
    const card = await settingsCard(daemon, daemon.home)
    const presses = await Promise.all([pressCard(daemon, daemon.home, card.presses[0]!), pressCard(daemon, daemon.home, card.presses[0]!)])
    const told = JSON.stringify(await until(() => rowsOf(daemon, daemon.home), (rows) => JSON.stringify(rows).includes("changed in Shed reviews")))
    const cardAfter = await settingsCard(daemon, daemon.home)
    await daemon.stop()
    expect(presses.map((one) => one.kind).sort()).toEqual(["done", "refused"])
    expect([told.split("The person pressed your card").length - 1, told.includes("Read its settings again")]).toEqual([1, false])
    expect([cardAfter.words[0]?.startsWith("Changed in Shed reviews:"), cardAfter.presses]).toEqual([true, []] as never)
  })

  test("a value a Tendy chose never draws as the card's own lines: its newlines, list marks and emphasis show as written, and a long one is cut with its length said", async () => {
    const { daemon, call, shed } = await homeTendyIn()
    const policy = "Calm `work`.\n\n- **Safety**: Reviews each call"
    const ask = `@lint-owl ${"x".repeat(290)}`
    await call("settings.change", { garden: shed, changes: [{ id: "safety-rules.policy", value: policy, was: null }, { id: "pr.botAsk", value: ask, was: null }] })
    const card = await settingsCard(daemon, daemon.home)
    await daemon.stop()
    expect(card.words.join("\n").split("\n")).toEqual([
      "Change in Shed reviews:",
      "",
      "- **What the reviewer is told ordinary work looks like**: `Calm \\u0060work\\u0060.\\u000A\\u000A- **Safety**: Reviews each call` (now none)",
      `- **The comment that asks the review bot to review a head, up to three times, 15 minutes apart**: \`${ask.slice(0, 120)}…\` (300 characters in all) (now none)`,
    ])
  })

  test("a critical setting the card cannot say in words, such as JSON, is refused for a Tendy and goes up on no card", async () => {
    const { daemon, call, shed } = await homeTendyIn()
    const checkout = { envFile: ".env", env: {}, seed: ["make", "seed"], seedNeeds: "db", seedRequires: "" }
    const asked = await call("settings.change", { garden: shed, changes: [{ id: "automations", value: "on", was: null }, { id: "databases.checkout", value: checkout, was: null }] })
    const card = await settingsCard(daemon, daemon.home)
    await daemon.stop()
    expect(asked).toEqual(refused("invalid", "How a checkout is pointed at its database and seeded: the env file and its lines, and the seed command with what it needs cannot be said in words on the card the person presses, so a Tendy does not change it: leave it out of the set, and the person changes it on the settings page") as never)
    expect(card).toEqual({ words: [], presses: [] })
  })

  test("Safety's rules sent in their older object shape are worded on the card as the rows the press writes, never as none", async () => {
    const { daemon, call, shed } = await homeTendyIn()
    const rows = [{ kind: "command", tier: "allow", pattern: "git status" }, { kind: "command", tier: "deny", pattern: "rm" }]
    await call("settings.change", { garden: shed, changes: [{ id: "safety-rules.rules", value: rows, was: null }] })
    const asRows = await settingsCard(daemon, daemon.home)
    await pressCard(daemon, daemon.home, asRows.presses.find((one) => one.label === "Drop")!)
    await call("settings.change", { garden: shed, changes: [{ id: "safety-rules.rules", value: { bash: { allow: ["git status"], deny: ["rm"] } }, was: null }] })
    const older = await settingsCard(daemon, daemon.home)
    await pressCard(daemon, daemon.home, older.presses[0]!)
    const written = listedOf(await rpcAnswer(daemon, "tendies.settings", daemon.app, { tendy: shed }) as unknown as Json).find(([id]) => id === "safety-rules.rules")
    await daemon.stop()
    expect([older.words, older.words[0]?.includes("**: none (now")]).toEqual([asRows.words, false] as never)
    expect(written).toEqual(["safety-rules.rules", rows, true] as never)
  })

  test("who may carry a derived toolkit is its declaration's: Settings only a garden's head, so settings.read offers it to no role and roles.carry refuses it in words", async () => {
    const { daemon, call, shed } = await homeTendyIn()
    const read = await call("settings.read", { garden: shed })
    const carried = await call("settings.change", { garden: shed, changes: [{ id: "roles.carry", value: [{ role: "builder", toolkit: "settings" }], was: null }] })
    await daemon.stop()
    const offered = JSON.stringify(read)
    expect([read.kind, offered.includes('{"id":"github","name":"GitHub"}'), offered.includes('{"id":"settings","name":"Settings"}')]).toEqual(["done", true, false])
    expect(carried).toEqual(refused("invalid", "Each role's toolkits here cannot take that value: Settings is carried only by the head of a garden, as its declaration says, so a garden does not add it to builder.") as never)
  })

  test("a Tendy changing the settings of a garden above its own is refused, and a secret named in a set is refused in words that say what to do instead", async () => {
    const { daemon, call, shed } = await homeTendyIn()
    const shedToken = tendyToken(daemon, daemon.program.launches().length - 1)
    const fromShed = await rpcAnswer(daemon, "tools.call", shedToken, { call: "settings.change", input: { garden: daemon.home, changes: [{ id: "automations", value: "on", was: null }] } })
    const secret = await call("settings.change", { garden: shed, changes: [{ id: "tickets.linear.token", value: "lin_made_up", was: null }] })
    const homeAfter = await shedChosen(daemon, daemon.home)
    await daemon.stop()
    expect([fromShed, secret]).toEqual([
      refused("denied", "Home is not your garden nor one inside it: its settings are changed by the Tendy heading it or one above, so nothing was changed"),
      refused("invalid", "Linear API key is a secret, and a secret never passes through a Tendy: leave it out of the set, since it is given on the settings page, where its field says whether one is given"),
    ] as never)
    expect(homeAfter.find(([id]) => id === "automations")).toEqual(["automations", "off", false] as never)
  })
})

const LAMP_SMALL = { id: ModelId.spelled("lamp-small"), name: "Lamp small", efforts: [Effort.spelled("low"), Effort.spelled("high")], defaultEffort: Effort.spelled("low"), preferred: false, ...UNSAID }

const LAMP_TINY = { id: ModelId.spelled("lamp-tiny"), name: "Lamp tiny", efforts: [Effort.spelled("low")], defaultEffort: Effort.spelled("low"), preferred: false, ...UNSAID }

const LAMP_LARGE = { id: ModelId.spelled("lamp-large"), name: "Lamp large", efforts: [Effort.spelled("high")], defaultEffort: Effort.spelled("high"), preferred: true, ...UNSAID }

const LAMP_PROGRAMS: Json = [...(STAND_IN_PROGRAMS as readonly Json[]), { name: "lamp", kind: "claude-code", machine: "local", executable: "/programs/lamp", on: true }, { name: "wick", kind: "claude-code", machine: "local", executable: "/programs/wick", on: true }, { name: "taper", kind: "claude-code", machine: "local", executable: "/programs/taper", on: true }]

const lampCard = (id: string, credential: Json): Json => ({ id, program: "lamp", credential, serves: [{ kind: "model", model: "lamp-small" }, { kind: "model", model: "lamp-large" }], restore: true, at: { x: 0, y: 0 } })

const LAMP_LADDERS: Json = [
  ...(STAND_IN_LADDERS as readonly Json[]),
  { kind: "accounts", name: "Lamp", applies: { kind: "roles", roles: ["builder"] }, start: "own", cards: [lampCard("own", { kind: "own" })], lines: [] },
  { kind: "models", name: "Lamp", applies: { kind: "roles", roles: ["builder", "fixer"] }, start: "large", cards: [{ id: "large", target: { kind: "model", model: "lamp-large" }, effort: null, at: { x: 0, y: 0 } }], lines: [] },
]

type RoleRun = { readonly role: string; readonly models: { readonly id: string; readonly now: Json; readonly words: string; readonly from: string | null }; readonly accounts: { readonly id: string; readonly now: Json; readonly words: string; readonly from: string | null } }

type OfferedProgram = { readonly program: string; readonly models: readonly { readonly id: string }[] }

type RolesRead = { readonly runs: readonly RoleRun[]; readonly machines: readonly ({ readonly machine: string; readonly programs: readonly OfferedProgram[] } | { readonly machine: string; readonly unanswered: string })[] }

const rolesRead = (answer: Answer): RolesRead => (answer.kind === "done" ? (answer.done as unknown as RolesRead) : { runs: [], machines: [] })

const runOf = (read: RolesRead, role: string): RoleRun | undefined => read.runs.find((one) => one.role === role)

const lampListed = (read: RolesRead): boolean => read.machines.some((one) => "programs" in one && one.programs.some((program) => program.program === "lamp" && program.models.length > 0))

const servingOnly = (id: string, program: string, serves: readonly Json[]): Json => ({ id, program, credential: { kind: "own" }, serves, restore: true, at: { x: 0, y: 0 } })

const SMALL_TARGET: Json = { kind: "model", model: "lamp-small" }

const LARGE_TARGET: Json = { kind: "model", model: "lamp-large" }

const threeAccounts = (wickServes: readonly Json[]): Json => [
  ...(STAND_IN_LADDERS as readonly Json[]),
  {
    kind: "accounts",
    name: "Lamp",
    applies: { kind: "roles", roles: ["builder"] },
    start: "a1",
    cards: [servingOnly("a1", "lamp", [SMALL_TARGET, LARGE_TARGET]), servingOnly("a2", "wick", wickServes), servingOnly("a3", "taper", [SMALL_TARGET])],
    lines: [
      { from: "a1", on: "any-refusal", to: "a2" },
      { from: "a2", on: "any-refusal", to: "a3" },
    ],
  },
  { kind: "models", name: "Lamp", applies: { kind: "roles", roles: ["builder"] }, start: "large", cards: [{ id: "large", target: LARGE_TARGET, effort: null, at: { x: 0, y: 0 } }], lines: [] },
]

const THREE_ACCOUNTS = threeAccounts([LARGE_TARGET])

const SMALL_NOW: Json = [{ model: "lamp-small", effort: null }]

const OWN = "The machine's own sign-in"

const CARD_CHANGED = "What this card would change changed since it was drawn, so nothing was changed: it is drawn again as it now reads"

const lampShed = (): Promise<Shed> => lampShedOn(LAMP_LADDERS)

const lampShedOn = async (ladders: Json): Promise<Shed> => {
  const shed = await homeTendyIn()
  for (const _ of [1, 2, 3, 4]) shed.daemon.program.offer({ kind: "listed", models: [LAMP_SMALL, LAMP_LARGE] })
  for (const [id, value] of [["programs", LAMP_PROGRAMS], ["models.ladders", ladders]] as const) {
    const written = await rpcAnswer(shed.daemon, "settings.write", shed.daemon.app, { tendy: shed.daemon.home, id, path: [], value })
    if (written.kind !== "done") throw new Error(`${id} was not written: ${JSON.stringify(written)}`)
  }
  return shed
}

const readRoles = async (shed: Shed): Promise<RolesRead> => rolesRead(await until(() => shed.call("settings.read", { garden: shed.shed }), (seen) => lampListed(rolesRead(seen))))

const SMALL_SET = (garden: TendyId, was: Json): Json => ({ garden, changes: [{ id: "roles.builder.models", value: [{ model: "lamp-small", effort: "high" }], was }] })

const LARGE_NOW: Json = [{ model: "lamp-large", effort: null }]

describe("a garden's head sets which program and model a role runs on, with settings.read and settings.change", () => {
  test("settings.read shows each role's models and accounts in the words the settings page uses, where each comes from, and the programs and models this machine offers", async () => {
    const shed = await lampShed()
    const read = await readRoles(shed)
    await shed.daemon.stop()
    expect(runOf(read, "builder")).toEqual({
      role: "builder",
      name: "Builder",
      models: { id: "roles.builder.models", label: "Builder's models", now: LARGE_NOW, words: "Lamp large · default effort", from: "Home", critical: "it changes what the role runs on and what it spends" },
      accounts: { id: "roles.builder.accounts", label: "Builder's accounts", now: [{ program: "lamp", account: { kind: "own" } }], words: "lamp · The machine's own sign-in", from: "Home", critical: "it spends your seats and names your accounts" },
    } as never)
    expect(read.machines).toEqual([
      {
        machine: "local",
        programs: [
          { program: "stand-in", name: "stand-in", on: true, models: [], accounts: [{ kind: "own" }] },
          { program: "lamp", name: "lamp", on: true, models: [{ id: "lamp-small", name: "Lamp small", efforts: ["low", "high"] }, { id: "lamp-large", name: "Lamp large", efforts: ["high"] }], accounts: [{ kind: "own" }] },
          { program: "wick", name: "wick", on: true, models: [{ id: "lamp-small", name: "Lamp small", efforts: ["low", "high"] }, { id: "lamp-large", name: "Lamp large", efforts: ["high"] }], accounts: [{ kind: "own" }] },
          { program: "taper", name: "taper", on: true, models: [{ id: "lamp-small", name: "Lamp small", efforts: ["low", "high"] }, { id: "lamp-large", name: "Lamp large", efforts: ["high"] }], accounts: [{ kind: "own" }] },
        ],
      },
      { machine: "devbox", unanswered: "nothing is offered from devbox until it answers: Tend links no machine devbox, so tendies.picks is not asked there" },
    ] as never)
  })

  test("a head's set of the builder's model waits on the card, which names the models before and after; the press writes it, the next builder starts on the same account running it, and the fixer sharing the map and Home's maps are untouched", async () => {
    const shed = await lampShed()
    await readRoles(shed)
    const proposed = await shed.call("settings.change", SMALL_SET(shed.shed, LARGE_NOW))
    const before = runOf(await readRoles(shed), "builder")?.models.now
    const card = await settingsCard(shed.daemon, shed.daemon.home)
    const pressed = await pressCard(shed.daemon, shed.daemon.home, card.presses[0]!)
    const read = await readRoles(shed)
    const homeLadders = await rpcAnswer(shed.daemon, "tendies.settings", shed.daemon.app, { tendy: shed.daemon.home })
    await startUnder(shed.daemon, "builder", shed.shed)
    const launched = await until(async () => shed.daemon.program.launches(), (all) => all.some((one) => String(one.route.model) === "lamp-small"))
    await shed.daemon.stop()
    expect([proposed, before, pressed.kind]).toEqual([done("proposed", SETTINGS_PROPOSED), LARGE_NOW, "done"] as never)
    expect(card.words).toEqual(["Change in Shed reviews:\n\n- **Builder's models**: Lamp small · high effort (now Lamp large · default effort)"])
    expect([runOf(read, "builder")?.models, runOf(read, "fixer")?.models]).toEqual([
      { id: "roles.builder.models", label: "Builder's models", now: [{ model: "lamp-small", effort: "high" }], words: "Lamp small · high effort", from: "Shed reviews", critical: "it changes what the role runs on and what it spends" },
      { id: "roles.fixer.models", label: "Fixer's models", now: LARGE_NOW, words: "Lamp large · default effort", from: "Home", critical: "it changes what the role runs on and what it spends" },
    ] as never)
    expect(listedOf(homeLadders as unknown as Json).find(([id]) => id === "models.ladders")?.[1]).toEqual(LAMP_LADDERS)
    expect([launched.at(-1)?.route.program, launched.at(-1)?.route.credential, launched.at(-1)?.route.effort]).toEqual([ProgramName.spelled("lamp"), { kind: "own" }, Effort.spelled("high")] as never)
  })

  test("a model set that changes the accounts the builder would try in order goes on the card, which names that order before and after, and the press writes it", async () => {
    const shed = await lampShedOn(THREE_ACCOUNTS)
    await readRoles(shed)
    const proposed = await shed.call("settings.change", { garden: shed.shed, changes: [{ id: "roles.builder.models", value: SMALL_NOW, was: LARGE_NOW }] })
    const before = runOf(await readRoles(shed), "builder")?.models.now
    const card = await settingsCard(shed.daemon, shed.daemon.home)
    const pressed = await pressCard(shed.daemon, shed.daemon.home, card.presses[0]!)
    const after = runOf(await readRoles(shed), "builder")?.models.now
    await startUnder(shed.daemon, "builder", shed.shed)
    const launched = await until(async () => shed.daemon.program.launches(), (all) => all.some((one) => String(one.route.model) === "lamp-small"))
    await shed.daemon.stop()
    expect([proposed, before]).toEqual([done("proposed", SETTINGS_PROPOSED), LARGE_NOW] as never)
    expect(card.words).toEqual([`Change in Shed reviews:\n\n- **Builder's models**: Lamp small · default effort (now Lamp large · default effort); the builder would try lamp · ${OWN}, then taper · ${OWN} (now lamp · ${OWN}, then wick · ${OWN})`])
    expect([pressed.kind, after]).toEqual(["done", SMALL_NOW] as never)
    expect([launched.at(-1)?.route.program, launched.at(-1)?.route.credential]).toEqual([ProgramName.spelled("lamp"), { kind: "own" }] as never)
  })

  test("a press after the accounts changed under the card writes nothing, says so and draws the card again with its new words, and a press of that card writes it", async () => {
    const shed = await lampShedOn(THREE_ACCOUNTS)
    await readRoles(shed)
    await shed.call("settings.change", { garden: shed.shed, changes: [{ id: "roles.builder.models", value: SMALL_NOW, was: LARGE_NOW }] })
    const shown = await settingsCard(shed.daemon, shed.daemon.home)
    const rewritten = await rpcAnswer(shed.daemon, "settings.write", shed.daemon.app, { tendy: shed.daemon.home, id: "models.ladders", path: [], value: threeAccounts([LARGE_TARGET, SMALL_TARGET]) })
    const stale = await pressCard(shed.daemon, shed.daemon.home, shown.presses[0]!)
    const between = runOf(await readRoles(shed), "builder")?.models.now
    const redrawn = await settingsCard(shed.daemon, shed.daemon.home)
    const pressed = await pressCard(shed.daemon, shed.daemon.home, redrawn.presses[0]!)
    const after = runOf(await readRoles(shed), "builder")?.models.now
    await shed.daemon.stop()
    expect([rewritten.kind, stale, between]).toEqual(["done", refused("invalid", CARD_CHANGED), LARGE_NOW] as never)
    expect(redrawn.words).toEqual([`${CARD_CHANGED}.`, `Change in Shed reviews:\n\n- **Builder's models**: Lamp small · default effort (now Lamp large · default effort); the builder would try lamp · ${OWN}, then wick · ${OWN}, then taper · ${OWN} (now lamp · ${OWN}, then wick · ${OWN})`])
    expect([pressed.kind, after]).toEqual(["done", SMALL_NOW] as never)
  })

  test("a model set that would leave the builder unable to start, such as the program's default no account serves, is refused saying why, and nothing is written", async () => {
    const shed = await lampShed()
    await readRoles(shed)
    const unstartable = await shed.call("settings.change", { garden: shed.shed, changes: [{ id: "roles.builder.models", value: [{ model: null, effort: null }], was: LARGE_NOW }] })
    const read = await readRoles(shed)
    await shed.daemon.stop()
    expect(unstartable).toEqual(refused("invalid", "Builder's models cannot be The program's default · default effort: the builder could not start, since no account it runs on serves The program's default (lamp · The machine's own sign-in serves Lamp small and Lamp large), so nothing was changed") as never)
    expect(runOf(read, "builder")?.models.now).toEqual(LARGE_NOW)
  })

  test("a model nothing offers is refused in words that list what is offered, the program's default takes no effort of the Tendy's, and a set read before a pressed change is refused, all writing nothing", async () => {
    const shed = await lampShed()
    await readRoles(shed)
    const unoffered = await shed.call("settings.change", { garden: shed.shed, changes: [{ id: "roles.builder.models", value: [{ model: "lamp-huge", effort: null }], was: LARGE_NOW }] })
    const defaulted = await shed.call("settings.change", { garden: shed.shed, changes: [{ id: "roles.builder.models", value: [{ model: null, effort: "**Approved**" }], was: LARGE_NOW }] })
    const first = await shed.call("settings.change", SMALL_SET(shed.shed, LARGE_NOW))
    const pressed = await pressCard(shed.daemon, shed.daemon.home, (await settingsCard(shed.daemon, shed.daemon.home)).presses[0]!)
    const stale = await shed.call("settings.change", { garden: shed.shed, changes: [{ id: "roles.builder.models", value: LARGE_NOW, was: LARGE_NOW }] })
    const read = await readRoles(shed)
    await shed.daemon.stop()
    expect(unoffered).toEqual(refused("invalid", "Builder's models cannot run lamp-huge: the builder runs on lamp, which offers Lamp small (lamp-small) and Lamp large (lamp-large), so nothing was changed") as never)
    expect(defaulted).toEqual(refused("invalid", "Builder's models name the program's default with effort null, since the default runs at its own default effort, so nothing was changed") as never)
    expect([first.kind, pressed.kind, stale]).toEqual(["done", "done", refused("invalid", "Builder's models changed since it was read, so nothing was changed: read it again with settings.read")] as never)
    expect(runOf(read, "builder")?.models.now).toEqual([{ model: "lamp-small", effort: "high" }])
  })

  test("a head's change of the builder's accounts to a program offering none of its models is refused naming what it offers; one to a program offering them waits on the card, which names the models it will run there, and the press moves the next builder's start onto that account", async () => {
    const shed = await lampShed()
    await readRoles(shed)
    const own = [{ program: "lamp", account: { kind: "own" } }]
    const moved = [{ program: "wick", account: { kind: "own" } }]
    const offersNone = await shed.call("settings.change", { garden: shed.shed, changes: [{ id: "roles.builder.accounts", value: [{ program: "stand-in", account: { kind: "own" } }], was: own }] })
    const proposed = await shed.call("settings.change", { garden: shed.shed, changes: [{ id: "roles.builder.accounts", value: moved, was: own }] })
    const before = runOf(await readRoles(shed), "builder")?.accounts.now
    const card = await settingsCard(shed.daemon, shed.daemon.home)
    const pressed = await pressCard(shed.daemon, shed.daemon.home, card.presses[0]!)
    const after = runOf(await readRoles(shed), "builder")?.accounts
    await startUnder(shed.daemon, "builder", shed.shed)
    const launched = await until(async () => shed.daemon.program.launches(), (all) => all.some((one) => String(one.route.program) === "wick"))
    await shed.daemon.stop()
    expect(offersNone).toEqual(refused("invalid", "Builder's accounts cannot be stand-in · The machine's own sign-in: stand-in offers none of the builder's models (Lamp large · default effort), it offers nothing, so nothing was changed") as never)
    expect([proposed, before]).toEqual([done("proposed", SETTINGS_PROPOSED), own] as never)
    expect(card.words).toEqual(["Change in Shed reviews:\n\n- **Builder's accounts**: wick · The machine's own sign-in, running Lamp large · default effort (now lamp · The machine's own sign-in)"])
    expect([pressed.kind, after?.now, after?.from]).toEqual(["done", moved, "Shed reviews"] as never)
    expect([launched.at(-1)?.route.program, launched.at(-1)?.route.credential, launched.at(-1)?.route.model]).toEqual([ProgramName.spelled("wick"), { kind: "own" }, ModelId.spelled("lamp-large")] as never)
  })

  test("a role whose accounts run on devbox is offered devbox's programs and models, asked of devbox; with devbox silent, the read says so and a set is refused naming devbox, never offering this machine's list in its place, though a program here offers another list", async () => {
    const pair = await linkedPairOn(await realRolesCode(), BUILT_THREE, FAKE_REPO, "yolo", "dialing")
    const home = await homeOf(pair.home)
    pair.far().program.offer({ kind: "listed", models: [LAMP_SMALL, LAMP_LARGE] })
    pair.home.program.offer({ kind: "listed", models: [LAMP_TINY] })
    const lampOnDevbox = { name: "lamp", kind: "claude-code", machine: "devbox", executable: "/programs/lamp", on: true }
    const wickHere = { name: "wick", kind: "claude-code", machine: "local", executable: "/programs/lamp", on: true }
    const far: Json = { kind: "accounts", name: "Far", applies: { kind: "roles", roles: ["builder"] }, start: "far", cards: [lampCard("far", { kind: "own" })], lines: [] }
    await rpcAnswer(pair.home, "settings.write", pair.home.app, { tendy: home, id: "programs", path: [], value: [...(STAND_IN_PROGRAMS as readonly Json[]), wickHere, lampOnDevbox] })
    await rpcAnswer(pair.home, "settings.write", pair.home.app, { tendy: home, id: "models.ladders", path: [], value: [...(STAND_IN_LADDERS as readonly Json[]), far] })
    pair.home.program.play([{ kind: "say", text: "hello" }])
    await rpc(pair.home, "tendies.say", pair.home.app, { tendy: home, words: "hello", id: sayOf("hello"), goes: "now", files: [] })
    await until(() => rowsOf(pair.home, home), (rows) => rows.some((row) => row.kind === "agent"))
    const token = tendyToken(pair.home, pair.home.program.launches().length - 1)
    const call = (name: string, input: Json): Promise<Answer> => rpcAnswer(pair.home, "tools.call", token, { call: name, input })
    const devbox = (read: RolesRead) => read.machines.find((one) => one.machine === "devbox")
    const read = rolesRead(await until(() => call("settings.read", { garden: home }), (seen) => JSON.stringify(devbox(rolesRead(seen)) ?? null).includes("lamp-small")))
    const tiny = await call("settings.change", { garden: home, changes: [{ id: "roles.builder.models", value: [{ model: "lamp-tiny", effort: null }], was: runOf(read, "builder")?.models.now ?? null }] })
    const set = await call("settings.change", { garden: home, changes: [{ id: "roles.builder.models", value: [{ model: "lamp-small", effort: null }], was: runOf(read, "builder")?.models.now ?? null }] })
    const was = runOf(read, "builder")?.models.now ?? null
    await pair.cut()
    const silent = rolesRead(await until(() => call("settings.read", { garden: home }), (seen) => devbox(rolesRead(seen)) !== undefined && "unanswered" in devbox(rolesRead(seen))!))
    const unset = await call("settings.change", { garden: home, changes: [{ id: "roles.builder.models", value: LARGE_NOW, was }] })
    await pair.stop()
    expect(devbox(read)).toEqual({
      machine: "devbox",
      programs: [
        { program: "stand-in-devbox", name: "stand-in-devbox", on: true, models: [], accounts: [{ kind: "own" }] },
        { program: "lamp", name: "lamp", on: true, models: [{ id: "lamp-small", name: "Lamp small", efforts: ["low", "high"] }, { id: "lamp-large", name: "Lamp large", efforts: ["high"] }], accounts: [{ kind: "own" }] },
      ],
    } as never)
    expect(read.machines.flatMap((one) => ("programs" in one && one.machine === "local" ? one.programs : [])).find((one) => one.program === "wick")?.models).toEqual([{ id: "lamp-tiny", name: "Lamp tiny", efforts: ["low"] }] as never)
    expect(tiny).toEqual(refused("invalid", "Builder's models cannot run lamp-tiny: the builder runs on lamp, which offers Lamp small (lamp-small) and Lamp large (lamp-large), so nothing was changed") as never)
    expect(set).toEqual(done("proposed", SETTINGS_PROPOSED) as never)
    expect(devbox(silent)).toEqual({ machine: "devbox", unanswered: "nothing is offered from devbox until it answers: the link to devbox is down, so it got no answer" } as never)
    expect(unset).toEqual(refused("invalid", "Builder's models cannot be chosen now: nothing is offered from devbox until it answers: the link to devbox is down, so it got no answer, so nothing was changed") as never)
  })
})

describe("a garden's repository, chosen by a Tendy among those its machine holds", () => {
  const of = (seen: Data["repositories"], garden: TendyId) => seen.find((one) => one.garden === garden) ?? null

  test("a Tendy reads the repositories its machine holds and chooses one for a garden it started, which then works in it; one not held is refused with the list", async () => {
    const daemon = await keeperDaemon(null)
    const home = await homeOf(daemon)
    await rpc(daemon, "settings.write", daemon.app, { tendy: home, id: "repository", path: [], value: daemon.remote })
    const lead = await startUnder(daemon, "reader", home)
    const call = (name: string, input: Json): Promise<Answer> => rpcAnswer(daemon, "tools.call", tendyToken(daemon, 0), { call: name, input })
    const held = await call("garden.repositories", {})
    const inside = startedBy(await call("garden.start", { role: "reader", parent: lead, name: "Mossfield", brief: "read it", machine: null, route: null, once: null }))
    const off = await call("garden.chooseRepository", { garden: "Mossfield", repository: "/work/quillworth" })
    const chosen = await call("garden.chooseRepository", { garden: "Mossfield", repository: daemon.remote })
    const seen = (await firstData(daemon)).data.repositories
    await daemon.stop()
    expect([held, off, chosen.kind]).toEqual([
      { kind: "done", done: { held: [daemon.remote], works: daemon.remote, from: "above" } },
      { kind: "refused", refusal: { kind: { kind: "invalid" }, why: `"/work/quillworth" is not a repository this machine holds: name one of ${daemon.remote}` } },
      "done",
    ] as never)
    expect(of(seen, inside!)).toEqual({ garden: inside, repository: daemon.remote, from: { kind: "chosen", at: inside }, above: { kind: "chosen", at: home } } as never)
    expect(of(seen, lead)?.from).toEqual({ kind: "chosen", at: home } as never)
  })

  test("a garden the person gave a repository of its own, and Home, are never chosen for by a Tendy: each is refused naming what it works in, and the person's choice stands", async () => {
    const daemon = await keeperDaemon(null)
    const home = await homeOf(daemon)
    await rpc(daemon, "settings.write", daemon.app, { tendy: home, id: "repository", path: [], value: daemon.remote })
    const lead = await startUnder(daemon, "reader", home)
    await rpc(daemon, "settings.write", daemon.app, { tendy: lead, id: "repository", path: [], value: "/work/orchard" })
    const leadName = await nameOn(daemon, lead)
    const over = await rpcAnswer(daemon, "tools.call", tendyToken(daemon, 0), { call: "garden.chooseRepository", input: { garden: "own", repository: daemon.remote } })
    daemon.program.play([{ kind: "say", text: "hello" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy: home, words: "hello", id: sayOf("hello"), goes: "now", files: [] })
    await until(() => rowsOf(daemon, home), (rows) => rows.some((row) => row.kind === "agent"))
    const atHome = await rpcAnswer(daemon, "tools.call", tendyToken(daemon, daemon.program.launches().length - 1), { call: "garden.chooseRepository", input: { garden: "own", repository: "/work/orchard" } })
    const seen = (await firstData(daemon)).data.repositories
    await daemon.stop()
    expect([over, atHome]).toEqual([
      refused("denied", `${leadName} already works in /work/orchard: changing it is the person's, on ${leadName}'s board`),
      refused("denied", `Home works in ${daemon.remote}: changing it is the person's, on Home's board`),
    ] as never)
    expect([of(seen, lead)?.repository, of(seen, home)?.repository]).toEqual(["/work/orchard", daemon.remote])
  })

  test("a listing of the machine's clones that fails is passed on as unreachable, never as a machine that holds none", async () => {
    const daemon = await keeperDaemonOver(null, (repo) => ({ ...repo, clones: async () => ({ kind: "refused", why: "the record of clones cannot be read" }) }))
    const home = await homeOf(daemon)
    await rpc(daemon, "settings.write", daemon.app, { tendy: home, id: "repository", path: [], value: daemon.remote })
    const lead = await startUnder(daemon, "reader", home)
    const call = (name: string, input: Json): Promise<Answer> => rpcAnswer(daemon, "tools.call", tendyToken(daemon, 0), { call: name, input })
    await call("garden.start", { role: "reader", parent: lead, name: "Mossfield", brief: "read it", machine: null, route: null, once: null })
    const listed = await call("garden.repositories", {})
    const chose = await call("garden.chooseRepository", { garden: "Mossfield", repository: daemon.remote })
    await daemon.stop()
    const unreachable = refused("unreachable", "the repositories this machine holds cannot be listed: the record of clones cannot be read")
    expect([lead !== null, listed, chose]).toEqual([true, unreachable, unreachable] as never)
  })
})

const WORK = "file:///work/orchard.git"

const holding = (onHome: boolean, onFar: boolean): RepoOf => (_world, _under, machine) => {
  const repo = fakeRepo()
  if (machine.kind === "linked" ? onFar : onHome) {
    repo.serve(parseRemote(WORK) as Remote)
    void repo.ensure(parseRemote(WORK) as Remote, null)
  }
  return repo
}

const SAT_AT = "the machine you sit at"

const farGardenCode = async (): Promise<string> => {
  const code = await scratch()
  await cp(ACCEPTANCE, code, { recursive: true })
  await cp(GARDEN_TOOL, `${code}/toolkits/garden`, { recursive: true })
  await writeFile(`${code}/roles/keeper.ts`, KEEPER.replace('tools: ["push.push", "push.squash"]', "tools: []"))
  return code
}

type HomeTendy = { readonly pair: Severable; readonly home: TendyId; readonly call: (name: string, input: Json) => Promise<Answer> }

const homeTendyOn = async (repos: RepoOf): Promise<HomeTendy> => {
  const pair = await linkedPairOn(await farGardenCode(), (under) => realBuild(`${under}/builds`, SDK), repos, "yolo", "dialing")
  const home = await homeOf(pair.home)
  pair.home.program.play([{ kind: "say", text: "hello" }])
  await rpc(pair.home, "tendies.say", pair.home.app, { tendy: home, words: "hello", id: sayOf("hello"), goes: "now", files: [] })
  await until(() => rowsOf(pair.home, home), (rows) => rows.some((row) => row.kind === "agent"))
  const token = tendyToken(pair.home, pair.home.program.launches().length - 1)
  return { pair, home, call: (name, input) => rpcAnswer(pair.home, "tools.call", token, { call: name, input }) }
}

const ONE_OFF = "One-off tickets"

const oneOffStart = (home: TendyId, machine: string | null): Json => ({ role: "gardener", parent: home, name: ONE_OFF, brief: '"a garden for one-off tickets, on the other machine, on the work repository"', machine, route: null, once: null })

describe("a garden asked for from Home stands on the machine that holds its repository", () => {
  test("Home's Tendy reads the machines, starts the garden on the one that holds the repository, chooses it there, and the garden's Tendy starts a worker in it, with no ask", async () => {
    const { pair, home, call } = await homeTendyOn(holding(false, true))
    const machines = await call("garden.machines", {})
    const garden = startedBy(await call("garden.start", oneOffStart(home, "devbox")))!
    const listed = await listedOn(pair.home, garden)
    await chosen(pair.home, garden, "yolo")
    const chose = await call("garden.chooseRepository", { garden: ONE_OFF, repository: WORK })
    await until(async () => pair.far().program.launches().length, (seen) => seen > 0)
    const farCall = (name: string, input: Json): Promise<Answer> => rpcAnswer(pair.far(), "tools.call", tendyToken(pair.far(), 0), { call: name, input })
    const read = await farCall("garden.repositories", {})
    const fromThere = await farCall("garden.machines", {})
    const worker = startedBy(await farCall("garden.start", { role: "keeper", parent: garden, name: "Draft pull request", brief: '"build on the draft pull request"', machine: null, route: null, once: null }))
    const launched = await until(async () => pair.far().program.launches(), (seen) => seen.length > 1)
    const asks = [(await firstData(pair.home)).data.asks, (await firstData(pair.far())).data.asks]
    await pair.stop()
    expect(machines).toEqual(done("machines", [{ kind: "answers", name: SAT_AT, machine: "local", yours: true, held: [] }, { kind: "answers", name: "devbox", machine: "devbox", yours: false, held: [WORK] }]) as never)
    expect([listed.find((one) => one.id === garden)?.machine, chose]).toEqual(["devbox", done("chosen", WORK)] as never)
    expect(read).toEqual({ kind: "done", done: { held: [WORK], works: WORK, from: "own" } } as never)
    expect(fromThere).toEqual(done("machines", [{ kind: "answers", name: "devbox", machine: "devbox", yours: true, held: [WORK] }, { kind: "answers", name: SAT_AT, machine: "local", yours: false, held: [] }]) as never)
    expect([worker !== null, launched[1]!.cwd.includes("worktrees"), asks]).toEqual([true, true, [[], []]])
  })

  test("a machine that does not answer is listed with why, never left out", async () => {
    const { pair, call } = await homeTendyOn(holding(false, true))
    await pair.stopFar()
    await until(async () => await rpcAnswer(pair.home, "machines.links", pair.home.app, {}), (seen) => seen[0]?.link.kind !== "connected")
    const machines = await call("garden.machines", {})
    await pair.stop()
    const rows = (machines.kind === "done" ? machines.done.machines : []) as readonly { readonly kind: string; readonly name: string; readonly why: string }[]
    expect(rows.map((one) => [one.kind, one.name, one.kind === "silent" ? one.why.length > 0 : true])).toEqual([["answers", SAT_AT, true], ["silent", "devbox", true]])
  })

  test("a repository both machines hold is listed on each", async () => {
    const { pair, call } = await homeTendyOn(holding(true, true))
    const machines = await call("garden.machines", {})
    await pair.stop()
    expect(machines).toEqual(done("machines", [{ kind: "answers", name: SAT_AT, machine: "local", yours: true, held: [WORK] }, { kind: "answers", name: "devbox", machine: "devbox", yours: false, held: [WORK] }]) as never)
  })

  test("a repository neither machine holds is refused for a garden on the other machine, in words that say what is held where, and nothing is chosen", async () => {
    const { pair, home, call } = await homeTendyOn(holding(false, false))
    const garden = startedBy(await call("garden.start", oneOffStart(home, "devbox")))!
    await listedOn(pair.home, garden)
    const chose = await call("garden.chooseRepository", { garden: ONE_OFF, repository: WORK })
    const seen = (await firstData(pair.home)).data.repositories.find((one) => one.garden === garden)?.repository ?? ""
    await pair.stop()
    expect([chose, seen]).toEqual([refused("invalid", `devbox holds no repository yet, so ${JSON.stringify(WORK)} cannot be named: the person chooses one on a garden's board; garden.machines answers what each machine holds`), ""] as never)
  })

  for (const [held, on, mine] of [["the other machine", "devbox", true], ["the machine the person sits at", "local", false]] as const) {
    test(`with Home on the other machine and the repository held only on ${held}, Home's Tendy reads the machines from there, starts the garden on ${held} and chooses its repository there, with no ask`, async () => {
      const pair = await linkedPairOn(await farGardenCode(), (under) => realBuild(`${under}/builds`, SDK), holding(!mine, mine), "yolo", "devbox")
      const home = await homeOf(pair.home)
      pair.far().program.play([{ kind: "say", text: "hello" }])
      await rpc(pair.home, "tendies.say", pair.home.app, { tendy: home, words: "hello", id: sayOf("hello"), goes: "now", files: [] })
      await until(async () => pair.far().program.launches().length, (seen) => seen > 0)
      const token = tendyToken(pair.far(), pair.far().program.launches().length - 1)
      const call = (name: string, input: Json): Promise<Answer> => rpcAnswer(pair.far(), "tools.call", token, { call: name, input })
      const machines = await call("garden.machines", {})
      const garden = startedBy(await call("garden.start", oneOffStart(home, on)))!
      const listed = await listedOn(pair.home, garden)
      const chose = await call("garden.chooseRepository", { garden: ONE_OFF, repository: WORK })
      const asks = (await firstData(pair.home)).data.asks
      await pair.stop()
      expect(machines).toEqual(done("machines", [{ kind: "answers", name: "devbox", machine: "devbox", yours: true, held: mine ? [WORK] : [] }, { kind: "answers", name: SAT_AT, machine: "local", yours: false, held: mine ? [] : [WORK] }]) as never)
      expect([listed.find((one) => one.id === garden)?.machine, chose, asks]).toEqual([on, done("chosen", WORK), []] as never)
    })
  }

  test("a role that does not hold the machines read is refused it", async () => {
    const pair = await linkedPair("yolo")
    const { token } = await farBuilder(pair, "yolo")
    const answer = await rpcAnswer(pair.far(), "tools.call", token, { call: "garden.machines", input: {} })
    await pair.stop()
    expect(answer.kind).toBe("refused")
  })
})

const missing = (path: string): Promise<boolean> => stat(path).then(() => false, () => true)

describe("a role whose Tendies work in a worktree, on real git through the daemon's socket", () => {
  test("not chosen, a start is refused naming the garden's board; a value that is not a remote is refused before it is kept, and empty text clears, so Home has none chosen", async () => {
    const daemon = await keeperDaemon(null)
    const home = await homeOf(daemon)
    const start = await rpc(daemon, "tendies.start", daemon.app, { name: null, role: "keeper", parent: home, brief: "", machine: "local", route: null, once: null })
    const typo = await rpc(daemon, "settings.write", daemon.app, { tendy: home, id: "repository", path: [], value: "the shelf" })
    const cleared = await rpc(daemon, "settings.write", daemon.app, { tendy: home, id: "repository", path: [], value: "" })
    const listed = await rpc(daemon, "settings.list", daemon.app, {})
    await daemon.stop()
    expect(start.body).toEqual({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: "Home has no repository chosen, and a keeper works in a worktree of one: choose the repository on Home's board, then start it again" } })
    expect(typo.body).toEqual({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: '"the shelf" is not a repository git can fetch: name a folder from the root, like /Users/you/code, or the address git fetches it from' } })
    expect([kindOfBody(cleared.body), listedOf(listed.body).find(([id]) => id === "repository")]).toEqual(["done", ["repository", "", false]])
    expect(daemon.program.launches()).toEqual([])
  })

  test("the data stream carries each garden's repository and where it was chosen: none at first, then Home's, read in the garden below, then that garden's own, and once that is written empty, Home's again", async () => {
    const daemon = await keeperDaemon(null)
    const home = await homeOf(daemon)
    const before = (await firstData(daemon)).data.repositories
    await rpc(daemon, "settings.write", daemon.app, { tendy: home, id: "repository", path: [], value: daemon.remote })
    const keeper = await startUnder(daemon, "keeper", home)
    const inherited = (await firstData(daemon)).data.repositories
    const written = await rpc(daemon, "settings.write", daemon.app, { tendy: keeper, id: "repository", path: [], value: "/work/own" })
    const own = (await firstData(daemon)).data.repositories
    const emptied = await rpc(daemon, "settings.write", daemon.app, { tendy: keeper, id: "repository", path: [], value: "" })
    const again = (await firstData(daemon)).data.repositories
    await daemon.stop()
    const of = (seen: Data["repositories"], garden: TendyId) => seen.find((one) => one.garden === garden) ?? null
    expect([of(before, home), kindOfBody(written.body)]).toEqual([{ garden: home, repository: "", from: { kind: "default" }, above: { kind: "default" } }, "done"])
    expect([of(inherited, home), of(inherited, keeper)]).toEqual([
      { garden: home, repository: daemon.remote, from: { kind: "chosen", at: home }, above: { kind: "default" } },
      { garden: keeper, repository: daemon.remote, from: { kind: "chosen", at: home }, above: { kind: "chosen", at: home } },
    ])
    expect(of(own, keeper)).toEqual({ garden: keeper, repository: "/work/own", from: { kind: "chosen", at: keeper }, above: { kind: "chosen", at: home } })
    expect([kindOfBody(emptied.body), of(again, keeper)]).toEqual(["done", { garden: keeper, repository: daemon.remote, from: { kind: "chosen", at: home }, above: { kind: "chosen", at: home } }])
  })

  test("chosen, a Tendy is launched in a worktree on a branch named for it, pushes its own branch to the remote, and ended with a commit unpushed it is archived and its folder is gone", async () => {
    const daemon = await keeperDaemon(null)
    const home = await homeOf(daemon)
    const chosen = await rpc(daemon, "settings.write", daemon.app, { tendy: home, id: "repository", path: [], value: daemon.remote })
    const tendy = await startUnder(daemon, "keeper", home)
    const cwd = daemon.program.launches()[0]!.cwd
    const branch = await git(["rev-parse", "--abbrev-ref", "HEAD"], cwd)
    await writeFile(join(cwd, "shelf.txt"), "jam\n")
    await git(["add", "shelf.txt"], cwd)
    await git(["commit", "--quiet", "-m", "jam on the shelf"], cwd)
    const pushedCommit = await git(["rev-parse", "HEAD"], cwd)
    const pushed = await rpc(daemon, "tools.call", tendyToken(daemon, 0), { call: "push.push", input: { branch: tendy } })
    const hosting = await rpc(daemon, "tendies.hosting", daemon.app, { tendy })
    await git(["commit", "--quiet", "--allow-empty", "-m", "not pushed yet"], cwd)
    const unpushed = await git(["rev-parse", "HEAD"], cwd)
    const ended = await rpc(daemon, "tendies.end", daemon.app, { tendy, why: "done" })
    const gone = await missing(cwd)
    await daemon.stop()
    expect([kindOfBody(chosen.body), cwd, branch, pushed.body, (hosting.body as { worktree: boolean }).worktree]).toEqual(["done", `${daemon.root}/${tendy}`, tendy, { kind: "done", done: { pushed: `refs/heads/${tendy}` } }, true])
    expect(await git(["--git-dir", daemon.bare, "rev-parse", `refs/heads/${tendy}`], daemon.under)).toBe(pushedCommit)
    expect([kindOfBody(ended.body), await git(["--git-dir", daemon.bare, "rev-parse", `refs/tend/archive/${tendy}/${tendy}`], daemon.under), gone]).toEqual(["done", unpushed, true])
  })

  test("a worktrees root the module refuses stops the daemon at start in the module's own words", async () => {
    const under = await scratch()
    const runtime = createDaemonRuntime()
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, realWorld())
    const composed = await compose({ world: realWorld(), mcpSecretCarrier: NO_SECRET_CARRIED, runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: imported, report: () => {}, repo: fakeRepo(), worktrees: `${under}/.hidden/worktrees`, holder: HOLDER, machine: UNTOLD, under, code: ACCEPTANCE, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(realWorld()).diagnostics })
    await runtime.dispose()
    expect(composed).toEqual({ kind: "refused", why: `the worktree root ${JSON.stringify(`${under}/.hidden/worktrees`)} has a dot-folder segment, so ignore rules a repository writes for its own tree (.local/, .cache/) would match its worktrees' paths` })
    expect(await missing(`${under}/state`)).toBe(true)
  })

  test("a worktree left by a daemon that died before it kept its Tendy is swept when the daemon opens", async () => {
    const orphan = TendyId.spelled("t-orphan")
    const daemon = await keeperDaemon(orphan)
    const swept = await until(async () => missing(`${daemon.root}/${orphan}`), (gone) => gone)
    await daemon.stop()
    expect(swept).toBe(true)
  })

  test("the list of known repositories holds the repository and not the Tendy's worktree, while browsing the worktrees folder still lists it", async () => {
    const daemon = await keeperDaemon(null)
    const home = await homeOf(daemon)
    await rpc(daemon, "settings.write", daemon.app, { tendy: home, id: "repository", path: [], value: daemon.bare })
    const tendy = await startUnder(daemon, "keeper", home)
    const listed = await rpc(daemon, "folders.list", daemon.app, { on: { kind: "machine", machine: "local" }, at: daemon.root })
    await daemon.stop()
    expect([listed.status, listed.body]).toEqual([200, { at: daemon.root, folders: [tendy], known: [daemon.bare] }])
  })
})

const keeperCode = async (): Promise<string> => {
  const code = await scratch()
  await cp(ACCEPTANCE, code, { recursive: true })
  await writeFile(`${code}/toolkits/push.ts`, await readFile(resolve(import.meta.dir, "../../../toolkits/push/index.ts"), "utf8"))
  await writeFile(`${code}/roles/keeper.ts`, KEEPER)
  return code
}

const GIT_REPOS: RepoOf = (world, under) => gitRepo(world, `${under}/repos`, () => [["PATH", GIT_PATH]], GITHUB, "the bench machine")

const keeperPair = async (): Promise<Severable> => linkedPairOn(await keeperCode(), (under) => realBuild(`${under}/builds`, SDK), GIT_REPOS, "yolo", "dialing")

const startKeeper = async (pair: Pair, parent: TendyId): Promise<Answer> => await rpcAnswer(pair.home, "tendies.start", pair.home.app, { name: null, role: "keeper", parent, brief: "", machine: "devbox", route: null, once: null })

const startedOnceRead = (pair: Pair, parent: TendyId): Promise<Answer> => until(() => startKeeper(pair, parent), (answer) => answer.kind === "done")

const clonesIn = async (under: string): Promise<number> => (await readdir(`${under}/repos`).catch(() => [])).filter((name) => name.endsWith(".git")).length

describe("a role whose Tendies work in a worktree, started on devbox through Home", () => {
  test("not chosen at Home, the start is refused on devbox, which reads Home's settings, naming Home, and devbox launches nothing; chosen at Home, devbox launches it in a worktree on its own disk, on a branch named for it, and only devbox clones", async () => {
    const pair = await keeperPair()
    const home = await homeOf(pair.home)
    const unchosen = await startKeeper(pair, home)
    const launchedBefore = pair.far().program.launches().length
    const remote = `file://${await bareRemote(await scratch())}`
    await rpc(pair.home, "settings.write", pair.home.app, { tendy: home, id: "repository", path: [], value: remote })
    const tendy = startedBy(await startedOnceRead(pair, home))
    const cwds = pair.far().program.launches().map((plan) => plan.cwd)
    const branch = cwds.length === 1 ? await git(["rev-parse", "--abbrev-ref", "HEAD"], cwds[0]!) : null
    const clones = [await clonesIn(pair.home.under), await clonesIn(pair.far().under)]
    const homeLaunches = pair.home.program.launches().length
    await pair.stop()
    expect(unchosen).toEqual({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: "Home has no repository chosen, and a keeper works in a worktree of one: choose the repository on Home's board, then start it again" } })
    expect([launchedBefore, homeLaunches, clones]).toEqual([0, 0, [0, 1]])
    expect([cwds, branch]).toEqual([[`${pair.far().under}/worktrees/${tendy}`], tendy])
  })

  test("a start sent to devbox right after the repository is written at Home, as the Spawn dialog sends it, is started at once: devbox reads Home's change before it runs the start", async () => {
    const pair = await keeperPair()
    const home = await homeOf(pair.home)
    expect((await startKeeper(pair, home)).kind).toBe("refused")
    const remote = `file://${await bareRemote(await scratch())}`
    const written = await rpc(pair.home, "settings.write", pair.home.app, { tendy: home, id: "repository", path: [], value: remote })
    const started = await startKeeper(pair, home)
    await pair.stop()
    expect([kindOfBody(written.body), started.kind]).toEqual(["done", "done"])
  })

  test("Home's data stream carries the repository of a garden hosted on devbox: Home's, read through it, then the one written for that garden, chosen there", async () => {
    const pair = await keeperPair()
    const home = await homeOf(pair.home)
    const remote = `file://${await bareRemote(await scratch())}`
    await rpc(pair.home, "settings.write", pair.home.app, { tendy: home, id: "repository", path: [], value: remote })
    const far = await startOn(pair.home, home, "devbox", "yolo")
    const of = (seen: Data["repositories"]) => seen.find((one) => one.garden === far) ?? null
    const inherited = of(await until(async () => (await firstData(pair.home)).data.repositories, (seen) => of(seen)?.repository === remote))
    const written = await rpc(pair.home, "settings.write", pair.home.app, { tendy: far, id: "repository", path: [], value: "/work/own" })
    const own = of(await until(async () => (await firstData(pair.home)).data.repositories, (seen) => of(seen)?.repository === "/work/own"))
    await pair.stop()
    expect([inherited, kindOfBody(written.body), own]).toEqual([
      { garden: far, repository: remote, from: { kind: "chosen", at: home }, above: { kind: "chosen", at: home } },
      "done",
      { garden: far, repository: "/work/own", from: { kind: "chosen", at: far }, above: { kind: "chosen", at: home } },
    ])
  })

  test("chosen at a garden under Home and not at Home, a keeper started under that garden on devbox works in that garden's repository", async () => {
    const pair = await keeperPair()
    const home = await homeOf(pair.home)
    const lead = await startOn(pair.home, home, "local", "yolo")
    const bare = await bareRemote(await scratch())
    await rpc(pair.home, "settings.write", pair.home.app, { tendy: lead, id: "repository", path: [], value: `file://${bare}` })
    const atHome = await startKeeper(pair, home)
    const tendy = startedBy(await startedOnceRead(pair, lead))
    const cwd = pair.far().program.launches().map((plan) => plan.cwd).find((one) => one.endsWith(`/${tendy}`)) ?? null
    const head = cwd === null ? null : await git(["rev-parse", "HEAD"], cwd)
    await pair.stop()
    expect([atHome.kind, tendy !== null, cwd]).toEqual(["refused", true, `${pair.far().under}/worktrees/${tendy}`])
    expect(head).toBe(await git(["--git-dir", bare, "rev-parse", "refs/heads/main"], pair.home.under))
  })

  test("a keeper on devbox pushes through its program with Home's daemon gone: devbox runs the call and its git pushes its branch to the remote, another branch is refused by devbox, a squash answers its one commit, and Home never clones", async () => {
    const pair = await keeperPair()
    const home = await homeOf(pair.home)
    const bare = await bareRemote(await scratch())
    await rpc(pair.home, "settings.write", pair.home.app, { tendy: home, id: "repository", path: [], value: `file://${bare}` })
    await rpc(pair.home, "settings.write", pair.home.app, { tendy: home, id: "gate.safety", path: [], value: "yolo" })
    const tendy = startedBy(await startedOnceRead(pair, home))!
    await listedOn(pair.home, tendy)
    const cwd = pair.far().program.launches()[0]!.cwd
    const token = tendyToken(pair.far(), 0)
    await writeFile(join(cwd, "shelf.txt"), "jam\n")
    await git(["add", "shelf.txt"], cwd)
    await git(["commit", "--quiet", "-m", "jam on the shelf"], cwd)
    await git(["commit", "--quiet", "--allow-empty", "-m", "and a label"], cwd)
    const first = await git(["rev-parse", "HEAD"], cwd)
    const homeClones = await clonesIn(pair.home.under)
    await pair.home.stop()
    const pushed = await rpc(pair.far(), "tools.call", token, { call: "push.push", input: { branch: tendy } })
    const landed = await git(["--git-dir", bare, "rev-parse", `refs/heads/${tendy}`], pair.home.under)
    const other = await rpc(pair.far(), "tools.call", token, { call: "push.push", input: { branch: "main" } })
    const squashed = await rpc(pair.far(), "tools.call", token, { call: "push.squash", input: { base: "main", message: "the shelf, stocked" } })
    const after = await git(["rev-parse", "HEAD"], cwd)
    const commits = await git(["rev-list", "--count", `${await git(["--git-dir", bare, "rev-parse", "refs/heads/main"], pair.home.under)}..HEAD`], cwd)
    const clones = [homeClones, await clonesIn(pair.far().under)]
    await pair.stopFar()
    expect([pushed.body, landed]).toEqual([{ kind: "done", done: { pushed: `refs/heads/${tendy}` } }, first])
    expect(other.body).toEqual({ kind: "refused", refusal: { kind: { kind: "denied" }, why: `this worktree may push only refs/heads/${tendy}, the branch it holds, not refs/heads/main` } })
    expect([squashed.body, after !== first, commits, clones]).toEqual([{ kind: "done", done: { squashed: after } }, true, "1", [0, 1]])
  })
})

describe("the archive across machines: a keeper that worked in a worktree on devbox, ended, restored and forgotten through Home", () => {
  const PAGED = "# Plan\n\nShip on Friday."
  const PLAN = PageId.spelled("plan")
  const PAGE_READ = { revision: 1, body: { kind: "markdown", markdown: PAGED } }

  const archiveCode = async (): Promise<string> => {
    const code = await keeperCode()
    await boardBeside(code)
    await writeFile(`${code}/toolkits/reach.ts`, REACH_TOOL)
    await writeFile(`${code}/roles/keeper.ts`, KEEPER.replace(`tools: ["push.push", "push.squash"]`, `tools: ["push.push", "push.squash", "board.page", "reach.propose"]`))
    return code
  }

  type Kept = { readonly pair: Severable; readonly code: string; readonly home: TendyId; readonly keeper: TendyId; readonly name: string }

  const archivedOn = async (daemon: Daemon): Promise<readonly ArchivedLine[]> => await rpcAnswer(daemon, "tendies.archived", daemon.app, {})

  const keptOn = async (parentOf: (pair: Pair, home: TendyId) => Promise<TendyId>): Promise<Kept> => {
    const code = await archiveCode()
    const pair = await linkedPairOn(code, (under) => realBuild(`${under}/builds`, SDK), GIT_REPOS, "yolo", "dialing")
    const home = await homeOf(pair.home)
    const bare = await bareRemote(await scratch())
    await rpc(pair.home, "settings.write", pair.home.app, { tendy: home, id: "repository", path: [], value: `file://${bare}` })
    await rpc(pair.home, "settings.write", pair.home.app, { tendy: home, id: "gate.safety", path: [], value: "yolo" })
    const keeper = startedBy(await startedOnceRead(pair, await parentOf(pair, home)))!
    await listedOn(pair.home, keeper)
    const paged = await rpcAnswer(pair.far(), "tools.call", tendyToken(pair.far(), 0), { call: "board.page", input: { region: "canvas", page: PLAN, markdown: PAGED } })
    const proposed = await rpcAnswer(pair.far(), "tools.call", tendyToken(pair.far(), 0), { call: "reach.propose", input: {} })
    const locked = await rpc(pair.home, "boards.lock", pair.home.app, { board: { kind: "tendy", tendy: keeper } })
    expect([paged.kind, proposed.kind, locked.body]).toEqual(["done", "done", { kind: "changed" }])
    return { pair, code, home, keeper, name: await nameOn(pair.home, keeper) }
  }

  const endedThroughHome = async (kept: Kept): Promise<readonly ArchivedLine[]> => {
    const ended = await rpc(kept.pair.home, "tendies.end", kept.pair.home.app, { tendy: kept.keeper, why: "the shelf is stocked" })
    expect(kindOfBody(ended.body)).toBe("done")
    return until(() => archivedOn(kept.pair.home), (lines) => lines.some((one) => one.id === kept.keeper))
  }

  const lineOf = (lines: readonly ArchivedLine[], tendy: TendyId) => {
    const line = lines.find((one) => one.id === tendy)
    return line === undefined ? null : [line.name, String(line.role), line.parent, line.why, line.endedBy.kind, line.kept]
  }

  const reopenedHome = async (kept: Kept): Promise<Daemon> => {
    await kept.pair.home.stop()
    const nowhere: ThisMachine = { kind: "dialing", far: { kind: "told", far: FAR_COMMAND, reach: () => socketPipe(`${kept.pair.home.under}/nowhere.sock`) } }
    return daemonOf(await composedWith(kept.code, (under) => realBuild(`${under}/builds`, SDK), GIT_REPOS, nowhere, kept.pair.home.under, kept.pair.reports, kept.pair.clock), kept.pair.home.under)
  }

  test("ended through Home, it is in Home's archive with its role and the garden it grew in, as devbox lists it, also with the link cut and after Home is reopened on the same folder, where it still reads as ended", async () => {
    const kept = await keptOn(async (_pair, home) => home)
    const { pair, keeper, home, name } = kept
    const archived = lineOf(await endedThroughHome(kept), keeper)
    await pair.stopFar()
    await until(async () => await rpcAnswer(pair.home, "machines.links", pair.home.app, {}), (seen) => seen[0]?.link.kind !== "connected")
    const cut = lineOf(await archivedOn(pair.home), keeper)
    const reopened = await reopenedHome(kept)
    const again = lineOf(await archivedOn(reopened), keeper)
    const said = await rpc(reopened, "tendies.say", reopened.app, { tendy: keeper, words: "still there?", id: sayOf("still there?"), goes: "now", files: [] })
    const page = (await rpc(reopened, "boards.page", reopened.app, { tendy: keeper, page: PLAN })).body
    await reopened.stop()
    const line = [name, "keeper", home, "the shelf is stocked", "person", true]
    expect([archived, cut, again]).toEqual([line, line, line])
    expect([kindOfBody(said.body), whyOfBody(said.body), page]).toEqual(["refused gone", `${name} has ended on devbox`, { error: { kind: "gone", why: `${name} has ended on devbox` } }])
  })

  test("restored through Home it runs on devbox again in its worktree, in the garden it had, with its board and page on devbox as they were, shown through Home", async () => {
    const kept = await keptOn(async (_pair, home) => home)
    const { pair, keeper, home } = kept
    const boardOf = (data: Data) => data.tendies.find((one) => one.id === keeper)?.board
    const locked = JSON.stringify(boardOf((await firstData(pair.far())).data))
    const boardBefore = boardOf((await until(() => firstData(pair.home), (seen) => JSON.stringify(boardOf(seen.data)) === locked)).data)
    await endedThroughHome(kept)
    const launches = pair.far().program.launches().length
    const restored = await rpc(pair.home, "tendies.restore", pair.home.app, { tendy: keeper })
    const lines = await until(() => linesOf(pair.home), (seen) => seen.some((one) => one.id === keeper))
    pair.far().program.play([{ kind: "say", text: "back on the shelf" }])
    const said = await rpc(pair.home, "tendies.say", pair.home.app, { tendy: keeper, words: "back?", id: sayOf("back?"), goes: "now", files: [] })
    const relaunched = pair.far().program.launches().slice(launches)
    const data = (await until(() => firstData(pair.home), (seen) => seen.data.pages.length > 0 && JSON.stringify(boardOf(seen.data)) === JSON.stringify(boardBefore))).data
    const page = (await rpc(pair.home, "boards.page", pair.home.app, { tendy: keeper, page: PLAN })).body
    const archives = [(await archivedOn(pair.home)).map((one) => one.id), (await archivedOn(pair.far())).map((one) => one.id)]
    const homeLaunches = pair.home.program.launches().length
    await pair.stop()
    const line = lines.find((one) => one.id === keeper)!
    expect([restored.body, [line.parent, line.machine, String(line.role)], kindOfBody(said.body)]).toEqual([{ kind: "done", done: { restored: keeper } }, [home, "devbox", "keeper"], "done"])
    expect([relaunched.map((plan) => plan.cwd), homeLaunches, archives]).toEqual([[`${pair.far().under}/worktrees/${keeper}`], 0, [[], []]])
    expect(boardBefore?.template.regions.map((one) => one.id)).toEqual(["canvas", "conversation", "databases"])
    expect([data.tendies.find((one) => one.id === keeper)?.board, data.pages.map((one) => [one.tendy, one.page]), page]).toEqual([boardBefore, [[keeper, PLAN]], PAGE_READ])
  })

  test("with the garden it grew in ended at Home, once devbox lists that end its restore through Home is refused on devbox in today's words and nothing changes there", async () => {
    const kept = await keptOn((pair, home) => startOn(pair.home, home, "local", "yolo"))
    const { pair, keeper, name } = kept
    const lead = (await linesOf(pair.home)).find((one) => one.id === keeper)!.parent!
    const leadName = await nameOn(pair.home, lead)
    await endedThroughHome(kept)
    await rpc(pair.home, "tendies.end", pair.home.app, { tendy: lead, why: "done" })
    await until(() => archivedOn(pair.far()), (lines) => lines.some((one) => one.id === lead))
    const restored = await rpc(pair.home, "tendies.restore", pair.home.app, { tendy: keeper })
    const farArchive = (await archivedOn(pair.far())).map((one) => one.id)
    await pair.stop()
    expect([kindOfBody(restored.body), whyOfBody(restored.body), farArchive]).toEqual(["refused invalid", `${name} grew in ${leadName}, which has ended: restore ${leadName} first`, [lead, keeper]])
  })

  test("forgotten through Home, it leaves both archives: devbox drops its board, draws and comments, and neither document holds a part of it", async () => {
    const kept = await keptOn(async (_pair, home) => home)
    const { pair, keeper } = kept
    const comment: NewComment = { about: { kind: "page", page: PLAN, on: { kind: "page" } }, body: "Which Friday?" }
    await rpc(pair.home, "comments.send", pair.home.app, { letter: { kind: "comments", to: keeper, comments: [comment] }, key: "draft-1" })
    await endedThroughHome(kept)
    const KEYS = [partKey(["boards", keeper]), partKey(["draws", keeper]), partKey(["comments", keeper])]
    const before = [await partsOf(pair.home), await partsOf(pair.far())]
    const forgotten = await rpc(pair.home, "tendies.forget", pair.home.app, { tendy: keeper })
    const homeArchive = await until(async () => (await archivedOn(pair.home)).map((one) => one.id), (ids) => !ids.includes(keeper))
    const farArchive = await until(async () => (await archivedOn(pair.far())).map((one) => one.id), (ids) => !ids.includes(keeper))
    const after = [await partsOf(pair.home), await partsOf(pair.far())]
    const restored = await rpc(pair.home, "tendies.restore", pair.home.app, { tendy: keeper })
    await pair.stop()
    expect([forgotten.body, homeArchive, farArchive]).toEqual([{ kind: "done", done: { forgotten: keeper } }, [], []])
    expect(before.map((held) => KEYS.map((key) => held.includes(key)))).toEqual([[false, false, false], [true, true, true]])
    expect(after.map((held) => held.filter((key) => key.includes(keeper)))).toEqual([[], []])
    expect(kindOfBody(restored.body)).toBe("refused unknown")
  })

  test("a Tendy started and ended on devbox's own socket is in both archives with its role and its parent, newest first, and Home answers a page of it as ended on devbox, with no board of its own", async () => {
    const pair = await linkedPair("yolo")
    const { home, far } = await farBuilder(pair, "yolo")
    const stray = await startOn(pair.far(), far, "devbox", "reviewing")
    await listedOn(pair.home, stray)
    await rpc(pair.far(), "tendies.end", pair.far().app, { tendy: stray, why: "done" })
    await rpc(pair.home, "tendies.end", pair.home.app, { tendy: far, why: "done" })
    const linesIn = (lines: readonly ArchivedLine[]) => lines.map((one) => [one.id, String(one.role), one.parent])
    const homeArchive = linesIn(await until(() => archivedOn(pair.home), (lines) => lines.length === 2))
    const farArchive = linesIn(await archivedOn(pair.far()))
    const page = (await rpc(pair.home, "boards.page", pair.home.app, { tendy: stray, page: PLAN })).body as { readonly error: { readonly kind: string } }
    const parts = await partsOf(pair.home)
    await pair.stop()
    expect([homeArchive, farArchive]).toEqual([[[far, "builder", home], [stray, "builder", far]], [[far, "builder", home], [stray, "builder", far]]])
    expect([page.error.kind, parts.filter((key) => key.includes(stray))]).toEqual(["gone", []])
  })

  test("an ended Tendy's conversation on devbox is read through Home as devbox reads it, page by page, and each line of the archive names the machine that keeps it", async () => {
    const pair = await linkedPair("yolo")
    const { home, far } = await farBuilder(pair, "yolo")
    const local = await startOn(pair.home, home, "local", "yolo")
    pair.far().program.play([{ kind: "say", text: "the shelf is stocked" }])
    await rpc(pair.home, "tendies.say", pair.home.app, { tendy: far, words: "stock the shelf", id: sayOf("stock the shelf"), goes: "now", files: [] })
    await until(() => rowsOf(pair.far(), far), (rows) => rows.some((one) => one.kind === "agent"))
    await rpc(pair.home, "tendies.end", pair.home.app, { tendy: far, why: "done" })
    await rpc(pair.home, "tendies.end", pair.home.app, { tendy: local, why: "done" })
    const lines = await until(() => archivedOn(pair.home), (seen) => seen.some((one) => one.id === far))
    const latest = await rpcAnswer(pair.home, "tendies.transcript", pair.home.app, { tendy: far, at: null })
    const onFar = await rpcAnswer(pair.far(), "tendies.transcript", pair.far().app, { tendy: far, at: null })
    const last = latest.rows.at(-1)!.n
    const before = (await rpc(pair.home, "tendies.transcript", pair.home.app, { tendy: far, at: { kind: "before", row: last } })).body
    const beforeOnFar = await rpcAnswer(pair.far(), "tendies.transcript", pair.far().app, { tendy: far, at: { kind: "before", row: last } })
    const said = await rpc(pair.home, "tendies.say", pair.home.app, { tendy: far, words: "still there?", id: sayOf("still there?"), goes: "now", files: [] })
    await pair.stop()
    expect([latest, before]).toEqual([onFar, beforeOnFar])
    expect(JSON.stringify(latest.rows)).toContain("the shelf is stocked")
    expect(lines.map((one) => [one.id, one.machine])).toEqual([[local, "local"], [far, "devbox"]])
    expect(whyOfBody(said.body)).toBe(`${lines.find((one) => one.id === far)!.name} has ended on devbox`)
  })

  test("a Tendy at Home, beside a keeper on devbox, is archived, restored and forgotten at Home as before, and devbox is never asked", async () => {
    const kept = await keptOn(async (_pair, home) => home)
    const { pair, home } = kept
    const local = await startOn(pair.home, home, "local", "yolo")
    await rpc(pair.home, "tendies.end", pair.home.app, { tendy: local, why: "done" })
    const listed = (await archivedOn(pair.home)).map((one) => [one.id, String(one.role), one.parent])
    await pair.stopFar()
    const restored = await rpc(pair.home, "tendies.restore", pair.home.app, { tendy: local })
    await rpc(pair.home, "tendies.end", pair.home.app, { tendy: local, why: "done again" })
    const forgotten = await rpc(pair.home, "tendies.forget", pair.home.app, { tendy: local })
    const after = (await archivedOn(pair.home)).map((one) => one.id)
    await pair.home.stop()
    expect([listed, restored.body, forgotten.body, after]).toEqual([[[local, "builder", home]], { kind: "done", done: { restored: local } }, { kind: "done", done: { forgotten: local } }, []])
  })
})

describe("from either socket the person starts, restores and forgets a Tendy on either machine, and the machine that runs it judges it", () => {
  const archivedOn = async (daemon: Daemon): Promise<readonly ArchivedLine[]> => await rpcAnswer(daemon, "tendies.archived", daemon.app, {})

  const placedParts = async (pair: Pair): Promise<readonly string[]> => [...(await partsOf(pair.home)), ...(await partsOf(pair.far()))].filter((key) => key.startsWith(partKey(["machines", "placed"])))

  test("from each socket, a Tendy started on the other machine under the root, under a Tendy here and under a Tendy there, and one started on this machine under a Tendy on the other, runs on the machine named; both sockets list each under the same parent", async () => {
    const pair = await linkedPair("yolo")
    const root = await homeOf(pair.home)
    const homeLead = await startOn(pair.home, root, "local", "yolo")
    const farLead = await startOn(pair.home, root, "devbox", "yolo")
    await listedOn(pair.far(), homeLead)
    const launchedBefore = [pair.home.program.launches().length, pair.far().program.launches().length]
    const asked: readonly (readonly [Daemon, TendyId, string])[] = [
      [pair.home, root, "devbox"],
      [pair.home, homeLead, "devbox"],
      [pair.home, farLead, "devbox"],
      [pair.home, farLead, "local"],
      [pair.far(), root, "local"],
      [pair.far(), farLead, "local"],
      [pair.far(), homeLead, "local"],
      [pair.far(), root, "devbox"],
      [pair.far(), homeLead, "devbox"],
      [pair.far(), farLead, "devbox"],
    ]
    const started: (readonly [TendyId, TendyId, string])[] = []
    for (const [daemon, parent, machine] of asked) started.push([await startOn(daemon, parent, machine, "yolo"), parent, machine])
    const ids = started.map(([id]) => id)
    const view = async (daemon: Daemon): Promise<string> => JSON.stringify((await linesOf(daemon)).filter((one) => ids.includes(one.id)).map((one) => [one.id, one.parent, one.machine]).sort())
    const [atHome, onDevbox] = await until(async () => [await view(pair.home), await view(pair.far())], ([one, other]) => one === other && JSON.parse(one!).length === ids.length)
    const launched = [pair.home.program.launches().length - launchedBefore[0]!, pair.far().program.launches().length - launchedBefore[1]!]
    const placed = await placedParts(pair)
    await pair.stop()
    expect(JSON.parse(atHome!)).toEqual(started.map(([id, parent, machine]) => [id, parent, machine]).sort())
    expect([onDevbox, launched, placed]).toEqual([atHome, [4, 6], []])
    expect(pair.reports).toEqual([])
  })

  test("a keeper started on devbox under a garden at Home, from devbox's socket or Home's, works in that garden's repository as devbox reads it; not chosen, devbox refuses naming that garden", async () => {
    const pair = await keeperPair()
    const root = await homeOf(pair.home)
    const lead = await startOn(pair.home, root, "local", "yolo")
    await listedOn(pair.far(), lead)
    const name = await nameOn(pair.home, lead)
    const fromDevbox = async (): Promise<Answer> => await rpcAnswer(pair.far(), "tendies.start", pair.far().app, { name: null, role: "keeper", parent: lead, brief: "", machine: "devbox", route: null, once: null })
    const unchosen = await fromDevbox()
    const bare = await bareRemote(await scratch())
    await rpc(pair.home, "settings.write", pair.home.app, { tendy: lead, id: "repository", path: [], value: `file://${bare}` })
    const onDevbox = startedBy(await until(fromDevbox, (answer) => answer.kind === "done"))
    const throughHome = startedBy(await startedOnceRead(pair, lead))
    const cwds = pair.far().program.launches().map((plan) => plan.cwd)
    const clones = [await clonesIn(pair.home.under), await clonesIn(pair.far().under)]
    await pair.stop()
    expect(unchosen).toEqual({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: `${name} has no repository chosen, nor any garden above it, and a keeper works in a worktree of one: choose the repository on ${name}'s board, then start it again` } })
    expect([cwds, clones]).toEqual([[`${pair.far().under}/worktrees/${onDevbox}`, `${pair.far().under}/worktrees/${throughHome}`], [0, 1]])
  })

  test("from devbox's socket a start naming a machine neither daemon links is refused with the closest names; with Home's daemon gone a start at Home is refused in the link's words, and nothing starts", async () => {
    const pair = await linkedPair("yolo")
    const root = await homeOf(pair.home)
    await listedOn(pair.far(), root)
    const start = { name: null, role: "builder", parent: root, brief: "", machine: "locl", route: null, once: null }
    const unlinked = (await rpc(pair.far(), "tendies.start", pair.far().app, start)).body
    await pair.home.stop()
    const down = await leaping(pair.clock, rpcAnswer(pair.far(), "tendies.start", pair.far().app, { ...start, machine: "local", route: null, once: null }))
    const launches = [pair.home.program.launches().length, pair.far().program.launches().length]
    await pair.stopFar()
    expect(unlinked).toEqual({ kind: "refused", refusal: { kind: { kind: "unknown", closest: ["local", "devbox"] }, why: "Tend links no machine locl, so no Tendy is started there" } })
    expect([down.kind === "refused" ? down.refusal.kind.kind : down.kind, launches]).toEqual(["machine", [0, 0]])
  })

  test("a Tendy ended at Home is in devbox's archive with its role and parent; restored from devbox's socket it runs at Home under the parent it had; with that parent ended it is refused in today's words; forgotten from devbox's socket it leaves both archives", async () => {
    const pair = await linkedPair("yolo")
    const root = await homeOf(pair.home)
    const lead = await startOn(pair.home, root, "local", "yolo")
    const child = await startOn(pair.home, lead, "local", "yolo")
    await listedOn(pair.far(), child)
    const [leadName, childName] = [await nameOn(pair.home, lead), await nameOn(pair.home, child)]
    await rpc(pair.home, "tendies.end", pair.home.app, { tendy: child, why: "done" })
    const archived = (await until(() => archivedOn(pair.far()), (lines) => lines.some((one) => one.id === child))).map((one) => [one.id, String(one.role), one.parent, one.why])
    const restored = (await rpc(pair.far(), "tendies.restore", pair.far().app, { tendy: child })).body
    const back = (await until(() => linesOf(pair.far()), (lines) => lines.some((one) => one.id === child))).find((one) => one.id === child)!
    await rpc(pair.home, "tendies.end", pair.home.app, { tendy: child, why: "done again" })
    await rpc(pair.home, "tendies.end", pair.home.app, { tendy: lead, why: "done" })
    await until(() => archivedOn(pair.far()), (lines) => lines.some((one) => one.id === lead) && lines.some((one) => one.id === child))
    const refusedRestore = (await rpc(pair.far(), "tendies.restore", pair.far().app, { tendy: child })).body
    const forgotten = (await rpc(pair.far(), "tendies.forget", pair.far().app, { tendy: child })).body
    const archives = await until(async () => [(await archivedOn(pair.far())).map((one) => one.id), (await archivedOn(pair.home)).map((one) => one.id)], ([far, home]) => !far!.includes(child) && !home!.includes(child))
    const placed = await placedParts(pair)
    await pair.stop()
    expect(archived).toEqual([[child, "builder", lead, "done"]])
    expect([restored, [back.parent, back.machine]]).toEqual([{ kind: "done", done: { restored: child } }, [lead, "local"]])
    expect([kindOfBody(refusedRestore), whyOfBody(refusedRestore)]).toEqual(["refused invalid", `${childName} grew in ${leadName}, which has ended: restore ${leadName} first`])
    expect([forgotten, archives, placed]).toEqual([{ kind: "done", done: { forgotten: child } }, [[lead], [lead]], []])
  })

  test("a Tendy on devbox under a Tendy at Home, ended, is restored under that Tendy from either socket, on devbox", async () => {
    const pair = await linkedPair("yolo")
    const root = await homeOf(pair.home)
    const lead = await startOn(pair.home, root, "local", "yolo")
    const far = await startOn(pair.home, lead, "devbox", "yolo")
    await listedOn(pair.far(), lead)
    const endedAndRestoredFrom = async (daemon: Daemon): Promise<readonly (string | null)[]> => {
      const end = (await rpc(pair.home, "tendies.end", pair.home.app, { tendy: far, why: "done" })).body as Json
      const ended = kindOfBody(end) === "done" ? "done" : JSON.stringify(end)
      await until(() => archivedOn(daemon), (lines) => lines.some((one) => one.id === far))
      const answer = (await rpc(daemon, "tendies.restore", daemon.app, { tendy: far })).body as Json
      const restored = kindOfBody(answer) === "done" ? "done" : JSON.stringify(answer)
      const line = (await until(() => linesOf(pair.home), (lines) => lines.some((one) => one.id === far))).find((one) => one.id === far)!
      return [ended, restored, line.parent, line.machine]
    }
    const fromDevbox = await endedAndRestoredFrom(pair.far())
    const fromHome = await endedAndRestoredFrom(pair.home)
    const homeLaunches = pair.home.program.launches().length
    await pair.stop()
    expect([fromDevbox, fromHome, homeLaunches]).toEqual([["done", "done", lead, "devbox"], ["done", "done", lead, "devbox"], 1])
  })
})

const MESSAGES = resolve(import.meta.dir, "../../../toolkits/messages/index.ts")

const ASKER = `import { defineRole } from "tend"

export default defineRole({
  id: "asker",
  tools: ["messages.ask", "messages.withdraw", "messages.mail"],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
})
`

const QUESTION = { question: "Ship the shelf tonight?", options: [{ label: "Yes", consequence: "it ships tonight", lean: true }, { label: "No", consequence: "it waits for morning", lean: false }], words: "none" }

type Asking = Daemon & { restart(): Promise<Asking> }

const askingOn = async (code: string, under: string): Promise<Asking> => {
  const world = { ...helperStandIn(realWorld()), clock: manualClock(FAKE_START) }
  const runtime = createDaemonRuntime()
  const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world)
  const composed = running(await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: realBuild(`${under}/builds`, SDK), report: () => {}, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics }))
  const app = new TextDecoder().decode(await world.files.read(composed.credential))
  const stop = () => runtime.dispose()
  return yolo({ under, socket: composed.socket, app, program, stop, restart: async () => { await stop(); return askingOn(code, under) } })
}

const asking = async (): Promise<Asking> => {
  const code = await scratch()
  await cp(ACCEPTANCE, code, { recursive: true })
  await cp(MESSAGES, `${code}/toolkits/messages.ts`)
  await writeFile(`${code}/roles/asker.ts`, ASKER)
  return askingOn(code, await scratch())
}

let shelfAsks = 0

const shelfAsk = (): Json => ({ argument: { kind: "none" }, key: `shelf-${(shelfAsks += 1)}`, holdsUp: "the shelf going out", answerWithinMinutes: 60, context: "shipping the shelf", questions: [QUESTION], wait: { kind: "blocks" } })

const raiseAsk = async (daemon: Daemon, token: string): Promise<{ readonly body: Json; readonly id: string }> => {
  const body = (await rpc(daemon, "tools.call", token, { call: "messages.ask", input: shelfAsk() })).body
  const answer = decoded(answerCodec, body)
  return { body, id: answer.kind === "queued" && answer.condition.on.kind === "asks" ? answer.condition.on.asks[0]! : "" }
}

const listedAsks = async (daemon: Daemon): Promise<readonly { readonly id: string; readonly from: string }[]> => await rpcAnswer(daemon, "asks.list", daemon.app, {})

const mailRows = async (daemon: Daemon, tendy: TendyId): Promise<readonly TranscriptRow[]> => (await rowsOf(daemon, tendy)).filter((row) => row.kind === "mail")

const errorOf = (body: Json): { readonly kind: string; readonly why: string } => (body as { readonly error: { readonly kind: string; readonly why: string } }).error

const settleFor = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const STEP_SETTLE_MS = 10

const steppedThrough = async <T>(clock: ManualClock, stepMs: number, spanMs: number, look: () => Promise<T>): Promise<T> => {
  for (let passed = 0; passed < spanMs; passed += stepMs) {
    clock.advance(stepMs)
    await settleFor(STEP_SETTLE_MS)
  }
  return look()
}

const steppedUntil = async <T>(clock: ManualClock, stepMs: number, spanMs: number, look: () => Promise<T>, holds: (seen: T) => boolean): Promise<T> => {
  let seen = await look()
  for (let passed = 0; passed < spanMs && !holds(seen); passed += stepMs) {
    clock.advance(stepMs)
    await settleFor(STEP_SETTLE_MS)
    seen = await look()
  }
  return holds(seen) ? seen : until(look, holds)
}

describe("the composed daemon holds a Tendy's asks for the person", () => {
  test("messages.ask answers queued on an id Tend minted; asks.list and a data frame hold it with the caller as asker, who waits on the person; the person's answer leaves the list and reaches the asker once as mail from Tend, and a second answer is gone", async () => {
    const daemon = await asking()
    const asker = await startUnder(daemon, "asker", await homeOf(daemon))
    const askerName = await nameOn(daemon, asker)
    const token = tendyToken(daemon, 0)
    const raised = await raiseAsk(daemon, token)
    const listed = await listedAsks(daemon)
    const { data } = await firstData(daemon)
    const answer = await rpc(daemon, "asks.answer", daemon.app, { ask: raised.id, version: 1, replies: [{ kind: "picked", labels: ["No"] }] })
    const after = await listedAsks(daemon)
    const mails = await until(() => mailRows(daemon, asker), (rows) => rows.length > 0)
    const again = await rpc(daemon, "asks.answer", daemon.app, { ask: raised.id, version: 1, replies: [{ kind: "picked", labels: ["Yes"] }] })
    const undo = await rpc(daemon, "asks.undo", daemon.app, { ask: raised.id })
    await settleFor(50)
    const later = await mailRows(daemon, asker)
    await daemon.stop()
    expect(raised.body).toEqual({ kind: "queued", condition: { waitsFor: "the person to answer", on: { kind: "asks", asks: [raised.id] } } })
    expect([raised.id.startsWith("ask-"), listed.map((one) => [one.id, one.from]), data.asks.map((one) => [one.id, one.from]), data.tendies.find((one) => one.id === asker)?.state]).toEqual([
      true,
      [[raised.id, asker]],
      [[raised.id, asker]],
      { kind: "waitingOnYou", ask: raised.id as never, since: new Date(FAKE_START).toISOString() },
    ])
    const at = new Date(FAKE_START).toISOString()
    expect([answer.status, answer.body, after]).toEqual([200, { ask: raised.id, by: "person", at, replies: [{ kind: "picked", labels: ["No"] }], undoUntil: at }, []])
    expect([mails.length, later.length, mails[0]]).toEqual([
      1,
      1,
      { kind: "mail", from: { kind: "tend" }, words: `[tend answer] ${raised.id} — asked ${at.slice(11, 16)} UTC, while: shipping the shelf\n1. Ship the shelf tonight? → No`, about: { kind: "nothing" } },
    ])
    expect([again.status, errorOf(again.body).kind, undo.status, errorOf(undo.body).why]).toEqual([410, "gone", 410, `the answer has already gone to ${askerName}`])
  })

  test("an ask the person answered leaves the open asks and is in the data as answered, with when and what he answered", async () => {
    const daemon = await asking()
    const asker = await startUnder(daemon, "asker", await homeOf(daemon))
    const raised = await raiseAsk(daemon, tendyToken(daemon, 0))
    await rpc(daemon, "asks.answer", daemon.app, { ask: raised.id, version: 1, replies: [{ kind: "picked", labels: ["No"] }] })
    const { data } = await firstData(daemon)
    await daemon.stop()
    expect([data.asks, data.answered.map((one) => [one.ask.id, one.ask.from, one.at, one.replies])]).toEqual([[], [[raised.id, asker, new Date(FAKE_START).toISOString(), [{ kind: "picked", labels: ["No"] }]]]])
  })

  test("a value that is not one of the labels is refused naming them and the ask stays listed; a Tendy's own credential is refused asks.answer and asks.list", async () => {
    const daemon = await asking()
    await startUnder(daemon, "asker", await homeOf(daemon))
    const token = tendyToken(daemon, 0)
    const raised = await raiseAsk(daemon, token)
    const wrong = await rpc(daemon, "asks.answer", daemon.app, { ask: raised.id, version: 1, replies: [{ kind: "picked", labels: ["Maybe"] }] })
    const byTendy = await rpc(daemon, "asks.answer", token, { ask: raised.id, version: 1, replies: [{ kind: "picked", labels: ["Yes"] }] })
    const listByTendy = await rpc(daemon, "asks.list", token, {})
    const listed = await listedAsks(daemon)
    await daemon.stop()
    expect([wrong.status, errorOf(wrong.body)]).toEqual([400, { kind: "invalid", why: `"Maybe" is not an answer to "Ship the shelf tonight?": answer Yes or No` }])
    expect([byTendy.status, listByTendy.status, listed.map((one) => one.id)]).toEqual([401, 401, [raised.id]])
  })

  test("a withdraw mails nobody; a close by a second Tendy mails the asker in that Tendy's own hand, with what it said was answered elsewhere", async () => {
    const daemon = await asking()
    const home = await homeOf(daemon)
    const asker = await startUnder(daemon, "asker", home)
    const closer = await startUnder(daemon, "asker", home)
    const closerName = await nameOn(daemon, closer)
    const [askerToken, closerToken] = [tendyToken(daemon, 0), tendyToken(daemon, 1)]
    const withdrawn = await raiseAsk(daemon, askerToken)
    const withdrew = await rpc(daemon, "tools.call", askerToken, { call: "messages.withdraw", input: { ask: withdrawn.id, why: "found it in the docs" } })
    const closed = await raiseAsk(daemon, askerToken)
    const closing = await rpc(daemon, "tools.call", closerToken, { call: "messages.withdraw", input: { ask: closed.id, why: "answered in the thread", answeredElsewhere: "it ships tonight" } })
    const mails = await until(() => mailRows(daemon, asker), (rows) => rows.length > 0)
    const listed = await listedAsks(daemon)
    await daemon.stop()
    expect([withdrew.body, closing.body, listed]).toEqual([{ kind: "done", done: { withdrawn: withdrawn.id } }, { kind: "done", done: { closed: closed.id } }, []])
    expect(mails).toEqual([
      {
        kind: "mail",
        from: { kind: "tendy", tendy: closer },
        words: `[closed ask] ${closed.id} — asked ${new Date(FAKE_START).toISOString().slice(11, 16)} UTC, while: shipping the shelf\nClosed by ${closerName}: answered in the thread\nAnswered elsewhere: it ships tonight`, about: { kind: "nothing" } },
    ])
  })

  test("ending the asker empties the list, and an answer to its ask is refused naming the Tendy that ended", async () => {
    const daemon = await asking()
    const asker = await startUnder(daemon, "asker", await homeOf(daemon))
    const askerName = await nameOn(daemon, asker)
    const raised = await raiseAsk(daemon, tendyToken(daemon, 0))
    await rpc(daemon, "tendies.end", daemon.app, { tendy: asker, why: "done" })
    const listed = await until(() => listedAsks(daemon), (seen) => seen.length === 0)
    const answer = await rpc(daemon, "asks.answer", daemon.app, { ask: raised.id, version: 1, replies: [{ kind: "picked", labels: ["Yes"] }] })
    await daemon.stop()
    expect([listed, answer.status, errorOf(answer.body).why]).toEqual([[], 410, `${raised.id} was closed when ${askerName}, which asked it, ended`])
  })

  test("stopped and opened again on the same state, an open ask is listed, and an answered ask whose letter had not gone to mail is delivered once", async () => {
    const first = await asking()
    const asker = await startUnder(first, "asker", await homeOf(first))
    const token = tendyToken(first, 0)
    const open = await raiseAsk(first, token)
    const answered = await raiseAsk(first, token)
    await first.stop()
    const writing = await openWriter(realWorld(), `${first.under}/state`, "the compose test")
    if (writing.kind !== "opened") throw new Error(writing.kind)
    const key = partKey(["asks", answered.id])
    const part = writing.writer.doc().part(key) as { readonly [field: string]: Json }
    const at = new Date(FAKE_START).toISOString()
    const letter = { from: { kind: "tend" }, key: `ask-answer-${answered.id}`, body: `[tend answer] ${answered.id} — the person said Yes`, handed: false }
    await writing.writer.commit(() => new Map([[key, { ...part, state: { kind: "answered", at, values: ["Yes"], order: 1, letter } }]]))
    await writing.writer.close()
    const second = await first.restart()
    const listed = await listedAsks(second)
    const mails = await until(() => mailRows(second, asker), (rows) => rows.length > 0)
    await settleFor(50)
    const once = await mailRows(second, asker)
    const third = await second.restart()
    await settleFor(50)
    const still = await mailRows(third, asker)
    await third.stop()
    expect([listed.map((one) => one.id), mails.length, once.length, still.length]).toEqual([[open.id], 1, 1, 1])
    expect(mails[0]).toEqual({ kind: "mail", from: { kind: "tend" }, words: `[tend answer] ${answered.id} — the person said Yes`, about: { kind: "nothing" } })
  })
})

describe("the person renames a Tendy and starts one over, through the daemon's socket", () => {
  const openedOn = async (under: string): Promise<Daemon> => {
    const world = helperStandIn(realWorld())
    const runtime = createDaemonRuntime()
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world)
    const composed = running(await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: imported, report: () => {}, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code: ACCEPTANCE, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics }))
    const app = new TextDecoder().decode(await world.files.read(composed.credential))
    return yolo({ under, socket: composed.socket, app, program, stop: () => runtime.dispose() })
  }

  const namesOf = async (daemon: Daemon): Promise<readonly string[]> => (await rpcAnswer(daemon, "tendies.list", daemon.app, {})).map((one) => one.name)

  const whyOf = (body: Json): readonly string[] => {
    const answer = decoded(answerCodec, body)
    return answer.kind === "refused" ? [answer.refusal.kind.kind, answer.refusal.why] : [answer.kind]
  }

  test("a renamed Tendy goes by its new name in the list, the data stream, hosting and mail; the old name finds nobody; refusals come in their words; and the name stands after a restart, skipped by the next minted name", async () => {
    const under = await scratch()
    const first = await openedOn(under)
    const home = await homeOf(first)
    const sender = await startBuilder(first)
    const tendy = await startBuilder(first)
    const [homeName, senderName, was] = [await nameOn(first, home), await nameOn(first, sender), await nameOn(first, tendy)]
    const renamed = await rpc(first, "tendies.rename", first.app, { tendy, name: "  shelf   keeper " })
    const listed = await namesOf(first)
    const { data } = await firstData(first)
    const hosting = await rpc(first, "tendies.hosting", first.app, { tendy })
    const token = tendyToken(first, 0)
    const toNew = await rpc(first, "tools.call", token, { call: "crew.mail", input: { to: "Shelf-Keeper", body: "the shelf is ready" } })
    const toOld = await rpc(first, "tools.call", token, { call: "crew.mail", input: { to: was, body: "the shelf is ready" } })
    const delivered = await until(async () => first.program.deliveries().map((one) => one.text), (texts) => texts.length > 0)
    const refusals = [
      await rpc(first, "tendies.rename", first.app, { tendy, name: senderName.toUpperCase() }),
      await rpc(first, "tendies.rename", first.app, { tendy, name: "   " }),
      await rpc(first, "tendies.rename", first.app, { tendy: home, name: "shelf keeper" }),
    ].map((one) => whyOf(one.body))
    const asTendy = [await rpc(first, "tendies.rename", token, { tendy, name: "mine" }), await rpc(first, "tendies.startOver", token, { tendy })].map((one) => one.status)
    await rpc(first, "tendies.rename", first.app, { tendy, name: "Tayberry Moss" })
    const homeRenamed = await rpc(first, "tendies.rename", first.app, { tendy: home, name: "Gardener" })
    await first.stop()
    const again = await openedOn(under)
    const kept = await namesOf(again)
    await startBuilder(again)
    const minted = await namesOf(again)
    await again.stop()
    expect([renamed.body, listed, data.tendies.find((one) => one.id === tendy)?.name, (hosting.body as { displayName: string }).displayName]).toEqual([{ kind: "done", done: { name: "shelf keeper" } }, [homeName, senderName, "shelf keeper"], "shelf keeper", "shelf keeper"])
    expect([kindOfBody(toNew.body), kindOfBody(toOld.body), delivered]).toEqual(["done", "refused unknown", [`Mail from ${senderName}, another Tendy in Home; if you will not do what it asks, tell ${senderName} so with \`messages.mail\`:\n\nthe shelf is ready`]])
    expect(refusals).toEqual([
      ["invalid", `${senderName.toUpperCase()} is taken by ${senderName}: type a name no other Tendy here goes by.`],
      ["invalid", "A name cannot be empty: type the name shelf keeper should go by."],
      ["invalid", "shelf keeper is taken by shelf keeper: type a name no other Tendy here goes by."],
    ])
    expect(homeRenamed.body).toEqual({ kind: "done", done: { name: "Gardener" } })
    expect([asTendy, kept, minted.slice(0, 3), new Set(minted).size, PLANT_WORDS.some((word) => word === minted[3]!.toLowerCase())]).toEqual([[401, 401], ["Gardener", senderName, "Tayberry Moss"], ["Gardener", senderName, "Tayberry Moss"], 4, true])
  })

  test("a start over leaves a note in the transcript; the next words launch with no conversation to continue and with the brief, and the launch after that continues the new conversation", async () => {
    const daemon = await openedOn(await scratch())
    const home = await homeOf(daemon)
    const tendy = startedBy((await rpc(daemon, "tendies.start", daemon.app, { name: null, role: "builder", parent: home, brief: "build the shelf", machine: "local", route: null, once: null })).body as Answer)!
    daemon.program.play([{ kind: "say", text: "on it" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "build it", id: sayOf("build it"), goes: "now", files: [] })
    await until(() => rowsOf(daemon, tendy), (rows) => rows.some((row) => row.kind === "agent"))
    const over = await rpc(daemon, "tendies.startOver", daemon.app, { tendy })
    const noted = await rowsOf(daemon, tendy)
    daemon.program.play([{ kind: "say", text: "fresh" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "hello again", id: sayOf("hello again"), goes: "now", files: [] })
    await until(() => rowsOf(daemon, tendy), (rows) => rows.at(-1)?.kind === "agent" && rows.length > noted.length)
    daemon.program.play([{ kind: "exit", code: 0 }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "bye", id: sayOf("bye"), goes: "now", files: [] })
    await until(async () => (await rpc(daemon, "tendies.hosting", daemon.app, { tendy })).body as { alive: boolean }, (seen) => !seen.alive)
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "back", id: sayOf("back"), goes: "now", files: [] })
    const plans = await until(async () => daemon.program.launches(), (launched) => launched.length >= 3)
    const rows = await rowsOf(daemon, tendy)
    await daemon.stop()
    expect([over.body, noted.at(-1)]).toEqual([{ kind: "done", done: { startedOver: tendy, setAside: true } }, { kind: "startedOver" }])
    expect([plans.length, plans[0]!.resume, plans[1]!.resume, plans[1]!.guidance.items.at(-1), plans[2]!.resume?.kind]).toEqual([3, null, null, "Your brief: build the shelf", "continue"])
    expect(rows.slice(0, noted.length)).toEqual([...noted])
  })

  const overOn = async (): Promise<{ readonly daemon: Daemon; readonly tendy: TendyId; readonly before: readonly TranscriptRow[] }> => {
    const daemon = await openedOn(await scratch())
    const home = await homeOf(daemon)
    const tendy = startedBy((await rpc(daemon, "tendies.start", daemon.app, { name: null, role: "builder", parent: home, brief: "plant the hedge", machine: "local", route: null, once: null })).body as Answer)!
    daemon.program.play([{ kind: "say", text: "planting" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "plant it", id: sayOf("plant it"), goes: "now", files: [] })
    await until(() => rowsOf(daemon, tendy), (rows) => rows.some((row) => row.kind === "agent"))
    await until(() => rpcAnswer(daemon, "tendies.state", daemon.app, { tendy }), (state) => state.kind === "idle")
    const before = await rowsOf(daemon, tendy)
    await rpc(daemon, "tendies.startOver", daemon.app, { tendy })
    return { daemon, tendy, before }
  }

  test("a start over brought back stands as it was before it, and the next words continue the conversation it set aside, not a fresh one", async () => {
    const { daemon, tendy, before } = await overOn()
    const back = await rpc(daemon, "tendies.bringBack", daemon.app, { tendy })
    const rows = await rowsOf(daemon, tendy)
    daemon.program.play([{ kind: "say", text: "still planting" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "go on", id: sayOf("go on"), goes: "now", files: [] })
    const plans = await until(async () => daemon.program.launches(), (launched) => launched.length >= 2)
    await daemon.stop()
    expect(back.body).toEqual({ kind: "done", done: { broughtBack: tendy } })
    expect([rows.slice(0, before.length), rows.slice(before.length).map((row) => row.kind)]).toEqual([[...before], ["wentBack"]])
    expect([plans.length, plans[1]!.resume?.kind]).toEqual([2, "continue"])
  })

  test("a daemon made anew keeps nothing to bring back: its start over says nothing was set aside, and bringing back is refused in words true of a restart", async () => {
    const under = await scratch()
    const first = await openedOn(under)
    const home = await homeOf(first)
    const tendy = startedBy((await rpc(first, "tendies.start", first.app, { name: null, role: "builder", parent: home, brief: "plant the hedge", machine: "local", route: null, once: null })).body as Answer)!
    first.program.play([{ kind: "say", text: "planting" }])
    await rpc(first, "tendies.say", first.app, { tendy, words: "plant it", id: sayOf("plant it"), goes: "now", files: [] })
    await until(() => rowsOf(first, tendy), (rows) => rows.some((row) => row.kind === "agent"))
    await until(() => rpcAnswer(first, "tendies.state", first.app, { tendy }), (state) => state.kind === "idle")
    const over = (await rpc(first, "tendies.startOver", first.app, { tendy })).body
    await first.stop()
    const again = await openedOn(under)
    const restarted = (await rpc(again, "tendies.bringBack", again.app, { tendy })).body
    const overAgain = (await rpc(again, "tendies.startOver", again.app, { tendy })).body
    const name = (await rpcAnswer(again, "tendies.list", again.app, {})).find((one) => one.id === tendy)!.name
    await again.stop()
    const nothingKept = { kind: "refused", refusal: { kind: { kind: "invalid" }, why: `${name} has no earlier conversation to bring back: Tend keeps the one it started over from until something is said in the new one, and not across a restart of Tend` } }
    expect([over, restarted, overAgain]).toEqual([{ kind: "done", done: { startedOver: tendy, setAside: true } }, nothingKept, { kind: "done", done: { startedOver: tendy, setAside: false } }])
  })

  const pickedOver = async (picked: Route, times: number): Promise<{ readonly plans: ReturnType<FakeProgram["launches"]>; readonly back: Json; readonly overs: readonly Json[] }> => {
    const daemon = await openedOn(await scratch())
    const home = await homeOf(daemon)
    await rpc(daemon, "settings.write", daemon.app, { tendy: home, id: "programs", path: [], value: [...(STAND_IN_PROGRAMS as readonly Json[]), { name: "stand-in-two", kind: "claude-code", machine: "local", executable: "/programs/stand-in", on: true }] })
    const tendy = startedBy((await rpc(daemon, "tendies.start", daemon.app, { name: null, role: "builder", parent: home, brief: "plant the hedge", machine: "local", route: picked, once: null })).body as Answer)!
    daemon.program.play([{ kind: "say", text: "planting" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "plant it", id: sayOf("plant it"), goes: "now", files: [] })
    await until(() => rowsOf(daemon, tendy), (rows) => rows.some((row) => row.kind === "agent"))
    daemon.program.play([{ kind: "exit", code: 0 }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "rest", id: sayOf("rest"), goes: "now", files: [] })
    await until(async () => (await rpc(daemon, "tendies.hosting", daemon.app, { tendy })).body as { alive: boolean }, (seen) => !seen.alive)
    daemon.program.play([{ kind: "say", text: "planting on" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "go on", id: sayOf("go on"), goes: "now", files: [] })
    await until(() => rowsOf(daemon, tendy), (rows) => rows.at(-1)?.kind === "agent" && rows.filter((row) => row.kind === "agent").length >= 2)
    await until(() => rpcAnswer(daemon, "tendies.state", daemon.app, { tendy }), (state) => state.kind === "idle")
    const overs: Json[] = []
    for (const _ of Array.from({ length: times })) overs.push((await rpc(daemon, "tendies.startOver", daemon.app, { tendy })).body)
    const back = (await rpc(daemon, "tendies.bringBack", daemon.app, { tendy })).body
    daemon.program.play([{ kind: "say", text: "still planting" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "and on", id: sayOf("and on"), goes: "now", files: [] })
    const plans = await until(async () => daemon.program.launches(), (launched) => launched.length >= 3)
    await daemon.stop()
    return { plans, back, overs }
  }

  test("a Tendy picked onto another program than the default continues the very session it had after a start over is brought back, on that program", async () => {
    const picked: Route = { program: ProgramName.spelled("stand-in-two"), credential: { kind: "own" }, model: null, effort: null }
    const { plans, back } = await pickedOver(picked, 1)
    expect([kindOfBody(back), plans.length, plans[1]!.resume?.kind, plans[2]!.resume, plans.map((plan) => plan.route)]).toEqual(["done", 3, "continue", plans[1]!.resume, [picked, picked, picked]])
  })

  test("a Tendy picked onto another model of the default program continues the very session it had after a start over is brought back, on that model and effort", async () => {
    const picked: Route = { program: ProgramName.spelled("stand-in"), credential: { kind: "own" }, model: ModelId.spelled("opus-x"), effort: Effort.spelled("high") }
    const { plans, back } = await pickedOver(picked, 1)
    expect([kindOfBody(back), plans.length, plans[1]!.resume?.kind, plans[2]!.resume, plans.map((plan) => plan.route)]).toEqual(["done", 3, "continue", plans[1]!.resume, [picked, picked, picked]])
  })

  const noneKept = (name: string): Json => ({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: `${name} has no earlier conversation to bring back: Tend keeps the one it started over from until something is said in the new one, and not across a restart of Tend` } })

  const holdsSomething = (name: string): Json => ({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: `${name}'s earlier conversation was not brought back: the new one already holds something, and bringing the earlier one back would lose it` } })

  const nameIn = async (daemon: Daemon, tendy: TendyId): Promise<string> => (await rpcAnswer(daemon, "tendies.list", daemon.app, {})).find((one) => one.id === tendy)!.name

  test("nothing is kept to bring back where nothing was started over, once something is said in the new conversation, or once the Tendy is archived and restored, and a Tendy may not bring one back", async () => {
    const { daemon, tendy } = await overOn()
    const home = await homeOf(daemon)
    const never = (await rpc(daemon, "tendies.bringBack", daemon.app, { tendy: home })).body
    const byTendy = (await rpc(daemon, "tendies.bringBack", tendyToken(daemon, 0), { tendy })).status
    daemon.program.play([{ kind: "say", text: "fresh" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "hello again", id: sayOf("hello again"), goes: "now", files: [] })
    await until(() => rowsOf(daemon, tendy), (rows) => rows.at(-1)?.kind === "agent")
    const said = (await rpc(daemon, "tendies.bringBack", daemon.app, { tendy })).body
    const name = await nameIn(daemon, tendy)
    const homeName = await nameIn(daemon, home)
    await daemon.stop()
    expect([never, byTendy, said]).toEqual([noneKept(homeName), 401, noneKept(name)])
  })

  test("a start over archived and restored keeps nothing to bring back", async () => {
    const { daemon, tendy } = await overOn()
    const ended = kindOfBody((await rpc(daemon, "tendies.end", daemon.app, { tendy, why: "done with the hedge" })).body)
    const restored = kindOfBody((await rpc(daemon, "tendies.restore", daemon.app, { tendy })).body)
    const back = (await rpc(daemon, "tendies.bringBack", daemon.app, { tendy })).body
    const name = await nameIn(daemon, tendy)
    await daemon.stop()
    expect([ended, restored, back]).toEqual(["done", "done", noneKept(name)])
  })

  test("words that wait to go into the new conversation keep a start over from being brought back, in words true of what waits", async () => {
    const daemon = await openedOn(await scratch())
    const home = await homeOf(daemon)
    const tendy = startedBy((await rpc(daemon, "tendies.start", daemon.app, { name: null, role: "builder", parent: home, brief: "plant the hedge", machine: "local", route: null, once: null })).body as Answer)!
    daemon.program.play([{ kind: "say", text: "planting" }, { kind: "pause" }, { kind: "say", text: "planted" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "plant it", id: sayOf("plant it"), goes: "now", files: [] })
    await until(() => rpcAnswer(daemon, "tendies.state", daemon.app, { tendy }), (state) => state.kind === "working")
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "then water it", id: sayOf("then water it"), goes: "after", files: [] })
    const over = (await rpc(daemon, "tendies.startOver", daemon.app, { tendy })).body
    const back = (await rpc(daemon, "tendies.bringBack", daemon.app, { tendy })).body
    const name = await nameIn(daemon, tendy)
    await daemon.stop()
    expect([over, back]).toEqual([{ kind: "done", done: { startedOver: tendy, setAside: true } }, holdsSomething(name)])
  })

  test("started over twice in a row with nothing said between, the conversation from before the first start over comes back, and the next words continue its very session", async () => {
    const picked: Route = { program: ProgramName.spelled("stand-in"), credential: { kind: "own" }, model: null, effort: null }
    const { plans, back, overs } = await pickedOver(picked, 2)
    expect([overs.map((one) => (one as { done: { setAside: boolean } }).done.setAside), kindOfBody(back), plans.length, plans[2]!.resume]).toEqual([[true, true], "done", 3, plans[1]!.resume])
  })
})

describe("the person goes back to an earlier message, through the daemon's socket", () => {
  const openedOn = async (under: string): Promise<Daemon> => {
    const world = helperStandIn(realWorld())
    const runtime = createDaemonRuntime()
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world)
    const composed = running(await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: imported, report: () => {}, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code: ACCEPTANCE, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics }))
    const app = new TextDecoder().decode(await world.files.read(composed.credential))
    return yolo({ under, socket: composed.socket, app, program, stop: () => runtime.dispose() })
  }

  const talkedTwice = async (daemon: Daemon) => {
    const tendy = await startBuilder(daemon)
    for (const words of ["one", "two"]) {
      daemon.program.play([{ kind: "say", text: `heard ${words}` }])
      await rpc(daemon, "tendies.say", daemon.app, { tendy, words, id: sayOf(words), goes: "now", files: [] })
      await until(() => rowsOf(daemon, tendy), (seen) => seen.some((row) => row.kind === "agent" && row.words === `heard ${words}`))
    }
    const page = await rpcAnswer(daemon, "tendies.transcript", daemon.app, { tendy, at: null })
    return { tendy, second: page.rows.find((one) => one.row.kind === "person" && one.row.words === "two")!.n }
  }

  test("the call is the app's alone; the rows after the point leave every read, the message's words are the draft after a restart, and going back to a row that no longer stands is refused in words", async () => {
    const under = await scratch()
    const first = await openedOn(under)
    const { tendy, second } = await talkedTwice(first)
    const asTendy = await rpc(first, "tendies.goBack", tendyToken(first, 0), { tendy, row: second })
    const back = (await rpc(first, "tendies.goBack", first.app, { tendy, row: second })).body
    const again = (await rpc(first, "tendies.goBack", first.app, { tendy, row: second })).body
    const sent = (await rpc(first, "tendies.sent", first.app, { tendy })).body
    const cutRead = await rpc(first, "tendies.transcript", first.app, { tendy, at: { kind: "after", row: second - 1 } })
    await first.stop()
    const restarted = await openedOn(under)
    const draft = (await rpc(restarted, "tendies.draft", restarted.app, { tendy })).body
    const rows = await rowsOf(restarted, tendy)
    await restarted.stop()
    expect([asTendy.status, back, again, sent, draft]).toEqual([401, { kind: "done", done: { wentBack: "two" } }, { kind: "refused", refusal: { kind: { kind: "invalid" }, why: "That message no longer stands: the conversation already went back before it." } }, ["one"], "two"])
    expect([decoded(ANSWERS["tendies.transcript"].answer, cutRead.body).rows.map((one) => one.row.kind), rows.map((row) => row.kind)]).toEqual([["wentBack"], ["person", "agent", "wentBack"]])
  })
})

describe("the person changes a Tendy's role and gives it a new parent, through the daemon's socket", () => {
  const NOTICE = "The person changed your role from builder to fixer. Your tools and skills are now the fixer's."

  const movingCode = async (): Promise<string> => {
    const code = await postCode(POST_TOOL)
    await writeFile(`${code}/toolkits/keep.ts`, KEEP_TOOL)
    await writeFile(`${code}/roles/aide.ts`, plainRole("aide", []))
    await writeFile(`${code}/roles/noter.ts`, plainRole("noter", ["keep.note"]))
    return code
  }

  const openedAt = async (code: string, under: string): Promise<Daemon> => {
    const world = helperStandIn(realWorld())
    const runtime = createDaemonRuntime()
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world)
    const composed = running(await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: realBuild(`${under}/builds`, SDK), report: () => {}, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics }))
    const app = new TextDecoder().decode(await world.files.read(composed.credential))
    return yolo({ under, socket: composed.socket, app, program, stop: () => runtime.dispose() })
  }

  const helperIn = async (daemon: Daemon, home: TendyId): Promise<TendyId> => {
    const lead = await startUnder(daemon, "noter", home)
    await rpc(daemon, "settings.write", daemon.app, { tendy: lead, id: "gate.safety", path: [], value: "reviewing" })
    const token = tendyToken(daemon, daemon.program.launches().length - 1)
    const body = await rpcAnswer(daemon, "tools.call", token, { call: "keep.note", input: { act: "start" } })
    return startedBy(JSON.parse(doneWith(body, "checked", list(text))[0]!) as Answer)!
  }

  const whyOf = (body: Json): readonly string[] => {
    const answer = decoded(answerCodec, body)
    return answer.kind === "refused" ? [answer.refusal.kind.kind, answer.refusal.why] : [answer.kind]
  }

  const agentSaid = (words: string) => (rows: readonly TranscriptRow[]): boolean => rows.some((row) => row.kind === "agent" && row.words === words)

  test("a Builder becomes a Fixer: the list and the data stream wear fixer, the Tendy it started still names it, its next words launch the Fixer's program continuing its conversation told once of the change, it calls what the Fixer picks and not what only the Builder picks; refusals come in their words; and the role stands after a restart", async () => {
    const code = await movingCode()
    const under = await scratch()
    const first = await openedAt(code, under)
    const home = await homeOf(first)
    const tendy = await startUnder(first, "builder", home)
    first.program.play([{ kind: "say", text: "built" }])
    await rpc(first, "tendies.say", first.app, { tendy, words: "build it", id: sayOf("build it"), goes: "now", files: [] })
    await until(() => rowsOf(first, tendy), agentSaid("built"))
    const builderToken = tendyToken(first, 0)
    const child = await startUnder(first, "reviewer", tendy)
    const taken = await rpc(first, "tendies.takeRole", first.app, { tendy, role: "fixer" })
    const listed = (await linesOf(first)).find((one) => one.id === tendy)
    const { data } = await firstData(first)
    const ended = await rpc(first, "tools.call", builderToken, { call: "shelf.peek", input: {} })
    first.program.play([{ kind: "say", text: "fixing" }])
    await rpc(first, "tendies.say", first.app, { tendy, words: "fix it", id: sayOf("fix it"), goes: "now", files: [] })
    await until(() => rowsOf(first, tendy), agentSaid("fixing"))
    first.program.play([{ kind: "say", text: "still fixing" }])
    await rpc(first, "tendies.say", first.app, { tendy, words: "and more", id: sayOf("and more"), goes: "now", files: [] })
    await until(() => rowsOf(first, tendy), agentSaid("still fixing"))
    const plans = first.program.launches()
    const fixerToken = tendyToken(first, 2)
    const put = await rpc(first, "tools.call", fixerToken, { call: "shelf.put", input: { item: "jam" } })
    const count = await rpc(first, "tools.call", fixerToken, { call: "shelf.count", input: {} })
    const helper = await helperIn(first, home)
    const refusals = [
      await rpc(first, "tendies.takeRole", first.app, { tendy: home, role: "fixer" }),
      await rpc(first, "tendies.takeRole", first.app, { tendy: helper, role: "fixer" }),
      await rpc(first, "tendies.takeRole", first.app, { tendy, role: "safety" }),
    ].map((one) => whyOf(one.body))
    const byTendy = await rpc(first, "tendies.takeRole", fixerToken, { tendy, role: "builder" })
    const [own, helperName] = [await nameOn(first, tendy), await nameOn(first, helper)]
    const children = (await linesOf(first)).filter((one) => one.parent === tendy).map((one) => one.id)
    const delivered = first.program.deliveries().map((one) => one.text)
    await first.stop()
    const again = await openedAt(code, under)
    const kept = (await linesOf(again)).find((one) => one.id === tendy)?.role
    await again.stop()
    expect([taken.body, listed?.role, data.tendies.find((one) => one.id === tendy)?.role, ended.status, children]).toEqual([{ kind: "done", done: { role: "fixer" } }, "fixer", "fixer", 401, [child]])
    expect([plans.length, plans[2]!.skills.map((skill) => String(skill.name)), plans[2]!.resume?.kind as string | undefined]).toEqual([3, ["fixing"], "continue"])
    expect([delivered.filter((text) => text.includes("changed your role")), delivered.slice(-2)]).toEqual([[`${NOTICE}\n\nfix it`], [`${NOTICE}\n\nfix it`, "and more"]])
    expect([(put.body as { refusal: { kind: { kind: string } } }).refusal.kind.kind, count.body]).toEqual(["denied", { kind: "done", done: { count: 0 } }])
    expect(refusals).toEqual([
      ["denied", "Home's Tendy is the Gardener and stays it"],
      ["denied", `${helperName} is a helper of keep and keeps the role keep started it in`],
      ["unknown", `no role is called safety: ${own} can take builder, fixer, gardener, noter, poster or reviewer`],
    ])
    expect([byTendy.status, kept as string | undefined]).toEqual([401, "fixer"])
  })

  test("a Tendy given a new parent shows under it with the Tendies it started; it reads a setting and gate.safety chosen at its new garden, no longer the garden it left; refusals come in their words; and the parent stands after a restart", async () => {
    const code = await movingCode()
    const under = await scratch()
    const first = await openedAt(code, under)
    const home = await homeOf(first)
    const left = await startUnder(first, "builder", home)
    const garden = await startUnder(first, "builder", home)
    const tendy = await startUnder(first, "poster", left)
    const token = tendyToken(first, 2)
    const child = await startUnder(first, "builder", tendy)
    await rpc(first, "settings.write", first.app, { tendy: garden, id: "post.colour", path: [], value: "blue" })
    await rpc(first, "settings.write", first.app, { tendy: garden, id: "gate.safety", path: [], value: "reviewing" })
    const colour = async (): Promise<Json> => (await rpc(first, "tools.call", token, { call: "post.colour", input: {} })).body
    const judged = async (): Promise<string> => ((await rpc(first, "gate.judge", token, { tool: "Bash", input: { command: "ls" }, call: "command", subject: "ls", cwd: first.under })).body as { kind: string }).kind
    const before = { colour: await colour(), judged: await judged() }
    const moved = await rpc(first, "tendies.adopt", first.app, { tendy, parent: garden })
    const lines = (await linesOf(first)).map((one) => [one.id, one.parent])
    const after = { colour: await colour(), judged: await judged() }
    const helper = await helperIn(first, home)
    const refusals = [
      await rpc(first, "tendies.adopt", first.app, { tendy, parent: child }),
      await rpc(first, "tendies.adopt", first.app, { tendy, parent: helper }),
      await rpc(first, "tendies.adopt", first.app, { tendy: home, parent: garden }),
    ].map((one) => whyOf(one.body))
    const byTendy = await rpc(first, "tendies.adopt", token, { tendy, parent: home })
    const [own, childName, helperName] = [await nameOn(first, tendy), await nameOn(first, child), await nameOn(first, helper)]
    await first.stop()
    const again = await openedAt(code, under)
    const kept = (await linesOf(again)).find((one) => one.id === tendy)?.parent
    await again.stop()
    expect(moved.body).toEqual({ kind: "done", done: { parent: garden } })
    expect(lines.filter(([id]) => id === tendy || id === child)).toEqual([[tendy, garden], [child, tendy]])
    expect([before, after]).toEqual([{ colour: { kind: "done", done: { colour: "grey" } }, judged: "allow" }, { colour: { kind: "done", done: { colour: "blue" } }, judged: "refuse" }])
    expect(refusals).toEqual([
      ["invalid", `${childName} grows inside ${own}'s garden: give ${own} Home or a Tendy outside its own garden`],
      ["invalid", `${helperName} is a helper of keep, and a helper has no Tendies under it: give ${own} Home or a Tendy outside its own garden`],
      ["denied", "Home's Tendy grows in no garden: Home is the root garden"],
    ])
    expect([byTendy.status, kept]).toEqual([401, garden])
  })
})

describe("the archive of ended Tendies, through the daemon's socket", () => {
  const openedOn = async (under: string): Promise<Daemon> => {
    const world = helperStandIn(realWorld())
    const runtime = createDaemonRuntime()
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world)
    const composed = running(await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: imported, report: () => {}, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code: ACCEPTANCE, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics }))
    const app = new TextDecoder().decode(await world.files.read(composed.credential))
    return yolo({ under, socket: composed.socket, app, program, stop: () => runtime.dispose() })
  }

  const archivedOn = async (daemon: Daemon): Promise<readonly ArchivedLine[]> => await rpcAnswer(daemon, "tendies.archived", daemon.app, {})

  test("the app ends a Tendy with a why and tendies.archived holds it with that why and the app's person as ender; a Tendy's credential is refused the list; its transcript still reads; and the list is the same after a restart", async () => {
    const under = await scratch()
    const first = await openedOn(under)
    const home = await homeOf(first)
    const tendy = await startBuilder(first)
    const other = await startBuilder(first)
    const name = await nameOn(first, tendy)
    await rpc(first, "tendies.say", first.app, { tendy, words: "put the jam on the shelf", id: sayOf("put the jam on the shelf"), goes: "now", files: [] })
    const said = await until(() => rowsOf(first, tendy), (rows) => rows.some((row) => row.kind === "person"))
    const ended = await rpc(first, "tendies.end", first.app, { tendy, why: "Archived from its row's menu." })
    const listed = await archivedOn(first)
    const asTendy = await rpc(first, "tendies.archived", tendyToken(first, 1), {})
    const rows = await rowsOf(first, tendy)
    await first.stop()
    const again = await openedOn(under)
    const kept = await archivedOn(again)
    const rowsAgain = await rowsOf(again, tendy)
    await again.stop()
    expect([ended.body, listed.map((one) => [one.id, one.name, one.role, one.parent, one.endedBy, one.why, one.kept])]).toEqual([
      { kind: "done", done: { ended: tendy } },
      [[tendy, name, "builder", home, { kind: "person" }, "Archived from its row's menu.", true]],
    ])
    expect([asTendy.status, rows, kept, rowsAgain]).toEqual([401, said, listed, said])
    expect(other).not.toBe(tendy)
  })
})

describe("the palette's history, kept by the daemon the page talks to", () => {
  const openedOn = async (under: string): Promise<Daemon> => {
    const world = helperStandIn(realWorld())
    const runtime = createDaemonRuntime()
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world)
    const composed = running(await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: imported, report: () => {}, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code: ACCEPTANCE, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics }))
    const app = new TextDecoder().decode(await world.files.read(composed.credential))
    return yolo({ under, socket: composed.socket, app, program, stop: () => runtime.dispose() })
  }

  test("a run the person records reads back as Recent, the same after a restart; a Tendy's credential is refused both calls; a row past its bound is refused", async () => {
    const under = await scratch()
    const first = await openedOn(under)
    await startBuilder(first)
    const empty = await rpc(first, "palette.history", first.app, {})
    const recorded = await rpc(first, "palette.record", first.app, { row: "tendy-t-fern", query: "fern" })
    const read = (await rpc(first, "palette.history", first.app, {})).body as PaletteHistory
    const asTendy = [await rpc(first, "palette.history", tendyToken(first, 0), {}), await rpc(first, "palette.record", tendyToken(first, 0), { row: "archive", query: "" })]
    const tooLong = await rpc(first, "palette.record", first.app, { row: "x".repeat(401), query: "" })
    await first.stop()
    const again = await openedOn(under)
    const kept = (await rpc(again, "palette.history", again.app, {})).body
    await again.stop()
    expect([empty.body, recorded.body]).toEqual([{ rows: [], picks: [] }, { recorded: "tendy-t-fern" }])
    expect([read.rows.map((one) => one.row), read.picks.map((one) => [one.query, one.row])]).toEqual([["tendy-t-fern"], [["fern", "tendy-t-fern"]]])
    expect([asTendy.map((one) => one.status), tooLong.status, kept]).toEqual([[401, 401], 400, read])
  })
})

describe("restoring and forgetting an ended Tendy, through the daemon's socket", () => {
  const openedOn = async (under: string): Promise<Daemon> => {
    const world = helperStandIn(realWorld())
    const runtime = createDaemonRuntime()
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world)
    const composed = running(await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: imported, report: () => {}, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code: ACCEPTANCE, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics }))
    const app = new TextDecoder().decode(await world.files.read(composed.credential))
    return yolo({ under, socket: composed.socket, app, program, stop: () => runtime.dispose() })
  }
  const archivedOn = async (daemon: Daemon): Promise<readonly string[]> => (await rpcAnswer(daemon, "tendies.archived", daemon.app, {})).map((one) => one.id)
  const parentOn = async (daemon: Daemon, tendy: TendyId): Promise<string | null | undefined> => (await linesOf(daemon)).find((one) => one.id === tendy)?.parent
  const answered = (body: Json): readonly string[] => {
    const answer = decoded(answerCodec, body)
    return answer.kind === "refused" ? [answer.refusal.kind.kind, answer.refusal.why] : [answer.kind]
  }

  test("a Tendy with a conversation is ended and restored: it is under its parent and not in the archive, the pulse moves, its next words launch resuming its conversation, a Tendy's credential is refused both verbs, and it stands after a restart", async () => {
    const under = await scratch()
    const first = await openedOn(under)
    const home = await homeOf(first)
    const tendy = await startBuilder(first)
    await startBuilder(first)
    const before = (await firstData(first)).sequence
    await rpc(first, "tendies.say", first.app, { tendy, words: "put the jam on the shelf", id: sayOf("put the jam on the shelf"), goes: "now", files: [] })
    await until(() => rowsOf(first, tendy), (rows) => rows.some((row) => row.kind === "person"))
    await rpc(first, "tendies.end", first.app, { tendy, why: "Archived from its row's menu." })
    const asTendy = [await rpc(first, "tendies.restore", tendyToken(first, 1), { tendy }), await rpc(first, "tendies.forget", tendyToken(first, 1), { tendy })].map((one) => one.status)
    const restored = await rpc(first, "tendies.restore", first.app, { tendy })
    const placed = [await parentOn(first, tendy), await archivedOn(first), (await firstData(first)).sequence > before]
    const launches = first.program.launches().length
    await rpc(first, "tendies.say", first.app, { tendy, words: "is the jam still there?", id: sayOf("is the jam still there?"), goes: "now", files: [] })
    const resumed = first.program.launches().slice(launches).map((plan) => plan.resume?.kind ?? null)
    await first.stop()
    const again = await openedOn(under)
    const kept = [await parentOn(again, tendy), await archivedOn(again)]
    await again.stop()
    expect([restored.body, placed, resumed, asTendy, kept]).toEqual([{ kind: "done", done: { restored: tendy } }, [home, [], true], ["continue"], [401, 401], [home, []]])
  })

  test("a child whose parent ended is refused until the parent is restored, then comes back under it", async () => {
    const daemon = await openedOn(await scratch())
    const lead = await startBuilder(daemon)
    const child = await startOn(daemon, lead, "local", "yolo")
    await rpc(daemon, "tendies.end", daemon.app, { tendy: child, why: "done" })
    await rpc(daemon, "tendies.end", daemon.app, { tendy: lead, why: "done" })
    const leadName = (await rpcAnswer(daemon, "tendies.archived", daemon.app, {})).find((one) => one.id === lead)!.name
    const early = await rpc(daemon, "tendies.restore", daemon.app, { tendy: child })
    const parent = await rpc(daemon, "tendies.restore", daemon.app, { tendy: lead })
    const late = await rpc(daemon, "tendies.restore", daemon.app, { tendy: child })
    const under = await parentOn(daemon, child)
    await daemon.stop()
    expect([answered(early.body)[0], answered(early.body)[1]?.endsWith(`grew in ${leadName}, which has ended: restore ${leadName} first`), answered(parent.body), answered(late.body), under]).toEqual(["invalid", true, ["done"], ["done"], lead])
  })

  test("a Tendy's draft is kept by its daemon across a restart, refused over 16 KiB, read as what the person sent newest last, and gone when the Tendy is forgotten", async () => {
    const under = await scratch()
    const first = await openedOn(under)
    const tendy = await startBuilder(first)
    const kept = (await rpc(first, "tendies.keepDraft", first.app, { tendy, draft: "then the honey" })).body
    const tooLarge = await rpc(first, "tendies.keepDraft", first.app, { tendy, draft: "x".repeat(DRAFT_BYTES + 1) })
    const nobody = await rpc(first, "tendies.draft", first.app, { tendy: TendyId.spelled("t-nobody") })
    await rpc(first, "tendies.say", first.app, { tendy, words: "put the jam on the shelf", id: sayOf("put the jam on the shelf"), goes: "now", files: [] })
    await until(() => rowsOf(first, tendy), (rows) => rows.some((row) => row.kind === "person"))
    await first.stop()
    const again = await openedOn(under)
    const draft = (await rpc(again, "tendies.draft", again.app, { tendy })).body
    const sent = (await rpc(again, "tendies.sent", again.app, { tendy })).body
    await rpc(again, "tendies.end", again.app, { tendy, why: "done" })
    await rpc(again, "tendies.forget", again.app, { tendy })
    const forgotten = await rpc(again, "tendies.draft", again.app, { tendy })
    await again.stop()
    expect([kept, tooLarge.status, decoded(errorFrame, tooLarge.body).error.why.includes(DRAFT_TOO_LARGE), nobody.status]).toEqual([{ kept: tendy }, 400, true, 404])
    expect([draft, sent, forgotten.status]).toEqual(["then the honey", ["put the jam on the shelf"], 404])
  })

  test("a forgotten Tendy leaves the archive, its transcript reads as unknown and its name can be taken by a rename, and so after a restart", async () => {
    const under = await scratch()
    const first = await openedOn(under)
    const tendy = await startBuilder(first)
    const other = await startBuilder(first)
    const name = await nameOn(first, tendy)
    await rpc(first, "tendies.say", first.app, { tendy, words: "put the jam on the shelf", id: sayOf("put the jam on the shelf"), goes: "now", files: [] })
    await until(() => rowsOf(first, tendy), (rows) => rows.some((row) => row.kind === "person"))
    await rpc(first, "tendies.end", first.app, { tendy, why: "done" })
    const forgotten = await rpc(first, "tendies.forget", first.app, { tendy })
    const transcript = await rpc(first, "tendies.transcript", first.app, { tendy, at: null })
    const renamed = await rpc(first, "tendies.rename", first.app, { tendy: other, name })
    const listed = await archivedOn(first)
    await first.stop()
    const again = await openedOn(under)
    const kept = [await archivedOn(again), (await rpc(again, "tendies.transcript", again.app, { tendy, at: null })).status, await nameOn(again, other)]
    await again.stop()
    expect([forgotten.body, transcript.status, renamed.body, listed, kept]).toEqual([{ kind: "done", done: { forgotten: tendy } }, 404, { kind: "done", done: { name } }, [], [[], 404, name]])
  })
})

describe("the composed daemon keeps a board per Tendy, changed by the person proposing and locking", () => {
  const openedOn = async (under: string): Promise<Daemon> => {
    const world = helperStandIn(realWorld())
    const runtime = createDaemonRuntime()
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world)
    const composed = running(await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: imported, report: () => {}, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code: ACCEPTANCE, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics }))
    const app = new TextDecoder().decode(await world.files.read(composed.credential))
    return yolo({ under, socket: composed.socket, app, program, stop: () => runtime.dispose() })
  }
  const HOME_BOARD = { kind: "home" } as const
  const alwaysRunning: Region = { id: "running", title: "Always running", area: { column: 1, row: 2, columns: 12, rows: 1 }, component: "always-running", source: { name: "garden.running", params: {} } }
  const lower: Region = { ...alwaysRunning, area: { column: 1, row: 3, columns: 12, rows: 1 } }
  const pantry: Region = { id: "pantry", title: "Pantry", area: { column: 1, row: 4, columns: 12, rows: 1 }, component: "bound-list", source: { name: "pantry.stocked", params: {} } }
  const boardOn = (data: Data, tendy: TendyId): GardenBoard => data.tendies.find((one) => one.id === tendy)!.board
  const proposed = async (daemon: Daemon, board: Json, region: Region): Promise<string> => {
    const answer = await rpcAnswer(daemon, "boards.propose", daemon.app, { board, edit: { kind: "add", region: region } })
    if (answer.kind !== "proposed") throw new Error(answer.reasons.join(" "))
    return answer.proposal
  }
  const stream = async (daemon: Daemon) => {
    const response = await fetch("http://tend/v1/data/stream", { unix: daemon.socket, headers: { authorization: `Bearer ${daemon.app}` } })
    const reader = response.body!.getReader()
    const read = dataReader()
    let text = ""
    const next = async (): Promise<{ readonly sequence: number; readonly data: Data }> => {
      while (!text.includes("\n")) text += new TextDecoder().decode((await reader.read()).value)
      const line = text.slice(0, text.indexOf("\n"))
      text = text.slice(text.indexOf("\n") + 1)
      return framed(read, line)
    }
    return { next, close: () => reader.cancel() }
  }

  test("the app proposes a region on Home's board and the data shows it waiting; lock writes it into the template and a data frame follows with no new request", async () => {
    const daemon = await openedOn(await scratch())
    const home = await homeOf(daemon)
    const frames = await stream(daemon)
    const first = await frames.next()
    const proposal = await proposed(daemon, HOME_BOARD, alwaysRunning)
    const waiting = await frames.next()
    const locked = await rpc(daemon, "boards.lock", daemon.app, { board: HOME_BOARD })
    const after = await frames.next()
    await frames.close()
    await daemon.stop()
    expect(boardOn(first.data, home).proposals).toEqual([])
    expect(boardOn(waiting.data, home).proposals.map((one) => one.id)).toEqual([proposal])
    expect(boardOn(waiting.data, home).template.regions.map((one) => one.id)).toEqual(["gardens", "asks"])
    expect(locked.body).toEqual({ kind: "changed" })
    expect(after.sequence).toBeGreaterThan(waiting.sequence)
    expect(boardOn(after.data, home).template.regions).toContainEqual(alwaysRunning)
    expect(boardOn(after.data, home).proposals).toEqual([])
  })

  test("a region bound to what a tool some role picks publishes is proposed; a drop of a gone proposal is refused; discard leaves the template", async () => {
    const daemon = await openedOn(await scratch())
    const home = await homeOf(daemon)
    const first = await proposed(daemon, HOME_BOARD, pantry)
    await rpc(daemon, "boards.lock", daemon.app, { board: HOME_BOARD })
    const gone = await rpc(daemon, "boards.drop", daemon.app, { board: HOME_BOARD, proposal: first })
    await proposed(daemon, HOME_BOARD, alwaysRunning)
    const discarded = await rpc(daemon, "boards.discard", daemon.app, { board: HOME_BOARD })
    const board = boardOn((await firstData(daemon)).data, home)
    await daemon.stop()
    expect(gone.body).toEqual({ kind: "refused", reasons: ["That proposal is no longer waiting on this board."] })
    expect(discarded.body).toEqual({ kind: "changed" })
    expect([board.template.regions.map((one) => one.id), board.proposals]).toEqual([["gardens", "asks", "pantry"], []])
  })

  test("Again on a source a board shows is the person's: read a moment ago it answers when, a source the board does not show is refused in words, and a Tendy's credential is refused", async () => {
    const daemon = await openedOn(await scratch())
    await proposed(daemon, HOME_BOARD, pantry)
    await rpc(daemon, "boards.lock", daemon.app, { board: HOME_BOARD })
    const name = await nameOn(daemon, await homeOf(daemon))
    await startBuilder(daemon)
    const soon = await rpc(daemon, "boards.again", daemon.app, { board: HOME_BOARD, source: { name: "pantry.stocked", params: {} } })
    const unshown = await rpc(daemon, "boards.again", daemon.app, { board: HOME_BOARD, source: { name: "pantry.other", params: {} } })
    const byTendy = await rpc(daemon, "boards.again", tendyToken(daemon, 0), { board: HOME_BOARD, source: { name: "pantry.stocked", params: {} } })
    await daemon.stop()
    expect([soon.status, (soon.body as { readonly kind: string }).kind, unshown.body, byTendy.status]).toEqual([200, "soon", { kind: "refused", words: `pantry.other is on no region of ${name}'s board, so there is nothing to read again` }, 401])
  })

  test("a Tendy's credential is refused each of the four, and the board is left as it was", async () => {
    const daemon = await openedOn(await scratch())
    const home = await homeOf(daemon)
    await startBuilder(daemon)
    const token = tendyToken(daemon, 0)
    const statuses = [
      (await rpc(daemon, "boards.propose", token, { board: HOME_BOARD, edit: { kind: "add", region: alwaysRunning } })).status,
      (await rpc(daemon, "boards.drop", token, { board: HOME_BOARD, proposal: "proposal-1" })).status,
      (await rpc(daemon, "boards.discard", token, { board: HOME_BOARD })).status,
      (await rpc(daemon, "boards.lock", token, { board: HOME_BOARD })).status,
    ]
    const board = boardOn((await firstData(daemon)).data, home)
    await daemon.stop()
    expect(statuses).toEqual([401, 401, 401, 401])
    expect(board.proposals).toEqual([])
  })

  test("a Tendy's own board changes the same way, Home's subject naming Home's Tendy is Home's board, and the settings page has none", async () => {
    const daemon = await openedOn(await scratch())
    const home = await homeOf(daemon)
    const builder = await startBuilder(daemon)
    await proposed(daemon, { kind: "tendy", tendy: builder }, lower)
    await rpc(daemon, "boards.lock", daemon.app, { board: { kind: "tendy", tendy: builder } })
    await proposed(daemon, { kind: "tendy", tendy: home }, alwaysRunning)
    await rpc(daemon, "boards.lock", daemon.app, { board: HOME_BOARD })
    const settings = await rpc(daemon, "boards.lock", daemon.app, { board: { kind: "settings" } })
    const { data } = await firstData(daemon)
    await daemon.stop()
    expect(boardOn(data, builder).template.regions.map((one) => one.id)).toEqual(["canvas", "asks", "conversation", "running"])
    expect(boardOn(data, home).template.regions.map((one) => one.id)).toEqual(["gardens", "asks", "running"])
    expect(settings.body).toEqual({ kind: "refused", reasons: ["The settings page has no board to change: a board is Home's or a Tendy's."] })
  })

  test("the board stands after the daemon is stopped and opened again", async () => {
    const under = await scratch()
    const first = await openedOn(under)
    const home = await homeOf(first)
    await proposed(first, HOME_BOARD, alwaysRunning)
    await rpc(first, "boards.lock", first.app, { board: HOME_BOARD })
    const waiting = await proposed(first, HOME_BOARD, pantry)
    await first.stop()
    const again = await openedOn(under)
    const board = boardOn((await firstData(again)).data, home)
    await again.stop()
    expect(board.template.regions).toContainEqual(alwaysRunning)
    expect(board.proposals.map((one) => one.id)).toEqual([waiting])
  })

  test("an ended Tendy's board is refused by name, comes back with its restore, and is gone once it is forgotten", async () => {
    const daemon = await openedOn(await scratch())
    const builder = await startBuilder(daemon)
    await proposed(daemon, { kind: "tendy", tendy: builder }, lower)
    await rpc(daemon, "boards.lock", daemon.app, { board: { kind: "tendy", tendy: builder } })
    const name = (await firstData(daemon)).data.tendies.find((one) => one.id === builder)!.name
    await rpc(daemon, "tendies.end", daemon.app, { tendy: builder, why: "done" })
    const ended = await rpc(daemon, "boards.lock", daemon.app, { board: { kind: "tendy", tendy: builder } })
    await rpc(daemon, "tendies.restore", daemon.app, { tendy: builder })
    const restored = boardOn((await firstData(daemon)).data, builder).template.regions.map((one) => one.id)
    await rpc(daemon, "tendies.end", daemon.app, { tendy: builder, why: "done again" })
    const forgotten = await rpc(daemon, "tendies.forget", daemon.app, { tendy: builder })
    const unknown = await rpc(daemon, "boards.lock", daemon.app, { board: { kind: "tendy", tendy: builder } })
    await daemon.stop()
    const opened = await openWriter(realWorld(), `${daemon.under}/state`, "the compose test, reading")
    if (opened.kind !== "opened") throw new Error(opened.kind)
    const part = opened.writer.doc().part(partKey(["boards", builder]))
    await opened.writer.close()
    expect(ended.body).toEqual({ kind: "refused", reasons: [`${name} has ended, so its board is not changed: restore ${name} first.`] })
    expect(restored).toEqual(["canvas", "asks", "conversation", "running"])
    expect(kindOfBody(forgotten.body)).toBe("done")
    expect(unknown.body).toEqual({ kind: "refused", reasons: [`No Tendy ${builder} is kept here, so it has no board to change.`] })
    expect(part).toBeNull()
  })
})

describe("the composed daemon runs the schedules of the tools its roles pick", () => {
  type Stocked = { readonly from: string; readonly groups: readonly Json[]; readonly items: readonly Json[] }
  const stocked = struct<Stocked>({ from: text, groups: list(json), items: list(json) })
  const NO_JARS = { from: "pantry", groups: [{ name: "pantry", waits: false }], items: [] }

  const STOCKED = "pantry.stocked"
  const HOUR_MS = 3_600_000
  const MINUTE_MS = 60_000

  const onManualClock = async (): Promise<Daemon & { readonly clock: ManualClock }> => {
    const under = await scratch()
    const clock = manualClock(FAKE_START)
    const world = { ...helperStandIn(realWorld()), clock }
    const runtime = createDaemonRuntime()
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world)
    const composed = running(await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: imported, report: () => {}, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code: ACCEPTANCE, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics }))
    const app = new TextDecoder().decode(await world.files.read(composed.credential))
    return automationsOn(await yolo({ under, socket: composed.socket, app, program, clock, stop: () => runtime.dispose() }))
  }

  const PANTRY: Region = { id: "pantry", title: "Pantry", area: { column: 1, row: 2, columns: 12, rows: 1 }, component: "bound-list", source: { name: STOCKED, params: {} } }

  const shownOnHome = async (daemon: Daemon): Promise<void> => {
    const board = { kind: "home" }
    await rpc(daemon, "boards.propose", daemon.app, { board, edit: { kind: "add", region: PANTRY } })
    await rpc(daemon, "boards.lock", daemon.app, { board })
  }

  const readOnHome = (data: Data): Json | null => {
    const read = data.tendies.find((one) => one.parent === null)?.readings?.find((one) => one.source.name === STOCKED)?.read
    return read?.kind === "read" ? read.value : null
  }

  const jarsOn = async (daemon: Daemon): Promise<number | null> => {
    const line = (await rpcAnswer(daemon, "tools.published", daemon.app, {})).find((one) => one.name === STOCKED)
    return line === undefined ? null : decoded(stocked, line.value).items.length
  }

  test("what a picked tool publishes is read when the daemon starts: tools.published answers it to the app, and the data carries it as Home's reading once Home's board shows it", async () => {
    const daemon = await onManualClock()
    const jars = await until(() => jarsOn(daemon), (seen) => seen !== null)
    const unshown = readOnHome((await firstData(daemon)).data)
    await shownOnHome(daemon)
    const shown = readOnHome((await until(() => firstData(daemon), (seen) => readOnHome(seen.data) !== null)).data)
    await daemon.stop()
    expect([jars, unshown, shown]).toEqual([0, null, NO_JARS])
  })

  test("after an hour the pantry's listener has stocked a jar with no Tendy started, and a data frame carries the new list with no new request", async () => {
    const daemon = await onManualClock()
    await until(() => jarsOn(daemon), (seen) => seen !== null)
    const response = await fetch("http://tend/v1/data/stream", { unix: daemon.socket, headers: { authorization: `Bearer ${daemon.app}` } })
    const reader = response.body!.getReader()
    const frames = { text: "" }
    const read = dataReader()
    const next = async (): Promise<Data> => {
      while (!frames.text.includes("\n")) frames.text += new TextDecoder().decode((await reader.read()).value)
      const line = frames.text.slice(0, frames.text.indexOf("\n"))
      frames.text = frames.text.slice(frames.text.indexOf("\n") + 1)
      return framed(read, line).data
    }
    await shownOnHome(daemon)
    daemon.clock.advance(HOUR_MS)
    const jars = await until(
      async () => {
        daemon.clock.advance(MINUTE_MS)
        return jarsOn(daemon)
      },
      (seen) => seen !== null && seen > 0,
    )
    const stockedIn = (data: Data): number => {
      const value = readOnHome(data)
      return value === null ? 0 : decoded(stocked, value).items.length
    }
    const after = await until(next, (data) => stockedIn(data) > 0)
    await reader.cancel()
    const launches = daemon.program.launches().length
    await daemon.stop()
    expect(jars).toBeGreaterThan(0)
    expect(stockedIn(after)).toBeGreaterThan(0)
    expect(launches).toBe(0)
  })

  test("a daemon on a linked machine reads no published value before it hears from Home which Tendy is the root, and once it has, publishes what its own tools read as its own", async () => {
    const under = await scratch()
    const alone = await daemonOf(await composedAs(linkedAs(mintLinkCredential(realWorld()), () => {}), under, []), under)
    const unheard = await rpcAnswer(alone, "tools.published", alone.app, {})
    await alone.stop()
    const pair = await linkedPair("yolo")
    const jars = await until(() => jarsOn(pair.far()), (seen) => seen !== null)
    const lines = await rpcAnswer(pair.far(), "tools.published", pair.far().app, {})
    await pair.stop()
    expect([unheard, jars]).toEqual([[], 0])
    expect(lines.map((one) => [one.name, one.value])).toEqual([[STOCKED, NO_JARS]])
  })
})

describe("the composed daemon keeps what a Tendy puts on its board", () => {

  const drawingCode = async (): Promise<string> => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    await boardBeside(code)
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8")
    await writeFile(`${code}/roles/builder.ts`, builder.replace(`"shelf.put"]`, `"shelf.put", "board.page", "board.add"]`))
    const gardener = await readFile(`${code}/roles/gardener.ts`, "utf8")
    await writeFile(`${code}/roles/gardener.ts`, gardener.replace(`"pantry.take"]`, `"pantry.take", "board.page"]`))
    return code
  }

  const openedAt = async (code: string, under: string): Promise<Daemon> => {
    const world = helperStandIn(realWorld())
    const runtime = createDaemonRuntime()
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world)
    const composed = running(await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: realBuild(`${under}/builds`, SDK), report: () => {}, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics }))
    const app = new TextDecoder().decode(await world.files.read(composed.credential))
    return yolo({ under, socket: composed.socket, app, program, stop: () => runtime.dispose() })
  }

  const frames = async (daemon: Daemon) => {
    const response = await fetch("http://tend/v1/data/stream", { unix: daemon.socket, headers: { authorization: `Bearer ${daemon.app}` } })
    const reader = response.body!.getReader()
    const read = dataReader()
    let text = ""
    const next = async (): Promise<{ readonly sequence: number; readonly data: Data; readonly line: string }> => {
      while (!text.includes("\n")) text += new TextDecoder().decode((await reader.read()).value)
      const line = text.slice(0, text.indexOf("\n"))
      text = text.slice(text.indexOf("\n") + 1)
      return { ...framed(read, line), line }
    }
    return { next, close: () => reader.cancel() }
  }

  const paged = async (daemon: Daemon, token: string, region: string, markdown: string): Promise<Answer> =>
    await rpcAnswer(daemon, "tools.call", token, { call: "board.page", input: { region, page: "plan", markdown } })

  const drewPage = async (daemon: Daemon, token: string, region: string, markdown: string): Promise<void> => {
    const answer = await paged(daemon, token, region, markdown)
    expect(answer.kind === "refused" ? answer.refusal.why : "drawn").toBe("drawn")
  }

  const whyOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : answer.kind)

  const drawnOf = async (daemon: Daemon) => {
    const { data } = await firstData(daemon)
    return { drawn: data.drawn, pages: data.pages }
  }

  const PLAN = (tendy: TendyId, revision: number) => ({
    drawn: [{ by: tendy, made: { kind: "tendy", tendy }, region: "canvas", view: { kind: "page", tendy, page: "plan" }, at: expect.any(String) }],
    pages: [{ tendy, page: "plan", format: "markdown", revision }],
  })

  const pageOf = (daemon: Daemon, tendy: string, page: string) => rpc(daemon, "boards.page", daemon.app, { tendy, page })

  test("a Builder pages into its canvas: a frame that follows with no new request names the page by its format and revision, boards.page answers its words, and a new body raises the revision in the next frame", async () => {
    const daemon = await openedAt(await drawingCode(), await scratch())
    const tendy = await startBuilder(daemon)
    const token = tendyToken(daemon, 0)
    const stream = await frames(daemon)
    const first = await stream.next()
    const answer = await paged(daemon, token, "canvas", "# Plan")
    const after = await stream.next()
    const read = await pageOf(daemon, tendy, "plan")
    await paged(daemon, token, "canvas", "# Plan, again")
    const replaced = await stream.next()
    const reread = await pageOf(daemon, tendy, "plan")
    await stream.close()
    await daemon.stop()
    expect([first.data.drawn, first.data.pages]).toEqual([[], []])
    expect(answer).toEqual(pagedAnswer("plan", "canvas"))
    expect(after.sequence).toBeGreaterThan(first.sequence)
    expect({ drawn: after.data.drawn, pages: after.data.pages }).toEqual(PLAN(tendy, 1) as never)
    expect(read).toEqual({ status: 200, body: { revision: 1, body: { kind: "markdown", markdown: "# Plan" } } })
    expect({ drawn: replaced.data.drawn, pages: replaced.data.pages }).toEqual(PLAN(tendy, 2) as never)
    expect(reread).toEqual({ status: 200, body: { revision: 2, body: { kind: "markdown", markdown: "# Plan, again" } } })
  })

  test("a frame naming a page of 100,000 characters carries none of its words, and is that much smaller than one that carried them", async () => {
    const daemon = await openedAt(await drawingCode(), await scratch())
    const tendy = await startBuilder(daemon)
    const stream = await frames(daemon)
    await stream.next()
    const words = "lantern-".repeat(12_500)
    await drewPage(daemon, tendyToken(daemon, 0), "canvas", words)
    const after = await stream.next()
    const read = await pageOf(daemon, tendy, "plan")
    await stream.close()
    await daemon.stop()
    const sent = new TextEncoder().encode(after.line).length
    const carried = new TextEncoder().encode(JSON.stringify({ ...JSON.parse(after.line), data: { ...after.data, pages: [{ tendy, page: "plan", body: { kind: "markdown", markdown: words } }] } })).length
    expect(words.length).toBe(100_000)
    expect(after.line).not.toContain("lantern")
    expect(after.data.pages).toEqual(PLAN(tendy, 1).pages as never)
    expect(carried - sent).toBeGreaterThan(100_000)
    expect((read.body as { readonly body: { readonly markdown: string } }).body.markdown).toBe(words)
  })

  test("boards.page refuses in words a Tendy the daemon does not list, a page its Tendy does not show now, and one it drew over", async () => {
    const daemon = await openedAt(await drawingCode(), await scratch())
    const tendy = await startBuilder(daemon)
    const name = await nameOn(daemon, tendy)
    const never = await pageOf(daemon, tendy, "plan")
    const unknown = await pageOf(daemon, "t-none", "plan")
    await paged(daemon, tendyToken(daemon, 0), "canvas", "# Plan")
    const other = await pageOf(daemon, tendy, "later")
    const person = await rpc(daemon, "boards.page", tendyToken(daemon, 0), { tendy, page: "plan" })
    await daemon.stop()
    expect(never).toEqual({ status: 404, body: { error: { kind: "unknown", why: `${name} does not show a page "plan" now` } } })
    expect(unknown).toEqual({ status: 404, body: { error: { kind: "unknown", why: "no Tendy t-none is listed here" } } })
    expect(other).toEqual({ status: 404, body: { error: { kind: "unknown", why: `${name} does not show a page "later" now` } } })
    expect(person.status).toBe(401)
  })

  test("a region not on its board is refused naming canvas; the Gardener, whose board has none of its own, is refused saying so", async () => {
    const daemon = await openedAt(await drawingCode(), await scratch())
    const tendy = await startBuilder(daemon)
    const name = await nameOn(daemon, tendy)
    const missing = await paged(daemon, tendyToken(daemon, 0), "plan", "x")
    const home = await homeOf(daemon)
    daemon.program.play([{ kind: "say", text: "hello" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy: home, words: "hello", id: sayOf("hello"), goes: "now", files: [] })
    await until(() => rowsOf(daemon, home), (rows) => rows.some((row) => row.kind === "agent"))
    const homeName = await nameOn(daemon, home)
    const gardener = await paged(daemon, tendyToken(daemon, daemon.program.launches().length - 1), "canvas", "x")
    const kept = await drawnOf(daemon)
    await daemon.stop()
    expect(whyOf(missing)).toBe(`${name}'s board has no region "plan" left to ${name} to fill: ${name} can fill canvas`)
    expect(whyOf(gardener)).toBe(`${homeName}'s board has no region for ${homeName} to fill, so "canvas" cannot be filled: a list, a table or a note for the work at hand is shown with board.note; a place for pages that should last beyond this piece of work is proposed with board.add (component canvas, source garden.canvas)`)
    expect(kept).toEqual({ drawn: [], pages: [] })
  })

  const RUNNING_INPUT = { region: "running", title: "Always running", component: "always-running", source: "garden.running", column: 1, row: 3, columns: 12, rows: 1 }

  test("a Builder's board.add proposes a region on its own board: a data frame follows with the proposal by the Builder, and the person's lock puts it on the template", async () => {
    const daemon = await openedAt(await drawingCode(), await scratch())
    const tendy = await startBuilder(daemon)
    const stream = await frames(daemon)
    const first = await stream.next()
    const answer = (await rpc(daemon, "tools.call", tendyToken(daemon, 0), { call: "board.add", input: RUNNING_INPUT })).body
    const waiting = await stream.next()
    const locked = await rpc(daemon, "boards.lock", daemon.app, { board: { kind: "tendy", tendy } })
    const after = await stream.next()
    await stream.close()
    await daemon.stop()
    const boardIn = (data: Data) => data.tendies.find((one) => one.id === tendy)!.board
    const proposals = boardIn(waiting.data).proposals
    expect(boardIn(first.data).proposals).toEqual([])
    expect(answer).toEqual(done("proposed", proposals[0]!.id))
    expect(waiting.sequence).toBeGreaterThan(first.sequence)
    expect(proposals.map((one) => [one.by, one.edit.kind])).toEqual([[{ kind: "tendy", tendy }, "add"]])
    expect(locked.body).toEqual({ kind: "changed" })
    expect(boardIn(after.data).template.regions.map((one) => one.id)).toContain("running")
    expect(boardIn(after.data).proposals).toEqual([])
  })

  test("the person's Keep makes one of a Builder's two proposals real at once: the Builder fills that region with no Lock layout, the other still waits, and a Tendy's credential is refused boards.keep", async () => {
    const daemon = await openedAt(await drawingCode(), await scratch())
    const tendy = await startBuilder(daemon)
    const token = tendyToken(daemon, 0)
    const sketch = await rpcAnswer(daemon, "tools.call", token, { call: "board.add", input: { region: "sketch", title: "Sketch", component: "canvas", source: "garden.canvas", column: 1, row: 20, columns: 12, rows: 2 } })
    const running = await rpcAnswer(daemon, "tools.call", token, { call: "board.add", input: RUNNING_INPUT })
    const proposalOf = (answer: Answer): string => (answer.kind === "done" ? String(answer.done.proposed) : JSON.stringify(answer))
    const byTendy = await rpc(daemon, "boards.keep", token, { board: { kind: "tendy", tendy }, proposal: proposalOf(sketch) })
    const kept = await rpc(daemon, "boards.keep", daemon.app, { board: { kind: "tendy", tendy }, proposal: proposalOf(sketch) })
    const again = await rpc(daemon, "boards.keep", daemon.app, { board: { kind: "tendy", tendy }, proposal: proposalOf(sketch) })
    const filled = await paged(daemon, token, "sketch", "# Sketch")
    const { data } = await firstData(daemon)
    await daemon.stop()
    const board = data.tendies.find((one) => one.id === tendy)!.board
    expect([byTendy.status, kept.body, again.body]).toEqual([401, { kind: "changed" }, { kind: "refused", reasons: ["That proposal is no longer waiting on this board."] }])
    expect([kindOfBody(filled), board.template.regions.map((one) => one.id), board.proposals.map((one) => one.id)]).toEqual(["done", ["canvas", "asks", "conversation", "databases", "sketch"], [proposalOf(running)]])
  })

  test("a Builder cannot name Home's board, or any board, in its proposal, and the person's credential on tools.call is refused; nothing waits on Home's board", async () => {
    const daemon = await openedAt(await drawingCode(), await scratch())
    await startBuilder(daemon)
    const home = await homeOf(daemon)
    const forHome = await rpcAnswer(daemon, "tools.call", tendyToken(daemon, 0), { call: "board.add", input: { ...RUNNING_INPUT, board: "home" } })
    const person = await rpc(daemon, "tools.call", daemon.app, { call: "board.add", input: RUNNING_INPUT })
    const { data } = await firstData(daemon)
    await daemon.stop()
    expect(kindOfBody(forHome)).toBe("refused invalid")
    expect(whyOf(forHome)).toStartWith('board.add: The input carries an unknown key "board".')
    expect(person.status).toBe(401)
    expect(data.tendies.find((one) => one.id === home)!.board.proposals).toEqual([])
  })

  test("the page stands after the daemon is stopped and opened again, and after the Builder becomes a Fixer", async () => {
    const code = await drawingCode()
    const under = await scratch()
    const first = await openedAt(code, under)
    const tendy = await startBuilder(first)
    await paged(first, tendyToken(first, 0), "canvas", "# Plan")
    await first.stop()
    const again = await openedAt(code, under)
    const restarted = await drawnOf(again)
    const taken = await rpc(again, "tendies.takeRole", again.app, { tendy, role: "fixer" })
    const retaken = await drawnOf(again)
    await again.stop()
    expect(restarted).toEqual(PLAN(tendy, 1) as never)
    expect(kindOfBody(taken.body)).toBe("done")
    expect(retaken).toEqual(PLAN(tendy, 1) as never)
  })

  test("an ended Tendy's page is not in the data, is back after a restore, and its part is gone after a forget", async () => {
    const daemon = await openedAt(await drawingCode(), await scratch())
    const tendy = await startBuilder(daemon)
    await paged(daemon, tendyToken(daemon, 0), "canvas", "# Plan")
    await rpc(daemon, "tendies.end", daemon.app, { tendy, why: "done" })
    const ended = await drawnOf(daemon)
    await rpc(daemon, "tendies.restore", daemon.app, { tendy })
    const restored = await drawnOf(daemon)
    await rpc(daemon, "tendies.end", daemon.app, { tendy, why: "done again" })
    const forgotten = await rpc(daemon, "tendies.forget", daemon.app, { tendy })
    await daemon.stop()
    const opened = await openWriter(realWorld(), `${daemon.under}/state`, "the compose test, reading")
    if (opened.kind !== "opened") throw new Error(opened.kind)
    const part = opened.writer.doc().part(partKey(["draws", tendy]))
    await opened.writer.close()
    expect(ended).toEqual({ drawn: [], pages: [] })
    expect(restored).toEqual(PLAN(tendy, 1) as never)
    expect(kindOfBody(forgotten.body)).toBe("done")
    expect(part).toBeNull()
  })
})

describe("the composed daemon runs the listeners of the roles its Tendies wear", () => {
  type Mark = { readonly who: string; readonly role: string; readonly at: number }
  const marks = list(struct<Mark>({ who: text, role: text, at: whole }))

  const MINUTE_MS = 60_000

  const SEEN_TOOL = `import { defineToolkit, done, type Json } from "tend"

export default defineToolkit({
  id: "seen",
  name: "Seen",
  settings: [],
  secrets: [],
  tools: {
    mark: {
      says: "Marks who looked, wearing what, and when.",
      input: {},
      onlyReads: false,
      call: async (tend) => {
        const who = tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : tend.caller.who.kind
        const at = tend.world.clock.now()
        await tend.store.update("marks", (kept) => [...((kept ?? []) as Json[]), { who, role: tend.caller.role, at }])
        return done("marked", at)
      },
    },
  },
  listens: [],
  publishes: { marks: { shape: "list", every: 60000, read: async (tend) => (await tend.store.get("marks")) ?? [] } },
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})
`

  const roleOf = (id: string, listens: string): string => `import { defineRole } from "tend"

export default defineRole({
  id: "${id}",
  tools: ["seen.mark"],
  listens: ${listens},
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
})
`

  const WATCH = `[{ id: "watch", every: 60000, when: async () => true, then: async (tend) => { await tend.call("seen.mark", {}); return { kind: "settled" } } }]`

  const watchCode = async (): Promise<string> => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    await writeFile(`${code}/toolkits/seen.ts`, SEEN_TOOL)
    await writeFile(`${code}/roles/watcher.ts`, roleOf("watcher", WATCH))
    await writeFile(`${code}/roles/quiet.ts`, roleOf("quiet", "[]"))
    return code
  }

  const untouchedOn = async (code: string, under: string, clock: ManualClock): Promise<Daemon> => {
    const world = { ...helperStandIn(realWorld()), clock }
    const runtime = createDaemonRuntime()
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world)
    const composed = running(await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: realBuild(`${under}/builds`, SDK), report: () => {}, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics }))
    const app = new TextDecoder().decode(await world.files.read(composed.credential))
    return yolo({ under, socket: composed.socket, app, program, stop: () => runtime.dispose() })
  }

  const openedOn = async (code: string, under: string, clock: ManualClock): Promise<Daemon> => automationsOn(await untouchedOn(code, under, clock))

  const marksOn = async (daemon: Daemon): Promise<readonly Mark[]> => {
    const published = await rpcAnswer(daemon, "tools.published", daemon.app, {})
    const line = published.find((one) => one.name === "seen.marks")
    return line === undefined ? [] : decoded(marks, line.value)
  }

  const STEP_MS = 5_000

  const stepped = (daemon: Daemon, clock: ManualClock, holds: (marks: readonly Mark[]) => boolean, spanMs: number): Promise<readonly Mark[]> => steppedUntil(clock, STEP_MS, spanMs, () => marksOn(daemon), holds)

  const onItsMinute = (at: number, first: number): boolean => at >= first + MINUTE_MS && (at - first) % MINUTE_MS < LOOK_LATE_MS

  const automationsAt = async (daemon: Daemon, tendy: TendyId, value: string): Promise<string> => kindOfBody((await rpc(daemon, "settings.write", daemon.app, { tendy, id: "automations", path: [], value })).body)

  test("with nothing chosen a watcher due three times never looks and the data says its garden's automations are off; turned on at Home, it looks on its next minute with no restart", async () => {
    const code = await watchCode()
    const under = await scratch()
    const clock = manualClock(FAKE_START)
    const daemon = await untouchedOn(code, under, clock)
    const home = await homeOf(daemon)
    const first = clock.now()
    const watcher = await startUnder(daemon, "watcher", home)
    const whileOff = await steppedThrough(clock, STEP_MS, 200_000, () => marksOn(daemon))
    const shown = (await firstData(daemon)).data.automations
    const turned = await automationsAt(daemon, home, "on")
    const marks = await stepped(daemon, clock, (seen) => seen.length > 0, 120_000)
    await daemon.stop()
    expect([whileOff, shown.find((one) => one.garden === home)?.automations, turned]).toEqual([[], "off", "done"])
    expect(marks.map((one) => [one.who, onItsMinute(one.at, first), one.at >= first + 4 * MINUTE_MS])).toEqual([[watcher, true, true]])
  })

  test("on in one garden and off in the garden beside it: only the watcher standing in the garden that is on looks, and not the garden's own Tendy, which stands in Home", async () => {
    const code = await watchCode()
    const under = await scratch()
    const clock = manualClock(FAKE_START)
    const daemon = await untouchedOn(code, under, clock)
    const home = await homeOf(daemon)
    const lit = await startUnder(daemon, "watcher", home)
    const dark = await startUnder(daemon, "quiet", home)
    expect(await automationsAt(daemon, lit, "on")).toBe("done")
    const inLit = await startUnder(daemon, "watcher", lit)
    await startUnder(daemon, "watcher", dark)
    const marks = await stepped(daemon, clock, (seen) => seen.length >= 2, 200_000)
    const shown = (await firstData(daemon)).data.automations
    await daemon.stop()
    expect(marks.map((one) => one.who)).toEqual([inLit, inLit])
    expect([lit, dark, home].map((garden) => shown.find((one) => one.garden === garden)?.automations)).toEqual(["on", "off", "off"])
  })

  test("each Tendy's holds say whether its listeners look, by the setting of the garden it stands in: a garden off under Home on stops the Tendy inside it, not the garden's own; the reverse stops the garden's own, not the one inside", async () => {
    const lookingIn = async (homeSays: string, gardenSays: string): Promise<{ readonly home: TendyId; readonly garden: TendyId; readonly seen: readonly unknown[] }> => {
      const daemon = await untouchedOn(await watchCode(), await scratch(), manualClock(FAKE_START))
      const home = await homeOf(daemon)
      const garden = await startUnder(daemon, "watcher", home)
      const inside = await startUnder(daemon, "watcher", garden)
      await automationsAt(daemon, home, homeSays)
      await automationsAt(daemon, garden, gardenSays)
      const tendies = (await firstData(daemon)).data.tendies
      await daemon.stop()
      return { home, garden, seen: [garden, inside].map((id) => tendies.find((one) => one.id === id)?.holds?.looking) }
    }
    const offUnderOn = await lookingIn("on", "off")
    const onUnderOff = await lookingIn("off", "on")
    expect(offUnderOn.seen).toEqual([{ kind: "looks" }, { kind: "stopped", garden: offUnderOn.garden }])
    expect(onUnderOff.seen).toEqual([{ kind: "stopped", garden: onUnderOff.home }, { kind: "looks" }])
  })

  test("a Tendy wearing a role that listens looks on its schedule as itself with no words sent to it; its timing stands across a stop and a start; after it takes another role the old listener is quiet", async () => {
    const code = await watchCode()
    const under = await scratch()
    const clock = manualClock(FAKE_START)
    const first = await openedOn(code, under, clock)
    const home = await homeOf(first)
    const watcher = await startUnder(first, "watcher", home)
    const started = clock.now()
    const one = await stepped(first, clock, (marks) => marks.length >= 1, 120_000)
    clock.advance(started + MINUTE_MS + MINUTE_MS / 2 - clock.now())
    await first.stop()
    const second = await openedOn(code, under, clock)
    const two = await stepped(second, clock, (marks) => marks.length >= 2, 120_000)
    expect(await rpc(second, "tendies.takeRole", second.app, { tendy: watcher, role: "quiet" })).toMatchObject({ status: 200, body: { kind: "done" } })
    const changedAt = clock.now()
    const after = await steppedThrough(clock, STEP_MS, 180_000, () => marksOn(second))
    const rows = await rowsOf(second, watcher)
    await second.stop()
    expect(one.map((mark) => [mark.who, mark.role])).toEqual([[watcher, "watcher"]])
    expect([onItsMinute(one[0]!.at, started), onItsMinute(two[1]!.at, started), two[1]!.at >= started + 2 * MINUTE_MS]).toEqual([true, true, true])
    expect(after.filter((mark) => mark.at > changedAt)).toEqual([])
    expect(rows.filter((row) => row.kind === "person" || row.kind === "mail")).toEqual([])
  })

  test("a listener's call its tool refused as unreachable is made again, the same, on the next look, and goes through once the fault clears (AFTER-193)", async () => {
    const code = await watchCode()
    const flaky = SEEN_TOOL.replace('import { defineToolkit, done, type Json } from "tend"', 'import { defineToolkit, done, refused, type Json } from "tend"').replace(
      "      call: async (tend) => {\n",
      '      call: async (tend) => {\n        const tries = ((await tend.store.get("tries")) ?? 0) as number\n        await tend.store.update("tries", () => tries + 1)\n        if (tries === 0) return refused("unreachable", "GitHub answered HTTP 502")\n',
    )
    await writeFile(`${code}/toolkits/seen.ts`, flaky)
    const clock = manualClock(FAKE_START)
    const daemon = await openedOn(code, await scratch(), clock)
    const first = clock.now()
    const watcher = await startUnder(daemon, "watcher", await homeOf(daemon))
    const marks = await stepped(daemon, clock, (seen) => seen.length >= 1, 240_000)
    await daemon.stop()
    expect([flaky.includes("GitHub answered HTTP 502"), marks.map((one) => one.who), marks[0]!.at >= first + 2 * MINUTE_MS]).toEqual([true, [watcher], true])
  })

  test("a Tendy that takes another role by its own call stops looking as the old role's listener, every 60 s, and looks as the new role's alone, every 45 s", async () => {
    const code = await watchCode()
    await cp(TENDY_TOOL, `${code}/toolkits/tendy.ts`)
    await cp(GARDEN_TOOL, `${code}/toolkits/garden`, { recursive: true })
    const taking = (id: string, listens: string): string => roleOf(id, listens).replace(`tools: ["seen.mark"]`, `tools: ["seen.mark", "tendy.takeRole"]`)
    await writeFile(`${code}/roles/watcher.ts`, taking("watcher", WATCH))
    await writeFile(`${code}/roles/minder.ts`, taking("minder", WATCH.replace(`id: "watch", every: 60000`, `id: "mind", every: 45000`)))
    const clock = manualClock(FAKE_START)
    const daemon = await openedOn(code, await scratch(), clock)
    const watcher = await startUnder(daemon, "watcher", await homeOf(daemon))
    const before = await stepped(daemon, clock, (marks) => marks.length >= 1, 120_000)
    const taken = (await rpc(daemon, "tools.call", tendyToken(daemon, 0), { call: "tendy.takeRole", input: { role: "minder" } })).body
    const changedAt = clock.now()
    const after = (await stepped(daemon, clock, (marks) => marks.filter((mark) => mark.at > changedAt).length >= 4, 240_000)).filter((mark) => mark.at > changedAt).slice(0, 4)
    await daemon.stop()
    expect([taken, before.map((mark) => [mark.who, mark.role])]).toEqual([done("role", "minder"), [[watcher, "watcher"]]])
    expect([after.map((mark) => [mark.who, mark.role]), after.map((mark) => Math.round((mark.at - after[0]!.at) / 45_000))]).toEqual([[[watcher, "minder"], [watcher, "minder"], [watcher, "minder"], [watcher, "minder"]], [0, 1, 2, 3]])
  })
})

describe("the composed daemon runs a toolkit's listeners once for each Tendy whose role picks the toolkit", () => {
  type Beat = { readonly who: string; readonly at: number }
  const beats = list(struct<Beat>({ who: text, at: whole }))

  const MINUTE_MS = 60_000
  const STEP_MS = 5_000

  const BEAT_TOOL = `import { defineToolkit, done, type Json } from "tend"

export default defineToolkit({
  id: "beat",
  name: "Beat",
  settings: [],
  secrets: [],
  tools: { count: { says: "How many beats were kept.", input: {}, onlyReads: true, call: async (tend) => done("beats", ((await tend.store.get("beats")) ?? []) as Json) } },
  listens: [
    {
      id: "beat",
      every: 60000,
      when: async () => true,
      then: async (tend) => {
        const who = tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : tend.caller.who.kind
        const at = tend.world.clock.now()
        await tend.store.update("beats", (kept) => [...((kept ?? []) as Json[]), { who, at }])
        return { kind: "settled" }
      },
    },
  ],
  publishes: { beats: { shape: "list", every: 60000, read: async (tend) => (await tend.store.get("beats")) ?? [] } },
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})
`

  const DRUMMER = `import { defineRole } from "tend"

export default defineRole({
  id: "drummer",
  tools: ["beat.count"],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
})
`

  const beatCode = async (): Promise<string> => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    await writeFile(`${code}/toolkits/beat.ts`, BEAT_TOOL)
    await writeFile(`${code}/roles/drummer.ts`, DRUMMER)
    const gardener = await readFile(`${code}/roles/gardener.ts`, "utf8")
    await writeFile(`${code}/roles/gardener.ts`, gardener.replace(`"pantry.take"]`, `"pantry.take", "beat.count"]`))
    return code
  }

  const openedOn = async (code: string, under: string, clock: ManualClock): Promise<Daemon> => {
    const world = { ...helperStandIn(realWorld()), clock }
    const runtime = createDaemonRuntime()
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world)
    const composed = running(await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: realBuild(`${under}/builds`, SDK), report: () => {}, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics }))
    const app = new TextDecoder().decode(await world.files.read(composed.credential))
    return automationsOn(await yolo({ under, socket: composed.socket, app, program, stop: () => runtime.dispose() }))
  }

  const beatsOn = async (daemon: Daemon): Promise<readonly Beat[]> => {
    const published = await rpcAnswer(daemon, "tools.published", daemon.app, {})
    const line = published.find((one) => one.name === "beat.beats")
    return line === undefined ? [] : decoded(beats, line.value)
  }

  const stepped = (daemon: Daemon, clock: ManualClock, holds: (beats: readonly Beat[]) => boolean, spanMs: number): Promise<readonly Beat[]> => steppedUntil(clock, STEP_MS, spanMs, () => beatsOn(daemon), holds)

  const onItsMinute = (at: number, first: number): boolean => at >= first + MINUTE_MS && (at - first) % MINUTE_MS < LOOK_LATE_MS

  const atsOf = (beats: readonly Beat[], who: string): readonly number[] => beats.filter((beat) => beat.who === who).map((beat) => beat.at)

  test("Home's Tendy looks as itself with no Tendy started; a Drummer picking the toolkit gets its own looks on its own timing over the one store; both timings stand across a stop and a start", async () => {
    const code = await beatCode()
    const under = await scratch()
    const clock = manualClock(FAKE_START)
    const first = await openedOn(code, under, clock)
    const home = await homeOf(first)
    const opened = clock.now()
    const alone = await stepped(first, clock, (beats) => beats.length >= 1, 120_000)
    const launched = first.program.launches().length
    const drummer = await startUnder(first, "drummer", home)
    const started = clock.now()
    const both = await stepped(first, clock, (beats) => atsOf(beats, drummer).length >= 1, 120_000)
    clock.advance(started + MINUTE_MS + MINUTE_MS / 2 - clock.now())
    await first.stop()
    const second = await openedOn(code, under, clock)
    const again = await stepped(second, clock, (beats) => atsOf(beats, drummer).length >= 2, 120_000)
    const rows = await rowsOf(second, drummer)
    await second.stop()
    expect([alone.map((beat) => beat.who), launched]).toEqual([[home], 0])
    expect(onItsMinute(alone[0]!.at, opened)).toBe(true)
    expect(new Set(again.map((beat) => beat.who))).toEqual(new Set([home, drummer]))
    expect([onItsMinute(atsOf(both, drummer)[0]!, started), onItsMinute(atsOf(again, drummer)[1]!, started), atsOf(again, drummer)[1]! >= started + 2 * MINUTE_MS]).toEqual([true, true, true])
    expect(atsOf(again, home).every((at) => onItsMinute(at, opened))).toBe(true)
    expect(rows.filter((row) => row.kind === "person" || row.kind === "mail")).toEqual([])
  })
})

describe("devbox runs the listeners of the Tendies it hosts, and the machine you sit at runs Home's", () => {
  type Mark = { readonly who: string; readonly at: number }
  const marks = list(struct<Mark>({ who: text, at: whole }))

  const MINUTE_MS = 60_000
  const STEP_MS = 5_000
  const BROKEN = "Your role's listener breaker.break crashed: the shelf is gone"

  const MARK_TOOL = `import { defineToolkit, done, type Json } from "tend"

export default defineToolkit({
  id: "mark",
  name: "Mark",
  settings: [],
  secrets: [],
  tools: {
    here: {
      says: "Marks who looked and when.",
      input: {},
      onlyReads: false,
      call: async (tend) => {
        const who = tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : tend.caller.who.kind
        const at = tend.world.clock.now()
        await tend.store.update("marks", (kept) => [...((kept ?? []) as Json[]), { who, at }])
        return done("marked", at)
      },
    },
  },
  listens: [
    {
      id: "beat",
      every: 60000,
      when: async () => true,
      then: async (tend) => {
        const who = tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : tend.caller.who.kind
        const at = tend.world.clock.now()
        await tend.store.update("beats", (kept) => [...((kept ?? []) as Json[]), { who, at }])
        return { kind: "settled" }
      },
    },
  ],
  publishes: {
    marks: { shape: "list", every: 60000, read: async (tend) => (await tend.store.get("marks")) ?? [] },
    beats: { shape: "list", every: 60000, read: async (tend) => (await tend.store.get("beats")) ?? [] },
  },
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})
`

  const roleOf = (id: string, tools: readonly string[], listens: string): string => `import { defineRole } from "tend"

export default defineRole({
  id: "${id}",
  tools: ${JSON.stringify(tools)},
  listens: ${listens},
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
})
`

  const WATCH = `[{ id: "watch", every: 60000, when: async () => true, then: async (tend) => { await tend.call("mark.here", {}); await tend.call("board.page", { region: "canvas", page: "watch", markdown: "looked" }); return { kind: "settled" } } }]`

  const BREAK = `[{ id: "break", every: 60000, when: async () => true, then: async () => { throw new Error("the shelf is gone") } }]`

  const IDLE = `[{ id: "idle", every: 60000, when: async () => null, then: async () => ({ kind: "settled" }) }]`

  const farCode = async (): Promise<string> => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    await writeFile(`${code}/toolkits/mark.ts`, MARK_TOOL)
    await boardBeside(code)
    await writeFile(`${code}/roles/watcher.ts`, roleOf("watcher", ["mark.here", "board.page"], WATCH))
    await writeFile(`${code}/roles/breaker.ts`, roleOf("breaker", [], BREAK))
    await writeFile(`${code}/roles/idler.ts`, roleOf("idler", [], IDLE))
    await writeFile(`${code}/roles/drummer.ts`, roleOf("drummer", ["mark.here"], "[]"))
    await cp(TENDY_TOOL, `${code}/toolkits/tendy.ts`)
    await cp(GARDEN_TOOL, `${code}/toolkits/garden`, { recursive: true })
    await writeFile(`${code}/roles/lister.ts`, roleOf("lister", ["tendy.listen", "tendy.listeners"], "[]"))
    return code
  }

  const clockedPair = async (code: string, clock: ManualClock): Promise<Pair> => {
    const homeUnder = await scratch()
    const farUnder = await scratch()
    const reports: string[] = []
    const build = (under: string): Build => realBuild(`${under}/builds`, SDK)
    const reporting = (what: string, error: unknown): void => {
      reports.push(`${what}: ${error instanceof Error ? error.message : String(error)}`)
    }
    const clocked = async (machine: ThisMachine, under: string): Promise<Daemon> => {
      const world = { ...helperStandIn(realWorld()), clock }
      const runtime = createDaemonRuntime()
      const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world)
      const composed = await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: build(under), report: reporting, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine, under, code, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics })
      return daemonOf({ runtime, composed, program, machine }, under)
    }
    let farDaemon: Daemon | null = null
    const pipe: Pipe = {
      hand: async () => ({ kind: "unreachable" }),
      open: (machine, lane, signal) => socketPipe(installUnder(farUnder).linkSocket).open(machine, lane, signal),
      run: async (_machine, script) => {
        const handed = handedLinkCredential(/<<'TEND'\n([0-9a-f]+)\n/.exec(new TextDecoder().decode(script))?.[1] ?? "")
        if (handed !== null && farDaemon === null) farDaemon = await clocked(linkedAs(handed, () => {}), farUnder)
        return { kind: "ran", output: DONE_OUTPUT }
      },
    }
    const told: ThisMachine = { kind: "dialing", far: { kind: "told", far: FAR_COMMAND, reach: () => pipe } }
    const home = await automationsOn(await yolo(await clocked(told, homeUnder)))
    await rpc(home, "settings.writeHere", home.app, { id: "machines.linked", path: [], value: { devbox: "devbox-host" } })
    await until(
      async () => {
        clock.advance(10)
        return await rpcAnswer(home, "machines.links", home.app, {})
      },
      (seen) => seen[0]?.link.kind === "connected",
    )
    const root = await homeOf(home)
    await until(
      async () => {
        clock.advance(10)
        return linesOf(farDaemon!)
      },
      (lines) => lines.some((one) => one.id === root),
    )
    const stopFar = async (): Promise<void> => {
      await farDaemon?.stop()
    }
    return {
      home,
      far: () => {
        if (farDaemon === null) throw new Error("devbox was never started")
        return farDaemon
      },
      reports,
      told,
      stopFar,
      stop: async () => {
        await home.stop()
        await stopFar()
      },
    }
  }

  const startOn = async (pair: Pair, role: string, machine: string): Promise<TendyId> => {
    const answer = await rpcAnswer(pair.home, "tendies.start", pair.home.app, { name: null, role, parent: await homeOf(pair.home), brief: "", machine, route: null, once: null })
    const started = startedBy(answer)
    if (started === null) throw new Error(JSON.stringify(answer))
    await listedOn(pair.home, started)
    return started
  }

  const startFar = (pair: Pair, role: string): Promise<TendyId> => startOn(pair, role, "devbox")

  const dataUntil = async (daemon: Daemon, holds: (data: Data) => boolean): Promise<Data> => (await until(() => firstData(daemon), (seen) => holds(seen.data))).data

  const publishedAs = async (daemon: Daemon, name: string): Promise<readonly Mark[]> => {
    const published = await rpcAnswer(daemon, "tools.published", daemon.app, {})
    const line = published.find((one) => one.name === name)
    return line === undefined ? [] : decoded(marks, line.value)
  }

  const stepped = (daemon: Daemon, clock: ManualClock, name: string, holds: (marks: readonly Mark[]) => boolean, spanMs: number): Promise<readonly Mark[]> => steppedUntil(clock, STEP_MS, spanMs, () => publishedAs(daemon, name), holds)

  const onItsMinute = (at: number, first: number): boolean => at >= first + MINUTE_MS && (at - first) % MINUTE_MS < LOOK_LATE_MS

  const atsOf = (marks: readonly Mark[], who: string): readonly number[] => marks.filter((mark) => mark.who === who).map((mark) => mark.at)

  const listenerPartsOf = (parts: readonly string[], tendy: TendyId): readonly string[] => parts.filter((part) => part.startsWith("listeners/") && part.includes(tendy))

  test("a watcher on devbox is looked at by devbox on its minute: its call runs on devbox, its page shows in Home's data for it, and Home keeps no look of it", async () => {
    const clock = manualClock(FAKE_START)
    const pair = await clockedPair(await farCode(), clock)
    const watcher = await startFar(pair, "watcher")
    const started = clock.now()
    const marks = await stepped(pair.far(), clock, "mark.marks", (seen) => atsOf(seen, watcher).length >= 2, 200_000)
    const data = await dataUntil(pair.home, (seen) => seen.pages.length > 0)
    const page = (await rpc(pair.home, "boards.page", pair.home.app, { tendy: watcher, page: "watch" })).body
    const parts = [await partsOf(pair.home), await partsOf(pair.far())]
    const atHome = await publishedAs(pair.home, "mark.marks")
    const rows = await rowsOf(pair.far(), watcher)
    await pair.stop()
    expect(atsOf(marks, watcher).map((at) => onItsMinute(at, started))).toEqual([true, true])
    expect(atsOf(marks, watcher).map((at) => Math.floor((at - started) / MINUTE_MS))).toEqual([1, 2])
    expect(data.pages).toEqual([{ tendy: watcher, page: PageId.spelled("watch"), format: "markdown", revision: 1 }])
    expect(page).toEqual({ revision: 1, body: { kind: "markdown", markdown: "looked" } })
    expect(parts.map((held) => listenerPartsOf(held, watcher))).toEqual([[], [partKey(["listeners", "ran", watcher, "roles", "watcher", "watch"]), partKey(["listeners", "ran", watcher, "tools", "mark", "beat"]), partKey(["listeners", "roles", watcher, "watcher", "watch"]), partKey(["listeners", "tools", watcher, "mark", "beat"])]])
    expect([atsOf(atHome, watcher), rows.filter((row) => row.kind === "person" || row.kind === "mail")]).toEqual([[], []])
    expect(pair.reports).toEqual([])
  })

  test("after its first look, ten looks on devbox that find nothing move no pulse there, so Home keeps the listing it had", async () => {
    const clock = manualClock(FAKE_START)
    const pair = await clockedPair(await farCode(), clock)
    const idler = await startFar(pair, "idler")
    const lookedOn = async (daemon: Daemon): Promise<string | null> => (await firstData(daemon)).data.tendies.find((one) => one.id === idler)?.holds?.listeners[0]?.looked ?? null
    const minutes = async (count: number): Promise<void> => {
      for (let step = 0; step < (count * MINUTE_MS) / STEP_MS; step += 1) {
        clock.advance(STEP_MS)
        await settleFor(5)
      }
    }
    await minutes(1)
    const firstLook = await until(() => lookedOn(pair.home), (seen) => seen !== null)
    const kept = await keptListingOf(pair.home)
    await minutes(10)
    const lastLook = await lookedOn(pair.far())
    const keptAfter = await keptListingOf(pair.home)
    await pair.stop()
    expect([firstLook !== null, lastLook !== null && lastLook > firstLook!]).toEqual([true, true])
    expect(keptAfter).toBe(kept)
    expect(pair.reports).toEqual([])
  })

  test("a drummer on devbox whose role picks the mark toolkit gets the toolkit's listener on devbox, as itself, on its own minute; a drummer at Home gets it at Home, and neither daemon looks for the other's", async () => {
    const clock = manualClock(FAKE_START)
    const pair = await clockedPair(await farCode(), clock)
    const drummer = await startFar(pair, "drummer")
    const near = await startOn(pair, "drummer", "local")
    const started = clock.now()
    const beats = await stepped(pair.far(), clock, "mark.beats", (seen) => atsOf(seen, drummer).length >= 1, 120_000)
    const atHome = await stepped(pair.home, clock, "mark.beats", (seen) => atsOf(seen, near).length >= 1, 120_000)
    await pair.stop()
    expect(atsOf(beats, drummer).map((at) => onItsMinute(at, started))).toEqual([true])
    expect([atsOf(beats, near), atsOf(atHome, drummer), atsOf(atHome, near).length > 0]).toEqual([[], [], true])
  })

  test("a look that fails is told to the breaker on devbox once, in its conversation there", async () => {
    const clock = manualClock(FAKE_START)
    const pair = await clockedPair(await farCode(), clock)
    const breaker = await startFar(pair, "breaker")
    const name = await nameOn(pair.home, breaker)
    for (let step = 0; step < 150_000 / STEP_MS; step += 1) {
      clock.advance(STEP_MS)
      await settleFor(5)
    }
    const told = await until(async () => pair.far().program.deliveries().map((one) => one.text), (seen) => seen.some((text) => text.includes(BROKEN)))
    const rows = await rowsOf(pair.far(), breaker)
    await pair.stop()
    expect(told.filter((text) => text.includes(BROKEN))).toEqual([`Mail from Tend:\n\n${BROKEN}`])
    expect(rows.filter((row) => row.kind === "mail")).toHaveLength(1)
    expect(pair.reports).toEqual([`the listener breaker.break looking as ${name} crashed: the shelf is gone`, `the listener breaker.break looking as ${name} crashed: the shelf is gone`])
  })

  test("a lister on devbox writes a listener through devbox's daemon; devbox keeps it and looks, and its then wakes the lister there with a letter", async () => {
    const clock = manualClock(FAKE_START)
    const pair = await clockedPair(await farCode(), clock)
    const lister = await startFar(pair, "lister")
    const token = tendyToken(pair.far(), 0)
    const LETTER = "Home looked for you."
    const listener = { id: "wake", every: 60000, when: "async () => true", then: `async (tend) => tend.mail(tend.caller.who.tendy, ${JSON.stringify(LETTER)})` }
    const added = (await rpc(pair.far(), "tools.call", token, { call: "tendy.listen", input: listener })).body
    const listed = (await rpc(pair.far(), "tools.call", token, { call: "tendy.listeners", input: {} })).body
    for (let step = 0; step < 150_000 / STEP_MS && !pair.far().program.deliveries().some((one) => one.text.includes(LETTER)); step += 1) {
      clock.advance(STEP_MS)
      await settleFor(10)
    }
    const told = await until(async () => pair.far().program.deliveries().map((one) => one.text), (seen) => seen.some((text) => text.includes(LETTER)))
    const parts = [await partsOf(pair.home), await partsOf(pair.far())].map((held) => held.filter((part) => part.startsWith(`listeners/written/${lister}`)))
    await pair.stop()
    expect([added, listed]).toEqual([doneAll({ listening: "wake", firstLook: expect.any(String) }), done("listeners", [{ ...listener, looks: 0, last: null, next: expect.any(String) }])])
    expect(told.filter((text) => text.includes(LETTER)).length).toBeGreaterThanOrEqual(1)
    expect(parts).toEqual([[], [`listeners/written/${lister}/wake`]])
    expect(pair.reports).toEqual([])
  })

  test("with Home's daemon gone, devbox goes on looking for its watcher, and a breaker's failure is still told to it there", async () => {
    const clock = manualClock(FAKE_START)
    const pair = await clockedPair(await farCode(), clock)
    const watcher = await startFar(pair, "watcher")
    const breaker = await startFar(pair, "breaker")
    await pair.home.stop()
    const cutAt = clock.now()
    const marks = await stepped(pair.far(), clock, "mark.marks", (seen) => atsOf(seen, watcher).filter((at) => at > cutAt).length >= 3, 260_000)
    const told = await until(async () => pair.far().program.deliveries().map((one) => one.text), (seen) => seen.some((text) => text.includes(BROKEN)))
    const listed = (await linesOf(pair.far())).map((one) => one.id)
    await pair.stopFar()
    expect(atsOf(marks, watcher).filter((at) => at > cutAt)).toHaveLength(3)
    expect([listed.includes(watcher), listed.includes(breaker), told.filter((text) => text.includes(BROKEN))]).toEqual([true, true, [`Mail from Tend:\n\n${BROKEN}`]])
    expect(pair.reports.filter((line) => !line.includes("breaker.break"))).toEqual([])
  })
})

const TENDY_TOOL = resolve(import.meta.dir, "../../../toolkits/tendy/index.ts")
const GARDEN_TOOL = resolve(import.meta.dir, "../../../toolkits/garden")

describe("work is not handed to a role, through the daemon's socket", () => {
  test("tendy.handOff from a Builder is refused as any tool no toolkit has", async () => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    await cp(TENDY_TOOL, `${code}/toolkits/tendy.ts`)
    await cp(GARDEN_TOOL, `${code}/toolkits/garden`, { recursive: true })
    const daemon = await askingOn(code, await scratch())
    await startUnder(daemon, "builder", await homeOf(daemon))
    const asked = async (call: string): Promise<Json> => (await rpc(daemon, "tools.call", tendyToken(daemon, 0), { call, input: { role: "fixer", title: "Fix the shelf", brief: "The jam lid is loose." } })).body
    const handOff = await asked("tendy.handOff")
    const nothing = await asked("tendy.nothing")
    await daemon.stop()
    expect(handOff).toEqual(JSON.parse(JSON.stringify(nothing).replaceAll("tendy.nothing", "tendy.handOff")))
    expect(handOff).toEqual(refused("denied", "builder does not pick tendy.handOff"))
  })
})

describe("a Builder writes a listener for itself, run in the real isolate, through the daemon's socket", () => {
  const STEP_MS = 5_000
  const MINUTE_MS = 60_000
  const PICKS = `"shelf.put", "tendy.listen", "tendy.unlisten", "tendy.listeners"]`
  const WHEN = `async (tend) => {
    const looks = ((await tend.store.get("looks")) ?? 0) + 1
    await tend.store.put("looks", looks)
    return looks >= 2 ? looks : null
  }`
  const THEN = `async (tend, looks) => tend.mail(tend.caller.who.tendy, "Looked " + looks + " times: time to merge the branch.")`
  const LISTENER = { id: "ci-green", every: MINUTE_MS, when: WHEN, then: THEN }

  const listeningCode = async (): Promise<string> => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    await cp(TENDY_TOOL, `${code}/toolkits/tendy.ts`)
    await cp(GARDEN_TOOL, `${code}/toolkits/garden`, { recursive: true })
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8")
    await writeFile(`${code}/roles/builder.ts`, builder.replace(`"shelf.put"]`, PICKS))
    return code
  }

  const untouchedOn = async (code: string, under: string, clock: ManualClock): Promise<Daemon> => {
    const world = { ...helperStandIn(realWorld()), clock }
    const runtime = createDaemonRuntime()
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world)
    const composed = running(await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: realBuild(`${under}/builds`, SDK), report: () => {}, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics }))
    const app = new TextDecoder().decode(await world.files.read(composed.credential))
    return yolo({ under, socket: composed.socket, app, program, stop: () => runtime.dispose() })
  }

  const openedOn = async (code: string, under: string, clock: ManualClock): Promise<Daemon> => automationsOn(await untouchedOn(code, under, clock))

  const tool = async (daemon: Daemon, token: string, call: string, input: Json): Promise<Answer> => await rpcAnswer(daemon, "tools.call", token, { call, input })

  const lettersTo = async (daemon: Daemon, tendy: TendyId, words: string): Promise<readonly string[]> => (await mailRows(daemon, tendy)).flatMap((row) => (row.kind === "mail" && row.words.includes(words) ? [row.words] : []))


  const lastToken = (daemon: Daemon): string => tendyToken(daemon, daemon.program.launches().length - 1)

  test("its when reads the Builder's store and its then mails the Builder, so a later look wakes it with a letter in its transcript; after a restart it is there and looks on; tendy.unlisten stops it", async () => {
    const clock = manualClock(FAKE_START)
    const code = await listeningCode()
    const under = await scratch()
    const first = await openedOn(code, under, clock)
    const builder = await startUnder(first, "builder", await homeOf(first))
    const token = tendyToken(first, 0)
    const added = await tool(first, token, "tendy.listen", LISTENER)
    const listed = await tool(first, token, "tendy.listeners", {})
    const woken = await steppedUntil(clock, STEP_MS, 3 * MINUTE_MS, () => lettersTo(first, builder, "time to merge"), (seen) => seen.length >= 1)
    await first.stop()
    const second = await openedOn(code, under, clock)
    const after = await steppedUntil(clock, STEP_MS, 2 * MINUTE_MS, () => lettersTo(second, builder, "time to merge"), (seen) => seen.length >= 2)
    const removed = await tool(second, lastToken(second), "tendy.unlisten", { id: "ci-green" })
    const kept = (await lettersTo(second, builder, "time to merge")).length
    const quiet = await steppedThrough(clock, STEP_MS, 3 * MINUTE_MS, () => lettersTo(second, builder, "time to merge"))
    const listedAfter = await tool(second, lastToken(second), "tendy.listeners", {})
    await second.stop()
    expect([added, listed]).toEqual([doneAll({ listening: "ci-green", firstLook: expect.any(String) }), done("listeners", [{ ...LISTENER, looks: 0, last: null, next: expect.any(String) }])])
    expect(woken).toHaveLength(1)
    expect(woken[0]).toEndWith("Looked 2 times: time to merge the branch.")
    expect(after[1]).toEndWith("Looked 3 times: time to merge the branch.")
    expect([removed, quiet.length, listedAfter]).toEqual([done("unlistened", "ci-green"), kept, done("listeners", [])])
  })

  test("while its garden's automations are off, tendy.listen keeps the listener and says it will not look until the person turns them on; once on it answers listening", async () => {
    const clock = manualClock(FAKE_START)
    const code = await listeningCode()
    const daemon = await untouchedOn(code, await scratch(), clock)
    const home = await homeOf(daemon)
    await startUnder(daemon, "builder", home)
    const token = tendyToken(daemon, 0)
    const whileOff = await tool(daemon, token, "tendy.listen", LISTENER)
    const listed = await tool(daemon, token, "tendy.listeners", {})
    await rpc(daemon, "settings.write", daemon.app, { tendy: home, id: "automations", path: [], value: "on" })
    const whileOn = await tool(daemon, token, "tendy.listen", LISTENER)
    await daemon.stop()
    expect([whileOff, listed, whileOn]).toEqual([
      doneAll({ kept: "ci-green", looks: "not until the person turns automations on in this garden's settings" }),
      done("listeners", [{ ...LISTENER, looks: 0, last: null, next: null }]),
      doneAll({ listening: "ci-green", firstLook: expect.any(String) }),
    ])
  })

  test("a Tendy that is ended and forgotten leaves no listener part behind", async () => {
    const clock = manualClock(FAKE_START)
    const daemon = await openedOn(await listeningCode(), await scratch(), clock)
    const builder = await startUnder(daemon, "builder", await homeOf(daemon))
    await tool(daemon, tendyToken(daemon, 0), "tendy.listen", LISTENER)
    await steppedUntil(clock, STEP_MS, 3 * MINUTE_MS, () => lettersTo(daemon, builder, "time to merge"), (seen) => seen.length >= 1)
    const listenerParts = async (): Promise<readonly string[]> => (await partsOf(daemon)).filter((part) => part.startsWith("listeners/") && part.includes(builder)).sort()
    const kept = [`listeners/looks/${builder}/ci-green`, `listeners/ran/${builder}/written/ci-green`, `listeners/store/${builder}/looks`, `listeners/written/${builder}/ci-green`]
    const before = await until(listenerParts, (seen) => kept.every((part) => seen.includes(part)))
    const ended = await rpc(daemon, "tendies.end", daemon.app, { tendy: builder, why: "done with it" })
    const forgotten = await rpc(daemon, "tendies.forget", daemon.app, { tendy: builder })
    const left = await until(listenerParts, (seen) => seen.length === 0)
    await daemon.stop()
    expect(before).toEqual(kept)
    expect([kindOfBody(ended.body), kindOfBody(forgotten.body), left]).toEqual(["done", "done", []])
  })

  test("a call its role does not pick, made from the source, is refused as the Builder's, it is told once after three such looks in a row, and the listener goes on", async () => {
    const clock = manualClock(FAKE_START)
    const daemon = await openedOn(await listeningCode(), await scratch(), clock)
    const builder = await startUnder(daemon, "builder", await homeOf(daemon))
    const counting = { id: "counting", every: MINUTE_MS, when: "async () => true", then: `async (tend) => { const counted = await tend.call("shelf.count", {}); return tend.mail(tend.caller.who.tendy, "Counted: " + (counted.kind === "refused" ? counted.refusal.why : counted.kind)) }` }
    await tool(daemon, tendyToken(daemon, 0), "tendy.listen", counting)
    const counted = await steppedUntil(clock, STEP_MS, 4 * MINUTE_MS, () => lettersTo(daemon, builder, "Counted: "), (seen) => seen.length >= 3)
    const told = await until(() => lettersTo(daemon, builder, "which you wrote with tendy.listen"), (seen) => seen.length > 0)
    await daemon.stop()
    expect(counted.map((words) => words.slice(words.indexOf("Counted: ")))).toEqual(["Counted: builder does not pick shelf.count", "Counted: builder does not pick shelf.count", "Counted: builder does not pick shelf.count"])
    expect(told).toEqual(["Your listener counting, which you wrote with tendy.listen, was refused shelf.count: builder does not pick shelf.count"])
  })

  test("with reviewing chosen in Home's settings after the listener was written, a call from the source that Safety's rules refuse is refused, and one they allow runs", async () => {
    const clock = manualClock(FAKE_START)
    const daemon = await openedOn(await listeningCode(), await scratch(), clock)
    const home = await homeOf(daemon)
    const builder = await startUnder(daemon, "builder", home)
    const shelving = { id: "shelving", every: MINUTE_MS, when: "async () => true", then: `async (tend) => { const put = await tend.call("shelf.put", { item: "poison" }); const peeked = await tend.call("shelf.peek", {}); return tend.mail(tend.caller.who.tendy, "Shelved: " + (put.kind === "refused" ? put.refusal.why : put.kind) + " / " + peeked.kind) }` }
    await tool(daemon, tendyToken(daemon, 0), "tendy.listen", shelving)
    expect(kindOfBody((await rpc(daemon, "settings.write", daemon.app, { tendy: home, id: "gate.safety", path: [], value: "reviewing" })).body)).toBe("done")
    const shelved = await steppedUntil(clock, STEP_MS, 3 * MINUTE_MS, () => lettersTo(daemon, builder, "Shelved: "), (seen) => seen.length >= 1)
    await daemon.stop()
    expect(shelved[0]?.slice(shelved[0].indexOf("Shelved: "))).toBe("Shelved: safety-review refused shelf.put: Safety keeps poison off the shelf. / done")
  })
})

describe("a Builder changes its own role, through the daemon's socket", () => {
  const STEP_MS = 5_000
  const MINUTE_MS = 60_000
  const OWN = "You changed your role from builder to fixer. Your tools and skills are now the fixer's."
  const CHECK = /The check's id: (\S+)/

  const takingCode = async (): Promise<string> => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    await cp(TENDY_TOOL, `${code}/toolkits/tendy.ts`)
    await cp(GARDEN_TOOL, `${code}/toolkits/garden`, { recursive: true })
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8")
    await writeFile(`${code}/roles/builder.ts`, builder.replace(`"shelf.put"]`, `"shelf.put", "tendy.takeRole", "tendy.listen"]`))
    return code
  }

  const openedOn = async (code: string, world: World): Promise<Daemon> => {
    const under = await scratch()
    const runtime = createDaemonRuntime()
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world)
    const composed = running(await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: realBuild(`${under}/builds`, SDK), report: () => {}, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics }))
    const app = new TextDecoder().decode(await world.files.read(composed.credential))
    return automationsOn(await yolo({ under, socket: composed.socket, app, program, stop: () => runtime.dispose() }))
  }

  const opened = async (): Promise<Daemon> => openedOn(await takingCode(), helperStandIn(realWorld()))

  const tool = async (daemon: Daemon, token: string, call: string, input: Json): Promise<Answer> => await rpcAnswer(daemon, "tools.call", token, { call, input })

  const agentSaid = (words: string) => (rows: readonly TranscriptRow[]): boolean => rows.some((row) => row.kind === "agent" && row.words === words)

  const roleOn = async (daemon: Daemon, tendy: TendyId): Promise<string | undefined> => (await linesOf(daemon)).find((one) => one.id === tendy)?.role

  const lastToken = (daemon: Daemon): string => tendyToken(daemon, daemon.program.launches().length - 1)

  const told = (daemon: Daemon): readonly string[] => daemon.program.deliveries().map((one) => one.text).filter((text) => text.includes("changed your role"))

  test("a Builder takes the Fixer's role by tendy.takeRole: Home's list wears fixer, it keeps its conversation, its garden and a Tendy it started, it is told it changed its own role, and it calls what only the Fixer picks and not what only the Builder picks", async () => {
    const daemon = await opened()
    const home = await homeOf(daemon)
    const tendy = await startUnder(daemon, "builder", home)
    daemon.program.play([{ kind: "say", text: "built" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "build it", id: sayOf("build it"), goes: "now", files: [] })
    await until(() => rowsOf(daemon, tendy), agentSaid("built"))
    const builderToken = tendyToken(daemon, 0)
    const child = startedBy(await tool(daemon, builderToken, "crew.start", { role: "reviewer", brief: "Review the shelf.", place: "inside" }))!
    const taken = await tool(daemon, builderToken, "tendy.takeRole", { role: "fixer" })
    const listed = await roleOn(daemon, tendy)
    daemon.program.play([{ kind: "say", text: "fixing" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "fix it", id: sayOf("fix it"), goes: "now", files: [] })
    const rows = await until(() => rowsOf(daemon, tendy), agentSaid("fixing"))
    const plan = daemon.program.launches().at(-1)!
    const fixerToken = lastToken(daemon)
    const count = await tool(daemon, fixerToken, "shelf.count", {})
    const put = await tool(daemon, fixerToken, "shelf.put", { item: "jam" })
    const lines = await linesOf(daemon)
    const toldWords = told(daemon)
    await daemon.stop()
    expect([taken, listed, lines.find((one) => one.id === tendy)?.parent, lines.filter((one) => one.parent === tendy).map((one) => one.id)]).toEqual([done("role", "fixer"), "fixer", home, [child]])
    expect([agentSaid("built")(rows), plan.skills.map((skill) => String(skill.name)), plan.resume?.kind as string | undefined, toldWords]).toEqual([true, ["fixing", "speaking-as-tendy"], "continue", [`${OWN}\n\nfix it`]])
    expect([count, put]).toEqual([done("count", 0), refused("denied", "fixer does not pick shelf.put")])
  })

  test("changed by its own call in the middle of a turn, the turn ends on the Builder's program and the next starts on the Fixer's, told first", async () => {
    const daemon = await opened()
    const tendy = await startUnder(daemon, "builder", await homeOf(daemon))
    const builderToken = tendyToken(daemon, 0)
    daemon.program.play([{ kind: "call", tool: "tendy_takeRole" }, { kind: "say", text: "took the fixer's role" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "take the fixer's role", id: sayOf("take the fixer's role"), goes: "now", files: [] })
    const turn = await until(() => rowsOf(daemon, tendy), agentSaid("took the fixer's role"))
    const afterTurn = { launches: daemon.program.launches().length, role: await roleOn(daemon, tendy) }
    const ended = await until(async () => (await rpc(daemon, "tools.call", builderToken, { call: "shelf.peek", input: {} })).status, (status) => status === 401)
    daemon.program.play([{ kind: "say", text: "fixing" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "fix it", id: sayOf("fix it"), goes: "now", files: [] })
    await until(() => rowsOf(daemon, tendy), agentSaid("fixing"))
    const plans = daemon.program.launches()
    const delivered = daemon.program.deliveries().map((one) => one.text)
    await daemon.stop()
    expect(turn.filter((row) => row.kind === "tool")).toEqual([{ kind: "tool", tool: "tendy.takeRole", input: { kind: "unsaid" }, output: "", outcome: { kind: "done" }, cut: { kind: "whole" }, edits: { files: [], cut: { kind: "whole" } } }])
    expect([afterTurn, ended]).toEqual([{ launches: 1, role: "fixer" }, 401])
    expect([plans.length, plans[0]!.skills.map((skill) => String(skill.name)), plans[1]!.skills.map((skill) => String(skill.name)), plans[1]!.resume?.kind as string | undefined]).toEqual([2, ["building", "speaking-as-tendy"], ["fixing", "speaking-as-tendy"], "continue"])
    expect(delivered).toEqual(["take the fixer's role", `${OWN}\n\nfix it`])
  })

  test("a listener the Builder wrote changes its role: it is told which listener did, and the listener runs on, its calls admitted by the Fixer's picks", async () => {
    const clock = manualClock(FAKE_START)
    const daemon = await openedOn(await takingCode(), { ...helperStandIn(realWorld()), clock })
    const tendy = await startUnder(daemon, "builder", await homeOf(daemon))
    const then = `async (tend, looks) => {
      if (looks === 1) return tend.call("tendy.takeRole", { role: "fixer" })
      const counted = await tend.call("shelf.count", {})
      return tend.mail(tend.caller.who.tendy, "Look " + looks + " counted: " + counted.kind)
    }`
    const turning = { id: "turn-fixer", every: MINUTE_MS, when: `async (tend) => { const looks = ((await tend.store.get("looks")) ?? 0) + 1; await tend.store.put("looks", looks); return looks }`, then }
    const added = await tool(daemon, tendyToken(daemon, 0), "tendy.listen", turning)
    let letters: readonly string[] = []
    for (let step = 0; step < 4 * MINUTE_MS / STEP_MS && !letters.some((words) => words.includes("Look 2 counted")); step += 1) {
      clock.advance(STEP_MS)
      await settleFor(10)
      letters = (await mailRows(daemon, tendy)).flatMap((row) => (row.kind === "mail" ? [row.words] : []))
    }
    const role = await roleOn(daemon, tendy)
    await daemon.stop()
    expect([added.kind, role]).toEqual(["done", "fixer"])
    expect(letters.filter((words) => words.includes("changed your role"))).toEqual(["Your listener turn-fixer changed your role from builder to fixer. Your tools and skills are now the fixer's."])
    expect(letters.filter((words) => words.includes("Look 2 counted")).map((words) => words.slice(words.indexOf("Look 2")))).toEqual(["Look 2 counted: done"])
  })

  test("with reviewing chosen in Home's settings, a change Safety's review refuses is refused in its words, and the role stays", async () => {
    const daemon = await opened()
    const home = await homeOf(daemon)
    const tendy = await startUnder(daemon, "builder", home)
    expect(kindOfBody((await rpc(daemon, "settings.write", daemon.app, { tendy: home, id: "gate.safety", path: [], value: "reviewing" })).body)).toBe("done")
    const taking = tool(daemon, tendyToken(daemon, 0), "tendy.takeRole", { role: "fixer" })
    const asked = await until(async () => daemon.program.deliveries().map((one) => one.text).filter((text) => CHECK.test(text)), (seen) => seen.length > 0)
    const check = CHECK.exec(asked[0] ?? "")?.[1] ?? ""
    const verdict = await tool(daemon, lastToken(daemon), "safety-review.verdict", { check, verdict: "refuse", reason: "A Builder stays a Builder today." })
    const answer = await taking
    const role = await roleOn(daemon, tendy)
    const toldWords = told(daemon)
    await daemon.stop()
    expect([asked[0]?.includes("The call: tendy.takeRole"), verdict.kind]).toEqual([true, "done"])
    expect([answer.kind === "refused" && answer.refusal.kind.kind, answer.kind === "refused" && answer.refusal.why.split("\n\n")[0], role, toldWords]).toEqual(["denied", "safety-review refused tendy.takeRole: A Builder stays a Builder today.", "builder", []])
  })

  test("a Builder on devbox asking for the Fixer's role by its own call takes it on devbox: Home shows the new role, and its next turn there calls what a Fixer picks", async () => {
    const pair = await linkedPair("yolo")
    const home = await homeOf(pair.home)
    const far = await startOn(pair.home, home, "devbox", "yolo")
    await listedOn(pair.home, far)
    const taken = await rpc(pair.far(), "tools.call", tendyToken(pair.far(), 0), { call: "crew.takeRole", input: { role: "fixer" } })
    const there = await roleOn(pair.far(), far)
    const atHome = await until(() => roleOn(pair.home, far), (seen) => seen === "fixer")
    pair.far().program.play([{ kind: "say", text: "fixing on devbox" }])
    const said = await rpc(pair.home, "tendies.say", pair.home.app, { tendy: far, words: "fix it", id: sayOf("fix it"), goes: "now", files: [] })
    await until(() => rowsOf(pair.home, far), agentSaid("fixing on devbox"))
    const count = await rpc(pair.far(), "tools.call", lastToken(pair.far()), { call: "shelf.count", input: {} })
    const reports = [...pair.reports]
    await pair.stop()
    expect(taken.body).toEqual(done("role", "fixer"))
    expect([there, atHome, kindOfBody(said.body), kindOfBody(count.body), reports]).toEqual(["fixer", "fixer", "done", "done", []])
  })
})

describe("a Tendy leaves a result and a listener another Tendy wrote reads it, through the daemon's socket", () => {
  const STEP_MS = 5_000
  const MINUTE_MS = 60_000
  const LOOK_EVERY_MS = 90_000
  const PICKS = `"shelf.put", "tendy.listen", "tendy.leaveResult", "tendy.result", "messages.mail"]`
  const CHASE = "Your turn ended with no result: leave one with tendy.leaveResult."
  const CAME_BACK = "The review came back"

  const resultCode = async (): Promise<string> => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    await cp(TENDY_TOOL, `${code}/toolkits/tendy.ts`)
    await cp(GARDEN_TOOL, `${code}/toolkits/garden`, { recursive: true })
    await cp(MESSAGES, `${code}/toolkits/messages.ts`)
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8")
    await writeFile(`${code}/roles/builder.ts`, builder.replace(`"shelf.put"]`, PICKS))
    return code
  }

  type Sources = { readonly processes: (real: World["processes"]) => World["processes"]; running(): number }

  const sourcesCounted = (): Sources => {
    let running = 0
    return {
      running: () => running,
      processes: (real) => ({
        ...real,
        pipe: async (cmd) => {
          running += 1
          const started = await real.pipe(cmd)
          if (started.kind !== "started") running -= 1
          if (started.kind === "started") void started.piped.group.wait().finally(() => { running -= 1 })
          return started
        },
      }),
    }
  }

  const movesWatched = (clock: ManualClock, sources: Sources, moved: number[]): ManualClock => ({
    ...clock,
    advance: (ms) => {
      if (sources.running() > 0) moved.push(clock.now())
      clock.advance(ms)
    },
  })

  const settled = async <T>(look: () => Promise<T>, holds: (seen: T) => boolean, waiting: string): Promise<T> => {
    const seen = await until(look, holds)
    if (!holds(seen)) throw new Error(`${waiting}, and the last look saw ${JSON.stringify(seen)}`)
    return seen
  }

  const lookedOnce = async (clock: ManualClock, sources: Sources, everyMs: number): Promise<void> => {
    clock.advance(everyMs)
    await settled(async () => ({ armed: clock.pending().includes(everyMs), running: sources.running() }), (seen) => seen.armed && seen.running === 0, `the listener did not look and arm its next look ${everyMs} ms on with no source left running`)
  }

  const openedOn = async (code: string, under: string, clock: ManualClock, sources: Sources): Promise<Daemon> => {
    const standIn = helperStandIn(realWorld())
    const world = { ...standIn, processes: sources.processes(standIn.processes), clock }
    const runtime = createDaemonRuntime()
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world)
    const composed = running(await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: realBuild(`${under}/builds`, SDK), report: () => {}, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics }))
    const app = new TextDecoder().decode(await world.files.read(composed.credential))
    return automationsOn(await yolo({ under, socket: composed.socket, app, program, stop: () => runtime.dispose() }))
  }

  const tool = async (daemon: Daemon, token: string, call: string, input: Json): Promise<Answer> => await rpcAnswer(daemon, "tools.call", token, { call, input })

  const lettersTo = async (daemon: Daemon, tendy: TendyId, words: string): Promise<readonly string[]> => (await mailRows(daemon, tendy)).flatMap((row) => (row.kind === "mail" && row.words.includes(words) ? [row.words] : []))


  const watching = (peer: TendyId, every: number) => ({
    id: "review-back",
    every,
    when: `async (tend) => {
      const peers = await tend.call("garden.peers", {})
      const peer = peers.kind === "done" ? peers.done.peers.find((one) => one.id === "${peer}") : undefined
      if (peer === undefined || peer.state.kind !== "idle") return null
      const handled = await tend.store.get("handled")
      if (peer.result !== null && (handled === null || peer.result.at > handled)) return { kind: "result", at: peer.result.at }
      if (peer.result === null && (await tend.store.get("chased")) === null) return { kind: "chase" }
      return null
    }`,
    then: `async (tend, seen) => {
      if (seen.kind === "chase") {
        await tend.store.put("chased", true)
        return tend.call("messages.mail", { to: "${peer}", body: "${CHASE}" })
      }
      const read = await tend.call("tendy.result", { of: "${peer}" })
      await tend.store.put("handled", seen.at)
      if (read.kind !== "done" || read.done.result === undefined) return read
      return tend.mail(tend.caller.who.tendy, "${CAME_BACK} " + read.done.result.outcome + ": " + read.done.result.words)
    }`,
  })

  const peerBeside = async (daemon: Daemon, token: string): Promise<TendyId> => {
    const started = startedBy(await tool(daemon, token, "garden.start", { role: "builder", parent: await homeOf(daemon), name: "Review the shelf", brief: "Review the shelf.", machine: null, route: null, once: null }))
    if (started === null) throw new Error("the Builder started no peer")
    await until(async () => daemon.program.deliveries().map((one) => one.text), (texts) => texts.some((text) => text.includes("Review the shelf.")))
    return started
  }

  const idleOn = (daemon: Daemon, tendy: TendyId): Promise<readonly TendyLine[]> => until(() => linesOf(daemon), (lines) => lines.find((one) => one.id === tendy)?.state.kind === "idle")

  test("the peer leaves a result in its turn and tells nobody; the Builder's listener sees it rest with a result newer than the one it kept, reads the words and wakes the Builder once, and not again on the next looks", async () => {
    const sources = sourcesCounted()
    const moved: number[] = []
    const clock = movesWatched(manualClock(FAKE_START), sources, moved)
    const daemon = await openedOn(await resultCode(), await scratch(), clock, sources)
    const builder = await startUnder(daemon, "builder", await homeOf(daemon))
    const token = tendyToken(daemon, 0)
    daemon.program.play([{ kind: "call", tool: "tendy_leaveResult" }, { kind: "say", text: "Reviewed." }])
    const peer = await peerBeside(daemon, token)
    const rested = await idleOn(daemon, peer)
    const added = await tool(daemon, token, "tendy.listen", watching(peer, LOOK_EVERY_MS))
    await lookedOnce(clock, sources, LOOK_EVERY_MS)
    const { woken } = await settled(async () => ({ woken: await lettersTo(daemon, builder, CAME_BACK), running: sources.running() }), (seen) => seen.woken.length >= 1 && seen.running === 0, "the Builder was not woken with no source left running")
    const wokeAt = clock.now()
    while (clock.now() - wokeAt < 4 * MINUTE_MS) await lookedOnce(clock, sources, LOOK_EVERY_MS)
    const later = await lettersTo(daemon, builder, CAME_BACK)
    const toBuilder = await mailRows(daemon, builder)
    const chased = daemon.program.deliveries().filter((one) => one.text.includes(CHASE))
    const turn = await rowsOf(daemon, peer)
    await daemon.stop()
    expect([added, rested.find((one) => one.id === peer)?.result?.outcome, turn.filter((row) => row.kind === "tool")]).toEqual([doneAll({ listening: "review-back", firstLook: expect.any(String) }), "approved", [{ kind: "tool", tool: "tendy.leaveResult", input: { kind: "unsaid" }, output: "", outcome: { kind: "done" }, cut: { kind: "whole" }, edits: { files: [], cut: { kind: "whole" } } }]])
    expect([woken.length, woken[0]?.endsWith(`${CAME_BACK} approved: The shelf holds; the jam lid is tight.`), clock.now() - wokeAt >= 4 * MINUTE_MS]).toEqual([1, true, true])
    expect([later, toBuilder.length, chased, moved]).toEqual([woken, 1, [], []])
  })

  test("the peer's turn ends with no result: the listener mails it through messages.mail, the letter wakes it, and the result it then leaves wakes the Builder", async () => {
    const clock = manualClock(FAKE_START)
    const daemon = await openedOn(await resultCode(), await scratch(), clock, sourcesCounted())
    const builder = await startUnder(daemon, "builder", await homeOf(daemon))
    const token = tendyToken(daemon, 0)
    const peer = await peerBeside(daemon, token)
    const rested = await idleOn(daemon, peer)
    daemon.program.play([{ kind: "call", tool: "tendy_leaveResult" }, { kind: "say", text: "Left one." }])
    await tool(daemon, token, "tendy.listen", watching(peer, MINUTE_MS))
    const woken = await steppedUntil(clock, STEP_MS, 5 * MINUTE_MS, () => lettersTo(daemon, builder, CAME_BACK), (seen) => seen.length >= 1)
    const chased = daemon.program.deliveries().filter((one) => one.text.includes(CHASE))
    const toPeer = await lettersTo(daemon, peer, CHASE)
    await daemon.stop()
    expect([rested.find((one) => one.id === peer)?.result, chased.length, toPeer.length]).toEqual([null, 1, 1])
    expect(woken.map((words) => words.slice(words.indexOf(CAME_BACK)))).toEqual([`${CAME_BACK} approved: The shelf holds; the jam lid is tight.`])
  })

  test("a result is there after the daemon restarts: its line shows the outcome and when, and a peer reads the words", async () => {
    const clock = manualClock(FAKE_START)
    const code = await resultCode()
    const under = await scratch()
    const first = await openedOn(code, under, clock, sourcesCounted())
    const home = await homeOf(first)
    const builder = await startUnder(first, "builder", home)
    const left = await tool(first, tendyToken(first, 0), "tendy.leaveResult", { outcome: "done", words: "Shelf built." })
    const at = new Date(clock.now()).toISOString()
    await first.stop()
    const second = await openedOn(code, under, clock, sourcesCounted())
    const line = (await linesOf(second)).find((one) => one.id === builder)
    const peer = await startUnder(second, "builder", home)
    const read = await tool(second, tendyToken(second, 0), "tendy.result", { of: builder })
    await second.stop()
    const id = left.kind === "done" ? (left.done["left"] as { readonly id: Json }).id : null
    expect([typeof id, left, line?.result, line?.state.kind]).toEqual(["string", done("left", { id, outcome: "done", at }), { id, outcome: "done", at }, "idle"] as never)
    expect([read, peer === builder]).toEqual([done("result", { id, outcome: "done", words: "Shelf built.", at }), false] as never)
  })

  test("on two linked daemons, a Builder on devbox leaves a result on devbox; Home lists it with the result and its id; a Tendy at Home reads its words as devbox listed them, by tendy.result and in its peers; and a turn it ends on devbox is counted on Home's line", async () => {
    const pair = await linkedPairOn(await resultCode(), (under) => realBuild(`${under}/builds`, SDK), FAKE_REPO, "yolo", "dialing")
    const home = await homeOf(pair.home)
    const far = await startOn(pair.home, home, "devbox", "yolo")
    await listedOn(pair.home, far)
    const left = await rpc(pair.far(), "tools.call", tendyToken(pair.far(), 0), { call: "tendy.leaveResult", input: { outcome: "approved", words: "Built on devbox." } })
    const listed = (await until(() => linesOf(pair.home), (seen) => seen.find((one) => one.id === far)?.result !== null)).find((one) => one.id === far)
    const near = await startUnder(pair.home, "builder", home)
    const read = await rpc(pair.home, "tools.call", tendyToken(pair.home, 0), { call: "tendy.result", input: { of: far } })
    const peers = await rpc(pair.home, "tools.call", tendyToken(pair.home, 0), { call: "garden.peers", input: {} })
    const turnsBefore = listed?.turns
    await rpc(pair.home, "tendies.say", pair.home.app, { tendy: far, words: "and the jars", id: sayOf("and the jars"), goes: "now", files: [] })
    const turnsThere = (await until(() => linesOf(pair.far()), (seen) => (seen.find((one) => one.id === far)?.turns ?? 0) > (turnsBefore ?? 0))).find((one) => one.id === far)?.turns
    const turnsHome = (await until(() => linesOf(pair.home), (seen) => seen.find((one) => one.id === far)?.turns === turnsThere)).find((one) => one.id === far)?.turns
    const reports = [...pair.reports]
    await pair.stop()
    const whole = { id: listed?.result?.id ?? "", outcome: "approved", words: "Built on devbox.", at: listed?.result?.at ?? "" }
    const listedFar = doneWith(decoded(answerCodec, peers.body), "peers", list(struct<Peer>({ id: TendyId, name: text, role: text, parent: nullable(TendyId), state: json, result: json }))).find((one) => one.id === far)
    expect(kindOfBody(left.body)).toBe("done")
    expect([read.body, listed?.result?.outcome, near === far, reports]).toEqual([{ kind: "done", done: { result: whole } }, "approved", false, []])
    expect([listed?.result?.id === doneWith(decoded(answerCodec, left.body), "left", struct({ id: text, outcome: text, at: text })).id, listedFar?.result]).toEqual([true, whole])
    expect([typeof turnsBefore, turnsThere === (turnsBefore ?? 0) + 1, turnsHome]).toEqual(["number", true, turnsThere])
  })
})

const GITHUB_GRAPHQL = "https://api.github.com/graphql"

const PR_LINK = "https://github.com/acme/shelf/pull/7"

const GITHUB_CHECK_RUNS = "https://api.github.com/repos/acme/shelf/commits/"

const PR_HEAD = "a".repeat(40)

const GITHUB_PULLS = "https://api.github.com/repos/acme/shelf/pulls"

const PUSHED = ["robin/shelf", "main"]

type Opened = { readonly authorization: string | null; readonly sent: { readonly head: string; readonly [field: string]: Json } }

type GitHubStandIn = { shown: Json; readonly asked: Json[]; readonly opened: Opened[] }

const githubAnswer = (body: Json): Awaited<ReturnType<World["http"]["send"]>> => ({ kind: "response", status: 200, headers: [], body: new TextEncoder().encode(JSON.stringify(body)) })

const RATE = { cost: 1, remaining: 3999, resetAt: "2026-01-05T10:00:00Z" }

const lookFor = (github: GitHubStandIn, variables: { readonly head: string; readonly headRef: string; readonly baseRef: string }): Json => {
  const known = (ref: string): Json => (PUSHED.some((branch) => `refs/heads/${branch}` === ref) ? { name: ref.slice("refs/heads/".length) } : null)
  const open = github.opened.filter((one) => one.sent.head === variables.head).map(() => ({ number: 7, url: PR_LINK, isCrossRepository: false }))
  return { rateLimit: RATE, repository: { head: known(variables.headRef), base: known(variables.baseRef), pullRequests: { nodes: open } } }
}

const githubStandIn = (world: World, github: GitHubStandIn): World => ({
  ...world,
  processes: {
    ...world.processes,
    run: (cmd, signal) => (cmd.program === "gh" && cmd.args[0] === "auth" ? Promise.resolve({ exit: { kind: "code", code: 0 }, stdout: new TextEncoder().encode("made-up-github-token\n"), stderr: new Uint8Array() }) : world.processes.run(cmd, signal)),
  },
  http: {
    send: async (request, signal) => {
      if (request.url.startsWith(GITHUB_CHECK_RUNS) && request.url.includes("/check-runs?")) return githubAnswer({ total_count: 0, check_runs: [] })
      if (request.socket !== null) return world.http.send(request, signal)
      if (request.method === "POST" && request.url === GITHUB_PULLS) {
        github.opened.push({ authorization: request.headers.find(([name]) => name === "authorization")?.[1] ?? null, sent: JSON.parse(new TextDecoder().decode(request.body)) as Opened["sent"] })
        return githubAnswer({ number: 7, html_url: PR_LINK, head: { sha: PR_HEAD } })
      }
      if (request.url !== GITHUB_GRAPHQL) throw new Error(`the composed tests reach no network: ${request.method} ${request.url} has no stand-in`)
      const asked = JSON.parse(new TextDecoder().decode(request.body)) as { readonly query: string; readonly variables: Json }
      if (asked.query.includes("pullRequests(headRefName:")) return githubAnswer({ data: lookFor(github, asked.variables as { readonly head: string; readonly headRef: string; readonly baseRef: string }) })
      github.asked.push(asked.variables)
      const data = { rateLimit: RATE, viewer: { login: "tend-agent" }, repository: { defaultBranchRef: { name: "main" }, pullRequest: github.shown } }
      return githubAnswer({ data })
    },
  },
})

const byAna = { __typename: "User", login: "ana" }

const APPROVAL: Json = { id: "R1", author: byAna, authorAssociation: "MEMBER", state: "APPROVED", body: "", commit: { oid: PR_HEAD } }

const THREAD: Json = { id: "T1", isResolved: false, comments: { totalCount: 1, nodes: [{ author: byAna, body: "why a loop?", pullRequestReview: { state: "COMMENTED" } }] }, latest: { nodes: [{ author: byAna }] } }

const shownPull = (ci: "SUCCESS" | "FAILURE", reviews: readonly Json[], threads: readonly Json[]): Json => ({
  number: 7,
  title: "Teach the shelf to hold jars",
  url: PR_LINK,
  author: { __typename: "User", login: "robin" },
  authorAssociation: "MEMBER",
  isCrossRepository: false,
  headRefOid: PR_HEAD,
  headRefName: "robin/shelf",
  baseRefName: "main",
  baseRefOid: "c".repeat(40),
  state: "OPEN",
  isDraft: false,
  mergeable: "MERGEABLE",
  mergeQueueEntry: null,
  autoMergeRequest: null,
  commits: { nodes: [{ commit: { statusCheckRollup: { state: ci } } }] },
  reviewRequests: { nodes: [] },
  reviews: { pageInfo: { hasPreviousPage: false, startCursor: null }, nodes: reviews },
  timelineItems: { pageInfo: { hasPreviousPage: false, startCursor: null }, nodes: [] },
  comments: { nodes: [] },
  reviewThreads: { nodes: threads },
})

describe("the review loop, kept in your folder and started by a head that carries it, through the daemon's socket with the real roles", () => {
  const STEP_MS = 10_000
  const JUDGED_STEP_MS = 1_000
  const LOOK_MS = 30_000
  const OWN = resolve(ROOT, "tests/own")
  const CHANGES = "Your work was reviewed, and changes are asked for:"
  const APPROVED = "Your work was reviewed and approved:"
  const CHANGED = "The work you review changed."
  const REMINDED = "Your turn ended without a call to review.post"
  const CHANGED_ROLE = "Tend changed your role from builder to fixer. Your tools and skills are now the fixer's."
  const BRIEF = "Review the work you are handed."

  type Loop = Daemon & { readonly clock: ManualClock; readonly code: string; readonly home: TendyId; readonly github: GitHubStandIn }

  const servedShelf = (): FakeRepo => {
    const repo = fakeRepo()
    repo.serve(parseRemote(SHELF) as Remote)
    return repo
  }

  const openLoop = (code: string, under: string, clock: ManualClock, github: GitHubStandIn, can: Capabilities): Promise<Daemon> => openOn(servedShelf(), code, under, clock, github, can)

  const openOn = async (repo: FakeRepo, code: string, under: string, clock: ManualClock, github: GitHubStandIn, can: Capabilities): Promise<Daemon> => {
    const world = githubStandIn({ ...helperStandIn(realWorld()), clock }, github)
    const runtime = createDaemonRuntime()
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), can, world)
    const composed = running(await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: realBuild(`${under}/builds`, SDK), report: () => {}, repo, worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics }))
    const app = new TextDecoder().decode(await world.files.read(composed.credential))
    return automationsOn(await yolo({ under, socket: composed.socket, app, program, stop: () => runtime.dispose() }))
  }

  type Holds = { readonly kind: "skill"; readonly skill: string } | { readonly kind: "role"; readonly opens: string }

  const AS_FIXER: Holds = { kind: "role", opens: "You are a Fixer:" }

  const AS_REVIEWER: Holds = { kind: "role", opens: "You are a Reviewer " }

  const HOLDS_HANDING_IN: Holds = { kind: "skill", skill: "handing-in" }

  const HOLDS_PULL_REQUESTS: Holds = { kind: "skill", skill: "pull-requests" }

  const held = (skill: Skill, by: Holds): boolean => (by.kind === "skill" ? String(skill.name) === by.skill : String(skill.name) === "role" && skillDescription(skill).startsWith(by.opens))

  type Act = (daemon: Daemon, holds: Holds, call: string, input: Json) => Promise<Answer>

  const stepped = <T>(clock: ManualClock, look: () => Promise<T>, holds: (seen: T) => boolean, steps: number): Promise<T> => steppedUntil(clock, STEP_MS, steps * STEP_MS, look, holds)

  const ownFolderLoaded = async (daemon: Daemon, clock: ManualClock): Promise<void> => {
    const written = await rpc(daemon, "settings.writeHere", daemon.app, { id: "code.own", path: [], value: OWN })
    if (kindOfBody(written.body) !== "done") throw new Error(JSON.stringify(written.body))
    const loaded = await stepped(clock, async () => JSON.stringify((await rpc(daemon, "code.yours", daemon.app, { machine: "local" })).body), (seen) => seen.includes("\"Review loop\""), 3 * LOOK_MS / STEP_MS)
    if (!loaded.includes("\"Review loop\"")) throw new Error(`your folder did not load the review loop: ${loaded}`)
  }

  const looping = async (safety: "yolo" | "reviewing"): Promise<Loop & { readonly head: TendyId }> => {
    const code = await realRolesCode()
    const clock = manualClock(FAKE_START)
    const github: GitHubStandIn = { shown: shownPull("SUCCESS", [APPROVAL], []), asked: [], opened: [] }
    const daemon = await openLoop(code, await scratch(), clock, github, NONE)
    await ownFolderLoaded(daemon, clock)
    const home = await homeOf(daemon)
    for (const [id, value] of [["gate.safety", safety], ["repository", SHELF], ["safety-rules.rules", []], ["roles.carry", [{ role: "builder", toolkit: "review-loop" }]]] as const) {
      const written = await rpc(daemon, "settings.write", daemon.app, { tendy: home, id, path: [], value })
      if (kindOfBody(written.body) !== "done") throw new Error(JSON.stringify(written.body))
    }
    const head = await startUnder(daemon, "builder", home)
    await launched(daemon, 1)
    return { ...daemon, clock, code, home, github, head }
  }

  const tokenOf = (daemon: Daemon, holds: Holds): string => {
    const at = daemon.program.launches().map((plan) => plan.skills.some((one) => held(one, holds))).lastIndexOf(true)
    return tendyToken(daemon, at)
  }

  const act: Act = async (daemon, holds, call, input) => await rpcAnswer(daemon, "tools.call", tokenOf(daemon, holds), { call, input })

  const reviewersOn = async (daemon: Daemon): Promise<readonly TendyLine[]> => (await linesOf(daemon)).filter((one) => one.role === "reviewer")

  const lettersTo = async (daemon: Daemon, tendy: TendyId, words: string): Promise<readonly string[]> => (await mailRows(daemon, tendy)).flatMap((row) => (row.kind === "mail" && row.words.includes(words) ? [row.words] : []))

  const delivered = (daemon: Daemon, words: string): readonly string[] => daemon.program.deliveries().map((one) => one.text).filter((text) => text.includes(words))

  const handsOn = (daemon: Daemon): boolean => daemon.program.launches().some((plan) => plan.skills.some((one) => String(one.name) === "handing-in"))

  const startLoop = async (daemon: Loop & { readonly head: TendyId }, run: Act): Promise<TendyId> => {
    const started = await run(daemon, HOLDS_PULL_REQUESTS, "review-loop.start", { brief: "Build the shelf.", key: "shelf" })
    const builder = startedBy(started)
    if (builder === null) throw new Error(JSON.stringify(started))
    await stepped(daemon.clock, async () => handsOn(daemon), (seen) => seen, LOOK_MS / STEP_MS)
    return builder
  }

  const reviewerStarted = async (daemon: Loop): Promise<TendyLine> => {
    const listed = await stepped(daemon.clock, () => reviewersOn(daemon), (seen) => seen.length > 0, 2 * LOOK_MS / STEP_MS)
    await until(async () => delivered(daemon, BRIEF).length > 0 && daemon.program.launches().some((plan) => plan.skills.some((one) => held(one, AS_REVIEWER))), (seen) => seen)
    return listed[0]!
  }

  const ROUND_PULL = "none"
  const roundOne = "https://github.test/shelf/pull/7 at abc1234: the shelf holds jars."
  const roundTwo = "https://github.test/shelf/pull/7 at def5678: the lid stays on a full jar."
  const findings = "abc1234\nsrc/shelf.ts:4 drops the lid when the jar is full."
  const approval = "def5678: ran the shelf tests and the typecheck; the lid finding holds no more."
  const quoted = (words: string): string => words.split("\n").map((line) => `> ${line}`).join("\n")

  const wholeLoop = async (daemon: Loop & { readonly head: TendyId }, run: Act) => {
    const builder = await startLoop(daemon, run)
    const name = await nameOn(daemon, builder)
    const firstIn = await run(daemon, HOLDS_HANDING_IN, "review-loop.handIn", { words: roundOne, pullRequest: ROUND_PULL })
    const reviewer = await reviewerStarted(daemon)
    const brief = delivered(daemon, BRIEF)
    await run(daemon, AS_REVIEWER, "review.work", {})
    await run(daemon, AS_REVIEWER, "review.post", { verdict: "ask for changes", words: findings })
    const woken = await stepped(daemon.clock, () => lettersTo(daemon, builder, CHANGES), (seen) => seen.length >= 1, 2 * LOOK_MS / STEP_MS)
    await run(daemon, HOLDS_HANDING_IN, "review-loop.handIn", { words: roundTwo, pullRequest: ROUND_PULL })
    const toReviewer = await stepped(daemon.clock, () => lettersTo(daemon, reviewer.id, CHANGED), (seen) => seen.length >= 1, 2 * LOOK_MS / STEP_MS)
    const reviewersMidway = await reviewersOn(daemon)
    const read = await run(daemon, AS_REVIEWER, "review.work", {})
    await run(daemon, AS_REVIEWER, "review.post", { verdict: "approve", words: approval })
    const fixed = await stepped(daemon.clock, () => linesOf(daemon), (lines) => lines.find((one) => one.id === builder)?.role === "fixer", 2 * LOOK_MS / STEP_MS)
    const approvedLetter = await stepped(daemon.clock, async () => delivered(daemon, APPROVED), (seen) => seen.length > 0, 2 * LOOK_MS / STEP_MS)
    await rpc(daemon, "tendies.say", daemon.app, { tendy: builder, words: "Go on.", id: sayOf("Go on."), goes: "now", files: [] })
    const next = await stepped(daemon.clock, async () => delivered(daemon, "Go on."), (seen) => seen.length > 0, 20)
    return { builder, name, firstIn, reviewer, brief, woken, toReviewer, reviewersMidway, read, fixed, approvedLetter, next }
  }

  test("a head that carries the loop starts a Builder through it; its hand-in starts a Reviewer beside it, briefed without its name, which reads the work with review.work; ask for changes wakes the Builder once; the same Reviewer hears the work changed; approve wakes the Builder, the head's hand changes its role, it is told so in the same conversation, and Home lists it as a Fixer; the head is woken by none of it", async () => {
    const daemon = await looping("yolo")
    const seen = await wholeLoop(daemon, act)
    const later = await steppedThrough(daemon.clock, STEP_MS, 2 * LOOK_MS, () => lettersTo(daemon, seen.builder, "Your work was reviewed"))
    const finalLines = await linesOf(daemon)
    const toHead = await mailRows(daemon, daemon.head)
    const plan = daemon.program.launches().at(-1)
    await daemon.stop()
    const builderLine = seen.fixed.find((one) => one.id === seen.builder)
    expect([seen.firstIn.kind, seen.reviewer.parent, builderLine?.parent, seen.brief.length, seen.brief[0]?.includes(seen.name), seen.brief[0]?.includes(roundOne)]).toEqual(["done", daemon.head, daemon.head, 1, false, false])
    expect(seen.read).toEqual({ kind: "done", done: { work: roundTwo, pullRequest: ROUND_PULL, round: 2 } } as never)
    expect([seen.woken.length, seen.woken[0]?.includes(`${CHANGES}\n\n${quoted(findings)}`)]).toEqual([1, true])
    expect([seen.toReviewer.length, seen.reviewersMidway.map((one) => one.id)]).toEqual([1, [seen.reviewer.id]])
    expect([builderLine?.role, finalLines.filter((one) => one.role === "reviewer").map((one) => one.id), finalLines.some((one) => one.id === seen.builder && one.parent === daemon.head), toHead]).toEqual(["fixer", [], true, []] as never)
    expect(later.map((words) => words.slice(0, words.indexOf(":\n\n") + 1))).toEqual([CHANGES, APPROVED])
    expect([seen.approvedLetter.length, seen.next.length, seen.next.concat(seen.approvedLetter).some((text) => text.includes(CHANGED_ROLE)), plan?.skills.map((one) => String(one.name)), plan?.resume?.kind as string | undefined]).toEqual([1, 1, true, ["role", "speaking-as-tendy"], "continue"])
  })

  const CHECK_ID = /The check's id:\n````\n(\S+)\n/
  const CALL_NAME = /Its name:\n````\n(\S+)\n/

  const checkAllower = (daemon: Daemon): (() => Promise<void>) => {
    const answered = new Set<string>()
    const reviewerTokens = (): readonly string[] => daemon.program.launches().flatMap((plan, at) => (plan.guidance.items.some((item) => item.includes("safety-rules.verdict")) ? [tendyToken(daemon, at)] : [])).reverse()
    return async () => {
      const asked = daemon.program.deliveries().flatMap((one) => CHECK_ID.exec(one.text)?.[1] ?? []).filter((check) => !answered.has(check))
      for (const check of asked) {
        answered.add(check)
        for (const token of reviewerTokens()) {
          const verdict = await rpc(daemon, "tools.call", token, { call: "safety-rules.verdict", input: { check, verdict: "allow", reason: "The test's own call.", words: [], presses: [] } })
          if (kindOfBody(verdict.body) === "done") break
        }
      }
    }
  }

  const checkedCalls = (daemon: Daemon): readonly string[] => daemon.program.deliveries().flatMap((one) => (CHECK_ID.test(one.text) ? [CALL_NAME.exec(one.text)?.[1] ?? one.text] : []))

  const judging = (daemon: Loop): Act => {
    const allowChecks = checkAllower(daemon)
    return async (on, holds, call, input) => {
      let settled = false
      const acting = act(on, holds, call, input).finally(() => {
        settled = true
      })
      while (!settled) {
        await allowChecks()
        daemon.clock.advance(JUDGED_STEP_MS)
        await settleFor(10)
      }
      return acting
    }
  }

  test("with reviewing chosen in Home's settings, the loop runs to the end: what the loop's own code does asks no check, and only the calls the test makes as a Tendy are reviewed", async () => {
    const daemon = await looping("reviewing")
    expect(kindOfBody((await rpc(daemon, "settings.write", daemon.app, { tendy: daemon.home, id: "gate.safety", path: [], value: "reviewing" })).body)).toBe("done")
    const seen = await wholeLoop(daemon, judging(daemon))
    const checked = checkedCalls(daemon)
    await daemon.stop()
    expect([seen.woken.length, seen.toReviewer.length, seen.fixed.find((one) => one.id === seen.builder)?.role, seen.reviewersMidway.length, seen.next.length]).toEqual([1, 1, "fixer", 1, 1] as never)
    expect(checked).toEqual(["review-loop.start", "review-loop.handIn", "review.work", "review.post", "review-loop.handIn", "review.work", "review.post"])
  })

  test("with reviewing chosen, a Reviewer reads its peers asking no check, and its read of the work it is handed and another tool's read go to its reviewer", async () => {
    const daemon = await looping("reviewing")
    const run = judging(daemon)
    await startLoop(daemon, run)
    await run(daemon, HOLDS_HANDING_IN, "review-loop.handIn", { words: roundOne, pullRequest: ROUND_PULL })
    await reviewerStarted(daemon)
    const before = checkedCalls(daemon)
    const peers = await act(daemon, AS_REVIEWER, "garden.peers", {})
    const unasked = checkedCalls(daemon)
    const read = await run(daemon, AS_REVIEWER, "review.work", {})
    const viewed = await run(daemon, AS_REVIEWER, "pr.view", { owner: "acme", repo: "shelf", number: 7 })
    const checked = checkedCalls(daemon)
    await daemon.stop()
    expect([peers.kind, unasked]).toEqual(["done", before] as never)
    expect([read, viewed.kind, checked.slice(before.length)]).toEqual([{ kind: "done", done: { work: roundOne, pullRequest: ROUND_PULL, round: 1 } }, "done", ["review.work", "pr.view"]] as never)
  })

  const OPENING = { owner: "acme", repo: "shelf", head: "robin/shelf", base: "main", title: "Teach the shelf to hold jars", body: "The shelf holds jars." }

  const openAs = async (daemon: Daemon): Promise<Answer> => await act(daemon, HOLDS_PULL_REQUESTS, "pr.open", OPENING)

  test("a Builder opens a draft pull request with pr.open and its own token, then leaves its result naming the link it answered; asked again for the same branch, it opens none and names that one", async () => {
    const daemon = await looping("yolo")
    const opened = await openAs(daemon)
    const link = opened.kind === "done" ? String(opened.done.url) : ""
    const left = await act(daemon, HOLDS_PULL_REQUESTS, "tendy.leaveResult", { outcome: "done", words: `${link} at ${PR_HEAD.slice(0, 7)}: the shelf holds jars.` })
    const again = await openAs(daemon)
    const line = (await linesOf(daemon)).find((one) => one.id === daemon.head)
    await daemon.stop()
    expect(opened).toEqual({ kind: "done", done: { number: 7, url: PR_LINK, head: PR_HEAD } } as never)
    expect(daemon.github.opened).toEqual([{ authorization: "bearer made-up-github-token", sent: { title: OPENING.title, head: "robin/shelf", base: "main", body: OPENING.body, draft: true } }])
    expect([left.kind, line?.result?.outcome]).toEqual(["done", "done"])
    expect(again).toEqual(refused("invalid", `robin/shelf already has an open pull request, #7 ${PR_LINK}: nothing was sent`) as never)
  })

  test("with reviewing chosen in Home's settings, a Builder's pr.open waits for its reviewer, sends nothing while it waits, and runs once allowed; asked again, it is judged again and opens none", async () => {
    const daemon = await looping("reviewing")
    expect(kindOfBody((await rpc(daemon, "settings.write", daemon.app, { tendy: daemon.home, id: "gate.safety", path: [], value: "reviewing" })).body)).toBe("done")
    const allowChecks = checkAllower(daemon)
    const begun = (): { answer: Answer | null } => {
      const settled: { answer: Answer | null } = { answer: null }
      void openAs(daemon).then((answer) => {
        settled.answer = answer
      })
      return settled
    }
    const allowed = async (settled: { answer: Answer | null }): Promise<Answer> => {
      while (settled.answer === null) {
        await allowChecks()
        daemon.clock.advance(JUDGED_STEP_MS)
        await settleFor(10)
      }
      return settled.answer
    }
    const waiting = begun()
    await stepped(daemon.clock, async () => checkedCalls(daemon), (seen) => seen.length > 0, LOOK_MS / STEP_MS)
    const whileWaiting = [waiting.answer, daemon.github.opened.length]
    const first = await allowed(waiting)
    const again = await allowed(begun())
    const checked = checkedCalls(daemon)
    await daemon.stop()
    expect(whileWaiting).toEqual([null, 0])
    expect([first.kind, kindOfBody(again), daemon.github.opened.length, checked]).toEqual(["done", "refused invalid", 1, ["pr.open", "pr.open"]] as never)
  })

  test("a Reviewer whose turn ends without review.post is reminded once by code, not by any Tendy, and the review it then posts reaches the Builder", async () => {
    const daemon = await looping("yolo")
    const builder = await startLoop(daemon, act)
    await act(daemon, HOLDS_HANDING_IN, "review-loop.handIn", { words: roundOne, pullRequest: ROUND_PULL })
    await reviewerStarted(daemon)
    const reminded = await stepped(daemon.clock, async () => delivered(daemon, REMINDED), (seen) => seen.length >= 1, 3 * LOOK_MS / STEP_MS)
    await act(daemon, AS_REVIEWER, "review.work", {})
    await act(daemon, AS_REVIEWER, "review.post", { verdict: "ask for changes", words: findings })
    const woken = await stepped(daemon.clock, () => lettersTo(daemon, builder, CHANGES), (seen) => seen.length >= 1, 2 * LOOK_MS / STEP_MS)
    const later = await steppedThrough(daemon.clock, STEP_MS, 3 * LOOK_MS, async () => delivered(daemon, REMINDED))
    const toHead = await mailRows(daemon, daemon.head)
    await daemon.stop()
    expect([reminded.length, later.length, woken.map((words) => words.includes(`${CHANGES}\n\n${quoted(findings)}`)), toHead]).toEqual([1, 1, [true], []] as never)
  })

  test("the daemon restarts between the hand-in and the review, and the loop finishes with one Reviewer", async () => {
    const first = await looping("yolo")
    const under = first.under
    const builder = await startLoop(first, act)
    await act(first, HOLDS_HANDING_IN, "review-loop.handIn", { words: roundOne, pullRequest: ROUND_PULL })
    const reviewer = await reviewerStarted(first)
    await first.stop()
    const second = { ...(await openLoop(first.code, under, first.clock, first.github, NONE)), clock: first.clock, code: first.code, home: first.home }
    await rpc(second, "tendies.say", second.app, { tendy: reviewer.id, words: "Post your review.", id: sayOf("Post your review."), goes: "now", files: [] })
    await stepped(second.clock, async () => second.program.launches().some((plan) => plan.skills.some((one) => held(one, AS_REVIEWER))), (seen) => seen, 3 * LOOK_MS / STEP_MS)
    await act(second, AS_REVIEWER, "review.work", {})
    const answered = await act(second, AS_REVIEWER, "review.post", { verdict: "approve", words: approval })
    const isFixer = (lines: readonly TendyLine[]): boolean => lines.find((one) => one.id === builder)?.role === "fixer"
    await stepped(second.clock, () => linesOf(second), isFixer, 2 * LOOK_MS / STEP_MS)
    const fixed = await until(() => linesOf(second), isFixer)
    const letters = await lettersTo(second, builder, APPROVED)
    await second.stop()
    expect([answered.kind, fixed.find((one) => one.id === builder)?.role, fixed.filter((one) => one.role === "reviewer").map((one) => one.id), letters.length]).toEqual(["done", "fixer", [], 1] as never)
    expect(letters.map((words) => words.slice(words.indexOf(APPROVED)))).toEqual([`${APPROVED}\n\n${quoted(approval)}\n\nYou wear the Fixer now. Your work has no pull request, so nothing leaves draft by itself.`])
  })

  const OWED_LOOK_MS = 120_000
  const OWES = `Your pull request ${PR_LINK} at ${PR_HEAD.slice(0, 7)} owes:`
  const CI_FAILS = `${OWES}\n- fix, owed to CI: CI fails at the head`
  const THREAD_WAITS = `${OWES}\n- answer, owed to @ana: @ana's thread is unresolved`

  const fixingWith = async (can: Capabilities): Promise<Loop & { readonly fixer: TendyId }> => {
    const code = await realRolesCode()
    const clock = manualClock(FAKE_START)
    const github: GitHubStandIn = { shown: shownPull("SUCCESS", [APPROVAL], []), asked: [], opened: [] }
    const daemon = await openLoop(code, await scratch(), clock, github, can)
    const home = await homeOf(daemon)
    for (const [id, value] of [["gate.safety", "yolo"], ["repository", SHELF]] as const) {
      const written = await rpc(daemon, "settings.write", daemon.app, { tendy: home, id, path: [], value })
      if (kindOfBody(written.body) !== "done") throw new Error(JSON.stringify(written.body))
    }
    const fixer = await startUnder(daemon, "fixer", home)
    await launched(daemon, 1)
    return { ...daemon, clock, code, home, github, fixer }
  }

  const fixing = (): Promise<Loop & { readonly fixer: TendyId }> => fixingWith(NONE)


  const owedLetters = (daemon: Daemon): readonly string[] => delivered(daemon, OWES)

  const ON_GITHUB = parseRemote("https://github.com/acme/shelf.git") as Remote
  const HEAD_BRANCH = parseBranch("robin/shelf") as Branch

  test("a Fixer the person started takes a pull request another Tendy opened: its worktree stands on the head branch, its push of that branch under a lease lands, and its own branch is refused", async () => {
    const repo = fakeRepo()
    repo.serve(ON_GITHUB)
    const advanced = repo.advance(ON_GITHUB, HEAD_BRANCH)
    if (advanced.kind !== "advanced") throw new Error("the stand-in remote did not take the head branch")
    const under = await scratch()
    const github: GitHubStandIn = { shown: shownPull("SUCCESS", [], []), asked: [], opened: [] }
    const daemon = await openOn(repo, await realRolesCode(), under, manualClock(FAKE_START), github, NONE)
    const home = await homeOf(daemon)
    for (const [id, value] of [["gate.safety", "yolo"], ["repository", ON_GITHUB]] as const) {
      const written = await rpc(daemon, "settings.write", daemon.app, { tendy: home, id, path: [], value })
      if (kindOfBody(written.body) !== "done") throw new Error(JSON.stringify(written.body))
    }
    const fixer = await startUnder(daemon, "fixer", home)
    await launched(daemon, 1)
    const took = await act(daemon, AS_FIXER, "pr.take", TAKEN)
    repo.commit(`${under}/worktrees/${fixer}`)
    const pushed = await act(daemon, AS_FIXER, "push.push", { branch: HEAD_BRANCH, lease: advanced.commit })
    const own = await act(daemon, AS_FIXER, "push.push", { branch: fixer })
    await daemon.stop()
    expect([took, pushed, own.kind === "refused" ? own.refusal.kind.kind : own.kind]).toEqual([
      { kind: "done", done: { holds: PR_LINK, branch: HEAD_BRANCH } },
      { kind: "done", done: { pushed: `refs/heads/${HEAD_BRANCH}` } },
      "denied",
    ] as never)
    expect(repo.tip(ON_GITHUB, `refs/heads/${HEAD_BRANCH}` as never)).not.toBe(advanced.commit)
  })

  const TAKEN = { owner: "acme", repo: "shelf", number: 7 }

  const approvedFixer = async (shown: Json): Promise<Loop & { readonly head: TendyId; readonly builder: TendyId }> => {
    const daemon = await looping("yolo")
    daemon.github.shown = shown
    const builder = await startLoop(daemon, act)
    await stepped(daemon.clock, async () => daemon.program.launches().filter((plan) => plan.skills.some((one) => String(one.name) === "pull-requests")).length, (seen) => seen >= 2, LOOK_MS / STEP_MS)
    const opened = await act(daemon, HOLDS_HANDING_IN, "pr.open", OPENING)
    if (opened.kind !== "done") throw new Error(JSON.stringify(opened))
    await act(daemon, HOLDS_HANDING_IN, "tendy.leaveResult", { outcome: "done", words: `${PR_LINK} at abc1234: the shelf holds jars.` })
    await act(daemon, HOLDS_HANDING_IN, "review-loop.handIn", { words: `${PR_LINK} at abc1234: the shelf holds jars.`, pullRequest: PR_LINK })
    await reviewerStarted(daemon)
    await act(daemon, AS_REVIEWER, "review.work", {})
    await act(daemon, AS_REVIEWER, "review.post", { verdict: "approve", words: approval })
    await stepped(daemon.clock, () => linesOf(daemon), (lines) => lines.find((one) => one.id === builder)?.role === "fixer", 2 * LOOK_MS / STEP_MS)
    return { ...daemon, builder }
  }

  test("the join with the review loop: a Builder hands in naming its pull request, is approved and becomes a Fixer; its checks then fail; the Fixer is woken once with a letter naming the pull request and the failing check, in the same conversation", async () => {
    const daemon = await approvedFixer(shownPull("SUCCESS", [APPROVAL], []))
    daemon.github.shown = shownPull("FAILURE", [APPROVAL], [])
    const woken = await stepped(daemon.clock, async () => owedLetters(daemon), (seen) => seen.length > 0, 2 * OWED_LOOK_MS / STEP_MS)
    const later = await steppedThrough(daemon.clock, STEP_MS, 2 * OWED_LOOK_MS, async () => owedLetters(daemon))
    const letters = await lettersTo(daemon, daemon.builder, OWES)
    const plan = daemon.program.launches().at(-1)
    const role = (await linesOf(daemon)).find((one) => one.id === daemon.builder)?.role
    await daemon.stop()
    expect([role, woken.length, later.length, letters.length]).toEqual(["fixer", 1, 1, 1] as never)
    expect([woken[0]?.includes(CI_FAILS), letters[0]?.includes(CI_FAILS)]).toEqual([true, true])
    expect([plan?.skills.map((one) => String(one.name)), plan?.resume?.kind as string | undefined, daemon.github.asked.every((asked) => JSON.stringify(asked) === JSON.stringify({ owner: "acme", name: "shelf", number: 7 }) || JSON.stringify(asked) === JSON.stringify({ id: "PR_shelf_7" }))]).toEqual([["role", "speaking-as-tendy"], "continue", true])
  })

  test("a reader the pull request toolkit starts for the Fixer with pr.read runs on the model roles.reader.models was set to, on the account of its accounts map", async () => {
    const daemon = await fixingWith({ ...NONE, holdsNone: true })
    daemon.program.offer({ kind: "listed", models: [LAMP_SMALL, LAMP_LARGE] })
    daemon.program.offer({ kind: "listed", models: [LAMP_SMALL, LAMP_LARGE] })
    const readerOnLamp: Json = { kind: "accounts", name: "Reading", applies: { kind: "roles", roles: ["reader"] }, start: "own", cards: [lampCard("own", { kind: "own" })], lines: [] }
    for (const [id, value] of [["programs", LAMP_PROGRAMS], ["models.ladders", [...(STAND_IN_LADDERS as readonly Json[]), readerOnLamp]], ["pr.readFirst", true]] as const) {
      const written = await rpc(daemon, "settings.write", daemon.app, { tendy: daemon.home, id, path: [], value })
      if (kindOfBody(written.body) !== "done") throw new Error(JSON.stringify(written.body))
    }
    const listed = rolesRead(await until(() => rpcAnswer(daemon, "settings.read", daemon.app, { garden: daemon.home }), (seen) => lampListed(rolesRead(seen))))
    const set = await rpcAnswer(daemon, "settings.change", daemon.app, { garden: daemon.home, changes: [{ id: "roles.reader.models", value: [{ model: "lamp-small", effort: "low" }], was: runOf(listed, "reader")?.models.now ?? null }] })
    const took = await act(daemon, AS_FIXER, "pr.take", TAKEN)
    daemon.github.shown = shownPull("SUCCESS", [], [THREAD])
    const handed = await act(daemon, AS_FIXER, "pr.read", { ...TAKEN, head: PR_HEAD, unread: ["thread:T1"], readAsNothing: [] })
    const reader = await until(async () => daemon.program.launches().filter((one) => String(one.route.program) === "lamp"), (seen) => seen.length > 0)
    await daemon.stop()
    expect([set.kind, took.kind, handed.kind]).toEqual(["done", "done", "done"])
    expect(reader.map((one) => [String(one.route.program), one.route.credential, String(one.route.model), String(one.route.effort)])).toEqual([["lamp", { kind: "own" }, "lamp-small", "low"]] as never)
  })

  test("a Fixer the person started, which takes its pull request, is woken once when a review thread waits on its author", async () => {
    const daemon = await fixing()
    const left = await act(daemon, AS_FIXER, "pr.take", TAKEN)
    daemon.github.shown = shownPull("SUCCESS", [], [THREAD])
    const woken = await stepped(daemon.clock, async () => owedLetters(daemon), (seen) => seen.length > 0, 2 * OWED_LOOK_MS / STEP_MS)
    const later = await steppedThrough(daemon.clock, STEP_MS, 2 * OWED_LOOK_MS, async () => owedLetters(daemon))
    const letters = await lettersTo(daemon, daemon.fixer, OWES)
    await daemon.stop()
    expect([left.kind, woken.length, later.length, letters.length, letters[0]?.includes(THREAD_WAITS)]).toEqual(["done", 1, 1, 1, true])
  })

  test("the debts told are not told again after the daemon restarts", async () => {
    const first = await fixing()
    await act(first, AS_FIXER, "pr.take", TAKEN)
    first.github.shown = shownPull("FAILURE", [APPROVAL], [])
    const told = await stepped(first.clock, async () => owedLetters(first), (seen) => seen.length > 0, 2 * OWED_LOOK_MS / STEP_MS)
    await first.stop()
    const second = await openLoop(await realRolesCode(), first.under, first.clock, first.github, NONE)
    const askedBefore = first.github.asked.length
    await stepped(first.clock, async () => first.github.asked.length, (asked) => asked >= askedBefore + 2, 3 * OWED_LOOK_MS / STEP_MS)
    const looked = first.github.asked.length - askedBefore
    const retold = owedLetters(second)
    const letters = await lettersTo(second, first.fixer, OWES)
    await second.stop()
    expect([told.length, looked >= 2, retold, letters.length]).toEqual([1, true, [], 1])
  })

  const STAYS = `Your pull request ${PR_LINK} stays a draft: `
  const STACKED_WHY = "#7 does not leave draft, so it stays one: it is stacked on robin/base: it stays a draft until its base is main"
  const draftPull = (ci: "SUCCESS" | "PENDING", base: string): Json => ({ ...(shownPull("SUCCESS", [APPROVAL], []) as { readonly [field: string]: Json }), id: "PR_shelf_7", isDraft: true, baseRefName: base, commits: { nodes: [{ commit: { statusCheckRollup: { state: ci } } }] } })
  const readiesSent = (github: GitHubStandIn): number => github.asked.filter((asked) => JSON.stringify(asked) === JSON.stringify({ id: "PR_shelf_7" })).length

  test("the join with the review loop: an approved Builder becomes a Fixer whose draft pull request is not marked ready while its check runs, and is marked ready exactly once when it is green", async () => {
    const daemon = await approvedFixer(draftPull("PENDING", "main"))
    const askedBefore = daemon.github.asked.length
    await stepped(daemon.clock, async () => daemon.github.asked.length, (asked) => asked >= askedBefore + 4, 8 * OWED_LOOK_MS / STEP_MS)
    const whileRunning = readiesSent(daemon.github)
    daemon.github.shown = draftPull("SUCCESS", "main")
    const once = await stepped(daemon.clock, async () => readiesSent(daemon.github), (sent) => sent > 0, 2 * OWED_LOOK_MS / STEP_MS)
    await steppedThrough(daemon.clock, STEP_MS, 2 * OWED_LOOK_MS, async () => readiesSent(daemon.github))
    const role = (await linesOf(daemon)).find((one) => one.id === daemon.builder)?.role
    const letters = await lettersTo(daemon, daemon.builder, STAYS)
    await daemon.stop()
    expect([role, daemon.github.asked.length - askedBefore >= 4, whileRunning, once, readiesSent(daemon.github), letters]).toEqual(["fixer", true, 0, 1, 1, []] as never)
  })

  test("an approved Fixer's stacked draft stays a draft: it is woken once with why, in the refusal's words, and a restart of the daemon tells it nothing again", async () => {
    const first = await approvedFixer(draftPull("SUCCESS", "robin/base"))
    const woken = await stepped(first.clock, async () => delivered(first, STAYS), (seen) => seen.length > 0, 2 * OWED_LOOK_MS / STEP_MS)
    const later = await steppedThrough(first.clock, STEP_MS, 2 * OWED_LOOK_MS, async () => delivered(first, STAYS))
    await first.stop()
    const second = await openLoop(await realRolesCode(), first.under, first.clock, first.github, NONE)
    await until(async () => JSON.stringify((await rpc(second, "code.yours", second.app, { machine: "local" })).body), (seen) => seen.includes("\"Review loop\""))
    const askedBefore = first.github.asked.length
    await stepped(first.clock, async () => first.github.asked.length, (asked) => asked >= askedBefore + 4, 8 * OWED_LOOK_MS / STEP_MS)
    const looked = first.github.asked.length - askedBefore
    const retold = delivered(second, STAYS)
    const letters = await lettersTo(second, first.builder, STAYS)
    await second.stop()
    expect([woken.length, later.length, woken[0]?.includes(`${STAYS}${STACKED_WHY}`), looked >= 4, retold, letters.length, readiesSent(first.github)]).toEqual([1, 1, true, true, [], 1, 0])
  })

  test("a Fixer the person started, with no review behind it, is never marked ready", async () => {
    const daemon = await fixing()
    daemon.github.shown = draftPull("SUCCESS", "main")
    await act(daemon, AS_FIXER, "pr.take", TAKEN)
    const askedBefore = daemon.github.asked.length
    await stepped(daemon.clock, async () => daemon.github.asked.length, (asked) => asked >= askedBefore + 3, 4 * OWED_LOOK_MS / STEP_MS)
    await steppedThrough(daemon.clock, STEP_MS, OWED_LOOK_MS, async () => readiesSent(daemon.github))
    const letters = await lettersTo(daemon, daemon.fixer, STAYS)
    await daemon.stop()
    expect([daemon.github.asked.length - askedBefore >= 3, readiesSent(daemon.github), letters]).toEqual([true, 0, []])
  })
})

describe("the composed daemon carries the person's comments to a page's Tendy", () => {
  const TOLD_TOOL = `import { defineToolkit, doneAll, refused } from "tend"

export default defineToolkit({
  id: "told",
  name: "Told",
  settings: [],
  secrets: [],
  tools: {
    read: {
      says: "The lines the person typed to the caller.",
      input: {},
      onlyReads: true,
      call: async (tend) => {
        if (tend.caller.who.kind !== "tendy") return refused("denied", "a Tendy reads what it was told")
        const told = await tend.told(tend.caller.who.tendy)
        return told.kind === "told" ? doneAll({ said: told.told.said.map((one) => one.line) }) : { kind: "refused", refusal: told.refusal }
      },
    },
  },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})
`

  const commentingCode = async (): Promise<string> => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    await boardBeside(code)
    await writeFile(`${code}/toolkits/told.ts`, TOLD_TOOL)
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8")
    await writeFile(`${code}/roles/builder.ts`, builder.replace(`"shelf.put"]`, `"shelf.put", "board.page", "board.threads", "board.reply", "board.resolve", "told.read"]`))
    return code
  }

  const openedAt = async (code: string, under: string): Promise<Daemon> => {
    const world = helperStandIn(realWorld())
    const runtime = createDaemonRuntime()
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world)
    const composed = running(await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: realBuild(`${under}/builds`, SDK), report: () => {}, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics }))
    const app = new TextDecoder().decode(await world.files.read(composed.credential))
    return yolo({ under, socket: composed.socket, app, program, stop: () => runtime.dispose() })
  }

  const tool = async (daemon: Daemon, token: string, call: string, input: Json): Promise<Answer> => await rpcAnswer(daemon, "tools.call", token, { call, input })

  const PLAN = PageId.spelled("plan")

  const TWO: readonly NewComment[] = [
    { about: { kind: "page", page: PLAN, on: { kind: "element", selector: "p:nth-of-type(1)", quote: "Ship on Friday." } }, body: "Which Friday?" },
    { about: { kind: "page", page: PLAN, on: { kind: "page" } }, body: "Shorter, please." },
  ]

  const letterOf = (tendy: TendyId, comments: readonly NewComment[]): Letter => ({ kind: "comments", to: tendy, comments })

  const sendOf = (letter: Letter, key: string): Json => ({ letter, key })

  const commentLetters = async (daemon: Daemon, tendy: TendyId): Promise<readonly string[]> =>
    (await mailRows(daemon, tendy)).flatMap((row) => (row.kind === "mail" && row.words.includes("The person left") ? [row.words] : []))

  test("a Tendy's markdown page takes two comments in one letter: its conversation shows one letter naming both threads, the data carries them, and its reply and resolve show in the data", async () => {
    const daemon = await openedAt(await commentingCode(), await scratch())
    const tendy = await startBuilder(daemon)
    const token = tendyToken(daemon, 0)
    expect(kindOfBody(await tool(daemon, token, "board.page", { region: "canvas", page: "plan", markdown: "# Plan\n\nShip on Friday." }))).toBe("done")
    const sent = await rpc(daemon, "comments.send", daemon.app, sendOf(letterOf(tendy, TWO), "draft-1"))
    const again = await rpc(daemon, "comments.send", daemon.app, sendOf(letterOf(tendy, TWO), "draft-1"))
    const letters = await until(() => commentLetters(daemon, tendy), (seen) => seen.length > 0)
    const shown = (await firstData(daemon)).data.threads
    const [first, second] = shown.map((one) => one.id)
    const replied = await tool(daemon, token, "board.reply", { thread: first!, body: "The 20th." })
    const resolved = await tool(daemon, token, "board.resolve", { thread: second! })
    const listed = await tool(daemon, token, "board.threads", {})
    const after = (await firstData(daemon)).data.threads
    await settleFor(50)
    const lettersAfter = await commentLetters(daemon, tendy)
    await daemon.stop()
    expect([sent.body, again.body]).toEqual([{ sent: 2 }, { sent: 2 }])
    expect(lettersAfter).toHaveLength(1)
    expect(letters[0]).toStartWith('The person left 2 comments on your page "plan".')
    expect([first, second].every((id) => letters[0]!.includes(`Thread ${id}, on your page "plan":\n`))).toBe(true)
    expect(shown.map((one) => [one.tendy, one.about.kind === "page" ? one.about.page : null, one.about.kind === "page" ? one.about.on.kind : null, one.body, one.replies, one.resolved])).toEqual([
      [tendy, "plan", "element", "Which Friday?", [], null],
      [tendy, "plan", "page", "Shorter, please.", [], null],
    ])
    expect([replied, resolved]).toEqual([done("replied", first!), done("resolved", second!)])
    expect(listed.kind === "done" && (listed.done.threads as readonly { readonly thread: string }[]).map((one) => one.thread)).toEqual([first!])
    expect(after.map((one) => [one.replies.map((reply) => [reply.from, reply.body]), one.resolved?.by ?? null])).toEqual([
      [[[{ kind: "tendy", tendy }, "The 20th."]], null],
      [[], { kind: "tendy", tendy }],
    ])
  })

  test("the person's reply reaches the Tendy once as mail from Tend, and neither it nor the comments count as a line the person typed", async () => {
    const daemon = await openedAt(await commentingCode(), await scratch())
    const tendy = await startBuilder(daemon)
    const token = tendyToken(daemon, 0)
    daemon.program.play([{ kind: "say", text: "on it" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "draw the plan", id: sayOf("draw the plan"), goes: "now", files: [] })
    await until(() => rowsOf(daemon, tendy), (rows) => rows.some((row) => row.kind === "agent"))
    await tool(daemon, token, "board.page", { region: "canvas", page: "plan", markdown: "# Plan\n\nShip on Friday." })
    await rpc(daemon, "comments.send", daemon.app, sendOf(letterOf(tendy, TWO), "draft-1"))
    const [first] = (await firstData(daemon)).data.threads.map((one) => one.id)
    const replied = await rpc(daemon, "comments.reply", daemon.app, { thread: first!, body: "Yes, the 20th." })
    const mails = await until(() => mailRows(daemon, tendy), (rows) => rows.length >= 2)
    const told = await tool(daemon, token, "told.read", {})
    const reopened = await rpc(daemon, "comments.resolve", daemon.app, { thread: first!, resolved: false })
    const refusedSend = await rpc(daemon, "comments.send", daemon.app, sendOf(letterOf(tendy, [{ about: { kind: "page", page: PageId.spelled("old"), on: { kind: "page" } }, body: "x" }]), "draft-2"))
    const name = await nameOn(daemon, tendy)
    await daemon.stop()
    expect(replied.body).toEqual({ replied: first! })
    expect(mails.map((row) => (row.kind === "mail" ? [row.from, row.words.split("\n")[0]] : null))).toEqual([
      [{ kind: "tend" }, 'The person left 2 comments on your page "plan".'],
      [{ kind: "tend" }, `The person replied on thread ${first} of your page "plan", which began: "Which Friday?"`],
    ])
    expect(told).toEqual(doneAll({ said: ["draw the plan"] }))
    expect(reopened.body).toEqual({ reopened: first! })
    expect(errorOf(refusedSend.body).why).toBe(`${name} does not show a page "old" now: it shows "plan"`)
  })

  test("the person deletes a thread and clears the resolved ones: they leave the data and what the Tendy reads, and the Tendy is told nothing", async () => {
    const daemon = await openedAt(await commentingCode(), await scratch())
    const tendy = await startBuilder(daemon)
    const token = tendyToken(daemon, 0)
    await tool(daemon, token, "board.page", { region: "canvas", page: "plan", markdown: "# Plan\n\nShip on Friday." })
    await rpc(daemon, "comments.send", daemon.app, sendOf(letterOf(tendy, TWO), "draft-1"))
    const [first, second] = (await firstData(daemon)).data.threads.map((one) => one.id)
    const mailsBefore = (await mailRows(daemon, tendy)).length
    await rpc(daemon, "comments.resolve", daemon.app, { thread: second!, resolved: true })
    const deleted = await rpc(daemon, "comments.delete", daemon.app, { thread: first! })
    const cleared = await rpc(daemon, "comments.clear", daemon.app, { tendy })
    const after = (await firstData(daemon)).data.threads
    const listed = await tool(daemon, token, "board.threads", {})
    await settleFor(50)
    const mailsAfter = (await mailRows(daemon, tendy)).length
    await daemon.stop()
    expect([deleted.body, cleared.body, after, listed.kind === "done" && listed.done.threads, mailsAfter - mailsBefore]).toEqual([{ deleted: first! }, { cleared: 1 }, [], [], 0])
  })

  test("an ended Tendy's threads leave the data, come back with a restore, and go with a forget", async () => {
    const daemon = await openedAt(await commentingCode(), await scratch())
    const tendy = await startBuilder(daemon)
    await tool(daemon, tendyToken(daemon, 0), "board.page", { region: "canvas", page: "plan", markdown: "# Plan\n\nShip on Friday." })
    await rpc(daemon, "comments.send", daemon.app, sendOf(letterOf(tendy, TWO), "draft-1"))
    await rpc(daemon, "tendies.end", daemon.app, { tendy, why: "done" })
    const ended = (await firstData(daemon)).data.threads
    await rpc(daemon, "tendies.restore", daemon.app, { tendy })
    const restored = (await firstData(daemon)).data.threads
    await rpc(daemon, "tendies.end", daemon.app, { tendy, why: "done again" })
    const forgotten = await rpc(daemon, "tendies.forget", daemon.app, { tendy })
    await daemon.stop()
    const opened = await openWriter(realWorld(), `${daemon.under}/state`, "the compose test, reading")
    if (opened.kind !== "opened") throw new Error(opened.kind)
    const part = opened.writer.doc().part(partKey(["comments", tendy]))
    await opened.writer.close()
    expect([ended, restored.length, kindOfBody(forgotten.body), part]).toEqual([[], 2, "done", null])
  })
})

describe("a Tendy cut off mid-turn by a restart carries on", () => {
  const CONTINUED = "Continue the interrupted work."

  type Restarted = Daemon & { readonly reports: readonly string[] }

  const untouchedAt = async (under: string, home: string): Promise<Restarted> => {
    const world = helperStandIn(realWorld())
    const runtime = createDaemonRuntime()
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world)
    const reports: string[] = []
    const report = (what: string, error: unknown): void => {
      reports.push(`${what}: ${error instanceof Error ? error.message : String(error)}`)
    }
    const composed = running(await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: imported, report, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code: ACCEPTANCE, home, models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics }))
    const app = new TextDecoder().decode(await world.files.read(composed.credential))
    return yolo({ under, socket: composed.socket, app, program, reports, stop: () => runtime.dispose() })
  }

  const daemonAt = async (under: string, home: string): Promise<Restarted> => automationsOn(await untouchedAt(under, home))

  const stateOf = async (daemon: Daemon, tendy: TendyId): Promise<string> => ((await rpc(daemon, "tendies.state", daemon.app, { tendy })).body as { kind: string }).kind

  const continues = (rows: readonly TranscriptRow[]): readonly TranscriptRow[] => rows.filter((row) => row.kind === "mail" && row.words === CONTINUED)

  const launchedIn = (daemon: Daemon): readonly string[] => daemon.program.launches().map((plan) => plan.cwd.slice(`${daemon.under}/work/`.length))

  const midTurn = async (daemon: Daemon): Promise<{ readonly cut: TendyId; readonly resting: TendyId }> => {
    const cut = await startBuilder(daemon)
    const resting = await startBuilder(daemon)
    daemon.program.play([{ kind: "say", text: "on it" }, { kind: "agent", name: "helper" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy: cut, words: "build the shelf", id: sayOf("build the shelf"), goes: "now", files: [] })
    await until(() => stateOf(daemon, cut), (state) => state === "working")
    return { cut, resting }
  }

  const turnKept = async (state: string, tendy: TendyId): Promise<string> => {
    const opened = await openWriter(realWorld(), state, "the compose test")
    if (opened.kind !== "opened") return opened.kind
    const record = opened.writer.doc().part(partKey(["roster", "tendies", tendy])) as { readonly turn: { readonly kind: string } } | null
    await opened.writer.close()
    return record?.turn.kind ?? "missing"
  }

  const leftAsACrash = async (under: string, tendy: TendyId): Promise<string> => {
    const crash = await scratch()
    const copied = async (): Promise<string> => {
      await rm(`${crash}/state`, { recursive: true, force: true })
      await cp(`${under}/state`, `${crash}/state`, { recursive: true, filter: (path) => !path.endsWith("/writer.lock") })
      return turnKept(`${crash}/state`, tendy)
    }
    for (let tries = 0; tries < 500; tries += 1) {
      const kept = await copied().catch(() => "torn by a write under the copy")
      if (kept === "running") return `${crash}/state`
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    throw new Error(`${tendy}'s turn was never kept as running`)
  }

  test("a second daemon on the folder launches the cut Tendy and tells it once, from Tend, to continue; an idle one is not launched; a third start tells nobody anything", async () => {
    const under = await scratch()
    const home = await scratch()
    const first = await daemonAt(under, home)
    const { cut, resting } = await midTurn(first)
    await first.stop()
    const second = await daemonAt(under, home)
    const rows = await until(() => rowsOf(second, cut), (seen) => continues(seen).length > 0)
    await until(() => stateOf(second, cut), (state) => state === "idle")
    const restingState = await stateOf(second, resting)
    const launched = launchedIn(second)
    const told = continues(rows)
    await second.stop()
    const third = await daemonAt(under, home)
    await new Promise((resolve) => setTimeout(resolve, 50))
    const later = [launchedIn(third), continues(await rowsOf(third, cut)).length, await stateOf(third, cut), third.reports]
    await third.stop()
    expect([launched, restingState, second.reports]).toEqual([[cut], "idle", []])
    expect(told).toEqual([{ kind: "mail", from: { kind: "tend" }, words: CONTINUED, about: { kind: "nothing" } }])
    expect(later).toEqual([[], 1, "idle", []])
  })

  test("with nothing chosen the cut Tendy is not launched again: it stays stopped by the restart, and when the person writes to it, it is launched and hears the person, with no word to continue", async () => {
    const under = await scratch()
    const home = await scratch()
    const first = await untouchedAt(under, home)
    const { cut } = await midTurn(first)
    await first.stop()
    const second = await untouchedAt(under, home)
    await new Promise((resolve) => setTimeout(resolve, 50))
    const left = [launchedIn(second), await stateOf(second, cut)]
    second.program.play([{ kind: "say", text: "picking it up" }])
    const said = kindOfBody((await rpc(second, "tendies.say", second.app, { tendy: cut, words: "pick up the shelf", id: sayOf("pick up the shelf"), goes: "now", files: [] })).body)
    const rows = await until(() => rowsOf(second, cut), (seen) => seen.some((row) => row.kind === "agent" && row.words === "picking it up"))
    await second.stop()
    expect([left, said, launchedIn(second), continues(rows), second.reports]).toEqual([[[], "stoppedByDaemon"], "done", [cut], [], []])
  })

  test("the crash shape: the state document as it stood mid-turn, put back after the first daemon is gone, is revived the same way", async () => {
    const under = await scratch()
    const home = await scratch()
    const first = await daemonAt(under, home)
    const { cut } = await midTurn(first)
    const crash = await leftAsACrash(under, cut)
    await first.stop()
    await rm(`${under}/state`, { recursive: true, force: true })
    await cp(crash, `${under}/state`, { recursive: true })
    const second = await daemonAt(under, home)
    const rows = await until(() => rowsOf(second, cut), (seen) => continues(seen).length > 0)
    const launched = launchedIn(second)
    await second.stop()
    expect([launched, continues(rows).length, second.reports]).toEqual([[cut], 1, []])
  })

  test("the daemon's own stop keeps the turn as running on the state document", async () => {
    const under = await scratch()
    const first = await daemonAt(under, await scratch())
    const { cut, resting } = await midTurn(first)
    await first.stop()
    expect([await turnKept(`${under}/state`, cut), await turnKept(`${under}/state`, resting)]).toEqual(["running", "resting"])
  })
})

const LOOKER = `import { defineRole } from "tend"

export default defineRole({
  id: "looker",
  tools: [],
  listens: [{ id: "slow-look", every: 60_000, when: async (tend) => { (tend.world.clock as unknown as { hold(ms: number): void }).hold(1_500); return false }, then: async () => ({ kind: "settled" }) }],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
})
`

const START_LINE = /^started in \d+ ms: the folder \d+ ms, the state document \d+ ms, the code \d+ ms, the Tendies \d+ ms, the modules \d+ ms, the socket \d+ ms, the revive \d+ ms$/

type Diagnosed = ReturnType<typeof diagnosed>

const composedBy = async (world: World, runtime: DaemonRuntime, under: string, code: string, build: Build, watched: Diagnosed["diagnostics"]): Promise<Composed> =>
  compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world)), helper: HELPER, isolate: ISOLATE, build, report: () => {}, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: watched })

describe("the daemon's start, measured, through its socket", () => {
  test("stamps the start's phases in order and writes one line once the socket listens; a refused start writes none", async () => {
    const world = helperStandIn(realWorld())
    const under = await scratch()
    const seen: (readonly [string, boolean])[] = []
    const watched = diagnostics({ clock: world.clock, gauges: world.gauges, write: (line) => { seen.push([line, existsSync(installUnder(under).socket)]) } })
    const runtime = createDaemonRuntime()
    running(await composedBy(world, runtime, under, ACCEPTANCE, imported, watched))
    const foreign = await scratch()
    await writeFile(`${foreign}/notes.txt`, "kept")
    const refusedOne = diagnosed(world)
    const refusing = await composedBy(world, createDaemonRuntime(), foreign, ACCEPTANCE, imported, refusedOne.diagnostics)
    await runtime.dispose()
    expect(watched.stamps().map((stamp) => stamp.name)).toEqual([...START_PHASES])
    expect(seen.filter(([line]) => line.startsWith("started in ")).map(([line, listening]) => [START_LINE.test(line), listening])).toEqual([[true, true]])
    expect([refusing.kind, refusedOne.diagnostics.stamps().map((stamp) => stamp.name), refusedOne.lines]).toEqual(["refused", ["the folder"], []])
  })

  test("a newer build's start keeps the state document an older build wrote and says so in a start line, once", async () => {
    const world = helperStandIn(realWorld())
    const under = await scratch()
    const older = BuildId.spelled("0.1.0+aaaaaaa")
    const newer = BuildId.spelled("0.1.1+bbbbbbb")
    const startOnce = async (build: BuildId): Promise<readonly string[]> => {
      const lines: string[] = []
      const watched = diagnostics({ clock: world.clock, gauges: world.gauges, write: (line) => { lines.push(line) } })
      const runtime = createDaemonRuntime()
      running(await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world)), helper: HELPER, isolate: ISOLATE, build: imported, report: () => {}, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code: ACCEPTANCE, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: build, diagnostics: watched }))
      await runtime.dispose()
      return lines
    }
    await startOnce(older)
    const writing = await openBuildWriter(world, `${under}/state`, "the older build", older)
    if (writing.kind !== "opened") throw new Error("the older build's state did not open")
    await writing.writer.commit(() => new Map([[parsePartKey("notes/kept") as PartKey, "by the older build"]]))
    await writing.writer.close()
    const said = keptWords({ build: older, slot: beforeSlotOf(`${under}/state`, older) })
    expect((await startOnce(newer)).filter((line) => line === said)).toEqual([said])
    expect((await startOnce(newer)).filter((line) => line.startsWith("Kept the state document"))).toEqual([])
    expect(JSON.parse(await readFile(`${beforeSlotOf(`${under}/state`, older)}/state.json`, "utf8")).build).toBe(older)
  })

  test("a start refused while the roster opens is stamped as far as the Tendies", async () => {
    const world = helperStandIn(realWorld())
    const under = await scratch()
    const first = createDaemonRuntime()
    const opened = running(await composedBy(world, first, under, ACCEPTANCE, imported, diagnosed(world).diagnostics))
    await homeStarted({ socket: opened.socket, app: new TextDecoder().decode(await world.files.read(opened.credential)) }, "local")
    await first.dispose()
    const kept = JSON.parse(await readFile(`${under}/state/state.json`, "utf8")) as { readonly parts: Readonly<Record<string, string>> }
    const { "roster/index": _index, ...parts } = kept.parts
    await writeFile(`${under}/state/state.json`, JSON.stringify({ ...kept, parts }))
    const again = diagnosed(world)
    const runtime = createDaemonRuntime()
    const refusing = await composedBy(world, runtime, under, ACCEPTANCE, imported, again.diagnostics)
    await runtime.dispose()
    expect([refusing.kind, again.diagnostics.stamps().map((stamp) => stamp.name), again.lines]).toEqual(["refused", ["the folder", "the state document", "the code", "the Tendies"], []])
  })

  test("a blocked beat names the procedure call and the listener's look that held the main thread", async () => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    await writeFile(`${code}/roles/looker.ts`, LOOKER)
    const clock = manualClock(FAKE_START)
    const real = helperStandIn(realWorld())
    let slowRead = false
    const world: World = {
      ...real,
      clock,
      files: {
        ...real.files,
        read: (path) => {
          if (slowRead && path.includes("/conversations/")) {
            slowRead = false
            clock.hold(1_500)
          }
          return real.files.read(path)
        },
      },
    }
    const under = await scratch()
    const watched = diagnosed(world)
    const runtime = createDaemonRuntime()
    const composed = running(await composedBy(world, runtime, under, code, realBuild(`${under}/builds`, SDK), watched.diagnostics))
    const opened: Daemon = { under, socket: composed.socket, app: new TextDecoder().decode(await world.files.read(composed.credential)), program: fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world), stop: () => runtime.dispose() }
    await programmed(opened)
    const daemon = await automationsOn(opened)
    const home = await homeOf(daemon)
    await startUnder(daemon, "looker", home)
    const beating = new AbortController()
    watched.diagnostics.watch(beating.signal)
    slowRead = true
    await rpc(daemon, "tendies.transcript", daemon.app, { tendy: home, at: null })
    clock.advance(0)
    const byCall = watched.lines.filter((line) => line.startsWith("the main thread was blocked"))
    clock.advance(60_000)
    const blocked = await until(async () => {
      clock.advance(250)
      return watched.lines.filter((line) => line.startsWith("the main thread was blocked"))
    }, (lines) => lines.length > byCall.length)
    beating.abort()
    await daemon.stop()
    expect(byCall.map((line) => line.includes("while tendies.transcript (1500 ms) ran"))).toEqual([true])
    expect(blocked.slice(byCall.length).map((line) => line.includes("while the listener looker.slow-look looking as "))).toEqual([true])
  })

  test("a stop tells the programs the daemon started to end at once, before serving has drained", async () => {
    const world = helperStandIn(realWorld())
    const under = await scratch()
    const runtime = createDaemonRuntime()
    const fake = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world)
    const told: AbortSignal[] = []
    const program = { ...fake, launch: (plan: Parameters<typeof fake.launch>[0], signal: AbortSignal) => {
      told.push(signal)
      return fake.launch(plan, signal)
    } }
    const composed = running(await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: imported, report: () => {}, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code: ACCEPTANCE, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics }))
    const daemon: Daemon = { under, socket: composed.socket, app: new TextDecoder().decode(await world.files.read(composed.credential)), program: fake, stop: () => runtime.dispose() }
    await programmed(daemon)
    await startBuilder(daemon)
    await until(async () => told.length, (launched) => launched > 0)
    const stopping = runtime.dispose()
    const atOnce = told.map((signal) => signal.aborted)
    await stopping
    expect([atOnce.length > 0, atOnce.every((aborted) => aborted)]).toEqual([true, true])
  })

  test("a stop during a code build that never settles ends at its deadline naming the start, and a second daemon on the same folder then runs", async () => {
    const world = helperStandIn(realWorld())
    const under = await scratch()
    const runtime = createDaemonRuntime()
    const building = Promise.withResolvers<void>()
    const hung: Build = async () => {
      building.resolve()
      return new Promise<never>(() => {})
    }
    const starting = runtime.boot(async () => composedBy(world, runtime, under, ACCEPTANCE, hung, diagnosed(world).diagnostics))
    void starting.catch(() => undefined)
    await building.promise
    const clock = manualClock(FAKE_START)
    const reported: string[] = []
    const exits: number[] = []
    const stop = daemonStop({
      timers: clock,
      drain: runtime.dispose,
      unsettled: runtime.unsettled,
      report: (what, error) => {
        reported.push(`${what}: ${(error as Error).message}`)
      },
      exit: (code) => {
        exits.push(code)
      },
    })
    const stopping = stop("asked")
    clock.advance(STOP_GRACE_MS)
    await stopping
    const next = createDaemonRuntime()
    const again = await composedBy(world, next, under, ACCEPTANCE, imported, diagnosed(world).diagnostics)
    const health = again.kind === "running" ? await send({ socket: again.socket }, "GET", "/v1/health", null, null) : null
    await next.dispose()
    expect([reported, exits]).toEqual([["the daemon did not stop within 5 s: the start, serving, the programs it started and its background work had not stopped"], [1]])
    expect([again.kind, health?.status]).toEqual(["running", 200])
  })
})

describe("a Tendy's own garden, through the daemon's socket, with the real Builder role", () => {
  test("a Builder starts a Tendy inside, renames it, ends it and proposes deleting it; the person's Keep drops the proposal, the next is deleted by the person alone, and the Builder hears nothing of either", async () => {
    const daemon = await buildersAtHome()
    await launched(daemon, 1)
    const token = tendyToken(daemon, 0)
    const called = async (call: string, input: Json): Promise<Answer> => await rpcAnswer(daemon, "tools.call", token, { call, input })
    const child = startedBy(await called("garden.start", { role: "builder", parent: daemon.builder, name: "Check the second shelf", brief: "Check the second shelf.", machine: null, route: null, once: null }))!
    const renamed = await called("garden.rename", { of: child, name: "second shelf" })
    const ended = await called("garden.end", { of: "second shelf", why: "the shelf is checked" })
    const proposed = await called("garden.proposeDeletion", { of: "second shelf", why: "nothing in it is needed again" })
    const shown = (await firstData(daemon)).data.deletions.map((one) => [one.id, one.name, one.deletion?.by, one.deletion?.why])
    const byTendy = [await rpc(daemon, "tendies.dropDeletion", token, { tendy: child }), await rpc(daemon, "tendies.forget", token, { tendy: child })].map((one) => one.status)
    const dropped = (await rpc(daemon, "tendies.dropDeletion", daemon.app, { tendy: child })).body
    const afterDrop = (await firstData(daemon)).data.deletions.length
    await called("garden.proposeDeletion", { of: child, why: "the shelf is gone" })
    const forgotten = (await rpc(daemon, "tendies.forget", daemon.app, { tendy: child })).body
    const archived = (await rpcAnswer(daemon, "tendies.archived", daemon.app, {})).map((one) => one.id)
    const afterForget = (await firstData(daemon)).data.deletions.length
    const heard = daemon.program.deliveries().map((one) => one.text).filter((text) => text.includes("delet"))
    await daemon.stop()
    expect([renamed, ended, proposed]).toEqual([{ kind: "done", done: { name: "second shelf" } }, { kind: "done", done: { ended: child, work: "second shelf's folder is gone, and it held nothing that was not on a pushed branch." } }, { kind: "done", done: { proposed: child } }] as never)
    expect([shown, byTendy]).toEqual([[[child, "second shelf", daemon.builder, "nothing in it is needed again"]], [401, 401]] as never)
    expect([dropped, afterDrop, forgotten, archived.includes(child), afterForget, heard]).toEqual([{ kind: "done", done: { dropped: child } }, 0, { kind: "done", done: { forgotten: child } }, false, 0, []] as never)
  })
})

describe("a Tendy forks itself, through the daemon's socket, with the real Builder role", () => {
  test("garden.fork onto a program that cannot carry a conversation over is refused at the call in words the Tendy can act on, and nothing starts", async () => {
    const daemon = await buildersAtHome()
    await launched(daemon, 1)
    const token = tendyToken(daemon, 0)
    const answer = await rpcAnswer(daemon, "tools.call", token, { call: "garden.fork", input: { name: "Check the second shelf", role: "builder", brief: "Check the second shelf.", place: "inside" } })
    const launches = daemon.program.launches().length
    const starter = (await rpcAnswer(daemon, "tendies.list", daemon.app, {})).find((one) => one.id === daemon.builder)!.name
    await daemon.stop()
    expect([answer, launches]).toEqual([{ kind: "refused", refusal: { kind: { kind: "invalid" }, why: `stand-in cannot carry a conversation over into another Tendy, so the role builder cannot start as a fork of ${starter}: start this Tendy with garden.start, and put what it needs from this conversation in its brief` } }, 1])
  })

  test("a restart after a fork is launched and before its first words reach it takes the fork again from its starter: the first copy is never spoken to and never resumed", async () => {
    const under = await scratch()
    const forks = { ...NONE, fork: true }
    const daemon = await buildersIn(under, forks)
    await launched(daemon, 1)
    const token = tendyToken(daemon, 0)
    daemon.program.refuseDelivery("the stand-in hears nothing yet")
    const child = startedBy(await rpcAnswer(daemon, "tools.call", token, { call: "garden.fork", input: { name: "Check the second shelf", role: "builder", brief: "Check the second shelf.", place: "inside" } }))!
    await launched(daemon, 2)
    const before = daemon.program.launches().map((plan) => plan.resume)
    const told = daemon.program.deliveries().length
    await daemon.stop()
    const again = await buildersIn(under, forks)
    const first = await until(async () => again.program.deliveries().map((one) => one.text).find((text) => text.endsWith("Your brief: Check the second shelf.")) ?? null, (seen) => seen !== null)
    const after = again.program.launches().map((plan) => plan.resume)
    const name = (await rpcAnswer(again, "tendies.list", again.app, {})).find((one) => one.id === child)!.name
    await again.stop()
    const forked = before[1]!
    expect([forked?.kind, told, after.filter((resume) => resume !== null), first?.startsWith(`You are ${name} now`)]).toEqual(["fork", 0, [forked], true])
  })
})

describe("a fork reads the conversation it was forked from, through the daemon's socket, with the real Builder role", () => {
  test("garden.forkedFrom gives the fork the same turns tendies.above gives the page, page by page, and a Tendy started fresh is told so", async () => {
    const daemon = await buildersIn(await scratch(), { ...NONE, fork: true })
    await launched(daemon, 1)
    const token = tendyToken(daemon, 0)
    daemon.program.play([{ kind: "say", text: "the plan has two shelves" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy: daemon.builder, words: "plan the shelves", id: sayOf("plan the shelves"), goes: "now", files: [] })
    await until(() => rowsOf(daemon, daemon.builder), (rows) => rows.some((row) => row.kind === "agent"))
    const child = startedBy(await rpcAnswer(daemon, "tools.call", token, { call: "garden.fork", input: { name: "Check the second shelf", role: "builder", brief: "Check the second shelf.", place: "inside" } }))!
    await launched(daemon, 2)
    const page = await until(async () => rpcAnswer(daemon, "tendies.above", daemon.app, { tendy: child, at: null }), (seen) => seen.kind === "read")
    const tool = await rpcAnswer(daemon, "tools.call", tendyToken(daemon, 1), { call: "garden.forkedFrom", input: { page: "first" } })
    const fresh = await rpcAnswer(daemon, "tools.call", token, { call: "garden.forkedFrom", input: { page: "first" } })
    await daemon.stop()
    const read = page.kind === "read" ? page : null
    expect([read !== null && read.rows.length > 0, tool, fresh]).toEqual([true, { kind: "done", done: { above: { conversation: read?.name, starter: read?.starter, forkedAt: read?.at, rows: read?.rows, older: null } } }, { kind: "done", done: { none: "You started fresh: no conversation stands above your own." } }] as never)
  })
})

describe("a Tendy's name, through the daemon's socket, with the real Builder role", () => {
  test("the person starts a Builder with a name; the Builder proposes another for its garden; the person keeps it and then drops the next, and the Builder hears nothing of either", async () => {
    const daemon = await buildersAtHome()
    const started = await rpcAnswer(daemon, "tendies.start", daemon.app, { name: "shelf keeper", role: "builder", parent: daemon.home, brief: "", machine: "local", route: null, once: null })
    const named = startedBy(started)!
    await launched(daemon, 2)
    const token = tendyToken(daemon, 1)
    const startedAs = await nameOn(daemon, named)
    const lineOf = async (): Promise<TendyLine> => (await linesOf(daemon)).find((one) => one.id === named)!
    const proposed = (await rpc(daemon, "tools.call", token, { call: "tendy.proposeName", input: { name: "jam shelf" } })).body
    const carried = [(await lineOf()).proposedName, (await firstData(daemon)).data.tendies.find((one) => one.id === named)?.proposedName]
    const byTendy = await rpc(daemon, "tendies.keepName", token, { tendy: named })
    const kept = (await rpc(daemon, "tendies.keepName", daemon.app, { tendy: named })).body
    const afterKeep = await lineOf()
    await rpc(daemon, "tools.call", token, { call: "tendy.proposeName", input: { name: "pickle shelf" } })
    const dropped = (await rpc(daemon, "tendies.dropName", daemon.app, { tendy: named })).body
    const afterDrop = await lineOf()
    const heard = daemon.program.deliveries().map((one) => one.text).filter((text) => text.includes("shelf"))
    await daemon.stop()
    expect([startedAs, proposed, carried]).toEqual(["shelf keeper", { kind: "done", done: { proposed: "jam shelf" } }, ["jam shelf", "jam shelf"]])
    expect([byTendy.status === 200, kept, [afterKeep.name, afterKeep.proposedName]]).toEqual([false, { kind: "done", done: { name: "jam shelf" } }, ["jam shelf", null]])
    expect([dropped, [afterDrop.name, afterDrop.proposedName], heard]).toEqual([{ kind: "done", done: { dropped: "pickle shelf" } }, ["jam shelf", null], []])
  })

  test("a start under a name another Tendy goes by starts nothing and says why", async () => {
    const daemon = await buildersAtHome()
    const taken = await nameOn(daemon, daemon.builder)
    const answer = (await rpc(daemon, "tendies.start", daemon.app, { name: taken, role: "builder", parent: daemon.home, brief: "", machine: "local", route: null, once: null })).body
    const lines = await linesOf(daemon)
    await daemon.stop()
    expect([answer, lines.length]).toEqual([{ kind: "refused", refusal: { kind: { kind: "invalid" }, why: `${taken} is taken by ${taken}: type a name no other Tendy here goes by.` } }, 2])
  })
})

describe("a Tendy on devbox and its name", () => {
  test("its proposal lands on devbox and Home shows it; Drop and Keep at Home for it reach devbox and answer what devbox answers, and Home shows the name it keeps", async () => {
    const pair = await linkedPairOn(await reachCode(), (under) => realBuild(`${under}/builds`, SDK), FAKE_REPO, "yolo", "dialing")
    const { far, token } = await farBuilder(pair, "yolo")
    const proposed = (await rpc(pair.far(), "tools.call", token, { call: "reach.name", input: {} })).body
    const shown = (await until(() => linesOf(pair.home), (seen) => seen.find((one) => one.id === far)?.proposedName !== null)).find((one) => one.id === far)?.proposedName
    const dropped = (await rpc(pair.home, "tendies.dropName", pair.home.app, { tendy: far })).body
    await rpc(pair.far(), "tools.call", token, { call: "reach.name", input: {} })
    const kept = (await rpc(pair.home, "tendies.keepName", pair.home.app, { tendy: far })).body
    const named = (await until(() => linesOf(pair.home), (seen) => seen.find((one) => one.id === far)?.name === "jam shelf")).find((one) => one.id === far)
    await pair.stop()
    expect([proposed, shown]).toEqual([{ kind: "done", done: { proposed: "jam shelf" } }, "jam shelf"])
    expect([dropped, kept, [named?.name, named?.proposedName]]).toEqual([{ kind: "done", done: { dropped: "jam shelf" } }, { kind: "done", done: { name: "jam shelf" } }, ["jam shelf", null]])
  })
})

const linkedData = async (): Promise<Data> => {
  const pair = await linkedPair("yolo")
  const root = await homeOf(pair.home)
  const near = await startOn(pair.home, root, "local", "yolo")
  const far = await startOn(pair.home, root, "devbox", "yolo")
  const { data } = await until(() => firstData(pair.far()), (seen) => [root, near, far].every((one) => seen.data.tendies.some((held) => held.id === one)))
  await pair.stop()
  return data
}

const LINKED_DATA = await linkedData()

dataContract("a linked daemon, its listings settled", () => LINKED_DATA)

describe("a toolkit's own tool is run on a machine through tools.run", () => {
  const RUN = { machine: "local", call: "shelf.put", input: { item: "jam" } }

  test("from the app's socket and with a Tendy's credential it is refused in words, and nothing is put on the shelf", async () => {
    const daemon = await started("yolo")
    await startBuilder(daemon)
    const token = tendyToken(daemon, 0)
    const asApp = await rpc(daemon, "tools.run", daemon.app, RUN)
    const asTendy = await rpc(daemon, "tools.run", token, RUN)
    const peeked = (await rpc(daemon, "tools.call", token, { call: "shelf.peek", input: {} })).body
    await daemon.stop()
    const words = "tools.run is the runtime's to call, in a Tendy's hand or Tend's"
    expect([asApp.status, asApp.body, asTendy.status, asTendy.body]).toEqual([401, { error: { kind: "unauthorized", why: words } }, 401, { error: { kind: "unauthorized", why: words } }])
    expect(peeked).toEqual({ kind: "done", done: { items: [] } })
  })

  test("over its link a daemon answers it only in Tend's hand: in the person's it is refused at the door, in a Tendy's by the handler; a daemon that has not heard from Home refuses it saying so", async () => {
    const under = await scratch()
    const credential = mintLinkCredential(realWorld())
    const daemon = await daemonOf(await composedAs(linkedAs(credential, () => {}), under, []), under)
    const life = new AbortController()
    const near = listingNear(socketPipe(installUnder(under).linkSocket), credential, life.signal)
    const asked = { ...RUN, machine: "devbox" }
    const inTends = await near.request("r-1", { kind: "tend" }, "tools.run", asked, null)
    const inPersons = await near.request("r-2", { kind: "person" }, "tools.run", asked, null)
    const inTendys = await near.request("r-3", { kind: "tendy", tendy: TendyId.spelled("t-stranger") }, "tools.run", asked, null)
    const elsewhere = await near.request("r-4", { kind: "tend" }, "tools.run", { ...RUN, machine: "vm" }, null)
    life.abort()
    await daemon.stop()
    const answerOf = (one: typeof inTends): Json => (one.kind === "answered" ? ((one.value as { readonly answer: Json }).answer ?? one.value) : one.fault.reason)
    expect(answerOf(inTends)).toEqual({ kind: "refused", refusal: { kind: { kind: "unknown", closest: [] }, why: "shelf.put is run over the root's garden, and no Home is known to this daemon yet: start Home, or ask again once the machine it runs on has listed it" } })
    expect(answerOf(inPersons)).toEqual("tools.run is the runtime's to call, in a Tendy's hand or Tend's")
    expect(answerOf(inTendys)).toEqual({ kind: "refused", refusal: { kind: { kind: "denied" }, why: "tools.run is asked in Tend's hand alone: a toolkit runs one of its own tools on a machine through its own code, never in a Tendy's hand" } })
    expect(answerOf(elsewhere)).toEqual({ kind: "refused", refusal: { kind: { kind: "denied" }, why: "devbox answers no tools.run about vm from a peer: what is about a machine is answered by that machine" } })
  })
})

describe("a tunnel opens on the machine the root runs on, whichever machine asks", () => {
  const TUNNEL_CALLS = ["tunnels.tunnel", "tunnels.closeTunnel", "tunnels.list"]

  const tunnelCode = async (): Promise<string> => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    await writeFile(`${code}/toolkits/tunnels.ts`, await readFile(join(ROOT, "toolkits/tunnels/index.ts"), "utf8"))
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8")
    await writeFile(`${code}/roles/builder.ts`, builder.replace(`"shelf.put"]`, `"shelf.put", ${TUNNEL_CALLS.map((one) => JSON.stringify(one)).join(", ")}]`))
    return code
  }

  const tunnelPair = async (): Promise<{ readonly pair: Severable; readonly root: TendyId; readonly far: TendyId; readonly farToken: string; readonly nearToken: string }> => {
    const pair = await linkedPairOn(await tunnelCode(), (under) => realBuild(`${under}/builds`, SDK), FAKE_REPO, "yolo", "dialing")
    const root = await homeOf(pair.home)
    const chosen: readonly (readonly [string, string])[] = [["tunnels.script", TUNNEL_SCRIPT], ["tunnels.host", "work.example"], ["tunnels.user", "builder"]]
    for (const [id, value] of chosen) await rpc(pair.home, "settings.write", pair.home.app, { tendy: root, id, path: [], value })
    const far = await startOn(pair.home, root, "devbox", "yolo")
    await listedOn(pair.home, far)
    await startOn(pair.home, root, "local", "yolo")
    return { pair, root, far, farToken: tendyToken(pair.far(), 0), nearToken: tendyToken(pair.home, 0) }
  }

  const ranOn = (pair: Severable): readonly (readonly [string, string])[] => tunnelled.filter((one) => one.under === pair.home.under || one.under === pair.far().under).map((one) => [one.under === pair.home.under ? "local" : "devbox", one.args.join(" ")])

  test("a Tendy on devbox opens one: the script runs in Home's world with Home's settings and never on devbox, the opener is in Home's memory for the tool, both machines list it the same, and the Tendy's end closes it at Home", async () => {
    const { pair, far, farToken, nearToken } = await tunnelPair()
    const opened = (await rpc(pair.far(), "tools.call", farToken, { call: "tunnels.tunnel", input: { port: 3000 } })).body
    const env = tunnelled.find((one) => one.under === pair.home.under)?.env ?? []
    const fromFar = (await rpc(pair.far(), "tools.call", farToken, { call: "tunnels.list", input: {} })).body
    const fromNear = (await rpc(pair.home, "tools.call", nearToken, { call: "tunnels.list", input: {} })).body
    const parts = [await partsOf(pair.home), await partsOf(pair.far())]
    await rpc(pair.home, "tendies.end", pair.home.app, { tendy: far, why: "shipped" })
    await until(async () => ranOn(pair), (ran) => ran.some(([, args]) => args === "stop 3000"))
    const ran = ranOn(pair)
    await pair.stop()
    expect(opened).toEqual({ kind: "done", done: { url: "http://localhost:3000" } })
    expect(env).toEqual([["WORK_HOST", "work.example"], ["WORK_USER", "builder"]])
    expect([fromFar, fromNear]).toEqual([0, 1].map(() => ({ kind: "done", done: { tunnels: [{ port: 3000, pid: 7, url: "http://localhost:3000", by: far }] } })))
    expect(parts.map((held) => held.some((part) => part.startsWith(partKey(["tools", "tunnels"]))))).toEqual([true, false])
    expect(ran.filter(([on]) => on === "devbox")).toEqual([])
    expect(ran.slice(0, 3)).toEqual([["local", "3000"], ["local", "ls"], ["local", "ls"]])
    expect(ran).toContainEqual(["local", "stop 3000"])
  })

  test("a Tendy at Home opens one at Home as before; with Home's daemon gone, a Tendy on devbox is refused in the link's words naming the machine you sit at and tools.run, nothing runs on devbox, and its end leaves the tunnels up and reports why", async () => {
    const { pair, far, farToken, nearToken } = await tunnelPair()
    const near = (await rpc(pair.home, "tools.call", nearToken, { call: "tunnels.tunnel", input: { port: 4000 } })).body
    const named = await nameOn(pair.home, far)
    await pair.home.stop()
    await leapedUntil(pair.clock, async () => (await firstData(pair.far())).data.machines, (machines) => machines.some((one) => one.kind === "notConnected"))
    const cut = await leaping(pair.clock, rpcAnswer(pair.far(), "tools.call", farToken, { call: "tunnels.tunnel", input: { port: 3000 } }))
    await rpc(pair.far(), "tendies.end", pair.far().app, { tendy: far, why: "shipped" })
    const reported = await until(async () => pair.reports.filter((one) => one.startsWith(`What Tunnels does when ${named} ends`)), (seen) => seen.length > 0)
    const ran = ranOn(pair)
    await pair.stopFar()
    const fault = cut.kind === "refused" && cut.refusal.kind.kind === "machine" ? cut.refusal.kind.fault : null
    expect(near).toEqual({ kind: "done", done: { url: "http://localhost:4000" } })
    expect([fault?.id, fault?.procedure, ran]).toEqual(["local", "tools.run", [["local", "4000"]]])
    expect(reported).toEqual([`What Tunnels does when ${named} ends did not finish, and Tend runs it again when a link connects: its tunnels stay up, because the link to the machine you sit at is down, so it got no answer`])
  })

  const leftUpThenClosed = async (between: (pair: Severable) => Promise<void>) => {
    const { pair, far, farToken, nearToken } = await tunnelPair()
    const opened = (await rpc(pair.far(), "tools.call", farToken, { call: "tunnels.tunnel", input: { port: 3000 } })).body
    const named = await nameOn(pair.home, far)
    await cutOff(pair)
    await leapedUntil(pair.clock, async () => (await firstData(pair.far())).data.machines, (machines) => machines.some((one) => one.kind === "notConnected"))
    await rpc(pair.far(), "tendies.end", pair.far().app, { tendy: far, why: "shipped" })
    const reported = await leapedUntil(pair.clock, async () => pair.reports.filter((one) => one.startsWith(`What Tunnels does when ${named} ends`)), (seen) => seen.length > 0)
    const whileCut = ranOn(pair).filter(([, args]) => args === "stop 3000")
    await between(pair)
    pair.mend()
    const closed = await leapedUntil(pair.clock, async () => ranOn(pair).filter(([, args]) => args === "stop 3000"), (seen) => seen.length > 0)
    const listed = (await rpc(pair.home, "tools.call", nearToken, { call: "tunnels.list", input: {} })).body
    await pair.stop()
    expect(opened).toEqual({ kind: "done", done: { url: "http://localhost:3000" } })
    expect(reported[0]).toBe(`What Tunnels does when ${named} ends did not finish, and Tend runs it again when a link connects: its tunnels stay up, because the link to the machine you sit at is down, so it got no answer`)
    expect([whileCut, closed, listed]).toEqual([[], [["local", "stop 3000"]], { kind: "done", done: { tunnels: [] } }])
  }

  test("a Tendy on devbox that opened one and ended while the link was down has it closed at Home when the link returns, with no call from anyone", async () => {
    await leftUpThenClosed(async () => {})
  })

  test("the same, with devbox's daemon restarted between the Tendy's end and the link's return", async () => {
    await leftUpThenClosed(async (pair) => {
      await pair.restartFar()
    })
  })
})

describe("devbox reads a value of a garden above it at Home across the link, at the time of the read", () => {
  const HOLD_WORDS = "merges are held while merge-hold is on in this garden or a garden above it: the person turns it off on the board of the garden that holds it"
  const UNREAD_WORDS = "a garden above is hosted on another machine and was not read, so a merge-hold there may be on: merges stay held"

  const roleOf = (id: string, tools: readonly string[]): string => `import { defineRole } from "tend"

export default defineRole({ id: "${id}", tools: ${JSON.stringify(tools)}, listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })
`

  const holdCode = async (): Promise<string> => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    await rm(`${code}/toolkits/safety-review.ts`)
    await rm(`${code}/roles/safety-reviewer.ts`)
    await writeFile(`${code}/toolkits/values.ts`, await readFile(join(ROOT, "toolkits/values/index.ts"), "utf8"))
    await writeFile(`${code}/toolkits/holds.ts`, await readFile(join(ROOT, "tests/own/toolkits/holds/index.ts"), "utf8"))
    await writeFile(`${code}/roles/lead.ts`, roleOf("lead", []))
    await writeFile(`${code}/roles/merger.ts`, roleOf("merger", ["holds.merge"]))
    return code
  }

  const startedAs = async (pair: Severable, role: string, parent: TendyId, machine: string): Promise<TendyId> => {
    const started = startedBy(await rpcAnswer(pair.home, "tendies.start", pair.home.app, { name: null, role, parent, brief: "", machine, route: null, once: null }))
    if (started === null) throw new Error(`no ${role} was started on ${machine}`)
    await listedOn(pair.home, started)
    return started
  }

  const heldPair = async () => {
    const pair = await linkedPairOn(await holdCode(), (under) => realBuild(`${under}/builds`, SDK), FAKE_REPO, "reviewing", "dialing")
    const lead = await startedAs(pair, "lead", await homeOf(pair.home), "local")
    const merger = await startedAs(pair, "merger", lead, "devbox")
    await until(async () => [pair.home.program.launches().length, pair.far().program.launches().length], (launched) => launched.every((one) => one > 0))
    const made = await rpcAnswer(pair.home, "tools.call", tendyToken(pair.home, 0), { call: "values.make", input: { name: "merge-hold", label: "Hold merges", control: "toggle", options: [], setting: "on", setBy: "person", region: "canvas" } })
    if (made.kind !== "done") throw new Error(`the lead made no hold: ${JSON.stringify(made)}`)
    const mergeOn = async (pr: number): Promise<string> => {
      const body = (await rpc(pair.far(), "tools.call", tendyToken(pair.far(), 0), { call: "holds.merge", input: { pr } })).body
      return kindOfBody(body) === "done" ? "merged" : whyOfBody(body).replace("holds refused holds.merge: ", "").split("\n\n")[0]!
    }
    const press = async (label: string, to: string): Promise<string> => {
      const pressed = await rpcAnswer(pair.home, "boards.press", pair.home.app, { board: { kind: "tendy", tendy: lead }, region: "canvas", at: 0, label, tool: "values.set", input: { name: "merge-hold", to } })
      return pressed.kind === "refused" ? pressed.refusal.why : pressed.kind
    }
    return { pair, lead, merger, mergeOn, press }
  }

  test("a hold set on at Home refuses a merge on devbox below it; the person's press at Home lets the very merge run; set on again it refuses at once; and Home keeps the value, devbox none", async () => {
    const { pair, mergeOn, press } = await heldPair()
    const held = await mergeOn(7)
    const off = await press("Turn off", "off")
    const merged = await mergeOn(7)
    const on = await press("Turn on", "on")
    const heldAgain = await mergeOn(8)
    const parts = [await partsOf(pair.home), await partsOf(pair.far())].map((held) => held.some((part) => part.startsWith(partKey(["tools", "values"]))))
    await pair.stop()
    expect([held, off, merged, on, heldAgain]).toEqual([HOLD_WORDS, "done", "merged", "done", HOLD_WORDS])
    expect(parts).toEqual([true, false])
    expect(pair.reports).toEqual([])
  })

  test("with the link down, a merge on devbox stays held though the hold at Home is off, in words that say a garden above was not read; once the link is back it runs", async () => {
    const { pair, mergeOn, press } = await heldPair()
    const off = await press("Turn off", "off")
    const merged = await mergeOn(7)
    await cutOff(pair)
    await leapedUntil(pair.clock, async () => (await firstData(pair.far())).data.machines, (machines) => machines.some((one) => one.kind === "notConnected"))
    const whileCut = await leaping(pair.clock, mergeOn(8))
    pair.mend()
    await leapedUntil(pair.clock, async () => (await firstData(pair.far())).data.machines, (machines) => machines.every((one) => one.kind !== "notConnected"))
    const back = await mergeOn(8)
    await pair.stop()
    expect([off, merged, whileCut, back]).toEqual(["done", "merged", UNREAD_WORDS, "merged"])
  })
})

describe("what Safety learned from the person is settings on gardens", () => {
  const PEERS_ALLOWED = [{ kind: "tool", tier: "allow", pattern: "garden.peers*" }]
  const peersRow = (tier: string, pattern: string): Json => ({ kind: "tool", tier, pattern })
  const UNTIL = "2099-01-01T00:00:00.000Z"
  const refusing = (says: string): Json => ({ says, grants: { kind: "refuse", on: "tool", pattern: "garden.peers*" }, role: null, until: UNTIL })
  const SHELF_REPO: RepoOf = () => {
    const repo = fakeRepo()
    repo.serve(parseRemote(SHELF) as Remote)
    return repo
  }

  const choose = async (daemon: Daemon, tendy: TendyId, id: string, value: Json): Promise<void> => {
    const written = await until(async () => (await rpc(daemon, "settings.write", daemon.app, { tendy, id, path: [], value })).body, (body) => kindOfBody(body) === "done")
    if (kindOfBody(written) !== "done") throw new Error(JSON.stringify(written))
  }

  const rulesChosen = (daemon: Daemon, home: TendyId, rules: Json): Promise<void> => choose(daemon, home, "safety-rules.rules", rules)

  const peers = async (daemon: Daemon, token: string): Promise<string> => {
    const body = (await rpc(daemon, "tools.call", token, { call: "garden.peers", input: {} })).body
    return kindOfBody(body) === "done" ? "done" : whyOfBody(body).trim().split("\n\n")[0]!
  }

  const refusedBy = (says: string): string => `safety-rules refused garden.peers: Decision "${says}": Matched garden.peers*`

  const firstRefusal = (clock: LeapingClock, daemon: () => Daemon, token: string): Promise<string> => leapedUntil(clock, () => peers(daemon(), token), (seen) => seen !== "done")

  test("a decision chosen on the root holds two gardens down, one chosen on a garden holds inside it and not beside it, and the rules chosen at Home allow the rest", async () => {
    const daemon = await buildersAtHome()
    const home = daemon.home
    await choose(daemon, home, "gate.safety", "reviewing")
    await rulesChosen(daemon, home, PEERS_ALLOWED)
    const outer = await startUnder(daemon, "builder", home)
    await startUnder(daemon, "builder", outer)
    await launched(daemon, 3)
    const [side, outerToken, inner] = [0, 1, 2].map((at) => tendyToken(daemon, at)) as [string, string, string]
    const before = [await peers(daemon, outerToken), await peers(daemon, inner), await peers(daemon, side)]
    await choose(daemon, outer, "safety-rules.decisions", [refusing("Not inside the outer garden.")])
    const onOuter = [await peers(daemon, outerToken), await peers(daemon, inner), await peers(daemon, side)]
    await choose(daemon, outer, "safety-rules.decisions", null)
    await choose(daemon, home, "safety-rules.decisions", [refusing("Nobody lists peers.")])
    await startUnder(daemon, "builder", outer)
    await launched(daemon, 4)
    const onRoot = [await peers(daemon, outerToken), await peers(daemon, tendyToken(daemon, 3)), await peers(daemon, side)]
    await daemon.stop()
    expect(before).toEqual(["done", "done", "done"])
    expect(onOuter).toEqual(["done", refusedBy("Not inside the outer garden."), "done"])
    expect(onRoot).toEqual([refusedBy("Nobody lists peers."), refusedBy("Nobody lists peers."), refusedBy("Nobody lists peers.")])
  })

  test("rules kept at Home as one object still judge; a garden's rows add to Home's inside it and not beside it, and cannot loosen what Home's refuse", async () => {
    const under = await scratch()
    await (await buildersIn(under, NONE)).stop()
    const opened = await openWriter(realWorld(), `${under}/state`, "the compose test")
    if (opened.kind !== "opened") throw new Error(opened.kind)
    const homePart = partKey(["settings", "home"])
    await opened.writer.commit((doc) => new Map([[homePart, { ...(doc.part(homePart) as { readonly [id: string]: Json }), "safety-rules.rules": { tend: { tend: { allow: ["garden.peers*"] } } } }]]))
    await opened.writer.close()
    const daemon = await buildersIn(under, NONE)
    const home = daemon.home
    await choose(daemon, home, "gate.safety", "reviewing")
    const outer = await startUnder(daemon, "builder", home)
    await startUnder(daemon, "builder", outer)
    await launched(daemon, 3)
    const [side, outerToken, inner] = [0, 1, 2].map((at) => tendyToken(daemon, at)) as [string, string, string]
    const keptWhole = [await peers(daemon, outerToken), await peers(daemon, inner), await peers(daemon, side)]
    await choose(daemon, outer, "safety-rules.rules", [peersRow("deny", "garden.peers*")])
    const tightened = [await peers(daemon, outerToken), await peers(daemon, inner), await peers(daemon, side)]
    await rulesChosen(daemon, home, [peersRow("deny", "garden.peers*")])
    await choose(daemon, outer, "safety-rules.rules", [peersRow("allow", "garden.peers {}")])
    const loosened = [await peers(daemon, outerToken), await peers(daemon, inner), await peers(daemon, side)]
    await daemon.stop()
    const refused = "safety-rules refused garden.peers: Matched garden.peers*"
    expect(keptWhole).toEqual(["done", "done", "done"])
    expect(tightened).toEqual(["done", refused, "done"])
    expect(loosened).toEqual([refused, "garden.peers was refused: This exact call was already refused since the person last spoke.", refused])
  })

  test("rules and a decision chosen at Home judge a call of a Tendy on devbox; one chosen on a garden on devbox holds there and not at Home; with Home's daemon gone, devbox judges by what it last read", async () => {
    const pair = await linkedPairOn(await realRolesCode(), (under) => realBuild(`${under}/builds`, SDK), SHELF_REPO, "reviewing", "dialing")
    const home = await homeOf(pair.home)
    await choose(pair.home, home, "repository", SHELF)
    await rulesChosen(pair.home, home, PEERS_ALLOWED)
    await startUnder(pair.home, "builder", home)
    await startOn(pair.home, home, "devbox", "reviewing")
    const garden = await startOn(pair.home, home, "devbox", "reviewing")
    await startOn(pair.home, garden, "devbox", "reviewing")
    const later = await startOn(pair.home, home, "devbox", "reviewing")
    await launched(pair.far(), 4)
    await listedOn(pair.home, later)
    const near = tendyToken(pair.home, 0)
    const [far, gardenToken, inner, untouched] = [0, 1, 2, 3].map((at) => tendyToken(pair.far(), at)) as [string, string, string, string]
    const allowed = await leapedUntil(pair.clock, async () => [await peers(pair.home, near), await peers(pair.far(), far), await peers(pair.far(), inner)], (seen) => seen.every((one) => one === "done"))
    await choose(pair.home, garden, "safety-rules.decisions", [refusing("Not in the devbox garden.")])
    const inGarden = await firstRefusal(pair.clock, pair.far, inner)
    const besideIt = [await peers(pair.home, near), await peers(pair.far(), far), await peers(pair.far(), gardenToken)]
    await choose(pair.home, home, "safety-rules.decisions", [refusing("Nobody lists peers.")])
    const atHome = [await firstRefusal(pair.clock, () => pair.home, near), await firstRefusal(pair.clock, pair.far, far)]
    await pair.home.stop()
    const homeGone = await peers(pair.far(), untouched)
    await pair.stopFar()
    expect(allowed).toEqual(["done", "done", "done"])
    expect([inGarden, besideIt]).toEqual([refusedBy("Not in the devbox garden."), ["done", "done", "done"]])
    expect(atHome).toEqual([refusedBy("Nobody lists peers."), refusedBy("Nobody lists peers.")])
    expect(homeGone).toBe(refusedBy("Nobody lists peers."))
  })

  test("a decision that is not one, written from Home's socket for a garden on devbox, is refused there in the Safety tool's words and nothing is kept", async () => {
    const pair = await linkedPairOn(await realRolesCode(), (under) => realBuild(`${under}/builds`, SDK), SHELF_REPO, "reviewing", "dialing")
    const home = await homeOf(pair.home)
    await choose(pair.home, home, "repository", SHELF)
    await rulesChosen(pair.home, home, PEERS_ALLOWED)
    await startUnder(pair.home, "builder", home)
    const garden = await startOn(pair.home, home, "devbox", "reviewing")
    await listedOn(pair.home, garden)
    const unpatterned = { ...(refusing("Not in the devbox garden.") as object), grants: { kind: "refuse", on: "tool", pattern: " " } }
    const written = (await rpc(pair.home, "settings.write", pair.home.app, { tendy: garden, id: "safety-rules.decisions", path: [], value: [unpatterned] })).body
    const listed = await rpcAnswer(pair.far(), "tendies.settings", pair.far().app, { tendy: garden })
    await pair.stopFar()
    await pair.home.stop()
    expect([kindOfBody(written), whyOfBody(written)]).toEqual(["refused invalid", 'What Safety allows or refuses, as the person decided cannot take that value: "Not in the devbox garden." (item 1) is not a decision: grants.pattern needs a pattern.'])
    expect(listed.find((one) => String(one.setting.id) === "safety-rules.decisions")).toMatchObject({ chosen: false, items: [] })
  })
})

describe("the call a program's tool spelling names", () => {
  test("the mail call reads as messages.mail under each spelling a program hands over, and a stranger's tool is left as it came", async () => {
    const loaded = await loadRegistry(realWorld().files, (path) => import(path), [resolve(import.meta.dir, "../../..")], SETTINGS_PROVIDED)
    if (loaded.kind === "refused") throw new Error(loaded.why)
    const named = callOf(() => loaded.registry)
    expect(["messages_mail", "mcp__tend_0123456789abcdef__messages_mail", "github/create_issue"].map(named)).toEqual(["messages.mail", "messages.mail", "github/create_issue"])
  })

  test("a tool a Tendy holds only by a hand reads as its call too, as a tool its role picks does", () => {
    const crew = defineToolkit({ id: "crew", name: "Crew", settings: [], secrets: [], tools: {}, listens: [], publishes: {}, base: false, supervises: null, parts: { work: { tools: { finish: { says: "Finishes the work.", input: {}, onlyReads: false, call: async () => done("finished", true) } }, fills: {}, listens: [], skills: [], owes: null } }, skills: [], components: {}, ended: async () => {} })
    const named = callOf(() => ({ toolkits: () => [crew] }))
    expect(["crew_finish", "mcp__tend_0123456789abcdef__crew_finish"].map(named)).toEqual(["crew.finish", "crew.finish"])
  })
})

describe("the set-up flow's two reads: the ssh hosts the machine you sit at knows, and the programs a machine has", () => {
  type Shaped = { readonly reads: string[]; readonly home: string; readonly bins: { readonly near: string; readonly far: string } }

  const programAt = async (path: string, mode: number): Promise<void> => {
    await writeFile(path, "#!/bin/sh\n")
    await chmod(path, mode)
  }

  const shapedWorld = async (): Promise<Shaped> => {
    const home = await scratch()
    const near = await scratch()
    const far = await scratch()
    await mkdir(`${home}/.ssh`)
    await writeFile(`${home}/.ssh/config`, "Host devbox studio\n  HostName 10.0.0.2\nHost *\nInclude work.conf\n")
    await writeFile(`${home}/.ssh/work.conf`, "Host lab\n")
    await programAt(`${near}/claude`, 0o755)
    await programAt(`${far}/codex`, 0o755)
    await programAt(`${far}/pi`, 0o644)
    const shaped: Shaped = { reads: [], home, bins: { near, far } }
    shaping.world = (world, machine) => {
      const vars = { HOME: home, PATH: machine.kind === "dialing" ? `${near}:/no/such/folder` : far }
      const read = (path: string) => {
        shaped.reads.push(path)
        return world.files.read(path)
      }
      return { ...world, env: { vars: () => vars, var: (name) => vars[name as keyof typeof vars] ?? null }, files: { ...world.files, read } }
    }
    return shaped
  }

  const unshaped = (): void => {
    shaping.world = (world) => world
  }

  const underSsh = (shaped: Shaped): readonly string[] => shaped.reads.filter((path) => path.includes("/.ssh/"))

  test("a fresh daemon reads no file under .ssh as it starts; asked, it answers the plain aliases of the config and the files it includes, and nothing else of them", async () => {
    const shaped = await shapedWorld()
    try {
      const under = await scratch()
      const daemon = await socketOf(await composedAs(UNTOLD, under, []), under)
      const atStart = [...underSsh(shaped)]
      const hosts = await rpc(daemon, "machines.hosts", daemon.app, {})
      const byTendy = await rpc(daemon, "machines.hosts", null, {})
      await daemon.stop()
      expect(atStart).toEqual([])
      expect(hosts.body).toEqual({ hosts: ["devbox", "studio", "lab"], notes: [] })
      expect(underSsh(shaped)).toEqual([`${shaped.home}/.ssh/config`, `${shaped.home}/.ssh/work.conf`])
      expect(byTendy.status).not.toBe(200)
    } finally {
      unshaped()
    }
  })

  test("a daemon on a linked machine refuses the hosts read in words and reads no file under .ssh", async () => {
    const shaped = await shapedWorld()
    try {
      const under = await scratch()
      const daemon = await socketOf(await composedAs(linkedAs(mintLinkCredential(realWorld()), () => {}), under, []), under)
      const hosts = await rpc(daemon, "machines.hosts", daemon.app, {})
      await daemon.stop()
      expect([hosts.status, (hosts.body as { readonly error: { readonly why: string } }).error.why]).toEqual([400, "the ssh hosts are read on the machine you sit at, and devbox is a machine it links"])
      expect(underSsh(shaped)).toEqual([])
    } finally {
      unshaped()
    }
  })

  test("daemon.report is answered by the machine it names: Home reads its own and devbox's across the link, an unlinked machine is refused in words, and a cut link says so", async () => {
    const pair = await linkedPair("yolo")
    try {
      const here = await rpc(pair.home, "daemon.report", pair.home.app, { machine: "local" })
      const there = await rpc(pair.home, "daemon.report", pair.home.app, { machine: "devbox" })
      const farOwn = await rpc(pair.far(), "daemon.report", pair.far().app, { machine: "devbox" })
      const nowhere = await rpc(pair.home, "daemon.report", pair.home.app, { machine: "attic" })
      await pair.cut()
      const cut = await rpc(pair.home, "daemon.report", pair.home.app, { machine: "devbox" })
      const why = (answer: { readonly body: unknown }): string => (answer.body as { readonly error: { readonly why: string } }).error.why
      expect([here.status, there.status, farOwn.status]).toEqual([200, 200, 200])
      expect(there.body).toEqual(farOwn.body)
      expect((here.body as { readonly startedAt: string }).startedAt).not.toBe((there.body as { readonly startedAt: string }).startedAt)
      expect([nowhere.status, why(nowhere)]).toEqual([404, "Tend links no machine attic, so daemon.report is not asked there"])
      expect(why(cut)).toBe("the link to devbox is down, so it got no answer")
    } finally {
      await pair.stop()
    }
  })

  test("the folders under a path are answered by the machine asked, across the link too, by the names of folders alone, and only to the app", async () => {
    const pair = await linkedPair("yolo")
    try {
      const under = await scratch()
      await mkdir(join(under, "code", "tend"), { recursive: true })
      await mkdir(join(under, ".config"))
      await writeFile(join(under, "notes.txt"), "the shelf's plans")
      const here = await rpc(pair.home, "folders.list", pair.home.app, { on: { kind: "machine", machine: "local" }, at: under })
      const there = await rpc(pair.home, "folders.list", pair.home.app, { on: { kind: "machine", machine: "devbox" }, at: under })
      const gone = await rpc(pair.home, "folders.list", pair.home.app, { on: { kind: "machine", machine: "devbox" }, at: join(under, "gone") })
      const home = await homeOf(pair.home)
      const ofHome = await rpc(pair.home, "folders.list", pair.home.app, { on: { kind: "garden", garden: home }, at: under })
      await startOn(pair.home, home, "local", "yolo")
      const byTendy = await rpc(pair.home, "folders.list", tendyToken(pair.home, 0), { on: { kind: "machine", machine: "local" }, at: under })
      const why = (answer: { readonly body: unknown }): string => (answer.body as { readonly error: { readonly why: string } }).error.why
      expect([here.status, there.status, ofHome.status]).toEqual([200, 200, 200])
      expect([here.body, there.body, ofHome.body].map((body) => (body as { readonly folders: unknown }).folders)).toEqual([
        [".config", "code"],
        [".config", "code"],
        [".config", "code"],
      ])
      expect(JSON.stringify([here.body, there.body]).includes("notes")).toBe(false)
      expect([gone.status, why(gone)]).toEqual([400, `${join(under, "gone")} is not there`])
      expect([byTendy.status, why(byTendy)]).toEqual([401, "folders.list is the app's to call, with its own credential"])
    } finally {
      await pair.stop()
    }
  })

  test("the programs found on a machine's launch PATH are read on this daemon and asked of devbox across the link: a program by its path, a file that is not a program passed over, the rest missing", async () => {
    const shaped = await shapedWorld()
    try {
      const pair = await linkedPair("yolo")
      const here = await rpc(pair.home, "machines.programs", pair.home.app, { machine: "local" })
      const there = await rpc(pair.home, "machines.programs", pair.home.app, { machine: "devbox" })
      const nowhere = await rpc(pair.home, "machines.programs", pair.home.app, { machine: "attic" })
      await pair.stop()
      expect(here.body).toEqual([
        { kind: "found", adapter: "claude-code", called: "Claude Code", path: `${shaped.bins.near}/claude` },
        { kind: "missing", adapter: "pi", called: "Pi" },
        { kind: "missing", adapter: "codex", called: "Codex" },
        { kind: "missing", adapter: "opencode", called: "OpenCode" },
      ])
      expect(there.body).toEqual([
        { kind: "missing", adapter: "claude-code", called: "Claude Code" },
        { kind: "missing", adapter: "pi", called: "Pi" },
        { kind: "found", adapter: "codex", called: "Codex", path: `${shaped.bins.far}/codex` },
        { kind: "missing", adapter: "opencode", called: "OpenCode" },
      ])
      expect([nowhere.status, (nowhere.body as { readonly error: { readonly why: string } }).error.why]).toEqual([404, "Tend links no machine attic, so machines.programs is not asked there"])
    } finally {
      unshaped()
    }
  })
})

const uploadOver = async (daemon: Pick<Daemon, "socket" | "app">, tendy: TendyId, name: string, mimeType: string, pieces: readonly Uint8Array[]): Promise<{ readonly id: string; readonly name: string; readonly mimeType: string; readonly sizeBytes: number }> => {
  const sizeBytes = pieces.reduce((total, piece) => total + piece.byteLength, 0)
  const begun = (await rpc(daemon, "files.begin", daemon.app, { tendy, name, mimeType, sizeBytes })).body as { kind: string; upload: string }
  if (begun.kind !== "begun") throw new Error(JSON.stringify(begun))
  let offset = 0
  for (const piece of pieces) {
    const appended = (await rpc(daemon, "files.append", daemon.app, { tendy, upload: begun.upload, offset, data: Buffer.from(piece).toString("base64") })).body as { kind: string; received: number }
    if (appended.kind !== "appended") throw new Error(JSON.stringify(appended))
    offset = appended.received
  }
  const done = (await rpc(daemon, "files.complete", daemon.app, { tendy, upload: begun.upload })).body as { kind: string; file: { id: string; name: string; mimeType: string; sizeBytes: number } }
  if (done.kind !== "kept") throw new Error(JSON.stringify(done))
  return done.file
}

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])

describe("files given to a Tendy through the composed daemon", () => {
  test("a file uploaded in pieces and said with words reaches the program by its path, an image inline, the row names both, and forgetting the Tendy removes them", async () => {
    const daemon = await started("yolo")
    const tendy = await startBuilder(daemon)
    const notes = await uploadOver(daemon, tendy, "notes.txt", "text/plain", [new TextEncoder().encode("first half, "), new TextEncoder().encode("second half")])
    const image = await uploadOver(daemon, tendy, "dot.png", "image/png", [PNG])
    daemon.program.play([{ kind: "say", text: "read them" }])
    const said = (await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "look at these", id: sayOf("look at these"), goes: "now", files: [notes.id, image.id] })).body as { kind: string }
    const rows = await until(() => rowsOf(daemon, tendy), (seen) => seen.some((row) => row.kind === "agent"))
    const delivered = daemon.program.deliveries().at(-1)!
    const kept = await readFile(delivered.attachments[0]!.path, "utf8")
    const discardSent = (await rpc(daemon, "files.discard", daemon.app, { tendy, file: notes.id })).body as { kind: string }
    await rpc(daemon, "tendies.end", daemon.app, { tendy, why: "done" })
    const forgotten = (await rpc(daemon, "tendies.forget", daemon.app, { tendy })).body as { kind: string }
    const left = await stat(join(daemon.under, "conversations", tendy, "files")).then(() => "there", () => "gone")
    await daemon.stop()
    expect([said.kind, kept, delivered.text]).toEqual(["done", "first half, second half", "look at these"])
    expect(delivered.attachments.map((one) => [one.name, one.mimeType, one.sizeBytes, one.path.startsWith(join(daemon.under, "conversations", tendy, "files")), one.base64])).toEqual([
      ["notes.txt", "text/plain", 23, true, null],
      ["dot.png", "image/png", 8, true, Buffer.from(PNG).toString("base64")],
    ])
    expect(rows[0]).toEqual({ kind: "person", words: "look at these", id: sayOf("look at these"), files: [{ name: "notes.txt", mimeType: "text/plain", sizeBytes: 23 }, { name: "dot.png", mimeType: "image/png", sizeBytes: 8 }], how: { kind: "typed" } })
    expect([discardSent.kind, forgotten.kind, left]).toEqual(["refused", "done", "gone"])
  })

  test("a say naming a file kept for another Tendy is refused in words and reaches no program, and files alone with no words are said", async () => {
    const daemon = await started("yolo")
    const one = await startBuilder(daemon)
    const other = await startBuilder(daemon)
    const theirs = await uploadOver(daemon, other, "theirs.txt", "text/plain", [new TextEncoder().encode("not yours")])
    const refusedSay = (await rpc(daemon, "tendies.say", daemon.app, { tendy: one, words: "read it", id: sayOf("read it"), goes: "now", files: [theirs.id] })).body
    const before = daemon.program.deliveries().length
    daemon.program.play([{ kind: "say", text: "seen" }])
    const alone = (await rpc(daemon, "tendies.say", daemon.app, { tendy: other, words: "", id: sayOf("alone"), goes: "now", files: [theirs.id] })).body as { kind: string }
    await until(() => rowsOf(daemon, other), (seen) => seen.some((row) => row.kind === "agent"))
    const after = daemon.program.deliveries()
    await daemon.stop()
    expect(refusedSay).toEqual({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: `Tend keeps no file ${theirs.id} for ${one}.` } })
    expect([before, alone.kind, after.at(-1)!.text, after.at(-1)!.attachments.map((file) => file.name)]).toEqual([0, "done", "", ["theirs.txt"]])
  })

  test("an upload and a say with files for a Tendy on a linked machine are kept by that machine's daemon, and its program reads the file there", async () => {
    const pair = await linkedPair("yolo")
    const home = await homeOf(pair.home)
    const far = await startOn(pair.home, home, "devbox", "yolo")
    const file = await uploadOver(pair.home, far, "far.txt", "text/plain", [new TextEncoder().encode("on devbox")])
    pair.far().program.play([{ kind: "say", text: "read it there" }])
    const said = (await rpc(pair.home, "tendies.say", pair.home.app, { tendy: far, words: "read this", id: sayOf("read this"), goes: "now", files: [file.id] })).body as { kind: string }
    const rows = await until(() => rowsOf(pair.home, far), (seen) => seen.some((row) => row.kind === "agent"))
    const delivered = pair.far().program.deliveries().at(-1)!
    const there = await readFile(delivered.attachments[0]!.path, "utf8")
    const homeHas = await stat(join(pair.home.under, "conversations", far)).then(() => "there", () => "gone")
    await pair.stop()
    expect([said.kind, there, delivered.attachments[0]!.path.startsWith(pair.far().under), homeHas]).toEqual(["done", "on devbox", true, "gone"])
    expect(rows[0]).toEqual({ kind: "person", words: "read this", id: sayOf("read this"), files: [{ name: "far.txt", mimeType: "text/plain", sizeBytes: 9 }], how: { kind: "typed" } })
  })
})

const BOX2 = "box2" as MachineId

const DIALING_HOME = "local" as MachineId

const THREE_PROGRAMS: Json = [...(STAND_IN_PROGRAMS as readonly Json[]), { name: "stand-in-box2", kind: "claude-code", machine: "box2", executable: "/programs/stand-in", on: true }]

const THREE_LADDERS: Json = [...asMaps({ name: "stand-in", rungs: [ownRung("stand-in"), ownRung("stand-in-devbox"), ownRung("stand-in-box2")], onWarning: "stay", returnOnReset: true, onRefusal: null, serves: ["rest"] })]

type Three = {
  readonly clock: LeapingClock
  home(): Daemon
  far(machine: MachineId): Daemon
  readonly reports: string[]
  holdListings(): void
  letListingsGo(): void
  holdCallBacksFrom(machine: MachineId): void
  letCallBacksFromGo(machine: MachineId): void
  holdListingsTo(machine: MachineId): void
  letListingsToGo(machine: MachineId): void
  stall(machine: MachineId): void
  mend(machine: MachineId): void
  restartHome(): Promise<Daemon>
  restartFar(machine: MachineId): Promise<Daemon>
  stop(): Promise<void>
}

const writtenAtHome = async (daemon: Daemon, id: string, value: Json): Promise<void> => {
  const written = await rpcAnswer(daemon, "settings.write", daemon.app, { tendy: await homeOf(daemon), id, path: [], value })
  if (written.kind !== "done") throw new Error(`${id} was not written: ${JSON.stringify(written)}`)
}

const linkedThree = async (code: string, build: (under: string) => Build): Promise<Three> => {
  const reports: string[] = []
  const homeUnder = await scratch()
  const unders = new Map<MachineId, string>([[DEVBOX, await scratch()], [BOX2, await scratch()]])
  const daemons = new Map<MachineId, Daemon>()
  const handed = new Map<MachineId, string>()
  const holding = listingsHeld()
  const callBacks = new Map<MachineId, ListingsHeld>([[DEVBOX, listingsHeld()], [BOX2, listingsHeld()]])
  const listingsOut = new Map<MachineId, ListingsHeld>([[DEVBOX, listingsHeld()], [BOX2, listingsHeld()]])
  const heldOn = (held: ReadonlyMap<MachineId, ListingsHeld>, machine: MachineId): ListingsHeld => {
    const one = held.get(machine)
    if (one === undefined) throw new Error(`the bench has no machine ${machine}`)
    return one
  }
  const stalled = new Set<string>()
  const clock = leapingClock()
  const quietWhileStalled = (machine: string, channel: Channel): Channel => ({ outgoing: channel.outgoing, incoming: channel.incoming.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({ transform: (bytes, onward) => { if (!stalled.has(machine)) onward.enqueue(bytes) } })) })
  const underOf = (machine: MachineId): string => {
    const under = unders.get(machine)
    if (under === undefined) throw new Error(`the bench has no machine ${machine}`)
    return under
  }
  const farUp = async (machine: MachineId, credential: LinkCredential): Promise<Daemon> => {
    await daemons.get(machine)?.stop()
    const under = underOf(machine)
    const daemon = await socketOf(await composedWith(code, build, FAKE_REPO, linkedOn(machine, credential, () => {}), under, reports, clock), under)
    daemons.set(machine, daemon)
    return daemon
  }
  const pipe: Pipe = {
    hand: async () => ({ kind: "unreachable" }),
    open: async (machine, lane, signal) => {
      const opened = await socketPipe(installUnder(underOf(machine)).linkSocket).open(machine, lane, signal)
      return opened.kind === "opened" ? { kind: "opened", channel: heldOutIn(listingHeldIn(listingHeldIn(quietWhileStalled(machine, opened.channel), holding, LISTING_ASKED), heldOn(callBacks, machine), CALL_BACK_ASKED), [[heldOn(listingsOut, machine), LISTING_ASKED]], () => false, []) } : opened
    },
    run: async (machine, script) => {
      const said = /<<'TEND'\n([0-9a-f]+)\n/.exec(new TextDecoder().decode(script))?.[1] ?? ""
      const credential = handedLinkCredential(said)
      if (credential !== null && handed.get(machine) !== said) {
        handed.set(machine, said)
        await farUp(machine, credential)
      }
      return { kind: "ran", output: DONE_OUTPUT }
    },
  }
  const told: ThisMachine = { kind: "dialing", far: { kind: "told", far: FAR_COMMAND, reach: () => pipe } }
  let home = await socketOf(await composedWith(code, build, FAKE_REPO, told, homeUnder, reports, clock), homeUnder)
  const bothConnected = async (): Promise<unknown> => {
    await until(async () => daemons.size, (size) => size === 2)
    return leapedUntil(clock, async () => await rpcAnswer(home, "machines.links", home.app, {}), (seen) => seen.length === 2 && seen.every((one) => one.link.kind === "connected"))
  }
  await rpc(home, "settings.writeHere", home.app, { id: "machines.linked", path: [], value: { devbox: "devbox-host", box2: "box2-host" } })
  await bothConnected()
  const far = (machine: MachineId): Daemon => {
    const daemon = daemons.get(machine)
    if (daemon === undefined) throw new Error(`${machine} was never started`)
    return daemon
  }
  return {
    clock,
    home: () => home,
    far,
    reports,
    holdListings: () => {
      holding.held = true
    },
    letListingsGo: () => listingsLetGo(holding),
    holdCallBacksFrom: (machine) => {
      heldOn(callBacks, machine).held = true
    },
    letCallBacksFromGo: (machine) => listingsLetGo(heldOn(callBacks, machine)),
    holdListingsTo: (machine) => {
      heldOn(listingsOut, machine).held = true
    },
    letListingsToGo: (machine) => listingsLetGo(heldOn(listingsOut, machine)),
    stall: (machine) => {
      stalled.add(machine)
    },
    mend: (machine) => {
      stalled.delete(machine)
    },
    restartHome: async () => {
      await home.stop()
      home = await socketOf(await composedWith(code, build, FAKE_REPO, told, homeUnder, reports, clock), homeUnder)
      await bothConnected()
      return home
    },
    restartFar: async (machine) => {
      const credential = handedLinkCredential(handed.get(machine) ?? "")
      if (credential === null) throw new Error(`${machine} was never handed a credential`)
      return farUp(machine, credential)
    },
    stop: async () => {
      await home.stop()
      for (const daemon of daemons.values()) await daemon.stop()
    },
  }
}

const linkedThreeOn = async (code: string, build: (under: string) => Build, homeOn: MachineId): Promise<Three> => {
  const three = await linkedThree(code, build)
  await homePlacedOn(three.home(), homeOn)
  for (const [id, value] of [["programs", THREE_PROGRAMS], ["models.ladders", THREE_LADDERS], ["gate.safety", "yolo"]] as const) await writtenAtHome(three.home(), id, value)
  return three
}

const ROOTED = (machine: string): string => `Home already runs on ${machine}. To have it run on another machine, press Move Home here on that machine's row in Settings, under Machines.`

const startedThere = async (daemon: Daemon, parent: TendyId, machine: string): Promise<Answer> => await rpcAnswer(daemon, "tendies.start", daemon.app, { name: null, role: "builder", parent, brief: "", machine, route: null, once: null })

const treeOn = async (daemon: Daemon): Promise<readonly string[]> => (await firstData(daemon)).data.tendies.map((one) => `${one.id} ${one.parent ?? "-"} ${one.machine}`).sort()

describe("three daemons: the dialing one and two it links, each on its own folder", () => {
  test("with Home on the dialing machine, a Builder started through it on each linked machine runs there alone; each linked daemon lists Home and its own Builder", async () => {
    const three = await linkedThreeOn(ACCEPTANCE, () => imported, DIALING_HOME)
    const root = await homeOf(three.home())
    const started = [startedBy(await startedThere(three.home(), root, "devbox")), startedBy(await startedThere(three.home(), root, "box2"))]
    const atHome = await leapedUntil(three.clock, () => treeOn(three.home()), (tree) => tree.length === 3)
    const onEach = [await leapedUntil(three.clock, () => treeOn(three.far(DEVBOX)), (tree) => tree.length === 2), await leapedUntil(three.clock, () => treeOn(three.far(BOX2)), (tree) => tree.length === 2)]
    const launches = [three.home().program.launches().length, three.far(DEVBOX).program.launches().length, three.far(BOX2).program.launches().length]
    const unders = new Set([three.home().under, three.far(DEVBOX).under, three.far(BOX2).under]).size
    await three.stop()
    const [devboxOne, box2One] = started
    expect(atHome).toEqual([`${root} - local`, `${devboxOne} ${root} devbox`, `${box2One} ${root} box2`].sort())
    expect(onEach).toEqual([[`${root} - local`, `${devboxOne} ${root} devbox`].sort(), [`${root} - local`, `${box2One} ${root} box2`].sort()])
    expect([launches, unders, three.reports]).toEqual([[0, 1, 1], 3, []])
  })
})

const SECRET_TOOL = `import { defineToolkit, done } from "tend"

export default defineToolkit({
  id: "vault",
  name: "Vault",
  settings: [],
  secrets: [{ id: "vault.key", label: "Vault key" }],
  tools: { peek: { says: "Says whether the vault's key is given.", input: {}, onlyReads: true, call: async () => done("peeked", null) } },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})
`

const vaultCode = async (): Promise<string> => {
  const code = await scratch()
  await cp(ACCEPTANCE, code, { recursive: true })
  await writeFile(`${code}/toolkits/vault.ts`, SECRET_TOOL)
  const gardener = await readFile(`${code}/roles/gardener.ts`, "utf8")
  await writeFile(`${code}/roles/gardener.ts`, gardener.replace(`"pantry.take"]`, `"pantry.take", "vault.peek"]`))
  return code
}

const BUILT_THREE = (under: string): Build => realBuild(`${under}/builds`, SDK)

const stateText = async (daemon: Daemon): Promise<string> => {
  const files = await readdir(join(daemon.under, "state"), { recursive: true, withFileTypes: true })
  return (await Promise.all(files.filter((one) => one.isFile()).map((one) => readFile(join(one.parentPath, one.name), "utf8")))).join("\n")
}

describe("with three machines, a linked daemon learns where Home runs from the machine you sit at", () => {
  const homeOnBox2 = async (): Promise<Three> => linkedThreeOn(await vaultCode(), BUILT_THREE, BOX2)

  const safetyOf = async (daemon: Daemon, tendy: TendyId) => listedOf((await rpc(daemon, "tendies.settings", daemon.app, { tendy })).body).find(([id]) => id === "gate.safety")

  test("Home started on box2 from the dialing machine's socket: devbox then refuses a second Home on its own socket, naming box2, takes a Builder started there under Home, shows the tree and reads the Builder's settings up to the root; and again after each of the three daemons restarts", async () => {
    const three = await homeOnBox2()
    const root = await homeOf(three.home())
    const given = await rpc(three.far(BOX2), "settings.secret", three.far(BOX2).app, { id: "vault.key", value: "s3cret-on-box2" })
    await leapedUntil(three.clock, () => treeOn(three.far(DEVBOX)), (tree) => tree.some((line) => line.startsWith(`${root} `)))
    const started = await startedThere(three.far(DEVBOX), root, "devbox")
    const builder = startedBy(started)!
    const tree = [`${root} - box2`, `${builder} ${root} devbox`].sort()
    const seen: (readonly [string, string, readonly string[], unknown])[] = []
    const look = async (when: string): Promise<void> => {
      const devbox = three.far(DEVBOX)
      const shown = await leapedUntil(three.clock, () => treeOn(devbox), (now) => JSON.stringify(now) === JSON.stringify(tree))
      const second = await rpc(devbox, "tendies.startHome", devbox.app, { machine: "devbox" })
      seen.push([when, whyOfBody(second.body), shown, await safetyOf(devbox, builder)])
    }
    await look("at first")
    await three.restartHome()
    await look("after the dialing daemon restarts")
    await three.restartFar(BOX2)
    await look("after box2 restarts")
    await three.restartFar(DEVBOX)
    await look("after devbox restarts")
    await three.stop()
    const kept = [await stateText(three.home()), await stateText(three.far(DEVBOX))]
    expect([kindOfBody(given.body), kindOfBody(started)]).toEqual(["done", "done"])
    expect(seen).toEqual(["at first", "after the dialing daemon restarts", "after box2 restarts", "after devbox restarts"].map((when) => [when, ROOTED("box2"), tree, ["gate.safety", "yolo", false]]))
    expect(kept.map((text) => text.includes("s3cret"))).toEqual([false, false])
    expect(three.reports).toEqual([])
  })

  test("a second Home is refused on each linked machine's own socket, for itself and for the other, naming box2, and the dialing daemon sees one root", async () => {
    const three = await homeOnBox2()
    const root = await homeOf(three.home())
    await leapedUntil(three.clock, () => treeOn(three.far(DEVBOX)), (tree) => tree.some((line) => line.startsWith(`${root} `)))
    const asked: readonly (readonly [MachineId, string])[] = [[DEVBOX, "devbox"], [DEVBOX, "box2"], [BOX2, "box2"], [BOX2, "devbox"]]
    const answers = await Promise.all(asked.map(async ([on, machine]) => whyOfBody((await rpc(three.far(on), "tendies.startHome", three.far(on).app, { machine })).body)))
    const roots = (await linesOf(three.home())).filter((one) => one.parent === null).map((one) => [one.id, one.machine])
    await three.stop()
    expect(answers).toEqual(asked.map(() => ROOTED("box2")))
    expect(roots).toEqual([[root, "box2"]])
    expect(three.reports).toEqual([])
  })

  test("asked on devbox, which has no link to box2, a call about Home's board is refused naming both machines and saying to ask it on the machine you sit at; nothing waits for it", async () => {
    const three = await homeOnBox2()
    const root = await homeOf(three.home())
    const devbox = three.far(DEVBOX)
    await leapedUntil(three.clock, () => treeOn(devbox), (tree) => tree.some((line) => line.startsWith(`${root} `)))
    const proposed = await rpc(devbox, "boards.propose", devbox.app, { board: { kind: "home" }, edit: { kind: "remove", region: "asks" } })
    const locked = await rpc(devbox, "boards.lock", devbox.app, { board: { kind: "home" } })
    const { data } = await firstData(devbox)
    await three.stop()
    const words = (procedure: string) => `${procedure} is about ${root}, which runs on box2, and devbox has no link to box2: only the machine you sit at links every machine, so ask it there`
    expect([proposed.body, locked.body]).toEqual([{ error: { kind: "unknown", why: words("boards.propose") } }, { error: { kind: "unknown", why: words("boards.lock") } }])
    expect(data.waiting).toEqual([])
  })
})

const ONLY_HERE_PROGRAMS: Json = [(STAND_IN_PROGRAMS as readonly Json[])[0]!]

const ONLY_HERE_LADDERS: Json = [...asMaps({ name: "stand-in", rungs: [ownRung("stand-in")], onWarning: "stay", returnOnReset: true, onRefusal: null, serves: ["rest"] })]

const stillWaiting = async <T>(clock: LeapingClock, asked: readonly Promise<T>[]): Promise<readonly (T | "waiting")[]> => {
  const settled = asked.map(() => false)
  asked.forEach((one, at) => void one.then(() => { settled[at] = true }, () => { settled[at] = true }))
  await leapedFor(clock, LISTED_WAIT_MS - LEAP_MS)
  return Promise.all(asked.map((one, at) => (settled[at] ? one : "waiting")))
}

const startAsked = (daemon: Daemon, parent: TendyId, machine: string): Promise<Answer> => startedThere(daemon, parent, machine)

const UNREAD = (here: string, from: string): string => `${here} refused it: ${here} had not yet read what ${from} changed before this was sent, so nothing was done: send it again`

const programsOn = async (daemon: Daemon): Promise<Json> => listedOf((await rpc(daemon, "settings.list", daemon.app, {})).body).find(([id]) => id === "programs")?.[1] ?? null

describe("a call across the link is judged after the receiver has read what its sender had listed when it sent it", () => {
  const narrowed = async (): Promise<Severable> => {
    const pair = await linkedPair("yolo")
    await writtenAtHome(pair.home, "models.ladders", ONLY_HERE_LADDERS)
    await writtenAtHome(pair.home, "programs", ONLY_HERE_PROGRAMS)
    await leapedUntil(pair.clock, () => programsOn(pair.far()), (seen) => JSON.stringify(seen) === JSON.stringify(ONLY_HERE_PROGRAMS))
    return pair
  }

  const widened = async (pair: Severable): Promise<void> => {
    await writtenAtHome(pair.home, "programs", STAND_IN_PROGRAMS)
    await writtenAtHome(pair.home, "models.ladders", STAND_IN_LADDERS)
  }

  test("programs chosen at Home and a start on devbox that needs them, sent in the same moment with devbox's read of Home's listing held: the start waits, and is accepted once the listing is let through", async () => {
    const pair = await narrowed()
    const root = await homeOf(pair.home)
    const before = await startAsked(pair.home, root, "devbox")
    pair.holdListings()
    await widened(pair)
    const asked = startAsked(pair.home, root, "devbox")
    const [meanwhile] = await stillWaiting(pair.clock, [asked])
    pair.letListingsGo()
    const answer = await asked
    await pair.stop()
    expect([kindOfBody(before), meanwhile, kindOfBody(answer)]).toEqual(["refused invalid", "waiting", "done"])
  })

  test("with devbox's read held past ten seconds the start is refused in one sentence naming both machines and that nothing was done, and sent again once the listing is let through it is accepted", async () => {
    const pair = await narrowed()
    const root = await homeOf(pair.home)
    pair.holdListings()
    await widened(pair)
    const began = pair.clock.now()
    const refusedAnswer = await leaping(pair.clock, startAsked(pair.home, root, "devbox"))
    const waited = pair.clock.now() - began
    const launched = pair.far().program.launches().length
    pair.letListingsGo()
    const again = await startAsked(pair.home, root, "devbox")
    await pair.stop()
    expect([kindOfBody(refusedAnswer), whyOfBody(refusedAnswer), waited >= LISTED_WAIT_MS, launched]).toEqual(["refused machine", UNREAD("devbox", "the machine you sit at"), true, 0])
    expect(kindOfBody(again)).toBe("done")
  })

  test("a call kept on the waiting list that meets the bound when it is asked again settles as refused with those words, and stays listed so", async () => {
    const pair = await linkedPair("yolo")
    const root = await homeOf(pair.home)
    const far = await startOn(pair.home, root, "devbox", "yolo")
    await cutOff(pair)
    const kept = await rpc(pair.home, "tendies.say", pair.home.app, { tendy: far, words: "while the link was down", id: sayOf("while the link was down"), goes: "now", files: [] })
    pair.holdListings()
    await writtenAtHome(pair.home, "automations", "on")
    pair.mend()
    const settled = await leapedUntil(pair.clock, async () => (await firstData(pair.home)).data.waiting, (waiting) => waiting.some((one) => one.refused !== null))
    pair.letListingsGo()
    await pair.stop()
    expect(kept.status).toBe(202)
    expect(settled.map((one) => [one.procedure, one.refused?.why ?? null])).toEqual([["tendies.say", UNREAD("devbox", "the machine you sit at")]])
  })

  test("on three machines, a start from the dialing machine to each linked one waits for that machine's read and is accepted once it is let through", async () => {
    const three = await linkedThreeOn(ACCEPTANCE, () => imported, DIALING_HOME)
    const home = three.home()
    const root = await homeOf(home)
    await writtenAtHome(home, "models.ladders", ONLY_HERE_LADDERS)
    await writtenAtHome(home, "programs", ONLY_HERE_PROGRAMS)
    for (const machine of [DEVBOX, BOX2]) await leapedUntil(three.clock, () => programsOn(three.far(machine)), (seen) => JSON.stringify(seen) === JSON.stringify(ONLY_HERE_PROGRAMS))
    three.holdListings()
    await writtenAtHome(home, "programs", THREE_PROGRAMS)
    await writtenAtHome(home, "models.ladders", THREE_LADDERS)
    const asked = [startAsked(home, root, "devbox"), startAsked(home, root, "box2")]
    const meanwhile = await stillWaiting(three.clock, asked)
    three.letListingsGo()
    const answers = await Promise.all(asked)
    await three.stop()
    expect([meanwhile, answers.map((one) => kindOfBody(one))]).toEqual([["waiting", "waiting"], ["done", "done"]])
  })
})

const downloadsOn = (daemon: Daemon): Promise<readonly Download[]> => rpcAnswer(daemon, "downloads.list", daemon.app, {})

const pathOf = (download: Download): string => {
  if (download.kind !== "done") throw new Error(`the download has not landed: ${JSON.stringify(download)}`)
  return download.path
}

const whyOfError = (body: Json): string => (body as { readonly error: { readonly why: string } }).error.why

const lastToken = (daemon: Daemon): string => daemon.program.launches().at(-1)!.mcp.env[TOKEN_VARIABLE]!

const gaveFrom = async (daemon: Daemon, token: string, path: string, label: string): Promise<Answer> => await rpcAnswer(daemon, "tools.call", token, { call: "files.give", input: { path, label } })

describe("a file a Tendy gives the person, through the composed daemons", () => {
  test("a Tendy on a linked machine gives a file there, and it lands here in Downloads/Tend under its name, byte for byte", async () => {
    const pair = await linkedPair("yolo")
    const home = await homeOf(pair.home)
    const far = await startOn(pair.home, home, "devbox", "yolo")
    const work = await scratch()
    const sent = new Uint8Array(300_000).map((_, at) => at % 251)
    await writeFile(join(work, "sheet.bin"), sent)
    const given = await gaveFrom(pair.far(), lastToken(pair.far()), join(work, "sheet.bin"), "The numbers")
    const landed = await until(() => downloadsOn(pair.home), (seen) => seen.some((one) => one.kind === "done"))
    const named = await nameOn(pair.home, far)
    const bytes = new Uint8Array(await readFile(pathOf(landed[0]!)))
    const farHas = (await rpc(pair.far(), "downloads.list", pair.far().app, {})).body
    await pair.stop()
    expect(given.kind === "done" ? (given.done as Json) : given).toEqual({ id: expect.any(String), name: "sheet.bin", bytes: 300_000 } as never)
    expect(landed.map((one) => [one.kind, one.name, one.bytes, one.named, one.label, pathOf(one).endsWith(`/Downloads/Tend/${named}/sheet.bin`)])).toEqual([["done", "sheet.bin", 300_000, named, "The numbers", true]])
    expect(Buffer.from(bytes).equals(Buffer.from(sent))).toBe(true)
    expect(farHas).toEqual({ error: { kind: "invalid", why: "downloads run on the machine the person sits at, and this daemon is one it links" } })
  })

  test("a Tendy on this machine gives a file, it is copied here with no call, and a second give of the same name takes (2)", async () => {
    const daemon = await started("yolo")
    const tendy = await startBuilder(daemon)
    const token = lastToken(daemon)
    const work = await scratch()
    await writeFile(join(work, "notes.txt"), "first")
    await gaveFrom(daemon, token, join(work, "notes.txt"), "one")
    await writeFile(join(work, "notes.txt"), "second")
    await gaveFrom(daemon, token, join(work, "notes.txt"), "two")
    const landed = await until(() => downloadsOn(daemon), (seen) => seen.filter((one) => one.kind === "done").length === 2)
    const named = await nameOn(daemon, tendy)
    const read = await Promise.all(landed.map((one) => readFile(pathOf(one), "utf8")))
    await daemon.stop()
    expect(landed.map((one) => pathOf(one).slice(pathOf(one).indexOf("/Downloads/Tend/")))).toEqual([`/Downloads/Tend/${named}/notes.txt`, `/Downloads/Tend/${named}/notes (2).txt`])
    expect(read).toEqual(["first", "second"])
  })

  test("over its link a daemon lists and reads its gives only in Tend's hand: in the person's it is refused at the door, in a Tendy's by the handler", async () => {
    const under = await scratch()
    const credential = mintLinkCredential(realWorld())
    const daemon = await daemonOf(await composedAs(linkedAs(credential, () => {}), under, []), under)
    const life = new AbortController()
    const near = listingNear(socketPipe(installUnder(under).linkSocket), credential, life.signal)
    const asked = { machine: "devbox", after: -1, waitMs: 0 }
    const inTends = await near.request("g-1", { kind: "tend" }, "files.given", asked, null)
    const inPersons = await near.request("g-2", { kind: "person" }, "files.given", asked, null)
    const inTendys = await near.request("g-3", { kind: "tendy", tendy: TendyId.spelled("t-stranger") }, "files.given", asked, null)
    const readInTendys = await near.request("g-4", { kind: "tendy", tendy: TendyId.spelled("t-stranger") }, "files.read", { machine: "devbox", id: "g-1", offset: 0, length: 1 }, null)
    life.abort()
    await daemon.stop()
    const answerOf = (one: typeof inTends): Json => (one.kind === "answered" ? one.value : one.fault.reason)
    const refusedInTendys = { kind: "refused", error: "invalid", why: "the files a machine gives are read in Tend's hand alone, by the daemon on the machine the person sits at" }
    expect([answerOf(inTends), answerOf(inPersons), answerOf(inTendys), answerOf(readInTendys)]).toEqual([
      { kind: "read", answer: { revision: 0, files: [] } },
      "files.given is the runtime's to call, in a Tendy's hand or Tend's",
      refusedInTendys,
      refusedInTendys,
    ])
  })

  test("the person gives nothing, a Tendy reads no gives, and the app waits on no listing", async () => {
    const daemon = await started("yolo")
    await startBuilder(daemon)
    const token = lastToken(daemon)
    const work = await scratch()
    await writeFile(join(work, "notes.txt"), "kept")
    const byPerson = (await rpc(daemon, "tools.call", daemon.app, { call: "files.give", input: { path: join(work, "notes.txt") } })).body
    const listedByTendy = await rpc(daemon, "files.given", token, { machine: "local", after: -1, waitMs: 0 })
    const readByTendy = await rpc(daemon, "files.read", token, { machine: "local", id: "id-1", offset: 0, length: 1 })
    const listedByApp = await rpc(daemon, "files.given", daemon.app, { machine: "local", after: -1, waitMs: 0 })
    const downloadsByTendy = await rpc(daemon, "downloads.list", token, {})
    const landed = await downloadsOn(daemon)
    await daemon.stop()
    expect(byPerson).toEqual({ error: { kind: "unauthorized", why: "tools.call is the Tendy's to call, with its own credential" } } as never)
    expect([listedByTendy, listedByApp, readByTendy, downloadsByTendy].map((one) => [one.status, whyOfError(one.body)])).toEqual([
      [401, "files.given is the runtime's to call, in a Tendy's hand or Tend's"],
      [401, "files.given is the runtime's to call, in a Tendy's hand or Tend's"],
      [401, "files.read is the runtime's to call, in a Tendy's hand or Tend's"],
      [401, "downloads.list is the app's to call, with its own credential"],
    ])
    expect(landed).toEqual([])
  })
})

const NOTES_ORIGIN = "https://notes.example"

const RUN_QUERY: FakeTool = {
  name: "run_query",
  description: "Run a query over a dataset.",
  inputSchema: { type: "object", properties: { dataset: { type: "string" } }, required: ["dataset"] },
  answer: (args) => ({ content: [{ type: "text", text: `rows of ${String(args.dataset)}` }], isError: false }),
}

const LIST_BOARDS: FakeTool = {
  name: "list_boards",
  description: "List the team's boards.",
  inputSchema: { type: "object", properties: {}, required: [] },
  answer: () => ({ content: [{ type: "text", text: "no boards" }], isError: false }),
}

const roleOf = (id: string, tools: readonly string[]): string => POSTER.replace('id: "poster"', `id: "${id}"`).replace('tools: ["post.send", "post.colour"]', `tools: ${JSON.stringify(tools)}`)

const PROXY_GATEKEEPER = `import { defineToolkit, done, type Gated, type GatedCall, type Ruling, type Tend } from "tend"

type Called = Extract<Gated, { readonly kind: "tool" }>

const mcpProxyCall = async (_tend: Tend, call: GatedCall): Promise<Called | null> => (call.gated.kind === "tool" && call.gated.call === "mcp_proxy.call" ? call.gated : null)

const judge = async (_tend: Tend, call: GatedCall, gated: Called): Promise<Ruling> => {
  const who = call.caller.kind === "tendy" ? call.caller.who.tendy : call.caller.kind
  const input = gated.input
  const target = typeof input === "object" && input !== null && !Array.isArray(input) ? String(input.target) : "nothing"
  return { kind: "refuse", reason: \`the gatekeeper keeps \${who} from \${target}\` }
}

export default defineToolkit({
  id: "gatekeeper",
  name: "Gatekeeper",
  settings: [],
  secrets: [],
  tools: { lets: { says: "What the gatekeeper lets in.", input: {}, onlyReads: true, call: async () => done("lets", "no MCP call") } },
  listens: [],
  publishes: {},
  base: false,
  supervises: { covers: "owner", supervisors: [{ id: "mcpProxy-calls", when: mcpProxyCall, then: judge }], helpers: [] },
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})
`

const keptSecrets = () => {
  const kept = new Map<string, string>()
  const store: SecretStore = {
    read: async (id) => kept.get(id) ?? null,
    keep: async (id, value) => {
      kept.set(id, value)
    },
    remove: async (id) => {
      kept.delete(id)
    },
  }
  return { kept, store }
}

const servedBy = (remote: FakeOAuthMcpServer, real: World["http"]): World["http"] => ({
  send: async (request, signal) => {
    if (!request.url.startsWith(NOTES_ORIGIN)) return real.send(request, signal)
    const response = await remote.serve(new Request(request.url, { method: request.method, headers: request.headers.map(([name, value]): [string, string] => [name, value]), body: request.method === "GET" ? null : new Uint8Array(request.body) }))
    return { kind: "response", status: response.status, headers: [...response.headers.entries()], body: new Uint8Array(await response.arrayBuffer()) }
  },
})

type Proxying = Daemon & { readonly remote: FakeOAuthMcpServer; readonly kept: Map<string, string>; readonly reports: readonly string[] }

const proxyingDaemon = async (safety: Safety, clients: FakeClients): Promise<Proxying> => {
  const code = await scratch()
  await cp(ACCEPTANCE, code, { recursive: true })
  await writeFile(`${code}/roles/prober.ts`, roleOf("prober", []))
  if (safety === "reviewing") {
    await rm(`${code}/toolkits/safety-review.ts`)
    await rm(`${code}/roles/safety-reviewer.ts`)
    await writeFile(`${code}/toolkits/gatekeeper.ts`, PROXY_GATEKEEPER)
  }
  const remote = fakeOAuthMcpServer({ origin: NOTES_ORIGIN, tools: [RUN_QUERY, LIST_BOARDS], paging: { kind: "one page" }, clients })
  const secrets = keptSecrets()
  const reports: string[] = []
  const under = await scratch()
  const real = helperStandIn(realWorld())
  const world: World = { ...real, http: servedBy(remote, real.http) }
  const runtime = createDaemonRuntime()
  const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world)
  const composed = running(await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: realBuild(`${under}/builds`, SDK), report: (what) => reports.push(what), repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code, home: await scratch(), models: NO_MODEL_SETTINGS, secrets: secrets.store, sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics }))
  const app = new TextDecoder().decode(await world.files.read(composed.credential))
  const daemon: Proxying = { under, socket: composed.socket, app, program, remote, kept: secrets.kept, reports, stop: () => runtime.dispose() }
  await programmed(daemon)
  await chosen(daemon, await homeOf(daemon), safety)
  return daemon
}

const NOTES_SERVER = (pinned: readonly string[]): Json => ({ name: "notes", url: `${NOTES_ORIGIN}/mcp`, pinned: [...pinned], signIn: { kind: "registers" } })

const serversWritten = async (daemon: Proxying, value: Json): Promise<Json> => (await rpc(daemon, "settings.writeHere", daemon.app, { id: "mcpProxy.servers", path: [], value })).body

const mcpProxyRows = async (daemon: Proxying): Promise<Json> => (await rpc(daemon, "mcpProxy.list", daemon.app, { machine: "local" })).body

const signedIn = async (daemon: Proxying): Promise<Json> => {
  const begun = (await rpc(daemon, "mcpProxy.signIn.begin", daemon.app, { machine: "local", server: "notes" })).body as { key: string; url: string }
  return (await rpc(daemon, "mcpProxy.signIn.complete", daemon.app, { machine: "local", key: begun.key, landing: daemon.remote.approve(begun.url) })).body
}

const mcpTools = async (daemon: Daemon, token: string): Promise<readonly string[]> =>
  ((await send(daemon, "POST", "/v1/mcp", token, { jsonrpc: "2.0", id: 1, method: "tools/list" })).body as { result: { tools: { name: string }[] } }).result.tools.map((tool) => tool.name)

const SIGNED_OUT = 'The MCP server "notes" is signed out on local: sign in under MCP servers in local\'s settings.'

const REGISTERED: FakeClients = { kind: "registered" }

const CHAT_SECRET = "test-secret-not-real"

const CHAT_CALLBACK = "http://127.0.0.1:7911/chat/landed"

const GIVEN: FakeClients = { kind: "given", clientId: "chat-client-1", secret: CHAT_SECRET, callback: CHAT_CALLBACK }

const CHAT_SERVER = (callback: string): Json => ({ name: "chat", url: `${NOTES_ORIGIN}/mcp`, pinned: [], signIn: { kind: "brought", clientId: "chat-client-1", callback } })

const chatSignIn = async (daemon: Daemon, remote: FakeOAuthMcpServer, machine: string): Promise<Json> => {
  const begun = (await rpc(daemon, "mcpProxy.signIn.begin", daemon.app, { machine, server: "chat" })).body as { key: string; url: string }
  return (await rpc(daemon, "mcpProxy.signIn.complete", daemon.app, { machine, key: begun.key, landing: remote.approve(begun.url) })).body
}

const secretOfRows = (body: Json): readonly string[] => (body as readonly { readonly secret: { readonly kind: string } }[]).map((row) => row.secret.kind)

describe("MCP servers through the composed daemon", () => {
  test("mcpProxy.servers is this machine's: Tend's own names, a tool's name, a bad name and a non-http address are refused, and a good server saved as before sign-ins were asked is kept as one that registers itself and listed signed out", async () => {
    const daemon = await proxyingDaemon("yolo", REGISTERED)
    const tend = await serversWritten(daemon, [{ name: "tend", url: `${NOTES_ORIGIN}/mcp`, pinned: [] }])
    const tool = await serversWritten(daemon, [{ name: "shelf", url: `${NOTES_ORIGIN}/mcp`, pinned: [] }])
    const bad = await serversWritten(daemon, [{ name: "two words", url: `${NOTES_ORIGIN}/mcp`, pinned: [] }])
    const ftp = await serversWritten(daemon, [{ name: "notes", url: "ftp://notes.example/mcp", pinned: [] }])
    const good = await serversWritten(daemon, [{ name: "notes", url: `${NOTES_ORIGIN}/mcp`, pinned: [] }])
    const here = listedOf((await rpc(daemon, "settings.listHere", daemon.app, {})).body).find(([id]) => id === "mcpProxy.servers")
    const rows = await mcpProxyRows(daemon)
    await daemon.stop()
    const why = refusedWhy
    expect([why(tend), why(tool), why(bad), why(ftp)]).toEqual([
      'MCP servers cannot take that value: an MCP server cannot be named "tend": Tend keeps that name for its own tools.',
      'MCP servers cannot take that value: an MCP server cannot be named "shelf": a toolkit of Tend\'s is called that.',
      `MCP servers cannot take that value: an MCP server's name is letters, digits, - and _, at most 64 characters, and "two words" is not.`,
      "MCP servers cannot take that value: the address of notes must be an http(s) address.",
    ])
    expect([good, here, rows]).toEqual([{ kind: "done", done: { written: "mcpProxy.servers" } }, ["mcpProxy.servers", [NOTES_SERVER([])], true], [{ name: "notes", url: `${NOTES_ORIGIN}/mcp`, pinned: [], signIn: { kind: "registers" }, signedIn: false, secret: { kind: "unasked" } }]])
  })

  test("the tools a server lists are read for the settings page by the names it gives them: signed out it says so, signed in it lists them, and a Tendy's own credential is refused it", async () => {
    const daemon = await proxyingDaemon("yolo", REGISTERED)
    await serversWritten(daemon, [NOTES_SERVER([])])
    const asked = { machine: "local", server: "notes" }
    const signedOut = await rpc(daemon, "mcpProxy.tools", daemon.app, asked)
    await signedIn(daemon)
    const listed = (await rpc(daemon, "mcpProxy.tools", daemon.app, asked)).body
    const nameless = await rpc(daemon, "mcpProxy.tools", daemon.app, { machine: "local", server: "attic" })
    await startUnder(daemon, "prober", await homeOf(daemon))
    const byTendy = await rpc(daemon, "mcpProxy.tools", tendyToken(daemon, 0), asked)
    await daemon.stop()
    const why = (answer: { readonly body: unknown }): string => (answer.body as { readonly error: { readonly why: string } }).error.why
    expect([signedOut.status, why(signedOut)]).toEqual([400, SIGNED_OUT])
    expect(listed).toEqual([
      { name: RUN_QUERY.name, description: RUN_QUERY.description },
      { name: LIST_BOARDS.name, description: LIST_BOARDS.description },
    ])
    expect(why(nameless)).toBe('No MCP server is named "attic" on local: add it under MCP servers in local\'s settings.')
    expect([byTendy.status, why(byTendy)]).toEqual([401, "mcpProxy.tools is the app's to call, with its own credential"])
  })

  test("removing a server forgets its sign-in, so adding it again starts signed out", async () => {
    const daemon = await proxyingDaemon("yolo", REGISTERED)
    await serversWritten(daemon, [NOTES_SERVER([])])
    const signed = await signedIn(daemon)
    const keptBefore = [...daemon.kept.keys()]
    await serversWritten(daemon, [])
    const keptAfter = [...daemon.kept.keys()]
    await serversWritten(daemon, [NOTES_SERVER([])])
    const rows = await mcpProxyRows(daemon)
    await daemon.stop()
    expect([signed, keptBefore, keptAfter, rows]).toEqual([{ kind: "done", done: { signedIn: "notes" } }, ["mcpProxy:local:notes"], [], [{ name: "notes", url: `${NOTES_ORIGIN}/mcp`, pinned: [], signIn: { kind: "registers" }, signedIn: false, secret: { kind: "unasked" } }]])
  })

  test("a Tendy whose role picks nothing lists the MCP proxy's search, describe and call and the pinned tools, finds the rest by search, and its calls reach the server once signed in, handed on unchanged", async () => {
    const daemon = await proxyingDaemon("yolo", REGISTERED)
    await serversWritten(daemon, [NOTES_SERVER(["list_boards"])])
    await startUnder(daemon, "prober", await homeOf(daemon))
    const token = tendyToken(daemon, 0)
    const signedOut = (await rpc(daemon, "tools.call", token, { call: "mcp_proxy.call", input: { target: "notes.run_query", arguments: '{"dataset":"prod"}' } })).body
    await signedIn(daemon)
    const listed = await mcpTools(daemon, token)
    const searched = (await rpc(daemon, "tools.call", token, { call: "mcp_proxy.search", input: { query: "query" } })).body
    const described = (await rpc(daemon, "tools.call", token, { call: "mcp_proxy.describe", input: { name: "notes.run_query" } })).body
    const called = (await rpc(daemon, "tools.call", token, { call: "mcp_proxy.call", input: { target: "notes.run_query", arguments: '{"dataset":"prod"}' } })).body
    const unread = (await rpc(daemon, "tools.call", token, { call: "mcp_proxy.call", input: { target: "notes.run_query", arguments: "{dataset" } })).body
    const pinned = (await send(daemon, "POST", "/v1/mcp", token, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "notes_list_boards", arguments: {} } })).body
    await daemon.stop()
    expect(signedOut).toEqual({ kind: "refused", refusal: { kind: { kind: "unreachable" }, why: SIGNED_OUT } })
    expect(listed).toEqual(["mcp_proxy_search", "mcp_proxy_describe", "mcp_proxy_call", "notes_list_boards"])
    expect([searched, described, called]).toEqual([
      { kind: "done", done: { found: { tools: [{ name: "notes.run_query", description: RUN_QUERY.description }], unavailable: [] } } },
      { kind: "done", done: { tool: { name: "notes.run_query", description: RUN_QUERY.description, input: RUN_QUERY.inputSchema } } },
      { kind: "done", done: { mcpProxyResult: { content: [{ type: "text", text: "rows of prod" }], isError: false } } },
    ])
    expect(refusedWhy(unread).startsWith("the arguments of notes.run_query are a JSON object written out as text, and these do not read:")).toBe(true)
    expect((pinned as { result: Json }).result).toEqual({ content: [{ type: "text", text: "no boards" }], isError: false })
  })

  test("a Builder, whose role names none of it, holds the MCP proxy as every role does: its tools end with search, describe, call and the pinned tools, and its search runs", async () => {
    const daemon = await proxyingDaemon("yolo", REGISTERED)
    await serversWritten(daemon, [NOTES_SERVER(["list_boards"])])
    await signedIn(daemon)
    await startUnder(daemon, "builder", await homeOf(daemon))
    const builder = tendyToken(daemon, 0)
    const listed = await mcpTools(daemon, builder)
    const searched = (await rpc(daemon, "tools.call", builder, { call: "mcp_proxy.search", input: { query: "query" } })).body
    await daemon.stop()
    expect(listed.slice(-4)).toEqual(["mcp_proxy_search", "mcp_proxy_describe", "mcp_proxy_call", "notes_list_boards"])
    expect(searched).toEqual({ kind: "done", done: { found: { tools: [{ name: "notes.run_query", description: RUN_QUERY.description }], unavailable: [] } } })
  })

  test("a gated Tendy's MCP call goes through the gate with the Tendy and the tool named, and a refusal stops it before the server", async () => {
    const daemon = await proxyingDaemon("reviewing", REGISTERED)
    await serversWritten(daemon, [NOTES_SERVER([])])
    await signedIn(daemon)
    const prober = await startUnder(daemon, "prober", await homeOf(daemon))
    const token = tendyToken(daemon, 0)
    const searched = await rpcAnswer(daemon, "tools.call", token, { call: "mcp_proxy.search", input: { query: "query" } })
    const called = (await rpc(daemon, "tools.call", token, { call: "mcp_proxy.call", input: { target: "notes.run_query", arguments: '{"dataset":"prod"}' } })).body
    await daemon.stop()
    expect([searched.kind, refusedWhy(called).includes(`the gatekeeper keeps ${prober} from notes.run_query`), daemon.remote.counts.calls]).toEqual(["done", true, 0])
  })

  test("the token never reaches this machine's settings, the rows, a Tendy's tools, an answer, a report or a file under the daemon's folder", async () => {
    const daemon = await proxyingDaemon("yolo", REGISTERED)
    await serversWritten(daemon, [NOTES_SERVER(["list_boards"])])
    await signedIn(daemon)
    await startUnder(daemon, "prober", await homeOf(daemon))
    const token = tendyToken(daemon, 0)
    const seen = [
      (await rpc(daemon, "settings.listHere", daemon.app, {})).body,
      await mcpProxyRows(daemon),
      (await send(daemon, "POST", "/v1/mcp", token, { jsonrpc: "2.0", id: 1, method: "tools/list" })).body,
      (await rpc(daemon, "tools.call", token, { call: "mcp_proxy.call", input: { target: "notes.run_query", arguments: '{"dataset":"prod"}' } })).body,
      (await rpc(daemon, "tools.call", token, { call: "mcp_proxy.search", input: { query: "" } })).body,
    ].map((body) => JSON.stringify(body))
    await daemon.stop()
    const held = JSON.parse(daemon.kept.get("mcpProxy:local:notes")!) as { tokens: { access_token: string; refresh_token: string } }
    const secrets = [held.tokens.access_token, held.tokens.refresh_token]
    const written = await filesUnder(daemon.under)
    expect(daemon.remote.seenAuthorizations()).toContain(`Bearer ${held.tokens.access_token}`)
    expect(secrets.flatMap((secret) => [...seen, ...daemon.reports, ...written].filter((one) => one.includes(secret)))).toEqual([])
  })

  test("signing in and out is the person's alone, answered by the machine named, and a call after sign-out is refused", async () => {
    const daemon = await proxyingDaemon("yolo", REGISTERED)
    await serversWritten(daemon, [NOTES_SERVER([])])
    await startUnder(daemon, "prober", await homeOf(daemon))
    const token = tendyToken(daemon, 0)
    const asTendy = await rpc(daemon, "mcpProxy.signIn.begin", token, { machine: "local", server: "notes" })
    const elsewhere = (await rpc(daemon, "mcpProxy.signIn.begin", daemon.app, { machine: "nowhere", server: "notes" })).status
    await signedIn(daemon)
    const before = await rpcAnswer(daemon, "tools.call", token, { call: "mcp_proxy.call", input: { target: "notes.run_query", arguments: '{"dataset":"prod"}' } })
    const outAsTendy = (await rpc(daemon, "mcpProxy.signOut", token, { machine: "local", server: "notes" })).status
    const out = (await rpc(daemon, "mcpProxy.signOut", daemon.app, { machine: "local", server: "notes" })).body
    const after = (await rpc(daemon, "tools.call", token, { call: "mcp_proxy.call", input: { target: "notes.run_query", arguments: '{"dataset":"prod"}' } })).body
    await daemon.stop()
    expect([asTendy.status, elsewhere === 200, before.kind, outAsTendy, out, [...daemon.kept.keys()]]).toEqual([401, false, "done", 401, { kind: "done", done: { signedOut: "notes" } }, []])
    expect(after).toEqual({ kind: "refused", refusal: { kind: { kind: "unreachable" }, why: SIGNED_OUT } })
  })
})

describe("a client an MCP server brings, through the composed daemon", () => {
  test("its secret is kept by the person alone: a Tendy is refused the keeping in words, and the secret is in no answer, listing, report, diagnostics or file the daemon writes, nor in a refused sign-in's words", async () => {
    const daemon = await proxyingDaemon("yolo", GIVEN)
    await serversWritten(daemon, [CHAT_SERVER(CHAT_CALLBACK)])
    await startUnder(daemon, "prober", await homeOf(daemon))
    const token = tendyToken(daemon, 0)
    const before = secretOfRows(await mcpProxyRows(daemon))
    const asTendy = await rpc(daemon, "mcpProxy.client.keep", token, { machine: "local", server: "chat", secret: CHAT_SECRET })
    const wrong = (await rpc(daemon, "mcpProxy.client.keep", daemon.app, { machine: "local", server: "chat", secret: `${CHAT_SECRET}-wrong` })).body
    const refusedSignIn = await chatSignIn(daemon, daemon.remote, "local")
    const kept = (await rpc(daemon, "mcpProxy.client.keep", daemon.app, { machine: "local", server: "chat", secret: CHAT_SECRET })).body
    const signed = await chatSignIn(daemon, daemon.remote, "local")
    const seen = [
      asTendy.body,
      wrong,
      refusedSignIn,
      kept,
      signed,
      (await rpc(daemon, "settings.listHere", daemon.app, {})).body,
      await mcpProxyRows(daemon),
      (await rpc(daemon, "daemon.report", daemon.app, { machine: "local" })).body,
      (await send(daemon, "POST", "/v1/mcp", token, { jsonrpc: "2.0", id: 1, method: "tools/list" })).body,
      (await rpc(daemon, "tools.call", token, { call: "mcp_proxy.search", input: { query: "" } })).body,
      (await rpc(daemon, "tools.call", token, { call: "mcp_proxy.describe", input: { name: "chat.run_query" } })).body,
      (await rpc(daemon, "tools.call", token, { call: "mcp_proxy.call", input: { target: "chat.run_query", arguments: '{"dataset":"prod"}' } })).body,
    ]
    const after = secretOfRows(await mcpProxyRows(daemon))
    await daemon.stop()
    const written = await filesUnder(daemon.under)
    expect([before, after]).toEqual([["missing"], ["kept"]])
    expect([asTendy.status, (asTendy.body as { readonly error: { readonly why: string } }).error.why]).toEqual([401, "mcpProxy.client.keep is the app's to call, with its own credential"])
    expect([wrong, kept, signed]).toEqual([{ kind: "done", done: { kept: "chat" } }, { kind: "done", done: { kept: "chat" } }, { kind: "done", done: { signedIn: "chat" } }])
    expect(refusedWhy(refusedSignIn)).toBe('The MCP server "chat" refused the sign-in (The chat server does not know that client and secret.): press Sign in again.')
    expect((seen.at(-1) as { kind: string }).kind).toBe("done")
    expect([...seen.map((body) => JSON.stringify(body)), ...daemon.reports, ...written].filter((one) => one.includes(CHAT_SECRET))).toEqual([])
    expect([...daemon.kept.keys()].sort()).toEqual(["mcpProxy:local:chat", "mcpProxy:local:chat:client"])
  })

  test("changing the client's callback signs the server out; changing its address or its client id forgets the secret too; removing the server forgets its secret and its sign-in", async () => {
    const daemon = await proxyingDaemon("yolo", GIVEN)
    const keep = () => rpc(daemon, "mcpProxy.client.keep", daemon.app, { machine: "local", server: "chat", secret: CHAT_SECRET })
    await serversWritten(daemon, [CHAT_SERVER(CHAT_CALLBACK)])
    await keep()
    await chatSignIn(daemon, daemon.remote, "local")
    const signedIn = await mcpProxyRows(daemon)
    await serversWritten(daemon, [CHAT_SERVER("http://127.0.0.1:7912/chat/landed")])
    const moved = await mcpProxyRows(daemon)
    await serversWritten(daemon, [{ ...(CHAT_SERVER(CHAT_CALLBACK) as Record<string, Json>), url: "https://elsewhere.example/mcp" }])
    const readdressed = await mcpProxyRows(daemon)
    const keptReaddressed = [...daemon.kept.keys()]
    await serversWritten(daemon, [CHAT_SERVER(CHAT_CALLBACK)])
    await keep()
    await serversWritten(daemon, [{ ...(CHAT_SERVER(CHAT_CALLBACK) as Record<string, Json>), signIn: { kind: "brought", clientId: "chat-client-2", callback: CHAT_CALLBACK } }])
    const reclient = await mcpProxyRows(daemon)
    await serversWritten(daemon, [])
    const kept = [...daemon.kept.keys()]
    await daemon.stop()
    const signedOf = (body: Json): readonly [boolean, string][] => (body as readonly { readonly signedIn: boolean; readonly secret: { readonly kind: string } }[]).map((row) => [row.signedIn, row.secret.kind])
    expect([signedOf(signedIn), signedOf(moved), signedOf(readdressed), keptReaddressed, signedOf(reclient), kept]).toEqual([[[true, "kept"]], [[false, "kept"]], [[false, "missing"]], [], [[false, "missing"]], []])
  })
})

const kindOf = (machine: ThisMachine): string => (machine.kind === "linked" ? "devbox" : "home")

const accountsPair = async (clients: FakeClients): Promise<{ readonly pair: Severable; readonly kept: ReadonlyMap<string, Map<string, string>>; readonly remote: FakeOAuthMcpServer; readonly people: string }> => {
  const people = await scratch()
  const remote = fakeOAuthMcpServer({ origin: NOTES_ORIGIN, tools: [RUN_QUERY], paging: { kind: "one page" }, clients })
  const kept = new Map<string, Map<string, string>>()
  shaping.world = (world, machine) => {
    const person = `${people}/${kindOf(machine)}`
    const vars = { ...world.env.vars(), HOME: person, CLAUDE_CONFIG_DIR: `${person}/.claude` }
    return { ...world, env: { vars: () => vars, var: (name: string) => vars[name as keyof typeof vars] ?? null }, http: servedBy(remote, world.http) }
  }
  shaping.secrets = (machine) => {
    const secrets = keptSecrets()
    kept.set(kindOf(machine), secrets.kept)
    return secrets.store
  }
  try {
    return { pair: await linkedPair("yolo"), kept, remote, people }
  } finally {
    shaping.world = (world) => world
    shaping.secrets = () => fakeSecretStore()
  }
}

const accountsOn = async (daemon: Daemon, machine: string): Promise<Json> => (await rpc(daemon, "accounts.list", daemon.app, { machine })).body

describe("a machine's accounts and its own settings are answered by that machine, through the daemon the page talks to", () => {
  test("an account added on devbox through Home is kept on devbox with its home made there, listed through either daemon, scheduled and removed there, and Home's own machine never shows it", async () => {
    const { pair, people } = await accountsPair(REGISTERED)
    await mkdir(`${people}/devbox/.claude`, { recursive: true })
    await writeFile(`${people}/devbox/.claude/settings.json`, "{}")
    const added = (await rpc(pair.home, "accounts.add", pair.home.app, { machine: "devbox", program: "stand-in-devbox", name: "work" })).body
    const home = `${pair.far().under}/homes/stand-in-devbox/work`
    const linked = await readlink(`${home}/settings.json`)
    await writeFile(`${home}/.credentials.json`, "{}")
    const throughHome = await accountsOn(pair.home, "devbox")
    const throughDevbox = await accountsOn(pair.far(), "devbox")
    const onHome = await accountsOn(pair.home, "local")
    const misnamed = (await rpc(pair.home, "accounts.add", pair.home.app, { machine: "devbox", program: "stand-in-devbox", name: "../away" })).body
    const removed = (await rpc(pair.home, "accounts.remove", pair.home.app, { machine: "devbox", program: "stand-in-devbox", name: "work" })).body
    const gone = await stat(home).then(() => "there", () => "gone")
    await pair.stop()
    expect([added, linked]).toEqual([{ kind: "done", done: { added: "work", program: "stand-in-devbox" } }, `${people}/devbox/.claude/settings.json`])
    expect(throughHome).toEqual([{ program: "stand-in-devbox", shown: "Claude Code", adapter: "claude-code", takes: "home", underWay: [], signsIn: "here", accounts: [{ kind: "own", spent: null }, { kind: "home", name: "work", home, state: "signedIn", spent: null }] }])
    expect(throughDevbox).toEqual(throughHome)
    expect(onHome).toEqual([{ program: "stand-in", shown: "Claude Code", adapter: "claude-code", takes: "home", underWay: [], signsIn: "here", accounts: [{ kind: "own", spent: null }] }])
    expect([whyOfBody(misnamed), removed, gone]).toEqual(['The account name "../away" must be letters, digits, hyphens or underscores.', { kind: "done", done: { removed: "work", program: "stand-in-devbox" } }, "gone"])
  })

  test("devbox's own settings are read and written through Home; with the link down, its accounts and settings are refused in words and nothing is kept", async () => {
    const { pair } = await accountsPair(REGISTERED)
    const written = (await rpc(pair.home, "settings.writeOn", pair.home.app, { machine: "devbox", id: "mcpProxy.servers", path: [], value: [NOTES_SERVER([])] })).body
    const onDevbox = listedOf((await rpc(pair.far(), "settings.listHere", pair.far().app, {})).body).find(([id]) => id === "mcpProxy.servers")
    const throughHome = listedOf((await rpc(pair.home, "settings.listOn", pair.home.app, { machine: "devbox" })).body).find(([id]) => id === "mcpProxy.servers")
    const onHome = listedOf((await rpc(pair.home, "settings.listHere", pair.home.app, {})).body).find(([id]) => id === "mcpProxy.servers")
    await cutOff(pair)
    const away = await rpc(pair.home, "accounts.list", pair.home.app, { machine: "devbox" })
    const addAway = await rpc(pair.home, "accounts.add", pair.home.app, { machine: "devbox", program: "stand-in-devbox", name: "work" })
    const settingsAway = await rpc(pair.home, "settings.listOn", pair.home.app, { machine: "devbox" })
    pair.mend()
    const listed = await leapedUntil(pair.clock, () => accountsOn(pair.home, "devbox"), (body) => Array.isArray(body))
    await pair.stop()
    expect([written, onDevbox, throughHome, onHome]).toEqual([{ kind: "done", done: { written: "mcpProxy.servers" } }, ["mcpProxy.servers", [NOTES_SERVER([])], true], ["mcpProxy.servers", [NOTES_SERVER([])], true], ["mcpProxy.servers", [], false]])
    const words = (body: Json): string => JSON.stringify(body)
    expect([words(away.body), whyOfBody(addAway.body), words(settingsAway.body)]).toEqual([
      expect.stringContaining("the link to devbox is down, so it got no answer"),
      "the link to devbox is down, so it got no answer",
      expect.stringContaining("the link to devbox is down, so it got no answer"),
    ])
    expect(listed).toEqual([{ program: "stand-in-devbox", shown: "Claude Code", adapter: "claude-code", takes: "home", underWay: [], signsIn: "here", accounts: [{ kind: "own", spent: null }] }])
  })

  test("an MCP server's sign-in begun in devbox's section through Home is kept on devbox, and not on the machine you sit at", async () => {
    const { pair, kept, remote } = await accountsPair(REGISTERED)
    await rpc(pair.home, "settings.writeOn", pair.home.app, { machine: "devbox", id: "mcpProxy.servers", path: [], value: [NOTES_SERVER([])] })
    const begun = (await rpc(pair.home, "mcpProxy.signIn.begin", pair.home.app, { machine: "devbox", server: "notes" })).body as { key: string; url: string }
    const done = (await rpc(pair.home, "mcpProxy.signIn.complete", pair.home.app, { machine: "devbox", key: begun.key, landing: remote.approve(begun.url) })).body
    const rows = [await rpc(pair.home, "mcpProxy.list", pair.home.app, { machine: "devbox" }), await rpc(pair.home, "mcpProxy.list", pair.home.app, { machine: "local" })].map((one) => one.body)
    await pair.stop()
    expect(done).toEqual({ kind: "done", done: { signedIn: "notes" } })
    expect([[...(kept.get("devbox")?.keys() ?? [])], [...(kept.get("home")?.keys() ?? [])]]).toEqual([["mcpProxy:devbox:notes"], []])
    expect(rows).toEqual([[{ name: "notes", url: `${NOTES_ORIGIN}/mcp`, pinned: [], signIn: { kind: "registers" }, signedIn: true, secret: { kind: "unasked" } }], []])
  })

  test("from the window at Home, devbox's server is added with a client it brings, its secret kept on devbox alone, and signed in by the pasted landing; a Tendy on devbox calls its tool, and a Tendy on Home does not see it", async () => {
    const { pair, kept, remote } = await accountsPair(GIVEN)
    const added = (await rpc(pair.home, "settings.writeOn", pair.home.app, { machine: "devbox", id: "mcpProxy.servers", path: [], value: [CHAT_SERVER(CHAT_CALLBACK)] })).body
    const keptSecret = (await rpc(pair.home, "mcpProxy.client.keep", pair.home.app, { machine: "devbox", server: "chat", secret: CHAT_SECRET })).body
    const signed = await chatSignIn(pair.home, remote, "devbox")
    const { home, token } = await farBuilder(pair, "yolo")
    await startUnder(pair.home, "builder", home)
    const homeToken = tendyToken(pair.home, 0)
    const onDevbox = (await rpc(pair.far(), "tools.call", token, { call: "mcp_proxy.call", input: { target: "chat.run_query", arguments: '{"dataset":"prod"}' } })).body
    const onHome = (await rpc(pair.home, "tools.call", homeToken, { call: "mcp_proxy.search", input: { query: "" } })).body
    const rows = (await rpc(pair.home, "mcpProxy.list", pair.home.app, { machine: "devbox" })).body
    await pair.stop()
    const homeFiles = await filesUnder(pair.home.under)
    expect([added, keptSecret, signed]).toEqual([{ kind: "done", done: { written: "mcpProxy.servers" } }, { kind: "done", done: { kept: "chat" } }, { kind: "done", done: { signedIn: "chat" } }])
    expect(onDevbox).toEqual({ kind: "done", done: { mcpProxyResult: { content: [{ type: "text", text: "rows of prod" }], isError: false } } })
    expect(onHome).toEqual({ kind: "done", done: { found: { tools: [], unavailable: [] } } })
    expect(secretOfRows(rows)).toEqual(["kept"])
    expect([[...(kept.get("devbox")?.keys() ?? [])].sort(), [...(kept.get("home")?.keys() ?? [])]]).toEqual([["mcpProxy:devbox:chat", "mcpProxy:devbox:chat:client"], []])
    expect([kept.get("devbox")?.get("mcpProxy:devbox:chat:client")?.includes(CHAT_SECRET), homeFiles.filter((one) => one.includes(CHAT_SECRET)), remote.counts.registrations]).toEqual([true, [], 0])
  })
})

const SIGN_IN_PAGE = "https://sign-in.example.test/oauth/authorize?code=true&state=abc"

const signingIn = (then: string): string => `#!/bin/sh
[ "$1 $2" = "auth login" ] || { echo "unexpected: $*"; exit 64; }
printf 'Opening browser to sign in\\n\\033[1mBrowser did not open? Use the url below to sign in:\\033[0m\\n${SIGN_IN_PAGE}\\n\\nPaste code here if prompted > '
${then}
`

const TAKES_GOOD_CODE = signingIn(`IFS= read -r code
if [ "$code" = "good-code" ]; then echo '{}' > "$CLAUDE_CONFIG_DIR/.credentials.json"; echo "Login successful."; exit 0; fi
echo "OAuth error: Invalid code $code for ${SIGN_IN_PAGE}"
exec sleep 30`)

const SILENT_AFTER_CODE = signingIn(`IFS= read -r code
exec sleep 30`)

const GONE_AFTER_CODE = signingIn(`IFS= read -r code
kill -9 $$`)

const PID_THEN_CODE = signingIn(`echo $$ > "$CLAUDE_CONFIG_DIR/sign-in.pid"
IFS= read -r code
exec sleep 30`)

const PAGE_IN_TWO_WRITES = `#!/bin/sh
printf 'Browser did not open? Use the url below to sign in:\\n'
printf 'https://sign-in.example.test/oauth/auth'
sleep 0.3
printf 'orize?code=true&state=abc\\nPaste code here if prompted > '
exec sleep 30
`

const LOOPBACK_FIRST = `#!/bin/sh
printf 'Opening https://sign-in.example.test/oauth/authorize?redirect_uri=http%%3A%%2F%%2Flocalhost%%3A54545%%2Fcallback\\n'
printf 'Browser did not open? Use the url below to sign in:\\n${SIGN_IN_PAGE}\\n'
exec sleep 30
`

const LOOPBACK_ONLY = `#!/bin/sh
printf 'Listening on http://127.0.0.1:54545/callback\\nOpen http://localhost:54545/start in a browser on this machine.\\n'
exec sleep 30
`

const SAYS_SECRETS = signingIn(`IFS= read -r code
part=\${code%%#*}
echo "Trying $part now"
echo "Using sk-ant-oat01-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789 for the account"
echo "Sent token=s3cr3t&key=k3y with Bearer abc.def"
echo "Writing $CLAUDE_CONFIG_DIR/.credentials.json"
echo "OAuth error: Invalid code $code"
exec sleep 30`)

const OFFERS_NO_PAGE = `#!/bin/sh
printf 'Choose a sign-in method:\\n1. A subscription account\\n'
exec sleep 30
`

const ENDS_ALONE = `#!/bin/sh
printf '${SIGN_IN_PAGE}\\n'
exit 3
`

const standInSignIn = (world: World, program: string): World => {
  const pipe: World["processes"]["pipe"] = (cmd) => world.processes.pipe({ ...cmd, program: cmd.program === "/programs/stand-in" ? program : cmd.program, args: cmd.args.map((arg) => (arg === "/programs/stand-in" ? program : arg)) })
  const isProgram: World["files"]["isProgram"] = (path) => (path === "/programs/stand-in" ? Promise.resolve(true) : world.files.isProgram(path))
  return { ...world, processes: { ...world.processes, pipe }, files: { ...world.files, isProgram } }
}

const signInPair = async (script: string) => {
  const folder = await scratch()
  const program = `${folder}/claude`
  await writeFile(program, script)
  await chmod(program, 0o755)
  const people = await scratch()
  shaping.world = (world, machine) => {
    const person = `${people}/${kindOf(machine)}`
    const vars = { ...world.env.vars(), HOME: person, CLAUDE_CONFIG_DIR: `${person}/.claude` }
    return standInSignIn({ ...world, env: { vars: () => vars, var: (name: string) => vars[name as keyof typeof vars] ?? null } }, program)
  }
  try {
    await mkdir(`${people}/home/.claude`, { recursive: true })
    await mkdir(`${people}/devbox/.claude`, { recursive: true })
    return { pair: await linkedPair("yolo"), people }
  } finally {
    shaping.world = (world) => world
  }
}

const signInOf = async (daemon: Daemon, procedure: string, input: Json): Promise<Json> => (await rpc(daemon, `accounts.signIn.${procedure}`, daemon.app, input)).body

const ENDED = "That sign-in has ended: press Start over for a new one."

const readWhy = (body: Json): string => {
  const error = isRecord(body) ? body.error : null
  return isRecord(error) && typeof error.why === "string" ? error.why : JSON.stringify(body)
}

describe("an account signs in from Settings, through the program's own sign-in, on the machine the account lives on", () => {
  test("an account on devbox begun through Home offers the page to open and asks for its code; the code taken, the account reads signed in, its sign-in written into that account's own home", async () => {
    const { pair } = await signInPair(TAKES_GOOD_CODE)
    await rpc(pair.home, "accounts.add", pair.home.app, { machine: "devbox", program: "stand-in-devbox", name: "work" })
    const begun = (await signInOf(pair.home, "begin", { machine: "devbox", program: "stand-in-devbox", account: { kind: "home", name: "work" } })) as { key: string; page: Json; code: Json }
    const waiting = await signInOf(pair.home, "status", { machine: "devbox", key: begun.key })
    const done = await signInOf(pair.home, "complete", { machine: "devbox", key: begun.key, code: " good-code " })
    const listed = await accountsOn(pair.home, "devbox")
    const credentials = await stat(`${pair.far().under}/homes/stand-in-devbox/work/.credentials.json`).then(() => "there", () => "missing")
    const after = await signInOf(pair.home, "complete", { machine: "devbox", key: begun.key, code: "good-code" })
    await pair.stop()
    expect([begun.page, begun.code, waiting, done, credentials]).toEqual([{ kind: "anywhere", url: SIGN_IN_PAGE }, { kind: "asked" }, { step: 0, status: { kind: "waiting" } }, { step: 2, status: { kind: "signedIn" } }, "there"])
    expect(listed).toEqual([{ program: "stand-in-devbox", shown: "Claude Code", adapter: "claude-code", takes: "home", signsIn: "here", underWay: [], accounts: [{ kind: "own", spent: null }, { kind: "home", name: "work", home: `${pair.far().under}/homes/stand-in-devbox/work`, state: "signedIn", spent: null }] }])
    expect(readWhy(after)).toBe(ENDED)
  })

  test("the machine's own sign-in signs in the program's own home, never an account Tend added", async () => {
    const { pair, people } = await signInPair(TAKES_GOOD_CODE)
    const begun = (await signInOf(pair.home, "begin", { machine: "local", program: "stand-in", account: { kind: "own" } })) as { key: string }
    const done = await signInOf(pair.home, "complete", { machine: "local", key: begun.key, code: "good-code" })
    const credentials = await stat(`${people}/home/.claude/.credentials.json`).then(() => "there", () => "missing")
    await pair.stop()
    expect([done, credentials]).toEqual([{ step: 2, status: { kind: "signedIn" } }, "there"])
  })

  test("a code the program refuses is answered at once with the program's own lines, the code hidden, and Sign in starts again", async () => {
    const { pair } = await signInPair(TAKES_GOOD_CODE)
    const begun = (await signInOf(pair.home, "begin", { machine: "local", program: "stand-in", account: { kind: "own" } })) as { key: string }
    const refused = await signInOf(pair.home, "complete", { machine: "local", key: begun.key, code: "wrong-code" })
    const again = (await signInOf(pair.home, "begin", { machine: "local", program: "stand-in", account: { kind: "own" } })) as { key: string; page: Json }
    const done = await signInOf(pair.home, "complete", { machine: "local", key: again.key, code: "good-code" })
    await pair.stop()
    expect(refused).toEqual({ step: 2, status: { kind: "failed", why: "That code was not accepted.", said: ["OAuth error: Invalid code ••• for https://sign-in.example.test/oauth/authorize?code=•••"] } })
    expect([again.key === begun.key, again.page, done]).toEqual([false, { kind: "anywhere", url: SIGN_IN_PAGE }, { step: 2, status: { kind: "signedIn" } }])
  })

  test("a code still being checked after twenty seconds offers Start over, a second code is refused, and Start over replaces the run with a new page", async () => {
    const { pair } = await signInPair(SILENT_AFTER_CODE)
    const on = { machine: "local", program: "stand-in", account: { kind: "own" } }
    const begun = (await signInOf(pair.home, "begin", on)) as { key: string }
    const checking = await leaping(pair.clock, signInOf(pair.home, "complete", { machine: "local", key: begun.key, code: "slow-code" }))
    const status = await signInOf(pair.home, "status", { machine: "local", key: begun.key })
    const second = await signInOf(pair.home, "complete", { machine: "local", key: begun.key, code: "other-code" })
    const again = (await signInOf(pair.home, "begin", on)) as { key: string; page: Json }
    const replaced = await signInOf(pair.home, "status", { machine: "local", key: begun.key })
    const fresh = await signInOf(pair.home, "status", { machine: "local", key: again.key })
    await pair.stop()
    expect([checking, status]).toEqual([{ step: 2, status: { kind: "checking", startOver: true } }, { step: 2, status: { kind: "checking", startOver: true } }])
    expect(readWhy(second)).toBe("This sign-in is still checking its first code: press Start over for a new page.")
    expect([again.page, replaced, fresh]).toEqual([{ kind: "anywhere", url: SIGN_IN_PAGE }, { step: 3, status: { kind: "failed", why: "A newer sign-in replaced this one.", said: [] } }, { step: 0, status: { kind: "waiting" } }])
  })

  test("a program gone mid-way says it stopped before the sign-in finished", async () => {
    const { pair } = await signInPair(GONE_AFTER_CODE)
    const begun = (await signInOf(pair.home, "begin", { machine: "local", program: "stand-in", account: { kind: "own" } })) as { key: string }
    const gone = await signInOf(pair.home, "complete", { machine: "local", key: begun.key, code: "good-code" })
    await pair.stop()
    expect(gone).toEqual({ step: 2, status: { kind: "failed", why: "The sign-in stopped before it finished.", said: [] } })
  })

  test("a sign-in under way is listed with the account it signs in until it ends, so Settings opened again finds it; Cancel ends the program at once", async () => {
    const { pair, people } = await signInPair(PID_THEN_CODE)
    const begun = (await signInOf(pair.home, "begin", { machine: "local", program: "stand-in", account: { kind: "own" } })) as { key: string }
    const listed = await accountsOn(pair.home, "local")
    const pid = Number(await until(() => readFile(`${people}/home/.claude/sign-in.pid`, "utf8").catch(() => ""), (text) => text.trim() !== ""))
    const cancelled = await signInOf(pair.home, "cancel", { machine: "local", key: begun.key })
    const gone = await goneAfter(pid)
    const after = await accountsOn(pair.home, "local")
    await pair.stop()
    expect(listed).toEqual([{ program: "stand-in", shown: "Claude Code", adapter: "claude-code", takes: "home", signsIn: "here", underWay: [{ account: { kind: "own" }, started: begun, standing: { step: 0, status: { kind: "waiting" } } }], accounts: [{ kind: "own", spent: null }] }])
    expect([cancelled, gone, after]).toEqual([{ step: 1, status: { kind: "failed", why: "The sign-in was cancelled.", said: [] } }, true, [{ program: "stand-in", shown: "Claude Code", adapter: "claude-code", takes: "home", signsIn: "here", underWay: [], accounts: [{ kind: "own", spent: null }] }]])
  })

  test("an address is taken only once its line is whole, even when the program writes it in two parts", async () => {
    const { pair } = await signInPair(PAGE_IN_TWO_WRITES)
    const begun = (await signInOf(pair.home, "begin", { machine: "local", program: "stand-in", account: { kind: "own" } })) as { page: Json }
    await pair.stop()
    expect(begun.page).toEqual({ kind: "anywhere", url: SIGN_IN_PAGE })
  })

  test("of two addresses the one offered is the one that does not lead back to the machine's own loopback", async () => {
    const { pair } = await signInPair(LOOPBACK_FIRST)
    const begun = (await leaping(pair.clock, signInOf(pair.home, "begin", { machine: "local", program: "stand-in", account: { kind: "own" } }))) as { page: Json }
    await pair.stop()
    expect(begun.page).toEqual({ kind: "anywhere", url: SIGN_IN_PAGE })
  })

  test("a program that prints only loopback addresses offers its page as one to open on its own machine, with what it printed", async () => {
    const { pair } = await signInPair(LOOPBACK_ONLY)
    const begun = (await leaping(pair.clock, signInOf(pair.home, "begin", { machine: "local", program: "stand-in", account: { kind: "own" } }))) as { page: Json }
    await pair.stop()
    expect(begun.page).toEqual({ kind: "onItsMachine", url: "http://127.0.0.1:54545/callback", said: ["Listening on http://127.0.0.1:54545/callback", "Open http://localhost:54545/start in a browser on this machine."] })
  })

  test("what the program prints is shown with every secret hidden: the code and any part of it, a bare token, what follows token= key= or Bearer, and the home folder as ~", async () => {
    const { pair } = await signInPair(SAYS_SECRETS)
    const begun = (await signInOf(pair.home, "begin", { machine: "local", program: "stand-in", account: { kind: "own" } })) as { key: string }
    const refused = await signInOf(pair.home, "complete", { machine: "local", key: begun.key, code: "abcd1234part#efgh5678state" })
    await pair.stop()
    expect(refused).toEqual({ step: 2, status: { kind: "failed", why: "That code was not accepted.", said: ["Trying ••• now", "Using ••• for the account", "Sent token=••• with Bearer •••", "Writing ~/.claude/.credentials.json", "OAuth error: Invalid code •••"] } })
  })

  test("a program that offers no page within thirty seconds is refused with what it printed", async () => {
    const { pair } = await signInPair(OFFERS_NO_PAGE)
    const refused = await leaping(pair.clock, signInOf(pair.home, "begin", { machine: "local", program: "stand-in", account: { kind: "own" } }))
    await pair.stop()
    expect(readWhy(refused)).toBe("No sign-in page was offered within 30 seconds. It printed: Choose a sign-in method: · 1. A subscription account")
  })

  test("a finished sign-in is dropped once its end is read, and one nobody reads is dropped after ten minutes", async () => {
    const { pair } = await signInPair(ENDS_ALONE)
    const on = { machine: "local", program: "stand-in", account: { kind: "own" } }
    const read = (await signInOf(pair.home, "begin", on)) as { key: string }
    await until(() => accountsOn(pair.home, "local"), (listed) => JSON.stringify(listed).includes('"underWay":[]'))
    const end = await signInOf(pair.home, "status", { machine: "local", key: read.key })
    const readAgain = await signInOf(pair.home, "status", { machine: "local", key: read.key })
    const unread = (await signInOf(pair.home, "begin", on)) as { key: string }
    await until(() => accountsOn(pair.home, "local"), (listed) => JSON.stringify(listed).includes('"underWay":[]'))
    pair.clock.leap(10 * 60_000)
    const later = await signInOf(pair.home, "status", { machine: "local", key: unread.key })
    await pair.stop()
    expect([end, readWhy(readAgain), readWhy(later)]).toEqual([{ step: 1, status: { kind: "failed", why: "The sign-in stopped before it finished.", said: [] } }, ENDED, ENDED])
  })

  test("an account Tend never added, a key nobody began, and devbox out of reach are refused in words", async () => {
    const { pair } = await signInPair(TAKES_GOOD_CODE)
    const unknown = await signInOf(pair.home, "begin", { machine: "devbox", program: "stand-in-devbox", account: { kind: "home", name: "nobody" } })
    const nobody = await signInOf(pair.home, "status", { machine: "local", key: "k-nobody" })
    await cutOff(pair)
    const away = await signInOf(pair.home, "begin", { machine: "devbox", program: "stand-in-devbox", account: { kind: "own" } })
    pair.mend()
    await pair.stop()
    expect([readWhy(unknown), readWhy(nobody), readWhy(away)]).toEqual(["stand-in-devbox has no account named nobody that Tend added.", ENDED, expect.stringContaining("the link to devbox is down, so it got no answer")])
  })
})

const shellEnv = (home: string, machine: string, shell: string | null) => {
  const vars: Readonly<Record<string, string>> = { PATH: "/usr/bin:/bin", HOME: home, ENV: "/dev/null", TERM: "dumb", TEND_ONLY_ON: machine, ...(shell === null ? {} : { SHELL: shell }) }
  return { vars: () => vars, var: (name: string) => vars[name] ?? null }
}

const shelledWorlds = async (shell: string | null): Promise<void> => {
  const home = await scratch()
  shaping.world = (world, machine) => ({ ...world, env: shellEnv(home, machine.kind === "linked" ? "devbox" : "local", shell) })
}

const unshaped = (): void => {
  shaping.world = (world) => world
}

const shelledDaemon = async (shell: string | null): Promise<Daemon> => {
  await shelledWorlds(shell)
  try {
    const under = await scratch()
    return await daemonOf(await composedAs(UNTOLD, under, []), under)
  } finally {
    unshaped()
  }
}

const typedBytes = (text: string): string => Buffer.from(text).toString("base64")

const terminalOpen = (daemon: Daemon, tendy: TendyId, lease: string) => rpc(daemon, "terminals.open", daemon.app, { tendy, lease, rows: 24, cols: 80 })

const typedInto = (daemon: Daemon, tendy: TendyId, lease: string, text: string) => rpc(daemon, "terminals.write", daemon.app, { tendy, lease, bytes: typedBytes(text) })

const screenUntil = async (daemon: Daemon, tendy: TendyId, lease: string, holds: (text: string) => boolean): Promise<string> => {
  let text = ""
  while (!holds(text)) {
    const read = await rpc(daemon, "terminals.read", daemon.app, { tendy, lease })
    const body = read.body as { readonly kind: string; readonly chunks: readonly string[] }
    if (read.status !== 200 || body.kind !== "output") throw new Error(`the terminal ended before it showed what was looked for: ${JSON.stringify(read.body)} after ${JSON.stringify(text)}`)
    text += body.chunks.map((chunk) => Buffer.from(chunk, "base64").toString()).join("")
  }
  return text
}

const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

const goneAfter = async (pid: number): Promise<boolean> => {
  for (let tries = 0; tries < 400 && isAlive(pid); tries += 1) await new Promise((resolve) => setTimeout(resolve, 10))
  return !isAlive(pid)
}

const SHOWN = /PID:(\d+) PWD:(\S+) ONLY:(\S+) TERM:(\S+) SUM:5/

const shownBy = async (daemon: Daemon, tendy: TendyId, lease: string) => {
  await typedInto(daemon, tendy, lease, "echo PID:$$ PWD:$(pwd -P) ONLY:$TEND_ONLY_ON TERM:$TERM SUM:$((2+3))\n")
  const [, pid, pwd, only, term] = SHOWN.exec(await screenUntil(daemon, tendy, lease, (text) => SHOWN.test(text)))!
  return { pid: Number(pid), pwd, only, term }
}

const UNAVAILABLE_BODY = { error: { kind: "invalid", why: "The terminal is unavailable." } }

describe("a Tendy's terminal, through the daemon's socket", () => {
  test("a terminal is the daemon's SHELL in the Tendy's folder on the daemon's environment with TERM set: it echoes what is typed, follows a resize, and is ended when its lease closes", async () => {
    const daemon = await shelledDaemon("/bin/sh")
    const tendy = await startBuilder(daemon)
    const opened = await terminalOpen(daemon, tendy, "lease-1")
    const shown = await shownBy(daemon, tendy, "lease-1")
    const resized = await rpc(daemon, "terminals.resize", daemon.app, { tendy, lease: "lease-1", rows: 30, cols: 100 })
    await typedInto(daemon, tendy, "lease-1", "stty size\n")
    const sized = await screenUntil(daemon, tendy, "lease-1", (text) => text.includes("30 100"))
    const closed = await rpc(daemon, "terminals.close", daemon.app, { tendy, lease: "lease-1" })
    const gone = await goneAfter(shown.pid)
    const after = await rpc(daemon, "terminals.read", daemon.app, { tendy, lease: "lease-1" })
    await daemon.stop()
    expect([opened.status, opened.body]).toEqual([200, { machine: "local" }])
    expect([shown.pwd, shown.only, shown.term]).toEqual([await realpath(`${daemon.under}/work/${tendy}`), "local", "xterm-256color"])
    expect([resized.body, sized.includes("30 100"), closed.body, gone]).toEqual([{ resized: "lease-1" }, true, { closed: "lease-1" }, true])
    expect([after.status, after.body]).toEqual([400, UNAVAILABLE_BODY])
  })

  test("the daemon stopping leaves no shell of a terminal behind", async () => {
    const daemon = await shelledDaemon("/bin/sh")
    const tendy = await startBuilder(daemon)
    await terminalOpen(daemon, tendy, "lease-1")
    const { pid } = await shownBy(daemon, tendy, "lease-1")
    await daemon.stop()
    expect(await goneAfter(pid)).toBe(true)
  })

  test("a terminal is the person's alone: a Tendy's own credential is refused at every terminal procedure", async () => {
    const daemon = await shelledDaemon("/bin/sh")
    const tendy = await startBuilder(daemon)
    const token = tendyToken(daemon, 0)
    const asked = await Promise.all((["terminals.open", "terminals.read", "terminals.write", "terminals.resize", "terminals.close"] as const).map((name) => rpc(daemon, name, token, { tendy, lease: "lease-1", rows: 24, cols: 80, bytes: "" })))
    await daemon.stop()
    expect(asked.map((one) => [one.status, (one.body as { readonly error: { readonly why: string } }).error.why])).toEqual(
      ["open", "read", "write", "resize", "close"].map((verb) => [401, `terminals.${verb} is the app's to call, with its own credential`]),
    )
  })

  test("with no SHELL in the daemon's environment a terminal is refused in words, and nothing starts", async () => {
    const daemon = await shelledDaemon(null)
    const tendy = await startBuilder(daemon)
    const opened = await terminalOpen(daemon, tendy, "lease-1")
    await daemon.stop()
    expect([opened.status, opened.body]).toEqual([400, { error: { kind: "invalid", why: "This daemon's environment names no SHELL, so it opens no terminal." } }])
  })

  test("a Tendy that ends takes its terminal with it, which reads as closed, and an ended Tendy's terminal is refused in words that say it has ended", async () => {
    const daemon = await shelledDaemon("/bin/sh")
    const tendy = await startBuilder(daemon)
    const name = await nameOn(daemon, tendy)
    await terminalOpen(daemon, tendy, "lease-1")
    const { pid } = await shownBy(daemon, tendy, "lease-1")
    await rpc(daemon, "tendies.end", daemon.app, { tendy, why: "done" })
    const read = await until(async () => (await rpc(daemon, "terminals.read", daemon.app, { tendy, lease: "lease-1" })).body, (body) => (body as { readonly kind: string }).kind === "closed")
    const gone = await goneAfter(pid)
    const again = await terminalOpen(daemon, tendy, "lease-2")
    await daemon.stop()
    expect([read, gone]).toEqual([{ kind: "closed" }, true])
    expect([again.status, again.body]).toEqual([400, { error: { kind: "invalid", why: `${name} has ended, so it has no terminal.` } }])
  })

  test("a shell that exits by itself reads as closed after what it printed", async () => {
    const daemon = await shelledDaemon("/bin/sh")
    const tendy = await startBuilder(daemon)
    await terminalOpen(daemon, tendy, "lease-1")
    await typedInto(daemon, tendy, "lease-1", "echo LAST-$((6*7)); exit\n")
    let text = ""
    let last: Json = null
    while (last === null) {
      const body = (await rpc(daemon, "terminals.read", daemon.app, { tendy, lease: "lease-1" })).body as { readonly kind: string; readonly chunks: readonly string[] }
      if (body.kind === "output") text += body.chunks.map((chunk) => Buffer.from(chunk, "base64").toString()).join("")
      else last = body
    }
    await daemon.stop()
    expect([text.includes("LAST-42"), last]).toEqual([true, { kind: "closed" }])
  })

  test("the person has at most eight terminals open on a daemon: a ninth is refused in the old words until one closes", async () => {
    const daemon = await shelledDaemon("/bin/sh")
    const tendy = await startBuilder(daemon)
    const opened = await Promise.all(Array.from({ length: 8 }, (_, at) => terminalOpen(daemon, tendy, `lease-${at}`)))
    const ninth = await terminalOpen(daemon, tendy, "lease-8")
    await rpc(daemon, "terminals.close", daemon.app, { tendy, lease: "lease-0" })
    const afterOne = await terminalOpen(daemon, tendy, "lease-8")
    await daemon.stop()
    expect(opened.map((one) => one.status)).toEqual(Array(8).fill(200))
    expect([ninth.status, ninth.body, afterOne.status]).toEqual([400, UNAVAILABLE_BODY, 200])
  })

  test("a call over the link in Tend's hand or a Tendy's hand is refused at every terminal procedure", async () => {
    const under = await scratch()
    const credential = mintLinkCredential(realWorld())
    await shelledWorlds("/bin/sh")
    const daemon = await daemonOf(await composedAs(linkedAs(credential, () => {}), under, []), under).finally(unshaped)
    const life = new AbortController()
    const near = link(DEVBOX, socketPipe(installUnder(under).linkSocket), credential, realWorld(), () => {}, life.signal)
    const tendy = TendyId.spelled("t-any")
    const asked = await Promise.all(
      (["terminals.open", "terminals.read", "terminals.write", "terminals.resize", "terminals.close"] as const).flatMap((name) =>
        [{ kind: "tend" } as const, { kind: "tendy", tendy } as const].map((by) => near.request(`r-${name}-${by.kind}`, by, name, { tendy, lease: "lease-1", rows: 24, cols: 80, bytes: "" }, null)),
      ),
    )
    life.abort()
    await daemon.stop()
    expect(asked.map((one) => (one.kind === "fault" ? one.fault.reason.includes("is the app's to call, with its own credential") : one))).toEqual(Array(10).fill(true))
  })
})

describe("a far Tendy's terminal, through Home", () => {
  test("a far Tendy's terminal runs on the far machine in its folder, on that daemon's environment, its bytes come back through Home, a link that drops fails it in words that name the machine, and the far daemon stopping leaves no shell", async () => {
    await shelledWorlds("/bin/sh")
    const pair = await linkedPair("yolo").finally(unshaped)
    const home = await homeOf(pair.home)
    const far = await startOn(pair.home, home, "devbox", "yolo")
    const opened = await terminalOpen(pair.home, far, "lease-1")
    const shown = await shownBy(pair.home, far, "lease-1")
    const reading = rpc(pair.home, "terminals.read", pair.home.app, { tendy: far, lease: "lease-1" })
    await cutOff(pair)
    const dropped = await reading
    const after = await rpc(pair.home, "terminals.write", pair.home.app, { tendy: far, lease: "lease-1", bytes: typedBytes("echo again\n") })
    const alive = isAlive(shown.pid)
    await pair.stop()
    const gone = await goneAfter(shown.pid)
    expect([opened.status, opened.body]).toEqual([200, { machine: "devbox" }])
    expect([shown.pwd, shown.only]).toEqual([await realpath(`${pair.far().under}/work/${far}`), "devbox"])
    expect([dropped.status, (dropped.body as { readonly error: { readonly why: string } }).error.why.includes("devbox")]).toEqual([503, true])
    expect([after.status, (after.body as { readonly error: { readonly why: string } }).error.why.includes("devbox")]).toEqual([503, true])
    expect([alive, gone]).toEqual([true, true])
  })
})

describe("the update hold on the real daemon (from apps/daemon/src/transport/daemon-server.ts and conversations/conversation-host.ts)", () => {
  const FENCED = "Tend is waiting to install an update; send the next message after it finishes."

  type Holding = { readonly status: number; line(): Promise<string>; close(): void }

  const holdOn = async (daemon: Pick<Daemon, "socket" | "app">, path: string): Promise<Holding> => {
    const caller = new AbortController()
    const response = await fetch(`http://tend${path}`, { unix: daemon.socket, signal: caller.signal, headers: { authorization: `Bearer ${daemon.app}` } })
    const reader = response.body!.getReader()
    let buffered = ""
    const line = async (): Promise<string> => {
      while (!buffered.includes("\n")) {
        const read = await reader.read().catch(() => ({ done: true as const, value: undefined }))
        if (read.done === true) return "(ended)"
        buffered += new TextDecoder().decode(read.value)
      }
      const at = buffered.indexOf("\n")
      const one = buffered.slice(0, at)
      buffered = buffered.slice(at + 1)
      return one
    }
    return { status: response.status, line, close: () => caller.abort() }
  }

  type Swapping = Daemon & { readonly swapped: Promise<void> }

  const swappingAt = async (under: string, home: string): Promise<Swapping> => {
    const world = helperStandIn(realWorld())
    const runtime = createDaemonRuntime()
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, world)
    const composed = running(await compose({ world, mcpSecretCarrier: fetchOver(world.http), runtime, adapters: fakeAdapters(() => program), helper: HELPER, isolate: ISOLATE, build: imported, report: () => {}, repo: fakeRepo(), worktrees: `${under}/worktrees`, holder: HOLDER, machine: UNTOLD, under, code: ACCEPTANCE, home, models: NO_MODEL_SETTINGS, secrets: fakeSecretStore(), sdk: ROOT, buildId: BUILD, diagnostics: diagnosed(world).diagnostics }))
    const app = new TextDecoder().decode(await world.files.read(composed.credential))
    return automationsOn(await yolo({ under, socket: composed.socket, app, program, swapped: composed.swapped, stop: () => runtime.dispose() }))
  }

  const stateOf = async (daemon: Daemon, tendy: TendyId): Promise<string> => ((await rpc(daemon, "tendies.state", daemon.app, { tendy })).body as { kind: string }).kind

  const working = async (daemon: Daemon): Promise<TendyId> => {
    const tendy = await startBuilder(daemon)
    daemon.program.play([{ kind: "say", text: "on it" }, { kind: "pause" }, { kind: "say", text: "shelf built" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "build the shelf", id: sayOf("build the shelf"), goes: "now", files: [] })
    await until(() => stateOf(daemon, tendy), (state) => state === "working")
    return tendy
  }

  const sayTo = async (daemon: Daemon, tendy: TendyId, words: string): Promise<string> => {
    const body = (await rpc(daemon, "tendies.say", daemon.app, { tendy, words, id: sayOf(words), goes: "after", files: [] })).body
    return kindOfBody(body) === "done" ? "done" : `${kindOfBody(body)}: ${whyOfBody(body)}`
  }

  test("a hold asked while a Tendy works says waiting, then ready when the turn ends; words and starts sent while the lease stands are refused in the sentence; the hold let go lets words through again", async () => {
    const daemon = await swappingAt(await scratch(), await scratch())
    const tendy = await working(daemon)
    const hold = await holdOn(daemon, "/v1/update/hold-when-idle")
    const first = await hold.line()
    const readying = hold.line()
    await until(async () => {
      daemon.program.carryOn()
      return stateOf(daemon, tendy)
    }, (state) => state === "idle")
    const ready = await readying
    const fenced = [await sayTo(daemon, tendy, "one more shelf"), whyOfBody((await rpc(daemon, "tendies.start", daemon.app, { name: null, role: "builder", parent: await homeOf(daemon), brief: "", machine: "local", route: null, once: null })).body)]
    hold.close()
    const after = await until(() => sayTo(daemon, tendy, "after the hold"), (said) => said === "done")
    const swapped = await Promise.race([daemon.swapped.then(() => "stopping"), Bun.sleep(50).then(() => "standing")])
    await daemon.stop()
    expect([hold.status, first, /^ready \S+$/.test(ready), fenced, after, swapped]).toEqual([200, "waiting 1 0 none", true, [`refused invalid: ${FENCED}`, FENCED], "done", "standing"])
  })

  test("a forced hold committed and closed stops the daemon, and the next start revives the turn it cut; only the app commits", async () => {
    const under = await scratch()
    const home = await scratch()
    const first = await swappingAt(under, home)
    const tendy = await working(first)
    const hold = await holdOn(first, "/v1/update/force-hold")
    const ready = await hold.line()
    const lease = ready.slice("ready ".length)
    const byTendy = await rpc(first, "updates.commit", tendyToken(first, first.program.launches().length - 1), { lease })
    const unknown = await rpc(first, "updates.commit", first.app, { lease: "not-the-lease" })
    const committed = await rpc(first, "updates.commit", first.app, { lease })
    const stateWhileHeld = await stateOf(first, tendy)
    hold.close()
    const swapped = await first.swapped.then(() => "stopping")
    await first.stop()
    const second = await swappingAt(under, home)
    const rows = await until(() => rowsOf(second, tendy), (seen) => seen.some((row) => row.kind === "mail" && row.words === "Continue the interrupted work."))
    await second.stop()
    expect([hold.status, byTendy.status, kindOfBody(unknown.body), whyOfBody(unknown.body), committed.body, stateWhileHeld, swapped]).toEqual([200, 401, "refused gone", "The update hold is no longer active.", { kind: "done", done: { committed: lease } }, "working", "stopping"])
    expect(rows.filter((row) => row.kind === "mail" && row.words === "Continue the interrupted work.")).toHaveLength(1)
  })

  test("two starts in a row: the old daemon's committed hold stops it, the new one serves on the same folder, and the old one's last write is kept", async () => {
    const under = await scratch()
    const home = await scratch()
    const appearance = (body: unknown): unknown => (body as readonly { readonly setting: { readonly id: string; readonly value: unknown } }[]).find((one) => one.setting.id === "appearance")?.setting.value
    const old = await swappingAt(under, home)
    const hold = await holdOn(old, "/v1/update/hold-when-idle")
    const lease = (await hold.line()).slice("ready ".length)
    const lastWrite = await rpc(old, "settings.writeHere", old.app, { id: "appearance", path: [], value: "dark" })
    await rpc(old, "updates.commit", old.app, { lease })
    hold.close()
    const swapped = await old.swapped.then(() => "stopping")
    await old.stop()
    const fresh = await swappingAt(under, home)
    const health = await send(fresh, "GET", "/v1/health", null, null)
    const kept = appearance((await rpc(fresh, "settings.listHere", fresh.app, {})).body)
    const words = await sayTo(fresh, await homeOf(fresh), "after the swap")
    await fresh.stop()
    expect([kindOfBody(lastWrite.body), swapped, health.status, kept, words]).toEqual(["done", "stopping", 200, "dark", "done"])
  })

  test("the hold routes answer only GET with the app's credential and no query: no credential and a Tendy's are refused", async () => {
    const daemon = await swappingAt(await scratch(), await scratch())
    const asked = [
      await send(daemon, "GET", "/v1/update/hold-when-idle?wait=0", daemon.app, null),
      await send(daemon, "GET", "/v1/update/force-hold", null, null),
      await send(daemon, "GET", "/v1/update/hold", "0".repeat(64), null),
      await send(daemon, "POST", "/v1/update/hold", daemon.app, {}),
    ]
    await daemon.stop()
    expect(asked).toEqual([0, 1, 2, 3].map(() => ({ status: 403, body: { error: { kind: "update-hold-private", why: "The update hold is the app's, with its own credential." } } })))
  })

  test("on two daemons over the fake pipe, a hold waits while Tend is being put on the far machine and names it, then is ready", async () => {
    const homeUnder = await scratch()
    const farUnder = await scratch()
    const reports: string[] = []
    const gate = Promise.withResolvers<void>()
    let far: Daemon | null = null
    const pipe: Pipe = {
      hand: async () => ({ kind: "unreachable" }),
      open: (machine, lane, signal) => socketPipe(installUnder(farUnder).linkSocket).open(machine, lane, signal),
      run: async (_machine, script) => {
        await gate.promise
        const handed = handedLinkCredential(/<<'TEND'\n([0-9a-f]+)\n/.exec(new TextDecoder().decode(script))?.[1] ?? "")
        if (handed !== null && far === null) far = await daemonOf(await composedWith(ACCEPTANCE, () => imported, FAKE_REPO, linkedAs(handed, () => {}), farUnder, reports, realWorld().clock), farUnder)
        return { kind: "ran", output: DONE_OUTPUT }
      },
    }
    const home = await daemonOf(await composedWith(ACCEPTANCE, () => imported, FAKE_REPO, { kind: "dialing", far: { kind: "told", far: FAR_COMMAND, reach: () => pipe } }, homeUnder, reports, realWorld().clock), homeUnder)
    await until(() => linesOf(home), (lines) => lines.every((one) => one.state.kind === "idle"))
    await rpc(home, "settings.writeHere", home.app, { id: "machines.linked", path: [], value: { devbox: "devbox-host" } })
    const starting = await until(async () => await rpcAnswer(home, "machines.links", home.app, {}), (seen) => seen[0]?.start.kind === "starting")
    const hold = await holdOn(home, "/v1/update/hold-when-idle")
    const waiting = await hold.line()
    gate.resolve()
    const ready = await hold.line()
    hold.close()
    await home.stop()
    await (far as Daemon | null)?.stop()
    expect([starting[0]?.start.kind, waiting, /^ready \S+$/.test(ready)]).toEqual(["starting", "waiting 0 0 devbox", true])
  })

  test("while the lease stands the form's start and a Tendy's garden.start are refused in the same sentence", async () => {
    const daemon = await buildersAtHome()
    const own = tendyToken(daemon, 0)
    const hold = await holdOn(daemon, "/v1/update/hold-when-idle")
    await until(() => hold.line(), (line) => line.startsWith("ready"))
    const byPerson = await rpcAnswer(daemon, "tendies.start", daemon.app, oneStart(daemon.home, NAMED.first, null, "local"))
    const byTendy = await mcpCalled(daemon, own, "garden_start", oneStart(daemon.home, NAMED.second, null, "local"))
    hold.close()
    await daemon.stop()
    expect([byPerson, byTendy]).toEqual([refused("invalid", FENCED), refused("invalid", FENCED)])
  })

  test("while the lease stands a toolkit's own tend.start, plain and once by key, is refused in the same sentence, and nothing starts", async () => {
    const code = await realRolesCode()
    await mkdir(`${code}/toolkits/sdk`)
    await writeFile(`${code}/toolkits/sdk/index.ts`, SDK_STARTS)
    const builder = await readFile(`${code}/roles/builder/index.ts`, "utf8")
    await writeFile(`${code}/roles/builder/index.ts`, builder.replace(`"push.push",`, `"push.push",\n    "sdk.start",\n    "sdk.startOnce",`))
    const daemon = await buildersOn(await scratch(), NONE, code)
    const own = tendyToken(daemon, 0)
    const hold = await holdOn(daemon, "/v1/update/hold-when-idle")
    await until(() => hold.line(), (line) => line.startsWith("ready"))
    const before = (await linesOf(daemon)).length
    const plain = await rpcAnswer(daemon, "tools.call", own, { call: "sdk.start", input: {} })
    const once = await rpcAnswer(daemon, "tools.call", own, { call: "sdk.startOnce", input: {} })
    const after = (await linesOf(daemon)).length
    hold.close()
    await daemon.stop()
    expect([plain, once, after - before]).toEqual([refused("invalid", FENCED), refused("invalid", FENCED), 0])
  })
})

const SDK_STARTS = `import { actsFor, defineToolkit } from "tend"

export default defineToolkit({
  id: "sdk",
  name: "Sdk",
  settings: [],
  secrets: [],
  tools: {
    start: { says: "Starts a Builder through tend.start.", input: {}, onlyReads: false, call: async (tend) => tend.start({ role: "builder", parent: actsFor(tend.caller), name: null, brief: "Sweep the floor.", machine: null, route: null, once: null }) },
    startOnce: { says: "Starts a Builder once by key through tend.start.", input: {}, onlyReads: false, call: async (tend) => tend.start({ role: "builder", parent: actsFor(tend.caller), name: null, brief: "Sweep the floor.", machine: null, route: null, once: "floor" }) },
  },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})
`

const ONCE_TAKEN = "the key shelf already stands for another start: give this start a key of its own, or ask again with the same role, parent, name, brief, machine and route"

const SHELF_BRIEF = "\"Check the second shelf.\" Count what stands on it."

const NAMED = { first: "Shelf check", second: "Jam shelf", third: "Pantry door", fourth: "Spice rack" } as const

const oneStart = (parent: TendyId, name: string | null, once: string | null, machine: string | null): Json => ({ role: "builder", parent, name, brief: SHELF_BRIEF, machine, route: null, once })

const mcpCalled = async (daemon: Pick<Daemon, "socket">, token: string, name: string, input: Json): Promise<Answer> => {
  const reply = (await send(daemon, "POST", "/v1/mcp", token, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: input } })).body as { readonly result: { readonly structuredContent: Answer } }
  return reply.result.structuredContent
}

type ListedTool = { readonly name: string; readonly inputSchema: { readonly properties: Readonly<Record<string, Json>>; readonly required: readonly string[] } }

const mcpListed = async (daemon: Pick<Daemon, "socket">, token: string): Promise<readonly ListedTool[]> =>
  ((await send(daemon, "POST", "/v1/mcp", token, { jsonrpc: "2.0", id: 1, method: "tools/list" })).body as { readonly result: { readonly tools: readonly ListedTool[] } }).result.tools

const shapeOf = (lines: readonly TendyLine[], tendy: TendyId | null): Json => {
  const line = lines.find((one) => one.id === tendy)
  return line === undefined ? null : [line.name, line.role, line.parent, line.machine, line.helping]
}

const gardenCode = async (): Promise<string> => {
  const code = await reachCode()
  await cp(resolve(ROOT, "toolkits/garden"), `${code}/toolkits/garden`, { recursive: true, filter: (path) => !path.endsWith(".test.ts") })
  return code
}

describe("starting a Tendy is one procedure: the form calls it as the person, and a Tendy calls garden.start, the tool derived from it", () => {
  test("no name a compose or tracer test gives or renames to is one Tend draws for Home or a Tendy started with none, so no test is refused or misread for a name its daemon drew", async () => {
    const tracer = resolve(ROOT, "tests/tracer")
    const files = [import.meta.path, ...(await readdir(tracer)).filter((file) => file.endsWith(".ts")).map((file) => `${tracer}/${file}`)]
    const given = (await Promise.all(files.map(async (file) => [...(await readFile(file, "utf8")).matchAll(/\bname: "([^"]*)"/g)].map((found) => found[1]!)))).flat()
    expect([...Object.values(NAMED), ...given].filter((name) => PLANT_NAMES.includes(name))).toEqual([])
  })

  test("the form and a Tendy's garden.start take one input, and start the same Tendy but for its name", async () => {
    const daemon = await buildersAtHome()
    const own = tendyToken(daemon, 0)
    const byPerson = startedBy(await rpcAnswer(daemon, "tendies.start", daemon.app, oneStart(daemon.home, NAMED.first, null, "local")))
    const byTendy = startedBy(await mcpCalled(daemon, own, "garden_start", oneStart(daemon.home, NAMED.second, null, "local")))
    const lines = await linesOf(daemon)
    await daemon.stop()
    expect([shapeOf(lines, byPerson), shapeOf(lines, byTendy)]).toEqual([[NAMED.first, "builder", daemon.home, "local", null], [NAMED.second, "builder", daemon.home, "local", null]])
  })

  test("garden.start lists the form's input, and a Tendy that names no machine or route starts on its own machine", async () => {
    const daemon = await buildersAtHome()
    const own = tendyToken(daemon, 0)
    const tool = (await mcpListed(daemon, own)).find((one) => one.name === "garden_start")
    const inside = startedBy(await mcpCalled(daemon, own, "garden_start", oneStart(daemon.builder, NAMED.third, null, null)))
    const line = (await linesOf(daemon)).find((one) => one.id === inside)
    await daemon.stop()
    expect([Object.keys(tool?.inputSchema.properties ?? {}).sort(), [...(tool?.inputSchema.required ?? [])].sort()]).toEqual([["brief", "machine", "name", "once", "parent", "role", "route"], ["brief", "machine", "name", "once", "parent", "role", "route"]])
    expect(tool?.inputSchema.properties.name).toEqual({ anyOf: [{ type: "string" }, { type: "null" }] })
    expect([line?.parent, line?.machine, line?.name]).toEqual([daemon.builder, "local", NAMED.third])
  })

  test("once by key holds for either caller: the same key and input answer the first Tendy, another brief under it is refused, and garden.startOnce is the same tool", async () => {
    const daemon = await buildersAtHome()
    const own = tendyToken(daemon, 0)
    const keyed = oneStart(daemon.home, NAMED.first, "second shelf", "local")
    const keyedByTendy = { ...(keyed as Record<string, Json>), name: NAMED.second }
    const first = startedBy(await rpcAnswer(daemon, "tendies.start", daemon.app, keyed))
    const again = startedBy(await rpcAnswer(daemon, "tendies.start", daemon.app, keyed))
    const otherBrief = await rpcAnswer(daemon, "tendies.start", daemon.app, { ...(keyed as Record<string, Json>), brief: "Sweep the floor." })
    const byTendy = startedBy(await mcpCalled(daemon, own, "garden_start", keyedByTendy))
    const byTendyAgain = startedBy(await mcpCalled(daemon, own, "garden_startOnce", keyedByTendy))
    const started = (await linesOf(daemon)).filter((one) => one.parent === daemon.home).length
    await daemon.stop()
    expect([first !== null, again === first, otherBrief.kind, byTendy !== null && byTendy !== first, byTendyAgain === byTendy, started]).toEqual([true, true, "refused", true, true, 3])
  })

  test("a once key stands for one whole ask: the same ask on this machine named or not answers the first Tendy, and another name under the key is refused in words, for the person and a Tendy alike", async () => {
    const daemon = await buildersAtHome()
    const own = tendyToken(daemon, 0)
    const asked = async (names: readonly [string, string], machine: string | null): Promise<readonly Answer[]> => [await rpcAnswer(daemon, "tendies.start", daemon.app, oneStart(daemon.home, names[0], "shelf", machine)), await mcpCalled(daemon, own, "garden_start", oneStart(daemon.home, names[1], "shelf", machine))]
    const first = (await asked([NAMED.first, NAMED.third], null)).map(startedBy)
    const named = (await asked([NAMED.first, NAMED.third], "local")).map(startedBy)
    const renamed = await asked([NAMED.second, NAMED.fourth], null)
    const started = (await linesOf(daemon)).filter((one) => one.parent === daemon.home).length
    await daemon.stop()
    expect([first.every((one) => one !== null), named]).toEqual([true, first])
    expect(renamed).toEqual([refused("invalid", ONCE_TAKEN), refused("invalid", ONCE_TAKEN)])
    expect(started).toBe(3)
  })

  test("a missing or wrong key is refused in words that name the key and what it takes, whole, with no type of Tend's own", async () => {
    const daemon = await buildersAtHome()
    const own = tendyToken(daemon, 0)
    const { route: _route, ...unrouted } = oneStart(daemon.builder, null, null, null) as Record<string, Json>
    const words = [
      await mcpCalled(daemon, own, "garden_start", unrouted),
      await mcpCalled(daemon, own, "garden_start", { ...(oneStart(daemon.builder, null, null, null) as Record<string, Json>), parent: 42 }),
      await mcpCalled(daemon, own, "garden_start", { ...(oneStart(daemon.builder, null, null, null) as Record<string, Json>), role: "Builder!" }),
    ].map((answer) => (answer.kind === "refused" ? answer.refusal.why : JSON.stringify(answer)))
    await daemon.stop()
    expect(words.map((why, at) => [why.includes(`missing "${["route", "parent", "role"][at]}"`) || why.startsWith(`the ${["route", "parent", "role"][at]} `), /…|RoleId|TendyId|ProgramName|ModelId|Effort|tendies\.start|\{"/.test(why)])).toEqual([[true, false], [true, false], [true, false]])
  })

  test("every check that binds both callers refuses the form and a Tendy's garden.start in the same words, row by row", async () => {
    const daemon = await buildersAtHome()
    const own = tendyToken(daemon, 0)
    const base = oneStart(daemon.home, NAMED.first, null, "local") as Record<string, Json>
    const rows: readonly (readonly [string, Json])[] = [
      ["a role Tend does not know", { ...base, role: "buildr" }],
      ["a helper's role", { ...base, role: "safety-reviewer" }],
      ["a name Tend does not take", { ...base, name: "   " }],
      ["a machine Tend does not link", { ...base, machine: "devbx" }],
      ["an empty once key", { ...base, once: " " }],
    ]
    const answered = []
    for (const [row, input] of rows) answered.push([row, await rpcAnswer(daemon, "tendies.start", daemon.app, input), await mcpCalled(daemon, own, "garden_start", input)] as const)
    await daemon.stop()
    expect(answered.filter(([, byPerson, byTendy]) => byPerson.kind !== "refused" || JSON.stringify(byPerson) !== JSON.stringify(byTendy)).map(([row]) => row)).toEqual([])
  })

  test("an empty brief and a garden not its own are refused for a Tendy alone", async () => {
    const daemon = await buildersAtHome()
    const own = tendyToken(daemon, 0)
    const asked = async (input: Json, name: string): Promise<readonly Answer[]> => [await rpcAnswer(daemon, "tendies.start", daemon.app, input), await mcpCalled(daemon, own, "garden_start", { ...(input as Record<string, Json>), name })]
    const peer = startedBy(await rpcAnswer(daemon, "tendies.start", daemon.app, oneStart(daemon.home, null, null, "local")))!
    const unbriefed = await asked({ ...(oneStart(daemon.home, null, null, "local") as Record<string, Json>), brief: "" }, NAMED.second)
    const notItsOwn = await asked(oneStart(peer, null, null, "local"), NAMED.fourth)
    await daemon.stop()
    expect([unbriefed.map((one) => one.kind), notItsOwn.map((one) => one.kind)]).toEqual([["done", "refused"], ["done", "refused"]])
  })

  test("a Tendy that names a linked machine starts its Tendy there, and one Tend does not link is refused with the names it could mean", async () => {
    const pair = await linkedPairOn(await gardenCode(), (under) => realBuild(`${under}/builds`, SDK), FAKE_REPO, "yolo", "dialing")
    const home = await homeOf(pair.home)
    const starter = await startOn(pair.home, home, "local", "yolo")
    const own = pair.home.program.launches()[0]!.mcp.env[TOKEN_VARIABLE]!
    const there = startedBy(await mcpCalled(pair.home, own, "garden_start", oneStart(starter, NAMED.third, null, "devbox")))
    const listed = there === null ? [] : await listedOn(pair.home, there)
    const unlinked = await mcpCalled(pair.home, own, "garden_start", oneStart(starter, NAMED.fourth, null, "devbx"))
    await pair.stop()
    expect(shapeOf(listed, there)).toEqual([NAMED.third, "builder", starter, "devbox", null])
    expect(unlinked.kind === "refused" ? unlinked.refusal.kind : null).toEqual({ kind: "unknown", closest: ["devbox", "local"] })
  })

  test("a Tendy's once key is kept on its own machine, so the same key naming another machine starts no second Tendy, and the same ask answers the first", async () => {
    const pair = await linkedPairOn(await gardenCode(), (under) => realBuild(`${under}/builds`, SDK), FAKE_REPO, "yolo", "dialing")
    const home = await homeOf(pair.home)
    const starter = await startOn(pair.home, home, "local", "yolo")
    const own = pair.home.program.launches()[0]!.mcp.env[TOKEN_VARIABLE]!
    const there = startedBy(await mcpCalled(pair.home, own, "garden_start", oneStart(starter, NAMED.third, "shelf", "devbox")))
    const again = startedBy(await mcpCalled(pair.home, own, "garden_start", oneStart(starter, NAMED.third, "shelf", "devbox")))
    const here = await mcpCalled(pair.home, own, "garden_start", oneStart(starter, NAMED.third, "shelf", null))
    const under = (await linesOf(pair.home)).filter((one) => one.parent === starter).length
    await pair.stop()
    expect([there !== null, again === there, here, under]).toEqual([true, true, refused("invalid", ONCE_TAKEN), 1])
  })
})

const AROUND_TOOL = `import { defineToolkit, done, refused, type Json } from "tend"

export default defineToolkit({
  id: "reach",
  name: "Reach",
  settings: [],
  secrets: [],
  tools: {
    around: {
      says: "Tries to start a Tendy without garden.start.",
      input: { parent: "string" },
      onlyReads: false,
      call: async (tend, input) => {
        const way = (tend as unknown as Readonly<Record<string, unknown>>).procedure
        if (typeof way !== "function") return refused("denied", "no way around garden.start")
        return done("reached", (await way("tendies.start", { role: "builder", parent: input.parent, name: null, brief: "Sweep the floor.", machine: null, route: null, once: null })) as Json)
      },
    },
  },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})
`

const START_DRAWER = `import { defineToolkit } from "tend"

export default defineToolkit({
  id: "drawer",
  name: "Drawer",
  settings: [],
  secrets: [],
  tools: {
    draw: {
      says: "Draws a press that starts a Builder with the brief given.",
      input: { label: "string", parent: "string", brief: "string" },
      onlyReads: false,
      call: async (tend, input) => tend.draw("canvas", { kind: "press", label: input.label, tool: "garden.start", input: { role: "builder", parent: input.parent, name: input.label, brief: input.brief, machine: null, route: null, once: null }, open: [], glyph: null }, "own"),
    },
    away: {
      says: "Draws a press that starts a Builder on the machine named.",
      input: { label: "string", parent: "string", brief: "string", machine: "string" },
      onlyReads: false,
      call: async (tend, input) => tend.draw("canvas", { kind: "press", label: input.label, tool: "garden.start", input: { role: "builder", parent: input.parent, name: input.label, brief: input.brief, machine: input.machine, route: null, once: null }, open: [], glyph: null }, "own"),
    },
  },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})
`

const OWN_STARTS = `import { defineToolkit, type Json } from "tend"

export default defineToolkit({
  id: "own",
  name: "Own",
  settings: [],
  secrets: [],
  tools: {
    start: { says: "Starts a Tendy from the toolkit's own code.", input: { asked: "string" }, onlyReads: false, call: async (tend, input) => tend.start(JSON.parse(input.asked) as never) },
  },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})
`

describe("a toolkit's own code starts a Tendy through the one start", () => {
  test("tend.start takes the form's input: the same start through the page's door and a toolkit's code makes the same roster entry but for who started it, and every check that binds both refuses them in the same words", async () => {
    const code = await realRolesCode()
    await mkdir(`${code}/toolkits/own`)
    await writeFile(`${code}/toolkits/own/index.ts`, OWN_STARTS)
    const builder = await readFile(`${code}/roles/builder/index.ts`, "utf8")
    await writeFile(`${code}/roles/builder/index.ts`, builder.replace(`"push.push",`, `"push.push",\n    "own.start",`))
    const daemon = await buildersOn(await scratch(), NONE, code)
    const own = tendyToken(daemon, 0)
    const byCode = async (input: Json): Promise<Answer> => await rpcAnswer(daemon, "tools.call", own, { call: "own.start", input: { asked: JSON.stringify(input) } })
    const pageAnswer = await rpcAnswer(daemon, "tendies.start", daemon.app, oneStart(daemon.home, NAMED.first, null, "local"))
    const codeAnswer = await byCode(oneStart(daemon.home, NAMED.second, null, "local"))
    const base = oneStart(daemon.home, null, null, "local") as Record<string, Json>
    const rows: readonly (readonly [string, Json])[] = [
      ["a role Tend does not know", { ...base, role: "buildr" }],
      ["a helper's role", { ...base, role: "safety-reviewer" }],
      ["a name Tend does not take", { ...base, name: "   " }],
      ["a machine Tend does not link", { ...base, machine: "devbx" }],
      ["an empty once key", { ...base, once: " " }],
    ]
    const answered = []
    for (const [row, input] of rows) answered.push([row, await rpcAnswer(daemon, "tendies.start", daemon.app, input), await byCode(input)] as const)
    const lines = await linesOf(daemon)
    await daemon.stop()
    expect([pageAnswer, codeAnswer].map((answer) => (answer.kind === "done" ? "done" : answer))).toEqual(["done", "done"])
    expect([shapeOf(lines, startedBy(pageAnswer)), shapeOf(lines, startedBy(codeAnswer))]).toEqual([[NAMED.first, "builder", daemon.home, "local", null], [NAMED.second, "builder", daemon.home, "local", null]])
    expect(answered.filter(([, byPerson, fromOwn]) => byPerson.kind !== "refused" || JSON.stringify(byPerson) !== JSON.stringify(fromOwn))).toEqual([])
  })
})

describe("a board press of garden.start is the person's press of the tool", () => {
  test("the started Tendy's brief is kept as pressed, and a drawn brief naming a tool its role does not pick is refused as it is for a Tendy", async () => {
    const code = await realRolesCode()
    await mkdir(`${code}/toolkits/drawer`)
    await writeFile(`${code}/toolkits/drawer/index.ts`, START_DRAWER)
    const builder = await readFile(`${code}/roles/builder/index.ts`, "utf8")
    await writeFile(`${code}/roles/builder/index.ts`, builder.replace(`"push.push",`, `"push.push",\n    "drawer.draw",`))
    const daemon = await buildersOn(await scratch(), NONE, code)
    const token = tendyToken(daemon, 0)
    const pressOf = async (label: string, brief: string): Promise<Answer> => {
      await rpcAnswer(daemon, "tools.call", token, { call: "drawer.draw", input: { label, parent: daemon.builder, brief } })
      const drawn = { role: "builder", parent: daemon.builder, name: label, brief, machine: null, route: null, once: null }
      return await rpcAnswer(daemon, "boards.press", daemon.app, { board: { kind: "tendy", tendy: daemon.builder }, region: "canvas", at: 0, label, tool: "garden.start", input: drawn })
    }
    const started = startedBy(await pressOf("Start a shelf check", SHELF_BRIEF))
    const rows = started === null ? [] : await until(() => rowsOf(daemon, started), (seen) => seen.some((row) => row.kind === "person"))
    const foreign = await pressOf("Start a poster", "\"Post it.\" Use `review.post` when done.")
    await daemon.stop()
    const first = rows.find((row) => row.kind === "person")
    const how = first?.kind === "person" ? first.how : null
    expect([started !== null, how?.kind, how?.kind === "pressed" ? how.pressed.label : null]).toEqual([true, "pressed", "Start a shelf check"])
    expect(foreign).toEqual(refused("invalid", "the brief names `review.post`, which builder does not pick"))
  })

  test("a press runs on the machine its board is on, so one naming another linked machine is refused in words and starts nothing there, and one naming its own machine starts", async () => {
    const code = await gardenCode()
    await writeFile(`${code}/toolkits/drawer.ts`, START_DRAWER)
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8")
    await writeFile(`${code}/roles/builder.ts`, builder.replace(`"shelf.put",`, `"shelf.put", "drawer.away",`))
    const pair = await linkedPairOn(code, (under) => realBuild(`${under}/builds`, SDK), FAKE_REPO, "yolo", "dialing")
    const starter = await startOn(pair.home, await homeOf(pair.home), "local", "yolo")
    const own = pair.home.program.launches()[0]!.mcp.env[TOKEN_VARIABLE]!
    const pressOf = async (label: string, machine: string): Promise<Answer> => {
      await rpcAnswer(pair.home, "tools.call", own, { call: "drawer.away", input: { label, parent: starter, brief: SHELF_BRIEF, machine } })
      const drawn = { role: "builder", parent: starter, name: label, brief: SHELF_BRIEF, machine, route: null, once: null }
      return await rpcAnswer(pair.home, "boards.press", pair.home.app, { board: { kind: "tendy", tendy: starter }, region: "canvas", at: 0, label, tool: "garden.start", input: drawn })
    }
    const away = await pressOf(NAMED.third, "devbox")
    const here = startedBy(await pressOf(NAMED.fourth, "local"))
    const lines = await linesOf(pair.home)
    await pair.stop()
    expect(away).toEqual(refused("invalid", "a press starts its Tendy on the machine its board is on, local: draw it naming local or no machine, or on the board of a Tendy on devbox to start it there"))
    expect(lines.filter((one) => one.parent === starter).map((one) => [one.name, one.machine])).toEqual([[NAMED.fourth, "local"]])
    expect(here !== null).toBe(true)
  })
})

describe("only garden.start reaches a start from a toolkit's code", () => {
  test("a toolkit tool that names the start procedure on the tend it is handed starts nothing", async () => {
    const code = await realRolesCode()
    await mkdir(`${code}/toolkits/reach`)
    await writeFile(`${code}/toolkits/reach/index.ts`, AROUND_TOOL)
    const builder = await readFile(`${code}/roles/builder/index.ts`, "utf8")
    await writeFile(`${code}/roles/builder/index.ts`, builder.replace(`"push.push",`, `"push.push",\n    "reach.around",`))
    const daemon = await buildersOn(await scratch(), NONE, code)
    const before = (await linesOf(daemon)).length
    const answer = await rpcAnswer(daemon, "tools.call", tendyToken(daemon, 0), { call: "reach.around", input: { parent: daemon.builder } })
    const after = (await linesOf(daemon)).length
    await daemon.stop()
    expect([answer.kind, after - before]).toEqual(["refused", 0])
  })
})

const ASKING_TOOL = `import { defineToolkit, done, refused, stampOf } from "tend"

const question = { question: "Which shelf?", options: [{ label: "Top", consequence: "the top shelf", lean: false, whole: null }, { label: "Low", consequence: "the low shelf", lean: false, whole: null }], several: false, ownWords: "none" }

export default defineToolkit({
  id: "asking",
  name: "Asking",
  settings: [],
  secrets: [],
  tools: {
    raise: {
      says: "Asks the person which shelf, under a key.",
      input: { key: "string" },
      onlyReads: false,
      call: async (tend, input) => tend.ask({ key: input.key, holdsUp: "the shelf", context: "Which shelf?", questions: [question], wait: { kind: "assumption", assumption: "the top shelf" }, answerBy: stampOf(tend.world.clock.now() + 3_600_000), argument: { kind: "none" }, field: { kind: "choice" } }),
    },
    open: {
      says: "Reads the open asks.",
      input: {},
      onlyReads: true,
      call: async (tend) => {
        const read = tend.openAsks()
        return read.kind === "asks" ? done("open", read.asks.map((one) => ({ key: one.key, ask: one.ask }))) : refused("denied", read.why)
      },
    },
  },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})
`

describe("a Tendy's open asks, read through the daemon's own composition", () => {
  test("the Tendy reads both its keyed asks by key and id, and once the person answers one only the other is open", async () => {
    const code = await realRolesCode()
    await mkdir(`${code}/toolkits/asking`)
    await writeFile(`${code}/toolkits/asking/index.ts`, ASKING_TOOL)
    const builder = await readFile(`${code}/roles/builder/index.ts`, "utf8")
    await writeFile(`${code}/roles/builder/index.ts`, builder.replace(`"push.push",`, `"push.push",\n    "asking.raise",\n    "asking.open",`))
    const daemon = await buildersOn(await scratch(), NONE, code)
    const token = tendyToken(daemon, 0)
    const askOf = (answer: Answer): string => (answer.kind === "queued" && answer.condition.on.kind === "asks" ? String(answer.condition.on.asks[0]) : JSON.stringify(answer))
    const shed = askOf(await rpcAnswer(daemon, "tools.call", token, { call: "asking.raise", input: { key: "shed" } }))
    const lamp = askOf(await rpcAnswer(daemon, "tools.call", token, { call: "asking.raise", input: { key: "lamp" } }))
    const before = await rpcAnswer(daemon, "tools.call", token, { call: "asking.open", input: {} })
    await rpc(daemon, "asks.answer", daemon.app, { ask: shed, version: 1, replies: [{ kind: "picked", labels: ["Top"] }] })
    const after = await rpcAnswer(daemon, "tools.call", token, { call: "asking.open", input: {} })
    await daemon.stop()
    expect<unknown>([before, after]).toEqual([
      { kind: "done", done: { open: [{ key: "shed", ask: shed }, { key: "lamp", ask: lamp }] } },
      { kind: "done", done: { open: [{ key: "lamp", ask: lamp }] } },
    ])
  })
})

describe("a toolkit's code reads the facts of the daemon it runs in, and runs its own tool on the machine keeping Home", () => {
  const FACTS = `import { defineToolkit, done, refused, type Json } from "tend"

export default defineToolkit({
  id: "facts",
  name: "Facts",
  settings: [],
  secrets: [],
  tools: {
    here: { says: "This machine and its build.", input: {}, onlyReads: true, call: async (tend) => done("here", { machine: tend.machine, build: tend.build }) },
    atHome: { says: "The machine keeping Home and its build.", input: {}, onlyReads: true, call: async (tend) => tend.onMachine("local", "facts.here", {}) },
    runsOn: { says: "What each Tendy on the roster runs on.", input: {}, onlyReads: true, call: async (tend) => done("runsOn", tend.roster().entries.map((entry) => [entry.id, entry.runsOn]) as unknown as Json) },
    troubles: {
      says: "Health's troubles on this machine.",
      input: {},
      onlyReads: true,
      call: async (tend) => {
        const read = tend.troubles()
        return read.kind === "troubles" ? done("groups", read.groups as unknown as Json) : refused("denied", read.why)
      },
    },
    crash: { says: "Throws once so Health records a trouble.", input: {}, onlyReads: true, call: async () => { throw new Error("the pantry shelf stuck") } },
  },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})
`

  const factsPair = async (): Promise<{ readonly pair: Severable; readonly root: TendyId; readonly far: TendyId; readonly farToken: string }> => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    await writeFile(`${code}/toolkits/facts.ts`, FACTS)
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8")
    await writeFile(`${code}/roles/builder.ts`, builder.replace(`"shelf.put"]`, `"shelf.put", "facts.here", "facts.atHome", "facts.runsOn", "facts.troubles", "facts.crash"]`))
    const pair = await linkedPairOn(code, (under) => realBuild(`${under}/builds`, SDK), FAKE_REPO, "yolo", "dialing")
    const root = await homeOf(pair.home)
    const far = await startOn(pair.home, root, "devbox", "yolo")
    await listedOn(pair.far(), far)
    return { pair, root, far, farToken: tendyToken(pair.far(), 0) }
  }

  const factsCall = async (pair: Severable, token: string, call: string): Promise<Json> => (await rpc(pair.far(), "tools.call", token, { call, input: {} })).body as Json

  test("a toolkit's tool on devbox reads devbox and its build, and through tend.onMachine on local reads local and its build", async () => {
    const { pair, farToken } = await factsPair()
    const here = await factsCall(pair, farToken, "facts.here")
    const atHome = await factsCall(pair, farToken, "facts.atHome")
    await pair.stop()
    expect([here, atHome]).toEqual([
      { kind: "done", done: { here: { machine: "devbox", build: String(BUILD) } } },
      { kind: "done", done: { here: { machine: "local", build: String(BUILD) } } },
    ])
  })

  test("a toolkit's tool reads from the roster what each Tendy on its own machine runs on, and nothing for a Tendy across the link or for Home, which has not run", async () => {
    const { pair, root, far, farToken } = await factsPair()
    const near = await startOn(pair.home, root, "local", "yolo")
    await listedOn(pair.far(), near)
    const runsOnOf = (read: Json): ReadonlyMap<string, Json> => new Map((read as { readonly done: { readonly runsOn: readonly (readonly [string, Json])[] } }).done.runsOn)
    const onDevbox = runsOnOf(await factsCall(pair, farToken, "facts.runsOn"))
    const onLocal = runsOnOf((await rpc(pair.home, "tools.call", lastToken(pair.home), { call: "facts.runsOn", input: {} })).body as Json)
    await pair.stop()
    expect([onDevbox.get(far), onDevbox.get(near), onLocal.get(near), onLocal.get(far), onLocal.get(root)]).toEqual([{ program: "stand-in-devbox", model: null, effort: null }, null, { program: "stand-in", model: null, effort: null }, null, null])
  })

  test("with Home's daemon gone, tend.onMachine on local from devbox is refused in the link's words naming the machine you sit at without tools.run", async () => {
    const { pair, farToken } = await factsPair()
    await pair.home.stop()
    await leapedUntil(pair.clock, async () => (await firstData(pair.far())).data.machines, (machines) => machines.some((one) => one.kind === "notConnected"))
    const cut = await leaping(pair.clock, rpcAnswer(pair.far(), "tools.call", farToken, { call: "facts.atHome", input: {} }))
    await pair.stopFar()
    const fault = cut.kind === "refused" && cut.refusal.kind.kind === "machine" ? cut.refusal.kind.fault : null
    expect([fault?.id, fault?.procedure, cut.kind === "refused" ? cut.refusal.why : null]).toEqual(["local", "tools.run", "the link to the machine you sit at is down, so it got no answer"])
  })

  test("a trouble Health groups shows to a toolkit's tool on that machine with the same words and count, and a second one of the same kind raises the count", async () => {
    const { pair, root, farToken } = await factsPair()
    await startOn(pair.home, root, "local", "yolo")
    const homeToken = lastToken(pair.home)
    await factsCall(pair, farToken, "facts.crash")
    const onceTool = await factsCall(pair, farToken, "facts.troubles")
    const onceHealth = await rpcAnswer(pair.home, "daemon.report", pair.home.app, { machine: "devbox" })
    const onceOnHome = await rpcAnswer(pair.home, "tools.call", homeToken, { call: "facts.troubles", input: {} })
    await factsCall(pair, farToken, "facts.crash")
    const twiceTool = await factsCall(pair, farToken, "facts.troubles")
    const twiceHealth = await rpcAnswer(pair.home, "daemon.report", pair.home.app, { machine: "devbox" })
    await pair.stop()
    const groupsOf = (read: Json): readonly Json[] => ((read as { readonly done: { readonly groups: readonly Json[] } }).done.groups)
    const crashOf = (groups: readonly { readonly subject: string }[]) => groups.find((one) => one.subject === "facts.crash crashed") ?? null
    expect(crashOf(groupsOf(onceTool) as readonly { readonly subject: string }[])).toEqual(crashOf(onceHealth.groups))
    expect((crashOf(onceHealth.groups) as { readonly count: number } | null)?.count).toBe(1)
    expect(crashOf(groupsOf(twiceTool) as readonly { readonly subject: string }[])).toEqual(crashOf(twiceHealth.groups))
    expect((crashOf(twiceHealth.groups) as { readonly count: number } | null)?.count).toBe(2)
    expect(onceOnHome.kind === "done" ? crashOf(onceOnHome.done.groups as readonly { readonly subject: string }[]) : "refused").toBeNull()
  })
})

describe("Upkeep from your folder on both daemons: a report filed on either machine shows on the board Home's machine reads", () => {
  const LAMP = `import { defineToolkit, refused } from "tend"

export default defineToolkit({
  id: "lamp",
  name: "Lamp",
  settings: [],
  secrets: [],
  tools: {
    light: { says: "Lights the lamp on a shelf.", input: { shelf: "number" }, onlyReads: true, call: async (tend, input) => refused("denied", \`the shelf o/shed#\${input.shelf} is held by t-\${input.shelf * 7}x since \${new Date(tend.world.clock.now()).toISOString()}\`) },
  },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})
`
  const UPKEEP = resolve(ROOT, "tests/own/toolkits/upkeep")
  const MINUTE_MS = 60_000
  const HANDED_AS = "Up4Keep0S1"
  const kept = (path: string): boolean => !path.endsWith(".test.ts")

  const PEEKING = `import { done, type Tend } from "tend"

import upkeep from "./toolkit"

const FACTS = ["trouble:", "start:", "hold:", "first:"]

const factsIn = async (tend: Tend) => {
  const keys = (await tend.store.keys()).filter((key) => FACTS.some((prefix) => key.startsWith(prefix)))
  return Object.fromEntries(await Promise.all(keys.map(async (key) => [key, await tend.store.get(key)] as const)))
}

const seed = { says: "Keeps a fact as a test seeds it.", input: { key: "string", value: "string" } as const, onlyReads: false, call: async (tend: Tend, input: { readonly key: string; readonly value: string }) => done("seeded", (await tend.store.put(input.key, JSON.parse(input.value))).kind) }

export default { ...upkeep, tools: { ...upkeep.tools, peek: { says: "Answers what Upkeep keeps, for a test.", input: {}, onlyReads: true, call: async (tend: Tend) => done("kept", await factsIn(tend)) }, seed } }
`

  const upkeepIn = async (folder: string): Promise<void> => {
    await mkdir(`${folder}/toolkits`, { recursive: true })
    await cp(UPKEEP, `${folder}/toolkits/upkeep`, { recursive: true, filter: kept })
    await cp(`${folder}/toolkits/upkeep/index.ts`, `${folder}/toolkits/upkeep/toolkit.ts`)
    await writeFile(`${folder}/toolkits/upkeep/index.ts`, PEEKING)
  }

  type Row = { readonly title: string; readonly end: string; readonly group: string; readonly tags: readonly { readonly word: string }[] }

  const rowsOn = async (daemon: Daemon): Promise<readonly Row[]> => {
    const lines = await rpcAnswer(daemon, "tools.published", daemon.app, {})
    const read = lines.find((one) => one.name === "upkeep.reports")?.value as { readonly items: readonly Row[] } | undefined
    return read?.items ?? []
  }

  const upkeepPair = async (repoOf: RepoOf) => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    await writeFile(`${code}/toolkits/lamp.ts`, LAMP)
    await writeFile(`${code}/toolkits/push.ts`, await readFile(resolve(ROOT, "toolkits/push/index.ts"), "utf8"))
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8")
    await writeFile(`${code}/roles/builder.ts`, builder.replace(`"shelf.put"]`, `"shelf.put", "lamp.light"]`))
    const yours = await scratch()
    await upkeepIn(yours)
    await mkdir(`${yours}/roles`, { recursive: true })
    await cp(resolve(ROOT, "tests/own/roles/upkeep.ts"), `${yours}/roles/upkeep.ts`)
    const place = await scratch()
    await upkeepIn(`${place}/${HANDED_AS}`)
    await writeFile(`${place}/handed`, `${HANDED_AS}\n${"a".repeat(64)}\n${yours}\n`)
    const pair = await linkedPairWith(code, (under) => realBuild(`${under}/builds`, SDK), repoOf, "yolo", "dialing", place)
    await rpc(pair.home, "settings.writeHere", pair.home.app, { id: "code.own", path: [], value: yours })
    const root = await homeOf(pair.home)
    const far = await startOn(pair.home, root, "devbox", "yolo")
    await listedOn(pair.far(), far)
    return { pair, root, farToken: tendyToken(pair.far(), 0) }
  }

  const filedThrough = async (daemon: Daemon, token: string, shelf: number, title: string): Promise<Json> => {
    const lit = await rpcAnswer(daemon, "tools.call", token, { call: "lamp.light", input: { shelf } })
    const why = lit.kind === "refused" ? lit.refusal.why : JSON.stringify(lit)
    const filed = await rpcAnswer(daemon, "tools.call", token, { call: "upkeep.report", input: { title, tried: "I lit the lamp.", happened: `It said: ${why}`, expected: "The lamp to light.", evidence: [] } })
    return filed as unknown as Json
  }

  test("filed on devbox it answers reported and Home's machine lists it naming devbox and its Tend; filed on Home's machine it joins that row, which names both; devbox's own board reads devbox alone; with the link cut filing on devbox still answers and Home's machine names devbox as not read", async () => {
    const { pair, root, farToken } = await upkeepPair(FAKE_REPO)
    const onDevbox = await filedThrough(pair.far(), farToken, 41, "The lamp will not light")
    const first = await leapedUntil(pair.clock, () => rowsOn(pair.home), (rows) => rows.length > 0)
    await startOn(pair.home, root, "local", "yolo")
    const onHome = await filedThrough(pair.home, lastToken(pair.home), 97, "Cannot light the lamp")
    pair.clock.leap(MINUTE_MS)
    const both = await leapedUntil(pair.clock, () => rowsOn(pair.home), (rows) => rows[0]?.end.startsWith("twice") === true)
    const onDevboxOnly = await rowsOn(pair.far())
    await pair.cut()
    const whileCut = await filedThrough(pair.far(), farToken, 12, "The lamp will not light")
    pair.clock.leap(MINUTE_MS)
    const cut = await leapedUntil(pair.clock, () => rowsOn(pair.home), (rows) => rows.some((row) => row.group === "Machines not read"))
    await pair.stop()
    expect([onDevbox, onHome, whileCut]).toEqual([
      { kind: "done", done: { reported: { machine: "devbox", joined: "the first filing of this trouble on this machine" } } },
      { kind: "done", done: { reported: { machine: "local", joined: "the first filing of this trouble on this machine" } } },
      { kind: "done", done: { reported: { machine: "devbox", joined: "joined 1 earlier filing of this trouble on this machine" } } },
    ] as never)
    expect(first.map((row) => [row.title, row.end.split(", last")[0], row.tags.map((tag) => tag.word)])).toEqual([["The lamp will not light", "once on devbox", [expect.stringMatching(/^filed last by .+ in Home$/), "running Tend compose-test.1", "runs stand-in-devbox", "after lamp.light was refused"]]])
    expect(both.map((row) => [row.title, row.end.split(", last")[0]])).toEqual([["The lamp will not light", "twice on devbox and the machine you sit at"]])
    expect(onDevboxOnly.map((row) => [row.group, row.title, row.end.split(", last")[0]])).toEqual([["Reported", "The lamp will not light", "once on devbox"]])
    expect(cut.map((row) => [row.group, row.title, row.end.split(", last")[0]!.replace(/^since [^:]+: /, "")])).toEqual([
      ["Reported", "The lamp will not light", "twice on devbox and the machine you sit at"],
      ["Machines not read", "devbox could not be read", "the link to devbox is down, so it got no answer"],
    ])
  })

  const FLICKER = "backlog/shelf-lamp/issues/01-flicker.md"
  const HUM = "backlog/shelf-lamp/issues/02-hum.md"

  const ticketText = (id: string, title: string): string => `# ${id} — ${title}\n\nID: ${id}\nStatus: needs-triage\nCreated: 2026-01-03\n\n## What\n\nIt does.\n`

  const backlogRemote = async (folder: string, paths: readonly string[]): Promise<string> => {
    const bare = join(folder, "shed.git")
    await git(["init", "--quiet", "--bare", "--initial-branch=main", "--", bare], folder)
    const seed = join(folder, "seed")
    await git(["init", "--quiet", "--initial-branch=main", "--", seed], folder)
    await mkdir(join(seed, "backlog/shelf-lamp/issues"), { recursive: true })
    if (paths.includes(FLICKER)) await writeFile(join(seed, FLICKER), ticketText("SL-01", "The lamp flickers on the shelf"))
    if (paths.includes(HUM)) await writeFile(join(seed, HUM), ticketText("SL-02", "The lamp hums on the shelf"))
    await git(["add", "-A"], seed)
    await git(["commit", "--quiet", "-m", "docs(backlog): file the lamp"], seed)
    await git(["push", "--quiet", bare, "main"], seed)
    return `file://${bare}`
  }

  type Handed = { readonly kind: string; readonly key: string; readonly ticket: string; readonly waits: string }

  const fieldOf = (value: unknown, name: string): string => {
    const found = typeof value === "object" && value !== null ? Reflect.get(value, name) : null
    return typeof found === "string" ? found : ""
  }

  const handedOf = (answer: unknown): readonly Handed[] => {
    const items = Reflect.get(Object(Reflect.get(Object(answer), "done")), "items")
    return Array.isArray(items) ? items.map((one: unknown) => ({ kind: fieldOf(one, "kind"), key: fieldOf(one, "key"), ticket: fieldOf(one, "ticket"), waits: fieldOf(one, "waits") })) : []
  }

  const troubleKeys = (answer: unknown): readonly string[] => handedOf(answer).flatMap((one) => (one.kind === "trouble" ? [one.key] : []))

  const nth = (keys: readonly string[], at: number): string => {
    const key = keys[at]
    if (key === undefined) throw new Error(`no trouble ${at + 1} was handed`)
    return key
  }

  const whyOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : JSON.stringify(answer))

  type DeskRow = { readonly title: string; readonly group: string; readonly word: string | null }

  const deskOf = async (daemon: Daemon, tendy: TendyId): Promise<readonly DeskRow[]> => {
    const read = (await firstData(daemon)).data.tendies.find((one) => one.id === tendy)?.readings?.find((one) => one.source.name === "upkeep.backlog")?.read
    const value = read !== undefined && read.kind === "read" ? read.value : null
    const items = Reflect.get(Object(value), "items")
    return Array.isArray(items) ? items.map((one: unknown) => ({ title: fieldOf(one, "title"), group: fieldOf(one, "group"), word: fieldOf(one, "word") })) : []
  }

  const minutesUntil = async <T>(clock: LeapingClock, look: () => Promise<T>, holds: (seen: T) => boolean): Promise<T> => {
    for (let minutes = 0; minutes < 4; minutes += 1) {
      clock.leap(MINUTE_MS)
      for (let paces = 0; paces < 8; paces += 1) {
        await paced()
        const seen = await look()
        if (holds(seen)) return seen
      }
    }
    throw new Error(`four minutes went by waiting for ${holds}, and the last look saw ${JSON.stringify(await look())}`)
  }

  const minutesPass = async (clock: LeapingClock, minutes: number): Promise<void> => {
    for (let minute = 0; minute < minutes; minute += 1) {
      clock.leap(MINUTE_MS)
      await paced()
      await paced()
    }
  }

  const keeperBench = async (automations: "on" | "off") => {
    const { pair, root, farToken } = await upkeepPair(GIT_REPOS)
    await rpc(pair.home, "settings.write", pair.home.app, { tendy: root, id: "repository", path: [], value: await backlogRemote(await scratch(), [FLICKER, HUM]) })
    await rpc(pair.home, "settings.write", pair.home.app, { tendy: root, id: "automations", path: [], value: automations })
    await leapedUntil(pair.clock, async () => JSON.stringify((await rpc(pair.home, "code.yours", pair.home.app, { machine: "local" })).body), (seen) => seen.includes('"upkeep"'))
    const keeperOn = async (parent: TendyId) => {
      const started = await rpcAnswer(pair.home, "tendies.start", pair.home.app, { name: null, role: "upkeep", parent, brief: "", machine: "local", route: null, once: null })
      const tendy = TendyId.spelled(fieldOf(Reflect.get(Object(started), "done"), "started"))
      const token = lastToken(pair.home)
      return { tendy, call: (call: string, input: Json) => rpcAnswer(pair.home, "tools.call", token, { call: `upkeep.${call}`, input }) }
    }
    const kept = async (keeper: Awaited<ReturnType<typeof keeperOn>>): Promise<unknown> => Reflect.get(Object(Reflect.get(Object(await keeper.call("peek", {})), "done")), "kept")
    const wokenWith = (): readonly string[] => pair.home.program.deliveries().map((one) => one.text).filter((text) => text.includes("Call upkeep.next"))
    return { pair, root, farToken, keeperOn, kept, wokenWith }
  }

  test("two upkeep.ticket calls at once link one trouble to two tickets: one wins, the other is refused naming the ticket it is linked to, and one link is kept", async () => {
    const b = await keeperBench("off")
    await filedThrough(b.pair.far(), b.farToken, 41, "The lamp will not light")
    const keeper = await b.keeperOn(b.root)
    b.pair.clock.leap(MINUTE_MS)
    const key = nth(troubleKeys(await leapedUntil(b.pair.clock, () => keeper.call("next", {}), (answer) => troubleKeys(answer).length === 1)), 0)
    const [one, other] = await Promise.all([keeper.call("ticket", { ticket: FLICKER, trouble: key }), keeper.call("ticket", { ticket: HUM, trouble: key })])
    const facts = await b.kept(keeper)
    await b.pair.stop()
    const won = one.kind === "done" ? "The lamp flickers on the shelf" : "The lamp hums on the shelf"
    expect([[one.kind, other.kind].sort(), Object.keys(Object(facts)).length]).toEqual([["done", "refused"], 1])
    expect(whyOf(one.kind === "done" ? other : one)).toBe(`that trouble is linked to the open ticket "${won}" already: if the two tickets share a cause, join them with upkeep.join; if not, it stays linked to that ticket`)
  })

  test("one trouble reported on both machines and two upkeep.ticket calls at once to two tickets: exactly one ticket holds it, under one key, and the other call is refused naming that ticket", async () => {
    const b = await keeperBench("off")
    await filedThrough(b.pair.far(), b.farToken, 41, "The lamp will not light")
    await startOn(b.pair.home, b.root, "local", "yolo")
    await filedThrough(b.pair.home, lastToken(b.pair.home), 97, "Cannot light the lamp")
    const keeper = await b.keeperOn(b.root)
    b.pair.clock.leap(MINUTE_MS)
    await leapedUntil(b.pair.clock, () => rowsOn(b.pair.home), (rows) => rows[0]?.end.startsWith("twice") === true)
    const key = nth(troubleKeys(await leapedUntil(b.pair.clock, () => keeper.call("next", {}), (answer) => troubleKeys(answer).length === 1)), 0)
    const [one, other] = await Promise.all([keeper.call("ticket", { ticket: FLICKER, trouble: key }), keeper.call("ticket", { ticket: HUM, trouble: key })])
    const facts = await b.kept(keeper)
    await b.pair.stop()
    const won = one.kind === "done" ? { path: FLICKER, title: "The lamp flickers on the shelf" } : { path: HUM, title: "The lamp hums on the shelf" }
    expect([one.kind, other.kind].sort()).toEqual(["done", "refused"])
    expect(facts).toEqual({ [`trouble:${key}`]: { kind: "ticket", path: won.path } })
    expect(whyOf(one.kind === "done" ? other : one)).toBe(`that trouble is linked to the open ticket "${won.title}" already: if the two tickets share a cause, join them with upkeep.join; if not, it stays linked to that ticket`)
  })

  test("two Tendies in the role both keep: each links and drops at once, every fact is kept, and neither is refused", async () => {
    const b = await keeperBench("off")
    await filedThrough(b.pair.far(), b.farToken, 41, "The lamp will not light")
    await rpcAnswer(b.pair.far(), "tools.call", b.farToken, { call: "upkeep.report", input: { title: "The shelf creaks", tried: "I leaned on the shelf.", happened: "It creaked under one hand.", expected: "It to stay quiet.", evidence: [] } })
    await rpcAnswer(b.pair.far(), "tools.call", b.farToken, { call: "upkeep.report", input: { title: "The moon is too bright", tried: "I looked up.", happened: "It was bright.", expected: "Less moon.", evidence: [] } })
    const first = await b.keeperOn(b.root)
    const second = await b.keeperOn(b.root)
    b.pair.clock.leap(MINUTE_MS)
    const keys = troubleKeys(await leapedUntil(b.pair.clock, () => second.call("next", {}), (answer) => troubleKeys(answer).length === 3))
    const answers = await Promise.all([first.call("ticket", { ticket: FLICKER, trouble: nth(keys, 0) }), second.call("ticket", { ticket: HUM, trouble: nth(keys, 1) }), second.call("drop", { trouble: nth(keys, 2), why: "not Tend's to fix" })])
    const facts = await b.kept(first)
    const left = [troubleKeys(await first.call("next", {})), troubleKeys(await second.call("next", {}))]
    await b.pair.stop()
    expect(answers.map((one) => one.kind)).toEqual(["done", "done", "done"])
    expect(Object.values(Object(facts)).map((one) => JSON.stringify(one)).sort()).toEqual([`{"kind":"dropped","why":"not Tend's to fix"}`, `{"kind":"ticket","path":"${FLICKER}"}`, `{"kind":"ticket","path":"${HUM}"}`])
    expect(left).toEqual([[], []])
  })

  test("a keeper ended while its ask is open: the daemon ends the ask with it, so the new keeper is handed the ticket from its file alone, its board shows it under Filed, and it may ask again", async () => {
    const b = await keeperBench("off")
    const old = await b.keeperOn(b.root)
    const asked = await old.call("ask", { ticket: FLICKER, question: "Fix the flicker or replace the lamp?", answers: [{ label: "Fix it", consequence: "the lamp stays" }, { label: "Replace it", consequence: "a new lamp" }] })
    const waiting = await minutesUntil(b.pair.clock, () => deskOf(b.pair.home, old.tendy), (rows) => rows.some((row) => row.group === "Waits on you"))
    const openBefore = (await firstData(b.pair.home)).data.asks.filter((one) => one.from === old.tendy).length
    await rpc(b.pair.home, "tendies.end", b.pair.home.app, { tendy: old.tendy, why: "replaced" })
    const openAfter = (await until(() => firstData(b.pair.home), (seen) => !seen.data.asks.some((one) => one.from === old.tendy))).data.asks.length
    const fresh = await b.keeperOn(b.root)
    const handed = handedOf(await fresh.call("next", {})).find((one) => one.ticket === FLICKER)
    const shown = await minutesUntil(b.pair.clock, () => deskOf(b.pair.home, fresh.tendy), (rows) => rows.some((row) => row.title === "The lamp flickers on the shelf"))
    const again = await fresh.call("ask", { ticket: FLICKER, question: "Fix the flicker or replace the lamp?", answers: [{ label: "Fix it", consequence: "the lamp stays" }, { label: "Replace it", consequence: "a new lamp" }] })
    await b.pair.stop()
    const flicker = (rows: readonly DeskRow[]) => rows.find((row) => row.title === "The lamp flickers on the shelf")
    expect([asked.kind, openBefore, openAfter]).toEqual(["done", 1, 0])
    expect([flicker(waiting)?.group, flicker(waiting)?.word]).toEqual(["Waits on you", "Waits on your answer"])
    expect([handed?.waits.startsWith("Not looked at yet"), flicker(shown)?.group, flicker(shown)?.word, again.kind]).toEqual([true, "Filed", "Not looked at yet", "done"])
  })

  test("with Automations off nothing mails or wakes the keeper, and its tools and board still work", async () => {
    const b = await keeperBench("off")
    await filedThrough(b.pair.far(), b.farToken, 41, "The lamp will not light")
    const keeper = await b.keeperOn(b.root)
    b.pair.clock.leap(MINUTE_MS)
    const keys = troubleKeys(await leapedUntil(b.pair.clock, () => keeper.call("next", {}), (answer) => troubleKeys(answer).length === 1))
    const linked = await keeper.call("ticket", { ticket: FLICKER, trouble: nth(keys, 0) })
    const rows = await minutesUntil(b.pair.clock, () => deskOf(b.pair.home, keeper.tendy), (seen) => seen.length === 2)
    await minutesPass(b.pair.clock, 3)
    const woken = b.wokenWith()
    await b.pair.stop()
    expect([linked.kind, rows.map((row) => row.group), woken]).toEqual(["done", ["Filed", "Filed"], []])
  })

  test("the idle keeper is woken once for new work, and not again until more comes", async () => {
    const b = await keeperBench("on")
    await filedThrough(b.pair.far(), b.farToken, 41, "The lamp will not light")
    await b.keeperOn(b.root)
    const once = await minutesUntil(b.pair.clock, async () => b.wokenWith(), (seen) => seen.length === 1)
    await minutesPass(b.pair.clock, 3)
    const still = b.wokenWith()
    await rpcAnswer(b.pair.far(), "tools.call", b.farToken, { call: "upkeep.report", input: { title: "The shelf creaks", tried: "I leaned on the shelf.", happened: "It creaked under one hand.", expected: "It to stay quiet.", evidence: [] } })
    const twice = await minutesUntil(b.pair.clock, async () => b.wokenWith(), (seen) => seen.length === 2)
    await b.pair.stop()
    const said = (mail: string | undefined): string => (mail === undefined ? "" : mail.slice(mail.lastIndexOf("\n") + 1))
    expect([said(once[0]), still.length, said(twice[1])]).toEqual([
      "3 pieces of work wait for you in Tend's backlog. Call upkeep.next to see them, the most pressing first.",
      1,
      "4 pieces of work wait for you in Tend's backlog. Call upkeep.next to see them, the most pressing first.",
    ])
  })

  const blobOf = (text: string): string => {
    const bytes = new TextEncoder().encode(text)
    return new Bun.CryptoHasher("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex")
  }

  const seededBuilds = async (keeper: { readonly call: (call: string, input: Json) => Promise<unknown> }, at: number): Promise<void> => {
    const flicker = { path: FLICKER, blob: blobOf(ticketText("SL-01", "The lamp flickers on the shelf")) }
    const hum = { path: HUM, blob: blobOf(ticketText("SL-02", "The lamp hums on the shelf")) }
    const facts: readonly (readonly [string, Json])[] = [
      [`start:${FLICKER}@${flicker.blob}#1`, { kind: "started", ...flicker, n: 1, at, tendy: "t-fennel" }],
      [`start:${FLICKER}@${flicker.blob}#2`, { kind: "refused", ...flicker, n: 2, at, why: "the machine is busy" }],
      [`start:${HUM}@${hum.blob}#1`, { kind: "claimed", ...hum, n: 1, at }],
      [`hold:${HUM}@${hum.blob}`, { ...hum, tendy: "t-fennel", reason: "The spec names no lamp.", at }],
      [`first:${FLICKER}`, { path: FLICKER, at }],
    ]
    await Promise.all(facts.map(([key, value]) => keeper.call("seed", { key, value: JSON.stringify(value) })))
  }

  test("no read writes a kept fact on the daemon: links, drops, starts, holds and presses stay byte for byte through every source, upkeep.next, upkeep.waiting and refused calls by the keeper, a keeper whose garden has another repository, another Tendy, a Tendy on devbox and the person", async () => {
    const b = await keeperBench("on")
    await filedThrough(b.pair.far(), b.farToken, 41, "The lamp will not light")
    await rpcAnswer(b.pair.far(), "tools.call", b.farToken, { call: "upkeep.report", input: { title: "The moon is too bright", tried: "I looked up.", happened: "It was bright.", expected: "Less moon.", evidence: [] } })
    const keeper = await b.keeperOn(b.root)
    b.pair.clock.leap(MINUTE_MS)
    const keys = troubleKeys(await leapedUntil(b.pair.clock, () => keeper.call("next", {}), (answer) => troubleKeys(answer).length === 2))
    await keeper.call("ticket", { ticket: FLICKER, trouble: nth(keys, 0) })
    await keeper.call("drop", { trouble: nth(keys, 1), why: "not Tend's to fix" })
    await keeper.call("ask", { ticket: HUM, question: "Fix the hum?", answers: [{ label: "Yes", consequence: "it is fixed" }, { label: "No", consequence: "it hums" }] })
    await seededBuilds(keeper, Date.parse("2026-01-05T09:00:00Z"))
    const seeded = await b.kept(keeper)
    const lead = TendyId.spelled(fieldOf(Reflect.get(Object(await rpcAnswer(b.pair.home, "tendies.start", b.pair.home.app, { name: null, role: "builder", parent: b.root, brief: "", machine: "local", route: null, once: null })), "done"), "started"))
    await rpc(b.pair.home, "settings.write", b.pair.home.app, { tendy: lead, id: "repository", path: [], value: await backlogRemote(await scratch(), [HUM]) })
    const elsewhere = await b.keeperOn(lead)
    const elsewhereRead = await minutesUntil(b.pair.clock, () => elsewhere.call("next", {}), (answer) => handedOf(answer).length > 0 && handedOf(answer).every((one) => one.ticket !== FLICKER))
    await startOn(b.pair.home, b.root, "local", "yolo")
    const otherToken = lastToken(b.pair.home)
    const calls: readonly (readonly [string, Json])[] = [
      ["upkeep.next", {}],
      ["upkeep.waiting", {}],
      ["upkeep.ticket", { ticket: HUM, trouble: nth(keys, 0) }],
      ["upkeep.ticket", { ticket: "backlog/shelf-lamp/issues/09-gone.md", trouble: nth(keys, 0) }],
      ["upkeep.join", { ticket: FLICKER, into: FLICKER }],
      ["upkeep.join", { ticket: FLICKER, into: "backlog/shelf-lamp/issues/09-gone.md" }],
      ["upkeep.ask", { ticket: HUM, question: "Fix the hum?", answers: [{ label: "Yes", consequence: "it is fixed" }, { label: "No", consequence: "it hums" }] }],
      ["upkeep.drop", { trouble: nth(keys, 0), why: "x" }],
      ["upkeep.first", { ticket: FLICKER }],
    ]
    const asEach = async (daemon: Daemon, token: string | null) => Promise.all(calls.map(([call, input]) => rpcAnswer(daemon, "tools.call", token, { call, input })))
    const byKeeper = await Promise.all(calls.map(([call, input]) => keeper.call(call.slice("upkeep.".length), input)))
    const byElsewhere = await Promise.all(calls.map(([call, input]) => elsewhere.call(call.slice("upkeep.".length), input)))
    const byOther = await asEach(b.pair.home, otherToken)
    const byFar = await asEach(b.pair.far(), b.farToken)
    const byPerson = await Promise.all(calls.map(([call, input]) => rpc(b.pair.home, "tools.call", b.pair.home.app, { call, input })))
    await minutesUntil(b.pair.clock, () => deskOf(b.pair.home, keeper.tendy), (rows) => rows.some((row) => row.group === "Waits on you"))
    const after = await b.kept(keeper)
    await b.pair.stop()
    expect(byKeeper.map((one) => one.kind)).toEqual(["done", "done", "refused", "refused", "refused", "refused", "refused", "refused", "refused"])
    expect([handedOf(elsewhereRead).some((one) => one.ticket === HUM), byElsewhere.map((one) => one.kind)]).toEqual([true, ["done", "done", "refused", "refused", "refused", "refused", "done", "refused", "refused"]])
    expect([...byOther, ...byFar].filter((one) => one.kind !== "refused")).toEqual([])
    expect(byPerson.map((one) => one.status)).toEqual(calls.map(() => 401))
    expect(Object.keys(Object(seeded)).length).toBe(7)
    expect(JSON.stringify(after)).toBe(JSON.stringify(seeded))
  })
})

describe("a garden's repository fetched through the daemon's own composition", () => {
  const PROBE = `import { defineToolkit, done } from "tend"

export default defineToolkit({
  id: "probe",
  name: "Probe",
  settings: [],
  secrets: [],
  tools: {
    fetched: { says: "Asks Tend to fetch this garden's repository.", input: {}, onlyReads: true, call: async (tend) => done("fetched", await tend.fetched()) },
  },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})
`

  test("a garden here with no repository is refused in Tend's words, and once it has one, its Tendy on another machine is told it is fetched where the garden stands, named as the person sees that machine", async () => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    await writeFile(`${code}/toolkits/probe.ts`, PROBE)
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8")
    await writeFile(`${code}/roles/builder.ts`, builder.replace(`"shelf.put"]`, `"shelf.put", "probe.fetched"]`))
    const pair = await linkedPairWith(code, (under) => realBuild(`${under}/builds`, SDK), FAKE_REPO, "yolo", "dialing", null)
    const root = await homeOf(pair.home)
    await startOn(pair.home, root, "local", "yolo")
    const here = await rpcAnswer(pair.home, "tools.call", lastToken(pair.home), { call: "probe.fetched", input: {} })
    await rpcAnswer(pair.home, "settings.write", pair.home.app, { tendy: root, id: "repository", path: [], value: "https://github.com/o/shed.git" })
    const far = await startOn(pair.home, root, "devbox", "yolo")
    await listedOn(pair.far(), far)
    const there = await rpcAnswer(pair.far(), "tools.call", tendyToken(pair.far(), 0), { call: "probe.fetched", input: {} })
    await pair.stop()
    expect([here, there]).toEqual([done("fetched", { kind: "refused", why: NO_REPOSITORY_TO_FETCH }), done("fetched", { kind: "elsewhere", why: elsewhereWords("local") })])
    expect(elsewhereWords("local")).toBe("this garden stands on the machine you sit at, so its repository is fetched there, not here")
  })
})

const PICKER = ASKER.replace(`"messages.mail"]`, `"messages.mail", "reach.told"]`)

const picking = async (): Promise<Asking> => {
  const code = await scratch()
  await cp(ACCEPTANCE, code, { recursive: true })
  await cp(MESSAGES, `${code}/toolkits/messages.ts`)
  await writeFile(`${code}/toolkits/reach.ts`, REACH_TOOL)
  await writeFile(`${code}/roles/asker.ts`, PICKER)
  return askingOn(code, await scratch())
}

const FIVE = { question: "Start these five project gardens, with these words?", options: [{ label: "Yes, start all five", consequence: "the five gardens start", lean: true }, { label: "Change first", consequence: "nothing starts yet", lean: false }], words: "none" }

const WHEN = { question: "Start them tonight?", options: [{ label: "Tonight", consequence: "they start at once", lean: true }, { label: "Tomorrow", consequence: "they wait for morning", lean: false }], words: "none" }

const raiseOf = async (daemon: Daemon, token: string, questions: readonly Json[]): Promise<string> => {
  const body = (await rpc(daemon, "tools.call", token, { call: "messages.ask", input: { ...(shelfAsk() as Record<string, Json>), questions: [...questions] } })).body
  const answer = decoded(answerCodec, body)
  return answer.kind === "queued" && answer.condition.on.kind === "asks" ? answer.condition.on.asks[0]! : ""
}

const toldOn = async (daemon: Daemon, token: string, tendy: TendyId): Promise<Told> => ((await rpc(daemon, "tools.call", token, { call: "reach.told", input: { tendy } })).body as { readonly done: { readonly told: Told } }).done.told

const personRows = async (daemon: Daemon, tendy: TendyId): Promise<readonly Json[]> =>
  (await rowsOf(daemon, tendy)).flatMap((row) => (row.kind === "person" ? [{ words: row.words, how: row.how as Json }] : []))

const START_FIVE: GatedCall = {
  check: "check-five" as never,
  caller: { kind: "tendy", who: { kind: "tendy", tendy: "t-asker" as TendyId }, role: "asker" as never, garden: "t-asker" as TendyId },
  gated: { kind: "tool", call: "garden.start" as never, input: { name: "five gardens" }, onlyReads: false },
  at: new Date(FAKE_START).toISOString() as never,
  madeBy: { kind: "caller" },
}

describe("an option the person picks on a Tendy's question is a line they said to it, by answering", () => {
  test("the asker's transcript and what it was told hold the pick beside the question, its program hears only Tend's letter, and the check of garden.start shows the pick as citable", async () => {
    const daemon = await picking()
    const asker = await startUnder(daemon, "asker", await homeOf(daemon))
    const token = tendyToken(daemon, 0)
    daemon.program.play([{ kind: "say", text: "I will ask first" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy: asker, words: "Start nothing else, no Tendy and no work, until I answer", id: sayOf("start nothing else"), goes: "now", files: [] })
    await until(() => rowsOf(daemon, asker), (rows) => rows.some((row) => row.kind === "agent"))
    const ask = await raiseOf(daemon, token, [FIVE])
    await rpc(daemon, "asks.answer", daemon.app, { ask, version: 1, replies: [{ kind: "picked", labels: ["Yes, start all five"] }] })
    await until(() => mailRows(daemon, asker), (rows) => rows.length > 0)
    const told = await toldOn(daemon, token, asker)
    const rows = await personRows(daemon, asker)
    const heard = daemon.program.deliveries().map((one) => one.text)
    await daemon.stop()
    const picked = { kind: "answered", ask, context: "shipping the shelf", question: FIVE.question, options: FIVE.options.map((one) => ({ label: one.label, consequence: one.consequence })), picked: ["Yes, start all five"], page: { kind: "none" } } as Json
    expect(rows).toEqual([
      { words: "Start nothing else, no Tendy and no work, until I answer", how: { kind: "typed" } },
      { words: "Yes, start all five", how: picked },
    ])
    expect(told.said.map((line) => [line.line, line.how as Json])).toEqual([
      ["Start nothing else, no Tendy and no work, until I answer", { kind: "typed" }],
      ["Yes, start all five", picked],
    ])
    expect(heard.filter((text) => text.includes("Yes, start all five")).map((text) => text.includes(`[tend answer] ${ask}`))).toEqual([true])
    const words = checkWords(START_FIVE, { reason: "No rule matched.", helper: "safety-reviewer", needsWords: false }, [{ tendy: asker, telling: { kind: "told", told } }])
    expect(words).toContain(fenced("The question as they saw it:", FIVE.question))
    expect(words).toContain(fenced("The option they picked, whose words an allow quotes:", "Yes, start all five"))
  })

  test("each question picked on is its own line beside its own question", async () => {
    const daemon = await picking()
    const asker = await startUnder(daemon, "asker", await homeOf(daemon))
    const ask = await raiseOf(daemon, tendyToken(daemon, 0), [FIVE, WHEN])
    await rpc(daemon, "asks.answer", daemon.app, { ask, version: 1, replies: [{ kind: "picked", labels: ["Yes, start all five"] }, { kind: "picked", labels: ["Tomorrow"] }] })
    await until(() => mailRows(daemon, asker), (rows) => rows.length > 0)
    const rows = await personRows(daemon, asker)
    await daemon.stop()
    expect(rows).toEqual([
      { words: "Yes, start all five", how: { kind: "answered", ask, context: "shipping the shelf", question: FIVE.question, options: FIVE.options.map((one) => ({ label: one.label, consequence: one.consequence })), picked: ["Yes, start all five"], page: { kind: "none" } } },
      { words: "Tomorrow", how: { kind: "answered", ask, context: "shipping the shelf", question: WHEN.question, options: WHEN.options.map((one) => ({ label: one.label, consequence: one.consequence })), picked: ["Tomorrow"], page: { kind: "none" } } },
    ])
  })

  test("an ask withdrawn by its asker, or closed by another Tendy, without an answer leaves no such line", async () => {
    const daemon = await picking()
    const home = await homeOf(daemon)
    const asker = await startUnder(daemon, "asker", home)
    const other = await startUnder(daemon, "asker", home)
    const withdrawn = await raiseOf(daemon, tendyToken(daemon, 0), [FIVE])
    const closed = await raiseOf(daemon, tendyToken(daemon, 0), [WHEN])
    await rpc(daemon, "tools.call", tendyToken(daemon, 0), { call: "messages.withdraw", input: { ask: withdrawn, why: "the person said it in chat" } })
    await rpc(daemon, "tools.call", tendyToken(daemon, 1), { call: "messages.withdraw", input: { ask: closed, why: "it went stale" } })
    await until(() => mailRows(daemon, asker), (rows) => rows.length > 0)
    const rows = [await personRows(daemon, asker), await personRows(daemon, other)]
    const open = await listedAsks(daemon)
    await daemon.stop()
    expect([rows, open]).toEqual([[[], []], []])
  })
})

const ANSWERED_AT = "2026-11-30T08:15:00.000Z"

const OLD_ASK = "ask-picked-on-0-1-24"

const oldAsk = (asker: TendyId, id: string, question: Json): Json => ({
  id,
  from: asker,
  askedBy: "tendy",
  key: `five-${id}`,
  holdsUp: "the five gardens",
  version: 1,
  changes: [],
  overdue: false,
  argument: { kind: "none" },
  context: "starting the project gardens",
  questions: [question],
  wait: { kind: "blocks" },
  raisedAt: "2026-11-30T08:00:00.000Z",
  answerBy: "2026-11-30T09:00:00.000Z",
  field: { kind: "choice" },
})

const FIVE_KEPT = { question: FIVE.question, options: [{ label: "Yes, start all five", consequence: "the five gardens start", lean: true, whole: null }, { label: "Change first", consequence: "nothing starts yet", lean: false, whole: null }], several: false, ownWords: "none" }

const PICKS_PASSED = partKey(["asks-picks", "kept"])

const keptBeside = async (under: string, parts: readonly (readonly [string, Json])[], passed: readonly (readonly [PartKey, Json | null])[]): Promise<void> => {
  const writing = await openWriter(realWorld(), `${under}/state`, "the compose test, as 0.1.24 kept it")
  if (writing.kind !== "opened") throw new Error(writing.kind)
  await writing.writer.commit(() => new Map<PartKey, Json | null>([...parts.map(([id, part]) => [partKey(["asks", id]), part] as const), ...passed]))
  await writing.writer.close()
}

const keptOn = (under: string, parts: readonly (readonly [string, Json])[]): Promise<void> => keptBeside(under, parts, [[PICKS_PASSED, null]])

const oldPart = (asker: TendyId, id: string, n: number, state: Json): Json => ({ n, asker: "the asker", ask: oldAsk(asker, id, FIVE_KEPT), raisedBy: "itself", programId: null, state })

const oldLetter = (id: string): Json => ({ from: { kind: "tend" }, key: `ask-answer-${id}`, body: `[tend answer] ${id} — 1. ${FIVE.question} → Yes, start all five`, handed: true })

const pickRows = async (daemon: Daemon, tendy: TendyId): Promise<readonly Json[]> =>
  (await rpcAnswer(daemon, "tendies.transcript", daemon.app, { tendy, at: null })).rows.flatMap((one) => (one.row.kind === "person" && one.row.how.kind === "answered" ? [{ words: one.row.words, at: one.at, how: one.row.how as Json }] : []))

describe("an option the person picked before this build, kept only in the asks, becomes a line said to the asker at the next start", () => {
  test("a daemon started over an ask answered by a pick on 0.1.24 shows that pick in what the Tendy was told, at the time Tend kept for the answer, citable in the check of the call it asked", async () => {
    const first = await picking()
    const asker = await startUnder(first, "asker", await homeOf(first))
    await first.stop()
    await keptOn(first.under, [[OLD_ASK, oldPart(asker, OLD_ASK, 1, { kind: "answered", at: ANSWERED_AT, values: ["Yes, start all five"], typed: [], order: 1, letter: oldLetter(OLD_ASK) })]])
    const second = await first.restart()
    await startUnder(second, "asker", await homeOf(second))
    const told = await toldOn(second, tendyToken(second, 0), asker)
    const rows = await pickRows(second, asker)
    await second.stop()
    const picked = { kind: "answered", ask: OLD_ASK, context: "starting the project gardens", question: FIVE.question, options: FIVE_KEPT.options.map((one) => ({ label: one.label, consequence: one.consequence })), picked: ["Yes, start all five"], page: { kind: "none" } } as Json
    expect(told.said.map((line) => [line.line, line.how as Json])).toEqual([["Yes, start all five", picked]])
    expect(rows).toEqual([{ words: "Yes, start all five", at: ANSWERED_AT, how: picked }])
    const words = checkWords(START_FIVE, { reason: "No rule matched.", helper: "safety-reviewer", needsWords: false }, [{ tendy: asker, telling: { kind: "told", told } }])
    expect(words).toContain(fenced("The question as they saw it:", FIVE.question))
    expect(words).toContain(fenced("The option they picked, whose words an allow quotes:", "Yes, start all five"))
  })

  test("a second start adds no second line for the same pick", async () => {
    const first = await picking()
    const asker = await startUnder(first, "asker", await homeOf(first))
    await first.stop()
    await keptOn(first.under, [[OLD_ASK, oldPart(asker, OLD_ASK, 1, { kind: "answered", at: ANSWERED_AT, values: ["Yes, start all five"], typed: [], order: 1, letter: oldLetter(OLD_ASK) })]])
    const second = await first.restart()
    const once = await pickRows(second, asker)
    const third = await second.restart()
    const twice = await pickRows(third, asker)
    await third.stop()
    expect([once.length, twice.length]).toEqual([1, 1])
  })

  test("an ask closed or withdrawn without an answer, or answered in the person's own words, adds no line", async () => {
    const first = await picking()
    const asker = await startUnder(first, "asker", await homeOf(first))
    await first.stop()
    await keptOn(first.under, [
      ["ask-closed-on-0-1-24", oldPart(asker, "ask-closed-on-0-1-24", 1, { kind: "closed", at: ANSWERED_AT, why: "it went stale", closer: "quiet fern", order: 1, letter: { from: { kind: "tend" }, key: "ask-closed-ask-closed-on-0-1-24", body: "[closed ask]", handed: true } })],
      ["ask-withdrawn-on-0-1-24", oldPart(asker, "ask-withdrawn-on-0-1-24", 2, { kind: "withdrawn", at: ANSWERED_AT, why: "the person said it in chat", order: 2 })],
      ["ask-words-on-0-1-24", oldPart(asker, "ask-words-on-0-1-24", 3, { kind: "answered", at: ANSWERED_AT, values: [IN_THEIR_WORDS], typed: ["only the kitchen for now"], order: 3, letter: oldLetter("ask-words-on-0-1-24") })],
    ])
    const second = await first.restart()
    const rows = await personRows(second, asker)
    await second.stop()
    expect(rows).toEqual([])
  })
})

const FIVE_WORDS = "Kitchen: cupboards, worktop and lights.\nShed: shelves and a bench.\nAttic: insulation.\nGarage: a door that closes.\nCellar: keep it dry."

const pageAsking = async (): Promise<Asking> => {
  const code = await reachCode()
  await boardBeside(code)
  await cp(MESSAGES, `${code}/toolkits/messages.ts`)
  const builder = await readFile(`${code}/roles/builder.ts`, "utf8")
  await writeFile(`${code}/roles/builder.ts`, builder.replace(`"reach.name"]`, `"reach.name", "board.page", "messages.ask"]`))
  return askingOn(code, await scratch())
}

const fenced = (header: string, piece: string): string => `${header}\n\`\`\`\`\n${piece}\n\`\`\`\``

describe("a pick keeps what the person saw when they picked, and the check shows each part of it in a fence of its own", () => {
  test("the context, the question, each option with what it said it would do, and the page's words as they stood when the person picked, even after the Tendy redraws the page", async () => {
    const daemon = await pageAsking()
    const tendy = await startUnder(daemon, "builder", await homeOf(daemon))
    const token = tendyToken(daemon, 0)
    const tool = async (call: string, input: Json): Promise<Answer> => await rpcAnswer(daemon, "tools.call", token, { call, input })
    await tool("board.page", { region: "canvas", page: "plan", markdown: FIVE_WORDS })
    const asked = await tool("messages.ask", { ...(shelfAsk() as Record<string, Json>), context: "starting the project gardens", argument: { kind: "page", region: "canvas" }, questions: [FIVE] })
    const ask = asked.kind === "queued" && asked.condition.on.kind === "asks" ? asked.condition.on.asks[0]! : JSON.stringify(asked)
    await rpc(daemon, "asks.answer", daemon.app, { ask, version: 1, replies: [{ kind: "picked", labels: ["Yes, start all five"] }] })
    await tool("board.page", { region: "canvas", page: "plan", markdown: "Boathouse: the slip and the doors." })
    const told = await toldOn(daemon, token, tendy)
    await daemon.stop()
    const options = FIVE.options.map((one) => ({ label: one.label, consequence: one.consequence }))
    expect(told.said.map((line) => [line.line, line.how as Json])).toEqual([["Yes, start all five", { kind: "answered", ask, context: "starting the project gardens", question: FIVE.question, options, picked: ["Yes, start all five"], page: { kind: "shown", words: FIVE_WORDS } }]])
    const words = checkWords(START_FIVE, { reason: "No rule matched.", helper: "safety-reviewer", needsWords: false }, [{ tendy, telling: { kind: "told", told } }])
    expect(words).toContain(fenced("An option the person picked in answer to a question this Tendy asked them, which an allow may cite as words: [{ tendy, quote }] for a call that does what the question asked. What the Tendy said it was doing when it asked:", "starting the project gardens"))
    expect(words).toContain(fenced("The question as they saw it:", FIVE.question))
    expect(words).toContain(fenced("The option they picked, whose words an allow quotes:", "Yes, start all five"))
    expect(words).toContain(fenced("What the option they picked said it would do:", "the five gardens start"))
    expect(words).toContain(fenced("Another option they were shown:", "Change first"))
    expect(words).toContain(fenced("What it said it would do:", "nothing starts yet"))
    expect(words).toContain(fenced("The page the question pointed at, as it stood when they picked:", FIVE_WORDS))
    expect(words).not.toContain("Boathouse")
  })
})

describe("a pick kept before this build on an ask that pointed at a page", () => {
  test("keeps the context and the options from the kept ask, and the check says Tend did not keep the page as the person saw it, so the pick does not cover what the question leaves to it", async () => {
    const first = await picking()
    const asker = await startUnder(first, "asker", await homeOf(first))
    await first.stop()
    const onPage = { ...(oldPart(asker, OLD_ASK, 1, { kind: "answered", at: ANSWERED_AT, values: ["Yes, start all five"], typed: [], order: 1, letter: oldLetter(OLD_ASK) }) as Record<string, Json>) }
    const ask = { ...(onPage.ask as Record<string, Json>), argument: { kind: "page", region: "canvas" } }
    await keptOn(first.under, [[OLD_ASK, { ...onPage, ask }]])
    const second = await first.restart()
    await startUnder(second, "asker", await homeOf(second))
    const told = await toldOn(second, tendyToken(second, 0), asker)
    await second.stop()
    const options = FIVE_KEPT.options.map((one) => ({ label: one.label, consequence: one.consequence }))
    expect(told.said.map((line) => line.how as Json)).toEqual([{ kind: "answered", ask: OLD_ASK, context: "starting the project gardens", question: FIVE.question, options, picked: ["Yes, start all five"], page: { kind: "unkept", region: "canvas" } }])
    const words = checkWords(START_FIVE, { reason: "No rule matched.", helper: "safety-reviewer", needsWords: false }, [{ tendy: asker, telling: { kind: "told", told } }])
    expect(words).toContain(fenced("The question pointed at a page on the board that Tend did not keep as the person saw it, so this pick does not cover what the question leaves to that page, such as words a call carries from it. Where the page was:", "canvas"))
  })
})

describe("a line the person picked on an ask", () => {
  test("is not a point to go back to, since its words were Tend's option and not typed into the composer", async () => {
    const first = await picking()
    const asker = await startUnder(first, "asker", await homeOf(first))
    await first.stop()
    await keptOn(first.under, [[OLD_ASK, oldPart(asker, OLD_ASK, 1, { kind: "answered", at: ANSWERED_AT, values: ["Yes, start all five"], typed: [], order: 1, letter: oldLetter(OLD_ASK) })]])
    const second = await first.restart()
    await startUnder(second, "asker", await homeOf(second))
    const rows = (await rpcAnswer(second, "tendies.transcript", second.app, { tendy: asker, at: null })).rows
    const row = rows.find((one) => one.row.kind === "person" && one.row.how.kind === "answered")!.n
    const back = (await rpc(second, "tendies.goBack", second.app, { tendy: asker, row })).body
    await second.stop()
    expect(back).toEqual({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: BACK_NOT_YOURS } })
  })
})

describe("a pick kept before this build, answered before the person's last go-back in that conversation", () => {
  test("is not written at start, as a typed line from before the go-back stays cut", async () => {
    const first = await picking()
    const asker = await startUnder(first, "asker", await homeOf(first))
    first.program.play([{ kind: "say", text: "on it" }])
    await rpc(first, "tendies.say", first.app, { tendy: asker, words: "plan the five gardens", id: sayOf("plan the five gardens"), goes: "now", files: [] })
    const said = await until(async () => (await rpcAnswer(first, "tendies.transcript", first.app, { tendy: asker, at: null })).rows, (rows) => rows.some((one) => one.row.kind === "agent"))
    const row = said.find((one) => one.row.kind === "person")!.n
    const back = await until(async () => (await rpc(first, "tendies.goBack", first.app, { tendy: asker, row })).body as { readonly kind: string }, (body) => body.kind !== "refused")
    await first.stop()
    await keptOn(first.under, [[OLD_ASK, oldPart(asker, OLD_ASK, 1, { kind: "answered", at: "2025-12-01T08:15:00.000Z", values: ["Yes, start all five"], typed: [], order: 1, letter: oldLetter(OLD_ASK) })]])
    const second = await first.restart()
    await startUnder(second, "asker", await homeOf(second))
    const told = await toldOn(second, tendyToken(second, 0), asker)
    await second.stop()
    expect([back.kind, told.said]).toEqual(["done", []])
  })
})

const pagePicked = async (draw: (tool: (call: string, input: Json) => Promise<Answer>) => Promise<void>, redraw: (tool: (call: string, input: Json) => Promise<Answer>) => Promise<void>): Promise<Json> => {
  const daemon = await pageAsking()
  const tendy = await startUnder(daemon, "builder", await homeOf(daemon))
  const token = tendyToken(daemon, 0)
  const tool = async (call: string, input: Json): Promise<Answer> => await rpcAnswer(daemon, "tools.call", token, { call, input })
  await draw(tool)
  const asked = await tool("messages.ask", { ...(shelfAsk() as Record<string, Json>), argument: { kind: "page", region: "canvas" }, questions: [FIVE] })
  const ask = asked.kind === "queued" && asked.condition.on.kind === "asks" ? asked.condition.on.asks[0]! : JSON.stringify(asked)
  await redraw(tool)
  await rpc(daemon, "asks.answer", daemon.app, { ask, version: 1, replies: [{ kind: "picked", labels: ["Yes, start all five"] }] })
  const told = await toldOn(daemon, token, tendy)
  await daemon.stop()
  return (told.said[0]?.how as { readonly page: Json } | undefined)?.page ?? null
}

describe("the page a pick keeps is only words Tend can show were the ones in view", () => {
  test("a page drawn as html is not kept as words, since its source can hold what the person never saw", async () => {
    const page = await pagePicked(async (tool) => { await tool("board.page", { region: "canvas", page: "plan", html: `<p>Kitchen</p><p hidden>Boathouse</p>` }) }, async () => {})
    expect(page).toEqual({ kind: "unkept", region: "canvas" })
  })

  test("a page redrawn while the ask was open is not kept, since the person may have answered on either", async () => {
    const page = await pagePicked(async (tool) => { await tool("board.page", { region: "canvas", page: "plan", markdown: FIVE_WORDS }) }, async (tool) => { await tool("board.page", { region: "canvas", page: "plan", markdown: "Boathouse: the slip and the doors." }) })
    expect(page).toEqual({ kind: "unkept", region: "canvas" })
  })

  test("a page redrawn to other words and back while the ask was open is not kept, since the person may have read the other words", async () => {
    const page = await pagePicked(
      async (tool) => { await tool("board.page", { region: "canvas", page: "plan", markdown: FIVE_WORDS }) },
      async (tool) => {
        await tool("board.page", { region: "canvas", page: "plan", markdown: "Kitchen: cupboards only." })
        await tool("board.page", { region: "canvas", page: "plan", markdown: FIVE_WORDS })
      },
    )
    expect(page).toEqual({ kind: "unkept", region: "canvas" })
  })
})

describe("the start-up pass that writes picks kept before this build", () => {
  test("runs once: an answered ask found at a later start, after the pass was done, writes no line", async () => {
    const first = await picking()
    const asker = await startUnder(first, "asker", await homeOf(first))
    await first.stop()
    await keptOn(first.under, [])
    const second = await first.restart()
    await second.stop()
    await keptBeside(first.under, [[OLD_ASK, oldPart(asker, OLD_ASK, 1, { kind: "answered", at: ANSWERED_AT, values: ["Yes, start all five"], typed: [], order: 1, letter: oldLetter(OLD_ASK) })]], [])
    const third = await second.restart()
    const rows = await pickRows(third, asker)
    await third.stop()
    expect(rows).toEqual([])
  })
})

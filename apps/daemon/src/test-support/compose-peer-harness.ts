import { expect } from "bun:test"
import { BACK_NOT_YOURS } from "../turns/index"
import { ISOLATE_FLAG, type IsolateCommand } from "../isolate/index"
import { existsSync } from "node:fs"
import { chmod, cp, mkdir, mkdtemp, readdir, readFile, readlink, realpath, rm, stat, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Call, shownRegions, BuildId, isRecord, placeWordsOf, type MoveChoice, howSaid, keptFallbacksOf, pickedCredential, pressKept, RegionId, DRAFT_BYTES, DRAFT_TOO_LARGE, GARDENER, ModelId, PageId, PLANT_WORDS, ProgramName, startedBy, TendyId, ToolkitId, type Answer, type SourceRead, type Letter, type NewComment, type ArchivedLine, type GardenBoard, type Json, type Region, type MoveWaiting, type ListedSetting, type PaletteHistory, type TendyLine, type TranscriptRow, SayId, SEGMENT_BYTES, type WholeSegment, PROCEDURES, type AnswerOf, type Decoder, type Download, type ProcedureName, type Pickable, list, text, struct, whole, json, nullable, at, answer as answerCodec, listedSetting, type Skill } from "../../../../packages/protocol/src/index"
import { WIRE_MARK } from "../../../../packages/protocol/src/wire"
import { decoded } from "../../../../packages/protocol/test-support/decoded"
import { fakeAdapters, fakeProgram, type FakeProgram } from "../../../../packages/programs/src/fake"
import { done, doneAll, pagedAnswer, queued, refused } from "../../../../packages/tend/src/answers"
import { landedAnswer } from "../../../../packages/tend/src/land"
import { defineToolkit } from "../../../../packages/tend/src/toolkit"
import * as tendSdk from "../../../../packages/tend/src/index"
import { HOME_STANDS_IN_NO_GARDEN } from "../../../../packages/tend/src/tend"
import { elsewhereWords, NO_REPOSITORY_TO_FETCH } from "../../../../packages/tend/src/fetched"
import { NAMED_BY_A_TENDY } from "../../../../packages/tend/src/starting"
import type { GatedCall, Told } from "../../../../packages/tend/src/ports"
import { checkWords } from "../../../../toolkits/safety-rules/review"
import { CredentialName, Effort, NONE, WindowName, type Capabilities, type Program, type ProgramEvent, type Route } from "../../../../packages/programs/src/index"
import { UNSAID } from "../../../../packages/programs/src/models"
import { fakePipe } from "../../../../packages/pipe/src/fake"
import type { Channel, Pipe } from "../../../../packages/pipe/src/index"
import { fakeRepo, type FakeRepo } from "../../../../packages/repo/src/fake"
import { parseRemote, type Remote, type Repo } from "../../../../packages/repo/src/index"
import { GITHUB } from "../../../../packages/world/src/github"
import { gitRepo } from "../../../../packages/repo/src/real"
import type { Data } from "../../../../packages/view/src/index"
import { dataReader, errorFrame, type Line } from "../../../../packages/client/src/index"
import { dataContract } from "../../../../packages/view/src/contract"
import { homeKnownOf } from "../../../../packages/view/src/set-up"
import { FAKE_START, fakeLines, manualClock, resting, type ManualClock, type Resting } from "../../../../packages/world/src/fake"
import { parseBranch, parseCommitId, type Branch, type BuiltFrom, type Command, type MachineId, type Clock, type Output, type Sockets, type World } from "../../../../packages/world/src/index"
import { installedTendFolders, installForHome, installUnder, type Install, type System } from "../../../../packages/world/src/install"
import { realWorld } from "../../../../packages/world/src/real"
import { callOf, compose, GATE_SAFETY, refusedUnder, NO_MODEL_SETTINGS, safetyOf, START_PHASES, type Composed, type ModelSettings } from "../compose"
import type { Safety } from "../gate/index"
import { loadRegistry } from "../registry/index"
import { BEAT_MS, type Build } from "../loader/index"
import { farLink, handedLinkCredential, link, linkServing, mintLinkCredential, PING_WAIT_MS, type Link, type LinkCredential, type ListedAt } from "../link/index"
import type { ThisMachine } from "../machines/here"
import { FAR_LISTED, LISTED_WAIT_MS } from "../machines/listings"
import { ASK_AGAIN_MS } from "../machines/waiting"
import { FAR_BUILD } from "../machines/linking"
import { ANYTHING, LadderName, NO_PROGRAM_CHOSEN, REST, stampOf } from "../models/index"
import { LOOPBACK_SETTLES_MS } from "../models/sign-in"
import { cachedRealBuild } from "../test-support/cached-build"
import { pointsAt } from "../loader/sdk"
import { TOKEN_VARIABLE } from "../runs/index"
import { partKey } from "../runtime/stores"
import { beforeSlotOf, keptWords, openBuildWriter, openWriter, parsePartKey, type PartKey } from "../state/index"
import { diagnostics, type Diagnostics } from "../diagnostics/index"
import { createDaemonRuntime, type DaemonRuntime } from "../scope/daemon-runtime"
import { daemonStop, STOP_GRACE_MS } from "../scope/stop"
import { fakeSecretStore } from "../settings/fake"
import { relayInProcess } from "../../../relay/test-support/recording"
import { sealedClient } from "../phone/test-support/phone"
import { UNPAIRS_ITSELF } from "../phone/index"
import { startRelay } from "../../../relay/src/program"
import type { SecretStore } from "../settings/index"
import { fetchOver } from "../mcp-proxy/index"
import { fakeOAuthMcpServer, NO_SECRET_CARRIED, type FakeClients, type FakeOAuthMcpServer, type FakeTool } from "../mcp-proxy/fake-server"
import { worktrees } from "../worktrees/index"
import { HIDDEN_ANSWER } from "../asks/index"
import { cutOffWords } from "../machines/applied"
import { notWritten } from "../machines/route"
import { PLANT_NAMES } from "../tendies/names"
import { skillDescription } from "../../../../packages/tend/src/role"
import { asideFolderOf, type Copy } from "../tendies/home-copy"
import { ASK_DEADLINE_MS, FAR_HOME, FAR_HOME_BACK, FAR_HOME_COPY, homeOlderWords, homeUnreadWords, MOVE_AGAIN_MS } from "../tendies/home-move"
import { DERIVED_PROVIDED } from "../settings/test-support/provided"
import { BOX2, DIALING_HOME, FAKE_REPO, LEAP_MS, MESSAGES, SDK, WORDS, boardBeside, chosen, firstData, homeOf, homePlacedOn, kindOfBody, leapedFor, leapedUntil, linesOf, linkKind, linkedPairOn, linkedThree, listedOn, partsOf, reachCode, realBuild, rpc, rpcAnswer, said, sayOf, shaping, shelfAsk, startOn, started, stateValuesOf, tendyToken, until, type Daemon, type Pair, type Severable, type Three } from "./compose-harness"

export const PLAN = PageId.spelled("plan")

export const PLAN_WORDS = "# Plan\n\nShip on Friday."

export const PAGE_READ = { revision: 1, body: { kind: "markdown", markdown: PLAN_WORDS } }

export const BUILT = (under: string): Build => realBuild(`${under}/builds`, SDK)

export const keptCode = async (): Promise<string> => {
    const code = await reachCode()
    await boardBeside(code)
    await cp(MESSAGES, `${code}/toolkits/messages.ts`)
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8")
    await writeFile(`${code}/roles/builder.ts`, builder.replace(`"reach.name"]`, `"reach.name", "board.page", "messages.ask"]`))
    return code
  }

export const keptPair = async (): Promise<Severable> => linkedPairOn(await keptCode(), BUILT, FAKE_REPO, "yolo", "dialing")

export const tool = async (daemon: Daemon, token: string, call: string, input: Json): Promise<Answer> => await rpcAnswer(daemon, "tools.call", token, { call, input })

export const atHome = async (pair: Pair): Promise<{ readonly root: TendyId; readonly near: TendyId; readonly token: string }> => {
    const root = await homeOf(pair.home)
    const near = await startOn(pair.home, root, "local", "yolo")
    await listedOn(pair.far(), near)
    return { root, near, token: tendyToken(pair.home, 0) }
  }

export const paged = (daemon: Daemon, token: string): Promise<Answer> => tool(daemon, token, "board.page", { region: "canvas", page: PLAN, body: { kind: "markdown", markdown: PLAN_WORDS } })

export const raised = async (daemon: Daemon, token: string): Promise<string> => {
    const answer = await tool(daemon, token, "messages.ask", shelfAsk())
    return answer.kind === "queued" && answer.condition.on.kind === "asks" ? answer.condition.on.asks[0]! : JSON.stringify(answer)
  }

export const dataUntil = async (daemon: Daemon, holds: (data: Data) => boolean): Promise<Data> => (await until(() => firstData(daemon), (seen) => holds(seen.data))).data

export const boardOn = (data: Data, tendy: TendyId): GardenBoard | null => data.tendies.find((one) => one.id === tendy)?.board ?? null

export const sameBoard = (one: Data, other: Data, tendy: TendyId): boolean => JSON.stringify(boardOn(one, tendy)) === JSON.stringify(boardOn(other, tendy))

export const VAULT_TOOL = `import { defineToolkit, done } from "tend"

export default defineToolkit({
  id: "vault",
  name: "Vault",
  needs: "Needs nothing beside it.",
  settings: [],
  secrets: [{ id: "vault.key", label: "Vault key" }],
  tools: { peek: { says: "Says whether the vault's key is given.", input: {}, onlyReads: true, calledBy: "anyone", call: async () => done("peeked", null) } },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`

export const rootCode = async (): Promise<string> => {
    const code = await keptCode()
    await writeFile(`${code}/toolkits/vault.ts`, VAULT_TOOL)
    const gardener = await readFile(`${code}/roles/gardener.ts`, "utf8")
    await writeFile(`${code}/roles/gardener.ts`, gardener.replace(`"pantry.take"]`, `"pantry.take", "messages.ask", "board.page", "vault.peek"]`))
    return code
  }

export const rootPair = async (): Promise<Severable> => linkedPairOn(await rootCode(), BUILT, FAKE_REPO, "yolo", "dialing")

export const rootSpoken = async (pair: Pair, root: TendyId): Promise<string> => {
    await listedOn(pair.far(), root)
    const before = pair.home.program.launches().length
    const said = await rpc(pair.far(), "tendies.say", pair.far().app, { tendy: root, words: "hello Home, from devbox", id: sayOf("hello Home, from devbox"), goes: "now", files: [], pointed: [] })
    expect(kindOfBody(said.body)).toBe("done")
    await until(async () => pair.home.program.launches().length, (seen) => seen > before)
    return tendyToken(pair.home, before)
  }

export const sorted = (rows: readonly string[]): readonly string[] => [...rows].sort()

export const treeOf = (data: Data) => ({
    tendies: sorted(data.tendies.map((one) => JSON.stringify([one.id, one.parent, one.machine, one.name, one.role]))),
    asks: sorted(data.asks.map((one) => `${one.id} ${one.from}`)),
    drawn: sorted(data.drawn.map((one) => `${one.by} ${one.region}`)),
    pages: sorted(data.pages.map((one) => `${one.tendy} ${one.page} ${one.revision}`)),
    threads: sorted(data.threads.map((one) => `${one.id} ${one.tendy}`)),
  })

export const parentsHeld = (data: Data): boolean => data.tendies.every((one) => one.parent === null || data.tendies.some((held) => held.id === one.parent))

export const devboxPair = async (): Promise<Severable> => linkedPairOn(await rootCode(), BUILT, FAKE_REPO, "yolo", "devbox")

export const movedTo = async (daemon: Daemon, machine: string): Promise<Answer> => decoded(answerCodec, (await rpc(daemon, "tendies.moveHome", daemon.app, { machine })).body)

export const homePartsOf = (parts: readonly string[], root: TendyId, ask: string): readonly string[] => parts.filter((part) => (part.split("/").includes(root) && !part.startsWith("moved/")) || part === "settings/home" || part === `asks/${ask}`).sort()

export const homeSettingsOf = async (daemon: Daemon): Promise<readonly (readonly [string, Json])[]> => (await rpcAnswer(daemon, "settings.list", daemon.app, {})).filter((one) => one.chosen).map((one) => [one.setting.id, one.setting.value] as const)

export const rootsOn = async (daemon: Daemon): Promise<readonly (readonly [TendyId, string])[]> => (await linesOf(daemon)).filter((one) => one.parent === null).map((one) => [one.id, one.machine] as const)

export const homeIdle = (daemon: Daemon, root: TendyId): Promise<readonly TendyLine[]> => until(() => linesOf(daemon), (lines) => ["idle", "waitingOnYou"].includes(lines.find((one) => one.id === root)?.state.kind ?? ""))

export const personWords = (rows: readonly TranscriptRow[]): readonly string[] => rows.flatMap((row) => (row.kind === "person" ? [row.words] : []))

export const keptCopyOn = async (daemon: Daemon): Promise<Copy | null> => {
    const at = join(daemon.under, "state", "home-copy.json")
    return existsSync(at) ? (JSON.parse(await readFile(at, "utf8")) as Copy) : null
  }

export const sentOf = (pair: Severable, procedure: string): number => pair.sent().filter((line) => line.includes(`"procedure":"${procedure}"`)).length

const PING_LINE = JSON.stringify({ kind: "ping" })
const PONG_LINE = JSON.stringify({ kind: "pong" })

const framesIn = (lines: readonly string[], frame: string): number => lines.filter((line) => line.trim() === frame).length

export const cycled = async (pair: Severable): Promise<void> => {
    const hellos = sentOf(pair, FAR_HOME_BACK)
    pair.clock.leap(MOVE_AGAIN_MS)
    await until(async () => [sentOf(pair, FAR_HOME_BACK), framesIn(pair.sent(), PING_LINE), framesIn(pair.heard(), PONG_LINE)] as const, ([sent, pings, pongs]) => sent > hellos && pongs >= pings)
  }

export const textUnder = async (folder: string): Promise<string> => {
    if (!existsSync(folder)) return ""
    const names = await readdir(folder, { recursive: true })
    const read = await Promise.all(names.map(async (name) => ((await stat(join(folder, name))).isFile() ? await readFile(join(folder, name), "utf8") : "")))
    return read.join("\n")
  }

export const refusalOfBody = (body: Json): readonly [string, string] => {
    const answer = decoded(answerCodec, body)
    return answer.kind === "refused" ? [answer.refusal.kind.kind, answer.refusal.why] : [answer.kind, ""]
  }

export const partValue = async (daemon: Daemon, key: string): Promise<Json> => {
    return (await stateValuesOf(daemon)).get(key) ?? null
  }

export const holdsHome = async (daemon: Daemon, root: TendyId): Promise<readonly boolean[]> => {
    const parts = await partsOf(daemon)
    const kept = parts.includes("roster/home") ? await partValue(daemon, "roster/home") : null
    const mine = isRecord(kept) && Array.isArray(kept.homes) ? kept.homes.find((one) => isRecord(one) && one.home === root) : null
    return [parts.includes(`roster/tendies/${root}`), isRecord(mine) && isRecord(mine.mark) && mine.mark.kind === "moving"]
  }

export const homeOnly = (pair: Severable, home: Daemon, machine: string): Promise<readonly (readonly (readonly [TendyId, string])[])[]> =>
    leapedUntil(pair.clock, async () => [await rootsOn(home), await rootsOn(pair.far())], (seen) => seen.every((one) => one.length === 1 && one[0]![1] === machine))

export const STOPPED_BEFORE_SENDING = "the daemon stopped before it sent Home"

export const farAgain = async (pair: Severable, was: Daemon): Promise<Daemon> => {
    const far = await until(async () => pair.far(), (seen) => seen !== was)
    await until(() => linesOf(far).catch(() => null), (lines) => lines !== null)
    return far
  }

export const readsFailing = (failing: () => boolean) => (world: World, machine: ThisMachine): World => {
    if (machine.kind !== "dialing") return world
    const read = async (path: string): Promise<Uint8Array> => {
      if (failing() && path.includes("/conversations/")) throw new Error(STOPPED_BEFORE_SENDING)
      return world.files.read(path)
    }
    return { ...world, files: { ...world.files, read } }
  }

export const DISK_FULL = "the disk on devbox is full"

export const writesFailing = (failing: () => boolean) => (world: World, machine: ThisMachine): World => {
    if (machine.kind !== "linked") return world
    const writePrivate = async (path: string, bytes: Uint8Array): Promise<void> => {
      if (failing() && path.includes("/conversations/")) throw new Error(DISK_FULL)
      return world.files.writePrivate(path, bytes)
    }
    return { ...world, files: { ...world.files, writePrivate } }
  }

export const heardHere = async (daemon: Daemon, root: TendyId, words: string): Promise<boolean> => {
    const said = await rpc(daemon, "tendies.say", daemon.app, { tendy: root, words, id: sayOf(words), goes: "now", files: [], pointed: [] })
    if (kindOfBody(said.body) !== "done") return false
    await until(async () => daemon.program.deliveries().map((one) => one.text).join("\n"), (texts) => texts.includes(words))
    return true
  }

export const SLOW_TRY_MS = 60_000

export const readsCounted = (failing: () => boolean, tried: { reads: number }) => (world: World, machine: ThisMachine): World => {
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

export const MOVING_TO_DEVBOX = "Home is already moving to devbox: wait for it to answer, or press Stop the move on its row in Settings, under Machines."

export const WRITES_WAIT = "Home is moving to devbox, so nothing is written to it here until it has arrived or the move is stopped: try again then."

export const refusedWhy = (body: Json): string => {
    if (isRecord(body) && isRecord(body.refusal) && typeof body.refusal.why === "string") return body.refusal.why
    if (isRecord(body) && isRecord(body.error) && typeof body.error.why === "string") return body.error.why
    return JSON.stringify(body)
  }

export const stopped = async (daemon: Daemon, choice: MoveChoice): Promise<Json> => (await rpc(daemon, "tendies.stopMove", daemon.app, { choice })).body

export const readsFailingIn = async (work: (failing: (on: boolean) => void) => Promise<void>): Promise<void> => {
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

export const tookBeforeTheStop = async (pair: Severable, root: TendyId, failing: (on: boolean) => void): Promise<Json> => {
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

export const homeState = async (daemon: Daemon, root: TendyId): Promise<unknown> => (await linesOf(daemon)).find((one) => one.id === root)?.state ?? null

export const CHOOSES = { kind: "chooses", to: "devbox" }

export const keptWhileTaken = async (pair: Severable, root: TendyId): Promise<Json> => {
    pair.stall()
    const pressing = rpc(pair.home, "tendies.moveHome", pair.home.app, { machine: "devbox" }).catch(() => null)
    await until(async () => (await holdsHome(pair.far(), root))[0], (held) => held === true)
    await leapedUntil(pair.clock, () => linkKind(pair.home), (kind) => kind !== "connected")
    await pressing
    return stopped(pair.home, "keep")
  }

export const firstVault = (bodies: readonly string[]): boolean => bodies.some((body) => body.includes(WORDS))

export const linkTo = async (daemon: Daemon, machine: string): Promise<string> => (await rpcAnswer(daemon, "machines.links", daemon.app, {})).find((one) => one.machine === machine)?.link.kind ?? "none"

export const twoHomes = async (): Promise<{ readonly three: Three; readonly root: TendyId; readonly own: TendyId }> => {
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

export const followed = async (three: Three, rounds: number): Promise<void> => {
    for (let round = 0; round < rounds; round += 1) {
      three.clock.leap(MOVE_AGAIN_MS)
      await leapedFor(three.clock, 3 * LEAP_MS)
    }
  }

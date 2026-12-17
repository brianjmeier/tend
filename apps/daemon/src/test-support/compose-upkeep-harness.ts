import { BACK_NOT_YOURS } from "../turns/index"
import { ISOLATE_FLAG, type IsolateCommand } from "../isolate/index"
import { existsSync } from "node:fs"
import { chmod, cp, mkdir, mkdtemp, readdir, readFile, readlink, realpath, rm, stat, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Call, shownRegions, BuildId, isRecord, placeWordsOf, type MoveChoice, howSaid, keptFallbacksOf, pickedCredential, pressKept, RegionId, DRAFT_BYTES, DRAFT_TOO_LARGE, GARDENER, ModelId, PageId, PLANT_WORDS, ProgramName, TendyId, ToolkitId, type Answer, type SourceRead, type Letter, type NewComment, type ArchivedLine, type GardenBoard, type Json, type Region, type MoveWaiting, type ListedSetting, type PaletteHistory, type TendyLine, type TranscriptRow, SayId, SEGMENT_BYTES, type WholeSegment, PROCEDURES, type AnswerOf, type Decoder, type Download, type ProcedureName, type Pickable, list, text, struct, whole, json, nullable, at, answer as answerCodec, listedSetting, type Skill } from "../../../../packages/protocol/src/index"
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
import { HIDDEN_ANSWER, IN_THEIR_WORDS } from "../asks/index"
import { cutOffWords } from "../machines/applied"
import { notWritten } from "../machines/route"
import { PLANT_NAMES } from "../tendies/names"
import { skillDescription } from "../../../../packages/tend/src/role"
import { asideFolderOf, type Copy } from "../tendies/home-copy"
import { ASK_DEADLINE_MS, FAR_HOME, FAR_HOME_BACK, FAR_HOME_COPY, homeOlderWords, homeUnreadWords, MOVE_AGAIN_MS } from "../tendies/home-move"
import { DERIVED_PROVIDED } from "../settings/test-support/provided"
import { ACCEPTANCE, GIT_BIN, GIT_ENV, GIT_REPOS, ROOT, SDK, UNTOLD, cachedCode, cachedTemplate, chosen, composedWith, daemonOf, restingLeaps, firstData, git, homeOf, lastToken, launched, linesOf, linkedPairWith, realBuild, rpc, rpcAnswer, scratch, startOn, started, tendyToken, until, type Daemon, type RepoOf, type RestingClock } from "./compose-harness"

export const LAMP = `import { defineToolkit, refused } from "tend"

export default defineToolkit({
  id: "lamp",
  name: "Lamp",
  needs: "Needs nothing beside it.",
  settings: [],
  secrets: [],
  tools: {
    light: { says: "Lights the lamp on a shelf.", input: { shelf: "number" }, onlyReads: true, call: async (tend, input) => refused("denied", \`the shelf o/shed#\${input.shelf} is held by t-\${input.shelf * 7}x since \${new Date(tend.world.clock.now()).toISOString()}\`) },
  },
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

export const UPKEEP = resolve(ROOT, "tests/own/toolkits/upkeep")

export const MINUTE_MS = 60_000

export const HANDED_AS = "Up4Keep0S1"

export const kept = (path: string): boolean => !path.endsWith(".test.ts")

export const PEEKING = `import { done, type Tend } from "tend"

import { buildsKept } from "./builds"
import { againstFor, askReviewer, briefedStart, claimed } from "./fill"
import { approvedChange, patchOf } from "./review"
import upkeep from "./toolkit"

const FACTS = ["trouble:", "start:", "hold:", "first:", "handin:", "review:", "verdict:", "told:"]

const factsIn = async (tend: Tend) => {
  const keys = (await tend.store.keys()).filter((key) => FACTS.some((prefix) => key.startsWith(prefix)))
  return Object.fromEntries(await Promise.all(keys.map(async (key) => [key, await tend.store.get(key)] as const)))
}

const seed = { says: "Keeps a fact as a test seeds it.", input: { key: "string", value: "string" } as const, onlyReads: false, call: async (tend: Tend, input: { readonly key: string; readonly value: string }) => done("seeded", (await tend.store.put(input.key, JSON.parse(input.value))).kind) }

const half = {
  says: "Claims a start and asks Tend for it, then stops before keeping Tend's answer, as a daemon stopped between the two would.",
  input: { path: "string", blob: "string" } as const,
  onlyReads: false,
  call: async (tend: Tend, input: { readonly path: string; readonly blob: string }) => {
    if (tend.caller.kind !== "tendy") return done("half", "not a Tendy")
    const keeper = tend.caller.who.tendy
    await claimed(tend, input.path, input.blob, 1, keeper, tend.world.clock.now())
    const tried = await briefedStart(tend, input, 1, keeper)
    return tried.kind === "started" ? done("started", tried.tendy) : done("half", tried.kind)
  },
}

const main = { says: "Answers the head of main the keeper read last, for a test.", input: {}, onlyReads: true, call: async (tend: Tend) => done("main", Reflect.get(Object(await tend.store.get("backlog.main")), "head") ?? null) }

const halfReview = {
  says: "Asks review.assign for a Reviewer of a hand-in, then stops before keeping its answer, as a daemon stopped between the two would.",
  input: { builder: "string", round: "number" } as const,
  onlyReads: false,
  call: async (tend: Tend, input: { readonly builder: string; readonly round: number }) => {
    if (tend.caller.kind !== "tendy") return done("half", "not a Tendy")
    const handIn = (await buildsKept(tend.store)).handIns.find((one) => one.builder === input.builder && one.round === input.round)
    if (handIn === undefined) return done("half", "nothing handed in")
    const against = await againstFor(tend, handIn)
    if (against === null) return done("half", "nothing it is for")
    return done("asked", (await askReviewer(tend, handIn, against)).kind)
  },
}

const patched = { says: "Answers the patch Upkeep hashes for a commit, for a test.", input: { commit: "string" } as const, onlyReads: true, call: async (tend: Tend, input: { readonly commit: string }) => done("patched", await patchOf(tend, input.commit)) }

const approves = {
  says: "Answers whether a commit is the change a Reviewer approved, for a test.",
  input: { builder: "string", commit: "string" } as const,
  onlyReads: true,
  call: async (tend: Tend, input: { readonly builder: string; readonly commit: string }) => {
    const one = await patchOf(tend, input.commit)
    return one.kind === "patch" ? done("approves", approvedChange(await buildsKept(tend.store), input.builder, one.patch)) : done("approves", one.why)
  },
}

export default { ...upkeep, tools: { ...upkeep.tools, main, peek: { says: "Answers what Upkeep keeps, for a test.", input: {}, onlyReads: true, call: async (tend: Tend) => done("kept", await factsIn(tend)) }, seed, half, halfReview, patched, approves } }
`

export const upkeepIn = async (folder: string): Promise<void> => {
    await mkdir(`${folder}/toolkits`, { recursive: true })
    await cp(UPKEEP, `${folder}/toolkits/upkeep`, { recursive: true, filter: kept })
    await cp(`${folder}/toolkits/upkeep/index.ts`, `${folder}/toolkits/upkeep/toolkit.ts`)
    await writeFile(`${folder}/toolkits/upkeep/index.ts`, PEEKING)
  }

export type Row = { readonly title: string; readonly end: string; readonly group: string; readonly tags: readonly { readonly word: string }[] }

export const rowsOn = async (daemon: Daemon): Promise<readonly Row[]> => {
    const lines = await rpcAnswer(daemon, "tools.published", daemon.app, {})
    const read = lines.find((one) => one.name === "upkeep.reports")?.value as { readonly items: readonly Row[] } | undefined
    return read?.items ?? []
  }

const upkeepCode = (): Promise<string> =>
    cachedCode("upkeep-code", async (code) => {
      await cp(ACCEPTANCE, code, { recursive: true })
      await writeFile(`${code}/toolkits/lamp.ts`, LAMP)
      await writeFile(`${code}/toolkits/push.ts`, await readFile(resolve(ROOT, "toolkits/push/index.ts"), "utf8"))
      await writeFile(`${code}/toolkits/tendy.ts`, await readFile(resolve(ROOT, "toolkits/tendy/index.ts"), "utf8"))
      await writeFile(`${code}/toolkits/review.ts`, await readFile(resolve(ROOT, "toolkits/review/index.ts"), "utf8"))
      const builder = await readFile(`${code}/roles/builder.ts`, "utf8")
      await writeFile(`${code}/roles/builder.ts`, builder.replace(`"shelf.put"]`, `"shelf.put", "lamp.light"]`))
    })

const upkeepYours = (roles: readonly string[]): Promise<string> =>
    cachedCode(`upkeep-yours:${roles.join(",")}`, async (yours) => {
      await upkeepIn(yours)
      await mkdir(`${yours}/roles`, { recursive: true })
      await Promise.all(roles.map((role) => cp(resolve(ROOT, `tests/own/roles/${role}.ts`), `${yours}/roles/${role}.ts`)))
    })

export const upkeepPair = async (repoOf: RepoOf) => {
    const [code, yours, place] = await Promise.all([
      upkeepCode(),
      upkeepYours(["upkeep"]),
      cachedTemplate("upkeep-place", async (dir) => {
        await upkeepIn(`${dir}/${HANDED_AS}`)
        await writeFile(`${dir}/handed`, `${HANDED_AS}\n${"a".repeat(64)}\n${await upkeepYours(["upkeep"])}\n`)
      }),
    ])
    const pair = await linkedPairWith(code, (under) => realBuild(`${under}/builds`, SDK), repoOf, "yolo", "dialing", place)
    await rpc(pair.home, "settings.writeHere", pair.home.app, { id: "code.own", path: [], value: yours })
    const root = await homeOf(pair.home)
    const started = await rpcAnswer(pair.home, "tendies.start", pair.home.app, { name: null, role: "builder", parent: root, brief: "", machine: "devbox", route: null, works: { kind: "garden" }, once: null, reads: { kind: "tip" }, tells: "nobody" })
    const far = TendyId.spelled(fieldOf(Reflect.get(Object(started), "done"), "started"))
    await minutesUntil(pair.clock, async () => [...(await linesOf(pair.home)), ...(await linesOf(pair.far()))], (lines) => lines.filter((one) => one.id === far).length === 2)
    await chosen(pair.home, far, "yolo")
    return { pair, root, farToken: tendyToken(pair.far(), 0) }
  }

const upkeepHome = async (roles: readonly string[]) => {
    const [code, yours, under] = await Promise.all([upkeepCode(), upkeepYours(roles), scratch()])
    const clock = restingLeaps()
    const home = await daemonOf(await composedWith(code, (at) => realBuild(`${at}/builds`, SDK), GIT_REPOS, UNTOLD, under, [], clock), under)
    const root = await homeOf(home)
    await chosen(home, root, "yolo")
    await rpc(home, "settings.writeHere", home.app, { id: "code.own", path: [], value: yours })
    return { home, clock, root, stop: () => home.stop() }
  }

export const filedThrough = async (daemon: Daemon, token: string, shelf: number, title: string): Promise<Json> => {
    const lit = await rpcAnswer(daemon, "tools.call", token, { call: "lamp.light", input: { shelf } })
    const why = lit.kind === "refused" ? lit.refusal.why : JSON.stringify(lit)
    const filed = await rpcAnswer(daemon, "tools.call", token, { call: "upkeep.report", input: { title, tried: "I lit the lamp.", happened: `It said: ${why}`, expected: "The lamp to light.", evidence: [] } })
    return filed as unknown as Json
  }

export const FLICKER = "backlog/shelf-lamp/issues/01-flicker.md"

export const HUM = "backlog/shelf-lamp/issues/02-hum.md"

export const ticketText = (id: string, title: string): string => `# ${id} — ${title}\n\nID: ${id}\nStatus: needs-triage\nCreated: 2026-01-03\n\n## What\n\nIt does.\n`

export const backlogRemote = async (folder: string, paths: readonly string[]): Promise<string> => {
    const template = await cachedTemplate(`backlog:${[...paths].sort().join(",")}`, async (tpl) => {
      const bare = join(tpl, "shed.git")
      await git(["init", "--quiet", "--bare", "--initial-branch=main", "--", bare], tpl)
      const seed = join(tpl, "seed")
      await git(["init", "--quiet", "--initial-branch=main", "--", seed], tpl)
      await mkdir(join(seed, "backlog/shelf-lamp/issues"), { recursive: true })
      if (paths.includes(FLICKER)) await writeFile(join(seed, FLICKER), ticketText("SL-01", "The lamp flickers on the shelf"))
      if (paths.includes(HUM)) await writeFile(join(seed, HUM), ticketText("SL-02", "The lamp hums on the shelf"))
      await git(["add", "-A"], seed)
      await git(["commit", "--quiet", "-m", "docs(backlog): file the lamp"], seed)
      await git(["push", "--quiet", bare, "main"], seed)
    })
    await cp(template, folder, { recursive: true })
    return `file://${join(folder, "shed.git")}`
  }

export type Handed = { readonly kind: string; readonly key: string; readonly ticket: string; readonly waits: string }

export const fieldOf = (value: unknown, name: string): string => {
    const found = typeof value === "object" && value !== null ? Reflect.get(value, name) : null
    return typeof found === "string" ? found : ""
  }

export const handedOf = (answer: unknown): readonly Handed[] => {
    const items = Reflect.get(Object(Reflect.get(Object(answer), "done")), "items")
    return Array.isArray(items) ? items.map((one: unknown) => ({ kind: fieldOf(one, "kind"), key: fieldOf(one, "key"), ticket: fieldOf(one, "ticket"), waits: fieldOf(one, "waits") })) : []
  }

export const troubleKeys = (answer: unknown): readonly string[] => handedOf(answer).flatMap((one) => (one.kind === "trouble" ? [one.key] : []))

export const nth = (keys: readonly string[], at: number): string => {
    const key = keys[at]
    if (key === undefined) throw new Error(`no trouble ${at + 1} was handed`)
    return key
  }

export const whyOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : JSON.stringify(answer))

export type DeskRow = { readonly title: string; readonly group: string; readonly word: string | null }

export const deskOf = async (daemon: Daemon, tendy: TendyId): Promise<readonly DeskRow[]> => {
    const read = (await firstData(daemon)).data.tendies.find((one) => one.id === tendy)?.readings?.find((one) => one.source.name === "upkeep.backlog")?.read
    const value = read !== undefined && read.kind === "read" ? read.value : null
    const items = Reflect.get(Object(value), "items")
    return Array.isArray(items) ? items.map((one: unknown) => ({ title: fieldOf(one, "title"), group: fieldOf(one, "group"), word: fieldOf(one, "word") })) : []
  }

export const minutesUntil = <T>(clock: Resting, look: () => Promise<T>, holds: (seen: T) => boolean): Promise<T> => clock.until(4 * MINUTE_MS, look, holds)

export const MAIN_READ_WITHIN_MINUTES = 6

export const minutesPass = (clock: Resting, minutes: number): Promise<void> => clock.passes(minutes * MINUTE_MS)

export const hoursPass = async (clock: RestingClock, hours: number): Promise<void> => {
    await clock.rest()
    clock.leap(hours * HOUR_MS)
    await clock.rest()
  }

export const keeperBench = async (automations: "on" | "off") => {
    const { pair, root, farToken } = await upkeepPair(GIT_REPOS)
    await rpc(pair.home, "settings.write", pair.home.app, { tendy: root, id: "repository", path: [], value: await backlogRemote(await scratch(), [FLICKER, HUM]) })
    await rpc(pair.home, "settings.write", pair.home.app, { tendy: root, id: "automations", path: [], value: automations })
    await minutesUntil(pair.clock, async () => JSON.stringify((await rpc(pair.home, "code.yours", pair.home.app, { machine: "local" })).body), (seen) => seen.includes('"upkeep"'))
    const keeperOn = async (parent: TendyId) => {
      const started = await rpcAnswer(pair.home, "tendies.start", pair.home.app, { name: null, role: "upkeep", parent, brief: "", machine: "local", route: null, works: { kind: "garden" }, once: null, reads: { kind: "tip" }, tells: "nobody" })
      const tendy = TendyId.spelled(fieldOf(Reflect.get(Object(started), "done"), "started"))
      const token = lastToken(pair.home)
      return { tendy, token, call: (call: string, input: Json) => rpcAnswer(pair.home, "tools.call", token, { call: `upkeep.${call}`, input }) }
    }
    const kept = async (keeper: Awaited<ReturnType<typeof keeperOn>>): Promise<unknown> => Reflect.get(Object(Reflect.get(Object(await keeper.call("peek", {})), "done")), "kept")
    const wokenWith = (): readonly string[] => pair.home.program.deliveries().map((one) => one.text).filter((text) => text.includes("Call upkeep.next"))
    return { pair, root, farToken, keeperOn, kept, wokenWith }
  }

export const blobOf = (text: string): string => {
    const bytes = new TextEncoder().encode(text)
    return new Bun.CryptoHasher("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex")
  }

export const seededBuilds = async (keeper: { readonly call: (call: string, input: Json) => Promise<unknown> }, at: number): Promise<void> => {
    const flicker = { path: FLICKER, blob: blobOf(ticketText("SL-01", "The lamp flickers on the shelf")) }
    const hum = { path: HUM, blob: blobOf(ticketText("SL-02", "The lamp hums on the shelf")) }
    const facts: readonly (readonly [string, Json])[] = [
      [`start:${FLICKER}@${flicker.blob}#1`, { kind: "started", ...flicker, n: 1, at, tendy: "t-fennel" }],
      [`start:${FLICKER}@${flicker.blob}#2`, { kind: "refused", ...flicker, n: 2, at, why: "no role is called upkeep-builder", by: "tend" }],
      [`start:${HUM}@${hum.blob}#1`, { kind: "claimed", ...hum, n: 1, at, keeper: "t-moss" }],
      [`hold:${HUM}@${hum.blob}`, { ...hum, briefed: hum.blob, tendy: "t-fennel", reason: "The spec names no lamp.", at }],
      [`first:${FLICKER}`, { path: FLICKER, at }],
      [`hold:${HUM}@${"9".repeat(40)}`, { by: "upkeep", path: HUM, blob: "9".repeat(40), briefed: hum.blob, tendy: "t-fennel", bound: "reviewers", at }],
      ["handin:t-fennel#1", { builder: "t-fennel", path: FLICKER, briefed: flicker.blob, commit: "4".repeat(40), base: "3".repeat(40), patch: "a".repeat(40), round: 1, at }],
      ["review:t-fennel#1#1", { kind: "started", builder: "t-fennel", round: 1, n: 1, at, tendy: "t-sorrel" }],
      ["review:t-fennel#1#2", { kind: "refused", builder: "t-fennel", round: 1, n: 2, at, why: "no role is called reviewer" }],
      ["verdict:t-fennel#1", { builder: "t-fennel", round: 1, verdict: "approved", words: "Checked the lamp.", reviewer: "t-sorrel", reviewerName: "Sorrel", commit: "4".repeat(40), patch: "a".repeat(40), at }],
      ["told:t-fennel#1", { builder: "t-fennel", round: 1, at }],
    ]
    await Promise.all(facts.map(([key, value]) => keeper.call("seed", { key, value: JSON.stringify(value) })))
  }

export type Lamp = { readonly path: string; readonly id: string; readonly title: string; readonly created: string }

export const LAMPS: readonly Lamp[] = [
    { path: "backlog/shelf-lamp/issues/11-dims.md", id: "SL-11", title: "The lamp dims at dusk", created: "2026-01-01" },
    { path: "backlog/shelf-lamp/issues/12-switch.md", id: "SL-12", title: "The lamp gets a second switch", created: "2026-01-02" },
    { path: "backlog/shelf-lamp/issues/13-shade.md", id: "SL-13", title: "The shade turns", created: "2026-01-03" },
    { path: "backlog/shelf-lamp/issues/14-cord.md", id: "SL-14", title: "The cord reaches the floor", created: "2026-01-04" },
  ]

export const lampAt = (at: number): Lamp => {
    const lamp = LAMPS[at]
    if (lamp === undefined) throw new Error(`no lamp ${at}`)
    return lamp
  }

export const lampText = (lamp: Lamp, status: string, comments: string): string => `# ${lamp.id} — ${lamp.title}\n\nID: ${lamp.id}\nStatus: ${status}\nCreated: ${lamp.created}\n\n## What\n\nIt does, for Fern.\n\n## Comments\n${comments}`

export const gitOn = async (args: readonly string[], cwd: string, date: string | null): Promise<void> => {
    const env: readonly (readonly [string, string])[] = date === null ? GIT_ENV : [...GIT_ENV, ["GIT_AUTHOR_DATE", date], ["GIT_COMMITTER_DATE", date]]
    const output = await realWorld().processes.run({ program: GIT_BIN, args: ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", ...args], cwd, env, stdin: new Uint8Array() }, null)
    if (output.exit.kind !== "code" || output.exit.code !== 0) throw new Error(`git ${args.join(" ")} failed: ${new TextDecoder().decode(output.stderr)}`)
  }

export const readyRemote = async (lamps: readonly Lamp[], date: string | null) => {
    const template = await cachedTemplate(`ready:${lamps.map((one) => one.id).join(",")}:${date ?? ""}`, async (tpl) => {
      const bare = join(tpl, "shed.git")
      const seed = join(tpl, "seed")
      await gitOn(["init", "--quiet", "--bare", "--initial-branch=main", "--", bare], tpl, null)
      await gitOn(["init", "--quiet", "--initial-branch=main", "--", seed], tpl, null)
      await mkdir(join(seed, "backlog/shelf-lamp/issues"), { recursive: true })
      await Promise.all(lamps.map((lamp) => writeFile(join(seed, lamp.path), lampText(lamp, "ready-for-agent", ""))))
      await gitOn(["add", "-A"], seed, date)
      await gitOn(["commit", "--quiet", "-m", "docs(backlog): the lamp is ready"], seed, date)
      await gitOn(["push", "--quiet", bare, "main"], seed, date)
    })
    const folder = await scratch()
    await cp(template, folder, { recursive: true })
    const bare = join(folder, "shed.git")
    const seed = join(folder, "seed")
    const landed = async (message: string, when: string | null): Promise<string> => {
      await gitOn(["add", "-A"], seed, when)
      await gitOn(["commit", "--quiet", "-m", message], seed, when)
      await gitOn(["push", "--quiet", bare, "main"], seed, when)
      return git(["rev-parse", "HEAD"], seed)
    }
    const changed = async (lamp: Lamp, status: string, comments: string): Promise<string> => {
      await writeFile(join(seed, lamp.path), lampText(lamp, status, comments))
      return landed(`docs(backlog): ${lamp.id} changes`, null)
    }
    const moved = async (lamp: Lamp, to: string): Promise<string> => {
      await gitOn(["mv", "--", lamp.path, to], seed, null)
      return landed(`docs(backlog): ${lamp.id} moves`, null)
    }
    const added = async (path: string, text: string): Promise<string> => {
      await writeFile(join(seed, path), text)
      return landed(`chore(shelf): ${path} is added`, null)
    }
    return { url: `file://${bare}`, changed, moved, added }
  }

export type Built = { readonly id: TendyId; readonly name: string; readonly parent: TendyId | null }

export const builderBench = async (automations: "on" | "off", lamps: readonly Lamp[], date: string | null, role: "with the Builder's role" | "without it") => {
    const [{ home, clock, root, stop }, remote] = await Promise.all([upkeepHome(role === "with the Builder's role" ? ["upkeep", "upkeep-builder", "upkeep-reviewer"] : ["upkeep"]), readyRemote(lamps, date)])
    await rpc(home, "settings.write", home.app, { tendy: root, id: "repository", path: [], value: remote.url })
    await rpc(home, "settings.write", home.app, { tendy: root, id: "automations", path: [], value: automations })
    const listed = role === "with the Builder's role" ? '"upkeep-builder"' : '"upkeep"'
    await minutesUntil(clock, async () => JSON.stringify((await rpc(home, "code.yours", home.app, { machine: "local" })).body), (seen) => seen.includes(listed))
    const keeperOn = async () => {
      const started = await rpcAnswer(home, "tendies.start", home.app, { name: null, role: "upkeep", parent: root, brief: "", machine: "local", route: null, works: { kind: "garden" }, once: null, reads: { kind: "tip" }, tells: "nobody" })
      const tendy = TendyId.spelled(fieldOf(Reflect.get(Object(started), "done"), "started"))
      const token = lastToken(home)
      return { tendy, token, call: (call: string, input: Json) => rpcAnswer(home, "tools.call", token, { call: `upkeep.${call}`, input }) }
    }
    const builders = async (): Promise<readonly Built[]> => (await linesOf(home)).filter((one) => String(one.role) === "upkeep-builder").map((one) => ({ id: one.id, name: one.name, parent: one.parent }))
    const automate = (value: "on" | "off") => rpc(home, "settings.write", home.app, { tendy: root, id: "automations", path: [], value })
    const builderToken = (): string => {
      const launch = home.program.launches().filter((one) => one.skills.some((skill) => String(skill.name) === "building-a-ticket")).at(-1)
      if (launch === undefined) throw new Error("no Builder was launched")
      return launch.mcp.env[TOKEN_VARIABLE] ?? ""
    }
    const factsOf = async (keeper: { readonly call: (call: string, input: Json) => Promise<unknown> }): Promise<Readonly<Record<string, Json>>> => Object(Reflect.get(Object(Reflect.get(Object(await keeper.call("peek", {})), "done")), "kept"))
    const startsOf = async (keeper: { readonly call: (call: string, input: Json) => Promise<unknown> }): Promise<readonly string[]> =>
      Object.entries(await factsOf(keeper)).flatMap(([key, value]) => (key.startsWith("start:") ? [`${key.slice(key.lastIndexOf("/") + 1).replace(/@[0-9a-f]{40}/, "")} ${fieldOf(value, "kind")}`] : [])).sort()
    const launched = (): number => home.program.launches().filter((one) => one.skills.some((skill) => String(skill.name) === "building-a-ticket")).length
    const settled = async (keeper: { readonly call: (call: string, input: Json) => Promise<unknown> }, count: number, launches: number): Promise<readonly Built[]> => {
      const seen = await minutesUntil(clock, async () => ({ built: await builders(), starts: await startsOf(keeper), launches: launched() }), (look) => look.built.length === count && look.launches === launches && look.starts.every((line) => !line.endsWith(" claimed")))
      return seen.built
    }
    const mainRead = (keeper: { readonly call: (call: string, input: Json) => Promise<unknown> }, head: string) =>
      clock.until(MAIN_READ_WITHIN_MINUTES * MINUTE_MS, async () => fieldOf(Reflect.get(Object(await keeper.call("main", {})), "done"), "main"), (seen) => seen === head)
    return { home, clock, stop, root, remote, keeperOn, builders, automate, builderToken, factsOf, startsOf, settled, mainRead }
  }

export const rowOf = (rows: readonly DeskRow[], lamp: Lamp): readonly [string, string | null] => {
    const row = rows.find((one) => one.title === lamp.title)
    return row === undefined ? ["no row", null] : [row.group, row.word]
  }

export const HOUR_MS = 60 * MINUTE_MS

export const startedBy = (facts: Readonly<Record<string, Json>>, lamp: Lamp): string => fieldOf(Object.entries(facts).find(([key, value]) => key.startsWith(`start:${lamp.path}@`) && fieldOf(value, "kind") === "started")?.[1], "tendy")

export const reviewBench = async (automations: "on" | "off") => {
    const b = await builderBench("off", [lampAt(0)], null, "with the Builder's role")
    const keeper = await b.keeperOn()
    const started = await rpcAnswer(b.home, "tendies.start", b.home.app, { name: null, role: "upkeep-builder", parent: keeper.tendy, brief: `Build ${lampAt(0).id}.`, machine: "local", route: null, works: { kind: "garden" }, once: null, reads: { kind: "tip" }, tells: "nobody" })
    const blob = blobOf(lampText(lampAt(0), "ready-for-agent", ""))
    await keeper.call("seed", { key: `start:${lampAt(0).path}@${blob}#1`, value: JSON.stringify({ kind: "started", path: lampAt(0).path, blob, n: 1, at: b.clock.now(), tendy: fieldOf(Reflect.get(Object(started), "done"), "started") }) })
    const [builder] = await b.settled(keeper, 1, 1)
    if (builder === undefined) throw new Error("no Builder started")
    if (automations === "on") await b.automate("on")
    const launch = b.home.program.launches().filter((one) => one.skills.some((skill) => String(skill.name) === "building-a-ticket")).at(-1)
    if (launch === undefined) throw new Error("no Builder was launched")
    const token = launch.mcp.env[TOKEN_VARIABLE] ?? ""
    const commit = async (words: string): Promise<string> => {
      await writeFile(join(launch.cwd, "lamp.txt"), words)
      await git(["add", "-A"], launch.cwd)
      await git(["commit", "--quiet", "-m", `feat(lamp): ${words}`], launch.cwd)
      return git(["rev-parse", "HEAD"], launch.cwd)
    }
    const handedIn = { commit: "" }
    const handIn = async (sha: string) => {
      const answer = await rpcAnswer(b.home, "tools.call", token, { call: "upkeep.handIn", input: { commit: sha } })
      if (answer.kind === "done") handedIn.commit = sha
      return answer
    }
    const callAs = (as: string, call: string, input: Json) => rpcAnswer(b.home, "tools.call", as, { call, input })
    const reviewers = async (): Promise<readonly Built[]> => (await linesOf(b.home)).filter((one) => String(one.role) === "upkeep-reviewer").map((one) => ({ id: one.id, name: one.name, parent: one.parent }))
    const reviewerLaunches = () => b.home.program.launches().filter((one) => one.skills.some((skill) => String(skill.name) === "reviewing-a-hand-in"))
    const post = (verdict: "approve" | "changes", summary: string) => {
      const last = reviewerLaunches().at(-1)
      const findings = verdict === "changes" ? [{ path: "lamp.txt", line: 1, body: summary }] : []
      return rpcAnswer(b.home, "tools.call", last?.mcp.env[TOKEN_VARIABLE] ?? "", { call: "review.post", input: { head: handedIn.commit, verdict, summary, findings } })
    }
    const verdictMails = (): readonly string[] => b.home.program.deliveries().map((one) => one.text).filter((text) => text.includes("a Reviewer who did not build it,"))
    const row = async () => rowOf(await deskOf(b.home, keeper.tendy), lampAt(0))
    const reviewersUntil = async (launched: number): Promise<readonly Built[]> => {
      await minutesUntil(b.clock, row, (seen) => seen[1]?.includes(" reviews ") === true && reviewerLaunches().length === launched)
      return reviewers()
    }
    const rowUntil = (holds: (seen: readonly [string, string | null]) => boolean) => minutesUntil(b.clock, row, holds)
    const reviewerToken = (): string => reviewerLaunches().at(-1)?.mcp.env[TOKEN_VARIABLE] ?? ""
    const toldUntil = (count: number) => minutesUntil(b.clock, async () => verdictMails().length, (seen) => seen === count)
    const doneOf = async (call: string, input: Json): Promise<unknown> => Reflect.get(Object(Reflect.get(Object(await keeper.call(call, input)), "done")), call)
    return { ...b, keeper, builder, launch, token, commit, handIn, handedIn, callAs, reviewers, reviewerLaunches, reviewerToken, post, verdictMails, row, reviewersUntil, rowUntil, toldUntil, doneOf }
  }

export const contractOf = async (b: Awaited<ReturnType<typeof reviewBench>>) => {
    await startOn(b.home, b.root, "local", "yolo")
    const other = lastToken(b.home)
    const asOthers = async (calls: readonly (readonly [string, Json])[]): Promise<readonly (string | number)[]> => [
      ...(await Promise.all([b.keeper.token, other, b.token].flatMap((as) => calls.map(([call, input]) => b.callAs(as, call, input))))).map((one) => one.kind),
      ...(await Promise.all(calls.map(([call, input]) => rpc(b.home, "tools.call", b.home.app, { call, input })))).map((one) => one.status),
    ]
    const unchanged = async (calls: () => Promise<readonly (string | number)[]>) => {
      const before = JSON.stringify(await b.factsOf(b.keeper))
      const answers = await calls()
      return { answers, same: JSON.stringify(await b.factsOf(b.keeper)) === before }
    }
    return { asOthers, unchanged }
  }

export const fine = (commit: string) => ({ head: commit, verdict: "approve", summary: "Fine.", findings: [] })

export const byOthers = (commit: string): readonly (readonly [string, Json])[] => [["upkeep.reviewed", { key: "t-fennel", change: { repository: "", base: commit, head: commit, from: { kind: "clone" } }, round: 1, review: { verdict: "approve", summary: "Fine.", findings: [] } }]]

export const refusedBy = (count: number): readonly (string | number)[] => [...Array.from({ length: count * 3 }, () => "refused"), ...Array.from({ length: count }, () => 401)]

export const approvedAs = async (b: Awaited<ReturnType<typeof reviewBench>>, fix: string): Promise<void> => {
    const patched = Object(await b.doneOf("patched", { commit: fix }))
    const [patch, base] = [String(Reflect.get(patched, "patch")), String(Reflect.get(patched, "base"))]
    const builder = String(b.builder.id)
    const at = Date.parse("2026-01-05T09:00:00Z")
    await Promise.all([
      b.keeper.call("seed", { key: `verdict:${builder}#1`, value: JSON.stringify({ builder, round: 1, verdict: "approved", words: "Checked.", reviewer: "t-sorrel", reviewerName: "Sorrel", commit: fix, patch, at }) }),
      b.keeper.call("seed", { key: `told:${builder}#1`, value: JSON.stringify({ builder, round: 1, at }) }),
      b.keeper.call("seed", { key: `handin:${builder}#1`, value: JSON.stringify({ builder, path: lampAt(0).path, briefed: "0".repeat(40), commit: fix, base, patch, round: 1, at }) }),
    ])
  }

export const closedOn = async (b: Awaited<ReturnType<typeof reviewBench>>, fix: string, how: "commit" | "amend"): Promise<string> => {
    const path = join(b.launch.cwd, lampAt(0).path)
    const text = await readFile(path, "utf8")
    await writeFile(path, text.replace(/Status: [^\n]*\n(?:Landed: [^\n]*\n)?/, `Status: done\nLanded: ${fix.slice(0, 10)}\n`))
    await git(how === "commit" ? ["commit", "--quiet", "--all", "-m", `docs(backlog): ${lampAt(0).id} is done`] : ["commit", "--quiet", "--all", "--amend", "--no-edit"], b.launch.cwd)
    return git(["rev-parse", "HEAD"], b.launch.cwd)
  }

export const landedBy = (b: Awaited<ReturnType<typeof reviewBench>>) => b.callAs(b.token, "upkeep.land", {})

export const mainHolds = async (b: Awaited<ReturnType<typeof reviewBench>>): Promise<string> => (await git(["ls-remote", b.remote.url, "refs/heads/main"], b.launch.cwd)).split("\t")[0] ?? ""

export const rebasedOnMain = async (b: Awaited<ReturnType<typeof reviewBench>>): Promise<string> => {
    await git(["fetch", "--quiet", "origin"], b.launch.cwd)
    await git(["rebase", "--quiet", "origin/main"], b.launch.cwd)
    return git(["rev-parse", "HEAD~1"], b.launch.cwd)
  }

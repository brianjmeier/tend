import { afterAll, describe, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"

import { decodeWith, PROCEDURES, type Decoded, type Decoder } from "../../packages/protocol/src/index"
import { FAKE_START, fakeWorld } from "../../packages/world/src/fake"
import { realWorld } from "../../packages/world/src/real"
import { standingIn } from "../../tests/tracer/daemon"
import { HOME_REQUESTS, type HomeRequest, type HomeRequests } from "./requests"
import { BEFORE, NAMES, PARAMS, readRendered, rendered, requestsIn, requestsOf, sourceRequests } from "./requests-beside"

const ROOT = `${import.meta.dir}/../..`

const EXECUTABLE = "/tmp/tl-x/program"

const SAMPLES: { readonly [Name in keyof HomeRequests]: Parameters<HomeRequests[Name]> } = {
  tendies: [],
  startHome: ["local"],
  programs: ["t-home", EXECUTABLE],
  ladders: ["t-home"],
  links: [],
  write: ["t-home", "gate.safety", "yolo"],
  writeHere: ["machines.linked", { devbox: "tend-gate-1" }],
  yours: ["devbox"],
  start: ["t-home", "devbox"],
  say: ["t-far", "kept across the upgrade", "say-1"],
  transcript: ["t-far"],
  keep: ["upgrade probe", "f00d"],
  kept: ["upgrade probe"],
}

const sent = (requests: HomeRequests): Readonly<Record<string, HomeRequest>> =>
  Object.fromEntries(NAMES.map((name) => [name, (requests[name] as (...args: readonly unknown[]) => HomeRequest)(...SAMPLES[name])]))

const throughFile = (requests: HomeRequests): HomeRequests => {
  const read = readRendered(JSON.parse(JSON.stringify(rendered(requests))), "a rendering")
  if (read.kind === "refused") throw new Error(read.why)
  return read.requests
}

type Reader = { readonly procedures: Readonly<Record<string, { readonly input: Decoder<unknown> }>>; readonly decode: (decoder: Decoder<unknown>, raw: unknown) => Decoded<unknown> }

const refusedBy = (reader: Reader, requests: HomeRequests): readonly (readonly [string, string])[] =>
  Object.values(sent(requests)).flatMap((request) => {
    const procedure = reader.procedures[request.procedure]
    if (procedure === undefined) return [[request.procedure, "no such procedure"] as const]
    const read = reader.decode(procedure.input, request.input)
    return read.kind === "decoded" ? [] : [[request.procedure, read.why] as const]
  })

const valueOf = (request: HomeRequest): unknown => (request.input as { readonly value: unknown }).value

const folders: string[] = []

afterAll(async () => {
  for (const folder of folders) await rm(folder, { recursive: true, force: true })
})

const scratch = async (): Promise<string> => {
  const folder = await mkdtemp(`${tmpdir()}/tend-requests-`)
  folders.push(folder)
  return folder
}

const archived = async (ref: string): Promise<string> => {
  const folder = await scratch()
  const archive = Bun.spawn(["git", "archive", "--format=tar", ref, "packages/protocol/src", "packages/world/src", "packages/programs/src", "tests/tracer/daemon.ts", "tooling/release"], { cwd: ROOT, stdout: "pipe", stderr: "pipe" })
  const tar = Bun.spawn(["tar", "-x", "-C", folder], { stdin: archive.stdout, stderr: "pipe" })
  expect([await archive.exited, await tar.exited, await new Response(archive.stderr).text()]).toEqual([0, 0, ""])
  return folder
}

describe("what a release gate asks a Home", () => {
  test("this source reads every request a gate sends a Home built from it, the same through the file beside its build, and refuses each with a field it does not name", () => {
    expect(refusedBy({ procedures: PROCEDURES, decode: decodeWith }, HOME_REQUESTS)).toEqual([])
    expect(sent(throughFile(HOME_REQUESTS))).toEqual(sent(HOME_REQUESTS))
    const named = Object.values(sent(HOME_REQUESTS)).filter((request) => Object.keys(request.input as object).length > 0)
    expect(named.filter((request) => decodeWith(PROCEDURES[request.procedure as keyof typeof PROCEDURES].input as Decoder<unknown>, { ...(request.input as object), stranger: 1 }).kind === "decoded").map((request) => request.procedure)).toEqual([])
  })

  test("a gate programs a Home with the stand-in programs and ladder the tracer writes", () => {
    const chosen = standingIn(EXECUTABLE, ["local", "devbox"])
    const requests = sent(HOME_REQUESTS)
    expect(valueOf(requests.programs!)).toEqual(chosen.programs.map((listing) => ({ ...listing, on: true })))
    expect((valueOf(requests.ladders!) as readonly { readonly cards: readonly { readonly program?: string }[] }[])[0]!.cards.map((card) => card.program)).toEqual([...chosen.ladders[0]!.programs])
  })

  test("a Home released as v0.0.8 reads every request a gate lays beside its build, programs and ladder included as v0.0.8 wrote them", async () => {
    const source = await archived("v0.0.8")
    const module = await requestsOf(realWorld().files, source)
    const requests = throughFile(((await import(module)) as { readonly HOME_REQUESTS: HomeRequests }).HOME_REQUESTS)
    const protocol = (await import(`${source}/packages/protocol/src/index.ts`)) as typeof import("../../packages/protocol/src/index")
    expect(refusedBy({ procedures: protocol.PROCEDURES, decode: protocol.decodeWith }, requests)).toEqual([])
    const tracer = (await import(`${source}/tests/tracer/daemon.ts`)) as typeof import("../../tests/tracer/daemon")
    const chosen = tracer.standingIn(EXECUTABLE, ["local", "devbox"])
    const rung = (program: string) => ({ program: protocol.ProgramName.spelled(program), credential: { kind: "own" as const }, model: null, effort: null })
    const ladders = chosen.ladders.flatMap((ladder) => protocol.pairOfChain(protocol.LadderName.spelled(ladder.name), ladder.programs.map(rung), ladder.serves.map(protocol.RoleId.spelled), protocol.samePicked))
    const asked = sent(requests)
    expect([valueOf(asked.programs!), valueOf(asked.ladders!)]).toEqual([chosen.programs.map((listing) => ({ ...listing, on: true })), ladders])
  })

  test("a source that carries its own requests has them laid beside its build, and one released before them has the requests of its time", async () => {
    const world = fakeWorld(FAKE_START)
    await world.files.writeAtomic(sourceRequests("/carries"), new TextEncoder().encode("export const HOME_REQUESTS = {}\n"))
    expect([await requestsOf(world.files, "/carries"), await requestsOf(world.files, "/before")]).toEqual([sourceRequests("/carries"), BEFORE])
  })

  test("a build without the file, or a file that lacks a request or takes other values, is refused before a Home is asked anything", async () => {
    const world = fakeWorld(FAKE_START)
    const whole = rendered(HOME_REQUESTS)
    await world.files.writeAtomic("/short/requests.json", new TextEncoder().encode(JSON.stringify({ tendies: whole.tendies, start: { ...whole.start, params: ["parent"] } })))
    expect(await requestsIn(world.files, "/bare")).toEqual({ kind: "refused", why: "/bare carries no requests.json, the requests its Home reads" })
    expect(await requestsIn(world.files, "/short")).toEqual({ kind: "refused", why: `/short/requests.json offers no ${NAMES.filter((name) => name !== "tendies").join(", ")} in the words a gate asks` })
  })

  test("the Python gates fill a request from the file exactly as the Bun gates do", async () => {
    const folder = await scratch()
    await Bun.write(`${folder}/requests.json`, JSON.stringify(rendered(HOME_REQUESTS)))
    const python = Bun.spawnSync(["python3", "-B", "-c", `
import json, pathlib, sys
from home_requests import filled, requests_of
requests = requests_of(pathlib.Path(sys.argv[1]))
samples = json.loads(sys.argv[2])
print(json.dumps({name: dict(zip(("procedure", "input"), filled(requests, name, *args))) for name, args in samples.items()}))
`, folder, JSON.stringify(SAMPLES)], { cwd: import.meta.dir, stdout: "pipe", stderr: "pipe" })
    expect(python.stderr.toString()).toBe("")
    expect(JSON.parse(python.stdout.toString())).toEqual(sent(throughFile(HOME_REQUESTS)))
  })
})

const GATES = new Bun.Glob("*.{ts,py,sh}")

const REQUEST_FILES = new Set(["requests.ts", "requests-before.ts", "requests-beside.ts"])

const TRACER = `${ROOT}/tests/tracer/daemon.ts`

const tracerSenders = async (): Promise<ReadonlySet<string>> => {
  const text = await Bun.file(TRACER).text()
  const sections = text.split(/^export const /m).slice(1)
  return new Set(sections.filter((section) => /\/v1\/rpc\//.test(section)).map((section) => section.split(/[\s=:(]/)[0]!))
}

describe("no gate asks a Home outside the requests file", () => {
  test("no release gate script names a procedure, posts to one by name, or calls a tracer helper that does", async () => {
    const names = new Set(Object.keys(PROCEDURES))
    const senders = await tracerSenders()
    expect([...senders].sort()).toEqual(["homeStarted", "programmed"])
    const found: string[] = []
    for (const file of GATES.scanSync(import.meta.dir)) {
      if (file.endsWith(".test.ts") || REQUEST_FILES.has(file)) continue
      const text = await Bun.file(`${import.meta.dir}/${file}`).text()
      for (const [, name] of text.matchAll(/["'`]([a-zA-Z]+(?:\.[a-zA-Z]+)+)["'`]/g)) if (names.has(name!)) found.push(`${file} names ${name}`)
      for (const [posted] of text.matchAll(/\/v1\/rpc\/[a-zA-Z.]+/g)) found.push(`${file} posts ${posted}`)
      for (const [, imported] of text.matchAll(/import \{([^}]*)\} from "[./]*tests\/tracer\/daemon"/g)) {
        for (const one of imported!.split(",").map((part) => part.trim().split(/\s+/)[0]!)) if (senders.has(one)) found.push(`${file} calls ${one}`)
      }
    }
    expect(found).toEqual([])
  })
})

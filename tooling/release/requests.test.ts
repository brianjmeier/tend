import { afterAll, describe, expect, test } from "bun:test"
import { copyFile, mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"

import { decodeWith, PROCEDURES, type Decoded, type Decoder } from "../../packages/protocol/src/index"
import { FAKE_START, fakeWorld } from "../../packages/world/src/fake"
import { realWorld } from "../../packages/world/src/real"
import { HOME_REQUESTS, type HomeRequest, type HomeRequests } from "./requests"
import { BEFORE, requestsOf, sourceRequests } from "./requests-beside"

const SAMPLES: { readonly [Name in keyof HomeRequests]: Parameters<HomeRequests[Name]> } = {
  tendies: [],
  links: [],
  write: ["t-home", "gate.safety", "yolo"],
  writeHere: ["machines.linked", { devbox: "tend-gate-1" }],
  yours: ["devbox"],
  start: ["t-home", "devbox"],
  say: ["t-far", "kept across the upgrade", "say-1"],
  transcript: ["t-far"],
}

const NAMES = Object.keys(SAMPLES) as (keyof HomeRequests)[]

const sent = (requests: HomeRequests): readonly HomeRequest[] => NAMES.map((name) => (requests[name] as (...args: readonly unknown[]) => HomeRequest)(...SAMPLES[name]))

type Reader = { readonly procedures: Readonly<Record<string, { readonly input: Decoder<unknown> }>>; readonly decode: (decoder: Decoder<unknown>, raw: unknown) => Decoded<unknown> }

const refusedBy = (reader: Reader, requests: HomeRequests): readonly (readonly [string, string])[] =>
  sent(requests).flatMap((request) => {
    const procedure = reader.procedures[request.procedure]
    if (procedure === undefined) return [[request.procedure, "no such procedure"] as const]
    const read = reader.decode(procedure.input, request.input)
    return read.kind === "decoded" ? [] : [[request.procedure, read.why] as const]
  })

const ROOT = `${import.meta.dir}/../..`

const folders: string[] = []

afterAll(async () => {
  for (const folder of folders) await rm(folder, { recursive: true, force: true })
})

const archived = async (ref: string): Promise<string> => {
  const folder = await mkdtemp(`${tmpdir()}/tend-requests-`)
  folders.push(folder)
  const archive = Bun.spawn(["git", "archive", "--format=tar", ref, "packages/protocol/src", "packages/world/src", "tooling/release"], { cwd: ROOT, stdout: "pipe", stderr: "pipe" })
  const tar = Bun.spawn(["tar", "-x", "-C", folder], { stdin: archive.stdout, stderr: "pipe" })
  expect([await archive.exited, await tar.exited, await new Response(archive.stderr).text()]).toEqual([0, 0, ""])
  return folder
}

const readerIn = async (source: string): Promise<Reader> => {
  const { PROCEDURES: procedures } = (await import(`${source}/packages/protocol/src/procedures.ts`)) as { readonly PROCEDURES: Reader["procedures"] }
  const { decodeWith: decode } = (await import(`${source}/packages/protocol/src/decode.ts`)) as { readonly decodeWith: Reader["decode"] }
  return { procedures, decode }
}

const requestsIn = async (file: string): Promise<HomeRequests> => ((await import(file)) as { readonly HOME_REQUESTS: HomeRequests }).HOME_REQUESTS

const alone = async (file: string): Promise<HomeRequests> => {
  const folder = await mkdtemp(`${tmpdir()}/tend-requests-alone-`)
  folders.push(folder)
  await copyFile(file, `${folder}/old-requests.ts`)
  return requestsIn(`${folder}/old-requests.ts`)
}

describe("what a release gate asks a Home", () => {
  test("this source reads every request a gate sends a Home built from it, and refuses each with a field it does not name", () => {
    const reader: Reader = { procedures: PROCEDURES, decode: decodeWith }
    expect(refusedBy(reader, HOME_REQUESTS)).toEqual([])
    const stranger = sent(HOME_REQUESTS).filter((request) => typeof request.input === "object" && request.input !== null && Object.keys(request.input).length > 0)
    expect(stranger.filter((request) => decodeWith(PROCEDURES[request.procedure as keyof typeof PROCEDURES].input as Decoder<unknown>, { ...(request.input as object), stranger: 1 }).kind === "decoded")).toEqual([])
  })

  test("a Home released as v0.0.8, which reads repository where this source reads works, reads every request the gate lays beside its build", async () => {
    const source = await archived("v0.0.8")
    const requests = await alone(await requestsOf(realWorld().files, source))
    expect(refusedBy(await readerIn(source), requests)).toEqual([])
  })

  test("a source that carries its own requests has them laid beside its build, and one released before them has the requests of its time", async () => {
    const world = fakeWorld(FAKE_START)
    await world.files.writeAtomic(sourceRequests("/carries"), new TextEncoder().encode("export const HOME_REQUESTS = {}\n"))
    expect([await requestsOf(world.files, "/carries"), await requestsOf(world.files, "/before")]).toEqual([sourceRequests("/carries"), BEFORE])
  })

  test("each requests file is read alone, as it travels beside an old build, and offers every request the gate sends", async () => {
    for (const file of [sourceRequests(ROOT), BEFORE]) {
      const requests = await alone(file)
      expect(NAMES.filter((name) => typeof requests[name] !== "function")).toEqual([])
    }
  })
})

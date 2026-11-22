import { describe, expect, test } from "bun:test"
import { resolve } from "node:path"

import { RoleId } from "../../../../packages/protocol/src/index"
import { done } from "../../../../packages/tend/src/answers"
import { CallName, ToolkitId } from "../../../../packages/tend/src/ids"
import type { Toolkit } from "../../../../packages/tend/src/toolkit"
import { defineRole, defineToolkit } from "../../../../packages/tend/src/index"
import { fakeWorld, FAKE_START, type ManualClock } from "../../../../packages/world/src/fake"
import type { Files } from "../../../../packages/world/src/index"
import { realWorld } from "../../../../packages/world/src/real"
import { loadRegistry, type Registry } from "../registry/index"
import { BEAT_MS, loadCode, type Build, type Code } from "./index"

const ACCEPTANCE = resolve(import.meta.dir, "../../../../tests/acceptance/code")

type Spec = { readonly role: string; readonly tools: readonly string[] } | { readonly toolkit: string; readonly tools: readonly string[]; readonly says: string | null }

const roleFile = (id: string, tools: readonly string[]): string => JSON.stringify({ role: id, tools })

const toolkitFile = (id: string, tools: readonly string[], says: string | null): string => JSON.stringify({ toolkit: id, tools, says })

const moduleOf = async (files: Files, text: string): Promise<unknown> => {
  const spec = JSON.parse(text) as Spec
  if ("role" in spec) return { default: defineRole({ id: spec.role, tools: spec.tools, listens: [], skills: [], settings: [], secrets: [], template: "garden", helpers: [], worksIn: { kind: "folder" } }) }
  const says = spec.says === null ? "Counts." : new TextDecoder().decode(await files.read(spec.says))
  const tools = Object.fromEntries(
    spec.tools.map((name) => [name, { says, input: {}, onlyReads: true, call: async () => done("count", 0) }]),
  )
  return { default: defineToolkit({ id: spec.toolkit, settings: [], secrets: [], tools, listens: [], publishes: {}, base: false, supervises: null, ended: async () => {} }) }
}

type Builds = {
  readonly build: Build
  readonly seen: (readonly string[])[]
  running(): number
  most(): number
  hold(): () => void
}

const fakeBuild = (files: Files): Builds => {
  const seen: (readonly string[])[] = []
  let running = 0
  let most = 0
  let held: Promise<void> | null = null
  const build: Build = async (_code, entries, signal) => {
    running += 1
    most = Math.max(most, running)
    try {
      const texts = await Promise.all(entries.map(async (entry) => new TextDecoder().decode(await files.read(entry))))
      seen.push(texts)
      if (held !== null) await Promise.race([held, new Promise((done) => signal.addEventListener("abort", done, { once: true }))])
      const modules = new Map<string, unknown>()
      for (const [at, entry] of entries.entries()) {
        try {
          modules.set(entry, await moduleOf(files, texts[at]!))
        } catch (error) {
          return { kind: "refused", why: `${entry}: ${(error as Error).message}` }
        }
      }
      return { kind: "built", modules }
    } finally {
      running -= 1
    }
  }
  return {
    build,
    seen,
    running: () => running,
    most: () => most,
    hold: () => {
      let release = (): void => {}
      held = new Promise((done) => {
        release = () => {
          held = null
          done()
        }
      })
      return release
    },
  }
}

const drain = async (): Promise<void> => {
  for (let turn = 0; turn < 2_000; turn += 1) await Promise.resolve()
}

const write = (files: Files, path: string, text: string): Promise<void> => files.writeAtomic(path, new TextEncoder().encode(text))

type Planted = { readonly files: Files; readonly clock: ManualClock; readonly builds: Builds; readonly code: Code; readonly stop: AbortController }

const planted = async (extra: Readonly<Record<string, string>>, provided: readonly Toolkit[]): Promise<Planted> => {
  const fake = fakeWorld(FAKE_START)
  const files = fake.files
  await write(files, "/code/toolkits/shelf.ts", toolkitFile("shelf", ["peek", "count"], null))
  await write(files, "/code/roles/gardener.ts", roleFile("gardener", []))
  await write(files, "/code/roles/builder.ts", roleFile("builder", ["shelf.peek"]))
  for (const [path, text] of Object.entries(extra)) await write(files, path, text)
  const builds = fakeBuild(files)
  const stop = new AbortController()
  const loaded = await loadCode({ files, clock: fake.clock }, builds.build, "/code", provided, stop.signal)
  if (loaded.kind === "refused") throw new Error(loaded.why)
  return { files, clock: fake.clock, builds, code: loaded.code, stop }
}

const beat = async (clock: ManualClock): Promise<void> => {
  clock.advance(BEAT_MS)
  await drain()
}

const builderCalls = (registry: Registry): readonly string[] => registry.listing(RoleId.spelled("builder")).map((one) => one.call)

describe("the loader", () => {
  test("starts with the registry loadRegistry answers for the same code", async () => {
    const stop = new AbortController()
    const world = realWorld()
    const loaded = await loadCode(world, async (_code, entries) => ({ kind: "built", modules: new Map(await Promise.all(entries.map(async (entry) => [entry, await import(entry)] as const))) }), ACCEPTANCE, [], stop.signal)
    stop.abort()
    const direct = await loadRegistry(world.files, (path) => import(path), [ACCEPTANCE], [])
    if (loaded.kind === "refused" || direct.kind === "refused") throw new Error("the acceptance code did not load")
    expect([loaded.code.now().roles(), loaded.code.state().kind]).toEqual([direct.registry.roles(), "current"])
    expect(loaded.code.now().listing(RoleId.spelled("builder"))).toEqual(direct.registry.listing(RoleId.spelled("builder")))
  })

  test("a role edited to pick one more call is served after the next beat, heard once, and current", async () => {
    const { files, clock, code, stop } = await planted({}, [])
    const heard: Registry[] = []
    code.watch((registry) => heard.push(registry), stop.signal)
    await write(files, "/code/roles/builder.ts", roleFile("builder", ["shelf.peek", "shelf.count"]))
    await beat(clock)
    await beat(clock)
    stop.abort()
    expect([builderCalls(code.now()), heard.length, code.state().kind]).toEqual([["shelf.peek", "shelf.count"], 1, "current"])
  })

  test("a broken edit keeps the last good registry and says which file; the next good edit swaps in and clears it", async () => {
    const { files, clock, code, stop } = await planted({}, [])
    const refusals: string[] = []
    const breakWith = async (path: string, text: string): Promise<void> => {
      await write(files, path, text)
      await beat(clock)
      const state = code.state()
      refusals.push(state.kind === "refused" ? state.why : state.kind)
      expect(builderCalls(code.now())).toEqual(["shelf.peek"])
    }
    await breakWith("/code/roles/builder.ts", "{ not code")
    await breakWith("/code/roles/builder.ts", roleFile("builder", ["shelf.nope"]))
    await write(files, "/code/roles/builder.ts", roleFile("builder", ["shelf.peek"]))
    await breakWith("/code/toolkits/again.ts", toolkitFile("shelf", ["peek"], null))
    await files.remove("/code/toolkits/again.ts")
    await write(files, "/code/roles/builder.ts", roleFile("builder", ["shelf.count"]))
    await beat(clock)
    stop.abort()
    expect(refusals.map((why) => why.split(":")[0])).toEqual(["/code/roles/builder.ts", "/code/roles/builder.ts", "/code/toolkits/again.ts and /code/toolkits/shelf.ts are both the toolkit shelf"])
    expect([builderCalls(code.now()), code.state().kind]).toEqual([["shelf.count"], "current"])
  })

  test("reads building while a build runs; changes made meanwhile end in one more build of the latest content, never two at once", async () => {
    const { files, clock, builds, code, stop } = await planted({}, [])
    const release = builds.hold()
    await write(files, "/code/roles/builder.ts", roleFile("builder", ["shelf.count"]))
    await beat(clock)
    const during = code.state().kind
    await write(files, "/code/roles/builder.ts", roleFile("builder", ["shelf.peek", "shelf.count"]))
    await beat(clock)
    await write(files, "/code/roles/builder.ts", roleFile("builder", ["shelf.count", "shelf.peek"]))
    await beat(clock)
    const whileHeld = builds.seen.length
    release()
    await drain()
    const between = builderCalls(code.now())
    await beat(clock)
    await beat(clock)
    stop.abort()
    expect([during, whileHeld, between, builds.seen.length, builds.most()]).toEqual(["building", 2, ["shelf.count"], 3, 1])
    expect([builderCalls(code.now()), code.state().kind]).toEqual([["shelf.count", "shelf.peek"], "current"])
  })

  test("a hundred beats with no change build nothing and stay current", async () => {
    const { clock, builds, code, stop } = await planted({}, [])
    for (let beats = 0; beats < 100; beats += 1) await beat(clock)
    stop.abort()
    expect([builds.seen.length, code.state().kind]).toEqual([1, "current"])
  })

  test("a beat with no change reads no file's content, and a change reads only the file that changed", async () => {
    const fake = fakeWorld(FAKE_START)
    const reads: string[] = []
    const files: Files = { ...fake.files, read: (path) => { reads.push(path); return fake.files.read(path) } }
    await write(files, "/code/toolkits/shelf.ts", toolkitFile("shelf", ["peek"], null))
    await write(files, "/code/roles/gardener.ts", roleFile("gardener", []))
    await write(files, "/code/notes/long.md", "notes")
    const stop = new AbortController()
    const loaded = await loadCode({ files, clock: fake.clock }, fakeBuild(fake.files).build, "/code", [], stop.signal)
    reads.length = 0
    for (let beats = 0; beats < 10; beats += 1) await beat(fake.clock)
    const quiet = [...reads]
    await write(files, "/code/notes/long.md", "notes, changed")
    await beat(fake.clock)
    stop.abort()
    expect([loaded.kind, quiet, reads]).toEqual(["loaded", [], ["/code/notes/long.md"]])
  })

  test("editing only a helper a toolkit imports reloads the tool under the same id and call names", async () => {
    const { files, clock, code, stop } = await planted({
      "/code/lib/says.txt": "Counts the shelf.",
      "/code/toolkits/shelf.ts": toolkitFile("shelf", ["peek", "count"], "/code/lib/says.txt"),
    }, [])
    await write(files, "/code/lib/says.txt", "Counts every item on the shelf.")
    await beat(clock)
    stop.abort()
    expect([code.now().toolkit(ToolkitId.spelled("shelf"))?.id, code.now().tool(CallName.spelled("shelf.count"))?.says]).toEqual([
      "shelf",
      "Counts every item on the shelf.",
    ])
  })

  test("a toolkit the daemon provides is held after a reload as before it", async () => {
    const lamp = defineToolkit({ id: "lamp", settings: [], secrets: [], tools: { light: { says: "Lights the lamp.", input: {}, onlyReads: false, call: async () => done("lit", true) } }, listens: [], publishes: {}, base: true, supervises: null, ended: async () => {} })
    const { files, clock, code, stop } = await planted({}, [lamp])
    const before = builderCalls(code.now())
    await write(files, "/code/roles/builder.ts", roleFile("builder", ["shelf.count"]))
    await beat(clock)
    stop.abort()
    expect([before, builderCalls(code.now()), code.now().tool(CallName.spelled("lamp.light"))?.says]).toEqual([["shelf.peek", "lamp.light"], ["shelf.count", "lamp.light"], "Lights the lamp."])
  })

  test("aborting ends the loader within a beat: no timer left armed, the running build is cancelled and swaps nothing in", async () => {
    const { files, clock, builds, code, stop } = await planted({}, [])
    const release = builds.hold()
    await write(files, "/code/roles/builder.ts", roleFile("builder", ["shelf.count"]))
    await beat(clock)
    const building = builds.running()
    stop.abort()
    await drain()
    release()
    await drain()
    expect([building, builds.running(), clock.pending(), builderCalls(code.now())]).toEqual([1, 0, [], ["shelf.peek"]])
  })

  test("stopping between beats leaves no timer armed", async () => {
    const { clock, stop } = await planted({}, [])
    const armed = clock.pending()
    stop.abort()
    await drain()
    expect([armed, clock.pending()]).toEqual([[BEAT_MS], []])
  })
})

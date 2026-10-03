/**
 * The builder's actions, driven the way the daemon drives them: a fake
 * `Tend` whose conversation half is the testing kit and whose
 * `stations.load` is scripted, so these tests establish the builder's use of
 * the verb rather than platform or live-daemon support.
 * The bundler itself is real: the shipped compiler runs `bun build` in a
 * child and its sentences are asserted verbatim.
 */
import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ActionProps, StationLoadInput, StationLoadReceipt, Tend } from "tend"
import { conversationTestKit } from "tend/testing"

import { TESTING_REFUSAL, bunCompiler, compileDetailOf, sharedUiRootsFor, type Compiler } from "./compile"
import { digestOf, rewriteIdentity, stateOf } from "./builder"
import { installedDraftsRoot, installedTemplatesRoot } from "./configuration"
import stationBuilder, { createStationBuilder, builderPrompt, builderRoots, BUILDER_SESSION_NAME } from "./tend.station"
import guidance from "./guidance"
import { declaredIdOf, declaredTitleOf, descriptionOf, listTemplates } from "./templates"
import type { BuilderDraw, DraftRow, TemplateRow } from "./types"

const props: ActionProps = { machine: "local", id: "station-builder", title: "Station builder", sessions: [], requests: [], asked: [], fallback: null, caller: { kind: "user" } }

const STARTER_ENTRY = `import { defineStation, local } from "tend"
import { zellij } from "tend/terminals"

export default defineStation({
  id: "starter",
  title: "Starter",
  machine: local({ terminal: zellij() }),
  actions: {},
})
`
const STARTER_VIEW = `import { EmptyState, type RegionProps } from "tend/kit"

export default function StarterView(_props: RegionProps) {
  return <EmptyState icon="file">Nothing yet</EmptyState>
}
`
const STARTER_README = "# Starter\n\nA station with one empty region.\n"

/** The shipped pr-babysitters shape: a card word wears `title:` a hundred
 *  lines before the station declares its own. */
const CARDED_ENTRY = `import { defineStation, local } from "tend"
import { zellij } from "tend/terminals"

const card = (id: string) => ({
  id,
  title: "babysitting",
})

export default defineStation<unknown, ReturnType<typeof card>>({
  id: "carded",
  title: "Carded",
  machine: local({ terminal: zellij() }),
  actions: { one: { title: "One…", input: {}, run: async () => card("x") } },
})
`
/** The shipped pr-reviewers shape: the id is a constant, not a literal. */
const CONSTANT_ENTRY = `import { defineStation, local } from "tend"
import { zellij } from "tend/terminals"

const stationId = "constant"

export default defineStation({
  id: stationId,
  title: "Constant",
  machine: local({ terminal: zellij() }),
  actions: {},
})
`

const isolated: string[] = []
afterEach(async () => {
  for (const directory of isolated.splice(0)) await rm(directory, { recursive: true, force: true })
})

const exists = async (path: string): Promise<boolean> => {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

const setup = async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-station-builder-"))
  isolated.push(root)
  const templatesRoot = join(root, "templates")
  await mkdir(join(templatesRoot, "starter"), { recursive: true })
  await writeFile(join(templatesRoot, "starter", "tend.station.ts"), STARTER_ENTRY)
  await writeFile(join(templatesRoot, "starter", "tend.view.tsx"), STARTER_VIEW)
  await writeFile(join(templatesRoot, "starter", "README.md"), STARTER_README)
  /* A directory without an entry is not a template. */
  await mkdir(join(templatesRoot, "notes-only"), { recursive: true })
  return { root, templatesRoot, draftsRoot: join(root, "drafts") }
}

const terminal = { id: "test", spawn: () => ({ result: Promise.resolve("t"), retire: async () => {} }), alive: async () => true, kill: async () => {}, attach: () => ({ argv: [] }) }

/** A `Tend` for the builder: draws recorded, managed work run to
 *  completion then torn down, the conversation half the testing kit,
 *  and `stations.load` scripted per test. */
const fakeTend = (load: (input: StationLoadInput) => Promise<StationLoadReceipt>) => {
  const kit = conversationTestKit()
  const draws: BuilderDraw[] = []
  const tend = {
    draw: async (draw: BuilderDraw) => {
      draws.push(draw)
    },
    manage: async <T,>(start: () => { result: Promise<T>; teardown: () => Promise<void> }) => {
      const work = start()
      try {
        return await work.result
      } finally {
        await work.teardown()
      }
    },
    stations: { load },
    sessions: kit.sessions,
  } as unknown as Tend<BuilderDraw>
  return { tend, kit, draws, last: () => draws.at(-1)! }
}

const refusingLoad = async (): Promise<StationLoadReceipt> => {
  throw new Error("Source tree enumeration is unverified on this platform; only macOS arm64 is supported.")
}

const harness = async (compile: Compiler | undefined, load: (input: StationLoadInput) => Promise<StationLoadReceipt> = refusingLoad) => {
  const paths = await setup()
  const station = createStationBuilder({ terminal, templatesRoot: paths.templatesRoot, draftsRoot: paths.draftsRoot, ...(compile === undefined ? {} : { compiler: () => compile }) })
  const fake = fakeTend(load)
  const run = (action: string, input: object = {}) => station.actions![action]!.run(fake.tend, input as never, props)
  return { ...paths, ...fake, station, run }
}

const compiles: Compiler = async () => ({ status: "compiles" })

const compilerHarness = async () => {
  const fixture = await harness(undefined)
  const compile = bunCompiler(fixture.tend, { bun: process.execPath })
  await fixture.run("create", { id: "notes", template: "starter" })
  const directory = join(fixture.draftsRoot, "notes")
  const failing = async (): Promise<string> => {
    const facts = await compile({ directory })
    expect(facts.status).toBe("failed")
    return facts.status === "failed" ? facts.detail : ""
  }
  return {
    ...fixture,
    compile,
    directory,
    entryPath: join(directory, "tend.station.ts"),
    viewPath: join(directory, "tend.view.tsx"),
    failing,
  }
}

describe("the Station builder station", () => {
  test("copy-owned installation roots preserve environment precedence and the ordinary drafts fallback", () => {
    expect({ installedTemplatesRoot, installedDraftsRoot }).toEqual({
      installedTemplatesRoot: null,
      installedDraftsRoot: null,
    })
    expect(builderRoots({}, "/home/person")).toEqual({
      templatesRoot: null,
      draftsRoot: "/home/person/.local/state/tend/station-drafts",
    })
    expect(builderRoots({
      TEND_STATION_TEMPLATES: "/chosen/templates",
      TEND_STATION_DRAFTS: "/chosen/drafts",
    }, "/home/person")).toEqual({
      templatesRoot: "/chosen/templates",
      draftsRoot: "/chosen/drafts",
    })
  })

  test("the shipped Builder serves its selected guidance through Pi", () => {
    expect(stationBuilder.machine.agent?.id).toBe("pi")
    expect(stationBuilder.machine.agent?.skills?.["station-builder"]).toBe(guidance)
  })

  test("start spawns one takeable builder conversation in the drafts root, for the user alone", async () => {
    const { station, run, kit, draftsRoot } = await harness(compiles)
    expect(station.id).toBe("station-builder")
    expect(station.actions!.start!.access).toBe("user")
    expect(station.actions!.start!.primary).toBe(true)
    expect(station.actions!.startNewAttempt!.access).toBe("user")
    for (const name of ["listTemplates", "create", "preview", "activate", "discard"]) {
      expect(station.actions![name]!.access).toBeUndefined()
    }
    const spawned = (await run("start", { brief: "a station that watches my release branch" })) as { id: string }
    const lane = kit.get(spawned.id)
    expect(lane.displayName).toBe(BUILDER_SESSION_NAME)
    expect(lane.details.cwd).toBe(draftsRoot)
    expect(await exists(draftsRoot)).toBe(true)
    expect(lane.details.prompt).toBe(builderPrompt("a station that watches my release branch"))
    expect(lane.details.prompt).toContain("What I want: a station that watches my release branch")
    expect(builderPrompt(undefined)).not.toContain("What I want")
  })

  test("listTemplates reads the templates root as rows and draws them", async () => {
    const { run, last, templatesRoot } = await harness(compiles)
    const rows = (await run("listTemplates")) as TemplateRow[]
    expect(rows).toEqual([{ id: "starter", title: "Starter", description: "A station with one empty region." }])
    expect(last().templates).toEqual(rows)
    expect(last().templatesRoot).toBe(templatesRoot)
    expect(last().templatesFailure).toBeNull()
    expect(await listTemplates(null)).toEqual([])
    expect(descriptionOf("# Only a heading\n")).toBe("")
  })

  test("a template's title and id are read from the value it default-exports, never from a card word before it", async () => {
    const { run, templatesRoot, draftsRoot } = await harness(compiles)
    await mkdir(join(templatesRoot, "carded"))
    await writeFile(join(templatesRoot, "carded", "tend.station.ts"), CARDED_ENTRY)
    const rows = (await run("listTemplates")) as TemplateRow[]
    expect(rows.map((row) => [row.id, row.title])).toEqual([
      ["carded", "Carded"],
      ["starter", "Starter"],
    ])
    const row = (await run("create", { id: "my-carded", template: "carded", title: "My Title" })) as DraftRow
    expect(row).toMatchObject({ title: "My Title", declaredId: "my-carded" })
    const entry = await readFile(join(draftsRoot, "my-carded", "tend.station.ts"), "utf8")
    expect(entry).toContain('title: "babysitting"')
    expect(entry).toContain('id: "my-carded",\n  title: "My Title",')
    expect(entry).not.toContain('"carded"')
    expect(entry).not.toContain('"Carded"')
    expect(declaredTitleOf(entry)).toBe("My Title")
    expect(declaredIdOf(entry)).toBe("my-carded")
    /* The call may sit inside a function the export calls (this builder's
       own shape); without a call, the exported value; without either,
       nothing is declared. */
    const wrapped = 'const make = (t: Terminal) => defineStation<Draw, Card>({\n  id: "wrapped",\n  title: "Wrapped",\n  machine: t,\n})\nexport default make(zellij())\n'
    expect([declaredIdOf(wrapped), declaredTitleOf(wrapped)]).toEqual(["wrapped", "Wrapped"])
    expect(rewriteIdentity(wrapped, "wrapped", "mine", "Mine")).toBe(wrapped.replace('id: "wrapped"', 'id: "mine"').replace('title: "Wrapped"', 'title: "Mine"'))
    expect([declaredIdOf('export default { id: "plain", title: "Plain" }'), declaredTitleOf('export default { id: "plain", title: "Plain" }')]).toEqual(["plain", "Plain"])
    expect(declaredIdOf('const config = { id: "x", title: "X" }')).toBeNull()
    expect(declaredTitleOf('const config = { id: "x", title: "X" }')).toBeNull()
  })

  test("an unreadable templates root is a fact on the draw and a refusal from listTemplates", async () => {
    const paths = await setup()
    const station = createStationBuilder({ terminal, templatesRoot: join(paths.root, "missing"), draftsRoot: paths.draftsRoot, compiler: () => compiles })
    const { tend, last } = fakeTend(refusingLoad)
    await expect(station.actions!.listTemplates!.run(tend, {} as never, props)).rejects.toThrow(/templates root .*missing cannot be read/)
    await station.loop!.run(tend, props)
    expect(last().templates).toEqual([])
    expect(last().templatesFailure).toMatch(/cannot be read/)
  })

  test("create copies the template into the drafts root as ordinary source under the new identity", async () => {
    const { run, last, draftsRoot } = await harness(compiles)
    const row = (await run("create", { id: "notes", template: "starter", title: "Notes" })) as DraftRow
    expect(row).toMatchObject({ id: "notes", title: "Notes", template: "starter", directory: join(draftsRoot, "notes"), declaredId: "notes", state: "written", compile: null, activation: null, failure: null })
    const entry = await readFile(join(draftsRoot, "notes", "tend.station.ts"), "utf8")
    expect(entry).toContain('id: "notes"')
    expect(entry).toContain('title: "Notes"')
    expect(entry).not.toContain('"starter"')
    expect(await readFile(join(draftsRoot, "notes", "tend.view.tsx"), "utf8")).toBe(STARTER_VIEW)
    expect(await readFile(join(draftsRoot, "notes", "README.md"), "utf8")).toBe(STARTER_README)
    expect(last().drafts).toEqual([row])
    /* The title is the template's when none is given. */
    const second = (await run("create", { id: "second", template: "starter" })) as DraftRow
    expect(second.title).toBe("Starter")
    expect(await readFile(join(draftsRoot, "second", "tend.station.ts"), "utf8")).toContain('title: "Starter"')
  })

  test("create refuses a duplicate id, an unknown template and a malformed id, leaving no stage behind", async () => {
    const { run, draftsRoot } = await harness(compiles)
    await run("create", { id: "notes", template: "starter" })
    await expect(run("create", { id: "notes", template: "starter" })).rejects.toThrow('A draft "notes" already exists')
    await expect(run("create", { id: "other", template: "nope" })).rejects.toThrow('No template "nope" — the templates are starter.')
    await expect(run("create", { id: "Not Valid", template: "starter" })).rejects.toThrow(/station id is lowercase/)
    await expect(run("create", { id: "other", template: "starter", title: "" })).rejects.toThrow(/one line of at most 80/)
    expect((await readdir(draftsRoot)).sort()).toEqual([".builder", "notes"])
  })

  test("a template whose id is a constant is copied byte for byte, and activate refuses it until the entry declares the draft's id", async () => {
    let loads = 0
    const { templatesRoot, draftsRoot, run } = await harness(compiles, async () => {
      loads += 1
      return refusingLoad()
    })
    await mkdir(join(templatesRoot, "constant"))
    await writeFile(join(templatesRoot, "constant", "tend.station.ts"), CONSTANT_ENTRY)
    const row = (await run("create", { id: "made", template: "constant" })) as DraftRow
    expect(row).toMatchObject({ id: "made", title: "Constant", declaredId: null })
    const entryPath = join(draftsRoot, "made", "tend.station.ts")
    expect(await readFile(entryPath, "utf8")).toBe(CONSTANT_ENTRY)
    await expect(run("activate", { id: "made" })).rejects.toThrow(`${entryPath} declares no literal id in its default export — edit it to declare id "made" before activating.`)
    /* The author edits the entry between actions; activate reads it again. */
    await writeFile(entryPath, CONSTANT_ENTRY.replace("id: stationId", 'id: "other"'))
    await expect(run("activate", { id: "made" })).rejects.toThrow(`${entryPath} declares id "other", not "made" — edit it so they match before activating.`)
    await writeFile(entryPath, CONSTANT_ENTRY.replace("id: stationId", 'id: "made"').replace('title: "Constant"', 'title: "Made"'))
    await expect(run("activate", { id: "made" })).rejects.toThrow(/enumeration is unverified/)
    expect(loads).toBe(1)
    const facts = (await run("preview", { id: "made" })) as { id: string }
    expect(facts.id).toBe("made")
    const rows = (await run("listTemplates")) as TemplateRow[]
    expect(rows.find((template) => template.id === "constant")?.title).toBe("Constant")

    expect(rewriteIdentity('export default { id: "a" }', "b", "c", undefined)).toBe('export default { id: "a" }')
    expect(rewriteIdentity("export default { id: 'a', title: 'T' }", "a", "c", 'Q"x')).toBe('export default { id: "c", title: "Q\\"x" }')
    expect(rewriteIdentity(CARDED_ENTRY, "carded", "mine", "Mine")).toBe(CARDED_ENTRY.replace('id: "carded"', 'id: "mine"').replace('title: "Carded"', 'title: "Mine"'))
    expect(rewriteIdentity(CONSTANT_ENTRY, "constant", "mine", undefined)).toBe(CONSTANT_ENTRY)
  })

  test("preview reports a compile failure as a fact, and activate refuses that draft without loading", async () => {
    let loads = 0
    const failing: Compiler = async ({ directory }) => ({ status: "failed", detail: `tend.view.tsx: Could not resolve: "./missing" at ${directory}/tend.view.tsx:1:1` })
    const { run, last } = await harness(failing, async () => {
      loads += 1
      return refusingLoad()
    })
    await run("create", { id: "notes", template: "starter" })
    const facts = await run("preview", { id: "notes" })
    expect(facts).toEqual({ id: "notes", status: "failed", detail: expect.stringContaining('Could not resolve: "./missing"') })
    expect(last().drafts[0]).toMatchObject({ state: "compile-failed", compile: { status: "failed" } })
    await expect(run("activate", { id: "notes" })).rejects.toThrow(/The draft "notes" does not compile: tend\.view\.tsx: Could not resolve/)
    expect(loads).toBe(0)
    await expect(run("preview", { id: "ghost" })).rejects.toThrow('No draft "ghost"')
  })

  test("activate loads the compiling draft through tend.stations.load and keeps the receipt as the draft's facts", async () => {
    const inputs: StationLoadInput[] = []
    const { run, last, draftsRoot } = await harness(compiles, async (input) => {
      inputs.push(input)
      return { requestId: input.requestId, stationId: "notes", sourceDigest: "d".repeat(64), destinationName: input.destinationName, activation: { machine: "local", fingerprint: "f1", revision: 3 }, viewStatus: "built" }
    })
    await run("create", { id: "notes", template: "starter" })
    const receipt = (await run("activate", { id: "notes" })) as StationLoadReceipt
    expect(inputs).toEqual([{ requestId: expect.stringMatching(/^create-notes-[0-9a-f-]+$/), source: { machine: "local", directory: join(draftsRoot, "notes") }, destinationName: "notes", operation: { kind: "create" } }])
    expect(receipt.stationId).toBe("notes")
    expect(last().drafts[0]).toMatchObject({
      state: "active",
      compile: { status: "compiles" },
      requestId: inputs[0]!.requestId,
      activation: { requestId: inputs[0]!.requestId, stationId: "notes", destinationName: "notes", machine: "local", fingerprint: "f1", viewStatus: "built" },
      failure: null,
    })
    await expect(run("activate", { id: "notes", requestId: "bad id" })).rejects.toThrow(/request id is letters/)
  })

  test("a refused activation is the draft's failure; an unchanged retry reuses the request id, and an active draft is not loaded again", async () => {
    const inputs: StationLoadInput[] = []
    let refuse = true
    const { run, last, draftsRoot } = await harness(compiles, async (input) => {
      inputs.push(input)
      if (refuse) return refusingLoad()
      return { requestId: input.requestId, stationId: "notes", sourceDigest: "e".repeat(64), destinationName: input.destinationName, activation: { machine: "local", fingerprint: "f2", revision: 1 }, viewStatus: "failed" }
    })
    await run("create", { id: "notes", template: "starter" })
    await expect(run("activate", { id: "notes", requestId: "req_1" })).rejects.toThrow(/enumeration is unverified/)
    const digest = await digestOf(join(draftsRoot, "notes"))
    expect(last().drafts[0]).toMatchObject({ state: "activation-failed", failure: expect.stringContaining("only macOS arm64"), activation: null, requestId: "req_1", requestDigest: digest })
    refuse = false
    await run("activate", { id: "notes" })
    expect(inputs.map((input) => input.requestId)).toEqual(["req_1", "req_1"])
    /* Activation and a working view are separate facts: the receipt's view
       status rides the row, and the station still counts as active. */
    expect(last().drafts[0]).toMatchObject({ state: "active", failure: null, activation: { viewStatus: "failed" } })
    expect(stateOf({ compile: { status: "failed", detail: "x" }, activation: last().drafts[0]!.activation, failure: null })).toBe("compile-failed")
    /* The daemon would answer the known request id with its first capture
       and call that success; the builder refuses instead of replaying. */
    await writeFile(join(draftsRoot, "notes", "tend.view.tsx"), STARTER_VIEW.replace("Nothing yet", "Edited"))
    await expect(run("activate", { id: "notes" })).rejects.toThrow(/already active as station "notes" \(request req_1\); changing a published station is operation "replace"/)
    expect(inputs).toHaveLength(2)
    expect(last().drafts[0]).toMatchObject({ state: "active", requestId: "req_1" })
  })

  test("edits preserve the recovery id; only the user's new-attempt action creates a fresh request", async () => {
    const inputs: StationLoadInput[] = []
    const { run, last, draftsRoot } = await harness(compiles, async (input) => {
      inputs.push(input)
      return refusingLoad()
    })
    await run("create", { id: "notes", template: "starter" })
    await expect(run("activate", { id: "notes" })).rejects.toThrow(/enumeration is unverified/)
    const first = inputs[0]!.requestId
    const firstDigest = last().drafts[0]!.requestDigest
    expect(first).toMatch(/^create-notes-[0-9a-f-]+$/)
    await expect(run("activate", { id: "notes" })).rejects.toThrow(/enumeration is unverified/)
    expect(inputs[1]!.requestId).toBe(first)
    await writeFile(join(draftsRoot, "notes", "README.md"), "# Notes\n\nEdited.\n")
    await expect(run("activate", { id: "notes" })).rejects.toThrow(/enumeration is unverified/)
    expect(inputs[2]!.requestId).toBe(first)
    expect(last().drafts[0]!.requestDigest).toBe(firstDigest)
    await expect(run("startNewAttempt", { id: "notes" })).rejects.toThrow(/enumeration is unverified/)
    const second = inputs[3]!.requestId
    expect(second).toMatch(/^create-notes-[0-9a-f-]+$/)
    expect(second).not.toBe(first)
    expect(last().drafts[0]).toMatchObject({ requestId: second, requestDigest: await digestOf(join(draftsRoot, "notes")) })
    /* Agents may recover old identities, but cannot rotate them. */
    await expect(run("activate", { id: "notes", requestId: "mine" })).rejects.toThrow(/Only the user can start a new attempt/)
    await expect(run("activate", { id: "notes", requestId: first })).rejects.toThrow(/enumeration is unverified/)
    expect(inputs.map((input) => input.requestId)).toEqual([first, first, first, second, first])
    /* The digest is the tree's bytes and paths, node_modules aside. */
    await mkdir(join(draftsRoot, "notes", "node_modules", "dep"), { recursive: true })
    await writeFile(join(draftsRoot, "notes", "node_modules", "dep", "index.js"), "module.exports = 1\n")
    expect(await digestOf(join(draftsRoot, "notes"))).toBe(last().drafts[0]!.requestDigest!)
  })

  test("discard removes the draft directory and its row; a hand-written directory joins the draw as written", async () => {
    const { run, last, draftsRoot } = await harness(compiles)
    await run("create", { id: "notes", template: "starter" })
    await mkdir(join(draftsRoot, "by-hand"))
    await writeFile(join(draftsRoot, "by-hand", "tend.station.ts"), 'export default { id: "by-hand", title: "By hand" }\n')
    await mkdir(join(draftsRoot, "not-a-draft"))
    const removed = await run("discard", { id: "notes" })
    expect(removed).toEqual({ id: "notes", directory: join(draftsRoot, "notes"), published: null })
    expect(await exists(join(draftsRoot, "notes"))).toBe(false)
    expect(last().drafts).toEqual([expect.objectContaining({ id: "by-hand", title: "By hand", template: null, declaredId: "by-hand", state: "written" })])
    await expect(run("discard", { id: "notes" })).rejects.toThrow('No draft "notes"')
  })

  test("the shipped compiler runs the bundler over a draft and reports its sentences as facts", async () => {
    const { run, tend, draftsRoot } = await harness(undefined)
    const compile = bunCompiler(tend, { bun: process.execPath })
    await run("create", { id: "notes", template: "starter" })
    const directory = join(draftsRoot, "notes")
    expect(await compile({ directory })).toEqual({ status: "compiles" })

    await writeFile(join(directory, "tend.view.tsx"), 'import { nothing } from "./missing"\nexport default () => nothing\n')
    const view = await compile({ directory })
    expect(view.status).toBe("failed")
    if (view.status === "failed") {
      expect(view.detail).toStartWith("tend.view.tsx: ")
      expect(view.detail).toContain('Could not resolve: "./missing"')
      expect(view.detail).toContain("tend.view.tsx:1:")
    }

    await writeFile(join(directory, "tend.station.ts"), "const broken = (\n")
    const entry = await compile({ directory })
    expect(entry).toMatchObject({ status: "failed", detail: expect.stringMatching(/^tend\.station\.ts: Unexpected end of file/) })

    await rm(join(directory, "tend.station.ts"))
    expect(await compile({ directory })).toMatchObject({ status: "failed", detail: expect.stringContaining("tend.station.ts") })
    expect(compileDetailOf("")).toBe("the bundler exited without a message")
    expect(compileDetailOf("1 | x\nerror: One\n    at /p/a.ts:1:1\nerror: Two\n")).toBe("One at /p/a.ts:1:1; Two")
    expect(compileDetailOf(`error: ${"y".repeat(2_000)}`).length).toBe(1_000)
    // The result assertions own progress; this cap only bounds a stalled runner.
  }, 30_000)

  test("the shipped compiler gives direct and symlinked drafts the same node builtin refusal", async () => {
    const { root, compile, directory, viewPath, failing } = await compilerHarness()
    await writeFile(viewPath, 'import { homedir } from "node:os"\nexport default () => homedir()\n')
    expect(await failing()).toBe("tend.view.tsx: tend.view.tsx -> node:os -- a view renders in the browser, where node:os does not exist; do that work in tend.station.ts and put its result in the draw.")
    const alias = join(root, "linked-draft")
    await symlink(directory, alias)
    expect(await compile({ directory: alias })).toEqual({ status: "failed", detail: await failing() })
  }, 30_000)

  test("the shipped compiler refuses a bare builtin in the view graph", async () => {
    const { directory, viewPath, failing } = await compilerHarness()
    await writeFile(join(directory, "helper.ts"), 'import { platform } from "os"\nexport const where = platform\n')
    await writeFile(viewPath, 'import { where } from "./helper"\nexport default () => where()\n')
    expect(await failing()).toContain("helper.ts -> os -- a view renders in the browser")
  })

  test("the shipped compiler refuses the daemon SDK in a view", async () => {
    const { viewPath, failing } = await compilerHarness()
    await writeFile(viewPath, 'import { defineStation } from "tend"\nexport default () => defineStation\n')
    expect(await failing()).toBe("tend.view.tsx: tend.view.tsx -> tend -- the daemon SDK does not reach the browser; a view receives its data through the draw and answers through dispatch.")
  })

  test("the shipped compiler resolves a shared UI component after it is created", async () => {
    const { root, compile, directory, viewPath, failing } = await compilerHarness()
    expect(sharedUiRootsFor(directory)).toEqual([join(directory, ".tend-ui"), join(root, "ui")])
    await writeFile(viewPath, 'import { Thing } from "@ui/thing"\nexport default () => <Thing />\n')
    expect(await failing()).toBe(`tend.view.tsx: The view imports "@ui/thing", but ${join(root, "ui", "thing")}.tsx (or .ts) does not exist in the shared ui directory.`)
    await mkdir(join(root, "ui"))
    await writeFile(join(root, "ui", "thing.tsx"), 'import { EmptyState } from "tend/kit"\nexport const Thing = () => <EmptyState icon="file">thing</EmptyState>\n')
    expect(await compile({ directory })).toEqual({ status: "compiles" })
  })

  test("the shipped compiler refuses a shared component path that escapes its namespace", async () => {
    const { viewPath, failing } = await compilerHarness()
    await writeFile(viewPath, 'import { Thing } from "@ui/../thing"\nexport default () => <Thing />\n')
    expect(await failing()).toContain('"@ui/../thing" is not a shared component path')
  })

  test("the shipped compiler refuses the testing kit in a station entry", async () => {
    const { entryPath, failing } = await compilerHarness()
    await writeFile(entryPath, `import { conversationTestKit } from "tend/testing"\nexport const kit = conversationTestKit()\n${STARTER_ENTRY}`)
    expect(await failing()).toBe(`tend.station.ts: ${TESTING_REFUSAL}`)
  })

  test("the shipped compiler reports Bun's refusal for an unknown Tend entrypoint", async () => {
    const { entryPath, failing } = await compilerHarness()
    await writeFile(entryPath, `import { nothing } from "tend/nothing"\nexport const some = nothing\n${STARTER_ENTRY}`)
    expect(await failing()).toMatch(/^tend\.station\.ts: Could not resolve: "tend\/nothing"/)
  })
})

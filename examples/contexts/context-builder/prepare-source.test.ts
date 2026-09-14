import { expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

import { writeContextSourceBundle } from "../../../tooling/build/context-source-bundle"
import { listTemplates } from "./templates"
import { prepareContextSources } from "./prepare-source"

const projectRoot = resolve(import.meta.dir, "../../..")
const roots: string[] = []

const fixture = async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "tend-prepare-source-")))
  roots.push(root)
  const source = join(root, "package")
  await writeContextSourceBundle(projectRoot, source)
  return { root, source, output: join(root, "prepared") }
}

const clean = async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
}

test("prepares one complete user-owned Builder tree with real examples and absolute configuration", async () => {
  try {
    const f = await fixture()
    const manifestBefore = await readFile(join(f.source, "manifest.json"))
    const result = await prepareContextSources({ source: f.source, output: f.output })
    expect(result).toEqual({
      root: f.output,
      contextBuilder: join(f.output, "context-builder"),
      examples: join(f.output, "examples"),
      drafts: join(f.output, "drafts"),
    })
    expect((await readdir(result.examples)).sort()).toEqual(["pr-babysitters", "shells"])
    expect(await listTemplates(result.examples)).toEqual([
      { id: "pr-babysitters", title: "PR Babysitters", description: "Your open pull requests are drawn with their stack and CI state, and wait for" },
      { id: "shells", title: "Shells", description: "One action and one button open the same plain login shell." },
    ])
    const configurationUrl = `${pathToFileURL(join(result.contextBuilder, "configuration.ts")).href}?fixture=${Date.now()}`
    const configuration = await import(configurationUrl) as {
      installedTemplatesRoot: string
      installedDraftsRoot: string
    }
    expect(configuration.installedTemplatesRoot).toBe(result.examples)
    expect(configuration.installedDraftsRoot).toBe(result.drafts)
    expect(await readFile(join(f.source, "manifest.json"))).toEqual(manifestBefore)
  } finally {
    await clean()
  }
})

test.each(["$&", "$`", "$'", "$$"])("configuration preserves literal replacement token %s in the chosen path", async (token) => {
  try {
    const f = await fixture()
    const output = join(f.root, `recovery-${token}`)
    const result = await prepareContextSources({ source: f.source, output })
    const configuration = await import(pathToFileURL(join(result.contextBuilder, "configuration.ts")).href)
    expect(configuration.installedTemplatesRoot).toBe(join(output, "examples"))
    expect(configuration.installedDraftsRoot).toBe(join(output, "drafts"))
    expect((await listTemplates(configuration.installedTemplatesRoot)).map(row => row.id))
      .toEqual(["pr-babysitters", "shells"])
  } finally {
    await clean()
  }
})

test("missing or corrupt packaged bytes refuse before creating output", async () => {
  try {
    for (const corruption of ["missing", "changed"] as const) {
      const f = await fixture()
      const entry = join(f.source, "shells/tend.context.ts")
      if (corruption === "missing") await rm(entry)
      else await writeFile(entry, "changed\n")
      await expect(prepareContextSources({ source: f.source, output: f.output })).rejects.toThrow(/inventory|does not match/)
      await expect(readdir(f.output)).rejects.toHaveProperty("code", "ENOENT")
      expect((await readdir(f.root)).filter((name) => name.includes("tend-preparing"))).toEqual([])
    }
  } finally {
    await clean()
  }
})

test("non-UTF-8 materialized corruption is compared as bytes and never published", async () => {
  try {
    const f = await fixture()
    await writeFile(join(f.source, "shells/README.md"), new Uint8Array([0xff]))
    await expect(prepareContextSources({ source: f.source, output: f.output })).rejects.toThrow("does not match")
    await expect(readdir(f.output)).rejects.toHaveProperty("code", "ENOENT")
  } finally {
    await clean()
  }
})

test("malformed generic copy plans refuse before staging or publication", async () => {
  try {
    for (const mutation of ["no-context", "two-contexts", "control-path", "missing-slot"] as const) {
      const f = await fixture()
      const manifestPath = join(f.source, "manifest.json")
      const manifest = JSON.parse(await readFile(manifestPath, "utf8"))
      if (mutation === "no-context") manifest.initialCopies = manifest.initialCopies.filter((copy: { destination: { root: string } }) => copy.destination.root !== "contexts")
      if (mutation === "two-contexts") manifest.initialCopies[1].destination.root = "contexts"
      if (mutation === "control-path") manifest.initialCopies[0].destination.path = "bad\npath"
      if (mutation === "missing-slot") manifest.configuration.slots.pop()
      await writeFile(manifestPath, `${JSON.stringify(manifest)}\n`)
      await expect(prepareContextSources({ source: f.source, output: f.output })).rejects.toThrow("manifest is invalid")
      await expect(readdir(f.output)).rejects.toHaveProperty("code", "ENOENT")
      expect((await readdir(f.root)).filter((name) => name.includes("tend-preparing"))).toEqual([])
    }
  } finally {
    await clean()
  }
})

test("a symbolic link inside the packaged inventory is never followed", async () => {
  try {
    const f = await fixture()
    const entry = join(f.source, "shells/README.md")
    const target = join(f.root, "outside.md")
    await writeFile(target, await readFile(entry))
    await rm(entry)
    await symlink(target, entry)
    await expect(prepareContextSources({ source: f.source, output: f.output })).rejects.toThrow("contains a symbolic link")
    await expect(readdir(f.output)).rejects.toHaveProperty("code", "ENOENT")
  } finally {
    await clean()
  }
})

test("an existing output directory or symlink is never replaced", async () => {
  try {
    const directory = await fixture()
    await mkdir(directory.output)
    await writeFile(join(directory.output, "owned.txt"), "keep\n")
    await expect(prepareContextSources({ source: directory.source, output: directory.output })).rejects.toThrow("output root must be new")
    expect(await readFile(join(directory.output, "owned.txt"), "utf8")).toBe("keep\n")

    const linked = await fixture()
    const target = join(linked.root, "target")
    await mkdir(target)
    await symlink(target, linked.output)
    await expect(prepareContextSources({ source: linked.source, output: linked.output })).rejects.toThrow("output root must be new")
    expect(await readdir(target)).toEqual([])
  } finally {
    await clean()
  }
})

test("exclusive publication admits at most one concurrent preparation", async () => {
  try {
    const f = await fixture()
    const answers = await Promise.allSettled([
      prepareContextSources({ source: f.source, output: f.output }),
      prepareContextSources({ source: f.source, output: f.output }),
    ])
    expect(answers.filter((answer) => answer.status === "fulfilled")).toHaveLength(1)
    expect(answers.filter((answer) => answer.status === "rejected")).toHaveLength(1)
    expect(await readFile(join(f.output, "context-builder/tend.context.ts"), "utf8")).toContain("defineContext")
    expect((await readdir(f.root)).filter((name) => name.includes("tend-preparing"))).toEqual([])
  } finally {
    await clean()
  }
})

test("partial earlier source remains untouched and cannot affect the prepared catalogue", async () => {
  try {
    const f = await fixture()
    const earlier = join(f.root, "earlier")
    await mkdir(join(earlier, "examples/shells"), { recursive: true })
    await writeFile(join(earlier, "examples/shells/owned.txt"), "earlier\n")
    const result = await prepareContextSources({ source: f.source, output: f.output })
    expect(await readFile(join(earlier, "examples/shells/owned.txt"), "utf8")).toBe("earlier\n")
    expect((await listTemplates(result.examples)).map((row) => row.id)).toEqual(["pr-babysitters", "shells"])
  } finally {
    await clean()
  }
})

test("the documented CLI prepares source using only explicit absolute arguments", async () => {
  try {
    const f = await fixture()
    const command = Bun.spawnSync({
      cmd: [
        process.execPath,
        "run",
        join(f.source, "context-builder/prepare-source.ts"),
        "--source",
        f.source,
        "--output",
        f.output,
      ],
      stderr: "pipe",
      stdout: "pipe",
    })
    expect(command.exitCode, command.stderr.toString()).toBe(0)
    expect(JSON.parse(command.stdout.toString())).toEqual({
      root: f.output,
      contextBuilder: join(f.output, "context-builder"),
      examples: join(f.output, "examples"),
      drafts: join(f.output, "drafts"),
    })
  } finally {
    await clean()
  }
})

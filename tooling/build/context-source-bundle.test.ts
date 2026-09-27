import { existsSync } from "node:fs"
import { createTestContextLoads, startTestHosting } from "../../apps/daemon/src/test-support/test-daemon"
import { collectContextTransferSnapshotInProcess } from "../../apps/daemon/src/contexts/context-discovery"
import { cp, chmod, mkdir, realpath, writeFile } from "node:fs/promises"
import { createDaemonRuntime } from "../../apps/daemon/src/runtime/daemon-runtime"
import { openStateWriter } from "../../apps/daemon/src/state/state-writer"
import { reconcileDaemonBeforeServing } from "../../apps/daemon/src/bootstrap/daemon-boot"
import { expect, test } from "bun:test"
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, posix, resolve } from "node:path"

import {
  buildContextSourceBundle,
  contextSourceDerivations,
  contextSourceInventory,
  contextSourceRewrites,
  writeContextSourceBundle,
  type ContextSourceBundle,
} from "./context-source-bundle"

const projectRoot = resolve(import.meta.dir, "../..")
const decode = (bytes: Uint8Array): ContextSourceBundle =>
  JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))

const filesIn = async (directory: string): Promise<string[]> =>
  (await readdir(directory, { withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .sort()

const pathsUnder = async (root: string): Promise<string[]> => {
  const found: string[] = []
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = join(root, entry.name)
    if (entry.isDirectory()) found.push(...await pathsUnder(path))
    else found.push(path)
  }
  return found
}

test("the source bundle is deterministic and carries every file in the selected copy-owned examples", async () => {
  const [first, second] = await Promise.all([
    buildContextSourceBundle(projectRoot),
    buildContextSourceBundle(projectRoot),
  ])
  expect(first).toEqual(second)
  expect(first.at(-1)).toBe(10)

  const bundle = decode(first)
  expect(bundle.version).toBe(1)
  expect(bundle.files.map((file) => file.path)).toEqual(contextSourceInventory)
  for (const directory of ["context-builder", "shells", "pr-babysitters"]) {
    expect(bundle.files.filter((file) => file.path.startsWith(`${directory}/`) && !file.path.includes("/ui/")).map((file) => file.path.slice(directory.length + 1)))
      .toEqual(await filesIn(resolve(projectRoot, "examples/contexts", directory)))
  }
  expect(bundle.files.filter((file) => file.path.startsWith("guidance/")).map((file) => file.path.slice("guidance/".length)))
    .toEqual(await filesIn(resolve(projectRoot, "examples/guidance")))
})

test("packaged views carry exact canonical helper bytes through explicit import mappings", async () => {
  const bundle = decode(await buildContextSourceBundle(projectRoot))
  for (const derivation of contextSourceDerivations) {
    expect(bundle.files.find((file) => file.path === derivation.path)?.utf8)
      .toBe(await readFile(resolve(projectRoot, derivation.source), "utf8"))
  }
  for (const rewrite of contextSourceRewrites) {
    const canonical = await readFile(resolve(projectRoot, "examples/contexts", rewrite.path), "utf8")
    expect(canonical.split(rewrite.quotedSpecifier)).toHaveLength(2)
    const packaged = bundle.files.find((file) => file.path === rewrite.path)!.utf8
    expect(packaged).toBe(canonical.replace(rewrite.quotedSpecifier, rewrite.replacement))
    expect(packaged).not.toContain(rewrite.quotedSpecifier)
  }
})

test("the bundled resource materializes editable source for ordinary recovery loads", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-context-sources-"))
  try {
    const directory = join(root, "resource")
    await writeContextSourceBundle(projectRoot, directory)
    const manifest = decode(await readFile(join(directory, "manifest.json")))
    for (const file of manifest.files) {
      expect(await readFile(join(directory, file.path), "utf8")).toBe(file.utf8)
    }
    expect(await readFile(join(directory, "context-builder/tend.context.ts"), "utf8"))
      .toContain("defineStation")
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("Workers is the only native station written whole under native and the manifest keeps its shape", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-context-sources-"))
  try {
    const directory = join(root, "resource")
    await writeContextSourceBundle(projectRoot, directory)
    const manifest = JSON.parse(await readFile(join(directory, "manifest.json"), "utf8")) as { files: { path: string }[] }
    expect(Object.keys(manifest).sort()).toEqual([
      "configuration", "files", "initialCopies", "preparation", "version",
    ])
    expect(manifest.files.some((file) => file.path.startsWith("workers/"))).toBe(false)
    const written = await pathsUnder(join(directory, "native"))
    expect(written).toContain(join(directory, "native", "workers", "tend.context.ts"))
    expect(written).toContain(join(directory, "native", "workers", "lib", "worker-delegation.ts"))
    expect(written.some((path) => /\.test\.(ts|tsx)$/.test(path))).toBe(false)
    expect(written.some((path) => path.endsWith("test-dom.ts"))).toBe(false)
    expect(written.some((path) => path.endsWith(".DS_Store"))).toBe(false)
    expect(JSON.parse(await readFile(join(directory, "native", "workers", "settings.json"), "utf8")))
      .toEqual({ machine: "local", repositories: [] })
    expect(existsSync(join(directory, "native", "shells"))).toBe(false)
    expect(existsSync(join(directory, "native", "pr-babysitters"))).toBe(false)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("the shipped Workers controller stays within its source tree", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-native-workers-"))
  try {
    const directory = join(root, "resource")
    await writeContextSourceBundle(projectRoot, directory)
    const snapshot = await collectContextTransferSnapshotInProcess(join(directory, "native", "workers"))
    expect(snapshot.fingerprint.whole).toBeTruthy()
    expect(snapshot.files.some((file) => file.path.startsWith("node_modules/react/"))).toBe(false)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}, 15_000)

test("Day and Backlog transfer their report Apply contract through each station's lib", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-report-station-transfer-"))
  try {
    for (const name of ["day", "backlog"]) {
      const source = resolve(projectRoot, "examples/contexts/brian/contexts", name)
      const destination = join(root, name)
      await cp(source, destination, { recursive: true, dereference: true })
      const snapshot = await collectContextTransferSnapshotInProcess(destination)
      expect(snapshot.files.some((file) => file.path === "lib/report-apply.ts")).toBe(true)
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("the generic copy plan activates only Builder and keeps the other examples outside discovery", async () => {
  const bundle = decode(await buildContextSourceBundle(projectRoot))
  expect(bundle.initialCopies).toEqual([
    { sourcePrefix: "context-builder", destination: { root: "contexts", path: "context-builder" } },
    { sourcePrefix: "pr-babysitters", destination: { root: "examples", path: "pr-babysitters" } },
    { sourcePrefix: "shells", destination: { root: "examples", path: "shells" } },
  ])
  expect(bundle.configuration).toEqual({
    path: "context-builder/configuration.ts",
    slots: [
      { placeholder: "__TEND_INSTALLED_DRAFTS_ROOT__", value: "draftsRoot" },
      { placeholder: "__TEND_INSTALLED_TEMPLATES_ROOT__", value: "examplesRoot" },
    ],
  })
  expect(bundle.preparation).toEqual({ script: "context-builder/prepare-source.ts" })
  const configuration = bundle.files.find((file) => file.path === bundle.configuration.path)!.utf8
  for (const slot of bundle.configuration.slots) {
    expect(configuration.match(new RegExp(slot.placeholder, "g"))?.length).toBe(1)
    expect(configuration).toContain(JSON.stringify(slot.placeholder))
  }
  expect(bundle.files.some((file) => file.path === bundle.preparation.script)).toBe(true)
})

test("every carried relative import resolves inside the explicit bundle", async () => {
  const bundle = decode(await buildContextSourceBundle(projectRoot))
  const paths = new Set(bundle.files.map((file) => file.path))
  for (const file of bundle.files.filter((entry) =>
    /\.[cm]?[jt]sx?$/.test(entry.path) && !entry.path.includes(".test."),
  )) {
    const imports = [...file.utf8.matchAll(/(?:\bfrom\s+|\bimport\s*\()\s*["'](\.[^"']+)["']/g)]
    for (const match of imports) {
      const base = posix.normalize(posix.join(posix.dirname(file.path), match[1]!))
      const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]
      expect(candidates.some((candidate) => paths.has(candidate)), `${file.path} imports ${match[1]}`).toBe(true)
    }
  }
})

test("the inventory contains only safe public UTF-8 source paths", async () => {
  const bundle = decode(await buildContextSourceBundle(projectRoot))
  for (const file of bundle.files) {
    expect(file.path).toBe(posix.normalize(file.path))
    expect(file.path).not.toStartWith("/")
    expect(file.path).not.toContain("..")
    expect(file.path).not.toMatch(/(^|\/)(node_modules|\.git|brian|dist|\.cache)(\/|$)/)
    expect(file.utf8.length).toBeGreaterThan(0)
  }
  expect(bundle.files.some((file) => file.path === "README.md")).toBe(true)
  expect(bundle.files.some((file) => file.path === "guidance/guidance.test.ts")).toBe(true)
})

/** Real compiler, canonical public load and hosting; no live provider or session launch.
 * The initial-copy case mirrors manifest configuration substitution; native
 * publication itself is covered by the native initial_sources suite. */
test.each(["prepared", "initial-copy"] as const)(
  "%s source loads through the public user service and creates a selected draft without changing prior copies",
  async (delivery) => {
    const root = await mkdtemp(join(await realpath(tmpdir()), "tend-recovery-load-"))
    const runtime = createDaemonRuntime()
    const oldPath = process.env.PATH
    try {
      const bundle = join(root, "package")
      const output = join(root, delivery === "prepared" ? "new recovery-$&-$`-$'-$$" : "new recovery")
      const bin = join(root, "bin")
      await mkdir(bin)
      await writeFile(join(bin, "gh"), "#!/bin/sh\nexit 1\n")
      await chmod(join(bin, "gh"), 0o700)
      process.env.PATH = `${bin}:${oldPath ?? ""}`
      const stateDirectory = join(root, "state")
      const contextsRoot = join(root, "contexts")
      for (const path of [stateDirectory, contextsRoot, join(root, "old/examples/shells")]) {
        await mkdir(path, { recursive: true, mode: 0o700 })
      }
      const receipt = join(root, "old/initial-sources.json")
      const oldSource = join(root, "old/examples/shells/tend.context.ts")
      await writeFile(receipt, '{"status":"attempted"}')
      await writeFile(oldSource, "user-owned bytes")
      await writeContextSourceBundle(projectRoot, bundle)
      if (delivery === "prepared") {
        const child = Bun.spawn([
          process.execPath, "run", join(bundle, "context-builder/prepare-source.ts"),
          "--source", bundle, "--output", output,
        ], { stdout: "pipe", stderr: "pipe" })
        const [code, stderr] = await Promise.all([
          child.exited, new Response(child.stderr).text(), new Response(child.stdout).text(),
        ])
        expect(code, stderr).toBe(0)
      } else {
        const manifest = decode(await readFile(join(bundle, "manifest.json")))
        for (const copy of manifest.initialCopies) {
          const destination = join(output, copy.destination.root === "examples" ? "examples" : "", copy.destination.path)
          await cp(join(bundle, copy.sourcePrefix), destination, { recursive: true })
        }
        const configurationPath = join(output, manifest.configuration.path)
        let configuration = await readFile(configurationPath, "utf8")
        for (const slot of manifest.configuration.slots) {
          const directory = join(output, slot.value === "examplesRoot" ? "examples" : "drafts")
          configuration = configuration.replace(JSON.stringify(slot.placeholder), JSON.stringify(directory))
        }
        await writeFile(configurationPath, configuration)
      }
      const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
      let loads!: ReturnType<typeof createTestContextLoads>
      const hosting = startTestHosting({
        runtime, writer, contextsRoot, stateDirectory,
        loadContext: (contextId, input, lease) => loads.load({ kind: "context", contextId }, input, lease),
      })
      runtime.own(() => hosting.stop())
      loads = createTestContextLoads({ runtime, stateDirectory, contextsRoot, hosting })
      await reconcileDaemonBeforeServing({
        sourcePublications: loads, hosting, remoteHosting: undefined,
        sessions: { pollOnce: async () => {}, startPolling() {} },
      })
      const loaded = await loads.load({ kind: "user" }, {
        requestId: "prepared-builder", source: { machine: "local", directory: join(output, "context-builder") },
        destinationName: "context-builder", operation: { kind: "create" },
      })
      expect(loaded.contextId).toBe("context-builder")
      expect(loaded.viewStatus).toBe("built")
      for (const id of ["shells", "pr-babysitters"]) {
        const example = await loads.load({ kind: "user" }, {
          requestId: `example-${id}`, source: { machine: "local", directory: join(output, "examples", id) },
          destinationName: id, operation: { kind: "create" },
        })
        expect(example.contextId).toBe(id)
        expect(example.viewStatus).toBe("built")
      }
      const templates = async () => await hosting.invokeAction("context-builder", "listTemplates", {}) as { id: string }[]
      expect((await templates()).map(row => row.id).sort()).toEqual(["pr-babysitters", "shells"])
      await hosting.invokeAction("context-builder", "create", { id: "my-shell", template: "shells", title: "My shell" })
      expect(await readFile(join(output, "drafts/my-shell/tend.context.ts"), "utf8")).toContain("my-shell")
      expect(await readFile(receipt, "utf8")).toBe('{"status":"attempted"}')
      expect(await readFile(oldSource, "utf8")).toBe("user-owned bytes")
      await rm(join(output, "examples/shells"), { recursive: true })
      expect((await templates()).map(row => row.id)).toEqual(["pr-babysitters"])
      await rm(join(output, "examples"), { recursive: true })
      await expect(templates()).rejects.toThrow("cannot be read")
    } finally {
      try {
        await runtime.dispose()
      } finally {
        if (oldPath === undefined) delete process.env.PATH
        else process.env.PATH = oldPath
        await rm(root, { recursive: true, force: true })
      }
    }
  },
  30_000,
)

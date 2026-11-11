import { describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  buildMetadataDefine,
  shellDefine,
  buildWithSourceDigest,
  cargoProfileDirectory,
  processBuildIdHost,
  smokeBuildIds,
  sourceDigest,
  type BuildIdHost,
  type Command,
  type Environment,
} from "./build-id"

type Inputs = { tree: string; lock: string; bun: string; rustc: string }

const BASE: Inputs = {
  tree: "4b825dc642cb6eb9a060e54bf8d69288fbee4904",
  lock: "{\"lockfileVersion\":1}",
  bun: "1.4.2",
  rustc: "rustc 1.90.0 (1159e78c4 2025-09-14)",
}

type Stamp = (step: string, round: number, environment: Environment) => string

const stampedWithTheDigest: Stamp = (_step, _round, environment) => `id ${environment.TEND_BUILD_METADATA}`

const world = (inputs: Inputs, exitCodes: readonly number[] = [], stamp: Stamp = stampedWithTheDigest) => {
  const spawned: { command: Command; environment: Environment }[] = []
  const files = new Map<string, string>([["/repo/bun.lock", inputs.lock]])
  const host: BuildIdHost = {
    root: "/repo",
    bunVersion: inputs.bun,
    environment: { HOME: "/home/brian", PATH: "/usr/bin" },
    capture: async (command, environment) => {
      if (command[0] === "git" && command[1] === "add") return ""
      if (command[0] === "git" && command[1] === "write-tree") {
        return `${inputs.tree}${[...files.keys()].filter((path) => !path.includes("/dist/") && !path.includes("/binaries/") && !path.includes("/.cache/")).length}\n`
      }
      if (command.join(" ") === "rustc --print host-tuple") return "aarch64-apple-darwin\n"
      if (command.join(" ") === "rustc --version") return `${inputs.rustc}\n`
      throw new Error(`unexpected command ${command.join(" ")} with ${JSON.stringify(environment)}`)
    },
    readFile: async (path) => {
      const text = files.get(path)
      if (text === undefined) throw new Error(`ENOENT ${path}`)
      return new TextEncoder().encode(text)
    },
    exists: async (path) => files.has(path),
    withTemporaryFile: async (path, text, use) => {
      files.set(path, text)
      try {
        return await use()
      } finally {
        files.delete(path)
      }
    },
    filesUnder: async (directory) => [...files.keys()].filter((path) => path.startsWith(`${directory}/`)),
    scratch: async (use) => use("/scratch/build-id"),
    spawn: async (command, environment) => {
      spawned.push({ command, environment })
      const step = command.slice(2, 4).join(" ")
      const round = spawned.filter((earlier) => earlier.command.join(" ") === command.join(" ")).length
      const put = (path: string) => files.set(path, `bytes ${stamp(step, round, environment)} bytes`)
      if (step === "build:mobile") put("/repo/apps/mobile/web/dist/assets/index.js")
      if (step === "build:sidecar") {
        put("/repo/native/tend-shell/binaries/tend-daemon-aarch64-apple-darwin")
        put("/repo/native/tend-shell/binaries/tend-aarch64-apple-darwin")
        put("/repo/native/tend-shell/binaries/tend-daemon-linux-x64.mjs")
      }
      if (step === "tauri build") {
        put("/repo/apps/desktop/dist/assets/index.js")
        put("/repo/.cache/cargo/release/tend-native")
      }
      return exitCodes[spawned.length - 1] ?? 0
    },
  }
  return { host, spawned, files }
}

const gitRepository = async (): Promise<{ root: string; host: BuildIdHost; dispose: () => Promise<void> }> => {
  const root = await mkdtemp(join(tmpdir(), "tend-build-id-test-"))
  const host = processBuildIdHost(root)
  await host.capture(["git", "init", "--quiet"], host.environment)
  await writeFile(join(root, "bun.lock"), "{}")
  await mkdir(join(root, "apps/daemon"), { recursive: true })
  await writeFile(join(root, "apps/daemon/main.ts"), "export const answer = 42\n")
  return { root, host, dispose: () => rm(root, { recursive: true, force: true }) }
}

describe("the source digest", () => {
  test("is twelve hex characters and the same for the same inputs", async () => {
    const first = await sourceDigest(world(BASE).host)
    expect(first).toMatch(/^[0-9a-f]{12}$/)
    expect(await sourceDigest(world(BASE).host)).toBe(first)
  })

  test("changes when the tree, the lockfile, Bun or rustc changes", async () => {
    const base = await sourceDigest(world(BASE).host)
    const variants: Inputs[] = [
      { ...BASE, tree: "5b825dc642cb6eb9a060e54bf8d69288fbee4904" },
      { ...BASE, lock: "{\"lockfileVersion\":2}" },
      { ...BASE, bun: "1.4.3" },
      { ...BASE, rustc: "rustc 1.91.0 (f8297e351 2025-10-28)" },
    ]
    const digests = await Promise.all(variants.map((inputs) => sourceDigest(world(inputs).host)))
    expect(new Set([base, ...digests]).size).toBe(5)
  })

  test("of a real tree moves with a source edit and not with build outputs", async () => {
    const repository = await gitRepository()
    try {
      const before = await sourceDigest(repository.host)
      for (const output of ["dist/index.js", "apps/desktop/dist/a.js", "x/.cache/y", "native/tend-shell/binaries/tend-daemon", ".scratch/note.md"]) {
        await mkdir(join(repository.root, output, ".."), { recursive: true })
        await writeFile(join(repository.root, output), "built")
      }
      expect(await sourceDigest(repository.host)).toBe(before)
      await writeFile(join(repository.root, "apps/daemon/main.ts"), "export const answer = 43\n")
      expect(await sourceDigest(repository.host)).not.toBe(before)
    } finally {
      await repository.dispose()
    }
  })

  test("of a real tree ignores a GIT_DIR or GIT_WORK_TREE pointing somewhere else", async () => {
    const repository = await gitRepository()
    const elsewhere = await gitRepository()
    try {
      await writeFile(join(elsewhere.root, "apps/daemon/main.ts"), "export const answer = 7\n")
      const digest = await sourceDigest(repository.host)
      const misdirected: BuildIdHost = {
        ...repository.host,
        environment: { ...repository.host.environment, GIT_DIR: join(elsewhere.root, ".git"), GIT_WORK_TREE: elsewhere.root },
      }
      expect(await sourceDigest(misdirected)).toBe(digest)
    } finally {
      await Promise.all([repository.dispose(), elsewhere.dispose()])
    }
  })
})

describe("a smoke that was killed", () => {
  test("leaves a marker every later digest and build refuses, and the next smoke still runs", async () => {
    const { host, files, spawned } = world(BASE)
    files.set("/repo/.build-id-smoke", "1")
    await expect(sourceDigest(host)).rejects.toThrow("/repo/.build-id-smoke is left from a smoke build that was killed; delete it")
    await expect(buildWithSourceDigest(host, [])).rejects.toThrow("left from a smoke build that was killed")
    expect(spawned).toEqual([])
    files.delete("/repo/.build-id-smoke")
    await smokeBuildIds(host, [])
    expect(files.has("/repo/.build-id-smoke")).toBe(false)
  })

  test("by an interrupt removes the file it wrote before the process exits", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-build-id-interrupt-"))
    try {
      const marker = join(root, "marker")
      const child = Bun.spawn([process.execPath, "-e", `
        const { processBuildIdHost } = await import(${JSON.stringify(join(import.meta.dir, "build-id.ts"))})
        await processBuildIdHost(${JSON.stringify(root)}).withTemporaryFile(${JSON.stringify(marker)}, "1", async () => {
          console.log("written")
          await new Promise(() => {})
        })
      `], { stdout: "pipe", stderr: "inherit" })
      const reader = child.stdout.getReader()
      expect(new TextDecoder().decode((await reader.read()).value)).toContain("written")
      expect(await Bun.file(marker).exists()).toBe(true)
      child.kill("SIGINT")
      expect(await child.exited).toBe(130)
      expect(await Bun.file(marker).exists()).toBe(false)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})

describe("the define each bundler is handed", () => {
  test("names the digest, is empty without one, and refuses anything else", () => {
    expect(buildMetadataDefine("7116fcd5ac14")).toEqual({ TEND_BUILD_METADATA: "\"7116fcd5ac14\"" })
    expect(buildMetadataDefine(undefined)).toEqual({})
    for (const malformed of ["", "7116FCD5AC14", "7116fcd5ac1", "7116fcd5ac14.1"]) {
      expect(() => buildMetadataDefine(malformed)).toThrow("TEND_BUILD_METADATA must be the source digest")
    }
  })

  test("names the garden shell only when it is asked for, and refuses a shell there is not", () => {
    expect(shellDefine("gardens")).toEqual({ TEND_SHELL: "\"gardens\"" })
    expect(shellDefine("stations")).toEqual({})
    expect(shellDefine(undefined)).toEqual({})
    expect(() => shellDefine("garden")).toThrow('TEND_SHELL is one of stations, gardens, not "garden".')
  })
})

describe("the build wrapper", () => {
  test("hands one digest to the phone bundle, the sidecar and the shell", async () => {
    const { host, spawned } = world(BASE)
    const digest = await buildWithSourceDigest(host, ["--bundles", "app"])
    expect(spawned.map(({ command }) => command)).toEqual([
      ["bun", "run", "build:mobile"],
      ["bun", "run", "build:sidecar"],
      ["bun", "run", "tauri", "build", "--bundles", "app"],
    ])
    for (const { environment } of spawned) {
      expect(environment).toEqual({ HOME: "/home/brian", PATH: "/usr/bin", TEND_BUILD_METADATA: digest })
    }
  })

  test("stops at the first step that fails", async () => {
    const { host, spawned } = world(BASE, [0, 3])
    await expect(buildWithSourceDigest(host, [])).rejects.toThrow("bun run build:sidecar exited with 3")
    expect(spawned).toHaveLength(2)
  })
})

describe("the build smoke", () => {
  test("builds twice around a one-byte change and finds each build's digest in every artifact", async () => {
    const { host, files } = world(BASE)
    const report = await smokeBuildIds(host, ["--no-bundle"])
    expect(report.first).not.toBe(report.second)
    expect(report.artifacts).toEqual([
      "tend-daemon",
      "tend",
      "tend-daemon-linux-x64.mjs",
      "tend-native",
      "apps/desktop/dist",
      "apps/mobile/web/dist",
    ])
    expect(files.has("/repo/.build-id-smoke")).toBe(false)
  })

  test("names the artifact that kept the first build's id", async () => {
    const digests: string[] = []
    const staleSidecar: Stamp = (step, round, environment) => {
      if (round === 1) digests.push(environment.TEND_BUILD_METADATA!)
      return `id ${step === "build:sidecar" && round === 2 ? digests[0] : environment.TEND_BUILD_METADATA}`
    }
    const { host, files } = world(BASE, [], staleSidecar)
    const failure = await smokeBuildIds(host, ["--no-bundle"]).catch((error: Error) => error)
    expect(failure).toBeInstanceOf(Error)
    expect((failure as Error).message).toContain(`tend-daemon: first build carries ${digests[0]}, second build carries ${digests[0]}\n`)
    expect(files.has("/repo/.build-id-smoke")).toBe(false)
  })

  test("names the artifact that carries no build id", async () => {
    const unstamped: Stamp = (step, round, environment) =>
      step === "build:sidecar" && round === 2 ? "id stale" : `id ${environment.TEND_BUILD_METADATA}`
    const { host } = world(BASE, [], unstamped)
    await expect(smokeBuildIds(host, ["--no-bundle"])).rejects.toThrow(/^tend-daemon: first build carries [0-9a-f]{12}, second build carries no build digest$/m)
  })

  test("reads tend-native from the debug profile and CARGO_TARGET_DIR the build was given", async () => {
    const { host } = world(BASE)
    const elsewhere: BuildIdHost = { ...host, environment: { ...host.environment, CARGO_TARGET_DIR: "/cargo" } }
    await expect(smokeBuildIds(elsewhere, ["--debug"])).rejects.toThrow("ENOENT /cargo/debug/tend-native")
  })

  test("reads tend-native from CARGO_BUILD_TARGET_DIR, and from the triple directory a --target build writes", async () => {
    const { host } = world(BASE)
    const configured: BuildIdHost = { ...host, environment: { ...host.environment, CARGO_BUILD_TARGET_DIR: "/configured" } }
    await expect(smokeBuildIds(configured, [])).rejects.toThrow("ENOENT /configured/release/tend-native")
    const both: BuildIdHost = { ...host, environment: { ...host.environment, CARGO_BUILD_TARGET_DIR: "/configured", CARGO_TARGET_DIR: "/cargo" } }
    await expect(smokeBuildIds(both, [])).rejects.toThrow("ENOENT /cargo/release/tend-native")
    await expect(smokeBuildIds(host, ["--target", "x86_64-apple-darwin"])).rejects.toThrow("ENOENT /repo/.cache/cargo/x86_64-apple-darwin/release/tend-native")
    await expect(smokeBuildIds(host, ["--target=universal-apple-darwin", "--debug"])).rejects.toThrow("ENOENT /repo/.cache/cargo/universal-apple-darwin/debug/tend-native")
  })

  test("reads the cargo target directory the repository's cargo configuration names", async () => {
    const configuration = Bun.TOML.parse(await Bun.file(join(import.meta.dir, "../../.cargo/config.toml")).text()) as { build: { "target-dir": string } }
    expect(cargoProfileDirectory("/repo", {}, [])).toBe(join("/repo", configuration.build["target-dir"], "release"))
  })
})

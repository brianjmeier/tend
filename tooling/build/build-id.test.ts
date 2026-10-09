import { describe, expect, test } from "bun:test"

import { buildMetadataDefine, buildWithSourceDigest, sourceDigest, type BuildIdHost, type Command, type Environment } from "./build-id"

type Inputs = { tree: string; lock: string; bun: string; rustc: string }

const BASE: Inputs = {
  tree: "4b825dc642cb6eb9a060e54bf8d69288fbee4904",
  lock: "{\"lockfileVersion\":1}",
  bun: "1.4.2",
  rustc: "rustc 1.90.0 (1159e78c4 2025-09-14)",
}

const world = (inputs: Inputs, exitCodes: readonly number[] = []) => {
  const captured: { command: Command; environment: Environment }[] = []
  const spawned: { command: Command; environment: Environment }[] = []
  const read: string[] = []
  const host: BuildIdHost = {
    root: "/repo",
    bunVersion: inputs.bun,
    environment: { HOME: "/home/brian", PATH: "/usr/bin" },
    capture: async (command, environment) => {
      captured.push({ command, environment })
      if (command[0] === "git" && command[1] === "add") return ""
      if (command[0] === "git" && command[1] === "write-tree") return `${inputs.tree}\n`
      if (command[0] === "rustc") return `${inputs.rustc}\n`
      throw new Error(`unexpected command ${command.join(" ")}`)
    },
    readFile: async (path) => {
      read.push(path)
      return new TextEncoder().encode(inputs.lock)
    },
    scratch: async (use) => use("/scratch/build-id"),
    spawn: async (command, environment) => {
      spawned.push({ command, environment })
      return exitCodes[spawned.length - 1] ?? 0
    },
  }
  return { host, captured, spawned, read }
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

  test("writes the working tree through a scratch index, leaving out build outputs", async () => {
    const { host, captured, read } = world(BASE)
    await sourceDigest(host)
    const git = captured.filter(({ command }) => command[0] === "git")
    expect(git.map(({ command }) => command[1])).toEqual(["add", "write-tree"])
    for (const { environment } of git) {
      expect(environment).toEqual({ HOME: "/home/brian", PATH: "/usr/bin", GIT_INDEX_FILE: "/scratch/build-id/index" })
    }
    expect(git[0]!.command).toEqual([
      "git", "add", "--all", "--", ".",
      ":(exclude,glob)**/.cache/**",
      ":(exclude,glob)**/dist/**",
      ":(exclude,glob)**/binaries/**",
      ":(exclude,glob)**/.scratch/**",
    ])
    expect(read).toEqual(["/repo/bun.lock"])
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

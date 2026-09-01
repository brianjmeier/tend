import { createHash } from "node:crypto"
import { expect, test } from "bun:test"
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  readlink,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, relative } from "node:path"

import {
  MOVE_ACTIVE_TO_PREVIOUS,
  PREPARE_ACTIVE_GENERATION,
  PROMOTE_ACTIVE_GENERATION,
  PUBLISH_ACTIVE_MANIFEST,
  RESTORE_PREVIOUS_ACTIVE_GENERATION,
  WRITE_ACTIVE_MANIFEST_TEMP,
} from "./provision-activation-filesystem"

type Generation = Readonly<{
  runtime: string
  runtimeDigest: string
  runtimeBytes: number
  bundle: string
  bundleDigest: string
  bundleBytes: number
}>

const generation = (label: string): Generation => {
  const runtime = `runtime-${label}\n`
  const bundle = `daemon-${label}\n`
  return {
    runtime,
    runtimeDigest: createHash("sha256").update(runtime).digest("hex"),
    runtimeBytes: Buffer.byteLength(runtime),
    bundle,
    bundleDigest: createHash("sha256").update(bundle).digest("hex"),
    bundleBytes: Buffer.byteLength(bundle),
  }
}

const oldGeneration = generation("old")
const newGeneration = generation("new")

const writeGeneration = async (
  directory: string,
  value: Generation,
): Promise<void> => {
  await mkdir(directory, { mode: 0o700 })
  await Promise.all([
    writeFile(join(directory, "runtime"), value.runtime, { mode: 0o700 }),
    writeFile(join(directory, "daemon.mjs"), value.bundle, { mode: 0o600 }),
    writeFile(
      join(directory, "manifest"),
      `runtime ${value.runtimeDigest}\ndaemon ${value.bundleDigest}\n`,
      { mode: 0o600 },
    ),
  ])
}

const run = (
  script: string,
  label: string,
  argv: readonly string[],
): ReturnType<typeof Bun.spawnSync> =>
  Bun.spawnSync(["/bin/sh", "-c", script, label, ...argv])

const missing = (path: string): Promise<boolean> =>
  lstat(path).then(
    () => false,
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return true
      throw error
    },
  )

const restoreArguments = (input: {
  root: string
  active: string
  previous: string
  rejected: string
  uid: string
}): readonly string[] => [
  input.root,
  input.active,
  input.previous,
  input.rejected,
  input.uid,
  oldGeneration.runtimeDigest,
  String(oldGeneration.runtimeBytes),
  oldGeneration.bundleDigest,
  String(oldGeneration.bundleBytes),
  newGeneration.runtimeDigest,
  String(newGeneration.runtimeBytes),
  newGeneration.bundleDigest,
  String(newGeneration.bundleBytes),
]

const expectGeneration = async (
  directory: string,
  expected: Generation,
): Promise<void> => {
  expect((await readdir(directory)).sort()).toEqual([
    "daemon.mjs",
    "manifest",
    "runtime",
  ])
  expect(await readFile(join(directory, "runtime"), "utf8")).toBe(
    expected.runtime,
  )
  expect(await readFile(join(directory, "daemon.mjs"), "utf8")).toBe(
    expected.bundle,
  )
  expect(await readFile(join(directory, "manifest"), "utf8")).toBe(
    `runtime ${expected.runtimeDigest}\ndaemon ${expected.bundleDigest}\n`,
  )
}

test.skipIf(process.platform !== "linux")(
  "the production activation scripts retain and exactly restore the predecessor",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-active-restore-"))
    const uid = String(process.getuid?.() ?? 0)
    const active = join(root, "active")
    const stage = join(root, `active.incoming-${"a".repeat(16)}`)
    const previous = join(root, `active.previous-${"b".repeat(16)}`)
    const runtimeSource = join(root, "new-runtime")
    const bundleSource = join(root, "new-daemon")

    try {
      await chmod(root, 0o700)
      await writeGeneration(active, oldGeneration)
      await Promise.all([
        writeFile(runtimeSource, newGeneration.runtime, { mode: 0o700 }),
        writeFile(bundleSource, newGeneration.bundle, { mode: 0o600 }),
      ])
      expect(run(PREPARE_ACTIVE_GENERATION, "tend-test-prepare", [
        runtimeSource,
        bundleSource,
        stage,
        uid,
      ]).exitCode).toBe(0)
      expect(run(WRITE_ACTIVE_MANIFEST_TEMP, "tend-test-write-manifest", [
        stage,
        uid,
        newGeneration.runtimeDigest,
        newGeneration.bundleDigest,
      ]).exitCode).toBe(0)
      expect(run(PUBLISH_ACTIVE_MANIFEST, "tend-test-publish-manifest", [
        stage,
        uid,
      ]).exitCode).toBe(0)
      expect(run(MOVE_ACTIVE_TO_PREVIOUS, "tend-test-move-previous", [
        active,
        previous,
        uid,
      ]).exitCode).toBe(0)
      expect(run(PROMOTE_ACTIVE_GENERATION, "tend-test-promote", [
        stage,
        active,
        uid,
        String(newGeneration.runtimeBytes),
        String(newGeneration.bundleBytes),
      ]).exitCode).toBe(0)
      await expectGeneration(active, newGeneration)
      await expectGeneration(previous, oldGeneration)

      const restored = run(
        RESTORE_PREVIOUS_ACTIVE_GENERATION,
        "tend-test-restore-previous",
        restoreArguments({ root, active, previous, rejected: stage, uid }),
      )
      expect({
        exitCode: restored.exitCode,
        stdout: restored.stdout?.toString(),
        stderr: restored.stderr?.toString(),
      }).toEqual({ exitCode: 0, stdout: "restored-v1\n", stderr: "" })
      await expectGeneration(active, oldGeneration)
      expect(await missing(previous)).toBe(true)
      expect(await missing(stage)).toBe(true)

      const adopted = run(
        RESTORE_PREVIOUS_ACTIVE_GENERATION,
        "tend-test-adopt-restored",
        restoreArguments({ root, active, previous, rejected: stage, uid }),
      )
      expect({
        exitCode: adopted.exitCode,
        stdout: adopted.stdout?.toString(),
        stderr: adopted.stderr?.toString(),
      }).toEqual({ exitCode: 0, stdout: "restored-v1\n", stderr: "" })
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "every exact rollback crash prefix converges to one clean predecessor",
  async () => {
    for (const state of [
      "fresh",
      "parked",
      "restored",
      "cleanup-runtime",
      "cleanup-manifest",
      "cleanup-empty",
      "clean",
    ] as const) {
      const root = await mkdtemp(join(tmpdir(), `tend-active-${state}-`))
      const uid = String(process.getuid?.() ?? 0)
      const active = join(root, "active")
      const previous = join(root, `active.previous-${"c".repeat(16)}`)
      const rejected = join(root, `active.incoming-${"d".repeat(16)}`)
      try {
        await chmod(root, 0o700)
        if (state === "fresh") {
          await Promise.all([
            writeGeneration(active, newGeneration),
            writeGeneration(previous, oldGeneration),
          ])
        } else if (state === "parked") {
          await Promise.all([
            writeGeneration(previous, oldGeneration),
            writeGeneration(rejected, newGeneration),
          ])
        } else {
          await writeGeneration(active, oldGeneration)
          if (state !== "clean") {
            await writeGeneration(rejected, newGeneration)
            if (state.startsWith("cleanup-")) {
              await rm(join(rejected, "runtime"))
            }
            if (state === "cleanup-manifest" || state === "cleanup-empty") {
              await rm(join(rejected, "daemon.mjs"))
            }
            if (state === "cleanup-empty") {
              await rm(join(rejected, "manifest"))
            }
          }
        }

        const result = run(
          RESTORE_PREVIOUS_ACTIVE_GENERATION,
          `tend-test-restore-${state}`,
          restoreArguments({ root, active, previous, rejected, uid }),
        )
        expect({ state, exitCode: result.exitCode }).toEqual({
          state,
          exitCode: 0,
        })
        await expectGeneration(active, oldGeneration)
        expect(await missing(previous)).toBe(true)
        expect(await missing(rejected)).toBe(true)
      } finally {
        await rm(root, { recursive: true, force: true })
      }
    }
  },
)

type SnapshotEntry = Readonly<{
  path: string
  kind: "directory" | "file" | "symlink"
  mode: number
  links: number
  body?: string
}>

const snapshot = async (root: string): Promise<readonly SnapshotEntry[]> => {
  const entries: SnapshotEntry[] = []
  const visit = async (directory: string): Promise<void> => {
    for (const name of (await readdir(directory)).sort()) {
      const path = join(directory, name)
      const standing = await lstat(path)
      if (standing.isSymbolicLink()) {
        entries.push({
          path: relative(root, path),
          kind: "symlink",
          mode: standing.mode,
          links: standing.nlink,
          body: await readlink(path),
        })
      } else if (standing.isDirectory()) {
        entries.push({
          path: relative(root, path),
          kind: "directory",
          mode: standing.mode,
          links: standing.nlink,
        })
        await visit(path)
      } else {
        entries.push({
          path: relative(root, path),
          kind: "file",
          mode: standing.mode,
          links: standing.nlink,
          body: (await readFile(path)).toString("hex"),
        })
      }
    }
  }
  await visit(root)
  return entries
}

test.skipIf(process.platform !== "linux")(
  "foreign or malformed rollback custody is refused without filesystem mutation",
  async () => {
    for (const variant of ["symlink", "manifest", "extra", "rejected"] as const) {
      const root = await mkdtemp(join(tmpdir(), `tend-active-refuse-${variant}-`))
      const uid = String(process.getuid?.() ?? 0)
      const active = join(root, "active")
      const previous = join(root, `active.previous-${"e".repeat(16)}`)
      const rejected = join(root, `active.incoming-${"f".repeat(16)}`)
      try {
        await chmod(root, 0o700)
        await writeGeneration(active, newGeneration)
        if (variant === "symlink") {
          const foreign = join(root, "foreign")
          await writeGeneration(foreign, oldGeneration)
          await symlink(foreign, previous)
        } else {
          await writeGeneration(previous, oldGeneration)
          if (variant === "manifest") {
            await writeFile(join(previous, "manifest"), "corrupt\n", {
              mode: 0o600,
            })
          } else if (variant === "extra") {
            await writeFile(join(previous, "foreign"), "foreign\n", {
              mode: 0o600,
            })
          } else {
            await writeGeneration(rejected, oldGeneration)
          }
        }
        const before = await snapshot(root)

        const result = run(
          RESTORE_PREVIOUS_ACTIVE_GENERATION,
          `tend-test-refuse-${variant}`,
          restoreArguments({ root, active, previous, rejected, uid }),
        )
        expect(result.exitCode).not.toBe(0)
        expect(await snapshot(root)).toEqual(before)
      } finally {
        await rm(root, { recursive: true, force: true })
      }
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "foreign or malformed cleanup residue is refused without filesystem mutation",
  async () => {
    for (const variant of [
      "foreign",
      "out-of-order",
      "symlink",
      "digest",
      "mode",
    ] as const) {
      const root = await mkdtemp(join(tmpdir(), `tend-cleanup-refuse-${variant}-`))
      const uid = String(process.getuid?.() ?? 0)
      const active = join(root, "active")
      const previous = join(root, `active.previous-${"1".repeat(16)}`)
      const rejected = join(root, `active.incoming-${"2".repeat(16)}`)
      try {
        await chmod(root, 0o700)
        await Promise.all([
          writeGeneration(active, oldGeneration),
          writeGeneration(rejected, newGeneration),
        ])
        if (variant === "foreign") {
          await rm(join(rejected, "runtime"))
          await writeFile(join(rejected, "foreign"), "foreign\n", {
            mode: 0o600,
          })
        } else if (variant === "out-of-order") {
          await rm(join(rejected, "daemon.mjs"))
        } else if (variant === "symlink") {
          await rm(join(rejected, "runtime"))
          await rm(join(rejected, "daemon.mjs"))
          await rm(join(rejected, "manifest"))
          await symlink(join(active, "manifest"), join(rejected, "manifest"))
        } else if (variant === "digest") {
          await rm(join(rejected, "runtime"))
          await writeFile(join(rejected, "daemon.mjs"), "daemon-bad\n", {
            mode: 0o600,
          })
        } else {
          await rm(join(rejected, "runtime"))
          await rm(join(rejected, "daemon.mjs"))
          await chmod(join(rejected, "manifest"), 0o640)
        }
        const before = await snapshot(root)

        const result = run(
          RESTORE_PREVIOUS_ACTIVE_GENERATION,
          `tend-test-refuse-cleanup-${variant}`,
          restoreArguments({ root, active, previous, rejected, uid }),
        )
        expect(result.exitCode).not.toBe(0)
        expect(await snapshot(root)).toEqual(before)
      } finally {
        await rm(root, { recursive: true, force: true })
      }
    }
  },
)

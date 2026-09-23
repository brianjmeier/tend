import { createHash } from "node:crypto"
import { expect, setDefaultTimeout, test } from "bun:test"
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

import { LINUX_DAEMON_BUNDLE_MAX_BYTES } from "./artifact-generation"
import {
  decodeActiveGenerationIdentity,
  MOVE_ACTIVE_TO_PREVIOUS,
  PREPARE_ACTIVE_GENERATION,
  PROMOTE_ACTIVE_GENERATION,
  PUBLISH_ACTIVE_MANIFEST,
  proveActiveGenerationIdentity,
  READ_ACTIVE_GENERATION_IDENTITY,
  RESTORE_PREVIOUS_ACTIVE_GENERATION,
  WRITE_ACTIVE_MANIFEST_TEMP,
} from "./provision-activation-filesystem"

/* The Linux cases here run the real provision shell scripts: each forks and
   execs a few hundred processes (stat, cmp, flock, sync; the post-seal case
   alone is ~600 execs) through a blocking spawnSync. Alone they take 1-2.5 s;
   beside the other four shards of `bun run test` on a 4-CPU machine the same
   work passed Bun's 5 s default. The budget is for that workload — nothing
   here waits on a clock — and a spawnSync that ran past it could not be
   interrupted anyway, so the default only turned slow into failed. */
setDefaultTimeout(20_000)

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

const activeIdentityWire = (value: Generation): string =>
  `active-generation-v1\nruntime ${value.runtimeDigest} ${value.runtimeBytes}\ndaemon ${value.bundleDigest} ${value.bundleBytes}\n`

test("active-generation identity decoding accepts only the exact bounded wire shape", () => {
  const exact = activeIdentityWire(oldGeneration)
  expect(
    decodeActiveGenerationIdentity({ exitCode: 0, stdout: exact }),
  ).toEqual({
    runtimeDigest: oldGeneration.runtimeDigest,
    runtimeBytes: oldGeneration.runtimeBytes,
    bundleDigest: oldGeneration.bundleDigest,
    bundleBytes: oldGeneration.bundleBytes,
  })
  for (const malformed of [
    "",
    `active-generation-v1\nruntime ${oldGeneration.runtimeDigest} 0\ndaemon ${oldGeneration.bundleDigest} ${oldGeneration.bundleBytes}\n`,
    `active-generation-v1\nruntime ${oldGeneration.runtimeDigest} ${268435457}\ndaemon ${oldGeneration.bundleDigest} ${oldGeneration.bundleBytes}\n`,
    `active-generation-v1\nruntime ${oldGeneration.runtimeDigest} ${oldGeneration.runtimeBytes}\ndaemon ${oldGeneration.bundleDigest} ${LINUX_DAEMON_BUNDLE_MAX_BYTES + 1}\n`,
    `active-generation-v1\nruntime ${oldGeneration.runtimeDigest} 0${oldGeneration.runtimeBytes}\ndaemon ${oldGeneration.bundleDigest} ${oldGeneration.bundleBytes}\n`,
    exact.slice(0, -1),
    exact.replace("\n", "\r\n"),
    `${exact}\0`,
    `active-generation-v1\nruntime ${oldGeneration.runtimeDigest} ${oldGeneration.runtimeBytes}\ndaemon ${oldGeneration.bundleDigest} ${oldGeneration.bundleBytes}\nextra\n`,
  ]) {
    expect(
      decodeActiveGenerationIdentity({ exitCode: 0, stdout: malformed }),
    ).toBeUndefined()
  }
  expect(
    decodeActiveGenerationIdentity({ exitCode: 1, stdout: exact }),
  ).toBeUndefined()
  expect(
    decodeActiveGenerationIdentity({
      exitCode: 0,
      stdout: `active-generation-v1\nruntime ${oldGeneration.runtimeDigest} 268435456\ndaemon ${oldGeneration.bundleDigest} ${LINUX_DAEMON_BUNDLE_MAX_BYTES}\n`,
    }),
  ).toEqual({
    runtimeDigest: oldGeneration.runtimeDigest,
    runtimeBytes: 268435456,
    bundleDigest: oldGeneration.bundleDigest,
    bundleBytes: LINUX_DAEMON_BUNDLE_MAX_BYTES,
  })
})

test("active-generation proof returns only the exact desired byte identity", async () => {
  const calls: Array<readonly string[]> = []
  const expected = {
    runtimeDigest: oldGeneration.runtimeDigest,
    runtimeBytes: oldGeneration.runtimeBytes,
    bundleDigest: oldGeneration.bundleDigest,
    bundleBytes: oldGeneration.bundleBytes,
  }

  await expect(
    proveActiveGenerationIdentity(
      {
        activeDirectory: "/srv/tend/active",
        ownerUid: "1000",
        expected,
      },
      async (argv) => {
        calls.push(argv)
        return {
          exitCode: 0,
          stdout: activeIdentityWire(oldGeneration),
          stderr: "",
        }
      },
    ),
  ).resolves.toEqual(expected)
  expect(calls).toEqual([
    [
      "/bin/sh",
      "-c",
      READ_ACTIVE_GENERATION_IDENTITY,
      "tend-active-generation-proof",
      "/srv/tend/active",
      "1000",
    ],
  ])
})

test.each([
  ["runtime digest", { runtimeDigest: newGeneration.runtimeDigest }],
  ["runtime bytes", { runtimeBytes: oldGeneration.runtimeBytes + 1 }],
  ["bundle digest", { bundleDigest: newGeneration.bundleDigest }],
  ["bundle bytes", { bundleBytes: oldGeneration.bundleBytes + 1 }],
] as const)("active-generation proof refuses mismatched %s", async (_label, change) => {
  const expected = {
    runtimeDigest: oldGeneration.runtimeDigest,
    runtimeBytes: oldGeneration.runtimeBytes,
    bundleDigest: oldGeneration.bundleDigest,
    bundleBytes: oldGeneration.bundleBytes,
  }
  await expect(
    proveActiveGenerationIdentity(
      {
        activeDirectory: "/srv/tend/active",
        ownerUid: "1000",
        expected,
      },
      async () => ({
        exitCode: 0,
        stdout: activeIdentityWire({ ...oldGeneration, ...change }),
        stderr: "",
      }),
    ),
  ).rejects.toThrow("active generation identity was refused")
})

test("active-generation proof fails closed and preserves cancellation identity", async () => {
  const input = {
    activeDirectory: "/srv/tend/active",
    ownerUid: "1000",
    expected: {
      runtimeDigest: oldGeneration.runtimeDigest,
      runtimeBytes: oldGeneration.runtimeBytes,
      bundleDigest: oldGeneration.bundleDigest,
      bundleBytes: oldGeneration.bundleBytes,
    },
  }
  await expect(
    proveActiveGenerationIdentity(input, async () => ({
      exitCode: 0,
      stdout: `${activeIdentityWire(oldGeneration)}extra\n`,
      stderr: "",
    })),
  ).rejects.toThrow("active generation identity was refused")

  const cancellation = new Error("cancelled")
  await expect(
    proveActiveGenerationIdentity(input, async () => {
      throw cancellation
    }),
  ).rejects.toBe(cancellation)
})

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

/** The same script run without holding the event loop: its exit and output. */
const runAsync = async (
  script: string,
  label: string,
  argv: readonly string[],
): Promise<{ exitCode: number; stdout: string; stderr: string }> => {
  const child = Bun.spawn(["/bin/sh", "-c", script, label, ...argv], { stdout: "pipe", stderr: "pipe" })
  const [exitCode, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
  return { exitCode, stdout, stderr }
}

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
    /* Each crash prefix is its own root and its own script run; they run
       side by side, so the file-system syncs the script makes overlap
       instead of queueing one prefix behind the next. */
    await Promise.all(([
      "fresh",
      "parked",
      "restored",
      "cleanup-runtime",
      "cleanup-manifest",
      "cleanup-empty",
      "clean",
    ] as const).map(async (state) => {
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

        const result = await runAsync(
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
    }))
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
  "active-generation identity is read-only and reports only verified exact bytes",
  async () => {
    for (const variant of ["valid", "digest", "extra", "symlink"] as const) {
      const root = await mkdtemp(join(tmpdir(), `tend-active-read-${variant}-`))
      const active = join(root, "active")
      const uid = String(process.getuid?.() ?? 0)
      try {
        await chmod(root, 0o700)
        await writeGeneration(active, oldGeneration)
        if (variant === "digest") {
          await writeFile(join(active, "runtime"), "corrupt\n", { mode: 0o700 })
        } else if (variant === "extra") {
          await writeFile(join(active, "foreign"), "foreign\n", { mode: 0o600 })
        } else if (variant === "symlink") {
          await rm(join(active, "manifest"))
          await symlink(join(active, "runtime"), join(active, "manifest"))
        }
        const before = await snapshot(root)

        const executed = run(
          READ_ACTIVE_GENERATION_IDENTITY,
          `tend-test-active-read-${variant}`,
          [active, uid],
        )

        if (variant === "valid") {
          expect({
            exitCode: executed.exitCode,
            stderr: executed.stderr?.toString(),
            decoded: decodeActiveGenerationIdentity(
              {
                exitCode: executed.exitCode,
                stdout: executed.stdout?.toString() ?? "",
              },
            ),
          }).toEqual({
            exitCode: 0,
            stderr: "",
            decoded: {
              runtimeDigest: oldGeneration.runtimeDigest,
              runtimeBytes: oldGeneration.runtimeBytes,
              bundleDigest: oldGeneration.bundleDigest,
              bundleBytes: oldGeneration.bundleBytes,
            },
          })
        } else {
          expect({
            variant,
            exitCode: executed.exitCode,
            stdout: executed.stdout?.toString(),
          }).toEqual({ variant, exitCode: 1, stdout: "" })
        }
        const extraArgument = run(
          READ_ACTIVE_GENERATION_IDENTITY,
          `tend-test-active-read-${variant}-extra`,
          [active, uid, "unexpected"],
        )
        expect({
          exitCode: extraArgument.exitCode,
          stdout: extraArgument.stdout?.toString(),
        }).toEqual({ exitCode: 1, stdout: "" })
        expect(await snapshot(root)).toEqual(before)
      } finally {
        await rm(root, { recursive: true, force: true })
      }
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "a partial failing active-generation inventory never emits an identity",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-active-read-find-"))
    const fakeBin = await mkdtemp(join(tmpdir(), "tend-active-read-bin-"))
    const active = join(root, "active")
    const shadowFind = join(fakeBin, "find")
    const uid = String(process.getuid?.() ?? 0)
    try {
      await chmod(root, 0o700)
      await writeGeneration(active, oldGeneration)
      await writeFile(shadowFind, "#!/bin/sh\nprintf xxx\nexit 41\n", {
        mode: 0o700,
      })
      const before = await snapshot(root)

      const executed = Bun.spawnSync(
        [
          "/bin/sh",
          "-c",
          READ_ACTIVE_GENERATION_IDENTITY,
          "tend-test-active-read-find",
          active,
          uid,
        ],
        {
          env: { PATH: `${fakeBin}:${process.env.PATH ?? ""}` },
          stdout: "pipe",
          stderr: "pipe",
        },
      )

      expect({
        exitCode: executed.exitCode,
        stdout: executed.stdout.toString(),
      }).toEqual({ exitCode: 41, stdout: "" })
      expect(await snapshot(root)).toEqual(before)
    } finally {
      await Promise.all([
        rm(root, { recursive: true, force: true }),
        rm(fakeBin, { recursive: true, force: true }),
      ])
    }
  },
)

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

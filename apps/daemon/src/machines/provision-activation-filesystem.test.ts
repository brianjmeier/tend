import { createHash } from "node:crypto"
import { expect, test } from "bun:test"
import {
  chmod,
  link,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  readlink,
  rename,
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

/* The Linux cases run the real provision shell scripts, and every process
   they fork is real time on a loaded machine. The production activation
   scripts run once, and their output is held to the topology the rollback
   cases stand by hand (`stand`), so each rollback case runs only the one
   restore it asserts. */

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

const manifestOf = (value: Generation): string =>
  `runtime ${value.runtimeDigest}\ndaemon ${value.bundleDigest}\n`

const writeGeneration = async (
  directory: string,
  value: Generation,
): Promise<void> => {
  await mkdir(directory, { mode: 0o700 })
  await Promise.all([
    writeFile(join(directory, "runtime"), value.runtime, { mode: 0o700 }),
    writeFile(join(directory, "daemon.mjs"), value.bundle, { mode: 0o600 }),
    writeFile(join(directory, "manifest"), manifestOf(value), { mode: 0o600 }),
  ])
}

const run = (
  script: string,
  label: string,
  argv: readonly string[],
): ReturnType<typeof Bun.spawnSync> =>
  Bun.spawnSync(["/bin/sh", "-c", script, label, ...argv])

const outcome = (result: ReturnType<typeof Bun.spawnSync>) => ({
  exitCode: result.exitCode,
  stdout: result.stdout?.toString(),
  stderr: result.stderr?.toString(),
})

const missing = (path: string): Promise<boolean> =>
  lstat(path).then(
    () => false,
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return true
      throw error
    },
  )

/** One private rollback root and the restore protocol's three names in it. */
type RollbackRoot = Readonly<{
  root: string
  active: string
  previous: string
  rejected: string
  uid: string
}>

const rollbackRoot = async (label: string): Promise<RollbackRoot> => {
  const root = await mkdtemp(join(tmpdir(), `tend-active-${label}-`))
  await chmod(root, 0o700)
  return {
    root,
    active: join(root, "active"),
    previous: join(root, `active.previous-${"c".repeat(16)}`),
    rejected: join(root, `active.incoming-${"d".repeat(16)}`),
    uid: String(process.getuid?.() ?? 0),
  }
}

/** The candidate's two uploaded artifacts, beside the generations. */
const candidateSources = (roots: RollbackRoot) => ({
  runtime: join(roots.root, "new-runtime"),
  bundle: join(roots.root, "new-daemon"),
})

const writeCandidateSources = async (roots: RollbackRoot): Promise<void> => {
  const sources = candidateSources(roots)
  await Promise.all([
    writeFile(sources.runtime, newGeneration.runtime, { mode: 0o700 }),
    writeFile(sources.bundle, newGeneration.bundle, { mode: 0o600 }),
  ])
}

/** The rejected candidate's files the restore's cleanup has unlinked, in
 *  its order, at each topology a restore stopped mid-cleanup leaves. */
const cleanupResidues = {
  "cleanup-runtime": ["runtime"],
  "cleanup-manifest": ["runtime", "daemon.mjs"],
  "cleanup-empty": ["runtime", "daemon.mjs", "manifest"],
} as const
type CleanupResidue = keyof typeof cleanupResidues

/**
 * Stands one crash-visible topology of the restore protocol by hand.
 * "fresh" is exactly what the production activation scripts leave (their
 * case compares the two whole): the candidate promoted over hard links to
 * its uploaded artifacts, the predecessor retained. Every later topology is
 * derived from it by the restore's own steps: its two renames (parked, then
 * restored), then its unlinks of the rejected candidate in its order — so a
 * residue carries exactly the inodes, modes and links the restore leaves
 * there. "clean" is the finished restore, and the fresh restore's case
 * compares it whole with what the real restore leaves.
 */
const stand = async (
  roots: RollbackRoot,
  topology: "fresh" | "clean" | CleanupResidue,
): Promise<void> => {
  const sources = candidateSources(roots)
  await Promise.all([
    writeGeneration(roots.previous, oldGeneration),
    writeCandidateSources(roots),
    mkdir(roots.active, { mode: 0o700 }),
  ])
  await Promise.all([
    link(sources.runtime, join(roots.active, "runtime")),
    link(sources.bundle, join(roots.active, "daemon.mjs")),
    writeFile(join(roots.active, "manifest"), manifestOf(newGeneration), { mode: 0o600 }),
  ])
  if (topology === "fresh") return
  await rename(roots.active, roots.rejected)
  await rename(roots.previous, roots.active)
  if (topology === "clean") {
    await rm(roots.rejected, { recursive: true })
    return
  }
  for (const name of cleanupResidues[topology]) await rm(join(roots.rejected, name))
}

const restoreArguments = (input: RollbackRoot): readonly string[] => [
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
    manifestOf(expected),
  )
}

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
  "the production activation scripts promote the candidate and retain the predecessor, exactly as the rollback cases stand them",
  async () => {
    const production = await rollbackRoot("production")
    const stood = await rollbackRoot("stood")
    const { active, previous, rejected: stage, uid } = production
    const sources = candidateSources(production)
    try {
      await Promise.all([
        writeGeneration(active, oldGeneration),
        writeCandidateSources(production),
      ])
      for (const [script, label, argv] of [
        [PREPARE_ACTIVE_GENERATION, "tend-test-prepare", [sources.runtime, sources.bundle, stage, uid]],
        [WRITE_ACTIVE_MANIFEST_TEMP, "tend-test-write-manifest", [stage, uid, newGeneration.runtimeDigest, newGeneration.bundleDigest]],
        [PUBLISH_ACTIVE_MANIFEST, "tend-test-publish-manifest", [stage, uid]],
        [MOVE_ACTIVE_TO_PREVIOUS, "tend-test-move-previous", [active, previous, uid]],
        [PROMOTE_ACTIVE_GENERATION, "tend-test-promote", [stage, active, uid, String(newGeneration.runtimeBytes), String(newGeneration.bundleBytes)]],
      ] as const) {
        expect({ label, exitCode: run(script, label, argv).exitCode }).toEqual({ label, exitCode: 0 })
      }
      await expectGeneration(active, newGeneration)
      await expectGeneration(previous, oldGeneration)
      expect(await missing(stage)).toBe(true)

      await stand(stood, "fresh")
      expect(await snapshot(stood.root)).toEqual(await snapshot(production.root))
    } finally {
      await Promise.all([
        rm(production.root, { recursive: true, force: true }),
        rm(stood.root, { recursive: true, force: true }),
      ])
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "restore from a fresh promotion returns the exact predecessor and removes the candidate",
  async () => {
    /* On its way the script stands every later crash-visible topology —
       parked, restored, then the rejected candidate unlinked one file at a
       time — and proves each before it moves on: `classify` must answer
       parked, then restored, and `rejected_cleanup_is_safe` holds after
       every unlink. A restore resumed from parked or restored is this
       run's suffix; one resumed from each cleanup residue is its own case
       below, since there `classify` itself must answer `cleaning`. */
    const roots = await rollbackRoot("fresh")
    const clean = await rollbackRoot("stood-clean")
    try {
      await stand(roots, "fresh")
      expect(outcome(run(
        RESTORE_PREVIOUS_ACTIVE_GENERATION,
        "tend-test-restore-fresh",
        restoreArguments(roots),
      ))).toEqual({ exitCode: 0, stdout: "restored-v1\n", stderr: "" })
      await expectGeneration(roots.active, oldGeneration)
      expect(await missing(roots.previous)).toBe(true)
      expect(await missing(roots.rejected)).toBe(true)

      /* What the real restore leaves is what `stand` derives by its steps. */
      await stand(clean, "clean")
      expect(await snapshot(clean.root)).toEqual(await snapshot(roots.root))
    } finally {
      await Promise.all([
        rm(roots.root, { recursive: true, force: true }),
        rm(clean.root, { recursive: true, force: true }),
      ])
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "a lost restore response adopts the restored topology and changes nothing",
  async () => {
    const roots = await rollbackRoot("clean")
    try {
      await stand(roots, "clean")
      const before = await snapshot(roots.root)
      expect(outcome(run(
        RESTORE_PREVIOUS_ACTIVE_GENERATION,
        "tend-test-adopt-restored",
        restoreArguments(roots),
      ))).toEqual({ exitCode: 0, stdout: "restored-v1\n", stderr: "" })
      expect(await snapshot(roots.root)).toEqual(before)
    } finally {
      await rm(roots.root, { recursive: true, force: true })
    }
  },
)

/* A restore resumed from each residue its cleanup can stop at: `classify`
   must answer `cleaning` for every one — the rejected candidate without its
   runtime, without its bundle too, and empty — and the restore finishes
   from there. */
test.skipIf(process.platform !== "linux").each(
  Object.keys(cleanupResidues) as CleanupResidue[],
)(
  "a restore stopped mid-cleanup at %s resumes from the rejected candidate's residue to one clean predecessor",
  async (residue) => {
    const roots = await rollbackRoot(residue)
    try {
      await stand(roots, residue)
      expect(outcome(run(
        RESTORE_PREVIOUS_ACTIVE_GENERATION,
        `tend-test-restore-${residue}`,
        restoreArguments(roots),
      ))).toEqual({ exitCode: 0, stdout: "restored-v1\n", stderr: "" })
      await expectGeneration(roots.active, oldGeneration)
      expect(await missing(roots.previous)).toBe(true)
      expect(await missing(roots.rejected)).toBe(true)
    } finally {
      await rm(roots.root, { recursive: true, force: true })
    }
  },
)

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

test.skipIf(process.platform !== "linux").each(["symlink", "manifest", "extra", "rejected"] as const)(
  "foreign or malformed rollback custody is refused without filesystem mutation: %s",
  async (variant) => {
    const roots = await rollbackRoot(`refuse-${variant}`)
    const { root, active, previous, rejected } = roots
    try {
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
        restoreArguments(roots),
      )
      expect(result.exitCode).not.toBe(0)
      expect(await snapshot(root)).toEqual(before)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  },
)

test.skipIf(process.platform !== "linux").each([
  "foreign",
  "out-of-order",
  "symlink",
  "digest",
  "mode",
] as const)(
  "foreign or malformed cleanup residue is refused without filesystem mutation: %s",
  async (variant) => {
    const roots = await rollbackRoot(`cleanup-refuse-${variant}`)
    const { root, active, rejected } = roots
    try {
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
        restoreArguments(roots),
      )
      expect(result.exitCode).not.toBe(0)
      expect(await snapshot(root)).toEqual(before)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  },
)

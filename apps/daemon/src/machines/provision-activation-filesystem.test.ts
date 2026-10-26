import { createHash, randomUUID } from "node:crypto"
import { appendFileSync, readFileSync, rmSync } from "node:fs"
import { expect, test } from "bun:test"
import {
  chmod,
  link,
  lstat,
  mkdir,
  readFile,
  readdir,
  readlink,
  rename,
  rm,
  symlink,
  truncate,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, relative } from "node:path"

import { LINUX_DAEMON_BUNDLE_MAX_BYTES, LINUX_PHONE_PROBE_BUNDLE_MAX_BYTES } from "./artifact-generation"
import { publishPersistentPhoneProbeArtifact } from "./persistent-service-candidate"
import { createRemoteUserServicePlan } from "./remote-user-service"
import {
  decodeActiveGenerationIdentity,
  CLEAN_ACTIVE_PREVIOUS,
  MOVE_ACTIVE_TO_PREVIOUS,
  PREPARE_ACTIVE_GENERATION,
  PROMOTE_ACTIVE_GENERATION,
  PUBLISH_ACTIVE_MANIFEST,
  proveActiveGenerationIdentity,
  READ_ACTIVE_GENERATION_IDENTITY,
  RESTORE_PREVIOUS_ACTIVE_GENERATION,
  WRITE_ACTIVE_MANIFEST_TEMP,
} from "./provision-activation-filesystem"
import { expectedUid, outcome } from "./test-support/provision-fence"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()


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
const shellImage = process.env.TEND_LINUX_SHELL_IMAGE
const hasShellFixture = process.platform === "linux" || shellImage !== undefined

const fixtureCommand = (
  root: string,
  argv: readonly string[],
  stdin?: string,
  userUid = expectedUid,
): ReturnType<typeof Bun.spawnSync> => {
  const options = { stdin: stdin === undefined ? undefined : new TextEncoder().encode(stdin) }
  if (process.platform === "linux") return Bun.spawnSync([...argv], options)
  const entrypoint = argv[0]
  if (shellImage === undefined || entrypoint === undefined) throw new Error("Linux shell fixture is unavailable")
  const cidFile = join(tmpdir(), `tend-shell-${randomUUID()}.cid`)
  try {
    const result = Bun.spawnSync([
      "docker", "run", "--rm", "--interactive", "--pull=never", "--network=none",
      "--read-only", "--memory=256m", "--cpus=1", "--cidfile", cidFile,
      "--user", `${userUid}:${process.getgid?.() ?? 0}`,
      "--mount", `type=bind,src=${root},dst=${root}`,
      "--entrypoint", entrypoint, shellImage, ...argv.slice(1),
    ], options)
    const receipts = process.env.TEND_LINUX_SHELL_RECEIPTS
    if (receipts !== undefined) {
      const containerId = readFileSync(cidFile, "utf8").trim()
      const absent = Bun.spawnSync(["docker", "inspect", containerId]).exitCode !== 0
      appendFileSync(receipts, `${JSON.stringify({ containerId, image: shellImage, label: argv[3], exitCode: result.exitCode, removed: absent })}\n`)
      expect(absent).toBe(true)
    }
    return result
  } finally {
    rmSync(cidFile, { force: true })
  }
}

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

test.skipIf(!hasShellFixture)(
  "official private phone-probe publication preserves the exact active runtime and daemon identity",
  async () => {
    const home = await temporary.create("tend-active-phone-publish-")
    const service = createRemoteUserServicePlan({ remoteUid: expectedUid, remoteHome: home, machineId: "brian@dev.internal" })
    const source = new TextEncoder().encode("export const probe = true;\n")
    try {
      await mkdir(service.daemon.root, { recursive: true, mode: 0o700 })
      await writeGeneration(service.daemon.active.directory, oldGeneration)
      await publishPersistentPhoneProbeArtifact({
        directory: service.daemon.active.directory, ownerUid: expectedUid,
        descriptor: { version: 1, runtimeArchive: { sha256: "a".repeat(64), bytes: 1 }, runtime: { sha256: oldGeneration.runtimeDigest, bytes: oldGeneration.runtimeBytes }, daemonBundle: { sha256: oldGeneration.bundleDigest, bytes: oldGeneration.bundleBytes }, phoneProbeBundle: { sha256: createHash("sha256").update(source).digest("hex"), bytes: source.byteLength } },
        phoneProbeBundle: source,
        token: () => "1".repeat(32),
        runRemote: async (argv, options) => {
          const result = fixtureCommand(home, argv, options?.stdin)
          return { exitCode: result.exitCode, stdout: result.stdout?.toString() ?? "", stderr: result.stderr?.toString() ?? "" }
        },
      })
      expect((await readdir(service.daemon.active.directory)).sort()).toEqual(["daemon.mjs", "manifest", "phone-probe.mjs", "runtime"])
      const before = await snapshot(home)
      const result = fixtureCommand(home, ["/bin/sh", "-c", READ_ACTIVE_GENERATION_IDENTITY, "tend-active-phone-published", service.daemon.active.directory, expectedUid])
      expect(outcome(result)).toEqual({ exitCode: 0, stdout: activeIdentityWire(oldGeneration), stderr: "" })
      expect(await snapshot(home)).toEqual(before)
    } finally { await rm(home, { recursive: true, force: true }) }
  },
)

const run = (
  script: string,
  label: string,
  argv: readonly string[],
): ReturnType<typeof Bun.spawnSync> => {
  const first = argv[0]
  if (first === undefined) throw new Error("Shell fixture root is missing")
  const root = script === RESTORE_PREVIOUS_ACTIVE_GENERATION ? first : dirname(first)
  return fixtureCommand(root, ["/bin/sh", "-c", script, label, ...argv])
}

const missing = (path: string): Promise<boolean> =>
  lstat(path).then(
    () => false,
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return true
      throw error
    },
  )

type RollbackRoot = Readonly<{
  root: string
  active: string
  previous: string
  rejected: string
  uid: string
}>

const rollbackRoot = async (label: string): Promise<RollbackRoot> => {
  const root = await temporary.create(`tend-active-${label}-`)
  await chmod(root, 0o700)
  return {
    root,
    active: join(root, "active"),
    previous: join(root, `active.previous-${"c".repeat(16)}`),
    rejected: join(root, `active.incoming-${"d".repeat(16)}`),
    uid: expectedUid,
  }
}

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

const cleanupResidues = {
  "cleanup-runtime": ["runtime"],
  "cleanup-manifest": ["runtime", "daemon.mjs"],
  "cleanup-empty": ["runtime", "daemon.mjs", "manifest"],
} as const
type CleanupResidue = keyof typeof cleanupResidues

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

const writePhoneProbe = (directory: string, label = "fixture"): Promise<void> =>
  writeFile(join(directory, "phone-probe.mjs"), `export const fixture = '${label}';\n`, { mode: 0o600 })

test.skipIf(!hasShellFixture).each([
  "unknown-extra", "mode", "symlink", "directory", "hardlink", "empty", "oversize",
] as const)("unsafe auxiliary %s refuses identity and every generation transition without mutation", async (variant) => {
  const roots = await rollbackRoot(`phone-refuse-${variant}`)
  const probe = join(roots.active, "phone-probe.mjs")
  try {
    await writeGeneration(roots.active, newGeneration)
    await writeGeneration(roots.previous, oldGeneration)
    await writePhoneProbe(roots.active)
    await writePhoneProbe(roots.previous)
    if (variant === "unknown-extra") await writeFile(join(roots.active, "foreign"), "foreign\n", { mode: 0o600 })
    if (variant === "mode") await chmod(probe, 0o644)
    if (variant === "symlink") {
      await rm(probe)
      await symlink(join(roots.active, "daemon.mjs"), probe)
    }
    if (variant === "directory") {
      await rm(probe)
      await mkdir(probe, { mode: 0o700 })
    }
    if (variant === "hardlink") await link(probe, join(roots.root, "phone-probe-link"))
    if (variant === "empty") await truncate(probe, 0)
    if (variant === "oversize") await truncate(probe, LINUX_PHONE_PROBE_BUNDLE_MAX_BYTES + 1)
    const before = await snapshot(roots.root)
    for (const [script, args] of [
      [READ_ACTIVE_GENERATION_IDENTITY, [roots.active, roots.uid]],
      [MOVE_ACTIVE_TO_PREVIOUS, [roots.active, join(roots.root, "retired"), roots.uid]],
      [PROMOTE_ACTIVE_GENERATION, [roots.active, join(roots.root, "promoted"), roots.uid, String(newGeneration.runtimeBytes), String(newGeneration.bundleBytes)]],
      [CLEAN_ACTIVE_PREVIOUS, [roots.active, roots.uid]],
      [RESTORE_PREVIOUS_ACTIVE_GENERATION, restoreArguments(roots)],
    ] as const) {
      const result = run(script, `tend-phone-refuse-${variant}`, args)
      expect(result.exitCode).not.toBe(0)
      expect(result.stdout?.toString()).toBe("")
      expect(await snapshot(roots.root)).toEqual(before)
    }
  } finally {
    await rm(roots.root, { recursive: true, force: true })
  }
}, 30_000)

test.skipIf(!hasShellFixture || (process.platform === "linux" && process.getuid?.() !== 0))(
  "an auxiliary file owned by another UID is refused without mutation",
  async () => {
    const roots = await rollbackRoot("phone-owner")
    const probe = join(roots.active, "phone-probe.mjs")
    try {
      await writeGeneration(roots.active, oldGeneration)
      await writePhoneProbe(roots.active)
      const foreignUid = expectedUid === "0" ? "1" : "0"
      const before = await snapshot(roots.root)
      const result = fixtureCommand(roots.root, ["/bin/sh", "-c", `
set -eu
fixture=/dev/shm/tend-phone-owner-${randomUUID()}
trap 'rm -rf -- "$fixture"' EXIT
mkdir -m 700 "$fixture"
cp -a -- "$1/active" "$fixture/active"
chown -R -- "$2" "$fixture"
chown -- "$3" "$fixture/active/phone-probe.mjs"
[ "$(stat -c %u "$fixture")" = "$2" ]
[ "$(stat -c %u "$fixture/active/runtime")" = "$2" ]
[ "$(stat -c %u "$fixture/active/phone-probe.mjs")" = "$3" ]
set -- "$fixture/active" "$2"
${READ_ACTIVE_GENERATION_IDENTITY}`, "tend-phone-owner", roots.root, roots.uid, foreignUid], undefined, "0")
      expect(outcome(result)).toEqual({ exitCode: 1, stdout: "", stderr: "" })
      expect((await lstat(probe)).uid).toBe(Number(expectedUid))
      expect(await snapshot(roots.root)).toEqual(before)
    } finally {
      await rm(roots.root, { recursive: true, force: true })
    }
  },
)

test.skipIf(!hasShellFixture)("replacing the auxiliary inode during identity hashing refuses the read", async () => {
  const roots = await rollbackRoot("phone-replace")
  const probe = join(roots.active, "phone-probe.mjs")
  try {
    await writeGeneration(roots.active, oldGeneration)
    await writePhoneProbe(roots.active)
    const inode = (await lstat(probe)).ino
    const result = run(`
sha256sum() {
  if [ ! -e "$root/original-probe" ]; then
    mv -- "$active/phone-probe.mjs" "$root/original-probe"
    cp -- "$root/original-probe" "$active/phone-probe.mjs"
    chmod 600 "$active/phone-probe.mjs"
  fi
  command sha256sum "$@"
}
${READ_ACTIVE_GENERATION_IDENTITY}`, "tend-phone-inode-replace", [roots.active, roots.uid])
    expect(outcome(result)).toEqual({ exitCode: 1, stdout: "", stderr: "" })
    expect((await lstat(probe)).ino).not.toBe(inode)
    expect(await readFile(probe)).toEqual(await readFile(join(roots.root, "original-probe")))
  } finally {
    await rm(roots.root, { recursive: true, force: true })
  }
})

test.skipIf(!hasShellFixture)("qualified auxiliary files survive promotion and rollback, and retired cleanup removes only the retired copy", async () => {
  const roots = await rollbackRoot("phone-lifecycle")
  try {
    await writeGeneration(roots.active, oldGeneration)
    await writePhoneProbe(roots.active, "old")
    await writeGeneration(roots.rejected, newGeneration)
    await writePhoneProbe(roots.rejected, "new")
    expect(run(MOVE_ACTIVE_TO_PREVIOUS, "tend-phone-move", [roots.active, roots.previous, roots.uid]).exitCode).toBe(0)
    expect(run(PROMOTE_ACTIVE_GENERATION, "tend-phone-promote", [roots.rejected, roots.active, roots.uid, String(newGeneration.runtimeBytes), String(newGeneration.bundleBytes)]).exitCode).toBe(0)
    expect(outcome(run(RESTORE_PREVIOUS_ACTIVE_GENERATION, "tend-phone-restore", restoreArguments(roots))))
      .toEqual({ exitCode: 0, stdout: "restored-v1\n", stderr: "" })
    expect(await readFile(join(roots.active, "phone-probe.mjs"), "utf8")).toBe("export const fixture = 'old';\n")
    expect(await missing(roots.previous)).toBe(true)
    expect(await missing(roots.rejected)).toBe(true)
    const before = await snapshot(roots.root)
    expect(run(RESTORE_PREVIOUS_ACTIVE_GENERATION, "tend-phone-restore-again", restoreArguments(roots)).exitCode).toBe(0)
    expect(await snapshot(roots.root)).toEqual(before)
    await writeGeneration(roots.previous, newGeneration)
    await writePhoneProbe(roots.previous, "retired")
    expect(run(CLEAN_ACTIVE_PREVIOUS, "tend-phone-clean", [roots.previous, roots.uid]).exitCode).toBe(0)
    expect(await snapshot(roots.root)).toEqual(before)
  } finally {
    await rm(roots.root, { recursive: true, force: true })
  }
}, 30_000)

test.skipIf(!hasShellFixture).each(["runtime", "daemon.mjs", "manifest"] as const)(
  "rollback resumes a qualified auxiliary after cleanup has removed %s",
  async (lastRemoved) => {
    const roots = await rollbackRoot(`phone-residue-${lastRemoved}`)
    try {
      await writeGeneration(roots.active, oldGeneration)
      await writePhoneProbe(roots.active, "old")
      await writeGeneration(roots.rejected, newGeneration)
      await writePhoneProbe(roots.rejected, "candidate")
      for (const name of ["runtime", "daemon.mjs", "manifest"]) {
        await rm(join(roots.rejected, name))
        if (name === lastRemoved) break
      }
      expect(outcome(run(RESTORE_PREVIOUS_ACTIVE_GENERATION, "tend-phone-cleanup-resume", restoreArguments(roots))))
        .toEqual({ exitCode: 0, stdout: "restored-v1\n", stderr: "" })
      expect(await missing(roots.rejected)).toBe(true)
      expect(await readFile(join(roots.active, "phone-probe.mjs"), "utf8")).toBe("export const fixture = 'old';\n")
    } finally {
      await rm(roots.root, { recursive: true, force: true })
    }
  },
)

test.skipIf(!hasShellFixture)(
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

test.skipIf(!hasShellFixture)(
  "restore from a fresh promotion returns the exact predecessor and removes the candidate",
  async () => {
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

test.skipIf(!hasShellFixture)(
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

test.skipIf(!hasShellFixture).each(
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

test.skipIf(!hasShellFixture)(
  "active-generation identity is read-only and reports only verified exact bytes",
  async () => {
    for (const variant of ["valid", "probe", "digest", "extra", "symlink"] as const) {
      const root = await temporary.create(`tend-active-read-${variant}-`)
      const active = join(root, "active")
      try {
        await chmod(root, 0o700)
        await writeGeneration(active, oldGeneration)
        if (variant === "probe") {
          await writeFile(join(active, "phone-probe.mjs"), "// private probe\n", { mode: 0o600 })
        } else if (variant === "digest") {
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
          [active, expectedUid],
        )

        if (variant === "valid" || variant === "probe") {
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
          [active, expectedUid, "unexpected"],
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

test.skipIf(!hasShellFixture)(
  "a partial failing active-generation inventory never emits an identity",
  async () => {
    const root = await temporary.create("tend-active-read-find-")
    const fakeBin = join(root, "bin")
    const active = join(root, "active")
    const shadowFind = join(fakeBin, "find")
    try {
      await chmod(root, 0o700)
      await mkdir(fakeBin, { mode: 0o700 })
      await writeGeneration(active, oldGeneration)
      await writeFile(shadowFind, "#!/bin/sh\nprintf xxx\nexit 41\n", {
        mode: 0o700,
      })
      const before = await snapshot(root)

      const executed = fixtureCommand(
        root,
        [
          "/bin/sh",
          "-c",
          `PATH="$3:$PATH"\nexport PATH\nset -- "$1" "$2"\n${READ_ACTIVE_GENERATION_IDENTITY}`,
          "tend-test-active-read-find",
          active,
          expectedUid,
          fakeBin,
        ],
      )

      expect({
        exitCode: executed.exitCode,
        stdout: executed.stdout?.toString(),
      }).toEqual({ exitCode: 41, stdout: "" })
      expect(await snapshot(root)).toEqual(before)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  },
)

test.skipIf(!hasShellFixture).each(["symlink", "manifest", "extra", "rejected"] as const)(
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

test.skipIf(!hasShellFixture).each([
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

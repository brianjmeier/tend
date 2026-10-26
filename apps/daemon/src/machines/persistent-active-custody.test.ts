import { describe, expect, test } from "bun:test"
import { createHash, randomUUID } from "node:crypto"
import { appendFileSync, readFileSync, rmSync } from "node:fs"
import { mkdir, readFile, readdir, chmod, lstat, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  decodePersistentActiveCustody,
  decodePreviousBuild,
  observePersistentActiveCustody,
  persistentStartIntentLine,
  CLEAR_PERSISTENT_CANDIDATE_START,
  CLEAR_ORPHAN_PREVIOUS_BUILDS,
  CLEAR_PREVIOUS_BUILD,
  MARK_PERSISTENT_CANDIDATE_START,
  READ_PREVIOUS_BUILD,
  WRITE_PREVIOUS_BUILD,
} from "./persistent-active-custody"
import { deriveArtifactGeneration } from "./artifact-generation"
import { createRemoteDaemonPlan } from "./remote-daemon-plan"
import { expectedUid } from "./test-support/provision-fence"
import { CLEAN_ACTIVE_PREVIOUS } from "./provision-activation-filesystem"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const shellImage = process.env.TEND_LINUX_SHELL_IMAGE
const hasShellFixture = process.platform === "linux" || shellImage !== undefined

const fixtureCommand = (root: string, argv: readonly string[]): ReturnType<typeof Bun.spawnSync> => {
  if (process.platform === "linux") return Bun.spawnSync([...argv])
  const entrypoint = argv[0]
  if (shellImage === undefined || entrypoint === undefined) throw new Error("Linux shell fixture is unavailable")
  const cidFile = join(tmpdir(), `tend-custody-${randomUUID()}.cid`)
  try {
    const result = Bun.spawnSync([
      "docker", "run", "--rm", "--pull=never", "--network=none", "--read-only",
      "--memory=256m", "--cpus=1", "--cidfile", cidFile,
      "--user", `${expectedUid}:${process.getgid?.() ?? 0}`,
      "--mount", `type=bind,src=${root},dst=${root}`,
      "--entrypoint", entrypoint, shellImage, ...argv.slice(1),
    ])
    const receipts = process.env.TEND_LINUX_SHELL_RECEIPTS
    if (receipts !== undefined) {
      const containerId = readFileSync(cidFile, "utf8").trim()
      const removed = Bun.spawnSync(["docker", "inspect", containerId]).exitCode !== 0
      appendFileSync(receipts, `${JSON.stringify({ containerId, image: shellImage, label: argv[3], exitCode: result.exitCode, removed })}\n`)
      expect(removed).toBe(true)
    }
    return result
  } finally {
    rmSync(cidFile, { force: true })
  }
}

const root = "/home/brian/.local/share/dev.michiadas.tend"
const active = {
  runtimeDigest: "a".repeat(64),
  runtimeBytes: 123,
  bundleDigest: "b".repeat(64),
  bundleBytes: 456,
}
const previous = {
  runtimeDigest: "c".repeat(64),
  runtimeBytes: 789,
  bundleDigest: "d".repeat(64),
  bundleBytes: 987,
}
const intent = persistentStartIntentLine({
  buildId: "0.1.8",
  generation: deriveArtifactGeneration(active.runtimeDigest, active.bundleDigest),
  candidateIdentity: active,
  previous: {
    path: `${root}/active.previous-0123456789abcdef`,
    identity: previous,
  },
  unit: { kind: "unchanged" },
})
const unitMove = { kind: "moving", fromDigest: "1".repeat(64), toDigest: "2".repeat(64) } as const
const movingIntent = persistentStartIntentLine({
  buildId: "0.0.1-alpha.60+0123456789ab",
  generation: deriveArtifactGeneration(active.runtimeDigest, active.bundleDigest),
  candidateIdentity: { ...active, runtimeBytes: 268_435_456 },
  previous: {
    path: `${root}/active.previous-0123456789abcdef`,
    identity: { ...previous, runtimeBytes: 268_435_456 },
  },
  unit: unitMove,
})
const wire = (withPrevious: boolean, startIntent = false): string =>
  `persistent-active-custody-v1\n` +
  `active-runtime ${active.runtimeDigest} ${active.runtimeBytes}\n` +
  `active-daemon ${active.bundleDigest} ${active.bundleBytes}\n` +
  `start-intent ${startIntent ? intent : "none"}\n` +
  (withPrevious
    ? `previous active.previous-0123456789abcdef\n` +
      `previous-runtime ${previous.runtimeDigest} ${previous.runtimeBytes}\n` +
      `previous-daemon ${previous.bundleDigest} ${previous.bundleBytes}\n`
    : `previous none\n`)

describe("persistent active custody", () => {
  test.skipIf(!hasShellFixture)("real custody and start receipts retain the official auxiliary without granting it runtime identity", async () => {
    const home = await temporary.create("tend-custody-phone-")
    const plan = createRemoteDaemonPlan({ remoteUid: expectedUid, remoteHome: home, machineId: "brian@dev.internal" })
    const predecessorPath = join(plan.root, "active.previous-0123456789abcdef")
    const writeGeneration = async (directory: string, label: string) => {
      const runtime = `runtime-${label}\n`
      const daemon = `daemon-${label}\n`
      const identity = {
        runtimeDigest: createHash("sha256").update(runtime).digest("hex"), runtimeBytes: Buffer.byteLength(runtime),
        bundleDigest: createHash("sha256").update(daemon).digest("hex"), bundleBytes: Buffer.byteLength(daemon),
      }
      await mkdir(directory, { mode: 0o700 })
      await writeFile(join(directory, "runtime"), runtime, { mode: 0o700 })
      await writeFile(join(directory, "daemon.mjs"), daemon, { mode: 0o600 })
      await writeFile(join(directory, "manifest"), `runtime ${identity.runtimeDigest}\ndaemon ${identity.bundleDigest}\n`, { mode: 0o600 })
      await writeFile(join(directory, "phone-probe.mjs"), "not authorized executable code\n", { mode: 0o600 })
      return identity
    }
    const runRemote = async (argv: readonly string[]) => {
      const result = fixtureCommand(home, argv)
      return { exitCode: result.exitCode, stdout: result.stdout?.toString() ?? "", stderr: result.stderr?.toString() ?? "" }
    }
    try {
      await mkdir(plan.root, { recursive: true, mode: 0o700 })
      const candidateIdentity = await writeGeneration(plan.active.directory, "candidate")
      const previousIdentity = await writeGeneration(predecessorPath, "previous")
      const start = {
        buildId: "0.0.1-alpha.72",
        generation: deriveArtifactGeneration(candidateIdentity.runtimeDigest, candidateIdentity.bundleDigest),
        candidateIdentity,
        previous: { path: predecessorPath, identity: previousIdentity },
        unit: { kind: "unchanged" } as const,
      }
      const line = persistentStartIntentLine(start)
      const expected = { activeIdentity: candidateIdentity, previous: start.previous }
      await expect(observePersistentActiveCustody(plan, expectedUid, runRemote)).resolves.toEqual(expected)
      const marked = await runRemote(["/bin/sh", "-c", MARK_PERSISTENT_CANDIDATE_START, "tend-phone-mark-start", plan.root, expectedUid, predecessorPath, line])
      expect(marked).toEqual({ exitCode: 0, stdout: "start-intent-v1\n", stderr: "" })
      await expect(observePersistentActiveCustody(plan, expectedUid, runRemote)).resolves.toEqual({ ...expected, startIntent: { ...start, line } })
      const probe = join(plan.active.directory, "phone-probe.mjs")
      await expect(observePersistentActiveCustody(plan, expectedUid, async (argv) => {
        const script = argv[2]
        if (script === undefined) throw new Error("Custody command is missing")
        return runRemote([...argv.slice(0, 2), `chmod 644 "$1/active/phone-probe.mjs"\n${script}`, ...argv.slice(3)])
      })).rejects.toThrow("custody was refused")
      expect(await readFile(join(plan.root, "active.start-intent"), "utf8")).toBe(`${line}\n`)
      expect((await runRemote(["/bin/chmod", "600", probe])).exitCode).toBe(0)
      expect((await runRemote(["/bin/sh", "-c", CLEAN_ACTIVE_PREVIOUS, "tend-phone-custody-retire", predecessorPath, expectedUid])).exitCode).toBe(0)
      expect(await runRemote(["/bin/sh", "-c", CLEAR_PERSISTENT_CANDIDATE_START, "tend-phone-clear-start", plan.root, expectedUid, line]))
        .toEqual({ exitCode: 0, stdout: "start-intent-cleared-v1\n", stderr: "" })
      await expect(observePersistentActiveCustody(plan, expectedUid, runRemote)).resolves.toEqual({ activeIdentity: candidateIdentity })
      expect((await readdir(plan.active.directory)).sort()).toEqual(["daemon.mjs", "manifest", "phone-probe.mjs", "runtime"])
      expect(await readFile(probe, "utf8")).toBe("not authorized executable code\n")
    } finally {
      await rm(home, { recursive: true, force: true })
    }
  }, 30_000)

  test("decodes a recorded predecessor build, an absent one, and a malformed answer", () => {
    expect(decodePreviousBuild("previous-build 0.1.7\n")).toEqual({ kind: "recorded", buildId: "0.1.7" })
    expect(decodePreviousBuild("previous-build none\n")).toEqual({ kind: "unrecorded" })
    expect(decodePreviousBuild("")).toBeUndefined()
    expect(decodePreviousBuild("previous-build 0.1.7")).toBeUndefined()
    expect(decodePreviousBuild("previous-build \n")).toBeUndefined()
    expect(decodePreviousBuild("previous-build 0.1.7\n0.1.8\n")).toBeUndefined()
  })

  test.skipIf(!hasShellFixture)("a predecessor's build is written once, privately, beside it and read back", async () => {
    const suffix = "0123456789abcdef"
    const created: string[] = []
    const makeRoot = async (): Promise<string> => {
      const directory = await temporary.create("tend-previous-build-")
      await chmod(directory, 0o700)
      created.push(directory)
      return directory
    }
    const previousOf = (directory: string): string => join(directory, `active.previous-${suffix}`)
    const fileOf = (directory: string): string => join(directory, `previous-build-${suffix}`)
    const run = (
      directory: string,
      script: string,
      label: string,
      previous: string,
      ...rest: readonly string[]
    ) => fixtureCommand(directory, ["/bin/sh", "-c", script, label, directory, expectedUid, previous, ...rest])

    try {
      const written = await makeRoot()
      expect(
        run(written, WRITE_PREVIOUS_BUILD, "tend-previous-build-write", previousOf(written), "0.1.7").exitCode,
      ).toBe(0)
      const recorded = await lstat(fileOf(written))
      expect({ mode: recorded.mode & 0o777, links: recorded.nlink }).toEqual({ mode: 0o600, links: 1 })
      expect(await readFile(fileOf(written), "utf8")).toBe("0.1.7\n")

      expect(
        run(written, WRITE_PREVIOUS_BUILD, "tend-previous-build-write", previousOf(written), "0.1.8").exitCode,
      ).not.toBe(0)

      const read = run(written, READ_PREVIOUS_BUILD, "tend-previous-build-read", previousOf(written))
      expect({ exitCode: read.exitCode, stdout: read.stdout?.toString() ?? "" }).toEqual({
        exitCode: 0,
        stdout: "previous-build 0.1.7\n",
      })

      const cleared = run(written, CLEAR_PREVIOUS_BUILD, "tend-previous-build-clear", previousOf(written))
      expect({ exitCode: cleared.exitCode, stdout: cleared.stdout?.toString() ?? "" }).toEqual({
        exitCode: 0,
        stdout: "previous-build-cleared-v1\n",
      })
      expect(await lstat(fileOf(written)).then(() => true, () => false)).toBe(false)

      const empty = await makeRoot()
      const none = run(empty, READ_PREVIOUS_BUILD, "tend-previous-build-read", previousOf(empty))
      expect({ exitCode: none.exitCode, stdout: none.stdout?.toString() ?? "" }).toEqual({
        exitCode: 0,
        stdout: "previous-build none\n",
      })

      const badId = await makeRoot()
      expect(
        run(badId, WRITE_PREVIOUS_BUILD, "tend-previous-build-write", previousOf(badId), "no spaces allowed").exitCode,
      ).not.toBe(0)

      const sabotages: ReadonlyArray<readonly [string, (target: string) => Promise<void>]> = [
        ["symlink", async (target) => { await symlink(previousOf(badId), target) }],
        ["open", async (target) => { await writeFile(target, "0.1.7\n", { mode: 0o644 }) }],
        ["two-line", async (target) => { await writeFile(target, "0.1.7\n0.1.8\n", { mode: 0o600 }) }],
        ["bad-id", async (target) => { await writeFile(target, "no spaces allowed\n", { mode: 0o600 }) }],
      ]
      for (const [label, sabotage] of sabotages) {
        const directory = await makeRoot()
        await sabotage(fileOf(directory))
        const refused = run(directory, READ_PREVIOUS_BUILD, "tend-previous-build-read", previousOf(directory))
        expect({ label, refused: refused.exitCode !== 0 }).toEqual({ label, refused: true })
      }
    } finally {
      await Promise.all(created.map((directory) => rm(directory, { recursive: true, force: true })))
    }
  }, 30_000)

  test.skipIf(!hasShellFixture)("orphaned predecessor records are removed and live ones kept", async () => {
    const held = "a".repeat(16)
    const orphan = "b".repeat(16)
    const created: string[] = []
    const makeRoot = async (): Promise<string> => {
      const directory = await temporary.create("tend-previous-orphans-")
      await chmod(directory, 0o700)
      created.push(directory)
      return directory
    }
    const clearOrphans = (directory: string) =>
      fixtureCommand(directory, [
        "/bin/sh",
        "-c",
        CLEAR_ORPHAN_PREVIOUS_BUILDS,
        "tend-previous-build-orphans",
        directory,
        expectedUid,
      ])
    const names = async (directory: string): Promise<readonly string[]> =>
      (await readdir(directory)).sort()

    try {
      const live = await makeRoot()
      await mkdir(join(live, `active.previous-${held}`), { mode: 0o700 })
      await Promise.all([
        writeFile(join(live, `previous-build-${held}`), "0.1.6\n", { mode: 0o600 }),
        writeFile(join(live, `previous-build-${orphan}`), "0.1.7\n", { mode: 0o600 }),
        writeFile(join(live, "unrelated"), "keep\n", { mode: 0o600 }),
      ])
      const cleared = clearOrphans(live)
      expect({ exitCode: cleared.exitCode, stdout: cleared.stdout?.toString() ?? "" }).toEqual({
        exitCode: 0,
        stdout: "previous-build-orphans-cleared-v1\n",
      })
      expect(await names(live)).toEqual([`active.previous-${held}`, `previous-build-${held}`, "unrelated"])

      const malformed = await makeRoot()
      await Promise.all([
        writeFile(join(malformed, `previous-build-${orphan}`), "0.1.7\n", { mode: 0o600 }),
        writeFile(join(malformed, "previous-build-xyz"), "0.1.7\n", { mode: 0o600 }),
      ])
      expect(clearOrphans(malformed).exitCode).not.toBe(0)
      expect(await names(malformed)).toEqual([`previous-build-${orphan}`, "previous-build-xyz"])

      const open = await makeRoot()
      await Promise.all([
        writeFile(join(open, `previous-build-${orphan}`), "0.1.7\n", { mode: 0o600 }),
        writeFile(join(open, `previous-build-${held}`), "0.1.6\n", { mode: 0o644 }),
      ])
      expect(clearOrphans(open).exitCode).not.toBe(0)
      expect(await names(open)).toEqual([`previous-build-${held}`, `previous-build-${orphan}`])
    } finally {
      await Promise.all(created.map((directory) => rm(directory, { recursive: true, force: true })))
    }
  }, 30_000)

  test("decodes clean and sole-predecessor recovery states", () => {
    expect(decodePersistentActiveCustody(root, { exitCode: 0, stdout: wire(false) })).toEqual({
      activeIdentity: active,
    })
    expect(decodePersistentActiveCustody(root, { exitCode: 0, stdout: wire(true) })).toEqual({
      activeIdentity: active,
      previous: {
        path: `${root}/active.previous-0123456789abcdef`,
        identity: previous,
      },
    })
  })

  test("decodes a durable candidate start intent with predecessor custody", () => {
    expect(decodePersistentActiveCustody(root, { exitCode: 0, stdout: wire(true, true) })).toMatchObject({
      activeIdentity: active,
      startIntent: expect.objectContaining({
        buildId: "0.1.8",
        candidateIdentity: active,
        previous: { path: `${root}/active.previous-0123456789abcdef`, identity: previous },
      }),
      previous: { identity: previous },
    })
    expect(decodePersistentActiveCustody(root, { exitCode: 0, stdout: wire(false, true) })).toEqual({
      activeIdentity: active,
      startIntent: expect.objectContaining({ line: intent }),
    })
  })

  test("a v1 intent moved no unit; a v2 intent names the unit it moves from and to", () => {
    expect(intent.startsWith("v1 ")).toBe(true)
    expect(decodePersistentActiveCustody(root, { exitCode: 0, stdout: wire(false, true) })?.startIntent?.unit)
      .toEqual({ kind: "unchanged" })
    expect(movingIntent.startsWith("v2 ")).toBe(true)
    expect(movingIntent.endsWith(` ${"1".repeat(64)} ${"2".repeat(64)}`)).toBe(true)
    const moving = wire(false, true)
      .replace(intent, movingIntent)
      .replace(`active-runtime ${active.runtimeDigest} ${active.runtimeBytes}`, `active-runtime ${active.runtimeDigest} 268435456`)
    expect(decodePersistentActiveCustody(root, { exitCode: 0, stdout: moving })?.startIntent).toMatchObject({
      buildId: "0.0.1-alpha.60+0123456789ab",
      unit: unitMove,
      line: movingIntent,
    })
  })

  test("the longest v2 intent fits the intent file's bound", () => {
    const longest = persistentStartIntentLine({
      buildId: "a".repeat(64),
      generation: deriveArtifactGeneration(active.runtimeDigest, active.bundleDigest),
      candidateIdentity: { ...active, runtimeBytes: 268_435_456, bundleBytes: 9_999_999 },
      previous: {
        path: `${root}/active.previous-0123456789abcdef`,
        identity: { ...previous, runtimeBytes: 268_435_456, bundleBytes: 9_999_999 },
      },
      unit: unitMove,
    })
    expect(Buffer.byteLength(`${longest}\n`)).toBeLessThanOrEqual(1024)
  })

  test.each([
    ["failed command", { exitCode: 1, stdout: wire(false) }],
    ["multiple predecessors", { exitCode: 0, stdout: `${wire(true)}previous active.previous-fedcba9876543210\n` }],
    ["path injection", { exitCode: 0, stdout: wire(true).replace("0123456789abcdef", "../../foreign") }],
    ["start intent source mismatch", { exitCode: 0, stdout: wire(true, true).replace(previous.runtimeDigest, "e".repeat(64)) }],
    ["start intent candidate mismatch", { exitCode: 0, stdout: wire(true, true).replace(active.bundleDigest, "f".repeat(64)) }],
    ["a v1 intent carrying unit digests", { exitCode: 0, stdout: wire(true, true).replace(intent, `${intent} ${"1".repeat(64)} ${"2".repeat(64)}`) }],
    ["a v2 intent without unit digests", { exitCode: 0, stdout: wire(true, true).replace(intent, intent.replace(/^v1 /, "v2 ")) }],
    ["a v2 intent that moves a unit onto itself", { exitCode: 0, stdout: wire(true, true).replace(intent, `${intent.replace(/^v1 /, "v2 ")} ${"1".repeat(64)} ${"1".repeat(64)}`) }],
  ] as const)("refuses %s", (_label, result) => {
    expect(decodePersistentActiveCustody(root, result)).toBeUndefined()
  })

  test("observation binds the exact daemon root and owner", async () => {
    const plan = createRemoteDaemonPlan({
      remoteUid: "1000",
      remoteHome: "/home/brian",
      machineId: "brian@dev.internal",
    })
    const calls: Array<readonly string[]> = []
    await expect(
      observePersistentActiveCustody(plan, "1000", async (argv) => {
        calls.push(argv)
        return { exitCode: 0, stdout: wire(true), stderr: "" }
      }),
    ).resolves.toMatchObject({ activeIdentity: active, previous: { identity: previous } })
    expect(calls).toHaveLength(1)
    expect(calls[0]).toEqual([
      "/bin/sh",
      "-c",
      expect.any(String),
      "tend-persistent-active-custody",
      plan.root,
      "1000",
    ])
  })
})

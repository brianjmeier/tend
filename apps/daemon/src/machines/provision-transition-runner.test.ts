import { expect, setDefaultTimeout, test } from "bun:test"
import {
  chmod,
  link,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  CLEAN_RETIRED_LEGACY_PROVISION_FENCE,
  PROVISION_GATE_SEAL_V1,
  PROVISION_LOCK_SEAL_V1,
  SEAL_LEGACY_PROVISION_GATE,
} from "./provision-gate-seal"
import {
  type ProvisionLockIdentity,
  wrapProvisionLockCommands,
} from "./provision-lock-command"
import { HOLD_TRANSACTION_LOCK } from "./provision-lock-holder"
import { runTransactionCommand } from "./provision-lock-runner"
import { withProvisionLockLease } from "./provision-lock-lease"
import { runCutoverTransactionCommand } from "./provision-transition-runner"

/* The Linux cases here run the real provision shell scripts: each forks and
   execs a few hundred processes (stat, cmp, flock, sync; the post-seal case
   alone is ~600 execs) through a blocking spawnSync. Alone they take 1-2.5 s;
   beside the other four shards of `bun run test` on a 4-CPU machine the same
   work passed Bun's 5 s default. The budget is for that workload — nothing
   here waits on a clock — and a spawnSync that ran past it could not be
   interrupted anyway, so the default only turned slow into failed. */
setDefaultTimeout(20_000)

type Holder = Bun.Subprocess<"pipe", "ignore", "pipe">

type CutoverFixture = Readonly<{
  directory: string
  uid: string
  legacy: ProvisionLockIdentity
  persistent: ProvisionLockIdentity
  legacyAnchor: string
  legacyCandidate: string
  legacyHolder: Holder
  persistentHolder: Holder
}>

const waitForPath = async (path: string): Promise<void> => {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (await Bun.file(path).exists()) return
    await Bun.sleep(5)
  }
  throw new Error(`Timed out waiting for ${path}`)
}

const startHolder = async (identity: ProvisionLockIdentity): Promise<Holder> => {
  const holder = Bun.spawn([
    "sh",
    "-c",
    HOLD_TRANSACTION_LOCK,
    "tend-lock-holder",
    identity.root,
    identity.lockPath,
    identity.uid,
    identity.token,
    identity.gatePath,
  ], { stdin: "pipe", stdout: "ignore", stderr: "pipe" })
  await waitForPath(identity.lockPath)
  return holder
}

const releaseHolder = async (holder: Holder): Promise<void> => {
  holder.stdin.end()
  const exitCode = await holder.exited
  if (exitCode !== 0) {
    throw new Error(
      `Provision holder exited ${exitCode}: ${await new Response(holder.stderr).text()}`,
    )
  }
}

const makeFixture = async (): Promise<CutoverFixture> => {
  const directory = await mkdtemp(join(tmpdir(), "tend-cutover-runner-"))
  const uid = String(process.getuid?.() ?? 0)
  const legacyRoot = join(directory, "legacy")
  const persistentRoot = join(directory, "persistent")
  const legacy = {
    root: legacyRoot,
    lockPath: join(legacyRoot, "provision.lock"),
    gatePath: join(legacyRoot, "provision.gate"),
    uid,
    token: "1".repeat(32),
  }
  const persistent = {
    root: persistentRoot,
    lockPath: join(persistentRoot, "provision.lock"),
    gatePath: join(persistentRoot, "provision.gate"),
    uid,
    token: "2".repeat(32),
  }
  await Promise.all([
    mkdir(legacyRoot, { mode: 0o700 }),
    mkdir(persistentRoot, { mode: 0o700 }),
  ])
  await Promise.all([
    writeFile(legacy.gatePath, "", { mode: 0o600 }),
    writeFile(persistent.gatePath, "", { mode: 0o600 }),
  ])
  const legacyHolder = await startHolder(legacy)
  const persistentHolder = await startHolder(persistent)
  return {
    directory,
    uid,
    legacy,
    persistent,
    legacyAnchor: join(
      legacyRoot,
      `provision.gate.unsealed-${legacy.token}`,
    ),
    legacyCandidate: join(legacyRoot, `provision.owner-${legacy.token}`),
    legacyHolder,
    persistentHolder,
  }
}

const runWith = (
  fixture: CutoverFixture,
  runnerScript: typeof runTransactionCommand,
  argv: readonly string[],
  options?: Parameters<typeof Bun.spawnSync>[1],
): ReturnType<typeof Bun.spawnSync> =>
  Bun.spawnSync([
    ...wrapProvisionLockCommands({
      locks: [fixture.legacy, fixture.persistent],
      holderScript: HOLD_TRANSACTION_LOCK,
      runnerScript,
      argv,
    }),
  ], options)

const seal = (
  fixture: CutoverFixture,
): ReturnType<typeof Bun.spawnSync> =>
  runWith(fixture, runCutoverTransactionCommand, [
    "sh",
    "-c",
    SEAL_LEGACY_PROVISION_GATE,
    "tend-test-seal-through-cutover-runner",
    fixture.legacy.root,
    fixture.legacy.lockPath,
    fixture.legacy.gatePath,
    fixture.uid,
    fixture.legacy.token,
    HOLD_TRANSACTION_LOCK,
    "/proc",
    fixture.persistent.gatePath,
  ])

const cleanRetiredFence = (fixture: CutoverFixture): void => {
  const cleaned = Bun.spawnSync([
    "sh",
    "-c",
    CLEAN_RETIRED_LEGACY_PROVISION_FENCE,
    "tend-test-clean-cutover-runner",
    fixture.legacy.root,
    fixture.legacy.lockPath,
    fixture.legacy.gatePath,
    fixture.uid,
    fixture.legacy.token,
    "/proc",
  ])
  if (cleaned.exitCode !== 0) {
    throw new Error(`Retired fence cleanup failed: ${cleaned.stderr}`)
  }
}

const executeLocal = async (
  argv: readonly string[],
  options?: { readonly signal?: AbortSignal },
) => {
  const child = Bun.spawn([...argv], { stdout: "pipe", stderr: "pipe" })
  const abort = () => child.kill()
  options?.signal?.addEventListener("abort", abort, { once: true })
  try {
    const [exitCode, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ])
    return { exitCode, stdout, stderr }
  } finally {
    options?.signal?.removeEventListener("abort", abort)
  }
}

const cleanFixture = async (fixture: CutoverFixture): Promise<void> => {
  await releaseHolder(fixture.persistentHolder)
  await releaseHolder(fixture.legacyHolder)
  if (await Bun.file(fixture.legacyAnchor).exists()) {
    cleanRetiredFence(fixture)
  }
  await rm(fixture.directory, { recursive: true, force: true })
}

test.skipIf(process.platform !== "linux")(
  "one real dual lease crosses the seal and retires legacy custody",
  async () => {
    const fixture = await makeFixture()
    const preSealPayload = join(fixture.directory, "pre-seal-payload")
    const oldPayload = join(fixture.directory, "old-payload")
    const currentPayload = join(fixture.directory, "current-payload")

    try {
      await withProvisionLockLease({
        targets: [
          {
            identity: fixture.legacy,
            acquire: async () => ({
              exited: fixture.legacyHolder.exited,
              release: async () => {
                await releaseHolder(fixture.legacyHolder)
                expect(
                  await Bun.file(fixture.persistent.lockPath).exists(),
                ).toBe(false)
                cleanRetiredFence(fixture)
              },
            }),
          },
          {
            identity: fixture.persistent,
            acquire: async () => ({
              exited: fixture.persistentHolder.exited,
              release: async () => {
                await releaseHolder(fixture.persistentHolder)
                expect(await Bun.file(fixture.legacyCandidate).exists()).toBe(
                  true,
                )
              },
            }),
          },
        ],
        execute: executeLocal,
        holderScript: HOLD_TRANSACTION_LOCK,
        runnerScript: runCutoverTransactionCommand,
        lostError: () => new Error("cutover holder lost"),
        operation: async (lease) => {
          const requireSuccess = async (argv: readonly string[]) => {
            const answer = await lease.runRemote(argv)
            expect(answer.exitCode, answer.stderr).toBe(0)
            return answer
          }
          await requireSuccess([
            "sh",
            "-c",
            ': > "$1"',
            "tend-test-pre-seal-payload",
            preSealPayload,
          ])
          expect(await Bun.file(preSealPayload).exists()).toBe(true)

          const sealed = await requireSuccess([
            "sh",
            "-c",
            SEAL_LEGACY_PROVISION_GATE,
            "tend-test-seal-through-cutover-lease",
            fixture.legacy.root,
            fixture.legacy.lockPath,
            fixture.legacy.gatePath,
            fixture.uid,
            fixture.legacy.token,
            HOLD_TRANSACTION_LOCK,
            "/proc",
            fixture.persistent.gatePath,
          ])
          expect(sealed.stdout).toBe("sealed-v1\n")

          const oldClient = runWith(fixture, runTransactionCommand, [
            "sh",
            "-c",
            ': > "$1"',
            "tend-test-old-client-payload",
            oldPayload,
          ])
          expect(oldClient.exitCode).not.toBe(0)
          expect(await Bun.file(oldPayload).exists()).toBe(false)

          await requireSuccess([
            "sh",
            "-c",
            `set -eu
[ "/proc/$$/fd/9" -ef "$1" ]
[ "/proc/$$/fd/8" -ef "$2" ]
if flock -n -x "$1" true; then exit 1; fi
if flock -n -x "$2" true; then exit 1; fi
: > "$3"`,
            "tend-test-current-client-payload",
            fixture.legacyAnchor,
            fixture.persistent.gatePath,
            currentPayload,
          ])
          expect(await Bun.file(currentPayload).exists()).toBe(true)
        },
      })

      expect(await readFile(fixture.legacy.gatePath, "utf8")).toBe(
        PROVISION_GATE_SEAL_V1,
      )
      expect(await readFile(fixture.legacy.lockPath, "utf8")).toBe(
        PROVISION_LOCK_SEAL_V1,
      )
      expect((await readdir(fixture.legacy.root)).sort()).toEqual([
        "provision.gate",
        "provision.lock",
      ])
      expect((await readdir(fixture.persistent.root)).sort()).toEqual([
        "provision.gate",
      ])
      expect(await readFile(fixture.persistent.gatePath, "utf8")).toBe("")
    } finally {
      fixture.persistentHolder.kill()
      fixture.legacyHolder.kill()
      await Promise.allSettled([
        fixture.persistentHolder.exited,
        fixture.legacyHolder.exited,
      ])
      await rm(fixture.directory, { recursive: true, force: true })
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "post-seal admission rejects substituted custody and malformed inner state",
  async () => {
    const fixture = await makeFixture()
    const savedAnchor = `${fixture.legacyAnchor}.saved-test`
    const savedCandidate = `${fixture.legacyCandidate}.saved-test`
    const savedLock = `${fixture.legacy.lockPath}.saved-test`
    const foreignCandidate = join(
      fixture.legacy.root,
      `provision.owner-${"3".repeat(32)}`,
    )
    const extraAnchor = join(fixture.legacy.root, "foreign-anchor-link")
    const fakeBin = join(fixture.directory, "bin")
    let caseNumber = 0
    const refused = async (
      options?: Parameters<typeof Bun.spawnSync>[1],
    ): Promise<void> => {
      const payload = join(fixture.directory, `refused-${caseNumber += 1}`)
      const result = runWith(fixture, runCutoverTransactionCommand, [
        "sh",
        "-c",
        ': > "$1"',
        "tend-test-refused-cutover-payload",
        payload,
      ], options)
      expect(result.exitCode).not.toBe(0)
      expect(await Bun.file(payload).exists()).toBe(false)
    }

    try {
      expect(seal(fixture).exitCode).toBe(0)

      await writeFile(foreignCandidate, "foreign ownership\n", { mode: 0o600 })
      try {
        await refused()
      } finally {
        await rm(foreignCandidate)
      }

      await mkdir(fakeBin, { mode: 0o700 })
      await writeFile(join(fakeBin, "find"), "#!/bin/sh\nexit 23\n", {
        mode: 0o700,
      })
      await refused({
        env: { ...process.env, PATH: `${fakeBin}:${process.env.PATH ?? ""}` },
      })

      await link(fixture.legacyAnchor, extraAnchor)
      try {
        await refused()
      } finally {
        await rm(extraAnchor)
      }

      await rename(fixture.legacyAnchor, savedAnchor)
      try {
        await writeFile(fixture.legacyAnchor, "", { mode: 0o600 })
        await refused()
      } finally {
        await rm(fixture.legacyAnchor, { force: true })
        await rename(savedAnchor, fixture.legacyAnchor)
      }

      await rename(fixture.legacyCandidate, savedCandidate)
      try {
        await refused()
      } finally {
        await rename(savedCandidate, fixture.legacyCandidate)
      }

      await rename(fixture.legacy.lockPath, savedLock)
      try {
        await writeFile(fixture.legacy.lockPath, "", { mode: 0o600 })
        await refused()
      } finally {
        await rm(fixture.legacy.lockPath, { force: true })
        await rename(savedLock, fixture.legacy.lockPath)
      }

      await chmod(fixture.persistent.gatePath, 0o644)
      try {
        await refused()
      } finally {
        await chmod(fixture.persistent.gatePath, 0o600)
      }
    } finally {
      await cleanFixture(fixture)
    }
  },
)

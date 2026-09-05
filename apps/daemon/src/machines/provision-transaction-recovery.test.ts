import { createHash } from "node:crypto"
import {
  chmod,
  lstat,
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
import { expect, test } from "bun:test"

import { RECOVER_TRANSACTION_STATE } from "./provision-transaction-recovery"

const writeGeneration = async (
  directory: string,
  label: string,
): Promise<void> => {
  const runtime = `runtime-${label}\n`
  const bundle = `daemon-${label}\n`
  const runtimeDigest = createHash("sha256").update(runtime).digest("hex")
  const bundleDigest = createHash("sha256").update(bundle).digest("hex")
  await mkdir(directory, { mode: 0o700 })
  await Promise.all([
    writeFile(join(directory, "runtime"), runtime, { mode: 0o700 }),
    writeFile(join(directory, "daemon.mjs"), bundle, { mode: 0o600 }),
    writeFile(
      join(directory, "manifest"),
      `runtime ${runtimeDigest}\ndaemon ${bundleDigest}\n`,
      { mode: 0o600 },
    ),
  ])
}

const generationBytes = (directory: string): Promise<readonly Buffer[]> =>
  Promise.all(
    ["runtime", "daemon.mjs", "manifest"].map((name) =>
      readFile(join(directory, name)),
    ),
  )

const directorySnapshot = async (
  directory: string,
): Promise<readonly (readonly [string, Buffer])[]> =>
  Promise.all(
    (await readdir(directory)).sort().map(
      async (name) => [name, await readFile(join(directory, name))] as const,
    ),
  )

const exists = (path: string): Promise<boolean> =>
  lstat(path).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return false
      throw error
    },
  )

test.skipIf(process.platform !== "linux")(
  "recovery retains a valid predecessor until active health commits it",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-live-recovery-custody-"))
    const uid = String(process.getuid?.() ?? 0)
    const gate = join(root, "provision.gate")
    const active = join(root, "active")
    const previous = join(root, `active.previous-${"a".repeat(16)}`)
    const incoming = join(root, `active.incoming-${"c".repeat(16)}`)

    try {
      await chmod(root, 0o700)
      await writeFile(gate, "", { mode: 0o600 })
      await Promise.all([
        writeGeneration(active, "candidate"),
        writeGeneration(previous, "predecessor"),
        writeGeneration(incoming, "unpromoted-candidate"),
      ])
      const activeBefore = await generationBytes(active)
      const previousBefore = await generationBytes(previous)

      const executed = Bun.spawnSync(
        [
          "/bin/sh",
          "-c",
          RECOVER_TRANSACTION_STATE,
          "tend-live-recovery-custody",
          root,
          uid,
          "unused-holder-script",
          gate,
        ],
        { stdout: "pipe", stderr: "pipe" },
      )

      expect({
        exitCode: executed.exitCode,
        stdout: executed.stdout.toString(),
        stderr: executed.stderr.toString(),
      }).toEqual({ exitCode: 0, stdout: "valid\n", stderr: "" })
      expect(await generationBytes(active)).toEqual(activeBefore)
      expect(await generationBytes(previous)).toEqual(previousBefore)
      expect({
        validPrevious: await exists(previous),
        incoming: await exists(incoming),
      }).toEqual({
        validPrevious: true,
        incoming: false,
      })
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "retaining a recoverable predecessor never normalizes its temporary manifest",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-live-recovery-readonly-"))
    const uid = String(process.getuid?.() ?? 0)
    const gate = join(root, "provision.gate")
    const active = join(root, "active")
    const previous = join(root, `active.previous-${"b".repeat(16)}`)

    try {
      await chmod(root, 0o700)
      await writeFile(gate, "", { mode: 0o600 })
      await Promise.all([
        writeGeneration(active, "candidate"),
        writeGeneration(previous, "predecessor"),
      ])
      await rename(
        join(previous, "manifest"),
        join(previous, "manifest.incoming"),
      )
      const previousBefore = await directorySnapshot(previous)

      const executed = Bun.spawnSync(
        [
          "/bin/sh",
          "-c",
          RECOVER_TRANSACTION_STATE,
          "tend-live-recovery-readonly",
          root,
          uid,
          "unused-holder-script",
          gate,
        ],
        { stdout: "pipe", stderr: "pipe" },
      )

      expect({
        exitCode: executed.exitCode,
        stdout: executed.stdout.toString(),
        stderr: executed.stderr.toString(),
      }).toEqual({ exitCode: 0, stdout: "valid\n", stderr: "" })
      expect(await directorySnapshot(previous)).toEqual(previousBefore)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "missing active restores its one valid predecessor ahead of incoming",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-live-recovery-restore-"))
    const uid = String(process.getuid?.() ?? 0)
    const gate = join(root, "provision.gate")
    const active = join(root, "active")
    const previous = join(root, `active.previous-${"d".repeat(16)}`)
    const incoming = join(root, `active.incoming-${"e".repeat(16)}`)

    try {
      await chmod(root, 0o700)
      await writeFile(gate, "", { mode: 0o600 })
      await Promise.all([
        writeGeneration(previous, "predecessor"),
        writeGeneration(incoming, "unpromoted-candidate"),
      ])
      const previousBefore = await generationBytes(previous)

      const executed = Bun.spawnSync(
        [
          "/bin/sh",
          "-c",
          RECOVER_TRANSACTION_STATE,
          "tend-live-recovery-restore",
          root,
          uid,
          "unused-holder-script",
          gate,
        ],
        { stdout: "pipe", stderr: "pipe" },
      )

      expect({
        exitCode: executed.exitCode,
        stdout: executed.stdout.toString(),
        stderr: executed.stderr.toString(),
      }).toEqual({ exitCode: 0, stdout: "valid\n", stderr: "" })
      expect(await generationBytes(active)).toEqual(previousBefore)
      expect({
        previous: await exists(previous),
        incoming: await exists(incoming),
      }).toEqual({ previous: false, incoming: false })
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "a previous with only the daemon digest matching cannot outrank valid incoming",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-live-recovery-digest-"))
    const uid = String(process.getuid?.() ?? 0)
    const gate = join(root, "provision.gate")
    const active = join(root, "active")
    const previous = join(root, `active.previous-${"f".repeat(16)}`)
    const incoming = join(root, `active.incoming-${"0".repeat(16)}`)

    try {
      await chmod(root, 0o700)
      await writeFile(gate, "", { mode: 0o600 })
      await Promise.all([
        writeGeneration(previous, "corrupt-predecessor"),
        writeGeneration(incoming, "valid-incoming"),
      ])
      const previousManifest = await readFile(
        join(previous, "manifest"),
        "utf8",
      )
      await writeFile(
        join(previous, "manifest"),
        previousManifest.replace(
          /^runtime [0-9a-f]{64}$/m,
          `runtime ${"0".repeat(64)}`,
        ),
        { mode: 0o600 },
      )
      const incomingBefore = await generationBytes(incoming)

      const executed = Bun.spawnSync(
        [
          "/bin/sh",
          "-c",
          RECOVER_TRANSACTION_STATE,
          "tend-live-recovery-digest",
          root,
          uid,
          "unused-holder-script",
          gate,
        ],
        { stdout: "pipe", stderr: "pipe" },
      )

      expect({
        exitCode: executed.exitCode,
        stdout: executed.stdout.toString(),
        stderr: executed.stderr.toString(),
      }).toEqual({ exitCode: 0, stdout: "valid\n", stderr: "" })
      expect(await generationBytes(active)).toEqual(incomingBefore)
      expect({
        previous: await exists(previous),
        incoming: await exists(incoming),
      }).toEqual({ previous: false, incoming: false })
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "missing active refuses ambiguous valid recovery custody without mutation",
  async () => {
    for (const kind of ["previous", "incoming"] as const) {
      const root = await mkdtemp(
        join(tmpdir(), `tend-live-recovery-ambiguous-${kind}-`),
      )
      const uid = String(process.getuid?.() ?? 0)
      const gate = join(root, "provision.gate")
      const first = join(root, `active.${kind}-${"1".repeat(16)}`)
      const second = join(root, `active.${kind}-${"2".repeat(16)}`)

      try {
        await chmod(root, 0o700)
        await writeFile(gate, "", { mode: 0o600 })
        await Promise.all([
          writeGeneration(first, "first"),
          writeGeneration(second, "second"),
        ])
        await Promise.all([
          rename(join(first, "manifest"), join(first, "manifest.incoming")),
          rename(join(second, "manifest"), join(second, "manifest.incoming")),
        ])
        const firstBefore = await directorySnapshot(first)
        const secondBefore = await directorySnapshot(second)

        const executed = Bun.spawnSync(
          [
            "/bin/sh",
            "-c",
            RECOVER_TRANSACTION_STATE,
            `tend-live-recovery-ambiguous-${kind}`,
            root,
            uid,
            "unused-holder-script",
            gate,
          ],
          { stdout: "pipe", stderr: "pipe" },
        )

        expect({ kind, exitCode: executed.exitCode }).toEqual({
          kind,
          exitCode: 1,
        })
        expect(executed.stdout.toString()).toBe("")
        expect(executed.stderr.toString()).toBe("")
        expect(await exists(join(root, "active"))).toBe(false)
        expect(await directorySnapshot(first)).toEqual(firstBefore)
        expect(await directorySnapshot(second)).toEqual(secondBefore)
      } finally {
        await rm(root, { recursive: true, force: true })
      }
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "incomplete generation inventory refuses before recovery mutation",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-live-recovery-find-"))
    const fakeBin = await mkdtemp(join(tmpdir(), "tend-live-recovery-bin-"))
    const uid = String(process.getuid?.() ?? 0)
    const gate = join(root, "provision.gate")
    const first = join(root, `active.previous-${"3".repeat(16)}`)
    const second = join(root, `active.previous-${"4".repeat(16)}`)
    const shadowFind = join(fakeBin, "find")

    try {
      await chmod(root, 0o700)
      await writeFile(gate, "", { mode: 0o600 })
      await Promise.all([
        writeGeneration(first, "first"),
        writeGeneration(second, "second"),
        writeFile(
          shadowFind,
          `#!/bin/sh
target=false
for argument in "$@"; do
  if [ "$argument" = 'active.incoming-*' ]; then target=true; fi
done
if [ "$target" = true ]; then
  /usr/bin/find "$@" | /usr/bin/sed -n '1p'
  exit 41
fi
exec /usr/bin/find "$@"
`,
          { mode: 0o700 },
        ),
      ])
      const firstBefore = await directorySnapshot(first)
      const secondBefore = await directorySnapshot(second)

      const executed = Bun.spawnSync(
        [
          "/bin/sh",
          "-c",
          RECOVER_TRANSACTION_STATE,
          "tend-live-recovery-find",
          root,
          uid,
          "unused-holder-script",
          gate,
        ],
        {
          env: { PATH: `${fakeBin}:${process.env.PATH ?? ""}` },
          stdout: "pipe",
          stderr: "pipe",
        },
      )

      expect(executed.exitCode).not.toBe(0)
      expect(executed.stdout.toString()).toBe("")
      expect(await exists(join(root, "active"))).toBe(false)
      expect(await directorySnapshot(first)).toEqual(firstBefore)
      expect(await directorySnapshot(second)).toEqual(secondBefore)
    } finally {
      await Promise.all([
        rm(root, { recursive: true, force: true }),
        rm(fakeBin, { recursive: true, force: true }),
      ])
    }
  },
)

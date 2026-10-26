import { expect, test } from "bun:test"
import {
  chmod,
  link,
  lstat,
  mkdir,
  readFile,
  readlink,
  readdir,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { basename, dirname, join } from "node:path"

import {
  decodeRemoteStateAuthorityProbe,
  remoteStateAuthorityProbeCommand,
} from "./remote-state-authority"
import {
  remoteStateMigrationMarkerV1,
  remoteStateMigrationReceiptV1,
} from "./remote-state-migration-contract"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const snapshot = async (paths: readonly string[]) =>
  Promise.all(
    paths.map(async (path) => {
      const metadata = await lstat(path)
      return {
        path,
        mode: metadata.mode & 0o777,
        links: metadata.nlink,
        body: metadata.isSymbolicLink()
          ? `link:${await readlink(path)}`
          : metadata.isDirectory()
            ? (await readdir(path)).sort()
            : await readFile(path, "utf8"),
      }
    }),
  )

const pathExists = (path: string): Promise<boolean> =>
  lstat(path).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return false
      throw error
    },
  )

test("the authority probe has one exact result vocabulary", () => {
  expect(decodeRemoteStateAuthorityProbe(0, "fresh-v1\n")).toBe("fresh")
  expect(decodeRemoteStateAuthorityProbe(0, "legacy-v1\n")).toBe("legacy")
  expect(decodeRemoteStateAuthorityProbe(0, "persistent-v1\n")).toBe(
    "persistent",
  )
  expect(decodeRemoteStateAuthorityProbe(1, "persistent-v1\n")).toBeUndefined()
  expect(decodeRemoteStateAuthorityProbe(0, "persistent-v1\nextra\n")).toBeUndefined()
})

test.skipIf(process.platform !== "linux")(
  "the read-only authority probe distinguishes fresh, legacy, and persistent state",
  async () => {
    const fixture = await temporary.create("tend-authority-probe-")
    const remoteUid = String(process.getuid?.() ?? 0)
    const legacyStateDirectory = `${fixture}-legacy`
    const persistentStateDirectory = join(
      fixture,
      "home",
      ".local",
      "share",
      "dev.michiadas.tend",
      "state",
    )
    const persistentRoot = dirname(persistentStateDirectory)
    const marker = remoteStateMigrationMarkerV1({
      remoteUid,
      legacyStateDirectory,
      persistentStateDirectory,
      boundedLegacyRootOverride: legacyStateDirectory,
    })
    const command = remoteStateAuthorityProbeCommand({
      remoteUid,
      legacyStateDirectory,
      persistentStateDirectory,
      boundedLegacyRootOverride: legacyStateDirectory,
    })
    const probe = () => Bun.spawnSync([...command])
    const outcome = () => {
      const result = probe()
      return {
        exitCode: result.exitCode,
        stdout: result.stdout.toString(),
        stderr: result.stderr.toString(),
      }
    }

    try {
      expect(outcome()).toEqual({
        exitCode: 0,
        stdout: "fresh-v1\n",
        stderr: "",
      })

      await mkdir(legacyStateDirectory, { mode: 0o700 })
      expect(outcome()).toEqual({
        exitCode: 0,
        stdout: "legacy-v1\n",
        stderr: "",
      })

      await mkdir(persistentStateDirectory, { recursive: true, mode: 0o700 })
      await chmod(persistentRoot, 0o700)
      await writeFile(marker.path, marker.text, { mode: 0o600 })
      expect(outcome()).toEqual({
        exitCode: 0,
        stdout: "persistent-v1\n",
        stderr: "",
      })
    } finally {
      await Promise.all([
        rm(fixture, { recursive: true, force: true }),
        rm(legacyStateDirectory, { recursive: true, force: true }),
      ])
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "the exact marker remains authoritative while its outer receipt is repaired",
  async () => {
    const fixture = await temporary.create("tend-authority-receipt-")
    const remoteUid = String(process.getuid?.() ?? 0)
    const legacyStateDirectory = `${fixture}-legacy`
    const persistentStateDirectory = join(
      fixture,
      "home",
      ".local",
      "share",
      "dev.michiadas.tend",
      "state",
    )
    const input = {
      remoteUid,
      legacyStateDirectory,
      persistentStateDirectory,
      boundedLegacyRootOverride: legacyStateDirectory,
    } as const
    const marker = remoteStateMigrationMarkerV1(input)
    const receipt = remoteStateMigrationReceiptV1(input)
    const receiptSource = join(dirname(persistentStateDirectory), "receipt-source")
    const probe = () =>
      Bun.spawnSync([...remoteStateAuthorityProbeCommand(input)])
    const expectPersistent = () => {
      const result = probe()
      expect({
        exitCode: result.exitCode,
        stdout: result.stdout.toString(),
        stderr: result.stderr.toString(),
      }).toEqual({ exitCode: 0, stdout: "persistent-v1\n", stderr: "" })
    }

    try {
      await mkdir(persistentStateDirectory, { recursive: true, mode: 0o700 })
      await chmod(dirname(persistentStateDirectory), 0o700)
      await writeFile(marker.path, marker.text, { mode: 0o600 })

      await writeFile(receipt.path, "foreign\n", { mode: 0o600 })
      expectPersistent()
      await chmod(receipt.path, 0o644)
      expectPersistent()
      await rm(receipt.path)
      await symlink(marker.path, receipt.path)
      expectPersistent()
      await rm(receipt.path)
      await writeFile(receiptSource, "foreign\n", { mode: 0o600 })
      await link(receiptSource, receipt.path)
      expectPersistent()
    } finally {
      await Promise.all([
        rm(fixture, { recursive: true, force: true }),
        rm(legacyStateDirectory, { recursive: true, force: true }),
      ])
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "authority conflicts are inert",
  async () => {
    const fixture = await temporary.create("tend-authority-conflict-")
    const remoteUid = String(process.getuid?.() ?? 0)
    const extraRoots: string[] = []
    const makeInput = async (label: string) => {
      const home = join(fixture, label, "home")
      const legacyStateDirectory = join(
        tmpdir(),
        `tend-authority-${basename(fixture)}-${label}`,
      )
      extraRoots.push(legacyStateDirectory)
      const persistentStateDirectory = join(
        home,
        ".local",
        "share",
        "dev.michiadas.tend",
        "state",
      )
      const persistentRoot = dirname(persistentStateDirectory)
      await mkdir(persistentRoot, { recursive: true, mode: 0o700 })
      await chmod(persistentRoot, 0o700)
      return {
        remoteUid,
        legacyStateDirectory,
        persistentStateDirectory,
        boundedLegacyRootOverride: legacyStateDirectory,
      } as const
    }

    try {
      const receiptOnly = await makeInput("receipt-only")
      const receipt = remoteStateMigrationReceiptV1(receiptOnly)
      await writeFile(receipt.path, receipt.text, { mode: 0o600 })

      const markerless = await makeInput("markerless")
      await mkdir(markerless.persistentStateDirectory, { mode: 0o700 })

      const malformed = await makeInput("malformed")
      await mkdir(malformed.persistentStateDirectory, { mode: 0o700 })
      const malformedMarker = remoteStateMigrationMarkerV1(malformed)
      await writeFile(malformedMarker.path, "foreign\n", { mode: 0o600 })

      const unsafe = await makeInput("unsafe")
      await chmod(dirname(unsafe.persistentStateDirectory), 0o755)

      const unsafeState = await makeInput("unsafe-state")
      await mkdir(unsafeState.persistentStateDirectory, { mode: 0o755 })
      const unsafeStateMarker = remoteStateMigrationMarkerV1(unsafeState)
      await writeFile(unsafeStateMarker.path, unsafeStateMarker.text, {
        mode: 0o600,
      })

      const linkedState = await makeInput("linked-state")
      const stateTarget = join(fixture, "linked-state-target")
      await mkdir(stateTarget, { mode: 0o700 })
      await symlink(stateTarget, linkedState.persistentStateDirectory)
      const linkedStateMarker = remoteStateMigrationMarkerV1(linkedState)
      await writeFile(linkedStateMarker.path, linkedStateMarker.text, {
        mode: 0o600,
      })

      const unsafeLegacy = await makeInput("unsafe-legacy")
      await mkdir(unsafeLegacy.legacyStateDirectory, { mode: 0o755 })

      const linkedLegacy = await makeInput("linked-legacy")
      const legacyTarget = `${linkedLegacy.legacyStateDirectory}-target`
      extraRoots.push(legacyTarget)
      await mkdir(legacyTarget, { mode: 0o700 })
      await symlink(legacyTarget, linkedLegacy.legacyStateDirectory)

      const unsafeMarker = await makeInput("unsafe-marker")
      await mkdir(unsafeMarker.persistentStateDirectory, { mode: 0o700 })
      const wrongModeMarker = remoteStateMigrationMarkerV1(unsafeMarker)
      await writeFile(wrongModeMarker.path, wrongModeMarker.text, { mode: 0o644 })

      const linkedMarker = await makeInput("linked-marker")
      await mkdir(linkedMarker.persistentStateDirectory, { mode: 0o700 })
      const markerLink = remoteStateMigrationMarkerV1(linkedMarker)
      const markerLinkSource = join(fixture, "marker-link-source")
      await writeFile(markerLinkSource, markerLink.text, { mode: 0o600 })
      await symlink(markerLinkSource, markerLink.path)

      const hardLinkedMarker = await makeInput("hard-linked-marker")
      await mkdir(hardLinkedMarker.persistentStateDirectory, { mode: 0o700 })
      const markerHardLink = remoteStateMigrationMarkerV1(hardLinkedMarker)
      const markerHardLinkSource = join(fixture, "marker-hard-link-source")
      await writeFile(markerHardLinkSource, markerHardLink.text, { mode: 0o600 })
      await link(markerHardLinkSource, markerHardLink.path)

      for (const input of [
        receiptOnly,
        markerless,
        malformed,
        unsafe,
        unsafeState,
        linkedState,
        unsafeLegacy,
        linkedLegacy,
        unsafeMarker,
        linkedMarker,
        hardLinkedMarker,
      ]) {
        const markerPath = remoteStateMigrationMarkerV1(input).path
        const receiptPath = remoteStateMigrationReceiptV1(input).path
        const before = await snapshot([
          dirname(input.persistentStateDirectory),
          ...(await pathExists(input.persistentStateDirectory)
            ? [input.persistentStateDirectory]
            : []),
          ...(await pathExists(markerPath) ? [markerPath] : []),
          ...(await pathExists(receiptPath) ? [receiptPath] : []),
          ...(await pathExists(input.legacyStateDirectory)
            ? [input.legacyStateDirectory]
            : []),
        ])
        const result = Bun.spawnSync([
          ...remoteStateAuthorityProbeCommand(input),
        ])

        expect(result.exitCode).not.toBe(0)
        expect(await snapshot(before.map((entry) => entry.path))).toEqual(before)
      }
    } finally {
      await Promise.all([
        rm(fixture, { recursive: true, force: true }),
        ...extraRoots.map((path) => rm(path, { recursive: true, force: true })),
      ])
    }
  },
)
